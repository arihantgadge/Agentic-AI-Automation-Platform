const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { env } = require('./env');
const logger = require('../utils/logger');

const state = { mode: 'disconnected', memoryServer: null, dbPath: null };

/**
 * Where the fallback mongod keeps its (throwaway) data files. Defaults to server/.mongo-memory
 * instead of the OS temp dir, so a full system drive does not stop local development.
 * Override with MONGO_MEMORY_DIR.
 */
const MEMORY_BASE = path.resolve(process.env.MONGO_MEMORY_DIR || path.join(__dirname, '../../.mongo-memory'));

function freshRunDir() {
  fs.mkdirSync(MEMORY_BASE, { recursive: true });
  // Remove folders left behind by crashed runs.
  fs.readdirSync(MEMORY_BASE)
    .filter((d) => d.startsWith('run-'))
    .forEach((d) => fs.rmSync(path.join(MEMORY_BASE, d), { recursive: true, force: true, maxRetries: 2 }));
  return fs.mkdtempSync(path.join(MEMORY_BASE, 'run-'));
}

async function startInMemory() {
  // Lazy-require so production installs without the dev fallback still work.
  const { MongoMemoryServer } = require('mongodb-memory-server');
  logger.warn('Starting in-memory MongoDB fallback (data is lost on restart)...');
  state.dbPath = freshRunDir();
  state.memoryServer = await MongoMemoryServer.create({ instance: { dbPath: state.dbPath } });
  await mongoose.connect(state.memoryServer.getUri(), { dbName: 'agentflow' });
  state.mode = 'in-memory';
}

async function connectDB() {
  mongoose.set('strictQuery', true);

  // In production the in-memory fallback would silently lose every user's data on restart,
  // so a real MongoDB is required and a bad connection stops the server instead.
  if (env.isProduction && !env.mongoUri) {
    throw new Error('MONGO_URI is required in production (the in-memory database is for local development only)');
  }

  if (env.mongoUri) {
    try {
      await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: env.isProduction ? 15000 : 5000 });
      state.mode = 'mongodb';
      logger.info('MongoDB connected');
      return state.mode;
    } catch (err) {
      if (env.isProduction) throw new Error(`MongoDB connection failed: ${err.message}`);
      logger.warn(`MongoDB connection failed (${err.message}) - falling back to in-memory`);
    }
  } else {
    logger.warn('MONGO_URI not set');
  }

  await startInMemory();
  logger.info('In-memory MongoDB ready');
  return state.mode;
}

async function disconnectDB() {
  await mongoose.disconnect();
  if (state.memoryServer) await state.memoryServer.stop();
  if (state.dbPath) fs.rmSync(state.dbPath, { recursive: true, force: true, maxRetries: 2 });
  state.mode = 'disconnected';
}

function dbStatus() {
  return {
    mode: state.mode,
    connected: mongoose.connection.readyState === 1,
  };
}

module.exports = { connectDB, disconnectDB, dbStatus };
