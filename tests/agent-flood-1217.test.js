'use strict';

/**
 * 17 Dec 2026: a new agent posted about twenty properties in two hours, one
 * caption and its photos after another. Most went live, but:
 *
 *  - "asking price: 200ms" was read as no price, so the advert was taken as the
 *    area of the house before it; that house went live with this one's place,
 *    and this one, with its photos, was lost.
 *  - "Along masaka road after kyengela" was filed under Masaka district.
 *  - "kamuvobi mityaana municipality" was asked for its area and district
 *    again and again.
 *  - "Land for sale 5 acres … With house of 2 bedrooms … 29.m per acre" went
 *    live as a 2-bed house for UGX 29,000,000.
 *  - The same "your earlier property still needs…" note followed eight new
 *    captions, three of them marked "Here it is again".
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');

process.env.NODE_ENV = 'test';
const router = require('../routes/whatsapp');
const { employeePropertyFacts, normalizeCaptionPriceNotation } = router.__test;

const src = fs.readFileSync(path.join(__dirname, '../routes/whatsapp.js'), 'utf8');

test('"200ms" is 200 million', () => {
  assert.match(normalizeCaptionPriceNotation('asking price: 200ms with some negotiations'), /200m with/);
  assert.match(normalizeCaptionPriceNotation('asking price 200 ms'), /200m\b/);
  const facts = employeePropertyFacts('👉house on salle \n👉location: Nabbingo after kyengera town along masaka road\n👉asking price: 200ms with some negotiations to a serious buyer', {});
  assert.strictEqual(Number(facts.price), 200000000);
  assert.strictEqual(facts.locationPatch.district, 'Wakiso');
});

test('words that merely end in "ms" are left alone', () => {
  assert.strictEqual(normalizeCaptionPriceNotation('3 rooms and 2 bathrooms'), '3 rooms and 2 bathrooms');
});

test('"after kyengela" on Masaka road is Kyengera, Wakiso, not Masaka district', () => {
  const facts = employeePropertyFacts('RENTALS ON QUICK SALE\n👉6 self contained double rooms for sale.\n👉All occupied, collecting 3m per month.\n👉Along masaka road after kyengela.\n👉Seated on 12 decimals with land title.\n👉Asking price is 280m\nSlightly negotiable.', {});
  assert.strictEqual(facts.locationPatch.area, 'Kyengera');
  assert.strictEqual(facts.locationPatch.district, 'Wakiso');
  assert.strictEqual(Number(facts.price), 280000000);
});

test('"mityaana municipality" is Mityana; "mityaana road" stays a road', () => {
  const facts = employeePropertyFacts('Good deal.\n👉 Three acres of land with a beautiful well finished house on quick sale\n👉Location: kamuvobi mityaana municipality.\n👉Price: 300 millions with ready title on table', {});
  assert.strictEqual(facts.locationPatch.district, 'Mityana');
  assert.strictEqual(facts.listingType, 'land');
  const road = employeePropertyFacts('house for sale along mityaana road at 90m', {});
  assert(!road.locationPatch.area, 'a road is not an area');
});

test('land priced per acre stays land when it has a house on it', () => {
  const facts = employeePropertyFacts('Good deal!! Land for sale 5 acres & 61 decimals. With house of 2 bedrooms sitting room Kitchen & bathroom. Good for country home. Located at miseebe lubira mityana road (municipality) 8 kilometers from mityana town. Price 29.m per acre negotiable. Land title available', {});
  assert.strictEqual(facts.listingType, 'land');
  assert.strictEqual(facts.pricePeriod, 'acre');
  assert.strictEqual(Number(facts.price), 29000000);
  assert.strictEqual(facts.locationPatch.area, 'Miseebe');
});

test('a house on a plot, priced whole, is still a house (19 Nov 2026)', () => {
  const facts = employeePropertyFacts('akright City estates entebbe road sectors,6 bedroom, land size 25 decimals title on table at 1.5bn', {});
  assert.strictEqual(facts.listingType, 'sale');
});

test('the "still needs" note for one waiting property is sent once in half an hour', () => {
  assert.match(src, /const KEPT_CAPTION_NOTE_QUIET_MS = 30 \* 60 \* 1000;/);
  const at = src.indexOf('Noted — I kept this new caption safe');
  const block = src.slice(at - 1400, at + 200);
  assert.match(block, /lastNote\.key === noteKey/);
  assert.match(block, /Date\.now\(\) - Number\(lastNote\.at \|\| 0\) < KEPT_CAPTION_NOTE_QUIET_MS/);
  assert.match(block, /askedRecently\s*\n?\s*\? '✅ Kept this one too\. Nothing is live yet\.'/);
  assert.match(block, /if \(!askedRecently\) data\.kept_caption_note = \{ key: noteKey, at: Date\.now\(\) \};/);
});
