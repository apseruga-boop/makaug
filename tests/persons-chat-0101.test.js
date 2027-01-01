'use strict';

/**
 * 1 Jan 2027, 15:49 in Kampala: an answer nobody was told of.
 *
 * Our team had asked a seller about his land; his chat stayed with a person. He
 * was approved as an agent the day after and told to send his next property "in
 * this chat", where the assistant was off. Then he wrote that the price of the
 * land that had just gone live was more than twice what it said. He was
 * answered "a team member will reply here shortly", and no one was told.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';
process.env.AI_CEO_OWNER_PHONES = '+447700900001';
process.env.WHATSAPP_EMPLOYEE_INTAKE_NUMBERS = '256700000189';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../config/database');
const personThread = require('../services/whatsappPersonThreadService');
const conversations = require('../services/whatsappConversationService');
const route = require('../routes/whatsapp').__test;
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const SELLER = '256700000731';
const OURS = { at: new Date('2026-12-31T11:01:00Z'), text: 'For your land on Mityana road, please tell us its price. And what name should buyers see?' };

function withTyped(typed, fn) {
  const saved = { lastTypedByTeam: personThread.lastTypedByTeam, query: db.query };
  personThread.lastTypedByTeam = async () => typed;
  db.query = async (sql) => (/FROM agents/.test(String(sql)) ? { rows: [{ id: 'a1', full_name: 'Testa Seller', status: 'approved', removed_at: null }] } : { rows: [], rowCount: 0 });
  return Promise.resolve(fn()).finally(() => {
    personThread.lastTypedByTeam = saved.lastTypedByTeam;
    db.query = saved.query;
    for (const waiting of route.agentTalkNotes.values()) if (waiting.timer) clearTimeout(waiting.timer);
    route.agentTalkNotes.clear();
    route.personsChatNotedAt.clear();
  });
}
const kept = () => route.agentTalkNotes.get(SELLER);

test('what somebody writes in a chat a person has is kept for the team, photos counted', async () => {
  await withTyped(OURS, async () => {
    assert.equal(await route.noteForThePersonInTheChat({ phone: SELLER, said: 'That amount is not for Garuga. Price of Garuga is 160 for 100 by 50' }), true);
    for (let i = 0; i < 3; i += 1) await route.noteForThePersonInTheChat({ phone: SELLER, media: 'image/jpeg' });
    await route.noteForThePersonInTheChat({ phone: SELLER, media: 'video/mp4', said: 'And this one' });
    const waiting = kept();
    assert.deepEqual(waiting.lines, ['That amount is not for Garuga. Price of Garuga is 160 for 100 by 50', '(3 photos)', '(1 video)', 'And this one']);
    assert.equal(waiting.inPersonsChat, true);
    assert.equal(waiting.customer, true, 'so that the callers are told too, not only the owners');
    assert.equal(waiting.agent.full_name, 'Testa Seller');
    assert.equal(waiting.typed, OURS);
  });
});

test('thanks, our own team and an empty message are nothing to tell', async () => {
  const thanked = { at: OURS.at, text: 'Thank you, your land is live.' };
  await withTyped(thanked, async () => {
    for (const said of ['Ok', 'Thank you', '🙏']) assert.equal(await route.noteForThePersonInTheChat({ phone: SELLER, said }), false, said);
    assert.equal(await route.noteForThePersonInTheChat({ phone: '256700000189', said: 'price is 160m' }), false, 'a colleague');
    assert.equal(await route.noteForThePersonInTheChat({ phone: SELLER, said: '' }), false);
    assert.equal(await route.noteForThePersonInTheChat({ phone: SELLER, said: '', media: 'chat' }), false);
    assert.equal(kept(), undefined);
  });
  // "Ok" to something we asked is an answer.
  await withTyped(OURS, async () => {
    assert.equal(await route.noteForThePersonInTheChat({ phone: SELLER, said: 'Ok' }), true);
  });
});

test('the note says who waits, what they wrote, and that the reply is theirs', () => {
  const note = personThread.teamNote({ name: 'Testa Seller', phone: SELLER, lines: ['Price of Garuga is 160 for 100 by 50', '(3 photos)'], typed: OURS, waiting: true });
  assert.match(note, /^💬 \*Testa Seller wrote on WhatsApp and is waiting for a person\*\nTesta Seller · number ending 731\n\nThey wrote \(2 messages\):\n"Price of Garuga is 160 for 100 by 50"\n"\(3 photos\)"/);
  assert.match(note, /Our team last wrote to them .*Kampala time: "For your land on Mityana road/);
  assert.match(note, /The assistant is off in this chat: it told them a person will reply here\. This reply is yours\./);
  assert.match(note, /Answer from the WhatsApp inbox: /);
  // The other notes are as they were.
  assert.match(personThread.teamNote({ name: 'Testa', lines: ['hi'], typed: OURS }), /^💬 \*Testa wrote back on WhatsApp\*/);
  assert.match(personThread.teamNote({ name: 'Testa', lines: ['hi'] }), /^💬 \*A message from Testa the assistant could not place\*/);
});

test('the team is told before the "in the inbox" line is said or left unsaid', () => {
  const source = read('routes/whatsapp.js');
  const pause = source.indexOf('  if (shouldPauseAutomation) {\n');
  const branch = source.slice(pause, source.indexOf('humanHandoffAck(activeLang)', pause));
  const told = branch.indexOf('await noteForThePersonInTheChat({');
  assert.ok(told > 0 && told < branch.indexOf('handoffAckIsQuiet({ conversationControl, said:'), 'also when the line was already said that day');
  assert.ok(told > branch.indexOf('asksToBeCalled(effectiveBody)'), 'a request for a call has a note of its own');
});

test('a new agent\'s chat goes back to the assistant with the welcome, once we have answered what he wrote', async () => {
  const saved = { get: conversations.getWhatsappConversationControl, update: conversations.updateWhatsappConversationControl };
  const run = async ({ control, typed, last }) => {
    const updates = [];
    conversations.getWhatsappConversationControl = async () => control;
    conversations.updateWhatsappConversationControl = async (phone, patch, by) => { updates.push({ phone, patch, by }); return {}; };
    const query = async (sql) => {
      if (/FROM outbound_message_queue/.test(String(sql))) return { rows: typed ? [{ at: typed, text: 'x' }] : [] };
      if (/direction = 'inbound'/.test(String(sql))) return { rows: last ? [last] : [] };
      return { rows: [] };
    };
    const given = await personThread.handBackToAssistant({ query }, SELLER);
    return { given, updates };
  };
  const ours = new Date(Date.now() - 60 * 60 * 1000);
  const before = { created_at: new Date(ours.getTime() - 60 * 1000), text: 'The size is 50 by 100' };
  const after = (text) => ({ created_at: new Date(ours.getTime() + 60 * 1000), text });
  try {
    const back = await run({ control: { status: 'needs_human', ai_mode: 'autopilot' }, typed: ours, last: before });
    assert.equal(back.given, true);
    assert.equal(back.updates[0].patch.status, 'awaiting_customer');
    assert.equal(back.updates[0].patch.metadata.handed_back_by, 'agent_approved');
    assert.equal((await run({ control: { status: 'needs_human' }, typed: ours, last: after('Ok thank you') })).given, true, 'an ok is no question');
    assert.equal((await run({ control: { status: 'needs_human' }, typed: ours, last: after('What about my other plot') })).given, false, 'he waits for an answer');
    assert.equal((await run({ control: { status: 'needs_human' }, typed: ours, last: after('') })).given, false, 'a photo with no words');
    assert.equal((await run({ control: { status: 'needs_human' }, typed: null, last: before })).given, false, 'nobody has answered him yet');
    assert.equal((await run({ control: { status: 'needs_human', ai_mode: 'off' }, typed: ours, last: before })).given, false, 'switched off on purpose');
    assert.equal((await run({ control: { status: 'awaiting_customer' }, typed: ours, last: before })).given, false);
    assert.equal((await run({ control: null, typed: ours, last: before })).given, false);
  } finally {
    conversations.getWhatsappConversationControl = saved.get;
    conversations.updateWhatsappConversationControl = saved.update;
  }
  const admin = read('routes/admin.js');
  const welcome = admin.slice(admin.indexOf('async function queueAgentWelcomePack('), admin.indexOf("router.post('/agent-welcome/:agentId/send'"));
  assert.match(welcome, /if \(!preview\) \{\n\s+await require\('\.\.\/services\/whatsappPersonThreadService'\)\.handBackToAssistant\(db, to\)/);
});
