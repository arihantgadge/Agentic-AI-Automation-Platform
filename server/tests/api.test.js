/** The real API with a throwaway database. Only Gmail, Google Sheets and Slack are pretend. */
const { step, chain, pretendApps } = require('./helpers');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { setTimeout: wait } = require('node:timers/promises');

// No request log in between the test results.
require.cache[require.resolve('morgan')] = { loaded: true, exports: () => (_req, _res, next) => next() };

const app = require('../src/app');
const { connectDB, disconnectDB, dbStatus } = require('../src/config/db');
const ExecutionLog = require('../src/models/ExecutionLog');
const Notification = require('../src/models/Notification');
const queue = require('../src/queues/executionQueue');
const worker = require('../src/queues/workers/executionWorker');
const integrationService = require('../src/services/integrationService');

let server;

before(async () => {
  await connectDB();
  assert.equal(dbStatus().mode, 'in-memory', 'tests must never run against a real database');
  await queue.initQueue();
  await worker.start();
  server = app.listen(0); // any free port
  await once(server, 'listening');
});

after(async () => {
  server.close();
  await queue.close();
  await disconnectDB();
});

async function request(token, method, path, body) {
  const response = await fetch(`http://localhost:${server.address().port}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, ...(await response.json()) };
}

/** Registers someone and returns a function that calls the API as that person. */
async function signUp(name) {
  const { data } = await request(null, 'POST', '/auth/register', { name, email: `${name}@example.com`, password: 'Passw0rd!x' });
  return (method, path, body) => request(data.token, method, path, body);
}

/** Saves a workflow with one step after a manual trigger and returns its id. */
async function save(as, name, node) {
  const { data } = await as('POST', '/workflows', { name, ...chain(step('start', 'trigger.manual'), node) });
  return data.id;
}

const works = step('sum', 'ai.summarize', { text: 'Hello there' });
const fails = step('post', 'action.slack.postMessage', { channel: '#general', text: 'Hi' }); // Slack is not connected
const takesLong = step('nap', 'logic.delay', { seconds: 60 });

/** Starts a workflow and waits until the run reaches one of these statuses. */
async function run(as, workflowId, { until = ['COMPLETED', 'FAILED'], input = {} } = {}) {
  const { data } = await as('POST', `/workflows/${workflowId}/execute`, { input });
  for (let i = 0; i < 100; i += 1) {
    const execution = (await as('GET', `/executions/${data.id}`)).data;
    if (until.includes(execution.status)) return execution;
    await wait(100);
  }
  throw new Error(`The run did not become ${until.join(' or ')}`);
}

const stats = async (as) => (await as('GET', '/workflows/dashboard')).data.executions;

test('nothing works without signing in', async () => {
  const as = await signUp('asha');

  assert.equal((await as('GET', '/auth/me')).data.user.email, 'asha@example.com');
  assert.equal((await request(null, 'GET', '/workflows')).status, 401);
  assert.equal((await request('a-made-up-token', 'GET', '/workflows')).status, 401);
  assert.equal((await request(null, 'POST', '/auth/login', { email: 'asha@example.com', password: 'wrong-password' })).status, 401);
});

test('one sentence becomes a finished run', async (t) => {
  const apps = pretendApps();
  t.mock.method(integrationService, 'forOwner', () => apps);
  const as = await signUp('ben');

  const sentence = 'When a new email arrives, extract the vendor and amount, add a row to my Google Sheet and post to #finance on Slack';
  const { data } = await as('POST', '/workflows/generate', { prompt: sentence, save: true });
  assert.deepEqual(data.workflow.validation.warnings.map((w) => w.message), ['"Append sheet row" is missing: spreadsheetId'], 'only the Sheet link is left for the user');

  const { id, nodes, edges } = data.workflow;
  nodes.find((n) => n.data.nodeType === 'action.sheets.appendRow').data.config.spreadsheetId = 'https://docs.google.com/spreadsheets/d/example-sheet-id/edit';
  await as('PUT', `/workflows/${id}`, { nodes, edges });

  const execution = await run(as, id, { input: { from: 'billing@acme.example', subject: 'Invoice', body: 'vendor: Acme\namount: 7670' } });
  assert.equal(execution.status, 'COMPLETED');
  assert.deepEqual(apps.callsTo('google-sheets.appendRow')[0].config.values, ['Acme', '7670']);
  assert.match(apps.callsTo('slack.postMessage')[0].config.text, /Acme[^]*7670/);

  const { events } = (await as('GET', `/executions/${execution.id}/timeline`)).data;
  assert.deepEqual([...new Set(events.map((e) => e.agent))].sort(), ['execution', 'monitoring', 'planner', 'validation']);
});

test('people cannot see or delete the runs of others', async () => {
  const [owner, stranger] = [await signUp('carla'), await signUp('dan')];
  const { id } = await run(owner, await save(owner, 'Mine', works));

  assert.equal((await stranger('GET', `/executions/${id}`)).status, 404);
  assert.equal((await stranger('DELETE', `/executions/${id}`)).status, 404);
  assert.equal((await owner('GET', `/executions/${id}`)).status, 200);
});

test('all failed runs can be deleted at once, and the success rate follows', async () => {
  const as = await signUp('ella');
  const [good, bad] = [await save(as, 'Works', works), await save(as, 'Fails', fails)];
  await run(as, good);
  const failed = [await run(as, bad), await run(as, bad), await run(as, bad)];
  assert.equal((await stats(as)).successRate, 0.25);

  assert.equal((await as('DELETE', '/executions?status=FAILED')).data.deleted, 3);

  const { total, completed, successRate } = await stats(as);
  assert.deepEqual({ total, completed, successRate }, { total: 1, completed: 1, successRate: 1 });
  const ids = failed.map((execution) => execution.id);
  assert.equal(await ExecutionLog.countDocuments({ execution: { $in: ids } }), 0, 'their timelines are gone');
  assert.equal(await Notification.countDocuments({ execution: { $in: ids } }), 0, 'their notifications are gone');
});

test('a delete request that does not say which runs is refused', async () => {
  const as = await signUp('finn');
  await run(as, await save(as, 'Works', works));

  assert.equal((await as('DELETE', '/executions')).status, 400);
  assert.equal((await as('DELETE', '/executions?status=RUNNING')).status, 400);
  assert.equal((await stats(as)).total, 1);
});

test('a run in progress cannot be deleted until it is cancelled', async () => {
  const as = await signUp('gita');
  const { id } = await run(as, await save(as, 'Slow', takesLong), { until: ['RUNNING'] });

  const refused = await as('DELETE', `/executions/${id}`);
  assert.equal(refused.status, 409);
  assert.match(refused.error.message, /Cancel it/);

  await as('POST', `/executions/${id}/cancel`);
  let deleted;
  for (let i = 0; i < 50 && deleted?.status !== 200; i += 1) {
    await wait(100); // the step that was running needs a moment to stop
    deleted = await as('DELETE', `/executions/${id}`);
  }
  assert.equal(deleted.status, 200);
  assert.equal(await ExecutionLog.countDocuments({ execution: id }), 0);
});
