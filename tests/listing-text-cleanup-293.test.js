'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const MIGRATION = 'db/migrations/293_listing_text_cleanup_1412.sql';
const ROLLBACK = 'scripts/rollback-293-listing-text-cleanup-1412.sql';
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

test('migration 293 backs up first, is guarded and idempotent, and keeps lat/lng', () => {
  const sql = read(MIGRATION);
  const rollback = read(ROLLBACK);
  const body = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');

  assert.match(sql, /CREATE TABLE IF NOT EXISTS cleanup_20261214_listing_text_backup/);
  assert.ok(sql.indexOf('INSERT INTO cleanup_20261214_listing_text_backup') < sql.indexOf('UPDATE properties p\n     SET description = c.d1'));
  assert.match(sql, /skipped already_recorded/);
  assert.match(sql, /country_not_ug/);
  assert.match(sql, /marketing_consent_source = 'in_person'/);
  assert.match(sql, /MK-20261214-1FF23E/);
  assert.match(sql, /p\.description IS NOT DISTINCT FROM c\.d0/);
  assert.match(sql, /verification_failed/);
  assert.doesNotMatch(body, /SET[^;]*\b(latitude|longitude)\s*=/i);
  assert.doesNotMatch(body, /DELETE FROM properties/i);
  assert.doesNotMatch(body, /(?:\+|0)?256\d{7,9}/);
  assert.doesNotMatch(body, /\b0[7]\d{8}\b/);

  assert.match(rollback, /cleanup_20261214_listing_text_backup/);
  assert.match(rollback, /before_description/);
  assert.doesNotMatch(rollback, /SET[^;]*\b(latitude|longitude)\s*=/i);
});
