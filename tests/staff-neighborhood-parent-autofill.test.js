'use strict';

// Staff can pick a neighbourhood without first filling district, town and
// region. The save used to 400 with "district is required before city or
// neighbourhood can be saved". Parents are filled from the neighbourhood.

const assert = require('node:assert/strict');
const test = require('node:test');

const { normalizeReviewLocationHierarchy } = require('../utils/ugandaLocationHierarchy');
const { normalizeStaffListingPatch } = require('../routes/staff')._test;

test('a neighbourhood alone fills district, town and region', () => {
  const hierarchy = normalizeReviewLocationHierarchy({ neighborhood: 'Kyaliwajjala' });
  assert.deepEqual(hierarchy.errors, []);
  assert.equal(hierarchy.district, 'Wakiso');
  assert.equal(hierarchy.city, 'Kira');
  assert.equal(hierarchy.region, 'Central');
  assert.equal(hierarchy.neighborhood, 'Kyaliwajjala');
});

test('an area alone fills the same parent chain', () => {
  const hierarchy = normalizeReviewLocationHierarchy({ area: 'Najjera' });
  assert.deepEqual(hierarchy.errors, []);
  assert.equal(hierarchy.district, 'Wakiso');
  assert.ok(hierarchy.city);
  assert.equal(hierarchy.region, 'Central');
  assert.equal(hierarchy.neighborhood, 'Najjera');
});

test('an unknown neighbourhood without a district still needs the parent chain', () => {
  const hierarchy = normalizeReviewLocationHierarchy({ neighborhood: 'An Invented Parish' });
  assert.ok(hierarchy.errors.includes('district is required before city or neighbourhood can be saved'));
  assert.equal(hierarchy.district, '');
});

test('staff preview can save a neighbourhood without sending district, town or region', () => {
  const patched = normalizeStaffListingPatch(
    { area: '', district: '', extra_fields: {}, listing_type: 'land' },
    { neighborhood: 'Kyaliwajjala', district: '', city: '', region: '' }
  );
  assert.deepEqual(patched.errors, []);
  assert.equal(patched.patch.district, 'Wakiso');
  assert.equal(patched.hierarchy.city, 'Kira');
  assert.equal(patched.hierarchy.region, 'Central');
  assert.equal(patched.patch.area, 'Kyaliwajjala');
});
