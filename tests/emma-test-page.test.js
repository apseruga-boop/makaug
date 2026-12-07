'use strict';
// Emma hidden test page v2 (7 Dec 2026): guards, live search tool, "Send me these", speech helpers.
// No database, no network. Run: node --test tests/emma-test-page.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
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

async function start({ env = {}, rows = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => row(n)), sent = { sent: true } } = {}) {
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
    searchListings: async (query) => { queries.push(query); return { ok: true, data: rows, pagination: { total: rows.length } }; },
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
      for (const p of ['/api/emma/session', '/api/emma/search', '/api/emma/send']) assert.equal((await post(s.base, p, h, {})).status, 404, p);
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
    assert.match(html, /aria-pressed="false">Turn on my camera/);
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
    assert.equal(mint.interface_setup.delegation.responses.tools[0].name, 'search_listings');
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
    assert.match(body.tool_result.results[0].say, /^Card 1: 4 bedroom house in Chahn-jah, Kahm-pah-lah, for sale, 800 million shillings/);
    assert.ok(emma.asciiOnly(spoken));
  } finally { await s.close(); }
});

test('search: land drops the bedroom filter and reversed budgets are swapped', () => {
  const { query } = emma.searchQueryFromCriteria({ purpose: 'land', area: 'Kira', bedrooms: 3, budget_min: 500, budget_max: 100 });
  assert.equal(query.listing_type, 'land');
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
  assert.match(emma.EMMA_SYSTEM_PROMPT, /Ugandan shillings/);
  for (const place of ['Kampala', 'Ntinda', 'Kira', 'Najjera', 'Muyenga', 'Kololo', 'Bukoto', 'Mukono', 'Wakiso', 'Entebbe', 'Munyonyo', 'Naalya', 'Kyanja', 'Bweyogerere', 'Kisaasi', 'Lubowa', 'Makindye', 'Nansana']) {
    assert.ok(emma.PRONUNCIATION[place], place);
  }
});

test('spoken prices read naturally', () => {
  assert.equal(emma.spokenPrice({ price: 800000000, price_currency: 'UGX' }), '800 million shillings');
  assert.match(emma.spokenPrice({ price: 1200000, price_currency: 'UGX', price_period: 'month' }), /^1\.2 million shillings/);
});

test('page strings: Kiswahili and Arabic are partly translated, the rest is listed as English-only', () => {
  assert.ok(emmaEnglishOnly('sw').length < emmaEnglishOnly('lg').length);
  assert.deepEqual(emmaEnglishOnly('en'), []);
  const html = renderEmmaTestPage({ query: { t: 'x', lang: 'sw' }, headers: {} }, {});
  assert.match(html, /Nitumie hizi/);
});
