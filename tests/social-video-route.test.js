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

test('video covers prefer our hosted still, then the primary photo, and the player steps down on a broken picture', () => {
  const vm = require('node:vm');
  const app = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  const grab = (name) => {
    const start = app.indexOf(`function ${name}(`);
    let depth = 0;
    for (let i = app.indexOf(') {', start) + 2; i < app.length; i += 1) {
      if (app[i] === '{') depth += 1;
      else if (app[i] === '}' && --depth === 0) return app.slice(start, i + 1);
    }
    throw new Error(name);
  };
  const sandbox = {};
  vm.runInNewContext(['isMakaugHostedMediaUrl', 'isStockOrPlaceholderPhoto', 'getYouTubeVideoId', 'propertyVideoCoverCandidates'].map(grab).join('\n') + '\nthis.f = propertyVideoCoverCandidates;', sandbox);
  const still = 'https://media.makaug.com/staff-video-cover/harvest/a.jpg';
  const listing = {
    images: [
      { url: 'https://i.ytimg.com/vi/PO4WmCIrmVc/sddefault.jpg', slot_key: 'source_primary_image', is_primary: true },
      { url: 'data:image/svg+xml;base64,AAAA', slot_key: 'source_evidence_card' },
      { url: still, slot_key: 'harvest_cover_frame' }
    ],
    extra_fields: {}
  };
  const covers = sandbox.f(listing, 'https://www.youtube.com/watch?v=PO4WmCIrmVc');
  assert.equal(covers[0], still);
  assert.ok(covers.includes('https://i.ytimg.com/vi/PO4WmCIrmVc/sddefault.jpg'));
  assert.ok(!covers.some((value) => value.startsWith('data:')));
  assert.equal(sandbox.f({ images: [], extra_fields: { harvest_cover_frame_url: still } }, 'https://www.tiktok.com/@a/video/123456789')[0], still);
  assert.match(app, /loading="eager" decoding="async" referrerpolicy="no-referrer" data-social-video-cover="1"/);
  assert.match(app, /onerror="socialVideoCoverFailed\(this\)"/);
});

test('a YouTube video with no hosted still always gets the YouTube thumbnail as its cover', () => {
  const vm = require('node:vm');
  const app = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  const grab = (name) => {
    const start = app.indexOf(`function ${name}(`);
    let depth = 0;
    for (let i = app.indexOf(') {', start) + 2; i < app.length; i += 1) {
      if (app[i] === '{') depth += 1;
      else if (app[i] === '}' && --depth === 0) return app.slice(start, i + 1);
    }
    throw new Error(name);
  };
  const sandbox = { URL };
  vm.runInNewContext(['isMakaugHostedMediaUrl', 'isStockOrPlaceholderPhoto', 'getYouTubeVideoId', 'youtubeCoverUrls', 'propertyVideoCoverCandidates'].map(grab).join('\n') + '\nthis.f = propertyVideoCoverCandidates;', sandbox);
  // Real shape of MK-20261121-7D4FC6 from /api/properties: no images, YouTube source only.
  const covers = sandbox.f({ images: [], primary_image_url: null, extra_fields: { thumbnail_url: 'https://i.ytimg.com/vi/nT5t6gNHrTI/maxresdefault.jpg' } }, 'https://www.youtube.com/watch?v=nT5t6gNHrTI');
  assert.equal(covers[0], 'https://i.ytimg.com/vi/nT5t6gNHrTI/hqdefault.jpg');
  assert.ok(covers.includes('https://img.youtube.com/vi/nT5t6gNHrTI/hqdefault.jpg'));
  assert.match(app, /background-image:\$\{adminAttr\(coverBackground\)\}/);
});
