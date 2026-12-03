const http = require('http');
const { env, logServiceSummary } = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { initSocket } = require('./config/socket');
const app = require('./app');
const logger = require('./utils/logger');
const executionWorker = require('./queues/workers/executionWorker');
const executionQueue = require('./queues/executionQueue');
const { langGraphStatus } = require('./agents/orchestrator');

async function start() {
  logServiceSummary();
  logger.info(`  ${'langGraph'.padEnd(22)} ${langGraphStatus()}`);
  await connectDB();
  await executionQueue.initQueue();

  const server = http.createServer(app);
  const io = initSocket(server);
  await executionWorker.start();

  server.listen(env.port, () => {
    logger.info(`Agentflow API listening on http://localhost:${env.port}`);
  });

  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    logger.info(`${signal} received, shutting down`);
    io.close();
    server.close();
    await executionQueue.close().catch(() => {});
    await disconnectDB().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  logger.error('Failed to start server:', err);
  process.exit(1);
});
