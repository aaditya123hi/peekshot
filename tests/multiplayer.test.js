const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { io } = require('socket.io-client');

let serverProcess;
let baseUrl;

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

function connect() {
  return new Promise((resolve, reject) => {
    const socket = io(baseUrl, { reconnection: false, timeout: 2000 });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

function eventOnce(socket, event, timeout = 7000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), timeout);
    socket.once(event, (value) => { clearTimeout(timer); resolve(value); });
  });
}

async function roomPair() {
  const a = await connect();
  const created = await emitAck(a, 'create-room', { name: 'A' });
  const b = await connect();
  const joined = await emitAck(b, 'join-room', { code: created.code, name: 'B' });
  return { a, b, code: created.code, created, joined };
}

async function startMatch(a, b) {
  const countdownA = eventOnce(a, 'countdown');
  const countdownB = eventOnce(b, 'countdown');
  a.emit('set-ready', { ready: true });
  b.emit('set-ready', { ready: true });
  await Promise.all([countdownA, countdownB]);
  await eventOnce(a, 'match-start');
}

before(async () => {
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  serverProcess = spawn(process.execPath, ['server.js'], {
    cwd: process.cwd(), env: { ...process.env, PORT: String(port) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Server did not start');
});

after(() => {
  if (serverProcess && !serverProcess.killed) serverProcess.kill();
});

test('create room returns a 4-letter A-Z code', async (t) => {
  const a = await connect(); t.after(() => a.disconnect());
  const result = await emitAck(a, 'create-room', {});
  assert.equal(result.ok, true);
  assert.match(result.code, /^[A-Z]{4}$/);
});

test('valid join succeeds and wrong code returns an error', async (t) => {
  const a = await connect(); const b = await connect();
  t.after(() => { a.disconnect(); b.disconnect(); });
  const created = await emitAck(a, 'create-room', {});
  const wrong = await emitAck(b, 'join-room', { code: 'ZZZZ' });
  assert.equal(wrong.ok, false);
  const joined = await emitAck(b, 'join-room', { code: created.code });
  assert.equal(joined.ok, true);
});

test('third player is rejected from a full room', async (t) => {
  const { a, b, code } = await roomPair(); const c = await connect();
  t.after(() => { a.disconnect(); b.disconnect(); c.disconnect(); });
  const result = await emitAck(c, 'join-room', { code });
  assert.equal(result.ok, false);
  assert.match(result.error, /full/i);
});

test('both ready emits countdown to both players', async (t) => {
  const { a, b } = await roomPair(); t.after(() => { a.disconnect(); b.disconnect(); });
  const ca = eventOnce(a, 'countdown'); const cb = eventOnce(b, 'countdown');
  a.emit('set-ready', { ready: true }); b.emit('set-ready', { ready: true });
  assert.deepEqual(await Promise.all([ca, cb]), [{ value: 3 }, { value: 3 }]);
});

test('body and headshot damage affect only the other player', async (t) => {
  const { a, b } = await roomPair(); t.after(() => { a.disconnect(); b.disconnect(); });
  await startMatch(a, b);
  const updates = [];
  b.on('health-update', (update) => updates.push(update));
  a.emit('hit', { type: 'HIT' }); await eventOnce(b, 'health-update');
  await new Promise((resolve) => setTimeout(resolve, 260));
  const head = eventOnce(b, 'health-update'); a.emit('hit', { type: 'HEADSHOT' }); await head;
  assert.equal(updates[0].damage, 25);
  assert.equal(updates[0].players.find((p) => p.id === b.id).hp, 75);
  assert.equal(updates[0].players.find((p) => p.id === a.id).hp, 100);
  assert.equal(updates[1].damage, 50);
  assert.equal(updates[1].players.find((p) => p.id === b.id).hp, 25);
});

test('a player cannot damage themselves', async (t) => {
  const { a, b } = await roomPair(); t.after(() => { a.disconnect(); b.disconnect(); });
  await startMatch(a, b);
  const update = eventOnce(a, 'health-update');
  a.emit('hit', { type: 'HIT' });
  const payload = await update;
  assert.equal(payload.players.find((p) => p.id === a.id).hp, 100);
  assert.equal(payload.players.find((p) => p.id === b.id).hp, 75);
});

test('more than four hits per second are rate limited', async (t) => {
  const { a, b } = await roomPair(); t.after(() => { a.disconnect(); b.disconnect(); });
  await startMatch(a, b);
  let count = 0; b.on('health-update', () => count++);
  for (let i = 0; i < 8; i++) a.emit('hit', { type: 'HIT' });
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.ok(count <= 2, `accepted ${count} rapid hits`);
});

test('pre-match hit is ignored and lethal damage ends once at zero HP', async (t) => {
  const { a, b } = await roomPair(); t.after(() => { a.disconnect(); b.disconnect(); });
  let updates = 0; b.on('health-update', () => updates++);
  a.emit('hit', { type: 'HEADSHOT' });
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(updates, 0);
  await startMatch(a, b);
  let results = 0; a.on('match-result', () => results++);
  for (let i = 0; i < 2; i++) {
    const result = i === 1 ? eventOnce(a, 'match-result') : null;
    a.emit('hit', { type: 'HEADSHOT' });
    if (result) await result;
    else await new Promise((resolve) => setTimeout(resolve, 260));
  }
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(results, 1);
  assert.equal(updates, 2);
});

test('disconnect during a match awards the remaining player a win', async (t) => {
  const { a, b } = await roomPair(); t.after(() => b.disconnect());
  await startMatch(a, b);
  const resultPromise = eventOnce(b, 'match-result');
  a.disconnect();
  const result = await resultPromise;
  assert.equal(result.outcome, 'WIN');
  assert.equal(result.opponentLeft, true);
});

test('rematch waits until both players ask', async (t) => {
  const { a, b } = await roomPair(); t.after(() => { a.disconnect(); b.disconnect(); });
  await startMatch(a, b);
  for (let i = 0; i < 2; i++) {
    const result = i === 1 ? eventOnce(a, 'match-result') : null;
    a.emit('hit', { type: 'HEADSHOT' });
    if (result) await result;
    else await new Promise((resolve) => setTimeout(resolve, 260));
  }
  let countdownCount = 0; a.on('countdown', () => countdownCount++);
  a.emit('rematch-request');
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(countdownCount, 0);
  const countdown = eventOnce(a, 'countdown');
  b.emit('rematch-request');
  assert.deepEqual(await countdown, { value: 3 });
});

test('/health returns 200', async () => {
  const response = await fetch(`${baseUrl}/health`);
  assert.equal(response.status, 200);
});

test('rapid duplicate ready messages do not restart countdown', async (t) => {
  const { a, b } = await roomPair(); t.after(() => { a.disconnect(); b.disconnect(); });
  let count = 0;
  a.on('countdown', () => count++);
  a.emit('set-ready', { ready: true }); b.emit('set-ready', { ready: true });
  a.emit('set-ready', { ready: true }); b.emit('set-ready', { ready: true });
  await new Promise((resolve) => setTimeout(resolve, 350));
  assert.equal(count, 1);
});

test('server result reports shots, accuracy, and headshots', async (t) => {
  const { a, b } = await roomPair(); t.after(() => { a.disconnect(); b.disconnect(); });
  await startMatch(a, b);
  a.emit('shot'); a.emit('hit', { type: 'HEADSHOT' });
  await new Promise((resolve) => setTimeout(resolve, 260));
  const resultPromise = eventOnce(a, 'match-result');
  a.emit('shot'); a.emit('hit', { type: 'HEADSHOT' });
  const result = await resultPromise;
  assert.equal(result.you.shots, 2);
  assert.equal(result.you.accuracy, 100);
  assert.equal(result.you.headshots, 2);
});

test('client source enforces camera, stale-pose, pixel-ratio, colour and latency cleanup requirements', () => {
  const fs = require('node:fs');
  const html = fs.readFileSync(require('node:path').join(process.cwd(), 'index.html'), 'utf8');
  assert.match(html, /performance\.now\(\) - currentPoseUpdatedAt > 300/);
  assert.match(html, /catch \(error\) \{[\s\S]*?currentPose = null/);
  assert.match(html, /gameMode === "match" && !cameraReady/);
  assert.equal((html.match(/setPixelRatio\(Math\.min\(window\.devicePixelRatio \|\| 1, 1\.5\)\)/g) || []).length, 2);
  assert.match(html, /Math\.min\(window\.devicePixelRatio \|\| 1, 1\.5\)/);
  assert.match(html, /emit\("shot"\)/);
  assert.match(html, /emit\("latency-check"/);
  assert.match(html, /clearInterval\(pingTimer\)/);
  const server = fs.readFileSync(require('node:path').join(process.cwd(), 'server.js'), 'utf8');
  assert.match(server, /room\.players\[0\]\.color = "red"/);
});
