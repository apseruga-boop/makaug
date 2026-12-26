'use strict';

/**
 * A short-stay guest on 26 Dec 2026, 19:37 in Kampala (the owner: "did we
 * respond the right way? ... what can we learn from it?").
 *
 * The guest asked from a stay's own page: "I am asking about short stay
 * ST-…71 (Studio in …). Dates: 26 Dec to 28 Dec 2026 (2 nights). Guests: 1."
 * - The dates and the guest were asked for again.
 * - "26-28" was answered "None in <place> Dates yet": the place kept was the
 *   words around it, and "here are the cheapest" led with UGX 250,000 a night
 *   while stays found online at 60,000 and 70,000 were left off.
 * - "1 budget 70k" became a search of every kind of property ("Which area?").
 * - "Open" was searched as a place.
 * - "1", the first stay on the list, started the listing questions, and the
 *   guest was asked whether they were the owner or an agent.
 * - Stays found online were not marked so, and the guest was told a person
 *   would check the date with a host we cannot message.
 *
 * Every name, number and stay here is made up.
 */
process.env.NODE_ENV = 'test';
process.env.LEAD_DESK_QUIET_HOURS = 'off';

const test = require('node:test');
const assert = require('node:assert');

const leadService = require('../services/leadService');
leadService.createLead = async () => ({ id: 'crm-lead' });

const db = require('../config/database');
const route = require('../routes/whatsapp').__test;
const shortTerm = require('../services/shortTermService');

const STAYS = {
  'ST-000901': { id: 'ST-000901', reference: 'ST-000901', title: 'Studio in Testville', area: 'Testville', nightly_ugx: 70000, nightly_display: 'UGX 70,000', url: '/short-term/studio-in-testville-st-000901', found_online: true, do_not_message: true, source_url: 'https://www.tiktok.com/@test.homes/video/901' },
  'ST-000902': { id: 'ST-000902', reference: 'ST-000902', title: '1-bed apartment in Sampleton', area: 'Sampleton', nightly_ugx: 60000, nightly_display: 'UGX 60,000', url: '/short-term/1-bed-apartment-in-sampleton-st-000902', found_online: true, do_not_message: true, source_url: 'https://www.youtube.com/watch?v=test902' },
  'ST-000903': { id: 'ST-000903', reference: 'ST-000903', title: 'Studio in Otherville', area: 'Otherville', nightly_ugx: 70000, nightly_display: 'UGX 70,000', url: '/short-term/studio-in-otherville-st-000903', found_online: true, do_not_message: true, source_url: 'https://www.tiktok.com/@test.homes/video/903' },
  'ST-000904': { id: 'ST-000904', reference: 'ST-000904', title: '1-bed short stay in Hostville', area: 'Hostville', nightly_ugx: 250000, nightly_display: 'UGX 250,000', url: '/short-term/1-bed-short-stay-in-hostville-st-000904', found_online: false, do_not_message: false }
};
// As the site sorts them: our hosts' first, then by price.
const ORDER = ['ST-000904', 'ST-000902', 'ST-000901', 'ST-000903'];

function withStays(run) {
  const saved = { search: shortTerm.searchShortTermListings, get: shortTerm.getShortTermListing };
  const asked = [];
  shortTerm.searchShortTermListings = async (_db, filters = {}) => {
    asked.push(filters);
    let rows = ORDER.map((ref) => STAYS[ref]);
    if (filters.area) rows = rows.filter((stay) => stay.area.toLowerCase() === String(filters.area).toLowerCase());
    if (filters.district) rows = [];
    if (filters.max_price) rows = rows.filter((stay) => stay.nightly_ugx <= Number(filters.max_price));
    return { listings: rows.slice(0, Number(filters.limit) || 4) };
  };
  shortTerm.getShortTermListing = async (_db, id) => STAYS[id] || null;
  return Promise.resolve(run(asked)).finally(() => {
    shortTerm.searchShortTermListings = saved.search;
    shortTerm.getShortTermListing = saved.get;
  });
}

function chat({ phone = '256700000991', step = 'greeting', sessionData = {} } = {}) {
  const state = { step, sessionData: { ...sessionData }, draft: {}, leads: [], lastReply: '' };
  const query = async (sql, params = []) => {
    const s = String(sql);
    if (/SET session_data = session_data \|\| \$1::jsonb/.test(s)) { Object.assign(state.sessionData, JSON.parse(params[0] || '{}')); return { rows: [], rowCount: 1 }; }
    if (/SET listing_draft = listing_draft \|\| \$1::jsonb/.test(s)) { Object.assign(state.draft, JSON.parse(params[0] || '{}')); return { rows: [], rowCount: 1 }; }
    if (/FROM st_listing WHERE UPPER\(reference\)/.test(s)) return { rows: STAYS[params[0]] ? [{ id: params[0] }] : [] };
    if (/FROM outbound_message_queue/.test(s) && /payload->>'text' AS text/.test(s)) return { rows: state.lastReply ? [{ text: state.lastReply }] : [] };
    if (/INSERT INTO property_leads/.test(s)) { state.leads.push(params); return { rows: [], rowCount: 1 }; }
    return { rows: [], rowCount: 0 };
  };
  const say = async (text) => {
    for (let k = 0; k < 5; k += 1) await new Promise((resolve) => setImmediate(resolve));
    const session = { phone, current_step: state.step, session_data: { ...state.sessionData }, listing_draft: { ...state.draft }, language: 'en', last_message_at: new Date(Date.now() - 40000).toISOString() };
    const saved = { query: db.query, getClient: db.getClient };
    db.query = query;
    db.getClient = async () => ({ query, release() {} });
    try {
      const res = await route.processMessage(phone, text, null, null, { session, language: 'en', waMessageId: `wamid.st1226-${Math.random()}` });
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

const FROM_THE_PAGE = 'Hi makaug.com, I am asking about short stay ST-000901 (Studio in Testville). Dates: 26 Dec to 28 Dec 2026 (2 nights). Guests: 1. Please help me check availability.';

test('the stay page\'s own message: its dates and guests are read, and the place is the stay\'s, not "Testville Dates"', () => {
  assert.deepStrictEqual(route.shortStayAsk(FROM_THE_PAGE), { nights: 2, guests: 1, nightlyMax: null, arrive: '26 Dec' });
  assert.strictEqual(route.parseAreaFromText('I am asking about short stay ST-000901 (Studio in Freedom City). Dates: 26 Dec to 28 Dec 2026 (2 nights).', {}), 'Freedom City');
  assert.strictEqual(route.shortStayAsk('Hi makaug.com, I am asking about short stay ST-000902 (Studio). Dates: 3 May to 5 May 2027 (2 nights). Guests: 2.').arrive, '3 May');
});

test('after a stay was asked about: the days, a budget with the word, and "Open"', () => {
  const ctx = { short_stay_followup: { nights: 2, guests: 1, arrive: '26 Dec', area: 'Testville', at: new Date().toISOString() } };
  const days = route.shortStayFollowUp('26-28', ctx);
  assert.strictEqual(days.ask.arrive, '26 Dec', 'the 26th is the arrival they gave');
  assert.strictEqual(days.ask.nights, 2);
  assert.strictEqual(days.area, 'Testville');
  assert.strictEqual(route.shortStayFollowUp('10 to 14', ctx).ask.arrive, 'the 10th');
  assert.strictEqual(route.shortStayFollowUp('10 to 14', ctx).ask.nights, 4);
  assert.strictEqual(route.shortStayFollowUp('20/12', ctx).ask.arrive, '20/12', 'a date is still a date');
  const budget = route.shortStayFollowUp('1 budget 70k', ctx);
  assert.strictEqual(budget.ask.nightlyMax, 70000);
  assert.strictEqual(budget.ask.guests, 1);
  assert.strictEqual(route.shortStayFollowUp('70k budget', ctx).ask.nightlyMax, 70000);
  assert.strictEqual(route.shortStayFollowUp('2 people budget 100k', ctx).ask.guests, 2);
  for (const said of ['Open', 'anywhere', 'Any area', 'anywhere is fine']) {
    const any = route.shortStayFollowUp(said, ctx);
    assert.strictEqual(any.anyArea, true, said);
    assert.strictEqual(any.area, '', said);
    assert.strictEqual(any.ask.arrive, '26 Dec', `${said}: what they said before is kept`);
  }
  assert.strictEqual(route.shortStayFollowUp('1', ctx), null, 'a number alone is not more of the request');
});

test('the guest\'s chat, replayed: told what we know, never asked again, never asked to list a property', async () => {
  await withStays(async (asked) => {
    const { state, say } = chat();

    const first = await say(FROM_THE_PAGE);
    assert.match(first.message, /^🛏️ \*Studio in Testville\* \(ST-000901\) — UGX 70,000 a night/);
    assert.match(first.message, /We found this place online and have not checked it/);
    assert.match(first.message, /use the post it came from: https:\/\/www\.tiktok\.com\/@test\.homes\/video\/901/);
    assert.doesNotMatch(first.message, /tell me which date you arrive|how many people are staying/, 'the page said both');
    assert.match(first.message, /Our team will also look for a stay we can check for you, arriving 26 Dec for 1 guest, and reply to you here\./);
    assert.match(first.message, /Other stays, our hosts' first, then ones found online:/, 'the only stay in Testville is the one asked about, so the others come from further out');
    assert.match(first.message, /1\. 1-bed short stay in Hostville — UGX 250,000 a night\n/);
    assert.match(first.message, /2\. 1-bed apartment in Sampleton — UGX 60,000 a night · found online/);
    assert.doesNotMatch(first.message, /\d\. Studio in Testville/, 'the stay asked about is not listed again');
    assert.strictEqual(state.sessionData.short_stay_followup.area, 'Testville');
    assert.strictEqual(state.sessionData.short_stay_followup.guests, 1);

    const days = await say('26-28');
    assert.doesNotMatch(days.message, /Testville Dates|None in/);
    assert.match(days.message, /Short stays near Testville/);
    assert.match(days.message, /1\. Studio in Testville — UGX 70,000 a night · found online/);
    assert.match(days.message, /Arriving 26 Dec: these were found online, so we cannot check them for you\. To ask about your dates, use the post on each one's page\./);
    assert.doesNotMatch(days.message, /a person on our team will check that date with the host/, 'not a host we can message');

    const budget = await say('1 budget 70k');
    assert.ok(asked.some((filters) => filters.max_price === 70000), 'stays up to 70,000 a night');
    assert.doesNotMatch(budget.message, /Which area|Property search/);
    assert.match(budget.message, /Studio in Testville — UGX 70,000 a night/);
    assert.strictEqual(state.sessionData.short_stay_followup.nightlyMax, 70000);
    assert.strictEqual(state.sessionData.short_stay_followup.guests, 1);

    const open = await say('Open');
    assert.doesNotMatch(open.message, /None in Open|not on my map/);
    assert.match(open.message, /^🛏️ \*Short stays on makaug\*/);
    assert.match(open.message, /Here are the cheapest:/, 'all found online, cheapest first');
    assert.match(open.message, /1\. 1-bed apartment in Sampleton — UGX 60,000 a night · found online/);
    assert.doesNotMatch(open.message, /Hostville/, 'above the budget');
    assert.deepStrictEqual(state.sessionData.short_stay_followup.shown, ['ST-000902', 'ST-000901', 'ST-000903']);
    assert.strictEqual(state.sessionData.short_stay_followup.area, null);

    const one = await say('1');
    assert.match(one.message, /^🛏️ \*1-bed apartment in Sampleton\* \(ST-000902\) — UGX 60,000 a night/);
    assert.match(one.message, /use the post it came from: https:\/\/www\.youtube\.com\/watch\?v=test902/);
    assert.doesNotMatch(one.message, /What are you listing|How to list your property|owner of this property/);
    assert.strictEqual(state.step, 'main_menu');
  });
});

test('a number picks one of our hosts\' stays, with its date to check; a list of properties sent since is the one a number is about', async () => {
  await withStays(async () => {
    const now = new Date().toISOString();
    const sessionData = { short_stay_followup: { arrive: 'the 3rd', guests: 2, shown: ['ST-000904', 'ST-000902'], at: now } };
    const { state, say } = chat({ step: 'main_menu', sessionData });
    const two = await say('the first one');
    assert.match(two.message, /^🛏️ \*1-bed short stay in Hostville\* \(ST-000904\)/);
    assert.match(two.message, /Arriving the 3rd: a person on our team will check that date with the host and reply to you here\./);
    assert.ok(state.leads.some((params) => /Short stay picked on WhatsApp: ST-000904\./.test(String(params[4] || ''))), 'the team is asked to check it');
    assert.strictEqual(state.sessionData.short_stay_followup.picked, 'ST-000904');

    const later = { ...sessionData, last_results: ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'], last_results_shown: 2, last_results_at: new Date(Date.now() + 1000).toISOString() };
    assert.strictEqual(await route.handleShortStayPick({ phone: '', step: 'main_menu', text: '1', sessionData: later }), null);
    const old = { short_stay_followup: { ...sessionData.short_stay_followup, at: new Date(Date.now() - 7 * 3600 * 1000).toISOString() } };
    assert.strictEqual(await route.handleShortStayPick({ phone: '', step: 'main_menu', text: '1', sessionData: old }), null);
    assert.strictEqual(await route.handleShortStayPick({ phone: '', step: 'ownership', text: '1', sessionData }), null, 'an answer to one of our questions');
  });
});

test('how a list of stays is ordered, and what a list of stays looks like', () => {
  assert.strictEqual(route.stayListOrder([STAYS['ST-000902'], STAYS['ST-000901']]), 'cheapest');
  assert.strictEqual(route.stayListOrder([STAYS['ST-000904']]), 'hosts');
  assert.strictEqual(route.stayListOrder([STAYS['ST-000904'], STAYS['ST-000902']]), 'mixed');
  assert.strictEqual(route.isShortStayListText('🛏️ *Short stays on makaug*\nmakaug lists ...\n\n1. Studio in Testville — UGX 70,000 a night · found online\nhttps://makaug.com/short-term/studio-in-testville-st-000901'), true);
  assert.strictEqual(route.isShortStayListText('🔎 *2 homes to rent in Testville*\n\n*1.* House\nmakaug.com/p/abcdef12'), false);
});
