/** What happens when Gemini is busy or gives a bad answer. This is Google's real SDK, talking to a pretend Gemini. */
require('./helpers');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { env } = require('../src/config/env');
const { decide } = require('../src/agents/recoveryAgent');

env.gemini.apiKey = 'pretend-key';

const NEWEST = 'gemini-3.8-flash';
const OLDER = 'gemini-3.7-flash';
const LITE = 'gemini-3.5-flash-lite';

let ai; // a fresh copy for every test, because the app remembers which models failed
beforeEach(() => {
  delete require.cache[require.resolve('../src/services/aiService')];
  ai = require('../src/services/aiService');
});

const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * Puts a pretend Gemini in place of the internet.
 * @param answer model name -> the text it writes, or an error status such as 503
 * @returns the names of the models that were asked, in order
 */
function pretendGemini(answer) {
  const asked = [];
  globalThis.fetch = async (url) => {
    const model = String(url).match(/models\/([^:/?]+):generateContent/)?.[1];
    if (!model) return reply(200, { models: [OLDER, LITE, NEWEST].map((name) => ({ name: `models/${name}`, supportedGenerationMethods: ['generateContent'] })) });
    asked.push(model);
    const result = answer(model);
    if (typeof result === 'number') return reply(result, { error: { code: result, message: `Pretend error ${result}` } });
    return reply(200, { candidates: [{ content: { role: 'model', parts: [{ text: result }] } }] });
  };
  return asked;
}

const summarize = () => ai.runTask('ai.summarize', { text: 'A long email' });

test('the newest model is asked first', async () => {
  const asked = pretendGemini(() => 'Short.');

  assert.deepEqual(await summarize(), { summary: 'Short.', _provider: 'gemini', _model: NEWEST });
  assert.deepEqual(asked, [NEWEST]);
});

test('when it is overloaded, a lighter model answers', async () => {
  const asked = pretendGemini((model) => (model === NEWEST ? 503 : 'Short.'));

  assert.equal((await summarize())._model, LITE);
  assert.deepEqual(asked, [NEWEST, LITE], 'not the older full-size model: it is often the same busy one');
});

test('a model that has just failed is not asked first again', async () => {
  const asked = pretendGemini((model) => (model === NEWEST ? 503 : 'Short.'));

  await summarize();
  await summarize();
  assert.deepEqual(asked, [NEWEST, LITE, LITE]);
});

test('when every model is overloaded, the run waits 30, 60 and 120 seconds', async () => {
  const asked = pretendGemini(() => 503);
  const error = await summarize().catch((err) => err);

  assert.equal(error.code, 'TRANSIENT');
  assert.equal(asked.length, 3, 'every model was asked once');
  assert.deepEqual([0, 1, 2].map((attempt) => decide(error, attempt).nextDelayMs / 1000), [30, 60, 120]);
});

test('a wrong key is reported at once instead of retried', async () => {
  pretendGemini(() => 403);
  const error = await summarize().catch((err) => err);

  assert.equal(error.code, 'API_FAILURE');
  assert.equal(decide(error).decision, 'escalate');
});

test('a category in capital letters and an impossible confidence are corrected', async () => {
  pretendGemini(() => '```json\n{ "category": "URGENT", "confidence": 7 }\n```');

  const { category, confidence } = await ai.runTask('ai.classify', { text: 'Server down!', categories: 'urgent, normal' });
  assert.deepEqual({ category, confidence }, { category: 'urgent', confidence: 1 });
});

test('a field that the text does not contain stays empty', async () => {
  pretendGemini(() => '{ "vendor": "Acme", "mood": "friendly" }');

  const { fields } = await ai.runTask('ai.extractFields', { text: 'Invoice from Acme', fields: 'vendor, amount' });
  assert.deepEqual(fields, { vendor: 'Acme', amount: null });
});

test('a workflow from Gemini is used when it passes the checks', async () => {
  pretendGemini(() => JSON.stringify({
    name: 'Daily summary',
    nodes: [
      { id: 'trigger', nodeType: 'trigger.manual', label: 'Start', config: {} },
      { id: 'n1', nodeType: 'ai.summarize', label: 'Summarize', config: { text: 'Hello' } },
    ],
    edges: [{ source: 'trigger', target: 'n1' }],
  }));

  const { generatedBy, workflow } = await ai.generateWorkflow('Summarize "Hello"');
  assert.equal(generatedBy, 'gemini');
  assert.deepEqual(workflow.nodes.map((n) => n.data.nodeType), ['trigger.manual', 'ai.summarize']);
});

test('placeholders that Gemini shortened are repaired, and nothing else is touched', async () => {
  pretendGemini(() => JSON.stringify({
    name: 'Ring enquiry',
    nodes: [
      { id: 'trigger', nodeType: 'trigger.gmail.newEmail', config: {} },
      { id: 'n1', nodeType: 'ai.extractFields', config: { text: '{{trigger.body}}', fields: 'metal, carat' } },
      { id: 'n2', nodeType: 'action.slack.postMessage', config: { channel: '#general', text: '{{n1.fields.metal}} | {{n1.output.fields.carat}} | {{someone.else}}' } },
    ],
    edges: [{ source: 'trigger', target: 'n1' }, { source: 'n1', target: 'n2' }],
  }));

  const { generatedBy, workflow } = await ai.generateWorkflow('Post the metal and carat of new ring enquiries to #general');
  const config = (id) => workflow.nodes.find((n) => n.id === id).data.config;

  assert.equal(generatedBy, 'gemini');
  assert.equal(config('n1').text, '{{trigger.output.body}}');
  assert.equal(config('n2').text, '{{n1.output.fields.metal}} | {{n1.output.fields.carat}} | {{someone.else}}');
});

test('a bad workflow is refused, and the backup builder makes one instead', async () => {
  const trigger = { id: 'trigger', nodeType: 'trigger.manual' };
  const post = (id) => ({ id, nodeType: 'action.slack.postMessage', config: { channel: '#general', text: 'Hi' } });
  const badAnswers = {
    'not JSON': 'Sure! Here is your workflow.',
    'a step that does not exist': { nodes: [trigger, { id: 'n1', nodeType: 'action.whatsapp.send' }], edges: [{ source: 'trigger', target: 'n1' }] },
    'a loop': { nodes: [trigger, post('a'), post('b')], edges: [{ source: 'trigger', target: 'a' }, { source: 'a', target: 'b' }, { source: 'b', target: 'a' }] },
    'a loose step': { nodes: [trigger, post('a')], edges: [] },
  };

  for (const [problem, answer] of Object.entries(badAnswers)) {
    pretendGemini(() => (typeof answer === 'string' ? answer : JSON.stringify(answer)));
    const { generatedBy, workflow } = await ai.generateWorkflow('Post "Hi" to #general on Slack');
    assert.equal(generatedBy, 'rule-based', problem);
    assert.deepEqual(workflow.nodes.map((n) => n.data.nodeType), ['trigger.manual', 'action.slack.postMessage'], problem);
  }
});
