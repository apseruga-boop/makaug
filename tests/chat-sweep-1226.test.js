'use strict';

/**
 * 23 to 26 Dec 2026, the chats since the last sweep.
 *
 * 1. Two sellers writing in Luganda were missed. "Nina ttaaka50ku100.kyapa…
 *    milion.30" (land of 50 by 100, the title in hand, 30 million) was read as
 *    a search for a house in Kasese's Kyapa parish, and an agent was sent a
 *    buyer's lead; "Ntunda" (I am selling) was searched as well. Another
 *    seller's "Ok", to "Reply 1 to list it", came a minute after our reply to
 *    his voice note and was taken as a nod to that: his house was never saved.
 * 2. "Am called …" put "called …" on an agent's page.
 * 3. Words were places: "Were are you offices?" a commercial property in
 *    Kapchorwa; "Found in sumbwe wakisi District" was asked which district
 *    Found is in; "Width (in front)" a plot in Front; an agency's "Corrected"
 *    and "Village" were taken as the area a farm and a plot were waiting for.
 *    "100m from main road" was a price of UGX 100M, and "After bulenga" moved
 *    a plot saved in Bulaga to Bulenga.
 * 4. "They make 81m ugx per month selling for 9bn" went live at 81M; acres
 *    priced by the acre went live as commercial property at the price of one
 *    acre; rentals on Kabaka's land as land; plots that "can do apartments,
 *    rentals" as a house; Katende on the Masaka road and Semuto in other
 *    districts.
 * 5. A new agent asking how to pay half the fee, and from which number, was
 *    only "passed to our team".
 * 6. Twenty videos went onto a house that had waited a day for its area, and
 *    the area was asked for five times in eighteen minutes.
 * 7. An agent's booking of his own listing was escalated to Arthur twice a
 *    day for a viewing day that had gone.
 *
 * No name or number here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const db = require('../config/database');
const route = require('../routes/whatsapp').__test;
const registry = require('../utils/ugandaLocationRegistry');
const intake = require('../services/whatsappEmployeeIntakeService');
const booking = require('../services/agentBookingService');
const integrity = require('../utils/listingDataIntegrity');
const fs = require('node:fs');
const path = require('node:path');

function fakeDb(run, answer = () => null) {
  const originalQuery = db.query;
  const originalGetClient = db.getClient;
  const calls = [];
  const query = async (sql, params = []) => {
    const text = String(sql);
    calls.push({ sql: text, params });
    return answer(text, params) || { rows: [] };
  };
  db.query = query;
  db.getClient = async () => ({ query, release() {} });
  return Promise.resolve(run(calls)).finally(() => { db.query = originalQuery; db.getClient = originalGetClient; });
}

// ------------------------------------------------------- 1. Luganda sellers

test('a Luganda advert is read as one: the land, its size, the title and the millions', () => {
  const words = intake.withEnglishPropertyTerms('Nina,ttaaka50ku100.kyapa.mungalo mulukwanga,milion.30.0700000000');
  assert.match(words, /land plot 50 by 100/);
  assert.match(words, /\btitle\b/);
  assert.match(words, /UGX 30000000/);
  const facts = route.employeePropertyFacts('Nina,ttaaka50ku100.kyapa.mungalo mulukwanga,milion.30.0700000000', {});
  assert.strictEqual(facts.listingType, 'land');
  assert.strictEqual(facts.price, 30000000, 'the millions, not the phone number');
  assert.notStrictEqual(facts.locationPatch?.district, 'Kasese', 'kyapa is a title, not Kasese\'s parish');
  assert.notStrictEqual(facts.locationPatch?.area, 'Nina', '"nina" is "I have"');

  const sold = route.employeePropertyFacts('Enyumba eyo tujitunda esangibwa bujuuko mityana road etude kubunene bwa futi kikumi kukikumi 100by 100 etundibwa obukade 150m', {});
  assert.strictEqual(sold.listingType, 'sale');
  assert.strictEqual(sold.price, 150000000);
  assert.strictEqual(sold.locationPatch.area, 'Bujuuko');

  // A figure before "million" is the million; the number after it is not.
  assert.doesNotMatch(intake.withEnglishPropertyTerms('Price 1.5 million 2 bedrooms in Kira'), /UGX 2000000/);
  // "Taka" alone is Swahili for "want", and "tunda" a fruit.
  assert.doesNotMatch(intake.withEnglishPropertyTerms('Nataka nyumba, taka tunda'), /land plot|for sale/);
});

test('kyapa and Were are places only where their district is named', () => {
  assert.strictEqual(registry.resolveCanonicalUgandaLocationFromText('kyapa mu ngalo').status, 'unmatched');
  assert.strictEqual(registry.resolveCanonicalUgandaLocationFromText('Kyapa, Kasese').match.district, 'Kasese');
  assert.strictEqual(registry.resolveCanonicalUgandaLocationFromText('Were are you offices?').status, 'unmatched');
  assert.strictEqual(registry.resolveCanonicalUgandaLocationFromText('Were, Kapchorwa').match.district, 'Kapchorwa');
});

test('"Ntunda", "Ok" and a Luganda yes answer "Reply 1 to list it"', () => {
  for (const yes of ['Ok', 'Ntunda', 'Weewaawo', 'Yee', 'Tujitunda']) assert.ok(route.FORWARDED_ADVERT_YES.test(yes), yes);
  const asked = { session_data: { forwarded_adverts: { since: new Date(Date.now() - 5 * 60000).toISOString(), prompted_at: new Date(Date.now() - 3 * 60000).toISOString(), captions: 1, media: 1 } } };
  assert.strictEqual(route.forwardedAdvertQuestionOpen(asked), true);
  assert.strictEqual(route.forwardedAdvertQuestionOpen({ session_data: { forwarded_adverts: { ...asked.session_data.forwarded_adverts, confirmed_at: new Date().toISOString() } } }), false);
  assert.strictEqual(route.forwardedAdvertQuestionOpen({ session_data: { forwarded_adverts: { prompted_at: new Date(Date.now() - 2 * 3600000).toISOString() } } }), false, 'an hour on, the question is closed');
});

test('"Ok" after our reply to a voice note still answers the listing question asked before it', async () => {
  // The runtime does not hand a yes to the reply playbook while the question is open.
  const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');
  const runtime = source.slice(source.indexOf('async function processInboundRuntimeUnlocked'));
  assert.match(runtime, /const answersListingQuestion = forwardedAdvertQuestionOpen\(sessionForMessage\) && FORWARDED_ADVERT_YES\.test\(normalizeInput\(effectiveBody\)\);\s+const playbookReply = answersListingQuestion \? null : await handleReplyPlaybook\(\{/);
  // With no question open, an ok to a notice still needs nothing back.
  const PHONE = '256700000591';
  const voiceReply = "🎙️ Sorry, I couldn't make out your voice note. Please type what you're looking for, or what you'd like to list on makaug, with the area and the budget or price.";
  const answer = (sql) => (/FROM whatsapp_messages/i.test(sql) && /direction = 'outbound'/i.test(sql)
    ? { rows: [{ text: voiceReply, created_at: new Date().toISOString() }] }
    : null);
  await fakeDb(async () => {
    const none = await route.handleReplyPlaybook({ phone: PHONE, body: 'Ok', step: 'main_menu', session: { phone: PHONE, current_step: 'main_menu', session_data: {} } });
    assert.ok(none && none.silent);
  }, answer);
});

// ------------------------------------------------------- 2. names

test('"Am called …" and "My name is …" give the name, never "called …"', () => {
  assert.strictEqual(route.selfIntroducedName('Am called Peter'), 'Peter');
  assert.strictEqual(route.selfIntroducedName('I am called Peter Okello'), 'Peter Okello');
  assert.strictEqual(route.selfIntroducedName('My name is Peter'), 'Peter');
  assert.strictEqual(route.selfIntroducedName('I’m OKELLO PETER'), 'Okello Peter', 'a curly apostrophe too');
  assert.strictEqual(route.selfIntroducedName('Iam Joseph Ssali operating in Kampala city .'), 'Joseph Ssali');
  for (const not of ['Am called by your team', 'I am called to ask', 'I am fine', 'Am waiting', 'Call me tomorrow']) {
    assert.strictEqual(route.selfIntroducedName(not), '', not);
  }
});

// ------------------------------------------------------- 3. not places

test('our offices are a question to us, not a property in Were', () => {
  for (const asked of ['Were are you offices?', 'Where are your offices', 'Where are you located?', 'Do you have an office?']) {
    assert.ok(intake.isQuestionToUs(asked) || route.isQuestionNotProperty(asked), asked);
  }
  assert.ok(intake.isQuestionToUs('Were are you offices?'));
  assert.ok(route.isQuestionNotProperty('Were are you offices?'));
  assert.ok(!intake.isQuestionToUs('Office for rent in Kololo at 2m per month'));
});

test('"these places" in a search is not a place', () => {
  const reply = route.whatsappSearchLocationBlockReply({ location_blocked: true, location_resolution: { status: 'unmatched', query: 'these places' }, searchType: 'rent' }, 'What about in these places.');
  assert.match(reply, /Which places would you like me to look in\?/);
  assert.doesNotMatch(reply, /on my map/);
  const real = route.whatsappSearchLocationBlockReply({ location_blocked: true, location_resolution: { status: 'unmatched', query: 'Kitintale Junction' }, searchType: 'rent' }, 'Kitintale Junction');
  assert.match(real, /on my map/);
});

test('found, front, an edit and a distance are not places or prices', () => {
  const found = route.employeePropertyFacts('Found in sumbwe wakisi District, futi 50*50,shs 60million', {});
  assert.strictEqual(found.locationPatch.area, 'Sumbwe');
  assert.strictEqual(found.locationPatch.district, 'Wakiso', 'wakisi district is Wakiso');
  assert.strictEqual(found.price, 60000000);

  const front = route.employeePropertyFacts('Plot dimensions: Length.... 145 ft Width (in front)... 60 ft, Width (behind)....52 ft', {});
  assert.ok(!/front|behind/i.test(String(front.locationPatch?.area || '')), String(front.locationPatch?.area));

  const corrected = route.employeePropertyFacts('Well-organized farm for sale with an irrigation system in Gomba district, 1,300 acres, private mailo, 21 million per acre\nCorrected', {});
  assert.notStrictEqual(corrected.locationPatch?.area, 'Corrected');

  const metres = route.employeePropertyFacts('House for sale in Buwaya. Water and electricity onsite, 100m from main road', {});
  assert.ok(!(Number(metres.price) > 0), 'a hundred metres from the road is no price');
  const tarmac = route.employeePropertyFacts('2 bedrooms for rent in Namagoma masaka road 800k @ 500meters from the Tarmac road', {});
  assert.strictEqual(tarmac.price, 800000);

  // The area question asks for a name, not the word "village".
  const asked = route.agentMissingPhrases(['which area of Kayunga it is in']).join(' ');
  assert.match(asked, /just type the name of its village, town or trading centre/);
});

test('"After bulenga" is how to get there: the plot stays in Bulaga, and the team has it', async () => {
  const PROPERTY = '11111111-1111-4111-8111-111111111111';
  const data = { whatsapp_agent_self_intake: true, agent: { id: '22222222-2222-4222-8222-222222222222', full_name: 'Agent' }, property_ids: [PROPERTY], current_property_id: PROPERTY };
  await fakeDb(async (calls) => {
    const reply = await route.noteAgentDirections({ data, cleanBody: 'After bulenga' });
    assert.match(String(reply || ''), /how to get there/);
    assert.ok(!calls.some((call) => /\barea\s*=/i.test(call.sql)), 'the place is not changed');
    const noted = calls.find((call) => /agent_corrections/.test(call.sql));
    assert.ok(noted && noted.params.some((p) => /Agent directions: "After bulenga"/.test(String(p))));
    // An advert that starts with "near" is an advert, and a figure says so.
    assert.strictEqual(await route.noteAgentDirections({ data, cleanBody: 'Near Kira town, 3 bedroom house at 250m' }), null);
    // A description still waiting is what a reply is for.
    assert.strictEqual(await route.noteAgentDirections({ data: { ...data, pending_property_caption: 'Plot in Kira' }, cleanBody: 'After bulenga' }), null);
  }, (sql) => (/agent_corrections/.test(sql) ? { rows: [{ title: 'Land for sale in Bulaga' }] } : null));
  // Corrections are read after it, so it comes first.
  const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');
  const at = source.indexOf('const directions = await noteAgentDirections({ data, cleanBody })');
  assert.ok(at > 0 && at < source.indexOf('const corrected = await applyAgentCorrection({ data, cleanBody })'));
});

// ------------------------------------------------------- 4. readings

test('what a property makes is not its price, farmland is land, and commercial land keeps its price per acre', () => {
  const blocks = route.employeePropertyFacts('Kampala a project of 6 blocks of apartments for sale Kampala city They make 81m ugx per month selling for 9bn ugx Private mailo land title', {});
  assert.strictEqual(blocks.price, 9000000000);
  // "can make good rental houses" is what a plot could hold: its 40m stays the price.
  assert.strictEqual(route.employeePropertyFacts('11decimals in Buyala town which can make good rental houses at 40m mityana road with a ready title', {}).price, 40000000);

  const kayunga = route.employeePropertyFacts('Commercial acres for sale in Kayunga District ( Bugerere) baale road. * 120 acres on main road ...with a private mailo land title.. Price per acre is ugx. 12m', {});
  assert.strictEqual(kayunga.listingType, 'commercial', 'commercial land stays commercial (27 Nov 2026)');
  assert.strictEqual(kayunga.pricePeriod, 'acre');
  // …and the data check no longer turns its price per acre into the price of the lot.
  const land = { listing_type: 'commercial', property_type: 'commercial_land', transaction_type: 'sale', price: 12000000, price_period: 'acre', title: 'Commercial land for sale in Kayunga', district: 'Kayunga', area: 'Kayunga Central' };
  const codes = (record) => (integrity.listingDataIntegrityReport(record).issues || []).map((issue) => issue.code);
  assert.ok(!codes(land).includes('commercial_sale_period_conflict'));
  assert.ok(codes({ ...land, property_type: 'office' }).includes('commercial_sale_period_conflict'), 'an office is still sold whole');
  const farm = route.employeePropertyFacts('406 acres of good farmland available for quick sale. Location: Zigoti - Mityana Road, just 3 km off the tarmac. Suitable for various agricultural investments, including factory setup, sugar cane plantation, and ranching. Best Use; Factory. Asking price is 45 million UGX per acre', {});
  assert.strictEqual(farm.listingType, 'land');
  assert.strictEqual(farm.pricePeriod, 'acre');
  // A building on farmland stays what it is.
  assert.notStrictEqual(route.employeePropertyFacts('Commercial building with 20 shops on 2 acres of farmland for sale in Mukono at 900m', {}).listingType, 'land');
});

test('rentals on Kabaka\'s land are rentals for sale, and plots that "can do" apartments are land', () => {
  const rentals = route.employeePropertyFacts('4 double self contained rooms and one single room also self contained collecting 1million.8 per month kabakas land at Nabbingo masaka road wakiso district asking price is 160m slightly negotiable', {});
  assert.strictEqual(rentals.listingType, 'sale');
  assert.strictEqual(rentals.price, 160000000);
  assert.ok(route.rentalsOnTenureLand('6 rentals on mailo land for sale at 200m'));
  assert.ok(!route.rentalsOnTenureLand('2 acres of mailo land for sale with 6 rentals'), 'acres are land on offer too');

  const plots = route.employeePropertyFacts('💎 *SONDE NEW TITLED PLOTS* Mukono town 💎 Each plot is 50*100ft 💎 Selling at shs 85m per plot 💎 Can do Apartments, Rentals, Residential home etc 💎 Ready Titles', {});
  assert.strictEqual(plots.listingType, 'land');
  // A plot with a house of its own is still the house.
  assert.strictEqual(route.employeePropertyFacts('3 bedroom house on 50x100ft plot for sale in Kira at 250m, can fit 4 cars', {}).listingType, 'sale');
});

test('Katende on the Masaka road is in Mpigi, a bare Semuto is in Nakaseke, and other spellings', () => {
  const katende = route.employeePropertyFacts('Price dropped!! 580M ugx* Country Home for sale! Seated on 1.5 Acres of land 6beds, boys quaters. Location Katende, 2.5km Off tarmac Masaka Rd.', {});
  assert.strictEqual(katende.locationPatch.district, 'Mpigi');
  assert.strictEqual(registry.resolveCanonicalUgandaLocationFromText('Katende, Jinja').match.district, 'Jinja');
  assert.strictEqual(route.employeePropertyFacts('Two acres title price 32m per acre location semuto plus coffee plants', {}).locationPatch.district, 'Nakaseke');
  assert.strictEqual(registry.resolveCanonicalUgandaLocationFromText('Ngogolo').match.name, 'Ngogoro');
  assert.strictEqual(registry.resolveCanonicalUgandaLocationFromText('Kasanga').match.name, 'Kansanga');
  assert.strictEqual(registry.resolveCanonicalUgandaLocationFromText('Bulaga').match.district, 'Wakiso');
  assert.strictEqual(registry.resolveCanonicalUgandaLocationFromText('Ssonde').match.name, 'Sonde');
});

// ------------------------------------------------------- 5. paying

test('how to pay, and from which number, is answered; part of it goes to the team', () => {
  const fromHere = route.agentPaymentHowReply('Can I use this number to pay half of money');
  assert.match(fromHere, /^Yes, you can pay from this number/);
  assert.match(fromHere, /\*165\*3#/);
  assert.match(fromHere, /Merchant Code/);
  assert.match(fromHere, /About paying part of it now: I have asked our team/);
  const deposit = route.agentPaymentHowReply('I want to deposit half of money');
  assert.match(deposit, /Merchant Code/);
  assert.doesNotMatch(deposit, /^Yes/);
  assert.match(deposit, /About paying part of it now/);
  const how = route.agentPaymentHowReply('How do I pay?');
  assert.match(how, /Merchant Code/);
  assert.doesNotMatch(how, /part of it/);
  for (const not of ['I want a 3 bedroom house in Kira', 'Land for sale in Kira 50m', 'Thanks']) assert.strictEqual(route.agentPaymentHowReply(not), '', not);
});

// ------------------------------------------------------- 6. videos and one question

test('the same question with a new count of videos is the same words', () => {
  const ask = (n) => `📝 Got your ${n} videos for the house for sale (UGX 280,000,000).\n\nI just need:\n• the *area and district*`;
  assert.strictEqual(route.sameWordsKey(ask(5)), route.sameWordsKey(ask(20)));
  assert.notStrictEqual(route.sameWordsKey(ask(5)), route.sameWordsKey('📝 Got your 5 videos for the plot for sale (UGX 40,000,000).'));
  const now = Date.now();
  const sent = [new Date(now - 12 * 60000).toISOString(), new Date(now - 60000).toISOString()];
  assert.ok(route.sameWordsLimitReached({ copies: sent, inboundKind: 'media', now }), 'a third time in half an hour is held back');
});

test('a description that has waited hours is put in line, and new videos start afresh', () => {
  const now = Date.UTC(2026, 11, 26, 6, 45);
  const data = {
    whatsapp_agent_self_intake: true,
    pending_property_caption: 'HOUSE ON QUICK SALE seated on 12 decimals at 280m',
    pending_caption_sender_ms: Date.UTC(2026, 11, 25, 5, 35),
    pending_property_media: [{ url: 'https://example.invalid/v1.mp4', kind: 'video', sha256: 'a1' }]
  };
  assert.ok(route.employeeCaptionLongWaiting(data, now));
  assert.ok(!route.employeeCaptionLongWaiting({ ...data, pending_caption_sender_ms: now - 30 * 60000 }, now), 'half an hour is still the same property');
  assert.ok(route.setAsideWaitingCaption(data));
  assert.ok(!data.pending_property_caption);
  const queued = route.employeePendingSubmissionQueue(data);
  assert.strictEqual(queued.length, 1);
  assert.match(queued[0].caption, /280m/);
  assert.strictEqual(queued[0].media.length, 1, 'its own video goes with it');
});

// ------------------------------------------------------- 7. bookings

test('a booking is not re-alerted once its day has long gone, and one with oneself is the agent\'s own', () => {
  const now = new Date('2026-12-26T16:00:00Z');
  const base = { status: 'escalated', staff_alerted_at: '2026-12-25T18:11:00Z', created_at: '2026-12-22T19:00:00Z' };
  assert.strictEqual(booking.realertDue({ ...base, preferred_date: '2026-12-24' }, now), false);
  assert.strictEqual(booking.realertDue({ ...base, preferred_date: new Date('2026-12-24T00:00:00Z') }, now), false);
  assert.strictEqual(booking.realertDue({ ...base, preferred_date: '2026-12-27' }, now), true);
  assert.strictEqual(booking.realertDue({ ...base, preferred_date: null }, now), false, 'no day, and four days on');
  assert.ok(booking.bookedOwnListing({ visitor_phone: '+256 700 000 699', agent_whatsapp: '256700000699' }));
  assert.ok(!booking.bookedOwnListing({ visitor_phone: '+256700000111', agent_whatsapp: '256700000699', agent_phone: '0700000699' }));
});
