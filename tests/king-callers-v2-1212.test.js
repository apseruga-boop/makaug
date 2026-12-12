'use strict';

// King: "Said Hi" counts a Hi that arrived on WhatsApp, and staff_today has the per-caller figures (week review 7-11 Dec).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'services/kingDesk.js'), 'utf8');
const ui = fs.readFileSync(path.join(__dirname, '..', 'assets/king-desk.js'), 'utf8');

test('said_hi is an inbound WhatsApp after the call; asked_hello is counted apart', () => {
  assert.match(src, /direction = 'inbound'/);
  assert.match(src, /h\.last_in >= call_attempts\.tapped_at/);
  assert.match(src, /AS asked_hi/);
  assert.doesNotMatch(src, /asked_hello'\) IN \('true','auto','manual'\)\) AS said_hi/);
});

test('payment promises count only Payments "promised"', () => {
  assert.match(src, /outcome = 'promised' AND task_key = 'payments'/);
});

test('staff_today carries the per-caller figures', () => {
  for (const k of ['dials', 'conversations', 'interested', 'sign_ups', 'payment_promises', 'callbacks_due', 'callbacks_overdue', 'released', 'texts_sent', 'pay_links', 'notice_acks']) assert.match(src, new RegExp(k + ':'), k);
  assert.match(src, /release_reason/);
  assert.match(ui, /data-kd-callerdetail/);
});
