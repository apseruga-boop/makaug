
'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  FOUND_ONLINE_SOURCE_DATE_KEYS,
  STALE_LISTING_MAX_AGE_DAYS,
  foundOnlineSourcePostedAt,
  isFoundOnlineListing,
  isStaleFoundOnlineListing,
  listingAgeAt,
  legacyPublicNotStaleFoundOnlineSql,
  listingAgeAtSql,
  publicNotStaleFoundOnlineSql
} = require('../utils/foundOnlineSql');
const { publicLivePropertyStatusSql } = require('../utils/publicInventoryStatus');

const MIGRATION = 'db/migrations/259_hide_listings_older_than_180_days.sql';
const ROLLBACK = 'scripts/rollback-259-hide-listings-older-than-180-days.sql';
const PG_BIN = '/usr/lib/postgresql/17/bin';
const NOW = new Date('2026-11-30T08:15:00Z');

function read(rel) {
  return fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
}

test('migration 259 hides old listings, does not delete, and skips paying or recently confirmed ones', () => {
  const sql = read(MIGRATION);
  const rollback = read(ROLLBACK);
  assert.match(sql, /migration_259_hide_listings_older_than_180_days_backup/);
  assert.match(sql, /status = 'hidden'/);
  assert.match(sql, /INTERVAL '180 days'/);
  assert.match(sql, /source_published_at/);
  assert.match(sql, /first_posted_online_at/);
  assert.match(sql, /paid_until >= \(NOW\(\) AT TIME ZONE 'Africa\/Kampala'\)::date/);
  assert.match(sql, /lister_paid_until/);
  assert.match(sql, /owner_last_edited_at/);
  assert.match(sql, /last_confirmed_at/);
  assert.match(sql, /stale_listing_unpublished/);
  assert.match(sql, /hide_listings_older_than_180_259/);
  assert.doesNotMatch(sql, /DELETE FROM properties/i);
  assert.doesNotMatch(sql, /\b(?:FROM|UPDATE|INSERT INTO) st_listing\b/i);
  // Found-online only: agent/owner/short-stay listings are never targeted.
  assert.match(sql, /found_online_property_source_v1/);
  assert.match(sql, /lower\(coalesce\(p\.listed_via, ''\)\) = 'found_online'/);

  assert.match(rollback, /migration_259_hide_listings_older_than_180_days_backup/);
  assert.match(rollback, /before_status/);
  assert.match(rollback, /rolled_back_at/);
  assert.match(rollback, /stale_listing_unpublished/);
  assert.doesNotMatch(rollback, /DELETE FROM properties/i);
});

test('found-online age uses the original source date when stored, otherwise created_at', () => {
  assert.equal(STALE_LISTING_MAX_AGE_DAYS, 180);
  assert.deepEqual(FOUND_ONLINE_SOURCE_DATE_KEYS[0], 'source_published_at');

  const foundOnline = {
    source: 'found_online_property_source_v1',
    listed_via: 'found_online',
    created_at: '2026-10-01T00:00:00.000Z',
    extra_fields: { source_published_at: '2026-05-14T08:50:22Z' }
  };
  assert.equal(isFoundOnlineListing(foundOnline), true);
  assert.equal(foundOnlineSourcePostedAt(foundOnline).toISOString(), '2026-05-14T08:50:22.000Z');
  assert.equal(listingAgeAt(foundOnline).toISOString(), '2026-05-14T08:50:22.000Z');
  assert.equal(isStaleFoundOnlineListing(foundOnline, NOW), true);

  const recentSource = {
    ...foundOnline,
    extra_fields: { source_published_at: '2026-11-01T00:00:00.000Z' }
  };
  assert.equal(isStaleFoundOnlineListing(recentSource, NOW), false);

  const noSource = {
    source: 'found_online_property_source_v1',
    created_at: '2026-05-24T03:11:04.065Z',
    extra_fields: {}
  };
  assert.equal(listingAgeAt(noSource).toISOString(), '2026-05-24T03:11:04.065Z');
  assert.equal(isStaleFoundOnlineListing(noSource, NOW), true);

  const agentListing = {
    source: 'whatsapp_employee_intake',
    listed_via: 'whatsapp',
    created_at: '2026-05-24T03:11:04.065Z',
    extra_fields: { source_published_at: '2026-01-01T00:00:00.000Z' }
  };
  assert.equal(isFoundOnlineListing(agentListing), false);
  assert.equal(isStaleFoundOnlineListing(agentListing, NOW), false);
  assert.equal(listingAgeAt(agentListing).toISOString(), '2026-05-24T03:11:04.065Z');
});

test('public live inventory SQL keeps found-online listings older than 180 days off the site', () => {
  const sql = publicLivePropertyStatusSql('p');
  const ageSql = listingAgeAtSql('p');
  const notStale = publicNotStaleFoundOnlineSql('p');
  assert.match(sql, /IN \('approved', 'live', 'published'\)/);
  assert.match(sql, /= 'sold' AND p\.sold_at >= NOW\(\) - INTERVAL '7 days'/);
  assert.match(sql, /INTERVAL '180 days'/);
  // Read from the columns migration 290 keeps; the rule they hold is the legacy one.
  assert.match(sql, /NOT p\.is_found_online OR COALESCE\(p\.found_online_posted_at, p\.created_at\)/);
  assert.match(legacyPublicNotStaleFoundOnlineSql('p'), /found_online_property_source_v1/);
  assert.equal(legacyPublicNotStaleFoundOnlineSql('p').includes(ageSql), true);
  assert.match(ageSql, /source_published_at/);
  assert.match(ageSql, /p\.created_at/);
  assert.equal(sql.includes(notStale), true);
});

function pgAvailable() {
  return fs.existsSync(path.join(PG_BIN, 'initdb')) && fs.existsSync(path.join(PG_BIN, 'pg_ctl'));
}

function psql(datadir, port, sql, extraEnv = {}) {
  return execFileSync(path.join(PG_BIN, 'psql'), [
    '-h', '/tmp', '-p', String(port), '-U', 'box', '-d', 'makaug_259',
    '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql
  ], {
    encoding: 'utf8',
    env: { ...process.env, ...extraEnv, PGCLIENTENCODING: 'UTF8' }
  }).trim();
}

test('migration 259 hides stale found-online listings locally and rollback restores them', { skip: !pgAvailable() }, () => {
  const port = 55439;
  const datadir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg259-'));
  const sockargs = ['-D', datadir, '-o', `-p ${port} -k /tmp`, '-w'];
  const initdb = path.join(PG_BIN, 'initdb');
  const pgctl = path.join(PG_BIN, 'pg_ctl');
  execFileSync(initdb, ['-D', datadir, '-A', 'trust', '-U', 'box', '--no-instructions', '-E', 'UTF8'], { stdio: 'pipe' });
  execFileSync(pgctl, ['-l', path.join(datadir, 'pg.log'), ...sockargs, 'start'], { stdio: 'pipe' });
  try {
    execFileSync(path.join(PG_BIN, 'createdb'), ['-h', '/tmp', '-p', String(port), '-U', 'box', 'makaug_259'], { stdio: 'pipe' });
    const schema = `
      CREATE TABLE agents (
        id uuid PRIMARY KEY,
        user_id uuid,
        removed_at timestamptz,
        fee_exempt boolean NOT NULL DEFAULT false,
        paid_until date,
        paid_awaiting_approval_at timestamptz
      );
      CREATE TABLE properties (
        id uuid PRIMARY KEY,
        inquiry_reference text,
        title text NOT NULL DEFAULT 'Fixture',
        description text NOT NULL DEFAULT 'Fixture description',
        lister_name text,
        lister_email text,
        has_public_media boolean NOT NULL DEFAULT true,
        students_welcome boolean NOT NULL DEFAULT false,
        property_type text,
        price_period text,
        listing_type text NOT NULL DEFAULT 'sale',
        status text NOT NULL,
        source text,
        listed_via text,
        extra_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
        agent_id uuid REFERENCES agents(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        approved_at timestamptz,
        last_confirmed_at timestamptz,
        owner_last_edited_at timestamptz,
        lister_paid_until date,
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
    `;
    psql(datadir, port, schema);

    const staleId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1';
    const recentFoId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2';
    const payingId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3';
    const confirmedId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa4';
    const ownerEditedId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5';
    const agentRecentId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa6';
    const noSourceOldId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa7';
    const payingAgentId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1';
    const confirmingAgentId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2';

    psql(datadir, port, `
      INSERT INTO agents (id, user_id, paid_until) VALUES
        ('${payingAgentId}', gen_random_uuid(), (CURRENT_DATE + 10)),
        ('${confirmingAgentId}', gen_random_uuid(), NULL);
      INSERT INTO properties (
        id, inquiry_reference, listing_type, status, source, listed_via, extra_fields,
        agent_id, created_at, updated_at, approved_at, last_confirmed_at, owner_last_edited_at, lister_paid_until
      ) VALUES
        ('${staleId}', 'MK-OLD-SOURCE', 'sale', 'approved', 'found_online_property_source_v1', 'found_online',
          jsonb_build_object('source_published_at', '2026-05-14T08:50:22Z'),
          NULL, '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z', NULL, NULL),
        ('${recentFoId}', 'MK-RECENT-SOURCE', 'rent', 'approved', 'found_online_property_source_v1', 'found_online',
          jsonb_build_object('source_published_at', '2026-11-01T00:00:00Z'),
          NULL, '2026-11-02T00:00:00Z', '2026-11-02T00:00:00Z', '2026-11-02T00:00:00Z', NULL, NULL, NULL),
        ('${payingId}', 'MK-PAYING', 'sale', 'approved', 'found_online_property_source_v1', 'found_online',
          jsonb_build_object('source_published_at', '2026-05-14T08:50:22Z'),
          '${payingAgentId}', '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z', NULL, NULL, NULL),
        ('${confirmedId}', 'MK-CONFIRMED', 'rent', 'approved', 'whatsapp_employee_intake', 'whatsapp',
          '{}'::jsonb,
          '${confirmingAgentId}', '2026-05-20T00:00:00Z', '2026-11-20T00:00:00Z', '2026-05-21T00:00:00Z', '2026-11-20T00:00:00Z', NULL, NULL),
        ('${ownerEditedId}', 'MK-OWNER-EDIT', 'sale', 'approved', 'website', 'website',
          '{}'::jsonb,
          NULL, '2026-05-20T00:00:00Z', '2026-11-15T00:00:00Z', '2026-05-21T00:00:00Z', NULL, '2026-11-15T00:00:00Z', NULL),
        ('${agentRecentId}', 'MK-AGENT-RECENT', 'sale', 'approved', 'broker_dashboard', 'broker_dashboard',
          '{}'::jsonb,
          '${confirmingAgentId}', '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z', NULL, NULL, NULL),
        ('${noSourceOldId}', 'MK-NO-SOURCE-OLD', 'land', 'approved', 'found_online_property_source_v1', 'found_online',
          '{}'::jsonb,
          NULL, '2026-05-24T03:11:04Z', '2026-05-24T03:11:04Z', NULL, NULL, NULL, NULL),
        ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa8', 'MK-OLD-AGENT', 'sale', 'approved', 'whatsapp_employee_intake', 'whatsapp',
          '{}'::jsonb,
          '${confirmingAgentId}', '2026-05-20T00:00:00Z', '2026-05-20T00:00:00Z', '2026-05-21T00:00:00Z', NULL, NULL, NULL),
        ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa9', 'MK-OLD-OWNER', 'rent', 'approved', 'website', 'website',
          '{}'::jsonb,
          NULL, '2026-05-20T00:00:00Z', '2026-05-20T00:00:00Z', '2026-05-21T00:00:00Z', NULL, NULL, NULL);
    `);

    const migrationSql = read(MIGRATION);
    const rollbackSql = read(ROLLBACK);
    const migFile = path.join(datadir, '259.sql');
    const rbFile = path.join(datadir, '259-rollback.sql');
    fs.writeFileSync(migFile, migrationSql);
    fs.writeFileSync(rbFile, rollbackSql);

    const runFile = (file) => execFileSync(path.join(PG_BIN, 'psql'), [
      '-h', '/tmp', '-p', String(port), '-U', 'box', '-d', 'makaug_259',
      '-v', 'ON_ERROR_STOP=1', '-f', file,
      '-c', "SELECT set_config('app.country_code', 'UG', false);"
    ], { encoding: 'utf8' });

    // set_config in -c after -f may run in a different transaction; wrap explicitly
    const runSql = (sql) => execFileSync(path.join(PG_BIN, 'psql'), [
      '-h', '/tmp', '-p', String(port), '-U', 'box', '-d', 'makaug_259',
      '-v', 'ON_ERROR_STOP=1', '-At'
    ], { encoding: 'utf8', input: "BEGIN;\nSELECT set_config('app.country_code', 'UG', true);\n" + sql + "\nCOMMIT;\n" });

    runSql(migrationSql);
    // Public SQL reads the found-online answers migrations 290 and 291 store.
    // 291 commits batch by batch, so it runs outside a transaction.
    runSql(read('db/migrations/290_public_listing_flags.sql'));
    execFileSync(path.join(PG_BIN, 'psql'), [
      '-h', '/tmp', '-p', String(port), '-U', 'box', '-d', 'makaug_259', '-v', 'ON_ERROR_STOP=1', '-At'
    ], { encoding: 'utf8', input: read('db/migrations/291_public_listing_flags_backfill.sql') });

    const statuses = psql(datadir, port, `
      SELECT inquiry_reference || '=' || status
      FROM properties
      ORDER BY inquiry_reference
    `).split('\n');
    assert.deepEqual(statuses, [
      'MK-AGENT-RECENT=approved',
      'MK-CONFIRMED=approved',
      'MK-NO-SOURCE-OLD=hidden',
      'MK-OLD-AGENT=approved',
      'MK-OLD-OWNER=approved',
      'MK-OLD-SOURCE=hidden',
      'MK-OWNER-EDIT=approved',
      'MK-PAYING=approved',
      'MK-RECENT-SOURCE=approved'
    ]);

    const hiddenCount = psql(datadir, port, `
      SELECT count(*)::text FROM migration_259_hide_listings_older_than_180_days_backup
    `);
    assert.equal(hiddenCount, '2');

    const events = psql(datadir, port, `
      SELECT count(*)::text FROM property_moderation_events WHERE action = 'stale_listing_unpublished'
    `);
    assert.equal(events, '2');

    const liveSql = `SELECT count(*)::text FROM properties p WHERE ${publicLivePropertyStatusSql('p')}`;
    const publicLive = psql(datadir, port, liveSql);
    // 7 remain approved, but the paying-agent found-online listing still has
    // an old source date, so the public filter keeps it off search. Agent and
    // owner listings of any age stay visible.
    assert.equal(publicLive, '6');
    assert.equal(psql(datadir, port, `SELECT status FROM properties WHERE inquiry_reference = 'MK-PAYING'`), 'approved');
    assert.equal(psql(datadir, port, `SELECT count(*)::text FROM properties p WHERE inquiry_reference IN ('MK-OLD-AGENT','MK-OLD-OWNER') AND ${publicLivePropertyStatusSql('p')}`), '2');

    // Running the migration again must not hide more rows or rewrite the backup.
    runSql(migrationSql);
    assert.equal(psql(datadir, port, `SELECT count(*)::text FROM migration_259_hide_listings_older_than_180_days_backup`), '2');
    assert.equal(psql(datadir, port, `SELECT count(*)::text FROM properties WHERE status = 'hidden'`), '2');

    runSql(rollbackSql);
    const restored = psql(datadir, port, `
      SELECT inquiry_reference || '=' || status
      FROM properties
      WHERE inquiry_reference IN ('MK-OLD-SOURCE', 'MK-NO-SOURCE-OLD')
      ORDER BY inquiry_reference
    `).split('\n');
    assert.deepEqual(restored, [
      'MK-NO-SOURCE-OLD=approved',
      'MK-OLD-SOURCE=approved'
    ]);
    assert.equal(psql(datadir, port, `SELECT count(*)::text FROM property_moderation_events WHERE action = 'stale_listing_unpublished'`), '0');
    assert.equal(psql(datadir, port, `SELECT count(*)::text FROM migration_259_hide_listings_older_than_180_days_backup WHERE rolled_back_at IS NOT NULL`), '2');
  } finally {
    try {
      execFileSync(pgctl, [...sockargs, '-m', 'fast', 'stop'], { stdio: 'pipe' });
    } catch (_err) {
      // The cluster may already be stopped if init failed after start.
    }
    fs.rmSync(datadir, { recursive: true, force: true });
  }
});
