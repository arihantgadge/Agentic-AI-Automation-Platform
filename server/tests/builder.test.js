/** The backup builder turns a request into a workflow without any AI model. */
require('./helpers');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { checkWorkflow } = require('./checkWorkflow');
const { REQUESTS, UNCLEAR_REQUESTS } = require('./fixtures/requests');
const { makeRequests } = require('./fixtures/wordings');
const { buildFromPrompt } = require('../src/services/ruleBasedGenerator');

describe('everyday requests', () => {
  REQUESTS.forEach(([request, expected]) => {
    it(request, async () => {
      assert.deepEqual(await checkWorkflow(buildFromPrompt(request), expected), []);
    });
  });
});

describe('requests that do not say which text to work on', () => {
  UNCLEAR_REQUESTS.forEach((request) => {
    it(`leaves the box empty: ${request}`, () => {
      const aiStep = buildFromPrompt(request).nodes.find((node) => node.data.nodeType.startsWith('ai.'));
      assert.equal(aiStep.data.config.text, '');
    });
  });
});

describe('any request', () => {
  it('1,000 generated wordings all become the right workflow', async () => {
    const wrong = [];
    for (const [request, expected] of makeRequests(1000)) {
      const problems = await checkWorkflow(buildFromPrompt(request), expected);
      if (problems.length) wrong.push({ request, problems });
    }
    assert.deepEqual(wrong.slice(0, 5), [], `${wrong.length} of 1,000 are wrong`);
  });

  it('empty and strange input still gives a workflow', () => {
    ['', '   ', null, undefined, '🎉', '""', '#', '@'].forEach((input) => {
      assert.ok(buildFromPrompt(input).nodes.length >= 2, `no workflow for ${JSON.stringify(input)}`);
    });
  });

  it('a long hostile request cannot keep the server busy', () => {
    const pieces = ['a', '"', " '", 'a@', 'a.', '#a ', 'https://', ', and add ', 'classify as ', 'extract a, ', 'when a new slack message in ', 'send a b ', 'post to the ', '((', ' '];
    pieces.forEach((piece) => {
      const started = Date.now();
      buildFromPrompt(piece.repeat(2000).slice(0, 2000)); // the longest request the API accepts
      assert.ok(Date.now() - started < 1000, `too slow for ${JSON.stringify(piece)} repeated`);
    });
  });
});
