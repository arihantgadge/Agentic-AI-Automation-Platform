/**
 * Thin wrapper around the Socket.IO server. Until config/socket.js attaches a server
 * (Phase 6), every emit is a no-op so services can call these unconditionally.
 */
let io = null;

function attach(server) {
  io = server;
}

function isAttached() {
  return Boolean(io);
}

function emitToExecution(executionId, event, payload) {
  if (io) io.to(`execution:${executionId}`).emit(event, payload);
}

function emitToUser(userId, event, payload) {
  if (io) io.to(`user:${userId}`).emit(event, payload);
}

/**
 * Emits once to the execution room and the owner's room. A single emit to several rooms
 * delivers at most one copy per socket, even when a socket is in both rooms.
 */
function emitToExecutionAndUser(executionId, userId, event, payload) {
  if (!io) return;
  const rooms = [`execution:${executionId}`];
  if (userId) rooms.push(`user:${userId}`);
  io.to(rooms).emit(event, payload);
}

module.exports = { attach, isAttached, emitToExecution, emitToUser, emitToExecutionAndUser };
