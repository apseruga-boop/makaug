'use strict';
// Staff how-to videos: staff-only files, every staff role, inline player, 9 languages.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const howTo = require('../config/staffHowToVideos');
const { staffVideos } = require('../services/teamHub');
const { isStaffSharedKingTool } = require('../utils/staffSharedKingTools');

const ROOT = path.join(__dirname, '..');
const MEDIA = path.join(ROOT, 'media', 'staff-howto');
const LANGS = ['lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar'];

test('only listed videos and their posters can be asked for', () => {
  assert.deepEqual(howTo.fileFor('making-a-call.mp4'), { file: 'making-a-call.mp4', type: 'video/mp4' });
  assert.deepEqual(howTo.fileFor('my-pay.jpg'), { file: 'my-pay.jpg', type: 'image/jpeg' });
  for (const bad of ['../server.js', 'making-a-call.webm', 'not-a-video.mp4', '%2e%2e.mp4', '', null, 'MAKING-A-CALL.mp4', 'making-a-call.mp4/..']) {
    assert.equal(howTo.fileFor(bad), null, String(bad));
  }
});

test('every staff login may fetch the files, nothing else is opened', () => {
  assert.equal(isStaffSharedKingTool('/desk/howto/making-a-call.mp4', 'GET'), true);
  assert.equal(isStaffSharedKingTool('/desk/howto/making-a-call.jpg', 'HEAD'), true);
  assert.equal(isStaffSharedKingTool('/desk/howto/making-a-call.mp4', 'POST'), false);
  assert.equal(isStaffSharedKingTool('/desk/howto/../users', 'GET'), false);
  assert.equal(isStaffSharedKingTool('/desk/howto/x.mp4', 'GET'), false);
});

test('the route serves from media/staff-howto and is not public', () => {
  const route = fs.readFileSync(path.join(ROOT, 'routes', 'staffDesk.js'), 'utf8');
  assert.match(route, /router\.get\('\/desk\/howto\/:file'/);
  assert.match(route, /media', 'staff-howto'/);
  assert.match(route, /private, max-age/);
  assert.ok(!fs.existsSync(path.join(ROOT, 'assets', 'howto-staff')), 'no public copy');
});

test('the 12 videos exist, are short, small and have posters', () => {
  assert.equal(howTo.VIDEOS.length, 12);
  for (const v of howTo.VIDEOS) {
    const mp4 = path.join(MEDIA, `${v.id}.mp4`);
    assert.ok(fs.existsSync(mp4), mp4);
    assert.ok(fs.existsSync(path.join(MEDIA, `${v.id}.jpg`)), `${v.id}.jpg`);
    assert.ok(fs.statSync(mp4).size < 4 * 1024 * 1024, `${v.id} under 4 MB`);
    assert.ok(v.seconds >= 25 && v.seconds <= 95, `${v.id} length ${v.seconds}`);
  }
});

test('staff page lists the catalogue first and hides starter slots it covers', () => {
  const slots = [
    { id: 's1', title: 'Making a call on the calling screen', url: '', ready: false },
    { id: 's2', title: 'Working the lead queue', url: '', ready: false },
    { id: 's3', title: 'Our new office', url: 'https://youtu.be/x', ready: true },
    { id: 's4', title: 'Something King is planning', url: '', ready: false }
  ];
  const list = staffVideos(slots);
  assert.equal(list.length, 14);
  assert.ok(list.slice(0, 12).every((v) => v.inline && v.url.startsWith('/api/admin/desk/howto/')));
  assert.deepEqual(list.slice(12).map((v) => v.id), ['s3', 's4']);
});

test('the page plays videos in a modal, not a new tab', () => {
  const js = fs.readFileSync(path.join(ROOT, 'assets', 'team-hub.js'), 'utf8');
  assert.match(js, /function playVideo/);
  assert.match(js, /<video[^>]*controls/);
  assert.match(js, /playsinline/);
  assert.match(js, /data-th-play/);
});

test('titles, notes and page words are in all 8 other language packs', () => {
  const phrases = ['How-to videos', 'Watch', 'Video coming soon.', 'No videos yet.', 'Close',
    'Short videos recorded on the real desk with practice data. Press a video to watch it here. The voice and captions are in English.'];
  for (const v of howTo.VIDEOS) phrases.push(v.title, v.note);
  for (const lg of LANGS) {
    const pack = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'i18n', `site-${lg}.json`), 'utf8'));
    for (const p of phrases) assert.ok(pack.phrases[p], `${lg}: ${p}`);
  }
});

test('the How-to videos page is not limited to some staff roles', () => {
  const desk = fs.readFileSync(path.join(ROOT, 'assets', 'staff-desk.js'), 'utf8');
  const line = desk.split('\n').find((l) => l.includes("'How-to videos'"));
  assert.ok(line, 'nav item');
  assert.doesNotMatch(line, /'How-to videos'\s*,\s*1/);
});

test('callers can use the one-tap No answer button (#979), like every other call button', () => {
  assert.equal(isStaffSharedKingTool('/calling/attempts/abc-123/no-answer', 'POST'), true);
  const screen = fs.readFileSync(path.join(ROOT, 'assets', 'calling-screen.js'), 'utf8');
  const used = new Set([...screen.matchAll(/'\/attempts\/' \+ [a-zA-Z.]+ \+ '(\/[a-z-]+)'/g)].map((m) => m[1]));
  for (const suffix of used) {
    const method = suffix === '/contact' || suffix === '/payment' || suffix === '/hi-check' ? 'GET' : 'POST';
    assert.equal(isStaffSharedKingTool(`/calling/attempts/abc-123${suffix}`, method), true, suffix);
  }
});
