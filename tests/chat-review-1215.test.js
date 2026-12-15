'use strict';

/**
 * 15 Dec 2026, the review of the afternoon and night of 14 Dec.
 *
 * 1. A broker answered Phillip ("Hello Phillip, nice talking to you…") and was
 *    asked "I think you want to contact support. Reply YES"; her "Yes" was
 *    taken for an "ok" to Phillip and nobody replied.
 * 2. A renter after a house near Kiwafu road or Muyenga said she was a
 *    student, then that she did not want a student room, and was shown
 *    student rooms, without her budget.
 * 3. "50 decimals (half an acre) … 85m" went live at 85M an acre.
 * 4. "Block 143 and Plot 173 and 174, Kyadondo, Wakiso District" put land in
 *    Buwambo under Kyadondo, the county its title is registered in.
 * 5. Houses went live as "4-bed property for sale", one as "property for
 *    sale in Lukwenga", and two with no type at all.
 * 6. One photo of a house went onto the house saved two minutes before.
 * 7. An agent's second voice note and second advert already listed were met
 *    with "🔁 Here it is again:" and the same notice.
 * 8. A guest asking about one stay from its page got a list of four.
 * 9. A new member of staff was asked for her National ID, for a listing she
 *    had started as a customer.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../config/database');
const personThread = require('../services/whatsappPersonThreadService');
const shortTerm = require('../services/shortTermService');
const quality = require('../utils/listingIntakeQuality');
const route = require('../routes/whatsapp');
const t = route.__test;

const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');

function withDb(handler, fn) {
  const savedQuery = db.query;
  const savedClient = db.getClient;
  const calls = [];
  const query = async (sql, params) => {
    calls.push({ sql: String(sql), params });
    return (await handler(String(sql), params)) || { rows: [], rowCount: 0 };
  };
  db.query = query;
  db.getClient = async () => ({ query, release: () => {} });
  return Promise.resolve(fn(calls)).finally(() => { db.query = savedQuery; db.getClient = savedClient; });
}

function withTeamTyping(typed, fn) {
  const saved = personThread.lastTypedByTeam;
  personThread.lastTypedByTeam = async () => typed;
  return Promise.resolve(fn()).finally(() => { personThread.lastTypedByTeam = saved; });
}

// ------------------------------------------------------------ 1. a "Yes" to the assistant's own question

const CONFIRM = 'I think you want to *contact support*.\nReply *YES* to continue or *NO* to stay on the main menu.';
const PHILLIP = 'Hello 👋 This is Phillip from makaug.com. Here it is: 50 decimals in Testville. Please see the land before you pay anything.\n\nPhillip, makaug.com';

test('the assistant\'s guess at where to begin, and its offer of a person, are openings a person on the team answers', () => {
  assert.strictEqual(t.isOpeningReply(CONFIRM, 'en'), true);
  assert.strictEqual(t.isOpeningReply('I think you meant: *search properties*.\nReply *YES* to continue or *NO* to stay on the main menu.', 'en'), true);
  assert.strictEqual(t.isOpeningReply('👋 Want a person from the makaug team? Reply *6* and I will let them know. We answer between 9am and 6pm.', 'en'), true);
  assert.strictEqual(t.isOpeningReply('🔎 *3 homes to rent in Testville*\n1. 2 bedrooms', 'en'), false);
  assert.match(source, /await patchSessionData\(phone, \{ pending_intent_confirmation: null \}\)\.catch\(\(\) => null\);\n\s+return \{ message: '', nextStep: sessionStep \};/);
});

test('her "Yes" to "Reply YES", asked after Phillip wrote, goes to the assistant and is answered', async () => {
  const typed = { at: new Date(Date.now() - 11 * 60 * 1000), text: PHILLIP };
  const recent = [{ text: CONFIRM, created_at: new Date(Date.now() - 2 * 60 * 1000) }, { text: PHILLIP, created_at: typed.at }];
  await withTeamTyping(typed, () => withDb((sql) => {
    if (/FROM whatsapp_messages/.test(sql) && /direction = 'outbound'/.test(sql)) return { rows: recent };
    return null;
  }, async () => {
    assert.strictEqual(await t.handleReplyPlaybook({ phone: '+256700000300', body: 'Yes', step: 'main_menu', session: {} }), null);
    assert.strictEqual(await t.handleReplyPlaybook({ phone: '+256700000300', body: 'No', step: 'main_menu', session: {} }), null);
  }));
  // An "Ok" to Phillip's own message, with no question of ours since, is still his.
  const onlyPhillip = [{ text: PHILLIP, created_at: typed.at }];
  await withTeamTyping(typed, () => withDb((sql) => {
    if (/FROM whatsapp_messages/.test(sql) && /direction = 'outbound'/.test(sql)) return { rows: onlyPhillip };
    return null;
  }, async () => {
    const out = await t.handleReplyPlaybook({ phone: '+256700000300', body: 'Ok', step: 'main_menu', session: {} });
    assert.ok(out && out.silent === true && out.message === '');
  }));
  assert.ok(t.ASSISTANT_YES_NO_QUESTION.test(CONFIRM));
  assert.ok(!t.ASSISTANT_YES_NO_QUESTION.test(PHILLIP));
});

test('an agent\'s "Yes" to the assistant\'s own question is not left for the person who typed before it', async () => {
  const typed = { at: new Date(Date.now() - 30 * 60 * 1000), text: 'Thanks for the plot.' };
  await withTeamTyping(typed, () => withDb((sql) => {
    if (/FROM whatsapp_messages/.test(sql) && /direction = 'outbound'/.test(sql)) return { rows: [{ text: CONFIRM, created_at: new Date() }] };
    return null;
  }, async () => {
    assert.strictEqual(await t.agentTalkIsForAPerson({ phone: '256700000644', agent: { full_name: 'Testa Bay Property' }, said: 'Yes' }), false);
  }));
});

// ------------------------------------------------------------ 2. a student who wants a house

const RENTER_1 = 'I want house rent in kiwafu road or muyenga not far from main road by 800k for one bed room or 2 bed room by 750k can u find for us please';
const RENTER_2 = "Okey can find in kiwafu the problem is am student I learn kablagla area shouldn't be far";
const RENTER_3 = 'No am not saying student room but am saying house rent i want is not far to kablagla kansanga so can u find in kiwafu';
const brief = () => ({ last_search_brief: { search_type: 'rent', area: 'Kansanga', max_budget_ugx: 800000, property_type: 'house', beds_min: 2, at: new Date(Date.now() - 2 * 60 * 1000).toISOString() } });

test('Kiwafu beside Muyenga or Kabalagala is Kansanga, and "kablagla" is Kabalagala', () => {
  assert.match(t.normalizeWhatsappSearchText('I learn kablagla'), /Kabalagala/);
  assert.match(t.kiwafuOfKampala('house in kiwafu road or muyenga'), /Kansanga or muyenga/);
  assert.strictEqual(t.kiwafuOfKampala('plot in kiwafu entebbe near the lake'), 'plot in kiwafu entebbe near the lake');
  assert.strictEqual(t.kiwafuOfKampala('house in kiwafu'), 'house in kiwafu', 'on its own it is left as it is');
  const first = t.extractNaturalSearchFilters(RENTER_1, {}, 'any', {});
  assert.strictEqual(first.searchType, 'rent');
  assert.strictEqual(first.area, 'Kansanga');
  assert.strictEqual(first.maxBudgetUgx, 800000);
});

test('"am student" after a search for a house keeps the house, its size and its budget', () => {
  const said = t.extractNaturalSearchFilters(RENTER_2, {}, 'any', brief());
  assert.notStrictEqual(said.searchType, 'student');
  assert.ok(['Kabalagala', 'Kansanga'].includes(said.area), said.area);
  const goesOn = t.continueFromLastSearch(said, brief());
  assert.strictEqual(goesOn.searchType, 'rent');
  assert.strictEqual(goesOn.propertyType, 'house');
  assert.strictEqual(goesOn.bedsMin, 2);
  assert.strictEqual(goesOn.maxBudgetUgx, 800000);
});

test('"not saying student room but house rent" is a house to rent, with the budget it had', () => {
  const said = t.extractNaturalSearchFilters(RENTER_3, {}, 'any', brief());
  assert.strictEqual(said.searchType, 'rent');
  const goesOn = t.continueFromLastSearch(said, brief());
  assert.strictEqual(goesOn.maxBudgetUgx, 800000);
  assert.strictEqual(goesOn.bedsMin, 2);
});

test('a student who asks for a student room or a hostel still gets one', () => {
  assert.strictEqual(t.extractNaturalSearchFilters('I am a student looking for a room near Makerere', {}, 'any', {}).searchType, 'student');
  assert.strictEqual(t.extractNaturalSearchFilters('hostel near kyambogo 300k', {}, 'any', {}).searchType, 'student');
  assert.strictEqual(t.extractNaturalSearchFilters('student room near Kansanga under 400k', {}, 'any', brief()).searchType, 'student');
});

test('a place followed by a sentence is the place, not the sentence', () => {
  const area = t.parseAreaFromText("can find in Kansanga the problem is i learn far from here and it is hard", {});
  assert.strictEqual(area, 'Kansanga');
});

// ------------------------------------------------------------ 3. half an acre

test('"50 decimals (half an acre) … 85m" is 85M for the half acre, not 85M an acre', () => {
  const ssisa = 'End of the year deal , 50 decimals (half an acre) on sale at a price of 85m with a private mailo land title located at testa ngogolo';
  assert.strictEqual(quality.pricePeriodForUnitQuote(ssisa), '');
  assert.strictEqual(t.perUnitPriceFacts(ssisa, 85000000).perUnit, false);
  const facts = t.employeePropertyFacts(ssisa, {});
  assert.strictEqual(facts.price, 85000000);
  assert.strictEqual(facts.pricePeriod, 'once');
  // A rate is still a rate.
  assert.strictEqual(quality.pricePeriodForUnitQuote('Selling at shs 90m per acre'), 'acre');
  assert.strictEqual(quality.pricePeriodForUnitQuote('2 acres at 40m an acre'), 'acre');
  assert.strictEqual(quality.pricePeriodForUnitQuote('half an acre at 85m an acre'), 'acre');
  assert.strictEqual(quality.pricePeriodForUnitQuote('a quarter of an acre for 30m'), '');
});

// ------------------------------------------------------------ 4. the county a title is registered in

test('land in Buwambo, its title registered in Kyadondo, is in Buwambo', () => {
  const caption = '💎 Two Acres; Buwambo Lugo Menvu Wakiso district 💎 Direct Transfer, Ready cut title 💎 Selling at shs 90m per acre. We can sell each acre separately 💎 Private Mailo, Block 143 and Plot 173 and 174, Kyadondo, Wakiso District 💎 Ideal for Residential purposes, etc Call;.....';
  const facts = t.employeePropertyFacts(caption, {});
  assert.strictEqual(facts.locationPatch.area, 'Buwambo');
  assert.strictEqual(facts.locationPatch.district, 'Wakiso');
  assert.strictEqual(facts.pricePeriod, 'acre');
});

// ------------------------------------------------------------ 5. a house is a house

test('titles name the home, and start with a capital', () => {
  assert.strictEqual(t.ownerForwardListingTitle({ listingType: 'sale', area: 'Testville', bedrooms: 4, propertyType: 'house' }), '4-bed house for sale in Testville');
  assert.strictEqual(t.ownerForwardListingTitle({ listingType: 'sale', area: 'Testville', bedrooms: null, propertyType: 'house' }), 'House for sale in Testville');
  assert.strictEqual(t.ownerForwardListingTitle({ listingType: 'sale', area: 'Testville', bedrooms: null, propertyType: '' }), 'Property for sale in Testville');
  assert.strictEqual(t.ownerForwardListingTitle({ listingType: 'rent', area: 'Testville', bedrooms: 2, propertyType: 'apartment' }), '2-bed apartment for rent in Testville');
  assert.strictEqual(t.ownerForwardListingTitle({ listingType: 'land', area: 'Testville' }), 'Land for sale in Testville');
  assert.strictEqual(t.titleHomeWord('villa'), 'villa');
  assert.strictEqual(t.titleHomeWord('commercial'), 'property');
});

test('bedrooms for sale with their plot or quarters are a house; anything else keeps its own word', () => {
  assert.strictEqual(t.advertPropertyType('Testville - Entebbe road 3 bedrooms | Plus maids quarters. Price 490M ugx', 'sale'), 'house');
  assert.strictEqual(t.advertPropertyType('New construction for sale in testa at 570m having 4 bedrooms 4 toilets on 13 decimals ready tittle', 'sale'), 'house');
  assert.strictEqual(t.advertPropertyType('3 bedroom apartment for sale in Testville 450m', 'sale'), 'apartment');
  assert.strictEqual(t.advertPropertyType('2 bedrooms for rent in Testville 800k', 'rent'), null, 'to rent, a flat as often as a house');
  assert.strictEqual(t.advertPropertyType('Selling 4 bedrooms in Testville at 300m', 'sale'), null, 'nothing says it stands on its own plot');
});

// ------------------------------------------------------------ 6. one album, one property

const SAVED = '11111111-2222-4333-8444-555555555515';
const T0 = 1797360655000; // the Kimwanyi house saved
const photo = (n) => ({ url: `https://media.makaug.com/test/kyali-${n}.jpg`, sha256: `sha-kyali-${n}`, kind: 'image', mimeType: 'image/jpeg' });

test('the rest of an album held since goes with the words, and the photo on the house before comes back to them, first', async () => {
  const data = {
    whatsapp_agent_self_intake: true,
    agent: { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', full_name: 'Test Agent' },
    current_property_id: SAVED,
    property_media_meta: { [SAVED]: { at: T0 } }
  };
  // The first photo of four went onto the Kimwanyi house; the other three were held.
  t.noteAgentAddOnMedia(data, { propertyId: SAVED, storedMedia: [photo(1)], senderMs: T0 + 110000 });
  data.pending_property_media = [photo(2), photo(3), photo(4)];
  data.pending_orphan_sender_ms = T0 + 110000;
  data.current_sender_ms = T0 + 114000;
  await withDb((sql) => {
    if (/SELECT id, area, price, status FROM properties/.test(sql)) return { rows: [{ id: SAVED, area: 'Kimwanyi', price: '570000000', status: 'pending' }] };
    if (/FOR UPDATE/.test(sql)) return { rows: [{ id: SAVED, extra_fields: { media_sha256: ['sha-kim-1', 'sha-kyali-1'], video_urls: [] } }] };
    if (/COUNT\(\*\)::int AS count/.test(sql)) return { rows: [{ count: 4, primary_url: 'https://media.makaug.com/test/kim-1.jpg' }] };
    return null;
  }, async (calls) => {
    const taken = await t.takeBackAgentAddOnPhotos({ data, cleanBody: 'House for sale in kyaliwajara close to main road 5 Bedrooms Plot size: 20 Decimals Price: 600M Ugx', inboundMessageId: 'w-2' });
    assert.strictEqual(taken, 1);
    assert.ok(calls.some((c) => /DELETE FROM property_images/.test(c.sql)));
  });
  assert.deepStrictEqual(t.employeePendingStoredMedia(data).map((item) => item.url), [1, 2, 3, 4].map((n) => photo(n).url));
});

test('media held from before the album began stays where it is', async () => {
  const data = {
    whatsapp_agent_self_intake: true,
    agent: { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', full_name: 'Test Agent' },
    current_property_id: SAVED,
    property_media_meta: { [SAVED]: { at: T0 } }
  };
  t.noteAgentAddOnMedia(data, { propertyId: SAVED, storedMedia: [photo(1)], senderMs: T0 + 110000 });
  data.pending_property_media = [photo(9)];
  data.pending_orphan_sender_ms = T0 - 10 * 60 * 1000;
  data.current_sender_ms = T0 + 114000;
  await withDb(() => null, async (calls) => {
    assert.strictEqual(await t.takeBackAgentAddOnPhotos({ data, cleanBody: 'House for sale in Testville 5 bedrooms 600M' }), 0);
    assert.ok(!calls.some((c) => /DELETE FROM property_images/.test(c.sql)));
  });
});

// ------------------------------------------------------------ 7. a notice is said once

test('the voice-note notice is said once; a second advert already listed hears "too"', async () => {
  const VOICE = '🎙️ Got your voice note. A voice note cannot go on a listing, so nothing was added from it. If it has details I should add (the size, the price, the exact place), please type them here.';
  const ALREADY = '👍 That property is already with us — no need to send it again.';
  let sent = [];
  await withDb((sql) => (/FROM outbound_message_queue/.test(sql) ? { rows: sent.map((text) => ({ text })) } : null), async () => {
    assert.strictEqual(await t.noticeSaidLately('256700000443', VOICE), null, 'the first time it goes');
    sent = [VOICE];
    assert.strictEqual(await t.noticeSaidLately('256700000443', VOICE), 'skip');
    sent = [ALREADY];
    assert.strictEqual(await t.noticeSaidLately('256700000443', ALREADY), '👍 That one is already with us too — no need to send it again.');
    sent = [ALREADY, '👍 That one is already with us too — no need to send it again.'];
    assert.strictEqual(await t.noticeSaidLately('256700000443', ALREADY), 'skip');
    assert.strictEqual(await t.noticeSaidLately('256700000443', '👍 That property is already with us — no need to send it again. I updated its price.'), null, 'a price change is news');
    assert.strictEqual(await t.noticeSaidLately('256700000443', '✅ *Saved — your property in Testville is with our team for review.*'), null);
  });
  assert.match(source, /const onceNotice = await noticeSaidLately\(phone, text\)\.catch\(\(\) => null\);\n\s+if \(onceNotice === 'skip'\) return null;/);
});

// ------------------------------------------------------------ 8. the stay a guest names

test('a guest asking about one stay from its page is told about that stay, and that a stay found online is not ours to check', async () => {
  const saved = { get: shortTerm.getShortTermListing, search: shortTerm.searchShortTermListings };
  const asked = { id: 'st-1', reference: 'ST-000053', title: '1-bed apartment in Testville', area: 'Testville', nightly_display: 'UGX 180,000', url: '/short-term/test-st-000053', found_online: true, do_not_message: true, source_url: 'https://www.tiktok.com/@testa.homes' };
  shortTerm.getShortTermListing = async () => asked;
  shortTerm.searchShortTermListings = async () => ({ listings: [asked, { reference: 'ST-000054', title: '1-bed house in Testville', area: 'Testville', nightly_display: 'UGX 150,000', url: '/short-term/test-st-000054' }] });
  try {
    await withDb((sql) => (/FROM st_listing WHERE UPPER\(reference\)/.test(sql) ? { rows: [{ id: 'st-1' }] } : null), async () => {
      const reply = await t.shortStayGuestReply({ phone: '', text: 'Hi makaug.com, I am asking about short stay ST-000053 (1-bed apartment in Testville). Please help me check availability.', ask: {}, sessionData: {} });
      assert.match(reply, /^🛏️ \*1-bed apartment in Testville\* \(ST-000053\) — UGX 180,000 a night/);
      assert.match(reply, /We found this place online and have not checked it/);
      assert.match(reply, /use the post it came from: https:\/\/www\.tiktok\.com\/@testa\.homes/);
      assert.match(reply, /Other stays near Testville, cheapest first:\n\n1\. 1-bed house in Testville — UGX 150,000 a night/);
      assert.doesNotMatch(reply, /1\. 1-bed apartment in Testville/, 'the stay asked about is not listed again');
    });
    // One of ours: its dates are asked, to check with the host.
    shortTerm.getShortTermListing = async () => ({ ...asked, found_online: false, do_not_message: false, source_url: null });
    await withDb((sql) => (/FROM st_listing WHERE UPPER\(reference\)/.test(sql) ? { rows: [{ id: 'st-1' }] } : null), async () => {
      const reply = await t.shortStayGuestReply({ phone: '', text: 'I am asking about short stay ST-000053 (1-bed apartment in Testville).', ask: {}, sessionData: {} });
      assert.match(reply, /To check ST-000053 for you, tell me which date you arrive and how many people are staying\. A person on our team will ask the host/);
      assert.doesNotMatch(reply, /found this place online/);
    });
  } finally {
    shortTerm.getShortTermListing = saved.get;
    shortTerm.searchShortTermListings = saved.search;
  }
});

// ------------------------------------------------------------ 9. staff, and a listing begun as a customer

test('a member of staff\'s "Got it" drops the listing she began as a customer, and is not answered', async () => {
  assert.ok(t.CUSTOMER_LISTING_STEPS.has('ask_selfie'));
  assert.ok(!t.CUSTOMER_LISTING_STEPS.has('employee_property_media'));
  const session = {
    phone: '256700000403',
    current_step: 'ask_selfie',
    language: 'en',
    listing_draft: { listing_type: 'rent', title: '3 double rental rooms' },
    session_data: { employee_role: 'staff' },
    last_message_at: new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString()
  };
  await withDb(() => null, async (calls) => {
    const out = await t.processMessage('256700000403', 'Got it', null, null, { session, language: 'en' });
    assert.strictEqual(out.message, '');
    assert.ok(calls.some((c) => /SET current_step = 'main_menu', listing_draft = '\{\}'::jsonb/.test(c.sql)), 'the old listing goes');
    assert.ok(!calls.some((c) => /National ID/.test(JSON.stringify(c.params || []))));
  });
});
