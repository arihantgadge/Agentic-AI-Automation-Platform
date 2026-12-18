const { GoogleIntegration } = require('./googleBase');
const { StepError } = require('../utils/StepError');

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const EMAIL_RE = /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/;

/** RFC 2047 encoded-word for non-ASCII header values. */
function encodeHeader(value) {
  const v = String(value ?? '').replace(/[\r\n]+/g, ' ');
  // eslint-disable-next-line no-control-regex
  return /^[\x00-\x7F]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, 'utf8').toString('base64')}?=`;
}

function addressList(value, field) {
  const list = String(value ?? '')
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
  list.forEach((a) => {
    if (!EMAIL_RE.test(a)) throw new StepError('MISSING_FIELDS', `"${a}" in ${field} is not a valid email address`);
  });
  return list;
}

function buildRawMessage({ to, cc, subject, body }) {
  const toList = addressList(to, 'to');
  if (!toList.length) throw new StepError('MISSING_FIELDS', 'Email needs at least one recipient');
  const ccList = addressList(cc, 'cc');
  const text = typeof body === 'string' ? body : JSON.stringify(body, null, 2);
  const lines = [
    `To: ${toList.join(', ')}`,
    ...(ccList.length ? [`Cc: ${ccList.join(', ')}`] : []),
    `Subject: ${encodeHeader(subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(text, 'utf8').toString('base64'),
  ];
  return Buffer.from(lines.join('\r\n'), 'utf8').toString('base64url');
}

class GmailIntegration extends GoogleIntegration {
  constructor() {
    super({
      id: 'gmail',
      label: 'Gmail',
      scopes: ['https://www.googleapis.com/auth/gmail.send', 'https://www.googleapis.com/auth/gmail.readonly'],
    });
  }

  async testConnection(credentials) {
    const profile = await this.request(`${API}/profile`, { headers: this.auth(credentials) });
    return { ok: true, accountLabel: profile.emailAddress };
  }

  async execute(action, config, credentials) {
    if (action === 'send') {
      const raw = buildRawMessage(config);
      const sent = await this.request(`${API}/messages/send`, { method: 'POST', headers: this.auth(credentials), json: { raw } });
      return { messageId: sent.id, threadId: sent.threadId };
    }

    if (action === 'read') {
      const max = Math.min(Math.max(Number(config.maxResults) || 10, 1), 25);
      const params = new URLSearchParams({ maxResults: String(max) });
      if (config.query) params.set('q', String(config.query));
      const list = await this.request(`${API}/messages?${params}`, { headers: this.auth(credentials) });
      const ids = (list.messages || []).map((m) => m.id);
      const messages = await Promise.all(
        ids.map(async (id) => {
          const m = await this.request(
            `${API}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`,
            { headers: this.auth(credentials) }
          );
          const header = (name) => m.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
          return { id: m.id, threadId: m.threadId, from: header('From'), to: header('To'), subject: header('Subject'), date: header('Date'), snippet: m.snippet || '' };
        })
      );
      return { messages, count: messages.length };
    }

    if (action === 'latest') {
      // Used when a "New Gmail email" trigger is run by hand: the newest matching email stands in for the event.
      const q = [config.query, config.label ? `label:${config.label}` : 'in:inbox'].filter(Boolean).join(' ');
      const list = await this.request(`${API}/messages?${new URLSearchParams({ maxResults: '1', q })}`, { headers: this.auth(credentials) });
      const id = list.messages?.[0]?.id;
      if (!id) throw new StepError('MISSING_FIELDS', `No email matches "${q}" yet. Send yourself a matching email, or change the trigger's search filter.`);
      const m = await this.request(`${API}/messages/${id}?format=full`, { headers: this.auth(credentials) });
      const header = (name) => m.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
      return {
        from: header('From'),
        to: header('To'),
        subject: header('Subject'),
        body: messageText(m.payload) || m.snippet || '',
        messageId: m.id,
        receivedAt: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : new Date().toISOString(),
      };
    }

    return super.execute(action, config, credentials);
  }
}

/** Plain-text body of a Gmail message payload (falls back to HTML with tags stripped). */
function messageText(payload) {
  const decode = (data) => Buffer.from(String(data || ''), 'base64url').toString('utf8');
  const parts = [];
  const walk = (p) => {
    if (!p) return;
    if (p.body?.data) parts.push({ type: p.mimeType || '', text: decode(p.body.data) });
    (p.parts || []).forEach(walk);
  };
  walk(payload);
  const plain = parts.find((p) => p.type === 'text/plain');
  if (plain) return plain.text.trim().slice(0, 20000);
  const html = parts.find((p) => p.type === 'text/html');
  if (html) {
    return html.text
      .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>|<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n\s*\n+/g, '\n')
      .trim()
      .slice(0, 20000);
  }
  return '';
}

module.exports = { GmailIntegration, buildRawMessage };
