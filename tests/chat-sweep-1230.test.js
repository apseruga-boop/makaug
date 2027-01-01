'use strict';

/**
 * 30 Dec 2026: what the WhatsApp chats of 29–30 Dec taught.
 *
 * - Somebody new sent a video captioned "Zobera town WAKISO road", a photo and
 *   another video. The words were searched: "3089 properties in Wakiso".
 * - Four videos of plots with no words were asked "Is this a property you
 *   would like to list?". Eight more that night and a voice note in the
 *   morning got the menu, and nobody on the team was told. A plain "Yes" to
 *   the question would have got the menu too.
 * - The same number sent a photo of an ID. It was taken quietly as one more
 *   photo of a property.
 * - A newcomer's second advert, "Half acre on main tarmac road … 320m", was
 *   saved from its words; its six photos, sixteen seconds behind, were asked
 *   "tell me about this property", and the land went to review with none.
 * - An advert that lacked only its village was dropped with "1 could not be
 *   read".
 * - A renter wrote "a house of 150k self contained at Wankukukuku or
 *   Najanankumbi" and was told, twice, "I don't have *Wankukukuku or
 *   Najanankumbi* on my map yet". "But u can find for me a good house around
 *   Wankulukuku,Kabowa or Ndeba" got "That is the list I sent you just above …
 *   tell me how many bedrooms", and "I want self contained,one bedroom at
 *   150k" got the room he had just looked at, again.
 * - "Thanks alot ....let me contact them", to a place our team had suggested,
 *   got that place's card again.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';
process.env.AI_CEO_OWNER_PHONES = '+447700900001';
process.env.WHATSAPP_EMPLOYEE_INTAKE_NUMBERS = '256700000189';

const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');

// ------------------------------------------------------------ a stand-in database
const state = { sessions: new Map(), agent: null, pending: null, props: [], messages: [], team: [], alerts: [], king: [], idFiles: [], kept: new Map(), upload: '', sentLately: [], leads: [] };
const db = require('../config/database');
const prop = (id) => state.props.find((row) => row.id === String(id));
db.query = async (sql, params = []) => {
  const q = String(sql).replace(/\s+/g, ' ').trim();
  if (/FROM agents WHERE status = 'approved'/.test(q)) return { rows: state.agent ? [state.agent] : [] };
  if (/FROM agents WHERE status = 'pending'/.test(q)) return { rows: state.pending ? [state.pending] : [] };
  // The message log, as the adverts are grouped from it.
  if (/FROM whatsapp_messages WHERE user_phone = \$1 AND direction = 'inbound'/.test(q)) {
    const since = params[1] ? Date.parse(params[1]) : 0;
    const until = params[2] ? Date.parse(params[2]) : Infinity;
    return { rows: state.messages.filter((row) => row.user_phone === params[0] && Date.parse(row.created_at) >= since && Date.parse(row.created_at) <= until) };
  }
  // A newcomer's pending profile.
  if (/^INSERT INTO agents/i.test(q)) {
    state.pending = { id: 'agent-new-1', full_name: params[0], company_name: params[1], status: 'pending', phone: params[3], whatsapp: params[3], registration_status: 'not_registered' };
    return { rows: [state.pending], rowCount: 1 };
  }
  if (/^SELECT \* FROM agents WHERE removed_at IS NULL/.test(q)) return { rows: state.pending ? [state.pending] : (state.agent ? [state.agent] : []) };
  if (/^UPDATE whatsapp_sessions SET session_data = session_data \|\| \$1::jsonb/.test(q)) {
    const current = state.sessions.get(params[1]) || { step: 'main_menu', data: {} };
    state.sessions.set(params[1], { step: current.step, data: { ...current.data, ...JSON.parse(params[0]) } });
    return { rows: [], rowCount: 1 };
  }
  if (/^UPDATE whatsapp_sessions SET current_step = \$2/.test(q)) {
    state.sessions.set(params[0], { step: params[1], data: JSON.parse(params[2]) });
    return { rows: [], rowCount: 1 };
  }
  if (/^SELECT \* FROM whatsapp_sessions WHERE phone = \$1/.test(q)) {
    const row = state.sessions.get(params[0]);
    return { rows: row ? [{ phone: params[0], current_step: row.step, language: 'en', session_data: row.data, listing_draft: {} }] : [] };
  }
  // What we sent them lately (sameWordsSentLately).
  if (/^SELECT 1 FROM outbound_message_queue WHERE user_phone = ANY\(\$1::text\[\]\)/.test(q) && /strpos/.test(q)) {
    return { rows: state.sentLately.some((text) => text.includes(params[1])) ? [{ '?column?': 1 }] : [] };
  }
  if (/^SELECT phone, session_data->'forwarded_adverts' AS state FROM whatsapp_sessions/.test(q)) {
    return { rows: Array.from(state.sessions.entries()).map(([phone, row]) => ({ phone, state: row.data.forwarded_adverts || null })).filter((row) => row.state) };
  }
  if (/^INSERT INTO properties/i.test(q)) {
    const id = `00000000-0000-4000-8000-${String(state.props.length + 1).padStart(12, '0')}`;
    let extra = {};
    try { extra = JSON.parse(params[20] || '{}'); } catch (_error) { extra = {}; }
    state.props.push({ id, listing_type: params[0], title: params[1], district: params[3], area: params[4], price: params[5], extra_fields: extra, status: 'pending', images: [] });
    return { rows: [{ id, inquiry_reference: `MK-TEST-${state.props.length}` }], rowCount: 1 };
  }
  if (/^SELECT id, extra_fields FROM properties WHERE id = \$1(::uuid)? AND status = 'pending'/.test(q)) {
    const row = prop(params[0]);
    return { rows: row ? [{ id: row.id, extra_fields: row.extra_fields }] : [] };
  }
  if (/^SELECT id, area, price, status FROM properties WHERE id = \$1::uuid/.test(q)) {
    const row = prop(params[0]);
    return { rows: row ? [{ id: row.id, area: row.area, price: row.price, status: row.status }] : [] };
  }
  if (/^SELECT COUNT\(\*\)::int AS count, \(ARRAY_AGG\(url/.test(q) && /FROM property_images/.test(q)) {
    const row = prop(params[0]);
    return { rows: [{ count: row ? row.images.length : 0, primary_image_url: row?.images[0] || null, primary_url: row?.images[0] || null }] };
  }
  if (/^INSERT INTO property_images/i.test(q)) {
    const row = prop(params[0]);
    if (row) row.images.push(params[1]);
    return { rows: [], rowCount: 1 };
  }
  if (/^UPDATE properties SET extra_fields = COALESCE\(extra_fields, '\{\}'::jsonb\) \|\| \$2::jsonb/.test(q)) {
    const row = prop(params[0]);
    if (row) { try { row.extra_fields = { ...row.extra_fields, ...JSON.parse(params[1]) }; } catch (_error) { /* not json */ } }
    return { rows: [], rowCount: row ? 1 : 0 };
  }
  return { rows: [], rowCount: 0 };
};
db.getClient = async () => ({ query: db.query, release() {} });

const ai = require('../services/aiService');
ai.classifyAgentUploadImage = async () => ({ subject: state.upload || 'property', confidence: 0.9 });
ai.classifyWhatsappListingPhoto = async () => ({ accepted: true, verdict: 'property_photo', scene_type: 'exterior', matches_expected_slot: true, confidence: 0.9, reason: 'a house' });
const cloud = require('../services/cloudMediaStorageService');
cloud.storeDataUrl = async (_dataUrl, options = {}) => `https://media.test.invalid/${options.keyPrefix || 'k'}/${options.filename || 'x.bin'}`;
cloud.uploadFileToS3 = async ({ key, sha256 }) => ({ publicUrl: `https://media.test.invalid/${key}`, internalRef: `s3://test/${key}`, sha256: sha256 || 'sha' });
require('../services/paymentReceiptService').quietHoursSendAt = () => null;
const handoff = require('../services/leadHandoffService');
handoff.deliverWhatsapp = async () => ({ status: 'queued' });
handoff.deliverWhatsappWithImage = async () => ({ status: 'queued' });
const desk = require('../services/leadDeskService');
desk.sendToTeam = async (_db, body, kind) => { state.team.push({ body: String(body), kind }); return { ok: true }; };
desk.holdOrSendToTeam = async (_db, note = {}) => { state.team.push({ body: String(note.body || ''), kind: note.type, recipients: note.extraRecipients }); return { sent: true }; };
desk.teamRecipientsNow = async () => ['+256700000901'];
desk.alertTeamConversationNeedsPerson = async (_db, args) => { state.alerts.push(args); return { ok: true }; };
// IDs kept privately, and King's ID files.
const uploads = require('../services/agentUploadService');
uploads.classifyUpload = async () => ({ subject: state.upload || 'property', confidence: 0.9, id_side: 'front' });
uploads.keepPrivately = async (bytes, mimeType) => { const ref = `private://kept/${state.kept.size + 1}`; state.kept.set(ref, { bytes, mimeType }); return ref; };
uploads.readPrivately = async (ref) => state.kept.get(ref) || null;
uploads.dropPrivately = async (ref) => { state.kept.delete(ref); };
uploads.saveIdFileWaiting = async ({ agentId, side }) => { const file = { file_id: `idfile-${state.idFiles.length + 1}`, agentId, kind: side === 'back' ? 'id_back' : 'id_front', confirmed: false }; state.idFiles.push(file); return file; };
uploads.confirmIdFiles = async ({ fileIds }) => state.idFiles.filter((file) => fileIds.includes(file.file_id)).map((file) => { file.confirmed = true; return file; });
uploads.sendKingNotice = async (body) => { state.king.push(String(body)); return { ok: true }; };

const route = require('../routes/whatsapp').__test;

// The bridge's copies of a chat's photos and videos, fetched by link when adverts are saved.
const realFetch = global.fetch;
global.fetch = async (url, options) => {
  const link = String(url || '');
  if (!/\.invalid\//.test(link)) return realFetch(url, options);
  const video = /\.mp4(\?|$)/.test(link);
  const bytes = video
    ? Buffer.concat([Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0, 0, 0, 0, 0x6d, 0x70, 0x34, 0x32, 0x69, 0x73, 0x6f, 0x6d]), Buffer.from(`moov-${link}`.padEnd(400, 'x'))])
    : await sharp({ create: { width: 640, height: 480, channels: 3, background: { r: (link.length * 37) % 255, g: 120, b: 80 } } }).jpeg().toBuffer();
  return new Response(bytes, { status: 200, headers: { 'content-type': video ? 'video/mp4' : 'image/jpeg', 'content-length': String(bytes.length) } });
};

// ------------------------------------------------------------------- a clock to set
const RealDate = Date;
let fakeNow = 0;
class FakeDate extends RealDate {
  constructor(...args) { if (args.length === 0 && fakeNow) super(fakeNow); else super(...args); }
  static now() { return fakeNow || RealDate.now(); }
}
function at(iso) { fakeNow = RealDate.parse(iso); global.Date = FakeDate; }
function tick(ms) { fakeNow += ms; }

let made = 0;
async function jpeg() {
  made += 1;
  return `data:image/jpeg;base64,${(await sharp({ create: { width: 640, height: 480, channels: 3, background: { r: (made * 37) % 255, g: 110, b: 90 } } }).jpeg().toBuffer()).toString('base64')}`;
}
function mp4() {
  made += 1;
  const head = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0, 0, 0, 0, 0x6d, 0x70, 0x34, 0x32, 0x69, 0x73, 0x6f, 0x6d]);
  return `data:video/mp4;base64,${Buffer.concat([head, Buffer.from(`moov-${made}`.padEnd(400, 'x'))]).toString('base64')}`;
}

/**
 * One message from somebody new: logged, then the posting flow, then the
 * customer flow, as the webhook does. `looksLike` is what the picture check
 * would say of the photo ('id_document', 'property', ...).
 */
async function say(phone, { body = '', image = false, video = false, waiting = 0, contactName = '', looksLike = '' } = {}) {
  state.upload = looksLike;
  const current = state.sessions.get(phone) || { step: 'main_menu', data: {} };
  if (!state.sessions.has(phone)) state.sessions.set(phone, current);
  const mediaUrl = image || video ? `https://relay.test.invalid/m/${made += 1}.${image ? 'jpg' : 'mp4'}` : '';
  const runtime = {
    provider: 'web_bridge',
    mediaType: image ? 'image/jpeg' : video ? 'video/mp4' : '',
    mediaCount: image || video ? 1 : 0,
    photoCandidates: image ? [{ data_url: await jpeg(), mime_type: 'image/jpeg', width: 640, height: 480 }] : [],
    mediaCandidates: video ? [{ data_url: mp4(), mime_type: 'video/mp4' }] : [],
    mediaWaiting: waiting,
    senderMs: Date.now(),
    contactName,
    language: 'en'
  };
  const inboundMessageId = `wamid-${made += 1}`;
  state.messages.push({ id: state.messages.length + 1, user_phone: phone, wa_message_id: inboundMessageId, created_at: new Date().toISOString(), message_type: mediaUrl ? 'media' : 'text', payload: { body, effectiveBody: body, mediaUrl, mediaType: runtime.mediaType, metadata: { mime: runtime.mediaType } } });
  const session = { phone, current_step: current.step, session_data: { ...current.data }, listing_draft: {}, language: 'en' };
  let reply = await route.handleEmployeeWhatsappIntake({ phone, body, mediaUrl, runtime, inboundMessageId, session });
  let via = 'posting';
  if (!reply || reply.handled === false) {
    const now = state.sessions.get(phone) || current;
    reply = await route.processMessage(phone, body, mediaUrl, null, { ...runtime, session: { phone, current_step: now.step, session_data: { ...now.data }, listing_draft: {}, language: 'en' } });
    via = 'customer';
  }
  const after = state.sessions.get(phone) || current;
  if (reply?.nextStep) after.step = reply.nextStep;
  state.sessions.set(phone, after);
  // Work put off until the reply has gone (team notes).
  await new Promise((resolve) => setImmediate(resolve));
  return { ...reply, via, messageId: inboundMessageId };
}
const adverts = (phone) => (state.sessions.get(phone)?.data || {}).forwarded_adverts || null;

test.beforeEach(() => {
  state.sessions.clear();
  state.agent = null;
  state.pending = null;
  state.props.length = 0;
  state.messages.length = 0;
  state.team.length = 0;
  state.alerts.length = 0;
  state.king.length = 0;
  state.idFiles.length = 0;
  state.kept.clear();
  state.upload = '';
  state.sentLately.length = 0;
  state.leads.length = 0;
});
test.after(() => { global.Date = RealDate; global.fetch = realFetch; });

// --------------------------------------------------------------------------- newcomers

test('a video with only a place written on it is asked for the rest, and the rest saves it with its photos', async () => {
  const phone = '256700000490';
  at('2026-12-29T16:13:50Z');
  const first = await say(phone, { video: true, body: 'Zobera town WAKISO road' });
  assert.equal(first.via, 'posting', 'not searched');
  assert.match(first.message, /^🎬 Thank you for the video! Is this a property you would like to list on makaug\?/);
  assert.match(first.message, /tell me the rest in one message: what it is \(a house, a plot, a shop…\) and whether it is for \*rent\* or \*sale\*, the \*area and district\*, and the \*price\*\./);
  assert.doesNotMatch(first.message, /properties in Wakiso/);
  assert.equal(adverts(phone).partial, 'Zobera town WAKISO road');
  tick(12000);
  assert.equal((await say(phone, { image: true })).message || '', '', 'the rest of the album is taken quietly');
  tick(3000);
  assert.equal((await say(phone, { video: true })).message || '', '');

  // A hello hours later is a hello; the question stays open.
  at('2026-12-29T19:53:10Z');
  const hello = await say(phone, { body: 'Hello' });
  assert.equal(hello.via, 'customer');
  assert.ok(adverts(phone).asked_at);

  // The rest, three and a half hours after the photos: their description, not a search.
  at('2026-12-29T19:55:10Z');
  const rest = await say(phone, { body: '50 by 100 plot at 25m' });
  assert.equal(rest.via, 'posting');
  assert.match(rest.message, /^📥 That looks like a property you are selling: \*Land · Wakiso · USh 25M\*\./);
  assert.doesNotMatch(rest.message, /Affordability search|Nothing in Wakiso/);

  tick(50000);
  const yes = await say(phone, { body: '1' });
  assert.match(yes.message, /What name should go on your listings/);
  tick(30000);
  const named = await say(phone, { body: 'Kato Estates' });
  // The village is not on our map: the advert waits for it, with its photos, instead of "could not be read".
  assert.match(named.message, /⚠️ \*Land · Wakiso · USh 25M\* is not saved yet\. I still need which area of \*Wakiso\* it is in/);
  assert.match(named.message, /Reply with it and I will save it with its photos\./);
  assert.doesNotMatch(named.message, /could not be read|Nothing of yours is saved yet/);
  assert.equal(state.props.length, 0);
  tick(40000);
  const village = await say(phone, { body: 'Buyala' });
  assert.match(village.message, /^✅ \*Saved — your property in Buyala is with our team for review\.\*/);
  assert.match(village.message, /📸 1 photo · 2 videos saved/);
  assert.equal(state.props.length, 1);
  assert.deepEqual([state.props[0].listing_type, state.props[0].area, Number(state.props[0].price)], ['land', 'Buyala', 25000000]);
});

test('somebody who says what they want, asks, or sends a search with a photo is answered as before', async () => {
  for (const words of ['I need a house in Kira under 500k', 'Is this house still available', 'How much is this one?', 'Hello']) {
    assert.equal(route.newcomerPartialAdvert(words), false, words);
  }
  for (const words of ['Zobera town WAKISO road', 'Kira', '50 by 100', '25m', 'plot near the main road']) {
    assert.equal(route.newcomerPartialAdvert(words), true, words);
  }
  const phone = '256700000491';
  at('2026-12-29T16:13:50Z');
  const wants = await say(phone, { image: true, body: 'I need a house like this in Kira under 500k' });
  assert.equal(wants.via, 'customer');
  assert.equal(adverts(phone)?.asked_at || null, null, 'no question was asked about it');
});

test('videos with no words: a yes is asked for the details; more with no words, and a person looks; the words then save them all', async () => {
  const phone = '256700000696';
  at('2026-12-29T13:29:12Z');
  const first = await say(phone, { video: true, waiting: 3 });
  assert.match(first.message, /^🎬 Thank you for the videos! Is this a property you would like to list on makaug\?/);
  for (let i = 0; i < 3; i += 1) { tick(400); assert.equal((await say(phone, { video: true, waiting: 2 - i })).message || '', ''); }
  at('2026-12-29T13:40:00Z');
  const yes = await say(phone, { body: 'Yes' });
  assert.equal(yes.via, 'posting');
  assert.match(yes.message, /^👍 Thank you\. Tell me in one message: what it is \(a house, a plot, a shop…\) and whether it is for \*rent\* or \*sale\*, the \*area and district\*, and the \*price\*\./);
  assert.doesNotMatch(yes.message, /I can help with that/);

  // Six and a half hours on, more photos and still no words.
  at('2026-12-29T19:53:10Z');
  const more = await say(phone, { image: true, waiting: 7 });
  assert.match(more.message, /^📸 Thank you for these too 🙏 I have asked our team to look at them, and a person will reply to you here\. We answer between 9am and 6pm\./);
  assert.equal(state.team.length, 1);
  assert.match(state.team[0].body, /^📥 \*Somebody new sent 5 photos and videos with no words\* · number ending 696\nThey were asked whether it is a property to list, and have not said what it is\./);
  assert.equal(state.team[0].kind, 'newcomer_media_no_words');
  for (let i = 0; i < 5; i += 1) { tick(500); assert.equal((await say(phone, { image: true, waiting: 6 - i })).message || '', '', 'once for the burst'); }
  assert.equal(state.team.length, 1, 'the team is told once');

  // The next morning the words come: they describe everything that was waiting.
  at('2026-12-30T05:56:00Z');
  const words = await say(phone, { body: 'Plots for sale in Gayaza, 50 by 100, 18m each' });
  assert.equal(words.via, 'posting', 'not searched');
  assert.match(words.message, /^📥 That looks like a property you are selling: \*Land · Gayaza, Wakiso · USh 18M\/plot\*\./);
  tick(60000);
  await say(phone, { body: '1' });
  tick(30000);
  const saved = await say(phone, { body: 'Testa Estates' });
  assert.match(saved.message, /^✅ Saved 1 property for our team to review:\n1\. Land · Gayaza, Wakiso · USh 18M\/plot/);
  assert.equal(state.props.length, 1);
  assert.equal(state.props[0].area, 'Gayaza');
});

test('ten minutes after the question, with photos and still no words, the team is told once', async () => {
  const waiting = (minutes, more = {}) => ({ since: '2026-12-29T13:28:12.000Z', captions: 0, media: 4, prompted_at: null, awaiting_name: false, asked_at: new Date(Date.parse('2026-12-29T13:29:12Z')).toISOString(), ...more, _now: Date.parse('2026-12-29T13:29:12Z') + minutes * 60000 });
  const due = (minutes, more) => { const row = waiting(minutes, more); return route.newcomerNoWordsDue(row, row._now); };
  assert.equal(due(5), false, 'they may still be typing');
  assert.equal(due(11), true);
  assert.equal(due(11, { media: 1 }), false, 'one photo is not several');
  assert.equal(due(11, { partial: 'Zobera town' }), false, 'they said something');
  assert.equal(due(11, { yes_at: 'x' }), false);
  assert.equal(due(11, { team_told_at: 'x' }), false, 'told already');
  assert.equal(due(11, { prompted_at: 'x' }), false);
  assert.equal(due(200), false, 'too long ago to raise now');

  const phone = '256700000697';
  at('2026-12-29T13:29:12Z');
  await say(phone, { video: true, waiting: 1 });
  tick(500);
  await say(phone, { video: true });
  assert.equal(state.team.length, 0);
  at('2026-12-29T13:41:00Z');
  assert.deepEqual(await route.sweepNewcomersWithNoWords({ now: Date.now() }), [phone]);
  assert.equal(state.team.length, 1);
  assert.match(state.team[0].body, /Somebody new sent 2 photos and videos with no words\* · number ending 697/);
  assert.ok(adverts(phone).team_told_at);
  assert.deepEqual(await route.sweepNewcomersWithNoWords({ now: Date.now() + 60000 }), [], 'once');
});

test('a newcomer\'s ID is asked about, kept for King on yes, and never put with their property', async () => {
  const phone = '256700000698';
  at('2026-12-29T13:29:12Z');
  await say(phone, { video: true, waiting: 1 });
  tick(500);
  await say(phone, { video: true });
  at('2026-12-29T13:34:43Z');
  assert.equal((await say(phone, { image: true, looksLike: 'document' })).message || '', '', 'a plan of the plots is one more picture');
  at('2026-12-29T13:36:41Z');
  const id = await say(phone, { image: true, looksLike: 'id_document' });
  assert.match(id.message, /^🪪 Thank you! Just confirming: is this your ID, to join makaug as an agent\?/);
  assert.match(id.message, /Your ID is private: only makaug's admin team can see it, and it never goes on makaug\.com\./);
  assert.equal(state.kept.size, 1, 'kept privately while we wait');
  assert.equal(state.idFiles.length, 0, 'nothing is filed before they say yes');
  assert.deepEqual(state.sessions.get(phone).data.not_property_message_ids, [id.messageId]);

  at('2026-12-29T13:38:00Z');
  const yes = await say(phone, { body: 'Yes' });
  assert.match(yes.message, /^🔒 Thank you\. Your ID is saved privately for your makaug agent profile\. Only makaug's admin team can see it\./);
  assert.match(yes.message, /What name should go on it — yours, or your company's\?/);
  assert.equal(yes.nextStep, 'employee_property_media');
  assert.equal(state.kept.size, 0);
  assert.deepEqual(state.idFiles.map((file) => [file.agentId, file.kind, file.confirmed]), [['agent-new-1', 'id_front', true]]);
  assert.equal(state.pending.full_name, 'WhatsApp seller 698', 'a stand-in until they give a name');
  assert.equal(state.king.length, 1, 'only King hears about the ID itself');
  assert.match(state.king[0], /sent their ID on WhatsApp\* and confirmed it is theirs/);
  assert.equal(state.team.length, 1);
  assert.match(state.team[0].body, /^🪪 \*Somebody new sent their ID on WhatsApp to join as an agent\* · no name yet · number ending 698\nA pending agent profile is open for them, and 3 of their photos and videos are waiting for a description\./);
  assert.match(state.team[0].body, /The ID is private, in King only\.$/);
  assert.doesNotMatch(state.team[0].body, /https?:\/\//, 'no picture and no link to it');

  // Their words then take the videos and the plan; the ID is not among them.
  at('2026-12-29T13:40:00Z');
  const words = await say(phone, { body: 'Plots for sale in Gayaza, 50 by 100, 18m each' });
  assert.match(words.message, /^✅ \*Saved — your property in Gayaza is with our team for review\.\*/);
  assert.match(words.message, /📸 1 photo · 2 videos saved/);
  assert.equal(state.props.length, 1);
});

test('"no" to the ID question keeps nothing', async () => {
  const phone = '256700000699';
  at('2026-12-29T13:36:41Z');
  const id = await say(phone, { image: true, looksLike: 'id_document' });
  assert.match(id.message, /is this your ID, to join makaug as an agent\?/);
  tick(60000);
  const no = await say(phone, { body: 'No' });
  assert.match(no.message, /^No problem: nothing has been saved\./);
  assert.equal(state.kept.size, 0);
  assert.equal(state.idFiles.length, 0);
  assert.equal(state.pending, null);
  assert.equal(state.king.length, 0);
});

test('photos seconds behind an advert saved from its words are its photos', async () => {
  const phone = '256700000627';
  at('2026-12-29T05:36:01Z');
  const flyer = await say(phone, { image: true, body: 'TESTA HILL MUTUNGO 12 DOUBLE RENTAL UNITS APARTMENT BLOCK MAKING 18M MONTHLY SELLING 1.8BN', contactName: 'Testa Properties' });
  assert.match(flyer.message, /^📥 That looks like a property you are selling/);
  at('2026-12-29T15:17:12Z');
  const second = await say(phone, { body: 'Half acre on main tarmac road\nWakiso kakiri kikandwa tarmac\n320m\nGood for rentals shops petrol station\nKyapa mungalo', contactName: 'Testa Properties' });
  assert.match(second.message, /^✅ Saved 2 properties for our team to review:/);
  assert.match(second.message, /📸 \*Land · Kikandwa, Wakiso · USh 320M\* has no photos yet: send them now and I will add them to it\./);
  assert.equal(state.props.length, 2);
  const land = state.props[1];
  assert.equal(land.images.length, 0);
  assert.equal(state.sessions.get(phone).data.current_property_id, land.id);
  at('2026-12-29T15:17:28Z');
  for (let i = 0; i < 6; i += 1) { await say(phone, { image: true, waiting: 5 - i }); tick(300); }
  const data = state.sessions.get(phone).data;
  assert.ok(land.images.length >= 6, 'the six photos are on the land');
  assert.equal((data.pending_property_media || []).length, 0, 'none is left waiting for a description');
  assert.equal(state.props.length, 2, 'and no third property is asked for');
});

// ------------------------------------------------------------------------------ searches

test('two places joined by "or", each a letter out, are both searched', async () => {
  const typo = (word) => { const found = route.likelySearchPlaceForTypo(word); return found ? `${found.location}, ${found.district}` : null; };
  assert.equal(typo('Wankukukuku'), 'Wankulukuku, Kampala');
  assert.equal(typo('Najanankumbi'), 'Najjanankumbi, Kampala');
  assert.equal(typo('Ndeba'), 'Ndeeba, Kampala', 'the area in Kampala, not the parishes of that name elsewhere');
  assert.equal(typo('Kirekka'), 'Kireka, Wakiso');
  for (const word of ['house', 'self', 'contained', 'good', 'around', 'Xyzabcq']) assert.equal(typo(word), null, word);
  assert.deepEqual(route.placesInAreaPhrase('Wankukukuku or Najanankumbi').map((place) => place.name), ['Wankulukuku', 'Najjanankumbi']);
  assert.deepEqual(route.namedSearchPlaces('but u can find for me a good house around wankulukuku,kabowa or ndeba', 4).map((place) => place.name), ['Wankulukuku', 'Kabowa', 'Ndeeba']);
  assert.deepEqual(route.namedSearchPlaces('a room in kireka or bweyogerere', 4).map((place) => place.name), ['Kireka', 'Bweyogerere'], 'names spelt right are as before');

  const phone = '256700000399';
  at('2026-12-29T11:37:00Z');
  const reply = await say(phone, { body: 'Not yet a house of 150k self contained at Wankukukuku or Najanankumbi' });
  assert.doesNotMatch(reply.message, /on my map yet/);
  assert.match(reply.message, /Wankulukuku and Najjanankumbi/);
  // Three places after "around" are three places to look in, not a distance from the first.
  at('2026-12-29T11:43:00Z');
  const around = await say('256700000398', { body: 'Can you find for me a good house to rent around Wankulukuku,Kabowa or Ndeba under 150k' });
  assert.match(around.message, /Wankulukuku, Kabowa and Ndeeba/);
  assert.doesNotMatch(around.message, /near \*Wankulukuku\*/);
});

test('a description of the home they want is a search; pointing at the one sent still picks it', () => {
  const room = { id: 'c0eb1333-0000-4000-8000-000000000001', title: 'Single room for rent in Namasuba', area: 'Namasuba', district: 'Wakiso', property_type: 'room', price: 150000, bedrooms: null };
  for (const words of ['I want self contained,one bedroom at 150k', 'I need one bedroom self contained', 'am looking for a 2 bedroom furnished']) {
    assert.equal(route.describesAHomeTheyWant(words), true, words);
    assert.equal(route.pickShownListing(words, [room]), null, words);
  }
  for (const words of ['Show me the one for 150 Namasuba', 'I want it', 'I want this one', 'I want the 150k one', 'the namasuba one', 'is it still available']) {
    assert.equal(route.describesAHomeTheyWant(words), false, words);
    assert.equal(route.pickShownListing(words, [room]), room, words);
  }
});

test('"Thanks alot ....let me contact them" is thanked once, and is never a pick', async () => {
  const flat = { id: 'f0a4b587-0000-4000-8000-000000000002', title: '1 bedroom apartment for rent in Ntinda', area: 'Ntinda', district: 'Kampala', property_type: 'apartment', price: 1500000, bedrooms: 1 };
  for (const [words, kind] of [['Thanks alot ....let me contact them', 'will_contact'], ['Ok thanks, let me call him', 'will_contact'], ['I will call them tomorrow', 'will_contact'], ['Thanks', 'thanks'], ['Thank you so much', 'thanks'], ['Webale nnyo', 'thanks']]) {
    assert.equal(route.customerThanksKind(words), kind, words);
    assert.equal(route.pickShownListing(words, [flat]), null, words);
  }
  for (const words of ['contact', 'I want to contact the agent', 'Ok', 'call me', 'Thanks, is it still available?']) assert.equal(route.customerThanksKind(words), '', words);
  assert.equal(route.customerThanksReply('en', 'will_contact', 'Thanks alot ....let me contact them'), 'You\'re welcome 🙏 Please see the place before you pay anything.');
  assert.equal(route.customerThanksReply('en', 'will_contact', 'let me see it'), '👍 Please see the place before you pay anything.');
  assert.equal(route.customerThanksReply('en', 'thanks'), 'You\'re welcome 🙏 If you need anything else, just tell me here.');

  const phone = '256700000199';
  state.sessions.set(phone, { step: 'main_menu', data: {} });
  at('2026-12-29T12:25:00Z');
  const first = await say(phone, { body: 'Thanks alot ....let me contact them' });
  assert.equal(first.message, 'You\'re welcome 🙏 Please see the place before you pay anything.');
  state.sentLately.push(first.message);
  tick(60000);
  assert.equal((await say(phone, { body: 'Thanks alot ....let me contact them' })).message || '', '', 'said once');
});

test('the same list again, when they asked us to find one: it goes to our team with every place they named', async () => {
  assert.equal(route.asksUsToFindOne('But u can find for me a good house around Wankulukuku,Kabowa or Ndeba'), true);
  assert.equal(route.asksUsToFindOne('can you find me one'), true);
  assert.equal(route.asksUsToFindOne('help me find a room'), true);
  assert.equal(route.asksUsToFindOne('2 bedroom house in Kira'), false);
  const phone = '256700000397';
  const brief = { at: new Date(Date.parse('2026-12-29T11:43:00Z')).toISOString(), search_type: 'rent', area: 'Wankulukuku', places_label: 'Wankulukuku, Kabowa and Ndeeba', max_budget_ugx: 150000, budget_period: 'month', query: 'a good house around Wankulukuku,Kabowa or Ndeba' };
  state.sessions.set(phone, { step: 'main_menu', data: { last_search_brief: brief } });
  at('2026-12-29T11:43:30Z');
  const first = await route.sameListGoesToTeamReply({ phone, said: 'But u can find for me a good house around Wankulukuku,Kabowa or Ndeba' });
  assert.equal(first, 'The list above is all I have live around Wankulukuku, Kabowa and Ndeeba within USh 150,000/month right now 🙏 I have passed your request to our team. They will ask our agents around Wankulukuku, Kabowa and Ndeeba and send you what they find here.');
  assert.equal(state.sessions.get(phone).data.more_passed_to_team_for, brief.at);
  const again = await route.sameListGoesToTeamReply({ phone, said: 'can you find me one' });
  assert.match(again, /Our team already has your request and will send you what they find here\.$/);
  // A question that would narrow it is still asked when something is missing and they did not ask us to find one.
  state.sessions.set('256700000396', { step: 'main_menu', data: { last_search_brief: { at: brief.at, search_type: 'rent', area: 'Kira' } } });
  assert.equal(await route.sameListGoesToTeamReply({ phone: '256700000396', said: 'house' }), '');
});

// -------------------------------------------------------------------------------- places

test('Mutungo is the hill in Kampala however many listings were filed under the other one; Nabusugwe is in Mukono', () => {
  const registry = require('../utils/ugandaLocationRegistry');
  // The live counts on 30 Dec: reviewers' saves had filed "Mutungo Hill" blocks under the village in Wakiso.
  const counts = new Map([['wakiso:mutungo', 8], ['kampala:mutungo', 2]]);
  const plain = registry.resolveCanonicalUgandaLocation('Mutungo', '', { counts });
  assert.equal(plain.status, 'matched');
  assert.equal(plain.match.key, 'kampala:mutungo');
  assert.equal(registry.resolveCanonicalUgandaLocation('Mutungo', 'Wakiso', { counts }).match.key, 'wakiso:mutungo', 'the village, when Wakiso is said');
  // A name with nobody's usual meaning still goes by where the listings are.
  assert.equal(registry.resolveCanonicalUgandaLocation('Kikandwa', '', { counts: new Map([['wakiso:kikandwa', 9]]) }).match.key, 'wakiso:kikandwa');

  const nabusugwe = registry.resolveCanonicalUgandaLocation('Nabusugwe');
  assert.equal(nabusugwe.match.key, 'mukono:nabusugwe');
  assert.equal(nabusugwe.match.district, 'Mukono');
  const facts = route.employeePropertyFacts('*20 Decimals In Nabusugwe Jomayi Estate*\n*Rich Neighbourhood*\n*Tarmac Access*\n*Selling 200M*', {});
  assert.deepEqual([facts.listingType, facts.locationPatch.area, facts.locationPatch.district, facts.price], ['land', 'Nabusugwe', 'Mukono', 200000000]);
  assert.equal(route.employeePropertyFacts('MUTUNGO HILL\n12 DOUBLE RENTAL UNITS APARTMENT BLOCK\nMAKING 18M MONTHLY\nSELLING 1.8BN', {}).locationPatch.district, 'Kampala');
});

test('the review screen looks a name up in the district already on the form first', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  const helper = source.slice(source.indexOf('async function adminReviewPlaceInFormDistrict('), source.indexOf('async function adminReviewPlaceInFormDistrict(') + 500);
  assert.match(helper, /getElementById\("admin-review-district-edit"\)/);
  assert.match(helper, /resolveUgandaLocationFromSharedRegistry\(query, district\)/);
  assert.match(helper, /inDistrict\.status === "matched" \? inDistrict : null/);
  // And before it, the district the advert itself names (1 Jan 2027).
  assert.match(source, /const registryFirst = inAdvertDistrict \|\| inFormDistrict \|\| await resolveUgandaLocationFromSharedRegistry\(query\);/);
  assert.equal((source.match(/await adminReviewPlaceInFormDistrict\(query\)(?: \|\| |;)/g) || []).length, 3, 'all three lookups of the review screen');
  const built = fs.readFileSync(path.join(__dirname, '..', 'assets', 'build', 'makaug-admin.min.js'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'assets', 'build', 'makaug-app.min.js'), 'utf8');
  assert.ok(built.includes('adminReviewPlaceInFormDistrict'), 'the built script has it');
});

// -------------------------------------------------------------------------------- the lead desk

test('a person who gave their budget in a second message is never matched above it, and hears about a place once', async () => {
  const desk = require('../services/leadDeskService');
  // 28 Dec: "Am looking for a studio in Ntinda" (no budget), then "... budget 300k": she was sent a flat at 1.5M.
  const first = { id: 'aaaaaaaa-0000-4000-8000-000000000001', phone: '256700000199', phone_key: '700000199', want: 'rent', area: 'Ntinda', budget: null, message: 'Am looking for a studio in Ntinda', asked_at: '2026-12-28T17:10:00Z' };
  const second = { ...first, id: 'aaaaaaaa-0000-4000-8000-000000000002', budget: 300000, message: 'I need a studio in Ntinda, or along kyambogo road... budget 300k', asked_at: '2026-12-28T17:17:00Z' };
  const stranger = { ...first, id: 'bbbbbbbb-0000-4000-8000-000000000001', phone: '256700000555', phone_key: '700000555' };
  const flat = { id: 'f', status: 'approved', listing_type: 'rent', area: 'Ntinda', district: 'Kampala', price: 1500000, price_currency: 'UGX', price_period: 'month', title: '1 bedroom apartment for rent in Ntinda', bedrooms: 1 };
  const room = { ...flat, id: 'r', price: 300000, title: 'Self contained single room for rent in Ntinda' };
  const together = desk.withBudgetThePersonGave([first, second, stranger]);
  assert.deepEqual(together.map((lead) => Number(lead.budget) || null), [300000, 300000, null], 'only the same person\'s entry takes the budget');
  assert.equal(desk.scoreLeadListingMatch(together[0], flat), null);
  assert.ok(desk.scoreLeadListingMatch(together[0], room));
  assert.ok(desk.scoreLeadListingMatch(together[2], flat), 'somebody who gave no budget is matched as before');
  // The entry with the budget may be answered or archived already, or be for something else.
  assert.equal(desk.withBudgetThePersonGave([first], [{ ...second, status: 'client_notified' }])[0].budget, 300000);
  assert.equal(desk.withBudgetThePersonGave([first], [{ ...second, want: 'land', message: 'land in Ntinda 300k' }])[0].budget, null, 'a budget for land says nothing about rent');
  assert.equal(desk.withBudgetThePersonGave([first], [{ ...second, asked_at: '2026-10-01T10:00:00Z' }])[0].budget, null, 'nor does one from months ago');

  // Two entries of one person match the same new listing: one message goes.
  const sentTo = [];
  const listingId = '11111111-1111-4111-8111-111111111111';
  const rows = [second, { ...first }, { ...stranger, want: 'rent' }].map((lead) => ({ ...lead, status: 'new', matched_listing_ids: [], metadata: {} }));
  const fakeDb = {
    query: async (sql, params = []) => {
      if (/FROM properties\s+WHERE id = \$1::uuid AND LOWER/.test(sql) || /SELECT id, title, price, area, district, status FROM properties/.test(sql)) return { rows: [{ ...room, id: listingId, created_at: new Date() }] };
      if (/FROM demand_leads\s+WHERE archived_at IS NULL\s+AND status NOT IN \('closed'\)/.test(sql)) return { rows };
      if (/WHERE budget > 0 AND phone_key IS NOT NULL/.test(sql)) return { rows: rows.filter((lead) => lead.budget) };
      if (/SELECT \* FROM demand_leads|FROM demand_leads WHERE id = ANY|WHERE dl\.id = ANY|id = ANY\(\$1/.test(sql)) return { rows: rows.filter((lead) => (params[0] || []).includes(lead.id)) };
      if (/WHERE id <> \$1 AND phone_key = \$2/.test(sql)) return { rows: [] };
      return { rows: [] };
    }
  };
  // The desk takes its sender when it loads, so a copy is loaded with one that only writes down who was told.
  const handoff = require('../services/leadHandoffService');
  const keep = handoff.deliverWhatsapp;
  const file = require.resolve('../services/leadDeskService');
  const loaded = require.cache[file];
  handoff.deliverWhatsapp = async ({ to }) => { sentTo.push(String(to)); return { status: 'queued' }; };
  delete require.cache[file];
  try {
    const result = await require(file).onListingApproved(fakeDb, listingId, { autoNotify: true, waitsForThem: async () => false });
    assert.equal(result.matched, 3);
    assert.deepEqual(sentTo.sort(), ['256700000199', '256700000555'], 'one message each, not one an entry');
  } finally {
    handoff.deliverWhatsapp = keep;
    require.cache[file] = loaded;
  }
});

test('a person waiting for a person: the note reaches Ronald and Zam too', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');
  assert.match(source, /'former_agent_asked', \{ extraRecipients: needsPersonRecipients\(\) \}\)/, '"sham is waiting for a reply" (30 Dec) reached only Arthur and Sharon');
  assert.match(source, /extraRecipients: customer \? needsPersonRecipients\(\) : agentFilm\.agentJoinAlertRecipients\(\)/, 'and so did "Testa wrote back on WhatsApp"');
});
