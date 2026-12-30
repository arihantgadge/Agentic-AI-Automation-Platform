/** Whole runs through all five agents, with pretend apps and a pretend AI model. */
const { step, arrow, chain, pretendApps, runAgents } = require('./helpers');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { redact } = require('../src/agents/monitoringAgent');
const { StepError } = require('../src/utils/StepError');

const email = { from: 'billing@acme.example', subject: 'Invoice 142', body: 'Please pay 7,670 rupees by Friday.' };
const ai = async () => ({ summary: 'Pay 7,670 by Friday' });

/** New email -> summary -> row in a sheet -> Slack message. */
const emailWorkflow = (spreadsheetId = 'sheet-1') => chain(
  step('mail', 'trigger.gmail.newEmail'),
  step('sum', 'ai.summarize', { text: '{{mail.output.body}}' }),
  step('row', 'action.sheets.appendRow', { spreadsheetId, sheetName: 'Sheet1', values: '["{{mail.output.from}}","{{sum.output.summary}}"]' }),
  step('post', 'action.slack.postMessage', { channel: '#general', text: 'New email: {{sum.output.summary}}' }),
);

/** Slack that fails with `error` the first `times` times. */
const slackThatFails = (error, times = Infinity) => {
  let failures = 0;
  return pretendApps({
    'slack.postMessage': () => {
      if (failures < times) {
        failures += 1;
        throw error;
      }
      return { ts: '1', channel: 'C1' };
    },
  });
};

test('an email becomes a sheet row and a Slack message', async () => {
  const apps = pretendApps();
  const read = [];
  const run = await runAgents(emailWorkflow(), { input: email, apps, ai: async (_type, { text }) => { read.push(text); return ai(); } });

  assert.equal(run.status, 'COMPLETED');
  assert.deepEqual(read, [email.body], 'the AI step reads the email itself');
  assert.deepEqual(apps.callsTo('google-sheets.appendRow')[0].config.values, ['billing@acme.example', 'Pay 7,670 by Friday']);
  assert.equal(apps.callsTo('slack.postMessage')[0].config.text, 'New email: Pay 7,670 by Friday');
});

test('a saved workflow with shortened placeholders still delivers the real values', async () => {
  const apps = pretendApps();
  const read = [];
  const shortened = JSON.parse(JSON.stringify(emailWorkflow()).replaceAll('.output.', '.'));
  const run = await runAgents(shortened, { input: email, apps, ai: async (_type, { text }) => { read.push(text); return ai(); } });

  assert.equal(run.status, 'COMPLETED');
  assert.deepEqual(read, [email.body]);
  assert.deepEqual(apps.callsTo('google-sheets.appendRow')[0].config.values, ['billing@acme.example', 'Pay 7,670 by Friday']);
  assert.equal(apps.callsTo('slack.postMessage')[0].config.text, 'New email: Pay 7,670 by Friday');
});

test('a field name may contain spaces', async () => {
  const apps = pretendApps();
  await runAgents(chain(
    step('mail', 'trigger.gmail.newEmail'),
    step('ask', 'ai.extractFields', { text: '{{mail.output.body}}', fields: 'metal, ring size' }),
    step('row', 'action.sheets.appendRow', { spreadsheetId: 'sheet-1', sheetName: 'Sheet1', values: '["{{ask.output.fields.ring size}}","{{ ask.fields.ring size }}"]' }),
  ), { input: email, apps, ai: async () => ({ fields: { metal: 'gold', 'ring size': 6 } }) });

  assert.deepEqual(apps.callsTo('google-sheets.appendRow')[0].config.values, [6, 6]);
});

test('a placeholder that cannot be filled in is never passed over in silence', async () => {
  const apps = pretendApps();
  const text = 'Hi {{customer.name}}, {{sum.summary}}{{sum.sumary}}{{gone.output.summary}}';
  const run = await runAgents(chain(
    step('mail', 'trigger.gmail.newEmail'),
    step('sum', 'ai.summarize', { text: '{{mail.output.body}}' }),
    step('post', 'action.slack.postMessage', { channel: '#general', text }),
  ), { input: email, apps, ai });

  assert.equal(apps.callsTo('slack.postMessage')[0].config.text, 'Hi {{customer.name}}, Pay 7,670 by Friday', 'text that names no step is left alone');
  const [warning, ...others] = run.timeline.filter((e) => e.level === 'warning');
  assert.deepEqual(others, []);
  assert.equal(warning.nodeId, 'post');
  assert.match(warning.message, /3 placeholder\(s\) could not be filled in/);
  assert.deepEqual(warning.metadata.unresolved, ['{{customer.name}}', 'sum.output.sumary', 'gone.output.summary']);
});

test('the timeline shows what every agent did', async () => {
  const run = await runAgents(emailWorkflow(), { input: email, ai });
  const eventsOf = (agent) => run.timeline.filter((e) => e.agent === agent).map((e) => e.eventType);

  assert.deepEqual(eventsOf('planner'), ['plan.created']);
  assert.deepEqual(eventsOf('validation'), Array(4).fill('validation.passed'));
  assert.deepEqual(eventsOf('execution'), Array(4).fill(['node.started', 'node.completed']).flat());
  assert.deepEqual(eventsOf('monitoring'), ['execution.started', 'execution.completed']);
});

test('a busy service is tried again, and finished steps are not repeated', async () => {
  const apps = slackThatFails(new StepError('TRANSIENT', 'Slack is busy'), 2);
  const run = await runAgents(emailWorkflow(), { input: email, apps, ai });

  assert.equal(run.status, 'COMPLETED');
  assert.deepEqual(run.waits, [1000, 2000]);
  assert.deepEqual(run.statuses, ['RETRYING', 'RUNNING', 'RETRYING', 'RUNNING']);
  assert.equal(apps.callsTo('google-sheets.appendRow').length, 1, 'only one row, although Slack needed three tries');
});

test('a service that stays down is given up after 3 retries', async () => {
  const apps = slackThatFails(new StepError('TRANSIENT', 'Slack is down'));
  const run = await runAgents(emailWorkflow(), { input: email, apps, ai });

  assert.equal(run.status, 'FAILED');
  assert.equal(apps.callsTo('slack.postMessage').length, 4);
  assert.deepEqual(run.waits, [1000, 2000, 4000]);
});

test('an expired login stops the run at once and names the step', async () => {
  const apps = slackThatFails(new StepError('AUTH_EXPIRED', 'Slack login expired'));
  const run = await runAgents(emailWorkflow(), { input: email, apps, ai });

  assert.equal(run.status, 'FAILED');
  assert.equal(run.error.nodeId, 'post');
  assert.deepEqual(run.waits, []);
  assert.match(run.timeline.find((e) => e.eventType === 'recovery.escalate').message, /reconnect/);
});

test('an empty setting is caught before the app is called', async () => {
  const apps = pretendApps();
  const run = await runAgents(emailWorkflow(''), { input: email, apps, ai });

  assert.equal(run.status, 'FAILED');
  assert.match(run.error.message, /missing spreadsheetId/);
  assert.equal(apps.calls.length, 0);
});

test('an incomplete answer is caught after the step', async () => {
  const run = await runAgents(emailWorkflow(), { input: email, ai: async () => ({}) });

  assert.equal(run.status, 'FAILED');
  assert.equal(run.error.nodeId, 'sum');
  assert.match(run.error.message, /missing summary/);
});

test('only the branch that matches runs', async () => {
  const workflow = {
    nodes: [
      step('start', 'trigger.manual'),
      step('big', 'logic.condition', { field: '{{start.output.input.amount}}', operator: 'greaterThan', value: '500' }),
      step('yes', 'action.slack.postMessage', { channel: '#managers', text: 'Big invoice' }),
      step('no', 'action.slack.postMessage', { channel: '#general', text: 'Small invoice' }),
    ],
    edges: [arrow('start', 'big'), arrow('big', 'yes', 'true'), arrow('big', 'no', 'false')],
  };
  const channelsFor = async (amount) => {
    const apps = pretendApps();
    await runAgents(workflow, { input: { amount }, apps });
    return apps.calls.map((c) => c.config.channel);
  };

  assert.deepEqual(await channelsFor(900), ['#managers']);
  assert.deepEqual(await channelsFor(100), ['#general']);
});

test('resume carries on where pause stopped, without repeating a step', async () => {
  const apps = pretendApps();
  // The agents look for a pause before each step: let three steps run, then pause before Slack.
  let looks = 0;
  const signal = () => {
    looks += 1;
    return looks > 3 ? 'pause' : 'run';
  };
  const paused = await runAgents(emailWorkflow(), { input: email, apps, ai, signal });
  assert.equal(paused.status, 'PAUSED');
  assert.deepEqual(apps.calls.map((c) => c.app), ['google-sheets.appendRow']);

  const resumed = await runAgents(emailWorkflow(), { input: email, apps, ai, resumeStates: paused.nodeStates });
  assert.equal(resumed.status, 'COMPLETED');
  assert.deepEqual(apps.calls.map((c) => c.app), ['google-sheets.appendRow', 'slack.postMessage']);
  assert.equal(apps.callsTo('slack.postMessage')[0].config.text, 'New email: Pay 7,670 by Friday', 'the summary was remembered');
});

test('cancel stops before the next step', async () => {
  const apps = pretendApps();
  const run = await runAgents(emailWorkflow(), { input: email, apps, ai, signal: () => 'cancel' });

  assert.equal(run.status, 'CANCELLED');
  assert.equal(apps.calls.length, 0);
});

test('passwords and tokens never reach the timeline', () => {
  const event = { channel: '#general', accessToken: 'abc', headers: { Authorization: 'Bearer abc' }, user: { password: 'abc' } };

  assert.deepEqual(redact(event), {
    channel: '#general',
    accessToken: '[redacted]',
    headers: { Authorization: '[redacted]' },
    user: { password: '[redacted]' },
  });
});
