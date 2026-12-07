'use strict';

// Migration 282: approve one pending agent so they show on Payments (Arthur, 7 Dec 2026).
// Pure file checks only: the row is selected by agent id, the columns match
// the King / admin approve-agent update, and no phone numbers are in the files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const AGENT = 'de8c8e7b-a89b-48d3-8b27-49b1c0dd0ba3';
const phoneRe = /\b(?:\+?256)?7\d{8}\b/;

test('migration 282 approves one agent the same way King does, with backup and rollback', () => {
  const files = fs.readdirSync(path.join(root, 'db', 'migrations')).filter((f) => /^282_/.test(f));
  assert.equal(files.length, 1, 'one migration 282');
  const sql = read(`db/migrations/${files[0]}`);
  const rollback = read('scripts/rollback-282-approve-one-agent.sql');
  assert.match(sql, new RegExp(AGENT));
  assert.match(sql, /migration_282_approve_one_agent_backup/);
  assert.match(sql, /status = 'pending'/);
  assert.match(sql, /approved_at IS NULL/);
  assert.match(sql, /expected 1/);
  assert.match(sql, /status = 'approved'/);
  assert.match(sql, /approved_at = COALESCE\(approved_at,/);
  assert.match(sql, /approved_by = COALESCE\(approved_by,/);
  assert.match(sql, /approved_by_name = COALESCE\(approved_by_name,/);
  assert.match(sql, /paid_awaiting_approval_at = NULL/);
  assert.match(sql, /Arthur Sseruga/);
  assert.match(sql, /Approved by Arthur so they show on Payments/);
  assert.match(sql, /INSERT INTO audit_logs/);
  assert.doesNotMatch(sql, /paid_until\s*=/);
  assert.doesNotMatch(sql, /UPDATE properties/i);
  assert.match(rollback, /migration_282_approve_one_agent_backup/);
  assert.match(rollback, /paid_until IS NOT DISTINCT FROM/);
  assert.ok(!phoneRe.test(sql), 'no phone numbers in the migration');
  assert.ok(!phoneRe.test(rollback), 'no phone numbers in the rollback');
});
