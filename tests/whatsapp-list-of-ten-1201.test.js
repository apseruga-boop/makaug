'use strict';

/**
 * A search is answered with one list of up to ten, 1 Dec 2026.
 *
 * Since 16 Nov a search showed three, then "Reply *1*, *2* or *3* to see one,
 * *MORE* for more." The owner, reading the day's chats: somebody says they are
 * looking for a five-bedroom house and is told to type 2, or MORE. Get rid of
 * it. Give a list of ten they can check; say which are from our agents and
 * which were found online; name the agents; and when there are not ten, fill
 * it with the closest.
 *
 * So a list is now every one found, up to ten, each with its own link, under
 * the heading that says where it came from. Fewer than ten are filled up with
 * what is close to it, under a heading of their own. Nobody is asked to type
 * a number. The agents on the list are named under it with their pages.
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
const { searchSourceColumnsSql } = require('../utils/searchRankingSql');
const route = require('../routes/whatsapp').__test;

const read = (...parts) => fs.readFileSync(path.join(__dirname, '..', ...parts), 'utf8');

/** What the bot does once its reply is written (a row on the lead desk, a note to the team) is given a moment to finish. */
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
const NABIRYE = 'a9e00002-0000-4000-8000-000000000002';
const idOf = (n) => `d${String(n).padStart(7, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const codeOf = (n) => idOf(n).slice(0, 8);

/** A home to rent, as a search hands it over. `who` is 'kato', 'nabirye', 'owner' or 'online'. */
function home(n, who, { area = 'Kyanja', beds = 2, price = 900000, type = 'apartment', title = '', ...more } = {}) {
  const online = who === 'online';
  const agent = { kato: [KATO, 'Kato Daniel'], nabirye: [NABIRYE, 'Nabirye Faith'] }[who] || null;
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
    agent_id: agent ? agent[0] : null,
    agent_name: agent ? agent[1] : null,
    source: online ? 'found_online_property_source_v1' : (agent ? 'whatsapp_employee_intake' : 'website'),
    listed_via: online ? 'found_online' : (agent ? 'whatsapp' : 'website'),
    extra_fields: online ? { found_online: true, source_platform: 'TikTok' } : {},
    source_tier: online ? 2 : (agent ? 0 : 1),
    ...more
  };
}

// ── 1. The list ─────────────────────────────────────────────────────────────

test('a search is one list of up to ten, each with its link, under where it came from', () => {
  // Twelve found, handed over in no order at all.
  const found = [
    home(1, 'online', { price: 700000 }), home(2, 'kato', { price: 1500000 }), home(3, 'owner', { price: 1200000 }),
    home(4, 'online', { price: 800000 }), home(5, 'nabirye', { price: 950000 }), home(6, 'owner', { price: 1000000 }),
    home(7, 'online', { price: 850000 }), home(8, 'kato', { price: 1100000 }), home(9, 'online', { price: 900000 }),
    home(10, 'online', { price: 990000 }), home(11, 'online', { price: 1050000 }), home(12, 'online', { price: 1300000 })
  ].map((row) => ({ ...row, total_count: 31 }));
  const reply = cards.buildWhatsappPropertySearchReply(found, {
    location: 'Kyanja',
    searchType: 'rent',
    searchResultsUrl: 'https://makaug.com/to-rent?listing_type=rent&area=Kyanja'
  });
  assert.strictEqual(reply, [
    '🔎 *31 homes to rent in Kyanja*',
    '',
    cards.SOURCE_SECTIONS[0].title,
    '*1.* 2-bed apartment, Kyanja',
    '    *USh 1.5M a month*',
    `    👔 Kato Daniel · makaug.com/p/${codeOf(2)}`,
    '*2.* 2-bed apartment, Kyanja',
    '    *USh 950K a month*',
    `    👔 Nabirye Faith · makaug.com/p/${codeOf(5)}`,
    '*3.* 2-bed apartment, Kyanja',
    '    *USh 1.1M a month*',
    `    👔 Kato Daniel · makaug.com/p/${codeOf(8)}`,
    '',
    cards.SOURCE_SECTIONS[1].title,
    '*4.* 2-bed apartment, Kyanja',
    '    *USh 1.2M a month*',
    `    makaug.com/p/${codeOf(3)}`,
    '*5.* 2-bed apartment, Kyanja',
    '    *USh 1M a month*',
    `    makaug.com/p/${codeOf(6)}`,
    '',
    '🌐 *Found online* · found across the web by our search, not posted or checked by us',
    '*6.* 2-bed apartment, Kyanja',
    '    *USh 700K a month*',
    `    makaug.com/p/${codeOf(1)}`,
    '*7.* 2-bed apartment, Kyanja',
    '    *USh 800K a month*',
    `    makaug.com/p/${codeOf(4)}`,
    '*8.* 2-bed apartment, Kyanja',
    '    *USh 850K a month*',
    `    makaug.com/p/${codeOf(7)}`,
    '*9.* 2-bed apartment, Kyanja',
    '    *USh 900K a month*',
    `    makaug.com/p/${codeOf(9)}`,
    '*10.* 2-bed apartment, Kyanja',
    '    *USh 990K a month*',
    `    makaug.com/p/${codeOf(10)}`,
    '',
    'Tap a link for the photos, the map and who to contact.',
    'See all 31: makaug.com/to-rent?listing_type=rent&area=Kyanja',
    '',
    cards.foundOnlineTermsLine()
  ].join('\n'));
  // What the owner asked to be rid of.
  assert.doesNotMatch(reply, /Reply \*\d/);
  assert.doesNotMatch(reply, /MORE/);
  assert.doesNotMatch(reply, /to see (?:one|it|the others?)/);
  assert.strictEqual(cards.WHATSAPP_PROPERTY_SEARCH_PREVIEW_LIMIT, 10);
  assert.strictEqual(route.whatsappReplyKind(reply), 'results');
  assert.strictEqual(cards.shortCodesFromWhatsappReply(reply).length, 10);
});

test('whose a listing is, is read from the listing when the search did not say', () => {
  const bare = (row) => { const { source_tier: _tier, ...rest } = row; return rest; };
  assert.strictEqual(cards.listingSourceTier(bare(home(1, 'kato'))), 0);
  assert.strictEqual(cards.listingSourceTier(bare(home(2, 'owner'))), 1);
  assert.strictEqual(cards.listingSourceTier(bare(home(3, 'online'))), 2);
  // A listing found online and later claimed by nobody is still found online, whoever's id it carries.
  assert.strictEqual(cards.listingSourceTier({ ...bare(home(4, 'online')), agent_id: KATO }), 2);
  assert.strictEqual(cards.listingSourceTier({ ...home(5, 'online'), source_tier: '0' }), 0, 'what the search worked out is taken as it is');
  // The name is an agent's own listing's only, and never a phone number.
  assert.strictEqual(cards.listingAgentName(home(6, 'kato')), 'Kato Daniel');
  assert.strictEqual(cards.listingAgentName({ ...home(7, 'online'), agent_name: 'Kato Daniel' }), '');
  assert.strictEqual(cards.listingAgentName({ ...home(8, 'kato'), agent_name: 'Kato Daniel 0700 000 201' }), 'Kato Daniel');
  assert.strictEqual(cards.listingAgentName({ ...home(9, 'kato'), agent_name: null }), '');
  // "From makaug agents" is said of an agent we can name. One still waiting to
  // be approved has no name here, and their listing goes under "Listed with makaug".
  const waiting = { ...home(10, 'kato'), agent_name: null };
  assert.strictEqual(cards.listSectionTier(waiting), 1);
  assert.strictEqual(cards.listSectionTier(home(11, 'kato')), 0);
  assert.strictEqual(cards.listSectionTier(home(12, 'online')), 2);
  const list = cards.buildWhatsappPropertySearchReply([waiting, home(11, 'kato')], { location: 'Kyanja', searchType: 'rent' });
  assert.ok(list.indexOf(`makaug.com/p/${codeOf(11)}`) < list.indexOf('🏠 *Listed with makaug*'));
  assert.ok(list.indexOf('🏠 *Listed with makaug*') < list.indexOf(`makaug.com/p/${codeOf(10)}`));
});

test('every search hands over whose each listing is, and names only an agent who is with us now', () => {
  const columns = searchSourceColumnsSql('p');
  assert.match(columns, /p\.agent_id, p\.source, p\.listed_via,/);
  assert.match(columns, /AS source_tier,/);
  assert.match(columns, /SELECT ag\.full_name FROM agents ag\s+WHERE ag\.id = p\.agent_id AND ag\.removed_at IS NULL AND ag\.status = 'approved' LIMIT 1\) AS agent_name/);
  const source = read('routes', 'whatsapp.js');
  const selects = (source.match(/\$\{searchSourceColumnsSql\('p'\)\}/g) || []).length;
  assert.ok(selects >= 7, `the searches, the rows of a list and the agents under it (${selects})`);
});

test('one is one: "1 home to rent", and a search that found one is still its card', () => {
  assert.strictEqual(cards.searchNoun('rent', 1), 'home to rent');
  assert.strictEqual(cards.searchNoun('sale', 1), 'property for sale');
  assert.strictEqual(cards.searchNoun('land', 1), 'plot');
  assert.strictEqual(cards.searchNoun('rent', 2), 'homes to rent');
  const only = cards.buildWhatsappPropertySearchReply([home(1, 'kato')], { location: 'Kyanja', searchType: 'rent' });
  assert.strictEqual(only, [
    '🏡 *2-bed apartment for rent in Kyanja*',
    '💰 USh 900K a month',
    '📍 Kyanja, Kampala',
    '👔 makaug agent: Kato Daniel',
    `🔗 makaug.com/p/${codeOf(1)} · photos and map`,
    '',
    "Reply *CONTACT* for the agent's number."
  ].join('\n'));
  assert.strictEqual(route.whatsappReplyKind(only), 'pick');
  const online = cards.buildWhatsappPropertyPickCard(home(2, 'online'));
  assert.match(online, /\n🌐 Found online by our search · not posted or checked by us\n🔗 /);
  assert.match(online, /Reply \*CONTACT\* to see who posted it\.\n\n⚠️ \*Found online\* means [^\n]+ Terms: makaug\.com\/terms$/);
  const owner = cards.buildWhatsappPropertyPickCard(home(3, 'owner'));
  assert.doesNotMatch(owner, /makaug agent|Found online/);
  assert.match(owner, /Reply \*CONTACT\* for the owner's number\.$/);
});

// ── 2. Fewer than ten are filled up with the closest ───────────────────────

// 19 Dec 2026 (Arthur): our agents' first, always, each source under its own
// heading. The close ones are under "Close to what you asked for" inside the
// heading of where they came from, after what was asked for.
test('the close ones go under their own source, say how far, and are not counted as found', () => {
  const rows = [
    home(1, 'online', { beds: 1, price: 800000, total_count: 1 }),
    { ...home(2, 'kato', { area: 'Kisaasi', beds: 1, price: 600000 }), close_match: 'nearby', distance_label: '1.2 km (0.7 mi) from Kyanja' },
    { ...home(3, 'online', { area: 'Kisaasi', price: 750000, title: 'Kisaasi 2 bedrooms 750k' }), close_match: 'nearby', distance_label: '1.3 km (0.8 mi) from Kyanja' },
    { ...home(4, 'owner', { price: 1200000 }), close_match: 'above_budget' }
  ];
  const reply = cards.buildWhatsappPropertySearchReply(rows, { location: 'Kyanja', searchType: 'rent', searchResultsUrl: 'https://makaug.com/to-rent?area=Kyanja' });
  assert.strictEqual(reply, [
    '🔎 *1 home to rent in Kyanja* and 3 close to what you asked',
    '',
    cards.SOURCE_SECTIONS[0].title,
    cards.CLOSE_MATCHES_TITLE,
    '*1.* 1-bed apartment, Kisaasi',
    '    *USh 600K a month* · 1.2 km from Kyanja',
    `    👔 Kato Daniel · makaug.com/p/${codeOf(2)}`,
    '',
    cards.SOURCE_SECTIONS[1].title,
    cards.CLOSE_MATCHES_TITLE,
    '*2.* 2-bed apartment, Kyanja',
    '    *USh 1.2M a month*',
    `    makaug.com/p/${codeOf(4)}`,
    '',
    '🌐 *Found online* · found across the web by our search, not posted or checked by us',
    '*3.* 1-bed apartment, Kyanja',
    '    *USh 800K a month*',
    `    makaug.com/p/${codeOf(1)}`,
    cards.CLOSE_MATCHES_TITLE,
    '*4.* Kisaasi 2 bedrooms 750k · apartment',
    '    *USh 750K a month* · 1.3 km from Kyanja',
    `    makaug.com/p/${codeOf(3)}`,
    '',
    'Tap a link for the photos, the map and who to contact.',
    '',
    cards.foundOnlineTermsLine()
  ].join('\n'));
  // What makes the ten is what was asked for before what is only close to it,
  // however they were handed over; then it is shown with ours first.
  const many = [
    { ...home(20, 'kato'), close_match: 'nearby' },
    ...Array.from({ length: 4 }, (_unused, i) => home(21 + i, 'online')),
    ...Array.from({ length: 9 }, (_unused, i) => ({ ...home(30 + i, 'owner'), close_match: 'nearby' }))
  ];
  const ordered = cards.orderRowsForList(many);
  assert.strictEqual(ordered.length, 10);
  assert.strictEqual(ordered[0].id, idOf(20), 'our agent first');
  assert.deepStrictEqual(ordered.slice(1, 6).map((row) => row.id), [30, 31, 32, 33, 34].map(idOf));
  assert.deepStrictEqual(ordered.slice(6).map((row) => row.id), [21, 22, 23, 24].map(idOf), 'every one asked for made the ten');
});

const KYANJA = { lat: 0.392, lng: 32.594, label: 'Kyanja' };

function lookups({ nearby = {}, place = () => [], fail = '', fromListings = null } = {}) {
  const asked = [];
  const pointsFromListings = [];
  return {
    asked,
    pointsFromListings,
    deps: {
      resolveAreaPoint: (area) => (/kyanja/i.test(area) ? KYANJA : null),
      areaPointFromListings: async (area) => { pointsFromListings.push(area); return fromListings; },
      findPropertiesNearWhatsappWithFilters: async (searchType, point, filters, miles) => {
        asked.push({ look: 'nearby', searchType, point, filters, miles });
        if (fail === 'nearby') throw new Error('no pins today');
        return { rows: nearby[miles] || [], usedNearestFallback: false };
      },
      findPropertiesByNaturalFilters: async (filters) => {
        asked.push({ look: 'place', filters });
        if (fail === 'place') throw new Error('slow query');
        return place(filters);
      }
    }
  };
}

test('fewer than ten: the same thing close by, then just above the budget, then a bedroom or two smaller', async () => {
  const found = [home(1, 'kato', { beds: 3, price: 900000 }), home(2, 'online', { beds: 3, price: 1000000 })];
  const filters = { searchType: 'rent', area: 'Kyanja', bedsMin: 3, propertyType: 'apartment', maxBudgetUgx: 1000000 };
  const { asked, deps } = lookups({
    nearby: {
      3: [{ ...home(3, 'owner', { area: 'Kisaasi', beds: 3 }), distance_km: 1.3 }, { ...home(1, 'kato', { beds: 3 }), distance_km: 0.2 }],
      6: [{ ...home(3, 'owner', { area: 'Kisaasi', beds: 3 }), distance_km: 1.3 }, { ...home(4, 'online', { area: 'Kungu', beds: 3 }), distance_km: 6.1 }],
      10: []
    },
    place: (f) => {
      if (Number(f.maxBudgetUgx) === 2000000) return [home(2, 'online', { beds: 3, price: 1000000 }), home(5, 'kato', { beds: 3, price: 1400000 })];
      if (Number(f.bedsMin) === 2) return [home(6, 'owner', { beds: 2, price: 800000 })];
      if (Number(f.bedsMin) === 1) return [home(7, 'online', { beds: 1, price: 500000 })];
      return [];
    }
  });
  const rows = await route.withCloseMatches(found, filters, deps);
  assert.deepStrictEqual(rows.map((row) => [row.id, row.close_match || '']), [
    [idOf(1), ''], [idOf(2), ''],
    [idOf(3), 'nearby'], [idOf(4), 'nearby'],
    [idOf(5), 'above_budget'],
    [idOf(6), 'smaller'], [idOf(7), 'smaller']
  ], 'what was found, then the close ones in that order, each once');
  assert.strictEqual(rows[2].distance_label, '1.3 km (0.8 mi) from Kyanja');
  // Close by is the same search with the place let go, and nothing else: the budget, the bedrooms and the kind stay.
  // Since 2 Dec 2026 it is then looked for again whatever the advert calls the home: a flat with its bedrooms said
  // is a home of that size.
  const near = asked.filter((a) => a.look === 'nearby');
  assert.deepStrictEqual(near.map((a) => a.miles), [3, 6, 10, 3, 6, 10]);
  near.forEach((a, i) => {
    assert.deepStrictEqual([a.searchType, a.filters.area, a.filters.district, a.filters.bedsMin, a.filters.maxBudgetUgx, a.filters.propertyType], ['rent', null, null, 3, 1000000, i < 3 ? 'apartment' : null]);
    assert.deepStrictEqual([a.point.lat, a.point.lng], [KYANJA.lat, KYANJA.lng]);
  });
  // In the place: first the same size and budget whatever it is called; then never more than twice the budget,
  // the nearest to it first; then smaller.
  const inPlace = asked.filter((a) => a.look === 'place').map((a) => a.filters);
  assert.deepStrictEqual(inPlace.map((f) => [f.area, f.propertyType, f.bedsMin, f.maxBudgetUgx, f.cheapestFirst === true]), [
    ['Kyanja', null, 3, 1000000, false],
    ['Kyanja', 'apartment', 3, 2000000, true],
    ['Kyanja', 'apartment', 2, 1000000, false],
    ['Kyanja', 'apartment', 1, 1000000, false]
  ]);
});

test('ten is enough, nothing is not made into something, and a look that fails costs them nothing', async () => {
  const ten = Array.from({ length: 10 }, (_unused, i) => home(i + 1, 'online'));
  const full = lookups();
  assert.deepStrictEqual(await route.withCloseMatches(ten, { searchType: 'rent', area: 'Kyanja' }, full.deps), ten);
  assert.strictEqual(full.asked.length, 0, 'ten found: nothing more is looked for');

  const none = lookups({ nearby: { 3: [home(50, 'kato')] } });
  assert.deepStrictEqual(await route.withCloseMatches([], { searchType: 'rent', area: 'Kyanja' }, none.deps), []);
  assert.strictEqual(none.asked.length, 0, 'a search that found nothing is the no-match answer, which goes to the team');

  // Close by is filled until there are ten, and stops there.
  const plenty = lookups({ nearby: { 3: Array.from({ length: 6 }, (_unused, i) => ({ ...home(60 + i, 'owner', { area: 'Kisaasi' }), distance_km: 1 + i / 10 })), 6: Array.from({ length: 10 }, (_unused, i) => ({ ...home(70 + i, 'online', { area: 'Kungu' }), distance_km: 4 + i / 10 })) } });
  const filled = await route.withCloseMatches([home(1, 'kato'), home(2, 'owner')], { searchType: 'rent', area: 'Kyanja', maxBudgetUgx: 900000, bedsMin: 2 }, plenty.deps);
  assert.strictEqual(filled.length, 10);
  assert.deepStrictEqual(plenty.asked.map((a) => a.look === 'nearby' ? a.miles : a.look), [3, 6], 'ten reached: no wider, and nothing dearer or smaller');

  // No pin for the place today: they still get what is just above the budget.
  const broken = lookups({ fail: 'nearby', place: (f) => (Number(f.maxBudgetUgx) === 1800000 ? [home(80, 'owner', { price: 1000000 })] : []) });
  const kept = await route.withCloseMatches([home(1, 'kato')], { searchType: 'rent', area: 'Kyanja', maxBudgetUgx: 900000 }, broken.deps);
  assert.deepStrictEqual(kept.map((row) => row.id), [idOf(1), idOf(80)]);
  const allBroken = { ...lookups({ fail: 'nearby' }).deps, findPropertiesByNaturalFilters: async () => { throw new Error('down'); } };
  assert.deepStrictEqual((await route.withCloseMatches([home(1, 'kato')], { searchType: 'rent', area: 'Kyanja', maxBudgetUgx: 900000, bedsMin: 2 }, allBroken)).map((row) => row.id), [idOf(1)]);
});

test('a search that is already about distance, a road or nowhere is left as it was found', async () => {
  const found = [home(1, 'kato'), home(2, 'owner')];
  const cases = [
    { searchType: 'rent', area: 'Kyanja', proximity: { center: { lat: 0.39, lng: 32.59 }, label: 'Kyanja', radiusMiles: 2 } },
    { searchType: 'rent', area: 'Kyanja', useSharedLocation: true },
    { searchType: 'rent', area: 'Gayaza Road', road: { key: 'gayaza-road', name: 'Gayaza Road' } },
    { searchType: 'rent' },
    null
  ];
  for (const filters of cases) {
    const { asked, deps } = lookups({ nearby: { 3: [home(9, 'online')] } });
    assert.deepStrictEqual((await route.withCloseMatches(found, filters, deps)).map((row) => row.id), [idOf(1), idOf(2)], JSON.stringify(filters));
    assert.strictEqual(asked.length, 0, JSON.stringify(filters));
  }
  // A place nobody can put on the map has no "close by"; the rest is still looked for.
  const { asked, deps, pointsFromListings } = lookups({ place: () => [home(9, 'owner', { area: 'Zzqvill', price: 1000000 })] });
  const rows = await route.withCloseMatches(found, { searchType: 'rent', area: 'Zzqvill', maxBudgetUgx: 900000 }, deps);
  assert.deepStrictEqual(rows.map((row) => row.id), [idOf(1), idOf(2), idOf(9)]);
  assert.ok(asked.every((a) => a.look === 'place'));
  assert.deepStrictEqual(pointsFromListings, ['Zzqvill'], 'and the listings there were asked where it is');
});

// ── 2b. A place our list has no pin for ─────────────────────────────────────

test('a place with no pin is not at latitude 0, longitude 0: it is where its listings are, or nowhere', async () => {
  // Kungu, Kulambiro, Luzira and Nakawa are in our list of places with no pin.
  // Number(null) is 0, so "close by" was measured from the Gulf of Guinea.
  for (const place of ['Kungu', 'Kulambiro', 'Luzira', 'Nakawa']) assert.strictEqual(route.resolveWhatsappAreaPoint(place), null, place);
  const kyanja = route.resolveWhatsappAreaPoint('Kyanja');
  assert.ok(kyanja && kyanja.lat > 0.3 && kyanja.lat < 0.5 && kyanja.lng > 32.5 && kyanja.lng < 32.7, 'a place with a pin is where it was');
  assert.strictEqual(route.resolveWhatsappAreaPoint(''), null);

  // Thirty live listings pinned in Kulambiro say where Kulambiro is.
  await withFakeDb((sql) => (/percentile_cont/.test(sql) ? { rows: [{ lat: 0.3744, lng: 32.6089, pinned: 30 }] } : null), async (calls) => {
    const point = await route.areaPointFromListings('kulambiro');
    assert.deepStrictEqual(point, { lat: 0.3744, lng: 32.6089, label: 'Kulambiro', district: '', fromListings: true });
    const asked = calls.find((c) => /percentile_cont/.test(c.sql));
    assert.match(asked.sql, /p\.status = 'approved'/);
    assert.match(asked.sql, /p\.latitude IS NOT NULL AND p\.longitude IS NOT NULL/);
    assert.match(asked.sql, /NOT \(p\.latitude = 0 AND p\.longitude = 0\)/);
    assert.deepStrictEqual(asked.params[0], ['kulambiro']);
    // Our list of places first, and the listings only when it has no pin.
    const before = calls.length;
    assert.deepStrictEqual(await route.areaPointFor('Kyanja'), kyanja);
    assert.strictEqual(calls.length, before, 'Kyanja has a pin: nothing is looked up');
    assert.strictEqual((await route.areaPointFor('Kulambiro')).fromListings, true);
  });
  // One or two pins do not move a place: Kungu's one pinned listing is 13 km from Kungu.
  await withFakeDb((sql) => (/percentile_cont/.test(sql) ? { rows: [{ lat: 0.4941, lng: 32.5204, pinned: 2 }] } : null), async () => {
    assert.strictEqual(await route.areaPointFromListings('Kungu'), null);
    assert.strictEqual(await route.areaPointFor('Kungu'), null);
  });
  await withFakeDb((sql) => (/percentile_cont/.test(sql) ? { rows: [{ lat: null, lng: null, pinned: 0 }] } : null), async () => {
    assert.strictEqual(await route.areaPointFromListings('Kungu'), null);
  });
  // The database not answering is no point, not an error.
  assert.strictEqual(await route.areaPointFor('Kungu', { areaPointFromListings: async () => { throw new Error('down'); } }), null);
});

test('a short list in a place with no pin is filled from where its listings are', async () => {
  const kulambiro = { lat: 0.3744, lng: 32.6089, label: 'Kulambiro', district: '', fromListings: true };
  const { asked, deps } = lookups({ fromListings: kulambiro, nearby: { 3: [{ ...home(5, 'kato', { area: 'Kisaasi' }), distance_km: 2.1 }] } });
  const rows = await route.withCloseMatches([home(1, 'owner', { area: 'Kulambiro' })], { searchType: 'rent', area: 'Kulambiro', bedsMin: 2 }, deps);
  assert.deepStrictEqual(rows.map((row) => [row.id, row.close_match || '', row.distance_label || '']), [
    [idOf(1), '', ''],
    [idOf(5), 'nearby', '2.1 km (1.3 mi) from Kulambiro']
  ]);
  assert.deepStrictEqual([asked[0].point.lat, asked[0].point.lng], [0.3744, 32.6089]);
});

// ── 3. Nothing inside the budget: what is within reach of it, not far above it ──

test('"just above your budget" stops at twice the budget when anything is that close', () => {
  // "2 bedroom, 800k in Kyanja": with three shown, the cheapest three; with
  // ten, a five-bedroom house at USh 4M under "just above your budget".
  const rows = [1200000, 1500000, 1500000, 1600000, 3500000, 4000000].map((price, i) => ({ ...home(i + 1, 'owner', { price }), total_count: 6 }));
  const near = route.withinReachOfBudget(rows, 800000, { budget: true });
  assert.deepStrictEqual(near.map((row) => Number(row.price)), [1200000, 1500000, 1500000, 1600000]);
  assert.ok(near.every((row) => row.total_count === 4), 'and the count over the list is of what is on it');
  // Nothing that close: what there is, as it was.
  const far = rows.slice(4);
  assert.deepStrictEqual(route.withinReachOfBudget(far, 800000, { budget: true }), far);
  // All of it close: as it was, count and all.
  const close = rows.slice(0, 2);
  assert.deepStrictEqual(route.withinReachOfBudget(close, 800000, { budget: true }), close);
  // A listing with no price on it is not "just above" either (2 Dec 2026): with one that is within reach, it is left off.
  const noPrice = { ...home(9, 'owner'), price: null };
  assert.deepStrictEqual(route.withinReachOfBudget([noPrice, rows[0], rows[5]], 800000, { budget: true }).map((row) => row.id), [rows[0].id]);
  // With nothing priced within reach, what there is, as it was.
  assert.strictEqual(route.withinReachOfBudget([noPrice, rows[5]], 800000, { budget: true }).length, 2);
  // Rows that are from somewhere else, or another kind, or found without letting the budget go, are not touched.
  for (const relaxed of [{ budget: true, near: true }, { budget: true, area: true }, { budget: true, type: true }, { extras: true }, {}]) {
    assert.deepStrictEqual(route.withinReachOfBudget(rows, 800000, relaxed), rows, JSON.stringify(relaxed));
  }
  assert.deepStrictEqual(route.withinReachOfBudget(rows, 0, { budget: true }), rows);
});

test('nothing inside the budget: the closest in the place, filled up with what is inside it close by', async () => {
  // The place has four at any price (two of them far above the budget), and
  // inside the budget there is one 1.3 km away.
  const inPlace = [1200000, 1500000, 3500000, 4000000].map((price, i) => ({ ...home(i + 1, i === 1 ? 'kato' : 'online', { price, beds: i > 1 ? 5 : 2 }), total_count: '4' }));
  const closeBy = { ...home(9, 'nabirye', { area: 'Kisaasi', price: 700000 }), latitude: 0.381, longitude: 32.59, total_count: '1' };
  const database = (sql, params) => {
    if (/INSERT INTO property_leads/.test(sql)) return { rows: [{ id: 'lead-1' }] };
    if (!/FROM properties p/.test(sql)) return null;
    const budget = params.find((value) => typeof value === 'number' && value >= 100000);
    if (/p\.latitude IS NOT NULL AND p\.longitude IS NOT NULL/.test(sql)) return { rows: budget === 800000 ? [closeBy] : [] };
    if (/COUNT\(\*\) OVER\(\) AS total_count/.test(sql)) return { rows: budget ? inPlace.filter((row) => row.price <= budget) : inPlace };
    return null;
  };
  await withFakeDb(database, async (calls) => {
    const reply = await route.formatNoMatchOrFallbackReply({
      lang: 'en',
      userPhone: '+256700000941',
      searchType: 'rent',
      area: 'Kyanja',
      queryText: '2 bedroom, 800k in Kyanja',
      notes: 'Nothing live inside the budget.',
      filters: { searchType: 'rent', area: 'Kyanja', bedsMin: 2, maxBudgetUgx: 800000, hasSignal: true }
    });
    const lines = reply.split('\n');
    assert.strictEqual(lines[0], "I don't have any 2-bedroom places to rent *in Kyanja* under *USh 800,000/mo* live on makaug.com right now. The lowest I have is *USh 1.2M/month*.", 'the lowest in the place, not the one close by');
    assert.strictEqual(lines[1], 'I have passed your request to our team. They will ask our agents in Kyanja and send you what they find.');
    // USh 1.2M is half as much again as 800k: not "just above your budget" (2 Dec 2026).
    assert.strictEqual(lines[3], 'Meanwhile, here are the closest 2-bedroom places to rent *in Kyanja*:');
    assert.strictEqual(lines[5], '🔎 *2 homes to rent in Kyanja* and 1 close to what you asked');
    assert.ok(reply.includes(`makaug.com/p/${codeOf(1)}`) && reply.includes(`makaug.com/p/${codeOf(2)}`));
    assert.ok(!reply.includes(`makaug.com/p/${codeOf(3)}`) && !reply.includes(`makaug.com/p/${codeOf(4)}`), 'nothing at four and five times the budget');
    // Under our agents' heading, after what was asked for (19 Dec 2026).
    assert.match(reply, new RegExp(`👔 Kato Daniel · makaug\\.com/p/${codeOf(2)}\\n➕ _Close to what you asked for:_\\n\\*2\\.\\* 2-bed apartment, Kisaasi\\n    \\*USh 700K a month\\* · \\d[\\d.]* k?m from Kyanja\\n    👔 Nabirye Faith · makaug\\.com/p/${codeOf(9)}`));
    assert.doesNotMatch(reply, /See all/);
    assert.doesNotMatch(reply, /Reply \*\d|MORE/);
    await settle();
    assert.ok(calls.some((c) => /INSERT INTO property_leads/.test(c.sql)), 'and the request is on the lead desk');
  });
  // With USh 1M to spend, 1.2M is just above it, and is said to be.
  await withFakeDb(database, async () => {
    const reply = await route.formatNoMatchOrFallbackReply({
      lang: 'en',
      userPhone: '+256700000941',
      searchType: 'rent',
      area: 'Kyanja',
      queryText: '2 bedroom, 1m in Kyanja',
      notes: 'Nothing live inside the budget.',
      filters: { searchType: 'rent', area: 'Kyanja', bedsMin: 2, maxBudgetUgx: 1000000, hasSignal: true }
    });
    assert.strictEqual(reply.split('\n')[3], 'Meanwhile, here are the closest 2-bedroom places to rent *in Kyanja*, just above your budget:');
    await settle();
  });
});

// ── 4. The agents on a list are named under it ─────────────────────────────

function agentsDb(listed = []) {
  return (sql, params) => {
    if (/AS source_tier/.test(sql) && /substr\(p\.id::text, 1, 8\) = ANY/.test(sql)) {
      return { rows: listed.filter((row) => params[0].includes(row.code)) };
    }
    // The agents with a public page: Kato has one, Nabirye has not yet.
    if (/FROM agents a/.test(sql) && /approved_listing_count/.test(sql)) {
      return { rows: [{ id: KATO, full_name: 'Kato Daniel', company_name: '', created_at: '2026-01-05T08:00:00Z', user_id: null, status: 'approved', verification_reason: '[DIRECT_AGENT_AUTHORISED]', approved_listing_count: 3 }] };
    }
    return null;
  };
}

test('the agents on a list are named under it with their pages, in the order of the list', async () => {
  const list = cards.buildWhatsappPropertySearchReply([home(1, 'nabirye'), home(2, 'kato'), home(3, 'kato'), home(4, 'online')], { location: 'Kyanja', searchType: 'rent' });
  const listed = [
    { code: codeOf(1), agent_id: NABIRYE, agent_name: 'Nabirye Faith' },
    { code: codeOf(2), agent_id: KATO, agent_name: 'Kato Daniel' },
    { code: codeOf(3), agent_id: KATO, agent_name: 'Kato Daniel' }
  ];
  shortLinks.clearAgentShortLinkCache();
  await withFakeDb(agentsDb(listed), async (calls) => {
    const sent = await route.withAgentsOnTheList(list);
    // Above the found-online terms, which stay the last word (19 Dec 2026).
    const terms = `\n\n${cards.foundOnlineTermsLine()}`;
    assert.ok(list.endsWith(terms));
    assert.strictEqual(sent, [
      list.slice(0, -terms.length),
      '',
      '👔 *The agents on this list, and their pages*',
      `Nabirye Faith — makaug.com/agents/${NABIRYE}`,
      'Kato Daniel — makaug.com/a/kato'
    ].join('\n') + terms);
    const asked = calls.find((c) => /AS source_tier/.test(c.sql));
    assert.match(asked.sql, /WHERE x\.source_tier = 0 AND x\.agent_name IS NOT NULL/, "only our agents' own listings, and only agents who are with us");
    assert.deepStrictEqual(asked.params[0], [1, 2, 3, 4].map(codeOf));
    // Said once: a list that already has them is left alone.
    assert.strictEqual(await route.withAgentsOnTheList(sent), sent);
    // The list is still known as a list, and its properties are still the ones on it.
    assert.strictEqual(route.whatsappReplyKind(sent), 'results');
    assert.deepStrictEqual(cards.shortCodesFromWhatsappReply(sent), [1, 2, 3, 4].map(codeOf));
  });
  shortLinks.clearAgentShortLinkCache();
});

test('no more than three agents, none when the list has none of ours, and one property is not a list', async () => {
  const four = ['a9e00011', 'a9e00012', 'a9e00013', 'a9e00014'].map((prefix, i) => ({ code: codeOf(i + 1), agent_id: `${prefix}-0000-4000-8000-000000000000`, agent_name: `Agent ${['One', 'Two', 'Three', 'Four'][i]}` }));
  const list = cards.buildWhatsappPropertySearchReply([1, 2, 3, 4].map((n) => home(n, 'kato')), { location: 'Kyanja', searchType: 'rent' });
  shortLinks.clearAgentShortLinkCache();
  await withFakeDb(agentsDb(four), async () => {
    const sent = await route.withAgentsOnTheList(list);
    const named = sent.split('\n').slice(sent.split('\n').indexOf(route.AGENTS_ON_THE_LIST_TITLE) + 1);
    assert.deepStrictEqual(named.map((line) => line.split(' — ')[0]), ['Agent One', 'Agent Two', 'Agent Three']);
  });
  await withFakeDb(agentsDb([]), async (calls) => {
    const online = cards.buildWhatsappPropertySearchReply([home(1, 'online'), home(2, 'online')], { location: 'Kyanja', searchType: 'rent' });
    assert.strictEqual(await route.withAgentsOnTheList(online), online, 'found online only: nobody of ours to name');
    const card = cards.buildWhatsappPropertyPickCard(home(1, 'kato'));
    const before = calls.length;
    assert.strictEqual(await route.withAgentsOnTheList(card), card);
    assert.strictEqual(calls.length, before, 'one property names its agent on the card: nothing is looked up');
    assert.strictEqual(await route.withAgentsOnTheList(''), '');
  });
  shortLinks.clearAgentShortLinkCache();
});

test('a list goes out with its agents under it, and a card or a menu goes out as it was', async () => {
  const list = cards.buildWhatsappPropertySearchReply([home(1, 'kato'), home(2, 'online')], { location: 'Kyanja', searchType: 'rent' });
  const queued = [];
  const database = (sql, params) => {
    if (/INSERT INTO outbound_message_queue/i.test(sql)) { queued.push(JSON.parse(params[1])); return { rows: [{ id: `q-${queued.length}`, status: 'pending' }] }; }
    return agentsDb([{ code: codeOf(1), agent_id: KATO, agent_name: 'Kato Daniel' }])(sql, params);
  };
  shortLinks.clearAgentShortLinkCache();
  await withFakeDb(database, async () => {
    await route.queueWhatsappWebBridgeAutoReply({ phone: '+256700000942', message: `Here is what I have for a 2-bedroom home to rent:\n${list}`, nextStep: 'main_menu', inboundMessageId: 'in-list-1' });
    assert.strictEqual(queued.length, 1);
    assert.ok(queued[0].text.endsWith(`\n\n👔 *The agents on this list, and their pages*\nKato Daniel — makaug.com/a/kato\n\n${cards.foundOnlineTermsLine()}`), queued[0].text);
    assert.ok(queued[0].text.startsWith('Here is what I have for a 2-bedroom home to rent:\n🔎 *2 homes to rent in Kyanja*'));
    await route.queueWhatsappWebBridgeAutoReply({ phone: '+256700000942', message: 'Thank you. A member of our team will reply to you here soon.', nextStep: 'main_menu', inboundMessageId: 'in-list-2' });
    assert.strictEqual(queued[1].text, 'Thank you. A member of our team will reply to you here soon.');
  });
  shortLinks.clearAgentShortLinkCache();
});

// ── 5. A number is still understood; nobody is asked for one ────────────────

test('a list is remembered by all ten, and a number after it is still that property', async () => {
  const ten = Array.from({ length: 10 }, (_unused, i) => home(i + 1, i < 3 ? 'kato' : (i < 6 ? 'owner' : 'online'), { price: 700000 + i * 50000 }));
  const list = cards.buildWhatsappPropertySearchReply(ten.map((row) => ({ ...row, total_count: 31 })), { location: 'Kyanja', searchType: 'rent', searchResultsUrl: 'https://makaug.com/to-rent?listing_type=rent&area=Kyanja' });
  route.recordResultList(cards.orderRowsForList(ten));
  const patches = [];
  const database = (sql, params) => {
    if (/FROM outbound_message_queue/.test(sql)) return { rows: [{ text: list }] };
    if (/FROM properties/.test(sql) && /ANY\(\$1::uuid\[\]\)/.test(sql)) return { rows: ten.filter((row) => params[0].includes(row.id)) };
    if (/UPDATE whatsapp_sessions/.test(sql)) { patches.push(JSON.parse(params[0])); return { rows: [] }; }
    return null;
  };
  await withFakeDb(database, async () => {
    await route.rememberResultsShown('256700000943', list);
    assert.deepStrictEqual(patches[0].last_results, ten.map((row) => row.id));
    assert.strictEqual(patches[0].last_results_shown, 10);
    assert.strictEqual(patches[0].last_results_total, 31);
    const session = { ...patches[0] };
    const tenth = await route.handleResultsReply({ phone: '256700000943', step: 'main_menu', text: '10', sessionData: session });
    assert.match(tenth.message, /^🏡 \*2-bed apartment for rent in Kyanja\*\n💰 USh 1\.15M a month\n/);
    assert.match(tenth.message, /🌐 Found online by our search · not posted or checked by us/);
    assert.match(tenth.message, /Reply \*CONTACT\* to see who posted it\.\n\n⚠️ \*Found online\* means [^\n]+ Terms: makaug\.com\/terms$/);
    const first = await route.handleResultsReply({ phone: '256700000943', step: 'main_menu', text: '1', sessionData: session });
    assert.match(first.message, /👔 makaug agent: Kato Daniel/);
    assert.match(first.message, /Reply \*CONTACT\* for the agent's number\.$/);
    assert.strictEqual(await route.handleResultsReply({ phone: '256700000943', step: 'main_menu', text: '11', sessionData: session }), null, 'there is no eleventh');
    const more = await route.handleResultsReply({ phone: '256700000943', step: 'main_menu', text: 'show me more', sessionData: session });
    assert.match(more.message, /^There are 31 in all\. Every one of them is here, with photos and the map:\nmakaug\.com\/to-rent\?listing_type=rent&area=Kyanja\n/);
  });
});

test('the cheapest areas are named for a search with no place in it, not over a list from one place', () => {
  const rows = [home(1, 'kato', { area: 'Ntinda', price: 1300000 }), home(2, 'online', { area: 'Ntinda', price: 1400000 })];
  const stats = [{ area_label: 'Ntinda', district: 'Kampala', min_price: '1300000', price_period: 'month', listing_count: 2 }];
  const teamLine = 'Nothing in Ntinda is live at USh 800,000/month yet, so I have passed your request to our team.';
  const named = route.formatAffordabilityAdviceMessage('en', rows, stats, { searchType: 'rent', area: 'Ntinda', bedsMin: 2, maxBudgetUgx: 800000, budgetPeriod: 'month' }, { exactMatch: false, teamLine });
  assert.doesNotMatch(named, /Cheapest areas/);
  assert.match(named, /right now:\n🔎 \*2 homes to rent in Ntinda\*\n\n👔 \*From makaug agents\* · approved by makaug, every listing checked by our team\n/);
  const anywhere = route.formatAffordabilityAdviceMessage('en', rows, stats, { searchType: 'rent', bedsMin: 2, maxBudgetUgx: 2000000, budgetPeriod: 'month' }, { exactMatch: true });
  assert.match(anywhere, /Cheapest areas/);
});

// ── 6. Answered the way people answer, now that nobody is told what to type ──

test('which one they mean, said the ways people say it', () => {
  const meant = (text) => { const m = route.listNumberMeant(text, 10); return [m.n, m.bare, m.contact]; };
  // A number and nothing else: its card, as before.
  for (const [text, n] of [['2', 2], ['no 2', 2], ['number 2', 2], ['#3', 3], ['10', 10]]) assert.deepStrictEqual(meant(text), [n, true, false], text);
  // In words: still its card.
  for (const [text, n] of [['2 please', 2], ['option 3', 3], ['number five', 5], ['send me 5 please', 5], ['how much is number 3', 3], ['Kindly send me details of number 7', 7], ['what about number 9?', 9]]) {
    assert.deepStrictEqual(meant(text), [n, false, false], text);
  }
  // They want it, or ask to be put in touch or whether it is still there: who holds it.
  for (const [text, n] of [['I want number 5', 5], ['I want 2', 2], ['is number 2 still available', 2], ['I want to view number 4', 4], ['can I get the contact for number 2', 2],
    ['the second one', 2], ['second', 2], ['the 2nd one', 2], ['the first house', 1], ['the last one', 10], ['call the agent for the third one', 3]]) {
    assert.deepStrictEqual(meant(text), [n, false, true], text);
  }
  // A new search, a phone number or a remark points at none.
  for (const text of ['2 bedroom house in Kira', 'no 2 bedroom houses?', 'my number is 0772123456', 'I want 2 bedrooms', 'this is my second time asking for help', '1st of January', 'the one in Kisaasi', 'contact', 'more', '']) {
    assert.strictEqual(route.listNumberMeant(text, 10).n, 0, text);
  }
});

test('after a list, their own words pick from it: "I want number 5" is not a search at USh 5,000', async () => {
  const ten = Array.from({ length: 10 }, (_unused, i) => ({
    ...home(i + 1, i < 3 ? 'kato' : (i < 6 ? 'owner' : 'online'), { price: 700000 + i * 50000 }),
    lister_name: i < 3 ? 'Kato Daniel' : 'Testa Owner',
    lister_phone: i < 6 ? '256700000201' : null
  }));
  const list = cards.buildWhatsappPropertySearchReply(ten, { location: 'Kyanja', searchType: 'rent' });
  const session = { last_results: ten.map((row) => row.id), last_results_shown: 10, last_results_at: new Date().toISOString() };
  let lastText = list;
  const database = (sql, params) => {
    if (/FROM outbound_message_queue/.test(sql) && /ORDER BY created_at DESC\s+LIMIT 1/.test(sql)) return { rows: [{ text: lastText }] };
    if (/FROM properties/.test(sql) && /ANY\(\$1::uuid\[\]\)/.test(sql)) return { rows: ten.filter((row) => params[0].includes(row.id)) };
    if (/FROM properties\s+WHERE \(\$1::text <> '' AND id::text = \$1\)/.test(sql)) return { rows: ten.filter((row) => row.id === params[0]) };
    return null;
  };
  const say = (text) => route.handleResultsReply({ phone: '256700000944', step: 'main_menu', text, sessionData: session });
  const isCardOf = (reply, n) => assert.ok(reply && reply.message.includes(`makaug.com/p/${codeOf(n)} · photos and map`), `the card of number ${n}`);
  const isWhoHolds = (reply, n) => {
    assert.ok(reply && reply.message.includes(`https://makaug.com/property/${idOf(n)}`), `who holds number ${n}`);
    assert.match(reply.message, /Before you pay anyone, anything/);
  };
  await withFakeDb(database, async () => {
    // Straight after the list.
    isCardOf(await say('2 please'), 2);
    isCardOf(await say('how much is number 7'), 7);
    isWhoHolds(await say('I want number 5'), 5);
    isWhoHolds(await say('the second one'), 2);
    isWhoHolds(await say('is number 8 still available'), 8);
    assert.strictEqual(await say('I want number 12'), null, 'there is no twelfth');
    assert.strictEqual(await say('2 bedroom house in Kira under 1m'), null, 'a new search is a new search');
    // "How do I contact the agent" after a list of ten: which one? And the number after that is put in touch.
    const which = await say('how do I contact the agent');
    assert.strictEqual(which.message, 'Which one would you like? Tell me its number on the list (for example *2*) and I will put you in touch with whoever listed it.');
    assert.ok(which.message.startsWith(route.WHICH_ONE_PROMPT));
    lastText = which.message;
    isWhoHolds(await say('3'), 3);
    assert.strictEqual((await say('contact')).message, which.message, 'still no number: asked again');
    // After who holds one, a number is still the list's: 16 Nov's "1" that started the listing questions.
    lastText = (await say('I want number 5')).message;
    isCardOf(await say('6'), 6);
    // After its card, a question about "it" is about the one they picked: answered further on, by that property.
    lastText = (await say('6')).message;
    assert.strictEqual(await say('is it still available'), null);
    isCardOf(await say('4'), 4);
    // After anything else, a number on its own is the menu's; in words it is still the list's.
    lastText = 'Thank you. A member of our team will reply to you here soon.';
    assert.strictEqual(await say('5'), null);
    assert.strictEqual(await say('how do I contact the agent'), null);
    isWhoHolds(await say('I want number 5'), 5);
    // After the menu, nothing here is the list's.
    lastText = route.welcomeMessage('en', {});
    assert.strictEqual(await say('I want number 5'), null);
    assert.strictEqual(await say('2'), null);
    await settle();
  });
  // Past the half hour the list is theirs to answer only while it is still the last thing we said to them
  // (2 Dec 2026: people answer the next morning). After anything else, it is no longer what a number means.
  const stale = { ...session, last_results_at: new Date(Date.now() - 31 * 60000).toISOString() };
  const later = (text) => route.handleResultsReply({ phone: '256700000944', step: 'main_menu', text, sessionData: stale });
  lastText = list;
  await withFakeDb(database, async () => {
    isWhoHolds(await later('I want number 5'), 5);
    isCardOf(await later('7'), 7);
    lastText = 'Thank you. A member of our team will reply to you here soon.';
    assert.strictEqual(await later('I want number 5'), null);
    assert.strictEqual(await later('7'), null);
    await settle();
  });
});
