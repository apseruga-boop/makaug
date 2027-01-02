'use strict';

/**
 * Staff desk phone eye (Sharon, 15 Dec 2026: Ronald and Zam could only see the
 * last 3 digits of the people they want to call back to chase payment).
 * The desk lists (My pipeline, Agents to approve, Owes us money, Missed calls)
 * keep showing phones as the last 3 digits. The eye asks here for ONE number,
 * which is shown for 10 seconds and logged, the same as the Agents & owners eye.
 * Read-only apart from the audit row.
 */
const db = require('../config/database');
const { canonicalUgPhone } = require('../utils/ugPhone');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS = ['attempt', 'agent', 'owe', 'missed', 'wa_missed', 'job'];

function httpError(status, message) { const e = new Error(message); e.status = status; return e; }

async function one(sql, params) {
  return (await db.query(sql, params)).rows[0] || null;
}

/**
 * kind + id -> { phone, name } or throws 400/404.
 * personKey: the caller's own calling name (attempts and missed calls are only
 * revealed for rows on that person's own desk, unless king).
 */
async function lookup(kind, id, { personKey = '', king = false } = {}) {
  const k = String(kind || '');
  const v = String(id || '').trim();
  if (!KINDS.includes(k) || !v || v.length > 80) throw httpError(400, 'Unknown number to show.');
  let row = null;
  if (k === 'attempt') {
    if (!UUID_RE.test(v)) throw httpError(400, 'Unknown number to show.');
    row = await one('SELECT phone, full_name AS name, person_key FROM call_attempts WHERE id = $1', [v]);
    if (row && !king && personKey && row.person_key !== personKey) row = null;
  } else if (k === 'agent') {
    if (!UUID_RE.test(v)) throw httpError(400, 'Unknown number to show.');
    row = await one("SELECT COALESCE(NULLIF(phone, ''), whatsapp) AS phone, full_name AS name FROM agents WHERE id = $1", [v]);
  } else if (k === 'owe') {
    if (/^pay:MK[A-Za-z0-9]+$/.test(v)) {
      row = await one(
        `SELECT COALESCE(NULLIF(a.phone, ''), a.whatsapp, l.sent_to, l.payer_phone) AS phone,
                COALESCE(a.full_name, l.payer_name) AS name
           FROM pay_links l LEFT JOIN agents a ON a.id = l.agent_id WHERE l.code = $1`, [v.slice(4)]);
    } else if (UUID_RE.test(v)) {
      row = await one("SELECT COALESCE(NULLIF(phone, ''), whatsapp) AS phone, full_name AS name FROM agents WHERE id = $1", [v]);
    } else throw httpError(400, 'Unknown number to show.');
  } else if (k === 'missed') {
    if (!/^\d{1,15}$/.test(v)) throw httpError(400, 'Unknown number to show.');
    row = await one('SELECT phone, name, person_key FROM call_missed WHERE id = $1', [v]);
    if (row && !king && personKey && row.person_key !== personKey) row = null;
  } else if (k === 'job') {
    // Jobs are shared between the team, so either of them may ring the person.
    if (!UUID_RE.test(v)) throw httpError(400, 'Unknown number to show.');
    if (!king && !personKey) throw httpError(403, 'Your login has no calling name yet. Ask King.');
    row = await one("SELECT subject_phone AS phone, subject_name AS name FROM staff_jobs WHERE id = $1 AND status = 'open'", [v]);
  } else if (k === 'wa_missed') {
    if (!UUID_RE.test(v)) throw httpError(400, 'Unknown number to show.');
    row = await one('SELECT phone, contact_name AS name FROM whatsapp_call_events WHERE id = $1', [v]);
  }
  if (!row) throw httpError(404, 'That number was not found.');
  const phone = canonicalUgPhone(String(row.phone || '').trim()) || String(row.phone || '').trim();
  if (!phone) throw httpError(404, 'No number on file.');
  return { phone, name: row.name || '' };
}

async function logLook({ kind, id, name, userId, by }) {
  try {
    await db.query(
      'INSERT INTO audit_logs (actor_id, action, details) VALUES ($1, $2, $3::jsonb)',
      [userId || 'staff', 'staff_desk_phone_revealed', JSON.stringify({ kind, ref: id, name: name || '', by: by || 'staff', at: new Date().toISOString() })]
    );
  } catch (_) { /* a look is never blocked by the log */ }
}

module.exports = { lookup, logLook, KINDS };
