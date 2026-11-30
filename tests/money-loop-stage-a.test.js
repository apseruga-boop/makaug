'use strict';
// Stage A: listing-fee sent_at backfill, paid_until date honesty, Fortune
// left alone, and a Sales & Revenue payment closing the open pay link.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('path');
const { isFortune } = require('../utils/leaveFortuneAlone');
const { closeOpenPayLinksForPayment } = require('../services/payLinkService');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('isFortune matches the agent name only, never a similar company name', () => {
  assert.equal(isFortune({ full_name: 'Fortune' }), true);
  assert.equal(isFortune({ agent_name: '  Fortune  ' }), true);
  assert.equal(isFortune({ name: 'fortune' }), true);
  assert.equal(isFortune({ company_name: 'Fortune' }), true);
  assert.equal(isFortune({ full_name: 'Fortune Credit' }), false);
  assert.equal(isFortune({ full_name: 'Trial Ended (test)' }), false);
  assert.equal(isFortune({}), false);
});

test('migration 263 backfills listing-fee sent_at from the outbound log, with backup and rollback', () => {
  const sql = read('db/migrations/263_listing_fee_sent_at_backfill.sql');
  assert.match(sql, /migration_263_pay_links_sent_backup/);
  assert.match(sql, /purpose = 'listing_fee'/);
  assert.match(sql, /outbound_message_queue/);
  assert.match(sql, /lister_billing_log/);
  assert.match(sql, /l\.sent_at IS NULL/);
  const executable = sql.replace(/--.*$/gm, '');
  assert.match(sql, /Fortune is not touched/);
  assert.doesNotMatch(executable, /Fortune/i);
  assert.doesNotMatch(sql, /\+256|\b07\d{7,}\b|\b256\d{9}\b/);
  const rb = read('scripts/rollback-263-listing-fee-sent-at-backfill.sql');
  assert.match(rb, /before_sent_at/);
  assert.match(rb, /filename = '263_listing_fee_sent_at_backfill\.sql'/);
  assert.match(rb, /migration_263_pay_links_sent_backup/);
});

test('recording a payment in Sales & Revenue closes the open pay link', () => {
  const agentSrc = read('services/revenueService.js');
  const listingSrc = read('services/billingOpsService.js');
  assert.match(agentSrc, /closeOpenPayLinksForPayment/);
  assert.match(listingSrc, /closeOpenPayLinksForPayment/);
  assert.match(agentSrc, /agentId: agent\.id/);
  assert.match(listingSrc, /propertyId/);
});

test('closeOpenPayLinksForPayment updates only open links for that agent or listing', async () => {
  const seen = [];
  const db = {
    query: async (sql, params) => {
      seen.push({ sql: String(sql), params });
      return { rows: [{ code: 'MKWAIT1' }] };
    }
  };
  const agent = await closeOpenPayLinksForPayment(db, {
    agentId: '11111111-2222-3333-4444-555555555555',
    entryId: '22222222-3333-4444-5555-666666666666',
    method: 'mtn_momopay'
  });
  assert.equal(agent.closed, 1);
  assert.deepEqual(agent.codes, ['MKWAIT1']);
  assert.match(seen[0].sql, /WHERE agent_id = \$1::uuid AND status = 'open'/);
  assert.equal(seen[0].params[1], 'mtn_momopay');

  const listing = await closeOpenPayLinksForPayment(db, {
    propertyId: '33333333-4444-5555-6666-777777777777',
    entryId: '44444444-5555-6666-7777-888888888888',
    method: 'cash'
  });
  assert.equal(listing.closed, 1);
  assert.match(seen[1].sql, /WHERE property_id = \$1::uuid AND status = 'open'/);
  assert.doesNotMatch(seen.map((s) => s.sql).join('\n'), /whatsapp/i);

  const empty = await closeOpenPayLinksForPayment(db, {});
  assert.deepEqual(empty, { closed: 0, codes: [] });
  assert.equal(seen.length, 2, 'no query when there is no target');
});
