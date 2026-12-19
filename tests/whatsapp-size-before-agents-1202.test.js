'use strict';

/**
 * The size asked for comes before whose listing it is (the owner, 2 Dec 2026:
 * "size before agents").
 *
 * "2 bedroom to rent in Kyanja" opened with our agents' three- and
 * five-bedroom houses, and the two-bedroom flat found online that was asked
 * for came sixth. A home with at least that many bedrooms is found, and our
 * agents' came first whatever their size. Now every two-bedroom one comes
 * first, ours first among them; one bedroom more goes under "Close to what you
 * asked for" ahead of the rest, and two or more bedrooms more go last.
 *
 * 19 Dec 2026 (Arthur: "agent properties first, where we clearly show these
 * are from our agents ... and these are from found online"): the size asked
 * still decides which ten make the list and their order inside each source,
 * but the list is shown by source, our agents' first, each with what was
 * asked before "Close to what you asked for".
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const route = require('../routes/whatsapp').__test;
const card = require('../services/whatsappPropertyCardService');

let next = 0;
function home(beds, { tier = 0, close = '', size = 2, sizeCount = 3, total = 6 } = {}) {
  next += 1;
  return {
    id: `d0000${String(next).padStart(3, '0')}-0000-4000-8000-000000000000`,
    title: `${beds}-bed home, Kyanja`,
    listing_type: 'rent',
    area: 'Kyanja',
    district: 'Kampala',
    bedrooms: beds,
    price: 1500000,
    price_period: 'month',
    source_tier: tier,
    agent_id: tier === 0 ? 'a0000001-0000-4000-8000-000000000000' : null,
    agent_name: tier === 0 ? 'Kato Daniel' : null,
    size_asked: size,
    size_count: sizeCount,
    total_count: total,
    ...(close ? { close_match: close } : {})
  };
}

test('the size asked for first, from every source; one more next; much bigger last', () => {
  const rows = [
    home(2, { tier: 0 }), home(2, { tier: 1 }), home(2, { tier: 2 }), // the SQL brings the size asked first
    home(3, { tier: 0 }), home(5, { tier: 0 }), home(5, { tier: 2 }),
    { ...home(2, { tier: 2 }), close_match: 'nearby', size_asked: undefined }
  ];
  const sorted = route.sizeAskedFirst(rows);
  assert.deepStrictEqual(sorted.map((row) => [row.bedrooms, row.close_match || '']), [
    [2, ''], [2, ''], [2, ''],
    [3, 'bigger'],
    [2, 'nearby'],
    [5, 'much_bigger'], [5, 'much_bigger']
  ]);
  assert.ok(sorted.filter((row) => !row.close_match).every((row) => row.total_count === 3), 'the heading counts the two-bedroom ones');

  const list = card.buildWhatsappPropertySearchReply(card.orderRowsForList(sorted), { location: 'Kyanja', searchType: 'rent' });
  assert.match(list, /🔎 \*3 homes to rent in Kyanja\* and 4 close to what you asked/);
  const at = (text, from = 0) => list.indexOf(text, from);
  const [agents, listed, online] = card.SOURCE_SECTIONS.map((section) => at(section.title));
  assert.ok(agents > 0 && agents < listed && listed < online, 'our agents first, then listed with makaug, then found online');
  assert.ok(at('2-bed home', agents) < at(card.CLOSE_MATCHES_TITLE, agents) && at(card.CLOSE_MATCHES_TITLE, agents) < listed,
    'our two-bedroom one first, then our bigger ones under "Close to what you asked for"');
  assert.ok(at('2-bed home', online) < at(card.CLOSE_MATCHES_TITLE, online), 'and the same inside found online');
  const numbered = [...list.matchAll(/\*(\d+)\.\* (\d)-bed home/g)].map((match) => Number(match[2]));
  assert.deepStrictEqual(numbered, [2, 3, 5, 2, 2, 2, 5]);
});

test('a list with none of the size asked, a list for no size, and a list of other sizes are left as they were', () => {
  const noneOfIt = [home(3, { tier: 0 }), home(4, { tier: 2 })];
  assert.deepStrictEqual(route.sizeAskedFirst(noneOfIt), noneOfIt);
  const anySize = [{ ...home(3), size_asked: undefined }, { ...home(1), size_asked: undefined }];
  assert.deepStrictEqual(route.sizeAskedFirst(anySize), anySize);
  // Rows a smaller look found (asked one bedroom fewer) do not say what the list was asked.
  const smallerOnly = [{ ...home(1, { size: 1 }), close_match: 'smaller' }, { ...home(2), size_asked: undefined }];
  assert.deepStrictEqual(route.sizeAskedFirst(smallerOnly), smallerOnly);
  assert.deepStrictEqual(route.sizeAskedFirst([]), []);
});

test('the close ones of the size asked make the list before the much bigger homes; ours are shown first', async () => {
  const found = [home(2, { tier: 2 }), home(5, { tier: 0 }), home(5, { tier: 0 }), home(6, { tier: 0 }), home(5, { tier: 2 }), home(5, { tier: 1 }), home(4, { tier: 0 }), home(5, { tier: 0 }), home(7, { tier: 2 }), home(5, { tier: 0 })];
  const near = (n, beds) => ({ id: `e0000${n}00-0000-4000-8000-000000000000`, title: `${beds}-bed near`, listing_type: 'rent', area: 'Kisaasi', district: 'Kampala', bedrooms: beds, price: 1000000, distance_km: 1.2 });
  const deps = {
    resolveAreaPoint: () => ({ lat: 0.37, lng: 32.6, label: 'Kyanja' }),
    findPropertiesNearWhatsappWithFilters: async (_type, _point, _filters, miles) => ({ rows: miles === 3 ? [near(1, 3), near(2, 2), near(3, 2)] : [], usedNearestFallback: false }),
    findPropertiesByNaturalFilters: async () => []
  };
  const filled = await route.withCloseMatches(found, { searchType: 'rent', area: 'Kyanja', bedsMin: 2 }, deps);
  const close = filled.filter((row) => row.close_match).map((row) => [row.bedrooms, row.close_match]);
  assert.deepStrictEqual(close, [[2, 'nearby'], [2, 'nearby'], [3, 'nearby']], 'ten found in Kyanja, but only one of them the size asked: the same size close by is still looked for, nearest size first');
  const shown = card.orderRowsForList(route.sizeAskedFirst(filled));
  assert.strictEqual(shown.length, 10);
  // Which ten: the one of the size asked, the three close by, then six much
  // bigger, ours first at that level (the much bigger ones found online and
  // listed with us are left off).
  assert.strictEqual(shown.filter((row) => !row.close_match).length, 1);
  assert.deepStrictEqual(shown.filter((row) => row.close_match === 'nearby').map((row) => row.bedrooms), [2, 2, 3]);
  const muchBigger = shown.filter((row) => row.close_match === 'much_bigger');
  assert.strictEqual(muchBigger.length, 6);
  assert.ok(muchBigger.every((row) => card.listSectionTier(row) === 0), 'ours');
  // How they are shown: ours first, then the rest by where they came from.
  const tiers = shown.map((row) => card.listSectionTier(row));
  assert.deepStrictEqual(tiers, [...tiers].sort((a, b) => a - b));
  assert.deepStrictEqual(shown.slice(6).map((row) => [row.bedrooms, row.close_match || '']), [[2, 'nearby'], [2, 'nearby'], [3, 'nearby'], [2, '']]);
});
