'use strict';

/**
 * Daily call-list top-up (Arthur, 1 Dec 2026 05:50 UK).
 *
 * Weekdays from 06:00 Kampala, every active caller's screen is topped up to
 * their own daily call target (call_targets) of uncalled
 * numbers (today's list plus anything left from earlier days), in this order:
 *   1. "today" rows from the private setting (only on the day they are for),
 *   2. their uncalled reserve (accepted rows held at list_day 2099-01-01),
 *   3. "new" numbers from the private number ledger.
 * Phone numbers never live in this public repo or in logs: they come from the
 * PRIVATE_CALL_LISTS server setting (base64 of gzipped JSON:
 * { v, person_key, today: { day, rows: [{ p, n, w }] }, ledger: [{ p, n, s }] },
 * p = the 9-digit Ugandan number). Logs show counts only.
 *
 * Never added: anyone in agents, agent_prospects (any, including do not
 * contact), call_attempts (any), call_blocks, already on any call list, Fortune
 * (by name), or the in-person-consent users. Idempotent: the count is
 * re-read each run and the accepted-phone unique index stops duplicates, so
 * running twice adds nothing. Every move or insert is logged in
 * call_list_topup_log (the backup; rollback scripts/rollback-266-...).
 * Phone calls only: nothing here sends a WhatsApp or SMS. Off with
 * CALL_LIST_TOPUP=false.
 */
const zlib = require('zlib');
const db = require('../config/database');
const logger = require('../config/logger');
const { isFortune } = require('../utils/leaveFortuneAlone');

const TARGET = 100;
const RUN_FROM_MIN = 6 * 60;
const RESERVE_DAY = '2099-01-01';
const SHARED_RESERVE_PERSON_KEY = 'shared';
const TICK_MS = 10 * 60 * 1000;
const BOOT_DELAY_MS = 90 * 1000;
const EAT_OFFSET_MS = 3 * 3600000;

function kampalaNow(now = new Date()) {
  const k = new Date(now.getTime() + EAT_OFFSET_MS);
  return { day: k.toISOString().slice(0, 10), dow: k.getUTCDay(), min: k.getUTCHours() * 60 + k.getUTCMinutes() };
}

const ugKey = (p) => { const d = String(p || '').replace(/\D/g, ''); const k = d.slice(-9); return /^7\d{8}$/.test(k) ? k : ''; };

/** Read the private setting. Bad or missing: an empty plan (logged without contents). */
function parsePrivate(raw = process.env.PRIVATE_CALL_LISTS) {
  const empty = { person_key: '', today: null, ledger: [] };
  if (!raw) return empty;
  try {
    const j = JSON.parse(zlib.gunzipSync(Buffer.from(String(raw).trim(), 'base64')).toString('utf8'));
    const clean = (rows, extra) => (Array.isArray(rows) ? rows : []).map((r) => ({ key: ugKey(r && r.p), name: String((r && r.n) || '').trim().slice(0, 80), ...extra(r || {}) })).filter((r) => r.key);
    return {
      person_key: /^[a-z0-9]{1,40}$/.test(String(j.person_key || '')) ? j.person_key : '',
      today: j.today && /^\d{4}-\d{2}-\d{2}$/.test(String(j.today.day || '')) ? { day: j.today.day, rows: clean(j.today.rows, (r) => ({ note: String(r.w || '').slice(0, 300), lead: 'found_online', source: 'today_private' })) } : null,
      ledger: clean(j.ledger, (r) => ({ note: r.s ? `Number ledger · ${String(r.s).slice(0, 60)}` : 'Number ledger', lead: 'number_ledger', source: 'ledger' }))
    };
  } catch (_) {
    logger.warn('PRIVATE_CALL_LISTS could not be read; nothing loaded from it');
    return empty;
  }
}

/** Which of these numbers must never be added (one query). */
async function blockedKeys(keys) {
  if (!keys.length) return new Set();
  const r = await db.query(
    `WITH k AS (SELECT DISTINCT unnest($1::text[]) AS k),
     ak AS MATERIALIZED (
       SELECT RIGHT(regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g'), 9) AS k FROM agents
       UNION SELECT RIGHT(regexp_replace(COALESCE(whatsapp, ''), '[^0-9]', '', 'g'), 9) FROM agents
       UNION SELECT RIGHT(regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g'), 9) FROM users WHERE marketing_consent_wording_version = 'in_person_pre_2026_10_26'
     )
     SELECT k.k FROM k
      WHERE k.k IN (SELECT phone_key FROM agent_prospects WHERE phone_key IS NOT NULL)
         OR k.k IN (SELECT phone_key FROM call_attempts WHERE phone_key IS NOT NULL)
         OR k.k IN (SELECT phone_key FROM call_blocks WHERE phone_key IS NOT NULL)
         OR k.k IN (SELECT phone_key FROM outreach_list_numbers)
         OR k.k IN (SELECT ak.k FROM ak)`,
    [keys]
  );
  return new Set((r.rows || []).map((x) => x.k));
}

/** Uncalled numbers on the caller's screen for the day (today's and earlier list days), and the last list_order used today. */
async function dayCount(pk, day) {
  const r = await db.query(
    `SELECT COUNT(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM call_attempts a WHERE a.phone_key = o.phone_key AND a.status IN ('done', 'skipped')))::int AS n,
            COALESCE(MAX(o.list_order) FILTER (WHERE o.list_day = $2::date), 0)::int AS last
       FROM outreach_list_numbers o
      WHERE o.person_key = $1 AND o.accepted IS TRUE AND o.list_day <= $2::date`,
    [pk, day]
  );
  return { n: Number(r.rows[0].n || 0), last: Number(r.rows[0].last || 0) };
}

/** Insert new rows for the day, skipping blocked and Fortune. Returns how many went in. */
async function insertRows(pk, day, rows, limit, startOrder) {
  if (!rows.length || limit <= 0) return 0;
  const blocked = await blockedKeys(rows.map((r) => r.key));
  const pick = [];
  const seen = new Set();
  for (const r of rows) {
    if (pick.length >= limit) break;
    if (blocked.has(r.key) || seen.has(r.key) || isFortune({ full_name: r.name })) continue;
    seen.add(r.key); pick.push(r);
  }
  let added = 0;
  for (const [i, r] of pick.entries()) {
    const ins = await db.query(
      `WITH ins AS (
         INSERT INTO outreach_list_numbers (campaign_key, person_key, list_day, full_name, phone, phone_key, accepted, lead_source, added_by, added_by_person, list_source, list_order, what_they_posted)
         VALUES ('road_to_1000', $1, $2::date, NULLIF($3, ''), $4, $5, TRUE, $6, 'daily_topup', 'daily top-up', $7, $8, NULLIF($9, ''))
         ON CONFLICT (phone_key) WHERE accepted IS TRUE DO NOTHING
         RETURNING id
       )
       INSERT INTO call_list_topup_log (day, person_key, outreach_id, source, inserted)
       SELECT $2::date, $1, id, $7, TRUE FROM ins
       ON CONFLICT (outreach_id, day) DO NOTHING
       RETURNING id`,
      [pk, day, r.name, `+256${r.key}`, r.key, r.lead, r.source, startOrder + i + 1, r.note]
    );
    added += ins.rowCount || 0;
  }
  return added;
}

/** Move uncalled rows from the shared unassigned reserve (person_key = 'shared') onto this caller's day. Atomic FOR UPDATE SKIP LOCKED ensures zero duplicate assignment across concurrent callers. */
async function pullSharedReserve(pk, day, limit, startOrder = 0) {
  if (limit <= 0 || !pk || pk === SHARED_RESERVE_PERSON_KEY) return 0;
  const r = await db.query(
    `WITH pick AS (
       SELECT o.id, o.list_day,
              ROW_NUMBER() OVER (ORDER BY o.added_at DESC, o.list_order ASC NULLS LAST, o.id) AS rn
         FROM outreach_list_numbers o
        WHERE o.person_key = $5 AND o.accepted IS TRUE AND o.list_day = $3::date
          AND lower(trim(COALESCE(o.full_name, ''))) <> 'fortune'
          AND NOT EXISTS (SELECT 1 FROM call_attempts a WHERE a.phone_key = o.phone_key)
          AND NOT EXISTS (SELECT 1 FROM call_blocks b WHERE b.phone_key = o.phone_key)
          AND NOT EXISTS (SELECT 1 FROM agent_prospects p WHERE p.phone_key = o.phone_key)
          AND NOT EXISTS (SELECT 1 FROM agents a
                           WHERE RIGHT(regexp_replace(COALESCE(a.phone, ''), '[^0-9]', '', 'g'), 9) = o.phone_key
                              OR RIGHT(regexp_replace(COALESCE(a.whatsapp, ''), '[^0-9]', '', 'g'), 9) = o.phone_key)
          AND NOT EXISTS (SELECT 1 FROM users u WHERE u.marketing_consent_wording_version = 'in_person_pre_2026_10_26'
                           AND RIGHT(regexp_replace(COALESCE(u.phone, ''), '[^0-9]', '', 'g'), 9) = o.phone_key)
        ORDER BY o.added_at DESC, o.list_order ASC NULLS LAST, o.id
        LIMIT $4
        FOR UPDATE SKIP LOCKED
     ), logged AS (
       INSERT INTO call_list_topup_log (day, person_key, outreach_id, source, old_list_day)
       SELECT $2::date, $1, id, 'shared_reserve', list_day FROM pick
       ON CONFLICT (outreach_id, day) DO NOTHING
       RETURNING outreach_id
     )
     UPDATE outreach_list_numbers o
        SET person_key = $1,
            list_day = $2::date,
            list_order = $6 + pick.rn
       FROM pick
       JOIN logged ON logged.outreach_id = pick.id
      WHERE o.id = pick.id
     RETURNING o.id`,
    [pk, day, RESERVE_DAY, limit, SHARED_RESERVE_PERSON_KEY, Number(startOrder) || 0]
  );
  return r.rowCount || 0;
}

/** Move uncalled reserve rows onto the day. */
async function pullReserve(pk, day, limit) {
  if (limit <= 0) return 0;
  const r = await db.query(
    `WITH pick AS (
       SELECT o.id, o.list_day FROM outreach_list_numbers o
        WHERE o.person_key = $1 AND o.accepted IS TRUE AND o.list_day = $3::date
          AND lower(trim(COALESCE(o.full_name, ''))) <> 'fortune'
          AND NOT EXISTS (SELECT 1 FROM call_attempts a WHERE a.phone_key = o.phone_key)
          AND NOT EXISTS (SELECT 1 FROM call_blocks b WHERE b.phone_key = o.phone_key)
          AND NOT EXISTS (SELECT 1 FROM agent_prospects p WHERE p.phone_key = o.phone_key)
          AND NOT EXISTS (SELECT 1 FROM agents a
                           WHERE RIGHT(regexp_replace(COALESCE(a.phone, ''), '[^0-9]', '', 'g'), 9) = o.phone_key
                              OR RIGHT(regexp_replace(COALESCE(a.whatsapp, ''), '[^0-9]', '', 'g'), 9) = o.phone_key)
          AND NOT EXISTS (SELECT 1 FROM users u WHERE u.marketing_consent_wording_version = 'in_person_pre_2026_10_26'
                           AND RIGHT(regexp_replace(COALESCE(u.phone, ''), '[^0-9]', '', 'g'), 9) = o.phone_key)
        ORDER BY o.added_at DESC, o.list_order ASC NULLS LAST
        LIMIT $4
        FOR UPDATE SKIP LOCKED
     ), logged AS (
       INSERT INTO call_list_topup_log (day, person_key, outreach_id, source, old_list_day)
       SELECT $2::date, $1, id, 'reserve', list_day FROM pick
       ON CONFLICT (outreach_id, day) DO NOTHING
       RETURNING outreach_id
     )
     UPDATE outreach_list_numbers o SET list_day = $2::date FROM logged WHERE o.id = logged.outreach_id
     RETURNING o.id`,
    [pk, day, RESERVE_DAY, limit]
  );
  return r.rowCount || 0;
}

let running = false;
const doneToday = new Set();

/** Every active caller with a daily call target: [{ pk, target }]. Practice logins are left out. */
async function activeCallers() {
  const r = await db.query(
    `SELECT cs.person_key AS pk, t.calls_per_day AS target
       FROM commission_staff cs
       -- commission_staff.user_id is TEXT and users.id a UUID: compared as text,
       -- or Postgres stops the whole top-up ("operator does not exist: uuid = text",
       -- every 10 minutes since 7 Dec 2026, so no caller's list was topped up).
       JOIN users u ON u.id::text = cs.user_id
       JOIN LATERAL (SELECT calls_per_day FROM call_targets ct WHERE ct.person_key = cs.person_key
                      AND ct.effective_from <= (NOW() AT TIME ZONE 'Africa/Kampala')::date
                      ORDER BY ct.effective_from DESC LIMIT 1) t ON TRUE
      WHERE cs.active IS TRUE AND u.status = 'active'
        AND u.profile_data->>'staff_scope' = 'caller'
        AND COALESCE(u.profile_data->>'sandbox', 'false') <> 'true'
        AND t.calls_per_day > 0
      ORDER BY cs.person_key`
  );
  return (r.rows || []).map((x) => ({ pk: String(x.pk), target: Math.min(500, Number(x.target) || 0) })).filter((x) => x.pk && x.target > 0);
}

/** One caller's top-up to their own daily target. Private rows (today / ledger) only go to the private list's own person_key. */
async function topUpOne(pk, target, day, plan) {
  const out = { day, person_key: pk, target, today_private: 0, reserve: 0, shared_reserve: 0, ledger: 0 };
  const own = plan && plan.person_key === pk;
  let c = await dayCount(pk, day);
  if (own && plan.today && plan.today.day === day) {
    out.today_private = await insertRows(pk, day, plan.today.rows, plan.today.rows.length, c.last);
    c = await dayCount(pk, day);
  }
  if (c.n < target) {
    out.reserve = await pullReserve(pk, day, target - c.n);
    c = await dayCount(pk, day);
  }
  if (c.n < target) {
    out.shared_reserve = await pullSharedReserve(pk, day, target - c.n, c.last);
    c = await dayCount(pk, day);
  }
  if (own && c.n < target) {
    out.ledger = await insertRows(pk, day, plan.ledger, target - c.n, c.last);
    c = await dayCount(pk, day);
  }
  out.count = c.n;
  return out;
}

/** One run for every active caller. Safe to call any time; only acts on weekdays from 06:00 Kampala. */
async function topUp({ now = new Date(), plan = parsePrivate(), callers = null } = {}) {
  const k = kampalaNow(now);
  if (k.dow === 0 || k.dow === 6 || k.min < RUN_FROM_MIN) return { skipped: 'not_time', day: k.day };
  if (running) return { skipped: 'running', day: k.day };
  running = true;
  try {
    const list = (callers || await activeCallers()).filter((x) => !doneToday.has(`${x.pk}:${k.day}`));
    if (!list.length) return { skipped: 'done_today', day: k.day, runs: [] };
    const runs = [];
    for (const x of list) {
      try {
        const out = await topUpOne(x.pk, x.target, k.day, plan);
        doneToday.add(`${x.pk}:${k.day}`);
        runs.push(out);
        if (out.today_private || out.reserve || out.shared_reserve || out.ledger) logger.info('Call list topped up', out);
      } catch (e) {
        logger.warn('Call list top-up failed for one caller', { person_key: x.pk, message: e.message });
      }
    }
    return { day: k.day, runs };
  } finally {
    running = false;
  }
}

let timer = null;
function startCallListTopUp() {
  if (String(process.env.CALL_LIST_TOPUP || '').toLowerCase() === 'false' || timer) return;
  const run = () => topUp().catch((e) => logger.warn('Call list top-up failed', { message: e.message }));
  setTimeout(run, BOOT_DELAY_MS).unref?.();
  timer = setInterval(run, TICK_MS);
  timer.unref?.();
}

function _resetForTests() { doneToday.clear(); running = false; }

module.exports = { _resetForTests, activeCallers, topUpOne, pullReserve, pullSharedReserve, TARGET, RESERVE_DAY, SHARED_RESERVE_PERSON_KEY, parsePrivate, ugKey, kampalaNow, topUp, startCallListTopUp, _blockedKeys: blockedKeys };
