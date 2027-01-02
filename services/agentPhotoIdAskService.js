'use strict';

/**
 * Every agent is asked for their ID and a photo, once, by the assistant.
 *
 * 2 Jan 2027: of thirty approved agents eighteen had neither, and nobody who
 * joins after a phone call was ever asked. Arthur: "to improve the governance
 * of the website and to make sure our visitors trust our agents". So the day
 * after their first property goes live they are asked, kindly and once, for
 * what is missing. An agent the number could not write to (WhatsApp lets it
 * answer only people who wrote in the last seven days) is asked the day after
 * he writes again.
 *
 * What they send back is read by the photo and ID step (agentUploadStep in
 * routes/whatsapp.js): the ID goes to King only, the photo on their page,
 * each after their YES.
 */

const dbDefault = require('../config/database');
const logger = require('../config/logger');
const { agentIdOnFileSql } = require('./publicAgentEligibilityService');

// The words the photo and ID step knows our asking by (agentPicturesExpected).
const ASK_PHRASES = ['clear photo of your national ID', 'photo of yourself, or your logo'];
const ASKED = 'agent_photo_id_asked';
const SKIPPED = 'agent_photo_id_ask_skipped';
const NEW_AGENT_DAYS = 7;
const MOST_IN_ONE_RUN = 8;
const KAMPALA_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const ID_LINE = "a clear photo of your national ID, front and back. Your page then gets the *Verified* tick. It's private: only makaug's admin team can see it, and it never goes on the website.";
const PHOTO_LINE = 'a clear photo of yourself, or your logo.';

/** What an agent is asked. `missing` { id, photo }; `isNew` for the day after their first property went live. */
function askText({ name = '', missing = {}, isNew = true } = {}) {
  const both = Boolean(missing.id && missing.photo);
  const hello = `Hi${name ? ` ${name}` : ''} 👋`;
  const what = both ? 'two things' : 'one thing';
  const opening = isNew
    ? `${hello} Your first property is live, well done! To help visitors trust your page, please send ${what} here:`
    : `${hello} We're putting every agent's page in order, so that visitors can trust it. Please send ${what} here:`;
  const items = both
    ? [`*1. Your ID:* ${ID_LINE}`, `*2. Your photo:* ${PHOTO_LINE}`]
    : [missing.id ? `*Your ID:* ${ID_LINE}` : `*Your photo:* ${PHOTO_LINE}`];
  return [opening, '', ...items, '', `Just send the ${both || missing.id ? 'pictures' : 'picture'}, with no other words.`].join('\n');
}

function kampalaDay(value) {
  return new Date(new Date(value).getTime() + KAMPALA_MS).toISOString().slice(0, 10);
}

/** Between nine and six in Kampala. */
function askingHours(now = new Date()) {
  const hour = new Date(new Date(now).getTime() + KAMPALA_MS).getUTCHours();
  return hour >= 9 && hour < 18;
}

function phonesOf(agent = {}) {
  const digits = [agent.whatsapp, agent.phone].map((value) => String(value || '').replace(/\D/g, '')).filter((value) => value.length >= 9);
  const full = [...new Set(digits)].map((value) => (value.length === 10 && value.startsWith('0') ? `256${value.slice(1)}` : value));
  return { first: full[0] || '', all: [...new Set(full.flatMap((value) => [value, `+${value}`]))], key: (full[0] || '').slice(-9) };
}

async function candidates(db) {
  const hasId = agentIdOnFileSql('a');
  return (await db.query(
    `SELECT a.id::text AS id, a.full_name, a.greeting_name, a.company_name, a.phone, a.whatsapp, a.makaug_agent_number,
            (COALESCE(BTRIM(a.profile_photo_url), '') <> '') AS has_photo, ${hasId} AS has_id,
            live.first_live_at
       FROM agents a
       JOIN LATERAL (
         SELECT MIN(COALESCE(p.approved_at, p.created_at)) AS first_live_at
           FROM properties p WHERE p.agent_id = a.id AND p.status = 'approved'
       ) live ON live.first_live_at IS NOT NULL
      WHERE a.status = 'approved' AND a.removed_at IS NULL
        AND (COALESCE(BTRIM(a.profile_photo_url), '') = '' OR NOT ${hasId})
        AND NOT EXISTS (
          SELECT 1 FROM audit_logs l
           WHERE l.action IN ('${ASKED}', '${SKIPPED}') AND l.details->>'agent_id' = a.id::text
        )
      ORDER BY live.first_live_at ASC
      LIMIT 200`
  )).rows;
}

/** Why an agent is not asked now, or '' when they are. */
async function whyNotNow(db, agent, { now = new Date(), blocked = new Set(), isTeamNumber = null, waitsForThem = null } = {}) {
  const phones = phonesOf(agent);
  if (!phones.first) return 'no_number';
  if (blocked.has(phones.key)) return 'do_not_contact';
  if (typeof isTeamNumber === 'function' && isTeamNumber(phones.first)) return 'team';
  // The day after it went live, not the same evening.
  if (kampalaDay(agent.first_live_at) >= kampalaDay(now)) return 'live_today';
  const wrote = (await db.query(
    `SELECT MIN(created_at) AS first_at, MAX(created_at) AS last_at
       FROM whatsapp_messages
      WHERE user_phone = ANY($1::text[]) AND direction = 'inbound' AND created_at > $2::timestamptz`,
    [phones.all, new Date(new Date(now).getTime() - 7 * DAY_MS).toISOString()]
  )).rows[0] || {};
  if (!wrote.last_at) return 'not_written_lately';
  // Back after a while: the day after he wrote.
  if (kampalaDay(wrote.first_at) >= kampalaDay(now)) return 'wrote_today';
  // Not in the middle of what he is sending.
  if (new Date(now).getTime() - new Date(wrote.last_at).getTime() < 20 * 60 * 1000) return 'writing_now';
  const chat = (await db.query(
    `SELECT c.status, s.session_data->'agent_uploads_pending' AS uploads
       FROM (SELECT $1::text[] AS phones) p
       LEFT JOIN LATERAL (SELECT status FROM whatsapp_conversation_state WHERE phone = ANY(p.phones) ORDER BY updated_at DESC NULLS LAST LIMIT 1) c ON TRUE
       LEFT JOIN LATERAL (SELECT session_data FROM whatsapp_sessions WHERE phone = ANY(p.phones) ORDER BY updated_at DESC NULLS LAST LIMIT 1) s ON TRUE`,
    [phones.all]
  ).catch(() => ({ rows: [] }))).rows[0] || {};
  if (['needs_human', 'escalated'].includes(String(chat.status || '').toLowerCase())) return 'with_a_person';
  if (Array.isArray(chat.uploads) && chat.uploads.length) return 'sending_it_now';
  if (typeof waitsForThem === 'function' && await waitsForThem(phones.first).catch(() => true)) return 'not_written_lately';
  return '';
}

/** Whether we have asked before, by hand or by machine. */
async function askedBefore(db, agent) {
  const phones = phonesOf(agent);
  const row = (await db.query(
    `SELECT 1 FROM whatsapp_messages
      WHERE user_phone = ANY($1::text[]) AND direction = 'outbound' AND payload::text ILIKE ANY($2::text[])
      UNION ALL
     SELECT 1 FROM outbound_message_queue
      WHERE user_phone = ANY($1::text[]) AND channel = 'whatsapp' AND payload::text ILIKE ANY($2::text[]) AND status IN ('pending', 'retry')
      LIMIT 1`,
    [phones.all, ASK_PHRASES.map((phrase) => `%${phrase}%`)]
  ).catch(() => ({ rows: [] }))).rows[0];
  return Boolean(row);
}

async function note(db, action, details) {
  await db.query('INSERT INTO audit_logs (actor_id, action, details) VALUES ($1, $2, $3::jsonb)', ['makaug_assistant', action, JSON.stringify(details)]);
}

/** King: this agent is never asked. */
async function neverAsk(db, agentId, { by = '' } = {}) {
  await note(db, SKIPPED, { agent_id: String(agentId), by: String(by || '') || null });
  return true;
}

/**
 * Ask whoever is due. With dryRun nobody is written to, and everybody missing
 * something is listed with why they are or are not due.
 */
async function runAgentPhotoIdAsk(db = dbDefault, { now = new Date(), dryRun = false, isTeamNumber = null, limit = MOST_IN_ONE_RUN, deliver = null } = {}) {
  const list = [];
  let asked = 0;
  if (!dryRun && !askingHours(now)) return { asked, list, reason: 'outside_hours' };
  const agents = await candidates(db);
  if (!agents.length) return { asked, list };
  const calling = require('./callingScreen');
  const keys = agents.map((agent) => phonesOf(agent).key).filter(Boolean);
  const blocked = typeof calling.blockedKeys === 'function' ? await calling.blockedKeys(keys).catch(() => new Set()) : new Set();
  const { waitsForThem } = require('./whatsappWebBridgeService');
  const { agentGreetingName } = require('./agentNameService');
  for (const agent of agents) {
    if (asked >= limit) break;
    const missing = { id: agent.has_id !== true, photo: agent.has_photo !== true };
    const isNew = new Date(now).getTime() - new Date(agent.first_live_at).getTime() < NEW_AGENT_DAYS * DAY_MS;
    const phones = phonesOf(agent);
    const row = { agent_id: agent.id, name: agent.full_name, number_ending: phones.key.slice(-3), missing, is_new: isNew };
    if (await askedBefore(db, agent)) {
      if (!dryRun) await note(db, ASKED, { agent_id: agent.id, missing, found: 'asked_before' }).catch(() => null);
      list.push({ ...row, due: false, why: 'asked_before' });
      continue;
    }
    const why = await whyNotNow(db, agent, { now, blocked, isTeamNumber, waitsForThem });
    if (why) {
      list.push({ ...row, due: false, why });
      continue;
    }
    const body = askText({ name: agentGreetingName(agent, ''), missing, isNew });
    if (dryRun) {
      asked += 1;
      list.push({ ...row, due: true, body });
      continue;
    }
    // Marked first: a crash between the two asks nobody twice.
    await note(db, ASKED, { agent_id: agent.id, missing, is_new: isNew });
    const send = deliver || require('./leadHandoffService').deliverWhatsapp;
    const result = await send({ to: phones.first, body, kind: 'agent_photo_id_ask', leadId: null, nonce: agent.id });
    asked += 1;
    list.push({ ...row, due: true, status: result?.status || '' });
  }
  return { asked, list };
}

let timer = null;
let running = false;

/** Every twenty minutes of the working day. AGENT_PHOTO_ID_ASK=off stops it. */
function startAgentPhotoIdAsk(db = dbDefault, { isTeamNumber = null } = {}) {
  if (timer || !process.env.DATABASE_URL || String(process.env.AGENT_PHOTO_ID_ASK || '').toLowerCase() === 'off') return null;
  const { startStaggeredInterval } = require('../utils/schedulerStagger');
  const { observeJob } = require('../utils/memoryLog');
  const tick = async () => {
    if (running || !askingHours()) return;
    running = true;
    try {
      const result = await runAgentPhotoIdAsk(db, { isTeamNumber });
      if (result.asked) logger.info('Agents asked for their photo and ID', { asked: result.asked });
    } catch (error) {
      logger.warn('Agents could not be asked for their photo and ID', { error: error.message || String(error) });
    } finally {
      running = false;
    }
  };
  timer = startStaggeredInterval('agent_photo_id_ask', () => observeJob('agent_photo_id_ask', tick), 20 * 60_000);
  return timer;
}

module.exports = {
  ASK_PHRASES,
  ASKED,
  SKIPPED,
  askText,
  askingHours,
  askedBefore,
  candidates,
  neverAsk,
  phonesOf,
  runAgentPhotoIdAsk,
  startAgentPhotoIdAsk,
  whyNotNow
};
