'use strict';

/**
 * 18 Dec 2026: a broker sent five videos with no caption, each with its advert
 * written on the picture ("munyonyo mulungu hse at 120m shs. 50 by 80 ft",
 * "masuliita town plot on urgent sale at 6m shs"). All five went onto the plot
 * he had described just before, and three of the properties were never saved.
 * Staff can now import such a video with the words it shows typed in, read
 * exactly as a caption. Reading on-screen words also reads each line once.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const whatsapp = require('../routes/whatsapp');
const route = whatsapp.__test;

const VIDEO = { message_id: 'false_000@lid_TESTVIDEO0001', at: '2026-12-18T12:35:53.000Z', url: 'https://example.invalid/video.mp4', mimeType: 'video/mp4' };

test('words typed off a video are read as its caption', () => {
  const group = whatsapp.forwardedAdvertGroupFromText('House for sale in Munyonyo Mulungu at 120m shs, 50 by 80 ft', [VIDEO]);
  assert.strictEqual(group.caption_message_id, VIDEO.message_id);
  assert.strictEqual(group.typed_by_staff, true);
  assert.deepStrictEqual(group.media, [VIDEO]);
  assert.strictEqual(group.facts.price, 120000000);
  assert.strictEqual(group.facts.locationPatch.area, 'Munyonyo');
  assert.deepStrictEqual(group.missing, []);

  const plot = whatsapp.forwardedAdvertGroupFromText('Masuliita town plot on urgent sale at 6m shs. 50 by 100 ft, agreement', [VIDEO]);
  assert.strictEqual(plot.facts.price, 6000000);
  assert.strictEqual(plot.facts.locationPatch.area, 'Masuliita');
  assert.deepStrictEqual(plot.missing, []);
});

test('on-screen words read once still vote by how often they appear', () => {
  const pick = route.bestCaptionFromOnScreenText;
  assert.strictEqual(typeof pick, 'function');
  const plot = 'matugga kirolo kabaale town plot on sale at 14m shs. on 100 by 90ft titled.';
  const other = 'masuliita town plot on urgent sale at 6m shs. 50 by 100 ft';
  // The 14m line is on three frames, the 6m line on one: the 14m one wins.
  const best = pick([other, plot, 'trees and grass', plot, plot].join('\n'), {});
  assert.ok(best, 'a caption is found');
  assert.strictEqual(Number(best.facts.price), 14000000);
  assert.match(best.text, /kirolo kabaale/i);
  // Scenery noise is not an advert.
  assert.strictEqual(pick('REE SEE SEER\nBEANE ie ky', {}), null);
});
