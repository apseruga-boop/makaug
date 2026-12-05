'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const {
  buildFoundOnlineShortStayRecord,
  stripContradictoryPricePeriodText,
} = require('../services/foundOnlineShortStayIntake');

test('generated short-stay descriptions never keep contradictory price or period wording', () => {
  assert.equal(
    stripContradictoryPricePeriodText(
      'A stay in Kyanja. The source did not publish a price, so makaug shows Price upon application until the source confirms it. The guide price shown in the source is USh 150,000/month. Also 1,800,000 ugx per month, monthly available.'
    ),
    'A stay in Kyanja. The guide price shown in the source is USh 150,000. Also 1,800,000 ugx, available.'
  );
  const priced = buildFoundOnlineShortStayRecord({
    title: 'Kyanja Airbnb',
    description: '1 bedroom Airbnb in Kyanja. The source did not publish a price, so makaug shows Price upon application until the source confirms it. Guide price USh 150,000/month.',
    district: 'Kampala',
    area: 'Kyanja',
    price: 150000,
    sourceUrl: 'https://www.tiktok.com/@stay/video/7000000000000000999',
  }, {});
  assert.doesNotMatch(priced.description, /price (?:on|upon) application|\/month|per month|\bmonthly\b/i);
  assert.match(priced.description, /1 bedroom Airbnb in Kyanja/);
  assert.equal(priced.base_nightly_ugx, 150000);
  assert.equal(priced.extra_fields.price_on_application, false);
});

test('a found-online stay keeps the harvest cover frame as its photo, and never a signed TikTok link', async () => {
  const frame = 'https://media.makaug.com/staff-video-cover/harvest/abc123.jpg';
  const record = buildFoundOnlineShortStayRecord({
    title: '1-bed property for sale in Kyanja',
    description: 'Kyanja 1-bedroom apartment short stay (Airbnb), UGX 150,000 per night',
    district: 'Kampala',
    area: 'Kyanja',
    price: 150000,
    sourceUrl: 'https://www.tiktok.com/@stay/video/7000000000000000777',
    imageUrl: 'https://p16-common-sign.tiktokcdn-us.com/x~tplv.jpeg?x-expires=1&x-signature=abc',
    harvestCapture: {
      harvest_cover_frame_url: frame,
      harvest_cover_source_url: 'https://p16-sign.tiktokcdn-us.com/y',
      harvest_captured_at: '2026-12-05T08:00:00Z',
      harvest_capture_platform: 'tiktok',
      poster_bio_phone: '+256700000111',
      harvest_caption_phone: '+256700000111',
    },
  }, {});
  assert.deepEqual(record.photos.map((p) => p.url), [frame]);
  assert.equal(record.photos[0].is_primary, true);
  assert.equal(record.extra_fields.rehosted_cover_url, frame);
  assert.equal(record.extra_fields.harvest_cover_frame_url, frame);
  assert.equal('poster_bio_phone' in record.extra_fields, false);
  assert.equal('harvest_caption_phone' in record.extra_fields, false);
  assert.doesNotMatch(record.title, /for sale/i);
  assert.match(record.title, /short stay/i);
  const nothing = buildFoundOnlineShortStayRecord({ title: 'x stay', description: 'Studio in Kololo per night', sourceUrl: 'https://www.tiktok.com/@s/video/1' }, {});
  assert.deepEqual(nothing.photos, []);
});

test('inserting a found-online stay also saves its photo rows', async () => {
  const { insertFoundOnlineShortStayListing } = require('../services/foundOnlineShortStayIntake');
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (/FROM st_listing\s+WHERE source = 'imported'/.test(sql)) return { rows: [] };
      if (/nextval/.test(sql)) return { rows: [{ n: 99 }] };
      if (/INSERT INTO st_listing \(/.test(sql)) return { rows: [{ id: '11111111-1111-1111-1111-111111111111', reference: 'ST-000099', slug: 's', status: 'pending', moderation_stage: 'submitted', source: 'imported' }] };
      return { rows: [] };
    },
  };
  const result = await insertFoundOnlineShortStayListing(client, {
    title: 'Airbnb Kyanja', description: 'Airbnb in Kyanja UGX 150,000 per night', district: 'Kampala', area: 'Kyanja', price: 150000,
    sourceUrl: 'https://www.tiktok.com/@stay/video/7000000000000000778',
    harvestCapture: { harvest_cover_frame_url: 'https://media.makaug.com/staff-video-cover/harvest/z.jpg' },
  }, {});
  assert.equal(result.photo_count, 1);
  const media = calls.filter((c) => /INSERT INTO st_listing_media/.test(c.sql));
  assert.equal(media.length, 1);
  assert.equal(media[0].params[0], '11111111-1111-1111-1111-111111111111');
  assert.equal(media[0].params[1], 'https://media.makaug.com/staff-video-cover/harvest/z.jpg');
  assert.equal(media[0].params[3], true);
});
