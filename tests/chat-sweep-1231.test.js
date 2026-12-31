'use strict';

/**
 * 30 Dec 2026, evening, and 31 Dec: what twenty people's chats taught.
 *
 * - A broker sent two voice notes about places, each with its photos or video
 *   in the same seconds. The rule of the day before (such photos wait for
 *   their own words) never ran: a real voice note carries its own file, which
 *   was counted as a photo of a property. Nine photos and a video of land went
 *   onto two flats in Kiwatule, and nobody on the team heard of either note.
 * - "I need rentals to buy budget 40million ...", from a broker with a buyer, was
 *   kept as an advert and asked about four times: "is it for rent or for sale?"
 * - Two photos sent in the same second as their house's words went to another
 *   property still waiting for its price; so did two film clips half an hour on.
 * - "460 nalumunye jomayi", with a video, was added to a house described eight
 *   hours before. "4&half acres" was half an acre, a school was land, and a
 *   commercial plot was an apartment.
 * - An agent whose page name we had put right was greeted by the old one the
 *   next morning; another wrote "Name is ..." and nothing changed.
 * - A newcomer's video with its whole advert written on it was asked what it
 *   was, and a removed agent's forty-two videos with no words had no answer.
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

test("the broker's evening: every photo stays with its own words, and what came with a voice note waits", async () => {
  const phone = '256700000302';
  agentOn(phone, { name: 'Testa Brokers' });
  posting(phone);
  const replies = await burst(phone, '2026-12-30', [
    ['18:42:55', 'image', 'A house for sale in Muyenga kampala city!!!\n\n* 5 bedrooms, all self contained,  sitted on half an acre, with a private milo land title on table!\n\nPrice is $500,000 USD negotiatble'],
    ['18:42:55.4', 'image', 'A plot for sale in Kiwatule!!\n\n* 2 units , each has 2 bedrooms, making 3m per month, sitted on 15 decimals, private milo land title on table!\n\nPrice is ugx. 300m'],
    ['18:59:46', 'image'], ['18:59:46.2', 'voice', 'Wakasuma masujumutia gwenayaagela proti Wakiso district'], ['18:59:46.5', 'image'], ['18:59:47', 'image'], ['18:59:47.3', 'image'], ['18:59:47.6', 'image'], ['18:59:48', 'image'], ['18:59:49', 'image'], ['18:59:49.4', 'image'], ['18:59:50', 'image'], ['18:59:50.4', 'video'],
    ['19:02:26', 'voice', 'Petro statione na clienti kumi na mbili kwa limwezi'], ['19:02:29', 'video'],
    ['19:04:10', 'text', 'I need rentals to buy budget 40million masaja \nKibiri \nGangu\nSalama'], ['19:04:14', 'video'],
    ['19:05:33', 'text', 'Rentals on sale\nKawempe Tula\nOn 45decimals \n\n25unints  double rooms \n\nBank presure \nEnough parking space\n\nCollecting 7.5m monthly \u2705'],
    ['19:05:37', 'image'], ['19:05:38', 'image'], ['19:05:38.2', 'image'], ['19:05:38.4', 'image'], ['19:05:38.7', 'image'],
    ['19:06:14', 'image', 'KASANGATI NANGABO\n30 DECIMALS \n4 BEDROOMS 550M'],
    ['19:06:51', 'image', '*Seguku House at 850M ugx*\nSEGUKU Prayer Mountain\n5beds, 2boys quaters, 25 decimals title\nEntebbe Rd'], ['19:06:51.6', 'image'], ['19:06:52.1', 'image'],
    ['19:41:05', 'video'], ['19:41:05.3', 'video'],
    ['20:59:28', 'text', 'HOUSE ON QUICK SALE\n\nHouse of 2 bedrooms and 1 boys quarters. \n\nAlong hoima road after Nansana. \n\nWell finished, water and electricity available\n\nAsking price is 85m slightly negotiable.'],
    ['20:59:30', 'image'], ['20:59:30.4', 'image'], ['20:59:31', 'video']
  ]);
  const seen = Object.fromEntries(state.props.map((row) => [row.area, [row.title, Number(row.price), mediaOf(row)]]));
  assert.deepStrictEqual(seen, {
    Muyenga: ['5-bed house for sale in Muyenga', 1900000000, { photos: 1, videos: 0 }],
    Kiwatule: ['2 rental units for sale in Kiwatule', 300000000, { photos: 1, videos: 0 }],
    Nangabo: ['4-bed house for sale in Nangabo', 550000000, { photos: 1, videos: 0 }],
    Seguku: ['5-bed house for sale in Seguku', 850000000, { photos: 3, videos: 0 }],
    Nansana: ['2-bed house for sale in Nansana', 85000000, { photos: 2, videos: 1 }]
  });
  // What came with the voice notes waits for its own words, and so do the two
  // clips; the rentals wait for their price. Nothing is lost on the way.
  const waiting = waitingFor(phone).map((entry) => [entry.words.split('\n')[0], entry.media]);
  assert.deepStrictEqual(waiting.sort((a, b) => b[1] - a[1]), [['', 11], ['Rentals on sale', 6], ['', 2]]);
  const files = state.props.reduce((sum, row) => sum + mediaOf(row).photos + mediaOf(row).videos, 0) + waiting.reduce((sum, [, count]) => sum + count, 0);
  assert.strictEqual(files, 28, 'every photo and video he sent is on a property or waiting');
  // The team hears of both notes, with what was heard, and he is told once each.
  assert.strictEqual(replies.filter((text) => /^🎙️ Thanks for your voice note\. I have passed it to our team/.test(text)).length, 2);
  const notes = [...route.agentTalkNotes.values()].flatMap((entry) => entry.lines || entry.said || []).map((line) => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n');
  assert.match(notes, /gwenayaagela proti Wakiso/);
  assert.match(notes, /Petro statione/);
  // His buyer goes to the lead desk, said back once, and is never an advert.
  const buyer = replies.filter((text) => /your client is looking for/.test(text));
  assert.strictEqual(buyer.length, 1);
  assert.match(buyer[0], /^🔎 Got it, Testa: your client is looking for \*rentals to buy\* in \*Masajja, Kibiri, Gangu or Salaama\*, up to \*USh 40M\*\./);
  assert.match(buyer[0], /They will ask our agents there and answer you here\.\nSee what is live in Masajja now: https:\/\/makaug\.com\/for-sale\?listing_type=sale&area=Masajja/);
  assert.ok(replies.every((text) => !/budget 40million/i.test(text)));
});

test('a pile waiting at the front is never wiped out when the next in line comes forward', async () => {
  const phone = '256700000303';
  agentOn(phone, { name: 'Testa Brokers' });
  posting(phone);
  await burst(phone, '2026-12-30', [
    ['10:00:00', 'text', 'Rentals on sale\nKawempe Tula\n25 units double rooms\nCollecting 7.5m monthly'], ['10:00:03', 'image'], ['10:00:03.4', 'image'],
    ['10:20:00', 'voice', 'ennyumba eyo'], ['10:20:01', 'image'], ['10:20:01.4', 'image'], ['10:20:01.8', 'image']
  ]);
  const before = waitingFor(phone).reduce((sum, entry) => sum + entry.media, 0);
  assert.strictEqual(before, 5);
  await burst(phone, '2026-12-30', [
    ['10:25:00', 'image', 'House for sale in Seguku 5 bedrooms 850m'], ['10:25:00.4', 'image'], ['10:25:00.9', 'image'], ['10:25:01.3', 'image']
  ]);
  assert.deepStrictEqual(mediaOf(property(/Seguku/)), { photos: 4, videos: 0 });
  assert.strictEqual(waitingFor(phone).reduce((sum, entry) => sum + entry.media, 0), 5, 'the rentals\' photos and the voice note\'s are all still there');
});

test('"460 nalumunye jomayi" with its own video is the next property, and its answer is read with it', async () => {
  const phone = '256700000455';
  agentOn(phone, { name: 'Testa Mary' });
  posting(phone);
  await burst(phone, '2026-12-30', [
    ['08:54:05', 'image'], ['08:54:06', 'image'], ['08:54:06.4', 'image'], ['08:54:07', 'image'], ['08:54:07.3', 'video'],
    ['08:54:21', 'text', '250'], ['09:13:23', 'text', '600']
  ]);
  await burst(phone, '2026-12-30', [['17:44:58', 'text', '460 nalumunye jomayi'], ['17:44:59', 'video']]);
  assert.deepStrictEqual(waitingFor(phone).map((entry) => [entry.words.replace(/\n/g, ' '), entry.media]), [['460 nalumunye jomayi', 1], ['250 600', 5]]);
  const only = { ...state.sessions.get(phone).data };
  delete only.pending_property_queue;
  assert.strictEqual(route.agentPendingNotice(only), [
    '📝 Got your 1 video for Nalumunye, and *460*.',
    '',
    'Is 460 the price: UGX *460 million* to buy, or UGX *460,000 a month* to rent?',
    '',
    'And what is it: a house (how many bedrooms?), a plot, a shop…?',
    '',
    'No need to send it again.'
  ].join('\n'));
  await burst(phone, '2026-12-30', [['17:50:58', 'text', 'its a house for sale 4 bedrooms']]);
  assert.strictEqual(state.props.length, 1);
  assert.deepStrictEqual([state.props[0].title, state.props[0].district, Number(state.props[0].price), mediaOf(state.props[0])], ['4-bed house for sale in Nalumunye', 'Wakiso', 460000000, { photos: 0, videos: 1 }]);
  assert.deepStrictEqual(waitingFor(phone).map((entry) => entry.media), [5], 'the first house still waits');
  // With nothing of its own behind it, a figure and a place answer what is waiting.
  const other = '256700000456';
  agentOn(other, { name: 'Testa Mary' });
  posting(other);
  await burst(other, '2026-12-30', [['08:54:05', 'image'], ['08:54:21', 'text', '250']]);
  await burst(other, '2026-12-30', [['17:44:58', 'text', '460 nalumunye jomayi']]);
  assert.strictEqual(waitingFor(other).length, 1);
  for (const words of ['3 bedroom kira', '12 decimals kyanja', '50 by 100 kira', 'kira 300m', 'call 0772123456 kira', '30 minutes from kira', '2026 kira', 'kira', '460']) {
    assert.strictEqual(route.numberAndPlace(words, { whatsapp_agent_self_intake: true }), null, words);
  }
});

// ------------------------------------------------------------- how adverts are read

const reads = (caption) => {
  const facts = route.employeePropertyFacts(caption, { whatsapp_agent_self_intake: true, agent: { id: 'x' } });
  const type = facts.listingType;
  const building = type === 'commercial' ? route.advertCommercialBuilding(caption, facts.price) : null;
  const kind = building?.type || route.advertPropertyType(caption, type);
  const size = route.employeeLandSize(caption);
  return {
    type, kind, area: facts.locationPatch?.area, district: facts.locationPatch?.district, price: facts.price, per: facts.pricePeriod,
    size: size.value ? `${size.value} ${size.unit}` : '',
    title: route.ownerForwardListingTitle({ listingType: type, area: facts.locationPatch?.area, bedrooms: facts.bedroomDraft?.bedrooms, propertyType: kind, block: route.advertBlockFor(caption, type), building, landSizes: facts.landSizes, pricePeriod: facts.pricePeriod })
  };
};

test('a school named between two commas, "4&half acres" and Kyebando in Nansana', () => {
  const school = reads('Nansana kyebando, Kabaka land, school, 4&half acres 4.5bn');
  assert.deepStrictEqual(school, { type: 'commercial', kind: 'other', area: 'Kyebando Nansana', district: 'Wakiso', price: 4500000000, per: 'once', size: '4.5 acres', title: 'School for sale in Kyebando Nansana' });
  // What is around a plot is not what is for sale, nor is a school at a plot's price.
  assert.strictEqual(reads('Land in Gayaza, near hospital, school, market, 20 decimals 80m').type, 'land');
  assert.strictEqual(reads('Plot in Gayaza, school, 50x100, 60m').type, 'land');
  assert.strictEqual(route.loneBuildingItem('land in kira, school, church, 5 acres 1bn', 1e9), '');
  // Kampala's Kyebando is still the one a bare "Kyebando" finds.
  assert.strictEqual(reads('House for sale in Kyebando near Kalerwe 3 bedrooms 250m').district, 'Kampala');
});

test('halves and quarters of an acre', () => {
  const size = (text) => { const found = route.employeeLandSize(text); return `${found.value} ${found.unit}`; };
  assert.strictEqual(size('A house for sale in Muyenga, 5 bedrooms, sitted on half an acre, $500,000'), '0.5 acres');
  assert.strictEqual(size('Land for sale in Kakiri, 4 and a half acres at 60m per acre'), '4.5 acres');
  assert.strictEqual(size('4½ acres in Kakiri'), '4.5 acres');
  assert.strictEqual(size('One and half acres for sale in Gayaza 200m'), '1.5 acres');
  assert.strictEqual(size('Land 1/2 acre in Matugga 90m'), '0.5 acres');
  assert.strictEqual(size('Three quarters of an acre in Bulenga 210m'), '0.75 acres');
  assert.strictEqual(size('House in Kira on 12 and a half decimals 450m'), '12.5 decimals');
  assert.strictEqual(size('2 half acre plots in Gayaza 80m each'), '0.5 acres');
  assert.strictEqual(size('An acre for sale in Kira'), '1 acres');
  // Several sizes, each at its own price: the plot it is priced from.
  assert.strictEqual(size('land in garuga for sale in different sizes ranging from 100x100 at 320m ugs,100x50 at 160m ugs,half acer 520m ugs its around off of 4 acers each at 900m ugs'), '5000 sq_ft');
  assert.strictEqual(reads('Half an acre of land for sale in Kira at 200m').per, 'once');
});

test('a commercial plot is land, whatever could be built on it, and "a plot for sale" is not a price per plot', () => {
  const plot = reads('A commercial plot for sale in Kiwatule ( sunset road)\n\n* 25 decimals on main road, with old rentals, with a private milo land title on table , for office and apartments\n\nPrice is ugx. 750m');
  assert.deepStrictEqual([plot.type, plot.kind, plot.title, plot.size], ['commercial', 'commercial_land', 'Commercial land for sale in Kiwatule', '25 decimals']);
  assert.strictEqual(reads('Commercial land for rent in Namanve 2 acres 5m per month').title, 'Commercial land for rent in Namanve');
  assert.strictEqual(reads('Commercial building with 6 shops on sale in Kireka on 12 decimals at 700m').kind, 'retail shop');
  const units = reads('A plot for sale in Kiwatule!!\n\n* 2 units , each has 2 bedrooms, making 3m per month, sitted on 15 decimals\n\nPrice is ugx. 300m');
  assert.deepStrictEqual([units.title, units.per], ['2 rental units for sale in Kiwatule', 'once']);
  assert.strictEqual(reads('10 plots in Kira 50x100 at 35m per plot').per, 'plot');
  assert.strictEqual(reads('Plot for sale in komambaga\n45 million').district, 'Kampala');
  assert.strictEqual(reads('House in Kira, 3 bedrooms, school, hospital nearby, 300m').area, 'Kira', 'what is nearby is not where it is');
});

test('"slightly negotiable" is left as a whole sentence when the price is taken out', () => {
  const { finishAiDraft } = require('../services/listingCaptionRewrite');
  const words = 'House of 2 bedrooms. Asking price is 85 million slightly negotiable.';
  assert.match(finishAiDraft('A house with 2 bedrooms. The asking price is UGX 85 million, slightly negotiable.', words, {}), /The price is slightly negotiable\.$/);
});

// ------------------------------------------------------- a buyer an agent has

test('what an agent\'s client wants is a request; what is theirs, or a question, is not', () => {
  const request = (text) => route.agentClientRequest(text);
  assert.deepStrictEqual(request('I have a client looking for a 3 bedroom house to rent in Kira, budget 1.5m'), { type: 'rent', what: 'a 3-bedroom house to rent', places: ['Kira'], budget: 1500000, beds: 3 });
  assert.deepStrictEqual(request('Looking for 5 acres of farmland in Luwero budget 100m').places, ['Luwero']);
  assert.strictEqual(request('My client needs land in Gayaza, 50x100, 40m').type, 'land');
  for (const text of [
    'i need to know about my property in Kira', 'I want your help with my house in Kira', 'I need the house photos', 'I want to sell a house in Kira 300m',
    'I have a buyer for this house', 'Need a buyer for my land in Gayaza 80m', 'House for sale in Kira 300m', 'I need my listing removed',
    'I want to post a house for rent in Kira', '3 bedroom house for rent in Najjera 1.2m', 'I need you to call me about the plot',
    'Am looking for a tenant for my house in Kira', 'I need more details about house in Kira', 'Thank you, I need to update the price of the land in Matugga to 60m'
  ]) assert.strictEqual(request(text), null, text);
});

// ------------------------------------------------------------------- names

test('an agent\'s own name renames the page wherever they are in the chat, and never a customer\'s search', async () => {
  const say = async (phone, name, body, step) => {
    state.sessions.clear();
    state.renamed.length = 0;
    if (name) agentOn(phone, { name }); else state.agent = null;
    state.sessions.set(phone, { step, data: step === 'employee_property_media' ? { ...route.agentSelfIntakeSessionData(state.agent), property_ids: [] } : { last_search_area: 'Kira' } });
    return sendAny(phone, { body });
  };
  for (const step of ['main_menu', 'employee_property_media']) {
    const reply = await say('256700000001', 'ADAM', 'Name is Amos Testa\nContact is 0700000001', step);
    assert.strictEqual(reply.message, '👍 Thank you, Amos! Your makaug page now shows your name: *Amos Testa*.', step);
    assert.deepStrictEqual(state.renamed, ['Amos Testa']);
  }
  await say('256700000001', 'ADAM', 'My name is Amos Testa', 'main_menu');
  const resting = state.sessions.get('256700000001');
  assert.strictEqual(resting.step, 'main_menu');
  assert.strictEqual(resting.data.last_search_area, 'Kira', 'the chat stays where it was');
  assert.strictEqual(resting.data.whatsapp_agent_self_intake, undefined, 'and does not turn into a posting session');
  const right = await say('256700000001', 'ADAM', 'Am not Adam, am Amos Testa', 'main_menu');
  assert.match(right.message, /^👍 Thank you, and sorry for the wrong name\. Your makaug page now shows \*Amos Testa\*/);
  for (const body of ['The name is wrong', 'Name is required', 'my name is not Adam']) {
    await say('256700000001', 'ADAM', body, 'employee_property_media');
    assert.deepStrictEqual(state.renamed, [], body);
  }
  const customer = await say('256700000777', '', 'Name is Grace Testa\nContact is 0700000777', 'main_menu');
  assert.match(customer.message, /^Nice to meet you, Grace 🙏/);
  assert.strictEqual(route.nameTheyGave('Name is wrong'), '');
});

test('a phone number on its own is a way to reach them, not a search', () => {
  for (const text of ['Contact is 0700000001', '0772 123 456', '+256 772 123456', 'My number is 0772123456 please call', '+256772123456 / 0701123456']) assert.strictEqual(route.onlyAPhoneNumber(text), true, text);
  for (const text of ['Contact Musa 0772123456', 'House 0772123456', 'budget 0772123456 kira', '0772123456 50m', 'call me', '']) assert.strictEqual(route.onlyAPhoneNumber(text), false, text);
  assert.match(route.phoneNumberReply('en'), /^📞 Thank you\. I've passed that number to our team\. We call between 9am and 6pm\./);
  assert.deepStrictEqual(route.phoneNumberGiven('Name is Grace Testa\nContact is 0700000777'), { name: 'Grace Testa' });
  assert.match(route.phoneNumberReply('en', 'Grace Testa'), /^📞 Thank you, Grace\. I've passed that number/);
  for (const text of ['My name is Grace', 'House for sale in Kira 300m call 0772123456', '2 bedroom in Kira 800k 0772123456']) assert.strictEqual(route.phoneNumberGiven(text), null, text);
  const runtime = read('routes/whatsapp.js').slice(read('routes/whatsapp.js').indexOf('async function processInboundRuntimeUnlocked'));
  assert.match(runtime, /\? phoneNumberGiven\(effectiveBody\)\n\s+: null;\n\s+if \(numberGiven\) \{\n\s+deferWhatsappWork\('phone number alert'/);
});

test('a page renamed takes the greeting with it, unless somebody chose another', async () => {
  const names = require('../services/agentNameOnListings');
  const cache = require('../services/agentNameService');
  const saved = cache.setCachedGreetingName;
  const cleared = [];
  cache.setCachedGreetingName = (id, name) => cleared.push([id, name]);
  const id = '00000000-0000-4000-8000-000000000009';
  const run = async (greeting, from, to) => {
    const writes = [];
    const client = { query: async (sql, params) => (/^SELECT greeting_name/.test(sql) ? { rows: [{ greeting_name: greeting }] } : (writes.push(params), { rows: [] })) };
    return [await names.carryAgentNameToGreeting({ agentId: id, from, to }, client), writes.length];
  };
  try {
    assert.deepStrictEqual(await run('Martin', 'martin', 'Testa Property Master'), [true, 1]);
    assert.deepStrictEqual(await run('Boss', 'martin', 'Testa Property Master'), [false, 0], 'a name chosen for them stays');
    assert.deepStrictEqual(await run('Testa', 'Testa Mary', 'Testa Grace'), [false, 0], 'still their name');
    assert.deepStrictEqual(await run('', 'martin', 'Testa Property Master'), [false, 0]);
    assert.deepStrictEqual(cleared, [[id, '']]);
  } finally {
    cache.setCachedGreetingName = saved;
  }
  for (const file of ['routes/admin.js', 'routes/adminAgentManager.js', 'routes/agents.js']) assert.match(read(file), /carryAgentNameToGreeting\(\{/, file);
  const welcome = require('../services/agentWelcomeService').buildApprovedMessage({ agent: { id, full_name: 'ADAM', makaug_agent_number: 'MKA-AG-1' } });
  assert.match(welcome, /It shows the name \*ADAM\*\. If that isn't right, reply \*My name is …\* with the right one\./);
});

test('the team\'s note of several properties carries the name on the page now', async () => {
  const sent = [];
  const rows = [1, 2].map((n) => ({
    id: `00000000-0000-4000-8000-00000000000${n}`, inquiry_reference: `MK-${n}`, status: 'pending', created_at: new Date(), agent_name_now: 'Amos Testa',
    deferred: { body: `🏠 *New property from ADAM — waiting for review*\n🏠 land · for sale\nRef MK-${n}`, agent_id: 'a', agent_name: 'ADAM', kind: 'submitted_batch' }
  }));
  const fake = { query: async (sql) => (/submitted_batch/.test(sql) ? { rows } : { rows: [] }) };
  process.env.LEAD_DESK_ALERT_WHATSAPP = '256700000111';
  await desk.sendAgentAlertBatches(fake, { force: true, send: async (_db, body) => { sent.push(body); return [{ status: 'queued' }]; } });
  assert.match(sent[0], /^🏠 \*2 more properties from Amos Testa — waiting for review\*/);
  assert.match(read('services/leadDeskService.js'), /\(SELECT a\.full_name FROM agents a WHERE a\.id = properties\.agent_id\) AS agent_name_now/);
});

// ------------------------------------------------------- voice notes, in line

test('a voice note is no photo, and what was heard in it is a hint', async () => {
  sendOrder.resetSendOrderForTests();
  const line = 'voice-line';
  const t0 = 1_800_000_000_000;
  const options = { settleMs: 0, closeHoldMs: 0 };
  let release;
  const first = sendOrder.runInSendOrder(line, { senderMs: t0, media: true }, () => new Promise((resolve) => { release = resolve; }), options);
  const rest = [[t0 + 200, { media: true, voice: true }], [t0 + 500, { media: true }], [t0 + 900, { media: true }]]
    .map(([senderMs, flags]) => sendOrder.runInSendOrder(line, { senderMs, ...flags }, async () => null, options));
  await new Promise((done) => setImmediate(done));
  assert.strictEqual(sendOrder.voiceInSameRun(line, t0), true);
  assert.strictEqual(sendOrder.mediaWaiting(line), 2, 'the note is not counted as a photo');
  assert.strictEqual(sendOrder.mediaInSameRun(line, t0), 2);
  assert.strictEqual(sendOrder.voiceInSameRun(line, t0 - 60000), false, 'a minute before is another run');
  release();
  await Promise.all([first, ...rest]);
  assert.strictEqual(route.tidyHeardWords('nyumba nyumba nyumba nyumba e Kira'), 'nyumba e Kira');
  assert.strictEqual(route.agentVoiceNoteLine('Plot e Kira'), 'Voice note (listen to it in the chat). Heard as, and it may be wrong: Plot e Kira');
  assert.strictEqual(route.agentVoiceNoteLine(''), 'Voice note (listen to it in the chat)');
});

// ------------------------------------------ a newcomer's video, a removed agent

test('a newcomer\'s video with its whole advert written on it is read; a house with no words is not', async () => {
  const POSTER = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=';
  const ocr = (text) => ({ readPosterWords: async () => ({ text, readings: [text] }) });
  const readVideo = (phone, text, extra = {}) => route.captionFromVideoPoster({
    phone, session: { current_step: 'main_menu', session_data: {} }, step: 'main_menu', mediaType: 'video/mp4', mediaUrl: '',
    metadata: { video_poster_data_url: POSTER }, deps: { ocr: ocr(text) }, ...extra
  });
  state.agent = null;
  const advert = await readVideo('256700000931', 'Plot for sale in komambaga 45 million');
  assert.ok(advert);
  assert.deepStrictEqual([advert.facts.listingType, advert.facts.price, advert.facts.locationPatch.area], ['land', 45000000, 'Komamboga']);
  assert.strictEqual(await readVideo('256700000932', 'house in Kira'), null, 'only a whole advert');
  assert.strictEqual(await readVideo('256700000933', 'Plot for sale in Kira 45 million', { step: 'st_host_photos' }), null, 'not in the middle of something else');
  assert.strictEqual(await readVideo('256700000189', 'Plot for sale in Kira 45 million'), null, 'staff have their own way in');
  for (let n = 0; n < 8; n += 1) assert.strictEqual(route.newcomerVideoReadsLeft('256700000934'), true);
  assert.strictEqual(route.newcomerVideoReadsLeft('256700000934'), false, 'eight an hour');
});

test('a removed agent\'s videos with no words are answered, twice a day at most', async () => {
  const billing = require('../services/billingOpsService');
  const saved = { query: db.query, settings: billing.getSettings, deliver: handoff.deliverWhatsapp };
  const sent = [];
  const now = Date.now();
  const snapshot = { rejoin_sent_at: new Date(now - 3 * 86400000).toISOString() };
  const at = (hoursAgo) => new Date(now - hoursAgo * 3600000);
  const video = (n, hoursAgo) => ({ id: n, wa_message_id: `v${n}`, created_at: at(hoursAgo), message_type: 'media', payload: { body: '', keptMediaUrl: `https://media.test.invalid/v${n}.mp4`, keptMediaType: 'video/mp4', mediaUrl: `https://media.test.invalid/v${n}.mp4`, mediaType: 'video/mp4' } });
  let rows = [video(1, 30), video(2, 30), video(3, 1)];
  db.query = async (sql) => {
    if (/FROM agents WHERE id = \$1/i.test(sql)) return { rows: [{ id: 'a', full_name: 'Testa Agent', greeting_name: 'Testa', removed_at: at(96).toISOString(), removal_snapshot: snapshot }] };
    if (/FROM whatsapp_messages/i.test(sql)) return { rows };
    if (/UPDATE agents SET removal_snapshot/i.test(sql)) snapshot.kept_note_at = new Date().toISOString();
    return { rows: [] };
  };
  billing.getSettings = async () => ({ agent_fee: { monthly_ugx: 50000 } });
  handoff.deliverWhatsapp = async ({ body }) => { sent.push(body); return { status: 'queued' }; };
  try {
    assert.strictEqual((await route.sendKeptAdvertsNote({ agent: { id: 'a' }, phone: '256700000002' })).sent, true);
    assert.strictEqual(sent[0], [
      "Thank you, Testa 🙏 I've kept your 3 videos safe. You don't need to send them again.",
      '',
      'They came with no words. For each property, please type what it is, for rent or sale, the area and the price, so our team can put it up.',
      '',
      'They all go to our team for review as soon as you rejoin (the agent plan is UGX 50,000 a month), and your earlier listings come back up at the same time. The payment link is in my message above.',
      '',
      'Any questions, just reply here.'
    ].join('\n'));
    rows = [...rows, video(4, -0.001)];
    assert.strictEqual((await route.sendKeptAdvertsNote({ agent: { id: 'a' }, phone: '256700000002' })).reason, 'told_today');
    snapshot.kept_note_at = at(13).toISOString();
    assert.strictEqual((await route.sendKeptAdvertsNote({ agent: { id: 'a' }, phone: '256700000002' })).sent, true);
    assert.match(sent[1], /^Thank you, Testa 🙏 I've kept your 2 videos safe with what you sent before\./);
    // An advert with words is named as before, and the wordless ones are asked about.
    snapshot.kept_note_at = at(0.5).toISOString();
    rows = [...rows, { id: 9, wa_message_id: 'm9', created_at: at(0.1), message_type: 'text', payload: { body: 'Plot for sale in Kira 50x100 at 85m' } }];
    await route.sendKeptAdvertsNote({ agent: { id: 'a' }, phone: '256700000002' });
    assert.match(sent[2], /I've kept this one safe:\n\n• Plot in Kira · UGX 85,000,000\n\nI've also kept 3 videos that came with no words\./);
  } finally {
    db.query = saved.query;
    billing.getSettings = saved.settings;
    handoff.deliverWhatsapp = saved.deliver;
  }
});

test('"That looks like a car" is said once, also when it comes under another answer', async () => {
  const notice = require('../services/vehicleAdvert').notice('car');
  const saved = db.query;
  let said = [notice];
  db.query = async (sql) => (/FROM outbound_message_queue/.test(sql) ? { rows: said.map((text) => ({ text })) } : { rows: [] });
  try {
    const house = '✅ *Saved — your property in Ndejje is with our team for review.*\n\n🏠 3 bedroom house · for sale';
    assert.strictEqual(await route.withoutNoticeSaidLately('256700000302', `${house}\n\n${notice}`), house);
    said = [];
    assert.strictEqual(await route.withoutNoticeSaidLately('256700000302', `${house}\n\n${notice}`), `${house}\n\n${notice}`);
    said = [`${house}\n\n${notice}`];
    assert.strictEqual(await route.withoutNoticeSaidLately('256700000302', `${house}\n\n${notice}`), house, 'said under another answer counts');
  } finally {
    db.query = saved;
  }
});
