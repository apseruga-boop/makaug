'use strict';

/**
 * 26 Nov 2026, 23:55 in Kampala. An agent described plots in Matugga, then
 * sent a video and a photo of them together, straight after another plot's
 * video. Looked at on 30 Nov:
 *
 * 1. The video was over 25 MB, and 25 MB was makaug's own limit, not
 *    WhatsApp's: the bridge had handed the video over and the download was
 *    stopped there. The listing's cover pictures would have been made from
 *    that video. The photo was of the land title, kept private as titles are,
 *    so the listing reached review with nothing to show. The same agent lost
 *    four videos in four days this way. A video is now taken up to 100 MB.
 * 2. "⚠️ Not saved yet — that video is over 25 MB", and four seconds later,
 *    from the photo right behind it in line, "✅ Saved". While more of the
 *    agent's photos are in line, the note waits for them and becomes a line in
 *    the "Saved", or is said once nothing is left in line.
 * 3. Replayed with videos under the limit: a plot saved from the first video
 *    of a burst held its "Saved" for the next two files, those were held as
 *    photos with no description, and the "Saved" was never sent.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

// Storage is the bucket's business; here it only has to say where a file went.
const media = require('../services/cloudMediaStorageService');
const uploads = [];
media.uploadFileToS3 = async (opts = {}) => {
  uploads.push(opts);
  return { publicUrl: `https://media.example.test/${opts.key}`, internalRef: opts.key, key: opts.key, sha256: opts.sha256 };
};
media.assertCloudMediaStorageConfigured = () => {};

const db = require('../config/database');
const whatsapp = require('../routes/whatsapp');
const route = whatsapp.__test;
const stills = require('../scripts/backfill-whatsapp-video-stills');

const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');
const PHONE = '+256700000731';
const MATUGGA = 'Members anyone with interest on Matugga Semuto road, Testa trading centre: plots of 50 by 100 feet with title, from 18m, 20m and 25m depending on the location';
const KALULE = 'The above plot is on sale at Kalule Bombo road, 100 by 100 feet, the owner wants 45m but negotiable, see the video';

function mp4(bytes) {
  const buffer = Buffer.alloc(bytes);
  Buffer.from([0, 0, 0, 0x18]).copy(buffer, 0);
  Buffer.from('ftypmp42', 'ascii').copy(buffer, 4);
  return buffer;
}

const realFetch = global.fetch;
function serveVideo(bytes) {
  const body = mp4(bytes);
  global.fetch = async () => new Response(body, { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(body.length) } });
}

function fresh() {
  route.heldAgentTooLargeNotes.clear();
}

// ── 1. The limit ────────────────────────────────────────────────────────────

test('a video from the bridge is taken up to 100 MB, and the cover job can read every one of them', () => {
  assert.strictEqual(route.EMPLOYEE_VIDEO_MAX_BYTES, 100_000_000);
  assert.strictEqual(route.employeeMediaMaxBytes('video'), 100_000_000);
  assert.ok(route.employeeMediaMaxBytes('video') <= stills.MAX_DOWNLOAD_BYTES,
    'a video taken that the cover job could not download would reach review with no cover again');
  // Held in memory, inside a JSON body of at most 40 MB: unchanged.
  assert.strictEqual(route.employeeMediaMaxBytes('video', { dataUrl: true }), 25_000_000);
  assert.strictEqual(route.employeeMediaMaxBytes('image'), 6_000_000);
  assert.strictEqual(route.employeeMediaMaxBytes('document'), 15_000_000);
  assert.doesNotMatch(source, /kind === 'video' \? 25_000_000/, 'the old 25 MB limit for every video is gone');
});

test('a 30 MB video from the bridge is stored, not turned away', async (t) => {
  t.after(() => { global.fetch = realFetch; });
  serveVideo(30_000_000);
  uploads.length = 0;
  const stored = await route.storeEmployeeMedia([
    { remoteUrl: 'https://bridge.example.test/media?p=v1', mimeType: 'video/mp4' }
  ], { phone: PHONE, inboundMessageId: 'e2e-video-30mb' });
  assert.strictEqual(stored.length, 1);
  assert.strictEqual(stored[0].kind, 'video');
  assert.strictEqual(uploads.length, 1);
  assert.strictEqual(uploads[0].byteLength, 30_000_000);
  assert.match(uploads[0].key, /^whatsapp-employee-intake\/video\//);
});

test('a video over 100 MB is still turned away, and the agent is told the real limit', async (t) => {
  t.after(() => { global.fetch = realFetch; });
  serveVideo(100_500_000);
  await assert.rejects(
    () => route.storeEmployeeMedia([{ remoteUrl: 'https://bridge.example.test/media?p=v2', mimeType: 'video/mp4' }], { phone: PHONE, inboundMessageId: 'e2e-video-101mb' }),
    (error) => {
      assert.deepStrictEqual(route.employeeMediaTooLarge(error), { limitMb: 100, isVideo: true });
      assert.match(route.employeeMediaTooLargeKeptMessage(MATUGGA, route.employeeMediaTooLarge(error)), /That video is over 100 MB, so I couldn't take it/);
      return true;
    }
  );
});

// ── 2. One answer, not "Not saved yet" then "Saved" ─────────────────────────

test('the note waits only while more of their files are in line and no new description is among them', () => {
  fresh();
  assert.strictEqual(route.agentTooLargeNoteCanWait(PHONE, { mediaWaiting: 1, describedWaiting: 0 }), true);
  assert.strictEqual(route.agentTooLargeNoteCanWait(PHONE, { mediaWaiting: 2, describedWaiting: 1 }), false,
    'with another description in line, the files behind may be its');
  assert.strictEqual(route.agentTooLargeNoteCanWait(PHONE, { mediaWaiting: 0, describedWaiting: 0 }), false,
    'nothing behind it: say it now');
});

test('the photo behind it saves the plot: one "Saved", with the video named in it', () => {
  fresh();
  route.holdAgentTooLargeNote(PHONE, { caption: MATUGGA, tooLarge: { limitMb: 100, isVideo: true } });
  assert.strictEqual(route.takeAgentTooLargeLine(PHONE, KALULE, { place: 'Bombo' }), '', 'another property says nothing of it');
  const line = route.takeAgentTooLargeLine(PHONE, `  ${MATUGGA} `, { place: 'Matugga' });
  assert.strictEqual(line, "⚠️ The video of your property in Matugga was over 100 MB, so I couldn't take it. A shorter clip, under 2 minutes, will go through.");
  assert.strictEqual(route.takeAgentTooLargeLine(PHONE, MATUGGA, { place: 'Matugga' }), '', 'said once');

  const facts = route.employeePropertyFacts(MATUGGA, {});
  const title = { kind: 'image', publicEligible: false, evidenceOnly: true, url: 'https://media.example.test/title.jpg' };
  const reply = route.agentSelfIntakeSavedReply({
    data: { whatsapp_agent_self_intake: true, agent: { profile_photo_url: 'https://media.example.test/me.jpg' } },
    facts,
    storedMedia: [title],
    caption: MATUGGA,
    notes: [line]
  });
  assert.match(reply, /^✅ \*Saved — your property in Matugga is with our team for review\.\*/);
  assert.doesNotMatch(reply, /Not saved yet/);
  const lines = reply.split('\n');
  const privateAt = lines.findIndex((text) => text.startsWith('🔒 The photo of a document'));
  const videoAt = lines.indexOf(line);
  const neededAt = lines.findIndex((text) => text.startsWith('📸 *Still needed:*'));
  assert.ok(privateAt >= 0 && videoAt === privateAt + 1 && neededAt === videoAt + 1,
    'what was kept private, what could not be taken, then what is still needed');
});

test('a "Saved" held for more photos keeps the line until it goes', () => {
  const data = { whatsapp_agent_self_intake: true, agent: { profile_photo_url: 'x' } };
  const line = route.agentTooLargeLine({ limitMb: 100, isVideo: true }, { place: 'Matugga' });
  route.holdAgentSavedReply(data, { propertyId: 'p-1', caption: MATUGGA, storedMedia: [{ kind: 'image' }], notes: [line] });
  const released = route.releaseAgentSavedReply(data, { mediaWaiting: 0 });
  assert.ok(released.includes(line));
  assert.strictEqual(data.agent_saved_reply_waiting, undefined);
});

test('in a burst summary the line is kept as a note, and it names the property', () => {
  const line = route.agentTooLargeLine({ limitMb: 100, isVideo: true }, { place: 'Matugga' });
  const message = `✅ *Saved — your property in Matugga is with our team for review.*\n\n🏠 land · for sale\n${line}\n📸 *Still needed:* a few photos`;
  assert.deepStrictEqual(route.agentTooLargeLinesIn(message), [line]);
  assert.deepStrictEqual(route.agentTooLargeLinesIn('✅ *Saved — your property in Kira*'), []);
  const wiring = source.slice(source.indexOf('const held = await holdAgentSavedConfirmations('), source.indexOf('const held = await holdAgentSavedConfirmations(') + 900);
  assert.match(wiring, /agentTooLargeLinesIn\(employeeIntake\.message\)/);
  assert.match(wiring, /holdAgentNote\(phone, line\)/);
});

test('a note held for another description is said when this one is too big as well', () => {
  fresh();
  route.holdAgentTooLargeNote(PHONE, { caption: KALULE, tooLarge: { limitMb: 100, isVideo: true } });
  const stillWaiting = { pending_property_queue: [{ caption: KALULE, media: [] }] };
  const said = route.takeOtherAgentTooLargeNote(PHONE, MATUGGA, stillWaiting);
  assert.match(said, /^⚠️ \*Not saved yet — "The above plot is on sale at Kalule/);
  assert.match(said, /That video is over 100 MB/);
  assert.strictEqual(route.heldAgentTooLargeNotes.size, 0);

  route.holdAgentTooLargeNote(PHONE, { caption: KALULE, tooLarge: { limitMb: 100, isVideo: true } });
  assert.strictEqual(route.takeOtherAgentTooLargeNote(PHONE, MATUGGA, {}), '', 'saved since: nothing to say');
});

test('the catch for a video too big holds the note only for an agent with files in line', () => {
  const at = source.indexOf('const tooLarge = employeeMediaTooLarge(error);');
  const block = source.slice(at, at + 1400);
  assert.match(block, /agentTooLargeNoteCanWait\(phone, runtime\)/);
  assert.match(block, /holdAgentTooLargeNote\(phone, \{ caption, tooLarge \}\)/);
  assert.match(block, /employeeMediaTooLargeKeptMessage\(caption, tooLarge\)/, 'otherwise it is said there and then, as before');
});

// ── After the turn, once nothing is left in line ────────────────────────────

function stubSession(sessionData) {
  const realQuery = db.query;
  const writes = [];
  db.query = async (sql, params = []) => {
    if (/^\s*SELECT session_data FROM whatsapp_sessions/i.test(sql)) {
      const wantsNote = params[1] === true;
      const hasHeld = Boolean(sessionData.agent_saved_reply_waiting);
      return { rows: wantsNote || hasHeld ? [{ session_data: sessionData }] : [] };
    }
    writes.push(sql);
    return { rows: [] };
  };
  return { writes, restore: () => { db.query = realQuery; } };
}

test('a note whose plot is still waiting is said once the line is empty', async (t) => {
  fresh();
  const session = stubSession({ whatsapp_agent_self_intake: true, pending_property_caption: MATUGGA });
  t.after(session.restore);
  route.holdAgentTooLargeNote(PHONE, { caption: MATUGGA, tooLarge: { limitMb: 100, isVideo: true } });
  assert.strictEqual(await route.withAgentHeldReplies(PHONE, '', { mediaWaiting: 1 }), '', 'still waiting for the files in line');
  assert.strictEqual(route.heldAgentTooLargeNotes.size, 1);
  const reply = await route.withAgentHeldReplies(PHONE, '📸 Got it.', { mediaWaiting: 0 });
  assert.match(reply, /^📸 Got it\.\n\n⚠️ \*Not saved yet — "Members anyone with interest on Matugga/);
  assert.strictEqual(route.heldAgentTooLargeNotes.size, 0);
});

test('a note whose plot was saved another way is dropped, not said', async (t) => {
  fresh();
  const session = stubSession({ whatsapp_agent_self_intake: true });
  t.after(session.restore);
  route.holdAgentTooLargeNote(PHONE, { caption: MATUGGA, tooLarge: { limitMb: 100, isVideo: true } });
  assert.strictEqual(await route.withAgentHeldReplies(PHONE, '👍 That property is already with us', { mediaWaiting: 0 }), '👍 That property is already with us');
  assert.strictEqual(route.heldAgentTooLargeNotes.size, 0);
});

test('a "Saved" still held once the files in line went elsewhere goes now, before the rest', async (t) => {
  fresh();
  const data = { whatsapp_agent_self_intake: true, agent: { profile_photo_url: 'x' } };
  route.holdAgentSavedReply(data, { propertyId: 'p-2', caption: MATUGGA, storedMedia: [{ kind: 'video' }] });
  const session = stubSession(data);
  t.after(session.restore);
  const notice = '📸 I got 1 photo and 1 video with no description while several properties were coming in.';
  const reply = await route.withAgentHeldReplies(PHONE, notice, { mediaWaiting: 0 });
  assert.match(reply, /^✅ \*Saved — your property in Matugga is with our team for review\.\*/);
  assert.match(reply, /📸 1 video saved/);
  assert.ok(reply.endsWith(notice));
  assert.ok(session.writes.some((sql) => /session_data - 'agent_saved_reply_waiting'/.test(sql)), 'and it is not sent twice');
});

test('an old note is dropped rather than said late', async (t) => {
  fresh();
  const session = stubSession({ whatsapp_agent_self_intake: true, pending_property_caption: MATUGGA });
  t.after(session.restore);
  route.holdAgentTooLargeNote(PHONE, { caption: MATUGGA, tooLarge: { limitMb: 100, isVideo: true } });
  for (const note of route.heldAgentTooLargeNotes.values()) note.at = Date.now() - 31 * 60 * 1000;
  assert.strictEqual(await route.withAgentHeldReplies(PHONE, '', { mediaWaiting: 0 }), '');
});

test('the runtime asks after every agent turn, once the batch rules have had their say', () => {
  const at = source.indexOf('employeeIntake.message = await withAgentHeldReplies(phone, employeeIntake.message, {');
  assert.ok(at > 0);
  assert.ok(at > source.indexOf('const held = await holdAgentSavedConfirmations('), 'after the burst rules');
  assert.ok(at < source.indexOf("detectedIntent: 'employee_property_intake'"), 'before the reply is logged and sent');
});
