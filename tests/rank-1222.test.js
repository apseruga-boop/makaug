'use strict';

/**
 * 22 Dec 2026: "I want a two bedroom house self contained" in Kireka. Five
 * two-bedroom places found online, which never say "house", were listed as
 * only close to what was asked, under a 3-bed and a 5-bed house. Asked for a
 * house, a place of the size asked whose post names no kind of home is a match.
 *
 * No name or number here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const route = require('../routes/whatsapp').__test;
const card = require('../services/whatsappPropertyCardService');

// ------------------------------------------------------------ 4. the size asked, whatever the post calls it

test('a two-bedroom post that names no kind is a match for a two-bedroom house; bigger houses are close', async () => {
  const row = (id, beds, extra = {}) => ({ id: `f0000${id}00-0000-4000-8000-000000000000`, listing_type: 'rent', area: 'Testville', district: 'Wakiso', bedrooms: beds, price: 450000 + beds * 1000, source: 'found_online_property_source_v1', ...extra });
  const exact = [
    row(1, 3, { property_type: null, title: 'Newly built 3-bedroom semi-detached', total_count: 2 }),
    row(2, 5, { property_type: 'House', title: '5-Bedroom Bungalow for Rent', total_count: 2 })
  ];
  const otherKind = [
    row(3, 2, { property_type: null, title: 'Testville road 2bedroom self contained' }),
    row(4, 2, { property_type: null, title: 'Testville two bedrooms two bathrooms', description: 'Spacious sitting room and kitchen', total_count: 9 }),
    row(5, 2, { property_type: null, title: '2 bedroom apartment in Testville' }),
    row(6, 3, { property_type: null, title: 'Executive 3-bedroom' })
  ];
  const deps = {
    resolveAreaPoint: () => null,
    findPropertiesNearWhatsappWithFilters: async () => ({ rows: [], usedNearestFallback: false }),
    findPropertiesByNaturalFilters: async (filters) => (filters.propertyType ? [] : otherKind)
  };
  const filters = { searchType: 'rent', area: 'Testville', bedsMin: 2, propertyType: 'house' };
  const filled = await route.withCloseMatches(exact, filters, deps);
  const byId = (n) => filled.find((item) => item.id.startsWith(`f0000${n}00`));
  assert.strictEqual(byId(3).close_match, '');
  assert.strictEqual(byId(4).close_match, '', 'a sitting room says nothing of the kind of home');
  assert.strictEqual(byId(4).total_count, undefined, 'counted by what is on the list');
  assert.strictEqual(byId(5).close_match, 'other_kind', 'a flat is not a house');
  assert.strictEqual(byId(6).close_match, 'other_kind', 'not the size asked');
  const ranked = route.sizeAskedFirst(filled, { bedsAsked: 2 });
  assert.strictEqual(ranked.find((item) => item.id.startsWith('f000010')).close_match, 'bigger');
  assert.strictEqual(ranked.find((item) => item.id.startsWith('f000020')).close_match, 'much_bigger');
  const message = card.buildWhatsappPropertySearchReply(ranked, { location: 'Testville', searchType: 'rent' });
  assert.match(message, /🔎 \*2 homes to rent in Testville\* and 4 close to what you asked/);
  const first = message.indexOf('Testville road 2bedroom');
  const bigger = message.indexOf('3-bedroom semi-detached');
  assert.ok(first > 0 && bigger > first, 'the two-bedroom places come before the bigger houses');
});

test('a post that says it is a flat, or has a kind of its own, is not counted as unsaid', () => {
  assert.strictEqual(route.homeKindUnsaid({ title: 'Testville 2bedroom self contained' }), true);
  assert.strictEqual(route.homeKindUnsaid({ title: '2 bedroom apartment' }), false);
  assert.strictEqual(route.homeKindUnsaid({ title: 'Two bedrooms', property_type: 'Apartment' }), false);
  assert.strictEqual(route.homeKindUnsaid({ title: 'Two bedrooms', description: 'A double room with a shared kitchen' }), false);
});
