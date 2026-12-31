'use strict';

const { countableListingViewSql } = require('../services/analyticsEventFilter');
const { registerAgentIdFileRoutes, listIdFiles } = require('./adminAgentIdFiles');
const { registerPublicListerRoutes } = require('./adminPublicListers');
const { registerPosterRosterRoutes } = require('./adminPosterRoster');
const { addPublicWebAgentDirectoryFilters } = require('../services/publicAgentEligibilityService');
const { approvedAgentListingsCountSql } = require('../services/agentListingCount');
const { pagination, paymentHistory, recordManagerPayment, publicListingUrl } = require('../services/adminManagerPaymentService');
const { feeConfig, addDays } = require('../services/revenueService');
const { hideFoundOnlineDuplicatesForPhones } = require('../services/socialSourceBlocklistService');
const { carryAgentNameToGreeting, carryAgentNameToListings } = require('../services/agentNameOnListings');

// King → Agents: one place to see an agent, everything on file about them and
// every listing they have, and to correct it. Nothing here hard-deletes: a
// listing that is taken down or marked sold/let keeps its previous status so
// "Put back live" returns it, and an agent is removed with the existing
// /agents/:id/remove (Restore puts it all back). Every write lands in
// audit_logs with the staff member who did it.

const logger = require('../config/logger');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_KEYS = new Set(['id_expiry_date', 'paid_until', 'plan_started_on', 'last_payment_on']);

const LISTING_ACTIONS = Object.freeze({
  take_down: { label: 'Taken down by staff', status: 'hidden', availability: null },
  mark_sold: { label: 'Marked sold by staff', status: 'sold', availability: 'sold' },
  mark_let: { label: 'Marked let by staff', status: 'sold', availability: 'let_agreed' },
  put_back: { label: 'Put back by staff', status: null, availability: 'available' }
});
const RESTORABLE_STATUSES = new Set(['approved', 'pending', 'draft', 'rejected']);
const PUBLIC_FIELDS = new Set(['full_name', 'company_name', 'greeting_name', 'bio', 'phone', 'whatsapp', 'email', 'districts_covered', 'specializations', 'experience_years', 'licence_number']);

// These are the same SQL filters and public-media count as GET /api/agents.
// Keep raw moderation totals separate from the public inventory staff can see.
function publicDirectoryFields(values) {
  const filters = [];
  addPublicWebAgentDirectoryFilters(filters, values, 'a');
  const count = approvedAgentListingsCountSql('a');
  const visible = `(${filters.join(' AND ')})`;
  return `${count} AS public_live_listings,
          ${visible} AS web_directory_visible,
          CASE WHEN ${visible} THEN 'Approved agent with live public properties'
               WHEN a.removed_at IS NOT NULL THEN 'Agent removed'
               WHEN LOWER(COALESCE(a.status, '')) <> 'approved' THEN 'Agent is not approved'
               WHEN ${count} < 1 THEN 'No live public properties'
               ELSE 'Test or imported source profile' END AS web_directory_reason`;
}

function maskNin(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  return text.length <= 4 ? '••••' : `••••${text.slice(-4)}`;
}

// Public logs and errors show +256•••123, never the full number.
function maskPhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length < 6) return '';
  const last3 = digits.slice(-3);
  const cc = digits.startsWith('256') ? '256' : (digits.startsWith('0') && digits.length >= 10 ? '256' : digits.slice(0, 3));
  return `+${cc}•••${last3}`;
}

function redactPhones(text) {
  return String(text || '').replace(/\+?\d[\d\s().-]{7,}\d/g, (match) => maskPhone(match) || '+•••');
}

function paymentState(agent = {}, today = new Date()) {
  if (agent.fee_exempt) return { key: 'free', label: 'Free (staff override)' };
  if (agent.paid_until) {
    const until = new Date(agent.paid_until);
    const startOfToday = new Date(today.toISOString().slice(0, 10));
    if (!Number.isNaN(until.getTime()) && until >= startOfToday) return { key: 'paid', label: 'Paid' };
    return { key: 'expired', label: 'Payment expired' };
  }
  if (agent.paid_awaiting_approval_at) return { key: 'paid_awaiting', label: 'Paid, awaiting approval' };
  return { key: 'unpaid', label: 'Unpaid' };
}

// Kampala is UTC+3 all year; the fee and the paid-until dates are Kampala days.
function kampalaDay(now = new Date()) {
  return new Date(now.getTime() + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

function isoDay(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : kampalaDay(value);
  const text = String(value).trim();
  if (DATE_RE.test(text.slice(0, 10)) && (text.length === 10 || /^\d{4}-\d{2}-\d{2}T/.test(text))) {
    if (text.length === 10) return text;
    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? text.slice(0, 10) : kampalaDay(parsed);
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
}

function dayNumber(day) {
  return Math.round(Date.parse(`${day}T00:00:00Z`) / 86400000);
}

function addDay(day, n) {
  return new Date((dayNumber(day) + n) * 86400000).toISOString().slice(0, 10);
}

/**
 * The payment countdown for one agent, from what is on file — never guessed.
 * paid_until is the last paid (or free) day, so the next payment is due the
 * day after it. Sources, best first: what staff typed (plan_started_on,
 * last_payment_*), the payment ledger (revenue_entries), the free-trial offer.
 */
function paymentTracker(agent = {}, ledger = null, now = new Date()) {
  const today = kampalaDay(now);
  const state = paymentState(agent, new Date(`${today}T12:00:00Z`));
  const paidUntil = isoDay(agent.paid_until);
  const offerMode = String(agent.fee_offer_mode || '').toLowerCase();
  let plan = 'Not set';
  if (agent.fee_exempt) plan = 'Free (staff override)';
  else if (offerMode === 'free_period' && paidUntil && isoDay(agent.fee_offer_until) === paidUntil) plan = 'Free trial';
  else if (offerMode === 'pay_later' && !paidUntil) plan = 'Pay later (approved before paying)';
  else if (agent.billing_plan === 'agent_monthly' || ledger?.period_end) plan = 'Monthly';
  else if (paidUntil) plan = 'Paid until a set date';

  let periodStart = isoDay(agent.plan_started_on);
  let periodSource = periodStart ? 'staff' : null;
  if (!periodStart && ledger?.period_start && paidUntil && isoDay(ledger.period_end) === paidUntil) {
    periodStart = isoDay(ledger.period_start); periodSource = 'ledger';
  }
  if (!periodStart && offerMode === 'free_period' && agent.fee_offer_at && paidUntil && isoDay(agent.fee_offer_until) === paidUntil) {
    periodStart = isoDay(agent.fee_offer_at); periodSource = 'free_trial';
  }
  const daysOnPeriod = periodStart && dayNumber(periodStart) <= dayNumber(today) ? dayNumber(today) - dayNumber(periodStart) + 1 : null;

  const nextDue = agent.fee_exempt || !paidUntil ? null : addDay(paidUntil, 1);
  const daysLeft = nextDue ? dayNumber(nextDue) - dayNumber(today) : null;
  let tone = null;
  if (daysLeft !== null) tone = daysLeft < 0 ? 'red' : daysLeft <= 7 ? 'amber' : 'ok';

  const manualOn = isoDay(agent.last_payment_on);
  const ledgerOn = ledger?.paid_at ? isoDay(ledger.paid_at) : null;
  let lastPaymentOn = null;
  let lastPaymentUgx = null;
  let lastPaymentSource = null;
  if (ledgerOn && (!manualOn || ledgerOn >= manualOn)) {
    lastPaymentOn = ledgerOn; lastPaymentUgx = ledger.amount_ugx == null ? null : Number(ledger.amount_ugx); lastPaymentSource = 'ledger';
  } else if (manualOn || agent.last_payment_ugx != null) {
    lastPaymentOn = manualOn; lastPaymentUgx = agent.last_payment_ugx == null ? null : Number(agent.last_payment_ugx); lastPaymentSource = 'staff';
  }

  return {
    status_key: state.key,
    status_label: state.label,
    plan,
    paid_until: paidUntil,
    period_start: periodStart,
    period_source: periodSource,
    days_on_period: daysOnPeriod,
    next_due: nextDue,
    days_left: daysLeft,
    overdue: daysLeft !== null && daysLeft < 0,
    days_overdue: daysLeft !== null && daysLeft < 0 ? -daysLeft : 0,
    tone,
    last_payment_on: lastPaymentOn,
    last_payment_ugx: lastPaymentUgx,
    last_payment_source: lastPaymentSource,
    today
  };
}

/**
 * Quick money view for one agent, from the same ledger Sales & Revenue reads
 * (revenue_entries: agent_subscription, money in, not voided) and the same fee
 * rule (the agent's monthly_fee_ugx, else the published monthly fee).
 * - paid_to_date_ugx: everything this agent has ever paid the business.
 * - next_amount_ugx: what the next cycle costs (0 when free / staff override).
 * - owed_ugx: money that is already late. Overdue agents owe one fee for every
 *   30 days (or part) since the due date; an approved agent who has never paid
 *   (no paid-until date, not free) owes one fee, as Sales & Revenue counts them
 *   overdue too.
 */
function agentMoney(agent = {}, tracker = {}, { feeUgx = 0 } = {}) {
  const paid = Number(agent.paid_to_date_ugx || 0);
  const count = Number(agent.payment_count || 0);
  const exempt = Boolean(agent.fee_exempt);
  const fee = exempt ? 0 : Number(agent.monthly_fee_ugx || feeUgx || 0);
  const freeTrial = tracker.plan === 'Free trial';
  const removed = Boolean(agent.removed_at);
  let owed = 0;
  let cyclesOwed = 0;
  if (!exempt && !removed && fee > 0) {
    if (tracker.overdue) cyclesOwed = Math.max(1, Math.ceil(Number(tracker.days_overdue || 0) / 30));
    else if (!tracker.paid_until && String(agent.status || '').toLowerCase() === 'approved') cyclesOwed = 1;
    owed = cyclesOwed * fee;
  }
  return {
    paid_to_date_ugx: paid,
    payment_count: count,
    next_amount_ugx: removed ? 0 : fee,
    next_due: tracker.next_due || null,
    owed_ugx: owed,
    cycles_owed: cyclesOwed,
    free_trial: freeTrial,
    fee_exempt: exempt
  };
}

function agentMoneyTotals(rows = []) {
  const live = rows.filter((row) => !row.removed_at);
  const sum = (list, key) => list.reduce((total, row) => total + Number(row.money?.[key] || 0), 0);
  const dueNext = live.filter((row) => !row.money?.fee_exempt && String(row.status || '').toLowerCase() === 'approved');
  return {
    collected_ugx: sum(rows, 'paid_to_date_ugx'),
    due_next_cycle_ugx: sum(dueNext, 'next_amount_ugx'),
    overdue_ugx: sum(live, 'owed_ugx'),
    overdue_agents: live.filter((row) => Number(row.money?.owed_ugx || 0) > 0).length,
    paying_agents: rows.filter((row) => Number(row.money?.paid_to_date_ugx || 0) > 0).length
  };
}

// The latest "Approve anyway" in an agent's audit history (newest first).
function approvedAnyway(history = []) {
  const row = history.find((entry) => entry.action === 'admin_agent_approved_anyway');
  if (!row) return null;
  const details = row.details || {};
  return { at: row.created_at, by: details.by || row.actor_id || null, reason: details.reason || '', missing: details.missing || [] };
}

// Approved, but the national ID (NIN) was never filled in.
function idStillNeeded(agent = {}) {
  return String(agent.status || '').toLowerCase() === 'approved' && !agent.removed_at
    && !String(agent.nin ?? '').trim() && agent.has_nin !== true;
}

function listingModerationAt(row) {
  const valid = (value) => value && !Number.isNaN(new Date(value).getTime()) ? value : null;
  if (valid(row.moderation_at)) return row.moderation_at;
  if (row.status === 'rejected' && valid(row.rejected_at)) return row.rejected_at;
  const actions = { hidden: ['take_down'], archived: ['take_down'], sold: ['mark_sold', 'mark_let'],
    approved: ['put_back'], pending: ['put_back'], rejected: ['put_back'] };
  if (actions[row.status]?.includes(row.last_staff_action) && valid(row.last_staff_action_at)) return row.last_staff_action_at;
  if (['rejected', 'hidden', 'archived', 'deleted', 'sold'].includes(row.status)
    && row.moderation_stage === row.status && valid(row.reviewed_at)) return row.reviewed_at;
  return null;
}

// SQL: a live (not archived) "ID front" uploaded by staff for agent a.
const LIVE_ID_FRONT_SQL = `EXISTS (SELECT 1 FROM agent_identity_files f
  WHERE f.agent_id = a.id AND f.kind = 'id_front' AND f.archived_at IS NULL)`;
// SQL: an ID document is on file, either from sign-up or uploaded by staff.
const HAS_ID_DOCUMENT_SQL = `(COALESCE(a.identity_document_url, '') <> '' OR ${LIVE_ID_FRONT_SQL})`;

const { grantVerifiedTickIfComplete } = require('../services/agentVerifiedTickService');
const { verifiedByMakaugSql } = require('../services/publicAgentEligibilityService');
const { emitAgentAdded } = require('../services/agentAddedHook');

const SUMMARY_TTL_MS = 30000;
// The first day of this Kampala month (UTC+3 all year), as an instant.
const KAMPALA_MONTH_START_SQL = `(date_trunc('month', NOW() AT TIME ZONE 'Africa/Kampala') AT TIME ZONE 'Africa/Kampala')`;
// A profile made from someone's post found online (same markers as the public directory).
const FOUND_ONLINE_SQL = `(COALESCE(a.licence_number, '') ~* '^(SOCIAL|FOUND-ONLINE|TIKTOK|FACEBOOK|X)-' OR COALESCE(a.verification_reason, '') ILIKE '%public social source onboarding%')`;

// Chips on King → Agents & owners (12 Dec 2026). Each is a bucket the list filters to with
// ?only=. "No NIN number" (nin blank) and "No ID photo" (no ID picture from sign-up and no
// ID front uploaded by staff) are different: an agent can type the number without sending
// the photo, or the other way round.
const AGENT_BUCKETS = new Set([
  'current', 'pending', 'posting_not_approved', 'recent', 'found_online', 'no_live', 'removed',
  'id_needed', 'no_nin', 'id_doc_missing',
  'owes', 'overdue', 'due_soon', 'paid_month', 'due_date_set'
]);

function bucketCounts(list = [], owing = new Set()) {
  const c = { active: 0, removed: 0, missing_id: 0, approved_missing_id: 0, id_document_missing: 0, pending: 0, due_date_set: 0,
    posting_not_approved: 0, recent: 0, found_online: 0, no_live: 0, owes: 0, paid_month: 0 };
  for (const a of list) {
    if (a.removed_at) { c.removed += 1; continue; }
    c.active += 1;
    if (!a.has_nin) c.missing_id += 1;
    if (!a.has_nin && a.status === 'approved') c.approved_missing_id += 1;
    if (!a.has_id_document) c.id_document_missing += 1;
    if (a.status === 'pending') c.pending += 1;
    if (a.paid_until && a.fee_exempt !== true) c.due_date_set += 1;
    if (a.status !== 'approved' && Number(a.total_listings) > 0) c.posting_not_approved += 1;
    if (a.recent) c.recent += 1;
    if (a.found_online && !a.user_id) c.found_online += 1;
    if (!Number(a.live_listings)) c.no_live += 1;
    if (owing.has(a.id)) c.owes += 1;
    if (a.paid_month) c.paid_month += 1;
  }
  return c;
}

// Staff phone privacy (15 Dec 2026). A staff login is a moderator session with
// no admin key or admin role on the request.
const PHONE_REVEAL_SECONDS = 10;
const PHONE_KEY_RE = /^(phone|whatsapp|whatsapp_number|mobile|msisdn)$|_(phone|whatsapp|msisdn)$/i;
function isStaffViewer(req) {
  return Boolean(req && req.staffAuth && !(req.adminAuth && req.adminAuth.type));
}
function maskPhoneTail(value) {
  if (typeof value !== 'string') return value;
  const digits = value.replace(/\D/g, '');
  if (digits.length < 6) return value;
  return `•••${digits.slice(-3)}`;
}
// Every phone-like field, at any depth (list rows, the agent, duplicates,
// history "changes", payments), is cut to its last 3 digits.
function maskPhonesDeep(value, inPhone = false, depth = 0) {
  if (depth > 8 || value == null) return value;
  if (Array.isArray(value)) return value.map((v) => maskPhonesDeep(v, inPhone, depth + 1));
  if (value instanceof Date) return value;
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = maskPhonesDeep(v, inPhone || PHONE_KEY_RE.test(k), depth + 1);
    return out;
  }
  return inPhone ? maskPhoneTail(value) : value;
}

function registerAgentManagerRoutes(router, deps) {
  const { db, writeAudit, adminActorId, cleanText, isValidEmail, normalizePhone, actorLabel, onListingsChanged, loadRequestUser } = deps;
  const actorOf = async (req) => {
    // Bind the signed-in person even when the request was authorised by the API key.
    if (!req.adminAuth?.userId && !req.staffAuth?.userId && typeof loadRequestUser === 'function') {
      try {
        const user = await loadRequestUser(req);
        if (user?.id && ['moderator', 'admin', 'super_admin'].includes(String(user.role || '').toLowerCase())) {
          if (['admin', 'super_admin'].includes(String(user.role || '').toLowerCase())) {
            req.adminAuth = { ...(req.adminAuth || {}), type: req.adminAuth?.type || 'bearer', userId: user.id, role: user.role };
          } else {
            req.staffAuth = { ...(req.staffAuth || {}), userId: user.id, role: user.role };
          }
          req.userAuth = req.userAuth || user;
        }
      } catch (_) { /* key-only access still stands */ }
    }
    const id = adminActorId(req);
    let label = '';
    const userId = req.adminAuth?.userId || req.staffAuth?.userId || req.userAuth?.id;
    if (userId) {
      const user = (await db.query('SELECT first_name, last_name, email, phone FROM users WHERE id = $1', [userId]).catch(() => ({ rows: [] }))).rows[0];
      if (user) label = actorLabel(user);
    }
    return { id, label: label || (req.adminAuth?.type === 'api_key' ? 'admin key' : 'staff') };
  };
  const badId = (res, what = 'agent') => res.status(400).json({ ok: false, error: `Invalid ${what} id` });

  // Staff logins (Ronald, Zam, Sharon) get every agent's phone number masked to
  // its last 3 digits (Arthur, 15 Dec 2026: "the numbers are blocked out, but
  // then next to it, there's ... that little eye thing"). The eye asks
  // /reveal-phone for one agent, which logs who looked and when. King and the
  // admin key see full numbers as before.
  router.use('/agent-manager', (req, res, next) => {
    if (!isStaffViewer(req)) return next();
    if (req.method !== 'GET' && req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
      // A masked number sent back from the form is not a change; an empty one
      // cannot clear a number staff were never shown.
      for (const key of ['phone', 'whatsapp']) {
        if (!Object.prototype.hasOwnProperty.call(req.body, key)) continue;
        const value = String(req.body[key] == null ? '' : req.body[key]);
        if (!value.trim() || value.includes('•')) delete req.body[key];
      }
      // An NIN staff were never shown (19 Dec 2026: people's IDs are King's)
      // cannot be cleared or overwritten from what they were shown.
      for (const key of ['nin', 'national_id_number']) {
        if (!Object.prototype.hasOwnProperty.call(req.body, key)) continue;
        const value = String(req.body[key] == null ? '' : req.body[key]);
        if (!value.trim() || value.includes('•')) delete req.body[key];
      }
    }
    const json = res.json.bind(res);
    res.json = (body) => json(res.locals && res.locals.revealPhone ? body : maskPhonesDeep(body));
    return next();
  });

  // The eye button: one agent's full numbers for a staff login, logged.
  // Registered before the POST memo reset below: looking changes nothing.
  router.post('/agent-manager/agents/:id/reveal-phone', async (req, res, next) => {
    try {
      if (!UUID_RE.test(String(req.params.id))) return badId(res);
      const agent = (await db.query('SELECT id, full_name, phone, whatsapp FROM agents WHERE id = $1', [req.params.id])).rows[0];
      if (!agent) return res.status(404).json({ ok: false, error: 'Agent not found' });
      const actor = await actorOf(req);
      await writeAudit('agent_phone_revealed', { agent_id: agent.id, agent_name: agent.full_name || '', by: actor.label, staff: isStaffViewer(req), at: new Date().toISOString() }, actor.id);
      res.locals.revealPhone = true;
      return res.json({ ok: true, data: { id: agent.id, phone: agent.phone || '', whatsapp: agent.whatsapp || '', seconds: PHONE_REVEAL_SECONDS } });
    } catch (error) {
      return next(error);
    }
  });
  registerAgentIdFileRoutes(router, { db, writeAudit, actorOf, UUID_RE });
  registerPublicListerRoutes(router, { db, cleanText, adminActorId, onListingsChanged });
  registerPosterRosterRoutes(router, { db, cleanText });

  function coerceBody(body) {
    if (typeof body === 'string') {
      const text = body.trim();
      if (!text) return {};
      try {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
      } catch (_) { /* not JSON */ }
      return {};
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return {};
    return body;
  }

  function phoneKey(value) {
    return String(value || '').replace(/\D/g, '').slice(-9);
  }

  function ninKey(value) {
    return cleanText(value).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  }

  function duplicateMessage(row) {
    const name = row.full_name || 'Another agent';
    if (row.duplicate_field === 'phone') return `${name} already uses this phone number. Open that agent instead.`;
    if (row.duplicate_field === 'nin') return `${name} already has this ID number. Open that agent instead.`;
    if (row.duplicate_field === 'email') return `${name} already uses this email. Open that agent instead.`;
    if (row.duplicate_field === 'licence') return `${name} already has this licence number. Open that agent instead.`;
    return `${name} already matches these details. Open that agent instead.`;
  }

  function duplicateResponse(res, row) {
    return res.status(409).json({
      ok: false,
      error: duplicateMessage(row),
      existing_agent_id: row.id,
      existing_agent_name: row.full_name || '',
      duplicate_field: row.duplicate_field
    });
  }

  // Phone, NIN, email or licence already on file. The response names the agent
  // and their id — never the phone number.
  async function findDuplicate({ phone, nin, email, licence, exceptId } = {}) {
    const key = phoneKey(phone);
    const ninNorm = ninKey(nin);
    const emailNorm = cleanText(email).toLowerCase();
    const licenceNorm = cleanText(licence);
    if (key.length < 9 && !ninNorm && !emailNorm && !licenceNorm) return null;
    const except = UUID_RE.test(String(exceptId || '')) ? exceptId : null;
    const row = (await db.query(
      `SELECT id, full_name,
              CASE
                WHEN length($1) >= 9 AND (
                  RIGHT(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 9) = $1
                  OR RIGHT(regexp_replace(COALESCE(whatsapp, ''), '\\D', '', 'g'), 9) = $1
                ) THEN 'phone'
                WHEN $2 <> '' AND upper(regexp_replace(COALESCE(nin, ''), '[^A-Za-z0-9]', '', 'g')) = $2 THEN 'nin'
                WHEN $3 <> '' AND lower(COALESCE(email, '')) = $3 THEN 'email'
                WHEN $4 <> '' AND lower(COALESCE(licence_number, '')) = lower($4) THEN 'licence'
                ELSE 'value'
              END AS duplicate_field
         FROM agents
        WHERE ($5::uuid IS NULL OR id <> $5::uuid)
          AND (
            (length($1) >= 9 AND (
              RIGHT(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 9) = $1
              OR RIGHT(regexp_replace(COALESCE(whatsapp, ''), '\\D', '', 'g'), 9) = $1
            ))
            OR ($2 <> '' AND upper(regexp_replace(COALESCE(nin, ''), '[^A-Za-z0-9]', '', 'g')) = $2)
            OR ($3 <> '' AND lower(COALESCE(email, '')) = $3)
            OR ($4 <> '' AND lower(COALESCE(licence_number, '')) = lower($4))
          )
        ORDER BY CASE
          WHEN length($1) >= 9 AND (
            RIGHT(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 9) = $1
            OR RIGHT(regexp_replace(COALESCE(whatsapp, ''), '\\D', '', 'g'), 9) = $1
          ) THEN 0
          WHEN $2 <> '' AND upper(regexp_replace(COALESCE(nin, ''), '[^A-Za-z0-9]', '', 'g')) = $2 THEN 1
          ELSE 2
        END, created_at
        LIMIT 1`,
      [key, ninNorm, emailNorm, licenceNorm, except]
    )).rows[0];
    return row || null;
  }

  // Chip counts and money totals (12 Dec 2026, "Agents & owners is slow"). They cover every
  // agent, not the filter, so one read serves every search and chip click for 30 seconds,
  // and two loads that arrive together share one read. Before, each load ran three queries
  // one after another on the 2-connection staff share. A change made here (any POST under
  // /agent-manager) clears it; Refresh asks for a fresh one.
  let summaryMemo = null;
  let summaryInFlight = null;
  let owingMemo = null;
  async function owingAgentIds() {
    if (owingMemo && Date.now() - owingMemo.at < SUMMARY_TTL_MS) return owingMemo.ids;
    const owes = await require('../services/staffPipeline').owes('').catch(() => ({ items: [] }));
    const ids = [...new Set((owes.items || []).map((x) => x.id).filter((id) => UUID_RE.test(String(id || ''))))];
    owingMemo = { at: Date.now(), ids };
    return ids;
  }
  async function buildSummary() {
    const [everyone, owing] = await Promise.all([
      db.query(
        `SELECT a.id, a.status, a.removed_at, a.fee_exempt, a.monthly_fee_ugx, a.fee_offer_mode, a.fee_offer_at,
                to_char(a.fee_offer_until, 'YYYY-MM-DD') AS fee_offer_until, a.billing_plan,
                to_char(a.paid_until, 'YYYY-MM-DD') AS paid_until, a.user_id,
                (COALESCE(btrim(a.nin), '') <> '') AS has_nin,
                ${HAS_ID_DOCUMENT_SQL} AS has_id_document,
                ${FOUND_ONLINE_SQL} AS found_online,
                (a.created_at >= NOW() - INTERVAL '7 days') AS recent,
                COALESCE(m.paid_to_date_ugx, 0)::bigint AS paid_to_date_ugx, COALESCE(m.payment_count, 0)::int AS payment_count,
                COALESCE(m.paid_month, false) AS paid_month,
                COALESCE(p.total, 0)::int AS total_listings, COALESCE(p.live, 0)::int AS live_listings
           FROM agents a
           LEFT JOIN LATERAL (
             SELECT SUM(amount_ugx) AS paid_to_date_ugx, COUNT(*) AS payment_count,
                    BOOL_OR(paid_at >= ${KAMPALA_MONTH_START_SQL}) AS paid_month
               FROM revenue_entries
              WHERE agent_id = a.id AND kind = 'agent_subscription' AND direction = 'in' AND voided_at IS NULL
           ) m ON true
           LEFT JOIN LATERAL (
             SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status = 'approved') AS live
               FROM properties WHERE agent_id = a.id AND status <> 'deleted'
           ) p ON true`
      ),
      owingAgentIds()
    ]);
    const fee = { feeUgx: feeConfig().feeUgx };
    const now = new Date();
    const list = everyone.rows || [];
    const moneyTotals = agentMoneyTotals(list.map((row) => ({ ...row, money: agentMoney(row, paymentTracker(row, null, now), fee) })));
    return { counts: bucketCounts(list, new Set(owing)), moneyTotals };
  }
  async function agentSummary({ fresh = false } = {}) {
    if (!fresh && summaryMemo && Date.now() - summaryMemo.at < SUMMARY_TTL_MS) return summaryMemo.value;
    if (summaryInFlight) return summaryInFlight;
    summaryInFlight = buildSummary()
      .then((value) => { summaryMemo = { at: Date.now(), value }; return value; })
      .finally(() => { summaryInFlight = null; });
    return summaryInFlight;
  }
  router.post('/agent-manager/*', (req, res, next) => { summaryMemo = null; owingMemo = null; next(); });

  // List: who is who, at a glance — what is missing and how many listings.
  router.get('/agent-manager/agents', async (req, res, next) => {
    try {
      const startedAt = Date.now();
      const only = AGENT_BUCKETS.has(String(req.query.only)) ? String(req.query.only) : '';
      let show = ['active', 'removed', 'all'].includes(String(req.query.show)) ? String(req.query.show) : 'active';
      if (only === 'removed') show = 'removed';
      else if (only && show === 'removed') show = 'active';
      const search = cleanText(req.query.search || '').slice(0, 120);
      const values = [];
      const filters = [];
      if (show === 'active') filters.push('a.removed_at IS NULL');
      if (show === 'removed') filters.push('a.removed_at IS NOT NULL');
      if (only === 'id_needed') filters.push(`a.status = 'approved' AND COALESCE(btrim(a.nin), '') = ''`);
      if (only === 'id_doc_missing') filters.push(`NOT ${HAS_ID_DOCUMENT_SQL}`);
      if (only === 'pending') filters.push(`a.status = 'pending'`);
      if (only === 'no_nin') filters.push(`COALESCE(btrim(a.nin), '') = ''`);
      if (only === 'due_date_set') filters.push(`a.paid_until IS NOT NULL AND a.fee_exempt IS NOT TRUE`);
      if (only === 'recent') filters.push(`a.created_at >= NOW() - INTERVAL '7 days'`);
      if (only === 'found_online') filters.push(`${FOUND_ONLINE_SQL} AND a.user_id IS NULL`);
      if (only === 'posting_not_approved') filters.push(`a.status <> 'approved' AND EXISTS (SELECT 1 FROM properties px WHERE px.agent_id = a.id AND px.status <> 'deleted')`);
      if (only === 'no_live') filters.push(`NOT EXISTS (SELECT 1 FROM properties px WHERE px.agent_id = a.id AND px.status = 'approved')`);
      if (only === 'paid_month') filters.push(`EXISTS (SELECT 1 FROM revenue_entries e WHERE e.agent_id = a.id AND e.kind = 'agent_subscription' AND e.direction = 'in' AND e.voided_at IS NULL AND e.paid_at >= ${KAMPALA_MONTH_START_SQL})`);
      if (only === 'owes') {
        values.push(await owingAgentIds());
        filters.push(`a.id = ANY($${values.length}::uuid[])`);
      }
      if (search) {
        values.push(`%${search}%`);
        const like = `$${values.length}`;
        const digits = search.replace(/\D/g, '');
        let phoneClause = '';
        if (digits.length >= 3) {
          // 0772…, +256 772…, 256772… and spaces all reduce to the same last 9 digits.
          values.push(`%${digits.replace(/^(256|0)(?=\d{9}$)/, '').slice(-9)}%`);
          phoneClause = `OR regexp_replace(COALESCE(a.phone, '') || ' ' || COALESCE(a.whatsapp, ''), '\\D', '', 'g') LIKE $${values.length}`;
        }
        // Also the title or MK ref of any listing the agent posted, so King can find who posted it.
        filters.push(`(a.full_name ILIKE ${like} OR COALESCE(a.company_name, '') ILIKE ${like} OR COALESCE(a.email, '') ILIKE ${like}
          OR COALESCE(a.makaug_agent_number, '') ILIKE ${like}
          OR EXISTS (SELECT 1 FROM agent_number_aliases al WHERE al.agent_id = a.id AND al.alias ILIKE ${like})
          OR EXISTS (SELECT 1 FROM properties ps WHERE ps.agent_id = a.id AND ps.status <> 'deleted'
                       AND (ps.title ILIKE ${like} OR COALESCE(ps.inquiry_reference, '') ILIKE ${like}))
          ${phoneClause})`);
      }
      const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
      // Counts and money totals come from a 30-second cache; start them alongside the list.
      const summaryP = agentSummary({ fresh: req.query.fresh === '1' });
      summaryP.catch(() => {});
      const directoryFields = publicDirectoryFields(values);
      const result = await db.query(
        `SELECT a.id, a.full_name, a.company_name, a.phone, a.whatsapp, a.email, a.status, a.makaug_agent_number,
                a.created_at, a.updated_at, a.removed_at, a.removed_reason, a.user_id, a.agent_application_channel,
                a.registered_by_name, ${verifiedByMakaugSql('a')} AS verified_by_makaug,
                (COALESCE(btrim(a.nin), '') <> '') AS has_nin,
                ${HAS_ID_DOCUMENT_SQL} AS has_id_document,
                (COALESCE(a.identity_document_url, '') <> '') AS has_signup_id_document,
                ${LIVE_ID_FRONT_SQL} AS has_id_front_file,
                (COALESCE(a.licence_number, '') <> '' AND a.licence_number !~* '^(STAFF-|WA-|AUTO-|PENDING|EMPLOYEE-INTAKE-|DIRECT-)') AS has_licence,
                to_char(a.paid_until, 'YYYY-MM-DD') AS paid_until, a.fee_exempt, a.paid_awaiting_approval_at,
                a.approved_at, a.billing_plan, a.monthly_fee_ugx, a.fee_offer_mode, a.fee_offer_at,
                to_char(a.fee_offer_until, 'YYYY-MM-DD') AS fee_offer_until,
                to_char(a.plan_started_on, 'YYYY-MM-DD') AS plan_started_on,
                to_char(a.last_payment_on, 'YYYY-MM-DD') AS last_payment_on, a.last_payment_ugx,
                to_char(r.period_start, 'YYYY-MM-DD') AS ledger_period_start,
                to_char(r.period_end, 'YYYY-MM-DD') AS ledger_period_end,
                r.paid_at AS ledger_paid_at, r.amount_ugx AS ledger_amount_ugx,
                COALESCE(m.paid_to_date_ugx, 0)::bigint AS paid_to_date_ugx,
                COALESCE(m.payment_count, 0)::int AS payment_count,
                COALESCE(p.total, 0)::int AS total_listings,
                COALESCE(p.live, 0)::int AS live_listings,
                COALESCE(p.pending, 0)::int AS pending_listings,
                COALESCE(p.taken_down, 0)::int AS taken_down_listings,
                COALESCE(p.sold, 0)::int AS sold_listings,
                p.last_listing_at,
                ${directoryFields}
           FROM agents a
           LEFT JOIN LATERAL (
             SELECT COUNT(*) AS total,
                    COUNT(*) FILTER (WHERE status = 'approved') AS live,
                    COUNT(*) FILTER (WHERE status = 'pending') AS pending,
                    COUNT(*) FILTER (WHERE status IN ('hidden', 'archived')) AS taken_down,
                    COUNT(*) FILTER (WHERE status = 'sold') AS sold,
                    MAX(created_at) AS last_listing_at
               FROM properties WHERE agent_id = a.id AND status <> 'deleted'
           ) p ON true
           LEFT JOIN LATERAL (
             SELECT period_start, period_end, paid_at, amount_ugx
               FROM revenue_entries
              WHERE agent_id = a.id AND kind = 'agent_subscription' AND voided_at IS NULL
              ORDER BY paid_at DESC NULLS LAST, recorded_at DESC
              LIMIT 1
           ) r ON true
           LEFT JOIN LATERAL (
             SELECT SUM(amount_ugx) AS paid_to_date_ugx, COUNT(*) AS payment_count
               FROM revenue_entries
              WHERE agent_id = a.id AND kind = 'agent_subscription' AND direction = 'in' AND voided_at IS NULL
           ) m ON true
           ${where}
          ORDER BY a.removed_at IS NULL DESC, a.created_at DESC
          LIMIT 500`,
        values
      );
      const summary = await summaryP;
      const fee = { feeUgx: feeConfig().feeUgx };
      const now = new Date();
      const moneyTotals = summary.moneyTotals;
      let rows = result.rows.map((row) => {
        const ledger = row.ledger_paid_at || row.ledger_period_end
          ? { period_start: row.ledger_period_start, period_end: row.ledger_period_end, paid_at: row.ledger_paid_at, amount_ugx: row.ledger_amount_ugx }
          : null;
        const { ledger_period_start, ledger_period_end, ledger_paid_at, ledger_amount_ugx, ...rest } = row;
        const tracker = paymentTracker(row, ledger, now);
        return {
          ...rest,
          paid_to_date_ugx: Number(row.paid_to_date_ugx || 0),
          payment: paymentState(row),
          tracker,
          money: agentMoney(row, tracker, fee),
          id_still_needed: idStillNeeded(row)
        };
      });
      if (only === 'overdue') rows = rows.filter((row) => row.tracker.overdue);
      if (only === 'due_soon') rows = rows.filter((row) => row.tracker.days_left !== null && row.tracker.days_left >= 0 && row.tracker.days_left <= 7);
      logger.info('agent_manager_list', { ms: Date.now() - startedAt, rows: rows.length, only: only || null, search: Boolean(search) });
      return res.json({ ok: true, data: rows, counts: summary.counts, money_totals: { ...moneyTotals, fee_ugx: fee.feeUgx } });
    } catch (error) {
      return next(error);
    }
  });

  // Everything on file for one agent: profile, ID, payment, listings, history.
  router.get('/agent-manager/agents/:id', async (req, res, next) => {
    try {
      if (!UUID_RE.test(String(req.params.id))) return badId(res);
      const agentValues = [req.params.id];
      const directoryFields = publicDirectoryFields(agentValues);
      const agentResult = await db.query(
        `SELECT a.id, a.full_name, a.company_name, a.licence_number, a.phone, a.whatsapp, a.email,
                a.districts_covered, a.specializations, a.nin, a.bio, a.status, a.registration_status,
                a.created_at, a.updated_at, a.user_id, a.identity_document_name, a.identity_document_type,
                a.identity_document_uploaded_at, ${HAS_ID_DOCUMENT_SQL} AS has_id_document,
                (COALESCE(a.identity_document_url, '') <> '') AS has_signup_id_document,
                CASE WHEN a.identity_document_url ILIKE 's3://%' THEN 'private_bucket'
                     WHEN a.identity_document_url ILIKE 'data:%' THEN 'inline'
                     WHEN COALESCE(a.identity_document_url, '') <> '' THEN 'link' END AS signup_id_storage,
                ${LIVE_ID_FRONT_SQL} AS has_id_front_file,
                a.profile_photo_url, (COALESCE(a.profile_photo_url, '') <> '') AS has_profile_photo,
                a.verification_reason, ${verifiedByMakaugSql('a')} AS verified_by_makaug,
                a.privacy_consent_accepted, a.privacy_consent_at, a.approved_at,
                a.makaug_agent_number, to_char(a.id_expiry_date, 'YYYY-MM-DD') AS id_expiry_date, a.experience_years, a.contact_phone_verified_at,
                a.agent_application_channel, a.plan, a.verified_badge, a.greeting_name, a.billing_plan,
                a.monthly_fee_ugx, to_char(a.paid_until, 'YYYY-MM-DD') AS paid_until, a.fee_exempt, a.fee_exempt_reason, a.removed_at, a.removed_reason,
                to_char(a.plan_started_on, 'YYYY-MM-DD') AS plan_started_on,
                to_char(a.last_payment_on, 'YYYY-MM-DD') AS last_payment_on, a.last_payment_ugx, a.fee_offer_at,
                a.removed_by, a.welcome_sent_at, a.billing_suspended_at, a.paid_awaiting_approval_at,
                a.removal_snapshot->>'reason_code' AS removal_reason_code,
                a.removal_snapshot->>'personal_delete_after' AS personal_delete_after,
                a.removal_snapshot->>'personal_deleted_at' AS personal_deleted_at,
                a.removal_snapshot->>'goodbye_message_at' AS goodbye_message_at,
                a.removal_snapshot->>'goodbye_film_at' AS goodbye_film_at,
                a.removal_snapshot->>'goodbye_film_gave_up_at' AS goodbye_film_gave_up_at,
                a.registered_by_phone, a.registered_by_name, a.pay_link_sent_at, a.fee_offer_mode,
                a.fee_offer_reason, to_char(a.fee_offer_until, 'YYYY-MM-DD') AS fee_offer_until, a.listing_limit, a.featured_homepage,
                u.last_login_at AS user_last_login_at, u.email AS user_email, u.role AS user_role,
                ${directoryFields}
           FROM agents a LEFT JOIN users u ON u.id = a.user_id
          WHERE a.id = $1`,
        agentValues
      );
      const agent = agentResult.rows[0];
      if (!agent) return res.status(404).json({ ok: false, error: 'Agent not found' });

      const listings = (await db.query(
        `SELECT p.id, p.title, p.listing_type, p.status, p.availability_status, p.district, p.area, p.price,
                p.description, p.property_type, p.transaction_type, p.bedrooms, p.bathrooms,
                p.land_size_value, p.land_size_unit, p.extra_fields->>'city' AS city,
                p.price_period, p.created_at, p.approved_at, p.updated_at, p.sold_at, p.expires_at, p.inquiry_reference,
                (COALESCE(p.extra_fields->>'featured', 'false') IN ('true', '1', 'yes')) AS featured,
                (COALESCE(p.extra_fields->>'featured_pinned', 'false') IN ('true', '1', 'yes')) AS featured_pinned,
                p.extra_fields->>'agent_manager_previous_status' AS previous_status,
                p.extra_fields->>'agent_manager_last_action' AS last_staff_action,
                p.extra_fields->>'agent_manager_last_action_at' AS last_staff_action_at,
                COALESCE(event.reason, NULLIF(btrim(p.moderation_reason), ''),
                  NULLIF(btrim(p.extra_fields->>'moderation_reason'), ''),
                  CASE WHEN p.status = 'rejected' THEN NULLIF(btrim(p.extra_fields->>'rejection_reason'), '') END) AS moderation_reason,
                event.created_at AS moderation_at, COALESCE(event.status_to, p.status) AS moderation_status,
                p.rejected_at, p.reviewed_at, p.moderation_stage,
                (SELECT COALESCE(json_agg(json_build_object('id', i.id, 'url', i.url, 'is_primary', i.is_primary, 'sort_order', i.sort_order)
                          ORDER BY i.is_primary DESC, i.sort_order ASC, i.created_at ASC, i.id ASC), '[]'::json)
                   FROM property_images i
                  WHERE i.property_id = p.id
                    AND COALESCE(i.slot_key, '') NOT IN ('source_evidence_original', 'quarantined_source_evidence')) AS images,
                (SELECT MAX(e.created_at) FROM property_moderation_events e
                  WHERE e.property_id = p.id AND e.status_to IN ('hidden', 'sold', 'archived', 'deleted')) AS taken_down_at
           FROM properties p
           LEFT JOIN LATERAL (SELECT CASE WHEN e.action LIKE 'agent_manager_%' AND e.notes LIKE 'By %'
               THEN COALESCE(NULLIF(btrim(e.reason), ''), NULLIF(btrim(e.notes), ''))
               ELSE COALESCE(NULLIF(btrim(e.notes), ''), NULLIF(btrim(e.reason), '')) END AS reason,
               e.created_at, e.status_to FROM property_moderation_events e
             WHERE e.property_id = p.id AND e.status_to = p.status
             ORDER BY e.created_at DESC, e.id DESC LIMIT 1) event ON true
          WHERE p.agent_id = $1
          ORDER BY p.created_at DESC
          LIMIT 1000`,
        [agent.id]
      )).rows;
      const ids = listings.map((row) => row.id);
      const paymentPage = pagination(req.query, 'payments_');
      const [views, leads, history, duplicates, ledger, idFiles, moveAgents] = await Promise.all([
        ids.length ? db.query(
          `SELECT payload->>'property_id' AS property_id, COUNT(*)::int AS views
             FROM analytics_events
            WHERE event_name IN ('property_open', 'property_view') AND payload->>'property_id' = ANY($1::text[])
              AND ${countableListingViewSql('analytics_events')}
            GROUP BY 1`, [ids]).catch(() => ({ rows: [] })) : { rows: [] },
        ids.length ? db.query(
          `SELECT listing_id::text AS property_id, COUNT(*)::int AS leads
             FROM leads WHERE listing_id = ANY($1::uuid[]) GROUP BY 1`, [ids]).catch(() => ({ rows: [] })) : { rows: [] },
        db.query(
          `SELECT id, actor_id, action, details, created_at FROM audit_logs
            WHERE details->>'agent_id' = $1
            ORDER BY created_at DESC LIMIT 60`, [agent.id]).catch(() => ({ rows: [] })),
        db.query(
          `SELECT id, full_name, status, created_at, removed_at, makaug_agent_number,
                  (SELECT COUNT(*)::int FROM properties p WHERE p.agent_id = a.id AND p.status <> 'deleted') AS total_listings
             FROM agents a
            WHERE a.id <> $1 AND length($2::text) >= 9 AND (
                  RIGHT(regexp_replace(COALESCE(a.phone, ''), '\\D', '', 'g'), 9) = $2
               OR RIGHT(regexp_replace(COALESCE(a.whatsapp, ''), '\\D', '', 'g'), 9) = $2)
            ORDER BY a.created_at`,
          [agent.id, String(agent.phone || agent.whatsapp || '').replace(/\D/g, '').slice(-9)]),
        paymentHistory(db, { kind: 'agent_subscription', id: agent.id, ...paymentPage }),
        listIdFiles(db, agent.id),
        db.query(
          `SELECT id, full_name, phone
             FROM agents
            WHERE removed_at IS NULL AND id <> $1
            ORDER BY lower(full_name), created_at
            LIMIT 500`,
          [agent.id]
        ).catch(() => ({ rows: [] }))
      ]);
      const viewMap = new Map(views.rows.map((row) => [row.property_id, row.views]));
      const leadMap = new Map(leads.rows.map((row) => [row.property_id, row.leads]));
      const lastActivity = [agent.updated_at, agent.user_last_login_at, listings[0]?.created_at]
        .filter(Boolean).map((v) => new Date(v)).sort((a, b) => b - a)[0] || null;
      return res.json({
        ok: true,
        data: {
          agent: {
            ...agent,
            payment: paymentState(agent),
            tracker: paymentTracker(agent, { paid_at: ledger.payment_summary.last_payment_on,
              amount_ugx: ledger.payment_summary.last_payment_ugx, period_start: ledger.payment_summary.last_period_start,
              period_end: ledger.payment_summary.last_period_end }),
            id_still_needed: idStillNeeded(agent),
            approved_anyway: approvedAnyway(history.rows),
            last_activity_at: lastActivity
          },
          ...ledger,
          listings: listings.map((row) => ({ ...row, moderation_at: listingModerationAt(row), public_url: publicListingUrl(row), views: viewMap.get(row.id) || 0, leads: leadMap.get(row.id) || 0 })),
          history: history.rows,
          id_files: idFiles,
          same_phone_agents: duplicates.rows,
          move_agents: moveAgents.rows
        }
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/agent-manager/agents/:id/payments', async (req, res, next) => {
    try {
      const result = await recordManagerPayment(db, { kind: 'agent_subscription', id: req.params.id,
        body: req.body || {}, actor: adminActorId(req) });
      if (!result.replayed) onListingsChanged('agent_manager_payment');
      return res.json({ ok: true, data: result });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
      return next(error);
    }
  });

  const TEXT_FIELDS = {
    full_name: 160, company_name: 160, greeting_name: 80, licence_number: 80, nin: 32, bio: 1500, fee_exempt_reason: 300, billing_plan: 40
  };

  function readDetails(body = {}, { creating = false } = {}) {
    const patch = {};
    const errors = [];
    for (const [key, max] of Object.entries(TEXT_FIELDS)) {
      if (!Object.prototype.hasOwnProperty.call(body, key)) continue;
      let value = cleanText(body[key]).slice(0, max);
      if (key === 'nin') value = value.replace(/\s+/g, '').toUpperCase();
      patch[key] = value || null;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'full_name') && !patch.full_name) errors.push('Name cannot be empty');
    for (const key of ['phone', 'whatsapp']) {
      if (!Object.prototype.hasOwnProperty.call(body, key)) continue;
      const raw = cleanText(body[key]);
      if (!raw) { patch[key] = null; continue; }
      const normalized = normalizePhone(raw);
      if (!normalized) errors.push(`${key === 'phone' ? 'Phone' : 'WhatsApp'} number is not valid`);
      else patch[key] = normalized;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'phone') && !patch.phone && !creating) errors.push('Phone cannot be empty');
    if (Object.prototype.hasOwnProperty.call(body, 'email')) {
      const email = cleanText(body.email).toLowerCase().slice(0, 200);
      if (email && !isValidEmail(email)) errors.push('Email is not valid');
      patch.email = email || null;
    }
    const DATE_LABELS = { id_expiry_date: 'ID expiry', paid_until: 'Paid until', plan_started_on: 'Plan start', last_payment_on: 'Last payment date' };
    for (const key of Object.keys(DATE_LABELS)) {
      if (!Object.prototype.hasOwnProperty.call(body, key)) continue;
      const value = cleanText(body[key]);
      if (value && (!DATE_RE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)))) errors.push(`${DATE_LABELS[key]} must be a date`);
      patch[key] = value || null;
    }
    const UGX_LABELS = { monthly_fee_ugx: 'Monthly fee', last_payment_ugx: 'Last payment amount' };
    for (const key of Object.keys(UGX_LABELS)) {
      if (!Object.prototype.hasOwnProperty.call(body, key)) continue;
      const raw = cleanText(body[key]).replace(/[,\s]/g, '');
      const fee = raw === '' ? null : Number(raw);
      if (fee !== null && (!Number.isInteger(fee) || fee < 0 || fee > 100000000)) errors.push(`${UGX_LABELS[key]} must be a whole number of UGX`);
      patch[key] = fee;
    }
    if (Object.prototype.hasOwnProperty.call(body, 'experience_years')) {
      const raw = cleanText(body.experience_years);
      const years = raw === '' ? null : Number(raw);
      if (years !== null && (!Number.isInteger(years) || years < 0 || years > 80)) errors.push('Years of experience must be a whole number');
      patch.experience_years = years;
    }
    if (Object.prototype.hasOwnProperty.call(body, 'specializations')) {
      patch.specializations = (Array.isArray(body.specializations) ? body.specializations : String(body.specializations || '').split(','))
        .map((v) => cleanText(v).slice(0, 60)).filter(Boolean).slice(0, 20);
    }
    if (Object.prototype.hasOwnProperty.call(body, 'fee_exempt')) {
      patch.fee_exempt = body.fee_exempt === true || ['true', '1', 'yes', 'on'].includes(String(body.fee_exempt).toLowerCase());
    }
    if (Object.prototype.hasOwnProperty.call(body, 'districts_covered')) {
      const list = (Array.isArray(body.districts_covered) ? body.districts_covered : String(body.districts_covered || '').split(','))
        .map((v) => cleanText(v).slice(0, 60)).filter(Boolean).slice(0, 30);
      patch.districts_covered = list;
    }
    return { patch, errors };
  }

  // The form sends every field; only real edits count. Phones stored in an old
  // format (07…) are not rewritten just because the form re-normalised them.
  function sameValue(key, before, after) {
    if (key === 'phone' || key === 'whatsapp') return (before ? (normalizePhone(before) || before) : null) === (after || null);
    if (['monthly_fee_ugx', 'last_payment_ugx', 'experience_years'].includes(key)) return (before == null ? null : Number(before)) === (after == null ? null : Number(after));
    if (key === 'fee_exempt') return Boolean(before) === Boolean(after);
    if (key === 'districts_covered' || key === 'specializations') return JSON.stringify(before || []) === JSON.stringify(after || []);
    return (before ?? null) === (after ?? null);
  }

  function auditValue(key, value) {
    if (key === 'nin') return value ? maskNin(value) : null;
    return value;
  }

  function uniqueViolation(error) {
    if (error?.code !== '23505') return null;
    const field = /phone/.test(error.constraint || '') ? 'phone number'
      : /email/.test(error.constraint || '') ? 'email'
        : /licence/.test(error.constraint || '') ? 'licence number' : 'value';
    return `Another agent already has this ${field}. Open that agent instead, or remove the duplicate first.`;
  }

  // Correct or fill in any field (the ID / NIN included).
  router.patch('/agent-manager/agents/:id', async (req, res, next) => {
    try {
      if (!UUID_RE.test(String(req.params.id))) return badId(res);
      const { patch, errors } = readDetails(req.body || {});
      if (errors.length) return res.status(400).json({ ok: false, error: errors.join('. ') });
      if (Object.prototype.hasOwnProperty.call(patch, 'licence_number') && !patch.licence_number) delete patch.licence_number;
      const keys = Object.keys(patch);
      if (!keys.length) return res.status(400).json({ ok: false, error: 'Nothing to change' });
      const selectList = keys.map((key) => (DATE_KEYS.has(key) ? `to_char(${key}, 'YYYY-MM-DD') AS ${key}` : key));
      const before = (await db.query(`SELECT id, ${selectList.join(', ')} FROM agents WHERE id = $1`, [req.params.id])).rows[0];
      if (!before) return res.status(404).json({ ok: false, error: 'Agent not found' });
      let changed = keys.filter((key) => !sameValue(key, before[key], patch[key]));
      // A staff login may add a missing NIN, never replace one it cannot see.
      if (isStaffViewer(req) && String(before.nin || '').trim()) changed = changed.filter((key) => key !== 'nin');
      // The same name saved again puts it on their listings too, for a page
      // renamed before the listings followed it (30 Dec 2026).
      if (!changed.length) {
        const listings = keys.includes('full_name')
          ? await carryAgentNameToListings({ agentId: before.id, from: before.full_name, to: before.full_name }, db)
          : 0;
        if (listings) onListingsChanged('agent_manager_details');
        return res.json({ ok: true, data: { id: before.id, changed: [], ...(listings ? { listings_renamed: listings } : {}) } });
      }
      const clash = await findDuplicate({
        phone: changed.includes('phone') ? patch.phone : null,
        nin: changed.includes('nin') ? patch.nin : null,
        email: changed.includes('email') ? patch.email : null,
        licence: changed.includes('licence_number') ? patch.licence_number : null,
        exceptId: before.id
      });
      if (clash) return duplicateResponse(res, clash);
      const sets = changed.map((key, i) => `${key} = $${i + 2}${key === 'districts_covered' || key === 'specializations' ? '::text[]' : ''}`);
      try {
        await db.query(`UPDATE agents SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`, [req.params.id, ...changed.map((key) => patch[key])]);
      } catch (error) {
        const again = await findDuplicate({
          phone: changed.includes('phone') ? patch.phone : null,
          nin: changed.includes('nin') ? patch.nin : null,
          email: changed.includes('email') ? patch.email : null,
          licence: changed.includes('licence_number') ? patch.licence_number : null,
          exceptId: before.id
        }).catch(() => null);
        if (again) return duplicateResponse(res, again);
        const message = uniqueViolation(error);
        if (message) return res.status(409).json({ ok: false, error: message });
        throw error;
      }
      const actor = await actorOf(req);
      await writeAudit('admin_agent_details_updated', {
        agent_id: before.id,
        by: actor.label,
        changes: Object.fromEntries(changed.map((key) => [key, { from: auditValue(key, before[key]) ?? null, to: auditValue(key, patch[key]) ?? null }]))
      }, actor.id);
      const tick = await grantVerifiedTickIfComplete(db, before.id, { source: changed.includes('nin') ? 'nin_edit' : 'staff_manage', actorId: actor.id, writeAudit });
      if (tick.granted) onListingsChanged('agent_verified_tick');
      const listings = changed.includes('full_name')
        ? await carryAgentNameToListings({ agentId: before.id, from: before.full_name, to: patch.full_name }, db)
        : 0;
      // …and so do our messages to them (31 Dec 2026).
      if (changed.includes('greeting_name')) require('../services/agentNameService').setCachedGreetingName(before.id, patch.greeting_name || '');
      else if (changed.includes('full_name')) await carryAgentNameToGreeting({ agentId: before.id, from: before.full_name, to: patch.full_name }, db);
      // The public agent page and listing cards read the name live; drop the cached copies.
      if (changed.some((key) => PUBLIC_FIELDS.has(key))) onListingsChanged('agent_manager_details');
      return res.json({ ok: true, data: { id: before.id, changed, ...(listings ? { listings_renamed: listings } : {}) } });
    } catch (error) {
      if (error?.message) error.message = redactPhones(error.message);
      return next(error);
    }
  });

  // Free days for an approved agent who has not paid (4 Dec 2026: two more
  // for an agent who wrote "I don't understand how it works" on the day his
  // ended). Until then a free period could only be given at approval, and an
  // agent still inside one could not be given more. The last free day moves on
  // by `days` from the later of today and the current last free day, and
  // paid_until with it: the reminders ("your free trial ends today"), the
  // trial list the team chases and the take-down all follow the new date.
  router.post('/agent-manager/agents/:id/free-days', async (req, res, next) => {
    try {
      if (!UUID_RE.test(String(req.params.id))) return badId(res);
      const body = coerceBody(req.body);
      const days = Math.round(Number(body.days));
      const reason = cleanText(body.reason || '').slice(0, 300);
      if (!Number.isFinite(days) || days < 1 || days > 31) return res.status(400).json({ ok: false, error: 'Free days must be between 1 and 31.' });
      if (reason.length < 3) return res.status(400).json({ ok: false, error: 'Say why the free days are given.' });
      const agent = (await db.query(
        `SELECT id, status, removed_at, fee_exempt, fee_offer_mode,
                to_char(fee_offer_until, 'YYYY-MM-DD') AS fee_offer_until, to_char(paid_until, 'YYYY-MM-DD') AS paid_until
           FROM agents WHERE id = $1`,
        [req.params.id]
      )).rows[0];
      if (!agent) return res.status(404).json({ ok: false, error: 'Agent not found' });
      if (agent.removed_at || String(agent.status || '').toLowerCase() !== 'approved') {
        return res.status(409).json({ ok: false, error: 'Free days are for an approved agent who has not been removed.' });
      }
      if (agent.fee_exempt === true) return res.status(409).json({ ok: false, error: 'This agent pays no fee already.' });
      const today = kampalaDay();
      const freeUntil = agent.fee_offer_mode === 'free_period' ? (agent.fee_offer_until || '') : '';
      // Paid for days beyond any free ones: this is a paying agent.
      const paidBeyond = agent.paid_until && agent.paid_until > (freeUntil || today);
      if (paidBeyond) return res.status(409).json({ ok: false, error: `They have paid until ${agent.paid_until}. Free days are for an agent who has not paid.` });
      const from = freeUntil && freeUntil > today ? freeUntil : today;
      const until = addDays(from, days);
      const actor = await actorOf(req);
      await db.query(
        `UPDATE agents
            SET fee_offer_mode = 'free_period', fee_offer_until = $2::date,
                paid_until = GREATEST(COALESCE(paid_until, $2::date), $2::date),
                fee_offer_reason = $3, fee_offer_by = $4, fee_offer_at = COALESCE(fee_offer_at, NOW()),
                updated_at = NOW()
          WHERE id = $1`,
        [agent.id, until, reason, actor.id || actor.label]
      );
      await writeAudit('admin_agent_free_days_given', {
        agent_id: agent.id,
        days,
        from,
        until,
        reason,
        by: actor.label,
        before: { fee_offer_mode: agent.fee_offer_mode || null, fee_offer_until: agent.fee_offer_until || null, paid_until: agent.paid_until || null }
      }, actor.id);
      return res.json({ ok: true, data: { id: agent.id, days, free_until: until, paid_until: agent.paid_until && agent.paid_until > until ? agent.paid_until : until } });
    } catch (error) {
      return next(error);
    }
  });

  // Add an agent by hand — paid or unpaid — marked as staff-added.
  // The form posts JSON. An empty body means the fields never bound.
  router.post('/agent-manager/agents', async (req, res, next) => {
    try {
      const body = coerceBody(req.body);
      if (!Object.keys(body).length) {
        return res.status(400).json({ ok: false, error: 'The form did not reach the server. Fill in the name and phone, then try Add agent again.' });
      }
      const { patch, errors } = readDetails(body, { creating: true });
      if (!patch.full_name) errors.push('Name is required');
      if (!patch.phone) errors.push('Phone is required');
      const payment = ['paid', 'unpaid', 'free'].includes(String(body.payment_status)) ? String(body.payment_status) : '';
      if (!payment) errors.push('Choose Paid, Unpaid or Free');
      if (payment === 'paid' && !patch.paid_until) errors.push('Say until when they have paid');
      const status = String(body.status) === 'approved' ? 'approved' : 'pending';
      if (errors.length) return res.status(400).json({ ok: false, error: errors.join('. ') });
      const actor = await actorOf(req);
      const clash = await findDuplicate({ phone: patch.phone, nin: patch.nin, email: patch.email, licence: patch.licence_number });
      if (clash) return duplicateResponse(res, clash);
      const licence = patch.licence_number || `STAFF-ADDED-${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      const note = `[STAFF_ADDED] Added by hand by ${actor.label} on ${new Date().toISOString().slice(0, 10)}; payment set to ${payment}${payment === 'free' && patch.fee_exempt_reason ? ` (${patch.fee_exempt_reason})` : ''}.`;
      let inserted;
      try {
        inserted = (await db.query(
          `INSERT INTO agents (
             full_name, company_name, licence_number, phone, whatsapp, email, nin, id_expiry_date, bio,
             districts_covered, status, registration_status, agent_application_channel, registered_by_name,
             verification_reason, paid_until, fee_exempt, fee_exempt_reason, monthly_fee_ugx, billing_plan,
             approved_at, pay_link_on_approval
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::text[],$11,'not_registered','staff_added',$12,$13,$14,$15,$16,$17,$18,
                     CASE WHEN $11 = 'approved' THEN NOW() ELSE NULL END, FALSE)
           RETURNING id, full_name, status`,
          [
            patch.full_name, patch.company_name || null, licence, patch.phone, patch.whatsapp || patch.phone, patch.email || null,
            patch.nin || null, patch.id_expiry_date || null, patch.bio || null, patch.districts_covered || [], status,
            actor.label, note, payment === 'paid' ? patch.paid_until : null, payment === 'free',
            payment === 'free' ? (patch.fee_exempt_reason || 'Staff override') : null, patch.monthly_fee_ugx ?? null,
            patch.billing_plan || null
          ]
        )).rows[0];
      } catch (error) {
        const again = await findDuplicate({ phone: patch.phone, nin: patch.nin, email: patch.email, licence: patch.licence_number || licence }).catch(() => null);
        if (again) return duplicateResponse(res, again);
        const taken = String(error?.message || '').match(/agent_phone_taken:([^:]*):([0-9a-f-]{36})/i);
        if (taken) {
          return res.status(409).json({
            ok: false,
            error: `${taken[1] || 'Another agent'} already uses this phone number. Open that agent instead.`,
            existing_agent_id: taken[2],
            existing_agent_number: taken[1] || null
          });
        }
        const message = uniqueViolation(error);
        if (message) return res.status(409).json({ ok: false, error: message });
        throw error;
      }
      await writeAudit('admin_agent_added_manually', {
        agent_id: inserted.id, by: actor.label, payment_status: payment, status,
        paid_until: payment === 'paid' ? patch.paid_until : null, staff_added: true
      }, actor.id);
      // Durable agent_added event for the WhatsApp team. No phone number, and
      // this does not send a message. See services/agentAddedHook.js.
      const added = {
        agent_id: inserted.id, status, payment_status: payment, added_by_name: actor.label
      };
      await writeAudit('agent_added', added, actor.id);
      await emitAgentAdded(added);
      await grantVerifiedTickIfComplete(db, inserted.id, { source: 'staff_manage', actorId: actor.id, writeAudit });
      if (status === 'approved') {
        await hideFoundOnlineDuplicatesForPhones(db, [patch.phone, patch.whatsapp])
          .catch((error) => console.warn('[found-online-dedupe] staff-add hide failed:', error?.message || error));
      }
      const saved = (await db.query(
        `SELECT a.id, a.full_name, a.status, a.agent_application_channel, a.registered_by_name,
                (COALESCE(btrim(a.nin), '') <> '') AS has_nin, a.fee_exempt,
                to_char(a.paid_until, 'YYYY-MM-DD') AS paid_until, a.removed_at,
                ${verifiedByMakaugSql('a')} AS verified_by_makaug
           FROM agents a WHERE a.id = $1`,
        [inserted.id]
      )).rows[0] || inserted;
      return res.status(201).json({
        ok: true,
        data: {
          ...saved,
          payment: paymentState(saved),
          id_still_needed: idStillNeeded(saved),
          welcome: { sent: false, event: 'agent_added' }
        }
      });
    } catch (error) {
      if (error?.message) error.message = redactPhones(error.message);
      return next(error);
    }
  });

  // Take a listing down, mark it sold / let, or put it back — always reversible.
  router.post('/agent-manager/listings/:propertyId/state', async (req, res, next) => {
    const client = await db.getClient();
    try {
      if (!UUID_RE.test(String(req.params.propertyId))) return badId(res, 'listing');
      const action = String(req.body?.action || '');
      const spec = LISTING_ACTIONS[action];
      if (!spec) return res.status(400).json({ ok: false, error: 'Unknown action' });
      const reason = cleanText(req.body?.reason || '').slice(0, 300) || null;
      await client.query('BEGIN');
      const row = (await client.query(
        `SELECT id, agent_id, status, availability_status, extra_fields->>'agent_manager_previous_status' AS previous_status
           FROM properties WHERE id = $1 FOR UPDATE`, [req.params.propertyId])).rows[0];
      if (!row) { await client.query('ROLLBACK'); return res.status(404).json({ ok: false, error: 'Listing not found' }); }
      if (row.status === 'deleted') { await client.query('ROLLBACK'); return res.status(409).json({ ok: false, error: 'This listing was deleted and cannot be changed here' }); }
      let nextStatus;
      let rememberPrevious;
      if (action === 'put_back') {
        if (!['hidden', 'sold', 'archived'].includes(row.status)) {
          await client.query('ROLLBACK');
          return res.status(409).json({ ok: false, error: 'This listing is not taken down or sold' });
        }
        nextStatus = RESTORABLE_STATUSES.has(row.previous_status) ? row.previous_status : 'approved';
        rememberPrevious = null;
      } else {
        if (row.status === spec.status && (!spec.availability || row.availability_status === spec.availability)) {
          await client.query('ROLLBACK');
          return res.status(409).json({ ok: false, error: 'The listing is already in that state' });
        }
        nextStatus = spec.status;
        // Keep the status it had before the first staff action, so "Put back" restores that.
        rememberPrevious = ['hidden', 'sold', 'archived'].includes(row.status) ? (row.previous_status || 'approved') : row.status;
      }
      const at = new Date().toISOString();
      await client.query(
        `UPDATE properties
            SET status = $2,
                availability_status = COALESCE($3, availability_status),
                sold_at = CASE WHEN $2 = 'sold' THEN COALESCE(sold_at, NOW()) WHEN $4 = 'put_back' THEN NULL ELSE sold_at END,
                extra_fields = (COALESCE(extra_fields, '{}'::jsonb) - 'agent_manager_previous_status')
                  || CASE WHEN $5::text IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('agent_manager_previous_status', $5::text) END
                  || jsonb_build_object('agent_manager_last_action', $4::text, 'agent_manager_last_action_at', $6::text),
                updated_at = NOW()
          WHERE id = $1`,
        [row.id, nextStatus, spec.availability, action, rememberPrevious, at]
      );
      const actor = await actorOf(req);
      await client.query(
        `INSERT INTO property_moderation_events (property_id, actor_id, action, status_from, status_to, reason, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [row.id, actor.id, `agent_manager_${action}`, row.status, nextStatus, reason || spec.label, `By ${actor.label}`]
      );
      await client.query('COMMIT');
      await writeAudit(`admin_agent_listing_${action}`, {
        agent_id: row.agent_id, property_id: row.id, by: actor.label, status_from: row.status, status_to: nextStatus,
        availability_to: spec.availability, reason
      }, actor.id);
      onListingsChanged(`agent_manager_${action}`);
      return res.json({ ok: true, data: { id: row.id, status: nextStatus, previous_status: row.status } });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      return next(error);
    } finally {
      client.release();
    }
  });

  // King → Agents → Manage → Edit (Arthur, 13 Nov 2026: "when I click manage
  // I want to be able to edit the listing, e.g. change the title"). It goes
  // through the same save as staff Preview & edit (routes/staff.js
  // updateStaffEditableListing): a live listing stays live, a typed title or
  // description becomes the public one, and the moderation event keeps the
  // before/after values. The admin audit log records who changed what.
  const LISTING_EDIT_FIELDS = ['title', 'description', 'price', 'price_period', 'listing_type', 'property_type',
    'transaction_type', 'area', 'district', 'city', 'bedrooms', 'bathrooms', 'land_size_value', 'land_size_unit'];
  router.patch('/agent-manager/listings/:propertyId', async (req, res, next) => {
    try {
      if (!UUID_RE.test(String(req.params.propertyId))) return badId(res, 'listing');
      const body = coerceBody(req.body) || {};
      const row = (await db.query(
        `SELECT id, agent_id, status, listing_type, property_type, moderation_stage, area FROM properties WHERE id = $1`,
        [req.params.propertyId]
      )).rows[0];
      if (!row) return res.status(404).json({ ok: false, error: 'Listing not found' });
      if (row.status === 'deleted') return res.status(409).json({ ok: false, error: 'This listing was deleted and cannot be changed here' });
      const listingPatch = {};
      LISTING_EDIT_FIELDS.forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(body, key)) listingPatch[key] = body[key];
      });
      if (!Object.keys(listingPatch).length) return res.status(400).json({ ok: false, error: 'Nothing to change' });
      // The neighbourhood kept from the review won over a new area typed here:
      // the save said "area" had changed and the old place stayed (30 Dec
      // 2026, "Buwanga" on land saved as Buvuma Islands). A new area is the place.
      if (cleanText(listingPatch.area) && cleanText(listingPatch.area).toLowerCase() !== cleanText(row.area).toLowerCase()) {
        listingPatch.neighborhood = listingPatch.area;
      }
      if (Object.prototype.hasOwnProperty.call(listingPatch, 'title') && !cleanText(listingPatch.title)) {
        return res.status(400).json({ ok: false, error: 'The title cannot be empty' });
      }
      const { listingCarriesBedrooms } = require('../services/publicListingCopy');
      const nextType = {
        listing_type: listingPatch.listing_type || row.listing_type,
        property_type: Object.prototype.hasOwnProperty.call(listingPatch, 'property_type') ? listingPatch.property_type : row.property_type
      };
      if (Number(listingPatch.bedrooms) > 0 && !listingCarriesBedrooms(nextType)) {
        return res.status(400).json({ ok: false, code: 'bedrooms_on_non_residential', error: 'Land, plots, offices, shops and warehouses have no bedrooms. Clear Bedrooms, or change the type.' });
      }
      const actor = await actorOf(req);
      if (!req.userAuth?.id && !req.staffAuth?.userId && req.adminAuth?.userId) req.userAuth = { id: req.adminAuth.userId };
      const { updateStaffEditableListing } = require('./staff');
      const saved = await updateStaffEditableListing(req, row.id, listingPatch, {
        checklist: {},
        stage: row.moderation_stage || 'in_review'
      });
      const changed = saved.changed_fields || [];
      if (changed.length) {
        await writeAudit('admin_agent_listing_edited', {
          agent_id: row.agent_id, property_id: row.id, by: actor.label, changed_fields: changed, status_kept: row.status
        }, actor.id);
        try { require('./properties').clearPublicPropertiesCache('agent_manager_listing_edited'); } catch (_) { /* best effort */ }
        onListingsChanged('agent_manager_listing_edited');
      }
      return res.json({ ok: true, data: { id: row.id, status: row.status, changed_fields: changed } });
    } catch (error) {
      if (error.status) {
        return res.status(error.status).json({ ok: false, error: error.message, details: error.details || undefined, saved_fields: error.saved_fields || undefined });
      }
      return next(error);
    }
  });

  // King → Agents → Manage → Edit → "Improve with AI": a draft description
  // from the listing's fields (and any unsaved edits in the form). Nothing is
  // saved here; staff review the draft in the textarea and press Save.
  router.post('/agent-manager/listings/:propertyId/improve-description', async (req, res, next) => {
    try {
      if (!UUID_RE.test(String(req.params.propertyId))) return badId(res, 'listing');
      const body = coerceBody(req.body) || {};
      const row = (await db.query(
        `SELECT id, agent_id, title, description, price, price_period, listing_type, property_type, transaction_type,
                area, district, extra_fields->>'city' AS city, bedrooms, bathrooms, land_size_value, land_size_unit
           FROM properties WHERE id = $1`,
        [req.params.propertyId]
      )).rows[0];
      if (!row) return res.status(404).json({ ok: false, error: 'Listing not found' });
      const listing = { ...row };
      LISTING_EDIT_FIELDS.forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined) listing[key] = body[key];
      });
      const { improveListingDescription } = require('../services/listingDescriptionAi');
      const draft = await improveListingDescription(listing);
      const actor = await actorOf(req);
      await writeAudit('admin_agent_listing_description_ai_draft', {
        agent_id: row.agent_id, property_id: row.id, by: actor.label, model: draft.model, saved: false
      }, actor.id);
      return res.json({ ok: true, data: { id: row.id, description: draft.description, model: draft.model } });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
      return next(error);
    }
  });

  // Move a listing to another agent, or on/off Featured Properties (Arthur,
  // 6 Dec 2026: the old "Move to…" list only had other agents from the
  // currently filtered table, and Featured was missing). Featured uses the
  // same extra_fields.featured flag as King → Live & featured, and is pinned
  // so the daily rotation does not take it off.
  router.post('/agent-manager/listings/:propertyId/move', async (req, res, next) => {
    if (!UUID_RE.test(String(req.params.propertyId))) return badId(res, 'listing');
    const destination = cleanText(req.body?.destination || req.body?.agent_id);
    const featuredMove = destination === 'featured' || destination === 'unfeatured';
    if (!destination || (!featuredMove && !UUID_RE.test(destination))) {
      return res.status(400).json({ ok: false, error: 'Choose the agent or Featured Properties' });
    }
    const client = await db.getClient();
    try {
      await client.query('BEGIN');
      const row = (await client.query(
        `SELECT id, agent_id, status, lister_name, title,
                (COALESCE(extra_fields->>'featured', 'false') IN ('true', '1', 'yes')) AS featured
           FROM properties WHERE id = $1 FOR UPDATE`,
        [req.params.propertyId]
      )).rows[0];
      if (!row) { await client.query('ROLLBACK'); return res.status(404).json({ ok: false, error: 'Listing not found' }); }
      const actor = await actorOf(req);

      if (featuredMove) {
        const want = destination === 'featured';
        if (want && !['approved', 'live', 'published'].includes(String(row.status || '').toLowerCase())) {
          await client.query('ROLLBACK');
          return res.status(409).json({ ok: false, error: 'This listing is not live, so it cannot appear in Featured Properties. Approve it first.' });
        }
        if (Boolean(row.featured) === want) {
          await client.query('ROLLBACK');
          return res.status(409).json({ ok: false, error: want ? 'This listing is already in Featured Properties' : 'This listing is not in Featured Properties' });
        }
        const extra = want
          ? { featured: true, featured_at: new Date().toISOString(), featured_by: actor.id || actor.label, featured_pinned: true }
          : { featured: false, featured_removed_at: new Date().toISOString(), featured_removed_by: actor.id || actor.label, featured_pinned: false };
        await client.query(
          `UPDATE properties
              SET extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $2::jsonb, updated_at = NOW()
            WHERE id = $1`,
          [row.id, JSON.stringify(extra)]
        );
        await client.query(
          `INSERT INTO property_moderation_events (property_id, actor_id, action, status_from, status_to, reason, notes)
           VALUES ($1, $2, $3, $4, $4, $5, $6)`,
          [row.id, actor.id, want ? 'agent_manager_featured' : 'agent_manager_unfeatured', row.status,
            want ? 'Added to Featured Properties.' : 'Taken off Featured Properties.',
            `By ${actor.label}`]
        );
        await client.query('COMMIT');
        const details = { agent_id: row.agent_id, property_id: row.id, destination, featured: want, by: actor.label, reason: want ? 'Added to Featured Properties' : 'Taken off Featured Properties' };
        await writeAudit(want ? 'admin_agent_listing_featured' : 'admin_agent_listing_unfeatured', details, actor.id);
        try { require('./properties').clearPublicPropertiesCache('agent_manager_featured'); } catch (_) { /* best effort */ }
        onListingsChanged('agent_manager_featured');
        return res.json({ ok: true, data: { id: row.id, destination, featured: want, message: want ? 'Added to Featured Properties.' : 'Taken off Featured Properties.' } });
      }

      const toId = destination;
      if (String(row.agent_id) === toId) { await client.query('ROLLBACK'); return res.status(409).json({ ok: false, error: 'The listing is already with that agent' }); }
      const target = (await client.query('SELECT id, full_name, removed_at FROM agents WHERE id = $1', [toId])).rows[0];
      if (!target) { await client.query('ROLLBACK'); return res.status(404).json({ ok: false, error: 'Agent not found' }); }
      if (target.removed_at) { await client.query('ROLLBACK'); return res.status(409).json({ ok: false, error: 'That agent has been removed. Restore them first.' }); }
      await client.query(
        `UPDATE properties SET agent_id = $2, lister_type = 'agent', lister_name = $3, updated_at = NOW() WHERE id = $1`,
        [row.id, target.id, target.full_name]
      );
      await client.query(
        `INSERT INTO property_moderation_events (property_id, actor_id, action, status_from, status_to, reason, notes)
         VALUES ($1, $2, 'agent_manager_move', $3, $3, $4, $5)`,
        [row.id, actor.id, row.status, `Moved to ${target.full_name}`, `From agent ${row.agent_id || 'none'} (${row.lister_name || ''}) by ${actor.label}`]
      );
      await client.query('COMMIT');
      const details = { property_id: row.id, from_agent_id: row.agent_id, to_agent_id: target.id, to_agent_name: target.full_name, by: actor.label, reason: `Moved to ${target.full_name}` };
      await writeAudit('admin_agent_listing_moved', { ...details, agent_id: row.agent_id }, actor.id);
      await writeAudit('admin_agent_listing_received', { ...details, agent_id: target.id }, actor.id);
      try { require('./properties').clearPublicPropertiesCache('agent_manager_move'); } catch (_) { /* best effort */ }
      onListingsChanged('agent_manager_move');
      return res.json({ ok: true, data: { id: row.id, from_agent_id: row.agent_id, to_agent_id: target.id, to_agent_name: target.full_name, destination: toId, message: `Moved to ${target.full_name}.` } });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      return next(error);
    } finally {
      client.release();
    }
  });
}

module.exports = { isStaffViewer, maskPhonesDeep, maskPhoneTail, PHONE_REVEAL_SECONDS, agentMoney, agentMoneyTotals, HAS_ID_DOCUMENT_SQL, LIVE_ID_FRONT_SQL, registerAgentManagerRoutes, paymentState, paymentTracker, idStillNeeded, approvedAnyway, kampalaDay, maskNin, maskPhone, LISTING_ACTIONS };
