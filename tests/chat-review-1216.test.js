'use strict';

/**
 * 16 Dec 2026, the review of the afternoon of 15 Dec and the night after.
 *
 * 1. Fourteen agents who had not paid were taken off under "They're leaving:
 *    cancelled or won't pay". One wrote "What's the problem" and was told
 *    "You left makaug as an agent on 15 Dec". He chose to rejoin, was sent
 *    "To rejoin, pay UGX 50,000 here", asked "50k for how long", and that
 *    was passed to the team and waited all night.
 * 2. "We have a school how do you advertise for a school" got the listing
 *    questions and the five-minute film.
 * 3. A renter sent a photo of a house with "This house is for you" and got
 *    the same Nansana homes she had been sent three minutes before.
 * 4. A voice note from a member of staff, heard as "um...", got the customer
 *    menu.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const test = require('node:test');
const assert = require('node:assert');

const db = require('../config/database');
const billing = require('../services/billingOpsService');
const desk = require('../services/leadDeskService');
const whatsapp = require('../routes/whatsapp');
const t = whatsapp.__test;

const AGENT_PHONE = '256700000816';
const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString();

function removedAgent(snapshot = {}) {
  return {
    id: '0a0a0a0a-0000-4000-8000-000000000816',
    full_name: 'Testa Royal Estates',
    greeting_name: 'Testa',
    phone: `+${AGENT_PHONE}`,
    whatsapp: `+${AGENT_PHONE}`,
    status: 'suspended',
    makaug_agent_number: 'MKA-AG-0000816',
    removed_at: '2026-12-15T16:05:00Z',
    removed_reason: "They're leaving: cancelled or won't pay",
    removal_snapshot: { reason_code: 'cancelled', ...snapshot }
  };
}

async function withRemovedAgent(agent, run) {
  const saved = { query: db.query, send: billing.sendRejoinMessage, team: desk.sendToTeam };
  const team = [];
  db.query = async (sql, params = []) => {
    const s = String(sql);
    if (/FROM agents\s+WHERE RIGHT\(REGEXP_REPLACE\(COALESCE\(whatsapp/i.test(s)) return { rows: [agent] };
    if (/UPDATE agents SET removal_snapshot/i.test(s)) Object.assign(agent.removal_snapshot, JSON.parse(params[1]));
    return { rows: [] };
  };
  billing.sendRejoinMessage = async () => ({ status: 'queued' });
  desk.sendToTeam = async (_db, body, kind) => { team.push({ body, kind }); return []; };
  whatsapp.__test.formerAgentAckedAt?.clear?.();
  try {
    return await run({ team });
  } finally {
    db.query = saved.query;
    billing.sendRejoinMessage = saved.send;
    desk.sendToTeam = saved.team;
    const words = whatsapp.__test.formerAgentWords;
    if (words) for (const [key, entry] of words) { clearTimeout(entry.timer); words.delete(key); }
  }
}

function withDb(fn) {
  const saved = { query: db.query, getClient: db.getClient };
  const query = async () => ({ rows: [], rowCount: 0 });
  db.query = query;
  db.getClient = async () => ({ query, release: () => {} });
  return Promise.resolve(fn()).finally(() => { db.query = saved.query; db.getClient = saved.getClient; });
}

const sessionAt = (step = 'main_menu', data = {}, phone = '256700000454') => ({
  phone,
  current_step: step,
  language: 'en',
  listing_draft: {},
  session_data: data,
  last_message_at: new Date(Date.now() - 3 * 60 * 1000).toISOString()
});

test('"What\'s the problem" from an agent taken off for the plan: told the plan was not renewed, never that he left', async () => {
  const agent = removedAgent();
  await withRemovedAgent(agent, async () => {
    const reply = await t.removedAgentReply({ phone: AGENT_PHONE, body: "What's the problem", hasMedia: false });
    assert.match(reply.message, /^Hi Testa, welcome back 👋\n\nYour makaug agent account was closed on 15 Dec because the monthly plan wasn't renewed, but we'd love to have you back\./);
    assert.doesNotMatch(reply.message, /You left makaug/);
    assert.match(reply.message, /1️⃣ Look for a property\n2️⃣ Rejoin as an agent/);
  });
});

test('"50k for how long" after the payment link: answered, a month, with the way back, and not left for the team', async () => {
  const agent = removedAgent({
    welcome_back_at: hoursAgo(0.05),
    former_agent_choice: 'rejoin',
    former_agent_choice_at: hoursAgo(0.04),
    rejoin_sent_at: hoursAgo(0.04)
  });
  await withRemovedAgent(agent, async ({ team }) => {
    const reply = await t.removedAgentReply({ phone: AGENT_PHONE, body: '50k for how long', hasMedia: false });
    assert.match(reply.message, /^💳 It is UGX 50,000 a month, not per advert\./);
    assert.match(reply.message, /Your payment page is the link we sent you\. As soon as it's paid, your profile and earlier listings go straight back up\./);
    assert.doesNotMatch(reply.message, /passed your message to our team/);
    assert.ok(!team.some((note) => note.kind === 'former_agent_asked'), 'nothing waiting for the team');
    assert.strictEqual((whatsapp.__test.formerAgentWords || new Map()).size, 0);
  });
  // Without a payment link yet, REJOIN is how to get one (a number is only read after the welcome back).
  assert.match(t.formerAgentFeeReply(removedAgent(), 'Is the 50,000 monthly?'), /Reply \*REJOIN\*, and I'll send you your payment page\./);
  assert.strictEqual(t.formerAgentFeeReply(removedAgent(), 'What is the problem'), '');
});

test('"how long" is a fee question for an approved agent too, and the rejoin note says the payment is monthly', () => {
  assert.match(t.agentFeeQuestionReply({ full_name: 'Testa Agent' }, '50k for how long'), /It is UGX 50,000 a month in total, not per advert\./);
  assert.strictEqual(t.agentFeeQuestionReply({ full_name: 'Testa Agent' }, 'how long until my house is live'), '');
  const note = billing.rejoinMessage({ agent: { full_name: 'Testa Agent' }, fee: 50000, payLink: 'https://makaug.com/pay/MKTEST16', callBack: 'Ronald' });
  assert.match(note, /To rejoin, pay UGX 50,000 for your first month here: https:\/\/makaug\.com\/pay\/MKTEST16/);
});

test('a school asking how to advertise hears about adverts, not the listing questions', async () => {
  for (const [said, thing] of [
    ['We have a school how do you advertise for a school ', 'school'],
    ['How can I advertise my business?', 'business'],
    ['I want to promote our products on your site', 'products']
  ]) {
    assert.strictEqual(t.businessToAdvertise(said), thing, said);
  }
  for (const said of ['I want to advertise my school for sale', 'We have a school land to sell, how do I advertise', 'advertise my house', 'I want to advertise', 'Can I advertise my hostel', 'school fees for my son']) {
    assert.strictEqual(t.businessToAdvertise(said), '', said);
  }
  await withDb(async () => {
    const reply = await t.processMessage('256700000454', 'We have a school how do you advertise for a school ', null, null, { session: sessionAt('main_menu'), language: 'en' });
    assert.match(reply.message, /\*Advertising\*/);
    assert.match(reply.message, /you can advertise your school on it too/);
    assert.match(reply.message, /makaug\.com\/advertise/);
    assert.match(reply.message, /Selling or letting a building or land instead\? Reply \*MENU\* and choose 1 to list it\./);
    assert.doesNotMatch(reply.message, /What are you listing/);
  });
});

test('a photo with "This house is for you" asks for its link, and is not searched again', async () => {
  const listed = {
    last_results: ['0b3d99fe-0000-4000-8000-000000000001', '96d9e54f-0000-4000-8000-000000000002', '0aa79eeb-0000-4000-8000-000000000003'],
    last_results_at: new Date(Date.now() - 3 * 60 * 1000).toISOString(),
    last_search: { searchType: 'rent', area: 'Nansana', at: new Date(Date.now() - 3 * 60 * 1000).toISOString() }
  };
  await withDb(async () => {
    const reply = await t.processMessage('256700000779', 'This house is for you ', 'https://example.test/photo.jpg', null, {
      session: sessionAt('main_menu', listed, '256700000779'),
      language: 'en',
      mediaType: 'image',
      photoCandidates: [{ url: 'https://example.test/photo.jpg' }]
    });
    assert.strictEqual(reply.message, t.photoQuestionReply());
    assert.doesNotMatch(reply.message, /Here is what I have|Nansana/);
  });
  for (const said of ['Is this house yours?', 'How much is this?', 'Is it still available', 'Is this your house?']) {
    assert.strictEqual(t.asksAboutTheirPhoto({ text: said, mediaUrl: 'https://example.test/p.jpg', mediaType: 'image' }), true, said);
  }
  // Somebody's own property, an advert with its price, or no photo at all: not this question.
  for (const [said, type, url] of [
    ['This is my house', 'image', 'https://example.test/p.jpg'],
    ['This house is for sale in Kira 300m', 'image', 'https://example.test/p.jpg'],
    ['Plot 50x100 is it available', 'image', 'https://example.test/p.jpg'],
    ['This house is for you', 'audio', 'https://example.test/v.ogg'],
    ['This house is for you', '', '']
  ]) {
    assert.strictEqual(t.asksAboutTheirPhoto({ text: said, mediaUrl: url, mediaType: type }), false, said);
  }
});

test('one of ours whose voice note is not understood gets the staff menu, never the customer menu', async () => {
  const staff = { employee_intake_last_completed_at: hoursAgo(30), employee_role: 'staff' };
  await withDb(async () => {
    const reply = await t.processMessage('256700000302', 'um...', null, null, {
      session: sessionAt('main_menu', staff, '256700000302'),
      language: 'en',
      transcript: 'um...',
      mediaType: 'audio'
    });
    assert.match(reply.message, /^I couldn't tell what you need from that\. Type it in a few words, or use the staff menu:/);
    assert.match(reply.message, /\*Staff menu\*/);
    assert.doesNotMatch(reply.message, /I can help with that/);
    // In customer mode they asked to be treated as a customer.
    assert.strictEqual(t.staffNotCustomer('256700000302', sessionAt('main_menu', { ...staff, staff_customer_mode: true }, '256700000302')), false);
    // A customer's is unchanged.
    const customer = await t.processMessage('256700000123', 'um...', null, null, {
      session: sessionAt('main_menu', {}, '256700000123'),
      language: 'en',
      transcript: 'um...',
      mediaType: 'audio'
    });
    assert.doesNotMatch(customer.message, /Staff menu/);
  });
});

// ------------------------------------------------- the whole runtime, as sent

function runtimeDb() {
  const sessions = new Map();
  const controls = [];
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
    if (/whatsapp_conversations/i.test(text) && /needs_human/.test(JSON.stringify(params || []))) controls.push(params);
    return { rows: [] };
  }
  return { sessions, controls, query };
}

test('as it came in: "Hi", then the school\'s question, is answered about adverts', async () => {
  const fake = runtimeDb();
  const saved = { query: db.query, getClient: db.getClient };
  db.query = fake.query;
  db.getClient = async () => ({ query: fake.query, release() {} });
  try {
    const phone = '+256700000454';
    await t.processInboundRuntime({ phone, body: 'Hi', provider: 'whatsapp_web', metadata: { contact_name: 'Testa School' } });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const result = await t.processInboundRuntime({ phone, body: 'We have a school how do you advertise for a school ', provider: 'whatsapp_web', metadata: { contact_name: 'Testa School' } });
    assert.match(result.message, /you can advertise your school on it too/);
    assert.doesNotMatch(result.message, /What are you listing/);
  } finally {
    db.query = saved.query;
    db.getClient = saved.getClient;
  }
});
