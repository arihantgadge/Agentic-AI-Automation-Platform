/**
 * Runs a generated workflow through the real agents with pretend apps and a pretend AI model, and
 * returns everything that is wrong with it, in words. An empty list means the workflow does its job.
 *
 * A run can end as "Completed" and still be useless, for example when a summary was made of the wrong
 * text. So every email, message, page and sheet here contains a marker like CONTENT-EMAIL, and every AI
 * result has its own word. If a marker does not arrive where it should, a step is connected wrongly.
 */
const { pretendApps, runAgents } = require('./helpers');
const { validateGraph } = require('../src/services/nodeCatalog');

const NAMES = {
  'trigger.manual': 'manual',
  'trigger.schedule': 'schedule',
  'trigger.webhook': 'webhook',
  'trigger.gmail.newEmail': 'email',
  'trigger.slack.newMessage': 'slack',
  'ai.summarize': 'summarize',
  'ai.classify': 'classify',
  'ai.extractFields': 'extract',
  'ai.generateText': 'write',
  'action.gmail.send': 'email',
  'action.sheets.appendRow': 'sheet',
  'action.sheets.readRange': 'read sheet',
  'action.slack.postMessage': 'slack',
  'action.discord.postMessage': 'discord',
  'action.http.request': 'web',
  'logic.delay': 'wait',
};

const EVENTS = {
  'trigger.gmail.newEmail': { from: 'billing@acme.example', subject: 'Invoice 142', body: 'CONTENT-EMAIL 7,670 due on Friday' },
  'trigger.slack.newMessage': { text: 'CONTENT-MESSAGE the checkout page crashes', user: 'U1', channel: 'C1' },
  'trigger.webhook': { body: { note: 'CONTENT-FORM', name: 'Asha' } },
};

const asText = (value) => {
  if (value === undefined || value === null) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
};

/** An AI model that writes down what it was given to read. */
function pretendAi(read) {
  return async (type, config) => {
    read.push({ type, text: asText(config.text ?? config.prompt) });
    const fields = String(config.fields).split(',').map((name) => name.trim());
    return {
      'ai.summarize': { summary: 'SUMMARY' },
      'ai.classify': { category: 'CATEGORY', confidence: 1 },
      'ai.extractFields': { fields: Object.fromEntries(fields.map((name) => [name, `FIELD-${name}`])) },
      'ai.generateText': { text: 'WRITTEN' },
    }[type];
  };
}

/** Fills in what no request can know, as the user would do in the editor. */
function fillIn(workflow) {
  const copy = structuredClone(workflow);
  copy.nodes.forEach(({ data: { nodeType, config } }) => {
    if ('spreadsheetId' in config) config.spreadsheetId = 'sheet-1';
    if ('channelId' in config) config.channelId = '1234567890';
    if (nodeType === 'action.gmail.send' && !config.to) config.to = 'me@example.com';
  });
  return copy;
}

/** @param expected see fixtures/requests.js */
async function checkWorkflow(workflow, expected = {}) {
  const problems = [];
  const types = workflow.nodes.map((node) => node.data.nodeType);
  const has = (type) => types.includes(type);
  const settingsOf = (type) => workflow.nodes.find((node) => node.data.nodeType === type)?.data.config || {};

  const apps = pretendApps();
  const read = [];
  const run = await runAgents(fillIn(workflow), { input: EVENTS[types[0]], apps, ai: pretendAi(read) });

  validateGraph(workflow.nodes, workflow.edges).errors.forEach((error) => problems.push(error.message));
  if (run.status !== 'COMPLETED') problems.push(`the run failed: ${run.error.message}`);
  run.timeline
    .filter((event) => event.metadata.unresolved)
    .forEach((event) => problems.push(`${event.nodeId} uses ${event.metadata.unresolved.join(', ')}, which does not exist`));

  // 1. Every AI step reads the right text.
  const web = settingsOf('action.http.request');
  const hasSource = EVENTS[types[0]] || has('action.sheets.readRange') || web.method === 'GET';
  const isRightText = ({ type, text }) => {
    if (text.includes('WRITTEN')) return true; // what an earlier AI step wrote
    if (hasSource) return text.includes('CONTENT-'); // the email, message, form, page or sheet
    if (type === 'ai.generateText') return text.includes(expected.quoted || ''); // "write a haiku about rain"
    return text === expected.quoted; // the words in quotes, not the whole request
  };
  read
    .filter((step) => !isRightText(step))
    .forEach(({ type, text }) => problems.push(`${NAMES[type]} reads the wrong text: ${JSON.stringify(text.slice(0, 60))}`));

  // 2. Every AI result is delivered, unless a later AI step turned it into something else.
  const sent = apps.calls
    .filter(({ app, config }) => app !== 'google-sheets.readRange' && config.method !== 'GET')
    .map(({ app, config }) => ({ app, content: config.values ?? config.text ?? config.body ?? config.content }));
  const everythingSent = JSON.stringify(sent);
  const mustArrive = {
    SUMMARY: has('ai.summarize'),
    WRITTEN: has('ai.generateText') && !has('ai.summarize'),
    CATEGORY: has('ai.classify') && !has('ai.generateText'),
    FIELD: has('ai.extractFields') && !has('ai.generateText'),
  };
  Object.keys(mustArrive).forEach((result) => {
    if (sent.length && mustArrive[result] && !everythingSent.includes(result)) problems.push(`the ${result} is never delivered`);
  });

  // 3. What is delivered makes sense to the person who reads it. The data of a form or a sheet may be passed on
  //    whole, because nobody knows its fields. An AI result may not: its text belongs there.
  const isRawResult = (part) => typeof part === 'object' && !asText(part).includes('CONTENT-');
  sent.forEach(({ app, content: value }) => {
    const parts = [value].flat();
    if (parts.length === 0 || parts.some((part) => asText(part).trim() === '')) problems.push(`${app} gets an empty value`);
    if (parts.includes('value')) problems.push(`${app} gets the word "value" instead of a real one`);
    if (parts.length === 1 && parts[0] === 'CATEGORY') problems.push(`${app} gets the category without the text it belongs to`);
    if (app !== 'http.request' && parts.some(isRawResult)) problems.push(`${app} gets raw data instead of a text`);
    if (expected.says && !asText(value).includes(expected.says)) problems.push(`${app} does not say "${expected.says}"`);
  });

  // 4. The steps and settings are the ones the request asked for.
  const actual = {
    starts: NAMES[types[0]],
    steps: types.slice(1).map((type) => NAMES[type]).join(' > '),
    categories: settingsOf('ai.classify').categories,
    fields: settingsOf('ai.extractFields').fields,
    to: settingsOf('action.gmail.send').to,
    channel: settingsOf('action.slack.postMessage').channel,
    url: web.url,
    method: web.method,
    query: workflow.nodes[0].data.config.query,
  };
  Object.keys(actual)
    .filter((key) => key in expected && actual[key] !== expected[key])
    .forEach((key) => problems.push(`${key}: "${actual[key]}" instead of "${expected[key]}"`));

  return problems;
}

module.exports = { checkWorkflow };
