'use strict';

/**
 * The WhatsApp chats of the morning of 9 Dec 2026, and what they taught.
 *
 * - A new agent sent four photos with "Plot for sale masanafu 40m". Masanafu
 *   was not in the place catalogue, so he was asked for "the area and
 *   district"; he answered "Masanafu" and was sent the same question again
 *   ("🔁 Here it is again"); "Rubaga district" saved it, and the plot went live
 *   as "Land for sale in Rubaga".
 * - Arthur: the last 20 Kololo listings migration 285 moved, which are not on
 *   the site, go back too; the 37 live ones stay on Kololo (migration 287).
 *
 * Every name and number here is made up, except the places.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const db = require('../config/database');
const route = require('../routes/whatsapp').__test;
const registry = require('../utils/ugandaLocationRegistry');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const facts = (caption) => {
  const found = route.employeePropertyFacts(caption, {});
  return { area: found.locationPatch?.area || null, district: found.locationPatch?.district || null, missing: route.employeePropertyMissing(found), found };
};

test('Masanafu is a place: in Kampala (Rubaga), on its own pin', () => {
  for (const said of ['Masanafu', 'masanafu', 'Masanafu Rubaga']) {
    const hit = registry.resolveCanonicalUgandaLocation(said);
    assert.strictEqual(hit.status, 'matched', said);
    assert.strictEqual(hit.match.name, 'Masanafu');
    assert.strictEqual(hit.match.district, 'Kampala');
  }
  const pin = registry.canonicalLocationPinPoint(registry.resolveCanonicalUgandaLocation('Masanafu').match);
  assert.ok(Math.abs(pin.lat - 0.33) < 0.01 && Math.abs(pin.lng - 32.532) < 0.01, 'Masanafu, not Rubaga\'s centre');
});

test('"Plot for sale masanafu 40m" is a whole property: land for sale in Masanafu, Kampala, at 40m, nothing to ask', () => {
  const plot = facts('Plot for sale masanafu 40m');
  assert.strictEqual(plot.found.listingType, 'land');
  assert.strictEqual(plot.found.price, 40000000);
  assert.strictEqual(plot.area, 'Masanafu');
  assert.strictEqual(plot.district, 'Kampala');
  assert.deepStrictEqual(plot.missing, []);
});

test('a place we cannot find is asked about by name, not with the same question again', () => {
  // Said straight after "for sale".
  assert.deepStrictEqual(facts('Plot for sale kizzanyi 40m').missing, ['which district Kizzanyi is in']);
  // The agent's one-word answer to "the area and district", on its own line under the caption.
  assert.deepStrictEqual(facts('Plot for sale 40m\nKizzanyi').missing, ['which district Kizzanyi is in']);
  // Nothing said: the question is the same as before.
  assert.deepStrictEqual(facts('Plot for sale 40m').missing, ['exact area and district']);
  // An ok, a thanks or a pitch word is never a place.
  for (const caption of ['Plot for sale urgently 40m', 'Plot for sale 40m\nOkay', 'Plot for sale 40m\nThanks', 'House for sale cheap 300m', 'Plot for sale 40m\nPlease']) {
    assert.strictEqual(facts(caption).area, null, caption);
  }
});

// ------------------------------------------------------------- Kololo, the rest

const KEEP = read('db/migrations/287_kololo_pins_rest_back.sql').match(/'[0-9a-f-]{36}'/g).map((id) => id.slice(1, -1));

test('migration 287 keeps the 37 listings live on 9 Dec on Kololo and puts the rest back', () => {
  const migration = read('db/migrations/287_kololo_pins_rest_back.sql');
  assert.strictEqual(KEEP.length, 37);
  assert.strictEqual(new Set(KEEP).size, 37);
  assert.match(migration, /IS DISTINCT FROM 'UG'/);
  assert.match(migration, /NOT \(p\.id = ANY\(v_live\)\)/);
  assert.match(migration, /ROUND\(p\.latitude::numeric, 3\) = 0\.33/);
  assert.match(migration, /SET rolled_back_at = v_at/);
});

const LOCAL_DB = /@(?:127\.0\.0\.1|localhost|\[::1\])[:/]/.test(String(process.env.DATABASE_URL || ''));

after(async () => {
  if (!LOCAL_DB) return;
  await db.query('DROP SCHEMA IF EXISTS t287 CASCADE').catch(() => null);
  await db.pool.end().catch(() => {});
});

test('on PostgreSQL: 285, 286 and 287 leave only the live ones on Kololo hill', async (t) => {
  if (!LOCAL_DB) return t.skip('needs a local PostgreSQL in DATABASE_URL');
  const m285 = read('db/migrations/285_kololo_map_pins.sql');
  const m286 = read('db/migrations/286_kololo_pins_not_live_back.sql');
  const m287 = read('db/migrations/287_kololo_pins_rest_back.sql');
  const rollback = read('scripts/rollback-285-kololo-map-pins.sql');
  await db.query('DROP SCHEMA IF EXISTS t287 CASCADE');
  await db.query('CREATE SCHEMA t287');
  const client = await db.pool.connect();
  try {
    await client.query('SET search_path TO t287');
    await client.query("CREATE TABLE properties (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, area text, status text, sold_at timestamptz, latitude numeric, longitude numeric, extra_fields jsonb NOT NULL DEFAULT '{}'::jsonb, updated_at timestamptz)");
    await client.query(`INSERT INTO properties (id, title, area, status, latitude, longitude) VALUES
      ($1, 'live', 'Kololo', 'approved', 0.356, 32.612),
      ($2, 'live too', 'Kololo', 'approved', 0.356, 32.612),
      (gen_random_uuid(), 'approved, not shown', 'Kololo', 'approved', 0.356, 32.612),
      (gen_random_uuid(), 'rejected', 'Kololo', 'rejected', 0.356, 32.612),
      (gen_random_uuid(), 'moved since', 'Kololo', 'approved', 0.356, 32.612)`, [KEEP[0], KEEP[36]]);
    const run = async (sql, country = 'UG') => {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.country_code', $1, true)", [country]);
      await client.query(sql);
      await client.query('COMMIT');
    };
    const where = async () => Object.fromEntries((await client.query('SELECT title, latitude::text AS lat, longitude::text AS lng FROM properties')).rows
      .map((row) => [row.title, `${Number(row.lat)},${Number(row.lng)}`]));
    await run(m285);
    await run(m286);
    assert.strictEqual((await where())['approved, not shown'], '0.33,32.595', '286 left it: approved');
    await client.query("UPDATE properties SET latitude = 0.3301, longitude = 32.5901 WHERE title = 'moved since'");
    await run(m287, 'ZA');
    assert.strictEqual((await where())['approved, not shown'], '0.33,32.595', 'not outside Uganda');
    await run(m287);
    const pins = await where();
    assert.strictEqual(pins.live, '0.33,32.595', 'live on 9 Dec: stays on Kololo hill');
    assert.strictEqual(pins['live too'], '0.33,32.595');
    assert.strictEqual(pins['approved, not shown'], '0.356,32.612', 'back where it was');
    assert.strictEqual(pins.rejected, '0.356,32.612', 'put back by 286');
    assert.strictEqual(pins['moved since'], '0.3301,32.5901', 'moved by somebody since: left alone');
    const notes = (await client.query("SELECT title FROM properties WHERE extra_fields ? 'map_pin_corrected_reason' ORDER BY title")).rows.map((row) => row.title);
    assert.deepStrictEqual(notes, ['live', 'live too', 'moved since']);
    await run(m287);
    assert.strictEqual((await where())['approved, not shown'], '0.356,32.612', 'twice is the same as once');
    await run(rollback);
    assert.strictEqual((await where())['approved, not shown'], '0.356,32.612', 'the 285 rollback leaves it alone');
  } finally {
    await client.query('RESET search_path').catch(() => null);
    client.release();
  }
});
