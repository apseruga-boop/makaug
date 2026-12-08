'use strict';
// Emma hidden test page v2/v3 (7 Dec 2026): guards, live search tool (rent vs sale, roads, our listings
// first, found online last), open_listing, contact capture with a saved search, speech helpers, 9 languages.
// No database, no network. Run: node --test tests/emma-test-page.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { createEmmaRouter } = require('../routes/emma');
const emma = require('../services/emmaConsultantService');
const { renderEmmaTestPage, emmaEnglishOnly, SDK_PATH } = require('../services/emmaTestPage');

const KEY = 'nk_FAKE_KEY_FOR_TESTS_0123456789abcdef';
const TOKEN = 'test-token-0123456789-abcdefghij';
const quiet = { warn() {}, info() {}, error() {} };
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function row(n, overrides = {}) {
  return {
    id: uuid(n), title: 'ZZTITLEZZ', area: 'Kyanja', district: 'Kampala', listing_type: 'sale',
    property_type: 'house', bedrooms: 4, price: 800000000, price_currency: 'UGX', price_period: null,
    primary_image_url: `https://img.example.com/${n}.jpg`, ...overrides
  };
}

async function start({ env = {}, rows = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => row(n)), byOrigin = null, sent = { sent: true }, detail = null, stays = [] } = {}) {
  const calls = [];
  const queries = [];
  const emails = [];
  const leads = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.endsWith('/usage')) return { ok: true, status: 200, json: async () => ({ limits: { concurrent_sessions: 1 }, active_sessions: 0, available_credits: 10 }) };
    return { ok: true, status: 201, json: async () => ({ token: 'st_fake', expires_at: '2026-12-07T16:00:00Z' }) };
  };
  const app = express();
  app.use(express.json());
  app.use(createEmmaRouter({
    db: {},
    env: { EMMA_TEST_ENABLED: 'true', EMMA_TEST_TOKEN: TOKEN, NUANCE_API_KEY: KEY, PUBLIC_BASE_URL: 'https://makaug.com', ...env },
    fetchImpl,
    logger: quiet,
    searchListings: async (query) => {
      queries.push(query);
      const data = byOrigin ? (byOrigin[query.listing_origin] || []) : rows;
      return { ok: true, data, pagination: { total: data.length } };
    },
    searchStays: async (_db, query) => { queries.push({ stays: true, ...query }); return { listings: stays, total: stays.length }; },
    loadDetail: async (_db, card) => (detail ? detail(card) : null),
    loadRefs: async (_db, ids) => Object.fromEntries(ids.map((id, i) => [id, `MK-TEST-${i + 1}`])),
    loadListings: async (_db, ids) => rows.filter((r) => ids.includes(r.id)).map((r, i) => ({ ...r, inquiry_reference: `MK-TEST-${i + 1}` })),
    sendEmail: async (args) => { emails.push(args); return sent; },
    helloLink: () => 'https://wa.me/10000000000?text=Hi%20makaug',
    createLead: async (_db, input) => { leads.push(input); return { id: 1 }; }
  }));
  const server = await new Promise((resolve) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, calls, queries, emails, leads, close: () => new Promise((r) => server.close(r)) };
}

const post = (base, path, headers = {}, body) => fetch(`${base}${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body || {})
});
const auth = { 'x-emma-test-token': TOKEN };

test('flag off, short token or no key: everything is 404 and the provider is never called', async () => {
  for (const env of [{ EMMA_TEST_ENABLED: 'false' }, { EMMA_TEST_TOKEN: 'short' }, { NUANCE_API_KEY: '' }]) {
    const s = await start({ env });
    try {
      const h = { 'x-emma-test-token': env.EMMA_TEST_TOKEN || TOKEN };
      assert.equal((await fetch(`${s.base}/emma-test?t=${h['x-emma-test-token']}`)).status, 404);
      for (const p of ['/api/emma/session', '/api/emma/search', '/api/emma/listing', '/api/emma/send']) assert.equal((await post(s.base, p, h, {})).status, 404, p);
      assert.equal(s.calls.length, 0);
      assert.equal(s.queries.length, 0);
    } finally { await s.close(); }
  }
});

test('missing or wrong token: 404', async () => {
  const s = await start();
  try {
    assert.equal((await fetch(`${s.base}/emma-test`)).status, 404);
    assert.equal((await fetch(`${s.base}/emma-test?t=wrong`)).status, 404);
    for (const p of ['/api/emma/session', '/api/emma/search', '/api/emma/send']) assert.equal((await post(s.base, p, { 'x-emma-test-token': 'nope' }, {})).status, 404, p);
  } finally { await s.close(); }
});

test('page: hidden, bundled SDK, results and send boxes, camera off by default, key never shown', async () => {
  const s = await start();
  try {
    const res = await fetch(`${s.base}/emma-test?t=${TOKEN}`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('x-robots-tag'), /noindex/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const html = await res.text();
    assert.ok(html.includes(SDK_PATH));
    assert.ok(!html.includes('esm.sh'));
    assert.ok(!html.includes(KEY));
    assert.match(html, /id="cards"/);
    assert.match(html, /Send me these/);
    assert.match(html, /id="camera" aria-pressed="false" aria-label="Turn on my camera"/);
    assert.match(html, /AI video provider/);
    assert.match(html, /https:\/\/wa\.me\//);
    assert.match(html, /maka<span>ug<\/span>/);
  } finally { await s.close(); }
});

test('session: responses delegation with the search tool, persona mira, key only in the auth header', async () => {
  const s = await start();
  try {
    const res = await post(s.base, '/api/emma/session', auth);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.token, 'st_fake');
    assert.ok(!JSON.stringify(body).includes(KEY));
    const mint = JSON.parse(s.calls.find((c) => c.url.endsWith('/session-tokens')).options.body);
    assert.equal(mint.personality.persona_id, 'mira');
    assert.equal(mint.interface_setup.delegation.type, 'responses');
    assert.deepEqual(mint.interface_setup.delegation.responses.tools.map((t) => t.name), ['search_listings', 'open_listing']);
    assert.equal(mint.interface_setup.delegation.responses.reasoning.effort, 'minimal');
  } finally { await s.close(); }
});

test('search: criteria become the public site query; 6 cards; spoken result carries no refs, links or long numbers', async () => {
  const s = await start();
  try {
    const res = await post(s.base, '/api/emma/search', auth, { criteria: { purpose: 'buy', area: 'Kyanja', budget_max: 900000000, budget_min: 100000000, bedrooms: 3 } });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.deepEqual(
      { listing_type: s.queries[0].listing_type, area: s.queries[0].area, min_price: s.queries[0].min_price, max_price: s.queries[0].max_price, min_beds: s.queries[0].min_beds },
      { listing_type: 'sale', area: 'Kyanja', min_price: '100000000', max_price: '900000000', min_beds: '3' }
    );
    assert.equal(body.cards.length, 6);
    assert.equal(body.cards[0].ref, 'MK-TEST-1');
    assert.equal(body.cards[0].url, `https://makaug.com/property/${uuid(1)}`);
    assert.equal(body.cards[0].image, 'https://img.example.com/1.jpg');
    assert.equal(body.cards[0].price_text, 'UGX 800,000,000');
    const spoken = JSON.stringify(body.tool_result);
    assert.equal(body.tool_result.results.length, 6);
    assert.ok(!/\d{5,}/.test(spoken), spoken);
    assert.ok(!/MK-|http|ZZTITLEZZ/.test(spoken), spoken);
    assert.match(body.tool_result.results[0].say, /^Card one: four bedroom house in Chahn-jah, Kahm-pah-lah, for sale, eight hundred million shillings/);
    assert.ok(!/\d/.test(spoken.replace(/"(total|shown|card|our_listings_shown|found_online_shown)":\d+/g, '')), spoken);
    assert.ok(emma.asciiOnly(spoken));
  } finally { await s.close(); }
});

test('search: land drops the bedroom filter and reversed budgets are swapped', () => {
  const { query } = emma.searchQueryFromCriteria({ purpose: 'land', area: 'Kira', bedrooms: 3, budget_min: 500, budget_max: 100 });
  assert.equal(query.listing_type, 'land');
  assert.equal(query.transaction_type, 'sale');
  assert.equal(query.min_beds, undefined);
  assert.equal(query.min_price, '100');
  assert.equal(query.max_price, '500');
});

test('send: emails the listings and saves an emma_ai lead with the refs; a number is saved, never messaged', async () => {
  const s = await start();
  try {
    const res = await post(s.base, '/api/emma/send', auth, { name: 'Test', email: 'Test@Example.com', phone: '+10 000 000 000', listing_ids: [uuid(1), uuid(2)] });
    const body = await res.json();
    assert.equal(res.status, 201);
    assert.equal(body.emailed, true);
    assert.equal(body.whatsapp_saved, true);
    assert.match(body.whatsapp_hello, /^https:\/\/wa\.me\//);
    assert.equal(s.emails.length, 1);
    assert.equal(s.emails[0].to, 'test@example.com');
    assert.match(s.emails[0].text, /MK-TEST-1/);
    assert.match(s.emails[0].text, /https:\/\/makaug\.com\/property\//);
    assert.equal(s.leads.length, 1);
    assert.equal(s.leads[0].source, 'emma_ai');
    assert.deepEqual(s.leads[0].metadata.listing_refs, ['MK-TEST-1', 'MK-TEST-2']);
    assert.equal(s.leads[0].metadata.whatsapp_requested, true);
    assert.equal(s.calls.length, 0, 'no outside call is made to message the number');
  } finally { await s.close(); }
});

test('send: needs a contact and listings on screen', async () => {
  const s = await start();
  try {
    assert.equal((await post(s.base, '/api/emma/send', auth, { listing_ids: [uuid(1)] })).status, 400);
    assert.equal((await post(s.base, '/api/emma/send', auth, { email: 'a@b.co', listing_ids: ['not-a-uuid'] })).status, 400);
    assert.equal(s.leads.length, 0);
  } finally { await s.close(); }
});

test('prompt: plain ASCII English, no provider name, pronunciation and money rules', () => {
  for (const text of [emma.EMMA_SYSTEM_PROMPT, emma.EMMA_TOOL_INSTRUCTIONS, JSON.stringify(emma.SEARCH_LISTINGS_TOOL)]) {
    assert.ok(emma.asciiOnly(text));
    assert.ok(!/nuance/i.test(text));
  }
  assert.match(emma.EMMA_SYSTEM_PROMPT, /maka U G/);
  assert.match(emma.EMMA_SYSTEM_PROMPT, /Happy to help/);
  assert.match(emma.EMMA_SYSTEM_PROMPT, /buy or to rent/);
  for (const road of ['Entebbe Road', 'Jinja Road', 'Gayaza Road', 'Bombo Road', 'Masaka Road', 'Ggaba Road']) assert.ok(emma.EMMA_SYSTEM_PROMPT.includes(road), road);
  assert.ok(emma.asciiOnly(JSON.stringify(emma.OPEN_LISTING_TOOL)));
  assert.match(emma.EMMA_SYSTEM_PROMPT, /Ugandan shillings/);
  for (const place of ['Kampala', 'Ntinda', 'Kira', 'Najjera', 'Muyenga', 'Kololo', 'Bukoto', 'Mukono', 'Wakiso', 'Entebbe', 'Munyonyo', 'Naalya', 'Kyanja', 'Bweyogerere', 'Kisaasi', 'Lubowa', 'Makindye', 'Nansana']) {
    assert.ok(emma.PRONUNCIATION[place], place);
  }
});

test('spoken prices read naturally', () => {
  assert.equal(emma.spokenPrice({ price: 800000000, price_currency: 'UGX' }), 'eight hundred million shillings');
  assert.equal(emma.spokenPrice({ price: 350000000, price_currency: 'UGX' }), 'three hundred and fifty million shillings');
  assert.equal(emma.spokenPrice({ price: 1200000, price_currency: 'UGX', price_period: 'month' }), 'one point two million shillings a month');
  assert.equal(emma.spokenPrice({ price: 850000, price_currency: 'UGX', price_period: 'mo' }), 'eight hundred and fifty thousand shillings a month');
  assert.equal(emma.spokenPrice({ price: 4500000000 }), 'four point five billion shillings');
  assert.equal(emma.spokenPrice({ price: 1500, price_currency: 'USD', price_period: 'month' }), 'one point five thousand US dollars a month');
  assert.equal(emma.numberWords(105), 'one hundred and five');
});

test('page strings: every new and v2 string is translated in all 9 languages', () => {
  assert.deepEqual(emmaEnglishOnly('en'), []);
  for (const lang of ['lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) assert.deepEqual(emmaEnglishOnly(lang), [], lang);
  const html = renderEmmaTestPage({ query: { t: 'x', lang: 'sw' }, headers: {} }, {});
  assert.match(html, /Nitumie hizi/);
  assert.match(renderEmmaTestPage({ query: { t: 'x', lang: 'lg' }, headers: {} }, {}), /Mpeereza bino/);
  assert.match(renderEmmaTestPage({ query: { t: 'x', lang: 'ar' }, headers: {} }, {}), /dir="rtl"/);
});

// ---- v3 ----

const rentRow = (n, o = {}) => row(n, { listing_type: 'rent', price: 2500000, price_period: 'mo', ...o });

test('rent vs sale: a rent search never shows a sale listing, a buy search never shows a rental', async () => {
  const mixed = [row(1), rentRow(2), row(3, { listing_type: 'land' }), rentRow(4), row(5, { price_period: 'month' }), row(6, { listing_type: 'student' })];
  const s = await start({ rows: mixed });
  try {
    const rent = await (await post(s.base, '/api/emma/search', auth, { criteria: { purpose: 'rent', category: 'home', area: 'Kyanja' } })).json();
    assert.ok(s.queries.every((q) => q.listing_type === 'rent'));
    assert.deepEqual(rent.cards.map((c) => c.id), [uuid(2), uuid(4)]);
    assert.ok(rent.cards.every((c) => c.kind === 'to rent'));
    s.queries.length = 0;
    const buy = await (await post(s.base, '/api/emma/search', auth, { criteria: { purpose: 'buy', category: 'home', area: 'Kyanja' } })).json();
    assert.ok(s.queries.every((q) => q.listing_type === 'sale'));
    assert.deepEqual(buy.cards.map((c) => c.id), [uuid(1)], 'sale only, and a sale row priced per month is dropped');
  } finally { await s.close(); }
});

test('rent vs sale: commercial and land follow the transaction type', async () => {
  const rows = [
    row(1, { listing_type: 'commercial', transaction_type: 'rent', price_period: 'month' }),
    row(2, { listing_type: 'commercial', transaction_type: 'sale' }),
    row(3, { listing_type: 'land', transaction_type: 'rent', price_period: 'mo' }),
    row(4, { listing_type: 'land', transaction_type: null, price_period: 'once' }),
    row(5, { listing_type: 'land', transaction_type: 'sale' })
  ];
  const s = await start({ rows });
  try {
    const shopRent = await (await post(s.base, '/api/emma/search', auth, { criteria: { purpose: 'rent', category: 'commercial', area: 'Kyanja' } })).json();
    assert.equal(s.queries[0].transaction_type, 'rent');
    assert.deepEqual(shopRent.cards.map((c) => c.id), [uuid(1)]);
    assert.equal(shopRent.cards[0].kind, 'commercial to rent');
    const shopBuy = await (await post(s.base, '/api/emma/search', auth, { criteria: { purpose: 'buy', category: 'commercial', area: 'Kyanja' } })).json();
    assert.deepEqual(shopBuy.cards.map((c) => c.id), [uuid(2)]);
    const landBuy = await (await post(s.base, '/api/emma/search', auth, { criteria: { purpose: 'buy', category: 'land', area: 'Kyanja' } })).json();
    assert.deepEqual(landBuy.cards.map((c) => c.id), [uuid(4), uuid(5)]);
    const landRent = await (await post(s.base, '/api/emma/search', auth, { criteria: { purpose: 'rent', category: 'land', area: 'Kyanja' } })).json();
    assert.deepEqual(landRent.cards.map((c) => c.id), [uuid(3)]);
  } finally { await s.close(); }
});

test('priority: our agents, then owners, then found online last with a badge and a closing line; photos first in each group', async () => {
  const byOrigin = {
    agent: [row(1, { primary_image_url: null }), row(2)],
    private: [row(3)],
    found_online: [row(4), row(5), row(6), row(7)]
  };
  const s = await start({ byOrigin });
  try {
    const body = await (await post(s.base, '/api/emma/search', auth, { criteria: { purpose: 'buy', category: 'home', area: 'Kyanja' } })).json();
    assert.deepEqual(s.queries.map((q) => q.listing_origin).sort(), ['agent', 'found_online', 'private']);
    assert.deepEqual(body.cards.map((c) => c.id), [uuid(2), uuid(1), uuid(3), uuid(4), uuid(5), uuid(6)]);
    assert.deepEqual(body.cards.map((c) => c.origin), ['agent', 'agent', 'private', 'found_online', 'found_online', 'found_online']);
    assert.equal(body.total, 7);
    assert.equal(body.tool_result.our_listings_shown, 3);
    assert.equal(body.tool_result.found_online_shown, 3);
    assert.equal(body.tool_result.closing_line, emma.FOUND_ONLINE_CLOSING);
    assert.match(body.tool_result.results[3].say, /found online\.$/);
    assert.match(body.tool_result.results[0].say, /from a makaug agent\.$/);
  } finally { await s.close(); }
  const ours = await start({ byOrigin: { agent: [row(1)], private: [], found_online: [] } });
  try {
    const body = await (await post(ours.base, '/api/emma/search', auth, { criteria: { purpose: 'buy', category: 'home', area: 'Kyanja' } })).json();
    assert.equal(body.tool_result.closing_line, undefined, 'no found-online line when none is shown');
  } finally { await ours.close(); }
});

test('roads: Entebbe Road searches the corridor, Emma says what it covers; Ggaba Road uses known areas', async () => {
  const s = await start({ rows: [rentRow(1, { area: 'Kajjansi', district: 'Wakiso' }), rentRow(2, { area: 'Lubowa', district: 'Wakiso' })] });
  try {
    const body = await (await post(s.base, '/api/emma/search', auth, { criteria: { purpose: 'rent', category: 'home', road: 'on Entebbe Rd', bedrooms: 2 } })).json();
    assert.equal(s.queries[0].area, 'Entebbe Road');
    assert.equal(body.plan.road, 'Entebbe Road');
    assert.match(body.tool_result.road, /^En-teb-beh Road covers Loo-boh-wah, Kah-jahn-see, Chee-ten-deh, Chee-soo-bee, Ah-bah-yee-tah Ah-bah-bee-ree, En-teb-beh/);
    assert.match(body.saved_search_url, /^https:\/\/makaug\.com\/to-rent\?area=Entebbe\+Road&bedrooms=2&shortlist=/);
    assert.match(body.tool_result.results[0].say, /Kah-jahn-see, Wah-chee-soh, to rent/);
  } finally { await s.close(); }
  const area = emma.searchPlanFromCriteria({ purpose: 'buy', category: 'home', area: 'Gayaza road' });
  assert.equal(area.query.area, 'Gayaza Road');
  const ggaba = emma.searchPlanFromCriteria({ purpose: 'rent', category: 'commercial', road: 'Gaba road' });
  assert.equal(ggaba.query.location_ids, 'kampala:kansanga,kampala:kabalagala,kampala:bunga,kampala:ggaba,kampala:munyonyo');
  assert.equal(ggaba.query.area, undefined);
  for (const name of ['Jinja Road', 'Bombo Road', 'Masaka Road', 'Hoima Road', 'Kira Road', 'Port Bell Road']) assert.ok(emma.findRoad(name), name);
  const both = emma.searchPlanFromCriteria({ purpose: 'buy', category: 'home', area: 'Kajjansi', road: 'Entebbe Road' });
  assert.equal(both.query.area, 'Kajjansi', 'an area beats the road when both are given');
});

test('short stays use the short-stay search and are priced per night', async () => {
  const stays = [{ id: uuid(9), slug: 'kololo-flat', title: 'Kololo flat', area: 'Kololo', district: 'Kampala', bedrooms: 1, nightly_ugx: 150000, primary_image: 'https://img.example.com/s.jpg', place_type_label: 'Entire place' }];
  const s = await start({ stays });
  try {
    const body = await (await post(s.base, '/api/emma/search', auth, { criteria: { purpose: 'rent', category: 'short_stay', area: 'Kololo', budget_max: 200000 } })).json();
    assert.equal(s.queries[0].stays, true);
    assert.equal(s.queries[0].q, 'Kololo');
    assert.equal(body.cards[0].source, 'stay');
    assert.equal(body.cards[0].url, 'https://makaug.com/short-term/kololo-flat');
    assert.match(body.tool_result.results[0].say, /one hundred and fifty thousand shillings a night/);
  } finally { await s.close(); }
});

test('open_listing: the card opens from the live listing; spoken lines carry no phone, link or long number', async () => {
  const detail = (card) => (card.id === uuid(2) ? {
    ...row(2, { listing_type: 'rent', price: 1800000, price_period: 'month', listing_origin: 'agent', agent_company: 'Test Homes' }),
    title: 'Lovely 3 bed house', bathrooms: 2,
    description: 'Spacious house with a garden. Call 0700 000 000 or see https://example.com. Water 24 hours.',
    images: [{ url: 'https://img.example.com/2a.jpg' }, { url: 'https://img.example.com/2b.jpg' }, { url: 'http://insecure.example.com/x.jpg' }]
  } : null);
  const s = await start({ detail });
  try {
    const res = await post(s.base, '/api/emma/listing', auth, { card_number: 2, card: { id: uuid(2), source: 'property' } });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.detail.card_number, 2);
    assert.deepEqual(body.detail.images, ['https://img.example.com/2a.jpg', 'https://img.example.com/2b.jpg']);
    assert.equal(body.detail.kind, 'to rent');
    assert.equal(body.detail.bathrooms, 2);
    assert.equal(body.detail.agent, 'Test Homes');
    assert.equal(body.detail.url, `https://makaug.com/property/${uuid(2)}`);
    const spoken = body.tool_result.say.join(' ');
    assert.match(spoken, /^Card two is a four bedroom house in Chahn-jah, Kahm-pah-lah, to rent, one point eight million shillings a month/);
    assert.match(spoken, /two bathrooms/);
    assert.ok(!/\d/.test(spoken), spoken);
    assert.ok(!/http|example\.com|0700/.test(spoken), spoken);
    assert.equal((await post(s.base, '/api/emma/listing', auth, { card_number: 3, card: { id: uuid(3) } })).status, 404);
    assert.equal((await post(s.base, '/api/emma/listing', auth, { card_number: 1, card: { id: 'nope' } })).status, 400);
  } finally { await s.close(); }
});

test('open_listing: a found-online card ends with the check-it-yourself line and names no agent', () => {
  const card = emma.cardFromRow(row(1, { listing_origin: 'found_online', agent_name: 'Someone' }));
  const { detail, tool_result: out } = emma.detailFromListing({ description: 'Nice plot.' }, card, { cardNumber: 1 });
  assert.equal(detail.found_online, true);
  assert.equal(detail.agent, null);
  assert.equal(out.say[out.say.length - 1], emma.FOUND_ONLINE_CLOSING);
});

test('contact typed in chat: lead saved with the filters and a saved-search link; email carries the link; nothing is messaged', async () => {
  const s = await start();
  try {
    const criteria = { purpose: 'rent', category: 'home', road: 'Entebbe Road', budget_max: 3000000, bedrooms: 3 };
    const res = await post(s.base, '/api/emma/send', auth, { via: 'chat', phone: '+10 000 000 000', email: 'a@b.co', criteria, listing_ids: [uuid(1), uuid(2)] });
    const body = await res.json();
    assert.equal(res.status, 201);
    assert.match(body.saved_search_url, /^https:\/\/makaug\.com\/to-rent\?area=Entebbe\+Road&max_price=3000000&bedrooms=3&shortlist=00000000-0000-4000-8000-000000000001%2C00000000-0000-4000-8000-000000000002/);
    const lead = s.leads[0];
    assert.equal(lead.source, 'emma_ai');
    assert.equal(lead.metadata.saved_search_url, body.saved_search_url);
    assert.equal(lead.metadata.typed_in_chat, true);
    assert.equal(lead.metadata.criteria.listing_type, 'rent');
    assert.equal(lead.metadata.whatsapp_requested, true);
    assert.ok(s.emails[0].text.includes(body.saved_search_url));
    assert.equal(s.calls.length, 0);
    const onlyCriteria = await post(s.base, '/api/emma/send', auth, { via: 'chat', email: 'c@d.co', criteria });
    assert.equal(onlyCriteria.status, 201, 'a contact with filters but no cards yet is still saved');
  } finally { await s.close(); }
});

test('page v3: numbered cards with a found-online badge, a detail view, the open_listing tool and chat contact capture', async () => {
  const s = await start();
  try {
    const html = await (await fetch(`${s.base}/emma-test?t=${TOKEN}`)).text();
    assert.match(html, /id="detail"/);
    assert.match(html, /id="fo-note"/);
    assert.match(html, /open_listing/);
    assert.match(html, /class="badge fo"/);
    assert.match(html, /contactIn\(text\)/);
    assert.match(html, /Happy to help/);
    assert.match(html, /Open your saved search/);
    assert.ok(!html.includes(KEY));
  } finally { await s.close(); }
});

test('descriptions read aloud: money and numbers in words, no phones or links, whole words only', () => {
  const said = emma.spokenDescription('Listed at UGX 1,500,000 per month, 3 bedrooms, 24/7 security. Call 0700 000 000 or www.example.com. ' + 'Spacious garden and parking. '.repeat(12));
  assert.match(said, /^Listed at one point five million shillings per month, three bedrooms, day and night security\. Call or Spacious/);
  assert.ok(!/\d|www|example/.test(said), said);
  assert.ok(said.length <= 221 && /[a-z]\.$/.test(said), said);
});

// ---- v4 ----

const { cardNumberFrom, openRequestIn } = require('../services/emmaSpokenNumbers');
const convo = require('../services/emmaConversationLog');

test('spoken card numbers: six, number 6, the sixth one, the last one, second to last; out of range is 0', () => {
  for (const said of [6, '6', 'six', 'Six', 'number 6', 'the sixth one', '6th', 'the last one', 'last']) assert.equal(cardNumberFrom(said, 6), 6, String(said));
  assert.equal(cardNumberFrom('second to last', 6), 5);
  assert.equal(cardNumberFrom('the last one', 4), 4);
  assert.equal(cardNumberFrom(7, 6), 0);
  assert.equal(cardNumberFrom('', 6), 0);
  assert.equal(cardNumberFrom(null, 6), 0);
});

test('voice safety net: open requests are found; "two bedroom" and plain answers are not card requests', () => {
  const yes = { 'Open six in more detail': 6, 'open number 6': 6, 'Can you open the sixth one?': 6, 'Show me the last one': 6, 'tell me more about card three': 3, 'Six in more detail please': 6, 'Go to the 5th': 5, 'open the second to last one': 5 };
  for (const [said, n] of Object.entries(yes)) assert.equal(openRequestIn(said, 6), n, said);
  for (const said of ['show me two bedroom houses', 'open two bedroom', 'I want to rent in Kira', 'my budget is two million', 'yes']) assert.equal(openRequestIn(said, 6), 0, said);
  assert.equal(openRequestIn('open six', 0), 0, 'no cards on screen');
  assert.equal(openRequestIn('open six', 4), 0, 'only four cards');
});

test('open_listing tool: number as a digit, the visitor words kept, ASCII and no provider name', () => {
  const p = emma.OPEN_LISTING_TOOL.parameters.properties;
  assert.equal(p.card_number.type, 'integer');
  assert.equal(p.which.type, 'string');
  assert.match(emma.EMMA_TOOL_INSTRUCTIONS, /open six, number six, the sixth one, the last one/);
  assert.match(emma.EMMA_SYSTEM_PROMPT, /always call open_listing/);
  assert.match(emma.EMMA_SYSTEM_PROMPT, /You always speak first/);
  assert.ok(emma.EMMA_SYSTEM_PROMPT.includes(emma.EMMA_GREETING));
  assert.ok(/^[\x20-\x7e\n]+$/.test(emma.EMMA_SYSTEM_PROMPT + emma.EMMA_TOOL_INSTRUCTIONS + JSON.stringify(emma.EMMA_TOOLS)));
  assert.ok(!/nuance/i.test(emma.EMMA_SYSTEM_PROMPT + emma.EMMA_TOOL_INSTRUCTIONS + JSON.stringify(emma.EMMA_TOOLS)));
});

test('phone view: the real search page with our agents first, then the real listing page', async () => {
  assert.equal(emma.phoneSearchPath({ purpose: 'rent', category: 'home', area: 'Rubaga' }), '/to-rent?area=Rubaga&sort=agent_first');
  assert.match(emma.phoneSearchPath({ purpose: 'rent', category: 'home', road: 'Ggaba Road' }), /^\/to-rent\?locations=kampala%3A.*&sort=agent_first$/);
  assert.equal(emma.phoneSearchPath({ purpose: 'rent', category: 'short_stay', area: 'Kololo' }), '/short-term?q=Kololo');
  assert.equal(emma.listingPagePath({ id: uuid(3), url: `https://makaug.com/property/${uuid(3)}` }), `/property/${uuid(3)}`);
  assert.equal(emma.listingPagePath({ url: 'https://evil.example.com/x' }), '');
  assert.equal(emma.searchPlanFromCriteria({ purpose: 'rent', category: 'home', area: 'Kira' }).query.sort, 'agent_first');
  const s = await start({ rows: [1, 2, 3].map((n) => rentRow(n)), detail: (card) => rentRow(Number(card.id.slice(-1))) });
  try {
    const found = await (await post(s.base, '/api/emma/search', auth, { criteria: { purpose: 'rent', category: 'home', area: 'Kira' } })).json();
    assert.equal(found.phone_url, '/to-rent?area=Kira&sort=agent_first');
    const opened = await (await post(s.base, '/api/emma/listing', auth, { card_number: 2, card: { id: uuid(2), source: 'property' } })).json();
    assert.equal(opened.page_url, `/property/${uuid(2)}`);
    const html = await (await fetch(`${s.base}/emma-test?t=${TOKEN}`)).text();
    assert.match(html, /id="phone-frame"/);
    assert.match(html, /id="phone-pill"/);
    assert.match(html, /Chats with Emma are saved to help us improve the service/);
    assert.match(html, /function cardNumberFrom/);
    assert.match(html, /function openRequestIn/);
  } finally { await s.close(); }
  // The site honours the link order.
  const app = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  assert.match(app, /function publicLinkSort\(\)/);
  assert.match(app, /if \(publicLinkSort\(\)\) return publicLinkSort\(\);/);
});

test('page strings v4: greeting, phone view, privacy line and the busy fallback in all 9 languages', () => {
  for (const lang of ['lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
    assert.deepEqual(emmaEnglishOnly(lang), [], lang);
    const html = renderEmmaTestPage({ query: { t: 'x', lang }, headers: {} }, {});
    assert.ok(!html.includes("Hey, I'm Emma from makaug."), lang);
  }
  assert.match(renderEmmaTestPage({ query: { t: 'x', lang: 'sw' }, headers: {} }, {}), /Habari, mimi ni Emma kutoka makaug/);
});

test('conversation log: phones masked to the last 3 digits, emails removed, sizes capped, only listing ids kept', () => {
  assert.equal(convo.maskContact('call 0772 123 456 or +256-700-111222, mail a.b@x.co, 1500000 shillings'), 'call *******456 or *********222, mail [email], 1500000 shillings');
  const r = convo.cleanRecord({
    language: 'lg', transcript: [{ role: 'user', text: 'my number is 0772123456 and me@here.com' }, { role: 'hacker', text: 'x'.repeat(5000) }],
    tool_calls: [{ name: 'search_listings', args: { area: 'Kira', note: 'ring 0700111222' }, ok: true, ms: 12 }],
    cards_shown: [{ ids: [uuid(1), 'not-an-id'], origins: 'agent,found_online' }],
    card_opens: [{ n: 6, id: uuid(6), via: 'voice' }, { n: 2, id: 'bad', via: 'other' }],
    ended: true
  });
  assert.equal(r.transcript[0].text, 'my number is *******456 and [email]');
  assert.equal(r.transcript[1].role, 'emma');
  assert.equal(r.transcript[1].text.length, 1000);
  assert.equal(r.toolCalls[0].args.note, 'ring *******222');
  assert.deepEqual(r.cardsShown[0].ids, [uuid(1)]);
  assert.deepEqual(r.cardOpens.map((o) => [o.n, o.id, o.via]), [[6, uuid(6), 'voice'], [2, null, 'tool']]);
  assert.equal(convo.outcomeOf(r), 'opened_listing');
  assert.equal(convo.outcomeOf(r, { contactCaptured: true }), 'contact_left');
  assert.match(convo.newSessionKey(), convo.SESSION_KEY);
});

test('conversation log routes: session row, log saved with credits after, lead linked, admin export behind admin login', async () => {
  const sql = [];
  const db = { async query(text, params) { sql.push({ text, params }); return { rows: /^\s*UPDATE/.test(text) ? [{ id: 1 }] : (/^\s*SELECT/.test(text) ? [{ id: 1, session_key: 'emc_x', transcript: [] }] : []) }; } };
  let used = 4;
  const app = express();
  app.use(express.json());
  app.use(createEmmaRouter({
    db,
    env: { EMMA_TEST_ENABLED: 'true', EMMA_TEST_TOKEN: TOKEN, NUANCE_API_KEY: KEY },
    fetchImpl: async (url) => (url.endsWith('/usage')
      ? { ok: true, status: 200, json: async () => ({ limits: { concurrent_sessions: 1 }, active_sessions: 0, available_credits: 6, credits: { used } }) }
      : { ok: true, status: 201, json: async () => ({ token: 'st_fake' }) }),
    logger: quiet,
    loadListings: async () => [],
    sendEmail: async () => ({ sent: true }),
    helloLink: () => 'https://wa.me/10000000000',
    createLead: async () => ({ id: uuid(77) }),
    requireAdmin: (req, res, next) => (req.get('x-admin') === 'yes' ? next() : res.status(401).json({ ok: false }))
  }));
  const server = await new Promise((resolve) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const minted = await (await post(base, '/api/emma/session', auth, { lang: 'sw' })).json();
    assert.match(minted.log_key, /^emc_[0-9a-f]{24}$/);
    const insert = sql.find((q) => /INSERT INTO emma_conversations/.test(q.text));
    assert.deepEqual(insert.params, [minted.log_key, 'sw', 4, 'test', '/emma-test', null, null]);
    assert.equal((await post(base, '/api/emma/log', {}, { log_key: minted.log_key })).status, 404, 'needs the test token');
    assert.equal((await post(base, '/api/emma/log', auth, { log_key: 'emc_bad' })).status, 400);
    used = 7;
    const saved = await post(base, '/api/emma/log', auth, { log_key: minted.log_key, transcript: [{ role: 'user', text: 'call me on 0772 123 456' }], ended: true, duration_seconds: 175 });
    assert.equal(saved.status, 200);
    const update = sql.filter((q) => /UPDATE emma_conversations SET/.test(q.text)).pop();
    assert.equal(JSON.parse(update.params[3])[0].text, 'call me on *******456');
    assert.equal(update.params[11], 175);
    assert.equal(update.params[12], 7, 'credits used after the call');
    const sent = await post(base, '/api/emma/send', auth, { log_key: minted.log_key, phone: '+256 772 123 456', criteria: { purpose: 'rent', category: 'home', area: 'Kira' } });
    assert.equal(sent.status, 201);
    const link = sql.find((q) => /SET contact_captured = TRUE/.test(q.text));
    assert.deepEqual(link.params.slice(0, 3), [minted.log_key, uuid(77), 'whatsapp']);
    assert.ok(!JSON.stringify(link.params).includes('772'));
    assert.equal((await fetch(`${base}/api/admin/emma/conversations`)).status, 401);
    const list = await (await fetch(`${base}/api/admin/emma/conversations?days=7`, { headers: { 'x-admin': 'yes' } })).json();
    assert.equal(list.count, 1);
    const jsonl = await fetch(`${base}/api/admin/emma/conversations?format=jsonl`, { headers: { 'x-admin': 'yes' } });
    assert.match(jsonl.headers.get('content-disposition'), /emma-conversations-\d{4}-\d{2}-\d{2}\.jsonl/);
    assert.equal((await jsonl.text()).trim().split('\n').length, 1);
  } finally { await new Promise((r) => server.close(r)); }
});

test('migration 283: new table only, rollback script drops it, no personal data columns', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'migrations', '283_emma_conversations.sql'), 'utf8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS emma_conversations/);
  assert.ok(!/\b(UPDATE|DELETE|DROP|ALTER)\b/.test(sql.replace(/--.*$/gm, '')), 'only creates');
  assert.ok(!/\b(phone|email|ip_address|name)\b\s+(TEXT|VARCHAR)/i.test(sql));
  const rollback = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'rollback-283-emma-conversations.sql'), 'utf8');
  assert.match(rollback, /DROP TABLE IF EXISTS emma_conversations/);
});
