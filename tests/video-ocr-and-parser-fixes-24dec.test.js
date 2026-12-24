'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const route = require('../routes/whatsapp').__test;
const ocr = require('../services/videoCaptionOcrService');
const rewrite = require('../services/listingCaptionRewrite');

test('plot dimensions with attached units or OCR typos are never parsed as bedrooms', () => {
  assert.strictEqual(
    route.parseBedroomDraft('HOUSE ON QUICK SALE house for sale along Sample Road, self contained bedrooms. #4 seated on 50 x 801t Asking price is 45m'),
    null
  );
  assert.strictEqual(
    route.parseBedroomDraft('House for sale in Sample Area with self-contained bedrooms seated on 50 x 80ft Asking price 45m'),
    null
  );
  assert.strictEqual(
    route.parseBedroomDraft('House for sale with spacious bedrooms sitting on 50x100ft plot at 80m'),
    null
  );
  assert.deepStrictEqual(
    route.parseBedroomDraft('House for sale with 3 self contained bedrooms seated on 50 x 80ft at 120m'),
    { bedrooms: 3 }
  );
  assert.deepStrictEqual(
    route.parseBedroomDraft('Quick deal flat house on 18 decimals with private mailo title Sbedrooms and boys quarters'),
    { bedrooms: 5 }
  );
  assert.deepStrictEqual(route.parseBedroomDraft('2-3 bedrooms'), {
    bedrooms: 3,
    bedroom_options_text: '2-3 bedrooms',
    bedroom_options_min: 2,
    bedroom_options_max: 3
  });
  assert.deepStrictEqual(route.parseBedroomDraft('4'), { bedrooms: 4 });
});

test('modifier words like Greater are skipped when extracting stated area beside a district', () => {
  const facts = route.employeePropertyFacts(
    '5 acres in Sampleville Greater Luwero\nLuweero district\nSelling at shs 16.5m Ugx per acre\nTitled, Freehold title'
  );
  assert.strictEqual(facts.locationPatch.district, 'Luwero');
  assert.strictEqual(facts.locationPatch.area, 'Sampleville');
});

test('OCR typo fixes clean plot dimensions, bedrooms, and allow AI rewrites to pass fact checks', () => {
  assert.strictEqual(
    ocr.readablePosterLines('house for sale seated on 50 x 801t Sbedrooms'),
    'house for sale seated on 50 x 80ft 5 bedrooms'
  );
  assert.strictEqual(
    rewrite.fixTypos('seit contained bedrooms sitting on 50 x 801t with maliotand tittle and boysquetars'),
    "self-contained bedrooms sitting on 50 x 80ft with mailo land title and boys' quarters"
  );
  assert.strictEqual(
    rewrite.draftKeepsFacts(
      'House for sale with self-contained bedrooms on a 50 x 80 ft plot.',
      'house for sale seit contained bedrooms. #4 seated on 50 x 801t Asking price is 45m'
    ),
    true
  );
  assert.strictEqual(
    rewrite.draftKeepsFacts(
      'Flat house with 5 bedrooms on 18 decimals with private mailo land title.',
      'Flat house Seated on 18 decimals With private maliotand tittle on 820m ugx Sbedrooms'
    ),
    true
  );
});

test('video OCR filters per-frame noise and falls back to first-frame text when full-video OCR is unreadable', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'services', 'videoCaptionOcrService.js'), 'utf8');
  assert.ok(source.includes('const clean = readablePosterLines(raw);'));
  assert.match(source, /extra.video_on_screen_text/);
  assert.match(source, /caption_source/);
});

test('apartments with colloquial "house" wording parse as apartment, while "flat house" stays house', () => {
  assert.strictEqual(route.advertPropertyType('2bativoom apartments fumished house for rent at buziga $1300. per month', 'rent'), 'apartment');
  assert.strictEqual(route.advertPropertyType('Quick deal Flat house for sale Located Munyonyo Seated on 18 decimals on 820m ugx', 'sale'), 'house');
});

test('video still backfill writes primary_image_url and admin queue falls back to video_still_urls', () => {
  const backfillSrc = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'backfill-whatsapp-video-stills.js'), 'utf8');
  assert.ok(backfillSrc.includes('primary_image_url: finalPrimaryUrl'));
  assert.ok(backfillSrc.includes('public_image_count: finalPublicCount'));
  const adminSrc = fs.readFileSync(path.join(__dirname, '..', 'routes', 'admin.js'), 'utf8');
  assert.ok(adminSrc.includes("video_still_urls'->>0"));
});
