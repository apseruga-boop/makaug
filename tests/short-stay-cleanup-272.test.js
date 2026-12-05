'use strict';
// Migration 272 and its rollback on a scratch Postgres (PGlite, in memory). No live database is touched.
// Skipped when @electric-sql/pglite is not installed (it is not a dependency of the app):
//   npm i --no-save @electric-sql/pglite && node --test tests/short-stay-cleanup-272.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let PGlite = null;
try { ({ PGlite } = require('@electric-sql/pglite')); } catch (_) { /* optional */ }
const { foundOnlineStayPublicRule } = require('../services/shortStayDisplay');
const { usableShortStayPhotoCount } = require('../utils/staffSourceMedia');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/^SET LOCAL .*$/gm, '');

const NUM = (n) => `ST-${String(n).padStart(6, '0')}`;
const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PID = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
const RETURN = [5, 6, 13, 14, 20, 21, 22, 23, 26, 28, 29, 31, 32, 34, 38, 40, 42, 44, 54, 58, 60, 62, 67, 70];
const REJECT = [12, 80, 81, 82, 84];
const FIX = [11, 17, 24, 36, 45, 46, 47, 48, 49, 50, 72, 87, 90, 91, 92, 93, 94, 95, 96, 97, 98];
const LIVE = [7, 9, 30];

async function scratch() {
  const pg = new PGlite();
  await pg.exec(`CREATE FUNCTION set_updated_at() RETURNS trigger AS $$ BEGIN NEW.updated_at = NOW(); RETURN NEW; END $$ LANGUAGE plpgsql;
    CREATE TABLE users (id uuid PRIMARY KEY);
    CREATE TABLE properties (id uuid PRIMARY KEY, inquiry_reference text, status text, moderation_stage text, extra_fields jsonb DEFAULT '{}'::jsonb, updated_at timestamptz DEFAULT now());
    CREATE TABLE short_stay_found_online_208_backup (property_id UUID PRIMARY KEY, inquiry_reference TEXT NOT NULL, st_listing_id UUID, before_status TEXT NOT NULL, before_moderation_stage TEXT, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), rolled_back_at TIMESTAMPTZ);`);
  for (const f of ['132_short_term_foundation', '133_short_term_host_acquisition', '151_short_term_utb_licence', '206_short_term_check_in_out', '213_short_term_do_not_message']) await pg.exec(read(`db/migrations/${f}.sql`));
  await pg.exec("SET app.country_code = 'UG'");
  return pg;
}

async function seedStay(pg, n, { stage = 'staff_review', status = 'pending', price = 0, poa = true, area = 'Kampala', district = 'Kampala', title = `Stay ${n}`, description = `Stay ${n} is a property. The guide price shown in the source is USh 200,000/month. Caption.`, photos = 1, from208 = false } = {}) {
  await pg.query(
    `INSERT INTO st_listing (id, reference, slug, title, description, district, area, base_nightly_ugx, host_name, host_phone, status, moderation_stage, extra_fields)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'Found online','0',$9,$10,$11)`,
    [ID(n), NUM(n), `slug-${n}`, title, description, district, area, price, status, stage,
      JSON.stringify({ price_on_application: poa, source_url: `https://www.tiktok.com/@x/video/${n}`, found_online_label: 'Found online', ...(from208 ? { migration_208: 'true' } : {}) })]
  );
  for (let i = 0; i < photos; i += 1) await pg.query('INSERT INTO st_listing_media (listing_id, url, is_primary, sort_order) VALUES ($1,$2,$3,$4)', [ID(n), `https://media.makaug.com/p/${n}-${i}.jpg`, i === 0, i]);
  await pg.query("INSERT INTO st_listing_moderation_event (listing_id, actor_id, actor_role, action, stage_from, stage_to) VALUES ($1,'m1','moderator','staff:claim','submitted','staff_review')", [ID(n)]);
  if (from208) {
    await pg.query("INSERT INTO properties (id, inquiry_reference, status, moderation_stage, extra_fields) VALUES ($1,$2,'hidden','hidden',$3)", [PID(n), `MK-${n}`, JSON.stringify({ migration_208: 'true', moved_to_st_listing_id: ID(n), moved_to_short_stay_reference: NUM(n), hidden_reason: 'found_online_short_stay_pending_queue', keep: 'me' })]);
    await pg.query("INSERT INTO short_stay_found_online_208_backup (property_id, inquiry_reference, st_listing_id, before_status, before_moderation_stage) VALUES ($1,$2,$3,$4,$5)", [PID(n), `MK-${n}`, ID(n), n % 2 ? 'approved' : 'rejected', 'submitted']);
  }
}

async function seed(pg) {
  for (const n of RETURN) await seedStay(pg, n, { from208: true });
  for (const n of REJECT) await seedStay(pg, n, { from208: n === 12 });
  const fixes = {
    24: { area: 'Kampala' }, 45: { area: 'Muyenga' }, 46: { area: 'Kampala' }, 72: { area: 'Bujjuko', district: 'Wakiso', price: 300000, poa: false },
    11: { price: 200000, poa: false }, 17: { price: 228000, poa: false, area: 'Kololo' }, 92: { price: 150000, poa: false, area: 'Munyonyo' }, 96: { stage: 'submitted', price: 250000, poa: false, area: 'Kira', district: 'Wakiso' },
    98: { title: '1-bed property for sale in Kyanja', area: 'Kyanja' },
    49: { price: 500000, poa: false, area: 'Bwebajja', district: 'Wakiso' }, 90: { price: 190000, poa: false, area: 'Naguru' }, 93: { price: 150000, poa: false, area: 'Najjera', district: 'Wakiso' },
    94: { price: 300000, poa: false, area: 'Ntinda' }, 95: { price: 760000, poa: false, area: 'Kololo' }, 48: { area: 'Kampala' }, 47: { area: 'Kampala' }, 50: { area: 'Ntinda' }
  };
  for (const n of FIX) await seedStay(pg, n, { from208: n < 80, ...(fixes[n] || {}), ...(n >= 90 ? { stage: 'submitted' } : {}) });
  for (const n of LIVE) await seedStay(pg, n, { stage: 'approved', status: 'approved', price: n === 9 ? 0 : 150000, poa: n === 9, from208: true });
  await pg.query("UPDATE st_listing SET king_facts_confirmed = TRUE WHERE moderation_stage = 'approved'");
}

const snapshot = async (pg) => (await pg.query(`SELECT to_jsonb(s) AS s, (SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.id), '[]') FROM st_listing_media m WHERE m.listing_id = s.id) AS media,
  (SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.id), '[]') FROM st_listing_moderation_event e WHERE e.listing_id = s.id) AS ev FROM st_listing s ORDER BY s.reference`)).rows;
const one = async (pg, ref, cols = '*') => (await pg.query(`SELECT ${cols} FROM st_listing WHERE reference = $1`, [ref])).rows[0];

test('272 sends rentals back, rejects junk, fills only stated prices, never approves', { skip: !PGlite }, async () => {
  const pg = await scratch();
  await seed(pg);
  const mig = read('db/migrations/272_short_stay_queue_cleanup.sql');
  await pg.exec(mig);

  // 24 rentals are gone from the stay queue and back in the rentals flow as they were before 208.
  const left = (await pg.query('SELECT reference FROM st_listing WHERE reference = ANY($1)', [RETURN.map(NUM)])).rows;
  assert.equal(left.length, 0);
  const props = (await pg.query('SELECT id, status, moderation_stage, extra_fields FROM properties WHERE id = ANY($1)', [RETURN.map(PID)])).rows;
  assert.equal(props.length, 24);
  for (const p of props) {
    const n = Number(String(p.id).slice(-12));
    assert.equal(p.status, n % 2 ? 'approved' : 'rejected');
    assert.equal(p.moderation_stage, 'submitted');
    assert.equal(p.extra_fields.migration_208, undefined);
    assert.equal(p.extra_fields.moved_to_st_listing_id, undefined);
    assert.equal(p.extra_fields.hidden_reason, undefined);
    assert.equal(p.extra_fields.keep, 'me');
    assert.ok(p.extra_fields.returned_from_short_stays_272);
  }
  assert.equal((await pg.query('SELECT count(*)::int AS n FROM short_stay_found_online_208_backup WHERE rolled_back_at IS NOT NULL')).rows[0].n, 24);

  // Junk is rejected, with the reason and an audit event, and kept.
  for (const n of REJECT) {
    const r = await one(pg, NUM(n));
    assert.equal(r.moderation_stage, 'rejected');
    assert.equal(r.status, 'rejected');
    assert.ok(r.rejection_reason);
    assert.equal(r.king_facts_confirmed, false);
  }

  // Stated prices are filled; nothing is invented.
  const price = async (n) => (await one(pg, NUM(n)));
  assert.equal(Number((await price(24)).base_nightly_ugx), 170000);
  assert.equal((await price(24)).area, 'Kisaasi');
  assert.equal((await price(24)).extra_fields.price_on_application, false);
  assert.equal(Number((await price(45)).base_nightly_ugx), 760000);
  assert.equal(Number((await price(46)).base_nightly_ugx), 80000);
  assert.equal((await price(46)).district, 'Wakiso');
  assert.equal(Number((await price(48)).base_nightly_ugx), 152000);
  assert.equal(Number((await price(92)).base_nightly_ugx), 180000);
  assert.equal((await price(72)).area, 'Kyengera');
  assert.equal((await price(11)).area, 'Bunga');
  assert.equal((await price(98)).title, '1-bedroom apartment for a short stay (Airbnb) in Kyanja');
  for (const n of [36, 47, 50, 87, 91, 97, 98]) {
    const r = await price(n);
    assert.equal(Number(r.base_nightly_ugx), 0, `ST-${n} must not get an invented price`);
    assert.equal(r.extra_fields.price_on_application, true);
  }
  // The misleading monthly guess is gone from every touched stay, and says "per night" only where a price was set.
  for (const n of FIX) assert.doesNotMatch((await price(n)).description, /guide price shown in the source/i);
  assert.match((await price(24)).description, /Price per night stated in the source post: UGX 170,000\./);
  assert.doesNotMatch((await price(36)).description, /Price per night/);

  // Never approves or publishes anything, and a live stay is untouched.
  const stages = (await pg.query("SELECT moderation_stage, count(*)::int AS n FROM st_listing GROUP BY 1 ORDER BY 1")).rows;
  assert.deepEqual(stages, [{ moderation_stage: 'approved', n: 3 }, { moderation_stage: 'rejected', n: 5 }, { moderation_stage: 'staff_review', n: 12 }, { moderation_stage: 'submitted', n: 9 }]);
  assert.equal((await pg.query("SELECT count(*)::int AS n FROM st_listing WHERE moderation_stage <> 'approved' AND king_facts_confirmed")).rows[0].n, 0);
  assert.equal((await price(9)).extra_fields.price_on_application, true);
  assert.match((await price(9)).description, /guide price shown/);

  // Stays that now carry a price and a specific area pass the existing public rule; the others still fail it.
  const rule = async (n) => { const r = await price(n); return foundOnlineStayPublicRule(r); };
  for (const n of [11, 17, 24, 72, 96, 45, 46, 49, 90, 92, 93, 94, 95]) assert.equal((await rule(n)).ok, true, `ST-${n} should pass price and area`);
  for (const n of [36, 47, 50, 87, 91, 97, 98]) assert.equal((await rule(n)).ok, false, `ST-${n} still needs its price`);
  assert.deepEqual((await rule(48)).missing, ['location'], 'ST-48 states a price but only "Kampala", so it still needs an area');
  // ...and photos: those with a media row count.
  assert.ok(usableShortStayPhotoCount({ ...(await price(24)), photo_count: 1 }, [{ url: 'https://media.makaug.com/p/24-0.jpg' }]) > 0);

  // Running it again changes nothing.
  const once = await snapshot(pg);
  await pg.exec(mig);
  assert.deepEqual(await snapshot(pg), once);
  assert.equal((await pg.query('SELECT count(*)::int AS n FROM short_stay_272_backup')).rows[0].n, 24 + 5 + 21);
});

test('272 rollback puts every stay, photo, event and rental back as it was', { skip: !PGlite }, async () => {
  const pg = await scratch();
  await seed(pg);
  const props0 = (await pg.query('SELECT id, status, moderation_stage, extra_fields FROM properties ORDER BY id')).rows;
  const b208 = (await pg.query('SELECT property_id, rolled_back_at FROM short_stay_found_online_208_backup ORDER BY property_id')).rows;
  const before = await snapshot(pg);
  await pg.exec(read('db/migrations/272_short_stay_queue_cleanup.sql'));
  assert.notDeepEqual(await snapshot(pg), before);
  await pg.exec(read('scripts/rollback-272-short-stay-cleanup.sql'));
  const strip = (rows) => rows.map((r) => ({ ...r, s: { ...r.s, updated_at: null } }));
  assert.deepEqual(strip(await snapshot(pg)), strip(before));
  assert.deepEqual((await pg.query('SELECT id, status, moderation_stage, extra_fields FROM properties ORDER BY id')).rows, props0);
  assert.deepEqual((await pg.query('SELECT property_id, rolled_back_at FROM short_stay_found_online_208_backup ORDER BY property_id')).rows, b208);
});

test('272 skips rows that are not what it expects', { skip: !PGlite }, async () => {
  const pg = await scratch();
  await seed(pg);
  // A stay somebody already approved, one whose rental is no longer hidden, and a country other than Uganda.
  await pg.query("UPDATE st_listing SET moderation_stage = 'approved', status = 'approved' WHERE reference = $1", [NUM(5)]);
  await pg.query("UPDATE properties SET status = 'approved' WHERE id = $1", [PID(6)]);
  await pg.query("UPDATE st_listing SET moderation_stage = 'king_review' WHERE reference = $1", [NUM(80)]);
  await pg.exec(read('db/migrations/272_short_stay_queue_cleanup.sql'));
  assert.equal((await one(pg, NUM(5))).moderation_stage, 'approved');
  assert.ok(await one(pg, NUM(6)));
  assert.equal((await one(pg, NUM(80))).moderation_stage, 'king_review');
  const other = await scratch();
  await seed(other);
  await other.exec("SET app.country_code = 'KE'");
  const snap = await snapshot(other);
  await other.exec(read('db/migrations/272_short_stay_queue_cleanup.sql'));
  assert.deepEqual(await snapshot(other), snap);
});
