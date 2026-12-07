'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const MIGRATION = 'db/migrations/279_verify_doreen_payment.sql';
const ROLLBACK = 'scripts/rollback-279-verify-doreen-payment.sql';
const ENTRY_ID = '6aa78a4f-8c81-416a-b637-f554756ef863';
const OTHER_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const KING_ID = '00000000-0000-4000-a000-000000000001';
const PG_BIN_CANDIDATES = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/bin'];

function read(rel) {
  return fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
}

function findPgBin() {
  const extras = process.env.PG_BIN ? [process.env.PG_BIN] : [];
  return [...extras, ...PG_BIN_CANDIDATES].find((dir) => (
    fs.existsSync(path.join(dir, 'initdb')) && fs.existsSync(path.join(dir, 'pg_ctl'))
  )) || null;
}

function sqlBody(sql) {
  return sql.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n');
}

test('migration 279 verifies one revenue entry and has a rollback', () => {
  const sql = read(MIGRATION);
  const rollback = read(ROLLBACK);
  const body = sqlBody(sql);
  const rollbackBody = sqlBody(rollback);

  assert.match(sql, /migration_279_verify_doreen_payment_backup/);
  assert.match(sql, /scripts\/rollback-279-verify-doreen-payment\.sql/);
  assert.match(sql, new RegExp(`WHERE e\\.id = v_entry_id`));
  assert.match(sql, /AND e\.verified_at IS NULL/);
  assert.match(sql, /AND e\.voided_at IS NULL/);
  assert.match(sql, new RegExp(`'${ENTRY_ID}'`));
  assert.match(sql, /verified_status = 'verified'/);
  assert.match(sql, /verification_source = 'manual'/);
  assert.match(sql, /verified_at = now\(\)/);
  assert.match(sql, /2026-12-06 18:10 Europe\/London/);
  assert.match(sql, /MKPRTAWT/);
  assert.match(sql, /info@makaug\.com/);
  assert.match(sql, /super_admin/);
  assert.match(sql, /POST \/revenue\/entries\/:id\/verify/);
  assert.match(sql, /unexpected_count/);
  assert.match(sql, /skipped already_recorded/);
  assert.match(sql, /skipped country_not_ug/);
  assert.match(sql, /missing_king_account/);
  assert.doesNotMatch(sql, /UPDATE pay_links/i);
  assert.doesNotMatch(sql, /UPDATE properties/i);
  assert.doesNotMatch(sql, /UPDATE payment_claims/i);
  assert.doesNotMatch(body, /(?:\+|0)?256\d{7,9}/);
  assert.doesNotMatch(body, /0[7]\d{8}/);

  assert.match(rollback, /migration_279_verify_doreen_payment_backup/);
  assert.match(rollback, /before_row/);
  assert.match(rollback, /after_row/);
  assert.match(rollback, /rolled_back_at/);
  assert.doesNotMatch(rollback, /UPDATE pay_links/i);
  assert.doesNotMatch(rollback, /UPDATE properties/i);
  assert.doesNotMatch(rollbackBody, /(?:\+|0)?256\d{7,9}/);
  assert.doesNotMatch(rollbackBody, /0[7]\d{8}/);
});

function tool(pgBin, name) {
  const inBin = path.join(pgBin, name);
  if (fs.existsSync(inBin)) return inBin;
  if (name === 'psql' && fs.existsSync('/usr/bin/psql')) return '/usr/bin/psql';
  return inBin;
}

function psql(pgBin, port, sql, database = 'makaug_279') {
  return execFileSync(tool(pgBin, 'psql'), [
    '-h', '/tmp', '-p', String(port), '-U', 'box', '-d', database,
    '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql
  ], {
    encoding: 'utf8',
    env: { ...process.env, PGCLIENTENCODING: 'UTF8' }
  }).trim();
}

function createDb(pgBin, port, name) {
  const createdbBin = path.join(pgBin, 'createdb');
  if (fs.existsSync(createdbBin)) {
    execFileSync(createdbBin, ['-h', '/tmp', '-p', String(port), '-U', 'box', name], { stdio: 'pipe' });
    return;
  }
  psql(pgBin, port, `CREATE DATABASE ${name}`, 'postgres');
}

function runSqlFile(pgBin, port, fileSql, country = 'UG') {
  const wrapped = `
    BEGIN;
    SELECT set_config('app.country_code', '${country}', true);
    ${fileSql}
    COMMIT;
  `;
  return execFileSync(tool(pgBin, 'psql'), [
    '-h', '/tmp', '-p', String(port), '-U', 'box', '-d', 'makaug_279',
    '-v', 'ON_ERROR_STOP=1', '-At'
  ], {
    encoding: 'utf8',
    input: wrapped,
    env: { ...process.env, PGCLIENTENCODING: 'UTF8' }
  }).trim();
}

const SCHEMA = `
CREATE TABLE users (
  id uuid PRIMARY KEY,
  email text,
  role text
);
CREATE TABLE revenue_entries (
  id uuid PRIMARY KEY,
  direction text NOT NULL,
  kind text NOT NULL,
  amount_ugx bigint NOT NULL,
  account_key text,
  method text,
  reference text,
  paid_at timestamptz,
  period_start date,
  period_end date,
  payer_name text,
  note text,
  recorded_by text,
  recorded_at timestamptz,
  verified_status text NOT NULL DEFAULT 'unverified',
  verified_by text,
  verified_at timestamptz,
  verification_source text,
  sms_id uuid,
  voided_at timestamptz,
  void_reason text,
  claim_id uuid
);
INSERT INTO users (id, email, role) VALUES
  ('${KING_ID}', 'info@makaug.com', 'super_admin');
INSERT INTO revenue_entries (
  id, direction, kind, amount_ugx, account_key, method, reference,
  paid_at, period_start, period_end, payer_name, note, recorded_by,
  recorded_at, verified_status
) VALUES (
  '${ENTRY_ID}', 'in', 'agent_subscription', 50000, 'mtn_momopay', 'mtn_momopay',
  '45659457213', '2026-12-06', '2026-12-06', '2027-01-05', 'Doreen Nansereko',
  NULL, '${KING_ID}', '2026-12-06 18:10:07.952413+00', 'unverified'
), (
  '${OTHER_ID}', 'in', 'agent_subscription', 50000, 'mtn_momopay', 'mtn_momopay',
  'OTHER-REF', '2026-12-01', '2026-12-01', '2026-12-31', 'Other',
  NULL, '${KING_ID}', '2026-12-01 10:00:00+00', 'unverified'
);
`;

test('migration 279 verifies the one entry locally and rollback restores it', { skip: !findPgBin() }, () => {
  const pgBin = findPgBin();
  const port = 55479;
  const datadir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg279-'));
  const sockargs = ['-D', datadir, '-o', `-p ${port} -k /tmp`, '-w'];
  execFileSync(path.join(pgBin, 'initdb'), ['-D', datadir, '-A', 'trust', '-U', 'box', '--no-instructions', '-E', 'UTF8'], { stdio: 'pipe' });
  execFileSync(path.join(pgBin, 'pg_ctl'), ['-l', path.join(datadir, 'pg.log'), ...sockargs, 'start'], { stdio: 'pipe' });
  try {
    createDb(pgBin, port, 'makaug_279');
    psql(pgBin, port, SCHEMA);

    let failed = false;
    try {
      runSqlFile(pgBin, port, read(MIGRATION), 'ZA');
    } catch (error) {
      failed = true;
      throw error;
    }
    assert.equal(failed, false);
    assert.equal(psql(pgBin, port, `SELECT verified_status FROM revenue_entries WHERE id = '${ENTRY_ID}'`), 'unverified');
    assert.equal(psql(pgBin, port, 'SELECT count(*) FROM migration_279_verify_doreen_payment_backup'), '0');

    runSqlFile(pgBin, port, read(MIGRATION), 'UG');
    const after = psql(pgBin, port, `
      SELECT concat_ws('|',
        verified_status,
        verified_by,
        verification_source,
        CASE WHEN verified_at IS NOT NULL THEN 'set' ELSE 'null' END,
        note,
        (SELECT count(*)::text FROM revenue_entries WHERE verified_status = 'verified'),
        (SELECT verified_status FROM revenue_entries WHERE id = '${OTHER_ID}')
      )
      FROM revenue_entries WHERE id = '${ENTRY_ID}'
    `);
    assert.match(after, new RegExp(`^verified\\|${KING_ID}\\|manual\\|set\\|Verified by Arthur\\. Pay link MKPRTAWT was marked paid at 2026-12-06 18:10 Europe/London\\.\\|1\\|unverified$`));

    // A second run is a no-op once the backup has rows.
    const statusBefore = psql(pgBin, port, `SELECT verified_at::text FROM revenue_entries WHERE id = '${ENTRY_ID}'`);
    runSqlFile(pgBin, port, read(MIGRATION), 'UG');
    const statusAfter = psql(pgBin, port, `SELECT verified_at::text FROM revenue_entries WHERE id = '${ENTRY_ID}'`);
    assert.equal(statusAfter, statusBefore);

    runSqlFile(pgBin, port, read(ROLLBACK), 'UG');
    const rolled = psql(pgBin, port, `
      SELECT concat_ws('|',
        verified_status,
        COALESCE(verified_by, 'null'),
        COALESCE(verified_at::text, 'null'),
        COALESCE(verification_source, 'null'),
        COALESCE(note, 'null'),
        (SELECT CASE WHEN rolled_back_at IS NULL THEN 'open' ELSE 'rolled' END FROM migration_279_verify_doreen_payment_backup WHERE entry_id = '${ENTRY_ID}'),
        (SELECT verified_status FROM revenue_entries WHERE id = '${OTHER_ID}')
      )
      FROM revenue_entries WHERE id = '${ENTRY_ID}'
    `);
    assert.equal(rolled, 'unverified|null|null|null|null|rolled|unverified');
  } finally {
    try {
      execFileSync(path.join(pgBin, 'pg_ctl'), [...sockargs, '-m', 'immediate', 'stop'], { stdio: 'pipe' });
    } catch (_error) {
      // The test still reports the earlier failure if start or SQL failed.
    }
    fs.rmSync(datadir, { recursive: true, force: true });
  }
});

test('migration 279 aborts when the King account is missing', { skip: !findPgBin() }, () => {
  const pgBin = findPgBin();
  const port = 55480;
  const datadir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg279-noking-'));
  const sockargs = ['-D', datadir, '-o', `-p ${port} -k /tmp`, '-w'];
  execFileSync(path.join(pgBin, 'initdb'), ['-D', datadir, '-A', 'trust', '-U', 'box', '--no-instructions', '-E', 'UTF8'], { stdio: 'pipe' });
  execFileSync(path.join(pgBin, 'pg_ctl'), ['-l', path.join(datadir, 'pg.log'), ...sockargs, 'start'], { stdio: 'pipe' });
  try {
    createDb(pgBin, port, 'makaug_279');
    psql(pgBin, port, SCHEMA.replace(
      `INSERT INTO users (id, email, role) VALUES\n  ('${KING_ID}', 'info@makaug.com', 'super_admin');`,
      'SELECT 1;'
    ));
    let message = '';
    try {
      runSqlFile(pgBin, port, read(MIGRATION), 'UG');
    } catch (error) {
      message = String(error.stderr || error.stdout || error.message || error);
    }
    assert.match(message, /missing_king_account/);
    assert.equal(psql(pgBin, port, `SELECT verified_status FROM revenue_entries WHERE id = '${ENTRY_ID}'`), 'unverified');
  } finally {
    try {
      execFileSync(path.join(pgBin, 'pg_ctl'), [...sockargs, '-m', 'immediate', 'stop'], { stdio: 'pipe' });
    } catch (_error) {
      // Ignore stop errors.
    }
    fs.rmSync(datadir, { recursive: true, force: true });
  }
});
