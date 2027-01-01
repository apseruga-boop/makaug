'use strict';

/**
 * The files people send us on WhatsApp, kept by us.
 *
 * 1 Jan 2027: a seller's photo and two videos, sent on Tuesday, were wanted on
 * Friday to put his plot up, and WhatsApp's server no longer had them. It
 * keeps a file for some hours only. An approved agent's photos are copied by
 * their posting session; a newcomer's were not, nor anything sent in a chat a
 * person on our team has, nor any voice note. So "we have your photos, no need
 * to send them again" was said of photos that were already gone, and "a person
 * will listen to it" of voice notes nobody could play anywhere on makaug.
 *
 * Each of those files is now copied when it arrives. It can be somebody's ID
 * or a land title, and our bucket is served publicly, so what goes into the
 * bucket is encrypted, each file with its own key, and the keys are only in
 * whatsapp_chat_files. King opens them in the WhatsApp inbox. Staff can play a
 * voice note and nothing else. They are deleted after 90 days.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Readable, pipeline: joinStreams } = require('stream');
const { pipeline } = require('stream/promises');
const { execFile } = require('child_process');
const { promisify } = require('util');

const logger = require('../config/logger');
const { SPILL_DIR, writeResponseBodyToFile, removeSpillFile } = require('../utils/inboundMediaBytes');

const REF_PREFIX = 'chat-file://';
const KEY_PREFIX = 'whatsapp-chat-files';
const KEEP_DAYS = 90;
const MAX_BYTES = { image: 12_000_000, video: 100_000_000, voice: 25_000_000, document: 25_000_000 };
// A file the bridge does not have yet may still come; one from an hour ago will not.
const GONE_AFTER_MS = 60 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const text = (value) => String(value == null ? '' : value).trim();

function keepingIsOn() {
  return text(process.env.WHATSAPP_KEEP_CHAT_FILES).toLowerCase() !== 'off';
}

function storageOf(deps = {}) {
  return deps.storage || require('./cloudMediaStorageService');
}

function refOf(id) {
  return `${REF_PREFIX}${id}`;
}

function idFromRef(value = '') {
  const raw = text(value);
  if (!raw.toLowerCase().startsWith(REF_PREFIX)) return '';
  const id = raw.slice(REF_PREFIX.length).toLowerCase();
  return UUID_RE.test(id) ? id : '';
}

function isRef(value = '') {
  return Boolean(idFromRef(value));
}

function plainMime(value = '') {
  const mime = text(value).split(';')[0].trim().toLowerCase();
  return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mime) ? mime : '';
}

/** What kind of file it is, from its type and how the message was logged. */
function kindOf(mimeType = '', messageType = '') {
  const mime = text(mimeType).toLowerCase();
  const type = text(messageType).toLowerCase();
  if (['voice', 'audio', 'ptt', 'voice_note'].includes(type) || mime.startsWith('audio/') || ['voice', 'ptt', 'audio'].includes(mime)) return 'voice';
  if (mime.startsWith('image/') || mime === 'image' || type === 'image') return 'image';
  if (mime.startsWith('video/') || mime === 'video' || type === 'video') return 'video';
  return 'document';
}

const FALLBACK_MIME = { image: 'image/jpeg', video: 'video/mp4', voice: 'audio/ogg', document: 'application/octet-stream' };

// One at a time, and apart from the posting sessions' own queue
// (whatsappMediaQueue): a newcomer's forty videos never hold up an agent's
// photos. Nothing here is held in memory; files go by way of the disk.
let lastInTurn = Promise.resolve();
function inTurn(job) {
  const done = lastInTurn.then(job, job);
  lastInTurn = done.catch(() => null);
  return done;
}

function wait(ms) {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

/** The bridge's copy, tried again when the connection or the bridge is the trouble. Null when it no longer has it. */
async function download(url, { fetchImpl = global.fetch, attempts = 4, backoffMs = 700 } = {}) {
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, { headers: { Accept: '*/*' } });
      if (response.ok) return response;
      if (response.status === 404 || response.status === 410) return null;
      lastError = new Error(`WhatsApp file download failed (${response.status})`);
      if (![408, 429, 500, 502, 503, 504].includes(response.status)) throw Object.assign(lastError, { final: true });
    } catch (error) {
      if (error.final) throw error;
      lastError = error;
    }
    if (attempt < attempts) await wait(backoffMs * attempt);
  }
  throw lastError || new Error('WhatsApp file download failed');
}

async function rowFor(db, waMessageId) {
  const id = text(waMessageId);
  if (!id) return null;
  const row = (await db.query('SELECT * FROM whatsapp_chat_files WHERE wa_message_id = $1 LIMIT 1', [id])).rows[0];
  return row && row.state ? row : null;
}

/** Encrypted beside the plain file, with a key and a nonce of its own. */
async function encryptFile(filePath) {
  const key = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const hash = crypto.createHash('sha256');
  const out = path.join(SPILL_DIR, `${crypto.randomUUID()}.bin`);
  try {
    await pipeline(
      fs.createReadStream(filePath),
      cipher,
      async function* hashed(source) {
        for await (const chunk of source) {
          hash.update(chunk);
          yield chunk;
        }
      },
      fs.createWriteStream(out)
    );
  } catch (error) {
    await removeSpillFile(out);
    throw error;
  }
  const { size } = await fs.promises.stat(out);
  return { filePath: out, key, iv, tag: cipher.getAuthTag(), sha256: hash.digest('hex'), bytes: size };
}

/**
 * Copy one message's file to our own storage. Says what became of it:
 * kept, gone (WhatsApp no longer has it) or skipped.
 */
async function keepChatFile(db, { waMessageId = '', phone = '', url = '', mimeType = '', messageType = '', sentAt = null } = {}, deps = {}) {
  const messageId = text(waMessageId);
  if (!keepingIsOn()) return { state: 'skipped', reason: 'off' };
  if (!messageId || !/^https:\/\//i.test(text(url))) return { state: 'skipped', reason: 'no_file' };
  const storage = storageOf(deps);
  if (!storage.cloudMediaStorageConfigured()) return { state: 'skipped', reason: 'no_storage' };
  const already = await rowFor(db, messageId);
  if (already && (already.object_ref || already.stored_url || already.state !== 'kept')) return { state: already.state, reason: 'already', id: already.id };

  const kind = kindOf(mimeType, messageType);
  const response = await download(url, deps);
  if (!response) {
    const age = Date.now() - (sentAt ? new Date(sentAt).getTime() || 0 : Date.now());
    if (age < GONE_AFTER_MS) return { state: 'skipped', reason: 'not_there_yet' };
    await db.query(
      `INSERT INTO whatsapp_chat_files (wa_message_id, user_phone, kind, mime_type, state)
       VALUES ($1, $2, $3, $4, 'gone') ON CONFLICT (wa_message_id) DO NOTHING`,
      [messageId, text(phone), kind, plainMime(mimeType) || FALLBACK_MIME[kind]]
    );
    return { state: 'gone' };
  }
  const answered = plainMime(response.headers?.get?.('content-type') || '');
  // A page or an error in place of the file is not the file.
  if (/^(?:text\/html|application\/json)$/.test(answered)) throw new Error(`WhatsApp file download answered with ${answered}`);
  const mime = (answered && answered !== 'application/octet-stream' ? answered : '') || plainMime(mimeType) || FALLBACK_MIME[kind];
  let plain = null;
  let sealed = null;
  try {
    plain = await writeResponseBodyToFile(response, { maxBytes: MAX_BYTES[kind] });
    if (!plain.bytes) throw new Error('WhatsApp file is empty');
    sealed = await encryptFile(plain.filePath);
    const now = new Date();
    const objectKey = `${KEY_PREFIX}/${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}.bin`;
    const stored = await storage.uploadFileToS3({
      filePath: sealed.filePath,
      mimeType: 'application/octet-stream',
      key: objectKey,
      byteLength: sealed.bytes,
      sha256: sealed.sha256
    });
    const row = (await db.query(
      `INSERT INTO whatsapp_chat_files (wa_message_id, user_phone, kind, mime_type, byte_size, sha256, state, object_ref, file_key, file_iv, file_tag)
       VALUES ($1, $2, $3, $4, $5, $6, 'kept', $7, $8, $9, $10)
       ON CONFLICT (wa_message_id) DO NOTHING
       RETURNING id`,
      [messageId, text(phone), kind, mime, plain.bytes, plain.sha256, stored.internalRef, sealed.key, sealed.iv, sealed.tag]
    )).rows[0];
    if (!row) {
      // Copied by the other instance in the same moment: one copy is enough.
      await storage.deleteStoredS3Object(stored.internalRef).catch(() => null);
      return { state: 'kept', reason: 'already' };
    }
    return { state: 'kept', id: row.id, kind, bytes: plain.bytes };
  } finally {
    if (plain?.filePath) await removeSpillFile(plain.filePath);
    if (sealed?.filePath) await removeSpillFile(sealed.filePath);
  }
}

/**
 * Where a posting session put a file it copied, written down beside the
 * message the file came with, so that the chat can still show it later. The
 * message is the one in that chat whose file had this address.
 */
async function rememberStored(db, { phone = '', sourceUrl = '', url = '', mimeType = '', sha256 = '' } = {}) {
  const digits = text(phone).replace(/\D/g, '');
  const source = text(sourceUrl);
  const stored = text(url);
  if (digits.length < 9 || !/^https:\/\//i.test(source) || source === stored) return false;
  if (!/^(?:https:\/\/|s3:\/\/|\/api\/staff\/private-evidence\/)/i.test(stored)) return false;
  const kind = kindOf(mimeType);
  await db.query(
    `INSERT INTO whatsapp_chat_files (wa_message_id, user_phone, kind, mime_type, sha256, state, stored_url)
     SELECT m.wa_message_id, m.user_phone, $4, $5, NULLIF($6, ''), 'kept', $3
       FROM whatsapp_messages m
      WHERE m.user_phone = ANY($1::text[]) AND m.direction = 'inbound'
        AND m.wa_message_id IS NOT NULL AND m.payload->>'mediaUrl' = $2
      ORDER BY m.created_at DESC
      LIMIT 1
     ON CONFLICT (wa_message_id) DO UPDATE
        SET stored_url = EXCLUDED.stored_url, state = 'kept', updated_at = NOW()
      WHERE whatsapp_chat_files.stored_url IS NULL`,
    [[digits, `+${digits}`], source, stored, kind, plainMime(mimeType) || FALLBACK_MIME[kind], text(sha256)]
  );
  return true;
}

// How a posting session names the files it stores (storeEmployeeMediaCandidate):
// <when, in ms>-<uuid>-<last digits of the number>-<message id>-<n>.<type>
const INTAKE_PREFIX = 'whatsapp-employee-intake';
const INTAKE_NAME = /^whatsapp-employee-intake\/[a-z-]+\/(\d{13})-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-(.+)$/;

// The part of a WhatsApp message id that is its own: "false_2567…@c.us_3EB0C767D26B8A7B".
const MESSAGE_MARK = /[A-Za-z0-9]{12,}/g;
const markOf = (id) => ((text(id).split('@').pop().match(MESSAGE_MARK) || []).pop() || '').toUpperCase();

/**
 * The copies of a chat's photos and videos that a posting session stored
 * before we wrote down where (1 Jan 2027: a broker had been told "we have all
 * the photos and videos, so you don't need to send them again", and nothing
 * said which files were his). They are found by the message id in their names
 * and written down beside their messages, so that the inbox and our tools can
 * use them. Nothing is changed or sent.
 */
async function findStoredCopies(db, { phone = '', since = null, until = null } = {}, deps = {}) {
  const storage = storageOf(deps);
  const digits = text(phone).replace(/\D/g, '');
  const from = new Date(since || 0).getTime();
  const to = until ? new Date(until).getTime() : Date.now();
  if (digits.length < 9 || !Number.isFinite(from) || !Number.isFinite(to) || from <= 0 || to <= from || to - from > 7 * 24 * 60 * 60 * 1000) {
    return { ok: false, error: 'A chat number and a start no more than seven days before the end are needed' };
  }
  const messages = (await db.query(
    `SELECT m.wa_message_id, m.user_phone, m.message_type, COALESCE(m.payload->>'mediaType', '') AS mime_type, m.payload->>'mediaUrl' AS url
       FROM whatsapp_messages m
      WHERE m.user_phone = $1 AND m.direction = 'inbound' AND m.wa_message_id IS NOT NULL
        AND m.created_at >= to_timestamp($2::double precision / 1000) AND m.created_at <= to_timestamp($3::double precision / 1000)
        AND m.payload->>'mediaUrl' LIKE 'https://%' AND m.message_type <> 'voice'
      ORDER BY m.created_at
      LIMIT 300`,
    [digits, from, to]
  )).rows;
  const have = await filesForMessages(db, messages.map((message) => message.wa_message_id));
  const wanted = new Map();
  for (const message of messages) {
    if (addressOf(have.get(text(message.wa_message_id)))) continue;
    const mark = markOf(message.wa_message_id);
    if (mark) wanted.set(mark, message);
  }
  const found = [];
  const lookedFor = wanted.size;
  for (const folder of ['image', 'video', 'document']) {
    let after = `${INTAKE_PREFIX}/${folder}/${from}`;
    for (let page = 0; page < 20 && wanted.size; page += 1) {
      const { keys, more } = await storage.listStoredObjects({ prefix: `${INTAKE_PREFIX}/${folder}/`, startAfter: after, ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}) });
      let past = false;
      for (const key of keys) {
        const name = INTAKE_NAME.exec(key);
        if (!name) continue;
        // Stored within hours of arriving, or not by that session.
        if (Number(name[1]) > to + 12 * 60 * 60 * 1000) { past = true; break; }
        if (!name[2].startsWith(`${digits.slice(-8)}-`)) continue;
        const mark = (name[2].match(MESSAGE_MARK) || []).map((part) => part.toUpperCase()).find((part) => wanted.has(part));
        if (!mark) continue;
        const message = wanted.get(mark);
        wanted.delete(mark);
        const url = storage.publicUrlFor(key);
        if (url && await rememberStored(db, { phone: message.user_phone, sourceUrl: message.url, url, mimeType: message.mime_type })) found.push(message.wa_message_id);
      }
      if (past || !more || !keys.length) break;
      after = keys[keys.length - 1];
    }
  }
  return { ok: true, messages: messages.length, already: messages.length - lookedFor, found: found.length, not_found: lookedFor - found.length };
}

/** What we have for these messages, by message id. Never throws: without it, WhatsApp's own copy is used as before. */
async function filesForMessages(db, waMessageIds = []) {
  const ids = [...new Set((Array.isArray(waMessageIds) ? waMessageIds : []).map(text).filter(Boolean))];
  const found = new Map();
  if (!ids.length) return found;
  try {
    const rows = (await db.query(
      `SELECT id::text AS id, wa_message_id, kind, mime_type, byte_size, state, stored_url, (object_ref IS NOT NULL) AS has_copy
         FROM whatsapp_chat_files WHERE wa_message_id = ANY($1::text[])`,
      [ids]
    )).rows;
    for (const row of rows) {
      if (UUID_RE.test(text(row.id)) && ['kept', 'gone', 'deleted'].includes(row.state)) found.set(text(row.wa_message_id), row);
    }
  } catch (error) {
    logger.warn('Kept chat files could not be looked up', { error: error.message || String(error) });
  }
  return found;
}

/** The address our own tools use for a kept file: ours, or where a posting session put it. */
function addressOf(row = null) {
  if (!row || row.state !== 'kept') return '';
  if (row.has_copy) return refOf(row.id);
  return /^https:\/\//i.test(text(row.stored_url)) ? text(row.stored_url) : '';
}

/** A kept file's own bytes, as a stream, decrypted on the way out. */
async function openKept(row, deps = {}) {
  const storage = storageOf(deps);
  const signed = storage.createSignedS3GetUrl(row.object_ref, { expiresSeconds: 300 });
  const response = await (deps.fetchImpl || global.fetch)(signed.url, { redirect: 'error' });
  if (!response.ok || !response.body) {
    throw Object.assign(new Error('Our copy of this file could not be read from storage.'), { status: 502 });
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(row.file_key), Buffer.from(row.file_iv));
  decipher.setAuthTag(Buffer.from(row.file_tag));
  const source = typeof response.body.getReader === 'function' ? Readable.fromWeb(response.body) : response.body;
  // Either end stopping stops the other; the reader sees any error on the way.
  joinStreams(source, decipher, () => {});
  return { stream: decipher, mimeType: row.mime_type, kind: row.kind, bytes: Number(row.byte_size) || 0 };
}

/** A kept file as a temporary file, for the tools that put it on a listing. The caller removes it. */
async function toTempFile(db, ref, deps = {}) {
  const id = idFromRef(ref);
  const row = id ? (await db.query(`SELECT * FROM whatsapp_chat_files WHERE id = $1::uuid AND state = 'kept' AND object_ref IS NOT NULL`, [id])).rows[0] : null;
  if (!row) throw new Error('That file is no longer kept');
  const opened = await openKept(row, deps);
  await fs.promises.mkdir(SPILL_DIR, { recursive: true });
  const filePath = path.join(SPILL_DIR, `${crypto.randomUUID()}.bin`);
  try {
    await pipeline(opened.stream, fs.createWriteStream(filePath));
  } catch (error) {
    await removeSpillFile(filePath);
    throw error;
  }
  return { filePath, mimeType: row.mime_type, kind: row.kind, bytes: Number(row.byte_size) || 0, sha256: row.sha256 || '' };
}

async function openAddress(url, { kind, mimeType }, deps = {}) {
  const raw = text(url);
  if (raw.startsWith('/api/staff/private-evidence/')) {
    const id = raw.slice('/api/staff/private-evidence/'.length);
    const row = UUID_RE.test(id)
      ? (await deps.db.query('SELECT mime_type, content, byte_size FROM private_evidence_files WHERE id = $1::uuid', [id])).rows[0]
      : null;
    return row ? { stream: Readable.from([Buffer.from(row.content)]), mimeType: row.mime_type || mimeType, kind, bytes: Number(row.byte_size) || row.content.length } : null;
  }
  const address = /^s3:\/\//i.test(raw) ? storageOf(deps).createSignedS3GetUrl(raw, { expiresSeconds: 300 }).url : raw;
  if (!/^https:\/\//i.test(address)) return null;
  const response = await download(address, { ...deps, attempts: 2 });
  if (!response || !response.body) return null;
  const answered = plainMime(response.headers?.get?.('content-type') || '');
  if (/^(?:text\/html|application\/json)$/.test(answered)) return null;
  const source = typeof response.body.getReader === 'function' ? Readable.fromWeb(response.body) : response.body;
  return {
    stream: source,
    mimeType: (answered && answered !== 'application/octet-stream' ? answered : '') || mimeType,
    kind,
    bytes: Number(response.headers?.get?.('content-length')) || 0
  };
}

/**
 * The file that came with a message, opened from the best copy there is: ours,
 * the one a posting session stored, the one kept for a former agent, and last
 * WhatsApp's own while it still has it. Null when nobody has it any more.
 */
async function openForMessage(db, message = {}, deps = {}) {
  const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
  const mimeType = plainMime(payload.mediaType || payload.media_type) || '';
  const row = await rowFor(db, message.wa_message_id).catch(() => null);
  const kind = (row && row.kind) || kindOf(payload.mediaType || payload.media_type || '', message.message_type);
  if (row && row.state === 'deleted') return null;
  if (row && row.state === 'kept' && row.object_ref) return openKept(row, deps);
  const withDb = { ...deps, db };
  for (const address of [row && row.stored_url, payload.keptMediaUrl, payload.mediaUrl || payload.media_url]) {
    if (!text(address)) continue;
    const opened = await openAddress(address, { kind, mimeType: (row && row.mime_type) || mimeType || FALLBACK_MIME[kind] }, withDb).catch((error) => {
      logger.warn('A chat file could not be opened from one of its copies', { error: error.message || String(error) });
      return null;
    });
    if (opened) return opened;
  }
  return null;
}

const EXTENSION = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm',
  'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav',
  'application/pdf': 'pdf'
};

const GONE_MESSAGE = 'WhatsApp no longer has this file. If it was for a property, its copy is on the listing. If not, please ask them to send it again.';

function ffmpegPath() {
  try {
    const bin = require('ffmpeg-static');
    if (bin && fs.existsSync(bin)) return bin;
  } catch (_) { /* the system's own, if there is one */ }
  return 'ffmpeg';
}

/** A voice note as MP3, for an older iPhone: WhatsApp's own Ogg sound does not play there. */
async function asMp3(opened, { run = promisify(execFile) } = {}) {
  await fs.promises.mkdir(SPILL_DIR, { recursive: true });
  const from = path.join(SPILL_DIR, `${crypto.randomUUID()}.bin`);
  const to = path.join(SPILL_DIR, `${crypto.randomUUID()}.mp3`);
  try {
    await pipeline(opened.stream, fs.createWriteStream(from));
    await run(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-i', from, '-vn', '-ac', '1', '-b:a', '64k', to], { timeout: 60_000 });
    const bytes = await fs.promises.readFile(to);
    return { stream: Readable.from([bytes]), mimeType: 'audio/mpeg', kind: 'voice', bytes: bytes.length };
  } finally {
    await removeSpillFile(from);
    await removeSpillFile(to);
  }
}

/** Send an opened file to a signed-in member of staff: private, never cached, never indexed. */
async function sendFile(res, file, { message = {}, mp3 = false } = {}) {
  const { privateFileHeaders } = require('./agentIdFileService');
  const opened = mp3 && file.kind === 'voice' && file.mimeType !== 'audio/mpeg' ? await asMp3(file) : file;
  const day = (message.created_at ? new Date(message.created_at) : new Date()).toISOString().slice(0, 10);
  res.set(privateFileHeaders({ mimeType: opened.mimeType, filename: `whatsapp-${opened.kind}-${day}.${EXTENSION[opened.mimeType] || 'bin'}` }));
  if (opened.bytes) res.set('Content-Length', String(opened.bytes));
  res.status(200);
  await pipeline(opened.stream, res);
}

/** What the inbox shows beside a message: the kind of file, and whether there is still one to open. */
function describeForInbox(message = {}, row = null) {
  const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
  const inbound = text(message.direction || 'inbound').toLowerCase() === 'inbound';
  const address = text(payload.mediaUrl || payload.media_url);
  if (!inbound || (!/^https:\/\//i.test(address) && !row)) return null;
  const state = row ? row.state : 'on_whatsapp';
  return { kind: (row && row.kind) || kindOf(payload.mediaType || payload.media_type || '', message.message_type), state, can_open: !['gone', 'deleted'].includes(state) };
}

const LAST9 = (column) => `RIGHT(regexp_replace(COALESCE(${column}, ''), '\\D', '', 'g'), 9)`;

/**
 * Files nobody has copied yet, newest first: a voice note from anyone, and the
 * photos, videos and documents of everybody whose files no posting session
 * copies (not an approved agent), or whose chat a person on our team has.
 */
async function messagesToKeep(db, { hours = 24, limit = 300 } = {}) {
  return (await db.query(
    `WITH posting AS (
       SELECT DISTINCT ${LAST9('n.number')} AS last9
         FROM agents a CROSS JOIN LATERAL (VALUES (a.whatsapp), (a.phone)) AS n(number)
        WHERE a.removed_at IS NULL AND a.status = 'approved'
     )
     SELECT m.wa_message_id, m.user_phone, m.message_type, m.created_at,
            m.payload->>'mediaUrl' AS url, COALESCE(m.payload->>'mediaType', '') AS mime_type
       FROM whatsapp_messages m
       LEFT JOIN whatsapp_conversation_state c ON c.phone = m.user_phone
      WHERE m.created_at > NOW() - make_interval(hours => $1::int)
        AND m.direction = 'inbound'
        AND m.wa_message_id IS NOT NULL
        AND m.payload->>'mediaUrl' LIKE 'https://%'
        AND COALESCE(m.payload->>'keptMediaUrl', '') = ''
        AND NOT EXISTS (SELECT 1 FROM whatsapp_chat_files f WHERE f.wa_message_id = m.wa_message_id)
        AND (m.message_type = 'voice'
          OR c.status IN ('needs_human', 'escalated')
          OR c.ai_mode IN ('off', 'copilot')
          OR ${LAST9('m.user_phone')} NOT IN (SELECT last9 FROM posting))
      ORDER BY m.created_at DESC
      LIMIT $2::int`,
    [Math.max(1, Math.round(hours)), Math.max(1, Math.round(limit))]
  )).rows;
}

/** Copy what is still on WhatsApp's server and nobody has copied: after a restart, and every hour. */
async function keepWhatIsLeft(db, { hours = 24, limit = 300, isTeamNumber = () => false, queue = (job) => job() } = {}, deps = {}) {
  const out = { kept: 0, gone: 0, failed: 0 };
  if (!keepingIsOn() || !storageOf(deps).cloudMediaStorageConfigured()) return out;
  for (const message of await messagesToKeep(db, { hours, limit })) {
    // Our own people post through Agent 007, which copies what they send.
    if (message.message_type !== 'voice' && isTeamNumber(message.user_phone)) continue;
    try {
      const result = await queue(() => keepChatFile(db, {
        waMessageId: message.wa_message_id,
        phone: message.user_phone,
        url: message.url,
        mimeType: message.mime_type,
        messageType: message.message_type,
        sentAt: message.created_at
      }, deps));
      if (result.state === 'kept') out.kept += 1;
      if (result.state === 'gone') out.gone += 1;
    } catch (error) {
      out.failed += 1;
      logger.warn('A chat file could not be kept', { error: error.message || String(error) });
    }
  }
  return out;
}

/** After 90 days the copy is deleted, and its key with it. */
async function deleteOldFiles(db, { days = KEEP_DAYS, limit = 500 } = {}, deps = {}) {
  const storage = storageOf(deps);
  if (!storage.cloudMediaStorageConfigured()) return { deleted: 0, failed: 0 };
  const rows = (await db.query(
    `SELECT id::text AS id, object_ref FROM whatsapp_chat_files
      WHERE state = 'kept' AND object_ref IS NOT NULL AND created_at < NOW() - make_interval(days => $1::int)
      ORDER BY created_at LIMIT $2::int`,
    [Math.max(1, Math.round(days)), Math.max(1, Math.round(limit))]
  )).rows;
  const out = { deleted: 0, failed: 0 };
  for (const row of rows) {
    // Only ever a file of ours.
    if (!new RegExp(`^s3://[^/]+/${KEY_PREFIX}/`).test(text(row.object_ref))) continue;
    try {
      await storage.deleteStoredS3Object(row.object_ref);
      await db.query(
        `UPDATE whatsapp_chat_files
            SET object_ref = NULL, file_key = NULL, file_iv = NULL, file_tag = NULL,
                state = CASE WHEN stored_url IS NULL THEN 'deleted' ELSE state END, updated_at = NOW()
          WHERE id = $1::uuid`,
        [row.id]
      );
      out.deleted += 1;
    } catch (error) {
      out.failed += 1;
      logger.warn('An old chat file could not be deleted', { error: error.message || String(error) });
    }
  }
  return out;
}

/** Started once with the site: what a restart missed is copied, then every hour; old files go once a day. */
function startChatFileKeeper(db, { isTeamNumber = () => false, bootDelayMs = 60_000, everyMs = 60 * 60 * 1000 } = {}) {
  if (!keepingIsOn()) return null;
  let lastDeletion = 0;
  const run = async (hours) => {
    try {
      const result = await keepWhatIsLeft(db, { hours, isTeamNumber, queue: inTurn });
      if (result.kept || result.gone || result.failed) logger.info('WhatsApp chat files kept', result);
      if (Date.now() - lastDeletion > 24 * 60 * 60 * 1000) {
        lastDeletion = Date.now();
        const old = await deleteOldFiles(db);
        if (old.deleted || old.failed) logger.info('Old WhatsApp chat files deleted', old);
      }
    } catch (error) {
      logger.warn('WhatsApp chat files were not looked over', { error: error.message || String(error) });
    }
  };
  const first = setTimeout(() => { run(24); }, bootDelayMs);
  first.unref?.();
  const timer = setInterval(() => { run(6); }, everyMs);
  timer.unref?.();
  return { stop: () => { clearTimeout(first); clearInterval(timer); } };
}

module.exports = {
  GONE_MESSAGE,
  KEEP_DAYS,
  KEY_PREFIX,
  addressOf,
  asMp3,
  deleteOldFiles,
  describeForInbox,
  filesForMessages,
  findStoredCopies,
  idFromRef,
  inTurn,
  isRef,
  keepChatFile,
  keepWhatIsLeft,
  kindOf,
  messagesToKeep,
  openForMessage,
  refOf,
  rememberStored,
  sendFile,
  startChatFileKeeper,
  toTempFile
};
