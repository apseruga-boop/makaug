'use strict';

/**
 * What the WhatsApp chats of 30 Nov – 1 Dec 2026 taught the bot.
 *
 * 1. At nine minutes past midnight, someone asked for "a small commercial room
 *    for rent within Nansana Division, Wakiso District", for a printing
 *    business. It was searched across all of Wakiso, and the one room offered
 *    was in Ndejje, on the far side of Kampala. "Another one" got the main
 *    menu; the request, sent again word for word, got the same room.
 * 2. In Agent 007, four adverts were forwarded, each with its own words, while
 *    "one property or several?" waited. Each got "Got that media — N files
 *    held for the first property"; they were held as one property under the
 *    last advert's words. The first advert, a house, was never saved, and
 *    another plot's photo went live on the last one. "Compete" asked the
 *    question again.
 * 3. An agent's first video was answered "now send the caption" while the
 *    video with the caption was already in line behind it; and "3 bedrooms
 *    … 2m n 1.5m respectively, water is free" was asked "rent or sale?".
 * 4. The lead desk's morning report listed requests waiting on an agent removed
 *    the day before, and on one who had not written in a week, as if chasing
 *    them would help.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const db = require('../config/database');
const route = require('../routes/whatsapp').__test;
const { isEmployeeIntakeComplete } = require('../services/whatsappEmployeeIntakeService');
const leadDesk = require('../services/leadDeskService');

const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');

function withFakeDb(reply, run) {
  const originalQuery = db.query;
  const calls = [];
  db.query = async (sql, params = []) => {
    calls.push({ sql: String(sql), params });
    return reply(String(sql), params) || { rows: [] };
  };
  return Promise.resolve(run(calls)).finally(() => { db.query = originalQuery; });
}

// ── 1. A place inside a district, and "another one" ─────────────────────────

const NANSANA = "Hello. I'm looking for a small commercial room for rent within Nansana Division, Wakiso District.\n\nMy budget is UGX 100,000–150,000 per month.\n\nI want to establish a printing, graphic design and branding business. I need a secure room with electricity.";

test('a place named inside its district is the place searched, not the whole district', () => {
  const filters = route.extractNaturalSearchFilters(NANSANA, {}, 'any', {});
  assert.strictEqual(filters.area, 'Nansana');
  assert.strictEqual(filters.searchType, 'commercial');
  assert.strictEqual(filters.maxBudgetUgx, 150000);
  const located = route.resolveWhatsappSearchLocation(filters, NANSANA);
  assert.strictEqual(located.canonical_location_id, 'wakiso:nansana');
  assert.strictEqual(located.district, 'Wakiso');

  // The district on its own is still the district, and a place already read is unchanged.
  assert.strictEqual(route.extractNaturalSearchFilters('I need a house in Wakiso district', {}, 'any', {}).area, 'Wakiso');
  assert.strictEqual(route.extractNaturalSearchFilters('looking for land in Wakiso', {}, 'any', {}).area, 'Wakiso');
  assert.strictEqual(route.extractNaturalSearchFilters('2 bedroom house for rent in Kira, Wakiso under 1m', {}, 'any', {}).area, 'Kira');
  assert.strictEqual(route.extractNaturalSearchFilters('rent in Ntinda Kampala 500k', {}, 'any', {}).area, 'Ntinda');
  assert.strictEqual(route.extractNaturalSearchFilters('I want a room in Kampala', {}, 'any', {}).area, 'Kampala');
});

const ROOM_ID = '7b1b2c3d-1111-4111-8111-111111111111';
const PICK_CARD = '🏡 *Single commercial room for rent*\n💰 USh 150K a month\n📍 Ndejje, Wakiso\n🔗 makaug.com/p/7b1b2c3d · photos and map\n\nReply *CONTACT* to see who posted it.';

function afterOneRoom(extra = {}) {
  const now = new Date().toISOString();
  return {
    last_results: [ROOM_ID],
    last_results_shown: 1,
    last_results_at: now,
    last_search_brief: {
      query: NANSANA,
      search_type: 'commercial',
      area: 'Nansana',
      max_budget_ugx: 150000,
      budget_period: 'month',
      at: now
    },
    ...extra
  };
}

function lastReplyWas(text) {
  return (sql) => (/FROM outbound_message_queue/.test(sql) ? { rows: [{ text }] } : { rows: [] });
}

test('"another one" after the only one live passes the request to the team, once', async () => {
  for (const said of ['Another one', 'another one please', 'any other', 'show me more', 'anything else', 'next one']) {
    await withFakeDb(lastReplyWas(PICK_CARD), async (calls) => {
      const reply = await route.handleResultsReply({ phone: '256700000777', step: 'main_menu', text: said, sessionData: afterOneRoom() });
      assert.ok(reply, `"${said}" is about the results`);
      assert.strictEqual(reply.message, 'That is all I have live in Nansana within USh 150,000/month right now, so I have passed your request to our team. They will ask our agents in Nansana and send you what they find here.');
      await new Promise((resolve) => setImmediate(resolve));
      const patch = calls.find((call) => /UPDATE whatsapp_sessions/.test(call.sql) && /more_passed_to_team_for/.test(JSON.stringify(call.params)));
      assert.ok(patch, 'remembers that it went to the team');
    });
  }
  // Asked again: the team already has it, and nothing goes on the desk twice.
  await withFakeDb(lastReplyWas(PICK_CARD), async (calls) => {
    const brief = afterOneRoom();
    brief.more_passed_to_team_for = brief.last_search_brief.at;
    const again = await route.handleResultsReply({ phone: '256700000777', step: 'main_menu', text: 'Another one', sessionData: brief });
    assert.strictEqual(again.message, 'That is all I have live in Nansana within USh 150,000/month right now. Our team already has your request and will send you what they find here.');
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(!calls.some((call) => /INSERT INTO property_leads/.test(call.sql)), 'no second request on the desk');
  });
  // A search that had already gone to the team (nothing inside the budget) is not sent again.
  await withFakeDb(lastReplyWas(PICK_CARD), async () => {
    const already = afterOneRoom({ search_passed_to_team_at: new Date().toISOString() });
    const reply = await route.handleResultsReply({ phone: '256700000777', step: 'main_menu', text: 'more', sessionData: already });
    assert.match(reply.message, /Our team already has your request/);
  });
});

test('after the menu, "another one" is still not about results', async () => {
  await withFakeDb(lastReplyWas(route.welcomeMessage('en', {})), async () => {
    const reply = await route.handleResultsReply({ phone: '256700000777', step: 'main_menu', text: 'another one', sessionData: afterOneRoom() });
    assert.strictEqual(reply, null);
  });
});

test('a search with nothing inside the budget remembers it went to the team', () => {
  const at = source.indexOf('teamLine = `Nothing${where} is live at');
  const block = source.slice(source.lastIndexOf('createNoMatchLead({', at), at);
  assert.match(block, /search_passed_to_team_at: new Date\(\)\.toISOString\(\)/);
});

// ── 2. Adverts sent before "one property or several?" ───────────────────────

test('an advert with its own words, sent before the answer, makes the batch several', () => {
  for (const advert of [
    'Seeta Bajjo 3 bedroom 2 bathrooms house with staff quarters 14 decimals plot few metres off new tarmac UGX 250 million',
    '50 by 100 plot Namugongo Kiwango estate UGX 45 million',
    'Quick Sale 26 decimals Kira Mulawa NOW SELLING UGX 160 million'
  ]) assert.strictEqual(route.employeeAdvertBeforeCount(advert, {}), true, advert);
  for (const words of ['', 'here', 'more pics', 'ok', 'see the video', 'This one']) {
    assert.strictEqual(route.employeeAdvertBeforeCount(words, {}), false, `"${words}" is not an advert`);
  }
  assert.strictEqual(route.EMPLOYEE_SEVERAL_TAKEN_NOTE, '📋 Taken as *several properties*, one per advert. Send the rest the same way, then type *COMPLETE*.');
});

test('the count step takes adverts as several before it holds anything', () => {
  const at = source.indexOf("if (currentStep === 'employee_property_count') {");
  const block = source.slice(at, source.indexOf("if (currentStep === 'employee_property_media') {", at));
  const advert = block.indexOf('employeeAdvertBeforeCount(cleanBody, data)');
  const hold = block.indexOf('rememberEmployeePendingMedia(data, heldMedia, inboundMessageId)');
  assert.ok(advert > 0 && hold > advert, 'an advert is never held under another advert\'s words');
  assert.match(block, /data\.property_batch_mode = 'multiple';/);
  assert.match(block, /session: \{ \.\.\.session, current_step: 'employee_property_media', session_data: data \}/);
  // Files with no words of their own: one answer for the burst.
  assert.match(block, /message: filesBehind > 0\s+\? ''/);
});

test('"Compete" closes a batch, and a caption with "complete" in it still does not', () => {
  for (const said of ['Compete', 'COMPLETE', 'complet', 'Comlete', 'Complete *']) assert.strictEqual(isEmployeeIntakeComplete(said), true, said);
  for (const said of ['complete house for sale', 'compete with the best', 'not complete']) assert.strictEqual(isEmployeeIntakeComplete(said), false, said);
});

// ── 3. An agent's videos ────────────────────────────────────────────────────

test('bedrooms at a price no home sells for are to rent', () => {
  const facts = route.employeePropertyFacts('Buwate Dust free roads 3 bedrooms n 2 bedrooms 2m n 1.5m respectively Water is free Garbage collection is free Solar lights incase of power outage', {});
  assert.strictEqual(facts.listingType, 'rent');
  assert.strictEqual(facts.price, 2000000);
  assert.ok(!route.employeePropertyMissing(facts).some((item) => /listing|rent|sale/i.test(String(item))), 'not asked rent or sale');
  // A sale, a plot, or a price a home does sell for are left alone.
  assert.notStrictEqual(route.employeePropertyFacts('3 bedroom house for sale at 8m in Mukono', {}).listingType, 'rent');
  assert.notStrictEqual(route.employeePropertyFacts('plot with a 2 bedroom house 5m Kasangati', {}).listingType, 'rent');
  assert.strictEqual(route.employeePropertyFacts('4 bedroom house in Kira 650m', {}).listingType, 'sale');
});

test('"now send the caption" waits while the agent\'s next file is in line', () => {
  const at = source.indexOf("? (filesBehind > 0 ? '' : 'Got it — I have your photo/video safe.");
  assert.ok(at > 0);
  const before = source.slice(at - 900, at);
  assert.match(before, /const filesBehind = Math\.max\(Number\(runtime\.mediaWaiting \|\| 0\), Number\(sendOrder\.mediaWaiting\(whatsappLineKey\(phone\)\) \|\| 0\)\);/);
});

// ── 4. The lead desk's morning report ───────────────────────────────────────

test('a request waiting on an agent who cannot answer says why', () => {
  const now = Date.parse('2026-12-01T04:00:00Z');
  const sent = '2026-11-23T08:00:00Z';
  assert.strictEqual(
    leadDesk.staleReferralLine({ want: 'rent', area: 'Kireka', agent_name: 'Testa Agent', sent_at: sent, agent_removed_at: '2026-11-30T14:06:00Z' }, now),
    '• rent in Kireka, sent to Testa Agent 7 days ago — they were removed on 30 Nov: send it to another agent'
  );
  assert.strictEqual(
    leadDesk.staleReferralLine({ want: 'rent', area: 'Bweyogerere', agent_name: 'Testa Two', sent_at: sent, agent_quiet: true }, now),
    '• rent in Bweyogerere, sent to Testa Two 7 days ago — they have not written to makaug in 7 days, so nothing we send reaches them: call them or send it to another agent'
  );
  assert.strictEqual(
    leadDesk.staleReferralLine({ want: 'any', area: 'Bulindo', agent_name: 'Testa Three', sent_at: sent, agent_quiet: false }, now),
    '• a request in Bulindo, sent to Testa Three 7 days ago'
  );
});
