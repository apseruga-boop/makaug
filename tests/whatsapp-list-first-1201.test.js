'use strict';

/**
 * "A house in Masaka" is answered with the houses in Masaka, 1 Dec 2026.
 *
 * Since 23 Nov a home search that named the place but not whether to rent or
 * to buy was asked "Do you want to rent or to buy? And what is your budget?"
 * and shown nothing. The owner, approving the list of ten that evening:
 * "Someone says, 'I'm looking for a house in Masaka.' You just give him a
 * house from Masaka", ours from makaug agents, then what we found online.
 *
 * So what is live there is shown at once, to rent and to buy together, each
 * line saying which it is, and the question comes under the list. With
 * nothing live there the question is still asked first, because its answer
 * says what to ask the team for.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.WHATSAPP_DELIVERY_MODE = 'web_bridge';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const db = require('../config/database');
const cards = require('../services/whatsappPropertyCardService');
const shortLinks = require('../services/agentShortLink');
const route = require('../routes/whatsapp').__test;

const read = (...parts) => fs.readFileSync(path.join(__dirname, '..', ...parts), 'utf8');

/** What the bot does once its reply is written (the search it logs) is given a moment to finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

function withFakeDb(reply, run) {
  const saved = { query: db.query, getClient: db.getClient };
  const calls = [];
  db.query = async (sql, params = []) => {
    calls.push({ sql: String(sql), params });
    return (await reply(String(sql), params)) || { rowCount: 0, rows: [] };
  };
  db.getClient = async () => ({ query: db.query, release() {} });
  return Promise.resolve(run(calls)).finally(() => { db.query = saved.query; db.getClient = saved.getClient; });
}

const KATO = 'a9e00001-0000-4000-8000-000000000001';
const idOf = (n) => `e${String(n).padStart(7, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const codeOf = (n) => idOf(n).slice(0, 8);

/** A house in Masaka, as a search hands it over. */
function house(n, kind, who, price, more = {}) {
  const online = who === 'online';
  const agent = who === 'kato';
  return {
    id: idOf(n),
    title: `${3 + (n % 2)}-bed house for ${kind === 'rent' ? 'rent' : 'sale'} in Masaka`,
    listing_type: kind,
    property_type: 'house',
    area: 'Masaka',
    district: 'Masaka',
    bedrooms: 3 + (n % 2),
    price,
    price_period: kind === 'rent' ? 'month' : 'once',
    status: 'approved',
    agent_id: agent ? KATO : null,
    agent_name: agent ? 'Kato Daniel' : null,
    source: online ? 'found_online_property_source_v1' : 'website',
    listed_via: online ? 'found_online' : 'website',
    extra_fields: online ? { found_online: true, source_platform: 'TikTok' } : {},
    source_tier: online ? 2 : (agent ? 0 : 1),
    total_count: 4,
    ...more
  };
}

const MASAKA = [
  house(1, 'rent', 'kato', 900000),
  house(2, 'sale', 'owner', 180000000),
  house(3, 'rent', 'online', 700000),
  house(4, 'sale', 'online', 320000000)
];

test('each line says whether it is to rent or for sale, when the search did not say or the list has both', () => {
  assert.strictEqual(cards.listingKindWords({ listing_type: 'rent' }), 'to rent');
  assert.strictEqual(cards.listingKindWords({ listing_type: 'student' }), 'to rent');
  assert.strictEqual(cards.listingKindWords({ listing_type: 'sale' }), 'for sale');
  assert.strictEqual(cards.listingKindWords({ listing_type: 'land' }), 'for sale');
  // A shop or an office is one kind, to let and to buy together: what it is offered as says which.
  assert.strictEqual(cards.listingKindWords({ listing_type: 'commercial', transaction_type: 'rent' }), 'to rent');
  assert.strictEqual(cards.listingKindWords({ listing_type: 'commercial', transaction_type: 'sale' }), 'for sale');
  assert.strictEqual(cards.listingKindWords({ listing_type: 'commercial', price_period: 'month' }), 'to rent');
  assert.strictEqual(cards.listingKindWords({ listing_type: 'commercial', price_period: 'once' }), 'for sale');
  assert.strictEqual(cards.listingKindWords({ listing_type: 'commercial' }), '', 'not said, not guessed');

  const any = cards.buildWhatsappPropertySearchReply(MASAKA, { location: 'Masaka', searchType: 'any' });
  assert.strictEqual(any, [
    '🔎 *4 properties in Masaka*',
    '',
    cards.SOURCE_SECTIONS[0].title,
    '*1.* 4-bed house, Masaka',
    '    *USh 900K a month* · to rent',
    `    👔 Kato Daniel · makaug.com/p/${codeOf(1)}`,
    '',
    cards.SOURCE_SECTIONS[1].title,
    '*2.* 3-bed house, Masaka',
    '    *USh 180M* · for sale',
    `    makaug.com/p/${codeOf(2)}`,
    '',
    '🌐 *Found online* · found across the web by our search, not posted or checked by us',
    '*3.* 4-bed house, Masaka',
    '    *USh 700K a month* · to rent',
    `    makaug.com/p/${codeOf(3)}`,
    '*4.* 3-bed house, Masaka',
    '    *USh 320M* · for sale',
    `    makaug.com/p/${codeOf(4)}`,
    '',
    'Tap a link for the photos, the map and who to contact.',
    '',
    cards.foundOnlineTermsLine()
  ].join('\n'));
  // A search that did not say which says it on every line, even when all it found is to rent.
  const onlyRentals = cards.buildWhatsappPropertySearchReply([MASAKA[0], MASAKA[2]], { location: 'Masaka', searchType: 'any' });
  assert.strictEqual((onlyRentals.match(/ · to rent$/gm) || []).length, 2);
  // A search to rent is not told on every line that it is to rent.
  const rent = cards.buildWhatsappPropertySearchReply([MASAKA[0], MASAKA[2]].map((row) => ({ ...row, total_count: 2 })), { location: 'Masaka', searchType: 'rent' });
  assert.doesNotMatch(rent, /to rent$/m);
  assert.doesNotMatch(rent, /for sale$/m);
  // Any list with both on it says which, and how far comes after it.
  const mixed = cards.buildWhatsappResultsList([MASAKA[0], { ...MASAKA[1], close_match: 'nearby', distance_label: '2.0 km (1.2 mi) from Masaka' }], { header: '🔎 *Homes*' });
  assert.match(mixed, /\*USh 900K a month\* · to rent\n/);
  assert.match(mixed, /\*USh 180M\* · for sale · 2\.0 km from Masaka\n/);
});

test('"a house in Masaka" is shown the houses in Masaka at once, and asked rent or buy under them', async () => {
  const filters = route.extractNaturalSearchFilters("I'm looking for a house in Masaka", {}, 'any', {});
  assert.deepStrictEqual([filters.searchType, filters.propertyType, filters.area], ['any', 'house', 'Masaka']);
  assert.strictEqual(route.asksRentOrBuyFirst(filters), true, 'the search that used to be asked first');

  const patches = [];
  const database = (sql, params) => {
    if (/FROM properties p/.test(sql) && /COUNT\(\*\) OVER\(\) AS total_count/.test(sql)) return { rows: MASAKA };
    if (/UPDATE whatsapp_sessions/.test(sql)) { patches.push(JSON.parse(params[0])); return { rows: [] }; }
    return null;
  };
  await withFakeDb(database, async (calls) => {
    const reply = await route.homesShownBeforeAsking({ phone: '+256700000951', lang: 'en', filters, text: "I'm looking for a house in Masaka" });
    const lines = reply.split('\n');
    assert.strictEqual(lines[0], 'Here is what I have for a house:');
    assert.strictEqual(lines[1], '🔎 *4 properties in Masaka*');
    // Ours from makaug agents, then what was listed with us, then what we found online.
    const order = cards.SOURCE_SECTIONS.map((section) => reply.indexOf(section.title));
    assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2]);
    assert.strictEqual((reply.match(/ · (?:to rent|for sale)$/gm) || []).length, 4, 'every line says which it is');
    assert.strictEqual(lines[lines.length - 1], 'To *rent* or to *buy*? Tell me, with your budget, and I will narrow it down.');
    assert.strictEqual(lines[lines.length - 2], '');
    assert.doesNotMatch(reply, /Happy to help you find/);
    assert.doesNotMatch(reply, /Reply \*\d|MORE/);
    assert.strictEqual(route.whatsappReplyKind(reply), 'results', 'it is a list: a number after it is the list\'s');
    // Nothing is left waiting for an answer: "rent", "to buy" or a budget carries on from this search.
    const held = patches.find((patch) => 'pending_search_filters' in patch);
    assert.strictEqual(held.pending_search_filters, null);
    assert.ok(Date.parse(held.rent_or_buy_under_list_at) > Date.now() - 5000);
    await settle();
    const search = calls.find((c) => /FROM properties p/.test(c.sql) && /total_count/.test(c.sql));
    assert.doesNotMatch(search.sql, /p\.listing_type = \$/, 'to rent and to buy together');
  });

  // Nothing live there: no list, and the question is asked first, as before.
  await withFakeDb(() => null, async () => {
    assert.strictEqual(await route.homesShownBeforeAsking({ phone: '+256700000951', lang: 'en', filters, text: 'house in Masaka' }), '');
    assert.strictEqual(route.rentOrBuyQuestion(filters), 'Happy to help you find a house in Masaka 🏡 Do you want to *rent* or to *buy*? And what is your budget?');
  });

  // Both places that used to ask first now look first.
  const source = read('routes', 'whatsapp.js');
  const asked = source.split('if (asksRentOrBuyFirst(naturalFilters)) {').length - 1;
  const looked = (source.match(/asksRentOrBuyFirst\(naturalFilters\)\) \{\s+(?:\/\/[^\n]*\n\s+)*const first = await showOrAskRentOrBuy\(/g) || []).length;
  assert.strictEqual(asked, 2);
  assert.strictEqual(looked, 2);
});

test('with something live it is shown and nothing is left waiting; with nothing live the question is asked and the search kept', async () => {
  const filters = route.extractNaturalSearchFilters('house in Masaka', {}, 'any', {});
  const patches = [];
  const database = (rows) => (sql, params) => {
    if (/FROM properties p/.test(sql) && /COUNT\(\*\) OVER\(\) AS total_count/.test(sql)) return { rows };
    if (/UPDATE whatsapp_sessions/.test(sql)) { patches.push(JSON.parse(params[0])); return { rows: [] }; }
    return null;
  };
  await withFakeDb(database(MASAKA), async () => {
    const shown = await route.showOrAskRentOrBuy({ phone: '+256700000953', lang: 'en', filters, text: 'house in Masaka' });
    assert.strictEqual(shown.nextStep, 'main_menu', 'a number, CONTACT, "rent" or a budget can all come next');
    assert.ok(shown.message.endsWith(route.RENT_OR_BUY_AFTER_LIST));
    await settle();
  });
  // One or two found: there is nothing to narrow, and more is looked for.
  await withFakeDb(database(MASAKA.slice(0, 2).map((row) => ({ ...row, total_count: 2 }))), async () => {
    const shown = await route.showOrAskRentOrBuy({ phone: '+256700000953', lang: 'en', filters, text: 'house in Masaka' });
    assert.ok(shown.message.endsWith('\n\nTo *rent* or to *buy*? Tell me, with your budget, and I will look for more for you.'), shown.message);
    await settle();
  });
  patches.length = 0;
  await withFakeDb(database([]), async () => {
    const asked = await route.showOrAskRentOrBuy({ phone: '+256700000953', lang: 'en', filters, text: 'house in Masaka', saidSoFar: 'a house · Masaka' });
    assert.deepStrictEqual(asked, { message: 'Happy to help you find a house in Masaka 🏡 Do you want to *rent* or to *buy*? And what is your budget?', nextStep: 'search_area' });
    const held = patches.find((patch) => patch.pending_search_filters);
    assert.strictEqual(held.pending_search_filters.rentOrBuyAsked, true);
    assert.strictEqual(held.pending_search_filters.area, 'Masaka');
    assert.strictEqual(held.natural_query_text, 'a house · Masaka');
  });
});

test('land priced by the acre says so', () => {
  const acres = { id: idOf(40), title: '40 square miles for sale in Masaka', listing_type: 'land', transaction_type: 'sale', district: 'Masaka', price: 6000000, price_period: 'acre' };
  assert.strictEqual(cards.formatWhatsappPropertyPrice(acres), 'USh 6M/acre');
  assert.strictEqual(cards.whatsappPriceWords(acres), 'USh 6M an acre');
  assert.strictEqual(cards.whatsappPriceWords({ ...acres, price: 3500000, price_period: 'decimal' }), 'USh 3.5M a decimal');
  assert.strictEqual(cards.whatsappPriceWords({ ...acres, price: 25000000, price_period: 'plot' }), 'USh 25M a plot');
  // A plot at one price, a house for sale and a rental are as they were.
  assert.strictEqual(cards.whatsappPriceWords({ ...acres, price_period: 'once' }), 'USh 6M');
  assert.strictEqual(cards.whatsappPriceWords({ listing_type: 'sale', price: 250000000, price_period: 'once' }), 'USh 250M');
  assert.strictEqual(cards.whatsappPriceWords({ listing_type: 'rent', price: 900000, price_period: 'month' }), 'USh 900K a month');
  assert.strictEqual(cards.formatWhatsappPropertyPrice({ listing_type: 'land', transaction_type: 'sale', price: 80000000, price_period: 'month' }), 'USh 80M');
});

test('the agents go between the list and the question, which stays the last thing said', async () => {
  const list = cards.buildWhatsappPropertySearchReply(MASAKA, { location: 'Masaka', searchType: 'any' });
  const asked = `Here is what I have for a house:\n${list}\n\n${route.RENT_OR_BUY_AFTER_LIST}`;
  const database = (sql, params) => {
    if (/AS source_tier/.test(sql) && /substr\(p\.id::text, 1, 8\) = ANY/.test(sql)) return { rows: [{ code: codeOf(1), agent_id: KATO, agent_name: 'Kato Daniel' }].filter((row) => params[0].includes(row.code)) };
    if (/FROM agents a/.test(sql) && /approved_listing_count/.test(sql)) {
      return { rows: [{ id: KATO, full_name: 'Kato Daniel', company_name: '', created_at: '2026-01-05T08:00:00Z', user_id: null, status: 'approved', verification_reason: '[DIRECT_AGENT_AUTHORISED]', approved_listing_count: 3 }] };
    }
    return null;
  };
  shortLinks.clearAgentShortLinkCache();
  await withFakeDb(database, async () => {
    const sent = await route.withAgentsOnTheList(asked);
    // The agents, then the found-online terms, then the question (19 Dec 2026).
    assert.ok(sent.endsWith([
      'Tap a link for the photos, the map and who to contact.',
      '',
      '👔 *The agents on this list, and their pages*',
      'Kato Daniel — makaug.com/a/kato',
      '',
      cards.foundOnlineTermsLine(),
      '',
      'To *rent* or to *buy*? Tell me, with your budget, and I will narrow it down.'
    ].join('\n')), sent);
    assert.strictEqual(sent.split(route.RENT_OR_BUY_AFTER_LIST).length - 1, 1, 'asked once');
  });
  shortLinks.clearAgentShortLinkCache();
});

test('"both" to the question under the list is told the list has both', async () => {
  const list = cards.buildWhatsappPropertySearchReply(MASAKA, { location: 'Masaka', searchType: 'any' });
  const now = new Date().toISOString();
  const session = { last_results: MASAKA.map((row) => row.id), last_results_shown: 4, last_results_at: now, rent_or_buy_under_list_at: now };
  const database = (sql, params) => {
    if (/FROM outbound_message_queue/.test(sql)) return { rows: [{ text: `${list}\n\n${route.RENT_OR_BUY_AFTER_LIST}` }] };
    if (/FROM properties/.test(sql) && /ANY\(\$1::uuid\[\]\)/.test(sql)) return { rows: MASAKA.filter((row) => params[0].includes(row.id)) };
    return null;
  };
  const say = (text, sessionData = session) => route.handleResultsReply({ phone: '256700000952', step: 'main_menu', text, sessionData });
  await withFakeDb(database, async () => {
    for (const text of ['both', 'Both', 'either', 'any', "it doesn't matter"]) {
      assert.strictEqual((await say(text)).message, 'That list has both: each one says whether it is to rent or for sale. Tell me your budget, or how many bedrooms, and I will narrow it down.', text);
    }
    // "Rent", "to buy" and a budget are a search, carried on from this one: not answered here.
    for (const text of ['rent', 'to buy', 'under 1m', 'rent, 800k']) assert.strictEqual(await say(text), null, text);
    // A number is still that property.
    assert.match((await say('2')).message, new RegExp(`makaug\\.com/p/${codeOf(2)} · photos and map`));
    // A list that did not ask, or asked more than half an hour ago, is not answered so.
    assert.strictEqual(await say('both', { ...session, rent_or_buy_under_list_at: null }), null);
    const old = new Date(Date.now() - 31 * 60000).toISOString();
    assert.strictEqual(await say('both', { ...session, last_results_at: old, rent_or_buy_under_list_at: old }), null);
  });
});

test('a town that is its district is said once on its card', () => {
  const card = cards.buildWhatsappPropertyPickCard(MASAKA[0]);
  assert.match(card, /\n📍 Masaka\n/);
  assert.doesNotMatch(card, /Masaka, Masaka/);
  assert.match(cards.buildWhatsappPropertyPickCard({ ...MASAKA[0], area: 'Nyendo' }), /\n📍 Nyendo, Masaka\n/);
});
