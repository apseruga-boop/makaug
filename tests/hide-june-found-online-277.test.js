'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const MIGRATION = 'db/migrations/277_hide_june_found_online.sql';
const ROLLBACK = 'scripts/rollback-277-hide-june-found-online.sql';
const PG_BIN_CANDIDATES = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/bin'];

function read(rel) {
  return fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
}

function findPgBin() {
  return PG_BIN_CANDIDATES.find((dir) => (
    fs.existsSync(path.join(dir, 'initdb')) && fs.existsSync(path.join(dir, 'pg_ctl'))
  )) || null;
}

test('migration 277 hides pre-July found-online listings, does not delete, and keeps exclusions', () => {
  const sql = read(MIGRATION);
  const rollback = read(ROLLBACK);

  assert.match(sql, /migration_277_hide_june_found_online_backup/);
  assert.match(sql, /status = 'hidden'/);
  assert.match(sql, /Dated before July 2026 \(found online\)/);
  assert.match(sql, /DATE '2026-07-01'/);
  assert.match(sql, /Africa\/Kampala/);
  assert.match(sql, /source_published_at/);
  assert.match(sql, /first_posted_online_at/);
  assert.match(sql, /video_published_at/);
  assert.match(sql, /found_online_property_source_v1/);
  assert.match(sql, /lower\(coalesce\(p\.listed_via, ''\)\) = 'found_online'/);
  assert.match(sql, /p\.agent_id IS NULL/);
  assert.match(sql, /agents\.user_id|a\.user_id/);
  assert.match(sql, /marketing_consent_source = 'in_person'/);
  assert.match(sql, /MK-20260620-9F10DD/);
  assert.match(sql, /featured_pinned/);
  assert.match(sql, /<> 'fortune'/);
  assert.match(sql, /june_found_online_unpublished/);
  assert.match(sql, /hide_june_found_online_277/);
  assert.match(sql, /skipped already_recorded/);
  assert.match(sql, /unexpected_count/);
  assert.match(sql, /app\.migration_277_hide_min/);
  assert.match(sql, /, 420\)/);
  assert.match(sql, /, 486\)/);
  assert.doesNotMatch(sql, /DELETE FROM properties/i);
  assert.doesNotMatch(sql, /\b(?:FROM|UPDATE|INSERT INTO) st_listing\b/i);
  const sqlBody = sql.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n');
  assert.doesNotMatch(sqlBody, /first_seen_online_at/);
  assert.doesNotMatch(sqlBody, /added_to_makaug_at/);

  // Public repo: no phone numbers, no in-person-consent ids hardcoded.
  assert.doesNotMatch(sql, /(?:\+|0)?256\d{7,9}/);
  assert.doesNotMatch(sql, /0[7]\d{8}/);
  assert.doesNotMatch(rollback, /(?:\+|0)?256\d{7,9}/);
  assert.doesNotMatch(rollback, /0[7]\d{8}/);

  assert.match(rollback, /migration_277_hide_june_found_online_backup/);
  assert.match(rollback, /before_status/);
  assert.match(rollback, /rolled_back_at/);
  assert.match(rollback, /june_found_online_unpublished/);
  assert.match(rollback, /hide_june_found_online_277/);
  assert.doesNotMatch(rollback, /DELETE FROM properties/i);
  assert.doesNotMatch(rollback, /\b(?:FROM|UPDATE|INSERT INTO) st_listing\b/i);
});

function psql(pgBin, port, sql) {
  return execFileSync(path.join(pgBin, 'psql'), [
    '-h', '/tmp', '-p', String(port), '-U', 'box', '-d', 'makaug_277',
    '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql
  ], {
    encoding: 'utf8',
    env: { ...process.env, PGCLIENTENCODING: 'UTF8' }
  }).trim();
}

test('migration 277 hides in-scope rows locally and rollback restores them', { skip: !findPgBin() }, () => {
  const pgBin = findPgBin();
  const port = 55477;
  const datadir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg277-'));
  const sockargs = ['-D', datadir, '-o', `-p ${port} -k /tmp`, '-w'];
  const initdb = path.join(pgBin, 'initdb');
  const pgctl = path.join(pgBin, 'pg_ctl');
  execFileSync(initdb, ['-D', datadir, '-A', 'trust', '-U', 'box', '--no-instructions', '-E', 'UTF8'], { stdio: 'pipe' });
  execFileSync(pgctl, ['-l', path.join(datadir, 'pg.log'), ...sockargs, 'start'], { stdio: 'pipe' });
  try {
    execFileSync(path.join(pgBin, 'createdb'), ['-h', '/tmp', '-p', String(port), '-U', 'box', 'makaug_277'], { stdio: 'pipe' });
    psql(pgBin, port, `
      CREATE TABLE users (
        id uuid PRIMARY KEY,
        phone text,
        marketing_consent_source text
      );
      CREATE TABLE agents (
        id uuid PRIMARY KEY,
        user_id uuid,
        full_name text,
        removed_at timestamptz
      );
      CREATE TABLE properties (
        id uuid PRIMARY KEY,
        inquiry_reference text,
        listing_type text NOT NULL DEFAULT 'sale',
        status text NOT NULL,
        source text,
        listed_via text,
        extra_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
        agent_id uuid REFERENCES agents(id),
        lister_name text,
        lister_phone text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        featured_until timestamptz,
        sold_at timestamptz,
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
    `);

    const juneId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa01';
    const mayId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa02';
    const julyId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa03';
    const staffId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa04';
    const agentLinkedId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa05';
    const agentUserId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa06';
    const consentId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa07';
    const enquiryId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa08';
    const featuredId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa09';
    const fortuneId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa10';
    const agentRowId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01';
    const agentUserRowId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb02';
    const agentAccountUser = 'cccccccc-cccc-cccc-cccc-cccccccccc01';
    const consentUser = 'cccccccc-cccc-cccc-cccc-cccccccccc02';

    psql(pgBin, port, `
      INSERT INTO users (id, phone, marketing_consent_source) VALUES
        ('${agentAccountUser}', '0700000001', NULL),
        ('${consentUser}', '0700000002', 'in_person');
      INSERT INTO agents (id, user_id, full_name, removed_at) VALUES
        ('${agentRowId}', NULL, 'Linked Agent', NULL),
        ('${agentUserRowId}', '${agentAccountUser}', 'Current Agent', NULL);
      INSERT INTO properties (
        id, inquiry_reference, listing_type, status, source, listed_via, extra_fields,
        agent_id, lister_name, lister_phone, created_at, updated_at
      ) VALUES
        ('${juneId}', 'MK-20260615-HIDE01', 'sale', 'approved', 'found_online_property_source_v1', 'found_online',
          jsonb_build_object('source_published_at', '2026-06-15T10:00:00+03:00'),
          NULL, 'Harvested', '0700000099', '2026-06-16T00:00:00Z', '2026-06-16T00:00:00Z'),
        ('${mayId}', 'MK-20260524-6CD8A5', 'sale', 'approved', 'found_online_property_source_v1', 'found_online',
          '{}'::jsonb,
          NULL, 'Harvested', '0700000098', '2026-05-24T03:11:04Z', '2026-05-24T03:11:04Z'),
        ('${julyId}', 'MK-20260701-KEEP01', 'rent', 'approved', 'found_online_property_source_v1', 'found_online',
          jsonb_build_object('source_published_at', '2026-07-01T00:00:00+03:00'),
          NULL, 'Harvested', '0700000097', '2026-07-01T00:00:00Z', '2026-07-01T00:00:00Z'),
        ('${staffId}', 'MK-20260610-STAFF', 'sale', 'approved', 'whatsapp_employee_intake', 'whatsapp',
          '{}'::jsonb,
          NULL, 'Staff listing', '0700000096', '2026-06-10T00:00:00Z', '2026-06-10T00:00:00Z'),
        ('${agentLinkedId}', 'MK-20260610-AGENT', 'sale', 'approved', 'found_online_property_source_v1', 'found_online',
          jsonb_build_object('source_published_at', '2026-06-10T00:00:00+03:00'),
          '${agentRowId}', 'Linked', '0700000095', '2026-06-10T00:00:00Z', '2026-06-10T00:00:00Z'),
        ('${agentUserId}', 'MK-20260610-AGTUSR', 'sale', 'approved', 'found_online_property_source_v1', 'found_online',
          jsonb_build_object('source_published_at', '2026-06-10T00:00:00+03:00'),
          NULL, 'Current agent lister', '0700000001', '2026-06-10T00:00:00Z', '2026-06-10T00:00:00Z'),
        ('${consentId}', 'MK-20260610-CONSENT', 'land', 'approved', 'found_online_property_source_v1', 'found_online',
          jsonb_build_object('source_published_at', '2026-06-10T00:00:00+03:00'),
          NULL, 'Consent match', '0700000002', '2026-06-10T00:00:00Z', '2026-06-10T00:00:00Z'),
        ('${enquiryId}', 'MK-20260620-9F10DD', 'commercial', 'approved', 'found_online_property_source_v1', 'found_online',
          jsonb_build_object('source_published_at', '2026-06-20T00:00:00+03:00'),
          NULL, 'Enquiry keep', '0700000094', '2026-06-20T00:00:00Z', '2026-06-20T00:00:00Z'),
        ('${featuredId}', 'MK-20260610-FEAT', 'sale', 'approved', 'found_online_property_source_v1', 'found_online',
          jsonb_build_object('source_published_at', '2026-06-10T00:00:00+03:00', 'featured', true),
          NULL, 'Featured', '0700000093', '2026-06-10T00:00:00Z', '2026-06-10T00:00:00Z'),
        ('${fortuneId}', 'MK-20260610-FORT', 'sale', 'approved', 'found_online_property_source_v1', 'found_online',
          jsonb_build_object('source_published_at', '2026-06-10T00:00:00+03:00'),
          NULL, 'Fortune', '0700000092', '2026-06-10T00:00:00Z', '2026-06-10T00:00:00Z');
    `);

    const migrationSql = read(MIGRATION).replace(/;\s*$/, '');
    // Default 420-486 bounds would abort on this fixture. Tests override them.
    const runSql = `
      BEGIN;
      SELECT set_config('app.country_code', 'UG', true);
      SELECT set_config('app.migration_277_hide_min', '2', true);
      SELECT set_config('app.migration_277_hide_max', '2', true);
      ${migrationSql};
      COMMIT;
    `;
    execFileSync(path.join(pgBin, 'psql'), [
      '-h', '/tmp', '-p', String(port), '-U', 'box', '-d', 'makaug_277',
      '-v', 'ON_ERROR_STOP=1', '-f', '-'
    ], { input: runSql, encoding: 'utf8', env: { ...process.env, PGCLIENTENCODING: 'UTF8' } });

    const hidden = psql(pgBin, port, `
      SELECT string_agg(inquiry_reference, ',' ORDER BY inquiry_reference)
      FROM properties WHERE status = 'hidden'
    `);
    assert.equal(hidden, 'MK-20260524-6CD8A5,MK-20260615-HIDE01');
    assert.equal(psql(pgBin, port, `SELECT count(*)::text FROM properties WHERE status = 'approved'`), '8');
    assert.equal(psql(pgBin, port, `SELECT count(*)::text FROM migration_277_hide_june_found_online_backup`), '2');
    assert.equal(psql(pgBin, port, `
      SELECT count(*)::text FROM property_moderation_events WHERE action = 'june_found_online_unpublished'
    `), '2');
    assert.equal(psql(pgBin, port, `
      SELECT moderation_reason FROM properties WHERE id = '${juneId}'
    `), 'Dated before July 2026 (found online)');

    // Idempotent second run leaves the backup and statuses alone.
    execFileSync(path.join(pgBin, 'psql'), [
      '-h', '/tmp', '-p', String(port), '-U', 'box', '-d', 'makaug_277',
      '-v', 'ON_ERROR_STOP=1', '-f', '-'
    ], { input: runSql, encoding: 'utf8', env: { ...process.env, PGCLIENTENCODING: 'UTF8' } });
    assert.equal(psql(pgBin, port, `SELECT count(*)::text FROM migration_277_hide_june_found_online_backup`), '2');
    assert.equal(psql(pgBin, port, `SELECT count(*)::text FROM properties WHERE status = 'hidden'`), '2');

    const rollbackSql = read(ROLLBACK).replace(/;\s*$/, '');
    execFileSync(path.join(pgBin, 'psql'), [
      '-h', '/tmp', '-p', String(port), '-U', 'box', '-d', 'makaug_277',
      '-v', 'ON_ERROR_STOP=1', '-f', '-'
    ], {
      input: `
        BEGIN;
        SELECT set_config('app.country_code', 'UG', true);
        ${rollbackSql};
        COMMIT;
      `,
      encoding: 'utf8',
      env: { ...process.env, PGCLIENTENCODING: 'UTF8' }
    });
    assert.equal(psql(pgBin, port, `SELECT count(*)::text FROM properties WHERE status = 'hidden'`), '0');
    assert.equal(psql(pgBin, port, `SELECT count(*)::text FROM properties WHERE status = 'approved'`), '10');
    assert.equal(psql(pgBin, port, `
      SELECT count(*)::text FROM property_moderation_events WHERE action = 'june_found_online_unpublished'
    `), '0');
    assert.equal(psql(pgBin, port, `
      SELECT count(*)::text FROM migration_277_hide_june_found_online_backup WHERE rolled_back_at IS NOT NULL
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
