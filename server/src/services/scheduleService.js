/**
 * Cron schedules for workflows whose trigger is `trigger.schedule` and whose status is `active`.
 * Each workflow has one schedule with id `wf:<workflowId>`; when it fires, a `scheduled`
 * job creates an execution with triggeredBy: 'schedule'.
 */
const mongoose = require('mongoose');
const Workflow = require('../models/Workflow');
const executionService = require('./executionService');
const { upsertSchedule, removeSchedule, listSchedules } = require('../queues/executionQueue');
const { parseCron, isValidTimezone, nextRuns } = require('../utils/cron');
const logger = require('../utils/logger');

const scheduleId = (workflowId) => `wf:${workflowId}`;

/** The schedule a workflow should have right now, or null. */
function desiredSchedule(workflow) {
  if (!workflow || workflow.status !== 'active' || workflow.trigger?.type !== 'trigger.schedule') return null;
  const pattern = String(workflow.trigger.config?.cron || '').trim();
  const tz = String(workflow.trigger.config?.timezone || '').trim() || 'UTC';
  try {
    parseCron(pattern);
  } catch {
    return null;
  }
  if (!isValidTimezone(tz)) return null;
  return { pattern, tz };
}

/** Brings one workflow's schedule in line with its current state. Never throws. */
async function syncWorkflow(workflowId) {
  const id = String(workflowId);
  try {
    const workflow = mongoose.isValidObjectId(id) ? await Workflow.findById(id).select('status trigger owner') : null;
    const desired = desiredSchedule(workflow);
    if (!desired) {
      await removeSchedule(scheduleId(id));
      return null;
    }
    await upsertSchedule(scheduleId(id), desired, { type: 'schedule', workflowId: id, ownerId: String(workflow.owner) });
    const [next] = nextRuns(desired.pattern, desired.tz, 1);
    logger.info(`Scheduled workflow ${id} (${desired.pattern} ${desired.tz}), next run ${next?.toISOString()}`);
    return { ...desired, next };
  } catch (err) {
    logger.warn(`Could not sync schedule for workflow ${id}: ${err.message}`);
    return null;
  }
}

/** On boot: schedule every active scheduled workflow and drop schedules that no longer apply. */
async function syncAll() {
  const workflows = await Workflow.find({ status: 'active', 'trigger.type': 'trigger.schedule' }).select('_id');
  const wanted = new Set(workflows.map((w) => scheduleId(w._id)));
  for (const w of workflows) await syncWorkflow(w._id);
  const existing = await listSchedules().catch(() => []);
  for (const s of existing) {
    if (s.id?.startsWith('wf:') && !wanted.has(s.id)) await removeSchedule(s.id).catch(() => {});
  }
  if (workflows.length) logger.info(`Synced ${workflows.length} workflow schedule(s)`);
}

/** Queue handler for a fired schedule. */
async function fire({ workflowId, ownerId }) {
  try {
    const execution = await executionService.createExecution({ id: ownerId, role: 'operator' }, workflowId, { triggeredBy: 'schedule' });
    logger.info(`Schedule fired for workflow ${workflowId}: execution ${execution.id}`);
  } catch (err) {
    // The workflow was deleted, archived or became invalid since it was scheduled.
    logger.warn(`Scheduled run of workflow ${workflowId} skipped: ${err.message}`);
    if (err.code === 'NOT_FOUND') await removeSchedule(scheduleId(workflowId)).catch(() => {});
  }
}

/** Next run time for display, or null. */
function nextRunFor(workflow) {
  const desired = desiredSchedule(workflow);
  if (!desired) return null;
  return nextRuns(desired.pattern, desired.tz, 1)[0] || null;
}

module.exports = { syncWorkflow, syncAll, fire, nextRunFor, desiredSchedule };
