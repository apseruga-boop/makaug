'use strict';
// 16 Dec 2026: morning notices for the caller dashboards, with clickable list lines.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const MIG = 'db/migrations/297_staff_morning_notices_1612.sql';
const RB = 'scripts/rollback-297-staff-morning-notices-1612.sql';

function helpers() {
  const s = read('assets/staff-desk.js');
  const a = s.indexOf('  var NOTICE_LINKS');
  const b = s.indexOf('  function paintArthurNotices');
  assert.ok(a > 0 && b > a);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return new Function('esc', s.slice(a, b) + '; return { noticeBodyHtml, noticeLineTarget };')(esc);
}

test('migration 297 keeps the notice texts out of the public repo and reads the one-off setting', () => {
  const sql = read(MIG);
  assert.match(sql, /app\.migration_secret_json/);
  assert.match(sql, /staff_notice_1612_ronald/);
  assert.match(sql, /staff_notice_1612_zam/);
  assert.match(sql, /'morning:2026-12-16'/);
  assert.match(sql, /'ronald@staff\.makaug\.internal'/);
  assert.match(sql, /'zamu@staff\.makaug\.internal'/);
  assert.match(sql, /country_not_ug/);
  assert.match(sql, /INSERT INTO team_messages/);
  assert.doesNotMatch(sql, /pinned_until/);
  assert.doesNotMatch(sql, /UPDATE\s+staff_notices/i);
  assert.doesNotMatch(sql, /DELETE\s+FROM/i);
  for (const f of [MIG, RB]) {
    const x = read(f);
    assert.doesNotMatch(x, /UGX 50k|how are you today|\u2026\s*\d/i, f);
  }
});

test('rollback 297 removes only the 16 Dec notices and withdraws their inbox copies', () => {
  const rb = read(RB);
  assert.match(rb, /DELETE FROM staff_notices WHERE notice_key = 'morning:2026-12-16'/);
  assert.match(rb, /SET withdrawn_at = NOW\(\)/);
  assert.match(rb, /WHERE notice_key = 'morning:2026-12-16'\);/);
  assert.match(rb, /DELETE FROM schema_migrations WHERE filename = '297_staff_morning_notices_1612\.sql'/);
  assert.ok(!fs.readdirSync(path.join(__dirname, '..', 'db', 'migrations')).includes(path.basename(RB)));
});

// Sample lines shaped like the 16 Dec notice, with no real names or numbers.
const SAMPLE = [
  'Hi caller, how are you today? I hope you\'re well.',
  'Yesterday: some outcomes logged.',
  'Call backs due today: 3 at set times, plus older ones.',
  '\u{1F44B} Ask to say Hi: about 4 waiting.',
  'Please also:',
  '1. On every interested call, send the details.',
  '2. Do the Weekly agent check-in retention calls.',
  "3. Call agents who haven't paid to remind them.",
  '4. Log every outcome.',
  'Thank you!'
].join('\n');

test('16 Dec lines: call backs, say Hi, item 2 and item 3 are links; items 1 and 4 are not', () => {
  const h = helpers();
  const lines = SAMPLE.split('\n');
  assert.deepEqual(lines.map((l) => h.noticeLineTarget(l)), ['', '', 'callbacks', 'say_hi', '', '', 'agent_checkin', 'payments', '', '']);
  const html = h.noticeBodyHtml(SAMPLE);
  const shown = html.replace(/<a [^>]*>/g, '').replace(/<\/a>/g, '').replace(/&#39;/g, "'");
  assert.equal(shown, SAMPLE);
  assert.doesNotMatch(html, /href="(?!#sd=calls")/);
});

test('15 Dec numbered lines still link as before', () => {
  const h = helpers();
  assert.equal(h.noticeLineTarget('1. Call backs: 3 due today.'), 'callbacks');
  assert.equal(h.noticeLineTarget('2. \u{1F44B} Ask to say Hi: about 4 are due.'), 'say_hi');
  assert.equal(h.noticeLineTarget('4. Weekly agent check-in: call your agents.'), 'agent_checkin');
  assert.equal(h.noticeLineTarget("5. Agents who haven't paid: call them."), 'payments');
  assert.equal(h.noticeLineTarget('3. On every interested call, send the details.'), '');
});

test('staff desk script version bumped so browsers load the new link rules', () => {
  assert.match(read('index.html'), /staff-desk\.js\?v=20261216-noticelinks2/);
});
