'use strict';

/**
 * 8 Dec 2026, 15:08 in Kampala. Somebody came from the "To rent in Ntinda"
 * page and was shown 29 homes there. They said "Hello", then "House for rent
 * as an office": the assistant asked "Which area?", then said it had "no houses
 * to rent in Ntinda", and offered two Kololo offices as "100 m from Ntinda".
 *
 * - The place they were looking in goes on when they ask for an office instead
 *   of a home.
 * - A house wanted for an office is said as that, not as "houses to rent".
 * - The place catalogue had Kololo on Ntinda's centre; 37 Kololo listings sat
 *   in Ntinda on the map. Kololo is now Kololo hill, and the pins that were put
 *   on the wrong point move with migration 285.
 * - A listing whose pin is another place's centre is named by its own place on
 *   a list, with no distance.
 *
 * Every name and number here is made up.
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
const landmarks = require('../services/landmarkService');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const OLD_KOLOLO = { lat: 0.356, lng: 32.612 };
const NTINDA = { lat: 0.357, lng: 32.612 };

test('Kololo is Kololo hill, not Ntinda', () => {
  const kololo = registry.canonicalLocationPinPoint(registry.resolveCanonicalUgandaLocation('Kololo').match);
  assert.deepStrictEqual([kololo.lat, kololo.lng], [0.33, 32.595]);
  const ntinda = registry.canonicalLocationPinPoint(registry.resolveCanonicalUgandaLocation('Ntinda').match);
  assert.deepStrictEqual([ntinda.lat, ntinda.lng], [NTINDA.lat, NTINDA.lng], 'Ntinda is where it was');
  assert.ok(registry.haversineKm(kololo, ntinda) > 2.5, 'about three and a half kilometres apart');
  const near = landmarks.resolveProximityCenter('Kololo');
  assert.deepStrictEqual([near.lat, near.lng], [0.33, 32.595], '"near Kololo" is measured from Kololo');
  assert.match(read('utils/ugandaLocationOverrides.js'), /aliases: \['Kololo', [^\]]*\], lat: 0\.33, lng: 32\.595,/);
});

test("a pin on another place's centre is not taken as where the listing is", () => {
  assert.strictEqual(registry.pinIsAnotherPlacesCentre({ ...OLD_KOLOLO, area: 'Kololo' }), 'Ntinda');
  assert.strictEqual(registry.pinIsAnotherPlacesCentre({ ...NTINDA, area: 'Ntinda' }), '', 'its own centre');
  assert.strictEqual(registry.pinIsAnotherPlacesCentre({ lat: 0.33, lng: 32.595, area: 'Kololo' }), '');
  assert.strictEqual(registry.pinIsAnotherPlacesCentre({ lat: 0.3273, lng: 32.5949, area: 'Kololo' }), '', 'a real pin in Kololo');
  assert.strictEqual(registry.pinIsAnotherPlacesCentre({ lat: 0.3612, lng: 32.6187, area: 'Ntinda' }), '', 'a pin of its own, off any centre');
  assert.strictEqual(registry.pinIsAnotherPlacesCentre({ ...OLD_KOLOLO, area: '' }), '', 'no place of its own to say');
  assert.strictEqual(registry.pinIsAnotherPlacesCentre({ lat: null, lng: null, area: 'Kololo' }), '');

  assert.strictEqual(route.distanceLabelFor({ latitude: '0.356', longitude: '32.612', area: 'Kololo' }, 0.1, 'Ntinda'), 'in Kololo');
  assert.match(route.distanceLabelFor({ latitude: '0.33', longitude: '32.595', area: 'Kololo' }, 3.6, 'Ntinda'), /^3\.6 km.* from Ntinda$/);
  assert.match(route.distanceLabelFor({ latitude: '0.3612', longitude: '32.6187', area: 'Ntinda' }, 0.9, 'Ntinda'), /from Ntinda$/);
  // Every list that says how far a listing is says it this way.
  const source = read('routes/whatsapp.js');
  assert.strictEqual((source.match(/distance_label: distanceLabelFor\(row, row\.distance_km, /g) || []).length, 4);
  assert.doesNotMatch(source, /distance_label: `\$\{(?:landmarks\.)?formatDistance\(row\.distance_km\)\} from/);
});

test('an office after homes in Ntinda is still in Ntinda; land after a room is still a new search', () => {
  const sessionData = { last_search_brief: { search_type: 'rent', area: 'Ntinda', at: new Date(Date.now() - 60000).toISOString() } };
  const office = route.continueFromLastSearch({ searchType: 'commercial', propertyType: 'house' }, sessionData);
  assert.strictEqual(office.area, 'Ntinda');
  assert.strictEqual(office.carriedArea, true);
  assert.strictEqual(office.searchType, 'commercial');
  assert.strictEqual(office.maxBudgetUgx, undefined, 'only the place goes on');
  assert.strictEqual(route.continueFromLastSearch({ searchType: 'commercial', area: 'Kololo' }, sessionData).area, 'Kololo', 'a place of their own stands');
  assert.strictEqual(route.continueFromLastSearch({ searchType: 'land' }, sessionData).area, undefined, 'land after a room');
  assert.strictEqual(route.continueFromLastSearch({ searchType: 'commercial' }, sessionData, { keepArea: false }).area, undefined);
  const old = { last_search_brief: { ...sessionData.last_search_brief, at: new Date(Date.now() - 7 * 3600 * 1000).toISOString() } };
  assert.strictEqual(route.continueFromLastSearch({ searchType: 'commercial' }, old).area, undefined, 'not after six hours');
});

test('a house wanted for an office is said as that', () => {
  const said = route.extractNaturalSearchFilters('House for rent as an office', {}, 'any', {});
  assert.deepStrictEqual([said.searchType, said.propertyType], ['commercial', 'house']);
  assert.strictEqual(route.searchWhatPhrase(said), 'houses to rent for an office');
  assert.strictEqual(route.searchWhatPhrase({ searchType: 'commercial', propertyType: 'house', toRentOnly: true }), 'houses to rent for an office');
  assert.strictEqual(route.searchWhatPhrase({ searchType: 'commercial', propertyType: 'house' }), 'houses for an office');
  assert.match(route.searchWhatPhrase({ searchType: 'commercial' }), /^commercial spaces/);
  assert.strictEqual(route.searchWhatPhrase({ searchType: 'commercial', propertyType: 'shop', toRentOnly: true }), 'shops to rent');
  assert.strictEqual(route.searchWhatPhrase({ searchType: 'rent', propertyType: 'house' }), 'houses to rent');
});

/** The chat through processMessage, against a made-up database that keeps the session. */
function chat(phone = '256700000429') {
  const state = { step: 'greeting', sessionData: {}, draft: {}, searches: [], lastReply: '' };
  const query = async (sql, params = []) => {
    const s = String(sql);
    if (/SET session_data = session_data \|\| \$1::jsonb/.test(s)) { Object.assign(state.sessionData, JSON.parse(params[0] || '{}')); return { rows: [], rowCount: 1 }; }
    if (/SET listing_draft = listing_draft \|\| \$1::jsonb/.test(s)) { Object.assign(state.draft, JSON.parse(params[0] || '{}')); return { rows: [], rowCount: 1 }; }
    if (/FROM outbound_message_queue/.test(s) && /payload->>'text' AS text/.test(s)) return { rows: state.lastReply ? [{ text: state.lastReply }] : [] };
    if (/FROM properties/.test(s) && /SELECT/.test(s) && !/listing_count/.test(s)) { state.searches.push({ sql: s, params }); return { rows: [] }; }
    return { rows: [], rowCount: 0 };
  };
  const say = async (text) => {
    for (let k = 0; k < 5; k += 1) await new Promise((resolve) => setImmediate(resolve));
    state.searches = [];
    const session = { phone, current_step: state.step, session_data: { ...state.sessionData }, listing_draft: { ...state.draft }, language: 'en', last_message_at: new Date(Date.now() - 40000).toISOString() };
    const saved = { query: db.query, getClient: db.getClient };
    db.query = query;
    db.getClient = async () => ({ query, release() {} });
    try {
      const res = await route.processMessage(phone, text, null, null, { session, language: 'en', waMessageId: `wamid.o1208-${Math.random()}` });
      for (let k = 0; k < 5; k += 1) await new Promise((resolve) => setImmediate(resolve));
      if (res?.nextStep) state.step = res.nextStep;
      if (res?.message) state.lastReply = res.message;
      return res;
    } finally {
      db.query = saved.query;
      db.getClient = saved.getClient;
    }
  };
  return { state, say };
}

test('the chat: "House for rent as an office" after the Ntinda page is looked for in Ntinda, and said as asked', async () => {
  const { state, say } = chat();
  await say("Hi makaug, I'm on the To Rent page and I'm looking for a rental. Page: makaug.com/to-rent/ntinda-kampala");
  await say('Hello');
  const office = await say('House for rent as an office');
  assert.doesNotMatch(office.message, /Which area\?/);
  const params = state.searches.flatMap((q) => q.params);
  assert.ok(params.includes('commercial'), 'an office');
  assert.ok(params.some((p) => /ntinda/i.test(String(p))) || state.searches.some((q) => q.params.some((p) => typeof p === 'number' && p > 0.3 && p < 0.42)), 'in Ntinda');
  assert.doesNotMatch(office.message, /houses to rent \*in Ntinda/, 'not "no houses to rent in Ntinda"');
});

test('migration 285 moves only the Kololo pins put on the wrong point, with a backup and a way back', () => {
  const migration = read('db/migrations/285_kololo_map_pins.sql');
  assert.match(migration, /IF current_setting\('app\.country_code', true\) IS DISTINCT FROM 'UG' THEN/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS migration_285_kololo_map_pins_backup/);
  assert.match(migration, /WHERE LOWER\(TRIM\(COALESCE\(p\.area, ''\)\)\) = 'kololo'\n\s+AND ROUND\(p\.latitude::numeric, 3\) = 0\.356\n\s+AND ROUND\(p\.longitude::numeric, 3\) = 32\.612;/);
  assert.match(migration, /SET latitude = 0\.33,\n\s+longitude = 32\.595,/);
  assert.match(migration, /Rollback: scripts\/rollback-285-kololo-map-pins\.sql/);
  assert.doesNotMatch(migration, /\bBEGIN;/);
  assert.match(read('scripts/rollback-285-kololo-map-pins.sql'), /SET latitude = b\.old_latitude,\n\s+longitude = b\.old_longitude,/);
});

const LOCAL_DB = /@(?:127\.0\.0\.1|localhost|\[::1\])[:/]/.test(String(process.env.DATABASE_URL || ''));

after(async () => {
  if (!LOCAL_DB) return;
  await db.query('DROP SCHEMA IF EXISTS t285 CASCADE').catch(() => null);
  await db.pool.end().catch(() => {});
});

test('on PostgreSQL: migration 285 and its rollback', async (t) => {
  if (!LOCAL_DB) return t.skip('needs a local PostgreSQL in DATABASE_URL');
  const migration = read('db/migrations/285_kololo_map_pins.sql');
  const rollback = read('scripts/rollback-285-kololo-map-pins.sql');
  await db.query('DROP SCHEMA IF EXISTS t285 CASCADE');
  await db.query('CREATE SCHEMA t285');
  const client = await db.pool.connect();
  try {
    await client.query('SET search_path TO t285');
    await client.query("CREATE TABLE properties (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), area text, latitude numeric, longitude numeric, extra_fields jsonb NOT NULL DEFAULT '{}'::jsonb, updated_at timestamptz)");
    await client.query(`INSERT INTO properties (area, latitude, longitude) VALUES
      ('Kololo', 0.356, 32.612), ('kololo ', 0.3560, 32.6120), ('Kololo', 0.3273, 32.5949), ('Ntinda', 0.357, 32.612), ('Ntinda', 0.356, 32.612), ('Kololo', NULL, NULL)`);
    const run = async (sql, country = 'UG') => {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.country_code', $1, true)", [country]);
      await client.query(sql);
      await client.query('COMMIT');
    };
    const pins = async () => (await client.query("SELECT area, latitude::text AS lat, longitude::text AS lng FROM properties ORDER BY area, latitude NULLS LAST, longitude")).rows
      .map((row) => `${row.area.trim()} ${row.lat},${row.lng}`);
    await run(migration, 'ZA');
    assert.deepStrictEqual((await client.query('SELECT COUNT(*)::int AS n FROM migration_285_kololo_map_pins_backup')).rows[0].n, 0, 'not outside Uganda');
    await run(migration);
    const after = await pins();
    assert.strictEqual(after.filter((line) => /^kololo 0\.33,32\.595$/i.test(line)).length, 2, 'both moved to Kololo hill');
    assert.ok(after.includes('Kololo 0.3273,32.5949'), 'a pin of its own stays');
    assert.ok(after.includes('Kololo null,null'), 'no pin stays no pin');
    const moved = (await client.query("SELECT COUNT(*)::int AS n FROM properties WHERE extra_fields->>'map_pin_corrected_reason' = 'kololo_centre_was_ntinda'")).rows[0].n;
    assert.strictEqual(moved, 2, 'the two Kololo listings on the wrong point');
    const ntinda = (await client.query("SELECT COUNT(*)::int AS n FROM properties WHERE area = 'Ntinda' AND latitude = 0.356")).rows[0].n;
    assert.strictEqual(ntinda, 1, 'a listing in Ntinda on that point stays');
    await run(migration);
    assert.strictEqual((await client.query('SELECT COUNT(*)::int AS n FROM migration_285_kololo_map_pins_backup')).rows[0].n, 2, 'run twice, moved once');
    await run(rollback);
    assert.strictEqual((await client.query("SELECT COUNT(*)::int AS n FROM properties WHERE LOWER(TRIM(area)) = 'kololo' AND ROUND(latitude, 3) = 0.356")).rows[0].n, 2, 'put back');
    assert.strictEqual((await client.query("SELECT COUNT(*)::int AS n FROM properties WHERE extra_fields ? 'map_pin_corrected_reason'")).rows[0].n, 0);
  } finally {
    await client.query('RESET search_path').catch(() => null);
    client.release();
  }
});
