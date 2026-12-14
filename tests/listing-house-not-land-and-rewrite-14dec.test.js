'use strict';

// 14 Dec 2026 (Arthur): Kazi Honest's Namulanda house went to the staff desk as
// LAND, with the advert pasted in word for word: "Money urgently needed! A
// hoouse for sale in namulanda- entebbe road! * 5 bedroomed, swimming pool,
// sitted on 36 decimals with a private milo land. Price is ugx. 400m".
const test = require('node:test');
const assert = require('node:assert/strict');

const route = require('../routes/whatsapp').__test;
const rewrite = require('../services/listingCaptionRewrite');
const { buildEmployeePublicDescription, withEnglishPropertyTerms } = require('../services/whatsappEmployeeIntakeService');

const KAZI = 'Money urgently needed!\n\nA hoouse for sale in namulanda- entebbe road!\n\n*  5 bedroomed, swimming pool, sitted on 36 decimals with a private milo land.\n\nPrice is ugx. 400m';
const SEGUKU = 'Bank pressure sale!!!\n\nA magnificent house for sale in seguku Katale- Entebbe road!\n\n* 5 bedrooms, swimming pool, sitted on 16 decimals plot size, with a private milo land title on table!\n\nPrice is ugx. 980m ( reduced from 1.5bn)';
const facts = (caption) => route.employeePropertyFacts(caption, {});

test('a house with bedrooms and a pool on mailo land is a sale, not land', () => {
  const f = facts(KAZI);
  assert.equal(f.listingType, 'sale');
  assert.equal(Number(f.bedroomDraft.bedrooms), 5);
  assert.equal(facts(SEGUKU).listingType, 'sale');
});

test('misspellings no longer hide the house or its rooms', () => {
  assert.match(withEnglishPropertyTerms('A hoouse, 5 bedroomed, private milo land'), /house, 5 bedrooms, private mailo land/);
  assert.equal(facts('Selling a 4 bedroomed home in Kira on 25 decimals, land title ready, 650m').listingType, 'sale');
  assert.equal(facts('Villa with swimming pool and boys quarters in Munyonyo on 50 decimals mailo land title UGX 2bn').listingType, 'sale');
});

test('clear land stays land', () => {
  assert.equal(facts('50 by 100 plots Namugongo Bukerere each UGX 35 million').listingType, 'land');
  assert.equal(facts('3 acres Garuga touching lake private mailo each UGX 700 million').listingType, 'land');
  assert.equal(facts('12 decimals Kyanja ring Road NOW SELLING UGX 200 million, private mailo land title').listingType, 'land');
  assert.equal(facts('Land for sale in Kira 30 decimals with an old house on it, mailo land title, 300m').listingType, 'land');
});

test('rentals and commercial adverts are unchanged', () => {
  assert.equal(facts('2 bedroom apartment for rent in Kyanja at 1.5m per month').listingType, 'rent');
  assert.equal(facts('Commercial building for sale in Ntinda, 4 storeys, 10 shops and offices, UGX 2.5bn').listingType, 'commercial');
});

test('the clean-up writes the advert properly without changing its facts', () => {
  const out = rewrite.cleanupCaption(KAZI, { area: 'Namulanda', district: 'Wakiso' });
  assert.doesNotMatch(out, /urgently|hoouse|bedroomed|sitted|milo\b|ugx\.|!/i);
  assert.match(out, /^A house for sale in Namulanda, Entebbe Road\./);
  assert.match(out, /5 bedrooms, swimming pool, sitting on 36 decimals on private mailo land\./);
  assert.doesNotMatch(out, /400/, 'the price is in the opening line, not repeated');
  const seguku = rewrite.cleanupCaption(SEGUKU, { area: 'Seguku', district: 'Wakiso' });
  assert.match(seguku, /Price reduced from 1\.5bn\./, 'price history is a fact and is kept');
  assert.doesNotMatch(seguku, /980/);
  assert.match(rewrite.cleanupCaption('selling price ( 950 million ) negotiable'), /^The price is negotiable\.$/);
  assert.match(rewrite.cleanupCaption('QUICK DEAL 15 DECIMALS NAMULANDA ENTEBBE ROAD 85M ONLY', { area: 'Namulanda' }), /^15 decimals Namulanda Entebbe Road 85m only\.$/);
});

test('the AI draft is used only when it keeps to the facts, and never blocks', async () => {
  const fake = (content) => ({ chat: { completions: { create: async () => ({ choices: [{ message: { content } }] }) } } });
  const good = await rewrite.professionalCaption(KAZI, { area: 'Namulanda' }, { client: fake('A 5-bedroom house with a swimming pool in Namulanda, off Entebbe Road, sitting on 36 decimals of private mailo land.') });
  assert.equal(good.method, 'ai');
  assert.match(good.text, /36 decimals/);
  const invented = await rewrite.professionalCaption(KAZI, { area: 'Namulanda' }, { client: fake('A 6-bedroom house 2 km from the lake.') });
  assert.equal(invented.method, 'cleanup');
  assert.equal(invented.reason, 'ai_draft_failed_checks');
  const phone = await rewrite.professionalCaption(KAZI, {}, { client: fake('A house. Call 0772 123 456.') });
  assert.equal(phone.method, 'cleanup');
  const broken = await rewrite.professionalCaption(KAZI, {}, { client: { chat: { completions: { create: async () => { throw new Error('quota'); } } } } });
  assert.equal(broken.method, 'cleanup');
  assert.equal(broken.reason, 'ai_error');
  const slow = await rewrite.professionalCaption(KAZI, {}, { client: { chat: { completions: { create: () => new Promise(() => {}) } } }, timeoutMs: 30 });
  assert.equal(slow.reason, 'ai_timeout');
  const none = await rewrite.professionalCaption(KAZI, {}, { client: null });
  assert.equal(none.method, 'cleanup');
  assert.equal((await rewrite.professionalCaption('', {}, { client: null })).method, 'empty');
});

test('the AI is asked to keep the language and drop the price and filler', () => {
  const [system, user] = rewrite.buildMessages('Ennyumba etundibwa e Kira', { area: 'Kira' });
  assert.match(system.content, /same language as the text/);
  assert.match(system.content, /Do not state the asking price/);
  assert.match(system.content, /Money urgently needed/);
  assert.equal(JSON.parse(user.content).text, 'Ennyumba etundibwa e Kira');
});

test('the public description says what the property is and gives the price once', () => {
  const base = {
    caption: KAZI,
    facts: {
      listingType: 'sale',
      price: 400000000,
      bedroomDraft: { bedrooms: 5 },
      priceMetadata: { price_original_currency: 'UGX', price_original: 400000000 },
      locationPatch: { area: 'Namulanda', district: 'Wakiso' }
    },
    listerName: 'Test Agent',
    videoCount: 1,
    keyFrameCount: 3
  };
  const rewritten = rewrite.cleanupCaption(KAZI, { area: 'Namulanda', district: 'Wakiso' });
  const desc = buildEmployeePublicDescription({ ...base, rewrittenCaption: rewritten, propertyType: 'house' });
  assert.match(desc, /^5-bedroom house for sale in Namulanda, Wakiso, listed at UGX 400,000,000\. A house for sale in Namulanda, Entebbe Road\./);
  assert.equal((desc.match(/400/g) || []).length, 1);
  assert.match(desc, /Contact Test Agent to confirm current availability/);
  // Callers that pass nothing new get exactly what they got before.
  const legacy = buildEmployeePublicDescription(base);
  assert.match(legacy, /^Property for sale in Namulanda, Wakiso, listed at UGX 400,000,000\. Money urgently needed!/);
});
