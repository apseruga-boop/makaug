'use strict';

/**
 * 9 Dec 2026, afternoon. A new agent Ronald had called on 24 Nov (saved as
 * "Unnamed") said Hello and was held for his name, as he should be. Then:
 *
 * 1. He sent his shops with their photos and a voice note: asked whether he
 *    was selling or buying, then handed the customer menu. Nobody was told.
 * 2. Ronald gave his name in Agent 007: the profile was renamed and nothing
 *    else happened (no approval, no welcome, the call list still "Unnamed").
 * 3. Ronald forwarded seven adverts: the descriptions came first, the photos
 *    after, so the photos were held. He sent the shops and the rentals again,
 *    each description then its photos, and they were still held, because five
 *    other descriptions had no photos yet. He cancelled; nothing was saved.
 * 4. His next video got the customer menu.
 * 5. Another agent's "Thank you", then "Sir": "Got your 1 video for "Sir"".
 *
 * The adverts' words are shortened, and no name or number here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../config/database');
const t = require('../routes/whatsapp').__test;

const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');

const MASAKA = 'HOT CACK HOUSE ON QUICK SALE With private mailo land title in masaka road Asking price is 170m Negotiable House three bedrooms sitting, dining, boys quarter and garage';
const BULENGA_27 = 'HOT CACK HOUSE ON QUICK SALE. House for sale along bulenga mityana road Asking price is 27m Negotiable House at two bedrooms and sitting, Plot size ft 30 / 50';
const BULENGA_45 = 'HOT CACK HOUSE ON QUICK SALE. House for sale along bulenga mityana road Asking price is 45m Negotiable House at two bedrooms, sitting, dining toilets and bathrooms Plot size ft 30 / 50';
const LAND = 'HOT CACK OF LAND ONE ACRE AND 65 DECIMAL QUICK SALE along masaka road after mpigi on kabira village Asking price is 160m Negotiable';
const BUSUBUZI = 'HOT CACK HOUSE ON QUICK SALE BUSUBUZI. House for sale along bulenga mityana road Asking price is 155m Negotiable House at 4 bedrooms Plot size ft 50 / 100';
const RENTALS = 'RENTALS ON QUICK SALE BUSUBUZI SUPER 3 single rooms unfinished for sale 16m negotiable Along mityana road Buloba just one kilometres from tarmac Plot size ft 25 / 50';
const SHOPS = 'TWO SINGLE SHOPS ON QUICK SALE BUSUBUZI SUPER 2 single shops unfinished for sale 25m negotiable Along mityana road Kiwawu Plot size ft 50 / 70';

// 15:15:36 Kampala, as the phone sent them.
const T0 = 1796217336000;
const at = (seconds) => T0 + Math.round(seconds * 1000);
const file = (name, ms, kind = 'image') => ({
  url: `https://media.makaug.com/test/${name}.${kind === 'video' ? 'mp4' : 'jpg'}`,
  sha256: `sha-${name}`,
  mimeType: kind === 'video' ? 'video/mp4' : 'image/jpeg',
  kind
});
const hold = (data, name, ms, kind) => t.holdEmployeeUnassignedMedia(data, [file(name, ms, kind)], { senderMs: ms, inboundMessageId: `m-${name}-${ms}` });

/** Seven descriptions in three seconds, then the rentals' and the shops' photos. */
function sevenForwardedTogether() {
  const data = { property_batch_mode: 'multiple', pending_property_caption: SHOPS, pending_caption_sender_ms: at(2.794), last_text_caption_sender_ms: at(2.794) };
  [[MASAKA, 0.059], [BULENGA_27, 0.405], [BULENGA_45, 0.794], [LAND, 1.084], [BUSUBUZI, 1.408], [RENTALS, 1.813]]
    .forEach(([caption, s], index) => t.rememberEmployeeQueuedSubmission(data, { caption, storedMedia: [], inboundMessageId: `c${index}`, senderMs: at(s) }));
  [['rent-1', 3.267], ['rent-2', 3.692], ['rent-3', 4.386], ['rent-4', 4.716]].forEach(([name, s]) => hold(data, name, at(s)));
  hold(data, 'shop-1', at(7.572));
  hold(data, 'shop-video', at(7.240), 'video');
  hold(data, 'shop-2', at(7.235));
  hold(data, 'shop-3', at(7.837));
  return data;
}

/** What Ronald did next: each description again, the shops and the rentals with their photos. */
function sentAgainOneAtATime(data) {
  t.bringEmployeeCaptionForward(data, BUSUBUZI, at(67.658));
  t.bringEmployeeCaptionForward(data, MASAKA, at(94.681));
  t.bringEmployeeCaptionForward(data, SHOPS, at(124.862));
  hold(data, 'shop-1', at(126.013));
  hold(data, 'shop-video', at(126.296), 'video');
  hold(data, 'shop-2', at(126.313));
  hold(data, 'shop-3', at(126.568));
  t.bringEmployeeCaptionForward(data, RENTALS, at(158.472));
  hold(data, 'rent-1', at(159.159));
  hold(data, 'rent-2', at(159.453));
  hold(data, 'rent-3', at(159.745));
  hold(data, 'rent-4', at(160.011));
  t.bringEmployeeCaptionForward(data, LAND, at(185.181));
  t.bringEmployeeCaptionForward(data, BULENGA_27, at(204.662));
  return data;
}

test('seven descriptions, then the photos: held, not guessed', async () => {
  const data = sevenForwardedTogether();
  assert.strictEqual(t.employeeWaitingCaptionCount(data), 7);
  assert.strictEqual(t.employeeUnassignedMedia(data).length, 8);
  const before = JSON.stringify(data);
  assert.deepStrictEqual(await t.settleHeldMediaBySenderTime({ phone: '', data }), []);
  assert.strictEqual(JSON.stringify(data), before);
});

test('the shops and the rentals sent again with their photos are paired, while five still wait', async () => {
  const data = sentAgainOneAtATime(sevenForwardedTogether());
  assert.strictEqual(t.employeeUnassignedMedia(data).length, 8, 'the same eight files, each once');
  const placed = await t.settleHeldMediaBySenderTime({ phone: '', data });
  assert.deepStrictEqual(placed.map((entry) => entry.count), [4, 4]);
  assert.deepStrictEqual((data.pending_property_media || []).map((item) => item.sha256), ['sha-shop-1', 'sha-shop-video', 'sha-shop-2', 'sha-shop-3'], 'the shops have their own');
  const queue = t.employeePendingSubmissionQueue(data);
  const rentals = queue.find((entry) => entry.caption === RENTALS);
  assert.deepStrictEqual(rentals.media.map((item) => item.sha256), ['sha-rent-1', 'sha-rent-2', 'sha-rent-3', 'sha-rent-4'], 'the rentals have theirs');
  assert.deepStrictEqual(queue.filter((entry) => !entry.media.length).map((entry) => entry.caption), [MASAKA, BULENGA_27, BULENGA_45, LAND, BUSUBUZI], 'the other five still wait for theirs');
  assert.strictEqual(data.employee_unassigned_media, undefined, 'nothing is left held');
  assert.strictEqual(t.employeeWaitingCaptionCount(data), 5);
});

test('photos sent afterwards with no description are still held, not given to anyone', async () => {
  const data = sentAgainOneAtATime(sevenForwardedTogether());
  await t.settleHeldMediaBySenderTime({ phone: '', data });
  [['house-a-1', 512.663], ['house-a-2', 513.234], ['house-b-1', 514.696], ['house-b-2', 515.347], ['house-c-1', 516.794]]
    .forEach(([name, s]) => hold(data, name, at(s)));
  assert.deepStrictEqual(await t.settleHeldMediaBySenderTime({ phone: '', data }), []);
  assert.strictEqual(t.employeeUnassignedMedia(data).length, 5);
  assert.strictEqual(t.employeeWaitingCaptionCount(data), 5);
});

test('a description and its photos forwarded with another description stay a question', async () => {
  const data = { property_batch_mode: 'multiple', pending_property_caption: RENTALS, pending_caption_sender_ms: at(1), last_text_caption_sender_ms: at(1) };
  t.rememberEmployeeQueuedSubmission(data, { caption: SHOPS, storedMedia: [], inboundMessageId: 'c1', senderMs: at(0) });
  hold(data, 'shop-1', at(1.5));
  hold(data, 'shop-2', at(2));
  const before = JSON.stringify(data);
  assert.deepStrictEqual(await t.settleHeldMediaBySenderTime({ phone: '', data }), []);
  assert.strictEqual(JSON.stringify(data), before);
});

test('the summary and COMPLETE both pair and then save what is ready', () => {
  const summary = source.slice(source.indexOf('async function buildEmployeeBatchSummary'), source.indexOf('async function buildEmployeeBatchSummary') + 4000);
  assert.match(summary, /const pairedHeld = await settleHeldMediaBySenderTime\(\{ phone, data \}\);\s+if \(pairedHeld\.length\) await flushReadyEmployeeSubmissions/);
  const complete = source.slice(source.indexOf('const pairedHeld = await settleHeldMediaBySenderTime({ phone, data, currentStep, inboundMessageId });'));
  assert.match(complete.slice(0, 600), /flushReadyEmployeeSubmissions\(/);
});

test('a name given in Agent 007 for a profile saved as "Unnamed" does what Name to fix does', async () => {
  const followThrough = require('../services/callingFollowThrough');
  const admin = require('../routes/admin');
  const originalFix = followThrough.fixProfileName;
  const originalFollowUps = admin.runAgentApprovalFollowUps;
  const originalQuery = db.query;
  const fixed = [];
  const followUps = [];
  let status = 'pending';
  let name = 'Unnamed';
  followThrough.fixProfileName = async ({ agentId, name: given, by }) => {
    fixed.push({ agentId, given, by });
    name = given;
    status = 'approved';
    return { agent_id: agentId, name: given, approved: true };
  };
  admin.runAgentApprovalFollowUps = async (options) => { followUps.push(options); return {}; };
  const row = () => ({ id: '11111111-2222-3333-4444-555555555555', full_name: name, company_name: 'Independent agent', phone: '+256700000641', whatsapp: '+256700000641', status, identity_document_url: null, profile_photo_url: null, makaug_agent_number: 'MKA-AG-0000001' });
  db.query = async (sql) => {
    if (/UPDATE agents/i.test(sql)) return { rows: [row()] };
    if (/FROM agents/i.test(sql)) return { rows: [row()] };
    return { rows: [] };
  };
  try {
    const out = await t.ensurePendingEmployeeAgent({ fullName: 'Kato Musa', phone: '0700000641', district: 'Kampala' }, {}, {});
    assert.strictEqual(out.created, false);
    assert.strictEqual(out.renamedFrom, 'Unnamed');
    assert.strictEqual(out.approvedNow, true);
    assert.strictEqual(out.agent.full_name, 'Kato Musa');
    assert.deepStrictEqual(fixed, [{ agentId: '11111111-2222-3333-4444-555555555555', given: 'Kato Musa', by: 'agent007' }]);
    await new Promise((resolve) => setImmediate(resolve));
    assert.strictEqual(followUps.length, 1, 'their welcome goes');
    assert.strictEqual(followUps[0].wasApproved, true);

    // A profile with a real name is corrected as before, and nobody is approved.
    fixed.length = 0;
    followUps.length = 0;
    status = 'pending';
    name = 'Kato Musa';
    const plain = await t.ensurePendingEmployeeAgent({ fullName: 'Kato Musa Junior', phone: '0700000641', district: 'Kampala' }, {}, {});
    assert.strictEqual(plain.renamedFrom, undefined);
    assert.strictEqual(fixed.length, 0);
    await new Promise((resolve) => setImmediate(resolve));
    assert.strictEqual(followUps.length, 0);
  } finally {
    followThrough.fixProfileName = originalFix;
    admin.runAgentApprovalFollowUps = originalFollowUps;
    db.query = originalQuery;
  }
  // Agent 007 says what happened, instead of "already uses this phone number".
  assert.match(source, /It now has the name \*\$\{ensured\.agent\.full_name\}\*\$\{number\} everywhere: the profile, the call list and the calls\./);
  assert.match(source, /They had already said Hi, so they are approved now and their welcome is on its way to them\./);
});

test('an agent still waiting for approval posts as an agent, and their voice notes go to a person', () => {
  // 17 Dec 2026: a called agent's first property approves them in between (tests/send-properties-1217.test.js).
  const opening = source.slice(source.indexOf('// shops in Kiwawu with their photos and video.'), source.indexOf('// shops in Kiwawu with their photos and video.') + 2400);
  assert.match(opening, /await findApprovedAgentByPhone\(phone\) \|\| await findPendingAgentByPhone\(phone\)/);
  assert.match(opening, /identity_followup_required: true, agent_profile_pending: true/);
  const voice = source.slice(source.indexOf('// team heard it. A voice note from an agent still waiting for approval'), source.indexOf('// team heard it. A voice note from an agent still waiting for approval') + 700);
  assert.match(voice, /findPendingAgentByPhone\(phone\)/);
  assert.match(voice, /noteAgentTalkForTeam\(/);
  assert.match(voice, /agentVoiceNoteReply\(\)/);
  // While posting, a voice note is passed on, as the reply says it is.
  const posting = source.slice(source.indexOf('// been passed to the team, so it is (9 Dec 2026'), source.indexOf('// been passed to the team, so it is (9 Dec 2026') + 900);
  assert.match(posting, /isVoiceMediaType\(runtime\.mediaType\)/);
  assert.match(posting, /noteAgentTalkForTeam\(/);
});

test('staff with no batch open are told it was not saved, once, and never get the customer menu', () => {
  const staff = { phone: '+256700000189', session: { session_data: { employee_intake_last_subject_name: 'Kato Musa' } } };
  const video = { cleanBody: '', mediaUrl: 'https://bridge.example/v.mp4', runtime: { mediaType: 'video/mp4', mediaCount: 1 } };
  const now = Date.now();
  const first = t.staffLooseMediaReply({ ...staff, ...video, now });
  assert.match(first, /has \*not\* been saved: no \*Agent 007\* batch is open/);
  assert.match(first, /reply \*Agent 007\*, choose the agent, then send it again/);
  assert.strictEqual(t.staffLooseMediaReply({ ...staff, ...video, now: now + 60000 }), '', 'the rest of the burst quietly');
  assert.match(t.staffLooseMediaReply({ ...staff, ...video, now: now + 11 * 60000 }), /not\* been saved/, 'told again later');
  assert.strictEqual(t.staffLooseMediaReply({ ...staff, session: { session_data: { ...staff.session.session_data, staff_customer_mode: true } }, ...video, now: now + 30 * 60000 }), null, 'testing as a customer');
  assert.strictEqual(t.staffLooseMediaReply({ phone: '+256700000999', session: { session_data: {} }, ...video, now }), null, 'not one of ours');
  assert.strictEqual(t.staffLooseMediaReply({ ...staff, cleanBody: 'Hello', mediaUrl: '', runtime: {}, now: now + 40 * 60000 }), null, 'a hello is not a property');
  // Wired in before the stranger's advert question and the customer menu.
  const block = source.slice(source.indexOf('const looseStaffReply = staffLooseMediaReply('), source.indexOf('const looseStaffReply = staffLooseMediaReply(') + 600);
  assert.ok(block.indexOf('return { handled: true, nextStep: currentStep, message: looseStaffReply };') > 0);
  assert.ok(block.indexOf('handleUnknownForwardedAdvert') > block.indexOf('looseStaffReply }'));
});

test('a batch cancelled a moment ago is as shut as one completed', () => {
  const session = { session_data: { employee_intake_last_cancelled_at: new Date().toISOString(), employee_intake_last_subject_name: 'Kato Musa' } };
  const reply = t.recentlyClosedEmployeeBatchReply({ phone: '+256700000188', session, cleanBody: '', mediaUrl: 'https://bridge.example/v.mp4', runtime: { mediaType: 'video/mp4', mediaCount: 1 } });
  assert.match(reply, /That batch for Kato Musa was cancelled, so this has \*not\* been saved and nothing is live\./);
  // CANCEL remembers a staff batch; an agent's own chat is left as before.
  const cancel = source.slice(source.indexOf('// later was answered with the customer menu. A cancelled staff batch is'), source.indexOf('// later was answered with the customer menu. A cancelled staff batch is') + 900);
  assert.match(cancel, /data\.whatsapp_agent_self_intake !== true/);
  assert.match(cancel, /employee_intake_last_cancelled_at: new Date\(\)\.toISOString\(\)/);
});

test('"Sir", "Madam", "Thank you sir" are courtesy, never a property', () => {
  for (const said of ['Sir', 'sir.', 'Madam', 'Boss', 'Thank you sir', 'Thanks boss', 'Ok sir', 'Webale nnyo ssebo', 'Asante sana mzee', 'Dear', 'My boss 🙏']) {
    assert.ok(t.isCourtesyOnly(said), said);
  }
  for (const said of ['Sir I have land in Kira for 50m', 'Kira', 'Masanafu', 'Plot for sale masanafu 40m', 'Sir which district']) {
    assert.ok(!t.isCourtesyOnly(said), said);
  }
  // "Thank you" then "Sir" is answered once.
  const branch = source.slice(source.indexOf('// "Thank you", then "Sir": one thought in two messages, answered once.'), source.indexOf('// "Thank you", then "Sir": one thought in two messages, answered once.') + 500);
  assert.match(branch, /media_safe_told_at/);
  assert.match(branch, /10 \* 60 \* 1000/);
});
