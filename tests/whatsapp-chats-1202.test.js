'use strict';

/**
 * What the first day of the list of ten showed, 2 Dec 2026.
 *
 * One message came in overnight. At 06:22 in Kampala a renter answered "More"
 * to the list she had been sent at 18:17 the evening before, which had told
 * her "MORE for more". She got the main menu. The one-bedroom flat at her
 * budget was the fifth of five, and she had been shown three.
 *
 * Her conversation, and the other renter's of the same day, were then replayed
 * against the rentals that were really live around them. Both had been told
 * nothing was live at their budget while something was:
 *
 * - "One bedroom apartment in Kulambiro or ntinda for less than 800k": a
 *   "1 Bedroom & Sitting Room for Rent Kulambiro" at USh 600,000 was live. It
 *   does not say "apartment", and four in five of our rentals have no kind
 *   on file. Two places named were also never filled up with what is close by.
 * - "What about studios?" lost her 800k and opened with a four-bedroom house
 *   at USh 7.6M; "Studio apartment in Kulambiro or Kisaasi" was read as any
 *   apartment.
 * - "1 bedroom in kiwatule, 800k": ",one bedroom&sitting room for rent in
 *   kiwatule at 800k ugx" was live with no bedrooms on file, because only the
 *   singular ("1 bedroom") was read when adverts found online are taken in.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.WHATSAPP_DELIVERY_MODE = 'web_bridge';

const test = require('node:test');
const assert = require('node:assert');

// The CRM keeps its own one-lead rule and is not what is tested here.
const leadService = require('../services/leadService');
leadService.createLead = async () => ({ id: 'crm-lead' });

const db = require('../config/database');
const cards = require('../services/whatsappPropertyCardService');
const { bedroomsFromText } = require('../services/socialPlatformPostDiscoveryService');
const route = require('../routes/whatsapp').__test;

/** What the bot does once its reply is written is given a moment to finish. */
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

/** A home to rent, as a search hands it over. `who` is 'kato', 'owner' or 'online'. */
function home(n, who, { area = 'Kisaasi', beds = 1, price = 700000, type = 'apartment', title = '', ...more } = {}) {
  const online = who === 'online';
  const agent = who === 'kato';
  return {
    id: idOf(n),
    title: title || `${beds}-bed ${type} for rent in ${area}`,
    listing_type: 'rent',
    property_type: type,
    area,
    district: 'Kampala',
    bedrooms: beds,
    price,
    price_period: 'month',
    status: 'approved',
    agent_id: agent ? KATO : null,
    agent_name: agent ? 'Kato Daniel' : null,
    lister_name: agent ? 'Kato Daniel' : 'Testa Owner',
    lister_phone: online ? null : '256700000201',
    source: online ? 'found_online_property_source_v1' : (agent ? 'whatsapp_employee_intake' : 'website'),
    listed_via: online ? 'found_online' : (agent ? 'whatsapp' : 'website'),
    extra_fields: online ? { found_online: true, source_platform: 'TikTok' } : {},
    source_tier: online ? 2 : (agent ? 0 : 1),
    ...more
  };
}

const hoursAgo = (hours) => new Date(Date.now() - hours * 3600000).toISOString();

// ── 1. A reply to a list, the next morning ──────────────────────────────────

const FIVE = [
  home(1, 'online', { price: 400000 }), home(2, 'online', { price: 700000 }), home(3, 'online', { beds: 2, price: 800000, type: 'house' }),
  home(4, 'online', { beds: 2, price: 700000, type: 'house' }), home(5, 'online', { price: 800000 })
];
// The list as it was sent until 1 Dec 2026: three of the five, and what to type.
const LIST_OF_THREE = [
  'Here is what I have for a 1-bedroom home to rent up to USh 800,000/month:',
  '🔎 *5 homes to rent in Kisaasi*',
  '',
  ...FIVE.slice(0, 3).flatMap((row, i) => [`*${i + 1}* · ${row.bedrooms} bedrooms, Kisaasi`, `      *USh ${row.price / 1000}K a month*`, `      makaug.com/p/${row.id.slice(0, 8)}`]),
  '',
  'Reply *1*, *2* or *3* to see one, *MORE* for more.',
  'See all 5: makaug.com/to-rent?listing_type=rent&area=Kisaasi'
].join('\n');
const sessionAfterThree = (hours) => ({
  last_results: FIVE.map((row) => row.id),
  last_results_shown: 3,
  last_results_at: hoursAgo(hours),
  last_results_total: 5,
  last_results_url: 'makaug.com/to-rent?listing_type=rent&area=Kisaasi'
});

/** The last thing we said to them, the properties by id, and what is written to their session. */
function chatDb({ lastText = '', rows = FIVE, patches = [] } = {}) {
  return (sql, params) => {
    if (/FROM outbound_message_queue/.test(sql) && /ORDER BY created_at DESC\s+LIMIT 1/.test(sql)) return { rows: [{ text: typeof lastText === 'function' ? lastText() : lastText }] };
    if (/FROM properties/.test(sql) && /ANY\(\$1::uuid\[\]\)/.test(sql)) return { rows: rows.filter((row) => params[0].includes(row.id)) };
    if (/FROM properties\s+WHERE \(\$1::text <> '' AND id::text = \$1\)/.test(sql)) return { rows: rows.filter((row) => row.id === params[0]) };
    if (/UPDATE whatsapp_sessions/.test(sql)) { patches.push(JSON.parse(params[0])); return { rows: [] }; }
    return null;
  };
}

test('"More" the next morning is still about the list she was sent: the rest of it, not the menu', async () => {
  assert.strictEqual(route.whatsappReplyKind(LIST_OF_THREE), 'results', 'a list from before 1 Dec is still known for a list');
  for (const said of ['More', 'MORE', 'more please', 'Another one', 'show me more']) {
    const patches = [];
    await withFakeDb(chatDb({ lastText: LIST_OF_THREE, patches }), async () => {
      const reply = await route.handleResultsReply({ phone: '256700000931', step: 'main_menu', text: said, sessionData: sessionAfterThree(13) });
      assert.ok(reply, `"${said}", thirteen hours on`);
      const lines = reply.message.split('\n');
      assert.strictEqual(lines[0], '🔎 *More you might like*');
      assert.ok(reply.message.includes(`*4.* `) && reply.message.includes(`makaug.com/p/${codeOf(4)}`), 'the fourth');
      assert.ok(reply.message.includes(`*5.* `) && reply.message.includes(`makaug.com/p/${codeOf(5)}`), 'and the fifth: the one-bedroom flat at her budget');
      for (const n of [1, 2, 3]) assert.ok(!reply.message.includes(codeOf(n)), 'not the three she had');
      assert.doesNotMatch(reply.message, /List a property|Search properties|Reply \*\d/);
      assert.strictEqual(patches.at(-1).last_results_shown, 5, 'and now all five have been shown');
    });
  }
});

test('the next morning a number, "contact" and "the first one" are the list\'s too', async () => {
  const session = sessionAfterThree(13);
  await withFakeDb(chatDb({ lastText: LIST_OF_THREE }), async () => {
    const say = (text) => route.handleResultsReply({ phone: '256700000931', step: 'main_menu', text, sessionData: session });
    const two = await say('2');
    assert.ok(two.message.includes(`makaug.com/p/${codeOf(2)} · photos and map`), 'its card');
    assert.strictEqual((await say('contact')).message, 'Which one would you like? Tell me its number on the list (for example *2*) and I will put you in touch with whoever listed it.');
    const first = await say('the first one');
    assert.ok(first.message.includes(`https://makaug.com/property/${idOf(1)}`), 'who holds the first');
    assert.strictEqual(await say('4'), null, 'the fourth had not been shown: not a number of hers yet');
    assert.strictEqual(await say('2 bedroom house in Kira under 1m'), null, 'a new search is a new search');
    await settle();
  });
});

test('past the half hour a list is theirs to answer only while it is the last thing we said, and for two days', async () => {
  const asks = ['More', '2', 'contact', 'I want number 2', 'the first one'];
  // Something else has been said to them since: a person on our team, the menu they got on 2 Dec, a notice.
  const since = [
    'Thank you. A member of our team will reply to you here soon.',
    'I can help with that. Tell me what you need in one sentence, or pick:\n1️⃣ List a property\n2️⃣ Search properties\n3️⃣ Find an agent\n6️⃣ Talk to a person',
    'Hi 👋 Sorry we missed your call this morning.\n\nPhillip, makaug.com',
    route.welcomeMessage('en', {})
  ];
  for (const lastText of since) {
    await withFakeDb(chatDb({ lastText }), async () => {
      for (const text of asks) {
        assert.strictEqual(await route.handleResultsReply({ phone: '256700000931', step: 'main_menu', text, sessionData: sessionAfterThree(13) }), null, `"${text}" after "${lastText.slice(0, 30)}"`);
      }
    });
  }
  await withFakeDb(chatDb({ lastText: LIST_OF_THREE }), async () => {
    const at = (hours, text, step = 'main_menu') => route.handleResultsReply({ phone: '256700000931', step, text, sessionData: sessionAfterThree(hours) });
    assert.ok(await at(47, 'More'), 'the second morning');
    for (const text of asks) assert.strictEqual(await at(49, text), null, `"${text}" two days on`);
    assert.strictEqual(await at(13, '2', 'listing_type'), null, 'a number in the listing questions is theirs');
    await settle();
  });
  // Inside the half hour it is as it was: in words it is the list's whatever was said; a number alone is the menu's.
  await withFakeDb(chatDb({ lastText: 'Thank you. A member of our team will reply to you here soon.' }), async () => {
    const soon = (text) => route.handleResultsReply({ phone: '256700000931', step: 'main_menu', text, sessionData: sessionAfterThree(0.2) });
    assert.ok(await soon('I want number 2'));
    assert.strictEqual(await soon('2'), null);
    assert.strictEqual(await soon('More'), null);
    await settle();
  });
});

test('"More" the next morning, after a list that showed all there was, is the request the team is given', async () => {
  const four = FIVE.slice(0, 4);
  const list = cards.buildWhatsappPropertySearchReply(four, { location: 'Kisaasi', searchType: 'rent' });
  assert.strictEqual(route.whatsappReplyKind(list), 'results');
  const session = {
    last_results: four.map((row) => row.id),
    last_results_shown: 4,
    last_results_at: hoursAgo(13),
    last_results_total: null,
    last_results_url: null,
    // What she asked the evening before: too old to carry into a new search, not too old to say what "more" is more of.
    last_search_brief: { at: hoursAgo(13), search_type: 'rent', area: 'Kisaasi', max_budget_ugx: 800000, budget_period: 'month', beds_min: 1, query: '1 bedroom in kisaasi under 800k' }
  };
  assert.strictEqual(route.recentSearchBrief(session), null, 'six hours is past');
  assert.strictEqual(route.searchBriefKeptWithList(session).area, 'Kisaasi');
  assert.strictEqual(route.searchBriefKeptWithList({ last_search_brief: { ...session.last_search_brief, at: hoursAgo(49) } }), null);

  const patches = [];
  await withFakeDb(chatDb({ lastText: list, rows: four, patches }), async (calls) => {
    const more = await route.handleResultsReply({ phone: '256700000931', step: 'main_menu', text: 'More', sessionData: session });
    assert.strictEqual(more.message, 'That is all I have live in Kisaasi within USh 800,000/month right now, so I have passed your request to our team. They will ask our agents in Kisaasi and send you what they find here.');
    await settle();
    const saved = calls.find((c) => /INSERT INTO property_leads/.test(c.sql));
    assert.ok(saved, 'and it is on the lead desk');
    assert.deepStrictEqual(saved.params.slice(0, 4), ['256700000931', 'Kisaasi', 'rent', 800000]);
    const again = await route.handleResultsReply({ phone: '256700000931', step: 'main_menu', text: 'more', sessionData: { ...session, ...patches.at(-1) } });
    assert.strictEqual(again.message, 'That is all I have live in Kisaasi within USh 800,000/month right now. Our team already has your request and will send you what they find here.');
    // With more on the site than the list had room for, she is told where they are.
    const many = await route.handleResultsReply({ phone: '256700000931', step: 'main_menu', text: 'more', sessionData: { ...session, last_results_total: 23, last_results_url: 'makaug.com/to-rent?listing_type=rent&area=Kisaasi' } });
    assert.match(many.message, /^There are 23 in all\. Every one of them is here, with photos and the map:\nmakaug\.com\/to-rent\?listing_type=rent&area=Kisaasi\n/);
    await settle();
  });
});

test('one picked from the list the next morning leaves the rest of it to be picked from', async () => {
  const card = cards.buildWhatsappPropertyPickCard(FIVE[1]);
  for (const [hours, kept] of [[13, true], [47, true], [49, false]]) {
    const patches = [];
    const session = sessionAfterThree(hours);
    const database = (sql, params) => {
      if (/SELECT session_data FROM whatsapp_sessions/.test(sql)) return { rows: [{ session_data: session }] };
      if (/FROM properties WHERE substr\(id::text, 1, 8\) = ANY/.test(sql)) return { rows: FIVE.filter((row) => params[0].includes(row.id.slice(0, 8))).map((row) => ({ id: row.id })) };
      if (/UPDATE whatsapp_sessions/.test(sql)) { patches.push(JSON.parse(params[0])); return { rows: [] }; }
      return null;
    };
    await withFakeDb(database, async () => {
      await route.rememberResultsShown('256700000931', card);
      assert.strictEqual(patches.length, 1);
      assert.strictEqual(patches[0].listing_enquiry_property_id, FIVE[1].id);
      if (kept) assert.strictEqual(patches[0].last_results, undefined, `${hours} hours on, the list is left as it is`);
      else assert.deepStrictEqual(patches[0].last_results, [FIVE[1].id], 'two days on, the one they have is the only one');
    });
  }
});

// ── 2. Several places named are filled up with the closest, as one place is ──

const KULAMBIRO = { lat: 0.3744, lng: 32.6089, label: 'Kulambiro' };
const NTINDA = { lat: 0.3536, lng: 32.6117, label: 'Ntinda' };
const TWO_PLACES = [{ key: 'kampala:kulambiro', name: 'Kulambiro' }, { key: 'kampala:ntinda', name: 'Ntinda' }];

function lookups({ nearby = () => [], place = () => [], points = { kulambiro: KULAMBIRO, ntinda: NTINDA } } = {}) {
  const asked = [];
  return {
    asked,
    deps: {
      resolveAreaPoint: (area) => points[String(area).toLowerCase()] || null,
      findPropertiesNearWhatsappWithFilters: async (searchType, point, filters, miles) => {
        const from = Math.abs(point.lat - KULAMBIRO.lat) < 1e-6 ? 'Kulambiro' : 'Ntinda';
        asked.push({ look: 'nearby', from, miles, filters });
        return { rows: nearby(from, miles, filters), usedNearestFallback: false };
      },
      findPropertiesByNaturalFilters: async (filters) => { asked.push({ look: 'place', filters }); return place(filters); }
    }
  };
}

test('two places named: what is close to either of them, nearest first, each said from the place it is nearest to', async () => {
  const found = [home(1, 'online', { area: 'Kulambiro', price: 1300000 }), home(2, 'online', { area: 'Ntinda', price: 1400000 })];
  const filters = { searchType: 'rent', area: 'Kulambiro', searchAreas: TWO_PLACES, searchAreaLabel: 'Kulambiro and Ntinda', bedsMin: 1, maxBudgetUgx: 800000 };
  const kisaasi = home(3, 'online', { area: 'Kisaasi', price: 800000 });
  const kyanja = home(4, 'online', { area: 'Kyanja', price: 800000 });
  const kiwatule = home(5, 'online', { area: 'Kiwatule', price: 750000 });
  const big = home(6, 'kato', { area: 'Kisaasi', beds: 3, price: 800000 });
  const { asked, deps } = lookups({
    nearby: (from, miles) => {
      if (miles !== 3) return [];
      return from === 'Kulambiro'
        ? [{ ...kyanja, distance_km: 1.7 }, { ...kisaasi, distance_km: 2.3 }, { ...big, distance_km: 2.3 }, { ...found[0], distance_km: 0.1 }]
        : [{ ...kiwatule, distance_km: 1.2 }, { ...kisaasi, distance_km: 2.9 }, { ...kyanja, distance_km: 4.1 }];
    },
    place: (f) => (Number(f.maxBudgetUgx) === 1600000 ? [found[0], home(7, 'online', { area: 'Ntinda', price: 1500000 })] : [])
  });
  const rows = await route.withCloseMatches(found, filters, deps);
  assert.deepStrictEqual(rows.map((row) => [row.id, row.close_match || '', row.distance_label || '']), [
    [idOf(1), '', ''], [idOf(2), '', ''],
    [idOf(5), 'nearby', '1.2 km (0.7 mi) from Ntinda'],
    [idOf(4), 'nearby', '1.7 km (1.1 mi) from Kulambiro'],
    [idOf(3), 'nearby', '2.3 km (1.4 mi) from Kulambiro'],
    [idOf(7), 'above_budget', '']
  ], 'what was found; then close to either place, nearest first; a three-bedroom is not close to one bedroom');
  // Each place is looked around, at each distance, with the places let go and everything else kept.
  const near = asked.filter((a) => a.look === 'nearby');
  assert.deepStrictEqual(near.map((a) => `${a.from} ${a.miles}`), ['Kulambiro 3', 'Ntinda 3', 'Kulambiro 6', 'Ntinda 6', 'Kulambiro 10', 'Ntinda 10']);
  for (const a of near) assert.deepStrictEqual([a.filters.area, a.filters.searchAreas, a.filters.bedsMin, a.filters.maxBudgetUgx], [null, null, 1, 800000]);
  // Just above the budget is still looked for in the places they named.
  assert.deepStrictEqual(asked.filter((a) => a.look === 'place').map((a) => [a.filters.searchAreas.length, a.filters.maxBudgetUgx]), [[2, 1600000]]);

  // A place nobody can put on the map is passed over; with none of them on it, the rest is still looked for.
  const one = lookups({ points: { ntinda: NTINDA }, nearby: (from) => (from === 'Ntinda' ? [{ ...kiwatule, distance_km: 1.2 }] : []) });
  assert.deepStrictEqual((await route.withCloseMatches(found, filters, one.deps)).map((row) => row.id), [idOf(1), idOf(2), idOf(5)]);
  assert.ok(one.asked.filter((a) => a.look === 'nearby').every((a) => a.from === 'Ntinda'));
  const none = lookups({ points: {}, place: (f) => (Number(f.maxBudgetUgx) === 1600000 ? [home(7, 'online', { area: 'Ntinda', price: 1500000 })] : []) });
  none.deps.areaPointFromListings = async () => null;
  assert.deepStrictEqual((await route.withCloseMatches(found, filters, none.deps)).map((row) => row.id), [idOf(1), idOf(2), idOf(7)]);
  // A road is already the wider look: as it was found.
  const road = lookups({ nearby: () => [{ ...kisaasi, distance_km: 1 }] });
  assert.deepStrictEqual(await route.withCloseMatches(found, { ...filters, road: { key: 'kisaasi-road', name: 'Kisaasi Road' } }, road.deps), found);
  assert.strictEqual(road.asked.length, 0);
});

// ── 3. "Apartment", with the bedrooms said, is a home of that size ───────────

test('the word for a home is let go before the budget: a flat with its bedrooms said, as a house already was', () => {
  for (const [filters, yes] of [
    [{ propertyType: 'house' }, true], [{ propertyType: 'Houses' }, true], [{ propertyType: 'home', bedsMin: 3 }, true],
    [{ propertyType: 'apartment', bedsMin: 1 }, true], [{ propertyType: 'flat', bedsMin: 2 }, true], [{ propertyType: 'Apartments', bedsMin: 2 }, true],
    // An apartment with no bedrooms said could be answered with a single room: the word stays.
    [{ propertyType: 'apartment' }, false], [{ propertyType: 'flat', bedsMin: 0 }, false],
    // These say what they are, and stay.
    [{ propertyType: 'studio' }, false], [{ propertyType: 'single room' }, false], [{ propertyType: 'bungalow', bedsMin: 3 }, false],
    [{ propertyType: 'retail shop' }, false], [{ bedsMin: 2 }, false], [{}, false], [null, false]
  ]) assert.strictEqual(route.homeWordGivesWay(filters), yes, JSON.stringify(filters));
});

test('a one-bedroom flat: the same size in the place whatever it is called comes first of the close ones, and is looked for close by too', async () => {
  const found = [home(1, 'online', { area: 'Kulambiro', price: 700000 })];
  const sittingRoom = home(2, 'online', { area: 'Kulambiro', price: 600000, type: null, title: 'Quick rent deal! 1 Bedroom & Sitting Room for Rent Kulambiro' });
  const fourBeds = home(3, 'kato', { area: 'Kulambiro', beds: 4, price: 800000, type: 'house' });
  const flatNearby = home(4, 'online', { area: 'Kyanja', price: 800000 });
  const houseNearby = home(5, 'online', { area: 'Kisaasi', price: 400000, type: null, title: 'House for rent 1 bedroom 1 bathroom kitchen sitting room' });
  const filters = { searchType: 'rent', area: 'Kulambiro', bedsMin: 1, propertyType: 'apartment', maxBudgetUgx: 800000 };
  const { asked, deps } = lookups({
    place: (f) => (!f.propertyType && Number(f.maxBudgetUgx) === 800000 ? [found[0], sittingRoom, fourBeds] : []),
    nearby: (_from, miles, f) => {
      if (miles !== 3) return [];
      return f.propertyType ? [{ ...flatNearby, distance_km: 1.7 }] : [{ ...flatNearby, distance_km: 1.7 }, { ...houseNearby, distance_km: 1.8 }];
    }
  });
  const rows = await route.withCloseMatches(found, filters, deps);
  assert.deepStrictEqual(rows.map((row) => [row.id, row.close_match || '']), [
    [idOf(1), ''],
    [idOf(2), 'other_kind'],
    [idOf(4), 'nearby'],
    [idOf(5), 'nearby']
  ], 'the one-bedroom "sitting room" in Kulambiro, then the flat close by, then the one-bedroom "house" close by; never the four-bedroom');
  assert.deepStrictEqual(asked.map((a) => (a.look === 'place' ? `place ${a.filters.propertyType}/${a.filters.maxBudgetUgx}` : `near ${a.miles} ${a.filters.propertyType}`)), [
    'place null/800000',
    'near 3 apartment', 'near 6 apartment', 'near 10 apartment',
    'near 3 null', 'near 6 null', 'near 10 null',
    'place apartment/1600000'
  ]);
  // A studio is a studio, and an apartment with no bedrooms said stays an apartment: nothing is let go.
  for (const kept of [{ ...filters, propertyType: 'studio', bedsMin: 0 }, { ...filters, bedsMin: 0 }]) {
    const other = lookups({ place: () => [sittingRoom], nearby: () => [] });
    await route.withCloseMatches(found, kept, other.deps);
    assert.ok(other.asked.every((a) => a.filters.propertyType === kept.propertyType), JSON.stringify(kept));
  }
});

test('"a one-bedroom apartment in Kulambiro under 800k" is shown the one-bedroom home there at 600k, not told there is nothing', async () => {
  const sittingRoom = { ...home(2, 'online', { area: 'Kulambiro', price: 600000, type: null, title: 'Quick rent deal! 1 Bedroom & Sitting Room for Rent Kulambiro' }), total_count: '1' };
  const flatsAbove = [home(8, 'online', { area: 'Kulambiro', price: 1300000 }), home(9, 'online', { area: 'Kulambiro', price: 1500000 })];
  const saysApartment = (params) => params.some((value) => typeof value === 'string' && /apartment/i.test(value));
  const withinBudget = (params) => params.includes(800000);
  const database = (sql, params) => {
    if (/INSERT INTO property_leads/.test(sql)) return { rows: [{ id: 'lead-1' }] };
    if (!/FROM properties/.test(sql) || /percentile_cont|GROUP BY/.test(sql)) return null;
    if (/latitude IS NOT NULL AND p\.longitude IS NOT NULL/.test(sql)) return { rows: [] };
    // Nothing that calls itself an apartment is inside the budget; two are above it.
    if (saysApartment(params)) return { rows: withinBudget(params) ? [] : flatsAbove };
    return { rows: withinBudget(params) ? [sittingRoom] : [sittingRoom, ...flatsAbove] };
  };
  await withFakeDb(database, async (calls) => {
    const reply = await route.buildAffordabilityAdviceReply({
      phone: '256700000931',
      text: 'One bedroom apartment in Kulambiro for less than 800k',
      lang: 'en',
      filters: { searchType: 'rent', area: 'Kulambiro', bedsMin: 1, propertyType: 'apartment', maxBudgetUgx: 800000, hasSignal: true }
    });
    await settle();
    const lines = reply.split('\n');
    assert.strictEqual(lines[1], 'Here are the cheapest 1-bedroom places to rent I have in Kulambiro, all within USh 800,000/month:');
    // 19 Dec 2026: the heading also says how many close ones follow.
    assert.strictEqual(lines[2], '🔎 *1 home to rent in Kulambiro* and 2 close to what you asked');
    assert.ok(reply.includes(`makaug.com/p/${codeOf(2)}`), 'the one-bedroom and sitting room at 600k');
    assert.doesNotMatch(reply, /Nothing in Kulambiro is live|passed your request to our team/);
    assert.ok(!calls.some((c) => /INSERT INTO property_leads/.test(c.sql)), 'and nothing goes to the lead desk: it was found');
  });
  // With nothing of that size inside the budget whatever it is called, it is still the team's, as before.
  const nothingInside = (sql, params) => {
    if (/INSERT INTO property_leads/.test(sql)) return { rows: [{ id: 'lead-1' }] };
    if (!/FROM properties/.test(sql) || /percentile_cont|GROUP BY/.test(sql)) return null;
    if (/latitude IS NOT NULL AND p\.longitude IS NOT NULL/.test(sql)) return { rows: [] };
    return { rows: withinBudget(params) ? [] : (saysApartment(params) ? flatsAbove : [...flatsAbove]) };
  };
  await withFakeDb(nothingInside, async (calls) => {
    const reply = await route.buildAffordabilityAdviceReply({
      phone: '256700000931',
      text: 'One bedroom apartment in Kulambiro for less than 800k',
      lang: 'en',
      filters: { searchType: 'rent', area: 'Kulambiro', bedsMin: 1, propertyType: 'apartment', maxBudgetUgx: 800000, hasSignal: true }
    });
    await settle();
    assert.match(reply, /Nothing in Kulambiro is live at USh 800,000\/month yet, so I have passed your request to our team\./);
    assert.match(reply, /Meanwhile, here are the cheapest 1-bedroom apartments to rent I have in Kulambiro right now:/);
    assert.ok(calls.some((c) => /INSERT INTO property_leads/.test(c.sql)));
  });
});

// ── 4. A smaller home keeps the budget ──────────────────────────────────────

test('"What about studios?" after a one-bedroom flat under 800k keeps the 800k; a bigger home is a new budget', () => {
  const brief = (more = {}) => ({ last_search_brief: { at: new Date().toISOString(), search_type: 'rent', area: 'Kulambiro', max_budget_ugx: 800000, budget_period: 'month', beds_min: 1, property_type: 'apartment', ...more } });
  const next = (filters, session = brief()) => route.continueFromLastSearch({ searchType: 'any', hasSignal: true, ...filters }, session);

  const studios = next({ propertyType: 'studio' });
  assert.deepStrictEqual([studios.propertyType, studios.maxBudgetUgx, studios.budgetPeriod, studios.searchType, studios.area], ['studio', 800000, 'month', 'rent', 'Kulambiro']);
  assert.ok(!(Number(studios.bedsMin) > 0), 'a studio does not take the one bedroom with it');
  // Smaller, or the same size called something else.
  for (const smaller of [{ propertyType: 'single room' }, { propertyType: 'double room' }, { bedsMin: 1 }, { bedsMin: 1, propertyType: 'house' }]) {
    assert.strictEqual(next(smaller).maxBudgetUgx, 800000, JSON.stringify(smaller));
  }
  assert.strictEqual(next({ bedsMin: 1 }, brief({ beds_min: 2, max_budget_ugx: 1000000 })).maxBudgetUgx, 1000000, 'one bedroom after two');
  // Bigger: the budget for a room is not the budget for two bedrooms (23 Nov 2026, as it was).
  for (const bigger of [{ bedsMin: 2 }, { bedsMin: 3, propertyType: 'house' }]) {
    assert.ok(!(Number(next(bigger).maxBudgetUgx) > 0), JSON.stringify(bigger));
  }
  const afterARoom = brief({ beds_min: 0, property_type: 'single room', max_budget_ugx: 150000 });
  for (const bigger of [{ bedsMin: 2 }, { bedsMin: 1 }, { propertyType: 'studio' }, { propertyType: 'double room' }]) {
    assert.ok(!(Number(next(bigger, afterARoom).maxBudgetUgx) > 0), `after a single room at 150k: ${JSON.stringify(bigger)}`);
  }
  assert.strictEqual(next({ propertyType: 'single room' }, afterARoom).maxBudgetUgx, 150000);
  // Words that do not say how big ("a house") are not known to be smaller.
  assert.ok(!(Number(next({ propertyType: 'house' }).maxBudgetUgx) > 0));
  // A budget of their own is theirs.
  assert.strictEqual(next({ propertyType: 'studio', maxBudgetUgx: 500000 }).maxBudgetUgx, 500000);

  assert.deepStrictEqual([['single room', 0], ['studio', 0], ['double room', 0], ['apartment', 1], ['house', 3], ['house', 0], ['', 0]].map(([h, b]) => route.homeSizeOf(h, b)), [0.25, 0.5, 0.75, 1, 3, null, null]);
});

test('"Studio apartment" is a studio', () => {
  const kind = (text) => route.extractNaturalSearchFilters(text, {}, 'any', {}).propertyType;
  for (const text of ['Studio apartment in Kulambiro or Kisaasi', 'studio flat in Ntinda under 600k', 'Studio room for rent in Kyanja', 'studio apartments in Kira', 'What about studios?']) {
    assert.strictEqual(kind(text), 'studio', text);
  }
  assert.strictEqual(kind('2 bedroom apartment in Kira'), 'apartment');
  assert.strictEqual(kind('One bedroom apartment in Kulambiro or ntinda for less than 800k'), 'apartment');
  assert.strictEqual(kind('single room in Kireka'), 'single room');
});

// ── 5. When the kind of home is not there at any price ──────────────────────

test('no studio in the places at any price: the studios close by come before whatever else is there', async () => {
  const filters = { searchType: 'rent', area: 'Kulambiro', searchAreas: TWO_PLACES, searchAreaLabel: 'Kulambiro and Ntinda', propertyType: 'studio', maxBudgetUgx: 800000 };
  const studio = (n, area, price, km) => ({ ...home(n, 'online', { area, price, beds: null, type: null, title: `Studio room for rent in ${area}` }), distance_km: km });
  const flats = [home(8, 'online', { area: 'Kulambiro', price: 1300000 }), home(9, 'online', { area: 'Ntinda', price: 1500000 })];
  const { asked, deps } = lookups({
    place: (f) => (f.propertyType ? [] : flats),
    nearby: (from, miles, f) => {
      if (miles !== 3 || f.propertyType !== 'studio' || Number(f.maxBudgetUgx) !== 800000) return [];
      return from === 'Kulambiro' ? [studio(11, 'Kyanja', 500000, 1.7), studio(12, 'Kisaasi', 600000, 2.3)] : [studio(12, 'Kisaasi', 600000, 2.9)];
    }
  });
  deps.findPropertiesForWhatsapp = async () => [];
  const result = await route.findBroaderPropertyFallback(filters, deps);
  assert.deepStrictEqual(result.rows.map((row) => [row.id, row.distance_label, row.proximity_header]), [
    [idOf(11), '1.7 km (1.1 mi) from Kulambiro', 'within 3 miles of Kulambiro and Ntinda'],
    [idOf(12), '2.3 km (1.4 mi) from Kulambiro', 'within 3 miles of Kulambiro and Ntinda']
  ]);
  assert.strictEqual(result.relaxed.near, true);
  assert.ok(!result.relaxed.budget && !result.relaxed.extras, 'the budget and the kind of home were kept');
  assert.deepStrictEqual(asked.map((a) => a.look), ['place', 'nearby', 'nearby'], 'studios there at any price first; then close by; and what else is there was never asked');

  // No studio close by either: what else is in the places, as before.
  const far = lookups({ place: (f) => (f.propertyType ? [] : flats), nearby: () => [] });
  far.deps.findPropertiesForWhatsapp = async () => [];
  const other = await route.findBroaderPropertyFallback(filters, far.deps);
  assert.deepStrictEqual(other.rows.map((row) => row.id), [idOf(8), idOf(9)]);
  assert.strictEqual(other.relaxed.extras, true);

  // A search that names no kind of home and no bedrooms has nothing to keep: its order is as it was.
  const plain = lookups({ place: () => [], nearby: (_from, miles) => (miles === 3 ? [studio(11, 'Kyanja', 500000, 1.7)] : []) });
  plain.deps.findPropertiesForWhatsapp = async () => [];
  const any = await route.findBroaderPropertyFallback({ searchType: 'rent', area: 'Kulambiro' }, plain.deps);
  assert.deepStrictEqual([any.relaxed.near, any.relaxed.extras], [true, true]);
  assert.strictEqual(plain.asked.filter((a) => a.look === 'nearby')[0].filters.propertyType, null);
});

test('with the kind of home let go, "the lowest I have" is not said of whatever else is there', async () => {
  const flats = [1200000, 1500000].map((price, i) => ({ ...home(8 + i, 'online', { area: 'Kulambiro', price, beds: 2 }), total_count: '2' }));
  const database = (sql, params) => {
    if (/INSERT INTO property_leads/.test(sql)) return { rows: [{ id: 'lead-1' }] };
    if (!/FROM properties p/.test(sql) || /percentile_cont/.test(sql) || /latitude IS NOT NULL/.test(sql)) return null;
    if (params.some((value) => typeof value === 'string' && /studio/i.test(value))) return { rows: [] };
    return /COUNT\(\*\) OVER\(\) AS total_count/.test(sql) ? { rows: flats } : null;
  };
  await withFakeDb(database, async () => {
    const reply = await route.formatNoMatchOrFallbackReply({
      lang: 'en',
      userPhone: '+256700000931',
      searchType: 'rent',
      area: 'Kulambiro',
      queryText: 'What about studios?',
      filters: { searchType: 'rent', area: 'Kulambiro', propertyType: 'studio', maxBudgetUgx: 800000, budgetPeriod: 'month', hasSignal: true }
    });
    await settle();
    const lines = reply.split('\n');
    assert.strictEqual(lines[0], "I don't have any studios to rent *in Kulambiro* under *USh 800,000/month* live on makaug.com right now.");
    assert.strictEqual(lines[3], 'Meanwhile, here is what else I have to rent *in Kulambiro*:');
    assert.doesNotMatch(reply, /The lowest I have|just above your budget/);
  });
});

test('nothing inside the budget: five of the place\'s own nearest it, then what is inside it close by', async () => {
  // "1 bedroom in kiwatule, 800k": twelve one-bedroom homes in Kiwatule from 850k to 1.5M, and four at 800k or under within two miles.
  const inPlace = Array.from({ length: 12 }, (_unused, i) => ({ ...home(20 + i, 'online', { area: 'Kiwatule', price: 850000 + i * 50000 }), total_count: '12' }));
  const closeBy = [750000, 800000, 600000, 700000].map((price, i) => ({ ...home(40 + i, 'online', { area: 'Naalya', price }), latitude: 0.37 + i / 1000, longitude: 32.64, total_count: '4' }));
  const database = (sql, params) => {
    if (/INSERT INTO property_leads/.test(sql)) return { rows: [{ id: 'lead-1' }] };
    if (!/FROM properties p/.test(sql) || /percentile_cont/.test(sql)) return null;
    const budget = params.find((value) => typeof value === 'number' && value >= 100000);
    if (/p\.latitude IS NOT NULL AND p\.longitude IS NOT NULL/.test(sql)) return { rows: budget === 800000 ? closeBy : [] };
    if (/COUNT\(\*\) OVER\(\) AS total_count/.test(sql)) return { rows: budget ? inPlace.filter((row) => row.price <= budget) : inPlace };
    return null;
  };
  await withFakeDb(database, async () => {
    const reply = await route.formatNoMatchOrFallbackReply({
      lang: 'en',
      userPhone: '+256700000113',
      searchType: 'rent',
      area: 'Kiwatule',
      queryText: '1 bedroom in kiwatule, 800k',
      filters: { searchType: 'rent', area: 'Kiwatule', bedsMin: 1, maxBudgetUgx: 800000, hasSignal: true }
    });
    await settle();
    const lines = reply.split('\n');
    assert.strictEqual(lines[0], "I don't have any 1-bedroom places to rent *in Kiwatule* under *USh 800,000/mo* live on makaug.com right now. The lowest I have is *USh 850,000/month*.");
    assert.strictEqual(lines[3], 'Meanwhile, here are the closest 1-bedroom places to rent *in Kiwatule*, just above your budget:');
    const listed = [...reply.matchAll(/makaug\.com\/p\/(e\d{7})/g)].map((m) => Number(m[1].slice(1)));
    assert.strictEqual(listed.length, 10);
    assert.deepStrictEqual(listed.slice(0, 5), [20, 21, 22, 23, 24], 'the five nearest the budget in Kiwatule');
    assert.deepStrictEqual(listed.slice(5, 9).sort(), [40, 41, 42, 43], 'then the four inside it close by');
    assert.strictEqual(listed[9], 25, 'and, with room left, the next one in Kiwatule');
    const close = reply.indexOf(cards.CLOSE_MATCHES_TITLE);
    assert.ok(close > 0 && close < reply.indexOf(`makaug.com/p/${codeOf(40)}`));
  });
});

// ── 6. Smaller things seen on the way ───────────────────────────────────────

test('"1 bedroom", not "1 bedrooms"', () => {
  const one = { ...home(1, 'online', { area: 'Kulambiro', price: 1500000, title: 'Apartment for rent in Kulambiro' }), property_type: 'Apartment' };
  const two = { ...home(2, 'online', { area: 'Kisaasi', beds: 2, price: 900000, title: 'Apartment for rent in Kisaasi' }), property_type: 'Apartment' };
  const reply = cards.buildWhatsappPropertySearchReply([one, two], { location: 'Kulambiro and Kisaasi', searchType: 'rent' });
  assert.match(reply, /\*1\.\* Apartment, Kulambiro · 1 bedroom\n/);
  assert.match(reply, /\*2\.\* Apartment, Kisaasi · 2 bedrooms\n/);
  assert.doesNotMatch(reply, /1 bedrooms/);
});

test('the bedrooms an advert states are read in the plural and in words', () => {
  // Titles as they are on the site, each of them saved with no bedrooms.
  for (const [title, beds] of [
    ['Kulambiro 2bedrooms for rent at 800k ugx/month', 2],
    ['3 bedrooms 2 bathrooms Apartment in Kulambiro 2M per month', 3],
    [',one bedroom&sitting room for rent in kiwatule at 800k ugx, foryourpage', 1],
    ['Apartment for rent location in ntinda Kampala one bedroom', 1],
    ['Ntinda town Apartment for rent with 3bedrooms 3bathrooms', 3],
    ['2 Bedrooms apartment ForRent in Ntinda 1 Million ugx', 2],
    ['One-Bedroom Houses for Rent in Kisaasi Option 1: UGX 650K', 1],
    ['For rent – NAJJERA BULABIRA, One Bedroom Sitting Room UGX', 1],
    ['a 5 bedroomed bungalow in Kira', 5],
    ['4 beds 3 baths, Muyenga', 4]
  ]) assert.strictEqual(bedroomsFromText(title), beds, title);
  // As it always read them.
  for (const [title, beds] of [['1 bedroom apartment in Kyanja at 1.5m', 1], ['3-bedroom apartment for rent in Ntinda', 3], ['2 bed house', 2], ['45 bedroom hotel in Entebbe', 45]]) {
    assert.strictEqual(bedroomsFromText(title), beds, title);
  }
  // A room, a studio or a plot states none; nor does "2 bedsitters".
  for (const title of ['Single room at 350k Kisaasi', 'Studio room for rent in Kyanja at 500k.', 'double room self contained', '2 bedsitters at 300k', 'Plot 50 by 100 in Gayaza', '']) {
    assert.strictEqual(bedroomsFromText(title), null, title);
  }
});
