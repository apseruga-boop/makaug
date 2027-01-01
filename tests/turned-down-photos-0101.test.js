'use strict';

/**
 * 1 Jan 2027: what happens when a property we turned down is sent again.
 *
 * Eight of a new agent's thirty-five listings were turned down in ten minutes,
 * for better pictures, while three other adverts of his waited for a detail.
 * Replayed that afternoon, his new photos would never have reached them:
 *
 * - with other adverts waiting, photos on their own were never offered to a
 *   turned-down listing, and "2" became the words of a new property;
 * - a photo that said "Zigoti" went onto a block of flats, and the next two
 *   onto somebody's apartments in Seeta;
 * - only the five newest of the eight were offered, and one was not known to
 *   be about pictures, for a slip in the typing ("a cleaer picture f the land");
 * - the same advert with the same photo went back to review as a fresh copy.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';
process.env.AI_CEO_OWNER_PHONES = '+447700900001';
process.env.WHATSAPP_EMPLOYEE_INTAKE_NUMBERS = '256700000189';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

// ------------------------------------------------------------ a stand-in database
const state = { sessions: new Map(), agent: null, projects: [], props: [], team: [], alerts: [], projectUpdates: [], renamed: [] };
const db = require('../config/database');
const prop = (id) => state.props.find((row) => row.id === String(id));
db.query = async (sql, params = []) => {
  const q = String(sql).replace(/\s+/g, ' ').trim();
  if (/FROM agents WHERE status = 'approved'/.test(q)) return { rows: state.agent ? [state.agent] : [] };
  if (/FROM agents WHERE status = 'pending'/.test(q)) return { rows: [] };
  if (/^UPDATE whatsapp_sessions SET session_data = session_data \|\| \$1::jsonb/.test(q)) {
    const current = state.sessions.get(params[1]) || { step: 'main_menu', data: {} };
    state.sessions.set(params[1], { step: current.step, data: { ...current.data, ...JSON.parse(params[0]) } });
    return { rows: [], rowCount: 1 };
  }
  if (/^UPDATE whatsapp_sessions SET current_step = \$2/.test(q)) {
    state.sessions.set(params[0], { step: params[1], data: JSON.parse(params[2]) });
    return { rows: [], rowCount: 1 };
  }
  if (/FROM off_plan_developments/.test(q) && /source_agent_id/.test(q)) return { rows: state.projects };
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
  if (/^DELETE FROM property_images WHERE property_id = \$1::uuid AND url = ANY/.test(q)) {
    const row = prop(params[0]);
    if (row) row.images = row.images.filter((url) => !params[1].includes(url));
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
ai.classifyAgentUploadImage = async () => ({ subject: 'property', confidence: 0.9 });
ai.classifyWhatsappListingPhoto = async () => ({ accepted: true, verdict: 'property_photo', scene_type: 'exterior', matches_expected_slot: true, confidence: 0.9, reason: 'a house' });
require('../services/cloudMediaStorageService').storeDataUrl = async (_dataUrl, options = {}) => `https://media.test.invalid/${options.keyPrefix || 'k'}/${options.filename || 'x.bin'}`;
require('../services/paymentReceiptService').quietHoursSendAt = () => null;
const handoff = require('../services/leadHandoffService');
handoff.deliverWhatsapp = async () => ({ status: 'queued' });
handoff.deliverWhatsappWithImage = async () => ({ status: 'queued' });
const desk = require('../services/leadDeskService');
desk.sendToTeam = async (_db, body, kind) => { state.team.push({ body: String(body), kind }); return { ok: true }; };
desk.teamRecipientsNow = async () => ['+256700000901'];
desk.alertTeamConversationNeedsPerson = async (_db, args) => { state.alerts.push(args); return { ok: true }; };
const offPlan = require('../services/offPlanService');
offPlan.getManagedDevelopment = async (_db, id) => { const row = state.projects.find((item) => item.id === id); return row ? { ...row, extra_fields: row.extra_fields || {} } : null; };
offPlan.writeDevelopment = async (_db, patch, options) => {
  const row = state.projects.find((item) => item.id === options.id);
  if (row) row.extra_fields = patch.extra_fields;
  const updates = patch.extra_fields.project_updates;
  state.projectUpdates.push(updates[updates.length - 1]);
  return row;
};
offPlan.recordEvent = async () => null;
require('../services/callingFollowThrough').fixProfileName = async ({ agentId, name }) => { state.renamed.push(name); return { agent_id: agentId, name, approved: false }; };

const route = require('../routes/whatsapp').__test;
const sendOrder = require('../services/whatsappSendOrder');
const { looksLikePropertyCaption } = require('../services/whatsappEmployeeIntakeService');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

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

/** One message from an agent or a member of staff, through the posting flow. */
async function send(phone, { body = '', image = false, video = false, voice = false, waiting = 0, described = 0, describedInRun = 0, voiceInRun = false, mediaInRun = null, sentAt = 0 } = {}) {
  const current = state.sessions.get(phone) || { step: 'main_menu', data: {} };
  const reply = await route.handleEmployeeWhatsappIntake({
    phone,
    body,
    // A voice note arrives with its own file, as a photo does, and with what was heard.
    mediaUrl: voice ? `https://relay.test.invalid/m/${made += 1}.oga` : '',
    runtime: {
      provider: 'web_bridge',
      mediaType: image ? 'image/jpeg' : video ? 'video/mp4' : voice ? 'audio/ogg; codecs=opus' : '',
      mediaCount: image || video || voice ? 1 : 0,
      photoCandidates: image ? [{ data_url: await jpeg(), mime_type: 'image/jpeg', width: 640, height: 480 }] : [],
      mediaCandidates: video ? [{ data_url: mp4(), mime_type: 'video/mp4' }] : [],
      mediaWaiting: waiting,
      describedWaiting: described,
      describedInRun,
      voiceInRun,
      ...(mediaInRun ? { mediaInRun } : {}),
      senderMs: sentAt || Date.now()
    },
    inboundMessageId: `wamid-${made += 1}`,
    session: { current_step: current.step, session_data: { ...current.data } }
  });
  if (reply?.nextStep && state.sessions.has(phone)) state.sessions.get(phone).step = reply.nextStep;
  return reply;
}

/** One message from somebody new: the posting flow first, then the customer flow, as the webhook does. */
async function sendAny(phone, { body = '', image = false, video = false, waiting = 0 } = {}) {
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
    language: 'en'
  };
  const session = { phone, current_step: current.step, session_data: { ...current.data }, listing_draft: {}, language: 'en' };
  let reply = await route.handleEmployeeWhatsappIntake({ phone, body, mediaUrl, runtime, inboundMessageId: `wamid-${made += 1}`, session });
  let via = 'posting';
  if (!reply || reply.handled === false) {
    const now = state.sessions.get(phone) || current;
    reply = await route.processMessage(phone, body, mediaUrl, null, { ...runtime, session: { phone, current_step: now.step, session_data: { ...now.data }, listing_draft: {}, language: 'en' } });
    via = 'customer';
  }
  const after = state.sessions.get(phone) || current;
  if (reply?.nextStep) after.step = reply.nextStep;
  state.sessions.set(phone, after);
  return { ...reply, via };
}

function agentOn(phone, { name = 'testa', projects = [] } = {}) {
  state.agent = { id: `00000000-0000-4000-8000-000000${phone.slice(-6)}`, makaug_agent_number: `MKA-AG-${phone.slice(-7)}`, full_name: name, greeting_name: '', company_name: name, phone: `+${phone}`, whatsapp: `+${phone}`, status: 'approved' };
  state.projects = projects;
  return state.agent;
}

function posting(phone) {
  state.sessions.set(phone, { step: 'employee_property_media', data: { ...route.agentSelfIntakeSessionData(state.agent), property_ids: [] } });
}


let clockEnd;
test.beforeEach(() => {
  state.sessions.clear();
  state.agent = null;
  state.projects = [];
  state.props.length = 0;
  state.team.length = 0;
  state.alerts.length = 0;
  state.projectUpdates.length = 0;
  state.renamed.length = 0;
  route.knownProjectsByAgent.clear();
  route.projectNoteThankedAt.clear();
});

test.afterEach(() => {
  global.Date = RealDate;
  fakeNow = 0;
  for (const waiting of route.agentTalkNotes.values()) if (waiting.timer) clearTimeout(waiting.timer);
  route.agentTalkNotes.clear();
});

async function burst(phone, day, messages) {
  const queue = messages.map(([time, kind, body = ''], index) => ({ index, kind, body, at: RealDate.parse(`${day}T${time}Z`) }));
  const replies = [];
  let clock = 0;
  for (let index = 0; index < queue.length; index += 1) {
    const message = queue[index];
    clock = Math.max(clock, message.at + 300);
    const behind = queue.slice(index + 1).filter((item) => item.at <= clock);
    fakeNow = clock;
    global.Date = FakeDate;
    sendOrder.resetSendOrderForTests();
    const line = `test:${phone}`;
    const reply = await new Promise((resolve, reject) => {
      const options = { settleMs: 0, closeHoldMs: 0, now: () => fakeNow };
      sendOrder.runInSendOrder(line, { senderMs: message.at, media: message.kind !== 'text', voice: message.kind === 'voice' }, async () => {
        await new Promise((done) => setImmediate(done));
        return send(phone, {
          body: message.body,
          image: message.kind === 'image',
          video: message.kind === 'video',
          voice: message.kind === 'voice',
          waiting: sendOrder.mediaWaiting(line),
          described: sendOrder.describedWaiting(line),
          describedInRun: sendOrder.describedInSameRun(line, message.at),
          voiceInRun: sendOrder.voiceInSameRun(line, message.at),
          // The photos a second or two behind the words, given the moment they are given.
          mediaInRun: () => queue.slice(index + 1).filter((item) => ['image', 'video'].includes(item.kind) && !item.body && item.at - message.at <= 5000).length,
          sentAt: message.at
        });
      }, options).then(resolve, reject);
      for (const item of behind) {
        sendOrder.runInSendOrder(line, { senderMs: item.at, media: item.kind !== 'text', voice: item.kind === 'voice', describes: item.kind !== 'voice' && looksLikePropertyCaption(item.body) }, async () => null, options).catch(() => null);
      }
    });
    if (reply?.message) replies.push(reply.message);
    clock += ['text', 'voice'].includes(message.kind) ? 400 : 3000;
  }
  return replies;
}


const property = (match) => state.props.find((row) => match.test(`${row.title} ${row.area}`));
const mediaOf = (row) => {
  const extra = row?.extra_fields || {};
  const videos = new Set([...(Array.isArray(extra.video_urls) ? extra.video_urls : []), extra.video_url].filter(Boolean));
  return { photos: row ? row.images.length : 0, videos: videos.size };
};
const waitingFor = (phone) => {
  const data = state.sessions.get(phone)?.data || {};
  const count = (list) => (Array.isArray(list) ? list.length : 0);
  return [
    { words: data.pending_property_caption || '', media: count(data.pending_property_media) },
    ...(Array.isArray(data.pending_property_queue) ? data.pending_property_queue : []).map((entry) => ({ words: entry.caption || '', media: count(entry.media) }))
  ].filter((entry) => entry.words || entry.media);
};

// ------------------------------------------------- listings we turned down, in the stand-in database
const PICTURES = 'Please provide more pictures for the property that you\'re trying to sell.';
state.rejected = [];
state.covers = [];
const plainQuery = db.query;
db.query = async (sql, params = []) => {
  const q = String(sql).replace(/\s+/g, ' ').trim();
  if (/FROM properties WHERE agent_id = \$1::uuid AND status = 'rejected' AND source = 'whatsapp_employee_intake'/.test(q)) {
    return {
      rows: state.rejected.filter((row) => prop(row.id).status === 'rejected').map((row) => ({
        id: row.id, title: row.title, inquiry_reference: row.ref, moderation_reason: row.why, area: row.area, price: row.price,
        land_size_value: row.size, land_size_unit: row.unit, words: row.words, caption_sha256: route.employeeCaptionHash(row.words), turned_down_at: new RealDate(row.at).toISOString()
      }))
    };
  }
  if (/^SELECT id::text AS id, title, inquiry_reference, moderation_reason, moderation_stage, status FROM properties WHERE id = \$1::uuid AND agent_id = \$2::uuid/.test(q)) {
    const row = state.rejected.find((item) => item.id === params[0]);
    return { rows: row ? [{ id: row.id, title: row.title, inquiry_reference: row.ref, moderation_reason: row.why, moderation_stage: 'rejected', status: prop(row.id).status }] : [] };
  }
  if (/SET status = 'pending', moderation_stage = 'submitted'/.test(q)) {
    const row = prop(params[0]);
    if (!row || row.status !== 'rejected') return { rows: [], rowCount: 0 };
    row.status = 'pending';
    row.reopened = params[1];
    return { rows: [{ id: row.id }], rowCount: 1 };
  }
  if (/SET status = 'rejected', moderation_stage = \$2/.test(q)) {
    const row = prop(params[0]);
    if (row) { row.status = 'rejected'; delete row.reopened; }
    return { rows: [], rowCount: row ? 1 : 0 };
  }
  if (/^SELECT status FROM properties WHERE id = \$1::uuid AND agent_id = \$2::uuid/.test(q)) {
    const row = prop(params[0]);
    return { rows: row ? [{ status: row.status }] : [] };
  }
  if (/^WITH ranked AS/.test(q)) {
    const row = prop(params[0]);
    row.images = [...row.images.filter((url) => params[1].includes(url)), ...row.images.filter((url) => !params[1].includes(url))];
    return { rows: [], rowCount: 1 };
  }
  if (/^SELECT current_step, session_data FROM whatsapp_sessions WHERE phone = \$1/.test(q)) {
    const row = state.sessions.get(params[0]);
    return { rows: row ? [{ current_step: row.step, session_data: structuredClone(row.data) }] : [] };
  }
  if (/^SELECT session_data FROM whatsapp_sessions WHERE phone = \$1 AND \(\$2::boolean/.test(q)) {
    const row = state.sessions.get(params[0]);
    return { rows: row && (params[1] || row.data.agent_saved_reply_waiting || (params[2] && row.data.turned_down_placed)) ? [{ session_data: structuredClone(row.data) }] : [] };
  }
  if (/^UPDATE whatsapp_sessions SET session_data = \(session_data - 'turned_down_placed'\) \|\| \$2::jsonb WHERE phone = \$1/.test(q)) {
    const row = state.sessions.get(params[0]);
    if (row) { delete row.data.turned_down_placed; Object.assign(row.data, JSON.parse(params[1])); }
    return { rows: [], rowCount: row ? 1 : 0 };
  }
  return plainQuery(sql, params);
};
db.getClient = async () => ({ query: db.query, release() {} });

/** The one message that goes half a minute after the last photo of a burst. */
async function quiet(phone) {
  tick(30 * 1000);
  return route.buildEmployeeBatchSummary(phone, new RealDate(Date.now() - 10 * 60 * 1000).toISOString());
}

const DOWN = {
  kikyusa: { title: 'Land for sale in Kikyusa', area: 'Kikyusa', size: 2, unit: 'acres', price: 14000000, words: '2 ACRES IN KIKYUSA TOWN AT 14 MILLION EACH. located 2KM from kikyuusa town, electricity available, titled land' },
  kisoga: { title: 'Commercial land for sale in Kisoga', area: 'Kisoga', size: 20, unit: 'acres', price: 90000000, words: 'Commercial acres on main road in Mukono Kisoga. 20 acres on main road, suitable for many projects. Price per acre is ugx 90m', why: 'Rejected - other moderation issue. Please review the notes - please provide a cleaer picture f the land you\'re trying to sell' },
  kira: { title: 'Land for sale in Kira', area: 'Kira', size: 37, unit: 'acres', price: 750000000, words: 'Acres for sale in Kira town ( Mulawa ). 37 acres, suitable for many projects. Price per acre is ugx 750m' },
  mulawa: { title: 'Commercial land for sale in Kira-Mulawa', area: 'Kira-Mulawa', size: 10000, unit: 'sq_ft', price: 600000000, words: 'A commercial plot for sale in kira mulawa. 100*100 ft, with a private milo land title. Price is ugx 600m' },
  kitende: { title: 'Land for sale in Kitende', area: 'Kitende', size: 10000, unit: 'sq_ft', price: 110000000, words: 'A plot for sale in Kitende Entebbe road! 100* 100 ft, with a private milo land title on table. Price is ugx 110m only' },
  zigoti: { title: 'Land for sale in Zigoti', area: 'Zigoti', size: 2.15, unit: 'acres', price: 35000000, words: 'LAND FOR SALE 2 Acres 15 decimals at ugx 35m per acre in Mwera Mukande Zigoti mityana road with a land title' },
  kizungu: { title: 'Land for sale in Kizungu', area: 'Kizungu', size: 1.5, unit: 'acres', price: 4180000000, words: 'Acres for sale in makindye kizungu. 1.5 acres, with a title, swimming pool, old fashioned house. Price is $1.1m USD' }
};

/** Listings of this agent's that we turned down, each with the one picture it was turned down for. */
function turnedDown(names, whenMs) {
  return names.map((name, index) => {
    const row = DOWN[name];
    const id = `00000000-0000-4000-9000-${String(index + 1).padStart(12, '0')}`;
    state.props.push({ id, title: row.title, area: row.area, district: 'Wakiso', price: row.price, listing_type: 'land', status: 'rejected', images: [`https://media.test.invalid/old-${name}.jpg`], extra_fields: { media_sha256: [`old-${name}`], media_count: 1 } });
    state.rejected.push({ id, name, ...row, ref: `MK-20270101-AB${String(index + 1).padStart(4, '0')}`, why: row.why || PICTURES, at: whenMs + index * 1000 });
    return id;
  });
}
const down = (name) => prop(state.rejected.find((row) => row.name === name)?.id);
const notices = (phone) => route.agentPendingNotice(state.sessions.get(phone)?.data || {});
const DAY = '2027-01-01';
const ms = (time) => RealDate.parse(`${DAY}T${time}Z`);
const settle = async () => { for (let i = 0; i < 20; i += 1) await new Promise((done) => setImmediate(done)); };

// The three adverts of his that waited for a detail that afternoon, each with its photo.
const WAITING_ADVERTS = [
  ['04:50:00', 'image', '6 Two bedrooms \n4 one bedroom \nRent 1.5m and 2.5m\nTotal income 21 million \nSelling price 2.3 billion @all'],
  ['04:50:20', 'image', 'Quick sale at Kitooke\n\n*A plot for sale in Kitooke*\n\n* 12 decimals in a strategic location with a private milo land title\n\n*Price 88m* negotiable']
];

test.beforeEach(() => { state.rejected.length = 0; });

// ------------------------------------------------------------ 1. the place written on the first photo

test('four photos, the first saying "Kitende": they go on it, whatever else of his waits, and it is back for review', async () => {
  const phone = '256700000601';
  agentOn(phone, { name: 'testa one' });
  posting(phone);
  await burst(phone, DAY, WAITING_ADVERTS);
  const before = waitingFor(phone);
  assert.ok(before.length >= 2, JSON.stringify(before));
  turnedDown(['kikyusa', 'kisoga', 'kira', 'mulawa', 'kitende', 'zigoti', 'kizungu'], ms('11:20:00'));
  const early = await burst(phone, DAY, [['12:30:00', 'image', 'Kitende'], ['12:30:01', 'image'], ['12:30:01', 'image'], ['12:30:02', 'image']]);
  assert.deepStrictEqual(early, [], 'nothing per photo');
  const reply = await quiet(phone);
  const kitende = down('kitende');
  assert.strictEqual(kitende.status, 'pending');
  assert.strictEqual(kitende.images.length, 5, 'its old picture and the four new ones');
  assert.doesNotMatch(kitende.images[0], /old-kitende/, 'the new ones come first');
  assert.match(kitende.reopened, /after it was turned down \(Please provide more pictures/);
  assert.match(reply, /^📸 Thank you Testa! I've added your 4 photos to \*Land for sale in Kitende\* and sent it back to our team for review\./);
  assert.match(reply, /Still waiting for better pictures: .*Kikyusa.*Send each one's the same way, with its place written on the first photo\.$/);
  for (const name of ['Kikyusa', 'Kisoga', 'Kira \\(37 acres\\)', 'Kira-Mulawa', 'Zigoti', 'Kizungu']) assert.match(reply, new RegExp(name));
  assert.doesNotMatch(reply.split('Still waiting')[1], /Kitende/);
  assert.doesNotMatch(reply, /not saved yet/, 'the adverts that waited before are not raised again');
  assert.strictEqual(await quiet(phone), notices(phone), 'said once');
  assert.deepStrictEqual(waitingFor(phone), before, 'the adverts that wait are as they were');
  for (const name of ['kikyusa', 'kisoga', 'kira', 'mulawa', 'zigoti', 'kizungu']) assert.strictEqual(down(name).images.length, 1, name);
  await settle();
  const told = state.team.filter((note) => /sent new pictures for a listing we turned down/.test(note.body));
  assert.strictEqual(told.length, 1, 'the team is told once');
  assert.match(told[0].body, /4 photos added, and it is back in review/);
});

test('two of them in one go: each gets its own photos, and he hears once', async () => {
  const phone = '256700000602';
  agentOn(phone, { name: 'testa two' });
  posting(phone);
  turnedDown(['kitende', 'zigoti'], ms('11:20:00'));
  const early = await burst(phone, DAY, [
    ['12:30:00', 'image', 'kitende 100 by 100'], ['12:30:01', 'image'],
    ['12:30:02', 'image', 'Zigoti land'], ['12:30:02', 'image'], ['12:30:03', 'video']
  ]);
  assert.deepStrictEqual(early, []);
  const reply = await quiet(phone);
  assert.strictEqual(down('kitende').images.length, 3);
  assert.strictEqual(mediaOf(down('zigoti')).photos, 3);
  assert.strictEqual(mediaOf(down('zigoti')).videos, 1);
  assert.match(reply, /these are back with our team for review:\n1 · \*Land for sale in Kitende \(100 by 100 ft\)\* \(2 photos\)\n2 · \*Land for sale in Zigoti \(2\.15 acres\)\* \(2 photos and 1 video\)/);
  assert.match(reply, /As soon as each one is approved it goes live/);
  assert.strictEqual(await quiet(phone), '');
});

test('the place on the last photo of the album, or before any posting session is open', async () => {
  const phone = '256700000603';
  agentOn(phone, { name: 'testa three' });
  turnedDown(['zigoti'], ms('11:20:00'));
  // No session at all: he writes again the next day.
  await burst(phone, DAY, [['12:30:00', 'image'], ['12:30:01', 'image'], ['12:30:01', 'image', 'Zigoti']]);
  assert.strictEqual(down('zigoti').status, 'pending');
  assert.strictEqual(down('zigoti').images.length, 4, JSON.stringify(waitingFor(phone)));
  assert.match(await quiet(phone), /^📸 Thank you Testa! I've added your 3 photos to \*Land for sale in Zigoti\*/);
  // Something typed before then is answered with it.
  await burst(phone, DAY, [['12:32:00', 'image', 'zigoti']]);
  assert.strictEqual(await route.withAgentHeldReplies(phone, 'You are welcome.', { typed: true }), '📸 Added to *Land for sale in Zigoti* as well.\n\nYou are welcome.');
  assert.strictEqual(await quiet(phone), '');
});

test('a place two of them share is asked about, and the size answers', async () => {
  const phone = '256700000604';
  agentOn(phone, { name: 'testa four' });
  posting(phone);
  turnedDown(['kira', 'mulawa', 'kitende'], ms('11:20:00'));
  await burst(phone, DAY, [['12:30:00', 'image', 'Kira mulawa'], ['12:30:01', 'image']]);
  assert.strictEqual(down('kira').status, 'rejected');
  assert.strictEqual(down('mulawa').status, 'rejected');
  const asked = await quiet(phone);
  assert.match(asked, /^📸 Got your 2 photos — thank you!\n\nWhich of these are they for\? Reply with its number or its place, and I will add them/);
  assert.match(asked, /1 · Land for sale in Kira \(37 acres\)\n2 · Commercial land for sale in Kira-Mulawa \(100 by 100 ft\)/);
  assert.doesNotMatch(asked, /Kitende/);
  const reply = await send(phone, { body: 'The 37 acres' });
  assert.match(reply.message, /I've added your 2 photos to \*Land for sale in Kira\*/);
  assert.strictEqual(down('kira').images.length, 3);
  assert.strictEqual(down('mulawa').images.length, 1);
});

// ------------------------------------------------------------ 2. photos with no words

test('photos with no words, after we turned eight down and with other adverts waiting: every one is offered, and the place answers', async () => {
  const phone = '256700000605';
  agentOn(phone, { name: 'testa five' });
  posting(phone);
  await burst(phone, DAY, WAITING_ADVERTS);
  const before = waitingFor(phone);
  turnedDown(['kikyusa', 'kisoga', 'kira', 'mulawa', 'kitende', 'zigoti', 'kizungu'], ms('11:20:00'));
  await burst(phone, DAY, [['12:30:00', 'image'], ['12:30:01', 'image'], ['12:30:01', 'image']]);
  const asked = await quiet(phone);
  assert.match(asked, /^📸 Got your 3 photos — thank you!/);
  assert.strictEqual((asked.match(/^\d+ · /gm) || []).length, 7, asked);
  assert.match(asked, /2 · Commercial land for sale in Kisoga \(20 acres\)/, 'the one whose reason was mistyped too');
  assert.match(asked, /A different property\? Tell me what it is, rent or sale, the area and district, and the price\./);
  assert.doesNotMatch(asked, /not saved yet/);
  const reply = await send(phone, { body: 'For kisoga' });
  assert.match(reply.message, /^📸 Thank you Testa! I've added your 3 photos to \*Commercial land for sale in Kisoga\* \(Ref MK-20270101-AB0002\) and sent it back to our team for review\./);
  assert.match(reply.message, /Still waiting for better pictures: Kikyusa, Kira \(37 acres\)/);
  assert.strictEqual(down('kisoga').images.length, 4);
  assert.deepStrictEqual(waitingFor(phone).map((entry) => [entry.words, entry.media]).sort(), before.map((entry) => [entry.words, entry.media]).sort(), 'what waited still waits');

  // Three more, and a number this time.
  tick(10 * 60 * 1000);
  await burst(phone, DAY, [['12:45:00', 'image'], ['12:45:01', 'image']]);
  const second = await quiet(phone);
  assert.match(second, /^📸 Got your 2 photos/);
  assert.match(second, /· More of Commercial land for sale in Kisoga \(20 acres\)/);
  const number = second.split('\n').find((line) => /Zigoti/.test(line)).match(/^\d+/)[0];
  const zigoti = await send(phone, { body: number });
  assert.match(zigoti.message, /to \*Land for sale in Zigoti\*/);
  assert.strictEqual(down('zigoti').images.length, 3);
  assert.strictEqual(down('kisoga').images.length, 4, 'the first one keeps only its own');
});

test('a new property is still a new property', async () => {
  const phone = '256700000606';
  agentOn(phone, { name: 'testa six' });
  posting(phone);
  turnedDown(['kitende', 'zigoti'], ms('11:20:00'));
  // Its words on the first photo, and two more straight behind them.
  const replies = await burst(phone, DAY, [['12:30:00', 'image', '3 bedroom house for sale in Kitende Entebbe road, 15 decimals, 320m'], ['12:30:01', 'image'], ['12:30:01', 'image']]);
  const house = property(/house for sale in Kitende/i);
  assert.ok(house, replies.join('\n---\n'));
  assert.strictEqual(house.images.length, 3);
  assert.strictEqual(down('kitende').status, 'rejected');
  assert.strictEqual(down('kitende').images.length, 1);
  // Photos first, and the description when he is asked which they are.
  await burst(phone, DAY, [['13:30:00', 'image'], ['13:30:01', 'image']]);
  assert.match(await quiet(phone), /Which of these are they for\?/);
  await send(phone, { body: '2 bedroom house for sale in Nansana, Wakiso, 50 by 100, 150m' });
  const nansana = property(/Nansana/);
  assert.ok(nansana);
  assert.strictEqual(nansana.images.length, 2);
  assert.strictEqual(down('zigoti').images.length, 1);
});

test('one turned down, nothing else waiting: YES as before, and the next ones are its too', async () => {
  const phone = '256700000607';
  agentOn(phone, { name: 'testa seven' });
  posting(phone);
  turnedDown(['kitende'], ms('11:20:00'));
  await burst(phone, DAY, [['12:30:00', 'image'], ['12:30:01', 'image']]);
  assert.match(await quiet(phone), /Are they the new photos for \*Land for sale in Kitende\* \(Ref MK-20270101-AB0001\), which we couldn't put up for its pictures\? Reply \*YES\*/);
  const yes = await send(phone, { body: 'Yes' });
  assert.match(yes.message, /I've added your 2 photos to \*Land for sale in Kitende\* \(Ref MK-20270101-AB0001\)/);
  assert.match(yes.message, /As soon as it is approved it goes live under your name/);
  await burst(phone, DAY, [['12:40:00', 'image']]);
  assert.strictEqual(await quiet(phone), '📸 Added to *Land for sale in Kitende* as well.');
  assert.strictEqual(down('kitende').images.length, 4);
  assert.deepStrictEqual(waitingFor(phone), []);
});

// ------------------------------------------------------------ 3. the same advert again

test('the same advert with the same photo is answered, not saved again; with new ones behind it, it is back for review', async () => {
  const phone = '256700000608';
  agentOn(phone, { name: 'testa eight' });
  posting(phone);
  turnedDown(['kikyusa', 'zigoti'], ms('11:20:00'));
  const sent = { photo: await jpeg() };
  const crypto = require('node:crypto');
  const sha = crypto.createHash('sha256').update(Buffer.from(sent.photo.split(',')[1], 'base64')).digest('hex');
  down('kikyusa').extra_fields.media_sha256 = [sha];
  const count = state.props.length;
  const message = async (body, photo, extra = {}) => {
    const current = state.sessions.get(phone);
    const reply = await route.handleEmployeeWhatsappIntake({
      phone,
      body,
      mediaUrl: '',
      runtime: { provider: 'web_bridge', mediaType: 'image/jpeg', mediaCount: 1, photoCandidates: [{ data_url: photo, mime_type: 'image/jpeg', width: 640, height: 480 }], mediaCandidates: [], mediaWaiting: 0, describedWaiting: 0, senderMs: Date.now(), ...extra },
      inboundMessageId: `wamid-same-${made += 1}`,
      session: { current_step: current.step, session_data: { ...current.data } }
    });
    return reply;
  };
  at(`${DAY}T12:30:00Z`);
  await message(DOWN.kikyusa.words, sent.photo);
  const same = await quiet(phone);
  assert.strictEqual(state.props.length, count, 'no second copy');
  assert.strictEqual(down('kikyusa').status, 'rejected', 'still waiting for better pictures');
  assert.match(same, /^👍 I have this one: \*Land for sale in Kikyusa\*\. It needs better pictures before it can go up, and this is the same photo as before\./);
  assert.match(same, /Please send new ones in daylight: the land itself, the road to it and its boundaries, or a short video, with \*Kikyusa\* written on the first one\./);

  tick(5 * 60 * 1000);
  await message(DOWN.kikyusa.words, await jpeg());
  const fresh = await quiet(phone);
  assert.strictEqual(state.props.length, count, 'the same listing, not a new one');
  assert.strictEqual(down('kikyusa').status, 'pending');
  assert.match(fresh, /I've added your 1 photo to \*Land for sale in Kikyusa\* and sent it back/);
  assert.match(fresh, /Still waiting for better pictures: Zigoti\. Send them the same way, with the place written on the first photo\./);
});

test('the same advert typed with no photo waits for new ones, and they are its own', async () => {
  const phone = '256700000609';
  agentOn(phone, { name: 'testa nine' });
  posting(phone);
  turnedDown(['kitende', 'zigoti'], ms('11:20:00'));
  at(`${DAY}T12:30:00Z`);
  const reply = await send(phone, { body: DOWN.zigoti.words });
  assert.match(reply.message, /^👍 I have this one: \*Land for sale in Zigoti\*\. It needs better pictures before it can go up\./);
  assert.match(reply.message, /with \*Zigoti\* written on the first one/);
  assert.deepStrictEqual(waitingFor(phone), [], 'not kept as another property');
  tick(40 * 1000);
  await send(phone, { image: true });
  assert.match(await quiet(phone), /I've added your 1 photo to \*Land for sale in Zigoti\*/);
  assert.strictEqual(down('zigoti').images.length, 2);
  assert.strictEqual(down('kitende').images.length, 1);
});

// ------------------------------------------------------------ 4. answers to what our own team asked

test('"Kyanja is 1.8bn", to our own question, is an answer for the team, and never a new property', async () => {
  const personThread = require('../services/whatsappPersonThreadService');
  const asked = 'Hello Testa. Three questions:\n• Your 2.4 acres in Kyanja are live at UGX 1.8BN. You also sent them at 1.7BN: which price is right?\n• Your units at UGX 2.3BN: which area are they in?\n• The 7 photos you sent at 12:29 am: which property are they?';
  const typedByTeam = personThread.lastTypedByTeam;
  const picture = (name) => ({ kind: 'image', mimeType: 'image/jpeg', url: `https://media.test.invalid/${name}.jpg`, sha256: Buffer.from(name.padEnd(32, '0')).toString('hex'), publicEligible: true });
  let person = 700;
  const answer = async (body) => {
    person += 1;
    const phone = `256700000${person}`;
    state.sessions.clear(); state.props.length = 0; state.rejected.length = 0;
    agentOn(phone, { name: 'testa ten' });
    posting(phone);
    at(`${DAY}T16:00:00Z`);
    Object.assign(state.sessions.get(phone).data, {
      pending_property_caption: WAITING_ADVERTS[0][2], pending_caption_sender_ms: ms('04:50:00'), pending_property_media: [picture('block')], pending_property_media_stored_at: `${DAY}T04:50:00.000Z`,
      pending_property_queue: [{ caption: '', media: [1, 2, 3, 4, 5, 6, 7].map((n) => picture(`loose${n}`)), storedAt: `${DAY}T04:50:00.000Z`, senderMs: ms('04:50:00') }]
    });
    turnedDown(['kitende', 'zigoti'], ms('11:20:00'));
    const reply = await send(phone, { body });
    return { phone, reply, made: state.props.filter((row) => !state.rejected.some((item) => item.id === row.id)), notes: [...route.agentTalkNotes.values()].flatMap((note) => note.lines || []) };
  };
  personThread.lastTypedByTeam = async () => ({ text: asked, at: new RealDate(ms('15:50:00')).toISOString() });
  try {
    for (const body of ['Kyanja is 1.8bn', '1.8bn', '1. 1.8bn\n2. Naalya\n3. Kitende', 'Kyanja 1.8bn. Units in Naalya. The photos are for Kitende']) {
      const { reply, made, notes } = await answer(body);
      assert.deepStrictEqual(made.map((row) => row.title), [], body);
      assert.match(reply.message, /^👍 Thank you, Testa\. I have passed your answer to our team, so you do not need to send it again\.$/, body);
      assert.ok(notes.includes(body), 'the team hears his words');
    }
    // What the assistant can do with certainty, it does.
    const units = await answer('Naalya');
    assert.strictEqual(units.made.length, 1);
    assert.strictEqual(units.made[0].area, 'Naalya');
    assert.strictEqual(units.made[0].images.length, 1, 'with its own photo');
    const photos = await answer('The 7 photos are for Kitende');
    assert.strictEqual(photos.made.length, 0);
    assert.match(photos.reply.message, /I've added your 7 photos to \*Land for sale in Kitende\*/);
    assert.strictEqual(down('kitende').images.length, 8);
    assert.deepStrictEqual(waitingFor(photos.phone).map((entry) => entry.media), [1], 'the units still wait, with their own photo');
    const described = await answer('The photos are land in Gayaza 50 by 100 at 60m');
    assert.strictEqual(described.made.length, 1);
    assert.match(described.made[0].title, /Land for sale in Gayaza/);
    assert.strictEqual(described.made[0].images.length, 7);
    // The morning after, the assistant's own list of what is not saved yet has gone out since.
    const query = db.query;
    db.query = async (sql, params = []) => (/FROM whatsapp_messages/.test(String(sql)) && /direction = 'outbound'/.test(String(sql))
      ? { rows: [{ text: '📝 I have 2 properties from you that are not saved yet:\n\n1. 2-bed property for sale (UGX 2,300,000,000)\n   needs: the *area and district* — e.g. Kira, Wakiso\n\n2. 7 photos with no description\n   needs: what it is, rent or sale, area and district, price\n\nReply with what the first one needs and I will add it, then the next.', created_at: new RealDate(ms('15:55:00')).toISOString() }] }
      : query(sql, params));
    try {
      for (const body of ['Kyanja is 1.8bn', '1.8bn']) {
        const { reply, made } = await answer(body);
        assert.strictEqual(made.length, 0, `${body}, after the list`);
        assert.match(reply.message, /^👍 Thank you, Testa\. I have passed your answer to our team/, body);
      }
      const area = await answer('Naalya');
      assert.strictEqual(area.made.length, 1);
      assert.strictEqual(area.made[0].area, 'Naalya', 'the one thing the list asks for first');
      const place = await answer('Kitende');
      assert.strictEqual(place.made.length, 1);
      assert.strictEqual(place.made[0].area, 'Kitende', 'and a place alone answers the list, not the photos');
    } finally {
      db.query = query;
    }
  } finally {
    personThread.lastTypedByTeam = typedByTeam;
  }
});

test('what points at our own message is an answer to it; an advert is an advert', () => {
  const ours = [
    'When you have a minute, four from Wednesday night still need a few words from you:',
    '1. Kawempe Tula, 25 double rooms: the price',
    '2. The land in the 9 photos and video from 9:59pm, with a brick building: the place, the size and the price',
    '3. The new building with the paved yard, in your 10:02pm video: is it a petrol station to rent at about UGX 12M a month, and where is it?',
    '4. The 3-storey block in your 10:04pm video: for sale or rent, where, and the price',
    'We have all the photos and videos, so you don\'t need to send them again.'
  ].join('\n');
  for (const answer of [
    '1. 350m\n2. Seguku 50 by 100, 90m', '1. 350m 2. Seguku 50 by 100, 90m', 'No 2 is Seguku, 50 by 100 at 90m', 'number one is 350m', 'for the second one, Seguku 50 by 100 at 90m',
    'The 3 storeyed block is for sale in Kyanja at 900m', 'Petrol station is in Mukono, 12m per month', 'The last one is for sale, Kyanja 900m'
  ]) assert.strictEqual(route.pointsAtOurMessage(answer, ours), true, answer);
  for (const advert of [
    '3 bedroom house for sale in Kira, 15 decimals, 250m', 'Land for sale in Seguku 50 by 100, 90m', '2.5 acres in Kyanja at 1.8bn', 'Rentals for sale in Kawempe, 10 double rooms, 350m',
    '2 bedrooms for rent in Najjera, 800k per month', 'Plots for sale in Gayaza, 50 by 100, from 25m. Ready titles',
    'Petrol station for sale in Luweero, 2bn', 'Apartment block for sale in Nsambya, 16 units, 1.3bn', '3 storeyed building for sale in Ntinda, 4bn'
  ]) assert.strictEqual(route.pointsAtOurMessage(advert, ours), false, advert);
});

test('four questions of ours about photos we already have: his answers go to the team, and he is not asked for photos', async () => {
  const personThread = require('../services/whatsappPersonThreadService');
  const typedByTeam = personThread.lastTypedByTeam;
  const ours = [
    'Four still need a few words from you:', '1. Kawempe Tula, 25 double rooms: the price', '2. The land in the 9 photos, with a brick building: the place, the size and the price',
    '3. The new building with the paved yard: is it a petrol station to rent at about UGX 12M a month, and where is it?', '4. The 3-storey block: for sale or rent, where, and the price',
    'We have all the photos and videos, so you don\'t need to send them again.'
  ].join('\n');
  personThread.lastTypedByTeam = async () => ({ text: ours, at: new RealDate(ms('12:15:00')).toISOString() });
  let person = 750;
  const say = async (list) => {
    person += 1;
    const phone = `256700000${person}`;
    state.sessions.clear(); state.props.length = 0; state.rejected.length = 0;
    for (const waiting of route.agentTalkNotes.values()) if (waiting.timer) clearTimeout(waiting.timer);
    route.agentTalkNotes.clear();
    agentOn(phone, { name: 'testa eleven' });
    posting(phone);
    const replies = await burst(phone, DAY, list);
    return { replies, notes: [...route.agentTalkNotes.values()].flatMap((note) => note.lines || []), made: state.props.slice() };
  };
  try {
    for (const words of ['Kawempe tula 350m', '1. 350m\n2. Seguku 50 by 100, 90m\n3. Yes. Mukono town\n4. For sale in Kyanja 900m', 'The 3 storeyed block is for sale in Kyanja at 900m', 'Yes its a petrol station to rent', 'It is for sale in kyanja 900m', 'Its in Mukono town']) {
      const { replies, notes, made } = await say([['14:30:00', 'text', words]]);
      assert.deepStrictEqual(replies, ['👍 Thank you, Testa. I have passed your answer to our team, so you do not need to send it again.'], words);
      assert.deepStrictEqual(notes, [words]);
      assert.strictEqual(made.length, 0);
    }
    // Talk is left for the person, without a word.
    for (const words of ['Good evening', 'I will send tomorrow', 'Hope you are doing well', 'Tuesday at 2:00 pm is fine']) {
      const { replies, notes } = await say([['14:30:00', 'text', words]]);
      assert.deepStrictEqual(replies, [], words);
      assert.deepStrictEqual(notes, [words]);
    }
    // A new property is still one, and so are words for photos he has just sent.
    const fresh = await say([['14:30:00', 'text', '3 bedroom house for sale in Kira, 15 decimals, 250m']]);
    assert.match(fresh.replies.join('\n'), /Got the details for your 3-bed house for sale in Kira/);
    const described = await say([['14:30:00', 'image'], ['14:30:01', 'image'], ['14:30:20', 'text', 'Its a 3 bedroom house for sale in Kira 250m']]);
    assert.strictEqual(described.made.length, 1);
    assert.strictEqual(described.made[0].images.length, 2);
  } finally {
    personThread.lastTypedByTeam = typedByTeam;
  }
});

// ------------------------------------------------------------ 5. the place typed apart from its photos

const loosePicture = (name) => ({ kind: 'image', mimeType: 'image/jpeg', url: `https://media.test.invalid/${name}.jpg`, sha256: Buffer.from(name.padEnd(32, '0')).toString('hex'), publicEligible: true });

/** An agent with an older advert waiting for its area and three photos of this morning with no words. */
function withOlderOnesWaiting(phone, { ids = ['1', '2', '3'] } = {}) {
  agentOn(phone, { name: 'testa twelve' });
  posting(phone);
  Object.assign(state.sessions.get(phone).data, {
    property_ids: ids.map((id) => `00000000-0000-4000-7000-00000000000${id}`),
    employee_batch_descriptions: ids.map((id) => `seen-${id}`),
    pending_property_caption: WAITING_ADVERTS[0][2], pending_caption_sender_ms: ms('04:50:00'), pending_property_media: [loosePicture('block')], pending_property_media_stored_at: `${DAY}T04:50:00.000Z`,
    pending_property_queue: [{ caption: '', media: [1, 2, 3].map((n) => loosePicture(`loose${n}`)), storedAt: `${DAY}T04:50:00.000Z`, senderMs: ms('04:50:00') }]
  });
}

test('"Kitende 100 by 100", and then its photos: they are its own, and nobody asks him which', async () => {
  for (const [person, words, first] of [[711, 'Kitende 100 by 100', '12:30:10'], [712, 'kitende', '12:34:00'], [713, 'These are the photos for kitende', '12:30:10']]) {
    const phone = `256700000${person}`;
    state.sessions.clear(); state.props.length = 0; state.rejected.length = 0;
    withOlderOnesWaiting(phone);
    turnedDown(['kikyusa', 'kitende', 'zigoti'], ms('11:20:00'));
    const [asked] = await burst(phone, DAY, [['12:30:00', 'text', words]]);
    assert.strictEqual(asked, [
      '👍 *Land for sale in Kitende* (100 by 100 ft). Send its new photos or a short video now, and I will add them and send it back to our team for review.',
      '',
      'If you mean the 3 photos you sent before with no words, reply *YES* and I will add those.'
    ].join('\n'), words);
    await burst(phone, DAY, [[first, 'image'], [first, 'image']]);
    assert.match(await quiet(phone), /I've added your 2 photos to \*Land for sale in Kitende\* and sent it back to our team for review/, words);
    assert.strictEqual(down('kitende').images.length, 3, words);
    assert.deepStrictEqual(waitingFor(phone).map((entry) => entry.media).sort(), [1, 3], 'what waited still waits');
  }
});

test('YES: he meant the ones he sent before; and with the photos right behind the words nothing is asked', async () => {
  const phone = '256700000714';
  withOlderOnesWaiting(phone);
  turnedDown(['kikyusa', 'kitende'], ms('11:20:00'));
  await burst(phone, DAY, [['12:30:00', 'text', 'Kitende 100 by 100']]);
  tick(60 * 1000);
  const yes = await send(phone, { body: 'Yes' });
  assert.match(yes.message, /I've added your 3 photos to \*Land for sale in Kitende\* \(Ref MK-20270101-AB0002\)/);
  assert.strictEqual(down('kitende').images.length, 4);
  assert.deepStrictEqual(waitingFor(phone).map((entry) => entry.media), [1]);

  const other = '256700000715';
  state.props.length = 0; state.rejected.length = 0;
  withOlderOnesWaiting(other);
  turnedDown(['kikyusa', 'kitende'], ms('11:20:00'));
  const early = await burst(other, DAY, [['12:30:00', 'text', 'Kitende'], ['12:30:01', 'image'], ['12:30:02', 'video']]);
  assert.deepStrictEqual(early, []);
  assert.match(await quiet(other), /I've added your 1 photo and 1 video to \*Land for sale in Kitende\*/);
});

test('a place alone is the area of his other advert when that is what we have just asked', async () => {
  const phone = '256700000716';
  withOlderOnesWaiting(phone);
  turnedDown(['kikyusa', 'kitende'], ms('11:20:00'));
  at(`${DAY}T12:30:00Z`);
  const query = db.query;
  db.query = async (sql, params = []) => (/FROM whatsapp_messages/.test(String(sql)) && /direction = 'outbound'/.test(String(sql))
    ? { rows: [{ text: '📝 Got your 1 photo for the 2-bed property for sale (UGX 2,300,000,000).\n\nI just need:\n• the *area and district* — e.g. Kira, Wakiso', created_at: new RealDate(ms('12:20:00')).toISOString() }] }
    : query(sql, params));
  try {
    await send(phone, { body: 'Kitende' });
  } finally {
    db.query = query;
  }
  const block = state.props.find((row) => row.status === 'pending');
  assert.strictEqual(block?.area, 'Kitende');
  assert.strictEqual(Number(block.price), 2300000000);
  assert.strictEqual(down('kitende').status, 'rejected');
});

// ------------------------------------------------------------ 6. each new advert keeps its own photos while older ones wait

test('a new advert and its photos, in any order, with an older advert and older photos waiting', async () => {
  const words = '3 bedroom house for sale in Kira, 15 decimals, 250m';
  const orders = [
    ['on the first photo', [['12:30:00', 'image', words], ['12:30:01', 'image'], ['12:30:01', 'image']]],
    ['on the first, the others 40 seconds on', [['12:30:00', 'image', words], ['12:30:40', 'image'], ['12:30:41', 'image']]],
    ['on the last photo', [['12:30:00', 'image'], ['12:30:01', 'image'], ['12:30:01', 'image', words]]]
  ];
  let person = 720;
  for (const turned of [true, false]) {
    for (const ids of [['1', '2', '3'], []]) {
      for (const [label, list] of orders) {
        person += 1;
        const phone = `256700000${person}`;
        const which = `${label}, turned down: ${turned}, listings in the chat: ${ids.length}`;
        state.sessions.clear(); state.props.length = 0; state.rejected.length = 0;
        withOlderOnesWaiting(phone, { ids });
        if (turned) turnedDown(['kikyusa', 'kitende'], ms('11:20:00'));
        await burst(phone, DAY, list);
        const notice = await quiet(phone);
        const house = state.props.find((row) => row.status === 'pending');
        assert.strictEqual(house?.images.length, 3, `${which}: its own three, and none of this morning's`);
        assert.doesNotMatch(notice, /Which of these are they for/, which);
        assert.deepStrictEqual(waitingFor(phone).map((entry) => entry.media).sort(), [1, 3], `${which}: what waited still waits`);
      }
    }
  }
});

test('an advert typed, and its photos ten seconds later: they go on it, though an older one has come to the front since', async () => {
  const phone = '256700000740';
  withOlderOnesWaiting(phone);
  delete state.sessions.get(phone).data.pending_property_queue;
  turnedDown(['kikyusa', 'kitende'], ms('11:20:00'));
  // Another one waits behind it, and has its photo.
  state.sessions.get(phone).data.pending_property_queue = [{ caption: WAITING_ADVERTS[1][2], media: [loosePicture('kitooke')], storedAt: `${DAY}T04:50:20.000Z`, senderMs: ms('04:50:20') }];
  await burst(phone, DAY, [['12:30:00', 'text', '3 bedroom house for sale in Kira, 15 decimals, 250m'], ['12:30:10', 'image'], ['12:30:11', 'image']]);
  await quiet(phone);
  const house = state.props.find((row) => row.status === 'pending' && /Kira/.test(row.title));
  assert.strictEqual(house?.images.length, 2);
  assert.deepStrictEqual(waitingFor(phone).map((entry) => entry.media), [1, 1]);
});

