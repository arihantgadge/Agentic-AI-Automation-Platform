const ExecutionLog = require('../models/ExecutionLog');
const socketService = require('./socketService');

// Process-wide monotonic sequence so timeline order is stable even within one millisecond.
let lastSeq = 0;
function nextSeq() {
  lastSeq = Math.max(lastSeq + 1, Date.now() * 1000);
  return lastSeq;
}

/**
 * Writes one ExecutionLog and emits one Socket.IO event (`agent:<agent>`) for an agent event.
 * @returns the saved log as JSON
 */
async function record({ executionId, workflowId, ownerId }, event) {
  const log = await ExecutionLog.create({
    execution: executionId,
    workflow: workflowId || undefined,
    nodeId: event.nodeId || null,
    agent: event.agent,
    level: event.level,
    eventType: event.eventType,
    message: event.message,
    metadata: event.metadata || {},
    seq: nextSeq(),
    timestamp: event.timestamp || new Date(),
  });
  const payload = {
    id: log.id,
    executionId: String(executionId),
    workflowId: workflowId ? String(workflowId) : null,
    nodeId: log.nodeId,
    agent: log.agent,
    level: log.level,
    eventType: log.eventType,
    message: log.message,
    metadata: log.metadata,
    seq: log.seq,
    timestamp: log.timestamp,
  };
  socketService.emitToExecutionAndUser(executionId, ownerId, `agent:${log.agent}`, payload);
  return payload;
}

async function timeline(executionId) {
  const logs = await ExecutionLog.find({ execution: executionId }).sort({ seq: 1 }).limit(2000);
  return logs.map((l) => l.toJSON());
}

function removeFor(executionIds) {
  return ExecutionLog.deleteMany({ execution: { $in: executionIds } });
}

module.exports = { record, timeline, removeFor };
