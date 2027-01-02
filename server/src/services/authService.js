const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { env } = require('../config/env');
const { AppError } = require('../utils/AppError');

/** Hash of a random value nobody knows. Compared when an email has no account, so both answers take equally long. */
const UNKNOWN_USER_HASH = '$2b$12$37FeKEbk5amimbkcqxyareKgkMWi1Ygv9Pib0hpEoPilZWnmv9CTK';

function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  });
}

/**
 * Checks a login token. Tokens with a `purpose` (the OAuth `state`) are signed with the same secret but
 * travel in URLs, so they must never work as a login.
 */
function verifyToken(token) {
  const payload = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] });
  if (payload.purpose) throw new Error('Not a login token');
  return payload;
}

async function register({ name, email, password }) {
  const existing = await User.exists({ email: email.toLowerCase() });
  if (existing) {
    throw new AppError('CONFLICT', 'An account with this email already exists');
  }

  let user;
  try {
    user = await User.create({ name, email, password, lastLoginAt: new Date() });
  } catch (err) {
    // Race between the exists() check and create()
    if (err.code === 11000) throw new AppError('CONFLICT', 'An account with this email already exists');
    throw err;
  }

  return { user: user.toJSON(), token: signToken(user) };
}

async function login({ email, password }) {
  const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
  const passwordOk = await bcrypt.compare(password, user?.password || UNKNOWN_USER_HASH);
  if (!passwordOk || !user?.isActive) {
    throw new AppError('UNAUTHORIZED', 'Invalid email or password');
  }

  user.lastLoginAt = new Date();
  await user.save();

  return { user: user.toJSON(), token: signToken(user) };
}

async function getUserById(id) {
  const user = await User.findById(id);
  if (!user || !user.isActive) {
    throw new AppError('UNAUTHORIZED', 'User no longer exists');
  }
  return user.toJSON();
}

module.exports = { register, login, getUserById, verifyToken, signToken };
