'use strict';

/**
 * 29 Dec 2026, afternoon: what the morning's WhatsApp chats taught.
 *
 * - "My name is is Marvin" was kept as the description of two videos, and the
 *   agent was asked whether it was for rent or for sale.
 * - Thirteen adverts a colleague forwarded for an agent came out as "12
 *   properties sent for staff review". The first, "36 acres in Kiira for sale
 *   at 750 per acre", was folded into the next, a 50-decimal plot in the same
 *   area, and its video went live on that plot. Nobody was told.
 * - A new agent's house, seven photos, "Kitemu mukivu" and "65 million", was
 *   asked "rent or sale?" twice and never saved. The video she sent next was
 *   added to it, and the words that followed the video were asked for photos.
 * - A developer's agent, an hour after his project's page went up, sent
 *   corrections and a Google Maps pin. The pin was saved as an apartment for
 *   rent at UGX 6,193,963, the end of its longitude, and a price change was
 *   read twice as a new 2-bedroom for sale.
 * - Before he was an agent he said "Good morning Sir" and sent nine pictures
 *   of the project: "Sorry, I did not understand that", and a person.
 * - "…for sale in ntinda making 150m selling $5m" went live as "measuring 150
 *   square meters".
 * - "The price is negotiable." was written onto 36 acres whose agent never
 *   said so.
 * - A colleague answered our question about a price, and was told "This has
 *   not been saved: no Agent 007 batch is open … send it again".
 * - King had no way to put an agent's later WhatsApp videos on a live listing.
 * - An agent whose work here is an off-plan project had a page that opened on
 *   "0 Live listings" and "No active listings yet".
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
const rewrite = require('../services/listingCaptionRewrite');
const { isStaffSharedKingTool } = require('../utils/staffSharedKingTools');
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
async function send(phone, { body = '', image = false, video = false, waiting = 0 } = {}) {
  const current = state.sessions.get(phone) || { step: 'main_menu', data: {} };
  const reply = await route.handleEmployeeWhatsappIntake({
    phone,
    body,
    mediaUrl: '',
    runtime: {
      provider: 'web_bridge',
      mediaType: image ? 'image/jpeg' : video ? 'video/mp4' : '',
      mediaCount: image || video ? 1 : 0,
      photoCandidates: image ? [{ data_url: await jpeg(), mime_type: 'image/jpeg', width: 640, height: 480 }] : [],
      mediaCandidates: video ? [{ data_url: mp4(), mime_type: 'video/mp4' }] : [],
      mediaWaiting: waiting,
      senderMs: Date.now()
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

// --------------------------------------------------------------- a name is a name
test('"My name is is Marvin" names his page and is never the words of the videos that are waiting', async () => {
  assert.equal(route.selfIntroducedName('My name is is Marvin'), 'Marvin');
  assert.equal(route.selfIntroducedName('My names are Kato Paul'), 'Kato Paul');
  assert.equal(route.selfIntroducedName('My name is on the title'), '');

  const phone = '256700000357';
  agentOn(phone, { name: 'testa' });
  posting(phone);
  at('2026-12-29T07:19:41Z');
  await send(phone, { video: true });
  tick(4000);
  await send(phone, { video: true });
  at('2026-12-29T07:47:50Z');
  const reply = await send(phone, { body: 'My name is is Marvin' });
  assert.match(reply.message, /^👍 Thank you, Marvin! Your makaug page now shows your name: \*Marvin\*\./);
  assert.match(reply.message, /📸 Your 2 videos are safe with me\. Which property are they\?/);
  assert.doesNotMatch(reply.message, /Got your 2 videos for/);
  assert.deepEqual(state.renamed, ['Marvin']);
  const data = state.sessions.get(phone).data;
  assert.equal(data.pending_property_caption || '', '', 'the name is not kept as a description');
  assert.equal((data.pending_property_media || []).length, 2, 'the videos still wait for their words');
});

test('a page that already has a name is not renamed, and the name is still not a description', async () => {
  const phone = '256700000358';
  agentOn(phone, { name: 'Testa Property Hub' });
  posting(phone);
  at('2026-12-29T09:00:00Z');
  await send(phone, { image: true });
  tick(60000);
  const reply = await send(phone, { body: 'I am Okello Peter' });
  assert.match(reply.message, /^👍 Thank you, Okello/);
  assert.match(reply.message, /Your photo is safe with me/);
  assert.deepEqual(state.renamed, [], 'the page keeps its name');
  assert.equal(state.sessions.get(phone).data.pending_property_caption || '', '');
  // An advert that opens with a name is still an advert.
  const advert = await send(phone, { body: 'I am Okello Peter selling a 3 bedroom house in Kira, Wakiso at 350m' });
  assert.match(advert.message, /Saved — your property in Kira/);
});

// ------------------------------------------------------ two adverts, two properties
test('adverts in one area that are plainly different properties are never kept as one', () => {
  const acres = '36 acres in Kiira for sale at 750 per acre';
  const plot = 'Plot for sale in Kira Shimon Estate Size 50 decimals. Price 550M Well organized neighborhood';
  const block = 'Quick sale brand new Apartment block 12 units making 12m money needed 995m Kiira';
  assert.equal(route.employeeCaptionLikelySameProperty(acres, plot, {}), false, 'two plot sizes');
  assert.equal(route.employeeCaptionLikelySameProperty(acres, block, {}), false, 'land and a building');
  assert.equal(route.employeeCaptionLikelySameProperty('3 bedroom house for sale in Kira 350m', '5 bedroom house for sale in Kira', {}), false, 'homes of two sizes');
  // What was one property before still is.
  assert.equal(route.employeeCaptionLikelySameProperty('Plot in Kira 50x100 at 45m', 'Plot in Kira 12 decimals 45m', {}), true);
  assert.equal(route.employeeCaptionLikelySameProperty('House in Kira', '3 bedroom house for sale in Kira 350m', {}), true);
  assert.equal(route.landSizeInDecimals('36 acres in Kiira'), 3600);
  assert.equal(Math.round(route.landSizeInDecimals('plot 50 by 100 feet')), 11);
});

test('a price we cannot read is said back, with how to write it', () => {
  assert.deepEqual(route.unreadPriceHint('36 acres in Kiira for sale at 750 per acre'), { read: '750 per acre', example: '750m per acre' });
  assert.deepEqual(route.unreadPriceHint('House for sale at 350'), { read: '350', example: '350m' });
  for (const fine of ['Plot at 45m', 'Plot for sale at 50 by 100', 'located at 14 km from town', 'Price 550M']) {
    assert.equal(route.unreadPriceHint(fine), null, fine);
  }
});

const BATCH = [
  ['video', '36 acres in Kiira for sale at 750 per acre'],
  ['image', 'Plot for sale in Kira Shimon Estate Size 50 decimals. Price 550M Well organized neighborhood'],
  ['image', 'Good deal!!!! A house for sale in seguku Katale ( Entebbe road) * 4 bedrooms, 4 bathrooms, sitted on 40 decimals, with a private milo land title on table! Price is ugx. 600m only'],
  ['image', 'A plot for sale in Bunga - Gaba road!!! * 25 decimals plot size, near the road, private milo land title, suitable for many projects.. Price is ugx. 800m'],
  ['video', 'Quick sale brand new Apartment block 12 units making 12m money needed 995m Kiira']
];

test('a batch names the advert it could not save, saves the rest apart, and takes the answer', async () => {
  const phone = '256700000189';
  at('2026-12-29T04:36:58Z');
  state.sessions.set(phone, {
    step: 'employee_property_count',
    data: { whatsapp_employee_intake: true, employee_role: 'agent', agent: { id: '00000000-0000-4000-8000-000000000405', full_name: 'Testa Honest', status: 'approved', whatsapp: '+256700000405', phone: '+256700000405' }, agent_already_registered: true, intake_confirmed: true, property_ids: [] }
  });
  await send(phone, { body: '2' });
  at('2026-12-29T04:39:31Z');
  for (let index = 0; index < BATCH.length; index += 1) {
    const [kind, caption] = BATCH[index];
    await send(phone, { body: caption, image: kind === 'image', video: kind === 'video', waiting: BATCH.length - 1 - index });
    tick(600);
  }
  assert.equal(state.props.length, 4, 'the four complete adverts are four properties');
  assert.ok(state.props.every((row) => (row.images.length + (row.extra_fields.video_urls || []).length) === 1), 'each with its own one photo or video');
  at('2026-12-29T04:39:42Z');
  const refused = await send(phone, { body: 'Complete' });
  assert.match(refused.message, /^I have not completed this batch because one property still needs a detail\. Still needed: price\./);
  assert.match(refused.message, /\*Not saved yet:\*\n1\. "36 acres in Kiira for sale at 750 per acre" — needs the \*price\*: I read "750 per acre", but 750 of what\? Write it in full, e\.g\. \*750m per acre\*/);
  assert.match(refused.message, /4 properties from this batch are saved for staff review; this one does not hold them up\./);
  assert.match(refused.message, /reply \*CANCEL\*/);
  at('2026-12-29T04:45:00Z');
  await send(phone, { body: '750m per acre' });
  at('2026-12-29T04:45:20Z');
  const done = await send(phone, { body: 'Complete' });
  assert.match(done.message, /^✅ \*5 properties sent for staff review\*/);
  assert.match(done.message, /Properties received: 5\nNewly sent to staff review: 5/);
  const acres = state.props[state.props.length - 1];
  assert.deepEqual([acres.listing_type, acres.area, Number(acres.price)], ['land', 'Kira', 750000000]);
  assert.equal((acres.extra_fields.video_urls || []).length, 1, 'with its own video');
});

test('adverts that failed to save are named under "Could not be processed"', () => {
  const data = {};
  route.noteEmployeeBatchFailure(data, 'Shop for sale in Kira 90m', 'its video is too large to take');
  assert.deepEqual(route.employeeBatchFailureLines(data), ['• "Shop for sale in Kira 90m" — its video is too large to take. Please send it again.']);
  assert.match(read('routes/whatsapp.js'), /Could not be processed: \$\{batchCounts\.propertiesFailed\}\$\{failureLines\.length \? `\\n\$\{failureLines\.join\('\\n'\)\}` : ''\}/);
  const lines = route.unsavedAdvertLines({
    pending_property_caption: '36 acres in Kiira for sale at 750 per acre',
    pending_property_media: [{ url: 'https://media.test.invalid/a.mp4', mimeType: 'video/mp4' }],
    pending_property_queue: [{ caption: '', media: [{ url: 'https://media.test.invalid/b.jpg', mimeType: 'image/jpeg' }] }]
  });
  assert.equal(lines.length, 2);
  assert.match(lines[1], /^2\. 1 photo or video with no description — needs its description/);
});

// ----------------------------------------------------- tens of millions is a sale
test('a place and a price of 30M or more, with no word of letting, is for sale', () => {
  const data = { whatsapp_agent_self_intake: true };
  const facts = (text) => route.employeePropertyFacts(text, data);
  assert.equal(facts('Kitemu mukivu\n65 million').listingType, 'sale');
  assert.deepEqual(route.employeePropertyMissing(facts('Kitemu mukivu\n65 million')), []);
  assert.equal(facts('Near ice water Nsangi 60 million').listingType, 'sale');
  assert.equal(facts('Bugolobi $136k').listingType, 'sale', 'dollars from 20,000');
  // Still asked: a rent is possible, or nothing says where.
  for (const asked of ['Kololo 12m', '4 bedroom house in Kololo 12m', 'Kololo $3000', 'Kololo $8000', 'Ntinda 15m', '65 million']) {
    assert.ok(!facts(asked).listingType, asked);
  }
  assert.equal(facts('Kira 45m per month').listingType, 'rent');
  assert.equal(route.SALE_WITHOUT_SAYING_UGX, 30000000);
});

// -------------------------------------- words after a video describe that video
test('her house is saved on its price, and the words after her video take that video, not yesterday\'s', async () => {
  const phone = '256700000676';
  agentOn(phone, { name: 'testa' });
  at('2026-12-28T16:36:03Z');
  posting(phone);
  for (const sent of ['2026-12-28T16:36:03Z', '2026-12-28T16:38:32Z', '2026-12-28T16:42:24Z', '2026-12-28T16:46:02Z', '2026-12-28T16:48:25Z']) {
    at(sent);
    await send(phone, { video: true });
  }
  at('2026-12-29T08:11:41Z');
  for (let index = 0; index < 7; index += 1) { await send(phone, { image: true, waiting: 6 - index }); tick(300); }
  at('2026-12-29T08:12:39Z');
  const asked = await send(phone, { body: 'Kitemu mukivu' });
  assert.match(asked.message, /needs: is it for \*rent\* or for \*sale\*\?[^\n]*; the \*price\*/);
  at('2026-12-29T08:13:09Z');
  const house = await send(phone, { body: '65 million' });
  assert.match(house.message, /^✅ \*Saved — your property in Kitemu is with our team for review\.\*/);
  assert.match(house.message, /💰 UGX 65,000,000\n📸 7 photos saved/);
  assert.match(house.message, /📸 Still waiting from yesterday at 7:48 pm: the 5 videos you sent\./);
  at('2026-12-29T08:15:30Z');
  const video = await send(phone, { video: true });
  assert.equal(video.message || '', '', 'taken quietly');
  at('2026-12-29T08:18:09Z');
  const plot = await send(phone, { body: 'Near ice water Nsangi 60 million' });
  assert.match(plot.message, /^✅ \*Saved — your property in Nsangi is with our team for review\.\*/);
  assert.match(plot.message, /📸 1 video saved/);
  assert.equal(state.props.length, 2);
  const [kitemu, nsangi] = state.props;
  assert.deepEqual([kitemu.area, kitemu.images.length, (kitemu.extra_fields.video_urls || []).length], ['Kitemu', 7, 0], 'the house keeps its seven photos and gives the video back');
  assert.deepEqual([nsangi.area, nsangi.images.length, (nsangi.extra_fields.video_urls || []).length], ['Nsangi', 0, 1], 'the words after the video take it');
  const data = state.sessions.get(phone).data;
  assert.equal((data.pending_property_media || []).length, 5, 'yesterday\'s five videos still wait for their own words');
});

test('a video sent after a waiting advert\'s words goes with the words that follow it', async () => {
  for (const [second, complete] of [['Near ice water Nsangi 60 million', true], ['Plot near ice water Nsangi', false]]) {
    state.sessions.clear();
    state.props.length = 0;
    const phone = '256700000677';
    agentOn(phone, { name: 'Testa Agent' });
    at('2026-12-29T08:11:41Z');
    posting(phone);
    for (let index = 0; index < 4; index += 1) { await send(phone, { image: true, waiting: 3 - index }); tick(300); }
    at('2026-12-29T08:12:39Z');
    await send(phone, { body: 'Kitemu mukivu' });
    at('2026-12-29T08:13:09Z');
    await send(phone, { body: '25 million' });
    at('2026-12-29T08:15:30Z');
    await send(phone, { video: true });
    assert.equal(state.sessions.get(phone).data.pending_media_after_words.keys.length, 1);
    at('2026-12-29T08:18:09Z');
    const reply = await send(phone, { body: second });
    const data = state.sessions.get(phone).data;
    const kinds = (list) => (list || []).map((item) => String(item.mimeType || '').split('/')[0]).join(',');
    if (complete) {
      assert.match(reply.message, /^✅ \*Saved — your property in Nsangi/);
      assert.match(reply.message, /📝 Got your 4 photos for "Kitemu mukivu 25 million"\./);
      assert.equal((state.props[0].extra_fields.video_urls || []).length, 1);
      assert.equal(kinds(data.pending_property_media), 'image,image,image,image', 'the first advert keeps its four photos');
    } else {
      assert.equal(data.pending_property_caption, 'Plot near ice water Nsangi');
      assert.equal(kinds(data.pending_property_media), 'video', 'the new words hold the video');
      const queued = route.employeePendingSubmissionQueue(data);
      assert.equal(queued.length, 1);
      assert.equal(queued[0].media.length, 4);
    }
  }
});

test('the rest of an album that comes with the words stays with them', () => {
  const data = { whatsapp_agent_self_intake: true, pending_caption_sender_ms: 1000000 };
  route.noteMediaSentAfterWords(data, [{ url: 'https://media.test.invalid/a.jpg' }], 1000000 + 20000);
  assert.equal(data.pending_media_after_words, undefined, 'twenty seconds after the words is the same album');
  route.noteMediaSentAfterWords(data, [{ url: 'https://media.test.invalid/b.mp4' }], 1000000 + 120000);
  assert.deepEqual(data.pending_media_after_words.keys, ['https://media.test.invalid/b.mp4']);
  // Never the advert's only picture.
  data.pending_property_media = [{ url: 'https://media.test.invalid/b.mp4', mimeType: 'video/mp4' }];
  assert.deepEqual(route.takeMediaSentAfterWords(data, 1000000 + 150000), []);
  // And not after three minutes.
  data.pending_property_media = [{ url: 'https://media.test.invalid/a.jpg', mimeType: 'image/jpeg' }, { url: 'https://media.test.invalid/b.mp4', mimeType: 'video/mp4' }];
  assert.deepEqual(route.takeMediaSentAfterWords(data, 1000000 + 120000 + 4 * 60000), []);
});

// --------------------------------------------- a developer's notes and map pins
const PIN = 'https://www.google.com/maps/place/8J89%2BCRJ+TESTA+RISE+APARTMENTS+BUGOLOBI,+Kampala/@0.312573,32.6193963,18z/data=!4m6!3m5!1s0x177dbb004a819767:0x71007039ef31e538!8m2!3d0.312573!4d32.6193963!16s%2Fg%2F11zfjbjzc8?hl=en';
const PROJECT = { id: '00000000-0000-4000-8000-0000000009a1', name: 'Testa Rise Apartments', slug: 'testa-rise', status: 'published', area: 'Bugolobi' };

test('a link is not words: a map pin has no price and no place of its own', () => {
  const facts = route.employeePropertyFacts(PIN, {});
  assert.ok(!facts.listingType && !Number(facts.price), 'not an apartment for rent at UGX 6,193,963');
  assert.equal(route.mapLinkOnly(PIN), true);
  assert.equal(route.mapLinkOnly(`Location ${PIN}`), true);
  assert.equal(route.mapLinkOnly(`3 bedroom house for sale at 350m ${PIN}`), false);
  assert.equal(route.mapLinkOnly('https://www.tiktok.com/@testa/video/1'), false);
  assert.deepEqual(route.mapLinkCoordinates(PIN), { latitude: 0.312573, longitude: 32.6193963 });
  assert.equal(route.withoutLinks(`See ${PIN} please`), 'See please');
});

test('which words are about their project', () => {
  const about = (text, projects = [PROJECT]) => route.projectTheWordsAreAbout(text, projects, {})?.name || null;
  for (const note of [
    'They are 12 floors, not 13 floors',
    'Construction began: 1 Aug 2026 Expected completion: July 2028 Total floors: 12',
    'The prices of the Apartments have changed 2bhk at $ 136k 3bhk at $ 187k',
    '2BHK $136k 3BHK $187k comfortable 3BHk $ 240K Luxury',
    'Testa Rise Apartments now has a show flat',
    PIN
  ]) assert.equal(about(note), 'Testa Rise Apartments', note);
  for (const other of [
    '3 bedroom house for sale in Kira, Wakiso at 350m',
    '2 bedroom apartment for rent in Kololo, 3 floors up, $1,500 per month',
    'Plot in Kira with a payment plan, 45m',
    'Thank you'
  ]) assert.equal(about(other), null, other);
  // With two projects, only one that is named.
  const two = [PROJECT, { ...PROJECT, id: '00000000-0000-4000-8000-0000000009a2', name: 'Testa Court', slug: 'testa-court' }];
  assert.equal(about('They are 12 floors, not 13 floors', two), null);
  assert.equal(about('Testa Court is now at the 4th floor', two), 'Testa Court');
});

test('a developer\'s corrections and pin go to the team for the project, and nothing is saved as a property', async () => {
  const phone = '256700000836';
  agentOn(phone, { name: 'Testa Victor', projects: [{ ...PROJECT }] });
  state.sessions.set(phone, { step: 'main_menu', data: {} });
  at('2026-12-29T09:47:12Z');
  const first = await send(phone, { body: 'Construction began: 1 Aug 2026 Expected completion: July 2028 Total floors: 12' });
  assert.match(first.message, /^✅ \*Thank you — received for Testa Rise Apartments\.\*/);
  assert.match(first.message, /📝 Your note is with our team:\n_"Construction began: 1 Aug 2026 Expected completion: July 2028 Total floors: 12"_/);
  assert.match(first.message, /They will update the Testa Rise Apartments page \(makaug\.com\/off-plan\/testa-rise\) and tell you here once it is done\./);
  at('2026-12-29T09:59:59Z');
  const pin = await send(phone, { body: PIN });
  assert.match(pin.message, /^✅ \*Thank you — received for Testa Rise Apartments\.\*\n\n📍 Your location pin is with our team\.\nThey will update the Testa Rise Apartments page/);
  assert.doesNotMatch(pin.message, /apartment for rent|6,193,963/);
  at('2026-12-29T10:17:06Z');
  const prices = await send(phone, { body: 'The prices of the Apartments have changed 2bhk at $ 136k 3bhk at $ 187k' });
  assert.match(prices.message, /^✅ \*Thank you — received for Testa Rise Apartments\.\*/);
  assert.doesNotMatch(prices.message, /Got the details/);
  at('2026-12-29T10:22:21Z');
  const again = await send(phone, { body: '2BHK $136k 3BHK $187k comfortable 3BHk $ 240K Luxury' });
  assert.equal(again.message, '✅ Received for *Testa Rise Apartments* too: it is with our team.');
  assert.equal(state.props.length, 0, 'nothing saved as a property');
  assert.equal(state.projectUpdates.length, 4);
  assert.match(state.projectUpdates[1].caption, /Map pin: 0\.312573, 32\.6193963$/);
  assert.equal(state.team.length, 4, 'the team hears each time');
  assert.match(state.team[0].body, /^🏗️ \*Update for Testa Rise Apartments from Testa Victor\*/);
  // A property of their own is still a property.
  at('2026-12-29T10:40:00Z');
  const house = await send(phone, { body: '3 bedroom house for sale in Kira, Wakiso at 350m' });
  assert.match(house.message, /^📝 Got the details for your 3-bed house for sale in Kira/);
});

test('in a posting session too, and a pin from an agent with no project is passed on, never a description', async () => {
  const phone = '256700000837';
  agentOn(phone, { name: 'Testa Victor', projects: [{ ...PROJECT }] });
  posting(phone);
  at('2026-12-29T10:02:58Z');
  const note = await send(phone, { body: 'They are 12 floors, not 13 floors' });
  assert.match(note.message, /^✅ \*Thank you — received for Testa Rise Apartments\.\*/);
  assert.equal(state.sessions.get(phone).data.pending_property_caption || '', '');

  const other = '256700000838';
  agentOn(other, { name: 'Testa Agent' });
  posting(other);
  at('2026-12-29T11:00:00Z');
  await send(other, { image: true });
  tick(30000);
  const pin = await send(other, { body: PIN });
  assert.match(pin.message, /^📍 Thank you for the location pin\. I have passed it to our team\.\n\nWhich property is it for\?/);
  const data = state.sessions.get(other).data;
  assert.equal(data.pending_property_caption || '', '', 'the pin is not the photo\'s words');
  assert.equal((data.pending_property_media || []).length, 1);
  assert.equal(state.props.length, 0);
  assert.deepEqual(route.agentTalkNotes.get(other)?.lines, [PIN], 'the team gets the pin');
});

// ------------------------------------------------------- somebody new, with photos
test('a hello is a hello with who it is said to', () => {
  for (const hello of ['Good morning Sir', 'Hello sir', 'Morning boss', 'Good evening madam', 'Hello makaug', 'Hi there']) {
    assert.equal(route.isGreetingText(hello), true, hello);
    assert.equal(route.greetingOnly(hello), true, hello);
  }
  for (const more of ['Good morning Sir, I have land', 'Sir', 'Kira sir']) assert.equal(route.greetingOnly(more), false, more);
});

test('somebody new: a hello, photos with no words, and "These are … Apartments details"', async () => {
  const phone = '256700000839';
  at('2026-12-29T07:39:24Z');
  const hello = await sendAny(phone, { body: 'Good morning Sir' });
  assert.doesNotMatch(hello.message || '', /I can help with that\. Tell me what you need/);
  assert.ok(!state.sessions.get(phone).data.last_unknown_fallback_at, 'a hello is not something we did not understand');
  at('2026-12-29T07:41:08Z');
  const photo = await sendAny(phone, { image: true });
  assert.equal(photo.message, route.newcomerPhotosQuestion('en'));
  assert.match(photo.message, /^📸 Thank you for the photos! Is this a property you would like to list on makaug\?/);
  assert.doesNotMatch(photo.message, /did not understand/);
  tick(1000);
  const next = await sendAny(phone, { image: true });
  assert.equal(next.message || '', '', 'the rest of the album is taken quietly');
  // Videos are thanked as videos: four of plots, no words, 16:29 that afternoon.
  const filmer = '256700000696';
  at('2026-12-29T13:29:12Z');
  const first = await sendAny(filmer, { video: true, waiting: 3 });
  assert.match(first.message, /^🎬 Thank you for the videos! Is this a property you would like to list on makaug\?/);
  assert.doesNotMatch(first.message, /photos/);
  tick(1000);
  assert.equal((await sendAny(filmer, { video: true })).message || '', '', 'the other videos are taken quietly');
  assert.match(route.newcomerPhotosQuestion('en', 'video'), /^🎬 Thank you for the video! /);
  assert.match(route.newcomerPhotosQuestion('sw', 'videos'), /^🎬 Asante kwa video! /);
  at('2026-12-29T07:43:13Z');
  const project = await sendAny(phone, { body: 'These are Testa Rise Apartments details' });
  assert.equal(project.message, route.developerProjectWelcome());
  assert.match(project.message, /^🏗️ Thank you! This looks like a \*development\*/);
  assert.match(project.message, /the \*floor plan of each home type\*/);
  assert.match(project.message, /I have told our team, and a person will message you here to set up your page\./);
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(state.alerts.length, 1, 'the team hears at once');
  assert.match(state.alerts[0].summary, /^These are Testa Rise Apartments details \(with 2 photos in the chat\)$/);
  assert.match(state.alerts[0].reason, /^A developer sent their project/);
});

test('what counts as a project from somebody new', () => {
  const sends = (text, photosInBurst = true) => route.newcomerSendsAProject(text, { photosInBurst });
  assert.equal(sends('These are Testa Rise Apartments details'), true);
  assert.equal(sends('Find attached Pearl Residences brochure', false), true);
  assert.equal(sends('We are developers of a new project in Kira', false), true);
  assert.equal(route.projectNameBeforeItsKind('These are Testa Rise Apartments details'), 'Testa Rise');
  for (const not of ['These are the apartment details', 'Here are Kira apartments photos', 'I am looking for apartments details in Kira', 'Do you have off plan apartments?']) {
    assert.equal(sends(not), false, not);
  }
});

// ------------------------------------------------------- money is never a size
test('"making 150m" is what it earns, never 150 square metres', async () => {
  const source = 'Commercial building for sale in ntinda making 150m selling $5m';
  assert.equal(rewrite.finishAiDraft('Commercial building for sale in Ntinda, measuring 150 square meters.', source), '');
  assert.equal(rewrite.finishAiDraft('Commercial building for sale in Ntinda. It makes UGX 150M.', source), 'Commercial building for sale in Ntinda. It makes UGX 150M.');
  assert.equal(rewrite.draftKeepsSizes('3 bedrooms, 126 square metres.', '3 bedrooms - 126SQM - $140,000'), true);
  assert.equal(rewrite.draftKeepsSizes('A house 100 metres from the main road.', 'House, 100m from main road'), true);
  assert.equal(rewrite.draftKeepsSizes('A plot measuring 50 metres by 100 metres.', 'Plot 50x100 at 35m'), false);
  assert.match(rewrite.SYSTEM_PROMPT, /Money is never a size\./);
  const client = { chat: { completions: { create: async () => ({ choices: [{ message: { content: 'Commercial building for sale in Ntinda, measuring 150 square meters.' } }] }) } } };
  const written = await rewrite.professionalCaption(source, { listingType: 'commercial', area: 'Ntinda' }, { client });
  assert.equal(written.method, 'cleanup');
  assert.doesNotMatch(written.text, /square/i);
});

test('the rewrite never says a price is negotiable when the agent did not', () => {
  const source = '36 acres in Kiira for sale at 750 per acre\n750m per acre';
  assert.equal(
    rewrite.finishAiDraft('36 acres of land for sale in Kira, Wakiso District, at 750 million UGX per acre. The price is negotiable.', source),
    '36 acres of land for sale in Kira, Wakiso District, at 750 million UGX per acre.'
  );
  assert.equal(rewrite.finishAiDraft('36 acres of land in Kira with a negotiable price.', source), '', 'worked into another sentence: not used');
  assert.equal(rewrite.finishAiDraft('A plot in Kira with a ready title. The price is negotiable.', 'Plot in Kira ready title 45m nego'), 'A plot in Kira with a ready title. The price is negotiable.');
  assert.equal(rewrite.dropInventedNegotiable('Land in Kira. Negotiable.', 'Land in Kira'), 'Land in Kira.');
});

// ------------------------------------------- one of ours answering a person's question
test('a colleague\'s answer to somebody on our team is passed on, not "send it again in Agent 007"', async () => {
  const phone = '256700000189';
  const saved = db.query;
  let typedAt = null;
  db.query = async (sql, params = []) => {
    const q = String(sql).replace(/\s+/g, ' ').trim();
    if (/FROM outbound_message_queue/.test(q) && /reply_kind/.test(q)) {
      assert.equal(params[2], 3, 'three hours, not the three days an agent gets');
      return { rows: typedAt ? [{ at: typedAt, text: 'One was missed, sorry: 36 acres in Kiira at 750 per acre. Is it UGX 750M per acre?' }] : [] };
    }
    return saved(sql, params);
  };
  const staff = { step: 'main_menu', data: { employee_intake_last_completed_at: '2026-12-29T04:41:47Z', employee_intake_last_subject_name: 'Testa Honest' } };
  try {
    at('2026-12-29T12:53:20Z');
    typedAt = new RealDate('2026-12-29T12:31:08Z');
    state.sessions.set(phone, JSON.parse(JSON.stringify(staff)));
    route.staffLooseMediaToldAt.clear();
    const answered = await send(phone, { body: '36 acres in kiira for sale each at 750m.' });
    assert.equal(answered.message, route.STAFF_ANSWER_PASSED_ON);
    assert.doesNotMatch(answered.message, /Agent 007|not\* been saved/);
    assert.deepEqual(route.agentTalkNotes.get(phone)?.lines, ['36 acres in kiira for sale each at 750m.'], 'the team gets the answer');
    // Nobody asked: the usual note.
    typedAt = null;
    route.staffLooseMediaToldAt.clear();
    state.sessions.set(phone, JSON.parse(JSON.stringify(staff)));
    const loose = await send(phone, { body: '36 acres in kiira for sale each at 750m.' });
    assert.match(loose.message, /^📎 This has \*not\* been saved: no \*Agent 007\* batch is open/);
    // A photo still needs a batch, asked or not.
    typedAt = new RealDate('2026-12-29T12:31:08Z');
    route.staffLooseMediaToldAt.clear();
    state.sessions.set(phone, JSON.parse(JSON.stringify(staff)));
    const photo = await sendAny(phone, { body: '36 acres in kiira for sale each at 750m.', image: true });
    assert.match(photo.message, /^📎 This has \*not\* been saved/);
  } finally {
    db.query = saved;
  }
});

// ------------------------------------------ a chat's photos or videos onto a listing
test('staff can put a chat\'s videos on one of that agent\'s listings', async () => {
  const phone = '256700000357';
  const listing = { id: '00000000-0000-4000-8000-0000000000c1', title: 'Land for sale in Nangabo', status: 'approved', source: 'whatsapp_employee_intake', agent_id: '00000000-0000-4000-8000-000000000357', lister_digits: phone, agent_whatsapp: phone, agent_phone: phone };
  const messages = [
    { id: 'aaaaaaaa-0000-4000-8000-000000000001', wa_message_id: 'wa-1', created_at: '2026-12-29T07:19:41Z', message_type: 'media', payload: { mediaUrl: 'https://relay.test.invalid/m/1.mp4', mediaType: 'video/mp4' } },
    { id: 'aaaaaaaa-0000-4000-8000-000000000002', wa_message_id: 'wa-2', created_at: '2026-12-29T07:19:45Z', message_type: 'media', payload: { mediaUrl: 'https://relay.test.invalid/m/2.mp4', mediaType: 'video/mp4' } },
    { id: 'aaaaaaaa-0000-4000-8000-000000000003', wa_message_id: 'wa-3', created_at: '2026-12-29T07:47:50Z', message_type: 'text', payload: { body: 'My name is is Marvin' } }
  ];
  const saved = db.query;
  let current = listing;
  db.query = async (sql, params = []) => {
    const q = String(sql).replace(/\s+/g, ' ').trim();
    if (/FROM properties p LEFT JOIN agents a ON a\.id = p\.agent_id WHERE p\.id = \$1::uuid/.test(q)) return { rows: current && params[0] === current.id ? [current] : [] };
    if (/FROM whatsapp_messages WHERE direction = 'inbound'/.test(q)) {
      return { rows: messages.filter((row) => params[1].includes(row.id) || params[1].includes(row.wa_message_id)) };
    }
    return { rows: [], rowCount: 0 };
  };
  const calls = [];
  const deps = {
    store: async (candidates) => { calls.push(['store', candidates.map((item) => item.remoteUrl)]); return candidates.map((item, index) => ({ url: `https://media.test.invalid/v${index}.mp4`, kind: 'video', sha256: `${index}`.repeat(64) })); },
    addToLive: async (args) => { calls.push(['live', args.propertyId, args.storedMedia.length, args.ownerAgentId]); return { attached: 2, images: 0, videos: 2 }; },
    addToReview: async (args) => { calls.push(['review', args.propertyId]); return { attached: 2, duplicate: false }; }
  };
  try {
    const ids = ['wa-1', 'aaaaaaaa-0000-4000-8000-000000000002', 'wa-3'];
    const dry = await route.addChatMediaToListing({ phone, propertyId: listing.id, messageIds: ids, ...deps });
    assert.equal(dry.ok, true);
    assert.equal(dry.data.dry_run, true);
    assert.deepEqual(dry.data.found.map((item) => item.kind), ['video', 'video'], 'the text message has nothing to add');
    assert.equal(calls.length, 0, 'a dry run copies nothing');
    const done = await route.addChatMediaToListing({ phone, propertyId: listing.id, messageIds: ids, dryRun: false, ...deps });
    assert.deepEqual(done.data.added, { total: 2, photos: 0, videos: 2 });
    assert.deepEqual(calls, [['store', ['https://relay.test.invalid/m/1.mp4', 'https://relay.test.invalid/m/2.mp4']], ['live', listing.id, 2, listing.agent_id]]);
    // In review, from WhatsApp: the review path.
    calls.length = 0;
    current = { ...listing, status: 'pending' };
    await route.addChatMediaToListing({ phone, propertyId: listing.id, messageIds: ids, dryRun: false, ...deps });
    assert.equal(calls[1][0], 'review');
    // Somebody else's listing, a listing turned down, or no such message: refused.
    current = { ...listing, lister_digits: '256700000999', agent_whatsapp: '256700000999', agent_phone: '256700000999' };
    assert.equal((await route.addChatMediaToListing({ phone, propertyId: listing.id, messageIds: ids, dryRun: false, ...deps })).status, 409);
    assert.equal((await route.addChatMediaToListing({ phone, propertyId: listing.id, messageIds: ids, anyAgent: true, ...deps })).ok, true);
    current = { ...listing, status: 'rejected' };
    assert.equal((await route.addChatMediaToListing({ phone, propertyId: listing.id, messageIds: ids, ...deps })).status, 409);
    current = listing;
    assert.equal((await route.addChatMediaToListing({ phone, propertyId: listing.id, messageIds: ['wa-3'], ...deps })).status, 404);
    assert.equal((await route.addChatMediaToListing({ phone, propertyId: 'nope', messageIds: ids, ...deps })).status, 400);
  } finally {
    db.query = saved;
  }
  const admin = read('routes/admin.js');
  assert.match(admin, /router\.post\('\/whatsapp\/conversations\/:phone\/add-media-to-listing'/);
  assert.match(admin, /const dryRun = parseBooleanLike\(req\.body\?\.dry_run, true\);\n    const mute = parseBooleanLike\(req\.body\?\.mute, false\);/);
  assert.match(admin, /muteListingVideos\(propertyId, \{ actorId: adminActorId\(req\) \}\)/);
  assert.equal(isStaffSharedKingTool('/whatsapp/conversations/256700000357/add-media-to-listing', 'POST'), false, 'King only');
});

// ------------------------------------------------- an agent whose work is a project
test('an agent\'s page leads with their off-plan project when they have no listings', () => {
  const app = read('assets/makaug-app.js');
  assert.match(app, /const projectsOnly = !list\.length && offPlanShown\.length > 0;/);
  assert.match(app, /\$\{projectsOnly \? brokerOffPlanProjectsHtml\(offPlanProjects\) : ""\}\n\s+<section class="agent-profile-section" aria-labelledby="agent-profile-listings-heading"\$\{projectsOnly \? " hidden" : ""\}>/);
  assert.match(app, /\$\{projectsOnly \? "" : brokerOffPlanProjectsHtml\(offPlanProjects\)\}/);
  assert.match(app, /\$\{offPlanShown\.length === 1 \? "Off-plan project" : "Off-plan projects"\}/);
  assert.match(app, /initAgentProfileMap\(list, offPlanShown\)/);
  assert.match(app, /points\.push\(\{ project, lat, lng, exact: true \}\);/);
  const built = read('assets/build/makaug-app.min.js');
  assert.ok(built.includes('Off-plan project') && built.includes('Homes from'), 'the bundle visitors load is rebuilt');
});
