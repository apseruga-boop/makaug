'use strict';

/**
 * Two lessons from the chats of 13 and 14 Dec 2026.
 *
 * 1. A renter came from makaug.com/to-rent/namasuba-wakiso/affordable at 07:11
 *    in Kampala and was sent the cheapest homes to rent in Namasuba. Her answer,
 *    "I have 200 my budget", reached us at 09:12 (WhatsApp was down between),
 *    and was answered "Sorry, I didn't quite catch that": a budget said after
 *    the figure was not a budget. It is now, and it goes on from her search:
 *    homes to rent in Namasuba up to USh 200,000 a month.
 *
 * 2. An agency's "1350 acres of cement rock (Pozolana) in Kapchorwa for sale"
 *    went live as "Land for sale in Rock", Mbale's Rock ward. Rock, like
 *    Industrial and Railway, is a ward only when its district is named; and
 *    "12 in number" is not a place called Number.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const db = require('../config/database');
const route = require('../routes/whatsapp').__test;
const registry = require('../utils/ugandaLocationRegistry');

const PHONE = '256700001214';
const ROWS = [
  { id: 'c0000001-0000-4000-8000-000000000001', title: 'Single room in Namasuba', price: 150000, price_period: 'month', bedrooms: 0, district: 'Wakiso', area: 'Namasuba', listing_type: 'rent', property_type: 'room', status: 'approved', created_at: '2026-12-10T10:00:00Z' },
  { id: 'c0000002-0000-4000-8000-000000000002', title: 'Double room in Namasuba', price: 200000, price_period: 'month', bedrooms: 1, district: 'Wakiso', area: 'Namasuba', listing_type: 'rent', property_type: 'room', status: 'approved', created_at: '2026-12-11T10:00:00Z' }
];

function chat({ step = 'main_menu', sessionData = {} } = {}) {
  const state = { step, sessionData: { ...sessionData }, searches: [] };
  const query = async (sql, params = []) => {
    const s = String(sql);
    if (/SET session_data = session_data \|\| \$1::jsonb/.test(s)) { Object.assign(state.sessionData, JSON.parse(params[0] || '{}')); return { rows: [], rowCount: 1 }; }
    if (/FROM properties/.test(s) && /SELECT/.test(s) && !/listing_count/.test(s)) {
      state.searches.push({ sql: s, params });
      return { rows: ROWS };
    }
    return { rows: [], rowCount: 0 };
  };
  const say = async (text) => {
    for (let k = 0; k < 5; k += 1) await new Promise((resolve) => setImmediate(resolve));
    state.searches = [];
    const session = { phone: PHONE, current_step: state.step, session_data: { ...state.sessionData }, listing_draft: {}, language: 'en', last_message_at: new Date(Date.now() - 2 * 3600 * 1000).toISOString() };
    const saved = { query: db.query, getClient: db.getClient };
    db.query = query;
    db.getClient = async () => ({ query, release() {} });
    try {
      const res = await route.processMessage(PHONE, text, null, null, { session, language: 'en', waMessageId: `wamid.r1214-${Math.random()}` });
      for (let k = 0; k < 5; k += 1) await new Promise((resolve) => setImmediate(resolve));
      if (res?.nextStep) state.step = res.nextStep;
      return res;
    } finally {
      db.query = saved.query;
      db.getClient = saved.getClient;
    }
  };
  return { state, say };
}

test('"I have 200 my budget" after the cheapest homes in Namasuba is homes there up to 200k a month', async () => {
  const twoHoursAgo = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
  const { state, say } = chat({
    sessionData: {
      last_search_brief: {
        query: "Hi makaug, I'm on the To Rent page and I'm looking for a rental. Page: makaug.com/to-rent/namasuba-wakiso/affordable",
        search_type: 'rent',
        area: 'Namasuba',
        max_budget_ugx: 1500000,
        budget_period: 'month',
        at: twoHoursAgo
      }
    }
  });
  const res = await say('I have 200 my budget');
  const reply = String(res?.message || '');
  assert.doesNotMatch(reply, /didn't quite catch that/, 'understood, not "Sorry, I didn\'t quite catch that"');
  assert.ok(state.searches.length >= 1, 'a search ran');
  const params = state.searches.flatMap((q) => q.params).map(String);
  assert.ok(params.includes('200000'), `searched up to USh 200,000 (params: ${params.slice(0, 12).join(', ')})`);
  assert.match(reply, /Namasuba/, 'in Namasuba, the place she was looking at');
  assert.match(reply, /200/, 'the budget she gave');
});

test('a budget said after the figure is a budget; a figure alone is not', () => {
  const max = (text) => route.parseBudget(text)?.maxBudgetUgx ?? null;
  assert.strictEqual(max('I have 200 my budget'), 200, 'thousands are worked out from the search it goes on from');
  assert.strictEqual(max('200 is my budget'), 200);
  assert.strictEqual(max('my budget is 200'), 200);
  assert.strictEqual(max('300k budget'), 300000);
  assert.strictEqual(max('I have 200'), null, 'two hundred of what: not a budget on its own');
  assert.strictEqual(max('I have 2 children'), null);
  const range = route.parseBudget('Double room 300k and 350 is my budget');
  assert.deepStrictEqual([range.minBudgetUgx, range.maxBudgetUgx], [300000, 350000], 'the 6 Dec range still reads as before');
});

test('"cement rock … in Kapchorwa" is in Kapchorwa, not Mbale\'s Rock ward, and "12 in number" is no place', () => {
  const caption = '*1350 acres of cement rock (Pozolana) in Kapchorwa for sale*\nAll titled with freehold titles,12 in number. They need an investor or a buyer\nSquatter free\nUg.x 25m per acre';
  const place = route.employeePropertyFacts(caption, {}).locationPatch || {};
  assert.strictEqual(place.district, 'Kapchorwa');
  assert.strictEqual(place.canonical_location_id, 'kapchorwa:kapchorwa');
  assert.notStrictEqual(place.area, 'Rock');
  assert.notStrictEqual(place.area, 'Number');
  assert.strictEqual(place.canonical_location_match, 'district_only_area_outstanding', 'the agent is asked which part of Kapchorwa');
  assert.deepStrictEqual(registry.canonicalUgandaDistrictsMentionedInText(caption), ['Kapchorwa']);

  // Named with its district, Rock is still Rock.
  const rock = route.employeePropertyFacts('Plot for sale in Rock ward, Mbale city 30m', {}).locationPatch || {};
  assert.deepStrictEqual([rock.area, rock.district], ['Rock', 'Mbale']);
});

test('Industrial and Railway are wards only with their district named', () => {
  const at = (text) => {
    const r = registry.resolveCanonicalUgandaLocationFromText(text);
    return r.status === 'matched' ? `${r.match.name}, ${r.match.district}` : r.status;
  };
  assert.strictEqual(at('Industrial land for sale in Namanve, 5 acres'), 'Namanve, Mukono', 'not Mbale\'s Industrial division');
  assert.strictEqual(at('Plot near the railway line in Kasese town'), 'Railway, Kasese', 'Kasese named: its Railway ward');
  assert.notStrictEqual(at('Warehouse near the railway, Namanve'), 'Railway, Kasese');
  assert.strictEqual(at('Estate plots for sale in Sisa, Entebbe road, Wakiso'), 'Ssisa, Wakiso');
});
