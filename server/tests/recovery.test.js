/** The recovery agent asks one question about every error: can waiting help? */
require('./helpers');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { decide } = require('../src/agents/recoveryAgent');

/** Lets the same error happen again and again, and returns the waits in seconds until the agent gives up. */
function waitsFor(error) {
  const waits = [];
  let decision = decide(error, 0);
  while (decision.decision === 'retry_with_backoff') {
    waits.push(decision.nextDelayMs / 1000);
    decision = decide(error, decision.attempt);
  }
  return waits;
}

test('a short failure is retried after 1, 2 and 4 seconds, then given up', () => {
  assert.deepEqual(waitsFor({ code: 'TRANSIENT', message: 'The service is busy' }), [1, 2, 4]);
  assert.deepEqual(waitsFor({ message: 'HTTP 503' }), [1, 2, 4]);
  assert.deepEqual(waitsFor({ message: 'read ECONNRESET' }), [1, 2, 4]);
});

test('a rate limit gets waits that are twice as long', () => {
  assert.deepEqual(waitsFor({ code: 'RATE_LIMIT', message: 'Too fast' }), [2, 4, 8]);
  assert.deepEqual(waitsFor({ message: 'HTTP 429 Too Many Requests' }), [2, 4, 8]);
});

test('a service can ask for a longer wait', () => {
  assert.deepEqual(waitsFor({ code: 'TRANSIENT', message: 'Every AI model is busy', retryAfterMs: 30000 }), [30, 60, 120]);
});

test('a problem that waiting cannot fix stops the run at once, with the reason', () => {
  const cases = [
    [{ code: 'AUTH_EXPIRED', message: 'Token expired' }, /reconnect/],
    [{ message: 'HTTP 401 Unauthorized' }, /reconnect/],
    [{ code: 'MISSING_FIELDS', message: 'No channel' }, /fix the node/],
    [{ code: 'INTEGRATION_NOT_CONNECTED', message: 'Slack is not connected' }, /INTEGRATION_NOT_CONNECTED/],
    [{ code: 'PERMISSION_DENIED', message: 'Not in the channel' }, /PERMISSION_DENIED/],
    [{ code: 'API_FAILURE', message: 'Channel not found' }, /rejected/],
  ];

  cases.forEach(([error, reason]) => {
    assert.deepEqual(waitsFor(error), [], `${error.message} must not be retried`);
    assert.match(decide(error).reason, reason);
  });
});

test('a missing permission is not retried, even when the message mentions a rate limit', () => {
  assert.deepEqual(waitsFor({ code: 'RATE_LIMIT', message: 'PERMISSION_DENIED: quota exceeded for this project' }), []);
});
