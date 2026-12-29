'use strict';

/**
 * 18 Dec 2026, an agent's evening adverts (names and numbers changed):
 *  - "*Affordable Rentals* On Sale … *6* Self Contained Doubles … Generates
 *    *2.7m Ugx* monthly … @@ *255m Ugx*" went live with no price (read at
 *    2.7m, the rent it earns) as "Property for sale in Naluvule".
 *  - "Apartments for sale at bulenga town … selling price 650m ready land
 *    tittle" went live as land.
 *  - "Siz self contained singles on sale … Location: Lugala Kampala district"
 *    went live as "Property for sale in Lugala" in Buikwe.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const route = require('../routes/whatsapp').__test;
const registry = require('../utils/ugandaLocationRegistry');

const AGENT = { whatsapp_agent_self_intake: true };
const NALUVULE = [
  '*Affordable Rentals* On Sale 🇺🇬🇺🇬',
  '🚩 *6* Self Contained Doubles.',
  '🚩 Fully Occupied, Generates *2.7m Ugx* monthly.',
  '🚩 Sited On *50by100 ft*, Ready title.',
  '📍 Located Nansana_ Naluvule town, *Walkable* Distance Off tarmac',
  '@@ *255m Ugx*',
  '‼️ Am *Direct* to the Seller, *Instalments* allowed'
].join('\n');
const BULENGA = 'Apartments for sale at bulenga town on mityana road selling price 650m ready land tittle';
const LUGALA = [
  'Quick sale quick sale',
  '👉 Siz self contained singles on sale.',
  '👉Location: Lugala Kampala district.',
  '👉Collection per months: 2.4million',
  '👉Title: private mileland title on table',
  '👉Asking price:140million shillings with some negotiations to a serious buyer'
].join('\n');

test('a figure after @@ is the price, and what the rooms earn is not', () => {
  const facts = route.employeePropertyFacts(NALUVULE, AGENT);
  assert.strictEqual(facts.listingType, 'sale');
  assert.strictEqual(Number(facts.price), 255000000);
  assert.strictEqual(facts.locationPatch.area, 'Naluvule');
  assert.match(route.agentAdvertLabel(NALUVULE, AGENT), /6 double rooms \(rentals\) for sale in Naluvule/);
});

test('"land title" is the deed of the apartments, not land', () => {
  const facts = route.employeePropertyFacts(BULENGA, AGENT);
  assert.strictEqual(facts.listingType, 'sale');
  assert.strictEqual(Number(facts.price), 650000000);
  // A plot with its title is still land.
  assert.strictEqual(route.employeePropertyFacts('Plot for sale in Kira 50 by 100 ready land title 45m', AGENT).listingType, 'land');
  assert.strictEqual(route.employeePropertyFacts('Land for sale in Matugga with land title at 16m', AGENT).listingType, 'land');
});

test('"Siz" singles are six rooms, in Lugala, Kampala', () => {
  const facts = route.employeePropertyFacts(LUGALA, AGENT);
  assert.strictEqual(Number(facts.price), 140000000);
  assert.strictEqual(facts.locationPatch.area, 'Lugala');
  assert.strictEqual(facts.locationPatch.district, 'Kampala');
  assert.match(route.agentAdvertLabel(LUGALA, AGENT), /6 single rooms \(rentals\) for sale in Lugala/);
  const placed = registry.resolveCanonicalUgandaLocation('Lugala', 'Kampala');
  assert.strictEqual(placed.status, 'matched');
  assert.strictEqual(placed.match.key, 'kampala:lugala');
  // The other Lugalas are still there by their districts.
  assert.strictEqual(registry.resolveCanonicalUgandaLocation('Lugala', 'Buikwe').match.key, 'buikwe:lugala');
});

test('prices still read as before', () => {
  const price = (text) => Number(route.employeePropertyFacts(text, AGENT).price);
  assert.strictEqual(price('TITLED PLOT FOR SALE @16M. Located in matugga kavule just 1km from tarmac. 50*100 ft'), 16000000);
  assert.strictEqual(price('3 rental units for sale in Kyanja making 1.8M UGX titled selling at 170M UGX'), 170000000);
  // Only the income given, for a sale: since 29 Dec 2026 the agent is asked
  // the price. Seven rented bungalows went live "for sale at UGX 8,000,000",
  // what they earn in a month (chat-sweep-1229).
  assert.ok(!(price('Rentals for sale in Kyanja generating 2.7m monthly') > 0));
});
