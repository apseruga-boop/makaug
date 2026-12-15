'use strict';

/**
 * 15 Dec 2026, 09:47 to 09:55 in Kampala. A seller wrote "Hi", chose
 * "Luganda", and asked "Nsaba kumburira enkola yamwe" (please tell me how you
 * work). He was told to say what he wanted in one sentence. His voice note
 * asking the same, and how to post, was heard as "… kumboulira enkola …" and
 * searched as property in Lira, the "lira" at the end of "kumboulira". His
 * next "Hi" was read as English and the chat went back to English.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const db = require('../config/database');
const ai = require('../services/aiService');
const route = require('../routes/whatsapp');
const t = route.__test;

const PHONE = '256700000286';
const HEARD = 'Inyambo si butiweko, kuno. Jagala kumboulira enkola ya muirietya. Mwuli, apo njifuna kugogo Play Store wa njifuna ntiya, taliko postinga andabe ngirizeje mukola';

function withDb(fn) {
  const saved = { query: db.query, getClient: db.getClient };
  const calls = [];
  const query = async (sql, params) => {
    calls.push({ sql: String(sql), params });
    return { rows: [], rowCount: 0 };
  };
  db.query = query;
  db.getClient = async () => ({ query, release: () => {} });
  return Promise.resolve(fn(calls)).finally(() => { db.query = saved.query; db.getClient = saved.getClient; });
}

const luganda = () => ({
  phone: PHONE,
  current_step: 'main_menu',
  language: 'lg',
  listing_draft: {},
  session_data: { language_changed_at: new Date(Date.now() - 2 * 60 * 1000).toISOString() },
  last_message_at: new Date(Date.now() - 2 * 60 * 1000).toISOString()
});

test('a district is a word: "kumboulira" and "mbuulira" are not Lira', () => {
  assert.strictEqual(t.parseAreaFromText(HEARD, {}), null);
  assert.strictEqual(t.parseAreaFromText('mbuulira ennyumba', {}), null);
  assert.strictEqual(t.districtNamedIn('Nsaba kumbuulira'), '');
  assert.strictEqual(t.parseAreaFromText('land in Lira city', {}), 'Lira');
  assert.strictEqual(t.districtNamedIn('plots in Lira, northern Uganda'), 'Lira');
  assert.strictEqual(ai.heuristicNaturalPropertyQuery ? (ai.heuristicNaturalPropertyQuery({ text: HEARD }).area || null) : null, null);
});

test('"Nsaba kumburira enkola yamwe", and the voice note that says it, ask how makaug works', () => {
  for (const said of ['Nsaba kumburira enkola yamwe', HEARD, 'Mbuulira enkola yammwe', 'njagala kumbuulira engeri y\'okuteeka ennyumba', 'How does it work?', 'how can I post my house', 'Explain to me how you work']) {
    assert.strictEqual(t.asksHowMakaugWorks(said), true, said);
  }
  for (const said of ['2 bedroom house in Kira under 1m', 'ennyumba e Ntinda', 'House for sale in Kasangati, 4 bedrooms, 550m', 'Hi', 'Luganda', 'How much is the rent?']) {
    assert.strictEqual(t.asksHowMakaugWorks(said), false, said);
  }
});

test('the answer, in Luganda for a Luganda chat, says only what the menu does', () => {
  const lg = t.howMakaugWorksReply('lg');
  assert.match(lg, /^🏡 \*Enkola ya makaug\*/);
  assert.match(lg, /\*Okuteeka property yo:\* wandiika \*1\*/);
  assert.match(lg, /\*Oli agent\?\* Wandiika \*5\*/);
  assert.match(lg, /\*Okwogera n'omuntu:\* wandiika \*6\*/);
  const en = t.howMakaugWorksReply('en');
  assert.match(en, /^🏡 \*How makaug works\*/);
  assert.match(en, /Our team checks it before it goes live on makaug\.com\./);
  assert.doesNotMatch(en, /move in|commission|UGX/i, 'nothing the site cannot do, and no prices');
});

test('in a Luganda chat, his question and his voice note get how makaug works, in Luganda, not a search', async () => {
  await withDb(async () => {
    const typed = await t.processMessage(PHONE, 'Nsaba kumburira enkola yamwe', null, null, { session: luganda(), language: 'lg' });
    assert.match(typed.message, /Enkola ya makaug/);
    const heard = await t.processMessage(PHONE, HEARD, null, null, { session: luganda(), language: 'lg', transcript: HEARD, mediaType: 'audio' });
    assert.match(heard.message, /Enkola ya makaug/);
    assert.doesNotMatch(heard.message, /Lira/);
  });
});

test('a hello never undoes a language somebody chose; a sentence, or "English", still can', () => {
  const chose = new Date(Date.now() - 8 * 60 * 1000).toISOString();
  const english = { code: 'en', confidence: 0.99, source: 'heuristic' };
  assert.strictEqual(t.shouldAdoptDetectedLanguage({ sessionLang: 'lg', sessionStep: 'main_menu', detectedLanguage: english, text: 'Hi', languageChosenAt: chose }), false);
  assert.strictEqual(t.shouldAdoptDetectedLanguage({ sessionLang: 'lg', sessionStep: 'main_menu', detectedLanguage: { ...english, source: 'greeting_heuristic' }, text: 'Good morning', languageChosenAt: chose }), false);
  assert.strictEqual(t.shouldAdoptDetectedLanguage({ sessionLang: 'lg', sessionStep: 'main_menu', detectedLanguage: english, text: 'I want a two bedroom house in Kira please', languageChosenAt: chose }), true);
  assert.strictEqual(t.shouldAdoptDetectedLanguage({ sessionLang: 'lg', sessionStep: 'main_menu', detectedLanguage: { code: 'en', confidence: 0.99, source: 'intent_entity' }, text: 'English', languageChosenAt: chose }), true);
  // Nobody chose it (a language read from their words): a hello in English still brings English back.
  assert.strictEqual(t.shouldAdoptDetectedLanguage({ sessionLang: 'lg', sessionStep: 'main_menu', detectedLanguage: english, text: 'Hello', languageChosenAt: '' }), true);
  assert.strictEqual(t.languageChosenRecently(new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString()), false);
  assert.strictEqual(t.greetingOnly('Hi'), true);
  assert.strictEqual(t.greetingOnly('Hi I need a house in Kira'), false);
});
