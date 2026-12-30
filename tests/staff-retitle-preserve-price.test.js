'use strict';

// Synthetic fixtures only.
const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../config/database');
const { applyStatusListingPatchBeforeModeration: approvePatch } = require('../routes/properties')._test;
const staff = require('../routes/staff')._test;
const copy = require('../services/publicListingCopy');
const seo = require('../services/publicSeoRenderService');

const ID = '00000000-0000-4000-8000-000000000004';
const req = { body: {}, adminAuth: { role: 'moderator' }, headers: {} };

function listing(overrides = {}) {
  return {
    id: ID,
    status: 'approved',
    listing_type: 'sale',
    title: 'Apartment block for sale in the city',
    description: 'Large residential building with several apartments.',
    property_type: 'Apartment',
    area: 'Kololo',
    district: 'Kampala',
    source: 'found_online_property_source_v1',
    price: null,
    price_currency: 'USD',
    price_original_currency: 'UGX',
    price_original: null,
    price_fx_rate_ugx: null,
    price_fx_as_of: null,
    price_on_application: true,
    price_period: 'once',
    price_unit: 'total',
    ...overrides,
    extra_fields: {
      found_online: true,
      price_currency: 'UGX',
      price_original_currency: 'UGX',
      price_original: null,
      price_fx_rate_ugx: 3800,
      ...(overrides.extra_fields || {})
    }
  };
}

function form(row, title) {
  const extra = row.extra_fields || {};
  const currency = String(row.price_original_currency || extra.price_original_currency || 'UGX').toUpperCase() === 'USD' ? 'USD' : 'UGX';
  const original = row.price_original ?? extra.price_original;
  const periods = { month: 'mo', year: 'yr', week: 'wk', semester: 'sem' };
  return {
    title,
    description: row.description,
    listing_type: row.listing_type,
    property_type: row.property_type,
    price: row.price ? String(row.price) : '',
    price_currency: 'UGX',
    price_original_currency: currency,
    ...(currency === 'USD' && original != null ? {
      price_original: String(original),
      price_fx_rate_ugx: String(row.price_fx_rate_ugx ?? extra.price_fx_rate_ugx ?? 3800)
    } : {}),
    price_period: periods[row.price_period] || row.price_period,
    price_unit: row.price_unit || 'total',
    price_on_application: row.price_on_application === true
  };
}

async function capture(existing, run) {
  const original = db.query;
  const queries = [];
  const row = { ...existing, extra_fields: { ...existing.extra_fields } };
  db.query = async (sql, values = []) => {
    const text = String(sql);
    queries.push({ sql: text, values });
    if (/SELECT \* FROM properties WHERE id/.test(text)) return { rows: [{ ...row, extra_fields: { ...row.extra_fields } }] };
    if (/UPDATE properties/.test(text)) {
      for (const match of text.matchAll(/(?:^|[,\s])(\w+) = \$(\d+)/g)) {
        const index = Number(match[2]);
        if (index <= 1) continue;
        else row[match[1]] = values[index - 1];
      }
      const extraMatch = /extra_fields = COALESCE\(extra_fields, '\{\}'::jsonb\) \|\| \$(\d+)::jsonb/.exec(text);
      if (extraMatch) row.extra_fields = { ...row.extra_fields, ...JSON.parse(values[Number(extraMatch[1]) - 1]) };
    }
    return { rows: [row], rowCount: 1 };
  };
  try {
    await run();
  } finally {
    db.query = original;
  }
  return { row, queries, update: queries.find((q) => /UPDATE properties/.test(q.sql)) };
}

const priceColumns = ['price', 'price_currency', 'price_original_currency', 'price_original', 'price_fx_rate_ugx',
  'price_fx_as_of', 'price_on_application', 'price_period', 'price_unit'];
const priceExtra = ['price', 'price_currency', 'price_original_currency', 'price_original', 'price_fx_rate_ugx',
  'price_fx_as_of', 'price_on_application', 'price_upon_application', 'price_status', 'price_label', 'price_quality', 'price_unit'];

function assertPriceUntouched(before, result) {
  assert.ok(result.update, 'expected the title to be saved');
  for (const key of priceColumns) {
    assert.doesNotMatch(result.update.sql, new RegExp('(?:SET|,)\\s*' + key + '\\s*='), key + ' was written');
    assert.deepEqual(result.row[key], before[key], key);
  }
  for (const key of priceExtra) {
    assert.deepEqual(result.row.extra_fields[key], before.extra_fields[key], 'extra_fields.' + key);
  }
  assert.doesNotMatch(result.update.sql, /jsonb_build_object\('price_currency'/);
}

const fixtures = {
  'USD POA after migration 317, with legacy UGX source currency': () => listing(),
  'USD POA with a source amount': () => listing({
    listing_type: 'rent', price_period: 'month', price_original_currency: 'USD', price_original: 3000,
    extra_fields: { price_currency: 'USD', price_original_currency: 'USD', price_original: 3000, price_fx_rate_ugx: null }
  }),
  'USD POA with a default exchange rate in the editor': () => listing({
    price_original_currency: 'USD', price_original: null,
    extra_fields: { price_currency: 'USD', price_original_currency: 'USD', price_fx_rate_ugx: null }
  }),
  'converted USD price': () => listing({
    price: '380000000', price_currency: 'UGX', price_on_application: false,
    price_original_currency: 'USD', price_original: 100000, price_fx_rate_ugx: 3800,
    price_fx_as_of: '2026-12-01T00:00:00.000Z',
    extra_fields: { price_currency: 'UGX', price_original_currency: 'USD', price_original: 100000 }
  }),
  'UGX price': () => listing({
    price: 250000000, price_currency: 'UGX', price_on_application: false,
    price_original: 250000000, price_unit: null,
    extra_fields: { price_fx_rate_ugx: null }
  }),
  'UGX POA': () => listing({
    price_currency: 'UGX', price_original_currency: 'UGX', extra_fields: {}
  })
};

for (const [name, make] of Object.entries(fixtures)) {
  test('title-only saves preserve every price field: ' + name, async () => {
    const before = make();
    for (const patch of [{ title: 'Renovated apartments for sale in Kololo' }, form(before, 'Renovated apartments for sale in Kololo')]) {
      const saved = await capture(before, () => staff.updateStaffEditableListing(req, ID, patch, {}));
      assert.equal(saved.row.title, 'Renovated apartments for sale in Kololo');
      assert.equal(saved.row.extra_fields.staff_edited_title, 'Renovated apartments for sale in Kololo');
      assertPriceUntouched(before, saved);

      if (before.price_currency === 'USD' && before.price_on_application === true) {
        const approved = await capture(before, () => approvePatch({ body: { status: 'approved' } }, ID, before, patch));
        assert.equal(approved.row.title, 'Renovated apartments for sale in Kololo');
        assertPriceUntouched(before, approved);
      }
    }
  });
}

test('partial save after a location error preserves an unchanged price', async () => {
  const before = listing();
  // The normalize step is exercised through the full save, which routes a
  // location error to the partial save.
  const patch = { ...form(before, 'Renovated apartments for sale in Kololo'), area: 'Unknown', district: 'Kampala' };
  let saved;
  saved = await capture(before, async () => {
    try {
      await staff.updateStaffEditableListing(req, ID, { ...patch, area: 'Entebbe', district: 'Kampala' }, {});
    } catch (error) {
      assert.equal(error.status, 400);
    }
  });
  assert.ok(saved.queries.some((q) => /staff_listing_preview_partial_saved/.test(q.sql)), 'expected partial save');
  assertPriceUntouched(before, saved);
});

test('intentional price and currency edits are still saved', async () => {
  const usd = fixtures['USD POA with a source amount']();
  const toUgx = await capture(usd, () => staff.updateStaffEditableListing(req, ID, {
    ...form(usd, usd.title),
    price: '5000000', price_original_currency: 'UGX', price_original: undefined,
    price_on_application: false
  }, {}));
  assert.equal(Number(toUgx.row.price), 5000000);
  assert.equal(toUgx.row.price_currency, 'UGX');
  assert.equal(toUgx.row.price_on_application, false);

  const ugx = fixtures['UGX POA']();
  const toUsd = await capture(ugx, () => staff.updateStaffEditableListing(req, ID, {
    ...form(ugx, ugx.title), price_original_currency: 'USD'
  }, {}));
  assert.equal(toUsd.row.price_currency, 'USD');
  assert.equal(toUsd.row.price_original_currency, 'USD');

  const changeAmount = listing({ price_original_currency: 'USD', price_original: 3000 });
  const changed = await capture(changeAmount, () => staff.updateStaffEditableListing(req, ID, {
    ...form(changeAmount, changeAmount.title), price_original: '3500'
  }, {}));
  assert.equal(Number(changed.row.price_original), 3500);

  const changePeriod = fixtures['UGX price']();
  const period = await capture(changePeriod, () => staff.updateStaffEditableListing(req, ID, {
    ...form(changePeriod, changePeriod.title), price_period: 'neg'
  }, {}));
  assert.equal(period.row.price_period, 'neg');

  const changeUnit = fixtures['UGX price']();
  const unit = await capture(changeUnit, () => staff.updateStaffEditableListing(req, ID, {
    ...form(changeUnit, changeUnit.title), price_unit: 'per_acre'
  }, {}));
  assert.equal(unit.row.price_unit, 'per_acre');
  assert.equal(unit.row.price_currency, 'UGX');
});

test('an already saved staff title about a duplex penthouse is public in the API and page', () => {
  const title = '4-bedroom duplex penthouse for rent in Kololo, near the mall';
  const row = listing({
    title, listing_type: 'rent', price_period: 'month', bedrooms: 4,
    extra_fields: { staff_corrected_fields: ['description', 'title'] }
  });
  assert.equal(copy.publicListingTitleContradictsFacts(row, title), false);
  assert.equal(copy.buildThirdPartyPublicTitle(row, row.extra_fields), title);
  assert.equal(copy.cleanListingTitle(row), title);
  const page = seo.normalizeSeoListingRow({ ...row, copy_extra: row.extra_fields });
  assert.equal(seo.propertyPublicHeading(page), title);
  assert.ok(seo.propertySeoTitle(page).startsWith(title));
});

test('public API and page titles follow a newly saved editor title', async () => {
  const before = listing();
  for (const title of [
    '4-bedroom duplex penthouse for sale in Kololo',
    'Commercial building with 24 units for sale in Kololo',
    'Villa and apartments for sale in Kololo'
  ]) {
    const saved = await capture(before, () => staff.updateStaffEditableListing(req, ID, form(before, title), {}));
    assert.equal(copy.buildThirdPartyPublicTitle(saved.row, saved.row.extra_fields), title);
    assert.equal(copy.cleanListingTitle({ ...saved.row, source: '' }), title);
    const page = seo.normalizeSeoListingRow({ ...saved.row, copy_extra: saved.row.extra_fields });
    assert.equal(page.title, title);
    assert.equal(seo.propertyPublicHeading(page), title);
    assert.ok(seo.propertySeoTitle(page).startsWith(title));
  }
});

test('older contradictory staff titles and unreviewed creator titles keep their fallback', () => {
  const legacy = listing({
    title: 'Land for sale in Kololo', property_type: 'House',
    extra_fields: { staff_corrected_fields: ['title'] }
  });
  assert.notEqual(copy.buildThirdPartyPublicTitle(legacy, legacy.extra_fields), legacy.title);

  const stale = listing({
    title: 'Land for sale in Kololo', property_type: 'House',
    extra_fields: { staff_corrected_fields: ['title'], staff_edited_title: 'House for sale in Kololo' }
  });
  assert.notEqual(copy.buildThirdPartyPublicTitle(stale, stale.extra_fields), stale.title);

  const creator = listing({ title: 'Land for sale in Kololo', property_type: 'House' });
  assert.notEqual(copy.buildThirdPartyPublicTitle(creator, creator.extra_fields), creator.title);
});
