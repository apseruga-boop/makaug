'use strict';
// 22 Dec 2026: take the pinned Christmas break notice down from the caller dashboards.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

const MIG = 'db/migrations/303_unpin_christmas_break_notice_2212.sql';
const RB = 'scripts/rollback-303-unpin-christmas-break-notice-2212.sql';

test('migration 303 unpins and acknowledges only the pinned Christmas break notice', () => {
  const sql = read(MIG);
  const body = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  assert.match(sql, /UPDATE staff_notices\s+SET pinned_until = NOW\(\),\s+acknowledged_at = COALESCE\(acknowledged_at, NOW\(\)\)\s+WHERE notice_key = 'pinned:break-2026'\s+AND \(pinned_until > NOW\(\) OR acknowledged_at IS NULL\)/);
  assert.match(sql, /country_not_ug/);
  assert.match(sql, /to_regclass\('public\.staff_notices'\) IS NULL/);
  // Keeps the rows and leaves other notices and the inbox copies alone.
  assert.doesNotMatch(body, /DELETE|DROP|TRUNCATE|team_messages|INSERT INTO staff_notices/i);
  // Runs after the migration that posted the notice.
  const files = fs.readdirSync(path.join(root, 'db', 'migrations')).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(files.indexOf('294_staff_morning_notices_1512.sql') < files.indexOf(path.basename(MIG)));
  assert.equal(files.filter((f) => f.startsWith('303_')).length, 1, 'migration number 303 is unique');
});

test('nothing else posts or re-pins the Christmas break notice', () => {
  const writers = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const rel = path.join(dir, e.name);
      if (e.isDirectory()) { if (dir === '' && ['tests', 'docs', 'reports', 'coverage'].includes(e.name)) continue; walk(rel); }
      else if (/\.(js|sql|mjs|cjs|ts)$/.test(e.name) && read(rel).includes('pinned:break-2026')) writers.push(rel);
    }
  };
  walk('');
  assert.deepEqual(writers.sort(), [
    'db/migrations/294_staff_morning_notices_1512.sql',
    MIG,
    'scripts/rollback-294-staff-morning-notices-1512.sql',
    RB
  ].sort());
  // 294 only inserts (ON CONFLICT DO NOTHING) and runs once via schema_migrations.
  const m294 = read('db/migrations/294_staff_morning_notices_1512.sql');
  assert.doesNotMatch(m294, /UPDATE staff_notices[^;]*pinned_until/);
  assert.match(read('scripts/migrate.js'), /SELECT filename FROM schema_migrations/);
});

test('rollback 303 re-pins until the original end and is not run on deploy', () => {
  const rb = read(RB);
  assert.match(rb, /SET pinned_until = TIMESTAMPTZ '2027-01-03 21:00:00\+00'/);
  assert.match(rb, /DELETE FROM schema_migrations WHERE filename = '303_unpin_christmas_break_notice_2212\.sql'/);
  assert.ok(!fs.readdirSync(path.join(root, 'db', 'migrations')).includes(path.basename(RB)));
});

test('an unpinned, acknowledged notice is no longer returned to the desk', () => {
  const svc = read('services/staffNotices.js');
  assert.match(svc, /OR \(pinned_until IS NOT NULL AND pinned_until > NOW\(\)\)/);
  const desk = read('assets/staff-desk.js');
  assert.match(desk, /!n\.acknowledged_at \|\| n\.pinned/);
});
