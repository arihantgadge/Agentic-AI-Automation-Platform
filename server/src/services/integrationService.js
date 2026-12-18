/**
 * Integration gateway and connection lifecycle (spec.md §4.5).
 *
 * - The execution agent reaches third-party services ONLY through
 *   `forOwner(ownerId).execute(provider, action, config)`.
 * - OAuth: startOAuth() signs a short-lived, single-use `state`; handleCallback() verifies it,
 *   exchanges the code, and stores tokens encrypted with CREDENTIAL_ENCRYPTION_KEY.
 * - Tokens are decrypted only inside this service, at call time, and never logged or returned.
 * - Missing connections fail with INTEGRATION_NOT_CONNECTED; revoked/expired ones with AUTH_EXPIRED.
 */
const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const jwt = require('jsonwebtoken');
const Integration = require('../models/Integration');
const registry = require('../integrations');
const notificationService = require('./notificationService');
const { env } = require('../config/env');
const { encrypt, decrypt, isEncryptionConfigured } = require('../utils/crypto');
const { AppError } = require('../utils/AppError');
const { StepError } = require('../utils/StepError');
const logger = require('../utils/logger');

const OAUTH_PROVIDERS = ['gmail', 'google-sheets', 'slack', 'discord'];
const STATE_TTL_SECONDS = 600;
const REFRESH_MARGIN_MS = 60 * 1000;

// ================================================================ connection lifecycle

function providerOrThrow(provider) {
  const impl = registry.get(provider);
  if (!impl) throw new AppError('NOT_FOUND', `Unknown integration "${provider}"`);
  return impl;
}

function describe(impl, record) {
  const json = record ? record.toJSON() : null;
  const expired = json?.status === 'expired';
  return {
    provider: impl.id,
    label: impl.label,
    configured: impl.isConfigured(),
    requiredEnv: impl.isConfigured() ? [] : impl.requiredEnv(),
    status: json?.status || 'disconnected',
    connected: json?.status === 'connected',
    enabled: json ? json.enabled : true,
    accountLabel: json?.accountLabel || null,
    scopes: json?.scopes || [],
    expiresAt: json?.expiresAt || null,
    lastError: json?.lastError || null,
    lastCheckedAt: json?.lastCheckedAt || null,
    connectedAt: json?.status === 'connected' || expired ? json?.updatedAt : null,
  };
}

/** One entry per supported provider, merged with the user's stored record (never tokens). */
async function listIntegrations(user) {
  const records = await Integration.find({ owner: user.id, provider: { $in: OAUTH_PROVIDERS } });
  const byProvider = new Map(records.map((r) => [r.provider, r]));
  return {
    integrations: registry.all().map((impl) => describe(impl, byProvider.get(impl.id))),
    encryptionConfigured: isEncryptionConfigured(),
    ai: { openrouter: Boolean(env.openrouter.apiKey), gemini: Boolean(env.gemini.apiKey) },
  };
}

/** Per-provider health summary. */
async function statusSummary(user) {
  const { integrations, encryptionConfigured } = await listIntegrations(user);
  const now = Date.now();
  return {
    encryptionConfigured,
    providers: Object.fromEntries(
      integrations.map((i) => [
        i.provider,
        {
          status: i.status,
          enabled: i.enabled,
          configured: i.configured,
          healthy: i.connected && i.enabled,
          tokenExpiresInSeconds: i.expiresAt ? Math.round((new Date(i.expiresAt).getTime() - now) / 1000) : null,
          lastError: i.lastError,
          lastCheckedAt: i.lastCheckedAt,
        },
      ])
    ),
  };
}

// ---------------------------------------------------------------- OAuth
const usedNonces = new Map(); // nonce -> expiry ms (single-use state)

function signState(userId, provider) {
  const nonce = crypto.randomBytes(16).toString('hex');
  return jwt.sign({ sub: userId, provider, purpose: 'oauth', nonce }, env.jwtSecret, { expiresIn: STATE_TTL_SECONDS });
}

function verifyState(state) {
  let payload;
  try {
    payload = jwt.verify(String(state || ''), env.jwtSecret);
  } catch {
    throw new AppError('VALIDATION_ERROR', 'OAUTH_STATE_INVALID');
  }
  if (payload.purpose !== 'oauth' || !OAUTH_PROVIDERS.includes(payload.provider)) throw new AppError('VALIDATION_ERROR', 'OAUTH_STATE_INVALID');
  const now = Date.now();
  usedNonces.forEach((exp, n) => exp < now && usedNonces.delete(n));
  if (usedNonces.has(payload.nonce)) throw new AppError('VALIDATION_ERROR', 'OAUTH_STATE_REUSED');
  usedNonces.set(payload.nonce, payload.exp * 1000);
  return payload;
}

/** @returns {{ url }} the provider consent URL */
function startOAuth(user, provider) {
  const impl = providerOrThrow(provider);
  if (!impl.isConfigured()) {
    throw new AppError('VALIDATION_ERROR', `${impl.label} is not configured on the server. Set ${impl.requiredEnv().join(', ')} in server/.env.`);
  }
  if (!isEncryptionConfigured()) {
    throw new AppError('VALIDATION_ERROR', 'CREDENTIAL_ENCRYPTION_KEY is missing or invalid, so tokens cannot be stored safely.');
  }
  return { url: impl.getAuthUrl(signState(user.id, provider)) };
}

function clientRedirect(params) {
  return `${env.clientUrl}/integrations?${new URLSearchParams(params)}`;
}

/**
 * Handles the provider's redirect. `routeProvider` is the path segment ('google' is shared
 * by Gmail and Sheets; the state says which one). Always returns a client URL to redirect to.
 */
async function handleCallback(routeProvider, query) {
  let state;
  try {
    state = verifyState(query.state);
  } catch (err) {
    return clientRedirect({ error: err.message, provider: routeProvider });
  }
  const { provider, sub: ownerId } = state;
  const expectedRoute = provider === 'gmail' || provider === 'google-sheets' ? 'google' : provider;
  if (routeProvider !== expectedRoute && routeProvider !== provider) {
    return clientRedirect({ error: 'OAUTH_PROVIDER_MISMATCH', provider });
  }
  if (query.error) {
    // e.g. access_denied when the user clicks Cancel on the consent screen.
    return clientRedirect({ error: String(query.error).slice(0, 60).toUpperCase(), provider });
  }

  const impl = providerOrThrow(provider);
  try {
    const result = await impl.handleCallback(query);
    await Integration.findOneAndUpdate(
      { owner: ownerId, provider },
      {
        status: 'connected',
        enabled: true,
        scopes: result.scopes || [],
        accountLabel: result.accountLabel || '',
        accessTokenEncrypted: encrypt(result.accessToken),
        refreshTokenEncrypted: encrypt(result.refreshToken),
        expiresAt: result.expiresAt || null,
        metadata: result.metadata || {},
        lastError: null,
        lastCheckedAt: new Date(),
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    logger.info(`Integration connected: ${provider} for user ${ownerId}`);
    return clientRedirect({ connected: provider });
  } catch (err) {
    logger.warn(`OAuth callback for ${provider} failed: ${err.message}`);
    await Integration.findOneAndUpdate(
      { owner: ownerId, provider },
      { $set: { lastError: err.message.slice(0, 500), lastCheckedAt: new Date() }, $setOnInsert: { status: 'error' } },
      { upsert: true }
    );
    return clientRedirect({ error: err.code || 'OAUTH_EXCHANGE_FAILED', provider });
  }
}

const OAUTH_ERRORS = {
  OAUTH_STATE_INVALID: 'The sign-in link expired or was tampered with. Start the connection again.',
  OAUTH_STATE_REUSED: 'This sign-in link was already used. Start the connection again.',
  OAUTH_PROVIDER_MISMATCH: 'The callback did not match the provider being connected.',
  OAUTH_EXCHANGE_FAILED: 'The provider rejected the authorization code. Try connecting again.',
  ACCESS_DENIED: 'Access was not granted. Connect again and approve the requested permissions.',
  PERMISSION_DENIED: 'Some required permissions were not granted. Connect again and allow all of them.',
};

function describeOAuthError(code, provider) {
  const key = String(code || '').toUpperCase();
  return {
    code: key || 'UNKNOWN',
    provider: provider || null,
    message: OAUTH_ERRORS[key] || 'The connection could not be completed.',
    retry: provider ? `/api/integrations/oauth/${provider}/start` : null,
  };
}

// ---------------------------------------------------------------- management
async function updateConfig(user, { provider, enabled }) {
  const impl = providerOrThrow(provider);
  const record = await Integration.findOne({ owner: user.id, provider });
  if (!record || record.status === 'disconnected') throw new AppError('CONFLICT', `${impl.label} is not connected yet`);
  record.enabled = Boolean(enabled);
  await record.save();
  return describe(impl, record);
}

function credentialsOf(record) {
  try {
    return {
      accessToken: decrypt(record.accessTokenEncrypted),
      refreshToken: decrypt(record.refreshTokenEncrypted),
      expiresAt: record.expiresAt,
      metadata: record.metadata || {},
    };
  } catch {
    throw new StepError('AUTH_EXPIRED', 'AUTH_EXPIRED: stored credentials could not be decrypted (was CREDENTIAL_ENCRYPTION_KEY changed?). Reconnect the integration.');
  }
}

async function markExpired(record, impl, message) {
  if (record.status === 'expired') return;
  record.status = 'expired';
  record.lastError = message.slice(0, 500);
  record.lastCheckedAt = new Date();
  await record.save();
  await notificationService.create({
    owner: record.owner,
    type: 'integration.expired',
    title: `${impl.label} needs to be reconnected`,
    message,
  });
}

/** Refreshes the access token when it is about to expire; persists the new tokens. */
async function ensureFresh(record, impl, creds, { force = false } = {}) {
  const expiring = creds.expiresAt && new Date(creds.expiresAt).getTime() - Date.now() < REFRESH_MARGIN_MS;
  if (!force && !expiring) return creds;
  const refreshed = await impl.refreshToken(creds);
  if (!refreshed) return creds;
  record.accessTokenEncrypted = encrypt(refreshed.accessToken);
  if (refreshed.refreshToken) record.refreshTokenEncrypted = encrypt(refreshed.refreshToken);
  record.expiresAt = refreshed.expiresAt || null;
  await record.save();
  return { ...creds, ...refreshed };
}

async function loadConnected(ownerId, provider) {
  const impl = providerOrThrow(provider);
  const record = await Integration.findOne({ owner: ownerId, provider }).select('+accessTokenEncrypted +refreshTokenEncrypted');
  if (!record || record.status === 'disconnected' || record.status === 'error' || !record.accessTokenEncrypted) {
    throw new StepError('INTEGRATION_NOT_CONNECTED', `INTEGRATION_NOT_CONNECTED: ${impl.label} is not connected. Connect it on the Integrations page.`);
  }
  if (!record.enabled) {
    throw new StepError('INTEGRATION_NOT_CONNECTED', `INTEGRATION_NOT_CONNECTED: ${impl.label} is disabled. Enable it on the Integrations page.`);
  }
  if (record.status === 'expired') {
    throw new StepError('AUTH_EXPIRED', `AUTH_EXPIRED: the ${impl.label} connection has expired. Reconnect it on the Integrations page.`);
  }
  return { impl, record };
}

/**
 * Runs fn(credentials) with a fresh token. On AUTH_EXPIRED it refreshes once and retries;
 * if that still fails the integration is marked expired and the user is notified.
 */
async function withCredentials(record, impl, fn) {
  let creds = credentialsOf(record);
  try {
    creds = await ensureFresh(record, impl, creds);
    return await fn(creds);
  } catch (err) {
    if (err.code !== 'AUTH_EXPIRED') throw err;
    if (creds.refreshToken) {
      try {
        creds = await ensureFresh(record, impl, creds, { force: true });
        return await fn(creds);
      } catch (retryErr) {
        if (retryErr.code !== 'AUTH_EXPIRED') throw retryErr;
        await markExpired(record, impl, retryErr.message);
        throw retryErr;
      }
    }
    await markExpired(record, impl, err.message);
    throw err;
  }
}

async function testIntegration(user, provider) {
  const impl = providerOrThrow(provider);
  let record;
  try {
    ({ record } = await loadConnected(user.id, provider));
  } catch (err) {
    throw new AppError(err.code === 'AUTH_EXPIRED' ? 'AUTH_EXPIRED' : 'INTEGRATION_NOT_CONNECTED', err.message);
  }
  try {
    const result = await withCredentials(record, impl, (creds) => impl.testConnection(creds));
    record.lastCheckedAt = new Date();
    record.lastError = null;
    if (result.accountLabel) record.accountLabel = result.accountLabel;
    await record.save();
    return { ok: true, ...describe(impl, record) };
  } catch (err) {
    const fresh = await Integration.findById(record._id);
    fresh.lastError = err.message.slice(0, 500);
    fresh.lastCheckedAt = new Date();
    await fresh.save();
    return { ok: false, error: { code: err.code || 'API_FAILURE', message: err.message }, ...describe(impl, fresh) };
  }
}

async function disconnect(user, provider) {
  const impl = providerOrThrow(provider);
  const record = await Integration.findOne({ owner: user.id, provider }).select('+accessTokenEncrypted +refreshTokenEncrypted');
  if (!record) return describe(impl, null);
  try {
    await impl.revoke(credentialsOf(record));
  } catch {
    /* best effort */
  }
  record.status = 'disconnected';
  record.accessTokenEncrypted = null;
  record.refreshTokenEncrypted = null;
  record.expiresAt = null;
  record.scopes = [];
  record.lastError = null;
  record.metadata = {};
  await record.save();
  return describe(impl, record);
}

// ================================================================ built-in HTTP request node
const HTTP_TIMEOUT_MS = 20000;
const MAX_BODY_CHARS = 100000;

function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const v6 = ip.toLowerCase();
  return v6 === '::1' || v6 === '::' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe80') || v6.startsWith('::ffff:127.') || v6.startsWith('::ffff:10.') || v6.startsWith('::ffff:192.168.');
}

async function assertPublicUrl(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new StepError('MISSING_FIELDS', `"${rawUrl}" is not a valid URL`);
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new StepError('MISSING_FIELDS', 'Only http and https URLs are allowed');
  if (process.env.ALLOW_PRIVATE_HTTP_TARGETS === 'true') return url;

  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) {
    throw new StepError('PERMISSION_DENIED', 'Requests to local or internal hosts are blocked (set ALLOW_PRIVATE_HTTP_TARGETS=true to allow)');
  }
  const addresses = net.isIP(host)
    ? [{ address: host }]
    : await dns.lookup(host, { all: true }).catch(() => {
        throw new StepError('TRANSIENT', `Could not resolve ${host}`);
      });
  if (addresses.some((a) => isPrivateAddress(a.address))) {
    throw new StepError('PERMISSION_DENIED', 'Requests to private network addresses are blocked (set ALLOW_PRIVATE_HTTP_TARGETS=true to allow)');
  }
  return url;
}

/** Short, single-line error text from an upstream response body, if it has one. */
function upstreamMessage(data) {
  const raw = typeof data === 'string' ? data : data?.message || data?.error?.message || data?.error || '';
  return String(typeof raw === 'string' ? raw : '').replace(/\s+/g, ' ').trim().slice(0, 160);
}

async function httpRequest(config) {
  const url = await assertPublicUrl(config.url);
  const method = (config.method || 'GET').toUpperCase();
  const headers = config.headers && typeof config.headers === 'object' ? { ...config.headers } : {};
  // Many public APIs (GitHub among them) reject requests without a User-Agent.
  if (!Object.keys(headers).some((h) => h.toLowerCase() === 'user-agent')) headers['User-Agent'] = 'Agentflow/1.0';
  let body;
  if (config.body !== undefined && config.body !== null && config.body !== '' && !['GET', 'HEAD'].includes(method)) {
    body = typeof config.body === 'string' ? config.body : JSON.stringify(config.body);
    if (!Object.keys(headers).some((h) => h.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, { method, headers, body, signal: controller.signal, redirect: 'manual' });
  } catch (err) {
    throw new StepError('TRANSIENT', err.name === 'AbortError' ? `Request timed out after ${HTTP_TIMEOUT_MS / 1000}s` : `Request failed: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }

  const text = (await res.text()).slice(0, MAX_BODY_CHARS);
  let data = text;
  if ((res.headers.get('content-type') || '').includes('json')) {
    try {
      data = JSON.parse(text);
    } catch {
      /* keep text */
    }
  }
  if (res.status >= 400) {
    const detail = upstreamMessage(data);
    const where = `HTTP ${res.status} from ${url.host}${detail ? `: ${detail}` : ''}`;
    const rateLimited =
      res.status === 429 ||
      res.headers.get('x-ratelimit-remaining') === '0' ||
      res.headers.has('retry-after') ||
      /rate.?limit|too many requests/i.test(detail);
    if (rateLimited) throw new StepError('RATE_LIMIT', where);
    // A plain HTTP step has no integration to reconnect: 401/403 means the URL needs auth headers or is forbidden.
    if (res.status === 401 || res.status === 403) {
      throw new StepError('PERMISSION_DENIED', `${where}. The API refused access; add an Authorization header or use a public URL.`);
    }
    if (res.status >= 500) throw new StepError('TRANSIENT', where);
    throw new StepError('API_FAILURE', where);
  }
  return { status: res.status, data };
}

// ================================================================ gateway for agents
/** Integrations facade bound to one owner, used by the execution agent. */
function forOwner(ownerId) {
  return {
    async execute(provider, action, config) {
      if (provider === 'http' && action === 'request') return httpRequest(config);
      const { impl, record } = await loadConnected(ownerId, provider);
      return withCredentials(record, impl, (creds) => impl.execute(action, config, creds));
    },
  };
}

module.exports = {
  OAUTH_PROVIDERS,
  listIntegrations,
  statusSummary,
  startOAuth,
  handleCallback,
  describeOAuthError,
  updateConfig,
  testIntegration,
  disconnect,
  forOwner,
  httpRequest,
  isPrivateAddress,
};
