'use strict';

/**
 * 14 Dec 2026, 07:28 Kampala: WhatsApp started refusing our login ("Got
 * 500/biz vname fetch error connect failure" every 90 seconds in the
 * makaug-waha log) while people everywhere reported WhatsApp problems. We ran
 * the newest WAHA (2026.11.1). The watchdog emailed at 07:40, as it should,
 * but said "most likely WhatsApp has stopped accepting our WAHA version" and
 * told the team to update: wrong this time, and nothing told them to answer
 * from the phone meanwhile.
 *
 * Now the email weighs the version first: behind the newest, the update steps
 * of 8 Dec; the newest, WhatsApp's own servers and how to tell from the log;
 * unknown, both. It says the bridge restarts the session by itself, and that
 * the team can answer by hand. Addresses and numbers here are made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const watchdog = require('../services/whatsappWatchdogService');

const t = watchdog.__test;
const at = (iso) => new Date(iso);
const LATEST = { tag: 'gows-2026.11.1', version: '2026.11.1', pushedAt: '2026-12-02T07:16:46Z' };

function row({ status = 'STARTING', seen, version = '2026.11.1', autoRestart } = {}) {
  return {
    client_id: 'makaug-waha-gows',
    status: status === 'WORKING' ? 'online' : 'starting',
    last_seen_at: seen,
    current_url: 'https://waha.example.onrender.com',
    metadata: {
      transport: 'waha_gows',
      waha_status: status,
      ...(version ? { waha_version: version } : {}),
      ...(autoRestart !== undefined ? { auto_restart: autoRestart } : {})
    }
  };
}

const RESTARTED_ONCE = {
  after_minutes: 15,
  every_minutes: 60,
  stuck_status: 'STARTING',
  stuck_since: '2026-12-14T04:28:45.000Z',
  stuck_minutes: 16,
  restarts: 1,
  last_restart_at: '2026-12-14T05:13:00.000Z',
  last_result: 'ok',
  last_error: null
};

test('14 Dec: the newest WAHA, so the email names WhatsApp\'s servers, not our version', () => {
  const now = at('2026-12-14T05:20:00Z');
  const health = t.assessBridge(row({ seen: '2026-12-14T05:19:57Z', autoRestart: RESTARTED_ONCE }), { now });
  assert.strictEqual(health.problem, 'stuck_starting');
  assert.strictEqual(t.versionVerdict(health, LATEST), 'current');
  const mail = t.buildDownEmail({ health, since: at('2026-12-14T04:30:00Z'), now, latest: LATEST });
  assert.match(mail.subject, /^\[makaug\] WhatsApp is down: the bot cannot answer \(since 07:30 Kampala\)$/);
  assert.match(mail.text, /Our WAHA is the newest \(2026\.11\.1\), so the version is not the cause\./);
  assert.match(mail.text, /WhatsApp's own servers are refusing our login/);
  assert.match(mail.text, /"Got 500\/biz vname fetch error connect failure"/);
  assert.doesNotMatch(mail.text, /stopped accepting our WAHA version/, 'not the 8 Dec cause');
  assert.doesNotMatch(mail.text, /Image URL\. Change it to/, 'no update to make');
  assert.match(mail.text, /1\. Meanwhile, answer anyone urgent by hand from the makaug phone, if WhatsApp works there\./);
  assert.match(mail.text, /2\. The bridge restarts the session by itself after 15 minutes stuck, then at most once an hour \(1 so far, the last at 08:13 Kampala\)\. A restart keeps the link: no QR code\./);
  assert.match(mail.text, /3\. Open https:\/\/dashboard\.render\.com, makaug-waha, Logs\. "500" or "503" with "connect failure" or "stream error" is WhatsApp's own side/);
  assert.match(mail.text, /"logged out": the number has to be linked again/);
  assert.match(mail.text, /still stuck after 2 hours: makaug-waha, Manual Deploy, Restart service\./);
  assert.match(mail.text, /7\. Within a few minutes of the fix this address sends "WhatsApp is back"/, 'the steps are numbered through');
  assert.match(mail.text, /we run 2026\.11\.1; the newest is 2026\.11\.1/);
  assert.doesNotMatch(mail.text, /api[_ -]?key|password|token/i, 'no secrets in an email');
});

test('8 Dec still gets the update: behind the newest, the version is the likely cause', () => {
  const now = at('2026-12-07T23:34:00Z');
  const health = t.assessBridge(row({ seen: '2026-12-07T23:33:55Z', version: '2026.8.2' }), { now });
  assert.strictEqual(t.versionVerdict(health, LATEST), 'behind');
  const mail = t.buildDownEmail({ health, since: at('2026-12-07T23:24:00Z'), now, latest: LATEST });
  assert.match(mail.text, /Most likely WhatsApp has stopped accepting our WAHA version: we run 2026\.8\.2 and the newest is 2026\.11\.1\./);
  assert.match(mail.text, /Client outdated \(405\)/);
  assert.match(mail.text, /docker\.io\/devlikeapro\/waha:gows-2026\.11\.1 \(the newest\)/);
  assert.match(mail.text, /1\. Meanwhile, answer anyone urgent by hand from the makaug phone/);
  assert.doesNotMatch(mail.text, /restarts the session by itself/, 'a bridge that does not say so is not said to');
  assert.doesNotMatch(mail.text, /WhatsApp's own servers are refusing/);
});

test('a version we cannot read: both causes, and the log says which', () => {
  const now = at('2026-12-14T05:20:00Z');
  const health = t.assessBridge(row({ seen: '2026-12-14T05:19:57Z', version: null }), { now });
  assert.strictEqual(t.versionVerdict(health, LATEST), 'unknown');
  assert.strictEqual(t.versionVerdict(t.assessBridge(row({ seen: '2026-12-14T05:19:57Z' }), { now }), null), 'unknown', 'no release list: unknown');
  const cause = t.cantConnectCause(health, LATEST);
  assert.match(cause, /^Either WhatsApp has stopped accepting our WAHA version/);
  assert.match(cause, /or WhatsApp's own servers are refusing our login/);
  assert.match(cause, /The log says which\.$/);
  const steps = t.cantConnectSteps(health, LATEST);
  assert.ok(steps.some((s) => /docker\.io\/devlikeapro\/waha:gows-2026\.11\.1/.test(s)), 'the update stays on hand');
  assert.ok(steps.some((s) => /"500" or "503"/.test(s)));
});

test('a FAILED session is weighed the same way', () => {
  const now = at('2026-12-14T05:20:00Z');
  const health = t.assessBridge(row({ status: 'FAILED', seen: '2026-12-14T05:19:57Z' }), { now });
  assert.strictEqual(health.problem, 'failed');
  const mail = t.buildDownEmail({ health, since: at('2026-12-14T04:30:00Z'), now, latest: LATEST });
  assert.match(mail.text, /has FAILED/);
  assert.match(mail.text, /so the version is not the cause/);
});

test('what the bridge says about its restarts is read carefully', () => {
  assert.strictEqual(t.autoRestartFrom(undefined), null, 'an older bridge says nothing');
  assert.strictEqual(t.autoRestartFrom({ off: true }), null, 'turned off');
  assert.strictEqual(t.autoRestartFrom('yes'), null);
  const none = t.autoRestartFrom({ restarts: 0 });
  assert.deepStrictEqual(none, { afterMinutes: 15, everyMinutes: 60, restarts: 0, lastRestartAt: null, lastResult: null });
  const refused = t.autoRestartFrom({ ...RESTARTED_ONCE, last_result: 'failed', last_restart_at: 'not a date' });
  assert.strictEqual(refused.lastResult, 'failed');
  assert.strictEqual(refused.lastRestartAt, null);
  const now = at('2026-12-14T05:20:00Z');
  const fresh = t.assessBridge(row({ seen: '2026-12-14T05:19:57Z', autoRestart: { ...RESTARTED_ONCE, restarts: 0, last_restart_at: null, last_result: null } }), { now });
  assert.match(t.cantConnectSteps(fresh, LATEST)[1], /\(none yet\)/);
  const failed = t.assessBridge(row({ seen: '2026-12-14T05:19:57Z', autoRestart: { ...RESTARTED_ONCE, restarts: 2, last_result: 'failed' } }), { now });
  assert.match(t.cantConnectSteps(failed, LATEST)[1], /\(2 so far, the last at 08:13 Kampala, which WAHA refused\)/);
});
