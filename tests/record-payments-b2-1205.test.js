'use strict';
// Record payments (Arthur, 5 Dec 2026, design B2): staff record each MoMo payment with its SMS proof,
// upload the end-of-day balance photo and log the transfer to the Absa UGX account; King ticks
// "money arrived" next morning. These tests check what staff and King can observe.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const db = require('../config/database');
const m = require('../services/momoDayClose');
const callingDay = require('../services/callingDay');
const { isStaffSharedKingTool } = require('../utils/staffSharedKingTools');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
test.after(async () => { try { await db.pool.end(); } catch (_) {} });

const ACCOUNTS = [
  { key: 'mtn_momo', name: 'MTN Mobile Money', kind: 'mobile_money' },
  { key: 'airtel_money', name: 'Airtel Money', kind: 'mobile_money' },
  { key: 'absa_ugx', name: 'Absa — UGX account', kind: 'bank' },
  { key: 'absa_usd', name: 'Absa — USD account', kind: 'bank' }
];
async function withDb(handler, fn) {
  const orig = db.query;
  db.query = async (sql, params) => ({ rows: (await handler(String(sql), params || [])) || [] });
  try { return await fn(); } finally { db.query = orig; }
}
const base = (sql, params) => {
  if (/FROM money_accounts WHERE active/.test(sql)) return ACCOUNTS;
  if (/FROM money_accounts WHERE key = \$1/.test(sql)) return ACCOUNTS.filter((a) => a.key === params[0]);
  return [];
};

test('the balance photo reader finds the balance, not the payment amount', () => {
  assert.equal(m.parseBalance('You have received UGX 50,000 from JOHN. Your MoMo balance is UGX 1,240,000. ID 123'), 1240000);
  assert.equal(m.parseBalance('Bal: UGX 98,500'), 98500);
  assert.equal(m.parseBalance('nothing here'), null);
});

test('the money goes to the Absa UGX account, but the 17:00 cash check still leaves Absa out', async () => {
  await withDb(base, async () => {
    assert.deepEqual(await m.bankAccount(), { key: 'absa_ugx', name: 'Absa — UGX account' });
    const cash = await callingDay.cashAccounts();
    assert.ok(cash.length > 0);
    assert.ok(cash.every((a) => !/absa/i.test(a.key + a.name)), 'cash check has no Absa account');
    const momo = await m.accounts();
    assert.deepEqual(momo.map((a) => a.key).sort(), ['airtel_money', 'mtn_momo']);
  });
});

test('one day: opening + recorded = should be; a balance photo off by 1,000 or more is a mismatch', async () => {
  const day = m.kampalaDay();
  const handler = (sql, params) => {
    if (/FROM payment_sms_proofs p/.test(sql)) return [
      { id: 1, amount_ugx: 50000, txn_id: 'TX1', sender_phone_key: '700000123', phone_key: '700000123', network: 'mtn', ocr_text: '', status: 'pending', paid_at: `${day}T07:00:00Z`, agent_name: 'John' },
      { id: 2, amount_ugx: 30000, txn_id: 'TX2', sender_phone_key: '700000456', phone_key: '700000456', network: 'mtn', ocr_text: '', status: 'confirmed', paid_at: `${day}T09:00:00Z`, agent_name: 'Ann' }
    ];
    if (/FROM money_sms_inbox/.test(sql)) return [
      { id: 7, received_at: `${day}T07:01:00Z`, direction: 'in', amount_ugx: 50000, reference: 'TX1', counterparty: 'JOHN 0700000123' },
      { id: 8, received_at: `${day}T11:00:00Z`, direction: 'in', amount_ugx: 20000, reference: 'TX9', counterparty: 'ANN 0700000789' }
    ];
    if (/FROM momo_day_close WHERE day = \$1/.test(sql)) return [{ day_text: day, balance_ugx: 125000, balance_at: `${day}T15:00:00Z`, bank_status: 'none' }];
    if (/FROM momo_day_close/.test(sql) && /day < \$1/.test(sql)) return [{ day_text: '2026-01-01', balance_ugx: 50000, transfer_ugx: null }];
    return base(sql, params);
  };
  await withDb(handler, async () => {
    const v = await m.dayView({ day, account: 'mtn_momo' });
    assert.equal(v.recorded_ugx, 80000);
    assert.equal(v.opening_ugx, 50000);
    assert.equal(v.expected_ugx, 130000);
    assert.equal(v.difference_ugx, -5000);
    assert.equal(v.mismatch, true);
    assert.equal(v.bank.name, 'Absa — UGX account');
    assert.deepEqual(v.sms.map((s) => s.state), ['matched', 'not_recorded']);
    assert.ok(v.payments.every((p) => /^•••\d{3}$/.test(p.payer)), 'payer phones show the last 3 digits only');
    assert.ok(v.sms.every((s) => !/\d{4,}/.test(s.from)), 'text senders are masked');
  });
});

test('staff can change only today and yesterday; King checks are King-only values', async () => {
  const img = 'data:image/png;base64,' + Buffer.from('x').toString('base64');
  await withDb(base, async () => {
    await assert.rejects(m.saveBalance({ day: '2026-01-02', account: 'mtn_momo', imageDataUrl: img, balanceUgx: 1 }), (e) => e.status === 403);
    await assert.rejects(m.saveBalance({ day: m.kampalaDay(), account: 'mtn_momo', balanceUgx: 1 }), (e) => e.status === 400, 'needs the photo');
    await assert.rejects(m.markBank({ day: m.kampalaDay(), account: 'mtn_momo', status: 'maybe' }), (e) => e.status === 400);
  });
});

test('routes: staff reach the payments page; King-only checks stay on /king', () => {
  assert.equal(isStaffSharedKingTool('/desk/payments', 'GET'), true);
  assert.equal(isStaffSharedKingTool('/desk/payments/balance', 'POST'), true);
  assert.equal(isStaffSharedKingTool('/desk/payments/transfer', 'POST'), true);
  assert.equal(isStaffSharedKingTool('/desk/payments/photo/2026-12-05/mtn_momo/balance', 'GET'), true);
  assert.equal(isStaffSharedKingTool('/king/money/recon/bank', 'POST'), false);
  const king = read('routes/kingDesk.js');
  assert.match(king, /\/king\/money\/recon\/bank/);
  assert.match(king, /momo_transfer_bank_checked/);
});

test('staff desk menu has Payments › Record payments; King Money in badge counts the day close', () => {
  const sd = read('assets/staff-desk.js');
  assert.match(sd, /\['Payments', \[\['payments', '🧾', 'Record payments'\]\]\]/);
  assert.match(sd, /record-payments\.js\?v=/);
  const kd = read('assets/king-desk.js');
  assert.match(kd, /'Money in', 'money_in'/);
  assert.match(kd, /\['Daily reconciliation', 'k-payments', 'recon'\]/);
  assert.match(kd, /tab === 'k-recon'/);
  assert.match(read('services/kingDesk.js'), /money_in: unmatched\.length \+ moneyFlags\.total/);
});

test('every Record payments phrase is in all 8 language packs', () => {
  const src = read('assets/record-payments.js') + read('assets/staff-desk.js').match(/function loadRecordPayments[\s\S]*?\n  }\n/)[0];
  const phrases = new Set();
  for (const mm of src.matchAll(/>([^<>{}'"]*[A-Za-z][^<>{}'"]*)</g)) phrases.add(mm[1].replace(/^[^A-Za-z0-9(]+\s*/, '').trim());
  for (const mm of src.matchAll(/(?:tag\('[a-z]+', |msg\('[^']+', |row\(|new Error\()'([^']+)'/g)) phrases.add(mm[1].replace(/^[^A-Za-z0-9(]+\s*/, '').trim());
  ['Payments', 'Record payments', 'Change transfer', 'Log transfer'].forEach((p) => phrases.add(p));
  for (const lang of ['lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
    const pack = JSON.parse(read(`assets/i18n/site-${lang}.json`)).phrases;
    const missing = [...phrases].filter((p) => p && !pack[p]);
    assert.deepEqual(missing, [], `${lang} is missing phrases`);
  }
});

test('migration 273 only adds a new table (backup not needed) and says how to roll back', () => {
  const sql = read('db/migrations/273_momo_day_close.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS momo_day_close/);
  assert.match(sql, /Rollback:[\s\S]*DROP TABLE IF EXISTS momo_day_close/);
  assert.doesNotMatch(sql, /\b(UPDATE|DELETE)\b/);
  assert.match(read('scripts/rollback-273-momo-day-close.sql'), /DROP TABLE IF EXISTS momo_day_close/);
});
