'use strict';

/**
 * Re-call loop (Arthur, 1 Dec 2026): "these are the people he called
 * yesterday... they didn't say hi. Then he needs to be able to recall them
 * again... after 24 hours."
 *
 * Someone whose latest call outcome (by this caller) is a yes (interested,
 * will list, promised, signed up) and who has not sent us any WhatsApp
 * message since that call comes back on the caller's screen 24 hours after
 * the call, ahead of their list, until they say Hi or the outcome changes.
 *
 * Read only: whatsapp_messages is only read (inbound rows). Nothing here
 * sends a WhatsApp or an SMS.
 */
const db = require('../config/database');

const RECALL_OUTCOMES = Object.freeze(new Set(['interested', 'will_list', 'promised', 'signed_up']));
const RECALL_AFTER_MS = 24 * 3600 * 1000;
const RECALL_WINDOW_DAYS = 14;
// Arthur, 1 Dec 2026 06:19 UK: "Cap re-calls at 50 a day, oldest yes first". The rest roll over.
// A day is a Kampala day. Re-calls already made today (calls started from a "Re-call ·" card) use up the cap.
const RECALL_LABEL_PREFIX = 'Re-call ·';
function recallDailyCap(env = process.env) {
  const n = parseInt(env.RECALL_DAILY_CAP, 10);
  return Number.isFinite(n) && n >= 0 ? n : 50;
}
const kampalaDayStart = (now) => new Date(`${new Date(now.getTime() + 3 * 3600000).toISOString().slice(0, 10)}T00:00:00+03:00`);

/** Pure: the oldest yes first, up to what is left of today's cap; the rest roll over. */
function applyDailyCap(due, { cap = recallDailyCap(), doneToday = 0 } = {}) {
  const slots = Math.max(0, cap - Math.max(0, Number(doneToday) || 0));
  const sorted = [...due].sort((a, b) => new Date(a.called_at) - new Date(b.called_at));
  return { due: sorted.slice(0, slots), rolled: sorted.slice(slots) };
}

async function recallsDoneToday(pk, now) {
  const r = await db.query(
    `SELECT COUNT(DISTINCT phone_key)::int AS n FROM call_attempts
      WHERE person_key = $1 AND status = 'done' AND source_label LIKE $2
        AND COALESCE(wrapped_at, tapped_at, shown_at) >= $3::timestamptz`,
    [pk, `${RECALL_LABEL_PREFIX}%`, kampalaDayStart(now)]
  );
  return Number((r.rows[0] || {}).n || 0);
}

const last3 = (v) => { const d = String(v || '').replace(/\D/g, ''); return d.length >= 3 ? `•••${d.slice(-3)}` : ''; };

/** Pure: when this latest attempt is due to come back (or null when it never does). */
function recallDueAt(last, saidHi) {
  if (!last || saidHi || !RECALL_OUTCOMES.has(last.outcome)) return null;
  const at = new Date(last.at || last.wrapped_at || last.tapped_at || last.shown_at).getTime();
  return Number.isFinite(at) ? new Date(at + RECALL_AFTER_MS) : null;
}

/**
 * The caller's yes-but-no-Hi people from the last 14 days, newest call first.
 * Two lean reads on the staff pool: latest attempts, then inbound WhatsApp
 * for just those numbers since the oldest call.
 */
async function recallBoard(personKey, { now = new Date() } = {}) {
  const pk = String(personKey || '').trim();
  if (!pk) return { said_hi: [], waiting: [], due: [], rolled_over: [], cap: recallDailyCap(), done_today: 0 };
  const latest = (await db.query(
    `WITH mine AS (
       SELECT DISTINCT phone_key FROM call_attempts
        WHERE person_key = $1 AND status = 'done' AND phone_key IS NOT NULL
          AND outcome = ANY($2::text[]) AND COALESCE(wrapped_at, tapped_at) > $3::timestamptz - ($4::int * INTERVAL '1 day')
     )
     SELECT * FROM (
       SELECT DISTINCT ON (a.phone_key) a.id, a.phone_key, a.phone, a.full_name, a.person_key, a.task_key, a.outcome,
              COALESCE(a.wrapped_at, a.tapped_at, a.shown_at) AS at
         FROM call_attempts a JOIN mine USING (phone_key)
        WHERE a.status = 'done'
        ORDER BY a.phone_key, COALESCE(a.wrapped_at, a.shown_at) DESC
     ) l
     WHERE l.person_key = $1 AND l.outcome = ANY($2::text[])
     ORDER BY l.at DESC LIMIT 300`,
    [pk, [...RECALL_OUTCOMES], now, RECALL_WINDOW_DAYS]
  )).rows || [];
  if (!latest.length) return { said_hi: [], waiting: [], due: [], rolled_over: [], cap: recallDailyCap(), done_today: 0 };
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
  const out = { said_hi: [], waiting: [], due: [] };
  for (const r of latest) {
    const hiAt = hi.get(r.phone_key);
    const saidHi = Boolean(hiAt && new Date(hiAt) >= new Date(r.at));
    const dueAt = recallDueAt(r, saidHi);
    const item = {
      attempt_id: r.id, phone_key: r.phone_key, phone: r.phone, task_key: r.task_key, full_name: r.full_name || '',
      phone_tail: last3(r.phone || r.phone_key), outcome: r.outcome, called_at: r.at,
      said_hi: saidHi, hi_at: saidHi ? hiAt : null, due_at: dueAt, due: Boolean(dueAt && dueAt.getTime() <= now.getTime())
    };
    if (saidHi) out.said_hi.push(item); else out.waiting.push(item);
    if (item.due) out.due.push(item);
  }
  out.cap = recallDailyCap();
  out.done_today = out.due.length ? await recallsDoneToday(pk, now) : 0;
  const capped = applyDailyCap(out.due, { cap: out.cap, doneToday: out.done_today });
  for (const item of capped.rolled) { item.due = false; item.rolled_over = true; }
  out.due = capped.due;
  out.rolled_over = capped.rolled;
  return out;
}

/** What the staff home shows: no full phone numbers, last 3 digits only. */
function publicBoard(board) {
  const strip = ({ phone, phone_key: _k, attempt_id: _a, task_key: _t, ...rest }) => rest;
  return {
    said_hi: board.said_hi.slice(0, 50).map(strip),
    waiting: board.waiting.slice(0, 50).map(strip),
    counts: { said_hi: board.said_hi.length, waiting: board.waiting.length, due: board.due.length, rolled_over: (board.rolled_over || []).length, cap: board.cap, done_today: board.done_today || 0 }
  };
}

module.exports = { RECALL_LABEL_PREFIX, recallDailyCap, applyDailyCap, kampalaDayStart, RECALL_OUTCOMES, RECALL_AFTER_MS, RECALL_WINDOW_DAYS, recallDueAt, recallBoard, publicBoard };
