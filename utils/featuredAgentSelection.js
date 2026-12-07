'use strict';

const crypto = require('crypto');
const { foundOnlinePropertySql } = require('./foundOnlineSql');

const FEATURED_AGENT_TIME_ZONE = 'Africa/Kampala';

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

// Live listing from an agent who signed up and whose account is approved
// (or verified, where that status exists). Found-online imports are excluded
// even when they carry an agent id.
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
        AND featured_agent.user_id IS NOT NULL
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

// Pinned rows first, newest pin first, then the daily signed-up-agent shuffle.
function publicFeaturedOrderSql(alias = 'p', dateKey = '') {
  const a = alias ? `${alias}.` : '';
  return `(CASE WHEN ${featuredPinnedListingSql(alias)} THEN 0 ELSE 1 END) ASC, ${a}extra_fields->>'featured_at' DESC NULLS LAST, ${featuredAgentDailyOrderSql(alias, dateKey)}`;
}

function featuredPinnedFirst(row = {}) {
  const extra = row && typeof row.extra_fields === 'object' && row.extra_fields ? row.extra_fields : {};
  const flag = (value) => ['true', '1', 'yes'].includes(String(value ?? '').trim().toLowerCase());
  return flag(extra.featured_pinned ?? row.featured_pinned) && flag(extra.featured ?? row.featured);
}

function sortPublicFeaturedListings(rows = [], dateKey = '') {
  const key = /^\d{4}-\d{2}-\d{2}$/.test(String(dateKey)) ? String(dateKey) : featuredAgentDateKey();
  return [...rows].sort((left, right) => {
    const leftPinned = featuredPinnedFirst(left) ? 0 : 1;
    const rightPinned = featuredPinnedFirst(right) ? 0 : 1;
    if (leftPinned !== rightPinned) return leftPinned - rightPinned;
    if (leftPinned === 0) {
      const leftAt = String(left.featured_at || left.extra_fields?.featured_at || '');
      const rightAt = String(right.featured_at || right.extra_fields?.featured_at || '');
      return rightAt.localeCompare(leftAt) || String(left.id || '').localeCompare(String(right.id || ''));
    }
    return featuredAgentDailyRank(left.id, key).localeCompare(featuredAgentDailyRank(right.id, key))
      || String(left.id || '').localeCompare(String(right.id || ''));
  });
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
