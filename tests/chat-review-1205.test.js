'use strict';

/**
 * The chats and messages of the night of 4 Dec and the morning of 5 Dec 2026
 * (the owner: "What happened? What can we learn? ... make sure that we learn
 * for the future").
 *
 * 1. A website visitor's very first message, sent from the homepage's
 *    "WhatsApp us" ("I need help with a property"), got the short menu: no
 *    welcome film and no fuller menu, which every other first hello gets.
 * 2. Back seven hours later, he was asked "Welcome back: carry on?" with the
 *    question he had left squashed onto one line and cut off mid-word
 *    ("...6️⃣ Short stays (by the night) S...").
 * 3. On their last free day, new agents with nothing on their page were told
 *    "To keep your profile and listings live, the subscription is UGX 50,000
 *    a month". Nine of the eleven agents on the team's payment list that
 *    morning had never posted a property, and the list did not say so.
 * 4. An agent given two more free days after "Your free trial on makaug ends
 *    today" would have had the very same words again when those ran out.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const db = require('../config/database');
const route = require('../routes/whatsapp').__test;
const billing = require('../services/billingOpsService');
const handoff = require('../services/leadHandoffService');

const HOMEPAGE = 'Hi makaug, I need help with a property. Page: makaug.com/';

async function withDb(handler, run) {
  const saved = { query: db.query, getClient: db.getClient };
  db.query = async (sql, params = []) => (await handler(String(sql), params)) || { rows: [] };
  db.getClient = async () => ({ query: db.query, release() {} });
  try {
    return await run();
  } finally {
    db.query = saved.query;
    db.getClient = saved.getClient;
  }
}

test("the homepage's WhatsApp button is a hello: the first one gets the welcome film and the fuller menu", async () => {
  assert.strictEqual(route.isGenericWebsiteHelpLaunch(HOMEPAGE), true);
  let wroteBefore = false;
  const handler = (sql) => (/FROM whatsapp_messages/.test(sql) ? { rows: wroteBefore ? [{ one: 1 }] : [] } : { rows: [] });
  const session = { phone: '256700000991', current_step: 'greeting', session_data: { contact_name: 'Testa Visitor' }, listing_draft: {}, language: 'en' };
  await withDb(handler, async () => {
    const first = await route.processMessage('256700000991', HOMEPAGE, null, null, { session, language: 'en', waMessageId: 'wamid.home-1' });
    assert.strictEqual(first.welcomeFilm, true, 'the welcome film goes ahead of it');
    assert.strictEqual(first.message, route.firstHelloMessage('en'));
    assert.strictEqual(first.nextStep, 'main_menu');

    wroteBefore = true;
    const again = await route.processMessage('256700000991', HOMEPAGE, null, null, { session: { ...session, current_step: 'main_menu' }, language: 'en', waMessageId: 'wamid.home-2' });
    assert.ok(!again.welcomeFilm, 'somebody who has written before gets no film');
    assert.match(again.message, /What can I help you with\?/, 'the short menu');
    assert.doesNotMatch(again.message, /Testa/, 'and is not greeted by the name WhatsApp shows');
  });
});

test('"Welcome back" shows the question as it was asked, one option to a line, never cut mid-word', async () => {
  const brief = route.stepReminderBrief('en', 'listing_type');
  assert.strictEqual(brief, [
    '🏠 What are you listing?',
    '1️⃣ House/Property for SALE',
    '2️⃣ House/Property for RENT',
    '3️⃣ Land/Plot',
    '4️⃣ Student accommodation',
    '5️⃣ Commercial property',
    '6️⃣ Short stays (by the night)'
  ].join('\n'));
  const prompt = route.idleResumePrompt('en', 'listing_type');
  assert.match(prompt, /\*CONTINUE\* - carry on\n🏠 What are you listing\?\n1️⃣ House\/Property for SALE\n/);
  assert.match(prompt, /\n6️⃣ Short stays \(by the night\)\n\n\*MENU\* - start again/);
  assert.doesNotMatch(prompt, /\.\.\.|…/);
  assert.doesNotMatch(prompt, /ordinary listers pay/, 'not the notes under the question');

  const steps = ['choose_language', 'listing_type', 'ownership', 'title', 'district', 'area', 'price', 'bedrooms', 'description', 'photos',
    'ask_deposit', 'ask_contract', 'ask_university', 'ask_distance', 'ask_public_name', 'confirm_whatsapp_contact', 'ask_contact_method',
    'ask_contact_value', 'ask_id_number', 'ask_selfie', 'ask_terms', 'investment_brief', 'ask_phone', 'search_type', 'search_area', 'agent_area', 'verify_otp'];
  for (const lang of ['en', 'lg', 'sw']) {
    for (const step of steps) {
      const said = route.stepReminderBrief(lang, step);
      assert.ok(said.length > 0 && said.length <= 360, `${lang} ${step}: ${said.length}`);
      assert.doesNotMatch(said, /\.\.\.$/, `${lang} ${step} is not cut off`);
    }
  }
  // One very long line is cut at a word.
  const long = route.stepReminderBrief('en', 'no_such_step');
  assert.ok(long.length <= 360);

  // Back seven hours later from the same button, part-way through listing:
  // asked whether to carry on, with the question readable.
  await withDb(() => ({ rows: [] }), async () => {
    const session = {
      phone: '256700000992',
      current_step: 'listing_type',
      last_message_at: new Date(Date.now() - 7 * 3600000).toISOString(),
      session_data: {},
      listing_draft: {},
      language: 'en'
    };
    const back = await route.processMessage('256700000992', HOMEPAGE, null, null, { session, language: 'en', waMessageId: 'wamid.home-3' });
    assert.match(back.message, /\*Welcome back\*/);
    assert.match(back.message, /\n3️⃣ Land\/Plot\n/);
    assert.doesNotMatch(back.message, /\.\.\.|…/);
    assert.strictEqual(back.nextStep, 'listing_type');
  });
});

const settings = { agent_fee: { monthly_ugx: 50000 } };
const trialAgent = { id: 'c0a00011-0000-4000-8000-000000000011', full_name: 'Testa Homes', fee_offer_mode: 'free_period', fee_offer_until: '2026-12-06', paid_until: '2026-12-06', billing_reminder_log: {} };

test('the last free day of an agent with nothing on their page helps them post, and asks for no money yet', () => {
  assert.strictEqual(billing.EMPTY_PAGE_TRIAL_END, 'help_first');
  const today = billing.buildAgentBillingMessage('due_today', { agent: trialAgent, settings, extra: { emptyPage: true } });
  assert.match(today, /^Hi Testa 👋\n\nYour free days on makaug end \*today\*, and your page has no properties on it yet, so let's get your first one up\./);
  assert.match(today, /1️⃣ Send photos or a short video of one property\.\n2️⃣ With them, write what it is, the area and the price\./);
  assert.match(today, /Reply \*HELP\* and Ronald from our team will get back to you\./);
  assert.match(today, /Phillip, makaug\.com$/);
  assert.doesNotMatch(today, /listings live|UGX 50,000|makaug\.com\/pay|MoMo/, 'no listings to keep live, and no money asked yet');
  const before = billing.buildAgentBillingMessage('pre_due', { agent: trialAgent, settings, extra: { emptyPage: true } });
  assert.match(before, /end on \*Sun 6 Dec\*, and your page has no properties on it yet/);

  // The owner's other choice asks for the money, in words true of an empty page.
  const asking = billing.emptyPageTrialEndMessage('due_today', { agent: trialAgent, fee: 50000, howToPay: '📱 Pay with MTN MoMo', askPayment: true });
  assert.match(asking, /To stay on makaug after today, the agent plan is UGX 50,000 a month\.\n📱 Pay with MTN MoMo/);
  assert.doesNotMatch(asking, /listings live/);

  // An agent with properties up is asked as before.
  const live = billing.buildAgentBillingMessage('due_today', { agent: trialAgent, settings, payLink: 'https://makaug.com/pay/MKTEST01' });
  assert.match(live, /Your free trial on makaug ends \*today\*\.\nTo keep your profile and listings live, the subscription is UGX 50,000 a month\./);
});

test('given more free days after being told they end, an agent is never sent the same words again', () => {
  const extended = { ...trialAgent, billing_reminder_log: { 'due_today:2026-12-04': { at: '2026-12-04T06:01:00Z' } } };
  assert.strictEqual(billing.trialEndToldBefore(trialAgent), false);
  assert.strictEqual(billing.trialEndToldBefore({ ...trialAgent, billing_reminder_log: { 'pre_due:2026-12-06': {} } }), false, 'a reminder before the same end date is not an extension');
  assert.strictEqual(billing.trialEndToldBefore(extended), true);
  const first = billing.buildAgentBillingMessage('due_today', { agent: { ...trialAgent, paid_until: '2026-12-04', fee_offer_until: '2026-12-04' }, settings, payLink: 'https://makaug.com/pay/MKTEST01' });
  const second = billing.buildAgentBillingMessage('due_today', { agent: extended, settings, payLink: 'https://makaug.com/pay/MKTEST01' });
  assert.match(second, /Your extra free days on makaug end \*today\*\./);
  assert.notStrictEqual(first.split('\n')[2], second.split('\n')[2]);
  const empty = billing.buildAgentBillingMessage('due_today', { agent: extended, settings, extra: { emptyPage: true } });
  assert.match(empty, /Your extra free days on makaug end \*today\*, and your page still has no properties on it/);
});

test('what is on the page decides the message that goes, and whether a payment card goes with it', async () => {
  const delivered = [];
  const saved = { text: handoff.deliverWhatsapp, image: handoff.deliverWhatsappWithImage };
  handoff.deliverWhatsapp = async (input) => { delivered.push({ ...input, image: '' }); return { status: 'queued' }; };
  handoff.deliverWhatsappWithImage = async (input) => { delivered.push({ ...input }); return { status: 'queued' }; };
  let page = { live: 0, waiting: 0, sent: 0 };
  const agentRow = { ...trialAgent, phone: '+256700000993', whatsapp: '+256700000993', status: 'approved', fee_exempt: false };
  const handler = (sql) => {
    if (/FROM agents WHERE id = \$1::uuid/.test(sql)) return { rows: [agentRow] };
    if (/FROM properties\s+WHERE agent_id = \$1::uuid/.test(sql)) return { rows: [page] };
    return { rows: [] };
  };
  const realNow = Date.now;
  try {
    await withDb(handler, async () => {
      const empty = await billing.sendAgentBillingMessage(db, { agentId: agentRow.id, kind: 'due_today', actor: 'scheduler' });
      assert.match(empty.text, /your page has no properties on it yet/);
      assert.strictEqual(delivered[0].image || '', '', 'no payment card with it');
      assert.doesNotMatch(delivered[0].body, /makaug\.com\/pay/);

      page = { live: 0, waiting: 2, sent: 2 };
      const waiting = await billing.sendAgentBillingMessage(db, { agentId: agentRow.id, kind: 'due_today', actor: 'scheduler', force: true });
      assert.doesNotMatch(waiting.text, /no properties on it/, 'properties waiting for review are not an empty page');

      page = { live: 3, waiting: 0, sent: 3 };
      const live = await billing.sendAgentBillingMessage(db, { agentId: agentRow.id, kind: 'due_today', actor: 'scheduler', force: true });
      assert.match(live.text, /To keep your profile and listings live/);
    });
  } finally {
    handoff.deliverWhatsapp = saved.text;
    handoff.deliverWhatsappWithImage = saved.image;
    Date.now = realNow;
  }
  assert.deepStrictEqual(billing.pageIsEmpty(null), false, 'when it cannot be told, the usual message');
  assert.strictEqual(await billing.agentPageCounts({ query: async () => { throw new Error('away'); } }, trialAgent.id), null);
});

test("the team's payment list says what is on each new agent's page", async () => {
  const today = require('../services/revenueService').kampalaDate();
  const addDays = require('../services/revenueService').addDays;
  const rows = [
    { id: 'c0a00021-0000-4000-8000-000000000021', full_name: 'Empty Page', whatsapp: '…021', fee_offer_mode: 'free_period', fee_offer_until: addDays(today, -1), paid_until: addDays(today, -1), fee_offer_at: new Date().toISOString() },
    { id: 'c0a00022-0000-4000-8000-000000000022', full_name: 'Four Live', whatsapp: '…022', fee_offer_mode: 'pay_later', fee_offer_until: null, paid_until: null, fee_offer_at: new Date(Date.now() - 2 * 86400000).toISOString() },
    { id: 'c0a00023-0000-4000-8000-000000000023', full_name: 'In Review', whatsapp: '…023', fee_offer_mode: 'free_period', fee_offer_until: today, paid_until: today, fee_offer_at: new Date().toISOString() }
  ];
  const pages = [
    { agent_id: 'c0a00022-0000-4000-8000-000000000022', live: 4, waiting: 0, sent: 4 },
    { agent_id: 'c0a00023-0000-4000-8000-000000000023', live: 0, waiting: 1, sent: 1 }
  ];
  let asked = null;
  const fake = { async query(sql, args) {
    if (/FROM agents/.test(sql)) return { rows };
    if (/FROM properties/.test(sql)) { asked = args; return { rows: pages }; }
    return { rows: [] };
  } };
  const list = await billing.listAgentTrials(fake);
  assert.deepStrictEqual(asked[0].sort(), rows.map((r) => r.id).sort(), 'one look for all of them');
  const line = (name) => billing.formatTrialLine(list.find((r) => r.name === name));
  assert.match(line('Empty Page'), / · nothing posted yet/);
  assert.match(line('Four Live'), / · 4 live/);
  assert.match(line('In Review'), / · 1 waiting for review/);
  const digest = billing.buildTrialDigest(list);
  assert.match(digest, /📭 1 of these 3 has not posted a single property yet\. Help them post their first one \(a call works best\) before asking them to pay\./);

  // When the properties cannot be counted, the list says nothing about them.
  const blind = await billing.listAgentTrials({ async query(sql) { if (/FROM agents/.test(sql)) return { rows }; if (/FROM properties/.test(sql)) throw new Error('away'); return { rows: [] }; } });
  assert.doesNotMatch(billing.formatTrialLine(blind[0]), /posted|live|review/);
  assert.doesNotMatch(billing.buildTrialDigest(blind), /📭/);
});
