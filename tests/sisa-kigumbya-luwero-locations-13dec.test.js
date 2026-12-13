'use strict';

// 13 Dec 2026: Fisher held two cards because "Sisa" (the single-s spelling of
// Ssisa, Wakiso) was not known, and Kigumbya only existed under Mukono, not
// Luwero. Approve returned "Canonical location confirmation is required
// before approval".

const assert = require('node:assert/strict');
const test = require('node:test');

const {
  canonicalizeUgandaLocation,
  resolveCanonicalUgandaLocation,
  canonicalLocationSuggestions
} = require('../utils/ugandaLocationRegistry');
const { isOnUgandaLand } = require('../utils/ugandaLand');
const {
  getDistrictLocationTree,
  normalizeReviewLocationHierarchy
} = require('../utils/ugandaLocationHierarchy');

function inPicker(district, town, neighborhood) {
  const node = getDistrictLocationTree(district).find((item) => item.city === town);
  return Boolean(node && (node.neighborhoods || []).some((item) => item.name === neighborhood));
}

test('Sisa in Wakiso resolves to the existing Ssisa entry', () => {
  for (const query of ['Sisa', 'Sissa', 'Ssisa']) {
    const place = canonicalizeUgandaLocation(query, 'Wakiso');
    assert.ok(place, query + ' should resolve');
    assert.equal(place.key, 'wakiso:ssisa', query);
    assert.equal(place.name, 'Ssisa', query);
  }
  assert.equal(canonicalizeUgandaLocation('Sisa')?.key, 'wakiso:ssisa');
  assert.equal(resolveCanonicalUgandaLocation('Sisa').match?.key, 'wakiso:ssisa');
  assert.ok(inPicker('Wakiso', 'Wakiso', 'Ssisa'));

  const hierarchy = normalizeReviewLocationHierarchy({ area: 'Sisa, Wakiso', district: 'Wakiso', neighborhood: 'Sisa' });
  assert.deepEqual(hierarchy.errors, []);
  assert.equal(hierarchy.canonical.key, 'wakiso:ssisa');
});

test('Kigumbya in Luwero is its own entry under Kamira and is pickable', () => {
  const place = canonicalizeUgandaLocation('Kigumbya', 'Luwero');
  assert.ok(place, 'Kigumbya, Luwero should resolve');
  assert.equal(place.key, 'luwero:kigumbya');
  assert.equal(place.district, 'Luwero');
  assert.equal(place.town, 'Kamira');
  assert.ok(Math.abs(place.lat - 0.9554) < 0.0005);
  assert.ok(Math.abs(place.lng - 32.6804) < 0.0005);
  assert.equal(isOnUgandaLand(place.lat, place.lng), true);

  assert.equal(canonicalizeUgandaLocation('Kigumbya', 'Luweero')?.key, 'luwero:kigumbya');
  assert.equal(resolveCanonicalUgandaLocation('Kigumbya, Luwero').match?.key, 'luwero:kigumbya');
  assert.equal(resolveCanonicalUgandaLocation('Kigumbya Luwero').match?.key, 'luwero:kigumbya');
  assert.ok(inPicker('Luwero', 'Kamira', 'Kigumbya'));

  const hierarchy = normalizeReviewLocationHierarchy({ area: 'Kigumbya, Luwero', district: 'Luwero', neighborhood: 'Kigumbya' });
  assert.deepEqual(hierarchy.errors, []);
  assert.equal(hierarchy.canonical.key, 'luwero:kigumbya');
});

test('Kigumbya in Mukono is unchanged, and a bare Kigumbya still means Mukono', () => {
  const mukono = canonicalizeUgandaLocation('Kigumbya', 'Mukono');
  assert.equal(mukono?.key, 'mukono:kigumbya');
  assert.equal(mukono.lat, 0.3506);
  assert.equal(canonicalizeUgandaLocation('Kigombya North', 'Mukono')?.key, 'mukono:kigumbya');
  assert.equal(canonicalizeUgandaLocation('Kigumbya')?.key, 'mukono:kigumbya');
  assert.equal(resolveCanonicalUgandaLocation('Kigumbya').match?.key, 'mukono:kigumbya');
  assert.equal(resolveCanonicalUgandaLocation('Kigumbya Mukono').match?.key, 'mukono:kigumbya');
  assert.ok(inPicker('Mukono', 'Mukono', 'Kigumbya'));

  const keys = canonicalLocationSuggestions('Kigumbya').map((item) => item.canonical_key);
  assert.ok(keys.includes('mukono:kigumbya'));
  assert.ok(keys.includes('luwero:kigumbya'));
});
