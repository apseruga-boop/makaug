'use strict';
// 15 Dec 2026: morning notices for the caller dashboards, with clickable list lines.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const MIG = 'db/migrations/294_staff_morning_notices_1512.sql';
const RB = 'scripts/rollback-294-staff-morning-notices-1512.sql';

test('migration 294 keeps notice texts out of the public repo and reads the one-off setting', () => {
  const sql = read(MIG);
  assert.match(sql, /app\.migration_secret_json/);
  assert.match(sql, /staff_notice_1512_a/);
  assert.match(sql, /staff_notice_1512_b/);
  assert.match(sql, /morning:2026-12-15/);
  assert.match(sql, /country_not_ug/);
  // No notice wording, masked numbers or ellipsis digits in the committed files.
  for (const f of [MIG, RB]) {
    const t = read(f);
    assert.doesNotMatch(t, /Good morning/i, f);
    assert.doesNotMatch(t, /\u2026\s*\d/, f);
    assert.doesNotMatch(t, /UGX 50k/, f);
  }
  // Backs up older unread Arthur notices before acknowledging them.
  assert.ok(sql.indexOf('INSERT INTO migration_294_staff_notice_backup') < sql.indexOf('SET acknowledged_at = NOW()'));
  assert.match(sql, /n\.from_label = 'Arthur'/);
});

test('rollback 294 removes only the new notices and restores the backup', () => {
  const rb = read(RB);
  assert.match(rb, /DELETE FROM staff_notices WHERE notice_key IN \('morning:2026-12-15', 'pinned:break-2026'\)/);
  assert.match(rb, /migration_294_staff_notice_backup/);
  assert.match(rb, /DELETE FROM schema_migrations WHERE filename = '294_staff_morning_notices_1512\.sql'/);
  assert.ok(!fs.readdirSync(path.join(__dirname, '..', 'db', 'migrations')).includes(path.basename(RB)));
});

function loadNoticeHelpers() {
  const s = read('assets/staff-desk.js');
  const a = s.indexOf('  var NOTICE_LINKS');
  const b = s.indexOf('  function paintArthurNotices');
  assert.ok(a > 0 && b > a);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return new Function('esc', s.slice(a, b) + '; return { noticeBodyHtml, noticeLineTarget };')(esc);
}

// Sample lines shaped like the daily notice, with no real names or numbers.
const SAMPLE = [
  'Good morning, how are you today?',
  'Today, please:',
  '1. Call backs: 3 due today.',
  '2. \u{1F44B} Ask to say Hi: about 4 are due.',
  '3. On every interested call, send the details.',
  '4. Weekly agent check-in: call your agents.',
  "5. Agents who haven't paid: call them.",
  '6. Log every outcome.',
  'Thank you!'
].join('\n');

test('notice lines 1, 2, 4 and 5 become internal links; the text is unchanged', () => {
  const h = loadNoticeHelpers();
  const html = h.noticeBodyHtml(SAMPLE);
  const targets = [...html.matchAll(/data-sd-notice-go="([a-z_]+)"/g)].map((m) => m[1]);
  assert.deepEqual(targets, ['callbacks', 'say_hi', 'agent_checkin', 'payments']);
  const shown = html.replace(/<a [^>]*>/g, '').replace(/<\/a>/g, '').replace(/&#39;/g, "'");
  assert.equal(shown, SAMPLE);
  assert.doesNotMatch(html, /href="(?!#sd=calls")/);
});

test('notice text is escaped and ordinary notices get no links', () => {
  const h = loadNoticeHelpers();
  assert.equal(h.noticeBodyHtml('<b>x</b> & "y"'), '&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;');
  assert.equal(h.noticeBodyHtml('1. Something else'), '1. Something else');
  assert.equal(h.noticeLineTarget('Call backs: later'), '');
  const evil = '1. Call backs: <img src=x onerror=alert(1)>';
  assert.doesNotMatch(h.noticeBodyHtml(evil), /<img/);
});

test('clicking a notice link opens the Calls page and asks the calling screen for that list', () => {
  const s = read('assets/staff-desk.js');
  assert.match(s, /qa\('\[data-sd-notice-go\]', host\)/);
  assert.match(s, /function openNoticeTarget\(t\) \{\s*go\('calls'\)/);
  assert.match(s, /c\.openNoticeTarget\(t\)/);
  const c = read('assets/calling-screen.js');
  const m = c.match(/openNoticeTarget: function \(kind\) \{[\s\S]*?\n    \}\n/);
  assert.ok(m, 'calling screen exposes openNoticeTarget');
  assert.match(m[0], /\['callbacks', 'say_hi', 'agent_checkin', 'payments'\]/);
  assert.match(m[0], /S\.phase === 'calling' \|\| S\.phase === 'wrapup'\) return false/);
  assert.doesNotMatch(m[0], /api\(/);
});

test('asset versions bumped so browsers load the new scripts', () => {
  const idx = read('index.html');
  assert.match(idx, /staff-desk\.js\?v=20261215-noticelinks/);
  assert.match(idx, /calling-screen\.js\?v=20261215-noticelinks/);
});

test('pinned notice: column added, pinned until the start of Mon 4 Jan 2027 Kampala, inbox copy saved', () => {
  const sql = read(MIG);
  assert.match(sql, /ALTER TABLE staff_notices ADD COLUMN IF NOT EXISTS pinned_until TIMESTAMPTZ/);
  assert.match(sql, /'pinned:break-2026', TIMESTAMPTZ '2027-01-03 21:00:00\+00'/);
  assert.match(sql, /staff_notice_1512_pin/);
  assert.match(sql, /INSERT INTO team_messages/);
  const svc = read('services/staffNotices.js');
  assert.match(svc, /acknowledged_at IS NULL OR \(pinned_until IS NOT NULL AND pinned_until > NOW\(\)\)/);
  const desk = read('assets/staff-desk.js');
  assert.match(desk, /!n\.acknowledged_at \|\| n\.pinned/);
  assert.match(desk, /n\.pinned \? '<span class="sd-arthur-notice-pin"/);
});

test('closed days: pace banners and the behind nudge skip 25, 28, 31 Dec and 1 Jan, not 29 or 30 Dec', () => {
  const { isStaffClosedDay, STAFF_CLOSED_DAYS } = require('../config/staffClosedDays');
  assert.deepEqual([...STAFF_CLOSED_DAYS], ['2026-12-25', '2026-12-28', '2026-12-31', '2027-01-01']);
  const notices = require('../services/staffNotices');
  // 12:00 Kampala = 09:00 UTC, after the 11:00 checkpoint.
  const at = (d) => new Date(d + 'T09:00:00Z');
  for (const d of ['2026-12-25', '2026-12-28', '2026-12-31', '2027-01-01']) {
    assert.equal(isStaffClosedDay(d), true, d);
    assert.equal(notices.dueCheckpoint(at(d)), null, d);
  }
  for (const d of ['2026-12-24', '2026-12-29', '2026-12-30', '2027-01-04', '2026-12-15']) {
    assert.equal(isStaffClosedDay(d), false, d);
    assert.ok(notices.dueCheckpoint(at(d)), d);
  }
  assert.equal(notices.dueCheckpoint(at('2026-12-26')), null); // Saturday still off
  const planner = require('../services/callingPlanner');
  const blocks = [{ kind: 'calls', start: '08:00', end: '10:00', target: 20, done: 0 }];
  assert.equal(planner.pace({ day: '2026-12-25', blocks }, 11 * 60).behind, false);
  assert.equal(planner.pace({ day: '2026-12-28', blocks }, 11 * 60).behind, false);
  assert.equal(planner.pace({ day: '2026-12-29', blocks }, 11 * 60).behind, true);
  const perf = require('../services/staffPerformance');
  const targets = [{ person_key: 'p', daily_target: 10, effective_from: '2026-11-16' }];
  assert.equal(perf.targetForDay(targets, 'p', '2026-12-25'), 0);
  assert.equal(perf.targetForDay(targets, 'p', '2027-01-01'), 0);
  assert.equal(perf.targetForDay(targets, 'p', '2026-12-29'), 10);
  const days = ['2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29'];
  const sent = { '2026-12-24': 10, '2026-12-25': 0, '2026-12-28': 0, '2026-12-29': 10 };
  const ledger = perf.carryOver(days, (d) => perf.targetForDay(targets, 'p', d), (d) => sent[d]);
  assert.equal(ledger[3].owed_before, 0);
});
