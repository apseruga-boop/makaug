'use strict';

/**
 * 29 Dec 2026: closing the loop on listings we turn down, robot views, and
 * what the last day of WhatsApp taught.
 *
 * Arthur: "I don't think any rejected properties are coming back." Of the 24
 * listings we turned down for an agent or broker between 25 Nov and 29 Dec,
 * 17 were never sent again, and the 7 that were came back as new listings
 * nobody linked to the old ones. The notice said "Fix that and send the
 * property here again — I will put it up" whatever was wrong, a moderator's
 * own words came after a sentence that promised a person who never came, and
 * the new photos an agent sent for a listing turned down for its pictures
 * were taken for a new property.
 *
 * Agents were also shown views by robots: real browsers on servers in China
 * and Singapore, whose clocks say "UTC".
 *
 * And from the chats: "Ok,let me wait for u" was handed to a person as not
 * understood; "Self contained with a kitchen" likewise; "Can you respond back
 * in Uganda pls" was taken for a place; "Not Najjera, it's Nansana" put a
 * house in Najjera; "It is a residential house" left it a "property"; seven
 * bungalows for sale went live at what they earn in a month; and Kabulengwa
 * was not on our map.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../config/database');
const route = require('../routes/whatsapp').__test;
const desk = require('../services/leadDeskService');
const moderation = require('../services/listingModerationService');
const filter = require('../services/analyticsEventFilter');
const countries = require('../services/visitorCountryService');

const source = fs.readFileSync(path.join(__dirname, '../routes/whatsapp.js'), 'utf8');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const AGENT = { id: '00000000-0000-4000-8000-0000000000a1', full_name: 'Testa Realtors', greeting_name: 'Testa', whatsapp: '+256700000452', status: 'approved' };
const NKUMBA = { id: '00000000-0000-4000-8000-0000000000b1', title: 'Bungalow for sale in Nkumba', inquiry_reference: 'MK-TEST-0001' };
const ABAYITA = { id: '00000000-0000-4000-8000-0000000000b2', title: 'Land for sale in Abayita Ababiri', inquiry_reference: 'MK-TEST-0002' };
const PICTURES = 'Rejected - other moderation issue. Please review the notes - please provide more picture of the property';

function withDb(handler, run) {
  const saved = { query: db.query, getClient: db.getClient, sendToTeam: desk.sendToTeam };
  const calls = [];
  const team = [];
  const query = async (sql, params = []) => {
    calls.push({ sql: String(sql), params });
    return (await handler(String(sql), params)) || { rows: [], rowCount: 0 };
  };
  db.query = query;
  db.getClient = async () => ({ query, release() {} });
  desk.sendToTeam = async (_db, body) => { team.push(body); return { ok: true }; };
  return Promise.resolve(run(calls, team)).finally(() => {
    db.query = saved.query;
    db.getClient = saved.getClient;
    desk.sendToTeam = saved.sendToTeam;
  });
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

// ------------------------------------------------------------ 1. the notice

test('the moderator\'s own words are the reason, without the sentence that promised a person', () => {
  const why = moderation.listerFacingRejectionReason(PICTURES, {});
  assert.strictEqual(why, 'please provide more picture of the property');
  const unclear = moderation.listerFacingRejectionReason('Rejected - other moderation issue. Please review the notes - Please provide better pictures of the land at the moment its unclear', {});
  assert.strictEqual(unclear, 'Please provide better pictures of the land at the moment its unclear');
  // Nothing typed: the ready-made words stay, and say a person will tell them.
  assert.match(moderation.listerFacingRejectionReason('Rejected - other moderation issue. Please review the notes', {}), /a person will tell you what if you reply here/);
});

test('the notice says what to send for what was wrong, and that a fixed listing goes back to our team', () => {
  const notice = (reason) => moderation.buildOwnerStatusMessage({
    listing: { agent_id: AGENT.id, title: NKUMBA.title, area: 'Nkumba', district: 'Wakiso', price: 530000000, inquiry_reference: NKUMBA.inquiry_reference },
    status: 'rejected',
    reason
  }).whatsapp;
  const pictures = notice(PICTURES);
  assert.match(pictures, /^We couldn't put this one up yet\./);
  assert.match(pictures, /Why: please provide more picture of the property\n\n📸 Send the new photos or a short video of it here, with \*Nkumba\* written on the first one, and I will add them to this property and send it back to our team for review\./);
  assert.doesNotMatch(pictures, /I will put it up|closer look/);

  assert.match(notice('No specific area / location too vague'), /📍 Reply here with its area \(the village or trading centre, and the district\), and I will add it and send it back to our team for review\./);
  assert.match(notice('Rejected - the listing details could not be verified.'), /Send it here again with that fixed, with its photos, and it goes back to our team for review\./);
  const copy = notice('Rejected - this appears to be a duplicate listing.');
  assert.match(copy, /If you think we have got it wrong, reply here and a person will look at it\.$/);
  assert.doesNotMatch(copy, /Send|📸|📍/);
  // Only the ready-made words: they already say a person will tell them, so nothing is added.
  assert.match(notice('Rejected - other moderation issue. Please review the notes'), /a person will tell you what if you reply here$/);
});

test('which reasons are about pictures, and which are for good', () => {
  assert.strictEqual(moderation.turnedDownForItsPictures('please provide more picture of the property'), true);
  assert.strictEqual(moderation.turnedDownForItsPictures('Photos are not clear enough'), true);
  assert.strictEqual(moderation.turnedDownForItsPictures('No specific area'), false);
  assert.strictEqual(moderation.turnedDownForItsPictures('it looks like a copy of a listing already on makaug'), false);
  assert.strictEqual(moderation.turnedDownForGood('This advert sells only the pine trees, not the land'), true);
  assert.strictEqual(moderation.turnedDownForGood('please provide more picture of the property'), false);
});

// ------------------------------------------------------------ 2. new photos for a listing turned down for its pictures

test('only this agent\'s listings turned down for their pictures these two weeks are offered', async () => {
  await withDb((sql) => {
    if (/FROM properties\s+WHERE agent_id = \$1::uuid AND status = 'rejected' AND source = 'whatsapp_employee_intake'/.test(sql)) {
      return { rows: [
        { ...NKUMBA, moderation_reason: PICTURES },
        { id: '00000000-0000-4000-8000-0000000000b9', title: 'Land for sale in Kira', inquiry_reference: 'MK-TEST-0009', moderation_reason: 'No specific area' },
        { ...ABAYITA, moderation_reason: 'Rejected - other moderation issue. Please review the notes - Please provide better pictures of the land at the moment its unclear' }
      ] };
    }
    return null;
  }, async (calls) => {
    const found = await route.listingsTurnedDownForPictures(AGENT.id);
    assert.deepStrictEqual(found.map((item) => item.reference), ['MK-TEST-0001', 'MK-TEST-0002']);
    assert.deepStrictEqual(calls[0].params, [AGENT.id, 14]);
  });
  assert.deepStrictEqual(await route.listingsTurnedDownForPictures('not-an-id'), []);
});

const photos = (n) => Array.from({ length: n }, (_, index) => ({ kind: 'image', mimeType: 'image/jpeg', url: `https://media.test/p${index}.jpg`, sha256: String(index + 1).repeat(64).slice(0, 64), publicEligible: true }));
const offerData = (items, extra = {}) => ({
  whatsapp_agent_self_intake: true,
  whatsapp_employee_intake: true,
  property_batch_mode: 'multiple',
  agent: AGENT,
  property_ids: [],
  pending_property_media: photos(3),
  pending_orphan_sender_ms: Date.now(),
  turned_down_photo_offer: { at: Date.now(), items: items.map((item) => ({ id: item.id, title: item.title, reference: item.inquiry_reference })) },
  ...extra
});

test('waiting photos are asked about as the new photos for the listing turned down, not as a new property', () => {
  const one = route.agentPendingNotice(offerData([NKUMBA]));
  assert.match(one, /^📸 Got your 3 photos — thank you!/);
  assert.match(one, /Are they the new photos for \*Bungalow for sale in Nkumba\* \(Ref MK-TEST-0001\), which we couldn't put up for its pictures\? Reply \*YES\* and I will add them and send it back to our team for review\./);
  assert.match(one, /A different property\? Tell me what it is, rent or sale, the area and district, and the price\./);
  const two = route.agentPendingNotice(offerData([NKUMBA, ABAYITA]));
  assert.match(two, /1 · Bungalow for sale in Nkumba\n2 · Land for sale in Abayita Ababiri/);
  assert.match(two, /Reply with its number or its place/);
  // Half a day later the offer has lapsed: the ordinary question.
  const stale = route.agentPendingNotice(offerData([NKUMBA], { turned_down_photo_offer: { at: Date.now() - 13 * 3600 * 1000, items: [{ id: NKUMBA.id, title: NKUMBA.title }] } }));
  assert.doesNotMatch(stale, /new photos for/);
});

function reopenDb({ status = 'rejected', attachedBefore = 1 } = {}) {
  const seen = { reopened: [], images: [], putBack: [] };
  const handler = (sql, params) => {
    if (/SELECT id::text AS id, title, inquiry_reference, moderation_reason, moderation_stage, status\s+FROM properties\s+WHERE id = \$1::uuid AND agent_id = \$2::uuid/.test(sql)) {
      const row = [NKUMBA, ABAYITA].find((item) => item.id === params[0]);
      return { rows: row ? [{ ...row, moderation_reason: PICTURES, moderation_stage: 'rejected', status }] : [] };
    }
    if (/SET status = 'pending', moderation_stage = 'submitted'/.test(sql)) {
      seen.reopened.push({ sql, params });
      return { rows: [{ id: params[0] }] };
    }
    if (/SET status = 'rejected', moderation_stage = \$2/.test(sql)) {
      seen.putBack.push(params);
      return { rows: [] };
    }
    if (/SELECT id, extra_fields\s+FROM properties\s+WHERE id = \$1 AND status = 'pending' AND source = 'whatsapp_employee_intake'/.test(sql)) {
      return { rows: [{ id: params[0], extra_fields: { media_sha256: [] } }] };
    }
    if (/COUNT\(\*\)::int AS count/.test(sql) && /property_images/.test(sql)) return { rows: [{ count: attachedBefore, primary_image_url: 'https://media.test/old.jpg' }] };
    if (/FOR UPDATE/.test(sql)) return { rows: [{ id: params[0], extra_fields: { media_sha256: [] } }] };
    if (/INSERT INTO property_images/.test(sql)) { seen.images.push(params); return { rows: [] }; }
    return null;
  };
  return { seen, handler };
}

test('YES puts the waiting photos on the listing, sends it back to our team for review, and tells the team', async () => {
  const { seen, handler } = reopenDb();
  await withDb(handler, async (_calls, team) => {
    const data = offerData([NKUMBA]);
    const reply = await route.turnedDownPhotosAnswer({ phone: '256700000452', data, cleanBody: 'Yes please', runtime: {}, currentStep: 'employee_property_media', inboundMessageId: 'wa-1' });
    assert.strictEqual(reply.handled, true);
    assert.strictEqual(reply.propertyId, NKUMBA.id);
    assert.match(reply.message, /^📸 Thank you Testa! I've added your 3 photos to \*Bungalow for sale in Nkumba\* \(Ref MK-TEST-0001\) and sent it back to our team for review\./);
    assert.match(reply.message, /As soon as it is approved it goes live under your name and I will send you the link\./);
    assert.strictEqual(seen.reopened.length, 1);
    assert.match(seen.reopened[0].sql, /WHERE id = \$1::uuid AND status = 'rejected' AND agent_id = \$4::uuid/);
    assert.match(seen.reopened[0].params[1], /The agent sent 3 photos on WhatsApp after it was turned down \(please provide more picture of the property\): back for review\./);
    assert.strictEqual(seen.images.length, 3);
    assert.deepStrictEqual(data.pending_property_media, undefined, 'the photos are placed, not left waiting');
    assert.strictEqual(data.turned_down_photo_offer, undefined);
    assert.strictEqual(data.turned_down_reopened.id, NKUMBA.id);
    await settle();
    assert.ok(team.some((body) => /sent new pictures for a listing we turned down/.test(body) && /3 photos added, and it is back in review/.test(body)), team.join('\n---\n'));
  });
});

test('with several, the number says which; a yes asks which; no leaves the photos for a new property', async () => {
  const { seen, handler } = reopenDb();
  await withDb(handler, async () => {
    const which = await route.turnedDownPhotosAnswer({ phone: '256700000452', data: offerData([NKUMBA, ABAYITA]), cleanBody: 'yes', runtime: {} });
    assert.match(which.message, /^Which one are they for\? Reply with its number:/);
    assert.strictEqual(seen.reopened.length, 0);

    const second = await route.turnedDownPhotosAnswer({ phone: '256700000452', data: offerData([NKUMBA, ABAYITA]), cleanBody: '2', runtime: {} });
    assert.match(second.message, /to \*Land for sale in Abayita Ababiri\* \(Ref MK-TEST-0002\)/);
    assert.strictEqual(seen.reopened[0].params[0], ABAYITA.id);

    const data = offerData([NKUMBA]);
    const no = await route.turnedDownPhotosAnswer({ phone: '256700000452', data, cleanBody: 'No', runtime: {} });
    assert.match(no.message, /a new property\. Tell me about it in one message/);
    assert.strictEqual(data.turned_down_photo_offer, undefined);
    assert.strictEqual(data.pending_property_media.length, 3, 'the photos stay, for the description');

    // A description is not an answer: it is read as it always was.
    assert.strictEqual(await route.turnedDownPhotosAnswer({ phone: '256700000452', data: offerData([NKUMBA]), cleanBody: '3 bedroom house for sale in Kira 300m', runtime: {} }), null);
    // Photos still coming are not an answer either.
    assert.strictEqual(await route.turnedDownPhotosAnswer({ phone: '256700000452', data: offerData([NKUMBA]), cleanBody: '', mediaUrl: 'https://media.test/x.jpg', runtime: {} }), null);
  });
});

test('a listing no longer turned down is not reopened, and photos it already has are not new', async () => {
  const gone = reopenDb({ status: 'deleted' });
  await withDb(gone.handler, async () => {
    const data = offerData([NKUMBA]);
    const reply = await route.turnedDownPhotosAnswer({ phone: '256700000452', data, cleanBody: 'yes', runtime: {} });
    assert.match(reply.message, /is not waiting for photos any more/);
    assert.strictEqual(gone.seen.reopened.length, 0);
  });
  // Already back in review: they go on it (1 Jan 2027).
  const back = reopenDb({ status: 'pending' });
  await withDb(back.handler, async () => {
    const reply = await route.turnedDownPhotosAnswer({ phone: '256700000452', data: offerData([NKUMBA]), cleanBody: 'yes', runtime: {} });
    assert.strictEqual(reply.message, '📸 Added to *Bungalow for sale in Nkumba* (Ref MK-TEST-0001), which is back with our team for review.');
    assert.strictEqual(back.seen.reopened.length, 0);
    assert.strictEqual(back.seen.images.length, 3);
  });
  const same = reopenDb();
  await withDb((sql, params) => {
    if (/SELECT id, extra_fields\s+FROM properties\s+WHERE id = \$1 AND status = 'pending' AND source = 'whatsapp_employee_intake'/.test(sql)) {
      return { rows: [{ id: params[0], extra_fields: { media_sha256: photos(3).map((item) => item.sha256) } }] };
    }
    return same.handler(sql, params);
  }, async () => {
    const reply = await route.turnedDownPhotosAnswer({ phone: '256700000452', data: offerData([NKUMBA]), cleanBody: 'yes', runtime: {} });
    assert.match(reply.message, /^Those photos are already on \*Bungalow for sale in Nkumba\*/);
    assert.strictEqual(same.seen.putBack.length, 1, 'turned down again, as it was');
  });
});

test('the answer is heard before anything else reads the message, and the offer is made where photos are held', () => {
  const handler = source.slice(source.indexOf('async function handleEmployeeWhatsappIntake('));
  const answer = handler.indexOf('await turnedDownPhotosAnswer(');
  const role = handler.indexOf("if (currentStep === 'employee_intake_role')");
  assert.ok(answer > 0 && answer < role);
  const hold = handler.indexOf('rememberEmployeePendingMedia(data, pendingStoredMedia, inboundMessageId);');
  const offer = handler.indexOf('data.turned_down_photo_offer = { at: Date.now(), items: turnedDown.map(');
  assert.ok(hold > 0 && offer > hold && offer - hold < 1400);
  assert.match(handler.slice(hold, offer), /if \(wordlessPhotosMayBeForTurnedDown\(data, turnedDown, /, 'and not for the photos of an advert sent a moment ago (1 Jan 2027)');
});

// ------------------------------------------------------------ 3. an advert sent again after we turned it down

test('an advert sent again is linked to the one we turned down, and the team is told what to check', async () => {
  const NEW_ID = '00000000-0000-4000-8000-0000000000c1';
  const updates = [];
  await withDb((sql, params) => {
    if (/status IN \('rejected', 'declined'\) AND source = 'whatsapp_employee_intake'/.test(sql)) {
      return { rows: [
        { id: 'old-copy', title: 'x', area: 'Kira', listing_type: 'sale', price: 50000000, inquiry_reference: 'MK-TEST-0007', moderation_reason: 'Rejected - this appears to be a duplicate listing.', media_sha256: [], caption_sha256: null },
        { id: NKUMBA.id, title: NKUMBA.title, area: 'Nkumba', listing_type: 'sale', price: 530000000, inquiry_reference: NKUMBA.inquiry_reference, moderation_reason: PICTURES, media_sha256: ['f'.repeat(64)], caption_sha256: null }
      ] };
    }
    if (/SELECT inquiry_reference FROM properties WHERE id = \$1::uuid/.test(sql)) return { rows: [{ inquiry_reference: 'MK-TEST-0100' }] };
    if (/^\s*UPDATE properties/.test(sql)) { updates.push({ sql, params }); return { rows: [] }; }
    return null;
  }, async () => {
    const facts = { listingType: 'sale', price: 520000000, locationPatch: { area: 'Nkumba', district: 'Wakiso' } };
    const linked = await route.linkResendToTurnedDown({ propertyId: NEW_ID, agent: AGENT, caption: 'Bungalow in Nkumba 520m', facts, storedMedia: [] });
    assert.deepStrictEqual(linked, { id: NKUMBA.id, reference: 'MK-TEST-0001', why: 'please provide more picture of the property' });
    assert.match(updates[0].params[1], /Sent again by the agent after we turned down MK-TEST-0001 for: please provide more picture of the property\. Check that is fixed\./);
    assert.deepStrictEqual(JSON.parse(updates[1].params[1]).resent_as.reference, 'MK-TEST-0100');
  });
  // A different place, price and photos: a new property, not a resend.
  await withDb((sql) => {
    if (/status IN \('rejected', 'declined'\)/.test(sql)) return { rows: [{ id: NKUMBA.id, area: 'Nkumba', listing_type: 'sale', price: 530000000, moderation_reason: PICTURES, media_sha256: [] }] };
    return null;
  }, async () => {
    const facts = { listingType: 'sale', price: 90000000, locationPatch: { area: 'Kira', district: 'Wakiso' } };
    assert.strictEqual(await route.linkResendToTurnedDown({ propertyId: '00000000-0000-4000-8000-0000000000c2', agent: AGENT, caption: 'Plot in Kira 90m', facts, storedMedia: [] }), null);
  });
});

test('the same photos make it a resend even when the words changed; the team note says so', async () => {
  await withDb((sql) => {
    if (/status IN \('rejected', 'declined'\)/.test(sql)) return { rows: [{ id: NKUMBA.id, area: 'Nkumba', listing_type: 'sale', price: 530000000, inquiry_reference: 'MK-TEST-0001', moderation_reason: PICTURES, media_sha256: ['a'.repeat(64)] }] };
    return null;
  }, async () => {
    const linked = await route.linkResendToTurnedDown({ propertyId: '00000000-0000-4000-8000-0000000000c3', agent: AGENT, caption: 'Quick sale', facts: {}, storedMedia: [{ sha256: 'a'.repeat(64) }] });
    assert.strictEqual(linked.reference, 'MK-TEST-0001');
  });
  assert.match(source, /🔁 Sent again after we turned down \$\{resent\.reference \? `Ref \$\{resent\.reference\}` : 'an earlier copy'\} for: /);
});

test('STATUS names each listing we could not put up, and what it needs', async () => {
  await withDb((sql) => {
    if (/FROM properties\s+WHERE agent_id = \$1::uuid\s+AND LOWER\(COALESCE\(status, ''\)\) IN/.test(sql)) {
      return { rows: [{ id: NKUMBA.id, title: NKUMBA.title, status: 'rejected', inquiry_reference: 'MK-TEST-0001', moderation_reason: PICTURES, created_at: new Date() }] };
    }
    return null;
  }, async () => {
    const reply = await route.agentStatusReply(AGENT);
    assert.match(reply, /⚠️ \*1 we couldn't put up yet\*\n• Bungalow for sale in Nkumba \(Ref MK-TEST-0001\): please provide more picture of the property/);
    assert.doesNotMatch(reply, /reply \*HELP\*/);
  });
});

// ------------------------------------------------------------ 4. robot views

test('a browser on a server, or driven by a program, is a robot; its views are not counted', () => {
  const browser = { headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/120 Safari/537.36' } };
  assert.strictEqual(filter.isLikelyBotRequest(browser, { visitor_timezone: 'UTC' }), true);
  assert.strictEqual(filter.isLikelyBotRequest(browser, { visitor_timezone: 'Etc/UTC' }), true);
  assert.strictEqual(filter.isLikelyBotRequest(browser, { webdriver: true }), true);
  assert.strictEqual(filter.isLikelyBotRequest(browser, { visitor_timezone: 'Africa/Kampala' }), false);
  assert.strictEqual(filter.isLikelyBotRequest(browser, { visitor_timezone: 'Europe/London' }), false);
  const sql = filter.countableListingViewSql('e');
  assert.match(sql, /COALESCE\(e\.payload->>'visitor_timezone', ''\) NOT IN \('UTC', 'Etc\/UTC'/);
  assert.match(sql, /COALESCE\(e\.payload->>'is_bot', 'false'\) NOT IN/);
});

test('a visitor is counted where their phone\'s clock says they are, before their connection\'s country', () => {
  const sql = countries.visitorCountrySql('e');
  assert.match(sql, /^COALESCE\(CASE e\.payload->>'visitor_timezone' WHEN 'Africa\/Kampala' THEN 'UG'/);
  assert.match(sql, /WHEN 'Asia\/Singapore' THEN 'SG'/);
  assert.match(sql, /END, e\.country_code\)$/);
  assert.doesNotMatch(sql, /;/);
});

test('every view figure an agent is shown leaves robots and our own team out', () => {
  const goodbye = read('services/agentGoodbyeService.js');
  assert.strictEqual((goodbye.match(/AND \$\{COUNTABLE_VIEW\}/g) || []).length, 3, 'lifetime views, countries and each listing');
  assert.match(goodbye, /SELECT \$\{VISITOR_COUNTRY\} AS code/);
  assert.match(read('services/agentWelcomeService.js'), /AND \$\{countableListingViewSql\('e'\)\}/);
  assert.match(read('services/billingOpsService.js'), /event_name = 'property_open' AND \$\{countableListingViewSql\('analytics_events'\)\}/);
  assert.match(read('routes/adminAgentManager.js'), /AND \$\{countableListingViewSql\('analytics_events'\)\}/);
  assert.match(read('routes/agents.js'), /const robot = isLikelyBotRequest\(req, body\);/);
  assert.match(read('routes/properties.js'), /const robot = isLikelyBotRequest\(req, body\);/);
  assert.match(read('services/agentWeeklyReportService.js'), /SELECT \$\{visitorCountrySql\('e'\)\} AS code/);
  const app = read('assets/makaug-app.js');
  assert.match(app, /driven = typeof navigator !== "undefined" && navigator\.webdriver === true;/);
  assert.match(app, /\.\.\.analyticsRobotSignals\(\),\n\s+\.\.\.trafficAttributionParams\(\)/);
  assert.match(read('assets/build/makaug-app.min.js'), /webdriver/);
});

// ------------------------------------------------------------ 5. the chats

test('an ok, a thanks or "let me wait" is courtesy, typos and all', () => {
  for (const said of ['Ok,thax', 'Okay gonna be waiting', 'Ok,let me wait for u', 'I will wait for your reply thanks', 'Let me wait']) {
    assert.strictEqual(route.isCourtesyOnly(said), true, said);
  }
  for (const said of ['I am waiting for my money', 'I want to wait for a house in Kira', 'wait']) {
    assert.strictEqual(route.isCourtesyOnly(said), false, said);
  }
  assert.match(route.waitingForTeamReply('en'), /^Thank you 🙏 Our team has your request, and will message you here as soon as they have something for you\.$/);
  assert.strictEqual(route.waitingForTeamReply('lg'), '', 'no words we have not checked');
});

test('an ok while their request is with our team is answered once, before anything counts it as not understood', () => {
  const body = source.slice(source.indexOf('// "Ok,let me wait for u", three minutes after'), source.indexOf('// 18 Nov 2026: somebody who had just picked "Join makaug as an agent"'));
  assert.match(body, /if \(isCourtesyOnly\(cleanBody\) && await requestWithOurTeamLately\(phone\)\)/);
  assert.match(body, /if \(!ack \|\| await sameWordsSentLately\(phone, ack, 6\)\) return respond\('', 'main_menu'\);/);
  const fallback = source.indexOf('const fallback = await conversationalAssistantFallback({', source.indexOf('// "Ok,let me wait for u", three minutes after'));
  assert.ok(fallback > source.indexOf('const roomWants = roomFeaturesOnly(cleanBody);'));
});

test('what the room should have, said on its own after a search, is heard as part of the search', () => {
  assert.strictEqual(route.roomFeaturesOnly('Self contained with a kitchen'), 'self-contained, with a kitchen');
  assert.strictEqual(route.roomFeaturesOnly('furnished with parking and wifi'), 'furnished, with parking and Wi-Fi');
  assert.strictEqual(route.roomFeaturesOnly('self contained studio in Ntinda'), '', 'that is a search of its own');
  assert.strictEqual(route.roomFeaturesOnly('The kitchen is small but ok'), '');
  assert.strictEqual(route.roomFeaturesOnly('2 rooms with a kitchen'), '');
});

test('"respond back in Uganda" is a reply in Luganda, and Uganda as a place is still a place', () => {
  assert.strictEqual(route.parseLanguageChange('Can you respond back in Uganda pls', { sessionLang: 'en' }), 'lg');
  assert.strictEqual(route.parseLanguageChange('Can you respond back in Luganda pls', { sessionLang: 'en' }), 'lg');
  assert.strictEqual(route.parseLanguageChange('reply to me in english', { sessionLang: 'lg' }), 'en');
  assert.strictEqual(route.parseLanguageChange('I want land in Uganda', { sessionLang: 'en' }), '');
  assert.strictEqual(route.parseLanguageChange('I am in Uganda', { sessionLang: 'en' }), '');
});

test('seven bungalows for sale "making 8m" are asked their price, not priced at what they earn', () => {
  const caption = '7rented bungalows with 2 bedroom on sale seated on 62 decimals of free hold title in entebbe all occupied making 8m ugs on 7mins to airport.';
  const facts = route.employeePropertyFacts(caption, {});
  assert.strictEqual(facts.listingType, 'sale');
  assert.ok(!(Number(facts.price) > 0), `priced at ${facts.price}`);
  assert.ok(route.employeePropertyMissing(facts).includes('price'));
  // With a price beside it, the income is left out as before.
  assert.strictEqual(route.employeePropertyFacts('MUTUNGO HILL 12 DOUBLE RENTAL UNITS APARTMENT BLOCK MAKING 18M MONTHLY SELLING 1.8BN', {}).price, 1800000000);
  // Not a sale: the figure stays what we have.
  assert.strictEqual(route.employeePropertyFacts('Rental block in Kireka making UGX 3m monthly', {}).price, 3000000);
});

test('Kabulengwa is on our map, in Nansana', () => {
  for (const caption of ['95M . 3Bedrooms . Kabulengwa.', 'For sale at Nansana kabulengwa 95M last price']) {
    const place = route.employeePropertyFacts(caption, {}).locationPatch;
    assert.strictEqual(place.area, 'Kabulengwa', caption);
    assert.strictEqual(place.district, 'Wakiso', caption);
  }
});

function correctionDb(current) {
  const seen = { updates: [] };
  const handler = (sql, params) => {
    if (/SELECT id, listing_type, area, district, bedrooms, status, extra_fields, property_type, title\s+FROM properties/.test(sql)) return { rows: [current] };
    if (/^\s*UPDATE properties SET/.test(sql)) { seen.updates.push({ sql, params }); return { rows: [] }; }
    return null;
  };
  return { seen, handler };
}

const SAVED = { id: '00000000-0000-4000-8000-0000000000d1', listing_type: 'sale', area: 'Kabulengwa', district: 'Wakiso', bedrooms: null, status: 'pending', extra_fields: {}, property_type: null, title: 'Property for sale in Kabulengwa' };
const correctionData = () => ({ whatsapp_agent_self_intake: true, agent: AGENT, property_ids: [SAVED.id], current_property_id: SAVED.id, property_media_meta: { [SAVED.id]: { at: Date.now() } } });

test('"Not Najjera, it\'s Nansana" moves it to Nansana, not to Najjera', async () => {
  const { seen, handler } = correctionDb({ ...SAVED, area: 'Najjera', title: '3-bed property for sale in Najjera' });
  await withDb(handler, async () => {
    const reply = await route.applyAgentCorrection({ data: correctionData(), cleanBody: 'Not Najjera , it\'s Nansana still Wakiso district' });
    assert.match(reply, /📍 area is now Nansana, Wakiso/);
    assert.ok(seen.updates[0].params.includes('Nansana'));
    assert.ok(!seen.updates[0].params.includes('Najjera'));
  });
  assert.doesNotMatch(source, /e\.g\. _price 1\.5m_ or _area Najjera, Wakiso_/, 'the example agents took for what we had saved');
});

test('"It is a residential house with three bedrooms" makes it a house, with its bedrooms', async () => {
  const { seen, handler } = correctionDb(SAVED);
  await withDb(handler, async () => {
    const reply = await route.applyAgentCorrection({ data: correctionData(), cleanBody: 'It is a residential house with three bedrooms' });
    assert.match(reply, /🛏 3 bedrooms · 🏠 it is a house/);
    const update = seen.updates[0];
    assert.match(update.sql, /property_type = \$\d+/);
    assert.ok(update.params.includes('house'));
    assert.ok(update.params.some((value) => /^3-bed house for sale in Kabulengwa$/.test(String(value))), update.params.join(' | '));
  });
});
