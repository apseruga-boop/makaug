'use strict';
// Migration 265: Ronald's 1 Dec list (Arthur, 1 Dec 2026). Public repo: row ids only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const sql = read('db/migrations/265_ronald_1dec_list.sql');
const rb = read('scripts/rollback-265-ronald-1dec-list.sql');

test('no phone numbers, names or phone hashes in the public migration', () => {
  assert.doesNotMatch(sql, /\+?256\d{9}|\b0?7\d{8}\b/);
  assert.doesNotMatch(sql, /\b[0-9a-f]{64}\b/);
  const ids = sql.match(/'[0-9a-f-]{36}'::uuid/g) || [];
  assert.equal(ids.length, 87);
  assert.equal(new Set(ids).size, 87);
});

test('backs up first, only touches Ronald\'s accepted rows, never deletes', () => {
  assert.ok(sql.indexOf('CREATE TABLE IF NOT EXISTS migration_265_ronald_1dec_backup') < sql.indexOf('UPDATE outreach_list_numbers'));
  assert.doesNotMatch(sql, /DELETE FROM|DROP |INSERT INTO outreach_list_numbers/i);
  assert.match(sql, /o\.person_key = 'ronald' AND o\.accepted IS TRUE/);
  assert.match(sql, /SET list_day = DATE '2026-12-01', list_order = b\.file_order/);
  assert.match(sql, /SET list_day = DATE '2099-01-01'/);
  for (const s of ['already_called', 'do_not_contact', 'fortune', 'in_person_consent', 'signed_up']) assert.match(sql, new RegExp(`'${s}'`));
  assert.doesNotMatch(sql, /INSERT INTO (call_sms_log|whatsapp)/i);
});

test('rollback restores list_day and list_order from the backup', () => {
  assert.match(rb, /SET list_day = b\.old_list_day,\s+list_order = b\.old_list_order/);
  assert.match(rb, /DELETE FROM schema_migrations WHERE filename = '265_ronald_1dec_list\.sql'/);
});
