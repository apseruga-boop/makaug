'use strict';

/**
 * The WhatsApp chats of the evening of 8 Dec 2026, and what they taught.
 *
 * - A new agent said "Hlo hw a u". His welcome, a second payment message (a
 *   link the team had sent him, waiting for his hello as the welcome was) and
 *   the customer menu, "Good afternoon, kagazi", went in 25 seconds. Then two
 *   voice notes in Luganda about a flat he had to let were heard as Swahili:
 *   the chat was switched to Swahili on the word "nyumba", the first was
 *   searched as a renter's request, and "I don't know swaili" got Swahili back.
 * - A student abroad asked for "a private one-bedroom house near KIU, not a
 *   hostel", "USD 50–70 per month", and whether we could reserve one remotely.
 *   She was answered about student rooms near "Kiu Teaching hospital", the
 *   budget went to the lead desk as "up to UGX 190,000" (USD 50 at 3,800), the
 *   reservation was not answered, and she was told to try 5 miles in a
 *   district with nothing listed.
 * - Arthur: the 83 Kololo listings migration 285 moved that are not live go
 *   back to where they were; the live ones stay on Kololo.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';
process.env.LEAD_DESK_QUIET_HOURS = 'off';

const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const leadService = require('../services/leadService');
leadService.createLead = async () => ({ id: 'crm-lead' });

const db = require('../config/database');
const route = require('../routes/whatsapp').__test;
const landmarks = require('../services/landmarkService');
const personThread = require('../services/whatsappPersonThreadService');
const leadDesk = require('../services/leadDeskService');
const bridge = require('../services/whatsappWebBridgeService');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const AGENT = { id: 'a-1208', full_name: 'Okello Test Vincent', greeting_name: 'Vincent', status: 'approved', phone: '+256700001908', whatsapp: '+256700001908', makaug_agent_number: 'MKA-AG-0000001' };

/** processMessage against a made-up database; `agent` answers the approved-agent lookup. */
async function say(text, { phone, agent = null, language = 'en', step = 'main_menu', sessionData = {}, queue = () => [] } = {}) {
  const sql = [];
  const query = async (statement, params = []) => {
    const s = String(statement);
    sql.push({ s, params });
    if (/FROM agents/.test(s) && /status = 'approved'/.test(s)) return { rows: agent ? [agent] : [] };
    if (/FROM outbound_message_queue/.test(s) && /agent_welcome/.test(s)) return { rows: queue(s) };
    return { rows: [], rowCount: 0 };
  };
  const saved = { query: db.query, getClient: db.getClient };
  db.query = query;
  db.getClient = async () => ({ query, release() {} });
  try {
    const session = { phone, current_step: step, session_data: { ...sessionData }, listing_draft: {}, language, last_message_at: new Date(Date.now() - 40000).toISOString() };
    const res = await route.processMessage(phone, text, null, null, { session, language, waMessageId: `wamid.e1208-${Math.random()}` });
    for (let k = 0; k < 5; k += 1) await new Promise((resolve) => setImmediate(resolve));
    return { ...res, sql };
  } finally {
    db.query = saved.query;
    db.getClient = saved.getClient;
  }
}

// ------------------------------------------------------------- language

const HEARD_1 = 'Kunga naakasifindise kakwera namba nos, nawenda ngundi nyumba kanjinoye naye wadwe intinda chambogo road, and two bedroom na toilet, so ya apartment nyumba zo za wansi ya 1.2';
const HEARD_2 = "Soko yegerina ye, ebanga zawa 1000 twala fine. It's fine. Yeah, 1.2. Njokanganga ya millione, ebayina toilet e mumba. Kekera kakati byeviyo omuganda wange.";

test('a voice note heard as half-words with "nyumba" in them does not move the chat into Swahili', () => {
  for (const heard of [HEARD_1, HEARD_2]) {
    assert.strictEqual(route.clearVoiceLanguage(heard), '', 'nothing in it says which language');
    const detected = route.resolveVoiceDetectedLanguage({ text: heard, language: 'sw' }, heard, 'en');
    assert.strictEqual(detected.source, 'session', 'the transcriber saying Swahili is not enough');
    assert.strictEqual(route.shouldAdoptDetectedLanguage({ sessionLang: 'en', sessionStep: 'main_menu', detectedLanguage: detected }), false);
  }
});

test('a voice note that is clearly Swahili, Luganda or English still sets the language', () => {
  const sw = 'Habari, natafuta nyumba ya vyumba viwili ya kupangisha Ntinda, bei ya laki tano kwa mwezi';
  const lg = 'Nnoonya ennyumba ey’okupangisa e Ntinda, ebisenge bibiri, ssente buli mwezi';
  assert.strictEqual(route.clearVoiceLanguage(sw), 'sw');
  assert.strictEqual(route.clearVoiceLanguage(lg), 'lg');
  assert.strictEqual(route.clearVoiceLanguage("Hello, I'm looking for a two bedroom house to rent in Ntinda for my family"), 'en');
  const detected = route.resolveVoiceDetectedLanguage({ text: sw }, sw, 'en');
  assert.deepStrictEqual([detected.code, detected.clear], ['sw', true]);
  assert.strictEqual(route.shouldAdoptDetectedLanguage({ sessionLang: 'en', sessionStep: 'search_area', detectedLanguage: detected }), true);
});

test('a language a voice note chose gives way to the next typed message, wherever they are in the chat', () => {
  const typedEnglish = { code: 'en', confidence: 0.96, source: 'heuristic' };
  assert.strictEqual(route.shouldAdoptDetectedLanguage({ sessionLang: 'sw', sessionStep: 'search_area', detectedLanguage: typedEnglish, languageFromVoice: true }), true);
  assert.strictEqual(route.shouldAdoptDetectedLanguage({ sessionLang: 'sw', sessionStep: 'search_area', detectedLanguage: typedEnglish, languageFromVoice: false }), false, 'a language they chose by typing is kept as before');
});

test('"I don\'t know swaili", "English please", "I can\'t speak Luganda" ask for English; "speak Luganda" still asks for Luganda', () => {
  for (const said of ["I don't know swaili", 'I dont understand Swahili', 'english please', 'pls in English', "I can't speak Luganda", 'no swahili', 'not in Swahili please']) {
    assert.strictEqual(route.parseLanguageChange(said), 'en', said);
  }
  assert.strictEqual(route.parseLanguageChange('speak luganda'), 'lg');
  assert.strictEqual(route.parseLanguageChange('Luganda'), 'lg');
  assert.strictEqual(route.parseLanguageChange("I don't understand", { sessionLang: 'sw' }), 'en', 'in a chat that is not in English');
  assert.strictEqual(route.parseLanguageChange("I don't understand", { sessionLang: 'en' }), '', 'in English it is about something else');
  assert.strictEqual(route.parseLanguageChange('I want a house in Kira'), '');
});

test('"I don\'t know swaili" from the agent: sorry, in English, and his own menu, not the customer one', async () => {
  const res = await say("I don't know swaili", { phone: '256700001908', agent: AGENT, language: 'sw' });
  assert.match(res.message, /^Sorry about that\. I'll write in English from now on\./);
  assert.match(res.message, /Post a property/);
  assert.doesNotMatch(res.message, /Orodhesha|Tafuta|Search for a property|Find an agent/);
  assert.ok(res.sql.some(({ s, params }) => /UPDATE whatsapp_sessions/i.test(s) && params.includes('en')) || res.sql.some(({ s }) => /language/.test(s)), 'the chat is put into English');
});

test('a customer who does not read Swahili is answered in English, with a sorry and the menu', async () => {
  const res = await say("I don't understand Swahili", { phone: '256700002771', language: 'sw' });
  assert.match(res.message, /^Sorry about that\. I'll write in English from now on\./);
  assert.match(res.message, /What can I help you with\?/);
  assert.doesNotMatch(res.message, /Chagua/);
});

// ------------------------------------------------------------- the agent's hello

test('"Hlo hw a u" is a hello, and the how-are-you is answered', () => {
  for (const said of ['Hlo hw a u', 'Hello, how are you?', 'hello how r u', 'hi how is it going', 'Good morning boss']) {
    assert.ok(route.AGENT_GREETING.test(said), said);
  }
  for (const said of ['Hey, I have a house', 'hello I want to post', 'How are you']) {
    assert.ok(!route.AGENT_GREETING.test(said), said);
  }
  assert.match(route.agentWelcomeArrivingReply(AGENT, { askedHowWeAre: true }), /Hello Vincent! I'm well, thank you, and welcome to makaug!/);
  assert.match(route.agentWelcomeArrivingReply(AGENT), /Hello Vincent, and welcome to makaug!/);
});

test('an approved agent\'s hello right after his welcome went: pointed at it, never the customer menu', async (t) => {
  // By day: after 22:00 in Kampala a welcome waits for the morning, and the reply says so.
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-08T15:00:00Z') });
  const res = await say('Hlo hw a u', { phone: '256700003908', agent: { ...AGENT, phone: '+256700003908', whatsapp: '+256700003908' }, queue: () => [{ '?column?': 1 }] });
  assert.match(res.message, /I'm well, thank you, and welcome to makaug! Your welcome is in the messages here/);
  assert.doesNotMatch(res.message, /List my property|Search for a property|Good afternoon/);
  const welcomeCheck = res.sql.find(({ s }) => /agent_welcome/.test(s));
  assert.ok(welcomeCheck && /status = 'sent' AND COALESCE\(sent_at, updated_at\) >= NOW\(\) - INTERVAL '10 minutes'/.test(welcomeCheck.s), 'a welcome that went a moment ago counts');
});

test('an approved agent\'s hello with no welcome waiting gets the agent menu', async () => {
  const res = await say('Hello, how are you?', { phone: '256700004908', agent: { ...AGENT, phone: '+256700004908', whatsapp: '+256700004908' } });
  assert.match(res.message, /👋 Hello Vincent! I'm well, thank you\./);
  assert.match(res.message, /Post a property/);
  assert.doesNotMatch(res.message, /List my property|Search for a property/);
});

test('a name WhatsApp shows in small letters is greeted with a capital', () => {
  assert.strictEqual(route.firstNameFromSessionData({ contact_name: 'kagazi' }), 'Kagazi');
  assert.strictEqual(route.firstNameFromSessionData({ contact_name: 'DeLuca Ann' }), 'DeLuca');
});

// ------------------------------------------------------------- the agent's voice notes

test('an approved agent\'s voice note goes to a person with what was heard, and he is told so in English', async () => {
  const notes = [];
  const original = leadDesk.holdOrSendToTeam;
  leadDesk.holdOrSendToTeam = async (_db, note) => { notes.push(note); return { sent: true }; };
  const savedQuery = db.query;
  db.query = async (s) => {
    if (/FROM agents/.test(String(s)) && /status = 'approved'/.test(String(s))) return { rows: [{ ...AGENT, phone: '+256700005908', whatsapp: '+256700005908' }] };
    return { rows: [], rowCount: 0 };
  };
  process.env.WHATSAPP_PERSON_NOTE_QUIET_SECONDS = '0';
  try {
    const res = await route.handleEmployeeWhatsappIntake({
      phone: '256700005908',
      body: HEARD_1,
      mediaUrl: 'https://media.example.invalid/voice.ogg',
      runtime: { mediaType: 'audio/ogg; codecs=opus', provider: 'web_bridge' },
      inboundMessageId: 'wamid.voice-1',
      session: { phone: '256700005908', current_step: 'main_menu', session_data: {} }
    });
    assert.strictEqual(res.handled, true);
    assert.strictEqual(res.message, route.agentVoiceNoteReply());
    assert.match(res.message, /a person will listen to it and reply here/);
    assert.doesNotMatch(res.message, /Tafuta|Umesema|Which area/);
  } finally {
    db.query = savedQuery;
    leadDesk.holdOrSendToTeam = original;
  }
  const note = personThread.teamNote({ name: AGENT.full_name, phone: '256700005908', lines: [HEARD_1], voice: true });
  assert.match(note, /🎙️ \*Okello Test Vincent sent a voice note\*/);
  assert.match(note, /number ending 908/);
  assert.match(note, /What the assistant heard \(it may be wrong\):/);
  assert.match(note, /It may be a property to post\./);
  assert.doesNotMatch(note, /It is not a property/);
  assert.doesNotMatch(note, /256700005908/, 'the number is not written out');
});

// ------------------------------------------------------------- one payment message

test('the welcome\'s payment message goes, and a payment link waiting beside it is closed, its people told of the one that went', async () => {
  const calls = [];
  const savedQuery = db.query;
  db.query = async (statement, params = []) => {
    const s = String(statement);
    calls.push({ s, params });
    if (/GROUP BY 1/.test(s) && /HAVING COUNT\(\*\) >= 2/.test(s) && /message_kind/.test(s) && Array.isArray(params[1])) {
      return { rows: [{ tail: '700006908', ids: ['welcome-plan', 'staff-link'], tells: [['447000000202'], ['256700000189', '447000000202']] }] };
    }
    if (/SET status = 'failed'/.test(s)) return { rows: [{ id: 'staff-link' }], rowCount: 1 };
    return { rows: [], rowCount: 1 };
  };
  try {
    const closed = await bridge.oneWaitingPaymentMessage();
    assert.strictEqual(closed, 1);
  } finally {
    db.query = savedQuery;
  }
  const pick = calls.find(({ s }) => /HAVING COUNT/.test(s));
  assert.deepStrictEqual(pick.params[1], ['agent_fee_link_on_approval', 'agent_pay_link_staff_sent']);
  assert.match(pick.s, /ORDER BY \(metadata->>'message_kind' = 'agent_fee_link_on_approval'\) DESC, created_at ASC/, 'the welcome\'s own first');
  assert.match(pick.s, /EXISTS/, 'only once they can be written to');
  const closedCall = calls.find(({ s }) => /SET status = 'failed'/.test(s));
  assert.deepStrictEqual(closedCall.params, [['staff-link'], 'welcome-plan']);
  assert.match(closedCall.s, /one_payment_message/);
  const told = calls.find(({ s }) => /tell_when_sent/.test(s) && /UPDATE/.test(s));
  assert.deepStrictEqual(JSON.parse(told.params[1]).sort(), ['256700000189', '447000000202']);
  assert.match(read('services/whatsappWebBridgeService.js'), /await combineWaitingLiveNotices\(\);\n(?:  await [^\n]+\n)?  await oneWaitingPaymentMessage\(\);/, 'swept before every claim');
});

// ------------------------------------------------------------- the student abroad

const STUDENT = "I am a Somali student joining KIU Western Campus in January 2027.\n\nI am looking for a private one-bedroom house near KIU, not a hostel.\n\nMy budget is USD 50–70 per month, within 5–10 minutes walking distance from the university.\n\nI am currently in Somalia. Can you help me find and reserve a house remotely?\n\nPlease send photos, videos, location and rental prices.\n\nThank you.";

test('a student who wants a house, not a hostel, is looking for a home to rent; the dollars are a range at the day\'s rate', () => {
  const filters = route.extractNaturalSearchFilters(STUDENT, {}, 'any', {});
  assert.strictEqual(filters.searchType, 'rent');
  assert.strictEqual(filters.propertyType, 'house');
  assert.strictEqual(filters.bedsMin, 1);
  const rate = require('../services/fxRateService').usdToUgxRate();
  assert.strictEqual(filters.maxBudgetUgx, Math.round(70 * rate), 'the top of the range, not USD 50');
  assert.strictEqual(filters.minBudgetUgx, Math.round(50 * rate));
  assert.strictEqual(filters.budgetSaid, 'USD 50–70');
  assert.strictEqual(route.extractNaturalSearchFilters('hostel near KIU', {}, 'any', {}).searchType, 'student', 'a hostel is still a student room');
  assert.strictEqual(route.extractNaturalSearchFilters('50-70 USD a month for a room', {}, 'any', {}).budgetSaid, 'USD 50–70');
  assert.strictEqual(route.extractNaturalSearchFilters('3-4 bedroom house in Najjera', {}, 'any', {}).maxBudgetUgx, 0, 'counts are not money');
  assert.match(route.whatsappBudgetFxNote({ convertedFromUsd: true, fxRate: 4303.62 }), /1 USD = about 4,304 UGX/);
});

test('"near KIU" from somebody at KIU Western Campus is measured from that campus in Ishaka; KIU on its own is Kansanga', () => {
  const near = landmarks.parseProximityQuery(STUDENT);
  assert.strictEqual(near.target, 'kiu western campus');
  const western = landmarks.resolveProximityCenter(near.target);
  assert.strictEqual(western.name, 'KIU Western Campus (Ishaka)');
  assert.ok(western.lat < 0 && western.lng < 31, 'in the west, not Kampala');
  const main = landmarks.resolveProximityCenter(landmarks.parseProximityQuery('single room near KIU').target);
  assert.strictEqual(main.name, 'KIU (Kansanga)');
  assert.ok(main.lat > 0.2 && main.lng > 32.5, 'Kansanga, Kampala');
});

test('reserving from abroad is answered plainly; a short stay booked through its host is not this', () => {
  assert.ok(route.asksToReserveFromAway(STUDENT));
  assert.ok(route.asksToReserveFromAway('Can I book a flat before I arrive in Kampala?'));
  assert.ok(!route.asksToReserveFromAway('Can I book the studio for 3 nights from abroad?'));
  assert.ok(!route.asksToReserveFromAway('2 bedroom house in Kira under 1m'));
  assert.match(route.REMOTE_RESERVATION_LINE, /We don't hold houses or take any payment\. Please don't send money until someone you trust has seen the house/);
  assert.match(read('routes/whatsapp.js'), /asksToReserveFromAway\(effectiveBody\) && !message\.includes\(REMOTE_RESERVATION_LINE\)/);
});

test('nothing anywhere around the campus: no "try 5 miles"; the team has the request', async () => {
  const savedQuery = db.query;
  db.query = async () => ({ rows: [], rowCount: 0 });
  try {
    const reply = await route.formatNoMatchOrFallbackReply({
      lang: 'en',
      userPhone: '256700006667',
      searchType: 'rent',
      area: 'KIU Western Campus (Ishaka)',
      queryText: STUDENT,
      notes: STUDENT,
      filters: { searchType: 'rent', proximity: { radiusMiles: 2, center: { lat: -0.53764, lng: 30.14448 }, label: 'KIU Western Campus (Ishaka)' } }
    });
    assert.match(reply, /Nothing there yet/);
    assert.match(reply, /I don't have rental listings near \*KIU Western Campus \(Ishaka\)\* yet, or anywhere around it\. I've saved your request, and the team will tell you here when one comes up\./);
    assert.doesNotMatch(reply, /Try a wider distance|Kiu Teaching hospital/);
  } finally {
    db.query = savedQuery;
  }
});

test('the lead desk shows the dollars beside the shillings', () => {
  const line = leadDesk.__test && leadDesk.__test.leadLine
    ? leadDesk.__test.leadLine({ phone: '…667', want: 'rent', area: 'KIU Western Campus (Ishaka)', budget: 301253, source: 'whatsapp', message: STUDENT, metadata: { budget_said: 'USD 50–70' } })
    : null;
  if (line) assert.match(line, /up to UGX 301,253 \(USD 50–70\)/);
  assert.match(read('services/leadDeskService.js'), /jsonb_strip_nulls\(jsonb_build_object\('budget_said', pl\.payload->'budget_said'\)\)/, 'carried from the WhatsApp request to the desk');
  assert.match(read('routes/whatsapp.js'), /\{ budget_said: normalizeInput\(filters\.budgetSaid\) \}/);
});

// ------------------------------------------------------------- Kololo, the ones that are not live

test('migration 286 puts back only the Kololo pins of listings that are not live', () => {
  const migration = read('db/migrations/286_kololo_pins_not_live_back.sql');
  assert.match(migration, /IS DISTINCT FROM 'UG'/);
  assert.match(migration, /ROUND\(p\.latitude::numeric, 3\) = 0\.33/);
  assert.match(migration, /IN \('approved', 'live', 'published'\)/);
  assert.match(migration, /SET rolled_back_at = v_at/);
});

const LOCAL_DB = /@(?:127\.0\.0\.1|localhost|\[::1\])[:/]/.test(String(process.env.DATABASE_URL || ''));

after(async () => {
  if (!LOCAL_DB) return;
  await db.query('DROP SCHEMA IF EXISTS t286 CASCADE').catch(() => null);
  await db.pool.end().catch(() => {});
});

test('on PostgreSQL: 285 moves them, 286 puts the ones that are not live back, and the 285 rollback leaves those alone', async (t) => {
  if (!LOCAL_DB) return t.skip('needs a local PostgreSQL in DATABASE_URL');
  const m285 = read('db/migrations/285_kololo_map_pins.sql');
  const m286 = read('db/migrations/286_kololo_pins_not_live_back.sql');
  const rollback = read('scripts/rollback-285-kololo-map-pins.sql');
  await db.query('DROP SCHEMA IF EXISTS t286 CASCADE');
  await db.query('CREATE SCHEMA t286');
  const client = await db.pool.connect();
  try {
    await client.query('SET search_path TO t286');
    await client.query("CREATE TABLE properties (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, area text, status text, sold_at timestamptz, latitude numeric, longitude numeric, extra_fields jsonb NOT NULL DEFAULT '{}'::jsonb, updated_at timestamptz)");
    await client.query(`INSERT INTO properties (title, area, status, sold_at, latitude, longitude) VALUES
      ('live', 'Kololo', 'approved', NULL, 0.356, 32.612),
      ('rejected', 'Kololo', 'rejected', NULL, 0.356, 32.612),
      ('hidden', 'Kololo', 'hidden', NULL, 0.3561, 32.6119),
      ('sold yesterday', 'Kololo', 'sold', NOW() - INTERVAL '1 day', 0.356, 32.612),
      ('moved since', 'Kololo', 'rejected', NULL, 0.356, 32.612),
      ('own pin', 'Kololo', 'rejected', NULL, 0.3273, 32.5949)`);
    const run = async (sql, country = 'UG') => {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.country_code', $1, true)", [country]);
      await client.query(sql);
      await client.query('COMMIT');
    };
    const where = async () => Object.fromEntries((await client.query('SELECT title, latitude::text AS lat, longitude::text AS lng FROM properties')).rows
      .map((row) => [row.title, `${Number(row.lat)},${Number(row.lng)}`]));
    await run(m285);
    await client.query("UPDATE properties SET latitude = 0.3301, longitude = 32.5901 WHERE title = 'moved since'");
    await run(m286, 'ZA');
    assert.strictEqual((await where()).rejected, '0.33,32.595', 'not outside Uganda');
    await run(m286);
    const pins = await where();
    assert.strictEqual(pins.live, '0.33,32.595', 'a live listing stays on Kololo hill');
    assert.strictEqual(pins['sold yesterday'], '0.33,32.595', 'sold this week is still on the site');
    assert.strictEqual(pins.rejected, '0.356,32.612', 'back where it was');
    assert.strictEqual(pins.hidden, '0.3561,32.6119', 'back on its own old pin');
    assert.strictEqual(pins['moved since'], '0.3301,32.5901', 'moved by somebody since: left alone');
    assert.strictEqual(pins['own pin'], '0.3273,32.5949');
    const notes = (await client.query("SELECT title FROM properties WHERE extra_fields ? 'map_pin_corrected_reason' ORDER BY title")).rows.map((row) => row.title);
    assert.deepStrictEqual(notes, ['live', 'moved since', 'sold yesterday'], 'the notes go with the move back');
    assert.strictEqual((await client.query('SELECT COUNT(*)::int AS n FROM migration_285_kololo_map_pins_backup WHERE rolled_back_at IS NOT NULL')).rows[0].n, 2);
    await run(rollback);
    const after285 = await where();
    assert.strictEqual(after285.rejected, '0.356,32.612', 'the rollback does not touch what 286 put back');
    assert.strictEqual(after285.live, '0.356,32.612', 'the rollback still undoes the rest');
  } finally {
    await client.query('RESET search_path').catch(() => null);
    client.release();
  }
});
