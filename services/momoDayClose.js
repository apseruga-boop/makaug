'use strict';

/**
 * Record payments (Arthur, 5 Dec 2026, design B2).
 *
 * Staff desk › Payments › Record payments: every MoMo payment is recorded with
 * its SMS proof through the existing proof path (services/paymentSmsProof.js:
 * free Tesseract.js OCR in the browser, the guards, a payment claim for King).
 * King's approval of that claim is unchanged.
 *
 * This file adds the end of the day: a photo of the MoMo balance (read in the
 * browser, checked by staff), the expected balance worked out from what was
 * recorded, the difference, the transfer to the company bank (Absa UGX) and
 * King's "money arrived / not arrived" tick next morning. King sees a week
 * strip and a three-way match: the forwarder phone's MoMo texts, what staff
 * recorded, and what the balance photo says.
 *
 * The 17:00 cash check (callingDay.cashAccounts / cash_checks) still leaves
 * Absa out: staff have no access to that account. Only this flow names it, as
 * the place the money goes (MOMO_TRANSFER_BANK_ACCOUNT, default absa_ugx).
 */

const db = require('../config/database');
const smsProof = require('./paymentSmsProof');
const callingDay = require('./callingDay');

const MISMATCH_UGX = 1000; // under this is rounding, not a mismatch
const HISTORY_DAYS = 14;
class DayCloseError extends Error { constructor(status, message) { super(message); this.status = status; } }
const err = (status, message) => new DayCloseError(status, message);
const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
const safeRows = (sql, params = []) => rows(sql, params).catch(() => []);
const num = (v) => (v == null || v === '' ? null : Number(v));
const mask = (v) => { const d = String(v || '').replace(/\D/g, ''); return d.length >= 3 ? `•••${d.slice(-3)}` : ''; };
const maskText = (v) => String(v || '').replace(/\+?\d[\d\s-]{5,}\d/g, (m) => mask(m)).slice(0, 80);
const kampalaDay = (d = new Date()) => new Date(new Date(d).getTime() + 3 * 3600000).toISOString().slice(0, 10);
const addDays = (day, n) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dayStart = (day) => `${day}T00:00:00+03:00`;
const cleanDay = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : kampalaDay());
const money = (v) => { const n = Math.round(Number(String(v ?? '').replace(/[^\d.]/g, ''))); return Number.isFinite(n) && String(v ?? '').trim() !== '' ? n : null; };

/** The MoMo accounts staff hold (same list as the 17:00 cash check). */
async function accounts() {
  const list = await callingDay.cashAccounts().catch(() => []);
  return list.filter((a) => a.kind === 'mobile_money').map((a) => ({ key: a.key, name: a.name }));
}
async function pickAccount(key, day = '') {
  const list = await accounts();
  if (!list.length) throw err(409, 'No MoMo account is set up.');
  const want = String(key || '').trim();
  const named = list.find((a) => a.key === want);
  if (named) return named;
  // No account asked for: open the one the day's payments went to (merchant-till payments land on the
  // merchant-code line, not the personal MoMo line), else the main MoMo line.
  if (day && list.length > 1) {
    const counts = await Promise.all(list.map(async (a) => ({ a, n: (await recorded(day, a.key).catch(() => [])).length })));
    const busiest = counts.sort((x, y) => y.n - x.n)[0];
    if (busiest && busiest.n > 0) return busiest.a;
  }
  return list.find((a) => a.key === 'mtn_momo') || list[0];
}
/** Where the money goes: Absa UGX (this flow only; the cash check still leaves Absa out). */
async function bankAccount() {
  const key = String(process.env.MOMO_TRANSFER_BANK_ACCOUNT || 'absa_ugx').trim();
  const r = (await safeRows('SELECT key, name FROM money_accounts WHERE key = $1', [key]))[0];
  return r ? { key: r.key, name: r.name } : { key, name: 'Absa — UGX account' };
}

/** Which MoMo account a proof belongs to, from the network on the screenshot. */
function proofAccount(p) {
  if (p.network === 'airtel') return 'airtel_money';
  if (/momopay|27248497/i.test(p.ocr_text || '') || String(p.parsed && p.parsed.till || '') === '27248497') return 'mtn_momopay';
  return 'mtn_momo';
}

/** Read the balance off a MoMo balance screenshot. Returns UGX or null. */
function parseBalance(raw = '') {
  const t = smsProof.cleanOcr(raw).replace(/\s+/g, ' ');
  const amount = (s) => { const n = Number(String(s).replace(/,/g, '')); return Number.isFinite(n) && n >= 0 ? Math.round(n) : null; };
  const near = t.match(/bal(?:ance)?[^0-9]{0,40}?(?:UGX|USh|Shs?)?\.?\s*([\d,]+(?:\.\d{1,2})?)/i);
  if (near) { const v = amount(near[1]); if (v != null) return v; }
  const all = [...t.matchAll(/(?:UGX|USh|Shs?)\.?\s*([\d,]+(?:\.\d{1,2})?)/gi)].map((m) => amount(m[1])).filter((v) => v != null);
  return all.length ? Math.max(...all) : null;
}

async function closeRow(day, acct) {
  return (await safeRows('SELECT * FROM momo_day_close WHERE day = $1 AND account_key = $2', [day, acct]))[0] || null;
}
/** What was left in the wallet at the end of a closed day (after the transfer). */
function closingOf(r) {
  if (!r || r.balance_ugx == null) return null;
  const moved = r.transfer_ugx != null && r.transfer_at && (!r.balance_at || new Date(r.transfer_at) > new Date(r.balance_at)) ? Number(r.transfer_ugx) : 0;
  return Number(r.balance_ugx) - moved;
}
async function openingFor(day, acct) {
  const prev = (await safeRows('SELECT *, day::text AS day_text FROM momo_day_close WHERE day < $1 AND account_key = $2 AND balance_ugx IS NOT NULL ORDER BY day DESC LIMIT 1', [day, acct]))[0];
  const cash = (await safeRows('SELECT day::text AS day, balance_ugx FROM cash_checks WHERE day < $1 AND account_key = $2 ORDER BY day DESC LIMIT 1', [day, acct]))[0];
  if (prev && (!cash || prev.day_text >= cash.day)) return { ugx: closingOf(prev), from: 'last balance photo' };
  if (cash) return { ugx: Number(cash.balance_ugx), from: '17:00 cash check' };
  return { ugx: null, from: '' };
}

/** Payments recorded for a day on one account: SMS proofs (not rejected) plus any ledger entry King typed in. */
async function recorded(day, acct) {
  const from = dayStart(day); const to = dayStart(addDays(day, 1));
  const [proofs, entries] = await Promise.all([
    safeRows(`SELECT p.id, p.amount_ugx, p.txn_id, p.network, p.ocr_text, p.sender_phone_key, p.phone_key, p.purpose, p.uploaded_by, p.flags, p.paid_at, p.created_at, p.parsed,
                     COALESCE(c.status, p.status) AS status, a.full_name AS agent_name
                FROM payment_sms_proofs p LEFT JOIN payment_claims c ON c.id = p.claim_id LEFT JOIN agents a ON a.id = p.agent_id
               WHERE p.status <> 'rejected' AND COALESCE(c.status, '') <> 'rejected' AND COALESCE(p.paid_at, p.created_at) >= $1 AND COALESCE(p.paid_at, p.created_at) < $2
               ORDER BY COALESCE(p.paid_at, p.created_at)`, [from, to]),
    safeRows(`SELECT e.id, e.amount_ugx, e.reference, e.payer_phone, e.kind, e.paid_at, e.recorded_by, e.verified_status, a.full_name AS agent_name
                FROM revenue_entries e LEFT JOIN agents a ON a.id = e.agent_id
               WHERE e.direction = 'in' AND e.voided_at IS NULL AND e.account_key = $3 AND e.paid_at >= $1 AND e.paid_at < $2 ORDER BY e.paid_at`, [from, to, acct])
  ]);
  const list = proofs.filter((p) => proofAccount(p) === acct).map((p) => ({
    id: `proof:${p.id}`, at: p.paid_at || p.created_at, amount_ugx: Number(p.amount_ugx), ref: p.txn_id, payer: mask(p.sender_phone_key), for_phone: mask(p.phone_key),
    fee_ugx: feeOf(p.parsed), net_ugx: Number(p.amount_ugx) - feeOf(p.parsed),
    payer_name: p.parsed && p.parsed.sender_name ? String(p.parsed.sender_name).slice(0, 80) : '',
    for_name: p.agent_name || '', purpose: p.purpose || '', by: p.uploaded_by || '', proof: true, status: p.status === 'confirmed' ? 'confirmed' : 'waiting for King',
    flags: p.flags || [], image: `/api/admin/calling/sms-proofs/${p.id}/image`
  }));
  const refs = new Set(list.map((x) => String(x.ref || '').toLowerCase()).filter(Boolean));
  for (const e of entries) {
    if (e.reference && refs.has(String(e.reference).toLowerCase())) continue;
    list.push({ id: `entry:${e.id}`, at: e.paid_at, amount_ugx: Number(e.amount_ugx), fee_ugx: 0, net_ugx: Number(e.amount_ugx), payer_name: '', ref: e.reference || '', payer: mask(e.payer_phone), for_phone: '', for_name: e.agent_name || '',
      purpose: e.kind || '', by: e.recorded_by || '', proof: false, status: e.verified_status === 'verified' ? 'confirmed' : 'in the ledger', flags: [], image: null });
  }
  list.sort((a, b) => new Date(a.at) - new Date(b.at));
  return list;
}

/** Texts the MoMo forwarder phone sent us for that day and account. */
async function smsFor(day, acct) {
  const list = await safeRows(`SELECT id, received_at, direction, amount_ugx, reference, counterparty, balance_ugx, matched_entry_id FROM money_sms_inbox
                                WHERE account_key = $3 AND received_at >= $1 AND received_at < $2 ORDER BY received_at`, [dayStart(day), dayStart(addDays(day, 1)), acct]);
  return list.map((s) => ({ id: s.id, at: s.received_at, direction: s.direction || 'unknown', amount_ugx: num(s.amount_ugx), ref: s.reference || '', from: maskText(s.counterparty), balance_ugx: num(s.balance_ugx), matched_entry: Boolean(s.matched_entry_id) }));
}

/** The fee MoMo took, from the SMS Ronald confirmed (merchant-till payments show "Fee: 250"). */
function feeOf(parsed) { const f = parsed && Number(parsed.fee_ugx); return Number.isFinite(f) && f > 0 ? Math.round(f) : 0; }

function mismatchOf(diff) { return diff != null && Math.abs(diff) >= MISMATCH_UGX; }

/** Everything for one day on one account: the staff page and King's three-way match. */
async function dayView({ day, account } = {}) {
  const d = cleanDay(day);
  const acct = await pickAccount(account, d);
  const [list, sms, close, opening, bank, accts] = await Promise.all([recorded(d, acct.key), smsFor(d, acct.key), closeRow(d, acct.key), openingFor(d, acct.key), bankAccount(), accounts()]);
  const recordedUgx = list.reduce((t, p) => t + p.amount_ugx, 0);
  // The wallet balance rises by what is left after MoMo's fee, so "should be" works from that.
  const feesUgx = list.reduce((t, p) => t + (p.fee_ugx || 0), 0);
  const transferBefore = close && close.transfer_ugx != null && close.transfer_at && close.balance_at && new Date(close.transfer_at) <= new Date(close.balance_at) ? Number(close.transfer_ugx) : 0;
  const expected = opening.ugx == null ? null : opening.ugx + recordedUgx - feesUgx - transferBefore;
  const balance = close ? num(close.balance_ugx) : null;
  const difference = balance == null || expected == null ? null : balance - expected;
  // Three-way match: each text against what staff recorded (by transaction ID, or an exact amount once).
  const used = new Set();
  const lines = sms.map((s) => {
    if (s.direction === 'out') return { ...s, state: 'money_out' };
    if (s.direction !== 'in') return { ...s, state: 'unknown' };
    let hit = s.ref ? list.find((p) => !used.has(p.id) && p.ref && p.ref.toLowerCase() === s.ref.toLowerCase()) : null;
    if (!hit) hit = list.find((p) => !used.has(p.id) && p.amount_ugx === s.amount_ugx);
    if (hit) { used.add(hit.id); return { ...s, state: 'matched', payment: hit.id }; }
    return { ...s, state: s.matched_entry ? 'matched' : 'not_recorded' };
  });
  const payments = list.map((p) => ({ ...p, sms: used.has(p.id) }));
  const smsIn = sms.filter((s) => s.direction === 'in').reduce((t, s) => t + (s.amount_ugx || 0), 0);
  const smsOut = sms.filter((s) => s.direction === 'out').reduce((t, s) => t + (s.amount_ugx || 0), 0);
  return {
    day: d, today: kampalaDay(), account: acct, accounts: accts, bank,
    opening_ugx: opening.ugx, opening_from: opening.from,
    payments, recorded_ugx: recordedUgx, fees_ugx: feesUgx, proofs_missing: payments.filter((p) => !p.proof).length,
    sms: lines, sms_in_ugx: smsIn, sms_out_ugx: smsOut, sms_count: sms.length,
    balance: close && close.balance_ugx != null ? { ugx: Number(close.balance_ugx), read_ugx: num(close.balance_read_ugx), confidence: num(close.balance_ocr_confidence), at: close.balance_at, by: close.balance_by, photo: close.balance_image_ref ? `/api/admin/desk/payments/photo/${d}/${acct.key}/balance` : null } : null,
    expected_ugx: expected, difference_ugx: difference, mismatch: mismatchOf(difference),
    explained: close && close.explained_at ? { note: close.explained_note, by: close.explained_by, at: close.explained_at } : null,
    transfer: close && close.transfer_ugx != null ? { ugx: Number(close.transfer_ugx), to: bank.name, ref: close.transfer_ref || '', at: close.transfer_at, by: close.transfer_by, photo: close.transfer_image_ref ? `/api/admin/desk/payments/photo/${d}/${acct.key}/transfer` : null } : null,
    bank_check: { status: close ? close.bank_status : 'none', by: close ? close.bank_checked_by : null, at: close ? close.bank_checked_at : null, note: close ? close.bank_note : null }
  };
}

function editableDay(day, { king = false } = {}) {
  const d = cleanDay(day); const today = kampalaDay();
  if (d > today) throw err(400, 'That day has not happened yet.');
  if (!king && d < addDays(today, -1)) throw err(403, 'Only today and yesterday can be changed. Ask King.');
  return d;
}

/** End of day: the balance photo, read in the browser, checked by staff. */
async function saveBalance({ day, account, by = 'staff', king = false, imageDataUrl = '', ocrText = '', ocrConfidence = null, balanceUgx } = {}) {
  const d = editableDay(day, { king });
  const acct = await pickAccount(account);
  const bal = money(balanceUgx);
  if (bal == null) throw err(400, 'Type the balance shown on the photo.');
  const read = parseBalance(ocrText);
  if (!imageDataUrl) throw err(400, 'Add the photo of the MoMo balance.');
  const img = await smsProof.storeImage(imageDataUrl, { prefix: 'momo-balance-photos', label: 'MoMo balance photo', filename: 'momo-balance.jpg' })
    .catch((e) => { throw err(e.status || 400, e.message); });
  const view = await dayView({ day: d, account: acct.key });
  const close = await closeRow(d, acct.key);
  const now = new Date();
  const transferBefore = close && close.transfer_ugx != null && close.transfer_at ? Number(close.transfer_ugx) : 0;
  const expected = view.opening_ugx == null ? null : view.opening_ugx + view.recorded_ugx - transferBefore;
  const diff = expected == null ? null : bal - expected;
  await db.query(
    `INSERT INTO momo_day_close (day, account_key, balance_ugx, balance_read_ugx, balance_ocr_confidence, balance_ocr_text, balance_image_ref, balance_at, balance_by, opening_ugx, recorded_ugx, expected_ugx, difference_ugx)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT (day, account_key) DO UPDATE SET balance_ugx = EXCLUDED.balance_ugx, balance_read_ugx = EXCLUDED.balance_read_ugx, balance_ocr_confidence = EXCLUDED.balance_ocr_confidence,
       balance_ocr_text = EXCLUDED.balance_ocr_text, balance_image_ref = EXCLUDED.balance_image_ref, balance_at = EXCLUDED.balance_at, balance_by = EXCLUDED.balance_by, opening_ugx = EXCLUDED.opening_ugx,
       recorded_ugx = EXCLUDED.recorded_ugx, expected_ugx = EXCLUDED.expected_ugx, difference_ugx = EXCLUDED.difference_ugx, explained_note = NULL, explained_by = NULL, explained_at = NULL, updated_at = NOW()`,
    [d, acct.key, bal, read, ocrConfidence == null || ocrConfidence === '' ? null : Number(ocrConfidence), String(ocrText || '').slice(0, 4000), img.ref, now, String(by).slice(0, 80),
      view.opening_ugx, view.recorded_ugx, expected, diff]);
  return dayView({ day: d, account: acct.key });
}

/** The transfer to the company bank (Absa UGX). King checks it arrived next morning. */
async function saveTransfer({ day, account, by = 'staff', king = false, amountUgx, reference = '', imageDataUrl = '' } = {}) {
  const d = editableDay(day, { king });
  const acct = await pickAccount(account);
  const amt = money(amountUgx);
  if (!amt || amt <= 0) throw err(400, 'Type the amount you sent to the bank.');
  const ref = String(reference || '').trim().slice(0, 80);
  if (ref.length < 3) throw err(400, 'Type the reference from the transfer message.');
  const close = await closeRow(d, acct.key);
  if (close && close.bank_status === 'arrived') throw err(409, 'King has already ticked this transfer as arrived. Ask King to change it.');
  if (close && close.balance_ugx != null && amt > Number(close.balance_ugx)) throw err(400, `That is more than the balance on the photo (UGX ${Number(close.balance_ugx).toLocaleString('en-GB')}).`);
  let photo = null;
  if (imageDataUrl) photo = (await smsProof.storeImage(imageDataUrl, { prefix: 'momo-transfer-receipts', label: 'bank transfer receipt', filename: 'transfer.jpg' }).catch((e) => { throw err(e.status || 400, e.message); })).ref;
  const bank = await bankAccount();
  await db.query(
    `INSERT INTO momo_day_close (day, account_key, transfer_ugx, transfer_to, transfer_ref, transfer_image_ref, transfer_at, transfer_by, bank_status)
     VALUES ($1,$2,$3,$4,$5,$6,NOW(),$7,'waiting')
     ON CONFLICT (day, account_key) DO UPDATE SET transfer_ugx = EXCLUDED.transfer_ugx, transfer_to = EXCLUDED.transfer_to, transfer_ref = EXCLUDED.transfer_ref,
       transfer_image_ref = COALESCE(EXCLUDED.transfer_image_ref, momo_day_close.transfer_image_ref), transfer_at = EXCLUDED.transfer_at, transfer_by = EXCLUDED.transfer_by,
       bank_status = 'waiting', bank_checked_by = NULL, bank_checked_at = NULL, updated_at = NOW()`,
    [d, acct.key, amt, bank.key, ref, photo, String(by).slice(0, 80)]);
  return dayView({ day: d, account: acct.key });
}

/** King only: did the money reach Absa? */
async function markBank({ day, account, status, note = '', by = 'King' } = {}) {
  if (!['arrived', 'not_arrived'].includes(status)) throw err(400, 'Pick arrived or not arrived.');
  const d = cleanDay(day); const acct = await pickAccount(account);
  const close = await closeRow(d, acct.key);
  if (!close || close.transfer_ugx == null) throw err(409, 'No transfer is logged for that day.');
  await db.query('UPDATE momo_day_close SET bank_status = $3, bank_note = NULLIF($4, \'\'), bank_checked_by = $5, bank_checked_at = NOW(), updated_at = NOW() WHERE day = $1 AND account_key = $2',
    [d, acct.key, status, String(note || '').slice(0, 300), String(by).slice(0, 80)]);
  return dayView({ day: d, account: acct.key });
}

/** King only: a balance mismatch has been looked at (e.g. a withdrawal for office costs). */
async function explain({ day, account, note = '', by = 'King' } = {}) {
  const d = cleanDay(day); const acct = await pickAccount(account);
  const text = String(note || '').trim().slice(0, 300);
  if (text.length < 3) throw err(400, 'Say what explains the difference.');
  const r = await db.query('UPDATE momo_day_close SET explained_note = $3, explained_by = $4, explained_at = NOW(), updated_at = NOW() WHERE day = $1 AND account_key = $2 AND balance_ugx IS NOT NULL', [d, acct.key, text, String(by).slice(0, 80)]);
  if (!r.rowCount) throw err(409, 'There is no balance photo for that day yet.');
  return dayView({ day: d, account: acct.key });
}

/** King: the week strip (7 days ending on `end`) plus the chosen day in full. */
async function week({ end, account, day } = {}) {
  const last = cleanDay(end);
  const acct = await pickAccount(account, day ? cleanDay(day) : last);
  const days = [];
  for (let i = 6; i >= 0; i -= 1) days.push(addDays(last, -i));
  const views = await Promise.all(days.map((d) => dayView({ day: d, account: acct.key })));
  const tiles = views.map((v) => ({
    day: v.day, recorded_ugx: v.recorded_ugx, payments: v.payments.length, balance_ugx: v.balance ? v.balance.ugx : null, difference_ugx: v.difference_ugx,
    mismatch: v.mismatch && !v.explained, explained: Boolean(v.explained), transfer_ugx: v.transfer ? v.transfer.ugx : null, bank: v.bank_check.status,
    not_recorded: v.sms.filter((s) => s.state === 'not_recorded').length, money_out: v.sms.filter((s) => s.state === 'money_out').length
  }));
  const pick = day && days.includes(cleanDay(day)) ? cleanDay(day) : last;
  return { end: last, account: acct, accounts: views[0].accounts, bank: views[0].bank, tiles, day: views.find((v) => v.day === pick) };
}

/** For King's "Money in" badge: open balance mismatches and transfers that did not arrive (last 14 days). */
async function flagCount() {
  const r = (await safeRows(`SELECT COUNT(*) FILTER (WHERE difference_ugx IS NOT NULL AND ABS(difference_ugx) >= $1 AND explained_at IS NULL)::int AS mismatch,
                                   COUNT(*) FILTER (WHERE bank_status = 'not_arrived')::int AS not_arrived
                              FROM momo_day_close WHERE day >= $2`, [MISMATCH_UGX, addDays(kampalaDay(), -HISTORY_DAYS)]))[0] || {};
  return { mismatch: Number(r.mismatch || 0), not_arrived: Number(r.not_arrived || 0), total: Number(r.mismatch || 0) + Number(r.not_arrived || 0) };
}

/** A balance photo or transfer receipt, for staff and King only. */
async function photoFor(day, account, kind) {
  const d = cleanDay(day); const acct = await pickAccount(account);
  const close = await closeRow(d, acct.key);
  const ref = close && (kind === 'transfer' ? close.transfer_image_ref : close.balance_image_ref);
  if (!ref) throw err(404, 'Not found.');
  if (ref.startsWith('data:')) { const m = ref.match(/^data:([^;]+);base64,(.+)$/); return { type: m[1], buffer: Buffer.from(m[2], 'base64') }; }
  return { redirect: require('./cloudMediaStorageService').createSignedS3GetUrl(ref, { expiresSeconds: 300 }) };
}

module.exports = { accounts, bankAccount, parseBalance, dayView, saveBalance, saveTransfer, markBank, explain, week, flagCount, photoFor, closingOf, proofAccount, kampalaDay, MISMATCH_UGX, DayCloseError };
