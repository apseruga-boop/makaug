'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ocr = require('../services/videoCaptionOcrService');
const whatsapp = require('../routes/whatsapp');
const mediaSvc = require('../services/staffPropertyMediaService');

test('advertFromPosterReadings keeps incomplete short-stay advert (location + Airbnb, no price) as a new draft caption', () => {
  const advert = whatsapp.__test.advertFromPosterReadings(
    ['Airbnb in Munyonyo\nBuziga\nBunga\nWith AC and lake views'],
    {}
  );
  assert.ok(advert, 'expected incomplete Airbnb advert to be retained');
  assert.equal(advert.incomplete, true);
  assert.match(advert.text, /Airbnb in Munyonyo/i);
});

test('isEmployeeNewPropertyCaptionBoundary recognises short-stay / Airbnb captions', () => {
  const caption = 'Airbnb in Munyonyo with AC and lake views';
  assert.equal(
    whatsapp.__test.isEmployeeNewPropertyCaptionBoundary(caption, { locationPatch: { area: 'Munyonyo' } }),
    true
  );
});

test('parseListingCategory detects sale, rent, and short_stay', () => {
  assert.equal(ocr.parseListingCategory('House for sale in Nabbingo 85m'), 'sale');
  assert.equal(ocr.parseListingCategory('2 bedroom apartment for rent at Buziga $1300 per month'), 'rent');
  assert.equal(ocr.parseListingCategory('Airbnb in Munyonyo with AC and lake views'), 'short_stay');
});

test('crossVideoConflicts flags when Video 2 describes a different property than Video 1', () => {
  const perVideo = [
    {
      index: 1,
      url: 'https://media.makaug.com/example/video-1.mp4',
      text: 'House for sale along Masaka road, Nabingo. Asking price is 85m UGX',
      readable: true
    },
    {
      index: 2,
      url: 'https://media.makaug.com/example/video-2.mp4',
      text: 'Airbnb in Munyonyo Buziga Bunga with AC and lake views',
      readable: true
    }
  ];
  const listingFacts = ocr.factsFromListing({
    listing_type: 'sale',
    property_type: 'house',
    area: 'Nabbingo',
    district: 'Wakiso',
    price: 85000000,
    price_currency: 'UGX'
  });
  const conflicts = ocr.crossVideoConflicts(perVideo, listingFacts);
  assert.ok(conflicts.length >= 2, 'expected location and category conflicts between Video 1 and Video 2');
  assert.ok(conflicts.some((c) => c.dimension === 'location' && /Video 2 describes a different property than Video 1/i.test(c.message)));
  assert.ok(conflicts.some((c) => c.dimension === 'category' && /short stay/i.test(c.message)));
});

test('decideVideoCaptionApproval blocks approval when Video 2 conflicts with Video 1 even if Video 1 matches listing', () => {
  const property = {
    id: '00000000-0000-0000-0000-000000000001',
    listing_type: 'sale',
    property_type: 'house',
    area: 'Nabbingo',
    district: 'Wakiso',
    price: 85000000,
    price_currency: 'UGX',
    extra_fields: {
      video_urls: [
        'https://media.makaug.com/example/video-1.mp4',
        'https://media.makaug.com/example/video-2.mp4'
      ]
    }
  };
  const record = {
    status: ocr.STATUS_DONE,
    ocr_text: 'House for sale along Masaka road, Nabingo. Asking price is 85m UGX',
    per_video: [
      {
        index: 1,
        url: 'https://media.makaug.com/example/video-1.mp4',
        text: 'House for sale along Masaka road, Nabingo. Asking price is 85m UGX',
        readable: true
      },
      {
        index: 2,
        url: 'https://media.makaug.com/example/video-2.mp4',
        text: 'Airbnb in Munyonyo with AC and lake views',
        readable: true
      }
    ]
  };
  const blocked = ocr.decideVideoCaptionApproval({ record, property });
  assert.equal(blocked.blocked, true);
  assert.ok(blocked.conflicts.some((c) => /Video 2 describes a different property/i.test(c.message)));

  // Once Video 2 is removed/split off, approval is no longer blocked.
  const cleanedProperty = {
    ...property,
    extra_fields: { video_urls: ['https://media.makaug.com/example/video-1.mp4'] }
  };
  const unblocked = ocr.decideVideoCaptionApproval({ record, property: cleanedProperty });
  assert.equal(unblocked.blocked, false);
});

test('isBlankOrDarkFrame detects a solid black PNG data URL', async () => {
  const sharp = require('sharp');
  const blackBuf = await sharp({
    create: { width: 320, height: 320, channels: 3, background: { r: 0, g: 0, b: 0 } }
  }).jpeg({ quality: 90 }).toBuffer();
  const dataUrl = `data:image/jpeg;base64,${blackBuf.toString('base64')}`;
  assert.equal(await ocr.isBlankOrDarkFrame(dataUrl), true);
});

test('splitStaffPropertyVideoToNewListing detaches video 2 and creates a new pending listing', async () => {
  const queries = [];
  const sourceRow = {
    id: '11111111-1111-1111-1111-111111111111',
    inquiry_reference: 'MK-20261224-SYNTH1',
    listing_type: 'sale',
    property_type: 'house',
    district: 'Wakiso',
    area: 'Nabbingo',
    address: 'Nabbingo',
    lister_name: 'Synthetic Agent',
    lister_phone: '+256700000000',
    lister_email: 'agent@example.test',
    lister_type: 'agent',
    agent_id: '22222222-2222-2222-2222-222222222222',
    source: 'whatsapp_employee_intake',
    listed_via: 'whatsapp',
    extra_fields: {
      video_url: 'https://media.makaug.com/example/v1.mp4',
      video_urls: [
        'https://media.makaug.com/example/v1.mp4',
        'https://media.makaug.com/example/v2.mp4'
      ],
      video_tours: [
        { label: 'WhatsApp property video 1', sort_order: 0, url: 'https://media.makaug.com/example/v1.mp4' },
        { label: 'WhatsApp property video 2', sort_order: 1, url: 'https://media.makaug.com/example/v2.mp4' }
      ],
      video_caption_ocr: {
        per_video: [
          { index: 1, url: 'https://media.makaug.com/example/v1.mp4', text: 'House for sale in Nabbingo 85m', facts: { location: { name: 'Nabbingo', district: 'Wakiso' }, category: 'sale', type: 'house' } },
          { index: 2, url: 'https://media.makaug.com/example/v2.mp4', text: 'Airbnb in Munyonyo', facts: { location: { name: 'Munyonyo', district: 'Kampala' }, category: 'short_stay' } }
        ]
      }
    }
  };
  const fakeClient = {
    async query(sql, params) {
      queries.push({ sql: String(sql).trim().slice(0, 60), params });
      if (String(sql).includes('FOR UPDATE')) {
        return { rows: [sourceRow] };
      }
      if (/^SELECT * FROM property_images/i.test(sql) || /^SELECT id, url, slot_key, is_primary FROM property_images/i.test(sql)) {
        return { rows: [] };
      }
      if (/^INSERT INTO properties/i.test(sql)) {
        return {
          rows: [{
            id: '33333333-3333-3333-3333-333333333333',
            inquiry_reference: params[16],
            title: params[1],
            status: 'pending'
          }]
        };
      }
      return { rows: [] };
    },
    release() {}
  };
  const fakeDb = { async getClient() { return fakeClient; } };
  const result = await mediaSvc.splitStaffPropertyVideoToNewListing({
    propertyId: sourceRow.id,
    videoUrl: 'https://media.makaug.com/example/v2.mp4',
    confirm: true,
    actorId: '44444444-4444-4444-4444-444444444444'
  }, fakeDb);

  assert.equal(result.action, 'staff_listing_video_split');
  assert.equal(result.new_property_id, '33333333-3333-3333-3333-333333333333');
  assert.match(result.new_reference, /^MK-\d{8}-[A-F0-9]{6}$/);
  assert.deepEqual(result.extra_fields.video_urls, ['https://media.makaug.com/example/v1.mp4']);
  assert.equal(result.extra_fields.video_count, 1);
  assert.equal(result.extra_fields.video_caption_ocr.per_video.length, 1);
});

test('review UI includes Split into new listing button and per-video OCR display', () => {
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  assert.match(appJs, /Split into new listing/);
  assert.match(appJs, /staffSplitPreviewVideo/);
  assert.match(appJs, /data-staff-video-ocr-text/);
});
