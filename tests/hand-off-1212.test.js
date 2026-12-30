'use strict';

/**
 * 12 Dec 2026, the afternoon's chats: replies to messages our team typed.
 *
 * 1. Phillip asked an agency which number buyers should call. It sent the
 *    number on its own, and was told how to post a property.
 * 2. Phillip asked a guest which dates and for how many. She answered
 *    "12th-16th" and "50k-80k"; the assistant, waiting to hear whether she
 *    owned a short stay she had never offered, answered six messages with
 *    "Sorry, I didn't get that".
 * 3. Two seconds after Phillip wrote, the guest's business account answered
 *    with its automatic "Thank you for contacting ...", and was answered.
 * 4. The agency's page was renamed in King; its chat kept the old name, and six
 *    more properties went in under it.
 * 5. "Mabombwe" and "Nansna" were not places, so staff could not edit the
 *    listings that used them.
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
const registry = require('../utils/ugandaLocationRegistry');
const route = require('../routes/whatsapp');
const t = route.__test;

const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');

function withDb(handler, fn) {
  const savedQuery = db.query;
  const calls = [];
  db.query = async (sql, params) => {
    calls.push({ sql: String(sql), params });
    return (await handler(String(sql), params)) || { rows: [], rowCount: 0 };
  };
  return Promise.resolve(fn(calls)).finally(() => { db.query = savedQuery; });
}

function withTeamTyping(typed, fn) {
  const saved = personThread.lastTypedByTeam;
  personThread.lastTypedByTeam = async () => typed;
  return Promise.resolve(fn()).finally(() => { personThread.lastTypedByTeam = saved; });
}

// ------------------------------------------------------------ 1. a phone number on its own

test('a phone number on its own is talk, for the person who asked for it', () => {
  for (const said of ['0700 123 375', '+256 700 123375', '256700123375', '700123375', '0700123375 / 0711234567', '0700-123-375']) {
    assert.strictEqual(t.isPhoneNumberOnly(said), true, said);
    assert.strictEqual(t.agentTalkKind(said), 'number', said);
  }
  for (const said of ['2', '85000000', '150m', 'Call 0700123375', '12th-16th', '50k-80k', '1', '0700 12']) {
    assert.strictEqual(t.isPhoneNumberOnly(said), false, said);
  }
  assert.strictEqual(t.agentTalkKind('2'), '', 'a menu choice is for the assistant');
});

test('a phone number with nobody talking to them goes to the team, never "how to post"', async () => {
  await withTeamTyping(null, async () => {
    const reply = await t.agentUnplacedReply({ phone: '256700000375', data: { agent: { full_name: 'Testa Bay Property' } }, cleanBody: '0700 123 375' });
    assert.doesNotMatch(reply.message, /^To post a property/);
    assert.match(reply.message, /passed that to our team/);
  });
});

test('a phone number to somebody on our team who asked for it is theirs: nothing is said', async () => {
  await withTeamTyping({ at: new Date().toISOString(), text: 'Which number should buyers call?' }, async () => {
    assert.strictEqual(await t.agentTalkIsForAPerson({ phone: '256700000644', agent: { full_name: 'Testa Bay Property' }, said: '0700 123 375' }), true);
  });
});

// ------------------------------------------------------------ 2. "Sorry, I didn't get that"

test('"Sorry, I didn\'t get that" is not said over somebody on our team', async () => {
  await withTeamTyping({ at: new Date().toISOString(), text: 'Which dates do you need, and for how many people?' }, async () => {
    assert.strictEqual(await t.notUnderstoodIsForAPerson({ phone: '256700000812', said: '12th-16th', contactName: 'Guest' }), true);
  });
  await withTeamTyping(null, async () => {
    assert.strictEqual(await t.notUnderstoodIsForAPerson({ phone: '256700000812', said: '12th-16th' }), false);
  });
  // Every "Sorry, I didn't get that" in the conversation goes through it.
  assert.strictEqual((source.match(/respond\(\s*`?\$?\{?t\(lang, 'invalidInput'\)/g) || []).length, 0);
  assert.strictEqual((source.match(/return notUnderstood\(/g) || []).length, 5);
});

test('the guest\'s answers reach the team and the assistant stays quiet', async () => {
  const typed = { at: new Date().toISOString(), text: 'Which dates do you need, and for how many people?' };
  await withTeamTyping(typed, async () => {
    await withDb(async () => null, async () => {
      const out = await t.processMessage('256700000812', '12th-16th', null, null, {
        session: { current_step: 'ownership', language: 'en', session_data: {}, listing_draft: { listing_type: 'short_stay' } },
        language: 'en',
        contactName: 'Guest'
      });
      assert.ok(out, 'answered');
      assert.strictEqual(out.message, '');
      assert.strictEqual(out.nextStep, 'ownership');
    });
  });
});

// ------------------------------------------------------------ 3. answering machines

test('a business\'s automatic reply right after our message gets nothing', async () => {
  for (const said of [
    'Thank you for contacting Testa Boutique! Please let us know how we can help you.',
    'Thank you for your message. We’re fully available right now for your services. how can I help you😌',
    'Hello! Thanks for reaching out. We are currently away and will reply soon.',
    'This is an automated reply.'
  ]) {
    assert.strictEqual(t.looksLikeBusinessAutoReply(said), true, said);
  }
  for (const said of ['12th-16th', 'Thanks', 'Thank you, I will call you', 'You don’t have rooms right!', 'What’s this please']) {
    assert.strictEqual(t.looksLikeBusinessAutoReply(said), false, said);
  }
  const now = Date.now();
  await withDb(async (sql) => (/FROM whatsapp_messages/.test(sql) ? { rows: [{ text: 'Hello', created_at: new Date(now - 2000).toISOString() }] } : null), async () => {
    assert.strictEqual(await t.businessAutoReplyToUs({ phone: '256700000812', body: 'Thank you for contacting Testa Boutique!', now }), true);
  });
  await withDb(async (sql) => (/FROM whatsapp_messages/.test(sql) ? { rows: [{ text: 'Hello', created_at: new Date(now - 10 * 60 * 1000).toISOString() }] } : null), async () => {
    assert.strictEqual(await t.businessAutoReplyToUs({ phone: '256700000812', body: 'Thank you for contacting Testa Boutique!', now }), false, 'not right after us');
  });
  // Before anything else is decided about the message.
  const check = source.indexOf('await businessAutoReplyToUs({ phone, body: effectiveBody })');
  const pause = source.indexOf("let shouldPauseAutomation = ['off', 'copilot']");
  assert.ok(check > 0 && pause > check);
});

// ------------------------------------------------------------ 4. a page renamed in King

test('a page renamed in King is the name the chat uses from the next message', async () => {
  const data = { whatsapp_agent_self_intake: true, agent: { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', full_name: 'TESTA JUNIOR SCHOOL', greeting_name: 'TESTA', company_name: 'TESTA JUNIOR SCHOOL', whatsapp: '256700000644' } };
  await withDb(async (sql) => (/FROM agents WHERE id/.test(sql) ? { rows: [{ full_name: 'Testa Bay Property', greeting_name: 'Testa Bay Property', company_name: 'Testa Bay Property' }] } : null), async () => {
    assert.strictEqual(await t.refreshAgentNameInSession(data), true);
    assert.strictEqual(data.agent.full_name, 'Testa Bay Property');
    assert.strictEqual(data.agent.whatsapp, '256700000644', 'the rest is kept');
    assert.strictEqual(await t.refreshAgentNameInSession(data), false, 'nothing new');
  });
  const refresh = source.indexOf('await refreshAgentNameInSession(data)');
  const projects = source.indexOf('data.known_projects = await agentKnownProjects(data.agent.id);');
  assert.ok(refresh > 0 && projects > refresh);
});

// ------------------------------------------------------------ 5. places

test('Mabombwe is a place in Wakiso on its own pin, and "Nansna" is Nansana', () => {
  for (const said of ['Mabombwe', 'mabombwe', 'Wakiso Mabombwe']) {
    const hit = registry.resolveCanonicalUgandaLocation(said);
    assert.strictEqual(hit.status, 'matched', said);
    assert.strictEqual(hit.match.name, 'Mabombwe');
    assert.strictEqual(hit.match.district, 'Wakiso');
  }
  const pin = registry.canonicalLocationPinPoint(registry.resolveCanonicalUgandaLocation('Mabombwe').match);
  assert.ok(Math.abs(pin.lat - 0.376) < 0.01 && Math.abs(pin.lng - 32.456) < 0.01, 'Mabombwe, not Wakiso\'s centre');
  const nansana = registry.resolveCanonicalUgandaLocation('Nansna');
  assert.strictEqual(nansana.status, 'matched');
  assert.strictEqual(nansana.match.name, 'Nansana');
});

// ------------------------------------------------------------ 6. a place given in answer

test('"1- Kiboga distr", answering which area, puts the property in Kiboga, not the first place in its words', () => {
  const advert = 'PINE TREES FOR CUTTING\nLuweero Nakaseke Road 14 acres at 6m per acre\nKibooga 350 acres, 8m per acre';
  assert.strictEqual(t.placeAnswerWords('1- Kiboga distr'), 'Kiboga district');
  assert.strictEqual(t.placeAnswerWords('2. Mukono dist.'), 'Mukono district');
  const before = t.employeePropertyFacts(`${advert}\n1- Kiboga distr`, {});
  assert.strictEqual(before.locationPatch.district, 'Luwero', 'what happened');
  const merged = t.placeAnswerFirst(advert, '1- Kiboga distr', {});
  assert.ok(merged.startsWith('Kiboga district\n'));
  assert.strictEqual(t.employeePropertyFacts(merged, {}).locationPatch.district, 'Kiboga');
  // An answer in the same district, or one that is not a place, changes nothing.
  assert.strictEqual(t.placeAnswerFirst('3 bedroom house for sale in Kira 300m', 'Kira, Wakiso', {}), '');
  assert.strictEqual(t.placeAnswerFirst(advert, 'price 1.5m', {}), '');
  assert.match(source, /const mergedCaption = bareNumberWithWords\(pendingCaption, cleanBody, data\)\s+\|\| placeAnswerFirst\(pendingCaption, cleanBody, data\)\s+\|\| `\$\{pendingCaption\}\\n\$\{cleanBody\}`;/);
});
