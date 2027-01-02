const path = require('path');
const crypto = require('crypto');
const logger = require('../utils/logger');

require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const isProduction = process.env.NODE_ENV === 'production';

function readJwtSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (isProduction) {
    throw new Error('JWT_SECRET is required in production');
  }
  logger.warn('JWT_SECRET is not set - using a random secret for this process (tokens reset on restart)');
  return crypto.randomBytes(48).toString('hex');
}

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction,
  port: Number(process.env.PORT) || 5000,
  // CLIENT_URL may list several origins separated by commas (e.g. the Vercel URL and localhost).
  // The first one is the app's main URL, used for OAuth redirects.
  clientUrls: (process.env.CLIENT_URL || 'http://localhost:3000')
    .split(',')
    .map((u) => u.trim().replace(/\/+$/, ''))
    .filter(Boolean),
  get clientUrl() {
    return this.clientUrls[0];
  },

  mongoUri: process.env.MONGO_URI || '',
  redisUrl: process.env.REDIS_URL || '',

  // Runs that may be in progress at once. Runs mostly wait (for services, or in a Delay step), so this can be
  // well above the number of CPU cores.
  executionConcurrency: Math.max(1, parseInt(process.env.EXECUTION_CONCURRENCY, 10) || 10),

  jwtSecret: readJwtSecret(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  credentialEncryptionKey: process.env.CREDENTIAL_ENCRYPTION_KEY || '',

  openrouter: {
    apiKey: process.env.OPENROUTER_API_KEY || '',
    model: process.env.OPENROUTER_MODEL || '',
  },
  gemini: {
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || '',
  },
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    redirectUri: process.env.GOOGLE_REDIRECT_URI || '',
  },
  slack: {
    clientId: process.env.SLACK_CLIENT_ID || '',
    clientSecret: process.env.SLACK_CLIENT_SECRET || '',
    redirectUri: process.env.SLACK_REDIRECT_URI || '',
  },
  discord: {
    clientId: process.env.DISCORD_CLIENT_ID || '',
    clientSecret: process.env.DISCORD_CLIENT_SECRET || '',
    botToken: process.env.DISCORD_BOT_TOKEN || '',
    redirectUri: process.env.DISCORD_REDIRECT_URI || '',
  },
};

/** Which optional services are configured. Never includes secret values. */
function serviceSummary() {
  const on = (v) => (v ? 'enabled' : 'disabled');
  return {
    mongo: env.mongoUri ? 'configured' : 'fallback (in-memory)',
    redis: env.redisUrl ? 'configured' : 'fallback (in-memory)',
    openrouter: on(env.openrouter.apiKey),
    gemini: on(env.gemini.apiKey),
    google: on(env.google.clientId && env.google.clientSecret),
    slack: on(env.slack.clientId && env.slack.clientSecret),
    discord: on(env.discord.clientId && env.discord.clientSecret),
    credentialEncryption: /^[0-9a-fA-F]{64}$/.test(env.credentialEncryptionKey) ? 'enabled' : 'missing or invalid',
  };
}

function logServiceSummary() {
  const summary = serviceSummary();
  logger.info('Service configuration:');
  Object.entries(summary).forEach(([name, state]) => logger.info(`  ${name.padEnd(22)} ${state}`));
}

module.exports = { env, serviceSummary, logServiceSummary };
