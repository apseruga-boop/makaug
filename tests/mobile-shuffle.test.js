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

test('mobile-shuffle: end-of-deck recommended areas & agent districts exclude active filter and rank by count', () => {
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

  const sampleAgents = [
    { id: 'ag1', service_districts: ['Kampala', 'Wakiso'] },
    { id: 'ag2', service_districts: ['Wakiso', 'Entebbe'] },
    { id: 'ag3', service_districts: ['Mukono'] }
  ];
  const agentRecs = shuffle.computeRecommendedAgentDistricts(sampleAgents, {
    excludeDistrict: 'Kampala',
    limit: 4
  });
  assert.equal(agentRecs.some((r) => r.name.toLowerCase() === 'kampala'), false);
  assert.equal(agentRecs[0].name, 'Wakiso');
  assert.equal(agentRecs[0].count, 2);
});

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
