'use strict';

/**
 * 17 Dec 2026, the day an agent posted about sixty properties and two other
 * chats went wrong. Every name and number here is made up.
 *
 *  - Arthur, Ronald, Sharon and Zam were each sent a "New property from … —
 *    waiting for review" for every one of the agent's properties.
 *  - "Call or watsupp 07…" went live as a property priced at the phone number.
 *  - "House … along mityana road jezza" went in under Mityana district: Jjeza
 *    is in Mpigi, and the road is only named after the town it leads to.
 *  - "collecting 1.04m per month ( 1,040,000 )" made a 40-bed house.
 *  - "A SCHOOL ON QUICK SALE" went live as land; "CLASSIC HOME FOR SALE …
 *    OFFICE, JIM, LAUNDRY" as a commercial property; "4 one bedroom units / 3
 *    studio room units" as a "1-bed studio"; single and double rooms let out,
 *    sold together, as a house, a property, a studio and a shop.
 *  - "SSEGUKUKATALE" was no place.
 *  - A new agent's prices for a client ("one acre if it is commercial … 1bilion
 *    to 3billion depending on the location") became three properties.
 *  - A newcomer's voice note came back as sounds, and was answered with a house
 *    in "Arowa", a place made out of one of them.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const db = require('../config/database');
const route = require('../routes/whatsapp').__test;
const desk = require('../services/leadDeskService');
const registry = require('../utils/ugandaLocationRegistry');

const AGENT_ID = '00000000-0000-4000-8000-000000000057';
const PROPERTY_A = '00000000-0000-4000-8000-00000000000a';
const PROPERTY_B = '00000000-0000-4000-8000-00000000000b';
const PROPERTY_C = '00000000-0000-4000-8000-00000000000c';

function withEnv(values, run) {
  const previous = {};
  for (const [key, value] of Object.entries(values)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  return Promise.resolve(run()).finally(() => {
    for (const [key, old] of Object.entries(previous)) {
      if (old === undefined) delete process.env[key]; else process.env[key] = old;
    }
  });
}

function withDb(handler, run) {
  const saved = { query: db.query, getClient: db.getClient };
  const calls = [];
  const query = async (sql, params = []) => {
    calls.push({ sql: String(sql), params });
    return (await handler(String(sql), params)) || { rows: [], rowCount: 0 };
  };
  db.query = query;
  db.getClient = async () => ({ query, release() {} });
  return Promise.resolve(run(calls)).finally(() => { db.query = saved.query; db.getClient = saved.getClient; });
}

// ── One note per agent every half hour ────────────────────────────────────

test('the first property of a run is announced at once; the next, within half an hour, waits for the batch', async () => {
  await withEnv({ LEAD_DESK_QUIET_HOURS: 'off', LEAD_DESK_ALERT_WHATSAPP: '256700000111' }, async () => {
    const sent = [];
    const send = async (_db, body, type) => { sent.push({ body, type }); return [{ to: '256700000111', status: 'queued' }]; };
    let lastSent = null;
    await withDb((sql) => {
      if (/MAX\(\(extra_fields->>'team_alert_sent_at'\)/.test(sql)) return { rows: [{ at: lastSent }] };
      return null;
    }, async (calls) => {
      const first = await desk.holdOrBatchAgentAlert(db, { propertyId: PROPERTY_A, agentId: AGENT_ID, agentName: 'Testa Agent', body: '🏠 *New property from Testa Agent — waiting for review*\n🏠 land · for sale', send });
      assert.strictEqual(first.sent, true);
      assert.strictEqual(sent.length, 1);
      assert.ok(calls.some((c) => /team_alert_sent_at/.test(c.sql) && /UPDATE properties/.test(c.sql)), 'the time of the note is kept');

      lastSent = new Date(Date.now() - 5 * 60 * 1000).toISOString();
      const second = await desk.holdOrBatchAgentAlert(db, { propertyId: PROPERTY_B, agentId: AGENT_ID, agentName: 'Testa Agent', body: '🏠 *New property from Testa Agent — waiting for review*\n🏠 house · for sale', send });
      assert.strictEqual(second.deferred, true);
      assert.strictEqual(second.batched, true);
      assert.strictEqual(sent.length, 1, 'nothing more is sent now');
      const hold = calls.find((c) => /'submitted_batch'/.test(c.sql));
      assert.ok(hold, 'held for the batch');
      assert.strictEqual(hold.params[0], PROPERTY_B);
      assert.strictEqual(hold.params[3], AGENT_ID);
      assert.ok(Date.parse(hold.params[5]) > Date.now() + 20 * 60 * 1000, 'due half an hour after the last note');

      lastSent = new Date(Date.now() - 40 * 60 * 1000).toISOString();
      const later = await desk.holdOrBatchAgentAlert(db, { propertyId: PROPERTY_C, agentId: AGENT_ID, agentName: 'Testa Agent', body: '🏠 *New property from Testa Agent — waiting for review*', send });
      assert.strictEqual(later.sent, true, 'after half an hour, the next goes at once');
    });
  });
});

test('the batch is one message per agent, numbered, without the ones staff have already reviewed', async () => {
  await withEnv({ LEAD_DESK_QUIET_HOURS: 'off', LEAD_DESK_ALERT_WHATSAPP: '256700000111' }, async () => {
    const sent = [];
    const send = async (_db, body, type) => { sent.push({ body, type }); return [{ to: '256700000111', status: 'queued' }]; };
    const held = (id, ref, status, lines) => ({
      id,
      inquiry_reference: ref,
      status,
      created_at: new Date().toISOString(),
      deferred: {
        kind: 'submitted_batch',
        agent_id: AGENT_ID,
        agent_name: 'Testa Agent',
        extra_recipients: [],
        body: ['🏠 *New property from Testa Agent — waiting for review*', ...lines, 'Agent: +256700000057', `Review: https://makaug.com/staff-dashboard/review/${id}`, `Ref ${id.slice(0, 8).toUpperCase()}`].join('\n')
      }
    });
    const rows = [
      held(PROPERTY_A, 'MK-20261217-AAAAAA', 'pending', ['🏠 land · for sale', '📍 Ggobero, Wakiso', '💰 UGX 270,000,000']),
      held(PROPERTY_B, 'MK-20261217-BBBBBB', 'approved', ['🏠 house · for sale']),
      held(PROPERTY_C, 'MK-20261217-CCCCCC', 'pending', ['🏠 7 single rooms and a main house · for sale', '📍 Bulenga, Wakiso'])
    ];
    await withDb((sql) => {
      if (/kind' = 'submitted_batch'/.test(sql) && /SELECT/.test(sql)) return { rows };
      return null;
    }, async (calls) => {
      const outcome = await desk.sendAgentAlertBatches(db, { send });
      assert.strictEqual(outcome.sent, 2);
      assert.strictEqual(sent.length, 1, 'one message for the agent');
      const body = sent[0].body;
      assert.match(body, /^🏠 \*2 more properties from Testa Agent — waiting for review\*/);
      assert.match(body, /\n1\. 🏠 land · for sale\n📍 Ggobero, Wakiso/);
      assert.match(body, /\n2\. 🏠 7 single rooms and a main house · for sale/);
      assert.match(body, /Ref MK-20261217-AAAAAA/);
      assert.doesNotMatch(body, /BBBBBB|house · for sale\nAgent/, 'the one already approved is left out');
      assert.strictEqual((body.match(/^Agent: /gm) || []).length, 1, 'the agent is named once');
      const marked = calls.filter((c) => /team_alert_deferred,sent_at/.test(c.sql)).flatMap((c) => c.params[0]);
      assert.deepStrictEqual(marked.sort(), [PROPERTY_A, PROPERTY_B, PROPERTY_C].sort(), 'each is announced once');
    });
  });
});

test('overnight, the property is still held for the morning message, not the batch', async () => {
  await withEnv({ LEAD_DESK_QUIET_HOURS: '0-24', LEAD_DESK_ALERT_WHATSAPP: '256700000111' }, async () => {
    await withDb(() => null, async (calls) => {
      const outcome = await desk.holdOrBatchAgentAlert(db, { propertyId: PROPERTY_A, agentId: AGENT_ID, agentName: 'Testa Agent', body: '🏠 *New property from Testa Agent — waiting for review*' });
      assert.strictEqual(outcome.deferred, true);
      assert.ok(!outcome.batched);
      const hold = calls.find((c) => /team_alert_deferred/.test(c.sql));
      assert.strictEqual(hold.params[3], 'submitted');
    });
  });
  assert.match(desk.agentBatchHeader(1, 'Testa'), /1 more property from Testa/);
});

// ── What the adverts said ────────────────────────────────────────────────

const facts = (caption) => route.employeePropertyFacts(route.unglueAgentCaption(caption), {});
const titleOf = (caption) => {
  const clean = route.unglueAgentCaption(caption);
  const f = route.employeePropertyFacts(clean, {});
  return route.ownerForwardListingTitle({
    listingType: f.listingType,
    area: f.locationPatch.area,
    bedrooms: f.bedroomDraft.bedrooms,
    propertyType: route.advertPropertyType(clean, f.listingType),
    block: route.advertBlockFor(clean, f.listingType),
    building: f.listingType === 'commercial' ? route.advertCommercialBuilding(clean, f.price) : null
  });
};

test('a phone number is never a price, and "Call or WhatsApp" is no property', () => {
  for (const said of ['Call or watsupp 0700000057', 'Call or watsupp 0700000057/0700000353', 'call/whatsapp +256 700 000 057']) {
    assert.ok(!facts(said).price, said);
    assert.strictEqual(route.agentContactLineOnly(said), true, said);
  }
  assert.ok(!facts('Land for sale 1 acre at kiwawu nakabazi mityana road. Call 0700000057').price, 'no price was given');
  assert.strictEqual(facts('Land for sale 1 acre in Kira at 67m. Call 0700000057').price, 67000000);
  for (const said of ['Call or WhatsApp', 'Call or WhatsApp, for free inspection.', 'For more information call/wats up.', 'For mote information call/wats up.']) {
    assert.strictEqual(route.agentContactLineOnly(said), true, said);
  }
  // A place beside it, a request for a call, a bare number and an advert are not.
  for (const said of ['Mityana district. Call or watsupp 0700000057', 'Call me', 'Please call me on 0700000057', '0700000057', 'House for sale in Kira 300m call or whatsapp 0700000057']) {
    assert.strictEqual(route.agentContactLineOnly(said), false, said);
  }
});

test('a room count is never read from inside a longer number', () => {
  const rooms = 'RENTALS ON QUICK SALE\n👉7 single rooms for sale Along mityana road With a main house.\n👉All occupied collecting 1.04m per month ( 1,040,000 )\n👉Just A walkable distance from tarmac (bulenga)\n👉Asking price is 87m slightly negotiable.\nCall or WhatsApp';
  assert.ok(!facts(rooms).bedroomDraft.bedrooms);
  assert.strictEqual(facts(rooms).price, 87000000);
  assert.strictEqual(facts('3 bedroom house for sale in Kira at 300m').bedroomDraft.bedrooms, 3);
});

test('a road is named after the town it leads to: it is not where the property is', () => {
  const jezza = '👉 HOT CACK HOUSE ON QUICK SALE BUSUBUZI SUPER\n👉 House seated on one acre along mityana road jezza .\n👉Just jezza mityana road near the tarmac one kilometres.\n👉Asking price is 150m Negotiable\n👉 House three bedrooms sitting , dining, boys quarter and garage';
  assert.strictEqual(facts(jezza).locationPatch.district, 'Mpigi', 'Jezza is Jjeza, in Mpigi');
  assert.strictEqual(facts(jezza).locationPatch.area, 'Jjeza');
  const roadOnly = facts('HOUSE ON QUICK SALE\n👉House with land title For sale, along mityana Road.\n👉Having 3 bedrooms, seating, dinning, With a garage.\n👉Asking price is 200m Slightly negotiable.');
  assert.ok(!roadOnly.locationPatch.district, 'the area is asked for');
  assert.ok(!roadOnly.locationPatch.area);
  // A place the caption names is still where it is, and Kampala Road is in Kampala.
  assert.strictEqual(facts('RENTALS ON QUICK SALE\n👉6 self contained double rooms for sale.\n👉Along masaka road after kyengela.\n👉Asking price is 280m').locationPatch.district, 'Wakiso');
  assert.strictEqual(facts('COUNTRY HOME 4 SALE\n👉House 7 self contained bedrooms\n👉Along masaka road after maya next town.\n👉Asking price is 570m').locationPatch.area, 'Maya');
  assert.strictEqual(facts('Commercial building on Kampala road for sale, 37 decimals, freehold title, USD 20M negotiable').locationPatch.area, 'Kampala Central');
  assert.strictEqual(facts('Plot for sale in Mukono along Jinja road at 40m').locationPatch.district, 'Mukono');
  // A local road is named after a place along it.
  assert.strictEqual(facts('50 by 100 at 35m located at nsagu along natete nakawuka road').locationPatch.area, 'Nakawuka');
  assert.strictEqual(registry.resolveCanonicalUgandaLocation('Jezza').match.district, 'Mpigi');
});

test('a school, a home with an office and a gym, a block of mixed units and rooms let out get the right type', () => {
  const school = 'A SCHOOL ON QUICK SALE\n👉Afunctining school for sale. Along mityana road, after buloba.\n👉Seated on 12 decimals with land title.\n👉Asking price is 47m slightly negotiable';
  assert.strictEqual(facts(school).listingType, 'commercial');
  assert.strictEqual(titleOf(school), 'School for sale in Buloba');
  assert.strictEqual(route.advertCommercialBuilding(school).type, 'other', 'the kind staff pick in King');
  assert.strictEqual(route.advertCommercialBuilding('A hotel for sale in Entebbe, 20 rooms, 2bn').type, 'hospitality');

  const home = "CLASSIC HOME FOR SALE IN AKRIGHT CITY BWEBAJJA ENTEBBE ROAD. WAKISO DISTRICT 8 BEDROOMS SELF CONTAINED, 2 WIDE SEATING ROOMS, DINING, KITCHEN ,OFFICE ,JIM ,LAUNDRY. IT'S ON 30 DECIMALS WITH PRIVATE MAILO LAND TITTLE AT ASKING PRICE $1.1M USD NEGOTIABLE.";
  assert.strictEqual(facts(home).listingType, 'sale');
  assert.strictEqual(titleOf(home), '8-bed house for sale in Akright City');

  const block = '*Kisaasi Apartment on Sale*\n4 one bedroom units\n3 studio room units\n*Making 6M*\n*Price 650M*\n5 decimals title\nKampala city';
  const units = route.advertUnitBlock(route.unglueAgentCaption(block));
  assert.strictEqual(units.units, 7);
  assert.strictEqual(units.noun, 'apartments');
  assert.strictEqual(route.advertPropertyType(block, 'sale'), 'apartment');
  assert.strictEqual(titleOf(block), '7 apartments for sale in Kisaasi');
  assert.strictEqual(route.advertUnitBlock('6 units of 2 bedroom apartments for sale in Kira').units, 6, 'a count of units still reads as before');

  const cases = [
    ['RENTALS ON QUICK SALE\n👉7 single rooms for sale Along mityana road With a main house.\n👉All occupied collecting 1.04m per month ( 1,040,000 )\n👉Just A walkable distance from tarmac (bulenga)\n👉Asking price is 87m slightly negotiable.', '7 single rooms and a main house for sale in Bulenga', 'house'],
    ['RENTALS ON QUICK SALE\n👉4 self contained double rooms and 1 single room.\n👉Collecting 1.75m per month, all occupied\n👉Along masaka road After kyengela.\n👉Asking price is 130m slightly negotiable', '4 double rooms and a single room (rentals) for sale in Kyengera', null],
    ['RENTALS ON QUICK SALE\n👉3 self contained single rooms, studio room concept for sale\n👉Along mityana road Bulenga just a walkable distance from tarmac.\n👉Asking price is 65m only.', '3 single rooms (rentals) for sale in Bulenga', null]
  ];
  for (const [caption, title, type] of cases) {
    assert.strictEqual(facts(caption).listingType, 'sale', caption.slice(0, 50));
    assert.strictEqual(titleOf(caption), title);
    assert.strictEqual(route.advertPropertyType(route.unglueAgentCaption(caption), 'sale'), type, title);
  }
  // Rooms with shops beside them stay commercial, titled as what they are.
  const withShops = 'RENTALS ON QUICK SALE\n👉6 self contained double rooms and 2 shops for sale.\n👉All occupied collecting 2.3m pet month.\n👉Along Kampala busega Just 3k Tp to city center.\n👉Asking price is 110m slightly negotiable';
  assert.strictEqual(facts(withShops).listingType, 'commercial');
  assert.strictEqual(titleOf(withShops), '6 double rooms and 2 shops (rentals) for sale in Busega');
  // A home with its quarters is a home, and shops alone stay commercial.
  assert.strictEqual(route.advertRentalRooms('4 bedroom house for sale in Kira with 2 single rooms as boys quarters, 450m'), null);
  assert.strictEqual(facts('SHOPS ON QUICK SALE\n👉3 double shops on quick sale along mityana road\n👉With land title\n👉Asking price is 130m').listingType, 'commercial');
});

test('a place named beside a district is kept, and only the area is asked for when the district is given (18 Dec 2026)', () => {
  const kyanja = facts('3 plots in kyanja , Wakiso district selling 180m private mailo land');
  assert.strictEqual(kyanja.locationPatch.area, 'Kyanja');
  assert.strictEqual(kyanja.locationPatch.district, 'Wakiso', 'the district the agent wrote');
  assert.deepStrictEqual(route.employeePropertyMissing(kyanja), []);

  const isingiro = facts('5 acres each at 14M , just near Isingiro district head quarters , only 2k on boda from mile 20 Isingiro district');
  assert.strictEqual(isingiro.locationPatch.district, 'Isingiro');
  assert.strictEqual(isingiro.pricePeriod, 'acre');
  const missing = route.employeePropertyMissing(isingiro);
  assert.deepStrictEqual(missing, ['which area of Isingiro it is in']);
  assert.match(route.agentMissingPhrases(missing)[0], /^which area of \*Isingiro\* it is in/);
  assert.doesNotMatch(route.agentMissingPhrases(missing)[0], /area and district/);
  // With no district either, the question is as before.
  assert.deepStrictEqual(route.employeePropertyMissing(facts('Land for sale 2 acres at 40m')), ['exact area and district']);
  // Answered with the district again, it is taken as the answer, never asked a third time.
  assert.strictEqual(route.missingOnlyTheArea('which area of Isingiro it is in'), true);
  assert.strictEqual(route.missingOnlyTheArea('exact area and district'), true);
  assert.strictEqual(route.missingOnlyTheArea('price'), false);
  const src = require('fs').readFileSync(require('path').join(__dirname, '../routes/whatsapp.js'), 'utf8');
  assert.match(src, /mergedMissing\.every\(missingOnlyTheArea\)/);
});

test('"each unit has 3 bedrooms" and "bedrooms each" say what every unit is, not a price per unit', () => {
  const block = facts('Apartment block for sale in Bulenga - mityana road! Wakiso district * 6 units , each unit has 3 bedrooms, open kitchen and living rooms, making 6m per month, seated on 15 decimals plot size.. private milo land title.. Price is ugx. 600m');
  assert.strictEqual(block.price, 600000000);
  assert.strictEqual(block.pricePeriod, 'once');
  const home = facts('COUNTRY HOME 4 SALE\n👉House 7 self contained bedrooms\n👉Having 3 boys quarters Having 3 self contained bedrooms each.\n👉Seated on 1.5 acres with land title.\n👉Asking price is 570m');
  assert.strictEqual(home.pricePeriod, 'once');
  // A price per acre or per plot is still one.
  assert.strictEqual(facts('20 acres kayunga kitwe each at 8.5m').pricePeriod, 'acre');
  assert.strictEqual(facts('3 plots in Gayaza each at 25m').pricePeriod, 'plot');
  assert.strictEqual(facts('50 ACRES Kikyuusa at 13m per acre').pricePeriod, 'acre');
});

test('"SSEGUKUKATALE" is Seguku, Wakiso', () => {
  const seguku = facts('For sale 290M*. 10UNITS!! 4M MONTHLY SSEGUKUKATALE ON 12DECIMALS*');
  assert.strictEqual(seguku.locationPatch.area, 'Seguku');
  assert.strictEqual(seguku.locationPatch.district, 'Wakiso');
  assert.strictEqual(seguku.price, 290000000);
  assert.strictEqual(titleOf('For sale 290M*. 10UNITS!! 4M MONTHLY SSEGUKUKATALE ON 12DECIMALS*'), '10 rental units for sale in Seguku');
  assert.strictEqual(registry.resolveCanonicalUgandaLocation('Seguku Katale').match.name, 'Seguku');
});

// ── An agent posting, and talking ─────────────────────────────────────────

const AGENT_PHONE = '256700000354';
const AGENT = {
  id: '00000000-0000-4000-8000-000000000354',
  makaug_agent_number: 'MKA-AG-0000354',
  full_name: 'Testa Geri',
  phone: `+${AGENT_PHONE}`,
  whatsapp: `+${AGENT_PHONE}`,
  status: 'approved'
};
const PRICES = 'Concerning land in Buloba, one acre if it is commercial, that is touching the tarmac is 1bilion to 3billion depending on the location. Then residential is inside is 100m to 300m depending on the distance from the tarmac road to the land.';

async function intake(body, sessionData = {}) {
  const sessionWrites = [];
  const reply = await withEnv({ WHATSAPP_EMPLOYEE_INTAKE_NUMBERS: '256700000111', LEAD_DESK_QUIET_HOURS: 'off' }, () => withDb((sql, params) => {
    if (/UPDATE whatsapp_sessions|INSERT INTO whatsapp_sessions/i.test(sql)) { sessionWrites.push(JSON.stringify(params)); return { rows: [] }; }
    if (/FROM agents/i.test(sql) && /status = 'approved'/i.test(sql)) return { rows: [AGENT] };
    return null;
  }, () => route.handleEmployeeWhatsappIntake({
    phone: AGENT_PHONE,
    body,
    runtime: {},
    session: { current_step: 'employee_property_media', session_data: { ...route.agentSelfIntakeSessionData(AGENT), property_ids: [], ...sessionData } }
  })));
  return { reply, written: sessionWrites.join('\n') };
}

test('an agent\'s talk about prices is passed to the team, never kept as properties', async () => {
  assert.strictEqual(route.isAgentMarketTalk(PRICES), true);
  assert.strictEqual(route.isAgentMarketTalk('If it is 100m, then it is residential inside.'), true);
  for (const advert of [
    'Plots in Kira from 30m to 50m depending on size',
    'Land in Kira 2 acres 100m to 120m negotiable',
    'Monthly rent: $1000 Selling at 325m, 335m and 365m',
    'Good deal!! Plots for sale. 100/50 ft. Land title available. Price 55.m / 35. m last price.',
    'If you are interested in the Kira land call me'
  ]) {
    assert.strictEqual(route.isAgentMarketTalk(advert), false, advert);
  }

  const talk = await intake(PRICES);
  assert.strictEqual(talk.reply.handled, true);
  assert.match(talk.reply.message, /passed that to our team/);
  assert.doesNotMatch(talk.reply.message, /Got the details/);
  assert.doesNotMatch(talk.written, /pending_property_caption\\?":\\?"Concerning/, 'nothing is kept to wait for photos');

  // The short line after it, with nothing waiting, is more of the same talk.
  const after = await intake('Most of it tittle land, private mailo');
  assert.strictEqual(after.reply.handled, true);
  assert.doesNotMatch(after.reply.message || '', /not saved yet|Got the details|photos or a short video/);
  assert.strictEqual(route.agentTalksPrices({ phone: '256700000999', data: {}, cleanBody: 'Most of it tittle land, private mailo' }), false, 'only after talk');
});

test('"Call or watsupp 07…" in a posting session gets no answer and starts no property', async () => {
  const contact = await intake('Call or watsupp 0700000057/0700000353');
  assert.strictEqual(contact.reply.handled, true);
  assert.strictEqual(contact.reply.message, '');
  assert.doesNotMatch(contact.written, /Call or watsupp/);
});

// ── A voice note we could not make out ────────────────────────────────────

const SOUNDS = 'Wazo mu alewa ankovido ni mora babwaraka aku asega nyama nyumba gabapangiso agogoe, agatonjiwe Nezerewa wapite anjo wenyevrehangajo bullaka Hingizimio mutirewe kubira najo Ebapwes Mwengenyebakwapaso Twangoatutakwataghane';
const HALF_HEARD = 'Bannerebitote obajitundu eriwanobombye mwayo, ngwitu days moos, ana mbiri, chiapo weshiro, eriwaste mingi pulu, eriko ebara, eriko gardeni, eriko gym, Erajagale obubwebubiro nechitundo, nenga bajakufuise.';

test('a voice note that came back as sounds is not searched: it is asked to be typed', () => {
  const search = { intent: 'property_search', confidence: 0.62, model: 'heuristic_fast' };
  for (const transcript of [SOUNDS, HALF_HEARD]) {
    assert.strictEqual(route.messageOutsideTheAssistant({ transcript, intent: search, step: 'main_menu' })?.reason, 'unclear_voice', transcript.slice(0, 30));
  }
  // Words, in English, Luganda or Swahili, still go to the assistant.
  for (const transcript of [
    'I am looking for a 2 bedroom house to rent in Kira under 800k a month',
    'njagala ennyumba ya rent e Ntinda ebbeeyi ya 1m',
    "Nnoonya ennyumba ey'okupangisa e Kireka, ssente emitwalo amakumi abiri buli mwezi",
    'Habari, natafuta nyumba ya kukodisha Kampala, vyumba viwili, bei laki tano kwa mwezi'
  ]) {
    assert.notStrictEqual(route.messageOutsideTheAssistant({ transcript, intent: search, step: 'main_menu' })?.reason, 'unclear_voice', transcript);
  }
  // A short note, a typed message and a listing under way are never judged.
  assert.strictEqual(route.transcriptLooksUnclear('Ebapwes Mwengenyebakwapaso'), false);
  assert.strictEqual(route.messageOutsideTheAssistant({ text: SOUNDS, intent: search, step: 'main_menu' }), null);
  assert.strictEqual(route.messageOutsideTheAssistant({ transcript: SOUNDS, intent: search, step: 'photos' }), null);
  assert.match(route.unclearVoiceNoteReply('en'), /couldn't make out your voice note\. Please type what you're looking for/);
  assert.doesNotMatch(route.unclearVoiceNoteReply('en'), /Arowa|You said/);
  assert.strictEqual(route.isExactUgandaPlaceWord('ntinda'), true);
  assert.strictEqual(route.isExactUgandaPlaceWord('alewa'), false, 'a sound is never a place');
});

test('the team hears of an unclear voice note with what was heard, and the assistant stays on', async () => {
  // At night the note is held on the conversation for the morning message.
  await withEnv({ LEAD_DESK_QUIET_HOURS: '0-24', LEAD_DESK_ALERT_WHATSAPP: '256700000111' }, () => withDb(() => null, async (calls) => {
    const outcome = await desk.alertTeamUnclearVoiceNote(db, { phone: '256700000677', contactName: 'Testa', heard: SOUNDS, language: 'English' });
    assert.strictEqual(outcome.deferred, true);
    const held = calls.find((c) => /whatsapp_conversation_state/i.test(c.sql) && /team_alert_deferred/.test(c.sql));
    assert.ok(held, 'a note for the team is kept');
    assert.strictEqual(held.params[0], '256700000677');
    const body = held.params[1];
    assert.match(body, /^🎙️ \*A voice note the assistant could not make out\*/);
    assert.match(body, /What it heard: "Wazo mu alewa/);
    assert.match(body, /We asked them to type it/);
    assert.doesNotMatch(body, /stopped replying/, 'the assistant still answers them');
  }));
});

// ── A correction keeps the title it was saved with ────────────────────────

test('a new price leaves the saved title; a new place changes only the place at its end', async () => {
  const PROPERTY = '11111111-2222-4333-8444-555555555555';
  const data = {
    whatsapp_agent_self_intake: true,
    agent: { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', full_name: 'Testa Agent' },
    current_property_id: PROPERTY,
    property_ids: [PROPERTY],
    property_media_meta: { [PROPERTY]: { at: Date.now() - 60 * 1000 } }
  };
  const row = { id: PROPERTY, listing_type: 'sale', area: 'Bulenga', district: 'Wakiso', bedrooms: null, status: 'pending', extra_fields: {}, property_type: 'house', title: '7 single rooms and a main house for sale in Bulenga' };
  await withDb((sql) => (/SELECT id, listing_type, area, district, bedrooms, status, extra_fields/.test(sql) ? { rows: [row] } : null), async (calls) => {
    const reply = await route.applyAgentCorrection({ data, cleanBody: 'Sorry the price is 95m' });
    assert.match(String(reply), /Updated/);
    const update = calls.find((c) => /^\s*UPDATE properties SET /.test(c.sql));
    assert.ok(update, 'the property is updated');
    assert.doesNotMatch(update.sql, /title = /, 'the title is kept');
  });
});
