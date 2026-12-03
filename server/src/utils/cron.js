/**
 * Minimal 5-field cron support (minute hour day-of-month month day-of-week) used to validate
 * schedules and to drive the in-memory scheduler. Supports *, lists, ranges, steps and
 * month/day names. Day-of-week 0 and 7 are Sunday. When both day fields are restricted a
 * time matches if either one does (standard cron semantics).
 */
const FIELDS = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day of month', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12, names: ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'] },
  { name: 'day of week', min: 0, max: 7, names: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] },
];

function toNumber(token, field) {
  const lower = token.toLowerCase();
  if (field.names) {
    const idx = field.names.indexOf(lower);
    if (idx >= 0) return field.min === 1 ? idx + 1 : idx;
  }
  if (!/^\d+$/.test(token)) throw new Error(`"${token}" is not valid in the ${field.name} field`);
  const n = Number(token);
  if (n < field.min || n > field.max) throw new Error(`${n} is out of range for ${field.name} (${field.min}-${field.max})`);
  return n;
}

function parseField(text, field) {
  const values = new Set();
  text.split(',').forEach((part) => {
    if (!part) throw new Error(`Empty value in the ${field.name} field`);
    const [range, stepText] = part.split('/');
    const step = stepText === undefined ? 1 : Number(stepText);
    if (!Number.isInteger(step) || step < 1) throw new Error(`Invalid step "${stepText}" in the ${field.name} field`);
    let from;
    let to;
    if (range === '*') {
      from = field.min;
      to = field.max;
    } else if (range.includes('-')) {
      const [a, b] = range.split('-');
      from = toNumber(a, field);
      to = toNumber(b, field);
      if (from > to) throw new Error(`Range ${range} is backwards in the ${field.name} field`);
    } else {
      from = toNumber(range, field);
      to = stepText === undefined ? from : field.max;
    }
    for (let v = from; v <= to; v += step) values.add(field.name === 'day of week' && v === 7 ? 0 : v);
  });
  return values;
}

/** @returns parsed schedule; throws Error with a readable message when invalid. */
function parseCron(expression) {
  const parts = String(expression || '').trim().split(/\s+/);
  if (parts.length !== 5) throw new Error('A cron expression needs 5 fields: minute hour day month weekday');
  const sets = parts.map((p, i) => parseField(p, FIELDS[i]));
  return {
    minute: sets[0],
    hour: sets[1],
    dom: sets[2],
    month: sets[3],
    dow: sets[4],
    domRestricted: parts[2] !== '*',
    dowRestricted: parts[4] !== '*',
  };
}

function isValidTimezone(tz) {
  if (!tz) return true;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Calendar parts of `date` in timezone `tz` (default UTC). */
function partsIn(date, tz = 'UTC') {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz || 'UTC',
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    weekday: 'short',
  });
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]));
  return {
    minute: Number(p.minute),
    hour: Number(p.hour) % 24,
    dom: Number(p.day),
    month: Number(p.month),
    dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday),
  };
}

function matches(parsed, date, tz) {
  const t = partsIn(date, tz);
  if (!parsed.minute.has(t.minute) || !parsed.hour.has(t.hour) || !parsed.month.has(t.month)) return false;
  const domOk = parsed.dom.has(t.dom);
  const dowOk = parsed.dow.has(t.dow);
  if (parsed.domRestricted && parsed.dowRestricted) return domOk || dowOk;
  return domOk && dowOk;
}

/** Next `count` matching minutes after `from` (searches up to ~1 year). */
function nextRuns(expression, tz, count = 1, from = new Date()) {
  const parsed = parseCron(expression);
  const out = [];
  const d = new Date(Math.floor(from.getTime() / 60000) * 60000 + 60000);
  for (let i = 0; i < 527040 && out.length < count; i += 1) {
    if (matches(parsed, d, tz)) out.push(new Date(d));
    d.setTime(d.getTime() + 60000);
  }
  return out;
}

module.exports = { parseCron, matches, nextRuns, isValidTimezone };
