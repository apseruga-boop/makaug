'use strict';

/**
 * The one chat of the morning of 6 Dec 2026 (the owner: "What did we learn?
 * ... did we respond correctly? ... how do we fix it? Make sure it doesn't
 * happen again"). A student looking for a room, 11:48 to 11:55 in Kampala:
 *
 *   From makaug.com/to-rent/kampala/1-bedroom, the site's own message.
 *     -> "636 homes to rent in Kampala": 3-, 4- and 5-bedroom homes among
 *        them, then "how many bedrooms do you need?"
 *   "Double room 300k and 350 is my budget"
 *     -> the main menu: "1 List a property, 2 Search properties ..."
 *   "1"
 *     -> "What are you listing?" and the five-minute film on listing
 *   ... four listing questions answered ...
 *   "I made a mistake its me a student lookin for a house to rent"
 *     -> "Please enter a valid price in UGX (numbers only, e.g. 250000000)"
 *   "250"
 *     -> nothing at all: the same words again, taken for a burst and dropped.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const db = require('../config/database');
const route = require('../routes/whatsapp').__test;
const bridge = require('../services/whatsappWebBridgeService');

const PHONE = '256700000966';
const FROM_PAGE = "Hi makaug, I'm on the To Rent page and I'm looking for a rental. Page: makaug.com/to-rent/kampala/1-bedroom";
const ROWS = [
  { id: 'b0000001-0000-4000-8000-000000000001', title: 'Double room self contained in Kyanja', price: 330000, price_period: 'month', bedrooms: 1, district: 'Kampala', area: 'Kyanja', listing_type: 'rent', property_type: 'room', status: 'approved', created_at: '2026-12-01T10:00:00Z' },
  { id: 'b0000002-0000-4000-8000-000000000002', title: '1-bed apartment in Kisaasi', price: 900000, price_period: 'month', bedrooms: 1, district: 'Kampala', area: 'Kisaasi', listing_type: 'rent', property_type: 'apartment', status: 'approved', created_at: '2026-12-01T10:00:00Z' }
];

/** A conversation against a made-up database that keeps the session as the real one does. */
function chat({ step = 'greeting', sessionData = {}, draft = {} } = {}) {
  const state = { step, sessionData: { ...sessionData }, draft: { ...draft }, searches: [], draftDropped: false, lastReply: '' };
  const query = async (sql, params = []) => {
    const s = String(sql);
    if (/SET session_data = session_data \|\| \$1::jsonb/.test(s)) { Object.assign(state.sessionData, JSON.parse(params[0] || '{}')); return { rows: [], rowCount: 1 }; }
    if (/SET listing_draft = listing_draft \|\| \$1::jsonb/.test(s)) { Object.assign(state.draft, JSON.parse(params[0] || '{}')); return { rows: [], rowCount: 1 }; }
    if (/SET listing_draft = '\{\}'::jsonb, last_message_at = NOW\(\) WHERE phone/.test(s)) { state.draft = {}; state.draftDropped = true; return { rows: [], rowCount: 1 }; }
    if (/FROM outbound_message_queue/.test(s) && /payload->>'text' AS text/.test(s)) return { rows: state.lastReply ? [{ text: state.lastReply }] : [] };
    if (/FROM properties/.test(s) && /SELECT/.test(s) && !/listing_count/.test(s)) {
      state.searches.push({ sql: s, params });
      return { rows: ROWS };
    }
    return { rows: [], rowCount: 0 };
  };
  const say = async (text, i = 0) => {
    for (let k = 0; k < 5; k += 1) await new Promise((resolve) => setImmediate(resolve));
    state.searches = [];
    const session = { phone: PHONE, current_step: state.step, session_data: { ...state.sessionData }, listing_draft: { ...state.draft }, language: 'en', last_message_at: new Date(Date.now() - 40000).toISOString() };
    const saved = { query: db.query, getClient: db.getClient };
    db.query = query;
    db.getClient = async () => ({ query, release() {} });
    try {
      const res = await route.processMessage(PHONE, text, null, null, { session, language: 'en', waMessageId: `wamid.r1206-${i}-${Math.random()}` });
      for (let k = 0; k < 5; k += 1) await new Promise((resolve) => setImmediate(resolve));
      if (res?.nextStep) state.step = res.nextStep;
      if (res?.message) state.lastReply = res.message;
      return res;
    } finally {
      db.query = saved.query;
      db.getClient = saved.getClient;
    }
  };
  return { state, say };
}

const paramsOf = (searches) => searches.flatMap((q) => q.params);

test('the page the renter was on is the search: one-bedroom homes in Kampala, and only what it did not say is asked', async () => {
  const { state, say } = chat();
  const first = await say(FROM_PAGE);
  assert.ok(state.searches.length, 'searched');
  const params = paramsOf(state.searches);
  assert.ok(params.includes('Kampala'), 'in Kampala');
  assert.ok(state.searches.some((q) => /bedrooms/.test(q.sql) && q.params.includes(1)), 'one bedroom, as the page said');
  assert.match(first.message, /1-bedroom/);
  assert.match(first.message, /what is your budget a month, and which areas suit you\?/);
  assert.doesNotMatch(first.message, /how many bedrooms/);
});

test('every kind of page adds what it is about to the search', () => {
  const rent = (path) => route.websitePrefillSearchText(`Hi makaug, I'm on the To Rent page and I'm looking for a rental. Page: makaug.com${path}`);
  const sale = (path) => route.websitePrefillSearchText(`Hi makaug, I'm on the For Sale page and I'm looking for a home or investment property. Page: makaug.com${path}`);
  const land = (path) => route.websitePrefillSearchText(`Hi makaug, I'm on the Land page and I'm looking for land or a plot. Page: makaug.com${path}`);
  const shop = (path) => route.websitePrefillSearchText(`Hi makaug, I'm on the Commercial page and I'm looking for commercial property for my business. Page: makaug.com${path}`);
  assert.strictEqual(rent('/to-rent/kampala/1-bedroom'), '1-bedroom property to rent in Kampala');
  assert.strictEqual(rent('/to-rent/kisaasi-kampala/apartments'), 'apartment property to rent in Kisaasi Kampala');
  assert.strictEqual(rent('/to-rent/ntinda-kampala/affordable'), 'property to rent in Ntinda Kampala under 1.5m');
  assert.strictEqual(rent('/to-rent/kisaasi-kampala'), 'property to rent in Kisaasi Kampala', 'a page of a place alone is as before');
  assert.strictEqual(sale('/for-sale/kira-wakiso/3-bedroom'), '3-bedroom property for sale in Kira Wakiso');
  assert.strictEqual(sale('/for-sale/kampala/luxury'), 'property for sale in Kampala from 800m');
  assert.strictEqual(land('/land/wakiso/plots-under-50m'), 'land for sale in Wakiso under 50m');
  assert.strictEqual(shop('/commercial/for-rent/ntinda-kampala'), 'commercial property in Ntinda Kampala to rent', '"for-rent" is not a place');
  const read = route.extractNaturalSearchFilters(rent('/to-rent/kampala/1-bedroom'), {}, 'any', {});
  assert.deepStrictEqual([read.searchType, read.area, read.bedsMin], ['rent', 'Kampala', 1]);
  assert.strictEqual(route.websiteHelpQuestions('rent', { beds: 1 }), 'To find you the right place: what is your budget a month, and which areas suit you?');
  assert.strictEqual(route.websiteHelpQuestions('rent'), 'To find you the right place: what is your budget a month, and how many bedrooms do you need?');
});

test('"Double room 300k and 350 is my budget" is a budget of 300k to 350k for a double room', () => {
  const said = route.extractNaturalSearchFilters('Double room 300k and 350 is my budget', {}, 'any', {});
  assert.strictEqual(said.hasSignal, true);
  assert.strictEqual(said.maxBudgetUgx, 350000);
  assert.strictEqual(said.minBudgetUgx, 300000);
  assert.strictEqual(said.propertyType, 'double room');
  // A figure with its k after the room word is money; a count is still a count.
  assert.strictEqual(route.parseBudget('single room 150k').maxBudgetUgx, 150000);
  assert.strictEqual(route.parseBudget('Double room 300k').maxBudgetUgx, 300000);
  assert.strictEqual(route.parseBudget('rooms 3'), null);
  assert.strictEqual(route.parseBudget('a house with bedrooms 4 at 2m').maxBudgetUgx, 2000000);
  assert.strictEqual(route.parseBudgetRange('300k and 2 bedrooms'), null, 'not a range');
  assert.deepStrictEqual([route.parseBudgetRange('1.2m to 1.5').low, route.parseBudgetRange('1.2m to 1.5').high], [1200000, 1500000]);
  // Selling "five double rooms" keeps its type: only a search reads it so.
  assert.notStrictEqual(route.advertPropertyType('Five double rooms with stores and bathrooms, collecting 1.8M, sold at 120M', 'sale'), 'double room');
});

test('her answer is searched where she was searching, under her budget, and is not the menu', async () => {
  const { state, say } = chat();
  await say(FROM_PAGE, 1);
  const second = await say('Double room 300k and 350 is my budget', 2);
  assert.doesNotMatch(second.message, /List a property|I can help with that/);
  const params = paramsOf(state.searches);
  assert.ok(params.includes('Kampala'), 'in Kampala, where she was looking');
  assert.ok(params.includes(350000), 'up to 350k');
  assert.ok(params.some((p) => /double/.test(String(p))), 'double rooms');
  assert.match(second.message, /double rooms? to rent/i);
  assert.match(second.message, /350,000/);
});

test('something not understood in the middle of a search gets help with the search, never the listing menu', async () => {
  const brief = { search_type: 'rent', area: 'Kampala', property_type: 'double room', max_budget_ugx: 350000, at: new Date(Date.now() - 120000).toISOString() };
  const { state, say } = chat({ step: 'main_menu', sessionData: { last_search_brief: brief } });
  const unclear = await say('hmm ok which', 3);
  assert.strictEqual(unclear.message, route.searchingUnclearReply('en', brief));
  assert.doesNotMatch(unclear.message, /List a property|1️⃣|\*1\*|\*6\*/, 'no menu, and no number to press');
  assert.match(unclear.message, /talk to a person/);
  assert.ok(route.isOpeningReply(unclear.message, 'en'), 'quiet while somebody on the team is talking to them, as the menu is');
  // Twice: a person takes it, as with the menu (18 Nov 2026).
  const again = await say('hmm', 4);
  assert.match(again.message, /told the makaug team/);
  assert.ok(state.sessionData.last_unknown_fallback_at === null);
});

test('a "1" after it is a home on her list, never "1 List a property"', async () => {
  const unclear = route.searchingUnclearReply('en', { search_type: 'rent' });
  const saved = db.query;
  let last = unclear;
  db.query = async (sql) => (/FROM outbound_message_queue/.test(String(sql)) ? { rows: [{ text: last }] } : { rows: [] });
  try {
    assert.strictEqual(await route.lastReplyKindFor(PHONE), 'which');
    last = `🔁 Here it is again:\n\n${unclear}`;
    assert.strictEqual(await route.lastReplyKindFor(PHONE), 'which', 'said again, the same');
    last = route.friendlyUnknownReply('en');
    assert.strictEqual(await route.lastReplyKindFor(PHONE), '', 'the menu is still the menu');
  } finally {
    db.query = saved;
  }
  assert.strictEqual(route.isSearchingUnclearReply(route.searchingUnclearReply('sw', { search_type: 'land' })), true);
});

test('saying she is the one looking lets her out of the listing questions, and her search goes on', async () => {
  const brief = { search_type: 'rent', area: 'Kampala', property_type: 'double room', max_budget_ugx: 350000, min_budget_ugx: 300000, at: new Date(Date.now() - 300000).toISOString() };
  const draft = { listing_type: 'student', lister_type: 'owner', title: 'One bedroom house self contained with sitting room in ntinda', area: 'Ntinda', district: 'Kampala', bedrooms: 2 };
  const { state, say } = chat({ step: 'price', sessionData: { last_search_brief: brief }, draft });
  const out = await say('I made a mistake its me a student lookin for a house to rent', 5);
  assert.match(out.message, /^Sorry about that, my mistake 🙏 I have stopped the listing questions, and nothing was posted\./);
  assert.doesNotMatch(out.message, /valid price/);
  assert.strictEqual(state.draftDropped, true, 'the half-made listing is let go');
  assert.strictEqual(out.nextStep, 'main_menu');
  const params = paramsOf(state.searches);
  assert.ok(params.includes('Kampala') && params.includes(350000), 'the double room under 350k in Kampala she asked for');
  assert.match(out.message, /double room to rent/);
});

test('only somebody saying they are the one looking is let out: a landlord\'s answers are still answers', () => {
  for (const said of [
    'I made a mistake its me a student lookin for a house to rent',
    "I'm looking for a room",
    'I need a house to rent',
    'I want to rent',
    'im searching for a 2 bedroom in Kira',
    'I am the one looking for a double room'
  ]) assert.strictEqual(route.seekerNotLister(said), true, said);
  for (const said of [
    'I am looking for tenants for my 2 bedroom house',
    'I want to rent out my house',
    'Call me if you are looking for a house',
    'I am selling a house to anyone looking for a house',
    "It's a nice house for a student looking for a room",
    'I made a mistake, it is 3 bedrooms not 2',
    'I want to sell my house',
    'I need a buyer for my land',
    '3 bedroom house for rent in Kira',
    '2',
    '250000'
  ]) assert.strictEqual(route.seekerNotLister(said), false, said);
  assert.strictEqual(route.seekerSearchText('I made a mistake its me a student lookin for a house to rent'), 'to rent');
  assert.strictEqual(route.seekerSearchText('im searching for a 2 bedroom in Kira'), 'a 2 bedroom in Kira');
});

test('a room is asked for its rent, and a rent that cannot be read is not asked for like 250000000', async () => {
  assert.strictEqual(route.listingPricePrompt('en', { listing_type: 'student' }), '💰 What is the rent for a room in Uganda Shillings? You can type 300000, 300k or 1.2m.');
  assert.strictEqual(route.listingInvalidPriceReply('en', { listing_type: 'student' }), '❌ I could not read the rent there. Please type the amount in Uganda Shillings, for example 350000 or 350k.');
  assert.strictEqual(route.listingInvalidPriceReply('en', { listing_type: 'rent' }), route.listingInvalidPriceReply('en', { listing_type: 'student' }));
  assert.match(route.listingInvalidPriceReply('en', { listing_type: 'sale' }), /250000000/, 'a sale price as before');
  const { say } = chat({ step: 'price', draft: { listing_type: 'student', lister_type: 'owner', title: 'Rooms near Kyambogo', area: 'Banda', district: 'Kampala', bedrooms: 1 } });
  const out = await say('250', 6);
  assert.strictEqual(out.message, route.listingInvalidPriceReply('en', { listing_type: 'student' }));
});

test('a message typed after the same words reached them is answered, not swallowed as a burst', async () => {
  const NOW = new Date('2026-12-06T08:55:10Z');
  const ERROR = '❌ Please enter a valid price in UGX (numbers only, e.g. 250000000)';
  const at = (s) => new Date(NOW.getTime() - s * 1000).toISOString();
  const run = async ({ sentAgo = 11, inboundAgo = 1, inboundType = 'text' } = {}) => {
    const saved = db.query;
    db.query = async (sql) => {
      const s = String(sql);
      if (/FROM outbound_message_queue/.test(s)) return { rows: [{ text: ERROR, media_url: '', inbound_message_id: 'in-prev', created_at: at(13), sent_at: sentAgo == null ? null : at(sentAgo) }] };
      if (/FROM whatsapp_messages/.test(s)) return { rows: inboundAgo == null ? [] : [{ created_at: at(inboundAgo), message_type: inboundType }] };
      if (/SELECT language FROM whatsapp_sessions/.test(s)) return { rows: [{ language: 'en' }] };
      return { rows: [] };
    };
    try {
      return await bridge.repeatSafeReplyText({ recipient: PHONE, text: ERROR, inboundMessageId: 'in-250', now: NOW });
    } finally {
      db.query = saved;
    }
  };
  assert.strictEqual(await run(), `🔁 Here it is again:\n\n${ERROR}`, '"250", typed ten seconds after the error reached her');
  assert.strictEqual(await run({ sentAgo: null }), ERROR, 'not gone yet: a burst, one answer does');
  assert.strictEqual(await run({ sentAgo: 0.5, inboundAgo: 2 }), ERROR, 'sent before it reached them: a burst');
  assert.strictEqual(await run({ inboundType: 'image' }), ERROR, 'photos arriving together are a burst');
  assert.strictEqual(await run({ inboundAgo: null }), ERROR, 'a message we cannot find changes nothing');
});
