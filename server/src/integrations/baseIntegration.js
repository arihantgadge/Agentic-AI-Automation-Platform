/**
 * Common interface every provider implements (spec.md §4.5). Providers talk to their
 * REST APIs with fetch and translate HTTP failures into StepErrors the recovery agent
 * understands. They never see the database; integrationService passes decrypted
 * credentials in and stores whatever comes back.
 *
 * credentials: { accessToken, refreshToken, expiresAt, metadata }
 */
const { StepError } = require('../utils/StepError');

const TIMEOUT_MS = 20000;

class BaseIntegration {
  /** @param {{ id: string, label: string, scopes: string[] }} opts */
  constructor({ id, label, scopes = [] }) {
    this.id = id;
    this.label = label;
    this.scopes = scopes;
  }

  /** True when the server has the client id/secret (or bot token) this provider needs. */
  isConfigured() {
    return false;
  }

  /** Env vars to set when not configured, for the UI hint. */
  requiredEnv() {
    return [];
  }

  /** URL to send the user to. `state` is a signed, short-lived token. */
  getAuthUrl(_state) {
    throw new Error(`${this.label}: getAuthUrl not implemented`);
  }

  /**
   * Exchanges the OAuth callback for credentials.
   * @returns {{ accessToken, refreshToken?, expiresAt?, scopes, accountLabel, metadata? }}
   */
  async handleCallback(_query) {
    throw new Error(`${this.label}: handleCallback not implemented`);
  }

  /** Returns new credentials, or null when the provider's tokens do not expire. */
  async refreshToken(_credentials) {
    return null;
  }

  /** @returns {{ ok: true, accountLabel?: string }} or throws StepError */
  async testConnection(_credentials) {
    throw new Error(`${this.label}: testConnection not implemented`);
  }

  /** Runs one action. Must return every output field the node catalog declares. */
  async execute(action, _config, _credentials) {
    throw new StepError('API_FAILURE', `${this.label} does not support "${action}"`);
  }

  /** Best-effort token revocation on disconnect. */
  async revoke(_credentials) {}

  // ---------------------------------------------------------------- helpers
  /**
   * fetch wrapper with timeout and error mapping.
   * @returns parsed JSON (or text) body
   */
  async request(url, { method = 'GET', headers = {}, body, form, json } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const opts = { method, headers: { ...headers }, signal: controller.signal };
    if (form) {
      opts.body = new URLSearchParams(form).toString();
      opts.headers['Content-Type'] = 'application/x-www-form-urlencoded';
    } else if (json !== undefined) {
      opts.body = JSON.stringify(json);
      opts.headers['Content-Type'] = 'application/json; charset=utf-8';
    } else if (body !== undefined) {
      opts.body = body;
    }

    let res;
    let text;
    try {
      res = await fetch(url, opts);
      text = await res.text(); // inside the time limit: a service can also stall halfway
    } catch (err) {
      throw new StepError('TRANSIENT', `${this.label}: ${err.name === 'AbortError' ? `timed out after ${TIMEOUT_MS / 1000}s` : `network error (${err.message})`}`);
    } finally {
      clearTimeout(timer);
    }

    let data = text;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      /* keep text */
    }
    if (!res.ok) throw this.httpError(res.status, data);
    return data;
  }

  /** Maps an HTTP failure to a StepError. Providers can override for their error shapes. */
  httpError(status, data) {
    const detail = this.errorDetail(data);
    const msg = `${this.label} API ${status}${detail ? `: ${detail}` : ''}`;
    if (status === 401) return new StepError('AUTH_EXPIRED', `AUTH_EXPIRED: ${msg}`);
    if (status === 429) return new StepError('RATE_LIMIT', msg);
    if (status >= 500) return new StepError('TRANSIENT', msg);
    if (status === 403) {
      if (/SERVICE_DISABLED|accessNotConfigured|has not been used|is disabled/i.test(detail)) {
        return new StepError('SERVICE_DISABLED', `SERVICE_DISABLED: ${msg}`);
      }
      if (/rate|quota/i.test(detail)) return new StepError('RATE_LIMIT', msg);
      return new StepError('PERMISSION_DENIED', `PERMISSION_DENIED: ${msg}`);
    }
    return new StepError('API_FAILURE', msg);
  }

  errorDetail(data) {
    if (!data || typeof data !== 'object') return typeof data === 'string' ? data.slice(0, 300) : '';
    const e = data.error;
    if (typeof e === 'string') return [e, data.error_description].filter(Boolean).join(': ');
    if (e && typeof e === 'object') {
      const reason = e.details?.find?.((d) => d.reason)?.reason || e.errors?.[0]?.reason || e.status;
      return [reason, e.message].filter(Boolean).join(': ').slice(0, 300);
    }
    return (data.message || '').slice(0, 300);
  }

  requireToken(credentials) {
    if (!credentials?.accessToken) {
      throw new StepError('MISSING_CREDENTIAL', `MISSING_CREDENTIAL: no ${this.label} access token stored. Reconnect it on the Integrations page.`);
    }
    return credentials.accessToken;
  }
}

module.exports = { BaseIntegration };
