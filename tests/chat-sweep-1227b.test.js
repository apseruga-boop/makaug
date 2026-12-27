'use strict';

/**
 * 27 Dec 2026, 11:45 in Kampala: "2 bedroom house dining and sitting,kitchen
 * and inside toilets for sale kitemu masaka road wakiso district at only 60m"
 * was asked which area of Wakiso it is in. "Kitemu masaka road wakiso district"
 * was saved in Wakiso with no area, and the house went live in Wakiso Central,
 * 20 km from Kitemu. The census has only the Kitemu in Mityana, and the road
 * sat between the place and the district.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const route = require('../routes/whatsapp').__test;
const registry = require('../utils/ugandaLocationRegistry');

const facts = (caption) => route.employeePropertyFacts(caption, { whatsapp_agent_self_intake: true });

test('Kitemu is the trading centre on the Masaka road, in Wakiso; "Kitemu, Mityana" is still that one', () => {
  assert.strictEqual(registry.resolveCanonicalUgandaLocationFromText('Kitemu').match.district, 'Wakiso');
  assert.strictEqual(registry.resolveCanonicalUgandaLocationFromText('Kitemu Nsangi').match.district, 'Wakiso');
  assert.strictEqual(facts('house for sale in Kitemu, Mityana at 90m').locationPatch.district, 'Mityana');
});

test('the house on the Masaka road at Kitemu is in Kitemu, and nothing is asked again', () => {
  const house = facts('2 bedroom house dining and sitting,kitchen and inside toilets for sale kitemu masaka road wakiso district at only 60m slightly negotiable');
  assert.strictEqual(house.locationPatch.area, 'Kitemu');
  assert.strictEqual(house.locationPatch.district, 'Wakiso');
  assert.strictEqual(house.price, 60000000);
  assert.deepStrictEqual(route.employeePropertyMissing(house), []);
  const answer = facts('Kitemu masaka road wakiso district at');
  assert.strictEqual(answer.locationPatch.area, 'Kitemu');
});

test('a place we do not hold, written before a road and the district, is taken at its word', () => {
  // A made-up place: the word before the road's name, beside the district the agent names.
  const plot = facts('plot for sale testakulu masaka road wakiso district at 45m');
  assert.strictEqual(plot.locationPatch.district, 'Wakiso');
  assert.strictEqual(plot.locationPatch.area, 'Testakulu');
  // Only when the road sits right beside the district.
  const far = facts('plot for sale testakulu masaka road near the school, wakiso district at 45m');
  assert.notStrictEqual(far.locationPatch.area, 'Testakulu');
});
