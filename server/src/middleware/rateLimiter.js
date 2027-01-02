const rateLimit = require('express-rate-limit');

function limitHandler(_req, res) {
  res.status(429).json({
    success: false,
    error: { code: 'RATE_LIMITED', message: 'Too many requests, please try again later' },
  });
}

/** Login: 5 failed attempts per 15 minutes per IP (successful logins don't count). */
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: limitHandler,
});

/** Register: 10 accounts per hour per IP. */
const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: limitHandler,
});

/** AI generation: 20 per minute per IP (each call may hit a paid model). */
const generateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: limitHandler,
});

/** Starting runs: 30 per minute per user (each run can call paid models and send messages). Use after requireAuth. */
const runLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  keyGenerator: (req) => req.user.id,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: limitHandler,
});

/** Softer global API limit. */
const globalLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: limitHandler,
});

module.exports = { loginLimiter, registerLimiter, generateLimiter, runLimiter, globalLimiter };
