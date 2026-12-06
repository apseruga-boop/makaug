'use strict';

/**
 * "Call back" (Arthur, 5 Dec 2026): Ronald can find anyone we have a record of by name or the last
 * digits of their number, and put them on his call screen with one tap, even if they were called
 * today or are not in the queue. Also the incoming-call list and the recent numbers for the
 * Incoming call box. Calls only: nothing here sends a WhatsApp or SMS.
 *
 * Phones never leave the server in these lists: each person comes back as an opaque `ref`
 * (their number, encrypted) plus the last 3 digits. The full number appears only on the call
 * screen, exactly as for every other call.
 *
 * Still blocked: do not contact, a number open on a colleague's screen, Fortune, the
 * in-person-consent users, and practice (TEST) logins.
 */
const crypto = require('crypto');
const db = require('../config/database');
const calling = require('./callingScreen');
const sandbox = require('./callingSandbox');
const { phoneKey9, canonicalUgPhone } = require('../utils/ugPhone');
const { isFortune } = require('../utils/leaveFortuneAlone');

const { httpError } = calling;
const IN_PERSON_VERSION = 'in_person_pre_2026_10_26';
const WAITING_DAYS = 3;
const WA_DAYS = 14;

async function rows(sql, params = []) { return (await db.query(sql, params)).rows || []; }
async function safeRows(sql, params = []) { try { return await rows(sql, params); } catch (_) { return []; } }
const tail = (k) => `•••${String(k || '').slice(-3)}`;
function coded(status, code, message) { const e = httpError(status, message); e.code = code; return e; }

// ---- opaque ref: AES-256-GCM of the 9-digit key, so lists never carry a number ------------------
const secret = () => crypto.createHash('sha256').update(String(process.env.JWT_SECRET || process.env.SESSION_SECRET || 'makaug-call-back-ref')).digest();
function encodeRef(key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', secret(), iv);
  const ct = Buffer.concat([c.update(String(key), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url');
}
function decodeRef(ref) {
  try {
    const b = Buffer.from(String(ref || ''), 'base64url');
    if (b.length < 29) return '';
    const d = crypto.createDecipheriv('aes-256-gcm', secret(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    const key = Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    return /^7\d{8}$/.test(key) ? key : '';
  } catch (_) { return ''; }
}

const WORD = (w) => `%${w.replace(/[%_\\]/g, '')}%`;
const kampalaStartOfDay = () => { const k = new Date(Date.now() + 3 * 3600000); return new Date(`${k.toISOString().slice(0, 10)}T00:00:00+03:00`); };

/** Facts about a set of numbers: name, who they are, last call, WhatsApp, and why they cannot be called. */
async function describe(keys) {
  const want = [...new Set(keys.filter(Boolean))];
  if (!want.length) return [];
  const [agents, prospects, contacts, names, last, wa, blocks, dnc, inPerson, open] = await Promise.all([
    safeRows("SELECT RIGHT(regexp_replace(phone, '\\D', '', 'g'), 9) AS k, full_name FROM agents WHERE RIGHT(regexp_replace(phone, '\\D', '', 'g'), 9) = ANY($1)", [want]),
    safeRows("SELECT phone_key AS k, full_name FROM agent_prospects WHERE phone_key = ANY($1) AND COALESCE(full_name, '') <> ''", [want]),
    safeRows("SELECT phone_key AS k, name AS full_name FROM contacts WHERE phone_key = ANY($1) AND COALESCE(name, '') <> ''", [want]),
    safeRows("SELECT DISTINCT ON (phone_key) phone_key AS k, full_name FROM call_attempts WHERE phone_key = ANY($1) AND COALESCE(full_name, '') <> '' ORDER BY phone_key, shown_at DESC", [want]),
    safeRows(`SELECT DISTINCT ON (phone_key) phone_key AS k, person_key, task_key, outcome, direction, COALESCE(wrapped_at, tapped_at, shown_at) AS at
                FROM call_attempts WHERE phone_key = ANY($1) AND status = 'done' AND ${sandbox.REAL_PEOPLE()} ORDER BY phone_key, COALESCE(wrapped_at, tapped_at, shown_at) DESC`, [want]),
    safeRows(`SELECT RIGHT(regexp_replace(user_phone, '\\D', '', 'g'), 9) AS k, MIN(created_at) FILTER (WHERE direction = 'inbound') AS first_in,
                     MAX(created_at) FILTER (WHERE direction = 'inbound') AS last_in
                FROM whatsapp_messages WHERE RIGHT(regexp_replace(user_phone, '\\D', '', 'g'), 9) = ANY($1) GROUP BY 1`, [want]),
    safeRows('SELECT phone_key AS k, reason FROM call_blocks WHERE phone_key = ANY($1) AND removed_at IS NULL', [want]),
    safeRows('SELECT phone_key AS k FROM agent_prospects WHERE phone_key = ANY($1) AND do_not_contact IS TRUE', [want]),
    safeRows("SELECT RIGHT(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 9) AS k FROM users WHERE marketing_consent_wording_version = $2 AND RIGHT(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 9) = ANY($1)", [want, IN_PERSON_VERSION]),
    safeRows("SELECT phone_key AS k, person_key FROM call_attempts WHERE phone_key = ANY($1) AND status IN ('shown', 'calling')", [want])
  ]);
  const by = (list) => new Map(list.map((r) => [r.k, r]));
  const [A, P, C, N, L, W, B, D, I, O] = [agents, prospects, contacts, names, last, wa, blocks, dnc, inPerson, open].map(by);
  const out = [];
  for (const k of want) {
    const agent = A.get(k);
    const name = agent ? `${agent.full_name} (agent)` : ((C.get(k) || P.get(k) || N.get(k) || {}).full_name || '');
    if (isFortune({ full_name: (agent || C.get(k) || P.get(k) || N.get(k) || {}).full_name || '' }) || I.has(k)) continue; // never listed
    const l = L.get(k); const w = W.get(k);
    out.push({ key: k, name, is_agent: Boolean(agent), last: l || null, wa: w || null, blocked: B.has(k) || D.has(k), open_by: (O.get(k) || {}).person_key || '' });
  }
  return out;
}

function present(d, mePerson) {
  const l = d.last;
  return {
    ref: encodeRef(d.key), name: d.name, phone: tail(d.key), is_agent: d.is_agent,
    said_hi_at: d.wa ? d.wa.first_in : null, last_in_at: d.wa ? d.wa.last_in : null,
    last_call: l ? { at: l.at, by: l.person_key, outcome: l.outcome, direction: l.direction, task: l.task_key } : null,
    can_call: !d.blocked && !(d.open_by && d.open_by !== mePerson), why: d.blocked ? 'dnc' : (d.open_by && d.open_by !== mePerson ? 'busy' : '')
  };
}

/** Search by name or the last digits of a number. */
async function searchPeople(qText = '', { personKey = '', filter = 'all' } = {}) {
  const raw = String(qText || '').trim().slice(0, 60);
  const digits = raw.replace(/\D/g, '');
  const words = raw.toLowerCase().split(/\s+/).filter((w) => w.length > 1).slice(0, 4);
  if (await sandbox.isSandbox(personKey)) return { q: raw, results: [], practice: true };
  if (!(digits.length >= 3 || (!digits && raw.replace(/\s/g, '').length >= 2))) return { q: raw, results: [] };
  const like = words.map(WORD);
  const keys = new Set();
  if (digits.length >= 3) {
    const d = digits.slice(-9);
    for (const r of await safeRows(
      `SELECT k FROM (
         SELECT DISTINCT phone_key AS k FROM call_attempts WHERE phone_key LIKE '%' || $1 || '%' AND phone_key ~ '^7[0-9]{8}$'
         UNION SELECT RIGHT(regexp_replace(phone, '\\D', '', 'g'), 9) FROM agents WHERE RIGHT(regexp_replace(phone, '\\D', '', 'g'), 9) LIKE '%' || $1 || '%'
         UNION SELECT phone_key FROM agent_prospects WHERE phone_key LIKE '%' || $1 || '%'
         UNION SELECT phone_key FROM contacts WHERE phone_key LIKE '%' || $1 || '%'
         UNION SELECT RIGHT(regexp_replace(user_phone, '\\D', '', 'g'), 9) FROM whatsapp_messages
                WHERE direction = 'inbound' AND created_at > NOW() - INTERVAL '90 days' AND RIGHT(regexp_replace(user_phone, '\\D', '', 'g'), 9) LIKE '%' || $1 || '%'
       ) s WHERE k ~ '^7[0-9]{8}$' LIMIT 40`, [d])) keys.add(r.k);
  }
  if (like.length) {
    const nameTest = (col) => `(SELECT bool_and(LOWER(${col}) LIKE w) FROM unnest($1::text[]) AS w)`;
    for (const r of await safeRows(
      `SELECT k FROM (
         SELECT DISTINCT phone_key AS k FROM call_attempts WHERE COALESCE(full_name, '') <> '' AND ${nameTest('full_name')}
         UNION SELECT RIGHT(regexp_replace(phone, '\\D', '', 'g'), 9) FROM agents WHERE ${nameTest('full_name')}
         UNION SELECT phone_key FROM agent_prospects WHERE COALESCE(full_name, '') <> '' AND ${nameTest('full_name')}
         UNION SELECT phone_key FROM contacts WHERE COALESCE(name, '') <> '' AND ${nameTest('name')}
       ) s WHERE k ~ '^7[0-9]{8}$' LIMIT 40`, [like])) keys.add(r.k);
  }
  let list = await describe([...keys]);
  // Only people we have a record of (a call, a WhatsApp message, an agent or a prospect), newest activity first.
  list = list.filter((d) => d.last || d.wa || d.is_agent || d.name);
  if (filter === 'wa') list = list.filter((d) => d.wa && d.wa.last_in);
  if (filter === 'called') list = list.filter((d) => d.last);
  if (filter === 'agents') list = list.filter((d) => d.is_agent);
  const when = (d) => Math.max(d.last ? new Date(d.last.at).getTime() : 0, d.wa && d.wa.last_in ? new Date(d.wa.last_in).getTime() : 0);
  list.sort((a, b) => when(b) - when(a));
  return { q: raw, results: list.slice(0, 15).map((d) => present(d, personKey)) };
}

/** Incoming calls (answered and logged), people waiting on a WhatsApp reply, and recent numbers for the Incoming call box. */
async function recent(personKey = '', { now = new Date() } = {}) {
  if (await sandbox.isSandbox(personKey)) return { waiting_count: 0, incoming: [], waiting: [], recent: [] };
  const inc = await safeRows(
    `SELECT phone_key AS k, full_name, person_key, outcome, status, talk_s, COALESCE(wrapped_at, tapped_at, shown_at) AS at
       FROM call_attempts WHERE direction = 'inbound' AND status IN ('calling', 'done') AND ${sandbox.REAL_PEOPLE()}
        AND COALESCE(wrapped_at, tapped_at, shown_at) > NOW() - INTERVAL '7 days' ORDER BY COALESCE(wrapped_at, tapped_at, shown_at) DESC LIMIT 20`);
  const wa = await safeRows(
    `SELECT RIGHT(regexp_replace(user_phone, '\\D', '', 'g'), 9) AS k, MAX(created_at) AS last_in, COUNT(*)::int AS n
       FROM whatsapp_messages WHERE direction = 'inbound' AND created_at > NOW() - ($1 || ' days')::interval GROUP BY 1 ORDER BY MAX(created_at) DESC LIMIT 40`, [String(WA_DAYS)]);
  const calls = await safeRows(
    `SELECT DISTINCT ON (phone_key) phone_key AS k, COALESCE(wrapped_at, tapped_at, shown_at) AS at FROM call_attempts
      WHERE phone_key = ANY($1) AND status = 'done' ORDER BY phone_key, COALESCE(wrapped_at, tapped_at, shown_at) DESC`, [wa.map((r) => r.k)]);
  const lastCall = new Map(calls.map((r) => [r.k, r.at]));
  const recentCalls = await safeRows(
    `SELECT DISTINCT ON (phone_key) phone_key AS k, COALESCE(wrapped_at, tapped_at, shown_at) AS at FROM call_attempts
      WHERE status = 'done' AND phone_key ~ '^7[0-9]{8}$' AND ${sandbox.REAL_PEOPLE()} AND COALESCE(wrapped_at, tapped_at, shown_at) > NOW() - INTERVAL '7 days'
      ORDER BY phone_key, COALESCE(wrapped_at, tapped_at, shown_at) DESC LIMIT 60`);
  const described = new Map((await describe([...inc.map((r) => r.k), ...wa.map((r) => r.k), ...recentCalls.map((r) => r.k)])).map((d) => [d.key, d]));
  const incoming = inc.filter((r) => described.has(r.k)).map((r) => {
    const d = described.get(r.k);
    return { ...present(d, personKey), name: d.name || r.full_name || '', at: r.at, by: r.person_key, outcome: r.status === 'calling' ? 'on_call' : r.outcome, talk_s: r.talk_s };
  });
  const waiting = wa.filter((r) => described.has(r.k)).map((r) => {
    const d = described.get(r.k); const lc = lastCall.get(r.k);
    const unanswered = !lc || new Date(lc).getTime() < new Date(r.last_in).getTime();
    return { ...present(d, personKey), at: r.last_in, messages: r.n, unanswered: unanswered && now.getTime() - new Date(r.last_in).getTime() < WAITING_DAYS * 86400000 && d.can_call !== false };
  });
  const waiting_count = waiting.filter((w) => w.unanswered && w.can_call).length;
  const seen = new Set();
  const pool = [...incoming.map((i) => ({ k: i, at: i.at })), ...recentCalls.filter((r) => described.has(r.k)).map((r) => ({ k: present(described.get(r.k), personKey), at: r.at })),
    ...waiting.map((w) => ({ k: w, at: w.at }))].sort((a, b) => new Date(b.at) - new Date(a.at));
  const recentNumbers = [];
  for (const p of pool) { if (seen.has(p.k.ref.slice(0, 0) + p.k.phone + p.k.name)) continue; seen.add(p.k.phone + p.k.name); recentNumbers.push({ ref: p.k.ref, name: p.k.name, phone: p.k.phone, at: p.at }); if (recentNumbers.length >= 12) break; }
  return { waiting_count, incoming, waiting: waiting.slice(0, 20), recent: recentNumbers };
}

/** Put this person on the session's call screen now. Works for anyone not blocked, ignoring the queue rules. */
async function callBack(sessionId, { ref = '', waRef = '', now = new Date() } = {}) {
  const s = await calling.openSession(sessionId);
  if (await sandbox.isSandbox(s.person_key)) throw coded(409, 'practice', 'Practice account: call back is not available.');
  let key = decodeRef(ref);
  if (!key && waRef) {
    const w = (await safeRows('SELECT user_phone FROM whatsapp_messages WHERE id::text = $1', [String(waRef)]))[0];
    key = w ? phoneKey9(w.user_phone) : '';
  }
  if (!key) throw coded(400, 'not_found', 'That person was not found. Search again.');
  const [d] = await describe([key]);
  if (!d) throw coded(409, 'not_allowed', 'This number cannot be called.');
  if (d.blocked) throw coded(409, 'dnc', 'This person asked not to be called.');
  if (d.open_by && d.open_by !== s.person_key) throw coded(409, 'busy', 'Someone else has this number on screen right now.');
  const busy = (await rows("SELECT id FROM call_attempts WHERE session_id = $1 AND status = 'calling'", [sessionId]))[0];
  if (busy) throw coded(409, 'wrapup', 'Finish the wrap-up for this call first.');
  const tasks = await calling.loadTasks({ all: true });
  const task = tasks.find((t) => t.key === s.task_key) || tasks[0];
  const prev = (await safeRows('SELECT full_name FROM call_attempts WHERE phone_key = $1 AND full_name IS NOT NULL ORDER BY shown_at DESC LIMIT 1', [key]))[0];
  await db.query("UPDATE call_attempts SET status = 'released', release_reason = 'callback_search' WHERE session_id = $1 AND status = 'shown'", [sessionId]);
  const name = String(d.name || (prev && prev.full_name) || '').replace(/ \(agent\)$/, '').slice(0, 120) || null;
  const row = (await rows(
    `INSERT INTO call_attempts (session_id, person_key, task_key, phone, phone_key, full_name, source_kind, source_label, reason, script_variant, shown_at, actor_account, actor_user_id)
     SELECT $1, $2, $3, $4, $5, $6, 'callback_search', 'Call back', 'You chose to call them back', $7, $8, actor_account, actor_user_id FROM call_sessions WHERE id = $1
     ON CONFLICT (phone_key) WHERE status IN ('shown', 'calling') DO NOTHING RETURNING id`,
    [sessionId, s.person_key, task.key, canonicalUgPhone(`0${key}`), key, name, task.key === 'new_agents' ? 'lead_follow_up' : (task.script_variants || [])[0] || 'lead_follow_up', now]
  ))[0];
  if (!row) throw coded(409, 'busy', 'Someone else has this number on screen right now.');
  return { attempt_id: row.id, tail: tail(key) };
}

module.exports = { searchPeople, recent, callBack, encodeRef, decodeRef, describe };
