'use strict';

/**
 * 11 Dec 2026, the day's chats, reviewed at lunchtime.
 *
 * 1. A lister pressed the website's "list my property" button with his plots in
 *    Sekiwunga (50x100 ft, 85M), a listing left half-done from the day before.
 *    He was asked "carry on or start again?"; his title, typed a few minutes
 *    after "Give it a short title", got the same question twice; "CARRY ON"
 *    started him again from the menu; "what if i hv a video" got the photo list
 *    again; "can we start afresh" got "carry on?"; and the name to show on the
 *    listing, "IGUANA REALTORS", was taken as a search for agents, twice.
 * 2. An agent sent two plots, photos first, then the words. "Wakiso land-title
 *    50x100ft on road 45m" went live as a plot "in Land-title", and the four
 *    photos of his Masanafu plot, sent two minutes after it was saved, went onto
 *    it; the Masanafu words that followed 46 seconds later were asked for photos.
 * 3. A new agent asked "Is 50k for every advert, daily, weekly or monthly?" and
 *    was told it had been passed on; it waited four hours.
 *
 * No name or number here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../config/database');
const route = require('../routes/whatsapp');
const t = route.__test;

const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');

// ------------------------------------------------------------ the listing questions

test('an answer to the question just asked is that answer, even after a pause', () => {
  const tenMinutesAgo = { last_message_at: new Date(Date.now() - 10 * 60 * 1000).toISOString() };
  const twoHoursAgo = { last_message_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString() };
  assert.ok(t.answeredWithinTheHour('title', 'SEKIWUNGA,NEAR CROWN BEVERAGES 50X100FT PLOTS AT 85M', tenMinutesAgo));
  assert.ok(t.answeredWithinTheHour('title', '50x100ft plot for sale in sekiwunga', tenMinutesAgo));
  assert.ok(t.answeredWithinTheHour('ask_public_name', 'IGUANA REALTORS', tenMinutesAgo));
  assert.ok(t.answeredWithinTheHour('description', 'Titled plot, 2 minutes from the tarmac', tenMinutesAgo));
  assert.ok(t.isActionableStepReply('ask_contact_value', '0700 000 111'));
  // A question, a request for a person, or MENU is not an answer; nor are
  // words typed hours later, which may be something new (30 Nov 2026).
  assert.ok(!t.answeredWithinTheHour('title', 'what if i hv a video', tenMinutesAgo));
  assert.ok(!t.answeredWithinTheHour('title', 'Can I send photos first?', tenMinutesAgo));
  assert.ok(!t.answeredWithinTheHour('ask_public_name', 'I want to talk to a person', tenMinutesAgo));
  assert.ok(!t.answeredWithinTheHour('title', 'MENU', tenMinutesAgo));
  assert.ok(!t.answeredWithinTheHour('title', '50x100ft plot for sale in sekiwunga', twoHoursAgo));
  assert.ok(!t.answeredWithinTheHour('price', '85m', tenMinutesAgo), 'steps with their own reading keep it');
  assert.match(source, /let actionableStepReply = isActionableStepReply\(step, cleanBody\) \|\| answeredWithinTheHour\(step, cleanBody, session\);/);
});

test('the name to show on a listing is never a search for agents', () => {
  // The switch to another flow needs the reply not to be an answer to the step.
  assert.match(source, /const canSwitchFlow = globalRoute\n\s+&& step !== 'main_menu'\n\s+&& !actionableStepReply/);
});

test('"CARRY ON" carries on, and "can we start afresh" starts again', () => {
  for (const said of ['CARRY ON', 'carry on', 'Continue', 'yes carry on', 'go on', 'carry on please']) assert.ok(t.LISTING_CARRY_ON.test(said), said);
  for (const said of ['Sekiwunga plot', 'new request', 'no']) assert.ok(!t.LISTING_CARRY_ON.test(said), said);
  for (const said of ['can we start afresh', 'start again', 'Start over', 'afresh', "let's start afresh", 'I want to start again please']) assert.ok(t.LISTING_START_AGAIN.test(said), said);
  for (const said of ['start a business', 'Kira start', 'the plot is on the start of the road']) assert.ok(!t.LISTING_START_AGAIN.test(said), said);
  assert.match(source, /\} else if \(isAffirmativeReply\(cleanBody\) \|\| compactUpper === 'CONTINUE' \|\| LISTING_CARRY_ON\.test\(normalizeInput\(cleanBody\)\)\) \{/);
  assert.match(source, /if \(LISTING_START_AGAIN\.test\(normalizeInput\(cleanBody\)\) && !\['greeting', 'main_menu', 'choose_language'\]\.includes\(step\) && !mediaUrl\) \{\n\s+await dropListingDraft\(phone\);/);
});

test('the website\'s list-my-property button starts a listing at any step', () => {
  const pressed = 'Hi makaug, I would like to list a property for sale on makaug.com. The property is called SEKIWUNGA,NEAR CROWN BEVERAGES 50X 1OOFT PLOTS AT 85 MILLION. Please guide me through the WhatsApp listing process.';
  assert.ok(t.parseWebsiteListingRequest(pressed));
  assert.match(source, /const explicitListingStart = \(listingStartSteps\.includes\(step\) \|\| websiteListingButton\)/);
});

test('a question about a video is answered, honestly', () => {
  assert.match(source, /if \(\/\\b\(\?:videos\?\|clips\?\)\\b\/i\.test\(cleanBody\) && resolveLangCode\(lang\) === 'en'\) \{\n\s+return respond\(`🎥 I can't add a video to the listing from here yet: it needs photos, at least 2\./);
});

// ------------------------------------------------------------ the agent's two plots

test('"Wakiso land-title" names no place: the area is asked for', () => {
  const facts = t.employeePropertyFacts('Wakiso land-title 50x100ft on road 45m negotiating available', {});
  assert.notStrictEqual(facts.locationPatch.area, 'Land-title');
  // Wakiso was given, so only the area is asked for (18 Dec 2026).
  assert.deepStrictEqual(t.employeePropertyMissing(facts), ['which area of Wakiso it is in']);
  assert.strictEqual(t.statedAreaBesideDistrict('Wakiso land-title plot', { district: 'Wakiso' }), '');
  // A place written with a dash is still a place.
  assert.strictEqual(t.statedAreaBesideDistrict('Wakiso Replayville-East plot', { district: 'Wakiso' }), 'Replayville-east');
});

const SAVED = '11111111-2222-4333-8444-555555555555';
const T0 = 1797001637000; // the Wakiso plot saved
const photo = (n) => ({ url: `https://media.makaug.com/test/masanafu-${n}.jpg`, sha256: `sha-masanafu-${n}`, kind: 'image', mimeType: 'image/jpeg' });
const agentSession = () => ({
  whatsapp_agent_self_intake: true,
  agent: { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', full_name: 'Test Agent' },
  current_property_id: SAVED,
  property_media_meta: { [SAVED]: { at: T0 } }
});

function withDb(row, fn) {
  const savedQuery = db.query;
  const savedClient = db.getClient;
  const calls = [];
  const handler = async (sql, params) => {
    calls.push({ sql: String(sql), params });
    if (/SELECT id, area, price, status FROM properties/.test(String(sql))) return { rows: row ? [row] : [] };
    if (/FOR UPDATE/.test(String(sql))) return { rows: row && row.status === 'pending' ? [{ id: SAVED, extra_fields: { media_sha256: ['sha-wakiso-1', 'sha-masanafu-1'], video_urls: [] } }] : [] };
    if (/COUNT\(\*\)::int AS count/.test(String(sql))) return { rows: [{ count: 7, primary_url: 'https://media.makaug.com/test/wakiso-1.jpg' }] };
    return { rows: [], rowCount: 0 };
  };
  db.query = handler;
  db.getClient = async () => ({ query: handler, release: () => {} });
  return Promise.resolve(fn(calls)).finally(() => { db.query = savedQuery; db.getClient = savedClient; });
}

test('photos sent two minutes after a save, then another property\'s words, go with those words', async () => {
  const data = agentSession();
  // Four photos at T0 + 118 s, one album, added to the plot saved at T0.
  [1, 2, 3, 4].forEach((n) => t.noteAgentAddOnMedia(data, { propertyId: SAVED, storedMedia: [photo(n)], senderMs: T0 + 118000 + n * 200 }));
  assert.strictEqual(data.agent_last_addon.media.length, 4);
  data.current_sender_ms = T0 + 164000; // the Masanafu words, 46 s after the photos
  await withDb({ id: SAVED, area: 'Wakiso Town', price: '45000000', status: 'pending' }, async (calls) => {
    const taken = await t.takeBackAgentAddOnPhotos({ data, cleanBody: 'Masanafu plot for sale 30x45ft kinoya zone opposite addy mwasigwa apartment 13m', inboundMessageId: 'w-1' });
    assert.strictEqual(taken, 4);
    const removed = calls.find((c) => /DELETE FROM property_images/.test(c.sql));
    assert.ok(removed, 'the photos come off the plot before');
    assert.deepStrictEqual(removed.params[1], [1, 2, 3, 4].map((n) => photo(n).url));
    const updated = calls.find((c) => /UPDATE properties SET extra_fields/.test(c.sql));
    const extra = JSON.parse(updated.params[1]);
    assert.deepStrictEqual(extra.media_sha256, ['sha-wakiso-1']);
    assert.strictEqual(extra.public_image_count, 7);
  });
  assert.strictEqual(t.employeePendingStoredMedia(data).length, 4, 'they wait with the new words');
  assert.strictEqual(data.agent_last_addon, undefined);
});

test('photos a few seconds after a save are more of it, and stay', async () => {
  const data = agentSession();
  t.noteAgentAddOnMedia(data, { propertyId: SAVED, storedMedia: [photo(1)], senderMs: T0 + 8000 });
  data.current_sender_ms = T0 + 40000;
  await withDb({ id: SAVED, area: 'Wakiso Town', price: '45000000', status: 'pending' }, async (calls) => {
    assert.strictEqual(await t.takeBackAgentAddOnPhotos({ data, cleanBody: 'Masanafu plot for sale 30x45ft 13m' }), 0);
    assert.ok(!calls.some((c) => /DELETE FROM property_images/.test(c.sql)));
  });
});

test('the same property\'s words, words long after, or a property already live, leave the photos where they are', async () => {
  const late = agentSession();
  t.noteAgentAddOnMedia(late, { propertyId: SAVED, storedMedia: [photo(1)], senderMs: T0 + 118000 });
  late.current_sender_ms = T0 + 118000 + 5 * 60 * 1000;
  const same = agentSession();
  t.noteAgentAddOnMedia(same, { propertyId: SAVED, storedMedia: [photo(1)], senderMs: T0 + 118000 });
  same.current_sender_ms = T0 + 150000;
  const live = agentSession();
  t.noteAgentAddOnMedia(live, { propertyId: SAVED, storedMedia: [photo(1)], senderMs: T0 + 118000 });
  live.current_sender_ms = T0 + 150000;
  await withDb({ id: SAVED, area: 'Wakiso Town', price: '45000000', status: 'pending' }, async () => {
    assert.strictEqual(await t.takeBackAgentAddOnPhotos({ data: late, cleanBody: 'Masanafu plot for sale 30x45ft 13m' }), 0);
    assert.strictEqual(await t.takeBackAgentAddOnPhotos({ data: same, cleanBody: 'Wakiso plot 45m, the same one' }), 0);
  });
  await withDb({ id: SAVED, area: 'Wakiso Town', price: '45000000', status: 'approved' }, async () => {
    assert.strictEqual(await t.takeBackAgentAddOnPhotos({ data: live, cleanBody: 'Masanafu plot for sale 30x45ft 13m' }), 0);
  });
  assert.match(source, /if \(!caption\) noteAgentAddOnMedia\(data, \{ propertyId: data\.current_property_id, storedMedia, senderMs: mediaSenderMs \}\);/);
  assert.match(source, /await takeBackAgentAddOnPhotos\(\{ data, cleanBody, inboundMessageId \}\)/);
});

// ------------------------------------------------------------ what the plan costs

test('"Is 50k for every advert, daily, weekly or monthly?" is answered, with the free days', () => {
  const agent = { id: 'a', full_name: 'Test Estates', fee_offer_mode: 'free_period', fee_offer_until: '2026-12-13', fee_offer_at: '2026-12-11T06:31:00Z' };
  const reply = t.agentFeeQuestionReply(agent, 'Is 50k for every advert , daily , weekly or monthly ?');
  assert.match(reply, /^💳 It is UGX 50,000 a month in total, not per advert\. One payment a month covers all the properties you post, short stays included, and makaug takes no commission\./);
  assert.match(reply, /Your plan is free until .*13.*Dec.*, so the first payment is from .*14.*Dec/);
  assert.match(t.agentFeeQuestionReply({}, 'How much is the subscription?'), /UGX 50,000 a month in total/);
  for (const said of ['How much does it cost per month to rent the Kira house?', 'Am engr William from sameblood construction', 'Is the plot still available?']) {
    assert.strictEqual(t.agentFeeQuestionReply({}, said), '', said);
  }
});

test('an agent asking what the plan costs gets the answer, not "passed to the team"', async () => {
  const out = await t.agentUnplacedReply({ phone: '256700000917', data: { agent: { id: 'a', full_name: 'Test Estates' } }, cleanBody: 'Is 50k for every advert , daily , weekly or monthly ?' });
  assert.match(out.message, /UGX 50,000 a month in total, not per advert/);
  assert.strictEqual(out.leftUnanswered, false);
});
