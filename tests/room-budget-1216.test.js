'use strict';

/**
 * 16 Dec 2026, 17:32 in Kampala. A renter wrote "Kireka 150,with toilet
 * bathroom and kitchen": a room with its own toilet, bathroom and kitchen in
 * Kireka for UGX 150,000 a month. She was sent 37 properties in Kireka, led by
 * 13 rental units for sale at 400M and land at 270M. Four self-contained rooms
 * at 150,000 a month were on makaug.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const db = require('../config/database');
const route = require('../routes/whatsapp').__test;

test('a room of its own with a bare figure is the rent a month, in thousands', () => {
  const f = route.extractNaturalSearchFilters('Kireka 150,with toilet bathroom and kitchen', {});
  assert.strictEqual(f.searchType, 'rent');
  assert.strictEqual(f.maxBudgetUgx, 150000);
  assert.strictEqual(f.budgetPeriod, 'month');
  assert.strictEqual(f.area, 'Kireka');
  assert.strictEqual(route.extractNaturalSearchFilters('Kireka self contained 150 per month', {}).maxBudgetUgx, 150000);
  assert.strictEqual(route.extractNaturalSearchFilters('self contained room Kireka 150,000', {}).searchType, 'rent');
  assert.strictEqual(route.bareRentInThousands('kireka 150, with toilet'), 150000);
  assert.strictEqual(route.bareRentInThousands('kireka 2 rooms 150'), 0, 'two figures: not this');
});

test('without a room of its own, or with a price that says otherwise, nothing changes', () => {
  assert.strictEqual(route.extractNaturalSearchFilters('Kireka 150', {}).maxBudgetUgx, 0, 'a bare number alone stays a question');
  assert.strictEqual(route.extractNaturalSearchFilters('house with kitchen in Kira for sale', {}).searchType, 'sale');
  const house = route.extractNaturalSearchFilters('2 bedroom house for rent in Kira under 1.5m', {});
  assert.strictEqual(house.maxBudgetUgx, 1500000);
  assert.strictEqual(house.bedsMin, 2);
  assert.strictEqual(route.extractNaturalSearchFilters('3 bedroom house with 2 bathrooms in Kira 300', {}).maxBudgetUgx, 0);
});

test('as it came in, after the welcome: Kireka is searched for rooms to rent up to 150,000 a month', async () => {
  const saved = { query: db.query, getClient: db.getClient };
  const searches = [];
  const query = async (sql, params = []) => {
    const text = String(sql);
    if (/FROM properties p/i.test(text) && /^\s*SELECT/i.test(text)) searches.push(params);
    return { rows: [], rowCount: 0 };
  };
  db.query = query;
  db.getClient = async () => ({ query, release: () => {} });
  try {
    await route.processMessage('256700000386', 'Kireka 150,with toilet bathroom and kitchen', null, null, {
      session: { phone: '256700000386', current_step: 'main_menu', language: 'en', listing_draft: {}, session_data: {}, last_message_at: new Date(Date.now() - 4 * 60 * 1000).toISOString() },
      language: 'en'
    });
    assert.ok(searches.length, 'searched');
    const flat = searches.map((params) => JSON.stringify(params)).join('\n');
    assert.match(flat, /150000/, 'with the budget');
    assert.match(flat, /"rent"/, 'to rent');
  } finally {
    db.query = saved.query;
    db.getClient = saved.getClient;
  }
});
