'use strict';

/**
 * 22 Dec 2026, 07:42 in Kampala. An agent sent "land on sale located in Mbarwa
 * near Kagugube gardens … 50 decimals … 550M". It was saved in Kagugube, the
 * landmark: "Mbarwa" is Mbalwa spelt the other Luganda way. Two minutes later
 * he wrote "That land is located in Kira Mbarwa near by Kagugube gardens please
 * not in Kagugube", which was kept as a new property and its photos were asked
 * for. He sent them, and the same plot went to review twice.
 *
 * No name or number here is real, except places.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const db = require('../config/database');
const t = require('../routes/whatsapp').__test;

function withDb(handler, fn) {
  const saved = db.query;
  const calls = [];
  db.query = async (sql, params) => {
    calls.push({ sql: String(sql), params });
    return (await handler(String(sql), params)) || { rows: [], rowCount: 0 };
  };
  return Promise.resolve(fn(calls)).finally(() => { db.query = saved; });
}

const ADVERT = 'Quickly land on sale located in Mbarwa near Kagugube gardens Jhus 50 meters away from the main road seated on half Acre (50 decimals) private land title on table suitable for hotel accommodation,apartments and more projects the price is 550M now';

test('the place named before "near", spelt the other Luganda way, is where it is; the landmark is not', () => {
  const facts = t.employeePropertyFacts(ADVERT, {});
  assert.strictEqual(facts.listingType, 'land');
  assert.strictEqual(facts.locationPatch.area, 'Mbalwa');
  assert.strictEqual(facts.locationPatch.district, 'Wakiso');
});

const PROPERTY = '11111111-2222-4333-8444-555555555556';
const agentData = () => ({
  whatsapp_agent_self_intake: true,
  agent: { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee1', full_name: 'Testa Estates' },
  current_property_id: PROPERTY,
  property_ids: [PROPERTY],
  property_media_meta: { [PROPERTY]: { at: Date.now() - 120 * 1000 } }
});

test('"That land is located in … please not in Kagugube" corrects the plot just saved', async () => {
  await withDb((sql) => {
    if (/SELECT id, listing_type, area, district, bedrooms, status, extra_fields/.test(sql)) {
      return { rows: [{ id: PROPERTY, listing_type: 'land', area: 'Kagugube', district: 'Kampala', bedrooms: null, status: 'pending', extra_fields: {} }] };
    }
    return null;
  }, async (calls) => {
    const reply = await t.applyAgentCorrection({ data: agentData(), cleanBody: 'That land is located in Kira Mbarwa near by Kagugube gardens please not in Kagugube 🙏' });
    assert.ok(reply, 'answered as a correction, not a new property');
    assert.doesNotMatch(reply, /send the \*photos or a short video\*/i);
    const update = calls.find((c) => /UPDATE properties/.test(c.sql) && (c.params || []).some((p) => /^(?:Kira|Mbalwa)$/.test(String(p))));
    assert.ok(update, 'its place is updated');
    assert.ok(!(update.params || []).some((p) => String(p) === 'Kagugube'), 'not to the landmark');
  });
});

test('a new advert with a place of its own is still a new property', async () => {
  await withDb(() => null, async () => {
    assert.strictEqual(await t.applyAgentCorrection({ data: agentData(), cleanBody: 'Plot for sale in Kira at 50m' }), null);
    assert.strictEqual(await t.applyAgentCorrection({ data: agentData(), cleanBody: 'Land for sale in Testville near the market at 80m' }), null);
  });
});
