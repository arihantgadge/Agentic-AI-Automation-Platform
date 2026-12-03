const { verifyToken } = require('../services/authService');
const { AppError } = require('../utils/AppError');

/** Verifies the Bearer JWT and sets req.user = { id, role }. */
function requireAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return next(new AppError('UNAUTHORIZED', 'Authentication required'));
  }
  try {
    const payload = verifyToken(token);
    req.user = { id: payload.sub, role: payload.role };
    return next();
  } catch {
    return next(new AppError('UNAUTHORIZED', 'Invalid or expired token'));
  }
}

/** Restricts a route to the given roles. Use after requireAuth. */
function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new AppError('FORBIDDEN', 'You do not have permission to do this'));
    }
    return next();
  };
}

module.exports = { requireAuth, requireRole };
