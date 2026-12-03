/**
 * AES-256-GCM encryption for credentials at rest (spec.md §13).
 * Stored format: "v1:<iv b64>:<auth tag b64>:<ciphertext b64>". A random 12-byte IV per value.
 */
const crypto = require('crypto');
const { env } = require('../config/env');

const ALGO = 'aes-256-gcm';

function getKey() {
  const hex = env.credentialEncryptionKey;
  if (!/^[0-9a-fA-F]{64}$/.test(hex || '')) {
    const err = new Error('CREDENTIAL_ENCRYPTION_KEY is missing or invalid (expected 64 hex characters)');
    err.code = 'MISSING_CREDENTIAL';
    throw err;
  }
  return Buffer.from(hex, 'hex');
}

function isEncryptionConfigured() {
  try {
    getKey();
    return true;
  } catch {
    return false;
  }
}

function encrypt(plain) {
  if (plain === null || plain === undefined || plain === '') return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, getKey(), iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}

function decrypt(stored) {
  if (!stored) return null;
  const [version, iv, tag, data] = String(stored).split(':');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Stored credential has an unknown format');
  const decipher = crypto.createDecipheriv(ALGO, getKey(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}

module.exports = { encrypt, decrypt, isEncryptionConfigured };
