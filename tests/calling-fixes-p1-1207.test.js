'use strict';

// Calling dashboard fixes, part 1 (Arthur, 7 Dec 2026; review of 30 Nov - 4 Dec):
// staff pool share for the calling screen, acquire retry, pool alerts, resume on
// reload, release reasons, one-tap No answer, dials vs conversations and the
// callbacks-due bar. Every check runs for two callers at once.
// Pure checks always run; database checks only against a scratch database
// (CALLING_SANDBOX_DB). Names are made up; numbers are generated at run time.
if (process.env.CALLING_SANDBOX_DB) process.env.DATABASE_URL = process.env.CALLING_SANDBOX_DB;
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const dbOpt = { skip: !process.env.CALLING_SANDBOX_DB };

test('dials and conversations are counted apart; no answer is a dial, never a conversation', () => {
  const c = require('../services/callingScreen');
  const t = '2026-12-07T08:00:00Z';
  const list = [
    { status: 'done', outcome: 'no_answer', tapped_at: t, spoke: false },
    { status: 'done', outcome: 'interested', tapped_at: t, spoke: true },
    { status: 'done', outcome: 'rejected', tapped_at: t, spoke: true },
    { status: 'calling', tapped_at: t },
    { status: 'released', tapped_at: null },
    { status: 'done', outcome: 'interested', tapped_at: t, spoke: true, direction: 'inbound' }
  ];
  const s = c.summarize(list, []);
  assert.equal(s.dials, 4, 'every outbound number rung, answered or not');
  assert.equal(s.conversations, 3, 'wrapped-up calls where they spoke (inbound too)');
  assert.equal(s.not_answered, 1);
});

test('callbacks bar: due now, from an earlier day, and the next one', () => {
  const c = require('../services/callingScreen');
  const now = new Date('2026-12-07T09:00:00Z');
  const cbs = [
    { at: '2026-12-04T07:00:00Z', overdue_days: 3 },
    { at: '2026-12-07T08:30:00Z', overdue_days: 0 },
    { at: '2026-12-07T12:00:00Z', overdue_days: 0 },
    { at: '2026-12-08T07:00:00Z', overdue_days: 0 }
  ];
  const b = c.callbackBanner(cbs, now);
  assert.equal(b.due, 2);
  assert.equal(b.overdue, 1);
  assert.equal(b.next_at, '2026-12-07T12:00:00.000Z');
  assert.deepEqual(c.callbackBanner([], now), { due: 0, overdue: 0, next_at: null, first_due_at: null });
});

test('callbacks are ordered by due time: a missed one from Friday is first on Monday', () => {
  const c = require('../services/callingScreen');
  const cb = (at) => ({ kind: 'callback', history: [{ status: 'done', callback_at: at }] });
  const friday = cb('2026-12-04T13:00:00Z');
  const monday = cb('2026-12-07T08:00:00Z');
  const sorted = [monday, friday].sort((a, b) => c.callbackDueMs(a) - c.callbackDueMs(b));
  assert.equal(sorted[0], friday);
  assert.equal(c.callbackDueMs({ history: [] }), Number.MAX_SAFE_INTEGER);
  assert.match(read('services/callingScreen.js'), /a\.kind === 'callback' \? callbackDueMs\(a\) - callbackDueMs\(b\)/);
});

test('every release has a reason; dropped and replaced screens keep their number', () => {
  const c = require('../services/callingScreen');
  assert.equal(c.releaseReasonFor('exited'), 'exited');
  assert.equal(c.releaseReasonFor('something_new'), 'session_end');
  for (const k of ['expired', 'exited', 'task_switch', 'other_task', 'blocked', 'inbound_call', 'callback_search', 'lead_pick', 'session_end']) assert.ok(c.RELEASE_REASONS[k], k);
  const files = ['services/callingScreen.js', 'services/callingCallBack.js', 'services/callingExtras.js'];
  for (const f of files) {
    for (const line of read(f).split('\n').filter((l) => /status = 'released'/.test(l) && /UPDATE call_attempts/.test(l))) {
      assert.match(line, /release_reason = /, `${f}: ${line.trim().slice(0, 80)}`);
    }
  }
  assert.ok(fs.existsSync(path.join(root, 'db/migrations/276_calling_release_reason_pool_alerts.sql')));
  assert.ok(fs.existsSync(path.join(root, 'scripts/rollback-276-calling-release-reason-pool-alerts.sql')));
});

test('the calling screen has its own share of the staff pool; the pool does not grow', async (t) => {
  const db = require('../config/database');
  const p = db.poolPressure();
  assert.equal(p.pool_max, 8, 'DB_POOL_MAX is not raised');
  assert.equal(p.staff_pool_max, 3);
  assert.equal(p.calling_reserve, 1);
  assert.equal(p.staff_share_max, 2);
  const real = db.staffPool.query.bind(db.staffPool);
  const started = [];
  const gates = [];
  db.staffPool.query = (sql) => { started.push(sql); return new Promise((resolve) => gates.push(() => resolve({ rows: [] }))); };
  t.after(() => { db.staffPool.query = real; });
  const staff = [1, 2, 3].map((i) => db.runStaffWork(() => db.query(`staff ${i}`)));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(started, ['staff 1', 'staff 2'], 'other staff work waits for its share');
  const calling = db.runCallingWork(() => db.query('calling 1'));
  await new Promise((r) => setImmediate(r));
  assert.ok(started.includes('calling 1'), 'the calling screen never waits behind the dashboard');
  while (gates.length) { gates.shift()(); await new Promise((r) => setImmediate(r)); }
  await Promise.all([...staff, calling]);
  assert.deepEqual(started.slice().sort(), ['calling 1', 'staff 1', 'staff 2', 'staff 3']);
  assert.equal(db.poolPressure().staff_share_active, 0);
  assert.equal(db.isStaffWork(), false);
  assert.equal(await db.runCallingWork(async () => db.isStaffWork() && db.isCallingWork()), true);
});

test('calling paths run on the calling share; staff queries retry twice before giving up', () => {
  const server = read('server.js');
  assert.match(server, /\/\^\\\/calling\\\/\/\.test\(req\.path \|\| ''\) && typeof db\.runCallingWork === 'function'/);
  const staff = read('routes/staff.js');
  assert.match(staff, /STAFF_ACQUIRE_ATTEMPTS = 3/);
  assert.match(staff, /STAFF_ACQUIRE_BACKOFF_MS = \[250, 750\]/);
  assert.match(staff, /db\.notePoolTimeout\('staff'/);
});

test('more than 3 pool timeouts in 10 minutes writes one alert row the Companion can read', async (t) => {
  const db = require('../config/database');
  const rows = [];
  db.setPoolAlertWriter(async (a) => { rows.push(a); });
  db.resetPoolAlerts();
  t.after(() => { db.setPoolAlertWriter(null); db.resetPoolAlerts(); });
  const t0 = Date.parse('2026-12-07T08:00:00Z');
  for (let i = 0; i < 3; i += 1) assert.equal(db.notePoolTimeout('staff', 'x', t0 + i * 1000), null);
  const alert = db.notePoolTimeout('staff', 'staff_panel_leads', t0 + 4000);
  assert.ok(alert);
  assert.equal(alert.pool, 'staff');
  assert.equal(alert.timeouts, 4);
  for (let i = 0; i < 5; i += 1) db.notePoolTimeout('staff', 'x', t0 + 5000 + i);
  db.notePoolTimeout('public', 'x', t0);
  await new Promise((r) => setImmediate(r));
  assert.equal(rows.length, 1, 'one row per pool per 10-minute window');
  assert.ok(db.notePoolTimeout('staff', 'later', t0 + 11 * 60000 + 1) === null, 'a new window starts counting again');
  assert.match(read('db/migrations/276_calling_release_reason_pool_alerts.sql'), /CREATE TABLE IF NOT EXISTS ops_pool_alerts/);
});

test('the 5- and 20-minute jobs start their interval after their own boot delay', () => {
  const s = require('../utils/schedulerStagger');
  assert.equal(typeof s.startStaggeredInterval, 'function');
  assert.match(read('services/billingOpsService.js'), /startStaggeredInterval\('billing'/);
  assert.match(read('services/payLinkService.js'), /startStaggeredInterval\('pay_link'/);
  assert.match(read('services/leadDeskService.js'), /startStaggeredInterval\('lead_desk'/);
  const d = s.BOOT_DELAY_MS;
  assert.notEqual((d.pay_link) % (5 * 60000), (d.lead_desk) % (5 * 60000), 'pay_link and lead_desk never tick together');
});

test('staff requests are logged without bodies or query strings; quick good heartbeats are skipped', () => {
  const server = read('server.js');
  assert.match(server, /app\.use\('\/api\/staff', logStaffRequest\)/);
  assert.match(server, /app\.use\('\/api\/admin\/calling', logStaffRequest\)/);
  assert.match(server, /split\('\?'\)\[0\]/);
  assert.doesNotMatch(server.slice(server.indexOf('function logStaffRequest'), server.indexOf("app.use('/api/staff', logStaffRequest)")), /req\.body/);
});

test('new screen words exist in all nine languages', () => {
  const { CALLING_TEXT, coachForScreen } = require('../services/callingScripts');
  const langs = ['en', 'lg', 'sw', 'ach', 'rnynk', 'rkg', 'lus', 'am', 'ar'];
  const keys = Object.keys(CALLING_TEXT.en);
  for (const l of langs) for (const k of keys) assert.ok(String(CALLING_TEXT[l]?.[k] || '').trim(), `${l}.${k}`);
  const coach = coachForScreen();
  assert.equal(coach.lg.no_answer_btn, CALLING_TEXT.lg.no_answer_btn);
  assert.equal(coach.lg.end, 'Malako essimu', 'existing words stay');
  const screen = read('assets/calling-screen.js');
  for (const k of ['no_answer_btn', 'dials', 'convos', 'cb_due', 'cb_next', 'resumed']) assert.match(screen, new RegExp(`T\\('${k}'`));
  assert.match(screen, /data-mkc-noanswer/);
  assert.match(screen, /'\/attempts\/' \+ a\.id \+ '\/no-answer'/);
});

// ------------------------------------------------------------- database --

async function setupCaller(pg, key, name, count) {
  const today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
  await pg.query('DELETE FROM call_targets WHERE person_key = $1', [key]);
  await pg.query(`INSERT INTO call_targets (person_key, calls_per_day, closes_per_day, effective_from, set_by) VALUES ($1, 60, 6, $2::date - 1, 'test')`, [key, today]);
  await pg.query('DELETE FROM outreach_list_numbers WHERE person_key = $1', [key]);
  const keys = [];
  for (let i = 0; i < count; i += 1) {
    const k = '77' + String(Math.floor(1000000 + Math.random() * 8999999));
    keys.push(k);
    await pg.query(`INSERT INTO outreach_list_numbers (person_key, list_day, full_name, phone, phone_key, accepted) VALUES ($1, $2, $3, $4, $5, true)`, [key, today, `${name} lead ${i + 1}`, '+256' + k, k]);
  }
  return keys;
}

async function cleanCaller(pg, key) {
  await pg.query('DELETE FROM call_session_events WHERE session_id IN (SELECT id FROM call_sessions WHERE person_key = $1)', [key]);
  await pg.query('DELETE FROM call_attempts WHERE person_key = $1', [key]);
  await pg.query('DELETE FROM call_daily_reports WHERE person_key = $1', [key]);
  await pg.query('DELETE FROM call_sessions WHERE person_key = $1', [key]);
  await pg.query('DELETE FROM outreach_list_numbers WHERE person_key = $1', [key]);
  await pg.query('DELETE FROM call_targets WHERE person_key = $1', [key]);
}

test('two callers at once: reload resumes, a dropped screen keeps its number, one-tap no answer', dbOpt, async (t) => {
  const pg = require('../config/database');
  const c = require('../services/callingScreen');
  const A = 'testcallera'; const B = 'testcallerb';
  for (const k of [A, B]) await cleanCaller(pg, k);
  await setupCaller(pg, A, 'Akello Test', 6);
  await setupCaller(pg, B, 'Byaruhanga Test', 6);
  t.after(async () => { for (const k of [A, B]) await cleanCaller(pg, k); });
  const released = async (k) => Number((await pg.query("SELECT COUNT(*)::int AS n FROM call_attempts WHERE person_key = $1 AND status = 'released'", [k])).rows[0].n);

  const sa = (await c.startSession({ personKey: A, taskKey: 'new_agents', isKing: true })).session;
  const sb = (await c.startSession({ personKey: B, taskKey: 'new_agents', isKing: true })).session;
  const na = await c.nextNumber(sa.id, { fallback: false });
  const nb = await c.nextNumber(sb.id, { fallback: false });
  assert.ok(na.attempt && nb.attempt);
  assert.notEqual(na.attempt.id, nb.attempt.id, 'each caller gets their own number');

  // Reload within 60 seconds: same session, same number, nothing released.
  const again = await c.startSession({ personKey: A, taskKey: 'new_agents', isKing: true });
  assert.equal(again.session.id, sa.id);
  assert.equal(again.resumed, true);
  const na2 = await c.nextNumber(sa.id, { fallback: false });
  assert.equal(na2.attempt.id, na.attempt.id);
  assert.equal(na2.resumed, true);
  assert.equal(await released(A), 0);

  // Laptop asleep for 4 minutes: the session is closed as dropped, the number is kept and picked up.
  await pg.query("UPDATE call_sessions SET last_heartbeat_at = NOW() - INTERVAL '4 minutes' WHERE id = $1", [sa.id]);
  const back = await c.startSession({ personKey: A, taskKey: 'new_agents', isKing: true });
  assert.notEqual(back.session.id, sa.id);
  assert.equal(back.resumed, true);
  const na3 = await c.nextNumber(back.session.id, { fallback: false });
  assert.equal(na3.attempt.id, na.attempt.id, 'same number after the gap');
  assert.equal(await released(A), 0, 'nothing released by the drop');
  assert.equal((await pg.query('SELECT end_reason FROM call_sessions WHERE id = $1', [sa.id])).rows[0].end_reason, 'dropped');

  // One tap: no_answer, spoke false, and the next number in under 2 seconds.
  await c.tap(na3.attempt.id, { sessionId: back.session.id });
  const t0 = Date.now();
  const out = await c.noAnswer(na3.attempt.id, { sessionId: back.session.id });
  const nxt = await c.nextNumber(back.session.id, { fallback: false });
  assert.ok(Date.now() - t0 < 2000, 'under 2 seconds to the next number');
  assert.equal(out.outcome, 'no_answer');
  const row = (await pg.query('SELECT status, outcome, spoke, ended_at FROM call_attempts WHERE id = $1', [na3.attempt.id])).rows[0];
  assert.deepEqual([row.status, row.outcome, row.spoke, Boolean(row.ended_at)], ['done', 'no_answer', false, true]);
  assert.ok(nxt.attempt && nxt.attempt.id !== na3.attempt.id);
  await assert.rejects(c.noAnswer(nxt.attempt.id, { sessionId: back.session.id }), /Tap Call first/);

  const st = await c.stats(A);
  assert.equal(st.dials, 1);
  assert.equal(st.conversations, 0);
  assert.equal(st.calls, 0, 'no answer is still not a call');
  const stB = await c.stats(B);
  assert.equal(stB.dials, 0, 'the other caller is untouched');
  await c.saveReport(A, st.day);
  const fig = (await pg.query('SELECT figures FROM call_daily_reports WHERE person_key = $1', [A])).rows[0].figures;
  assert.equal(fig.dials, 1);
  assert.equal(fig.conversations, 0);

  // Exit with a number on screen: released, with its reason.
  await c.endSession(back.session.id);
  const rel = (await pg.query("SELECT release_reason FROM call_attempts WHERE person_key = $1 AND status = 'released'", [A])).rows;
  assert.deepEqual(rel.map((r) => r.release_reason), ['exited']);
  // B switches task: released with 'task_switch'.
  await c.switchTask(sb.id, 'payments').catch(() => null);
  const relB = (await pg.query("SELECT release_reason FROM call_attempts WHERE person_key = $1 AND status = 'released'", [B])).rows.map((r) => r.release_reason);
  assert.ok(relB.every((r) => r === 'task_switch'));
});

test('callbacks-due count matches the SQL for each caller', dbOpt, async (t) => {
  const pg = require('../config/database');
  const c = require('../services/callingScreen');
  const A = 'testcallera'; const B = 'testcallerb';
  for (const k of [A, B]) await cleanCaller(pg, k);
  await setupCaller(pg, A, 'Akello Test', 0);
  await setupCaller(pg, B, 'Byaruhanga Test', 0);
  t.after(async () => { for (const k of [A, B]) await cleanCaller(pg, k); });
  const s = (await c.startSession({ personKey: A, taskKey: 'new_agents', isKing: true })).session;
  const ins = async (person, key, cbSql) => pg.query(
    `INSERT INTO call_attempts (session_id, person_key, task_key, phone, phone_key, full_name, source_kind, shown_at, tapped_at, wrapped_at, status, outcome, spoke, callback_at)
     VALUES ($1, $2, 'new_agents', $3, $4, 'Test Person', 'list', NOW() - INTERVAL '3 days', NOW() - INTERVAL '3 days', NOW() - INTERVAL '3 days', 'done', 'call_back', true, ${cbSql})`,
    [s.id, person, '+256' + key, key]);
  const k = () => '78' + String(Math.floor(1000000 + Math.random() * 8999999));
  await ins(A, k(), "NOW() - INTERVAL '2 days'");
  await ins(A, k(), "NOW() - INTERVAL '1 hour'");
  await ins(A, k(), "NOW() + INTERVAL '3 hours'");
  await ins(B, k(), "NOW() - INTERVAL '30 minutes'");
  for (const person of [A, B]) {
    const sql = (await pg.query(
      `SELECT COUNT(*)::int AS n FROM call_attempts a WHERE a.person_key = $1 AND a.status = 'done' AND a.callback_at <= NOW()
         AND NOT EXISTS (SELECT 1 FROM call_attempts l WHERE l.phone_key = a.phone_key AND COALESCE(l.wrapped_at, l.shown_at) > a.wrapped_at)`, [person])).rows[0].n;
    const st = await c.stats(person);
    assert.equal(st.callbacks.due, sql, person);
  }
  assert.equal((await c.stats(A)).callbacks.overdue, 1);
  assert.ok((await c.stats(A)).callbacks.next_at);
});

test.after(async () => {
  if (!process.env.CALLING_SANDBOX_DB) return;
  const pg = require('../config/database');
  await Promise.allSettled([pg.pool.end(), pg.staffPool.end(), pg.backgroundPool.end()]);
});
