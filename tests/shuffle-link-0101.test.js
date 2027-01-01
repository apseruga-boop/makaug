'use strict';

/**
 * 1 Jan 2027: a WhatsApp search is answered with one link.
 *
 * "I'm looking for a property in Rubaga" was answered with ten properties and
 * ten links, and where to see the rest. It is now answered with how many we
 * found and one link, "Your shuffle cards are ready": makaug.com/s/<code>
 * opens those same properties as the cards people swipe on the website, in
 * the language they wrote in.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const db = require('../config/database');
const properties = require('../routes/properties');
const route = require('../routes/whatsapp').__test;
const ai = require('../services/aiService');
const decks = require('../services/shuffleDeckService');
const page = require('../services/shuffleDeckPage');
const words = require('../assets/shuffle-deck-words.js');
const { sanitizePublicHtml } = require('../services/publicHtmlSanitizer');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const sitePage = () => sanitizePublicHtml(read('index.html'), { pathname: '/s/cards' });
const LANGUAGES = ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar'];
const idOf = (n) => `0000${String(n).padStart(4, '0')}-0000-4000-8000-000000000000`;
// A property as the website's own list gives it.
const home = (n, extra = {}) => ({
  id: idOf(n),
  title: `2-bed house for rent in Rubaga ${n}`,
  listing_type: 'rent',
  property_type: 'house',
  bedrooms: 2,
  price: 500000 + n * 1000,
  price_currency: 'UGX',
  price_period: 'month',
  area: 'Rubaga',
  district: 'Kampala',
  agent_id: 'a1',
  agent_name: 'Test Grace Homes',
  primary_image_url: `https://media.example.invalid/${n}.jpg`,
  extra_fields: {},
  ...extra
});
const online = (n, extra = {}) => home(n, { agent_id: null, agent_name: null, listing_origin: 'found_online', third_party_discovery_result: true, ...extra });
const ours = (n, extra = {}) => home(n, { agent_id: null, agent_name: null, ...extra });

/** The decks table, as much of it as is asked for. */
function aDeckTable() {
  const rows = [];
  const query = async (sql, params = []) => {
    const q = String(sql).replace(/\s+/g, ' ').trim();
    if (/^INSERT INTO whatsapp_shuffle_decks/.test(q)) {
      const [code, deckKey, ids, facts, lang] = params;
      let row = rows.find((item) => item.deck_key === deckKey);
      if (row) row.times_sent += 1;
      else { row = { code, deck_key: deckKey, ids, facts: JSON.parse(facts), lang, times_sent: 1, opens: 0, created_at: new Date() }; rows.push(row); }
      return { rows: [row], rowCount: 1 };
    }
    if (/FROM whatsapp_shuffle_decks WHERE code = \$1/.test(q)) return { rows: rows.filter((row) => row.code === params[0]) };
    if (/^UPDATE whatsapp_shuffle_decks SET opens/.test(q)) { const row = rows.find((item) => item.code === params[0]); if (row) row.opens += 1; return { rows: [], rowCount: row ? 1 : 0 }; }
    return { rows: [], rowCount: 0 };
  };
  return { rows, query };
}

/** The bot on a made-up database: `live` is what the website would open. */
async function withSite({ live = [], session = {}, query = null }, run) {
  const table = aDeckTable();
  const before = { query: db.query, search: properties.searchPublicListings };
  const asked = [];
  db.query = async (sql, params = []) => {
    const own = query ? await query(String(sql), params) : null;
    if (own) return own;
    if (/FROM whatsapp_sessions/.test(sql)) return { rows: [{ session_data: session }], rowCount: 1 };
    return table.query(sql, params);
  };
  properties.searchPublicListings = async (wanted) => {
    asked.push(wanted);
    const ids = String(wanted.ids).split(',');
    return { ok: true, data: live.filter((row) => ids.includes(row.id)) };
  };
  try { return await run({ table, asked }); } finally { db.query = before.query; properties.searchPublicListings = before.search; }
}

const listFor = (rows, { location = 'Rubaga', type = 'rent', ...options } = {}) => route.formatPropertySearchMessage('en', rows, location, type, options);
const cardsFor = (rows, { lang = 'en', live = rows, ...options } = {}) => withSite({ live }, () => route.withShuffleCards({ message: listFor(rows, options), lang }));
const linksIn = (text) => String(text).match(/makaug\.com\/\S+/g) || [];

// ------------------------------------------------------------ 1. the message

test('ten properties are one link, and how many we found', async () => {
  const rows = Array.from({ length: 10 }, (_, i) => home(i + 1, { total_count: 14 }));
  const list = listFor(rows);
  assert.ok(linksIn(list).length >= 10, 'the list had a link for each');
  const message = await cardsFor(rows);
  assert.match(message, /^🔎 We found \*14 homes to rent in Rubaga\*\.$/m);
  assert.match(message, /^🃏 \*Your shuffle cards are ready\* 👇$/m);
  assert.strictEqual(linksIn(message).length, 1, 'one link');
  assert.match(message, /^https:\/\/makaug\.com\/s\/[2-9a-z]{7}$/m);
  assert.doesNotMatch(message, /makaug\.com\/p\/|See all|Tap a link for/);
  assert.ok(message.length < 800, `${message.length} characters`);
});

test('one found is "1 home", and a shuffle card, with what it is', async () => {
  const message = await cardsFor([home(1)], { location: 'Kololo' });
  assert.match(message, /We found \*1 home to rent in Kololo\*\./);
  assert.match(message, /\*Your shuffle card is ready\*/);
  assert.match(message, /🏡 .*USh 501K a month/);
  assert.match(message, /Reply \*CONTACT\*/);
});

test('what only comes close is counted apart', async () => {
  const rows = [home(1), home(2), home(3, { close_match: true, distance_label: '2.3 km from Rubaga' }), home(4, { close_match: true })];
  const message = await cardsFor(rows);
  assert.match(message, /We found \*2 homes to rent in Rubaga\*, and 2 close to what you asked for\./);
});

test('a property the website would not open is not on the cards, nor in the number', async () => {
  const rows = [home(1), home(2), home(3)];
  const message = await cardsFor(rows, { live: rows.slice(0, 2) });
  assert.match(message, /\*2 homes to rent in Rubaga\*/);
  const none = await cardsFor(rows, { live: [] });
  assert.strictEqual(none, listFor(rows), 'with none of them open, the list goes as before');
});

test('our agents, and what was found online, are said once', async () => {
  const message = await cardsFor([home(1), home(2), ours(3), online(4), online(5)]);
  assert.match(message, /^👔 2 are from makaug agents, and come first\.$/m);
  assert.match(message, /^🌐 2 were found online and we haven't checked them: call first, and see the place before you pay anything\.$/m);
  assert.match(await cardsFor([home(1), home(2)]), /^👔 All of these are from makaug agents, checked by our team\.$/m);
  assert.match(await cardsFor([online(1), online(2)]), /^🌐 We found these online and haven't checked them/m);
});

test('when the cards cannot be made, or are switched off, the list goes as it did', async () => {
  const rows = [home(1), home(2)];
  const list = listFor(rows);
  const broken = await withSite({ live: rows, query: async (sql) => { if (/INSERT INTO whatsapp_shuffle_decks/.test(sql)) throw new Error('no table'); return null; } }, () => route.withShuffleCards({ message: list, lang: 'en' }));
  assert.strictEqual(broken, list);
  process.env.WHATSAPP_SHUFFLE_CARDS = 'off';
  try { assert.strictEqual(await cardsFor(rows), list); } finally { delete process.env.WHATSAPP_SHUFFLE_CARDS; }
  assert.strictEqual(await route.withShuffleCards({ message: 'Good morning! How can I help?', lang: 'en' }), 'Good morning! How can I help?');
});

test('two people asking for the same homes in the same second both get their cards', async () => {
  const rows = [home(1), home(2)];
  await withSite({ live: rows }, async () => {
    const [first, second] = [listFor(rows), listFor(rows, { lead: 'Here is what I have:' })];
    for (const message of await Promise.all([first, second, first].map((list) => route.withShuffleCards({ message: list, lang: 'en' })))) assert.strictEqual(linksIn(message).length, 1);
  });
});

test('homes to rent and homes for sale together: to rent or to buy is asked', async () => {
  const mixed = [home(1), home(2), home(3, { listing_type: 'sale', price: 90000000, price_period: null })];
  const message = await cardsFor(mixed, { type: 'any' });
  assert.match(message, /\*3 properties in Rubaga\*/);
  assert.match(message, /To \*rent\* or to \*buy\*\? Tell me, with your budget/);
  assert.match(await cardsFor([home(1), home(2)], { type: 'any' }), /Want another area, price or size\?/, 'all of one kind: nothing to choose');
});

test('more than the cards hold: where the rest are is only said when one page has them', async () => {
  const facts = { type: 'rent', place: { kind: 'in', names: ['Kira'] }, total: 1532, exact: 100, cards: 100, close: 0 };
  assert.match(words.message(facts, 'en', { url: 'x' }), /^📚 The first 100 are on your cards\. The last card takes you to all 1,532\.$/m);
  for (const lang of LANGUAGES) {
    const line = words.capped({ ...facts, type: 'any' }, lang);
    assert.ok(line.includes('100') && !line.includes('1,532'), `${lang}: ${line}`);
    assert.strictEqual(words.rentAndBuy(lang).length, 2, lang);
  }
  // To rent and for sale together: a page for each, on the last card.
  const rows = [...Array.from({ length: 8 }, (_, i) => home(i + 1, { total_count: 130 })), home(9, { listing_type: 'sale', price_period: null, total_count: 130 }), home(10, { total_count: 130 })];
  await withSite({ live: rows }, async ({ table }) => {
    await route.withShuffleCards({ message: listFor(rows, { type: 'any' }), lang: 'en' });
    const kept = table.rows[0].facts;
    assert.strictEqual(kept.mixed, true);
    assert.strictEqual(kept.browseRent, '/to-rent?listing_type=rent&area=Rubaga');
    assert.strictEqual(kept.browseSale, '/for-sale?listing_type=sale&area=Rubaga');
  });
});

// ------------------------------------------------------------ 2. in nine languages

test('every language has every word, and its message is whole', () => {
  // Miles are only said where the language says them; "near" everywhere else.
  const keys = Object.keys(words.WORDS.en).filter((key) => key !== 'miles');
  for (const lang of LANGUAGES) {
    for (const key of keys) assert.ok(words.WORDS[lang][key], `${lang} has ${key}`);
    for (const type of words.TYPES) for (const total of [1, 2, 11, 130]) {
      const facts = { type, place: { kind: 'in', names: ['Rubaga'] }, total, exact: Math.min(total, 100), close: total === 2 ? 3 : 0, cards: Math.min(total, 100) + (total === 2 ? 3 : 0), agents: 1, online: 1, beds: 2, home: 'house', budget: { text: 'USh 1M', monthly: true } };
      const message = words.message(facts, lang, { url: 'https://makaug.com/s/k7m2xqp' });
      assert.doesNotMatch(message, /undefined|null|NaN|\{[a-z]+\}/, `${lang} ${type} ${total}`);
      assert.match(message, /^https:\/\/makaug\.com\/s\/k7m2xqp$/m);
      assert.match(message, /Rubaga/);
      if (lang !== 'en') assert.doesNotMatch(message, /\b(?:homes?|properties|found|ready|swipe|bedrooms?)\b/i, `${lang}: no English left in it`);
    }
    for (const line of words.nothingThere({ kind: 'in', names: ['Kira'] }, lang)) assert.doesNotMatch(line, /undefined|\{/);
  }
});

test('the cards message of each language says how many, and that they are ready', async () => {
  const rows = [home(1), home(2)];
  const ready = { lg: 'Kaadi zo eza Shuffle zitegekeddwa', sw: 'Kadi zako za Shuffle ziko tayari', ac: 'Kad mamegi me Shuffle dong oyikke', ny: 'Kaadi zaawe za Shuffle ziteekateekirwe', rn: 'Kaadi zaawe za Shuffle zaateekateekwa', sm: 'Kaadi dho edha Shuffle dhitegekeibwa' };
  for (const [lang, line] of Object.entries(ready)) assert.ok((await cardsFor(rows, { lang })).includes(`🃏 *${line}*`), lang);
  assert.match(await cardsFor(rows, { lang: 'lg' }), /Tuzudde \*amayumba 2 ag'okupangisa e Rubaga\*/);
  assert.match(await cardsFor(rows, { lang: 'sw' }), /Tumepata \*nyumba 2 za kupanga huko Rubaga\*/);
});

test('the language somebody writes in is known, and "to rent" and "to buy" in it', () => {
  const cases = [
    ["Noonya ennyumba ey'okupangisa e Rubaga", 'lg', 'rent'],
    ['Nnoonya nyumba okugula e Rubaga', 'lg', 'sale'],
    ['Natafuta nyumba ya kupanga Ntinda', 'sw', 'rent'],
    ['Nataka kununua nyumba Kira', 'sw', 'sale'],
    ["Ninsherura enju y'okupangisa omuri Rubaga", 'ny', 'rent'],
    ["Ninshaka enju y'okupangisa omuri Rubaga", 'rn', 'rent'],
    ["Noonia enhumba ey'okukodesa e Rubaga", 'sm', 'rent'],
    ['Ayenyo ot me apanga i Ntinda', 'ac', 'rent'],
    ['በKololo የሚከራይ ቤት እፈልጋለሁ', 'am', 'rent'],
    ['أبحث عن منزل للإيجار في Ntinda', 'ar', 'rent'],
    ["I'm looking for a house to rent in Rubaga", 'en', 'rent']
  ];
  for (const [said, lang, type] of cases) {
    const heard = route.detectLanguageFromText(said);
    assert.strictEqual(heard.code, lang, said);
    assert.ok(heard.confidence >= 0.9, `${said}: sure enough to answer in it`);
    assert.strictEqual(route.parseSearchType(ai.normalizeMultilingualSearchText(said)), type, said);
  }
  // Amito and Ayenyo are names too: said as one, the chat stays in English.
  for (const said of ['Hello am Amito from Gulu, looking for a house', 'My name is Ayenyo and I need a room in Ntinda']) assert.strictEqual(route.detectLanguageFromText(said).code, 'en', said);
  // "1 ot 2 bedrooms" is a slip of the finger, and English goes on.
  assert.ok(route.detectLanguageFromText('1 ot 2 bedrooms in Kira').confidence < 0.9);
});

test('the answer to "to rent or to buy?" is known in each language', () => {
  const answers = { lg: ['kupangisa', 'kugula'], sw: ['kupanga', 'kununua'], ac: ['apanga', 'wilo'], ny: ['kupangisa', 'kugura'], rn: ['kupangisa', 'kugura'], sm: ['kukodesa', 'kugula'], am: ['መከራየት', 'መግዛት'], ar: ['الإيجار', 'الشراء'] };
  for (const [lang, [rent, buy]] of Object.entries(answers)) {
    assert.ok(words.WORDS[lang].rentOrBuy.includes(`*${rent}*`) && words.WORDS[lang].rentOrBuy.includes(`*${buy}*`), `${lang} asks with the words it knows`);
    assert.strictEqual(route.parseSearchType(ai.normalizeMultilingualSearchText(rent)), 'rent', `${lang} ${rent}`);
    assert.strictEqual(route.parseSearchType(ai.normalizeMultilingualSearchText(buy)), 'sale', `${lang} ${buy}`);
  }
});

test('Rukiga has its cards, though the rest of the chat waits for a Rukiga speaker', () => {
  assert.strictEqual(route.cardsLanguage({ activeLang: 'rn', text: '' }), 'en', 'nothing says Rukiga');
  assert.strictEqual(route.cardsLanguage({ activeLang: 'en', text: "Ninshaka enju y'okupangisa" }), 'rn');
  assert.strictEqual(route.cardsLanguage({ activeLang: 'en', stored: 'rn', text: 'Kisaasi' }), 'rn', 'chosen in the menu');
  assert.strictEqual(route.cardsLanguage({ activeLang: 'en', stored: 'rn', text: 'I am looking for a house in Kisaasi' }), 'en');
  assert.strictEqual(route.cardsLanguage({ activeLang: 'lg', stored: 'rn', text: '' }), 'lg');
});

// ------------------------------------------------------------ 3. the deck

test('a deck is the same properties, agents first, and the same link when asked again', async () => {
  const live = [home(1), online(2), ours(3), home(4), online(5)];
  const table = aDeckTable();
  const deps = { publicRowsInOrder: async (ids) => ids.map((id) => live.find((row) => row.id === id)).filter(Boolean) };
  const make = (extra = {}) => decks.createDeck(table, { ids: live.map((row) => row.id), total: 9, type: 'rent', place: 'Rubaga', browse: '/to-rent?area=Rubaga', lang: 'en', ...extra }, deps);
  const deck = await make();
  assert.deepStrictEqual(deck.ids, [1, 4, 3, 2, 5].map(idOf), 'our agents, then listed with us, then found online');
  assert.ok(decks.isCode(deck.code));
  assert.deepStrictEqual([deck.facts.total, deck.facts.exact, deck.facts.cards, deck.facts.agents, deck.facts.online], [9, 5, 5, 2, 2]);
  assert.strictEqual((await make()).code, deck.code, 'the same search is the same link');
  assert.strictEqual(table.rows.length, 1);
  assert.notStrictEqual((await make({ lang: 'lg' })).code, deck.code, 'in Luganda it is another');
  assert.strictEqual(await decks.createDeck(table, { ids: ['x', ''] }, deps), null);
});

test('a property taken off since is not on the cards any more, and the numbers say so', async () => {
  let live = [home(1), home(2), home(3)];
  const table = aDeckTable();
  const deps = { publicRowsInOrder: async (ids) => ids.map((id) => live.find((row) => row.id === id)).filter(Boolean) };
  const deck = await decks.createDeck(table, { ids: live.map((row) => row.id), total: 3, type: 'rent', place: 'Rubaga' }, deps);
  live = live.slice(1);
  const now = await decks.openDeck(table, deck.code, deps);
  assert.deepStrictEqual([now.rows.length, now.facts.total, now.facts.agents], [2, 2, 2]);
  assert.strictEqual(await decks.openDeck(table, 'nothere', deps), null);
  assert.strictEqual(await decks.openDeck(table, "'; --", deps), null);
});

test('what is only the closest we have is never called what we found', async () => {
  const rows = Array.from({ length: 10 }, (_, i) => home(i + 1, { listing_type: 'sale', total_count: 138, price_period: null }));
  const message = await cardsFor(rows, { location: 'Uganda', type: 'sale', closest: true });
  assert.match(message, /^🔎 \*10 properties for sale\*$/m);
  assert.doesNotMatch(message, /We found|138|Uganda/);
});

test('where it is: a place, several, along a road, within some miles, near me', () => {
  const at = (label) => words.where(decks.placeFromLabel(label), 'en');
  assert.strictEqual(at('Rubaga'), 'in Rubaga');
  assert.strictEqual(at('Kisaasi, Kyanja and Ntinda'), 'in Kisaasi, Kyanja and Ntinda');
  assert.strictEqual(at('along Gayaza Road'), 'along Gayaza Road');
  assert.strictEqual(at('within 2 miles of Kyanja'), 'within 2 miles of Kyanja');
  assert.strictEqual(at('near me'), 'near you');
  assert.strictEqual(at('any area'), '');
  assert.strictEqual(words.where(decks.placeFromLabel('Kisaasi and Kyanja'), 'lg'), 'e Kisaasi ne Kyanja');
});

// ------------------------------------------------------------ 4. what they say next

test('the chat knows which cards it sent: "2" is the second', async () => {
  const live = [home(1), home(2), home(3)];
  const patched = [];
  await withSite({ live, query: async (sql, params) => { if (/UPDATE whatsapp_sessions|INSERT INTO whatsapp_sessions/.test(sql)) patched.push(params); return null; } }, async () => {
    const message = await route.withShuffleCards({ message: listFor(live), lang: 'en' });
    assert.strictEqual(route.whatsappReplyKind(message), 'results', 'known as the answer to a search');
    await route.rememberResultsShown('256700000001', message);
  });
  const kept = JSON.stringify(patched);
  assert.ok(kept.includes('last_results_deck'));
  for (const row of live) assert.ok(kept.includes(row.id), 'every card can be picked by its number');
});

test('the same search again is the same link, and in another language new cards', async () => {
  const rows = [home(1), home(2)];
  const at = new Date().toISOString();
  const session = { last_results: rows.map((row) => row.id), last_results_at: at, last_results_deck: 'k7m2xqp', last_results_deck_lang: 'en', last_search_brief: { at, search_type: 'rent', area: 'Rubaga' } };
  const again = route.sameListAgainReply({ reply: listFor(rows), sessionData: session, lang: 'en' });
  assert.match(again, /Your shuffle cards for that are just above/);
  assert.match(again, /https:\/\/makaug\.com\/s\/k7m2xqp/);
  assert.strictEqual(route.sameListAgainReply({ reply: listFor(rows), sessionData: session, lang: 'lg' }), '');
});

test('"2 bedrooms" after "a house under 1m" keeps the million', () => {
  const at = new Date().toISOString();
  const brief = { at, search_type: 'rent', area: 'Rubaga', property_type: 'house', max_budget_ugx: 1000000, budget_period: 'month' };
  assert.strictEqual(route.continueFromLastSearch({ searchType: 'any', bedsMin: 2 }, { last_search_brief: brief }).maxBudgetUgx, 1000000);
  // Another home is another budget, as before: a two-bedroom after a single room at 150k.
  const room = { ...brief, property_type: 'single room', max_budget_ugx: 150000 };
  assert.ok(!(Number(route.continueFromLastSearch({ searchType: 'any', bedsMin: 2 }, { last_search_brief: room }).maxBudgetUgx) > 0));
});

test('the rest of a search travels with the ten that are read in full', async () => {
  const ten = Array.from({ length: 10 }, (_, i) => home(i + 1, { total_count: 30 }));
  const rest = Array.from({ length: 30 }, (_, i) => home(i + 1));
  const rows = route.withRestOfResults(ten, async () => rest);
  assert.deepStrictEqual(Object.keys(rows), Object.keys(ten), 'nothing that counts or sorts ten sees it');
  const message = await withSite({ live: rest }, async ({ asked }) => {
    const text = await route.withShuffleCards({ message: listFor(rows), lang: 'en' });
    assert.strictEqual(String(asked[0].ids).split(',').length, 30, 'all thirty are on the cards');
    return text;
  });
  assert.match(message, /\*30 homes to rent in Rubaga\*/);
  assert.strictEqual(route.carryRestOfResults(rows, []).length, 0);
});

test('a search counts only what the website opens', () => {
  const { publicNotStaleFoundOnlineSql } = require('../utils/foundOnlineSql');
  const said = route.addWhatsappPublicListingFilter([], 'p');
  const sql = Array.isArray(said) ? said.join(' AND ') : String(said);
  assert.ok(sql.includes(publicNotStaleFoundOnlineSql('p')), 'an old one found online is not counted');
  assert.match(sql, /image|media|video/i, 'nor one with nothing to show');
});

test('"near me" is their location, in three languages, and never a place called "me"', () => {
  for (const said of ['I want a house to rent near me', 'house for rent near me under 1m', 'Natafuta nyumba ya kupanga karibu na mimi', "Njagala ennyumba ey'okupangisa okumpi nange", 'house to rent near here']) {
    assert.strictEqual(route.extractNaturalSearchFilters(said, {}, 'any', {}).useSharedLocation, true, said);
  }
  const asked = route.resolveWhatsappSearchLocation({ searchType: 'rent', area: 'Mimi', hasSignal: true }, 'Natafuta nyumba karibu na mimi');
  assert.deepStrictEqual([asked.useSharedLocation, asked.area, Boolean(asked.location_blocked)], [true, null, false], 'nor is it looked up on the map');
  assert.strictEqual(route.extractNaturalSearchFilters('house to rent near Makerere', {}, 'any', {}).useSharedLocation, false);
});

// ------------------------------------------------------------ 5. the page

const anOpenDeck = (extra = {}) => ({
  code: 'k7m2xqp',
  lang: 'lg',
  ids: [idOf(1), idOf(2)],
  rows: [home(1, { title: 'House </script><img src=x onerror=alert(1)>' }), online(2)],
  facts: { type: 'rent', place: { kind: 'in', names: ['Rubaga'] }, total: 2, exact: 2, close: 0, cards: 2, agents: 1, online: 1, notes: {}, browse: '/to-rent?area=Rubaga' },
  ...extra
});

test('the link opens the site with the cards in it, in their language', () => {
  const html = page.renderDeckPage(sitePage(), anOpenDeck());
  assert.match(html, /<html lang="lg" class="mk-on-deck"/);
  assert.match(html, /<h1 id="shuffle-deck-title">Amayumba 2 ag&#39;okupangisa e Rubaga<\/h1>/);
  assert.match(html, /id="shuffle-deck-first"/, 'the first card is there before any script');
  assert.ok(html.indexOf('makaug_deck_lang') < html.indexOf('/assets/'), 'the language is set before the site reads it');
  assert.ok(!html.includes('</script><img src=x'), 'a title cannot end the script it is in');
  const payload = JSON.parse(html.match(/id="shuffle-deck-data">([\s\S]*?)<\/script>/)[1]);
  assert.strictEqual(payload.rows.length, 2);
  assert.match(payload.rows[0]._price, /^USh 501K buli mwezi$/);
  assert.ok(!html.includes('id="page-home"'), 'only this page is sent');
  assert.match(page.renderDeckPage(sitePage(), anOpenDeck({ lang: 'ar' })), /<html lang="ar" class="mk-on-deck" dir="rtl"/);
});

test('the language is the link\'s the first time it is opened, and the visitor\'s after that', () => {
  const script = page.languageScript(anOpenDeck()).replace(/^<script>|<\/script>$/g, '');
  const store = new Map();
  const browser = () => ({ localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) }, document: { cookie: '' } });
  vm.runInNewContext(script, browser());
  assert.strictEqual(store.get('makaug_lang'), 'lg');
  store.set('makaug_lang', 'sw'); // changed in the menu
  vm.runInNewContext(script, browser());
  assert.strictEqual(store.get('makaug_lang'), 'sw', 'the same link again leaves it');
  vm.runInNewContext(page.languageScript(anOpenDeck({ code: 'm3n4p5q', lang: 'ac' })).replace(/^<script>|<\/script>$/g, ''), browser());
  assert.strictEqual(store.get('makaug_lang'), 'ac', 'a new link is the language it was asked in');
});

test('the address: no search engine, no copy kept, a dead link opens the search, previews are not counted', () => {
  const server = read('server.js');
  const handler = server.slice(server.indexOf("app.get('/s/:code'"), server.indexOf("app.get('/property/:id'"));
  assert.match(handler, /X-Robots-Tag', 'noindex, nofollow'/);
  assert.match(handler, /private, no-store/);
  assert.match(handler, /redirect\(302, deck\?\.facts\?\.browse \|\| '\/'\)/);
  assert.match(handler, /\^Mozilla/);
  assert.match(server, /startDeckCleaner\(db/);
  const table = read('db/migrations/323_whatsapp_shuffle_decks.sql').replace(/--.*$/gm, '');
  assert.doesNotMatch(table, /phone|name|message/i, 'nothing about who asked');
});

test('King can try a search, and see how many links are opened', () => {
  const admin = read('routes/admin.js');
  assert.match(admin, /router\.post\('\/whatsapp\/search-preview'/);
  assert.match(admin, /router\.get\('\/whatsapp\/shuffle-cards'/);
  const body = read('routes/whatsapp.js').match(/async function previewSearchAnswer[\s\S]*?\n}\n/)[0];
  assert.doesNotMatch(body, /logPropertySearchRequest|patchSessionData|notify|queue/i, 'nothing sent, logged or remembered');
});

test('on the phone: the last card, the photo\'s price, and the two languages that were not theirs', () => {
  const js = read('assets/mobile-shuffle.js');
  const css = read('assets/mobile-shuffle.css');
  assert.match(css, /\.mk-shuffle-media \.z-\\\[4\\\] \{\s*z-index: 4;/, 'the price is on the shade, not under it');
  assert.match(css, /\.mk-on-deck #language-spotlight/, 'room for the whole first card');
  for (const somali of ['Ka bood', 'Faahfaahin', 'Ku noqo']) assert.ok(!js.includes(somali) && !read('assets/i18n/site-sm.json').includes(somali), `Lusoga is not Somali: ${somali}`);
  for (const other of ['Simbuka', 'Ibisobanuro', 'Gusubira']) assert.ok(!js.includes(other), `Rukiga is not Kinyarwanda: ${other}`);
  assert.ok(/id="page-shuffle"[^>]*>\s*<div id="shuffle-deck-root"><\/div>/.test(read('index.html')), 'the site has the page');
});
