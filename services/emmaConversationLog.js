'use strict';

// Emma's conversation log (table emma_conversations, migration 283).
// The page sends what happened in a call; everything is cleaned here before it
// is stored: phone numbers are masked to their last 3 digits, email addresses
// become [email], sizes are capped, and only listing ids and our own random
// session key are kept. The contact a visitor leaves stays on the lead row.

const crypto = require('crypto');

const SESSION_KEY = /^emc_[0-9a-f]{24}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TURNS = 200;
const MAX_TEXT = 1000;
const MAX_TOOL_CALLS = 40;
const OPEN_VIA = ['tool', 'voice', 'tap'];
const LANGS = ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar'];
// A row can be written to for this long after its call started (a call is 2 minutes at most).
const WRITE_WINDOW_MINUTES = 30;

function newSessionKey() {
  return `emc_${crypto.randomBytes(12).toString('hex')}`;
}

function maskPhoneDigits(raw) {
  const digits = String(raw).replace(/\D/g, '');
  return `${'*'.repeat(Math.max(0, digits.length - 3))}${digits.slice(-3)}`;
}

// Emails out, phone numbers (9 or more digits, spaces/dashes/dots allowed) masked.
function maskContact(value) {
  return String(value == null ? '' : value)
    .replace(/[^\s@<>()"']+@[^\s@<>()"']+\.[a-z]{2,}/gi, '[email]')
    .replace(/\+?\d[\d\s().-]{7,}\d/g, (match) => (match.replace(/\D/g, '').length >= 9 ? maskPhoneDigits(match) : match));
}

function cleanText(value, max = MAX_TEXT) {
  return maskContact(String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, max);
}

const int = (value, min, max) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : null;
};

function cleanArgs(args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return {};
  const out = {};
  for (const [key, value] of Object.entries(args).slice(0, 16)) {
    const k = String(key).replace(/[^a-z0-9_]/gi, '').slice(0, 40);
    if (!k) continue;
    if (typeof value === 'number' || typeof value === 'boolean') out[k] = value;
    else if (value != null) out[k] = cleanText(value, 160);
  }
  return out;
}

function cleanRecord(body = {}) {
  const b = body && typeof body === 'object' ? body : {};
  const transcript = (Array.isArray(b.transcript) ? b.transcript : []).slice(-MAX_TURNS).map((turn) => ({
    role: turn && turn.role === 'user' ? 'user' : 'emma',
    text: cleanText(turn && turn.text),
    t: int(turn && turn.t, 0, 3600000)
  })).filter((turn) => turn.text);
  const toolCalls = (Array.isArray(b.tool_calls) ? b.tool_calls : []).slice(0, MAX_TOOL_CALLS).map((call) => ({
    name: String((call && call.name) || '').replace(/[^a-z_]/gi, '').slice(0, 40),
    args: cleanArgs(call && call.args),
    ok: Boolean(call && call.ok),
    ms: int(call && call.ms, 0, 600000),
    card: int(call && call.card, 0, 50),
    results: int(call && call.results, 0, 1000000),
    t: int(call && call.t, 0, 3600000)
  })).filter((call) => call.name);
  const cardsShown = (Array.isArray(b.cards_shown) ? b.cards_shown : []).slice(0, MAX_TOOL_CALLS).map((set) => ({
    ids: (Array.isArray(set && set.ids) ? set.ids : []).map(String).filter((id) => UUID.test(id)).slice(0, 10),
    origins: String((set && set.origins) || '').replace(/[^a-z_,]/gi, '').slice(0, 120),
    t: int(set && set.t, 0, 3600000)
  }));
  const cardOpens = (Array.isArray(b.card_opens) ? b.card_opens : []).slice(0, MAX_TOOL_CALLS).map((open) => ({
    n: int(open && open.n, 0, 50),
    id: UUID.test(String((open && open.id) || '')) ? String(open.id) : null,
    via: OPEN_VIA.includes(open && open.via) ? open.via : 'tool',
    ok: open && open.ok !== undefined ? Boolean(open.ok) : true,
    t: int(open && open.t, 0, 3600000)
  }));
  const notices = (Array.isArray(b.notices) ? b.notices : []).slice(0, 40).map((n) => ({
    type: String((n && n.type) || '').replace(/[^a-z_.]/gi, '').slice(0, 60),
    code: String((n && n.code) || '').replace(/[^a-z0-9_.-]/gi, '').slice(0, 60),
    t: int(n && n.t, 0, 3600000)
  })).filter((n) => n.type);
  return {
    providerConversationId: /^[A-Za-z0-9_-]{4,80}$/.test(String(b.provider_conversation_id || '')) ? String(b.provider_conversation_id) : null,
    language: LANGS.includes(b.language) ? b.language : null,
    transcript,
    toolCalls,
    cardsShown,
    cardOpens,
    notices,
    greeted: b.greeted === undefined ? null : Boolean(b.greeted),
    ended: Boolean(b.ended),
    endReason: b.end_reason ? String(b.end_reason).replace(/[^a-z_-]/gi, '').slice(0, 40) : null,
    durationSeconds: int(b.duration_seconds, 0, 3600)
  };
}

function outcomeOf(record, { contactCaptured = false } = {}) {
  if (contactCaptured) return 'contact_left';
  if (record.cardOpens.some((o) => o.ok)) return 'opened_listing';
  if (record.toolCalls.some((c) => c.name === 'search_listings')) return 'searched';
  if (record.transcript.some((t) => t.role === 'user')) return 'talked';
  return 'no_conversation';
}

// The day Nuance counts credits in: UTC (00:00 UTC; that is 00:00 in London in winter, 01:00 in summer).
const TODAY_SQL = "started_at >= (date_trunc('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')";
// A call that counts against a visitor's one-a-day and the daily cap: Emma spoke, or it is still running.
const BILLABLE_SQL = "outcome IS DISTINCT FROM 'refused' AND (greeted IS TRUE OR (ended_at IS NULL AND started_at > NOW() - INTERVAL '4 minutes'))";
const REFUSAL_REASONS = ['busy', 'out_of_credits', 'daily_cap', 'visitor_limit', 'ip_limit', 'disabled', 'rate_limited', 'unavailable'];

async function startConversation(db, { sessionKey, language, creditsUsedBefore, source = null, page = null, visitorHash = null, ipHash = null }) {
  await db.query(
    `INSERT INTO emma_conversations (session_key, language, credits_used_before, outcome, source, page, visitor_hash, ip_hash)
     VALUES ($1, $2, $3, 'started', $4, $5, $6, $7) ON CONFLICT (session_key) DO NOTHING`,
    [
      sessionKey, LANGS.includes(language) ? language : null,
      Number.isFinite(Number(creditsUsedBefore)) ? Number(creditsUsedBefore) : null,
      source === 'public' || source === 'test' ? source : null,
      page ? String(page).split(/[?#]/)[0].slice(0, 120) : null,
      visitorHash, ipHash
    ]
  );
}

// A call we turned away, so missed demand shows up in the usage report.
async function logRefusal(db, { reason, language, source = 'public', page = null, visitorHash = null, ipHash = null }) {
  const why = REFUSAL_REASONS.includes(reason) ? reason : 'unavailable';
  await db.query(
    `INSERT INTO emma_conversations (session_key, language, outcome, end_reason, ended_at, duration_seconds, source, page, visitor_hash, ip_hash)
     VALUES ($1, $2, 'refused', $3, NOW(), 0, $4, $5, $6, $7)`,
    [newSessionKey(), LANGS.includes(language) ? language : null, why, source === 'test' ? 'test' : 'public', page ? String(page).split(/[?#]/)[0].slice(0, 120) : null, visitorHash, ipHash]
  );
}

// What today's calls look like (UTC day), for the limits. Test-page calls count
// toward the daily cap (they spend the same credits) but not toward a visitor's one a day.
async function todaysCounts(db, { visitorHash = null, ipHash = null, maxSeconds = 120 } = {}) {
  const result = await db.query(
    `SELECT
        COUNT(*) FILTER (WHERE ${BILLABLE_SQL})::int AS sessions_today,
        COUNT(*) FILTER (WHERE ${BILLABLE_SQL} AND source = 'public' AND $1::text IS NOT NULL AND visitor_hash = $1)::int AS visitor_today,
        COUNT(*) FILTER (WHERE ${BILLABLE_SQL} AND source = 'public' AND $2::text IS NOT NULL AND ip_hash = $2)::int AS ip_today,
        COUNT(*) FILTER (WHERE outcome IS DISTINCT FROM 'refused' AND ended_at IS NULL AND started_at > NOW() - ($3::int * INTERVAL '1 second'))::int AS active_now
       FROM emma_conversations
      WHERE ${TODAY_SQL}`,
    [visitorHash, ipHash, Math.round(maxSeconds) + 30]
  );
  const row = (result.rows && result.rows[0]) || {};
  return { sessionsToday: row.sessions_today || 0, visitorToday: row.visitor_today || 0, ipToday: row.ip_today || 0, activeNow: row.active_now || 0 };
}

// Per-day usage for the admin report (UTC days, newest first).
async function usageByDay(db, { days = 7 } = {}) {
  const d = Math.max(1, Math.min(90, Math.round(Number(days)) || 7));
  const result = await db.query(
    `SELECT to_char(started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
            COUNT(*) FILTER (WHERE outcome IS DISTINCT FROM 'refused')::int AS sessions,
            COUNT(*) FILTER (WHERE outcome IS DISTINCT FROM 'refused' AND source = 'public')::int AS public_sessions,
            COUNT(*) FILTER (WHERE outcome IS DISTINCT FROM 'refused' AND source = 'test')::int AS test_sessions,
            COALESCE(SUM(duration_seconds) FILTER (WHERE outcome IS DISTINCT FROM 'refused'), 0)::int AS total_seconds,
            COALESCE(ROUND(AVG(duration_seconds) FILTER (WHERE outcome IS DISTINCT FROM 'refused' AND greeted IS TRUE)), 0)::int AS avg_seconds,
            COUNT(*) FILTER (WHERE contact_captured)::int AS leads,
            COUNT(*) FILTER (WHERE outcome IS DISTINCT FROM 'refused' AND jsonb_array_length(card_opens) > 0)::int AS sessions_with_cards_opened,
            COALESCE(SUM((SELECT COUNT(*) FROM jsonb_array_elements(tool_calls) c WHERE c->>'name' = 'search_listings')) FILTER (WHERE outcome IS DISTINCT FROM 'refused'), 0)::int AS searches,
            COALESCE(SUM(jsonb_array_length(card_opens)) FILTER (WHERE outcome IS DISTINCT FROM 'refused'), 0)::int AS cards_opened,
            COUNT(*) FILTER (WHERE outcome = 'refused')::int AS refused,
            COUNT(*) FILTER (WHERE outcome = 'refused' AND end_reason = 'busy')::int AS refused_busy,
            COUNT(*) FILTER (WHERE outcome = 'refused' AND end_reason = 'out_of_credits')::int AS refused_out_of_credits,
            COUNT(*) FILTER (WHERE outcome = 'refused' AND end_reason IN ('daily_cap', 'visitor_limit', 'ip_limit', 'rate_limited'))::int AS refused_limit,
            COUNT(*) FILTER (WHERE outcome = 'refused' AND end_reason IN ('disabled', 'unavailable'))::int AS refused_other
       FROM emma_conversations
      WHERE started_at > NOW() - ($1::int * INTERVAL '1 day')
      GROUP BY 1
      ORDER BY 1 DESC`,
    [d]
  );
  const reasons = await db.query(
    `SELECT to_char(started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COALESCE(end_reason, 'unknown') AS reason, COUNT(*)::int AS n
       FROM emma_conversations
      WHERE started_at > NOW() - ($1::int * INTERVAL '1 day') AND outcome IS DISTINCT FROM 'refused'
      GROUP BY 1, 2`,
    [d]
  );
  const byDay = new Map();
  for (const r of reasons.rows || []) {
    if (!byDay.has(r.day)) byDay.set(r.day, {});
    byDay.get(r.day)[r.reason] = r.n;
  }
  return (result.rows || []).map((row) => ({ ...row, end_reasons: byDay.get(row.day) || {} }));
}

// Writes the page's latest picture of the call. Only rows started in the last
// WRITE_WINDOW_MINUTES can change, so an old conversation cannot be rewritten.
async function saveConversation(db, sessionKey, record, { creditsUsedAfter = null } = {}) {
  const result = await db.query(
    `UPDATE emma_conversations SET
        provider_conversation_id = COALESCE($2, provider_conversation_id),
        language = COALESCE($3, language),
        transcript = $4::jsonb, tool_calls = $5::jsonb, cards_shown = $6::jsonb, card_opens = $7::jsonb, notices = $8::jsonb,
        greeted = COALESCE($9, greeted),
        ended_at = CASE WHEN $10 THEN COALESCE(ended_at, NOW()) ELSE ended_at END,
        end_reason = COALESCE($11, end_reason),
        duration_seconds = COALESCE($12, duration_seconds),
        credits_used_after = COALESCE($13, credits_used_after),
        outcome = CASE WHEN contact_captured THEN 'contact_left' ELSE $14 END,
        updated_at = NOW()
      WHERE session_key = $1 AND started_at > NOW() - ($15::int * INTERVAL '1 minute')
      RETURNING id`,
    [
      sessionKey, record.providerConversationId, record.language,
      JSON.stringify(record.transcript), JSON.stringify(record.toolCalls), JSON.stringify(record.cardsShown),
      JSON.stringify(record.cardOpens), JSON.stringify(record.notices),
      record.greeted, record.ended, record.endReason, record.durationSeconds,
      Number.isFinite(Number(creditsUsedAfter)) && creditsUsedAfter !== null ? Number(creditsUsedAfter) : null,
      outcomeOf(record), WRITE_WINDOW_MINUTES
    ]
  );
  return Boolean(result.rows && result.rows.length);
}

async function linkLead(db, sessionKey, { leadId, channel }) {
  if (!SESSION_KEY.test(String(sessionKey || ''))) return false;
  const result = await db.query(
    `UPDATE emma_conversations
        SET contact_captured = TRUE, contact_channel = $3, lead_id = COALESCE($2::uuid, lead_id), outcome = 'contact_left', updated_at = NOW()
      WHERE session_key = $1 AND started_at > NOW() - ($4::int * INTERVAL '1 minute')
      RETURNING id`,
    [sessionKey, UUID.test(String(leadId || '')) ? String(leadId) : null, channel || null, WRITE_WINDOW_MINUTES]
  );
  return Boolean(result.rows && result.rows.length);
}

async function listConversations(db, { days = 7, limit = 500 } = {}) {
  const d = Math.max(1, Math.min(90, Math.round(Number(days)) || 7));
  const l = Math.max(1, Math.min(2000, Math.round(Number(limit)) || 500));
  const result = await db.query(
    `SELECT id, session_key, provider_conversation_id, started_at, ended_at, duration_seconds, language, outcome, end_reason,
            transcript, tool_calls, cards_shown, card_opens, notices, contact_captured, contact_channel, lead_id,
            credits_used_before, credits_used_after, greeted, source, page
       FROM emma_conversations
      WHERE started_at > NOW() - ($1::int * INTERVAL '1 day')
      ORDER BY started_at DESC
      LIMIT $2`,
    [d, l]
  );
  return result.rows || [];
}

module.exports = {
  SESSION_KEY,
  cleanRecord,
  linkLead,
  listConversations,
  maskContact,
  newSessionKey,
  outcomeOf,
  saveConversation,
  startConversation,
  logRefusal,
  todaysCounts,
  usageByDay,
  REFUSAL_REASONS
};
