'use strict';

/**
 * 19 Dec 2026, 20:00 in Kampala. Zam sent an agent's five adverts through
 * Agent 007: land in Mengo, apartments in Bulenga, a commercial property in
 * Kabuusu and two blocks in Munyonyo. All five were live already: the agent
 * had sent them himself that morning, and Zam forwarded the same photos and
 * videos. Nothing was lost, but the last message said:
 *
 *   "Batch checked — 4 properties are already in staff review … Status: sent
 *   for review — pending moderator approval, not live. ID still outstanding
 *   for … the ID must be received and verified before approval."
 *
 * Five, not four; live, not in review; none of them named; and an approved
 * agent's listings do not wait for his ID. And had any photo been new (his
 * Kabuusu listing has only a video too unclear to show), it would have been
 * dropped: only a listing still in review took more photos.
 *
 * No name, number or listing here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../config/database');
const route = require('../routes/whatsapp').__test;
const desk = require('../services/leadDeskService');
const handoff = require('../services/leadHandoffService');

const routeSource = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');

const STAFF_PHONE = '256700000403';
const AGENT = { id: '00000000-0000-4000-8000-000000000650', full_name: 'Kato Joseph', whatsapp: '+256700000650', status: 'approved' };
const LIVE = [
  ['10000001', 'ONE ACRE AND 15 DECIMALS FOR SALE AT MENGO'],
  ['10000002', 'GOOD DEAL APARTMENT ON QUICK SALE, Bulenga'],
  ['10000003', 'COMMERCIAL PROPERTY FOR SALE AT KABUUSU'],
  ['10000004', 'Apartment for sale in Munyonyo, 25 units'],
  ['10000005', 'Apartment for sale in Munyonyo, 27 units']
].map(([code, label]) => ({ id: `${code}-0000-4000-8000-000000000000`, ref: code.toUpperCase(), status: 'approved', label }));

function withEnv(values, run) {
  const previous = {};
  for (const [key, value] of Object.entries(values)) {
    previous[key] = process.env[key];
    process.env[key] = value;
  }
  return Promise.resolve(run()).finally(() => {
    for (const [key, old] of Object.entries(previous)) {
      if (old === undefined) delete process.env[key];
      else process.env[key] = old;
    }
  });
}

function withDb(handler, run) {
  const saved = { query: db.query, getClient: db.getClient };
  const calls = [];
  const query = async (sql, params = []) => {
    calls.push({ sql: String(sql), params });
    return (await handler(String(sql), params)) || { rows: [], rowCount: 0 };
  };
  db.query = query;
  db.getClient = async () => ({ query, release() {} });
  return Promise.resolve(run(calls)).finally(() => { db.query = saved.query; db.getClient = saved.getClient; });
}

async function complete(sessionData, { idOnFile = false } = {}) {
  return withEnv({ WHATSAPP_EMPLOYEE_INTAKE_NUMBERS: STAFF_PHONE }, () => withDb((sql) => {
    if (/AS on_file FROM agents a/.test(sql)) return { rows: [{ on_file: idOnFile }] };
    return null;
  }, () => route.handleEmployeeWhatsappIntake({
    phone: STAFF_PHONE,
    body: 'complete',
    runtime: {},
    session: {
      current_step: 'employee_property_media',
      session_data: {
        employee_role: 'agent',
        property_batch_mode: 'multiple',
        agent: AGENT,
        property_ids: [],
        total_media_count: 0,
        properties_failed_count: 0,
        ...sessionData
      }
    }
  })));
}

test('a batch of five adverts already live says so, names each one, and counts all five', async () => {
  // As it was: the count missed one of the five.
  const reply = await complete({ properties_shared_count: 4, properties_duplicate_count: 4, employee_batch_duplicates: LIVE });
  assert.strictEqual(reply.batchComplete, true);
  const message = reply.message;
  assert.ok(message.startsWith('✅ *Batch checked — nothing new to save: all 5 are already live*'), message);
  assert.match(message, /Properties received: 5\n/);
  assert.match(message, /Newly sent to staff review: 0\n/);
  assert.match(message, /Already on makaug \(copies skipped\): 5\n/);
  for (const listing of LIVE) {
    assert.ok(message.includes(`• "${listing.label}" — already live (ref ${listing.ref})`), listing.label);
  }
  assert.match(message, /Status: nothing new was sent for review\./);
  assert.doesNotMatch(message, /already in staff review|pending moderator approval|Total confirmed/);
});

test('an agent with no ID on file is told what an ID is for, not that the listings wait for it', async () => {
  const without = (await complete({ properties_shared_count: 5, properties_duplicate_count: 5, employee_batch_duplicates: LIVE })).message;
  assert.match(without, /🪪 \*No ID on file for Kato Joseph yet\.\* It doesn't hold up the listings: it gives their makaug page the Verified tick\./);
  assert.match(without, /They can send a photo of their ID to this WhatsApp number themselves, and only King sees it\./);
  assert.doesNotMatch(without, /must be received and verified before approval|ID still outstanding/);

  const withId = (await complete({ properties_shared_count: 5, properties_duplicate_count: 5, employee_batch_duplicates: LIVE }, { idOnFile: true })).message;
  assert.doesNotMatch(withId, /🪪/, 'an agent with an ID on file hears nothing about it');

  // A private owner's batch keeps its line: their ID was asked for at the start.
  const owner = await route.employeeBatchIdentityLine({ customer_details: { fullName: 'An Owner' } }, 'An Owner');
  assert.match(owner, /ID still outstanding for An Owner/);
});

test('a batch with something new and something live says both, and only the new is pending', async () => {
  const summary = route.foundOnMakaugSummary({ employee_batch_duplicates: [LIVE[0], { ...LIVE[1], status: 'pending' }] }, { duplicatesSkipped: 1 });
  assert.strictEqual(summary.count, 2);
  assert.strictEqual(summary.where, 'already on makaug');
  assert.deepStrictEqual(summary.lines, [
    `• "${LIVE[0].label}" — already live (ref ${LIVE[0].ref})`,
    `• "${LIVE[1].label}" — already in staff review (ref ${LIVE[1].ref})`
  ]);
  assert.strictEqual(route.foundOnMakaugSummary({}, { duplicatesSkipped: 3 }).where, 'already on makaug', 'counted but not named: no guess');
  assert.match(routeSource, /const statusLine = batchCounts\.propertiesSetUp > 0\n\s+\? 'Status: sent for review — pending moderator approval, not live\.'/);
});

// ── Photos for a live listing ───────────────────────────────────────────────

const sha = (n) => String(n).repeat(64).slice(0, 64);
const LISTING = {
  id: '00000000-0000-4000-8000-0000000000ab',
  title: 'Commercial property in Kabuusu',
  inquiry_reference: 'MK-20261219-000AB',
  agent_id: AGENT.id,
  phone_digits: '256700000650',
  image_count: 0,
  extra_fields: { media_sha256: [sha('a')], video_urls: ['https://media.example/old.mp4'], media_hash_by_url: { 'https://media.example/old.mp4': sha('a') } }
};

async function topUp(storedMedia, { status = 'approved', claimed = [], listing = LISTING } = {}) {
  const sent = [];
  const saved = { recipients: desk.teamRecipientsNow, deliver: handoff.deliverWhatsapp };
  desk.teamRecipientsNow = async () => ['+256700000001'];
  handoff.deliverWhatsapp = async (args) => { sent.push(args); return { ok: true }; };
  const data = { agent: AGENT, employee_batch_duplicates: [{ id: LISTING.id, ref: '00000000', status, label: 'Kabuusu' }] };
  try {
    const outcome = await withDb((sql, params) => {
      if (/FROM properties p\s+WHERE p\.id = \$1 AND p\.status = 'approved'/.test(sql)) return { rows: status === 'approved' ? [listing] : [] };
      if (/jsonb_array_elements_text\(extra_fields -> 'media_sha256'\)/.test(sql)) {
        return { rows: claimed.filter((hash) => params[1].includes(hash)).map((hash) => ({ id: 'other', title: 'Another listing', inquiry_reference: '', sha256: hash })) };
      }
      if (/FOR UPDATE/.test(sql)) return { rows: [{ id: LISTING.id }] };
      return null;
    }, async (calls) => ({
      added: await route.topUpLiveDuplicate({ data, existing: { id: LISTING.id, status }, storedMedia, inboundMessageId: 'wamid.1', phone: STAFF_PHONE }),
      calls
    }));
    return { ...outcome, data, sent };
  } finally {
    desk.teamRecipientsNow = saved.recipients;
    handoff.deliverWhatsapp = saved.deliver;
  }
}

test('new photos for a live listing go on it, copies are left out, and the team is told', async () => {
  const media = [
    { url: 'https://media.example/copy.jpg', sha256: sha('a'), kind: 'image', publicEligible: true },
    { url: 'https://media.example/new.jpg', sha256: sha('b'), kind: 'image', publicEligible: true },
    { url: 'https://media.example/elsewhere.jpg', sha256: sha('c'), kind: 'image', publicEligible: true },
    { url: 'https://media.example/new.mp4', sha256: sha('d'), kind: 'video' },
    { url: 'https://media.example/unknown.jpg', sha256: '', kind: 'image', publicEligible: true },
    { url: 'https://media.example/id.jpg', sha256: sha('e'), kind: 'image', publicEligible: false, evidenceOnly: true }
  ];
  const { added, calls, data, sent } = await topUp(media, { claimed: [sha('c')] });
  assert.strictEqual(added.attached, 2);
  assert.strictEqual(added.images, 1);
  assert.strictEqual(added.videos, 1);

  const inserted = calls.filter((call) => /INSERT INTO property_images/.test(call.sql));
  assert.strictEqual(inserted.length, 1);
  assert.deepStrictEqual(inserted[0].params.slice(0, 4), [LISTING.id, 'https://media.example/new.jpg', true, 0], 'the first photo of a listing with none is its cover');
  const update = calls.find((call) => /UPDATE properties/.test(call.sql) && /status = 'approved'/.test(call.sql));
  const patch = JSON.parse(update.params[1]);
  assert.deepStrictEqual(patch.media_sha256, [sha('a'), sha('b'), sha('d')]);
  assert.deepStrictEqual(patch.video_urls, ['https://media.example/old.mp4', 'https://media.example/new.mp4']);
  assert.strictEqual(patch.public_image_count, 1);
  assert.strictEqual(patch.primary_image_url, 'https://media.example/new.jpg');
  assert.ok(calls.some((call) => /whatsapp_media_added_to_live_listing/.test(call.sql)), 'the change is on the listing\'s record');
  assert.ok(calls.some((call) => /COMMIT/.test(call.sql)));
  assert.ok(!calls.some((call) => /status\s*=\s*'pending'/.test(call.sql) && /UPDATE properties/.test(call.sql)), 'the listing stays live');

  assert.strictEqual(data.total_media_count, 2);
  assert.deepStrictEqual(route.employeeBatchDuplicateLines(data), ['• "Kabuusu" — already live (ref 00000000); 2 new photos/videos added to it']);

  assert.strictEqual(sent.length, 1);
  assert.match(sent[0].body, /📸 \*1 new photo and 1 new video on a live listing:\* Commercial property in Kabuusu \(MK-20261219-000AB\)/);
  assert.match(sent[0].body, /Please check them: makaug\.com\/p\/00000000/);
  assert.strictEqual(sent[0].kind, 'live_listing_media_added');
});

test('copies only, or a listing that is not live: nothing is added and nobody is told', async () => {
  const copies = await topUp([{ url: 'https://media.example/copy.jpg', sha256: sha('a'), kind: 'image', publicEligible: true }]);
  assert.strictEqual(copies.added, null);
  assert.strictEqual(copies.sent.length, 0);
  assert.ok(!copies.calls.some((call) => /INSERT INTO property_images/.test(call.sql)));

  const pending = await topUp([{ url: 'https://media.example/new.jpg', sha256: sha('b'), kind: 'image', publicEligible: true }], { status: 'pending' });
  assert.strictEqual(pending.added, null, 'a listing still in review keeps its own path');
  assert.strictEqual(pending.sent.length, 0);

  // A shared video can match another agent's listing: their gallery is left alone.
  const theirs = await topUp([{ url: 'https://media.example/new.jpg', sha256: sha('b'), kind: 'image', publicEligible: true }],
    { listing: { ...LISTING, agent_id: '00000000-0000-4000-8000-000000000999', phone_digits: '256700000999' } });
  assert.strictEqual(theirs.added, null);
  assert.ok(!theirs.calls.some((call) => /INSERT INTO property_images/.test(call.sql)));
  assert.strictEqual(theirs.sent.length, 0);
});

test('every way a live listing\'s photos arrive leads to it', () => {
  // At COMPLETE, a description and its photos that match a live listing.
  assert.match(routeSource, /\} else if \(String\(duplicate\.status\) === 'approved' && storedMedia\.length\) \{\n\s+\/\/ Live already: its new photos go on it, and the team is told \(19 Dec 2026\)\.\n\s+await topUpLiveDuplicate\(\{ data, existing: duplicate, storedMedia, inboundMessageId, phone \}\);/);
  // A photo with the words of a live listing, from staff or from the agent.
  assert.match(routeSource, /if \(String\(existingProperty\.status\) === 'approved' && candidates\.length\) \{\n\s+const fresh = await storeEmployeeMedia\(candidates/);
  assert.match(routeSource, /📸 Thank you, I've added \$\{liveListingMediaWords\(liveTopUp\)\} to your live listing/);
  // The photos after a live duplicate in a one-property batch.
  assert.match(routeSource, /if \(String\(data\.employee_after_duplicate\.status\) === 'approved' && candidates\.length\) \{/);
  assert.match(route.employeeOnePropertyDuplicateMessage({ id: LISTING.id, status: 'approved' }, { attached: 2, images: 2, videos: 0 }),
    /^Duplicate property found — 00000000 is already live\. Nothing was added twice\. 2 new photos went on it, and the team will check them\./);
  assert.match(route.employeeOnePropertyDuplicateMessage({ id: LISTING.id, status: 'pending' }), /won't be added either/);
});
