'use strict';
// MoMo merchant-till SMS (Arthur, 6 Dec 2026): "You have received UGX 50000 from <NAME> at <time>. Fee: 250.
// Message: Till:27248497. Transaction ID: <id>." There is no payer phone number, only a name. The same reader
// serves Record payments (pasted text or a screenshot) and the MoMo forwarder. Names and IDs below are made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const db = require('../config/database');
const { parseMomoSms, titleCaseName } = require('../services/momoSmsParser');
const smsProof = require('../services/paymentSmsProof');
const revenue = require('../services/revenueService');
const match = require('../services/momoPayerMatch');
const dayClose = require('../services/momoDayClose');
const { isStaffSharedKingTool } = require('../utils/staffSharedKingTools');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
test.after(async () => { try { await db.pool.end(); } catch (_) {} });

const SMS = 'You have received UGX 50000 from JANE AKELLO at 2026-12-06 14:30:16.  Fee: 250. Message: Till:27248497. Transaction ID: 45600000001. Download MoMo App http://bit.ly/3KGlEJJ to get 500MBs.';

async function withDb(handler, fn) {
  const orig = db.query;
  db.query = async (sql, params) => { const r = await handler(String(sql), params || []); return { rows: r || [], rowCount: (r || []).length }; };
  try { return await fn(); } finally { db.query = orig; }
}

test('the exact till SMS: amount, name (title-cased, raw kept), time in Kampala, fee, net, till, transaction ID', () => {
  const r = parseMomoSms(SMS);
  assert.equal(r.recognised, true);
  assert.equal(r.direction, 'in');
  assert.equal(r.amount_ugx, 50000);
  assert.equal(r.fee_ugx, 250);
  assert.equal(r.net_ugx, 49750);
  assert.equal(r.payer_name, 'Jane Akello');
  assert.equal(r.payer_name_raw, 'JANE AKELLO');
  assert.equal(r.payer_phone, null, 'this SMS has no payer number');
  assert.equal(r.till, '27248497');
  assert.equal(r.txn_id, '45600000001');
  assert.equal(r.paid_at, '2026-12-06T11:30:16.000Z', '14:30:16 EAT is 11:30:16 UTC, seconds kept');
  assert.equal(r.paid_at_kampala, '2026-12-06 14:30:16 EAT');
  assert.equal(r.to_makaug, true);
  assert.equal(r.network, 'mtn');
});

test('tolerant variants read the same: commas, UGX 50,000, lower case, doubled spaces, line breaks', () => {
  const variants = [
    SMS.replace('UGX 50000', 'UGX 50,000'),
    SMS.replace('UGX 50000', 'UGX50,000'),
    SMS.toLowerCase(),
    SMS.replace(/ /g, '  '),
    SMS.replace('. Fee', '.\nFee').replace('. Message', '.\r\nMessage'),
    SMS.replace('UGX 50000', 'ugx 50,000.00')
  ];
  for (const v of variants) {
    const r = parseMomoSms(v);
    assert.equal(r.amount_ugx, 50000, v);
    assert.equal(r.fee_ugx, 250, v);
    assert.equal(r.net_ugx, 49750, v);
    assert.equal(r.payer_name, 'Jane Akello', v);
    assert.equal(r.till, '27248497', v);
    assert.equal(r.txn_id, '45600000001', v);
    assert.equal(r.paid_at, '2026-12-06T11:30:16.000Z', v);
  }
});

test('other formats: a payer number in the text, the older date style, no fee, an AM/PM time', () => {
  const withPhone = parseMomoSms('You have received UGX 1,250,000 from MARY-ANN O\'NEIL (0772 123 456) on 06/12/2026 2:30 PM. Fee: UGX 6,250. Transaction ID: AB12.34');
  assert.equal(withPhone.amount_ugx, 1250000);
  assert.equal(withPhone.fee_ugx, 6250);
  assert.equal(withPhone.net_ugx, 1243750);
  assert.equal(withPhone.payer_name, "Mary-Ann O'Neil");
  assert.equal(withPhone.payer_phone, '0772123456');
  assert.equal(withPhone.paid_at, '2026-12-06T11:30:00.000Z');
  const noFee = parseMomoSms('You have received UGX 50,000 from JOHN DOE at 2026-12-06 09:05:00. Transaction ID: 45600000002.');
  assert.equal(noFee.fee_ugx, null);
  assert.equal(noFee.net_ugx, 50000);
  const sent = parseMomoSms('You have sent UGX 20,000 to MAKAUG LTD at 2026-12-06 09:05:00. Transaction ID: 45600000003.');
  assert.equal(sent.direction, 'out');
  assert.equal(sent.payer_name, null, 'on a "sent" SMS the name is the person paid, not a payer');
  assert.equal(parseMomoSms('hello there').recognised, false);
  assert.equal(titleCaseName('  jane   AKELLO '), 'Jane Akello');
});

test('Record payments and the forwarder read the SMS the same way', () => {
  const proof = smsProof.parseSmsText(SMS);
  assert.equal(proof.amount_ugx, 50000);
  assert.equal(proof.fee_ugx, 250);
  assert.equal(proof.net_ugx, 49750);
  assert.equal(proof.sender_name, 'Jane Akello');
  assert.equal(proof.sender_name_raw, 'JANE AKELLO');
  assert.equal(proof.till, '27248497');
  assert.equal(proof.txn_id, '45600000001');
  assert.equal(proof.paid_at, '2026-12-06T11:30:16.000Z');
  assert.equal(proof.sender_phone, null);
  const fwd = revenue.parseMoneySms(SMS, '');
  assert.equal(fwd.amount_ugx, 50000);
  assert.equal(fwd.reference, '45600000001');
  assert.equal(fwd.counterparty, 'JANE AKELLO', 'no stray "at" after the name');
  assert.equal(fwd.fee_ugx, 250);
  assert.equal(fwd.till, '27248497');
  assert.equal(fwd.account_key, 'mtn_momopay', 'merchant-till money lands on the merchant-code line');
  // A phone-less screenshot read by OCR (stray spaces and a doubled space) still works.
  const ocr = smsProof.parseSmsText(SMS.replace('UGX 50000', 'U G X 50,000').replace('Fee: 250', 'Fee: 25O'));
  assert.equal(ocr.amount_ugx, 50000);
  assert.equal(ocr.fee_ugx, 250);
});

test('a transaction ID can never make two payments: repeat paste is refused, with who it was recorded for', async () => {
  const ledger = [{ id: 'e1', amount_ugx: 50000, paid_at: '2026-12-06T00:00:00Z', agent_name: 'Fake Agent' }];
  await withDb((sql) => (/FROM revenue_entries e LEFT JOIN agents/.test(sql) ? ledger : []), async () => {
    const used = await smsProof.txnUsed('45600000001');
    assert.match(used, /^already in the payments ledger \(UGX 50,000 for Fake Agent/);
  });
  // The whole save is refused at the guard (422), before anything is stored.
  await withDb((sql) => {
    if (/FROM revenue_entries e LEFT JOIN agents/.test(sql)) return ledger;
    if (/FROM agents/.test(sql) || /FROM properties/.test(sql)) return [];
    return [];
  }, async () => {
    await assert.rejects(
      smsProof.submitProof({ phone: '0772000111', personKey: 'tester', ocrText: SMS, pasted: true, fields: { amount_ugx: 50000, txn_id: '45600000001', paid_at: '2026-12-06T11:30:16.000Z', sender_name: 'Jane Akello' }, now: new Date('2026-12-06T16:00:00Z') }),
      (e) => e.status === 422 && /already in the payments ledger/.test(e.message)
    );
  });
});

test('a pasted-text proof is stored once; a second save at the same moment is refused (unique ID)', async () => {
  const billing = require('../services/billingOpsService');
  const origClaim = billing.createClaim; billing.createClaim = async () => ({ claim: { id: 'c1' } });
  let inserts = 0; let stored = null;
  const handler = (sql, params) => {
    if (/INSERT INTO payment_sms_proofs/.test(sql)) {
      inserts += 1; stored = params;
      if (inserts > 1) { const e = new Error('dup'); e.code = '23505'; throw e; }
      return [{ id: 'p1', sender_name: params[12], txn_id: params[14], amount_ugx: params[11] }];
    }
    return [];
  };
  try {
    await withDb(handler, async () => {
      const args = { phone: '0772000111', personKey: 'tester', ocrText: SMS, pasted: true, fields: { amount_ugx: 50000, fee_ugx: 250, txn_id: '45600000001', paid_at: '2026-12-06T11:30:16.000Z', sender_name: 'Jane Akello', till: '27248497' }, now: new Date('2026-12-06T16:00:00Z') };
      const ok = await smsProof.submitProof(args);
      assert.equal(ok.net_ugx, 49750);
      assert.equal(ok.fee_ugx, 250);
      assert.equal(ok.account, 'mtn_momopay');
      assert.match(stored[5], /^text:[0-9a-f]{16}$/, 'the pasted text is the proof when there is no screenshot');
      assert.ok(stored[16].some((f) => /Pasted text, no screenshot/.test(f)));
      assert.equal(JSON.parse(stored[9]).fee_ugx, 250, 'the confirmed fee is kept with what was read');
      assert.ok(!stored[16].some((f) => /Corrected by hand/.test(f)), 'title-casing the name is not a correction');
      await assert.rejects(smsProof.submitProof(args), (e) => e.status === 409);
    });
  } finally { billing.createClaim = origClaim; }
});

test('the forwarder: a repeat forward of one transaction ID is a duplicate, never a second row', async () => {
  let inserts = 0;
  const seenRefs = new Set();
  const fake = {
    query: async (sql, params) => {
      if (/SELECT id FROM money_sms_inbox WHERE direction = 'in' AND LOWER\(reference\)/.test(sql)) return { rows: seenRefs.has(String(params[0]).toLowerCase()) ? [{ id: 1 }] : [] };
      if (/INSERT INTO money_sms_inbox/.test(sql)) { inserts += 1; seenRefs.add(String(params[7]).toLowerCase()); return { rows: [{ id: inserts, direction: 'in', amount_ugx: 50000, reference: params[7], received_at: params[0] }] }; }
      return { rows: [] };
    }
  };
  const first = await revenue.ingestMoneySms(fake, { body: SMS, sender: 'MTN' });
  assert.equal(first.duplicate, undefined);
  assert.equal(first.sms.received_at, '2026-12-06T11:30:16.000Z', 'the SMS own time is used when the phone sends none');
  const again = await revenue.ingestMoneySms(fake, { body: SMS.replace(/ /g, '  '), sender: 'M-Money' });
  assert.equal(again.duplicate, true);
  assert.equal(inserts, 1);
  assert.match(read('db/migrations/275_money_sms_one_row_per_txn.sql'), /CREATE UNIQUE INDEX IF NOT EXISTS ux_money_sms_in_txn/);
  assert.match(read('scripts/rollback-275-money-sms-txn-index.sql'), /DROP INDEX IF EXISTS ux_money_sms_in_txn/);
});

test('the payer name finds the right person: swapped words, a typo, extra words; never a different person', () => {
  assert.ok(match.nameScore('JANE AKELLO', 'Jane Akello').score >= 0.95);
  assert.ok(match.nameScore('JANE AKELLO', 'Akello Jane').score >= 0.95);
  assert.ok(match.nameScore('JANE AKELLO', 'Jane Akelo').score >= 0.8, 'one slip in a word still matches');
  assert.ok(match.nameScore('JANE AKELLO', 'Jane Akello Okot').score >= 0.8);
  assert.equal(match.nameScore('JANE AKELLO', 'Peter Okoth').score, 0);
  assert.ok(match.nameScore('JANE AKELLO', 'Jane Nabirye').score < 0.6, 'only a first name in common is a weak match');
  assert.equal(match.amountFit(50000, 50000), 'exact');
  assert.equal(match.amountFit(100000, 50000), 'months');
});

test('suggestions: the likely agent first with what is owed, phone masked, nothing assigned, no match gives an empty list', async () => {
  const handler = (sql) => {
    if (/FROM agents WHERE id = \$1/.test(sql)) return [{ phone: '0772000123' }];
    if (/FROM agents LIMIT/.test(sql)) return [
      { id: '11111111-1111-4111-8111-111111111111', full_name: 'Jane Akello', company_name: null, greeting_name: null, status: 'approved', paid_until: '2026-11-20', fee_exempt: false, removed: false, phone: '0772000123' },
      { id: '22222222-2222-4222-8222-222222222222', full_name: 'Jane Nabirye', company_name: null, greeting_name: null, status: 'approved', paid_until: '2026-12-30', fee_exempt: false, removed: false, phone: '0772000456' },
      { id: '33333333-3333-4333-8333-333333333333', full_name: 'Peter Okoth', company_name: 'Okoth Homes', greeting_name: null, status: 'approved', paid_until: null, fee_exempt: false, removed: false, phone: '0772000789' }
    ];
    if (/FROM properties/.test(sql)) return [{ id: '44444444-4444-4444-8444-444444444444', lister_name: 'Akello Jane', lister_phone: '0772000999', title: 'Two bedroom house, Fake Estate', paid_until: null }];
    return [];
  };
  const staffPipeline = require('../services/staffPipeline');
  const origOwes = staffPipeline.owes;
  staffPipeline.owes = async () => ({ items: [{ id: '11111111-1111-4111-8111-111111111111', owed_ugx: 50000, days_waiting: 9, pay_code: 'MK1' }] });
  try {
    await withDb(handler, async () => {
      const s = await match.suggest({ name: 'Jane Akello', amount: 50000 });
      assert.equal(s[0].token, 'agent:11111111-1111-4111-8111-111111111111');
      assert.equal(s[0].owed_ugx, 50000);
      assert.equal(s[0].fit, 'exact');
      assert.equal(s[0].strength, 'strong');
      assert.equal(s[0].phone, '•••123');
      assert.ok(s.every((x) => !/\d{4,}/.test(x.phone)), 'phones are masked');
      assert.ok(s.some((x) => x.kind === 'owner' && x.token.startsWith('owner:')), 'listing owners are suggested too');
      assert.ok(!s.some((x) => x.name === 'Peter Okoth'));
      assert.equal(JSON.stringify(s).includes('0772000123'), false);
      assert.deepEqual(await match.suggest({ name: 'Zed Qwerty', amount: 50000 }), []);
      const found = await match.search('okoth');
      assert.equal(found[0].name, 'Peter Okoth');
      assert.equal((await match.search('0772000456'))[0].name, 'Jane Nabirye', 'search by number works too');
      assert.equal(await match.phoneFor('agent:11111111-1111-4111-8111-111111111111'), '0772000123', 'the full number is only resolved on the server');
    });
  } finally { staffPipeline.owes = origOwes; }
});

test('the day balance counts what was left after MoMo\'s fee, and shows the fees', async () => {
  const day = dayClose.kampalaDay();
  const handler = (sql) => {
    if (/FROM payment_sms_proofs p/.test(sql)) return [{ id: 1, amount_ugx: 50000, txn_id: 'T1', sender_phone_key: null, phone_key: '772000123', network: 'mtn', ocr_text: 'Till:27248497', parsed: { fee_ugx: 250, sender_name: 'Jane Akello', till: '27248497' }, status: 'pending', paid_at: `${day}T07:00:00Z`, agent_name: 'Jane Akello' }];
    if (/FROM money_accounts WHERE active/.test(sql)) return [{ key: 'mtn_momo', name: 'MTN Mobile Money', kind: 'mobile_money' }, { key: 'mtn_momopay', name: 'MTN MoMo merchant code', kind: 'mobile_money' }];
    if (/FROM money_accounts WHERE key = \$1/.test(sql)) return [{ key: 'absa_ugx', name: 'Absa — UGX account' }];
    if (/FROM momo_day_close WHERE day = \$1/.test(sql)) return [{ day_text: day, balance_ugx: 149750, balance_at: `${day}T15:00:00Z`, bank_status: 'none' }];
    if (/FROM momo_day_close/.test(sql) && /day < \$1/.test(sql)) return [{ day_text: '2026-01-01', balance_ugx: 100000, transfer_ugx: null }];
    return [];
  };
  await withDb(handler, async () => {
    const v = await dayClose.dayView({ day });
    assert.equal(v.account.key, 'mtn_momopay', 'with no account chosen, the page opens on the line the payments went to');
    assert.equal(v.recorded_ugx, 50000);
    assert.equal(v.fees_ugx, 250);
    assert.equal(v.expected_ugx, 149750);
    assert.equal(v.difference_ugx, 0);
    assert.equal(v.mismatch, false);
    assert.equal(v.payments[0].net_ugx, 49750);
    assert.equal(v.payments[0].payer_name, 'Jane Akello');
    assert.equal(v.payments[0].payer, '', 'no number on the SMS, so no number is shown');
  });
});

test('routes and the page: staff can read, search and record; the page has the paste box and the confirm step', () => {
  assert.equal(isStaffSharedKingTool('/desk/payments/read', 'POST'), true);
  assert.equal(isStaffSharedKingTool('/desk/payments/record', 'POST'), true);
  assert.equal(isStaffSharedKingTool('/desk/payments/find', 'GET'), true);
  const routes = read('routes/staffDesk.js');
  assert.match(routes, /b\.confirmed !== true/, 'a payment is never saved without Ronald confirming');
  assert.match(routes, /Pick who this payment is for/);
  const page = read('assets/record-payments.js');
  assert.match(page, /data-rp-text/);
  assert.match(page, /\/desk\/payments\/read/);
  assert.match(page, /confirmed: true/);
  assert.match(page, /This is them/);
  assert.match(page, /step="1"/, 'the date and time keep the seconds from the SMS');
  assert.match(page, /slice\(0, 19\)/, 'Kampala time written into the form includes seconds');
  assert.doesNotMatch(page, /who = P\.sugg\[0\]|S\.pay\.who = \(S\.pay\.sugg/, 'no automatic pick of the first suggestion');
  assert.match(read('services/kingDesk.js') + read('assets/king-desk.js'), /paid by/);
});

test('every new phrase is in all 8 language packs', () => {
  const src = read('assets/record-payments.js');
  const phrases = new Set();
  for (const mm of src.matchAll(/>([^<>{}'"]*[A-Za-z][^<>{}'"]*)</g)) phrases.add(mm[1].replace(/^[^A-Za-z0-9(]+\s*/, '').trim());
  for (const mm of src.matchAll(/(?:tag\('[a-z]+', |msg\('[^']+', |row\(|pill\(|new Error\()'([^']+)'/g)) phrases.add(mm[1].replace(/^[^A-Za-z0-9(]+\s*/, '').trim());
  ['Paste the SMS text', 'Read the text', 'What I read', 'Net after fee', 'Time (Kampala)', 'Till', 'This is them', 'Chosen', 'same name', 'similar name', 'exact amount owed',
    'No name matched. Search below or type their phone number.', 'Pick who this payment is for, or type their phone number.', 'Check the details and tap Save payment.'].forEach((p) => phrases.add(p));
  for (const lang of ['lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
    const pack = JSON.parse(read(`assets/i18n/site-${lang}.json`)).phrases;
    assert.deepEqual([...phrases].filter((p) => p && !pack[p]), [], `${lang} is missing phrases`);
  }
});
