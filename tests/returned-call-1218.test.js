'use strict';

/**
 * 18 Dec 2026, 10:16 in Kampala: "Good morning This is Testa apartments, you
 * had called earlier and wasn't able to hear you" was answered "Sure, I can look
 * for an apartment for you. Which area?". Somebody returning a call from our
 * team is for whoever called them: the team is told, with Ronald, and they are
 * told someone will call them back. Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const route = require('../routes/whatsapp').__test;

test('a call our team made, returned, is read as one', () => {
  for (const said of [
    "Good morning This is Testa apartments, you had called earlier and wasn't able to hear you",
    'You called me',
    'Hello, you tried calling me',
    'I saw a missed call from this number',
    'Who called me',
    'Hello, somebody from makaug called me',
    'Mwankubidde'
  ]) {
    assert.strictEqual(route.returnsOurCall(said), true, said);
  }
  for (const said of [
    'Can you call me',
    'I want to call you',
    'Call or WhatsApp 0700000057',
    'I called you yesterday',
    'Who is this',
    '2 bedroom apartment for rent in Kira'
  ]) {
    assert.strictEqual(route.returnsOurCall(said), false, said);
  }
});

test('the answer says someone called and will call back, in their language', () => {
  assert.match(route.callBackReply('en'), /Someone from our team called you\. I've told them, and they'll call you back on this number\./);
  assert.doesNotMatch(route.callBackReply('en'), /look for|Which area/);
  assert.match(route.callBackReply('lg'), /^📞 Weebale okutuddamu/);
});

test('it comes before any search, hands the chat to a person, and MENU brings the assistant back', () => {
  const src = fs.readFileSync(path.join(__dirname, '../routes/whatsapp.js'), 'utf8');
  const handler = src.indexOf('&& returnsOurCall(effectiveBody)');
  assert.ok(handler > 0, 'the handler is in the message flow');
  assert.ok(handler < src.indexOf('&& customerGivingUp(effectiveBody)'), 'before the rest of the flow');
  assert.ok(handler < src.indexOf('processed = await processMessage('), 'before the search');
  // A call returned about posting is answered first (28 Dec 2026); the hand-off follows it.
  const block = src.slice(handler, handler + 3500);
  assert.match(block, /needs_person_reason: 'returned_our_call'/);
  assert.match(block, /alertTeamConversationNeedsPerson/);
  assert.match(block, /extraRecipients: needsPersonRecipients\(caller\.digits \? \[caller\.digits\] : \[\]\)/);
  assert.match(src, /\['asked_for_person', 'not_understood_twice', 'returned_our_call'\]\.includes/);
});
