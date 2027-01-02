/** When does a schedule run next? */
require('./helpers');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseCron, matches, nextRuns } = require('../src/utils/cron');

const iso = (dates) => dates.map((d) => d.toISOString().slice(0, 16));
const next = (cron, tz, from, count = 1) => iso(nextRuns(cron, tz, count, new Date(from)));

/** The slow, obviously correct way: try every minute. */
function everyMinute(cron, tz, from, days) {
  const parsed = parseCron(cron);
  const out = [];
  for (let m = Math.floor(from / 60000) + 1; m <= from / 60000 + days * 1440; m += 1) {
    if (matches(parsed, new Date(m * 60000), tz)) out.push(new Date(m * 60000));
  }
  return iso(out);
}

test('everyday schedules', () => {
  assert.deepEqual(next('0 9 * * 1-5', 'Asia/Kolkata', '2027-01-01T12:00Z', 2), ['2027-01-04T03:30', '2027-01-05T03:30']);
  assert.deepEqual(next('*/15 * * * *', 'UTC', '2027-01-01T10:07Z', 2), ['2027-01-01T10:15', '2027-01-01T10:30']);
  assert.deepEqual(next('0 0 1 1 *', 'UTC', '2027-01-01T00:00Z'), ['2028-01-01T00:00']);
});

test('rare dates are found, and impossible ones give no date', () => {
  assert.deepEqual(next('0 0 29 2 *', 'UTC', '2027-01-01T00:00Z'), ['2028-02-29T00:00']);
  assert.deepEqual(next('0 0 29 2 *', 'UTC', '2096-03-01T00:00Z'), ['2104-02-29T00:00'], '2100 is not a leap year');
  assert.deepEqual(next('0 0 31 2 *', 'UTC', '2027-01-01T00:00Z'), []);
});

test('no schedule can keep the server busy', () => {
  const started = Date.now();
  ['0 0 31 2 *', '0 0 30 2 *', '59 23 29 2 *', '0 0 31 4,6,9,11 *'].forEach((cron) => nextRuns(cron, 'Asia/Kolkata'));
  assert.ok(Date.now() - started < 1000, `took ${Date.now() - started} ms`); // it was 40 s for each
});

test('skipping ahead finds the same minutes as trying every one, also when the clocks change', () => {
  const crons = ['30 2 * * *', '0 0 * * *', '59 23 * * 6', '*/20 1-3 * * 0', '5 12 28-31 3 *', '0 1 1 11 0', '15 0 * 3,10,11 1'];
  const places = [
    ['America/New_York', '2027-03-11T00:00Z'], ['America/New_York', '2027-11-04T00:00Z'],
    ['Europe/London', '2027-03-25T00:00Z'], ['Australia/Lord_Howe', '2027-04-01T00:00Z'], ['Australia/Lord_Howe', '2027-09-30T00:00Z'],
    ['Asia/Kathmandu', '2027-03-26T05:07Z'], ['America/Sao_Paulo', '2027-10-15T00:00Z'],
  ];
  places.forEach(([tz, start]) => {
    crons.forEach((cron) => {
      const from = new Date(start);
      const expected = everyMinute(cron, tz, from.getTime(), 7);
      const found = iso(nextRuns(cron, tz, expected.length, from));
      assert.deepEqual(found, expected, `${cron} in ${tz} from ${start}`);
    });
  });
});
