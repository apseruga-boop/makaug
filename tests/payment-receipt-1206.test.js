'use strict';

/**
 * 6 Dec 2026 (the owner): "as soon as the payment is recorded ... a text
 * message needs to go automatically to the person who's paid ... thank you
 * for your payment, received and recorded ... the date it's valid from ...
 * celebratory and a good kind message ... a link to their profile".
 *
 * That evening an agent's UGX 50,000 was recorded in the Agent Manager and she
 * was told nothing. Every recorded agent plan or listing fee now sends one
 * receipt, whichever screen it was recorded on.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const db = require('../config/database');
const receipts = require('../services/paymentReceiptService');
const bridge = require('../services/whatsappWebBridgeService');
const leadDesk = require('../services/leadDeskService');

const read = (...parts) => fs.readFileSync(path.join(__dirname, '..', ...parts), 'utf8');

const AGENT_RECEIPT = [
  '🎉 *Thank you, Testa! Your payment is in.*',
  '',
  "We've received and recorded your payment. Here is your receipt:",
  '',
  '🧾 *makaug receipt* · No. 6AA78A4F',
  '💰 UGX 50,000 · MTN Mobile Money',
  '📅 Paid on 6 Dec 2026',
  '✅ Agent plan, 1 month',
  '🗓️ Valid from *6 Dec 2026* to *5 Jan 2027*',
  '🔖 Transaction ID: 10000000001',
  '',
  'Your profile and your properties stay live on makaug.',
  '👤 Your profile: makaug.com/a/testa',
  '',
  "Your next payment is due on *6 Jan 2027*, and we'll remind you a few days before.",
  '',
  'Thank you for growing with makaug! Keep sending us your properties here. 🏡',
  '',
  'Phillip, makaug.com'
].join('\n');

test('the receipt: thanks, the amount, how, the days it covers, when the next is due, and their page', () => {
  const text = receipts.buildPaymentReceipt({
    who: 'agent', name: 'Testa', amountUgx: 50000, method: 'mtn_momopay', paidAt: '2026-12-06',
    periodStart: '2026-12-06', periodEnd: '2027-01-05', months: 1, reference: '10000000001',
    receiptNo: receipts.receiptNumber('6aa78a4f-1111-4111-8111-111111111111'), link: 'makaug.com/a/testa'
  });
  assert.strictEqual(text, AGENT_RECEIPT);
  // Three months, cash (no transaction ID), back after being taken down.
  const back = receipts.buildPaymentReceipt({
    who: 'agent', name: 'Testa', amountUgx: 150000, method: 'cash', paidAt: '2026-12-06',
    periodStart: '2026-12-06', periodEnd: '2027-03-05', months: receipts.monthsBetween('2026-12-06', '2027-03-05'), backLive: true, link: 'makaug.com/a/testa'
  });
  assert.match(back, /💰 UGX 150,000 · cash\n/);
  assert.match(back, /✅ Agent plan, 3 months\n🗓️ Valid from \*6 Dec 2026\* to \*5 Mar 2027\*\n\nYour profile and your properties are back up on makaug 🙌\n/);
  assert.doesNotMatch(back, /Transaction ID|\n\n\n/);
  // A private lister: their listing, no promise of a reminder.
  const listing = receipts.buildPaymentReceipt({
    who: 'listing', name: 'Mary', amountUgx: 20000, method: 'airtel_money', paidAt: '2026-12-06',
    periodStart: '2026-12-06', periodEnd: '2027-01-05', months: 1, title: '2 bedroom house in Kira', link: 'makaug.com/p/b0000001', remind: false
  });
  assert.match(listing, /^🎉 \*Thank you, Mary! Your payment is in\.\*/);
  assert.match(listing, /✅ \*2 bedroom house in Kira\*, 1 month\n/);
  assert.match(listing, /Your listing stays live on makaug\.\n🏡 Your listing: makaug\.com\/p\/b0000001\n\nYour next payment is due on \*6 Jan 2027\*\.\n/);
  assert.match(listing, /Thank you for listing with makaug! 🏡\n\nPhillip, makaug\.com$/);
  // No name: no stray comma.
  assert.match(receipts.buildPaymentReceipt({ amountUgx: 50000 }), /^🎉 \*Thank you! Your payment is in\.\*/);
  // Never anything that asks for money.
  for (const t of [text, back, listing]) assert.doesNotMatch(t, /27248497|pay here|merchant code|undefined|null|NaN/);
});

test('in the quiet hours it waits for 7am in Kampala; by day it goes at once', () => {
  const at = (iso) => receipts.quietHoursSendAt(new Date(iso));
  assert.strictEqual(at('2026-12-06T18:59:00Z'), null, '21:59 in Kampala');
  assert.strictEqual(at('2026-12-06T19:00:00Z'), '2026-12-07T04:00:00.000Z', '22:00 → 07:00 the next morning');
  assert.strictEqual(at('2026-12-06T20:40:00Z'), '2026-12-07T04:00:00.000Z', '23:40 → 07:00 the next morning');
  assert.strictEqual(at('2026-12-06T02:00:00Z'), '2026-12-06T04:00:00.000Z', '05:00 → 07:00 that morning');
  assert.strictEqual(at('2026-12-06T04:00:00Z'), null, '07:00');
  assert.strictEqual(at('2026-12-06T10:00:00Z'), null);
});

/** A made-up database that keeps what the receipt reads and records what it writes. */
function fakeDb({ entry, agent = null, property = null }) {
  const state = { queued: [], marks: [] };
  const query = async (sql, params = []) => {
    const s = String(sql);
    if (/FROM revenue_entries WHERE id = \$1/.test(s)) return { rows: entry && entry.id === params[0] ? [entry] : [] };
    if (/FROM agents WHERE id = \$1/.test(s) && /billing_reminder_log/.test(s) && /SELECT/.test(s)) return { rows: agent ? [agent] : [] };
    if (/FROM properties WHERE id = \$1/.test(s) && /lister_billing_log/.test(s) && /SELECT/.test(s)) return { rows: property ? [property] : [] };
    if (/INSERT INTO outbound_message_queue/.test(s)) {
      state.queued.push({ phone: params[0], payload: JSON.parse(params[1]), meta: JSON.parse(params[3]), at: params[4] });
      return { rows: [{ id: `q${state.queued.length}`, status: 'pending' }] };
    }
    if (/UPDATE agents SET billing_reminder_log/.test(s) || /UPDATE properties SET lister_billing_log/.test(s)) {
      state.marks.push({ id: params[0], key: params[1], status: params[3] });
      const target = /UPDATE agents/.test(s) ? agent : property;
      const log = /UPDATE agents/.test(s) ? 'billing_reminder_log' : 'lister_billing_log';
      if (target) target[log] = { ...(target[log] || {}), [params[1]]: { status: params[3] } };
      return { rows: [], rowCount: 1 };
    }
    if (/FROM agents a/.test(s)) return { rows: agent ? [{ ...agent, created_at: '2026-11-18T13:18:00Z', status: 'approved', approved_listing_count: 1, user_id: 'u1' }] : [] };
    return { rows: [], rowCount: 0 };
  };
  return { state, query };
}

async function withDb(fake, run) {
  const saved = { query: db.query, getClient: db.getClient, mode: process.env.WHATSAPP_DELIVERY_MODE };
  db.query = fake.query;
  db.getClient = async () => ({ query: fake.query, release() {} });
  process.env.WHATSAPP_DELIVERY_MODE = 'web_bridge';
  require('../services/agentShortLink').clearAgentShortLinkCache();
  try {
    return await run();
  } finally {
    db.query = saved.query;
    db.getClient = saved.getClient;
    if (saved.mode === undefined) delete process.env.WHATSAPP_DELIVERY_MODE;
    else process.env.WHATSAPP_DELIVERY_MODE = saved.mode;
    require('../services/agentShortLink').clearAgentShortLinkCache();
  }
}

const ENTRY = {
  id: '6aa78a4f-1111-4111-8111-111111111111', kind: 'agent_subscription', direction: 'in', amount_ugx: 50000, method: 'mtn_momopay',
  reference: '10000000001', paid_at: '2026-12-06T00:00:00Z', period_start: '2026-12-06', period_end: '2027-01-05',
  agent_id: 'a0000001-0000-4000-8000-000000000001', property_id: null, payer_phone: null, payer_name: null, voided_at: null
};
const AGENT = { id: ENTRY.agent_id, full_name: 'Testa Nakato', greeting_name: null, phone: '+256700000977', whatsapp: '+256700000977', status: 'approved', removed_at: null, billing_reminder_log: {} };

test('recorded by day: the receipt goes at once, once, kept the week for somebody who has not written', async () => {
  const fake = fakeDb({ entry: { ...ENTRY }, agent: { ...AGENT } });
  await withDb(fake, async () => {
    const first = await receipts.sendPaymentReceipt(db, { entryId: ENTRY.id, actor: 'staff-1', now: new Date('2026-12-06T10:00:00Z') });
    assert.strictEqual(first.status, 'queued');
    assert.strictEqual(fake.state.queued.length, 1);
    const sent = fake.state.queued[0];
    assert.strictEqual(sent.phone.replace(/\D/g, ''), '256700000977');
    assert.match(sent.payload.text, /^🎉 \*Thank you, Testa! Your payment is in\.\*/);
    assert.match(sent.payload.text, /👤 Your profile: makaug\.com\/a\/testa\n/, "their page's short link");
    assert.strictEqual(sent.meta.message_kind, 'lead_handoff_agent_billing_paid');
    assert.ok(bridge.WAITS_THE_WEEK_KINDS.includes(sent.meta.message_kind), 'kept the week for their next message');
    assert.match(sent.meta.reply_dedupe_key, /6aa78a4f-1111-4111-8111-111111111111$/);
    assert.strictEqual(sent.at, null, 'now');
    assert.deepStrictEqual(fake.state.marks.map((m) => [m.key, m.status]), [['receipt:6aa78a4f-1111-4111-8111-111111111111', 'queued']]);

    const again = await receipts.sendPaymentReceipt(db, { entryId: ENTRY.id, actor: 'staff-1' });
    assert.deepStrictEqual([again.status, again.reason], ['skipped', 'already_sent']);
    assert.strictEqual(fake.state.queued.length, 1, 'never twice for one payment');
  });
});

test('recorded in the quiet hours: it waits for 7am', async () => {
  // The next 23:00 in Kampala from now, so the morning is still to come.
  const now = new Date();
  now.setUTCHours(20, 0, 0, 0);
  if (now.getTime() < Date.now()) now.setUTCDate(now.getUTCDate() + 1);
  const fake = fakeDb({ entry: { ...ENTRY }, agent: { ...AGENT } });
  await withDb(fake, async () => {
    const out = await receipts.sendPaymentReceipt(db, { entryId: ENTRY.id, now });
    const morning = new Date(now.getTime() + 8 * 3600000).toISOString();
    assert.strictEqual(out.scheduled_for, morning);
    assert.strictEqual(fake.state.queued[0].at, morning);
  });
});

test('a private lister gets theirs with the listing; what is not a plan or a fee gets none', async () => {
  const entry = { ...ENTRY, id: 'b1111111-1111-4111-8111-111111111111', kind: 'listing_fee', amount_ugx: 20000, method: 'airtel_money', reference: null, agent_id: null, property_id: 'b0000001-0000-4000-8000-000000000001' };
  const property = { id: entry.property_id, title: '**2 bedroom house in Kira**', lister_name: 'mary achieng', lister_phone: '+256700000978', lister_billing_log: {}, agent_id: null };
  const fake = fakeDb({ entry, property });
  await withDb(fake, async () => {
    const out = await receipts.sendPaymentReceipt(db, { entryId: entry.id, backLive: true, now: new Date('2026-12-06T10:00:00Z') });
    assert.strictEqual(out.status, 'queued');
    const text = fake.state.queued[0].payload.text;
    assert.match(text, /^🎉 \*Thank you, Mary! Your payment is in\.\*/);
    assert.match(text, /✅ \*2 bedroom house in Kira\*, 1 month\n/, 'the title without its stars');
    assert.match(text, /Your listing is back up on makaug 🙌\n🏡 Your listing: makaug\.com\/p\/b0000001\n/);
    assert.doesNotMatch(text, /Transaction ID/);
    assert.strictEqual(fake.state.queued[0].meta.message_kind, 'lead_handoff_lister_billing_paid');
    assert.ok(bridge.WAITS_THE_WEEK_KINDS.includes('lead_handoff_lister_billing_paid'));
    assert.strictEqual(leadDesk.waitingKindWord('lead_handoff_lister_billing_paid'), 'payment receipt');
  });
  for (const odd of [{ voided_at: '2026-12-06T11:00:00Z' }, { kind: 'advertising' }, { direction: 'out' }]) {
    const f = fakeDb({ entry: { ...ENTRY, ...odd }, agent: { ...AGENT } });
    await withDb(f, async () => {
      const out = await receipts.sendPaymentReceipt(db, { entryId: ENTRY.id });
      assert.strictEqual(out.status, 'skipped', JSON.stringify(odd));
      assert.strictEqual(f.state.queued.length, 0);
    });
  }
  const noPhone = fakeDb({ entry: { ...ENTRY }, agent: { ...AGENT, phone: '', whatsapp: '' } });
  await withDb(noPhone, async () => {
    assert.strictEqual((await receipts.sendPaymentReceipt(db, { entryId: ENTRY.id })).reason, 'no_whatsapp_number');
  });
});

test('every screen that records a payment sends it, and nobody gets two messages for one payment', () => {
  const manager = read('services', 'adminManagerPaymentService.js');
  const commit = manager.indexOf("await client.query('COMMIT');\n    // The payer's receipt");
  assert.ok(commit > 0, 'the Agent Manager and Public listers form: after the payment is saved');
  assert.match(manager.slice(commit), /if \(!result\.reinstatement\?\.rejoined\) \{\n\s+result\.receipt = await require\('\.\/paymentReceiptService'\)\.sendPaymentReceipt/);
  assert.ok(manager.indexOf('return { ...previous.result, replayed: true };') < commit, 'the same form sent twice is not a second receipt');

  const admin = read('routes', 'admin.js');
  const agentRoute = admin.slice(admin.indexOf("router.post('/revenue/agents/:id/payment'"), admin.indexOf("router.post('/revenue/entries'"));
  assert.match(agentRoute, /reinstateAgentAfterPayment\(db, \{ agentId: agent\.id, actor: adminActorId\(req\), notify: false \}\)/, 'one message: the receipt says they are back');
  assert.match(agentRoute, /sendPaymentReceipt\(db, \{\n\s+entryId: result\.entry\.id, backLive: Boolean\(result\.reinstatement\?\.reinstated\)/);
  const listingRoute = admin.slice(admin.indexOf("router.post('/revenue/listings/:id/payment'"), admin.indexOf("router.post('/revenue/entries/:id/receipt'"));
  assert.match(listingRoute, /sendPaymentReceipt/);
  assert.doesNotMatch(listingRoute, /kind: 'reinstated'/);
  assert.match(admin, /router\.post\('\/revenue\/entries\/:id\/receipt'/, 'and one for a payment recorded before today');

  const billing = read('services', 'billingOpsService.js');
  const after = billing.slice(billing.indexOf('async function afterClaimConfirmed'), billing.indexOf('async function rejectClaim'));
  assert.match(after, /entry\.kind === 'listing_fee'[\s\S]{0,200}sendPaymentReceipt\(db, \{ entryId: entry\.id, backLive: Boolean\(result\.back_live\), actor \}\)/, 'a confirmed "I have paid" for a listing');
  assert.match(after, /Not taken down, just paid[\s\S]{0,120}sendPaymentReceipt\(db, \{ entryId: entry\.id, actor \}\)/, 'and for an agent');
  assert.match(after, /welcome_back|reinstatement\.notice/, 'a taken-down agent still gets the one notice they had');
  assert.match(billing, /back_live: Boolean\(property\.lister_billing_suspended_at\)/);
});
