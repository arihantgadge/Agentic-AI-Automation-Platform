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

    return super.execute(action, config, credentials);
  }
}

module.exports = { GmailIntegration, buildRawMessage };
