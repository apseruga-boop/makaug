'use strict';

/**
 * 9 Dec 2026, evening.
 *
 * 1. An agent sent two houses a second apart, each a photo or video with its
 *    words. Both were saved (and later went live), but the one reply said
 *    "Saved 1 of your properties" and named only the second: the first one's
 *    "Saved" had gone out inside the second one's reply, and that reply was
 *    held for the summary as the second house alone.
 * 2. A renter asked for two bedrooms, then "Around Namasuba". Under "Here is
 *    what I have for a 2-bedroom home to rent" the list opened with our agents'
 *    five- and three-bedroom houses; the two-bedroom ones came after them.
 *    19 Dec 2026: our agents come first again (Arthur's rule), but their
 *    bigger homes sit under "Close to what you asked for", and the heading
 *    counts the size asked.
 *
 * No name or number here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../config/database');
const t = require('../routes/whatsapp').__test;
const cards = require('../services/whatsappPropertyCardService');

const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');

test('a reply confirming two properties is counted as two', () => {
  const both = '✅ *Saved — your property in Ntinda is with our team for review.*\n\n4 bedrooms\n\n✅ *Also saved — your property in Naalya is with our team for review.*';
  assert.strictEqual(t.agentSavedHeadersIn(both), 2);
  assert.strictEqual(t.agentSavedHeadersIn('✅ *Saved — your property in Kira is with our team for review.*'), 1);
  assert.strictEqual(t.agentSavedHeadersIn('📝 I have your property in Kira, but I cannot put it up yet.'), 0);
  assert.strictEqual(t.agentSavedHeadersIn(''), 0);
});

test('both houses are kept for the summary, the first one too', async () => {
  const originalQuery = db.query;
  const written = [];
  const session = { whatsapp_agent_self_intake: true, property_ids: ['p-earlier', 'p-ntinda', 'p-naalya'] };
  db.query = async (sql, params = []) => {
    if (/SELECT session_data FROM whatsapp_sessions/i.test(sql)) return { rows: [{ session_data: session }] };
    written.push({ sql, params });
    return { rows: [], rowCount: 1 };
  };
  try {
    // Before this message the session had the earlier one and Ntinda; this
    // message saved Naalya, and its reply carried Ntinda's "Saved" as well.
    const held = await t.holdAgentSavedConfirmations('+256700000232', ['p-earlier', 'p-ntinda'], 'p-naalya', { confirmed: 2 });
    assert.deepStrictEqual(held, ['p-ntinda', 'p-naalya']);
    const kept = JSON.stringify(written.map((call) => call.params));
    assert.match(kept, /p-ntinda/);
    assert.match(kept, /p-naalya/);
    assert.doesNotMatch(kept, /p-earlier/, 'one confirmed before is not confirmed again');

    // A reply confirming only its own property keeps only that one, as before.
    written.length = 0;
    assert.deepStrictEqual(await t.holdAgentSavedConfirmations('+256700000232', ['p-earlier', 'p-ntinda'], 'p-naalya', { confirmed: 1 }), ['p-naalya']);
    assert.deepStrictEqual(await t.holdAgentSavedConfirmations('+256700000232', ['p-earlier', 'p-ntinda'], 'p-naalya'), ['p-naalya']);
  } finally {
    db.query = originalQuery;
  }
  // The burst passes how many the reply confirmed.
  assert.match(source, /holdAgentSavedConfirmations\(phone, sessionForMessage\.session_data\?\.property_ids, employeeIntake\.propertyId, \{ confirmed: agentSavedHeadersIn\(employeeIntake\.message\) \}\)/);
});

const base = { listing_type: 'rent', price_period: 'month', district: 'Wakiso', extra_fields: {} };
const AROUND = [
  { ...base, id: 'agent-5bed', title: 'House', area: 'Seguku', price: 3000000, bedrooms: 5, latitude: 0.2915, longitude: 32.57, source_tier: 0, agent_id: 'a1', agent_name: 'Agent One', property_type: 'house' },
  { ...base, id: 'agent-3bed', title: 'House', area: 'Seguku', price: 1500000, bedrooms: 3, latitude: 0.2915, longitude: 32.5701, source_tier: 0, agent_id: 'a2', agent_name: 'Agent Two' },
  { ...base, id: 'online-2bed-a', title: '2 bedrooms', area: 'Namasuba', price: 650000, bedrooms: 2, latitude: 0.2805, longitude: 32.57, source_tier: 2 },
  { ...base, id: 'online-2bed-b', title: '2 bedrooms', area: 'Namasuba', price: 500000, bedrooms: 2, latitude: 0.2806, longitude: 32.57, source_tier: 2 },
  { ...base, id: 'online-3bed', title: '3-bedroom apartment', area: 'Seguku', price: 900000, bedrooms: 3, latitude: 0.287, longitude: 32.57, source_tier: 2 }
];

test('close by, the size asked comes first, and says how many of that size there are', async () => {
  const originalQuery = db.query;
  db.query = async () => ({ rows: AROUND.map((row) => ({ ...row })) });
  try {
    const near = await t.findPropertiesNearWhatsappWithFilters('rent', { lat: 0.28, lng: 32.57 }, { searchType: 'rent', bedsMin: 2 }, 2);
    assert.deepStrictEqual(near.rows.map((row) => row.id), ['online-2bed-a', 'online-2bed-b', 'online-3bed', 'agent-3bed', 'agent-5bed'],
      'two bedrooms first, nearest first among them; then one more; then the rest');
    assert.ok(near.rows.every((row) => row.size_asked === 2 && row.size_count === 2 && row.total_count === 5));
    // With no size asked, nearest first as before.
    const any = await t.findPropertiesNearWhatsappWithFilters('rent', { lat: 0.28, lng: 32.57 }, { searchType: 'rent' }, 2);
    assert.deepStrictEqual(any.rows.map((row) => row.id), ['online-2bed-a', 'online-2bed-b', 'online-3bed', 'agent-5bed', 'agent-3bed']);
    assert.ok(any.rows.every((row) => row.size_asked === undefined));
  } finally {
    db.query = originalQuery;
  }
});

test('"Around Namasuba" for two bedrooms: our agents first, their bigger homes under "Close to what you asked for"; the two-bedroom homes first in the next section', async () => {
  // 19 Dec 2026: Arthur: "agent properties first, where we clearly show these
  // are from our agents ... and these are from found online". The size asked
  // still decides the order inside each source, and the heading still counts it.
  const originalQuery = db.query;
  db.query = async () => ({ rows: AROUND.map((row) => ({ ...row })) });
  let near;
  try {
    near = await t.findPropertiesNearWhatsappWithFilters('rent', { lat: 0.28, lng: 32.57 }, { searchType: 'rent', bedsMin: 2 }, 2);
  } finally {
    db.query = originalQuery;
  }
  const rows = near.rows.map((row) => ({ ...row, proximity_header: 'within 2 miles of Namasuba' }));
  const list = t.formatPropertySearchMessage('en', rows, 'Namasuba', 'rent', { bedsAsked: 2 });
  assert.match(list, /🔎 \*2 homes to rent within 2 miles of Namasuba\* and 3 close to what you asked/, 'the heading counts the size asked, then the close ones');
  const agents = list.indexOf(cards.SOURCE_SECTIONS[0].title);
  const online = list.indexOf(cards.SOURCE_SECTIONS[2].title);
  assert.ok(agents > 0 && online > agents, 'our agents first, then found online');
  const agentsPart = list.slice(agents, online);
  assert.ok(agentsPart.indexOf('Close to what you asked for') > 0 && agentsPart.indexOf('Close to what you asked for') < agentsPart.indexOf('*1.*'),
    'the agents\' bigger homes are labelled close');
  assert.ok(agentsPart.indexOf('5 bedrooms') > agentsPart.indexOf('3 bedrooms'), 'five bedrooms after three');
  const onlinePart = list.slice(online);
  assert.match(onlinePart.slice(onlinePart.indexOf('*3.*'), onlinePart.indexOf('*3.*') + 30), /2 bedrooms/);
  assert.match(onlinePart.slice(onlinePart.indexOf('*4.*'), onlinePart.indexOf('*4.*') + 30), /2 bedrooms/);
  assert.ok(onlinePart.indexOf('Close to what you asked for') > onlinePart.indexOf('*4.*'), 'both two-bedroom homes before the close one found online');
  assert.ok(list.trimEnd().endsWith(cards.foundOnlineTermsLine()), 'and the found-online terms');
});

test('rows that do not say the size asked are still put in order when the search does', () => {
  const plain = AROUND.map(({ latitude, longitude, ...row }) => row);
  const ordered = t.sizeAskedFirst(plain, { bedsAsked: 2 });
  assert.deepStrictEqual(ordered.filter((row) => !row.close_match).map((row) => row.id), ['online-2bed-a', 'online-2bed-b']);
  assert.deepStrictEqual(ordered.filter((row) => row.close_match === 'much_bigger').map((row) => row.id), ['agent-5bed']);
  // No size from the search and none on the rows: left as it was.
  assert.deepStrictEqual(t.sizeAskedFirst(plain).map((row) => row.id), plain.map((row) => row.id));
  // The answer to a search passes its own size on.
  assert.match(source, /formatPropertySearchMessage\(lang, filled, location, searchType, \{ \.\.\.\(linkArea \? \{ linkArea \} : \{\}\), bedsAsked, lead, filters, fxNote \}\)/);
});
