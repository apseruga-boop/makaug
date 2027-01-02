'use strict';

/**
 * The chats of 3 and 4 Dec 2026, and what the owner said about them ("Agree
 * to all the changes ... Please implement them").
 *
 * 1. A seller asked to be put in touch with "genuine land blokers" in Bududa
 *    and was given the listing questions and the film on listing it himself.
 * 2. "Okk" under a list of plots got the main menu, and "Need plot" a minute
 *    later got the same list again.
 * 3. A renter named four places and the search left out Nakawa.
 * 4. An agent's advert written with dots ("Kira Kitukutwe●4Bedroom●…") was not
 *    read; its photo went onto the next advert. Photos sent straight after a
 *    property he was told to "send more" for were asked about as a new one.
 * 5. The website's help button asked when they want to move in. No listing
 *    says when it is free.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const db = require('../config/database');
const route = require('../routes/whatsapp').__test;

const source = fs.readFileSync(require.resolve('../routes/whatsapp'), 'utf8');

// ------------------------------------------------------------ 1. the seller

test('a seller who asks for an agent is told so, and a buyer who asks for one is not', () => {
  for (const said of [
    'Good morning, I need to sell my land in Bududa, can you please connect me to genuine land blokers?',
    'I want to sell my house in Kira, connect me to an agent',
    'Hello, am selling my plot in Mukono. Please link me with a broker',
    'Do you have agents who can help me sell my land in Masaka?',
    'I want to rent out my apartment in Ntinda. Can you connect me to an agent?'
  ]) assert.strictEqual(route.sellerWantsAnAgent(said), true, said);
  for (const said of [
    'I am looking for a house to rent in Kira, connect me to an agent',
    'Connect me to an agent who sells land in Kira',
    'I want to sell my house in Kira',
    'Find an agent in Ntinda',
    'I need a broker to help me find land in Mukono',
    'I want to buy land, connect me to a broker'
  ]) assert.strictEqual(route.sellerWantsAnAgent(said), false, said);
});

test('with no agent of ours there, the team is asked to find one and the assistant steps back', async () => {
  const original = db.query;
  const seen = [];
  db.query = async (sql, params = []) => { seen.push({ sql: String(sql), params }); return { rows: [], rowCount: 0 }; };
  try {
    const reply = await route.sellerAgentReply({
      phone: '+256700000991',
      text: 'Good morning, I need to sell my land in Bududa, can you please connect me to genuine land blokers?'
    });
    assert.match(reply, /We don't have an agent based in Bududa yet, so I have asked our team to find you a trusted one\. They will get back to you here/);
    assert.match(reply, /the land size, whether it has a title, and your asking price/);
    assert.match(reply, /reply \*MENU\* and pick \*1\*/);
    assert.doesNotMatch(reply, /Are you the owner|🎬|free/i);
    const stepped = seen.find((call) => /whatsapp_conversation_state|conversation/i.test(call.sql) && JSON.stringify(call.params).includes('needs_human'));
    assert.ok(stepped, 'the chat is marked for a person');
  } finally {
    db.query = original;
  }
});

test('with our agents there, they are named', async () => {
  const original = db.query;
  db.query = async (sql) => {
    if (/FROM agents/i.test(String(sql))) {
      return { rows: [{ id: 'c0a00009-0000-4000-8000-000000000009', full_name: 'Nsubuga Peter', company_name: 'Independent agent', districts_covered: ['Wakiso'], area_listings_count: 3 }] };
    }
    return { rows: [], rowCount: 0 };
  };
  try {
    const reply = await route.sellerAgentReply({ phone: '+256700000992', text: 'I want to sell my house in Kyanja, can you connect me to an agent?' });
    assert.match(reply, /These makaug agents work in Kyanja\. Open one and message them about your house:/);
    assert.match(reply, /Nsubuga Peter/);
    assert.doesNotMatch(reply, /asked our team/);
  } finally {
    db.query = original;
  }
});

test('the seller is answered before the listing questions and their film', () => {
  const seller = source.indexOf('if (listingStartSteps.includes(step) && sellerWantsAnAgent(cleanBody)) {');
  const listing = source.indexOf("    queueExplainerVideoOnce({ phone, kind: 'lister', lang });\n    return routeExplicitListingStart();");
  assert.ok(seller > 0 && listing > seller);
});

// ------------------------------------------------------------- 2. the lists

const LIST = [
  '🔎 *1018 plots and land in Wakiso*',
  '',
  '👔 *From makaug agents*',
  '*1.* Land, Kira-Mulawa',
  '    *USh 160M*',
  '    👔 Francis Isabirye · makaug.com/p/ada52f15',
  '*2.* Plot, Gayaza',
  '    *USh 45M*',
  '    makaug.com/p/0b43d15f',
  '',
  'Tap a link for the photos, the map and who to contact.'
].join('\n');

test('"Okk" under a list is read as read', () => {
  for (const said of ['okk', 'ok', 'okay', 'ok thanks', 'thank you', 'thanks', 'sawa', 'webale', 'alright', '👍']) {
    assert.ok(route.LIST_ACKNOWLEDGED.test(said), said);
  }
  for (const said of ['ok 2', 'ok send more', 'need plot', 'okay in kira', 'thanks but i want land in mukono']) {
    assert.ok(!route.LIST_ACKNOWLEDGED.test(said), said);
  }
  const brief = { search_type: 'land', area: 'Wakiso', at: new Date().toISOString() };
  const reply = route.listAcknowledgedReply({ last_search_brief: brief }, 'okk');
  assert.strictEqual(reply, '👍 Tap a link on the list for the photos and who to contact. Or tell me the exact area and your budget, and I will narrow it down.');
  assert.match(route.listAcknowledgedReply({ last_search_brief: brief }, 'thank you'), /^You are welcome 🙂/);
  assert.doesNotMatch(reply, /1️⃣|List a property/);
});

test('"Okk" straight after the list gets the nudge, not the menu', async () => {
  const original = db.query;
  db.query = async (sql) => {
    if (/FROM outbound_message_queue/.test(String(sql))) return { rows: [{ text: LIST }] };
    return { rows: [], rowCount: 0 };
  };
  try {
    const now = new Date().toISOString();
    const sessionData = {
      last_results: ['ada52f15-0000-4000-8000-000000000001', '0b43d15f-0000-4000-8000-000000000002'],
      last_results_shown: 2,
      last_results_at: now,
      last_search_brief: { search_type: 'land', area: 'Wakiso', at: now }
    };
    const answered = await route.handleResultsReply({ phone: '+256700000993', step: 'main_menu', text: 'Okk', sessionData });
    assert.ok(answered);
    assert.match(answered.message, /^👍 Tap a link on the list/);
  } finally {
    db.query = original;
  }
});

test('the same list is never sent twice: what would narrow it is asked instead', () => {
  const now = Date.now();
  const sessionData = {
    last_results: ['ada52f15-0000-4000-8000-000000000001', '0b43d15f-0000-4000-8000-000000000002', 'feedbeef-0000-4000-8000-000000000003'],
    last_results_at: new Date(now - 60000).toISOString(),
    last_search_brief: { search_type: 'land', area: 'Wakiso', at: new Date(now - 60000).toISOString() }
  };
  assert.strictEqual(
    route.sameListAgainReply({ reply: LIST, sessionData, now }),
    'That is the list I sent you just above 🙂 To narrow it down, tell me the exact area and your budget. For example: _plot in Kira under 50m, or 50x100 in Gayaza_'
  );
  // A different list, an old one, or no list at all: as it was.
  assert.strictEqual(route.sameListAgainReply({ reply: LIST.replace('0b43d15f', '0d8606b5'), sessionData, now }), '');
  assert.strictEqual(route.sameListAgainReply({ reply: LIST, sessionData: { ...sessionData, last_results_at: new Date(now - 72 * 3600000).toISOString() }, now }), '');
  assert.strictEqual(route.sameListAgainReply({ reply: 'Which area are you looking in?', sessionData, now }), '');
  // Placed after the step back for the team, before anything is sent.
  const stepBack = source.indexOf('&& await customerTalkIsForAPerson({ phone, said: effectiveBody, reply: message, lang: activeLang, contactName })) {');
  const guard = source.indexOf('const listAgain = message ? sameListAgainReply({ reply: message, sessionData: sessionForMessage?.session_data || {}, lang: cardsLang }) : \'\';');
  const ready = source.indexOf('const runtimeLatencyMs = Math.max(0, Date.now() - runtimeStartedAt);', stepBack);
  assert.ok(stepBack > 0 && guard > stepBack && ready > guard);
});

test('what would narrow it, for land, a rental and a home to buy', () => {
  assert.deepStrictEqual(route.narrowingAsk({ search_type: 'land', area: 'Wakiso' }), { ask: 'the exact area and your budget', example: 'plot in Kira under 50m, or 50x100 in Gayaza' });
  assert.deepStrictEqual(route.narrowingAsk({ search_type: 'rent', area: 'Kyanja' }), { ask: 'how many bedrooms and your budget a month', example: '2 bedrooms in Kira under 1m a month' });
  assert.deepStrictEqual(route.narrowingAsk({ search_type: 'sale', area: 'Kira', beds_min: 3 }), { ask: 'your budget', example: '3 bedroom house in Kira under 400m' });
  assert.strictEqual(route.narrowingAsk({ search_type: 'rent', area: 'Kireka', beds_min: 2, max_budget_ugx: 800000 }).ask, 'another area, or a different budget');
  assert.strictEqual(route.narrowingAsk({}).ask, 'the area, how many bedrooms and your budget');
});

// ------------------------------------------------------------ 3. the places

test('every place named is searched: a list of four keeps Nakawa', () => {
  const names = (text) => route.namedSearchPlaces(text).map((place) => place.name);
  assert.deepStrictEqual(
    names('Am looking for a rental single room not beyond 100,000Ushs per month, it should be within areas of nakawa, kireka, banda, bweyogerere'),
    ['Nakawa', 'Kireka', 'Banda', 'Bweyogerere']
  );
  // A place and the town it is in are still one place.
  assert.deepStrictEqual(names('a house in Kisaasi, Nakawa'), ['Kisaasi']);
  assert.deepStrictEqual(names('Najjera, Kira'), ['Najjera']);
  assert.deepStrictEqual(route.namedSearchAreas('hallo am looking for a place to rent in the areas of kisaasi, kyanja my budget is 150k per month near the church'), ['Kisaasi', 'Kyanja']);
});

// ------------------------------------------------------------ 4. the agent

test('an advert written with dots is read as it is meant', () => {
  const glued = 'Kira Kitukutwe●4Bedroom●30Decimals●UGX600M';
  assert.strictEqual(route.unglueAgentCaption(glued), 'Kira Kitukutwe\n4 Bedroom\n30 Decimals\nUGX 600M');
  const facts = route.employeePropertyFacts(route.unglueAgentCaption(glued), { whatsapp_agent_self_intake: true });
  assert.strictEqual(facts.listingType, 'sale');
  assert.strictEqual(facts.price, 600000000);
  assert.strictEqual(facts.locationPatch.area, 'Kitukutwe');
  assert.deepStrictEqual(route.employeePropertyMissing(facts), []);
  assert.strictEqual(route.unglueAgentCaption('• 3 bedrooms • 2 bathrooms • Kira • 450M for sale'), '3 bedrooms\n2 bathrooms\nKira\n450M for sale');
  // Words that are not adverts are left as they were.
  for (const said of ['COMPLETE', 'All are for sale', '1', 'AGREE', 'Grace Nakato | 0700 000 985', 'House for sale in Kira Town\n\n3 Bedrooms\n\nPrice: 650M Ugx']) {
    assert.strictEqual(route.unglueAgentCaption(said), said);
  }
  assert.match(source, /const cleanBody = unglueAgentCaption\(normalizeInput\(body\)\);/);
});

const photo = (n) => ({ url: `https://media.makaug.com/replay/p${n}.jpg`, kind: 'image', sha256: `sha${n}`, mimeType: 'image/jpeg' });

test('photos sent on their own wait for their own words, and a description sent as a text is theirs', () => {
  const t0 = Date.parse('2026-12-03T06:43:34Z');
  const data = {
    whatsapp_agent_self_intake: true,
    pending_property_media: [photo(1)],
    pending_property_media_message_id: 'wamid.kitukutwe',
    pending_property_media_stored_at: new Date(t0).toISOString(),
    pending_orphan_sender_ms: t0
  };
  // An album is one: its photos are seconds apart. The next advert came 41 seconds later.
  assert.strictEqual(route.employeePhotosSentApart(data, t0 + 2000), false);
  assert.strictEqual(route.employeePhotosSentApart(data, t0 + 41000), true);
  assert.strictEqual(route.setAsideWaitingPhotos(data), true);
  assert.deepStrictEqual(data.pending_property_media, undefined);
  assert.strictEqual(data.pending_orphan_sender_ms, undefined);
  assert.strictEqual(data.pending_property_queue.length, 1);
  assert.strictEqual(data.pending_property_queue[0].caption, '');
  assert.strictEqual(data.pending_property_queue[0].inboundMessageId, 'wamid.kitukutwe');

  // A description with words already is not set aside.
  assert.strictEqual(route.setAsideWaitingPhotos({ pending_property_caption: 'Kira 4 bed 370M', pending_property_media: [photo(2)] }), false);

  const words = 'Kira Kitukutwe\n\n4Bedroom house for sale\n\n30Decimals\n\nUGX600M';
  const joined = route.joinWordsToWaitingPhotos(data, { caption: words, senderMs: t0 + 125000 });
  assert.ok(joined);
  assert.strictEqual(data.pending_property_queue[0].caption, words);
  assert.strictEqual(data.pending_property_queue[0].senderMs, t0 + 125000, 'counted from when its words came');
  assert.strictEqual(data.pending_property_queue[0].media.length, 1);
  assert.strictEqual(route.joinWordsToWaitingPhotos(data, { caption: 'Another one', senderMs: t0 + 130000 }), null, 'nothing else is waiting');
});

test('photos waiting since long before are not the next description\'s', () => {
  const t0 = Date.parse('2026-12-03T07:47:49Z');
  const data = { pending_property_media: [photo(3)], pending_orphan_sender_ms: t0, current_sender_ms: t0 + 4 * 3600000 };
  assert.strictEqual(route.employeePhotosLongWaiting(data), true);
  assert.strictEqual(route.employeePhotosLongWaiting({ ...data, current_sender_ms: t0 + 5 * 60000 }), false);
  // Wired: fresh photos start afresh, and a description with its photos in line takes those.
  assert.match(source, /if \(!caption && data\.whatsapp_agent_self_intake === true\n\s+&& \(employeePhotosLongWaiting\(data, mediaSenderMs\) \|\| waitingPhotosAreAnothers\(data, mediaSenderMs\)\)\) setAsideWaitingPhotos\(data\);/);
  assert.match(source, /&& Number\(runtime\.mediaWaiting \|\| 0\) > 0\n\s+&& employeePhotosLongWaiting\(data\)\n\s+&& looksLikePropertyCaption\(cleanBody\)\) \{\n\s+setAsideWaitingPhotos\(data\);/);
  // An advert with words of its own, sent apart from photos waiting for words, does not take them.
  assert.match(source, /&& ownMediaCaption\n\s+&& !shouldStartProperty\n\s+&& pendingStoredMediaBeforeMessage\.length\n\s+&& !pendingCaptionBeforeMessage\n\s+&& employeePhotosSentApart\(data, mediaSenderMs\)\n\s+&& setAsideWaitingPhotos\(data\)\) \{/);
});

test('photos straight after a property saved from its description go onto it, as promised', () => {
  // The property just saved counts as the agent's last word, not only the last photo.
  assert.match(source, /const currentMadeMs = Number\(currentMadeAt \|\| 0\) \|\| Date\.parse\(String\(currentMadeAt \|\| ''\)\) \|\| 0;\n\s+const previousActivityMs = Math\.max\(Number\(data\.last_inbound_ms \|\| 0\), currentMadeMs\);/);
  const stale = source.indexOf('nowMs - previousActivityMs > EMPLOYEE_STALE_CURRENT_PROPERTY_MS');
  const made = source.indexOf('const previousActivityMs = Math.max(Number(data.last_inbound_ms || 0), currentMadeMs);');
  assert.ok(made > 0 && stale > made);
  // A description that came with its photos saves with them.
  assert.match(source, /const joined = data\.whatsapp_agent_self_intake === true\n\s+\? joinWordsToWaitingPhotos\(data, \{ caption: textCaption, senderMs: Number\(data\.current_sender_ms \|\| 0\) \|\| Date\.now\(\) \}\)/);
});

// ----------------------------------------------------- 5. the help button

test('the help button asks only what a listing says', () => {
  assert.strictEqual(route.websiteHelpQuestions('rent'), 'To find you the right place: what is your budget a month, and how many bedrooms do you need?');
});
