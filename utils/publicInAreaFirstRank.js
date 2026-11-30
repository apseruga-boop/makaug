'use strict';

/**
 * When a visitor picks a place and also asks for nearby listings, "newest"
 * used to mix the two together, so a fresh listing in Bukoto could sit above
 * the Kololo homes they searched for. For the default newest sort, keep
 * in-area listings first (newest among themselves), then nearby ones in
 * distance bands, newest within each band.
 *
 * Other sorts (price, oldest, featured) are left as the visitor asked; only
 * newest / recommended get this two-tier order.
 *
 * Nearby bands (<1 km, 1–2 km, 2–3 km, …) then newest is more natural than
 * newest across the whole radius: after the chosen area, closer streets come
 * before a listing 3 km away that happened to be posted today.
 */

function isDefaultNewestLocationSort(sortBy) {
  const sort = String(sortBy || '').trim().toLowerCase();
  return !sort || sort === 'newest' || sort === 'recommended' || sort === 'default';
}

function shouldRankInAreaFirst({ nearbyKm = 0, selectedCount = 0, sortBy = '', hasRadiusSearch = false } = {}) {
  return !hasRadiusSearch
    && Number(nearbyKm) > 0
    && Number(selectedCount) > 0
    && isDefaultNewestLocationSort(sortBy);
}

function nearbyDistanceBand(distanceKm) {
  const distance = Number(distanceKm);
  if (!Number.isFinite(distance) || distance < 0) return 8;
  if (distance < 1) return 1;
  if (distance < 2) return 2;
  if (distance < 3) return 3;
  if (distance < 4) return 4;
  if (distance < 5) return 5;
  if (distance < 6) return 6;
  if (distance < 7) return 7;
  return 8;
}

function canonicalIdSql(alias = 'p') {
  return `COALESCE(${alias}.extra_fields->>'canonical_location_id', '')`;
}

function inAreaPredicateSql(alias, values, inArea = {}) {
  const idSql = canonicalIdSql(alias);
  const clauses = [];
  const keys = Array.from(new Set((inArea.keys || []).filter(Boolean)));
  const prefixes = Array.from(new Set((inArea.prefixes || []).filter(Boolean)));
  if (keys.length) {
    values.push(keys);
    clauses.push(`${idSql} = ANY($${values.length}::text[])`);
  }
  prefixes.forEach((prefix) => {
    values.push(`${prefix}%`);
    clauses.push(`${idSql} LIKE $${values.length}`);
  });
  return clauses.length ? `(${clauses.join(' OR ')})` : '';
}

function publicInAreaFirstOrderSql({
  alias = 'p',
  values,
  inArea = {},
  nearbyLocations = [],
  soldLastSql = '',
  newestSql
} = {}) {
  const params = values;
  const idSql = canonicalIdSql(alias);
  const inAreaSql = inAreaPredicateSql(alias, params, inArea);
  const inAreaCase = inAreaSql
    ? `(CASE WHEN ${inAreaSql} THEN 0 ELSE 1 END)`
    : 'CAST(1 AS INTEGER)';
  const inAreaKeySet = new Set(inArea.keys || []);
  const bandClauses = [];
  (nearbyLocations || []).forEach((location) => {
    if (!location?.key || inAreaKeySet.has(location.key)) return;
    const band = nearbyDistanceBand(location.distance_km);
    params.push(location.key);
    bandClauses.push(`WHEN ${idSql} = $${params.length} THEN ${band}`);
  });
  const bandCase = bandClauses.length
    ? `(CASE ${bandClauses.join(' ')} ELSE 8 END)`
    : 'CAST(8 AS INTEGER)';
  const newest = newestSql || `${alias}.created_at DESC, ${alias}.id DESC`;
  const prefix = soldLastSql ? `${soldLastSql}, ` : '';
  return `${prefix}${inAreaCase} ASC, ${bandCase} ASC, ${newest}`;
}

module.exports = {
  isDefaultNewestLocationSort,
  shouldRankInAreaFirst,
  nearbyDistanceBand,
  inAreaPredicateSql,
  publicInAreaFirstOrderSql
};
