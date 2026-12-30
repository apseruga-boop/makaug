'use strict';

/**
 * 30 Dec 2026, 13:23 to 14:20 in Kampala: a new agent forwarded fourteen
 * adverts in an hour, and this is how some of them were read.
 *
 * - "80 acres … located at Mubende. It's a freehold land title": live "in It's".
 * - "2.57 SQ. MILES … Includes 300 Acres Mature Eucalyptus … UGX 7M / Acre":
 *   300 acres at UGX 7,000,000 in all.
 * - "A ware house for sale": land.
 * - "Only selling trees not Land": 408 acres of land.
 * - "Buvuma Island - Mukono District … Best Use; … Hotel , Factory": a
 *   commercial property in Mukono, and no answer about its area was accepted.
 * - "KAMENGO MASAKA ROAD BUSHENYI", then "Kamengo, Mpigi": asked again.
 * - "Block 674 plot 31katumba masagazi": Katumba in Bundibugyo.
 *
 * Every phone number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');

const { __test: w } = require('../routes/whatsapp');
const vehicleAdvert = require('../services/vehicleAdvert');

const read = (caption) => {
  const facts = w.employeePropertyFacts(caption, {});
  return { facts, place: facts.locationPatch || {}, missing: w.employeePropertyMissing(facts) };
};

test('"It\'s" after a full stop is never the area: the agent is asked for it', () => {
  const { facts, place, missing } = read("80 acres of coffee plantation on sale located at Mubende. It's a freehold land title. The selling price is 18m per acre.");
  assert.equal(facts.listingType, 'land');
  assert.equal(facts.price, 18000000);
  assert.equal(facts.pricePeriod, 'acre');
  assert.equal(place.area, undefined);
  assert.equal(place.district, 'Mubende');
  assert.deepEqual(missing, ['which area of Mubende it is in']);
  // The place written after the district still counts.
  assert.equal(read('Plot for sale in Wakiso, Bulabakulu 45m').place.area, 'Bulabakulu');
});

test('a price written "7M / Acre" is per acre, and square miles are the size', () => {
  const caption = '*2.57 SQ. MILES FREEHOLD LAND | KYANAMUKAKA, MASAKA*\nBlock 685 • Squatter-Free • Includes 300 Acres Mature Eucalyptus • 11 Miles Off Tarmac\n*UGX 7M / Acre (Fixed)* | Direct to Seller';
  const { facts, place } = read(caption);
  assert.equal(facts.price, 7000000);
  assert.equal(facts.pricePeriod, 'acre');
  assert.equal(place.area, 'Kyanamukaka');
  assert.deepEqual(w.employeeLandSize(caption), { value: 1645, unit: 'acres' });
  assert.deepEqual(w.employeeLandSize('6 Square miles of Good Island On Sale'), { value: 3840, unit: 'acres' });
  assert.deepEqual(w.employeeLandSize('300 Acres Mature Eucalyptus, 11 miles off tarmac'), { value: 300, unit: 'acres' });
  assert.equal(read('25 plots for sale in Kira, 30m / plot').facts.pricePeriod, 'plot');
  // A stroke between two words is not a price.
  assert.notEqual(read('Land / plots for sale in Kira at 50m').facts.pricePeriod, 'plot');
});

test('a "ware house" is a warehouse', () => {
  const caption = 'A ware house for sale in Mpererwe- Gayaza road!!\n* 2 acres, with a good access road, with a private milo land title..\nPrice is $2.5m USD negotiatble';
  const { facts, place } = read(caption);
  assert.equal(facts.listingType, 'commercial');
  assert.equal(place.area, 'Mpererwe');
  const building = w.advertCommercialBuilding(caption, facts.price);
  assert.deepEqual(building, { noun: 'warehouse', type: 'warehouse_industrial', deal: 'for sale' });
  assert.equal(w.ownerForwardListingTitle({ listingType: 'commercial', area: 'Mpererwe', building }), 'Warehouse for sale in Mpererwe');
});

test('land whose hotel and factory are only in its list of uses is land; a hotel is still a hotel', () => {
  const caption = '6 Square miles of Good Island On Sale,\nLocation; Buvuma Island - Mukono District - just 30minutes with A boat to the land.\n• The land is Sorrounded with Beautiful Sceneries.\nBest Use; Resort Beach Real Estate, Hotel , Factory Set up, Farming - Sun flower farming , School, Camping sites ,e.t.c\nFreehold land title on table.\nAsking Price; 7m Ugx Per Acre Slightly Negotiable.';
  const { facts, place, missing } = read(caption);
  assert.equal(facts.listingType, 'land');
  assert.equal(facts.price, 7000000);
  assert.equal(facts.pricePeriod, 'acre');
  assert.equal(place.area, 'Buvuma Islands');
  assert.equal(place.district, 'Buvuma');
  assert.deepEqual(missing, []);
  assert.equal(read('Hotel for sale in Entebbe on 2 acres, best use: hotel or school. 3bn').facts.listingType, 'commercial');
  assert.equal(read('Commercial building on 1 acre for sale in Kampala, good for a hospital, 5bn').facts.listingType, 'commercial');
});

test('Kamengo on the Masaka road is Kammengo, and the answer "Kamengo, Mpigi" is taken', () => {
  const caption = 'KAMENGO MASAKA ROAD BUSHENYI 1.5 ACRES AT ONLY 35 MILLION FEW KM FROM TARMAC POWER AVAILABLE WITH COFFEE AND BANANA PLANTATIONS';
  for (const words of [caption, `${caption}\nKamengo, Mpigi`, `${caption}\nKamengo, Mpigi district`]) {
    const { place, missing } = read(words);
    assert.equal(place.area, 'Kammengo', words);
    assert.equal(place.district, 'Mpigi', words);
    assert.deepEqual(missing, [], words);
  }
});

test('half of a name we do not hold is not a parish at the other end of the country', () => {
  const caption = 'Block 674 plot 31katumba masagazi 45m';
  const first = read(caption);
  assert.equal(first.place.area, 'Katumba Masagazi');
  assert.equal(first.place.district, undefined);
  assert.deepEqual(first.missing, ['which district Katumba Masagazi is in']);
  for (const answer of ['Mityana', 'Mityana district', 'Katumba Masagazi, Mityana']) {
    const { place, missing } = read(`${caption}\n${answer}`);
    assert.equal(place.area, 'Katumba Masagazi', answer);
    assert.equal(place.district, 'Mityana', answer);
    assert.deepEqual(missing, [], answer);
  }
  // A place upcountry on its own, or with its district, is as before.
  assert.equal(read('Plot in Kakoba Mbarara 30m').place.district, 'Mbarara');
  assert.equal(read('Plot for sale in Katumba 20m').place.district, 'Bundibugyo');
});

test('trees sold without the land are turned away kindly, and nothing after them is held back', async () => {
  const advert = '💎 *MATURE PINE TREES OVER 20 YEARS*\n💎 They sit on over 408 Acres\n💎 Selling at shs 9.5m per acre\n💎 Note; Only selling trees not Land...';
  for (const words of [advert, 'Pine trees for sale only in Rukungiri', 'Eucalyptus trees on 20 acres, land not included. 40m', 'Selling the trees only, 30 acres of eucalyptus', 'PINE TREES FOR CUTTING\nLuweero Nakaseke Road 14 acres at 6m per acre']) {
    assert.equal(vehicleAdvert.read(words).kind, 'trees', words);
  }
  for (const words of [
    '50 acres of land with mature pine trees for sale in Luwero 5m per acre',
    'Virgin land with only trees on it, 20 acres in Mubende at 3m',
    'Selling not only the trees but the land too, 100 acres',
    'Selling the pine trees and the land in Katuugo 408 acres',
    '2 acres with eucalyptus trees, not landlocked, 80m Kasanje'
  ]) assert.equal(vehicleAdvert.isVehicleAdvert(words), false, words);

  const data = {};
  const told = await w.employeeNotPropertyGate({ phone: '', data, words: advert, hasMedia: true });
  assert.equal(told.handled, true);
  assert.match(told.message, /^🌲 That advert sells only the trees, not the land, so I have not saved it\./);
  assert.match(told.message, /Is the land for sale too\? Send it again and say so/);
  assert.ok(vehicleAdvert.NOTICE_START.test(told.message), 'said once in half an hour, like the others');
  // The next photo is as likely the next property's.
  assert.equal(data.not_property, undefined);
  assert.equal(await w.employeeNotPropertyGate({ phone: '', data, words: '', hasMedia: true }), null);
  // A car still keeps what follows it out.
  const car = {};
  await w.employeeNotPropertyGate({ phone: '', data: car, words: 'Toyota Hilux Model 2021 65m', hasMedia: true });
  assert.equal((await w.employeeNotPropertyGate({ phone: '', data: car, words: '', hasMedia: true })).message, '');
});

test('Luganda spellings, and the district written last', () => {
  // A seller, under a photo and three videos: Garuga, by the lake.
  const garuga = read('GGALUUGA KUNYANJA 75m');
  assert.equal(garuga.place.area, 'Garuga');
  assert.equal(garuga.place.district, 'Wakiso');
  assert.equal(garuga.facts.price, 75000000);
  // The village, the place it is in, the district: the last one is the district.
  const kayunga = read('1 bedroom house for sale in Kayunga Gombe Wakiso 35m');
  assert.equal(kayunga.place.district, 'Wakiso');
  assert.equal(read('4 bedroom house for sale kayunga wakiso 500m').place.area, 'Kayunga');
  assert.equal(read('Plot in Gombe Butambala 40m').place.district, 'Butambala');
  assert.equal(read('Plot for sale in Mukono Nsambwe 40m').place.district, 'Mukono');
});
