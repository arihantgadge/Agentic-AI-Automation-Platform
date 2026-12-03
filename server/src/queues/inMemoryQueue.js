/**
 * In-process job queue with the same surface as the BullMQ backend:
 * add(name, data, { delay, attempts, backoff }), process(handler, { concurrency }),
 * upsertSchedule(id, { pattern, tz }, template), removeSchedule(id), listSchedules().
 * Jobs and schedules are lost on restart; executionService.recoverInterrupted() and
 * scheduleService.syncAll() handle that on boot.
 */
const logger = require('../utils/logger');
const { parseCron, matches } = require('../utils/cron');

class InMemoryQueue {
  constructor(name) {
    this.name = name;
    this.pending = [];
    this.active = 0;
    this.handler = null;
    this.concurrency = 1;
    this.schedules = new Map(); // id -> { parsed, pattern, tz, template, lastFired }
    this.ticker = null;
    this.timers = new Set();
  }

  async add(jobName, data, { delay = 0, attempts = 1, backoff = null } = {}) {
    const job = { name: jobName, data, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, attemptsMade: 0, attempts, backoff };
    this.later(job, delay);
    return job;
  }

  later(job, delay) {
    if (delay > 0) {
      const t = setTimeout(() => {
        this.timers.delete(t);
        this.enqueue(job);
      }, delay);
      this.timers.add(t);
    } else {
      this.enqueue(job);
    }
  }

  enqueue(job) {
    this.pending.push(job);
    setImmediate(() => this.drain());
  }

  process(handler, { concurrency = 2 } = {}) {
    this.handler = handler;
    this.concurrency = concurrency;
    this.drain();
    this.startTicker();
  }

  drain() {
    if (!this.handler) return;
    while (this.active < this.concurrency && this.pending.length) {
      const job = this.pending.shift();
      this.active += 1;
      Promise.resolve()
        .then(() => this.handler(job))
        .catch((err) => {
          job.attemptsMade += 1;
          if (job.attemptsMade < job.attempts) {
            const base = job.backoff?.delay || 1000;
            const delay = job.backoff?.type === 'exponential' ? base * 2 ** (job.attemptsMade - 1) : base;
            logger.warn(`[queue:${this.name}] job ${job.id} failed (attempt ${job.attemptsMade}/${job.attempts}), retrying in ${delay} ms: ${err.message}`);
            this.later(job, delay);
          } else {
            logger.error(`[queue:${this.name}] job ${job.id} failed:`, err.stack || err.message);
          }
        })
        .finally(() => {
          this.active -= 1;
          this.drain();
        });
    }
  }

  // ---------------------------------------------------------------- schedules
  async upsertSchedule(id, { pattern, tz }, template) {
    this.schedules.set(id, { parsed: parseCron(pattern), pattern, tz: tz || 'UTC', template, lastFired: null });
  }

  async removeSchedule(id) {
    return this.schedules.delete(id);
  }

  async listSchedules() {
    return [...this.schedules.entries()].map(([id, s]) => ({ id, pattern: s.pattern, tz: s.tz }));
  }

  /** Checks schedules at the start of every minute. */
  startTicker() {
    if (this.ticker) return;
    const tick = () => {
      const now = new Date();
      const minuteKey = Math.floor(now.getTime() / 60000);
      this.schedules.forEach((s, id) => {
        if (s.lastFired === minuteKey || !matches(s.parsed, now, s.tz)) return;
        s.lastFired = minuteKey;
        this.add(s.template.name || 'scheduled', s.template.data, s.template.opts || {}).catch((err) =>
          logger.error(`[queue:${this.name}] schedule ${id} failed to enqueue: ${err.message}`)
        );
      });
    };
    const msToNextMinute = 60000 - (Date.now() % 60000) + 50;
    this.ticker = setTimeout(() => {
      tick();
      this.ticker = setInterval(tick, 60000);
    }, msToNextMinute);
  }

  async close() {
    clearTimeout(this.ticker);
    clearInterval(this.ticker);
    this.timers.forEach((t) => clearTimeout(t));
    this.pending = [];
    this.schedules.clear();
  }
}

module.exports = { InMemoryQueue };
