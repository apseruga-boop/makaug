'use strict';

// Synthetic fixtures only. Approval of a USD rental with Price on application
// ticked must keep POA and the USD source amount; a priced USD rental stays USD.
const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../config/database');
const { applyStatusListingPatchBeforeModeration: approvePatch } = require('../routes/properties')._test;
const staff = require('../routes/staff')._test;
const { listingPriceQuality } = require('../utils/listingPriceQuality');

const ID = '00000000-0000-4000-8000-000000000001';

function rental(overrides = {}) {
  return {
    id: ID,
    status: 'pending',
    listing_type: 'rent',
    title: 'Two bedroom apartment for rent in Ntinda',
    description: 'Two bedroom apartment for rent in Ntinda, Kampala. Rent is $1,000 per month.',
    area: 'Ntinda',
    district: 'Kampala',
    price: 3800000,
    price_currency: 'UGX',
    price_period: 'month',
    price_original: 1000,
    price_original_currency: 'USD',
    price_fx_rate_ugx: 3800,
    price_on_application: false,
    extra_fields: { price_upon_application: false },
    ...overrides
  };
}

// The main property desk sends the whole review form with Approve.
function deskPatch(overrides = {}) {
  return {
    listing_type: 'rent',
    price: '',
    price_currency: 'UGX',
    price_original_currency: 'USD',
    price_original: '1000',
    price_fx_rate_ugx: '3800',
    price_period: 'mo',
    price_on_application: true,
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
    const result = await approvePatch({ body: { status: 'approved' } }, ID, existing, patch);
    return result.property;
  } finally {
    db.query = original;
  }
}

function assertUsdPoa(row, amount = 1000) {
  assert.equal(row.price_on_application, true);
  assert.equal(row.price, null);
  assert.equal(row.price_original_currency, 'USD');
  assert.equal(row.price_original == null ? null : Number(row.price_original), amount);
}

function assertUsdPriced(row, amount = 1000) {
  assert.equal(row.price_on_application, false);
  assert.equal(Number(row.price), amount * 3800);
  assert.equal(row.price_original_currency, 'USD');
  assert.equal(Number(row.price_original), amount);
}

test('approve: USD rental with POA ticked stays POA and keeps the USD amount', async () => {
  const row = await approve(rental(), deskPatch());
  assertUsdPoa(row);
  assert.equal(row.price_period, 'month');
  assert.equal(row.extra_fields.price_on_application, true);
  assert.equal(row.extra_fields.price_upon_application, true);
  assert.equal(listingPriceQuality(row).ok, true, JSON.stringify(listingPriceQuality(row)));

  // Approving the saved POA listing again does not turn it back into a price.
  assertUsdPoa(await approve(row, deskPatch()));
});

test('approve: POA keeps a corrected or previously stored USD amount', async () => {
  assertUsdPoa(await approve(rental(), deskPatch({ price_original: '1250', price_on_application: 'true' })), 1250);
  const partial = deskPatch();
  delete partial.price_original;
  assertUsdPoa(await approve(rental(), partial));
  assertUsdPoa(await approve(rental(), { price_on_application: true }));

  // A sales POA period behaves the same.
  const sale = await approve(
    rental({ listing_type: 'sale', price_period: 'once' }),
    deskPatch({ listing_type: 'sale', price_period: 'poa' })
  );
  assertUsdPoa(sale);
});

test('approve: USD rental without POA stays in USD and stores the converted search price', async () => {
  const row = await approve(rental(), deskPatch({ price: '3800000', price_on_application: false }));
  assertUsdPriced(row);
  assert.equal(row.extra_fields.price_on_application, false);

  // Typing a canonical UGX price still overrides a leftover POA checkbox.
  const typed = await approve(rental({ price: null, price_on_application: true }), {
    price: '2000000',
    price_original_currency: 'UGX',
    price_period: 'month',
    price_on_application: true
  });
  assert.equal(typed.price_on_application, false);
  assert.equal(Number(typed.price), 2000000);
  assert.equal(typed.price_original_currency, 'UGX');

  // Unticking POA and approving the USD rental restores its USD price.
  const poa = await approve(rental(), deskPatch());
  assertUsdPriced(await approve(poa, deskPatch({ price_on_application: false })));
});

test('approve: POA does not bypass the check for shilling amounts entered as USD', async () => {
  await assert.rejects(
    approve(rental({ title: 'Apartment for rent', description: 'Apartment for rent in Ntinda', extra_fields: {} }),
      deskPatch({ price_original: '9500000' })),
    /looks like a shilling price/
  );
});

test('preview save and bulk approval preserve both POA and priced USD rentals', async () => {
  const saved = staff.normalizeStaffListingPatch(rental(), deskPatch());
  assert.deepEqual(saved.errors, []);
  const poa = { ...rental(), ...saved.patch };
  assertUsdPoa(poa);

  const pricedSaved = staff.normalizeStaffListingPatch(rental(), deskPatch({ price: '3800000', price_on_application: false }));
  assert.deepEqual(pricedSaved.errors, []);
  const priced = { ...rental(), ...pricedSaved.patch };
  assertUsdPriced(priced);

  for (const input of [await approve(rental(), deskPatch()), poa, priced]) {
    const row = { ...input, extra_fields: { ...input.extra_fields } };
    const updates = [];
    const client = {
      async query(sql, values = []) {
        if (/FROM property_images/.test(sql)) {
          return { rows: [{ property_id: ID, url: 'https://media.makaug.com/test/apartment.jpg', slot_key: 'cover', room_label: '' }] };
        }
        if (/UPDATE properties/.test(sql)) {
          updates.push(sql);
          row.status = 'approved';
          const extra = JSON.parse(values[6] || '{}');
          row.extra_fields = { ...row.extra_fields, ...extra };
          return { rows: [{ id: ID, title: row.title, status: row.status }] };
        }
        return { rows: [] };
      }
    };
    const result = await staff.approveStaffBulkFoundOnlineListing(client, { adminAuth: {} }, row);
    assert.equal(result?.status, 'approved');
    assert.equal(updates.length, 1);
    const setClause = updates[0].split('WHERE id')[0].replace(/extra_fields = [\s\S]*/, '');
    assert.doesNotMatch(setClause, /\bprice\w*\s*=/);
    if (input.price_on_application) assertUsdPoa(row);
    else assertUsdPriced(row);
    for (const key of ['price', 'price_on_application', 'price_original', 'price_original_currency', 'price_upon_application']) {
      assert.deepEqual(row.extra_fields[key], input.extra_fields[key]);
    }
  }
});

test('Kabunyata is a canonical Luwero area and can be saved by staff', () => {
  const {
    canonicalizeUgandaLocation,
    resolveCanonicalUgandaLocation,
    canonicalLocationByKey
  } = require('../utils/ugandaLocationRegistry');
  const { isOnUgandaLand } = require('../utils/ugandaLand');
  const { getDistrictLocationTree, normalizeReviewLocationHierarchy } = require('../utils/ugandaLocationHierarchy');

  const place = canonicalLocationByKey('luwero:kabunyata');
  assert.equal(place?.name, 'Kabunyata');
  assert.equal(place.district, 'Luwero');
  assert.equal(place.town, 'Kamira');
  assert.equal(place.lat, 1.05);
  assert.equal(place.lng, 32.7167);
  assert.equal(isOnUgandaLand(place.lat, place.lng), true);

  for (const query of ['Kabunyata', 'Kabunyata, Luwero', 'Luwero Kabunyata']) {
    assert.equal(canonicalizeUgandaLocation(query, 'Luwero')?.key, 'luwero:kabunyata', query);
  }
  assert.equal(resolveCanonicalUgandaLocation('Kabunyata, Luwero').match?.key, 'luwero:kabunyata');

  const kamira = getDistrictLocationTree('Luwero').find((item) => item.city === 'Kamira');
  assert.ok(kamira.neighborhoods.some((item) => item.name === 'Kabunyata'));

  const hierarchy = normalizeReviewLocationHierarchy({
    area: 'Kabunyata, Luwero', district: 'Luwero', neighborhood: 'Kabunyata'
  });
  assert.deepEqual(hierarchy.errors, []);
  assert.equal(hierarchy.canonical.key, 'luwero:kabunyata');

  const saved = staff.normalizeStaffListingPatch(
    { district: 'Luwero', area: 'Luwero', listing_type: 'land', extra_fields: {} },
    { district: 'Luwero', area: 'Kabunyata', neighborhood: 'Kabunyata', city: 'Kamira' }
  );
  assert.deepEqual(saved.errors, []);
  assert.equal(saved.patch.area, 'Kabunyata');
});
