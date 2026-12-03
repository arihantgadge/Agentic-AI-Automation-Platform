const { validationResult } = require('express-validator');
const { AppError } = require('../utils/AppError');

/** Runs after express-validator chains and turns failures into VALIDATION_ERROR. */
function validate(req, _res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();

  const details = result.array().map((e) => ({ field: e.path, message: e.msg }));
  return next(new AppError('VALIDATION_ERROR', details[0].message, details));
}

module.exports = { validate };
