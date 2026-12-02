'use strict';

/**
 * The first hello (2 Dec 2026).
 *
 * The owner: the hello somebody new got was "a bit light"; it did not say
 * what makaug has. Somebody writing to makaug for the first time now gets the
 * one-minute welcome film and then a fuller menu: a welcome, what makaug has,
 * what each number is for, examples, voice notes, and every language by name
 * ("include all the languages that we cover"). And nobody but our agents is
 * greeted by the name their WhatsApp shows ("they will be freaked out").
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const db = require('../config/database');
const route = require('../routes/whatsapp').__test;

const NUMBERS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣'];

test('the fuller menu says what makaug has, what each number is for, and every language by name', () => {
  const en = route.firstHelloMessage('en');
  assert.match(en, /^🏡 \*Hi, and welcome to makaug\.com!\* 👋\n/);
  assert.match(en, /homes to rent and to buy, land, student rooms, shops and offices, short stays and new projects/);
  assert.match(en, /1️⃣ List my property · for owners and landlords/);
  assert.match(en, /6️⃣ Talk to a person · 9am to 6pm/);
  assert.match(en, /in your own words or a voice note/);
  assert.match(en, /Write in English, Luganda, Kiswahili, Acholi, Runyankole, Rukiga, Lusoga, Amharic or Arabic\. Reply \*LANGUAGE\* to switch\./);
  assert.doesNotMatch(en, /and 6 more/);
  assert.doesNotMatch(en, /\bfree\b|\bbure\b|bwereere|#1/i);
  assert.deepStrictEqual(route.ASSISTANT_LANGUAGE_NAMES, ['English', 'Luganda', 'Kiswahili', 'Acholi', 'Runyankole', 'Rukiga', 'Lusoga', 'Amharic', 'Arabic']);

  for (const code of ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
    const text = route.firstHelloMessage(code);
    for (const n of NUMBERS) assert.ok(text.includes(n), `${code}: ${n}`);
    // Amharic and Arabic write their own names in their own letters.
    for (const name of ['Luganda', 'Kiswahili', 'Acholi', 'Runyankole', 'Rukiga', 'Lusoga']) assert.ok(text.includes(name), `${code} names ${name}`);
    assert.ok(text.length < 1500, `${code} fits a phone screen or two`);
    assert.doesNotMatch(text, /\{|\}|undefined/, code);
  }
  assert.match(route.firstHelloMessage('lg'), /^🏡 \*Tukwaniriza ku makaug\.com!\* 👋/);
  assert.match(route.firstHelloMessage('sw'), /^🏡 \*Karibu makaug\.com!\* 👋/);

  // It is a menu, as the short one is: a number after it is a pick from it,
  // and the assistant steps back from it when somebody on our team is talking
  // to them.
  assert.strictEqual(route.isOpeningReply(route.firstHelloMessage('en'), 'en'), true);
});

test('nobody but our agents is greeted by the name their WhatsApp shows', () => {
  const data = { contact_name: 'Grace Nakato', current: 'kept' };
  assert.match(route.welcomeMessage('en', data), /, Grace 👋 What can I help you with\?/, 'one of our agents, by name as before');
  const unnamed = route.withoutTheirName(data);
  assert.strictEqual(unnamed.current, 'kept', 'only the name is taken out');
  assert.doesNotMatch(route.welcomeMessage('en', unnamed), /Grace/);
  assert.match(route.welcomeMessage('en', unnamed), /\n(?:Good (?:morning|afternoon|evening)|Hello, happy Independence Day 🇺🇬) 👋 What can I help you with\?/);
  assert.doesNotMatch(route.firstHelloMessage('en'), /Grace/);
  assert.deepStrictEqual(data, { contact_name: 'Grace Nakato', current: 'kept' }, 'the session itself is left as it is');

  // Every menu processMessage answers with goes through the unnamed copy; a
  // caller who goes back to the menu after a missed call is not named either.
  const source = fs.readFileSync(require.resolve('../routes/whatsapp'), 'utf8');
  const start = source.indexOf('async function processMessage(phone, body, mediaUrl, sharedLocation = null, runtime = {}) {');
  const body = source.slice(start, source.indexOf('async function processInboundRuntimeUnlocked({', start));
  assert.match(body, /const greetData = greetAgent \? sessionData : withoutTheirName\(sessionData\);/);
  assert.doesNotMatch(body, /welcomeMessage\(\w+, sessionData\)|friendlyGreetingReply\(lang, sessionData\)/);
  assert.doesNotMatch(source, /missed_call_flow[\s\S]{0,400}welcomeMessage\(lang, sessionData\)/);
});

test('the first hello is for somebody who has never written to us; anybody else gets the short menu', async () => {
  const original = db.query;
  const seen = [];
  let wroteBefore = false;
  db.query = async (sql, params = []) => {
    seen.push({ sql: String(sql), params });
    if (/FROM whatsapp_messages/.test(String(sql))) return { rows: wroteBefore ? [{ one: 1 }] : [] };
    return { rows: [] };
  };
  try {
    const first = await route.helloReply({ phone: '256700000981', lang: 'en', sessionData: { contact_name: 'Grace' }, waMessageId: 'wamid.first' });
    assert.strictEqual(first.film, true, 'the film goes with it');
    assert.strictEqual(first.message, route.firstHelloMessage('en'));
    const look = seen.find((call) => /FROM whatsapp_messages/.test(call.sql));
    assert.match(look.sql, /direction = 'inbound'/);
    assert.match(look.sql, /message_type <> 'call'/, 'a missed call is not writing to us');
    assert.ok(look.params.includes('wamid.first'), 'the hello itself does not count');
    assert.ok(look.params[0].includes('+256700000981') && look.params[0].includes('256700000981'), 'the number however it was stored');

    wroteBefore = true;
    const again = await route.helloReply({ phone: '256700000981', lang: 'lg', sessionData: { contact_name: 'Grace' }, waMessageId: 'wamid.second' });
    assert.strictEqual(again.film, false);
    assert.match(again.message, /Londa ky'oyagala:/, 'the short menu, in their language');
    assert.doesNotMatch(again.message, /Grace/);

    wroteBefore = false;
    const agent = await route.helloReply({ phone: '256700000982', lang: 'en', sessionData: { contact_name: 'Kato Daniel' }, agent: { id: 'a0000001', full_name: 'Kato Daniel' } });
    assert.strictEqual(agent.film, false, 'one of our agents is not sent the welcome film');
    assert.match(agent.message, /, Kato 👋/, 'and is greeted by name');

    db.query = async () => { throw new Error('the database is away'); };
    const unsure = await route.helloReply({ phone: '256700000983', lang: 'en', sessionData: {} });
    assert.strictEqual(unsure.film, false, 'when it cannot be told, the short menu');
  } finally {
    db.query = original;
  }
});

test('the welcome film is on disk, fits WhatsApp, and is queued as a video ahead of the menu', async () => {
  const file = path.join(__dirname, '..', route.WELCOME_FILM.path);
  assert.ok(fs.existsSync(file), route.WELCOME_FILM.path);
  const size = fs.statSync(file).size;
  assert.ok(size > 1024 * 1024 && size < 16 * 1024 * 1024, `${size} bytes`);
  assert.match(route.WELCOME_FILM.caption, /^🎬 \*Welcome to makaug\.com!\*/);
  assert.match(route.WELCOME_FILM.caption, /Your options are in the next message\.$/);
  assert.doesNotMatch(route.WELCOME_FILM.caption, /\bfree\b/i);
  assert.ok(!Object.keys(route.EXPLAINER_VIDEOS).includes('welcome'), "not one of Agent 007's four films");

  const original = db.query;
  const seen = [];
  db.query = async (sql, params = []) => { seen.push({ sql: String(sql), params }); return { rows: /INSERT INTO outbound_message_queue/.test(String(sql)) ? [{ id: 'q1' }] : [] }; };
  try {
    assert.strictEqual(await route.queueWelcomeFilm({ phone: '+256 700 000 984', lang: 'lg' }), true);
    const queued = seen.find((call) => /INSERT INTO outbound_message_queue/.test(call.sql));
    assert.ok(queued, 'queued');
    const said = JSON.stringify(queued.params);
    assert.match(said, /makaug-welcome-v1\.mp4/, 'the English film until its twins are on the site');
    assert.doesNotMatch(said, /makaug-welcome-v1-lg\.mp4/);
    assert.match(said, /Your options are in the next message/);
    assert.match(said, /explainer:welcome:256700000984/, 'never twice');
  } finally {
    db.query = original;
  }

  // It is queued once the reply is really going, and before it.
  const source = fs.readFileSync(require.resolve('../routes/whatsapp'), 'utf8');
  const steppedBack = source.indexOf('&& await customerTalkIsForAPerson({ phone, said: effectiveBody, reply: message, lang: activeLang, contactName })) {');
  const film = source.indexOf('if (message && processed.welcomeFilm) await queueWelcomeFilm({ phone, lang: activeLang });');
  const ready = source.indexOf('const runtimeLatencyMs = Math.max(0, Date.now() - runtimeStartedAt);', steppedBack);
  assert.ok(steppedBack > 0 && film > steppedBack && ready > film);
});
