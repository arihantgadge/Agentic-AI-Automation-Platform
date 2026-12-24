/** The planner puts the steps in order and says how likely the run is to succeed. */
const { step, arrow, chain } = require('./helpers');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { plan } = require('../src/agents/plannerAgent');

const start = step('start', 'trigger.manual');
const summarize = (id, text = 'Hello') => step(id, 'ai.summarize', { text });
const postTo = (channel) => step('post', 'action.slack.postMessage', { channel, text: 'Hello' });

test('every step comes after the steps it needs', () => {
  // Saved in a mixed-up order on purpose: only the arrows count.
  const result = plan({
    nodes: [summarize('last'), summarize('right'), start, summarize('left')],
    edges: [arrow('start', 'left'), arrow('start', 'right'), arrow('left', 'last'), arrow('right', 'last')],
  });

  assert.equal(result.plan[0], 'start');
  assert.deepEqual(result.plan.slice(1, 3).sort(), ['left', 'right']);
  assert.equal(result.plan[3], 'last');
});

test('a workflow with a loop is refused', () => {
  const loop = {
    nodes: [start, summarize('a'), summarize('b')],
    edges: [arrow('start', 'a'), arrow('a', 'b'), arrow('b', 'a')],
  };

  assert.throws(() => plan(loop), { code: 'PLANNING_FAILED', message: /loop/ });
});

test('a workflow needs exactly one trigger', () => {
  assert.throws(() => plan(chain(summarize('a'))), { code: 'PLANNING_FAILED', message: /no trigger/ });
  assert.throws(() => plan(chain(start, step('second', 'trigger.schedule'))), { code: 'PLANNING_FAILED', message: /more than one/ });
});

test('a step that is not connected does not run', () => {
  const result = plan({ nodes: [start, summarize('a'), summarize('lonely')], edges: [arrow('start', 'a')] });

  assert.deepEqual(result.plan, ['start', 'a']);
  assert.match(result.reasoning.join(), /not connected/);
});

test('the confidence score drops for everything that can go wrong', () => {
  const score = (...steps) => plan(chain(...steps)).confidence;

  assert.equal(score(start, summarize('a')), 1);
  assert.equal(score(start, postTo('#general')), 0.95, 'one connected app');
  assert.equal(score(start, postTo('')), 0.7, 'one connected app, and its channel is missing');
  assert.equal(score(start, summarize('a', '{{b.output.summary}}'), summarize('b')), 0.9, 'reads a step that runs later');
});

test('the email to Sheet to Slack workflow scores 85%', () => {
  const { confidence } = plan(chain(
    step('mail', 'trigger.gmail.newEmail'),
    summarize('sum', '{{mail.output.body}}'),
    step('row', 'action.sheets.appendRow', { spreadsheetId: 'sheet-1', sheetName: 'Sheet1', values: '["{{sum.output.summary}}"]' }),
    postTo('#general'),
  ));

  assert.equal(confidence, 0.85, 'Gmail, Sheets and Slack cost 5 points each');
});
