'use strict';

/**
 * 21 Dec 2026, the evening's chats with a new agent.
 *
 * 1. Four seconds after "your property is live", the agent's business account
 *    sent its away message ("Thank you for your message. We're unavailable
 *    right now, but will respond as soon as possible."). The assistant thanked
 *    the machine, said it had "passed that to our team", and four of the team
 *    were sent it as something the assistant could not place.
 * 2. Seven minutes later the agent wrote "Thanks", and was told "All 2 are
 *    with the team": both properties had gone live at 19:09.
 *
 * No name or number here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../config/database');
const personThread = require('../services/whatsappPersonThreadService');
const t = require('../routes/whatsapp').__test;

const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');

const AWAY = 'Thank you for your message. We’re unavailable right now, but will respond as soon as possible.';
const PHONE = '256700000461';

function withDb(handler, fn) {
  const savedQuery = db.query;
  const calls = [];
  db.query = async (sql, params) => {
    calls.push({ sql: String(sql), params });
    return (await handler(String(sql), params)) || { rows: [], rowCount: 0 };
  };
  return Promise.resolve(fn(calls)).finally(() => { db.query = savedQuery; });
}

/** Our last message to them went this many seconds ago (null: none in a day). */
function lastSentAgo(seconds) {
  return async (sql) => {
    if (/FROM whatsapp_messages/.test(sql) && /direction = 'outbound'/.test(sql)) {
      if (seconds == null) return { rows: [] };
      return { rows: [{ text: '🎉 *Your property is live on makaug.com*', created_at: new Date(Date.now() - seconds * 1000).toISOString() }] };
    }
    return { rows: [] };
  };
}

function withTeamTyping(typed, fn) {
  const saved = personThread.lastTypedByTeam;
  personThread.lastTypedByTeam = async () => typed;
  return Promise.resolve(fn()).finally(() => { personThread.lastTypedByTeam = saved; });
}

function forgetNote(phone) {
  const key = String(phone).replace(/\D/g, '');
  const waiting = t.agentTalkNotes.get(key);
  if (waiting && waiting.timer) clearTimeout(waiting.timer);
  t.agentTalkNotes.delete(key);
}

// ------------------------------------------------------------ 1. the away message

test('an away message four seconds after ours is a machine; so is one hours later, within a day', async () => {
  await withDb(lastSentAgo(4), async () => {
    assert.strictEqual(await t.autoReplyInAgentChat({ phone: PHONE, said: AWAY }), true);
  });
  await withDb(lastSentAgo(3 * 3600), async () => {
    assert.strictEqual(await t.autoReplyInAgentChat({ phone: PHONE, said: AWAY }), true,
      'an away message comes when their phone does');
  });
  await withDb(lastSentAgo(null), async () => {
    assert.strictEqual(await t.autoReplyInAgentChat({ phone: PHONE, said: AWAY }), false,
      'with nothing from us in a day, it is not an answer to us');
  });
});

test('a business greeting is a machine only straight after ours', async () => {
  const greeting = 'Thank you for contacting Testa Homes! Please let us know how we can help you.';
  await withDb(lastSentAgo(3), async () => {
    assert.strictEqual(await t.autoReplyInAgentChat({ phone: PHONE, said: greeting }), true);
  });
  await withDb(lastSentAgo(5 * 60), async () => {
    assert.strictEqual(await t.autoReplyInAgentChat({ phone: PHONE, said: greeting }), false);
  });
});

test('what a person types is never taken for a machine', async () => {
  await withDb(lastSentAgo(4), async (calls) => {
    for (const said of ['When will my plot in Kira go live?', 'I am away in Masaka, will send photos tomorrow', 'Thanks', 'Call me please']) {
      assert.strictEqual(await t.autoReplyInAgentChat({ phone: PHONE, said }), false, said);
    }
    assert.strictEqual(calls.length, 0, 'and nothing is looked up for it');
  });
});

test('the agent\'s away message gets no reply and no note for the team', async () => {
  forgetNote(PHONE);
  await withTeamTyping(null, async () => {
    await withDb(lastSentAgo(4), async () => {
      const reply = await t.agentUnplacedReply({ phone: PHONE, data: { agent: { full_name: 'Testa Homes' } }, cleanBody: AWAY });
      assert.strictEqual(reply.message, '');
      assert.strictEqual(reply.leftUnanswered, true, 'nothing was sent in, so there is nothing to sum up');
    });
  });
  assert.strictEqual(t.agentTalkNotes.has(PHONE), false, 'the team is not sent a machine\'s words');
});

test('what the agent types still goes to the team, as before', async () => {
  const phone = '256700000462';
  forgetNote(phone);
  await withTeamTyping(null, async () => {
    await withDb(lastSentAgo(4), async () => {
      const reply = await t.agentUnplacedReply({ phone, data: { agent: { full_name: 'Testa Homes' } }, cleanBody: 'The owner of the Kira house will call you tomorrow' });
      assert.match(reply.message, /passed that to our team/);
    });
  });
  assert.strictEqual(t.agentTalkNotes.has(phone), true);
  forgetNote(phone);
});

// ------------------------------------------------------------ 2. where their properties stand

const IDS = ['0b9c2f9e-1111-4a1b-8c1d-000000000001', '0b9c2f9e-1111-4a1b-8c1d-000000000002', '0b9c2f9e-1111-4a1b-8c1d-000000000003', '0b9c2f9e-1111-4a1b-8c1d-000000000004'];

function session(n) {
  return { whatsapp_agent_self_intake: true, agent: {}, property_ids: IDS.slice(0, n) };
}

test('"Thanks" after both properties went live is told they are live, not with the team', () => {
  assert.strictEqual(
    t.agentConversationalAside({ data: session(2), cleanBody: 'Thanks', standing: { live: 2, review: 0 } }),
    "You're welcome 😊 Both are live on makaug now. Send the next property whenever you are ready."
  );
  assert.strictEqual(
    t.agentConversationalAside({ data: session(1), cleanBody: 'Noted', standing: { live: 1, review: 0 } }),
    '👍 That one is live on makaug now. Send the next property whenever you are ready.'
  );
  assert.strictEqual(
    t.agentConversationalAside({ data: session(3), cleanBody: 'ok thanks', standing: { live: 1, review: 2 } }),
    "You're welcome 😊 1 is live on makaug now, and 2 are with our team for review. Send the next property whenever you are ready."
  );
});

test('unknown, or all still in review, it is said as before', () => {
  assert.strictEqual(
    t.agentConversationalAside({ data: session(2), cleanBody: 'Thanks' }),
    "You're welcome 😊 All 2 are with the team. Send the next property whenever you are ready."
  );
  assert.strictEqual(
    t.agentConversationalAside({ data: session(2), cleanBody: 'Thanks', standing: { live: 0, review: 2 } }),
    "You're welcome 😊 All 2 are with the team. Send the next property whenever you are ready."
  );
  assert.strictEqual(
    t.agentConversationalAside({ data: session(2), cleanBody: 'Thanks', standing: { live: 0, review: 0 } }),
    "You're welcome 😊 All 2 are with the team. Send the next property whenever you are ready.",
    'nothing found: no new claim'
  );
});

test('"is it live?" gets the true answer', () => {
  assert.strictEqual(
    t.agentConversationalAside({ data: session(1), cleanBody: 'Is it live?', standing: { live: 1, review: 0 } }),
    'Yes — it is live on makaug.com. Send the next property whenever you are ready.'
  );
  assert.strictEqual(
    t.agentConversationalAside({ data: session(4), cleanBody: 'did you get them', standing: { live: 2, review: 2 } }),
    '2 are live on makaug.com, and 2 are still with our team for review. The moment they are live I will send you the link to share.'
  );
  assert.match(
    t.agentConversationalAside({ data: session(1), cleanBody: 'Is it live?', standing: { live: 0, review: 1 } }),
    /^Yes — it is with our team for review\. Nothing is live until they have checked it/
  );
});

test('the standing is looked up only when the answer would say where they are', async () => {
  await withDb(async (sql) => (/FROM properties/.test(sql) ? { rows: [{ live: 2, review: 0 }] } : null), async (calls) => {
    assert.strictEqual(
      await t.agentConversationalAsideNow({ data: session(2), cleanBody: 'Thanks' }),
      "You're welcome 😊 Both are live on makaug now. Send the next property whenever you are ready."
    );
    assert.strictEqual(calls.filter((c) => /FROM properties/.test(c.sql)).length, 1);
    assert.deepStrictEqual(calls[0].params, [IDS.slice(0, 2)]);
    calls.length = 0;
    assert.match(await t.agentConversationalAsideNow({ data: session(2), cleanBody: 'So how do I post' }), /just send me the property/);
    assert.strictEqual(await t.agentConversationalAsideNow({ data: session(2), cleanBody: 'Plot for sale in Kira at 45m' }), null);
    assert.strictEqual(calls.length, 0, 'no lookup for anything else');
  });
  await withDb(async () => { throw new Error('database down'); }, async () => {
    assert.strictEqual(
      await t.agentConversationalAsideNow({ data: session(2), cleanBody: 'Thanks' }),
      "You're welcome 😊 All 2 are with the team. Send the next property whenever you are ready.",
      'a failed lookup says it as before'
    );
  });
  assert.strictEqual(await t.agentSavedStanding({ property_ids: ['p-1', ''] }), null, 'no real ids, no lookup');
});

test('the agent\'s posting chat uses the looked-up answer', () => {
  assert.match(source, /const aside = await agentConversationalAsideNow\(\{ data, cleanBody \}\);/);
});
