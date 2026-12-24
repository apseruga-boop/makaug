'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseListingFacts,
  decideVideoCaptionApproval,
  factsFromListing,
} = require('../services/videoCaptionOcrService');
const { detectPropertyTypeEvidence } = require('../utils/propertyTypeVocabulary');
const { resolveCanonicalUgandaLocationFromText } = require('../utils/ugandaLocationRegistry');

test('video OCR treats Ugandan "flat house" as house, not apartment, and does not block approval', () => {
  const ocrText = 'Quick deal Flat house for sale Located Munyonyo Seated on 18 decimals With private mailo land title on 820m ugx 5 bedrooms';
  const facts = parseListingFacts(ocrText);
  assert.equal(facts.type, 'house');
  assert.equal(facts.beds, 5);
  assert.equal(facts.decimals, 18);
  assert.equal(facts.price, 820000000);
  assert.equal(facts.location?.name, 'Munyonyo');

  const decision = decideVideoCaptionApproval({
    record: { status: 'done', ocr_text: ocrText, conflicts: [] },
    property: {
      title: '5-bed house for sale in Munyonyo',
      property_type: 'house',
      listing_type: 'sale',
      price: 820000000,
      bedrooms: 5,
      area: 'Munyonyo',
      district: 'Kampala',
      land_size_value: 18,
      land_size_unit: 'decimals',
      extra_fields: {},
    },
  });
  assert.equal(decision.blocked, false);
  assert.deepEqual(decision.conflicts, []);
});

test('standalone "flat" still parses as apartment while "flat house" and "flat land" do not', () => {
  assert.equal(parseListingFacts('2 bedroom flat for rent in Ntinda UGX 1.5m').type, 'apartment');
  assert.equal(parseListingFacts('Modern flat-house for sale in Kira 350m').type, 'house');
  assert.equal(parseListingFacts('Flat land for sale in Mukono 2 acres 90m').type, 'land');

  const vocabFlatHouse = detectPropertyTypeEvidence('Flat house for sale in Munyonyo 5 bedrooms');
  assert.equal(vocabFlatHouse.property_type, 'house');
  const vocabFlat = detectPropertyTypeEvidence('2 bedroom flat for rent in Kololo');
  assert.equal(vocabFlat.property_type, 'apartment');
});

test('Nabingo spelling resolves to Nabbingo, Wakiso, and road corridors do not trigger false district conflicts', () => {
  const resolved = resolveCanonicalUgandaLocationFromText('house for sale along Masaka road. Nabingo just walkable distance from tarmac');
  assert.equal(resolved.status, 'matched');
  assert.equal(resolved.match?.name, 'Nabbingo');
  assert.equal(resolved.match?.district, 'Wakiso');

  const ocrText = 'HOUSE ON QUICK SALE house for sale along Masaka road. Nabingo just walkable distance from tarmac. Asking price is 85m';
  const facts = parseListingFacts(ocrText);
  assert.equal(facts.location?.name, 'Nabbingo');
  assert.equal(facts.type, 'house');
  assert.equal(facts.price, 85000000);

  const decision = decideVideoCaptionApproval({
    record: { status: 'done', ocr_text: ocrText, conflicts: [] },
    property: {
      title: 'House for sale in Nabbingo',
      property_type: 'house',
      listing_type: 'sale',
      price: 85000000,
      area: 'Nabbingo',
      district: 'Wakiso',
      extra_fields: {},
    },
  });
  assert.equal(decision.blocked, false);
  assert.deepEqual(decision.conflicts, []);

  // Even when the village name is unknown, "along Masaka road" alone must not claim Masaka district.
  const roadOnly = parseListingFacts('House for sale along Masaka road near a small trading centre asking 90m');
  assert.equal(roadOnly.location, null);

  // Explicit mention of Masaka as the location (not a road) still resolves to Masaka.
  const inMasaka = parseListingFacts('House for sale in Masaka town asking 90m');
  assert.equal(inMasaka.location?.name, 'Masaka');
});

test('factsFromListing does not pair UGX price column with USD original currency', () => {
  const withOriginal = factsFromListing({
    title: 'Apartment for rent in Buziga',
    property_type: 'apartment',
    price: 4940000,
    price_currency: 'UGX',
    price_original: 1300,
    price_original_currency: 'USD',
    area: 'Buziga',
    extra_fields: {},
  });
  assert.equal(withOriginal.price, 1300);
  assert.equal(withOriginal.currency, 'USD');

  const withoutOriginal = factsFromListing({
    title: 'Apartment for rent in Buziga',
    property_type: 'apartment',
    price: 4940000,
    price_currency: 'UGX',
    price_original_currency: 'USD',
    area: 'Buziga',
    extra_fields: {},
  });
  assert.equal(withoutOriginal.price, 4940000);
  assert.equal(withoutOriginal.currency, 'UGX');
});
