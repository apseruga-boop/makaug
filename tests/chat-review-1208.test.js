'use strict';

/**
 * The WhatsApp chats of 7 and 8 Dec 2026, and what they taught (the owner:
 * "did we respond the right way? ... what can we learn from it to make sure it
 * doesn't happen again?").
 *
 * - A guest asked about "the Airbnb" and was sent the cheapest stays. "70k"
 *   was then asked "which area?" for a search of every kind of property, and
 *   "Freedom city" was "not on my map", although a studio at Freedom City at
 *   UGX 70,000 a night was live.
 * - "I would to assist me get a buyer for my plot" was answered "Sure, I can
 *   look for land for you. Which area?", and "👆👆" was then looked up as a
 *   place.
 * - Our team asked a renter whether she would go up to 150,000. Her answer
 *   was searched, and nobody on the team heard she had answered. Minutes later
 *   the same need, said more exactly, opened a second entry on the lead desk.
 *   "areas near nakawa" was measured from the Nakawa Vocational Training
 *   Institute.
 * - "They nice houses", an answer to our team's apology, got the "carry on
 *   where we left off?" prompt and then her asking price again.
 * - Ronald, for an agent: a Kira house's description was waiting when a block
 *   of apartments came with a photo of its own. The Kira description was
 *   dropped, and the Kira photos went up on the Buwaate mansion.
 * - The logs: the call lists had not been topped up since 7 Dec ("operator
 *   does not exist: uuid = text"), the 07:00 Featured rotation failed, and the
 *   Owes us money page asked for a column that is not there.
 * - Found online: the terms now say plainly that makaug's search finds adverts
 *   across the web the way a search engine does, and that makaug is not
 *   responsible for them.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';
// The team's notes wait for the morning between 22:00 and 07:00 Kampala; these
// tests are about whether a note is made, at any hour they run.
process.env.LEAD_DESK_QUIET_HOURS = 'off';

const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

// The CRM keeps its own one-lead rule (services/leadService.js) and is not what is tested here.
const leadService = require('../services/leadService');
leadService.createLead = async () => ({ id: 'crm-lead' });

const db = require('../config/database');
const route = require('../routes/whatsapp').__test;
const shortTerm = require('../services/shortTermService');
const personThread = require('../services/whatsappPersonThreadService');
const landmarks = require('../services/landmarkService');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const settle = (ms = 25) => new Promise((resolve) => setTimeout(resolve, ms));

/** A conversation through processMessage against a made-up database that keeps the session as the real one does. */
function chat({ phone = '256700000298', step = 'greeting', sessionData = {} } = {}) {
  const state = { step, sessionData: { ...sessionData }, draft: {}, searches: [], leads: [], lastReply: '' };
  const query = async (sql, params = []) => {
    const s = String(sql);
    if (/SET session_data = session_data \|\| \$1::jsonb/.test(s)) { Object.assign(state.sessionData, JSON.parse(params[0] || '{}')); return { rows: [], rowCount: 1 }; }
    if (/SET listing_draft = listing_draft \|\| \$1::jsonb/.test(s)) { Object.assign(state.draft, JSON.parse(params[0] || '{}')); return { rows: [], rowCount: 1 }; }
    if (/FROM outbound_message_queue/.test(s) && /payload->>'text' AS text/.test(s)) return { rows: state.lastReply ? [{ text: state.lastReply }] : [] };
    if (/INSERT INTO property_leads/.test(s)) { state.leads.push(params); return { rows: [], rowCount: 1 }; }
    if (/FROM properties/.test(s) && /SELECT/.test(s) && !/listing_count/.test(s)) { state.searches.push({ sql: s, params }); return { rows: [] }; }
    return { rows: [], rowCount: 0 };
  };
  const say = async (text, { media = null } = {}) => {
    for (let k = 0; k < 5; k += 1) await new Promise((resolve) => setImmediate(resolve));
    state.searches = [];
    const session = { phone, current_step: state.step, session_data: { ...state.sessionData }, listing_draft: { ...state.draft }, language: 'en', last_message_at: new Date(Date.now() - 40000).toISOString() };
    const saved = { query: db.query, getClient: db.getClient };
    db.query = query;
    db.getClient = async () => ({ query, release() {} });
    try {
      const res = await route.processMessage(phone, text, media, null, { session, language: 'en', waMessageId: `wamid.r1208-${Math.random()}` });
      for (let k = 0; k < 5; k += 1) await new Promise((resolve) => setImmediate(resolve));
      if (res?.nextStep) state.step = res.nextStep;
      if (res?.message) state.lastReply = res.message;
      return res;
    } finally {
      db.query = saved.query;
      db.getClient = saved.getClient;
    }
  };
  return { state, say };
}

// ------------------------------------------------------------- the guest

const STUDIO = { title: 'Studio in Freedom City', area: 'Freedom City', nightly_display: 'UGX 70,000', url: '/short-term/studio-in-freedom-city-st-000071' };
const CHEAPEST = { title: 'Room in Kansanga', area: 'Kansanga', nightly_display: 'UGX 45,000', url: '/short-term/room-in-kansanga-st-000012' };

function withStays(run) {
  const original = shortTerm.searchShortTermListings;
  const asked = [];
  shortTerm.searchShortTermListings = async (_db, options = {}) => {
    asked.push(options);
    if (options.area && /freedom/i.test(options.area)) return { listings: Number(options.max_price || 0) >= 70000 || !options.max_price ? [STUDIO] : [] };
    if (options.area || options.district) return { listings: [] };
    return { listings: [CHEAPEST] };
  };
  return Promise.resolve(run(asked)).finally(() => { shortTerm.searchShortTermListings = original; });
}

test('the guest: "70k" and "Freedom city" are more of the short-stay request, and the studio at Freedom City is found', async () => {
  await withStays(async (asked) => {
    const { state, say } = chat();
    const first = await say('Hello, is the Airbnb available?');
    assert.match(first.message, /Short stays/);
    assert.match(first.message, /which date do you arrive, how many people are staying, and what is your budget a night\?/);
    assert.ok(state.sessionData.short_stay_followup?.at, 'the conversation is remembered as a short-stay one');

    const budget = await say('70k');
    assert.ok(asked.some((o) => o.max_price === 70000), 'stays up to 70,000 a night');
    assert.doesNotMatch(budget.message, /Which area|not on my map|List a property/);
    assert.match(budget.message, /To find the right one: which date do you arrive and how many people are staying\?/, 'the budget is not asked again');

    const place = await say('Freedom city');
    assert.ok(asked.some((o) => /freedom city/i.test(o.area || '') && o.max_price === 70000), 'stays at Freedom City, still up to 70,000');
    assert.match(place.message, /Short stays near Freedom city/);
    assert.match(place.message, /Studio in Freedom City — UGX 70,000 a night/);
    assert.match(place.message, /https:\/\/makaug\.com\/short-term\/studio-in-freedom-city-st-000071/);
    assert.doesNotMatch(place.message, /not on my map/);
  });
});

test('the guest: the arrival date is answered, kept for the team, and only what is still unknown is asked', async () => {
  await withStays(async () => {
    const { state, say } = chat();
    await say('Hello, is the Airbnb available?');
    await say('70k');
    await say('Freedom city');
    const date = await say('15th December');
    assert.match(date.message, /Arriving 15th December: a person on our team will check that date with the host and reply to you here\./);
    assert.match(date.message, /To help them: how many people are staying\?/);
    assert.doesNotMatch(date.message, /List a property|which date/);
    const lastLead = state.leads.at(-1);
    assert.ok(lastLead && /Arriving 15th December\./.test(lastLead[4]), 'the date is on the request for the team');

    const people = await say('2 people');
    assert.doesNotMatch(people.message, /To find the right one|To help them/, 'nothing left to ask');

    const book = await say('I want to book');
    assert.match(book.message, /^To book, a person on our team checks the date with the host first\./);
    assert.match(book.message, /I have told the makaug team/);
  });
});

test('what is and is not more of a short-stay request', () => {
  const ctx = { short_stay_followup: { at: new Date().toISOString(), nightlyMax: 70000, guests: null, nights: null, area: null } };
  assert.deepStrictEqual(route.shortStayFollowUp('70k', ctx).ask.nightlyMax, 70000);
  assert.deepStrictEqual(route.shortStayFollowUp('80,000 a night', ctx).ask.nightlyMax, 80000);
  assert.strictEqual(route.shortStayFollowUp('3 people', ctx).ask.guests, 3);
  assert.strictEqual(route.shortStayFollowUp('Freedom city', ctx).area, 'Freedom city');
  assert.strictEqual(route.shortStayFollowUp('near Freedom City', ctx).area, 'Freedom City');
  assert.strictEqual(route.shortStayFollowUp('Muyenga please', ctx).area, 'Muyenga');
  assert.strictEqual(route.shortStayFollowUp('tomorrow', ctx).ask.arrive, 'tomorrow');
  assert.strictEqual(route.shortStayFollowUp('20/12', ctx).ask.arrive, '20/12');
  assert.strictEqual(route.shortStayFollowUp('Freedom city', ctx).ask.nightlyMax, 70000, 'what was said before is kept');
  // A sentence is never searched as a place, and another kind of request is a new one.
  for (const said of ['I want to book', 'is it available', 'How much', 'send more photos', 'The studio', 'Ok', 'Thanks', 'hi', '1', 'rent', '2 bedroom to rent', 'land in Mukono', 'Kenya']) {
    assert.strictEqual(route.shortStayFollowUp(said, ctx), null, said);
  }
  // Only for a few hours after the stays were sent.
  const old = { short_stay_followup: { ...ctx.short_stay_followup, at: new Date(Date.now() - 7 * 3600 * 1000).toISOString() } };
  assert.strictEqual(route.shortStayFollowUp('70k', old), null);
  assert.strictEqual(route.shortStayFollowUp('70k', {}), null);
  // Booking goes to a person; booking with a date is answered with the stays and the date.
  assert.strictEqual(route.shortStayWantsToBook('I want to book', ctx), true);
  assert.strictEqual(route.shortStayWantsToBook('Is it still available?', ctx), true);
  assert.strictEqual(route.shortStayWantsToBook('book for 15th December', ctx), false);
  assert.strictEqual(route.shortStayWantsToBook('I want to book', {}), false, 'not without stays sent');
});

// ------------------------------------------------------------- the seller

test('"get a buyer for my plot" is selling it: how makaug reaches buyers, and 1 to list', async () => {
  for (const said of ['I would to assist me get a buyer for my plot', 'Can you help me find tenants for my apartments', 'I need buyers for my land in Mukono']) {
    assert.strictEqual(route.sellerWantsBuyers(said), true, said);
  }
  for (const said of ['I need a plot in Mukono', 'looking for land to buy', 'buyers', 'I want a house for my family']) {
    assert.strictEqual(route.sellerWantsBuyers(said), false, said);
  }
  const { say } = chat({ phone: '256700000841' });
  const reply = await say('I would to assist me get a buyer for my plot');
  assert.match(reply.message, /Happy to help you find buyers for your plot\./);
  assert.match(reply.message, /we take no commission/);
  assert.match(reply.message, /nothing is charged automatically/);
  assert.match(reply.message, /Reply \*1\*/);
  assert.match(reply.message, /reply \*6\* to talk to a person/);
  assert.doesNotMatch(reply.message, /look for land for you|Which area/);
  assert.match(route.sellerWantsBuyersReply('find tenants for my apartments'), /find tenants for your property/);
});

test('"👆👆" or a photo where the place was asked for is not looked up as a place', async () => {
  const { say } = chat({ phone: '256700000842', step: 'search_area', sessionData: { pending_search_filters: { searchType: 'sale', propertyType: 'land' } } });
  const pointing = await say('👆👆');
  assert.match(pointing.message, /^Sorry, I didn't catch that 🙂 Please type the area in words/);
  assert.match(pointing.message, /Selling or letting your own place\? Reply \*MENU\* and pick \*1\*/);
  assert.doesNotMatch(pointing.message, /on my map/);
  assert.strictEqual(pointing.nextStep, 'search_area');
  const photo = await say('', { media: 'https://example.test/media/plot.jpg' });
  assert.match(photo.message, /^Thanks for the picture 🙂 I can't read places from photos yet\./);
  assert.strictEqual(photo.nextStep, 'search_area');
});

// --------------------------------------------- the renter and our team

function runtimeDb({ typedByTeam = null } = {}) {
  const sessions = new Map();
  const notes = [];
  async function query(sql, params = []) {
    const text = String(sql);
    if (/SELECT \* FROM whatsapp_sessions WHERE phone = \$1/i.test(text)) {
      const session = sessions.get(params[0]);
      return { rows: session ? [session] : [] };
    }
    if (/INSERT INTO whatsapp_sessions/i.test(text)) {
      const session = { phone: params[0], current_step: 'greeting', language: 'en', listing_draft: {}, session_data: {} };
      sessions.set(params[0], session);
      return { rows: [session] };
    }
    if (/UPDATE whatsapp_sessions\s+SET session_data = session_data \|\| \$1::jsonb/i.test(text)) {
      const session = sessions.get(params[1]);
      if (session) session.session_data = { ...(session.session_data || {}), ...JSON.parse(params[0]) };
      return { rows: [] };
    }
    const update = text.match(/^UPDATE whatsapp_sessions SET (.*), last_message_at = NOW\(\) WHERE phone = \$1/s);
    if (update) {
      const session = sessions.get(params[0]);
      if (session) update[1].split(',').map((part) => part.trim().split(/\s*=\s*\$/)).forEach(([key, index]) => { session[key] = params[Number(index) - 1]; });
      return { rows: [] };
    }
    if (/UNION ALL/.test(text) && /reply_kind/.test(text)) return { rows: typedByTeam ? [typedByTeam] : [] };
    if (/INSERT INTO notifications/i.test(text)) { notes.push(params); return { rows: [{ id: `n-${notes.length}` }] }; }
    return { rows: [] };
  }
  return { sessions, notes, query };
}

function withRuntime(fake, run) {
  const originalQuery = db.query;
  const originalClient = db.getClient;
  const previousTeam = process.env.LEAD_DESK_ALERT_WHATSAPP;
  const previousQuiet = process.env.WHATSAPP_PERSON_THREAD_NOTE_QUIET_SECONDS;
  db.query = fake.query;
  db.getClient = async () => ({ query: fake.query, release() {} });
  process.env.LEAD_DESK_ALERT_WHATSAPP = '+256700000999';
  process.env.WHATSAPP_PERSON_THREAD_NOTE_QUIET_SECONDS = '0';
  return Promise.resolve(run()).finally(() => {
    db.query = originalQuery;
    db.getClient = originalClient;
    if (previousTeam === undefined) delete process.env.LEAD_DESK_ALERT_WHATSAPP; else process.env.LEAD_DESK_ALERT_WHATSAPP = previousTeam;
    if (previousQuiet === undefined) delete process.env.WHATSAPP_PERSON_THREAD_NOTE_QUIET_SECONDS; else process.env.WHATSAPP_PERSON_THREAD_NOTE_QUIET_SECONDS = previousQuiet;
  });
}

async function sayAll(phone, lines) {
  const replies = [];
  for (const body of lines) {
    const result = await route.processInboundRuntime({ phone, body, provider: 'whatsapp_web', metadata: { contact_name: 'Renter Two' } });
    replies.push(result.message);
    for (let i = 0; i < 4; i += 1) await settle(5);
  }
  return replies;
}

/** The notes the team is sent, as the bot hands them over (body, type). */
function withTeamNotes(run) {
  const desk = require('../services/leadDeskService');
  const original = desk.holdOrSendToTeam;
  const sent = [];
  desk.holdOrSendToTeam = async (_db, note = {}) => { sent.push(note); return { held: false }; };
  return Promise.resolve(run(sent)).finally(() => { desk.holdOrSendToTeam = original; });
}

test('her answer to our question is searched, and the team hears it once', async () => {
  await withTeamNotes(async (sent) => {
    const fake = runtimeDb({ typedByTeam: { at: new Date(Date.now() - 2 * 3600 * 1000), text: 'Hello, this is Phillip from makaug.com. Would you go up to 150,000 for a room near Nakawa?' } });
    await withRuntime(fake, async () => {
      const [answer, more] = await sayAll('+256700000458', ['no i want it in a budget of 100k, with in areas near nakawa', 'single room in a budget of 100k in areas near nakawa']);
      await settle(); await settle();
      assert.ok(answer && answer.length > 20, 'the assistant answered her');
      assert.ok(more && more.length > 20);
    });
    const told = sent.filter((note) => note.type === 'customer_wrote_back_to_person');
    assert.strictEqual(told.length, 1, 'the team was told once');
    assert.match(told[0].body, /This answers a question our team asked them\. The assistant has replied to it as well; anything more is yours\./);
    assert.match(told[0].body, /no i want it in a budget of 100k/);
    assert.match(told[0].body, /Would you go up to 150,000/, 'with the question it answers');
    assert.strictEqual(told[0].conversationPhone.replace(/\D/g, '').slice(-3), '458');

    // What our team wrote last asked nothing: her search is only answered.
    sent.length = 0;
    const quiet = runtimeDb({ typedByTeam: { at: new Date(Date.now() - 2 * 3600 * 1000), text: 'Hello, this is Phillip from makaug.com. Here are three rooms near Nakawa.' } });
    await withRuntime(quiet, async () => {
      await sayAll('+256700000459', ['single room in a budget of 100k in areas near nakawa']);
      await settle(); await settle();
    });
    assert.strictEqual(sent.filter((note) => note.type === 'customer_wrote_back_to_person').length, 0);
  });
});

test('the team note says when the assistant answered as well', () => {
  const typed = { at: new Date('2026-12-04T09:30:00Z'), text: 'Would you go up to 150,000?' };
  const answered = personThread.teamNote({ name: 'A customer', phone: '+256700000458', lines: ['no, 100k'], typed, answered: true });
  assert.match(answered, /This answers a question our team asked them\./);
  assert.doesNotMatch(answered, /The assistant has not answered/);
  const left = personThread.teamNote({ name: 'A customer', phone: '+256700000458', lines: ['i want a single one'], typed });
  assert.match(left, /The assistant has not answered: a person on our team is talking to them, so this reply is yours\./);
});

test('"carry on where we left off?" only asks where to begin, so an answer to our team goes to them', () => {
  for (const lang of ['en', 'lg', 'sw']) {
    assert.strictEqual(route.isOpeningReply(route.idleResumePrompt(lang, 'ask_price'), lang), true, lang);
  }
  assert.strictEqual(route.isOpeningReply('🏡 *Single room in Kireka*\n💰 USh 140K a month'), false);
});

test('"areas near nakawa" is measured from Nakawa, and Freedom City is found', () => {
  const nakawa = landmarks.resolveProximityCenter('nakawa');
  assert.strictEqual(nakawa.name, 'Nakawa');
  assert.strictEqual(nakawa.kind, 'area');
  assert.ok(Math.abs(nakawa.lat - 0.334) < 0.05 && Math.abs(nakawa.lng - 32.61) < 0.05, 'the centre of Nakawa');
  const freedom = landmarks.resolveProximityCenter('Freedom City');
  assert.match(freedom.name, /Freedom City/);
});

// ------------------------------------------------- one request on the desk

function withFakeDb(reply, run) {
  const originalQuery = db.query;
  const calls = [];
  db.query = async (sql, params = []) => {
    calls.push({ sql: String(sql), params });
    return (await reply(String(sql), params)) || { rowCount: 0, rows: [] };
  };
  return Promise.resolve(run(calls)).finally(() => { db.query = originalQuery; });
}

const isExact = (sql) => /SELECT pl\.id AS earlier_request_id/.test(sql);
const isLooser = (sql) => /SELECT pl\.id AS looser_request_id/.test(sql);
const isNewRequest = (sql) => /INSERT INTO property_leads/.test(sql);

test('the same need said more exactly is counted on the request the team has', async () => {
  const earlier = 'e0000001-0000-4000-8000-000000000458';
  await withFakeDb((sql) => {
    if (isLooser(sql)) return { rows: [{ looser_request_id: earlier }] };
    if (/UPDATE property_leads/.test(sql) && /RETURNING category/.test(sql)) return { rowCount: 1, rows: [{ category: 'rent', preferred_area: 'Nakawa', budget: '100000', asked_times: 2 }] };
    return null;
  }, async (calls) => {
    route.createNoMatchLead({ userPhone: '256700000458', searchType: 'rent', preferredArea: 'Nakawa', notes: 'single room', filters: { maxBudgetUgx: 100000, propertyType: 'single room' } });
    await settle();
    assert.ok(calls.findIndex((c) => isExact(c.sql)) < calls.findIndex((c) => isLooser(c.sql)), 'the exact match is looked for first');
    assert.ok(!calls.some((c) => isNewRequest(c.sql)), 'no second request');
    const lookup = calls.find((c) => isLooser(c.sql));
    assert.deepStrictEqual(lookup.params, ['700000458', 'Nakawa', 'rent', 100000, null, 'single room', '24']);
    // What the earlier request said must be said again; what it left out may be new.
    assert.match(lookup.sql, /OR TRIM\(COALESCE\(pl\.preferred_area, ''\)\) = ''\)/);
    assert.match(lookup.sql, /OR COALESCE\(NULLIF\(pl\.category, ''\), 'any'\) = 'any'\)/);
    assert.match(lookup.sql, /pl\.budget IS NOT DISTINCT FROM \$4::numeric OR pl\.budget IS NULL\)/);
    assert.doesNotMatch(lookup.sql, /TRIM\(\$2\) = ''|\$3 = 'any'|\$4::numeric IS NULL|\$5::text IS NULL|\$6::text IS NULL/, 'leaving out what it said is another request');
    assert.match(lookup.sql, /dl\.id IS NULL OR \(dl\.archived_at IS NULL AND dl\.status IN \('new', 'matched', 'sent_to_agent'\)\)/);
    const desk = calls.find((c) => /UPDATE demand_leads/.test(c.sql) && /SET want/.test(c.sql));
    assert.ok(desk, "the desk's copy is brought up to date");
    assert.match(desk.sql, /WHEN LOWER\(COALESCE\(\$2::text, ''\)\) IN \('rent', 'rental', 'to_rent', 'for_rent'\) THEN 'rent'/, "in the desk's own words");
    assert.deepStrictEqual(desk.params, [earlier, 'rent', 'Nakawa', 2, '100000']);
  });
});

test('a short-stay arrival day is added to the request it is counted on, once', async () => {
  const earlier = 'e0000002-0000-4000-8000-000000000298';
  await withFakeDb((sql) => {
    if (isExact(sql)) return { rows: [{ earlier_request_id: earlier }] };
    if (/UPDATE property_leads/.test(sql) && /asked_times/.test(sql)) return { rowCount: 1, rows: [{ asked_times: 3 }] };
    return null;
  }, async (calls) => {
    route.createNoMatchLead({ userPhone: '256700000298', searchType: 'short_term', preferredArea: 'Freedom city', notes: 'Short stay asked on WhatsApp.', filters: { maxBudgetUgx: 70000, pricePeriod: 'night' }, extraNote: 'Arriving 15th December.' });
    await settle();
    const counted = calls.find((c) => /UPDATE property_leads/.test(c.sql) && /asked_times/.test(c.sql));
    assert.deepStrictEqual(counted.params, [earlier], 'counted as before');
    const note = calls.find((c) => /SET notes = CONCAT_WS/.test(c.sql));
    assert.deepStrictEqual(note.params, [earlier, 'Arriving 15th December.']);
    assert.match(note.sql, /STRPOS\(COALESCE\(notes, ''\), \$2::text\) = 0/, 'once');
    const desk = calls.find((c) => /SET message = CONCAT_WS/.test(c.sql));
    assert.deepStrictEqual(desk.params, [earlier, 'Arriving 15th December.']);
  });
});

// On a real PostgreSQL only (it writes requests): DATABASE_URL must be local.
const LOCAL_DB = /@(?:127\.0\.0\.1|localhost|\[::1\])[:/]/.test(String(process.env.DATABASE_URL || ''));
const RENTER = '256700000458';

after(async () => {
  if (!LOCAL_DB) return;
  await db.query('DELETE FROM demand_leads WHERE phone_key = $1', [RENTER.slice(-9)]).catch(() => null);
  await db.query('DELETE FROM property_leads WHERE phone = $1', [RENTER]).catch(() => null);
  await db.pool.end().catch(() => {});
});

test('on PostgreSQL: the renter and the guest are one request each, filled in as they go', async (t) => {
  if (!LOCAL_DB) return t.skip('needs a local PostgreSQL in DATABASE_URL: this writes requests');
  const rows = async () => (await db.query(
    `SELECT pl.category, pl.preferred_area, pl.budget::bigint AS budget, pl.notes, pl.payload->>'property_type' AS type,
            pl.payload->>'asked_times' AS times, dl.want, dl.area, dl.budget AS desk_budget, dl.message
       FROM property_leads pl LEFT JOIN demand_leads dl ON dl.source_ref = 'property_leads:' || pl.id
      WHERE pl.phone = $1 ORDER BY pl.created_at`, [RENTER])).rows;
  const toDesk = () => db.query(
    `INSERT INTO demand_leads (source, source_ref, phone, phone_key, want, area, budget, message)
     SELECT 'whatsapp', 'property_leads:' || pl.id, pl.phone, RIGHT(pl.phone, 9), CASE WHEN pl.category IN ('rent', 'sale', 'short_term') THEN pl.category ELSE 'any' END,
            NULLIF(INITCAP(TRIM(pl.preferred_area)), ''), NULLIF(pl.budget, 0)::bigint, pl.notes
       FROM property_leads pl WHERE pl.phone = $1 ON CONFLICT (source_ref) DO NOTHING`, [RENTER]);
  const clear = async () => {
    await db.query('DELETE FROM demand_leads WHERE phone_key = $1', [RENTER.slice(-9)]);
    await db.query('DELETE FROM property_leads WHERE phone = $1', [RENTER]);
  };
  const ask = async (lead) => { route.createNoMatchLead({ userPhone: RENTER, ...lead }); await settle(200); };

  await clear();
  await ask({ searchType: 'any', preferredArea: 'Nakawa', notes: 'no i want it in a budget of 100k', filters: { maxBudgetUgx: 100000 } });
  await toDesk();
  await ask({ searchType: 'rent', preferredArea: 'Nakawa', notes: 'single room 100k', filters: { maxBudgetUgx: 100000, propertyType: 'single room' } });
  let found = await rows();
  assert.strictEqual(found.length, 1, 'one request');
  assert.deepStrictEqual([found[0].category, found[0].type, found[0].times, found[0].want, found[0].area], ['rent', 'single room', '2', 'rent', 'Nakawa']);

  await clear();
  await ask({ searchType: 'short_term', preferredArea: '', notes: 'Short stay asked on WhatsApp.', filters: { pricePeriod: 'night' } });
  await toDesk();
  await ask({ searchType: 'short_term', preferredArea: '', notes: 'Short stay asked on WhatsApp.', filters: { maxBudgetUgx: 70000, pricePeriod: 'night' } });
  await ask({ searchType: 'short_term', preferredArea: 'Freedom city', notes: 'Short stay asked on WhatsApp.', filters: { maxBudgetUgx: 70000, pricePeriod: 'night' } });
  for (let i = 0; i < 2; i += 1) {
    await ask({ searchType: 'short_term', preferredArea: 'Freedom city', notes: 'x', filters: { maxBudgetUgx: 70000, pricePeriod: 'night' }, extraNote: 'Arriving 15th December.' });
  }
  found = await rows();
  assert.strictEqual(found.length, 1, 'one request for the whole conversation');
  assert.deepStrictEqual([found[0].preferred_area, String(found[0].budget), found[0].want, found[0].area, String(found[0].desk_budget)], ['Freedom city', '70000', 'short_term', 'Freedom City', '70000']);
  assert.strictEqual(found[0].notes, 'Short stay asked on WhatsApp. Arriving 15th December.', 'the date once');
  assert.strictEqual(found[0].message, 'Short stay asked on WhatsApp. Arriving 15th December.');

  // Saying less than before is another request, as it has been since 1 Dec.
  await ask({ searchType: 'short_term', preferredArea: '', notes: 'y', filters: { pricePeriod: 'night' } });
  assert.strictEqual((await rows()).length, 2);
});

// --------------------------------------------------------- Agent 007

test("a description still waiting for its photos is kept when another property comes with a photo of its own", () => {
  const kira = 'Kira brand new house 5 bedrooms 4 bathrooms asking 1.6b';
  const buwaate = 'Buwaate mansion 6 bedrooms on 25 decimals asking 2.5b';
  const kyanja = 'A block of 20 apartments in kyanja asking 3b';
  const data = {
    pending_property_caption: kira,
    pending_caption_sender_ms: 1000,
    pending_property_queue: [{ caption: buwaate, inboundMessageId: 'wamid.b', storedAt: new Date().toISOString(), senderMs: 2000, media: [] }]
  };
  route.releaseEmployeePendingCaption(data, { before: kira, caption: kyanja });
  const waiting = [data.pending_property_caption, ...(data.pending_property_queue || []).map((entry) => entry.caption)];
  assert.ok(waiting.includes(kira), 'the Kira house is still waiting');
  assert.ok(waiting.includes(buwaate), 'and so is Buwaate');
  assert.strictEqual(route.employeeWaitingCaptionCount(data), 2);
  assert.strictEqual(route.employeeHoldReason({ data, ownCaption: false }), 'several_waiting', 'the photos that follow are held and asked about, not guessed');

  // The same property with its photo is done with, as before.
  const same = {
    pending_property_caption: kira,
    pending_caption_sender_ms: 1000,
    pending_property_queue: [{ caption: buwaate, inboundMessageId: 'wamid.b', storedAt: new Date().toISOString(), senderMs: 2000, media: [] }]
  };
  route.releaseEmployeePendingCaption(same, { before: kira, caption: 'Kira brand new house, 1.6b, photos' });
  assert.strictEqual(same.pending_property_caption, buwaate);
  assert.strictEqual(route.employeeWaitingCaptionCount(same), 1);

  // A description waiting on its own is released as before: the photos after a
  // captioned photo are that property's, and are not held for the other one.
  const alone = { pending_property_caption: kira, pending_caption_sender_ms: 1000 };
  route.releaseEmployeePendingCaption(alone, { before: kira, caption: kyanja });
  assert.strictEqual(alone.pending_property_caption, undefined);
  assert.strictEqual(route.employeeWaitingCaptionCount(alone), 0);
});

// --------------------------------------------------------------- the logs

test('the call lists, the Featured rotation and the Owes us money page ask Postgres what it can answer', () => {
  const topUp = read('services/callListTopUp.js');
  assert.match(topUp, /JOIN users u ON u\.id::text = cs\.user_id/);
  assert.doesNotMatch(topUp, /JOIN users u ON u\.id = cs\.user_id/);
  const day = read('services/callingDay.js');
  assert.match(day, /LEFT JOIN commission_staff cs ON cs\.user_id = u\.id::text/);
  const rotation = read('services/featuredRotationService.js');
  assert.strictEqual((rotation.match(/featuredPinProtectedSql\(''\)/g) || []).length, 2);
  const owes = read('services/owesMoneyPage.js');
  assert.strictEqual((owes.match(/p\.extra_fields->>'source_platform' AS source_platform/g) || []).length, 2);
  assert.doesNotMatch(owes, /p\.source_platform,/);
});

// ------------------------------------------------------------ found online

test('the terms say makaug finds adverts across the web like a search engine, and is not responsible for them', () => {
  const app = read('assets/makaug-app.js');
  const terms = app.slice(app.indexOf('  terms: `'), app.indexOf('10. Governing Law'));
  assert.match(terms, /Last updated: 8 December 2026/);
  assert.match(terms, /makaug\.com is a property marketplace and a property search engine\./);
  assert.match(terms, /Like other search engines, makaug\.com also uses automated software to find property adverts/);
  assert.match(terms, /4\. Found-online Results \(Search Results from Across the Web\)/);
  assert.match(terms, /A found-online result is a search result, not a makaug\.com listing\./);
  assert.match(terms, /makaug\.com is not responsible for any found-online advert/);
  assert.match(terms, /Never pay a deposit, viewing fee, booking fee, or any other money before you have seen the property in person/);
  assert.match(terms, /Listing a property on makaug\.com is a paid service\./);
  assert.doesNotMatch(terms, /Listing may be offered free/);
  assert.doesNotMatch(terms, /Google/, 'no other company named');
  // The property page of a found-online listing says it, and links to the terms.
  assert.match(app, /data-found-online-search-engine="1">\$\{translateListingLabel\("makaug's search finds property adverts published across the web and social media, the way a search engine does/);
  // The built bundle the site serves carries the same.
  const built = read('assets/build/makaug-app.min.js');
  assert.match(built, /a property marketplace and a property search engine/);
  assert.match(built, /data-found-online-search-engine/);
  // The page search engines read.
  const sanitizer = read('services/publicHtmlSanitizer.js');
  assert.match(sanitizer, /Found-online results \(search results from across the web\)/);
  assert.match(sanitizer, /makaug is not responsible for any found-online advert/);
  // A found-online stay, and WhatsApp.
  assert.match(read('assets/short-term-options.js'), /This stay was found online by makaug\\'s search, the way a search engine finds pages\./);
  const cards = read('services/whatsappPropertyCardService.js');
  assert.match(cards, /🌐 \*Found online\* · found across the web by our search, not posted or checked by us/);
  assert.match(cards, /🌐 Found online by our search · not posted or checked by us/);
});
