/** Attacks that must not work. Nothing here leaves this computer. */
require('./helpers');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const dns = require('node:dns');
const http = require('node:http');
const { once } = require('node:events');
const jwt = require('jsonwebtoken');
const { env } = require('../src/config/env');
const { verifyToken, signToken } = require('../src/services/authService');
const integrationService = require('../src/services/integrationService');
const { DiscordIntegration } = require('../src/integrations/discordIntegration');
const { isPrivateAddress } = require('../src/utils/networkGuard');
const { redactUrl } = require('../src/utils/redactUrl');

const USER = { id: '507f1f77bcf86cd799439011', role: 'operator' };

/** A server inside the private network. Every request it receives is an attack that worked, unless a test allows it. */
let inside;
let hits = 0;
before(async () => {
  inside = http.createServer((req, res) => {
    hits += 1;
    if (req.url === '/endless') {
      const timer = setInterval(() => res.write('x'.repeat(64 * 1024)), 1);
      res.on('close', () => clearInterval(timer));
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.end('{"secret":true}');
  }).listen(0, '127.0.0.1');
  await once(inside, 'listening');
});
after(() => {
  inside.closeAllConnections();
  inside.close();
});

test('the token in a "connect Slack" link is not a login', (t) => {
  const [slack, key] = [{ ...env.slack }, env.credentialEncryptionKey];
  Object.assign(env.slack, { clientId: 'id', clientSecret: 'secret', redirectUri: 'http://localhost/callback' });
  env.credentialEncryptionKey = 'a'.repeat(64);
  t.after(() => {
    Object.assign(env.slack, slack);
    env.credentialEncryptionKey = key;
  });

  const { url } = integrationService.startOAuth(USER, 'slack');
  const state = new URL(url).searchParams.get('state');
  assert.equal(jwt.decode(state).sub, USER.id, 'it does name the user');
  assert.throws(() => verifyToken(state), /Not a login token/);
  assert.equal(verifyToken(signToken(USER)).sub, USER.id, 'a real login still works');
});

test('a login token must be signed the way this server signs', () => {
  assert.throws(() => verifyToken(jwt.sign({ sub: USER.id }, null, { algorithm: 'none' })));
  assert.throws(() => verifyToken(jwt.sign({ sub: USER.id }, env.jwtSecret, { algorithm: 'HS384' })));
});

test('private addresses are recognised in every spelling', () => {
  const blocked = [
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '198.18.0.1', '224.0.0.1', '255.255.255.255',
    '::1', '::', 'fc00::1', 'fd12::1', 'fe80::1', 'fe90::1', 'ff02::1', '64:ff9b::7f00:1', '2002:7f00:1::',
    '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '::ffff:ac10:1', 'not an address',
  ];
  const allowed = ['8.8.8.8', '1.1.1.1', '172.15.0.1', '172.32.0.1', '100.128.0.1', '192.167.1.1', '::ffff:8.8.8.8', '2606:4700:4700::1111'];
  assert.deepEqual(blocked.filter((ip) => !isPrivateAddress(ip)), []);
  assert.deepEqual(allowed.filter(isPrivateAddress), []);
});

test('an HTTP step cannot reach the private network', async (t) => {
  const { port } = inside.address();
  // A public-looking name that leads home: the trick behind DNS rebinding.
  t.mock.method(dns, 'lookup', (_host, _options, done) => done(null, [{ address: '127.0.0.1', family: 4 }]));
  hits = 0;

  for (const host of ['127.0.0.1', 'localhost', '[::1]', '[::ffff:127.0.0.1]', '2130706433', '0x7f.1', 'public.example']) {
    await assert.rejects(integrationService.httpRequest({ url: `http://${host}:${port}/` }), { code: 'PERMISSION_DENIED' }, host);
  }
  await assert.rejects(integrationService.httpRequest({ url: 'file:///etc/passwd' }), { code: 'MISSING_FIELDS' });
  assert.equal(hits, 0);
});

test('an HTTP step still works, and stops reading an endless answer', async (t) => {
  process.env.ALLOW_PRIVATE_HTTP_TARGETS = 'true';
  t.after(() => delete process.env.ALLOW_PRIVATE_HTTP_TARGETS);
  const url = `http://127.0.0.1:${inside.address().port}`;

  assert.deepEqual(await integrationService.httpRequest({ url }), { status: 200, data: { secret: true } });
  const { data } = await integrationService.httpRequest({ url: `${url}/endless` });
  assert.equal(data.length, 100000);
});

test('Discord messages only go to the server the user connected', async (t) => {
  const discord = new DiscordIntegration();
  env.discord.botToken = 'bot';
  t.after(() => { env.discord.botToken = ''; });
  const requests = [];
  t.mock.method(discord, 'request', async (url, options = {}) => {
    requests.push(`${options.method || 'GET'} ${url.split('/v10')[1]}`);
    if (options.method === 'POST') return { id: 'm1' };
    return { guild_id: url.endsWith('11111') ? 'mine' : 'someone-elses' };
  });
  const post = (channelId, guildId = 'mine') =>
    discord.execute('postMessage', { channelId, content: 'Hi' }, { accessToken: 'bot', metadata: { guildId } });

  await assert.rejects(post('22222'), { code: 'PERMISSION_DENIED' });
  await assert.rejects(post('11111', null), { code: 'PERMISSION_DENIED' });
  assert.ok(!requests.some((r) => r.startsWith('POST')), 'nothing was posted');

  assert.deepEqual(await post('11111'), { messageId: 'm1' });
  await post('11111');
  assert.equal(requests.filter((r) => r === 'GET /channels/11111').length, 1, 'a channel is only looked up once');
});

test('the server a Discord user claims to have connected is not believed', async (t) => {
  const discord = new DiscordIntegration();
  t.mock.method(discord, 'request', async () => ({ scope: 'bot' }));
  await assert.rejects(discord.handleCallback({ code: 'x', guild_id: 'someone-elses' }), /which server/);
});

test('one-time sign-in codes do not reach the log', () => {
  const line = '::1 - "GET /api/integrations/oauth/slack/callback?code=abc.123&state=eyJ.x-y_z HTTP/1.1" 302 "https://x.test/?state=zzz"';
  const safe = redactUrl(line);
  assert.doesNotMatch(safe, /abc|eyJ|zzz/);
  assert.match(safe, /callback\?code=\[redacted\]&state=\[redacted\] HTTP\/1\.1" 302/);
  assert.equal(redactUrl('GET /api/executions?status=FAILED&page=2'), 'GET /api/executions?status=FAILED&page=2');
});
