'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  parseListingFacts,
  decideVideoCaptionApproval,
  publicOcrView,
  reconcileDroppedDecimalPrice
} = require('../services/videoCaptionOcrService');
const { resolveCanonicalUgandaLocationFromText } = require('../utils/ugandaLocationRegistry');

test('reconcileDroppedDecimalPrice prefers 1.5bn when OCR dropped the decimal to 15bn', () => {
  const ocrText = '1 Arce of private maiko fand for sale at Mutundwe with the house of bedrooms selling at 15bn negotiable.';
  const property = {
    price: 1_500_000_000,
    price_currency: 'UGX',
    listing_type: 'land',
    area: 'Mutundwe',
    district: 'Kampala',
    title: 'Land for sale in Mutundwe',
    extra_fields: {
      source_caption: '1 acre of private mailo land for sale at Mutundwe with a house selling at 1.5bn negotiable.',
      video_on_screen_text: '1 acre of private mailo land for sale at Mutundwe selling at 1.5bn negotiable.'
    }
  };
  const rawFacts = parseListingFacts(ocrText);
  assert.equal(rawFacts.price, 15_000_000_000);
  const reconciled = reconcileDroppedDecimalPrice(rawFacts, ocrText, property);
  assert.equal(reconciled.price, 1_500_000_000);

  const record = { status: 'done', ocr_text: ocrText, parsed_facts: rawFacts, conflicts: [] };
  const decision = decideVideoCaptionApproval({ record, property });
  assert.equal(decision.blocked, false);
  assert.deepEqual(decision.conflicts, []);
});

test('reconcileDroppedDecimalPrice does NOT hide genuine price mismatches', () => {
  const ocrText = '1 acre of land for sale at Mutundwe selling at 15bn negotiable.';
  const property = {
    price: 500_000_000,
    price_currency: 'UGX',
    listing_type: 'land',
    area: 'Mutundwe',
    district: 'Kampala',
    extra_fields: {
      source_caption: '1 acre of land for sale at Mutundwe selling at 500m.'
    }
  };
  const rawFacts = parseListingFacts(ocrText);
  const reconciled = reconcileDroppedDecimalPrice(rawFacts, ocrText, property);
  assert.equal(reconciled.price, 15_000_000_000);
  const record = { status: 'done', ocr_text: ocrText, parsed_facts: rawFacts, conflicts: [] };
  const decision = decideVideoCaptionApproval({ record, property });
  assert.equal(decision.blocked, true);
  assert.ok(decision.conflicts.some((c) => c.dimension === 'price'));
});

test('land with a house on it (including OCR typos arce/fand) parses as land, while house on decimals stays house', () => {
  assert.equal(
    parseListingFacts('1 Arce of private maiko fand for sale at Mutundwe with the house of bedrooms and 3boys quarters selling at 1.5bn').type,
    'land'
  );
  assert.equal(
    parseListingFacts('1 acre of private mailo land for sale at Mutundwe with a house selling at 1.5bn').type,
    'land'
  );
  assert.equal(
    parseListingFacts('Plot for sale in Kira with an old house at 350m').type,
    'land'
  );
  assert.equal(
    parseListingFacts('1 Arce for sale at Mutundwe top hill selling at 1.2bn').type,
    'land'
  );
  assert.equal(
    parseListingFacts('3 bedroom house for sale on 15 decimals in Kira at 350m').type,
    'house'
  );
  assert.equal(
    parseListingFacts('Flat house for sale in Munyonyo on 25 decimals at 900m').type,
    'house'
  );
});

test('Mutundwe top hill resolves to Mutundwe, Kampala rather than Top Hill, Kasese', () => {
  const r1 = resolveCanonicalUgandaLocationFromText('1 Arce for sale at Mutundwe top hill viewing all the City selling at 1.2bn');
  assert.equal(r1.status, 'matched');
  assert.equal(r1.match.name, 'Mutundwe');
  assert.equal(r1.match.district, 'Kampala');

  const r2 = resolveCanonicalUgandaLocationFromText('Land for sale in Mutundwe top hill, Uganda');
  assert.equal(r2.status, 'matched');
  assert.equal(r2.match.name, 'Mutundwe');
  assert.equal(r2.match.district, 'Kampala');

  const r3 = resolveCanonicalUgandaLocationFromText('Land for sale at Top Hill, Kasese');
  assert.equal(r3.status, 'matched');
  assert.equal(r3.match.name, 'Top Hill');
  assert.equal(r3.match.district, 'Kasese');
});

test('publicOcrView with property syncs conflicts with live decideVideoCaptionApproval', () => {
  const record = {
    status: 'done',
    ocr_text: 'Plot for sale in Entebbe at 200m',
    parsed_facts: { location: { name: 'Entebbe', district: 'Wakiso' }, price: 200_000_000, currency: 'UGX', type: 'land' },
    conflicts: [] // stale empty conflicts!
  };
  const property = {
    area: 'Kira',
    district: 'Wakiso',
    price: 200_000_000,
    price_currency: 'UGX',
    listing_type: 'land',
    title: 'Land for sale in Kira'
  };
  const view = publicOcrView(record, property);
  assert.ok(view.conflicts.length > 0, 'live preview view must expose conflicts even when stored conflicts were empty');
  assert.ok(view.conflicts.some((c) => c.dimension === 'location'));
});

test('frontend override UX keeps Approve clickable, auto-ticks checkbox, shows counter, and handles 400 video_caption_conflict', () => {
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  const adminMin = fs.readFileSync(path.join(__dirname, '..', 'assets', 'build', 'makaug-admin.min.js'), 'utf8');
  const staffSrc = fs.readFileSync(path.join(__dirname, '..', 'routes', 'staff.js'), 'utf8');
  const adminSrc = fs.readFileSync(path.join(__dirname, '..', 'routes', 'admin.js'), 'utf8');

  assert.ok(appSrc.includes('adminPromptVideoCaptionOverrideMissing'), 'missing override prompt helper');
  assert.ok(appSrc.includes('data-video-caption-override-counter'), 'missing live character counter');
  assert.ok(appSrc.includes('approveVideoCaptionConflictOverride'), 'missing Decision panel blocker override handler');
  assert.ok(appSrc.includes('adminVideoCaptionOverrideDrafts'), 'missing draft preservation map');
  assert.ok(appSrc.includes('button.disabled = false;'), 'Approve button must remain clickable');
  assert.ok(adminMin.includes('adminPromptVideoCaptionOverrideMissing'), 'minified admin bundle must be rebuilt with override UX fix');
  assert.ok(staffSrc.includes('publicOcrView(record, property)'), 'staff preview must pass property for live conflict sync');
  assert.ok(adminSrc.includes('publicOcrView(ocrRecord, listing)'), 'admin review must pass listing for live conflict sync');
});
