'use strict';

// The Emma page in a real browser with a stand-in for the video SDK: every
// call event is simulated, so no video session is ever started. Covers the
// greeting, spoken card numbers, the voice safety net, the phone view, the
// busy / out-of-credits fallback and the conversation log.
// Skips when Chrome is not installed.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const express = require('express');
const { createEmmaRouter } = require('../routes/emma');
const { SDK_PATH } = require('../services/emmaTestPage');

const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const HAVE_CHROME = fs.existsSync(CHROME);
const TOKEN = 'test-token-0123456789-abcdefghij';
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (n, o = {}) => ({
  id: uuid(n), title: `House ${n}`, area: 'Kira', district: 'Wakiso', listing_type: 'rent', property_type: 'house', bedrooms: 3,
  price: 1500000 + n, price_currency: 'UGX', price_period: 'mo', primary_image_url: '', listing_origin: n <= 3 ? 'agent' : 'found_online', ...o
});

const FAKE_SDK = `
export class ActiveSessionError extends Error {}
export class MediaAccessError extends Error {}
export class ApiError extends Error { constructor(m, status, code) { super(m); this.status = status; this.code = code; } }
export function createNuanceConversation(opts) {
  const h = { tool: [], iface: [], change: [] };
  const fake = { sent: [], results: [], token: null };
  const c = {
    avatar: {}, user: { videoTrack: { attach() {} }, async enableVideo() {}, async disableVideo() {}, async muteAudio() { fake.muted = true; }, async unmuteAudio() { fake.muted = false; } },
    onToolCall(f) { h.tool.push(f); return () => {}; },
    onInterfaceEvent(f) { h.iface.push(f); return () => {}; },
    onChange(f) { h.change.push(f); return () => {}; },
    async connect() { fake.token = await opts.token(); },
    async disconnect() { h.change.forEach((f) => f({ type: 'session-ended' })); },
    async sendInterfaceEvent(e) { fake.sent.push(e); },
    async sendToolResult(id, out) { fake.results.push({ id, out }); }
  };
  fake.emit = (e) => h.iface.forEach((f) => f(e));
  fake.change = (e) => h.change.forEach((f) => f(e));
  fake.tool = (call) => h.tool.forEach((f) => f(call));
  window.__fake = fake;
  return c;
}`;

async function start({ usage = { limits: { concurrent_sessions: 1 }, active_sessions: 0, available_credits: 10, credits: { used: 4 } } } = {}) {
  const sql = [];
  const db = {
    async query(text, params) {
      sql.push({ text, params });
      if (/^\s*UPDATE emma_conversations/.test(text)) return { rows: [{ id: 1 }] };
      return { rows: [] };
    }
  };
  const leads = [];
  const rows = [1, 2, 3, 4, 5, 6].map((n) => row(n));
  const app = express();
  app.use(express.json());
  app.get(SDK_PATH, (_req, res) => res.type('application/javascript').send(FAKE_SDK));
  app.use(createEmmaRouter({
    db,
    env: { EMMA_TEST_ENABLED: 'true', EMMA_TEST_TOKEN: TOKEN, NUANCE_API_KEY: 'nk_FAKE_KEY_FOR_TESTS_0123456789abcdef', PUBLIC_BASE_URL: 'https://makaug.com' },
    fetchImpl: async (url) => {
      if (url.endsWith('/usage')) return { ok: true, status: 200, json: async () => usage };
      return { ok: true, status: 201, json: async () => ({ token: 'st_fake' }) };
    },
    logger: { warn() {}, info() {}, error() {} },
    searchListings: async (q) => { const data = rows.filter((r) => r.listing_origin === q.listing_origin || (q.listing_origin === 'private' && false)); return { ok: true, data, pagination: { total: data.length } }; },
    loadRefs: async () => ({}),
    loadDetail: async (_db, card) => rows.find((r) => r.id === card.id) || null,
    helloLink: () => 'https://wa.me/10000000000?text=Hi%20makaug',
    sendEmail: async () => ({ sent: true }),
    createLead: async (_db, input) => { leads.push(input); return { id: uuid(999) }; },
    requireAdmin: (_req, res) => res.status(401).json({ ok: false })
  }));
  app.use((_req, res) => res.status(200).type('html').send('<!doctype html><title>site page</title><div style="height:3000px">real site page</div>'));
  const server = await new Promise((resolve) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s)); });
  return { base: `http://127.0.0.1:${server.address().port}`, sql, leads, close: () => new Promise((r) => server.close(r)) };
}

async function withPage(s, fn) {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${s.base}/emma-test?t=${TOKEN}`);
    await page.waitForFunction(() => window.__emmaTest && window.__fake);
    await fn(page);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

const sentTypes = (page) => page.evaluate(() => window.__fake.sent.map((e) => e.type + ':' + JSON.stringify(e.response || e.content || '').slice(0, 160)));

test('simulated call: Emma greets first (and again if silent), "six" opens card 6, the voice net opens "the last one", the phone follows, the log is saved masked', { skip: !HAVE_CHROME && 'Chrome not installed' }, async () => {
  const s = await start();
  try {
    await withPage(s, async (page) => {
      await page.click('#start');
      await page.waitForFunction(() => window.__fake.token === 'st_fake');
      // Started, face up: the greeting goes at once.
      await page.evaluate(() => { window.__fake.emit({ type: 'session.started' }); window.__fake.change({ type: 'avatar-presented' }); });
      await page.waitForTimeout(300);
      let sent = await sentTypes(page);
      assert.equal(sent.filter((t) => t.startsWith('response.create') && t.includes("Hey, I'm Emma from maka U G")).length, 1, sent.join('\n'));
      assert.equal(await page.isVisible('#greet-line'), true);
      // Still silent 5 seconds later: asked once more.
      await page.waitForTimeout(5300);
      sent = await sentTypes(page);
      assert.equal(sent.filter((t) => t.includes("Hey, I'm Emma from maka U G")).length, 2, sent.join('\n'));

      // Emma speaks; the visitor asks for a rental and says a phone number.
      await page.evaluate(() => {
        const f = window.__fake;
        f.emit({ type: 'session.output_transcript.delta', delta: "Hey, I'm Emma from maka U G." });
        f.emit({ type: 'session.output_audio.done', reason: 'completed' });
        f.emit({ type: 'session.input_transcript.done', transcript: 'I want to rent in Kira, my number is 0772 123 456' });
        f.tool({ callId: 'c1', name: 'search_listings', arguments: { purpose: 'rent', category: 'home', area: 'Kira' }, argumentsJson: '{}' });
      });
      await page.waitForFunction(() => document.querySelectorAll('#cards .lc').length === 6);
      assert.match(await page.getAttribute('#phone-frame', 'src'), /^\/to-rent\?area=Kira&sort=agent_first$/);

      // "open six": the tool call arrives with the number as a word, arguments unparsed.
      await page.evaluate(() => window.__fake.tool({ callId: 'c2', name: 'open_listing', arguments: null, argumentsJson: '{"card_number":"six"}' }));
      await page.waitForFunction(() => document.querySelector('#detail.open h3'));
      assert.match(await page.textContent('#detail-title'), /6/);
      assert.equal(await page.getAttribute('#phone-frame', 'src'), `/property/${uuid(6)}`);
      const r2 = await page.evaluate(() => window.__fake.results.find((r) => r.id === 'c2').out);
      assert.ok(!r2.error && /Card six/i.test(r2.say[0]), JSON.stringify(r2));

      // "the last one" and Emma does not call the tool: the page opens it itself and gives her the lines.
      await page.evaluate(() => { document.querySelector('#detail .dclose').click(); window.__fake.emit({ type: 'session.input_transcript.done', transcript: 'Can you show me the last one?' }); });
      await page.waitForFunction(() => document.querySelector('#detail.open h3'), null, { timeout: 6000 });
      sent = await sentTypes(page);
      assert.ok(sent.some((t) => t.includes('Card 6 is now open')), sent.join('\n'));

      // "show me two bedroom houses" is not a card request.
      await page.evaluate(() => window.__fake.emit({ type: 'session.input_transcript.done', transcript: 'show me two bedroom houses' }));
      await page.waitForTimeout(3000);
      sent = await sentTypes(page);
      assert.ok(!sent.some((t) => t.includes('Card 2 is now open')));

      // The call ends: the log goes with ended = true.
      await page.evaluate(() => window.__fake.change({ type: 'session-ended' }));
      await page.waitForTimeout(800);
    });
    const insert = s.sql.find((q) => /INSERT INTO emma_conversations/.test(q.text));
    assert.ok(insert, 'row created at session start');
    assert.match(insert.params[0], /^emc_[0-9a-f]{24}$/);
    assert.equal(insert.params[2], 4, 'credits used before the call');
    const updates = s.sql.filter((q) => /UPDATE emma_conversations SET/.test(q.text));
    const last = updates[updates.length - 1];
    assert.ok(last, 'log saved');
    const transcript = JSON.parse(last.params[3]);
    const tools = JSON.parse(last.params[4]);
    const opens = JSON.parse(last.params[6]);
    assert.ok(transcript.some((t) => t.role === 'emma' && /Emma from maka U G/.test(t.text)));
    const said = transcript.find((t) => t.role === 'user' && /Kira/.test(t.text)).text;
    assert.ok(!said.includes('0772') && said.includes('456'), said);
    assert.deepEqual(tools.map((t) => t.name), ['search_listings', 'open_listing']);
    assert.equal(tools[0].args.area, 'Kira');
    assert.equal(tools[1].card, 6);
    assert.deepEqual(opens.map((o) => [o.n, o.via]), [[6, 'tool'], [6, 'voice']]);
    assert.equal(last.params[9], true, 'ended');
    assert.equal(last.params[13], 'opened_listing');
    assert.equal(last.params[8], true, 'greeted');
  } finally { await s.close(); }
});

test('simulated busy and out of credits: friendly message, search without a call, site search and WhatsApp; nothing starts', { skip: !HAVE_CHROME && 'Chrome not installed' }, async () => {
  const busy = await start({ usage: { limits: { concurrent_sessions: 1 }, active_sessions: 1, available_credits: 5 } });
  try {
    await withPage(busy, async (page) => {
      await page.click('#start');
      await page.waitForSelector('#fallback:not([hidden])');
      assert.match(await page.textContent('#fb-title'), /with another visitor/);
      assert.equal(await page.isDisabled('#fb-retry'), true);
      assert.match(await page.textContent('#fb-retry'), /Try again \(\d+\)/);
      assert.equal(await page.getAttribute('#fb-wa', 'href'), 'https://wa.me/10000000000?text=Hi%20makaug');
      assert.equal(await page.isVisible('#quick'), true);
      assert.equal(await page.evaluate(() => window.__fake.token), null);
      await page.fill('#q-area', 'Kira');
      await page.click('#quick-go');
      await page.waitForFunction(() => document.querySelectorAll('#cards .lc').length === 6);
      assert.match(await page.getAttribute('#phone-frame', 'src'), /sort=agent_first/);
    });
  } finally { await busy.close(); }
  const spent = await start({ usage: { limits: { concurrent_sessions: 1 }, active_sessions: 0, available_credits: 0 } });
  try {
    await withPage(spent, async (page) => {
      await page.click('#start');
      await page.waitForSelector('#fallback:not([hidden])');
      assert.match(await page.textContent('#fb-title'), /finished her calls for today/);
      assert.equal(await page.isHidden('#fb-retry'), true);
      assert.match(await page.textContent('#status'), /finished for today/);
    });
  } finally { await spent.close(); }
});

// One frame: the call is a single screen. Emma (small in the corner on a phone), the visitor's own camera, what Emma shows and the controls are all inside the viewport at once, and the page itself never scrolls.
const inside = (b, w, h) => b.width > 0 && b.height > 0 && b.left >= -1 && b.top >= -1 && b.right <= w + 1 && b.bottom <= h + 1;
async function oneFrameCheck(s, { width, height, mobile, lang = 'en', minCards }) {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${s.base}/emma-test?t=${TOKEN}&lang=${lang}`);
    await page.waitForFunction(() => window.__emmaTest && window.__fake);
    const fits = () => page.evaluate(() => ({ doc: document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth + 1, body: document.body.scrollHeight <= innerHeight + 1 }));
    assert.deepEqual(await fits(), { doc: true, body: true }, 'the idle screen fits without scrolling');
    assert.equal(await page.isVisible('#start'), true);
    await page.click('#start');
    await page.waitForFunction(() => window.__fake.token === 'st_fake');
    await page.evaluate(() => { window.__fake.emit({ type: 'session.started' }); window.__fake.change({ type: 'avatar-presented' }); });
    await page.click('#camera');
    await page.waitForSelector('#self-tile.on');
    await page.evaluate(() => {
      const f = window.__fake;
      f.emit({ type: 'session.output_transcript.delta', delta: 'I found six homes in Kira.' });
      f.tool({ callId: 'c1', name: 'search_listings', arguments: { purpose: 'rent', category: 'home', area: 'Kira' }, argumentsJson: '{}' });
    });
    await page.waitForFunction(() => document.querySelectorAll('#cards .lc').length === 6);
    await page.waitForTimeout(700);
    const box = (sel) => page.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; }, sel);
    for (const sel of ['#emma-tile', '#self-tile', '#controls', '#clock', '#end', '#mic', '#camera', '#typeform']) assert.ok(inside(await box(sel), width, height), `${sel} is inside the screen`);
    assert.deepEqual(await fits(), { doc: true, body: true }, 'the call screen does not scroll');
    const visibleCards = await page.evaluate(() => { const st = document.getElementById('stream').getBoundingClientRect(); return [...document.querySelectorAll('#cards .lc')].filter((c) => { const r = c.getBoundingClientRect(); return r.top >= st.top - 1 && r.bottom <= st.bottom + 1 && r.left >= 0 && r.right <= innerWidth + 1; }).length; });
    assert.ok(visibleCards >= minCards, `${visibleCards} cards in view`);
    const e = await box('#emma-tile'), me = await box('#self-tile'), st = await box('#stream');
    if (mobile) assert.ok(e.width <= 140 && me.width <= e.width, 'Emma is a corner tile on a phone');
    assert.ok(e.bottom <= st.top + 1 || e.right <= st.left + 1, 'Emma is not on top of the stream');
    assert.ok(Math.abs((me.left + me.right) / 2 - (e.left + e.right) / 2) < 200 && me.top < e.bottom && me.bottom > e.top, 'the visitor tile sits with Emma in the same frame');
    // The mute button works and the opened listing arrives in the stream, in view.
    await page.click('#mic');
    assert.equal(await page.evaluate(() => window.__fake.muted), true);
    assert.equal(await page.getAttribute('#mic', 'aria-pressed'), 'true');
    await page.evaluate(() => window.__fake.tool({ callId: 'c2', name: 'open_listing', arguments: { card_number: 2 }, argumentsJson: '{"card_number":2}' }));
    await page.waitForFunction(() => document.querySelector('#detail.open h3'));
    await page.waitForTimeout(800);
    const d = await page.evaluate(() => { const r = document.getElementById('detail').getBoundingClientRect(), s = document.getElementById('stream').getBoundingClientRect(); return r.top < s.bottom - 40 && r.bottom > s.top + 40; });
    assert.equal(d, true, 'the opened listing is in view in the stream');
    assert.deepEqual(await fits(), { doc: true, body: true }, 'still no page scroll with a listing open');
    if (width < 1200) {
      await page.click('.dsee');
      await page.waitForTimeout(500);
      const sheet = await box('#phonewrap');
      assert.ok(inside(sheet, width, height) && sheet.top >= e.bottom - 1 || width >= 900, 'the site view opens inside the frame, below Emma');
      assert.ok(inside(await box('#emma-tile'), width, height), 'Emma stays on screen with the site view open');
      await page.click('#phone-close');
    }
    assert.equal(await page.evaluate(() => document.documentElement.dir), lang === 'ar' ? 'rtl' : 'ltr');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

test('one frame on a phone: Emma small in the corner, the visitor camera beside her, 3+ cards, the opened listing and the controls all on one screen with no page scroll', { skip: !HAVE_CHROME && 'Chrome not installed' }, async () => {
  const s = await start();
  try { await oneFrameCheck(s, { width: 390, height: 844, mobile: true, minCards: 3 }); } finally { await s.close(); }
});

test('one frame on a small phone and in Arabic (right to left)', { skip: !HAVE_CHROME && 'Chrome not installed' }, async () => {
  const s = await start();
  try {
    await oneFrameCheck(s, { width: 360, height: 640, mobile: true, minCards: 2 });
    await oneFrameCheck(s, { width: 390, height: 844, mobile: true, lang: 'ar', minCards: 3 });
  } finally { await s.close(); }
});

test('one frame on a desktop and a tablet: Emma large with the visitor tile on her, the stream beside her, controls along the bottom', { skip: !HAVE_CHROME && 'Chrome not installed' }, async () => {
  const s = await start();
  try {
    await oneFrameCheck(s, { width: 1280, height: 800, mobile: false, minCards: 3 });
    await oneFrameCheck(s, { width: 1024, height: 768, mobile: false, minCards: 2 });
  } finally { await s.close(); }
});
