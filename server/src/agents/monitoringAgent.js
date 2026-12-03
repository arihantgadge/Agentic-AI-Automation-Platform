/**
 * Monitoring agent: turns every agent step into a timeline event and hands it to the sink.
 * The sink (supplied by executionService) writes one ExecutionLog and emits one Socket.IO event.
 * Pure: no database or HTTP access here.
 */
const LEVELS = new Set(['info', 'warning', 'error', 'success']);
const SECRET_KEYS = /token|secret|password|authorization|api[-_]?key/i;

/** Strips anything that looks like a credential from event metadata. */
function redact(value, depth = 0) {
  if (depth > 6 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, SECRET_KEYS.test(k) ? '[redacted]' : redact(v, depth + 1)])
    );
  }
  if (typeof value === 'string' && value.length > 4000) return `${value.slice(0, 4000)}…`;
  return value;
}

function createMonitor(sink) {
  return {
    /**
     * @param {'planner'|'execution'|'validation'|'recovery'|'monitoring'} agent
     */
    async emit(agent, eventType, { level = 'info', message = '', nodeId = null, metadata = {} } = {}) {
      const event = {
        agent,
        eventType,
        level: LEVELS.has(level) ? level : 'info',
        message,
        nodeId,
        metadata: redact(metadata),
        timestamp: new Date(),
      };
      await sink(event);
      return event;
    },
  };
}

module.exports = { createMonitor, redact };
