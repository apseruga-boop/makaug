'use strict';

const db = require('../config/database');

const COLS = 'id, staff_user_id, from_label, body, created_at, acknowledged_at';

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
async function unreadFor(userId) {
  const id = userIdOf(userId);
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

module.exports = { unreadFor, acknowledge };
