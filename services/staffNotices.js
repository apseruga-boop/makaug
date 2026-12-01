'use strict';

const db = require('../config/database');

const COLS = 'id, staff_user_id, from_label, body, created_at, acknowledged_at';

/**
 * Pace notices (Arthur, 1 Dec 2026: "I want the notifications"). On weekdays,
 * at each Kampala checkpoint a caller gets one friendly banner with the calls
 * logged so far today and how many are still needed. Written once per
 * checkpoint per day (unique notice_key), the first time the caller's desk asks
 * for notices after that time. Only the latest checkpoint shows: a newer one
 * marks the older unread pace notice as read. In-app only, never WhatsApp/SMS.
 */
const PACE_DAILY_TARGET = 100;
const PACE_CHECKPOINTS = Object.freeze([
  { min: 11 * 60, label: '11am', target: 30 },
  { min: 13 * 60, label: '1pm', target: 40 },
  { min: 15 * 60 + 45, label: '3:45pm', target: 75 },
  { min: 17 * 60 + 30, label: '5:30pm', target: 100 }
]);
const PACE_FROM = 'the makaug.com team';
const EAT_OFFSET_MS = 3 * 3600000; // Kampala is UTC+3 all year.

function kampalaNow(now = new Date()) {
  const k = new Date(now.getTime() + EAT_OFFSET_MS);
  const day = k.toISOString().slice(0, 10);
  return { day, dow: k.getUTCDay(), min: k.getUTCHours() * 60 + k.getUTCMinutes(), dayStart: new Date(`${day}T00:00:00+03:00`) };
}

/** The latest checkpoint already passed today (weekdays only), or null. */
function dueCheckpoint(now = new Date()) {
  const k = kampalaNow(now);
  if (k.dow === 0 || k.dow === 6) return null;
  let cp = null;
  for (const c of PACE_CHECKPOINTS) if (k.min >= c.min) cp = c;
  return cp ? { ...cp, day: k.day, dayStart: k.dayStart, key: `pace:${k.day}:${cp.min}` } : null;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Warm, supportive wording; a happy well-done version when on or above target. */
function paceText(firstName, calls, cp) {
  const name = String(firstName || '').trim() || 'there';
  const n = Math.max(0, Number(calls) || 0);
  const toMark = Math.max(0, cp.target - n);
  const toDay = Math.max(0, PACE_DAILY_TARGET - n);
  const hello = `Hi ${name}, how are you doing? Hope you're well!`;
  if (cp.target >= PACE_DAILY_TARGET) {
    if (!toDay) return `${hello} Well done! You've logged ${plural(n, 'call', 'calls')} today, the full ${PACE_DAILY_TARGET}. Thank you so much for all your hard work today, it really makes a difference!`;
    return `${hello} It's ${cp.label} and you've logged ${plural(n, 'call', 'calls')} so far today. Just ${toDay} more to reach ${PACE_DAILY_TARGET}. You're nearly there, you can do it! Thank you for all your effort today.`;
  }
  if (!n) return `${hello} Quick ${cp.label} check-in: no calls logged yet today, and that's okay! The ${cp.label} mark is ${cp.target}, so let's get going now, one friendly call at a time. You've got this, we're cheering you on!`;
  if (!toMark) return `${hello} Well done! It's ${cp.label} and you've logged ${plural(n, 'call', 'calls')} so far today, right on track for the ${cp.target} mark. Just ${toDay} more to reach ${PACE_DAILY_TARGET} today. Keep it up, you're doing brilliantly!`;
  return `${hello} Quick ${cp.label} check-in: you've logged ${plural(n, 'call', 'calls')} so far today. The ${cp.label} mark is ${cp.target}, so just ${toMark} more to get there, and ${toDay} to reach ${PACE_DAILY_TARGET} today. You've got this, we're cheering you on!`;
}

// Checkpoints already written by this process (skips the query until the next one).
const paceWritten = new Set();

/**
 * Write the due pace notice for one caller, once. Two small queries at most,
 * and none at all once this process has written today's latest checkpoint.
 */
async function ensurePaceNotice(userId, personKey, { now = new Date(), firstName = '' } = {}) {
  const pk = String(personKey || '').trim();
  if (!pk) return null;
  const cp = dueCheckpoint(now);
  if (!cp) return null;
  const memo = `${userId}|${cp.key}`;
  if (paceWritten.has(memo)) return null;
  const c = await db.query(
    `SELECT COUNT(*)::int AS calls FROM call_attempts
      WHERE person_key = $1 AND tapped_at >= $2 AND status = 'done' AND COALESCE(outcome, '') <> 'no_answer'`,
    [pk, cp.dayStart]
  );
  const calls = Number((c.rows && c.rows[0] && c.rows[0].calls) || 0);
  const body = paceText(firstName, calls, cp);
  // One statement: mark older unread pace notices read, then add this checkpoint once.
  await db.query(
    `WITH old AS (
       UPDATE staff_notices SET acknowledged_at = NOW()
        WHERE staff_user_id = $1 AND acknowledged_at IS NULL
          AND notice_key LIKE 'pace:%' AND notice_key <> $3
          AND NOT EXISTS (SELECT 1 FROM staff_notices x WHERE x.staff_user_id = $1 AND x.notice_key = $3)
       RETURNING id
     )
     INSERT INTO staff_notices (staff_user_id, from_label, body, notice_key)
     VALUES ($1, $2, $4, $3)
     ON CONFLICT (staff_user_id, notice_key) WHERE notice_key IS NOT NULL DO NOTHING`,
    [userId, PACE_FROM, cp.key, body]
  );
  paceWritten.add(memo);
  return { key: cp.key, calls, target: cp.target, body };
}

function userIdOf(id) {
  const s = String(id || '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) {
    const err = new Error('Sign in first.');
    err.status = 401;
    throw err;
  }
  return s;
}

function noticeIdOf(id) {
  const n = parseInt(String(id || ''), 10);
  if (!Number.isFinite(n) || n < 1) {
    const err = new Error('Unknown message.');
    err.status = 400;
    throw err;
  }
  return n;
}

function asNotice(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    staff_user_id: String(row.staff_user_id),
    from_label: String(row.from_label || 'Arthur'),
    body: String(row.body || ''),
    created_at: row.created_at,
    acknowledged_at: row.acknowledged_at || null
  };
}

/**
 * Unacknowledged messages for the signed-in staff user only.
 * One cheap read, on the reserved staff database lane (callers already wrap
 * /api/admin with withStaffDb).
 */
async function unreadFor(userId, { personKey = '', scope = '', firstName = '', now = new Date() } = {}) {
  const id = userIdOf(userId);
  if (scope === 'caller' && personKey) {
    // A pace notice must never stop the banner from loading.
    try { await ensurePaceNotice(id, personKey, { now, firstName }); } catch (_) { /* next load retries */ }
  }
  const r = await db.query(
    `SELECT ${COLS}
       FROM staff_notices
      WHERE staff_user_id = $1 AND acknowledged_at IS NULL
      ORDER BY created_at ASC, id ASC`,
    [id]
  );
  return (r.rows || []).map(asNotice);
}

/**
 * Mark one of my notices as read. A second tap on the same message is a
 * no-op success. Another person's message is not found.
 */
async function acknowledge(userId, noticeId) {
  const id = userIdOf(userId);
  const nid = noticeIdOf(noticeId);
  const r = await db.query(
    `UPDATE staff_notices
        SET acknowledged_at = NOW()
      WHERE id = $1 AND staff_user_id = $2 AND acknowledged_at IS NULL
      RETURNING ${COLS}`,
    [nid, id]
  );
  if (r.rowCount) return { notice: asNotice(r.rows[0]), already: false };
  const existing = await db.query(
    `SELECT ${COLS} FROM staff_notices WHERE id = $1 AND staff_user_id = $2`,
    [nid, id]
  );
  if (!existing.rowCount) {
    const err = new Error('Message not found.');
    err.status = 404;
    throw err;
  }
  return { notice: asNotice(existing.rows[0]), already: true };
}

module.exports = { unreadFor, acknowledge, ensurePaceNotice, dueCheckpoint, paceText, PACE_CHECKPOINTS, _paceWritten: paceWritten };
