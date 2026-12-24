#!/usr/bin/env node
'use strict';

require('dotenv').config();

const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
// Looked up at call time (childProcess.execFile) so tests can count spawns.
const childProcess = require('child_process');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const sharp = require('sharp');
const db = require('../config/database');

// This runs inside the 0.5-CPU web container (services/videoStillScheduler.js).
// sharp's default cache and thread-per-core pool are memory and CPU the live
// site needs more. Same settings as the welcome-video service.
sharp.cache(false);
sharp.concurrency(1);
const { uploadBufferToS3 } = require('../services/cloudMediaStorageService');
const {
  buildEmployeePublicDescription,
  cleanEmployeePropertyCaption
} = require('../services/whatsappEmployeeIntakeService');

const BACKFILL_MARKER = 'whatsapp-video-distinct-clear-frames-20260903';
const ORIGINAL_MEDIA_ONLY_MARKER = 'whatsapp-original-media-only-20260908';
const MAX_DOWNLOAD_BYTES = 100 * 1024 * 1024;
const MAX_VIDEOS_PER_PROPERTY = 10;
const MIN_VIDEO_KEY_FRAMES = 5;
// Candidate frames decoded per property (each is one ffmpeg decode plus a sharp
// pass). 30 per video pinned the CPU on 9 Oct; 8 still finds 5 distinct frames.
const FRAME_CANDIDATE_COUNT = (() => {
  const n = parseInt(process.env.VIDEO_STILL_FRAME_CANDIDATES || '8', 10);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 30) : 8;
})();
const FRAME_HASH_SIZE = 16;
const MIN_FRAME_HASH_DISTANCE = 0.2;

const SELECTION_SQL = `
  SELECT p.id, p.status, p.source, p.listing_type, p.description, p.district, p.area, p.price,
         p.lister_name, p.extra_fields, p.created_at,
         COUNT(pi.id) FILTER (
           WHERE COALESCE(pi.slot_key, '') LIKE 'video_%'
              OR COALESCE(pi.room_label, '') ILIKE '%video%'
         )::int AS video_still_count
    FROM properties p
    LEFT JOIN property_images pi ON pi.property_id = p.id
   WHERE p.source = 'whatsapp_employee_intake'
     AND p.status = 'pending'
     AND jsonb_typeof(p.extra_fields->'video_urls') = 'array'
     AND jsonb_array_length(p.extra_fields->'video_urls') > 0
   GROUP BY p.id
   HAVING COUNT(pi.id) FILTER (
            WHERE COALESCE(pi.slot_key, '') LIKE 'video_%'
               OR COALESCE(pi.room_label, '') ILIKE '%video%'
          ) < ${MIN_VIDEO_KEY_FRAMES}
       OR COALESCE(p.description, '') ~* '^\\s*forwarded'
   ORDER BY p.created_at ASC
`;

function parseArgs(argv = process.argv.slice(2)) {
  return {
    apply: argv.includes('--apply'),
    replaceExisting: argv.includes('--replace-video-frames'),
    reopenApproved: argv.includes('--reopen-approved'),
    quarantinePrimary: argv.includes('--quarantine-primary'),
    quarantineVideoScreenshots: argv.includes('--quarantine-video-screenshots'),
    allowLegacySource: argv.includes('--allow-legacy-source'),
    agentIds: argv
      .filter((arg) => arg.startsWith('--agent-id='))
      .map((arg) => arg.slice('--agent-id='.length).trim())
      .filter(Boolean),
    propertyIds: argv
      .filter((arg) => arg.startsWith('--property-id='))
      .map((arg) => arg.slice('--property-id='.length).trim())
      .filter(Boolean)
  };
}

function selectionSqlFor({ reopenApproved = false } = {}) {
  if (!reopenApproved) return SELECTION_SQL;
  return SELECTION_SQL
    .replace("AND p.status = 'pending'", "AND p.status IN ('pending', 'approved')")
    .replace(/HAVING[\s\S]+?ORDER BY p\.created_at ASC/, 'HAVING TRUE\n   ORDER BY p.created_at ASC');
}

function selectionQueryFor(options = {}) {
  if (!options.propertyIds?.length && !options.agentIds?.length) {
    return { text: selectionSqlFor(options), values: [] };
  }
  const statusSql = options.reopenApproved
    ? "p.status IN ('pending', 'approved')"
    : "p.status = 'pending'";
  const targetClause = options.propertyIds?.length
    ? 'p.id = ANY($1::uuid[])'
    : 'p.agent_id = ANY($1::uuid[])';
  const targetValues = options.propertyIds?.length ? options.propertyIds : options.agentIds;
  return {
    text: `
      SELECT p.id, p.status, p.source, p.listing_type, p.description, p.district, p.area, p.price,
             p.lister_name, p.extra_fields, p.created_at,
             COUNT(pi.id) FILTER (
               WHERE COALESCE(pi.slot_key, '') LIKE 'video_%'
                  OR COALESCE(pi.room_label, '') ILIKE '%video%'
             )::int AS video_still_count
        FROM properties p
        LEFT JOIN property_images pi ON pi.property_id = p.id
       WHERE ${statusSql}
         AND ${targetClause}
       GROUP BY p.id
       ORDER BY p.created_at ASC
    `,
    values: [targetValues]
  };
}

function extractVideoUrls(extraFields = {}) {
  const values = Array.isArray(extraFields?.video_urls) ? extraFields.video_urls : [];
  return [...new Set(values
    .map((value) => String(value || '').trim())
    .filter((value) => {
      try {
        return new URL(value).protocol === 'https:';
      } catch {
        return false;
      }
    }))].slice(0, MAX_VIDEOS_PER_PROPERTY);
}

// ffmpeg runs at the lowest CPU priority, on one thread, so a repair can never
// starve the web server it shares a container with. `nice` is used where it
// exists; if it does not, ffmpeg runs directly.
let niceAvailable = null;
function niceBinary() {
  if (niceAvailable === null) {
    niceAvailable = ['/usr/bin/nice', '/bin/nice'].find((candidate) => {
      try { fs.accessSync(candidate, fs.constants.X_OK); return true; } catch (_) { return false; }
    }) || '';
  }
  return niceAvailable;
}

function isFfmpegBinary(file) {
  return /ffmpeg(?:\.exe)?$/i.test(path.basename(String(file || '')));
}

// Child processes still running, so a tick that runs out of time can kill them.
const liveChildren = new Set();

function killLiveChildren() {
  for (const child of liveChildren) {
    try { child.kill('SIGKILL'); } catch (_) {}
  }
  liveChildren.clear();
}

function lowPriorityCommand(file, args) {
  const ffmpegArgs = isFfmpegBinary(file) && !args.includes('-threads') ? ['-threads', '1', ...args] : args;
  const nice = niceBinary();
  return nice ? { file: nice, args: ['-n', '19', file, ...ffmpegArgs] } : { file, args: ffmpegArgs };
}

function spawnLowPriority(file, args, callback) {
  const command = lowPriorityCommand(file, args);
  const child = childProcess.execFile(command.file, command.args, { maxBuffer: 2 * 1024 * 1024 }, (error, stdout, stderr) => {
    liveChildren.delete(child);
    callback(error, stdout, stderr);
  });
  if (child) liveChildren.add(child);
  return child;
}

function execFileAsync(file, args) {
  return new Promise((resolve, reject) => {
    spawnLowPriority(file, args, (error, stdout, stderr) => {
      if (error) {
        error.message = `${error.message}${stderr ? `: ${String(stderr).trim()}` : ''}`;
        reject(error);
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

class TimeBudgetExceeded extends Error {
  constructor(message = 'video still repair ran out of time') {
    super(message);
    this.code = 'VIDEO_STILL_TIME_BUDGET';
  }
}

function checkDeadline(deadline, signal = null) {
  if (signal?.aborted || (deadline && Date.now() > deadline)) throw new TimeBudgetExceeded();
}

async function downloadVideo(url, outputPath, fetchImpl = fetch, { signal } = {}) {
  const response = await fetchImpl(url, { redirect: 'follow', ...(signal ? { signal } : {}) });
  if (!response.ok || !response.body) {
    throw new Error(`video download failed with HTTP ${response.status}`);
  }
  const declaredBytes = Number(response.headers.get('content-length') || 0);
  if (declaredBytes > MAX_DOWNLOAD_BYTES) {
    throw new Error(`video exceeds ${MAX_DOWNLOAD_BYTES} byte repair limit`);
  }
  let received = 0;
  const limiter = new Transform({
    transform(chunk, encoding, callback) {
      received += chunk.length;
      if (received > MAX_DOWNLOAD_BYTES) {
        callback(new Error(`video exceeds ${MAX_DOWNLOAD_BYTES} byte repair limit`));
        return;
      }
      callback(null, chunk);
    }
  });
  await pipeline(Readable.fromWeb(response.body), limiter, fs.createWriteStream(outputPath));
  if (!received) throw new Error('video download returned no bytes');
  return received;
}

async function extractStill(videoPath, stillPath) {
  const ffmpeg = String(process.env.FFMPEG_PATH || 'ffmpeg').trim() || 'ffmpeg';
  const baseArgs = [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-i', videoPath,
    '-frames:v', '1',
    '-vf', "scale='min(1280,iw)':-2",
    '-q:v', '3',
    stillPath
  ];
  try {
    await execFileAsync(ffmpeg, ['-ss', '00:00:01', ...baseArgs]);
  } catch {
    await execFileAsync(ffmpeg, ['-ss', '00:00:00', ...baseArgs]);
  }
  const stat = await fsp.stat(stillPath);
  if (!stat.size) throw new Error('ffmpeg produced an empty still');
  return stat.size;
}

async function videoDurationSeconds(videoPath) {
  const ffprobe = String(process.env.FFPROBE_PATH || 'ffprobe').trim() || 'ffprobe';
  try {
    const { stdout } = await execFileAsync(ffprobe, [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      videoPath
    ]);
    const duration = Number(String(stdout || '').trim());
    if (Number.isFinite(duration) && duration > 0) return duration;
  } catch (_noFfprobe) {
    // The server ships ffmpeg (ffmpeg-static) but not ffprobe: read the
    // duration from ffmpeg's own banner instead.
  }
  const ffmpeg = String(process.env.FFMPEG_PATH || 'ffmpeg').trim() || 'ffmpeg';
  const banner = await new Promise((resolve) => {
    spawnLowPriority(ffmpeg, ['-hide_banner', '-i', videoPath], (_error, _stdout, stderr) => resolve(String(stderr || '')));
  });
  const match = banner.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!match) return 0;
  const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
}

function representativeFrameOffsets(durationSeconds, count) {
  const duration = Number(durationSeconds || 0);
  const targetCount = Math.max(0, Number(count || 0));
  if (!targetCount) return [];
  if (!Number.isFinite(duration) || duration <= 0.25) {
    return Array.from({ length: targetCount }, (_, index) => index * 0.1);
  }
  return Array.from({ length: targetCount }, (_, index) => {
    const fraction = targetCount === 1 ? 0.5 : (index + 1) / (targetCount + 1);
    return Math.min(Math.max(0.05, duration * fraction), Math.max(0.05, duration - 0.05));
  });
}

function candidateFrameOffsets(durationSeconds, count = FRAME_CANDIDATE_COUNT) {
  const duration = Number(durationSeconds || 0);
  const targetCount = Math.max(MIN_VIDEO_KEY_FRAMES, Number(count || FRAME_CANDIDATE_COUNT));
  if (!Number.isFinite(duration) || duration <= 0.25) {
    return representativeFrameOffsets(duration, MIN_VIDEO_KEY_FRAMES);
  }
  return Array.from({ length: targetCount }, (_, index) => {
    const fraction = 0.04 + ((0.92 * index) / Math.max(1, targetCount - 1));
    return Math.min(Math.max(0.05, duration * fraction), Math.max(0.05, duration - 0.05));
  });
}

function hammingDistance(left = '', right = '') {
  if (!left || !right || left.length !== right.length) return 1;
  let distance = 0;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) distance += 1;
  }
  return distance / left.length;
}

function selectDistinctFrameCandidates(candidates = [], count = MIN_VIDEO_KEY_FRAMES, minimumDistance = MIN_FRAME_HASH_DISTANCE) {
  const pool = candidates
    .filter((candidate) => candidate?.hash && Number.isFinite(Number(candidate.quality)))
    .sort((left, right) => Number(right.quality) - Number(left.quality));
  if (!pool.length || count <= 0) return [];
  const selected = [pool.shift()];
  while (selected.length < count && pool.length) {
    let bestIndex = -1;
    let bestDistance = -1;
    let bestQuality = -1;
    for (let index = 0; index < pool.length; index += 1) {
      const candidate = pool[index];
      const nearestDistance = Math.min(...selected.map((item) => hammingDistance(candidate.hash, item.hash)));
      if (nearestDistance > bestDistance || (nearestDistance === bestDistance && candidate.quality > bestQuality)) {
        bestIndex = index;
        bestDistance = nearestDistance;
        bestQuality = candidate.quality;
      }
    }
    if (bestIndex < 0 || bestDistance < minimumDistance) break;
    selected.push(pool.splice(bestIndex, 1)[0]);
  }
  return selected.sort((left, right) => Number(left.timestampSeconds) - Number(right.timestampSeconds));
}

async function frameCandidateMetrics(stillPath) {
  const pipeline = sharp(stillPath).rotate();
  const [stats, hashData] = await Promise.all([
    pipeline.clone().stats(),
    pipeline.clone()
      .resize(FRAME_HASH_SIZE, FRAME_HASH_SIZE, { fit: 'fill' })
      .greyscale()
      .raw()
      .toBuffer()
  ]);
  const pixels = [...hashData];
  const mean = pixels.reduce((total, value) => total + value, 0) / Math.max(1, pixels.length);
  return {
    hash: pixels.map((value) => value >= mean ? '1' : '0').join(''),
    quality: (Number(stats.sharpness || 0) * 4) + Number(stats.entropy || 0),
    sharpness: Number(stats.sharpness || 0),
    entropy: Number(stats.entropy || 0)
  };
}

async function normalizeSelectedFrame(inputPath, outputPath) {
  await sharp(inputPath)
    .rotate()
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .sharpen({ sigma: 0.7, m1: 0.8, m2: 1.6 })
    .jpeg({ quality: 90, chromaSubsampling: '4:4:4', mozjpeg: true })
    .toFile(outputPath);
  const stat = await fsp.stat(outputPath);
  if (!stat.size) throw new Error('image normalization produced an empty key frame');
  return stat.size;
}

async function extractStillAt(videoPath, stillPath, seconds, { deadline = 0, signal = null } = {}) {
  const ffmpeg = String(process.env.FFMPEG_PATH || 'ffmpeg').trim() || 'ffmpeg';
  // Checked with no await between it and the spawn, so nothing can start after
  // the time budget has killed the running ffmpeg.
  checkDeadline(deadline, signal);
  await execFileAsync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-i', videoPath,
    '-ss', Number(seconds || 0).toFixed(3),
    '-frames:v', '1',
    '-vf', "scale='min(1280,iw)':-2",
    '-q:v', '3',
    stillPath
  ]);
  const stat = await fsp.stat(stillPath).catch(() => null);
  if (!stat) throw new Error(`ffmpeg produced no key frame at ${Number(seconds || 0).toFixed(3)}s`);
  if (!stat.size) throw new Error('ffmpeg produced an empty key frame');
  return stat.size;
}

async function extractStillWithFallback(videoPath, stillPath, requestedSeconds, { budget = null, deadline = 0, signal = null } = {}) {
  const requested = Math.max(0, Number(requestedSeconds || 0));
  const attempts = fallbackFrameOffsets(requested);
  let lastError = null;
  for (const seconds of attempts) {
    checkDeadline(deadline, signal);
    // budget: { left } decoding spawns for this video, shared across frames.
    if (budget) {
      if (budget.left <= 0) throw lastError || new Error('frame decode budget for this video is used up');
      budget.left -= 1;
    }
    await fsp.rm(stillPath, { force: true }).catch(() => {});
    try {
      await extractStillAt(videoPath, stillPath, seconds, { deadline, signal });
      return seconds;
    } catch (error) {
      if (error?.code === 'VIDEO_STILL_TIME_BUDGET') throw error;
      lastError = error;
    }
  }
  throw lastError || new Error('ffmpeg could not produce a key frame');
}

function fallbackFrameOffsets(requestedSeconds) {
  const requested = Math.max(0, Number(requestedSeconds || 0));
  return [...new Set([
    requested,
    requested * 0.75,
    requested * 0.5,
    requested * 0.25,
    0.1,
    0
  ].map((value) => Number(value.toFixed(3))))];
}

function keyFramesNeeded(property = {}, { replaceExisting = false } = {}) {
  if (replaceExisting) return MIN_VIDEO_KEY_FRAMES;
  return Math.max(0, MIN_VIDEO_KEY_FRAMES - Number(property.video_still_count || 0));
}

/**
 * Options used by the in-process scheduler to keep a repair small:
 *   frameCandidates  decoding spawns allowed per video (default FRAME_CANDIDATE_COUNT)
 *   maxVideos        videos looked at per property (default MAX_VIDEOS_PER_PROPERTY)
 *   deadline         epoch ms; past it the repair stops, kills its ffmpeg and
 *                    throws code VIDEO_STILL_TIME_BUDGET
 *   signal           AbortSignal for the downloads
 */
async function makeAndUploadStills(property, {
  replaceExisting = false,
  frameCandidates = FRAME_CANDIDATE_COUNT,
  maxVideos = MAX_VIDEOS_PER_PROPERTY,
  deadline = 0,
  signal = null,
  framesNeeded = null
} = {}) {
  const urls = extractVideoUrls(property.extra_fields).slice(0, Math.max(1, maxVideos));
  const perVideoBudget = Math.max(1, Number(frameCandidates) || FRAME_CANDIDATE_COUNT);
  if (!urls.length) throw new Error('no valid HTTPS video URL');
  const required = framesNeeded == null
    ? keyFramesNeeded(property, { replaceExisting })
    : Math.max(0, Number(framesNeeded) || 0);
  if (!required) return [];
  const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), `makaug-video-still-${property.id}-`));
  const uploaded = [];
  const candidates = [];
  try {
    for (let index = 0; index < urls.length; index += 1) {
      const videoPath = path.join(tempDir, `video-${index + 1}.bin`);
      try {
        checkDeadline(deadline, signal);
        await downloadVideo(urls[index], videoPath, fetch, { signal });
        checkDeadline(deadline, signal);
        const duration = await videoDurationSeconds(videoPath);
        const perVideoCandidates = Math.min(perVideoBudget, Math.max(MIN_VIDEO_KEY_FRAMES, Math.ceil(perVideoBudget / urls.length)));
        const offsets = candidateFrameOffsets(duration, perVideoCandidates).slice(0, perVideoBudget);
        const budget = { left: perVideoBudget };
        for (let frameIndex = 0; frameIndex < offsets.length && budget.left > 0; frameIndex += 1) {
          checkDeadline(deadline, signal);
          const stillPath = path.join(tempDir, `candidate-${index + 1}-${frameIndex + 1}.jpg`);
          const actualTimestampSeconds = await extractStillWithFallback(videoPath, stillPath, offsets[frameIndex], { budget, deadline, signal });
          const metrics = await frameCandidateMetrics(stillPath);
          candidates.push({
            path: stillPath,
            ...metrics,
            sourceVideoUrl: urls[index],
            sourceVideoIndex: index,
            timestampSeconds: actualTimestampSeconds
          });
        }
      } catch (error) {
        if (error?.code === 'VIDEO_STILL_TIME_BUDGET' || signal?.aborted) throw error.code ? error : new TimeBudgetExceeded();
        process.stderr.write(`WARN ${property.id} video ${index + 1}: ${error.message || error}\n`);
      }
    }

    checkDeadline(deadline, signal);
    const selected = selectDistinctFrameCandidates(candidates, required);
    if (!selected.length) throw new Error('no clear, visually distinct frame could be extracted');
    for (let index = 0; index < selected.length; index += 1) {
      const normalizedPath = path.join(tempDir, `selected-${index + 1}.jpg`);
      await normalizeSelectedFrame(selected[index].path, normalizedPath);
      const bytes = await fsp.readFile(normalizedPath);
      const stored = await uploadBufferToS3({
        bytes,
        mimeType: 'image/jpeg',
        key: `whatsapp-employee-intake/video-key-frame/${property.id}/${Date.now()}-${crypto.randomUUID()}.jpg`
      });
      if (!stored.publicUrl) throw new Error('S3_PUBLIC_BASE_URL is required for review media');
      uploaded.push({
        url: stored.publicUrl,
        sha256: stored.sha256,
        sourceVideoUrl: selected[index].sourceVideoUrl,
        sourceVideoIndex: selected[index].sourceVideoIndex,
        timestampSeconds: selected[index].timestampSeconds,
        sharpness: selected[index].sharpness,
        entropy: selected[index].entropy,
        bytes: stored.bytes
      });
    }
  } catch (error) {
    if (error?.code === 'VIDEO_STILL_TIME_BUDGET') killLiveChildren();
    throw error;
  } finally {
    await fsp.rm(tempDir, { recursive: true, force: true });
  }
  if (!uploaded.length) throw new Error('generated no usable video key frames');
  return uploaded;
}

// One frame at a staff-chosen time. The storage key is the picture's sha256,
// so asking for the same frame again does not create a second object.
async function uploadStillAtTimestamp(property, videoUrl, timestampSeconds, {
  deadline = 0,
  signal = null,
  fetchImpl = fetch
} = {}) {
  const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), `makaug-video-frame-${property.id}-`));
  try {
    checkDeadline(deadline, signal);
    const videoPath = path.join(tempDir, 'video.bin');
    await downloadVideo(videoUrl, videoPath, fetchImpl, { signal });
    checkDeadline(deadline, signal);
    const stillPath = path.join(tempDir, 'frame.jpg');
    const actualTimestampSeconds = await extractStillWithFallback(videoPath, stillPath, timestampSeconds, { deadline, signal });
    const normalizedPath = path.join(tempDir, 'normalized.jpg');
    await normalizeSelectedFrame(stillPath, normalizedPath);
    const bytes = await fsp.readFile(normalizedPath);
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    const stored = await uploadBufferToS3({
      bytes,
      mimeType: 'image/jpeg',
      key: `staff-video-cover/frame/${property.id}/${sha256}.jpg`
    });
    if (!stored.publicUrl) throw new Error('S3_PUBLIC_BASE_URL is required for review media');
    return [{
      url: stored.publicUrl,
      sha256: stored.sha256 || sha256,
      sourceVideoUrl: videoUrl,
      sourceVideoIndex: 0,
      timestampSeconds: actualTimestampSeconds,
      sharpness: 0,
      entropy: 0,
      bytes: stored.bytes || bytes.length
    }];
  } finally {
    await fsp.rm(tempDir, { recursive: true, force: true });
  }
}

async function attachStills(propertyId, uploaded, {
  replaceExisting = false,
  reopenApproved = false,
  quarantinePrimary = false,
  // C1 staff "Make a cover from the video": add the stills only. The listing's
  // description and video fields are left exactly as staff saved them.
  keepListingText = false,
  // A live listing stays approved/published. The new still becomes the cover.
  // reopenApproved is a different path: it sends an approved row back to review.
  coverLiveListing = false,
  // Staff asked for this picture to be the cover, including on a pending listing.
  setAsCover = false,
  // Automatic live repairs may only fill an empty gallery, checked under lock.
  onlyIfNoImages = false,
  actorId = 'whatsapp-video-still-backfill'
} = {}) {
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const locked = await client.query(
      `SELECT id, status, listing_type, description, district, area, price, lister_name, extra_fields
         FROM properties
        WHERE id = $1
        FOR UPDATE`,
      [propertyId]
    );
    const property = locked.rows[0];
    const allowedStatuses = coverLiveListing
      ? ['pending', 'approved', 'live', 'published']
      : (reopenApproved ? ['pending', 'approved'] : ['pending']);
    if (!property || !allowedStatuses.includes(property.status)) {
      await client.query('ROLLBACK');
      return { attached: 0, skipped: 'status_changed' };
    }
    if (onlyIfNoImages) {
      const currentImages = await client.query(
        'SELECT 1 FROM property_images WHERE property_id = $1 LIMIT 1',
        [propertyId]
      );
      if (currentImages.rows.length) {
        await client.query('ROLLBACK');
        return { attached: 0, skipped: 'already_has_images' };
      }
    }
    const existing = await client.query(
      `SELECT COUNT(*) FILTER (
                WHERE COALESCE(slot_key, '') LIKE 'video_%'
                   OR COALESCE(room_label, '') ILIKE '%video%'
              )::int AS video_count,
              COALESCE(MAX(sort_order), -1)::int AS max_sort_order,
              (ARRAY_AGG(url ORDER BY is_primary DESC, sort_order ASC, created_at ASC))[1] AS primary_url
         FROM property_images
        WHERE property_id = $1`,
      [propertyId]
    );
    const existingVideoCountBeforeRepair = Number(existing.rows[0]?.video_count || 0);
    const quarantinedPrimaryUrl = quarantinePrimary ? String(existing.rows[0]?.primary_url || '').trim() : '';
    if (quarantinePrimary && quarantinedPrimaryUrl) {
      await client.query(
        `DELETE FROM property_images
          WHERE property_id = $1
            AND url = $2`,
        [propertyId, quarantinedPrimaryUrl]
      );
    }
    if (replaceExisting) {
      await client.query(
        `DELETE FROM property_images
          WHERE property_id = $1
            AND (COALESCE(slot_key, '') LIKE 'video_%'
              OR COALESCE(room_label, '') ILIKE '%video%')`,
        [propertyId]
      );
      await client.query(
        `UPDATE property_images
            SET is_primary = FALSE,
                sort_order = sort_order + $2
          WHERE property_id = $1`,
        [propertyId, MIN_VIDEO_KEY_FRAMES]
      );
    }
    const existingVideoCount = replaceExisting ? 0 : existingVideoCountBeforeRepair;
    const required = Math.max(0, MIN_VIDEO_KEY_FRAMES - existingVideoCount);
    let selectedUploads = uploaded.slice(0, required);
    // A cover is one picture, even when the listing already has five frames.
    if ((coverLiveListing || setAsCover) && !selectedUploads.length && uploaded.length) selectedUploads = uploaded.slice(0, 1);
    const imageRows = await client.query(
      `SELECT id, url, is_primary, slot_key
         FROM property_images
        WHERE property_id = $1`,
      [propertyId]
    );
    const knownStillHashes = new Map();
    const recordedSources = Array.isArray(property.extra_fields?.video_still_sources) ? property.extra_fields.video_still_sources : [];
    for (const source of recordedSources) {
      const hash = String(source?.sha256 || '').trim();
      const url = String(source?.still_url || '').trim();
      if (!hash || !url) continue;
      const row = imageRows.rows.find((item) => item.url === url);
      if (row) knownStillHashes.set(hash, row);
    }
    const freshUploads = [];
    const reusedRows = [];
    for (const upload of selectedUploads) {
      const hash = String(upload?.sha256 || '').trim();
      const sameUrl = imageRows.rows.find((item) => item.url === upload.url);
      const sameHash = hash ? knownStillHashes.get(hash) : null;
      if (sameUrl || sameHash) reusedRows.push(sameUrl || sameHash);
      else freshUploads.push(upload);
    }
    // A second run of the same still must not insert another gallery row.
    selectedUploads = freshUploads;
    const coverPrimary = coverLiveListing || setAsCover;
    const cleanCaption = cleanEmployeePropertyCaption(property.extra_fields?.source_caption || property.description || '');
    const publicDescription = keepListingText ? property.description : buildEmployeePublicDescription({
      caption: property.extra_fields?.source_caption || property.description || '',
      facts: {
        listingType: property.listing_type,
        price: property.price,
        priceMetadata: {
          price_original_currency: property.extra_fields?.price_original_currency || property.extra_fields?.price_currency || 'UGX',
          price_original: property.extra_fields?.price_original || property.price
        },
        locationPatch: { area: property.area, district: property.district }
      },
      listerName: property.lister_name,
      rewrittenCaption: property.extra_fields?.source_caption_rewritten || null,
      videoCount: extractVideoUrls(property.extra_fields).length,
      keyFrameCount: existingVideoCount + selectedUploads.length
    });
    if (!selectedUploads.length && publicDescription === property.description && !(coverPrimary && reusedRows.length)) {
      await client.query('ROLLBACK');
      return { attached: 0, reused: reusedRows.length, skipped: reusedRows.length ? 'duplicate_stills' : 'already_has_five_key_frames_and_clean_description' };
    }

    const firstSortOrder = replaceExisting ? 0 : Number(existing.rows[0]?.max_sort_order ?? -1) + 1;
    if (coverPrimary && (selectedUploads.length || reusedRows.length)) {
      await client.query(
        `UPDATE property_images SET is_primary = FALSE WHERE property_id = $1`,
        [propertyId]
      );
    }
    for (let index = 0; index < selectedUploads.length; index += 1) {
      const keyFrameNumber = existingVideoCount + index + 1;
      await client.query(
        `INSERT INTO property_images (property_id, url, is_primary, sort_order, slot_key, room_label)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          propertyId,
          selectedUploads[index].url,
          coverPrimary ? index === 0 : (replaceExisting ? index === 0 : firstSortOrder + index === 0),
          firstSortOrder + index,
          `video_key_frame_${keyFrameNumber}`,
          `Distinct video key image ${keyFrameNumber} of ${existingVideoCount + selectedUploads.length}`
        ]
      );
    }
    if (coverPrimary && !selectedUploads.length && reusedRows[0]?.id) {
      await client.query(
        `UPDATE property_images SET is_primary = TRUE WHERE id = $1 AND property_id = $2`,
        [reusedRows[0].id, propertyId]
      );
    }

    const currentExtra = property.extra_fields && typeof property.extra_fields === 'object'
      ? property.extra_fields
      : {};
    const hashes = Array.isArray(currentExtra.media_sha256) ? currentExtra.media_sha256 : [];
    const textExtra = keepListingText ? {} : {
      source_caption_display: cleanCaption.slice(0, 2000),
      video_url: extractVideoUrls(property.extra_fields)[0] || null,
      video_urls: extractVideoUrls(property.extra_fields),
      video_tours: extractVideoUrls(property.extra_fields).map((url, index) => ({
        url,
        label: `WhatsApp property video ${index + 1}`,
        sort_order: index
      })),
      video_count: extractVideoUrls(property.extra_fields).length
    };
    const finalImages = await client.query(
      `SELECT COUNT(*) FILTER (WHERE url ~* '^https?://')::int AS public_count,
              (ARRAY_AGG(url ORDER BY is_primary DESC, sort_order ASC, created_at ASC) FILTER (WHERE url ~* '^https?://'))[1] AS primary_url
         FROM property_images
        WHERE property_id = $1`,
      [propertyId]
    );
    const finalPrimaryUrl = String(finalImages.rows[0]?.primary_url || '').trim() || null;
    const finalPublicCount = Number(finalImages.rows[0]?.public_count || 0);
    const nextExtra = {
      ...textExtra,
      ...(finalPrimaryUrl ? { primary_image_url: finalPrimaryUrl, public_image_count: finalPublicCount } : {}),
      video_still_urls: [...new Set([
        ...(Array.isArray(currentExtra.video_still_urls) ? currentExtra.video_still_urls : []),
        ...selectedUploads.map((item) => item.url)
      ])],
      video_still_backfilled_at: new Date().toISOString(),
      video_still_backfill_marker: BACKFILL_MARKER,
      video_frame_selection_policy: 'perceptual_hash_distance_and_sharpness_v1',
      video_frame_minimum_hash_distance: MIN_FRAME_HASH_DISTANCE,
      video_frame_quality: selectedUploads.map((item, index) => ({
        frame: existingVideoCount + index + 1,
        timestamp_seconds: Number(item.timestampSeconds || 0),
        sharpness: Number(Number(item.sharpness || 0).toFixed(4)),
        entropy: Number(Number(item.entropy || 0).toFixed(4)),
        source_video_url: item.sourceVideoUrl || null,
        still_url: item.url
      })),
      video_still_sources: [
        ...(Array.isArray(currentExtra.video_still_sources) ? currentExtra.video_still_sources : []),
        ...selectedUploads.map((item) => ({
          still_url: item.url,
          source_video_url: item.sourceVideoUrl || null,
          sha256: item.sha256 || null,
          timestamp_seconds: Number(item.timestampSeconds || 0)
        }))
      ],
      video_key_frame_count: existingVideoCount + selectedUploads.length,
      media_count: Number(currentExtra.media_count || 0) + selectedUploads.length,
      media_sha256: [...new Set([...hashes, ...selectedUploads.map((item) => item.sha256).filter(Boolean)])],
      source_evidence_urls: [...new Set([
        ...(Array.isArray(currentExtra.source_evidence_urls) ? currentExtra.source_evidence_urls : []),
        ...(quarantinedPrimaryUrl ? [quarantinedPrimaryUrl] : [])
      ])],
      ...(keepListingText ? {} : {
        media_quality_blockers: [],
        media_validation_status: selectedUploads.length ? 'passed_repair_image_gate' : 'blocked_no_usable_property_image'
      }),
      ...(coverLiveListing ? {} : {
        review_only: true,
        auto_publish: false
      })
    };
    await client.query(
      `UPDATE properties
          SET description = $3,
              status = CASE WHEN $4::boolean THEN 'pending' ELSE status END,
              moderation_stage = CASE WHEN $4::boolean THEN 'submitted' ELSE moderation_stage END,
              moderation_reason = CASE WHEN $4::boolean THEN 'Media repaired; manual re-review required' ELSE moderation_reason END,
              reviewed_at = CASE WHEN $4::boolean THEN NULL ELSE reviewed_at END,
              approved_at = CASE WHEN $4::boolean THEN NULL ELSE approved_at END,
              extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $2::jsonb,
              updated_at = NOW()
        WHERE id = $1 AND status = ANY($5::text[])`,
      [propertyId, JSON.stringify(nextExtra), publicDescription, reopenApproved, allowedStatuses]
    );
    await client.query(
      `INSERT INTO property_moderation_events
        (property_id, actor_id, action, status_from, status_to, reason, notes, delivery)
       VALUES ($1, $7, $8, $5, $6, $2, $3, $4::jsonb)`,
      [
        propertyId,
        keepListingText
          ? 'Staff made a cover from the listing\'s own video.'
          : 'Prepared five representative key images and retained the playable WhatsApp property video.',
        coverLiveListing
          ? `${selectedUploads.length} still(s) from the listing's own video attached as the cover. Description unchanged. Status stayed ${property.status}.`
          : keepListingText
            ? `${selectedUploads.length} still(s) from the listing's own video attached, uncropped. Description unchanged. Listing remained in staff review.`
            : `${selectedUploads.length} key image(s) attached and the public description was cleaned. Listing remained in staff review.`,
        JSON.stringify({
          marker: BACKFILL_MARKER,
          stills_attached: selectedUploads.length,
          total_video_key_frames: existingVideoCount + selectedUploads.length,
          source_videos: selectedUploads.map((item) => item.sourceVideoUrl),
          frame_timestamps_seconds: selectedUploads.map((item) => Number(item.timestampSeconds || 0)),
          frame_sharpness: selectedUploads.map((item) => Number(Number(item.sharpness || 0).toFixed(4))),
          visually_distinct: true,
          replaced_existing_video_frames: replaceExisting,
          quarantined_primary_screenshot: Boolean(quarantinedPrimaryUrl),
          description_cleaned: publicDescription !== property.description,
          auto_publish: false
        }),
        property.status,
        coverLiveListing ? property.status : 'pending',
        String(actorId || 'whatsapp-video-still-backfill'),
        keepListingText ? 'staff_video_cover_made' : 'whatsapp_video_still_backfilled'
      ]
    );
    await client.query('COMMIT');
    return {
      attached: selectedUploads.length,
      reused: reusedRows.length,
      totalVideoKeyFrames: existingVideoCount + selectedUploads.length,
      descriptionCleaned: publicDescription !== property.description
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function quarantineWhatsappVideoScreenshots(property, { allowLegacySource = false } = {}) {
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const locked = await client.query(
      `SELECT id, status, source, listing_type, description, district, area, price, lister_name, extra_fields
         FROM properties
        WHERE id = $1
        FOR UPDATE`,
      [property.id]
    );
    const current = locked.rows[0];
    if (!current || current.status !== 'pending') {
      await client.query('ROLLBACK');
      return { attached: 0, skipped: 'not_pending' };
    }
    if (current.source !== 'whatsapp_employee_intake' && !allowLegacySource) {
      await client.query('ROLLBACK');
      return { attached: 0, skipped: 'legacy_source_requires_explicit_flag' };
    }
    const cleanCaption = cleanEmployeePropertyCaption(current.extra_fields?.source_caption || current.description || '');
    const publicDescription = buildEmployeePublicDescription({
      caption: current.extra_fields?.source_caption || current.description || '',
      facts: {
        listingType: current.listing_type,
        price: current.price,
        priceMetadata: {
          price_original_currency: current.extra_fields?.price_original_currency || current.extra_fields?.price_currency || 'UGX',
          price_original: current.extra_fields?.price_original || current.price
        },
        locationPatch: { area: current.area, district: current.district }
      },
      listerName: current.lister_name,
      rewrittenCaption: current.extra_fields?.source_caption_rewritten || null,
      videoCount: 0,
      keyFrameCount: 0
    });
    const previousImages = await client.query(
      `SELECT url, slot_key, room_label
         FROM property_images
        WHERE property_id = $1
        ORDER BY is_primary DESC, sort_order ASC, created_at ASC`,
      [property.id]
    );
    const sourceEvidenceUrls = [...new Set([
      ...(Array.isArray(current.extra_fields?.source_evidence_urls) ? current.extra_fields.source_evidence_urls : []),
      ...previousImages.rows.map((item) => String(item.url || '').trim()).filter(Boolean)
    ])];
    const previousQualityBlockers = Array.isArray(current.extra_fields?.media_quality_blockers)
      ? current.extra_fields.media_quality_blockers
      : [];
    const quarantineBlockers = previousImages.rows.map((item) => ({
      url: String(item.url || '').trim(),
      capture_source: 'legacy_whatsapp_video_screenshot',
      previous_slot_key: item.slot_key || null,
      previous_room_label: item.room_label || null,
      verdict: 'source_evidence_only',
      reason: 'whatsapp_video_screenshot_not_public_media'
    }));
    await client.query('DELETE FROM property_images WHERE property_id = $1', [property.id]);
    await client.query(
      `UPDATE properties
          SET description = $2,
              moderation_stage = 'submitted',
              moderation_reason = 'Original WhatsApp video recovery required; do not approve',
              extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $3::jsonb,
              updated_at = NOW()
        WHERE id = $1 AND status = 'pending'`,
      [property.id, publicDescription, JSON.stringify({
        source_caption_display: cleanCaption.slice(0, 2000),
        review_only: true,
        auto_publish: false,
        media_repair_marker: ORIGINAL_MEDIA_ONLY_MARKER,
        media_repair_mode: 'original_whatsapp_video_recovery',
        source_evidence_urls: sourceEvidenceUrls,
        media_quality_blockers: [...previousQualityBlockers, ...quarantineBlockers],
        media_validation_status: 'blocked_original_video_recovery_required',
        video_url: null,
        video_urls: [],
        video_tours: [],
        video_count: 0,
        video_key_frame_count: 0,
        video_recovery_required: true,
        video_recovery_reason: 'legacy_whatsapp_video_screenshot_quarantined',
        video_recovery_requested_at: new Date().toISOString(),
        media_quarantined_at: new Date().toISOString()
      })]
    );
    await client.query(
      `INSERT INTO property_moderation_events
        (property_id, actor_id, action, status_from, status_to, reason, notes, delivery)
       VALUES ($1, 'whatsapp-video-still-backfill', 'whatsapp_video_screenshot_quarantined',
               'pending', 'pending', $2, $3, $4::jsonb)`,
      [
        property.id,
        'Removed WhatsApp video screenshots from the review gallery and queued original-video recovery.',
        `${previousImages.rows.length} screenshot-derived gallery image(s) were retained as source evidence only. The listing remains pending and must not be approved until the original video and clean key frames are attached.`,
        JSON.stringify({
          marker: ORIGINAL_MEDIA_ONLY_MARKER,
          quarantined_gallery_urls: previousImages.rows.map((item) => item.url).filter(Boolean),
          video_recovery_required: true,
          original_source: current.source || null,
          legacy_source_allowed: current.source !== 'whatsapp_employee_intake',
          auto_publish: false
        })
      ]
    );
    await client.query('COMMIT');
    return {
      attached: 0,
      quarantined: previousImages.rows.length,
      queuedForVideoRecovery: true,
      mode: 'original_video_recovery_required',
      descriptionCleaned: publicDescription !== current.description
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function reopenPropertyForMediaReview(property) {
  if (!property || property.status !== 'approved') return { reopened: false, status: property?.status || null };
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE properties
          SET status = 'pending',
              moderation_stage = 'submitted',
              moderation_reason = 'Media repair required; manual re-review required',
              moderation_notes = 'Removed from public inventory while clearer, visually distinct property media is prepared.',
              reviewed_at = NULL,
              approved_at = NULL,
              updated_at = NOW(),
              extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $2::jsonb
        WHERE id = $1 AND status = 'approved'
        RETURNING id, status`,
      [property.id, JSON.stringify({
        review_only: true,
        auto_publish: false,
        media_repair_requested_at: new Date().toISOString(),
        media_repair_marker: BACKFILL_MARKER
      })]
    );
    if (!result.rows[0]) {
      await client.query('ROLLBACK');
      return { reopened: false, status: 'status_changed' };
    }
    await client.query(
      `INSERT INTO property_moderation_events
        (property_id, actor_id, action, status_from, status_to, reason, notes, delivery)
       VALUES ($1, 'whatsapp-video-still-backfill', 'media_repair_reopened',
               'approved', 'pending', $2, $3, $4::jsonb)`,
      [
        property.id,
        'Media clarity or duplicate-frame issue requires staff re-review.',
        'Listing removed from public inventory before media repair. It must be manually approved again.',
        JSON.stringify({ marker: BACKFILL_MARKER, auto_publish: false })
      ]
    );
    await client.query('COMMIT');
    property.status = 'pending';
    return { reopened: true, status: 'pending' };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  const options = parseArgs();
  if (options.apply && !options.propertyIds.length) {
    throw new Error('--apply requires one or more explicit --property-id values from a reviewed dry-run manifest');
  }
  const selection = selectionQueryFor(options);
  const result = await db.query(selection.text, selection.values);
  const selected = result.rows;
  process.stdout.write(`${JSON.stringify({
    marker: BACKFILL_MARKER,
    originalMediaOnlyMarker: ORIGINAL_MEDIA_ONLY_MARKER,
    mode: options.apply ? 'apply' : 'dry-run',
    selected: selected.length,
    properties: selected.map((row) => ({
      id: row.id,
      source: row.source,
      videos: extractVideoUrls(row.extra_fields).length,
      existingVideoKeyFrames: Number(row.video_still_count || 0),
      keyFramesNeeded: keyFramesNeeded(row, options),
      willReopenForReview: options.reopenApproved && row.status === 'approved',
      replaceExisting: options.replaceExisting,
      quarantinePrimary: options.quarantinePrimary,
      action: extractVideoUrls(row.extra_fields).length
        ? 'extract_distinct_key_frames_from_playable_video'
        : 'quarantine_screenshots_and_request_original_video',
      quarantineVideoScreenshots: options.quarantineVideoScreenshots,
      allowLegacySource: options.allowLegacySource
    }))
  }, null, 2)}\n`);
  if (!options.apply) return;

  const summary = {
    selected: selected.length,
    reopenedForReview: 0,
    repaired: 0,
    stillsAttached: 0,
    screenshotsQuarantined: 0,
    queuedForVideoRecovery: 0,
    skipped: 0,
    failed: 0,
    errors: []
  };
  for (const property of selected) {
    try {
      if (options.reopenApproved) {
        const reopening = await reopenPropertyForMediaReview(property);
        if (reopening.reopened) summary.reopenedForReview += 1;
      }
      let attached;
      if (extractVideoUrls(property.extra_fields).length) {
        const uploaded = await makeAndUploadStills(property, options);
        attached = await attachStills(property.id, uploaded, options);
      } else {
        if (!options.quarantineVideoScreenshots) {
          throw new Error('property has no playable video; pass --quarantine-video-screenshots after reviewing the exact dry-run manifest');
        }
        attached = await quarantineWhatsappVideoScreenshots(property, {
          allowLegacySource: options.allowLegacySource
        });
      }
      summary.screenshotsQuarantined += Number(attached.quarantined || 0);
      if (attached.queuedForVideoRecovery) summary.queuedForVideoRecovery += 1;
      if (attached.attached || attached.descriptionCleaned || attached.queuedForVideoRecovery) {
        summary.repaired += 1;
        summary.stillsAttached += attached.attached;
      } else {
        summary.skipped += 1;
      }
      process.stdout.write(`${JSON.stringify({ propertyId: property.id, ...attached })}\n`);
    } catch (error) {
      summary.failed += 1;
      summary.errors.push({ propertyId: property.id, error: error.message || String(error) });
      process.stderr.write(`ERROR ${property.id}: ${error.message || error}\n`);
    }
  }
  process.stdout.write(`${JSON.stringify({ marker: BACKFILL_MARKER, summary }, null, 2)}\n`);
  if (summary.failed) process.exitCode = 1;
}

if (require.main === module) {
  main()
    .catch((error) => {
      process.stderr.write(`${error.stack || error.message || error}\n`);
      process.exitCode = 1;
    })
    .finally(() => db.pool.end());
}

module.exports = {
  FRAME_CANDIDATE_COUNT,
  MAX_DOWNLOAD_BYTES,
  TimeBudgetExceeded,
  killLiveChildren,
  lowPriorityCommand,
  makeAndUploadStills,
  uploadStillAtTimestamp,
  attachStills,
  videoDurationSeconds,
  BACKFILL_MARKER,
  ORIGINAL_MEDIA_ONLY_MARKER,
  MIN_VIDEO_KEY_FRAMES,
  SELECTION_SQL,
  extractVideoUrls,
  extractStillAt,
  extractStillWithFallback,
  frameCandidateMetrics,
  fallbackFrameOffsets,
  keyFramesNeeded,
  candidateFrameOffsets,
  hammingDistance,
  selectDistinctFrameCandidates,
  representativeFrameOffsets,
  selectionSqlFor,
  selectionQueryFor,
  parseArgs
};
