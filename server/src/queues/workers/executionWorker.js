const { startWorker, backend } = require('../executionQueue');
const executionService = require('../../services/executionService');
const scheduleService = require('../../services/scheduleService');
const { env } = require('../../config/env');
const logger = require('../../utils/logger');

/** Routes queue jobs: fired schedules create executions; 'run' jobs drive one execution. */
function handle(data) {
  if (data?.type === 'schedule') return scheduleService.fire(data);
  return executionService.processExecution(data);
}

/** Starts processing the workflow-executions queue in this process. */
async function start({ concurrency = env.executionConcurrency } = {}) {
  await executionService.recoverInterrupted({ durableQueue: backend() === 'bullmq' });
  startWorker(handle, { concurrency });
  await scheduleService.syncAll();
  logger.info(`Execution worker started (${backend()}, concurrency ${concurrency})`);
}

module.exports = { start };
