'use strict';

/**
 * The "WhatsApp us" buttons on makaug.com (2 Dec 2026).
 *
 * A visitor pressed "Continue on WhatsApp" on the page about the assistant and
 * sent the page's message, "I want to use the AI WhatsApp chatbot. Please help
 * me search property, list property, or get connected to support". The words
 * "list property" started the listing questions and the film on how to list;
 * she had come to look. Replayed, Advertise started a listing too, Careers was
 * read as a place, and a broker's profile offered to make the visitor an agent.
 * When she then typed "I am looking for a 2 bedroom house to rent in Ntinda",
 * the listing question was waiting and she was asked "What are you looking
 * for?", with everything she had said dropped.
 *
 * Every button's message names its page; the page is read first. Every name
 * and number here is made up.
 */
process.env.NODE_ENV = 'test';
process.env.LEAD_DESK_QUIET_HOURS = 'off';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const db = require('../config/database');
const route = require('../routes/whatsapp').__test;

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'assets/makaug-app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function siteContexts() {
  const start = app.indexOf('const PUBLIC_WHATSAPP_CONTEXTS = Object.freeze({');
  const end = app.indexOf('});', start) + 3;
  const sandbox = {};
  vm.runInNewContext(`${app.slice(start, end)}\nthis.contexts = PUBLIC_WHATSAPP_CONTEXTS;`, sandbox);
  return sandbox.contexts;
}

// The page each context's button is on (PAGE_ROUTE_MAP in assets/makaug-app.js).
const PAGES = {
  home: '/', sale: '/for-sale', rent: '/to-rent', students: '/student-accommodation', commercial: '/commercial', land: '/land',
  brokers: '/brokers', marketplace: '/marketplace', mortgage: '/mortgage', 'ai-chatbot': '/discover-ai-chatbot', about: '/about',
  advertise: '/advertise', 'how-it-works': '/how-it-works', careers: '/careers', help: '/help', safety: '/safety',
  fraud: '/anti-fraud', 'list-property': '/list-property',
  'broker-profile': '/agents/c0a00001-0000-4000-8000-000000000001', detail: '/property/c0000001-0000-4000-8000-000000000001'
};
const sent = (sentence, key) => `${sentence} Page: makaug.com${PAGES[key]}`;

// What the buttons wrote before 2 Dec 2026: pages people already have open still send it.
const BEFORE = {
  home: "Hi makaug, I'm on makaug.com and need property help. Please guide me with the best next step.",
  sale: "Hi makaug, I'm on the For Sale page and I'm looking for a home or investment property. Please help me find suitable options, confirm availability, and connect me with a trusted owner or broker.",
  rent: "Hi makaug, I'm on the To Rent page and I'm looking for a rental. Please help me with area, budget, bedrooms, availability, and viewing options.",
  students: "Hi makaug, I'm looking for student accommodation. Please help me find safe rooms near campus, with price, distance, rules, and availability.",
  commercial: "Hi makaug, I'm looking for commercial property for my business. Please help me with location, size, rent or sale price, and viewing options.",
  land: "Hi makaug, I'm looking for land or a plot. Please help me find available land listings, compare details, and contact the seller or broker safely.",
  brokers: "Hi makaug, I'm looking for a trusted broker or agent. Please help me find someone suitable for my area and property need.",
  mortgage: "Hi makaug, I need mortgage or affordability help. Please guide me on budget, deposit, monthly payments, and next steps.",
  'ai-chatbot': "Hi makaug, I want to use the AI WhatsApp chatbot. Please help me search property, list property, or get connected to support.",
  about: "Hi makaug, I'm learning about makaug.com and would like property help. Please guide me on the best next step.",
  advertise: "Hi makaug, I want to advertise or boost a property or brand campaign on makaug.com. Please share the options and next steps.",
  'how-it-works': "Hi makaug, I'm reading how makaug.com works. Please guide me through the right property journey.",
  careers: "Hi makaug, I'm interested in careers or field operations. Please tell me the next step.",
  help: "Hi makaug, I need help on makaug.com. Please connect me to support and guide me through the next step.",
  fraud: "Hi makaug, I want to report or check a suspicious property issue. Please help me review it safely.",
  'list-property': "Hi makaug, I want to list a property on makaug.com. Please help me choose the right listing path and prepare the details and photos.",
  'broker-profile': "Hi makaug, I'm viewing a broker profile on makaug.com. Please help me confirm the best way to contact this broker safely."
};

// What the assistant should make of each page's button, before and since.
const EXPECTED_INTENT = {
  home: 'greeting', sale: 'property_search', rent: 'property_search', students: 'property_search', commercial: 'property_search',
  land: 'property_search', brokers: 'agent_search', mortgage: 'mortgage_help', 'ai-chatbot': 'greeting', about: 'greeting',
  advertise: 'website_button', 'how-it-works': 'greeting', careers: 'website_button', help: 'support', fraud: 'report_listing',
  'list-property': 'property_listing', 'broker-profile': 'website_button'
};

function fastIntent(text) {
  const hints = route.fastWhatsappRuntimeHints({ text });
  return hints && hints.intent ? hints.intent.intent : '';
}

test('every button on the site writes one sentence', () => {
  const contexts = siteContexts();
  assert.strictEqual(Object.keys(contexts).length, 20);
  for (const [key, sentence] of Object.entries(contexts)) {
    assert.ok(/^Hi makaug, /.test(sentence), key);
    assert.strictEqual((sentence.match(/[.!?](?:\s|$)/g) || []).length, 1, `${key}: "${sentence}"`);
    assert.ok(sentence.length <= 95, `${key} is short enough to read before sending`);
    assert.ok(PAGES[key], `${key} has a page`);
  }
});

test('the page decides, for the buttons sent before and since', () => {
  const contexts = siteContexts();
  for (const [key, intent] of Object.entries(EXPECTED_INTENT)) {
    assert.strictEqual(fastIntent(sent(contexts[key], key)), intent, `${key}, as the site writes it now`);
    assert.strictEqual(fastIntent(sent(BEFORE[key], key)), intent, `${key}, as it was written before`);
  }
});

test('the four that went wrong: the chatbot page, Advertise, Careers and a broker\'s profile', () => {
  const contexts = siteContexts();
  for (const words of [contexts['ai-chatbot'], BEFORE['ai-chatbot']]) {
    const button = route.websiteButtonMessage(sent(words, 'ai-chatbot'));
    assert.deepStrictEqual({ ...button }, { route: 'welcome', page: '/discover-ai-chatbot', agentId: '', own: '' });
    assert.notStrictEqual(fastIntent(sent(words, 'ai-chatbot')), 'property_listing', 'not the listing questions');
  }
  for (const key of ['advertise', 'careers']) {
    for (const words of [contexts[key], BEFORE[key]]) {
      const button = route.websiteButtonMessage(sent(words, key));
      assert.strictEqual(button.route, key);
      assert.strictEqual(button.own, '', `nothing of the site's taken for the visitor's: ${words}`);
    }
  }
  const profile = 'Hi makaug, I\'m viewing the broker profile for Kato Daniel at Kato Homes. They appear to cover Kampala, Wakiso. Please help me confirm the best way to contact them safely. https://makaug.com/a/kato Page: makaug.com/agents/c0a00001-0000-4000-8000-000000000001';
  for (const text of [profile, sent(contexts['broker-profile'], 'broker-profile'), sent(BEFORE['broker-profile'], 'broker-profile')]) {
    const button = route.websiteButtonMessage(text);
    assert.strictEqual(button.route, 'broker_contact');
    assert.strictEqual(button.agentId, 'c0a00001-0000-4000-8000-000000000001');
    assert.strictEqual(button.own, '');
    assert.notStrictEqual(fastIntent(text), 'agent_registration', 'not "join makaug as an agent"');
  }
  // The chatbot page's link as it stood in the HTML, before its script runs.
  assert.strictEqual(route.websiteButtonMessage('Hello makaug, I want to use the AI chatbot').route, 'welcome');
  assert.ok(html.includes('text=Hi%20makaug%2C%20I%27d%20like%20to%20use%20the%20makaug%20WhatsApp%20assistant.%20Page%3A%20makaug.com%2Fdiscover-ai-chatbot'));
});

test('what the visitor types into a button\'s message is theirs, and is read', () => {
  const contexts = siteContexts();
  const asked = `${contexts['ai-chatbot']} Do you have houses to rent in Kira? Page: makaug.com/discover-ai-chatbot`;
  const button = route.websiteButtonMessage(asked);
  assert.strictEqual(button.own, 'Do you have houses to rent in Kira?');
  assert.strictEqual(route.websiteButtonDecides(button), false, 'their question is answered, not the page');
  const hints = route.fastWhatsappRuntimeHints({ text: asked }).intent;
  assert.strictEqual(hints.intent, 'property_search');
  assert.strictEqual(hints.entities.area, 'Kira');
  // On Advertise and Careers the page still answers, and their words go to the team.
  const advert = route.websiteButtonMessage(`${contexts.advertise} I have 3 apartments in Kololo. Page: makaug.com/advertise`);
  assert.strictEqual(advert.own, 'I have 3 apartments in Kololo');
  assert.strictEqual(route.websiteButtonDecides(advert), true);
  // A page the buttons above do not cover is left to the rules that read it.
  assert.strictEqual(route.websiteButtonMessage(sent(contexts.rent, 'rent')), null);
  assert.strictEqual(route.websitePrefillSearchText(sent(contexts.rent, 'rent')), 'property to rent');
  assert.strictEqual(route.websitePrefillSearchText(`${contexts.land} Page: makaug.com/land/nansana-wakiso`), 'land for sale in Nansana Wakiso');
});

test('a search tapped on the chatbot page goes to WhatsApp as that search', () => {
  const start = app.indexOf('const DISCOVER_CHIPS = [');
  const end = app.indexOf('function aiDemoTime()', start);
  const extra = app.slice(app.indexOf('var discoverChipPicked = "";'), app.indexOf('/** A chip the visitor tapped:'));
  const sandbox = { aiTr: (key) => key };
  vm.runInNewContext(`${app.slice(start, end)}\n${extra}\nthis.chips = DISCOVER_CHIPS; this.sentence = discoverChipWhatsappSentence;`, sandbox);
  const expected = {
    'rent-ntinda': { intent: 'property_search', area: 'Ntinda', type: 'rent' },
    'buy-kira': { intent: 'property_search', area: 'Kira', type: 'sale' },
    'land-mukono': { intent: 'property_search', area: 'Mukono', type: 'land' },
    'rent-kololo': { intent: 'property_search', area: 'Kololo', type: 'rent' },
    'commercial-kampala': { intent: 'property_search', type: 'commercial' }
  };
  for (const chip of sandbox.chips) {
    const sentence = sandbox.sentence(chip);
    if (chip.kind === 'broker') {
      assert.strictEqual(sentence, '', 'the broker chip opens the brokers page\'s own message');
      continue;
    }
    assert.match(sentence, /^Hi makaug, I'm looking for .+ (?:in|near) [A-Z][a-z]+\.$/, chip.id);
    const message = `${sentence} Page: makaug.com/discover-ai-chatbot`;
    assert.strictEqual(route.websiteButtonDecides(route.websiteButtonMessage(message)), false, `${chip.id} is read as their search`);
    const want = expected[chip.id];
    if (!want) continue;
    const hints = route.fastWhatsappRuntimeHints({ text: message }).intent;
    assert.strictEqual(hints.intent, want.intent, chip.id);
    if (want.area) assert.strictEqual(hints.entities.area, want.area, chip.id);
    assert.strictEqual(hints.entities.listing_type, want.type, chip.id);
  }
  // Only a chip they tapped themselves: the one shown when the page opens is ours.
  assert.match(app, /var discoverChipPicked = "";/);
  assert.match(app, /if \(contextKey === "ai-chatbot" && discoverChipPicked\)/);
  const page = html.slice(html.indexOf('id="page-ai-chatbot"'), html.indexOf('id="ai-cta-btn"'));
  assert.strictEqual((page.match(/onclick="pickDiscoverChip\('/g) || []).length, 14);
  assert.ok(!page.includes('onclick="loadDiscoverChip('));
});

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

test('a search typed while "What are you listing?" waits is searched, with everything it says', async () => {
  const said = 'I am looking for a 2 bedroom house to rent in Ntinda';
  const searches = [];
  await withDb((sql, params) => {
    if (/FROM properties p/i.test(sql) && /status = 'approved'/i.test(sql)) searches.push(params);
    return null;
  }, async () => {
    const intent = route.fastWhatsappRuntimeHints({ text: said }).intent;
    assert.strictEqual(intent.intent, 'property_search');
    const session = { phone: '256700000965', current_step: 'listing_type', session_data: {}, listing_draft: {}, language: 'en' };
    const reply = await route.processMessage('256700000965', said, null, null, { session, language: 'en', intent });
    assert.strictEqual(reply.nextStep, 'main_menu');
    assert.doesNotMatch(reply.message, /What are you looking for\?/, 'not asked again what they had just said');
    assert.match(reply.message, /Ntinda/);
    assert.ok(searches.some((params) => params.includes('rent')), 'searched for a place to rent');
    assert.ok(searches.some((params) => params.some((value) => value === 2 || value === '2')), 'with the two bedrooms');

    // Said without "I am looking for", as the apology to the visitor suggests:
    // it names a place, so it is searched too.
    searches.length = 0;
    const short = '2 bedroom to rent in Ntinda under 1m';
    const shortIntent = route.fastWhatsappRuntimeHints({ text: short }).intent;
    const shortReply = await route.processMessage('256700000965', short, null, null, { session, language: 'en', intent: shortIntent || { intent: 'property_search', confidence: 0.9, entities: {} } });
    assert.strictEqual(shortReply.nextStep, 'main_menu');
    assert.doesNotMatch(shortReply.message, /What are you looking for\?/);
    assert.match(shortReply.message, /Ntinda/);
    assert.ok(searches.some((params) => params.includes('rent')), 'searched for a place to rent');

    // A choice is still a choice, and a listing is still a listing.
    const two = await route.processMessage('256700000965', '2', null, null, { session, language: 'en', intent: route.fastWhatsappRuntimeHints({ text: '2' }).intent });
    assert.strictEqual(two.nextStep, 'ownership');
    const forRent = await route.processMessage('256700000965', 'For rent', null, null, { session, language: 'en', intent: { intent: 'property_search', confidence: 0.9, entities: { listing_type: 'rent' } } });
    assert.strictEqual(forRent.nextStep, 'ownership', '"For rent" answers "What are you listing?"');
    // The search's bookkeeping runs after the reply: let it finish on the stand-in database.
    await new Promise((resolve) => setTimeout(resolve, 150));
  });
});

test('the chatbot page\'s button in the middle of the listing questions is a fresh start', async () => {
  const contexts = siteContexts();
  const text = sent(contexts['ai-chatbot'], 'ai-chatbot');
  await withDb(() => null, async () => {
    const intent = route.fastWhatsappRuntimeHints({ text }).intent;
    const session = { phone: '256700000966', current_step: 'listing_type', session_data: {}, listing_draft: {}, language: 'en' };
    const reply = await route.processMessage('256700000966', text, null, null, { session, language: 'en', intent });
    assert.strictEqual(reply.nextStep, 'main_menu');
    assert.match(reply.message, /2️⃣ Search for a property/);
    assert.doesNotMatch(reply.message, /What are you listing/);
  });
});

test('the answers: the welcome, a broker\'s number, advertising and careers go to a person', async () => {
  const originalQuery = db.query;
  const seen = [];
  db.query = async (sql, params = []) => {
    const text = String(sql);
    seen.push({ sql: text, params });
    if (/FROM agents\s+WHERE id = \$1::uuid AND status = 'approved'/.test(text)) {
      return params[0] === 'c0a00001-0000-4000-8000-000000000001'
        ? { rows: [{ id: params[0], full_name: 'Kato Daniel', company_name: 'Kato Homes', phone: '0700000201', whatsapp: '', districts_covered: ['Kampala', 'Wakiso'] }] }
        : { rows: [] };
    }
    return { rows: [] };
  };
  try {
    const welcome = await route.websiteButtonReply({ phone: '256700000961', button: { route: 'welcome' } });
    assert.strictEqual(welcome.nextStep, 'main_menu');
    assert.match(welcome.message, /1️⃣ List my property/);
    assert.match(welcome.message, /2️⃣ Search for a property/);

    const broker = await route.websiteButtonReply({ phone: '256700000962', button: { route: 'broker_contact', agentId: 'c0a00001-0000-4000-8000-000000000001' } });
    assert.strictEqual(broker.nextStep, 'main_menu');
    assert.match(broker.message, /\*Kato Daniel\* · Kato Homes/);
    assert.match(broker.message, /Covers Kampala, Wakiso/);
    assert.match(broker.message, /wa\.me\/256700000201\?text=Hi%20Kato%20Daniel%2C%20I%20found%20your%20profile%20on%20makaug\.com\./);
    assert.match(broker.message, /Or call \+256 700 000 201/);
    assert.match(broker.message, /Before you pay anyone, anything/);
    assert.doesNotMatch(broker.message, /Join makaug as an agent/);

    const gone = await route.websiteButtonReply({ phone: '256700000963', button: { route: 'broker_contact', agentId: '00000000-0000-4000-8000-00000000dead' } });
    assert.strictEqual(gone.nextStep, 'agent_area', 'a profile no longer live: find them somebody who is');

    for (const [kind, title] of [['advertise', 'Advertising'], ['careers', 'Working with makaug']]) {
      seen.length = 0;
      const reply = await route.websiteButtonReply({ phone: '256700000964', button: { route: kind, own: '' } });
      assert.match(reply.message, new RegExp(title));
      assert.match(reply.message, /A person from our team|a person from our team/);
      assert.doesNotMatch(reply.message, /What are you listing|on my map/);
      const handover = seen.find((call) => /whatsapp_conversation_state/i.test(call.sql) && call.params.some((value) => /needs_human/.test(String(value))));
      assert.ok(handover, `${kind}: what they send next goes to a person`);
      assert.ok(handover.params.some((value) => /asked_for_person/.test(String(value))), `${kind}: MENU still brings the assistant back`);
    }
  } finally {
    db.query = originalQuery;
  }
});
