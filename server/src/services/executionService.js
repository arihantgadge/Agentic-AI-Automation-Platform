/**
 * Execution lifecycle (spec.md §4.6, §9): create -> queue -> orchestrate -> finalize,
 * plus pause / resume / cancel / retry / delete. All Mongo access for executions lives here.
 *
 * Status writes from a running worker are conditional ("only if still RUNNING/RETRYING"),
 * so a pause or cancel made through the API is never overwritten by the worker.
 */
const mongoose = require('mongoose');
const Execution = require('../models/Execution');
const Workflow = require('../models/Workflow');
const AgentMemory = require('../models/AgentMemory');
const { TERMINAL } = require('../models/Execution');
const { AppError } = require('../utils/AppError');
const logger = require('../utils/logger');
const { validateGraph } = require('./nodeCatalog');
const executionLogService = require('./executionLogService');
const notificationService = require('./notificationService');
const integrationService = require('./integrationService');
const aiService = require('./aiService');
const socketService = require('./socketService');
const orchestrator = require('../agents/orchestrator');
const { enqueueExecution } = require('../queues/executionQueue');

const ACTIVE = ['RUNNING', 'RETRYING'];
const LIST_FIELDS = '-workflowSnapshot.nodes -workflowSnapshot.edges -workflowSnapshot.trigger -nodeStates -output -input';
const SORTS = {
  '-createdAt': { createdAt: -1 },
  createdAt: { createdAt: 1 },
  '-durationMs': { durationMs: -1 },
  durationMs: { durationMs: 1 },
};

/** Executions currently being driven by an orchestrator in this process. */
const activeRuns = new Set();

// ---------------------------------------------------------------- helpers
async function findOwned(user, id) {
  if (!mongoose.isValidObjectId(id)) throw new AppError('NOT_FOUND', 'Execution not found');
  const filter = { _id: id };
  if (user.role !== 'admin') filter.owner = user.id;
  const execution = await Execution.findOne(filter);
  if (!execution) throw new AppError('NOT_FOUND', 'Execution not found');
  return execution;
}

function broadcastStatus(execution) {
  const payload = {
    executionId: execution.id,
    workflowId: execution.workflow ? String(execution.workflow) : null,
    status: execution.status,
    currentNodeId: execution.currentNodeId,
    retryCount: execution.retryCount,
    error: execution.error,
    durationMs: execution.durationMs,
  };
  socketService.emitToExecutionAndUser(execution.id, String(execution.owner), 'execution:status', payload);
}

/** Atomically moves an execution to `patch.status` only when its status is in `from`. */
async function transition(id, from, patch) {
  const updated = await Execution.findOneAndUpdate({ _id: id, status: { $in: from } }, patch, { new: true });
  if (updated) broadcastStatus(updated);
  return updated;
}

function logEvent(execution, event) {
  return executionLogService.record(
    { executionId: execution._id || execution.id, workflowId: execution.workflow, ownerId: String(execution.owner) },
    { level: 'info', nodeId: null, metadata: {}, ...event }
  );
}

function sleepUnless(ms, shouldStop) {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = async () => {
      if (await shouldStop()) return resolve('interrupted');
      if (Date.now() - started >= ms) return resolve('done');
      return setTimeout(tick, Math.min(500, ms - (Date.now() - started)));
    };
    setTimeout(tick, Math.min(500, ms));
  });
}

// ---------------------------------------------------------------- create
async function createExecution(user, workflowId, { input = {}, triggeredBy = 'manual' } = {}) {
  if (!mongoose.isValidObjectId(workflowId)) throw new AppError('NOT_FOUND', 'Workflow not found');
  const workflow = await Workflow.findOne({ _id: workflowId, owner: user.id });
  if (!workflow) throw new AppError('NOT_FOUND', 'Workflow not found');
  if (workflow.status === 'archived') throw new AppError('CONFLICT', 'Archived workflows cannot be run. Change its status first.');

  const json = workflow.toJSON();
  const report = validateGraph(json.nodes, json.edges);
  if (report.errors.length) throw new AppError('VALIDATION_ERROR', report.errors[0].message, report.errors);
  const blocking = report.warnings.filter((w) => ['NO_TRIGGER', 'EMPTY', 'CYCLE'].includes(w.code));
  if (blocking.length) throw new AppError('VALIDATION_ERROR', blocking[0].message, blocking);

  const execution = await Execution.create({
    workflow: workflow._id,
    workflowName: workflow.name,
    owner: user.id,
    workflowSnapshot: { nodes: json.nodes, edges: json.edges, trigger: json.trigger, version: json.version },
    status: 'PENDING',
    input: input && typeof input === 'object' ? input : {},
    triggeredBy,
    langGraph: orchestrator.langGraphStatus(),
  });

  await Workflow.updateOne({ _id: workflow._id }, { $inc: { executionCount: 1 }, $set: { lastExecutedAt: new Date() } });
  await logEvent(execution, { agent: 'monitoring', eventType: 'execution.queued', message: `Queued "${workflow.name}" v${json.version}` });
  broadcastStatus(execution);
  await enqueueExecution({ executionId: execution.id });
  return execution.toJSON();
}

// ---------------------------------------------------------------- read
async function listExecutions(user, query = {}) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const filter = { owner: user.id };
  if (query.status) filter.status = query.status;
  if (query.workflowId && mongoose.isValidObjectId(query.workflowId)) filter.workflow = query.workflowId;
  const sort = SORTS[query.sort] || SORTS['-createdAt'];

  const [items, total, failed, workflows] = await Promise.all([
    Execution.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).select(LIST_FIELDS),
    Execution.countDocuments(filter),
    Execution.countDocuments({ ...filter, status: 'FAILED' }),
    Execution.aggregate([
      { $match: { owner: new mongoose.Types.ObjectId(user.id) } },
      { $group: { _id: '$workflow', name: { $last: '$workflowName' } } },
      { $sort: { name: 1 } },
    ]),
  ]);

  return {
    items: items.map((e) => e.toJSON()),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      failed, // whatever the status filter, so the page can offer to delete them
      workflows: workflows.filter((w) => w._id).map((w) => ({ id: String(w._id), name: w.name })),
    },
  };
}

async function getExecution(user, id) {
  return (await findOwned(user, id)).toJSON();
}

async function getTimeline(user, id) {
  const execution = await findOwned(user, id);
  return { executionId: execution.id, status: execution.status, events: await executionLogService.timeline(execution._id) };
}

// ---------------------------------------------------------------- controls
async function conflict(user, id, action) {
  const current = await findOwned(user, id);
  throw new AppError('CONFLICT', `Cannot ${action} an execution that is ${current.status}`);
}

async function pauseExecution(user, id) {
  await findOwned(user, id);
  const updated = await transition(id, ['PENDING', 'RUNNING', 'RETRYING'], { status: 'PAUSED' });
  if (!updated) return conflict(user, id, 'pause');
  await logEvent(updated, { agent: 'monitoring', eventType: 'execution.pause_requested', level: 'warning', message: 'Pause requested; stopping before the next step' });
  return updated.toJSON();
}

async function resumeExecution(user, id) {
  await findOwned(user, id);
  const updated = await transition(id, ['PAUSED'], { status: 'RUNNING' });
  if (!updated) return conflict(user, id, 'resume');
  await logEvent(updated, { agent: 'monitoring', eventType: 'execution.resume_requested', message: 'Resume requested' });
  await enqueueExecution({ executionId: updated.id, resume: true });
  return updated.toJSON();
}

async function cancelExecution(user, id) {
  const current = await findOwned(user, id);
  const completedAt = new Date();
  const durationMs = current.startedAt ? completedAt - current.startedAt : 0;
  const updated = await transition(id, ['PENDING', 'RUNNING', 'RETRYING', 'PAUSED'], { status: 'CANCELLED', completedAt, durationMs });
  if (!updated) return conflict(user, id, 'cancel');
  await logEvent(updated, { agent: 'monitoring', eventType: 'execution.cancel_requested', level: 'warning', message: 'Cancelled by user' });
  return updated.toJSON();
}

async function retryExecution(user, id) {
  const source = await findOwned(user, id);
  if (!TERMINAL.includes(source.status)) throw new AppError('CONFLICT', `Cannot retry an execution that is ${source.status}`);
  const execution = await Execution.create({
    workflow: source.workflow,
    workflowName: source.workflowName,
    owner: source.owner,
    workflowSnapshot: source.workflowSnapshot,
    status: 'PENDING',
    input: source.input,
    triggeredBy: 'retry',
    retryOf: source._id,
    langGraph: orchestrator.langGraphStatus(),
  });
  if (source.workflow) await Workflow.updateOne({ _id: source.workflow }, { $inc: { executionCount: 1 }, $set: { lastExecutedAt: new Date() } });
  await logEvent(execution, { agent: 'monitoring', eventType: 'execution.queued', message: `Retry of execution ${source.id}` });
  broadcastStatus(execution);
  await enqueueExecution({ executionId: execution.id });
  return execution.toJSON();
}

// ---------------------------------------------------------------- delete
/** Deletes finished runs with everything written about them. The runs go last, so a failure part-way can be repeated. */
async function removeRuns(ids) {
  await Promise.all([
    executionLogService.removeFor(ids),
    notificationService.removeFor(ids),
    AgentMemory.deleteMany({ execution: { $in: ids } }),
  ]);
  await Execution.deleteMany({ _id: { $in: ids } });
  return { deleted: ids.length };
}

async function deleteExecution(user, id) {
  const execution = await findOwned(user, id);
  // A cancelled run can still be finishing its last step.
  if (!TERMINAL.includes(execution.status) || activeRuns.has(execution.id)) {
    throw new AppError('CONFLICT', 'This run is still in progress. Cancel it and wait for it to stop first.');
  }
  return removeRuns([execution._id]);
}

/** Deletes all of the user's runs with one finished status, optionally of one workflow. */
async function deleteExecutions(user, { status, workflowId }) {
  const filter = { owner: user.id, status };
  if (workflowId) filter.workflow = workflowId;
  const runs = await Execution.find(filter).select('_id');
  return removeRuns(runs.filter((r) => !activeRuns.has(r.id)).map((r) => r._id));
}

// ---------------------------------------------------------------- worker
async function finalize(execution, result) {
  const now = new Date();
  const startedAt = execution.startedAt || now;
  const base = { nodeStates: result.nodeStates, currentNodeId: null, completedAt: now, durationMs: now - startedAt };

  if (result.status === 'COMPLETED') {
    const done = await transition(execution._id, ACTIVE, { ...base, status: 'COMPLETED', output: result.output });
    if (done) {
      await notificationService.create({
        owner: execution.owner,
        workflow: execution.workflow,
        execution: execution._id,
        type: 'execution.completed',
        title: `"${execution.workflowName}" completed`,
        message: `Finished in ${Math.round(base.durationMs / 100) / 10}s.`,
      });
    }
    return;
  }

  if (result.status === 'FAILED') {
    const failed = await transition(execution._id, ACTIVE, { ...base, status: 'FAILED', error: result.error });
    if (failed) {
      await notificationService.create({
        owner: execution.owner,
        workflow: execution.workflow,
        execution: execution._id,
        type: result.escalated ? 'execution.escalated' : 'execution.failed',
        title: `"${execution.workflowName}" ${result.escalated ? 'needs attention' : 'failed'}`,
        message: `${result.error?.code || 'ERROR'}: ${result.error?.message || 'Unknown error'}`,
      });
    }
    return;
  }

  // PAUSED / CANCELLED were set by the API; only save progress.
  await Execution.updateOne({ _id: execution._id }, { nodeStates: result.nodeStates });
}

/** Queue handler: drives one execution through the orchestrator. */
async function processExecution({ executionId, resume = false }) {
  if (activeRuns.has(executionId)) return; // the running loop will notice the status change itself
  activeRuns.add(executionId);
  try {
    for (;;) {
      const execution = await transition(executionId, resume ? ['RUNNING', 'PENDING'] : ['PENDING'], { status: 'RUNNING' });
      if (!execution) return; // paused or cancelled before it started
      if (!execution.startedAt) {
        execution.startedAt = new Date();
        await Execution.updateOne({ _id: execution._id }, { startedAt: execution.startedAt });
      }

      const ownerId = String(execution.owner);
      const deps = {
        sink: (event) => executionLogService.record({ executionId: execution._id, workflowId: execution.workflow, ownerId }, event),
        persist: async (patch) => {
          await Execution.updateOne({ _id: execution._id }, patch);
          if (patch.currentNodeId !== undefined) broadcastStatus(Object.assign(execution, patch));
        },
        setStatus: async (status, extra = {}) => {
          await transition(execution._id, ACTIVE, { status, ...extra });
        },
        control: {
          check: async () => {
            const current = await Execution.findById(execution._id).select('status').lean();
            if (current?.status === 'PAUSED') return 'pause';
            if (current?.status === 'CANCELLED' || !current) return 'cancel';
            return 'run';
          },
        },
        memory: {
          set: (agent, key, value, confidence) =>
            AgentMemory.findOneAndUpdate(
              { execution: execution._id, agent, key },
              { workflow: execution.workflow, value, confidence, scope: 'execution' },
              { upsert: true }
            ),
        },
        integrations: integrationService.forOwner(execution.owner),
        ai: { runTask: aiService.runTask },
        sleep: (ms) => sleepUnless(ms, async () => (await deps.control.check()) !== 'run'),
      };

      let result;
      try {
        result = await orchestrator.run({
          snapshot: execution.workflowSnapshot,
          input: execution.input,
          resumeStates: resume ? execution.nodeStates : null,
          deps,
        });
      } catch (err) {
        logger.error(`Execution ${executionId} crashed:`, err.stack || err.message);
        result = {
          status: 'FAILED',
          escalated: false,
          nodeStates: execution.nodeStates || {},
          error: { code: 'INTERNAL_ERROR', message: err.message, classification: 'API_FAILURE', nodeId: execution.currentNodeId },
        };
        await logEvent(execution, { agent: 'monitoring', eventType: 'execution.crashed', level: 'error', message: err.message });
      }
      await finalize(execution, result);

      // A resume that arrived while this loop was pausing: keep going in this process.
      if (result.status === 'PAUSED') {
        const now = await Execution.findById(executionId).select('status').lean();
        if (now?.status === 'RUNNING') {
          resume = true;
          continue;
        }
      }
      return;
    }
  } finally {
    activeRuns.delete(executionId);
  }
}

/**
 * On boot: runs that were mid-step when the process stopped are marked FAILED (re-running them
 * could repeat side effects such as sending an email twice; the user can Retry). PENDING runs are
 * kept when the queue is durable (BullMQ), because their jobs are still in Redis.
 */
async function recoverInterrupted({ durableQueue = false } = {}) {
  const statuses = durableQueue ? ['RUNNING', 'RETRYING'] : ['PENDING', 'RUNNING', 'RETRYING'];
  const stuck = await Execution.find({ status: { $in: statuses } });
  for (const execution of stuck) {
    const now = new Date();
    await transition(execution._id, ['PENDING', 'RUNNING', 'RETRYING'], {
      status: 'FAILED',
      completedAt: now,
      durationMs: execution.startedAt ? now - execution.startedAt : 0,
      error: { code: 'INTERRUPTED', message: 'The server restarted while this execution was running. Retry it to run again.', classification: 'TRANSIENT', nodeId: execution.currentNodeId },
    });
    await logEvent(execution, { agent: 'monitoring', eventType: 'execution.interrupted', level: 'error', message: 'Interrupted by a server restart' });
  }
  if (stuck.length) logger.warn(`Marked ${stuck.length} interrupted execution(s) as FAILED`);
}

// ---------------------------------------------------------------- dashboard
async function getStats(user) {
  const owner = new mongoose.Types.ObjectId(user.id);
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const [byStatus, today, recent] = await Promise.all([
    Execution.aggregate([{ $match: { owner } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Execution.countDocuments({ owner, createdAt: { $gte: startOfDay } }),
    Execution.find({ owner }).sort({ createdAt: -1 }).limit(6).select(LIST_FIELDS),
  ]);
  const counts = Object.fromEntries(byStatus.map((s) => [s._id, s.count]));
  const completed = counts.COMPLETED || 0;
  const failed = counts.FAILED || 0;
  return {
    executions: {
      today,
      total: byStatus.reduce((a, s) => a + s.count, 0),
      completed,
      failed,
      running: (counts.RUNNING || 0) + (counts.RETRYING || 0) + (counts.PENDING || 0),
      successRate: completed + failed ? completed / (completed + failed) : null,
    },
    recentExecutions: recent.map((e) => e.toJSON()),
  };
}

module.exports = {
  createExecution,
  listExecutions,
  getExecution,
  getTimeline,
  pauseExecution,
  resumeExecution,
  cancelExecution,
  retryExecution,
  deleteExecution,
  deleteExecutions,
  processExecution,
  recoverInterrupted,
  getStats,
};
