const { AppError } = require('../utils/AppError');
const logger = require('../utils/logger');
const { env } = require('../config/env');
const { redactUrl } = require('../utils/redactUrl');

function notFound(req, _res, next) {
  next(new AppError('NOT_FOUND', `Route ${req.method} ${req.originalUrl} not found`));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  let error = err;

  if (err.type === 'entity.parse.failed') {
    error = new AppError('VALIDATION_ERROR', 'Malformed JSON body');
  } else if (err.type === 'entity.too.large') {
    error = new AppError('VALIDATION_ERROR', 'Request body too large');
  } else if (err.name === 'CastError') {
    error = new AppError('NOT_FOUND', 'Resource not found');
  } else if (err.name === 'ValidationError' && err.errors) {
    const details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    error = new AppError('VALIDATION_ERROR', details[0]?.message || 'Validation failed', details);
  } else if (!(err instanceof AppError)) {
    logger.error(`${req.method} ${redactUrl(req.originalUrl)}:`, err.stack || err.message);
    error = new AppError('INTERNAL_ERROR', env.isProduction ? 'Something went wrong' : err.message);
  }

  const body = { success: false, error: { code: error.code, message: error.message } };
  if (error.details) body.error.details = error.details;
  res.status(error.status).json(body);
}

module.exports = { notFound, errorHandler };
