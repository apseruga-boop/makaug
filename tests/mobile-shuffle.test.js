'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const shuffle = require('../assets/mobile-shuffle.js');
const { publicListingPayload, publicAgentPayload } = require('../utils/publicListingPayload');

const REQUIRED_LANGS = ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar'];

test('mobile-shuffle: translates all 9 site languages with zero missing keys and Arabic RTL', () => {
  const enKeys = Object.keys(shuffle.SHUFFLE_I18N.en);
  assert.ok(enKeys.length >= 25, 'expected at least 25 i18n keys');

  for (const lang of REQUIRED_LANGS) {
    assert.ok(shuffle.SHUFFLE_I18N[lang], `missing language pack: ${lang}`);
    for (const key of enKeys) {
      const val = shuffle.SHUFFLE_I18N[lang][key];
      assert.equal(typeof val, 'string', `missing key ${key} in ${lang}`);
      assert.ok(val.trim().length > 0, `empty key ${key} in ${lang}`);
    }
  }

  assert.equal(shuffle.isRtlLang('ar'), true);
  assert.equal(shuffle.isRtlLang('en'), false);
  assert.equal(shuffle.isRtlLang('lg'), false);
  assert.equal(shuffle.t('cardOf', { current: 2, total: 10 }, 'en'), '2 of 10');
  assert.equal(shuffle.t('cardOf', { current: 2, total: 10 }, 'ar'), '2 من 10');
  assert.equal(shuffle.t('backToShuffleProgress', { current: 3, total: 8 }, 'sw'), 'Rudi kwenye Shuffle (3/8)');

  // Verify all 8 site-*.json packs include Shuffle phrases
  for (const lang of ['lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
    const file = path.join(__dirname, '..', 'assets', 'i18n', `site-${lang}.json`);
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(json.phrases && json.phrases['Back to Shuffle'], `site-${lang}.json missing Back to Shuffle phrase`);
    assert.ok(json.phrases['Found Online'], `site-${lang}.json missing Found Online phrase`);
    assert.ok(json.phrases['MakaUG Registered Agent'], `site-${lang}.json missing MakaUG Registered Agent phrase`);
  }
});

test('mobile-shuffle: viewport detection & swipe threshold logic', () => {
  assert.equal(shuffle.isMobileViewport(390), true);
  assert.equal(shuffle.isMobileViewport(768), true);
  assert.equal(shuffle.isMobileViewport(769), false);
  assert.equal(shuffle.isMobileViewport(1280), false);

  assert.equal(shuffle.computeSwipeOutcome(-95, 12), 'left');
  assert.equal(shuffle.computeSwipeOutcome(95, -14), 'right');
  assert.equal(shuffle.computeSwipeOutcome(45, 5), 'cancel');
  assert.equal(shuffle.computeSwipeOutcome(-45, 5), 'cancel');
  // Vertical scroll gesture must not trigger horizontal swipe
  assert.equal(shuffle.computeSwipeOutcome(85, 110), 'cancel');
  assert.equal(shuffle.computeSwipeOutcome(-85, 110), 'cancel');
});

test('mobile-shuffle: deduplicates card views per session independently for properties and agents', () => {
  shuffle.resetSeenMemoryForTests();
  const id1 = '11111111-1111-4111-8111-111111111111';
  const id2 = '22222222-2222-4222-8222-222222222222';

  assert.equal(shuffle.markCardSeen('property', id1), true);
  assert.equal(shuffle.markCardSeen('property', id1), false);
  assert.equal(shuffle.markCardSeen('property', id2), true);
  // Agent namespace is independent
  assert.equal(shuffle.markCardSeen('agent', id1), true);
  assert.equal(shuffle.markCardSeen('agent', id1), false);
});

test('mobile-shuffle: end-of-deck recommended areas exclude active filter and rank by count', () => {
  const sampleListings = [
    { id: 'a', type: 'sale', area: 'Rubaga', district: 'Kampala' },
    { id: 'b', type: 'sale', area: 'Kololo', district: 'Kampala' },
    { id: 'c', type: 'sale', area: 'Kololo', district: 'Kampala' },
    { id: 'd', type: 'sale', area: 'Ntinda', district: 'Kampala' },
    { id: 'e', type: 'sale', area: 'Muyenga', district: 'Kampala' },
    { id: 'f', type: 'rent', area: 'Bugolobi', district: 'Kampala' }
  ];

  const recs = shuffle.computeRecommendedAreas(sampleListings, {
    category: 'sale',
    excludeArea: 'Rubaga',
    limit: 5
  });
  assert.ok(recs.length >= 3);
  assert.equal(recs.some((r) => r.name.toLowerCase() === 'rubaga'), false);
  assert.equal(recs[0].name, 'Kololo');
  assert.equal(recs[0].count, 2);

})

test('publicListingPayload & publicAgentPayload expose views_count, profile_views_count and engagement_count', () => {
  const propOut = publicListingPayload({
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Sample 3 Bed House',
    price: 350000000,
    views_count: 42,
    engagement_count: 17,
    moderation_notes: 'INTERNAL_SECRET_DO_NOT_LEAK'
  });
  assert.equal(propOut.views_count, 42);
  assert.equal(propOut.engagement_count, 17);
  assert.equal(propOut.moderation_notes, undefined);

  const agentOut = publicAgentPayload({
    id: '22222222-2222-4222-8222-222222222222',
    full_name: 'Test Property Advisor',
    profile_views_count: 19,
    engagement_count: 9,
    verification_reason: '[DIRECT_AGENT_AUTHORISED]',
    identity_document_url: 'https://private.example/doc.jpg'
  });
  assert.equal(agentOut.profile_views_count, 19);
  assert.equal(agentOut.engagement_count, 9);
  assert.equal(agentOut.identity_document_url, undefined);
});

test('backend routes: POST /api/properties/:id/view & /engagement and /api/agents/:id/view & /engagement validate IDs and increment counters', async () => {
  const db = require('../config/database');
  const origQuery = db.query;
  const calls = [];
  db.query = async (sql, params) => {
    calls.push({ sql: String(sql), params });
    if (String(sql).includes('UPDATE properties')) {
      return { rows: [{ id: params[0], views_count: 11, engagement_count: 4 }] };
    }
    if (String(sql).includes('UPDATE agents')) {
      return { rows: [{ id: params[0], profile_views_count: 7, engagement_count: 3 }] };
    }
    return { rows: [{ id: 1 }] };
  };

  try {
    const express = require('express');
    const propRouter = require('../routes/properties');
    const agentRouter = require('../routes/agents');
    const app = express();
    app.use(express.json());
    app.use('/api/properties', propRouter);
    app.use('/api/agents', agentRouter);

    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const base = `http://127.0.0.1:${server.address().port}`;

    try {
      // Invalid UUID -> 400
      const badProp = await fetch(`${base}/api/properties/not-a-uuid/view`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      assert.equal(badProp.status, 400);

      // Valid property view -> 200 + increments views_count + records analytics_events
      const propId = '11111111-1111-4111-8111-111111111111';
      const propViewRes = await fetch(`${base}/api/properties/${propId}/view`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'mobile_shuffle_sale', surface: 'mobile_shuffle' })
      });
      assert.equal(propViewRes.status, 200);
      const propViewJson = await propViewRes.json();
      assert.equal(propViewJson.ok, true);
      assert.equal(propViewJson.data.views_count, 11);

      // Valid property engagement -> 200
      const propEngRes = await fetch(`${base}/api/properties/${propId}/engagement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'swipe_right', direction: 'right', source: 'mobile_shuffle_sale' })
      });
      assert.equal(propEngRes.status, 200);
      const propEngJson = await propEngRes.json();
      assert.equal(propEngJson.ok, true);
      assert.equal(propEngJson.data.engagement_count, 4);

      // Valid agent view -> 200
      const agentId = '22222222-2222-4222-8222-222222222222';
      const agentViewRes = await fetch(`${base}/api/agents/${agentId}/view`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'mobile_shuffle_agent_card' })
      });
      assert.equal(agentViewRes.status, 200);
      const agentViewJson = await agentViewRes.json();
      assert.equal(agentViewJson.ok, true);
      assert.equal(agentViewJson.data.profile_views_count, 7);

      // Valid agent engagement -> 200
      const agentEngRes = await fetch(`${base}/api/agents/${agentId}/engagement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'swipe_left', direction: 'left' })
      });
      assert.equal(agentEngRes.status, 200);
      const agentEngJson = await agentEngRes.json();
      assert.equal(agentEngJson.ok, true);
      assert.equal(agentEngJson.data.engagement_count, 3);

      assert.ok(calls.some((c) => c.sql.includes('INSERT INTO analytics_events') && c.params[0] === 'property_view'));
      assert.ok(calls.some((c) => c.sql.includes('INSERT INTO analytics_events') && c.params[0] === 'property_open'));
      assert.ok(calls.some((c) => c.sql.includes('INSERT INTO analytics_events') && c.params[0] === 'broker_profile_view'));
      assert.ok(calls.some((c) => c.sql.includes('INSERT INTO analytics_events') && c.params[0] === 'broker_engagement'));
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    db.query = origQuery;
  }
});

test('migration 315 exists and adds persistent view & engagement columns', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'migrations', '315_mobile_shuffle_views_and_engagement.sql'), 'utf8');
  assert.match(sql, /ALTER TABLE properties[\s\S]*views_count/i);
  assert.match(sql, /ALTER TABLE properties[\s\S]*engagement_count/i);
  assert.match(sql, /ALTER TABLE agents[\s\S]*profile_views_count/i);
  assert.match(sql, /ALTER TABLE agents[\s\S]*engagement_count/i);
});

test('mobile-shuffle: live category fragments navigate to the property page when #page-detail is absent', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'assets', 'mobile-shuffle.js'), 'utf8');
  assert.match(src, /function canShowInlinePropertyDetail\(/);
  assert.match(src, /if \(!canShowInlinePropertyDetail\(\)\) \{\s*goToHref\(href\);/);
  assert.match(src, /\/property\//);
  assert.match(src, /function canShowInlineAgentProfile\(/);
  assert.match(src, /session\.returnUrl/);
  const css = fs.readFileSync(path.join(__dirname, '..', 'assets', 'mobile-shuffle.css'), 'utf8');
  assert.match(css, /body\.mk-shuffle-active \.mk-map-toggle/);
});

test('mobile-shuffle v2: extracts direct MP4, YouTube, TikTok, and X videos cleanly', () => {
  const direct = shuffle.extractPropertyVideo({ video_url: 'https://media.makaug.com/whatsapp-employee-intake/video/sample-1.mp4' });
  assert.equal(direct.kind, 'direct');
  assert.match(direct.url, /sample-1\.mp4$/);

  const yt = shuffle.extractPropertyVideo({ youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
  assert.equal(yt.kind, 'youtube');
  assert.equal(yt.id, 'dQw4w9WgXcQ');

  const tt = shuffle.extractPropertyVideo({ extra_fields: { source_url: 'https://www.tiktok.com/@demo/video/7721824089626840372' } });
  assert.equal(tt.kind, 'tiktok');
  assert.equal(tt.id, '7721824089626840372');

  const x = shuffle.extractPropertyVideo({ extra_fields: { source_url: 'https://x.com/demo/status/2073018685996884274' } });
  assert.equal(x.kind, 'x');
  assert.equal(x.id, '2073018685996884274');

  assert.equal(shuffle.extractPropertyVideo({ title: 'No video listing' }), null);
});

test('mobile-shuffle v2: extracts deduplicated real photos and skips SVG data placeholders', () => {
  const photos = shuffle.extractPropertyPhotos({
    primary_image_url: 'https://media.makaug.com/photos/1.jpg',
    images: [
      'https://media.makaug.com/photos/1.jpg',
      { url: 'https://media.makaug.com/photos/2.jpg' },
      'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='
    ],
    extra_fields: {
      gallery: ['https://media.makaug.com/photos/3.jpg']
    }
  });
  assert.deepEqual(photos, [
    'https://media.makaug.com/photos/1.jpg',
    'https://media.makaug.com/photos/2.jpg',
    'https://media.makaug.com/photos/3.jpg'
  ]);
});

test('mobile-shuffle v2: defaults to Option A and wires Shuffle across all mobile lists + WhatsApp clarity', () => {
  assert.equal(shuffle.getShuffleVariant(), 'a');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  assert.match(appSrc, /renderPropertyShuffleOrList\("ai-search"/);
  assert.match(appSrc, /renderPropertyShuffleOrList\("discover"/);
  assert.match(appSrc, /renderPropertyShuffleOrList\("saved"/);
  assert.match(appSrc, /renderPropertyShuffleOrList\("featured"/);
  assert.match(appSrc, /data-listing-whatsapp-cta="1"/);

  const stSrc = fs.readFileSync(path.join(__dirname, '..', 'assets', 'short-term.js'), 'utf8');
  assert.match(stSrc, /renderPropertyShuffleOrList\('short-term'/);

  const opSrc = fs.readFileSync(path.join(__dirname, '..', 'assets', 'off-plan.js'), 'utf8');
  assert.match(opSrc, /renderPropertyShuffleOrList\('off-plan'/);

  const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'assets', 'mobile-shuffle.css'), 'utf8');
  assert.match(cssSrc, /body\.mk-detail-active #floating-whatsapp-link/);
  assert.match(cssSrc, /\[data-shuffle-variant="b"\]/);
  assert.match(cssSrc, /\[data-shuffle-variant="c"\]/);
});

function shuffleReturnEnvironment(storageMap, url, width = 390) {
  const vm = require('node:vm');
  const makeClasses = () => {
    const set = new Set();
    return {
      add: (...xs) => xs.forEach(x => set.add(x)),
      remove: (...xs) => xs.forEach(x => set.delete(x)),
      contains: x => set.has(x),
      toggle: (x, on) => { if (on === undefined) on = !set.has(x); if (on) set.add(x); else set.delete(x); return on; }
    };
  };
  const elements = new Map();
  const events = {};
  const element = (id = '') => {
    const attrs = {};
    const el = {
      id, children: [], parentElement: null, innerHTML: '', textContent: '', value: '',
      style: {}, dataset: {}, classList: makeClasses(),
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k] ?? null; },
      addEventListener() {}, remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(x => x !== this); }, scrollIntoView() {},
      appendChild(child) { child.parentElement = this; this.children.push(child); if (child.id) elements.set(child.id, child); return child; },
      insertBefore(child) { return this.appendChild(child); },
      querySelector() { return null; }, querySelectorAll() { return []; },
      closest() { return null; }, dispatchEvent() {}
    };
    if (id) elements.set(id, el);
    return el;
  };
  const body = element();
  const document = {
    body, documentElement: { getAttribute: () => 'en', lang: 'en' }, readyState: 'complete',
    getElementById: id => elements.get(id) || null,
    createElement: () => element(),
    querySelector: () => null,
    querySelectorAll: selector => selector.includes('data-back-to-shuffle')
      ? body.children.filter(e => e.getAttribute('data-back-to-shuffle-float')) : [],
    addEventListener() {}
  };
  const parsed = new URL(url, 'https://example.test');
  const location = {
    origin: parsed.origin, pathname: parsed.pathname, search: parsed.search, href: parsed.href,
    assigned: [],
    assign(href) { this.assigned.push(href); }
  };
  const sessionStorage = {
    getItem: k => storageMap.has(k) ? storageMap.get(k) : null,
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: k => storageMap.delete(k)
  };
  const timers = [];
  const window = {
    innerWidth: width, location, sessionStorage, document,
    history: { state: null, replaceState() {} },
    addEventListener(name, fn) { (events[name] ||= []).push(fn); },
    openDetail: async () => false,
    matchMedia: () => ({ matches: false, addEventListener() {} })
  };
  const context = vm.createContext({
    window, document, sessionStorage, location, localStorage: sessionStorage,
    console, URL, URLSearchParams, Event, Date, Math, JSON, Set, Map, Promise,
    setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout() {},
    setInterval: () => 0, clearInterval() {},
    fetch: async () => ({ ok: true, json: async () => ({}) }),
    module: { exports: {} }
  });
  const source = fs.readFileSync(path.join(__dirname, '..', 'assets', 'mobile-shuffle.js'), 'utf8');
  const exposed = source.replace('    mountBackToShuffleControls,\n    removeBackToShuffleControls,',
    '    openPropertyFromShuffle,\n    mountBackToShuffleControls,\n    removeBackToShuffleControls,');
  vm.runInContext(exposed, context);
  return { api: context.module.exports, window, document, element, timers };
}

test('mobile-shuffle: Back restores AI search results, query and card after a full page navigation', async () => {
  const storage = new Map();
  const listings = [
    { id: 'test-1', title: 'First test house', area: 'Kololo', price: 1000 },
    { id: 'test-2', title: 'Second test house', area: 'Kololo', price: 2000 },
    { id: 'test-3', title: 'Third test house', area: 'Kololo', price: 3000 }
  ];
  const setup = (env, pageName) => {
    const page = env.element('page-' + pageName);
    page.classList.add('active');
    const shell = env.element();
    const response = env.element(pageName + '-ai-response');
    const input = env.element();
    const intent = env.element();
    intent.value = 'search_property';
    shell.appendChild(input);
    shell.appendChild(response);
    response.parentElement = shell;
    response.closest = sel => sel === '[data-ai-search-shell]' ? shell : (sel === '[id^="page-"]' ? page : null);
    shell.querySelector = sel => sel === '[data-ai-message]' ? input : (sel === '[data-ai-intent]' ? intent : null);
    page.querySelectorAll = sel => sel === '[data-ai-response]' ? [response] : [];
    const render = (box, data) => {
      const grid = env.document.createElement('div');
      grid.id = 'ai-grid';
      box.appendChild(grid);
      grid.closest = sel => sel === '[id^="page-"]' ? page : null;
      env.api.rememberAiSearch(box, data, { source: 'test' });
      env.api.renderPropertyShuffleOrList('ai-search', data.listings, { gridEl: grid });
    };
    env.window.renderAiAssistantResponse = render;
    return { page, response, input, render };
  };

  for (const [url, pageName] of [['/', 'home'], ['/for-sale?area=Kololo', 'sale'], ['/discover-ai-chatbot', 'ai-chatbot']]) {
    storage.clear();
    const first = shuffleReturnEnvironment(storage, url);
    const a = setup(first, pageName);
    a.input.value = 'Looking for a house in kololo';
    a.render(a.response, { text: 'Test results', listings });
    const deck = first.api.getDeckState('ai-search');
    deck.index = 1;
    first.api.openPropertyFromShuffle(listings[1], deck);
    await Promise.resolve();
    const saved = first.api.loadShuffleSession();
    assert.equal(saved.returnUrl, url);
    assert.equal(saved.aiSearch.query, 'Looking for a house in kololo');

    const detail = shuffleReturnEnvironment(storage, '/property/test-2');
    const detailPage = detail.element('page-detail');
    detailPage.classList.add('active');
    assert.equal(detail.api.returnBackToShuffle(), true);
    assert.deepEqual(Array.from(detail.window.location.assigned), [url]);

    const returned = shuffleReturnEnvironment(storage, url);
    const b = setup(returned, pageName);
    assert.equal(returned.api.restoreAiSearchAfterStartup(), true);
    assert.equal(b.input.value, 'Looking for a house in kololo');
    assert.deepEqual(Array.from(returned.api.getDeckState('ai-search').items, x => x.id), listings.map(x => x.id));
    assert.equal(returned.api.getDeckState('ai-search').index, 1);
    assert.match(returned.document.getElementById('mk-shuffle-deck-ai-search').innerHTML, /Second test house/);
    assert.equal(returned.api.restoreAiSearchAfterStartup(), false, 'restoration is consumed once');
  }
});

test('mobile-shuffle: Discover selection and short-stay or off-plan details return to the same Shuffle card', async () => {
  for (const [scope, url, href] of [
    ['discover', '/discover-ai-chatbot', '/short-term/test-stay'],
    ['short-term', '/short-term?q=Entebbe', '/short-term/test-stay'],
    ['off-plan', '/off-plan?country=UG', '/off-plan/test-project']
  ]) {
    const storage = new Map();
    const first = shuffleReturnEnvironment(storage, url);
    const page = first.element('page-' + (scope === 'discover' ? 'ai-chatbot' : scope));
    const grid = first.element('grid');
    page.appendChild(grid);
    const items = [
      { id: 'test-1', title: 'First test item', _shuffleHref: href, _shuffleNoDetailFetch: true },
      { id: 'test-2', title: 'Second test item', _shuffleHref: href, _shuffleNoDetailFetch: true }
    ];
    first.api.renderPropertyShuffleOrList(scope, items, { gridEl: grid });
    if (scope === 'discover') first.api.rememberDiscover('short-stay', { id: 'short-stay', rows: items });
    const deck = first.api.getDeckState(scope);
    deck.index = 1;
    first.api.openPropertyFromShuffle(items[1], deck);
    await Promise.resolve();
    await Promise.resolve();

    const detail = shuffleReturnEnvironment(storage, href);
    detail.api.mountBackToShuffleControls();
    assert.equal(detail.document.body.children.filter(e => e.getAttribute('data-back-to-shuffle-float')).length, 1);
    detail.api.returnBackToShuffle();
    assert.deepEqual(Array.from(detail.window.location.assigned), [url]);

    const desktop = shuffleReturnEnvironment(storage, href, 1280);
    desktop.api.mountBackToShuffleControls();
    assert.equal(desktop.document.body.children.filter(e => e.getAttribute('data-back-to-shuffle-float')).length, 0);

    const returned = shuffleReturnEnvironment(storage, url);
    if (scope === 'discover') {
      const discovered = returned.api.takeDiscoverRestore('__initial__');
      assert.equal(discovered.chipId, 'short-stay');
      assert.equal(returned.api.takeDiscoverRestore('__initial__'), null);
    }
    const returnPage = returned.element('page-' + scope);
    const returnGrid = returned.element('grid');
    returnPage.appendChild(returnGrid);
    returned.api.renderPropertyShuffleOrList(scope, [items[1], items[0]], { gridEl: returnGrid });
    const restored = returned.api.getDeckState(scope);
    assert.equal(restored.items[restored.index].id, 'test-2');
  }
});

test('mobile-shuffle: app startup and Discover use the saved Shuffle return context', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  assert.match(app, /window\.MakaugMobileShuffle\.rememberAiSearch\(responseBox, data, context\)/);
  assert.match(app, /window\.MakaugMobileShuffle\.restoreAiSearchAfterStartup\(\)/);
  assert.match(app, /shuffleApi\.takeDiscoverRestore\(/);
  const shortTerm = fs.readFileSync(path.join(__dirname, '..', 'assets', 'short-term.js'), 'utf8');
  assert.match(shortTerm, /if \(paintDesignResults\(\)\) \{\s*renderMobileDesignShuffle\(\);/);
  assert.match(shortTerm, /function renderMobileDesignShuffle\(\)[\s\S]*?isMobileViewport\(\)/);
  assert.match(shortTerm, /window\.addEventListener\('makaug:mobile-shuffle-ready', renderPendingShortTermShuffle\)/);
});

test('mobile-shuffle: swipe animation expanding the mobile layout does not switch Shuffle to desktop', async () => {
  const storage = new Map();
  const env = shuffleReturnEnvironment(storage, '/short-term');
  env.document.documentElement.clientWidth = 390;
  const page = env.element('page-short-term');
  const grid = env.element('grid');
  page.appendChild(grid);
  const items = [
    { id: 'test-1', title: 'First test stay', _shuffleHref: '/short-term/test-stay-1', _shuffleNoDetailFetch: true },
    { id: 'test-2', title: 'Second test stay', _shuffleHref: '/short-term/test-stay-2', _shuffleNoDetailFetch: true }
  ];
  env.api.renderPropertyShuffleOrList('short-term', items, { gridEl: grid });
  const state = env.api.getDeckState('short-term');
  state.index = 1;
  env.window.innerWidth = 871;
  assert.equal(env.api.isMobileViewport(), true);
  env.api.openPropertyFromShuffle(items[1], state);
  await Promise.resolve();
  assert.equal(env.api.loadShuffleSession().customDetailPath, '/short-term/test-stay-2');
  assert.equal(env.api.loadShuffleSession().index, 1);

  const desktop = shuffleReturnEnvironment(new Map(), '/', 1366);
  desktop.document.documentElement.clientWidth = 1366;
  assert.equal(desktop.api.isMobileViewport(), false);
  assert.equal(desktop.api.isMobileViewport(1024), false);
});

function priorityTestEnvironment(width = 390, storage = new Map()) {
  const env = shuffleReturnEnvironment(storage, '/to-rent', width);
  const vm = require('node:vm');
  const app = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  const extract = (name) => {
    const start = app.indexOf('\nfunction ' + name + '(');
    assert.ok(start >= 0, name);
    const end = app.indexOf('\n}\n', start);
    return app.slice(start, end + 3);
  };
  const stickerContext = vm.createContext({});
  vm.runInContext(extract('extraFieldsForListing') + extract('isFoundOnlineListing'), stickerContext);
  env.window.isFoundOnlineListing = stickerContext.isFoundOnlineListing;
  const create = env.element;
  env.element = (id) => {
    const el = create(id);
    if (!el.parentElement) create().appendChild(el);
    return el;
  };
  return env;
}

const priorityFlush = () => new Promise(resolve => setImmediate(resolve));
const priorityIds = state => Array.from(state.items, item => item.id);
const priorityItems = () => [
  { id: 'online-1', title: 'Online one', third_party_discovery_result: true, agent_id: 'test-agent' },
  { id: 'agent-1', title: 'Agent one', listing_origin: 'agent' },
  { id: 'online-2', title: 'Online two', extra_fields: { found_online: true } },
  { id: 'owner-1', title: 'Owner one', listing_origin: 'private' },
  { id: 'staff-1', title: 'Staff one', listing_origin: 'private' },
  { id: 'agent-2', title: 'Agent two', agent_id: 'test-agent-2' }
];

test('mobile-shuffle: every property deck puts direct listings first and preserves order within each group', () => {
  for (const scope of ['sale', 'rent', 'students', 'commercial', 'land', 'ai-search', 'discover', 'saved', 'featured', 'short-term', 'off-plan']) {
    const env = priorityTestEnvironment();
    const grid = env.element(scope === 'students' ? 'student-grid' : scope + '-grid');
    const items = priorityItems();
    const original = items.map(x => x.id);
    assert.equal(env.api.renderPropertyShuffleOrList(scope, items, { gridEl: grid }), true);
    const state = env.api.getDeckState(scope);
    assert.deepEqual(priorityIds(state), ['agent-1', 'owner-1', 'staff-1', 'agent-2', 'online-1', 'online-2'], scope);
    assert.deepEqual(items.map(x => x.id), original, 'the List view input is not mutated');
    assert.match(env.document.getElementById('mk-shuffle-deck-' + scope).innerHTML, /1 of 6/);

  }
  const stays = [
    { id: 's1', _shuffleShortStayOrigin: 'found_online' },
    { id: 's2', _shuffleShortStayOrigin: 'listed', third_party_discovery_result: true },
    { id: 's3', extra_fields: { found_online: true } }
  ];
  assert.deepEqual(Array.from(shuffle.prioritizePropertyListings(stays), x => x.id), ['s2', 's1', 's3']);
});

test('mobile-shuffle: List view and desktop keep the original order', () => {
  const items = priorityItems();
  const ids = items.map(x => x.id);
  for (const mode of ['list', 'desktop']) {
    const env = priorityTestEnvironment(mode === 'desktop' ? 1366 : 390);
    const grid = env.element('sale-grid');
    let loads = 0;
    if (mode === 'list') env.api.setViewMode('sale', 'list');
    const shown = env.api.renderPropertyShuffleOrList('sale', items, {
      shufflePriorityKey: 'sale-newest',
      loadShufflePriority: async () => { loads++; return items; }
    });
    assert.equal(shown, false);
    assert.equal(loads, 0);
    assert.deepEqual(priorityIds(env.api.getDeckState('sale')), ids);
  }
});

test('mobile-shuffle: loads prioritized listings from beyond the first page, restores Back and shows the end', async () => {
  const storage = new Map();
  const env = priorityTestEnvironment(390, storage);
  const page = env.element('page-rent');
  const grid = env.element('rent-grid');
  page.appendChild(grid);
  const firstPage = [
    { id: 'online-1', title: 'Online one', found_online: true },
    { id: 'agent-1', title: 'Agent one', listing_origin: 'agent' }
  ];
  const whole = [
    { id: 'agent-1', title: 'Agent one', listing_origin: 'agent' },
    { id: 'agent-later', title: 'Agent on a later page', listing_origin: 'agent' },
    { id: 'online-1', title: 'Online one', found_online: true }
  ];
  let loads = 0;
  let release;
  const options = {
    shufflePriorityKey: '/api/properties?category=rent&sort=price_asc&shuffle=1',
    loadShufflePriority: () => { loads++; return new Promise(resolve => { release = () => resolve(whole); }); }
  };
  env.api.renderPropertyShuffleOrList('rent', firstPage, options);
  env.api.renderPropertyShuffleOrList('rent', firstPage, options);
  const box = env.document.getElementById('mk-shuffle-deck-rent');
  assert.match(box.innerHTML, /aria-busy="true"/);
  await priorityFlush();
  release();
  await priorityFlush();
  const state = env.api.getDeckState('rent');
  assert.equal(loads, 1);
  assert.deepEqual(priorityIds(state), ['agent-1', 'agent-later', 'online-1']);
  assert.match(box.innerHTML, /1 of 3/);

  env.api.setViewMode('rent', 'list');
  env.api.renderPropertyShuffleOrList('rent', state.items, state.options);
  assert.deepEqual(priorityIds(state), ['online-1', 'agent-1']);
  assert.equal(grid.classList.contains('hidden'), false);
  env.api.setViewMode('rent', 'shuffle');
  env.api.renderPropertyShuffleOrList('rent', state.items, state.options);
  assert.deepEqual(priorityIds(state), ['agent-1', 'agent-later', 'online-1']);
  assert.equal(loads, 1);

  state.index = 1;
  env.api.openPropertyFromShuffle(state.items[1], state);
  assert.equal(env.api.loadShuffleSession().total, 3);

  const returned = priorityTestEnvironment(390, storage);
  const rpage = returned.element('page-rent');
  const rgrid = returned.element('rent-grid');
  rpage.appendChild(rgrid);
  returned.api.renderPropertyShuffleOrList('rent', firstPage, {
    shufflePriorityKey: options.shufflePriorityKey,
    loadShufflePriority: async () => whole
  });
  await priorityFlush();
  const restored = returned.api.getDeckState('rent');
  assert.equal(restored.items[restored.index].id, 'agent-later');
  assert.match(returned.document.getElementById('mk-shuffle-deck-rent').innerHTML, /2 of 3/);
});

test('mobile-shuffle: ignores a stale prioritized response and falls back safely when loading fails', async () => {
  const env = priorityTestEnvironment();
  env.element('sale-grid');
  const items = priorityItems();
  let releaseOld;
  env.api.renderPropertyShuffleOrList('sale', items, {
    shufflePriorityKey: 'old',
    loadShufflePriority: () => new Promise(resolve => { releaseOld = resolve; })
  });
  await priorityFlush();
  env.api.renderPropertyShuffleOrList('sale', items, {
    shufflePriorityKey: 'new',
    loadShufflePriority: async () => [{ id: 'new-agent', title: 'New agent', listing_origin: 'agent' }]
  });
  await priorityFlush();
  releaseOld([{ id: 'old-agent', title: 'Old agent' }]);
  await priorityFlush();
  assert.deepEqual(priorityIds(env.api.getDeckState('sale')), ['new-agent']);

  env.api.renderPropertyShuffleOrList('sale', items, {
    shufflePriorityKey: 'failure',
    loadShufflePriority: async () => { throw new Error('network failure'); }
  });
  await priorityFlush();
  assert.deepEqual(priorityIds(env.api.getDeckState('sale')), ['agent-1', 'owner-1', 'staff-1', 'agent-2', 'online-1', 'online-2']);
  assert.match(env.document.getElementById('mk-shuffle-deck-sale').innerHTML, /1 of 6/);

  env.api.renderPropertyShuffleOrList('sale', items, {
    shufflePriorityKey: 'local',
    shufflePriorityLocal: () => items
  });
  const state = env.api.getDeckState('sale');
  assert.deepEqual(priorityIds(state), ['agent-1', 'owner-1', 'staff-1', 'agent-2', 'online-1', 'online-2']);
});

test('mobile-shuffle: server orders by Found Online before preserving the chosen sort and paginating', async () => {
  const vm = require('node:vm');
  const { shufflePriorityRequested, shufflePriorityOrderSql } = require('../utils/foundOnlineSql');
  const route = fs.readFileSync(path.join(__dirname, '..', 'routes', 'properties.js'), 'utf8');
  assert.equal(shufflePriorityRequested({}), false);
  assert.equal(shufflePriorityRequested({ shuffle: '0' }), false);
  assert.equal(shufflePriorityRequested({ shuffle: '1' }), true);
  assert.equal(shufflePriorityOrderSql('p.created_at DESC, p.id DESC'),
    '(CASE WHEN p.is_found_online THEN 1 ELSE 0 END) ASC, p.created_at DESC, p.id DESC');
  assert.doesNotMatch(shufflePriorityOrderSql('p.id'), /extra_fields/);
  assert.match(route, /const orderBy = shufflePriorityRequested\(req\.query\) \? shufflePriorityOrderSql\(chosenOrderBy, 'p'\) : chosenOrderBy;/);

  const app = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  const start = app.indexOf('\nfunction mobileShuffleCategoryOptions(');
  const end = app.indexOf('\nasync function fetchPublicCategoryPage(', start);
  const requests = [];
  const context = vm.createContext({
    URL, PUBLIC_RESULTS_PAGE_SIZE: 24,
    window: { MakaugMobileShuffle: shuffle },
    hasActivePublicCategoryFilter: () => false,
    publicCategoryHasRouteSearch: () => false,
    publicCategoryApiPathForPagination: () => '/api/properties?status=approved&public_only=1&category=rent&sort=price_asc',
    isFoundOnlineListing: p => p.found_online === true,
    adminRecordLooksLikeTest: () => false,
    findPropertyForUi: () => null,
    propertyIdentityForUi: p => String(p.backend_id || p.id || ''),
    mapRemotePropertyForUi: row => ({ ...row }),
    upsertPropertyForUi: row => row,
    apiRequest: async request => {
      requests.push(request);
      return { data: [{ id: 'agent-later' }] };
    }
  });
  vm.runInContext(app.slice(start, end), context);
  const pageRows = [{ id: 'online-1', found_online: true }];
  const state = { page: 1, mode: 'api', total: 100, hasMore: true };
  const opts = context.mobileShuffleCategoryOptions('rent', state, pageRows, pageRows, {}, { categoryPage: 'rent' });
  const rows = await opts.loadShufflePriority();
  assert.equal(rows[0].id, 'agent-later');
  const url = new URL(requests[0], 'https://example.test');
  assert.equal(url.searchParams.get('shuffle'), '1');
  assert.equal(url.searchParams.get('sort'), 'price_asc');
  assert.equal(url.searchParams.get('limit'), '24');
  assert.equal(url.searchParams.get('page'), '1');

  const local = priorityItems();
  const localOpts = context.mobileShuffleCategoryOptions('rent', { page: 1, mode: 'local' }, local, local, {}, {});
  assert.deepEqual(Array.from(localOpts.shufflePriorityLocal(), x => x.id), ['agent-1', 'owner-1', 'staff-1', 'agent-2', 'online-1', 'online-2']);

  const ai = fs.readFileSync(path.join(__dirname, '..', 'routes', 'ai.js'), 'utf8');
  assert.match(ai, /req\.body\?\.context\?\.shuffle_priority === true/);
  assert.match(ai, /params\.set\('shuffle', '1'\)/);
  assert.match(app, /async function loadDiscoverShufflePriority/);
});

function extractAppFunction(name) {
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  const start = appSrc.indexOf('\nfunction ' + name + '(');
  assert.ok(start >= 0, name + ' exists');
  const end = appSrc.indexOf('\n}\n', start);
  return appSrc.slice(start + 1, end + 3);
}

test('mobile-shuffle: agent directory and Discover agents stay plain lists in every language', async () => {
  const vm = require('node:vm');
  for (const lang of REQUIRED_LANGS) {
    const storage = new Map([['makaug_shuffle_view_mode_v1', JSON.stringify({ brokers: 'shuffle', discover: 'shuffle' })]]);
    const env = shuffleReturnEnvironment(storage, '/brokers');
    const parent = env.element('page-brokers');
    const grid = env.element('brokers-grid');
    parent.appendChild(grid);
    grid.classList.add('hidden');
    env.window.getActiveSiteLang = () => lang;
    env.document.documentElement.lang = lang;
    env.document.documentElement.getAttribute = () => lang;

    const ctx = vm.createContext({
      window: { MakaugMobileShuffle: env.api }, document: env.document,
      brokerCardHtml: b => '<article class="broker-grid-card">' + b.id + '</article>',
      setBrokerMapMarkers() {}
    });
    vm.runInContext(extractAppFunction('renderBrokers'), ctx);
    ctx.renderBrokers('brokers-grid', [{ id: 'test-a' }, { id: 'test-b' }]);
    assert.equal(grid.classList.contains('hidden'), false, lang);
    assert.equal((grid.innerHTML.match(/broker-grid-card/g) || []).length, 2, lang);
    assert.equal(env.document.getElementById('mk-shuffle-toggle-host-brokers'), null, lang);
    assert.equal(env.document.getElementById('mk-shuffle-deck-brokers'), null, lang);
    assert.equal(env.api.renderAgentShuffleOrList, undefined, lang);
    assert.equal(env.api.renderPropertyShuffleOrList('brokers', [{ id: 'test-a' }], { gridEl: grid }), false, lang);

    const discoverParent = env.element('page-ai-chatbot');
    const host = env.element('discover-results');
    discoverParent.appendChild(host);
    env.element('discover-results-note');
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const chips = [
      { id: 'houses', kind: 'property' },
      { id: 'broker', kind: 'broker' }
    ];
    Object.assign(ctx, {
      discoverCache: {
        id: 'houses',
        rows: [{ id: 'test-property', title: 'Test house', price: 1000 }, { id: 'test-property-2', title: 'Test house two', price: 2000 }]
      },
      discoverChipId: 'houses',
      discoverChipById: id => chips.find(c => c.id === id),
      getBrokerProfilePath: row => '/agents/' + row.id,
      getPropertyDetailPath: row => '/property/' + row.id,
      discoverPhotoUrl: x => x || '',
      firstRealListingPhotoUrl: () => '',
      adminAttr: x => String(x ?? ''),
      adminEscape: x => String(x ?? ''),
      formatCompact: String,
      discoverPriceText: row => 'Test price',
      aiTr: x => x,
      isFoundOnlineListing: () => true,
      loadDiscoverShufflePriority: () => pending
    });
    env.document.createTextNode = text => ({ textContent: text });
    vm.runInContext(['discoverCardHtml', 'discoverMetaHtml', 'renderDiscoverResults'].map(extractAppFunction).join('\n'), ctx);
    ctx.renderDiscoverResults();
    assert.ok(env.document.getElementById('mk-shuffle-deck-discover'), lang + ' property discover deck');
    assert.equal(host.classList.contains('hidden'), true, lang);

    // The lightweight DOM does not clear removed ids automatically; make removal faithful.
    for (const id of ['mk-shuffle-deck-discover', 'mk-shuffle-toggle-host-discover']) {
      const el = env.document.getElementById(id);
      el.remove = function () { this.id = ''; };
    }
    const originalGet = env.document.getElementById;
    const removed = new Set(['mk-shuffle-deck-discover', 'mk-shuffle-toggle-host-discover']);
    env.document.getElementById = id => {
      const el = originalGet(id);
      return el && removed.has(id) && el.id === '' ? null : el;
    };

    ctx.discoverCache = { id: 'broker', rows: [{ id: 'test-a', full_name: 'Test Agent A' }, { id: 'test-b', full_name: 'Test Agent B' }] };
    ctx.renderDiscoverResults();
    assert.equal(host.classList.contains('hidden'), false, lang);
    assert.match(host.innerHTML, /Test Agent A/);
    assert.match(host.innerHTML, /Test Agent B/);
    assert.equal(env.document.getElementById('mk-shuffle-deck-discover'), null, lang);
    assert.equal(env.document.getElementById('mk-shuffle-toggle-host-discover'), null, lang);

    release([{ id: 'late-property', title: 'Late property' }]);
    for (let i = 0; i < 8; i++) await Promise.resolve();
    assert.equal(env.api.getDeckState('discover').items.length, 0, lang + ' stale response ignored');
    assert.equal(host.classList.contains('hidden'), false, lang);
  }
});

test('mobile-shuffle: agent profiles never show Back to Shuffle, while property details keep it', () => {
  const oldSessions = [
    { kind: 'agent', scope: 'brokers', agentId: 'test-a', index: 0, total: 2, returnUrl: '/brokers' },
    { kind: 'property', scope: 'discover', propertyId: 'test-a', index: 0, total: 2, returnUrl: '/discover-ai-chatbot', customDetailPath: '/agents/test-a', discover: { chipId: 'broker' } },
    { kind: 'property', scope: 'discover', propertyId: 'test-a', index: 0, total: 2, returnUrl: '/discover-ai-chatbot', customDetailPath: '/agents/test-a' }
  ];
  for (const old of oldSessions) {
    const storage = new Map([['makaug_shuffle_session_v1', JSON.stringify(old)]]);
    const env = shuffleReturnEnvironment(storage, '/agents/test-a');
    env.element('page-broker-profile').classList.add('active');
    env.api.mountBackToShuffleControls();
    assert.equal(env.document.body.children.length, 0);
    assert.equal(env.api.loadShuffleSession(), null);
  }

  const propertySession = { kind: 'property', scope: 'sale', propertyId: 'test-property', index: 0, total: 2, returnUrl: '/for-sale' };
  const storage = new Map();
  const profile = shuffleReturnEnvironment(storage, '/agents/test-a');
  profile.api.saveShuffleSession(propertySession);
  profile.element('page-broker-profile').classList.add('active');
  profile.api.mountBackToShuffleControls();
  assert.equal(profile.document.body.children.filter(e => e.getAttribute('data-back-to-shuffle-float')).length, 0);

  const detail = shuffleReturnEnvironment(storage, '/property/test-property');
  detail.element('page-detail').classList.add('active');
  detail.api.mountBackToShuffleControls();
  assert.equal(detail.document.body.children.filter(e => e.getAttribute('data-back-to-shuffle-float')).length, 1);
  assert.equal(detail.api.loadShuffleSession().propertyId, 'test-property');
});
