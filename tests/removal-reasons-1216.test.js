'use strict';

/**
 * 16 Dec 2026 (Arthur): fourteen agents who had not paid were taken off in
 * King under "They're leaving: cancelled or won't pay". They got "We're sad
 * to see you go" and a goodbye film, not the kind note with their payment
 * link, and their ID details were set to be deleted after 30 days. The
 * leaving reason is now only for an agent who told us they are going; not
 * paying is "Has not paid yet". Records kept under the old wording still
 * read as the leaving reason.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const goodbye = require('../services/agentGoodbyeService');
const billing = require('../services/billingOpsService');

const app = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');

test('the leaving reason says it is for agents who told us, and points non-payment at Has not paid yet', () => {
  const leaving = goodbye.removalReason('cancelled');
  assert.strictEqual(leaving.label, "They told us they're leaving");
  assert.match(leaving.does, /Not for an agent who hasn't paid: choose Has not paid yet\./);
  assert.match(goodbye.removalReason('not_paying').does, /^For an agent who has not paid\./);
  assert.ok(!goodbye.REMOVAL_REASONS.some((reason) => /won't pay/.test(reason.label)), 'no reason offers "won\'t pay" any more');
});

test('agents removed under the old wording still read as the leaving reason, and can still come back', () => {
  for (const text of ["They're leaving: cancelled or won't pay", "They're leaving: cancelled or won't pay — moving to Nairobi", "They told us they're leaving", "They told us they're leaving — moving abroad"]) {
    const agent = { removed_at: '2026-12-15T16:05:00Z', removed_reason: text, removal_snapshot: {} };
    assert.strictEqual(goodbye.removalCode(agent), 'cancelled', text);
    assert.strictEqual(goodbye.canRejoin(agent), true, text);
  }
  assert.strictEqual(goodbye.removalCode({ removed_at: 'x', removed_reason: 'Has not paid yet', removal_snapshot: {} }), 'not_paying');
});

test("King's remove screen: the same wording, and Has not paid yet says it sends the payment link", () => {
  assert.match(app, /\{ code: "cancelled", label: "They told us they're leaving", does: "Only for an agent who told us they're leaving\./);
  assert.match(app, /Not for an agent who hasn't paid: choose Has not paid yet\." \}/);
  assert.doesNotMatch(app, /cancelled or won't pay/);
  assert.match(app, /If they just haven't paid, cancel and choose Has not paid yet\./);
  assert.match(app, /code === "not_paying"\s*\n\s*\? `Remove \$\{name\}\? \$\{reason\.label\}\.\\n\\n• Their listings and profile come off makaug\\n• Their login is closed\\n• They get a kind note with their payment link; when they pay, everything comes back by itself`/);
});

test('the note to somebody whose account was closed never says they left', () => {
  const note = billing.rejoinMessage({ agent: { full_name: 'Testa Agent' }, fee: 50000, payLink: 'https://makaug.com/pay/MKTEST17', left: true });
  assert.match(note, /When your agent account was closed, we took your listings down, and new ones can't go up for now\./);
  assert.doesNotMatch(note, /When you left/);
});
