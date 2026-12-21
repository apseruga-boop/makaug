'use strict';

/**
 * 21 Dec 2026, the afternoon and evening's chats.
 *
 * 1. A plot's video said "33 decimals suitable for all projects, apartments,
 *    hotel, offices". It was read as an apartment, approval was blocked, and
 *    the plot was turned down with the reason pasted from King's panel: the
 *    agent was told "Approve stays blocked … or you record an override reason".
 * 2. "Ouk thanks" was passed to the team as something to answer.
 * 3. "3 houses in perimeter wall with a gate" was filed in a place called
 *    Perimeter, and a new agent was asked which district it is in.
 * 4. "8 SINGLE ROOM RENTALS … 8 single rooms rentals" was kept as "8 single
 *    rooms and 8 single rooms (rentals)", sixteen rooms.
 *
 * No name or number here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const t = require('../routes/whatsapp').__test;
const ocr = require('../services/videoCaptionOcrService');
const moderation = require('../services/listingModerationService');

// ------------------------------------------------------------ 1. land that suits apartments

const PLOT_VIDEO = [
  'Prime plot on sale located in',
  'Kamwokya in the heart of kampala city',
  '33 decimals suitable for all projects',
  'apartments; hotel offices etc the',
  'prices 750M private land title'
].join('\n');

test('a plot said to suit apartments is land, in the video as in the caption', () => {
  assert.strictEqual(ocr.parseListingFacts(PLOT_VIDEO).type, 'land');
  assert.strictEqual(ocr.parseListingFacts('Plot for sale in Testville, 50x100, good for rentals, 45m').type, 'land');
  // As read off a real video, letters run together.
  assert.strictEqual(ocr.parseListingFacts('i Prime plot on sale located in\n33 decimals suitatISHORSIIARGIECES\nd apartments ,hotelNOICES').type, 'land');
  const conflicts = ocr.conflictFacts(ocr.parseListingFacts(PLOT_VIDEO), { type: 'land', price: 750000000, currency: 'UGX' }, 'listing');
  assert.deepStrictEqual(conflicts.filter((item) => item.dimension === 'type'), [], 'no conflict, so approval is not blocked');
});

test('what is built there is still what is built there', () => {
  assert.strictEqual(ocr.parseListingFacts('4 units of 2 bedroom apartments on 12 decimals, good for investors, 900m').type, 'apartment');
  assert.strictEqual(ocr.parseListingFacts('Land with a house on 20 decimals, suitable for a family home, 300m').type, 'house');
  assert.strictEqual(ocr.parseListingFacts('3 bedroom house on 50 decimals ideal for a family, 450m').type, 'house');
  assert.strictEqual(ocr.parseListingFacts('Apartments for rent in Testville, 1.5m a month').type, 'apartment');
});

// ------------------------------------------------------------ 1b. King's words are not the lister's

const PANEL = 'Why approval is blocked\nVideo facts conflict with the caption or listing.\n\nApprove stays blocked until the listing matches the video, or you record an override reason.';

test('a reason pasted from King\'s panel is told to the lister in plain words', () => {
  const listing = { extra_fields: { video_caption_ocr: { conflicts: [{ dimension: 'type', video: 'apartment', other: 'land', against: 'listing' }] } } };
  assert.strictEqual(
    moderation.listerFacingRejectionReason(PANEL, listing),
    'the words on your video say it is an apartment, but the listing says land. Please check which is right'
  );
  assert.strictEqual(
    moderation.listerFacingRejectionReason(PANEL, { extra_fields: {} }),
    'some of the details did not match what our team could see in the photos or video. Please check the type, the area and the price'
  );
  assert.match(
    moderation.listerFacingRejectionReason(PANEL, { extra_fields: { video_caption_ocr: { conflicts: [{ dimension: 'price', video: 'UGX 75,000,000', other: 'UGX 750,000,000' }] } } }),
    /^the words on your video give the price as UGX 75,000,000, but the listing says UGX 750,000,000\./
  );
});

test('a reason the moderator wrote for the lister goes as it was written', () => {
  const typed = 'The photos show a different house from the description. Please send photos of this house.';
  assert.strictEqual(moderation.listerFacingRejectionReason(typed, {}), typed);
  assert.strictEqual(moderation.listerFacingRejectionReason('', {}), '');
});

test('the agent\'s notice never carries King\'s words', () => {
  const listing = {
    id: '0b9c2f9e-1111-4a1b-8c1d-0000000000aa',
    agent_id: '0b9c2f9e-1111-4a1b-8c1d-0000000000bb',
    title: 'Land for sale in Testville',
    area: 'Testville',
    district: 'Kampala',
    price: 750000000,
    currency: 'UGX',
    listing_type: 'sale',
    property_type: 'land',
    extra_fields: { video_caption_ocr: { conflicts: [{ dimension: 'type', video: 'apartment', other: 'land' }] } }
  };
  const notice = moderation.buildOwnerStatusMessage({ listing, status: 'rejected', reason: PANEL });
  for (const text of [notice.whatsapp, notice.text]) {
    assert.doesNotMatch(text, /override|approve stays blocked|approval is blocked/i);
    assert.match(text, /the words on your video say it is an apartment, but the listing says land/);
  }
});

// ------------------------------------------------------------ 2. "Ouk thanks"

test('"Ouk thanks" is a thank-you, and a sentence is not', () => {
  for (const said of ['Ouk thanks', 'Oke thank you', 'Okk thanks', 'Okie thanks 🙏', 'Ouk']) {
    assert.strictEqual(t.isCourtesyOnly(said), true, said);
  }
  for (const said of ['Ok i will send the photos', 'Ouk the price is 270m', 'Thanks, is the Kira house still there?']) {
    assert.strictEqual(t.isCourtesyOnly(said), false, said);
  }
});

// ------------------------------------------------------------ 3. a perimeter wall is not a place

test('"in perimeter wall with a gate" names no place', () => {
  const facts = t.employeePropertyFacts('3 houses in perimeter wall with a gate', {});
  assert.ok(!facts.area || !/perimeter|wall|gate/i.test(String(facts.area)), String(facts.area));
  const named = t.employeePropertyFacts('3 houses in a fenced compound in Testville, Wakiso at 800k a month', {});
  assert.ok(!/fenced|compound/i.test(String(named.area || '')), String(named.area));
});

// ------------------------------------------------------------ 4. said twice, counted once

test('eight rooms said twice are eight rooms', () => {
  const advert = '👉🏠 8 SINGLE ROOM RENTALS ON QUICK SALE 👉8 single rooms rentals on quick sale the price 27m negotiable 👉Along mityana road Testville 👉 8single rooms rentals it\'s collecting 640000shs per month';
  const rooms = t.advertRentalRooms(advert);
  assert.strictEqual(rooms.units, 8);
  assert.strictEqual(rooms.phrase, '8 single rooms (rentals)');
  const two = t.advertRentalRooms('6 self contained double rooms and 2 shops for sale in Testville at 400m');
  assert.strictEqual(two.phrase, '6 double rooms and 2 shops (rentals)', 'different groups are all kept');
});
