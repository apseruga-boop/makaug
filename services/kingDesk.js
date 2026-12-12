'use strict';

/**
 * King desk (Arthur, 21 Nov 2026): the numbers behind King's sidebar pages.
 * Overview: money and paid agents this month, team calls this week vs last
 * week, live-notes coverage, the pipeline, what needs King, and staff today.
 * Payments & MoMo: money in (recorded payments and forwarded MoMo SMS).
 * Read-only. Phone numbers leave here masked to the last 3 digits.
 */
const db = require('../config/database');
const calling = require('./callingScreen');
const rules = require('./callingRules');
const removals = require('./agentRemovalRequestService');
const planner = require('./callingPlanner');
const kingReview = require('./kingReview');
const logger = require('../config/logger');

const TZ_OFFSET_H = 3; // Kampala, no DST
// A read that fails still returns no rows so the page draws, but it is counted (12 Dec 2026):
// the Overview then says its numbers may be incomplete instead of showing a fake 0.
async function rows(sql, params = [], failed = null) {
  try { return (await db.query(sql, params)).rows || []; } catch (error) {
    if (failed) { failed.n += 1; if (!failed.first) failed.first = String(error && error.message || '').slice(0, 120); }
    return [];
  }
}
const num = (v) => Number(v || 0);
const mask = (v) => { const d = String(v || '').replace(/\D/g, ''); return d.length >= 3 ? `•••${d.slice(-3)}` : ''; };
// Names from MoMo SMS can carry a number: keep the words, mask the digits.
const maskText = (v) => String(v || '').replace(/\+?\d[\d\s-]{5,}\d/g, (m) => mask(m)).slice(0, 80);

/** Kampala calendar helpers (pure, tested). */
function kampalaParts(now = new Date()) {
  const k = new Date(now.getTime() + TZ_OFFSET_H * 3600000);
  return { y: k.getUTCFullYear(), m: k.getUTCMonth(), d: k.getUTCDate(), dow: k.getUTCDay() };
}
const isoDay = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
/** Midnight Kampala of a YYYY-MM-DD, as an instant. */
const startOf = (day) => new Date(`${day}T00:00:00+03:00`);
function ranges(now = new Date()) {
  const p = kampalaParts(now);
  const today = isoDay(p.y, p.m, p.d);
  const mondayOffset = (p.dow + 6) % 7;
  const weekStart = isoDay(p.y, p.m, p.d - mondayOffset);
  const lastWeekStart = isoDay(p.y, p.m, p.d - mondayOffset - 7);
  const monthStart = isoDay(p.y, p.m, 1);
  const lastMonthStart = isoDay(p.y, p.m - 1, 1);
  const sameDayLastMonth = isoDay(p.y, p.m - 1, p.d + 1); // exclusive end: month-to-date vs the same days last month
  return { today, weekStart, lastWeekStart, monthStart, lastMonthStart, sameDayLastMonth, tomorrow: isoDay(p.y, p.m, p.d + 1), yesterday: isoDay(p.y, p.m, p.d - 1), elapsedWeekDays: mondayOffset + 1 };
}
const pctChange = (cur, prev) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null);

/** Calls per weekday (Mon..Sun) for a week starting at `from`. A call = tapped, saved, not "no answer". */
function weekSeries(list = [], from) {
  const out = [0, 0, 0, 0, 0, 0, 0];
  const t0 = startOf(from).getTime();
  for (const r of list) {
    const i = Math.floor((new Date(r.at).getTime() - t0) / 86400000);
    if (i >= 0 && i < 7) out[i] += 1;
  }
  return out;
}

/** Active staff logins with no targets set for today yet (King sets them each morning). */
async function targetsUnset(day) {
  const r = await db.query(`SELECT COUNT(*)::int AS n FROM users u
      WHERE u.role = 'moderator' AND u.status = 'active' AND u.profile_data ? 'person_key' AND u.profile_data ? 'staff_scope'
        AND COALESCE(u.profile_data->>'sandbox', 'false') <> 'true'
        AND NOT EXISTS (SELECT 1 FROM call_targets t WHERE t.person_key = u.profile_data->>'person_key' AND t.effective_from = $1::date)`, [day]).catch(() => ({ rows: [{ n: 0 }] }));
  return Number((r.rows[0] || {}).n || 0);
}

async function buildOverview({ now = new Date() } = {}) {
  const failed = { n: 0, first: '' };
  const rowsT = (sql, params) => rows(sql, params, failed);
  const r = ranges(now);
  const [moneyNow, moneyPrev, paidNow, paidPrev, callRows, notesRow, pipe, unmatched, noTx, perf, openReq, reqCount, callerToday] = await Promise.all([
    rowsT(`SELECT COALESCE(SUM(amount_ugx),0)::bigint AS v FROM revenue_entries WHERE direction='in' AND voided_at IS NULL AND paid_at >= $1 AND paid_at < $2`, [startOf(r.monthStart), startOf(r.tomorrow)]),
    rowsT(`SELECT COALESCE(SUM(amount_ugx),0)::bigint AS v FROM revenue_entries WHERE direction='in' AND voided_at IS NULL AND paid_at >= $1 AND paid_at < $2`, [startOf(r.lastMonthStart), startOf(r.sameDayLastMonth)]),
    rowsT(`SELECT COUNT(DISTINCT COALESCE(agent_id::text, payer_phone, id::text))::int AS v FROM revenue_entries WHERE direction='in' AND kind='agent_subscription' AND voided_at IS NULL AND paid_at >= $1`, [startOf(r.monthStart)]),
    rowsT(`SELECT COUNT(DISTINCT COALESCE(agent_id::text, payer_phone, id::text))::int AS v FROM revenue_entries WHERE direction='in' AND kind='agent_subscription' AND voided_at IS NULL AND paid_at >= $1 AND paid_at < $2`, [startOf(r.lastMonthStart), startOf(r.sameDayLastMonth)]),
    rowsT(`SELECT tapped_at AS at FROM call_attempts WHERE tapped_at >= $1 AND tapped_at < $2 AND status='done' AND COALESCE(outcome,'') <> 'no_answer'`, [startOf(r.lastWeekStart), startOf(r.tomorrow)]),
    rowsT(`SELECT COUNT(*) FILTER (WHERE spoke)::int AS spoke,
                 COUNT(*) FILTER (WHERE spoke AND LENGTH(TRIM(COALESCE(transcript->>'text',''))) >= 3)::int AS with_notes,
                 COUNT(*) FILTER (WHERE 'no_transcript' = ANY(flags))::int AS flagged
            FROM call_attempts WHERE tapped_at >= $1 AND status='done'`, [startOf(r.weekStart)]),
    // A true funnel (Arthur, 21 Nov 2026): every step counts only the people who passed the step before it,
    // so no step can be bigger than the one above. Sign-ups that did not come from a call are counted apart.
    // "Said Hi" is an actual inbound WhatsApp from the number after the call (week review 7-11 Dec:
    // 124 were asked, about 9 sent one). "Asked for a Hi" (checklist.asked_hello) is its own count.
    rowsT(`WITH called AS (
            SELECT call_attempts.phone_key,
                   BOOL_OR(call_attempts.outcome IN ('signed_up','hi_arrived') OR (call_attempts.outcome = 'promised' AND call_attempts.task_key = 'payments') OR (call_attempts.outcome IN ('interested','will_list','will_say_hi') AND ${rules.textSentSql('call_attempts')})) AS interested,
                   BOOL_OR((call_attempts.checklist->>'asked_hello') IN ('true','auto','manual')) AS asked_hi,
                   BOOL_OR(h.last_in >= call_attempts.tapped_at OR (call_attempts.checklist->>'hi_arrived') = 'true') AS said_hi
              FROM call_attempts
              LEFT JOIN (SELECT RIGHT(regexp_replace(user_phone, '\\D', '', 'g'), 9) AS k, MAX(created_at) AS last_in
                           FROM whatsapp_messages WHERE direction = 'inbound' AND created_at >= $1 GROUP BY 1) h ON h.k = call_attempts.phone_key
             WHERE call_attempts.tapped_at >= $1 AND call_attempts.status='done' AND call_attempts.phone_key IS NOT NULL GROUP BY call_attempts.phone_key),
          ag AS (
            SELECT a.id, right(regexp_replace(COALESCE(a.phone,''), '\\D', '', 'g'), 9) AS k, a.approved_at,
                   EXISTS (SELECT 1 FROM revenue_entries e WHERE e.agent_id = a.id AND e.direction='in' AND e.kind='agent_subscription' AND e.voided_at IS NULL AND e.paid_at >= $1) AS paid
              FROM agents a WHERE a.created_at >= $1 AND NOT (a.status = 'pending' AND COALESCE(a.agent_application_channel, '') = 'calling_interested')),
          j AS (SELECT ag.*, c.phone_key IS NOT NULL AND c.interested AND c.said_hi AS from_call FROM ag LEFT JOIN called c ON c.phone_key = ag.k AND length(ag.k) = 9)
          SELECT (SELECT COUNT(*) FROM called)::int AS contacted,
                 (SELECT COUNT(*) FROM called WHERE interested)::int AS interested,
                 (SELECT COUNT(*) FROM called WHERE interested AND said_hi)::int AS said_hi,
                 (SELECT COUNT(*) FROM j WHERE from_call)::int AS submitted,
                 (SELECT COUNT(*) FROM j WHERE from_call AND approved_at IS NOT NULL)::int AS approved,
                 (SELECT COUNT(*) FROM j WHERE from_call AND approved_at IS NOT NULL AND paid)::int AS paid_funnel,
                 (SELECT COUNT(*) FROM j WHERE NOT from_call)::int AS other_submitted,
                 (SELECT COUNT(*) FROM j WHERE NOT from_call AND approved_at IS NOT NULL)::int AS other_approved,
                 (SELECT COUNT(*) FROM called WHERE said_hi AND NOT interested)::int AS said_hi_not_interested,
                 (SELECT COUNT(*) FROM called WHERE interested AND asked_hi)::int AS asked_hi`, [startOf(r.monthStart)]),
    rowsT(`SELECT id, received_at, amount_ugx, counterparty FROM money_sms_inbox WHERE direction='in' AND matched_entry_id IS NULL AND received_at > NOW() - INTERVAL '14 days' ORDER BY received_at DESC LIMIT 5`),
    rowsT(`SELECT COUNT(*)::int AS v FROM call_attempts WHERE 'no_transcript' = ANY(flags) AND tapped_at >= $1 AND tapped_at < $2`, [startOf(r.yesterday), startOf(r.today)]),
    calling.performance({ now }).catch(() => ({ people: [] })),
    removals.listRequests({ status: 'open', limit: 5 }).catch(() => []),
    removals.countOpen().catch(() => 0),
    // Per caller today: dials vs conversations, results, call backs, released numbers, texts, pay links, notice acks.
    rowsT(`WITH b AS (SELECT ($1::timestamptz) AS t0, ($2::timestamptz) AS t1),
  att AS (SELECT a.person_key, a.outcome, a.task_key, a.status, a.spoke, a.tapped_at, a.release_reason FROM call_attempts a, b WHERE a.shown_at >= b.t0 AND a.shown_at < b.t1),
  done AS (SELECT person_key,
      COUNT(*) FILTER (WHERE status='done' AND tapped_at IS NOT NULL)::int AS dials,
      COUNT(*) FILTER (WHERE status='done' AND spoke)::int AS conversations,
      COUNT(*) FILTER (WHERE status='done' AND outcome IN ('interested','will_list','will_say_hi','hi_arrived'))::int AS interested,
      COUNT(*) FILTER (WHERE status='done' AND outcome = 'hi_arrived')::int AS hi_arrived,
      COUNT(*) FILTER (WHERE status='done' AND outcome = 'will_say_hi')::int AS will_say_hi,
      COUNT(*) FILTER (WHERE status='done' AND outcome = 'signed_up')::int AS sign_ups,
      COUNT(*) FILTER (WHERE status='done' AND outcome = 'promised' AND task_key = 'payments')::int AS payment_promises
    FROM att GROUP BY person_key),
  rel AS (SELECT person_key, jsonb_object_agg(reason, n) AS released FROM (SELECT person_key, COALESCE(release_reason,'other') AS reason, COUNT(*)::int AS n FROM att WHERE status='released' GROUP BY 1,2) x GROUP BY person_key),
  lastcb AS (SELECT DISTINCT ON (a.phone_key) a.phone_key, a.person_key, a.callback_at FROM call_attempts a, b
              WHERE a.status='done' AND a.wrapped_at >= b.t0 - INTERVAL '30 days' ORDER BY a.phone_key, a.wrapped_at DESC),
  cb AS (SELECT person_key, COUNT(*) FILTER (WHERE callback_at >= b.t0 AND callback_at < b.t1)::int AS callbacks_due,
                COUNT(*) FILTER (WHERE callback_at < b.t0)::int AS callbacks_overdue FROM lastcb, b WHERE callback_at IS NOT NULL GROUP BY person_key),
  sms AS (SELECT s.person_key, COUNT(*)::int AS texts_sent FROM call_sms_log s, b WHERE s.at >= b.t0 AND s.at < b.t1 GROUP BY 1),
  pay AS (SELECT p.person_key, COUNT(*)::int AS pay_links FROM call_payment_actions p, b WHERE p.at >= b.t0 AND p.at < b.t1 AND p.pay_link_code IS NOT NULL GROUP BY 1),
  ack AS (SELECT u.profile_data->>'person_key' AS person_key, COUNT(*)::int AS notices, COUNT(n.acknowledged_at)::int AS notice_acks, MAX(n.acknowledged_at) AS last_ack
            FROM staff_notices n JOIN users u ON u.id::text = n.staff_user_id::text, b WHERE n.created_at >= b.t0 AND n.created_at < b.t1 GROUP BY 1)
  SELECT k.person_key, d.dials, d.conversations, d.interested, d.hi_arrived, d.will_say_hi, d.sign_ups, d.payment_promises, r.released,
         c.callbacks_due, c.callbacks_overdue, s.texts_sent, p.pay_links, a.notices, a.notice_acks, a.last_ack
    FROM (SELECT person_key FROM done UNION SELECT person_key FROM rel UNION SELECT person_key FROM cb UNION SELECT person_key FROM sms UNION SELECT person_key FROM ack) k
    LEFT JOIN done d USING (person_key) LEFT JOIN rel r USING (person_key) LEFT JOIN cb c USING (person_key)
    LEFT JOIN sms s USING (person_key) LEFT JOIN pay p USING (person_key) LEFT JOIN ack a USING (person_key)
   WHERE k.person_key IS NOT NULL`, [startOf(r.today), startOf(r.tomorrow)])
  ]);
  const thisWeek = weekSeries(callRows, r.weekStart);
  const lastWeek = weekSeries(callRows, r.lastWeekStart);
  const sumTo = (a, n) => a.slice(0, n).reduce((t, v) => t + v, 0);
  const callsWeek = sumTo(thisWeek, 7);
  const callsLastWeekSoFar = sumTo(lastWeek, r.elapsedWeekDays);
  const n = notesRow[0] || {};
  const p = pipe[0] || {};
  const needs = [];
  for (const q of openReq) needs.push({ kind: 'removal', id: q.id, text: `${q.agent_name || 'Agent'} · “${q.note}” · asked by ${q.requested_by_name || 'staff'}`, at: q.created_at, open: 'k-removals' });
  for (const s of unmatched) needs.push({ kind: 'momo', id: s.id, text: `UGX ${num(s.amount_ugx).toLocaleString('en-GB')} from “${maskText(s.counterparty) || 'unknown'}” · no matching payment`, at: s.received_at, open: 'k-payments' });
  const noTxN = num(noTx[0]?.v);
  if (noTxN) needs.push({ kind: 'flag', text: `${noTxN} call${noTxN === 1 ? '' : 's'} yesterday had no live-notes transcript`, open: 'performance' });
  // Behind (Arthur, 21 Nov 2026): anyone who worked today and is under 70% of the calls their day plan expects by now.
  const nowMin = planner.kampalaMinutes(now);
  const worked = (perf.people || []).filter((x) => x.work && x.work.open_ms > 0);
  // Everything below used to run one after another (5 Dec 2026, "the overview is slow"): each staff
  // member's day plan, then each caller's fresh-number count, then who owes, then four small counts.
  // They do not depend on each other, so they now start together. The database still serves them
  // through the same small staff pool (DB_POOL_MAX is not raised); nothing waits on anything it
  // does not need.
  const callersP = rowsT(`SELECT profile_data->>'person_key' AS key, first_name AS name FROM users
      WHERE role = 'moderator' AND status = 'active' AND profile_data->>'staff_scope' = 'caller' AND COALESCE(profile_data->>'sandbox', 'false') <> 'true'`).catch(() => []);
  const [behindList, lowList, owing, trackedFrom, targetsUnsetN, lessonsWaiting, reviewCounts, moneyFlags] = await Promise.all([
    Promise.all(worked.map(async (x) => {
      const pl = await planner.dayPlan(x.person_key, { now }).catch(() => null);
      const pc = pl ? planner.pace(pl, nowMin) : null;
      return pc && pc.behind ? { person_key: x.person_key, name: x.name, ...pc } : null;
    })),
    // Low list (Arthur, 22 Nov 2026): a caller with fewer than 100 fresh numbers left.
    callersP.then((callers) => Promise.all(callers.filter((x) => x.key).map(async (c) => ({ c, left: await freshLeftCached(c.key, now) })))),
    // Unpaid 30+ days: King decides. Flag only, nothing is removed automatically.
    require('./staffPipeline').owes('').catch(() => ({ items: [] })),
    calling.trackingSince().catch(() => null),
    targetsUnset(r.today),
    require('./teamLearnings').waitingCount().catch(() => 0),
    kingReview.counts().catch(() => ({})),
    // Record payments: open balance mismatches and transfers that did not reach Absa (5 Dec 2026).
    require('./momoDayClose').flagCount().catch(() => ({ mismatch: 0, not_arrived: 0, total: 0 }))
  ]);
  const behind = behindList.filter(Boolean);
  for (const { c, left } of lowList) {
    if (left && left.low) needs.push({ kind: 'low_list', person_key: c.key, text: `${c.name || c.key} has ${left.fresh} fresh numbers left (under ${left.threshold}). Upload the next list.`, open: 'k-staff' });
  }
  for (const o of (owing.items || []).filter((x) => x.remove_flag).slice(0, 10)) needs.push({ kind: 'remove', id: o.id, text: `Remove? ${o.name || 'Agent'} ${o.phone} unpaid ${o.unpaid_days} days`, open: 'k-removals' });
  if (moneyFlags.mismatch) needs.push({ kind: 'momo', text: `${moneyFlags.mismatch} day${moneyFlags.mismatch === 1 ? '' : 's'} where the MoMo balance photo does not match the payments recorded`, open: 'k-recon' });
  if (moneyFlags.not_arrived) needs.push({ kind: 'momo', text: `${moneyFlags.not_arrived} transfer${moneyFlags.not_arrived === 1 ? '' : 's'} to Absa marked not arrived`, open: 'k-recon' });
  for (const b of behind) needs.push({ kind: 'behind', person_key: b.person_key, text: `${b.name} is behind: ${b.done} calls, ${b.expected} expected by now (${b.short_by} short)`, open: 'k-team' });
  return {
    partial: failed.n > 0,
    failed_reads: failed.n,
    day: r.today,
    tracking_since: trackedFrom,
    last_week_tracked: Boolean(trackedFrom && trackedFrom <= r.lastWeekStart),
    money_month: { ugx: num(moneyNow[0]?.v), prev_ugx: num(moneyPrev[0]?.v), change_ugx: num(moneyNow[0]?.v) - num(moneyPrev[0]?.v) },
    paid_agents_month: { n: num(paidNow[0]?.v), prev: num(paidPrev[0]?.v) },
    calls_week: { n: callsWeek, last_week_same_days: callsLastWeekSoFar, change_pct: pctChange(callsWeek, callsLastWeekSoFar), this_week: thisWeek, last_week: lastWeek },
    live_notes: { spoke: num(n.spoke), with_notes: num(n.with_notes), pct: n.spoke ? Math.round((100 * num(n.with_notes)) / num(n.spoke)) : null, flagged: num(n.flagged) },
    pipeline: { contacted: num(p.contacted), interested: num(p.interested), said_hi: num(p.said_hi), submitted: num(p.submitted), approved: num(p.approved), paid: num(p.paid_funnel), paid_all: num(paidNow[0]?.v), other_submitted: num(p.other_submitted), other_approved: num(p.other_approved), said_hi_not_interested: num(p.said_hi_not_interested), asked_hi: num(p.asked_hi) },
    needs_you: needs,
    counts: { removal_requests: num(reqCount), momo_unmatched: unmatched.length, money_flags: moneyFlags.total, money_in: unmatched.length + moneyFlags.total, behind: behind.length, targets_unset: targetsUnsetN, lessons_waiting: lessonsWaiting, ...reviewCounts },
    staff_today: (perf.people || []).map((x) => {
      const spoke = num(x.connected); const noTxP = num((x.flags || {}).no_transcript);
      const t = callerToday.find((c) => c.person_key === x.person_key) || {};
      return { person_key: x.person_key, name: x.name, calls: num(x.calls), target_calls: num(x.targets?.calls_per_day), paid: num(x.closes), target_paid: num(x.targets?.closes_per_day), notes_pct: spoke ? Math.round((100 * (spoke - noTxP)) / spoke) : null, live: x.live || null,
        away_min: x.work ? Math.round(num(x.work.away_ms) / 60000) : 0, away_on_call_min: x.work ? Math.round(num(x.work.oncall_hidden_ms) / 60000) : 0, exits: x.work ? num(x.work.exits) : 0,
        // Per caller today (week review 7-11 Dec, section 3).
        dials: num(t.dials), conversations: num(t.conversations), interested: num(t.interested), hi_arrived: num(t.hi_arrived), will_say_hi: num(t.will_say_hi),
        sign_ups: num(t.sign_ups), payment_promises: num(t.payment_promises), callbacks_due: num(t.callbacks_due), callbacks_overdue: num(t.callbacks_overdue),
        released: t.released || {}, texts_sent: num(t.texts_sent), pay_links: num(t.pay_links), notices: num(t.notices), notice_acks: num(t.notice_acks), last_ack: t.last_ack || null };
    })
  };
}

// A caller's fresh-number count is the slowest part of the Overview (it walks their whole queue),
// and it only feeds the "under 100 numbers left" warning. Five minutes old is fresh enough.
const FRESH_LEFT_TTL_MS = 5 * 60000;
const freshLeftMemo = new Map();
async function freshLeftCached(key, now = new Date()) {
  const hit = freshLeftMemo.get(key);
  if (hit && Date.now() - hit.at < FRESH_LEFT_TTL_MS) return hit.value;
  const value = await calling.freshLeft(key, { now }).catch(() => null);
  if (value) freshLeftMemo.set(key, { at: Date.now(), value });
  return value;
}

// The Overview is read by the sidebar every minute and by the page itself: one build serves every
// request for 20 seconds, and two requests that arrive together share one build instead of two.
// King's Refresh button asks for a fresh one (?fresh=1). A test that passes `now` always builds.
const OVERVIEW_TTL_MS = 20000;
let overviewMemo = null; // { at, value }
let overviewInFlight = null;
async function overview({ now, fresh = false } = {}) {
  if (now) return buildOverview({ now });
  if (!fresh && overviewMemo && Date.now() - overviewMemo.at < OVERVIEW_TTL_MS) return overviewMemo.value;
  if (overviewInFlight) return overviewInFlight;
  const t0 = Date.now();
  overviewInFlight = buildOverview({ now: new Date() })
    .then((value) => {
      overviewMemo = { at: Date.now(), value };
      logger.info('king_overview_built', { ms: Date.now() - t0 });
      return value;
    })
    .finally(() => { overviewInFlight = null; });
  return overviewInFlight;
}
function resetOverviewCache() { overviewMemo = null; overviewInFlight = null; freshLeftMemo.clear(); }

async function payments({ days = 30, now = new Date() } = {}) {
  const r = ranges(now);
  const d = Math.max(1, Math.min(120, Number(days) || 30));
  const [entries, sms, totals, last] = await Promise.all([
    rows(`SELECT e.id, e.paid_at, e.amount_ugx, e.kind, e.method, e.account_key, e.payer_name, e.payer_phone, e.verified_status, e.verification_source, e.sms_id, e.recorded_by, a.full_name AS agent_name
            FROM revenue_entries e LEFT JOIN agents a ON a.id = e.agent_id
           WHERE e.direction='in' AND e.voided_at IS NULL AND e.paid_at > NOW() - ($1 || ' days')::interval
           ORDER BY e.paid_at DESC LIMIT 200`, [String(d)]),
    rows(`SELECT id, received_at, amount_ugx, counterparty, account_key, matched_entry_id IS NOT NULL AS matched
            FROM money_sms_inbox WHERE direction='in' AND received_at > NOW() - ($1 || ' days')::interval
           ORDER BY received_at DESC LIMIT 200`, [String(d)]),
    rows(`SELECT COALESCE(SUM(amount_ugx) FILTER (WHERE paid_at >= $1),0)::bigint AS today,
                 COALESCE(SUM(amount_ugx) FILTER (WHERE paid_at >= $2),0)::bigint AS week,
                 COALESCE(SUM(amount_ugx) FILTER (WHERE paid_at >= $3),0)::bigint AS month
            FROM revenue_entries WHERE direction='in' AND voided_at IS NULL AND paid_at >= LEAST($1,$2,$3)`, [startOf(r.today), startOf(r.weekStart), startOf(r.monthStart)]),
    rows(`SELECT MAX(received_at) AS at FROM money_sms_inbox WHERE direction='in'`)
  ]);
  const t = totals[0] || {};
  return {
    totals: { today: num(t.today), week: num(t.week), month: num(t.month) },
    forwarder_last_seen: last[0]?.at || null,
    token_configured: String(process.env.MONEY_SMS_WEBHOOK_TOKEN || '').trim().length >= 16,
    entries: entries.map((e) => ({ id: e.id, at: e.paid_at, amount_ugx: num(e.amount_ugx), kind: e.kind, method: e.method, account: e.account_key, who: e.agent_name || maskText(e.payer_name) || '', phone: mask(e.payer_phone), verified: e.verified_status, from_sms: Boolean(e.sms_id) || e.verification_source === 'sms_match', by: e.recorded_by || '' })),
    sms: sms.map((s) => ({ id: s.id, at: s.received_at, amount_ugx: num(s.amount_ugx), from: maskText(s.counterparty), account: s.account_key, matched: Boolean(s.matched) })),
    unmatched: sms.filter((s) => !s.matched).length
  };
}

module.exports = { overview, buildOverview, resetOverviewCache, freshLeftCached, payments, ranges, weekSeries, pctChange, mask, maskText, kampalaParts };
