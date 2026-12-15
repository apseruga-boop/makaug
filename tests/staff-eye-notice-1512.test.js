'use strict';
// 15 Dec 2026: "Message from Arthur" notice about the new eye button (migration 296).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const MIG = 'db/migrations/296_staff_eye_notice_1512.sql';
const RB = 'scripts/rollback-296-staff-eye-notice-1512.sql';

test('migration 296 posts one dismissible Arthur notice per caller, with an inbox copy', () => {
  const sql = read(MIG);
  assert.match(sql, /'eye-numbers:2026-12-16'/);
  assert.match(sql, /'ronald@staff\.makaug\.internal'/);
  assert.match(sql, /'zamu@staff\.makaug\.internal'/);
  assert.match(sql, /country_not_ug/);
  assert.match(sql, /INSERT INTO team_messages/);
  assert.match(sql, /New: see full phone numbers to call agents/);
  assert.match(sql, /Tap the eye/);
  // Not pinned, and no existing notice is changed.
  assert.doesNotMatch(sql, /pinned_until/);
  assert.doesNotMatch(sql, /UPDATE\s+staff_notices/i);
  assert.doesNotMatch(sql, /DELETE\s+FROM/i);
  // No phone numbers in the committed files.
  for (const f of [MIG, RB]) assert.doesNotMatch(read(f), /\+?\d{9,}|\+256/, f);
});

test('rollback 296 removes only the new notices and withdraws the inbox copies', () => {
  const rb = read(RB);
  assert.match(rb, /DELETE FROM staff_notices WHERE notice_key = 'eye-numbers:2026-12-16'/);
  assert.match(rb, /SET withdrawn_at = NOW\(\)/);
  assert.match(rb, /DELETE FROM schema_migrations WHERE filename = '296_staff_eye_notice_1512\.sql'/);
  assert.ok(!fs.readdirSync(path.join(__dirname, '..', 'db', 'migrations')).includes(path.basename(RB)));
});

test('the numbered how-to lines are not turned into list links', () => {
  const s = read('assets/staff-desk.js');
  const a = s.indexOf('  var NOTICE_LINKS');
  const b = s.indexOf('  function paintArthurNotices');
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const { noticeLineTarget } = new Function('esc', s.slice(a, b) + '; return { noticeLineTarget };')(esc);
  const sql = read(MIG);
  const body = sql.split('$eye$')[1];
  for (const line of body.split('\n')) assert.equal(noticeLineTarget(line), '', line);
});
