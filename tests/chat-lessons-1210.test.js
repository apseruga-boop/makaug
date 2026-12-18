'use strict';

/**
 * 10 Dec 2026, the day's chats, reviewed in the evening.
 *
 * 1. A building on Kampala Road "💰 *Monthly Revenue* : UGX 380M/Month ·
 *    💵 *Asking Price* : $20M" went live at USh 380M, saved as "Kampala" and
 *    pinned in Munyonyo. "For sale at $20m" and "20 million us dollars" then
 *    became two new properties at UGX 20M, and "Wrong information" got nothing.
 * 2. A new agent's Kibuli flat "at 1,5 million" went up at 5,000,000 a month.
 *    "Also this at 300k$ … 4 bedrooms" was a house "in Also"; "It's in muyenga
 *    that one" became a property of its own; "5bhk in Kigo at $500k." and its
 *    eleven photos went to the "Also" house; "Okay fine thank you" was added
 *    to a description; "Munyoyo" was asked about.
 * 3. "House 4 Sale … it is ft-40-45m it's at aprica of 27m" was a house in
 *    "Aprica" at 45m, and the same shops in Nateete on 17 decimals went live
 *    three times.
 * 4. A man writing in Luganda: "Boss" after "Hi" was not understood, his MENU
 *    got nothing, and "Omale okube kunambayange" (call me on my number) was
 *    neither answered nor passed on.
 * 5. "1 bedroom … around Mutungo, 300k-350k" was shown "the cheapest
 *    1-bedroom houses": a 3-bedroom house at 2M.
 *
 * The adverts' words are as sent; no name or number here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../config/database');
const route = require('../routes/whatsapp');
const t = route.__test;
const { decideIntakeRepeat, captionLandDecimals } = require('../utils/listingIntakeQuality');
const { propertyPriceMetadata } = require('../utils/propertyPriceCurrency');

const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');

const CBD = '*PRIME CBD COMMERCIAL PROPERTY FOR SALE*\n📍 *Location* : Kampala Road (CBD)\n📐 *Size* : 37 Decimals (Freehold Title Ready)\n💰 *Monthly Revenue* : UGX 380M/Month\n💵 *Asking Price* : $20M (Negotiable)\n💼 High-yield investment opportunity in the heart of Kampala!';
const KIBULI = 'This one in kibuli 3 bedrooms at 1,5 million';
const ALSO = 'Also this at 300k$ but negotiable 4 bedrooms';
const KIGO = '5bhk in Kigo at $500k.';
const MUNYOYO = 'This one in Munyoyo 7 bedrooms on sell at 1 m Dollar but negotiable price new house';
const HOUSE_27 = "QUICK SALE MONEY NEEDED \nHouse 4 Sale it has two room,sitting room,bathroom and astore it is ft-40-45m it's at aprica of 27m it is located in Lukwenga Ssetema road muyeje. Call me Whatsapp number";
const SHOPS_17 = 'QUICK SALE  MONEY NEEDED       Shops 4 Sale Located in Natete Nakawaka Road at aprica of 460M they Occupying land of decimal 17 and it also has a land title. Collect 4m per month  : call me Whatsapp number';
const PLOT_17 = '💎 *Commercial 17 Decimals plot with an Old structure*\n💎 Currently collecting 4m Ugx\n💎 Location; Nateete along Nakawuka Road\n💎 Titled\n💎 Selling at shs 460m Ugx';

const facts = (caption) => t.employeePropertyFacts(caption, {});

// ------------------------------------------------------------------ prices

test('"at 1,5 million" is one and a half million a month, not five', () => {
  const f = facts(KIBULI);
  assert.strictEqual(f.price, 1500000);
  assert.strictEqual(f.listingType, 'rent');
  assert.strictEqual(f.locationPatch.area, 'Kibuli');
  assert.strictEqual(t.parseListingPriceDraft('rent 2,5m a month'), 2500000);
  // A thousands comma is still a thousands comma, and a list is still a list.
  assert.strictEqual(t.parseListingPriceDraft('price 1,500,000'), 1500000);
  assert.strictEqual(t.parseListingPriceDraft('plots ranges from 18m,20m and 25m'), 18000000);
});

test('the building is priced at its asking price in dollars, not its monthly revenue, and placed in Kampala Central', () => {
  const f = facts(CBD);
  assert.strictEqual(f.priceMetadata.price_original, 20000000);
  assert.strictEqual(f.priceMetadata.price_original_currency, 'USD');
  assert.notStrictEqual(f.price, 380000000);
  assert.strictEqual(f.locationPatch.area, 'Kampala Central');
  assert.strictEqual(f.locationPatch.district, 'Kampala');
  assert.deepStrictEqual(t.employeePropertyMissing(f), []);
  // What the agent is told: the price as he gave it, and that it shows as on application.
  const lines = t.agentPropertyDetailLines(f, CBD).join('\n');
  assert.match(lines, /💰 USD 20,000,000 \(shown as price on application until our team checks it\)/);
  assert.match(lines, /📍 Kampala Central, Kampala/);
});

test('"$20m" and "20 million us dollars" are dollars, however large', () => {
  for (const said of ['For sale at $20m', "It's a commercial building on sale at 20 million us dollars."]) {
    const f = facts(said);
    assert.strictEqual(f.priceMetadata.price_original, 20000000, said);
    assert.strictEqual(f.priceMetadata.price_original_currency, 'USD', said);
  }
  // A dollar figure with no million written is still checked as before.
  assert.strictEqual(propertyPriceMetadata('USD 380000000').supported, false);
  assert.strictEqual(propertyPriceMetadata('usd 20m', { usdMagnitudeWritten: true }).price_original, 20000000);
});

test('"ft-40-45m" is the plot, "aprica of 27m" is the price, and Aprica is not a place', () => {
  const f = facts(HOUSE_27);
  assert.strictEqual(f.price, 27000000);
  assert.notStrictEqual(f.locationPatch.area, 'Aprica');
  assert.ok(!t.employeePropertyMissing(f).some((item) => /Aprica/.test(item)));
  assert.strictEqual(facts(SHOPS_17).price, 460000000);
  assert.strictEqual(t.maskPlotSizeFigures('it is ft-40-45m at 27m'), 'it is  plot size  at 27m');
  assert.strictEqual(t.captionForFacts('*Asking Price* : $20M · 50*100'), ' Asking Price : $20M · 50x100');
});

// ------------------------------------------------------------------ places

test('"Also" is never a place, and a house priced in the hundreds of thousands of dollars is for sale', () => {
  const f = facts(ALSO);
  assert.notStrictEqual(f.locationPatch.area, 'Also');
  assert.strictEqual(f.listingType, 'sale');
  assert.strictEqual(f.bedroomDraft.bedrooms, 4);
  assert.deepStrictEqual(t.employeePropertyMissing(f), ['exact area and district']);
});

test('"5bhk in Kigo at $500k." is a 5-bedroom house for sale in Kigo, complete as sent', () => {
  const f = facts(KIGO);
  assert.strictEqual(f.bedroomDraft.bedrooms, 5);
  assert.strictEqual(f.listingType, 'sale');
  assert.strictEqual(f.locationPatch.area, 'Kigo');
  assert.deepStrictEqual(t.employeePropertyMissing(f), []);
});

test('Munyoyo is Munyonyo, in Kampala', () => {
  const f = facts(MUNYOYO);
  assert.strictEqual(f.locationPatch.area, 'Munyonyo');
  assert.strictEqual(f.locationPatch.district, 'Kampala');
  assert.deepStrictEqual(t.employeePropertyMissing(f), []);
});

test('courtesy in several words is courtesy, and a description is not', () => {
  for (const said of ['Okay fine thank you🙏', 'Ok fine', 'Fine thank you', 'Okay thanks']) assert.ok(t.isCourtesyOnly(said), said);
  for (const said of ['Fine house in Kira', 'This one for sell only', 'okay 3 bedrooms']) assert.ok(!t.isCourtesyOnly(said), said);
});

// ------------------------------------------------- answers belong to the waiting property

test('"It\'s in muyenga that one" answers the waiting description, which is then complete', () => {
  const reply = "It's in muyenga that one";
  assert.ok(t.replyAnswersWaitingCaption(ALSO, reply, facts(reply), {}));
  const merged = facts(`${ALSO}\n${reply}`);
  assert.strictEqual(merged.locationPatch.area, 'Muyenga');
  assert.deepStrictEqual(t.employeePropertyMissing(merged), []);
  // A new property of its own is not an answer.
  assert.ok(!t.replyAnswersWaitingCaption(ALSO, KIGO, facts(KIGO), {}));
  assert.ok(!t.replyAnswersWaitingCaption('', reply, facts(reply), {}));
});

test('a reply merged into the waiting description stays with it and its photos', () => {
  assert.match(source, /if \(pendingCaption && !mergedWithPendingCaption && !employeeCaptionLikelySameProperty\(pendingCaption, textCaption, data\)\) \{\n\s+rememberEmployeeQueuedSubmission/);
  assert.match(source, /if \(\(pendingStoredMedia\.length \|\| replyAnswersWaitingCaption\(pendingCaption, cleanBody, textOnlyFacts, data\)\)/);
});

test('a photo whose own words give a place and a price is its own property, not the one waiting', () => {
  const caption = t.employeeMediaMessageCaption({ cleanBody: KIGO, pendingCaption: ALSO, agentSelfIntake: true, data: {} });
  assert.strictEqual(caption, KIGO);
  // Words that describe nothing still leave the waiting description in place.
  assert.strictEqual(t.employeeMediaMessageCaption({ cleanBody: 'Hello Mkaug', pendingCaption: KIGO, agentSelfIntake: true, data: {} }), KIGO);
});

// ------------------------------------------------------------ corrections after a save

function withDb(handler, fn) {
  const saved = db.query;
  const calls = [];
  db.query = async (sql, params) => {
    calls.push({ sql: String(sql), params });
    return handler(String(sql), params) || { rows: [], rowCount: 0 };
  };
  return Promise.resolve(fn(calls)).finally(() => { db.query = saved; });
}

const PROPERTY = '11111111-2222-4333-8444-555555555555';
const agentData = (secondsAgo = 60) => ({
  whatsapp_agent_self_intake: true,
  agent: { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', full_name: 'Test Agent' },
  current_property_id: PROPERTY,
  property_ids: [PROPERTY],
  property_media_meta: { [PROPERTY]: { at: Date.now() - secondsAgo * 1000 } }
});

test('"For sale at $20m", a minute after the save, corrects that property\'s price, shown as price on application', async () => {
  await withDb((sql) => {
    if (/SELECT id, listing_type, area, district, bedrooms, status, extra_fields/.test(sql)) {
      return { rows: [{ id: PROPERTY, listing_type: 'commercial', area: 'Kampala Central', district: 'Kampala', bedrooms: null, status: 'pending', extra_fields: {} }] };
    }
    return null;
  }, async (calls) => {
    const reply = await t.applyAgentCorrection({ data: agentData(), cleanBody: 'For sale at $20m' });
    assert.match(reply, /✏️ \*Updated\* — 💰 price is now USD 20,000,000 \(shown as price on application until our team checks it\)/);
    const update = calls.find((c) => /^\s*UPDATE properties SET price = /.test(c.sql));
    assert.ok(update, 'the property is updated');
    assert.strictEqual(update.params[1], null, 'no number above the plausible range is stored');
    const extra = JSON.parse(update.params[update.params.length - 1]);
    assert.strictEqual(extra.price_on_application, true);
    assert.strictEqual(extra.implausible_price_raw.price_original, 20000000);
  });
});

test('long after the save, or with a place of its own, a priced line is not a correction', async () => {
  await withDb(() => null, async () => {
    assert.strictEqual(await t.applyAgentCorrection({ data: agentData(2 * 60 * 60), cleanBody: 'For sale at $20m' }), null);
    assert.strictEqual(await t.applyAgentCorrection({ data: agentData(), cleanBody: 'Plot for sale in Kira at 50m' }), null);
    assert.strictEqual(await t.applyAgentCorrection({ data: agentData(), cleanBody: '3 bedroom house for sale at 300m' }), null);
  });
});

test('a bare price for another kind of property is not a correction of the house just saved', async () => {
  await withDb((sql) => (/SELECT id, listing_type, area, district, bedrooms, status, extra_fields/.test(sql)
    ? { rows: [{ id: PROPERTY, listing_type: 'sale', area: 'Kira', district: 'Wakiso', bedrooms: 3, status: 'pending', extra_fields: {} }] }
    : null), async (calls) => {
    assert.strictEqual(await t.applyAgentCorrection({ data: agentData(), cleanBody: 'Land for sale at 50m' }), null);
    assert.ok(!calls.some((c) => /^\s*UPDATE properties SET price/.test(c.sql)));
  });
});

test('"Wrong information" is passed to the team, and the agent is asked what should change', async () => {
  assert.ok(t.AGENT_SAYS_WRONG.test('Wrong information'));
  assert.ok(t.AGENT_SAYS_WRONG.test("That's wrong"));
  assert.ok(t.AGENT_SAYS_WRONG.test('not correct'));
  assert.ok(!t.AGENT_SAYS_WRONG.test('Wrong number'));
  assert.ok(!t.AGENT_SAYS_WRONG.test('The price is wrong it is 20m'));
  await withDb((sql) => (/RETURNING title/.test(sql) ? { rows: [{ title: 'Commercial land for sale in Kampala' }] } : null), async (calls) => {
    const reply = await t.agentSaysSavedIsWrong({ data: agentData(), cleanBody: 'Wrong information' });
    assert.match(reply, /Sorry about that\. I have told our team that something about \*Commercial land for sale in Kampala\* is wrong/);
    assert.match(reply, /reply with what should change/);
    assert.ok(calls.some((c) => /agent_corrections/.test(c.sql) && c.params.includes('Wrong information')));
  });
  assert.match(source, /if \(data\.whatsapp_agent_self_intake === true && AGENT_SAYS_WRONG\.test\(normalizeInput\(cleanBody\)\)\) \{/);
});

// ------------------------------------------------------------ the same plot again

test('the same agent\'s 17 decimals in Nateete, in other words, is the same property; a lower price is its new price', () => {
  assert.strictEqual(captionLandDecimals(SHOPS_17), 17);
  assert.strictEqual(captionLandDecimals(PLOT_17), 17);
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const row = (price, caption, createdAt = yesterday) => ({ id: `row-${price}`, status: 'approved', price, area: 'Nateete', district: 'Kampala', source_caption: caption, phone_digits: '256700000443', created_at: createdAt });
  const incoming = (caption, price) => ({ caption, captionHash: 'x', phoneDigits: '0700000443', area: 'Nateete', price });
  assert.strictEqual(decideIntakeRepeat(incoming(PLOT_17, 460000000), [row(460000000, SHOPS_17)])?.match_type, 'duplicate');
  assert.strictEqual(decideIntakeRepeat(incoming(SHOPS_17, 460000000), [row(550000000, 'Shops for sale in Nateete on 17 decimals at 550m')])?.match_type, 'price_update');
  // Another size, or a month and more ago, is another property.
  assert.strictEqual(decideIntakeRepeat(incoming('Commercial 50 decimals plot in Nateete at 460m', 460000000), [row(460000000, SHOPS_17)]), null);
  const longAgo = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
  assert.strictEqual(decideIntakeRepeat(incoming(PLOT_17, 400000000), [row(460000000, SHOPS_17, longAgo)]), null);
  assert.match(source, /AS phone_digits,\n\s+created_at\n\s+FROM properties/);
});

// ------------------------------------------------------------ the man writing in Luganda

test('Luganda in everyday words is read as Luganda', () => {
  for (const said of ['Omale okube kunambayange', 'Sebo esim egenda zikira', 'Gyebale ko ssebo']) {
    assert.strictEqual(t.detectLanguageFromText(said).code, 'lg', said);
  }
  assert.strictEqual(t.detectLanguageFromText('I need a house to rent in Kira').code, 'en');
});

test('asking to be called is heard, in Luganda as in English, and said back in their language', () => {
  for (const said of ['Omale okube kunambayange', 'Please call me', 'call me on this number', 'Nipigie tafadhali']) assert.ok(t.asksToBeCalled(said), said);
  for (const said of ['I will call you later', 'Who do I call?', 'Call centre hours']) assert.ok(!t.asksToBeCalled(said), said);
  assert.match(t.callRequestReply('lg'), /Nsabye ttiimu yaffe okukukubira ku namba eno/);
  assert.match(t.callRequestReply('en'), /I have asked our team to call you on this number/);
  assert.match(source, /if \(!transcriptRecord\?\.text && asksToBeCalled\(effectiveBody\)\) \{/);
});

test('MENU gives the assistant back after "I did not understand you twice", as that reply says', () => {
  // Other reasons a chat went to a person may share it (returned_our_call, 18 Dec 2026).
  assert.match(source, /\['asked_for_person', 'not_understood_twice'(?:, '[a-z_]+')*\]\.includes\(conversationControl\?\.metadata\?\.needs_person_reason\)/);
});

test('"Boss" after "Hi" is courtesy, not something not understood', () => {
  assert.ok(t.isCourtesyOnly('Boss'));
  assert.match(source, /if \(\(isStrayKeys\(cleanBody\) \|\| isCourtesyOnly\(cleanBody\)\) && await talkingWithThemJustNow\(phone, \{ waMessageId: runtime\.waMessageId \}\)\) \{/);
});

// ------------------------------------------------------------ the cheapest list

test('the cheapest list keeps the size asked for', () => {
  const threeBed = { id: 'a', bedrooms: 3, title: '3-bedroom house in Mutungo Bina', price: 2000000 };
  const oneBed = { id: 'b', bedrooms: 1, title: '1 bedroom house in Mutungo', price: 450000 };
  const unknown = { id: 'c', bedrooms: null, title: '1 Bedroom & Sitting Room for Rent Mutungo', price: 400000 };
  const vague = { id: 'd', bedrooms: null, title: 'House for rent in Mutungo', price: 380000 };
  assert.deepStrictEqual(t.sizeAskedOnly([threeBed], { bedsMin: 1 }), []);
  assert.deepStrictEqual(t.sizeAskedOnly([threeBed, oneBed, unknown, vague], { bedsMin: 1 }).map((row) => row.id), ['b', 'c']);
  assert.deepStrictEqual(t.sizeAskedOnly([threeBed, vague], {}).map((row) => row.id), ['a', 'd']);
  assert.match(source, /if \(!exactMatch\) rows = sizeAskedOnly\(withinReachOfBudget\(rows, budget, \{ budget: true \}\), normalizedFilters\);/);
  assert.match(source, /\/\/ Nothing of the size asked for: the team has the request, and that is the answer\.\n\s+if \(teamLine && !rows\.length\) return/);
});

test('saved, the building keeps USD 20M as given, shows as price on application, and is pinned in Kampala Central', async () => {
  const savedQuery = db.query;
  const savedClient = db.getClient;
  const calls = [];
  const handler = async (sql, params) => {
    calls.push({ sql: String(sql), params });
    if (/INSERT INTO properties/.test(String(sql))) return { rows: [{ id: '99999999-2222-4333-8444-555555555555', inquiry_reference: 'MK-TEST' }] };
    return { rows: [], rowCount: 0 };
  };
  db.query = handler;
  db.getClient = async () => ({ query: handler, release: () => {} });
  try {
    const out = await route.importForwardedAdvert({
      phone: '256700000232',
      agent: { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', full_name: 'Test Agent', whatsapp: '+256700000232', status: 'approved' },
      group: { caption: CBD, media: [] },
      inboundMessageId: 'cbd-1'
    });
    assert.strictEqual(out.area, 'Kampala Central');
    const insert = calls.find((c) => /INSERT INTO properties/.test(c.sql));
    assert.ok(insert, 'saved for review');
    const p = insert.params;
    assert.strictEqual(p[5], null, 'no price above the plausible range is stored as a number');
    assert.strictEqual(p[7], 'USD');
    assert.strictEqual(p[8], 20000000);
    assert.strictEqual(p[11], 'once', 'not a monthly price: the revenue is monthly, the building is sold');
    const extra = JSON.parse(p[20]);
    assert.strictEqual(extra.price_on_application, true);
    assert.strictEqual(extra.price_review, 'implausible');
    assert.strictEqual(Number(p[22]).toFixed(2), '0.31');
    assert.strictEqual(Number(p[23]).toFixed(2), '32.58');
  } finally {
    db.query = savedQuery;
    db.getClient = savedClient;
  }
});
