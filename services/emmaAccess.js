'use strict';

// Who may use Emma on the public AI page, and the limits that save credits.
//
//  - A page token: the Emma page is served with a signed, two-hour token in it.
//    Its API calls (session, search, listing, send, log) send it back, so the
//    endpoints cannot be used by a script that never loaded the page.
//  - A visitor cookie (emma_v, a random id) and a salted hash of the IP address
//    count "one call per visitor per day". Only the hashes are stored.
//  - Limits come from env, with safe defaults (see limitsFrom).

const crypto = require('crypto');

const PAGE_TOKEN_TTL_MS = 2 * 60 * 60 * 1000;
const VISITOR_COOKIE = 'emma_v';
const VISITOR_COOKIE_RE = /^[0-9a-f]{32}$/;
const COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

function envFlag(value, fallback) {
  const v = String(value == null ? '' : value).trim().toLowerCase();
  if (!v) return fallback;
  return !['false', '0', 'off', 'no'].includes(v);
}

function envInt(value, fallback, min = 0, max = 1000) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

// EMMA_PUBLIC_ENABLED is the kill switch for the public button and page: on unless it says off.
// EMMA_DAILY_SESSION_CAP: calls a day for everyone (default 10). EMMA_VISITOR_DAILY_LIMIT: per visitor
// cookie (default 1). EMMA_IP_DAILY_LIMIT: per IP address (default 3, higher because phone networks
// share addresses). EMMA_MIN_CREDITS: stop offering calls below this many credits (default 1).
function limitsFrom(env = process.env) {
  return {
    publicEnabled: envFlag(env.EMMA_PUBLIC_ENABLED, true),
    dailyCap: envInt(env.EMMA_DAILY_SESSION_CAP, 10, 0, 500),
    visitorDaily: envInt(env.EMMA_VISITOR_DAILY_LIMIT, 1, 1, 50),
    ipDaily: envInt(env.EMMA_IP_DAILY_LIMIT, 3, 1, 200),
    minCredits: envInt(env.EMMA_MIN_CREDITS, 1, 0, 100),
    concurrent: 1
  };
}

function secretFrom(env = process.env) {
  const own = String(env.EMMA_PUBLIC_SECRET || '').trim();
  if (own.length >= 16) return own;
  // No extra secret to set: derived from the provider key, which never leaves the server.
  return crypto.createHash('sha256').update(`emma-public:${String(env.NUANCE_API_KEY || '')}`).digest('hex');
}

const b64 = (buf) => Buffer.from(buf).toString('base64url');

function signPageToken(secret, now = Date.now()) {
  const body = b64(JSON.stringify({ e: now + PAGE_TOKEN_TTL_MS, n: crypto.randomBytes(6).toString('hex') }));
  const mac = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${mac}`;
}

function verifyPageToken(secret, token, now = Date.now()) {
  const [body, mac, extra] = String(token || '').split('.');
  if (!body || !mac || extra !== undefined || body.length > 200) return false;
  const want = crypto.createHmac('sha256', secret).update(body).digest();
  let got;
  try { got = Buffer.from(mac, 'base64url'); } catch (_e) { return false; }
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return Number(parsed.e) > now;
  } catch (_e) { return false; }
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

// The visitor's cookie id, and a Set-Cookie header value when they do not have one yet.
function visitorFrom(req) {
  const have = parseCookies(req.headers && req.headers.cookie)[VISITOR_COOKIE];
  if (VISITOR_COOKIE_RE.test(have || '')) return { id: have, setCookie: null };
  const id = crypto.randomBytes(16).toString('hex');
  return { id, setCookie: `${VISITOR_COOKIE}=${id}; Max-Age=${COOKIE_MAX_AGE_SECONDS}; Path=/; HttpOnly; Secure; SameSite=Lax` };
}

const hashWith = (secret, kind, value) => crypto.createHash('sha256').update(`${secret}:${kind}:${String(value || '')}`).digest('hex').slice(0, 40);

// The London-time label for a UTC instant is not needed: Nuance counts credits in UTC days.
function nextUtcMidnight(now = Date.now()) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

module.exports = {
  COOKIE_MAX_AGE_SECONDS,
  PAGE_TOKEN_TTL_MS,
  VISITOR_COOKIE,
  hashWith,
  limitsFrom,
  nextUtcMidnight,
  parseCookies,
  secretFrom,
  signPageToken,
  verifyPageToken,
  visitorFrom
};
