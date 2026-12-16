'use strict';

/**
 * 16 Dec 2026, 13:30 in Kampala. Somebody with no profile with us, who had
 * been told to say hi to this number, wrote "You said i hi this number to set
 * up my account" and was sent the login page. Setting up, creating or opening
 * an account is joining makaug, and a person sets it up with them. Logging in,
 * passwords and saved properties keep the login help.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const db = require('../config/database');
const desk = require('../services/leadDeskService');
const ai = require('../services/aiService');
const route = require('../routes/whatsapp').__test;

test('"set up my account" is joining; logging in and saved properties are not', () => {
  for (const said of ['You said i hi this number to set up my account', 'I want to create an account', 'Please register me', 'open an account', 'set up my makaug account please']) {
    assert.strictEqual(route.setsUpAnAccount(said), true, said);
    assert.strictEqual(route.contextualPageRouteFromMessage(said), 'agent_registration', said);
    assert.strictEqual(ai.heuristicIntent(said).intent, 'agent_registration', said);
  }
  for (const said of ['How do I create an account to save properties?', 'I cannot log in to my account', 'forgot my password', 'reset my account password']) {
    assert.strictEqual(route.setsUpAnAccount(said), false, said);
    assert.strictEqual(ai.heuristicIntent(said).intent, 'account_help', said);
  }
});

test('as it came in, after the welcome: the join reply, with Ronald to call, not the login page', async () => {
  const saved = { query: db.query, getClient: db.getClient, team: desk.sendToTeam };
  const query = async () => ({ rows: [], rowCount: 0 });
  db.query = query;
  db.getClient = async () => ({ query, release: () => {} });
  desk.sendToTeam = async () => [];
  try {
    const reply = await route.processMessage('256700000647', 'You said i hi this number to set up my account', null, null, {
      session: { phone: '256700000647', current_step: 'main_menu', language: 'en', listing_draft: {}, session_data: {}, last_message_at: new Date(Date.now() - 3 * 3600e3).toISOString() },
      language: 'en'
    });
    assert.match(reply.message, /Join makaug as an agent/);
    assert.match(reply.message, /from our team will call you shortly to get you set up/);
    assert.doesNotMatch(reply.message, /Login help|\/login/);
  } finally {
    db.query = saved.query;
    db.getClient = saved.getClient;
    desk.sendToTeam = saved.team;
  }
});
