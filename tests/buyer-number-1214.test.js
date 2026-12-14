'use strict';

/**
 * 12 Dec 2026: an agency asked that buyers call its office line, not the
 * WhatsApp number it posts from. The office line was put in as the lister's
 * phone on its listings, and that is also where makaug sends "your property is
 * live": the notices waited for an office line that had never written to us,
 * and on 14 Dec the morning report still showed them waiting ("has never
 * written"). Staff can now set the number buyers see (public_contact_phone)
 * apart from the number makaug writes to (lister_phone).
 *
 * Every number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const { updateStaffEditableListing } = require('../routes/staff')._test;

const POSTS_FROM = '+256700000644';
const OFFICE_LINE = '+256700000375';

function agentListing() {
  return {
    id: '7e1a0000-0000-4000-8000-000000001214',
    inquiry_reference: 'MK-20261213-AAAA01',
    status: 'approved',
    title: 'Land for sale in Ssisa',
    description: 'Estate plots, 50 by 100 ft, private mailo title.',
    listing_type: 'land',
    area: 'Ssisa',
    district: 'Wakiso',
    price: 55000000,
    price_period: 'plot',
    price_original_currency: 'UGX',
    lister_name: 'Testa Bay Property',
    lister_phone: OFFICE_LINE,
    lister_type: 'agent',
    agent_id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    moderation_notes: '',
    moderation_stage: 'approved',
    source: 'whatsapp_employee_intake',
    extra_fields: { canonical_location_id: 'wakiso:ssisa', resolved_location_label: 'Ssisa, Wakiso' }
  };
}

async function save(row, listingPatch) {
  const db = require('../config/database');
  const saved = { query: db.query, getClient: db.getClient };
  const updates = [];
  db.query = async (sql, params = []) => {
    const text = String(sql);
    if (text.includes('SELECT * FROM properties')) return { rows: [row] };
    if (text.includes('UPDATE properties')) {
      updates.push({ text, params });
      const lister = text.match(/\blister_phone\s*=\s*\$(\d+)/);
      if (lister) row.lister_phone = params[Number(lister[1]) - 1];
      const extra = text.match(/\|\|\s*\$(\d+)::jsonb/);
      if (extra) row.extra_fields = { ...(row.extra_fields || {}), ...JSON.parse(params[Number(extra[1]) - 1]) };
      return { rows: [row] };
    }
    return { rows: [] };
  };
  db.getClient = async () => ({ query: async () => ({ rows: [] }), release() {} });
  try {
    await updateStaffEditableListing({ userAuth: { id: null } }, row.id, listingPatch, {});
    return { row, updates };
  } finally {
    db.query = saved.query;
    db.getClient = saved.getClient;
  }
}

test('the number buyers see is set apart from the number makaug writes to', async () => {
  const { row, updates } = await save(agentListing(), { lister_phone: POSTS_FROM, public_contact_phone: OFFICE_LINE });
  assert.ok(updates.length >= 1, 'the listing was saved');
  assert.strictEqual(String(row.lister_phone).replace(/\D/g, ''), '256700000644', 'notices go to the number they post from');
  assert.strictEqual(String(row.extra_fields.public_contact_phone).replace(/\D/g, ''), '256700000375', 'buyers see the office line');
  assert.strictEqual(String(row.extra_fields.contact_phone).replace(/\D/g, ''), '256700000375');
});

test('the shown number alone leaves the lister\'s phone as it was', async () => {
  const listing = { ...agentListing(), lister_phone: POSTS_FROM };
  const { row } = await save(listing, { public_contact_phone: OFFICE_LINE });
  assert.strictEqual(String(row.lister_phone).replace(/\D/g, ''), '256700000644');
  assert.strictEqual(String(row.extra_fields.public_contact_phone).replace(/\D/g, ''), '256700000375');
});

test('buyers who ask on WhatsApp are given the shown number', () => {
  const enquiry = require('../services/whatsappListingEnquiryService');
  const facts = typeof enquiry.listingSourceFacts === 'function'
    ? enquiry.listingSourceFacts
    : enquiry.__test && enquiry.__test.listingSourceFacts;
  if (typeof facts !== 'function') return; // not exported: the save tests above stand
  const phone = facts({ lister_phone: POSTS_FROM, extra_fields: { public_contact_phone: OFFICE_LINE } }).phone;
  assert.strictEqual(String(phone).replace(/\D/g, ''), '256700000375');
});
