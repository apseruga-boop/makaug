'use strict';

/**
 * 1 Jan 2027, 16:51 to 17:19 in Kampala: what two agents' chats taught.
 *
 * - Somebody new wrote "Nze <name> property services Uganda": "I am …", in
 *   Luganda. It was searched. Then he sent a house with a video and five
 *   photos, was asked to reply 1 to list it, and answered with two voice notes.
 *   The assistant told him to say what he was looking for, "for example a
 *   double room in Kisaasi". His house was saved nowhere.
 * - "House for sale in bahia road price 230m ugx" was asked, twice, which
 *   district Bahia is in. The Baha'i temple is on Kikaya hill, in Kampala.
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
  if (/^SELECT 1 FROM whatsapp_messages WHERE user_phone = \$1 AND direction = 'inbound' AND message_type = 'text'/.test(q)) {
    return { rows: state.messages.filter((row) => row.user_phone === params[0] && row.message_type === 'text' && Date.parse(row.created_at) > Date.parse(params[1])).slice(0, 1) };
  }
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
  if (/^SELECT phone, session_data->>'contact_name' AS contact_name/.test(q)) {
    return { rows: Array.from(state.sessions.entries()).map(([phone, row]) => ({ phone, contact_name: row.data.contact_name || '', business_name: row.data.business_name || '', state: row.data.forwarded_adverts || null })).filter((row) => row.state && row.state.prompted_at && !row.state.unanswered_told_at) };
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
async function say(phone, { body = '', image = false, video = false, voice = false, waiting = 0, contactName = '', looksLike = '' } = {}) {
  state.upload = looksLike;
  const current = state.sessions.get(phone) || { step: 'main_menu', data: {} };
  if (!state.sessions.has(phone)) state.sessions.set(phone, current);
  const mediaUrl = image || video || voice ? `https://relay.test.invalid/m/${made += 1}.${image ? 'jpg' : video ? 'mp4' : 'ogg'}` : '';
  const runtime = {
    provider: 'web_bridge',
    mediaType: image ? 'image/jpeg' : video ? 'video/mp4' : voice ? 'audio/ogg; codecs=opus' : '',
    mediaCount: image || video || voice ? 1 : 0,
    photoCandidates: image ? [{ data_url: await jpeg(), mime_type: 'image/jpeg', width: 640, height: 480 }] : [],
    mediaCandidates: video ? [{ data_url: mp4(), mime_type: 'video/mp4' }] : [],
    mediaWaiting: waiting,
    senderMs: Date.now(),
    contactName,
    language: 'en'
  };
  const inboundMessageId = `wamid-${made += 1}`;
  state.messages.push({ id: state.messages.length + 1, user_phone: phone, wa_message_id: inboundMessageId, created_at: new Date().toISOString(), message_type: voice ? 'voice' : mediaUrl ? 'media' : 'text', payload: { body, effectiveBody: body, mediaUrl, mediaType: runtime.mediaType, metadata: { mime: runtime.mediaType } } });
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

// --------------------------------------------------------------------------- the two chats
const HOUSE = '*Money needed urgently* \n🏡 *Simple House on sale– Kawanda town bombo road*\n💰 *42M UGX Now*\n🛏️ 2Bedroom,Sitting room,Dining room,Bathroom\nOutside Toilets \n1km off Tarmac road \n📐 Plot size: 30by50ft\n*Now Reduced to 42,000,000 ugx*';
const say1 = (reply) => String(reply.message || '');

test('a voice note in answer to "Reply 1 to list it" is told what to press, and the team is asked to listen and call', async () => {
  const phone = '256700000841';
  at('2027-01-01T13:53:00Z');
  const intro = await say(phone, { body: 'Nze testabu property services Uganda', contactName: 'TBP' });
  assert.match(say1(intro), /^Welcome to makaug, Testabu Property Services Uganda 🙏\nDo you have properties to list\?/);
  at('2027-01-01T13:55:00Z');
  const asked = await say(phone, { video: true, body: HOUSE });
  assert.match(say1(asked), /^📥 That looks like a property you are selling: \*For sale · 2-bed · Kawanda, Wakiso · USh 42M\*\./);
  for (let i = 0; i < 5; i += 1) { tick(3000); assert.equal(say1(await say(phone, { image: true, waiting: 4 - i })), ''); }
  assert.equal(adverts(phone).summary, 'For sale · 2-bed · Kawanda, Wakiso · USh 42M');

  // "Kale" (yes), heard as two words that are none.
  at('2027-01-01T14:03:00Z');
  const first = await say(phone, { voice: true, body: 'E cose, bale.' });
  assert.equal(first.via, 'posting');
  assert.match(say1(first), /^🎙️ Thank you\. I couldn't make out your voice note, sorry, so I've asked our team to listen to it\.\n\nTo put the property you sent on makaug, just reply \*1\*\./);
  assert.match(say1(first), /ddamu \*1\* okukiteeka ku makaug/);
  assert.doesNotMatch(say1(first), /double room/);
  assert.equal(state.team.length, 1);
  assert.equal(state.team[0].kind, 'newcomer_advert_voice_note');
  assert.match(state.team[0].body, /^🎙️ \*Somebody new sent a property, then a voice note\* · Testabu Property Services Uganda · number ending 841\n\*For sale · 2-bed · Kawanda, Wakiso · USh 42M\*, with 6 photos and videos\n/);
  assert.match(state.team[0].body, /What it heard \(it may be wrong\): "E cose, bale\."/);
  assert.match(state.team[0].body, /press ▶ Play beside it/);
  assert.match(state.team[0].body, /Please call them\./);

  // A longer one of sounds: told again what to press, the team not twice.
  tick(60000);
  const second = await say(phone, { voice: true, body: 'Mwendeale kanzuli muliburu nyumba hiyo injibateko milioni wanasakweza wakati milioni sakilizaaba chirinyumbaigo okufa taksi wekuteka kunjumba balabumiitangabi taanukurukaga nyumbae tutitundira ganozia' });
  assert.match(say1(second), /just reply \*1\*/);
  assert.equal(state.team.length, 1);
  assert.deepEqual(await route.sweepAdvertsNotAnswered({ now: Date.now() + 45 * 60000 }), [], 'the team has him already');

  // And 1 saves it, with every photo.
  tick(60000);
  const yes = await say(phone, { body: '1' });
  assert.match(say1(yes), /^✅ Saved 1 property for our team to review:\n1\. For sale · 2-bed · Kawanda, Wakiso · USh 42M/);
  assert.equal(state.props.length, 1);
  assert.equal(state.pending.full_name, 'Testabu Property Services Uganda');
});

test('a voice note that can be made out is answered as before', async () => {
  const phone = '256700000842';
  at('2027-01-01T13:55:00Z');
  await say(phone, { video: true, body: HOUSE });
  tick(60000);
  const reply = await say(phone, { voice: true, body: 'How much do you charge me to put the house on makaug for sale please' });
  assert.doesNotMatch(say1(reply), /couldn't make out/);
  assert.equal(state.team.filter((note) => note.kind === 'newcomer_advert_voice_note').length, 0);
  // A yes said clearly is a yes.
  tick(60000);
  const yes = await say(phone, { voice: true, body: 'Yes' });
  assert.match(say1(yes), /What name should go on your listings/);
});

test('half an hour with no answer and no other words: the team is asked to call, once', async () => {
  const now = Date.parse('2027-01-01T14:30:00Z');
  const state1 = (minutes, more = {}) => ({ prompted_at: new Date(now - minutes * 60000).toISOString(), media: 3, summary: 'x', ...more });
  assert.equal(route.advertNotAnsweredDue(state1(10), now), false, 'they may be reading it');
  assert.equal(route.advertNotAnsweredDue(state1(31), now), true);
  assert.equal(route.advertNotAnsweredDue(state1(31, { burst_at: new Date(now - 60000).toISOString() }), now), false, 'photos are still coming');
  assert.equal(route.advertNotAnsweredDue(state1(31, { confirmed_at: 'x' }), now), false);
  assert.equal(route.advertNotAnsweredDue(state1(31, { declined_at: 'x' }), now), false);
  assert.equal(route.advertNotAnsweredDue(state1(31, { unanswered_told_at: 'x' }), now), false);
  assert.equal(route.advertNotAnsweredDue(state1(8 * 60), now), false, 'too long ago to raise now');

  const silent = '256700000843';
  const talking = '256700000844';
  at('2027-01-01T13:55:00Z');
  await say(silent, { video: true, body: HOUSE });
  await say(talking, { video: true, body: HOUSE });
  tick(5 * 60000);
  await say(talking, { body: 'Is this house near the main road?' });
  state.team.length = 0;
  at('2027-01-01T14:27:00Z');
  assert.deepEqual(await route.sweepAdvertsNotAnswered({ now: Date.now() }), [silent]);
  assert.equal(state.team.length, 1);
  assert.equal(state.team[0].kind, 'newcomer_advert_not_answered');
  assert.match(state.team[0].body, /^📥 \*Somebody new sent a property and has not said yes to listing it\* · number ending 843\n/);
  assert.match(state.team[0].body, /ask them to reply \*1\* in the chat and it is saved for review/);
  assert.deepEqual(await route.sweepAdvertsNotAnswered({ now: Date.now() + 60000 }), [], 'once');
});

test('"Nze …" is an introduction when a firm\'s trade follows the name, and nothing else is', () => {
  assert.equal(route.businessTheyIntroduced('Nze testabu property services Uganda'), 'Testabu Property Services Uganda');
  assert.equal(route.businessTheyIntroduced('Gyebale ko, nze mukasa land brokers'), 'Mukasa Land Brokers');
  assert.equal(route.businessTheyIntroduced('Mimi ni juma real estate'), 'Juma Real Estate');
  for (const other of ['Nze nnoonya property', 'Nze nkola mu real estate', 'Nze ntunda properties', 'Nze property services', 'Nze Testabu', 'am in real estate', "it's real estate", 'nze njagala property agents']) {
    assert.equal(route.businessTheyIntroduced(other), '', other);
  }
  assert.equal(route.businessTheyIntroduced('This is Testa bay property'), 'Testa Bay Property');
});

test('Bahai road is on Kikaya hill, in Kampala, and a nearer place named beside it comes first', () => {
  const where = (text) => { const patch = route.employeePropertyFacts(text, {}).locationPatch || {}; return [patch.area, patch.district].filter(Boolean).join(', '); };
  assert.equal(where('House for sale in bahia road price 230m ugx'), 'Kikaya, Kampala');
  assert.equal(where('3 bedroom house near the Bahai temple 300m'), 'Kikaya, Kampala');
  assert.equal(where('House for rent Kanyanya bahai road 800k per month'), 'Kanyanya, Kampala');
  assert.equal(where('Apartments for sale in Kyebando near Bahai temple 1.2bn'), 'Kyebando, Kampala');
  assert.equal(where('plot for sale Kikaaya 90m'), 'Kikaya, Kampala');
  assert.notEqual(where('Land for sale in Bahati 50m'), 'Kikaya, Kampala');
});
