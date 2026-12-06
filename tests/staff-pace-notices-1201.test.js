'use strict';
// Pace notices (Arthur, 1 Dec 2026: "I want the notifications"): weekday
// banners at 11:00/13:00/15:45/17:30 Kampala with calls so far and how many to go.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const db = require('../config/database');
const notices = require('../services/staffNotices');
const { registerStaffDeskRoutes } = require('../routes/staffDesk');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const RONALD = '11111111-2222-4333-8444-5555555555bb';
const MORNING = "Good morning Ronald, hope you're well! Yesterday you did 58 of 100 calls, so thank you for pushing on. Today let's hit the full 100. Your list and call backs are on your screen. Log every outcome as you go. You've got this! Arthur";
// Tue 1 Dec 2026; Kampala = UTC+3.
const at = (hhmm, day = '2026-12-01') => new Date(`${day}T${hhmm}:00+03:00`);

function withDb(handler, fn) {
  const orig = db.query;
  const calls = [];
  db.query = async (sql, params) => {
    calls.push({ sql, params });
    const out = handler(sql, params) || [];
    return Array.isArray(out) ? { rows: out, rowCount: out.length } : out;
  };
  return Promise.resolve(fn(calls)).finally(() => { db.query = orig; });
}

test('checkpoints: weekdays only, latest passed one, Kampala time', () => {
  assert.equal(notices.dueCheckpoint(at('10:59')), null);
  assert.equal(notices.dueCheckpoint(at('11:00')).target, 30);
  assert.equal(notices.dueCheckpoint(at('12:59')).target, 30);
  assert.equal(notices.dueCheckpoint(at('13:00')).target, 40);
  assert.equal(notices.dueCheckpoint(at('15:44')).target, 40);
  assert.equal(notices.dueCheckpoint(at('15:45')).target, 75);
  assert.equal(notices.dueCheckpoint(at('17:30')).target, 100);
  assert.equal(notices.dueCheckpoint(at('23:30')).key, 'pace:2026-12-01:1050');
  assert.equal(notices.dueCheckpoint(at('13:00', '2026-12-05')), null, 'Saturday');
  assert.equal(notices.dueCheckpoint(at('13:00', '2026-12-06')), null, 'Sunday');
  // 10:30 UTC = 13:30 Kampala.
  assert.equal(notices.dueCheckpoint(new Date('2026-12-01T10:30:00Z')).target, 40);
});

test('wording: warm greeting, calls so far, still needed; well done when on target', () => {
  const cp = (t, label) => ({ target: t, label });
  const behind = notices.paceText('Ronald', 32, cp(40, '1pm'));
  assert.match(behind, /^Hi Ronald, how are you doing\? Hope you're well!/);
  assert.match(behind, /32 calls so far today/);
  assert.match(behind, /just 8 more/);
  assert.match(behind, /68 to reach 100/);
  const ahead = notices.paceText('Ronald', 45, cp(40, '1pm'));
  assert.match(ahead, /Well done!/);
  assert.match(ahead, /45 calls/);
  assert.match(ahead, /Just 55 more to reach 100/);
  assert.match(notices.paceText('Ronald', 88, cp(100, '5:30pm')), /Just 12 more to reach 100/);
  assert.match(notices.paceText('Ronald', 104, cp(100, '5:30pm')), /Well done! You've logged 104 calls today, the full 100/);
  assert.match(notices.paceText('Ronald', 1, cp(30, '11am')), /1 call so far/);
  for (const t of [behind, ahead]) assert.doesNotMatch(t, /\+?256\d|whatsapp|sms/i);
});

test('ensurePaceNotice: counts logged calls today, writes once per checkpoint, supersedes older', async () => {
  notices._paceWritten.clear();
  await withDb((sql) => (/COUNT\(\*\)/.test(sql) ? [{ calls: 32, daily: 100 }] : { rows: [], rowCount: 1 }), async (calls) => {
    const out = await notices.ensurePaceNotice(RONALD, 'ronald', { now: at('13:05'), firstName: 'Ronald' });
    assert.equal(out.calls, 32);
    assert.equal(out.target, 40);
    assert.equal(out.key, 'pace:2026-12-01:780');
    assert.match(calls[0].sql, /status = 'done' AND COALESCE\(outcome, ''\) <> 'no_answer'/);
    assert.deepEqual(calls[0].params, ['ronald', new Date('2026-12-01T00:00:00+03:00'), '2026-12-01']);
    assert.match(calls[1].sql, /ON CONFLICT \(staff_user_id, notice_key\) WHERE notice_key IS NOT NULL DO NOTHING/);
    assert.match(calls[1].sql, /notice_key LIKE 'pace:%'/);
    assert.equal(calls[1].params[2], 'pace:2026-12-01:780');
    assert.equal(calls.length, 2);
    // Same checkpoint again in this process: no queries.
    await notices.ensurePaceNotice(RONALD, 'ronald', { now: at('13:40') });
    assert.equal(calls.length, 2);
  });
  await withDb(() => [], async (calls) => {
    assert.equal(await notices.ensurePaceNotice(RONALD, 'ronald', { now: at('09:00') }), null);
    assert.equal(await notices.ensurePaceNotice(RONALD, '', { now: at('13:05') }), null);
    assert.equal(calls.length, 0);
  });
});

test('unreadFor: callers get pace notices; others and failures just read', async () => {
  notices._paceWritten.clear();
  await withDb(() => [], async (calls) => {
    await notices.unreadFor(RONALD, { personKey: 'ronald', scope: 'lister', now: at('13:05') });
    assert.equal(calls.length, 1);
    assert.match(calls[0].sql, /acknowledged_at IS NULL/);
  });
  await withDb((sql) => { if (/COUNT/.test(sql)) throw new Error('pool busy'); return []; }, async (calls) => {
    const rows = await notices.unreadFor(RONALD, { personKey: 'ronald', scope: 'caller', now: at('13:05') });
    assert.deepEqual(rows, []);
    assert.match(calls[calls.length - 1].sql, /acknowledged_at IS NULL/);
  });
});

test('route passes the signed-in caller\'s own calling name and scope', async () => {
  const r = { routes: {} };
  ['get', 'post', 'put', 'patch', 'delete'].forEach((m) => { r[m] = (p, ...h) => { r.routes[`${m.toUpperCase()} ${p}`] = h[h.length - 1]; }; });
  registerStaffDeskRoutes(r);
  const orig = notices.unreadFor;
  let seen;
  notices.unreadFor = async (id, opts) => { seen = { id, opts }; return []; };
  try {
    await new Promise((resolve) => r.routes['GET /desk/notices']({
      adminAuth: { type: 'moderator' }, userAuth: { id: RONALD, first_name: 'Ronald', profile_data: { person_key: 'ronald', staff_scope: 'caller' } }, query: { person_key: 'amina' }, params: {}, body: {}
    }, { set() {}, status() { return this; }, json: resolve }, resolve));
  } finally { notices.unreadFor = orig; }
  assert.equal(seen.id, RONALD);
  assert.deepEqual(seen.opts, { personKey: 'ronald', scope: 'caller', firstName: 'Ronald' });
});

test('migration 264: key column + unique index, Arthur\'s exact morning text, rollback', () => {
  const sql = read('db/migrations/264_staff_notice_pace_and_morning.sql');
  assert.doesNotMatch(sql, /^\s*(DROP |DELETE FROM|UPDATE )/im);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS notice_key TEXT/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS staff_notices_user_key/);
  assert.match(sql, /lower\(u\.email\) = 'ronald@staff\.makaug\.internal'/);
  assert.ok(sql.includes(MORNING.replace(/'/g, "''")), 'Arthur\'s exact text');
  assert.match(sql, /'Arthur'/);
  const rb = read('scripts/rollback-264-staff-notice-pace-and-morning.sql');
  assert.match(rb, /notice_key LIKE 'pace:%'/);
  assert.match(rb, /DROP COLUMN IF EXISTS notice_key/);
  assert.match(rb, /DELETE FROM schema_migrations WHERE filename = '264_staff_notice_pace_and_morning.sql'/);
});

test('desk re-reads notices every 5 minutes so pace banners appear without a reload', () => {
  assert.match(read('assets/staff-desk.js'), /loadArthurNotices\(\); \}, 300000\)/);
});
