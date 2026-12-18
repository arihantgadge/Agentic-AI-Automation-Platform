/**
 * Execution agent: runs one node. Integrations and AI are reached only through
 * the injected `deps.integrations` and `deps.ai` (spec.md §15). Pure otherwise.
 */
const { StepError } = require('../utils/StepError');

/** nodeType -> [provider, action] for integration-backed actions. */
const ACTIONS = {
  'action.gmail.send': ['gmail', 'send'],
  'action.gmail.read': ['gmail', 'read'],
  'action.slack.postMessage': ['slack', 'postMessage'],
  'action.discord.postMessage': ['discord', 'postMessage'],
  'action.sheets.appendRow': ['google-sheets', 'appendRow'],
  'action.sheets.readRange': ['google-sheets', 'readRange'],
  'action.http.request': ['http', 'request'],
};

/** Event triggers that fetch the latest real item when run without an event: nodeType -> [provider, action]. */
const SAMPLE_EVENT = {
  'trigger.gmail.newEmail': ['gmail', 'latest'],
  'trigger.slack.newMessage': ['slack', 'latest'],
};

const MAX_DELAY_SECONDS = 3600;

function triggerOutput(nodeType, config, input) {
  const payload = input && typeof input === 'object' ? input : {};
  const now = new Date().toISOString();
  switch (nodeType) {
    case 'trigger.manual':
      return { input: Object.keys(payload).length ? payload : config.sampleInput ?? {}, triggeredAt: now };
    case 'trigger.schedule':
      return { triggeredAt: now };
    case 'trigger.webhook':
      return { body: payload.body ?? payload, headers: payload.headers ?? {}, query: payload.query ?? {} };
    case 'trigger.gmail.newEmail':
      return {
        from: payload.from ?? '',
        to: payload.to ?? '',
        subject: payload.subject ?? '',
        body: payload.body ?? '',
        messageId: payload.messageId ?? null,
        receivedAt: payload.receivedAt ?? now,
      };
    case 'trigger.slack.newMessage':
      return { text: payload.text ?? '', user: payload.user ?? '', channel: payload.channel ?? config.channel ?? '', ts: payload.ts ?? null };
    default:
      throw new StepError('API_FAILURE', `Unsupported trigger "${nodeType}"`);
  }
}

function compare(left, operator, right) {
  const num = (v) => (v === '' || v === null || v === undefined ? NaN : Number(v));
  switch (operator) {
    case 'equals':
      return String(left ?? '').trim().toLowerCase() === String(right ?? '').trim().toLowerCase();
    case 'notEquals':
      return String(left ?? '').trim().toLowerCase() !== String(right ?? '').trim().toLowerCase();
    case 'contains':
      return String(typeof left === 'object' ? JSON.stringify(left) : left ?? '').toLowerCase().includes(String(right ?? '').toLowerCase());
    case 'greaterThan':
      return num(left) > num(right);
    case 'lessThan':
      return num(left) < num(right);
    case 'exists':
      return !(left === undefined || left === null || left === '');
    default:
      throw new StepError('MISSING_FIELDS', `Unknown operator "${operator}"`);
  }
}

/**
 * @param {object} p
 * @param p.node snapshot node
 * @param p.def catalog definition
 * @param p.config resolved config
 * @param p.input execution input (for triggers)
 * @param p.incoming [{ nodeId, output }] successful upstream outputs (for merge)
 * @param p.deps { integrations: { execute(provider, action, config) }, ai: { runTask(nodeType, config) }, sleep(ms) -> 'done'|'interrupted' }
 */
async function runNode({ node, def, config, input, incoming = [], deps }) {
  const type = node.data.nodeType;

  if (def.category === 'trigger') {
    // Event triggers run by hand have no event to start from: use the newest matching email or message instead.
    const hasEvent = input && typeof input === 'object' && Object.keys(input).length > 0;
    const sample = !hasEvent && deps?.integrations && SAMPLE_EVENT[type];
    if (sample) return triggerOutput(type, config, await deps.integrations.execute(sample[0], sample[1], config));
    return triggerOutput(type, config, input);
  }

  if (def.category === 'action') {
    const route = ACTIONS[type];
    if (!route) throw new StepError('API_FAILURE', `No handler for "${type}"`);
    return deps.integrations.execute(route[0], route[1], config);
  }

  if (def.category === 'ai') return deps.ai.runTask(type, config);

  switch (type) {
    case 'logic.condition':
      return { result: compare(config.field, config.operator, config.value) };
    case 'logic.delay': {
      const seconds = Math.min(Math.max(Number(config.seconds) || 0, 0), MAX_DELAY_SECONDS);
      const outcome = await deps.sleep(seconds * 1000);
      if (outcome === 'interrupted') throw new StepError('INTERRUPTED', 'Delay interrupted by pause or cancel');
      return { waitedSeconds: seconds };
    }
    case 'logic.transform':
      if (!config.mapping || typeof config.mapping !== 'object') throw new StepError('MISSING_FIELDS', 'Mapping must be a JSON object');
      return { result: config.mapping };
    case 'logic.merge':
      return {
        result: config.mode === 'array'
          ? incoming.map((i) => i.output)
          : Object.fromEntries(incoming.map((i) => [i.nodeId, i.output])),
      };
    default:
      throw new StepError('API_FAILURE', `Unsupported node type "${type}"`);
  }
}

module.exports = { runNode, ACTIONS };
