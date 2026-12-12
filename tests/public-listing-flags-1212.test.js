'use strict';

// 12 Dec 2026: the public listing search kept makaug-postgres at full CPU.
// Every search re-read each live listing's extra_fields (about 25 KB for a
// found-online post) up to seven times to tell whether it was found online
// and how old its post was, and once more with its description to rule out a
// launch test listing. Migrations 290 and 291 store those three answers on
// the row, kept by a trigger, and public SQL reads the columns.
//
// The stored answers must equal the old rules on every row, stay equal after
// writes, and leave updated_at alone. The database test starts its own
// cluster. It never reads DATABASE_URL.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { execFileSync } = require('node:child_process');
const { Client } = require('pg');

const {
  FOUND_ONLINE_SOURCE_DATE_KEYS,
  foundOnlinePropertySql,
  legacyPublicNotStaleFoundOnlineSql,
  publicNotStaleFoundOnlineSql
} = require('../utils/foundOnlineSql');
const {
  launchTestListingSql,
  publicLaunchTestListingFastCondition,
  publicVisibleInventoryWhere
} = require('../services/publicInventoryMetricsService');
const { publicLivePropertyStatusSql } = require('../utils/publicInventoryStatus');
const { migrationRunsOutsideTransaction, splitSqlStatements } = require('../scripts/migrate');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const FLAGS = read('db/migrations/290_public_listing_flags.sql');
const BACKFILL = read('db/migrations/291_public_listing_flags_backfill.sql');
const ROLLBACK = read('scripts/rollback-290-public-listing-flags.sql');

const PG_BIN = [
  process.env.LFM_PG_BIN,
  '/opt/homebrew/opt/postgresql@18/bin',
  '/opt/homebrew/opt/postgresql@16/bin',
  '/usr/lib/postgresql/16/bin',
  '/usr/lib/postgresql/17/bin',
  '/usr/lib/postgresql/18/bin'
].filter(Boolean).find((dir) => fs.existsSync(path.join(dir, 'initdb')) && fs.existsSync(path.join(dir, 'pg_ctl')));

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

test('public SQL reads the stored answers, never extra_fields or the description', () => {
  assert.equal(
    publicNotStaleFoundOnlineSql('p'),
    "(NOT p.is_found_online OR COALESCE(p.found_online_posted_at, p.created_at) >= NOW() - INTERVAL '180 days')"
  );
  assert.equal(publicNotStaleFoundOnlineSql(''), "(NOT is_found_online OR COALESCE(found_online_posted_at, created_at) >= NOW() - INTERVAL '180 days')");
  assert.equal(publicLaunchTestListingFastCondition('p'), 'p.is_launch_test');
  assert.equal(publicLaunchTestListingFastCondition('properties'), 'properties.is_launch_test');
  assert.equal(publicLaunchTestListingFastCondition(''), 'is_launch_test');
  for (const sql of [publicVisibleInventoryWhere('p'), publicLivePropertyStatusSql('p'), publicVisibleInventoryWhere('properties')]) {
    assert.doesNotMatch(sql, /extra_fields|description/);
  }
  // The legacy rules are kept, and are what the columns hold.
  assert.match(legacyPublicNotStaleFoundOnlineSql('p'), /found_online_property_source_v1/);
  assert.match(launchTestListingSql('p'), /p\.extra_fields \?\| ARRAY/);
});

test('migration 290 stores exactly the old rules and 291 fills old rows in batches', () => {
  assert.equal(FLAGS.includes(foundOnlinePropertySql('p')), true, 'found-online rule, word for word');
  assert.equal(FLAGS.includes(`SELECT (${launchTestListingSql('p')}) IS NOT FALSE;`), true, 'test-listing rule, word for word');
  const dates = FOUND_ONLINE_SOURCE_DATE_KEYS.map((key) => `makaug_source_date(p.extra_fields->>'${key}')`).join(',\n    ');
  assert.equal(FLAGS.includes(`COALESCE(\n    ${dates}\n  )`), true, 'source dates in the same order');
  assert.match(FLAGS, /ADD COLUMN IF NOT EXISTS is_found_online boolean NOT NULL DEFAULT false/);
  assert.match(FLAGS, /ADD COLUMN IF NOT EXISTS found_online_posted_at timestamptz/);
  assert.match(FLAGS, /ADD COLUMN IF NOT EXISTS is_launch_test boolean NOT NULL DEFAULT false/);
  assert.match(FLAGS, /BEFORE INSERT OR UPDATE OF title, description, source, listed_via, lister_name, lister_email, inquiry_reference, extra_fields, created_at\n/);
  assert.match(FLAGS, /EXCEPTION WHEN others THEN\n  RETURN NULL;/);
  assert.equal(migrationRunsOutsideTransaction(FLAGS), false);
  assert.doesNotMatch(FLAGS, /UPDATE properties/);

  assert.equal(migrationRunsOutsideTransaction(BACKFILL), true, '291 commits batch by batch');
  assert.match(BACKFILL, /LIMIT 250/);
  assert.match(BACKFILL, /COMMIT;\n  END LOOP;/);
  assert.match(BACKFILL, /DISABLE TRIGGER trg_properties_updated_at/);
  assert.match(BACKFILL, /ENABLE TRIGGER trg_properties_updated_at/);
  assert.match(BACKFILL, /IS DISTINCT FROM computed\.found_online/);
  assert.equal(BACKFILL.includes(`AND NOT ${publicLaunchTestListingFastCondition('')};`), true, 'count index predicate is the live half');
  assert.match(BACKFILL, /CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_properties_public_live_bucket_count_v4/);
  assert.equal(splitSqlStatements(BACKFILL).length, 3, 'backfill, ANALYZE, index');

  assert.match(ROLLBACK, /DROP INDEX IF EXISTS idx_properties_public_live_bucket_count_v4/);
  assert.match(ROLLBACK, /DROP TRIGGER IF EXISTS properties_set_public_flags ON properties/);
  for (const column of ['is_found_online', 'found_online_posted_at', 'is_launch_test']) {
    assert.match(ROLLBACK, new RegExp(`DROP COLUMN IF EXISTS ${column}`));
  }
  // scripts/migrate.js runs files in name order: the backfill after the columns.
  const names = fs.readdirSync(path.join(root, 'db/migrations')).sort();
  assert.ok(names.indexOf('290_public_listing_flags.sql') < names.indexOf('291_public_listing_flags_backfill.sql'));
  assert.ok(names.indexOf('290_public_listing_flags.sql') >= 0);
});

test('stored answers equal the old rules on old and new rows, and updated_at is left alone', {
  skip: PG_BIN ? false : 'Install PostgreSQL or set LFM_PG_BIN for the isolated database test.'
}, async () => {
  const port = await freePort();
  const cluster = fs.mkdtempSync(path.join(os.tmpdir(), 'flags-290-'));
  const data = path.join(cluster, 'data');
  const socket = path.join(cluster, 'sock');
  fs.mkdirSync(socket);
  let client;
  const stop = () => {
    try {
      execFileSync(path.join(PG_BIN, 'pg_ctl'), ['-D', data, '-w', '-t', '20', '-m', 'immediate', 'stop'], { stdio: 'pipe' });
    } catch (_) {}
  };
  try {
    execFileSync(path.join(PG_BIN, 'initdb'), ['-D', data, '--username=flags', '--auth=trust', '--encoding=UTF8', '--no-locale'], { stdio: 'pipe' });
    execFileSync(path.join(PG_BIN, 'pg_ctl'), [
      '-D', data, '-l', path.join(cluster, 'postgres.log'), '-w', '-t', '20',
      '-o', `-h 127.0.0.1 -p ${port} -k '${socket}' -c fsync=off -c synchronous_commit=off -c TimeZone=UTC`,
      'start'
    ], { stdio: 'pipe' });
    client = new Client({ host: '127.0.0.1', port, user: 'flags', database: 'postgres' });
    await client.connect();
    await client.query(`
      CREATE TABLE properties (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        listing_type text NOT NULL DEFAULT 'sale',
        status text NOT NULL DEFAULT 'approved',
        title text NOT NULL DEFAULT 'House for sale',
        description text NOT NULL DEFAULT 'A house.',
        source text NOT NULL DEFAULT 'website',
        listed_via text NOT NULL DEFAULT 'website',
        lister_name text,
        lister_email text,
        inquiry_reference text,
        has_public_media boolean NOT NULL DEFAULT true,
        students_welcome boolean NOT NULL DEFAULT false,
        property_type text,
        price_period text,
        sold_at timestamptz,
        extra_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT '2020-01-01T00:00:00Z'
      );
      CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $fn$
      BEGIN
        NEW.updated_at = NOW();
        RETURN NEW;
      END;
      $fn$;
      CREATE TRIGGER trg_properties_updated_at BEFORE UPDATE ON properties
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
    `);

    const fo = { source: 'found_online_property_source_v1', listed_via: 'found_online' };
    const seed = [
      { ref: 'MK-AGENT', source: 'whatsapp_employee_intake', listed_via: 'whatsapp', extra: { source_caption: 'House in Kira' } },
      { ref: 'MK-FO-NEW', ...fo, extra: { found_online: 'true', source_published_at: new Date(Date.now() - 20 * 86400000).toISOString() } },
      { ref: 'MK-FO-OLD', ...fo, extra: { found_online: 'true', source_published_at: '2026-01-02T08:00:00Z' } },
      { ref: 'MK-FO-FLAG-ONLY', extra: { social_search_candidate: 'yes', first_posted_online_at: '2025-11-01' } },
      { ref: 'MK-FO-BADGE', extra: { source_badge: 'Sourced Online' } },
      { ref: 'MK-FO-NO-DATE', ...fo, extra: {}, created: '2026-03-01T00:00:00Z' },
      { ref: 'MK-FO-SECOND-KEY', ...fo, extra: { video_published_at: new Date(Date.now() - 5 * 86400000).toISOString(), source_posted_at: '2025-01-01' } },
      { ref: 'MK-T-TITLE', title: 'QA TEST - DELETE flat', extra: {} },
      { ref: 'MK-T-DESCRIPTION', description: 'Bright home. MAKAUG TRAINING only.', extra: {} },
      { ref: 'MK-T-FLAG', extra: { is_test: 'Yes' } },
      { ref: 'MK-T-FALSE-FLAG', extra: { is_test: 'false', launch_proof: '' } },
      { ref: 'MK-T-EMAIL', lister_email: 'owner@makaug.invalid', extra: {} },
      { ref: 'QA-123', extra: {} },
      { ref: 'MK-SOLD-RECENT', status: 'sold', sold: new Date(Date.now() - 2 * 86400000).toISOString(), extra: {} },
      { ref: 'MK-PENDING', status: 'pending', extra: {} }
    ];
    async function insert(row) {
      const created = await client.query(
        `INSERT INTO properties (inquiry_reference, title, description, source, listed_via, lister_email, status, sold_at, extra_fields, created_at)
         VALUES ($1, COALESCE($2, 'House for sale'), COALESCE($3, 'A house.'), COALESCE($4, 'website'), COALESCE($5, 'website'), $6,
                 COALESCE($7, 'approved'), $8::timestamptz, $9::jsonb, COALESCE($10::timestamptz, now() - interval '3 days'))
         RETURNING id::text`,
        [row.ref, row.title || null, row.description || null, row.source || null, row.listed_via || null, row.lister_email || null,
          row.status || null, row.sold || null, JSON.stringify(row.extra), row.created || null]
      );
      return created.rows[0].id;
    }
    // Rows saved before 290, as on the live table.
    for (const row of seed) await insert(row);

    await client.query('BEGIN');
    await client.query(FLAGS);
    await client.query('COMMIT');
    // 291 the way scripts/migrate.js runs it: statement by statement, no transaction.
    const runBackfill = async () => {
      for (const statement of splitSqlStatements(BACKFILL)) await client.query(statement);
    };
    await runBackfill();

    const legacyLaunch = launchTestListingSql('p');
    const legacyFound = foundOnlinePropertySql('p');
    // The old SQL cannot read MK-FO-BAD-DATE at all (it fails the query), so it
    // is compared separately below. CASE keeps the old rule off that row.
    async function mismatches() {
      const found = await client.query(`
        SELECT p.inquiry_reference
          FROM properties p
         WHERE CASE WHEN p.inquiry_reference = 'MK-FO-BAD-DATE' THEN false ELSE (
               p.is_found_online IS DISTINCT FROM (${legacyFound})
            OR p.is_launch_test IS DISTINCT FROM ((${legacyLaunch}) IS NOT FALSE)
            OR (${publicNotStaleFoundOnlineSql('p')}) IS DISTINCT FROM (${legacyPublicNotStaleFoundOnlineSql('p')})
         ) END
         ORDER BY 1`);
      return found.rows.map((row) => row.inquiry_reference);
    }
    async function refs(where) {
      const found = await client.query(`SELECT inquiry_reference FROM properties p WHERE ${where} ORDER BY 1`);
      return found.rows.map((row) => row.inquiry_reference);
    }

    assert.deepEqual(await mismatches(), []);
    const flags = await client.query(`
      SELECT inquiry_reference, is_found_online, is_launch_test, found_online_posted_at IS NOT NULL AS dated
        FROM properties ORDER BY 1`);
    const byRef = Object.fromEntries(flags.rows.map((row) => [row.inquiry_reference, row]));
    assert.equal(byRef['MK-FO-FLAG-ONLY'].is_found_online, true);
    assert.equal(byRef['MK-FO-BADGE'].is_found_online, true);
    assert.equal(byRef['MK-FO-NO-DATE'].dated, false);
    assert.equal(byRef['MK-AGENT'].is_found_online, false);
    assert.equal(byRef['MK-AGENT'].dated, false, 'only found-online rows keep a source date');
    for (const ref of ['MK-T-TITLE', 'MK-T-DESCRIPTION', 'MK-T-FLAG', 'MK-T-EMAIL', 'QA-123']) assert.equal(byRef[ref].is_launch_test, true, ref);
    assert.equal(byRef['MK-T-FALSE-FLAG'].is_launch_test, false);
    const untouched = await client.query("SELECT count(*)::int AS n FROM properties WHERE updated_at <> '2020-01-01T00:00:00Z'");
    assert.equal(untouched.rows[0].n, 0, 'the backfill does not touch updated_at');
    const trigger = await client.query("SELECT tgenabled FROM pg_trigger WHERE tgname = 'trg_properties_updated_at'");
    assert.equal(trigger.rows[0].tgenabled, 'O', 'updated_at trigger switched back on');

    // The public filter keeps the same listings as before. MK-FO-OLD,
    // MK-FO-FLAG-ONLY and MK-FO-NO-DATE (no source date, created in March) are
    // older than 180 days.
    const visible = await refs(publicVisibleInventoryWhere('p'));
    assert.deepEqual(visible, ['MK-AGENT', 'MK-FO-BADGE', 'MK-FO-NEW', 'MK-FO-SECOND-KEY', 'MK-SOLD-RECENT', 'MK-T-FALSE-FLAG']);
    const legacyLive = publicLivePropertyStatusSql('p').replace(publicNotStaleFoundOnlineSql('p'), () => legacyPublicNotStaleFoundOnlineSql('p'));
    assert.notEqual(legacyLive, publicLivePropertyStatusSql('p'));
    const legacyVisible = await refs(`${legacyLive} AND NOT ${legacyLaunch} AND p.has_public_media`);
    assert.deepEqual(visible, legacyVisible);

    // Later writes keep the answers in step through the trigger.
    await client.query("UPDATE properties SET extra_fields = extra_fields || '{\"non_public_test\":\"1\"}'::jsonb WHERE inquiry_reference = 'MK-AGENT'");
    await client.query("UPDATE properties SET description = 'Plain description' WHERE inquiry_reference = 'MK-T-DESCRIPTION'");
    await client.query("UPDATE properties SET source = 'found_online_property_source_v1', extra_fields = '{\"source_published_at\":\"2025-02-01\"}'::jsonb WHERE inquiry_reference = 'MK-T-FALSE-FLAG'");
    await client.query("UPDATE properties SET extra_fields = extra_fields - 'social_search_candidate' WHERE inquiry_reference = 'MK-FO-FLAG-ONLY'");
    await client.query("UPDATE properties SET status = 'approved' WHERE inquiry_reference = 'MK-PENDING'");
    await insert({ ref: 'MK-FO-LATER', ...fo, extra: { youtube_source_published_at: new Date(Date.now() - 86400000).toISOString() } });
    await insert({ ref: 'MK-FO-BAD-DATE', ...fo, extra: { source_published_at: '2026-13-45', original_posted_at: new Date(Date.now() - 2 * 86400000).toISOString() } });
    assert.deepEqual((await mismatches()).filter((ref) => ref !== 'MK-FO-BAD-DATE'), []);
    const later = Object.fromEntries((await client.query(`
      SELECT inquiry_reference, is_found_online, is_launch_test, found_online_posted_at FROM properties`)).rows
      .map((row) => [row.inquiry_reference, row]));
    assert.equal(later['MK-AGENT'].is_launch_test, true);
    assert.equal(later['MK-T-DESCRIPTION'].is_launch_test, false);
    assert.equal(later['MK-T-FALSE-FLAG'].is_found_online, true);
    assert.equal(later['MK-FO-FLAG-ONLY'].is_found_online, false);
    // A date that cannot be read is skipped (the old SQL failed the whole search on it).
    assert.notEqual(later['MK-FO-BAD-DATE'].found_online_posted_at, null);
    assert.deepEqual(await refs(publicVisibleInventoryWhere('p')), [
      'MK-FO-BAD-DATE', 'MK-FO-BADGE', 'MK-FO-FLAG-ONLY', 'MK-FO-LATER', 'MK-FO-NEW', 'MK-FO-SECOND-KEY', 'MK-PENDING', 'MK-SOLD-RECENT', 'MK-T-DESCRIPTION'
    ]);

    // Running 291 again rewrites nothing.
    const before = await client.query('SELECT sum(xmin::text::bigint)::text AS x FROM properties');
    await runBackfill();
    const after = await client.query('SELECT sum(xmin::text::bigint)::text AS x FROM properties');
    assert.equal(after.rows[0].x, before.rows[0].x);

    // Rollback removes the columns, the trigger and the index.
    await client.query('BEGIN');
    await client.query(ROLLBACK);
    await client.query('COMMIT');
    const left = await client.query(`
      SELECT (SELECT count(*)::int FROM information_schema.columns WHERE table_name = 'properties'
                AND column_name IN ('is_found_online', 'found_online_posted_at', 'is_launch_test')) AS columns,
             (SELECT count(*)::int FROM pg_trigger WHERE tgname = 'properties_set_public_flags') AS triggers,
             (SELECT count(*)::int FROM pg_class WHERE relname = 'idx_properties_public_live_bucket_count_v4') AS indexes`);
    assert.deepEqual(left.rows[0], { columns: 0, triggers: 0, indexes: 0 });
  } finally {
    if (client) await client.end().catch(() => {});
    stop();
    fs.rmSync(cluster, { recursive: true, force: true });
  }
});
