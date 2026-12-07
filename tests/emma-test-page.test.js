'use strict';
// Emma hidden test page (7 Dec 2026): the guards on the page and its routes. No database, no network.
// Run: node --test tests/emma-test-page.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { createEmmaRouter } = require('../routes/emma');
const {
  EMMA_SYSTEM_PROMPT,
  asciiOnly,
  buildListingNotes
} = require('../services/emmaConsultantService');

const KEY = 'nk_FAKE_KEY_FOR_TESTS_0123456789abcdef';
const TOKEN = 'test-token-0123456789-abcdefghij';
const quiet = { warn() {}, info() {}, error() {} };

function listing(overrides = {}) {
  return {
    id: 'a1b2', title: 'Nice flat', area: 'Ntinda', district: 'Kampala', listing_type: 'rent',
    property_type: 'apartment', bedrooms: 2, price: 1200000, price_currency: 'UGX', price_period: 'month',
    inquiry_reference: 'MK-1001', extra_fields: {}, ...overrides
  };
}

async function start({ env = {}, usage, mint, listings = [listing()], lead } = {}) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.endsWith('/usage')) {
      const body = usage || { limits: { concurrent_sessions: 1 }, active_sessions: 0, available_credits: 10 };
      return { ok: true, status: 200, json: async () => body };
    }
    const m = mint || { status: 201, body: { token: 'st_fake', expires_at: '2026-12-07T16:00:00Z' } };
    return { ok: m.status < 300, status: m.status, json: async () => m.body };
  };
  const created = [];
  const app = express();
  app.use(express.json());
  app.use(createEmmaRouter({
    db: {},
    env: { EMMA_TEST_ENABLED: 'true', EMMA_TEST_TOKEN: TOKEN, NUANCE_API_KEY: KEY, ...env },
    fetchImpl,
    logger: quiet,
    loadListings: async () => listings,
    createLead: async (_db, input) => { created.push(input); return lead === undefined ? { id: 1 } : lead; }
  }));
  const server = await new Promise((resolve) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, calls, created, close: () => new Promise((r) => server.close(r)) };
}

const post = (base, path, headers = {}, body) => fetch(`${base}${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body || {})
});

test('flag off: page and routes are 404 even with the right token', async () => {
  const s = await start({ env: { EMMA_TEST_ENABLED: 'false' } });
  try {
    assert.equal((await fetch(`${s.base}/emma-test?t=${TOKEN}`)).status, 404);
    assert.equal((await post(s.base, '/api/emma/session', { 'x-emma-test-token': TOKEN })).status, 404);
    assert.equal((await post(s.base, '/api/emma/lead', { 'x-emma-test-token': TOKEN }, { name: 'A', email: 'a@b.co' })).status, 404);
    assert.equal(s.calls.length, 0, 'Nuance is never called');
  } finally { await s.close(); }
});

test('flag unset, a too-short configured token, or no key: 404', async () => {
  for (const env of [{ EMMA_TEST_ENABLED: undefined }, { EMMA_TEST_TOKEN: 'short' }, { NUANCE_API_KEY: '' }]) {
    const s = await start({ env });
    try {
      const token = env.EMMA_TEST_TOKEN || TOKEN;
      assert.equal((await fetch(`${s.base}/emma-test?t=${token}`)).status, 404);
      assert.equal((await post(s.base, '/api/emma/session', { 'x-emma-test-token': token })).status, 404);
    } finally { await s.close(); }
  }
});

test('missing or wrong token: 404 on page, session and lead', async () => {
  const s = await start();
  try {
    assert.equal((await fetch(`${s.base}/emma-test`)).status, 404);
    assert.equal((await fetch(`${s.base}/emma-test?t=wrong`)).status, 404);
    assert.equal((await post(s.base, '/api/emma/session')).status, 404);
    assert.equal((await post(s.base, '/api/emma/session', { 'x-emma-test-token': 'wrong' })).status, 404);
    assert.equal((await post(s.base, '/api/emma/lead', {}, { name: 'A', email: 'a@b.co' })).status, 404);
    assert.equal(s.calls.length, 0);
    assert.equal(s.created.length, 0);
  } finally { await s.close(); }
});

test('page: right token loads a noindex page, never carries the key', async () => {
  const s = await start();
  try {
    const res = await fetch(`${s.base}/emma-test?t=${TOKEN}`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('x-robots-tag'), /noindex/);
    assert.match(res.headers.get('cache-control'), /no-store/);
    const html = await res.text();
    assert.match(html, /name="robots" content="noindex,nofollow"/);
    assert.match(html, /Emma is an AI assistant/);
    assert.ok(!html.includes(KEY) && !html.includes('nk_'), 'no API key in the page');
    const lg = await (await fetch(`${s.base}/emma-test?t=${TOKEN}&lang=lg`)).text();
    assert.match(lg, /<html lang="lg"/);
  } finally { await s.close(); }
});

test('session: mints a token for mira with the fixed prompt; the key never reaches the browser', async () => {
  const s = await start();
  try {
    const res = await post(s.base, '/api/emma/session', { 'x-emma-test-token': TOKEN });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(!text.includes(KEY) && !text.includes('nk_'), 'key not in the response');
    const body = JSON.parse(text);
    assert.equal(body.token, 'st_fake');
    assert.equal(body.max_session_seconds, 180);
    assert.ok(body.notes.length >= 1 && body.notes[0].includes('MK-1001'));
    const mint = s.calls.find((c) => c.url.endsWith('/session-tokens'));
    assert.equal(mint.options.headers.Authorization, `Bearer ${KEY}`);
    const sent = JSON.parse(mint.options.body);
    assert.equal(sent.personality.persona_id, 'mira');
    assert.equal(sent.personality.system_prompt, EMMA_SYSTEM_PROMPT);
    assert.match(sent.end_user_id, /^emma-[0-9a-f]{32}$/);
    assert.equal(sent.interface_setup.video.input.camera, false);
    assert.ok(!sent.personality.system_prompt.includes('MK-1001'), 'listings are not baked into the prompt');
  } finally { await s.close(); }
});

test('session: limit is 5 per IP per hour, then 429', async () => {
  const s = await start();
  try {
    for (let i = 0; i < 5; i += 1) assert.equal((await post(s.base, '/api/emma/session', { 'x-emma-test-token': TOKEN })).status, 200);
    const sixth = await post(s.base, '/api/emma/session', { 'x-emma-test-token': TOKEN });
    assert.equal(sixth.status, 429);
    assert.ok(Number(sixth.headers.get('retry-after')) >= 60);
  } finally { await s.close(); }
});

test('session: Emma busy (one call at a time) and no credits left give clear messages and mint nothing', async () => {
  const busy = await start({ usage: { limits: { concurrent_sessions: 1 }, active_sessions: 1, available_credits: 10 } });
  try {
    const res = await post(busy.base, '/api/emma/session', { 'x-emma-test-token': TOKEN });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, 'Emma is busy, try again in a minute.');
    assert.equal(busy.calls.filter((c) => c.url.endsWith('/session-tokens')).length, 0);
  } finally { await busy.close(); }
  const spent = await start({ usage: { limits: { concurrent_sessions: 1 }, active_sessions: 0, available_credits: 0 } });
  try {
    const res = await post(spent.base, '/api/emma/session', { 'x-emma-test-token': TOKEN });
    assert.equal(res.status, 429);
    assert.equal((await res.json()).code, 'credits_spent');
  } finally { await spent.close(); }
});

test('session: a Nuance refusal becomes a friendly message with no upstream detail', async () => {
  const s = await start({ mint: { status: 400, body: { detail: 'secret upstream detail nk_ABC', code: 'app_review_refused' } } });
  try {
    const res = await post(s.base, '/api/emma/session', { 'x-emma-test-token': TOKEN });
    assert.equal(res.status, 502);
    const text = await res.text();
    assert.ok(!text.includes('secret upstream detail') && !text.includes('nk_'));
  } finally { await s.close(); }
});

test('lead: needs a name and an email or phone, then saves with source emma_ai', async () => {
  const s = await start();
  try {
    const h = { 'x-emma-test-token': TOKEN };
    assert.equal((await post(s.base, '/api/emma/lead', h, { email: 'a@b.co' })).status, 400);
    assert.equal((await post(s.base, '/api/emma/lead', h, { name: 'Ann' })).status, 400);
    assert.equal((await post(s.base, '/api/emma/lead', h, { name: 'Ann', email: 'not-an-email', phone: '12' })).status, 400);
    const ok = await post(s.base, '/api/emma/lead', h, { name: 'Ann Test', email: 'ann@example.com' });
    assert.equal(ok.status, 201);
    assert.equal(s.created.length, 1);
    assert.equal(s.created[0].source, 'emma_ai');
    assert.equal(s.created[0].contact.email, 'ann@example.com');
  } finally { await s.close(); }
});

test('prompt and notes: plain English letters only, no listing data in the prompt, 20 listings at most', () => {
  assert.ok(/^[\x20-\x7e\n]+$/.test(EMMA_SYSTEM_PROMPT), 'prompt is ASCII');
  assert.ok(!/nuance/i.test(EMMA_SYSTEM_PROMPT), 'prompt does not name the provider');
  assert.match(EMMA_SYSTEM_PROMPT, /word Hi to the makaug WhatsApp/);
  assert.equal(asciiOnly('Nakawa \u2013 Kyambogo caf\u00e9 \u201cview\u201d'), 'Nakawa - Kyambogo cafe "view"');
  const many = Array.from({ length: 40 }, (_, i) => listing({ id: `id${i}`, title: `Flat \u2013 ${i}`, inquiry_reference: `MK-${i}` }));
  const notes = buildListingNotes(many, { base: 'https://makaug.com/' });
  const joined = notes.join('\n');
  assert.equal((joined.match(/Reference MK-/g) || []).length, 20);
  assert.ok(notes.every((n) => n.length <= 2000 && /^[\x20-\x7e\n]+$/.test(n)));
  assert.match(joined, /https:\/\/makaug\.com\/property\/id0/);
  assert.match(buildListingNotes([])[0], /no live properties/);
});

test('notes: a lister title (which can carry a phone number) never reaches Emma, and land has no bedrooms', () => {
  const [note] = buildListingNotes([
    listing({ title: 'Just listed, call the lister on ZZTITLEZZ now', property_type: null, bedrooms: null }),
    listing({ id: 'land1', listing_type: 'land', property_type: 'Land', bedrooms: 7, price_period: 'acre', inquiry_reference: 'MK-LAND' })
  ]);
  assert.ok(!note.includes('ZZTITLEZZ') && !/call/i.test(note));
  assert.match(note, /MK-LAND: land, Land in Ntinda, Kampala, UGX 1,200,000 per acre/);
  assert.ok(!/7 bedroom/.test(note));
});

test('notes: an implausible or missing price is "price on application", never a made-up number', () => {
  const [note] = buildListingNotes([listing({ price: 5, price_period: 'month' }), listing({ id: 'b', price: null })]);
  assert.equal((note.match(/price on application/g) || []).length, 2);
});

test('wiring: robots.txt disallows the page, the router is mounted, and the sitemap does not list it', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /'Disallow: \/emma-test'/);
  assert.match(server, /createEmmaRouter\(\{ db \}\)/);
  const seo = fs.readFileSync(path.join(__dirname, '..', 'services', 'publicSeoService.js'), 'utf8');
  assert.ok(!seo.includes('emma-test'));
});
