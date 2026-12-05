'use strict';

/**
 * 5 Dec 2026. The owner, holding the phone: "it doesn't look right. The
 * conversation, the layout." A website visitor listing land the night before:
 *
 *   "Welcome back" ... the question squashed onto one line, cut off "S..."
 *   3
 *   ✅ Are you the owner of this property, or an agent ...
 *   2
 *   ✅ Saved
 *   Next: ✏️ Give your property a short title (e.g. "3-bedroom house in Ntinda Kampala")
 *
 * Nothing said that "3" had been taken as Land/Plot, a tick stood over a
 * question as if something had been done, "Saved" did not say what, and land
 * was given a house as its example. He went no further.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const db = require('../config/database');
const route = require('../routes/whatsapp').__test;

async function withDb(run) {
  const saved = { query: db.query, getClient: db.getClient };
  db.query = async () => ({ rows: [] });
  db.getClient = async () => ({ query: db.query, release() {} });
  try {
    return await run();
  } finally {
    db.query = saved.query;
    db.getClient = saved.getClient;
  }
}

test('the conversation in the photo, as it now goes', async () => {
  const phone = '256700000995';
  const base = { phone, session_data: {}, listing_draft: {}, language: 'en' };
  const ago = (ms) => new Date(Date.now() - ms).toISOString();
  await withDb(async () => {
    const back = await route.processMessage(phone, 'Hi makaug, I need help with a property. Page: makaug.com/', null, null,
      { session: { ...base, current_step: 'listing_type', last_message_at: ago(7 * 3600000) }, language: 'en', waMessageId: 'wamid.shot-1' });
    assert.match(back.message, /\*CONTINUE\* - carry on\n🏠 What are you listing\?\n1️⃣ House\/Property for SALE\n2️⃣ House\/Property for RENT\n3️⃣ Land\/Plot\n/);
    assert.doesNotMatch(back.message, /\.\.\.|…/);

    const three = await route.processMessage(phone, '3', null, null, {
      session: { ...base, current_step: 'listing_type', last_message_at: ago(60000), session_data: { idle_resume_prompt: { step: 'listing_type', prompted_at: ago(60000) } } },
      language: 'en',
      waMessageId: 'wamid.shot-2'
    });
    assert.strictEqual(three.nextStep, 'ownership');
    assert.strictEqual(three.message, '✅ *Land/Plot*\n\nAre you the owner of this property, or an agent listing on behalf of an owner?\n1️⃣ I am the owner\n2️⃣ I am an agent');

    const two = await route.processMessage(phone, '2', null, null, {
      session: { ...base, current_step: 'ownership', last_message_at: ago(60000), listing_draft: { listing_type: 'land' } },
      language: 'en',
      waMessageId: 'wamid.shot-3'
    });
    assert.strictEqual(two.nextStep, 'title');
    assert.strictEqual(two.message, '✅ Saved: listing as an agent\n\nNext: ✏️ Give it a short title (e.g. "50x100 plot for sale in Gayaza"):');
  });
});

test('the pick is named as the menu showed it, in their language, and no question carries a tick of its own', () => {
  const expect = {
    en: { sale: 'House/Property for SALE', rent: 'House/Property for RENT', land: 'Land/Plot', student: 'Student accommodation', commercial: 'Commercial property' },
    lg: { land: 'Ttaka' },
    sw: { land: 'Ardhi/Kiwanja' }
  };
  for (const [lang, types] of Object.entries(expect)) {
    for (const [type, label] of Object.entries(types)) assert.strictEqual(route.listingTypeChoiceLabel(lang, type), label, `${lang} ${type}`);
  }
  assert.strictEqual(route.listingTypeChoiceLabel('en', 'short_stay'), '', 'anything else: no label, the question alone');
  for (const lang of ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
    const question = route.stepPromptFor(lang, 'ownership');
    assert.ok(question && !/^✅/.test(question), `${lang}: "${String(question).slice(0, 30)}"`);
    for (const type of ['sale', 'rent', 'land', 'student', 'commercial']) {
      assert.ok(route.listingTypeChoiceLabel(lang, type).length > 1, `${lang} names ${type}`);
    }
  }
});

test('"Saved" says what was saved, and the title has an example of the kind of place', () => {
  assert.deepStrictEqual(route.savedListingFieldSummary({ lister_type: 'owner' }), ['listing as the owner']);
  assert.deepStrictEqual(route.savedListingFieldSummary({ lister_type: 'agent', title: 'x' }), ['listing as an agent', 'title']);
  const examples = { sale: '3-bedroom house for sale in Ntinda', rent: '2-bedroom house for rent in Kira', land: '50x100 plot for sale in Gayaza', student: 'Single rooms near Makerere University', commercial: 'Shop for rent on Kampala Road' };
  for (const [type, example] of Object.entries(examples)) {
    assert.strictEqual(route.listingTitlePrompt('en', { listing_type: type }), `✏️ Give it a short title (e.g. "${example}"):`);
  }
  assert.strictEqual(route.listingTitlePrompt('en', {}), route.stepPromptFor('en', 'title'), 'not known yet: the question as before');
  assert.strictEqual(route.listingTitlePrompt('lg', { listing_type: 'land' }), route.stepPromptFor('lg', 'title'), 'other languages keep their own question');
  // Every step after the title is asked as before.
  const next = route.fastListingProgressReply('en', { title: '50x100 plot for sale in Gayaza' }, { listing_type: 'land', lister_type: 'agent', title: '50x100 plot for sale in Gayaza' });
  assert.match(next.message, /^✅ Saved: title\n\nNext: /);
});
