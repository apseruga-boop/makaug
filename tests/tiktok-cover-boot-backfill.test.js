'use strict';

// Once-only guard for the boot-time TikTok cover backfill.
// Database tests use a throwaway local Postgres only:
//   TIKTOK_COVER_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55439/postgres \
//     node --test tests/tiktok-cover-boot-backfill.test.js

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const svc = require('../services/tiktokCoverBootBackfill');

const logger = { lines: [], info(...a) { this.lines.push(a.join(' ')); }, warn(...a) { this.lines.push(a.join(' ')); } };

test('boot job is scheduled 60 seconds later without blocking, and obeys the kill switch', async () => {
  const timers = [];
  let runs = 0;
  const env = { DATABASE_URL: 'postgres://local' };
  const t = svc.scheduleBootBackfill({}, {
    logger, env,
    setTimer(fn, ms) { const timer = { fn, ms, unref() { this.unreferenced = true; } }; timers.push(timer); return timer; },
    run: async () => { runs += 1; return { status: 'completed' }; }
  });
  assert.equal(t.ms, 60000);
  assert.equal(t.unreferenced, true);
  assert.equal(runs, 0);
  t.fn();
  await new Promise((r) => setImmediate(r));
  assert.equal(runs, 1);

  for (const value of ['off', 'false', '0', 'OFF']) {
    assert.equal(svc.scheduleBootBackfill({}, { logger, env: { ...env, TIKTOK_COVER_BOOT_BACKFILL: value } }), null);
  }
  assert.equal(svc.scheduleBootBackfill({}, { logger, env: { ...env, NODE_ENV: 'test' } }), null);
  assert.equal(svc.scheduleBootBackfill({}, { logger, env: {} }), null);
  assert.equal(svc.scheduleBootBackfill({}, { logger, env, countryCode: 'KE' }), null);
  assert.equal(svc.enabled({}), true);
  assert.equal(svc.enabled({ TIKTOK_COVER_BOOT_BACKFILL: 'on' }), true);

  const noDb = { query() { throw new Error('must not query'); } };
  assert.equal((await svc.runBackfill(noDb, { env: { TIKTOK_COVER_BOOT_BACKFILL: 'off' }, logger })).status, 'disabled');
  const server = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  assert.ok(server.includes('\n  scheduleTikTokCoverBackfillRollback();'));
});

test('a completed or rolled-back run is skipped before any listing is read', async () => {
  for (const status of ['completed', 'rolling_back', 'rolled_back']) {
    const queries = [];
    const db = {
      async query(sql) {
        queries.push(sql);
        if (sql.includes('to_regclass')) return { rows: [{ runs: 'r', items: 'i' }] };
        if (sql.startsWith('SELECT status, attempts')) return { rows: [{ status, attempts: 1 }] };
        throw new Error('unexpected query: ' + sql);
      },
      pool: { connect() { throw new Error('must not write'); } }
    };
    const r = await svc.runBackfill(db, {
      env: {}, logger,
      storageReady() { throw new Error('must not check storage'); },
      findSource() { throw new Error('must not fetch'); }
    });
    assert.equal(r.status, 'skipped');
    assert.equal(r.reason, status);
    assert.equal(queries.length, 2);
  }
});

const testUrl = process.env.TIKTOK_COVER_TEST_DATABASE_URL || '';
if (testUrl && !/^postgres(?:ql)?:\/\/[^@]*@(127\.0\.0\.1|localhost)(:\d+)?\//.test(testUrl)) {
  throw new Error('TIKTOK_COVER_TEST_DATABASE_URL must point to a local test database');
}

test('Postgres: backfill, once-only guard, limits and rollback', { skip: !testUrl }, async (t) => {
  const { Pool } = require('pg');
  const schema = 'covertest_' + crypto.randomBytes(6).toString('hex');
  const admin = new Pool({ connectionString: testUrl });
  await admin.query('CREATE SCHEMA ' + schema);
  const pool = new Pool({ connectionString: testUrl, options: '-c search_path=' + schema + ',public', max: 5 });
  const db = { pool, query: (sql, params) => pool.query(sql, params) };
  t.after(async () => {
    await pool.end();
    await admin.query('DROP SCHEMA ' + schema + ' CASCADE');
    await admin.end();
  });

  await db.query('CREATE TABLE properties (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), inquiry_reference text, status text, is_found_online boolean, title text, extra_fields jsonb)');
  await db.query("CREATE TABLE property_images (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), property_id uuid REFERENCES properties(id) ON DELETE CASCADE, url text NOT NULL, is_primary boolean NOT NULL DEFAULT false, sort_order integer NOT NULL DEFAULT 0, slot_key text, room_label text)");

  let n = 0;
  async function listing({ status = 'approved', platform = 'tiktok', image = 'data:image/svg+xml,placeholder' } = {}) {
    n += 1;
    const id = String(7300000000000000000n + BigInt(n));
    const extra = { source_platform: platform, source_url: 'https://www.tiktok.com/@example/video/' + id };
    const p = await db.query(
      'INSERT INTO properties (inquiry_reference,status,is_found_online,title,extra_fields) VALUES ($1,$2,true,$3,$4) RETURNING id::text',
      ['MK-TEST-' + String(n).padStart(3, '0'), status, 'Original title ' + n, JSON.stringify(extra)]
    );
    const pid = p.rows[0].id;
    if (image) {
      await db.query(
        'INSERT INTO property_images (property_id,url,is_primary,sort_order,slot_key,room_label) VALUES ($1,$2,true,0,$3,$4)',
        [pid, image, image.startsWith('data:') ? 'source_evidence_card' : 'source_primary_image', 'Original image']
      );
    }
    return pid;
  }
  async function reset() {
    await db.query('DROP TABLE IF EXISTS tiktok_cover_backfill_items, tiktok_cover_backfill_runs');
    await db.query('TRUNCATE property_images, properties');
  }
  const defaults = {
    env: {}, logger, storageReady: () => true, onChanged() {},
    findSource: async () => ({ coverUrl: 'https://p16.tiktokcdn.com/cover.jpg', kind: 'page' }),
    saveCopy: async (cover, video) => 'https://media.makaug.com/tiktok-covers/' + video.split('/').pop() + '.jpg'
  };
  const run = (extra = {}) => svc.runBackfill(db, { ...defaults, ...extra });
  const imagesOf = async (id) => (await db.query('SELECT id::text,url,is_primary,sort_order,slot_key,room_label FROM property_images WHERE property_id=$1 ORDER BY sort_order', [id])).rows;

  await t.test('adds covers, preserves listings and existing images, skips later boots, and rolls back only its run', async () => {
    await reset();
    const card = await listing();
    const empty = await listing({ image: null });
    const expired = await listing({ image: 'https://p16-common-sign.tiktokcdn-us.com/old.jpg' });
    const existing = await listing({ image: 'https://media.makaug.com/existing.jpg' });
    const outside = await listing({ image: 'https://example.com/real-photo.jpg' });
    const pending = await listing({ status: 'pending' });
    const x = await listing({ platform: 'x' });
    const beforeProps = (await db.query('SELECT * FROM properties ORDER BY id')).rows;
    const before = {};
    for (const id of [card, empty, expired, existing, outside, pending, x]) before[id] = await imagesOf(id);

    const [a, b] = await Promise.all([run(), run()]);
    const statuses = [a.status, b.status].sort();
    // The second instance is either refused while the first runs, or skipped
    // because the first has already finished.
    assert.ok(['busy', 'skipped'].includes(statuses[0]), JSON.stringify([a, b]));
    assert.equal(statuses[1], 'completed', JSON.stringify([a, b]));
    const done = a.status === 'completed' ? a : b;
    assert.deepEqual({ fixed: done.fixed, skipped: done.skipped, failed: done.failed }, { fixed: 3, skipped: 1, failed: 0 });
    const loser = a === done ? b : a;
    assert.equal(loser.fixed, 0);
    assert.equal(done.run_id, 'tiktok-covers-3012');
    assert.ok(logger.lines.some((l) => l.includes('TikTok cover backfill summary run_id=tiktok-covers-3012 status=completed fixed=3 skipped=1 failed=0')));

    for (const id of [card, empty, expired]) {
      const imgs = await imagesOf(id);
      assert.equal(imgs.filter((i) => i.is_primary && i.url.startsWith('https://media.makaug.com/')).length, 1);
      for (const old of before[id]) {
        const now = imgs.find((i) => i.id === old.id);
        assert.deepEqual(now, { ...old, is_primary: false });
      }
    }
    for (const id of [existing, outside, pending, x]) assert.deepEqual(await imagesOf(id), before[id]);
    assert.deepEqual((await db.query('SELECT * FROM properties ORDER BY id')).rows, beforeProps);

    const later = await listing();
    const again = await run({ findSource() { throw new Error('completed run fetched again'); } });
    assert.equal(again.status, 'skipped');
    assert.equal((await imagesOf(later)).length, 1);

    // A separate run must survive this run's rollback.
    const other = await run({ runId: 'another-run', refs: ['MK-TEST-' + String(n).padStart(3, '0')] });
    assert.equal(other.fixed, 1);

    const rolled = await svc.rollbackBackfill(db, { logger, onChanged() {} });
    assert.equal(rolled.status, 'rolled_back');
    assert.equal(rolled.restored, 3);
    for (const id of [card, empty, expired, existing, outside, pending, x]) assert.deepEqual(await imagesOf(id), before[id]);
    assert.equal((await imagesOf(later)).length, 2);
    assert.equal((await svc.rollbackBackfill(db, { logger, onChanged() {} })).status, 'skipped');
    const afterRollback = await run();
    assert.equal(afterRollback.status, 'skipped');
    assert.equal(afterRollback.reason, 'rolled_back');
    assert.deepEqual((await db.query('SELECT * FROM properties WHERE id <> $1 ORDER BY id', [later])).rows, beforeProps);
  });

  await t.test('does not delete or overwrite a photo added while the cover was downloading', async () => {
    await reset();
    const id = await listing();
    const r = await run({
      saveCopy: async () => {
        await db.query("INSERT INTO property_images (property_id,url,is_primary,sort_order) VALUES ($1,'https://media.makaug.com/new-upload.jpg',false,1)", [id]);
        return 'https://media.makaug.com/tiktok-covers/race.jpg';
      }
    });
    assert.equal(r.fixed, 0);
    assert.equal(r.skipped, 1);
    const imgs = await imagesOf(id);
    assert.equal(imgs.length, 2);
    assert.equal(imgs[0].is_primary, true);
    assert.equal(imgs[0].url, 'data:image/svg+xml,placeholder');
  });

  await t.test('rollback started during a run prevents that run from writing afterwards', async () => {
    await reset();
    const id = await listing();
    const before = await imagesOf(id);
    const r = await run({
      concurrency: 1,
      saveCopy: async () => {
        await svc.rollbackBackfill(db, { logger, onChanged() {} });
        return 'https://media.makaug.com/tiktok-covers/late.jpg';
      }
    });
    assert.equal(r.fixed, 0);
    assert.deepEqual(await imagesOf(id), before);
    const state = await db.query('SELECT status FROM tiktok_cover_backfill_runs WHERE run_id=$1', [svc.RUN_ID]);
    assert.equal(state.rows[0].status, 'rolled_back');
  });

  await t.test('limits concurrency and time, then resumes an interrupted run without duplicates', async () => {
    await reset();
    for (let i = 0; i < 6; i++) await listing();
    let active = 0;
    let peak = 0;
    const r = await run({
      budgetMs: 150,
      concurrency: 99,
      findSource: async (video) => {
        active += 1;
        peak = Math.max(peak, active);
        try {
          if (video.endsWith(String(BigInt(7300000000000000000n + BigInt(n))))) await new Promise((res) => setTimeout(res, 250));
          else await new Promise((res) => setTimeout(res, 5));
          return { coverUrl: 'https://p16.tiktokcdn.com/cover.jpg' };
        } finally { active -= 1; }
      }
    });
    assert.ok(peak <= 3, 'peak concurrency ' + peak);
    assert.equal(r.status, 'interrupted');
    assert.equal(r.reason, 'time_limit');
    await new Promise((res) => setTimeout(res, 200));

    const resumed = await run();
    assert.equal(resumed.status, 'completed');
    const total = await db.query("SELECT count(*)::int AS n FROM property_images WHERE url LIKE 'https://media.makaug.com/%'");
    assert.equal(total.rows[0].n, 6);
    assert.equal((await run()).status, 'skipped');
  });

  await t.test('expired lease from a crashed process resumes; an active lease does not', async () => {
    await reset();
    await listing();
    await run({ runId: 'setup-only', saveCopy: async () => 'https://media.makaug.com/setup.jpg' });
    await listing();
    await db.query("INSERT INTO tiktok_cover_backfill_runs(run_id,status,owner,lease_until,attempts) VALUES ($1,'running','crashed',now()+interval '1 minute',1)", [svc.RUN_ID]);
    assert.equal((await run()).status, 'busy');
    await db.query("UPDATE tiktok_cover_backfill_runs SET lease_until=now()-interval '1 second' WHERE run_id=$1", [svc.RUN_ID]);
    const r = await run();
    assert.equal(r.status, 'completed');
    assert.equal(r.fixed, 1);
  });

  await t.test('rollback preserves a primary photo chosen after the backfill', async () => {
    await reset();
    const id = await listing();
    await run();
    await db.query('UPDATE property_images SET is_primary=false WHERE property_id=$1', [id]);
    await db.query("INSERT INTO property_images(property_id,url,is_primary,sort_order) VALUES ($1,'https://media.makaug.com/chosen.jpg',true,5)", [id]);
    const r = await svc.rollbackBackfill(db, { logger, onChanged() {} });
    assert.equal(r.restored, 1);
    const primary = (await imagesOf(id)).filter((i) => i.is_primary);
    assert.deepEqual(primary.map((i) => i.url), ['https://media.makaug.com/chosen.jpg']);
  });
});

test('rollback deployment schedules only the rollback for tiktok-covers-3012', () => {
  const server = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  assert.equal(server.includes('scheduleTikTokCoverBackfill();'), false);
  assert.equal(server.includes('scheduleBootBackfill'), false);
  const start = server.indexOf('function scheduleTikTokCoverBackfillRollback()');
  const end = server.indexOf('function scheduleStartupDataRepairs()', start);
  assert.ok(start > 0 && end > start);
  const body = server.slice(start, end);
  assert.ok(body.includes('rollbackBackfill(db, { runId: RUN_ID, logger })'));
  assert.equal(body.includes('TIKTOK_COVER_BOOT_BACKFILL'), false);
});
