/**
 * The `workflow-executions` queue (spec.md §4.6).
 * - BullMQ on Redis when REDIS_URL is reachable: jobs survive restarts, failed jobs retry
 *   with exponential backoff, and cron schedules are BullMQ job schedulers.
 * - Otherwise an in-memory queue with the same interface.
 *
 * Jobs: 'run' { executionId, resume? } and 'scheduled' { type: 'schedule', workflowId, ownerId }.
 */
const { InMemoryQueue } = require('./inMemoryQueue');
const { connectRedis } = require('./redis');
const logger = require('../utils/logger');

const QUEUE_NAME = 'workflow-executions';
const JOB_DEFAULTS = {
  attempts: 3, // infrastructure failures only; step-level retries happen inside the orchestrator
  backoff: { type: 'exponential', delay: 2000 },
  removeOnComplete: { count: 1000 },
  removeOnFail: { count: 1000 },
};

const state = { backend: 'in-memory', queue: new InMemoryQueue(QUEUE_NAME), worker: null, connection: null };

/** Connects to Redis if configured; call once at startup before enqueueing. */
async function initQueue() {
  const connection = await connectRedis();
  if (!connection) return state.backend;
  const { Queue } = require('bullmq');
  state.connection = connection;
  state.queue = new Queue(QUEUE_NAME, { connection, defaultJobOptions: JOB_DEFAULTS });
  state.queue.on('error', (err) => logger.warn(`[bullmq] queue error: ${err.message}`));
  state.backend = 'bullmq';
  logger.info('Execution queue: BullMQ on Redis');
  return state.backend;
}

function backend() {
  return state.backend;
}

/** @param {{ executionId: string, resume?: boolean }} data */
function enqueueExecution(data, { delay = 0 } = {}) {
  if (state.backend === 'bullmq') return state.queue.add('run', data, { delay });
  return state.queue.add('run', data, { delay, attempts: JOB_DEFAULTS.attempts, backoff: JOB_DEFAULTS.backoff });
}

function startWorker(handler, { concurrency = 2 } = {}) {
  if (state.backend === 'bullmq') {
    const { Worker } = require('bullmq');
    // Workers need their own blocking connection.
    state.worker = new Worker(QUEUE_NAME, (job) => handler(job.data), { connection: state.connection.duplicate(), concurrency });
    state.worker.on('failed', (job, err) => logger.warn(`[bullmq] job ${job?.id} failed (attempt ${job?.attemptsMade}): ${err.message}`));
    state.worker.on('error', (err) => logger.warn(`[bullmq] worker error: ${err.message}`));
    return;
  }
  state.queue.process((job) => handler(job.data), { concurrency });
}

// ---------------------------------------------------------------- cron schedules
/** Creates or replaces the schedule `id` (cron pattern + timezone). */
function upsertSchedule(id, { pattern, tz }, data) {
  const template = { name: 'scheduled', data };
  if (state.backend === 'bullmq') return state.queue.upsertJobScheduler(id, { pattern, tz: tz || 'UTC' }, template);
  return state.queue.upsertSchedule(id, { pattern, tz }, template);
}

function removeSchedule(id) {
  if (state.backend === 'bullmq') return state.queue.removeJobScheduler(id);
  return state.queue.removeSchedule(id);
}

async function listSchedules() {
  if (state.backend === 'bullmq') {
    const list = await state.queue.getJobSchedulers(0, -1);
    return list.map((s) => ({ id: s.key || s.id, pattern: s.pattern, tz: s.tz, next: s.next ? new Date(s.next) : null }));
  }
  return state.queue.listSchedules();
}

async function close() {
  await state.worker?.close().catch(() => {});
  await state.queue?.close().catch(() => {});
  if (state.connection) state.connection.disconnect();
}

module.exports = { QUEUE_NAME, initQueue, backend, enqueueExecution, startWorker, upsertSchedule, removeSchedule, listSchedules, close };
