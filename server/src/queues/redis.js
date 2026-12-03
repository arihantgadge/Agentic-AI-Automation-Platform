/**
 * Redis connection for BullMQ. Returns null (in-memory fallback) when REDIS_URL is unset
 * or Redis cannot be reached at startup.
 */
const { Redis } = require('ioredis');
const { env } = require('../config/env');
const logger = require('../utils/logger');

const CONNECT_TIMEOUT_MS = 5000;
const state = { status: env.redisUrl ? 'connecting' : 'not-configured', error: null };

async function connectRedis() {
  if (!env.redisUrl) return null;
  const client = new Redis(env.redisUrl, {
    maxRetriesPerRequest: null, // required by BullMQ workers
    enableReadyCheck: true,
    lazyConnect: true,
    connectTimeout: CONNECT_TIMEOUT_MS,
    retryStrategy: (times) => Math.min(times * 500, 5000),
  });
  client.on('error', (err) => {
    if (state.status === 'connected') logger.warn(`Redis error: ${err.message}`);
    state.error = err.message;
  });
  client.on('ready', () => {
    state.status = 'connected';
  });
  client.on('end', () => {
    state.status = 'disconnected';
  });

  try {
    await Promise.race([
      client.connect(),
      new Promise((_, reject) => setTimeout(() => reject(new Error(`timed out after ${CONNECT_TIMEOUT_MS / 1000}s`)), CONNECT_TIMEOUT_MS)),
    ]);
    await client.ping();
    state.status = 'connected';
    logger.info('Redis connected');
    return client;
  } catch (err) {
    state.status = 'unavailable';
    state.error = err.message;
    logger.warn(`Redis unavailable (${err.message}) - using the in-memory queue`);
    client.disconnect();
    return null;
  }
}

function redisStatus() {
  return { ...state };
}

module.exports = { connectRedis, redisStatus };
