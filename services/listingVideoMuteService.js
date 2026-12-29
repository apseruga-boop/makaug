'use strict';

/*
 * A listing's videos without their sound (29 Dec 2026).
 *
 * An agent asked: "Plz mute the sound in the videos". Each video file is
 * copied without its sound track (the picture itself is copied as it is, not
 * re-encoded), stored on our media storage, and put in place of the old one
 * everywhere the listing names it: its video list, its video tours, its cover
 * and the photos made from it keep pointing at the right video. The old file
 * stays in storage, as a removed video's does. YouTube and TikTok links are
 * not our files and are left as they are.
 *
 * A listing can have several videos, and each one is downloaded, copied and
 * uploaded again, so one call does what fits in its time budget and says what
 * is left; calling again does the rest.
 */

const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { Readable, Transform } = require('stream');
const { execFile } = require('child_process');

const db = require('../config/database');
const logger = require('../config/logger');

const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const FFMPEG_TIMEOUT_MS = 120 * 1000;
const DEFAULT_BUDGET_MS = 45 * 1000;
const NOT_OUR_FILE = /(?:youtube\.com|youtu\.be|tiktok\.com|facebook\.com|fb\.watch|instagram\.com|x\.com|twitter\.com)/i;

function ffmpegPath() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  try {
    const bin = require('ffmpeg-static');
    if (bin) return bin;
  } catch (_ignored) { /* fall back to PATH */ }
  return 'ffmpeg';
}

function run(file, args, { timeout = FFMPEG_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        error.stderr = String(stderr || '');
        reject(error);
        return;
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

/** Every video file the listing names, ours to change: no YouTube or TikTok links. */
function listingVideoFiles(extra = {}) {
  const fields = extra && typeof extra === 'object' && !Array.isArray(extra) ? extra : {};
  const tours = Array.isArray(fields.video_tours) ? fields.video_tours : [];
  const raw = [
    ...(Array.isArray(fields.video_urls) ? fields.video_urls : []),
    ...tours.map((item) => (item && typeof item === 'object' ? (item.url || item.video_url) : item)),
    fields.video_url
  ];
  const seen = new Set();
  const files = [];
  for (const value of raw) {
    const url = String(value || '').trim();
    if (!/^https:\/\//i.test(url) || NOT_OUR_FILE.test(url) || seen.has(url)) continue;
    seen.add(url);
    files.push(url);
  }
  return files;
}

/** The videos already done, by their old and new links. */
function mutedLinks(extra = {}) {
  const log = Array.isArray(extra?.muted_videos) ? extra.muted_videos : [];
  const done = new Set();
  for (const item of log) {
    if (item?.from) done.add(String(item.from));
    if (item?.to) done.add(String(item.to));
  }
  return done;
}

async function download(url, outputPath, fetchImpl = fetch) {
  const response = await fetchImpl(url, { redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error(`video download failed with HTTP ${response.status}`);
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_VIDEO_BYTES) throw new Error('video is larger than 200 MB');
  let received = 0;
  const limiter = new Transform({
    transform(chunk, _encoding, callback) {
      received += chunk.length;
      if (received > MAX_VIDEO_BYTES) {
        callback(new Error('video is larger than 200 MB'));
        return;
      }
      callback(null, chunk);
    }
  });
  await pipeline(Readable.fromWeb(response.body), limiter, fs.createWriteStream(outputPath));
  if (!received) throw new Error('video download returned no bytes');
  return received;
}

async function sha256OfFile(filePath) {
  const hash = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(filePath), hash);
  return hash.digest('hex');
}

/** Whether ffmpeg sees a sound track in the file. */
async function hasSoundTrack(filePath, { runner = run } = {}) {
  try {
    await runner(ffmpegPath(), ['-hide_banner', '-i', filePath], { timeout: 30000 });
    return false;
  } catch (error) {
    // With no output named, ffmpeg lists the streams and exits with an error.
    // No streams listed means it never read the file: say so, never "silent".
    const listed = String(error?.stderr || '');
    if (!/Stream #\d+:\d+/.test(listed)) throw new Error(`ffmpeg could not read the video${error?.code ? ` (${error.code})` : ''}`);
    return /Stream #\d+:\d+[^\n]*: Audio:/i.test(listed);
  }
}

/** The video, copied without its sound. The picture is copied as it is. */
async function copyWithoutSound(inputPath, outputPath, { runner = run } = {}) {
  const ffmpeg = ffmpegPath();
  try {
    await runner(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', inputPath, '-map', '0', '-map', '-0:a', '-c', 'copy', '-movflags', '+faststart', outputPath]);
  } catch (_first) {
    // A data track mp4 cannot carry: the first picture track alone.
    await runner(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', inputPath, '-map', '0:v:0', '-c', 'copy', '-an', '-movflags', '+faststart', outputPath]);
  }
}

/** The listing's fields with one link put in place of another, wherever they name it. */
function withLinkReplaced(extra = {}, from = '', to = '') {
  if (!from || !to || from === to) return extra;
  const text = JSON.stringify(extra || {});
  return JSON.parse(text.split(JSON.stringify(from).slice(1, -1)).join(JSON.stringify(to).slice(1, -1)));
}

async function muteListingVideos(propertyId, {
  actorId = null,
  budgetMs = DEFAULT_BUDGET_MS,
  database = db,
  fetchImpl = fetch,
  storage = require('./cloudMediaStorageService'),
  runner = run,
  now = () => Date.now()
} = {}) {
  const started = now();
  const property = (await database.query(
    'SELECT id, extra_fields FROM properties WHERE id = $1::uuid LIMIT 1',
    [propertyId]
  )).rows[0];
  if (!property) {
    const error = new Error('Property not found');
    error.status = 404;
    throw error;
  }
  const extra = property.extra_fields && typeof property.extra_fields === 'object' ? property.extra_fields : {};
  const done = mutedLinks(extra);
  const waiting = listingVideoFiles(extra).filter((url) => !done.has(url));
  const muted = [];
  const failed = [];
  const workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'makaug-mute-'));
  try {
    for (const url of waiting) {
      if (muted.length && now() - started > budgetMs) break;
      const inputPath = path.join(workDir, `in-${muted.length + failed.length}.mp4`);
      const outputPath = path.join(workDir, `out-${muted.length + failed.length}.mp4`);
      try {
        await download(url, inputPath, fetchImpl);
        if (!(await hasSoundTrack(inputPath, { runner }))) {
          muted.push({ from: url, to: url, had_sound: false });
          continue;
        }
        await copyWithoutSound(inputPath, outputPath, { runner });
        if (await hasSoundTrack(outputPath, { runner })) throw new Error('the copy still has sound');
        const bytes = (await fsp.stat(outputPath)).size;
        const stored = await storage.uploadFileToS3({
          filePath: outputPath,
          mimeType: 'video/mp4',
          key: `properties/${propertyId}/muted-videos/${Date.now()}-${crypto.randomUUID()}.mp4`,
          byteLength: bytes,
          sha256: await sha256OfFile(outputPath),
          fetchImpl
        });
        if (!stored?.publicUrl) throw new Error('storage gave no public link');
        muted.push({ from: url, to: stored.publicUrl, had_sound: true, bytes });
      } catch (error) {
        logger.warn('A listing video could not be copied without its sound', { property_id: propertyId, error: error.message || String(error) });
        failed.push({ url, error: String(error.message || error).slice(0, 200) });
      } finally {
        await fsp.rm(inputPath, { force: true }).catch(() => null);
        await fsp.rm(outputPath, { force: true }).catch(() => null);
      }
    }
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => null);
  }

  if (muted.length) {
    const client = await database.getClient();
    try {
      await client.query('BEGIN');
      const locked = (await client.query(
        'SELECT extra_fields FROM properties WHERE id = $1::uuid FOR UPDATE',
        [propertyId]
      )).rows[0] || {};
      let next = locked.extra_fields && typeof locked.extra_fields === 'object' ? locked.extra_fields : {};
      const stamp = new Date().toISOString();
      for (const item of muted) {
        next = withLinkReplaced(next, item.from, item.to);
      }
      next = {
        ...next,
        muted_videos: [
          ...(Array.isArray(next.muted_videos) ? next.muted_videos : []),
          ...muted.map((item) => ({ from: item.from, to: item.to, had_sound: item.had_sound, at: stamp, by: actorId || null }))
        ],
        staff_media_edited_at: stamp
      };
      await client.query(
        'UPDATE properties SET extra_fields = $2::jsonb, updated_at = NOW() WHERE id = $1::uuid',
        [propertyId, JSON.stringify(next)]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => null);
      throw error;
    } finally {
      client.release();
    }
  }
  const handled = new Set([...muted.map((item) => item.from), ...failed.map((item) => item.url)]);
  return {
    property_id: propertyId,
    muted: muted.filter((item) => item.had_sound).length,
    already_silent: muted.filter((item) => !item.had_sound).length,
    failed,
    remaining: waiting.filter((url) => !handled.has(url)).length,
    videos: listingVideoFiles(extra).length
  };
}

module.exports = {
  muteListingVideos,
  listingVideoFiles,
  withLinkReplaced,
  copyWithoutSound,
  hasSoundTrack,
  MAX_VIDEO_BYTES
};
