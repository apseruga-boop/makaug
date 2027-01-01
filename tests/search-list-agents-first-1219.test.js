'use strict';

/**
 * 19 Dec 2026, about 7pm in Kampala. Somebody asked for "a 3 bedroom
 * apartment" in Ntinda. The list opened with two flats found online, then
 * "Close to what you asked for" with three more found online, and only then
 * our agents' 4-bedroom houses, at 6, 7 and 8 of 10. Nothing under it said that
 * the ones found online are not ours to vouch for.
 *
 * Arthur: "it was supposed to be agent properties first ... where we clearly
 * show these are from our agents, which is the agents that we trust, and these
 * are from found online, which means we have no ownership. Make sure the T's
 * and C's like as we was before ... Make sure it doesn't happen again ever."
 *
 * What went wrong: since 2 Dec ("size before agents") a home bigger than the
 * size asked was put under one "Close to what you asked for" heading, whoever's
 * it was, below everything of the size asked. Our agents had no 3-bedroom in
 * Ntinda, so all of theirs went under it, after the flats found online.
 *
 * Every list now goes by where each listing came from, each under its own
 * heading and always in this order: our agents', then listed with makaug, then
 * found online. In each, what was asked for comes before "Close to what you
 * asked for". The size asked still decides which ten make the list. Under any
 * list or card with something found online on it go the found-online terms.
 *
 * No name, number or listing here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const cards = require('../services/whatsappPropertyCardService');
const route = require('../routes/whatsapp').__test;

const routeSource = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');
const [AGENTS, LISTED, ONLINE] = cards.SOURCE_SECTIONS.map((section) => section.title);
const TERMS = cards.foundOnlineTermsLine();
const OLD_CLOSE_HEADING = '➕ *Close to what you asked for*';

const idOf = (code) => `${code}-0000-4000-8000-000000000000`;
const KATO = 'a0000001-0000-4000-8000-000000000000';
const GRACE = 'a0000002-0000-4000-8000-000000000000';

// The Ntinda list as it was found (made-up codes and names).
const NTINDA = [
  { id: idOf('c1000001'), title: '3-bedroom apartment for rent in Ntinda', property_type: 'apartment', bedrooms: 3, listing_type: 'rent', area: 'Ntinda', district: 'Kampala', price: 1800000, price_period: 'month', source_tier: 2 },
  { id: idOf('c1000002'), title: 'Ntinda Town Duplex for rent 3bedrooms 3bathrooms', bedrooms: 3, listing_type: 'rent', area: 'Ntinda', district: 'Kampala', price: 0, price_period: 'month', source_tier: 2 },
  { id: idOf('c1000003'), title: '3 bedrooms, Ntinda', bedrooms: 3, listing_type: 'rent', area: 'Ntinda', district: 'Kampala', price: 1860000, price_period: 'month', source_tier: 2, close_match: 'other_kind' },
  { id: idOf('c1000004'), title: 'House in Ntinda 3 bedrooms, 4 bathrooms and 2 balconies', bedrooms: 3, listing_type: 'sale', area: 'Ntinda', district: 'Kampala', price: 0, source_tier: 2, close_match: 'other_kind' },
  { id: idOf('c1000005'), title: '3 bedroom duplex for rent in Ntinda, fully furnished', bedrooms: 3, listing_type: 'rent', area: 'Ntinda', district: 'Kampala', price: 3000000, price_period: 'month', source_tier: 2, close_match: 'other_kind' },
  { id: idOf('a1000006'), title: '4-bed property for sale in Ntinda', property_type: 'house', bedrooms: 4, listing_type: 'sale', area: 'Ntinda', district: 'Kampala', price: 500000000, source_tier: 0, agent_id: KATO, agent_name: 'Kato Daniel', close_match: 'bigger' },
  { id: idOf('a1000007'), title: '4-bed property for sale in Ntinda', property_type: 'house', bedrooms: 4, listing_type: 'sale', area: 'Ntinda', district: 'Kampala', price: 600000000, source_tier: 0, agent_id: KATO, agent_name: 'Kato Daniel', close_match: 'bigger' },
  { id: idOf('a1000008'), title: '4-bed property for rent in Ntinda', property_type: 'house', bedrooms: 4, listing_type: 'rent', area: 'Ntinda', district: 'Kampala', price: 7600000, price_period: 'month', source_tier: 0, agent_id: GRACE, agent_name: 'Namata Grace', close_match: 'bigger' },
  { id: idOf('c1000009'), title: 'House for sale in Ntinda town 4 bedroom bungalow 2 rentals', bedrooms: 4, listing_type: 'sale', area: 'Ntinda', district: 'Kampala', price: 299000000, source_tier: 2, close_match: 'bigger' },
  { id: idOf('c1000010'), title: '3 bedroom condominium apartment for sale, Naguru', bedrooms: 3, listing_type: 'sale', area: 'Naguru', district: 'Kampala', price: 450000000, source_tier: 2, close_match: 'nearby', distance_label: '50 m from Ntinda' }
];

/** The numbered lines of a list, as [number, short code], in the order written. */
function numberedCodes(text) {
  const out = [];
  let number = null;
  for (const line of String(text).split('\n')) {
    const head = line.match(/^\*(\d+)\.\* /);
    if (head) number = Number(head[1]);
    const link = line.match(/makaug\.com\/p\/([0-9a-f]{8})\b/);
    if (link && number !== null) {
      out.push([number, link[1]]);
      number = null;
    }
  }
  return out;
}

const codeOfRow = (row) => String(row.id).slice(0, 8);
const tierOf = (row) => cards.listSectionTier(row);

test('the Ntinda list: our agents first under their own heading, then found online, then the terms', () => {
  const shown = cards.orderRowsForList(NTINDA);
  const list = cards.buildWhatsappPropertySearchReply(shown, { location: 'Ntinda', searchType: 'any' });
  assert.strictEqual(list, [
    '🔎 *2 properties in Ntinda* and 8 close to what you asked',
    '',
    AGENTS,
    cards.CLOSE_MATCHES_TITLE,
    '*1.* 4-bed house, Ntinda',
    '    *USh 500M* · for sale',
    '    👔 Kato Daniel · makaug.com/p/a1000006',
    '*2.* 4-bed house, Ntinda',
    '    *USh 600M* · for sale',
    '    👔 Kato Daniel · makaug.com/p/a1000007',
    '*3.* 4-bed house, Ntinda',
    '    *USh 7.6M a month* · to rent',
    '    👔 Namata Grace · makaug.com/p/a1000008',
    '',
    ONLINE,
    '*4.* 3-bedroom apartment, Ntinda',
    '    *USh 1.8M a month* · to rent',
    '    makaug.com/p/c1000001',
    '*5.* Ntinda Town Duplex for rent 3bedrooms 3bathrooms',
    '    *Price on application (POA)* · to rent',
    '    makaug.com/p/c1000002',
    cards.CLOSE_MATCHES_TITLE,
    '*6.* 3 bedrooms, Ntinda',
    '    *USh 1.86M a month* · to rent',
    '    makaug.com/p/c1000003',
    '*7.* House in Ntinda 3 bedrooms, 4 bathrooms and 2 balconies',
    '    *Price on application (POA)* · for sale',
    '    makaug.com/p/c1000004',
    '*8.* 3 bedroom duplex for rent in Ntinda, fully furnished',
    '    *USh 3M a month* · to rent',
    '    makaug.com/p/c1000005',
    '*9.* House, Ntinda town 4 bedroom bungalow 2 rentals',
    '    *USh 299M* · for sale',
    '    makaug.com/p/c1000009',
    '*10.* 3 bedroom condominium apartment for sale, Naguru',
    '    *USh 450M* · for sale · 50 m from Ntinda',
    '    makaug.com/p/c1000010',
    '',
    'Tap a link for the photos, the map and who to contact.',
    '',
    TERMS
  ].join('\n'));
  // The numbers are the order kept, so "3" is still Namata Grace's house.
  assert.deepStrictEqual(numberedCodes(list).map(([, code]) => code), shown.map(codeOfRow));
});

test('the headings say whose each one is, and the terms say what found online means', () => {
  assert.strictEqual(AGENTS, '👔 *From makaug agents* · approved by makaug, every listing checked by our team');
  assert.strictEqual(LISTED, '🏠 *Listed with makaug* · checked by our team');
  assert.strictEqual(ONLINE, '🌐 *Found online* · found across the web by our search, not posted or checked by us');
  assert.strictEqual(TERMS, "⚠️ *Found online* means posted elsewhere, not on makaug: we haven't checked it and we aren't responsible for it. Please call first and see the place before you pay anything. Terms: makaug.com/terms");
  // The terms of 8 Dec 2026 on the website say the same.
  const app = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  assert.match(app, /makaug\.com is not responsible for any found-online advert/);
  assert.match(app, /Never pay a deposit, viewing fee, booking fee, or any other money before you have seen the property in person/);
});

// A made-up list of any mix, the same every run.
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const CLOSE_KINDS = ['', '', 'bigger', 'nearby', 'other_kind', 'above_budget', 'much_bigger'];

function madeUpList(random, n) {
  return Array.from({ length: n }, (_unused, i) => {
    const pick = random();
    // 0: an approved agent we can name; 1: listed with us (an owner, or an agent with no name to show); 2: found online.
    const tier = pick < 0.3 ? 0 : pick < 0.5 ? 1 : 2;
    const nameless = tier === 1 && random() < 0.4;
    const close = CLOSE_KINDS[Math.floor(random() * CLOSE_KINDS.length)];
    const beds = 1 + Math.floor(random() * 5);
    return {
      id: idOf(`${(i + 1).toString(16).padStart(2, '0')}${Math.floor(random() * 0xffffff).toString(16).padStart(6, '0')}`),
      title: `${beds}-bedroom home ${i + 1}`,
      bedrooms: beds,
      listing_type: random() < 0.5 ? 'rent' : 'sale',
      area: 'Kyanja',
      district: 'Kampala',
      price: 500000 + Math.floor(random() * 100) * 10000,
      price_period: 'month',
      source_tier: nameless ? 0 : tier,
      agent_id: tier === 0 || nameless ? KATO : null,
      agent_name: tier === 0 ? 'Kato Daniel' : null,
      ...(close ? { close_match: close } : {})
    };
  });
}

test('any list: nothing found online above an agent\'s listing, what was asked before what is close, the numbers as kept', () => {
  const random = seeded(20261219);
  let lists = 0;
  for (let round = 0; round < 400; round += 1) {
    const rows = madeUpList(random, 2 + Math.floor(random() * 16));
    const shown = cards.orderRowsForList(rows);
    if (shown.length < 2) continue;
    lists += 1;
    const list = cards.buildWhatsappPropertySearchReply(rows, { location: 'Kyanja', searchType: 'any' });
    const why = `round ${round}:\n${list}`;

    // Shown by where they came from: ours, then listed with us, then found online.
    const tiers = shown.map(tierOf);
    assert.deepStrictEqual(tiers, [...tiers].sort((a, b) => a - b), why);
    // In each, what they asked for before what is close to it.
    for (const tier of [0, 1, 2]) {
      const mine = shown.filter((row) => tierOf(row) === tier);
      const firstClose = mine.findIndex((row) => row.close_match);
      if (firstClose >= 0) assert.ok(mine.slice(firstClose).every((row) => row.close_match), why);
    }
    // Written in that order, so a number sent back is the one they read.
    assert.deepStrictEqual(numberedCodes(list).map(([, code]) => code), shown.map(codeOfRow), why);
    assert.deepStrictEqual(numberedCodes(list).map(([number]) => number), shown.map((_row, i) => i + 1), why);
    assert.deepStrictEqual(cards.orderRowsForList(shown), shown, 'putting it in order again changes nothing');

    // Each heading once, in order, and only over what it has.
    const at = [AGENTS, LISTED, ONLINE].map((title) => list.indexOf(title));
    [0, 1, 2].forEach((tier) => {
      const has = shown.some((row) => tierOf(row) === tier);
      assert.strictEqual(at[tier] >= 0, has, why);
      if (has) assert.strictEqual(list.split([AGENTS, LISTED, ONLINE][tier]).length - 1, 1, why);
    });
    const present = at.filter((index) => index >= 0);
    assert.deepStrictEqual(present, [...present].sort((a, b) => a - b), why);
    const sectionsWithClose = [0, 1, 2].filter((tier) => shown.some((row) => tierOf(row) === tier && row.close_match)).length;
    assert.strictEqual(list.split(cards.CLOSE_MATCHES_TITLE).length - 1, sectionsWithClose, why);
    assert.ok(!list.includes(OLD_CLOSE_HEADING), 'the close ones are never a section of their own again');

    // The terms under any list with something found online on it, and only then.
    assert.strictEqual(list.includes(TERMS), shown.some((row) => tierOf(row) === 2), why);
    if (list.includes(TERMS)) assert.ok(list.trimEnd().endsWith(TERMS), why);

    // The heading counts what was asked for, then how many close ones follow.
    const close = shown.filter((row) => row.close_match).length;
    const asked = rows.filter((row) => !row.close_match).length;
    const head = list.split('\n')[0];
    if (close && asked) assert.ok(head.endsWith(` and ${close} close to what you asked`), why);
    else assert.doesNotMatch(head, /close to what you asked/, why);

    // Which ten: what was asked first, ours first among it; then the nearest
    // close ones, ours first at each; two or more bedrooms bigger last.
    const kept = new Set(shown);
    const left = rows.filter((row) => !kept.has(row));
    const rank = (row) => (!row.close_match ? 0 : row.close_match === 'much_bigger' ? 2 : 1);
    for (const out of left) {
      for (const inn of shown) {
        assert.ok(rank(inn) < rank(out) || (rank(inn) === rank(out) && tierOf(inn) <= tierOf(out)), why);
      }
    }
  }
  assert.ok(lists > 300, `checked ${lists} lists`);
});

test('the size asked still decides what is close: a two-bedroom search shows our bigger homes as close, under our heading', () => {
  const rows = [
    { id: idOf('d2000001'), title: '2 bedrooms, Kyanja', bedrooms: 2, listing_type: 'rent', area: 'Kyanja', price: 700000, price_period: 'month', source_tier: 2, size_asked: 2, size_count: 2, total_count: 2 },
    { id: idOf('d2000002'), title: '2 bedrooms, Kyanja', bedrooms: 2, listing_type: 'rent', area: 'Kyanja', price: 650000, price_period: 'month', source_tier: 2, size_asked: 2, size_count: 2, total_count: 2 },
    { id: idOf('d2000003'), title: 'House, Kyanja', property_type: 'house', bedrooms: 3, listing_type: 'rent', area: 'Kyanja', price: 1200000, price_period: 'month', source_tier: 0, agent_id: KATO, agent_name: 'Kato Daniel', size_asked: 2, size_count: 2, total_count: 2 }
  ];
  const list = route.formatPropertySearchMessage('en', rows, 'Kyanja', 'rent', { bedsAsked: 2 });
  assert.ok(list.startsWith('🔎 *2 homes to rent in Kyanja* and 1 close to what you asked\n\n'), list);
  assert.ok(list.indexOf(AGENTS) < list.indexOf(cards.CLOSE_MATCHES_TITLE));
  assert.ok(list.indexOf(cards.CLOSE_MATCHES_TITLE) < list.indexOf('makaug.com/p/d2000003'));
  assert.ok(list.indexOf('makaug.com/p/d2000003') < list.indexOf(ONLINE));
  assert.ok(list.indexOf(ONLINE) < list.indexOf('makaug.com/p/d2000001'));
  assert.ok(list.trimEnd().endsWith(TERMS));
  // The order shown is the order sent back: the search keeps it.
  const ordered = routeSource.indexOf('  rows = orderRowsForList(sizeAskedFirst(rows, { bedsAsked }));');
  const kept = routeSource.indexOf('  recordResultList(rows, {', ordered);
  assert.ok(ordered > 0 && kept > ordered && !/\n {2}rows = /.test(routeSource.slice(ordered + 20, kept)), 'nothing sorts them again in between');
});

test('one found online on its own, or picked from a list, carries the terms; ours does not need them', () => {
  const online = { id: idOf('e3000001'), title: 'Single room for rent', listing_type: 'rent', price: 150000, price_period: 'month', area: 'Kireka', district: 'Wakiso', source_tier: 2 };
  const ours = { ...online, id: idOf('e3000002'), source_tier: 0, agent_id: KATO, agent_name: 'Kato Daniel' };
  const onlineCard = cards.buildWhatsappPropertySearchReply([online], { location: 'Kireka', searchType: 'rent' });
  assert.ok(onlineCard.endsWith(`\n\n${TERMS}`), onlineCard);
  assert.strictEqual(route.whatsappReplyKind(onlineCard), 'pick');
  const ourCard = cards.buildWhatsappPropertyPickCard(ours);
  assert.ok(!ourCard.includes(TERMS));
  assert.match(ourCard, /👔 makaug agent: Kato Daniel/);
});

test('"4-bed property, Ntinda · house" is a 4-bed house in Ntinda', () => {
  const row = { id: idOf('f4000001'), title: '4-bed property for sale in Ntinda', property_type: 'house', bedrooms: 4, listing_type: 'sale', area: 'Ntinda' };
  const list = cards.buildWhatsappPropertySearchReply([row, { ...row, id: idOf('f4000002'), property_type: 'apartment' }], { location: 'Ntinda', searchType: 'sale' });
  assert.match(list, /\*1\.\* 4-bed house, Ntinda\n/);
  assert.match(list, /\*2\.\* 4-bed apartment, Ntinda\n/);
  assert.doesNotMatch(list, /property, Ntinda · /);
});
