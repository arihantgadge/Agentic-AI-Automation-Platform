/** A Delay step waits without bothering the database, yet a pause or cancel stops it at once. */
require('./helpers');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const { sleep, wake } = require('../src/utils/interruptibleSleep');

test('a wait ends on time', async () => {
  const started = Date.now();
  assert.equal(await sleep('a', 50, async () => false), 'done');
  assert.ok(Date.now() - started >= 49);
});

test('a pause stops a long wait at once', async () => {
  let paused = false;
  const waiting = sleep('b', 60 * 60 * 1000, async () => paused);
  await wait(20);
  paused = true;
  const started = Date.now();
  wake('b');
  assert.equal(await waiting, 'interrupted');
  assert.ok(Date.now() - started < 200);
});

test('a pause in another process is noticed too', async () => {
  assert.equal(await sleep('c', 60 * 60 * 1000, async () => true), 'interrupted');
});

test('a pause that arrives during a check is not missed', async () => {
  let paused = false;
  let checks = 0;
  const waiting = sleep('d', 60 * 60 * 1000, async () => {
    checks += 1;
    const answer = paused; // read before the pause is saved
    await wait(30);
    return answer;
  });
  wake('d');
  await wait(10);
  paused = true;
  wake('d');
  assert.equal(await waiting, 'interrupted');
  assert.equal(checks, 2);
});

test('a long wait asks the database rarely', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let checks = 0;
  const waiting = sleep('e', 60 * 60 * 1000, async () => { checks += 1; return false; });
  for (let second = 0; second <= 3600; second += 1) {
    t.mock.timers.tick(1000);
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
  }
  assert.equal(await waiting, 'done');
  assert.ok(checks < 750, `${checks} checks`); // it was 7,200
});

test('a database hiccup during a wait does not stop the server', async () => {
  let checks = 0;
  const outcome = await sleep('f', 600, async () => {
    checks += 1;
    if (checks === 1) throw new Error('connection lost');
    return false;
  });
  assert.equal(outcome, 'done');
});

test('waking something that is not waiting does nothing', () => wake('nobody'));
