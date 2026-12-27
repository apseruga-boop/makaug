'use strict';

// 27 Dec 2026: a genuine USD 5,000,000 commercial building ("selling $5m")
// could not be approved because any USD original above 3,000,000 was treated
// as a shilling figure. Above USD 3,000,000 is now allowed only when the
// listing text writes that same figure as dollars and the shilling value is
// sensible for the category. Synthetic fixtures only.

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  propertyPriceMetadata,
  usdOriginalLooksLikeShillings,
  dollarAmountsWrittenInText
} = require('../utils/propertyPriceCurrency');
const { listingPriceQuality } = require('../utils/listingPriceQuality');
const { normalizeStaffListingPatch } = require('../routes/staff')._test;

const RATE = Number(process.env.USD_TO_UGX_RATE || 3800);
const USD_BLOCK = /USD amount above 3,000,000 looks like a shilling price/;

const NTINDA_CAPTION = 'Commercial building for sale in ntinda making 150m selling $5m @all';
const ntindaRow = () => ({
  listing_type: 'commercial',
  transaction_type: 'sale',
  price: 5_000_000 * RATE,
  price_period: 'once',
  price_original: 5_000_000,
  price_original_currency: 'USD',
  price_fx_rate_ugx: RATE,
  title: 'Commercial building for sale in Ntinda',
  description: 'Commercial building for sale in Ntinda, Kampala. The property is making 150 million and is priced at $5 million.',
  area: 'Ntinda',
  district: 'Kampala',
  extra_fields: { source_caption: NTINDA_CAPTION }
});

test('helper: dollar figures written in text are read, shilling figures are not', () => {
  assert.deepEqual(dollarAmountsWrittenInText(NTINDA_CAPTION), [5_000_000]);
  assert.deepEqual(dollarAmountsWrittenInText('priced at $5 million'), [5_000_000]);
  assert.deepEqual(dollarAmountsWrittenInText('USD 3,500,000'), [3_500_000]);
  assert.deepEqual(dollarAmountsWrittenInText('office block $3.5m'), [3_500_000]);
  assert.deepEqual(dollarAmountsWrittenInText('asking 5,000,000 USD'), [5_000_000]);
  assert.deepEqual(dollarAmountsWrittenInText('UGX 5,000,000 only'), []);
});

test('helper: genuine dollar prices above 3M are not shillings; typos still are', () => {
  assert.equal(usdOriginalLooksLikeShillings(2_000_000, '', {}), false);
  assert.equal(usdOriginalLooksLikeShillings(5_000_000, NTINDA_CAPTION, { category: 'commercial', convertedUgx: 5_000_000 * RATE }), false);
  assert.equal(usdOriginalLooksLikeShillings(3_500_000, 'Office block for sale $3.5m', { category: 'commercial' }), false);
  assert.equal(usdOriginalLooksLikeShillings(3_500_000, 'Office block for sale USD 3,500,000', { category: 'commercial' }), false);
  // No dollar indicator for this figure: a UGX 5M price mislabelled as USD.
  assert.equal(usdOriginalLooksLikeShillings(5_000_000, 'House for sale 5,000,000', { category: 'sale' }), true);
  // A different dollar figure does not vouch for this amount.
  assert.equal(usdOriginalLooksLikeShillings(5_000_000, 'Rent $1,000 a month', { category: 'commercial' }), true);
  // "$800m" written as dollars, but 800M dollars is over UGX 1 trillion.
  assert.equal(usdOriginalLooksLikeShillings(800_000_000, 'Luxury residence $800m', { category: 'sale', convertedUgx: 800_000_000 * RATE }), true);
  assert.equal(usdOriginalLooksLikeShillings(800_000_000, 'Luxury residence for sale', { category: 'sale' }), true);
});

test('price quality: Ntinda-style USD 5,000,000 commercial listing is approvable', () => {
  const q = listingPriceQuality(ntindaRow());
  assert.equal(q.hard_reasons.includes('usd_original_looks_like_ugx'), false, JSON.stringify(q));
  assert.equal(q.blocked_even_with_override, false);
});

test('price quality: real $3.5m / USD 3,500,000 commercial listing is allowed', () => {
  for (const text of ['Office block for sale $3.5m', 'Office block for sale USD 3,500,000']) {
    const q = listingPriceQuality({ ...ntindaRow(), price: 3_500_000 * RATE, price_original: 3_500_000, title: 'Office block for sale', description: text, extra_fields: {} });
    assert.equal(q.hard_reasons.includes('usd_original_looks_like_ugx'), false, text);
  }
});

test('price quality: USD 800,000,000 stays blocked', () => {
  for (const text of ['Luxury residence for sale', 'Luxury residence for sale $800m']) {
    const q = listingPriceQuality({ listing_type: 'sale', price: 800_000_000 * RATE, price_period: 'once', price_original: 800_000_000, price_original_currency: 'USD', description: text });
    assert.equal(q.hard_reasons.includes('usd_original_looks_like_ugx'), true, text);
  }
});

test('price quality: USD 5,000,000 with no dollar indicator stays blocked', () => {
  const q = listingPriceQuality({ ...ntindaRow(), title: 'Commercial building for sale', description: 'Commercial building for sale in Ntinda, 5,000,000', extra_fields: {} });
  assert.equal(q.hard_reasons.includes('usd_original_looks_like_ugx'), true);
});

test('preview save: Ntinda-style USD 5,000,000 saves and converts', () => {
  const { patch, errors } = normalizeStaffListingPatch(ntindaRow(), {
    price_original_currency: 'USD',
    price_original: 5_000_000
  });
  assert.equal(errors.some((e) => USD_BLOCK.test(e)), false, JSON.stringify(errors));
  assert.equal(Number(patch.price), 5_000_000 * RATE);
});

test('preview save: USD 3,500,000 written as dollars saves', () => {
  const existing = { ...ntindaRow(), price_original: 3_500_000, price: 3_500_000 * RATE, description: 'Office block for sale USD 3,500,000', extra_fields: {} };
  const { patch, errors } = normalizeStaffListingPatch(existing, { price_original_currency: 'USD', price_original: 3_500_000 });
  assert.equal(errors.some((e) => USD_BLOCK.test(e)), false, JSON.stringify(errors));
  assert.equal(Number(patch.price), 3_500_000 * RATE);
});

test('preview save: shilling-looking USD amounts are still refused', () => {
  const noDollar = normalizeStaffListingPatch({ ...ntindaRow(), title: 'Commercial building', description: 'Commercial building for sale', extra_fields: {} }, { price_original_currency: 'USD', price_original: 5_000_000 });
  assert.equal(noDollar.errors.some((e) => USD_BLOCK.test(e)), true);
  const huge = normalizeStaffListingPatch({ listing_type: 'sale', price_period: 'once', description: 'Luxury residence $800m' }, { price_original_currency: 'USD', price_original: 800_000_000 });
  assert.equal(huge.errors.some((e) => USD_BLOCK.test(e)), true);
  const plain = normalizeStaffListingPatch({ listing_type: 'sale', price_period: 'once', description: 'House for sale' }, { price_original_currency: 'USD', price_original: 9_500_000 });
  assert.equal(plain.errors.some((e) => USD_BLOCK.test(e)), true);
});

test('approval save: status listing patch uses the same rule', async () => {
  const db = require('../config/database');
  const originalQuery = db.query;
  db.query = async (sql, values) => ({ rows: [{ id: values?.[0], ...(values ? {} : {}) }] });
  try {
    const { applyStatusListingPatchBeforeModeration } = require('../routes/properties')._test;
    assert.equal(typeof applyStatusListingPatchBeforeModeration, 'function');
    const usdPatch = { price_original_currency: 'USD', price_original: 5_000_000 };
    const ok = await applyStatusListingPatchBeforeModeration({}, 'test-id', ntindaRow(), usdPatch);
    assert.ok(ok.changed_fields.includes('price'), JSON.stringify(ok.changed_fields));

    await assert.rejects(
      applyStatusListingPatchBeforeModeration({}, 'test-id', { ...ntindaRow(), title: 'Commercial building', description: 'Commercial building for sale', extra_fields: {} }, usdPatch),
      USD_BLOCK
    );
    await assert.rejects(
      applyStatusListingPatchBeforeModeration({}, 'test-id', { listing_type: 'sale', price_period: 'once', description: 'Luxury residence $800m' }, { price_original_currency: 'USD', price_original: 800_000_000 }),
      USD_BLOCK
    );
    const small = await applyStatusListingPatchBeforeModeration({}, 'test-id', { listing_type: 'rent', price_period: 'month' }, { price_original_currency: 'USD', price_original: 2_000 });
    assert.ok(small.changed_fields.includes('price'));
  } finally {
    db.query = originalQuery;
  }
});

test('WhatsApp intake: "$5m" is read as dollars; "$850,000,000" is still refused', () => {
  const five = propertyPriceMetadata('$5m');
  assert.equal(five.price_original_currency, 'USD');
  assert.equal(five.price_original, 5_000_000);
  assert.equal(five.price, 5_000_000 * RATE);
  const words = propertyPriceMetadata('selling $5 million');
  assert.equal(words.price_original, 5_000_000);
  const absurd = propertyPriceMetadata('$850,000,000');
  assert.equal(absurd.rejection_reason, 'usd_original_looks_like_ugx');
  const kira = propertyPriceMetadata('$800m');
  assert.equal(kira.rejection_reason, 'usd_original_looks_like_ugx');
});
