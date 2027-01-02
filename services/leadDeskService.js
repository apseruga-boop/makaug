'use strict';

const { agentGreetingName } = require('./agentNameService');

/**
 * Lead desk — every person makaug could not serve straight away, in one place.
 *
 * Sources (copied in, never duplicated — source_ref is the source row):
 *   whatsapp         property_leads (WhatsApp search with no match)
 *   website_form     property_requests ("Tell us what you need" / "Looking for…")
 *   property_finder  property_need_requests (seeker / student dashboards)
 *   ask_ai           leads with source ask_ai_zero_result (Ask AI found nothing)
 *
 * Each request is due to an agent within 24 hours. Staff send it to a
 * registered agent (one WhatsApp, edited and previewed first), record what the
 * agent said, and when a matching property is approved later the desk flags
 * it so the person can be sent the link. A daily report goes out at 07:00
 * Kampala time with what is new, what is overdue and what is waiting.
 */

const logger = require('../config/logger');
const { startStaggeredInterval } = require('../utils/schedulerStagger');
const { observeJob } = require('../utils/memoryLog');
const { runBackgroundWork } = require('../config/database');
const { deliverWhatsapp } = require('./leadHandoffService');
const { sendSupportEmail } = require('./emailService');
const { logNotification } = require('./notificationLogService');
const {
  buildAgentReferralMessage,
  cleanSaid,
  listReferralAgents,
  loadReferralAgent,
  notifyClientsOfReferral,
  buildClientReferralMessage,
  withLiveMatches,
  withAreaCoverage,
  wantPhrase
} = require('./leadReferralService');

const SOURCES = Object.freeze({
  whatsapp: 'WhatsApp',
  website_form: 'Website form',
  property_finder: 'Property finder',
  student: 'Student finder',
  ask_ai: 'Ask AI'
});

const RESPONSES = Object.freeze({
  awaiting: 'Waiting for agent',
  has_property: 'Agent has a property',
  contacted_client: 'Agent contacted the client',
  no_match: 'Agent has nothing',
  no_response: 'Agent did not respond',
  deal_done: 'Deal done'
});

const ARCHIVE_REASONS = Object.freeze(['old', 'duplicate', 'spam', 'fulfilled', 'not_serious', 'not_a_request', 'other']);

function text(value, fallback = '') {
  const cleaned = String(value ?? '').trim();
  return cleaned || fallback;
}

function siteUrl() {
  return text(process.env.PUBLIC_SITE_URL || process.env.PUBLIC_BASE_URL || process.env.APP_BASE_URL, 'https://makaug.com').replace(/\/+$/, '');
}

function money(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1e9) return `UGX ${(n / 1e9).toFixed(n % 1e9 ? 1 : 0)}bn`;
  if (n >= 1e6) return `UGX ${(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}m`;
  return `UGX ${Math.round(n).toLocaleString('en-UG')}`;
}

// The SQL every source shares: a sensible "want", an area that is a place (the
// WhatsApp parser sometimes stores a whole sentence there), what they said
// without the bot's own bookkeeping, and the last nine digits of the phone.
const WANT_SQL = (col) => `(CASE
  WHEN LOWER(COALESCE(${col}, '')) IN ('rent', 'rental', 'to_rent', 'for_rent') THEN 'rent'
  WHEN LOWER(COALESCE(${col}, '')) IN ('sale', 'buy', 'for_sale', 'house', 'home') THEN 'sale'
  WHEN LOWER(COALESCE(${col}, '')) IN ('land', 'plot', 'plots') THEN 'land'
  WHEN LOWER(COALESCE(${col}, '')) IN ('commercial', 'office', 'shop', 'warehouse') THEN 'commercial'
  WHEN LOWER(COALESCE(${col}, '')) IN ('student', 'students', 'hostel') THEN 'student'
  WHEN LOWER(COALESCE(${col}, '')) IN ('short_term', 'short-term', 'shortstay', 'short_stay') THEN 'short_term'
  ELSE 'any' END)`;
const AREA_IS_SENTENCE_SQL = (col) => `(LENGTH(TRIM(COALESCE(${col}, ''))) > 40
  OR COALESCE(ARRAY_LENGTH(REGEXP_SPLIT_TO_ARRAY(TRIM(COALESCE(${col}, '')), '\\s+'), 1), 0) > 5
  OR COALESCE(${col}, '') ~* '(makaug|looking for|i''m|i am|please|help me|\\?)')`;
const AREA_SQL = (col) => `(CASE
  WHEN NULLIF(TRIM(COALESCE(${col}, '')), '') IS NULL THEN NULL
  WHEN LOWER(TRIM(${col})) IN ('any', 'anywhere', 'any area', 'uganda') THEN NULL
  WHEN ${AREA_IS_SENTENCE_SQL(col)} THEN NULL
  ELSE INITCAP(TRIM(${col})) END)`;
const SAID_SQL = (col) => `NULLIF(TRIM(REGEXP_REPLACE(COALESCE(${col}, ''),
  '^(No approved listings found for (natural )?query( in [a-z_]+)?:\\s*|Auto-captured[^.]*\\.?\\s*|WhatsApp property request had no exact match\\.?\\s*)', '', 'i')), '')`;
const PHONE_KEY_SQL = (col) => `NULLIF(RIGHT(REGEXP_REPLACE(COALESCE(${col}, ''), '\\D', '', 'g'), 9), '')`;

/**
 * Copy new requests from every source into demand_leads. Safe to run as often
 * as you like.
 */
// Numbers that are makaug itself or its own team testing the bot — never leads.
let extraInternalPhones = [];
function internalPhoneKeys() {
  return String([
    process.env.LEAD_DESK_EXCLUDE_PHONES,
    process.env.AI_CEO_OWNER_PHONES,
    process.env.AI_CEO_PHONE_TEST_OWNER,
    process.env.AI_CEO_REPORT_WHATSAPP_RECIPIENTS,
    process.env.MAKAUG_WHATSAPP_NUMBER,
    process.env.MAKAUG_WHATSAPP_NUMBERS,
    process.env.WHATSAPP_BUSINESS_NUMBER,
    process.env.AGENT_HELP_CONTACT_PHONE || '256709402189',
    ...extraInternalPhones,
    '256780863394'
  ].filter(Boolean).join(','))
    .split(/[,;\s]+/)
    .map((v) => v.replace(/\D/g, '').slice(-9))
    .filter((v) => v.length === 9);
}

// A real person's number: digits only (spaces, + and dashes allowed), 9–15
// digits, and none of the self-test markers the bot's simulator writes.
const REAL_PHONE_SQL = (col) => `(COALESCE(${col}, '') !~* '(dryrun|sim-|selftest|self-test|test)'
  AND COALESCE(${col}, '') !~ '[A-Za-z:]'
  AND LENGTH(REGEXP_REPLACE(COALESCE(${col}, ''), '\\D', '', 'g')) BETWEEN 9 AND 15)`;
const NOT_INTERNAL_SQL = (col) => `(COALESCE(${PHONE_KEY_SQL(col)}, '') <> ALL($2::text[]))`;

// How fast a request must reach an agent. Default 2 hours.
function slaHours() {
  const h = Number(process.env.LEAD_DESK_SLA_HOURS || 2);
  return Number.isFinite(h) && h > 0 ? Math.min(h, 72) : 2;
}

// Short-term stay leads expire fast: guests often need a place tonight or tomorrow.
// Default SLA is 60 minutes (30 minutes when check-in is same-day or next-day).
function shortStaySlaMinutes(urgent = false) {
  const raw = urgent
    ? Number(process.env.LEAD_DESK_SHORT_TERM_URGENT_SLA_MINUTES || 30)
    : Number(process.env.LEAD_DESK_SHORT_TERM_SLA_MINUTES || 60);
  const fallback = urgent ? 30 : 60;
  return Number.isFinite(raw) && raw >= 5 ? Math.min(Math.round(raw), 720) : fallback;
}

const SHORT_STAY_URGENT_WORDS = /\b(today|tonight|this\s+evening|this\s+afternoon|right\s+now|asap|urgent|tomorrow|check[\s-]?in\s+today|check[\s-]?in\s+tomorrow|checking\s+in\s+today|checking\s+in\s+tomorrow|leero|enkya|leo|kesho)\b/i;

function kampalaDateKey(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala' }).format(date);
}

function detectShortStayUrgency(lead = {}, now = new Date()) {
  const want = text(lead.want, 'any').toLowerCase();
  if (want !== 'short_term') {
    return { isShortTerm: false, urgent: false, slaMinutes: Math.round(slaHours() * 60), reason: null };
  }
  const meta = lead.metadata && typeof lead.metadata === 'object' ? lead.metadata : {};
  const combined = [lead.message, meta.query_text, meta.dates, meta.check_in].map((v) => text(v)).filter(Boolean).join(' ');
  if (SHORT_STAY_URGENT_WORDS.test(combined)) {
    return { isShortTerm: true, urgent: true, slaMinutes: shortStaySlaMinutes(true), reason: 'same_or_next_day_phrase' };
  }
  // Check explicit YYYY-MM-DD check-in dates in metadata or message.
  const todayKey = kampalaDateKey(now);
  const tomorrowKey = kampalaDateKey(new Date(now.getTime() + 86_400_000));
  const isoMatches = combined.match(/\b20\d{2}-\d{2}-\d{2}\b/g) || [];
  if (isoMatches.some((d) => d === todayKey || d === tomorrowKey)) {
    return { isShortTerm: true, urgent: true, slaMinutes: shortStaySlaMinutes(true), reason: 'same_or_next_day_date' };
  }
  return { isShortTerm: true, urgent: false, slaMinutes: shortStaySlaMinutes(false), reason: 'standard_short_stay' };
}

async function applyShortStaySla(db, leadIds = null) {
  const params = [];
  let where = "first_sent_at IS NULL AND archived_at IS NULL AND want = 'short_term'";
  if (Array.isArray(leadIds) && leadIds.length) {
    params.push(leadIds);
    where += ' AND id = ANY($1::uuid[])';
  }
  const rows = await db.query(
    `SELECT id, want, message, asked_at, due_at, metadata FROM demand_leads WHERE ${where} LIMIT 500`,
    params
  ).catch(() => ({ rows: [] }));
  let updated = 0;
  for (const row of (rows.rows || [])) {
    const u = detectShortStayUrgency(row);
    const askedAt = row.asked_at ? new Date(row.asked_at) : new Date();
    const targetDue = new Date(askedAt.getTime() + u.slaMinutes * 60_000);
    const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
    const needsUpdate = !row.due_at
      || Math.abs(new Date(row.due_at).getTime() - targetDue.getTime()) >= 60_000
      || Boolean(meta.short_stay_urgent) !== u.urgent
      || Number(meta.sla_minutes) !== u.slaMinutes;
    if (!needsUpdate) continue;
    await db.query(
      `UPDATE demand_leads
          SET due_at = asked_at + make_interval(mins => $2::int),
              metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('short_stay_urgent', $3::boolean, 'sla_minutes', $2::int)
        WHERE id = $1`,
      [row.id, u.slaMinutes, u.urgent]
    );
    updated += 1;
  }
  return updated;
}

// --- Is this a real property request? ---------------------------------------
// The WhatsApp bot logs a "search with no match" whenever it could not find a
// listing for what someone typed — including "thanks", "please do", "reply in
// Luganda" or an agency pasting its own advert. Those are not people wanting
// property, so they are taken off the desk (reason not_a_request, restorable).
const PROPERTY_WORDS = /\b(house|houses|home|homes|rent|rental|renting|let|lease|buy|buying|sale|sell|selling|land|plot|plots|acre|acres|decimal|apartment|apartments|flat|flats|room|rooms|bedroom|bedrooms|bed|hostel|office|shop|warehouse|commercial|property|properties|bungalow|mansion|villa|condo|estate|nyumba|shamba|chumba|kiwanja|ardhi|kupangisha|kukodisha|kununua|ennyumba|enyumba|enju|ttaka|okupangisa|okugula|okuguula|ekisenge|amayumba)\b/i;
const LANGUAGE_REQUEST = /\b(language|languages|luganda|lunganda|rukiga|runyankole|runyankore|swahili|kiswahili|acholi|lusoga|amharic|arabic|respond in|reply in|response in|chat in|speak)\b/i;
const ADVERT_TEXT = /\b(welcome to|we specialize|we specialise|our services|contact us (on|at)|call us|follow us|#\w+)/i;
const BOT_BOOKKEEPING = /^(No approved listings found[^:.]*[:.]?\s*|Auto-captured[^.]*\.?\s*|WhatsApp property request had no exact match\.?\s*)/i;

let locationRegistry = null;
function resolvePlace(textValue) {
  const value = text(textValue);
  if (!value) return null;
  try {
    locationRegistry = locationRegistry || require('../utils/ugandaLocationRegistry');
    const direct = locationRegistry.resolveCanonicalUgandaLocation(value);
    if (direct?.status === 'matched' && direct.match) return direct.match;
    const fromText = typeof locationRegistry.resolveCanonicalUgandaLocationFromText === 'function'
      ? locationRegistry.resolveCanonicalUgandaLocationFromText(value) : null;
    if (fromText?.status === 'matched' && fromText.match) return fromText.match;
    if (fromText && fromText.name && !fromText.status) return fromText;
  } catch (_ignored) { /* registry unavailable */ }
  return null;
}

function judgeDemandLead(lead = {}) {
  const raw = lead.metadata || {};
  const said = text(lead.message).replace(BOT_BOOKKEEPING, '').trim();
  const areaText = text(lead.area);
  const all = `${areaText} ${said}`.trim();
  const place = resolvePlace(areaText) || resolvePlace(said);
  const hasPropertyWord = PROPERTY_WORDS.test(all);
  const hasWant = text(lead.want) && lead.want !== 'any';
  if (ADVERT_TEXT.test(said) && said.length > 60) return { keep: false, why: 'an advert, not a request' };
  if (LANGUAGE_REQUEST.test(all) && !hasPropertyWord) return { keep: false, why: 'asked about language, not property' };
  if (!hasPropertyWord && !hasWant && !place) return { keep: false, why: 'no property or place mentioned' };
  if (!hasPropertyWord && !hasWant && place && said && !resolvePlace(areaText) && said.split(/\s+/).length > 4) {
    return { keep: false, why: 'conversation, not a request' };
  }
  // Not a place: a time stamp, a number, a language, or the request itself ("Natafuta shamba", "To rent").
  const phraseNotPlace = !resolvePlace(areaText) && (PROPERTY_WORDS.test(areaText) || /\b(natafuta|nahitaji|nyenda|njagala|ninyenda|handika|to rent|for sale|forwarded)\b/i.test(areaText));
  const junkArea = !areaText || /\d{1,2}:\d{2}|^\d+$|\b(am|pm)\b/i.test(areaText) || LANGUAGE_REQUEST.test(areaText) || phraseNotPlace;
  return { keep: true, area: place ? text(place.name) : (junkArea ? null : areaText), clearArea: junkArea && !place, message: said || null };
}

async function screenWhatsappDemand(db) {
  const rows = await db.query(
    `SELECT id, source, want, area, message, metadata
       FROM demand_leads
      WHERE source = 'whatsapp' AND archived_at IS NULL AND first_sent_at IS NULL
        AND (COALESCE(metadata->>'screened', '') = '' OR (metadata->>'screened' = 'ok' AND COALESCE(metadata->>'screen_version', '') <> '2'))
      ORDER BY asked_at DESC LIMIT 500`
  ).catch(() => ({ rows: [] }));
  let removed = 0;
  for (const lead of rows.rows) {
    const verdict = judgeDemandLead(lead);
    if (!verdict.keep) {
      await db.query(
        `UPDATE demand_leads SET archived_at = NOW(), archived_reason = 'not_a_request', archived_by = 'screening',
                metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('screened', 'not_a_request', 'screen_reason', $2::text, 'status_before_removal', status),
                status = 'archived'
          WHERE id = $1`, [lead.id, verdict.why]);
      removed += 1;
    } else {
      await db.query(
        `UPDATE demand_leads SET area = CASE WHEN $4::boolean THEN NULL ELSE COALESCE($2, area) END, message = COALESCE($3, message),
                metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('screened', 'ok', 'screen_version', '2')
          WHERE id = $1`, [lead.id, verdict.area, verdict.message, Boolean(verdict.clearArea)]);
    }
  }
  return removed;
}

async function loadExtraInternalPhones(db) {
  try {
    // The people who confirm payments, and the staff added to Agent 007 in
    // King: when one of them tries the assistant out, it is not a lead.
    const rows = await db.query(`SELECT value FROM billing_settings WHERE key IN ('confirmers', 'agent007_staff')`);
    extraInternalPhones = rows.rows
      .flatMap((row) => (Array.isArray(row?.value) ? row.value : []))
      .map((c) => String(c?.phone || ''))
      .filter(Boolean);
  } catch (_ignored) { /* table may not exist yet */ }
}

let fullSyncDone = false;

// After a restart the desk already holds everything synced before, and every
// insert below skips rows it already has. So the first sync in a process only
// looks back from the newest lead on the desk (plus a 3-day margin), not a
// whole year. An empty desk, or a forced refresh, still reads the full window.
async function firstSyncDays(db, days) {
  try {
    const result = await db.query('SELECT MAX(asked_at) AS at FROM demand_leads');
    const at = result.rows[0]?.at ? new Date(result.rows[0].at) : null;
    if (!at || Number.isNaN(at.getTime())) return days;
    const since = Math.ceil((Date.now() - at.getTime()) / 86_400_000) + 3;
    return Math.max(3, Math.min(Number(days) || 365, since));
  } catch (_error) {
    return days;
  }
}

async function syncDemandLeads(db, { days = 365, full = false } = {}) {
  // A forced sync reads the full window; the first sync in a process reads
  // back from the newest lead (see firstSyncDays); after that only three days.
  let effectiveDays;
  if (full) effectiveDays = days;
  else if (!fullSyncDone) effectiveDays = await firstSyncDays(db, days);
  else effectiveDays = Math.min(Number(days) || 3, 3);
  const window = String(Math.max(1, Math.min(730, Number(effectiveDays) || 365)));
  const counts = {};
  await loadExtraInternalPhones(db);
  const internal = internalPhoneKeys();
  const run = async (label, sql) => {
    try {
      const result = await db.query(sql, [window, internal]);
      counts[label] = result.rowCount;
    } catch (error) {
      if (!['42P01', '42703'].includes(error.code)) logger.warn('Lead desk sync failed', { source: label, error: error.message });
      counts[label] = 0;
    }
  };

  await run('whatsapp', `
    INSERT INTO demand_leads (source, source_ref, name, phone, phone_key, email, want, area, budget, message, asked_at, due_at, metadata)
    SELECT 'whatsapp', 'property_leads:' || pl.id,
           NULLIF(pl.name, ''), pl.phone, ${PHONE_KEY_SQL('pl.phone')}, NULLIF(pl.email, ''),
           ${WANT_SQL('pl.category')}, ${AREA_SQL('pl.preferred_area')}, NULLIF(pl.budget, 0)::bigint,
           COALESCE(${SAID_SQL('pl.notes')}, CASE WHEN ${AREA_IS_SENTENCE_SQL('pl.preferred_area')} THEN TRIM(pl.preferred_area) END),
           pl.created_at, pl.created_at + INTERVAL '24 hours',
           jsonb_build_object('raw_area', pl.preferred_area, 'raw_category', pl.category)
             || jsonb_strip_nulls(jsonb_build_object('asked_times', pl.payload->'asked_times', 'asked_again_at', pl.payload->'asked_again_at'))
             || jsonb_strip_nulls(jsonb_build_object('budget_said', pl.payload->'budget_said'))
      FROM property_leads pl
     WHERE pl.purpose = 'search'
       AND pl.created_at >= NOW() - ($1 || ' days')::interval
       AND ${REAL_PHONE_SQL('pl.phone')}
       AND ${NOT_INTERNAL_SQL('pl.phone')}
    ON CONFLICT (source_ref) DO NOTHING`);

  await run('website_form', `
    INSERT INTO demand_leads (source, source_ref, name, phone, phone_key, email, want, area, budget, message, asked_at, due_at)
    SELECT 'website_form', 'property_requests:' || pr.id,
           NULLIF(pr.full_name, ''), pr.phone, ${PHONE_KEY_SQL('pr.phone')}, NULLIF(pr.email, ''),
           ${WANT_SQL('pr.listing_type')}, ${AREA_SQL('pr.preferred_locations')}, NULLIF(pr.max_budget, 0),
           NULLIF(TRIM(pr.requirements), ''), pr.created_at, pr.created_at + INTERVAL '24 hours'
      FROM property_requests pr
     WHERE pr.created_at >= NOW() - ($1 || ' days')::interval
       AND (${REAL_PHONE_SQL('pr.phone')} OR (NULLIF(pr.phone, '') IS NULL AND NULLIF(pr.email, '') IS NOT NULL))
       AND ${NOT_INTERNAL_SQL('pr.phone')}
       AND COALESCE(pr.email, '') !~* '(makaug\\.invalid|@example\\.|test@|qa@)'
    ON CONFLICT (source_ref) DO NOTHING`);

  await run('property_finder', `
    INSERT INTO demand_leads (source, source_ref, name, phone, phone_key, email, want, area, budget, bedrooms, message, asked_at, due_at, metadata)
    SELECT CASE WHEN LOWER(COALESCE(nr.category, '')) = 'student' THEN 'student' ELSE 'property_finder' END,
           'property_need_requests:' || nr.id,
           COALESCE(NULLIF(c.name, ''), NULLIF(TRIM(CONCAT_WS(' ', u.first_name::text, u.last_name::text)), '')),
           COALESCE(NULLIF(c.whatsapp, ''), NULLIF(c.phone, ''), u.phone),
           ${PHONE_KEY_SQL("COALESCE(NULLIF(c.whatsapp, ''), NULLIF(c.phone, ''), u.phone)")},
           COALESCE(NULLIF(c.email, ''), u.email),
           ${WANT_SQL('nr.category')}, ${AREA_SQL("COALESCE(NULLIF(nr.location, ''), nr.campus)")}, NULLIF(nr.budget, 0), nr.bedrooms,
           NULLIF(TRIM(nr.message), ''), nr.created_at, nr.created_at + INTERVAL '24 hours',
           jsonb_build_object('campus', nr.campus, 'property_type', nr.property_type, 'urgency', nr.urgency)
      FROM property_need_requests nr
      LEFT JOIN contacts c ON c.id = nr.contact_id
      LEFT JOIN users u ON u.id::text = nr.user_id::text
     WHERE nr.created_at >= NOW() - ($1 || ' days')::interval
       AND COALESCE(NULLIF(c.whatsapp, ''), NULLIF(c.phone, ''), u.phone, NULLIF(c.email, ''), u.email) IS NOT NULL
       AND (${REAL_PHONE_SQL("COALESCE(NULLIF(c.whatsapp, ''), NULLIF(c.phone, ''), u.phone)")}
            OR COALESCE(NULLIF(c.whatsapp, ''), NULLIF(c.phone, ''), u.phone) IS NULL)
       AND ${NOT_INTERNAL_SQL("COALESCE(NULLIF(c.whatsapp, ''), NULLIF(c.phone, ''), u.phone)")}
    ON CONFLICT (source_ref) DO NOTHING`);

  await run('ask_ai', `
    INSERT INTO demand_leads (source, source_ref, name, phone, phone_key, email, want, area, budget, message, asked_at, due_at)
    SELECT 'ask_ai', 'leads:' || l.id,
           NULLIF(c.name, ''), COALESCE(NULLIF(c.whatsapp, ''), c.phone),
           ${PHONE_KEY_SQL("COALESCE(NULLIF(c.whatsapp, ''), c.phone)")}, NULLIF(c.email, ''),
           ${WANT_SQL('l.category')}, ${AREA_SQL('l.location')}, l.budget,
           NULLIF(TRIM(l.message), ''), l.created_at, l.created_at + INTERVAL '24 hours'
      FROM leads l
      LEFT JOIN contacts c ON c.id = l.contact_id
     WHERE l.source = 'ask_ai_zero_result'
       AND COALESCE(l.is_test, FALSE) = FALSE
       AND l.created_at >= NOW() - ($1 || ' days')::interval
       AND COALESCE(NULLIF(c.whatsapp, ''), NULLIF(c.phone, ''), NULLIF(c.email, '')) IS NOT NULL
       AND (${REAL_PHONE_SQL("COALESCE(NULLIF(c.whatsapp, ''), c.phone)")} OR COALESCE(NULLIF(c.whatsapp, ''), c.phone) IS NULL)
       AND ${NOT_INTERNAL_SQL("COALESCE(NULLIF(c.whatsapp, ''), c.phone)")}
    ON CONFLICT (source_ref) DO NOTHING`);

  // Self-test traffic and makaug's own numbers that got in before the filters.
  await run('purged_test_traffic', `
    DELETE FROM demand_leads
     WHERE first_sent_at IS NULL
       AND $1::text IS NOT NULL
       AND (
         (phone IS NOT NULL AND NOT ${REAL_PHONE_SQL('phone')})
         OR COALESCE(phone_key, '') = ANY($2::text[])
       )`);

  // Searches already sent from the old demand panel keep their history.
  await run('legacy_referrals', `
    WITH legacy AS (
      SELECT dl.id AS demand_lead_id, pl.payload->'last_referral' AS r
        FROM demand_leads dl
        JOIN property_leads pl ON dl.source_ref = 'property_leads:' || pl.id
       WHERE pl.payload ? 'last_referral'
         AND NOT EXISTS (SELECT 1 FROM demand_lead_referrals x WHERE x.demand_lead_id = dl.id)
    ), inserted AS (
      INSERT INTO demand_lead_referrals (demand_lead_id, agent_id, agent_name, sent_at, sent_by)
      SELECT demand_lead_id,
             CASE WHEN (r->>'agent_id') ~* '^[0-9a-f-]{36}$' THEN (r->>'agent_id')::uuid END,
             r->>'agent_name',
             CASE WHEN (r->>'at') ~ '^\d{4}-\d{2}-\d{2}' THEN (r->>'at')::timestamptz ELSE NOW() END,
             r->>'by'
        FROM legacy
      RETURNING demand_lead_id, sent_at
    )
    UPDATE demand_leads dl
       SET status = CASE WHEN dl.status = 'new' THEN 'sent_to_agent' ELSE dl.status END,
           first_sent_at = COALESCE(dl.first_sent_at, i.sent_at),
           last_sent_at = GREATEST(COALESCE(dl.last_sent_at, i.sent_at), i.sent_at)
      FROM inserted i
     WHERE dl.id = i.demand_lead_id
       AND $1::text IS NOT NULL AND $2::text[] IS NOT NULL`);

  try {
    counts.screened_out = await screenWhatsappDemand(db);
  } catch (error) {
    logger.warn('Lead desk screening failed', { error: error.message });
  }

  // Every unsent non-short-stay request runs on the current target (LEAD_DESK_SLA_HOURS);
  // short-stay leads use their tighter 30m/60m response SLA.
  try {
    await db.query(
      `UPDATE demand_leads SET due_at = asked_at + make_interval(hours => $1::int)
        WHERE first_sent_at IS NULL AND archived_at IS NULL
          AND want <> 'short_term'
          AND due_at IS DISTINCT FROM asked_at + make_interval(hours => $1::int)`,
      [Math.round(slaHours())]
    );
    await applyShortStaySla(db);
  } catch (error) {
    logger.warn('Lead desk due-time update failed', { error: error.message });
  }
  fullSyncDone = true;
  return counts;
}

/**
 * Infer specific want ('rent' | 'sale' | 'land' | 'commercial' | 'student') from
 * request text when stored want is 'any' or missing.
 */
function inferWantFromText(message = '', currentWant = 'any') {
  const w = text(currentWant, 'any').toLowerCase();
  if (w && w !== 'any') return w;
  const s = text(message).toLowerCase();
  if (!s) return 'any';
  if (/\b(hostel|student|campus|university)\b/i.test(s)) return 'student';
  if (/\b(office|shop|warehouse|commercial|retail|arcade|showroom|clinic|salon)\b/i.test(s)) return 'commercial';
  if (/\b(land|plot|plots|acre|acres|decimal|decimals|shamba|kiwanja|ttaka|ardhi|farm)\b/i.test(s)
      && !/\b(rent|to\s+let|rental|muzigo|bedroom|apartment|flat|room)\b/i.test(s)) {
    return 'land';
  }
  if (/\b(for\s+rent|to\s+rent|to\s+let|renting|rental|rentals|muzigo|per\s+month|\/month|okupangisa|kupangisha|kukodisha|single\s+(?:self\s+contained\s+)?room|self\s+contained\s+room|studio|bed\s*sitter)\b/i.test(s)
      || (/\brent\b/i.test(s) && !/\b(for\s+sale|to\s+buy|on\s+sale)\b/i.test(s))) {
    return 'rent';
  }
  if (/\b(for\s+sale|to\s+buy|buying|on\s+sale|purchase|okugula|okuguula|kununua)\b/i.test(s)) {
    return 'sale';
  }
  return 'any';
}

/**
 * Infer transaction intent ('rent' | 'sale' | null) for commercial or ambiguous requests/listings.
 */
function inferDealIntentFromText(str = '', pricePeriod = '', priceUgx = null) {
  const s = text(str).toLowerCase();
  const period = text(pricePeriod).toLowerCase();
  if (['month', 'monthly', 'per_month', 'year', 'yearly', 'quarter'].includes(period)) return 'rent';
  const saysRent = /\b(for\s+rent|to\s+rent|to\s+let|for\s+lease|rental|per\s+month|\/month|monthly|office\s+space\s+for\s+rent|as\s+an\s+office)\b/i.test(s);
  const saysSale = /\b(for\s+sale|on\s+sale|quick\s+sale|to\s+buy|buying|selling|bank\s+sale|titled|mailo|freehold)\b/i.test(s);
  if (saysRent && !saysSale) return 'rent';
  if (saysSale && !saysRent) return 'sale';
  if (['once', 'plot', 'acre', 'total'].includes(period)) return 'sale';
  if (Number.isFinite(priceUgx) && priceUgx >= 100_000_000 && !saysRent) return 'sale';
  return null;
}

function inferBedroomsFromText(message = '', explicitBedrooms = null) {
  const n = Number(explicitBedrooms);
  if (Number.isFinite(n) && n > 0 && n <= 20) return Math.round(n);
  const s = text(message).toLowerCase();
  if (!s) return null;
  if (/\b(single\s+(?:self\s+contained\s+)?room|studio|bedsitter|bed\s*sitter|one\s+room|1\s+room)\b/i.test(s)) return 1;
  const m = s.match(/\b(\d{1,2})\s*(?:bed(?:room)?s?|br|bhk)\b/i);
  if (m) {
    const parsed = Number(m[1]);
    if (parsed >= 1 && parsed <= 15) return parsed;
  }
  const wordMap = { one: 1, two: 2, three: 3, four: 4, five: 5 };
  const wm = s.match(/\b(one|two|three|four|five)\s*[-]?\s*bed(?:room)?s?\b/i);
  if (wm) return wordMap[wm[1].toLowerCase()] || null;
  return null;
}

function usdToUgxRate() {
  const rate = Number(process.env.USD_TO_UGX_RATE || 3700);
  return Number.isFinite(rate) && rate > 1000 ? rate : 3700;
}

function priceInUgx(price, currency = 'UGX') {
  const n = Number(price);
  if (!Number.isFinite(n) || n <= 0) return null;
  const cur = text(currency, 'UGX').toUpperCase();
  if (cur === 'USD' || cur === '$') return Math.round(n * usdToUgxRate());
  if (cur === 'UGX' || cur === 'USH' || cur === '') return Math.round(n);
  return null;
}

function buildAreaMatchers(lead = {}) {
  const rawNames = new Set();
  if (lead.area) rawNames.add(text(lead.area));
  const rawArea = text(lead.metadata?.raw_area || '');
  if (rawArea) {
    for (const part of rawArea.split(/[,\/|&]+|\bor\b/i)) {
      const cleaned = text(part);
      if (cleaned && cleaned.length >= 3 && cleaned.length <= 50) rawNames.add(cleaned);
    }
  }
  const exact = new Set();
  const nearby = new Set();
  let reg = null;
  try { reg = require('../utils/ugandaLocationRegistry'); } catch (_e) { reg = null; }
  for (const name of rawNames) {
    const low = name.toLowerCase();
    exact.add(low);
    if (reg) {
      try {
        const resolved = reg.resolveCanonicalUgandaLocation(name);
        if (resolved) {
          if (resolved.name) exact.add(String(resolved.name).toLowerCase());
          if (resolved.key) exact.add(String(resolved.key).toLowerCase());
          const aliases = typeof reg.aliasesForCanonicalLocation === 'function' ? reg.aliasesForCanonicalLocation(resolved) : [];
          for (const al of (aliases || [])) exact.add(String(al).toLowerCase());
          if (typeof reg.canonicalLocationSearchScope === 'function') {
            const scope = reg.canonicalLocationSearchScope(name, { radiusKm: 5 });
            for (const near of (scope?.nearbyNames || scope?.areas || [])) {
              const nl = String(near || '').toLowerCase().trim();
              if (nl && !exact.has(nl)) nearby.add(nl);
            }
          }
        }
      } catch (_e) { /* ignore registry edge cases */ }
    }
  }
  return { exact, nearby };
}

// "A fully furnished 2-bedroom for a month" (25 Dec 2026) was sent a newly
// built flat in Kira whose advert never says furnished (28 Dec 2026). A
// furnished request is matched only with places that say they are furnished.
const FURNISHED_WORD = /\b(?:fully\s+|semi[\s-]?)?furnished\b/i;
const UNFURNISHED_WORD = /\bun-?furnished\b|\bnot\s+furnished\b|\bno\s+furniture\b/i;

function leadWantsFurnished(message = '') {
  const said = text(message);
  return FURNISHED_WORD.test(said) && !UNFURNISHED_WORD.test(said);
}

function listingSaysFurnished(listing = {}) {
  const said = `${text(listing.title)} ${text(listing.description)}`;
  return FURNISHED_WORD.test(said) && !UNFURNISHED_WORD.test(said);
}

/** One person, however many entries they have on the desk. */
function leadPersonKey(lead = {}) {
  return text(lead.phone_key) || String(lead.phone || '').replace(/\D/g, '').slice(-9);
}

/**
 * What one person has said, taken together. 28 Dec 2026: "Am looking for a
 * studio in Ntinda" and, seven minutes later, the same with "budget 300k" were
 * two entries on the desk. The first had no budget, so it was matched with a
 * flat at 1.5M a month, and she was sent that. An entry without a budget takes
 * the one the same person gave for the same kind of place, nearest in time.
 */
const SAME_PERSON_BUDGET_MS = 30 * 24 * 3600 * 1000;
function withBudgetThePersonGave(leads = [], alsoSaid = []) {
  const given = new Map();
  for (const lead of [...leads, ...alsoSaid]) {
    const key = leadPersonKey(lead);
    if (!key || !(Number(lead.budget) > 0)) continue;
    if (!given.has(key)) given.set(key, []);
    given.get(key).push(lead);
  }
  return leads.map((lead) => {
    if (Number(lead.budget) > 0) return lead;
    const want = inferWantFromText(lead.message, lead.want);
    const at = new Date(lead.asked_at || 0).getTime();
    const near = (given.get(leadPersonKey(lead)) || [])
      .filter((other) => String(other.id) !== String(lead.id))
      .map((other) => ({ other, apart: Math.abs(new Date(other.asked_at || 0).getTime() - at), want: inferWantFromText(other.message, other.want) }))
      .filter((row) => row.apart <= SAME_PERSON_BUDGET_MS && (!want || !row.want || want === 'any' || row.want === 'any' || row.want === want))
      .sort((a, b) => a.apart - b.apart)[0];
    return near ? { ...lead, budget: near.other.budget, budget_from_lead_id: near.other.id } : lead;
  });
}

/** The budgets people gave, on every entry they have: an answered or archived one still says what they can pay. */
async function budgetsPeopleGave(db) {
  const rows = await db.query(
    `SELECT id, phone, phone_key, want, message, budget, asked_at
       FROM demand_leads
      WHERE budget > 0 AND phone_key IS NOT NULL
        AND asked_at >= NOW() - INTERVAL '120 days'`
  ).catch(() => ({ rows: [] }));
  return rows.rows || [];
}

/**
 * Pure matching function for a demand lead against an approved live listing.
 * Returns null if not a fit, or { score, exactArea, priceUgx } if it fits.
 */
function scoreLeadListingMatch(lead = {}, listing = {}, areaMatchers = null) {
  if (!listing || String(listing.status || '').toLowerCase() !== 'approved') return null;
  const period = text(listing.price_period).toLowerCase();
  if (['night', 'nightly', 'per_night', 'day', 'daily', 'week', 'weekly'].includes(period)) return null;

  const effectiveWant = inferWantFromText(lead.message, lead.want);
  if (!effectiveWant || effectiveWant === 'any') return null;

  const ltype = text(listing.listing_type).toLowerCase();
  if (effectiveWant === 'student') {
    if (!['student', 'students'].includes(ltype)) return null;
  } else if (ltype !== effectiveWant) {
    return null;
  }

  if (leadWantsFurnished(lead.message) && !listingSaysFurnished(listing)) return null;

  const listingPriceUgx = priceInUgx(listing.price, listing.price_currency);
  if (effectiveWant === 'commercial') {
    const leadDeal = inferDealIntentFromText(lead.message, '', lead.budget ? Number(lead.budget) : null);
    const listingDeal = inferDealIntentFromText(`${listing.title || ''} ${listing.description || ''}`, listing.price_period, listingPriceUgx);
    if (leadDeal && listingDeal && leadDeal !== listingDeal) return null;
  }

  const matchers = areaMatchers || buildAreaMatchers(lead);
  if (!matchers.exact.size) return null;
  const pArea = text(listing.area).toLowerCase();
  const pDistrict = text(listing.district).toLowerCase();
  let exactArea = false;
  let nearbyArea = false;
  for (const needle of matchers.exact) {
    if (!needle) continue;
    if (pArea === needle || pDistrict === needle || (pArea && pArea.includes(needle))) {
      exactArea = true;
      break;
    }
  }
  if (!exactArea && matchers.nearby.size) {
    for (const needle of matchers.nearby) {
      if (pArea === needle || (pArea && pArea.includes(needle))) {
        nearbyArea = true;
        break;
      }
    }
  }
  if (!exactArea && !nearbyArea) return null;

  const budget = Number(lead.budget);
  if (Number.isFinite(budget) && budget > 0) {
    if (!listingPriceUgx || listingPriceUgx > budget * 1.15) return null;
  }

  const wantBeds = inferBedroomsFromText(lead.message, lead.bedrooms);
  const propBeds = Number(listing.bedrooms);
  if (wantBeds && Number.isFinite(propBeds) && propBeds > 0) {
    if (wantBeds === 1 && propBeds > 2) return null;
    if (wantBeds >= 2 && (propBeds < wantBeds - 1 || propBeds > wantBeds + 2)) return null;
  }

  let score = exactArea ? 100 : 60;
  if (wantBeds && propBeds === wantBeds) score += 20;
  if (Number.isFinite(budget) && budget > 0 && listingPriceUgx && listingPriceUgx <= budget) score += 15;
  if (listing.created_at && lead.asked_at && new Date(listing.created_at) > new Date(lead.asked_at)) score += 10;
  return { score, exactArea, priceUgx: listingPriceUgx };
}

/**
 * Find approved live properties (including existing live stock) that fit each open request:
 * same kind (inferring rent/sale/etc. when want='any'), exact/alias/nearby area,
 * commercial rent-vs-sale separation, bedrooms fit, and USD/UGX budget (+15%).
 */
let lastMatchRunAt = null;

async function refreshMatches(db, { force = false } = {}) {
  if (!force && lastMatchRunAt) {
    const newest = await db.query(
      `SELECT MAX(GREATEST(created_at, COALESCE(updated_at, created_at))) AS at FROM properties WHERE LOWER(COALESCE(status, '')) = 'approved'`
    ).catch(() => ({ rows: [{}] }));
    const at = newest.rows[0]?.at ? new Date(newest.rows[0].at) : null;
    if (!at || at <= lastMatchRunAt) return 0;
  }
  lastMatchRunAt = new Date();

  const [leadsRes, propsRes] = await Promise.all([
    db.query(`
      SELECT id, phone, phone_key, want, area, budget, bedrooms, message, asked_at, status, first_sent_at,
             matched_listing_ids, match_checked_at, client_notified_at, metadata
        FROM demand_leads
       WHERE archived_at IS NULL
         AND status NOT IN ('closed', 'client_notified')
         AND asked_at >= NOW() - INTERVAL '90 days'
         AND area IS NOT NULL
    `),
    db.query(`
      SELECT id, title, LEFT(COALESCE(description, ''), 300) AS description,
             listing_type, area, district, price, price_currency, price_period,
             bedrooms, status, created_at
        FROM properties
       WHERE LOWER(COALESCE(status, '')) = 'approved'
       ORDER BY created_at DESC
       LIMIT 20000
    `)
  ]);

  const listings = propsRes.rows || [];
  let changed = 0;

  for (const lead of withBudgetThePersonGave(leadsRes.rows || [], await budgetsPeopleGave(db))) {
    const effectiveWant = inferWantFromText(lead.message, lead.want);
    if (!effectiveWant || effectiveWant === 'any') {
      if ((lead.matched_listing_ids || []).length > 0) {
        const nextStatus = lead.status === 'matched' ? (lead.first_sent_at ? 'sent_to_agent' : 'new') : lead.status;
        await db.query(
          `UPDATE demand_leads SET matched_listing_ids = '{}', match_checked_at = NOW(), status = $2 WHERE id = $1`,
          [lead.id, nextStatus]
        );
        changed += 1;
      }
      continue;
    }
    const matchers = buildAreaMatchers(lead);
    const hits = [];
    for (const listing of listings) {
      const m = scoreLeadListingMatch(lead, listing, matchers);
      if (m) hits.push({ id: listing.id, score: m.score, createdAt: listing.created_at ? new Date(listing.created_at).getTime() : 0 });
    }
    hits.sort((a, b) => (b.score - a.score) || (b.createdAt - a.createdAt));
    const topIds = hits.slice(0, 5).map((h) => h.id);
    const prevIds = Array.isArray(lead.matched_listing_ids) ? lead.matched_listing_ids.map(String) : [];
    const same = prevIds.length === topIds.length && prevIds.every((id, i) => id === String(topIds[i]));
    if (!same || !lead.match_checked_at) {
      const nextStatus = topIds.length > 0 && ['new', 'sent_to_agent'].includes(lead.status)
        ? 'matched'
        : (topIds.length === 0 && lead.status === 'matched' ? (lead.first_sent_at ? 'sent_to_agent' : 'new') : lead.status);
      await db.query(
        `UPDATE demand_leads
            SET matched_listing_ids = $2::uuid[],
                match_checked_at = NOW(),
                status = $3
          WHERE id = $1`,
        [lead.id, topIds, nextStatus]
      );
      changed += 1;
    }
  }

  await db.query(`
    UPDATE demand_leads
       SET matched_listing_ids = '{}',
           status = CASE WHEN status = 'matched' THEN CASE WHEN first_sent_at IS NOT NULL THEN 'sent_to_agent' ELSE 'new' END ELSE status END
     WHERE CARDINALITY(matched_listing_ids) > 0
       AND client_notified_at IS NULL
       AND (area IS NULL OR asked_at < NOW() - INTERVAL '90 days')`).catch(() => {});

  return changed;
}

/**
 * Immediate non-blocking hook called when a property is approved/published.
 * Matches it against open demand leads right away and auto-queues WhatsApp
 * notifications for eligible leads inside the 7-day window (deduped & respecting opt-out).
 */
async function onListingApproved(db, listingId, { autoNotify = null, waitsForThem = waitsForThemByDefault } = {}) {
  if (!UUID_RE.test(String(listingId || ''))) return { matched: 0, notified: 0, skipped_outside_7d: 0 };
  const propRes = await db.query(
    `SELECT id, title, LEFT(COALESCE(description, ''), 300) AS description,
            listing_type, area, district, price, price_currency, price_period,
            bedrooms, status, created_at
       FROM properties
      WHERE id = $1::uuid AND LOWER(COALESCE(status, '')) = 'approved'
      LIMIT 1`,
    [listingId]
  );
  const listing = propRes.rows[0];
  if (!listing) return { matched: 0, notified: 0, skipped_outside_7d: 0 };

  const leadsRes = await db.query(`
    SELECT id, name, phone, phone_key, email, want, area, budget, bedrooms, message, asked_at,
           status, first_sent_at, matched_listing_ids, client_notified_at, client_notified_listing_id, metadata
      FROM demand_leads
     WHERE archived_at IS NULL
       AND status NOT IN ('closed')
       AND asked_at >= NOW() - INTERVAL '90 days'
       AND area IS NOT NULL
  `);

  const shouldAutoNotify = typeof autoNotify === 'boolean'
    ? autoNotify
    : String(process.env.LEAD_DESK_AUTO_NOTIFY_MATCH || 'true').toLowerCase() !== 'false';

  let matched = 0;
  let notified = 0;
  let skippedOutside7d = 0;
  // One message for one person, however many entries they have on the desk.
  const told = new Set();

  for (const lead of withBudgetThePersonGave(leadsRes.rows || [], await budgetsPeopleGave(db))) {
    const m = scoreLeadListingMatch(lead, listing);
    if (!m) continue;
    matched += 1;
    const prev = Array.isArray(lead.matched_listing_ids) ? lead.matched_listing_ids.map(String) : [];
    const nextIds = [String(listing.id), ...prev.filter((id) => id !== String(listing.id))].slice(0, 5);
    const nextStatus = ['new', 'sent_to_agent'].includes(lead.status) ? 'matched' : lead.status;
    await db.query(
      `UPDATE demand_leads
          SET matched_listing_ids = $2::uuid[],
              match_checked_at = NOW(),
              status = $3
        WHERE id = $1`,
      [lead.id, nextIds, nextStatus]
    );

    if (!shouldAutoNotify) continue;
    if (!lead.phone) continue;
    if (lead.metadata?.match_opt_out === true) continue;
    const alreadySentIds = Array.isArray(lead.metadata?.notified_listing_ids) ? lead.metadata.notified_listing_ids.map(String) : [];
    if (String(lead.client_notified_listing_id || '') === String(listing.id) || alreadySentIds.includes(String(listing.id))) continue;
    if (told.has(leadPersonKey(lead))) continue;

    if (await waitsForThem(lead.phone)) {
      skippedOutside7d += 1;
      continue;
    }

    const res = await notifyClientOfMatch(db, {
      leadId: lead.id,
      listingId: listing.id,
      actor: 'auto_match',
      waitsForThem
    }).catch((err) => ({ error: err.message }));
    if (res && res.delivered) { notified += 1; told.add(leadPersonKey(lead)); }
  }

  return { matched, notified, skipped_outside_7d: skippedOutside7d };
}

/**
 * Everything the desk screen needs, grouped by what + where.
 */
async function loadDesk(db, { view = 'open', source = '', want = '', limit = 3000 } = {}) {
  const filters = [];
  const values = [];
  if (view === 'archived') filters.push('dl.archived_at IS NOT NULL');
  else if (view === 'all') filters.push('TRUE');
  else filters.push("dl.archived_at IS NULL AND dl.status NOT IN ('closed')");
  if (source && SOURCES[source]) { values.push(source); filters.push(`dl.source = $${values.length}`); }
  if (want) { values.push(want); filters.push(`dl.want = $${values.length}`); }

  const windowDays = (() => {
    try { return require('./whatsappWebBridgeService').wroteWithinDays(); } catch (_e) { return 7; }
  })();
  const leads = await db.query(
    `SELECT dl.*,
            COALESCE(r.items, '[]'::json) AS referrals,
            COALESCE(m.items, '[]'::json) AS matches,
            li.last_inbound_at,
            (li.last_inbound_at IS NOT NULL AND li.last_inbound_at >= NOW() - INTERVAL '${windowDays} days') AS in_7d_window,
            COALESCE(dups.n, 1)::int AS duplicate_count
       FROM demand_leads dl
       LEFT JOIN LATERAL (
         SELECT json_agg(json_build_object(
                  'id', x.id, 'agent_id', x.agent_id, 'agent_name', x.agent_name, 'sent_at', x.sent_at,
                  'response', x.response, 'responded_at', x.responded_at, 'response_notes', x.response_notes,
                  'nudged_at', x.nudged_at) ORDER BY x.sent_at DESC) AS items
           FROM demand_lead_referrals x WHERE x.demand_lead_id = dl.id
       ) r ON TRUE
       LEFT JOIN LATERAL (
         SELECT json_agg(json_build_object(
                  'id', p.id, 'title', p.title, 'price', p.price, 'area', p.area, 'district', p.district,
                  'listing_type', p.listing_type, 'reference', p.inquiry_reference, 'created_at', p.created_at)
                  ORDER BY p.created_at DESC) AS items
           FROM properties p WHERE p.id = ANY(dl.matched_listing_ids)
       ) m ON TRUE
       LEFT JOIN LATERAL (
         SELECT MAX(wm.created_at) AS last_inbound_at
           FROM whatsapp_messages wm
          WHERE dl.phone_key IS NOT NULL
            AND wm.direction = 'inbound'
            AND wm.message_type <> 'call'
            AND RIGHT(REGEXP_REPLACE(wm.user_phone, '\\D', '', 'g'), 9) = dl.phone_key
       ) li ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS n
           FROM demand_leads dl2
          WHERE dl.phone_key IS NOT NULL
            AND dl2.phone_key = dl.phone_key
            AND dl2.archived_at IS NULL
       ) dups ON TRUE
      WHERE ${filters.join(' AND ')}
      ORDER BY dl.asked_at DESC
      LIMIT ${Math.max(1, Math.min(20000, Number(limit) || 3000))}`,
    values
  );

  const now = Date.now();
  const groups = new Map();
  for (const row of leads.rows) {
    const key = `${row.want}|${(row.area || '').toLowerCase()}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key, want: row.want, area: row.area || null, leads: [], sources: new Set(),
        budget_min: null, budget_max: null, first_asked_at: row.asked_at, last_asked_at: row.asked_at,
        due_at: null, unsent: 0, awaiting: 0, matches: 0, matches_notified: 0,
        in_7d_window_count: 0, has_duplicate_buyer: false, first_match: null, last_referral: null
      });
    }
    const g = groups.get(key);
    const sent = Boolean(row.first_sent_at);
    const urgency = detectShortStayUrgency(row, new Date(now));
    const isOverdue = !sent && new Date(row.due_at).getTime() < now;
    g.leads.push({
      ...row,
      overdue: isOverdue,
      short_stay_urgent: urgency.urgent,
      sla_minutes: urgency.slaMinutes
    });
    g.sources.add(row.source);
    if (row.budget) {
      g.budget_min = g.budget_min == null ? Number(row.budget) : Math.min(g.budget_min, Number(row.budget));
      g.budget_max = g.budget_max == null ? Number(row.budget) : Math.max(g.budget_max, Number(row.budget));
    }
    if (new Date(row.asked_at) < new Date(g.first_asked_at)) g.first_asked_at = row.asked_at;
    if (new Date(row.asked_at) > new Date(g.last_asked_at)) g.last_asked_at = row.asked_at;
    if (!sent) {
      g.unsent += 1;
      if (!g.due_at || new Date(row.due_at) < new Date(g.due_at)) g.due_at = row.due_at;
    }
    const refs = Array.isArray(row.referrals) ? row.referrals : [];
    g.awaiting += refs.filter((r) => r.response === 'awaiting').length ? 1 : 0;
    if (refs[0] && (!g.last_referral || new Date(refs[0].sent_at) > new Date(g.last_referral.sent_at))) g.last_referral = refs[0];
    if (row.in_7d_window) g.in_7d_window_count += 1;
    if (Number(row.duplicate_count || 1) > 1) g.has_duplicate_buyer = true;
    if (Array.isArray(row.matches) && row.matches.length) {
      if (!row.client_notified_at) {
        g.matches += 1;
        if (!g.first_match) {
          g.first_match = {
            lead_id: row.id,
            listing_id: row.matches[0].id,
            listing_title: row.matches[0].title,
            in_7d_window: Boolean(row.in_7d_window),
            has_phone: Boolean(row.phone)
          };
        }
      } else {
        g.matches_notified += 1;
      }
    }
  }
  const people = (g) => new Set(g.leads.map((l) => l.phone_key || l.email || l.id)).size;
  const list = Array.from(groups.values()).map((g) => ({
    ...g,
    sources: Array.from(g.sources),
    people: people(g),
    asks: g.leads.length,
    overdue: g.leads.some((l) => l.overdue)
  })).sort((a, b) => {
    // Overdue first, then soonest due, then matches waiting, then most recent.
    if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
    if (a.unsent && b.unsent) return new Date(a.due_at) - new Date(b.due_at);
    if (Boolean(a.unsent) !== Boolean(b.unsent)) return a.unsent ? -1 : 1;
    if (Boolean(a.matches) !== Boolean(b.matches)) return a.matches ? -1 : 1;
    return new Date(b.last_asked_at) - new Date(a.last_asked_at);
  });

  const summary = await db.query(`
    SELECT
      COUNT(*) FILTER (WHERE archived_at IS NULL AND status <> 'closed')::int AS open,
      COUNT(*) FILTER (WHERE archived_at IS NULL AND asked_at >= NOW() - INTERVAL '24 hours')::int AS new_today,
      COUNT(*) FILTER (WHERE archived_at IS NULL AND status <> 'closed' AND first_sent_at IS NULL AND due_at >= NOW())::int AS due_soon,
      COUNT(*) FILTER (WHERE archived_at IS NULL AND status <> 'closed' AND first_sent_at IS NULL AND due_at < NOW())::int AS overdue,
      COUNT(*) FILTER (WHERE archived_at IS NULL AND EXISTS (
        SELECT 1 FROM demand_lead_referrals x WHERE x.demand_lead_id = demand_leads.id AND x.response = 'awaiting'))::int AS awaiting_agent,
      COUNT(*) FILTER (WHERE archived_at IS NULL AND CARDINALITY(matched_listing_ids) > 0 AND client_notified_at IS NULL)::int AS matches_to_send,
      COUNT(*) FILTER (WHERE archived_at IS NULL AND first_sent_at >= NOW() - INTERVAL '24 hours')::int AS sent_today,
      COUNT(*) FILTER (WHERE archived_at IS NOT NULL)::int AS removed
    FROM demand_leads`);

  const eligibleMatchesToSend = leads.rows.filter((r) =>
    !r.archived_at && Array.isArray(r.matches) && r.matches.length > 0 && !r.client_notified_at && r.phone && r.in_7d_window
  ).length;
  const overdueShortStays = [];
  let shortTermUrgentOpen = 0;
  for (const g of list) {
    if (g.want !== 'short_term') continue;
    for (const l of g.leads) {
      if (l.short_stay_urgent && !l.first_sent_at) shortTermUrgentOpen += 1;
      if (l.overdue) overdueShortStays.push(l);
    }
  }
  overdueShortStays.sort((a, b) => {
    if (Boolean(a.short_stay_urgent) !== Boolean(b.short_stay_urgent)) return a.short_stay_urgent ? -1 : 1;
    return new Date(a.asked_at) - new Date(b.asked_at);
  });

  return {
    summary: {
      ...summary.rows[0],
      eligible_matches_to_send: eligibleMatchesToSend,
      wrote_within_days: windowDays,
      sla_hours: slaHours(),
      short_term_sla_minutes: shortStaySlaMinutes(false),
      short_term_urgent_sla_minutes: shortStaySlaMinutes(true),
      short_term_overdue: overdueShortStays.length,
      short_term_urgent_open: shortTermUrgentOpen
    },
    overdue_short_stays: overdueShortStays,
    groups: list,
    sources: SOURCES,
    responses: RESPONSES
  };
}

async function loadLeadsByIds(db, ids = []) {
  const clean = (Array.isArray(ids) ? ids : []).map(String).filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 200);
  if (!clean.length) return [];
  const result = await db.query('SELECT * FROM demand_leads WHERE id = ANY($1::uuid[])', [clean]);
  return result.rows;
}

function needFromLeads(leads = []) {
  const first = leads[0] || {};
  const seen = new Set();
  const people = [];
  for (const l of [...leads].sort((a, b) => new Date(b.asked_at) - new Date(a.asked_at))) {
    const key = l.phone_key || l.email || l.id;
    if (seen.has(key) || !l.phone) continue;
    seen.add(key);
    people.push({ name: l.name, phone: l.phone, budget: l.budget, said: cleanSaid(l.message), askedAt: l.asked_at });
  }
  return { type: first.want || 'any', area: first.area || '', people };
}

// Whether what the makaug number sends this person now would only wait in the
// queue: they have not written to us lately (the 7-day rule).
function waitsForThemByDefault(phone) {
  return require('./whatsappWebBridgeService').waitsForThem(phone);
}

/**
 * 23 Nov 2026: a renter was told her request had been passed to an agent who
 * would contact her on WhatsApp, but he had not written to the makaug number
 * for a week, so the request only waited in the queue and he never saw it.
 * An agent the number cannot write to yet is not sent anything from the desk,
 * and nobody is told it was; the desk says why and what to do.
 */
async function unreachableAgentError(agent = {}, waitsForThem = waitsForThemByDefault) {
  if (!agent.whatsapp || !(await waitsForThem(agent.whatsapp))) return null;
  const name = agentGreetingName(agent, '');
  const days = require('./whatsappWebBridgeService').wroteWithinDays();
  const hello = require('./filmLinkService').helloLink();
  return {
    error: `${name || 'This agent'} has not written to the makaug WhatsApp in the last ${days} days, so nothing we send can reach them yet. Nothing was sent and nobody was told. Pick another agent, or ask ${name || 'them'} to tap this link and press send, then send this again: ${hello}`,
    status: 409
  };
}

/**
 * Send (or preview) one WhatsApp to an agent for a set of desk leads.
 */
/**
 * Whether a request is from the agent it would go to. 1 Jan 2027, 19:14 in
 * Kampala: an agent's own words about his plot had become a request, and he
 * was sent "We have a lead for you" with his own number, and told that his
 * request had gone to an agent: himself.
 */
function wroteItThemselves(lead = {}, agent = {}) {
  const key = leadPersonKey(lead).replace(/\D/g, '').slice(-9);
  return key.length === 9 && [agent.whatsapp, agent.phone].some((phone) => String(phone || '').replace(/\D/g, '').slice(-9) === key);
}

async function referLeads(db, {
  ids, agentId, text: overrideText = '', previewTo = '', dryRun = false, actor = 'admin',
  notifyClients = true, clientText = '', waitsForThem = waitsForThemByDefault
}) {
  const loadedAgent = await loadReferralAgent(db, agentId);
  if (!loadedAgent) return { error: 'Pick an approved makaug agent with a WhatsApp number', status: 400 };
  const asked = await loadLeadsByIds(db, ids);
  const leads = asked.filter((lead) => !wroteItThemselves(lead, loadedAgent));
  if (asked.length && !leads.length) {
    return { error: `${loadedAgent.full_name || 'This agent'} wrote this request, so it can't go back to them. Choose another agent, or archive it.`, status: 409, own_request: true };
  }
  const need = needFromLeads(leads);
  if (!need.people.length) return { error: 'None of these leads has a phone number to pass on', status: 400 };
  const agent = await withAreaCoverage(db, loadedAgent, need.area);
  const generated = buildAgentReferralMessage({ agent, need });
  if (dryRun) {
    const sample = (await withLiveMatches({ ...need, people: need.people.slice(0, 1) })).people[0] || {};
    const clientSample = buildClientReferralMessage({ agent, need, person: sample });
    return {
      data: {
        text: generated,
        agent,
        people: need.people.length,
        // One template for everyone: {name} is filled in per person.
        client_text: need.people.length > 1 && text(sample.name)
          ? clientSample.replace(`Hi ${text(sample.name).split(/\s+/)[0]},`, 'Hi {name},')
          : clientSample,
        client_count: Math.min(need.people.length, 10)
      }
    };
  }
  const body = text(overrideText).slice(0, 3500) || generated;
  const to = previewTo || agent.whatsapp;
  if (!previewTo) {
    const unreachable = await unreachableAgentError(agent, waitsForThem);
    if (unreachable) return unreachable;
  }
  const delivery = await deliverWhatsapp({ to, body, kind: previewTo ? 'desk_referral_preview' : 'desk_referral', leadId: null, nonce: Date.now() });
  const delivered = ['queued', 'sent', 'simulated'].includes(delivery.status);
  await logNotification(db, {
    recipientPhone: to,
    channel: 'whatsapp',
    type: previewTo ? 'lead_referral_preview' : 'lead_referral_to_agent',
    status: delivery.status,
    failureReason: delivered ? null : delivery.reason || null,
    payloadSummary: { agent_id: agent.id, agent_name: agent.full_name, actor, desk_leads: leads.length }
  });
  let clients = [];
  if (delivered && notifyClients) {
    // The people who asked are told who has their request (a preview sends
    // one sample to the preview number instead).
    clients = await notifyClientsOfReferral(db, { agent, need, overrideText: clientText, previewTo, actor });
  }
  if (delivered && !previewTo) {
    // Only the people the agent was actually sent (the message lists up to 10).
    const included = new Set(need.people.slice(0, 10).map((p) => String(p.phone || '').replace(/\D/g, '').slice(-9)));
    const sentLeads = leads.filter((l) => l.phone && included.has(String(l.phone_key || l.phone).replace(/\D/g, '').slice(-9)));
    await db.query(
      `INSERT INTO demand_lead_referrals (demand_lead_id, agent_id, agent_name, sent_by, message)
       SELECT UNNEST($1::uuid[]), $2, $3, $4, $5`,
      [sentLeads.map((l) => l.id), agent.id, agent.full_name, actor, body]
    );
    await db.query(
      `UPDATE demand_leads
          SET status = CASE WHEN status IN ('new', 'matched') THEN 'sent_to_agent' ELSE status END,
              first_sent_at = COALESCE(first_sent_at, NOW()),
              last_sent_at = NOW()
        WHERE id = ANY($1::uuid[])`,
      [sentLeads.map((l) => l.id)]
    );
    const told = new Set(clients.filter((c) => ['queued', 'sent', 'simulated'].includes(c.status)).map((c) => String(c.phone).replace(/\D/g, '').slice(-9)));
    if (told.size) {
      await db.query(
        `UPDATE demand_leads SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('client_told_agent_at', NOW(), 'client_told_agent', $2::text)
          WHERE id = ANY($1::uuid[])`,
        [sentLeads.filter((l) => told.has(String(l.phone_key || l.phone).replace(/\D/g, '').slice(-9))).map((l) => l.id), agent.full_name]
      );
    }
  }
  return {
    data: {
      delivery, text: body, agent: { id: agent.id, full_name: agent.full_name }, preview: Boolean(previewTo),
      clients_told: clients.filter((c) => ['queued', 'sent', 'simulated'].includes(c.status)).length,
      clients
    },
    delivered
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LEAD_QUALITIES = Object.freeze(['good_lead', 'converted', 'wrong_area', 'wrong_budget', 'unreachable', 'bad_lead']);

async function recordResponse(db, referralId, { response, notes = '', quality = '' } = {}) {
  if (!UUID_RE.test(String(referralId || ''))) return { error: 'Referral not found', status: 404 };
  if (!RESPONSES[response]) return { error: `response must be one of: ${Object.keys(RESPONSES).join(', ')}`, status: 400 };
  const updated = await db.query(
    `UPDATE demand_lead_referrals
        SET response = $2, responded_at = CASE WHEN $2 = 'awaiting' THEN NULL ELSE NOW() END,
            response_notes = NULLIF($3, '')
      WHERE id = $1::uuid
      RETURNING *`,
    [referralId, response, text(notes).slice(0, 1000)]
  );
  const ref = updated.rows[0];
  if (!ref) return { error: 'Referral not found', status: 404 };
  const leadStatus = { has_property: 'agent_has_property', contacted_client: 'agent_has_property', deal_done: 'closed' }[response];
  const cleanQuality = LEAD_QUALITIES.includes(text(quality).toLowerCase()) ? text(quality).toLowerCase() : '';
  if (leadStatus || cleanQuality) {
    await db.query(
      `UPDATE demand_leads
          SET status = COALESCE($2, status),
              metadata = CASE WHEN $3 <> '' THEN COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('lead_quality', $3::text, 'lead_quality_at', NOW()) ELSE metadata END
        WHERE id = $1 AND archived_at IS NULL`,
      [ref.demand_lead_id, leadStatus || null, cleanQuality]
    );
  }
  return { data: ref };
}

function buildNudgeMessage({ referral, lead }) {
  const first = agentGreetingName({ id: referral.agent_id, full_name: referral.agent_name }, 'there');
  const when = new Date(referral.sent_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const where = lead.area ? ` in ${lead.area}` : '';
  return [
    `Hi ${first}, a quick follow-up from makaug.com.`,
    '',
    `On ${when} we sent you a lead: someone looking for ${wantPhrase(lead.want)}${where}${lead.phone ? ` (${lead.phone})` : ''}.`,
    '',
    'Were you able to reach them, and do you have something that fits? A one-word reply is fine: YES, NO or DONE.',
    '',
    'Thank you,',
    'makaug.com'
  ].join('\n');
}

async function nudgeReferral(db, referralId, { previewTo = '', dryRun = false, actor = 'admin', waitsForThem = waitsForThemByDefault } = {}) {
  if (!UUID_RE.test(String(referralId || ''))) return { error: 'Referral not found', status: 404 };
  const found = await db.query(
    `SELECT r.*, a.full_name, COALESCE(NULLIF(a.whatsapp, ''), a.phone) AS whatsapp
       FROM demand_lead_referrals r LEFT JOIN agents a ON a.id = r.agent_id
      WHERE r.id = $1::uuid`,
    [referralId]
  );
  const referral = found.rows[0];
  if (!referral) return { error: 'Referral not found', status: 404 };
  if (!referral.whatsapp) return { error: 'That agent has no WhatsApp number', status: 400 };
  const lead = (await loadLeadsByIds(db, [referral.demand_lead_id]))[0] || {};
  const body = buildNudgeMessage({ referral, lead });
  if (dryRun) return { data: { text: body } };
  if (!previewTo) {
    const unreachable = await unreachableAgentError({ id: referral.agent_id, full_name: referral.full_name, whatsapp: referral.whatsapp }, waitsForThem);
    if (unreachable) return unreachable;
  }
  const delivery = await deliverWhatsapp({ to: previewTo || referral.whatsapp, body, kind: 'desk_nudge', leadId: null, nonce: Date.now() });
  const delivered = ['queued', 'sent', 'simulated'].includes(delivery.status);
  if (delivered && !previewTo) await db.query('UPDATE demand_lead_referrals SET nudged_at = NOW() WHERE id = $1', [referralId]);
  await logNotification(db, { recipientPhone: previewTo || referral.whatsapp, channel: 'whatsapp', type: 'lead_referral_nudge', status: delivery.status, payloadSummary: { actor, referral_id: referralId } });
  return { data: { delivery, text: body }, delivered };
}

async function archiveLeads(db, { ids = [], reason = 'other', actor = 'admin' } = {}) {
  const why = ARCHIVE_REASONS.includes(reason) ? reason : 'other';
  const clean = (Array.isArray(ids) ? ids : []).map(String).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (!clean.length) return { data: { removed: 0 } };
  const result = await db.query(
    `UPDATE demand_leads SET archived_at = NOW(), archived_reason = $2, archived_by = $3,
            metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('status_before_removal', status),
            status = 'archived'
      WHERE id = ANY($1::uuid[]) AND archived_at IS NULL`,
    [clean, why, actor]
  );
  return { data: { removed: result.rowCount } };
}

async function archiveOlderThan(db, { days = 30, actor = 'admin' } = {}) {
  const d = Math.max(7, Math.min(365, Number(days) || 30));
  const result = await db.query(
    `UPDATE demand_leads SET archived_at = NOW(), archived_reason = 'old', archived_by = $2,
            metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('status_before_removal', status),
            status = 'archived'
      WHERE archived_at IS NULL AND asked_at < NOW() - ($1 || ' days')::interval`,
    [String(d), actor]
  );
  return { data: { removed: result.rowCount, older_than_days: d } };
}

async function restoreLeads(db, { ids = [] } = {}) {
  const clean = (Array.isArray(ids) ? ids : []).map(String).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  const result = await db.query(
    `UPDATE demand_leads
        SET archived_at = NULL, archived_reason = NULL, archived_by = NULL,
            status = COALESCE(NULLIF(metadata->>'status_before_removal', 'archived'),
                              CASE WHEN first_sent_at IS NOT NULL THEN 'sent_to_agent' ELSE 'new' END)
      WHERE id = ANY($1::uuid[])`,
    [clean]
  );
  return { data: { restored: result.rowCount } };
}

function buildClientMatchMessage({ lead = {}, listing = {} }) {
  const first = text(lead.name).split(/\s+/)[0];
  const where = lead.area ? ` in ${lead.area}` : '';
  const when = lead.asked_at ? new Date(lead.asked_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) : '';
  const price = money(listing.price);
  return [
    first ? `Hi ${first}, this is makaug.com.` : 'Hi, this is makaug.com.',
    '',
    `${when ? `On ${when} you` : 'You'} asked us about ${wantPhrase(lead.want)}${where}. A property has come up that may fit:`,
    '',
    `${text(listing.title, 'New listing')}${price ? ` — ${price}` : ''}`,
    `${siteUrl()}/property/${listing.id}`,
    '',
    'Tap the link to see the photos and contact the lister directly.',
    'makaug.com shows you the lister; any viewing or payment is between you and them. Never pay before you have seen the property and its documents.'
  ].join('\n');
}

function buildOutside7dFallback({ lead = {}, listing = {}, body = '' } = {}) {
  const days = (() => {
    try { return require('./whatsappWebBridgeService').wroteWithinDays(); } catch (_e) { return 7; }
  })();
  const helloLink = (() => {
    try { return require('./filmLinkService').helloLink(); } catch (_e) { return ''; }
  })();
  const rawPhone = text(lead.phone);
  const digits = rawPhone.replace(/\D/g, '');
  const dial = digits.startsWith('256') ? `+${digits}` : (digits.startsWith('0') && digits.length === 10 ? `+256${digits.slice(1)}` : (rawPhone || ''));
  return {
    outside_7d_window: true,
    in_7d_window: false,
    wrote_within_days: days,
    lead_id: lead.id || null,
    listing_id: listing.id || null,
    listing_title: listing.title || null,
    name: lead.name || null,
    phone: dial || rawPhone || null,
    email: lead.email || null,
    text: body,
    sms_url: dial ? `sms:${dial}?body=${encodeURIComponent(body)}` : null,
    tel_url: dial ? `tel:${dial}` : null,
    hello_link: helloLink || null
  };
}

async function notifyClientOfMatch(db, {
  leadId, listingId, text: overrideText = '', previewTo = '', dryRun = false, actor = 'admin',
  waitsForThem = waitsForThemByDefault
}) {
  const lead = (await loadLeadsByIds(db, [leadId]))[0];
  if (!lead) return { error: 'Lead not found', status: 404 };
  if (!lead.phone && !previewTo) return { error: 'This person left no phone number', status: 400 };
  if (!previewTo && !dryRun && lead.metadata?.match_opt_out === true) {
    return { error: 'This client opted out of property match alerts', status: 409 };
  }
  const listingRows = await db.query(
    `SELECT id, title, price, area, district, status FROM properties WHERE id = $1::uuid AND LOWER(COALESCE(status, '')) = 'approved'`,
    [listingId]
  ).catch(() => ({ rows: [] }));
  const listing = listingRows.rows[0];
  if (!listing) return { error: 'That listing is not live', status: 400 };
  const prevNotified = Array.isArray(lead.metadata?.notified_listing_ids) ? lead.metadata.notified_listing_ids.map(String) : [];
  if (!previewTo && !dryRun && (String(lead.client_notified_listing_id || '') === String(listing.id) || prevNotified.includes(String(listing.id)))) {
    return { error: 'This client has already been sent that property', status: 409 };
  }
  if (!previewTo && !dryRun && leadPersonKey(lead)) {
    const other = await db.query(
      `SELECT id FROM demand_leads
        WHERE id <> $1 AND phone_key = $2
          AND (client_notified_listing_id = $3::uuid OR COALESCE(metadata->'notified_listing_ids', '[]'::jsonb) @> jsonb_build_array($3::text))
        LIMIT 1`,
      [lead.id, leadPersonKey(lead), String(listing.id)]
    ).catch(() => ({ rows: [] }));
    if ((other.rows || [])[0]) return { error: 'This client has already been sent that property', status: 409 };
  }
  const generated = buildClientMatchMessage({ lead, listing });
  const outside7d = lead.phone ? Boolean(await waitsForThem(lead.phone)) : true;
  if (dryRun) {
    if (outside7d) {
      return { data: buildOutside7dFallback({ lead, listing, body: generated }) };
    }
    return { data: { text: generated, in_7d_window: true, outside_7d_window: false, lead_id: lead.id, listing_id: listing.id } };
  }
  const body = text(overrideText).slice(0, 3000) || generated;
  if (!previewTo && outside7d) {
    const fallback = buildOutside7dFallback({ lead, listing, body });
    return {
      error: `This client has not written to the makaug WhatsApp in the last ${fallback.wrote_within_days} days, so we cannot WhatsApp them (Meta blocks our number). Use Call or SMS instead, then mark them contacted.`,
      status: 409,
      data: fallback
    };
  }
  const to = previewTo || lead.phone;
  const delivery = await deliverWhatsapp({ to, body, kind: previewTo ? 'desk_match_preview' : 'desk_match', leadId: null, nonce: Date.now() });
  const delivered = ['queued', 'sent', 'simulated'].includes(delivery.status);
  await logNotification(db, { recipientPhone: to, channel: 'whatsapp', type: previewTo ? 'demand_match_preview' : 'demand_match_to_client', status: delivery.status, relatedListingId: listing.id, payloadSummary: { actor, demand_lead_id: lead.id } });
  if (delivered && !previewTo) {
    const nextIds = Array.from(new Set([...prevNotified, String(listing.id)]));
    await db.query(
      `UPDATE demand_leads
          SET client_notified_at = NOW(),
              client_notified_listing_id = $2,
              status = 'client_notified',
              metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
                'notified_listing_ids', $3::jsonb,
                'last_match_channel', 'whatsapp',
                'last_match_actor', $4::text
              )
        WHERE id = $1`,
      [lead.id, listing.id, JSON.stringify(nextIds), actor]
    );
  }
  return { data: { delivery, text: body, preview: Boolean(previewTo), in_7d_window: !outside7d }, delivered };
}

const CONTACT_CHANNELS = Object.freeze(['sms', 'call', 'email', 'whatsapp_manual']);

async function markClientContacted(db, { leadId, listingId = '', channel = 'sms', notes = '', actor = 'admin' } = {}) {
  const lead = (await loadLeadsByIds(db, [leadId]))[0];
  if (!lead) return { error: 'Lead not found', status: 404 };
  const cleanChannel = CONTACT_CHANNELS.includes(text(channel).toLowerCase()) ? text(channel).toLowerCase() : 'sms';
  const cleanListingId = UUID_RE.test(String(listingId || '')) ? String(listingId) : (lead.matched_listing_ids?.[0] || null);
  const prevNotified = Array.isArray(lead.metadata?.notified_listing_ids) ? lead.metadata.notified_listing_ids.map(String) : [];
  const nextIds = cleanListingId ? Array.from(new Set([...prevNotified, String(cleanListingId)])) : prevNotified;
  const updated = await db.query(
    `UPDATE demand_leads
        SET client_notified_at = NOW(),
            client_notified_listing_id = COALESCE($2::uuid, client_notified_listing_id),
            status = 'client_notified',
            metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
              'notified_listing_ids', $3::jsonb,
              'contacted_via', $4::text,
              'contacted_by', $5::text,
              'contacted_at', NOW(),
              'contacted_notes', $6::text
            )
      WHERE id = $1
      RETURNING *`,
    [lead.id, cleanListingId, JSON.stringify(nextIds), cleanChannel, actor, text(notes).slice(0, 500)]
  );
  return { data: updated.rows[0] };
}

async function notifyAllEligibleMatches(db, { actor = 'admin', limit = 25, waitsForThem = waitsForThemByDefault } = {}) {
  const cap = Math.max(1, Math.min(100, Number(limit) || 25));
  const rows = await db.query(
    `SELECT id, phone, phone_key, matched_listing_ids, metadata
       FROM demand_leads
      WHERE archived_at IS NULL
        AND status NOT IN ('closed', 'client_notified')
        AND client_notified_at IS NULL
        AND phone IS NOT NULL
        AND CARDINALITY(matched_listing_ids) > 0
        AND COALESCE((metadata->>'match_opt_out')::boolean, FALSE) = FALSE
      ORDER BY asked_at DESC
      LIMIT $1`,
    [cap]
  );
  let sent = 0;
  let skippedOutside7d = 0;
  let failed = 0;
  const results = [];
  const told = new Set();
  for (const lead of (rows.rows || [])) {
    const listingId = lead.matched_listing_ids[0];
    if (!listingId) continue;
    if (leadPersonKey(lead) && told.has(leadPersonKey(lead))) {
      results.push({ lead_id: lead.id, listing_id: listingId, status: 'skipped_same_person' });
      continue;
    }
    if (await waitsForThem(lead.phone)) {
      skippedOutside7d += 1;
      results.push({ lead_id: lead.id, listing_id: listingId, status: 'skipped_outside_7d' });
      continue;
    }
    const res = await notifyClientOfMatch(db, { leadId: lead.id, listingId, actor, waitsForThem });
    if (res && res.delivered) {
      sent += 1;
      told.add(leadPersonKey(lead));
      results.push({ lead_id: lead.id, listing_id: listingId, status: 'sent' });
    } else {
      failed += 1;
      results.push({ lead_id: lead.id, listing_id: listingId, status: 'failed', error: res?.error || 'failed' });
    }
  }
  return { data: { sent, skipped_outside_7d: skippedOutside7d, failed, results } };
}

// The desk refreshes when opened, but never more than once every two minutes:
// matching scans the listings, and the database is small.
let lastRefreshAt = 0;
let refreshInFlight = null;
async function refreshIfStale(db, { maxAgeMs = 120000, force = false } = {}) {
  // Never two refreshes at once: a second caller waits for the running one.
  if (refreshInFlight) {
    await refreshInFlight.catch(() => {});
    if (!force) return { skipped: true };
  }
  if (!force && Date.now() - lastRefreshAt < maxAgeMs) return { skipped: true };
  lastRefreshAt = Date.now();
  refreshInFlight = runBackgroundWork(async () => {
    const synced = await syncDemandLeads(db, { days: 365, full: force });
    const matched = await refreshMatches(db, { force });
    return { synced, matched };
  });
  try {
    return await refreshInFlight;
  } finally {
    refreshInFlight = null;
  }
}

const SOURCE_SHORT = Object.freeze({ whatsapp: 'WA', website_form: 'Web', property_finder: 'Finder', student: 'Student', ask_ai: 'AI' });

/**
 * "• rent in Bweyogerere, sent to <agent> 7 days ago — they have not written
 * to makaug in 7 days, so nothing we send reaches them: call them or send it
 * to another agent". A removed agent, or one our messages wait for, will not
 * answer.
 */
function staleReferralLine(row = {}, now = Date.now()) {
  const days = Math.max(2, Math.floor((now - new Date(row.sent_at).getTime()) / 86400000));
  const what = [row.want && row.want !== 'any' ? row.want : 'a request', row.area ? `in ${row.area}` : ''].filter(Boolean).join(' ');
  const base = `• ${what}${row.agent_name ? `, sent to ${row.agent_name}` : ''} ${days} days ago`;
  if (row.agent_removed_at) {
    const day = new Date(row.agent_removed_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Kampala' });
    return `${base} — they were removed on ${day}: send it to another agent`;
  }
  if (row.agent_quiet === true) {
    return `${base} — they have not written to makaug in 7 days, so nothing we send reaches them: call them or send it to another agent`;
  }
  return base;
}

// What is waiting for somebody, in a word or two, for the morning report.
const WAITING_KIND_WORDS = [
  [/^listing_status_approved$/, 'live'],
  [/^listing_status_pending$/, 'in review'],
  [/^listing_/, 'listing update'],
  [/^short_stay_request$/, 'booking request'],
  [/^(agent_welcome|agent_how_to_post|agent_fee_link_on_approval|explainer_video_|lister_terms_cover)/, 'welcome'],
  // An agent taken off for not paying: the kind note with their payment link.
  [/agent_billing_rejoin$/, 'rejoin note'],
  [/(?:agent|lister)_billing_(?:welcome_back|paid|reinstated)$|pay_link_paid$/, 'payment receipt'],
  [/off_plan_walkthrough_ready$/, 'walkthrough link'],
  [/pay_link|fee_link/, 'payment link']
];

function waitingKindWord(kind = '') {
  const found = WAITING_KIND_WORDS.find(([pattern]) => pattern.test(String(kind || '')));
  return found ? found[1] : 'other';
}

function shortKampalaDay(value) {
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Kampala' });
}

/**
 * "• <agent>: 19 waiting since 25 Nov (18 live, 1 in review) · last wrote
 * 1 Nov". `person` is { name, waiting, since, kinds: { word: count }, lastWrote }.
 */
function waitingForAHelloLine(person = {}) {
  const who = String(person.name || '').trim() || `Number ending ${String(person.tail || '').slice(-3)}`;
  const kinds = Object.entries(person.kinds || {})
    .sort((a, b) => b[1] - a[1])
    .map(([word, count]) => `${count} ${word}`)
    .join(', ');
  const wrote = person.lastWrote ? `last wrote ${shortKampalaDay(person.lastWrote)}` : 'has never written';
  // Taken off makaug, with the note about coming back still waiting for them.
  return `• ${who}${person.removed ? ' (no longer an agent)' : ''}: ${person.waiting} waiting since ${shortKampalaDay(person.since)}${kinds ? ` (${kinds})` : ''} · ${wrote}`;
}

/**
 * Who has messages waiting because they have not written to makaug lately
 * (1 Dec 2026, Arthur). An agent who has not said Hi for a month is not going
 * to start because more piles up: somebody has to help, by ringing them or
 * sending them the link to tap. Notices to staff and the Morning Brief are
 * left out; they lapse after twelve hours anyway. Busiest first.
 *
 * The same afternoon: an agent taken off for not paying, with their rejoin
 * note waiting, is one of them. Their name comes from their old profile.
 */
async function waitingForAHello(db, { limit = 6 } = {}) {
  const bridge = require('./whatsappWebBridgeService');
  if (!bridge.onlyToPeopleWhoWrote()) return [];
  const rows = await db.query(
    `SELECT RIGHT(regexp_replace(COALESCE(q.user_phone, ''), '\\D', '', 'g'), 9) AS tail,
            COALESCE(q.metadata->>'message_kind', '') AS kind,
            MIN(q.user_phone) AS phone,
            COUNT(*)::int AS waiting,
            MIN(q.created_at) AS since
       FROM outbound_message_queue q
      WHERE q.channel = 'whatsapp'
        AND q.status IN ('pending', 'retry')
        AND COALESCE(q.metadata->>'delivery_mode', '') = 'web_bridge'
        AND COALESCE(q.metadata->>'inbound_message_id', '') = ''
        AND NOT ${bridge.lapsesSoonSql('q')}
        AND NOT ${bridge.hasWrittenSql('q')}
      GROUP BY 1, 2
      LIMIT 300`
  ).then((r) => r.rows).catch(() => []);
  const people = new Map();
  for (const row of rows) {
    const tail = String(row.tail || '');
    if (tail.length < 9) continue;
    const person = people.get(tail) || { tail, phone: row.phone, waiting: 0, since: row.since, kinds: {}, name: '', lastWrote: null };
    person.waiting += Number(row.waiting) || 0;
    if (new Date(row.since) < new Date(person.since)) person.since = row.since;
    const word = waitingKindWord(row.kind);
    person.kinds[word] = (person.kinds[word] || 0) + (Number(row.waiting) || 0);
    people.set(tail, person);
  }
  const busiest = [...people.values()]
    .sort((a, b) => b.waiting - a.waiting || new Date(a.since) - new Date(b.since))
    .slice(0, Math.max(1, Number(limit) || 6));
  if (!busiest.length) return [];
  const tails = busiest.map((p) => p.tail);
  // An agent we took off is still a name: the profile they have now first.
  const names = await db.query(
    `SELECT RIGHT(regexp_replace(COALESCE(NULLIF(whatsapp, ''), phone, ''), '\\D', '', 'g'), 9) AS tail, full_name,
            (removed_at IS NOT NULL) AS removed
       FROM agents
      WHERE RIGHT(regexp_replace(COALESCE(NULLIF(whatsapp, ''), phone, ''), '\\D', '', 'g'), 9) = ANY($1::text[])
      ORDER BY (removed_at IS NULL) DESC, created_at DESC`,
    [tails]
  ).then((r) => r.rows).catch(() => []);
  for (const row of names) {
    const person = busiest.find((p) => p.tail === row.tail);
    if (person && !person.name) {
      person.name = String(row.full_name || '').trim();
      person.removed = row.removed === true;
    }
  }
  // When they last wrote, at all: by the number as it is stored, so the index is used.
  const forms = [...new Set(busiest.flatMap((p) => {
    const digits = String(p.phone || '').replace(/\D/g, '');
    return [p.phone, digits, `+${digits}`].filter(Boolean);
  }))];
  const wrote = await db.query(
    `SELECT RIGHT(regexp_replace(user_phone, '\\D', '', 'g'), 9) AS tail, MAX(created_at) AS at
       FROM whatsapp_messages
      WHERE direction = 'inbound' AND message_type <> 'call' AND user_phone = ANY($1::text[])
      GROUP BY 1`,
    [forms]
  ).then((r) => r.rows).catch(() => []);
  for (const row of wrote) {
    const person = busiest.find((p) => p.tail === row.tail);
    if (person) person.lastWrote = row.at;
  }
  return busiest;
}

async function buildDailyReport(db) {
  await syncDemandLeads(db, { days: 365 });
  await refreshMatches(db);
  const desk = await loadDesk(db, { view: 'open' });
  const s = desk.summary || {};
  const lines = [
    `makaug lead desk — ${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Kampala' })}`,
    '',
    `New in the last 24h: ${s.new_today || 0}`,
    `Overdue (not sent to an agent within ${slaHours()}h): ${s.overdue || 0}`,
    `Due soon (not sent yet): ${s.due_soon || 0}`,
    `Sent to agents in the last 24h: ${s.sent_today || 0}`,
    `Waiting for an agent's answer: ${s.awaiting_agent || 0}`,
    `Properties found to send to clients: ${s.matches_to_send || 0}`,
    `Open in total: ${s.open || 0}`
  ];
  if (s.short_term_overdue || s.short_term_urgent_open) {
    lines.push(`Short-stay SLA (${shortStaySlaMinutes(true)}m urgent / ${shortStaySlaMinutes(false)}m standard): ${s.short_term_overdue || 0} overdue, ${s.short_term_urgent_open || 0} urgent same-day/next-day open`);
  }
  // Agents now post by WhatsApp; their properties wait in review until a person approves them.
  const agentQueue = await db.query(
    `SELECT COUNT(*)::int AS waiting,
            COALESCE(EXTRACT(EPOCH FROM (NOW() - MIN(created_at))) / 3600, 0)::int AS oldest_hours
       FROM properties
      WHERE status = 'pending' AND agent_id IS NOT NULL
        AND source = 'whatsapp_employee_intake'
        AND COALESCE(extra_fields->>'whatsapp_employee_subject_role', '') = 'agent'`
  ).then((r) => r.rows[0]).catch(() => null);
  if (agentQueue && agentQueue.waiting) {
    lines.push('', `Agent properties waiting for review: ${agentQueue.waiting} (oldest ${agentQueue.oldest_hours}h) — approve them in Admin › Listings.`);
  }
  // 22 Nov 2026: two requests had waited on an agent's answer since 16 and 18
  // Nov, and the report only ever counted them. Over two days, say which.
  // 1 Dec 2026: of the four listed that morning, one was with an agent removed
  // the day before and one with an agent who had not written to makaug in a
  // week, so it had never reached him. Chasing them would get nowhere: say so.
  const stale = await db.query(
    `SELECT l.want, l.area, MIN(x.sent_at) AS sent_at, MIN(x.agent_name) AS agent_name,
            MAX(a.removed_at) AS agent_removed_at,
            BOOL_OR(a.id IS NOT NULL AND a.removed_at IS NULL AND NOT EXISTS (
              SELECT 1 FROM whatsapp_messages m
               WHERE m.direction = 'inbound'
                 AND m.created_at > NOW() - INTERVAL '7 days'
                 AND length(regexp_replace(COALESCE(a.whatsapp, a.phone, ''), '\\D', '', 'g')) >= 9
                 AND RIGHT(regexp_replace(m.user_phone, '\\D', '', 'g'), 9)
                     = RIGHT(regexp_replace(COALESCE(a.whatsapp, a.phone, ''), '\\D', '', 'g'), 9)
            )) AS agent_quiet
       FROM demand_leads l
       JOIN demand_lead_referrals x ON x.demand_lead_id = l.id
       LEFT JOIN agents a ON a.id = x.agent_id
      WHERE l.archived_at IS NULL
        AND x.response = 'awaiting'
        AND x.sent_at < NOW() - INTERVAL '2 days'
      GROUP BY l.id, l.want, l.area
      ORDER BY MIN(x.sent_at) ASC
      LIMIT 5`
  ).then((r) => r.rows).catch(() => []);
  if (stale.length) {
    lines.push('', `No answer from the agent for more than 2 days — chase them or send the request to another agent:`);
    for (const row of stale) lines.push(staleReferralLine(row));
  }
  // 1 Dec 2026 (Arthur): somebody who does not say Hi needs a person to help.
  const quiet = await waitingForAHello(db).catch(() => []);
  if (quiet.length) {
    const bridge = require('./whatsappWebBridgeService');
    lines.push(
      '',
      `Waiting for a Hi — they have not written to makaug in ${bridge.wroteWithinDays()} days, so what we send them only waits. Ring them, or send them this link to tap and press send: ${require('./filmLinkService').helloLink()}`
    );
    for (const person of quiet) lines.push(waitingForAHelloLine(person));
  }
  // Money: what came in yesterday, what nobody has checked, who is behind.
  const moneyRow = await db.query(
    `SELECT
       (SELECT COALESCE(SUM(amount_ugx), 0) FROM revenue_entries WHERE direction = 'in' AND voided_at IS NULL AND paid_at >= NOW() - INTERVAL '24 hours')::bigint AS in_24h,
       (SELECT COUNT(*) FROM revenue_entries WHERE voided_at IS NULL AND verified_status <> 'verified')::int AS unchecked,
       (SELECT COUNT(*) FROM money_sms_inbox WHERE matched_entry_id IS NULL AND direction = 'in')::int AS unrecorded_sms,
       (SELECT COUNT(*) FROM agents WHERE status = 'approved' AND removed_at IS NULL AND NOT fee_exempt
          AND (paid_until IS NULL OR paid_until < (NOW() AT TIME ZONE 'Africa/Kampala')::date))::int AS overdue`
  ).then((r) => r.rows[0]).catch(() => null);
  if (moneyRow) {
    lines.push('', `Money in (last 24h): UGX ${Number(moneyRow.in_24h).toLocaleString('en-US')} · not yet checked: ${moneyRow.unchecked} · MoMo SMS not recorded: ${moneyRow.unrecorded_sms} · agents behind on fees: ${moneyRow.overdue} — Admin › Sales & Revenue.`);
  }
  const urgent = desk.groups.filter((g) => g.unsent).slice(0, 10);
  if (urgent.length) {
    lines.push('', 'To send to an agent today:');
    urgent.forEach((g) => {
      const bits = [
        `${g.people} ${g.people === 1 ? 'person' : 'people'}`,
        wantPhrase(g.want),
        g.area ? `in ${g.area}` : 'area not given',
        g.budget_max ? `up to ${money(g.budget_max)}` : '',
        g.sources.map((src) => SOURCE_SHORT[src] || src).join('/'),
        g.overdue ? 'OVERDUE' : ''
      ].filter(Boolean);
      lines.push(`• ${bits.join(' · ')}`);
    });
  }
  const matches = desk.groups.filter((g) => g.matches).slice(0, 5);
  if (matches.length) {
    lines.push('', 'Property has come up — send to the client:');
    matches.forEach((g) => lines.push(`• ${wantPhrase(g.want)}${g.area ? ` in ${g.area}` : ''} (${g.matches})`));
  }
  lines.push('', `Open the desk: ${siteUrl()}/admin (Leads & Notifications)`);
  return { text: lines.join('\n'), summary: s };
}

function reportRecipients() {
  // And whoever is saved in King to get the owner's notices (9 Dec 2026).
  return require('./teamNoticeCopiesService').withNoticeCopies(String(process.env.LEAD_DESK_REPORT_WHATSAPP || process.env.AI_CEO_REPORT_WHATSAPP_RECIPIENTS || '')
    .split(',').map((v) => v.trim()).filter(Boolean));
}

async function sendDailyReport(db, { to = '', actor = 'scheduler', log = true, text: overrideText = '' } = {}) {
  const report = await buildDailyReport(db);
  if (text(overrideText)) report.text = text(overrideText).slice(0, 4000);
  const recipients = to ? [to] : reportRecipients();
  const results = [];
  for (const recipient of recipients) {
    const delivery = await deliverWhatsapp({ to: recipient, body: report.text, kind: 'desk_daily_report', leadId: null, nonce: Date.now() });
    results.push({ to: recipient, status: delivery.status });
  }
  const email = text(process.env.LEAD_DESK_REPORT_EMAIL || process.env.LEAD_TEAM_EMAIL || process.env.SUPPORT_EMAIL);
  if (!to && email) {
    const sent = await sendSupportEmail({ to: email, subject: 'makaug lead desk — daily report', text: report.text }).catch((error) => ({ sent: false, reason: error.message }));
    results.push({ to: email, status: sent.sent ? 'sent' : (sent.reason || 'not_sent') });
  }
  if (log) await logNotification(db, {
    channel: 'whatsapp',
    type: to ? 'lead_desk_report_manual' : 'lead_desk_daily_report',
    status: results.some((r) => ['queued', 'sent', 'simulated'].includes(r.status)) ? 'sent' : 'failed',
    payloadSummary: { actor, results, summary: report.summary }
  });
  return { text: report.text, results };
}

// --- Optional: send overdue requests to the best-placed agent automatically. --
// Off unless LEAD_DESK_AUTO_SEND=true. Picks the approved agent who covers the
// area (or has live listings there); never guesses when nobody does.
async function autoSendOverdue(db) {
  if (String(process.env.LEAD_DESK_AUTO_SEND || '').toLowerCase() !== 'true') return { skipped: 'disabled' };
  const desk = await loadDesk(db, { view: 'open' });
  const sent = [];
  const recentCutoff = Date.now() - 3 * 86400000;
  for (const g of desk.groups.filter((x) => x.overdue && x.area)) {
    // Never auto-send old requests (e.g. the first-day backfill).
    if (!g.leads.some((l) => !l.first_sent_at && new Date(l.asked_at).getTime() >= recentCutoff)) continue;
    const agents = await listReferralAgents(db, { area: g.area, limit: 5 });
    const waiting = g.leads.filter((l) => !l.first_sent_at && new Date(l.asked_at).getTime() >= recentCutoff);
    const best = agents.find((a) => a.match && waiting.some((l) => !wroteItThemselves(l, a)));
    if (!best) continue;
    const ids = waiting.map((l) => l.id);
    const result = await referLeads(db, { ids, agentId: best.id, actor: 'auto_send' });
    if (result.delivered) sent.push({ area: g.area, want: g.want, agent: best.full_name, people: ids.length });
  }
  return { sent };
}

// --- Keeping on top of it: instant alerts and overdue reminders. ------------

function alertRecipients() {
  // And whoever is saved in King to get the owner's notices (9 Dec 2026).
  return require('./teamNoticeCopiesService').withNoticeCopies(String(process.env.LEAD_DESK_ALERT_WHATSAPP || process.env.LEAD_DESK_REPORT_WHATSAPP || process.env.AI_CEO_REPORT_WHATSAPP_RECIPIENTS || '')
    .split(',').map((v) => v.trim()).filter(Boolean));
}

function inQuietHours(date = new Date()) {
  const raw = String(process.env.LEAD_DESK_QUIET_HOURS ?? '22-7').trim();
  if (!raw || raw === 'off') return false;
  const [start, end] = raw.split('-').map((v) => Number(v));
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
  const h = kampalaHour(date);
  return start > end ? (h >= start || h < end) : (h >= start && h < end);
}

const SOURCE_LABEL = SOURCES;

// The same person asking for the same thing again is counted on their request,
// not opened as another (routes/whatsapp.js, countedOnEarlierRequest). The team
// is told, because somebody who has asked twice is still waiting.
function askedAgainWords(l = {}) {
  const times = Math.floor(Number(l.metadata?.asked_times) || 0);
  if (times < 2) return '';
  return ` — asked ${times === 2 ? 'twice' : `${times} times`}`;
}

function leadLine(l) {
  const who = text(l.name) || text(l.phone) || 'Someone';
  const what = `${wantPhrase(l.want)}${l.area ? ` in ${l.area}` : ''}`;
  // A budget said in dollars carries the dollars too (8 Dec 2026: "up to UGX
  // 190,000" for a student who had written "USD 50–70 per month").
  const budgetSaid = text(l.metadata && typeof l.metadata === 'object' ? l.metadata.budget_said : '');
  const budget = money(l.budget) ? `, up to ${money(l.budget)}${budgetSaid ? ` (${budgetSaid})` : ''}` : '';
  const said = cleanSaid(l.message);
  return `• ${who} — ${what}${budget} (${SOURCE_LABEL[l.source] || l.source})${said ? ` — "${said.slice(0, 90)}"` : ''}${askedAgainWords(l)}`;
}

/** Who a team message goes to: the alert numbers, plus any extra numbers the caller names, each number once. */
function teamRecipients(extraRecipients = []) {
  const seen = new Set();
  return [...alertRecipients(), ...(Array.isArray(extraRecipients) ? extraRecipients : [])]
    .map((v) => String(v || '').trim())
    .filter((v) => {
      const key = v.replace(/\D+/g, '').slice(-9);
      if (key.length < 9 || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/**
 * Who a team message goes to now. A notice that goes to Arthur and Ronald by
 * name goes to the staff added to Agent 007 in King as well, and the saved
 * list is read here (it is kept for a minute), so somebody added a moment ago
 * is not missed. A notice for the alert numbers alone is left as it is.
 */
async function teamRecipientsNow(db, extraRecipients = []) {
  const extras = Array.isArray(extraRecipients) ? extraRecipients : [];
  if (extras.length) {
    try {
      const last9 = (value) => String(value || '').replace(/\D+/g, '').slice(-9);
      const film = require('./agentFilmReplyService');
      const named = new Set(film.agentJoinAlertRecipients(process.env, { staff: [] }).map(last9));
      if (extras.some((value) => named.has(last9(value)))) {
        const staff = await require('./billingOpsService').loadAgent007Staff(db);
        return teamRecipients([...extras, ...(staff || []).map((member) => `+${member.phone}`)]);
      }
    } catch (_ignored) { /* the list as it was given */ }
  }
  return teamRecipients(extras);
}

/**
 * Phone numbers in a note to the team, shown by their last three digits.
 *
 * Arthur's rule: a number is shown in full only in the chat with that person;
 * in any note, log or message to anybody else, only its last three digits. The
 * team notes carried agents' numbers in full ("Agent: +256704…"), some of them
 * malformed ("+0752…"). Links are left as they are.
 *
 * A number is 9 to 15 digits standing on its own: "+256 772 123456",
 * "0772-123-456", "+44 7700 900123". Digits inside a reference or an id
 * ("MK-20261122-30ABA7", a uuid) are not one, a line break or a short number
 * after it is not part of it ("…456\n2 listings", "…456 3 bedrooms"), and an
 * amount or a payment's transaction ID stays as it is, so the team can still
 * check it against the statement.
 */
const { hideTypedIdNumbers } = require('../utils/identityPrivacy');

const NUMBER_IN_NOTE = /(?<![\w+.\/-])\+?\d+(?:[ -]\d{3,})*(?!\w)/g;
const AMOUNT_BEFORE = /(?:UGX|USh|Shs|USD|KES|ZAR|\$|£|€)\s*$/i;
const AMOUNT_AFTER = /^\s*(?:UGX|USh|Shs|\/=)/i;
const ID_BEFORE = /(?:\b(?:transaction|txn|tx|trans|momo|payment|report|inquiry|lead|call|receipt|invoice|order|booking)\s*(?:id|ref(?:erence)?)|\btxid|\btid|\bref(?:erence)?|\breceipt|\binvoice)\s*(?:no\.?)?\s*[:#]?\s*$/i;

function maskNumbersForTeam(text = '') {
  // An ID number somebody typed is King's only (2 Jan 2027).
  return hideTypedIdNumbers(text || '')
    .split(/((?:https?:\/\/|wa\.me\/)\S+)/i)
    .map((part, index) => (index % 2 === 1
      ? part
      : part.replace(NUMBER_IN_NOTE, (match, offset, whole) => {
        const digits = match.replace(/\D/g, '');
        if (digits.length < 9 || digits.length > 15) return match;
        const before = whole.slice(Math.max(0, offset - 32), offset);
        if (AMOUNT_BEFORE.test(before) || ID_BEFORE.test(before)) return match;
        if (AMOUNT_AFTER.test(whole.slice(offset + match.length, offset + match.length + 8))) return match;
        return `…${digits.slice(-3)}`;
      })))
    .join('');
}

async function sendToTeam(db, body, type, { extraRecipients = [] } = {}) {
  const results = [];
  body = maskNumbersForTeam(body);
  const recipients = await teamRecipientsNow(db, extraRecipients);
  for (const recipient of recipients) {
    const delivery = await deliverWhatsapp({ to: recipient, body, kind: type, leadId: null, nonce: Date.now() });
    results.push({ to: recipient, status: delivery.status });
  }
  if (results.length) {
    await logNotification(db, { channel: 'whatsapp', type, status: results.some((r) => ['queued', 'sent', 'simulated'].includes(r.status)) ? 'sent' : 'failed', payloadSummary: { results } });
  }
  if (recipients.length > 1 && type !== 'team_member_quiet_notice') {
    await warnAboutQuietTeamMembers(db, recipients).catch(() => null);
  }
  if (type !== 'team_member_window_nudge') {
    await nudgeTeamMembersBeforeTheyGoQuiet(db, recipients).catch(() => null);
  }
  return results;
}

/** The name the team knows a member by: Ronald by AGENT_HELP_CONTACT_*, staff by the Agent 007 list, anyone else by their number's end. */
function teamMemberName(recipient, env = process.env) {
  const last9 = String(recipient || '').replace(/\D+/g, '').slice(-9);
  const help = String(env.AGENT_HELP_CONTACT_PHONE || '').replace(/\D+/g, '').slice(-9);
  if (last9 && help && last9 === help) return String(env.AGENT_HELP_CONTACT_NAME || 'Ronald').trim() || 'Ronald';
  try {
    const member = require('./whatsappEmployeeIntakeService').savedAgent007StaffFor(recipient);
    const first = String(member?.name || '').trim().split(/\s+/)[0];
    if (first) return first;
  } catch (_) { /* by number */ }
  return `The team member on the number ending ${last9.slice(-3)}`;
}

/**
 * A team note reaches only somebody who has written to the number lately:
 * the rule that keeps the number from being blocked holds for staff too
 * (whatsappWebBridgeService.onlyToPeopleWhoWrote). A member of the team who
 * goes quiet stops getting notes, which wait and are let go after twelve
 * hours, and nobody would know. So the others are told, once a day, to ask
 * them to write (Arthur, 27 Nov 2026: "so that he never misses the message").
 */
async function warnAboutQuietTeamMembers(db, recipients = [], { bridge = null, deliver = deliverWhatsapp } = {}) {
  let rule = bridge;
  if (!rule) {
    try { rule = require('./whatsappWebBridgeService'); } catch (_) { return { skipped: 'no_bridge' }; }
  }
  if (!rule.onlyToPeopleWhoWrote()) return { skipped: 'rule_off' };
  const status = [];
  for (const to of recipients) status.push({ to, wrote: await rule.hasWrittenToUs(to) });
  const quiet = status.filter((s) => !s.wrote);
  const reachable = status.filter((s) => s.wrote);
  if (!quiet.length || !reachable.length) return { quiet: quiet.length, told: 0 };
  const days = typeof rule.wroteWithinDays === 'function' ? rule.wroteWithinDays() : 7;
  let told = 0;
  for (const member of quiet) {
    const digits = String(member.to).replace(/\D+/g, '');
    // Once a day for each quiet member, remembered on their conversation.
    const marked = await db.query(
      `INSERT INTO whatsapp_conversation_state (phone, metadata)
       VALUES ($1, jsonb_build_object('team_quiet_warned_at', NOW()::text))
       ON CONFLICT (phone) DO UPDATE
         SET metadata = COALESCE(whatsapp_conversation_state.metadata, '{}'::jsonb)
           || jsonb_build_object('team_quiet_warned_at', NOW()::text)
       WHERE COALESCE(NULLIF(whatsapp_conversation_state.metadata->>'team_quiet_warned_at', ''), '1970-01-01')::timestamptz < NOW() - INTERVAL '24 hours'
       RETURNING phone`,
      [digits]
    ).catch(() => ({ rows: [] }));
    if (!marked.rows.length) continue;
    const name = teamMemberName(digits);
    const body = [
      `⚠️ *${name} isn't getting the team notes*`,
      `${name} hasn't written to the makaug number in the last ${days} days. To keep the number safe from WhatsApp's spam checks, it only messages people who have written lately, so the notes for ${name.startsWith('The team member') ? 'them' : name} are waiting.`,
      'Please ask them to send any message (even "hi") to this number: the notes from the last 12 hours go to them straight away.'
    ].join('\n');
    for (const r of reachable) {
      await deliver({ to: r.to, body, kind: 'team_member_quiet_notice', leadId: null, nonce: Date.now() });
    }
    told += 1;
  }
  return { quiet: quiet.length, told };
}

/** How many days before a team member's window closes the number asks them to write. */
const TEAM_WINDOW_NUDGE_DAYS = 2;

/** "Tue 29 Dec", in Kampala. */
function kampalaDayName(date) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kampala', weekday: 'short', day: 'numeric', month: 'short' })
      .formatToParts(new Date(date)).reduce((acc, part) => ({ ...acc, [part.type]: part.value }), {});
    return `${parts.weekday} ${parts.day} ${parts.month}`;
  } catch (_) {
    return '';
  }
}

/** When this number last wrote to us (a call is not a message), or null. */
async function lastWroteToUsAt(db, digits) {
  const clean = String(digits || '').replace(/\D+/g, '');
  if (clean.length < 9) return null;
  const result = await db.query(
    `SELECT MAX(created_at) AS at FROM whatsapp_messages
      WHERE direction = 'inbound' AND message_type <> 'call' AND user_phone = ANY($1::text[])`,
    [[clean, `+${clean}`]]
  );
  const at = result && result.rows && result.rows[0] ? result.rows[0].at : null;
  const date = at ? new Date(at) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

/** What a team member is asked, two days before their notes would stop. */
function teamWindowNudgeMessage({ name = '', endsAt = null, days = 7 } = {}) {
  const hello = name && !/^The team member/.test(name) ? `👋 Hi ${name}` : '👋 Hi';
  const day = endsAt ? kampalaDayName(endsAt) : '';
  return [
    `${hello}, a quick one: please reply *hi* to this message.`,
    `The makaug number only sends the team notes to people who have written to it in the last ${days} days, and your ${days} days end${day ? ` on ${day}` : ' soon'}. One word from you keeps them coming.`
  ].join('\n');
}

/**
 * Two days before a member of the team stops getting the notes, the number
 * asks them to write, while it still may (28 Dec 2026). Until then the others
 * were told only after the notes had stopped, and by then nobody could reach
 * the member on WhatsApp: on 28 Dec Ronald, Sharon and the number ending 830
 * had all gone quiet, Zam was a day from it, and the notes reached Arthur
 * alone. Once for each message of theirs, never in quiet hours.
 */
async function nudgeTeamMembersBeforeTheyGoQuiet(db, recipients = [], { bridge = null, deliver = deliverWhatsapp, now = new Date(), lastWrote = null } = {}) {
  let rule = bridge;
  if (!rule) {
    try { rule = require('./whatsappWebBridgeService'); } catch (_) { return { skipped: 'no_bridge' }; }
  }
  if (!rule.onlyToPeopleWhoWrote()) return { skipped: 'rule_off' };
  if (!bridge && inQuietHours()) return { skipped: 'quiet_hours' };
  const days = typeof rule.wroteWithinDays === 'function' ? rule.wroteWithinDays() : 7;
  const ahead = Math.min(TEAM_WINDOW_NUDGE_DAYS, Math.max(1, days - 1)) * 86400000;
  const readLast = typeof lastWrote === 'function' ? lastWrote : (digits) => lastWroteToUsAt(db, digits);
  let nudged = 0;
  const seen = new Set();
  for (const to of recipients) {
    const digits = String(to || '').replace(/\D+/g, '');
    if (digits.length < 9 || seen.has(digits.slice(-9))) continue;
    seen.add(digits.slice(-9));
    const last = await readLast(digits).catch(() => null);
    if (!last) continue;
    const endsAt = new Date(last.getTime() + days * 86400000);
    const left = endsAt.getTime() - new Date(now).getTime();
    if (left <= 0 || left > ahead) continue;
    const marked = await db.query(
      `INSERT INTO whatsapp_conversation_state (phone, metadata)
       VALUES ($1, jsonb_build_object('team_window_nudged_for', $2::text))
       ON CONFLICT (phone) DO UPDATE
         SET metadata = COALESCE(whatsapp_conversation_state.metadata, '{}'::jsonb)
           || jsonb_build_object('team_window_nudged_for', $2::text)
       WHERE COALESCE(whatsapp_conversation_state.metadata->>'team_window_nudged_for', '') <> $2::text
       RETURNING phone`,
      [digits, last.toISOString()]
    ).catch(() => ({ rows: [] }));
    if (!marked.rows.length) continue;
    const body = teamWindowNudgeMessage({ name: teamMemberName(digits), endsAt, days });
    await deliver({ to: digits, body, kind: 'team_member_window_nudge', leadId: null, nonce: Date.now() });
    nudged += 1;
  }
  return { nudged };
}

/** A WhatsApp to the team the moment new requests land (one message per batch). */
async function sendNewLeadAlerts(db, { force = false } = {}) {
  if (!alertRecipients().length) return { skipped: 'no_recipients' };
  if (!force && inQuietHours()) return { skipped: 'quiet_hours' };
  const fresh = await db.query(
    `SELECT * FROM demand_leads
      WHERE archived_at IS NULL AND first_sent_at IS NULL
        AND asked_at >= NOW() - INTERVAL '2 days'
        AND NOT (metadata ? 'alerted_at')
      ORDER BY asked_at ASC
      LIMIT 25`
  );
  if (!fresh.rows.length) return { sent: 0 };
  const ordered = fresh.rows.slice().sort((a, b) => {
    const ua = detectShortStayUrgency(a);
    const ub = detectShortStayUrgency(b);
    if (ua.urgent !== ub.urgent) return ua.urgent ? -1 : 1;
    if (ua.isShortTerm !== ub.isShortTerm) return ua.isShortTerm ? -1 : 1;
    return new Date(a.asked_at) - new Date(b.asked_at);
  });
  const lines = [
    `New on the makaug lead desk (${ordered.length}):`,
    '',
    ...ordered.map((row) => {
      const u = detectShortStayUrgency(row);
      if (u.urgent) return `🚨 URGENT SHORT-STAY (${u.slaMinutes}m SLA): ${leadLine(row)}`;
      if (u.isShortTerm) return `🏡 SHORT-STAY (${u.slaMinutes}m SLA): ${leadLine(row)}`;
      return leadLine(row);
    }),
    '',
    `Send to an agent within ${slaHours()} hours (short stays: ${shortStaySlaMinutes(true)}m urgent / ${shortStaySlaMinutes(false)}m standard): ${siteUrl()}/admin (Leads & Notifications)`
  ];
  const results = await sendToTeam(db, lines.join('\n'), 'lead_desk_new_alert');
  if (results.some((r) => ['queued', 'sent', 'simulated'].includes(r.status))) {
    await db.query(
      `UPDATE demand_leads SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('alerted_at', NOW()) WHERE id = ANY($1::uuid[])`,
      [fresh.rows.map((r) => r.id)]
    );
  }
  return { sent: fresh.rows.length, results };
}

/**
 * Instant staff alert when a WhatsApp or web short-stay demand lead is created,
 * highlighting urgent same-day / next-day check-ins and the short-stay response SLA.
 */
async function alertTeamShortStayLead(db, lead = {}, { force = false, send = sendToTeam, now = new Date() } = {}) {
  if (!lead || !lead.id) return { skipped: 'no_lead' };
  const meta = lead.metadata && typeof lead.metadata === 'object' ? lead.metadata : {};
  if (meta.short_stay_alerted_at || meta.alerted_at) return { skipped: 'already_alerted' };
  const u = detectShortStayUrgency(lead, now);
  const header = u.urgent
    ? '🚨 URGENT SHORT-STAY LEAD (same-day / next-day check-in)'
    : '🏡 NEW SHORT-STAY LEAD';
  const body = [
    header,
    '',
    leadLine(lead),
    '',
    `Response SLA: respond within ${u.slaMinutes} minutes.`,
    `Open the desk: ${siteUrl()}/admin (Leads & Notifications)`
  ].join('\n');

  let results = [];
  if (!force && inQuietHours(now)) {
    const held = await holdOrSendToTeam(db, {
      conversationPhone: lead.phone || '',
      body,
      type: 'lead_desk_short_stay_alert',
      kind: 'short_stay_lead'
    });
    if (held && held.held) {
      await db.query(
        `UPDATE demand_leads
            SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
              'short_stay_alert_held_at', NOW(),
              'short_stay_urgent', $2::boolean,
              'sla_minutes', $3::int
            )
          WHERE id = $1`,
        [lead.id, u.urgent, u.slaMinutes]
      ).catch(() => {});
      return { sent: 0, held: true, urgent: u.urgent, slaMinutes: u.slaMinutes };
    }
    return { sent: 0, skipped: held?.skipped || 'quiet_hours', urgent: u.urgent, slaMinutes: u.slaMinutes };
  }

  results = await send(db, body, 'lead_desk_short_stay_alert');
  const delivered = Array.isArray(results) && results.some((r) => ['queued', 'sent', 'simulated'].includes(r.status));
  if (delivered) {
    await db.query(
      `UPDATE demand_leads
          SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
            'alerted_at', NOW(),
            'short_stay_alerted_at', NOW(),
            'short_stay_urgent', $2::boolean,
            'sla_minutes', $3::int
          )
        WHERE id = $1`,
      [lead.id, u.urgent, u.slaMinutes]
    ).catch(() => {});
  }
  return { sent: delivered ? 1 : 0, urgent: u.urgent, slaMinutes: u.slaMinutes, results };
}

/**
 * Immediately syncs a newly-inserted short-term property_leads row into demand_leads
 * with its short-stay SLA due_at and sends an instant staff alert.
 */
async function syncAndAlertShortStayLead(db, propertyLeadId, opts = {}) {
  const id = Number(propertyLeadId);
  if (!Number.isFinite(id) || id <= 0) return { skipped: 'invalid_id' };
  await loadExtraInternalPhones(db);
  const internal = internalPhoneKeys();
  await db.query(
    `INSERT INTO demand_leads (source, source_ref, name, phone, phone_key, email, want, area, budget, message, asked_at, due_at, metadata)
     SELECT 'whatsapp', 'property_leads:' || pl.id, NULL, NULLIF(TRIM(pl.phone), ''), ${PHONE_KEY_SQL('pl.phone')}, NULL,
            'short_term', ${AREA_SQL('pl.preferred_area')},
            CASE WHEN pl.budget IS NOT NULL AND pl.budget > 0 THEN pl.budget::bigint ELSE NULL END,
            ${MESSAGE_SQL('pl.notes')}, pl.created_at,
            pl.created_at + make_interval(mins => $3::int),
            COALESCE(pl.payload, '{}'::jsonb) || jsonb_build_object('property_lead_id', pl.id)
       FROM property_leads pl
      WHERE pl.id = $1
        AND ${NOT_INTERNAL_SQL('pl.phone')}
     ON CONFLICT (source_ref) DO NOTHING`,
    [id, internal, shortStaySlaMinutes(false)]
  );
  const found = await db.query(
    `SELECT * FROM demand_leads WHERE source_ref = $1 LIMIT 1`,
    [`property_leads:${id}`]
  );
  const lead = found.rows[0];
  if (!lead) return { skipped: 'not_synced' };
  await applyShortStaySla(db, [lead.id]);
  const refreshed = await db.query('SELECT * FROM demand_leads WHERE id = $1 LIMIT 1', [lead.id]);
  const finalLead = refreshed.rows[0] || lead;
  return alertTeamShortStayLead(db, finalLead, opts);
}

/**
 * A team message now — or, while the desk is closed, held for the morning
 * round-up: on the listing (extra_fields.team_alert_deferred) or on the
 * WhatsApp conversation (whatsapp_conversation_state.metadata) when there is
 * no listing. Quiet hours mean "not at this hour", never "not at all".
 */
async function holdOrSendToTeam(db, { propertyId = '', conversationPhone = '', body = '', type = 'team_alert', kind = 'submitted', extraRecipients = [] } = {}) {
  if (!text(body)) return { skipped: 'no_body' };
  if (inQuietHours()) {
    const phone = String(conversationPhone || '').replace(/\D+/g, '');
    if (!propertyId && !phone) return { skipped: 'quiet_hours' };
    if (propertyId) {
      await db.query(
        `UPDATE properties
            SET extra_fields = COALESCE(extra_fields, '{}'::jsonb)
              || jsonb_build_object('team_alert_deferred', jsonb_build_object(
                   'body', $2::text,
                   'extra_recipients', $3::jsonb,
                   'kind', $4::text,
                   'deferred_at', NOW()::text
                 ))
          WHERE id = $1`,
        [propertyId, body, JSON.stringify(extraRecipients), kind]
      );
      return { deferred: true, propertyId };
    }
    await db.query(
      `INSERT INTO whatsapp_conversation_state (phone, metadata)
       VALUES ($1, jsonb_build_object('team_alert_deferred', jsonb_build_object(
                 'body', $2::text,
                 'extra_recipients', $3::jsonb,
                 'kind', $4::text,
                 'deferred_at', NOW()::text
               )))
       ON CONFLICT (phone) DO UPDATE
         SET metadata = COALESCE(whatsapp_conversation_state.metadata, '{}'::jsonb) || EXCLUDED.metadata,
             updated_at = NOW()`,
      [phone, body, JSON.stringify(extraRecipients), kind]
    );
    return { deferred: true, conversationPhone: phone };
  }
  const results = await sendToTeam(db, body, type, { extraRecipients });
  return { sent: true, results };
}

/**
 * A moderator has rejected a listing: Arthur hears about it, with the reason
 * and whether the lister was told.
 *
 * Until 4 Nov 2026 a rejection was invisible outside the dashboard. Two of
 * Segawa Frederick Kevin's video-only plots (31 Oct) were rejected on 2 Nov
 * for "No clear photos"; nobody on the team knew, and neither did he.
 */
function listingRejectedAlertBody({ listing = {}, reason = '', actorLabel = '', listerNotified = false } = {}) {
  const ref = text(listing.inquiry_reference) || (listing.id ? `Ref ${String(listing.id).slice(0, 8).toUpperCase()}` : '');
  const place = [text(listing.area), text(listing.district)].filter(Boolean).filter((v, i, arr) => arr.indexOf(v) === i).join(', ');
  const price = money(listing.price);
  const phone = String(listing.lister_phone || '').replace(/\D+/g, '');
  const who = [text(listing.lister_name), phone ? `+${phone}` : ''].filter(Boolean).join(' ');
  const foundOnline = String(listing.source || '').toLowerCase() === 'found_online_property_source_v1'
    || String(listing.listed_via || '').toLowerCase() === 'found_online';
  return [
    `⛔ *Listing rejected by ${text(actorLabel, 'staff')}*`,
    text(listing.title, 'Untitled listing'),
    [place ? `📍 ${place}` : '', price].filter(Boolean).join(' · '),
    who ? `Lister: ${who}${listing.agent_id ? ' (agent)' : ''}` : '',
    `Reason: ${text(reason, 'none given')}`,
    listerNotified
      ? 'The lister has been told by WhatsApp.'
      : (foundOnline
        ? 'Found online — the lister never listed with makaug and is not messaged.'
        : (phone ? 'The lister could not be messaged — tell them yourself.' : 'The lister has no WhatsApp number on file.')),
    `${ref ? `${ref} · ` : ''}${siteUrl()}/admin (Listings › actioned)`
  ].filter(Boolean).join('\n');
}

async function alertTeamListingRejected(db, { listing = {}, reason = '', actorLabel = '', listerNotified = false } = {}) {
  if (!alertRecipients().length) return { skipped: 'no_recipients' };
  return holdOrSendToTeam(db, {
    propertyId: listing.id || '',
    body: listingRejectedAlertBody({ listing, reason, actorLabel, listerNotified }),
    type: 'listing_rejected_alert',
    kind: 'rejected'
  });
}

function kampalaClock(date = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kampala', weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(date);
  } catch (_) {
    return date.toISOString().slice(11, 16);
  }
}

/**
 * A WhatsApp conversation the assistant should not be handling alone: a
 * report of fraud, violence or a land dispute, or a voice note it cannot act
 * on. Arthur hears about it with the gist and a link to reply.
 *
 * 3 Nov 2026: a Dutch number sent two Luganda voice notes naming land thieves
 * on Hoima Road, with fake police and pangas in the story. The assistant
 * answered with houses for sale in Kira, twice. Nobody human saw it until
 * Arthur read the chat the next morning.
 */
async function alertTeamConversationNeedsPerson(db, { phone = '', contactName = '', summary = '', reason = '', language = '', extraRecipients = [], assistantStillAnswers = false } = {}) {
  if (!teamRecipients(extraRecipients).length) return { skipped: 'no_recipients' };
  const digits = String(phone || '').replace(/\D+/g, '');
  const body = [
    `🙋 *WhatsApp message that needs a person*`,
    `${text(contactName, 'Unknown')}${digits ? ` · +${digits}` : ''}${language ? ` · ${language}` : ''}`,
    reason ? `Why: ${reason}` : '',
    summary ? `They said: "${String(summary).replace(/\s+/g, ' ').trim().slice(0, 400)}"` : '',
    assistantStillAnswers
      ? 'The assistant is still answering them.'
      : 'The assistant has stopped replying to them until someone takes over.',
    digits ? `Reply: https://wa.me/${digits} · ${siteUrl()}/admin (WhatsApp inbox)` : `${siteUrl()}/admin (WhatsApp inbox)`
  ].filter(Boolean).join('\n');
  return holdOrSendToTeam(db, { conversationPhone: digits, body, type: 'whatsapp_needs_person', kind: 'needs_person', extraRecipients });
}

/**
 * A voice note the assistant could not make out (17 Dec 2026). They were asked
 * to type it, and the assistant still answers them; somebody who understands
 * them should listen to it.
 */
async function alertTeamUnclearVoiceNote(db, { phone = '', contactName = '', heard = '', language = '', extraRecipients = [] } = {}) {
  if (!teamRecipients(extraRecipients).length) return { skipped: 'no_recipients' };
  const digits = String(phone || '').replace(/\D+/g, '');
  const body = [
    '🎙️ *A voice note the assistant could not make out*',
    `${text(contactName, 'Unknown')}${digits ? ` · +${digits}` : ''}${language ? ` · ${language}` : ''}`,
    heard ? `What it heard: "${String(heard).replace(/\s+/g, ' ').trim().slice(0, 300)}"` : '',
    'We asked them to type it. Please listen to it: press ▶ Play beside it in King\'s WhatsApp inbox, or on the calling screen under WhatsApp. Then reply to them.',
    digits ? `Reply: https://wa.me/${digits} · ${siteUrl()}/admin (WhatsApp inbox)` : `${siteUrl()}/admin (WhatsApp inbox)`
  ].filter(Boolean).join('\n');
  return holdOrSendToTeam(db, { conversationPhone: digits, body, type: 'whatsapp_unclear_voice', kind: 'needs_person', extraRecipients });
}

/**
 * Someone rang the makaug WhatsApp number and nobody picked up. Arthur and
 * Ronald hear at once — a caller wants a person, so this never waits for the
 * morning round-up.
 *
 * Until 4 Nov 2026 a missed call produced an email and a lead and nothing
 * else; since the move to WAHA in September not even that, because call
 * events never reached makaug. Arthur noticed a missed call on the phone that
 * the system had no record of.
 */
/** "Fri 27 Nov, 13:02" in Kampala. */
function kampalaWhen(date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kampala', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
      .formatToParts(date).reduce((acc, part) => ({ ...acc, [part.type]: part.value }), {});
    return `${parts.weekday} ${parts.day} ${parts.month}, ${parts.hour}:${parts.minute}`;
  } catch (_) {
    return kampalaClock(date);
  }
}

function nthCall(n) {
  const words = ['', '', '2nd', '3rd', '4th', '5th'];
  return words[n] || `${n}th`;
}

/**
 * Who rang, as the team needs it to call back (27 Nov 2026): an agent, a
 * former agent, somebody who has written to us before, or somebody new.
 */
function missedCallWho(caller = {}) {
  const day = (value) => {
    const d = value ? new Date(value) : null;
    return d && !Number.isNaN(d.getTime()) ? kampalaWhen(d).replace(/,.*$/, '') : '';
  };
  if (caller.kind === 'agent') return `An agent${caller.agentNumber ? ` (${caller.agentNumber})` : ''}.`;
  if (caller.kind === 'former_agent') return `A former agent${day(caller.removedAt) ? `, removed ${day(caller.removedAt).replace(/^\w+ /, '')}` : ''}.`;
  if (caller.kind === 'customer') return `Has written to us before${day(caller.wroteAt) ? ` (last on ${day(caller.wroteAt)})` : ''}.`;
  if (caller.kind === 'new') return 'New: has never written to makaug.';
  return '';
}

async function alertTeamMissedCall(db, {
  phone = '', contactName = '', callType = 'voice', status = 'missed', at = new Date(), lastMessage = '', likelyInquiry = '',
  extraRecipients = [], caller = {}, callsToday = 1, told = '', numberHidden = false
} = {}) {
  const digits = String(phone || '').replace(/\D+/g, '');
  const extra = (Array.isArray(extraRecipients) ? extraRecipients : []).map((v) => String(v || '').replace(/\D+/g, '')).filter(Boolean);
  if (!teamRecipients(extra).length) return { skipped: 'no_recipients' };
  const when = at instanceof Date ? at : new Date(at || Date.now());
  const repeat = Number(callsToday) > 1 ? ` (${nthCall(Number(callsToday))} call today)` : '';
  const said = String(lastMessage || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  // Arthur, 27 Nov 2026: "this person called on this day, on this number,
  // please give them a call back". The number shows by its last three digits,
  // as in every team note; the call-back link carries it whole.
  const body = [
    `📞 *Missed WhatsApp ${callType === 'video' ? 'video ' : ''}call: please call them back*`,
    `${text(contactName, 'Someone')} · ${digits ? `number ending ${digits.slice(-3)}` : 'WhatsApp did not share their number'}`,
    `Called ${kampalaWhen(when)} Kampala, ${status === 'declined' ? 'declined' : 'not answered'}${repeat}`,
    missedCallWho(caller),
    said ? `Last thing they wrote: "${said}"` : (likelyInquiry && caller.kind !== 'new' ? `Likely about: ${likelyInquiry}` : ''),
    text(told),
    digits ? `Call back: https://wa.me/${digits}` : (numberHidden ? 'Their number is in the Calls tab on the makaug phone.' : '')
  ].filter(Boolean).join('\n');
  const results = await sendToTeam(db, body, 'whatsapp_missed_call_alert', { extraRecipients: extra });
  return { sent: true, results, body };
}

function overnightHeader({ submitted = 0, rejected = 0, other = 0 } = {}) {
  const props = (n) => `${n} ${n === 1 ? 'property' : 'properties'}`;
  const listings = (n) => `${n} ${n === 1 ? 'listing was' : 'listings were'}`;
  const parts = [];
  if (submitted) parts.push(`${props(submitted)} from agents waiting for review`);
  if (rejected) parts.push(`${listings(rejected)} rejected`);
  if (other) parts.push(`${other} ${other === 1 ? 'message needs' : 'messages need'} a person`);
  if (submitted && !rejected && !other) return `🌙 *Overnight: ${props(submitted)} from agents came in while the desk was closed — waiting for review*`;
  if (rejected && !submitted && !other) return `🌙 *Overnight: ${listings(rejected)} rejected while the desk was closed*`;
  return `🌙 *Overnight while the desk was closed: ${parts.join(', ')}*`;
}

/**
 * A held alert about a listing, with that listing's own reference and a link
 * that opens it in the review screen (23 Nov 2026). Alerts held before then
 * said "Review: …/admin (Listings › pending)" and "Ref 7A8DF970", the first
 * characters of the internal id; they are put right as they go out.
 */
function withListingLinks(body = '', row = {}) {
  if (row.source !== 'property' || !/^[0-9a-f-]{36}$/i.test(String(row.id || ''))) return body;
  let out = String(body || '').replace(/^Review: .*$/m, `Review: ${siteUrl()}/staff-dashboard/review/${row.id}`);
  const reference = text(row.inquiry_reference);
  if (reference) out = out.replace(/^Ref [0-9A-F]{8}$/m, `Ref ${reference}`);
  return out;
}

/**
 * The team messages held during quiet hours, in one message once the desk is
 * open: agents' properties that arrived overnight (routes/whatsapp.js),
 * listings rejected overnight (alertTeamListingRejected), and WhatsApp
 * conversations that need a person. Each is marked sent, so nothing is
 * announced twice.
 */
async function sendDeferredPropertyAlerts(db, { force = false, send = sendToTeam } = {}) {
  if (!force && inQuietHours()) return { skipped: 'quiet_hours' };
  const held = await db.query(
    `SELECT id, inquiry_reference, created_at, extra_fields->'team_alert_deferred' AS deferred
       FROM properties
      WHERE extra_fields ? 'team_alert_deferred'
        AND NOT (extra_fields->'team_alert_deferred' ? 'sent_at')
        AND COALESCE(extra_fields->'team_alert_deferred'->>'kind', '') <> 'submitted_batch'
        AND created_at >= NOW() - INTERVAL '3 days'
      ORDER BY created_at ASC
      LIMIT 20`
  );
  const heldChats = await db.query(
    `SELECT phone, updated_at AS created_at, metadata->'team_alert_deferred' AS deferred
       FROM whatsapp_conversation_state
      WHERE metadata ? 'team_alert_deferred'
        AND NOT (metadata->'team_alert_deferred' ? 'sent_at')
        AND updated_at >= NOW() - INTERVAL '3 days'
      ORDER BY updated_at ASC
      LIMIT 20`
  ).catch(() => ({ rows: [] }));
  const usable = (row) => row.deferred && typeof row.deferred === 'object' && text(row.deferred.body);
  const rows = [
    ...held.rows.filter(usable).map((row) => ({ ...row, source: 'property' })),
    ...heldChats.rows.filter(usable).map((row) => ({ ...row, source: 'conversation' }))
  ].sort((a, b) => String(a.deferred.deferred_at || a.created_at || '').localeCompare(String(b.deferred.deferred_at || b.created_at || '')));
  if (!rows.length) return { sent: 0 };
  const extraRecipients = [...new Set(rows.flatMap((row) => (Array.isArray(row.deferred.extra_recipients) ? row.deferred.extra_recipients : [])
    .map((value) => String(value || '').replace(/\D+/g, '')).filter(Boolean)))];
  if (!teamRecipients(extraRecipients).length) return { skipped: 'no_recipients' };
  const count = rows.length;
  const rejected = rows.filter((row) => row.deferred.kind === 'rejected').length;
  const other = rows.filter((row) => !['rejected', 'submitted', undefined, null, ''].includes(row.deferred.kind)).length;
  const lines = [overnightHeader({ submitted: count - rejected - other, rejected, other }), ''];
  rows.forEach((row, index) => {
    const body = withListingLinks(String(row.deferred.body).trim(), row)
      .replace(/^🏠 \*New property from /, '*')
      .replace(/ — waiting for review\*/, '*')
      .replace(/^⛔ \*Listing rejected by /, '*Rejected by ');
    lines.push(count > 1 ? `${index + 1}. ${body}` : body, '');
  });
  const results = await send(db, lines.join('\n').trim(), 'agent_property_submitted_overnight', { extraRecipients });
  if (results.some((r) => ['queued', 'sent', 'simulated'].includes(r.status))) {
    const propertyIds = rows.filter((row) => row.source === 'property').map((row) => row.id);
    const phones = rows.filter((row) => row.source === 'conversation').map((row) => row.phone);
    if (propertyIds.length) {
      await db.query(
        `UPDATE properties
            SET extra_fields = jsonb_set(extra_fields, '{team_alert_deferred,sent_at}', to_jsonb(NOW()::text))
          WHERE id = ANY($1::uuid[])`,
        [propertyIds]
      );
    }
    if (phones.length) {
      await db.query(
        `UPDATE whatsapp_conversation_state
            SET metadata = jsonb_set(metadata, '{team_alert_deferred,sent_at}', to_jsonb(NOW()::text))
          WHERE phone = ANY($1::text[])`,
        [phones]
      );
    }
  }
  return { sent: count, results };
}

/*
 * One note per agent every half hour (18 Dec 2026). An agent posted about
 * sixty properties on 17 Dec, and Arthur, Ronald, Sharon and Zam were each
 * sent a "New property from … — waiting for review" for every one of them:
 * about 240 messages from the makaug number in a day. The first property of
 * a run still goes at once; the ones after it, within half an hour of the
 * last note about that agent, wait and go together.
 */
function agentAlertBatchMs() {
  const configured = Number(process.env.LEAD_DESK_AGENT_BATCH_MS || 30 * 60_000);
  return Math.max(60_000, Number.isFinite(configured) ? configured : 30 * 60_000);
}

async function lastAgentAlertAt(db, agentId = '') {
  if (!/^[0-9a-f-]{36}$/i.test(String(agentId || ''))) return null;
  const row = (await db.query(
    `SELECT MAX((extra_fields->>'team_alert_sent_at')::timestamptz) AS at
       FROM properties
      WHERE agent_id = $1::uuid
        AND extra_fields ? 'team_alert_sent_at'
        AND created_at >= NOW() - INTERVAL '2 days'`,
    [agentId]
  ).catch(() => ({ rows: [] }))).rows[0];
  return row && row.at ? new Date(row.at) : null;
}

async function markAgentAlertSent(db, propertyIds = []) {
  const ids = propertyIds.filter((id) => /^[0-9a-f-]{36}$/i.test(String(id || '')));
  if (!ids.length) return;
  await db.query(
    `UPDATE properties
        SET extra_fields = COALESCE(extra_fields, '{}'::jsonb) || jsonb_build_object('team_alert_sent_at', NOW()::text)
      WHERE id = ANY($1::uuid[])`,
    [ids]
  ).catch(() => null);
}

async function holdOrBatchAgentAlert(db, { propertyId = '', agentId = '', agentName = '', body = '', extraRecipients = [], send = sendToTeam } = {}) {
  if (!text(body)) return { skipped: 'no_body' };
  // Quiet hours: held for the morning message, as before.
  if (inQuietHours() || !/^[0-9a-f-]{36}$/i.test(String(propertyId || '')) || !/^[0-9a-f-]{36}$/i.test(String(agentId || ''))) {
    const outcome = await holdOrSendToTeam(db, { propertyId, body, type: 'agent_property_submitted', kind: 'submitted', extraRecipients });
    if (outcome.sent) await markAgentAlertSent(db, [propertyId]);
    return outcome;
  }
  const last = await lastAgentAlertAt(db, agentId);
  const windowMs = agentAlertBatchMs();
  if (last && Date.now() - last.getTime() < windowMs) {
    const batchAfter = new Date(last.getTime() + windowMs).toISOString();
    await db.query(
      `UPDATE properties
          SET extra_fields = COALESCE(extra_fields, '{}'::jsonb)
            || jsonb_build_object('team_alert_deferred', jsonb_build_object(
                 'body', $2::text,
                 'extra_recipients', $3::jsonb,
                 'kind', 'submitted_batch',
                 'agent_id', $4::text,
                 'agent_name', $5::text,
                 'batch_after', $6::text,
                 'deferred_at', NOW()::text
               ))
        WHERE id = $1`,
      [propertyId, body, JSON.stringify(extraRecipients), agentId, text(agentName, 'an agent'), batchAfter]
    );
    return { deferred: true, batched: true, propertyId, batchAfter };
  }
  const results = await send(db, body, 'agent_property_submitted', { extraRecipients });
  if (results.some((r) => ['queued', 'sent', 'simulated'].includes(r.status))) await markAgentAlertSent(db, [propertyId]);
  return { sent: true, results };
}

function agentBatchHeader(count = 0, agentName = '') {
  const n = Number(count) || 0;
  return `🏠 *${n} more ${n === 1 ? 'property' : 'properties'} from ${text(agentName, 'an agent')} — waiting for review*`;
}

async function sendAgentAlertBatches(db, { force = false, send = sendToTeam } = {}) {
  if (!force && inQuietHours()) return { skipped: 'quiet_hours' };
  const due = await db.query(
    `SELECT id, inquiry_reference, created_at, status, extra_fields->'team_alert_deferred' AS deferred,
            (SELECT a.full_name FROM agents a WHERE a.id = properties.agent_id) AS agent_name_now
       FROM properties
      WHERE extra_fields->'team_alert_deferred'->>'kind' = 'submitted_batch'
        AND NOT (extra_fields->'team_alert_deferred' ? 'sent_at')
        AND created_at >= NOW() - INTERVAL '3 days'
        AND ($1::boolean OR COALESCE((extra_fields->'team_alert_deferred'->>'batch_after')::timestamptz, NOW()) <= NOW())
      ORDER BY created_at ASC
      LIMIT 60`,
    [Boolean(force)]
  ).catch(() => ({ rows: [] }));
  const rows = due.rows.filter((row) => row.deferred && typeof row.deferred === 'object' && text(row.deferred.body));
  if (!rows.length) return { sent: 0 };
  // A property staff have already reviewed needs no note: it is marked sent, unlisted.
  const reviewed = rows.filter((row) => row.status && String(row.status).toLowerCase() !== 'pending').map((row) => row.id);
  if (reviewed.length) {
    await db.query(
      `UPDATE properties
          SET extra_fields = jsonb_set(extra_fields, '{team_alert_deferred,sent_at}', to_jsonb(NOW()::text))
        WHERE id = ANY($1::uuid[])`,
      [reviewed]
    ).catch(() => null);
  }
  const waiting = rows.filter((row) => !reviewed.includes(row.id));
  if (!waiting.length) return { sent: 0, reviewed: reviewed.length };
  const groups = new Map();
  waiting.forEach((row) => {
    const key = text(row.deferred.agent_id, 'unknown');
    groups.set(key, [...(groups.get(key) || []), row]);
  });
  let sent = 0;
  const outcomes = [];
  for (const group of groups.values()) {
    const extraRecipients = [...new Set(group.flatMap((row) => (Array.isArray(row.deferred.extra_recipients) ? row.deferred.extra_recipients : [])
      .map((value) => String(value || '').replace(/\D+/g, '')).filter(Boolean)))];
    if (!teamRecipients(extraRecipients).length) continue;
    // The name on their page now: five minutes after an agent's name was put
    // right, a note went out under the old one (31 Dec 2026).
    const lines = [agentBatchHeader(group.length, group[0].agent_name_now || group[0].deferred.agent_name), ''];
    group.forEach((row, index) => {
      const item = withListingLinks(String(row.deferred.body).trim(), { ...row, source: 'property' })
        .replace(/^🏠 \*New property from [^\n]*\n?/, '')
        .replace(/^Agent: .*$/m, '')
        .replace(/\n{2,}/g, '\n')
        .trim();
      lines.push(`${index + 1}. ${item}`, '');
    });
    const agentLine = String(group[0].deferred.body || '').match(/^Agent: .*$/m);
    if (agentLine) lines.push(agentLine[0]);
    const results = await send(db, lines.join('\n').trim(), 'agent_property_submitted_batch', { extraRecipients });
    outcomes.push(...results);
    if (results.some((r) => ['queued', 'sent', 'simulated'].includes(r.status))) {
      const ids = group.map((row) => row.id);
      await db.query(
        `UPDATE properties
            SET extra_fields = jsonb_set(extra_fields, '{team_alert_deferred,sent_at}', to_jsonb(NOW()::text))
          WHERE id = ANY($1::uuid[])`,
        [ids]
      );
      await markAgentAlertSent(db, ids);
      sent += group.length;
    }
  }
  return { sent, results: outcomes };
}

/** One reminder per request that passes the target without going to an agent. */
async function sendOverdueReminders(db, { force = false } = {}) {
  if (!alertRecipients().length) return { skipped: 'no_recipients' };
  if (!force && inQuietHours()) return { skipped: 'quiet_hours' };
  const late = await db.query(
    `SELECT * FROM demand_leads
      WHERE archived_at IS NULL AND first_sent_at IS NULL
        AND due_at < NOW()
        AND asked_at >= NOW() - INTERVAL '2 days'
        AND NOT (metadata ? 'reminded_at')
      ORDER BY asked_at ASC
      LIMIT 25`
  );
  if (!late.rows.length) return { sent: 0 };
  const orderedLate = late.rows.slice().sort((a, b) => {
    const ua = detectShortStayUrgency(a);
    const ub = detectShortStayUrgency(b);
    if (ua.urgent !== ub.urgent) return ua.urgent ? -1 : 1;
    if (ua.isShortTerm !== ub.isShortTerm) return ua.isShortTerm ? -1 : 1;
    return new Date(a.asked_at) - new Date(b.asked_at);
  });
  const lines = [
    `Reminder: ${orderedLate.length} lead-desk request${orderedLate.length === 1 ? ' has' : 's have'} passed SLA without going to an agent:`,
    '',
    ...orderedLate.map((l) => {
      const u = detectShortStayUrgency(l);
      const waitMins = Math.max(1, Math.round((Date.now() - new Date(l.asked_at).getTime()) / 60000));
      const waitLabel = waitMins < 120 ? `${waitMins}m` : `${Math.round(waitMins / 60)}h`;
      if (u.isShortTerm) {
        const tag = u.urgent ? `🚨 URGENT SHORT-STAY OVERDUE (${u.slaMinutes}m SLA)` : `🏡 SHORT-STAY OVERDUE (${u.slaMinutes}m SLA)`;
        return `${tag}: ${leadLine(l)} — waiting ${waitLabel}`;
      }
      return `${leadLine(l)} — waiting ${waitLabel}`;
    }),
    '',
    `Open the desk: ${siteUrl()}/admin (Leads & Notifications)`
  ];
  const results = await sendToTeam(db, lines.join('\n'), 'lead_desk_overdue_reminder');
  if (results.some((r) => ['queued', 'sent', 'simulated'].includes(r.status))) {
    await db.query(
      `UPDATE demand_leads SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('reminded_at', NOW()) WHERE id = ANY($1::uuid[])`,
      [late.rows.map((r) => r.id)]
    );
  }
  return { sent: late.rows.length, results };
}

function kampalaHour(date = new Date()) {
  return Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Africa/Kampala' }).format(date));
}

function kampalaDay(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala' }).format(date);
}

let schedulerTimer = null;
let reportClaimedFor = null;

const MATCH_EVERY_MS = Math.max(5 * 60_000, Number(process.env.LEAD_DESK_MATCH_EVERY_MS || 60 * 60_000));
let lastScheduledMatchAt = 0;

let leadDeskRunning = false;
async function tickLeadDesk(db) {
  if (leadDeskRunning) return { skipped: true, reason: 'already_running' };
  leadDeskRunning = true;
  try {
  return await runBackgroundWork(async () => {
    lastRefreshAt = Date.now();
    await syncDemandLeads(db, { days: 365 });
    // The listing match scan is the heavy part; the timer runs it at most
    // hourly (opening the desk still refreshes it). The tick itself stays on
    // its short poll because it carries the new-lead alerts and reminders.
    if (Date.now() - lastScheduledMatchAt >= MATCH_EVERY_MS) {
      lastScheduledMatchAt = Date.now();
      await refreshMatches(db);
    }
    await sendNewLeadAlerts(db).catch((error) => logger.warn('Lead desk new-lead alert failed', { error: error.message }));
    await sendOverdueReminders(db).catch((error) => logger.warn('Lead desk reminder failed', { error: error.message }));
    await sendDeferredPropertyAlerts(db).catch((error) => logger.warn('Lead desk overnight property alert failed', { error: error.message }));
    await sendAgentAlertBatches(db).catch((error) => logger.warn('Lead desk agent alert batch failed', { error: error.message }));
    const reportHour = Math.max(0, Math.min(23, Number(process.env.LEAD_DESK_REPORT_HOUR || 7)));
    if (kampalaHour() === reportHour) {
      // Claim today's report before sending, so a slow send, a failed log or
      // a second tick in the same hour cannot send it twice.
      const today = kampalaDay();
      const claim = reportClaimedFor === today ? { rows: [] } : await db.query(
        `INSERT INTO notifications (channel, type, status, payload_summary)
         SELECT 'whatsapp', 'lead_desk_daily_report', 'sending', jsonb_build_object('day', $1::text)
          WHERE NOT EXISTS (
            SELECT 1 FROM notifications WHERE type = 'lead_desk_daily_report'
               AND created_at >= NOW() - INTERVAL '20 hours'
          )
         RETURNING id`,
        [today]
      ).catch(() => ({ rows: [] }));
      if (claim.rows.length) {
        reportClaimedFor = today;
        await autoSendOverdue(db).catch((error) => logger.warn('Lead desk auto-send failed', { error: error.message }));
        let status = 'skipped_no_recipients';
        if (reportRecipients().length || process.env.LEAD_DESK_REPORT_EMAIL) {
          const sent = await sendDailyReport(db, { actor: `scheduler:${today}`, log: false });
          status = sent.results.some((r) => ['queued', 'sent', 'simulated'].includes(r.status)) ? 'sent' : 'failed';
          await db.query(`UPDATE notifications SET status = $2, payload_summary = payload_summary || $3::jsonb WHERE id = $1`,
            [claim.rows[0].id, status, JSON.stringify({ results: sent.results })]).catch(() => {});
        } else {
          await db.query(`UPDATE notifications SET status = $2 WHERE id = $1`, [claim.rows[0].id, status]).catch(() => {});
        }
      }
    }
  });
  } finally {
    leadDeskRunning = false;
  }
}

function startLeadDeskScheduler(db) {
  if (schedulerTimer || !process.env.DATABASE_URL || process.env.LEAD_DESK_SCHEDULER_ENABLED === 'false') return;
  const pollMs = Math.max(2 * 60_000, Number(process.env.LEAD_DESK_POLL_MS || 5 * 60_000));
  // observeJob names the desk in the stall and memory logs.
  // Every pollMs from its own boot delay, apart from pay_link and billing (7 Dec 2026).
  // Who gets the owner's notices too, read before the first notice goes, and
  // again at every tick after.
  require('./teamNoticeCopiesService').loadNoticeCopies(db).catch(() => null);
  schedulerTimer = startStaggeredInterval('lead_desk', () => observeJob('lead_desk', async () => {
    await require('./teamNoticeCopiesService').loadNoticeCopies(db).catch(() => null);
    return tickLeadDesk(db);
  })
    .catch((error) => logger.error('Lead desk tick failed', { error: error.message })), pollMs);
  logger.info('Lead desk scheduler armed', { pollMs, slaHours: slaHours(), alertRecipients: alertRecipients().length, reportHourKampala: Number(process.env.LEAD_DESK_REPORT_HOUR || 7) });
}

function csvCell(value) {
  const s = value == null ? '' : (typeof value === 'object' ? JSON.stringify(value) : String(value));
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

async function deskCsv(db, { view = 'all' } = {}) {
  const desk = await loadDesk(db, { view, limit: 20000 });
  const header = ['asked_at', 'source', 'name', 'phone', 'email', 'want', 'area', 'budget', 'message', 'status', 'due_at', 'first_sent_at', 'agents', 'agent_responses', 'matched_listings', 'client_notified_at', 'removed_reason'];
  const lines = [header.map(csvCell).join(',')];
  desk.groups.forEach((g) => g.leads.forEach((l) => {
    const refs = Array.isArray(l.referrals) ? l.referrals : [];
    lines.push([
      l.asked_at, SOURCES[l.source] || l.source, l.name, l.phone, l.email, l.want, l.area, l.budget, l.message, l.status,
      l.due_at, l.first_sent_at, refs.map((r) => r.agent_name).join('; '), refs.map((r) => RESPONSES[r.response] || r.response).join('; '),
      (Array.isArray(l.matches) ? l.matches : []).map((m) => m.reference || m.id).join('; '), l.client_notified_at, l.archived_reason
    ].map(csvCell).join(','));
  }));
  return `﻿${lines.join('\n')}`;
}

module.exports = {
  WANT_SQL,
  AREA_SQL,
  wroteItThemselves,
  maskNumbersForTeam,
  withListingLinks,
  judgeDemandLead,
  leadLine,
  ARCHIVE_REASONS,
  inQuietHours,
  sendNewLeadAlerts,
  sendOverdueReminders,
  sendDeferredPropertyAlerts,
  holdOrSendToTeam,
  holdOrBatchAgentAlert,
  sendAgentAlertBatches,
  agentBatchHeader,
  agentAlertBatchMs,
  alertTeamListingRejected,
  alertTeamConversationNeedsPerson,
  alertTeamUnclearVoiceNote,
  alertTeamMissedCall,
  missedCallWho,
  kampalaWhen,
  warnAboutQuietTeamMembers,
  leadWantsFurnished,
  listingSaysFurnished,
  nudgeTeamMembersBeforeTheyGoQuiet,
  teamWindowNudgeMessage,
  teamMemberName,
  listingRejectedAlertBody,
  sendToTeam,
  teamRecipients,
  alertRecipients,
  reportRecipients,
  slaHours,
  shortStaySlaMinutes,
  detectShortStayUrgency,
  applyShortStaySla,
  alertTeamShortStayLead,
  syncAndAlertShortStayLead,
  internalPhoneKeys,
  loadExtraInternalPhones,
  teamRecipientsNow,
  RESPONSES,
  SOURCES,
  archiveLeads,
  archiveOlderThan,
  autoSendOverdue,
  buildClientMatchMessage,
  buildDailyReport,
  staleReferralLine,
  waitingForAHello,
  waitingForAHelloLine,
  waitingKindWord,
  buildNudgeMessage,
  deskCsv,
  loadDesk,
  inferWantFromText,
  inferDealIntentFromText,
  inferBedroomsFromText,
  scoreLeadListingMatch,
  withBudgetThePersonGave,
  onListingApproved,
  notifyClientOfMatch,
  notifyAllEligibleMatches,
  markClientContacted,
  nudgeReferral,
  recordResponse,
  referLeads,
  refreshIfStale,
  refreshMatches,
  restoreLeads,
  sendDailyReport,
  startLeadDeskScheduler,
  syncDemandLeads,
  firstSyncDays,
  tickLeadDesk
};
