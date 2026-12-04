/**
 * Socket.IO server (spec.md §4.8).
 * - The handshake must carry the same JWT as the REST API: io(url, { auth: { token } }).
 * - Every socket joins `user:<userId>` (notifications, dashboard activity, status changes).
 * - Clients follow one run with `execution:subscribe` (ownership checked) -> room `execution:<id>`.
 * Events emitted by services: agent:planner|execution|validation|recovery|monitoring,
 * execution:status, notification:new.
 */
const { Server } = require('socket.io');
const mongoose = require('mongoose');
const { env } = require('./env');
const { verifyToken } = require('../services/authService');
const socketService = require('../services/socketService');
const Execution = require('../models/Execution');
const logger = require('../utils/logger');

const MAX_SUBSCRIPTIONS = 20;

function initSocket(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: env.clientUrls, credentials: true },
    maxHttpBufferSize: 64 * 1024,
    pingInterval: 20000,
    pingTimeout: 20000,
  });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('UNAUTHORIZED'));
    try {
      const payload = verifyToken(token);
      socket.data.user = { id: payload.sub, role: payload.role };
      return next();
    } catch {
      return next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket) => {
    const { user } = socket.data;
    socket.join(`user:${user.id}`);
    socket.data.subscriptions = new Set();

    socket.on('execution:subscribe', async (executionId, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        if (!mongoose.isValidObjectId(executionId)) return reply({ ok: false, error: 'NOT_FOUND' });
        if (socket.data.subscriptions.size >= MAX_SUBSCRIPTIONS) return reply({ ok: false, error: 'TOO_MANY_SUBSCRIPTIONS' });
        const filter = { _id: executionId };
        if (user.role !== 'admin') filter.owner = user.id;
        const exists = await Execution.exists(filter);
        if (!exists) return reply({ ok: false, error: 'NOT_FOUND' });
        socket.join(`execution:${executionId}`);
        socket.data.subscriptions.add(String(executionId));
        return reply({ ok: true });
      } catch (err) {
        logger.warn(`execution:subscribe failed: ${err.message}`);
        return reply({ ok: false, error: 'INTERNAL_ERROR' });
      }
    });

    socket.on('execution:unsubscribe', (executionId) => {
      socket.leave(`execution:${executionId}`);
      socket.data.subscriptions.delete(String(executionId));
    });
  });

  socketService.attach(io);
  logger.info('Socket.IO ready');
  return io;
}

module.exports = { initSocket };
