'use strict';

/**
 * 29 Dec 2026: an agent asked "Plz mute the sound in the videos", and a
 * listing we had turned down could not be sent back to review at all: Keep
 * pending refused it and pointed at "Return to review", which refused it too.
 *
 * The videos are copied without their sound track and put in place of the old
 * ones everywhere the listing names them. A turned-down listing goes back to
 * review when what has changed is typed in the reason box.
 *
 * Every name, link and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const mute = require('../services/listingVideoMuteService');
const { keepPendingBlockedReason } = require('../utils/keepPendingModeration');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const LISTING = '00000000-0000-4000-8000-0000000000e1';
const VIDEO_A = 'https://media.example.test/whatsapp/a.mp4';
const VIDEO_B = 'https://media.example.test/whatsapp/b.mp4';

function ffmpegAvailable() {
  try {
    execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-hide_banner', '-version'], { stdio: 'ignore' });
    return true;
  } catch (_error) {
    return false;
  }
}

function videoWithSound(dir) {
  const file = path.join(dir, 'with-sound.mp4');
  execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc=duration=1:size=64x64:rate=10',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file
  ]);
  return file;
}

test('the listing\'s own video files are the ones changed: not YouTube or TikTok links, and each once', () => {
  const files = mute.listingVideoFiles({
    video_url: VIDEO_A,
    video_urls: [VIDEO_A, VIDEO_B, 'https://www.youtube.com/watch?v=abc', 'http://insecure.test/x.mp4'],
    video_tours: [{ url: VIDEO_B }, { url: 'https://www.tiktok.com/@a/video/1' }]
  });
  assert.deepStrictEqual(files, [VIDEO_A, VIDEO_B]);
});

test('the new link takes the old one\'s place everywhere the listing names it', () => {
  const extra = {
    video_url: VIDEO_A,
    video_urls: [VIDEO_A, VIDEO_B],
    video_tours: [{ url: VIDEO_A, label: 'Property video 1' }, { url: VIDEO_B }],
    video_still_sources: { 'https://media.example.test/still-1.jpg': VIDEO_A },
    note: 'kept'
  };
  const next = mute.withLinkReplaced(extra, VIDEO_A, 'https://media.example.test/muted/a.mp4');
  assert.strictEqual(next.video_url, 'https://media.example.test/muted/a.mp4');
  assert.deepStrictEqual(next.video_urls, ['https://media.example.test/muted/a.mp4', VIDEO_B]);
  assert.strictEqual(next.video_tours[0].url, 'https://media.example.test/muted/a.mp4');
  assert.strictEqual(next.video_tours[0].label, 'Property video 1');
  assert.strictEqual(next.video_still_sources['https://media.example.test/still-1.jpg'], 'https://media.example.test/muted/a.mp4', 'the photos made from it still point at it');
  assert.strictEqual(next.note, 'kept');
});

test('each video is copied without its sound, stored, and put in place of the old one', { skip: !ffmpegAvailable() && 'ffmpeg is not installed here' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mute-test-'));
  try {
    const source = videoWithSound(dir);
    assert.strictEqual(await mute.hasSoundTrack(source), true);
    const bytes = fs.readFileSync(source);
    const uploads = [];
    const storage = {
      async uploadFileToS3({ filePath, mimeType, key, byteLength, sha256 }) {
        const copy = path.join(dir, `stored-${uploads.length}.mp4`);
        fs.copyFileSync(filePath, copy);
        uploads.push({ copy, mimeType, key, byteLength, sha256 });
        return { publicUrl: `https://media.example.test/${key}` };
      }
    };
    const fetchImpl = async () => new Response(bytes, { status: 200, headers: { 'content-length': String(bytes.length) } });
    const writes = [];
    const extra = { video_url: VIDEO_A, video_urls: [VIDEO_A, VIDEO_B], video_tours: [{ url: VIDEO_A }, { url: VIDEO_B }] };
    const database = {
      async query(sql) {
        if (/SELECT id, extra_fields FROM properties/.test(sql)) return { rows: [{ id: LISTING, extra_fields: extra }] };
        return { rows: [] };
      },
      async getClient() {
        return {
          async query(sql, params = []) {
            if (/FOR UPDATE/.test(sql)) return { rows: [{ extra_fields: extra }] };
            if (/^UPDATE properties/.test(sql)) writes.push(JSON.parse(params[1]));
            return { rows: [] };
          },
          release() {}
        };
      }
    };
    const result = await mute.muteListingVideos(LISTING, { actorId: 'king', database, fetchImpl, storage });
    assert.deepStrictEqual({ muted: result.muted, failed: result.failed.length, remaining: result.remaining }, { muted: 2, failed: 0, remaining: 0 });
    assert.strictEqual(uploads.length, 2);
    for (const upload of uploads) {
      assert.strictEqual(upload.mimeType, 'video/mp4');
      assert.match(upload.key, new RegExp(`^properties/${LISTING}/muted-videos/`));
      assert.strictEqual(await mute.hasSoundTrack(upload.copy), false, 'no sound in what was stored');
    }
    const saved = writes[0];
    assert.ok(!saved.video_urls.includes(VIDEO_A) && !saved.video_urls.includes(VIDEO_B));
    assert.strictEqual(saved.video_url, saved.video_urls[0]);
    assert.deepStrictEqual(saved.video_tours.map((tour) => tour.url), saved.video_urls);
    assert.deepStrictEqual(saved.muted_videos.map((item) => item.from), [VIDEO_A, VIDEO_B]);

    // Done once: calling again changes nothing.
    const again = await mute.muteListingVideos(LISTING, { database: { ...database, async query(sql) { return /SELECT id, extra_fields/.test(sql) ? { rows: [{ id: LISTING, extra_fields: saved }] } : { rows: [] }; } }, fetchImpl, storage });
    assert.deepStrictEqual({ muted: again.muted, remaining: again.remaining }, { muted: 0, remaining: 0 });
    assert.strictEqual(uploads.length, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('King asks for a confirm, and clears the public listing cache when it is done', () => {
  const admin = read('routes/admin.js');
  const route = admin.slice(admin.indexOf("router.post('/properties/:id/videos/mute'"), admin.indexOf("router.post('/properties/:id/reattach-whatsapp-video'"));
  assert.match(route, /Confirm before taking the sound off this listing\\'s videos\./);
  assert.match(route, /clearPublicPropertiesCache\('admin_listing_videos_muted'\)/);
});

test('a turned-down listing goes back to review when what has changed is typed', () => {
  assert.deepStrictEqual(keepPendingBlockedReason('rejected', { typedReason: 'Your new photos are on it now' }), { blocked: false, returnedAfterTurnDown: true });
  const silent = keepPendingBlockedReason('rejected');
  assert.strictEqual(silent.blocked, true);
  assert.strictEqual(silent.code, 'rejected_not_kept_pending');
  assert.match(silent.error, /type what has changed in the reason box/);
  assert.doesNotMatch(silent.error, /Use Return to review/);
  assert.strictEqual(keepPendingBlockedReason('rejected', { typedReason: 'Staff moderation update' }).blocked, true, 'a button label is not a reason');
  assert.strictEqual(keepPendingBlockedReason('approved', { typedReason: 'anything' }).blocked, true, 'a live listing is still unpublished, not kept pending');
  assert.match(read('routes/properties.js'), /keepPendingBlockedReason\(current\.status, \{ typedReason: moderationReason \}\)/);
  const staff = read('routes/staff.js');
  const back = staff.slice(staff.indexOf("router.post('/properties/:id/return-to-review'"), staff.indexOf("router.post('/source-intake/exact-social/import'"));
  assert.match(back, /STAFF_REMOVED_STATUSES\.includes\(currentStatus\) && !\['rejected', 'declined'\]\.includes\(currentStatus\)/);
});

test('a China clock is a robot\'s, like a server\'s: they led every agent\'s figures', () => {
  const filter = require('../services/analyticsEventFilter');
  const browser = { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36' } };
  assert.strictEqual(filter.isLikelyBotRequest(browser, { visitor_timezone: 'Asia/Shanghai' }), true);
  assert.strictEqual(filter.isLikelyBotRequest(browser, { visitor_timezone: 'UTC' }), true);
  assert.strictEqual(filter.isLikelyBotRequest(browser, { visitor_timezone: 'Africa/Kampala' }), false);
  assert.strictEqual(filter.isLikelyBotRequest(browser, { visitor_timezone: 'Asia/Dubai' }), false);
  assert.match(filter.countableListingViewSql('e'), /'Asia\/Shanghai'/);
});
