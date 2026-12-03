/**
 * Deterministic prompt -> workflow builder (spec.md §4.7, last-resort provider).
 * No network calls. Detects a trigger and an ordered list of steps from keywords,
 * fills configs from the prompt (emails, #channels, quoted text, URLs) and chains
 * them linearly, wiring each step's input to the previous step's output.
 */

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const CHANNEL_RE = /#([a-z0-9][\w-]{0,79})/i;
const URL_RE = /https?:\/\/[^\s"'<>]+/i;
const QUOTED_RE = /["“']([^"”']{3,500})["”']/;

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function titleCase(s) {
  return s.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
}

/** Parses "at 9", "at 9:30am", "at 17:00" into { hour, minute }. */
function parseTime(text) {
  const m = text.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  if (!m) return { hour: 9, minute: 0 };
  let hour = Number(m[1]) % 24;
  const minute = m[2] ? Number(m[2]) % 60 : 0;
  if (m[3]?.toLowerCase() === 'pm' && hour < 12) hour += 12;
  if (m[3]?.toLowerCase() === 'am' && hour === 12) hour = 0;
  return { hour, minute };
}

function detectSchedule(text) {
  const t = text.toLowerCase();
  if (/\bevery\s+hour\b|\bhourly\b/.test(t)) return '0 * * * *';
  const scheduled =
    /\b(every|each)\s+(day|morning|evening|night|week|weekday|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\bdaily\b|\bweekly\b|\bon weekdays\b/.test(t);
  if (!scheduled) return null;
  const { hour, minute } = parseTime(t);
  const day = WEEKDAYS.findIndex((d) => new RegExp(`\\b(every|each|on)\\s+${d}s?\\b`).test(t));
  if (day >= 0) return `${minute} ${hour} * * ${day}`;
  if (/\bweekdays?\b/.test(t)) return `${minute} ${hour} * * 1-5`;
  if (/\bweekly\b|\bevery week\b/.test(t)) return `${minute} ${hour} * * 1`;
  return `${minute} ${hour} * * *`;
}

function detectTrigger(text) {
  const t = text.toLowerCase();
  const cron = detectSchedule(t);
  if (cron) return { nodeType: 'trigger.schedule', label: 'Schedule', config: { cron, timezone: 'UTC' }, output: null };

  if (/\bwebhook\b|\bhttp request (comes|arrives|is received)\b|\bwhen .{0,20}api (call|request)\b/.test(t)) {
    return { nodeType: 'trigger.webhook', label: 'Webhook', config: { method: 'POST' }, output: 'body' };
  }

  if (/\b(when|whenever|once|if)\b[^.]{0,40}\bslack\b[^.]{0,20}\bmessage\b|\bnew slack message\b|\bmessage (is )?posted in #/.test(t)) {
    const channel = text.match(CHANNEL_RE);
    return {
      nodeType: 'trigger.slack.newMessage',
      label: 'New Slack message',
      config: { channel: channel ? `#${channel[1]}` : '#general' },
      output: 'text',
      consumes: 'slack',
    };
  }

  const emailTrigger =
    /\b(when|whenever|once|if|every time)\b[^.]{0,50}\b(e-?mails?|gmail|invoices?)\b[^.]{0,25}\b(arrives?|comes? in|is received|are received|lands?|gets? received)\b/.test(t) ||
    /\b(new|incoming|unread)\s+(e-?mails?|gmail|invoices?)\b/.test(t) ||
    /\b(when|whenever)\s+i\s+(receive|get)\s+(an?\s+)?(e-?mail|invoice)/.test(t);
  if (emailTrigger) {
    const isInvoice = /invoice/.test(t);
    return {
      nodeType: 'trigger.gmail.newEmail',
      label: isInvoice ? 'New invoice email' : 'New Gmail email',
      config: { query: isInvoice ? 'subject:invoice' : '', label: 'INBOX' },
      output: 'body',
      consumes: 'email-trigger',
    };
  }

  // Manual runs usually have no input, so later steps fall back to quoted text from the prompt.
  return { nodeType: 'trigger.manual', label: 'Manual trigger', config: {}, output: null };
}

/** Returns [{ kind, index }] ordered by where each step is mentioned in the prompt. */
function detectSteps(text, trigger) {
  const t = text.toLowerCase();
  const found = [];
  const add = (kind, re) => {
    const m = re.exec(t);
    if (m) found.push({ kind, index: m.index });
  };

  if (/invoice/.test(t)) {
    // Spec pattern: invoice email -> extract -> sheet row -> notify.
    add('extract', /invoice/);
    found.push({ kind: 'sheetAppend', index: (t.search(/sheet|spreadsheet|row/) + 1 || t.length) + 0.1 });
    if (!/slack|discord|e-?mail (me|the team|to)/.test(t)) found.push({ kind: 'slack', index: t.length });
  }

  add('summarize', /\bsummar(y|ise|ize|ies|izing|ising)/);
  add('classify', /\bclassif|\bcategori[sz]e|\btriage\b|\bsentiment\b/);
  if (!/invoice/.test(t)) add('extract', /\bextract|\bpull out\b|\bparse\b/);
  add('generate', /\b(write|draft|generate|compose)\b/);

  if (!/invoice/.test(t)) {
    if (/\bread\b[^.]{0,30}\b(sheet|spreadsheet|range)/.test(t)) add('sheetRead', /\b(sheet|spreadsheet|range)\b/);
    else add('sheetAppend', /\b(google )?sheets?\b|\bspreadsheet\b|\badd (a )?row\b|\bappend\b/);
  }

  const sendEmail =
    /\b(send|reply|forward|e-?mail)\b[^.]{0,40}\b(e-?mail|mail|to\s+[\w.+-]+@)/.test(t) ||
    /\be-?mail\s+(me|it|the|them|him|her|us)\b/.test(t) ||
    /\bsend\b[^.]{0,30}@/.test(t);
  if (sendEmail) add('email', /\b(send|reply|forward|e-?mail\s+(me|it|the|them|him|her|us)|e-?mail\b[^.]{0,20}\bto\b)/);

  if (trigger.consumes !== 'slack' || /\b(post|send|reply|notify)\b[^.]{0,40}\bslack\b|\bslack\b[^.]{0,10}\b(post|notification)/.test(t)) {
    if (trigger.consumes === 'slack') add('slack', /\b(post|send|reply|notify)\b[^.]{0,40}\bslack\b/);
    else add('slack', /\bslack\b|#[a-z0-9]/);
  }
  add('discord', /\bdiscord\b/);
  // A GET request is a data source, so it runs before the steps that read it.
  const http = /https?:\/\/|\bcall (the|an|our) api\b|\bhttp request\b/.exec(t);
  if (http) found.push({ kind: 'http', index: /\b(post|put|patch|send)\b[^.]{0,30}https?:\/\//.test(t) ? http.index : -1 });

  const wait = t.match(/\bwait\s+(\d+)\s*(seconds?|secs?|minutes?|mins?)\b/);
  if (wait) found.push({ kind: 'delay', index: wait.index, seconds: Number(wait[1]) * (/^m/.test(wait[2]) ? 60 : 1) });

  // De-duplicate by kind, keep first mention, then order by position.
  const seen = new Set();
  return found
    .sort((a, b) => a.index - b.index)
    .filter((s) => (seen.has(s.kind) ? false : seen.add(s.kind)));
}

/**
 * @returns {{ name, description, tags, nodes, edges }} nodes in the stored shape (no positions).
 */
function buildFromPrompt(prompt) {
  const text = String(prompt || '').trim();
  const lower = text.toLowerCase();
  const emails = text.match(EMAIL_RE) || [];
  const channel = text.match(CHANNEL_RE);
  const url = text.match(URL_RE);
  const quoted = text.match(QUOTED_RE)?.[1];

  const trigger = detectTrigger(text);
  let steps = detectSteps(text, trigger);
  if (steps.length === 0) steps = [{ kind: 'generate', index: 0 }];

  const nodes = [];
  const edges = [];
  const triggerId = 'trigger';
  nodes.push({ id: triggerId, data: { label: trigger.label, nodeType: trigger.nodeType, config: trigger.config } });

  // The value the next step should read: quoted text, or the trigger's main output.
  let current = {
    id: triggerId,
    ref: trigger.output ? `{{${triggerId}.output.${trigger.output}}}` : null,
    raw: quoted || null,
  };
  const textInput = () => current.raw && current.id === triggerId ? current.raw : current.ref || quoted || text;

  let n = 0;
  const push = (nodeType, label, config, outputField) => {
    n += 1;
    const id = `n${n}`;
    nodes.push({ id, data: { label, nodeType, config } });
    edges.push({ id: `e_${current.id}_${id}`, source: current.id, target: id });
    current = { id, ref: outputField ? `{{${id}.output.${outputField}}}` : current.ref, raw: null };
    return id;
  };

  steps.forEach((step) => {
    switch (step.kind) {
      case 'summarize':
        push('ai.summarize', 'Summarize', { text: textInput(), maxWords: 80 }, 'summary');
        break;
      case 'classify': {
        const cats = lower.match(/\b(?:as|into)\s+([a-z]+(?:\s*(?:,|or|and)\s*[a-z]+)+)/);
        const categories = cats ? cats[1].split(/\s*(?:,|\bor\b|\band\b)\s*/).filter(Boolean).join(', ') : 'urgent, normal, low';
        push('ai.classify', 'Classify', { text: textInput(), categories }, 'category');
        break;
      }
      case 'extract': {
        const fields = /invoice/.test(lower) ? 'amount, vendor, dueDate, invoiceNumber' : 'name, email, date, amount';
        push('ai.extractFields', /invoice/.test(lower) ? 'Extract invoice fields' : 'Extract fields', { text: textInput(), fields }, 'fields');
        break;
      }
      case 'generate':
        push('ai.generateText', 'Generate text', { prompt: quoted || text, temperature: 0.7 }, 'text');
        break;
      case 'sheetAppend': {
        const src = current.id === triggerId ? null : current.id;
        const values = /invoice/.test(lower) && src
          ? `["{{${src}.output.fields.vendor}}", "{{${src}.output.fields.amount}}", "{{${src}.output.fields.dueDate}}", "{{${src}.output.fields.invoiceNumber}}"]`
          : JSON.stringify([current.ref || quoted || 'value']);
        push('action.sheets.appendRow', 'Append sheet row', { spreadsheetId: '', sheetName: /invoice/.test(lower) ? 'Invoices' : 'Sheet1', values }, null);
        break;
      }
      case 'sheetRead':
        push('action.sheets.readRange', 'Read sheet range', { spreadsheetId: '', range: 'Sheet1!A1:D50' }, 'values');
        break;
      case 'email': {
        const body = current.ref || quoted || 'Hello,\n\nThis message was sent by your Agentflow workflow.';
        push('action.gmail.send', 'Send email', {
          to: emails[0] || '',
          subject: /invoice/.test(lower) ? 'New invoice received' : quoted ? titleCase(quoted.slice(0, 60)) : 'Message from Agentflow',
          body,
        }, null);
        break;
      }
      case 'slack':
        push('action.slack.postMessage', 'Post to Slack', {
          channel: channel ? `#${channel[1]}` : /invoice/.test(lower) ? '#finance' : '#general',
          text: current.ref || quoted || 'Update from your Agentflow workflow',
        }, null);
        break;
      case 'discord':
        push('action.discord.postMessage', 'Post to Discord', { channelId: '', content: current.ref || quoted || 'Update from your Agentflow workflow' }, null);
        break;
      case 'http':
        push('action.http.request', 'HTTP request', { method: /\bpost\b/.test(lower) ? 'POST' : 'GET', url: url ? url[0] : '' }, 'data');
        break;
      case 'delay':
        push('logic.delay', 'Delay', { seconds: step.seconds }, null);
        break;
      default:
        break;
    }
  });

  const providers = new Set();
  nodes.forEach((node) => {
    const t = node.data.nodeType;
    if (t.includes('gmail')) providers.add('gmail');
    if (t.includes('slack')) providers.add('slack');
    if (t.includes('discord')) providers.add('discord');
    if (t.includes('sheets')) providers.add('sheets');
    if (t.startsWith('ai.')) providers.add('ai');
  });

  // Name from what the workflow does, e.g. "Schedule: Summarize → Send email".
  const stepLabels = nodes.slice(1).map((node) => node.data.label);
  const prefix = trigger.nodeType === 'trigger.manual' ? '' : `${trigger.label}: `;
  const name = /invoice/.test(lower)
    ? 'Invoice routing'
    : `${prefix}${stepLabels.join(' → ')}`.slice(0, 120) || 'Generated workflow';

  return {
    name,
    description: text.slice(0, 2000),
    tags: [...providers],
    nodes,
    edges,
  };
}

module.exports = { buildFromPrompt };
