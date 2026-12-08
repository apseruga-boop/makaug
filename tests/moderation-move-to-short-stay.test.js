'use strict';

// 8 Dec 2026: Arthur opened Preview on found-online TikTok rows ("cozy affordable
// stay apartment ... Salama Road") and the Listing type picker only offered
// sale, rent, land, commercial and student. There was no way to move them into
// short stays. The picker now offers "Short-term stay"; saving or approving with
// it moves the row into st_listing (the Short stays queue), pending, and hides
// the properties row. Runs against a throwaway local PostgreSQL only.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const {
  isShortStayListingType,
  patchAsksForShortStay,
  buildStayFromProperty,
  movePropertyToShortStay
} = require('../services/moderationMoveToShortStay');

test('the moderation preview Listing type picker offers Short-term stay', () => {
  const app = read('assets/makaug-app.js');
  const start = app.indexOf('const typeOptions = [\n    ["sale", "For sale"]');
  assert.ok(start > 0, 'found the moderation listing type options');
  const block = app.slice(start, app.indexOf('].map(', start));
  for (const option of ['["sale", "For sale"]', '["rent", "To rent"]', '["land", "Land"]', '["commercial", "Commercial"]', '["student", "Student accommodation"]', '["short_term", "Short-term stay"]']) {
    assert.ok(block.includes(option), `picker has ${option}`);
  }
  assert.ok(app.includes('data-short-stay-move-note="1"'), 'picker explains what Short-term stay does');
  assert.ok(app.includes('if (type === "short_term") return SHORT_STAY_PRICE_PERIOD_OPTIONS;'), 'short stay offers a per-night price period');
});

test('new picker labels are translated in all 8 non-English site languages', () => {
  const note = 'Short-term stay: Save preview changes or Approve moves this listing into the Short stays queue.';
  for (const lang of ['lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
    const phrases = JSON.parse(read(`assets/i18n/site-${lang}.json`)).phrases;
    assert.ok(phrases['Short-term stay'] && phrases['Short-term stay'] !== 'Short-term stay', `${lang} translates Short-term stay`);
    assert.ok(phrases['Per night'], `${lang} translates Per night`);
    const noteKey = Object.keys(phrases).find((key) => key.startsWith(note));
    assert.ok(noteKey && phrases[noteKey], `${lang} translates the Short-term stay note`);
  }
});

test('short-stay type aliases are recognised, other types are not', () => {
  for (const value of ['short_term', 'short-term', 'Short-term stay', 'short stay', 'short_stay']) {
    assert.equal(isShortStayListingType(value), true, value);
  }
  for (const value of ['rent', 'sale', 'land', 'commercial', 'student', '']) {
    assert.equal(isShortStayListingType(value), false, value);
  }
  assert.equal(patchAsksForShortStay({ listing_type: 'short_term' }), true);
  assert.equal(patchAsksForShortStay({ listing_type: 'rent' }), false);
  assert.equal(patchAsksForShortStay({}), false);
});

test('staff save, admin save and approve routes hand a Short-term stay pick to the move', () => {
  for (const file of ['routes/staff.js', 'routes/admin.js', 'routes/properties.js']) {
    const source = read(file);
    assert.ok(source.includes("require('../services/moderationMoveToShortStay')"), `${file} imports the move`);
    assert.ok(source.includes('patchAsksForShortStay('), `${file} checks for the short-stay pick`);
    assert.ok(source.includes('movePropertyToShortStay('), `${file} moves the row`);
  }
});

test('a monthly price is not guessed into a nightly price; a per-night one is kept', () => {
  const monthly = buildStayFromProperty({ id: 'x', title: 'Furnished apartment', description: 'Long stays welcome', price: 1500000, price_period: 'mo' });
  assert.equal(monthly.base_nightly_ugx, 0);
  assert.equal(monthly.extra_fields.price_on_application, true);
  const nightly = buildStayFromProperty({ id: 'x', title: 'Cozy stay', description: 'UGX 120,000 per night', price: 1500000, price_period: 'mo' }, { price: 120000, price_period: 'night' });
  assert.equal(nightly.base_nightly_ugx, 120000);
  assert.equal(nightly.extra_fields.price_on_application, false);
});

const PG_BIN = [
  process.env.LFM_PG_BIN,
  '/workspace/repos/pay-pgbin/node_modules/@embedded-postgres/linux-x64/native/bin',
  '/usr/lib/postgresql/16/bin',
  '/usr/lib/postgresql/17/bin'
].filter(Boolean).find((dir) => fs.existsSync(path.join(dir, 'initdb')) && fs.existsSync(path.join(dir, 'pg_ctl')));

const SOCKET_DIR = process.env.SHORT_STAY_TEST_PG_SOCKET || '';
const PORT = process.env.SHORT_STAY_TEST_PG_PORT || '';

test('a found-online row edited to Short-term stay lands in the short-stay queue and leaves the found-online queue', {
  skip: PG_BIN && SOCKET_DIR && PORT ? false : 'Needs the throwaway PostgreSQL socket (SHORT_STAY_TEST_PG_SOCKET / SHORT_STAY_TEST_PG_PORT).'
}, async () => {
  const { Pool } = require('pg');
  const pool = new Pool({ host: SOCKET_DIR, port: Number(PORT), user: 'postgres', database: process.env.SHORT_STAY_TEST_PG_DB || 'shortstay' });
  const database = { getClient: () => pool.connect() };
  let propertyId;
  try {
    const inserted = await pool.query(
      `INSERT INTO properties (title, description, listing_type, district, area, price, price_period, status, moderation_stage, source, listed_via, bedrooms, extra_fields)
       VALUES ($1, $2, 'rent', 'Kampala', 'Salama Road', 1500000, 'mo', 'pending', 'submitted', 'found_online_property_source_v1', 'found_online', 1, $3::jsonb)
       RETURNING id::text AS id`,
      [
        'Uganda – cozy affordable stay apartment for rent on Salama Road',
        'Cozy affordable stay apartment for rent on Salama Road. Long stays.',
        JSON.stringify({ found_online: true, source_platform: 'tiktok', source_url: 'https://www.tiktok.com/@example/video/1' })
      ]
    );
    propertyId = inserted.rows[0].id;
    await pool.query(
      `INSERT INTO property_images (property_id, url, is_primary, sort_order) VALUES ($1::uuid, 'https://media.makaug.com/test/cover.jpg', true, 0)`,
      [propertyId]
    );

    // The moderator edits the title and picks Short-term stay, per night.
    const moved = await movePropertyToShortStay(database, {
      propertyId,
      patch: { listing_type: 'short_term', title: 'Cozy affordable stay apartment on Salama Road', price: 120000, price_period: 'night' },
      actor: 'moderator'
    });
    assert.equal(moved.moved_to_short_stay, true);
    assert.match(moved.short_stay.reference, /^ST-\d{6}$/);

    // Short-stays queue (GET /api/short-term/staff/queue?stage=submitted).
    const queue = await pool.query(
      `SELECT id::text AS id, title, status, moderation_stage, king_facts_confirmed, base_nightly_ugx, source,
              extra_fields->>'moved_from_property_id' AS moved_from, extra_fields->>'found_online_label' AS label
         FROM st_listing
        WHERE moderation_stage = 'submitted' AND extra_fields->>'moved_from_property_id' = $1`,
      [propertyId]
    );
    assert.equal(queue.rows.length, 1, 'the stay is in the short-stay submitted queue');
    assert.equal(queue.rows[0].status, 'pending');
    assert.equal(queue.rows[0].king_facts_confirmed, false, 'not public until the King confirms');
    assert.equal(Number(queue.rows[0].base_nightly_ugx), 120000);
    assert.equal(queue.rows[0].source, 'imported');
    assert.equal(queue.rows[0].label, 'Found online');
    assert.equal(queue.rows[0].title, 'Cozy affordable stay apartment on Salama Road');

    const media = await pool.query('SELECT url FROM st_listing_media WHERE listing_id::text = $1', [queue.rows[0].id]);
    assert.equal(media.rows.length, 1, 'photo copied to the stay');

    // The original row is hidden, not deleted, and points at the stay.
    const original = await pool.query(
      `SELECT status, moderation_stage, listing_type, extra_fields->>'moved_to_st_listing_id' AS stay_id
         FROM properties WHERE id = $1::uuid`,
      [propertyId]
    );
    assert.equal(original.rows[0].status, 'hidden');
    assert.equal(original.rows[0].listing_type, 'rent', 'properties keeps a type its CHECK allows');
    assert.equal(original.rows[0].stay_id, queue.rows[0].id);

    // Found-online queue filter (pendingReviewWhere) no longer returns it.
    const foundOnline = await pool.query(
      `SELECT COUNT(*)::int AS n FROM properties p
        WHERE p.id = $1::uuid
          AND LOWER(COALESCE(p.status, '')) NOT IN ('approved','live','published','sold','hidden','deleted','rejected','declined','fraud','archived')`,
      [propertyId]
    );
    assert.equal(foundOnline.rows[0].n, 0);

    // Public short-stays filter does not show an unconfirmed stay.
    const publicStays = await pool.query(
      `SELECT COUNT(*)::int AS n FROM st_listing l
        WHERE l.id::text = $1 AND l.moderation_stage = 'approved' AND l.king_facts_confirmed = TRUE`,
      [queue.rows[0].id]
    );
    assert.equal(publicStays.rows[0].n, 0);

    // Saving again is idempotent: no second stay.
    const again = await movePropertyToShortStay(database, { propertyId, patch: { listing_type: 'short_term' }, actor: 'moderator' });
    assert.equal(again.already_moved, true);
    const count = await pool.query(`SELECT COUNT(*)::int AS n FROM st_listing WHERE extra_fields->>'moved_from_property_id' = $1`, [propertyId]);
    assert.equal(count.rows[0].n, 1);
  } finally {
    if (propertyId) {
      await pool.query(`DELETE FROM st_listing WHERE extra_fields->>'moved_from_property_id' = $1`, [propertyId]).catch(() => {});
      await pool.query('DELETE FROM properties WHERE id = $1::uuid', [propertyId]).catch(() => {});
    }
    await pool.end();
  }
});
