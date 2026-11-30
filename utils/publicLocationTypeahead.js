'use strict';

const NUMBERED_PLACE_SUFFIX = /[\s-]+(?:[ivxl]+|[0-9]+)$/i;

function cleanName(item = {}) {
  return String(item.location || item.name || item.label || '').trim();
}

function cleanDistrict(item = {}) {
  return String(item.district || '').trim();
}

function normalizePlaceName(value = '') {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function basePlaceName(value = '') {
  return normalizePlaceName(value).replace(NUMBERED_PLACE_SUFFIX, '').trim();
}

function isNumberedChildName(value = '') {
  const normalized = normalizePlaceName(value);
  const base = basePlaceName(value);
  return Boolean(base) && normalized !== base && NUMBERED_PLACE_SUFFIX.test(normalized);
}

function listingCount(item = {}) {
  const count = Number(item.listing_count);
  return Number.isFinite(count) && count > 0 ? count : 0;
}

function preferItem(left, right) {
  return listingCount(right) - listingCount(left)
    || Number(Boolean(right.known_major)) - Number(Boolean(left.known_major))
    || Number(Boolean(right.auto_resolvable)) - Number(Boolean(left.auto_resolvable))
    || (Number(right.match_rank) || 0) - (Number(left.match_rank) || 0)
    || String(cleanName(left)).localeCompare(String(cleanName(right)));
}

function groupKey(item) {
  return `${basePlaceName(cleanName(item))}::${normalizePlaceName(cleanDistrict(item))}`;
}

function sameNameKey(item) {
  return basePlaceName(cleanName(item));
}

function withDisplayLabel(item, label) {
  const next = { ...item, display_label: label };
  return next;
}

function dropNumberedChildrenWhenParentPresent(items) {
  const parents = new Set();
  items.forEach((item) => {
    if (!isNumberedChildName(cleanName(item))) {
      parents.add(groupKey(item));
    }
  });
  return items.filter((item) => {
    if (!isNumberedChildName(cleanName(item))) return true;
    return !parents.has(`${basePlaceName(cleanName(item))}::${normalizePlaceName(cleanDistrict(item))}`);
  });
}

function pickBestInDistrictGroup(items) {
  const groups = new Map();
  items.forEach((item) => {
    const key = groupKey(item);
    const current = groups.get(key);
    if (!current || preferItem(current, item) > 0) groups.set(key, item);
  });
  return Array.from(groups.values());
}

function simplifyPublicTypeaheadSuggestions(items = [], limit = 8) {
  const cap = Math.max(1, Math.min(8, Number(limit) || 8));
  const collapsed = pickBestInDistrictGroup(dropNumberedChildrenWhenParentPresent(
    (Array.isArray(items) ? items : []).filter((item) => cleanName(item))
  ));

  const byName = new Map();
  collapsed.forEach((item) => {
    const key = sameNameKey(item) || normalizePlaceName(cleanName(item));
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(item);
  });

  const simplified = [];
  byName.forEach((group) => {
    const withListings = group.filter((item) => listingCount(item) > 0);
    const kept = withListings.length ? withListings : group.slice().sort(preferItem);
    const needsDistrict = kept.length > 1;
    kept.forEach((item) => {
      const name = cleanName(item);
      const district = cleanDistrict(item);
      const label = needsDistrict && district && !name.toLowerCase().includes(district.toLowerCase())
        ? `${name} (${district})`
        : name;
      simplified.push(withDisplayLabel(item, label));
    });
  });

  const rank = (a, b) => listingCount(b) - listingCount(a)
    || Number(Boolean(b.known_major)) - Number(Boolean(a.known_major))
    || Number(Boolean(b.auto_resolvable)) - Number(Boolean(a.auto_resolvable))
    || (Number(b.match_rank) || 0) - (Number(a.match_rank) || 0)
    || String(a.display_label).localeCompare(String(b.display_label));

  const withListings = simplified.filter((item) => listingCount(item) > 0);
  const visible = (withListings.length ? withListings : simplified).slice().sort(rank);
  return visible.slice(0, cap);
}

module.exports = {
  simplifyPublicTypeaheadSuggestions,
  basePlaceName,
  isNumberedChildName
};
