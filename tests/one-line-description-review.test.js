'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  looksLikePastedWhatsAppCopy,
  cleanPastedListingCopy,
  parseOfferBlocks,
  isOneLineOfferSummary,
  isFinishedPublicDescription
} = require('../utils/pastedListingCopy');
const staff = require('../routes/staff')._test;
const { rebuiltDescription } = require('../scripts/backfill-one-line-descriptions');

const FULL = 'Commercial property in Bukoto, Kampala, listed at USD 1,300,000. Bukoto. 1.2 acres of commercial and residential land available for sale. Watch the attached video tour and view 3 photos from the video before enquiring. Contact the listing agent to confirm current availability, full specifications and viewing arrangements.';
const ONE_LINE = '1.2 acres for sale in Bukoto at UGX 1.3 million.';

function bukoto(description = FULL) {
  return {
    title: 'Commercial land for sale in Bukoto',
    description,
    area: 'Bukoto',
    district: 'Kampala',
    listing_type: 'commercial',
    property_type: 'commercial_land',
    price_period: null,
    extra_fields: { source_caption: 'Bukoto. 1.2 acres @ $1.3m\nCommercial & residential in nature' }
  };
}

test('a finished public description is recognised so the editor can keep it', () => {
  assert.equal(isFinishedPublicDescription(FULL), true);
  assert.equal(isFinishedPublicDescription(ONE_LINE), false);
});

test('the review editor keeps the full description instead of the one-line offer summary', () => {
  const row = bukoto();
  const shown = staff.staffEditorCopy(row, row.extra_fields);
  assert.equal(shown.description, FULL);
  const patch = { title: row.title, description: row.description };
  staff.applyStaffCopyCleanupToPatch(row, patch);
  assert.equal(patch.description, FULL);
});

test('a stale review form cannot write the one-line summary over a longer stored description', () => {
  const row = bukoto();
  const patch = { title: row.title, description: ONE_LINE };
  staff.applyStaffCopyCleanupToPatch(row, patch);
  assert.equal(patch.description, FULL);
});

test('a real pasted WhatsApp land advert is still cleaned', () => {
  const pasted = '*Entebbe Kawuku 20 Acres at 260m ugx each*\n\n*Bussi Island 9 Acres at 160M each*\nViewing entebbe\nTitled';
  assert.equal(looksLikePastedWhatsAppCopy(pasted), true);
  const cleaned = cleanPastedListingCopy({
    title: pasted.replace(/\n+/g, ' '),
    description: pasted,
    listing_type: 'land',
    area: 'Kawuku',
    district: 'Wakiso',
    price_period: 'acre'
  });
  assert.match(cleaned.description, /20 acres for sale in Kawuku/i);
});

test('a dollar figure written with a leading $ stays in dollars', () => {
  const offers = parseOfferBlocks('Bukoto. 1.2 acres @ $1.3m');
  assert.equal(offers[0].price, 'USD 1.3 million');
  const cleaned = cleanPastedListingCopy(bukoto(ONE_LINE));
  assert.match(cleaned.description, /USD 1\.3 million/);
  assert.doesNotMatch(cleaned.description, /UGX 1\.3 million/);
});

test('the one-line offer summary is recognised, including a decimal price', () => {
  assert.equal(isOneLineOfferSummary(ONE_LINE), true);
  assert.equal(isOneLineOfferSummary('12 decimals for sale in Najjera at UGX 830 million. The land is titled.'), true);
  assert.equal(isOneLineOfferSummary(FULL), false);
});

test('backfill rebuilds the full description from the saved AI caption rewrite', async () => {
  const next = await rebuiltDescription({
    listing_type: 'commercial',
    property_type: 'commercial_land',
    area: 'Bukoto',
    district: 'Kampala',
    price: 4940000000,
    source: 'whatsapp_employee_intake',
    lister_name: 'Listing agent',
    extra_fields: {
      source_caption: 'Bukoto. 1.2 acres @ $1.3m\nCommercial & residential in nature',
      source_caption_rewritten: 'Bukoto. 1.2 acres of commercial and residential land available for sale.',
      source_caption_rewrite_method: 'ai',
      price_original_currency: 'USD',
      price_original: 1300000,
      video_count: 1,
      video_key_frame_count: 3
    }
  });
  assert.match(next.description, /listed at USD 1,300,000/);
  assert.match(next.description, /commercial and residential land/);
  assert.match(next.description, /confirm current availability/);
  assert.equal(isOneLineOfferSummary(next.description), false);
  assert.doesNotMatch(next.description, /UGX 1\.3 million/);
});
