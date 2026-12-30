'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const registry = require('../utils/ugandaLocationRegistry');
const { getDistrictLocationTree, normalizeReviewLocationHierarchy } = require('../utils/ugandaLocationHierarchy');

test('Buvuma Island resolves to the existing Buvuma Islands location, not Mukono', () => {
  for (const area of ['Buvuma Island', 'Buvuma Islands', 'Buvuma Island, Buvuma']) {
    const location = registry.canonicalizeUgandaLocation(area, 'Buvuma');
    assert.equal(location?.key, 'buvuma:buvuma islands', area);
    assert.equal(location?.district, 'Buvuma');
  }
  const result = normalizeReviewLocationHierarchy({
    region: 'Central', district: 'Buvuma', city: 'Buvuma', area: 'Buvuma Island'
  }, { preferChosenCity: true });
  assert.deepEqual(result.errors, []);
  assert.equal(result.neighborhood, 'Buvuma Islands');
  const tree = getDistrictLocationTree('Buvuma');
  for (const town of ['Buvuma', 'Buvuma Islands']) {
    assert.ok(tree.find(item => item.city === town)?.neighborhoods.some(item => item.name === 'Buvuma Islands'), town);
  }
});

test('bare Buvuma remains a district and is not accepted as a specific area', () => {
  const result = normalizeReviewLocationHierarchy({
    region: 'Central', district: 'Buvuma', city: 'Buvuma', area: 'Buvuma'
  });
  assert.ok(result.errors.includes('area/neighbourhood must be more specific than a district'));
});

test('Konge and its advertised names can be saved under Makindye, Kampala', () => {
  for (const area of ['Konge', 'Konge Hill', 'Upper Konge', 'Upper Konge (Konge Hill)']) {
    const location = registry.canonicalizeUgandaLocation(area, 'Kampala');
    assert.equal(location?.key, 'kampala:konge', area);
    const result = normalizeReviewLocationHierarchy({
      region: 'Central', district: 'Kampala', city: 'Makindye', area, neighborhood: area
    }, { preferChosenCity: true });
    assert.deepEqual(result.errors, [], area);
    assert.equal(result.city, 'Makindye');
    assert.equal(result.neighborhood, 'Konge');
  }
  assert.equal(registry.canonicalizeUgandaLocation('Nankonge', 'Wakiso')?.district, 'Wakiso');
});
