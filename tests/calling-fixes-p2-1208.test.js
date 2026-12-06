'use strict';

// Calling dashboard fixes, part 2 (Arthur, 8 Dec 2026): pace notices from each
// caller's own target, the daily top-up for every active caller, the mic check
// remembered per caller with the 3-preset fallback, a day plan that adds up, no
// weekend "behind" nudge, and the SELECT-only onboarding report. Names are made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const db = require('../config/database');
const notices = require('../services/staffNotices');
const topup = require('../services/callListTopUp');
const planner = require('../services/callingPlanner');
const report = require('../scripts/caller-onboarding-report');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const at = (hhmm, day = '2026-12-08') => new Date(`${day}T${hhmm}:00+03:00`);

function withDb(handler, fn) {
  const orig = db.query;
  const calls = [];
  db.query = async (sql, params) => { calls.push({ sql, params }); const out = handler(sql, params) || []; return Array.isArray(out) ? { rows: out, rowCount: out.length } : out; };
  return Promise.resolve(fn(calls)).finally(() => { db.query = orig; });
}

test('pace marks scale to the caller\'s own target: 60 a day gives 18, 24, 45, 60', () => {
  const marks = notices.PACE_CHECKPOINTS.map((cp) => notices.scaledTarget(cp, 60));
  assert.deepEqual(marks, [18, 24, 45, 60]);
  assert.deepEqual(notices.PACE_CHECKPOINTS.map((cp) => notices.scaledTarget(cp, 100)), [30, 40, 75, 100]);
  const cp = { label: '1pm', target: notices.scaledTarget(notices.PACE_CHECKPOINTS[1], 60) };
  const text = notices.paceText('Amina', 10, cp, 60);
  assert.match(text, /mark is 24, so just 14 more to get there, and 50 to reach 60 today/);
  assert.doesNotMatch(text, /\b100\b/);
});

test('ensurePaceNotice: uses the caller\'s target; no target means no notice', async () => {
  notices._paceWritten.clear();
  await withDb((sql) => (/calls_per_day/.test(sql) ? [{ calls: 10, daily: 60 }] : { rows: [], rowCount: 1 }), async (calls) => {
    const out = await notices.ensurePaceNotice('11111111-2222-4333-8444-5555555555cc', 'testcallera', { now: at('13:05'), firstName: 'Amina' });
    assert.equal(out.target, 24);
    assert.equal(out.daily, 60);
    assert.match(out.body, /to reach 60 today/);
    assert.match(calls[0].sql, /call_targets WHERE person_key = \$1 AND effective_from <= \$3::date/);
  });
  notices._paceWritten.clear();
  await withDb((sql) => (/calls_per_day/.test(sql) ? [{ calls: 10, daily: null }] : []), async (calls) => {
    assert.equal(await notices.ensurePaceNotice('11111111-2222-4333-8444-5555555555dd', 'testcallerb', { now: at('13:05') }), null);
    assert.equal(calls.length, 1, 'no notice written');
  });
});

test('top-up: every active caller is topped up to their own target; private rows only go to their owner', async () => {
  topup._resetForTests();
  const seen = [];
  const orig = db.query;
  db.query = async (sql, params) => {
    seen.push({ sql, params });
    if (/COUNT\(\*\) FILTER/.test(sql)) return { rows: [{ n: 0, last: 0 }] };
    return { rows: [], rowCount: 0 };
  };
  try {
    const out = await topup.topUp({ now: at('07:00'), callers: [{ pk: 'testcallera', target: 60 }, { pk: 'testcallerb', target: 100 }], plan: { person_key: 'testcallerb', today: null, ledger: [] } });
    assert.deepEqual(out.runs.map((r) => [r.person_key, r.target]), [['testcallera', 60], ['testcallerb', 100]]);
    const pulls = seen.filter((c) => /call_list_topup_log/.test(c.sql));
    assert.deepEqual(pulls.map((c) => [c.params[0], c.params[3]]), [['testcallera', 60], ['testcallerb', 100]]);
    assert.equal((await topup.topUp({ now: at('07:30'), callers: [{ pk: 'testcallera', target: 60 }] })).skipped, 'done_today');
  } finally { db.query = orig; }
  assert.match(read('services/callListTopUp.js'), /staff_scope' = 'caller'/);
  assert.doesNotMatch(read('services/callListTopUp.js'), /'ronald'/);
});

test('day plan shares add up to the target; no behind nudge at the weekend', () => {
  const w = [120, 180, 60, 180, 120, 60, 0];
  assert.equal(planner.splitTarget(60, w).reduce((a, b) => a + b, 0), 60);
  assert.equal(planner.splitTarget(100, w).reduce((a, b) => a + b, 0), 100);
  assert.deepEqual(planner.splitTarget(0, w), w.map(() => 0));
  const blocks = [{ kind: 'new_agents', start: '08:00', end: '10:00', target: 30, done: 0 }];
  assert.equal(planner.pace({ day: '2026-12-06', blocks }, 22 * 60).behind, false, 'Sunday');
  assert.equal(planner.pace({ day: '2026-12-06', blocks }, 22 * 60).expected, 0);
  assert.equal(planner.pace({ day: '2026-12-07', blocks }, 22 * 60).behind, true, 'Monday');
});

test('mic check: remembered per caller, never re-asked on a call, 3 presets when off, device logged, 9 languages', () => {
  const js = read('assets/calling-screen.js');
  assert.match(js, /makaug_calling_mic_/);
  assert.match(js, /micEnsure\(person, function \(\) \{ openSession\(person, task\); \}\)/);
  assert.match(js, /device: deviceTag\(person\)/);
  assert.match(js, /\.slice\(0, 3\)/);
  assert.doesNotMatch(js, /placeholder="RO"/);
  assert.doesNotMatch(js, /Ronald calls/);
  const { coachForScreen } = require('../services/callingScripts');
  const c = coachForScreen();
  for (const l of ['en', 'lg', 'sw', 'ach', 'rnynk', 'rkg', 'lus', 'am', 'ar']) {
    for (const k of ['mic_title', 'mic_body', 'mic_allow', 'mic_skip', 'mic_ok', 'mic_denied_msg', 'mic_denied_why', 'mic_skipped_why', 'preset_label']) assert.ok(c[l][k], `${l}.${k}`);
  }
  const svc = read('services/callingScreen.js');
  assert.match(svc, /'mic_state'/);
  assert.match(svc, /regexp_replace\(device, 'mic:\[a-z\]\+'/);
  assert.ok('laptop mic:skipped'.length <= 20, 'fits the device column');
});

test('onboarding report: SELECT only, any person_key, reads each caller\'s own rows', () => {
  const src = read('scripts/caller-onboarding-report.js');
  assert.match(src, /BEGIN READ ONLY/);
  assert.doesNotMatch(src, /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b/);
  assert.doesNotMatch(src, /ronald/i);
  assert.doesNotMatch(src, /token_hash|password_hash\b(?! IS NOT NULL)/);
  const ready = report.buildChecklist({
    user: { id: 'u1', status: 'active', scope: 'caller', role: 'moderator', last_login_at: '2026-12-08T05:00:00Z' },
    links: [{ created_at: '2026-12-01T05:00:00Z', expires_at: '2026-12-03T05:00:00Z', used_at: '2026-12-01T06:00:00Z' }],
    commission: { active: true, role: 'closer', rate_pct: 20, user_id: 'u1' },
    target: { calls_per_day: 60, closes_per_day: 6, effective_from: '2026-12-05' },
    plans: { n: 0 }, list: { dated_soon: 60, dated_later: 700, reserve: 0, next_day: '2026-12-08' }, topup: { n: 5, last_at: '2026-12-08T03:00:00Z' },
    tabs: [{ key: 'new_agents', active: true }, { key: 'say_hi', active: true }, { key: 'payments', active: true }], notices: { n: 1, unread: 0 },
    sessions: { n: 3, last_at: '2026-12-08T06:00:00Z', last_device: 'laptop mic:ok' }, mic: []
  }, new Date('2026-12-08T07:00:00Z'));
  assert.equal(ready.ready, true);
  assert.equal(ready.items.find((x) => x.item === 'Mic check').state, 'ok');
  const fresh = report.buildChecklist({ user: { id: 'u2', status: 'active', scope: 'caller', role: 'moderator' }, links: [], commission: null, target: null, plans: { n: 0 }, list: {}, topup: {}, tabs: [], notices: {}, sessions: { n: 0 }, mic: [] });
  assert.equal(fresh.ready, false);
  assert.ok(fresh.items.filter((x) => x.state === 'missing').length >= 4);
});

test.after(async () => { try { await db.pool.end(); } catch (_) { /* pools may not be open */ } });
