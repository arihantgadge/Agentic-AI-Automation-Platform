/**
 * Recovery agent: classifies a failure and decides between retry_with_backoff and escalate
 * (spec.md §4.4). Pure: no I/O.
 */

const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 120000;

/** Any of these in the error code or message means retrying cannot help. */
const ESCALATE_MARKERS = [
  'INTEGRATION_NOT_CONNECTED',
  'MISSING_CREDENTIAL',
  'PERMISSION_DENIED',
  'SERVICE_DISABLED',
  'SERVICEDISABLED',
  'accessNotConfigured',
];

function classify(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  const text = `${code} ${message}`;

  // Explicit codes win over message heuristics.
  if (code === 'MISSING_FIELDS' || code === 'PLANNING_FAILED') return 'MISSING_FIELDS';
  if (code === 'AUTH_EXPIRED') return 'AUTH_EXPIRED';
  if (code === 'RATE_LIMIT') return 'RATE_LIMIT';
  if (code === 'TRANSIENT') return 'TRANSIENT';
  if (ESCALATE_MARKERS.some((m) => code.includes(m)) || code === 'API_FAILURE') return 'API_FAILURE';

  if (/\b401\b|invalid[_ ]grant|token (has )?expired|unauthori[sz]ed/i.test(text)) return 'AUTH_EXPIRED';
  if (/\b429\b|rate.?limit|too many requests|quota exceeded/i.test(text)) return 'RATE_LIMIT';
  if (/ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|socket hang up|timed? ?out|fetch failed|network error|\b50[0234]\b|temporarily unavailable/i.test(text)) {
    return 'TRANSIENT';
  }
  return 'API_FAILURE';
}

/**
 * @param error the thrown error; `error.retryAfterMs` (optional) is the shortest wait that can help, and replaces the 1 s base
 * @param attempt how many times the step has already been retried (0 on first failure)
 * @returns {{ classification, decision: 'retry_with_backoff'|'escalate', attempt, nextDelayMs, reason }}
 */
function decide(error, attempt = 0) {
  const classification = classify(error);
  const text = `${error?.code || ''} ${error?.message || ''}`;
  const marker = ESCALATE_MARKERS.find((m) => text.includes(m));

  const escalate = (reason) => ({ classification, decision: 'escalate', attempt, nextDelayMs: null, reason });

  if (marker) return escalate(`${marker}: retrying will not help until this is fixed`);
  if (classification === 'MISSING_FIELDS') return escalate('Required data is missing; fix the node configuration');
  if (classification === 'AUTH_EXPIRED') return escalate('Credentials are expired or invalid; reconnect the integration');
  if (classification === 'API_FAILURE') return escalate('The service rejected the request');

  // RATE_LIMIT and TRANSIENT are worth retrying.
  if (attempt >= MAX_RETRIES) return escalate(`Still failing after ${MAX_RETRIES} retries`);
  const baseMs = Math.max(BASE_DELAY_MS * (classification === 'RATE_LIMIT' ? 2 : 1), Number(error?.retryAfterMs) || 0);
  const nextDelayMs = Math.min(baseMs * 2 ** attempt, MAX_DELAY_MS);
  return {
    classification,
    decision: 'retry_with_backoff',
    attempt: attempt + 1,
    nextDelayMs,
    reason: `${classification === 'RATE_LIMIT' ? 'Rate limited' : 'Temporary failure'}; retry ${attempt + 1} of ${MAX_RETRIES} in ${nextDelayMs / 1000}s`,
  };
}

module.exports = { classify, decide, MAX_RETRIES };
