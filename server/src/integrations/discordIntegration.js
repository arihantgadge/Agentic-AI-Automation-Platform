/**
 * Discord: OAuth2 with the `bot` scope adds the platform's bot to the user's server;
 * messages are then posted with the server-wide DISCORD_BOT_TOKEN.
 */
const { BaseIntegration } = require('./baseIntegration');
const { env } = require('../config/env');
const { StepError } = require('../utils/StepError');

const API = 'https://discord.com/api/v10';
// VIEW_CHANNEL (1024) + SEND_MESSAGES (2048)
const BOT_PERMISSIONS = String(1024 + 2048);

class DiscordIntegration extends BaseIntegration {
  constructor() {
    super({ id: 'discord', label: 'Discord', scopes: ['bot'] });
  }

  isConfigured() {
    return Boolean(env.discord.clientId && env.discord.clientSecret && env.discord.redirectUri && env.discord.botToken);
  }

  requiredEnv() {
    return ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'DISCORD_REDIRECT_URI', 'DISCORD_BOT_TOKEN'];
  }

  getAuthUrl(state) {
    const params = new URLSearchParams({
      client_id: env.discord.clientId,
      scope: 'bot',
      permissions: BOT_PERMISSIONS,
      response_type: 'code',
      redirect_uri: env.discord.redirectUri,
      state,
    });
    return `https://discord.com/oauth2/authorize?${params}`;
  }

  botHeaders() {
    if (!env.discord.botToken) {
      throw new StepError('MISSING_CREDENTIAL', 'MISSING_CREDENTIAL: DISCORD_BOT_TOKEN is not set on the server');
    }
    return { Authorization: `Bot ${env.discord.botToken}` };
  }

  async handleCallback({ code, guild_id: guildIdFromQuery }) {
    if (!code) throw new StepError('API_FAILURE', 'Discord did not return an authorization code');
    const token = await this.request(`${API}/oauth2/token`, {
      method: 'POST',
      form: {
        client_id: env.discord.clientId,
        client_secret: env.discord.clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: env.discord.redirectUri,
      },
    });
    // The verified guild comes from the token response; the query value is only a fallback.
    const guild = token.guild || {};
    const guildId = guild.id || guildIdFromQuery;
    if (!guildId) throw new StepError('API_FAILURE', 'Discord did not say which server the bot was added to');
    return {
      // The bot token lives in env; store a marker so the record reads as connected.
      accessToken: 'bot',
      refreshToken: null,
      expiresAt: null,
      scopes: String(token.scope || 'bot').split(' '),
      accountLabel: guild.name ? `${guild.name} server` : 'Discord server',
      metadata: { guildId },
    };
  }

  async testConnection(credentials) {
    const guildId = credentials?.metadata?.guildId;
    const me = await this.request(`${API}/users/@me`, { headers: this.botHeaders() });
    if (guildId) {
      const guild = await this.request(`${API}/guilds/${guildId}`, { headers: this.botHeaders() });
      return { ok: true, accountLabel: `${guild.name} server` };
    }
    return { ok: true, accountLabel: me.username };
  }

  httpError(status, data) {
    // 50001 Missing Access / 50013 Missing Permissions
    if (status === 403 || data?.code === 50001 || data?.code === 50013) {
      return new StepError('PERMISSION_DENIED', `PERMISSION_DENIED: Discord ${data?.message || 'missing access'} (check the bot can see and post in that channel)`);
    }
    if (status === 404) {
      return new StepError('API_FAILURE', `Discord ${data?.message || 'resource not found'}. Check the channel ID and that the bot is still in the server.`);
    }
    if (status === 401) return new StepError('AUTH_EXPIRED', 'AUTH_EXPIRED: the Discord bot token was rejected');
    return super.httpError(status, data);
  }

  async execute(action, config, credentials) {
    if (action === 'postMessage') {
      const channelId = String(config.channelId || '').trim();
      if (!/^\d{5,25}$/.test(channelId)) throw new StepError('MISSING_FIELDS', 'Discord channel ID must be the numeric ID (enable Developer Mode, right-click the channel, Copy ID)');
      const content = (typeof config.content === 'string' ? config.content : JSON.stringify(config.content)).slice(0, 2000);
      const msg = await this.request(`${API}/channels/${channelId}/messages`, {
        method: 'POST',
        headers: this.botHeaders(),
        json: { content, allowed_mentions: { parse: [] } },
      });
      return { messageId: msg.id };
    }
    return super.execute(action, config, credentials);
  }
}

module.exports = { DiscordIntegration };
