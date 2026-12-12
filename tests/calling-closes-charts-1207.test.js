'use strict';

// Evidence charts, 7 Dec 2026: recorded payments count as closes for the
// caller who handled the lead; charts open large with day tooltips.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { periodBucket, maskCloseItem, applyClosesToTrends } = require('../services/callingCloses');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('periodBucket: day, Monday week, month match Postgres date_trunc', () => {
  assert.equal(periodBucket('2026-12-06', 'day'), '2026-12-06');
  assert.equal(periodBucket('2026-12-06', 'week'), '2026-11-30', 'Sunday 6 Dec belongs to the week starting Monday 30 Nov');
  assert.equal(periodBucket('2026-12-07', 'week'), '2026-12-07');
  assert.equal(periodBucket('2026-12-06', 'month'), '2026-12-01');
});

test('a payment on 6 Dec is a close that day; wrap-up paid on another day still counts; same phone+day is not doubled', () => {
  const rows = [{ k: '2026-12-05', calls: 0 }, { k: '2026-12-06', calls: 0 }, { k: '2026-12-07', calls: 45 }];
  const items = [
    { day: '2026-12-06', source: 'payment', entry_id: 'pay-1', amount_ugx: 50000, name: 'Test Agent', phone_tail: '000' },
    { day: '2026-12-06', source: 'wrap', attempt_id: 'att-1', phone_tail: '000', name: 'Test Agent' },
    { day: '2026-12-07', source: 'wrap', attempt_id: 'att-2', phone_tail: '111', name: 'Other Test' }
  ];
  const out = applyClosesToTrends(rows, items, 'day');
  assert.equal(out[0].closes, 0);
  assert.equal(out[1].closes, 1, 'payment wins; wrap-up for the same phone the same day is not a second close');
  assert.equal(out[1].close_items[0].amount_ugx, 50000);
  assert.equal(out[2].closes, 1);
});

test('King sees the name; a caller sees a blank name and only the last three digits', () => {
  const raw = { day: '2026-12-06', amount_ugx: 50000, name: 'Test Agent', phone_tail: '000', source: 'payment', entry_id: 'x' };
  assert.equal(maskCloseItem(raw, true).name, 'Test Agent');
  assert.equal(maskCloseItem(raw, false).name, '');
  assert.equal(maskCloseItem(raw, false).phone_tail, '000');
});

test('wiring: the evidence query counts attributed payments, King gets names, callers do not', () => {
  const src = read('services/callingScreen.js');
  assert.match(src, /attributedPaymentCloses/);
  assert.match(src, /FROM revenue_entries e/);
  assert.match(src, /kind = 'agent_subscription'/);
  assert.match(src, /COALESCE\(ca\.wrapped_at, ca\.tapped_at, ca\.shown_at\) <= e\.paid_at/);
  assert.match(src, /applyClosesToTrends/);
  assert.match(read('routes/calling.js'), /showNames: isKing\(req\)/);
});

test('charts open large, show a day tooltip, and new strings exist in all 9 languages', () => {
  const js = read('assets/calling-screen.js');
  assert.match(js, /openChartPop/);
  assert.match(js, /data-mkc-chartcard/);
  assert.match(js, /Escape/);
  assert.match(js, /chartDayTip/);
  assert.match(js, /close_items/);
  assert.match(js, /phone_tail/);
  const block = js.slice(js.indexOf('var CHART_TXT'), js.indexOf('function CT('));
  for (const lang of ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
    assert.match(block, new RegExp(`\\b${lang}:`));
  }
  assert.match(read('index.html'), /calling-screen\.js\?v=2026\d{4}-[a-z0-9-]+/); // the version bumps with each calling-screen change
  assert.ok(!/\b(?:\+?256)?7\d{8}\b/.test(js), 'no phone numbers in the chart script');
});
