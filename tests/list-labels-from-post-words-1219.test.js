'use strict';

/**
 * 19 Dec 2026, 13:36 in Kampala: a renter asked for "a house for rent around
 * Kireka. 400k" and was sent ten lines of "Property, Kireka". The posts said
 * what they were ("Single rooms in kireka self contained available …", "…two
 * bedrooms two bathrooms …"), but a post found online has no type or bedrooms
 * of its own, and its title was set aside for its phone numbers and tags. The
 * list now says what each place is from the words of its post. Every name and
 * number here is made up.
 */
const test = require('node:test');
const assert = require('node:assert');

const cards = require('../services/whatsappPropertyCardService');

const row = (extra) => ({ listing_type: 'rent', area: 'Kireka', price: 150000, price_period: 'month', ...extra });

test('a found-online post\'s list line says what the place is', () => {
  const reply = cards.buildWhatsappPropertySearchReply([
    row({ id: 'c7325ed3-0000-4000-8000-000000000001', title: 'Single rooms in kireka self contained available for rent. Call 0700000000 #fyp' }),
    row({ id: 'e3b49a7e-0000-4000-8000-000000000002', title: 'Kireka namugongo road two bedrooms two bathrooms self contained tiktok', price: 400000 }),
    row({ id: '97115bfa-0000-4000-8000-000000000003', title: 'Kireka namugongo road double room self contained #fyp', price: 350000 }),
    row({ id: 'd1d1d1d1-0000-4000-8000-000000000004', title: 'Call 0700000000 for more info', description: 'Studio apartment in Kireka, water and security included', price: 300000 })
  ], { location: 'Kireka', searchType: 'rent', homeUrl: 'https://makaug.com' });
  assert.match(reply, /\*1\.\* Self-contained single room, Kireka/);
  assert.match(reply, /\*2\.\* 2-bedroom home, Kireka/);
  assert.match(reply, /\*3\.\* Self-contained double room, Kireka/);
  assert.match(reply, /\*4\.\* Studio, Kireka/);
  assert.doesNotMatch(reply, /Property, Kireka/);
});

test('a listing with its own type, or words that say nothing, is labelled as before', () => {
  const reply = cards.buildWhatsappPropertySearchReply([
    row({ id: 'aaaaaaaa-0000-4000-8000-000000000005', title: '3 bedroom house for rent in Kira', area: 'Kira', price: 1500000, property_type: 'house', bedrooms: 3 }),
    row({ id: 'bbbbbbbb-0000-4000-8000-000000000006', title: 'Call 0700000000 for more info', area: 'Kampala', price: 250000 }),
    { id: 'cccccccc-0000-4000-8000-000000000007', title: 'Plot for sale, call 0700000000', listing_type: 'land', area: 'Matugga', price: 7500000 }
  ], { location: 'Kampala', searchType: 'any', homeUrl: 'https://makaug.com' });
  assert.match(reply, /3 bedroom house, Kira/);
  assert.match(reply, /Property, Kampala/);
  assert.match(reply, /Land, Matugga/);
});
