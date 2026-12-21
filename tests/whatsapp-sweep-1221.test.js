'use strict';

/**
 * 21 Dec 2026, the day's chats in Kampala.
 *
 * - Plots sold on their own went to review as houses: "Very nice rentals as
 *   well as beautiful home" and "Best use: Residential home, Apartments
 *   Rentals" are what the area or the plot is good for.
 * - "#Primary/#nursery #school on market" went live as land.
 * - "1bedroom and sitting room 600k, 3bedrooms 1.5m and single room 400k"
 *   went live as one 1-bed at 1.5M a month.
 * - Asked "which district Kapeeka-Lwetunga is in — e.g. Luwero", the agent
 *   answered "Luwero". Kapeeka is in Nakaseke.
 * - "in mpigi district mbaazi phase 2 ... (bujuuko)" was approved in Wakiso.
 * - "PRICE REDUCED FRM 350M TO 270M" went to review at 350M, and "The price
 *   reduced from 350M to 270M now" became a new property waiting for photos.
 * - "Buyala, mpiigi district" corrected the plot saved after the Buyala one.
 * - "any house rent in kira double room", after a Kira room's card, got the
 *   same card again.
 * - A newcomer sent seven adverts with photos, was asked "reply 1" and never
 *   answered, and nothing was saved; one line between them was searched.
 *
 * No name or number here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const db = require('../config/database');
const registry = require('../utils/ugandaLocationRegistry');
const route = require('../routes/whatsapp').__test;

const facts = (caption) => route.employeePropertyFacts(caption, {});

const PLOTS = 'Hot cakes plots available for sale in Namugongo Bukerere less a kilometer from center at only 38m each 50x100.\nPRIVATE MAILO LAND TITLES.\nNOTE , Very nice rentals as well as beautiful home.';
const KIWATULE = 'Quick sale..... Hot 🔥 deal 🔥 plot for sale in Kiwatule\nSize: 18 Decimals\nPrice: 250MUgx\nNear main road\nReady private mail land title\nBest use: Residential home, Apartments Rentals and etc';
const SCHOOL = '#Primary/#nursery #school on market\nLocated matugga kiwebwa city #Nansana #municipality 2km from main rd\nSeated on half acre (#50decimals)\n#title\nAsking price=#170M';
const RENTALS = '*For renting Nalumunye 1bedroom and sitting room 600k, 3bedrooms 1.5m and single room 400k*';
const WAMALA = "*QUICK DEAL 4BEDROOMS AND BOY'S QUARTERS 18 DECIMALS WAMALA VIA AKRIGHT CITY SELLING PRICE REDUCED FRM 350M TO 270M";

test('plots sold on their own are land, whatever the area or the plot is good for', () => {
  for (const caption of [PLOTS, KIWATULE]) {
    assert.strictEqual(facts(caption).listingType, 'land', caption);
    assert.strictEqual(route.sellsPlotsOnly(caption), true, caption);
  }
  assert.strictEqual(facts(PLOTS).price, 38000000);
  assert.strictEqual(facts(PLOTS).pricePeriod, 'plot');
  // A building of its own is still a building.
  assert.strictEqual(facts('4 bedroom house for sale on a 50x100 plot in Kira at 350m').listingType, 'sale');
  assert.strictEqual(route.sellsPlotsOnly('Plot for sale in Kira with 4 rentals, 50x100, 120m'), false);
  assert.strictEqual(route.sellsPlotsOnly('Plot for sale in Kira with a house, 50x100, 120m'), false);
  assert.strictEqual(facts('*Busubuuzi deal* 4 Singles Rentals units with stores Fully Occupied, Collects *400k Ugx* monthly. Sited On *30by50ft*, Genuine Agreements sale. Located kawanda Kirinyabigo town *0 Distance* Off tarmac. @ *27M Ugx*').listingType, 'sale', 'rooms let out and sold are a sale');
  assert.strictEqual(facts('Commercial plot for sale In Gayaza Manyangwa town at 130M ,12 decimals with a private mailo land title,').listingType, 'commercial', 'commercial land stays commercial');
});

test('a school written with hashtags is a school for sale, not land', () => {
  const read = facts(SCHOOL);
  assert.strictEqual(read.listingType, 'commercial');
  assert.strictEqual(read.price, 170000000);
  const building = route.advertCommercialBuilding(SCHOOL, read.price);
  assert.deepStrictEqual(building, { noun: 'primary and nursery school', type: 'other', deal: 'for sale' });
  assert.strictEqual(route.ownerForwardListingTitle({ listingType: 'commercial', area: 'Nansana', building }), 'Primary and nursery school for sale in Nansana');
});

test('several places to let in one advert: one listing, from the lowest rent, every rent written in', () => {
  const read = facts(RENTALS);
  assert.strictEqual(read.listingType, 'rent');
  assert.strictEqual(read.price, 400000);
  assert.strictEqual(read.pricePeriod, 'month');
  assert.strictEqual(read.bedroomDraft.bedrooms, null);
  assert.deepStrictEqual(read.rentalUnits.units.map((unit) => [unit.label, unit.price]), [['1 bedroom and sitting room', 600000], ['3 bedrooms', 1500000], ['single room', 400000]]);
  assert.strictEqual(route.ownerForwardListingTitle({ listingType: 'rent', area: 'Nalumunye', block: route.advertBlockFor(RENTALS, 'rent'), propertyType: route.advertPropertyType(RENTALS, 'rent') }), 'Houses and rooms for rent in Nalumunye');
  assert.strictEqual(route.advertPropertyType(RENTALS, 'rent'), 'house');
  const lines = route.agentPropertyDetailLines(read, RENTALS);
  assert.deepStrictEqual(lines, [
    '🏠 houses and rooms · for rent',
    '📍 Nalumunye, Wakiso',
    '💰 from UGX 400,000 a month',
    '🔑 1 bedroom and sitting room: UGX 600,000 a month · 3 bedrooms: UGX 1,500,000 a month · single room: UGX 400,000 a month'
  ]);
  // One place, or one rent: as before.
  for (const caption of ['2 bedroom house for rent in Kira at 800k', 'Double room for rent in Ntinda 300k, deposit 2 months', '2 bedrooms for rent in Kira 1.5m, viewing fee 50k']) {
    assert.strictEqual(facts(caption).rentalUnits, null, caption);
  }
});

test('the district question gives no example to copy, and names the districts a place is in', () => {
  const [plain] = route.agentMissingPhrases(['which district Kapeeka-lwetunga is in']);
  assert.strictEqual(plain, 'which district *Kapeeka-lwetunga* is in — just the district name is enough');
  assert.doesNotMatch(plain, /e\.g\./);
  const kapeeka = facts('10 titled fertile acres for sale in Kapeeka-Lwetunga\nSo good for farming @25M per acre with land title on table');
  assert.deepStrictEqual(kapeeka.locationPatch.canonical_location_districts, ['Masindi', 'Nakaseke']);
  assert.deepStrictEqual(route.agentMissingPhrases(route.employeePropertyMissing(kapeeka)), ['which district *Kapeeka-lwetunga* is in — *Masindi or Nakaseke*? Just the district name is enough, and say so if it is another one.']);
});

test('the district the agent names keeps the place in it: Mbazzi in Mpigi, and Buyala is in Mpigi', () => {
  assert.ok(route.doubledLetterSpellings('mbaazi').includes('mbazzi'));
  const plots = facts('Plots 11 decimals each at 13m in mpigi district mbaazi phase 2, 3.5km off mityana road (bujuuko)');
  assert.strictEqual(plots.locationPatch.area, 'Mbazzi');
  assert.strictEqual(plots.locationPatch.district, 'Mpigi');
  assert.strictEqual(plots.locationPatch.canonical_location_id, 'mpigi:mbazzi');
  assert.strictEqual(registry.resolveCanonicalUgandaLocation('Buyala').match.district, 'Mpigi');
  assert.strictEqual(facts('11decimals in Buyala town at 40m').locationPatch.district, 'Mpigi');
});

test('a price reduced from one figure to another is the new figure', () => {
  assert.strictEqual(facts(WAMALA).price, 270000000);
  assert.strictEqual(facts('Price cut from 80M to 55M, 3 bed house in Matugga on 100/100').price, 55000000);
  for (const said of ['The price reduced from 350M to 270M now', 'price now 270m', 'New price 270m', 'Reduced to 270m']) {
    assert.ok(route.PRICE_CHANGE_FIX.test(said), said);
  }
  assert.ok(!route.PRICE_CHANGE_FIX.test('House for sale in Kira at 270m'));
});

const AGENT = { id: '0a0a0a0a-0000-4000-8000-000000001221', full_name: 'Testa Prince' };
const HOUSE = '9a9a9a9a-0000-4000-8000-000000001221';
const BUYALA = '9b9b9b9b-0000-4000-8000-000000001221';
const BULOBA = '9c9c9c9c-0000-4000-8000-000000001221';

function withProperties(rows, fn) {
  const saved = { query: db.query, getClient: db.getClient };
  const updates = [];
  const query = async (sql, params = []) => {
    const text = String(sql);
    if (/SELECT id, area, status FROM properties/.test(text)) return { rows: rows.filter((row) => params[0].includes(row.id)) };
    if (/SELECT id, listing_type, area, district, bedrooms, status, extra_fields, property_type, title/.test(text)) {
      return { rows: rows.filter((row) => row.id === params[0] && row.status === 'pending') };
    }
    if (/UPDATE properties/.test(text)) {
      updates.push({ sql: text, params });
      const row = rows.find((item) => item.id === params[0]);
      return { rows: row ? [{ title: row.title }] : [] };
    }
    return { rows: [], rowCount: 0 };
  };
  db.query = query;
  db.getClient = async () => ({ query, release: () => {} });
  return Promise.resolve(fn(updates)).finally(() => { db.query = saved.query; db.getClient = saved.getClient; });
}

const agentData = (ids, current) => ({
  whatsapp_agent_self_intake: true,
  agent: AGENT,
  current_property_id: current,
  property_ids: ids,
  property_media_meta: { [current]: { at: Date.now() - 60 * 1000, family: 'video', label: 'x' } }
});

test('"The price reduced from 350M to 270M now" corrects the house just saved', async () => {
  const rows = [{ id: HOUSE, listing_type: 'sale', area: 'Akright City', district: 'Wakiso', bedrooms: 4, status: 'pending', extra_fields: {}, property_type: 'house', title: '4-bed house for sale in Akright City' }];
  await withProperties(rows, async (updates) => {
    const reply = await route.applyAgentCorrection({ data: agentData([HOUSE], HOUSE), cleanBody: 'The price reduced from 350M to 270M now' });
    assert.match(reply, /^✏️ \*Updated\* — 💰 price is now UGX 270,000,000\./);
    assert.strictEqual(updates.length, 1);
    assert.ok(updates[0].params.includes(270000000));
  });
});

test('a new place that is an earlier plot\'s place corrects that plot, not the one just saved', async () => {
  const rows = [
    { id: BUYALA, listing_type: 'land', area: 'Buyala', district: 'Wakiso', bedrooms: null, status: 'pending', extra_fields: {}, property_type: null, title: 'Land for sale in Buyala' },
    { id: BULOBA, listing_type: 'land', area: 'Buloba', district: 'Wakiso', bedrooms: null, status: 'pending', extra_fields: {}, property_type: null, title: 'Land for sale in Buloba' }
  ];
  await withProperties(rows, async (updates) => {
    const reply = await route.applyAgentCorrection({ data: agentData([BUYALA, BULOBA], BULOBA), cleanBody: 'Buyala,mpiigi district,mityana road' });
    assert.match(reply, /^✏️ \*Updated\* — 📍 area is now Buyala, Mpigi\./);
    assert.strictEqual(updates.length, 1);
    assert.strictEqual(updates[0].params[0], BUYALA, 'the Buyala plot');
    assert.ok(!updates.some((update) => update.params[0] === BULOBA), 'the Buloba plot is left alone');
  });
  // Already live: the team is told, and the plot just saved is left alone.
  const live = rows.map((row) => (row.id === BUYALA ? { ...row, status: 'approved' } : row));
  await withProperties(live, async (updates) => {
    const reply = await route.applyAgentCorrection({ data: agentData([BUYALA, BULOBA], BULOBA), cleanBody: 'Buyala,mpiigi district,mityana road' });
    assert.match(reply, /^✏️ \*Noted\* — I have passed your correction to the team for \*Land for sale in Buyala\*/);
    assert.ok(updates.every((update) => update.params[0] === BUYALA));
  });
});

test('"any house rent in kira double room" after a Kira room\'s card is a new search', () => {
  const rows = [{ title: 'Self-contained double room for rent in Kira', area: 'Kira', district: 'Wakiso', property_type: 'room', price: 300000, bedrooms: null }];
  assert.strictEqual(route.pickShownListing('any house rent in kira double room', rows), null);
  assert.strictEqual(route.pickShownListing('Do you have any other rooms in Kira', rows), null);
  assert.strictEqual(route.pickShownListing('the kira one', rows), rows[0], 'pointing at it still picks it');
});

const PHONE = '256700001221';
const session = (data = {}, step = 'main_menu') => ({ phone: PHONE, current_step: step, language: 'en', session_data: data });

function fakeDb(run, { rows = [] } = {}) {
  const originalQuery = db.query;
  const originalGetClient = db.getClient;
  const calls = [];
  const query = async (sql, params = []) => {
    const text = String(sql);
    calls.push({ sql: text, params });
    if (/FROM whatsapp_messages/i.test(text)) return { rows };
    if (/FROM agents/i.test(text)) return { rows: [] };
    if (/INSERT INTO agents/i.test(text)) return { rows: [{ id: 'agent-new', full_name: params[0], status: 'pending', phone: params[3], whatsapp: params[3] }] };
    if (/INSERT INTO properties/i.test(text)) return { rows: [{ id: `prop-${calls.filter((c) => /INSERT INTO properties/i.test(c.sql)).length}`, inquiry_reference: 'MK-TEST' }] };
    return { rows: [] };
  };
  db.query = query;
  db.getClient = async () => ({ query, release() {} });
  return Promise.resolve(run(calls)).finally(() => { db.query = originalQuery; db.getClient = originalGetClient; });
}

test('a newcomer\'s adverts: a line between them is not searched, and several with photos are saved for review without asking', async () => {
  const at = (m) => new Date(Date.now() - (30 - m) * 60 * 1000).toISOString();
  const FIRST = 'Size of the property: 35 decimals\nNumber of rooms: 4\nNumber of bathrooms: 5\nLocation: Jomayi Estate Nalumunye\nPrice: 650 million (negotiable)';
  const KITENDE = 'House for sale Located kitende entebbe road 4 bedroom Private milo land 650million';
  const rows = [
    { id: 1, wa_message_id: 'cap-1', created_at: at(20), message_type: 'text', payload: { body: FIRST } },
    { id: 2, wa_message_id: 'cap-2', created_at: at(21), message_type: 'text', payload: { body: 'Bunamwaya st javira rod 750m' } },
    { id: 3, wa_message_id: 'cap-3', created_at: at(22), message_type: 'media', payload: { body: KITENDE, mediaUrl: 'https://bridge.example/m/3.jpg', mediaType: 'image/jpeg' } }
  ];
  await fakeDb(async (calls) => {
    const state = { since: at(15), captions: 1, media: 0, prompted_at: at(20), awaiting_name: false };
    const between = await route.handleUnknownForwardedAdvert({ phone: PHONE, session: session({ forwarded_adverts: state }), cleanBody: 'Bunamwaya st javira rod 750m', runtime: {}, currentStep: 'main_menu' });
    assert.deepStrictEqual(between, { handled: true, nextStep: 'main_menu', message: '' }, 'taken with the adverts, not searched');
    const patched = JSON.parse(calls.find((c) => /UPDATE whatsapp_sessions/.test(c.sql)).params[0]);
    assert.strictEqual(patched.forwarded_adverts.captions, 2);

    const saved = await route.handleUnknownForwardedAdvert({
      phone: PHONE,
      session: session({ forwarded_adverts: patched.forwarded_adverts }),
      cleanBody: KITENDE,
      mediaUrl: 'https://bridge.example/m/3.jpg',
      runtime: { contactName: '', mediaCount: 1, mediaType: 'image/jpeg' },
      currentStep: 'main_menu'
    });
    assert.strictEqual(saved.handled, true);
    assert.strictEqual(saved.nextStep, 'employee_property_media');
    assert.match(saved.message, /^✅ Saved \d+ propert(?:y|ies) for our team to review:/);
    assert.match(saved.message, /What name should go on it — yours, or your company's\?/);
    assert.doesNotMatch(saved.message, /Reply \*1\*/);
    const agentInsert = calls.find((c) => /INSERT INTO agents/.test(c.sql));
    assert.strictEqual(agentInsert.params[0], 'WhatsApp seller 221', 'a stand-in name, never a guess');
    const handover = calls.find((c) => /UPDATE whatsapp_sessions/.test(c.sql) && /current_step = \$2/.test(c.sql));
    const data = JSON.parse(handover.params[2]);
    assert.strictEqual(data.forwarded_adverts.name_asked, true);
    assert.ok(data.forwarded_adverts.confirmed_at);

    // Their answer is the name on the page.
    assert.strictEqual(route.pageNameCorrection(data, 'Musoke Estates'), 'Musoke Estates');
    assert.strictEqual(route.pageNameCorrection(data, 'I am Musoke Joseph'), 'Musoke Joseph');
    assert.strictEqual(route.pageNameCorrection(data, 'Plot for sale in Kira 50m'), '');
    const told = { ...data, forwarded_adverts: { ...data.forwarded_adverts, name_asked: false } };
    assert.strictEqual(route.pageNameCorrection(told, 'Musoke Estates'), '', 'a bare name only after we asked for it');
  }, { rows });
});

test('one advert from a newcomer still gets the one question; a WhatsApp name that is a name is used', async () => {
  await fakeDb(async (calls) => {
    const first = await route.handleUnknownForwardedAdvert({ phone: PHONE, session: session(), cleanBody: 'Plot for sale measuring 18decimals located at sekiwunga with ready private mailo tittle asking price is 145m', runtime: { contactName: 'Testa Mukasa' }, currentStep: 'main_menu' });
    assert.match(first.message, /Reply \*1\* to list it on makaug/);
    const state = JSON.parse(calls.find((c) => /UPDATE whatsapp_sessions/.test(c.sql)).params[0]).forwarded_adverts;
    const second = await route.handleUnknownForwardedAdvert({ phone: PHONE, session: session({ forwarded_adverts: { ...state, media: 2 } }), cleanBody: 'HOUSE FOR SALE KITENDE KITOVU ENTEBBE ROAD. 3BEDROOMS SELF CONTAINED ON 18 DECIMALS WITH TITTLE AT ASKING PRICE 370M', runtime: { contactName: 'Testa Mukasa' }, currentStep: 'main_menu' });
    assert.strictEqual(second.nextStep, 'employee_property_media');
    assert.match(second.message, /agent profile under \*Testa Mukasa\*/);
  });
});

test('the saved reply asks for the name in Luganda and Swahili too', () => {
  const lg = route.forwardedAdvertSavedReply('lg', { name: 'WhatsApp seller 221', saved: ['Land · Kira · USh 50M'], askName: true });
  assert.match(lg, /Linnya ki erinaateekebwa ku yo/);
  assert.doesNotMatch(lg, /WhatsApp seller/);
  const sw = route.forwardedAdvertSavedReply('sw', { name: 'WhatsApp seller 221', saved: ['Land · Kira · USh 50M'], askName: true });
  assert.match(sw, /Jina gani liwekwe juu yake/);
});
