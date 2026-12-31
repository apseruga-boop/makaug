'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const sourced = require('../services/socialSearchSourcedListingsService');
const { listingDataIntegrityReport } = require('../utils/listingDataIntegrity');

function imported(text, seed, options) {
  const item = sourced.normalizeFoundOnlineSourcePost({
    title: text, caption: text, source_text: text, listing_type: seed,
    platform: 'tiktok', source_url: 'https://example.com/post'
  }, 0, options);
  return { item, listing: sourced.buildSocialSearchListing(item, null) };
}

function expectType(text, propertyType, listingType, seed) {
  const result = imported(text, seed);
  assert.equal(result.listing.property_type, propertyType, text);
  assert.equal(result.listing.listing_type, listingType, text);
  return result;
}

test('whole houses for sale win over self-contained rooms and staff quarters', () => {
  const cases = [
    '5 bedrooms, 6 bathrooms house for sale in Kampala at asking price UGX 900 million, seated on 25 decimals with a self contained staff quarters.',
    '4 bedrooms, 5 bathrooms house for sale in Kampala at UGX 800 million, seated on 18 decimals with self-contained rooms.',
    'NEW CLASSY HOME FOR SALE IN KAMPALA. 8BEDROOMS SELF CONTAINED, KITCHEN, BOYS QUARTERS ON 25 DECIMALS. PRICE UGX 700 MILLION.',
    'BRAND NEW HOUSE FOR SALE IN KAMPALA. 4BEDROOMS SELF CONTAINED AND BOYS QUARTERS ON 20 DECIMALS. PRICE UGX 600 MILLION.',
    '3 BEDROOM HOUSE FOR SALE IN KAMPALA. 3 spacious self-contained bedrooms. Outside quarters. Situated on 12 decimals of land. Price UGX 300 million.',
    'New classy home for sale in Kampala: 8 bedrooms self contained, kitchen, boys quarters on 25 decimals, asking UGX 750 million.',
    'The 5 bedrooms house for sale in Kampala at UGX 950 million, seated on 16 decimals with a self contained staff quarters.',
    '6 bedrooms | 8 bathrooms house with 2 living rooms for sale in Kampala at UGX 850 million. Seated on 25 decimals with self contained staff quarters.'
  ];
  for (const text of cases) expectType(text, 'House', 'sale', 'land');
});

test('houses and mansions for sale on plots are sale listings', () => {
  const cases = [
    ['Land for sale in Kampala Kampala, Uganda - Brand new house for sale in Kampala, 50x100ft, ready land title, selling price 65m.', 'House'],
    ['MANSION FOR SALE IN KAMPALA AT UGX 1.8 BILLION. 5-bedroom mansion on 50 DECIMALS (HALF ACRE), home office, 2 boys quarters.', 'Mansion'],
    ['HOUSE FOR SALE IN KAMPALA AT 95M SEATED ON 12 DECIMALS', 'House'],
    ['house for sale in Kampala near the main road. Kampala, Uganda - Plot with existing house for sale in Kampala near the main road', 'House'],
    ['house for sale in Kampala At 170m titled land', 'House'],
    ['Villa for sale in Kampala on 20 decimals, ready land title, price UGX 500 million', 'Villa']
  ];
  for (const [text, type] of cases) {
    const { listing } = expectType(text, type, 'sale', 'land');
    const report = listingDataIntegrityReport({ ...listing, source_text: text });
    assert.equal(report.issue_codes.includes('category_conflicts_with_source_evidence'), false, text);
  }
});

test('rentals on urgent sale are sales at the asking price', () => {
  const text = 'Property for rent in Kampala Kampala, Uganda - Rentals on urgent sale making Shs 2,800,000 monthly, full of tenants, asking price ugx 190 millions';
  for (const seed of [undefined, 'rent']) {
    const { listing } = expectType(text, 'House', 'sale', seed);
    assert.equal(Number(listing.price), 190000000);
    assert.equal(listing.price_period, 'once');
    const report = listingDataIntegrityReport({ ...listing, source_text: text });
    assert.equal(report.issue_codes.includes('category_ambiguous'), false);
    assert.equal(report.issue_codes.includes('category_conflicts_with_source_evidence'), false);
  }
});

test('commercial building for sale remains a commercial property', () => {
  const { listing } = expectType('COMMERCIAL BUILDING FOR SALE IN KAMPALA INCOME: 47M UGX PER MONTH PRICE: 3.7BN UGX READY PRIVATE MAILO LAND TITLE', 'Commercial building', 'commercial');
  assert.equal(listing.transaction_type, 'sale');
  assert.equal(Number(listing.price), 3700000000);
  expectType('Commercial plot for sale in Kampala, 50 decimals with land title, price UGX 200 million', 'Land', 'land');
});

test('rooms, rentals and vacant land keep their categories', () => {
  expectType('Self contained room for rent in Kampala, 300,000 per month', 'Room', 'rent');
  expectType('3 double rooms and 1 single room for sale in Kampala at 85m UGX, near a 3 bedroom house', 'Room', 'sale');
  expectType('2 bedroom house for rent in Kampala, self contained, 1.2 million per month', 'Room', 'rent');
  expectType('50x100ft plot for sale in Kampala, ideal for building a 3 bedroom house', 'Land', 'land');
  expectType('Plots for sale in Kampala, 12 decimals private mailo, 80m, suitable for a 3 bedroom house', 'Land', 'land');
  expectType('Land for sale in Kampala, 20 decimals, price UGX 100 million', 'Land', 'land');
});

test('reprocessing existing imports keeps the previous classification', () => {
  const text = '3 BEDROOM HOUSE FOR SALE IN KAMPALA. 3 spacious self-contained bedrooms. Price UGX 300 million.';
  const { listing } = imported(text, undefined, { preserveExistingClassification: true });
  assert.equal(listing.property_type, 'Room');
});
