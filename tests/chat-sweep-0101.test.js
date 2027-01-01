'use strict';

/**
 * 31 Dec 2026, 16:00 to 1 Jan 2027, 14:45 in Kampala: what seven people's chats taught.
 *
 * - A new agent's twenty-eight listings were approved or turned down in
 *   fourteen minutes, and he was sent twenty-eight messages.
 * - His house in Seguku, 480M, went live at 290M with the video of ten studio
 *   rooms, another advert of his in the same place on the same size of plot.
 * - "THIS SCHOOL IN KASAGATI KITI" went live as land in Kalungu, 110 km away;
 *   "Kalongo after Bamugolode, about 25kms from Kikyusa town" in Agago, 200 km
 *   away; and he was asked which district Kitetika, on the Gayaza road, is in.
 * - "Happy New Year", from an agent at twenty past midnight, got no answer and
 *   went to the team as somebody waiting for a person.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../config/database');
const route = require('../routes/whatsapp').__test;
const moderation = require('../services/listingModerationService');
const groups = require('../services/listingNoticeGroups');
const playbook = require('../services/whatsappReplyPlaybook');
const quality = require('../utils/listingIntakeQuality');
const registry = require('../utils/ugandaLocationRegistry');
const photos = require('../utils/turnedDownPhotos');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const facts = (caption) => route.employeePropertyFacts(caption, { whatsapp_agent_self_intake: true, agent: { id: 'x' } });
const where = (caption) => { const patch = facts(caption).locationPatch || {}; return [patch.area || '', patch.district || ''].join(', '); };
const withQueries = async (handler, run) => {
  const query = db.query;
  const calls = [];
  db.query = async (sql, params = []) => { calls.push({ sql: String(sql), params }); return handler(String(sql), params) || { rows: [], rowCount: 0 }; };
  try { return await run(calls); } finally { db.query = query; }
};

// ------------------------------------------------------------ 1. notices close together

test('the first notice goes at once, and the ones after it go together within five minutes', async () => {
  const now = Date.parse('2027-01-01T11:20:00Z');
  const rows = (list) => (sql) => (/FROM outbound_message_queue/.test(sql) ? { rows: list } : null);
  const time = (list) => withQueries(rows(list), () => groups.noticeGroupTime('+256700000001', now));
  assert.strictEqual(await time([]), null, 'nothing sent lately: now');
  assert.strictEqual((await time([{ created_at: '2027-01-01T11:19:00Z', group_at: null }])).toISOString(), '2027-01-01T11:24:00.000Z', 'five minutes after the first');
  assert.strictEqual((await time([{ created_at: '2027-01-01T11:19:30Z', group_at: '2027-01-01T11:24:00.000Z' }, { created_at: '2027-01-01T11:19:00Z', group_at: null }])).toISOString(), '2027-01-01T11:24:00.000Z', 'with the ones already waiting');
  assert.strictEqual((await time([{ created_at: '2027-01-01T11:14:30Z', group_at: '2027-01-01T11:19:00.000Z' }])).toISOString(), '2027-01-01T11:24:00.000Z', 'the next group, five minutes after the last one went');
  assert.strictEqual(await time([{ created_at: '2027-01-01T11:14:00Z', group_at: null }]), null, 'six minutes on: at once again');
  assert.strictEqual(await groups.noticeGroupTime('', now), null);
});

test('several turned down are one message: what each is, what to send, and the place to write', () => {
  const listing = (id, title, area, extra = {}) => ({ id: `00000000-0000-4000-8000-0000000000${id}`, title, area, ...extra });
  const PIC = 'Please provide more pictures for the property that you\'re trying to sell.';
  const part = (row, price, why = PIC) => groups.turnedDownPart({ listing: row, price, why, text: `alone: ${row.title}` });
  const parts = [
    part(listing('01', 'Land for sale in Kira', 'Kira', { land_size_value: 37, land_size_unit: 'acres' }), 'USh 750,000,000/acre'),
    part(listing('02', 'Commercial land for sale in Kira-Mulawa', 'Kira-Mulawa'), 'USh 600,000,000'),
    part(listing('03', 'Land for sale in Kitende', 'Kitende'), 'USh 110,000,000'),
    part(listing('04', 'Land for sale in Zigoti', 'Zigoti'), 'USh 35,000,000/acre')
  ];
  assert.strictEqual(groups.combinedTurnedDownNotice(parts), [
    'We couldn\'t put 4 of your properties up yet. They need better pictures:',
    '',
    '1. Land for sale in Kira · USh 750,000,000/acre',
    '2. Commercial land for sale in Kira-Mulawa · USh 600,000,000',
    '3. Land for sale in Kitende · USh 110,000,000',
    '4. Land for sale in Zigoti · USh 35,000,000/acre',
    '',
    '📸 Send new photos or a short video of each one here, with its place written on the first one, for example *Kitende*. I will add them to it and send it back to our team for review.',
    'If you think we have got one wrong, reply here and a person will look at it.'
  ].join('\n'));
  const mixed = groups.combinedTurnedDownNotice([
    parts[2],
    part(listing('05', '3-bed house for sale in Buloba', 'Buloba'), 'USh 90,000,000', 'we could not check its details: what it is, where it is and the price'),
    part(listing('06', 'House for sale in Kira', 'Kira'), 'USh 300,000,000', 'it looks like a copy of a listing already on makaug')
  ]);
  assert.match(mixed, /^We couldn't put 3 of your properties up yet\.\n\nThis one needs better pictures:\n1\. Land for sale in Kitende/);
  assert.match(mixed, /\n2\. 3-bed house for sale in Buloba · USh 90,000,000\n {3}Why: we could not check its details[^\n]*\n\nSend it here again with that fixed, with its photos, and it goes back to our team for review\.\n/);
  assert.match(mixed, /\n3\. House for sale in Kira · USh 300,000,000\n {3}Why: it looks like a copy[^\n]*\nIf you think/);
  assert.strictEqual(groups.combinedTurnedDownNotice([parts[0]]), '', 'one on its own keeps its own message');
  assert.strictEqual(groups.combinedTurnedDownNotice([parts[0], parts[0]]), '', 'the same one twice is one');
});

test('an agent\'s listing notices are grouped; one that asks for its area goes on its own', async () => {
  const bridge = require('../services/whatsappWebBridgeService');
  const saved = { mode: bridge.getWhatsappDeliveryMode, queue: bridge.queueWhatsappWebBridgeMessage, enabled: bridge.isWhatsappWebBridgeEnabled };
  const queued = [];
  bridge.getWhatsappDeliveryMode = () => 'web_bridge';
  bridge.isWhatsappWebBridgeEnabled = () => true;
  bridge.queueWhatsappWebBridgeMessage = async (message) => { queued.push(message); return { id: String(queued.length) }; };
  try {
    await withQueries((sql) => (/metadata->>'notice_group_at' AS group_at/.test(sql) ? { rows: [{ created_at: new Date(Date.now() - 60000).toISOString(), group_at: null }] } : null), async () => {
      const listing = { id: '00000000-0000-4000-8000-0000000000a1', agent_id: '00000000-0000-4000-8000-0000000000b1', title: 'Land for sale in Kitende', area: 'Kitende', district: 'Wakiso', price: 110000000, inquiry_reference: 'MK-TEST-0001', lister_phone: '+256700000001', lister_name: 'Testa' };
      const tell = (extra, status, reason) => moderation.sendOwnerListingStatusNotifications({ listing: { ...listing, ...extra }, status, reason });
      const live = await tell({}, 'approved');
      assert.ok(queued[0].sendAt, 'waits for the others');
      assert.strictEqual(live.whatsapp.held_until, queued[0].sendAt);
      await tell({}, 'rejected', 'please provide better pictures');
      assert.strictEqual(queued[1].metadata.notice_group_at, queued[1].sendAt);
      assert.strictEqual(queued[1].metadata.turned_down_parts[0].pictures, true);
      assert.match(queued[1].text, /with \*Kitende\* written on the first one, and I will add them/);
      await tell({}, 'rejected', 'No specific area / location too vague');
      assert.strictEqual(queued[2].sendAt, undefined, 'it asks for the area: at once, and alone');
      assert.strictEqual(queued[2].metadata.turned_down_parts, undefined);
      // A private owner's one listing is told as before.
      await tell({ agent_id: null }, 'rejected', 'please provide better pictures');
      assert.strictEqual(queued[3].sendAt, undefined);
    });
  } finally {
    bridge.getWhatsappDeliveryMode = saved.mode;
    bridge.isWhatsappWebBridgeEnabled = saved.enabled;
    bridge.queueWhatsappWebBridgeMessage = saved.queue;
  }
});

test('waiting turned-down notices become one, and one no longer true is dropped', async () => {
  const A = '00000000-0000-4000-8000-0000000000a1';
  const B = '00000000-0000-4000-8000-0000000000a2';
  const C = '00000000-0000-4000-8000-0000000000a3';
  const part = (id, title) => ({ id, title, price: 'USh 1,000,000', area: title.split(' ').pop(), why: 'better pictures', pictures: true, for_good: false, text: `alone ${title}` });
  const waiting = [
    { id: '00000000-0000-4000-9000-000000000001', tail: '700000001', parts: [part(A, 'Land for sale in Kitende')] },
    { id: '00000000-0000-4000-9000-000000000002', tail: '700000001', parts: [part(B, 'Land for sale in Zigoti')] },
    { id: '00000000-0000-4000-9000-000000000003', tail: '700000001', parts: [part(C, 'Land for sale in Kikyusa')] },
    { id: '00000000-0000-4000-9000-000000000004', tail: '700000002', parts: [part(A, 'Land for sale in Kitende')] }
  ];
  await withQueries((sql) => {
    if (/metadata->'turned_down_parts' AS parts/.test(sql)) return { rows: waiting };
    if (/SELECT id::text AS id, status FROM properties/.test(sql)) return { rows: [{ id: A, status: 'rejected' }, { id: B, status: 'rejected' }, { id: C, status: 'approved' }] };
    return null;
  }, async (calls) => {
    assert.strictEqual(await groups.combineWaitingTurnedDownNotices({ force: true }), 2);
    const kept = calls.find((call) => /combined_turned_down_notices/.test(call.sql));
    assert.strictEqual(kept.params[0], waiting[0].id);
    assert.match(kept.params[1], /^We couldn't put 2 of your properties up yet\. They need better pictures:\n\n1\. Land for sale in Kitende · USh 1,000,000\n2\. Land for sale in Zigoti/);
    const closed = calls.filter((call) => /SET status = 'failed'/.test(call.sql)).map((call) => [call.params[0], JSON.parse(call.params[2]).failure_class]);
    assert.deepStrictEqual(closed, [[[waiting[2].id], 'listing_no_longer_turned_down'], [[waiting[1].id], 'combined_into_one']]);
    assert.ok(!calls.some((call) => JSON.stringify(call.params).includes(waiting[3].id)), 'the only one waiting for somebody else is left alone');
  });
  const bridge = read('services/whatsappWebBridgeService.js');
  assert.match(bridge, /await combineWaitingLiveNotices\(\);\s+await require\('\.\/listingNoticeGroups'\)\.combineWaitingTurnedDownNotices\(/);
  assert.match(bridge, /COALESCE\(q\.metadata->>'message_kind', ''\) = 'listing_status_rejected'\s+AND COALESCE\(jsonb_typeof\(q\.metadata->'turned_down_parts'\), ''\) = 'array'/);
});

test('a reason about pictures is known however it is typed, and one about the details is not', () => {
  for (const why of [
    'please provide a cleaer picture f the land you\'re trying to sell',
    'No property shown',
    'No property shown. Please resubmit with real photos of the land',
    'Please send us a short clear video of the house',
    'The photos do not show the land'
  ]) assert.strictEqual(moderation.turnedDownForItsPictures(why), true, why);
  for (const why of [
    'No specific area',
    'Duplicate of a live listing',
    'the words on your video say it is in Kira, but the listing says Najjera. Please check which is right',
    'some of the details did not match what our team could see in the photos or video. Please check the type, the area and the price',
    'the area on the listing does not match what the photos, video or documents show'
  ]) assert.strictEqual(moderation.turnedDownForItsPictures(why), false, why);
});

// ------------------------------------------------------------ 2. words on a photo

test('words on a photo say which turned-down listing it is for, or that it is another property', () => {
  const item = (id, title, area, value, unit, price, words) => ({ id, title, area, price, words, reference: `MK-20270101-0FD63${id}`, size: photos.sizeWords({ value, unit, caption: words }) });
  const items = [
    item('1', 'Land for sale in Kikyusa', 'Kikyusa', 2, 'acres', 14e6, '2 ACRES IN KIKYUSA TOWN AT 14 MILLION EACH, electricity available'),
    item('2', 'Land for sale in Kira', 'Kira', 37, 'acres', 750e6, 'Acres for sale in Kira town ( Mulawa ). 37 acres, suitable for many projects'),
    item('3', 'Commercial land for sale in Kira-Mulawa', 'Kira-Mulawa', 10000, 'sq_ft', 600e6, 'A commercial plot for sale in kira mulawa. 100*100 ft'),
    item('4', 'Land for sale in Kitende', 'Kitende', 10000, 'sq_ft', 110e6, 'A plot for sale in Kitende Entebbe road! 100* 100 ft')
  ];
  const named = (words) => photos.namesWhich(words, items).map((row) => row.id).join('');
  const expected = {
    Kitende: '4', 'kitende 100 by 100': '4', 'Kitende 100*100': '4', 'For the Kikyusa one': '1', 'kikyuusa town land': '1', 'kikyussa': '1',
    'Kira 37 acres': '2', 'kira mulawa 100 by 100 ft': '3', 'kira mulawa': '23', 'Ref MK-20270101-0FD634': '4',
    'Plot for sale in Kitende 100 by 100 110m': '4',
    'kitende 50 by 100': '', 'Kitende 3 bedroom house': '', 'kitende plot for rent': '', 'kitende 90m': '', Nansana: '', photos: '', 'Is kitende sold?': ''
  };
  for (const [words, ids] of Object.entries(expected)) assert.strictEqual(named(words), ids, words);
  assert.strictEqual(photos.saysNothing('More photos of the land'), true);
  assert.strictEqual(photos.saysNothing('Kitende'), false);
  assert.strictEqual(photos.placeToWrite(items[3], items), 'Kitende');
  assert.strictEqual(photos.placeToWrite(items[1], items), 'Kira 37 acres');
});

// ------------------------------------------------------------ 3. another property is not a price cut

const HOUSE = 'Quick sale!\n\nA house for sale in seguku Katale- entebbe road!\n\n* 4 bedroomes, self contained,  2 boys quaters,  sitted on 12 decimals plot size,\n\nPrice is ugx. 480m only';
const STUDIOS = 'Baank pressure! Mony urgently needed!!\n\nRentals for sale in seguku Katale- entebbe road!\n\n* 10 studio rooms, making 4m per month, with a private milo land title on table,  12 decimals plot size..\n\nPrice is ugx. 290m last';

test('ten studio rooms are not the house beside them at a lower price', () => {
  const row = (caption, price, extra = {}) => ({ id: 'house', status: 'approved', price, area: 'Seguku', source_caption: caption, phone_digits: '256700000001', created_at: new Date().toISOString(), ...extra });
  const again = (caption, price, rows) => quality.decideIntakeRepeat({ caption, price, area: 'Seguku', phoneDigits: '700000001' }, rows);
  assert.strictEqual(again(STUDIOS, 290e6, [row(HOUSE, 480e6)]), null);
  assert.strictEqual(quality.captionBedrooms(HOUSE), 4);
  assert.strictEqual(facts(HOUSE).bedroomDraft.bedrooms, 4, '"bedroomes" is how he spells it');
  assert.strictEqual(quality.captionUnits(STUDIOS), 10);
  assert.strictEqual(quality.captionsStateDifferentFacts(HOUSE, STUDIOS), true);
  // The same house, sent again for less, still takes its new price.
  assert.strictEqual(again(HOUSE.replace('480m only', '450m'), 450e6, [row(HOUSE, 480e6)]).match_type, 'price_update');
  // The same shops in other words the next day, as land for less: one property (10 Dec 2026).
  assert.strictEqual(quality.captionsStateDifferentFacts('Shops for sale in Nateete on 17 decimals', 'Commercial land 17 decimals Nateete'), false);
  // In other words and for far less: two, for our team to look at.
  assert.strictEqual(again('12 decimals with a title on table in Seguku Katale, quick sale', 200e6, [row('Land for sale Seguku Katale 12 decimals near the tarmac', 480e6)]), null);
  assert.deepStrictEqual([...quality.captionKinds('Plot for sale in Kira, 12 decimals')], ['land']);
  assert.strictEqual(quality.captionKinds('Warehouse on 1 acre in Namanve').size, 0);
});

// ------------------------------------------------------------ 4. places, sizes and a school

test('a place is read by the places the advert puts beside it', () => {
  assert.strictEqual(where('*20 acres on sale*\nLocation ; Kalongo after Bamugolode , about 25kms from Kikyusa town\nSelling price 8m each acre'), 'Kalongo, Nakasongola');
  assert.strictEqual(where('20 acres on sale in Kalongo at 8m each acre'), 'Kalongo, Agago', 'the town, when nothing else is said');
  assert.strictEqual(where('50 acres for sale in Kalongo, 400 km from Kampala, 3m per acre'), 'Kalongo, Agago', 'as far as it says');
  assert.strictEqual(where('A plot for sale in Kitetika. Gayaza road, 12 decimals, 88m'), 'Kitetika, Wakiso');
  assert.strictEqual(where('Plot for sale in Kiti Kalungu district, 50 by 100 at 10m'), 'Kiti, Kalungu');
  assert.strictEqual(where(HOUSE), 'Seguku, Wakiso', 'Katale is a place elsewhere, but here it is part of the name');
  // None of that name near the place it says it is near: asked, not guessed.
  const far = registry.placeByItsNeighbours('10 acres in Kalongo, 5km from Kasese town, 3m each', { area: 'Kalongo', district: 'Agago' });
  assert.strictEqual(far.verdict, 'ask');
  assert.deepStrictEqual(registry.placeByItsNeighbours('20 acres in Kalongo, Agago, 5km from Kikyusa', { area: 'Kalongo', district: 'Agago' }), { verdict: 'keep' }, 'the district he names stands');
});

test('"150 million for this school" is a school, and "2 acres 15 decimals" is 2.15 acres', () => {
  const SCHOOL = '150 MILLION FOR THIS SCHOOL IN KASAGATI KITI\n\n➡️Nursery to primary four\n➡️ Seated on 100 by 100 ft of land\n➡️with 120 pupils\n\nJust few km from kasangati';
  assert.strictEqual(facts(SCHOOL).listingType, 'commercial');
  assert.strictEqual(route.advertCommercialBuilding(SCHOOL, 150e6).noun, 'school');
  assert.strictEqual(where(SCHOOL), 'Kiti, Wakiso');
  assert.strictEqual(facts('150 million for this land in Kira, 20 decimals, good for a school').listingType, 'land');
  assert.deepStrictEqual(route.employeeLandSize('LAND FOR SALE 2 Acres 15 decimals at ugx 35m per acre in Zigoti'), { value: 2.15, unit: 'acres' });
  assert.deepStrictEqual(route.employeeLandSize('Plots of 1 acre, 50 decimals and 25 decimals in Kira'), { value: 1, unit: 'acres' });
});

// ------------------------------------------------------------ 5. a wish

test('"Happy New Year" gets the same back, and words that ask for something do not', () => {
  for (const [said, words] of [
    ['Happy New Year 🎉🎉', 'Happy New Year'], ['HAPPY NEW YEAR', 'Happy New Year'], ['Happy new year 2027 to you and your family', 'Happy New Year'],
    ['Mukulike omwaka', 'Happy New Year'], ['Merry Christmas and a happy new year', 'Merry Christmas'], ['Eid mubarak', 'Eid Mubarak'], ['Happy new month team', 'Happy new month']
  ]) assert.strictEqual(playbook.wishIn(said)?.words, words, said);
  for (const said of ['Happy new year, I need a house in Kira', 'Happy New Year sir, how much is the plan?', 'happy', 'new year', 'Happy new year 2 bedroom house in Kira 300m', '']) {
    assert.strictEqual(playbook.wishIn(said), null, said);
  }
  const wish = playbook.wishIn('Happy New Year 🎉🎉');
  assert.strictEqual(playbook.wishReply(wish, { first: 'Testa', role: 'agent' }), '🎉 Happy New Year to you too, Testa! Thank you for being with makaug.');
  assert.strictEqual(playbook.wishReply(wish, { role: 'other' }), '🎉 Happy New Year to you too! If you are looking for a place, or have one to list, just tell me here.', 'no name for somebody who is not an agent');
});

test('the wish is answered wherever the chat is, once in half a day, and nobody is called for it', async () => {
  const phone = '256700000711';
  const say = async ({ body = 'Happy New Year 🎉🎉', step = 'employee_property_media', control = {}, sent = [{ text: 'Your properties are live', created_at: new Date(Date.now() - 3600e3).toISOString() }], agent = null } = {}) => withQueries((sql) => {
    if (/AS text, created_at\s+FROM whatsapp_messages/.test(sql)) return { rows: sent };
    if (/FROM agents/.test(sql)) return { rows: agent ? [agent] : [] };
    return null;
  }, () => route.handleReplyPlaybook({ phone, body, step, conversationControl: control, session: {} }));
  const agent = { id: '00000000-0000-4000-8000-0000000000c1', full_name: 'Testa Properties', status: 'approved', phone: `+${phone}`, whatsapp: `+${phone}` };
  const posting = await say({ agent });
  assert.match(posting.message, /^🎉 Happy New Year to you too, Testa[^!]*! Thank you for being with makaug\.$/);
  assert.strictEqual(posting.nextStep, 'employee_property_media', 'what he was doing carries on');
  const person = await say({ agent, control: { status: 'needs_human' } });
  assert.match(person.message, /^🎉 Happy New Year to you too/);
  const twice = await say({ agent, sent: [{ text: '🎉 Happy New Year to you too, Testa! Thank you for being with makaug.', created_at: new Date(Date.now() - 3600e3).toISOString() }] });
  assert.strictEqual(twice.message, '');
  const customer = await say({ step: 'main_menu' });
  assert.match(customer.message, /^🎉 Happy New Year to you too! If you are looking for a place/);
  assert.strictEqual(await say({ step: 'main_menu', sent: [] }), null, 'somebody new gets the welcome');
  assert.strictEqual(await say({ agent, control: { ai_mode: 'off' } }), null);
});
