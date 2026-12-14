'use strict';

/**
 * 14 Dec 2026, 14:51 Kampala. A buyer wrote: "Hello, I've seen your advert
 * for 50 decimals of land in Naguru. Is it still available? Kindly confirm the
 * asking price, exact location, whether it has a freehold title, and the
 * inspection arrangements and any fees." The advert was on makaug, listed by
 * one of our agents. The assistant answered with the land-safety notice, and
 * nobody heard about the buyer. An advert named in words is now found and
 * answered as its link would be: who to contact, and the agent is told.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const db = require('../config/database');
const route = require('../routes/whatsapp').__test;

const PHONE = '256700000300';
const BUYER = 'Hello, I’ve seen your advert for 50 decimals of land in Naguru. Is it still available? Kindly confirm the asking price, exact location, whether it has a freehold title, and the inspection arrangements and any fees. Thank u.';

const FIFTY = {
  id: 'd8c22213-0000-4000-8000-000000001214',
  title: 'Land for sale in Naguru',
  listing_type: 'land',
  area: 'Naguru',
  district: 'Kampala',
  price: 3040000000,
  price_period: 'once',
  description: 'Land for sale in Naguru, Kampala, listed at USD 800,000. 50 decimals Naguru freehold USD 800000.',
  source: 'whatsapp_employee_intake',
  listed_via: 'whatsapp',
  status: 'approved',
  inquiry_reference: 'MK-20261214-AAAA03',
  lister_name: 'Testa Agent',
  lister_phone: '+256700000777',
  agent_id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
  extra_fields: {}
};
const THIRTY_FOUR = { ...FIFTY, id: 'febb7e47-0000-4000-8000-000000001214', description: 'Land for sale in Naguru, Kampala, listed at UGX 1,600,000,000. 34 decimals Naguru.', inquiry_reference: 'MK-20261214-AAAA04' };
const FOUND_ONLINE = { ...FIFTY, id: '93a8472d-0000-4000-8000-000000001214', title: 'Land in Naguru', description: 'Land in Naguru is a third-party property result.', source: 'found_online_property_source_v1', agent_id: null, extra_fields: { found_online: true } };

function buyerChat(listings) {
  const queries = [];
  const query = async (sql, params = []) => {
    const s = String(sql);
    queries.push(s);
    if (/LOWER\(COALESCE\(area, ''\)\) = LOWER\(\$1\)/.test(s)) return { rows: listings };
    if (/FROM properties\s+WHERE \(\$1::text <> '' AND id::text = \$1\)/.test(s)) return { rows: listings.filter((row) => row.id === params[0]) };
    if (/LEFT JOIN agents a ON a\.id = p\.agent_id/.test(s) && /AS agent_name/.test(s)) {
      const row = listings.find((item) => item.id === params[0]) || {};
      return { rows: [{ ...row, agent_name: 'Testa Agent', agent_phone: '+256700000777', agent_whatsapp: '+256700000777', agent_status: 'approved', agent_is_source_profile: false, is_found_online: false, is_live: true }] };
    }
    return { rows: [], rowCount: 0 };
  };
  const say = async (text) => {
    const session = { phone: PHONE, current_step: 'greeting', session_data: {}, listing_draft: {}, language: 'en', last_message_at: new Date(Date.now() - 60 * 1000).toISOString() };
    const saved = { query: db.query, getClient: db.getClient };
    db.query = query;
    db.getClient = async () => ({ query, release() {} });
    try {
      const res = await route.processMessage(PHONE, text, null, null, { session, language: 'en', waMessageId: `wamid.ad1214-${Math.random()}` });
      for (let k = 0; k < 5; k += 1) await new Promise((resolve) => setImmediate(resolve));
      return res;
    } finally {
      db.query = saved.query;
      db.getClient = saved.getClient;
    }
  };
  return { queries, say };
}

test('an advert named in words, not a land question', () => {
  assert.strictEqual(route.looksLikeAdvertEnquiry(BUYER), true);
  assert.strictEqual(route.looksLikeAdvertEnquiry('I saw your post about the 3 bedroom house in Kira, how much is it?'), true);
  assert.strictEqual(route.looksLikeAdvertEnquiry('How do I check a land title before buying?'), false);
  assert.strictEqual(route.looksLikeAdvertEnquiry('I want land in Naguru'), false);
});

test('the buyer of the 50 decimals in Naguru gets that listing and who to contact', async () => {
  const { say } = buyerChat([THIRTY_FOUR, FIFTY, FOUND_ONLINE]);
  const res = await say(BUYER);
  assert.match(res.message, /Land for sale in Naguru/);
  assert.match(res.message, /Message Testa Agent on WhatsApp: https:\/\/wa\.me\/256700000777/);
  assert.match(res.message, /MK-20261214-AAAA03/, 'the 50-decimal one, not the 34');
  assert.doesNotMatch(res.message, /Land safety|We do not provide official title checks/);
});

test('several that fit: the buyer is shown them, ours first, and asked which', async () => {
  const { say } = buyerChat([FOUND_ONLINE, THIRTY_FOUR, FIFTY]);
  const res = await say('Hi, I saw your advert for land in Naguru. Is it still available?');
  assert.match(res.message, /I found 3 listings like that on makaug\. Which one did you see\?/);
  const lines = res.message.split('\n').filter((line) => /^\*\d\.\*/.test(line));
  assert.strictEqual(lines.length, 3);
  assert.match(lines[2], /makaug\.com\/p\/93a8472d/, 'the post found online comes last');
  assert.doesNotMatch(res.message, /Land safety/);
});

test('nothing that fits: said plainly, with a way to a person', async () => {
  const { say } = buyerChat([]);
  const res = await say('Hello, I have seen your advert for a 2 bedroom house in Ntinda. Is it still available?');
  assert.match(res.message, /could not find that advert on makaug/);
  assert.match(res.message, /reply \*6\* and a person from our team will help/);
});

test('an agent asked about his waiting videos is not asked again for the next burst', () => {
  const video = (n) => ({ url: `https://media.example/v${n}.mp4`, sha256: `sha-${n}`, mimeType: 'video/mp4', name: `v${n}.mp4` });
  const data = (count) => ({
    whatsapp_agent_self_intake: true,
    agent_self_intake_phone_key: '700000240',
    agent: { id: 'agent-240', full_name: 'Testa Properties' },
    pending_property_media: Array.from({ length: count }, (_, i) => video(i + 1)),
    pending_property_media_stored_at: new Date().toISOString()
  });
  const first = route.agentPendingNotice(data(13));
  assert.match(first, /Got your 13 videos — thank you!/);
  assert.strictEqual(route.agentPendingNotice(data(15)), '', 'the same waiting videos, a minute later: kept quietly');
  // Another agent is still asked.
  assert.match(route.agentPendingNotice({ ...data(2), agent_self_intake_phone_key: '700000241', agent: { id: 'agent-241' } }), /Got your 2 videos/);
});
