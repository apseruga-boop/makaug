'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const {
  PLATFORM_AGENT_DUPLICATE_REASON,
  PLATFORM_AGENT_FO_EXCLUSION_SQL,
  hideFoundOnlineDuplicatesForPhones,
  loadPlatformAgentExcludedPhones,
  normalizedPhone9,
  platformAgentPhoneExclusionMatch,
} = require('../services/socialSourceBlocklistService');
const { insertFoundOnlineShortStayListing } = require('../services/foundOnlineShortStayIntake');
const { queueFoundOnlineSourcePostListings } = require('../services/socialSearchSourcedListingsService');
const { importExactSocialSourcePosts } = require('../services/socialPlatformPostDiscoveryService');

const root = path.resolve(__dirname, '..');

test('normalizedPhone9 normalizes Ugandan phone formats to last 9 digits', () => {
  assert.equal(normalizedPhone9('+256 700 000 001'), '700000001');
  assert.equal(normalizedPhone9('256700000001'), '700000001');
  assert.equal(normalizedPhone9('0700000001'), '700000001');
  assert.equal(normalizedPhone9('700000001'), '700000001');
  assert.equal(normalizedPhone9('12345'), '');
  assert.equal(normalizedPhone9(''), '');
});

test('platformAgentPhoneExclusionMatch matches any phone field including extra_fields', () => {
  const excluded = new Set(['700000001', '700000002']);

  const m1 = platformAgentPhoneExclusionMatch({ lister_phone: '+256 700 000 001' }, excluded);
  assert.equal(m1.reason, PLATFORM_AGENT_DUPLICATE_REASON);
  assert.equal(m1.matched_phone, '700000001');

  const m2 = platformAgentPhoneExclusionMatch({
    extra_fields: { poster_bio_phone: '0700-000-002' },
  }, excluded);
  assert.equal(m2.reason, PLATFORM_AGENT_DUPLICATE_REASON);
  assert.equal(m2.matched_phone, '700000002');

  assert.equal(platformAgentPhoneExclusionMatch({ phone: '0700000099' }, excluded), null);
  assert.equal(platformAgentPhoneExclusionMatch({ phone: '0700000001' }, new Set()), null);
});

test('loadPlatformAgentExcludedPhones queries only approved & real removed/suspended platform agents', async () => {
  let capturedSql = '';
  const fakeDb = {
    async query(sql) {
      capturedSql = String(sql);
      return { rows: [{ norm9: '700000001' }, { norm9: '700000002' }] };
    },
  };
  const set = await loadPlatformAgentExcludedPhones(fakeDb);
  assert.equal(set.has('700000001'), true);
  assert.equal(set.has('700000002'), true);
  assert.match(capturedSql, /a.status = 'approved'/);
  assert.match(capturedSql, /Has not paid yet%/);
  assert.doesNotMatch(capturedSql, /Said not interested/i);
  assert.ok(PLATFORM_AGENT_FO_EXCLUSION_SQL.includes("a.status = 'approved'"));
});

test('hideFoundOnlineDuplicatesForPhones hides Found Online properties and suspends imported short-stays without touching agents', async () => {
  const queries = [];
  const fakeDb = {
    async query(sql, params) {
      queries.push({ sql: String(sql), params });
      if (String(sql).includes('UPDATE public.properties')) {
        return { rows: [{ id: '11111111-1111-4111-8111-111111111111' }] };
      }
      if (String(sql).includes('UPDATE public.st_listing')) {
        return { rows: [{ id: '22222222-2222-4222-8222-222222222222', reference: 'ST-999999' }] };
      }
      return { rows: [] };
    },
  };

  const out = await hideFoundOnlineDuplicatesForPhones(fakeDb, ['+256 700 000 001', '0700000001']);
  assert.equal(out.hiddenProperties, 1);
  assert.equal(out.suspendedShortStays, 1);
  assert.deepEqual(out.shortStayReferences, ['ST-999999']);
  assert.equal(queries.length, 2);
  assert.deepEqual(queries[0].params[0], ['700000001']);
  assert.equal(queries[0].params[1], PLATFORM_AGENT_DUPLICATE_REASON);
  assert.ok(queries.every((q) => !q.sql.includes('UPDATE public.agents') && !q.sql.includes('call_blocks')));
});

test('insertFoundOnlineShortStayListing skips when host phone belongs to a platform agent', async () => {
  let insertAttempted = false;
  const fakeClient = {
    async query(sql) {
      if (String(sql).includes('FROM public.agents')) {
        return { rows: [{ norm9: '700000003' }] };
      }
      if (String(sql).includes('INSERT INTO st_listing')) {
        insertAttempted = true;
      }
      return { rows: [] };
    },
  };
  const result = await insertFoundOnlineShortStayListing(
    fakeClient,
    {
      title: 'Furnished apartment in Ntinda',
      district: 'Kampala',
      area: 'Ntinda',
      price: 150000,
      sourceUrl: 'https://www.tiktok.com/@example/video/123456',
      phone: '+256 700 000 003',
    },
    { name: 'Example Host', phone: '0700000003' }
  );
  assert.equal(result.skipped, true);
  assert.equal(result.reason, PLATFORM_AGENT_DUPLICATE_REASON);
  assert.equal(insertAttempted, false);
});

test('importExactSocialSourcePosts and queueFoundOnlineSourcePostListings skip platform agent phones', async () => {
  const fakeDb = {
    async query(sql) {
      if (String(sql).includes('FROM public.agents')) {
        return { rows: [{ norm9: '700000004' }] };
      }
      return { rows: [] };
    },
  };

  const imported = await importExactSocialSourcePosts({
    db: fakeDb,
    posts: [{
      post_url: 'https://www.tiktok.com/@example/video/987654',
      contact_phone: '0700000004',
    }],
    dryRun: true,
  });
  assert.equal(imported.blocked_social_source_count, 1);
  assert.equal(imported.blocked_social_source_records[0].reason, PLATFORM_AGENT_DUPLICATE_REASON);

  const queued = await queueFoundOnlineSourcePostListings({
    db: fakeDb,
    posts: [{
      title: '3 bedroom house in Kira',
      district: 'Wakiso',
      area: 'Kira',
      price: 350000000,
      listing_type: 'sale',
      source_url: 'https://www.youtube.com/watch?v=abcdefghijk',
      contact_phone: '+256700000004',
    }],
    dryRun: true,
  });
  assert.equal(queued.blocked_social_source_count, 1);
  assert.equal(queued.blocked_social_source_records[0].blocked_social_source.reason, PLATFORM_AGENT_DUPLICATE_REASON);
});

test('migration contains zero PII and never modifies agents or call_blocks', () => {
  const migDir = path.join(root, 'db', 'migrations');
  const migFile = fs.readdirSync(migDir).find((f) => f.includes('hide_found_online_duplicates_of_platform_agents'));
  assert.ok(migFile, 'migration file must exist');
  const sql = fs.readFileSync(path.join(migDir, migFile), 'utf8');
  assert.match(sql, /UPDATE public.properties/);
  assert.match(sql, /UPDATE public.st_listing/);
  assert.match(sql, /duplicate_of_platform_agent/);
  assert.doesNotMatch(sql, /256d{9}|07d{8}/);
  assert.doesNotMatch(sql, /UPDATEs+(?:public.)?agents/i);
  assert.doesNotMatch(sql, /(?:INSERT|UPDATE|DELETE)[^;]*\bcall_blocks\b/i);
});
