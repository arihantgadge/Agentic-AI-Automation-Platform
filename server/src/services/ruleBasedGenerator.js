/**
 * Deterministic prompt -> workflow builder (spec.md §11, last-resort provider).
 * No network calls. Detects a trigger and an ordered list of steps from keywords, and fills their
 * settings from the prompt (addresses, #channels, links, quoted text, categories, field names).
 *
 * Wiring: AI steps read the content itself (the email, the message, the page), never each other's
 * answers. Sheets and messages then get what the AI steps found out.
 */

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
/** "from a@b.com" or "a@b.com emails me": who writes to the user, never who to send to. */
const SENDER_RE = /\bfrom\s+([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})|([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})\s+(?:e-?mails|sends|writes)\b/gi;
const CHANNEL_RE = /#[a-z0-9][\w-]{0,79}/gi;
const URL_RE = /https?:\/\/[^\s"'<>]*[^\s"'<>.,;:!?)\]]/gi;
/** "…", “…” or '…'. A ' inside a word is an apostrophe. */
const QUOTE_RE = /"([^"]+)"|“([^”]+)”|(?<!\w)['‘](.+?)['’](?!\w)/gs;

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const INVOICE_FIELDS = ['vendor', 'amount', 'dueDate', 'invoiceNumber'];
const DEFAULT_FIELDS = ['name', 'email', 'date', 'amount'];

const AI_STEPS = ['extract', 'summarize', 'classify', 'generate'];
const OUTPUT_STEPS = ['sheetAppend', 'email', 'slack', 'discord', 'httpPost'];

function titleCase(s) {
  return s.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
}

/** The prompt as keywords see it. Quotes, links, addresses and channel names can contain any word, so they are hidden. */
function searchable(text) {
  return text.replace(QUOTE_RE, '"_"').replace(URL_RE, 'https://_').replace(EMAIL_RE, '_@_').replace(CHANNEL_RE, '#_').toLowerCase();
}

function firstMatch(t, patterns) {
  for (const re of patterns) {
    const m = re.exec(t);
    if (m) return m;
  }
  return null;
}

// ---------------------------------------------------------------- lists in the prompt

const STEP_VERBS =
  'add|append|save|store|log|record|put|insert|create|update|write|draft|generate|compose|post|send|share|publish|e-?mail|mail|forward|reply|respond|notify|alert|tell|message|summari[sz]e|classify|categori[sz]e|analy[sz]e|translate|rewrite|rephrase|extract|pull|parse|get|fetch|read|call|check|wait';
/** Where a list ends and the next step begins: "urgent or normal | and post it". "name and email from it" is still a list. */
const NEXT_STEP_RE = new RegExp(`(?:[,;]|\\b(?:and|then)\\b)\\s*(?:(?:and|then|also)\\s+)*(?:${STEP_VERBS})\\b(?!\\s*(?:,|$|(?:or|and|then|from|address|number|id)\\b))`, 'i');
const LIST_END_RE = /[.;:()\n]|\s(?:from|for|to|in|on|with|using|based|so|before|after|when|if|via|by|that|which)\b/i;

/** "urgent, normal or low and post it to #general" -> ["urgent", "normal", "low"] */
function spokenList(text) {
  return text
    .split(NEXT_STEP_RE)[0]
    .split(LIST_END_RE)[0]
    .split(/\s*(?:,|\/|&|\bor\b|\band\b)\s*/i)
    .map((s) => s.replace(/["“”‘]/g, '').replace(/^(?:either|the|an?|its|their|his|her|each|all|any)\s+/i, '').trim())
    .filter((s) => s && s.split(/\s+/).length <= 4);
}

function categoriesFrom(text) {
  const list = spokenList(text.match(/\b(?:classif|categori[sz]|triage|sentiment)\w*[^.]*?(?:\b(?:as|into)\b:?\s+|:\s+|\()(.+)/is)?.[1] || '');
  if (list.length > 1) return list.map((c) => (/^not$/i.test(c) ? `not ${list[0]}` : c)); // "urgent or not"
  return /\bsentiment\b/i.test(text) ? ['positive', 'neutral', 'negative'] : ['urgent', 'normal', 'low'];
}

/** "sender's phone number" -> "senderPhoneNumber", so it can be used in {{n1.output.fields.…}}. */
function fieldName(s) {
  return s.toLowerCase().replace(/['’]s\b/g, '').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '').replace(/[^a-z0-9]+(.)/g, (_m, c) => c.toUpperCase());
}

function fieldsFrom(text, isInvoice) {
  const vague = /^(?:(?:key|main|important|relevant|basic|useful|following|contact|invoice|order)\s+)*(?:it|them|this|fields?|details?|data|info|information|values?|points?|everything|contents?|text|body)$/i;
  const asked = spokenList(text.match(/\b(?:extract|pull out|parse)\w*\s+(.+)/is)?.[1] || '').filter((s) => !vague.test(s));
  const names = [...new Set(asked.map(fieldName).filter(Boolean))];
  // An amount alone does not say whose invoice it was, and "parse the email" names no field.
  if (isInvoice && names.length < 2) return INVOICE_FIELDS;
  return names.length && !/^(?:email|message)$/.test(names.join()) ? names : DEFAULT_FIELDS;
}

// ---------------------------------------------------------------- trigger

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

function detectSchedule(t) {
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

// "to my webhook" is a destination, not a trigger.
const WEBHOOK_TRIGGER = [
  /(?<!\b(?:to|call)\s+(?:\w+\s+){0,3})\bwebhook\b/,
  /\bhttp request (?:comes|arrives|is received)\b|\bwhen .{0,20}api (?:call|request)\b/,
];
const SLACK_TRIGGER = [
  /\b(?:when|whenever|once|if|every time)\s+(?:an?|any|the|new|there(?:'s| is))\b(?:(?!\b(?:send|post|share|forward|notify)\b)[^.,]){0,40}\bslack\b[^.,]{0,20}\bmessages?\b(?:(?:\s+(?:is|gets))?\s+(?:posted|sent|added)\s+(?:in|on|to)\s+(?:the\s+)?#_|[^.,#]{0,30}\b(?:in|on)\s+(?:the\s+)?#_)?/,
  /\b(?:when|whenever|once|if|every time)\s+(?:an?|any|the|new|there(?:'s| is))\b[^.,]{0,20}\bmessages?\s+(?:(?:is|are|gets)\s+)?(?:(?:posted|sent|added|shared|arrives?|comes?|comes? in|lands?|appears?)\s+)?(?:in|on|to)\s+(?:the\s+)?(?:slack|#_(?:[^.,]{0,15}\bslack\b)?)/,
  /\bnew slack messages?\b(?:\s+(?:posted\s+)?(?:in|on)\s+(?:the\s+)?#_)?|\bmessage (?:is )?posted in #_/,
];
const EMAIL_TRIGGER = [
  /\b(?:when|whenever|once|if|every time)\b[^.,]{0,50}\b(?:e-?mails?|gmail|invoices?)\b[^.,]{0,60}\b(?:arrives?|comes? in|is received|are received|lands?|gets? received)\b/,
  /\b(?:when|whenever|every time)\s+i\s+(?:receive|get)\s+(?:an?\s+)?(?:new\s+)?(?:e-?mail|invoice)\b(?:\s+(?:from|with|about)\b[^.,]{0,60})?/,
  /\b(?:when|whenever|if|every time)\b[^.,]{0,40}(?:\be-?mails|\b(?:customers|clients|people|users)\s+e-?mail)\s+(?:me|us)\b/,
  /\b(?:new|incoming|unread)\s+(?:e-?mails?|gmail|invoices?)\b/,
];

/** "Send an invoice reminder" is about the user's own invoice, not one that arrives. */
const OWN_INVOICE = /\b(?:send|write|draft|create|generate|make|prepare)\s+(?:an?|the|my|our)\s+(?:\w+\s+){0,2}invoice\b/;

/** Content a step can read (`text`), and the same content as separate sheet cells. */
const plain = (value) => ({ text: value, cells: [value] });
const EMAIL_CONTENT = {
  text: 'From: {{trigger.output.from}}\nDate: {{trigger.output.receivedAt}}\nSubject: {{trigger.output.subject}}\n\n{{trigger.output.body}}',
  cells: ['{{trigger.output.receivedAt}}', '{{trigger.output.from}}', '{{trigger.output.subject}}', '{{trigger.output.body}}'],
};

/** @returns { nodeType, label, config, content, clause } where `clause` is the match that describes the trigger */
function detectTrigger(text, t, { channels, sender, quotes }) {
  const cron = detectSchedule(t);
  if (cron) return { nodeType: 'trigger.schedule', label: 'Schedule', config: { cron, timezone: 'UTC' } };

  let clause = firstMatch(t, WEBHOOK_TRIGGER);
  if (clause) return { nodeType: 'trigger.webhook', label: 'Webhook', config: { method: 'POST' }, content: plain('{{trigger.output.body}}'), clause };

  clause = firstMatch(t, SLACK_TRIGGER);
  if (clause) {
    const channel = text.match(/\bmessages?\b[^.,#]{0,40}(#[a-z0-9][\w-]*)/i)?.[1] || channels[0] || '#general';
    return { nodeType: 'trigger.slack.newMessage', label: 'New Slack message', config: { channel }, content: plain('{{trigger.output.text}}'), clause };
  }

  clause = firstMatch(t, EMAIL_TRIGGER);
  const isInvoice = /invoice/i.test(text);
  // Invoices come by email, also when the prompt ("route invoices to my sheet") does not say so.
  if (clause || (isInvoice && !OWN_INVOICE.test(t) && !/"_"|https:/.test(t))) {
    const subject = quotes.find((q) => /^\s+in\s+(?:the|its)\s+subject\b/i.test(q.after) || /\bsubject\s+(?:contains|containing|includes|has|is)\s*$/i.test(q.before));
    const query = [sender && `from:${sender}`, isInvoice && 'subject:invoice', subject && `subject:"${subject.text}"`].filter(Boolean).join(' ');
    return { nodeType: 'trigger.gmail.newEmail', label: isInvoice ? 'New invoice email' : 'New Gmail email', config: { query, label: 'INBOX' }, content: EMAIL_CONTENT, clause };
  }

  return { nodeType: 'trigger.manual', label: 'Manual trigger', config: {} };
}

// ---------------------------------------------------------------- steps

/** Ways of asking for an email to be sent. "Summarize the email" is not one. */
const SEND_EMAIL = [
  /\be-?mail\s+(?:(?:me|it|this to|them|him|her|us|both|everything)\b|_@_)/, // "email me"
  /(?:^|[,;.]|\band|\bthen)\s*e-?mail\s+(?:the|an?|my|our)\b/, // "…, then email the result"
  /\be-?mail\b[^.,]{0,40}\bto\s+_@_/, // "an email to me@example.com"
  /\b(?:send|forward|mail)\b(?:(?!\b(?:and|then)\s+(?:add|save|post|send|forward|e-?mail)\b)[^.,]){0,80}(?:_@_|\b(?:to my|by|via)\s+e-?mail\b|\ban?\s+(?:(?!of\b|from\b)[\w-]+\s+){0,3}e-?mail\b)/, // "send it to me@example.com"
];
const REPLY = /(?:^|[,;.]|\band|\bthen)\s*(?:then\s+|automatically\s+|auto-?)?(?:reply|respond)\b/;
const POST_TO_LINK = /\b(?:post|put|send|forward|push|submit)\b[^.,]{0,40}\bto\s+(?:(?!(?:of|from|at|on|about)\b|(?:slack|discord)\s+(?!webhook))[\w-]+\s+){0,4}https:\/\/_/;
const READ_SHEET = /\b(?:read|get|fetch|load|check|summari[sz]e|analy[sz]e)\b(?:(?!\b(?:add|append|to|into|in|row)\b)[^.,]){0,40}\b(?:sheet|spreadsheet|range)\b/;

/** Returns [{ kind, index }] in the order the steps have to run. */
function detectSteps(t, trigger, isInvoice) {
  const found = [];
  const add = (kind, ...patterns) => {
    const at = patterns.map((re) => re.exec(t)?.index).filter((i) => i !== undefined);
    if (at.length) found.push({ kind, index: Math.min(...at) });
  };

  add('summarize', /\bsummar(?:y|ise|ize|ies|izing|ising)/);
  add('classify', /\bclassif|\bcategori[sz]e|\btriage\b|\bsentiment\b/);
  add('generate', /\b(?:write|draft|generate|compose)\b(?!\s+(?:it|them|this|that|(?:the|an?)\s+(?:\w+\s+)?(?:summary|row))\b)/, /\b(?:translate|rewrite|rephrase)\b/);
  add('email', ...SEND_EMAIL);
  // "#ideas on Discord" is not a Slack channel.
  if (!/\bdiscord\b/.test(t) || /\bslack\b/.test(t)) add('slack', /\bslack\b|#_/);
  add('discord', /\bdiscord\b/);
  if (trigger.nodeType === 'trigger.gmail.newEmail') add('email', REPLY);
  if (trigger.nodeType === 'trigger.slack.newMessage') add('slack', REPLY);

  // Pages and sheets that are read come first, before the steps that need their data.
  const link = t.indexOf('https://_');
  if (POST_TO_LINK.test(t)) found.push({ kind: 'httpPost', index: link });
  else if (link >= 0 || /\bcall (?:the|an|our|my) api\b|\bhttp request\b/.test(t)) found.push({ kind: 'httpGet', index: -1 });

  const sheetAt = t.search(/\b(?:google )?sheets?\b|\bspreadsheet\b|\badd (?:a )?row\b|\bappend\b/);
  if (isInvoice) {
    // Spec pattern: invoice email -> extract -> sheet row -> notify.
    found.push({ kind: 'extract', index: 0 }, { kind: 'sheetAppend', index: sheetAt < 0 ? t.length : sheetAt });
    if (!found.some((s) => ['email', 'slack', 'discord'].includes(s.kind))) found.push({ kind: 'slack', index: t.length + 1 });
  } else {
    add('extract', /\bextract|\bpull out\b|\bparse\b/);
    if (READ_SHEET.test(t)) found.push({ kind: 'sheetRead', index: -1 });
    else if (sheetAt >= 0) found.push({ kind: 'sheetAppend', index: sheetAt });
  }

  const wait = t.match(/\bwait\s+(\d+)\s*(seconds?|secs?|minutes?|mins?)\b/);
  if (wait) found.push({ kind: 'delay', index: wait.index, seconds: Number(wait[1]) * (/^m/.test(wait[2]) ? 60 : 1) });

  return inRunningOrder(found, t);
}

/**
 * Steps run in the order they are mentioned, except that a result has to exist before it is delivered:
 * "email me a summary" mentions the email first. So an AI step goes before an output when both are in
 * one phrase, or when no later output would use its result.
 */
function inRunningOrder(found, t) {
  const seen = new Set();
  const steps = found.sort((a, b) => a.index - b.index).filter((s) => (seen.has(s.kind) ? false : seen.add(s.kind)));
  const outputs = steps.filter((s) => OUTPUT_STEPS.includes(s.kind)).map((s) => s.index);
  steps.filter((s) => AI_STEPS.includes(s.kind)).forEach((ai) => {
    const usedLater = outputs.some((at) => at > ai.index);
    const samePhrase = (at) => !/[,;]|\.\s|\b(?:and|then)\b/.test(t.slice(at, ai.index));
    const carrier = outputs.find((at) => at < ai.index && (!usedLater || samePhrase(at)));
    if (carrier !== undefined) ai.index = carrier - 0.5;
  });
  return steps.sort((a, b) => a.index - b.index);
}

// ---------------------------------------------------------------- workflow

/**
 * @returns {{ name, description, tags, nodes, edges }} nodes in the stored shape (no positions).
 */
function buildFromPrompt(prompt) {
  const text = String(prompt || '').trim();
  const url = text.match(URL_RE)?.[0] || '';
  // An address or #tag inside a quoted message or a link is not where to send it.
  const plainText = text.replace(QUOTE_RE, ' ').replace(URL_RE, ' ');
  const channels = plainText.match(CHANNEL_RE) || text.match(CHANNEL_RE) || [];
  const senders = [...text.matchAll(SENDER_RE)].map((m) => (m[1] || m[2]).toLowerCase());
  const recipient = (plainText.match(EMAIL_RE) || text.match(EMAIL_RE) || []).find((a) => !senders.includes(a.toLowerCase())) || '';

  const quotes = [...text.matchAll(QUOTE_RE)].map((m) => ({
    text: (m[1] || m[2] || m[3]).trim(),
    before: text.slice(0, m.index),
    after: text.slice(m.index + m[0].length),
  }));
  // Text to send as it is: post "…", saying "…", reply with "…".
  const isMessage = (q) => /\b(?:say(?:s|ing)?|send|post|reply|respond)\b[^".,]{0,40}$|(?:^|[,;.]|\band|\bthen)\s*(?:e-?mail|tell|notify)\b[^".,]{0,40}$/i.test(q.before);
  const isLabel = (q) => /\b(?:as|into|or|titled|called|named)\s*$|["”'’]\s*,\s*$/i.test(q.before);
  const message = quotes.find(isMessage)?.text;
  const quoted = (quotes.find((q) => !isLabel(q) && !isMessage(q)) || quotes.find((q) => !isLabel(q)))?.text;

  const t = searchable(text);
  const trigger = detectTrigger(text, t, { channels, sender: senders[0], quotes });
  const isInvoice = /invoice/i.test(text) && (trigger.nodeType === 'trigger.gmail.newEmail' || !OWN_INVOICE.test(t));
  const { clause } = trigger;
  // The words that describe the trigger do not ask for a step.
  const request = clause ? t.slice(0, clause.index) + ' '.repeat(clause[0].length) + t.slice(clause.index + clause[0].length) : t;
  let steps = detectSteps(request, trigger, isInvoice);
  if (steps.length === 0) steps = [{ kind: 'generate' }];

  const nodes = [{ id: 'trigger', data: { label: trigger.label, nodeType: trigger.nodeType, config: trigger.config } }];
  const edges = [];
  const push = (nodeType, label, config) => {
    const source = nodes[nodes.length - 1].id;
    const id = `n${nodes.length}`;
    nodes.push({ id, data: { label, nodeType, config } });
    edges.push({ id: `e_${source}_${id}`, source, target: id });
    return (output) => `{{${id}.output.${output}}}`;
  };

  // What there is to work on: what the trigger, a page or a sheet delivers, else quoted text. Empty if the
  // prompt does not say; the editor then asks for it.
  let content = trigger.content || (quoted ? plain(quoted) : null);
  let fromOutside = Boolean(trigger.content);
  // What the AI steps have found out so far.
  const results = { fields: [], category: '', summary: '', written: '' };
  const hasText = () => Boolean(results.fields.length || results.summary || results.written);

  const sheetRow = () => {
    const cells = [...results.fields.map((f) => f.ref), results.category, results.summary, results.written].filter(Boolean);
    // A category means little without what it describes.
    return hasText() ? cells : [...(content?.cells || ['{{trigger.output.triggeredAt}}']), ...cells];
  };

  const inSheet = steps.some((s) => s.kind === 'sheetAppend');
  const messageText = (fallback) => {
    if (results.written) return [results.summary, results.written].filter(Boolean).join('\n\n');
    if (message) return [message, results.summary].filter(Boolean).join('\n\n');
    const fields = results.summary && inSheet ? [] : results.fields; // already in the sheet
    return [
      results.category && `Category: ${results.category}`,
      fields.map((f) => `${f.label}: ${f.ref}`).join('\n'),
      results.summary || (hasText() ? '' : content?.text),
    ].filter(Boolean).join('\n\n') || fallback;
  };

  const requestBody = () => ({
    ...Object.fromEntries(results.fields.map((f) => [f.name, f.ref])),
    category: results.category || undefined,
    summary: results.summary || undefined,
    text: results.written || message || (hasText() ? undefined : content?.text),
  });

  steps.forEach((step) => {
    switch (step.kind) {
      case 'summarize':
        results.summary = push('ai.summarize', 'Summarize', { text: content?.text || '', maxWords: 80 })('summary');
        break;
      case 'classify':
        results.category = push('ai.classify', 'Classify', { text: content?.text || '', categories: categoriesFrom(text).join(', ') })('category');
        break;
      case 'extract': {
        const names = fieldsFrom(text, isInvoice);
        const output = push('ai.extractFields', isInvoice ? 'Extract invoice fields' : 'Extract fields', { text: content?.text || '', fields: names.join(', ') });
        results.fields = names.map((name) => {
          const label = name.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
          return { name, label: label[0].toUpperCase() + label.slice(1), ref: output(`fields.${name}`) };
        });
        break;
      }
      case 'generate': {
        const task = fromOutside ? `Write the text this automation needs, ready to send.\n\nAutomation: ${text}\n\nIncoming content:\n${content.text}` : text;
        results.written = push('ai.generateText', 'Generate text', { prompt: task, temperature: 0.7 })('text');
        if (!fromOutside) content = plain(results.written);
        break;
      }
      case 'sheetAppend':
        push('action.sheets.appendRow', 'Append sheet row', {
          spreadsheetId: '',
          sheetName: /\binvoices?\s+(?:google\s+)?(?:sheet|spreadsheet|tab)\b/i.test(text) ? 'Invoices' : 'Sheet1',
          values: JSON.stringify(sheetRow()),
        });
        break;
      case 'sheetRead':
        content = plain(push('action.sheets.readRange', 'Read sheet range', { spreadsheetId: '', range: 'Sheet1!A1:D50' })('values'));
        fromOutside = true;
        break;
      case 'email': {
        const title = message || quoted;
        push('action.gmail.send', 'Send email', {
          to: recipient,
          subject: isInvoice ? 'New invoice received' : title ? titleCase(title.slice(0, 60)) : 'Message from Agentflow',
          body: messageText('Hello,\n\nThis message was sent by your Agentflow workflow.'),
        });
        break;
      }
      case 'slack': {
        const target = trigger.nodeType === 'trigger.slack.newMessage' ? channels.find((c) => c !== trigger.config.channel) || trigger.config.channel : channels[0];
        push('action.slack.postMessage', 'Post to Slack', { channel: target || (isInvoice ? '#finance' : '#general'), text: messageText('Update from your Agentflow workflow') });
        break;
      }
      case 'discord':
        push('action.discord.postMessage', 'Post to Discord', { channelId: '', content: messageText('Update from your Agentflow workflow') });
        break;
      case 'httpGet':
        content = plain(push('action.http.request', 'HTTP request', { method: 'GET', url })('data'));
        fromOutside = true;
        break;
      case 'httpPost':
        push('action.http.request', 'HTTP request', { method: 'POST', url, body: JSON.stringify(requestBody()) });
        break;
      case 'delay':
        push('logic.delay', 'Delay', { seconds: step.seconds });
        break;
      default:
        break;
    }
  });

  const providers = new Set();
  nodes.forEach((node) => {
    const type = node.data.nodeType;
    if (type.includes('gmail')) providers.add('gmail');
    if (type.includes('slack')) providers.add('slack');
    if (type.includes('discord')) providers.add('discord');
    if (type.includes('sheets')) providers.add('sheets');
    if (type.startsWith('ai.')) providers.add('ai');
  });

  // Name from what the workflow does, e.g. "Schedule: Summarize → Send email".
  const stepLabels = nodes.slice(1).map((node) => node.data.label);
  const prefix = trigger.nodeType === 'trigger.manual' ? '' : `${trigger.label}: `;
  const name = isInvoice ? 'Invoice routing' : `${prefix}${stepLabels.join(' → ')}`.slice(0, 120) || 'Generated workflow';

  return {
    name,
    description: text.slice(0, 2000),
    tags: [...providers],
    nodes,
    edges,
  };
}

module.exports = { buildFromPrompt };
