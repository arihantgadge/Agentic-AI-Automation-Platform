/**
 * Shared test tools. Load this file first: it blanks every key and address before the app reads its
 * config, so no test can reach a real database, AI model, inbox or Slack channel.
 */
const path = require('path');

[
  'MONGO_URI', 'REDIS_URL', 'OPENROUTER_API_KEY', 'GEMINI_API_KEY', 'GEMINI_MODEL',
  'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET', 'DISCORD_BOT_TOKEN',
].forEach((name) => {
  process.env[name] = '';
});
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'only-for-tests';
process.env.DOTENV_CONFIG_QUIET = 'true';
// Not the folder a running dev server uses: starting a database there would delete its files.
process.env.MONGO_MEMORY_DIR = path.join(__dirname, '../.mongo-memory/tests');

const logger = require('../src/utils/logger');
const orchestrator = require('../src/agents/orchestrator');

// Keep the results readable. Errors are still printed.
logger.info = () => {};
logger.warn = () => {};

/** One step of a workflow, as the editor saves it. */
const step = (id, nodeType, config = {}) => ({
  id,
  type: 'agentNode',
  position: { x: 0, y: 0 },
  data: { label: id, nodeType, category: nodeType.split('.')[0], config },
});

/** An arrow between two steps. `branch` is "true" or "false" when it leaves a condition. */
const arrow = (source, target, branch = null) => ({ id: `${source}-${target}`, source, target, sourceHandle: branch });

/** A workflow whose steps run one after the other. */
const chain = (...nodes) => ({ nodes, edges: nodes.slice(1).map((node, i) => arrow(nodes[i].id, node.id)) });

/**
 * Pretend Gmail, Sheets, Slack, Discord and web pages. They write down what they were asked to do.
 * Pass e.g. { 'slack.postMessage': () => { throw … } } to make one of them behave differently.
 */
function pretendApps(special = {}) {
  const answers = {
    'gmail.send': { messageId: 'm1', threadId: 't1' },
    'google-sheets.appendRow': { updatedRange: 'Sheet1!A2:C2', updatedRows: 1 },
    'google-sheets.readRange': { values: [['CONTENT-SHEET', '12']], rowCount: 1 },
    'slack.postMessage': { ts: '1', channel: 'C1' },
    'discord.postMessage': { messageId: 'd1', channelId: '1' },
    'http.request': { status: 200, data: 'CONTENT-PAGE' },
    ...special,
  };
  const calls = [];
  const execute = async (provider, action, config) => {
    const app = `${provider}.${action}`;
    calls.push({ app, config });
    return typeof answers[app] === 'function' ? answers[app](config) : answers[app];
  };
  return { calls, execute, callsTo: (app) => calls.filter((c) => c.app === app) };
}

/**
 * Runs a workflow through the real agents. Only the outside world is pretend: the apps, the AI model,
 * the database and the clock. Returns the outcome with the timeline and every wait, in milliseconds.
 */
async function runAgents(workflow, { input = {}, apps = pretendApps(), ai = async () => ({}), signal = () => 'run', resumeStates = null } = {}) {
  const timeline = [];
  const statuses = [];
  const waits = [];
  const outcome = await orchestrator.run({
    snapshot: workflow,
    input,
    resumeStates,
    deps: {
      sink: async (event) => timeline.push(event),
      persist: async () => {},
      setStatus: async (status) => statuses.push(status),
      memory: { set: async () => {} },
      control: { check: async () => signal() },
      integrations: apps,
      ai: { runTask: ai },
      sleep: async (ms) => {
        waits.push(ms);
        return 'done';
      },
    },
  });
  return { ...outcome, timeline, statuses, waits };
}

module.exports = { step, arrow, chain, pretendApps, runAgents };
