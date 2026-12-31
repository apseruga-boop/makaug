'use strict';

/**
 * 31 Dec 2026: a house in Seguku, approved in King, was in no search for
 * Seguku. The approval form sends a blank place id unless the place was looked
 * up in it, and the blank was saved over the id the listing is found by. 1,933
 * of 5,275 live listings had lost theirs. Synthetic fixtures only.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../config/database');
const { applyStatusListingPatchBeforeModeration: approvePatch } = require('../routes/properties')._test;
const { canonicalDisplayLocationForRow } = require('../utils/ugandaLocationRegistry');
const {
  placeFromArea,
  placeIdAtApproval,
  placeIdForReviewSave,
  placeOfListing,
  restoreListingPlaceIds,
  rollbackListingPlaceIds
} = require('../services/listingPlaceIdService');

const ID = '00000000-0000-4000-8000-000000000031';

function house(overrides = {}) {
  return {
    id: ID,
    status: 'pending',
    listing_type: 'sale',
    title: '5-bed house for sale in Seguku',
    description: 'A house of five bedrooms on 25 decimals.',
    area: 'Seguku',
    district: 'Wakiso',
    price: 850000000,
    price_currency: 'UGX',
    price_original_currency: 'UGX',
    price_period: 'once',
    price_on_application: false,
    ...overrides,
    extra_fields: {
      region: 'Central', city: 'Wakiso', neighborhood: 'Seguku',
      canonical_location_id: 'wakiso:seguku', canonical_location_level: 'area',
      location_resolution_status: 'resolved',
      ...(overrides.extra_fields || {})
    }
  };
}

// What King's form sends with Approve when the place was not looked up in it.
function kingForm(overrides = {}) {
  return {
    title: '5-bed house for sale in Seguku', listing_type: 'sale',
    area: 'Seguku', district: 'Wakiso', city: 'Wakiso', region: 'Central', neighborhood: 'Seguku',
    canonical_location_id: '', canonical_location_level: '', location_resolution_status: 'unresolved',
    ...overrides
  };
}

async function approve(existing, patch) {
  const original = db.query;
  const row = { ...existing, extra_fields: { ...existing.extra_fields } };
  db.query = async (sql, values = []) => {
    if (/UPDATE properties/.test(sql)) {
      for (const match of sql.matchAll(/(\w+) = \$(\d+)/g)) {
        const index = Number(match[2]);
        if (index > 1) row[match[1]] = values[index - 1];
      }
      const extra = sql.match(/extra_fields = COALESCE\(extra_fields, '\{\}'::jsonb\) \|\| \$(\d+)/);
      if (extra) row.extra_fields = { ...row.extra_fields, ...JSON.parse(values[Number(extra[1]) - 1]) };
    }
    return { rows: [row] };
  };
  try {
    return (await approvePatch({ body: { status: 'approved' } }, ID, existing, patch)).property;
  } finally {
    db.query = original;
  }
}

test("King's approval: a blank place id never wipes the one the listing is found by", async () => {
  const row = await approve(house(), kingForm());
  assert.equal(row.extra_fields.canonical_location_id, 'wakiso:seguku');
  assert.equal(row.extra_fields.canonical_location_level, 'area');
  assert.notEqual(row.extra_fields.location_resolution_status, 'unresolved');
  // …so the page, the cards and Google's title say Seguku, not only Wakiso.
  assert.equal(canonicalDisplayLocationForRow(row).area, 'Seguku');
});

test("King's approval: a listing that had no place id gets the one its area names", async () => {
  const row = await approve(house({ extra_fields: { canonical_location_id: null, canonical_location_level: null } }), kingForm());
  assert.equal(row.extra_fields.canonical_location_id, 'wakiso:seguku');
});

test("King's approval: an area corrected in the form moves the place id with it", async () => {
  const row = await approve(house(), kingForm({ area: 'Kisaasi', district: 'Kampala', neighborhood: 'Kisaasi', city: 'Nakawa' }));
  assert.equal(row.extra_fields.canonical_location_id, 'kampala:kisaasi');
  assert.equal(canonicalDisplayLocationForRow(row).area, 'Kisaasi');
});

test('a place looked up in the form is used as it was chosen', () => {
  assert.deepEqual(
    placeIdForReviewSave({ existing: house(), patch: kingForm({ canonical_location_id: 'wakiso:bwebajja', canonical_location_level: 'area', location_resolution_status: 'canonical_shared_resolver', area: 'Bwebajja' }) }),
    { canonical_location_id: 'wakiso:bwebajja', canonical_location_level: 'area', location_resolution_status: 'canonical_shared_resolver' }
  );
  // The district's own id beside an area we know: the area is the place.
  assert.equal(placeIdForReviewSave({ existing: house(), patch: kingForm({ canonical_location_id: 'wakiso:wakiso', canonical_location_level: 'district' }) }).canonical_location_id, 'wakiso:seguku');
  // Only the district known: the district stays.
  assert.equal(placeIdForReviewSave({ existing: house({ area: 'Wakiso' }), patch: kingForm({ area: 'Wakiso', neighborhood: '', canonical_location_id: 'wakiso:wakiso', canonical_location_level: 'district' }) }).canonical_location_id, 'wakiso:wakiso');
});

test('a place we do not know: the id stays while the listing stays, and goes when it moves', () => {
  const known = house({ area: 'Kitestamba Hill', extra_fields: { neighborhood: 'Kitestamba Hill' } });
  assert.deepEqual(placeIdForReviewSave({ existing: known, patch: kingForm({ area: 'Kitestamba Hill', neighborhood: 'Kitestamba Hill' }) }), {});
  assert.equal(placeIdForReviewSave({ existing: house(), patch: kingForm({ area: 'Kitestamba Hill', neighborhood: 'Kitestamba Hill' }) }).canonical_location_id, null);
  // A save that is not about the place says nothing of it.
  assert.deepEqual(placeIdForReviewSave({ existing: house(), patch: { price: '1' } }), {});
});

test('an approval with no form gives the place id too, and records the place it confirmed', () => {
  const bare = house({ extra_fields: { canonical_location_id: null, canonical_location_level: null } });
  assert.deepEqual(placeIdAtApproval(bare, { confirmed: true }), {
    canonical_location_id: 'wakiso:seguku',
    canonical_location_level: 'area',
    location_review_confirmed_canonical_location_id: 'wakiso:seguku',
    location_review_confirmed_canonical_location_level: 'area',
    location_review_confirmed_area: 'Seguku',
    location_review_confirmed_district: 'Wakiso'
  });
  assert.deepEqual(placeIdAtApproval(house()), {});
  assert.deepEqual(placeIdAtApproval(house({ area: 'Wakiso', extra_fields: { neighborhood: 'Wakiso', canonical_location_id: null } })), {}, 'a district alone is no place');
  assert.equal(placeOfListing(bare).key, 'wakiso:seguku');
});

test('the area is read in its own district, and never as the district', () => {
  assert.equal(placeFromArea({ area: 'Kayunga', district: 'Wakiso' })?.key, 'wakiso:kayunga');
  assert.equal(placeFromArea({ area: 'Kisaasi', district: 'Wakiso' }), null);
  assert.equal(placeFromArea({ area: 'Wakiso', district: 'Wakiso' }), null);
  assert.equal(placeFromArea({ area: 'Wakiso', neighborhood: 'Bulenga', district: 'Wakiso' })?.key, 'wakiso:bulenga');
  assert.equal(placeFromArea({ area: 'Seguku', district: '' }), null);
});

// The listings the repair reads, as the database would give them.
function shelf(rows) {
  const saved = new Map(rows.map((row) => [row.id, { ...row, extra: { ...(row.extra || {}) } }]));
  const writes = [];
  return {
    saved,
    writes,
    async query(sql, values = []) {
      if (/^\s*SELECT id::text/.test(sql)) {
        const out = [...saved.values()].filter((r) => values[0].includes(r.status) && !r.extra.canonical_location_id)
          .map((r) => ({ id: r.id, title: r.title, status: r.status, area: r.area, district: r.district, latitude: r.latitude ?? null, longitude: r.longitude ?? null, neighborhood: r.extra.neighborhood ?? null, human_location_confirmed: r.extra.human_location_confirmed ?? null }));
        return { rows: out };
      }
      if (/jsonb_to_recordset/.test(sql)) {
        const parts = JSON.parse(values[0]);
        writes.push(parts);
        parts.forEach(({ id, patch }) => Object.assign(saved.get(id).extra, patch));
        return { rowCount: parts.length, rows: [] };
      }
      const mine = [...saved.values()].filter((r) => r.extra.place_id_fix?.batch === values[0] && r.extra.canonical_location_id === r.extra.place_id_fix.place);
      if (/SELECT COUNT/.test(sql)) return { rows: [{ n: mine.length }] };
      mine.forEach((r) => { r.extra.canonical_location_id = null; r.extra.canonical_location_level = null; delete r.extra.place_id_fix; });
      return { rowCount: mine.length, rows: [] };
    }
  };
}

test('the repair: a dry run writes nothing; applied, each listing gets the id its area names; a run can be undone', async () => {
  const rows = [
    { id: '1', status: 'approved', title: 'House in Seguku', area: 'Seguku', district: 'Wakiso', latitude: 0.247, longitude: 32.555, extra: { human_location_confirmed: 'true' } },
    { id: '2', status: 'pending', title: 'House in Kisaasi', area: 'Kisaasi', district: 'Kampala' },
    { id: '3', status: 'approved', title: 'Land in Wakiso', area: 'Wakiso', district: 'Wakiso' },
    { id: '4', status: 'approved', title: 'House in Bwebajja, pinned in Gulu', area: 'Bwebajja', district: 'Wakiso', latitude: 2.77, longitude: 32.29 },
    { id: '5', status: 'approved', title: 'Has its place', area: 'Kira', district: 'Wakiso', extra: { canonical_location_id: 'wakiso:kira' } },
    { id: '6', status: 'deleted', title: 'Gone', area: 'Kira', district: 'Wakiso' }
  ];
  const store = shelf(rows);
  const dry = await restoreListingPlaceIds(store);
  assert.deepEqual([dry.apply, dry.checked, dry.restorable, dry.no_place, dry.far, dry.applied], [false, 4, 2, 1, 1, 0]);
  assert.equal(store.writes.length, 0);
  assert.equal(dry.far_samples[0].id, '4');

  const done = await restoreListingPlaceIds(store, { apply: true, batch: 'run-1', actor: 'king' });
  assert.equal(done.applied, 2);
  assert.equal(store.saved.get('1').extra.canonical_location_id, 'wakiso:seguku');
  assert.equal(store.saved.get('1').extra.location_review_confirmed_area, 'Seguku', "the review's record follows the place");
  assert.equal(store.saved.get('2').extra.canonical_location_id, 'kampala:kisaasi');
  assert.equal(store.saved.get('2').extra.location_review_confirmed_area, undefined, 'nobody had confirmed it');
  assert.ok(!store.saved.get('3').extra.canonical_location_id);
  assert.equal((await restoreListingPlaceIds(store, { apply: true })).applied, 0, 'a second run changes nothing');

  const undo = await rollbackListingPlaceIds(store, { batch: 'run-1', apply: true });
  assert.equal(undo.reverted, 2);
  assert.ok(!store.saved.get('1').extra.canonical_location_id);
  assert.deepEqual(await rollbackListingPlaceIds(store, { apply: true }), { apply: true, batch: '', found: 0, reverted: 0 });
});
