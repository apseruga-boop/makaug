'use strict';

/**
 * The WhatsApp chats of 26 and 27 Dec 2026, and what they taught (the owner:
 * "What did we notice? What can we learn? And how do we keep improving?").
 *
 * An agency sent eleven adverts in an hour on 27 Dec. Four of them went wrong:
 * - "selling 5.8b ugx", "9b ugx" and "1.3b ugx": "b" was not read as
 *   billions, so blocks of apartments went to review at their monthly income
 *   (UGX 50M, 81M and 10.4M), "in Making" and "in Project".
 * - "12 acres on sale located in Kasanje ... connect to it via Nakiwogo by
 *   ferry" went live in Nakiwogo.
 * - "KYENJOJO District KYALUSOZI BEACH OF LUGOMBE" was asked which area of
 *   Kyenjojo it is in: Kyarusozi and Rugombe, spelt the other way.
 * - "Mbuya", three minutes after "We couldn't put this one up yet ... Why: No
 *   specific area", was passed to the team as something the assistant could
 *   not place.
 * And a broker's "selling $5m" was confirmed to him as "USh 19.0B".
 *
 * Every name, number and reference here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const db = require('../config/database');
const route = require('../routes/whatsapp').__test;
const leadDesk = require('../services/leadDeskService');

const source = fs.readFileSync(path.join(__dirname, '../routes/whatsapp.js'), 'utf8');
const facts = (caption) => route.employeePropertyFacts(caption, { whatsapp_agent_self_intake: true });
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

// ------------------------------------------------------------ 1. billions written "b"

test('"5.8b", "9b" and "1.3b" after a price word or before the currency are billions; "3b" for bedrooms is not', () => {
  assert.strictEqual(route.withBillionsSpelled('selling 5.8b ugx'), 'selling 5.8bn ugx');
  assert.strictEqual(route.withBillionsSpelled('for sale at 1.3b'), 'for sale at 1.3bn');
  assert.strictEqual(route.withBillionsSpelled('making 81m ugx selling 9b ugx'), 'making 81m ugx selling 9bn ugx');
  assert.strictEqual(route.withBillionsSpelled('@ 2.5b only'), '@ 2.5bn only');
  assert.strictEqual(route.withBillionsSpelled('2b house for rent in Kira'), '2b house for rent in Kira');
  assert.strictEqual(route.withBillionsSpelled('3 bedrooms at 450m'), '3 bedrooms at 450m');
});

test('blocks of apartments "making Xm ... selling Yb" are priced at Y billion, and "making" and "project" are never the area', () => {
  const kampala = facts('Apartment in Kampala city for sale making 50m ugx per month selling 5.8b ugx');
  assert.strictEqual(kampala.price, 5800000000);
  assert.notStrictEqual(kampala.locationPatch.area, 'Making');
  assert.strictEqual(kampala.locationPatch.district, 'Kampala');
  assert.deepStrictEqual(route.employeePropertyMissing(kampala), ['which area of Kampala it is in'], 'the area is asked for, not guessed');

  const blocks = facts('Kampala project of 6 blocks of apartments for sale making 81m ugx selling 9b ugx');
  assert.strictEqual(blocks.price, 9000000000);
  assert.notStrictEqual(blocks.locationPatch.area, 'Project');

  const kyanja = facts('Kyanja apartment of 8 units Wakiso district for sale making 10.4m ugx selling 1.3b ugx');
  assert.strictEqual(kyanja.price, 1300000000);
  assert.notStrictEqual(kyanja.locationPatch.area, 'Making');

  // The ones that were already right stay right.
  assert.strictEqual(facts('A block apartment in kyanja Wakiso district making 26m per month selling 2.8bn ugx').price, 2800000000);
  assert.strictEqual(facts('Quick sale rentals namugongo, Wakiso district two units making 1.6m selling 240m ugx').price, 240000000);
  assert.strictEqual(facts('2b house for rent in Kira 800k').price, 800000);
});

// ------------------------------------------------------------ 2. where it is

test('"located in Kasanje ... via Nakiwogo by ferry" is in Kasanje', () => {
  const land = facts('12 acres on sale located in Kasanje,one of the Entebbe Wakiso district suburbs. You can connect to it via Nakiwogo by ferry as a short cut or by road through Kisubi nakawuka road. Tenure; private mailo titled. Asking price per acre;70m ugx');
  assert.strictEqual(land.locationPatch.area, 'Kasanje');
  assert.strictEqual(land.locationPatch.district, 'Wakiso');
  assert.strictEqual(land.price, 70000000);
  assert.strictEqual(land.pricePeriod, 'acre');
});

test('a place spelt the other Luganda way, inside the district the advert names, is that place', () => {
  const land = facts('8 ACRES FOR SALE AT KYENJOJO District KYALUSOZI BEACH OF LUGOMBE 10KM FROM TARMAC ASKING PRICE 8.5M PER ACRE WITH FREEHOLD TITLE');
  assert.strictEqual(land.locationPatch.district, 'Kyenjojo');
  assert.strictEqual(land.locationPatch.area, 'Kyarusozi');
  assert.deepStrictEqual(route.employeePropertyMissing(land), [], 'nothing is asked again');
  // Only inside that district.
  assert.strictEqual(route.recognisedAreaInDistrict('KYALUSOZI', 'Wakiso'), null);
});

// ------------------------------------------------------------ 3. dollars

test('a broker\'s "$5m" is confirmed in dollars, with the shillings beside it', () => {
  const line = route.forwardedAdvertSummary(facts('Commercial building for sale in ntinda making 150m selling $5m @all'));
  assert.match(line, /^Commercial · Ntinda, Kampala · USD 5,000,000 \(about USh /);
});

// ------------------------------------------------------------ 4. the area a turned-down listing was missing

const AGENT = { id: '00000000-0000-4000-8000-0000000000a1', full_name: 'Testa Property', greeting_name: 'Testa' };
const LISTING_ID = '00000000-0000-4000-8000-0000000000b1';
const notice = (ref, title, why) => [
  "We couldn't put this one up yet.",
  '',
  title,
  'Making, Kampala · USh 50,000,000',
  `Ref ${ref}`,
  '',
  `Why: ${why}`,
  '',
  'Fix that and send the property here again — I will put it up. If you think we have got it wrong, reply here and a person will look at it.'
].join('\n');

function withFakeDb({ sent = [], listing = null, updated = true } = {}, run) {
  const saved = { query: db.query, sendToTeam: leadDesk.sendToTeam };
  const seen = { updates: [], team: [] };
  db.query = async (sql, params = []) => {
    const s = String(sql);
    if (/FROM outbound_message_queue/.test(s)) return { rows: sent.map((text) => ({ text, created_at: new Date().toISOString() })) };
    if (/FROM properties/.test(s) && /inquiry_reference = \$1/.test(s)) return { rows: listing && params[0] === listing.ref ? [listing] : [] };
    if (/UPDATE properties/.test(s)) { seen.updates.push({ sql: s, params }); return { rows: updated ? [{ id: params[0] }] : [], rowCount: updated ? 1 : 0 }; }
    return { rows: [], rowCount: 0 };
  };
  leadDesk.sendToTeam = async (_db, body) => { seen.team.push(body); return { ok: true }; };
  return Promise.resolve(run(seen)).finally(() => {
    db.query = saved.query;
    leadDesk.sendToTeam = saved.sendToTeam;
  });
}

test('"Mbuya" after one listing was turned down for its place goes on that listing, which goes back for review', async () => {
  const listing = { ref: 'MK-TEST-0001', id: LISTING_ID, title: 'Apartment for sale in Making', area: 'Making', district: 'Kampala', status: 'rejected', agent_id: AGENT.id };
  await withFakeDb({ sent: [notice('MK-TEST-0001', 'Apartment for sale in Making', 'No specific area / location too vague')], listing }, async (seen) => {
    const reply = await route.areaForTurnedDownListing({ phone: '256700000644', agent: AGENT, said: 'Mbuya' });
    assert.match(reply, /^📍 Thank you Testa! I've put \*Mbuya, Kampala\* on \*Apartment for sale in Mbuya\* \(Ref MK-TEST-0001\) and sent it back to our team for review\./);
    assert.strictEqual(seen.updates.length, 1);
    assert.match(seen.updates[0].sql, /status = 'pending', moderation_stage = 'submitted'/);
    assert.match(seen.updates[0].sql, /WHERE id = \$1::uuid AND status = 'rejected' AND agent_id = \$7::uuid/);
    assert.deepStrictEqual(seen.updates[0].params.slice(1, 4), ['Mbuya', 'Kampala', 'Apartment for sale in Mbuya']);
    await settle();
    assert.ok(seen.team.some((body) => /sent the area for a listing we turned down/.test(body) && /now in Mbuya, Kampala, and back in review/.test(body)));
  });
});

test('after several were turned down for their place, the team is told which ones the place could be for, and nothing is changed', async () => {
  const sent = [
    notice('MK-TEST-0003', 'Apartment for sale in Making', 'No specific area / location too vague'),
    notice('MK-TEST-0002', 'Apartment for sale in Project', 'No specific area / location too vague')
  ];
  await withFakeDb({ sent }, async (seen) => {
    const reply = await route.areaForTurnedDownListing({ phone: '256700000644', agent: AGENT, said: 'Mbuya' });
    assert.match(reply, /I have passed \*Mbuya\* to our team with the properties we couldn't put up for their area/);
    assert.strictEqual(seen.updates.length, 0);
    await settle();
    assert.ok(seen.team.some((body) => /MK-TEST-0003/.test(body) && /MK-TEST-0002/.test(body)));
  });
});

test('only a place said alone, after a listing was turned down for its place, and only that agent\'s listing still turned down', async () => {
  const listing = { ref: 'MK-TEST-0001', id: LISTING_ID, title: 'Apartment for sale in Making', area: 'Making', district: 'Kampala', status: 'rejected', agent_id: AGENT.id };
  const placeNotice = [notice('MK-TEST-0001', 'Apartment for sale in Making', 'No specific area / location too vague')];
  await withFakeDb({ sent: placeNotice, listing }, async (seen) => {
    assert.strictEqual(await route.areaForTurnedDownListing({ phone: '256700000644', agent: AGENT, said: 'Mbuya 5.8bn' }), '', 'a figure makes it more than a place');
    assert.strictEqual(await route.areaForTurnedDownListing({ phone: '256700000644', agent: AGENT, said: 'Kampala' }), '', 'a district alone is not an area');
    assert.strictEqual(await route.areaForTurnedDownListing({ phone: '256700000644', agent: AGENT, said: 'thanks boss' }), '');
    assert.strictEqual(seen.updates.length, 0);
  });
  await withFakeDb({ sent: [notice('MK-TEST-0001', 'Apartment for sale in Making', 'Photos are not clear enough')], listing }, async () => {
    assert.strictEqual(await route.areaForTurnedDownListing({ phone: '256700000644', agent: AGENT, said: 'Mbuya' }), '', 'turned down for its photos, not its place');
  });
  await withFakeDb({ sent: placeNotice, listing: { ...listing, status: 'pending' } }, async () => {
    assert.strictEqual(await route.areaForTurnedDownListing({ phone: '256700000644', agent: AGENT, said: 'Mbuya' }), '', 'no longer turned down');
  });
  await withFakeDb({ sent: placeNotice, listing: { ...listing, agent_id: '00000000-0000-4000-8000-0000000000a2' } }, async () => {
    assert.strictEqual(await route.areaForTurnedDownListing({ phone: '256700000644', agent: AGENT, said: 'Mbuya' }), '', 'another agent\'s listing');
  });
  await withFakeDb({ sent: [] }, async () => {
    assert.strictEqual(await route.areaForTurnedDownListing({ phone: '256700000644', agent: AGENT, said: 'Mbuya' }), '', 'nothing was turned down');
  });
});

test('the turned-down check runs before the line goes to the team as one the assistant could not place', () => {
  const body = source.slice(source.indexOf('async function agentUnplacedReply'), source.indexOf('// "Hi makaug" too'));
  const check = body.indexOf('await areaForTurnedDownListing(');
  // The last one: the note for a line nothing else could answer.
  const note = body.lastIndexOf('noteAgentTalkForTeam({ phone, agent, said: cleanBody });');
  assert.ok(check > 0 && note > check);
});
