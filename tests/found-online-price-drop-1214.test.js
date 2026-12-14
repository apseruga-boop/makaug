'use strict';

/**
 * 14 Dec 2026: a renter asked for homes in Namasuba up to 200K a month and
 * was offered a double room at 200K whose own post says 350k a month. On
 * 2 Dec another room from the same poster, with the same photo, had come in
 * as a "repeat post" and lowered the double room's price to its own. 29 of
 * the first 2,500 live listings had been lowered by a repeat post, many by
 * look-alikes: agencies that post every unit on one template, and dollar
 * prices worked out again at a new rate.
 *
 * A repeat post now lowers a price only when it is the same post again (the
 * same link, video or platform id), and a drop in another currency has to be
 * a drop in that currency.
 *
 * Every name, link and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const {
  existingFoundOnlineRowForItem,
  foundOnlinePriceDropAllowed,
  applyFoundOnlinePriceDrop,
} = require('../services/socialSearchSourcedListingsService')._harvestDedupTest;

const SHARED_PHOTO = 'f0f0f0f0a5a5a5a5';

function doubleRoomRow() {
  return {
    id: '7e1a0000-0000-4000-8000-000000001417',
    title: 'Double room for rent near Kampala Namasuba Ndejje road 350k per month',
    area: 'Namasuba',
    district: 'Wakiso',
    price: '350000',
    price_original: '350000',
    price_original_currency: 'UGX',
    primary_image_dhash: SHARED_PHOTO,
    source_url: 'https://www.tiktok.com/@testa.rooms/video/7000000000000000001',
  };
}

function singleRoomItem(overrides = {}) {
  return {
    sourceUrl: 'https://www.tiktok.com/@testa.rooms/video/7000000000000000002',
    title: 'Single room for rent near Kampala Namasuba Ndejje road 200k per month',
    caption: 'Single room for rent near Kampala Namasuba Ndejje road 200k per month',
    area: 'Namasuba',
    district: 'Wakiso',
    price: 200000,
    priceOriginal: 200000,
    priceOriginalCurrency: 'UGX',
    raw_source_post: { harvest_dedup: { primary_image_dhash: SHARED_PHOTO } },
    ...overrides,
  };
}

function fakeClient() {
  const queries = [];
  return { queries, query: async (sql, params) => { queries.push({ sql: String(sql), params }); return { rows: [] }; } };
}

test('another room with the same photo does not lower the price', async () => {
  const row = doubleRoomRow();
  const existing = new Map([[`image:${SHARED_PHOTO}`, row]]);
  const item = singleRoomItem();
  const match = existingFoundOnlineRowForItem(existing, item);
  assert.ok(match, 'it is still recognised as a look-alike');
  assert.strictEqual(match.duplicate_match_type, 'primary_image_dhash_duplicate');
  assert.strictEqual(foundOnlinePriceDropAllowed(match, item), false);
  const client = fakeClient();
  assert.strictEqual(await applyFoundOnlinePriceDrop(client, match, item), false);
  assert.strictEqual(client.queries.length, 0, 'the double room keeps 350K');
});

test('look-alikes of every kind are not the same post', () => {
  const row = doubleRoomRow();
  const item = singleRoomItem({ price: 300000, priceOriginal: 300000 });
  for (const type of [
    'primary_image_dhash_near_duplicate', 'primary_image_phash_duplicate', 'primary_image_phash_near_duplicate',
    'caption_simhash_duplicate', 'caption_simhash_near_duplicate', 'composite_listing_duplicate',
    'content_fingerprint_duplicate', '',
  ]) {
    assert.strictEqual(foundOnlinePriceDropAllowed({ ...row, duplicate_match_type: type }, item), false, type || '(no type)');
  }
});

test('the same post at a lower price still lowers it', async () => {
  const row = doubleRoomRow();
  const item = singleRoomItem({ sourceUrl: row.source_url, price: 300000, priceOriginal: 300000, title: row.title });
  const existing = new Map([[row.source_url, row]]);
  const match = existingFoundOnlineRowForItem(existing, item);
  assert.strictEqual(match.duplicate_match_type, 'exact_source_url_duplicate');
  assert.strictEqual(foundOnlinePriceDropAllowed(match, item), true);
  const client = fakeClient();
  assert.strictEqual(await applyFoundOnlinePriceDrop(client, match, item), true);
  assert.strictEqual(client.queries.length, 1);
  assert.deepStrictEqual(client.queries[0].params.slice(0, 3), [row.id, 300000, '350000']);
  for (const type of ['source_video_duplicate', 'stable_platform_id_duplicate']) {
    assert.strictEqual(foundOnlinePriceDropAllowed({ ...row, duplicate_match_type: type }, item), true, type);
  }
  // Half the price or less is a mis-read, not a drop (unchanged rule).
  assert.strictEqual(foundOnlinePriceDropAllowed({ ...row, duplicate_match_type: 'exact_source_url_duplicate' }, { ...item, price: 150000 }), false);
});

test('a dollar price worked out again at a new rate is not a drop', () => {
  const duplex = {
    ...doubleRoomRow(),
    duplicate_match_type: 'exact_source_url_duplicate',
    price: '3040000',
    price_original: '800',
    price_original_currency: 'USD',
  };
  const sameDollars = { price: 2850000, priceOriginal: 800, priceOriginalCurrency: 'USD' };
  assert.strictEqual(foundOnlinePriceDropAllowed(duplex, sameDollars), false);
  const fewerDollars = { price: 2700000, priceOriginal: 750, priceOriginalCurrency: 'USD' };
  assert.strictEqual(foundOnlinePriceDropAllowed(duplex, fewerDollars), true);
  // "Ugx 95 million ($21,803)": the shilling price is not undercut by the dollar one.
  const plot = { ...doubleRoomRow(), duplicate_match_type: 'exact_source_url_duplicate', price: '95000000', price_original: '95000000', price_original_currency: 'UGX' };
  assert.strictEqual(foundOnlinePriceDropAllowed(plot, { price: 82851400, priceOriginal: 21803, priceOriginalCurrency: 'USD' }), false);
});
