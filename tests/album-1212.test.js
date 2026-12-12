'use strict';

/**
 * 12 Dec 2026, 14:42 in Kampala. An agency posting its own properties sent an
 * album: three photos and a video, then the photo carrying the description of a
 * 3-bedroom house, all inside one second, two minutes after its previous
 * property was saved. WhatsApp sent the described photo last. The four came
 * while that description waited in line behind them, with the previous
 * property still the current one, so they were held "in the middle of several
 * adverts"; the house went up with 1 of its 5, and the agency was later told
 * "3 photos and 1 video with no description" were not saved.
 *
 * Photos an agent sends together with the only description in the burst, with
 * nothing else waiting for words, are that description's. In a batch of
 * several adverts they are still held and named, never guessed (22 Nov 2026).
 *
 * No name or number here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const route = require('../routes/whatsapp');
const t = route.__test;
const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');

const photo = (n) => ({ url: `https://media.example.invalid/p${n}.jpg`, sha256: `sha-p${n}`, kind: 'image', mimeType: 'image/jpeg', name: `p${n}.jpg` });
const clip = (n) => ({ url: `https://media.example.invalid/v${n}.mp4`, sha256: `sha-v${n}`, kind: 'video', mimeType: 'video/mp4', name: `v${n}.mp4` });

// The burst a moment ago: how recent a property is counts from now (employeeInForwardedBurst).
const T0 = Date.now() - 2000;

/** The chat as it stood when the described photo came up: four held, the last sent 0.4 s before it. */
function albumWaiting(extra = {}) {
  return {
    whatsapp_agent_self_intake: true,
    agent: { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', full_name: 'Testa Bay Property' },
    property_ids: ['11111111-2222-4333-8444-555555555555'],
    current_property_id: '11111111-2222-4333-8444-555555555555',
    // The previous property was saved two minutes before.
    recent_property_created_ms: [T0 - 112000],
    pending_property_media: [photo(1), photo(2), clip(3), photo(4)],
    pending_media_from_burst: true,
    pending_orphan_sender_ms: T0 + 400,
    pending_property_media_stored_at: new Date(T0 + 500).toISOString(),
    ...extra
  };
}

const albumAt = (data, overrides = {}) => t.albumBeforeItsWords({
  data,
  shouldStartProperty: true,
  ownMediaCaption: true,
  pendingCaption: '',
  pendingMedia: t.employeePendingStoredMedia(data),
  mediaSenderMs: T0 + 800,
  describedWaiting: 0,
  ...overrides
});

test('the photos sent with the only description in the burst are its own', () => {
  assert.strictEqual(albumAt(albumWaiting()), true);
});

test('in a batch of several adverts they are still held, never guessed', () => {
  // Two properties made in the last half minute: a forwarded batch.
  assert.strictEqual(albumAt(albumWaiting({ recent_property_created_ms: [T0 - 20000, T0 - 5000] })), false);
  // Another description waiting in line behind this one.
  assert.strictEqual(albumAt(albumWaiting(), { describedWaiting: 1 }), false);
  // A description already waiting for its photos.
  assert.strictEqual(albumAt(albumWaiting(), { pendingCaption: 'Plot for sale in Kira 50m' }), false);
  // Descriptions parked in line for their photos.
  const parked = albumWaiting({ pending_property_queue: [{ caption: 'Land in Mukono 30m', media: [] }] });
  assert.strictEqual(t.employeePendingSubmissionQueue(parked).length, 1);
  assert.strictEqual(albumAt(parked), false);
});

test('photos sent apart from the words, or words that are not on the photo, are not an album', () => {
  // Sent five seconds before: more than an album's gap.
  assert.strictEqual(albumAt(albumWaiting(), { mediaSenderMs: T0 + 400 + 5000 }), false);
  // Words typed apart from the photos.
  assert.strictEqual(albumAt(albumWaiting(), { ownMediaCaption: false }), false);
  // A description still missing something is not saved yet, so nothing to give.
  assert.strictEqual(albumAt(albumWaiting(), { shouldStartProperty: false }), false);
  // Photos with no send time recorded.
  assert.strictEqual(albumAt(albumWaiting({ pending_orphan_sender_ms: 0 })), false);
});

test('only an agent posting their own: staff batches keep their rules', () => {
  const staff = albumWaiting();
  delete staff.whatsapp_agent_self_intake;
  assert.strictEqual(albumAt(staff), false);
});

test('the described photo takes the album when it starts the property', () => {
  const decide = source.indexOf('const continuesPendingProperty = (shouldStartProperty');
  const album = source.indexOf('|| albumBeforeItsWords({', decide);
  const merge = source.indexOf('if (continuesPendingProperty && pendingStoredMedia.length) {', decide);
  assert.ok(decide > 0 && album > decide && merge > album, 'decided before the photos are merged');
  // The photos it takes are cleared with the caption, flag and all.
  const data = albumWaiting();
  t.clearEmployeePendingMedia(data);
  assert.strictEqual(data.pending_media_from_burst, undefined);
  assert.strictEqual(t.employeePendingStoredMedia(data).length, 0);
});
