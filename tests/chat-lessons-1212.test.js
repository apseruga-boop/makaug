'use strict';

/**
 * 12 Dec 2026, the last day's chats, reviewed at lunchtime.
 *
 * 1. Staff posted one property for an agent through Agent 007: two lines, six
 *    photos, COMPLETE. The property was saved with three photos; the other
 *    three were held "in the middle of several adverts", the price line sent
 *    again was kept as a second property, and COMPLETE was refused twice.
 * 2. A broker said "This is Testa bay property" and was sent into a property
 *    search. Next morning they forwarded adverts, said "Yes a selling" (sent
 *    the menu) and "1", and were given a page under the name on their
 *    WhatsApp, a school's. "No use Testa Bay property" was kept as a property.
 *    Their welcome greeted them by the school's initials.
 * 3. "( 17km off kampala city center)" put 300 acres on Mityana road in
 *    Kampala Central.
 * 4. The same advert, sent twice in a second, was answered "Saved" and
 *    "already with us — no need to send it again" together.
 * 5. A trial reminder said "Hi Merchandise".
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
const names = require('../services/callingNames');
const t = route.__test;

const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');

function withDb(handler, fn) {
  const savedQuery = db.query;
  const savedClient = db.getClient;
  const calls = [];
  const run = async (sql, params) => {
    calls.push({ sql: String(sql), params });
    return (await handler(String(sql), params)) || { rows: [], rowCount: 0 };
  };
  db.query = run;
  db.getClient = async () => ({ query: run, release: () => {} });
  return Promise.resolve(fn(calls)).finally(() => { db.query = savedQuery; db.getClient = savedClient; });
}

// ------------------------------------------------------------ one property, after it is saved

const SAVED_WORDS = '25 Decimals of land for sale in Testville estate Bwebajja\nNext to the flats\n☝️Hi my friend is selling that\n310 m';
const SAVED_ID = '11111111-2222-4333-8444-555555555555';

const savedBatch = (extra = {}) => ({
  property_batch_mode: 'single',
  property_ids: [SAVED_ID],
  current_property_id: SAVED_ID,
  ...extra
});

test('after the one property is saved, a line sent again is a repeat, and anything short of a property is answered', () => {
  assert.strictEqual(t.wordsAlreadySaved(SAVED_WORDS, '☝️Hi my friend is selling that 310 m'), true);
  assert.strictEqual(t.wordsAlreadySaved(SAVED_WORDS, 'price is 300m'), false);
  assert.strictEqual(t.wordsAlreadySaved(SAVED_WORDS, 'ok'), false, 'one word says nothing');
  assert.strictEqual(t.wordsAlreadySaved('', 'anything at all'), false);
  const note = t.oneStaffPropertySavedNote(SAVED_WORDS, {});
  assert.match(note, /This batch is for one property, and the land for sale in Bwebajja \(UGX 310,000,000\) is already saved for review/);
  assert.match(note, /Photos sent here now go on it/);
  assert.match(note, /Type \*COMPLETE\* to finish/);
});

test('COMPLETE lets go of a line that only repeats the saved property', async () => {
  const data = savedBatch({ pending_property_caption: '☝️Hi my friend is selling that 310 m', employee_incomplete_notice: { key: 'x', at: 1 } });
  await withDb(async (sql) => {
    if (/source_caption/.test(sql)) return { rows: [{ words: SAVED_WORDS }] };
    return null;
  }, async () => {
    const out = await t.settleSavedOneStaffProperty({ phone: '256700000189', data, inboundMessageId: 'm1' });
    assert.ok(out);
    assert.strictEqual(out.attached, 0);
    assert.strictEqual(out.propertyId, SAVED_ID);
    assert.strictEqual(data.pending_property_caption, undefined);
  });
});

test('COMPLETE leaves words that are not the saved property for staff to answer', async () => {
  const data = savedBatch({ pending_property_caption: 'House for sale in Testville 4 bedrooms 400m' });
  await withDb(async (sql) => (/source_caption/.test(sql) ? { rows: [{ words: SAVED_WORDS }] } : null), async () => {
    assert.strictEqual(await t.settleSavedOneStaffProperty({ phone: '256700000189', data }), null);
    assert.strictEqual(data.pending_property_caption, 'House for sale in Testville 4 bedrooms 400m');
  });
  // A batch of several properties is not touched.
  const several = { ...savedBatch({ pending_property_caption: 'x y' }), property_batch_mode: 'multiple' };
  assert.strictEqual(await t.settleSavedOneStaffProperty({ data: several }), null);
});

test('photos and COMPLETE in a one-property batch go to its property', () => {
  // A photo is never "held from a burst" in a batch of one property.
  assert.match(source, /const heldFromBurst = !caption\n\s+&& Boolean\(data\.current_property_id\)\n\s+&& !employeeOnePropertyStaffBatch\(data\)/);
  // COMPLETE settles the saved property before deciding.
  const complete = source.indexOf('if (isEmployeeIntakeComplete(cleanBody)) {');
  const settle = source.indexOf('await settleSavedOneStaffProperty({ phone, data, inboundMessageId })');
  const flush = source.indexOf('const flushedIds = await flushReadyEmployeeSubmissions({', complete);
  assert.ok(complete > 0 && settle > complete && flush > settle);
  // Lines after the save are answered before they can start a property.
  const savedCheck = source.indexOf('if (employeeOnePropertyStaffBatch(data) && existingBatchProperties >= 1 && !pendingStoredMedia.length) {');
  const anotherCheck = source.indexOf("message: 'This batch was set to *one property*. I did not start another property.");
  assert.ok(savedCheck > 0 && anotherCheck > savedCheck);
});

// ------------------------------------------------------------ a business saying who it is

test('a business that says who it is is asked about listing, not sent into a search', () => {
  assert.strictEqual(t.businessTheyIntroduced('This is Testa bay property'), 'Testa Bay Property');
  assert.strictEqual(t.businessTheyIntroduced('Hi, this is HERON REALTORS'), 'Heron Realtors');
  assert.strictEqual(t.businessTheyIntroduced('We are Testville Homes Ltd'), 'Testville Homes Ltd');
  assert.strictEqual(t.businessTheyIntroduced('Am from Prime Estates'), 'Prime Estates');
  for (const notOne of ['I am looking for property', 'This is my property', 'This is a nice property', 'This is Properties', "It's Grace", 'this is testa bay property', 'Is this property still available?']) {
    assert.strictEqual(t.businessTheyIntroduced(notOne), '', notOne);
  }
  const reply = t.businessIntroductionReply('Testa Bay Property');
  assert.match(reply, /^Welcome to makaug, Testa Bay Property 🙏/);
  assert.match(reply, /Do you have properties to list\? Send each one here/);
  assert.doesNotMatch(reply, /Which area/);
  // Before the name check and the search.
  const intro = source.indexOf('const businessName = [\'main_menu\', \'greeting\', \'\'].includes(String(step || \'\')) ? businessTheyIntroduced(cleanBody) : \'\';');
  const person = source.indexOf("const introducedAs = String(step || '') === 'main_menu' ? nameTheyGave(cleanBody) : '';");
  assert.ok(intro > 0 && person > intro);
});

test('"Yes a selling" means yes, list it', () => {
  for (const yes of ['Yes a selling', 'selling', 'I am selling', 'yes please', 'Yes, list it', '1', 'yes', 'OK']) {
    assert.ok(t.FORWARDED_ADVERT_YES.test(yes), yes);
  }
  for (const no of ['no', 'buying', 'I am looking', '2']) assert.ok(!t.FORWARDED_ADVERT_YES.test(no), no);
});

test('a broker\'s page takes the name they gave, and never a school\'s', () => {
  assert.strictEqual(t.forwarderPageName({ business_name: 'Testa Bay Property' }, 'TESTA JUNIOR SCHOOL'), 'Testa Bay Property');
  assert.strictEqual(t.forwarderPageName({}, 'TESTA JUNIOR SCHOOL'), '', 'asked instead');
  assert.strictEqual(t.forwarderPageName({}, 'St Testa Church'), '');
  assert.strictEqual(t.forwarderPageName({}, 'tiktok.com'), '');
  assert.strictEqual(t.forwarderPageName({}, 'Sarah Testa'), 'Sarah Testa');
  assert.ok(source.includes('const pushName = forwarderPageName(data, runtime.contactName);'));
});

test('"No use Testa Bay property", just after the name is said, is the name they want', () => {
  const justTold = { forwarded_adverts: { confirmed_at: new Date(Date.now() - 2 * 60 * 1000).toISOString() } };
  assert.strictEqual(t.pageNameCorrection(justTold, 'No use Testa Bay property'), 'Testa Bay property');
  assert.strictEqual(t.pageNameCorrection(justTold, 'No, Testa Bay Property'), 'Testa Bay Property');
  assert.strictEqual(t.pageNameCorrection(justTold, 'the name is Testville Homes'), 'Testville Homes');
  for (const notAName of ['use the second photo as cover', "No, it's in Najjera", "It's sold", 'No', 'Ok thanks', 'put the price at 80m']) {
    assert.strictEqual(t.pageNameCorrection(justTold, notAName), '', notAName);
  }
  const longAgo = { forwarded_adverts: { confirmed_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString() } };
  assert.strictEqual(t.pageNameCorrection(longAgo, 'No use Testa Bay property'), '');
  assert.strictEqual(t.pageNameCorrection({}, 'No use Testa Bay property'), '');
});

test('the page and its properties take the corrected name', async () => {
  const agentId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const data = { whatsapp_agent_self_intake: true, agent: { id: agentId, full_name: 'TESTA JUNIOR SCHOOL' } };
  await withDb(async (sql, params) => {
    if (/SELECT \* FROM agents WHERE id/.test(sql)) return { rows: [{ id: agentId, full_name: 'TESTA JUNIOR SCHOOL', company_name: 'TESTA JUNIOR SCHOOL', whatsapp: '256700000644', status: 'approved' }] };
    if (/UPDATE agents SET full_name/.test(sql)) return { rows: [{ id: agentId, full_name: params[1], status: 'approved' }] };
    return null;
  }, async (calls) => {
    const reply = await t.renameForwarderPage({ data, phone: '256700000644', name: 'Testa Bay property' });
    assert.strictEqual(reply, '✅ Done: your page is now under *Testa Bay Property*, and your properties show that name.');
    const listings = calls.find((call) => /UPDATE properties SET lister_name/.test(call.sql));
    assert.ok(listings);
    assert.deepStrictEqual(listings.params, [agentId, 'Testa Bay Property', 'TESTA JUNIOR SCHOOL']);
    assert.strictEqual(data.agent.full_name, 'Testa Bay Property');
    // The same name again changes nothing.
    data.agent.full_name = 'Testa Bay Property';
  });
});

// ------------------------------------------------------------ places, repeats and names

test('"17km off Kampala city centre" is a distance, not where the property is', () => {
  const acres = t.employeePropertyFacts('Commercial acres for sale along Mityana road ( 17km off kampala city center)\n\nLocation: Testville ( after Buloba)\n\nPrice per acre is ugx. 150m', {});
  assert.notStrictEqual(acres.locationPatch?.area, 'Kampala Central');
  const house = t.employeePropertyFacts('House for sale in Gayaza 5km off Kampala city centre at 200m', {});
  assert.strictEqual(house.locationPatch?.area, 'Gayaza');
});

test('the same advert twice in a second gets one reply', () => {
  const now = Date.now();
  assert.strictEqual(t.savedHereJustNow({ property_media_meta: { p1: { at: now - 5000 } } }, 'p1', { now }), true);
  assert.strictEqual(t.savedHereJustNow({ property_media_meta: { p1: { at: now - 10 * 60 * 1000 } } }, 'p1', { now }), false);
  assert.strictEqual(t.savedHereJustNow({}, 'p1', { now }), false);
  assert.strictEqual((source.match(/savedHereJustNow\(data, existingProperty\.id\) && existingProperty\.match_type !== 'price_update'/g) || []).length, 2);
});

test('nobody is greeted as "Merchandise"', () => {
  assert.ok(names.nameProblem('Merchandise'));
  assert.ok(names.nameProblem('Shop'));
  assert.strictEqual(names.nameProblem('Testville Traders'), '');
  assert.strictEqual(require('../services/agentNameService').agentGreetingName({ full_name: 'Merchandise' }, 'there'), 'there');
});
