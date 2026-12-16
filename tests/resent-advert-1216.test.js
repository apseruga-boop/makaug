'use strict';

/**
 * 16 Dec 2026, 12:09 to 12:22 in Kampala. An agent sent a photo of fully
 * furnished two-bedroom condos in Ntinda-Naguru: "Monthly rent: $1000 …
 * Selling at 325m, 335m and 365m … Only 10 units in the complex". It went to
 * review at USD 1,000, the rent. He sent the advert again with "Each at
 * 365mugx", twice, and each time it was taken for a new property waiting for
 * photos. His photo, sent again, was "already with us", and the price he gave
 * was never saved.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const db = require('../config/database');
const t = require('../routes/whatsapp').__test;

const FIRST = '*Deal of the year* *Miss if you must!!!* *◻️Fully furnished Condos* *◻️Monthly rent: $1000* *◻️ Location Ntinda-Naguru* *◻️Two bedroom apartments* *◻️ Selling at 325m, 335m and 365m* *📌Only 10units in the complex*';
const AGAIN = '◻️Fully furnished two bedroom Condos for sale. Each at 365mugx *◻️Monthly rent: $1000* *◻️ Location Ntinda-Naguru* *📌Only 10units in the complex*';
const PID = '9a9a9a9a-0000-4000-8000-000000001216';
const AGENT = { id: '0a0a0a0a-0000-4000-8000-000000001216', full_name: 'Testa Kimuli' };

function sessionData(savedMinutesAgo = 4) {
  return {
    whatsapp_agent_self_intake: true,
    agent: AGENT,
    current_property_id: PID,
    property_ids: [PID],
    property_media_meta: { [PID]: { at: Date.now() - savedMinutesAgo * 60 * 1000, family: 'image', label: 'Deal of the year' } }
  };
}

function withSaved(row, fn) {
  const saved = { query: db.query, getClient: db.getClient };
  const updates = [];
  const query = async (sql, params = []) => {
    const text = String(sql);
    if (/SELECT id, listing_type, area, bedrooms, price, price_original, description/.test(text)) return { rows: [row] };
    if (/SELECT id, listing_type, area, district, bedrooms, status, extra_fields, property_type/.test(text)) {
      return { rows: [{ id: PID, listing_type: row.listing_type, area: row.area, district: 'Kampala', bedrooms: row.bedrooms, status: 'pending', extra_fields: {}, property_type: 'apartment' }] };
    }
    if (/UPDATE properties SET/.test(text)) updates.push({ sql: text, params });
    return { rows: [], rowCount: 0 };
  };
  db.query = query;
  db.getClient = async () => ({ query, release: () => {} });
  return Promise.resolve(fn(updates)).finally(() => { db.query = saved.query; db.getClient = saved.getClient; });
}

const savedRow = (extra = {}) => ({ id: PID, listing_type: 'sale', area: 'Ntinda', bedrooms: null, price: null, price_original: 1000, description: FIRST, ...extra });

test('in an advert for a sale, the rent the property fetches is not its price', () => {
  assert.strictEqual(t.employeePropertyFacts(FIRST, {}).price, 325000000);
  assert.strictEqual(t.employeePropertyFacts(AGAIN, {}).price, 365000000);
  assert.strictEqual(t.employeePropertyFacts('Apartment block for sale in Kyanja, monthly rent 6m, selling at 900m', {}).price, 900000000);
  // A rental's rent is its price, and a sale with only the rent in it keeps that figure.
  assert.strictEqual(t.employeePropertyFacts('2 bedroom apartment for rent in Ntinda. Monthly rent: 1.2m', {}).price, 1200000);
  assert.strictEqual(t.employeePropertyFacts('House for rent in Kira, rent 800k per month, 3 bedrooms', {}).price, 800000);
});

test('the same advert again, minutes after its save, with its own price: that property is corrected', async () => {
  await withSaved(savedRow(), async (updates) => {
    const reply = await t.applyAgentCorrection({ data: sessionData(4), cleanBody: AGAIN });
    assert.match(reply, /^✏️ \*Updated\* — 💰 price is now UGX 365,000,000 · 🛏 2 bedrooms\./);
    assert.match(reply, /It is still with our team for review\./);
    assert.strictEqual(updates.length, 1);
    assert.ok(updates[0].params.includes(365000000), 'the price he gave');
    assert.ok(updates[0].params.includes(2), 'and its bedrooms');
    assert.ok(!/area = /.test(updates[0].sql), 'the place stays as it was');
  });
});

test('the same price again: already saved, nothing changed', async () => {
  await withSaved(savedRow({ price: 365000000, bedrooms: 2 }), async (updates) => {
    const reply = await t.applyAgentCorrection({ data: sessionData(8), cleanBody: AGAIN });
    assert.match(reply, /^👍 That one is already saved at UGX 365,000,000, and it is with our team for review\./);
    assert.strictEqual(updates.length, 0);
  });
});

test('a different property, or the same advert long after its save, is a new property', async () => {
  const other = 'Three bedroom family house for sale in Ntinda, with a big garden, boys quarters and parking for 4 cars. Title ready. Asking 650m negotiable';
  await withSaved(savedRow(), async (updates) => {
    assert.strictEqual(await t.applyAgentCorrection({ data: sessionData(4), cleanBody: other }), null);
    assert.strictEqual(await t.applyAgentCorrection({ data: sessionData(40), cleanBody: AGAIN }), null);
    assert.strictEqual(updates.length, 0);
  });
  // Somewhere else is a new property too.
  await withSaved(savedRow({ area: 'Kira' }), async () => {
    assert.strictEqual(await t.applyAgentCorrection({ data: sessionData(4), cleanBody: AGAIN }), null);
  });
  assert.strictEqual(t.mostlyTheSameAdvert(AGAIN, FIRST), true);
  assert.strictEqual(t.mostlyTheSameAdvert(other, FIRST), false);
});
