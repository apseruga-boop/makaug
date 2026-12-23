'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const roster = require('../services/staffPosterRosterService');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const WEBSITE_OWNER = {
  id: '00000000-0000-4000-8000-000000000001',
  title: 'Plot for sale in Matugga',
  inquiry_reference: 'MK-TEST-WEBSITE-1',
  lister_name: 'Amina Tesfaye',
  lister_phone: '+256700000364',
  lister_email: 'amina@example.com',
  listed_via: 'website',
  source: 'website',
  status: 'rejected',
  moderation_reason: 'Please confirm the exact location'
};

test('website, WhatsApp, staff-added and found-online listings are classified apart', () => {
  assert.equal(roster.classifyListingChannel(WEBSITE_OWNER), 'website');
  assert.equal(roster.classifyListingChannel({ listed_via: 'online', source: 'owner' }), 'website');
  assert.equal(roster.classifyListingChannel({ listed_via: 'broker_dashboard', source: 'broker_dashboard' }), 'website');
  assert.equal(roster.classifyListingChannel({ listed_via: 'whatsapp', source: 'whatsapp_employee_intake' }), 'whatsapp');
  assert.equal(roster.classifyListingChannel({ listed_via: 'admin_direct_agent_onboarding', source: 'direct_agent_whatsapp' }), 'staff_added');
  assert.equal(roster.classifyListingChannel({ listed_via: 'found_online', source: 'found_online_property_source_v1' }), 'found_online');
  assert.equal(roster.isWebsiteSelfPost(WEBSITE_OWNER), true);
  assert.equal(roster.isWebsiteSelfPost({ listed_via: 'found_online', source: 'found_online_property_source_v1' }), false);
});

test('follow-up drafts exist in all 9 site languages and greet the person warmly', () => {
  assert.deepEqual(roster.LANGS, ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']);
  const texts = roster.followUpTexts({
    name: 'Amina Tesfaye',
    reason: 'Please confirm the exact location',
    status: 'rejected',
    title: 'Plot for sale in Matugga',
    language: 'en'
  });
  assert.match(texts.text, /^Hi Amina, how are you doing\? Hope you're well!/);
  assert.match(texts.text, /makaug\.com/);
  assert.doesNotMatch(texts.text, /MakaUG/);
  assert.match(texts.text, /Please confirm the exact location/);
  for (const lang of roster.LANGS) {
    assert.ok(texts.texts[lang] && texts.texts[lang].length > 40, `draft in ${lang}`);
    assert.match(texts.texts[lang], /makaug\.com/);
  }
});

test('phones are masked to the last 3 digits and emails are masked', () => {
  assert.equal(roster.personKeyOf(WEBSITE_OWNER), 'p:700000364');
  assert.equal(roster.maskEmail('amina@example.com'), 'a•••@example.com');
  const { maskPhoneLast3 } = require('../utils/ugPhone');
  assert.equal(maskPhoneLast3(WEBSITE_OWNER.lister_phone), '+256•••364');
});

test('removing a website listing writes a draft and never queues WhatsApp', async () => {
  const calls = [];
  const db = {
    async query(sql, params) {
      calls.push({ sql: String(sql), params });
      return { rows: [{ id: 'draft-1', channel: 'email', type: 'listing_removed_followup', status: 'draft' }] };
    }
  };
  const result = await roster.recordRemovalFollowUpDraft(db, {
    listing: WEBSITE_OWNER,
    status: 'rejected',
    reason: WEBSITE_OWNER.moderation_reason
  });
  assert.equal(result.drafted, true);
  assert.equal(result.channels.whatsapp, 'proposed_not_sent');
  assert.equal(result.channels.email, 'drafted');
  assert.ok(calls.every((c) => /listing_removed_followup/.test(c.sql) && /'draft'/.test(c.sql)));
  assert.ok(!calls.some((c) => /outbound_message_queue|whatsapp_messages/.test(c.sql)));
  assert.match(result.proposed.text, /Hope you're well!/);
});

test('found-online and WhatsApp intake listings do not get a silent website follow-up draft', async () => {
  const db = { async query() { throw new Error('should not write'); } };
  const found = await roster.recordRemovalFollowUpDraft(db, {
    listing: { ...WEBSITE_OWNER, listed_via: 'found_online', source: 'found_online_property_source_v1' },
    status: 'rejected'
  });
  assert.equal(found.skipped, 'not_website_self_post');
  const wa = await roster.recordRemovalFollowUpDraft(db, {
    listing: { ...WEBSITE_OWNER, listed_via: 'whatsapp', source: 'whatsapp_employee_intake' },
    status: 'rejected'
  });
  assert.equal(wa.skipped, 'not_website_self_post');
});

test('King Agents & owners has a Posted on website chip and the tab is allowed', () => {
  const desk = read('assets/king-desk.js');
  const app = read('assets/makaug-app.js');
  const html = read('index.html');
  const routes = read('routes/adminAgentManager.js');
  const hook = read('services/listingModerationService.js');
  assert.match(desk, /\['Posted on website', 'posters', null\]/);
  assert.match(app, /"posters"/);
  assert.match(html, /data-admin-tab-panel="posters"/);
  assert.match(html, /data-staff-tools-tab="posters"/);
  assert.match(html, /king-posters\.js/);
  assert.match(routes, /registerPosterRosterRoutes/);
  assert.match(hook, /recordRemovalFollowUpDraft/);
  assert.match(hook, /WhatsApp is proposed, never sent here/);
  const ui = read('assets/king-posters.js');
  assert.match(ui, /Needs follow-up: listing was removed/);
  assert.match(ui, /phone_masked/);
});

test('listPosters asks the database for website posters by default and can filter to follow-up only', async () => {
  const calls = [];
  const db = {
    async query(sql, params) {
      calls.push({ sql: String(sql), params });
      if (/follow_up_total/.test(sql) || /count\(\*\)::int AS total/i.test(sql)) {
        return { rows: [{ total: 1, follow_up_total: 1 }] };
      }
      return {
        rows: [{
          person_key: 'p:700000364',
          display_name: 'Amina Tesfaye',
          lister_phone: '+256700000364',
          lister_email: 'amina@example.com',
          channels: ['website'],
          primary_channel: 'website',
          listings_count: 1,
          status_counts: { approved: 0, pending: 0, rejected: 1, hidden: 0, deleted: 0, other: 0 },
          last_activity_at: '2026-12-01T12:00:00Z',
          last_posted_at: '2026-11-20T09:00:00Z',
          payment_status: 'unpaid',
          pay_links_sent: 0,
          pay_links_opened: 0,
          last_contact_at: null,
          last_contact_kind: null,
          needs_follow_up: true,
          follow_up_reason: 'removed',
          removal_reason: 'Please confirm the exact location'
        }]
      };
    }
  };
  const result = await roster.listPosters(db, { channel: 'website', follow_up: '1' });
  assert.equal(result.data.length, 1);
  assert.equal(result.data[0].phone_masked, '+256•••364');
  assert.equal(result.data[0].email, 'a•••@example.com');
  assert.equal(result.data[0].needs_follow_up, true);
  assert.equal(result.data[0].dial_url, 'tel:+256700000364');
  assert.doesNotMatch(result.data[0].phone_masked, /700000364/);
  assert.ok(calls[0].sql.includes("classified.channel = $1"));
  assert.equal(calls[0].params[0], 'website');
  assert.match(calls[0].sql, /needs_follow_up = TRUE/);
});
