'use strict';

const db = require('../config/database');
const { isStaffClosedDay } = require('../config/staffClosedDays');

const COLS = 'id, staff_user_id, from_label, body, created_at, acknowledged_at, pinned_until, visible_from, payslip_id';
// A notice with visible_from (a scheduled one, e.g. a payslip) is hidden until
// then, and a "Got it" stamped before then (a later notice migration marking
// older Arthur notices read) does not count: it still shows when it is due.
const VISIBLE = '(visible_from IS NULL OR visible_from <= NOW())';
const UNREAD = '(acknowledged_at IS NULL OR (visible_from IS NOT NULL AND acknowledged_at < visible_from))';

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

/** A checkpoint's mark for this caller's own daily target (the table above is for 100). */
function scaledTarget(cp, daily = PACE_DAILY_TARGET) {
  const d = Math.max(1, Number(daily) || PACE_DAILY_TARGET);
  return cp.target >= PACE_DAILY_TARGET ? d : Math.max(1, Math.round((cp.target * d) / PACE_DAILY_TARGET));
}

/** The latest checkpoint already passed today (weekdays only), or null. */
function dueCheckpoint(now = new Date()) {
  const k = kampalaNow(now);
  if (k.dow === 0 || k.dow === 6) return null;
  if (isStaffClosedDay(k.day)) return null; // office closed (Christmas break 2026/27)
  let cp = null;
  for (const c of PACE_CHECKPOINTS) if (k.min >= c.min) cp = c;
  return cp ? { ...cp, day: k.day, dayStart: k.dayStart, key: `pace:${k.day}:${cp.min}` } : null;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Warm, supportive wording; a happy well-done version when on or above target. */
function paceText(firstName, calls, cp, daily = PACE_DAILY_TARGET) {
  const name = String(firstName || '').trim() || 'there';
  const n = Math.max(0, Number(calls) || 0);
  const D = Math.max(1, Number(daily) || PACE_DAILY_TARGET);
  const toMark = Math.max(0, cp.target - n);
  const toDay = Math.max(0, D - n);
  const hello = `Hi ${name}, how are you doing? Hope you're well!`;
  if (cp.target >= D) {
    if (!toDay) return `${hello} Well done! You've logged ${plural(n, 'call', 'calls')} today, the full ${D}. Thank you so much for all your hard work today, it really makes a difference!`;
    return `${hello} It's ${cp.label} and you've logged ${plural(n, 'call', 'calls')} so far today. Just ${toDay} more to reach ${D}. You're nearly there, you can do it! Thank you for all your effort today.`;
  }
  if (!n) return `${hello} Quick ${cp.label} check-in: no calls logged yet today, and that's okay! The ${cp.label} mark is ${cp.target}, so let's get going now, one friendly call at a time. You've got this, we're cheering you on!`;
  if (!toMark) return `${hello} Well done! It's ${cp.label} and you've logged ${plural(n, 'call', 'calls')} so far today, right on track for the ${cp.target} mark. Just ${toDay} more to reach ${D} today. Keep it up, you're doing brilliantly!`;
  return `${hello} Quick ${cp.label} check-in: you've logged ${plural(n, 'call', 'calls')} so far today. The ${cp.label} mark is ${cp.target}, so just ${toMark} more to get there, and ${toDay} to reach ${D} today. You've got this, we're cheering you on!`;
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
  // Their own target (call_targets) and their calls so far today. No target: no notice.
  const c = await db.query(
    `SELECT (SELECT COUNT(*)::int FROM call_attempts
              WHERE person_key = $1 AND tapped_at >= $2 AND status = 'done' AND COALESCE(outcome, '') <> 'no_answer') AS calls,
            (SELECT calls_per_day FROM call_targets WHERE person_key = $1 AND effective_from <= $3::date
              ORDER BY effective_from DESC LIMIT 1) AS daily`,
    [pk, cp.dayStart, cp.day]
  );
  const row = (c.rows && c.rows[0]) || {};
  const daily = Number(row.daily) || 0;
  if (daily <= 0) { paceWritten.add(memo); return null; }
  const calls = Number(row.calls || 0);
  const mark = { ...cp, target: scaledTarget(cp, daily) };
  const body = paceText(firstName, calls, mark, daily);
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
  return { key: cp.key, calls, target: mark.target, daily, body };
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
    // A "Got it" from before a scheduled notice was due does not count (see UNREAD).
    acknowledged_at: row.acknowledged_at && !(row.visible_from && new Date(row.acknowledged_at).getTime() < new Date(row.visible_from).getTime()) ? row.acknowledged_at : null,
    pinned_until: row.pinned_until || null,
    pinned: Boolean(row.pinned_until && new Date(row.pinned_until).getTime() > Date.now()),
    payslip_id: row.payslip_id == null ? null : Number(row.payslip_id)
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
      WHERE staff_user_id = $1
        AND ${VISIBLE}
        AND (${UNREAD} OR (pinned_until IS NOT NULL AND pinned_until > NOW()))
      ORDER BY COALESCE(visible_from, created_at) ASC, id ASC`,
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
      WHERE id = $1 AND staff_user_id = $2 AND ${VISIBLE} AND ${UNREAD}
      RETURNING ${COLS}`,
    [nid, id]
  );
  if (r.rowCount) return { notice: asNotice(r.rows[0]), already: false };
  const existing = await db.query(
    `SELECT ${COLS} FROM staff_notices WHERE id = $1 AND staff_user_id = $2 AND ${VISIBLE}`,
    [nid, id]
  );
  if (!existing.rowCount) {
    const err = new Error('Message not found.');
    err.status = 404;
    throw err;
  }
  return { notice: asNotice(existing.rows[0]), already: true };
}

module.exports = { unreadFor, acknowledge, ensurePaceNotice, dueCheckpoint, paceText, PACE_CHECKPOINTS, scaledTarget, _paceWritten: paceWritten };
