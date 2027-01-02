'use strict';

/**
 * Weekly agent retention calling workflow (Option A, approved 2 Jan 2027).
 *
 * Every approved, not-removed agent is due one retention call per Monday–Sunday
 * Kampala week. Nobody can be skipped. Callers see what is missing on the
 * agent's profile, go through their live listings as a photo-tile grid (capped
 * at 30 per call for large agents, rotating oldest-checked / oldest-updated
 * first), confirm every required listing as Still available or Remove (Sold or
 * Other + required note, immediately unpublished and reversible), and log the
 * call outcome.
 *
 * Privacy: never returns identity_document_url or nin; only boolean missing_id.
 */

const db = require('../config/database');
const logger = require('../config/logger');
const { isFortune } = require('../utils/leaveFortuneAlone');
const { phoneKey9 } = require('../utils/ugPhone');
const i18n = require('./callingRetentionI18n');

const TASK_KEY = 'retention_weekly';
const TZ = 'Africa/Kampala';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_OUTCOMES = Object.freeze(['reached', 'no_answer', 'call_back', 'wrong_number', 'do_not_contact']);
const REQUEUE_OUTCOMES = new Set(['no_answer', 'call_back']);
const FLAG_OUTCOMES = new Set(['wrong_number', 'do_not_contact']);
const DEFAULT_SETTINGS = Object.freeze({
  frequency: 'weekly',
  week_start_dow: 1,
  max_listings_per_call: 30,
  lock_ttl_minutes: 15
});

const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status }, extra);
const cleanKey = (v) => String(v || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 40);
const kampalaDay = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now);

function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Pure: Monday (YYYY-MM-DD) of the Kampala week containing `day`. */
function mondayOf(day) {
  const d = new Date(`${day}T00:00:00Z`);
  const dow = d.getUTCDay();
  return addDays(day, dow === 0 ? -6 : 1 - dow);
}

/** Pure: Mon–Sun bounds in Africa/Kampala (+03:00). */
function weekRange(weekStart = '', now = new Date()) {
  const ws = /^\d{4}-\d{2}-\d{2}$/.test(String(weekStart || '')) ? mondayOf(String(weekStart)) : mondayOf(kampalaDay(now));
  const we = addDays(ws, 6);
  return {
    week_start: ws,
    week_end: we,
    from: `${ws}T00:00:00+03:00`,
    to: `${addDays(ws, 7)}T00:00:00+03:00`
  };
}

function maskPhoneLast3(phone = '') {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  return `•••${digits.slice(-3)}`;
}

/**
 * Pure: pick the required live listings batch for this call.
 * Live listings are already sorted oldest-checked first (NULLS FIRST),
 * then oldest-updated, then oldest-created. Agents with <= cap confirm all.
 */
function selectRequiredBatch(liveListings = [], alreadyCheckedIds = new Set(), cap = 30) {
  const limit = Math.max(1, Number(cap) || 30);
  const picked = [];
  const seen = new Set();
  for (const p of liveListings) {
    const id = String(p.id);
    if (alreadyCheckedIds.has(id) && !seen.has(id)) {
      picked.push(id);
      seen.add(id);
    }
  }
  for (const p of liveListings) {
    if (picked.length >= limit) break;
    const id = String(p.id);
    if (!seen.has(id)) {
      picked.push(id);
      seen.add(id);
    }
  }
  return new Set(picked);
}

/** Pure: compute missing items summary for an agent. */
function computeMissing(agent = {}, liveNoPhotos = 0) {
  const missing_id = !agent.has_id;
  const missing_bio = !agent.has_bio;
  const missing_photo = !agent.has_photo;
  const live_no_photos = Number(liveNoPhotos || 0);
  const count = (missing_id ? 1 : 0) + (missing_bio ? 1 : 0) + (missing_photo ? 1 : 0) + (live_no_photos > 0 ? 1 : 0);
  return { missing_id, missing_bio, missing_photo, live_no_photos, count };
}

/** Pure: sort queue items (not done first, not tried today first, least recently called first). */
function sortQueue(items = [], today = '') {
  const rankState = (x) => (x.state === 'done' ? 2 : (x.tried_today ? 1 : 0));
  return [...items].sort((a, b) => {
    const r = rankState(a) - rankState(b);
    if (r !== 0) return r;
    const ta = a.last_ever_call_at ? new Date(a.last_ever_call_at).getTime() : -1;
    const tb = b.last_ever_call_at ? new Date(b.last_ever_call_at).getTime() : -1;
    if (ta !== tb) return ta - tb;
    return Number(b.live_count || 0) - Number(a.live_count || 0) || String(a.full_name || '').localeCompare(String(b.full_name || ''));
  });
}

function clearCachesBestEffort(reason) {
  try { require('../routes/properties').clearPublicPropertiesCache(reason); } catch (_) { /* best effort */ }
  try { require('./publicInventoryMetricsService').invalidatePublicInventoryMetricsCache(reason); } catch (_) { /* best effort */ }
  try {
    const staffRouter = require('../routes/staff');
    if (typeof staffRouter.clearStaffFastDashboardCache === 'function') staffRouter.clearStaffFastDashboardCache();
  } catch (_) { /* best effort */ }
}

async function rows(sql, params = [], client = db) {
  const r = await client.query(sql, params);
  return r.rows || [];
}

// ---------------------------------------------------------------- settings --

async function getSettings() {
  try {
    const r = await rows('SELECT frequency, week_start_dow, max_listings_per_call, lock_ttl_minutes, updated_at, updated_by FROM retention_settings WHERE id = $1', ['default']);
    if (r[0]) return { ...DEFAULT_SETTINGS, ...r[0] };
  } catch (_) { /* table not migrated yet */ }
  return { ...DEFAULT_SETTINGS };
}

async function updateSettings({ frequency, max_listings_per_call, lock_ttl_minutes, by = 'king' } = {}) {
  const cur = await getSettings();
  const freq = ['weekly', 'daily', 'biweekly'].includes(String(frequency || '')) ? String(frequency) : cur.frequency;
  const maxL = max_listings_per_call != null ? Math.max(1, Math.min(500, Number(max_listings_per_call) || 30)) : cur.max_listings_per_call;
  const ttl = lock_ttl_minutes != null ? Math.max(1, Math.min(120, Number(lock_ttl_minutes) || 15)) : cur.lock_ttl_minutes;
  const r = await rows(
    `INSERT INTO retention_settings (id, frequency, week_start_dow, max_listings_per_call, lock_ttl_minutes, updated_at, updated_by)
     VALUES ('default', $1, 1, $2, $3, NOW(), $4)
     ON CONFLICT (id) DO UPDATE SET frequency = EXCLUDED.frequency, max_listings_per_call = EXCLUDED.max_listings_per_call,
       lock_ttl_minutes = EXCLUDED.lock_ttl_minutes, updated_at = NOW(), updated_by = EXCLUDED.updated_by
     RETURNING frequency, week_start_dow, max_listings_per_call, lock_ttl_minutes, updated_at, updated_by`,
    [freq, maxL, ttl, String(by || 'king').slice(0, 120)]
  );
  return r[0] || cur;
}

// ------------------------------------------------------------- week sync --

async function ensureWeekSynced(weekStart, { now = new Date() } = {}) {
  const approved = await rows(
    `SELECT id, full_name, COALESCE(NULLIF(phone, ''), whatsapp) AS phone
       FROM agents
      WHERE status = 'approved' AND removed_at IS NULL`
  );
  const eligible = approved.filter((a) => !isFortune(a));
  if (!eligible.length) return 0;
  await db.query(
    `INSERT INTO retention_week_agents (week_start, agent_id)
     SELECT $1::date, x.id FROM UNNEST($2::uuid[]) AS x(id)
     ON CONFLICT (week_start, agent_id) DO NOTHING`,
    [weekStart, eligible.map((a) => a.id)]
  );
  return eligible.length;
}

async function releaseExpiredLocks(weekStart, ttlMinutes, now = new Date()) {
  await db.query(
    `UPDATE retention_week_agents
        SET locked_by = NULL, locked_session_id = NULL, locked_at = NULL, updated_at = NOW()
      WHERE week_start = $1::date AND locked_by IS NOT NULL
        AND locked_at < $2::timestamptz - make_interval(mins => $3::int)`,
    [weekStart, now, Math.max(1, Number(ttlMinutes) || 15)]
  );
}

// ------------------------------------------------------------------ queue --

async function getQueue({ weekStart = '', personKey = '', now = new Date() } = {}) {
  const w = weekRange(weekStart, now);
  const cfg = await getSettings();
  await ensureWeekSynced(w.week_start, { now });
  await releaseExpiredLocks(w.week_start, cfg.lock_ttl_minutes, now);
  const today = kampalaDay(now);
  const me = cleanKey(personKey);

  const list = await rows(
    `WITH links AS (
       SELECT p.id, p.agent_id AS aid, p.status FROM properties p WHERE p.agent_id IS NOT NULL
       UNION
       SELECT p.id, (p.extra_fields->>'broker_agent_id')::uuid, p.status FROM properties p
        WHERE COALESCE(p.extra_fields->>'broker_agent_id', '') ~* '^[0-9a-f-]{36}$'
     ), prop_stats AS (
       SELECT l.aid,
              COUNT(*) FILTER (WHERE l.status = 'approved')::int AS live_count,
              COUNT(*)::int AS all_count,
              COUNT(*) FILTER (WHERE l.status = 'approved' AND NOT EXISTS (SELECT 1 FROM property_images i WHERE i.property_id = l.id))::int AS live_no_photos
         FROM links l GROUP BY l.aid
     ), last_calls AS (
       SELECT agent_id, MAX(COALESCE(wrapped_at, shown_at)) AS last_ever_call_at
         FROM call_attempts
        WHERE agent_id IS NOT NULL AND status = 'done'
        GROUP BY agent_id
     )
     SELECT r.agent_id::text AS agent_id, r.state, r.attempts, r.last_attempt_at, r.last_outcome,
            r.done_at, r.done_by, r.flagged_for_king, r.flag_reason,
            r.locked_by, r.locked_at,
            a.full_name, a.company_name, a.profile_photo_url, a.makaug_agent_number,
            COALESCE(NULLIF(a.phone, ''), a.whatsapp) AS phone,
            (NULLIF(a.identity_document_url, '') IS NOT NULL) AS has_id,
            (NULLIF(a.bio, '') IS NOT NULL) AS has_bio,
            (NULLIF(a.profile_photo_url, '') IS NOT NULL) AS has_photo,
            COALESCE(ps.live_count, 0) AS live_count,
            COALESCE(ps.all_count, 0) AS all_count,
            COALESCE(ps.live_no_photos, 0) AS live_no_photos,
            lc.last_ever_call_at
       FROM retention_week_agents r
       JOIN agents a ON a.id = r.agent_id
       LEFT JOIN prop_stats ps ON ps.aid = a.id
       LEFT JOIN last_calls lc ON lc.agent_id = a.id
      WHERE r.week_start = $1::date AND a.status = 'approved' AND a.removed_at IS NULL`,
    [w.week_start]
  );

  const items = sortQueue(
    list.filter((a) => !isFortune(a)).map((a) => {
      const missing = computeMissing(a, a.live_no_photos);
      const triedToday = Boolean(a.last_attempt_at && kampalaDay(new Date(a.last_attempt_at)) === today);
      return {
        agent_id: a.agent_id,
        full_name: a.full_name || 'Agent',
        company_name: a.company_name || '',
        agent_number: a.makaug_agent_number || '',
        profile_photo_url: a.profile_photo_url || '',
        phone_masked: maskPhoneLast3(a.phone),
        state: a.state,
        attempts: Number(a.attempts || 0),
        last_attempt_at: a.last_attempt_at || null,
        last_outcome: a.last_outcome || null,
        last_ever_call_at: a.last_ever_call_at || null,
        tried_today: triedToday,
        done_at: a.done_at || null,
        done_by: a.done_by || null,
        flagged_for_king: Boolean(a.flagged_for_king),
        flag_reason: a.flag_reason || null,
        locked_by: a.locked_by || null,
        locked_by_me: Boolean(me && a.locked_by && cleanKey(a.locked_by) === me),
        live_count: Number(a.live_count || 0),
        all_count: Number(a.all_count || 0),
        missing
      };
    }),
    today
  );

  const doneCount = items.filter((x) => x.state === 'done').length;
  const notCalledCount = items.filter((x) => x.state === 'not_called').length;
  const calledNotDoneCount = items.filter((x) => x.state === 'called_not_done').length;
  const flaggedCount = items.filter((x) => x.flagged_for_king).length;

  return {
    week_start: w.week_start,
    week_end: w.week_end,
    settings: cfg,
    coverage: {
      total: items.length,
      done: doneCount,
      not_called: notCalledCount,
      called_not_done: calledNotDoneCount,
      remaining: items.length - doneCount,
      flagged: flaggedCount,
      pct: items.length ? Math.round((100 * doneCount) / items.length) : 100
    },
    items
  };
}

// ------------------------------------------------------------ open & lock --

async function loadAgentListingsWithChecks(agentId, attemptId, cap = 30) {
  const props = await rows(
    `WITH links AS (
       SELECT p.id FROM properties p WHERE p.agent_id = $1::uuid
       UNION
       SELECT p.id FROM properties p WHERE p.extra_fields->>'broker_agent_id' = $1::text
     ), latest_prev_check AS (
       SELECT property_id, MAX(checked_at) AS prev_checked_at
         FROM retention_listing_checks
        WHERE agent_id = $1::uuid AND ($2::uuid IS NULL OR attempt_id <> $2::uuid)
        GROUP BY property_id
     )
     SELECT p.id::text AS id, p.inquiry_reference AS ref, p.title, p.area, p.district,
            p.price, p.price_currency, p.price_period, p.price_on_application,
            p.listing_type, p.status, p.created_at, p.updated_at, p.views_count,
            lpc.prev_checked_at,
            (SELECT i.url FROM property_images i WHERE i.property_id = p.id ORDER BY i.is_primary DESC, i.sort_order ASC, i.created_at ASC LIMIT 1) AS thumb_url,
            (SELECT COUNT(*)::int FROM property_images i WHERE i.property_id = p.id) AS photo_count
       FROM properties p
       JOIN links l ON l.id = p.id
       LEFT JOIN latest_prev_check lpc ON lpc.property_id = p.id
      WHERE p.status IN ('approved', 'pending', 'rejected', 'hidden')
      ORDER BY (CASE WHEN p.status = 'approved' THEN 0 WHEN p.status = 'pending' THEN 1 WHEN p.status = 'rejected' THEN 2 ELSE 3 END),
               lpc.prev_checked_at ASC NULLS FIRST,
               p.updated_at ASC NULLS FIRST,
               p.created_at ASC`,
    [agentId, attemptId || null]
  );

  const checks = attemptId
    ? await rows(
      'SELECT property_id::text AS property_id, result, note, checked_at FROM retention_listing_checks WHERE attempt_id = $1::uuid',
      [attemptId]
    )
    : [];
  const removals = attemptId
    ? await rows(
      'SELECT id::text AS id, property_id::text AS property_id, reason, note, removed_at, restored_at FROM retention_listing_removals WHERE attempt_id = $1::uuid AND restored_at IS NULL',
      [attemptId]
    )
    : [];

  const checkByProp = new Map(checks.map((c) => [c.property_id, c]));
  const remByProp = new Map(removals.map((r) => [r.property_id, r]));

  // Live listings PLUS any listing removed during this attempt (now status='hidden' with an active removal)
  const liveAndRemovedThisCall = props.filter((p) => p.status === 'approved' || remByProp.has(p.id));
  const alreadyCheckedIds = new Set(checks.map((c) => c.property_id));
  const requiredSet = selectRequiredBatch(liveAndRemovedThisCall, alreadyCheckedIds, cap);

  const liveTotal = liveAndRemovedThisCall.length;
  const liveNoPhotos = props.filter((p) => p.status === 'approved' && Number(p.photo_count || 0) === 0).length;
  const pendingCount = props.filter((p) => p.status === 'pending').length;
  const rejectedCount = props.filter((p) => p.status === 'rejected').length;

  const formatted = props
    .filter((p) => p.status !== 'hidden' || remByProp.has(p.id))
    .map((p) => {
      const ck = checkByProp.get(p.id) || null;
      const rm = remByProp.get(p.id) || null;
      const required = requiredSet.has(p.id);
      return {
        id: p.id,
        ref: p.ref || '',
        title: String(p.title || '').replace(/\*+/g, '').slice(0, 120),
        area: p.area || '',
        district: p.district || '',
        price: p.price != null ? Number(p.price) : null,
        price_currency: p.price_currency || 'UGX',
        price_period: p.price_period || 'once',
        price_on_application: Boolean(p.price_on_application),
        listing_type: p.listing_type || '',
        status: rm ? 'removed_this_call' : p.status,
        created_at: p.created_at,
        updated_at: p.updated_at,
        views_count: Number(p.views_count || 0),
        thumb_url: p.thumb_url || '',
        photo_count: Number(p.photo_count || 0),
        required,
        check: ck ? { result: ck.result, note: ck.note || '', checked_at: ck.checked_at } : null,
        removal_id: rm ? rm.id : null
      };
    });

  // Order for display: required batch first (preserving oldest-checked/oldest-updated order),
  // then remaining live listings (for big agents), then pending/rejected.
  formatted.sort((a, b) => {
    const ra = a.required ? 0 : (a.status === 'approved' ? 1 : 2);
    const rb = b.required ? 0 : (b.status === 'approved' ? 1 : 2);
    return ra - rb;
  });

  const confirmedCount = [...requiredSet].filter((id) => checkByProp.has(id)).length;
  const requiredCount = requiredSet.size;

  return {
    listings: formatted,
    counts: {
      total_all: formatted.length,
      total_live: liveTotal,
      pending: pendingCount,
      rejected: rejectedCount,
      live_no_photos: liveNoPhotos
    },
    batch: {
      required_count: requiredCount,
      confirmed_count: confirmedCount,
      remaining_count: Math.max(0, requiredCount - confirmedCount),
      can_complete: confirmedCount >= requiredCount,
      total_live: liveTotal,
      cap: Number(cap || 30),
      is_capped: liveTotal > Number(cap || 30)
    }
  };
}

async function openAgent(agentId, { personKey = '', sessionId = '', actorAccount = '', actorUserId = '', isKing = false, weekStart = '', now = new Date() } = {}) {
  if (!UUID_RE.test(String(agentId || ''))) throw httpError(400, 'Invalid agent id.');
  const pk = cleanKey(personKey);
  if (!pk) throw httpError(400, 'Caller person_key is required.');
  const w = weekRange(weekStart, now);
  const cfg = await getSettings();
  await ensureWeekSynced(w.week_start, { now });
  await releaseExpiredLocks(w.week_start, cfg.lock_ttl_minutes, now);

  const agRows = await rows(
    `SELECT id::text AS id, full_name, company_name, makaug_agent_number,
            COALESCE(NULLIF(phone, ''), whatsapp) AS phone,
            profile_photo_url, created_at, fee_exempt, paid_until,
            (NULLIF(identity_document_url, '') IS NOT NULL) AS has_id,
            (NULLIF(bio, '') IS NOT NULL) AS has_bio,
            (NULLIF(profile_photo_url, '') IS NOT NULL) AS has_photo
       FROM agents
      WHERE id = $1::uuid AND status = 'approved' AND removed_at IS NULL`,
    [agentId]
  );
  const ag = agRows[0];
  if (!ag || isFortune(ag)) throw httpError(404, 'Approved agent not found.');

  // Atomic lock acquisition: only succeed if unlocked, locked by me, or expired.
  const locked = await rows(
    `UPDATE retention_week_agents
        SET locked_by = $3, locked_session_id = $4::uuid, locked_at = $5::timestamptz, updated_at = NOW()
      WHERE week_start = $1::date AND agent_id = $2::uuid
        AND (locked_by IS NULL OR locked_by = $3 OR locked_at < $5::timestamptz - make_interval(mins => $6::int))
      RETURNING week_start, agent_id::text, state, attempts, last_attempt_at, last_outcome, done_at, done_by, flagged_for_king, flag_reason`,
    [w.week_start, agentId, pk, UUID_RE.test(sessionId) ? sessionId : null, now, cfg.lock_ttl_minutes]
  );
  if (!locked.length) {
    const cur = (await rows('SELECT locked_by, locked_at FROM retention_week_agents WHERE week_start = $1::date AND agent_id = $2::uuid', [w.week_start, agentId]))[0];
    throw httpError(409, `This agent is already on screen with ${cur?.locked_by || 'another caller'}.`, {
      code: 'agent_locked',
      data: { locked_by: cur?.locked_by || null }
    });
  }

  // Release any other agent locks held by this caller this week.
  await db.query(
    `UPDATE retention_week_agents
        SET locked_by = NULL, locked_session_id = NULL, locked_at = NULL, updated_at = NOW()
      WHERE week_start = $1::date AND agent_id <> $2::uuid AND locked_by = $3`,
    [w.week_start, agentId, pk]
  );

  // Resume an open retention attempt for this caller+agent in this week, or create a new one.
  let attempt = (await rows(
    `SELECT id::text AS id, session_id::text AS session_id, person_key, agent_id::text AS agent_id, status, shown_at, tapped_at
       FROM call_attempts
      WHERE task_key = $1 AND agent_id = $2::uuid AND person_key = $3 AND status = 'shown'
        AND shown_at >= $4::timestamptz
      ORDER BY shown_at DESC LIMIT 1`,
    [TASK_KEY, agentId, pk, w.from]
  ))[0];

  if (!attempt) {
    const pk9 = phoneKey9(ag.phone) || String(ag.phone || '').replace(/\D/g, '').slice(-9) || '000000000';
    attempt = (await rows(
      `INSERT INTO call_attempts (session_id, person_key, task_key, phone, phone_key, full_name, source_kind, source_label, reason, agent_id, status, shown_at, actor_account, actor_user_id)
       VALUES ($1::uuid, $2, $3, $4, $5, $6, 'agent', 'Weekly retention', 'Weekly retention call', $7::uuid, 'shown', $8::timestamptz, $9, $10)
       RETURNING id::text AS id, session_id::text AS session_id, person_key, agent_id::text AS agent_id, status, shown_at, tapped_at`,
      [UUID_RE.test(sessionId) ? sessionId : null, pk, TASK_KEY, ag.phone || '', pk9, ag.full_name || 'Agent', agentId, now, String(actorAccount || '').slice(0, 120), String(actorUserId || '').slice(0, 120)]
    ))[0];
  }

  const data = await loadAgentListingsWithChecks(agentId, attempt.id, cfg.max_listings_per_call);
  const missing = computeMissing(ag, data.counts.live_no_photos);

  return {
    week_start: w.week_start,
    week_end: w.week_end,
    attempt,
    week_row: locked[0],
    agent: {
      id: ag.id,
      full_name: ag.full_name || 'Agent',
      company_name: ag.company_name || '',
      agent_number: ag.makaug_agent_number || '',
      phone: ag.phone || '',
      phone_masked: maskPhoneLast3(ag.phone),
      profile_photo_url: ag.profile_photo_url || '',
      created_at: ag.created_at,
      fee_exempt: Boolean(ag.fee_exempt),
      paid_until: ag.paid_until || null
    },
    missing,
    counts: data.counts,
    batch: data.batch,
    listings: data.listings
  };
}

async function releaseAgent(agentId, { personKey = '', isKing = false, weekStart = '', now = new Date() } = {}) {
  if (!UUID_RE.test(String(agentId || ''))) throw httpError(400, 'Invalid agent id.');
  const w = weekRange(weekStart, now);
  const pk = cleanKey(personKey);
  await db.query(
    `UPDATE retention_week_agents
        SET locked_by = NULL, locked_session_id = NULL, locked_at = NULL, updated_at = NOW()
      WHERE week_start = $1::date AND agent_id = $2::uuid AND ($3::boolean OR locked_by = $4)`,
    [w.week_start, agentId, Boolean(isKing), pk]
  );
  return { released: true };
}

async function propertyPhotos(propertyId) {
  if (!UUID_RE.test(String(propertyId || ''))) throw httpError(400, 'Invalid property id.');
  const prop = (await rows('SELECT id::text AS id, title, inquiry_reference AS ref, area, price, price_currency, price_period FROM properties WHERE id = $1::uuid', [propertyId]))[0];
  if (!prop) throw httpError(404, 'Property not found.');
  const photos = await rows(
    'SELECT id::text AS id, url, is_primary, sort_order, room_label FROM property_images WHERE property_id = $1::uuid ORDER BY is_primary DESC, sort_order ASC, created_at ASC',
    [propertyId]
  );
  return { property: prop, photos };
}

// ------------------------------------------------ check / remove / undo --

async function loadOpenAttempt(attemptId, { personKey = '', isKing = false } = {}) {
  if (!UUID_RE.test(String(attemptId || ''))) throw httpError(400, 'Invalid attempt id.');
  const a = (await rows(
    'SELECT id::text AS id, session_id::text AS session_id, person_key, task_key, agent_id::text AS agent_id, status, shown_at FROM call_attempts WHERE id = $1::uuid',
    [attemptId]
  ))[0];
  if (!a || a.task_key !== TASK_KEY) throw httpError(404, 'Retention call not found.');
  if (!isKing && personKey && cleanKey(a.person_key) !== cleanKey(personKey)) {
    throw httpError(403, 'That call belongs to another caller.');
  }
  if (a.status === 'done') throw httpError(409, 'This call is already completed.');
  return a;
}

async function verifyAgentOwnsProperty(agentId, propertyId) {
  if (!UUID_RE.test(String(propertyId || ''))) throw httpError(400, 'Invalid property id.');
  const p = (await rows(
    `SELECT id::text AS id, title, status, moderation_reason, moderation_stage, inquiry_reference
       FROM properties
      WHERE id = $1::uuid AND (agent_id = $2::uuid OR extra_fields->>'broker_agent_id' = $2::text)`,
    [propertyId, agentId]
  ))[0];
  if (!p) throw httpError(404, 'Property does not belong to this agent.');
  return p;
}

async function checkProperty(attemptId, { propertyId, personKey = '', isKing = false, now = new Date() } = {}) {
  const attempt = await loadOpenAttempt(attemptId, { personKey, isKing });
  const prop = await verifyAgentOwnsProperty(attempt.agent_id, propertyId);
  if (String(prop.status || '').toLowerCase() !== 'approved') {
    throw httpError(409, 'Only live properties can be confirmed as still available.');
  }
  const w = weekRange('', new Date(attempt.shown_at || now));
  const pk = cleanKey(personKey || attempt.person_key);
  await db.query(
    `INSERT INTO retention_listing_checks (week_start, attempt_id, agent_id, property_id, result, note, person_key, checked_at)
     VALUES ($1::date, $2::uuid, $3::uuid, $4::uuid, 'available', NULL, $5, $6::timestamptz)
     ON CONFLICT (attempt_id, property_id) DO UPDATE SET result = 'available', note = NULL, checked_at = EXCLUDED.checked_at`,
    [w.week_start, attempt.id, attempt.agent_id, prop.id, pk, now]
  );
  await db.query('UPDATE properties SET last_confirmed_at = $2::timestamptz WHERE id = $1::uuid', [prop.id, now]);
  const cfg = await getSettings();
  const data = await loadAgentListingsWithChecks(attempt.agent_id, attempt.id, cfg.max_listings_per_call);
  return { property_id: prop.id, result: 'available', batch: data.batch };
}

async function removeProperty(attemptId, { propertyId, reason = '', note = '', personKey = '', actorId = '', actorLabel = '', isKing = false, now = new Date() } = {}) {
  const attempt = await loadOpenAttempt(attemptId, { personKey, isKing });
  const prop = await verifyAgentOwnsProperty(attempt.agent_id, propertyId);
  const currentStatus = String(prop.status || '').toLowerCase();
  if (currentStatus !== 'approved') {
    throw httpError(409, 'Only a live property can be removed.');
  }
  const cleanReason = String(reason || '').trim().toLowerCase();
  if (cleanReason !== 'sold' && cleanReason !== 'other') {
    throw httpError(400, 'Pick a removal reason: Sold or Other.');
  }
  const cleanNote = String(note || '').trim().slice(0, 500);
  if (cleanReason === 'other' && cleanNote.length < 2) {
    throw httpError(400, 'Please write the reason when selecting Other.');
  }

  const w = weekRange('', new Date(attempt.shown_at || now));
  const pk = cleanKey(personKey || attempt.person_key);
  const actorUuid = UUID_RE.test(String(actorId || '')) ? String(actorId) : null;
  const actorText = String(actorLabel || pk || 'staff').slice(0, 120);
  const fullReason = cleanReason === 'sold'
    ? (cleanNote ? `Retention call (Sold): ${cleanNote}` : 'Retention call: Sold')
    : `Retention call (Other): ${cleanNote}`;

  // Unpublish immediately using the same fields as POST /api/staff/properties/:id/unpublish
  const upd = await rows(
    `UPDATE properties
        SET status = 'hidden',
            sold_at = CASE WHEN $8::text = 'sold' THEN COALESCE(sold_at, $9::timestamptz) ELSE sold_at END,
            moderation_reason = $2,
            reviewed_by = COALESCE($3::uuid, reviewed_by),
            extra_fields = COALESCE(extra_fields, '{}'::jsonb) || jsonb_build_object(
              'unpublished_from_status', $4::text,
              'unpublished_reason', $2::text,
              'unpublished_at', to_jsonb($9::timestamptz),
              'unpublished_by', $5::text,
              'unpublished_previous_moderation_reason', to_jsonb($6::text),
              'unpublished_previous_moderation_stage', to_jsonb($7::text),
              'retention_removal_reason', $8::text,
              'retention_removal_note', $10::text
            ),
            updated_at = $9::timestamptz
      WHERE id = $1::uuid AND LOWER(status) = 'approved'
      RETURNING id::text AS id, title, status`,
    [prop.id, fullReason, actorUuid, currentStatus, actorText, prop.moderation_reason || null, prop.moderation_stage || null, cleanReason, now, cleanNote || null]
  );
  if (!upd.length) throw httpError(409, 'This property changed before it could be removed.');

  await db.query(
    `INSERT INTO property_moderation_events (property_id, actor_id, action, status_from, status_to, reason)
     VALUES ($1::uuid, $2::uuid, 'staff_listing_unpublished', $3, 'hidden', $4)`,
    [prop.id, actorUuid, prop.status, fullReason]
  );

  const rem = (await rows(
    `INSERT INTO retention_listing_removals (week_start, attempt_id, agent_id, property_id, reason, note, prev_status, removed_by, removed_by_id, removed_at)
     VALUES ($1::date, $2::uuid, $3::uuid, $4::uuid, $5, NULLIF($6, ''), $7, $8, $9::uuid, $10::timestamptz)
     RETURNING id::text AS id, property_id::text AS property_id, reason, note, removed_at`,
    [w.week_start, attempt.id, attempt.agent_id, prop.id, cleanReason, cleanNote, currentStatus, actorText, actorUuid, now]
  ))[0];

  const checkResult = cleanReason === 'sold' ? 'removed_sold' : 'removed_other';
  await db.query(
    `INSERT INTO retention_listing_checks (week_start, attempt_id, agent_id, property_id, result, note, person_key, checked_at)
     VALUES ($1::date, $2::uuid, $3::uuid, $4::uuid, $5, NULLIF($6, ''), $7, $8::timestamptz)
     ON CONFLICT (attempt_id, property_id) DO UPDATE SET result = EXCLUDED.result, note = EXCLUDED.note, checked_at = EXCLUDED.checked_at`,
    [w.week_start, attempt.id, attempt.agent_id, prop.id, checkResult, cleanNote, pk, now]
  );

  clearCachesBestEffort('retention_listing_removed');
  const cfg = await getSettings();
  const data = await loadAgentListingsWithChecks(attempt.agent_id, attempt.id, cfg.max_listings_per_call);
  return { removal: rem, result: checkResult, batch: data.batch };
}

async function undoRemoval(removalId, { actorId = '', actorLabel = '', note = '', now = new Date() } = {}) {
  if (!UUID_RE.test(String(removalId || ''))) throw httpError(400, 'Invalid removal id.');
  const rem = (await rows(
    'SELECT id::text AS id, attempt_id::text AS attempt_id, agent_id::text AS agent_id, property_id::text AS property_id, reason, prev_status, restored_at FROM retention_listing_removals WHERE id = $1::uuid',
    [removalId]
  ))[0];
  if (!rem) throw httpError(404, 'Removal record not found.');
  if (rem.restored_at) throw httpError(409, 'This removal has already been undone.');

  const actorUuid = UUID_RE.test(String(actorId || '')) ? String(actorId) : null;
  const actorText = String(actorLabel || 'staff').slice(0, 120);
  const restoreNote = String(note || 'Restored from retention call undo').trim().slice(0, 500);
  const targetStatus = rem.prev_status || 'approved';

  await db.query(
    `UPDATE properties
        SET status = $2,
            sold_at = CASE WHEN $6::text = 'sold' THEN NULL ELSE sold_at END,
            reviewed_by = COALESCE($3::uuid, reviewed_by),
            extra_fields = COALESCE(extra_fields, '{}'::jsonb) || jsonb_build_object(
              'republished_at', to_jsonb($5::timestamptz),
              'republished_by', $4::text,
              'republished_note', $7::text
            ),
            updated_at = $5::timestamptz
      WHERE id = $1::uuid AND LOWER(status) = 'hidden'`,
    [rem.property_id, targetStatus, actorUuid, actorText, now, rem.reason, restoreNote]
  );

  await db.query(
    `INSERT INTO property_moderation_events (property_id, actor_id, action, status_from, status_to, reason)
     VALUES ($1::uuid, $2::uuid, 'staff_listing_republished', 'hidden', $3, $4)`,
    [rem.property_id, actorUuid, targetStatus, restoreNote]
  );

  await db.query(
    `UPDATE retention_listing_removals
        SET restored_at = $2::timestamptz, restored_by = $3, restored_by_id = $4::uuid, restore_note = $5
      WHERE id = $1::uuid`,
    [rem.id, now, actorText, actorUuid, restoreNote]
  );

  // If the attempt is still open, clear its check row so the caller confirms this listing again.
  if (rem.attempt_id) {
    const att = (await rows('SELECT status FROM call_attempts WHERE id = $1::uuid', [rem.attempt_id]))[0];
    if (att && att.status !== 'done') {
      await db.query('DELETE FROM retention_listing_checks WHERE attempt_id = $1::uuid AND property_id = $2::uuid', [rem.attempt_id, rem.property_id]);
    }
  }

  clearCachesBestEffort('retention_listing_restored');
  let batch = null;
  if (rem.attempt_id) {
    const cfg = await getSettings();
    const data = await loadAgentListingsWithChecks(rem.agent_id, rem.attempt_id, cfg.max_listings_per_call);
    batch = data.batch;
  }
  return { restored: true, removal_id: rem.id, property_id: rem.property_id, status: targetStatus, batch };
}

// ------------------------------------------------------------ complete --

async function completeCall(attemptId, { outcome = '', note = '', callbackAt = null, personKey = '', isKing = false, now = new Date() } = {}) {
  const attempt = await loadOpenAttempt(attemptId, { personKey, isKing });
  const cleanOutcome = String(outcome || '').trim().toLowerCase();
  if (!VALID_OUTCOMES.includes(cleanOutcome)) {
    throw httpError(400, `Invalid outcome. Pick one of: ${VALID_OUTCOMES.join(', ')}.`);
  }

  const cfg = await getSettings();
  const data = await loadAgentListingsWithChecks(attempt.agent_id, attempt.id, cfg.max_listings_per_call);
  if (cleanOutcome === 'reached' && !data.batch.can_complete) {
    throw httpError(400, `Confirm every required live property first (${data.batch.confirmed_count} of ${data.batch.required_count} confirmed).`, {
      code: 'listings_unconfirmed',
      data: data.batch
    });
  }

  const cleanNote = String(note || '').trim().slice(0, 1000);
  const spoke = cleanOutcome === 'reached' || cleanOutcome === 'call_back' || cleanOutcome === 'do_not_contact';
  const cbAt = callbackAt && !Number.isNaN(new Date(callbackAt).getTime()) ? new Date(callbackAt) : null;
  const w = weekRange('', new Date(attempt.shown_at || now));
  const pk = cleanKey(personKey || attempt.person_key);

  await db.query(
    `UPDATE call_attempts
        SET status = 'done', outcome = $2, spoke = $3, note = NULLIF($4, ''),
            callback_at = $5::timestamptz, ended_at = COALESCE(ended_at, $6::timestamptz),
            wrapped_at = $6::timestamptz
      WHERE id = $1::uuid`,
    [attempt.id, cleanOutcome, spoke, cleanNote, cbAt, now]
  );

  let nextState = 'done';
  let flagged = false;
  let flagReason = null;
  if (REQUEUE_OUTCOMES.has(cleanOutcome)) {
    nextState = 'called_not_done';
  } else if (FLAG_OUTCOMES.has(cleanOutcome)) {
    nextState = 'done';
    flagged = true;
    flagReason = cleanNote ? `${cleanOutcome}: ${cleanNote}` : cleanOutcome;
  }

  const weekRow = (await rows(
    `UPDATE retention_week_agents
        SET state = $3,
            attempts = attempts + 1,
            last_attempt_at = $4::timestamptz,
            last_outcome = $5,
            done_at = CASE WHEN $3 = 'done' THEN $4::timestamptz ELSE done_at END,
            done_by = CASE WHEN $3 = 'done' THEN $6 ELSE done_by END,
            done_attempt_id = CASE WHEN $3 = 'done' THEN $7::uuid ELSE done_attempt_id END,
            flagged_for_king = CASE WHEN $8::boolean THEN TRUE ELSE flagged_for_king END,
            flag_reason = COALESCE($9::text, flag_reason),
            locked_by = NULL, locked_session_id = NULL, locked_at = NULL,
            updated_at = NOW()
      WHERE week_start = $1::date AND agent_id = $2::uuid
      RETURNING week_start, agent_id::text, state, attempts, last_outcome, done_at, done_by, flagged_for_king, flag_reason`,
    [w.week_start, attempt.agent_id, nextState, now, cleanOutcome, pk, attempt.id, flagged, flagReason]
  ))[0];

  // Pick next agent for this caller from the updated queue (unlocked, not done).
  const q = await getQueue({ weekStart: w.week_start, personKey: pk, now });
  const nextItem = q.items.find((x) => x.state !== 'done' && (!x.locked_by || x.locked_by_me) && x.agent_id !== attempt.agent_id)
    || q.items.find((x) => x.state !== 'done' && (!x.locked_by || x.locked_by_me))
    || null;

  return {
    attempt_id: attempt.id,
    outcome: cleanOutcome,
    week_row: weekRow,
    batch: data.batch,
    coverage: q.coverage,
    next_agent_id: nextItem ? nextItem.agent_id : null
  };
}

// ------------------------------------------------------------ reporting --

async function weeklyReport({ weekStart = '', names = {}, now = new Date() } = {}) {
  const w = weekRange(weekStart, now);
  await ensureWeekSynced(w.week_start, { now });

  const [queueData, attempts, checks, removals] = await Promise.all([
    getQueue({ weekStart: w.week_start, now }),
    rows(
      `SELECT c.id::text AS id, c.person_key, c.agent_id::text AS agent_id, c.outcome, c.note,
              COALESCE(c.wrapped_at, c.shown_at) AS called_at,
              a.full_name AS agent_name, COALESCE(NULLIF(a.phone, ''), a.whatsapp) AS phone
         FROM call_attempts c
         LEFT JOIN agents a ON a.id = c.agent_id
        WHERE c.task_key = $1 AND c.status = 'done'
          AND COALESCE(c.wrapped_at, c.shown_at) >= $2::timestamptz
          AND COALESCE(c.wrapped_at, c.shown_at) < $3::timestamptz
        ORDER BY called_at DESC`,
      [TASK_KEY, w.from, w.to]
    ),
    rows(
      `SELECT attempt_id::text AS attempt_id, agent_id::text AS agent_id, person_key, result, note
         FROM retention_listing_checks
        WHERE week_start = $1::date`,
      [w.week_start]
    ),
    rows(
      `SELECT r.id::text AS id, r.attempt_id::text AS attempt_id, r.agent_id::text AS agent_id,
              r.property_id::text AS property_id, r.reason, r.note, r.removed_by, r.removed_at, r.restored_at,
              p.title AS property_title, p.inquiry_reference AS ref
         FROM retention_listing_removals r
         LEFT JOIN properties p ON p.id = r.property_id
        WHERE r.week_start = $1::date
        ORDER BY r.removed_at DESC`,
      [w.week_start]
    )
  ]);

  // Properties added by called agents after their first call in this week (within 7 days).
  const firstCallByAgent = new Map();
  for (const a of [...attempts].reverse()) {
    if (a.agent_id && !firstCallByAgent.has(a.agent_id)) firstCallByAgent.set(a.agent_id, a);
  }
  const addedByAgent = new Map();
  if (firstCallByAgent.size) {
    const agentIds = [...firstCallByAgent.keys()];
    const addedRows = await rows(
      `SELECT COALESCE(agent_id, (extra_fields->>'broker_agent_id')::uuid)::text AS aid, created_at
         FROM properties
        WHERE (agent_id = ANY($1::uuid[]) OR (COALESCE(extra_fields->>'broker_agent_id', '') ~* '^[0-9a-f-]{36}$' AND (extra_fields->>'broker_agent_id')::uuid = ANY($1::uuid[])))
          AND created_at >= $2::timestamptz`,
      [agentIds, w.from]
    );
    for (const p of addedRows) {
      const fc = firstCallByAgent.get(p.aid);
      if (!fc) continue;
      const tCall = new Date(fc.called_at).getTime();
      const tAdd = new Date(p.created_at).getTime();
      if (tAdd > tCall && tAdd <= tCall + 7 * 86400 * 1000) {
        addedByAgent.set(p.aid, (addedByAgent.get(p.aid) || 0) + 1);
      }
    }
  }

  const checksByAttempt = new Map();
  for (const c of checks) {
    if (!checksByAttempt.has(c.attempt_id)) checksByAttempt.set(c.attempt_id, []);
    checksByAttempt.get(c.attempt_id).push(c);
  }

  const blank = () => ({
    agents_done: 0, attempts: 0, reached: 0, no_answer: 0, call_back: 0, wrong_number: 0, do_not_contact: 0,
    confirmed_available: 0, removed_sold: 0, removed_other: 0, removed_total: 0, restored: 0, added_after_call: 0
  });
  const byCaller = {};
  const totals = blank();
  const doneAgentsByCaller = new Map();
  const creditedAddedAgents = new Set();

  for (const a of attempts) {
    const pk = cleanKey(a.person_key) || 'staff';
    const b = byCaller[pk] || (byCaller[pk] = blank());
    const out = VALID_OUTCOMES.includes(a.outcome) ? a.outcome : 'other';
    for (const t of [b, totals]) {
      t.attempts += 1;
      if (t[out] != null) t[out] += 1;
    }
    if (out === 'reached' || FLAG_OUTCOMES.has(out)) {
      if (!doneAgentsByCaller.has(pk)) doneAgentsByCaller.set(pk, new Set());
      if (a.agent_id && !doneAgentsByCaller.get(pk).has(a.agent_id)) {
        doneAgentsByCaller.get(pk).add(a.agent_id);
        b.agents_done += 1;
      }
    }
    if (a.agent_id && !creditedAddedAgents.has(a.agent_id)) {
      const addN = addedByAgent.get(a.agent_id) || 0;
      if (addN > 0) {
        creditedAddedAgents.add(a.agent_id);
        b.added_after_call += addN;
        totals.added_after_call += addN;
      }
    }
    const ac = checksByAttempt.get(a.id) || [];
    for (const c of ac) {
      if (c.result === 'available') { b.confirmed_available += 1; totals.confirmed_available += 1; }
    }
  }

  for (const r of removals) {
    if (r.restored_at) { totals.restored += 1; continue; }
    totals.removed_total += 1;
    if (r.reason === 'sold') totals.removed_sold += 1; else totals.removed_other += 1;
    const att = attempts.find((x) => x.id === r.attempt_id);
    const pk = att ? cleanKey(att.person_key) : cleanKey(r.removed_by);
    if (pk && byCaller[pk]) {
      byCaller[pk].removed_total += 1;
      if (r.reason === 'sold') byCaller[pk].removed_sold += 1; else byCaller[pk].removed_other += 1;
    }
  }
  totals.agents_done = queueData.coverage.done;

  const callers = Object.keys(byCaller).sort().map((k) => ({
    person_key: k,
    name: names[k] || k,
    ...byCaller[k]
  }));

  const otherNotes = removals
    .filter((r) => !r.restored_at && r.reason === 'other' && r.note)
    .slice(0, 30)
    .map((r) => ({ id: r.id, ref: r.ref || '', title: r.property_title || '', note: r.note, removed_by: r.removed_by, at: r.removed_at }));

  const activeRemovals = removals
    .filter((r) => !r.restored_at)
    .slice(0, 50)
    .map((r) => ({ id: r.id, property_id: r.property_id, ref: r.ref || '', title: r.property_title || '', reason: r.reason, note: r.note || '', removed_by: r.removed_by, at: r.removed_at }));

  const notYetCalled = queueData.items
    .filter((x) => x.state !== 'done')
    .map((x) => ({ agent_id: x.agent_id, full_name: x.full_name, phone_masked: x.phone_masked, live_count: x.live_count, state: x.state, attempts: x.attempts, last_outcome: x.last_outcome }));

  const flaggedForKing = queueData.items
    .filter((x) => x.flagged_for_king)
    .map((x) => ({ agent_id: x.agent_id, full_name: x.full_name, phone_masked: x.phone_masked, flag_reason: x.flag_reason, done_by: x.done_by, done_at: x.done_at }));

  const callLog = attempts.slice(0, 100).map((a) => {
    const ac = checksByAttempt.get(a.id) || [];
    const avail = ac.filter((c) => c.result === 'available').length;
    const sold = ac.filter((c) => c.result === 'removed_sold').length;
    const remOther = ac.filter((c) => c.result === 'removed_other').length;
    return {
      attempt_id: a.id,
      at: a.called_at,
      caller: a.person_key,
      caller_name: names[cleanKey(a.person_key)] || a.person_key,
      agent_id: a.agent_id,
      agent_name: a.agent_name || 'Agent',
      phone_masked: maskPhoneLast3(a.phone),
      outcome: a.outcome,
      confirmed: ac.length,
      available: avail,
      sold,
      removed: sold + remOther,
      added_after: a.agent_id ? (addedByAgent.get(a.agent_id) || 0) : 0,
      note: a.note || ''
    };
  });

  return {
    week_start: w.week_start,
    week_end: w.week_end,
    coverage: queueData.coverage,
    totals,
    callers,
    other_notes: otherNotes,
    active_removals: activeRemovals,
    not_yet_called: notYetCalled,
    flagged_for_king: flaggedForKing,
    call_log: callLog
  };
}

function csvCell(v) {
  const s = String(v == null ? '' : v).replace(/"/g, '""');
  return /[",\r\n]/.test(s) ? `"${s}"` : s;
}

function reportCsv(rep = {}) {
  const head = ['Week start', 'Caller', 'Agents done', 'Attempts', 'Reached', 'No answer', 'Call back', 'Wrong number', 'Do not contact', 'Confirmed available', 'Sold', 'Removed other', 'Removed total', 'Added after call'];
  const lines = [head.map(csvCell).join(',')];
  for (const c of (rep.callers || [])) {
    lines.push([rep.week_start, c.name || c.person_key, c.agents_done, c.attempts, c.reached, c.no_answer, c.call_back, c.wrong_number, c.do_not_contact, c.confirmed_available, c.removed_sold, c.removed_other, c.removed_total, c.added_after_call].map(csvCell).join(','));
  }
  const t = rep.totals || {};
  lines.push([rep.week_start, 'Total', t.agents_done || 0, t.attempts || 0, t.reached || 0, t.no_answer || 0, t.call_back || 0, t.wrong_number || 0, t.do_not_contact || 0, t.confirmed_available || 0, t.removed_sold || 0, t.removed_other || 0, t.removed_total || 0, t.added_after_call || 0].map(csvCell).join(','));
  return lines.join('\n') + '\n';
}

module.exports = {
  TASK_KEY,
  VALID_OUTCOMES,
  REQUEUE_OUTCOMES,
  FLAG_OUTCOMES,
  DEFAULT_SETTINGS,
  i18n,
  kampalaDay,
  mondayOf,
  weekRange,
  maskPhoneLast3,
  selectRequiredBatch,
  computeMissing,
  sortQueue,
  getSettings,
  updateSettings,
  ensureWeekSynced,
  getQueue,
  openAgent,
  releaseAgent,
  propertyPhotos,
  checkProperty,
  removeProperty,
  undoRemoval,
  completeCall,
  weeklyReport,
  reportCsv
};
