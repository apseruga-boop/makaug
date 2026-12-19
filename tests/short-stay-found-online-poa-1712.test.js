'use strict';

// Found-online short stays with no price (Arthur, 17 Dec 2026): a stay with
// no price or cost goes live as Price upon application (POA), found-online
// stays included. Fisher could not approve ST-000091 and ST-000098 because
// Approve answered "A stay found online needs a price and a specific location
// before it can go live." A specific location and at least one usable photo
// are still required.
//
// The database parts run on a scratch Postgres only when SHORT_STAY_TEST_PG is set, e.g.
//   SHORT_STAY_TEST_PG="host=/tmp port=55432 user=postgres dbname=poa1712" node --test tests/short-stay-found-online-poa-1712.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const moderation = require('../services/shortTermModerationService');
const shortTerm = require('../services/shortTermService');
const { buildFoundOnlineShortStayRecord } = require('../services/foundOnlineShortStayIntake');

// ---------------------------------------------------------------- source rules

test('Approve no longer refuses a found-online stay just because it has no price', () => {
  const src = read('services/shortTermModerationService.js');
  assert.doesNotMatch(src, /Found-online stays cannot go live as POA/);
  assert.doesNotMatch(src, /needs a price and a specific location/);
  assert.equal((src.match(/assertFoundOnlinePublicRule\(listing\);/g) || []).length, 2, 'staff and King approval both still check the location');
  assert.match(src, /A stay found online needs a specific location before it can go live\./);
});

test('the review sheet tells moderators a found-online stay with no price goes live as POA', () => {
  const desk = read('assets/short-term-admin.js');
  assert.match(desk, /data-st-found-online-poa-note/);
  assert.match(desk, /leave "Per night" blank and it goes live as Price upon application \(POA\)/);
});

test('the importer no longer marks a found-online stay with no price as not publishable', () => {
  const noPrice = buildFoundOnlineShortStayRecord({ title: 'Apartment', description: 'Lovely apartment, call for price', district: 'Kampala', area: 'Kololo', beds: 2 });
  assert.doesNotMatch(noPrice.moderation_notes, /Not publishable/);
  assert.match(noPrice.moderation_notes, /Price upon application \(POA\)/);
  const noPlace = buildFoundOnlineShortStayRecord({ title: 'Apartment', description: 'Lovely apartment, call for price', district: 'Kampala', area: '', beds: 2 });
  assert.match(noPlace.moderation_notes, /Not publishable until it has: location\./);
  assert.equal(noPlace.status, 'pending');
});

// ---------------------------------------------------------------- public rendering

test('a found-online POA stay is shown to the public as POA on the list and the detail page', () => {
  const row = {
    id: '00000000-0000-4000-8000-000000000091', reference: 'ST-TEST091', slug: 'test-stay-st-test091',
    title: 'Apartment in Nakasero', description: 'Furnished apartment in Nakasero, Kampala, available as a short stay. Contact for the nightly rate.',
    district: 'Kampala', area: 'Nakasero', bedrooms: 1, max_guests: 2, base_nightly_ugx: 0,
    source: 'imported', extra_fields: { found_online_label: 'Found online', price_on_application: true }, media: []
  };
  const listing = shortTerm.normalizeShortTermListing(row);
  assert.equal(listing.nightly_display, 'POA');
  assert.equal(listing.price_on_application, true);
  assert.equal(listing.nightly_ugx, null);
  // Blank price without the flag is POA too.
  const blank = shortTerm.normalizeShortTermListing({ ...row, extra_fields: { found_online_label: 'Found online' } });
  assert.equal(blank.nightly_display, 'POA');
});

// ---------------------------------------------------------------- database

const pgConn = process.env.SHORT_STAY_TEST_PG;

test('scratch DB: found-online POA stays can be approved; location and photo rules still hold', { skip: !pgConn }, async (t) => {
  const { Pool } = require('pg');
  const pool = new Pool({});
  if (pgConn.includes('=')) {
    const cfg = {};
    for (const part of pgConn.split(/\s+/)) { const [k, v] = part.split('='); cfg[k] = v; }
    pool.options.host = cfg.host; pool.options.port = Number(cfg.port); pool.options.user = cfg.user; pool.options.database = cfg.dbname;
  } else {
    pool.options.connectionString = pgConn;
  }
  const db = { query: (...a) => pool.query(...a), getClient: () => pool.connect() };
  const ids = [];
  t.after(async () => {
    for (const id of ids) await pool.query('DELETE FROM st_listing WHERE id = $1', [id]);
    await pool.end();
  });

  const cover = 'https://media.makaug.com/tiktok-covers/example-cover.jpg';
  let n = 0;
  async function seed({ area = 'Nakasero', price = 0, poa = true, media = [cover], stage = 'submitted', description } = {}) {
    n += 1;
    const ref = `ST-TPOA${String(n).padStart(3, '0')}`;
    const r = await pool.query(
      `INSERT INTO st_listing (reference, slug, title, description, district, area, base_nightly_ugx, host_name, host_phone, status, moderation_stage, source, extra_fields)
       VALUES ($1, $2, 'Test apartment in Nakasero', $3, 'Kampala', $4, $5, 'Found online', '0', 'pending', $6, 'imported', $7::jsonb)
       RETURNING id`,
      [ref, `test-${ref.toLowerCase()}-${Date.now()}`,
        description || 'Furnished apartment available as a short stay. Contact for the nightly rate.',
        area, price, stage, JSON.stringify({ found_online_label: 'Found online', price_on_application: poa })]
    );
    const id = r.rows[0].id;
    ids.push(id);
    for (const url of media) await pool.query('INSERT INTO st_listing_media (listing_id, url, is_primary) VALUES ($1, $2, TRUE)', [id, url]);
    return id;
  }
  const approve = (id) => moderation.applyStaffDecision(db, id, { action: 'approve', actor: { userId: 'test', role: 'moderator' } });
  const stageOf = async (id) => (await pool.query('SELECT moderation_stage, status, base_nightly_ugx, extra_fields, area, district FROM st_listing WHERE id = $1', [id])).rows[0];

  await t.test('a found-online stay with a specific area, a photo and no price (POA) is approved', async () => {
    const id = await seed({});
    const out = await approve(id);
    assert.equal(out.moderation_stage, 'approved');
    const row = await stageOf(id);
    assert.equal(row.status, 'approved');
    assert.equal(Number(row.base_nightly_ugx), 0);
    assert.equal(row.extra_fields.price_on_application, true);
    const listing = shortTerm.normalizeShortTermListing({ ...(await pool.query('SELECT * FROM st_listing WHERE id = $1', [id])).rows[0], media: [{ url: cover, is_primary: true }] });
    assert.equal(listing.nightly_display, 'POA', 'the public listing shows POA');
  });

  await t.test('a found-online stay with a blank price and no POA flag is approved too', async () => {
    const id = await seed({ poa: false, price: 0 });
    assert.equal((await approve(id)).moderation_stage, 'approved');
  });

  await t.test('a found-online stay with a price is still approved as before', async () => {
    const id = await seed({ poa: false, price: 250000 });
    assert.equal((await approve(id)).moderation_stage, 'approved');
  });

  await t.test('a found-online POA stay with a photo Approve still refuses when it has no specific area', async () => {
    for (const area of ['Kampala', '', 'Uganda']) {
      const id = await seed({ area });
      await assert.rejects(approve(id), (err) => {
        assert.equal(err.status, 400);
        assert.match(err.message, /specific location/);
        assert.doesNotMatch([err.message, ...(err.details || [])].join(' '), /cannot go live as POA/);
        return true;
      }, `area ${JSON.stringify(area)}`);
      assert.notEqual((await stageOf(id)).moderation_stage, 'approved');
    }
  });

  await t.test('a found-online POA stay with a specific area is still refused without a usable photo', async () => {
    const id = await seed({ media: [] });
    await assert.rejects(approve(id), /no photos/);
    const expired = await seed({ media: ['https://p16-sign.tiktokcdn.com/expired.jpeg?x-expires=1'] });
    await assert.rejects(approve(expired), /no photos/);
    assert.notEqual((await stageOf(id)).moderation_stage, 'approved');
  });

  await t.test('King approval follows the same rule', async () => {
    const checklist = {
      required_listing_fields: true, contact_details_verified: true, right_to_let_confirmed: true,
      identity_checked: true, photos_present: true, photos_match_property: true, location_verified: true,
      pricing_checked: true, house_rules_and_terms: true, availability_published: true, duplicate_checked: true
    };
    const king = (id) => moderation.applyKingDecision(db, id, { action: 'approve', checklist, factsConfirmed: true, actor: { userId: 'king', role: 'king' } });
    const ok = await seed({ stage: 'king_review' });
    assert.equal((await king(ok)).moderation_stage, 'approved');
    const noPlace = await seed({ stage: 'king_review', area: 'Kampala' });
    await assert.rejects(king(noPlace), /specific location/);
    const noPhoto = await seed({ stage: 'king_review', media: [] });
    await assert.rejects(king(noPhoto), /no photos/);
  });
});
