'use strict';

/**
 * 14 Dec 2026: an agency's page had been renamed from the name on its
 * WhatsApp (a school's) to its own. Its listings kept the old name as the
 * name they came in under (extra.source_name), and the CONTACT reply named a
 * listing listed with us by that first: a buyer would have been told to
 * "Message <the school> on WhatsApp". A listing listed with us is named for
 * whoever holds it now; a post found online is still named as it was posted.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';
process.env.LEAD_HANDOFF_ENABLED = 'false';

const test = require('node:test');
const assert = require('node:assert');

const { listingSourceFacts, buildListingEnquiryReply } = require('../services/whatsappListingEnquiryService');

const OLD_NAME = 'TESTA JUNIOR SCHOOL';
const NEW_NAME = 'Testa Bay Property';

function agentListing(overrides = {}) {
  return {
    id: '7e1a0000-0000-4000-8000-000000001415',
    title: 'Land for sale in Ssisa',
    listing_type: 'land',
    price: 55000000,
    area: 'Ssisa',
    district: 'Wakiso',
    status: 'approved',
    source: 'whatsapp_employee_intake',
    listed_via: 'whatsapp',
    inquiry_reference: 'MK-20261214-AAAA02',
    lister_name: NEW_NAME,
    lister_phone: '+256700000644',
    agent_id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    extra_fields: {
      source_name: OLD_NAME,
      source_platform: 'WhatsApp employee intake',
      public_contact_phone: '+256700000375'
    },
    ...overrides
  };
}

function foundOnlineListing(overrides = {}) {
  return {
    id: '7e1a0000-0000-4000-8000-000000001416',
    title: 'Single room in Namasuba',
    listing_type: 'rent',
    price: 150000,
    area: 'Namasuba',
    district: 'Wakiso',
    status: 'approved',
    source: 'found_online_social',
    lister_name: 'Testa Importer',
    extra_fields: { found_online: true, source_name: 'TESTA RENTALS', source_platform: 'TikTok' },
    ...overrides
  };
}

test('a listing listed with us is named for whoever holds it now', () => {
  assert.strictEqual(listingSourceFacts(agentListing()).posterName, NEW_NAME,
    'the name on the listing, not the WhatsApp name it came in under');
  // A page renamed by a path that left its listings' names behind: the
  // agent's name as it is now wins.
  assert.strictEqual(listingSourceFacts(agentListing({ lister_name: OLD_NAME, agent_name: NEW_NAME })).posterName, NEW_NAME);
  // With nothing better, the name it came in under is still a name.
  assert.strictEqual(listingSourceFacts(agentListing({ lister_name: '' })).posterName, OLD_NAME);
});

test('a post found online is still named as it was posted', () => {
  assert.strictEqual(listingSourceFacts(foundOnlineListing()).posterName, 'TESTA RENTALS');
  assert.strictEqual(listingSourceFacts(foundOnlineListing({ agent_name: 'Testa Importer' })).posterName, 'TESTA RENTALS');
});

test('the CONTACT reply tells a buyer to message the page as it is named now', () => {
  const reply = buildListingEnquiryReply(agentListing({ lister_name: OLD_NAME, agent_name: NEW_NAME }), {
    title: 'Land for sale in Ssisa',
    priceLabel: 'UGX 55M',
    reference: 'MK-20261214-AAAA02'
  });
  assert.match(reply, /💬 Message Testa Bay Property on WhatsApp: https:\/\/wa\.me\/256700000375/);
  assert.ok(!reply.includes(OLD_NAME), 'the old WhatsApp name is never given to a buyer');
});

async function enquire({ listing, property }) {
  const db = require('../config/database');
  const saved = db.query;
  db.query = async (sql) => {
    const text = String(sql);
    if (/LEFT JOIN agents a ON a\.id = p\.agent_id/.test(text) && /AS agent_name/.test(text)) return { rows: [listing] };
    if (/FROM properties\s+WHERE \(\$1::text <> ''/.test(text)) return { rows: [property] };
    return { rows: [] };
  };
  try {
    const { buildWhatsappListingEnquiryResponse } = require('../routes/whatsapp').__test;
    const reply = await buildWhatsappListingEnquiryResponse({ reference: property.inquiry_reference }, { phone: '256700000545', lang: 'en' });
    // Let the work deferred past the reply run against the stub.
    await new Promise((resolve) => setTimeout(resolve, 50));
    return reply;
  } finally {
    db.query = saved;
  }
}

test('end to end: the reply names the agent as they are now, never a placeholder', async () => {
  const property = agentListing({ lister_name: OLD_NAME });
  const listing = {
    id: property.id,
    title: property.title,
    inquiry_reference: property.inquiry_reference,
    status: 'approved',
    agent_id: property.agent_id,
    lister_name: OLD_NAME,
    lister_phone: property.lister_phone,
    agent_name: NEW_NAME,
    agent_phone: '+256700000644',
    agent_whatsapp: '+256700000644',
    agent_status: 'approved',
    agent_is_source_profile: false,
    is_found_online: false,
    is_live: true
  };
  const reply = await enquire({ listing, property: { ...property } });
  assert.match(reply, /Message Testa Bay Property on WhatsApp/);
  assert.ok(!reply.includes(OLD_NAME));

  // A profile still waiting for its real name is not a name to give a buyer:
  // the name on the listing is used instead.
  const waiting = await enquire({
    listing: { ...listing, agent_name: 'tiktok.com' },
    property: { ...agentListing({ lister_name: NEW_NAME }) }
  });
  assert.match(waiting, /Message Testa Bay Property on WhatsApp/);
  assert.ok(!/tiktok\.com/i.test(waiting));
});
