/**
 * Single source of truth for every node type (spec.md §4.3).
 * Used by the palette, config panel, AI generator, workflow validation and the validation agent.
 *
 * Field types: text | textarea | email | number | select | boolean | json | cron
 * `outputs` lists the fields a node produces, referenced as {{nodeId.output.<field>}}.
 */

const { parseCron, isValidTimezone } = require('../utils/cron');

const CATEGORIES = [
  { key: 'trigger', label: 'Triggers' },
  { key: 'action', label: 'Actions' },
  { key: 'ai', label: 'AI' },
  { key: 'logic', label: 'Logic' },
];

const NODES = [
  // ---------- Triggers ----------
  {
    type: 'trigger.manual',
    category: 'trigger',
    label: 'Manual trigger',
    icon: 'Play',
    description: 'Start the workflow on demand.',
    configSchema: [
      { name: 'sampleInput', label: 'Sample input (JSON)', type: 'json', required: false, placeholder: '{ "email": "me@example.com" }' },
    ],
    outputs: ['input', 'triggeredAt'],
  },
  {
    type: 'trigger.schedule',
    category: 'trigger',
    label: 'Schedule',
    icon: 'Clock',
    description: 'Run on a cron schedule.',
    configSchema: [
      { name: 'cron', label: 'Cron expression', type: 'cron', required: true, placeholder: '0 9 * * 1-5' },
      { name: 'timezone', label: 'Timezone', type: 'text', required: false, placeholder: 'UTC' },
    ],
    outputs: ['triggeredAt'],
  },
  {
    type: 'trigger.webhook',
    category: 'trigger',
    label: 'Webhook',
    icon: 'Webhook',
    description: 'Start when an HTTP request hits the workflow URL.',
    configSchema: [
      { name: 'method', label: 'HTTP method', type: 'select', required: true, options: ['POST', 'GET'], default: 'POST' },
      { name: 'secret', label: 'Shared secret', type: 'text', required: false },
    ],
    outputs: ['body', 'headers', 'query'],
  },
  {
    type: 'trigger.gmail.newEmail',
    category: 'trigger',
    label: 'New Gmail email',
    icon: 'Mail',
    provider: 'gmail',
    description: 'Start when a matching email arrives.',
    configSchema: [
      { name: 'query', label: 'Search filter', type: 'text', required: false, placeholder: 'subject:invoice is:unread' },
      { name: 'label', label: 'Label', type: 'text', required: false, placeholder: 'INBOX' },
    ],
    outputs: ['from', 'to', 'subject', 'body', 'messageId', 'receivedAt'],
  },
  {
    type: 'trigger.slack.newMessage',
    category: 'trigger',
    label: 'New Slack message',
    icon: 'MessageSquare',
    provider: 'slack',
    description: 'Start when a message is posted in a channel.',
    configSchema: [
      { name: 'channel', label: 'Channel', type: 'text', required: true, placeholder: '#general' },
      { name: 'keyword', label: 'Keyword filter', type: 'text', required: false },
    ],
    outputs: ['text', 'user', 'channel', 'ts'],
  },

  // ---------- Actions ----------
  {
    type: 'action.gmail.send',
    category: 'action',
    label: 'Send Gmail email',
    icon: 'Send',
    provider: 'gmail',
    description: 'Send an email from your connected Gmail account.',
    configSchema: [
      { name: 'to', label: 'To', type: 'email', required: true, placeholder: 'me@example.com' },
      { name: 'cc', label: 'CC', type: 'text', required: false },
      { name: 'subject', label: 'Subject', type: 'text', required: true },
      { name: 'body', label: 'Body', type: 'textarea', required: true },
    ],
    outputs: ['messageId', 'threadId'],
  },
  {
    type: 'action.gmail.read',
    category: 'action',
    label: 'Read Gmail emails',
    icon: 'MailOpen',
    provider: 'gmail',
    description: 'Search and read recent emails.',
    configSchema: [
      { name: 'query', label: 'Search filter', type: 'text', required: false, placeholder: 'from:billing@vendor.com' },
      { name: 'maxResults', label: 'Max results', type: 'number', required: false, default: 10 },
    ],
    outputs: ['messages', 'count'],
  },
  {
    type: 'action.slack.postMessage',
    category: 'action',
    label: 'Post Slack message',
    icon: 'MessageSquare',
    provider: 'slack',
    description: 'Post a message to a Slack channel.',
    configSchema: [
      { name: 'channel', label: 'Channel', type: 'text', required: true, placeholder: '#general' },
      { name: 'text', label: 'Message', type: 'textarea', required: true },
    ],
    outputs: ['ts', 'channel'],
  },
  {
    type: 'action.discord.postMessage',
    category: 'action',
    label: 'Post Discord message',
    icon: 'MessageCircle',
    provider: 'discord',
    description: 'Post a bot message to a Discord channel.',
    configSchema: [
      { name: 'channelId', label: 'Channel ID', type: 'text', required: true },
      { name: 'content', label: 'Message', type: 'textarea', required: true },
    ],
    outputs: ['messageId'],
  },
  {
    type: 'action.sheets.appendRow',
    category: 'action',
    label: 'Append sheet row',
    icon: 'Sheet',
    provider: 'google-sheets',
    description: 'Append a row to a Google Sheet.',
    configSchema: [
      { name: 'spreadsheetId', label: 'Spreadsheet ID', type: 'text', required: true },
      { name: 'sheetName', label: 'Sheet name', type: 'text', required: true, default: 'Sheet1' },
      { name: 'values', label: 'Row values (JSON array)', type: 'json', required: true, placeholder: '["{{n1.output.amount}}", "{{n1.output.vendor}}"]' },
    ],
    outputs: ['updatedRange', 'updatedRows'],
  },
  {
    type: 'action.sheets.readRange',
    category: 'action',
    label: 'Read sheet range',
    icon: 'Table',
    provider: 'google-sheets',
    description: 'Read cells from a Google Sheet.',
    configSchema: [
      { name: 'spreadsheetId', label: 'Spreadsheet ID', type: 'text', required: true },
      { name: 'range', label: 'Range', type: 'text', required: true, placeholder: 'Sheet1!A1:D50' },
    ],
    outputs: ['values', 'rowCount'],
  },
  {
    type: 'action.http.request',
    category: 'action',
    label: 'HTTP request',
    icon: 'Globe',
    description: 'Call any HTTP API.',
    configSchema: [
      { name: 'method', label: 'Method', type: 'select', required: true, options: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], default: 'GET' },
      { name: 'url', label: 'URL', type: 'text', required: true, placeholder: 'https://api.example.com/items' },
      { name: 'headers', label: 'Headers (JSON)', type: 'json', required: false },
      { name: 'body', label: 'Body (JSON)', type: 'json', required: false },
    ],
    outputs: ['status', 'data'],
  },

  // ---------- AI ----------
  {
    type: 'ai.generateText',
    category: 'ai',
    label: 'Generate text',
    icon: 'Sparkles',
    description: 'Generate text from a prompt.',
    configSchema: [
      { name: 'prompt', label: 'Prompt', type: 'textarea', required: true },
      { name: 'temperature', label: 'Temperature', type: 'number', required: false, default: 0.7 },
    ],
    outputs: ['text'],
  },
  {
    type: 'ai.summarize',
    category: 'ai',
    label: 'Summarize',
    icon: 'FileText',
    description: 'Summarize text into a short paragraph.',
    configSchema: [
      { name: 'text', label: 'Text', type: 'textarea', required: true },
      { name: 'maxWords', label: 'Max words', type: 'number', required: false, default: 80 },
    ],
    outputs: ['summary'],
  },
  {
    type: 'ai.extractFields',
    category: 'ai',
    label: 'Extract fields',
    icon: 'ListChecks',
    description: 'Pull structured fields out of unstructured text.',
    configSchema: [
      { name: 'text', label: 'Text', type: 'textarea', required: true },
      { name: 'fields', label: 'Fields (comma separated)', type: 'text', required: true, placeholder: 'amount, vendor, dueDate' },
    ],
    outputs: ['fields'],
  },
  {
    type: 'ai.classify',
    category: 'ai',
    label: 'Classify',
    icon: 'Tags',
    description: 'Assign text to one of your categories.',
    configSchema: [
      { name: 'text', label: 'Text', type: 'textarea', required: true },
      { name: 'categories', label: 'Categories (comma separated)', type: 'text', required: true, placeholder: 'urgent, normal, spam' },
    ],
    outputs: ['category', 'confidence'],
  },

  // ---------- Logic ----------
  {
    type: 'logic.condition',
    category: 'logic',
    label: 'Condition',
    icon: 'GitBranch',
    description: 'Branch on a true / false check.',
    handles: ['true', 'false'],
    configSchema: [
      { name: 'field', label: 'Value to check', type: 'text', required: true, placeholder: '{{n2.output.category}}' },
      {
        name: 'operator',
        label: 'Operator',
        type: 'select',
        required: true,
        options: ['equals', 'notEquals', 'contains', 'greaterThan', 'lessThan', 'exists'],
        default: 'equals',
      },
      { name: 'value', label: 'Compare with', type: 'text', required: false },
    ],
    outputs: ['result'],
  },
  {
    type: 'logic.delay',
    category: 'logic',
    label: 'Delay',
    icon: 'Timer',
    description: 'Wait before continuing.',
    configSchema: [{ name: 'seconds', label: 'Seconds', type: 'number', required: true, default: 5 }],
    outputs: ['waitedSeconds'],
  },
  {
    type: 'logic.transform',
    category: 'logic',
    label: 'Transform',
    icon: 'Shuffle',
    description: 'Map values into a new object.',
    configSchema: [
      { name: 'mapping', label: 'Mapping (JSON)', type: 'json', required: true, placeholder: '{ "total": "{{n2.output.fields.amount}}" }' },
    ],
    outputs: ['result'],
  },
  {
    type: 'logic.merge',
    category: 'logic',
    label: 'Merge',
    icon: 'Merge',
    description: 'Combine outputs from several branches.',
    configSchema: [{ name: 'mode', label: 'Mode', type: 'select', required: true, options: ['object', 'array'], default: 'object' }],
    outputs: ['result'],
  },
];

const NODE_BY_TYPE = new Map(NODES.map((n) => [n.type, n]));

function getCatalog() {
  return { categories: CATEGORIES, nodes: NODES };
}

function getNodeDefinition(type) {
  return NODE_BY_TYPE.get(type) || null;
}

function isEmpty(value) {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

/** Required config fields that are missing on a node. */
function missingRequiredFields(def, config = {}) {
  return def.configSchema.filter((f) => f.required && isEmpty(config[f.name])).map((f) => f.name);
}

/** True when the directed graph has a cycle (Kahn's algorithm). */
function hasCycle(nodes, edges) {
  const indegree = new Map(nodes.map((n) => [n.id, 0]));
  const out = new Map(nodes.map((n) => [n.id, []]));
  edges.forEach((e) => {
    if (!indegree.has(e.source) || !indegree.has(e.target)) return;
    indegree.set(e.target, indegree.get(e.target) + 1);
    out.get(e.source).push(e.target);
  });
  const queue = [...indegree].filter(([, d]) => d === 0).map(([id]) => id);
  let visited = 0;
  while (queue.length) {
    const id = queue.shift();
    visited += 1;
    out.get(id).forEach((t) => {
      indegree.set(t, indegree.get(t) - 1);
      if (indegree.get(t) === 0) queue.push(t);
    });
  }
  return visited !== nodes.length;
}

/**
 * Validates a workflow graph.
 * - errors: structural problems; the graph cannot be saved.
 * - warnings: the graph can be saved as a draft but cannot be activated or executed.
 */
function validateGraph(nodes = [], edges = []) {
  const errors = [];
  const warnings = [];
  const ids = new Set();

  nodes.forEach((n) => {
    if (ids.has(n.id)) errors.push({ nodeId: n.id, message: `Duplicate node id "${n.id}"` });
    ids.add(n.id);
    const def = getNodeDefinition(n.data?.nodeType);
    if (!def) {
      errors.push({ nodeId: n.id, message: `Unknown node type "${n.data?.nodeType}"` });
      return;
    }
    const missing = missingRequiredFields(def, n.data?.config);
    if (missing.length) {
      warnings.push({ nodeId: n.id, code: 'MISSING_FIELDS', message: `"${n.data?.label || def.label}" is missing: ${missing.join(', ')}`, fields: missing });
    }
    if (def.type === 'trigger.schedule') {
      const { cron, timezone } = n.data?.config || {};
      if (cron) {
        try {
          parseCron(cron);
        } catch (e) {
          warnings.push({ nodeId: n.id, code: 'INVALID_CRON', message: `Invalid schedule "${cron}": ${e.message}` });
        }
      }
      if (timezone && !isValidTimezone(timezone)) {
        warnings.push({ nodeId: n.id, code: 'INVALID_TIMEZONE', message: `Unknown timezone "${timezone}" (use an IANA name like Asia/Kolkata)` });
      }
    }
  });

  edges.forEach((e) => {
    if (!ids.has(e.source) || !ids.has(e.target)) {
      errors.push({ edgeId: e.id, message: `Edge "${e.id}" connects a node that does not exist` });
    } else if (e.source === e.target) {
      errors.push({ edgeId: e.id, message: 'A node cannot connect to itself' });
    }
  });

  const triggers = nodes.filter((n) => getNodeDefinition(n.data?.nodeType)?.category === 'trigger');
  if (triggers.length > 1) errors.push({ message: 'A workflow can only have one trigger' });
  if (triggers.length === 0 && nodes.length > 0) warnings.push({ code: 'NO_TRIGGER', message: 'Add a trigger node to start the workflow' });
  if (nodes.length === 0) warnings.push({ code: 'EMPTY', message: 'The workflow has no nodes' });

  triggers.forEach((t) => {
    if (edges.some((e) => e.target === t.id)) errors.push({ nodeId: t.id, message: 'A trigger cannot have incoming connections' });
  });

  if (errors.length === 0 && hasCycle(nodes, edges)) {
    warnings.push({ code: 'CYCLE', message: 'The workflow contains a loop; executions need an acyclic graph' });
  }

  const connected = new Set(edges.flatMap((e) => [e.source, e.target]));
  nodes.forEach((n) => {
    if (nodes.length > 1 && !connected.has(n.id)) {
      warnings.push({ nodeId: n.id, code: 'DISCONNECTED', message: `"${n.data?.label || n.id}" is not connected` });
    }
  });

  return { valid: errors.length === 0 && warnings.length === 0, errors, warnings };
}

module.exports = { CATEGORIES, NODES, getCatalog, getNodeDefinition, missingRequiredFields, validateGraph };
