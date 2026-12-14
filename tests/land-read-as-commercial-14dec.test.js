'use strict';

// 14 Dec 2026: an agent's land advert reached the staff desk as a "Commercial
// property", with the price twice and "browse 5 extracted key images" in the
// public text. Made-up copy of the advert's wording; no real names or numbers.
const test = require('node:test');
const assert = require('node:assert/strict');

const route = require('../routes/whatsapp').__test;
const rw = require('../services/listingCaptionRewrite');
const { buildEmployeePublicDescription } = require('../services/whatsappEmployeeIntakeService');

const CAPTION = 'LAND F0R SALE\n37 Acres each at ugx 650m titled in Kira Shimon I deal for real estate or industrial activities';
const AI_DRAFT = 'Land for sale: 37 acres each, titled mailo land in Kira Shimon. Suitable for real estate or industrial activities. Priced at UGX 650 million each.';
const fakeAi = (text) => ({ chat: { completions: { create: async () => ({ choices: [{ message: { content: text } }] }) } } });

test('land "i deal for" industrial use is land, not commercial', () => {
  assert.equal(route.employeePropertyFacts(CAPTION, {}).listingType, 'land');
  assert.equal(route.employeePropertyFacts('Land for sale 5 acres i deal for industrial use in Mukono 300m', {}).listingType, 'land');
  assert.equal(route.employeePropertyFacts('Plots for sale 50x100 ideal for residential or commercial in Mukono 30m', {}).listingType, 'land');
});

test('real commercial buildings stay commercial', () => {
  assert.equal(route.employeePropertyFacts('Warehouse for sale on 2 acres in Mukono industrial area 2bn', {}).listingType, 'commercial');
  assert.equal(route.employeePropertyFacts('Shops for sale on 17 decimals Nateete 460m', {}).listingType, 'commercial');
  assert.equal(route.employeePropertyFacts('Commercial building on sale 8 decimals mailo title making 2.7m per month 410m', {}).listingType, 'commercial');
});

test('the AI draft loses the restated price and the tenure the agent never wrote', async () => {
  const out = await rw.professionalCaption(CAPTION, { listingType: 'land', area: 'Kira', district: 'Wakiso' }, { client: fakeAi(AI_DRAFT) });
  assert.equal(out.method, 'ai');
  assert.doesNotMatch(out.text, /priced at/i);
  assert.doesNotMatch(out.text, /mailo/i);
  assert.match(out.text, /37 acres each/i, '"each" is in the advert, so it stays');
  assert.match(out.text, /ideal|suitable/i);
});

test('tenure the agent did write is kept', async () => {
  const out = await rw.professionalCaption('Land for sale 2 acres private mailo title Kira 300m', { listingType: 'land' }, { client: fakeAi('Land for sale: 2 acres with a private mailo title in Kira.') });
  assert.match(out.text, /mailo/i);
});

test('the clean-up fallback does not repeat the asking price or the typo', async () => {
  const out = await rw.professionalCaption(CAPTION, { listingType: 'land', area: 'Kira', district: 'Wakiso' }, { useAi: false });
  assert.equal(out.method, 'cleanup');
  assert.doesNotMatch(out.text, /650/);
  assert.doesNotMatch(out.text, /\bi deal\b/i);
  assert.match(out.text, /37 acres each/i);
});

test('a per-acre price is not stripped as a repeated asking price', () => {
  const kept = rw.dropInlineAskingPrice('40 acres, each acre at UGX 650m, private mailo title.');
  assert.match(kept, /650m/);
});

test('the public description: land, price once, no internal "extracted key images"', async () => {
  const facts = route.employeePropertyFacts(CAPTION, {});
  const out = await rw.professionalCaption(CAPTION, { listingType: facts.listingType, area: 'Kira', district: 'Wakiso' }, { client: fakeAi(AI_DRAFT) });
  const text = buildEmployeePublicDescription({
    caption: CAPTION, facts, listerName: 'Sample Agent', videoCount: 1, keyFrameCount: 5, rewrittenCaption: out.text, propertyType: ''
  });
  assert.match(text, /^Land for sale in Kira, Wakiso, listed at UGX 650,000,000\./);
  assert.doesNotMatch(text, /commercial/i);
  assert.doesNotMatch(text, /extracted key image/i);
  assert.match(text, /view 5 photos from the video/);
  assert.equal((text.match(/650/g) || []).length, 1);
});
