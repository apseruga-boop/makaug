'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const registry = require('../utils/ugandaLocationRegistry');
const { getDistrictLocationTree, normalizeReviewLocationHierarchy } = require('../utils/ugandaLocationHierarchy');
const vocabulary = require('../utils/propertyTypeVocabulary');
const sourced = require('../services/socialSearchSourcedListingsService');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('Mile 1 and Koranorya can be picked under Mbarara', () => {
  for (const [area, key] of [
    ['Mile 1', 'mbarara:mile 1'],
    ['Mile 1, Mbarara', 'mbarara:mile 1'],
    ['Mile One', 'mbarara:mile 1'],
    ['Koranorya', 'mbarara:koranorya'],
    ['Koranorya, Mbarara', 'mbarara:koranorya'],
    ['Koranorya Market', 'mbarara:koranorya'],
  ]) {
    const location = registry.canonicalizeUgandaLocation(area, 'Mbarara');
    assert.equal(location?.key, key, area);
    assert.equal(location?.district, 'Mbarara', area);
    assert.equal(location?.level, 'area', area);
  }
  const tree = getDistrictLocationTree('Mbarara');
  const town = tree.find((item) => item.city === 'Mbarara');
  for (const name of ['Mile 1', 'Koranorya', 'Kakiika']) {
    assert.ok(town?.neighborhoods.some((item) => item.name === name), name);
  }
  for (const area of ['Mile 1', 'Koranorya']) {
    for (const city of ['Mbarara', 'Mbarara Town']) {
      const result = normalizeReviewLocationHierarchy({
        region: 'Western', district: 'Mbarara', city, area, neighborhood: area
      }, { preferChosenCity: true });
      assert.deepEqual(result.errors, [], area + ' / ' + city);
      assert.equal(result.neighborhood, area);
    }
  }
});

test('clicking a district suggestion fills the district and town instead of doing nothing', () => {
  const app = read('assets/makaug-app.js');
  const start = app.indexOf('function adminReviewChooseCanonicalSuggestion');
  const body = app.slice(start, start + 2500);
  assert.match(body, /adminReviewSuggestionIsDistrict\(candidate\)/);
  assert.match(body, /adminReviewApplyDistrictSuggestion\(candidate\)/);
  assert.match(app, /function adminReviewApplyDistrictSuggestion/);
  assert.match(app, /is a district, so the district/);
});

test('review queue pages from a materialized candidate set', () => {
  const staff = read('routes/staff.js');
  assert.match(staff, /WITH review_queue_candidates AS MATERIALIZED/);
  assert.doesNotMatch(staff, /WITH paged_review_queue AS MATERIALIZED \(\s*SELECT p\.id\s*FROM properties p/);
});

test('a busy database makes the staff preview unavailable, not missing', () => {
  const staff = read('routes/staff.js');
  const start = staff.indexOf('async function loadStaffPropertyPreview');
  const body = staff.slice(start, start + 1800);
  assert.match(body, /property\._fallback_reason/);
  assert.match(body, /error\.status = 503/);
  assert.doesNotMatch(body, /if \(!property \|\| property\._fallback_reason \|\| !property\.id\) return null;/);
});

function imported(text, seed) {
  const item = sourced.normalizeFoundOnlineSourcePost({
    title: text, caption: text, source_text: text, listing_type: seed, platform: 'tiktok', source_url: 'https://example.com/post'
  }, 0);
  return sourced.buildSocialSearchListing(item, null);
}

test('houses and bungalows on a plot are not imported as land', () => {
  const cases = [
    ['Land for sale in Mbarara Mbarara, Uganda - 3 bedroom house for sale on 100x100ft land at Mile 1, Mbarara City, 40 million UGX.', 'sale', 'House'],
    ['4 bedroom house for sale in Kyanja, 15 decimals private mailo, 2 boys quarters, 6 washrooms, 350m UGX', 'sale', 'House'],
    ['3-bed property for sale in Najjera Kira, Uganda - New 3 bedroom bungalow house for sale on Kira-Najjera road, 3 bathrooms, servants quarter, 12 decimals private mailo, 450m UGX.', 'sale', 'Bungalow'],
  ];
  for (const [text, listingType, propertyType] of cases) {
    const row = imported(text);
    assert.equal(row.listing_type, listingType, text);
    assert.equal(row.property_type, propertyType, text);
  }
  assert.equal(vocabulary.detectPropertyTypeEvidence('Plots for sale in Kira, 12 decimals private mailo, 80m').property_type, 'land');
  assert.equal(imported('Plots for sale in Kira, 12 decimals private mailo, 80m, suitable for a 3 bedroom house').listing_type, 'land');
  assert.equal(imported('50x100ft plot for sale in Gayaza, ideal for building a house').listing_type, 'land');
});

test('rental units and apartment blocks for sale are sales, even with a generated rent label', () => {
  for (const seed of [undefined, 'rent']) {
    const units = imported('Property for rent in Mbarara Mbarara, Uganda - 5 rental units for sale in Koranorya, Mbarara at 25M UGX.', seed);
    assert.equal(units.listing_type, 'sale', String(seed));
    const blocks = imported('1-bed property for rent in Kampala Kampala, Uganda - Apartment blocks for sale in Kampala. 2.6 billion UGX for 2 blocks of 16 one-bedroom units, 24m UGX monthly income.', seed);
    assert.equal(blocks.listing_type, 'sale', String(seed));
    assert.equal(imported('2 bedroom house for rent in Kira 800k per month', seed).listing_type, 'rent', String(seed));
  }
});

test('rental income is not used as the selling price', () => {
  assert.equal(imported('apartment for sale location in KAMPALA UGANDA 8 units all occupied monthly income ( 12 million per month ) selling price ( 1. 3 BILLION )').price, 1300000000);
  assert.equal(Number(imported('COMMERCIAL BUILDING FOR SALE IN KIWATULE INCOME: 47M UGX PER MONTH PRICE: 3.7BN UGX').price), 3700000000);
  assert.equal(imported('Apartment blocks for sale in Kampala. 2.6 billion UGX for 2 blocks of 16 one-bedroom units, 24m UGX monthly income.').price, 2600000000);
  assert.equal(imported('2 bedroom apartment for rent in Kira 1.2 million per month').price, 1200000);
  assert.equal(imported('4 bedroom house for sale in Kira 450m UGX').price, 450000000);
});
