const { BaseIntegration } = require('./baseIntegration');
const { env } = require('../config/env');
const { StepError } = require('../utils/StepError');

const API = 'https://slack.com/api';
const BOT_SCOPES = ['chat:write', 'chat:write.public', 'channels:read', 'channels:history'];

/** Slack replies HTTP 200 with { ok: false, error } for most failures. */
const AUTH_ERRORS = new Set(['invalid_auth', 'not_authed', 'token_revoked', 'token_expired', 'account_inactive']);
const PERMISSION_ERRORS = new Set(['missing_scope', 'not_in_channel', 'restricted_action', 'ekm_access_denied']);

class SlackIntegration extends BaseIntegration {
  constructor() {
    super({ id: 'slack', label: 'Slack', scopes: BOT_SCOPES });
  }

  isConfigured() {
    return Boolean(env.slack.clientId && env.slack.clientSecret && env.slack.redirectUri);
  }

  requiredEnv() {
    return ['SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET', 'SLACK_REDIRECT_URI'];
  }

  getAuthUrl(state) {
    const params = new URLSearchParams({
      client_id: env.slack.clientId,
      scope: BOT_SCOPES.join(','),
      redirect_uri: env.slack.redirectUri,
      state,
    });
    return `https://slack.com/oauth/v2/authorize?${params}`;
  }

  /** Calls a Slack Web API method and maps { ok: false } to StepErrors. */
  async call(method, credentials, payload, { form = false } = {}) {
    const headers = credentials ? { Authorization: `Bearer ${this.requireToken(credentials)}` } : {};
    const data = await this.request(`${API}/${method}`, { method: 'POST', headers, ...(form ? { form: payload } : { json: payload }) });
    if (data.ok) return data;
    const code = data.error || 'unknown_error';
    if (AUTH_ERRORS.has(code)) throw new StepError('AUTH_EXPIRED', `AUTH_EXPIRED: Slack ${code}. Reconnect Slack on the Integrations page.`);
    if (code === 'ratelimited') throw new StepError('RATE_LIMIT', 'Slack rate limit reached');
    if (PERMISSION_ERRORS.has(code)) throw new StepError('PERMISSION_DENIED', `PERMISSION_DENIED: Slack ${code}${code === 'not_in_channel' ? ' (invite the app to the channel)' : ''}`);
    if (code === 'channel_not_found') throw new StepError('API_FAILURE', 'Slack channel not found. Check the channel name or ID.');
    if (code === 'internal_error' || code === 'service_unavailable' || code === 'fatal_error') throw new StepError('TRANSIENT', `Slack ${code}`);
    throw new StepError('API_FAILURE', `Slack ${code}`);
  }

  async handleCallback({ code }) {
    if (!code) throw new StepError('API_FAILURE', 'Slack did not return an authorization code');
    const data = await this.call(
      'oauth.v2.access',
      null,
      { client_id: env.slack.clientId, client_secret: env.slack.clientSecret, code, redirect_uri: env.slack.redirectUri },
      { form: true }
    );
    return {
      accessToken: data.access_token, // bot token (xoxb-); does not expire unless token rotation is on
      refreshToken: data.refresh_token || null,
      expiresAt: data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : null,
      scopes: String(data.scope || '').split(',').filter(Boolean),
      accountLabel: data.team?.name ? `${data.team.name} workspace` : 'Slack workspace',
      metadata: { teamId: data.team?.id || null, botUserId: data.bot_user_id || null },
    };
  }

  async refreshToken(credentials) {
    if (!credentials.refreshToken) return null; // non-rotating bot token
    const data = await this.call(
      'oauth.v2.access',
      null,
      { client_id: env.slack.clientId, client_secret: env.slack.clientSecret, grant_type: 'refresh_token', refresh_token: credentials.refreshToken },
      { form: true }
    );
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || credentials.refreshToken,
      expiresAt: data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : null,
    };
  }

  async testConnection(credentials) {
    const data = await this.call('auth.test', credentials, {});
    return { ok: true, accountLabel: data.team ? `${data.team} workspace` : undefined };
  }

  async execute(action, config, credentials) {
    if (action === 'postMessage') {
      const channel = String(config.channel || '').trim();
      if (!channel) throw new StepError('MISSING_FIELDS', 'Slack channel is required');
      const text = typeof config.text === 'string' ? config.text : JSON.stringify(config.text);
      const data = await this.call('chat.postMessage', credentials, { channel, text, unfurl_links: false });
      return { ts: data.ts, channel: data.channel };
    }
    if (action === 'latest') {
      // Used when a "New Slack message" trigger is run by hand: the newest matching message stands in for the event.
      const channelId = await this.resolveChannelId(String(config.channel || ''), credentials);
      const data = await this.call('conversations.history', credentials, { channel: channelId, limit: '50' }, { form: true });
      const keyword = String(config.keyword || '').trim().toLowerCase();
      const msg = (data.messages || []).find(
        (m) => !m.subtype && m.text && (!keyword || m.text.toLowerCase().includes(keyword))
      );
      if (!msg) {
        throw new StepError('MISSING_FIELDS', `No message${keyword ? ` containing "${keyword}"` : ''} found in ${config.channel} yet. Post one there first.`);
      }
      return { text: msg.text, user: msg.user || '', channel: channelId, ts: msg.ts };
    }
    return super.execute(action, config, credentials);
  }

  /** Accepts "#name", "name" or a channel ID; returns the channel ID. */
  async resolveChannelId(channel, credentials) {
    const value = channel.trim();
    if (!value) throw new StepError('MISSING_FIELDS', 'Slack channel is required');
    if (/^[CG][A-Z0-9]{6,}$/.test(value)) return value;
    const name = value.replace(/^#/, '').toLowerCase();
    let cursor = '';
    for (let page = 0; page < 10; page += 1) {
      const data = await this.call(
        'conversations.list',
        credentials,
        { types: 'public_channel', exclude_archived: 'true', limit: '200', ...(cursor ? { cursor } : {}) },
        { form: true }
      );
      const hit = (data.channels || []).find((c) => c.name === name);
      if (hit) {
        // The bot must be a member to read history; joining a public channel needs channels:join, so ask instead.
        if (hit.is_member === false) {
          throw new StepError('PERMISSION_DENIED', `PERMISSION_DENIED: add the Agentflow app to #${name} first (in Slack: /invite @Agentflow)`);
        }
        return hit.id;
      }
      cursor = data.response_metadata?.next_cursor || '';
      if (!cursor) break;
    }
    throw new StepError('API_FAILURE', `Slack channel #${name} not found. Check the channel name.`);
  }

  async revoke(credentials) {
    await this.call('auth.revoke', credentials, {}).catch(() => {});
  }
}

module.exports = { SlackIntegration };
