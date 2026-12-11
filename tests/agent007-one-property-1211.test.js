'use strict';

/**
 * 11 Dec 2026, 16:37 in Kampala. Staff opened an Agent 007 batch for a new
 * agent and said it was *one property*. They sent its description the way
 * people type on a phone, a line at a time, with the photos in between:
 *
 *   "Name of the company is … realtors"
 *   "The property location is In … 50x100ft plot size"
 *   a photo
 *   "2km off Entebbe road"
 *   "Costing 85M with private mailo land title"
 *   a photo
 *
 * The first line was refused as "not a property", "Costing" was read as a
 * place so the price became a second property, and with two descriptions
 * waiting the photos were held "on their own". COMPLETE was refused. They sent
 * it all again, twice, and nothing was saved.
 *
 * No name or number here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const route = require('../routes/whatsapp');
const t = route.__test;

const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');

const LINES = [
  'Name of the company is heron realtors',
  'The property location is In Bwebajja near the main road 50x100ft plot size',
  '2km off Entebbe road',
  'Costing 85M with private mailo land title'
];

const photo = (n) => ({ url: `https://example.test/photo-${n}.jpg`, sha256: `sha-${n}`, mimeType: 'image/jpeg' });

// ------------------------------------------------------------ not places

test('what a plot costs, and whose company it is, are never places', () => {
  for (const word of ['costing', 'cost', 'priced', 'worth', 'name', 'company', 'called']) {
    assert.ok(t.AREA_CANDIDATE_STOPWORDS.has(word), word);
  }
  const price = t.employeePropertyFacts(LINES[3], {});
  assert.notStrictEqual(price.locationPatch?.area, 'Costing');
  assert.strictEqual(price.price, 85000000);
  const company = t.employeePropertyFacts(LINES[0], {});
  assert.notStrictEqual(company.locationPatch?.area, 'Name');
  // So the price is no longer a second property beside the place.
  assert.strictEqual(t.employeeTextDescribesAnotherProperty(LINES[1], price, {}), false);
});

// ------------------------------------------------------------ one property

test('a staff batch of one property is open until that property is saved', () => {
  assert.strictEqual(t.oneStaffPropertyOpen({ property_batch_mode: 'single' }), true);
  assert.strictEqual(t.oneStaffPropertyOpen({ property_batch_mode: 'multiple' }), false);
  assert.strictEqual(t.oneStaffPropertyOpen({}), false);
  assert.strictEqual(t.oneStaffPropertyOpen({ property_batch_mode: 'single', property_ids: ['p1'] }), false);
  assert.strictEqual(t.oneStaffPropertyOpen({ property_batch_mode: 'single', whatsapp_agent_self_intake: true }), false);
  assert.strictEqual(t.oneStaffPropertyOpen({ property_batch_mode: 'single', employee_after_duplicate: { id: 'p0' } }), false);
});

test('its lines are read together, each once, in the order they came', () => {
  assert.strictEqual(t.oneStaffPropertyWords('a line\nB line', 'b LINE\nc line'), 'a line\nB line\nc line');
  let words = '';
  const missingAfter = [];
  for (const line of [...LINES, LINES[3]]) {
    words = t.oneStaffPropertyWords(words, line);
    missingAfter.push(t.employeePropertyMissing(t.employeePropertyFacts(words, {})));
  }
  // The place and the plot first; the price completes it; sent again, nothing changes.
  assert.deepStrictEqual(missingAfter[1], ['price']);
  assert.deepStrictEqual(missingAfter[3], []);
  assert.strictEqual(words.split('\n').length, 4);
  const facts = t.employeePropertyFacts(words, {});
  assert.strictEqual(facts.listingType, 'land');
  assert.strictEqual(facts.price, 85000000);
  assert.strictEqual(facts.locationPatch?.area, 'Bwebajja');
  assert.strictEqual(facts.locationPatch?.district, 'Wakiso');
});

test('descriptions parked apart and photos held "on their own" go back on the one property', () => {
  // How the batch was left: the price kept as a second description, the place
  // parked behind it, and the photos (one of them sent twice) held apart.
  const data = {
    property_batch_mode: 'single',
    pending_property_caption: LINES[3],
    pending_caption_sender_ms: 2000,
    pending_property_queue: [{ caption: LINES[1], senderMs: 1000, media: [] }],
    employee_unassigned_media: [photo(1), photo(2), photo(1)],
    employee_unassigned_notice_sent: true
  };
  assert.strictEqual(t.employeeHoldReason({ data, senderMs: 3000, burstSize: 1, senderTimeKnown: true }), 'several_waiting');

  assert.strictEqual(t.gatherOneStaffProperty(data), true);
  assert.strictEqual(data.pending_property_caption, `${LINES[1]}\n${LINES[3]}`);
  assert.deepStrictEqual(data.pending_property_media.map((item) => item.url), [photo(1).url, photo(2).url]);
  assert.strictEqual(data.pending_property_queue, undefined);
  assert.strictEqual(data.employee_unassigned_media, undefined);
  assert.strictEqual(data.employee_unassigned_notice_sent, undefined);
  assert.strictEqual(data.pending_caption_sender_ms, 2000);
  // The next photo is the property's, and the words and photos are ready to save.
  assert.strictEqual(t.employeeHoldReason({ data, senderMs: 3000, burstSize: 1, senderTimeKnown: true }), '');
  assert.deepStrictEqual(t.employeePropertyMissing(t.employeePropertyFacts(data.pending_property_caption, data)), []);
  // Nothing more to put together.
  assert.strictEqual(t.gatherOneStaffProperty(data), false);
});

test('a batch of several properties, or one already saved, is left as it is', () => {
  const several = {
    property_batch_mode: 'multiple',
    pending_property_caption: LINES[3],
    pending_property_queue: [{ caption: LINES[1], media: [] }],
    employee_unassigned_media: [photo(1)]
  };
  const before = JSON.stringify(several);
  assert.strictEqual(t.gatherOneStaffProperty(several), false);
  assert.strictEqual(JSON.stringify(several), before);

  const saved = { ...several, property_batch_mode: 'single', property_ids: ['p1'] };
  const savedBefore = JSON.stringify(saved);
  assert.strictEqual(t.gatherOneStaffProperty(saved), false);
  assert.strictEqual(JSON.stringify(saved), savedBefore);
});

test('staff hear what the property still needs, not that their words are not a property', () => {
  const partial = t.oneStaffPropertyProgress({ caption: LINES[1], missing: ['price'], photos: 2, data: {} });
  assert.match(partial, /Added to the land for sale in Bwebajja/);
  assert.match(partial, /Still needed: price/);
  assert.match(partial, /2 photos are kept with it/);
  assert.match(partial, /Everything you send in this batch goes on this one property/);
  assert.doesNotMatch(partial, /does not describe a property/);
  const whole = t.oneStaffPropertyProgress({ caption: `${LINES[1]}\n${LINES[3]}`, missing: [], photos: 0, data: {} });
  assert.match(whole, /That is everything for the land for sale in Bwebajja \(UGX 85,000,000\)/);
  assert.match(whole, /Now send its photos or a video/);
});

test('every path of a one-property batch puts the property together first', () => {
  // Words: gathered before the waiting description and photos are read.
  const gatherAt = source.indexOf('const gatheredOne = oneStaffProperty && gatherOneStaffProperty(data);');
  const readAt = source.indexOf("const pendingStoredMedia = employeePendingStoredMedia(data);\n      const pendingCaption = normalizeInput(data.pending_property_caption || '');\n      // 26 Nov 2026");
  assert.ok(gatherAt > 0 && readAt > gatherAt);
  // Each line is more of it, and none is refused as "not a property".
  assert.ok(source.includes('if (oneStaffProperty && pendingCaption && !mergedWithPendingCaption) {\n        textCaption = oneStaffPropertyWords(pendingCaption, cleanBody);'));
  assert.ok(source.includes('!looksLikePropertyCaption(cleanBody) && !oneStaffProperty) {'));
  assert.ok(source.includes('if (gatheredOne) await replaceEmployeeSession(phone, currentStep, data);'));
  // Photos: gathered, and their words added, before their description is chosen.
  const mediaAt = source.indexOf('if (oneStaffPropertyMedia) {\n      gatherOneStaffProperty(data);');
  const beforeAt = source.indexOf("const pendingCaptionBeforeMessage = normalizeInput(data.pending_property_caption || '');");
  assert.ok(mediaAt > 0 && beforeAt > mediaAt);
  assert.ok(source.includes("cleanBody: oneStaffPropertyMedia && pendingCaptionBeforeMessage ? '' : cleanBody,"));
  // COMPLETE: gathered before anything is decided.
  assert.ok(source.includes('if (isEmployeeIntakeComplete(cleanBody)) {\n      // One property, still being described'));
});
