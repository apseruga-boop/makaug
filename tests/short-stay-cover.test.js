'use strict';
// Covers for short stays with no photo, on a scratch Postgres (PGlite). Nothing is fetched from TikTok and nothing is uploaded.
//   npm i --no-save @electric-sql/pglite && node --test tests/short-stay-cover.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let PGlite = null;
try { ({ PGlite } = require('@electric-sql/pglite')); } catch (_) { /* optional */ }
const cover = require('../services/shortStayCoverService');
const scheduler = require('../services/tiktokCoverScheduler');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/^SET LOCAL .*$/gm, '');
const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function scratch() {
  const pg = new PGlite();
  await pg.exec(`CREATE FUNCTION set_updated_at() RETURNS trigger AS $$ BEGIN NEW.updated_at = NOW(); RETURN NEW; END $$ LANGUAGE plpgsql; CREATE TABLE users (id uuid PRIMARY KEY);`);
  for (const f of ['132_short_term_foundation', '133_short_term_host_acquisition', '151_short_term_utb_licence', '206_short_term_check_in_out', '213_short_term_do_not_message']) await pg.exec(read(`db/migrations/${f}.sql`));
  const wrap = { rows: [] };
  const db = {
    query: async (sql, params = []) => { const r = await pg.query(sql, params); return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length }; },
    pool: { connect: async () => ({ query: async (sql, params = []) => { const r = await pg.query(sql, params); return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length }; }, release() {} }), waitingCount: 0 }
  };
  return { pg, db, wrap };
}
async function stay(pg, n, extra, stage = 'staff_review', photos = 0) {
  await pg.query(`INSERT INTO st_listing (id, reference, slug, title, description, district, area, base_nightly_ugx, host_name, host_phone, status, moderation_stage, extra_fields)
    VALUES ($1,$2,$3,'t','d','Kampala','Kisaasi',100000,'h','0','pending',$4,$5)`, [ID(n), `ST-${n}`, `s-${n}`, stage, JSON.stringify(extra)]);
  for (let i = 0; i < photos; i += 1) await pg.query("INSERT INTO st_listing_media (listing_id, url) VALUES ($1,'https://media.makaug.com/x.jpg')", [ID(n)]);
}

test('picks only waiting or live stays with no photo and a TikTok link or a video of ours', { skip: !PGlite }, async () => {
  const { pg, db } = await scratch();
  await stay(pg, 1, { source_url: 'https://www.tiktok.com/@a/video/7711404404087246100' });
  await stay(pg, 2, { source_url: 'https://www.tiktok.com/@a/video/7711404404087246101' }, 'approved');
  await stay(pg, 3, { source_url: 'https://www.tiktok.com/@a/video/7711404404087246102' }, 'staff_review', 1);
  await stay(pg, 4, { source_url: 'https://www.tiktok.com/@a/video/7711404404087246103' }, 'rejected');
  await stay(pg, 5, { video_urls: ['https://media.makaug.com/whatsapp-employee-intake/video/a.mp4'] }, 'approved');
  await stay(pg, 6, { source_url: 'https://www.youtube.com/watch?v=abcdefghijk' });
  await stay(pg, 7, { source_url: 'https://www.tiktok.com/@a/video/7711404404087246104', stay_cover_status: 'unavailable' });
  await stay(pg, 8, { source_url: 'https://www.tiktok.com/@a/video/7711404404087246105', stay_cover_attempts: 3 });
  await stay(pg, 9, { source_url: 'https://www.tiktok.com/@a/video/7711404404087246106' });
  await pg.query("INSERT INTO st_listing_media (listing_id, url, is_primary) VALUES ($1,'https://p16-sign.tiktokcdn-us.com/c.jpg?x-expires=1', TRUE)", [ID(9)]);
  await stay(pg, 10, { source_url: 'https://www.youtube.com/watch?v=abcdefghijk', video_urls: ['https://media.makaug.com/a.mp4'] }, 'staff_review');
  await pg.query("INSERT INTO st_listing_media (listing_id, url) VALUES ($1,'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg')", [ID(10)]);
  const { rows } = await db.query(cover.selectionQuery(), [20]);
  // ST-9 has only an expired TikTok link, so it is picked; ST-10 has a YouTube thumbnail, so it is not.
  assert.deepEqual(rows.map((r) => r.id).sort(), [ID(1), ID(2), ID(5), ID(9)].sort());
  assert.equal(rows[0].moderation_stage, 'approved', 'live stays first');
});

test('saves our own copy of a TikTok cover as the primary photo, once, and changes nothing else', { skip: !PGlite }, async () => {
  const { pg, db } = await scratch();
  await stay(pg, 1, { source_url: 'https://www.tiktok.com/@a/video/7711404404087246100' });
  const before = (await pg.query('SELECT title, description, base_nightly_ugx, moderation_stage, status, king_facts_confirmed FROM st_listing')).rows[0];
  const deps = {
    findSource: async () => ({ coverUrl: 'https://p16-sign.tiktokcdn-us.com/c.jpg?x-expires=1', kind: 'page', errors: [] }),
    storeRemoteImage: async (url, options) => { assert.ok(options.allowedHosts.includes('tiktokcdn-us.com')); return 'https://media.makaug.com/tiktok-covers/7711404404087246100.jpg'; },
    delayMs: 0
  };
  const row = (await db.query(cover.selectionQuery(), [5])).rows[0];
  const result = await cover.saveCoverForStay(db, row, deps);
  assert.equal(result.status, 'saved');
  const media = (await pg.query('SELECT url, caption, is_primary FROM st_listing_media')).rows;
  assert.deepEqual(media, [{ url: 'https://media.makaug.com/tiktok-covers/7711404404087246100.jpg', caption: cover.COVER_CAPTION, is_primary: true }]);
  const after = (await pg.query('SELECT title, description, base_nightly_ugx, moderation_stage, status, king_facts_confirmed, extra_fields FROM st_listing')).rows[0];
  for (const k of Object.keys(before)) assert.deepEqual(after[k], before[k], k);
  assert.equal(after.extra_fields.stay_cover_status, 'saved');
  // A second run finds nothing to do and adds no second photo.
  assert.equal((await db.query(cover.selectionQuery(), [5])).rows.length, 0);
  const again = await cover.saveCoverForStay(db, row, deps);
  assert.equal(again.status, 'skipped');
  assert.equal((await pg.query('SELECT count(*)::int AS n FROM st_listing_media')).rows[0].n, 1);
});

test('an expired TikTok link stops leading when our own copy is saved', { skip: !PGlite }, async () => {
  const { pg, db } = await scratch();
  await stay(pg, 1, { source_url: 'https://www.tiktok.com/@a/video/7711404404087246100' });
  await pg.query("INSERT INTO st_listing_media (listing_id, url, is_primary) VALUES ($1,'https://p16-sign.tiktokcdn-us.com/c.jpg?x-expires=1', TRUE)", [ID(1)]);
  const deps = {
    findSource: async () => ({ coverUrl: 'https://p16-sign.tiktokcdn-us.com/c2.jpg', kind: 'oembed', errors: [] }),
    storeRemoteImage: async () => 'https://media.makaug.com/tiktok-covers/1.jpg', delayMs: 0
  };
  const row = (await db.query(cover.selectionQuery(), [5])).rows[0];
  assert.equal((await cover.saveCoverForStay(db, row, deps)).status, 'saved');
  const media = (await pg.query('SELECT url, is_primary FROM st_listing_media ORDER BY is_primary DESC')).rows;
  assert.equal(media.length, 2);
  assert.deepEqual(media[0], { url: 'https://media.makaug.com/tiktok-covers/1.jpg', is_primary: true });
  assert.equal(media[1].is_primary, false);
  assert.equal((await db.query(cover.selectionQuery(), [5])).rows.length, 0);
});

test('a stay with a video of ours gets one frame; failures back off and unavailable posts are left alone', { skip: !PGlite }, async () => {
  const { pg, db } = await scratch();
  await stay(pg, 5, { video_urls: ['https://media.makaug.com/whatsapp-employee-intake/video/a.mp4', 'https://media.makaug.com/whatsapp-employee-intake/video/b.mp4'] }, 'approved');
  await stay(pg, 1, { source_url: 'https://www.tiktok.com/@a/video/7711404404087246100' });
  await stay(pg, 2, { source_url: 'https://www.tiktok.com/@a/video/7711404404087246101' });
  const used = [];
  const deps = {
    backfill: { uploadStillAtTimestamp: async (property, videoUrl) => { used.push(videoUrl); return [{ url: 'https://media.makaug.com/staff-video-cover/frame/s/1.jpg' }]; } },
    findSource: async (url) => (url.endsWith('100') ? { coverUrl: '', errors: ['video_page_403'] } : { coverUrl: '', unavailable: 'video_deleted', errors: [] }),
    delayMs: 0
  };
  const summary = await scheduler.tickStayCovers(db, { deps, eventLoopP95Ms: 0 });
  assert.deepEqual({ picked: summary.picked, saved: summary.saved, failed: summary.failed, unavailable: summary.unavailable }, { picked: 3, saved: 1, failed: 1, unavailable: 1 });
  assert.deepEqual(used, ['https://media.makaug.com/whatsapp-employee-intake/video/a.mp4']);
  const rows = (await pg.query("SELECT reference, extra_fields->>'stay_cover_status' s, extra_fields->>'stay_cover_attempts' a FROM st_listing ORDER BY reference")).rows;
  assert.deepEqual(rows, [{ reference: 'ST-1', s: 'failed', a: '1' }, { reference: 'ST-2', s: 'unavailable', a: '1' }, { reference: 'ST-5', s: 'saved', a: null }]);
  // The failed one waits out its back-off; the unavailable one is never retried.
  assert.equal((await db.query(cover.selectionQuery(), [5])).rows.length, 0);
});

test('the staff desk "Needs price" list is every live or waiting stay still on price on request, and empties as prices are filled', { skip: !PGlite }, async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'routes/short-term.js'), 'utf8');
  const sql = (src.match(/const NEEDS_PRICE_SQL = `([\s\S]*?)`;/) || [])[1];
  assert.ok(sql, 'NEEDS_PRICE_SQL is defined');
  assert.match(src, /stage=needs_price|requested === 'needs_price'/);
  const { pg } = await scratch();
  const add = async (n, { stage = 'staff_review', price = 100000, poa = false } = {}) => pg.query(
    `INSERT INTO st_listing (id, reference, slug, title, description, district, area, base_nightly_ugx, host_name, host_phone, status, moderation_stage, extra_fields)
     VALUES ($1,$2,$3,'t','d','Kampala','Kisaasi',$4,'h','0','pending',$5,$6)`, [ID(n), n === 1 ? 'ST-000001' : `ST-${n}`, `s-${n}`, price, stage, JSON.stringify({ price_on_application: poa })]);
  await add(1, { price: 0, poa: true, stage: 'submitted' }); // the test stay is never listed
  await add(2, { price: 0, poa: true, stage: 'approved' }); // live, price on request: listed
  await add(3, { price: 0, poa: true });                    // waiting: listed
  await add(4, { price: 0, poa: true, stage: 'rejected' }); // rejected: not listed
  await add(5, { price: 150000 });                          // priced: not listed
  await add(6, { price: 0, poa: false, stage: 'submitted' }); // no price at all: listed
  const list = async () => (await pg.query(`SELECT l.reference FROM st_listing l WHERE ${sql} ORDER BY l.reference`)).rows.map((r) => r.reference);
  assert.deepEqual(await list(), ['ST-2', 'ST-3', 'ST-6']);
  await pg.query("UPDATE st_listing SET base_nightly_ugx = 180000, extra_fields = '{\"price_on_application\": false}' WHERE reference = 'ST-3'");
  assert.deepEqual(await list(), ['ST-2', 'ST-6']);
});
