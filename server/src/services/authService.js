const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { env } = require('../config/env');
const { AppError } = require('../utils/AppError');

function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  });
}

function verifyToken(token) {
  return jwt.verify(token, env.jwtSecret);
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
  const valid = user && user.isActive && (await user.comparePassword(password));
  if (!valid) {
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
