'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { _test } = require('../routes/socialVideo');

test('X video posts give the best mp4 at or under 720 wide and the cover', () => {
  const picked = _test.pickXVideo({
    mediaDetails: [{
      type: 'video',
      media_url_https: 'https://pbs.twimg.com/amplify_video_thumb/1/img/a.jpg',
      original_info: { width: 720, height: 1280 },
      video_info: { variants: [
        { content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/a/pl/x.m3u8' },
        { content_type: 'video/mp4', bitrate: 632000, url: 'https://video.twimg.com/a/vid/avc1/320x568/a.mp4' },
        { content_type: 'video/mp4', bitrate: 2176000, url: 'https://video.twimg.com/a/vid/avc1/720x1280/b.mp4' },
        { content_type: 'video/mp4', bitrate: 9000000, url: 'https://video.twimg.com/a/vid/avc1/1080x1920/c.mp4' },
        { content_type: 'video/mp4', bitrate: 99, url: 'https://evil.example/x.mp4' }
      ] }
    }]
  });
  assert.equal(picked.available, true);
  assert.equal(picked.mp4, 'https://video.twimg.com/a/vid/avc1/720x1280/b.mp4');
  assert.equal(picked.poster, 'https://pbs.twimg.com/amplify_video_thumb/1/img/a.jpg');
});

test('photo posts are not videos but keep their photo; empty posts have nothing', () => {
  const photo = _test.pickXVideo({ mediaDetails: [{ type: 'photo', media_url_https: 'https://pbs.twimg.com/media/p.jpg' }] });
  assert.equal(photo.available, false);
  assert.equal(photo.poster, 'https://pbs.twimg.com/media/p.jpg');
  assert.equal(_test.pickXVideo({}).reason, 'no_media');
});

test('a deleted post is reported as gone and a network failure is not cached', async () => {
  _test.cache.clear();
  const gone = await _test.lookupXVideo('123456789', async () => ({ status: 404, ok: false }));
  assert.equal(gone.reason, 'post_gone');
  const flaky = await _test.lookupXVideo('987654321', async () => { throw new Error('down'); });
  assert.equal(flaky.reason, 'lookup_failed');
  assert.equal(_test.cache.has('987654321'), false);
});

test('pages play TikTok, YouTube and X in place behind a cover, with every new label in all languages', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  assert.match(app, /function socialVideoPlayerHtml\(/);
  assert.match(app, /\/api\/social-video\/x\//);
  assert.match(app, /onPlayerError/);
  const block = app.slice(app.indexOf('const SOCIAL_VIDEO_I18N = {'), app.indexOf('function socialVideoLabel('));
  for (const lang of ['lg', 'sm', 'sw', 'ac', 'ny', 'rn', 'am', 'ar']) {
    for (const label of ['Play video', 'This video is no longer available', 'Showing a still from the video.', 'Loading video…', "This video won't play here"]) {
      assert.match(block, new RegExp(`${lang}: \\{[^\\n]*"${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`), `${lang} ${label}`);
    }
  }
});
