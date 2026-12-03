/**
 * Shared Google OAuth 2.0 logic for Gmail and Google Sheets (one Google client, separate
 * Integration records with their own scopes).
 */
const { BaseIntegration } = require('./baseIntegration');
const { env } = require('../config/env');
const { StepError } = require('../utils/StepError');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

class GoogleIntegration extends BaseIntegration {
  isConfigured() {
    return Boolean(env.google.clientId && env.google.clientSecret && env.google.redirectUri);
  }

  requiredEnv() {
    return ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'];
  }

  getAuthUrl(state) {
    const params = new URLSearchParams({
      client_id: env.google.clientId,
      redirect_uri: env.google.redirectUri,
      response_type: 'code',
      scope: ['openid', 'email', ...this.scopes].join(' '),
      access_type: 'offline', // ask for a refresh token
      prompt: 'consent', // always return a refresh token, even on reconnect
      include_granted_scopes: 'true',
      state,
    });
    return `${AUTH_URL}?${params}`;
  }

  async handleCallback({ code }) {
    if (!code) throw new StepError('API_FAILURE', 'Google did not return an authorization code');
    const token = await this.request(TOKEN_URL, {
      method: 'POST',
      form: {
        code,
        client_id: env.google.clientId,
        client_secret: env.google.clientSecret,
        redirect_uri: env.google.redirectUri,
        grant_type: 'authorization_code',
      },
    });
    const granted = String(token.scope || '').split(' ').filter(Boolean);
    const missing = this.scopes.filter((s) => !granted.includes(s));
    if (missing.length) {
      throw new StepError('PERMISSION_DENIED', `PERMISSION_DENIED: Google did not grant ${missing.join(', ')}. Reconnect and allow all requested permissions.`);
    }
    const user = await this.request(USERINFO_URL, { headers: { Authorization: `Bearer ${token.access_token}` } }).catch(() => ({}));
    return {
      accessToken: token.access_token,
      refreshToken: token.refresh_token || null,
      expiresAt: token.expires_in ? new Date(Date.now() + token.expires_in * 1000) : null,
      scopes: granted,
      accountLabel: user.email || 'Google account',
    };
  }

  async refreshToken(credentials) {
    if (!credentials.refreshToken) {
      throw new StepError('AUTH_EXPIRED', `AUTH_EXPIRED: the ${this.label} token expired and no refresh token is stored. Reconnect it on the Integrations page.`);
    }
    try {
      const token = await this.request(TOKEN_URL, {
        method: 'POST',
        form: {
          client_id: env.google.clientId,
          client_secret: env.google.clientSecret,
          refresh_token: credentials.refreshToken,
          grant_type: 'refresh_token',
        },
      });
      return {
        accessToken: token.access_token,
        refreshToken: token.refresh_token || credentials.refreshToken,
        expiresAt: token.expires_in ? new Date(Date.now() + token.expires_in * 1000) : null,
      };
    } catch (err) {
      // invalid_grant = the user revoked access or the refresh token expired.
      if (/invalid_grant|API 400|API 401/.test(err.message)) {
        throw new StepError('AUTH_EXPIRED', `AUTH_EXPIRED: ${this.label} access was revoked or expired. Reconnect it on the Integrations page.`);
      }
      throw err;
    }
  }

  async revoke(credentials) {
    const token = credentials.refreshToken || credentials.accessToken;
    if (token) await this.request(REVOKE_URL, { method: 'POST', form: { token } }).catch(() => {});
  }

  auth(credentials) {
    return { Authorization: `Bearer ${this.requireToken(credentials)}` };
  }
}

module.exports = { GoogleIntegration, USERINFO_URL };
