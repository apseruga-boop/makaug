'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const MIGRATION = 'db/migrations/278_restore_agent_phone_june_found_online.sql';
const ROLLBACK = 'scripts/rollback-278-restore-agent-phone-june.sql';
const PG_BIN_CANDIDATES = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/bin'];

function read(rel) {
  return fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
}

function findPgBin() {
  return PG_BIN_CANDIDATES.find((dir) => (
    fs.existsSync(path.join(dir, 'initdb')) && fs.existsSync(path.join(dir, 'pg_ctl'))
  )) || null;
}

test('migration 278 restores agent-phone matches from the 277 backup and can re-hide them', () => {
  const sql = read(MIGRATION);
  const rollback = read(ROLLBACK);
  const sqlBody = sql.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n');
  const rollbackBody = rollback.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n');

  assert.match(sql, /migration_277_hide_june_found_online_backup/);
  assert.match(sql, /migration_278_restore_agent_phone_june_backup/);
  assert.match(sql, /a\.phone/);
  assert.match(sql, /a\.whatsapp/);
  assert.match(sql, /removed_at IS NULL/);
  assert.match(sql, /hide_june_found_online_277/);
  assert.match(sql, /p\.updated_at = b\.applied_at/);
  assert.match(sql, /june_found_online_restored_agent_phone/);
  assert.match(sql, /june_found_online_unpublished/);
  assert.match(sql, /skipped already_recorded/);
  assert.match(sql, /unexpected_count/);
  assert.match(sql, /app\.migration_278_restore_min/);
  assert.match(sql, /, 45\)/);
  assert.match(sql, /, 65\)/);
  assert.match(sql, /t\.before_row->>'moderation_reason'/);
  assert.match(sql, /t\.before_row->'extra_fields'/);
  assert.doesNotMatch(sql, /DELETE FROM properties/i);
  assert.doesNotMatch(sql, /\b(?:FROM|UPDATE|INSERT INTO) st_listing\b/i);
  assert.doesNotMatch(sqlBody, /(?:\+|0)?256\d{7,9}/);
  assert.doesNotMatch(sqlBody, /0[7]\d{8}/);

  assert.match(rollback, /migration_278_restore_agent_phone_june_backup/);
  assert.match(rollback, /status = 'hidden'/);
  assert.match(rollback, /june_found_online_restored_agent_phone/);
  assert.match(rollback, /hidden_row/);
  assert.match(rollback, /restored_updated_at/);
  assert.doesNotMatch(rollback, /DELETE FROM properties/i);
  assert.doesNotMatch(rollbackBody, /(?:\+|0)?256\d{7,9}/);
  assert.doesNotMatch(rollbackBody, /0[7]\d{8}/);
});

function psql(pgBin, port, sql) {
  return execFileSync(path.join(pgBin, 'psql'), [
    '-h', '/tmp', '-p', String(port), '-U', 'box', '-d', 'makaug_278',
    '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql
  ], {
    encoding: 'utf8',
    env: { ...process.env, PGCLIENTENCODING: 'UTF8' }
  }).trim();
}

test('migration 278 restores matching hidden rows locally and rollback re-hides them', { skip: !findPgBin() }, () => {
  const pgBin = findPgBin();
  const port = 55478;
  const datadir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg278-'));
  const sockargs = ['-D', datadir, '-o', `-p ${port} -k /tmp`, '-w'];
  execFileSync(path.join(pgBin, 'initdb'), ['-D', datadir, '-A', 'trust', '-U', 'box', '--no-instructions', '-E', 'UTF8'], { stdio: 'pipe' });
  execFileSync(path.join(pgBin, 'pg_ctl'), ['-l', path.join(datadir, 'pg.log'), ...sockargs, 'start'], { stdio: 'pipe' });
  try {
    execFileSync(path.join(pgBin, 'createdb'), ['-h', '/tmp', '-p', String(port), '-U', 'box', 'makaug_278'], { stdio: 'pipe' });
    psql(pgBin, port, `
      CREATE TABLE agents (
        id uuid PRIMARY KEY,
        phone text,
        whatsapp text,
        removed_at timestamptz
      );
      CREATE TABLE properties (
        id uuid PRIMARY KEY,
        inquiry_reference text,
        listing_type text NOT NULL DEFAULT 'sale',
        status text NOT NULL,
        lister_phone text,
        extra_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        moderation_reason text,
        moderation_stage text
      );
      CREATE TABLE property_moderation_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
        actor_id text,
        action text NOT NULL,
        status_from text,
        status_to text,
        checklist jsonb NOT NULL DEFAULT '{}'::jsonb,
        reason text,
        notes text,
        delivery jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE migration_277_hide_june_found_online_backup (
        property_id uuid PRIMARY KEY,
        inquiry_reference text,
        listing_type text NOT NULL,
        before_status text NOT NULL,
        before_row jsonb NOT NULL,
        age_at timestamptz,
        source_posted_at timestamptz,
        event_id uuid,
        applied_at timestamptz NOT NULL,
        rolled_back_at timestamptz
      );
    `);

    const hiddenAt = '2026-12-07T05:03:35Z';
    const priorUpdated = '2026-06-15T10:00:00Z';
    const matchPhoneId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa01';
    const matchWaId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa02';
    const noMatchId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa03';
    const editedId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa04';
    const removedAgentMatchId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa05';
    const ev1 = 'dddddddd-dddd-dddd-dddd-dddddddddd01';
    const ev2 = 'dddddddd-dddd-dddd-dddd-dddddddddd02';
    const ev3 = 'dddddddd-dddd-dddd-dddd-dddddddddd03';
    const ev4 = 'dddddddd-dddd-dddd-dddd-dddddddddd04';
    const ev5 = 'dddddddd-dddd-dddd-dddd-dddddddddd05';

    const hiddenFields = (ref) => `jsonb_build_object(
      'hide_june_found_online_277', jsonb_build_object('applied_at', '${hiddenAt}'),
      'unpublished_by', 'migration_277',
      'unpublished_reason', 'Dated before July 2026 (found online)',
      'ref', '${ref}'
    )`;

    psql(pgBin, port, `
      INSERT INTO agents (id, phone, whatsapp, removed_at) VALUES
        ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01', '0700000001', NULL, NULL),
        ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb02', '0700000099', '0700000002', NULL),
        ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb03', '0700000005', NULL, now());
      INSERT INTO properties (
        id, inquiry_reference, listing_type, status, lister_phone, extra_fields,
        created_at, updated_at, moderation_reason
      ) VALUES
        ('${matchPhoneId}', 'MK-20260610-PHONE', 'sale', 'hidden', '0700000001', ${hiddenFields('phone')},
          '${priorUpdated}', '${hiddenAt}', 'Dated before July 2026 (found online)'),
        ('${matchWaId}', 'MK-20260610-WAPP', 'rent', 'hidden', '0700000002', ${hiddenFields('wa')},
          '${priorUpdated}', '${hiddenAt}', 'Dated before July 2026 (found online)'),
        ('${noMatchId}', 'MK-20260610-NONE', 'land', 'hidden', '0700000003', ${hiddenFields('none')},
          '${priorUpdated}', '${hiddenAt}', 'Dated before July 2026 (found online)'),
        ('${editedId}', 'MK-20260610-EDIT', 'sale', 'hidden', '0700000001', ${hiddenFields('edit')},
          '${priorUpdated}', '2026-12-07T06:00:00Z', 'Dated before July 2026 (found online)'),
        ('${removedAgentMatchId}', 'MK-20260610-REMOVED', 'sale', 'hidden', '0700000005', ${hiddenFields('removed')},
          '${priorUpdated}', '${hiddenAt}', 'Dated before July 2026 (found online)');

      INSERT INTO property_moderation_events (id, property_id, action, status_from, status_to, reason)
      VALUES
        ('${ev1}', '${matchPhoneId}', 'june_found_online_unpublished', 'approved', 'hidden', 'Dated before July 2026 (found online)'),
        ('${ev2}', '${matchWaId}', 'june_found_online_unpublished', 'approved', 'hidden', 'Dated before July 2026 (found online)'),
        ('${ev3}', '${noMatchId}', 'june_found_online_unpublished', 'approved', 'hidden', 'Dated before July 2026 (found online)'),
        ('${ev4}', '${editedId}', 'june_found_online_unpublished', 'approved', 'hidden', 'Dated before July 2026 (found online)'),
        ('${ev5}', '${removedAgentMatchId}', 'june_found_online_unpublished', 'approved', 'hidden', 'Dated before July 2026 (found online)');

      INSERT INTO migration_277_hide_june_found_online_backup (
        property_id, inquiry_reference, listing_type, before_status, before_row, event_id, applied_at
      )
      SELECT id, inquiry_reference, listing_type, 'approved',
        jsonb_build_object(
          'status', 'approved',
          'moderation_reason', NULL,
          'extra_fields', '{}'::jsonb,
          'updated_at', '${priorUpdated}'
        ),
        e.id, '${hiddenAt}'::timestamptz
      FROM properties p
      JOIN property_moderation_events e ON e.property_id = p.id;
    `);

    const migrationSql = read(MIGRATION).replace(/;\s*$/, '');
    const run = (sql) => execFileSync(path.join(pgBin, 'psql'), [
      '-h', '/tmp', '-p', String(port), '-U', 'box', '-d', 'makaug_278',
      '-v', 'ON_ERROR_STOP=1', '-f', '-'
    ], { input: sql, encoding: 'utf8', env: { ...process.env, PGCLIENTENCODING: 'UTF8' } });

    run(`
      BEGIN;
      SELECT set_config('app.country_code', 'UG', true);
      SELECT set_config('app.migration_278_restore_min', '2', true);
      SELECT set_config('app.migration_278_restore_max', '2', true);
      ${migrationSql};
      COMMIT;
    `);

    const restored = psql(pgBin, port, `
      SELECT string_agg(inquiry_reference, ',' ORDER BY inquiry_reference)
      FROM properties WHERE status = 'approved'
    `);
    assert.equal(restored, 'MK-20260610-PHONE,MK-20260610-WAPP');
    assert.equal(psql(pgBin, port, `SELECT count(*)::text FROM properties WHERE status = 'hidden'`), '3');
    assert.equal(psql(pgBin, port, `SELECT count(*)::text FROM migration_278_restore_agent_phone_june_backup`), '2');
    assert.equal(psql(pgBin, port, `
      SELECT count(*)::text FROM property_moderation_events
      WHERE action = 'june_found_online_restored_agent_phone'
    `), '2');
    assert.equal(psql(pgBin, port, `
      SELECT count(*)::text FROM property_moderation_events
      WHERE action = 'june_found_online_unpublished'
        AND property_id IN ('${matchPhoneId}', '${matchWaId}')
    `), '0');
    assert.equal(psql(pgBin, port, `
      SELECT count(*)::text FROM properties
      WHERE id IN ('${matchPhoneId}', '${matchWaId}')
        AND extra_fields ? 'hide_june_found_online_277'
    `), '0');

    run(`
      BEGIN;
      SELECT set_config('app.country_code', 'UG', true);
      SELECT set_config('app.migration_278_restore_min', '2', true);
      SELECT set_config('app.migration_278_restore_max', '2', true);
      ${migrationSql};
      COMMIT;
    `);
    assert.equal(psql(pgBin, port, `SELECT count(*)::text FROM migration_278_restore_agent_phone_june_backup`), '2');
    assert.equal(psql(pgBin, port, `SELECT count(*)::text FROM properties WHERE status = 'approved'`), '2');

    const rollbackSql = read(ROLLBACK).replace(/;\s*$/, '');
    run(`
      BEGIN;
      SELECT set_config('app.country_code', 'UG', true);
      ${rollbackSql};
      COMMIT;
    `);
    assert.equal(psql(pgBin, port, `SELECT count(*)::text FROM properties WHERE status = 'approved'`), '0');
    assert.equal(psql(pgBin, port, `SELECT count(*)::text FROM properties WHERE status = 'hidden'`), '5');
    assert.equal(psql(pgBin, port, `
      SELECT count(*)::text FROM property_moderation_events
      WHERE action = 'june_found_online_restored_agent_phone'
    `), '0');
    assert.equal(psql(pgBin, port, `
      SELECT count(*)::text FROM migration_278_restore_agent_phone_june_backup WHERE rolled_back_at IS NOT NULL
    `), '2');
    assert.equal(psql(pgBin, port, `
      SELECT count(*)::text FROM properties
      WHERE id IN ('${matchPhoneId}', '${matchWaId}')
        AND extra_fields ? 'hide_june_found_online_277'
    `), '2');
  } finally {
    try {
      execFileSync(path.join(pgBin, 'pg_ctl'), ['-D', datadir, '-m', 'fast', 'stop'], { stdio: 'pipe' });
    } catch (_err) {
      // already stopped
    }
    fs.rmSync(datadir, { recursive: true, force: true });
  }
});
