'use strict';

/**
 * A session stuck on its way in is restarted by itself (restart.js), and the
 * service does it end to end against a mock WAHA: once after the wait, not
 * again within the hour, never when the number must be linked again.
 *
 * 14 Dec 2026: WhatsApp refused our login from 07:28 Kampala and the session
 * sat in STARTING; nobody restarted it until 08:13. Run: node test/restart.test.js
 */

const assert = require('assert');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const { createSessionRestarter } = require('../restart');

const MIN = 60 * 1000;

// ------------------------------------------------------------------ unit --

(function stuckFifteenMinutesThenRestartedOnce() {
  const r = createSessionRestarter({ afterMs: 15 * MIN, everyMs: 60 * MIN });
  const t0 = Date.parse('2026-12-14T04:28:45Z');
  assert.strictEqual(r.due('STARTING', t0), false, 'just stuck: wait');
  assert.strictEqual(r.due('STARTING', t0 + 14 * MIN), false, 'still inside the 15 minutes');
  assert.strictEqual(r.due('STARTING', t0 + 15 * MIN), true, 'fifteen minutes stuck: restart');
  r.restarted(t0 + 15 * MIN);
  assert.strictEqual(r.due('STARTING', t0 + 16 * MIN), false, 'not again straight away');
  assert.strictEqual(r.due('STARTING', t0 + 74 * MIN), false, 'not within the hour');
  assert.strictEqual(r.due('STARTING', t0 + 75 * MIN), true, 'an hour later, if still stuck');
  const snap = r.snapshot(t0 + 75 * MIN);
  assert.strictEqual(snap.restarts, 1);
  assert.strictEqual(snap.stuck_status, 'STARTING');
  assert.strictEqual(snap.stuck_since, '2026-12-14T04:28:45.000Z');
  assert.strictEqual(snap.stuck_minutes, 75);
  assert.strictEqual(snap.last_result, 'ok');
  assert.strictEqual(snap.after_minutes, 15);
  assert.strictEqual(snap.every_minutes, 60);
  console.log('✓ fifteen minutes in STARTING: restarted once, then at most hourly');
})();

(function failedCountsAsStuck() {
  const r = createSessionRestarter({ afterMs: 15 * MIN, everyMs: 60 * MIN });
  const t0 = 1_000_000;
  r.due('FAILED', t0);
  assert.strictEqual(r.due('failed', t0 + 15 * MIN), true, 'FAILED, any case, is stuck too');
  console.log('✓ a FAILED session is restarted the same way');
})();

(function neverWhenAPersonMustAct() {
  for (const status of ['SCAN_QR_CODE', 'PASSKEY_REQUIRED', 'PASSKEY_CONFIRMATION_REQUIRED', 'STOPPED', 'NOT_FOUND', 'ERROR:connect ECONNREFUSED', 'WORKING', '', null]) {
    const r = createSessionRestarter({ afterMs: 15 * MIN, everyMs: 60 * MIN });
    assert.strictEqual(r.due(status, 0), false, `${status}: no`);
    assert.strictEqual(r.due(status, 5 * 60 * MIN), false, `${status}: still no, hours later`);
    assert.strictEqual(r.snapshot(5 * 60 * MIN).stuck_since, null, `${status}: not counted as stuck`);
  }
  console.log('✓ never when the number must be linked again, the session was stopped, WAHA is unreachable, or all is well');
})();

(function aRecoveryStartsTheCountAgainButKeepsTheHour() {
  const r = createSessionRestarter({ afterMs: 15 * MIN, everyMs: 60 * MIN });
  r.due('STARTING', 0);
  assert.strictEqual(r.due('STARTING', 15 * MIN), true);
  r.restarted(15 * MIN);
  // WAHA passes through STOPPED while it restarts, then WhatsApp lets us in.
  assert.strictEqual(r.due('STOPPED', 15 * MIN + 5000), false);
  assert.strictEqual(r.due('WORKING', 16 * MIN), false);
  // Stuck again 20 minutes later: the count starts again from there...
  assert.strictEqual(r.due('STARTING', 36 * MIN), false);
  assert.strictEqual(r.due('STARTING', 51 * MIN), false, '...and the hour since the last restart still holds');
  assert.strictEqual(r.due('STARTING', 75 * MIN), true, 'an hour after the last restart, stuck for 39 minutes: restart');
  console.log('✓ a recovery resets the 15 minutes, never the hour between restarts');
})();

(function aRefusedRestartIsRecordedAndWaitsTheHour() {
  const r = createSessionRestarter({ afterMs: 15 * MIN, everyMs: 60 * MIN });
  r.due('STARTING', 0);
  assert.strictEqual(r.due('STARTING', 15 * MIN), true);
  r.restarted(15 * MIN, { ok: false, error: 'WAHA POST /api/sessions/default/restart -> 500: boom' });
  const snap = r.snapshot(16 * MIN);
  assert.strictEqual(snap.last_result, 'failed');
  assert.match(snap.last_error, /restart -> 500/);
  assert.strictEqual(r.due('STARTING', 30 * MIN), false, 'a refused restart still waits the hour');
  console.log('✓ a restart WAHA refused is recorded and not hammered');
})();

// ------------------------------------------------------------ end to end --

const WAHA_KEY = 'test-waha-key';
const BRIDGE_TOKEN = 'test-bridge-token';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

function reply(res, status, obj) {
  const b = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': b.length });
  res.end(b);
}

async function bodyOf(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString();
}

function startBridge({ wahaPort, makaugPort, port, extraEnv = {} }) {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: {
      PATH: process.env.PATH,
      PORT: String(port),
      WAHA_URL: `http://127.0.0.1:${wahaPort}`,
      WAHA_API_KEY: WAHA_KEY,
      WAHA_SESSION: 'default',
      WAHA_HOOK_HMAC_KEY: 'hmac',
      MAKAUG_BASE_URL: `http://127.0.0.1:${makaugPort}`,
      WHATSAPP_WEB_BRIDGE_TOKEN: BRIDGE_TOKEN,
      ADAPTER_PUBLIC_URL: `http://127.0.0.1:${port}`,
      OUTBOX_POLL_MS: '60000',
      HEARTBEAT_MS: '5000',
      AUTO_RESTART_AFTER_MS: '1000',
      AUTO_RESTART_EVERY_MS: '600000',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const lines = [];
  child.stdout.on('data', (d) => lines.push(String(d)));
  child.stderr.on('data', (d) => lines.push(String(d)));
  return { child, lines };
}

(async () => {
  let wahaStatus = 'STARTING';
  const restarts = [];
  const heartbeats = [];

  const waha = http.createServer(async (req, res) => {
    if (req.headers['x-api-key'] !== WAHA_KEY) return reply(res, 401, { ok: false });
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST' && /^\/api\/sessions\/[^/]+\/restart$/.test(url.pathname)) {
      restarts.push({ session: decodeURIComponent(url.pathname.split('/')[3]), at: Date.now() });
      return reply(res, 201, { name: 'default', status: 'STARTING' });
    }
    if (url.pathname.startsWith('/api/sessions/')) return reply(res, 200, { name: 'default', status: wahaStatus });
    if (url.pathname === '/api/server/version') return reply(res, 200, { version: '2026.11.1', engine: 'GOWS', tier: 'CORE' });
    return reply(res, 404, { ok: false });
  });

  const makaug = http.createServer(async (req, res) => {
    if (req.headers['x-whatsapp-web-bridge-token'] !== BRIDGE_TOKEN) return reply(res, 401, { ok: false });
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/whatsapp/web-bridge/heartbeat') {
      heartbeats.push(JSON.parse(await bodyOf(req)));
      return reply(res, 200, { ok: true });
    }
    if (url.pathname.endsWith('/outbox')) return reply(res, 200, { ok: true, messages: [] });
    return reply(res, 200, { ok: true });
  });

  const wahaPort = await listen(waha);
  const makaugPort = await listen(makaug);
  const port = 18000 + (process.pid % 900);
  const { child, lines } = startBridge({ wahaPort, makaugPort, port });
  const stopAll = () => { try { child.kill(); } catch { /* gone */ } waha.close(); makaug.close(); };
  const fail = (msg, err) => {
    console.error('\n✗ ' + msg, err || '');
    console.error(lines.join('').split('\n').slice(-20).join('\n'));
    stopAll();
    process.exit(1);
  };

  try {
    // Heartbeat at start (stuck from now), then every 5 s: the second is past the 1 s wait.
    await sleep(8000);
    assert.strictEqual(restarts.length, 1, `one restart after the wait (got ${restarts.length})`);
    assert.strictEqual(restarts[0].session, 'default', "makaug's session");
    const hb = heartbeats[heartbeats.length - 1];
    assert.ok(hb, 'heartbeat sent');
    assert.strictEqual(hb.metadata.waha_status, 'STARTING');
    assert.strictEqual(hb.metadata.auto_restart.restarts, 1, 'the heartbeat tells makaug about the restart');
    assert.strictEqual(hb.metadata.auto_restart.stuck_status, 'STARTING');
    assert.ok(hb.metadata.auto_restart.last_restart_at, 'with its time');
    const health = await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.json());
    assert.strictEqual(health.auto_restart.restarts, 1, '/health shows it too');
    assert.ok(lines.join('').includes('auto-restart: session default was STARTING'), 'and the log says so');
    console.log('✓ the service restarts a stuck session once and tells makaug');

    // Still stuck five seconds later: within the hour, so no second restart.
    await sleep(5000);
    assert.strictEqual(restarts.length, 1, 'not again within the hour');
    console.log('✓ no second restart within the hour');

    // WhatsApp wants the number linked again: never restarted, however long.
    wahaStatus = 'SCAN_QR_CODE';
    await sleep(5500);
    const hb2 = heartbeats[heartbeats.length - 1];
    assert.strictEqual(hb2.metadata.waha_status, 'SCAN_QR_CODE');
    assert.strictEqual(hb2.metadata.auto_restart.stuck_since, null, 'a QR code is not "stuck"');
    assert.strictEqual(restarts.length, 1, 'no restart for a QR code');
    console.log('✓ a session waiting for its QR code is left for a person');
  } catch (err) {
    fail('restart end-to-end', err);
  }
  stopAll();

  // Turned off, or in the Neondaku child: never restarted.
  for (const extraEnv of [{ AUTO_RESTART_STUCK_SESSION: 'off' }, { BRIDGE_IS_CHILD: '1' }]) {
    wahaStatus = 'STARTING';
    restarts.length = 0;
    heartbeats.length = 0;
    const waha2 = await listen(waha);
    const makaug2 = await listen(makaug);
    const port2 = port + 1;
    const run = startBridge({ wahaPort: waha2, makaugPort: makaug2, port: port2, extraEnv });
    try {
      await sleep(7500);
      assert.strictEqual(restarts.length, 0, `${JSON.stringify(extraEnv)}: no restart`);
      const hb = heartbeats[heartbeats.length - 1];
      if (hb) assert.deepStrictEqual(hb.metadata.auto_restart, { off: true });
    } catch (err) {
      console.error(run.lines.join('').split('\n').slice(-20).join('\n'));
      run.child.kill();
      waha.close();
      makaug.close();
      console.error('\n✗ restart off', err);
      process.exit(1);
    }
    run.child.kill();
    waha.close();
    makaug.close();
    await sleep(300);
  }
  console.log('✓ off when turned off, and never in the Neondaku child');
  console.log('All restart tests passed.');
  process.exit(0);
})();
