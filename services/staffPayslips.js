'use strict';

const crypto = require('crypto');
const db = require('../config/database');

/**
 * Payslips on the staff desk (Arthur, 15 Dec 2026: "post them stamped PAID on
 * the 23rd"). Private salary documents:
 * - the PDF bytes are only in staff_payslips (migration 295), never in the
 *   repo, a public folder or the logs;
 * - a staff login sees only its own slips, and only once release_at has
 *   passed. Before then the list does not show it and the file is a 404;
 * - King may see and upload any slip. An upload also schedules the
 *   "Message from Arthur" notice for release_at (staff_notices.visible_from).
 */
const MAX_BYTES = 5 * 1024 * 1024;
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const META = 'id, staff_user_id, period, file_name, byte_size, release_at, viewed_at, created_at, updated_at';

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function notFound() { return fail(404, 'Payslip not found.'); }

function userIdOf(id) {
  const s = String(id || '').trim();
  if (!UUID_RE.test(s)) throw fail(401, 'Sign in first.');
  return s;
}

function slipIdOf(id) {
  const s = String(id == null ? '' : id).trim();
  if (!/^\d{1,15}$/.test(s) || Number(s) < 1) throw notFound();
  return s;
}

function asSlip(row, { king = false } = {}) {
  if (!row) return null;
  const out = {
    id: Number(row.id),
    period: String(row.period),
    file_name: String(row.file_name || ''),
    byte_size: Number(row.byte_size || 0),
    release_at: row.release_at,
    viewed_at: row.viewed_at || null
  };
  if (king) {
    out.staff_user_id = String(row.staff_user_id);
    out.staff_name = [row.first_name, row.last_name].filter(Boolean).join(' ') || String(row.email || '');
    out.released = Boolean(row.release_at && new Date(row.release_at).getTime() <= Date.now());
    out.created_at = row.created_at || null;
    out.updated_at = row.updated_at || null;
  }
  return out;
}

/** My released payslips, newest month first. A slip not yet released is not listed. */
async function listMine(userId) {
  const id = userIdOf(userId);
  const r = await db.query(
    `SELECT ${META} FROM staff_payslips
      WHERE staff_user_id = $1 AND release_at <= NOW()
      ORDER BY period DESC, id DESC`,
    [id]
  );
  return (r.rows || []).map((row) => asSlip(row));
}

/**
 * The file for one payslip. Staff: only their own and only once released,
 * otherwise 404 (the same answer as a slip that does not exist). King: any.
 */
async function fileFor({ userId = '', king = false } = {}, slipId) {
  const sid = slipIdOf(slipId);
  let r;
  if (king) {
    r = await db.query('SELECT id, staff_user_id, period, file_name, mime_type, file_bytes FROM staff_payslips WHERE id = $1', [sid]);
  } else {
    const uid = userIdOf(userId);
    r = await db.query(
      'SELECT id, staff_user_id, period, file_name, mime_type, file_bytes FROM staff_payslips WHERE id = $1 AND staff_user_id = $2 AND release_at <= NOW()',
      [sid, uid]
    );
  }
  const row = r.rows && r.rows[0];
  if (!row || !row.file_bytes) throw notFound();
  if (!king) {
    try { await db.query('UPDATE staff_payslips SET viewed_at = NOW() WHERE id = $1 AND viewed_at IS NULL', [sid]); } catch (_) { /* viewing still works */ }
  }
  return {
    id: Number(row.id),
    period: String(row.period),
    file_name: safeFileName(row.file_name, row.period),
    mime_type: 'application/pdf',
    bytes: Buffer.isBuffer(row.file_bytes) ? row.file_bytes : Buffer.from(row.file_bytes)
  };
}

function safeFileName(name, period) {
  let s = String(name || '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '').slice(0, 100);
  if (!s) s = 'payslip_' + String(period || '').replace(/[^0-9-]/g, '');
  if (!/\.pdf$/i.test(s)) s += '.pdf';
  return s;
}

/** King: every payslip (no file bytes) and the staff logins a slip can go to. */
async function kingList() {
  const [slips, staff] = await Promise.all([
    db.query(
      `SELECT p.id, p.staff_user_id, p.period, p.file_name, p.byte_size, p.release_at, p.viewed_at, p.created_at, p.updated_at,
              u.first_name, u.last_name, u.email
         FROM staff_payslips p JOIN users u ON u.id = p.staff_user_id
        ORDER BY p.period DESC, u.first_name ASC, p.id DESC
        LIMIT 500`
    ),
    db.query(
      `SELECT id, first_name, last_name, email FROM users
        WHERE role = 'moderator' AND COALESCE(status, 'active') NOT IN ('deleted', 'disabled', 'suspended')
        ORDER BY first_name ASC, email ASC
        LIMIT 200`
    )
  ]);
  return {
    slips: (slips.rows || []).map((row) => asSlip(row, { king: true })),
    staff: (staff.rows || []).map((u) => ({ id: String(u.id), name: [u.first_name, u.last_name].filter(Boolean).join(' ') || String(u.email || ''), first_name: String(u.first_name || '') }))
  };
}

function monthLabel(period) {
  const [y, m] = String(period).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function defaultNotice(firstName, period) {
  const name = String(firstName || '').trim();
  return `Hi${name ? ' ' + name : ''}, hope you're well! Your ${monthLabel(period)} payslip is ready. Tap to view it. Arthur`;
}

function pdfFromBase64(value) {
  let s = String(value || '').trim();
  const m = /^data:application\/pdf;base64,/i.exec(s);
  if (m) s = s.slice(m[0].length);
  if (!s || !/^[A-Za-z0-9+/=\s]+$/.test(s)) throw fail(400, 'Choose a PDF file.');
  const buf = Buffer.from(s, 'base64');
  if (buf.length < 100 || buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw fail(400, 'That file is not a PDF.');
  if (buf.length > MAX_BYTES) throw fail(400, 'That PDF is too big (5 MB at most).');
  return buf;
}

/**
 * King uploads (or replaces) one staff member's payslip for a month, and
 * schedules its notice for the release time. Replacing a month resets the
 * notice to unread, at the new release time.
 */
async function upload({ by = 'King' } = {}, body = {}) {
  const staffUserId = String(body.staff_user_id || '').trim();
  if (!UUID_RE.test(staffUserId)) throw fail(400, 'Choose who the payslip is for.');
  const period = String(body.period || '').trim();
  if (!PERIOD_RE.test(period)) throw fail(400, 'Choose the month (YYYY-MM).');
  const release = new Date(String(body.release_at || ''));
  if (!body.release_at || Number.isNaN(release.getTime())) throw fail(400, 'Choose when they can see it.');
  const bytes = pdfFromBase64(body.pdf_base64);
  const u = await db.query("SELECT id, first_name FROM users WHERE id = $1 AND role IN ('moderator', 'admin', 'super_admin')", [staffUserId]);
  if (!u.rowCount) throw fail(400, 'That staff login was not found.');
  const notice = String(body.notice_text || '').trim().slice(0, 1000) || defaultNotice(u.rows[0].first_name, period);
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  const fileName = safeFileName(body.file_name, period);
  const saved = await db.query(
    `INSERT INTO staff_payslips (staff_user_id, period, file_name, file_bytes, byte_size, sha256, release_at, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (staff_user_id, period) DO UPDATE
       SET file_name = EXCLUDED.file_name, file_bytes = EXCLUDED.file_bytes, byte_size = EXCLUDED.byte_size,
           sha256 = EXCLUDED.sha256, release_at = EXCLUDED.release_at, created_by = EXCLUDED.created_by,
           updated_at = NOW(), viewed_at = NULL
     RETURNING ${META}`,
    [staffUserId, period, fileName, bytes, bytes.length, sha, release.toISOString(), String(by || 'King').slice(0, 80)]
  );
  const slip = saved.rows[0];
  await db.query(
    `INSERT INTO staff_notices (staff_user_id, from_label, body, notice_key, visible_from, payslip_id)
     VALUES ($1, 'Arthur', $2, $3, $4, $5)
     ON CONFLICT (staff_user_id, notice_key) WHERE notice_key IS NOT NULL DO UPDATE
       SET body = EXCLUDED.body, visible_from = EXCLUDED.visible_from, payslip_id = EXCLUDED.payslip_id, acknowledged_at = NULL`,
    [staffUserId, notice, 'payslip:' + period, slip.release_at, slip.id]
  );
  return { ...asSlip(slip), sha256: sha };
}

module.exports = { listMine, fileFor, kingList, upload, safeFileName, pdfFromBase64, defaultNotice, MAX_BYTES };
