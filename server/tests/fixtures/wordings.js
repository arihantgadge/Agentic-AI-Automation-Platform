/**
 * Makes new requests by joining phrases at random: "when …" + AI steps + deliveries.
 * Each phrase carries its own expected step, so the right workflow is always known.
 */
const TRIGGERS = [
  ['When a new email arrives', { starts: 'email' }],
  ['When I get a new email', { starts: 'email' }],
  ['Whenever an email from sam@shop.example arrives', { starts: 'email', query: 'from:sam@shop.example' }],
  ['When an email with "order" in the subject comes in', { starts: 'email', query: 'subject:"order"' }],
  ['When a new Slack message is posted in #support', { starts: 'slack' }],
  ['When a message arrives in #help on Slack', { starts: 'slack' }],
  ['When a webhook is received', { starts: 'webhook' }],
  ['Every day at 9am read my Google Sheet', { starts: 'schedule', step: 'read sheet' }],
  ['Every Monday at 8:30 fetch https://example.com/feed.json', { starts: 'schedule', step: 'web' }],
];

const AI_STEPS = [
  ['summarize it', { step: 'summarize' }],
  ['write a short summary', { step: 'summarize' }],
  ['classify it as urgent or normal', { step: 'classify', categories: 'urgent, normal' }],
  ['categorize it into sales, support or spam', { step: 'classify', categories: 'sales, support, spam' }],
  ['extract the name, phone number and city', { step: 'extract', fields: 'name, phoneNumber, city' }],
  ['pull out the order id and total', { step: 'extract', fields: 'orderId, total' }],
  ['draft a reply', { step: 'write' }],
];

const DELIVERIES = [
  ['add a row to my Google Sheet', { step: 'sheet' }],
  ['save it to my spreadsheet', { step: 'sheet' }],
  ['post it to #general on Slack', { step: 'slack', channel: '#general' }],
  ['post to Slack', { step: 'slack' }],
  ['email it to me@example.com', { step: 'email', to: 'me@example.com' }],
  ['send an email to me@example.com', { step: 'email', to: 'me@example.com' }],
  ['send it to me@example.com', { step: 'email', to: 'me@example.com' }],
  ['post it to Discord', { step: 'discord' }],
  ['send it to https://hooks.example.com/in', { step: 'web' }],
];

const JOINERS = [
  (parts) => [parts.slice(0, -1).join(', '), parts.at(-1)].filter(Boolean).join(' and '),
  (parts) => parts.join(', then '),
  (parts) => parts.join(' and '),
  (parts) => parts.join(', '),
];

/** Random numbers that are the same in every run, so a failing request fails again tomorrow. */
function repeatableRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

/** @returns {Array<[string, object]>} `count` pairs of a request and the workflow it should become */
function makeRequests(count, seed = 7) {
  const random = repeatableRandom(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  /** Between `min` and 3 phrases, never two for the same step. */
  const pickSome = (list, min) => {
    const chosen = [];
    const wanted = min + Math.floor(random() * (4 - min));
    while (chosen.length < wanted) {
      const phrase = pick(list);
      if (!chosen.some(([, { step }]) => step === phrase[1].step)) chosen.push(phrase);
    }
    return chosen;
  };

  return Array.from({ length: count }, () => {
    const [when, trigger] = pick(TRIGGERS);
    // Reading a sheet to write to a sheet, or fetching a page to send to a page, is another kind of request.
    const usedUp = { 'read sheet': 'sheet', web: 'web' }[trigger.step];
    const phrases = [...pickSome(AI_STEPS, 0), ...pickSome(DELIVERIES.filter(([, { step }]) => step !== usedUp), 1)];

    const request = `${when}${random() < 0.85 ? ',' : ''} ${pick(JOINERS)(phrases.map(([words]) => words))}`;
    const { step: _step, ...settings } = Object.assign({}, trigger, ...phrases.map(([, expected]) => expected));
    const steps = [trigger.step, ...phrases.map(([, { step }]) => step)].filter(Boolean).join(' > ');
    return [request, { ...settings, steps }];
  });
}

module.exports = { makeRequests };
