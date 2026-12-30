'use strict';

/**
 * 30 Dec 2026: one property, two agents.
 *
 * 10:07 in Kampala an agent sent eleven and a half acres: a video with the
 * words, then three photos. It was live by 10:46. At 14:20 another agent sent
 * the same advert, word for word, with the same four files. His listing kept
 * the video and lost the three photos ("already on another listing"), he was
 * told "1 video saved — send more", King's check said "No likely makaug
 * duplicate found", and at 14:31 the same land was live twice.
 *
 * - A file another agent's listing has goes on this agent's listing too.
 * - The team's note names the other listing, and King's check on copies fails
 *   until somebody has looked.
 * - One agent's own photos still stay on the listing that has them.
 * - And a new area typed in King's Agents › Manage › Edit is the place, not the
 *   neighbourhood kept from the review.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';
process.env.AI_CEO_OWNER_PHONES = '+447700900001';
process.env.WHATSAPP_EMPLOYEE_INTAKE_NUMBERS = '256700000189';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const sharp = require('sharp');

// ------------------------------------------------------------ a stand-in database
const state = { sessions: new Map(), agent: null, props: [], notes: [] };
const db = require('../config/database');
const prop = (id) => state.props.find((row) => row.id === String(id));
const shas = (row) => (Array.isArray(row.extra_fields.media_sha256) ? row.extra_fields.media_sha256 : []);
db.query = async (sql, params = []) => {
  const q = String(sql).replace(/\s+/g, ' ').trim();
  if (/FROM agents WHERE status = 'approved'/.test(q)) return { rows: state.agent ? [state.agent] : [] };
  if (/^UPDATE whatsapp_sessions SET session_data = session_data \|\| \$1::jsonb/.test(q)) {
    const current = state.sessions.get(params[1]) || { step: 'main_menu', data: {} };
    state.sessions.set(params[1], { step: current.step, data: { ...current.data, ...JSON.parse(params[0]) } });
    return { rows: [], rowCount: 1 };
  }
  if (/^UPDATE whatsapp_sessions SET current_step = \$2/.test(q)) {
    state.sessions.set(params[0], { step: params[1], data: JSON.parse(params[2]) });
    return { rows: [], rowCount: 1 };
  }
  if (/^INSERT INTO properties/i.test(q)) {
    const id = `00000000-0000-4000-8000-${String(state.props.length + 1).padStart(12, '0')}`;
    state.props.push({ id, listing_type: params[0], title: params[1], district: params[3], area: params[4], price: params[5], lister_name: params[13], lister_phone: params[14], agent_id: params[17], extra_fields: JSON.parse(params[20] || '{}'), status: 'pending', images: [] });
    return { rows: [{ id, inquiry_reference: `MK-TEST-${state.props.length}` }], rowCount: 1 };
  }
  // Files other listings have, one row a file.
  if (/jsonb_array_elements_text\(extra_fields -> 'media_sha256'\) AS sha256/.test(q) && /AND id <> \$1/.test(q)) {
    return {
      rows: state.props.filter((row) => row.id !== params[0] && shas(row).some((sha) => params[1].includes(sha)))
        .flatMap((row) => shas(row).map((sha) => ({ id: row.id, title: row.title, inquiry_reference: 'MK-TEST', status: row.status, agent_id: row.agent_id, lister_name: row.lister_name, sha256: sha })))
    };
  }
  // Other agents' listings with any of this one's files.
  if (/JOIN properties o ON o\.id <> p\.id/.test(q)) {
    const mine = prop(params[0]);
    if (!mine) return { rows: [] };
    return {
      rows: state.props.filter((row) => row.id !== mine.id && row.agent_id && row.agent_id !== mine.agent_id && shas(row).some((sha) => shas(mine).includes(sha)))
        .map((row) => ({ id: row.id, title: row.title, inquiry_reference: 'MK-TEST', status: row.status, lister_name: row.lister_name }))
    };
  }
  if (/^SELECT agent_id::text AS agent_id FROM properties WHERE id = \$1/.test(q)) return { rows: prop(params[0]) ? [{ agent_id: prop(params[0]).agent_id }] : [] };
  if (/^SELECT p\.id, p\.title, p\.inquiry_reference, p\.extra_fields, p\.agent_id::text AS agent_id/.test(q) && /p\.status = 'approved'/.test(q)) {
    const row = prop(params[0]);
    return { rows: row && row.status === 'approved' ? [{ ...row, phone_digits: String(row.lister_phone || '').replace(/\D/g, ''), image_count: row.images.length }] : [] };
  }
  if (/^SELECT id FROM properties WHERE id = \$1 AND status = 'approved' FOR UPDATE/.test(q)) return { rows: prop(params[0]) ? [{ id: params[0] }] : [] };
  if (/^SELECT id, extra_fields FROM properties WHERE id = \$1(::uuid)? AND status = 'pending'/.test(q)) {
    const row = prop(params[0]);
    return { rows: row && row.status === 'pending' ? [{ id: row.id, extra_fields: row.extra_fields }] : [] };
  }
  if (/^SELECT id, area, price, status FROM properties WHERE id = \$1::uuid/.test(q)) {
    const row = prop(params[0]);
    return { rows: row ? [{ id: row.id, area: row.area, price: row.price, status: row.status }] : [] };
  }
  if (/^SELECT COUNT\(\*\)::int AS count, \(ARRAY_AGG\(url/.test(q) && /FROM property_images/.test(q)) {
    const row = prop(params[0]);
    return { rows: [{ count: row ? row.images.length : 0, primary_image_url: row?.images[0] || null }] };
  }
  if (/^INSERT INTO property_images/i.test(q)) {
    prop(params[0])?.images.push(params[1]);
    return { rows: [], rowCount: 1 };
  }
  if (/^UPDATE properties SET extra_fields = COALESCE\(extra_fields, '\{\}'::jsonb\) \|\| \$2::jsonb/.test(q)) {
    const row = prop(params[0]);
    if (row) row.extra_fields = { ...row.extra_fields, ...JSON.parse(params[1]) };
    return { rows: [], rowCount: row ? 1 : 0 };
  }
  return { rows: [], rowCount: 0 };
};
db.getClient = async () => ({ query: db.query, release() {} });

const ai = require('../services/aiService');
ai.classifyAgentUploadImage = async () => ({ subject: 'property', confidence: 0.9 });
ai.classifyWhatsappListingPhoto = async () => ({ accepted: true, verdict: 'property_photo', scene_type: 'exterior', matches_expected_slot: true, confidence: 0.9, reason: 'land' });
require('../services/cloudMediaStorageService').storeDataUrl = async (_dataUrl, options = {}) => `https://media.test.invalid/${options.keyPrefix || 'k'}/${options.filename || 'x.bin'}`;
const handoff = require('../services/leadHandoffService');
handoff.deliverWhatsapp = async () => ({ status: 'queued' });
handoff.deliverWhatsappWithImage = async () => ({ status: 'queued' });
const desk = require('../services/leadDeskService');
desk.sendToTeam = async () => ({ ok: true });
desk.holdOrBatchAgentAlert = async (_db, args) => { state.notes.push(args); return { sent: true }; };

const route = require('../routes/whatsapp').__test;
const { classifyDuplicates, duplicateCandidateParams, duplicateReason, sameMediaListingIds, DUPLICATE_CANDIDATES_SQL } = require('../utils/duplicateEvidence');

const jpeg = async (shade) => `data:image/jpeg;base64,${(await sharp({ create: { width: 640, height: 480, channels: 3, background: { r: shade, g: 110, b: 90 } } }).jpeg().toBuffer()).toString('base64')}`;
const mp4 = (name) => {
  const head = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0, 0, 0, 0, 0x6d, 0x70, 0x34, 0x32, 0x69, 0x73, 0x6f, 0x6d]);
  return `data:video/mp4;base64,${Buffer.concat([head, Buffer.from(`moov-${name}`.padEnd(400, 'x'))]).toString('base64')}`;
};
let sent = 0;
async function send(phone, { body = '', image = 0, video = '' } = {}) {
  const current = state.sessions.get(phone);
  const reply = await route.handleEmployeeWhatsappIntake({
    phone,
    body,
    mediaUrl: '',
    runtime: {
      provider: 'web_bridge',
      mediaType: image ? 'image/jpeg' : video ? 'video/mp4' : '',
      mediaCount: image || video ? 1 : 0,
      photoCandidates: image ? [{ data_url: await jpeg(image), mime_type: 'image/jpeg', width: 640, height: 480 }] : [],
      mediaCandidates: video ? [{ data_url: mp4(video), mime_type: 'video/mp4' }] : [],
      senderMs: Date.now()
    },
    inboundMessageId: `wamid-${sent += 1}`,
    session: { current_step: current.step, session_data: { ...current.data } }
  });
  if (reply?.nextStep) state.sessions.get(phone).step = reply.nextStep;
  return reply;
}
function posting(phone, name) {
  state.agent = { id: `00000000-0000-4000-9000-000000${phone.slice(-6)}`, makaug_agent_number: `MKA-AG-${phone.slice(-7)}`, full_name: name, greeting_name: '', company_name: name, phone: `+${phone}`, whatsapp: `+${phone}`, email: null, status: 'approved' };
  state.sessions.set(phone, { step: 'employee_property_media', data: { ...route.agentSelfIntakeSessionData(state.agent), property_ids: [] } });
}
const WORDS = '11.5 acres, Kakiri Kikandwa\nLand title, Kyaapa\nPrivate Mailo\n2km from main road\nStarting with feeder road\nStarting selling from 4 acres\n60m per acre';
async function advert(phone, name, photos = [40, 80, 120]) {
  posting(phone, name);
  const replies = [await send(phone, { body: WORDS, video: 'the-land' })];
  for (const shade of photos) replies.push(await send(phone, { image: shade }));
  await new Promise((resolve) => setTimeout(resolve, 30));
  return replies;
}

test.beforeEach(() => {
  state.sessions.clear();
  state.agent = null;
  state.props.length = 0;
  state.notes.length = 0;
});

test('the same land from a second agent keeps its photos, and the team is told who else has it', async () => {
  await advert('256700000763', 'Testa');
  assert.equal(state.props.length, 1);
  const first = state.props[0];
  assert.equal(first.images.length, 3);
  assert.equal(state.notes.length, 1);
  assert.doesNotMatch(state.notes[0].body, /another agent/);
  first.status = 'approved';

  await advert('256700000627', 'Testb Properties');
  assert.equal(state.props.length, 2);
  const second = state.props[1];
  assert.equal(second.images.length, 3, 'his three photos are on his listing too');
  assert.equal(second.extra_fields.video_urls.length, 1);
  assert.deepEqual(second.extra_fields.same_media_listing_ids, [first.id]);
  assert.match(second.extra_fields.media_reuse_note, /^The same photos or video are on another agent's listing: Land for sale in Kikandwa, by Testa \(live\): https:\/\/.+\/property\/00000000-0000-4000-8000-000000000001\. Check who holds the property before approving\.$/);
  assert.equal(state.notes.length, 2);
  assert.match(state.notes[1].body, /⚠️ \*Same photos or video as another agent's listing:\* Land for sale in Kikandwa, by Testa \(live\): https:\/\/\S+\/property\/00000000-0000-4000-8000-000000000001\nPlease check who holds it before approving\./);
  assert.equal(first.images.length, 3, 'the first listing is left as it was');
});

test('photos one agent sent for one property still stay there', async () => {
  await advert('256700000763', 'Testa');
  const first = state.props[0];
  const claimed = await route.employeeMediaClaimedElsewhere({ propertyId: '00000000-0000-4000-8000-000000000009', storedMedia: shas(first).map((sha256) => ({ sha256 })), agentId: first.agent_id });
  assert.equal(claimed.size, 4);
  assert.equal(claimed.shared.size, 0);
  assert.equal(claimed.by.get(shas(first)[0]).id, first.id);
  // The same files, for another agent: not held back, and named.
  const other = await route.employeeMediaClaimedElsewhere({ propertyId: '00000000-0000-4000-8000-000000000009', storedMedia: shas(first).map((sha256) => ({ sha256 })), agentId: '00000000-0000-4000-9000-000000000001' });
  assert.equal(other.size, 0);
  assert.equal(other.shared.size, 4);
  assert.deepEqual(route.sharedMediaListings(other, shas(first).map((sha256) => ({ sha256 }))).map((item) => [item.id, item.agent_name, item.status]), [[first.id, 'Testa', 'pending']]);
  // No agent on either side (an owner's listing): held back, as before.
  first.agent_id = null;
  const owners = await route.employeeMediaClaimedElsewhere({ propertyId: '00000000-0000-4000-8000-000000000009', storedMedia: [{ sha256: shas(first)[0] }], agentId: '00000000-0000-4000-9000-000000000001' });
  assert.equal(owners.size, 1);
});

test('photos put on a live listing from King go on, when only another agent has them', async () => {
  await advert('256700000763', 'Testa');
  await advert('256700000627', 'Testb Properties', []);
  const [first, second] = state.props;
  second.status = 'approved';
  const photo = (sha256, n) => ({ url: `https://media.test.invalid/new-${n}.jpg`, kind: 'image', sha256 });
  const photos = shas(first).slice(1).map(photo);
  const added = await route.addEmployeeMediaToLiveListing({ propertyId: second.id, storedMedia: photos, inboundMessageId: 'staff-add-media:x', ownerAgentId: second.agent_id, ownerPhone: second.lister_phone });
  assert.equal(added.images, 3);
  assert.equal(second.images.length, 3);
  // His own other listing's photo stays where it is.
  const own = crypto.createHash('sha256').update('his other plot').digest('hex');
  state.props.push({ id: '00000000-0000-4000-8000-000000000077', title: 'Land for sale in Kakiri', status: 'approved', agent_id: second.agent_id, lister_name: 'Testb Properties', extra_fields: { media_sha256: [own] }, images: [] });
  const kept = await route.addEmployeeMediaToLiveListing({ propertyId: second.id, storedMedia: [photo(own, 9)], inboundMessageId: 'staff-add-media:y', ownerAgentId: second.agent_id, ownerPhone: second.lister_phone });
  assert.equal(kept.attached, 0);
});

test('King\'s check on copies fails on it, by id, and only on real ids', () => {
  const other = '00000000-0000-4000-8000-000000000001';
  const listing = { id: '00000000-0000-4000-8000-000000000002', title: 'Land for sale in Kikandwa', lister_phone: '256700000627', extra_fields: { same_media_listing_ids: [other, 'not an id', null] } };
  const candidate = { id: other, status: 'approved', title: 'Land for sale in Kikandwa', lister_phone: '256700000763' };
  assert.deepEqual(sameMediaListingIds(listing), [other]);
  assert.deepEqual(duplicateReason(listing, candidate), { code: 'same_media', label: 'the same photos or video, from another agent' });
  assert.equal(duplicateReason(listing, { ...candidate, status: 'rejected' }), null, 'a listing turned down is no copy');
  assert.equal(duplicateReason({ ...listing, extra_fields: {} }, candidate), null);
  assert.deepEqual(classifyDuplicates(listing, [candidate]).map((row) => row.duplicate_reason), ['the same photos or video, from another agent']);
  const params = duplicateCandidateParams(listing);
  assert.equal(params.length, 8);
  assert.deepEqual(params[7], [other]);
  assert.deepEqual(duplicateCandidateParams({ id: 'x' })[7], []);
  assert.match(DUPLICATE_CANDIDATES_SQL, /p\.id = ANY\(\$8::uuid\[\]\)/);
});

// ------------------------------------------------------------- a new area is the place

test('a new area typed in King is the place, whatever neighbourhood was kept from the review', async () => {
  const { normalizeStaffListingPatch } = require('../routes/staff')._test;
  const existing = { id: 'x', status: 'approved', area: 'Buwanga', district: 'Buvuma', listing_type: 'land', extra_fields: { region: 'Central', city: 'Buvuma', neighborhood: 'Buwanga' } };
  const saved = normalizeStaffListingPatch(existing, { district: 'Buvuma', city: 'Buvuma', area: 'Buvuma Islands', neighborhood: 'Buvuma Islands' });
  assert.deepEqual(saved.errors, []);
  assert.equal(saved.patch.area, 'Buvuma Islands');

  const patches = [];
  const manager = require('../routes/adminAgentManager');
  const staff = require('../routes/staff');
  const real = staff.updateStaffEditableListing;
  staff.updateStaffEditableListing = async (_req, _id, patch) => { patches.push(patch); return { changed_fields: Object.keys(patch) }; };
  const id = '000f79c1-ca94-44e8-a25c-994d93c7b0a2';
  const router = express.Router();
  manager.registerAgentManagerRoutes(router, {
    db: { query: async (sql) => (/FROM properties WHERE id = \$1/.test(sql) ? { rows: [{ id, agent_id: 'a', status: 'approved', listing_type: 'land', property_type: null, moderation_stage: 'approved', area: 'Buwanga' }] } : { rows: [] }) },
    writeAudit: async () => {}, adminActorId: () => null, cleanText: (v) => String(v || '').trim(), isValidEmail: () => true, normalizePhone: (v) => v, actorLabel: () => 'King', onListingsChanged: () => {}
  });
  const server = express().use(express.json()).use(router).listen(0);
  try {
    const save = (body) => fetch(`http://127.0.0.1:${server.address().port}/agent-manager/listings/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await save({ area: 'Buvuma Islands', district: 'Buvuma' })).status, 200);
    assert.equal(patches[0].neighborhood, 'Buvuma Islands');
    // The same area saved again leaves the neighbourhood alone.
    assert.equal((await save({ area: 'buwanga', price: 5 })).status, 200);
    assert.equal('neighborhood' in patches[1], false);
  } finally {
    server.close();
    staff.updateStaffEditableListing = real;
  }
});
