'use strict';
// Migration 271: Zamu's calling login (Arthur, 5 Dec 2026). Public repo: no phone, no hashes, no names of callers' numbers.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const sqlFull = read('db/migrations/271_zamu_caller_login.sql');
const sql = sqlFull.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
const rb = read('scripts/rollback-271-zamu-caller-login.sql');

test('no phone numbers or hashes are in the public migration or rollback', () => {
  for (const text of [sqlFull, rb]) {
    assert.doesNotMatch(text, /\+?256\d{9}|\b0?7\d{8}\b/);
    assert.doesNotMatch(text, /\b[0-9a-f]{64}\b/);
    assert.doesNotMatch(text, /\$2[aby]\$\d\d\$/);
  }
  assert.match(sql, /app\.migration_secret_json/);
  assert.match(sql, /'\^\\\+2567\\d\{8\}\$'/);
});

test('converts only the untouched Moderator 2 slot and does nothing otherwise', () => {
  assert.match(sql, /LOWER\(email\) = 'moderator2@staff\.makaug\.internal'/);
  assert.match(sql, /profile_data->>'staff_code' = 'MOD-002'/);
  for (const why of ['country_not_ug', 'already_recorded', 'moderator2_not_found', 'moderator2_already_a_caller', 'moderator2_recently_used', 'zamu_already_exists']) assert.match(sql, new RegExp(`zamu_271 skipped ${why}`));
  assert.match(sql, /INTERVAL '90 days'/);
  assert.doesNotMatch(sql, /\bDELETE FROM\b|\bDROP\b|TRUNCATE/i);
  // other moderators, Ronald and Sharon are never named
  assert.doesNotMatch(sql, /MOD-00[1345]|moderator[1345]@|ronald@|sharon@/i);
});

test('she gets the same login shape as Ronald and no moderator permissions', () => {
  assert.match(sql, /'staff_scope', 'caller', 'person_key', 'zamu'/);
  assert.match(sql, /'staff_code', 'CALL-03'/);
  assert.match(sql, /email = 'zamu@staff\.makaug\.internal'/);
  assert.match(sql, /password_hash = crypt\(encode\(gen_random_bytes\(32\), 'hex'\), gen_salt\('bf', 12\)\)/);
  assert.match(sql, /'password_setup', 'pending', 'password_managed_by_admin', false/);
  assert.doesNotMatch(sql, /permissions|channel_access/);
  assert.match(sql, /last_name = 'Mutaasa'/);
});

test('commission 20% closer row with her user id, audit entry, target 60 calls', () => {
  assert.match(sql, /INSERT INTO commission_staff[\s\S]*VALUES \('zamu', 'Zamu Mutaasa', 'closer', 20, TRUE/);
  assert.match(sql, /INSERT INTO commission_audit/);
  assert.match(sql, /INSERT INTO call_targets[\s\S]*VALUES \('zamu', 60, 6,/);
});

test('moves half of Ronald\'s usable reserve, 60 a day, logged and backed up first', () => {
  assert.ok(sql.indexOf('INSERT INTO migration_271_zamu_list_backup') < sql.indexOf('UPDATE outreach_list_numbers'));
  assert.match(sql, /rn % 2 = 0/);
  assert.match(sql, /\(p\.ord - 1\) \/ 60/);
  assert.match(sql, /o\.person_key = 'ronald' AND o\.accepted IS TRUE AND o\.list_day = DATE '2099-01-01'/);
  for (const t of ['call_attempts', 'call_blocks', 'agent_prospects', 'agents', 'in_person_pre_2026_10_26']) assert.match(sql, new RegExp(t));
  assert.match(sql, /fortune/);
  assert.match(sql, /'split_reserve_271'/);
  assert.doesNotMatch(sql, /INSERT INTO (outreach_list_numbers|call_sms_log|whatsapp)|UPDATE (agents|properties|call_attempts)/i);
});

test('rollback restores the list rows, the Moderator 2 row and removes her rows', () => {
  assert.match(rb, /SET person_key = b\.old_person_key, list_day = b\.old_list_day/);
  assert.match(rb, /FROM migration_271_zamu_user_backup/);
  assert.match(rb, /password_hash = b\.before_row->>'password_hash'/);
  assert.match(rb, /DELETE FROM call_list_topup_log WHERE source = 'split_reserve_271'/);
  assert.match(rb, /DELETE FROM schema_migrations WHERE filename = '271_zamu_caller_login\.sql'/);
});
