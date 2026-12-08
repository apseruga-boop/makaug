'use strict';

/**
 * WhatsApp went down at 02:23 Kampala on 8 Dec 2026 and stayed down 5 h 25 min.
 * WhatsApp had stopped accepting our WAHA (gows-2026.8.2: "Client outdated
 * (405)"), the session sat in STARTING, the bridge said so every half minute,
 * and nobody was told until Arthur wrote "hello" at 07:3x and got nothing back.
 * When WAHA was updated, Render's own 502 page during the swap dropped two
 * messages for good (Arthur's Agent 007 menu and the lead desk report).
 *
 * These replay that night against the watchdog, and check that a send that
 * never reached WAHA is tried again. Addresses and numbers here are made up
 * except the two team addresses the watchdog writes to.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const watchdog = require('../services/whatsappWatchdogService');
const bridge = require('../services/whatsappWebBridgeService');
const db = require('../config/database');

const t = watchdog.__test;
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const at = (iso) => new Date(iso);

function fakeDb({ bridgeRow, waiting = 0 } = {}) {
  const store = { audit: [], bridgeRow, waiting, lockFree: true, now: new Date(), queries: [] };
  let seq = 0;
  const handle = async (text, params = []) => {
    const sql = String(text).replace(/\s+/g, ' ').trim();
    store.queries.push(sql);
    if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)) return { rows: [] };
    if (sql.includes('pg_try_advisory_xact_lock')) return { rows: [{ ok: store.lockFree }] };
    if (sql.includes('FROM whatsapp_web_bridge_clients')) return { rows: store.bridgeRow ? [store.bridgeRow] : [] };
    if (sql.includes('FROM outbound_message_queue')) return { rows: [{ waiting: store.waiting }] };
    if (sql.startsWith('INSERT INTO audit_logs')) {
      const row = { id: `a${++seq}`, actor_id: params[0], action: params[1], details: JSON.parse(params[2]), created_at: new Date(store.now.getTime() + seq) };
      store.audit.push(row);
      return { rows: [{ id: row.id, created_at: row.created_at }] };
    }
    if (sql.startsWith('UPDATE audit_logs SET details')) {
      const row = store.audit.find((r) => r.id === params[0]);
      if (row) row.details = { ...row.details, ...JSON.parse(params[1]) };
      return { rows: [] };
    }
    const byAction = (action) => store.audit.filter((r) => r.action === action);
    const newest = (rows) => [...rows].sort((a, b) => b.created_at - a.created_at);
    if (sql.includes("details->>'kampala_date' = $2")) {
      return { rows: byAction(params[0]).filter((r) => r.details.kampala_date === params[1]).slice(0, 1).map(() => ({ '?column?': 1 })) };
    }
    if (sql.includes("details->>'emailed' = 'true'")) {
      return { rows: newest(byAction(params[0]).filter((r) => r.details.emailed === true)).slice(0, 1) };
    }
    if (sql.includes('WHERE action = ANY')) return { rows: newest(store.audit.filter((r) => params[0].includes(r.action))).slice(0, 20) };
    if (sql.includes('AND created_at > $2 ORDER BY created_at ASC LIMIT 1')) {
      return { rows: byAction(params[0]).filter((r) => r.created_at > new Date(params[1])).sort((a, b) => a.created_at - b.created_at).slice(0, 1) };
    }
    if (sql.includes('AND created_at >= $2 ORDER BY created_at DESC')) {
      return { rows: newest(byAction(params[0]).filter((r) => r.created_at >= new Date(params[1]))) };
    }
    if (sql.includes('WHERE action = $1 ORDER BY created_at DESC LIMIT 1')) return { rows: newest(byAction(params[0])).slice(0, 1) };
    throw new Error(`fake db: unexpected query ${sql.slice(0, 120)}`);
  };
  return {
    store,
    query: handle,
    getClient: async () => ({ query: handle, release() {} })
  };
}

function heartbeat({ status = 'WORKING', seen, version = '2026.8.2' } = {}) {
  return {
    client_id: 'makaug-waha-gows',
    status: status === 'WORKING' ? 'online' : 'starting',
    last_seen_at: seen,
    current_url: 'https://waha.example.onrender.com',
    metadata: { transport: 'waha_gows', waha_status: status, waha_version: version }
  };
}

const RELEASES = [
  ['gows-arm-2026.11.1', '2026-12-02T07:17:10Z'],
  ['gows', '2026-12-02T07:16:44Z'],
  ['gows-2026.11.1', '2026-12-02T07:16:46Z'],
  ['gows-2026.10.1', '2026-10-28T09:21:00Z'],
  ['gows-2026.9.2', '2026-10-02T06:15:34Z'],
  ['gows-2026.9.1', '2026-09-22T03:50:29Z'],
  ['gows-2026.8.2', '2026-09-01T08:48:12Z']
].map(([name, pushed]) => ({ name, tag_last_pushed: pushed, last_updated: pushed }));

const fakeFetch = async () => ({ ok: true, json: async () => ({ results: RELEASES }) });

function mailbox({ fail = false } = {}) {
  const sent = [];
  return {
    sent,
    send: async (message) => {
      sent.push(message);
      return fail ? { sent: false, reason: 'no_working_email_provider' } : { sent: true };
    }
  };
}

async function tickAt(fake, iso, deps) {
  fake.store.now = at(iso);
  return watchdog.tickWatchdog(fake, { ...deps, now: at(iso), fetchImpl: fakeFetch });
}

test('what the heartbeat row says, read the way the night of 8 Dec needs', () => {
  const now = at('2026-12-07T23:40:00Z');
  const fresh = '2026-12-07T23:39:40Z';
  assert.strictEqual(t.assessBridge(heartbeat({ status: 'WORKING', seen: fresh }), { now }).ok, true);
  assert.strictEqual(t.assessBridge(heartbeat({ status: 'STARTING', seen: fresh }), { now }).problem, 'stuck_starting');
  assert.strictEqual(t.assessBridge(heartbeat({ status: 'FAILED', seen: fresh }), { now }).problem, 'failed');
  assert.strictEqual(t.assessBridge(heartbeat({ status: 'SCAN_QR_CODE', seen: fresh }), { now }).problem, 'logged_out');
  assert.strictEqual(t.assessBridge(heartbeat({ status: 'STOPPED', seen: fresh }), { now }).problem, 'stopped');
  assert.strictEqual(t.assessBridge(heartbeat({ status: 'ERROR:WAHA GET /api/sessions/default -> 502', seen: fresh }), { now }).problem, 'waha_unreachable');
  const silent = t.assessBridge(heartbeat({ status: 'WORKING', seen: '2026-12-07T23:20:00Z' }), { now });
  assert.strictEqual(silent.problem, 'bridge_silent', 'twenty minutes without a heartbeat is down, whatever it last said');
  assert.strictEqual(silent.since.toISOString(), '2026-12-07T23:20:00.000Z');
  assert.strictEqual(t.assessBridge(null, { now }), null, 'no bridge row (another country): nothing to watch');
  const older = { ...heartbeat({ seen: fresh }), metadata: {} };
  assert.strictEqual(t.assessBridge(older, { now }).ok, true, 'a bridge too old to report WAHA is believed when it says online');
});

test('the night of 8 Dec: one email at ten minutes, again after two hours, and "back" when it is', async () => {
  watchdog.__test.resetReleaseCache();
  const fake = fakeDb({ waiting: 2 });
  const mail = mailbox();

  fake.store.bridgeRow = heartbeat({ status: 'STARTING', seen: '2026-12-07T23:23:50Z' });
  let result = await tickAt(fake, '2026-12-07T23:24:00Z', mail);
  assert.strictEqual(result.state, 'down');
  assert.strictEqual(result.alert, false, 'a minute of STARTING is a restart, not an outage');
  assert.strictEqual(mail.sent.length, 0);

  fake.store.bridgeRow.last_seen_at = '2026-12-07T23:31:55Z';
  result = await tickAt(fake, '2026-12-07T23:32:00Z', mail);
  assert.strictEqual(mail.sent.length, 0, 'eight minutes: still waiting');

  fake.store.bridgeRow.last_seen_at = '2026-12-07T23:33:55Z';
  result = await tickAt(fake, '2026-12-07T23:34:00Z', mail);
  assert.strictEqual(result.alert, true);
  assert.deepStrictEqual(mail.sent.map((m) => m.to).sort(), ['arthur@makaug.com', 'ronald@makaug.com']);
  const first = mail.sent[0];
  assert.match(first.subject, /^\[makaug\] WhatsApp is down: the bot cannot answer \(since 02:24 Kampala\)$/);
  assert.match(first.text, /since 02:24 Tue 8 Dec, Kampala time \(23:24 Mon 7 Dec in London\): 10 minutes now/);
  assert.match(first.text, /stuck in STARTING/);
  assert.match(first.text, /Client outdated \(405\)/);
  assert.match(first.text, /docker\.io\/devlikeapro\/waha:gows-2026\.11\.1 \(the newest\)/, 'the email names the exact tag to put in');
  assert.match(first.text, /WhatsApp stays linked: no QR code/);
  assert.match(first.text, /we run 2026\.8\.2; the newest is 2026\.11\.1/);
  assert.match(first.text, /Messages waiting to go out: 2/);
  assert.match(first.text, /https:\/\/makaug-waha-bridge\.onrender\.com\/health/);
  assert.doesNotMatch(first.text, /api[_ -]?key|password|token/i, 'no secrets in an email');

  mail.sent.length = 0;
  for (const minute of ['23:36', '23:50', '00:30', '01:20']) {
    const iso = `${minute < '12:00' && minute.startsWith('0') ? '2026-12-08' : '2026-12-07'}T${minute}:00Z`;
    fake.store.bridgeRow.last_seen_at = new Date(at(iso).getTime() - 10_000).toISOString();
    await tickAt(fake, iso, mail);
  }
  assert.strictEqual(mail.sent.length, 0, 'not a word more until two hours have passed');

  fake.store.bridgeRow.last_seen_at = '2026-12-08T01:33:55Z';
  result = await tickAt(fake, '2026-12-08T01:34:00Z', mail);
  assert.strictEqual(result.alertNo, 2);
  assert.match(mail.sent[0].subject, /WhatsApp still down after 2 h 10 min \(since 02:24 Kampala\)/);

  mail.sent.length = 0;
  fake.store.bridgeRow = heartbeat({ status: 'WORKING', seen: '2026-12-08T04:49:20Z', version: '2026.11.1' });
  fake.store.waiting = 3;
  result = await tickAt(fake, '2026-12-08T04:49:30Z', mail);
  assert.strictEqual(result.state, 'back');
  assert.strictEqual(mail.sent.length, 2);
  assert.match(mail.sent[0].subject, /^\[makaug\] WhatsApp is back \(down 5 h 26 min\)$/);
  assert.match(mail.sent[0].text, /answering again since 07:49 Tue 8 Dec, Kampala time/);
  assert.match(mail.sent[0].text, /3 messages queued while it was down are going out now/);

  mail.sent.length = 0;
  await tickAt(fake, '2026-12-08T04:51:30Z', mail);
  assert.strictEqual(mail.sent.length, 0, 'back is said once');
  const actions = fake.store.audit.map((r) => r.action);
  assert.deepStrictEqual(actions, ['whatsapp_watchdog_down', 'whatsapp_watchdog_alert', 'whatsapp_watchdog_alert', 'whatsapp_watchdog_up']);
  assert.strictEqual(fake.store.audit[1].details.sent, true, 'each alert row records that it went');
});

test('a restart of WAHA that is over in five minutes emails nobody', async () => {
  const fake = fakeDb();
  const mail = mailbox();
  fake.store.bridgeRow = heartbeat({ status: 'STARTING', seen: '2026-12-08T10:00:50Z' });
  await tickAt(fake, '2026-12-08T10:01:00Z', mail);
  fake.store.bridgeRow.last_seen_at = '2026-12-08T10:02:50Z';
  await tickAt(fake, '2026-12-08T10:03:00Z', mail);
  fake.store.bridgeRow = heartbeat({ status: 'WORKING', seen: '2026-12-08T10:04:50Z' });
  const result = await tickAt(fake, '2026-12-08T10:05:00Z', mail);
  assert.strictEqual(result.state, 'back');
  assert.strictEqual(mail.sent.length, 0);
});

test('a bridge gone silent for twenty minutes is reported on the first look, from its last heartbeat', async () => {
  const fake = fakeDb();
  const mail = mailbox();
  fake.store.bridgeRow = heartbeat({ status: 'WORKING', seen: '2026-12-08T10:00:00Z' });
  const result = await tickAt(fake, '2026-12-08T10:20:00Z', mail);
  assert.strictEqual(result.alert, true);
  assert.match(mail.sent[0].text, /makaug-waha-bridge\) has not checked in for 20 minutes/);
  assert.match(mail.sent[0].text, /Restart service/);
});

test('a new cause gets its own email (ten minutes on), and a logged-out number is for Arthur to link', async () => {
  const fake = fakeDb();
  const mail = mailbox();
  fake.store.bridgeRow = heartbeat({ status: 'STARTING', seen: '2026-12-08T10:00:00Z' });
  await tickAt(fake, '2026-12-08T10:00:10Z', mail);
  fake.store.bridgeRow.last_seen_at = '2026-12-08T10:11:00Z';
  await tickAt(fake, '2026-12-08T10:11:10Z', mail);
  assert.strictEqual(mail.sent.length, 2);
  fake.store.bridgeRow = heartbeat({ status: 'SCAN_QR_CODE', seen: '2026-12-08T10:15:00Z' });
  await tickAt(fake, '2026-12-08T10:15:10Z', mail);
  assert.strictEqual(mail.sent.length, 2, 'five minutes after the last email: not yet');
  fake.store.bridgeRow.last_seen_at = '2026-12-08T10:21:20Z';
  await tickAt(fake, '2026-12-08T10:21:30Z', mail);
  assert.strictEqual(mail.sent.length, 4);
  assert.match(mail.sent[2].subject, /still down/);
  assert.match(mail.sent[2].text, /logged our number out/);
  assert.match(mail.sent[2].text, /by Arthur, with the phone that holds the makaug WhatsApp number/);
  assert.match(mail.sent[2].text, /https:\/\/waha\.example\.onrender\.com\/dashboard/);
});

test('an email that did not go is tried again after ten minutes, not two hours', async () => {
  const fake = fakeDb();
  const broken = mailbox({ fail: true });
  fake.store.bridgeRow = heartbeat({ status: 'FAILED', seen: '2026-12-08T10:00:00Z' });
  await tickAt(fake, '2026-12-08T10:00:10Z', broken);
  fake.store.bridgeRow.last_seen_at = '2026-12-08T10:10:30Z';
  await tickAt(fake, '2026-12-08T10:10:40Z', broken);
  assert.strictEqual(broken.sent.length, 2);
  assert.strictEqual(fake.store.audit.find((r) => r.action === 'whatsapp_watchdog_alert').details.sent, false);
  const working = mailbox();
  fake.store.bridgeRow.last_seen_at = '2026-12-08T10:20:50Z';
  await tickAt(fake, '2026-12-08T10:21:00Z', working);
  assert.strictEqual(working.sent.length, 2);
  assert.match(working.sent[0].text, /FAILED/);
});

test('two instances during a deploy: the one without the lock does nothing', async () => {
  const fake = fakeDb();
  const mail = mailbox();
  fake.store.bridgeRow = heartbeat({ status: 'STARTING', seen: '2026-12-08T10:00:00Z' });
  fake.store.lockFree = false;
  const result = await tickAt(fake, '2026-12-08T10:00:10Z', mail);
  assert.deepStrictEqual(result, { skipped: 'locked' });
  assert.strictEqual(fake.store.audit.length, 0);
  assert.strictEqual(mail.sent.length, 0);
});

test('the daily WAHA version check asks for the update before WhatsApp refuses ours', async () => {
  const run = async (fake, iso, mail) => {
    watchdog.__test.resetReleaseCache();
    fake.store.now = at(iso);
    return watchdog.tickVersionCheck(fake, { now: at(iso), fetchImpl: fakeFetch, send: mail.send });
  };
  const fake = fakeDb();
  const mail = mailbox();
  fake.store.bridgeRow = heartbeat({ status: 'WORKING', seen: '2026-12-09T06:30:00Z', version: '2026.8.2' });
  assert.deepStrictEqual(await run(fake, '2026-12-09T05:30:00Z', mail), { skipped: 'too_early' }, '08:30 Kampala: not yet');

  const outcome = await run(fake, '2026-12-09T06:30:00Z', mail);
  assert.strictEqual(outcome.emailed, true);
  assert.strictEqual(outcome.behind_by, 4);
  assert.match(mail.sent[0].subject, /^\[makaug\] Time to update WhatsApp's WAHA: 2026\.8\.2 to 2026\.11\.1$/);
  assert.match(mail.sent[0].text, /released 98 days ago/);
  assert.match(mail.sent[0].text, /we are 4 releases behind/);
  assert.match(mail.sent[0].text, /docker\.io\/devlikeapro\/waha:gows-2026\.11\.1/);

  mail.sent.length = 0;
  assert.deepStrictEqual(await run(fake, '2026-12-09T08:00:00Z', mail), { skipped: 'done_today' });
  const nextDay = await run(fake, '2026-12-10T06:30:00Z', mail);
  assert.strictEqual(nextDay.reason, 'reminded_recently');
  assert.strictEqual(mail.sent.length, 0);

  const current = fakeDb();
  current.store.bridgeRow = heartbeat({ status: 'WORKING', seen: '2026-12-09T06:30:00Z', version: '2026.11.1' });
  assert.strictEqual((await run(current, '2026-12-09T06:30:00Z', mail)).reason, 'up_to_date');

  const fresh = fakeDb();
  fresh.store.bridgeRow = heartbeat({ status: 'WORKING', seen: '2026-12-09T06:30:00Z', version: '2026.10.1' });
  assert.strictEqual((await run(fresh, '2026-12-09T06:30:00Z', mail)).reason, 'newest_still_soaking',
    'a release a week old gets its second week before we ask');

  const unknown = fakeDb();
  unknown.store.bridgeRow = { ...heartbeat({ seen: '2026-12-09T06:30:00Z' }), metadata: { waha_status: 'WORKING' } };
  assert.strictEqual((await run(unknown, '2026-12-09T06:30:00Z', mail)).reason, 'bridge_does_not_report_version');
  assert.strictEqual(mail.sent.length, 0);
});

test('WAHA releases are read from Docker Hub tags, newest first, arm builds left out', async () => {
  const releases = await t.fetchWahaReleases({ fetchImpl: fakeFetch });
  assert.deepStrictEqual(releases.map((r) => r.tag), ['gows-2026.11.1', 'gows-2026.10.1', 'gows-2026.9.2', 'gows-2026.9.1', 'gows-2026.8.2']);
  assert.ok(t.compareVersions('2026.11.1', '2026.9.2') > 0, '11 is after 9, not before it');
  assert.strictEqual(t.compareVersions('2026.8.2', '2026.8.2'), 0);
});

test('a send Render answered with its own 502 page is tried again, not dropped as "may have been delivered"', async () => {
  const gateway = 'WAHA POST /api/sendText -> 502: <!DOCTYPE html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8">';
  assert.strictEqual(bridge.gatewayPageNotSent(gateway), true);
  assert.strictEqual(bridge.gatewayPageNotSent('WAHA POST /api/sendText -> 503: <html><body>Service Unavailable'), true);
  assert.strictEqual(bridge.gatewayPageNotSent('WAHA POST /api/sendText -> 500: {"statusCode":500,"message":"Internal"}'), false,
    'WAHA\'s own 500 may have reached WhatsApp: still not retried');
  assert.strictEqual(bridge.gatewayPageNotSent('WAHA POST /api/sendText -> 504: <html>Gateway Timeout'), false,
    'a timeout behind the proxy may have been sent');
  assert.deepStrictEqual(bridge.classifyBridgeSendError(gateway), { permanent: false, reason: 'waha_unreachable', retryDelaySeconds: 180 });

  const original = db.query;
  let params = null;
  db.query = async (_sql, p) => { params = p; return { rows: [{ id: 'q1', status: 'retry' }] }; };
  try {
    await bridge.markWhatsappWebBridgeMessageFailed('q1', gateway, {}, { suppressRetry: false });
  } finally {
    db.query = original;
  }
  assert.strictEqual(params[2], '180', 'tried again in three minutes, after the bridge\'s two-minute duplicate guard');
  assert.strictEqual(params[4], false, 'not given up on');
  assert.strictEqual(params[5], true, 'not counted against the message: it never had a chance to go');

  const route = read('routes/whatsapp.js');
  assert.match(route, /const neverReachedWaha = whatsappWebBridgeService\.gatewayPageNotSent\(req\.body\.error\);/);
  assert.match(route, /const suppressRetry = permanent \|\| \(ambiguousBrowserSend && flag\(req\.body\.do_not_retry\) && !neverReachedWaha\);/);
});

test('the watchdog starts with the other WhatsApp jobs, on its own boot delay, and King can see it', () => {
  const { BOOT_DELAY_MS } = require('../utils/schedulerStagger');
  assert.strictEqual(BOOT_DELAY_MS.whatsapp_watchdog, 440_000);
  const server = read('server.js');
  const start = server.indexOf("require('./services/whatsappWatchdogService').startWhatsappWatchdog(db)");
  const block = server.lastIndexOf('if (!IS_SOUTH_AFRICA) {', start);
  assert.ok(start > 0 && block > 0 && start - block < 2500, 'started inside the Uganda-only scheduler block');
  const service = read('services/whatsappWatchdogService.js');
  assert.match(service, /startStaggeredInterval\('whatsapp_watchdog'/);
  const admin = read('routes/admin.js');
  assert.match(admin, /router\.get\('\/whatsapp\/watchdog'/);
  assert.match(admin, /router\.post\('\/whatsapp\/watchdog\/test-email'/);
  assert.deepStrictEqual(t.recipients(), ['arthur@makaug.com', 'ronald@makaug.com']);
});

test('the test email says nothing is wrong and goes to both', async () => {
  const mail = mailbox();
  const delivery = await watchdog.sendTestEmail({ send: mail.send });
  assert.strictEqual(delivery.anySent, true);
  assert.strictEqual(mail.sent.length, 2);
  assert.match(mail.sent[0].subject, /test: nothing is wrong/);
});
