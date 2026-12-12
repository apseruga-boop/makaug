'use strict';

/**
 * Weekly agent check-in (Arthur, 12 Dec 2026).
 *
 * Active agents (approved, not removed; fee-exempt included and tagged) who
 * have not added a property in the last 7 days go on a daily list, built the
 * first time anyone opens the task on a Kampala day and split between the
 * callers (Ronald and Zamu). Each call ends with one of six outcomes and a
 * note; the call stays in call_attempts as proof (who, when, which agent) and
 * retention_call_details keeps the extras: the agent's live listings at the
 * time of the call, the listings they asked to remove, and what they said
 * about leads.
 *
 * Phone calls only: nothing here sends a WhatsApp or an SMS. Nothing here
 * hides, removes or edits a listing: a removal request waits for King, and
 * once King approves it staff do it with the normal moderation tool.
 * Fortune and the in-person-consent users are left alone.
 * Phones leave this module masked to the last 3 digits.
 */
const db = require('../config/database');
const logger = require('../config/logger');
const { isFortune } = require('../utils/leaveFortuneAlone');
const { phoneKey9 } = require('../utils/ugPhone');

const TASK_KEY = 'agent_checkin';
const QUEUE_KIND = 'retention_weekly';
const TZ = 'Africa/Kampala';
const IN_PERSON_VERSION = 'in_person_pre_2026_10_26';
const FOLLOWUP_HOURS = 48;
const DEFAULTS = Object.freeze({ quiet_days: 7, skip_if_called_days: 3, leave_park_days: 30, callers: ['ronald', 'zamu'] });
// What Finance reads: no_answer is "Not reachable" on this task.
const REPORT_OUTCOMES = Object.freeze(['has_new_properties', 'wants_listings_removed', 'leads_not_reaching', 'no_change', 'not_reachable', 'wants_to_leave']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Staff text for the new parts of the screen: English, Luganda, Swahili (Arthur, 12 Dec 2026).
// Luganda and Swahili: to be checked by Ronald / a speaker. English is the fallback.
const RETENTION_TEXT = Object.freeze({
  en: { ret_pick_listings: 'Which listings do they want removed?', ret_pick_hint: 'Tick each one. Nothing is removed now: King approves first.', ret_none_live: 'This agent has no live listings.', ret_leads_label: 'What did they say about leads?', ret_leads_ph: 'e.g. No calls for 2 weeks, WhatsApp number changed', ret_err_listings: 'Tick the listings they want removed.', ret_err_leads: 'Write what they said about leads (a few words).', ret_loading: 'Loading their listings…', ret_ctx: 'Last 30 days on their listings', ret_exempt: 'Fee-exempt' },
  lg: { ret_pick_listings: 'Bifo ki by’ayagala biggyibwewo?', ret_pick_hint: 'Londa buli kimu. Tewali kiggyibwawo kati: King y’asooka okukkiriza.', ret_none_live: 'Agenti ono talina bifo biri ku mukutu.', ret_leads_label: 'Bagambye ki ku bakasitoma?', ret_leads_ph: 'ng’okugeza: Tewali abakubye mu wiiki 2', ret_err_listings: 'Londa ebifo by’ayagala biggyibwewo.', ret_err_leads: 'Wandiika kye bagambye ku bakasitoma (ebigambo bitono).', ret_loading: 'Tufuna ebifo byabwe…', ret_ctx: 'Ennaku 30 ezisembyeyo ku bifo byabwe', ret_exempt: 'Tasasula' },
  sw: { ret_pick_listings: 'Wanataka matangazo gapi yaondolewe?', ret_pick_hint: 'Weka alama kwa kila moja. Hakuna kinachoondolewa sasa: King anaidhinisha kwanza.', ret_none_live: 'Wakala huyu hana matangazo hai.', ret_leads_label: 'Walisema nini kuhusu wateja?', ret_leads_ph: 'mf. Hakuna simu kwa wiki 2', ret_err_listings: 'Weka alama kwa matangazo wanayotaka yaondolewe.', ret_err_leads: 'Andika walichosema kuhusu wateja (maneno machache).', ret_loading: 'Inapakia matangazo yao…', ret_ctx: 'Siku 30 zilizopita kwenye matangazo yao', ret_exempt: 'Hailipi ada' }
});

const httpError = (status, message) => Object.assign(new Error(message), { status });
const cleanKey = (v) => String(v || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 40);
const kampalaDay = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now);
const addDays = (day, n) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const last3 = (v) => { const d = String(v || '').replace(/\D/g, ''); return d.length >= 3 ? '•••' + d.slice(-3) : ''; };
async function rows(sql, params = []) { return (await db.query(sql, params)).rows || []; }

/** The task's settings over the defaults. */
function settings(task = {}) {
  const c = { ...DEFAULTS, ...((task && task.config) || {}) };
  c.callers = (Array.isArray(c.callers) ? c.callers : DEFAULTS.callers).map(cleanKey).filter(Boolean);
  return c;
}

/** Coach strings for the screen with the retention text laid over them. */
function withCoachText(coach = {}) {
  const out = { ...coach };
  for (const lang of Object.keys(RETENTION_TEXT)) out[lang] = { ...(out[lang] || {}), ...RETENTION_TEXT[lang] };
  return out;
}

// ------------------------------------------------------------------ pure --

/** 0 = paid with live listings, 1 = live listings, 2 = no live listings. */
function priorityOf(a = {}) {
  if (a.live > 0 && a.paid) return 0;
  if (a.live > 0) return 1;
  return 2;
}

/** Plain words for the card: why they are on today's list. */
function reasonFor(a = {}) {
  const bits = [a.days_quiet == null ? 'Never listed' : `Quiet ${a.days_quiet} days`, `${a.live || 0} live`];
  if (a.paid) bits.push('paid');
  if (a.fee_exempt) bits.push('fee-exempt');
  return 'Check-in: ' + bits.join(' · ');
}

/**
 * Split today's agents between the callers. Pure.
 * agents: already in calling order. callers: active person keys.
 * previous: Map agent_id -> person_key from earlier days; kept while that caller
 * is active and has not taken more than an even share.
 */
function assignAgents(agents = [], callers = [], previous = new Map()) {
  const keys = [...new Set(callers.map(cleanKey).filter(Boolean))].sort();
  const out = new Map();
  if (!keys.length) return out;
  const cap = Math.ceil(agents.length / keys.length);
  const count = Object.fromEntries(keys.map((k) => [k, 0]));
  const rest = [];
  for (const a of agents) {
    const prev = cleanKey(previous.get(a.id));
    if (prev && count[prev] != null && count[prev] < cap) { out.set(a.id, prev); count[prev] += 1; } else rest.push(a);
  }
  for (const a of rest) {
    const k = keys.reduce((best, x) => (count[x] < count[best] ? x : best), keys[0]);
    out.set(a.id, k); count[k] += 1;
  }
  return out;
}

/** Pure: Monday (Kampala) of the week a day falls in. */
function mondayOf(day) {
  const d = new Date(`${day}T00:00:00Z`);
  const dow = d.getUTCDay();
  return addDays(day, dow === 0 ? -6 : 1 - dow);
}

/** Pure: weekly counts per caller and outcome from done check-in attempts. */
function weeklyFrom(attempts = [], names = {}) {
  const blank = () => ({ attempts: 0, calls_connected: 0, not_reachable: 0, outcomes: Object.fromEntries(REPORT_OUTCOMES.concat('other').map((k) => [k, 0])), removal_listings: 0 });
  const by = {}; const totals = blank();
  for (const a of attempts) {
    const p = by[a.person_key] || (by[a.person_key] = blank());
    const key = a.outcome === 'no_answer' ? 'not_reachable' : (REPORT_OUTCOMES.includes(a.outcome) ? a.outcome : 'other');
    for (const t of [p, totals]) {
      t.attempts += 1;
      if (key === 'not_reachable') t.not_reachable += 1; else t.calls_connected += 1;
      t.outcomes[key] += 1;
      t.removal_listings += Number(a.removal_count || 0);
    }
  }
  const callers = Object.keys(by).sort().map((k) => ({ person_key: k, name: names[k] || k, ...by[k] }));
  return { callers, totals };
}

// -------------------------------------------------------------- database --

/** Configured callers who can call now: an active, non-practice login; prefer those calling lately. */
async function activeCallers(task) {
  const cfg = settings(task);
  if (!cfg.callers.length) return [];
  const logins = (await rows(
    `SELECT profile_data->>'person_key' AS k FROM users WHERE role = 'moderator' AND status = 'active' AND COALESCE(profile_data->>'sandbox', 'false') <> 'true' AND profile_data->>'person_key' = ANY($1::text[])`,
    [cfg.callers])).map((r) => cleanKey(r.k));
  const recent = new Set((await rows(
    `SELECT DISTINCT person_key FROM call_sessions WHERE started_at > NOW() - INTERVAL '14 days' AND person_key = ANY($1::text[])`, [logins])).map((r) => cleanKey(r.person_key)));
  const calling = logins.filter((k) => recent.has(k));
  return calling.length ? calling : logins;
}

/** Quiet active agents, in calling order, with the people we must leave alone taken out. */
async function quietAgents(task, { now = new Date() } = {}) {
  const cfg = settings(task);
  const list = await rows(
    `WITH links AS (
       SELECT p.agent_id AS agent_id, p.created_at, p.status FROM properties p WHERE p.agent_id IS NOT NULL
       UNION ALL
       SELECT (p.extra_fields->>'broker_agent_id')::uuid, p.created_at, p.status FROM properties p
        WHERE COALESCE(p.extra_fields->>'broker_agent_id', '') ~* '^[0-9a-f-]{36}$'
          AND (p.agent_id IS NULL OR p.agent_id::text <> p.extra_fields->>'broker_agent_id')
     ), per AS (
       SELECT agent_id, MAX(created_at) AS last_added_at, COUNT(*) FILTER (WHERE status = 'approved')::int AS live FROM links GROUP BY agent_id
     )
     SELECT a.id, a.full_name, COALESCE(NULLIF(a.phone, ''), a.whatsapp) AS phone, COALESCE(a.fee_exempt, false) AS fee_exempt,
            (a.paid_until IS NOT NULL AND a.paid_until >= ($2::timestamptz AT TIME ZONE 'Africa/Kampala')::date) AS paid,
            per.last_added_at, COALESCE(per.live, 0) AS live,
            CASE WHEN per.last_added_at IS NULL THEN NULL ELSE FLOOR(EXTRACT(EPOCH FROM ($2::timestamptz - per.last_added_at)) / 86400)::int END AS days_quiet
       FROM agents a LEFT JOIN per ON per.agent_id = a.id
      WHERE a.status = 'approved' AND a.removed_at IS NULL AND COALESCE(NULLIF(a.phone, ''), NULLIF(a.whatsapp, '')) IS NOT NULL
        AND (per.last_added_at IS NULL OR per.last_added_at < $2::timestamptz - make_interval(days => $1::int))
      ORDER BY a.created_at ASC LIMIT 300`, [Number(cfg.quiet_days), now]);
  const withKeys = list.filter((a) => !isFortune(a)).map((a) => ({ ...a, phone_key: phoneKey9(a.phone) })).filter((a) => a.phone_key && a.phone_key.length === 9);
  if (!withKeys.length) return [];
  const keys = withKeys.map((a) => a.phone_key);
  const ids = withKeys.map((a) => a.id);
  const [inPerson, called, blocked, leaving] = await Promise.all([
    rows(`SELECT DISTINCT RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g'), 9) AS k FROM users WHERE marketing_consent_wording_version = $1 AND RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g'), 9) = ANY($2::text[])`, [IN_PERSON_VERSION, keys]),
    rows(`SELECT DISTINCT phone_key AS k FROM call_attempts WHERE phone_key = ANY($1::text[]) AND status = 'done' AND outcome IS DISTINCT FROM 'no_answer' AND COALESCE(wrapped_at, shown_at) > $2::timestamptz - make_interval(days => $3::int)`, [keys, now, Number(cfg.skip_if_called_days)]),
    rows(`SELECT phone_key AS k FROM call_blocks WHERE removed_at IS NULL AND phone_key = ANY($1::text[])`, [keys]),
    rows(`SELECT DISTINCT ON (agent_id) agent_id, outcome FROM retention_call_details WHERE agent_id = ANY($1::uuid[]) AND called_at > $2::timestamptz - make_interval(days => $3::int) ORDER BY agent_id, called_at DESC`, [ids, now, Number(cfg.leave_park_days)])
  ]);
  const skip = new Set([...inPerson, ...called, ...blocked].map((r) => r.k));
  const parked = new Set(leaving.filter((r) => r.outcome === 'wants_to_leave').map((r) => String(r.agent_id)));
  return withKeys.filter((a) => !skip.has(a.phone_key) && !parked.has(String(a.id)))
    .map((a, i) => ({ ...a, i }))
    .sort((x, y) => priorityOf(x) - priorityOf(y) || x.i - y.i);
}

const built = new Map(); // day -> time we last built (one web instance; the insert is idempotent anyway)
/** Today's list, built once per Kampala day (rebuilt at most every 10 minutes while it is empty). */
async function ensureDailyList(task, { now = new Date() } = {}) {
  const day = kampalaDay(now);
  const have = (await rows('SELECT COUNT(*)::int AS n FROM retention_daily_list WHERE list_day = $1', [day]))[0];
  if (have && have.n > 0) return { day, built: false, count: have.n };
  const last = built.get(day);
  if (last && now.getTime() - last < 10 * 60000) return { day, built: false, count: 0 };
  built.set(day, now.getTime());
  const [agents, callers] = await Promise.all([quietAgents(task, { now }), activeCallers(task)]);
  if (!agents.length || !callers.length) return { day, built: true, count: 0, callers };
  const prev = new Map((await rows(
    'SELECT DISTINCT ON (agent_id) agent_id, assigned_person_key FROM retention_daily_list WHERE list_day >= $1::date AND list_day < $2::date ORDER BY agent_id, list_day DESC',
    [addDays(day, -14), day])).map((r) => [String(r.agent_id), r.assigned_person_key]));
  const split = assignAgents(agents.map((a) => ({ id: String(a.id) })), callers, prev);
  const go = agents.filter((a) => split.has(String(a.id)));
  await db.query(
    `INSERT INTO retention_daily_list (list_day, agent_id, assigned_person_key, days_quiet, last_added_at, live_count, paid, fee_exempt)
     SELECT $1::date, x.agent_id, x.person_key, x.days_quiet, x.last_added_at, x.live, x.paid, x.fee_exempt
       FROM UNNEST($2::uuid[], $3::text[], $4::int[], $5::timestamptz[], $6::int[], $7::boolean[], $8::boolean[])
         AS x(agent_id, person_key, days_quiet, last_added_at, live, paid, fee_exempt)
     ON CONFLICT (list_day, agent_id) DO NOTHING`,
    [day, go.map((a) => a.id), go.map((a) => split.get(String(a.id))), go.map((a) => a.days_quiet), go.map((a) => a.last_added_at), go.map((a) => Number(a.live || 0)), go.map((a) => Boolean(a.paid)), go.map((a) => Boolean(a.fee_exempt))]
  );
  logger.info('agent check-in list built', { day, agents: go.length, callers: callers.length });
  return { day, built: true, count: go.length, callers };
}

/** Queue candidates for one caller: only the agents assigned to them today. */
async function candidatesFor(task, personKey, { now = new Date() } = {}) {
  const { day } = await ensureDailyList(task, { now });
  const list = await rows(
    `SELECT r.agent_id, r.days_quiet, r.live_count AS live, r.paid, r.fee_exempt, a.full_name, COALESCE(NULLIF(a.phone, ''), a.whatsapp) AS phone
       FROM retention_daily_list r JOIN agents a ON a.id = r.agent_id
      WHERE r.list_day = $1 AND r.assigned_person_key = $2 AND a.status = 'approved' AND a.removed_at IS NULL
      ORDER BY (CASE WHEN r.live_count > 0 AND r.paid THEN 0 WHEN r.live_count > 0 THEN 1 ELSE 2 END), r.created_at`,
    [day, cleanKey(personKey)]);
  return list.filter((a) => !isFortune(a)).map((a) => {
    const reason = reasonFor(a);
    return { phone: a.phone, phone_key: phoneKey9(a.phone), full_name: a.full_name, source_kind: 'agent', source_label: 'Agent · ' + reason, reason, agent_id: a.agent_id };
  });
}

/** Live listings of the agent on an attempt, for the "which listings" picker. No phones, no emails. */
async function listingsForAttempt(attemptId, { sessionId = '', isKing = false } = {}) {
  if (!UUID_RE.test(String(attemptId || ''))) throw httpError(400, 'Invalid call id.');
  const a = (await rows('SELECT id, session_id, agent_id, task_key FROM call_attempts WHERE id = $1', [attemptId]))[0];
  if (!a || (!isKing && String(a.session_id || '') !== String(sessionId || ''))) throw httpError(404, 'That call is not on your screen.');
  if (!a.agent_id) return { items: [] };
  const items = await rows(
    `SELECT id, title, area, district, inquiry_reference AS ref, created_at FROM properties
      WHERE status = 'approved' AND (agent_id = $1 OR extra_fields->>'broker_agent_id' = $1::text)
      ORDER BY created_at DESC LIMIT 60`, [a.agent_id]);
  return { items: items.map((p) => ({ id: p.id, title: String(p.title || '').replace(/\*+/g, '').slice(0, 90), area: p.area || p.district || '', ref: p.ref || '', created_at: p.created_at })) };
}

/** Wrap-up check for the outcomes that carry detail. Returns what to store. Throws 400 when it is missing. */
async function validateDetail(def = {}, attempt = {}, detail = null, { late = false } = {}) {
  const d = detail && typeof detail === 'object' ? detail : {};
  if (def.detail === 'listings') {
    const ids = [...new Set((Array.isArray(d.listing_ids) ? d.listing_ids : []).map(String))].filter((x) => UUID_RE.test(x)).slice(0, 60);
    if (!ids.length) {
      if (late) return { listingIds: [], leadsNote: '', missing: true };
      throw httpError(400, 'Tick the listings they want removed.');
    }
    const ok = await rows(`SELECT id FROM properties WHERE id = ANY($1::uuid[]) AND (agent_id = $2 OR extra_fields->>'broker_agent_id' = $2::text)`, [ids, attempt.agent_id]);
    if (ok.length !== ids.length) throw httpError(400, 'Some of those listings are not this agent\'s. Tick them again.');
    return { listingIds: ids, leadsNote: '' };
  }
  if (def.detail === 'leads_note') {
    const note = String(d.leads_note || '').trim().slice(0, 500);
    if (note.length < 5) {
      if (late) return { listingIds: [], leadsNote: '', missing: true };
      throw httpError(400, 'Write what they said about leads (a few words).');
    }
    return { listingIds: [], leadsNote: note };
  }
  return { listingIds: [], leadsNote: '' };
}

/**
 * Keep the retention extras of a finished check-in call. Never throws: a failed
 * write keeps the call and flags it 'detail_missing' for King.
 */
async function recordCall(attempt = {}, def = {}, { listingIds = [], leadsNote = '', missing = false } = {}) {
  if (!attempt || attempt.task_key !== TASK_KEY || !attempt.agent_id || !attempt.id || def.key === 'no_answer') return null;
  try {
    const live = (await rows(`SELECT id FROM properties WHERE status = 'approved' AND (agent_id = $1 OR extra_fields->>'broker_agent_id' = $1::text) LIMIT 500`, [attempt.agent_id])).map((r) => r.id);
    const at = attempt.wrapped_at || new Date();
    const r = (await rows(
      `INSERT INTO retention_call_details (attempt_id, agent_id, person_key, outcome, called_at, live_listing_ids, removal_listing_ids, removal_status, leads_note, followup_due_at)
       VALUES ($1, $2, $3, $4, $5, $6::uuid[], $7::uuid[], $8, NULLIF($9, ''), $5::timestamptz + make_interval(hours => $10::int))
       ON CONFLICT (attempt_id) DO NOTHING RETURNING attempt_id`,
      [attempt.id, attempt.agent_id, attempt.person_key, def.key, at, live, listingIds, listingIds.length ? 'pending' : null, leadsNote || '', FOLLOWUP_HOURS]))[0];
    if (missing) await flagMissing(attempt.id);
    return r || null;
  } catch (e) {
    logger.warn('agent check-in detail not saved', { attempt_id: attempt.id, error: e.message });
    await flagMissing(attempt.id);
    return null;
  }
}
async function flagMissing(id) {
  await db.query(`UPDATE call_attempts SET flags = array_append(array_remove(COALESCE(flags, '{}'), 'detail_missing'), 'detail_missing') WHERE id = $1`, [id]).catch(() => null);
}

/** Removal requests for King. Names are King-only (the route is King-only). */
async function removalRequests({ status = 'pending', limit = 50 } = {}) {
  const st = ['pending', 'approved', 'declined'].includes(status) ? status : 'pending';
  const list = await rows(
    `SELECT d.attempt_id, d.agent_id, d.person_key, d.called_at, d.removal_listing_ids, d.removal_status, d.removal_decided_by, d.removal_decided_at, d.removal_note,
            a.full_name AS agent_name, c.note
       FROM retention_call_details d LEFT JOIN agents a ON a.id = d.agent_id LEFT JOIN call_attempts c ON c.id = d.attempt_id
      WHERE d.removal_status = $1 ORDER BY d.called_at DESC LIMIT $2`, [st, Math.min(200, Number(limit) || 50)]);
  const ids = [...new Set(list.flatMap((r) => r.removal_listing_ids || []))];
  const props = new Map((ids.length ? await rows('SELECT id, title, area, district, status FROM properties WHERE id = ANY($1::uuid[])', [ids]) : []).map((p) => [String(p.id), p]));
  return {
    status: st,
    items: list.map((r) => ({
      attempt_id: r.attempt_id, agent_name: r.agent_name || '', caller: r.person_key, called_at: r.called_at, note: r.note || '', status: r.removal_status,
      decided_by: r.removal_decided_by || null, decided_at: r.removal_decided_at || null, decision_note: r.removal_note || '',
      listings: (r.removal_listing_ids || []).map((id) => { const p = props.get(String(id)) || {}; return { id, title: String(p.title || 'Listing').slice(0, 90), area: p.area || p.district || '', status: p.status || 'gone' }; })
    }))
  };
}

/** King approves or declines a removal request. Records the decision only: no listing is changed here. */
async function decideRemoval(attemptId, { decision = '', by = '', note = '' } = {}) {
  if (!UUID_RE.test(String(attemptId || ''))) throw httpError(400, 'Invalid call id.');
  const st = decision === 'approve' || decision === 'approved' ? 'approved' : (decision === 'decline' || decision === 'declined' ? 'declined' : '');
  if (!st) throw httpError(400, 'Approve or decline.');
  const r = (await rows(
    `UPDATE retention_call_details SET removal_status = $2, removal_decided_by = $3, removal_decided_at = NOW(), removal_note = NULLIF($4, '') WHERE attempt_id = $1 AND removal_status = 'pending' RETURNING attempt_id, removal_status`,
    [attemptId, st, String(by || 'King').slice(0, 80), String(note || '').trim().slice(0, 300)]))[0];
  if (!r) throw httpError(409, 'This request was already decided.');
  return r;
}

/** Housekeeping items: King-approved removals whose listing is still live. Staff hide it with the moderation tool, then tick done. */
async function removalHousekeepingItems({ limit = 30 } = {}) {
  const list = await rows(
    `SELECT d.attempt_id, d.removal_decided_at, a.full_name AS agent_name, a.phone, p.id AS listing_id, p.title, p.area, p.district
       FROM retention_call_details d
       JOIN LATERAL UNNEST(d.removal_listing_ids) AS x(listing_id) ON true
       JOIN properties p ON p.id = x.listing_id AND p.status = 'approved'
       LEFT JOIN agents a ON a.id = d.agent_id
      WHERE d.removal_status = 'approved'
      ORDER BY d.removal_decided_at ASC LIMIT $1`, [Math.min(60, Number(limit) || 30)]).catch(() => []);
  return list.map((r) => ({
    key: 'removal:' + r.listing_id, kind: 'removal',
    title: 'King approved removal: ' + (String(r.title || 'Listing').replace(/\*+/g, '').slice(0, 70)) + (r.area || r.district ? ' (' + (r.area || r.district) + ')' : ''),
    detail: (r.agent_name || 'The agent') + ' asked for it on a check-in call. Hide it in the listing moderation tool, then tick done.',
    phone: last3(r.phone)
  }));
}

/** Kampala Monday..Sunday bounds. */
function weekRange(weekStart) {
  const ws = /^\d{4}-\d{2}-\d{2}$/.test(String(weekStart || '')) ? mondayOf(weekStart) : mondayOf(kampalaDay());
  return { week_start: ws, week_end: addDays(ws, 6), from: ws + 'T00:00:00+03:00', to: addDays(ws, 7) + 'T00:00:00+03:00' };
}

/** Weekly counts for the sales report: per caller, per outcome. Counts only. */
async function weekly({ weekStart = '', names = {} } = {}) {
  const w = weekRange(weekStart);
  await finalizeFollowups().catch(() => null);
  const attempts = await rows(
    `SELECT c.person_key, c.outcome, COALESCE(array_length(d.removal_listing_ids, 1), 0) AS removal_count
       FROM call_attempts c LEFT JOIN retention_call_details d ON d.attempt_id = c.id
      WHERE c.task_key = $1 AND c.status = 'done' AND c.wrapped_at >= $2 AND c.wrapped_at < $3
        AND c.person_key NOT IN (SELECT person_key FROM calling_sandbox_people)`, [TASK_KEY, w.from, w.to]);
  const list = (await rows(
    `SELECT COUNT(DISTINCT agent_id)::int AS assigned FROM retention_daily_list WHERE list_day >= $1::date AND list_day <= $2::date`, [w.week_start, w.week_end]))[0] || { assigned: 0 };
  const called = (await rows(
    `SELECT COUNT(DISTINCT c.agent_id)::int AS n FROM call_attempts c WHERE c.task_key = $1 AND c.status = 'done' AND c.outcome IS DISTINCT FROM 'no_answer' AND c.wrapped_at >= $2 AND c.wrapped_at < $3`, [TASK_KEY, w.from, w.to]))[0] || { n: 0 };
  const details = await rows(
    'SELECT d.person_key, d.followup, d.followup_final_at FROM retention_call_details d WHERE d.called_at >= $1 AND d.called_at < $2', [w.from, w.to]);
  const rep = weeklyFrom(attempts, names);
  for (const c of rep.callers) c.followups = followupTotals(details.filter((d) => d.person_key === c.person_key));
  rep.totals.followups = followupTotals(details);
  return { week_start: w.week_start, week_end: w.week_end, tz: TZ, generated_at: new Date().toISOString(), list: { agents_on_list: list.assigned, agents_reached: called.n }, ...rep };
}

/** CSV of the weekly counts. */
function weeklyCsv(rep) {
  const head = ['week_start', 'caller', 'attempts', 'calls_connected', ...REPORT_OUTCOMES, 'other', 'removal_listings'];
  const line = (who, x) => [rep.week_start, who, x.attempts, x.calls_connected, ...REPORT_OUTCOMES.map((k) => x.outcomes[k]), x.outcomes.other, x.removal_listings].join(',');
  return [head.join(','), ...rep.callers.map((c) => line(c.person_key, c)), line('total', rep.totals)].join('\n') + '\n';
}

/** Today's list per caller (King card): assigned and reached. */
async function today({ now = new Date() } = {}) {
  const day = kampalaDay(now);
  const list = await rows(
    `SELECT r.assigned_person_key AS person_key, COUNT(*)::int AS assigned,
            COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM call_attempts c WHERE c.agent_id = r.agent_id AND c.task_key = $2 AND c.status = 'done' AND (c.wrapped_at AT TIME ZONE 'Africa/Kampala')::date = r.list_day))::int AS called,
            COUNT(*) FILTER (WHERE r.fee_exempt)::int AS exempt
       FROM retention_daily_list r WHERE r.list_day = $1 GROUP BY 1 ORDER BY 1`, [day, TASK_KEY]);
  return { day, callers: list };
}

/** The check-in call log for King: who called, when, which agent, outcome, note. */
async function callLog({ weekStart = '', limit = 100 } = {}) {
  const w = weekRange(weekStart);
  await finalizeFollowups().catch(() => null);
  const list = await rows(
    `SELECT c.id, c.person_key, c.wrapped_at AS at, c.outcome, c.note, c.flags, c.agent_id, a.full_name AS agent_name, c.phone_key,
            d.removal_listing_ids, d.removal_status, d.leads_note, d.followup, d.followup_due_at, d.followup_final_at
       FROM call_attempts c LEFT JOIN agents a ON a.id = c.agent_id LEFT JOIN retention_call_details d ON d.attempt_id = c.id
      WHERE c.task_key = $1 AND c.status = 'done' AND c.wrapped_at >= $2 AND c.wrapped_at < $3
        AND c.person_key NOT IN (SELECT person_key FROM calling_sandbox_people)
      ORDER BY c.wrapped_at DESC LIMIT $4`, [TASK_KEY, w.from, w.to, Math.min(300, Number(limit) || 100)]);
  return {
    week_start: w.week_start,
    items: list.map((r) => ({
      attempt_id: r.id, caller: r.person_key, at: r.at, agent_name: r.agent_name || '', phone: last3(r.phone_key), outcome: r.outcome, note: r.note || '',
      removal_count: (r.removal_listing_ids || []).length, removal_status: r.removal_status || null, leads_note: r.leads_note || '',
      detail_missing: (r.flags || []).includes('detail_missing'),
      followup: r.followup || null, followup_due_at: r.followup_due_at || null, followup_final: Boolean(r.followup_final_at)
    }))
  };
}

// ------------------------------------------------- 48-hour proof (PR 2) --

/**
 * Pure: what the agent did in the 48 hours after the call.
 * added: listings created after the call and before the window closed (not deleted).
 * removed: listings live at the call that are no longer live (or gone) now.
 */
function followupResult(row = {}, { addedIds = [], liveNow = [] } = {}) {
  const now = new Set(liveNow.map(String));
  const removedIds = (row.live_listing_ids || []).map(String).filter((id) => !now.has(id));
  return { added: addedIds.length, added_ids: addedIds.map(String), removed: removedIds.length, removed_ids: removedIds };
}

async function followupFor(row) {
  const [added, live] = await Promise.all([
    rows(`SELECT id FROM properties WHERE (agent_id = $1 OR extra_fields->>'broker_agent_id' = $1::text) AND created_at > $2 AND created_at <= $3 AND status <> 'deleted' LIMIT 200`, [row.agent_id, row.called_at, row.followup_due_at]),
    (row.live_listing_ids || []).length ? rows(`SELECT id FROM properties WHERE id = ANY($1::uuid[]) AND status = 'approved'`, [row.live_listing_ids]) : Promise.resolve([])
  ]);
  return followupResult(row, { addedIds: added.map((r) => r.id), liveNow: live.map((r) => r.id) });
}

/**
 * Close the 48-hour window on calls whose window has passed: the result is written
 * once (followup_final_at) and never recomputed. Cheap: a partial index on open rows.
 * Idempotent: a second run finds nothing to do.
 */
async function finalizeFollowups({ limit = 50, now = new Date() } = {}) {
  const due = await rows(
    'SELECT attempt_id, agent_id, called_at, followup_due_at, live_listing_ids FROM retention_call_details WHERE followup_final_at IS NULL AND followup_due_at <= $1 ORDER BY followup_due_at LIMIT $2',
    [now, Math.min(200, Number(limit) || 50)]).catch(() => []);
  let done = 0;
  for (const row of due) {
    try {
      const f = { ...(await followupFor(row)), checked_at: now.toISOString() };
      const r = await db.query('UPDATE retention_call_details SET followup = $2::jsonb, followup_final_at = $3 WHERE attempt_id = $1 AND followup_final_at IS NULL', [row.attempt_id, JSON.stringify(f), now]);
      done += r.rowCount || 0;
    } catch (e) { logger.warn('agent check-in follow-up not closed', { attempt_id: row.attempt_id, error: e.message }); }
  }
  return { closed: done };
}

/** Pure: 48-hour totals for the weekly report. */
function followupTotals(details = []) {
  const t = { added_48h: 0, removed_48h: 0, no_change_48h: 0, pending: 0 };
  for (const d of details) {
    if (!d.followup_final_at) { t.pending += 1; continue; }
    const f = d.followup || {};
    if (f.added) t.added_48h += 1;
    if (f.removed) t.removed_48h += 1;
    if (!f.added && !f.removed) t.no_change_48h += 1;
  }
  return t;
}

/**
 * The line on the call card: do clients reach this agent? Read-only, from contact_events
 * (tracking began 9 Dec 2026) and leads. Counts only.
 */
async function leadContext(attemptId, { sessionId = '', isKing = false, now = new Date() } = {}) {
  if (!UUID_RE.test(String(attemptId || ''))) throw httpError(400, 'Invalid call id.');
  const a = (await rows('SELECT id, session_id, agent_id FROM call_attempts WHERE id = $1', [attemptId]))[0];
  if (!a || (!isKing && String(a.session_id || '') !== String(sessionId || ''))) throw httpError(404, 'That call is not on your screen.');
  if (!a.agent_id) return null;
  const since = new Date(now.getTime() - 30 * 86400000);
  const [ce, ld, first] = await Promise.all([
    rows(`SELECT channel, COUNT(*)::int AS n FROM contact_events WHERE agent_id = $1 AND NOT is_internal AND created_at >= $2 GROUP BY channel`, [a.agent_id, since]).catch(() => []),
    rows(`SELECT COUNT(*) FILTER (WHERE l.lead_type IN ('viewing', 'callback') OR COALESCE(l.channel, '') <> 'whatsapp')::int AS enquiries,
                COUNT(*) FILTER (WHERE l.handoff_status IN ('sent', 'queued'))::int AS passed_on
           FROM leads l WHERE l.is_test = FALSE AND l.deleted_at IS NULL AND l.created_at >= $2 AND l.lead_type IN ('enquiry', 'viewing', 'callback')
            AND (l.agent_id = $1 OR l.listing_id IN (SELECT id FROM properties WHERE agent_id = $1))`, [a.agent_id, since]).catch(() => []),
    rows('SELECT MIN(created_at) AS at FROM contact_events').catch(() => [])
  ]);
  const by = Object.fromEntries(ce.map((r) => [r.channel, r.n]));
  const l = ld[0] || {};
  const tracked = first[0] && first[0].at && new Date(first[0].at) > since ? new Date(first[0].at).toISOString().slice(0, 10) : null;
  return { days: 30, tracked_since: tracked, whatsapp_taps: by.whatsapp || 0, call_taps: by.call || 0, enquiries: l.enquiries || 0, passed_on: l.passed_on || 0 };
}

// ------------------------------------------- "If they say…" route (PR 2) --
// Same shape as services/callingRoutes.js ROUTES (and #1024's design). Served as boot.checkin_route
// and used only while ROUTES has no 'agent_checkin' entry, so it can move into ROUTES later without a clash.
const CHECKIN_ROUTE = Object.freeze({
  start: 'open',
  nodes: {
    open: {
      say: "{greeting} {name}, it is {caller} from makaug.com. A quick weekly check-in: do you have any new properties for us to put up, or any listings that are sold or let and should come down?",
      replies: [['New properties to list', 'new_props'], ['Some listings should come down', 'remove'], ['No clients are reaching me', 'leads'], ['All fine, no change', 'fine'], ['Busy / call me later', 'later'], ['Something else…', 'other']]
    },
    other: {
      say: 'Of course. What is it?',
      replies: [['Wants to leave makaug', 'leave'], ['Do not call me again', 'dnc'], ['Wrong number', 'wrong'], ['Speak Luganda, please', 'luganda'], ['Speak Swahili, please', 'swahili']]
    },
    luganda: {
      lang: 'lg',
      say: '(Switch to Luganda.) Kale, twogere Luganda. Olina ebifo ebipya bye tuyinza okuteeka ku makaug, oba waliwo ebyatundiddwa oba ebyapangisiddwa bye tusaanye okuggyako?',
      replies: [['New properties', 'new_props'], ['Take some down', 'remove'], ['No clients', 'leads'], ['No change', 'fine']]
    },
    swahili: {
      lang: 'sw',
      say: '(Switch to Swahili.) Sawa, tuongee Kiswahili. Una nyumba mpya za kuweka kwenye makaug, au kuna zilizouzwa au kupangishwa ambazo tuziondoe?',
      replies: [['New properties', 'new_props'], ['Take some down', 'remove'], ['No clients', 'leads'], ['No change', 'fine']]
    },
    remove: {
      say: 'No problem. Which ones? I will tick them now. The team checks before anything comes down.',
      replies: [['Tick the listings in the wrap-up', 'remove_end']]
    },
    leads: {
      say: 'Sorry to hear that. Tell me what happens: do clients say they could not reach you, or is nobody calling? I will write it down for the team.',
      replies: [['Write the note in the wrap-up', 'leads_end']]
    },
    new_props: { end: { outcome: 'has_new_properties', note: 'Has new properties to list', next: 'Help them list the new places', when: '24h' } },
    remove_end: { end: { outcome: 'wants_listings_removed', note: 'Wants some listings taken down (King approves first)', next: 'King to approve the removal' } },
    leads_end: { end: { outcome: 'leads_not_reaching', note: 'Says leads are not reaching them', next: 'Check their lead hand-offs' } },
    fine: { end: { outcome: 'no_change', note: 'All fine, no change this week', next: 'Next weekly check-in' } },
    later: { end: { outcome: 'no_answer', note: 'Busy: try again later', next: 'Try again tomorrow' } },
    leave: { end: { outcome: 'wants_to_leave', note: 'Wants to leave makaug', next: 'King to decide' } },
    dnc: { end: { outcome: 'do_not_contact', note: 'Asked not to be called again', next: 'Stop calling' } },
    wrong: { end: { outcome: 'wrong_number', note: 'Wrong number', next: 'Fix the number' } }
  }
});

module.exports = {
  TASK_KEY, QUEUE_KIND, REPORT_OUTCOMES, RETENTION_TEXT, FOLLOWUP_HOURS, DEFAULTS,
  settings, withCoachText, priorityOf, reasonFor, assignAgents, mondayOf, weeklyFrom, weekRange, weeklyCsv,
  activeCallers, quietAgents, ensureDailyList, candidatesFor, listingsForAttempt, validateDetail, recordCall,
  removalRequests, decideRemoval, removalHousekeepingItems, weekly, today, callLog,
  followupResult, finalizeFollowups, followupTotals, leadContext, CHECKIN_ROUTE
};
