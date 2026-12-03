const express = require('express');
const { env, serviceSummary } = require('../config/env');
const { dbStatus } = require('../config/db');
const { redisStatus } = require('../queues/redis');
const { backend } = require('../queues/executionQueue');
const socketService = require('../services/socketService');
const { langGraphStatus } = require('../agents/orchestrator');

const router = express.Router();

router.get('/', (_req, res) => {
  const db = dbStatus();
  const redis = redisStatus();
  const queue = backend();
  res.status(db.connected ? 200 : 503).json({
    success: db.connected,
    data: {
      status: db.connected ? 'ok' : 'degraded',
      uptimeSeconds: Math.round(process.uptime()),
      environment: env.nodeEnv,
      timestamp: new Date().toISOString(),
      services: {
        ...serviceSummary(),
        mongo: db.mode,
        redis: queue === 'bullmq' ? `connected (${redis.status})` : redis.status === 'not-configured' ? 'fallback (in-memory)' : `fallback (in-memory, Redis ${redis.status})`,
        queue,
        socket: socketService.isAttached() ? 'ready' : 'not-started',
        langGraph: langGraphStatus(),
      },
    },
  });
});

module.exports = router;
