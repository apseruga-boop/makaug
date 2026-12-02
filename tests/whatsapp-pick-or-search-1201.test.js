'use strict';

/**
 * A search is not a pick, and the size asked for comes first. 1 Dec 2026,
 * 18:15 to 18:17 in Kampala, one renter:
 *
 * - "Studio apartment in Kulambiro or Kisaasi", after a list from Kulambiro
 *   and Ntinda, was taken as picking the one flat on that list. She was sent a
 *   one-bedroom in Ntinda at USh 1.8M, "We found this one published online",
 *   who had posted it, five safety steps and the terms. She had named two
 *   places to look in, and one of them was not on the list at all.
 * - "1 bedroom in kisaasi" opened with a three-bedroom flat at USh 3M and a
 *   two-bedroom: a home with at least that many bedrooms is found, and they
 *   came newest first.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const db = require('../config/database');
const { searchOrderBySql } = require('../utils/searchRankingSql');
const route = require('../routes/whatsapp').__test;

const NTINDA_FLAT = { id: 'f0000001-0000-4000-8000-000000000001', title: '1-bedroom apartment for rent in Ntinda', property_type: 'Apartment', area: 'Ntinda', district: 'Kampala', price: 1800000, bedrooms: 1 };
const KULAMBIRO_ROOM = { id: 'f0000002-0000-4000-8000-000000000002', title: 'Self contained double room in Kulambiro', property_type: 'room', area: 'Kulambiro', district: 'Kampala', price: 450000, bedrooms: 1 };
const NTINDA_HOUSE = { id: 'f0000003-0000-4000-8000-000000000003', title: '2 bedroom house for rent in Ntinda', property_type: 'house', area: 'Ntinda', district: 'Kampala', price: 1300000, bedrooms: 2 };
const SENT = [NTINDA_FLAT, KULAMBIRO_ROOM, NTINDA_HOUSE];

test('a reply that names a place none of them is in is a new search, whichever place it names first', () => {
  // What she wrote. Kulambiro is on the list; Kisaasi is not.
  assert.strictEqual(route.pickShownListing('Studio apartment in Kulambiro or Kisaasi', SENT), null);
  for (const search of [
    'apartment in Kisaasi or Ntinda',
    'Studio apartment in Kisaasi',
    'what about an apartment in kyanja',
    'apartment in ntinda, kiwatule'
  ]) {
    assert.strictEqual(route.pickShownListing(search, SENT), null, search);
  }
  // A kind of home and a place it is in, with nothing pointing at one of them, is what a search looks like.
  // The same renter, a message later: "1 bedroom in kisaasi" after a list with one such flat on it.
  const KISAASI_FLAT = { ...NTINDA_FLAT, id: 'f0000004-0000-4000-8000-000000000004', title: '1-bed apartment for rent in Kisaasi', area: 'Kisaasi', price: 600000 };
  const KISAASI_TWO = { ...NTINDA_HOUSE, id: 'f0000005-0000-4000-8000-000000000005', title: '2-bed apartment for rent in Kisaasi', area: 'Kisaasi', property_type: 'apartment', price: 700000 };
  const KISAASI = [KISAASI_TWO, KISAASI_FLAT, KULAMBIRO_ROOM];
  for (const search of ['1 bedroom in kisaasi', '1 bedroom apartment in Kisaasi', 'kisaasi', 'Kisaasi 1 bedroom', 'apartment kulambiro', 'double room']) {
    assert.strictEqual(route.pickShownListing(search, KISAASI), null, search);
  }
  assert.strictEqual(route.pickShownListing('the 1 bedroom in kisaasi', KISAASI)?.id, KISAASI_FLAT.id, 'pointed at, it is that one');
  assert.strictEqual(route.pickShownListing('the 1 bedroom in kisaasi is okay', KISAASI)?.id, KISAASI_FLAT.id);
  assert.strictEqual(route.pickShownListing('I like the kulambiro room', KISAASI)?.id, KULAMBIRO_ROOM.id);
  // One property sent has nothing to be told apart from: "I like it" is still that one.
  assert.strictEqual(route.pickShownListing('I like it', [KISAASI_FLAT])?.id, KISAASI_FLAT.id);
  // Pointing at one of them is still a pick: by its kind, its place, or where it comes on the list.
  assert.strictEqual(route.pickShownListing('the apartment seems okay', SENT)?.id, NTINDA_FLAT.id);
  assert.strictEqual(route.pickShownListing('ok the kulambiro room', SENT)?.id, KULAMBIRO_ROOM.id);
  assert.strictEqual(route.pickShownListing('the Kulambiro one', SENT)?.id, KULAMBIRO_ROOM.id);
  assert.strictEqual(route.pickShownListing('I want the second one', SENT)?.id, KULAMBIRO_ROOM.id);
  assert.strictEqual(route.pickShownListing('is the house still available', SENT)?.id, NTINDA_HOUSE.id);
});

test('the size asked for comes first, before whose listing it is (2 Dec 2026: "size before agents")', async () => {
  const within = searchOrderBySql('p', 'created_at DESC', 'ABS(COALESCE(p.bedrooms, 1) - 1), ');
  assert.match(within, /END, ABS\(COALESCE\(p\.bedrooms, 1\) - 1\), p\.created_at DESC$/, 'the helper still takes something between whose it is and how new');
  assert.strictEqual(searchOrderBySql('p', 'created_at DESC', ''), searchOrderBySql('p'), 'with no size asked for, as it was');

  const original = db.query;
  const seen = [];
  db.query = async (sql, params = []) => { seen.push({ sql: String(sql), params }); return { rows: [] }; };
  try {
    await route.findPropertiesByNaturalFilters({ searchType: 'rent', area: 'Kisaasi', bedsMin: 1 });
    await route.findPropertiesByNaturalFilters({ searchType: 'rent', area: 'Kisaasi' });
    await route.findPropertiesByNaturalFilters({ searchType: 'rent', area: 'Kisaasi', bedsMin: 3, cheapestFirst: true });
    const [oneBed, anySize, cheapest] = seen.filter((call) => /COUNT\(\*\) OVER\(\) AS total_count/.test(call.sql)).map((call) => call.sql);
    assert.match(oneBed, /ORDER BY ABS\(COALESCE\(p\.bedrooms, 1\) - 1\), CASE[\s\S]+END, p\.created_at DESC\s+LIMIT/, 'the size first, then whose it is, then how new');
    assert.match(oneBed, /COUNT\(\*\) FILTER \(WHERE p\.bedrooms = 1\) OVER\(\) AS size_count, 1 AS size_asked/, 'how many of the size asked there are, for the heading');
    assert.match(oneBed, /COALESCE\(p\.bedrooms, 0\) >= \$\d+|COALESCE\(bedrooms, 0\) >= \$\d+/, 'a bigger home is still found: it comes after');
    assert.doesNotMatch(anySize, /ABS\(COALESCE\(p\.bedrooms/);
    assert.doesNotMatch(anySize, /size_count/);
    // When the budget is what gave way, the nearest to it still comes first of all.
    assert.match(cheapest, /ORDER BY p\.price ASC NULLS LAST, ABS\(COALESCE\(p\.bedrooms, 3\) - 3\), CASE[\s\S]+END, p\.created_at DESC/);
  } finally {
    db.query = original;
  }
});

test('with the kind of home let go, the list is not called by that kind', () => {
  const source = require('fs').readFileSync(require.resolve('../routes/whatsapp'), 'utf8');
  // "Meanwhile, here are the closest studios to rent in Kulambiro and Ntinda" stood over two-bedroom flats and a five-bedroom house.
  assert.match(source, /fallback\.relaxed\.extras && \(normalizeInput\(filters\.propertyType \|\| ''\) \|\| Number\(filters\.bedsMin\) > 0\)\s+\? `Meanwhile, here is what else I have\$\{\(\{ rent: ' to rent', sale: ' for sale' \}\)\[normalizedSearchType\] \|\| ''\} \*\$\{placeWords\}\*:`/);
});

test('close by is close in size too: a five-bedroom house is not close to a search for one bedroom', async () => {
  const home = (n, beds, km) => ({ id: `f00000${n}0-0000-4000-8000-000000000000`, title: `${beds}-bed home`, listing_type: 'rent', area: 'Ntinda', district: 'Kampala', bedrooms: beds, price: 900000, distance_km: km });
  const deps = {
    resolveAreaPoint: () => ({ lat: 0.371, lng: 32.596, label: 'Kisaasi' }),
    findPropertiesNearWhatsappWithFilters: async (_type, _point, _filters, miles) => ({ rows: miles === 3 ? [home(1, 2, 0.9), home(2, 5, 1.1), home(3, 1, 1.4), home(4, 3, 1.6), home(5, null, 1.8)] : [], usedNearestFallback: false }),
    findPropertiesByNaturalFilters: async () => []
  };
  const found = [{ id: 'f0000099-0000-4000-8000-000000000000', title: '1-bed apartment', listing_type: 'rent', area: 'Kisaasi', bedrooms: 1, price: 600000 }];
  const one = await route.withCloseMatches(found, { searchType: 'rent', area: 'Kisaasi', bedsMin: 1 }, deps);
  // At the same distance, the size asked before one more (2 Dec 2026).
  assert.deepStrictEqual(one.filter((row) => row.close_match).map((row) => row.bedrooms), [1, 2, null], 'one or two bedrooms, and one that does not say; not three or five');
  // A search that names no size takes them as they come.
  const any = await route.withCloseMatches(found, { searchType: 'rent', area: 'Kisaasi' }, deps);
  assert.deepStrictEqual(any.filter((row) => row.close_match).map((row) => row.bedrooms), [2, 5, 1, 3, null]);
});
