'use strict';

/**
 * Re-call loop (Arthur, 1 Dec 2026): "these are the people he called
 * yesterday... they didn't say hi. Then he needs to be able to recall them
 * again... after 24 hours."
 *
 * Someone whose latest call outcome (by this caller) is a yes comes back on the
 * caller's screen 24 hours after the call, ahead of their list, until it is
 * done or the outcome changes. Since 17 Dec 2026 (Arthur: callers ask for the
 * properties, not a Hi) a yes to listing (interested, will list, will send,
 * signed up) is done when their first property reaches us; a payment promise
 * is done when they write to us on WhatsApp, as before.
 *
 * Read only: whatsapp_messages and the properties are only read. Nothing here
 * sends a WhatsApp or an SMS.
 */
const db = require('../config/database');
const { isFortune } = require('../utils/leaveFortuneAlone');

const RECALL_OUTCOMES = Object.freeze(new Set(['interested', 'will_list', 'promised', 'signed_up', 'will_say_hi']));
/** A yes to listing: done when their first property reaches us (17 Dec 2026). */
const PROPERTY_OUTCOMES = Object.freeze(new Set(['interested', 'will_list', 'will_say_hi', 'signed_up']));
const RECALL_AFTER_MS = 24 * 3600 * 1000;
const RECALL_WINDOW_DAYS = 14;
// "Ask to send properties" tab (was "Ask to say Hi", Arthur, 1 Dec 2026 14:41 UK): everyone due is listed there, oldest yes
// first, in their own tab, so they never crowd the Get new agents list. The 06:19 "50 a day" cap
// is now the day's aim shown on that tab (RECALL_DAILY_CAP, default 50); it no longer hides anyone.
// A day is a Kampala day. Done today = calls from the tab (or an older "Re-call ·" card) since 00:00 Kampala.
const RECALL_LABEL_PREFIX = 'Re-call ·';
const SAY_HI_TASK = 'say_hi';
const IN_PERSON_VERSION = 'in_person_pre_2026_10_26';
function recallDailyCap(env = process.env) {
  const n = parseInt(env.RECALL_DAILY_CAP, 10);
  return Number.isFinite(n) && n >= 0 ? n : 50;
}
const kampalaDayStart = (now) => new Date(`${new Date(now.getTime() + 3 * 3600000).toISOString().slice(0, 10)}T00:00:00+03:00`);

/** Pure: oldest yes first. */
const oldestFirst = (list) => [...list].sort((a, b) => new Date(a.called_at) - new Date(b.called_at));

async function recallsDoneToday(pk, now) {
  const r = await db.query(
    `SELECT COUNT(DISTINCT phone_key)::int AS n FROM call_attempts
      WHERE person_key = $1 AND status = 'done' AND (task_key = $4 OR source_label LIKE $2)
        AND COALESCE(wrapped_at, tapped_at, shown_at) >= $3::timestamptz`,
    [pk, `${RECALL_LABEL_PREFIX}%`, kampalaDayStart(now), SAY_HI_TASK]
  );
  return Number((r.rows[0] || {}).n || 0);
}

const last3 = (v) => { const d = String(v || '').replace(/\D/g, ''); return d.length >= 3 ? `•••${d.slice(-3)}` : ''; };

/** Pure: when this latest attempt is due to come back (or null when it never does). done: they did what we asked. */
function recallDueAt(last, done) {
  if (!last || done || !RECALL_OUTCOMES.has(last.outcome)) return null;
  const at = new Date(last.at || last.wrapped_at || last.tapped_at || last.shown_at).getTime();
  return Number.isFinite(at) ? new Date(at + RECALL_AFTER_MS) : null;
}

/** Pure: is this yes done? A yes to listing needs their first property; a payment promise a WhatsApp message. */
function recallDone(outcome, { saidHi = false, sentProperty = false } = {}) {
  return PROPERTY_OUTCOMES.has(outcome) ? Boolean(sentProperty) : Boolean(saidHi || sentProperty);
}

/**
 * The caller's yes-but-not-done-yet people from the last 14 days (a no-answer since does not end it;
 * do not contact, Fortune and the in-person-consent people are left out); due ones oldest yes first.
 * Two lean reads on the staff pool: latest attempts, then inbound WhatsApp
 * for just those numbers since the oldest call.
 */
async function recallBoard(personKey, { now = new Date() } = {}) {
  const pk = String(personKey || '').trim();
  if (!pk) return { sent: [], waiting: [], due: [], cap: recallDailyCap(), done_today: 0 };
  const latest = ((await db.query(
    `WITH mine AS (
       SELECT DISTINCT phone_key FROM call_attempts
        WHERE person_key = $1 AND status = 'done' AND phone_key IS NOT NULL
          AND outcome = ANY($2::text[]) AND COALESCE(wrapped_at, tapped_at) > $3::timestamptz - ($4::int * INTERVAL '1 day')
     )
     SELECT * FROM (
       SELECT DISTINCT ON (a.phone_key) a.id, a.phone_key, a.phone, a.full_name, a.person_key, a.task_key, a.outcome,
              COALESCE(a.wrapped_at, a.tapped_at, a.shown_at) AS at
         FROM call_attempts a JOIN mine USING (phone_key)
        WHERE a.status = 'done' AND a.outcome IS DISTINCT FROM 'no_answer'
        ORDER BY a.phone_key, COALESCE(a.wrapped_at, a.shown_at) DESC
     ) l
     WHERE l.person_key = $1 AND l.outcome = ANY($2::text[])
       AND NOT EXISTS (SELECT 1 FROM call_blocks b WHERE b.phone_key = l.phone_key AND b.removed_at IS NULL)
       AND NOT EXISTS (SELECT 1 FROM agent_prospects p WHERE p.phone_key = l.phone_key AND p.do_not_contact IS TRUE)
       AND NOT EXISTS (SELECT 1 FROM users u WHERE u.marketing_consent_wording_version = $5
                         AND RIGHT(REGEXP_REPLACE(COALESCE(u.phone, ''), '[^0-9]', '', 'g'), 9) = l.phone_key)
     ORDER BY l.at DESC LIMIT 300`,
    [pk, [...RECALL_OUTCOMES], now, RECALL_WINDOW_DAYS, IN_PERSON_VERSION]
  )).rows || []).filter((r) => !isFortune({ full_name: r.full_name }));
  if (!latest.length) return { sent: [], waiting: [], due: [], cap: recallDailyCap(), done_today: 0 };
  const keys = latest.map((r) => r.phone_key);
  const since = new Date(Math.min(...latest.map((r) => new Date(r.at).getTime())));
  const hi = new Map();
  for (const h of (await db.query(
    `WITH m AS MATERIALIZED (
       SELECT RIGHT(REGEXP_REPLACE(COALESCE(user_phone, ''), '[^0-9]', '', 'g'), 9) AS k, created_at
         FROM whatsapp_messages WHERE direction = 'inbound' AND created_at >= $2::timestamptz
     )
     SELECT k, MAX(created_at) AS at FROM m WHERE k = ANY($1::text[]) GROUP BY k`,
    [keys, since]
  )).rows || []) hi.set(h.k, h.at);
  // Their properties since the oldest call (services/callingProperties.js: under their
  // profile, an agent on the number, or listed with the number).
  const sent = await require('./callingProperties').sentSince(keys, since).catch(() => new Map());
  const out = { sent: [], waiting: [], due: [] };
  for (const r of latest) {
    const hiAt = hi.get(r.phone_key);
    const saidHi = Boolean(hiAt && new Date(hiAt) >= new Date(r.at));
    const got = sent.get(r.phone_key);
    const calledAt = new Date(r.at).getTime();
    const theirs = got ? (got.ats || []).filter((at) => new Date(at).getTime() >= calledAt) : [];
    const sentProperty = theirs.length > 0;
    const done = recallDone(r.outcome, { saidHi, sentProperty });
    const dueAt = recallDueAt(r, done);
    const item = {
      attempt_id: r.id, phone_key: r.phone_key, phone: r.phone, task_key: r.task_key, full_name: r.full_name || '',
      phone_tail: last3(r.phone || r.phone_key), outcome: r.outcome, called_at: r.at,
      said_hi: saidHi, hi_at: saidHi ? hiAt : null,
      sent_property: sentProperty, property_at: sentProperty ? new Date(Math.min(...theirs.map((at) => new Date(at).getTime()))) : null, properties: theirs.length,
      done, due_at: dueAt, due: Boolean(dueAt && dueAt.getTime() <= now.getTime())
    };
    if (done) out.sent.push(item); else out.waiting.push(item);
    if (item.due) out.due.push(item);
  }
  out.cap = recallDailyCap();
  out.done_today = await recallsDoneToday(pk, now);
  out.due = oldestFirst(out.due);
  return out;
}

/** What the staff home shows: no full phone numbers, last 3 digits only. */
function publicBoard(board) {
  const strip = ({ phone, phone_key: _k, attempt_id: _a, task_key: _t, ...rest }) => rest;
  return {
    sent: board.sent.slice(0, 50).map(strip),
    waiting: board.waiting.slice(0, 50).map(strip),
    counts: { sent: board.sent.length, waiting: board.waiting.length, due: board.due.length, cap: board.cap, done_today: board.done_today || 0 }
  };
}

module.exports = { RECALL_LABEL_PREFIX, SAY_HI_TASK, recallDailyCap, oldestFirst, kampalaDayStart, RECALL_OUTCOMES, PROPERTY_OUTCOMES, RECALL_AFTER_MS, RECALL_WINDOW_DAYS, recallDueAt, recallDone, recallBoard, publicBoard };
