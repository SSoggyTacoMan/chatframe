'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chatframe-test-'));
process.env.CHATFRAME_DATA_DIR = dataDir;
process.env.BLOB_READ_WRITE_TOKEN = '';
process.env.OPENAI_API_KEY = '';
process.env.PUBLIC_BASE_URL = '';
process.env.TRUST_PROXY = '1';

const { handleClientError, handleRequest } = require('../lib/app');
const store = require('../lib/store');

let server;
let base;
let ip = 0;

test.before(async () => {
  server = http.createServer(handleRequest);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});

test.after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const conversation = { source: 'generic', messages: [{ type: 'message', senderRaw: 'Ann', text: 'secret plan <script>x</script>' }] };

/* Each call comes from a new address unless one is given, so limits do not leak between tests. */
function call(pathname, { from, headers, ...options } = {}) {
  return fetch(base + pathname, { ...options, headers: { 'x-real-ip': from || 'ip-' + (ip += 1), ...headers } });
}

async function create(extra = {}) {
  const response = await call('/api/shares', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Holiday', data: conversation, ...extra })
  });
  return { status: response.status, ...(await response.json()) };
}

/* What a browser sends from the no-referrer password page. */
function unlock(id, password, extra = {}) {
  return call('/s/' + id, {
    method: 'POST',
    body: new URLSearchParams({ password }),
    ...extra,
    headers: { origin: 'null', 'sec-fetch-site': 'same-origin', ...extra.headers }
  });
}

const record = (id) => JSON.parse(fs.readFileSync(path.join(dataDir, 'shares', id + '.json'), 'utf8'));

test('a share renders server-side, escaped, scriptless and unquoted in previews', async () => {
  const share = await create();
  assert.equal(share.status, 201);
  assert.match(share.id, /^[A-Za-z0-9_-]{16}$/);
  const response = await call('/s/' + share.id);
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-security-policy'), /script-src 'none'.*sandbox/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.ok(html.includes('secret plan &lt;script&gt;'));
  assert.ok(!html.includes('<script'));
  assert.ok(!/<meta[^>]+secret plan/.test(html), 'link previews must not quote the chat');
});

test('links expire after 30 days by default, or as chosen', async () => {
  const days = (share) => Math.round((Date.parse(share.expiresAt) - Date.parse(share.createdAt)) / 86400000);
  assert.equal(days(await create()), 30);
  assert.equal(days(await create({ expiresIn: '7d' })), 7);
  assert.equal((await create({ expiresIn: 'never' })).expiresAt, '');
  assert.equal((await create({ expiresIn: '__proto__' })).status, 400);
});

test('an expired link is refused and removed', async () => {
  const share = await create({ expiresIn: '1d' });
  const file = path.join(dataDir, 'shares', share.id + '.json');
  fs.writeFileSync(file, JSON.stringify({ ...record(share.id), expiresAt: '2000-01-01T00:00:00.000Z' }));
  assert.equal((await call('/s/' + share.id)).status, 410);
  assert.ok(!fs.existsSync(file));
});

test('the sweep removes only shares whose time has passed', async () => {
  const past = { id: 'sweep_past_01', expiresAt: new Date(Date.now() - 1000).toISOString() };
  const future = { id: 'sweep_next_01', expiresAt: new Date(Date.now() + 100000).toISOString() };
  await store.writeShare(past);
  await store.writeShare(future);
  assert.equal(await store.sweepExpired(), 1);
  assert.equal(await store.readShare(past.id), null);
  assert.ok(await store.readShare(future.id));
});

test('protected shares are encrypted and open from the password page', async () => {
  const share = await create({ password: 'open sesame', hint: 'the usual' });
  const raw = fs.readFileSync(path.join(dataDir, 'shares', share.id + '.json'), 'utf8');
  assert.ok(!raw.includes('secret plan') && !raw.includes('Holiday'));
  const gate = await call('/s/' + share.id);
  const gateHtml = await gate.text();
  assert.equal(gate.status, 200);
  assert.ok(!gateHtml.includes('Holiday') && gateHtml.includes('the usual'));
  assert.equal((await unlock(share.id, 'wrong')).status, 401);
  const opened = await unlock(share.id, 'open sesame');
  assert.equal(opened.status, 200);
  assert.match(await opened.text(), /secret plan/);
  assert.equal((await unlock(share.id, 'open sesame', { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
});

test('records written by the previous version still open', async () => {
  const crypto = require('node:crypto');
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const material = crypto.scryptSync('old pass', salt, 64, { N: 16384, r: 8, p: 1 });
  const cipher = crypto.createCipheriv('aes-256-gcm', material.subarray(32), iv);
  const data = Buffer.concat([cipher.update('<p>old page</p>'), cipher.final()]);
  await store.writeShare({
    id: 'legacy_share1', version: 2,
    password: { salt: salt.toString('base64'), hash: material.subarray(0, 32).toString('base64') },
    cipher: { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') }
  });
  assert.equal(await (await unlock('legacy_share1', 'old pass')).text(), '<p>old page</p>');
});

test('password guessing is limited per visitor and per link', async () => {
  const share = await create({ password: 'pw' });
  const statuses = [];
  for (let i = 0; i < 9; i += 1) statuses.push((await unlock(share.id, 'no', { from: 'guesser' })).status);
  assert.deepEqual(statuses.slice(-2), [401, 429]);

  // Rotating addresses does not get past the per-link limit.
  let last;
  for (let i = 0; i < 25; i += 1) last = (await unlock(share.id, 'no')).status;
  assert.equal(last, 429);
  assert.equal((await unlock(share.id, 'pw')).status, 429);
});

test('only the delete token revokes a link', async () => {
  const share = await create();
  const remove = (token) => call('/api/shares?id=' + share.id, { method: 'DELETE', headers: { 'x-share-token': token } });
  assert.equal((await remove('x'.repeat(24))).status, 403);
  assert.equal((await remove(share.manageToken)).status, 200);
  assert.equal((await call('/s/' + share.id)).status, 404);
  assert.equal((await remove(share.manageToken)).status, 404);
});

test('creation is rate limited per visitor', async () => {
  let status;
  for (let i = 0; i < 11; i += 1) {
    status = (await call('/api/shares', { method: 'POST', from: 'spammer', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status;
  }
  assert.equal(status, 429);
});

test('writes must be same-origin, JSON and bounded', async () => {
  const post = (headers, body) => call('/api/shares', { method: 'POST', headers, body }).then((r) => r.status);
  const json = { 'Content-Type': 'application/json' };
  assert.equal(await post({ ...json, origin: 'https://evil.example' }, '{}'), 403);
  assert.equal(await post({ 'Content-Type': 'text/plain' }, '{}'), 415);
  assert.equal(await post(json, '{'), 400);
  assert.equal(await post(json, 'null'), 400);
  assert.equal(await post(json, JSON.stringify({ x: 'a'.repeat(600000) })), 413);
});

test('only listed files are served', async () => {
  assert.equal((await call('/app.css')).status, 200);
  assert.equal((await call('/icon.svg')).headers.get('access-control-allow-origin'), '*');
  assert.equal((await call('/fonts/figtree-latin.woff2')).headers.get('access-control-allow-origin'), '*');
  assert.equal((await call('/fonts/atkinson-latin.woff2')).status, 404);
  for (const probe of ['/..%2fpackage.json', '/%2e%2e/lib/app.js', '/.env', '/nope']) {
    assert.equal((await call(probe)).status, 404, probe);
  }
});

test('a connection that times out unused is closed without an answer', async () => {
  const strict = http.createServer({ connectionsCheckingInterval: 50 }, handleRequest);
  strict.headersTimeout = 200;
  strict.on('clientError', handleClientError);
  await new Promise((resolve) => strict.listen(0, '127.0.0.1', resolve));
  /* Sends the given bytes, then returns everything received until the server closes. */
  const reply = (bytes) => new Promise((resolve, reject) => {
    let received = '';
    const socket = net.connect(strict.address().port, '127.0.0.1', () => bytes && socket.write(bytes));
    socket.on('data', (chunk) => { received += chunk; });
    socket.on('error', reject);
    socket.on('close', () => resolve(received));
  });
  try {
    const [idle, partial, malformed] = await Promise.all([
      reply(''), reply('GET / HTTP/1.1\r\nHost: x\r\n'), reply('nonsense\r\n\r\n')
    ]);
    /* Browsers open spare connections; a reply here would be read as the answer to their next request. */
    assert.equal(idle, '');
    assert.match(partial, /^HTTP\/1\.1 408 /);
    assert.match(malformed, /^HTTP\/1\.1 400 /);
  } finally {
    strict.close();
  }
});
