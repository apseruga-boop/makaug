'use strict';

// Synthetic fixtures only. A Price on application listing never publishes a
// converted shilling figure, and a moderator who picks USD stores USD as the
// listing currency, including when no USD amount is given.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../config/database');
const { applyStatusListingPatchBeforeModeration: approvePatch } = require('../routes/properties')._test;
const staff = require('../routes/staff')._test;
const seo = require('../services/publicSeoRenderService');
const { listingDataIntegrityReport } = require('../utils/listingDataIntegrity');

const ID = '00000000-0000-4000-8000-000000000002';

function listing(overrides = {}) {
  return {
    id: ID,
    status: 'pending',
    listing_type: 'rent',
    title: 'Three bedroom apartment for rent',
    description: 'Three bedroom apartment for rent in Kampala.',
    area: 'Ntinda',
    district: 'Kampala',
    price: 12967686,
    price_currency: 'UGX',
    price_period: 'month',
    price_original: 3000,
    price_original_currency: 'USD',
    price_fx_rate_ugx: 4323,
    price_on_application: false,
    extra_fields: {},
    ...overrides
  };
}

function deskPatch(overrides = {}) {
  return {
    listing_type: 'rent',
    price: '',
    price_currency: 'UGX',
    price_original_currency: 'USD',
    price_original: '3000',
    price_fx_rate_ugx: '4323',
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
    }
    return { rows: [row] };
  };
  try {
    return (await approvePatch({ body: { status: 'approved' } }, ID, existing, patch)).property;
  } finally {
    db.query = original;
  }
}

test('approve: USD rental with POA stores USD as price_currency and keeps POA', async () => {
  const row = await approve(listing(), deskPatch());
  assert.equal(row.price_currency, 'USD');
  assert.equal(row.price_original_currency, 'USD');
  assert.equal(Number(row.price_original), 3000);
  assert.equal(row.price, null);
  assert.equal(row.price_on_application, true);
});

test('approve: USD picked with POA and no USD amount stores USD', async () => {
  const sale = listing({
    listing_type: 'sale', price: null, price_period: 'once', price_original: null,
    price_original_currency: 'UGX', price_fx_rate_ugx: null
  });
  const patch = { listing_type: 'sale', price: '', price_currency: 'UGX', price_original_currency: 'USD', price_period: 'poa', price_on_application: true };
  const row = await approve(sale, patch);
  assert.equal(row.price_currency, 'USD');
  assert.equal(row.price_original_currency, 'USD');
  assert.equal(row.price, null);
  assert.equal(row.price_on_application, true);

  const noAmount = deskPatch();
  delete noAmount.price_original;
  const rental = await approve(listing(), noAmount);
  assert.equal(rental.price_currency, 'USD');
  assert.equal(rental.price_original_currency, 'USD');
  assert.equal(Number(rental.price_original), 3000);
});

test('approve: priced USD rental and UGX POA keep the canonical currency', async () => {
  const priced = await approve(listing(), deskPatch({ price: '12967686', price_on_application: false }));
  assert.equal(priced.price_currency, 'UGX');
  assert.equal(priced.price_original_currency, 'USD');
  assert.equal(priced.price_on_application, false);

  const ugx = await approve(listing({ price: null, price_original: null, price_original_currency: 'UGX' }),
    { price: '', price_currency: 'UGX', price_original_currency: 'UGX', price_period: 'poa', price_on_application: true });
  assert.equal(ugx.price_currency, 'UGX');
  assert.equal(ugx.price_on_application, true);
});

test('preview save: USD with POA stores USD, including with no USD amount', () => {
  const saved = staff.normalizeStaffListingPatch(listing(), deskPatch());
  assert.deepEqual(saved.errors, []);
  assert.equal(saved.patch.price_currency, 'USD');
  assert.equal(saved.patch.price_original_currency, 'USD');
  assert.equal(saved.patch.price_on_application, true);

  const sale = listing({ listing_type: 'sale', price: null, price_period: 'once', price_original: null, price_original_currency: 'UGX' });
  const empty = staff.normalizeStaffListingPatch(sale, {
    listing_type: 'sale', price: '', price_currency: 'UGX', price_original_currency: 'USD', price_period: 'poa', price_on_application: true
  });
  assert.deepEqual(empty.errors, []);
  assert.equal(empty.patch.price_currency, 'USD');
  assert.equal(empty.patch.price_original_currency, 'USD');
  assert.equal(empty.patch.price ?? null, null);
  assert.equal(empty.patch.price_on_application, true);

  const priced = staff.normalizeStaffListingPatch(listing(), deskPatch({ price: '12967686', price_on_application: false }));
  assert.deepEqual(priced.errors, []);
  assert.equal(priced.patch.price_currency, 'UGX');
});

test('a USD POA listing with no price passes the currency integrity check', () => {
  const report = listingDataIntegrityReport(listing({ price: null, price_currency: 'USD', price_on_application: true, price_fx_rate_ugx: null }));
  assert.ok(!report.issue_codes?.includes('canonical_price_currency_mismatch'), JSON.stringify(report.issue_codes || report.issues));
  const priced = listingDataIntegrityReport(listing({ price_currency: 'USD' }));
  assert.ok((priced.issue_codes || priced.issues.map((i) => i.code)).includes('canonical_price_currency_mismatch'));
});

test('SEO title, description, page price and structured data show POA with no shilling figure', () => {
  const row = listing({ status: 'approved', price: null, price_on_application: true, bedrooms: 3 });
  const mapped = seo.normalizeSeoListingRow(row);
  assert.equal(Number(mapped.price) > 0, false);
  assert.match(seo.propertySeoTitle(mapped), /Price on application/);
  assert.doesNotMatch(seo.propertySeoTitle(mapped), /UGX|USh/);
  assert.equal(seo.priceLabel(mapped), 'Price on application');
  const rendered = seo.renderPropertySeoHtml('<div id="detail-content"></div><footer></footer>', mapped);
  assert.match(rendered.html, /Price on application/);
  assert.doesNotMatch(rendered.html, /UGX\s*[\d.]/);
  assert.doesNotMatch(JSON.stringify(rendered.structuredData || {}), /"offers"/);

  // A priced USD rental still shows today's shilling equivalent.
  const priced = seo.normalizeSeoListingRow(listing({ status: 'approved', bedrooms: 3 }));
  assert.match(seo.propertySeoTitle(priced), /UGX/);
});

test('public USD guide and mortgage estimate are hidden for Price on application', () => {
  const app = fs.readFileSync(path.join(__dirname, '../assets/makaug-app.js'), 'utf8');
  assert.match(app, /if \(p\?\.price_on_application === true \|\| extra\.price_on_application === true\) return "";/);
  assert.match(app, /const showMortgageWidget = \(normalizedType === "sale"[^\n]*&& !detailPriceOnApplication;/);
});

test('migration 317 names its rows and changes only price_currency', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../db/migrations/317_usd_poa_price_currency_30dec.sql'), 'utf8');
  const rollback = fs.readFileSync(path.join(__dirname, '../scripts/rollback-317-usd-poa-price-currency-30dec.sql'), 'utf8');
  const updates = sql.split(/\nUPDATE /).slice(1);
  assert.equal(updates.length, 2);
  for (const update of updates) {
    assert.match(update, /SET price_currency = 'USD'/);
    assert.match(update, /WHERE id (=|IN)/);
    assert.match(update, /price_on_application = true/);
    assert.match(update, /price_currency = 'UGX'/);
    assert.doesNotMatch(update.split('WHERE')[0], /price\s*=|price_original|price_on_application\s*=/);
  }
  assert.match(rollback, /SET price_currency = 'UGX'/);
  assert.doesNotMatch(sql + rollback, /\+?\d{9,}/);
});
