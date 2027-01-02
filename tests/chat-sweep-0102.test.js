'use strict';

/**
 * 2 Jan 2027: what the night's and the morning's chats taught.
 *
 * - An agent sent eleven photos with no words, four adverts, then six, eleven
 *   and eleven more photos. The last twenty-eight, of three other places, went
 *   onto the block of flats saved before them, without a word, and it went
 *   live showing a bungalow and somebody's maize.
 * - "Residential house in abox shape for sale … Plot size 100×50fts" went live
 *   as land, and ten flats at 2.5bn were "2.5BN a plot".
 * - "What about around Ndejje Entebbe road", from a renter at three in the
 *   morning, was answered with homes all along Entebbe Road.
 * - Every agent was asked for an ID and a photo; three of them had photos of a
 *   property waiting, where an ID would have been taken for one more.
 * - "Bujuko ewamitanda50by100fts 30mwith title" was asked for its price twice.
 * - An agent's answer to our own question was searched, made a request, and the
 *   request was passed to him.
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
// What each picture is, in turn, when a test says so; a property otherwise.
const verdicts = [];
let classified = 0;
ai.classifyAgentUploadImage = async () => { classified += 1; return verdicts.shift() || { subject: 'property', confidence: 0.9 }; };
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

// ------------------------------------------------- live listings, and what we asked an agent for
const idFiles = [];
const shelfQuery = db.query;
db.query = async (sql, params = []) => {
  const q = String(sql).replace(/\s+/g, ' ').trim();
  if (/^SELECT id, status, price, area, district, extra_fields->>'source_caption_sha256' AS caption_hash/.test(q)) {
    return {
      rows: state.props.filter((row) => row.live).map((row) => ({
        id: row.id, status: row.status, price: row.price, area: row.area, district: row.district,
        caption_hash: route.employeeCaptionHash(row.words), source_caption: row.words, video_url: '', youtube_video_id: '', tiktok_video_id: '',
        phone_digits: String(state.agent?.phone || '').replace(/\D/g, '').slice(-9), created_at: new RealDate(ms('00:00:00')).toISOString()
      }))
    };
  }
  if (/^SELECT id::text AS id, title, area, status FROM properties WHERE id = \$1::uuid AND agent_id = \$2::uuid/.test(q)) {
    const row = prop(params[0]);
    return { rows: row ? [{ id: row.id, title: row.title, area: row.area, status: row.status }] : [] };
  }
  if (/^SELECT p\.id, p\.title, p\.inquiry_reference, p\.extra_fields, p\.agent_id::text AS agent_id/.test(q)) {
    const row = prop(params[0]);
    return { rows: row && row.status === 'approved' ? [{ id: row.id, title: row.title, inquiry_reference: row.ref || '', extra_fields: row.extra_fields, agent_id: state.agent.id, phone_digits: '', image_count: row.images.length }] : [] };
  }
  if (/^SELECT id FROM properties WHERE id = \$1 AND status = 'approved' FOR UPDATE/.test(q)) {
    const row = prop(params[0]);
    return { rows: row && row.status === 'approved' ? [{ id: row.id }] : [] };
  }
  if (/^SELECT title, status FROM properties WHERE id = \$1::uuid LIMIT 1/.test(q)) {
    const row = prop(params[0]);
    return { rows: row ? [{ title: row.title, status: row.status }] : [] };
  }
  if (/^UPDATE whatsapp_sessions SET session_data = session_data - 'agent_repeat_advert' WHERE phone = \$1/.test(q)) {
    const row = state.sessions.get(params[0]);
    if (row) delete row.data.agent_repeat_advert;
    return { rows: [], rowCount: row ? 1 : 0 };
  }
  if (/^SELECT 1 FROM whatsapp_messages WHERE user_phone = ANY\(\$1::text\[\]\) AND direction = 'outbound' AND created_at > NOW\(\) - make_interval/.test(q)) {
    state.askedLookups = (state.askedLookups || 0) + 1;
    assert.ok(params[2].includes('%clear photo of your national ID%'));
    return { rows: state.askedForId ? [{ '?column?': 1 }] : [] };
  }
  if (/^SELECT \(COALESCE\(BTRIM\(a\.profile_photo_url\), ''\) <> ''\) AS has_photo/.test(q)) {
    return { rows: [{ has_photo: Boolean(state.agentHas?.photo), has_id: Boolean(state.agentHas?.id), has_back: Boolean(state.agentHas?.back) }] };
  }
  if (/^UPDATE properties SET extra_fields = COALESCE\(extra_fields, '\{\}'::jsonb\) \|\| jsonb_build_object\( 'agent_corrections'/.test(q)) {
    const row = prop(params[0]);
    if (!row) return { rows: [] };
    row.notes = [...(row.notes || []), params[3]];
    return { rows: [{ title: row.title }] };
  }
  if (/^INSERT INTO agent_identity_files/.test(q)) {
    const row = { id: `dddddddd-0000-4000-8000-00000000000${idFiles.length + 1}`, agent_id: params[0], kind: params[1], archived_reason: params[11], waiting: true };
    idFiles.push(row);
    return { rows: [{ id: row.id, kind: row.kind }] };
  }
  if (/^SELECT id, kind FROM agent_identity_files WHERE id::text = \$1/.test(q)) {
    const file = idFiles.find((item) => item.id === params[0] && item.archived_reason === params[2]);
    return { rows: file ? [{ id: file.id, kind: file.kind }] : [] };
  }
  if (/^UPDATE agent_identity_files SET archived_at = NULL/.test(q)) {
    const file = idFiles.find((item) => item.id === params[0]);
    if (file) { file.waiting = false; file.archived_reason = null; }
    return { rows: [], rowCount: file ? 1 : 0 };
  }
  return shelfQuery(sql, params);
};
db.getClient = async () => ({ query: db.query, release() {} });

/** A live listing of this agent's. */
function live({ title, area, price, words, district = 'Wakiso' }) {
  const id = `00000000-0000-4000-a000-${String(state.props.length + 1).padStart(12, '0')}`;
  state.props.push({ id, live: true, title, area, district, price, words, listing_type: 'land', status: 'approved', images: [`https://media.test.invalid/live-${state.props.length}.jpg`], extra_fields: { media_sha256: [] } });
  return id;
}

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
const DAY = '2027-01-02';
const ms = (time) => RealDate.parse(`${DAY}T${time}Z`);
const settle = async () => { for (let i = 0; i < 20; i += 1) await new Promise((done) => setImmediate(done)); };

// The three adverts of his that waited for a detail that afternoon, each with its photo.
const WAITING_ADVERTS = [
  ['04:50:00', 'image', '6 Two bedrooms \n4 one bedroom \nRent 1.5m and 2.5m\nTotal income 21 million \nSelling price 2.3 billion @all'],
  ['04:50:20', 'image', 'Quick sale at Kitooke\n\n*A plot for sale in Kitooke*\n\n* 12 decimals in a strategic location with a private milo land title\n\n*Price 88m* negotiable']
];

test.beforeEach(() => { state.rejected.length = 0; });

test.beforeEach(() => {
  state.rejected.length = 0;
  state.askedForId = false;
  state.agentHas = null;
  state.askedLookups = 0;
  idFiles.length = 0;
  verdicts.length = 0;
  classified = 0;
  route.agentUploadSkipUntil.clear();
  route.agentUploadLastPicture.clear();
  route.agentAskedForCache.clear();
});

const photos = (from, count) => Array.from({ length: count }, (_, index) => {
  const start = ms(from);
  return [new RealDate(start + index * 200).toISOString().slice(11, 23), 'image'];
});
const sets = (phone) => waitingFor(phone).filter((entry) => !entry.words && entry.media).map((entry) => entry.media);

const HOUSE = "Residential house in abox shape for sale at 120m in Nakwero Canan sites opposite Victor Valley Hotel. Plot size 100×50fts titled. It's a 2 bendroomed house located in a good neighborhood";
const FLATS = 'Apartment block for sale in Kisasi Kulambiro!\n* 10 units, 5 units are 3 bedrooms, 5 units are 1 bedrooms, sitted on 15 decimals plot size making 24m per month, with a private milo land title on table, ( 3 bedrooms are 3m per month each, 1 bedrooms are 1.8m each) Price is ugx.2.5bn';
const ACRES = '💎 *20 acres on sale* 💎 Location ; Kalongo after Bamugolode , about 25kms from Kikyusa town 💎 Mailo land title 💎 Very fertile land for agriculture 💎 Selling price 8m each acre';

// ------------------------------------------------------------ 1. photos after an advert sent again

test('photos sent after an advert we already have are not the property before it: they wait, set by set, and he is asked', async () => {
  const phone = '256700000701';
  agentOn(phone, { name: 'testa one' });
  posting(phone);
  const acres = live({ title: 'Land for sale in Kalongo', area: 'Kalongo', district: 'Nakasongola', price: 8000000, words: ACRES });
  turnedDown(['kikyusa', 'kitende', 'zigoti'], ms('00:00:00') - 12 * 60 * 60 * 1000);
  await burst(phone, DAY, photos('04:38:20', 11));
  await quiet(phone);
  await burst(phone, DAY, [['04:40:09', 'video', HOUSE]]);
  await quiet(phone);
  await burst(phone, DAY, [['04:42:11', 'video', FLATS]]);
  await quiet(phone);
  const again = await burst(phone, DAY, [['04:42:53', 'image', ACRES]]);
  assert.match(again.join('\n'), /already with us|live listing/);
  const flats = property(/Kulambiro/);
  const house = property(/Nakwero/);
  const before = { flats: mediaOf(flats), house: mediaOf(house), acres: mediaOf(prop(acres)) };
  const answers = [];
  for (const [from, count] of [['04:43:34', 6], ['04:44:14', 11], ['04:44:58', 11]]) {
    await burst(phone, DAY, photos(from, count));
    answers.push(await quiet(phone));
  }
  assert.deepStrictEqual(mediaOf(flats), before.flats, 'the flats keep their own video and nothing else');
  assert.deepStrictEqual(mediaOf(house), before.house);
  assert.deepStrictEqual(mediaOf(prop(acres)), before.acres);
  assert.deepStrictEqual(sets(phone).sort((a, b) => a - b), [6, 11, 11, 11], JSON.stringify(waitingFor(phone)));
  for (const answer of answers) assert.ok(answer, 'every lot of photos gets an answer');
  const last = answers[2];
  assert.match(last, /^📝 I have 4 properties from you that are not saved yet:/);
  assert.match(last, /1\. 11 photos with no description, sent today at 7:45 am/);
  assert.match(last, /6 photos with no description, sent today at 7:43 am/);
  assert.match(last, /Reply with a number and its words, one at a time\. For example: \*1\. 3 bedroom house for sale in Kira, Wakiso, 350m\*\./);
  // The number and the words of one of them: saved with its own photos.
  const number = last.split('\n').find((line) => /\. 6 photos with no description/.test(line)).match(/^(\d)\./)[1];
  const saved = await send(phone, { body: `${number}. 4 rental units for sale in Nansana, Wakiso at 150m` });
  const rentals = property(/Nansana/);
  assert.ok(rentals, saved.message);
  assert.strictEqual(mediaOf(rentals).photos, 6, 'its own six photos');
  assert.deepStrictEqual(sets(phone).sort((a, b) => a - b), [11, 11, 11]);
  // And "3. Zigoti": the third set, for the listing we turned down for its pictures.
  const again2 = route.agentPendingNotice(state.sessions.get(phone).data);
  const first = again2.split('\n').find((line) => /sent today at 7:38 am/.test(line)).match(/^(\d)\./)[1];
  assert.match((await send(phone, { body: `${first}. Zigoti` })).message, /I've added your 11 photos to \*Land for sale in Zigoti\*/);
  assert.strictEqual(down('zigoti').status, 'pending');
  assert.deepStrictEqual(sets(phone).sort((a, b) => a - b), [11, 11]);
});

test('the rest of the album of a live advert sent again goes on that listing: one word to him, one to the team', async () => {
  const phone = '256700000702';
  agentOn(phone, { name: 'testa two' });
  posting(phone);
  const acres = live({ title: 'Land for sale in Kalongo', area: 'Kalongo', district: 'Nakasongola', price: 8000000, words: ACRES });
  await burst(phone, DAY, [['05:00:00', 'video', FLATS]]);
  await quiet(phone);
  await burst(phone, DAY, [['05:02:00.000', 'image', ACRES], ['05:02:00.300', 'image'], ['05:02:00.600', 'image'], ['05:02:01.000', 'image']]);
  const flats = property(/Kulambiro/);
  assert.strictEqual(mediaOf(flats).photos, 0, 'none of them on the flats');
  const said = await quiet(phone);
  assert.match(said, /I've added 3 new photos to your live listing, Land for sale in Kalongo/);
  assert.strictEqual(prop(acres).images.length, 5, 'the one it had, and four new ones');
  assert.deepStrictEqual(sets(phone), []);
  assert.strictEqual(await quiet(phone), '', 'said once');
});

test('the same words twice in a minute are one property: its photos still go on it', async () => {
  const phone = '256700000703';
  agentOn(phone, { name: 'testa three' });
  posting(phone);
  await burst(phone, DAY, [['05:00:00', 'image', HOUSE]]);
  const house = property(/Nakwero/);
  house.live = true;
  house.words = HOUSE;
  await burst(phone, DAY, [['05:00:30', 'image', HOUSE], ['05:00:38', 'image'], ['05:00:39', 'image']]);
  assert.ok(mediaOf(house).photos >= 3, JSON.stringify([mediaOf(house), waitingFor(phone)]));
  assert.deepStrictEqual(sets(phone), []);
});

// ------------------------------------------------------------ 2. photos that joined the last property

test('photos that join the last property a while later: he is told which, and its words move them', async () => {
  const phone = '256700000704';
  agentOn(phone, { name: 'testa four' });
  posting(phone);
  await burst(phone, DAY, [['06:00:00', 'video', FLATS]]);
  await quiet(phone);
  const flats = property(/Kulambiro/);
  await burst(phone, DAY, photos('06:02:00', 5));
  const told = await quiet(phone);
  assert.match(told, /^📸 Added your 5 photos to \*.*Kulambiro.*\*\.\n\nAre they of another property\? Send its words now \(what it is, the area and the price\) and I will move them\.$/);
  assert.strictEqual(mediaOf(flats).photos, 5);
  assert.strictEqual(await quiet(phone), '', 'told once');
  const yes = await send(phone, { body: 'Yes' });
  assert.match(yes.message, /^Okay\. Send its words now/);
  tick(4 * 60 * 1000);
  await send(phone, { body: '3 bedroom house for sale in Kira, Wakiso at 350m' });
  assert.strictEqual(mediaOf(flats).photos, 0, 'moved off the flats');
  assert.strictEqual(mediaOf(property(/Kira/)).photos, 5);
});

test('"No": they stay; and the photos that came right behind the words are never asked about', async () => {
  const phone = '256700000705';
  agentOn(phone, { name: 'testa five' });
  posting(phone);
  await burst(phone, DAY, [['06:00:00', 'video', FLATS], ['06:00:02', 'image'], ['06:00:03', 'image']]);
  assert.doesNotMatch(await quiet(phone), /another property/);
  await burst(phone, DAY, photos('06:03:00', 2));
  assert.match(await quiet(phone), /Added your 2 photos/);
  assert.match((await send(phone, { body: 'No' })).message, /^👍 Good, they stay on it\./);
  assert.strictEqual(mediaOf(property(/Kulambiro/)).photos, 4);
});

test('a size and a price written onto the words are read, and "that is an estate" is about the plot just sent', async () => {
  const phone = '256700000792';
  agentOn(phone, { name: 'testa twelve' });
  posting(phone);
  const [saved] = await burst(phone, DAY, [['09:14:00', 'video', 'Bujuko ewamitanda50by100fts 30mwith title']]);
  assert.match(saved, /^✅ \*Saved — your property in Bujuuko is with our team for review\.\*\n\n🏠 land · for sale\n📍 Bujuuko, Wakiso\n💰 UGX 30,000,000\n/, 'asked twice for a price it had');
  tick(4 * 60 * 1000);
  const more = await send(phone, { body: 'That is estate we have alot of plot for sale' });
  assert.match(more.message, /^📝 \*Noted\* — I have added this to \*Land for sale in Bujuuko\* for our team:\n_"That is estate we have alot of plot for sale"_\n\nOthers with another size or price\? Send each one here/);
  assert.strictEqual(state.props.length, 1);
  assert.deepStrictEqual(state.props[0].notes, ['Agent added: "That is estate we have alot of plot for sale"']);
  assert.deepStrictEqual(waitingFor(phone), []);
  tick(60 * 1000);
  // A plot of its own, with a place and a price, is another property.
  const other = await send(phone, { body: 'That is a plot in Kira, 50 by 100, at 80m' });
  assert.doesNotMatch(other.message, /Noted/);
});

test('an agent who is not posting answers what somebody on our team asked: for the team, not a search that comes back to him as a lead', async () => {
  const phone = '256700000793';
  agentOn(phone, { name: 'testa thirteen' });
  const personThread = require('../services/whatsappPersonThreadService');
  const saved = personThread.lastTypedByTeam;
  const asked = 'Hello Testa, this is Phillip. Your land in Buyala on Mityana road, near Mama Fina, UGX 75M: please send its photo once more. Is "Buyala" the right name of the place? If not, please write the right one instead.';
  personThread.lastTypedByTeam = async () => ({ text: asked, at: new RealDate(ms('09:00:00')).toISOString() });
  try {
    tick(0);
    const answer = await send(phone, { body: 'Not buyala bulenga beluga near mama fina' });
    assert.strictEqual(answer.message, '👍 Thank you, Testa. I have passed your answer to our team, so you do not need to send it again.');
    for (const other of ['I need a plot in Kira for my client, 30m', 'I have a buyer looking for a house in Bulenga', 'Good morning', 'How much is the subscription?', '3 bedroom house for rent in Kira 1.2m']) {
      const reply = await send(phone, { body: other });
      assert.doesNotMatch(String(reply?.message || ''), /passed your answer/, other);
    }
  } finally {
    personThread.lastTypedByTeam = saved;
  }
});

test('a request never goes to the agent who wrote it, by hand or by itself', async () => {
  const leadDesk = require('../services/leadDeskService');
  const agent = { id: '0b0b0b0b-0000-4000-8000-000000000001', full_name: 'Test Agent', company_name: '', whatsapp: '+256700000071', phone: '0700000071' };
  const lead = (tail) => ({ id: `0c0c0c0c-0000-4000-8000-0000000000${tail}`, phone: `+2567000000${tail}`, phone_key: `7000000${tail}`, want: 'any', area: 'Bulenga', message: 'bulenga near mama fina', asked_at: new RealDate().toISOString(), status: 'new' });
  const desk = (rows) => ({ query: async (sql) => (/FROM agents a\s+WHERE a\.id = \$1::uuid/i.test(sql) ? { rows: [agent] } : /SELECT \* FROM demand_leads WHERE id = ANY/i.test(sql) ? { rows } : /AS covers/i.test(sql) ? { rows: [{ covers: false }] } : { rows: [] }) });
  const own = await leadDesk.referLeads(desk([lead('71')]), { ids: [lead('71').id], agentId: agent.id, dryRun: true });
  assert.deepStrictEqual(own, { error: "Test Agent wrote this request, so it can't go back to them. Choose another agent, or archive it.", status: 409, own_request: true });
  const both = await leadDesk.referLeads(desk([lead('71'), lead('72')]), { ids: [lead('71').id, lead('72').id], agentId: agent.id, dryRun: true });
  assert.strictEqual(both.data.people, 1, 'only the other person is passed on');
  assert.match(both.data.text, /700\s?000\s?072/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'routes/admin.js'), 'utf8'), /need\.people\.every\(\(person\) => leadDesk\.wroteItThemselves\(\{ phone: person\.phone \}, agent\)\)/);
});

// ------------------------------------------------------------ 3. an ID while a property waits

test('an ID sent while photos of a property wait: looked for once we asked, kept for King, and the photos still wait', async () => {
  const phone = '256700000706';
  agentOn(phone, { name: 'testa six' });
  posting(phone);
  await burst(phone, DAY, photos('07:00:00', 4));
  await quiet(phone);
  // Not asked: as before, one more photo of the property.
  verdicts.push({ subject: 'id_document', confidence: 0.97, id_side: 'front' });
  classified = 0;
  await send(phone, { image: true });
  assert.strictEqual(idFiles.length, 0);
  assert.strictEqual(classified, 0, 'no picture is looked at');
  route.agentAskedForCache.clear();
  state.askedForId = true;
  state.agentHas = { photo: false, id: false };
  tick(60 * 1000);
  const reply = await send(phone, { image: true });
  assert.match(reply.message, /^🪪 Thank you, Testa! Just confirming: is this your ID\?/);
  assert.strictEqual(idFiles.length, 1);
  assert.strictEqual(idFiles[0].waiting, true);
  const waiting = sets(phone);
  tick(30 * 1000);
  const yes = await send(phone, { body: 'Yes' });
  assert.match(yes.message, /ID is saved privately with your profile/);
  assert.strictEqual(idFiles[0].waiting, false);
  assert.deepStrictEqual(sets(phone), waiting, 'the photos of the property wait as they were');
});

test('with a property on the go a photo of a house is business as usual, and somebody at its door is not a portrait', async () => {
  const phone = '256700000707';
  agentOn(phone, { name: 'testa seven' });
  posting(phone);
  state.askedForId = true;
  state.agentHas = { photo: false, id: false };
  await burst(phone, DAY, photos('07:10:00', 3));
  const before = sets(phone)[0];
  verdicts.push({ subject: 'person', confidence: 0.75 });
  tick(3 * 60 * 1000);
  const one = await send(phone, { image: true });
  assert.doesNotMatch(String(one.message), /photo of you/);
  assert.strictEqual(sets(phone).reduce((a, b) => a + b, 0), before + 1);
  // Both on file: nothing is looked at.
  route.agentAskedForCache.clear();
  state.agentHas = { photo: true, id: true, back: true };
  classified = 0;
  await send(phone, { image: true });
  assert.strictEqual(classified, 0);
  // Its words say so: no asking needed.
  state.askedForId = false;
  verdicts.push({ subject: 'id_document', confidence: 0.9, id_side: 'back' });
  tick(3 * 60 * 1000);
  assert.match((await send(phone, { image: true, body: 'My ID' })).message, /is this the back of your ID\?/);
});

test('"Yes" to the last question asked: the ID, not the photos for a listing we turned down', async () => {
  const phone = '256700000708';
  agentOn(phone, { name: 'testa eight' });
  posting(phone);
  turnedDown(['kitende'], ms('05:00:00'));
  await burst(phone, DAY, photos('07:30:00', 3));
  assert.match(await quiet(phone), /Are they the new photos for \*Land for sale in Kitende\*/);
  state.askedForId = true;
  state.agentHas = { photo: false, id: false };
  tick(60 * 1000);
  verdicts.push({ subject: 'id_document', confidence: 0.95, id_side: 'front' });
  assert.match((await send(phone, { image: true })).message, /is this your ID\?/);
  tick(5 * 1000);
  assert.match((await send(phone, { body: 'yes' })).message, /ID is saved privately/);
  assert.strictEqual(down('kitende').status, 'rejected', 'the listing is not touched');
  tick(5 * 1000);
  assert.match((await send(phone, { body: 'yes' })).message, /I've added your 3 photos to \*Land for sale in Kitende\*/, 'and the next yes is the photos\'');
});

// ------------------------------------------------------------ 4. what has gone

test('"RENTED" with the link, "is taken", "occupied": the news, as SOLD is', () => {
  for (const said of [
    'RENTED https://makaug.com/p/3d955687', 'makaug.com/property/3d955687-0dd5-43ab-93c0-5dd9fb2bad62 taken', 'Rented MK-20261230-2AB3DB',
    'The one in Namagoma is taken', 'the Kitemu house is rented already', 'House in Namagoma is occupied', 'I got a tenant for the Namagoma house', 'Kitemu house rented'
  ]) assert.strictEqual(route.isSoldAnnouncement(said), true, said);
  for (const said of [
    'All the rooms are occupied', 'fully rented block for sale in Kira 650m', '8 units in Kira, all rented, at 650m', 'Is it taken?', 'is the house in Kira still available or is it rented?',
    'Photos taken today', 'let me share https://makaug.com/p/3d955687', 'I have a tenant who is looking for a house in Ntinda', 'I found a tenant looking for two bedrooms', 'rented at 500k per month', 'Look at this https://makaug.com/p/3d955687'
  ]) assert.strictEqual(route.isSoldAnnouncement(said), false, said);
});

test('the short link our messages use names the listing', () => {
  const rows = [{ id: '3d955687-0dd5-43ab-93c0-5dd9fb2bad62' }, { id: '50354c90-b2cd-446c-9603-c0153d383c64' }];
  assert.deepStrictEqual(route.soldListingNamedIn('SOLD makaug.com/p/50354c90', rows), { named: true, row: rows[1] });
  assert.deepStrictEqual(route.soldListingNamedIn('https://makaug.com/p/3d955687 sold', rows), { named: true, row: rows[0] });
  assert.deepStrictEqual(route.soldListingNamedIn('SOLD makaug.com/p/ffffffff', rows), { named: true, row: null });
  assert.deepStrictEqual(route.soldListingNamedIn('the Kitemu house is sold', rows), { named: false });
});

// ------------------------------------------------------------ what agents answer to our asking
const NEW_YEAR = "Hello Samson 👋 Happy New Year from all of us at makaug!\n\n*1. Your ID:* a clear photo of your national ID, front and back.\n*2. Your photo:* a clear, recent photo of yourself, or your logo.\n\nHas any of your properties been sold or rented out? Send us its link with the word *SOLD*, so buyers only see what's available.";
async function answering(phone, { ours = NEW_YEAR, onFile = {} } = {}, work) {
  const before = db.query;
  const sent = [ours];
  db.query = async (sql, params = []) => {
    const q = String(sql).replace(/\s+/g, ' ').trim();
    if (/^SELECT COALESCE\(payload->>'reply', payload->>'text', ''\) AS text, created_at/.test(q)) return { rows: sent.map((text) => ({ text, created_at: new RealDate().toISOString() })) };
    if (/^SELECT \(COALESCE\(BTRIM\(a\.profile_photo_url\), ''\) <> ''\) AS has_photo/.test(q)) return { rows: [{ has_photo: onFile.photo === true, has_id: onFile.id === true, has_back: onFile.id === true }] };
    return before(sql, params);
  };
  try { return await work((said) => route.agentAnswersOurAsk({ phone, said }), (text) => { sent.unshift(text); }); } finally { db.query = before; }
}

test('"Still available", to our question whether any has gone: nothing has', async () => {
  for (const said of ['Still available', 'still available sir', 'All available', 'They are all still available', 'No', 'None', 'Not yet', 'nothing sold yet', 'None has been sold', 'No, all available', 'They are still there', "It's still available", 'not sold yet', 'None of them is sold', 'All my properties are available', 'my properties are still available']) {
    assert.strictEqual(route.saysNothingHasGone(said), true, said);
  }
  for (const said of ['Is it still available?', 'The Kira house is sold', '2 4', '1', 'Yes', 'sold', 'rented out', 'Available 3 bedroom house in Kira', 'Hello', 'Kitemu is no longer available', 'Which one?']) {
    assert.strictEqual(route.saysNothingHasGone(said), false, said);
  }
  const phone = '256700000711';
  agentOn(phone, { name: 'Joyce Testa' });
  const askedOnlyThat = 'You have 159 properties live. Has any of them been sold or rented out? Send us its link with the word *SOLD*, one at a time.';
  await answering(phone, { ours: askedOnlyThat }, async (say, weSay) => {
    assert.strictEqual(await route.answersWhatHasGone({ phone, said: 'Still available' }), true, 'not the weekly check-in');
    assert.strictEqual(await say('Still available'), '👍 Thank you, Joyce: nothing has gone yet, good to know. When something does, send me its link with the word *SOLD* and I will mark it.');
    assert.strictEqual(await say('Yes'), '👍 Thank you, Joyce. If a property has been sold or rented out, send me its link with the word *SOLD* or *RENTED*, and I will mark it.');
    assert.strictEqual(await say('3 bedroom house in Kira for sale 350m'), '', 'a property');
    weSay('🪪 Thank you! Just confirming: is this your ID? Reply *YES* to keep it, or *NO* if it is something else.');
    assert.strictEqual(await say('No'), '', 'the no is for the last question');
    assert.strictEqual(await say('Yes'), '', 'so is the yes');
    assert.strictEqual(await route.answersWhatHasGone({ phone, said: 'Still available' }), false, 'the weekly check-in reads it');
  });
});

test('what agents ask and say about their ID and photo is answered', async () => {
  const answers = require('../services/agentPhotoIdAnswers');
  const kinds = {
    safe: ['Is it safe to send my ID?', 'Who will see my ID?', 'Will my ID be shown on the website', 'Is my national id kept private?'],
    none: ["I don't have a national ID", 'My ID is lost', 'my id expired', 'I have no ID'],
    other_id: ['Can I use driving permit', 'Can I send my passport?', "is a driver's licence ok?"],
    must: ['Is the ID mandatory?', 'Is it a must to send ID', 'Do I have to send my ID?'],
    why: ['Why do you need my ID?', 'What is the ID for?'],
    sent: ['I already sent my ID', 'I have sent my ID', 'My photo is there already', 'You have my ID'],
    how: ['How do I send my ID?', 'Where do I send the ID', 'ID both sides?'],
    later: ['I will send my ID tomorrow', 'Let me send my ID later', 'I will share my photo on Monday']
  };
  for (const [kind, lines] of Object.entries(kinds)) for (const said of lines) assert.strictEqual(answers.kindOf(said), kind, said);
  // Without "ID" in it, only when our asking is the last thing we sent.
  for (const [said, kind] of [['Is it safe?', 'safe'], ['Is it mandatory?', 'must'], ['I will send them tomorrow', 'later'], ['Am not at home now', 'later'], ['Which photo?', 'which_photo'], ['I have sent it', 'sent'], ['Okay let me get it', 'later']]) {
    assert.strictEqual(answers.kindOf(said), '', `on its own: ${said}`);
    assert.strictEqual(answers.kindOf(said, { justAsked: true }), kind, said);
  }
  // A property, a price, a client, a link or another kind of ID is something else.
  for (const said of ['House for sale in Kira 350m', 'I will send you the land title tomorrow', 'I have sent the photos of the plot', 'Why is my house not live?', 'What is the property ID for?', 'Send my listing ID', 'I have a client for the Kira house', '100 by 50', 'https://makaug.com/property/1 is it there', 'Please change my logo on the house in Kira']) {
    assert.strictEqual(answers.kindOf(said, { justAsked: true }), '', said);
  }

  // The number typed instead of the photo: never in front of staff.
  const { hideTypedIdNumbers } = require('../utils/identityPrivacy');
  for (const said of ['CM90052101ABCD', 'My NIN is CF88012345KLMN', 'nin number: CM 90 052101ABCD']) {
    assert.strictEqual(answers.kindOf(said), 'typed_number', said);
    assert.doesNotMatch(hideTypedIdNumbers(said), /\d{3}/, said);
  }
  for (const said of ['Plot 50 by 100 at 45m', 'MK-20261228-39AD3B', '0772 123 456', 'CM for commercial, 12 decimals']) assert.strictEqual(hideTypedIdNumbers(said), said);

  const phone = '256700000712';
  agentOn(phone, { name: 'Samson Testa' });
  await answering(phone, {}, async (say) => {
    assert.match(await say('Is it safe?'), /^🔒 Your ID is kept private, Samson\. Only makaug's admin team can see it, it never goes on the website, and we protect it under Uganda's Data Protection and Privacy Act\. You can ask us to delete it at any time\.$/);
    assert.match(await say('Can I use my driving permit?'), /^👍 Yes, Samson: a passport or a driving permit works too\./);
    assert.match(await say('My ID is lost'), /^No problem, Samson: .*You can already send your photo or logo\.$/);
    assert.match(await say('I already sent my ID'), /^I can't find your ID here yet, Samson, sorry\./);
    assert.match(await say('How do I send my ID?'), /front of your ID, Samson, then one of the back.*Your photo or logo: just send it the same way\.$/);
    assert.strictEqual(await say('I will send them tomorrow'), "👍 Thank you, Samson. Send them here whenever you're ready.");
    assert.strictEqual(await say('Okay sir'), "👍 Thank you, Samson. Send them here whenever you're ready.");
    assert.strictEqual(await say('Noted'), "👍 Thank you, Samson. Send them here whenever you're ready.");
    assert.strictEqual(await say('Noted with thanks'), "You're welcome, Samson 🙏 Send them here whenever you're ready.");
    assert.strictEqual(await say('Thank you so much makaug'), "You're welcome, Samson 🙏 Send them here whenever you're ready.");
    assert.match(await say('Yes'), /^👍 Thank you, Samson\. Send the pictures here whenever you're ready\. And if a property has been sold or rented out/);
    assert.strictEqual(await say('The Kitemu house was sold'), '', 'read as before');
    assert.match(await say('My NIN is CF88012345KLMN'), /^Thank you, Samson\. Please send a clear photo of the ID itself, front and back, and not its number\./);
    const waiting = { session_data: { agent_uploads_pending: [{ type: 'id', kind: 'id_front', ref: 'r1', at: new RealDate().toISOString() }] } };
    assert.strictEqual(await route.agentAnswersOurAsk({ phone, said: 'I have sent it', session: waiting }), null, '"is this your ID?" is on its way');
    assert.match(await route.agentAnswersOurAsk({ phone, said: 'Is it safe?', session: waiting }), /^🔒/);
  });
  // One answer after another: the talk is still about what we asked.
  await answering(phone, {}, async (say, weSay) => {
    for (const said of ['Can I use my passport?', 'Is it safe?', 'Why do you need my ID?', 'Is it mandatory?', 'My ID is lost', 'I have sent it', 'How do I send it?', 'Which photo?', 'Okay', 'Thank you', 'Yes', 'My NIN is CF88012345KLMN']) {
      const reply = await say(said);
      assert.ok(reply, said);
      weSay(reply);
      assert.strictEqual(await say('I will send them tomorrow'), "👍 Thank you, Samson. Send them here whenever you're ready.", `after: ${said}`);
    }
    weSay('📝 Got the details for your 3-bed house in Kira. Now send the photos.');
    assert.strictEqual(await say('I will send them tomorrow'), '', 'about that property');
  });
  await answering(phone, { onFile: { id: true } }, async (say) => {
    assert.match(await say('I already sent my ID'), /^👍 Yes, Samson, I have your ID, thank you\. Only your photo or logo is missing/);
    assert.strictEqual(await say('I will send it later'), "👍 Thank you, Samson. Send it here whenever you're ready.");
  });
  await answering(phone, { ours: 'Your property is live on makaug.com' }, async (say) => {
    assert.strictEqual(await say('Okay sir'), '', 'not what we asked');
    assert.strictEqual(await say('I will send them tomorrow'), '');
    assert.match(await say('Is it safe to send my ID?'), /^🔒 Your ID is kept private/, 'names the ID itself');
  });
  state.agent = null;
  route.agentAskedForCache.clear();
  await answering('256700000713', {}, async (say) => assert.strictEqual(await say('Is it safe to send my ID?'), '', 'not an agent'));
});

test('an ID number typed in a chat is hidden from staff: the notes, the calling screen, the staff panel', () => {
  assert.strictEqual(desk.maskNumbersForTeam('He wrote: "My NIN is CF88012345KLMN", call 0772123456'), 'He wrote: "My NIN is [ID number, King only]", call …456', 'every note to the team');
  assert.match(read('services/callingExtras.js'), /const textOf = [^\n]*hideTypedIdNumbers\(/, 'what the calling screen shows of a chat');
  assert.strictEqual((read('routes/staff.js').match(/staffPanelWhatsappConversationRows\(staffId, panelLimit[^\n]*\)\.then\(previewsWithoutIdNumbers\)/g) || []).length, 2);
});

// ------------------------------------------------------------ 5. how the adverts are read

test('a residential house is a house, and its plots are land', () => {
  const house = route.employeePropertyFacts(HOUSE, {});
  assert.strictEqual(house.listingType, 'sale');
  assert.strictEqual(house.bedroomDraft.bedrooms, 2);
  assert.strictEqual(house.price, 120000000);
  assert.strictEqual(house.locationPatch.area, 'Nakwero');
  assert.strictEqual(route.employeePropertyFacts('Residential house plots for sale in Kira 50x100 at 45m each', {}).listingType, 'land');
  assert.strictEqual(route.employeePropertyFacts('Residential plots for sale in Kira 50x100 at 45m', {}).listingType, 'land');
});

test('rentals being sold, with nothing counted, are titled for what they are', () => {
  const title = (text) => {
    const facts = route.employeePropertyFacts(text, { agent: { id: 'x' }, whatsapp_agent_self_intake: true });
    return route.ownerForwardListingTitle({ listingType: facts.listingType, area: facts.locationPatch.area, bedrooms: facts.bedroomDraft?.bedrooms, propertyType: route.advertPropertyType(text, facts.listingType), block: route.advertBlockFor(text, facts.listingType) });
  };
  assert.strictEqual(title('💎RENTALS ON QUICK SALE. 💎Location Nansana Town 💎Monthly income 900,000 Shillings. 💎Asking Price 78millions. 💎All full with tenants .'), 'Rental units for sale in Nansana');
  assert.strictEqual(title('Rental units for quick sale in Kyebando 120m'), 'Rental units for sale in Kyebando');
  assert.strictEqual(title('4 rentals on sale in Nansana asking 90m'), '4 rental units for sale in Nansana');
  assert.strictEqual(title('Rental house for sale in Kira 200m'), 'House for sale in Kira');
  assert.strictEqual(title('House for sale in Kira with rentals behind, 400m'), 'House for sale in Kira');
});

test('figures written onto the words around them, and a plot known only by its size', () => {
  const read = (text) => {
    const facts = route.employeePropertyFacts(text, { agent: { id: 'x' }, whatsapp_agent_self_intake: true });
    return [facts.listingType, Number(facts.price) || null, facts.locationPatch.area];
  };
  assert.deepStrictEqual(read('Bujuko ewamitanda50by100fts 30mwith title'), ['land', 30000000, 'Bujuuko']);
  assert.deepStrictEqual(read('Namugongo 50x100ft45m private mailo'), ['land', 45000000, 'Namugongo']);
  assert.deepStrictEqual(read('Kira 50by100 title ready 65mlast price'), ['land', 65000000, 'Kira']);
  assert.deepStrictEqual(read('House in Kira 50x100, 350m'), ['sale', 350000000, 'Kira']);
  assert.deepStrictEqual(read('Space 50x100 in Ntinda 600k per month'), ['rent', 600000, 'Ntinda']);
  assert.strictEqual(read('House for sale in Kira 10min from town, 250m')[1], 250000000);
});

test('what each flat lets for is not the unit of the price', () => {
  const flats = route.employeePropertyFacts(FLATS, {});
  assert.strictEqual(flats.price, 2500000000);
  assert.strictEqual(flats.pricePeriod, 'once');
  assert.strictEqual(flats.perUnitPrice, null);
  for (const [words, price, period] of [
    ['12 plots in Kitende 100x50 at 45m each', 45000000, 'plot'],
    ['4 plots for sale in Seeta, each goes for 35,000,000', 35000000, 'plot'],
    ['20 acres kayunga kitwe each at 8.5m', 8500000, 'acre'],
    ['4 Commercial plots for sale at ugx 180m per plot titled land size 22 decimals in Kira', 180000000, 'plot'],
    ['plots 50x100 in Gayaza $20,000 each', null, 'plot']
  ]) {
    const facts = route.employeePropertyFacts(words, {});
    if (price) assert.strictEqual(facts.price, price, words);
    assert.strictEqual(facts.pricePeriod, period, words);
  }
});

// ------------------------------------------------------------ 6. a place beside a road

test('a place named with a main road is where they want; the road alone is the places along it', () => {
  const look = (words) => {
    const filters = route.withNamedPlaces(route.resolveWhatsappSearchLocation({ hasSignal: true, searchType: 'rent', area: route.parseAreaFromText(words, {}) || '' }, words), words);
    return { label: route.searchPlaceLabel(filters), road: filters.road?.name || '', places: (filters.searchAreas || []).length };
  };
  assert.deepStrictEqual(look('What about around Ndejje Entebbe road'), { label: 'Ndejje', road: '', places: 0 });
  assert.deepStrictEqual(look('Kyanja Gayaza road'), { label: 'Kyanja', road: '', places: 0 });
  assert.deepStrictEqual(look('Bwebajja, off Entebbe road'), { label: 'Bwebajja', road: '', places: 0 });
  assert.deepStrictEqual(look('Seguku or Kajjansi on entebbe road'), { label: 'Seguku and Kajjansi', road: '', places: 2 });
  assert.strictEqual(look('a house along gayaza road').label, 'along Gayaza Road');
  assert.strictEqual(look('a plot on the Kampala Entebbe rd').label, 'along Entebbe Road');
  const either = look('Najjera or along gayaza road');
  assert.strictEqual(either.label, 'Najjera and along Gayaza Road');
  assert.strictEqual(either.road, 'Gayaza Road');
});

// ------------------------------------------------------------ 7. asked once for a photo and an ID

const ask = require('../services/agentPhotoIdAskService');

test('what an agent is asked, for both, for one, and for somebody back after a while', () => {
  const both = ask.askText({ name: 'Samson', missing: { id: true, photo: true } });
  assert.strictEqual(both, [
    'Hi Samson 👋 Your first property is live, well done! To help visitors trust your page, please send two things here:',
    '',
    "*1. Your ID:* a clear photo of your national ID, front and back. Your page then gets the *Verified* tick. It's private: only makaug's admin team can see it, and it never goes on the website.",
    '*2. Your photo:* a clear photo of yourself, or your logo.',
    '',
    'Just send the pictures, with no other words.'
  ].join('\n'));
  const idOnly = ask.askText({ name: 'Joy', missing: { id: true, photo: false }, isNew: false });
  assert.match(idOnly, /^Hi Joy 👋 We're putting every agent's page in order, so that visitors can trust it\. Please send one thing here:\n\n\*Your ID:\*/);
  assert.doesNotMatch(idOnly, /logo/);
  const photoOnly = ask.askText({ missing: { id: false, photo: true }, isNew: false });
  assert.match(photoOnly, /^Hi 👋/);
  assert.doesNotMatch(photoOnly, /national ID/);
  for (const text of [both, idOnly, photoOnly]) assert.ok(ask.ASK_PHRASES.some((phrase) => text.includes(phrase)), 'the photo and ID step knows our asking by these words');
});

test('asked the day after, once, in working hours, and never in the middle of something', async () => {
  const NOW = new RealDate('2027-01-05T07:00:00Z'); // ten in the morning in Kampala
  const row = (over = {}) => ({
    id: 'eeeeeeee-0000-4000-8000-000000000001', full_name: 'Testa Nine', greeting_name: '', phone: '+256700000709', whatsapp: '+256700000709',
    has_photo: false, has_id: false, first_live_at: '2027-01-04T12:00:00Z', ...over
  });
  const world = { agents: [], wrote: { first_at: '2027-01-04T11:00:00Z', last_at: '2027-01-04T12:10:00Z' }, asked: false, chat: {}, notes: [] };
  const fake = {
    query: async (sql, params = []) => {
      const q = String(sql).replace(/\s+/g, ' ').trim();
      if (/^SELECT a\.id::text AS id, a\.full_name/.test(q)) {
        assert.match(q, /a\.removed_at IS NULL/);
        assert.match(q, /l\.action IN \('agent_photo_id_asked', 'agent_photo_id_ask_skipped'\)/);
        return { rows: world.agents };
      }
      if (/^SELECT MIN\(created_at\) AS first_at/.test(q)) return { rows: [world.wrote || {}] };
      if (/^SELECT c\.status, s\.session_data/.test(q)) return { rows: [world.chat] };
      if (/^SELECT 1 FROM whatsapp_messages/.test(q)) return { rows: world.asked ? [{}] : [] };
      if (/^INSERT INTO audit_logs/.test(q)) { world.notes.push({ action: params[1], details: JSON.parse(params[2]) }); return { rows: [] }; }
      return { rows: [] };
    }
  };
  const bridge = require('../services/whatsappWebBridgeService');
  const calling = require('../services/callingScreen');
  const keep = { waits: bridge.waitsForThem, blocked: calling.askedToStopKeys };
  bridge.waitsForThem = async () => false;
  calling.askedToStopKeys = async () => new Set(world.blocked || []);
  const sent = [];
  const run = (options = {}) => ask.runAgentPhotoIdAsk(fake, { now: NOW, deliver: async (message) => { sent.push(message); return { status: 'queued' }; }, ...options });
  try {
    world.agents = [row()];
    const first = await run();
    assert.strictEqual(first.asked, 1);
    assert.strictEqual(sent[0].to, '256700000709');
    assert.match(sent[0].body, /^Hi Testa 👋 Your first property is live, well done!/);
    assert.strictEqual(world.notes[0].action, 'agent_photo_id_asked');
    const why = async (agent, change = {}, options = {}) => {
      const kept = { ...world };
      Object.assign(world, change, { agents: [agent] });
      const result = await run({ dryRun: true, ...options });
      Object.assign(world, { blocked: undefined }, kept);
      return result.list[0].due ? 'due' : result.list[0].why;
    };
    assert.strictEqual(await why(row()), 'due');
    assert.strictEqual(await why(row({ first_live_at: '2027-01-05T05:00:00Z' })), 'live_today');
    assert.strictEqual(await why(row(), { wrote: {} }), 'not_written_lately');
    assert.strictEqual(await why(row({ first_live_at: '2026-10-02T12:00:00Z' }), { wrote: { first_at: '2027-01-05T04:30:00Z', last_at: '2027-01-05T04:31:00Z' } }), 'wrote_today');
    assert.strictEqual(await why(row(), { wrote: { first_at: '2027-01-04T11:00:00Z', last_at: '2027-01-05T06:50:00Z' } }), 'writing_now');
    assert.strictEqual(await why(row(), { chat: { status: 'needs_human' } }), 'with_a_person');
    assert.strictEqual(await why(row(), { chat: { uploads: [{ type: 'id' }] } }), 'sending_it_now');
    assert.strictEqual(await why(row(), { asked: true }), 'asked_before');
    assert.strictEqual(await why(row(), { blocked: ['700000709'] }), 'do_not_contact');
    assert.strictEqual(await why(row(), {}, { isTeamNumber: () => true }), 'team');
    // Back after months: the other words.
    world.agents = [row({ first_live_at: '2026-10-02T12:00:00Z', has_photo: true })];
    const back = await run({ dryRun: true });
    assert.match(back.list[0].body, /^Hi Testa 👋 We're putting every agent's page in order.*one thing here:/);
    // Nobody is written to at night.
    const night = await ask.runAgentPhotoIdAsk(fake, { now: new RealDate('2027-01-05T18:30:00Z'), deliver: async () => assert.fail('sent at night') });
    assert.strictEqual(night.asked, 0);
  } finally {
    bridge.waitsForThem = keep.waits;
    calling.askedToStopKeys = keep.blocked;
  }
});

test('wiring: it starts with the server, King can see it and take an agent out, and a "no" is kept', () => {
  assert.match(read('server.js'), /require\('\.\/services\/agentPhotoIdAskService'\)\.startAgentPhotoIdAsk\(db, \{ isTeamNumber: whatsappRoutes\.isTeamNumber \}\)/);
  const { BOOT_DELAY_MS } = require('../utils/schedulerStagger');
  assert.strictEqual(BOOT_DELAY_MS.agent_photo_id_ask, 820_000);
  const admin = read('routes/admin.js');
  assert.match(admin, /router\.get\('\/agent-photo-id-ask'/);
  assert.match(admin, /dryRun: true/);
  assert.match(admin, /skip_agent_id/);
});
