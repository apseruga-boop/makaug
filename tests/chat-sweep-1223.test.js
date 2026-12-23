'use strict';

/**
 * 22 and 23 Dec 2026, the day's chats.
 *
 * 1. A new agent sent two cars ("1.5cc", "2010", nine photos, "30m", "It is
 *    for sale", a place), and another forwarded a helicopter and a dealer's car
 *    list. They were saved as properties, the car photos kept as if they were
 *    title deeds, and one Hilux's words went live on a house.
 * 2. Past the 100-photo limit, every photo was answered "I am holding a lot of
 *    your photos and videos…", 35 times in fifteen minutes; COMPLETE, as that
 *    notice asked, was refused five times.
 * 3. "MONTHLY INCOME; UGX 3.1M … PRICE; UGX 120M" went live as price on
 *    application; "25km from kiwoko … [Block 926 Plots 15-20] … flat fertile
 *    land" as a 25-bed house; "23m, per a cre" for ten acres as 23M in all.
 * 4. "9. wakiso" went on the first advert of the list, not the ninth; "AGREE"
 *    became a place.
 * 5. A removed agent's "do I have to pay 50k before my houses are put on the
 *    platform?" and "My name is …, not …" had no answer.
 * 6. King's ready-made reasons ("Please review the notes") reached agents.
 * 7. An agent booked a viewing of his own listing and was reminded overnight,
 *    with a raw computer date, that he was waiting for himself.
 *
 * No name or number here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const vehicleAdvert = require('../services/vehicleAdvert');
const route = require('../routes/whatsapp').__test;
const registry = require('../utils/ugandaLocationRegistry');
const { isApartmentBlockText } = require('../utils/listingIntakeQuality');
const moderation = require('../services/listingModerationService');
const booking = require('../services/agentBookingService');

// ------------------------------------------------------------ 1. vehicles

test('a car, a helicopter or a dealer list is read as a vehicle, a property is not', () => {
  const vehicles = [
    '1.5cc',
    '🚁 *FOR SALE: 1982 BELL 206B II/III* *PRICE:* $510,000 USD 📍 *Based at:* EINC, UK • Airframe Total Time: 14,936.7 Hours',
    '*Nice & beautiful : TOYOTA Hilux Double Cabin for sale* .Fully registered and here in Ebb. Model 2021 at Price 69m ugx only.',
    'Fully registered and here in Ebb. Model 2021 at 65m only. First come, first served.',
    'Make / Model Toyota / Hilux / Revo Year 2023 Chassis Grade 4 Pickup Trucks Engine 2.4 L Fuel Diesel',
    'At only 16m slightly negotiable 2.4cc installments allowed',
    'Quickly money needed, Sienta for sale in good condition, selling price 15m',
    'Toyota Premio 2008 UBA 123X for sale 18m',
    'Yamaha motorbike for sale 4m',
    'Speed boat for sale with outboard engine'
  ];
  for (const words of vehicles) assert.strictEqual(vehicleAdvert.read(words).vehicle, true, words);
  assert.strictEqual(vehicleAdvert.read(vehicles[1]).kind, 'aircraft');
  assert.strictEqual(vehicleAdvert.read('Yamaha motorbike for sale 4m').kind, 'motorbike');

  const properties = [
    'House for sale, along Masaka road, 1km from the main highway road, Price 100m ugx, seated on 100ft by 100ft plot size, Private Mailo land title.',
    'Property for sale in Kiwatule 2 semidetached bungalows (Each unit has 3 bedrooms + a maids room) Plot size 20 decimals Total Price 450m ugx',
    'Land for sale next to the Toyota showroom, 50 decimals, 2bn',
    '3 bedroom house with parking for 4 cars, Kira, 350m',
    'Boda 2k from the main road, plot 50x100 at 25m',
    'Car bond for sale, 40 decimals, 900m',
    '10 acres of coffee plantation for sale, with bananas, 23m per acre'
  ];
  for (const words of properties) assert.strictEqual(vehicleAdvert.read(words).vehicle, false, words);

  // The rest of such an advert, sent in pieces.
  for (const piece of ['30m', 'It is for sale', 'Masanafu', '2010', '*7m* *Cash needed ASAP*']) assert.ok(vehicleAdvert.fragmentLike(piece), piece);
  for (const words of ['Why is my property not live?', 'House in Kira 200m']) assert.ok(!vehicleAdvert.fragmentLike(words), words);
});

test('a vehicle is answered once, and what follows it for ten minutes that is no property is kept out', async () => {
  const data = { whatsapp_agent_self_intake: true };
  const now = Date.now();
  const first = await route.employeeNotPropertyGate({ data, words: '1.5cc', hasMedia: false, now });
  assert.ok(first && first.notProperty);
  assert.match(first.message, /That looks like a car, not a property, so I have not saved it/);
  assert.match(first.message, /makaug lists property only/);
  assert.ok(route.notPropertyWindow(data, now));

  const price = await route.employeeNotPropertyGate({ data, words: '30m', hasMedia: false, now: now + 60000 });
  assert.deepStrictEqual([price.handled, price.message], [true, ''], 'its price is part of it');
  const photo = await route.employeeNotPropertyGate({ data, words: '', hasMedia: true, now: now + 9 * 60000 });
  assert.strictEqual(photo.message, '', 'its photos are part of it');
  assert.strictEqual(data.not_property.at, now + 9 * 60000, 'photos keep the window open');

  const house = await route.employeeNotPropertyGate({ data, words: 'House for sale in Kira, 3 bedrooms, 250m', hasMedia: true, now: now + 10 * 60000 });
  assert.strictEqual(house, null, 'a property ends it');
  assert.strictEqual(data.not_property, undefined);

  await route.employeeNotPropertyGate({ data, words: 'Toyota Hilux 2021 at 65m', hasMedia: false, now });
  const later = await route.employeeNotPropertyGate({ data, words: '30m', hasMedia: false, now: now + 11 * 60000 });
  assert.strictEqual(later, null, 'after ten minutes it is over');
  const question = await route.employeeNotPropertyGate({ data: { not_property: { kind: 'car', at: now } }, words: 'Why is my house not live?', hasMedia: false, now });
  assert.strictEqual(question, null, 'a question is never swallowed');
  for (const words of ['AGREE', 'COMPLETE', 'Cancel']) {
    assert.strictEqual(await route.employeeNotPropertyGate({ data: { not_property: { kind: 'car', at: now } }, words, hasMedia: false, now }), null, `${words} is not part of the advert`);
  }
});

test('vehicle photos are said once, never called documents', () => {
  const notice = route.employeeMediaFailureMessage(Object.assign(new Error('Vehicle media rejected from property storage'), { vehicleMediaOnly: true }));
  assert.match(notice, /That looks like a car, not a property/);
  assert.doesNotMatch(notice, /document/i);
  const said = route.SAY_ONCE_NOTICES.filter((item) => item.minutes === 30).map((item) => item.re);
  assert.ok(said.some((re) => re.test(vehicleAdvert.notice('aircraft'))));
  assert.ok(said.some((re) => re.test('I am holding a lot of your photos and videos for properties that are not finished yet.')));
});

// ------------------------------------------------------------ 2. never 35 times, COMPLETE never refuses

test('the same words go at most twice in half an hour, three times when typed again', () => {
  const now = Date.now();
  const minutesAgo = (m) => new Date(now - m * 60000).toISOString();
  assert.strictEqual(route.sameWordsKey('🔁 Again (4):\n\nI am holding a lot'), route.sameWordsKey('I am holding a lot'));
  assert.strictEqual(route.sameWordsLimitReached({ copies: [], inboundKind: 'image', now }), false);
  assert.strictEqual(route.sameWordsLimitReached({ copies: [minutesAgo(2)], inboundKind: 'image', now }), true, 'a photo: once in ten minutes');
  assert.strictEqual(route.sameWordsLimitReached({ copies: [minutesAgo(15)], inboundKind: 'video', now }), false);
  assert.strictEqual(route.sameWordsLimitReached({ copies: [minutesAgo(15), minutesAgo(20)], inboundKind: 'video', now }), true);
  assert.strictEqual(route.sameWordsLimitReached({ copies: [minutesAgo(1), minutesAgo(2)], inboundKind: 'text', now }), false, 'asked again: it may go a third time');
  assert.strictEqual(route.sameWordsLimitReached({ copies: [minutesAgo(1), minutesAgo(2), minutesAgo(3)], inboundKind: 'text', now }), true);
  assert.strictEqual(route.sameWordsLimitReached({ copies: [minutesAgo(1), minutesAgo(2)], inboundKind: '', now }), true);
});

test('COMPLETE keeps what needs a detail, lets go of cars and loose photos, and says so', async () => {
  const photo = (n) => ({ url: `https://media.example/p${n}.jpg`, sha256: `s${n}`, mimeType: 'image/jpeg', kind: 'image' });
  const data = {
    whatsapp_agent_self_intake: true,
    agent: { id: '00000000-0000-0000-0000-0000000000aa', full_name: 'Test Agent' },
    pending_property_caption: '20 acres of land for sale in luweero, 25m per acre',
    pending_property_media: [photo(1), photo(2)],
    pending_property_queue: [
      { caption: '*Nice & beautiful : TOYOTA Hilux Double Cabin for sale* Model 2021 at 69m', media: [photo(3), photo(4)] },
      { caption: 'Property for sale in Kiwatule 2 semidetached bungalows (Each unit has 3 bedrooms) Total Price 450m ugx', media: [] }
    ],
    employee_unassigned_media: [photo(5), photo(6), photo(7)]
  };
  const done = await route.completeAgentSelfIntake({ phone: '', data });
  assert.strictEqual(done.handled, true);
  assert.strictEqual(done.batchComplete, false);
  assert.match(done.message, /Still waiting for a detail, kept here for you:/);
  assert.match(done.message, /its photos or video/);
  assert.match(done.message, /3 photos\/videos came with no description/);
  assert.match(done.message, /1 advert was a vehicle/);
  assert.doesNotMatch(done.message, /I have not completed/);
  assert.strictEqual(data.employee_unassigned_media, undefined, 'loose photos no longer hold the limit');
  assert.strictEqual(route.employeeMediaTowardsLimit(data), 2, 'only the plot still waiting keeps its photos');
  assert.ok(!JSON.stringify(data).includes('Hilux'), 'the car is gone from every list');
});

test('setting an agent\'s adverts aside frees the limit their loose photos held', () => {
  const data = { whatsapp_agent_self_intake: true, employee_unassigned_media: Array.from({ length: 110 }, (_, n) => ({ url: `https://media.example/${n}.jpg`, kind: 'image', mimeType: 'image/jpeg' })) };
  assert.ok(route.employeeMediaTowardsLimit(data) > route.EMPLOYEE_BATCH_MEDIA_LIMIT);
  assert.ok(route.setAsideAgentSubmissions(data) >= 1);
  assert.strictEqual(route.employeeMediaTowardsLimit(data), 0);
});

// ------------------------------------------------------------ 3. adverts read right

test('an income after a semicolon is income, and the PRICE line is the price', () => {
  const advert = '✅ RENTALS FOR SALE IN BULENGA, MITYANA ROAD\n✅ PLOTSIZE; 105X80FT WITH GENUINE SALES AGREEMENTS\n✅ 10 DOUBLE ROOMS AND 4 SINGLE ROOMS.\n✅ MONTHLY INCOME; UGX 3.1M\n✅ PRICE; UGX 120M';
  assert.strictEqual(route.employeePropertyFacts(advert, {}).price, 120000000);
});

test('"25km", a block number and "flat fertile land" are not a 25-bed block', () => {
  const advert = 'Land for sale Acres for sale in Nakaseke district, - kasozi village kalagala subcounty! * 120 acres, with water dams, workers house, flat fertile land, 25km from kiwoko town council!! Accessible well.. ,[ Block 926 Plots 15-20] Price per acre is ugx. 6m';
  const facts = route.employeePropertyFacts(route.unglueAgentCaption(advert), {});
  assert.strictEqual(facts.listingType, 'land');
  assert.strictEqual(facts.price, 6000000);
  assert.strictEqual(facts.pricePeriod, 'acre');
  assert.ok(!Number(facts.bedroomDraft?.bedrooms), 'no bedrooms');
  assert.strictEqual(isApartmentBlockText('land in block 926, flat fertile land, 2 bedroom workers house'), false);
  assert.strictEqual(isApartmentBlockText('2 bedroom block for sale on a 50x100 plot'), true);
  assert.deepStrictEqual(route.parseBedroomDraft('3 bedrooms, 2 bathrooms, 50x100 plot, 2km from tarmac, 250m'), { bedrooms: 3 });
  assert.strictEqual(route.parseBedroomDraft('2-3').bedroom_options_max, 3, 'an answer to "how many bedrooms" still reads');
});

test('"acers" and "per a cre" are acres', () => {
  const advert = route.unglueAgentCaption('10 acers of Coffe plantation for sale, with bananas, 23m, per a cre, with private milo land tittle. Located, kalungu masaka road, after lukaya');
  assert.match(advert, /10 acres/);
  assert.match(advert, /per acre/);
  const facts = route.employeePropertyFacts(advert, {});
  assert.strictEqual(facts.listingType, 'land');
  assert.strictEqual(facts.price, 23000000);
  assert.strictEqual(facts.pricePeriod, 'acre');
});

test('Buwaya by the lake, Wakyaato and Ngogoro are places we know', () => {
  const place = (words) => registry.resolveCanonicalUgandaLocationFromText(words).match || {};
  assert.deepStrictEqual([place('Land for sale in Buwaya near the lake, 13m').name, place('Land for sale in Buwaya near the lake, 13m').district], ['Buwaya', 'Wakiso']);
  assert.strictEqual(place('Buwaya, Manafwa plot').district, 'Manafwa');
  assert.strictEqual(place('50 acres on sale wakyaato in nakaseke district mairo land title').name, 'Wakyato');
  assert.strictEqual(place('20 acres of land for sale in luweero ngogoro just 8km from the tarmac').name, 'Ngogoro');
  assert.strictEqual(place('Nansana in Wakiso district, 3 bedroom').name, 'Nansana', 'a place in the district named beats the district');
  assert.strictEqual(place('Land in Nakaseke district').name, 'Nakaseke');
});

// ------------------------------------------------------------ 4. answers to the list

test('"9. wakiso" brings the ninth advert forward; a numbered advert is not an answer', () => {
  const queue = Array.from({ length: 9 }, (_, n) => ({ caption: `Advert ${n + 2}: plot for sale, 30m`, media: [] }));
  const data = { whatsapp_agent_self_intake: true, pending_property_caption: 'Advert 1: plot for sale, 20m', pending_property_queue: queue };
  assert.strictEqual(route.bringNumberedAdvertForward(data, '9. wakiso'), 'wakiso');
  assert.strictEqual(data.pending_property_caption, 'Advert 9: plot for sale, 30m');
  assert.ok(data.pending_property_queue.some((entry) => entry.caption === 'Advert 1: plot for sale, 20m'), 'the first waits behind it');
  assert.strictEqual(data.pending_property_queue.length, 9);
  assert.strictEqual(route.bringNumberedAdvertForward(data, '1. House for sale in Kira 3 bedrooms 300m'), '');
  assert.strictEqual(route.bringNumberedAdvertForward(data, '14. wakiso'), '');
  assert.ok(route.isCourtesyOnly('AGREE'), '"AGREE" is no place');
  assert.ok(route.isCourtesyOnly('Agreed.'));
});

// ------------------------------------------------------------ 5. a removed agent

test('"do I have to pay 50k before my houses go up?" is answered, yes, a month', () => {
  const answer = route.formerAgentFeeReply({}, 'I have got your message. You mean I have to pay 50k before my houses are put on the platform?', { linkSent: true });
  assert.match(answer, /^💳 Yes: your page and properties go up once the plan is paid\./);
  assert.match(answer, /a month, not per advert/);
  assert.match(answer, /the link we sent you/);
  assert.strictEqual(route.formerAgentFeeReply({}, 'Is 50k for every advert?'), route.formerAgentFeeReply({}, 'Is 50k for every advert?'));
  assert.doesNotMatch(route.formerAgentFeeReply({}, 'Is 50k for every advert?'), /^💳 Yes/);
});

test('"My name is …, not …" is how they are greeted from now on', async () => {
  assert.strictEqual(route.selfIntroducedName('My name is Okello Brian, not Obi'), 'Okello Brian');
  const db = require('../config/database');
  const realQuery = db.query;
  const calls = [];
  db.query = async (sql, params) => { calls.push({ sql: String(sql), params }); return { rows: [] }; };
  try {
    const agent = { id: '00000000-0000-0000-0000-0000000000bb', full_name: 'Okello Brian', greeting_name: 'obi' };
    const thanked = await route.greetAgentByTheirName(agent, 'Okello Brian');
    assert.match(thanked, /^👍 Thank you, Okello! I'll call you Okello from now on/);
    const update = calls.find((call) => /UPDATE agents/.test(call.sql));
    assert.deepStrictEqual(update.params, [agent.id, 'Okello', false, 'Okello Brian'], 'the page already had the name');
    assert.strictEqual(await route.greetAgentByTheirName(agent, 'Okello Brian'), '', 'nothing more to put right');
  } finally {
    db.query = realQuery;
  }
});

// ------------------------------------------------------------ 6. King's words, 7. own listing

test('King\'s ready-made reasons reach the lister in plain words', () => {
  const said = moderation.listerFacingRejectionReason('Rejected - the listing details could not be verified. Rejected - other moderation issue. Please review the notes.', {});
  assert.doesNotMatch(said, /Rejected|review the notes/i);
  assert.match(said, /we could not check its details: what it is, where it is and the price/);
  assert.match(said, /a person will tell you what if you reply here/);
  assert.strictEqual(moderation.listerFacingRejectionReason('The price is missing, please add it', {}), 'The price is missing, please add it', 'a moderator\'s own words stay');
  assert.ok(moderation.REVIEW_CHECKS.some((item) => item.key === 'not_a_vehicle'));
});

test('a booking date reads as a day, and an agent cannot book his own listing', async () => {
  assert.strictEqual(booking.formatWhen(new Date(2026, 11, 24), 'any'), 'Thu 24 Dec, Any time');
  assert.strictEqual(booking.formatWhen('2026-12-24T00:00:00.000Z', ''), 'Thu 24 Dec');
  const db = {
    query: async (sql) => (String(sql).includes('agent-booking:agent')
      ? { rows: [{ id: 'agent-1', full_name: 'Test Agent', phone: '+256700000001', whatsapp: '+256700000001', status: 'approved' }] }
      : { rows: [] })
  };
  await assert.rejects(
    booking.createAgentBooking(db, { intent: 'viewing', name: 'Test Agent', phone: '0700000001', agentId: 'agent-1', listingId: 'listing-1' }),
    (error) => error.status === 409 || error.statusCode === 409 || /your own listing/.test(error.message)
  );
});

test('a broker pressing WhatsApp on their own page is told it is theirs', () => {
  const id = '00000000-0000-0000-0000-0000000000cc';
  const button = route.websiteButtonMessage(`Hi makaug, I'd like to contact this broker. Page: makaug.com/agents/${id}`);
  assert.deepStrictEqual([button.route, button.agentId, button.own], ['broker_contact', id, '']);
  const reply = route.ownAgentPageReply({ id });
  assert.match(reply, /That's your own makaug page/);
  assert.match(reply, /we send them your number and a chat link/);
  assert.doesNotMatch(reply, /passed/);
});
