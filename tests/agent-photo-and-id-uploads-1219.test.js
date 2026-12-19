'use strict';

/**
 * 19 Dec 2026 (Arthur): next week the team asks every agent for a photo of
 * themselves and their ID. "agents might send you random pictures, but you
 * need to be able to identify if that's a picture of a house or that's an ID
 * picture or that's a picture of a person ... just confirming ... if it's
 * properties, then it's business as usual." The photo goes on their page and
 * the team is sent it; the ID is kept privately, and "the IDs are only viewed
 * to people on the King dashboard, myself and Sharon ... The staff people do
 * not have access to people's IDs at all."
 *
 * Every name, number and picture here is made up.
 */
process.env.NODE_ENV = 'test';
process.env.AI_CEO_OWNER_PHONES = '+447700900001';

const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');

const PHONE = '256700000219';
const AGENT = {
  id: 'cccccccc-0000-4000-8000-000000000219',
  makaug_agent_number: 'MKA-AG-0000219',
  full_name: 'Fixture Realty',
  greeting_name: 'Fixture',
  company_name: '',
  phone: '+256700000219',
  whatsapp: '+256700000219',
  email: '',
  status: 'approved',
  fee_exempt: false,
  profile_photo_url: null
};
const TEAM = '+256700000901';
const SHARON = '+447700900002';

const sessions = new Map();
const idFiles = [];
let agentPhoto = null;

const dbPath = require.resolve('../config/database');
const realDb = require(dbPath);
realDb.query = async (sql, params = []) => {
  const q = String(sql).replace(/\s+/g, ' ').trim();
  if (/FROM agents WHERE status = 'approved'/.test(q)) return { rows: [AGENT] };
  if (/FROM agents WHERE status = 'pending'/.test(q)) return { rows: [] };
  if (/^UPDATE whatsapp_sessions SET session_data = session_data \|\| \$1::jsonb/.test(q)) {
    sessions.set(params[1], { ...(sessions.get(params[1]) || {}), ...JSON.parse(params[0]) });
    return { rows: [], rowCount: 1 };
  }
  if (/^UPDATE whatsapp_sessions SET current_step = \$2/.test(q)) {
    sessions.set(params[0], JSON.parse(params[2]));
    return { rows: [], rowCount: 1 };
  }
  if (/^INSERT INTO agent_identity_files/.test(q)) {
    const row = {
      id: `dddddddd-0000-4000-8000-00000000000${idFiles.length + 1}`,
      agent_id: params[0],
      kind: params[1],
      bytes: params[7],
      uploaded_by_label: params[9],
      archived_at: new Date(),
      archived_reason: params[11]
    };
    idFiles.push(row);
    return { rows: [{ id: row.id, kind: row.kind }] };
  }
  if (/^SELECT id, kind FROM agent_identity_files WHERE id::text = \$1/.test(q)) {
    const f = idFiles.find((x) => x.id === params[0] && x.agent_id === params[1] && x.archived_reason === params[2]);
    return { rows: f ? [{ id: f.id, kind: f.kind }] : [] };
  }
  if (/^UPDATE agent_identity_files SET archived_at = NOW\(\), archived_by = 'makaug WhatsApp', archived_reason = 'Replaced/.test(q)) {
    for (const f of idFiles) {
      if (f.agent_id === params[0] && f.kind === params[1] && !f.archived_at && f.id !== params[2]) {
        f.archived_at = new Date();
        f.archived_reason = 'Replaced by a newer upload';
      }
    }
    return { rows: [] };
  }
  if (/^UPDATE agent_identity_files SET archived_at = NULL/.test(q)) {
    const f = idFiles.find((x) => x.id === params[0]);
    if (f) { f.archived_at = null; f.archived_reason = null; }
    return { rows: [], rowCount: f ? 1 : 0 };
  }
  if (/^DELETE FROM agent_identity_files/.test(q)) {
    let n = 0;
    for (let i = idFiles.length - 1; i >= 0; i -= 1) {
      if (params[1].includes(idFiles[i].id) && idFiles[i].archived_reason === params[2]) { idFiles.splice(i, 1); n += 1; }
    }
    return { rows: [], rowCount: n };
  }
  if (/^UPDATE agents SET profile_photo_url = \$2, profile_photo_kind = \$3/.test(q)) {
    agentPhoto = { url: params[1], kind: params[2] };
    return { rows: [{ id: params[0] }] };
  }
  return { rows: [], rowCount: 0 };
};

// What the picture is: the next verdict in line.
const verdicts = [];
let classified = 0;
const ai = require('../services/aiService');
ai.classifyAgentUploadImage = async () => { classified += 1; return verdicts.shift() || { subject: 'property', confidence: 0.9 }; };
ai.classifyWhatsappListingPhoto = async () => ({ accepted: false, verdict: 'not_a_property_photo', scene_type: 'person', matches_expected_slot: false, confidence: 0.9, reason: 'a person' });
require('../services/cloudMediaStorageService').storeDataUrl = async (_dataUrl, options = {}) => `https://media.test.invalid/${options.keyPrefix}/${options.filename || 'x.jpg'}`;
require('../services/paymentReceiptService').quietHoursSendAt = () => null;
const sent = [];
const handoff = require('../services/leadHandoffService');
handoff.deliverWhatsapp = async (args) => { sent.push({ ...args, image: false }); return { status: 'queued' }; };
handoff.deliverWhatsappWithImage = async (args) => { sent.push({ ...args, image: true }); return { status: 'queued' }; };
require('../services/leadDeskService').teamRecipientsNow = async () => [TEAM];
const copies = require('../services/teamNoticeCopiesService');
copies.loadNoticeCopies = async () => copies.rememberNoticeCopies([{ name: 'Sharon', phone: SHARON }]);

const uploads = require('../services/agentUploadService');
const route = require('../routes/whatsapp').__test;
const privacy = require('../utils/identityPrivacy');
const { isStaffSharedKingTool, isCallerAgentsTool } = require('../utils/staffSharedKingTools');

let picture;
test.before(async () => {
  picture = `data:image/jpeg;base64,${(await sharp({ create: { width: 600, height: 800, channels: 3, background: { r: 150, g: 110, b: 90 } } }).jpeg().toBuffer()).toString('base64')}`;
});

function reset() {
  sessions.clear();
  idFiles.length = 0;
  sent.length = 0;
  verdicts.length = 0;
  agentPhoto = null;
  classified = 0;
  route.agentUploadSkipUntil.clear();
}

async function send({ body = '', image = false, waiting = 0 } = {}) {
  return route.handleEmployeeWhatsappIntake({
    phone: PHONE,
    body,
    mediaUrl: '',
    runtime: {
      provider: 'web_bridge',
      mediaType: image ? 'image/jpeg' : '',
      mediaCount: image ? 1 : 0,
      photoCandidates: image ? [{ data_url: picture, mime_type: 'image/jpeg' }] : [],
      mediaCandidates: [],
      mediaWaiting: waiting
    },
    inboundMessageId: `wamid-${Math.random().toString(36).slice(2)}`,
    session: { current_step: 'main_menu', session_data: { ...(sessions.get(PHONE) || {}) } }
  });
}

test('yes and no, as agents write them', () => {
  for (const said of ['Yes', 'yes', 'YES', 'Yes it\'s me', 'yes please', 'Ok', 'okay', 'Yeah', 'Sure', 'Correct', 'That\'s me', '👍', 'Ee', 'Yes sir', 'yes it is my ID']) {
    assert.equal(uploads.isUploadYes(said), true, said);
  }
  for (const said of ['No', 'no it\'s my house', 'Nope', 'Not me', 'Wrong', 'Nedda', 'Hapana']) {
    assert.equal(uploads.isUploadNo(said), true, said);
    assert.equal(uploads.isUploadYes(said), false, said);
  }
  for (const said of ['Yes no', 'Ok but not that one', '3 bedroom house in Kira 300m', 'Hello', '']) {
    assert.equal(uploads.isUploadYes(said), false, said);
  }
  assert.equal(uploads.uploadKind({ subject: 'person', confidence: 0.9 }), 'photo');
  assert.equal(uploads.uploadKind({ subject: 'id_document', confidence: 0.95 }), 'id');
  assert.equal(uploads.uploadKind({ subject: 'logo', confidence: 0.8 }), 'logo');
  assert.equal(uploads.uploadKind({ subject: 'person', confidence: 0.5 }), '', 'unsure is business as usual');
  assert.equal(uploads.uploadKind({ subject: 'property', confidence: 0.99 }), '');
  assert.equal(uploads.uploadKind({ subject: 'other', confidence: 0.99 }), '');
});

test('every "just confirming" is the assistant\'s own yes-or-no question, so the playbook leaves the yes to it', () => {
  const asks = [
    uploads.confirmationText({ first: 'Fixture', pending: [{ type: 'photo' }] }),
    uploads.confirmationText({ first: '', pending: [{ type: 'logo' }] }),
    uploads.confirmationText({ first: 'Fixture', pending: [{ type: 'id', kind: 'id_front' }] }),
    uploads.confirmationText({ first: 'Fixture', pending: [{ type: 'photo' }, { type: 'id', kind: 'id_front' }, { type: 'id', kind: 'id_back' }] })
  ];
  for (const text of asks) {
    assert.match(text, /Just confirming/);
    assert.match(text, route.ASSISTANT_YES_NO_QUESTION);
  }
  assert.match(asks[0], /is this a photo of you, for your makaug page\?/);
  assert.match(asks[1], /is this your logo/);
  assert.match(asks[2], /is this your ID\?/);
  assert.match(asks[2], /only makaug's admin team can see it, and it never goes on makaug\.com/);
  assert.match(asks[3], /• a photo of you, for your makaug page\n• both sides of your ID, kept privately/);
  assert.match(uploads.doneText({ first: 'Fixture', pictureKind: 'photo', pageUrl: 'https://makaug.com/agents/x' }), /your new photo is live/,
    'the older photo request looks for this phrase to know a photo came since');
});

test('words of a property with the picture, and pictures of a property, are business as usual', async () => {
  reset();
  for (const caption of ['3 bedroom house in Kira 300m', 'Land for sale', 'Plot 50 by 100', 'Rentals in Kireka', 'Apartment for rent']) {
    assert.equal(route.agentUploadCaptionAllows(caption), false, caption);
  }
  for (const caption of ['', 'My photo', 'my ID', 'Front', 'This is me', 'Here is my national ID', 'Sunrise Real Estate', 'Our logo', 'Kampala Homes']) {
    assert.equal(route.agentUploadCaptionAllows(caption), true, caption);
  }
  const step = (extra = {}) => route.agentUploadStep({
    phone: PHONE, agent: AGENT, data: {}, candidates: [{ kind: 'image', dataUrl: picture, mimeType: 'image/jpeg' }],
    cleanBody: '', runtime: { mediaWaiting: 0 }, currentStep: 'main_menu', persist: async () => {}, ...extra
  });
  assert.equal(await step({ cleanBody: '4 bedroom house in Najjera UGX 450m' }), null);
  assert.equal(classified, 0, 'a property advert is not even looked at');
  verdicts.push({ subject: 'property', confidence: 0.97 });
  assert.equal(await step(), null);
  assert.equal(classified, 1);
  assert.equal(await step(), null, 'the rest of the album');
  assert.equal(classified, 1, 'is not looked at again');
  reset();
  assert.equal(await step({ runtime: { mediaWaiting: 6 } }), null, 'four or more pictures in a row are a property album');
  assert.equal(classified, 0);
  reset();
  assert.equal(await step({ data: { pending_property_caption: 'Kira 4 bedrooms 300m' } }), null, 'a property waiting for its photos keeps them');
  assert.equal(await step({ candidates: [{ kind: 'image', dataUrl: picture }, { kind: 'video', dataUrl: 'data:video/mp4;base64,AAAA' }] }), null, 'a video with it is a property');
  assert.equal(await step({ phone: '447700900001' }), null, 'never the owner');
  assert.equal(classified, 0);
  verdicts.push({ subject: 'person', confidence: 0.4 });
  assert.equal(await step(), null, 'when the check is unsure, as before');
});

test('a photo of the agent: just confirming, then on their page, and the team is sent it', async () => {
  reset();
  verdicts.push({ subject: 'person', confidence: 0.95, id_side: '' });
  const asked = await send({ image: true });
  assert.equal(asked.handled, true);
  assert.equal(asked.agentUpload, true);
  assert.match(asked.message, /📸 Thank you, Fixture! Just confirming: is this a photo of you, for your makaug page\?/);
  const waiting = sessions.get(PHONE).agent_uploads_pending;
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0].type, 'photo');
  assert.match(waiting[0].ref, /^data:image\/jpeg;base64,/, 'kept privately (inline only with no cloud storage set up)');
  assert.equal(agentPhoto, null, 'nothing is on their page before they say yes');
  assert.equal(sent.length, 0);

  const done = await send({ body: 'Yes it is me' });
  assert.equal(done.handled, true);
  assert.match(done.message, /✅ Done, Fixture: your new photo is live on your makaug page\./);
  assert.match(agentPhoto.url, /^https:\/\/media\.test\.invalid\/whatsapp-employee-intake\/agent-profile\//);
  assert.equal(agentPhoto.kind, 'portrait');
  assert.deepEqual(sessions.get(PHONE).agent_uploads_pending, []);
  const team = sent.filter((m) => m.to === TEAM);
  assert.equal(team.length, 1);
  assert.equal(team[0].image, true, 'the team sees the photo itself');
  assert.equal(team[0].imageUrl, agentPhoto.url);
  assert.match(team[0].body, /Fixture Realty sent a new photo for their makaug page on WhatsApp/);
  assert.match(team[0].body, /Public photo \/ logo › Remove/);
});

test('an ID: kept privately at once, just confirming, then King alone is told, with no picture', async () => {
  reset();
  verdicts.push({ subject: 'id_document', confidence: 0.97, id_side: 'front' });
  const asked = await send({ image: true });
  assert.match(asked.message, /🪪 Thank you, Fixture! Just confirming: is this your ID\?/);
  assert.equal(idFiles.length, 1);
  assert.equal(idFiles[0].kind, 'id_front');
  assert.equal(idFiles[0].archived_reason, uploads.WAITING_REASON, 'waiting, not yet their ID on file');
  assert.equal(idFiles[0].uploaded_by_label, 'The agent, on WhatsApp');
  assert.ok(Buffer.isBuffer(idFiles[0].bytes) && idFiles[0].bytes.length > 0, 'the bytes are in King\'s private ID files, never a link');
  const pending = sessions.get(PHONE).agent_uploads_pending;
  assert.equal(pending[0].type, 'id');
  assert.equal(pending[0].ref, undefined, 'the session holds no picture of an ID');
  assert.equal(sent.length, 0);

  const done = await send({ body: 'Yes' });
  assert.match(done.message, /🔒 Thank you, Fixture\. Your ID is saved privately with your profile\. Only makaug's admin team can see it\./);
  assert.equal(idFiles[0].archived_at, null, 'now their ID on file');
  const told = sent.map((m) => m.to).sort();
  assert.deepEqual(told, ['+447700900001', SHARON].sort(), 'Arthur and Sharon, and nobody on the team');
  for (const notice of sent) {
    assert.equal(notice.image, false, 'never a picture of an ID');
    assert.match(notice.body, /Fixture Realty \(MKA-AG-0000219\) sent their ID on WhatsApp/);
    assert.match(notice.body, /Staff cannot see it/);
    assert.equal(notice.kind, 'agent_id_received');
  }
});

test('NO: nothing kept, and the ID is deleted (it may be somebody else\'s)', async () => {
  reset();
  verdicts.push({ subject: 'id_document', confidence: 0.92, id_side: 'front' });
  await send({ image: true });
  assert.equal(idFiles.length, 1);
  const no = await send({ body: 'No' });
  assert.match(no.message, /No problem, Fixture: nothing has been saved/);
  assert.equal(idFiles.length, 0);
  assert.deepEqual(sessions.get(PHONE).agent_uploads_pending, []);
  assert.equal(sent.length, 0);
});

test('a photo and both sides of the ID sent together get one question, and one yes does all three', async () => {
  reset();
  verdicts.push({ subject: 'person', confidence: 0.9 }, { subject: 'id_document', confidence: 0.95, id_side: 'front' }, { subject: 'id_document', confidence: 0.95, id_side: 'back' });
  assert.equal((await send({ image: true, waiting: 2 })).message, '');
  assert.equal((await send({ image: true, waiting: 1 })).message, '');
  const asked = await send({ image: true, waiting: 0 });
  assert.match(asked.message, /Just confirming what you've sent:\n• a photo of you, for your makaug page\n• both sides of your ID, kept privately with your profile/);
  assert.deepEqual(idFiles.map((f) => f.kind), ['id_front', 'id_back']);
  const done = await send({ body: 'ok' });
  assert.match(done.message, /your new photo is live/);
  assert.match(done.message, /And your ID is saved privately/);
  assert.ok(idFiles.every((f) => f.archived_at === null));
  assert.equal(sent.filter((m) => m.to === TEAM).length, 1, 'the team: the photo');
  assert.equal(sent.filter((m) => m.kind === 'agent_id_received').length, 2, 'King: the ID');
  assert.ok(sent.filter((m) => m.kind === 'agent_id_received').every((m) => /both sides of their ID/.test(m.body)));
  assert.ok(!sent.some((m) => m.to === TEAM && m.kind === 'agent_id_received'));
});

test('another message while a question waits carries on as before, and the yes still finds it', async () => {
  reset();
  verdicts.push({ subject: 'logo', confidence: 0.9 });
  const asked = await send({ image: true });
  assert.match(asked.message, /is this your logo/);
  const other = await route.agentUploadStep({
    phone: PHONE, agent: AGENT, data: { agent_uploads_pending: sessions.get(PHONE).agent_uploads_pending }, candidates: [],
    cleanBody: 'How much is the monthly plan?', runtime: {}, currentStep: 'main_menu', persist: async () => {}
  });
  assert.equal(other, null);
  const done = await send({ body: 'Yes' });
  assert.match(done.message, /your new logo is live/);
  assert.equal(agentPhoto.kind, 'logo');
});

test('ID routes are King\'s alone: never a staff-shared tool, 403 for a staff login', () => {
  const id = 'bbbbbbbb-0000-4000-8000-000000000001';
  for (const [p, m] of [
    [`/agent-manager/agents/${id}/id-files`, 'GET'], [`/agent-manager/agents/${id}/id-files`, 'POST'],
    [`/agent-manager/id-files/${id}`, 'GET'], [`/agent-manager/id-files/${id}`, 'DELETE'], [`/agent-manager/id-files/${id}/archive`, 'POST'],
    [`/agent-manager/agents/${id}/signup-id`, 'GET'], [`/agents/${id}/identity-document`, 'GET'], [`/agents/${id}/identity-document`, 'PATCH'],
    [`/properties/${id}/id-document`, 'GET']
  ]) {
    assert.equal(privacy.isIdentityDocumentPath(p), true, p);
    assert.equal(isStaffSharedKingTool(p, m), false, `${m} ${p}`);
    assert.equal(isCallerAgentsTool(p, m), false, `${m} ${p}`);
  }
  for (const [p, m] of [['/agent-manager/agents', 'GET'], [`/agent-manager/agents/${id}`, 'GET'], [`/agent-manager/agents/${id}`, 'PATCH'], [`/agents/${id}/profile-photo`, 'PATCH']]) {
    assert.equal(isStaffSharedKingTool(p, m), true, `${m} ${p} stays shared`);
  }
  assert.equal(privacy.isKingRequest({ adminAuth: { type: 'api_key' } }), true);
  assert.equal(privacy.isKingRequest({ adminAuth: { type: 'bearer', role: 'admin' } }), true);
  assert.equal(privacy.isKingRequest({ adminAuth: { type: 'bearer', role: 'super_admin' } }), true);
  assert.equal(privacy.isKingRequest({ staffAuth: { role: 'admin' } }), true, 'King on a staff route');
  assert.equal(privacy.isKingRequest({ staffAuth: { role: 'moderator' } }), false);
  assert.equal(privacy.isKingRequest({ adminAuth: { type: 'moderator', role: 'moderator' } }), false);
  assert.equal(privacy.isKingRequest({}), false);
  const before = process.env.ADMIN_API_KEY;
  process.env.ADMIN_API_KEY = 'fixture-1219-key';
  const withKey = (key, extra = {}) => ({ get: (name) => (name === 'x-api-key' ? key : ''), ...extra });
  assert.equal(privacy.isKingRequest(withKey('fixture-1219-key', { staffAuth: { role: 'moderator' } })), true, 'King\'s dashboard sends its key to a staff route too');
  assert.equal(privacy.isKingRequest(withKey('not-the-key', { staffAuth: { role: 'moderator' } })), false);
  if (before === undefined) delete process.env.ADMIN_API_KEY; else process.env.ADMIN_API_KEY = before;

  const res = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  assert.equal(privacy.refuseNonKing({ staffAuth: { role: 'moderator' } }, res), true);
  assert.equal(res.statusCode, 403, 'not 401, which would sign the staff dashboard out');
  assert.equal(res.body.error, 'Only King (Arthur and Sharon) can open ID documents.');
  assert.equal(privacy.refuseNonKing({ adminAuth: { type: 'api_key' } }, { status() { throw new Error('King is never refused'); } }), false);
});

test('what staff routes send a staff login carries no ID number and no ID document', () => {
  const payload = {
    ok: true,
    data: {
      agent: { id: 'a1', full_name: 'Fixture Realty', nin: 'CM00000000TEST', identity_document_url: 'data:image/png;base64,AAAA', has_id_document: true, phone: '•••219' },
      id_files: [{ id: 'f1', kind: 'id_front', label: 'ID front', uploaded_at: '2026-12-19T10:00:00Z', archived_at: null, original_name: 'x.jpg', uploaded_by: 'u1' }],
      listings: [{ id: 'p1', id_number: 'CM11111111TEST', extra_fields: { verify: { nin: 'CM11111111TEST', id_document_url: 's3://private/x.jpg' }, identity: { id_document_url: 's3://private/y.jpg', id_number: '' } } }],
      history: [{ details: { changes: { nin: { from: null, to: '••••TEST' } } } }],
      missing: { nin: '', identity_document_url: null }
    }
  };
  const out = privacy.scrubIdentity(payload);
  const text = JSON.stringify(out);
  assert.doesNotMatch(text, /CM0000|CM1111|TEST"|data:image|s3:\/\//);
  assert.equal(out.data.agent.nin, privacy.KING_ONLY, 'says there is one, never what');
  assert.equal(out.data.agent.identity_document_url, privacy.KING_ONLY);
  assert.equal(out.data.agent.has_id_document, true, 'whether one is on file stays visible');
  assert.equal(out.data.listings[0].extra_fields.verify.nin, privacy.KING_ONLY);
  assert.equal(out.data.listings[0].extra_fields.identity.id_number, '', 'missing still reads as missing');
  assert.equal(out.data.missing.identity_document_url, null);
  assert.deepEqual(out.data.id_files, [{ kind: 'id_front', label: 'ID front', uploaded_at: '2026-12-19T10:00:00Z', archived_at: null, king_only: true }]);
  assert.equal(out.data.history[0].details.changes.nin, privacy.KING_ONLY);
  assert.deepEqual(privacy.scrubIdentity(payload), out, 'the same every time');
  assert.equal(payload.data.agent.nin, 'CM00000000TEST', 'King\'s own copy is untouched');
});

test('wiring: the admin gate, staff and short-stay routes, and the dashboard', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
  const admin = read('routes', 'admin.js');
  assert.match(admin, /return scrubIdentityForNonKing\(req, res, next\);/, 'shared tools scrub IDs for a staff login');
  assert.match(admin, /if \(isIdentityDocumentPath\(req\.path\) && req\.get\('x-api-key'\) !== process\.env\.ADMIN_API_KEY\) \{[\s\S]{0,260}status\(403\)\.json\(\{ ok: false, error: KING_ONLY_ID_ERROR/);
  assert.ok(admin.indexOf('isIdentityDocumentPath(req.path)') < admin.indexOf('registerAgentManagerRoutes(router'), 'before any agent-manager route');
  for (const route of ["router.get('/properties/:id/id-document'", "router.get('/agents/:id/identity-document'", "router.patch('/agents/:id/identity-document'"]) {
    const at = admin.indexOf(route);
    assert.ok(at > 0 && admin.slice(at, at + 260).includes('refuseNonKing(req, res)'), route);
  }
  const files = read('routes', 'adminAgentIdFiles.js');
  assert.equal((files.match(/if \(refuseNonKing\(req, res\)\) return undefined;/g) || []).length, 6, 'every ID file route checks for King');
  const staff = read('routes', 'staff.js');
  assert.match(staff, /router\.use\(requireStaffAccess\);[\s\S]{0,400}router\.use\(scrubIdentityForNonKing\);/);
  assert.match(staff, /router\.get\('\/properties\/:id\/id-document', async \(req, res, next\) => \{\n  try \{\n    if \(refuseNonKing\(req, res\)\) return undefined;/);
  const shortTerm = read('routes', 'short-term.js');
  assert.match(shortTerm, /router\.use\('\/staff', scrubIdentityForNonKing\);/);
  assert.match(shortTerm, /router\.get\('\/staff\/listings\/:id\/id-document', requireStaffAccess, async \(req, res\) => \{\n  try \{\n    if \(refuseNonKing\(req, res\)\) return undefined;/);
  const manager = read('routes', 'adminAgentManager.js');
  assert.match(manager, /for \(const key of \['nin', 'national_id_number'\]\)/);
  assert.match(manager, /if \(isStaffViewer\(req\) && String\(before\.nin \|\| ''\)\.trim\(\)\) changed = changed\.filter\(\(key\) => key !== 'nin'\);/);

  const app = read('assets', 'makaug-app.js');
  assert.match(app, /function adminViewerIsKing\(\) \{\n  return staffIsKingLogin\(\) \|\| Boolean\(typeof adminApiKey !== "undefined" && adminApiKey\);/);
  assert.match(app, /if \(!adminViewerIsKing\(\)\) return adminAgentManagerIdFilesStaffHtml\(a, files\);/);
  assert.match(app, /Only King \(Arthur and Sharon\) can open or add ID documents/);
  assert.match(app, /Only King \(Arthur and Sharon\) can open IDs/);
  assert.match(app, /onclick="adminAgentManagerRemoveProfilePhoto\('/);
  assert.equal((app.match(/function adminAgentManagerRemovePhoto\(/g) || []).length, 1, 'a listing photo\'s Remove is untouched');
  assert.match(app, /\/api\/admin\/agent-manager\/id-files\/\$\{encodeURIComponent\(fileId\)\}\/archive/);
  assert.match(app, /const options = scope === "admin" \|\| adminViewerIsKing\(\) \? \{ headers: adminAuthHeaders\(\) \} : \{\};/);
  const desk = read('assets', 'short-term-admin.js');
  assert.match(desk, /kingKey = String\(window\.localStorage\.getItem\('makaug_admin_api_key'\) \|\| ''\)\.trim\(\);/, 'King\'s short-stay desk sends its key, so a host\'s ID opens for King');
  assert.match(read('index.html'), /\/assets\/short-term-admin\.js\?v=20261219-king-ids/);
  const staffPanel = app.slice(app.indexOf('function adminAgentManagerIdFilesStaffHtml'), app.indexOf('function adminAgentManagerIdFilesHtml'));
  assert.doesNotMatch(staffPanel, /onclick|adminAgentManagerIdBlob|id-files\//, 'the staff panel has no button and no file link');
});

test('wiring: the step runs before a picture is taken for a property, and before a called agent is approved on it', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');
  const resting = source.indexOf('const upload = uploadAgent ? await agentUploadStep({');
  const forwarded = source.indexOf('if (looksLikeForwardedProperty({ cleanBody, mediaUrl, runtime })) {\n      // 9 Dec 2026');
  const requested = source.indexOf('const requestedPhoto = await maybeAcceptRequestedProfilePhoto({ phone, cleanBody, mediaUrl, runtime, inboundMessageId });');
  assert.ok(requested > 0 && resting > requested && forwarded > resting);
  const posting = source.slice(source.indexOf("if (currentStep === 'employee_property_media' && data.whatsapp_agent_self_intake === true && isOwnAgentSelfIntake"));
  assert.ok(posting.indexOf('const upload = await agentUploadStep({') > 0);
  assert.ok(posting.indexOf('const upload = await agentUploadStep({') < posting.indexOf("if (currentStep === 'employee_identity_photo')"));
  assert.match(source, /&& !employeeIntake\.agentUpload/, 'no property batch summary follows a photo or an ID');
});
