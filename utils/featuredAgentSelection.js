'use strict';

const crypto = require('crypto');
const { foundOnlinePropertySql } = require('./foundOnlineSql');

const FEATURED_AGENT_TIME_ZONE = 'Africa/Kampala';
const FEATURED_RECENT_DAYS = 30;

function featuredAgentDateKey(now = new Date(), timeZone = FEATURED_AGENT_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now instanceof Date ? now : new Date(now));
  const value = (type) => parts.find((part) => part.type === type)?.value || '';
  const key = `${value('year')}-${value('month')}-${value('day')}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : '1970-01-01';
}

// Live listing from an agent whose account is approved (or verified, where
// that status exists). Found-online imports are excluded even when they carry
// an agent id.
//
// 17 Dec 2026: this used to also require featured_agent.user_id IS NOT NULL
// ("signed up"). Agents added by staff, calling or WhatsApp intake have no
// login, so in prod only one approved agent (Katamba Bonny) qualified and the
// homepage showed his listings every day. Approved agents now qualify whether
// or not they have a login.
function approvedSignedUpAgentListingSql(alias = 'p') {
  const a = alias ? `${alias}.` : '';
  return `(
    NOT ${foundOnlinePropertySql(alias)}
    AND ${a}agent_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM agents featured_agent
      WHERE featured_agent.id = ${a}agent_id
        AND lower(featured_agent.status) IN ('approved', 'verified')
        AND featured_agent.removed_at IS NULL
    )
  )`;
}

// Staff pin from King → Move to Featured. The 07:00 rotation must never
// clear a row that still has this flag, even if featured is already false.
function featuredPinProtectedSql(alias = 'p') {
  const a = alias ? `${alias}.` : '';
  return `COALESCE(${a}extra_fields->>'featured_pinned', 'false') IN ('true', '1', 'yes')`;
}

// A live staff pin: both flags, so a rotation-only featured flag does not qualify.
function featuredPinnedListingSql(alias = 'p') {
  const a = alias ? `${alias}.` : '';
  return `(
    ${featuredPinProtectedSql(alias)}
    AND COALESCE(${a}extra_fields->>'featured', 'false') IN ('true', '1', 'yes')
  )`;
}

// Homepage and /featured: signed-up agent shuffle, plus staff-pinned live
// listings that are not found-online imports.
function publicFeaturedListingSql(alias = 'p') {
  return `(
    ${approvedSignedUpAgentListingSql(alias)}
    OR (
      ${featuredPinnedListingSql(alias)}
      AND NOT ${foundOnlinePropertySql(alias)}
    )
  )`;
}

// Seed for the Kampala day: a $n placeholder, a YYYY-MM-DD key, or today.
function featuredDailySeedSql(dateKey = '') {
  if (String(dateKey).startsWith('$')) return String(dateKey);
  const key = /^\d{4}-\d{2}-\d{2}$/.test(String(dateKey)) ? String(dateKey) : featuredAgentDateKey();
  return `'${key}'`;
}

// Pinned rows first, newest pin first, then a daily round-robin across agents.
//
// 17 Dec 2026: the old order put every listing that had ever been featured
// (extra_fields.featured_at) ahead of the daily shuffle, newest featured_at
// first, so listings that had been featured before kept the top slots and one
// agent could fill all three homepage cards. featured_at now only orders
// staff pins (newest pin first). Now, after staff pins:
//   1. each agent's first pick of the day, then each agent's second pick, ...
//      (ROW_NUMBER per agent), so the homepage's three cards are three
//      different agents whenever three eligible agents have live listings;
//   2. within a round, agents in a daily md5(date || agent) order, so the
//      agents on top change every Kampala day and stay the same within a day;
//   3. within an agent, listings added in the last FEATURED_RECENT_DAYS days
//      come first, then that agent's daily md5 order, so newly added
//      properties are the ones that represent their agent, and which one
//      shows still changes day to day.
function publicFeaturedOrderSql(alias = 'p', dateKey = '') {
  const a = alias ? `${alias}.` : '';
  const seed = featuredDailySeedSql(dateKey);
  const agentKey = `COALESCE(${a}agent_id::text, ${a}id::text)`;
  const recentFirst = `(CASE WHEN ${a}created_at >= (${seed}::date - ${FEATURED_RECENT_DAYS}) THEN 0 ELSE 1 END)`;
  const agentSlot = `ROW_NUMBER() OVER (PARTITION BY ${agentKey} ORDER BY ${recentFirst} ASC, md5(${seed} || ${a}id::text) ASC, ${a}id ASC)`;
  return [
    `(CASE WHEN ${featuredPinnedListingSql(alias)} THEN 0 ELSE 1 END) ASC`,
    `(CASE WHEN ${featuredPinnedListingSql(alias)} THEN ${a}extra_fields->>'featured_at' END) DESC NULLS LAST`,
    `${agentSlot} ASC`,
    `md5(${seed} || ${agentKey}) ASC`,
    `md5(${seed} || ${a}id::text) ASC`,
    `${a}id ASC`
  ].join(', ');
}

function featuredPinnedFirst(row = {}) {
  const extra = row && typeof row.extra_fields === 'object' && row.extra_fields ? row.extra_fields : {};
  const flag = (value) => ['true', '1', 'yes'].includes(String(value ?? '').trim().toLowerCase());
  return flag(extra.featured_pinned ?? row.featured_pinned) && flag(extra.featured ?? row.featured);
}

function featuredListingIsRecent(row = {}, dateKey = '') {
  const created = new Date(row.created_at || 0).getTime();
  if (!Number.isFinite(created) || created <= 0) return false;
  const dayEnd = Date.parse(`${dateKey}T00:00:00Z`) + 86400000;
  return created >= dayEnd - (FEATURED_RECENT_DAYS + 1) * 86400000;
}

// JavaScript mirror of publicFeaturedOrderSql, for tests and any in-memory use.
function sortPublicFeaturedListings(rows = [], dateKey = '') {
  const key = /^\d{4}-\d{2}-\d{2}$/.test(String(dateKey)) ? String(dateKey) : featuredAgentDateKey();
  const agentOf = (row) => String(row.agent_id || row.id || '');
  const byDaily = (a, b) => featuredAgentDailyRank(a.id, key).localeCompare(featuredAgentDailyRank(b.id, key))
    || String(a.id || '').localeCompare(String(b.id || ''));
  const pinned = rows.filter((row) => featuredPinnedFirst(row)).sort((left, right) => {
    const leftAt = String(left.featured_at || left.extra_fields?.featured_at || '');
    const rightAt = String(right.featured_at || right.extra_fields?.featured_at || '');
    return rightAt.localeCompare(leftAt) || String(left.id || '').localeCompare(String(right.id || ''));
  });
  const rest = rows.filter((row) => !featuredPinnedFirst(row));
  const byAgent = new Map();
  rest.forEach((row) => {
    const agent = agentOf(row);
    if (!byAgent.has(agent)) byAgent.set(agent, []);
    byAgent.get(agent).push(row);
  });
  const slotOf = new Map();
  byAgent.forEach((list) => {
    list.sort((a, b) => (featuredListingIsRecent(a, key) ? 0 : 1) - (featuredListingIsRecent(b, key) ? 0 : 1) || byDaily(a, b));
    list.forEach((row, index) => slotOf.set(row, index + 1));
  });
  const ordered = [...rest].sort((a, b) => (slotOf.get(a) - slotOf.get(b))
    || featuredAgentDailyRank(agentOf(a), key).localeCompare(featuredAgentDailyRank(agentOf(b), key))
    || byDaily(a, b));
  return [...pinned, ...ordered];
}

function featuredAgentDailyRank(id, dateKey) {
  return crypto.createHash('md5').update(`${dateKey}${id}`).digest('hex');
}

// Same order as featuredAgentDailyRank: md5(date || id). Stable for the Kampala day.
function featuredAgentDailyOrderSql(alias = 'p', dateKey = '') {
  const a = alias ? `${alias}.` : '';
  const seed = String(dateKey).startsWith('$')
    ? String(dateKey)
    : `'${(/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey)) ? String(dateKey) : featuredAgentDateKey()).replace(/'/g, '')}'`;
  return `md5(${seed} || ${a}id::text) ASC`;
}

function sortFeaturedAgentListings(rows = [], dateKey = '') {
  const key = /^\d{4}-\d{2}-\d{2}$/.test(String(dateKey)) ? String(dateKey) : featuredAgentDateKey();
  return [...rows].sort((left, right) => featuredAgentDailyRank(left.id, key).localeCompare(featuredAgentDailyRank(right.id, key))
    || String(left.id).localeCompare(String(right.id)));
}

module.exports = {
  FEATURED_AGENT_TIME_ZONE,
  FEATURED_RECENT_DAYS,
  approvedSignedUpAgentListingSql,
  featuredAgentDailyOrderSql,
  featuredAgentDailyRank,
  featuredAgentDateKey,
  featuredPinProtectedSql,
  featuredPinnedFirst,
  featuredPinnedListingSql,
  publicFeaturedListingSql,
  publicFeaturedOrderSql,
  sortFeaturedAgentListings,
  sortPublicFeaturedListings
};
