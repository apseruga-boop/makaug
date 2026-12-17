'use strict';

// 17 Dec 2026: makaug.com stalled for ~9 s and ~18 s at a time while the stall
// log said in_flight=none. Background WhatsApp work, sweeps and video jobs now
// run as tracked work, so the next stall names what was running.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { inFlightSummary, withTrackedWork } = require('../utils/eventLoopLagMonitor');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('withTrackedWork names the work while it runs and clears it after', async () => {
  let seen = [];
  const result = await withTrackedWork('job video_still', async () => { seen = inFlightSummary(8); return 42; });
  assert.equal(result, 42);
  assert.ok(seen.some((item) => item.startsWith('job video_still (')), seen.join(' | '));
  assert.ok(!inFlightSummary(8).some((item) => item.startsWith('job video_still')));
});

test('withTrackedWork clears the label when the work throws, sync or async', async () => {
  await assert.rejects(withTrackedWork('job tiktok_cover', async () => { throw new Error('boom'); }));
  await assert.rejects(withTrackedWork('wa deferred x', () => { throw new Error('sync boom'); }));
  assert.ok(!inFlightSummary(8).some((item) => item.startsWith('job tiktok_cover') || item.startsWith('wa deferred x')));
});

test('background jobs are wired to stall-log labels', () => {
  const whatsapp = read('routes/whatsapp.js');
  for (const label of ['wa deferred', 'wa video_text_reading', 'wa inbound_runtime', 'wa meta_webhook', 'job employee_media_retry', 'job agent007_batch_summary']) {
    assert.ok(whatsapp.includes(label), label);
  }
  assert.ok(read('services/videoCaptionOcrService.js').includes("trackWork('job video_caption_ocr')"));
  assert.ok(read('services/videoStillScheduler.js').includes("withTrackedWork('job video_still'"));
  assert.ok(read('services/tiktokCoverScheduler.js').includes("withTrackedWork('job tiktok_cover'"));
  assert.ok(read('routes/staff.js').includes("trackWork('job staff_source_intake')"));
});
