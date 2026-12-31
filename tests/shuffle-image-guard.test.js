'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const shuffle = require('../assets/mobile-shuffle.js');

test('shuffle image guard: cover first, then photos, then YouTube thumbnail', () => {
  const c = shuffle.shuffleImageCandidates({
    primary_image_url: 'https://media.makaug.com/cover.jpg',
    images: ['https://media.makaug.com/cover.jpg', { url: 'https://media.makaug.com/second.jpg' }, { url: 'https://media.makaug.com/clip.mp4' }],
    extra_fields: { youtube_url: 'https://www.youtube.com/shorts/dQw4w9WgXcQ' }
  });
  assert.deepEqual(c, [
    'https://media.makaug.com/cover.jpg',
    'https://media.makaug.com/second.jpg',
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
  ]);
});

test('shuffle image guard: placeholders, svg and stock photos are not usable', () => {
  const c = shuffle.shuffleImageCandidates({
    images: ['https://media.makaug.com/placeholder.svg', '/assets/placeholder.png', 'data:image/svg+xml;base64,AAAA',
      'https://images.unsplash.com/photo-1560518883-ce09059eeffa', 'https://media.makaug.com/real.webp']
  });
  assert.deepEqual(c, ['https://media.makaug.com/real.webp']);
  assert.deepEqual(shuffle.shuffleImageCandidates({ extra_fields: { video_url: 'https://media.makaug.com/v.mp4' } }), []);
});

test('shuffle image guard: a video-only listing with no picture has no candidates', () => {
  assert.deepEqual(shuffle.shuffleImageCandidates({ images: [], extra_fields: { video_url: 'https://media.makaug.com/whatsapp-employee-intake/video/x.mp4' } }), []);
});
