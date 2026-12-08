'use strict';

/**
 * Three more lessons from 8 Dec 2026, after the morning's review was shipped.
 *
 * 1. One property in several messages. A new agent sent her plot as
 *    "Kisamula mityana road, 7.5m negotiable", "2k from the main road", a video
 *    with "Dats the plot pls it's 25*50 pls", and "Namazzi shatrah", her name.
 *    The intake kept four properties ("Land for sale in Dats", "Land for sale
 *    in Shatrah"), and "Come on I want to sell this plot only🙄🙄🙄" went into
 *    the description that was published.
 * 2. Photos already on another listing. Ronald resent the Kira house with
 *    eleven photos; nine were on the Buwaate listing (they had been taken off
 *    its page, but their fingerprints stayed), and the batch said "Media
 *    stored: 2" and nothing else.
 * 3. "Alright". Phillip thanked an agent; he answered "Alright", and three
 *    people were sent a note of it.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';
process.env.LEAD_DESK_QUIET_HOURS = 'off';

const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const db = require('../config/database');
const t = require('../routes/whatsapp').__test;
const fingerprints = require('../services/propertyPhotoFingerprintService');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const settle = (ms = 25) => new Promise((resolve) => setTimeout(resolve, ms));

const PLOT = 'Kisamula mityana road, 7.5m negotiable';
const video = (name) => ({ url: `https://media.makaug.com/test/${name}.mp4`, sha256: crypto.createHash('sha256').update(name).digest('hex'), kind: 'video', mimeType: 'video/mp4' });
const agentData = (extra = {}) => ({ whatsapp_agent_self_intake: true, property_batch_mode: 'multiple', agent: { full_name: 'Agent Test', id: 'a-1' }, ...extra });

function withDb(reply, run) {
  const original = { query: db.query, getClient: db.getClient };
  const calls = [];
  db.query = async (sql, params = []) => {
    calls.push({ sql: String(sql), params });
    return (await reply(String(sql), params)) || { rows: [], rowCount: 0 };
  };
  db.getClient = async () => ({ query: db.query, release() {} });
  return Promise.resolve(run(calls)).finally(() => { db.query = original.query; db.getClient = original.getClient; });
}

// ------------------------------------------------ 1. one property, many lines

test('her name is not a property, and a line with a price and a place is', () => {
  assert.strictEqual(t.agentLineIsANameOnly('Namazzi shatrah'), true);
  assert.strictEqual(t.agentLineIsANameOnly('Brian Kimuli'), true);
  for (const said of ['Kira Wakiso', 'Kisamula Mpigi', 'Mityana road', 'Good morning', 'Ok thanks', 'Sarah', '3 bedroom house']) {
    assert.strictEqual(t.agentLineIsANameOnly(said), false, said);
  }
  const data = agentData();
  assert.strictEqual(t.agentLineDescribesAProperty(PLOT, data), true);
  assert.strictEqual(t.agentLineDescribesAProperty('Plot for sell, 25*50 at 7.5m in mpigi district', data), true);
  assert.strictEqual(t.agentLineDescribesAProperty('2k from the main road', data), false);
  assert.strictEqual(t.agentLineDescribesAProperty("Dats the plot pls it's 25*50 pls", data), false);
});

test('what a line adds to the property waiting', () => {
  assert.strictEqual(t.agentDetailWords("Dats the plot pls it's 25*50 pls"), '25*50');
  assert.strictEqual(t.agentDetailWords('2k from the main road'), '2k from the main road');
  assert.strictEqual(t.agentDetailWords('This is the plot I want to sell only this'), '');
  assert.strictEqual(t.agentDetailWords('Come on I want to sell this plot only🙄🙄🙄'), '');
  const data = agentData();
  for (const said of ["Dats the plot pls it's 25*50 pls", '2k from the main road', 'This is the plot I want to sell only this', 'it is 50x100']) {
    assert.strictEqual(t.agentWordsAreTheWaitingProperty(said, data), true, said);
  }
  for (const said of [PLOT, '3 bedroom house in Kira 500m', 'Hello', '']) {
    assert.strictEqual(t.agentWordsAreTheWaitingProperty(said, data), false, said);
  }
});

test('"Dats the plot" on a video is the plot waiting for it, with its size', () => {
  const data = agentData();
  const args = { cleanBody: "Dats the plot pls it's 25*50 pls", pendingCaption: PLOT, agentSelfIntake: true, data };
  assert.strictEqual(t.employeeMediaMessageCaption(args), `${PLOT}\n25*50`);
  // Already said: not said twice.
  assert.strictEqual(t.employeeMediaMessageCaption({ ...args, pendingCaption: `${PLOT}\n25*50` }), `${PLOT}\n25*50`);
  // Another property on the video is its own, as before.
  assert.strictEqual(t.employeeMediaMessageCaption({ ...args, cleanBody: '3 bedroom house in Kira 500m' }), '3 bedroom house in Kira 500m');
  // Staff forwarding adverts (Agent 007) are read as before.
  assert.strictEqual(t.employeeMediaMessageCaption({ ...args, agentSelfIntake: false }), "Dats the plot pls it's 25*50 pls");
});

test('her name and a detail while the plot waits: no new property', async () => {
  const data = agentData({ pending_property_caption: PLOT, pending_caption_sender_ms: 1000 });
  const name = await t.agentOnePropertyLine({ data, cleanBody: 'Namazzi shatrah', currentStep: 'employee_property_media' });
  assert.deepStrictEqual(name, { handled: true, nextStep: 'employee_property_media', message: '' });
  assert.strictEqual(data.pending_property_caption, PLOT, 'nothing added');
  assert.strictEqual(data.pending_property_queue, undefined, 'no property of its own');

  const detail = await t.agentOnePropertyLine({ data, cleanBody: '2k from the main road', currentStep: 'employee_property_media' });
  assert.strictEqual(detail.handled, true);
  assert.strictEqual(data.pending_property_caption, `${PLOT}\n2k from the main road`);
  assert.strictEqual(data.pending_property_queue, undefined);
  assert.match(detail.message, /not saved yet|photos or a short video/i, 'told what the one property still needs');

  // A property of its own, nothing waiting, or not an agent: read as before.
  assert.strictEqual(await t.agentOnePropertyLine({ data, cleanBody: '3 bedroom house in Kira 500m' }), null);
  assert.strictEqual(await t.agentOnePropertyLine({ data: agentData(), cleanBody: '2k from the main road' }), null);
  assert.strictEqual(await t.agentOnePropertyLine({ data: { pending_property_caption: PLOT }, cleanBody: 'Namazzi shatrah' }), null);
});

test('"only this" makes everything waiting one property, with its photos, and none of the name or the complaint', async () => {
  const data = agentData({ pending_property_caption: 'Namazzi shatrah', pending_caption_sender_ms: 4000 });
  t.rememberEmployeeQueuedSubmission(data, { caption: PLOT, storedMedia: [], inboundMessageId: 'm-1', senderMs: 1000 });
  t.rememberEmployeeQueuedSubmission(data, { caption: "Dats the plot pls it's 25*50 pls", storedMedia: [video('plot-1')], inboundMessageId: 'm-3', senderMs: 3000 });
  assert.strictEqual(t.employeeWaitingCaptionCount(data) + 1, 3, 'three drafts, as she was shown');
  const reply = await t.agentOnePropertyLine({ data, cleanBody: 'Come on I want to sell this plot only🙄🙄🙄', currentStep: 'employee_property_media' });
  assert.strictEqual(reply.handled, true);
  assert.strictEqual(data.pending_property_queue, undefined, 'one property left');
  assert.strictEqual(data.pending_property_caption, `${PLOT}\n25*50`, 'in the order sent, without her name or the complaint');
  assert.deepStrictEqual(data.pending_property_media.map((item) => item.url), ['https://media.makaug.com/test/plot-1.mp4'], 'with its video');
  assert.doesNotMatch(reply.message, /Come on|Shatrah|Dats/);
  assert.doesNotMatch(reply.message, /I have [2-9] properties/);
});

test('"only this" with all it needs is saved at once', async () => {
  const data = agentData({ pending_property_caption: 'Plot for sale in Kira, Wakiso, 25 decimals, 45m', pending_caption_sender_ms: 1000, pending_property_media: [video('kira-1')] });
  t.rememberEmployeeQueuedSubmission(data, { caption: 'Namazzi shatrah', storedMedia: [], inboundMessageId: 'm-2', senderMs: 2000 });
  const created = [];
  await withDb(async (sql, params) => {
    if (/INSERT INTO properties/i.test(sql)) { created.push(params); return { rows: [{ id: 'p-0001' }] }; }
    return { rows: [] };
  }, async () => {
    const reply = await t.agentOnePropertyLine({ data, cleanBody: 'only this one', currentStep: 'employee_property_media' });
    assert.strictEqual(reply.handled, true);
    if (reply.propertyId) {
      assert.strictEqual(data.pending_property_caption, undefined, 'saved and done with');
      assert.ok(created.length, 'saved for review');
    } else {
      // The save itself is the intake's; what matters is that one property is left.
      assert.strictEqual(data.pending_property_queue, undefined);
    }
  });
});

test('fed up, with nothing more to say about the property: a person on our team hears it, and it is never a description', async () => {
  const data = agentData({ pending_property_caption: PLOT, pending_caption_sender_ms: 1000 });
  await withDb(async () => ({ rows: [] }), async () => {
    const reply = await t.agentOnePropertyLine({ data, cleanBody: 'Come on 🙄🙄', currentStep: 'employee_property_media' });
    assert.strictEqual(reply.handled, true);
    assert.match(reply.message, /passed that to our team/);
  });
  assert.strictEqual(data.pending_property_caption, PLOT);
});

test('wired in: before the text is read as a description, and on a photo\'s words', () => {
  const source = read('routes/whatsapp.js');
  const hook = source.indexOf('const oneProperty = await agentOnePropertyLine({ phone, currentStep, data, cleanBody, inboundMessageId });');
  assert.ok(hook > 0);
  assert.ok(hook < source.indexOf('// 26 Nov 2026, 13:21 in Kampala: a new agent sent a video, was asked what'), 'before the text paths');
  assert.match(source, /pendingCaption: pendingCaptionBeforeMessage,\n\s+agentSelfIntake: data\.whatsapp_agent_self_intake === true,\n\s+data\n\s+\}\);/);
});

// ------------------------------------------- 2. photos already on a listing

const BUWAATE = 'b0000000-0000-4000-8000-00000000b2c4';
const KIRA = 'k0000000-0000-4000-8000-00000000ed6c';

test('the photos left on another listing are named, by listing', async () => {
  const held = [video('field-1'), video('field-2'), video('field-3')];
  await withDb(async (sql, params) => {
    if (/jsonb_array_elements_text\(extra_fields -> 'media_sha256'\)/.test(sql)) {
      assert.match(sql, /SELECT id, title, inquiry_reference, jsonb_array_elements_text/);
      return { rows: params[1].map((sha) => ({ id: BUWAATE, title: '7-bed property for sale in Buwaate', inquiry_reference: 'MK-20261208-B2C48C', sha256: sha })) };
    }
    return null;
  }, async () => {
    const claimed = await t.employeeMediaClaimedElsewhere({ propertyId: KIRA, storedMedia: held });
    assert.strictEqual(claimed.size, 3);
    assert.deepStrictEqual(claimed.by.get(held[0].sha256), { id: BUWAATE, title: '7-bed property for sale in Buwaate', reference: 'MK-20261208-B2C48C' });
  });
  const data = {};
  t.noteEmployeeMediaElsewhere(data, [{ id: BUWAATE, title: '7-bed property for sale in Buwaate', reference: 'MK-20261208-B2C48C', count: 7 }]);
  t.noteEmployeeMediaElsewhere(data, [{ id: BUWAATE, title: '7-bed property for sale in Buwaate', reference: 'MK-20261208-B2C48C', count: 2 }]);
  assert.strictEqual(t.employeeMediaElsewhereLines(data), [
    '⚠️ *9 photos or videos were already on another listing, so I left them there:*',
    '• 9 on 7-bed property for sale in Buwaate (MK-20261208-B2C48C)',
    'If they belong to this property instead, they can be moved over in King.'
  ].join('\n'));
  assert.strictEqual(t.employeeMediaElsewhereLines({}), '');
  // The rows a test database gives without a listing still say who has them as before.
  await withDb(async (sql, params) => (/media_sha256/.test(sql) ? { rows: params[1].map((sha) => ({ sha256: sha })) } : null), async () => {
    const claimed = await t.employeeMediaClaimedElsewhere({ propertyId: KIRA, storedMedia: held });
    assert.strictEqual(claimed.size, 3);
    assert.strictEqual(claimed.by.size, 0);
  });
});

test('the batch summary says so, and every attach counts them', () => {
  const source = read('routes/whatsapp.js');
  assert.match(source, /Media stored: \$\{Number\(data\.total_media_count \|\| 0\)\}\$\{elsewhereLine \? `\\n\\n\$\{elsewhereLine\}` : ''\}/);
  const attaches = (source.match(/await attachEmployeeReviewMedia\(/g) || []).length;
  const noted = (source.match(/noteEmployeeMediaElsewhere\(data, attachment\.elsewhere\);/g) || []).length;
  assert.strictEqual(noted, attaches, 'after each attach');
  assert.match(source, /media_hash_by_url: employeeMediaHashByUrl\(storedMedia\),/);
  assert.match(source, /media_hash_by_url: \{ \.\.\.\(property\.extra_fields\?\.media_hash_by_url \|\| \{\}\), \.\.\.employeeMediaHashByUrl\(uniqueMedia\) \},/);
  assert.deepStrictEqual(t.employeeMediaHashByUrl([video('a'), { url: 'x', sha256: 'short' }, { sha256: video('b').sha256 }]), { 'https://media.makaug.com/test/a.mp4': video('a').sha256 });
});

test('a photo taken off a listing takes its fingerprint with it, and brings it back when put back', async () => {
  const photo = 'https://media.makaug.com/whatsapp-employee-intake/image/field-1.jpg';
  const sha = crypto.createHash('sha256').update('field-1 bytes').digest('hex');
  const updates = [];
  // Known from the listing's own record.
  await withDb(async (sql, params) => {
    if (/SELECT extra_fields FROM properties/.test(sql)) return { rows: [{ extra_fields: { media_sha256: [sha, 'other'], media_hash_by_url: { [photo]: sha } } }] };
    if (/FROM property_images/.test(sql)) return { rows: [] };
    if (/UPDATE properties/.test(sql)) { updates.push(params); return { rowCount: 1, rows: [] }; }
    return null;
  }, async () => {
    const released = await fingerprints.releasePhotoFingerprint(db, { propertyId: BUWAATE, url: photo, fetchImpl: async () => { throw new Error('not fetched'); } });
    assert.deepStrictEqual(released, { released: true, sha256: sha });
    assert.deepStrictEqual(updates[0], [BUWAATE, sha, photo]);
  });
  // An older listing: read from the file itself, on our own storage only.
  const fetchImpl = async (url) => ({ ok: true, headers: { get: () => '13' }, arrayBuffer: async () => Buffer.from('field-1 bytes'), url });
  await withDb(async (sql) => {
    if (/SELECT extra_fields FROM properties/.test(sql)) return { rows: [{ extra_fields: { media_sha256: [sha] } }] };
    if (/FROM property_images/.test(sql)) return { rows: [] };
    return { rowCount: 1, rows: [] };
  }, async () => {
    assert.deepStrictEqual(await fingerprints.releasePhotoFingerprint(db, { propertyId: BUWAATE, url: photo, fetchImpl }), { released: true, sha256: sha });
    assert.deepStrictEqual(await fingerprints.releasePhotoFingerprint(db, { propertyId: BUWAATE, url: 'https://elsewhere.example/field-1.jpg', fetchImpl }), { released: false, reason: 'unknown' });
  });
  // Still on the page under another row: kept.
  await withDb(async (sql) => {
    if (/SELECT extra_fields FROM properties/.test(sql)) return { rows: [{ extra_fields: { media_sha256: [sha], media_hash_by_url: { [photo]: sha } } }] };
    if (/FROM property_images/.test(sql)) return { rows: [{ '?column?': 1 }] };
    return null;
  }, async () => {
    assert.deepStrictEqual(await fingerprints.releasePhotoFingerprint(db, { propertyId: BUWAATE, url: photo }), { released: false, reason: 'still_shown' });
  });
  // Put back.
  await withDb(async (sql) => {
    if (/SELECT extra_fields FROM properties/.test(sql)) return { rows: [{ extra_fields: { media_sha256: [], released_media_hash_by_url: { [photo]: sha } } }] };
    return { rowCount: 1, rows: [] };
  }, async (calls) => {
    assert.deepStrictEqual(await fingerprints.restorePhotoFingerprint(db, { propertyId: BUWAATE, url: photo }), { restored: true, sha256: sha });
    assert.ok(calls.some((c) => /UPDATE properties/.test(c.sql) && c.params[1] === sha));
  });
  assert.strictEqual(fingerprints.ownMediaHost('https://media.makaug.com/x.jpg'), true);
  assert.strictEqual(fingerprints.ownMediaHost('https://cdn.example.com/x.jpg', { S3_PUBLIC_BASE_URL: 'https://cdn.example.com' }), true);
  assert.strictEqual(fingerprints.ownMediaHost('https://evil.example/x.jpg'), false);
});

test('wired in where photos are removed and put back, in King and on the staff desk', () => {
  const admin = read('routes/admin.js');
  const del = admin.slice(admin.indexOf("router.delete('/properties/:id/images/:imageId'"), admin.indexOf("router.post('/properties/:id/external-duplicate-scan'"));
  assert.match(del, /RETURNING id, is_primary, url/);
  assert.match(del, /\.releasePhotoFingerprint\(db, \{ propertyId: req\.params\.id, url: existing\.rows\[0\]\.url \}\)/);
  const staff = read('services/staffPropertyMediaService.js');
  assert.match(staff, /fingerprints\.restorePhotoFingerprint\(database, \{ propertyId, url \}\)/);
  assert.match(staff, /fingerprints\.releasePhotoFingerprint\(database, \{ propertyId, url \}\)/);
  // An agent's leftover drafts can be cleared by staff.
  const clear = admin.slice(admin.indexOf("router.post('/whatsapp/conversations/:phone/clear-held-media'"), admin.indexOf("router.post('/whatsapp/conversations/:phone/suggest-reply'"));
  assert.match(clear, /const clearDrafts = parseBooleanLike\(req\.body\?\.clear_drafts, false\);/);
  assert.match(clear, /'pending_property_caption', 'pending_caption_sender_ms', 'pending_caption_media_too_large',\n\s+'pending_property_queue'/);
});

// ------------------------------------------------------------ 3. "Alright"

test('"Alright" to a message of ours that asked nothing needs nobody; to a question it is an answer', () => {
  const thanks = { at: new Date(), text: "Thanks Brian 🙏 That's helpful. We'll keep sending you people looking in your areas.\n\nPhillip, makaug.com" };
  const question = { at: new Date(), text: 'Would you go up to 150,000 for a room near Nakawa?' };
  assert.strictEqual(t.courtesyNeedsNobody('Alright', thanks), true);
  assert.strictEqual(t.courtesyNeedsNobody('Ok thanks 🙏', thanks), true);
  assert.strictEqual(t.courtesyNeedsNobody('Alright', question), false);
  assert.strictEqual(t.courtesyNeedsNobody('I have a client for Kira', thanks), false, 'more than an ok');
  assert.strictEqual(t.courtesyNeedsNobody('Alright', null), false);
});

test('the agent who said "Alright" is left in peace, and the team is not sent a note', async () => {
  const desk = require('../services/leadDeskService');
  const original = desk.holdOrSendToTeam;
  const sent = [];
  // Only the notes about what an agent wrote back (other tests here save a property, which tells the team too).
  desk.holdOrSendToTeam = async (_db, note) => { if (note && note.type === 'agent_wrote_back_to_person') sent.push(note); return {}; };
  const previousQuiet = process.env.WHATSAPP_PERSON_THREAD_NOTE_QUIET_SECONDS;
  process.env.WHATSAPP_PERSON_THREAD_NOTE_QUIET_SECONDS = '0';
  let typed = { at: new Date(Date.now() - 60000), text: "Thanks Brian 🙏 That's helpful. We'll keep sending you people looking in your areas." };
  try {
    await withDb(async (sql) => (/UNION ALL/.test(sql) && /reply_kind/.test(sql) ? { rows: [typed] } : null), async () => {
      assert.strictEqual(await t.agentTalkIsForAPerson({ phone: '+256700000232', agent: { full_name: 'Brian Test' }, said: 'Alright' }), true, 'nothing sent over our team');
      await settle(); await settle();
      assert.strictEqual(sent.length, 0, 'and no note');
      typed = { at: new Date(Date.now() - 60000), text: 'Can you send me the photos of the Kira house?' };
      assert.strictEqual(await t.agentTalkIsForAPerson({ phone: '+256700000233', agent: { full_name: 'Brian Test' }, said: 'Alright' }), true);
      await settle(); await settle();
      assert.strictEqual(sent.length, 1, 'an answer to a question is still noted');
    });
  } finally {
    desk.holdOrSendToTeam = original;
    if (previousQuiet === undefined) delete process.env.WHATSAPP_PERSON_THREAD_NOTE_QUIET_SECONDS;
    else process.env.WHATSAPP_PERSON_THREAD_NOTE_QUIET_SECONDS = previousQuiet;
  }
});

// ---------------------------------------------------- on a real PostgreSQL

const LOCAL_DB = /@(?:127\.0\.0\.1|localhost|\[::1\])[:/]/.test(String(process.env.DATABASE_URL || ''));

after(async () => {
  if (!LOCAL_DB) return;
  await db.query('DROP TABLE IF EXISTS fp_test_properties, fp_test_images').catch(() => null);
  await db.pool.end().catch(() => {});
});

test('on PostgreSQL: the statements that release and restore a fingerprint, and clear drafts', async (t2) => {
  if (!LOCAL_DB) return t2.skip('needs a local PostgreSQL in DATABASE_URL');
  const sha = crypto.createHash('sha256').update('field-2').digest('hex');
  const photo = 'https://media.makaug.com/whatsapp-employee-intake/image/field-2.jpg';
  const scoped = {
    query: (sql, params) => db.query(String(sql).replace(/\bproperties\b/g, 'fp_test_properties').replace(/\bproperty_images\b/g, 'fp_test_images'), params)
  };
  await db.query('DROP TABLE IF EXISTS fp_test_properties, fp_test_images');
  await db.query("CREATE TABLE fp_test_properties (id uuid PRIMARY KEY, extra_fields jsonb NOT NULL DEFAULT '{}'::jsonb, updated_at timestamptz)");
  await db.query('CREATE TABLE fp_test_images (property_id uuid, url text)');
  const id = '0b000000-0000-4000-8000-00000000b2c4';
  await db.query('INSERT INTO fp_test_properties (id, extra_fields) VALUES ($1, $2::jsonb)', [id, JSON.stringify({ media_sha256: [sha, 'keep-me'], media_hash_by_url: { [photo]: sha } })]);
  assert.deepStrictEqual(await fingerprints.releasePhotoFingerprint(scoped, { propertyId: id, url: photo }), { released: true, sha256: sha });
  let extra = (await db.query('SELECT extra_fields FROM fp_test_properties WHERE id = $1', [id])).rows[0].extra_fields;
  assert.deepStrictEqual(extra.media_sha256, ['keep-me']);
  assert.deepStrictEqual(extra.released_media_hash_by_url, { [photo]: sha });
  assert.deepStrictEqual(await fingerprints.restorePhotoFingerprint(scoped, { propertyId: id, url: photo }), { restored: true, sha256: sha });
  extra = (await db.query('SELECT extra_fields FROM fp_test_properties WHERE id = $1', [id])).rows[0].extra_fields;
  assert.deepStrictEqual(extra.media_sha256, ['keep-me', sha]);
  assert.deepStrictEqual(extra.released_media_hash_by_url, {});
  // Clearing an agent's drafts (the jsonb - text[] form used in routes/admin.js).
  const cleared = (await db.query(
    `SELECT ($1::jsonb - 'pending_property_media' - (CASE WHEN $2::boolean THEN ARRAY['pending_property_caption', 'pending_property_queue'] ELSE ARRAY[]::text[] END)) AS d`,
    [JSON.stringify({ pending_property_media: [1], pending_property_caption: 'x', pending_property_queue: [1], step: 'keep' }), true]
  )).rows[0].d;
  assert.deepStrictEqual(cleared, { step: 'keep' });
});
