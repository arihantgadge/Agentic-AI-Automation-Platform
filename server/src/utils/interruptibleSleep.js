/**
 * Waits that a pause or cancel can cut short. wake() makes a wait look again at once; the slow check
 * in between is only there for a pause that was made in another process.
 */
const logger = require('./logger');

const FIRST_CHECK_MS = 500;
const SLOWEST_CHECK_MS = 5000;

const sleeping = new Map(); // key -> function that looks again

/**
 * @param {string} key
 * @param {number} ms
 * @param {() => Promise<boolean>} shouldStop
 * @returns {Promise<'done'|'interrupted'>}
 */
function sleep(key, ms, shouldStop) {
  return new Promise((resolve) => {
    const endsAt = Date.now() + ms;
    let interval = FIRST_CHECK_MS;
    let timer;
    let checking = false;
    let wokenWhileChecking = false;

    const finish = (outcome) => {
      if (sleeping.get(key) === check) sleeping.delete(key);
      resolve(outcome);
    };
    async function check() {
      if (checking) {
        wokenWhileChecking = true;
        return;
      }
      checking = true;
      clearTimeout(timer);
      let stop = false;
      try {
        stop = await shouldStop();
      } catch (err) {
        logger.warn(`Could not check whether to stop waiting: ${err.message}`); // the next check may work
      }
      checking = false;
      if (stop) return finish('interrupted');
      const left = endsAt - Date.now();
      if (left <= 0) return finish('done');
      interval = Math.min(interval * 2, SLOWEST_CHECK_MS);
      timer = setTimeout(check, wokenWhileChecking ? 0 : Math.min(interval, left));
      wokenWhileChecking = false;
    }

    sleeping.set(key, check);
    timer = setTimeout(check, Math.min(interval, ms));
  });
}

function wake(key) {
  sleeping.get(key)?.();
}

module.exports = { sleep, wake };
