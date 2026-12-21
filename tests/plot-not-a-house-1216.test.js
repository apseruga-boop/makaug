'use strict';

/**
 * 16 Dec 2026, 12:13 to 13:12 in Kampala. A new agent sent "11decimals in
 * Buyala town which can make good rental houses at 40m mityana road with a
 * ready title". It was read as a house. He wrote "Not a house.", which was
 * kept as a second property, and he was asked three times for that
 * "property's" price and area, even after he sent the plot again as "Plot.
 * 11dcimals in Buyala trading centre mityana road at 40m". When the plot was
 * saved by hand, it was filed under Bugiri: the census's only Buyala is at the
 * other end of Uganda from the one on Mityana road.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const db = require('../config/database');
const route = require('../routes/whatsapp').__test;
const registry = require('../utils/ugandaLocationRegistry');

const PLOT = '11decimals in Buyala town which can make good rental houses at 40m mityana road with a ready title.';

test('a plot size with houses only as what the land could hold is land, and "11decimals" is a size', () => {
  const facts = route.employeePropertyFacts(PLOT, {});
  assert.strictEqual(facts.listingType, 'land');
  assert.strictEqual(facts.price, 40000000);
  assert.strictEqual(route.employeePropertyFacts('Plot. 11dcimals in Buyala trading centre mityana road at 40m', {}).listingType, 'land');
  assert.strictEqual(route.looksLikeLandOnly(PLOT), true);
  // A home on its plot, rentals, or rooms for sale are still what they were.
  for (const [said, type] of [
    ['4 bedroom house on 13 decimals for sale in Kira at 350m', 'sale'],
    ['Rental units on 20 decimals for sale in Seeta, 180m', 'sale'],
    ['Four single rooms for sale, plot size 30x70ft, collecting 600k per month and sold at 50M', 'sale'],
    ['2 bedroom house for rent in Kira 800k', 'rent'],
    ['50 by 100 at 35m located at nsagu along natete nakawuka road', 'land']
  ]) {
    assert.strictEqual(route.employeePropertyFacts(said, {}).listingType, type, said);
  }
});

// 21 Dec 2026: Buyala is in Mpigi (Muduma), as its agent and KCCA both say.
test('Buyala on Mityana road is in Mpigi; "Buyala, Bugiri" is still the other one', () => {
  assert.strictEqual(registry.resolveCanonicalUgandaLocation('Buyala').match.district, 'Mpigi');
  assert.strictEqual(registry.resolveCanonicalUgandaLocation('Buyala trading centre').match.district, 'Mpigi');
  assert.strictEqual(registry.resolveCanonicalUgandaLocation('Buyala, Bugiri').match.district, 'Bugiri');
  assert.strictEqual(route.employeePropertyFacts(PLOT, {}).locationPatch.district, 'Mpigi');
});

test('"Not a house." corrects the description waiting for its photos', () => {
  for (const said of ['Not a house.', 'Not a house, it is land', "It's a plot", 'its land', 'No, not a house']) {
    assert.strictEqual(route.correctsWaitingType(said, PLOT, {}), true, said);
  }
  // "Plot for sale" only when the plot waiting was read as something else.
  const house = '3 bedroom house in Kira, 12 decimals, with a garden, 300m';
  assert.strictEqual(route.correctsWaitingType('Plot for sale', 'Plot 50x100 in Kira at 40m', {}), false);
  assert.strictEqual(route.correctsWaitingType('3 bedroom house', PLOT, {}), false);
  assert.strictEqual(route.correctsWaitingType('Not a house.', '', {}), false, 'nothing waiting');
  assert.strictEqual(route.correctsWaitingType('Plot for sale', house, {}), true, 'a house was waiting, with a plot size');
});

test('in his posting session, "Not a house." amends the waiting plot and is never a second property', async () => {
  const AGENT_PHONE = '256700000510';
  const AGENT = {
    id: '00000000-0000-4000-8000-000000000510',
    makaug_agent_number: 'MKA-AG-0000510',
    full_name: 'Testa Junior',
    phone: `+${AGENT_PHONE}`,
    whatsapp: `+${AGENT_PHONE}`,
    status: 'approved'
  };
  const saved = { query: db.query, getClient: db.getClient };
  const before = process.env.WHATSAPP_EMPLOYEE_INTAKE_NUMBERS;
  process.env.WHATSAPP_EMPLOYEE_INTAKE_NUMBERS = '256700000111';
  const sessionWrites = [];
  db.query = async (sql, params = []) => {
    const text = String(sql);
    if (/UPDATE whatsapp_sessions|INSERT INTO whatsapp_sessions/i.test(text)) { sessionWrites.push(JSON.stringify(params)); return { rows: [] }; }
    if (/FROM agents/i.test(text) && /status = 'approved'/i.test(text)) return { rows: [AGENT] };
    return { rows: [] };
  };
  db.getClient = async () => ({ query: db.query, release() {} });
  try {
    const reply = await route.handleEmployeeWhatsappIntake({
      phone: AGENT_PHONE,
      body: 'Not a house.',
      runtime: {},
      session: {
        current_step: 'employee_property_media',
        session_data: { ...route.agentSelfIntakeSessionData(AGENT), pending_property_caption: PLOT, property_ids: [] }
      }
    });
    assert.strictEqual(reply.handled, true);
    assert.match(reply.message, /^👍 Thank you, noted: it is land\./);
    assert.doesNotMatch(reply.message, /properties from you that are not saved/);
    const written = sessionWrites.join('\n');
    assert.match(written, /pending_property_caption\\?":\\?"11decimals in Buyala town[^"]*\\\\nLand\. Not a house\./, 'the waiting description carries the correction');
  } finally {
    db.query = saved.query;
    db.getClient = saved.getClient;
    if (before === undefined) delete process.env.WHATSAPP_EMPLOYEE_INTAKE_NUMBERS; else process.env.WHATSAPP_EMPLOYEE_INTAKE_NUMBERS = before;
  }
});
