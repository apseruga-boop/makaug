'use strict';

/**
 * 1 Jan 2027: the files people send us on WhatsApp.
 *
 * A seller's photo and two videos, sent on Tuesday, were wanted on Friday to
 * put his plot up, and WhatsApp's server no longer had them: a restart clears
 * it. An agent's photos are copied by his posting session; a newcomer's were
 * not, nor anything sent in a chat a person on our team has, nor any voice
 * note. And the team was asked to listen to voice notes that no screen on
 * makaug could play.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';
process.env.AI_CEO_OWNER_PHONES = '+447700900001';
process.env.WHATSAPP_EMPLOYEE_INTAKE_NUMBERS = '256700000189';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Readable, Writable } = require('node:stream');

const db = require('../config/database');
const chatFiles = require('../services/chatFileService');
const { SPILL_DIR } = require('../utils/inboundMediaBytes');
const { isStaffSharedKingTool } = require('../utils/staffSharedKingTools');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

// ------------------------------------------------------- a table, a bucket and a bridge
function aTable() {
  const rows = [];
  const query = async (sql, params = []) => {
    const q = String(sql).replace(/\s+/g, ' ').trim();
    if (/^SELECT \* FROM whatsapp_chat_files WHERE wa_message_id = \$1/.test(q)) return { rows: rows.filter((row) => row.wa_message_id === params[0]) };
    if (/^SELECT \* FROM whatsapp_chat_files WHERE id = \$1::uuid/.test(q)) return { rows: rows.filter((row) => row.id === params[0] && row.state === 'kept' && row.object_ref) };
    if (/^SELECT id::text AS id, wa_message_id, kind/.test(q)) return { rows: rows.filter((row) => params[0].includes(row.wa_message_id)).map((row) => ({ ...row, has_copy: Boolean(row.object_ref) })) };
    if (/^INSERT INTO whatsapp_chat_files .*'gone'/.test(q)) { rows.push({ id: crypto.randomUUID(), wa_message_id: params[0], user_phone: params[1], kind: params[2], mime_type: params[3], state: 'gone' }); return { rows: [] }; }
    if (/^INSERT INTO whatsapp_chat_files .*object_ref/.test(q)) {
      if (rows.some((row) => row.wa_message_id === params[0])) return { rows: [] };
      const row = { id: crypto.randomUUID(), wa_message_id: params[0], user_phone: params[1], kind: params[2], mime_type: params[3], byte_size: params[4], sha256: params[5], state: 'kept', object_ref: params[6], file_key: params[7], file_iv: params[8], file_tag: params[9] };
      rows.push(row);
      return { rows: [{ id: row.id }] };
    }
    if (/^SELECT id::text AS id, object_ref FROM whatsapp_chat_files/.test(q)) return { rows: rows.filter((row) => row.state === 'kept' && row.object_ref && row.old) };
    if (/^UPDATE whatsapp_chat_files SET object_ref = NULL/.test(q)) { const row = rows.find((item) => item.id === params[0]); Object.assign(row, { object_ref: null, file_key: null, file_iv: null, file_tag: null, state: row.stored_url ? 'kept' : 'deleted' }); return { rows: [] }; }
    if (/^WITH posting AS/.test(q)) return { rows: query.waiting || [] };
    return { rows: [] };
  };
  return { rows, db: { query } };
}

function aBucket() {
  const objects = new Map();
  return {
    objects,
    storage: {
      cloudMediaStorageConfigured: () => true,
      uploadFileToS3: async ({ filePath, key, byteLength, sha256 }) => {
        const bytes = fs.readFileSync(filePath);
        assert.equal(bytes.length, byteLength);
        assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), sha256, 'the sum is of what is uploaded');
        objects.set(key, bytes);
        return { internalRef: `s3://bucket/${key}`, publicUrl: `https://media.example.invalid/${key}` };
      },
      createSignedS3GetUrl: (ref) => ({ url: `https://signed.example.invalid/${ref.replace('s3://bucket/', '')}` }),
      deleteStoredS3Object: async (ref) => { objects.delete(ref.replace('s3://bucket/', '')); }
    }
  };
}

const PHOTO = crypto.randomBytes(120_000);
const VOICE = crypto.randomBytes(20_000);
function aBridge(bucket, files = { 'https://relay.example.invalid/photo': [PHOTO, 'image/jpeg'], 'https://relay.example.invalid/voice': [VOICE, 'audio/ogg; codecs=opus'] }) {
  const asked = [];
  const fetchImpl = async (url) => {
    const link = String(url);
    asked.push(link);
    if (link.startsWith('https://signed.example.invalid/')) {
      const bytes = bucket.objects.get(link.replace('https://signed.example.invalid/', ''));
      return bytes ? new Response(bytes, { status: 200, headers: { 'content-type': 'application/octet-stream' } }) : new Response('', { status: 404 });
    }
    const found = files[link];
    if (!found) return new Response('{"error":"not found"}', { status: 404, headers: { 'content-type': 'application/json' } });
    if (typeof found === 'number') { files[link] = [PHOTO, 'image/jpeg']; return new Response('', { status: found }); }
    return new Response(found[0], { status: 200, headers: { 'content-type': found[1] } });
  };
  return { asked, fetchImpl };
}

async function bytesOf(opened) {
  const parts = [];
  for await (const part of opened.stream) parts.push(part);
  return Buffer.concat(parts);
}
const leftBehind = () => (fs.existsSync(SPILL_DIR) ? fs.readdirSync(SPILL_DIR).length : 0);

test('a file is copied when it comes, and what lies in the public bucket cannot be read', async () => {
  const table = aTable();
  const bucket = aBucket();
  const bridge = aBridge(bucket);
  const deps = { storage: bucket.storage, fetchImpl: bridge.fetchImpl, backoffMs: 1 };
  const before = leftBehind();
  const kept = await chatFiles.keepChatFile(table.db, { waMessageId: 'wa-1', phone: '256700000731', url: 'https://relay.example.invalid/photo', mimeType: 'image/jpeg', messageType: 'media' }, deps);
  assert.equal(kept.state, 'kept');
  assert.equal(kept.kind, 'image');
  const [key, sealed] = [...bucket.objects.entries()][0];
  assert.match(key, /^whatsapp-chat-files\/\d{4}-\d{2}\/[0-9a-f-]{36}\.bin$/, 'nothing of who sent it is in its name');
  assert.ok(!sealed.equals(PHOTO));
  assert.equal(sealed.length, PHOTO.length);
  assert.equal(table.rows[0].file_key.length, 32);
  assert.ok((await bytesOf(await chatFiles.openForMessage(table.db, { wa_message_id: 'wa-1', message_type: 'media', payload: {} }, deps))).equals(PHOTO));
  // Once is enough.
  bridge.asked.length = 0;
  assert.equal((await chatFiles.keepChatFile(table.db, { waMessageId: 'wa-1', phone: 'x', url: 'https://relay.example.invalid/photo' }, deps)).reason, 'already');
  assert.equal(bridge.asked.length, 0);
  assert.equal(bucket.objects.size, 1);
  assert.equal(leftBehind(), before, 'nothing is left on the disk');
});

test('a changed file is refused, never shown', async () => {
  const table = aTable();
  const bucket = aBucket();
  const deps = { storage: bucket.storage, fetchImpl: aBridge(bucket).fetchImpl, backoffMs: 1 };
  await chatFiles.keepChatFile(table.db, { waMessageId: 'wa-1', phone: '1', url: 'https://relay.example.invalid/photo', mimeType: 'image/jpeg' }, deps);
  const [key, sealed] = [...bucket.objects.entries()][0];
  const changed = Buffer.from(sealed);
  changed[50] ^= 1;
  bucket.objects.set(key, changed);
  await assert.rejects(async () => bytesOf(await chatFiles.openForMessage(table.db, { wa_message_id: 'wa-1', payload: {} }, deps)));
  await assert.rejects(chatFiles.toTempFile(table.db, chatFiles.refOf(table.rows[0].id), deps));
});

test('a busy bridge is asked again; a file it has lost is written down as gone, but not in the first hour', async () => {
  const table = aTable();
  const bucket = aBucket();
  const busy = aBridge(bucket, { 'https://relay.example.invalid/busy': 503 });
  const kept = await chatFiles.keepChatFile(table.db, { waMessageId: 'wa-busy', phone: '1', url: 'https://relay.example.invalid/busy', mimeType: 'image/jpeg' }, { storage: bucket.storage, fetchImpl: busy.fetchImpl, backoffMs: 1 });
  assert.equal(kept.state, 'kept');
  assert.equal(busy.asked.length, 2);
  const deps = { storage: bucket.storage, fetchImpl: aBridge(bucket, {}).fetchImpl, backoffMs: 1 };
  const lost = { waMessageId: 'wa-lost', phone: '1', url: 'https://relay.example.invalid/lost', mimeType: 'image/jpeg' };
  assert.equal((await chatFiles.keepChatFile(table.db, { ...lost, sentAt: new Date() }, deps)).reason, 'not_there_yet');
  assert.equal(table.rows.length, 1);
  assert.equal((await chatFiles.keepChatFile(table.db, { ...lost, sentAt: new Date(Date.now() - 2 * 60 * 60 * 1000) }, deps)).state, 'gone');
  assert.equal(await chatFiles.openForMessage(table.db, { wa_message_id: 'wa-lost', payload: { mediaUrl: 'https://relay.example.invalid/lost' } }, deps), null);
  // An error page is not a photo.
  const page = aBridge(bucket, { 'https://relay.example.invalid/page': [Buffer.from('<html>'), 'text/html'] });
  await assert.rejects(chatFiles.keepChatFile(table.db, { waMessageId: 'wa-page', url: 'https://relay.example.invalid/page' }, { storage: bucket.storage, fetchImpl: page.fetchImpl, backoffMs: 1 }), /text\/html/);
});

test('what a restart missed is copied, our own people\'s left to Agent 007; old copies are deleted with their keys', async () => {
  const table = aTable();
  const bucket = aBucket();
  const deps = { storage: bucket.storage, fetchImpl: aBridge(bucket).fetchImpl, backoffMs: 1 };
  const message = (id, phone, type, url) => ({ wa_message_id: id, user_phone: phone, message_type: type, url, mime_type: type === 'voice' ? 'audio/ogg; codecs=opus' : 'image/jpeg', created_at: new Date() });
  table.db.query.waiting = [
    message('a', '256700000731', 'media', 'https://relay.example.invalid/photo'),
    message('b', '256700000189', 'media', 'https://relay.example.invalid/photo'),
    message('c', '256700000189', 'voice', 'https://relay.example.invalid/voice')
  ];
  const done = await chatFiles.keepWhatIsLeft(table.db, { isTeamNumber: (phone) => /189$/.test(phone) }, deps);
  assert.deepEqual(done, { kept: 2, gone: 0, failed: 0 });
  assert.deepEqual(table.rows.map((row) => [row.wa_message_id, row.kind, row.mime_type]), [['a', 'image', 'image/jpeg'], ['c', 'voice', 'audio/ogg']]);
  table.rows[0].old = true;
  assert.deepEqual(await chatFiles.deleteOldFiles(table.db, {}, deps), { deleted: 1, failed: 0 });
  assert.equal(bucket.objects.size, 1);
  assert.equal(table.rows[0].state, 'deleted');
  assert.equal(table.rows[0].file_key, null);
  assert.equal(await chatFiles.openForMessage(table.db, { wa_message_id: 'a', payload: { mediaUrl: 'https://relay.example.invalid/photo' } }, deps), null, 'deleted is deleted');
  // Who is looked after: voice notes of anyone, and the files no posting session copies.
  const source = read('services/chatFileService.js');
  assert.match(source, /m\.message_type = 'voice'\s+OR c\.status IN \('needs_human', 'escalated'\)\s+OR c\.ai_mode IN \('off', 'copilot'\)\s+OR \$\{LAST9\('m\.user_phone'\)\} NOT IN \(SELECT last9 FROM posting\)/);
});

test('files are copied one at a time, and one that fails does not stop the next', async () => {
  const order = [];
  const job = (name, ms, fails) => () => new Promise((resolve, reject) => { order.push(`start ${name}`); setTimeout(() => { order.push(`end ${name}`); if (fails) reject(new Error(name)); else resolve(name); }, ms); });
  const first = chatFiles.inTurn(job('a', 15, true));
  const second = chatFiles.inTurn(job('b', 1));
  await assert.rejects(first, /a/);
  assert.equal(await second, 'b');
  assert.deepEqual(order, ['start a', 'end a', 'start b', 'end b']);
  assert.match(read('routes/whatsapp.js'), /return chatFiles\.inTurn\(\(\) => chatFiles\.keepChatFile\(/, 'not in the posting sessions\' queue');
});

test('the inbox says what there is to open; a person is told when WhatsApp has lost it', async () => {
  const voice = { direction: 'inbound', message_type: 'voice', wa_message_id: 'v', payload: { mediaUrl: 'https://relay.example.invalid/voice', mediaType: 'audio/ogg; codecs=opus' } };
  assert.deepEqual(chatFiles.describeForInbox(voice), { kind: 'voice', state: 'on_whatsapp', can_open: true });
  assert.deepEqual(chatFiles.describeForInbox(voice, { kind: 'voice', state: 'gone' }), { kind: 'voice', state: 'gone', can_open: false });
  assert.equal(chatFiles.describeForInbox({ direction: 'inbound', message_type: 'text', payload: { body: 'hi' } }), null);
  assert.equal(chatFiles.describeForInbox({ direction: 'outbound', message_type: 'image', payload: { mediaUrl: 'https://x.invalid/1' } }), null);
  assert.equal(chatFiles.kindOf('application/pdf', 'media'), 'document');
  assert.match(chatFiles.GONE_MESSAGE, /ask them to send it again/);
  // Sent privately, never cached.
  const headers = {};
  const out = [];
  const res = new Writable({ write(chunk, _enc, done) { out.push(chunk); done(); } });
  res.set = (name, value) => { if (typeof name === 'object') Object.assign(headers, name); else headers[name] = value; };
  res.status = () => res;
  await chatFiles.sendFile(res, { stream: Readable.from([VOICE]), mimeType: 'audio/ogg', kind: 'voice', bytes: VOICE.length }, { message: { created_at: '2027-01-01T13:55:00Z' } });
  assert.ok(Buffer.concat(out).equals(VOICE));
  assert.match(headers['Cache-Control'], /no-store/);
  assert.match(headers['X-Robots-Tag'], /noindex/);
  assert.match(headers['Content-Disposition'], /whatsapp-voice-2027-01-01\.ogg/);
});

test('King opens any file; staff play a voice note, and never a photo', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  assert.equal(isStaffSharedKingTool(`/calling/whatsapp/voice/${id}`, 'GET'), true);
  assert.equal(isStaffSharedKingTool(`/whatsapp/messages/${id}/file`, 'GET'), false);
  assert.equal(isStaffSharedKingTool(`/calling/whatsapp/voice/${id}`, 'POST'), false);
  const admin = read('routes/admin.js');
  const route = admin.slice(admin.indexOf("router.get('/whatsapp/messages/:id/file'"), admin.indexOf('// Photos or videos held in an Agent 007 chat'));
  assert.ok(route.indexOf('if (!isKingRequest(req)) return res.status(403)') > 0);
  assert.ok(route.indexOf('isKingRequest(req)') < route.indexOf('openForMessage'));
  assert.match(route, /writeAudit\('admin_whatsapp_file_opened'/);
  assert.match(route, /status\(410\)/);
});

test('a staff login gets a voice note from the read-only chat, and nothing but a voice note', async () => {
  const extras = require('../services/callingExtras');
  const saved = { query: db.query, open: chatFiles.openForMessage };
  const rows = {
    voice: { id: 'voice', wa_message_id: 'wv', user_phone: '256700000731', direction: 'inbound', message_type: 'voice', payload: { mediaUrl: 'https://relay.example.invalid/voice', mediaType: 'audio/ogg; codecs=opus', effectiveBody: 'Kale ssebo' }, created_at: new Date() },
    photo: { id: 'photo', wa_message_id: 'wp', user_phone: '256700000731', direction: 'inbound', message_type: 'media', payload: { mediaUrl: 'https://relay.example.invalid/photo', mediaType: 'image/jpeg' }, created_at: new Date() }
  };
  db.query = async (sql, params = []) => {
    const q = String(sql).replace(/\s+/g, ' ').trim();
    if (/FROM whatsapp_messages WHERE id::text = \$1/.test(q)) return { rows: rows[params[0]] ? [rows[params[0]]] : [] };
    if (/FROM whatsapp_messages WHERE user_phone = \$1 ORDER BY created_at DESC/.test(q)) return { rows: [rows.photo, rows.voice] };
    return { rows: [] };
  };
  let opened = 0;
  chatFiles.openForMessage = async () => { opened += 1; return { stream: Readable.from([VOICE]), mimeType: 'audio/ogg', kind: 'voice', bytes: VOICE.length }; };
  try {
    assert.equal((await extras.whatsappVoice('voice')).opened.kind, 'voice');
    await assert.rejects(extras.whatsappVoice('photo'), (error) => error.status === 404);
    assert.equal(opened, 1, 'a photo is never even opened');
    const thread = await extras.whatsappThread('voice', {});
    assert.deepEqual(thread.messages.map((m) => m.voice || null), [{ id: 'voice', gone: false }, null]);
    assert.equal(JSON.stringify(thread).includes('relay.example.invalid'), false, 'no link to a file reaches staff');
    chatFiles.openForMessage = async () => null;
    await assert.rejects(extras.whatsappVoice('voice'), (error) => error.status === 410);
  } finally {
    db.query = saved.query;
    chatFiles.openForMessage = saved.open;
  }
});

test('both screens have a button that plays it, and the team\'s notes say where', () => {
  const king = read('assets/makaug-app.js');
  assert.match(king, /function adminWhatsappFileHtml\(message = \{\}\)/);
  assert.match(king, /▶ Play voice note/);
  assert.match(king, /\/api\/admin\/whatsapp\/messages\/\$\{encodeURIComponent\(id\)\}\/file/);
  assert.match(read('assets/build/makaug-admin.min.js'), /adminWhatsappOpenFile/, 'built (npm run build:js)');
  const calling = read('assets/calling-screen.js');
  assert.match(calling, /function playVoice\(button\)/);
  assert.match(calling, /'\/whatsapp\/voice\/'/);
  const note = require('../services/whatsappPersonThreadService').teamNote({ name: 'Testa', phone: '256700000731', lines: ['Kale'], voice: true });
  assert.match(note, /Press ▶ Play beside it in King's WhatsApp inbox/);
  assert.match(note, /calling screen too, under WhatsApp/);
  assert.match(read('services/leadDeskService.js'), /press ▶ Play beside it in King\\'s WhatsApp inbox, or on the calling screen under WhatsApp/);
});

// ------------------------------------------------------------------ in the WhatsApp flows
const whatsapp = require('../routes/whatsapp');
const route = whatsapp.__test;

test('the file is copied as it comes: a voice note from anyone, and photos nobody else copies', async () => {
  const saved = { query: db.query, keep: chatFiles.keepChatFile };
  const kept = [];
  chatFiles.keepChatFile = async (_db, file) => { kept.push(file.waMessageId); return { state: 'kept' }; };
  db.query = async (sql, params = []) => {
    const q = String(sql).replace(/\s+/g, ' ').trim();
    if (/FROM agents WHERE status = 'approved'/.test(q)) return { rows: JSON.stringify(params).includes('700000111') ? [{ id: 'a1', full_name: 'Testa Agent', status: 'approved' }] : [] };
    return { rows: [], rowCount: 0 };
  };
  const came = async (id, phone, more = {}) => {
    const asked = route.keepTheFileThatCame({ phone, inboundMessageId: id, mediaUrl: 'https://relay.example.invalid/x', mediaType: 'image/jpeg', messageType: 'media', ...more });
    for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setImmediate(resolve));
    return asked;
  };
  try {
    await came('newcomer', '256700000841');
    await came('agent', '256700000111');
    await came('agent-voice', '256700000111', { messageType: 'voice', mediaType: 'audio/ogg; codecs=opus' });
    await came('agent-with-a-person', '256700000111', { conversationControl: { status: 'needs_human' } });
    await came('colleague', '256700000189');
    assert.equal(await came('no-file', '256700000841', { mediaUrl: '' }), false);
    assert.deepEqual(kept, ['newcomer', 'agent-voice', 'agent-with-a-person']);
  } finally {
    db.query = saved.query;
    chatFiles.keepChatFile = saved.keep;
  }
  const source = read('routes/whatsapp.js');
  const logged = source.indexOf('// WhatsApp lets go of a file within hours (1 Jan 2027).');
  assert.ok(logged > source.indexOf('const fileNeverCame = inboundMetadata.media_missing'), 'after the message is logged');
  assert.ok(logged < source.indexOf('Team payment commands (NEW AGENT'), 'before anything can answer and return');
});

test('our own copy is used for adverts sent days ago, when WhatsApp\'s is gone', async () => {
  const id = '00000000-0000-4000-8000-0000000000aa';
  const saved = { query: db.query };
  db.query = async (sql, params = []) => {
    const q = String(sql).replace(/\s+/g, ' ').trim();
    if (/FROM whatsapp_messages WHERE user_phone = \$1 AND direction = 'inbound'/.test(q)) {
      return { rows: [
        { id: 1, wa_message_id: 'p1', created_at: '2026-12-29T16:13:00Z', message_type: 'media', payload: { mediaUrl: 'https://relay.example.invalid/old', mediaType: 'image/jpeg', body: '' } },
        { id: 2, wa_message_id: 'p2', created_at: '2026-12-29T16:13:05Z', message_type: 'media', payload: { mediaUrl: 'https://relay.example.invalid/old2', mediaType: 'video/mp4', body: '' } },
        { id: 3, wa_message_id: 't1', created_at: '2026-12-29T16:13:30Z', message_type: 'text', payload: { body: 'Plot for sale in Gayaza 50 by 100 at 75m' } }
      ] };
    }
    if (/FROM whatsapp_chat_files WHERE wa_message_id = ANY/.test(q)) return { rows: [{ id, wa_message_id: 'p1', kind: 'image', mime_type: 'image/jpeg', state: 'kept', has_copy: true, stored_url: null }].filter((row) => params[0].includes(row.wa_message_id)) };
    return { rows: [] };
  };
  try {
    const { groups } = await whatsapp.groupForwardedAdverts('256700000490');
    assert.equal(groups.length, 1);
    assert.deepEqual(groups[0].media.map((m) => [m.url, m.mimeType]), [[`chat-file://${id}`, 'image/jpeg'], ['https://relay.example.invalid/old2', 'video/mp4']]);
    // The address goes through to where files are stored, and only as we write it.
    const candidates = route.employeeMediaCandidates({ mediaCandidates: groups[0].media.map((m) => ({ url: m.url, mime_type: m.mimeType })), mediaType: 'image/jpeg' }, '');
    assert.deepEqual(candidates.map((c) => c.remoteUrl), [`chat-file://${id}`, 'https://relay.example.invalid/old2']);
    assert.equal(route.employeeMediaCandidates({ mediaCandidates: [{ url: 'chat-file://../../id-card', mime_type: 'image/jpeg' }] }, '').length, 0);
    assert.equal(route.employeeMediaCandidates({ mediaCandidates: [{ url: 's3://bucket/private-id/1', mime_type: 'image/jpeg' }] }, '').length, 0);
  } finally {
    db.query = saved.query;
  }
});

test('a kept photo is stored for its listing like any other, and nothing is left behind', async () => {
  const sharp = require('sharp');
  const cloud = require('../services/cloudMediaStorageService');
  const ai = require('../services/aiService');
  const jpeg = await sharp({ create: { width: 640, height: 480, channels: 3, background: { r: 90, g: 120, b: 80 } } }).jpeg().toBuffer();
  const saved = { temp: chatFiles.toTempFile, query: db.query, look: ai.classifyWhatsappListingPhoto };
  const before = leftBehind();
  const file = path.join(SPILL_DIR, `${crypto.randomUUID()}.bin`);
  db.query = async () => ({ rows: [] });
  ai.classifyWhatsappListingPhoto = async () => ({ accepted: true, verdict: 'property_photo', scene_type: 'exterior', matches_expected_slot: true, confidence: 0.9, reason: 'land' });
  chatFiles.toTempFile = async () => {
    fs.mkdirSync(SPILL_DIR, { recursive: true });
    fs.writeFileSync(file, jpeg);
    return { filePath: file, mimeType: 'image/jpeg', kind: 'image', bytes: jpeg.length, sha256: crypto.createHash('sha256').update(jpeg).digest('hex') };
  };
  const env = { ...process.env };
  const realFetch = global.fetch;
  Object.assign(process.env, { MEDIA_STORAGE_PROVIDER: 's3', S3_ENDPOINT: 'https://store.example.invalid', S3_BUCKET: 'b', S3_ACCESS_KEY_ID: 'a', S3_SECRET_ACCESS_KEY: 's', S3_PUBLIC_BASE_URL: 'https://media.example.invalid' });
  const put = [];
  global.fetch = async (url, init = {}) => { put.push([init.method || 'GET', String(url)]); return new Response('', { status: 200 }); };
  try {
    assert.equal(cloud.cloudMediaStorageConfigured(), true);
    const stored = await route.storeEmployeeMedia([{ remoteUrl: 'chat-file://00000000-0000-4000-8000-0000000000aa', mimeType: 'image/jpeg', kind: 'image' }], { phone: '256700000490', inboundMessageId: 'm', provider: 'web_bridge' });
    assert.equal(stored.length, 1);
    assert.match(stored[0].url, /^https:\/\/media\.example\.invalid\/whatsapp-employee-intake\/image\//);
    assert.equal(put.filter(([method]) => method === 'PUT').length, 1);
  } finally {
    chatFiles.toTempFile = saved.temp;
    db.query = saved.query;
    ai.classifyWhatsappListingPhoto = saved.look;
    global.fetch = realFetch;
    for (const key of ['MEDIA_STORAGE_PROVIDER', 'S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_PUBLIC_BASE_URL']) { if (env[key] === undefined) delete process.env[key]; else process.env[key] = env[key]; }
  }
  assert.equal(leftBehind(), before);
});

test('the stored copies of an agent\'s photos are found again by the message id in their names', async () => {
  const phone = '256700000802';
  const id = (n) => `false_${phone}@c.us_3EB0C767D26B8A7B00${n}`;
  const at = Date.parse('2026-12-30T18:59:00Z');
  const name = (folder, ms, rest) => `whatsapp-employee-intake/${folder}/${at + ms}-11111111-2222-3333-4444-555555555555-${rest}`;
  const own = (n) => `00000802-${id(n).replace(/[^a-z0-9_-]+/gi, '-')}-1`;
  const keys = [
    name('image', 4000, `${own('01')}.jpg`),
    name('image', 5000, `${own('02')}-ordered-replay-abcdef123456-1.jpg`),
    name('image', 6000, `00000999-false_256700000999-c-us_3EB0C767D26B8A7B0003-1.jpg`),
    name('video', 7000, `${own('04')}.mp4`)
  ];
  const written = [];
  const dbc = { query: async (sql, params = []) => {
    const q = String(sql).replace(/\s+/g, ' ').trim();
    if (/FROM whatsapp_messages m WHERE m\.user_phone = \$1 AND m\.direction = 'inbound'/.test(q) && !/^INSERT/.test(q)) return { rows: ['01', '02', '03', '04'].map((n) => ({ wa_message_id: id(n), user_phone: phone, message_type: 'media', mime_type: n === '04' ? 'video/mp4' : 'image/jpeg', url: `https://relay.example.invalid/${n}` })) };
    if (/^INSERT INTO whatsapp_chat_files/.test(q)) written.push([params[1], params[2], params[3]]);
    return { rows: [] };
  } };
  const asked = [];
  const storage = { listStoredObjects: async ({ prefix, startAfter }) => { asked.push(startAfter); return { keys: keys.filter((key) => key.startsWith(prefix) && key > startAfter), more: false }; }, publicUrlFor: (key) => `https://media.example.invalid/${key}` };
  const found = await chatFiles.findStoredCopies(dbc, { phone, since: '2026-12-30T18:50:00Z', until: '2026-12-30T19:30:00Z' }, { storage });
  assert.deepEqual(found, { ok: true, messages: 4, already: 0, found: 3, not_found: 1 });
  assert.deepEqual(written.map(([source, url, kind]) => [source.slice(-2), url.includes('/video/') ? 'video' : 'image', kind]), [['01', 'image', 'image'], ['02', 'image', 'image'], ['04', 'video', 'video']]);
  assert.ok(asked.every((after) => /\/\d{13}$/.test(after)), 'only what was stored from then on is listed');
  assert.equal((await chatFiles.findStoredCopies(dbc, { phone, since: '2026-12-01T00:00:00Z', until: '2026-12-30T00:00:00Z' }, { storage })).ok, false, 'a week at most');
  assert.match(read('routes/admin.js'), /router\.post\('\/whatsapp\/conversations\/:phone\/find-stored-files'/);
});

test('it starts with the site, and the table is made with it', () => {
  const server = read('server.js');
  assert.match(server, /require\('\.\/services\/chatFileService'\)\.startChatFileKeeper\(db, \{\n\s+isTeamNumber: whatsappRoutes\.isTeamNumber,\n\s+bootDelayMs: staggeredBootDelay\('whatsapp_chat_files'\)/);
  assert.equal(typeof whatsapp.isTeamNumber, 'function');
  assert.equal(whatsapp.isTeamNumber('256700000189'), true);
  const sql = read('db/migrations/322_whatsapp_chat_files.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS whatsapp_chat_files/);
  assert.match(sql, /wa_message_id TEXT NOT NULL UNIQUE/);
});
