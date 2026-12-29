'use strict';

/**
 * Next-day follow-up calls for people who post a listing on the website themselves
 * (23 Dec 2026). Someone posts through the List Property form and gives a number.
 * From the next Kampala day, the callers' "Get new agents" queue offers them near
 * the top, labelled to follow up on payment and ID, until a call is logged.
 *
 * Read only: this module selects rows and never sends WhatsApp, SMS or email.
 * Callers see yes/no for "ID on file" only; the ID number and photo stay King-only.
 */

const { channelSql } = require('./staffPosterRosterService');

// Only website self-posts made from this Kampala day on. Older website posters are
// left out (their listings were mostly rejected or deleted long ago).
const ONLINE_POSTER_FOLLOWUP_FROM = '2026-12-23';

// Still waiting for review, or live. Rejected, deleted, hidden and archived are out.
const OPEN_STATUSES = Object.freeze(['pending', 'submitted', 'in_review', 'approved']);

const LABEL_PREFIX = 'New online poster';

// Same QA / test filter as the King "Posted on website" roster.
const QA_SQL = `
  COALESCE(p.source, '') !~* '(qa|test|demo|soft_launch|launch_proof|script)'
  AND COALESCE(p.listed_via, '') !~* '(qa|test|demo|soft_launch|launch_proof|script)'
  AND COALESCE(p.title, '') !~* '(qa\\s+test|^qa\\s)'
  AND COALESCE(p.lister_name, '') !~* '^qa\\s'
  AND COALESCE(p.lister_email, '') NOT ILIKE '%qa-listtest%'
`;

// Broker-dashboard posts are agents posting their own stock; they go through the payments queue.
const NOT_BROKER_SQL = `
  LOWER(COALESCE(p.listed_via, '')) NOT LIKE '%broker%'
  AND LOWER(COALESCE(p.source, '')) NOT LIKE '%broker%'
  AND p.agent_id IS NULL
`;

const ID_ON_FILE_SQL = `(
  COALESCE(p.id_number, '') <> ''
  OR COALESCE(p.id_document_url, '') <> ''
  OR COALESCE(p.id_document_name, '') <> ''
  OR COALESCE(p.extra_fields->'verify'->>'nin', '') <> ''
  OR COALESCE(p.extra_fields->'verify'->>'id_number', '') <> ''
  OR COALESCE(p.extra_fields->'verify'->>'id_document_url', '') <> ''
)`;

/**
 * Website self-posts (same channel rules as "Posted on website"), not broker posts,
 * from the start day on. $1 = start day (Kampala date).
 */
function onlinePosterRowsSql() {
  return `
    SELECT RIGHT(regexp_replace(p.lister_phone, '\\D', '', 'g'), 9) AS phone_key,
           p.lister_phone AS phone, p.lister_name AS full_name, p.title, p.area, p.status, p.created_at,
           (p.created_at AT TIME ZONE 'Africa/Kampala')::date AS posted_day,
           p.lister_paid_until IS NOT NULL AS paid,
           ${ID_ON_FILE_SQL} AS id_on_file
      FROM properties p
     WHERE COALESCE(p.lister_phone, '') <> ''
       AND length(regexp_replace(p.lister_phone, '\\D', '', 'g')) >= 9
       AND ${channelSql('p')} = 'website'
       AND ${NOT_BROKER_SQL}
       AND ${QA_SQL}
       AND (p.created_at AT TIME ZONE 'Africa/Kampala')::date >= $1::date
     ORDER BY p.created_at ASC`;
}

/**
 * Pure: one candidate per phone from the website self-post rows.
 * - due from the Kampala day after the first post, and stays until a call is logged
 *   (the queue's own call history rules decide that);
 * - only when at least one of their posts is still pending or live;
 * - paid / ID on file: yes if any of their posts shows it.
 */
function pickOnlinePosters(list = [], { today } = {}) {
  const byKey = new Map();
  for (const r of list) {
    const k = String(r.phone_key || '');
    if (k.length !== 9) continue;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(r);
  }
  const out = [];
  for (const [k, rows] of byKey) {
    const open = rows.filter((r) => OPEN_STATUSES.includes(String(r.status || '').toLowerCase()));
    if (!open.length) continue;
    const first = open[0];
    const postedDay = String(first.posted_day instanceof Date ? first.posted_day.toISOString().slice(0, 10) : first.posted_day || '').slice(0, 10);
    if (!postedDay || !today || postedDay >= today) continue; // not until the next Kampala day
    const named = [...rows].reverse().find((r) => String(r.full_name || '').trim());
    out.push({
      phone_key: k,
      phone: first.phone,
      full_name: named ? named.full_name : null,
      posted_day: postedDay,
      paid: rows.some((r) => r.paid === true),
      id_on_file: rows.some((r) => r.id_on_file === true),
      title: String(first.title || '').replace(/\*+/g, '').slice(0, 70),
      area: first.area || ''
    });
  }
  return out.sort((a, b) => (a.posted_day < b.posted_day ? -1 : a.posted_day > b.posted_day ? 1 : 0));
}

function onlinePosterLabel(p = {}) {
  return `${LABEL_PREFIX} · posted ${p.posted_day} · follow up payment and ID`;
}

function onlinePosterReason(p = {}) {
  return [`Paid: ${p.paid ? 'yes' : 'no'}`, `ID on file: ${p.id_on_file ? 'yes' : 'no'}`, [p.title, p.area].filter(Boolean).join(' · ')].filter(Boolean).join(' · ');
}

async function onlinePosterCandidates(query, { today, from = ONLINE_POSTER_FOLLOWUP_FROM } = {}) {
  const list = (await query(onlinePosterRowsSql(), [from])).rows || [];
  return pickOnlinePosters(list, { today }).map((p) => ({
    phone: p.phone,
    phone_key: p.phone_key,
    full_name: p.full_name,
    source_kind: 'listing',
    source_label: onlinePosterLabel(p),
    reason: onlinePosterReason(p),
    online_poster: true,
    posted_day: p.posted_day
  }));
}

/**
 * Is this lead / listing row a website self-post from the start day on? Those are
 * offered only through the next-day follow-up above, so they are not also offered
 * on the day they post (or under the old "listed it themselves" label).
 */
/**
 * SQL that is true when the outer row's phone belongs to a website self-post made from the
 * start day on. Those people are offered only through the next-day follow-up above, so the
 * older "Lead" and "listed it themselves" routes no longer offer them on the day they post.
 * phoneExpr is the outer phone expression (or NULL).
 */
function followUpWebsitePostPhoneSql(phoneExpr) {
  return `RIGHT(regexp_replace(COALESCE(${phoneExpr}, ''), '\\D', '', 'g'), 9) IN (
     SELECT RIGHT(regexp_replace(wp.lister_phone, '\\D', '', 'g'), 9) FROM properties wp
      WHERE COALESCE(wp.lister_phone, '') <> ''
        AND ${channelSql('wp')} = 'website'
        AND LOWER(COALESCE(wp.listed_via, '')) NOT LIKE '%broker%'
        AND LOWER(COALESCE(wp.source, '')) NOT LIKE '%broker%'
        AND wp.agent_id IS NULL
        AND (wp.created_at AT TIME ZONE 'Africa/Kampala')::date >= DATE '${ONLINE_POSTER_FOLLOWUP_FROM}')`;
}

module.exports = {
  ONLINE_POSTER_FOLLOWUP_FROM,
  OPEN_STATUSES,
  LABEL_PREFIX,
  onlinePosterRowsSql,
  pickOnlinePosters,
  onlinePosterLabel,
  onlinePosterReason,
  onlinePosterCandidates,
  followUpWebsitePostPhoneSql
};
