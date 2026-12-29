'use strict';

// A listing sourced from social media / third-party sites ("Found online").
// Shared by the public listing routes and the lead handoff so both agree.
function foundOnlinePropertySql(alias = 'p') {
  const a = alias ? `${alias}.` : '';
  return `(
    LOWER(COALESCE(${a}source, '')) = 'found_online_property_source_v1'
    OR LOWER(COALESCE(${a}listed_via, '')) = 'found_online'
    OR LOWER(COALESCE(${a}extra_fields->>'source_badge', '')) IN ('found_online', 'found online', 'sourced_online', 'sourced online')
    OR LOWER(COALESCE(${a}extra_fields->>'found_online', 'false')) IN ('true', '1', 'yes')
    OR LOWER(COALESCE(${a}extra_fields->>'found_online_candidate', 'false')) IN ('true', '1', 'yes')
    OR LOWER(COALESCE(${a}extra_fields->>'social_search_candidate', 'false')) IN ('true', '1', 'yes')
    OR LOWER(COALESCE(${a}extra_fields->>'sourced_inventory_candidate', 'false')) IN ('true', '1', 'yes')
  )`;
}

// Original source-post timestamps stored on found-online listings. First match wins.
const FOUND_ONLINE_SOURCE_DATE_KEYS = [
  'source_published_at',
  'first_posted_online_at',
  'video_published_at',
  'youtube_source_published_at',
  'source_posted_at',
  'original_posted_at'
];

const STALE_LISTING_MAX_AGE_DAYS = 180;

function foundOnlineSourcePostedAtSql(alias = 'p') {
  const extra = alias ? `${alias}.extra_fields` : 'extra_fields';
  const parts = FOUND_ONLINE_SOURCE_DATE_KEYS.map((key) => (
    `CASE WHEN btrim(coalesce(${extra}->>'${key}', '')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN (${extra}->>'${key}')::timestamptz END`
  ));
  return `COALESCE(${parts.join(', ')})`;
}

// Found-online: original source date if stored, otherwise created_at.
// Other listings: created_at.
function listingAgeAtSql(alias = 'p') {
  const created = alias ? `${alias}.created_at` : 'created_at';
  return `COALESCE(CASE WHEN ${foundOnlinePropertySql(alias)} THEN ${foundOnlineSourcePostedAtSql(alias)} END, ${created})`;
}

// Keeps found-online posts older than 180 days off public search, the
// homepage and public counts, even if a later approval leaves status live.
// The rule read from extra_fields. It is what the stored columns below hold
// (migration 290), kept to check them.
function legacyPublicNotStaleFoundOnlineSql(alias = 'p') {
  return `(NOT ${foundOnlinePropertySql(alias)} OR ${listingAgeAtSql(alias)} >= NOW() - INTERVAL '${STALE_LISTING_MAX_AGE_DAYS} days')`;
}

// Hot path, the same rule from columns. The legacy form read a listing's
// extra_fields (about 25 KB for a found-online post) up to seven times per
// row on every search; on 12 Dec 2026 that kept makaug-postgres at full CPU.
// is_found_online and found_online_posted_at are set by the
// properties_set_public_flags trigger (migration 290).
function publicNotStaleFoundOnlineSql(alias = 'p') {
  const a = alias ? `${alias}.` : '';
  return `(NOT ${a}is_found_online OR COALESCE(${a}found_online_posted_at, ${a}created_at) >= NOW() - INTERVAL '${STALE_LISTING_MAX_AGE_DAYS} days')`;
}

function isFoundOnlineListing(row = {}) {
  const extra = row && typeof row.extra_fields === 'object' && row.extra_fields ? row.extra_fields : {};
  const flag = (value) => ['true', '1', 'yes'].includes(String(value || '').trim().toLowerCase());
  const badge = String(extra.source_badge || '').trim().toLowerCase();
  return String(row.source || '').trim().toLowerCase() === 'found_online_property_source_v1'
    || String(row.listed_via || '').trim().toLowerCase() === 'found_online'
    || ['found_online', 'found online', 'sourced_online', 'sourced online'].includes(badge)
    || flag(extra.found_online)
    || flag(extra.found_online_candidate)
    || flag(extra.social_search_candidate)
    || flag(extra.sourced_inventory_candidate);
}

function parseIsoTimestamp(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}/.test(raw)) return null;
  const parsed = new Date(raw);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function foundOnlineSourcePostedAt(row = {}) {
  const extra = row && typeof row.extra_fields === 'object' && row.extra_fields ? row.extra_fields : {};
  for (const key of FOUND_ONLINE_SOURCE_DATE_KEYS) {
    const parsed = parseIsoTimestamp(extra[key]);
    if (parsed) return parsed;
  }
  return null;
}

function listingAgeAt(row = {}) {
  if (isFoundOnlineListing(row)) {
    const sourcePostedAt = foundOnlineSourcePostedAt(row);
    if (sourcePostedAt) return sourcePostedAt;
  }
  return parseIsoTimestamp(row.created_at);
}

function isStaleFoundOnlineListing(row = {}, now = new Date()) {
  if (!isFoundOnlineListing(row)) return false;
  const ageAt = listingAgeAt(row);
  if (!ageAt) return false;
  const cutoff = new Date(now.getTime() - (STALE_LISTING_MAX_AGE_DAYS * 24 * 60 * 60 * 1000));
  return ageAt < cutoff;
}

// Mobile Shuffle puts every non-Found-Online listing first across the whole
// result set. Use the stored public flag to avoid re-reading large extra_fields.
function shufflePriorityRequested(query = {}) {
  return String(query.shuffle ?? '') === '1';
}

function shufflePriorityOrderSql(orderBy, alias = 'p') {
  const a = alias ? alias + '.' : '';
  return '(CASE WHEN ' + a + 'is_found_online THEN 1 ELSE 0 END) ASC, ' + orderBy;
}

module.exports = {
  shufflePriorityRequested,
  shufflePriorityOrderSql,
  FOUND_ONLINE_SOURCE_DATE_KEYS,
  STALE_LISTING_MAX_AGE_DAYS,
  foundOnlinePropertySql,
  foundOnlineSourcePostedAt,
  foundOnlineSourcePostedAtSql,
  isFoundOnlineListing,
  isStaleFoundOnlineListing,
  listingAgeAt,
  legacyPublicNotStaleFoundOnlineSql,
  listingAgeAtSql,
  publicNotStaleFoundOnlineSql
};
