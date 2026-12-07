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
// A row can be written to for this long after its call started (a call is 3 minutes at most).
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

async function startConversation(db, { sessionKey, language, creditsUsedBefore }) {
  await db.query(
    `INSERT INTO emma_conversations (session_key, language, credits_used_before, outcome)
     VALUES ($1, $2, $3, 'started') ON CONFLICT (session_key) DO NOTHING`,
    [sessionKey, LANGS.includes(language) ? language : null, Number.isFinite(Number(creditsUsedBefore)) ? Number(creditsUsedBefore) : null]
  );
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
            credits_used_before, credits_used_after, greeted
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
  startConversation
};
