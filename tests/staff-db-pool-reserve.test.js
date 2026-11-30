'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../config/database');

test('the eight live connections are split so staff work does not share the public pool', () => {
  const p = db.poolPressure();
  assert.equal(p.pool_max, 8);
  assert.equal(p.public_pool_max, 5);
  assert.equal(p.staff_pool_max, 3);
  assert.equal(db.pool.options.max, 5);
  assert.equal(db.staffPool.options.max, 3);
  assert.ok(p.public_pool_max + p.staff_pool_max <= p.pool_max);
});

test('staff queries use the reserved staff pool, not the public one', async (t) => {
  const realPublic = db.pool.query.bind(db.pool);
  const realStaff = db.staffPool.query.bind(db.staffPool);
  const publicCalls = [];
  const staffCalls = [];
  db.pool.query = (sql) => {
    publicCalls.push(sql);
    return Promise.resolve({ rows: [] });
  };
  db.staffPool.query = (sql) => {
    staffCalls.push(sql);
    return Promise.resolve({ rows: [] });
  };
  t.after(() => {
    db.pool.query = realPublic;
    db.staffPool.query = realStaff;
  });

  await db.query('SELECT public');
  assert.deepEqual(publicCalls, ['SELECT public']);
  assert.deepEqual(staffCalls, []);

  await db.runStaffWork(() => db.query('SELECT staff'));
  assert.deepEqual(publicCalls, ['SELECT public']);
  assert.deepEqual(staffCalls, ['SELECT staff']);
  assert.equal(db.isStaffWork(), false);
});

test('admin and staff route mounts, and staff auth, send work to the reserved pool', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const auth = fs.readFileSync(path.join(__dirname, '..', 'middleware/auth.js'), 'utf8');
  assert.match(server, /function withStaffDb\(req, res, next\)/);
  assert.match(server, /app\.use\('\/api\/admin', withStaffDb, adminRoutes\)/);
  assert.match(server, /app\.use\('\/api\/staff', withStaffDb, staffRoutes\)/);
  assert.match(auth, /function nextOnStaffDb\(next\)/);
  assert.match(auth, /return nextOnStaffDb\(next\)/);
  assert.match(auth, /if \(await hasAdminAccess\(req\)\) return nextOnStaffDb\(next\)/);
});

test('pending-to-pending edits no longer clear the public inventory or staff dashboard caches', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'routes/properties.js'), 'utf8');
  const start = source.indexOf('const cacheReason = `listing_status_');
  assert.ok(start > 0);
  const block = source.slice(start, start + 900);
  assert.match(block, /const statusChanged = String\(current\.status \|\| ''\) !== String\(nextStatus \|\| ''\)/);
  assert.match(block, /if \(statusChanged\) \{/);
  assert.match(block, /clearModerationDecisionCaches\(cacheReason\)/);
  assert.match(block, /invalidatePublicInventoryMetricsCache\(cacheReason\)/);
  assert.match(block, /else if \(wasLive && willBeLive\)/);
  assert.match(block, /clearPublicPropertiesCache\(cacheReason\)/);
});

test('location resolve reuses stale listing counts instead of scanning on every request', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'routes/properties.js'), 'utf8');
  assert.match(source, /PUBLIC_LOCATION_SUGGEST_CACHE_TTL_MS = 5 \* 60 \* 1000/);
  assert.match(source, /if \(cached && !fresh\) \{/);
  assert.match(source, /runBackgroundWork\(\(\) => refreshPublicLocationSuggestionCounts/);
  assert.match(source, /const counts = await loadPublicLocationSuggestionCounts\(\)/);
});

test('the admin review queue waits up to 3 s for a reserved connection, not 900 ms', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'routes/admin.js'), 'utf8');
  assert.match(source, /ADMIN_REVIEW_QUEUE_ACQUIRE_TIMEOUT_MS \|\| 3000/);
  assert.match(source, /acquireTimeoutMs: ADMIN_REVIEW_QUEUE_ACQUIRE_TIMEOUT_MS/);
  assert.match(source, /Number\(extra\.acquireTimeoutMs\) \|\| 900/);
});

test('background work waits up to 10 s when people are already queued', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'config/database.js'), 'utf8');
  assert.match(source, /const deadline = Date\.now\(\) \+ 10000/);
  assert.match(source, /staff_queued: staffPool\.waitingCount/);
});

test('the staff dashboard default cap leaves a reserved connection for review work', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'routes/staff.js'), 'utf8');
  assert.match(source, /STAFF_DASHBOARD_DB_CONCURRENCY \|\| '2'/);
});

test.after(async () => {
  await Promise.all([
    db.pool.end().catch(() => {}),
    db.staffPool.end().catch(() => {}),
    db.backgroundPool.end().catch(() => {})
  ]);
});
