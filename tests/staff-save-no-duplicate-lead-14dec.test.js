'use strict';

// 14 Dec 2026: saving the staff desk form put a generated opening line in
// front of descriptions staff had written: "Apartment for sale in Bunga. Block
// of 8 apartments for sale in Bunga…" (9820DE) and "3-bed apartment for sale in
// Naalya. 3-bedroom, 2-bathroom condominium unit…" (BC5C2C).
const test = require('node:test');
const assert = require('node:assert/strict');

const { applyStaffCopyCleanupToPatch, staffEditorCopy } = require('../routes/staff')._test;
const copy = require('../utils/pastedListingCopy');

const BUNGA_TEXT = 'Block of 8 apartments for sale in Bunga, off Gaba Road, Kampala, listed at UGX 950,000,000 (negotiable). All 8 units are occupied, generating monthly rental income of UGX 10,000,000. Contact Kazi Honest to confirm current availability, full specifications and viewing arrangements.';
const NAALYA_TEXT = '3-bedroom, 2-bathroom condominium unit for sale in Naalya, Wakiso, listed at UGX 170,000,000. Offered as a bank sale, with a private mailo land title. Contact Kazi Honest to confirm current availability, full specifications and viewing arrangements.';

const bunga = (extra = {}) => ({
  id: 'p1', title: '8-unit apartment block for sale in Bunga', description: BUNGA_TEXT,
  area: 'Bunga', district: 'Kampala', listing_type: 'sale', property_type: 'apartment', bedrooms: null,
  price: 950000000, price_period: 'once', extra_fields: extra
});
const naalya = (extra = {}) => ({
  id: 'p2', title: '3-bedroom condominium unit for sale in Naalya', description: NAALYA_TEXT,
  area: 'Naalya', district: 'Wakiso', listing_type: 'sale', property_type: 'Apartment', bedrooms: 3,
  price: 170000000, price_period: 'once', extra_fields: extra
});

// Save the form N times, each time from what the last save stored.
function saveRepeatedly(row, times = 3) {
  let current = { ...row };
  for (let i = 0; i < times; i += 1) {
    const patch = applyStaffCopyCleanupToPatch(current, { title: current.title, description: current.description });
    current = { ...current, ...patch };
  }
  return current.description;
}

test('re-saving a description staff wrote leaves it exactly as written', () => {
  const staff = { staff_corrected_fields: ['title', 'description'] };
  assert.equal(saveRepeatedly(bunga(staff)), BUNGA_TEXT);
  assert.equal(saveRepeatedly(naalya(staff)), NAALYA_TEXT);
});

test('a description that already opens with its own listing line gets no generated line (new format)', () => {
  assert.equal(saveRepeatedly(bunga()), BUNGA_TEXT);
  assert.equal(saveRepeatedly(naalya()), NAALYA_TEXT);
  const intake = {
    id: 'p3', title: '5-bed property for sale in Namulanda', area: 'Namulanda', district: 'Wakiso', listing_type: 'sale',
    property_type: 'house', bedrooms: 5, price: 400000000, price_period: 'once', extra_fields: {},
    description: '5-bedroom house for sale in Namulanda, Wakiso, listed at UGX 400,000,000. A house with a swimming pool on 36 decimals of private mailo land. Contact Kazi Honest to confirm current availability, full specifications and viewing arrangements.'
  };
  assert.equal(saveRepeatedly(intake), intake.description);
});

test('the old "Land for sale in X" opening is kept once over repeated saves', () => {
  const row = {
    id: 'p4', title: 'Land for sale in Kasana', area: 'Kasana', district: 'Luwero', listing_type: 'land', bedrooms: null,
    price: 50000000, price_period: 'once', extra_fields: {},
    description: 'Land for sale in Kasana, Luwero, listed at UGX 50,000,000. 50 by 100 plot near the tarmac with a ready title. Contact the listed agent to confirm current availability, full specifications and viewing arrangements.'
  };
  const once = saveRepeatedly(row, 1);
  assert.equal(saveRepeatedly(row, 4), once);
  assert.equal((once.match(/Land for sale in Kasana/gi) || []).length, 1);
});

test('a line differing only in case, punctuation or 3-bed / 3-bedroom counts as present', () => {
  assert.equal(copy.comparableLead('3-bed Apartment for sale in Naalya.'), copy.comparableLead('3 bedroom apartment, for sale in NAALYA'));
  assert.ok(copy.descriptionOpensWithListingLine('3-BEDROOM apartment for sale in naalya! Nice unit.', ['3-bed apartment for sale in Naalya']));
});

test('a generated line already stuck in front of the listing line comes off on the next save', () => {
  const broken = bunga();
  broken.description = 'Apartment for sale in Bunga. ' + BUNGA_TEXT;
  const fixed = saveRepeatedly(broken);
  assert.equal(fixed, BUNGA_TEXT);
});

test('a raw advert with no listing line still gets one opening line, once', () => {
  const row = {
    id: 'p5', title: '8 apartments for sale in Bunga', area: 'Bunga', district: 'Kampala', listing_type: 'sale', property_type: 'apartment',
    bedrooms: null, price: 950000000, price_period: 'once', extra_fields: {},
    description: '*BUNGA* apartment located in bunga Gaba road\n8 units all occupied, monthly income 10 million, selling 950 million ugx negotiable, call for viewing'
  };
  const once = saveRepeatedly(row, 1);
  const many = saveRepeatedly(row, 4);
  assert.equal(many, once);
  assert.equal((many.match(/for sale in Bunga/gi) || []).length, 1);
});

test('the desk editor shows a staff-written description as written', () => {
  const extra = { staff_corrected_fields: ['description'] };
  assert.equal(staffEditorCopy(naalya(extra), extra).description, NAALYA_TEXT);
});
