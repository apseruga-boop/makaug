'use strict';

// Every time a visitor contacts a lister through makaug.com (Arthur, 9 Dec 2026).
// One row in contact_events (migration 287) per WhatsApp tap, call tap, "Message
// via social" tap, enquiry form, request and Emma lead, with who it reached.
//
// WhatsApp taps go through GET /go/contact, which records the tap and sends the
// visitor straight on to wa.me, so an ad blocker can't lose it. Call and social
// taps keep their own links (a tel: redirect is not reliable on phones) and the
// page posts the tap to the same path with navigator.sendBeacon.
// No visitor phone number, name, email or message text is ever stored here.

const { resolveVisitorCountry } = require('./visitorCountryService');
const { foundOnlinePropertySql } = require('../utils/foundOnlineSql');

const CHANNELS = Object.freeze(['whatsapp', 'call', 'source_link', 'enquiry', 'request', 'emma_lead']);
const LANGUAGES = Object.freeze(['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']);
// Surfaces whose views are counted (contact_impressions, migration 288), so the
// contact-stats report can show a conversion rate for them.
const IMPRESSION_SURFACES = Object.freeze(['no_results_rescue', 'sticky_bar']);
// Surfaces that contact makaug itself (not a lister). A tap there is logged with
// no listing or agent, as lister 'makaug'.
const MAKAUG_SURFACES = Object.freeze(['no_results_rescue']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function clean(value, max = 80) {
  return String(value == null ? '' : value).replace(/[^\w.:\-/]/g, '').slice(0, max);
}

function normalizeChannel(value) {
  const raw = String(value || '').trim().toLowerCase();
  const alias = { wa: 'whatsapp', phone: 'call', tel: 'call', source: 'source_link', social: 'source_link', form: 'enquiry', inquiry: 'enquiry', emma: 'emma_lead' };
  const channel = alias[raw] || raw;
  return CHANNELS.includes(channel) ? channel : '';
}

function uuidOrNull(value) {
  const text = String(value || '').trim();
  return UUID.test(text) ? text.toLowerCase() : null;
}

function normalizeLanguage(value) {
  const lang = String(value || '').trim().toLowerCase().slice(0, 2);
  return LANGUAGES.includes(lang) ? lang : (lang ? 'en' : null);
}

function deviceType(userAgent = '') {
  const ua = String(userAgent || '');
  if (!ua) return 'unknown';
  if (/bot|crawl|spider|slurp|headless|preview|facebookexternalhit|whatsapp\//i.test(ua)) return 'bot';
  if (/ipad|tablet|kindle|silk|playbook|(android(?!.*mobile))/i.test(ua)) return 'tablet';
  if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile|windows phone/i.test(ua)) return 'mobile';
  return 'desktop';
}

// The wa.me or tel: address a tap goes to. Only digits ever reach it, so the
// redirect can never be pointed at another site.
function contactTarget({ channel, to = '', text = '' } = {}) {
  const digits = String(to || '').replace(/\D/g, '');
  const ug = digits.length === 10 && digits.startsWith('0') ? `256${digits.slice(1)}` : digits;
  if (channel === 'whatsapp') {
    const message = String(text || '').slice(0, 1500).trim();
    const base = ug.length >= 7 && ug.length <= 15 ? `https://wa.me/${ug}` : 'https://wa.me/';
    return message ? `${base}?text=${encodeURIComponent(message)}` : base;
  }
  if (channel === 'call') {
    if (ug.length < 7 || ug.length > 15) return null;
    const plus = String(to || '').trim().startsWith('+') || ug.startsWith('256') ? '+' : '';
    return `tel:${plus}${ug}`;
  }
  return null;
}

function eventFromRequest(req, input = {}) {
  const src = input || {};
  const header = (name) => (req && typeof req.get === 'function' ? req.get(name) : '') || '';
  return {
    channel: normalizeChannel(src.channel || src.c),
    listingId: uuidOrNull(src.listingId || src.listing_id || src.l),
    agentId: uuidOrNull(src.agentId || src.agent_id || src.a),
    surface: clean(src.surface || src.s, 60) || null,
    language: normalizeLanguage(src.language || src.lang),
    countryCode: resolveVisitorCountry(req, { visitor_timezone: src.tz || src.visitor_timezone }) || null,
    deviceType: deviceType(header('user-agent')),
    visitorId: clean(src.visitorId || src.visitor_id || src.v, 80) || null,
    sessionId: clean(src.sessionId || src.session_id || src.sid, 80) || null,
    pagePath: String(src.pagePath || src.page_path || src.p || '').split('?')[0].replace(/[^\w.\-/%]/g, '').slice(0, 160) || null,
    isInternal: ['1', 'true', 'yes'].includes(String(src.internal || src.i || '').toLowerCase()),
    via: clean(src.via, 20) || 'server',
    listerType: src.listerType || null
  };
}

const LISTER_TYPE_SQL = `CASE
    WHEN $13::text IS NOT NULL THEN $13::text
    WHEN p.id IS NOT NULL AND ${foundOnlinePropertySql('p')} THEN 'found_online'
    WHEN a.id IS NOT NULL AND a.user_id IS NULL AND (
      COALESCE(a.licence_number, '') ~* '^(SOCIAL|FOUND-ONLINE|TIKTOK|FACEBOOK|X)-'
      OR COALESCE(a.verification_reason, '') ~* '(public social source|source profile|source sweep)') THEN 'found_online'
    WHEN a.id IS NOT NULL THEN 'agent'
    WHEN p.id IS NOT NULL AND (p.development_id IS NOT NULL OR LOWER(COALESCE(p.lister_type, '')) = 'developer') THEN 'developer'
    WHEN p.id IS NOT NULL AND LOWER(COALESCE(p.lister_type, '')) = 'owner' THEN 'owner'
    WHEN p.id IS NOT NULL THEN 'agent'
    ELSE 'unknown'
  END`;

const LISTER_ID_SQL = `COALESCE(
    CASE WHEN $13::text = 'makaug' THEN 'makaug' END,
    a.id::text,
    CASE WHEN LENGTH(REGEXP_REPLACE(COALESCE(p.lister_phone, ''), '\\D', '', 'g')) >= 9
      THEN 'phone:' || LEFT(MD5(RIGHT(REGEXP_REPLACE(p.lister_phone, '\\D', '', 'g'), 9)), 16) END,
    CASE WHEN p.id IS NOT NULL THEN 'listing:' || p.id::text END,
    'unknown')`;

// One INSERT … SELECT: the listing and agent are looked up and the row is
// written in the same round trip. Never throws; returns the new row or null.
async function recordContactEvent(db, event = {}, { logger = null } = {}) {
  try {
    if (!db || !event.channel) return null;
    const result = await db.query(
      `INSERT INTO contact_events (
         channel, listing_id, agent_id, lister_type, lister_id, surface, language,
         country_code, device_type, visitor_id, session_id, page_path, is_internal, via
       )
       SELECT $1, p.id, a.id, ${LISTER_TYPE_SQL}, ${LISTER_ID_SQL}, $4, $5, $6, $7, $8, $9, $10, $11, $12
       FROM (SELECT 1) one
       LEFT JOIN properties p ON p.id = $2::uuid
       LEFT JOIN agents a ON a.id = COALESCE(p.agent_id, $3::uuid)
       -- A listing or agent id that doesn't exist writes nothing.
       WHERE p.id IS NOT NULL OR a.id IS NOT NULL OR $13::text IS NOT NULL
       RETURNING id, channel, listing_id, agent_id, lister_type, lister_id, country_code, created_at`,
      [
        event.channel, event.listingId || null, event.agentId || null, event.surface || null, event.language || null,
        event.countryCode || null, event.deviceType || null, event.visitorId || null, event.sessionId || null,
        event.pagePath || null, Boolean(event.isInternal), event.via || 'server', event.listerType || null
      ]
    );
    return result.rows[0] || null;
  } catch (error) {
    if (logger && typeof logger.warn === 'function') logger.warn('Contact event not recorded', { message: error && error.message });
    return null;
  }
}

// One row per time a tracked surface is shown. Never throws; returns the row or null.
async function recordImpression(db, event = {}, { logger = null } = {}) {
  try {
    if (!db || !IMPRESSION_SURFACES.includes(event.surface)) return null;
    const result = await db.query(
      `INSERT INTO contact_impressions (surface, listing_id, language, country_code, device_type, visitor_id, session_id, page_path, is_internal)
       VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, surface, listing_id, country_code, created_at`,
      [event.surface, event.listingId || null, event.language || null, event.countryCode || null, event.deviceType || null,
        event.visitorId || null, event.sessionId || null, event.pagePath || null, Boolean(event.isInternal)]
    );
    return result.rows[0] || null;
  } catch (error) {
    if (logger && typeof logger.warn === 'function') logger.warn('Contact impression not recorded', { message: error && error.message });
    return null;
  }
}

// Taps and views per surface. Conversion = visitors who tapped / visitors who
// saw it, only where views are counted (IMPRESSION_SURFACES).
function surfaceBreakdown(contactRows = [], impressionRows = []) {
  const bySurface = new Map();
  const blank = (surface) => ({ surface, contacts: 0, unique_visitors: 0, whatsapp: 0, calls: 0, impressions: null, impression_visitors: null, conversion: null });
  for (const row of contactRows) {
    const key = row.surface || 'unknown';
    bySurface.set(key, { ...blank(key), contacts: row.contacts || 0, unique_visitors: row.unique_visitors || 0, whatsapp: row.whatsapp || 0, calls: row.calls || 0 });
  }
  for (const row of impressionRows) {
    const key = row.surface || 'unknown';
    const entry = bySurface.get(key) || blank(key);
    entry.impressions = row.impressions || 0;
    entry.impression_visitors = row.unique_visitors || 0;
    bySurface.set(key, entry);
  }
  for (const surface of IMPRESSION_SURFACES) {
    const entry = bySurface.get(surface) || blank(surface);
    if (entry.impressions == null) Object.assign(entry, { impressions: 0, impression_visitors: 0 });
    bySurface.set(surface, entry);
  }
  for (const entry of bySurface.values()) {
    if (entry.impressions == null) continue;
    const seen = entry.impression_visitors || entry.impressions;
    entry.conversion = seen > 0 ? Math.round((entry.unique_visitors / seen) * 10000) / 10000 : null;
  }
  return [...bySurface.values()].sort((a, b) => b.contacts - a.contacts || (b.impressions || 0) - (a.impressions || 0));
}

function clampDays(value) {
  const days = Math.round(Number(value) || 90);
  return Math.max(1, Math.min(400, days));
}

// GET /api/admin/contact-stats?days=90. Staff, admin and bots are left out.
async function contactStats(db, { days: rawDays = 90 } = {}) {
  const days = clampDays(rawDays);
  const where = `created_at >= NOW() - ($1::int * INTERVAL '1 day') AND NOT is_internal AND COALESCE(device_type, '') <> 'bot'`;
  const whereE = `e.created_at >= NOW() - ($1::int * INTERVAL '1 day') AND NOT e.is_internal AND COALESCE(e.device_type, '') <> 'bot'`;
  const params = [days];
  // One query at a time: the admin report must not take several pool connections at once.
  const run = async (list) => { const out = []; for (const q of list) out.push(await q()); return out; };
  const [totals, byChannel, top, splitRes, countries, monthly, devices, surfaces] = await run([
    () => db.query(`SELECT COUNT(*)::int AS contacts, COUNT(DISTINCT COALESCE(visitor_id, session_id))::int AS unique_visitors,
                     COUNT(DISTINCT lister_id) FILTER (WHERE lister_id NOT IN ('makaug', 'unknown'))::int AS listers_reached
              FROM contact_events WHERE ${where}`, params),
    () => db.query(`SELECT channel, COUNT(*)::int AS contacts, COUNT(DISTINCT COALESCE(visitor_id, session_id))::int AS unique_visitors
              FROM contact_events WHERE ${where} GROUP BY channel ORDER BY contacts DESC`, params),
    () => db.query(`SELECT e.lister_id, MAX(e.lister_type) AS lister_type, MAX(e.agent_id::text) AS agent_id,
                     COALESCE(MAX(a.full_name), MAX(p.lister_name)) AS name,
                     COUNT(*)::int AS contacts, COUNT(DISTINCT COALESCE(e.visitor_id, e.session_id))::int AS unique_visitors,
                     COUNT(*) FILTER (WHERE e.channel = 'whatsapp')::int AS whatsapp,
                     COUNT(*) FILTER (WHERE e.channel = 'call')::int AS calls,
                     COUNT(*) FILTER (WHERE e.channel IN ('enquiry', 'request'))::int AS enquiries,
                     COUNT(DISTINCT e.listing_id)::int AS listings
              FROM contact_events e
              LEFT JOIN agents a ON a.id = e.agent_id
              LEFT JOIN properties p ON p.id = e.listing_id
              WHERE ${whereE} AND e.lister_id NOT IN ('makaug', 'unknown')
              GROUP BY e.lister_id ORDER BY contacts DESC, unique_visitors DESC LIMIT 20`, params),
    () => db.query(`SELECT lister_type, COUNT(*)::int AS contacts, COUNT(DISTINCT COALESCE(visitor_id, session_id))::int AS unique_visitors
              FROM contact_events WHERE ${where} GROUP BY lister_type ORDER BY contacts DESC`, params),
    () => db.query(`SELECT COALESCE(country_code, 'unknown') AS country, COUNT(*)::int AS contacts,
                     COUNT(DISTINCT COALESCE(visitor_id, session_id))::int AS unique_visitors
              FROM contact_events WHERE ${where} GROUP BY 1 ORDER BY contacts DESC LIMIT 30`, params),
    () => db.query(`SELECT TO_CHAR(DATE_TRUNC('month', created_at), 'YYYY-MM') AS month, COUNT(*)::int AS contacts,
                     COUNT(DISTINCT COALESCE(visitor_id, session_id))::int AS unique_visitors,
                     COUNT(*) FILTER (WHERE channel = 'whatsapp')::int AS whatsapp,
                     COUNT(*) FILTER (WHERE channel = 'call')::int AS calls
              FROM contact_events WHERE ${where} GROUP BY 1 ORDER BY 1`, params),
    () => db.query(`SELECT COALESCE(device_type, 'unknown') AS device, COUNT(*)::int AS contacts
              FROM contact_events WHERE ${where} GROUP BY 1 ORDER BY contacts DESC`, params),
    () => db.query(`SELECT COALESCE(surface, 'unknown') AS surface, COUNT(*)::int AS contacts,
                     COUNT(DISTINCT COALESCE(visitor_id, session_id))::int AS unique_visitors,
                     COUNT(*) FILTER (WHERE channel = 'whatsapp')::int AS whatsapp,
                     COUNT(*) FILTER (WHERE channel = 'call')::int AS calls
              FROM contact_events WHERE ${where} GROUP BY 1 ORDER BY contacts DESC LIMIT 40`, params)
  ]);
  // Views per surface (migration 288). Missing table (not migrated yet) is not an error.
  let impressions = { rows: [] };
  try {
    impressions = await db.query(`SELECT surface, COUNT(*)::int AS impressions,
                     COUNT(DISTINCT COALESCE(visitor_id, session_id))::int AS unique_visitors
              FROM contact_impressions WHERE ${where} GROUP BY 1 ORDER BY impressions DESC`, params);
  } catch (_) { impressions = { rows: [] }; }
  const t = totals.rows[0] || {};
  const split = splitRes.rows || [];
  const pick = (type) => split.find((row) => row.lister_type === type) || { contacts: 0, unique_visitors: 0 };
  return {
    days,
    totals: { contacts: t.contacts || 0, unique_visitors: t.unique_visitors || 0, listers_reached: t.listers_reached || 0 },
    by_channel: byChannel.rows || [],
    top_listers: top.rows || [],
    lister_split: {
      agent: pick('agent'),
      found_online: pick('found_online'),
      owner: pick('owner'),
      developer: pick('developer'),
      makaug: pick('makaug'),
      rows: split
    },
    countries: countries.rows || [],
    monthly: monthly.rows || [],
    devices: devices.rows || [],
    surfaces: surfaces.rows || [],
    by_surface: surfaceBreakdown(surfaces.rows || [], impressions.rows || [])
  };
}

module.exports = {
  CHANNELS,
  IMPRESSION_SURFACES,
  MAKAUG_SURFACES,
  recordImpression,
  surfaceBreakdown,
  normalizeChannel,
  deviceType,
  contactTarget,
  eventFromRequest,
  recordContactEvent,
  contactStats,
  clampDays
};
