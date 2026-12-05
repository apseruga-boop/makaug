'use strict';
// King desk › Owes us money (Arthur, 5 Dec 2026): "not aligned … some people have been removed and
// some people are still there". The list, its count and total, the sidebar badge and the staff desk
// view all come from pipe.owes(), which now keeps only the people Sales says owe.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const db = require('../config/database');
const pipe = require('../services/staffPipeline');
const { plainTitle } = require('../services/owesMoneyPage');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
test.after(async () => { try { await db.pool.end(); } catch (_) {} });

async function withDb(handler, fn) {
  const orig = db.query;
  db.query = async (sql, params) => ({ rows: (await handler(String(sql), params)) || [] });
  try { return await fn(); } finally { db.query = orig; }
}

const now = Date.now();
const daysAgo = (d) => new Date(now - d * 86400000).toISOString();
const link = (over) => Object.assign({
  status: 'open', purpose: 'agent_subscription', is_test: false, fee_exempt: false, amount_ugx: 50000,
  opened_at: null, paid_at: null, paid_elsewhere_at: null, paid_until: null, sent_at: daysAgo(6), created_at: daysAgo(6),
  fee_offer_mode: null, fee_offer_until: null, billing_reminder_log: null, last_payment_on: null,
  agent_removed_at: null, agent_billing_suspended_at: null, agent_approved_at: daysAgo(8),
  property_id: null, st_listing_id: null, property_title: null, property_status: null, property_agent_id: null
}, over);
const landA = '11111111-1111-4111-8111-111111111111';
const landB = '22222222-2222-4222-8222-222222222222';
const plot = '33333333-3333-4333-8333-333333333333';
const gone = '44444444-4444-4444-8444-444444444444';

const LINKS = [
  link({ code: 'MKLIVE1', agent_id: 'a1', agent_name: 'Live Agent (test)', agent_status: 'approved', agent_phone: '+256700900401' }),
  link({ code: 'MKREMOVED', agent_id: 'a2', agent_name: 'Removed Agent (test)', agent_status: 'suspended', agent_removed_at: daysAgo(3), agent_phone: '+256700900402' }),
  link({ code: 'MKPENDING', agent_id: 'a3', agent_name: 'Pending Agent (test)', agent_status: 'pending', sent_at: null, agent_phone: '+256700900403' }),
  link({ code: 'MKREJECTED', agent_id: 'a4', agent_name: 'Rejected Agent (test)', agent_status: 'rejected', agent_phone: '+256700900404' }),
  link({ code: 'MKTAKENDOWN', agent_id: 'a5', agent_name: 'Taken Down (test)', agent_status: 'approved', agent_billing_suspended_at: daysAgo(40), paid_until: '2026-10-20', agent_approved_at: daysAgo(60), agent_phone: '+256700900405' }),
  link({ code: 'MKTWICE1', agent_id: 'a6', agent_name: 'Asked Twice (test)', agent_status: 'approved', agent_phone: '+256700900406', sent_at: daysAgo(9), created_at: daysAgo(9) }),
  link({ code: 'MKTWICE2', agent_id: 'a6', agent_name: 'Asked Twice (test)', agent_status: 'approved', agent_phone: '+256700900406', sent_at: daysAgo(2), created_at: daysAgo(2) }),
  // The same plot sent in twice: Sales says the second copy owes nothing of its own.
  link({ code: 'MKLAND1', purpose: 'listing_fee', amount_ugx: 20000, property_id: landA, property_title: '**1 acre of land for sale – ngongolo, kajjansi | entebbe road**', property_status: 'approved', sent_to: '+256700900407' }),
  link({ code: 'MKLAND2', purpose: 'listing_fee', amount_ugx: 20000, property_id: landB, property_title: '**1 acre of land for sale – ngongolo, kajjansi | entebbe road**', property_status: 'approved', sent_to: '+256700900407' }),
  link({ code: 'MKPLOT', purpose: 'listing_fee', amount_ugx: 20000, property_id: plot, payer_name: 'Plot Owner (test)', property_title: 'Plot for Sale in Matugga', property_status: 'approved', sent_to: '+256700900408' }),
  // A listing that was deleted/rejected is not on Sales' owing list.
  link({ code: 'MKGONE', purpose: 'listing_fee', amount_ugx: 20000, property_id: gone, property_title: 'Rejected house', property_status: 'rejected', sent_to: '+256700900409' })
];
const SALES_LISTINGS = [
  { id: landA, billing_state: 'due', duplicate_of: null, owner_name: '', title: LINKS[7].property_title },
  { id: landB, billing_state: 'due', duplicate_of: landA, owner_name: '', title: LINKS[8].property_title },
  { id: plot, billing_state: 'due', duplicate_of: null, owner_name: 'Plot Owner (test)', title: 'Plot for Sale in Matugga' }
];

function handler(sql) {
  if (/billing_settings/.test(sql)) return [{ key: 'agent_fee', value: { monthly_ugx: 50000 } }];
  if (/FROM pay_links l/.test(sql)) return LINKS;
  return [];
}

test('owes keeps only people Sales says owe: removed, pending, rejected agents and dead or copied listings drop off', async () => {
  const billingOps = require('../services/billingOpsService');
  const orig = billingOps.listerBillingRows;
  billingOps.listerBillingRows = async () => SALES_LISTINGS;
  try {
    await withDb(handler, async () => {
      const o = await pipe.owes('ronald');
      const codes = o.items.map((x) => x.pay_code).sort();
      assert.deepEqual(codes, ['MKLAND1', 'MKLIVE1', 'MKPLOT', 'MKTAKENDOWN', 'MKTWICE2']);
      assert.equal(o.total_ugx, 3 * 50000 + 2 * 20000);
      assert.equal(o.items.length, new Set(o.items.map((x) => x.chase_id)).size, 'one row per person');
      const land = o.items.find((x) => x.pay_code === 'MKLAND1');
      assert.doesNotMatch(land.name + land.title, /\*\*/);
      assert.equal(land.title, '1 acre of land for sale – ngongolo, kajjansi, entebbe road');
      assert.equal(land.phone, '•••407');
      const down = o.items.find((x) => x.pay_code === 'MKTAKENDOWN');
      assert.equal(down.remove_flag, true);
      assert.ok(down.unpaid_days >= 30);
      assert.equal(o.items.find((x) => x.pay_code === 'MKLIVE1').remove_flag, false);
      for (const x of o.items) assert.doesNotMatch(String(x.phone), /\d{4,}/);
    });
  } finally { billingOps.listerBillingRows = orig; }
});

test('when the Sales listing read fails, a listing still has to be live and not an agent\'s', () => {
  assert.equal(pipe.linkStillOwed({ property_id: 'x', property_status: 'approved' }, null), true);
  assert.equal(pipe.linkStillOwed({ property_id: 'x', property_status: 'rejected' }, null), false);
  assert.equal(pipe.linkStillOwed({ property_id: 'x', property_status: 'approved', property_agent_id: 'a' }, null), false);
  assert.equal(pipe.linkStillOwed({ property_id: 'x', property_status: 'hidden', lister_billing_suspended_at: new Date() }, null), true);
  assert.equal(pipe.linkStillOwed({ agent_id: 'a', agent_status: null }, null), false);
  assert.equal(pipe.linkStillOwed({ agent_id: 'a', agent_status: 'approved', agent_removed_at: new Date() }, null), false);
});

test('titles lose their markdown', () => {
  assert.equal(plainTitle('**1 acre of land for sale – ngongolo, kajjansi | entebbe road**'), '1 acre of land for sale – ngongolo, kajjansi, entebbe road');
});

test('the Sales "Asked for money" card counts the same people (removed agents and dead listings are not waiting)', () => {
  const src = read('services/payChaseService.js');
  assert.match(src, /a\.removed_at AS agent_removed_at/);
  assert.match(src, /linkStillOwed\(l, owingByListing\)/);
});

test('King owes page shows one plain line per person and sorts by stage', () => {
  const kd = read('assets/king-desk.js');
  assert.match(kd, /function owesLine\(x\)/);
  assert.match(kd, /OWES_ORDER/);
  // header count, badge and staff desk read the same list
  assert.match(kd, /S\.counts\.owes = items\.length/);
  assert.match(read('routes/staffDesk.js'), /owes: \(owes\.items \|\| \[\]\)\.length/);
});
