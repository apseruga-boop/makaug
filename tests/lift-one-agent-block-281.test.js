'use strict';

// Migration 281: lift one migration-280 calling block (Arthur, 7 Dec 2026).
// Pure file checks only: no phone numbers in the public files, the row is
// selected by agent id, and the lift matches King unblocking a number.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const AGENT = 'de8c8e7b-a89b-48d3-8b27-49b1c0dd0ba3';

test('migration 281 lifts one King-style block, selected by agent id, with backup and rollback', () => {
  const files = fs.readdirSync(path.join(root, 'db', 'migrations')).filter((f) => /^281_/.test(f));
  assert.equal(files.length, 1, 'one migration 281');
  const sql = read(`db/migrations/${files[0]}`);
  const rollback = read('scripts/rollback-281-lift-one-agent-block.sql');
  assert.match(sql, /migration_281_lift_one_agent_block_backup/);
  assert.match(sql, new RegExp(AGENT));
  assert.match(sql, /latest_task = 'say_hi'/);
  assert.match(sql, /latest_outcome = 'rejected'/);
  assert.match(sql, /blocked_by = 'migration_280'/);
  assert.match(sql, /expected 1/);
  assert.match(sql, /removed_by = 'migration_281'/);
  assert.match(sql, /UPDATE agent_prospects[\s\S]*do_not_contact = false/);
  assert.match(rollback, /from the before-row snapshot/i);
  assert.match(rollback, /migration_281_lift_one_agent_block_backup/);
  assert.ok(!/\b(?:\+?256)?7\d{8}\b/.test(sql), 'no phone numbers in the migration');
  assert.ok(!/\b(?:\+?256)?7\d{8}\b/.test(rollback), 'no phone numbers in the rollback');
});
