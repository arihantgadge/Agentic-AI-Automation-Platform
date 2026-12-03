/**
 * Error raised while running a workflow step. `code` drives the recovery agent's
 * classification (e.g. MISSING_FIELDS, INTEGRATION_NOT_CONNECTED, AUTH_EXPIRED, RATE_LIMIT).
 */
class StepError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'StepError';
    this.code = code;
    this.details = details;
  }
}

module.exports = { StepError };
