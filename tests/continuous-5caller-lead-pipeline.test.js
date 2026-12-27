'use strict';

// Continuous 5-caller lead & number pipeline regression tests.
// Public repo: zero real phone numbers or real agent names (only synthetic 700000xxx fixtures).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const queueSvc = require('../services/foundOnlineCallQueueService');
const topUpSvc = require('../services/callListTopUp');
const stIntake = require('../services/foundOnlineShortStayIntake');
const curated = require('../config/ugandaPropertyHarvestSources');
const ytDrip = require('../services/youtubeSourceDripService');
const freeCat = require('../services/freeCategoryHashtagSources');
const ugRot = require('../services/ugandaSourceRotationService');
const psr = require('../services/propertySourceRegistryService');

test('extractUgandaPhoneKeys normalizes Ugandan mobile numbers and deduplicates', () => {
  const keys = queueSvc.extractUgandaPhoneKeys([
    '+256 700 000 101',
    '0700000101',
    'Call 256700000102 or 0700-000-103 for viewing',
    '12345',
    null,
  ]);
  assert.deepEqual(keys, ['700000101', '700000102', '700000103']);
});

test('enqueueFoundOnlinePhones skips Fortune and pipes clean numbers into shared reserve', async () => {
  let seenSql = '';
  let seenParams = null;
  const fakeDb = {
    async query(sql, params) {
      seenSql = sql;
      seenParams = params;
      return { rowCount: params[0].length, rows: params[0].map((k) => ({ id: k })) };
    },
  };

  const skippedFortune = await queueSvc.enqueueFoundOnlinePhones(fakeDb, {
    phones: ['0700000104'],
    fullName: 'Fortune',
    whatTheyPosted: 'House for sale',
  });
  assert.equal(skippedFortune.enqueued, 0);
  assert.equal(skippedFortune.skipped_reason, 'fortune');
  assert.equal(seenSql, '');

  const res = await queueSvc.enqueueFoundOnlinePhones(fakeDb, {
    phones: ['+256700000105', '0700000106'],
    fullName: 'Test Seller',
    whatTheyPosted: 'Plot in Kira',
    leadSource: 'found_online',
    listSource: 'found_online_auto',
  });
  assert.equal(res.enqueued, 2);
  assert.equal(seenParams[1], 'shared');
  assert.equal(seenParams[2], '2099-01-01');
  assert.equal(seenParams[5], 'found_online_auto');
  for (const guard of [
    'FROM outreach_list_numbers',
    'FROM call_blocks',
    'FROM agent_prospects',
    'FROM call_attempts',
    'FROM agents',
    "marketing_consent_wording_version = 'in_person_pre_2026_10_26'",
    'ON CONFLICT (phone_key) WHERE accepted IS TRUE DO NOTHING',
  ]) {
    assert.ok(seenSql.includes(guard), 'missing exclusion guard: ' + guard);
  }
});

test('foundOnlineShortStayIntake keeps public st_listing phone-free while piping host phone to shared reserve', async () => {
  const insertedRowParams = [];
  const queueCalls = [];
  const fakeClient = {
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.includes('INSERT INTO outreach_list_numbers')) {
        queueCalls.push(params);
        return { rowCount: 1, rows: [{ id: 'q-1' }] };
      }
      if (q.includes('FROM public.agents') || q.includes('FROM agents')) return { rows: [] };
      if (q.includes('FROM st_listing') && q.includes('SELECT id::text')) return { rows: [] };
      if (q.includes("nextval('st_listing_reference_seq')")) return { rows: [{ n: 999 }] };
      if (q.startsWith('INSERT INTO st_listing')) {
        insertedRowParams.push(params);
        return {
          rows: [{
            id: '00000000-0000-0000-0000-000000000999',
            reference: 'ST-000999',
            slug: 'cozy-studio-kampala-st-000999',
            status: 'pending',
            moderation_stage: 'submitted',
            source: 'imported',
          }],
        };
      }
      if (q.includes('INSERT INTO outreach_list_numbers')) {
        queueCalls.push(params);
        return { rowCount: 1, rows: [{ id: 'q-1' }] };
      }
      if (q.startsWith('INSERT INTO st_listing_media')) return { rows: [] };
      throw new Error('unexpected SQL: ' + q);
    },
  };

  const out = await stIntake.insertFoundOnlineShortStayListing(
    fakeClient,
    {
      title: 'Cozy Studio in Kololo',
      description: 'Furnished studio per night in Kololo. Call +256 700 000 201 to book.',
      district: 'Kampala',
      area: 'Kololo',
      price: 180000,
      sourceUrl: 'https://www.tiktok.com/@testhost/video/7000000000000000201',
    },
    { name: 'Test Host', phone: '+256700000201' }
  );

  assert.equal(out.already_present, false);
  assert.equal(insertedRowParams.length, 1);
  // host_phone is $18 (index 17) -> '', host_whatsapp is $19 (index 18) -> null
  assert.equal(insertedRowParams[0][17], '');
  assert.equal(insertedRowParams[0][18], null);
  // Shared calling reserve received the extracted 9-digit key
  assert.equal(queueCalls.length, 1);
  assert.deepEqual(queueCalls[0][0], ['700000201']);
  assert.equal(queueCalls[0][1], 'shared');
  assert.equal(queueCalls[0][2], '2099-01-01');
  assert.equal(queueCalls[0][5], 'short_stay_found_online');
});

test('callListTopUp pulls from personal reserve then shared reserve with zero duplicates across 5 callers', async () => {
  const db = require('../config/database');
  const origQuery = db.query;

  // Seed 25 shared reserve rows + 2 personal rows for caller1
  const rows = [];
  for (let i = 1; i <= 25; i += 1) {
    rows.push({
      id: 'shared-' + i,
      person_key: 'shared',
      list_day: '2099-01-01',
      phone_key: '700001' + String(i).padStart(3, '0'),
      accepted: true,
      list_order: null,
    });
  }
  rows.push({ id: 'own-1', person_key: 'caller1', list_day: '2099-01-01', phone_key: '700009001', accepted: true, list_order: 1 });
  rows.push({ id: 'own-2', person_key: 'caller1', list_day: '2099-01-01', phone_key: '700009002', accepted: true, list_order: 2 });

  db.query = async (sql, params = []) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q.startsWith('SELECT COUNT(*) FILTER')) {
      const [pk, day] = params;
      const mine = rows.filter((r) => r.person_key === pk && r.accepted && r.list_day <= day);
      const last = mine.reduce((m, r) => (r.list_day === day ? Math.max(m, r.list_order || 0) : m), 0);
      return { rows: [{ n: mine.length, last }] };
    }
    if (q.includes('SET person_key = $1') && q.includes("source, old_list_day")) {
      // pullSharedReserve
      const [pk, day, reserveDay, limit, sharedKey, startOrder] = params;
      const picked = rows.filter((r) => r.person_key === sharedKey && r.accepted && r.list_day === reserveDay).slice(0, limit);
      picked.forEach((r, idx) => {
        r.person_key = pk;
        r.list_day = day;
        r.list_order = startOrder + idx + 1;
      });
      return { rowCount: picked.length, rows: picked.map((r) => ({ id: r.id })) };
    }
    if (q.includes('UPDATE outreach_list_numbers o SET list_day = $2::date')) {
      // pullReserve (personal)
      const [pk, day, reserveDay, limit] = params;
      const picked = rows.filter((r) => r.person_key === pk && r.accepted && r.list_day === reserveDay).slice(0, limit);
      picked.forEach((r) => { r.list_day = day; });
      return { rowCount: picked.length, rows: picked.map((r) => ({ id: r.id })) };
    }
    throw new Error('unexpected SQL in multi-caller test: ' + q);
  };

  try {
    topUpSvc._resetForTests();
    const callers = [
      { pk: 'caller1', target: 5 },
      { pk: 'caller2', target: 5 },
      { pk: 'caller3', target: 5 },
      { pk: 'caller4', target: 5 },
      { pk: 'caller5', target: 5 },
    ];
    const result = await topUpSvc.topUp({
      now: new Date('2026-12-28T04:00:00Z'), // Monday 07:00 Kampala
      plan: topUpSvc.parsePrivate(''),
      callers,
    });
    assert.equal(result.runs.length, 5);
    // caller1 pulled 2 personal + 3 shared = 5
    assert.equal(result.runs[0].reserve, 2);
    assert.equal(result.runs[0].shared_reserve, 3);
    assert.equal(result.runs[0].count, 5);
    // callers 2..5 each pulled 5 from shared reserve
    for (let i = 1; i < 5; i += 1) {
      assert.equal(result.runs[i].reserve, 0);
      assert.equal(result.runs[i].shared_reserve, 5);
      assert.equal(result.runs[i].count, 5);
    }
    // Zero duplicate phone assignments across all 5 callers
    const assigned = rows.filter((r) => r.list_day === '2026-12-28');
    assert.equal(assigned.length, 25);
    assert.equal(new Set(assigned.map((r) => r.phone_key)).size, 25);
    // 2 shared rows remain untouched in shared reserve
    assert.equal(rows.filter((r) => r.person_key === 'shared' && r.list_day === '2099-01-01').length, 2);
  } finally {
    db.query = origQuery;
  }
});

test('YouTube drip cadence, short-stay discovery queries, and broken source fix are wired', () => {
  assert.equal(ytDrip.MIN_INTERVAL_MINUTES, 120);
  // Short-stay hashtags & search terms in Uganda Source Rotation
  assert.ok(curated.hashtags.includes('airbnbkampala'));
  assert.ok(curated.hashtags.includes('shortstayuganda'));
  assert.ok(curated.hashtags.includes('furnishedshortstaykampala'));
  assert.ok(curated.searchTerms.includes('Airbnb Kampala Uganda'));
  assert.ok(curated.searchTerms.includes('furnished apartment per night Kampala'));
  // Ensure no monthly-rental tags leaked into freeCategoryHashtagSources SHORT_STAY_HASHTAGS
  const stTags = freeCat.SHORT_STAY_HASHTAGS.map((x) => x.tag);
  assert.ok(stTags.includes('furnishedshortstaykampala'));
  assert.ok(!stTags.includes('apartmentsforrent'));
  assert.ok(!stTags.includes('furnishedapartment'));

  // Curated sources expand cleanly for Uganda Source Rotation
  const built = ugRot.buildCuratedSources(curated);
  assert.ok(built.some((s) => s.source_key === 'tiktok:tag:airbnbkampala'));
  assert.ok(built.some((s) => s.source_key === 'youtube:search:airbnb-kampala-uganda'));

  // Broken source carnelian-properties-uganda fixed to canonical YouTube channel URL
  const carnelian = psr.getPropertySourceRegistry().find((s) => s.key === 'carnelian-properties-uganda');
  assert.ok(carnelian);
  assert.equal(carnelian.url, 'https://www.youtube.com/channel/UCGUlH8jHFdTf0hYzIjt6aUQ');
});

test('migration 314 is zero-PII and wires shared reserve backfill, drip ramp-up, source fixes, and rotation enablement', () => {
  const sql = read('db/migrations/314_continuous_5caller_lead_pipeline.sql');
  // Zero real phone numbers in migration
  assert.doesNotMatch(sql, /\b0?7\d{8}\b|2567\d{8}/);
  assert.match(sql, /'shared'/);
  assert.match(sql, /DATE '2099-01-01'/);
  assert.match(sql, /base_interval_minutes = 120/);
  assert.match(sql, /drip_key = 'x_source_drip'/);
  assert.match(sql, /UCGUlH8jHFdTf0hYzIjt6aUQ/);
  assert.match(sql, /timer_enabled = TRUE/);
});
