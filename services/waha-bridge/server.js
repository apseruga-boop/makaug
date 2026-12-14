#!/usr/bin/env node
'use strict';

/**
 * makaug WhatsApp bridge adapter: WAHA (GOWS/whatsmeow) <-> makaug web-bridge API.
 *
 * Replaces the Playwright/WhatsApp-Web transport without touching makaug's
 * conversation logic. makaug keeps talking to its existing web-bridge
 * endpoints; this process translates them to and from WAHA's HTTP API.
 *
 *   inbound   WAHA webhook  -> POST {MAKAUG}/api/whatsapp/web-bridge/inbound
 *   outbound  GET {MAKAUG}/api/whatsapp/web-bridge/outbox -> WAHA send* -> ack
 *   liveness  POST {MAKAUG}/api/whatsapp/web-bridge/heartbeat
 *   media     WAHA media needs an API key; we proxy it behind a signed URL so
 *             makaug can fetch it without holding the key.
 */

const http = require('http');
const tenants = require('./tenants');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { URL } = require('url');
const ffmpegPath = require('ffmpeg-static');

// ---------------------------------------------------------------- config ---

const cfg = {
  port: Number(process.env.PORT || 10000),
  wahaUrl: String(process.env.WAHA_URL || '').replace(/\/+$/, ''),
  wahaApiKey: String(process.env.WAHA_API_KEY || ''),
  wahaSession: String(process.env.WAHA_SESSION || 'default'),
  hookHmacKey: String(process.env.WAHA_HOOK_HMAC_KEY || ''),

  makaugUrl: String(process.env.MAKAUG_BASE_URL || 'https://makaug.com').replace(/\/+$/, ''),
  bridgeToken: String(process.env.WHATSAPP_WEB_BRIDGE_TOKEN || ''),
  clientId: String(process.env.BRIDGE_CLIENT_ID || 'makaug-waha-gows'),
  operatorName: String(process.env.BRIDGE_OPERATOR_NAME || 'WAHA GOWS Bridge'),

  publicUrl: String(process.env.ADAPTER_PUBLIC_URL || '').replace(/\/+$/, ''),
  mediaSecret: String(process.env.ADAPTER_MEDIA_SECRET || process.env.WHATSAPP_WEB_BRIDGE_TOKEN || ''),

  outboxPollMs: clampInt(process.env.OUTBOX_POLL_MS, 2000, 500, 60000),
  outboxLimit: clampInt(process.env.OUTBOX_LIMIT, 5, 1, 20),
  allowedSources: String(process.env.OUTBOX_ALLOWED_SOURCES || 'whatsapp_runtime,whatsapp_missed_call'),
  // Anti-ban: never fire sends back to back. Randomised, never below ~1s.
  sendMinIntervalMs: clampInt(process.env.SEND_MIN_INTERVAL_MS, 3000, 1000, 120000),
  sendJitterMs: clampInt(process.env.SEND_JITTER_MS, 1500, 0, 60000),

  heartbeatMs: clampInt(process.env.HEARTBEAT_MS, 30000, 5000, 300000),

  // A session stuck in STARTING or FAILED is restarted after this long, then
  // at most this often (restart.js). makaug's session only: the Neondaku child
  // leaves its own alone. AUTO_RESTART_STUCK_SESSION=off turns it off.
  autoRestart: !process.env.BRIDGE_IS_CHILD
    && !/^(?:off|false|0|no)$/i.test(String(process.env.AUTO_RESTART_STUCK_SESSION || '').trim()),
  autoRestartAfterMs: clampInt(process.env.AUTO_RESTART_AFTER_MS, 15 * 60 * 1000, 1000, 6 * 60 * 60 * 1000),
  autoRestartEveryMs: clampInt(process.env.AUTO_RESTART_EVERY_MS, 60 * 60 * 1000, 1000, 24 * 60 * 60 * 1000),
};

// DRY_RUN used to make this service accept messages and silently drop them
// while still reporting healthy. That is exactly the failure mode that is
// impossible to debug from the outside, so the flag is gone: if the service is
// up, it delivers. A leftover DRY_RUN env var is ignored. Use `npm test` for a
// no-network dry run.
if (process.env.DRY_RUN) {
  console.warn('NOTE: DRY_RUN is set but no longer supported — it is ignored. Remove it from the environment.');
}

function clampInt(raw, dflt, min, max) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function log(...args) {
  console.log(new Date().toISOString(), '[waha-bridge]', ...args);
}

const missing = ['wahaUrl', 'wahaApiKey', 'bridgeToken'].filter((k) => !cfg[k]);
if (missing.length) {
  console.error(`FATAL: missing required env: ${missing.join(', ')}`);
  process.exit(1);
}

// ------------------------------------------------------------- utilities ---

const { hasDeviceSuffix, toChatId, toPhone } = require('./jid');
const calls = require('./calls');
const { createSessionRestarter } = require('./restart');

function sign(value) {
  return crypto.createHmac('sha256', cfg.mediaSecret || 'unset').update(String(value)).digest('hex').slice(0, 32);
}

function timingSafeEqualStr(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return ba.length === bb.length && ba.length > 0 && crypto.timingSafeEqual(ba, bb);
}

async function readBody(req, limitBytes = 25 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limitBytes) throw Object.assign(new Error('payload_too_large'), { statusCode: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function json(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length });
  res.end(body);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------ waha calls ---

async function waha(path, { method = 'GET', body, timeoutMs = 45000, base = cfg.wahaUrl, apiKey = cfg.wahaApiKey } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        'X-Api-Key': apiKey,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: ac.signal,
    });
    const text = await res.text();
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
    if (!res.ok) {
      const err = new Error(`WAHA ${method} ${path} -> ${res.status}: ${String(text).slice(0, 300)}`);
      err.statusCode = res.status;
      // Render's own 502/503 page while makaug-waha restarts or is swapped for
      // a new version: the request never reached WAHA, which always answers in
      // JSON. 8 Dec 2026, 04:49 UTC: two messages (Arthur's Agent 007 menu, the
      // lead desk report) were reported "may have been delivered" and dropped.
      if ((res.status === 502 || res.status === 503) && /^\s*<(?:!doctype|html)/i.test(String(text))) err.gatewayPage = true;
      throw err;
    }
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * LID -> phone number.
 *
 * WhatsApp increasingly addresses contacts by an opaque LID
 * (`95365487423704@lid`) rather than a phone number. The digits in a LID are
 * NOT a phone number — treating them as one routes replies to a contact that
 * does not exist. Two reliable sources, in order of cost:
 *   1. `_data.Info.SenderAlt` — already in the payload, no round trip.
 *   2. `GET /api/{session}/lids/{lid}` -> { pn } — WAHA's mapping table.
 */
const lidCache = new Map();

async function resolveLidToPhone(lid) {
  const key = String(lid || '');
  if (!key.endsWith('@lid')) return '';
  if (lidCache.has(key)) return lidCache.get(key);
  try {
    const res = await waha(`/api/${encodeURIComponent(cfg.wahaSession)}/lids/${encodeURIComponent(key)}`, { timeoutMs: 10000 });
    const pn = toPhone(res?.pn || '');
    if (pn) lidCache.set(key, pn);
    return pn;
  } catch (err) {
    log('lid lookup failed for', key, err.message);
    return '';
  }
}

/** Real phone (digits) for an inbound message, or a group id unchanged. */
async function senderAddress(p) {
  const from = String(p?.from || '');
  if (from.endsWith('@g.us')) return from; // groups keep their id

  // 1. SenderAlt carries the real JID when addressing is LID-based.
  const altRaw = String(p?._data?.Info?.SenderAlt || '');
  const alt = toPhone(altRaw);
  if (alt) {
    if (hasDeviceSuffix(altRaw)) log('inbound from a linked device:', altRaw, '-> phone', alt);
    return alt;
  }

  // 2. Fall back to WAHA's LID mapping table.
  if (from.endsWith('@lid')) {
    const mapped = await resolveLidToPhone(from);
    if (mapped) return mapped;
    log('WARN unresolved LID, using raw id:', from);
    return from; // keep the @lid form rather than inventing a fake number
  }

  return toPhone(from);
}

// The number this session is linked to, so a caller is never taken for us.
let ownNumber = '';

async function wahaSessionStatus() {
  try {
    const s = await waha(`/api/sessions/${encodeURIComponent(cfg.wahaSession)}`);
    const me = toPhone(s?.me?.id || '');
    if (me) ownNumber = me;
    return String(s?.status || 'UNKNOWN');
  } catch (err) {
    if (err.statusCode === 404) return 'NOT_FOUND';
    return `ERROR:${err.message.slice(0, 80)}`;
  }
}

/**
 * WAHA's own version, asked once an hour. 8 Dec 2026: WhatsApp stopped
 * accepting the WAHA we ran (gows-2026.8.2, released 1 Sep) and the bot was
 * down for 5 h 25 min; nothing anywhere said how old it was. makaug compares
 * this with the newest release and asks for the update in time.
 */
let wahaVersionInfo = null;
let wahaVersionNextTry = 0;

async function wahaVersion() {
  if (Date.now() < wahaVersionNextTry) return wahaVersionInfo;
  wahaVersionNextTry = Date.now() + 5 * 60 * 1000; // a failed ask waits five minutes
  for (const p of ['/api/server/version', '/api/version']) {
    try {
      const v = await waha(p, { timeoutMs: 10000 });
      if (v && typeof v === 'object' && v.version) {
        wahaVersionInfo = {
          version: String(v.version).slice(0, 40),
          engine: v.engine ? String(v.engine).slice(0, 20) : null,
          tier: v.tier ? String(v.tier).slice(0, 20) : null,
        };
        wahaVersionNextTry = Date.now() + 60 * 60 * 1000;
        break;
      }
    } catch (err) {
      if (err.statusCode !== 404) break; // WAHA is down: try again later
    }
  }
  return wahaVersionInfo;
}

// ---------------------------------------------------------- makaug calls ---

/**
 * Link health to makaug. `status: WORKING` on the WAHA side says nothing about
 * whether this service can actually talk to makaug — a wrong bridge token fails
 * silently inside the heartbeat. These three values make that visible on
 * /health instead of only in the log stream.
 */
const link = { lastOkAt: 0, lastErrAt: 0, lastError: null, lastStatus: null };

async function makaug(path, { method = 'GET', body, timeoutMs = 30000 } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${cfg.makaugUrl}${path}`, {
      method,
      headers: {
        'x-whatsapp-web-bridge-token': cfg.bridgeToken,
        'x-whatsapp-web-bridge-client': cfg.clientId,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: ac.signal,
    });
    const text = await res.text();
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
    link.lastStatus = res.status;
    if (!res.ok) {
      const err = new Error(`makaug ${method} ${path} -> ${res.status}: ${String(text).slice(0, 300)}`);
      err.statusCode = res.status;
      link.lastErrAt = Date.now();
      link.lastError = err.message.slice(0, 200);
      throw err;
    }
    link.lastOkAt = Date.now();
    link.lastError = null;
    return parsed;
  } catch (err) {
    if (!err.statusCode) {
      link.lastErrAt = Date.now();
      link.lastError = String(err.message || err).slice(0, 200);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * True when the bridge token has been given a real value. Compares against the
 * placeholder shipped in the deploy template; never exposes the value itself.
 */
function bridgeTokenConfigured() {
  const t = cfg.bridgeToken;
  if (!t) return false;
  if (/^PLACEHOLDER/i.test(t)) return false;
  if (/^(changeme|replace_me|todo|xxx+)$/i.test(t)) return false;
  return true;
}

// ------------------------------------------------------------ media proxy --

/**
 * WAHA serves media from /api/files/... behind the API key. makaug must not
 * hold that key, so we hand it a signed URL on this service and stream the
 * bytes through.
 */
/**
 * WhatsApp's own declared MIME, corrected for containers that are commonly
 * mislabelled. WAHA's static file server answers an .mp4 with
 * `Content-Type: application/mp4`, and makaug re-checks the content-type of
 * what it downloads against an allow-list that holds `video/mp4` — so a video
 * that passed every earlier check was rejected at the download step.
 */
const MIME_CORRECTIONS = new Map([
  ['application/mp4', 'video/mp4'],
  ['application/x-mpegurl', 'video/mp4'],
  ['audio/mp4', 'audio/mp4'],
  ['application/pdf', 'application/pdf'],
]);

function normalizeMime(raw) {
  const mime = String(raw || '').split(';')[0].trim().toLowerCase();
  if (!mime) return '';
  return MIME_CORRECTIONS.get(mime) || mime;
}

function proxiedMediaUrl(wahaMediaUrl, mime = '') {
  if (!wahaMediaUrl) return '';
  let pathPart = '';
  try {
    pathPart = new URL(wahaMediaUrl).pathname;
  } catch {
    pathPart = String(wahaMediaUrl).startsWith('/') ? String(wahaMediaUrl) : '';
  }
  if (!pathPart.startsWith('/api/files/')) return '';
  if (!cfg.publicUrl) return '';
  const p = Buffer.from(pathPart, 'utf8').toString('base64url');
  // Carry the declared MIME in the signed URL so the bytes are served as the
  // type we told makaug to expect, instead of whatever WAHA's file server
  // guesses. Signed together with the path so neither can be swapped.
  const m = mime ? Buffer.from(mime, 'utf8').toString('base64url') : '';
  const sig = sign(m ? `${p}.${m}` : p);
  return `${cfg.publicUrl}/media?p=${p}${m ? `&m=${m}` : ''}&s=${sig}`;
}

async function handleMediaProxy(req, res, url) {
  const p = url.searchParams.get('p') || '';
  const m = url.searchParams.get('m') || '';
  const s = url.searchParams.get('s') || '';
  if (!p || !timingSafeEqualStr(s, sign(m ? `${p}.${m}` : p))) {
    return json(res, 403, { ok: false, error: 'bad_signature' });
  }

  let declaredMime = '';
  if (m) {
    try { declaredMime = normalizeMime(Buffer.from(m, 'base64url').toString('utf8')); } catch { declaredMime = ''; }
  }

  let pathPart;
  try {
    pathPart = Buffer.from(p, 'base64url').toString('utf8');
  } catch {
    return json(res, 400, { ok: false, error: 'bad_path' });
  }
  if (!pathPart.startsWith('/api/files/') || pathPart.includes('..')) {
    return json(res, 400, { ok: false, error: 'bad_path' });
  }

  const upstream = await fetch(`${cfg.wahaUrl}${pathPart}`, { headers: { 'X-Api-Key': cfg.wahaApiKey } });
  if (!upstream.ok || !upstream.body) {
    return json(res, upstream.status || 502, { ok: false, error: 'media_unavailable' });
  }
  res.writeHead(200, {
    'Content-Type': declaredMime || normalizeMime(upstream.headers.get('content-type')) || 'application/octet-stream',
    ...(upstream.headers.get('content-length') ? { 'Content-Length': upstream.headers.get('content-length') } : {}),
    'Cache-Control': 'private, max-age=900',
  });
  const reader = upstream.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    res.write(Buffer.from(value));
  }
  res.end();
}

// ------------------------------------------------------- inbound (webhook) --

/**
 * Exactly-once delivery.
 *
 * WAHA delivers the same event more than once — a global webhook and a session
 * webhook both firing, or a retry. Observed in production at 2-9ms apart.
 *
 * Processing a message twice does not just duplicate a reply. The second copy
 * arrives after the first has already advanced the conversation, so makaug
 * answers a question the user has moved past ("Reply with one of the agent
 * numbers shown" straight after it accepted that very number), or finds the
 * flow already closed and restarts the customer menu. To a person it looks
 * like the bot is talking over them.
 *
 * The id is recorded synchronously, before any await, so two deliveries racing
 * in the same tick cannot both pass.
 */
const SEEN_TTL_MS = 10 * 60 * 1000;
// A claim is only a lease. If the work dies without settling, the lease lapses
// and WAHA's retry is allowed through rather than being mistaken for a copy.
const INFLIGHT_LEASE_MS = 2 * 60 * 1000;
const SEEN_MAX = 5000;
const seenMessages = new Map();
let duplicateCount = 0;
let lostCount = 0;
// Messages whose file never came, that makaug was told about (missingMediaKindOf).
let mediaMissingCount = 0;

function messageKey(payload) {
  return String(payload?.id || '')
    || `${payload?.from || ''}|${payload?.timestamp || ''}|${crypto.createHash('sha1').update(String(payload?.body || '')).digest('hex').slice(0, 16)}`;
}

/**
 * Claim a message, or report it as already taken.
 *
 * The first version of this marked an id as seen and never looked back, which
 * turned double-delivery into silent loss: if forwarding then failed for any
 * reason, the id was already burned, so WAHA's retry was dismissed as a
 * duplicate and the message was gone for good. A forwarded album of eight
 * photos arrived in a burst and only two reached makaug.
 *
 * So a claim is provisional. It is confirmed only once the message has actually
 * reached makaug, and released if it did not.
 */
function claimMessage(payload) {
  const id = messageKey(payload);
  const now = Date.now();

  if (seenMessages.size >= SEEN_MAX) {
    for (const [k, entry] of seenMessages) {
      if (entry.expiry <= now) seenMessages.delete(k);
    }
    while (seenMessages.size >= SEEN_MAX) {
      seenMessages.delete(seenMessages.keys().next().value);
    }
  }

  const entry = seenMessages.get(id);
  if (entry && entry.expiry > now) {
    duplicateCount += 1;
    return { claimed: false, id, state: entry.state };
  }
  seenMessages.set(id, { state: 'inflight', expiry: now + INFLIGHT_LEASE_MS });
  return { claimed: true, id, state: 'inflight' };
}

/** Delivered: hold the id long enough to shrug off WAHA's second copy. */
function confirmMessage(id) {
  seenMessages.set(id, { state: 'done', expiry: Date.now() + SEEN_TTL_MS });
}

/** Not delivered: let a retry have another go rather than losing the message. */
function releaseMessage(id, reason) {
  seenMessages.delete(id);
  lostCount += 1;
  log('WARN message NOT delivered, claim released for retry id=', id, '-', reason);
}

/** WAHA signs the raw body with HMAC-SHA512 when WHATSAPP_HOOK_HMAC_KEY is set. */
function hmacValid(rawBody, headerValue) {
  if (!cfg.hookHmacKey) return true; // not configured: accept
  const expected = crypto.createHmac('sha512', cfg.hookHmacKey).update(rawBody).digest('hex');
  return timingSafeEqualStr(expected, String(headerValue || '').trim());
}

/**
 * A still frame for a video message.
 *
 * Agents forward listing videos with the details burned into the picture and no
 * WhatsApp caption, so the only description that exists is inside the frame.
 * Vision models cannot read a video, but WhatsApp embeds a JPEG thumbnail of
 * the first frame in every video message — the overlay text is in it. GOWS
 * surfaces the raw whatsmeow message under `_data`, where the field spelling
 * has varied between versions, so probe the known shapes rather than assume.
 */
const THUMBNAIL_PATHS = [
  (p) => p?._data?.Message?.videoMessage?.JPEGThumbnail,
  (p) => p?._data?.Message?.videoMessage?.jpegThumbnail,
  (p) => p?._data?.message?.videoMessage?.jpegThumbnail,
  (p) => p?._data?.Message?.imageMessage?.JPEGThumbnail,
  (p) => p?._data?.Message?.imageMessage?.jpegThumbnail,
  (p) => p?._data?.Info?.JPEGThumbnail,
  (p) => p?.media?.thumbnail,
  (p) => p?.thumbnail,
];

/** base64 JPEG of the first frame as a data URL, or '' when unavailable. */
/**
 * Pixel size of a JPEG, read from its SOF marker. No dependency, and it is the
 * only honest way to say whether burned-in caption text stands any chance of
 * being readable: byte size says nothing, because a heavily compressed large
 * frame and a crisp tiny one can weigh the same.
 */
function jpegDimensions(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i < buf.length - 9) {
    if (buf[i] !== 0xff) { i += 1; continue; }
    const marker = buf[i + 1];
    // SOF0..SOF15, excluding the non-frame markers DHT(c4) DAC(c8) DNL(cc)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2) return null;
    i += 2 + len;
  }
  return null;
}

/**
 * Smallest frame worth sending to a vision model. WhatsApp's embedded
 * thumbnail is often around 100px on its longest edge, where five lines of
 * overlay text are a few pixels tall and unreadable. Sending one anyway buys a
 * confidently wrong answer and a wasted call, so below this the frame is
 * reported as unusable instead.
 */
const POSTER_MIN_EDGE = 240;

function videoPosterDataUrl(payload) {
  for (const read of THUMBNAIL_PATHS) {
    let raw;
    try { raw = read(payload); } catch { continue; }
    if (!raw) continue;
    let b64 = '';
    if (typeof raw === 'string') b64 = raw;
    else if (Array.isArray(raw)) b64 = Buffer.from(raw).toString('base64');
    else if (raw?.type === 'Buffer' && Array.isArray(raw.data)) b64 = Buffer.from(raw.data).toString('base64');
    if (!b64) continue;
    b64 = b64.replace(/^data:[^,]+,/, '');
    // A frame worth reading is never a handful of bytes.
    if (b64.length < 512) continue;
    const bytes = Buffer.from(b64, 'base64');
    const dim = jpegDimensions(bytes);
    return {
      dataUrl: `data:image/jpeg;base64,${b64}`,
      width: dim?.width || 0,
      height: dim?.height || 0,
      bytes: bytes.length,
      readable: Boolean(dim) && Math.max(dim.width, dim.height) >= POSTER_MIN_EDGE,
    };
  }
  return null;
}

/**
 * A readable still decoded from the video itself.
 *
 * WhatsApp's embedded thumbnail measured 41x72 on real traffic — the burned-in
 * caption is about two pixels tall there, so no amount of model quality
 * recovers it. The only frame worth reading is one decoded from the video, so
 * the bytes are pulled from WAHA and ffmpeg is asked for a single frame.
 *
 * Deliberately bounded: this runs inside a webhook on a 512MB instance, so the
 * download is capped, ffmpeg is given a deadline, and every failure falls back
 * to "no frame" rather than holding up the message. Duplicate deliveries are
 * already suppressed upstream, so a WAHA retry during a slow decode is safe.
 */
const FRAME_MAX_VIDEO_BYTES = clampInt(process.env.FRAME_MAX_VIDEO_BYTES, 80 * 1024 * 1024, 1024 * 1024, 400 * 1024 * 1024);
const FRAME_TIMEOUT_MS = clampInt(process.env.FRAME_TIMEOUT_MS, 20000, 3000, 60000);
const FRAME_SEEK_SECONDS = String(process.env.FRAME_SEEK_SECONDS || '1');

/**
 * Does the bundled ffmpeg actually run on this machine?
 *
 * The npm package ships a prebuilt binary, which can be missing, the wrong
 * architecture, or not executable on a given host. Without this the first sign
 * of trouble would be a listing video quietly failing to yield a frame, so the
 * check runs at boot and the answer sits on /health.
 */
let ffmpegVersion = 'unchecked';

async function checkFfmpeg() {
  if (!ffmpegPath) { ffmpegVersion = 'unavailable: no binary path'; return; }
  try {
    const out = await runFfmpeg(['-version'], 10000);
    const first = String(out).split('\n')[0] || '';
    ffmpegVersion = (first.match(/ffmpeg version (\S+)/) || [, first.slice(0, 40)])[1];
    log('ffmpeg ready:', ffmpegVersion);
  } catch (err) {
    ffmpegVersion = `unavailable: ${String(err.message || err).slice(0, 80)}`;
    log('WARN ffmpeg cannot run here — captionless listing videos will not yield a frame:', ffmpegVersion);
  }
}

function runFfmpeg(args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(
      ffmpegPath,
      args,
      { timeout: timeoutMs, maxBuffer: 48 * 1024 * 1024, encoding: 'buffer', killSignal: 'SIGKILL' },
      (err, stdout) => {
        if (err && (!stdout || !stdout.length)) return reject(err);
        resolve(stdout);
      },
    );
  });
}

async function decodeVideoFrame(wahaMediaUrl) {
  if (!ffmpegPath) { log('WARN ffmpeg binary unavailable; cannot decode a video frame'); return null; }

  let pathPart = '';
  try { pathPart = new URL(wahaMediaUrl).pathname; } catch { pathPart = String(wahaMediaUrl || ''); }
  if (!pathPart.startsWith('/api/files/')) return null;

  const tmp = path.join(os.tmpdir(), `frame-${crypto.randomUUID()}.mp4`);
  const started = Date.now();
  try {
    const res = await fetch(`${cfg.wahaUrl}${pathPart}`, { headers: { 'X-Api-Key': cfg.wahaApiKey } });
    if (!res.ok) { log('frame: video fetch failed', res.status); return null; }

    const declared = Number(res.headers.get('content-length') || 0);
    if (declared && declared > FRAME_MAX_VIDEO_BYTES) {
      log(`frame: video too large to decode (${Math.round(declared / 1048576)}MB)`);
      return null;
    }

    const bytes = Buffer.from(await res.arrayBuffer());
    if (!bytes.length || bytes.length > FRAME_MAX_VIDEO_BYTES) {
      log(`frame: video too large to decode (${Math.round(bytes.length / 1048576)}MB)`);
      return null;
    }
    await fs.promises.writeFile(tmp, bytes);

    const spent = Date.now() - started;
    const budget = Math.max(3000, FRAME_TIMEOUT_MS - spent);
    let jpeg;
    try {
      // Seek a second in: the very first frame is often a fade or a black lead-in.
      jpeg = await runFfmpeg(
        ['-nostdin', '-loglevel', 'error', '-ss', FRAME_SEEK_SECONDS, '-i', tmp,
          '-frames:v', '1', '-vf', "scale='min(1280,iw)':-2", '-q:v', '3', '-f', 'mjpeg', 'pipe:1'],
        budget,
      );
    } catch {
      jpeg = null;
    }
    if (!jpeg || jpeg.length < 512) {
      // Shorter than the seek point — take the opening frame instead.
      try {
        jpeg = await runFfmpeg(
          ['-nostdin', '-loglevel', 'error', '-i', tmp,
            '-frames:v', '1', '-vf', "scale='min(1280,iw)':-2", '-q:v', '3', '-f', 'mjpeg', 'pipe:1'],
          Math.max(3000, FRAME_TIMEOUT_MS - (Date.now() - started)),
        );
      } catch (err) {
        log('frame: ffmpeg failed', String(err.message || err).slice(0, 160));
        return null;
      }
    }
    if (!jpeg || jpeg.length < 512 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
      log('frame: ffmpeg produced no usable image');
      return null;
    }

    const dim = jpegDimensions(jpeg);
    return {
      dataUrl: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
      width: dim?.width || 0,
      height: dim?.height || 0,
      bytes: jpeg.length,
      readable: Boolean(dim) && Math.max(dim.width, dim.height) >= POSTER_MIN_EDGE,
      source: 'decoded_video_frame',
    };
  } catch (err) {
    log('frame: decode error', String(err.message || err).slice(0, 160));
    return null;
  } finally {
    fs.promises.unlink(tmp).catch(() => {});
  }
}

/** A WAHA error, which may be an object, as one short line for the log. */
function shortError(err) {
  if (!err) return '';
  if (typeof err === 'string') return err.slice(0, 160);
  try { return JSON.stringify(err).slice(0, 160); } catch (_) { return String(err).slice(0, 160); }
}

// The kinds of WhatsApp message that carry a file, as GOWS names them in the
// raw message. A sticker is not something anybody needs to send again.
const RAW_MEDIA_KINDS = [
  ['imageMessage', 'image'],
  ['videoMessage', 'video'],
  ['ptvMessage', 'video'],
  ['audioMessage', 'audio'],
  ['documentMessage', 'document'],
  ['documentWithCaptionMessage', 'document'],
];

/**
 * The kind of file a message was meant to carry when its file did not come:
 * 'image', 'video', 'audio', 'document' or 'unknown'; '' when none was meant to.
 *
 * 5 Dec 2026. WAHA could not fetch the file of some photos and voice notes
 * ("didn't find any attachments in message"). They came here with no file and
 * often no words, makaug refused them as empty, and the sender was never told:
 * twelve were lost from 28 Nov, eight of them adverts Ronald forwarded. makaug
 * is now told a file was meant to come (media_missing), and asks for it again.
 */
function missingMediaKindOf(payload, mediaUrl = '') {
  if (mediaUrl) return '';
  const raw = payload?._data?.Message || payload?._data?.message || {};
  if (raw && raw.stickerMessage) return '';
  const mime = normalizeMime(payload?.media?.mimetype);
  if (mime) {
    const kind = mediaTypeOf(payload, mime);
    return kind === 'text' ? 'unknown' : kind;
  }
  const rawKind = RAW_MEDIA_KINDS.find(([key]) => raw && raw[key]);
  if (rawKind) return rawKind[1];
  return payload?.hasMedia === true ? 'unknown' : '';
}

function mediaTypeOf(payload, correctedMime = '') {
  // Use the corrected MIME so a container mislabelled as application/mp4 is
  // still classified as a video rather than a document.
  const mime = correctedMime || normalizeMime(payload?.media?.mimetype);
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime) return 'document';
  return 'text';
}

let lastInboundAt = 0;
let inboundCount = 0;
// Times makaug was too slow to take a message and this service tried again
// rather than waiting for WhatsApp to redeliver it.
let inboundHandoverRetries = 0;
// Messages with nothing to hand over (no words, no file, no place): an album's
// opening message, a sticker, an edit or a deletion. See forwardInbound.
let emptySkippedCount = 0;
const emptySkippedKinds = {};

/** What a message is, as GOWS names it in the raw message: 'albumMessage', 'stickerMessage', … */
function rawMessageKind(payload) {
  const raw = payload?._data?.Message || payload?._data?.message || {};
  const keys = raw && typeof raw === 'object' ? Object.keys(raw).filter((key) => key !== 'messageContextInfo') : [];
  return keys[0] || '';
}

async function handleWahaEvent(evt) {
  const event = String(evt?.event || '');

  if (event === 'session.status') {
    const status = String(evt?.payload?.status || 'unknown');
    log('session.status ->', status);
    sessionStatusCache = status;
    return { handled: true, kind: 'session.status', status };
  }

  // A call, should the webhook ever carry one: the same tracker as the websocket,
  // so a call heard both ways is told to makaug once.
  if (calls.isCallEvent(event)) {
    if (!callEventsOn) return { handled: false, kind: 'call_events_off' };
    return { ...callTracker.onEvent(event, evt.payload || {}), kind: event };
  }

  if (event !== 'message') return { handled: false, kind: event || 'unknown' };

  const p = evt.payload || {};
  if (p.fromMe === true) return { handled: false, kind: 'own_message' };

  const from = String(p.from || '');
  // Ignore status broadcasts and newsletters; groups are allowed through.
  if (from.endsWith('@broadcast') || from.endsWith('@newsletter')) {
    return { handled: false, kind: 'broadcast' };
  }

  // Claimed before any await, so a racing second copy cannot slip past. The
  // claim is provisional and is settled at the end, one way or the other.
  const claim = claimMessage(p);
  if (!claim.claimed) {
    log('duplicate delivery ignored id=', p.id);
    return { handled: false, kind: 'duplicate' };
  }

  try {
    return await forwardInbound(p, evt, claim.id);
  } catch (err) {
    releaseMessage(claim.id, String(err.message || err).slice(0, 160));
    throw err;
  }
}

/**
 * Hand the message to makaug, and keep trying for a short while.
 *
 * 28 Sep 2026, 06:30. Arthur wrote "Hello" and waited six minutes. WAHA had it
 * here on time — the log shows his message id at 05:30:31 — but makaug's
 * database pool was exhausted (three of its schedulers reported POOL_TIMEOUT in
 * the same second) and it could not answer inside the 30-second budget.
 *
 * One failed handover used to end the attempt. The claim was released and this
 * service then sat and waited for WhatsApp to deliver another copy, which is
 * not a schedule anyone controls. Meanwhile every copy that did arrive inside
 * the two-minute claim lease was thrown away as a duplicate. That loop is what
 * turned a half-minute stall into six minutes; once makaug recovered, the reply
 * itself took 905ms.
 *
 * So the retry belongs here, where the message is already in hand. A stall on
 * the far side costs seconds now, not minutes.
 *
 * A refusal is different from a stall: 4xx means makaug understood and said no,
 * and repeating it would only be rude.
 */
const INBOUND_HANDOVER_ATTEMPTS = clampInt(process.env.INBOUND_HANDOVER_ATTEMPTS, 4, 1, 10);
const INBOUND_HANDOVER_BACKOFF_MS = clampInt(process.env.INBOUND_HANDOVER_BACKOFF_MS, 1500, 100, 30000);
// Retrying must finish well inside the claim lease. If it ran past it, the
// claim would lapse while this attempt was still in flight, WhatsApp's next
// copy would be claimed as new, and the person would be answered twice.
const INBOUND_HANDOVER_BUDGET_MS = Math.floor(INFLIGHT_LEASE_MS * 0.6);

async function forwardInboundWithRetry(body, messageId) {
  const deadline = Date.now() + INBOUND_HANDOVER_BUDGET_MS;
  let lastError = null;
  for (let attempt = 1; attempt <= INBOUND_HANDOVER_ATTEMPTS; attempt += 1) {
    const left = deadline - Date.now();
    if (attempt > 1 && left <= 0) break;
    try {
      return await makaug('/api/whatsapp/web-bridge/inbound', {
        method: 'POST',
        body,
        ...(attempt > 1 ? { timeoutMs: Math.max(5000, Math.min(30000, left)) } : {})
      });
    } catch (err) {
      const status = Number(err.statusCode || 0);
      const worthRetrying = !status || status === 408 || status === 429 || status >= 500;
      lastError = err;
      if (!worthRetrying || attempt === INBOUND_HANDOVER_ATTEMPTS) throw err;
      const wait = INBOUND_HANDOVER_BACKOFF_MS * attempt;
      if (Date.now() + wait >= deadline) throw err;
      log(`inbound handover attempt ${attempt}/${INBOUND_HANDOVER_ATTEMPTS} failed for id=${messageId}; retrying in ${wait}ms -`,
        String(err.message || err).slice(0, 140));
      inboundHandoverRetries += 1;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  throw lastError || new Error('inbound handover failed');
}

/** Everything from here on can fail; the caller settles the claim. */
async function forwardInbound(p, evt, claimId) {
  const from = String(p.from || '');
  const phone = await senderAddress(p);
  if (!phone) {
    releaseMessage(claimId, 'no resolvable sender');
    return { handled: false, kind: 'no_sender' };
  }

  const wahaMedia = p.hasMedia && p.media?.url ? p.media.url : '';
  const mediaMime = wahaMedia ? normalizeMime(p.media?.mimetype) : '';
  // The URL carries the same MIME we declare below, so the type makaug is told
  // to expect and the type it actually downloads cannot drift apart.
  const mediaUrl = wahaMedia ? proxiedMediaUrl(wahaMedia, mediaMime) : '';
  const mediaType = wahaMedia ? mediaTypeOf(p, mediaMime) : 'text';

  if (wahaMedia && !mediaMime) {
    log('WARN media has no mimetype; makaug will reject the upload. id=', p.id);
  }

  const captioned = Boolean(String(p.body || '').trim());
  let poster = mediaType === 'video' ? videoPosterDataUrl(p) : null;

  // Only decode when a frame is actually needed and the embedded thumbnail
  // cannot do the job: an agent who wrote a caption has already told us what
  // the property is, so there is nothing to read off the picture.
  if (mediaType === 'video' && !captioned && !poster?.readable) {
    const decoded = await decodeVideoFrame(wahaMedia);
    if (decoded?.readable) poster = decoded;
    else if (decoded && !poster) poster = decoded;
  }

  if (mediaType === 'video') {
    log(
      'video poster frame',
      poster
        ? `${poster.width}x${poster.height} ${Math.round(poster.bytes / 1024)}KB ${poster.readable ? 'READABLE' : 'TOO SMALL TO READ TEXT'} via ${poster.source || 'embedded_thumbnail'}`
        : 'NOT AVAILABLE',
      captioned ? '(has caption)' : '(no caption — poster is the only description)',
    );
  }

  if (wahaMedia && !mediaUrl) {
    log('WARN media present but no proxy url (ADAPTER_PUBLIC_URL unset?) id=', p.id);
  }
  if (p.media?.error) {
    log('WARN waha reported media error id=', p.id, shortError(p.media.error));
  }
  const missingKind = missingMediaKindOf(p, mediaUrl);
  if (missingKind) {
    mediaMissingCount += 1;
    log('WARN file never came id=', p.id, `(${missingKind}): makaug will ask for it again`);
  }

  // 14 Dec 2026: an album's opening message (WhatsApp's AlbumMessage) has no
  // words and no file of its own; its photos and videos follow as messages of
  // their own. makaug refused it as empty ("body, media, or location is
  // required"), and each album counted here as a message that "failed to reach
  // makaug": the health page showed two blockers after an agent's 20 photos and
  // another agent's 15 videos, though nothing anybody sent was lost. A message
  // with nothing to hand over is settled here, with its kind in the log.
  if (!captioned && !mediaUrl && !missingKind && !p.location) {
    const kind = rawMessageKind(p) || 'empty';
    emptySkippedCount += 1;
    emptySkippedKinds[kind] = (emptySkippedKinds[kind] || 0) + 1;
    confirmMessage(claimId);
    log('skipped: nothing to hand over id=', p.id, `(${kind})`);
    return { handled: true, kind: 'empty', raw_kind: kind };
  }

  const body = {
    phone,
    body: String(p.body || ''),
    message_id: String(p.id || ''),
    contact_name: String(p.notifyName || p._data?.notifyName || ''),
    created_at: p.timestamp ? new Date(Number(p.timestamp) * 1000).toISOString() : new Date().toISOString(),
    ...(mediaUrl ? { media_url: mediaUrl, media_type: mediaType, media_count: 1 } : {}),
    ...(missingKind ? { media_missing: true, media_missing_kind: missingKind } : {}),
    ...(p.location ? { shared_location: { latitude: p.location.latitude, longitude: p.location.longitude } } : {}),
    metadata: {
      source: 'waha_gows_inbound',
      provider: 'waha',
      engine: 'GOWS',
      waha_session: evt.session || cfg.wahaSession,
      waha_event_id: evt.id || null,
      chat_id: from,
      lid: from.endsWith('@lid') ? from : null,
      addressing_mode: p._data?.Info?.AddressingMode || null,
      push_name: p._data?.Info?.PushName || null,
      mime: mediaMime || null,
      filename: p.media?.filename || null,
      // First frame of a video, so makaug can read details burned into the
      // picture when the agent forwarded it with no caption.
      ...(poster
        ? {
          video_poster_data_url: poster.dataUrl,
          video_poster_width: poster.width,
          video_poster_height: poster.height,
          // False means the frame exists but is too coarse for its text to be
          // read. makaug should not spend a vision call on it.
          video_poster_readable: poster.readable,
          video_poster_source: poster.source || 'embedded_thumbnail',
        }
        : {}),
      has_caption: Boolean(String(p.body || '').trim()),
      // How makaug learns the real MIME type. `media_type` above is a coarse
      // kind ('video'), and makaug's intake falls back to
      // `application/octet-stream` without this — which is not on its upload
      // allow-list, so the media is rejected with "could not store that media
      // permanently" and the property never reaches staff review.
      ...(mediaUrl && mediaMime
        ? {
          media_previews: [{
            url: mediaUrl,
            mime_type: mediaMime,
            filename: p.media?.filename || null,
            bytes: Number(p.media?.filesize || p._data?.Info?.Size || 0) || 0,
          }],
          ...(mediaType === 'image'
            ? {
              image_previews: [{
                url: mediaUrl,
                mime_type: mediaMime,
                filename: p.media?.filename || null,
                bytes: Number(p.media?.filesize || p._data?.Info?.Size || 0) || 0,
              }],
            }
            : {}),
        }
        : {}),
    },
  };

  const result = await forwardInboundWithRetry(body, p.id);
  confirmMessage(claimId);
  lastInboundAt = Date.now();
  inboundCount += 1;
  log('inbound ->', phone, mediaType, 'ok=', !!result?.ok, result?.ignored ? '(ignored)' : '');
  return { handled: true, kind: 'message' };
}

// ------------------------------------------------------ outbound (outbox) --

let lastSendAt = 0;
let sentCount = 0;
let failedCount = 0;
// Run of consecutive send failures. WAHA can report a session as WORKING while
// every send fails, so this — not the session status — is the honest signal.
let consecutiveSendFailures = 0;
let lastSendError = null;
// Times a picture could not be fetched and the words were sent on their own.
let mediaFallbacksUsed = 0;

function nextSendDelay() {
  const since = Date.now() - lastSendAt;
  const target = cfg.sendMinIntervalMs + Math.floor(Math.random() * (cfg.sendJitterMs + 1));
  return Math.max(0, target - since);
}

async function sendViaWaha(msg) {
  const chatId = toChatId(msg.recipient);
  // Thrown before WAHA is contacted, so nothing can have been delivered.
  if (!chatId) throw Object.assign(new Error(`unroutable recipient: ${msg.recipient}`), { notSent: true });

  const text = String(msg.text || '').trim();
  const caption = String(msg.caption || text || '').trim();
  const mediaUrl = String(msg.media_url || '').trim();
  const mediaType = String(msg.media_type || 'text').toLowerCase();

  if (mediaUrl) {
    const common = { session: cfg.wahaSession, chatId, file: { url: mediaUrl }, caption: caption || undefined };
    const sendMedia = () => {
      if (mediaType === 'image') return waha('/api/sendImage', { method: 'POST', body: common });
      if (mediaType === 'video') return waha('/api/sendVideo', { method: 'POST', body: common });
      if (mediaType === 'audio' || mediaType === 'voice') {
        return waha('/api/sendVoice', { method: 'POST', body: { session: cfg.wahaSession, chatId, file: { url: mediaUrl } } });
      }
      return waha('/api/sendFile', { method: 'POST', body: common });
    };

    // A picture that cannot be fetched must not swallow the answer.
    //
    // On 25 Sep 2026 someone asked for a house in Lweza. The reply was a
    // property card whose photo was hotlinked from the site it was found on,
    // that site answered WAHA with 403, the send failed, and the person got
    // nothing at all — no listings, no text, no explanation. Twice.
    //
    // WAHA has to download the file before it can send it, so any media send
    // can fail for reasons that have nothing to do with the message. When it
    // does, the words still go out.
    try {
      return await sendMedia();
    } catch (err) {
      const words = caption || text;
      if (!words) throw err;
      log(`media send failed (${err.message.slice(0, 120)}); sending the text instead ->`, chatId);
      mediaFallbacksUsed += 1;
      return waha('/api/sendText', { method: 'POST', body: { session: cfg.wahaSession, chatId, text: words } });
    }
  }

  if (!text) throw Object.assign(new Error('empty message body'), { notSent: true });
  return waha('/api/sendText', { method: 'POST', body: { session: cfg.wahaSession, chatId, text } });
}

/**
 * One message, one delivery.
 *
 * On 21 Sep 2026 a customer got the same property card eight times. WAHA
 * delivered it every time; what failed was the follow-up call telling makaug
 * it had been sent (makaug answered 500). This loop treated that as a failed
 * send, reported it as failed, makaug requeued it a second later, and the card
 * went out again — until makaug's eight-attempt ceiling stopped it.
 *
 * The rules now:
 *   1. Once WAHA has accepted a message, it is delivered. Nothing after that
 *      point can cause a resend. A failed "sent" ack is retried as an ack,
 *      never as a send.
 *   2. A queue id this process has delivered is never delivered again, even if
 *      makaug hands it back (lost ack, lapsed claim).
 *   3. When a send fails in a way that might still have reached the phone (a
 *      timeout, a dropped connection, a WAHA 5xx), makaug is told not to retry.
 *      Only a clear rejection (WAHA 4xx: nothing was sent) may be retried, and
 *      Render's own 502/503 page (WAHA was not there to receive it).
 *   4. The same text is never sent to the same person twice within
 *      DUPLICATE_BODY_WINDOW_MS, whatever the queue says.
 */
const DELIVERED_TTL_MS = 6 * 60 * 60 * 1000;
const DUPLICATE_BODY_WINDOW_MS = clampInt(process.env.DUPLICATE_BODY_WINDOW_MS, 2 * 60 * 1000, 0, 30 * 60 * 1000);
const deliveredQueueIds = new Map(); // queue id -> { at, bridgeMessageId }
const recentBodies = new Map(); // `${chatId}|${hash}` -> sentAt
let resendsPrevented = 0;
let ackRetriesExhausted = 0;

function pruneDeliveryMemory(now = Date.now()) {
  if (deliveredQueueIds.size > 5000) {
    for (const [k, v] of deliveredQueueIds) if (now - v.at > DELIVERED_TTL_MS) deliveredQueueIds.delete(k);
  }
  if (recentBodies.size > 5000) {
    for (const [k, at] of recentBodies) if (now - at > DUPLICATE_BODY_WINDOW_MS) recentBodies.delete(k);
  }
}

function bodyKey(msg) {
  const chatId = toChatId(msg.recipient);
  const content = [
    String(msg.text || '').replace(/\s+/g, ' ').trim(),
    String(msg.media_url || '').trim(),
  ].join('|');
  return `${chatId}|${crypto.createHash('sha1').update(content).digest('hex')}`;
}

/** Could this failure have happened after WhatsApp already had the message? */
function sendOutcomeUnknown(err) {
  if (err?.notSent) return false;
  if (err?.gatewayPage) return false; // Render answered, not WAHA: nothing was sent
  const code = Number(err?.statusCode || 0);
  if (!code) return true; // timeout, abort, connection reset: the phone may have it
  return code >= 500;
}

/** Tell makaug a message went out. Retries the ack only; never the send. */
async function ackSent(msg, bridgeMessageId, extra = {}) {
  const delays = [0, 1000, 3000, 8000];
  let lastErr = null;
  for (const delay of delays) {
    if (delay) await sleep(delay);
    try {
      await makaug(`/api/whatsapp/web-bridge/outbox/${encodeURIComponent(msg.id)}/sent`, {
        method: 'POST',
        body: { client_id: cfg.clientId, bridge_message_id: bridgeMessageId || null, ...extra },
      });
      return true;
    } catch (err) {
      lastErr = err;
      // A 404 means makaug no longer has the row; there is nothing to ack.
      if (err.statusCode === 404) return false;
    }
  }
  ackRetriesExhausted += 1;
  log('WARN delivered but could not record it with makaug; will NOT resend. id=', msg.id, lastErr?.message);
  return false;
}

async function drainOutbox() {
  const qs = new URLSearchParams({
    client_id: cfg.clientId,
    limit: String(cfg.outboxLimit),
    allowed_sources: cfg.allowedSources,
  });
  const res = await makaug(`/api/whatsapp/web-bridge/outbox?${qs.toString()}`);
  const messages = Array.isArray(res?.data) ? res.data : [];
  if (!messages.length) return 0;

  let done = 0;
  for (const msg of messages) {
    const now = Date.now();
    pruneDeliveryMemory(now);

    // Rule 2: already delivered by us. Record it again, send nothing.
    const already = deliveredQueueIds.get(String(msg.id));
    if (already) {
      resendsPrevented += 1;
      log('resend prevented: queue id already delivered', msg.id);
      await ackSent(msg, already.bridgeMessageId, { duplicate_suppressed: true });
      done += 1;
      continue;
    }

    // Rule 4: identical content to the same person moments ago.
    const key = bodyKey(msg);
    const lastSame = recentBodies.get(key);
    if (DUPLICATE_BODY_WINDOW_MS && lastSame && now - lastSame < DUPLICATE_BODY_WINDOW_MS) {
      resendsPrevented += 1;
      log('resend prevented: same message to', msg.recipient, `${Math.round((now - lastSame) / 1000)}s ago`, msg.id);
      await ackSent(msg, null, { duplicate_suppressed: true });
      done += 1;
      continue;
    }

    const wait = nextSendDelay();
    if (wait > 0) await sleep(wait);

    let sent;
    try {
      sent = await sendViaWaha(msg);
    } catch (err) {
      failedCount += 1;
      consecutiveSendFailures += 1;
      lastSendError = String(err.message).slice(0, 200);
      const unknown = sendOutcomeUnknown(err);
      log('send FAILED', msg.id, err.message, `(run of ${consecutiveSendFailures})`, unknown ? '[may have been delivered: no retry]' : '[rejected: retry allowed]');
      if (unknown) recentBodies.set(key, Date.now());
      try {
        await makaug(`/api/whatsapp/web-bridge/outbox/${encodeURIComponent(msg.id)}/failed`, {
          method: 'POST',
          body: {
            client_id: cfg.clientId,
            error: String(err.message).slice(0, 500),
            // Rule 3: makaug's existing "ambiguous send" contract.
            ...(unknown ? { ambiguous_browser_send: true, do_not_retry: true } : {}),
          },
        });
      } catch (ackErr) {
        log('could not ack failure', msg.id, ackErr.message);
      }
      continue;
    }

    // Rule 1: from here on the customer has the message.
    lastSendAt = Date.now();
    sentCount += 1;
    consecutiveSendFailures = 0;
    const bridgeMessageId = sent?.id || sent?._data?.id?._serialized || null;
    deliveredQueueIds.set(String(msg.id), { at: lastSendAt, bridgeMessageId });
    recentBodies.set(key, lastSendAt);
    log('sent ->', msg.recipient, msg.media_url ? '(media)' : '(text)');
    await ackSent(msg, bridgeMessageId);
    done += 1;
  }
  return done;
}

// ------------------------------------------------------------- heartbeat ---

let sessionStatusCache = 'UNKNOWN';

function bridgeStatusFor(wahaStatus) {
  const s = String(wahaStatus || '').toUpperCase();
  if (s === 'WORKING') return 'online';
  if (s === 'SCAN_QR_CODE' || s === 'PASSKEY_REQUIRED' || s === 'PASSKEY_CONFIRMATION_REQUIRED') return 'waiting_for_login';
  if (s === 'STARTING') return 'starting';
  if (s === 'FAILED' || s.startsWith('ERROR')) return 'degraded';
  if (s === 'STOPPED' || s === 'NOT_FOUND') return 'degraded';
  return 'starting';
}

/**
 * What the admin inbox should actually show.
 *
 * WAHA reporting WORKING is not proof the bridge is doing its job — there are
 * open upstream issues where sends fail or webhooks stop while the session
 * status stays green. A run of failed sends is the honest signal, so it
 * overrides WAHA's word and the inbox shows `degraded` instead of a green lie.
 */
const DEGRADE_AFTER_FAILURES = 3;

function effectiveStatus(wahaStatus) {
  const base = bridgeStatusFor(wahaStatus);
  if (base !== 'online') return base;
  if (consecutiveSendFailures >= DEGRADE_AFTER_FAILURES) return 'degraded';
  return 'online';
}

function degradeReason() {
  if (consecutiveSendFailures >= DEGRADE_AFTER_FAILURES) {
    return `${consecutiveSendFailures} consecutive send failures; last: ${lastSendError || 'unknown'}`;
  }
  return null;
}

const sessionRestarter = createSessionRestarter({ afterMs: cfg.autoRestartAfterMs, everyMs: cfg.autoRestartEveryMs });

/** Restarts makaug's session when it has been stuck long enough (restart.js). */
async function restartIfStuck(wahaStatus, now = Date.now()) {
  if (!cfg.autoRestart || !sessionRestarter.due(wahaStatus, now)) return false;
  const stuckFor = Math.round((now - sessionRestarter.state.stuckSince) / 60000);
  try {
    await waha(`/api/sessions/${encodeURIComponent(cfg.wahaSession)}/restart`, { method: 'POST', timeoutMs: 30000 });
    sessionRestarter.restarted(now, { ok: true });
    log(`auto-restart: session ${cfg.wahaSession} was ${wahaStatus} for ${stuckFor} min; restart asked (${sessionRestarter.state.restarts} so far)`);
  } catch (err) {
    sessionRestarter.restarted(now, { ok: false, error: err.message });
    log(`auto-restart FAILED: session ${cfg.wahaSession} was ${wahaStatus} for ${stuckFor} min:`, err.message);
  }
  return true;
}

async function heartbeat() {
  const wahaStatus = await wahaSessionStatus();
  sessionStatusCache = wahaStatus;
  await restartIfStuck(wahaStatus).catch((err) => log('auto-restart check failed:', err.message));
  const version = await wahaVersion().catch(() => null);
  const status = effectiveStatus(wahaStatus);
  const reason = degradeReason();
  try {
    await makaug('/api/whatsapp/web-bridge/heartbeat', {
      method: 'POST',
      body: {
        client_id: cfg.clientId,
        operator_name: cfg.operatorName,
        status,
        browser_name: 'WAHA GOWS (whatsmeow)',
        current_url: cfg.wahaUrl,
        last_error: reason,
        stats: { sent: sentCount, failed: failedCount, inbound: inboundCount },
        metadata: {
          transport: 'waha_gows',
          waha_status: wahaStatus,
          waha_session: cfg.wahaSession,
          consecutive_send_failures: consecutiveSendFailures,
          last_inbound_at: lastInboundAt ? new Date(lastInboundAt).toISOString() : null,
          last_send_at: lastSendAt ? new Date(lastSendAt).toISOString() : null,
          auto_restart: cfg.autoRestart ? sessionRestarter.snapshot() : { off: true },
          ...(version ? { waha_version: version.version, waha_engine: version.engine, waha_tier: version.tier } : {}),
          note: 'WAHA GOWS transport (no browser).',
        },
      },
    });
  } catch (err) {
    log('heartbeat failed:', err.message);
  }
}

// ----------------------------------------------------------------- calls --

/**
 * Calls to the number, told to makaug (see calls.js for why and how). The
 * websocket is read with the API key this service already holds; nothing
 * about the WAHA session changes. The Neondaku child never listens: its
 * session is not ours to answer for. CALL_EVENTS=off turns it off.
 */
const CALL_TRUST_MARKER = 'whatsapp-call-card-trust-gate-20260831'; // makaug's gate for call events
const callEventsOn = !process.env.BRIDGE_IS_CHILD
  && !/^(?:off|false|0|no)$/i.test(String(process.env.CALL_EVENTS || '').trim());
const callForwarding = { told: 0, failed: 0, numbers_hidden: 0, last_error: null, last_told_at: 0 };
const callSocket = { state: callEventsOn ? 'starting' : 'off', since: 0, down_since: 0, reconnects: 0, last_close: null, last_error: null };

function endsIn(phone) {
  const digits = String(phone || '').replace(/\D+/g, '');
  return digits ? `…${digits.slice(-3)}` : 'number hidden';
}

/** Never let the API key reach a log line or /health. */
function scrubKey(text) {
  const raw = String(text || '');
  return cfg.wahaApiKey ? raw.split(cfg.wahaApiKey).join('[key]') : raw;
}

/** The caller's number (digits), or '' when WhatsApp did not share it. A LID's digits are never a number. */
async function callerPhone(call) {
  const from = String(call.from || '');
  if (/@(?:c\.us|s\.whatsapp\.net)$/.test(from)) return toPhone(from);
  const inEvent = calls.callerJidIn(call.data, ownNumber);
  if (inEvent) return toPhone(inEvent);
  if (from.endsWith('@lid')) return resolveLidToPhone(from);
  return '';
}

/** The caller's WhatsApp name, when WAHA knows it. Best effort: a call is told without one. */
async function callerName(phone) {
  try {
    const qs = new URLSearchParams({ contactId: `${phone}@c.us`, session: cfg.wahaSession });
    const c = await waha(`/api/contacts?${qs.toString()}`, { timeoutMs: 5000 });
    return String(c?.pushname || c?.name || c?.shortName || '').trim().slice(0, 80);
  } catch {
    return '';
  }
}

const CALL_TELL_ATTEMPTS = 4;

async function tellMakaugAboutCall(call) {
  const phone = await callerPhone(call).catch(() => '');
  const name = phone ? await callerName(phone) : '';
  if (!phone) callForwarding.numbers_hidden += 1;
  const wahaEvent = call.endedBy === 'answered_on_phone' ? 'call.accepted'
    : (call.endedBy === 'ended' ? 'call.rejected' : 'call.received');
  const body = {
    phone,
    contact_name: name,
    call_id: call.id,
    call_type: call.isVideo ? 'video' : 'voice',
    status: call.status,
    created_at: new Date(call.startedAt).toISOString(),
    client_id: cfg.clientId,
    metadata: {
      source: 'waha_gows_call',
      detection_kind: 'waha_call_event',
      call_detector_release: CALL_TRUST_MARKER,
      waha_event: wahaEvent,
      provider: 'waha',
      engine: 'GOWS',
      waha_session: cfg.wahaSession,
      ended_by: call.endedBy,
      ring_seconds: Math.max(0, Math.round((call.endedAt - call.startedAt) / 1000)),
      ...(phone ? {} : { number_hidden: true, chat_id: call.from }),
    },
  };
  for (let attempt = 1; attempt <= CALL_TELL_ATTEMPTS; attempt += 1) {
    try {
      await makaug('/api/whatsapp/web-bridge/call', { method: 'POST', body });
      callForwarding.told += 1;
      callForwarding.last_told_at = Date.now();
      callForwarding.last_error = null;
      log(`call ${call.status} (${call.endedBy}) from ${endsIn(phone)} told to makaug`);
      return true;
    } catch (err) {
      const status = Number(err.statusCode || 0);
      const worthRetrying = !status || status === 408 || status === 429 || status >= 500;
      callForwarding.last_error = String(err.message || err).slice(0, 160);
      if (!worthRetrying || attempt === CALL_TELL_ATTEMPTS) break;
      await sleep(2000 * attempt * attempt);
    }
  }
  callForwarding.failed += 1;
  log(`WARN call from ${endsIn(phone)} NOT told to makaug: ${callForwarding.last_error}`);
  return false;
}

const callTracker = calls.createCallTracker({
  settle: (call) => { tellMakaugAboutCall(call).catch((err) => log('call telling error:', err.message)); },
});

function startCallSocket() {
  if (!callEventsOn) return;
  let WebSocket;
  try {
    WebSocket = require('ws');
  } catch {
    callSocket.state = 'unavailable';
    log('WARN call events off: the ws package is not installed');
    return;
  }
  const params = new URLSearchParams();
  params.set('session', cfg.wahaSession);
  for (const name of calls.CALL_EVENTS) params.append('events', name);
  params.set('x-api-key', cfg.wahaApiKey);
  const url = `${cfg.wahaUrl.replace(/^http/i, 'ws')}/ws?${params.toString()}`;
  let backoffMs = 2000;
  let lastDownLogAt = 0;

  const retry = () => {
    const t = setTimeout(connect, backoffMs);
    t.unref?.();
    backoffMs = Math.min(backoffMs * 2, 60000);
  };

  function connect() {
    callSocket.state = callSocket.since ? 'reconnecting' : 'connecting';
    let ws;
    try {
      ws = new WebSocket(url, { handshakeTimeout: 15000, headers: { 'X-Api-Key': cfg.wahaApiKey } });
    } catch (err) {
      callSocket.last_error = scrubKey(err.message).slice(0, 160);
      retry();
      return;
    }
    let pinger = null;
    let steady = null;
    let wasSteady = false;
    ws.on('open', () => {
      callSocket.state = 'listening';
      callSocket.since = Date.now();
      callSocket.last_error = null;
      // Keeps the line open through proxies that drop quiet connections.
      pinger = setInterval(() => { try { ws.ping(); } catch { /* closing */ } }, 25000);
      pinger.unref?.();
      // WAHA opens the socket before it checks the key and then closes it, so
      // the line counts as up only once it has stayed open for half a minute.
      steady = setTimeout(() => {
        wasSteady = true;
        callSocket.down_since = 0;
        backoffMs = 2000;
        log('call events: listening to WAHA');
      }, 30000);
      steady.unref?.();
    });
    ws.on('message', (raw) => {
      let evt;
      try { evt = JSON.parse(String(raw)); } catch { return; }
      if (evt?.session && evt.session !== cfg.wahaSession) return;
      callTracker.onEvent(evt?.event, evt?.payload || {});
    });
    ws.on('error', (err) => { callSocket.last_error = scrubKey(err?.message || err).slice(0, 160); });
    ws.on('close', (code, reason) => {
      if (pinger) clearInterval(pinger);
      if (steady) clearTimeout(steady);
      callSocket.state = 'reconnecting';
      if (!callSocket.down_since) callSocket.down_since = Date.now();
      callSocket.reconnects += 1;
      callSocket.last_close = `${code}${reason && String(reason) ? ` ${scrubKey(String(reason)).slice(0, 80)}` : ''}`;
      // One line when a steady line drops, then one every ten minutes while it stays down.
      if (wasSteady || Date.now() - lastDownLogAt >= 10 * 60 * 1000) {
        lastDownLogAt = Date.now();
        log(`call events: WAHA websocket closed (${callSocket.last_close}${callSocket.last_error ? `; ${callSocket.last_error}` : ''}); retrying`);
      }
      retry();
    });
  }

  connect();
}

function callsHealth() {
  const now = Date.now();
  return {
    listening: callSocket.state,
    listening_for_ms: callSocket.state === 'listening' && callSocket.since ? now - callSocket.since : null,
    down_for_ms: callSocket.down_since ? now - callSocket.down_since : null,
    reconnects: callSocket.reconnects,
    last_close: callSocket.last_close,
    last_error: callSocket.last_error,
    ringing_now: callTracker.ringing(),
    ...callTracker.stats,
    last_call_ms_ago: callTracker.stats.last_call_at ? now - callTracker.stats.last_call_at : null,
    told_makaug: callForwarding.told,
    not_told: callForwarding.failed,
    numbers_hidden: callForwarding.numbers_hidden,
    last_tell_error: callForwarding.last_error,
  };
}

/** A plain-English blocker once calls have not been heard for ten minutes. */
function callsBlocker() {
  if (!callEventsOn || !callSocket.down_since) return null;
  if (Date.now() - callSocket.down_since < 10 * 60 * 1000) return null;
  return `WhatsApp calls are not reaching makaug: the WAHA websocket is down (${callSocket.last_close || callSocket.last_error || 'no answer'})`;
}

// ------------------------------------------------------------ http server --

function tenantAdminAuthorized(req, tenant) {
  const got = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const want = String(tenant.token || '');
  if (!got || !want || got.length !== want.length) return false;
  return require('crypto').timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

/** The tenant's WAHA: its own instance when NEONDAKU_WAHA_URL is set, else the shared one. */
function tenantWaha(tenant) {
  return tenant.wahaUrl ? { base: tenant.wahaUrl, apiKey: tenant.wahaApiKey } : { base: cfg.wahaUrl, apiKey: cfg.wahaApiKey };
}

/**
 * Webhooks for the tenant session. On the shared WAHA: copy the primary
 * session's. On a dedicated WAHA: same events, pointed at the tenant webhook
 * path and signed with the tenant HMAC key.
 */
async function tenantWebhooks(tenant) {
  const primary = await waha(`/api/sessions/${encodeURIComponent(cfg.wahaSession)}`);
  const webhooks = Array.isArray(primary?.config?.webhooks) ? primary.config.webhooks : [];
  if (!tenant.wahaUrl) return webhooks;
  if (!cfg.publicUrl) throw new Error('ADAPTER_PUBLIC_URL is required for a dedicated tenant WAHA');
  const events = webhooks[0]?.events || ['message', 'session.status'];
  const hook = { url: `${cfg.publicUrl}/waha/webhook/${tenant.name}`, events };
  if (tenant.hookHmacKey) hook.hmac = { key: tenant.hookHmacKey };
  return [hook];
}

/** Create/start the tenant WAHA session with the same webhooks as the primary session. */
async function ensureTenantSession(tenant) {
  const name = tenant.session;
  const w = tenantWaha(tenant);
  let existing = null;
  try { existing = await waha(`/api/sessions/${encodeURIComponent(name)}`, w); } catch (e) { if (e.statusCode !== 404) throw e; }
  if (existing && existing.name) {
    if (existing.status === 'FAILED') await waha(`/api/sessions/${encodeURIComponent(name)}/restart`, { ...w, method: 'POST' });
    else if (existing.status === 'STOPPED') await waha(`/api/sessions/${encodeURIComponent(name)}/start`, { ...w, method: 'POST' });
    const st = await waha(`/api/sessions/${encodeURIComponent(name)}`, w);
    return { ok: true, created: false, status: st?.status };
  }
  const webhooks = await tenantWebhooks(tenant);
  const config = {};
  if (webhooks.length) config.webhooks = webhooks;
  const created = await waha('/api/sessions', { ...w, method: 'POST', body: { name, start: true, config } });
  return { ok: true, created: true, status: created?.status, webhooksCopied: webhooks.length, dedicatedWaha: Boolean(tenant.wahaUrl) };
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    return json(res, 400, { ok: false, error: 'bad_url' });
  }

  try {
    if (req.method === 'GET' && url.pathname === '/health/neondaku' && neondakuTenant) {
      return json(res, 200, await tenants.childHealth(neondakuTenant));
    }

    // Neondaku session admin (only exists when NEONDAKU_* is configured).
    // Auth: Bearer NEONDAKU_WEB_BRIDGE_TOKEN. Never echoes WAHA config/keys.
    if (neondakuTenant && url.pathname.startsWith('/tenants/neondaku/')) {
      if (!tenantAdminAuthorized(req, neondakuTenant)) return json(res, 401, { ok: false, error: 'unauthorized' });
      const session = encodeURIComponent(neondakuTenant.session);
      const tw = tenantWaha(neondakuTenant);
      if (req.method === 'POST' && url.pathname === '/tenants/neondaku/session') {
        return json(res, 200, await ensureTenantSession(neondakuTenant));
      }
      if (req.method === 'GET' && url.pathname === '/tenants/neondaku/status') {
        const st = await waha(`/api/sessions/${session}`, tw);
        return json(res, 200, { ok: true, waha: neondakuTenant.wahaUrl ? 'dedicated' : 'shared', name: st?.name, status: st?.status, me: st?.me ? { pushName: st.me.pushName || null } : null });
      }
      if (req.method === 'GET' && url.pathname === '/tenants/neondaku/qr') {
        const r = await fetch(`${tw.base}/api/${session}/auth/qr?format=image`, { headers: { 'X-Api-Key': tw.apiKey, Accept: 'image/png' } });
        const buf = Buffer.from(await r.arrayBuffer());
        res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'application/octet-stream', 'Content-Length': buf.length, 'Cache-Control': 'no-store' });
        return res.end(buf);
      }
      if (req.method === 'POST' && url.pathname === '/tenants/neondaku/pairing-code') {
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
        const phoneNumber = String(body.phoneNumber || '').replace(/\D/g, '');
        if (!/^\d{8,15}$/.test(phoneNumber)) return json(res, 400, { ok: false, error: 'bad_phone' });
        const out = await waha(`/api/${session}/auth/request-code`, { ...tw, method: 'POST', body: { phoneNumber } });
        return json(res, 200, { ok: true, code: out?.code || null });
      }
      // Passkey step of WhatsApp's newer linking flow (WAHA >= 2026.7.1). Pass-through.
      if ((req.method === 'GET' || req.method === 'POST') && url.pathname === '/tenants/neondaku/passkey') {
        const raw = req.method === 'POST' ? (await readBody(req)).toString('utf8') : '';
        const out = await waha(`/api/${session}/auth/passkey`, { ...tw, method: req.method, body: raw ? JSON.parse(raw) : undefined });
        return json(res, 200, { ok: true, passkey: out });
      }
      return json(res, 404, { ok: false, error: 'not_found' });
    }

    if (req.method === 'GET' && (url.pathname === '/health' || url.pathname === '/')) {
      const stale = lastInboundAt ? Date.now() - lastInboundAt : null;
      const tokenOk = bridgeTokenConfigured();
      const linkOk = link.lastOkAt > 0 && link.lastOkAt >= link.lastErrAt;
      const blockers = [];
      if (!tokenOk) blockers.push('WHATSAPP_WEB_BRIDGE_TOKEN is unset or still the placeholder');
      if (!linkOk && link.lastError) blockers.push(`makaug link failing: ${link.lastError}`);
      if (!cfg.publicUrl) blockers.push('ADAPTER_PUBLIC_URL unset — inbound media will be dropped');
      if (lostCount) blockers.push(`${lostCount} inbound message(s) failed to reach makaug and were released for retry — check the log for WARN message NOT delivered`);
      const degraded = degradeReason();
      if (degraded) blockers.push(degraded);
      const callsDown = callsBlocker();
      if (callsDown) blockers.push(callsDown);

      return json(res, 200, {
        ok: true,
        service: 'makaug-waha-bridge',
        waha_status: sessionStatusCache,
        waha_version: wahaVersionInfo ? wahaVersionInfo.version : null,
        bridge_status: effectiveStatus(sessionStatusCache),
        // A session stuck on its way in is restarted by itself (restart.js).
        auto_restart: cfg.autoRestart ? sessionRestarter.snapshot() : { off: true },
        consecutive_send_failures: consecutiveSendFailures,
        stats: { sent: sentCount, failed: failedCount, inbound: inboundCount, duplicates_ignored: duplicateCount, undelivered_released: lostCount, resends_prevented: resendsPrevented, sent_but_unrecorded: ackRetriesExhausted, media_fallbacks: mediaFallbacksUsed, inbound_handover_retries: inboundHandoverRetries, media_missing: mediaMissingCount, empty_skipped: emptySkippedCount, empty_skipped_kinds: emptySkippedKinds },
        last_inbound_ms_ago: stale,
        // Does this service actually reach makaug? WAHA being WORKING says nothing about that.
        makaug_link: {
          ok: linkOk,
          token_configured: tokenOk,
          last_http_status: link.lastStatus,
          last_ok_ms_ago: link.lastOkAt ? Date.now() - link.lastOkAt : null,
          last_error: link.lastError,
        },
        ffmpeg: ffmpegVersion,
        // WhatsApp calls to the number: whether they are heard, and what makaug was told.
        calls: callsHealth(),
        ready_to_reply: tokenOk && linkOk && sessionStatusCache === 'WORKING' && !degraded,
        blockers,
      });
    }

    if (req.method === 'GET' && url.pathname === '/media') {
      return handleMediaProxy(req, res, url);
    }

    // Dedicated tenant WAHA posts here, signed with the tenant's own HMAC key.
    if (neondakuTenant && neondakuTenant.wahaUrl && req.method === 'POST' && url.pathname === '/waha/webhook/neondaku') {
      const raw = await readBody(req);
      if (neondakuTenant.hookHmacKey) {
        const want = crypto.createHmac('sha512', neondakuTenant.hookHmacKey).update(raw).digest('hex');
        if (!timingSafeEqualStr(want, String(req.headers['x-webhook-hmac'] || '').trim())) {
          log('rejected neondaku webhook: bad hmac');
          return json(res, 401, { ok: false, error: 'bad_hmac' });
        }
      }
      json(res, 200, { ok: true });
      tenants.forwardToChild(neondakuTenant, raw, req.headers['x-webhook-hmac'])
        .catch((err) => log('neondaku forward error:', err.message));
      return undefined;
    }

    if (req.method === 'POST' && url.pathname === '/waha/webhook') {
      const raw = await readBody(req);
      if (!hmacValid(raw, req.headers['x-webhook-hmac'])) {
        log('rejected webhook: bad hmac');
        return json(res, 401, { ok: false, error: 'bad_hmac' });
      }
      let evt;
      try {
        evt = JSON.parse(raw.toString('utf8'));
      } catch {
        return json(res, 400, { ok: false, error: 'bad_json' });
      }
      // Neondaku session -> its own child bridge. Every other event takes the
      // original MakaUG path below, byte-for-byte unchanged.
      if (tenants.routeFor(evt, neondakuTenant) === 'child') {
        json(res, 200, { ok: true });
        tenants.forwardToChild(neondakuTenant, raw, req.headers['x-webhook-hmac'])
          .catch((err) => log('neondaku forward error:', err.message));
        return undefined;
      }
      // Ack fast; never make WhatsApp wait on makaug.
      json(res, 200, { ok: true });
      handleWahaEvent(evt).catch((err) => log('event handling error:', err.message));
      return undefined;
    }

    return json(res, 404, { ok: false, error: 'not_found' });
  } catch (err) {
    log('request error:', err.message);
    if (!res.headersSent) return json(res, err.statusCode || 500, { ok: false, error: 'server_error' });
    return res.end();
  }
});

// Optional second WAHA session (Neondaku). Unset NEONDAKU_* -> null -> no-op.
const neondakuTenant = tenants.neondakuTenantFromEnv();
let neondakuChild = null;
if (neondakuTenant) {
  log(`tenant neondaku: session=${neondakuTenant.session} -> ${neondakuTenant.baseUrl} (child :${neondakuTenant.port})`);
  neondakuChild = tenants.startChild(neondakuTenant, __filename, log);
  if (neondakuTenant.wahaUrl) {
    // Free Render instances sleep after 15 min without inbound HTTP; keep it up.
    const ping = () => fetch(`${neondakuTenant.wahaUrl}/ping`).catch(() => {});
    setInterval(ping, 5 * 60 * 1000).unref?.();
    ping();
  }
}

server.listen(cfg.port, '0.0.0.0', () => {
  log(`listening on :${cfg.port}`);
  log(`waha=${cfg.wahaUrl} session=${cfg.wahaSession} makaug=${cfg.makaugUrl} client=${cfg.clientId}`);
  log(`outbox poll=${cfg.outboxPollMs}ms send-interval>=${cfg.sendMinIntervalMs}ms (+<=${cfg.sendJitterMs}ms jitter)`);
  checkFfmpeg().catch(() => {});
  if (!cfg.publicUrl) log('WARN ADAPTER_PUBLIC_URL is not set - inbound media will be dropped.');
  startCallSocket();
});

// -------------------------------------------------------------- schedulers --

let outboxBusy = false;
// A misconfigured token would otherwise log an error every poll, burying every
// other line in the log. Back off and log sparsely instead.
let pollFailures = 0;
let lastPollErrorLoggedAt = 0;
let skipPollsUntil = 0;

setInterval(async () => {
  if (outboxBusy || Date.now() < skipPollsUntil) return;
  outboxBusy = true;
  try {
    await drainOutbox();
    if (pollFailures) log(`outbox polling recovered after ${pollFailures} failure(s)`);
    pollFailures = 0;
  } catch (err) {
    pollFailures += 1;
    const now = Date.now();
    // After a few consecutive failures, poll every 30s and log once a minute.
    if (pollFailures >= 3) {
      skipPollsUntil = now + 30000;
      if (now - lastPollErrorLoggedAt >= 60000) {
        lastPollErrorLoggedAt = now;
        log(`outbox poll failing (${pollFailures} consecutive, backing off 30s):`, err.message);
      }
    } else {
      log('outbox poll error:', err.message);
    }
  } finally {
    outboxBusy = false;
  }
}, cfg.outboxPollMs).unref?.();

setInterval(() => { heartbeat().catch(() => {}); }, cfg.heartbeatMs).unref?.();
heartbeat().catch(() => {});

process.on('SIGTERM', () => { log('SIGTERM; closing'); if (neondakuChild) neondakuChild.stop(); server.close(() => process.exit(0)); });
process.on('unhandledRejection', (err) => log('unhandledRejection:', err?.message || err));
