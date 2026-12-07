'use strict';

/**
 * Closes on the calling evidence charts.
 *
 * A close is a recorded or confirmed agent-subscription payment attributed to
 * the caller who last handled that agent (a done call on their phone before
 * the payment), plus a wrap-up "paid" or "renewed" that has no matching
 * payment the same day. The payment date (Kampala) is the close date, not
 * the call date: money can land days after the last call.
 */

function periodBucket(day, unit) {
  const raw = String(day || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || unit === 'day') return raw;
  const [y, m, d] = raw.split('-').map(Number);
  if (unit === 'month') return `${y}-${String(m).padStart(2, '0')}-01`;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  dt.setUTCDate(dt.getUTCDate() - (dow === 0 ? 6 : dow - 1));
  return dt.toISOString().slice(0, 10);
}

function maskCloseItem(item = {}, showNames = false) {
  return {
    day: item.day,
    amount_ugx: item.amount_ugx == null ? null : Number(item.amount_ugx),
    phone_tail: item.phone_tail ? String(item.phone_tail).slice(-3) : '',
    name: showNames ? String(item.name || '').trim() : '',
    source: item.source || 'payment',
    entry_id: item.entry_id || null,
    attempt_id: item.attempt_id || null
  };
}

function applyClosesToTrends(rows = [], items = [], unit = 'day') {
  const out = (rows || []).map((r) => ({ ...r, close_items: [], closes: 0 }));
  const by = new Map(out.map((r) => [r.k, r]));
  const seenPay = new Set();
  const paymentPhones = new Set();
  for (const raw of items || []) {
    if (raw.source === 'wrap') continue;
    const k = periodBucket(raw.day, unit);
    const row = by.get(k);
    if (!row) continue;
    const id = raw.entry_id || `pay:${raw.phone_tail || ''}:${raw.day}`;
    if (seenPay.has(id)) continue;
    seenPay.add(id);
    if (raw.phone_tail) paymentPhones.add(`${k}:${raw.phone_tail}`);
    row.close_items.push(raw);
  }
  const seenWrap = new Set();
  for (const raw of items || []) {
    if (raw.source !== 'wrap') continue;
    const k = periodBucket(raw.day, unit);
    const row = by.get(k);
    if (!row) continue;
    if (raw.phone_tail && paymentPhones.has(`${k}:${raw.phone_tail}`)) continue;
    const id = raw.attempt_id || `wrap:${raw.phone_tail || ''}:${raw.day}`;
    if (seenWrap.has(id)) continue;
    seenWrap.add(id);
    row.close_items.push(raw);
  }
  for (const r of out) r.closes = r.close_items.length;
  return out;
}

module.exports = { periodBucket, maskCloseItem, applyClosesToTrends };
