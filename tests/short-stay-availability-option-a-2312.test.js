'use strict';
// 23 Dec 2026: option A for short stays (availability notice, agent stays first) and in-card video.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const service = require('../services/shortTermService');
const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');

assert.strictEqual(service.agentStayTitle('2-bed property for rent in Kulambiro'), '2-bed short stay in Kulambiro');
assert.strictEqual(service.agentStayTitle('Property for rent in Kisaasi'), 'short stay in Kisaasi');
assert.strictEqual(service.agentStayTitle('2-bed apartment in Kisaasi'), '2-bed apartment in Kisaasi');

// Agent video hosted on media.makaug.com.
assert.deepStrictEqual(
  service.publicStayVideo({ extra_fields: { video_urls: ['https://media.makaug.com/whatsapp-employee-intake/video/1791-abc.mp4'] } }),
  { video_url: 'https://media.makaug.com/whatsapp-employee-intake/video/1791-abc.mp4', video_kind: 'mp4' }
);
// Found online: the social post is the video.
const yt = service.publicStayVideo({ extra_fields: { source_url: 'https://www.youtube.com/watch?v=abcdefghijk' } });
assert.strictEqual(yt.video_kind, 'youtube');
const tt = service.publicStayVideo({ extra_fields: { source_url: 'https://www.tiktok.com/@example/video/1' } });
assert.strictEqual(tt.video_kind, 'tiktok');

// Agent-owned is decided by the original listing's agent or a phone match, never host_type.
assert.ok(!/host_type/.test(service.AGENT_OWNED_SQL));
assert.ok(/moved_from_property_id/.test(service.AGENT_OWNED_SQL));
const svc = read('services', 'shortTermService.js');
assert.ok(/AGENT_FIRST_SQL/.test(svc), 'agent stays sort first in the query');

const client = read('assets', 'short-term.js');
for (const lang of ['en', 'lg', 'sw', 'sm', 'ny', 'rn', 'ac', 'am', 'ar']) {
  for (const key of ['availNotice', 'checkOriginal', 'agentBadge', 'agentLine', 'agentCheck', 'playVideo']) {
    assert.ok(client.includes('"' + key + '"'), key + ' exists');
  }
}
assert.strictEqual((client.match(/"availNotice"/g) || []).length, 9, 'availability notice in all 9 languages');
assert.strictEqual((client.match(/"checkOriginal"/g) || []).length, 9, 'original-post button in all 9 languages');
assert.ok(client.includes('data-st-video-play'), 'cards carry the play button');

const video = read('assets', 'short-term-video.js');
assert.ok(video.includes('openFoundOnlineSourceVideoPlayer'), 'social videos reuse the in-page player from the other listing pages');
assert.ok(read('index.html').includes('/assets/short-term-video.js'));
console.log('ok - short stay option A and in-card video');
