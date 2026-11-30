'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('owes page is driven from the pay-link ledger and has copy + call', () => {
  const s = read('services/staffPipeline.js');
  assert.match(s, /buildPayChase/);
  assert.match(s, /pay_url/);
  assert.match(s, /status IN \('approved', 'suspended'\)/);
  assert.match(s, /fee_exempt/);
  const ui = read('assets/staff-desk.js');
  assert.match(ui, /Copy link/);
  assert.match(ui, /data-sd-copy/);
  assert.match(ui, /href="tel:/);
  assert.match(ui, /Nothing is sent on WhatsApp/);
});

test('agents to approve include listings in the API and the UI', () => {
  const s = read('services/staffPipeline.js');
  assert.match(s, /async function attachListings/);
  assert.match(s, /No listings yet|listings/);
  assert.match(s, /\/p\/\$\{String\(p\.id\)\.slice\(0, 8\)\}/);
  const ui = read('assets/staff-desk.js');
  assert.match(ui, /No listings yet/);
  assert.match(ui, /listingBlock/);
  assert.match(ui, /sd-listings/);
});

test('callers can open Agent properties to review', () => {
  const ui = read('assets/staff-desk.js');
  assert.match(ui, /\['review', '🏡', 'Agent properties to review', \['staff-booking-escalations', 'staff-review-grid'\]\]/);
  assert.doesNotMatch(ui, /\['review', '🏡', 'Agent properties to review', \['staff-booking-escalations', 'staff-review-grid'\], 1\]/);
  assert.match(ui, /jobs\.push\(api\('\/properties\/review-counts'/);
  const auth = read('middleware/auth.js');
  assert.match(auth, /CALLER_REVIEW_ALLOWED/);
  assert.match(auth, /review-queue/);
});

test('migration 258 holds leftover list rows and has a rollback', () => {
  const up = read('db/migrations/258_hold_ronald_leftover_lists.sql');
  const down = read('scripts/rollback-258-hold-ronald-leftover-lists.sql');
  assert.match(up, /migration_258_held_outreach_backup/);
  assert.match(up, /2099-01-01/);
  assert.match(up, /migration_257_ronald_lists_backup/);
  assert.match(up, /person_key = 'ronald'/);
  assert.doesNotMatch(up, /\+256\d{8,}|\+254\d{8,}/);
  assert.doesNotMatch(down, /\+256\d{8,}|\+254\d{8,}/);
  assert.match(down, /old_list_day/);
  assert.doesNotMatch(up, /whatsapp_/i);
});

test('no full phone numbers in the desk fix files', () => {
  for (const f of [
    'services/staffPipeline.js',
    'assets/staff-desk.js',
    'middleware/auth.js',
    'db/migrations/258_hold_ronald_leftover_lists.sql'
  ]) {
    assert.doesNotMatch(read(f), /\+?256[ -]?7\d{2}[ -]?\d{3}[ -]?\d{3}/, f);
  }
});
