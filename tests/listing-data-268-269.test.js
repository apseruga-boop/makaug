'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

// 268 fills in the bedrooms a live listing states in its own title.
// 269 takes six rentals with a price that cannot be right off the site until
// someone has checked them.
//
// The first tests read the files. The rest run them, and their rollbacks, in
// PostgreSQL: in a schema of their own, dropped at the end, and only when
// DATABASE_URL is a database on this machine. Every title here is made up.

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const FILL = read('db/migrations/268_bedrooms_from_titles.sql');
const FILL_BACK = read('scripts/rollback-268-bedrooms-from-titles.sql');
const HIDE = read('db/migrations/269_hide_six_wrong_price_rentals.sql');
const HIDE_BACK = read('scripts/rollback-269-hide-six-wrong-price-rentals.sql');

const SIX = [
  ['9eaebb6e-d777-453b-83cc-426410f77bb0', 950000000],
  ['0db7607d-c5d1-48c2-ba1d-f02061f2645f', 1300000000],
  ['b9ae4ba3-24f1-47c8-8e87-915eec6b4fc1', 494000000],
  ['6bb8cef1-d585-49e1-bb22-46be956b8864', 70000000],
  ['e04b0250-0bdf-49ef-8385-673e0230c258', 300],
  ['0c33fd8b-c806-4470-9d77-f5bae31e8776', 500000000]
];

function localDatabaseUrl() {
  const url = String(process.env.DATABASE_URL || '').trim();
  if (!url) return '';
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
    return ['localhost', '127.0.0.1', '::1', ''].includes(host) ? url : '';
  } catch (_) {
    return '';
  }
}
const DB = localDatabaseUrl();

async function inOwnSchema(fn) {
  const { Client } = require('pg');
  const client = new Client({ connectionString: DB });
  await client.connect();
  const schema = `mk_listing_data_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
  try {
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}`);
    await client.query(`
      CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $f$
      BEGIN NEW.updated_at = NOW(); RETURN NEW; END; $f$;
      CREATE TABLE properties (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        inquiry_reference text,
        listing_type text NOT NULL,
        title text,
        status text NOT NULL DEFAULT 'approved',
        bedrooms integer,
        property_type text,
        price bigint,
        moderation_reason text,
        moderation_stage text,
        extra_fields jsonb,
        updated_at timestamptz NOT NULL DEFAULT '2026-11-01T09:00:00Z'
      );
      CREATE TRIGGER trg_properties_updated_at BEFORE UPDATE ON properties
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
      CREATE TABLE property_moderation_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
        actor_id text,
        action text NOT NULL,
        status_from text,
        status_to text,
        checklist jsonb NOT NULL DEFAULT '{}'::jsonb,
        reason text,
        notes text,
        delivery jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    return await fn(client);
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => {});
    await client.end();
  }
}

// As scripts/migrate.js runs a migration: one transaction, the country set for it.
async function run(client, sql, country = 'UG') {
  await client.query('BEGIN');
  try {
    await client.query("SELECT set_config('app.country_code', $1, true)", [country]);
    await client.query(sql);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

test('268 changes bedrooms and nothing else, keeps a backup, and can be undone', () => {
  assert.match(FILL, /migration_268_bedrooms_from_titles_backup/);
  assert.match(FILL, /current_setting\('app\.country_code', true\) IS DISTINCT FROM 'UG'/);
  assert.match(FILL, /skipped already_recorded/);
  // One UPDATE of properties, and the only thing it sets is bedrooms.
  const updates = FILL.match(/UPDATE properties p\s+SET[\s\S]*?(?=\n\s*FROM )/g) || [];
  assert.equal(updates.length, 1);
  assert.match(updates[0], /^UPDATE properties p\s+SET bedrooms = t\.new_bedrooms$/);
  assert.match(FILL, /lower\(coalesce\(p\.listing_type, ''\)\) IN \('rent', 'sale'\)/);
  assert.match(FILL, /lower\(coalesce\(p\.status, ''\)\) IN \('approved', 'live', 'published'\)/);
  assert.match(FILL, /coalesce\(p\.bedrooms, 0\) = 0/);
  assert.match(FILL, /counts\[1\] BETWEEN 1 AND 10/);
  // updated_at is left alone, and the trigger is put back.
  assert.match(FILL, /DISABLE TRIGGER trg_properties_updated_at[\s\S]+ENABLE TRIGGER trg_properties_updated_at/);
  assert.doesNotMatch(FILL, /DELETE FROM|DROP TABLE|TRUNCATE/i);

  assert.match(FILL_BACK, /SET bedrooms = b\.before_bedrooms/);
  assert.match(FILL_BACK, /p\.bedrooms = b\.new_bedrooms/);
  assert.match(FILL_BACK, /rolled_back_at/);
  assert.doesNotMatch(FILL_BACK, /DELETE FROM|DROP TABLE|TRUNCATE/i);
});

test('269 hides the six by id and price, the way the staff Unpublish button does, and deletes nothing', () => {
  for (const [id, price] of SIX) {
    assert.ok(HIDE.includes(`('${id}'::uuid, ${price}::bigint)`), id);
  }
  assert.equal((HIDE.match(/'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'::uuid/g) || []).length, 6);
  assert.match(HIDE, /AND p\.price = wrong\.price/);
  assert.match(HIDE, /lower\(coalesce\(p\.listing_type, ''\)\) = 'rent'/);
  assert.match(HIDE, /SET status = 'hidden'/);
  // The same keys routes/staff.js writes on Unpublish, so Publish again restores the listing.
  const staff = read('routes/staff.js');
  for (const key of ['unpublished_from_status', 'unpublished_reason', 'unpublished_at', 'unpublished_by', 'unpublished_previous_moderation_reason', 'unpublished_previous_moderation_stage']) {
    assert.ok(HIDE.includes(`'${key}'`), key);
    assert.ok(staff.includes(`'${key}'`), `${key} is what the staff button writes`);
  }
  assert.match(HIDE, /'wrong_price_unpublished'/);
  assert.match(HIDE, /current_setting\('app\.country_code', true\) IS DISTINCT FROM 'UG'/);
  assert.match(HIDE, /skipped already_recorded/);
  assert.doesNotMatch(HIDE, /DELETE FROM|DROP TABLE|TRUNCATE/i);
  // Nobody is written to: beyond its own backup and the moderation log, the file adds a row nowhere.
  const sqlOnly = HIDE.replace(/^--.*$/gm, '');
  assert.doesNotMatch(sqlOnly, /outbound_message_queue|notification/i);
  assert.deepEqual(
    [...sqlOnly.matchAll(/INSERT INTO (\w+)/g)].map((m) => m[1]).sort(),
    ['migration_269_hide_wrong_price_rentals_backup', 'property_moderation_events']
  );

  assert.match(HIDE_BACK, /SET status = b\.before_status/);
  assert.match(HIDE_BACK, /p\.updated_at = b\.applied_at/);
  assert.match(HIDE_BACK, /e\.action = 'wrong_price_unpublished'/);
  assert.doesNotMatch(HIDE_BACK, /DELETE FROM properties|DROP TABLE|TRUNCATE/i);
});

test('the numbering follows on: 268 and 269 are the newest two', () => {
  const files = fs.readdirSync(path.join(__dirname, '..', 'db/migrations')).filter((f) => /^\d{3}_.*\.sql$/.test(f)).sort();
  assert.ok(files.includes('268_bedrooms_from_titles.sql'));
  assert.ok(files.includes('269_hide_six_wrong_price_rentals.sql'));
  assert.equal(files.filter((f) => f.startsWith('268_')).length, 1);
  assert.equal(files.filter((f) => f.startsWith('269_')).length, 1);
});

const FILLED = [
  ['rent', '2 bedrooms apartment for rent in Gayaza at 700k', 2],
  ['rent', '3bedrooms 2bathrooms in Kisaasi at 1m', 3],
  ['sale', 'Two bedroomed house on sale in Kira', 2],
  ['rent', ',one bedroom&sitting room for rent in kiwatule at 800k ugx', 1],
  ['sale', 'House for sale in Kira 4Bedrooms_5Bathrooms boys quarter', 4],
  ['rent', '2 bedrooms 2 Bedrooms ForRent Located in Najjera', 2],
  ['sale', 'Mansion for sale in Naalya with 10 bedrooms and 10 bathrooms', 10],
  ['rent', '2br flat to let in Bukoto', 2],
  ['rent', 'Four bed room house rental in Mukono', 4],
  ['sale', 'Kira 6 Bedrooms Mansion For Sale At 1.1 Billion Ugx Or $297k', 6],
  ['sale', 'House for sale in Fort Portal 6kms off from town 3 bedrooms', 3],
  ['rent', 'A ONE-BEDROOM with its own upstairs in Muyenga', 1]
];

const LEFT = [
  ['rent', '4 & 6 BEDROOMS TOWN HOUSES FOR RENT in Bugolobi', 'two sizes'],
  ['sale', 'Newly built 2&3 bedrooms Luxury Condominium apartments', 'two sizes'],
  ['rent', '2 or 3 bedroom houses to let in Kira', 'two sizes'],
  ['rent', '2-3 bedrooms apartments in Ntinda', 'two sizes'],
  ['rent', '1 to 2 bedrooms in Naalya', 'two sizes'],
  ['rent', '2 bedroom and 3 bedroom apartments in Kyanja', 'two sizes'],
  ['sale', '9 two-bedroom apartments for sale in Kira', 'several homes'],
  ['sale', '3 2 Bedrooms House on 1 acre of land for sale', 'several homes'],
  ['sale', 'Rentals for sale in Kira 3 units each has 2 bedrooms', 'several homes'],
  ['sale', '3bedroom Apartment Bloc for sale in Bunga', 'a block'],
  ['sale', 'Property for sale in Kampala 3 houses, 3 bedrooms', 'several homes'],
  ['rent', 'COMMERCIAL OFFICE SPACE TO LET 5 Bedrooms plus', 'an office'],
  ['sale', '45 bedroom hotel for sale in Entebbe', 'a hotel'],
  ['sale', '12 bedrooms house for sale in Kololo', 'more than ten'],
  ['sale', '4.5 bedroom house for sale', 'not a whole number'],
  ['rent', '1 bedsitter for rent in Kireka', 'not bedrooms'],
  ['rent', '2 brand new houses to let', 'not bedrooms'],
  ['rent', 'Studio apartment for rent in Kisaasi', 'no number'],
  ['rent', 'House for rent near plot 2026 bedroom views', 'not a number of bedrooms']
];

test('268 on PostgreSQL: fills what a title plainly says and leaves the rest for a person', { skip: !DB }, async () => {
  await inOwnSchema(async (client) => {
    const insert = (type, title, extra = {}) => client.query(
      'INSERT INTO properties (listing_type, title, status, bedrooms, property_type, price) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [type, title, extra.status || 'approved', extra.bedrooms ?? null, extra.kind ?? null, extra.price ?? 1500000]
    ).then((r) => r.rows[0].id);

    const filled = [];
    for (const [type, title, n] of FILLED) filled.push([await insert(type, title), n, title]);
    const left = [];
    for (const [type, title, why] of LEFT) left.push([await insert(type, title), why, title]);
    const zero = await insert('rent', '2 bedrooms apartment with a zero on file', { bedrooms: 0 });
    const has3 = await insert('rent', '2 bedrooms apartment that staff set to three', { bedrooms: 3 });
    const pending = await insert('rent', '2 bedrooms apartment not yet approved', { status: 'pending' });
    const hidden = await insert('sale', '4 bedrooms house taken off the site', { status: 'hidden' });
    const land = await insert('land', 'Plot with a 3 bedrooms house on it');
    const commercial = await insert('commercial', '5 bedrooms house for offices');
    const student = await insert('student', '2 bedrooms near campus');
    const kind = await insert('rent', '2 bedrooms in Kira', { kind: 'Apartment', price: 900000 });

    const before = (await client.query('SELECT id, title, status, property_type, price, extra_fields, updated_at FROM properties')).rows;
    await run(client, FILL);
    const rows = new Map((await client.query('SELECT * FROM properties')).rows.map((r) => [r.id, r]));

    for (const [id, n, title] of filled) assert.equal(rows.get(id).bedrooms, n, title);
    for (const [id, why, title] of left) assert.equal(rows.get(id).bedrooms, null, `${title} (${why})`);
    assert.equal(rows.get(zero).bedrooms, 2, 'a zero on file is no bedrooms on file');
    assert.equal(rows.get(has3).bedrooms, 3, 'a number already on file stands');
    for (const id of [pending, hidden, land, commercial, student]) assert.equal(rows.get(id).bedrooms, null);
    assert.equal(rows.get(kind).bedrooms, 2);

    // Nothing else on any row has moved, updated_at included.
    for (const was of before) {
      const now = rows.get(was.id);
      assert.equal(now.title, was.title);
      assert.equal(now.status, was.status);
      assert.equal(now.property_type, was.property_type);
      assert.equal(now.price, was.price);
      assert.deepEqual(now.extra_fields, was.extra_fields);
      assert.equal(now.updated_at.toISOString(), was.updated_at.toISOString(), was.title);
    }
    // The trigger is back on: a later edit moves updated_at again.
    await client.query('UPDATE properties SET price = 950000 WHERE id = $1', [kind]);
    const touched = (await client.query('SELECT updated_at FROM properties WHERE id = $1', [kind])).rows[0].updated_at;
    assert.ok(touched > new Date('2026-11-01T09:00:00Z'));

    const backup = (await client.query('SELECT property_id, before_bedrooms, new_bedrooms FROM migration_268_bedrooms_from_titles_backup')).rows;
    assert.equal(backup.length, FILLED.length + 2);

    // Run again: nothing more.
    const late = await insert('rent', '3 bedrooms house that came in afterwards');
    await run(client, FILL);
    assert.equal((await client.query('SELECT bedrooms FROM properties WHERE id = $1', [late])).rows[0].bedrooms, null);
    assert.equal((await client.query('SELECT count(*)::int AS n FROM migration_268_bedrooms_from_titles_backup')).rows[0].n, backup.length);

    // Undo: back to none, except where somebody has put their own number since.
    await client.query('UPDATE properties SET bedrooms = 5 WHERE id = $1', [filled[0][0]]);
    await run(client, FILL_BACK);
    const after = new Map((await client.query('SELECT id, bedrooms FROM properties')).rows.map((r) => [r.id, r.bedrooms]));
    assert.equal(after.get(filled[0][0]), 5, 'a number somebody set afterwards stands');
    for (const [id] of filled.slice(1)) assert.equal(after.get(id), null);
    assert.equal(after.get(zero), 0);
    assert.equal(after.get(has3), 3);
    const marked = (await client.query('SELECT count(*) FILTER (WHERE rolled_back_at IS NOT NULL)::int AS done, count(*)::int AS n FROM migration_268_bedrooms_from_titles_backup')).rows[0];
    assert.equal(marked.done, marked.n - 1);
  });
});

test('268 and 269 on PostgreSQL: another country\'s database is left alone', { skip: !DB }, async () => {
  await inOwnSchema(async (client) => {
    const id = (await client.query("INSERT INTO properties (listing_type, title) VALUES ('rent', '2 bedrooms apartment') RETURNING id")).rows[0].id;
    await client.query("INSERT INTO properties (id, listing_type, title, price) VALUES ($1, 'rent', 'A rental', $2)", SIX[0]);
    await run(client, FILL, 'ZA');
    await run(client, HIDE, 'ZA');
    assert.equal((await client.query('SELECT bedrooms FROM properties WHERE id = $1', [id])).rows[0].bedrooms, null);
    assert.equal((await client.query('SELECT status FROM properties WHERE id = $1', [SIX[0][0]])).rows[0].status, 'approved');
    assert.equal((await client.query('SELECT count(*)::int AS n FROM migration_268_bedrooms_from_titles_backup')).rows[0].n, 0);
    assert.equal((await client.query('SELECT count(*)::int AS n FROM migration_269_hide_wrong_price_rentals_backup')).rows[0].n, 0);
  });
});

test('269 on PostgreSQL: hides the six, leaves one whose price was put right, and can be undone', { skip: !DB }, async () => {
  await inOwnSchema(async (client) => {
    // Five as they are on the site; the sixth has had its price put right since.
    for (const [index, [id, price]] of SIX.entries()) {
      await client.query(
        "INSERT INTO properties (id, inquiry_reference, listing_type, title, status, price, moderation_reason, moderation_stage, extra_fields) VALUES ($1, $2, 'rent', $3, 'approved', $4, 'Staff approved after previewing listing facts', 'approved', '{\"found_online\": true}')",
        [id, `MK-TEST-${index}`, `A rental with a wrong price ${index}`, index === 5 ? 2500000 : price]
      );
    }
    const other = (await client.query("INSERT INTO properties (listing_type, title, price) VALUES ('rent', 'A dear house that is not one of the six', 900000000) RETURNING id")).rows[0].id;

    await run(client, HIDE);
    const rows = new Map((await client.query('SELECT * FROM properties')).rows.map((r) => [r.id, r]));
    for (const [id, price] of SIX.slice(0, 5)) {
      const row = rows.get(id);
      assert.equal(row.status, 'hidden', id);
      assert.match(row.moderation_reason, /price on this listing cannot be right/);
      assert.equal(row.extra_fields.unpublished_from_status, 'approved');
      assert.equal(row.extra_fields.unpublished_by, 'migration_269');
      assert.equal(row.extra_fields.unpublished_previous_moderation_reason, 'Staff approved after previewing listing facts');
      assert.equal(row.extra_fields.found_online, true, 'what was on the listing is kept');
      assert.equal(Number(row.extra_fields.hide_wrong_price_rentals_269.price_when_hidden), price);
      assert.equal(Number(row.price), price, 'the price is left for a person to put right');
    }
    assert.equal(rows.get(SIX[5][0]).status, 'approved', 'a price somebody has put right is left on the site');
    assert.equal(rows.get(other).status, 'approved');
    const events = (await client.query("SELECT property_id, status_from, status_to, reason FROM property_moderation_events WHERE action = 'wrong_price_unpublished'")).rows;
    assert.equal(events.length, 5);
    assert.ok(events.every((e) => e.status_from === 'approved' && e.status_to === 'hidden'));

    // Run again: nothing more.
    await client.query('UPDATE properties SET price = $2 WHERE id = $1', SIX[5]);
    await run(client, HIDE);
    assert.equal((await client.query('SELECT status FROM properties WHERE id = $1', [SIX[5][0]])).rows[0].status, 'approved');
    assert.equal((await client.query('SELECT count(*)::int AS n FROM property_moderation_events')).rows[0].n, 5);

    // Staff put the right price on one and published it again, as the Publish again button does.
    await client.query("UPDATE properties SET status = 'approved', price = 1300000, extra_fields = extra_fields - 'unpublished_from_status' WHERE id = $1", [SIX[1][0]]);

    await run(client, HIDE_BACK);
    const after = new Map((await client.query('SELECT * FROM properties')).rows.map((r) => [r.id, r]));
    for (const [id] of [SIX[0], SIX[2], SIX[3], SIX[4]]) {
      const row = after.get(id);
      assert.equal(row.status, 'approved', id);
      assert.equal(row.moderation_reason, 'Staff approved after previewing listing facts');
      assert.deepEqual(row.extra_fields, { found_online: true });
      assert.equal(row.updated_at.toISOString(), '2026-11-01T09:00:00.000Z');
    }
    assert.equal(Number(after.get(SIX[1][0]).price), 1300000, 'what staff did afterwards stands');
    assert.equal((await client.query('SELECT count(*)::int AS n FROM property_moderation_events')).rows[0].n, 1, 'only the event of the listing staff dealt with is kept');
  });
});
