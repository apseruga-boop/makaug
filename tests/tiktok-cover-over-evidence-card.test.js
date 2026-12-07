'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { imagesWithHarvestCover, listingImageRowsFor } = require('../services/socialSearchSourcedListingsService');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const COVER = 'https://media.makaug.com/staff-video-cover/harvest/abc123.jpg';

const evidenceOnly = () => ([{
  url: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
  slot_key: 'source_evidence_card',
  room_label: 'Source evidence card - image pending',
  is_primary: true,
  sort_order: 0
}]);

test('a saved TikTok cover goes in front of the grey evidence card', () => {
  const rows = imagesWithHarvestCover(evidenceOnly(), COVER);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].url, COVER);
  assert.equal(rows[0].is_primary, true);
  assert.equal(rows[0].sort_order, 0);
  assert.equal(rows[1].slot_key, 'source_evidence_card');
  assert.equal(rows[1].is_primary, false);
  assert.equal(rows.filter((r) => r.is_primary).length, 1);
});

test('an import with a real cover never saves the evidence card as primary', () => {
  const item = { listingType: 'house', sourceUrl: 'https://www.tiktok.com/@x/video/1', title: 'House for sale in Kira' };
  const rows = imagesWithHarvestCover(listingImageRowsFor(item), COVER);
  const primary = rows.find((r) => r.is_primary);
  assert.ok(primary, 'one primary picture');
  assert.notEqual(primary.slot_key, 'source_evidence_card');
  assert.equal(primary.url, COVER);
});

test('a listing with its own real picture keeps it first', () => {
  const own = [{ url: 'https://media.makaug.com/p/own.jpg', slot_key: 'photo', is_primary: true, sort_order: 0 }];
  const rows = imagesWithHarvestCover(own, COVER);
  assert.equal(rows[0].url, own[0].url);
  assert.equal(rows[1].url, COVER);
  assert.equal(rows[1].is_primary, false);
});

test('without a cover the evidence card stays (the review queue hides it)', () => {
  const rows = imagesWithHarvestCover(evidenceOnly(), '');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].slot_key, 'source_evidence_card');
});

test('the importer saves pictures through imagesWithHarvestCover', () => {
  const src = read('services/socialSearchSourcedListingsService.js');
  assert.match(src, /imagesToStore = imagesWithHarvestCover\(imagesToStore, harvestCapture\.harvest_cover_frame_url\)/);
});

test('every staff queue thumbnail query skips the evidence card', () => {
  const src = read('routes/staff.js');
  const lateral = src.split('\n').filter((line) => /FROM property_images i WHERE i\.property_id = p\.id .*ORDER BY i\.is_primary/.test(line));
  assert.ok(lateral.length >= 2);
  lateral.forEach((line) => assert.match(line, /<> 'source_evidence_card'/));
  const idx = src.indexOf("const imageJoin = includeImages");
  assert.match(src.slice(idx, idx + 500), /<> 'source_evidence_card'/);
});

test('the queue card shows a neutral tile, not a data: card', () => {
  const src = read('assets/makaug-app.js');
  assert.match(src, /\/\^data:\/i\.test\(rawPrimaryImageUrl\)/);
  assert.match(src, /data-staff-neutral-cover="1"/);
});

test('migration 279 backs up, never touches status, and has a rollback', () => {
  const sql = read('db/migrations/279_tiktok_real_cover_over_evidence_card.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS migration_279_cover_backup/);
  assert.match(sql, /p\.agent_id IS NULL/);
  assert.doesNotMatch(sql, /UPDATE\s+properties/i);
  assert.doesNotMatch(sql, /\bDELETE\b/i);
  const rb = read('scripts/rollback-279-tiktok-real-cover.sql');
  assert.match(rb, /migration_279_cover_backup/);
});
