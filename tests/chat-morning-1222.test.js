'use strict';

/**
 * 22 Dec 2026, the night's chats.
 *
 * 1. A guest asked for "a 3 bedroom unit (apartment, studio, home) with one of
 *    the bedrooms with two beds. I have 34 $ per day for 7 days from 24th".
 *    She was sent the cheapest stays, one-bedroom flats and studios, the same
 *    list as a minute before ("Here it is again"), and her "Nothing here suits
 *    my criteria" was answered "Sorry, I did not understand that".
 * 2. Somebody answered "What are you listing?" with "Land,houses etc", and four
 *    minutes later was asked "Welcome back, do you want to carry on?".
 * 3. "*Country Home for sale* … Seated on 5 acres With boy's quarters" went live
 *    as land.
 *
 * No name or number here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const route = require('../routes/whatsapp').__test;
const shortTerm = require('../services/shortTermService');
const { configuredUsdToUgxRate } = require('../utils/propertyPriceCurrency');

// ------------------------------------------------------------ 1. a short stay by size and dollars

const ASKED = 'I am looking for a 3 bedroom unit(apartment,studio,home) with one of the bedrooms with two beds. I have 34 $ per day for 7 days from 24th.';

test('the size, a budget in dollars and the day they arrive are the request', () => {
  const ask = route.shortStayAsk(ASKED);
  assert.strictEqual(ask.bedrooms, 3);
  assert.strictEqual(ask.nightlyMaxUsd, 34);
  assert.strictEqual(ask.nightlyMax, Math.round(34 * configuredUsdToUgxRate()));
  assert.strictEqual(ask.nights, 7);
  assert.strictEqual(ask.arrive, 'the 24th');
  assert.strictEqual(route.stayNightlyUsd('$45 a night'), 45);
  assert.strictEqual(route.stayNightlyUsd('USD 120 per night'), 120);
  assert.strictEqual(route.stayNightlyUsd('70k a night'), null);
  assert.strictEqual(route.stayBedrooms('with one of the bedrooms with two beds'), null);
  assert.strictEqual(route.stayArrivalDay('arriving on the 3rd'), 'the 3rd');
});

test('after the stays, "From 24th" and "3 bedrooms" are more of the same request', () => {
  const sessionData = { short_stay_followup: { nights: 7, at: new Date().toISOString() } };
  const from = route.shortStayFollowUp('From 24th', sessionData);
  assert.strictEqual(from.ask.arrive, 'the 24th');
  assert.strictEqual(from.ask.nights, 7, 'what they said before is kept');
  const size = route.shortStayFollowUp('3 bedrooms', sessionData);
  assert.strictEqual(size.ask.bedrooms, 3);
  assert.strictEqual(route.shortStayFollowUp('2 bedroom to rent in Kira', sessionData), null, 'a monthly rent is a new request');
  const merged = route.withShortStayContext({ nights: null, bedrooms: 3, nightlyMax: null }, { short_stay_followup: { nights: 7, arrive: 'the 24th', at: new Date().toISOString() } });
  assert.strictEqual(merged.nights, 7);
  assert.strictEqual(merged.arrive, 'the 24th');
  assert.strictEqual(merged.bedrooms, 3);
});

test('nothing of that size at that price: the guest is told so, with the closest of that size', async () => {
  const saved = shortTerm.searchShortTermListings;
  const calls = [];
  shortTerm.searchShortTermListings = async (_db, filters) => {
    calls.push(filters);
    if (filters.max_price) return { listings: [] };
    if (filters.area === 'Testville') {
      return { listings: [{ reference: 'ST-000901', title: '3-bed apartment in Testville', area: 'Testville', nightly_display: 'UGX 300,000', url: '/short-term/test-st-000901' }] };
    }
    return { listings: [] };
  };
  try {
    const reply = await route.shortStayGuestReply({
      phone: '',
      text: ASKED,
      ask: route.shortStayAsk(ASKED),
      sessionData: { search_location_label: 'Testville' }
    });
    assert.ok(calls.every((filters) => filters.bedrooms === 3), 'every look is for three bedrooms');
    assert.match(reply, /^🛏️ \*3-bedroom short stays near Testville\*/);
    assert.match(reply, /We don't have a 3-bedroom stay at up to \$34 a night yet\. The closest, cheapest first:/);
    assert.match(reply, /1\. 3-bed apartment in Testville — UGX 300,000 a night/);
    assert.match(reply, /I've passed your request to our team: they'll ask our hosts and agents for a 3-bedroom place nearer your budget/);
    assert.doesNotMatch(reply, /Here are the cheapest:/);
  } finally {
    shortTerm.searchShortTermListings = saved;
  }
});

test('"Nothing here suits my criteria" after the stays is for a person', () => {
  const recent = { short_stay_followup: { bedrooms: 3, at: new Date().toISOString() } };
  for (const said of ['Nothing here suits my criteria', 'None of these', 'These do not suit me', 'not what I am looking for']) {
    assert.strictEqual(route.shortStayNoneSuit(said, recent), true, said);
  }
  for (const said of ['Is the first one free on the 24th?', 'none in Testville?', 'ok thanks']) {
    assert.strictEqual(route.shortStayNoneSuit(said, recent), false, said);
  }
  const old = { short_stay_followup: { at: new Date(Date.now() - 9 * 3600 * 1000).toISOString() } };
  assert.strictEqual(route.shortStayNoneSuit('Nothing here suits my criteria', old), false);
});

// ------------------------------------------------------------ 2. several kinds; not "welcome back" in minutes

test('"Land,houses etc" is somebody with several properties', () => {
  assert.strictEqual(route.severalListingKinds('Land,houses etc'), true);
  assert.strictEqual(route.severalListingKinds('houses, apartments and shops'), true);
  assert.strictEqual(route.severalKindsHeard('Land,houses etc'), 'Land and houses');
  assert.strictEqual(route.isActionableStepReply('listing_type', 'Land,houses etc'), true);
  for (const said of ['Land', 'House for sale', '3 bedroom house for rent in Kira', 'Is it free to list land and houses?']) {
    assert.strictEqual(route.severalListingKinds(said), false, said);
  }
});

test('four minutes after the question is not coming back; half an hour is', () => {
  const ago = (ms) => new Date(Date.now() - ms).toISOString();
  assert.strictEqual(route.isIdleResumeDue({ last_message_at: ago(4 * 60000) }), false);
  assert.strictEqual(route.isIdleResumeDue({ last_message_at: ago(30 * 60000) }), true);
});

// ------------------------------------------------------------ 3. a country home is a home

test('a country home on five acres is a house for sale, not land', () => {
  const home = "*Country Home for sale* at 400M ugx* Testville *Seated on 5 acres* With boy's quarters,cattle shelter,irrigation system,coffee & Banana plantation Private mailo land 1.5Km off tarmac";
  assert.strictEqual(route.ownerForwardListingType(home), 'sale');
  assert.strictEqual(route.ownerForwardListingType('*Plot for sale* 50x100 in Testville at 45m'), 'land');
  assert.strictEqual(route.ownerForwardListingType('Farm for sale, 5 acres in Testville at 80m'), 'land');
  assert.strictEqual(route.sellsPlotsOnly("plots for sale in Testville with boy's quarters"), false);
});
