'use strict';

/**
 * 30 Dec 2026, daytime: what the morning's and the afternoon's chats taught.
 *
 * - An agent sent the words of a house and its ten photos inside three
 *   seconds, and his next advert 22 seconds later. Two photos went on the
 *   house; the other eight were set aside as photos "in the middle of several
 *   properties", because by the time each was stored the next advert was in line.
 * - Half an hour later he typed "80 acres of coffee plantation on sale located
 *   at Mubende. It's a freehold land title…". Those eight photos, five of a
 *   bungalow and four videos of other places went onto it, the place was read
 *   as "It's", and it went live showing a house.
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
async function send(phone, { body = '', image = false, video = false, voice = false, waiting = 0, described = 0, describedInRun = 0, sentAt = 0 } = {}) {
  const current = state.sessions.get(phone) || { step: 'main_menu', data: {} };
  const reply = await route.handleEmployeeWhatsappIntake({
    phone,
    body,
    mediaUrl: '',
    runtime: {
      provider: 'web_bridge',
      mediaType: image ? 'image/jpeg' : video ? 'video/mp4' : voice ? 'audio/ogg' : '',
      mediaCount: image || video ? 1 : 0,
      photoCandidates: image ? [{ data_url: await jpeg(), mime_type: 'image/jpeg', width: 640, height: 480 }] : [],
      mediaCandidates: video ? [{ data_url: mp4(), mime_type: 'video/mp4' }] : [],
      mediaWaiting: waiting,
      describedWaiting: described,
      describedInRun,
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

// ------------------------------------------------------------- a dozen adverts in an hour

/**
 * Messages as they came, each `[time, kind, words]`, handled one at a time
 * while the ones that have arrived since wait in line, as the webhook does.
 * A photo or a video takes about three seconds to store.
 */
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
      sendOrder.runInSendOrder(line, { senderMs: message.at, media: !['text', 'voice'].includes(message.kind) }, async () => {
        await new Promise((done) => setImmediate(done));
        return send(phone, {
          body: message.body,
          image: message.kind === 'image',
          video: message.kind === 'video',
          voice: message.kind === 'voice',
          waiting: sendOrder.mediaWaiting(line),
          described: sendOrder.describedWaiting(line),
          describedInRun: sendOrder.describedInSameRun(line, message.at),
          sentAt: message.at
        });
      }, options).then(resolve, reject);
      for (const item of behind) {
        sendOrder.runInSendOrder(line, { senderMs: item.at, media: !['text', 'voice'].includes(item.kind), describes: looksLikePropertyCaption(item.body) }, async () => null, options).catch(() => null);
      }
    });
    if (reply?.message) replies.push(reply.message);
    clock += ['text', 'voice'].includes(message.kind) ? 400 : 3000;
  }
  return replies;
}

const HOUSE = 'END OF YEAR HOT DEAL SHELL HOUSE ON SALE LOCATED AT #SEETA_BAJJO RD FEW METERS OFF NEW TARMAC HAS 3 BEDROOMS, 2 BATHROOM, SPACIOUS KITCHEN AND STORE SEATED ON #13DECIMALS #TITLED SELLING AT #125M UGX';
const photosOf = (match) => {
  const row = state.props.find((item) => match.test(`${item.title} ${item.area} ${item.price}`));
  return row ? { photos: row.images.length, videos: (row.extra_fields.video_urls || []).length } : null;
};
const waitingFor = (phone) => {
  const data = state.sessions.get(phone).data;
  return [
    { words: data.pending_property_caption || '', media: (data.pending_property_media || []).length },
    ...(data.pending_property_queue || []).map((entry) => ({ words: entry.caption, media: entry.media.length }))
  ].filter((entry) => entry.words || entry.media);
};

test('photos sent with their words stay with them, however many adverts are in line behind', async () => {
  const phone = '256700000802';
  agentOn(phone, { name: 'Testa Homes' });
  posting(phone);
  await burst(phone, '2026-12-30', [
    ['10:27:22', 'text', HOUSE],
    ...['23.1', '23.3', '23.5', '23.7', '24.0', '24.2', '24.4', '24.6', '24.8', '25.0'].map((s) => [`10:27:${s}`, 'image']),
    ['10:27:47', 'video', 'Quick sale!!! A plot for sale in kyanja ring road. * 12 decimals in a fence, with a private milo land title on table! Price is ugx. 150m'],
    ['10:28:46', 'image', 'Good deal!! A house for sale in kisasi town!! * 4 bedrooms, 5 bathrooms, sitted on 11 decimals with a private milo land title on table! Price is ugx. 450m'],
    ['10:29:23', 'video', 'Kigo 50 decimals Lake view It is near the kigo highway 450 million ugx'],
    ['10:29:24', 'video'],
    ['10:30:05', 'voice'], ['10:30:05.4', 'voice'],
    ['10:30:06', 'image'], ['10:30:06.5', 'image'], ['10:30:07', 'image'], ['10:30:07.3', 'image'], ['10:30:07.6', 'image'], ['10:30:08', 'video'],
    ['10:32:05', 'video', '52 decimals private mailo land for sale at UGX 1B Negotiable located at Ntinda Kulambiro']
  ]);
  assert.deepEqual(photosOf(/Seeta/), { photos: 10, videos: 0 }, 'all ten photos of the house');
  assert.deepEqual(photosOf(/Kigo/), { photos: 0, videos: 2 }, 'both videos of the Kigo land');
  assert.deepEqual(photosOf(/Kyanja/), { photos: 0, videos: 1 });
  assert.deepEqual(photosOf(/Kisaasi/), { photos: 1, videos: 0 });
  assert.deepEqual(photosOf(/Kulambiro/), { photos: 0, videos: 1 });
  assert.equal(waitingFor(phone).filter((entry) => !entry.words).reduce((sum, entry) => sum + entry.media, 0), 6, 'the bungalow, sent with a voice note, waits for its own words');
});

test('photos waiting from before other adverts never go to the next one typed', async () => {
  const phone = '256700000803';
  agentOn(phone, { name: 'Testa Homes' });
  posting(phone);
  await burst(phone, '2026-12-30', [
    ['10:29:23', 'video', 'Kigo 50 decimals Lake view It is near the kigo highway 450 million ugx'],
    ['10:30:05', 'voice'], ['10:30:06', 'image'], ['10:30:06.5', 'image'], ['10:30:07', 'image'],
    ['10:30:34', 'video', 'LAND FOR SALE 5 Acres each at 27m titled in Zigoti mityana road. This land is basically for farming'],
    ['10:50:25', 'video'],
    ['10:55:32', 'video', '3 acre for sale at masaka rd Buwama Agreement price 13m per acre'],
    ['10:57:03', 'image', 'KAMENGO MASAKA ROAD, Mpigi district 1.5 ACRES AT ONLY 35 MILLION POWER AVAILABLE WITH COFFEE AND BANANA PLANTATIONS'],
    ['10:59:22', 'text', "80 acres of coffee plantation on sale located at Mubende. It's a freehold land title. The selling price is 18m per acre."],
    ['10:59:31', 'video']
  ]);
  const coffee = photosOf(/Mubende|18000000/);
  assert.ok(!coffee || (coffee.photos === 0 && coffee.videos <= 1), `the coffee land has at most its own video: ${JSON.stringify(coffee)}`);
  const loose = waitingFor(phone).filter((entry) => !entry.words).reduce((sum, entry) => sum + entry.media, 0);
  assert.equal(loose, 4, 'three photos and a video still wait for their own words');
});

// ------------------------------------------------------------- a price in short, and a person after two tries

test('"250" under a house\'s photos is asked about as a price; two answers we cannot read bring a person', async () => {
  const phone = '256700000455';
  agentOn(phone, { name: 'Testa Mary' });
  posting(phone);
  at('2026-12-30T08:54:05Z');
  for (let i = 0; i < 5; i += 1) { await send(phone, { image: true, waiting: 4 - i }); tick(300); }
  await send(phone, { video: true });
  tick(15000);
  const first = await send(phone, { body: '250' });
  assert.match(first.message, /^📝 Got your 5 photos and 1 video, and \*250\*\./);
  assert.match(first.message, /Is 250 the price: UGX \*250 million\* to buy, or UGX \*250,000 a month\* to rent\?/);
  assert.doesNotMatch(first.message, /for "250"/);
  assert.equal(state.team.length, 0);

  tick(20 * 60 * 1000);
  const second = await send(phone, { body: '600' });
  assert.match(second.message, /^🙏 Thank you\. I can't work out this property from what you typed, sorry, so I have asked our team to help you\. A person will call or message you here\./);
  assert.match(second.message, /Your 5 photos and 1 video are safe with me: no need to send them again\./);

  // The words, when they come: the price in them is the price, and the bare numbers go.
  tick(60000);
  const words = await send(phone, { body: '4 bedroom house for sale in Nalumunye, Wakiso, 600 million' });
  assert.match(words.message, /✅ \*Saved — your property in Nalumunye is with our team for review\.\*/);
  assert.equal(state.props.length, 1);
  assert.equal(Number(state.props[0].price), 600000000);
  assert.doesNotMatch(JSON.stringify(state.props[0].extra_fields.source_caption || ''), /250/);
});

test('the number that was waiting is the price when the words say how to read it', () => {
  const read = (waiting, words) => {
    const caption = route.bareNumberWithWords(waiting, words, {});
    const facts = route.employeePropertyFacts(caption || 'x', {});
    return [facts.price, facts.pricePeriod];
  };
  assert.deepEqual(read('250', 'house for sale in Kira, Wakiso'), [250000000, 'once']);
  assert.deepEqual(read('250', 'single room to rent in Kira, Wakiso'), [250000, 'month']);
  assert.deepEqual(read('1500', 'to rent, 2 bedroom apartment in Kira'), [1500000, 'month']);
  assert.equal(route.bareNumberWithWords('250', '600', {}), '', 'two numbers say nothing more');
  assert.equal(route.bareNumberWithWords('50 by 100', 'plot in Kira', {}), '');
  assert.deepEqual(route.bareNumbersOnly('0772 123 456'), [], 'a phone number');
  // Only when nothing at all can be read, twice in a row, and once.
  const data = {};
  const missing = ['type', 'price', 'exact area and district'];
  const media = [{ kind: 'image' }];
  assert.equal(route.noteUnreadAnswer(data, { missing, said: '250', media }), null);
  assert.equal(route.noteUnreadAnswer(data, { missing: ['price'], said: 'house in Kira', media }), null, 'something was read');
  assert.equal(route.noteUnreadAnswer(data, { missing, said: '250', media }), null);
  assert.deepEqual(route.noteUnreadAnswer(data, { missing, said: '600', media }), ['250', '600']);
  assert.equal(route.noteUnreadAnswer(data, { missing, said: 'ok ok', media }), null, 'the team is asked once');
});

// ------------------------------------------------------------- the name that is not theirs

test('"am not Martin, am Testa property master" renames the page, and only when that is the name it shows', async () => {
  const phone = '256700000368';
  agentOn(phone, { name: 'martin' });
  posting(phone);
  at('2026-12-30T09:20:00Z');
  const reply = await send(phone, { body: 'am not Martin, am Testa property master' });
  assert.deepEqual(state.renamed, ['Testa Property Master']);
  assert.match(reply.message, /^👍 Thank you, and sorry for the wrong name\. Your makaug page now shows \*Testa Property Master\*, and so do your properties\./);
  assert.equal(state.sessions.get(phone).data.agent.full_name, 'Testa Property Master');

  const agent = { id: 'x', full_name: 'martin', greeting_name: 'Martin' };
  for (const [words, name] of [
    ["I'm not Martin, my name is KATO JOHN", 'Kato John'],
    ['I am Testa Property Master, not Martin', 'Testa Property Master'],
    ['am not an agent, am a buyer', ''],
    ['am not Martin am looking for a house', ''],
    ['am not Peter, am Paul', ''],
    ["It is not Martin's house, it is mine", '']
  ]) assert.equal(route.nameTheyPutRight(words, agent), name, words);
});

test('a page renamed carries the name to its listings\' own words', () => {
  const service = read('services/agentNameOnListings.js');
  assert.match(service, /WHERE agent_id = \$1::uuid/, 'only the agent\'s own');
  for (const file of ['services/callingFollowThrough.js', 'routes/adminAgentManager.js', 'routes/agents.js', 'routes/admin.js']) {
    assert.match(read(file), /carryAgentNameToListings\(\{ agentId/, file);
  }
  const { CONTACT_SENTENCE } = require('../services/agentNameOnListings');
  const sentence = new RegExp(CONTACT_SENTENCE.replace('[^\\n]', '[^\\n]'));
  const said = 'Nice house. Contact the owner for more. Contact martin to confirm current availability, full specifications and viewing arrangements.';
  assert.equal(said.replace(sentence, 'Contact Testa to confirm current availability'),
    'Nice house. Contact the owner for more. Contact Testa to confirm current availability, full specifications and viewing arrangements.');
});

// ------------------------------------------------------------- a developer's floor plans

test('pictures named only by the type of home are for the developer\'s project, never new adverts', async () => {
  const phone = '256700000836';
  agentOn(phone, { name: 'Testa Developer', projects: [{ id: '00000000-0000-4000-8000-0000000000a1', name: 'Testa Rise Apartments', slug: 'testa-rise', status: 'published', area: 'Bugolobi' }] });
  posting(phone);
  at('2026-12-30T08:15:00Z');
  const first = await send(phone, { image: true, body: '3 bedroom luxury Apartment' });
  assert.match(first.message, /^✅ \*Thanks — received for Testa Rise Apartments\.\*/);
  tick(60000);
  await send(phone, { image: true });
  tick(5000);
  const label = await send(phone, { body: '3 bedroom - Comfortable' });
  assert.match(label.message, /Testa Rise Apartments/);
  tick(60000);
  const third = await send(phone, { image: true, body: '2 bedroom Apartments' });
  assert.match(third.message, /received for Testa Rise Apartments/);
  tick(60000);
  const last = await send(phone, { body: 'All those are floor plans for sale' });
  assert.match(last.message, /Testa Rise Apartments/);
  for (const reply of [first, label, third, last]) assert.doesNotMatch(reply.message, /Still needed|area and district/);
  // The project's own record is written once the reply has gone.
  for (let i = 0; i < 50 && state.projectUpdates.length < 4; i += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(state.projectUpdates.length >= 4, `every one reaches the project: ${state.projectUpdates.length}`);
  assert.equal(state.projectUpdates.reduce((sum, item) => sum + item.media.length, 0), 3, 'with its picture');
  assert.equal(state.props.length, 0, 'and nothing waits in review as a property');

  for (const words of ['3 bedroom luxury Apartment', '3 bedroom - Comfortable', 'Floor plan', 'Penthouse']) assert.equal(route.onlyNamesAHomeType(words), true, words);
  for (const words of ['2 bedroom apartment for rent', '2 bedroom apartment in Kyanja', '3 bedroom house for sale', '3 bedroom apartments 250m', 'hello']) assert.equal(route.onlyNamesAHomeType(words), false, words);
});

// ------------------------------------------------------------- a brochure is named for its language

test('a brochure in a language it is not written in says it is in English', () => {
  const { BROCHURE_PRINTED_LANGUAGES, printedBrochureLanguage } = require('../services/offPlanBrochureDesigns');
  assert.deepEqual([...BROCHURE_PRINTED_LANGUAGES].sort(), ['en', 'lg', 'sw']);
  assert.equal(printedBrochureLanguage('ar'), 'en');
  assert.equal(printedBrochureLanguage('lg'), 'lg');
  const page = read('assets/off-plan.js');
  const listed = page.match(/const OFF_PLAN_BROCHURE_LANGUAGES = \[([^\]]+)\]/)[1].replace(/['\s]/g, '').split(',');
  assert.deepEqual(listed.sort(), ['en', 'lg', 'sw'], 'the button and the file agree');
  assert.match(page, /offPlanBrochureLabel\(\)/);
  assert.match(read('routes/off-plan.js'), /\$\{printedBrochureLanguage\(language\)\}-makaug-brochure\.pdf/);
});

test('a developer\'s page asks for a callback or a question, never a viewing of "No properties yet"', () => {
  const app = read('assets/makaug-app.js');
  assert.match(app, /initAgentBookingPanel\(b\.id, projectsOnly \? \{ tab: "callback" \} : \{\}\)/);
  assert.match(app, /\$\{projectsOnly \? "" : `<button type="button" class="is-active" data-agent-booking-tab="viewing"/);
  assert.match(app, /\$\{projectsOnly \? "" : `<button type="button" data-agent-booking-tab="offer"/);
  assert.match(app, /const totalVideoTours = projectsOnly \? projectFilms/, 'its films are counted');
  // With nothing of theirs to choose from, a callback shows no chooser.
  const from = app.indexOf('function agentBookingPlaceMarkup(places, withChange) {');
  const source = app.slice(from, app.indexOf('\n}\n', from) + 3);
  const run = (tab, options) => new Function('agentBookingLockedPlace', 'agentBookingTab', 'agentBookingOptions', 'agentBookingPlaceStepLabel', 'adminEscape', 'adminAttr', `${source}; return agentBookingPlaceMarkup('<option value="">No properties yet</option>', false);`)('', tab, options, () => 'Which one?', String, String);
  assert.equal(run('callback', { properties: [], stays: [] }), '');
  assert.match(run('callback', { properties: [{ id: 1 }], stays: [] }), /agent-booking-place/);
  assert.match(run('viewing', { properties: [], stays: [] }), /agent-booking-place/);
});

// ------------------------------------------------------------- turned down for pictures he had already sent

test('a listing turned down for having no pictures is offered the photos already waiting in the chat', async () => {
  const phone = '256700000627';
  const agent = agentOn(phone, { name: 'Testa Properties' });
  posting(phone);
  at('2026-12-30T05:10:00Z');
  for (let i = 0; i < 6; i += 1) { await send(phone, { image: true, waiting: 5 - i }); tick(400); }
  assert.equal(waitingFor(phone)[0].media, 6);
  const moderation = require('../services/listingModerationService');
  const query = db.query;
  db.query = async (sql, params = []) => {
    const q = String(sql).replace(/\s+/g, ' ').trim();
    if (/^SELECT phone, current_step, session_data FROM whatsapp_sessions WHERE RIGHT/.test(q)) {
      const row = [...state.sessions.entries()].find(([key]) => key.endsWith(params[0]));
      return { rows: row ? [{ phone: row[0], current_step: row[1].step, session_data: row[1].data }] : [] };
    }
    if (/^UPDATE whatsapp_sessions SET session_data = session_data \|\| \$2::jsonb, updated_at/.test(q)) {
      const row = state.sessions.get(params[0]);
      state.sessions.set(params[0], { step: row.step, data: { ...row.data, ...JSON.parse(params[1]) } });
      return { rows: [], rowCount: 1 };
    }
    return query(sql, params);
  };
  try {
    const listing = { id: '00000000-0000-4000-8000-0000000000b2', agent_id: agent.id, lister_phone: `+${phone}`, title: 'Land for sale in Kikandwa', inquiry_reference: 'MK-TEST-B2' };
    const waiting = await moderation.offerWaitingPhotos(listing, 'please provide pictures of the property');
    assert.equal(waiting, '6 photos');
    const offered = state.sessions.get(phone).data.turned_down_photo_offer.items;
    assert.deepEqual(offered.map(({ id, title, reference }) => ({ id, title, reference })), [{ id: listing.id, title: listing.title, reference: 'MK-TEST-B2' }], 'his YES knows which one');
    const { whatsapp } = moderation.buildOwnerStatusMessage({ listing, status: 'rejected', reason: 'please provide pictures of the property', waitingPhotos: waiting });
    assert.match(whatsapp, /📸 I have 6 photos of yours that came with no words\. Are they of this property\? Reply \*YES\* and I will add them and send it back to our team for review\./);
    // For another reason, or with nothing waiting, the notice is as before.
    assert.equal(await moderation.offerWaitingPhotos(listing, 'the price is missing'), '');
    state.sessions.get(phone).data.pending_property_media = [];
    assert.equal(await moderation.offerWaitingPhotos(listing, 'please provide pictures of the property'), '');
    assert.match(moderation.turnedDownNextStep('please provide pictures of the property'), /^📸 Send the new photos or a short video of it here, on their own/);
  } finally {
    db.query = query;
  }
});

test('"Please respond on this item" asks where their property is, and is told', async () => {
  const phone = '256700000901';
  agentOn(phone, { name: 'Testa Respond' });
  posting(phone);
  at('2026-12-30T09:00:00Z');
  for (const words of ['Please respond on this item', 'Any feedback on my property?', 'Kindly reply about my plot']) {
    const reply = await send(phone, { body: words });
    assert.match(reply.message, /^You have not sent me any properties yet\./, words);
    tick(60000);
  }
});

test('photos sent in several goes are asked for one property at a time', () => {
  const minute = 60 * 1000;
  assert.equal(route.sentInSeveralGoes([{ sentMs: 1000 }, { sentMs: 4000 }, { sentMs: 30000 }]), false, 'one album');
  assert.equal(route.sentInSeveralGoes([{ sentMs: 1000 }, { sentMs: 1000 + 5 * minute }]), true);
  assert.equal(route.sentInSeveralGoes([]), false);
});

// ------------------------------------------------------------- thanks in full sentences

test('"I really appreciate the great work you are doing" is thanks, never the words of his photos', async () => {
  const phone = '256700000627';
  agentOn(phone, { name: 'Testa Properties' });
  posting(phone);
  at('2026-12-30T05:10:00Z');
  for (let i = 0; i < 6; i += 1) { await send(phone, { image: true, waiting: 5 - i }); tick(400); }
  at('2026-12-30T11:10:31Z');
  const thanked = await send(phone, { body: 'Thank you makaug.com.\nI really appreciate the great work you are doing' });
  assert.match(thanked.message, /^You're welcome 🙏 I still have your 6 photos waiting for their words\./);
  assert.equal(waitingFor(phone)[0].words, '', 'not kept as a description');

  // His next advert, a video with its words and three photos in the same second, is saved whole.
  await burst(phone, '2026-12-30', [
    ['11:20:54.1', 'video', '11.5 acres, Kakiri Kikandwa\nLand title, Kyaapa\nPrivate Mailo \n2km from main road\nStarting selling from 4 acres\n60m per acre'],
    ['11:20:54.2', 'image'], ['11:20:54.4', 'image'], ['11:20:54.7', 'image']
  ]);
  assert.deepEqual(photosOf(/Kikandwa/), { photos: 3, videos: 1 });
  assert.deepEqual(waitingFor(phone), [{ words: '', media: 6 }], 'the six from the morning still wait for theirs');

  // Put on their listing from King, they leave the pile.
  const waiting = state.sessions.get(phone).data.pending_property_media;
  const query = db.query;
  db.query = async (sql, params = []) => {
    const q = String(sql).replace(/\s+/g, ' ').trim();
    if (/^SELECT phone, current_step, session_data FROM whatsapp_sessions WHERE RIGHT/.test(q)) {
      const row = [...state.sessions.entries()].find(([key]) => key.endsWith(params[0]));
      return { rows: row ? [{ phone: row[0], current_step: row[1].step, session_data: row[1].data }] : [] };
    }
    return query(sql, params);
  };
  try {
    assert.ok(waiting.every((item) => item.sha256), 'known by the file itself');
    assert.equal(await route.dropWaitingMedia(phone, waiting.slice(0, 6).map((item) => ({ sha256: item.sha256 }))), 6);
    assert.deepEqual(waitingFor(phone), []);
    assert.equal(await route.dropWaitingMedia(phone, [{ sha256: 'another' }]), 0);
  } finally {
    db.query = query;
  }
  for (const words of ['Thank you so much for the good work', 'You are doing a great job keep it up', 'We appreciate your support', 'Webale nnyo makaug', 'I love the way your team works', 'Thank you for posting my property']) {
    assert.equal(route.isWarmThanks(words), true, words);
  }
  for (const words of ['Thank you makaug, here is another plot in Kira 50m', 'Thanks, please add the photos', 'Thank you but the price is wrong', 'I love this plot', 'We are happy to sell our land', 'Great land for farming', 'Thank you. When will it be live']) {
    assert.equal(route.isWarmThanks(words), false, words);
  }
});
