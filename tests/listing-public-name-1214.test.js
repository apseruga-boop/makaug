'use strict';

/**
 * 14 Dec 2026: asked "What public contact name should appear on the
 * listing?", an agent typed a phone number straight onto his name
 * ("07…121Ramadan shadic" in real life), and the whole of it was saved as the
 * name buyers would see. A number typed with the name is not part of it: the
 * name is saved without it, and the number is kept as a second number for
 * viewers, while makaug keeps writing to the WhatsApp number he is using.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const db = require('../config/database');
const route = require('../routes/whatsapp').__test;

const PHONE = '256700000403';

test('a number typed with the name is taken out of it', () => {
  assert.deepStrictEqual(route.splitPublicNameAndPhone('0700000121Testa shadic'), { name: 'Testa shadic', typedPhone: '+256700000121' });
  assert.deepStrictEqual(route.splitPublicNameAndPhone('Testa Homes - 0700 000 122'), { name: 'Testa Homes', typedPhone: '+256700000122' });
  assert.deepStrictEqual(route.splitPublicNameAndPhone('+256 700 000123, Testa'), { name: 'Testa', typedPhone: '+256700000123' });
  // Short numbers belong to the name.
  assert.deepStrictEqual(route.splitPublicNameAndPhone('Plot 12 Rentals'), { name: 'Plot 12 Rentals', typedPhone: '' });
  assert.deepStrictEqual(route.splitPublicNameAndPhone('Private Owner'), { name: 'Private Owner', typedPhone: '' });
});

function listingChat() {
  const state = { step: 'ask_public_name', draft: { listing_type: 'rent', title: '3 double rental rooms', district: 'Wakiso', area: 'Entebbe', lister_type: 'agent' }, patches: [] };
  const query = async (sql, params = []) => {
    const s = String(sql);
    if (/SET listing_draft = listing_draft \|\| \$1::jsonb/.test(s)) {
      const patch = JSON.parse(params[0] || '{}');
      state.patches.push(patch);
      Object.assign(state.draft, patch);
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  };
  const say = async (text) => {
    const session = {
      phone: PHONE,
      current_step: state.step,
      session_data: {},
      listing_draft: { ...state.draft },
      language: 'en',
      last_message_at: new Date(Date.now() - 60 * 1000).toISOString()
    };
    const saved = { query: db.query, getClient: db.getClient };
    db.query = query;
    db.getClient = async () => ({ query, release() {} });
    try {
      const res = await route.processMessage(PHONE, text, null, null, { session, language: 'en', waMessageId: `wamid.pn1214-${Math.random()}` });
      for (let k = 0; k < 5; k += 1) await new Promise((resolve) => setImmediate(resolve));
      if (res?.nextStep) state.step = res.nextStep;
      return res;
    } finally {
      db.query = saved.query;
      db.getClient = saved.getClient;
    }
  };
  return { state, say };
}

test('the name buyers see is the name, and the number typed with it is a second number', async () => {
  const { state, say } = listingChat();
  const res = await say('0700000121Testa shadic');
  const patch = state.patches.find((p) => 'lister_name' in p);
  assert.ok(patch, 'the name was saved');
  assert.strictEqual(patch.lister_name, 'Testa shadic');
  assert.strictEqual(patch.contact_display_name, 'Testa shadic');
  assert.strictEqual(patch.contact_phone_alt, '+256700000121');
  assert.match(res.message, /Saved: \*Testa shadic\*, with \*[^*]+\* as a second number for viewers/);
  assert.match(res.message, /Should viewers contact you on/, 'still asked about the WhatsApp number he is using');
  assert.doesNotMatch(res.message, /0700000121Testa/);
  assert.strictEqual(res.nextStep, 'confirm_whatsapp_contact');
});

test('his own WhatsApp number typed with the name is not a second number', async () => {
  const { state, say } = listingChat();
  const res = await say('Testa shadic 0700000403');
  const patch = state.patches.find((p) => 'lister_name' in p);
  assert.strictEqual(patch.lister_name, 'Testa shadic');
  assert.strictEqual(patch.contact_phone_alt, null);
  assert.doesNotMatch(res.message, /second number/);
});

test('a number with no name is asked for the name again', async () => {
  const { state, say } = listingChat();
  const res = await say('0700000121');
  assert.strictEqual(state.patches.filter((p) => 'lister_name' in p).length, 0);
  assert.match(res.message, /public contact name/i);
  assert.strictEqual(res.nextStep, 'ask_public_name');
});
