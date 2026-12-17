'use strict';

/**
 * Properties from calls (Arthur, 17 Dec 2026): "rather than tell them to say hi to the
 * WhatsApp, because that prolongs the process, tell them send properties to this WhatsApp
 * number... update the dashboard... properties reviewed based on the calls made... so you
 * can see the number."
 *
 * A number comes from a caller's calls when that caller logged a yes on it (Interested, Will
 * list, Signed up, Will send properties, Property arrived). Its properties are the ones that
 * reached us from that number after the first yes: under the agent profile linked to it
 * (the prospect's profile, or an agent on that number), or listed with that number as the
 * lister's phone. Listings we found online and posted ourselves (is_found_online) and launch
 * tests are never counted: they were not sent to us. A number belongs to the caller of its
 * latest yes, so nothing is counted for two callers.
 *
 * Read only. Phone numbers: the last 3 digits only.
 */
const db = require('../config/database');

/** The call outcomes that are a yes to listing with us. */
const CALL_YES = Object.freeze(['interested', 'will_list', 'signed_up', 'will_say_hi', 'hi_arrived']);
const WINDOW_DAYS = 30;
const DAY_MS = 24 * 3600 * 1000;
const STATUS_LABELS = Object.freeze({ approved: 'Live', pending: 'In review', rejected: 'Not approved', draft: 'Draft', archived: 'Taken down' });

const rows = async (sql, params = []) => (await db.query(sql, params)).rows || [];
const last3 = (v) => { const d = String(v || '').replace(/\D/g, ''); return d.length >= 3 ? `•••${d.slice(-3)}` : ''; };
const PHONE_TAIL = (col) => `RIGHT(REGEXP_REPLACE(COALESCE(${col}, ''), '[^0-9]', '', 'g'), 9)`;

/** 00:00 in Kampala (UTC+3) on the day of `now`. */
function kampalaDayStart(now = new Date()) {
  return new Date(`${new Date(now.getTime() + 3 * 3600000).toISOString().slice(0, 10)}T00:00:00+03:00`);
}

/**
 * The SQL for the properties that reached us from these numbers: under an agent on the number
 * (the profile the prospect is linked to, or one whose phone or WhatsApp it is), or listed with
 * the number as lister's phone. `nums` is a CTE with phone_key; `since` an SQL time that limits
 * the properties read. Every join is an equality, so each phone and property is read once.
 */
function hitsSql(nums = 'nums', since = "'-infinity'::timestamptz") {
  return `agt AS (
      SELECT a.id, ${PHONE_TAIL("NULLIF(a.whatsapp, '')")} AS k1, ${PHONE_TAIL('a.phone')} AS k2 FROM agents a
    ),
    ag AS (
      SELECT agt.id, n.phone_key FROM agt JOIN ${nums} n ON agt.k1 = n.phone_key
      UNION
      SELECT agt.id, n.phone_key FROM agt JOIN ${nums} n ON agt.k2 = n.phone_key
      UNION
      SELECT p.agent_id, p.phone_key FROM agent_prospects p JOIN ${nums} n USING (phone_key) WHERE p.agent_id IS NOT NULL
    ),
    recent AS MATERIALIZED (
      SELECT pr.id, pr.agent_id, pr.extra_fields->>'broker_agent_id' AS broker_id, ${PHONE_TAIL('pr.lister_phone')} AS lister_k
        FROM properties pr
       WHERE pr.created_at >= ${since}
         -- Found online (we listed their post) or a launch test: not something they sent us.
         AND pr.is_found_online IS NOT TRUE AND pr.is_launch_test IS NOT TRUE
    ),
    hits AS (
      SELECT ag.phone_key, r.id FROM ag JOIN recent r ON r.agent_id = ag.id
      UNION
      SELECT ag.phone_key, r.id FROM ag JOIN recent r ON r.broker_id = ag.id::text
      UNION
      SELECT n.phone_key, r.id FROM ${nums} n JOIN recent r ON r.lister_k = n.phone_key
    )`;
}

/**
 * For the re-call board: per number, when its first property reached us since `since`,
 * how many, and when each came (to count them from a later call). keys: 9-digit phone
 * keys. Returns Map(phone_key → { at, n, ats }).
 */
async function sentSince(keys = [], since = new Date(0)) {
  const list = [...new Set((keys || []).filter((k) => /^\d{9}$/.test(String(k))))];
  const out = new Map();
  if (!list.length) return out;
  for (const r of await rows(
    `WITH nums AS (SELECT UNNEST($1::text[]) AS phone_key),
     ${hitsSql('nums', '$2::timestamptz')}
     SELECT h.phone_key AS k, MIN(pr.created_at) AS at, COUNT(DISTINCT pr.id)::int AS n, ARRAY_AGG(DISTINCT pr.created_at) AS ats
       FROM hits h JOIN properties pr ON pr.id = h.id
      WHERE pr.created_at >= $2::timestamptz
      GROUP BY h.phone_key`,
    [list, since]
  )) out.set(r.k, { at: r.at, n: Number(r.n || 0), ats: (r.ats || []).map((x) => new Date(x)) });
  return out;
}

/** "UGX 350,000,000 a month", or the price they gave in dollars (pure). */
function priceText(row = {}) {
  const original = Number(row.price_original || 0);
  const currency = String(row.price_currency || '').toUpperCase();
  const amount = original > 0 && currency && currency !== 'UGX' ? original : Number(row.price || 0);
  if (!(amount > 0)) return 'Price on application';
  const cur = original > 0 && currency && currency !== 'UGX' ? currency : 'UGX';
  const period = String(row.price_period || '').toLowerCase();
  const per = period === 'month' || period === 'monthly' ? ' a month' : (period === 'night' || period === 'nightly' ? ' a night' : '');
  return `${cur} ${Math.round(amount).toLocaleString('en-US')}${per}`;
}

/** One property as the desk shows it (pure). No full phone numbers. */
function present(row = {}) {
  const status = String(row.status || '');
  const id = String(row.id || '');
  return {
    id,
    ref: row.inquiry_reference || '',
    title: String(row.title || '').slice(0, 120),
    place: [row.area, row.district].map((v) => String(v || '').trim()).filter(Boolean).filter((v, i, all) => all.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i).join(', '),
    price: priceText(row),
    status,
    status_label: STATUS_LABELS[status] || status.replace(/_/g, ' '),
    // Only a live listing has a public page.
    url: status === 'approved' && id ? `/p/${id.slice(0, 8)}` : '',
    created_at: row.created_at || null,
    agent_name: String(row.full_name || '').slice(0, 80),
    phone_tail: last3(row.phone_key),
    caller: row.caller || ''
  };
}

/** The counts the desk shows (pure): today and the last 7 days by arrival, and where they are now. */
function summarize(items = [], { now = new Date() } = {}) {
  const today = kampalaDayStart(now).getTime();
  const week = now.getTime() - 7 * DAY_MS;
  const at = (x) => new Date(x.created_at || 0).getTime();
  return {
    total: items.length,
    today: items.filter((x) => at(x) >= today).length,
    week: items.filter((x) => at(x) >= week).length,
    in_review: items.filter((x) => x.status === 'pending').length,
    live: items.filter((x) => x.status === 'approved').length,
    not_approved: items.filter((x) => x.status === 'rejected').length,
    agents: new Set(items.map((x) => x.phone_tail + '|' + x.agent_name)).size
  };
}

/**
 * The properties that reached us from numbers a caller (or, with no personKey, any caller)
 * logged a yes on, in the last `days` days, newest first.
 */
async function fromCalls({ personKey = '', now = new Date(), days = WINDOW_DAYS, limit = 300 } = {}) {
  const found = await rows(
    `WITH yes AS (
       SELECT a.phone_key,
              MIN(COALESCE(a.wrapped_at, a.tapped_at, a.shown_at)) AS since,
              (ARRAY_AGG(a.person_key ORDER BY COALESCE(a.wrapped_at, a.tapped_at, a.shown_at) DESC))[1] AS caller,
              (ARRAY_AGG(a.full_name ORDER BY COALESCE(a.wrapped_at, a.tapped_at, a.shown_at) DESC))[1] AS full_name
         FROM call_attempts a
        WHERE a.status = 'done' AND a.phone_key IS NOT NULL AND a.outcome = ANY($2::text[])
          AND COALESCE(a.wrapped_at, a.tapped_at, a.shown_at) > $3::timestamptz - (($4::int + 30) * INTERVAL '1 day')
        GROUP BY a.phone_key
     ),
     nums AS (SELECT * FROM yes WHERE $1::text = '' OR caller = $1),
     ${hitsSql('nums', "$3::timestamptz - ($4::int * INTERVAL '1 day')")}
     SELECT DISTINCT ON (pr.id) pr.id, pr.inquiry_reference, pr.title, pr.status, pr.listing_type, pr.price, pr.price_period,
            pr.area, pr.district, pr.created_at,
            pr.extra_fields->>'price_original' AS price_original, pr.extra_fields->>'price_original_currency' AS price_currency,
            n.phone_key, n.caller, n.full_name
       FROM hits h JOIN nums n USING (phone_key) JOIN properties pr ON pr.id = h.id
      WHERE pr.created_at >= n.since AND pr.created_at > $3::timestamptz - ($4::int * INTERVAL '1 day')
      ORDER BY pr.id`,
    [String(personKey || ''), [...CALL_YES], now, Math.max(1, Math.min(90, Number(days) || WINDOW_DAYS))]
  );
  return found
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, Math.max(1, Number(limit) || 300))
    .map(present);
}

/** One caller's card on their staff home. */
async function forCaller(personKey, { now = new Date(), days = WINDOW_DAYS } = {}) {
  const pk = String(personKey || '').trim();
  if (!pk) return { counts: summarize([], { now }), items: [], days };
  const items = await fromCalls({ personKey: pk, now, days });
  return { counts: summarize(items, { now }), items: items.slice(0, 40).map(({ caller: _c, ...rest }) => rest), days };
}

/** King's view: the whole team, and each caller's numbers. */
async function forTeam({ now = new Date(), days = WINDOW_DAYS } = {}) {
  const items = await fromCalls({ now, days, limit: 600 });
  const by = new Map();
  for (const it of items) {
    const key = it.caller || 'unknown';
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(it);
  }
  const byCaller = [...by.entries()]
    .map(([person_key, list]) => ({ person_key, counts: summarize(list, { now }) }))
    .sort((a, b) => b.counts.week - a.counts.week || b.counts.total - a.counts.total);
  return { counts: summarize(items, { now }), by_caller: byCaller, items: items.slice(0, 25), days };
}

module.exports = { CALL_YES, WINDOW_DAYS, STATUS_LABELS, kampalaDayStart, hitsSql, sentSince, priceText, present, summarize, fromCalls, forCaller, forTeam };
