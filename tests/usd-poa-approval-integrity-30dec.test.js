'use strict';

// Synthetic fixtures only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../config/database');
const { applyStatusListingPatchBeforeModeration: approvePatch } = require('../routes/properties')._test;
const staff = require('../routes/staff')._test;
const { listingDataIntegrityReport } = require('../utils/listingDataIntegrity');
const copy = require('../services/publicListingCopy');
const { appendStaffPriceExtraSync } = require('../utils/listingSourcePrice');

const ID = '00000000-0000-4000-8000-000000000003';

function listing(overrides = {}) {
  return {
    id: ID,
    status: 'pending',
    listing_type: 'rent',
    title: 'Two bedroom apartment for rent in Muyenga',
    description: 'Two bedroom apartment for rent in Muyenga, Kampala.',
    property_type: 'Apartment',
    area: 'Muyenga',
    district: 'Kampala',
    price: null,
    price_currency: 'USD',
    price_period: 'month',
    price_original: 550,
    price_original_currency: 'USD',
    price_fx_rate_ugx: null,
    price_on_application: true,
    extra_fields: {
      price_currency: 'UGX',
      price_original: null,
      price_original_currency: 'UGX',
      price_fx_rate_ugx: null,
      price_on_application: true,
      staff_confirmed_listing_type: 'rent'
    },
    ...overrides
  };
}

async function capture(existing, run) {
  const original = db.query;
  const queries = [];
  const row = { ...existing, extra_fields: { ...existing.extra_fields } };
  db.query = async (sql, values = []) => {
    queries.push({ sql: String(sql), values });
    if (/SELECT \* FROM properties WHERE id/.test(sql)) return { rows: [row] };
    if (/UPDATE properties/.test(sql)) {
      for (const match of String(sql).matchAll(/(?:^|[,\s])(\w+) = \$(\d+)/g)) {
        const index = Number(match[2]);
        if (index > 1) row[match[1]] = values[index - 1];
      }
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

function checkSync(update) {
  assert.ok(update, 'expected an update');
  const index = update.sql.indexOf("jsonb_build_object('price_currency'");
  assert.ok(index >= 0, update.sql);
  return update.sql.slice(index).split('WHERE id')[0];
}

test('USD Price on application needs no FX rate, with a monthly, per-area or absent source amount', () => {
  for (const amount of [550, 5.5, null]) {
    const report = listingDataIntegrityReport(listing({ price_original: amount }));
    assert.equal(report.ok, true, JSON.stringify(report.issues));
  }
  const legacy = listingDataIntegrityReport(listing({ price_currency: 'UGX' }));
  assert.ok(!legacy.issue_codes.includes('fx_source_provenance_incomplete'));
});

test('non-POA USD listing with a missing FX rate is still blocked', () => {
  const priced = listing({
    price: 2090000, price_currency: 'UGX', price_on_application: false, extra_fields: {}
  });
  assert.ok(listingDataIntegrityReport(priced).issue_codes.includes('fx_source_provenance_incomplete'));
  const unpriced = listing({ price_currency: 'UGX', price_on_application: false, extra_fields: {} });
  assert.ok(listingDataIntegrityReport(unpriced).issue_codes.includes('fx_source_provenance_incomplete'));
  const leftoverLabel = listing({
    price: 2090000, price_currency: 'UGX', price_on_application: false,
    extra_fields: { source_price_label: 'Price upon application' }
  });
  assert.ok(listingDataIntegrityReport(leftoverLabel).issue_codes.includes('fx_source_provenance_incomplete'));
  const complete = listing({ ...priced, price_fx_rate_ugx: 3800 });
  assert.equal(listingDataIntegrityReport(complete).ok, true, JSON.stringify(listingDataIntegrityReport(complete).issues));
});

test('priced USD listing requires a source amount and accepts a legacy extra_fields amount', () => {
  const base = listing({
    price: 2090000, price_currency: 'UGX', price_on_application: false,
    price_original: null, price_fx_rate_ugx: 3800, extra_fields: {}
  });
  assert.ok(listingDataIntegrityReport(base).issue_codes.includes('fx_source_provenance_incomplete'));
  const legacy = listing({ ...base, extra_fields: { price_original: 550, price_original_currency: 'USD' } });
  assert.ok(!listingDataIntegrityReport(legacy).issue_codes.includes('fx_source_provenance_incomplete'));
});

test('approve and preview save write the source amount to the column and mirror it into extra_fields', async () => {
  const existing = listing({ price_original: null, price_currency: 'UGX', price_original_currency: 'UGX' });
  const patch = {
    price: '', price_original_currency: 'USD', price_original: '5.50',
    price_fx_rate_ugx: '3800', price_period: 'month', price_on_application: true
  };
  const approved = await capture(existing, () => approvePatch({ body: { status: 'approved' } }, ID, existing, patch));
  assert.equal(Number(approved.row.price_original), 5.5);
  assert.equal(approved.row.price_currency, 'USD');
  assert.equal(approved.row.price, null);
  assert.equal(approved.row.price_on_application, true);
  assert.match(checkSync(approved.update), /'price_currency', COALESCE\(\$\d+::text, price_currency\)/);
  assert.match(checkSync(approved.update), /'price_original', \$\d+::numeric/);
  assert.ok(!listingDataIntegrityReport({ ...existing, ...approved.row }).issue_codes.includes('fx_source_provenance_incomplete'));

  const saved = await capture(existing, () => staff.updateStaffEditableListing(
    { body: {}, adminAuth: { role: 'moderator' }, headers: {} }, ID, patch, {}
  ));
  assert.equal(saved.row.price_currency, 'USD');
  assert.equal(Number(saved.row.price_original), 5.5);
  assert.match(checkSync(saved.update), /'price_currency', COALESCE\(\$\d+::text, price_currency\)/);
  assert.equal((saved.update.sql.match(/\bextra_fields\s*=/g) || []).length, 1);

  const normalized = staff.normalizeStaffListingPatch(existing, patch);
  const partial = await capture(existing, () => staff.persistStaffReviewSafeFields(
    { body: {}, headers: {} }, ID, existing, normalized.patch, 'poa', []
  ));
  assert.match(checkSync(partial.update), /'price_currency'/);
});

test('saving unchanged USD Price on application keeps a legacy source amount where it is stored', async () => {
  const existing = listing({
    price_original: null,
    extra_fields: { price_original: 550, price_original_currency: 'USD', price_currency: 'UGX' }
  });
  const patch = { price: '', price_original_currency: 'USD', price_on_application: true };
  const approved = await capture(existing, () => approvePatch({ body: {} }, ID, existing, patch));
  assert.equal(approved.update, undefined);
  const saved = await capture(existing, () => staff.updateStaffEditableListing(
    { body: {}, adminAuth: { role: 'moderator' }, headers: {} }, ID, { ...patch, title: 'New title for the apartment in Muyenga' }, {}
  ));
  assert.equal(saved.row.price_original, null);
  assert.equal(saved.row.extra_fields.price_original, 550);
  assert.equal(require('../utils/listingSourcePrice').listingSourcePrice(saved.row).original, 550);
});

test('unrelated save does not rewrite old currency metadata', () => {
  const parts = ['title = $2'];
  const changed = ['title'];
  appendStaffPriceExtraSync(parts, changed, { price_currency: 'UGX', price_on_application: true });
  assert.deepEqual(parts, ['title = $2']);
});

test('direct, fallback, bulk and direct-publish approvals synchronise currency metadata', () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  assert.equal((read('routes/properties.js').match(/APPROVED_PRICE_EXTRA_SYNC_SQL/g) || []).length, 2);
  assert.equal((read('routes/staff.js').match(/APPROVED_PRICE_EXTRA_SYNC_SQL/g) || []).length, 1);
  assert.equal((read('routes/admin.js').match(/APPROVED_PRICE_EXTRA_SYNC_SQL/g) || []).length, 1);
});

test('public and staff editor titles keep up to 160 characters', () => {
  const title = 'Standalone house for rent along Kiwatule road with three bedrooms and a secure garden';
  const row = {
    title, listing_type: 'rent', property_type: 'House', area: 'Ntinda', district: 'Kampala',
    bedrooms: 3, source: 'found_online_property_source_v1',
    extra_fields: { found_online: true, source: 'found_online_property_source_v1' }
  };
  assert.ok(title.length > 60 && title.length <= 160);
  assert.equal(copy.TITLE_MAX_CHARS, 160);
  assert.equal(copy.cleanListingTitle(row), title);
  assert.equal(copy.buildThirdPartyPublicTitle(row, row.extra_fields), title);
  assert.equal(staff.staffEditorCopy(row, row.extra_fields).title, title);

  const long = copy.cleanListingTitle({ ...row, title: title + ' and ' + 'additional rooms '.repeat(12) });
  assert.ok(long.length <= 160 && long.length > 60, long);
  assert.doesNotMatch(long, /\b(and|with|in)$/);
});
