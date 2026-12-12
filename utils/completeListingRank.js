'use strict';

// Lead boost change 4 (Arthur, 9 Dec 2026): in the default order (no sort
// chosen) complete, contactable listings get a gentle lift. Agent listings got
// about twice the contacts per view of found-online ones (7.0 vs 3.1 per 1,000).
//
// Score, 0 to 5 points:
//   2  listed by an approved agent (agents.status = 'approved'; never a
//      found-online row, even one that carries an agent_id)
//   1  at least one real hosted photo (utils/realListingPhoto, same test the
//      public pages use; a video-only listing gets no point)
//   1  a price above 0, or "price on application"
//   1  a map pin (latitude and longitude, not only a district-centre pin)
//
// Each point is worth COMPLETE_POINT_DAYS days of freshness: the order is by
// created_at + score x 7 days, newest first. So a full-score listing ranks as
// if it were posted 35 days later than it was, and nothing is hidden: older or
// incomplete listings, found-online ones included, still appear, just lower.
// Picking Newest or a price sort is not changed (they send their own sort).

const { foundOnlinePropertySql } = require('./foundOnlineSql');
const { realHostedPhotoExistsSql } = require('./realListingPhoto');

const COMPLETE_POINT_DAYS = 7;

function completeListingScoreSql(alias = 'p') {
  const a = alias ? `${alias}.` : '';
  return `(
    (CASE WHEN ${a}agent_id IS NOT NULL AND NOT (${foundOnlinePropertySql(alias)})
       AND EXISTS (SELECT 1 FROM agents cla WHERE cla.id = ${a}agent_id AND cla.status = 'approved') THEN 2 ELSE 0 END)
    + (CASE WHEN ${realHostedPhotoExistsSql(alias)} THEN 1 ELSE 0 END)
    + (CASE WHEN COALESCE(${a}price, 0) > 0 OR COALESCE(${a}price_on_application, FALSE) THEN 1 ELSE 0 END)
    + (CASE WHEN ${a}latitude IS NOT NULL AND ${a}longitude IS NOT NULL
       AND COALESCE(${a}extra_fields->>'location_precision', '') <> 'district' THEN 1 ELSE 0 END)
  )`;
}

function completeListingOrderSql(alias = 'p') {
  const a = alias ? `${alias}.` : '';
  return `(${a}created_at + (${completeListingScoreSql(alias)} * INTERVAL '${COMPLETE_POINT_DAYS} days')) DESC NULLS LAST, ${a}created_at DESC, ${a}id DESC`;
}

// The same score in JS, for the tests and for checking a row by hand.
function completeListingScore(row = {}, { approvedAgent = false, realPhoto = false, foundOnline = false } = {}) {
  let score = 0;
  if (row.agent_id && approvedAgent && !foundOnline) score += 2;
  if (realPhoto) score += 1;
  if (Number(row.price) > 0 || row.price_on_application === true) score += 1;
  if (row.latitude != null && row.longitude != null && String(row.extra_fields?.location_precision || '') !== 'district') score += 1;
  return score;
}

module.exports = { COMPLETE_POINT_DAYS, completeListingScoreSql, completeListingOrderSql, completeListingScore };
