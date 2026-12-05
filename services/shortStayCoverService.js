'use strict';

// A cover picture for short stays that have none.
//
// Same rule Arthur set for rentals on 28 Nov 2026 (services/tiktokCoverService.js):
// a TikTok post's cover comes from TikTok's free public page and we keep OUR OWN
// copy on our media host, because TikTok's own links expire within days. A stay
// whose own video is already on our media host (a staff WhatsApp intake) gets one
// frame from that video instead. Nothing else about the stay changes: not its
// stage, price, text or approval checks. A stay that already has any photo row is
// never touched. The row added is captioned COVER_CAPTION, so removing it undoes
// the job (see scripts/rollback-short-stay-covers.sql).
//
// When it runs: services/tiktokCoverScheduler.js, right after the rental covers.

const { findTikTokCoverSource, saveCoverCopy, isTikTokVideoUrl, tiktokVideoId } = require('./tiktokCoverService');
const { isOurMediaHostUrl } = require('../utils/staffSourceMedia');

const COVER_CAPTION = 'Cover saved from the post';
const MAX_ATTEMPTS = Math.max(1, parseInt(process.env.TIKTOK_COVER_MAX_ATTEMPTS || '3', 10) || 3);
const BACKOFF_INTERVALS = ['30 minutes', '2 hours', '12 hours'];
const LIVE_OR_WAITING = ['submitted', 'staff_review', 'changes_requested', 'king_review', 'approved'];

function asObject(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try { return asObject(JSON.parse(value)); } catch (_) { return {}; }
  }
  return {};
}

function tiktokUrlFor(extraFields) {
  const extra = asObject(extraFields);
  return [extra.tiktok_url, extra.source_post_url, extra.canonical_source_url, extra.source_url, extra.video_url]
    .map((value) => String(value || '').trim())
    .find(isTikTokVideoUrl) || '';
}

function ownVideoUrlFor(extraFields) {
  const extra = asObject(extraFields);
  const list = Array.isArray(extra.video_urls) ? extra.video_urls : [];
  return list.map((value) => String(value || '').trim()).find((value) => /\.(mp4|mov|webm)(\?|$)/i.test(value) && isOurMediaHostUrl(value)) || '';
}

function backoffSql(alias = 'l') {
  return `CASE LEAST(GREATEST(COALESCE((${alias}.extra_fields->>'stay_cover_attempts')::int, 0), 1), ${BACKOFF_INTERVALS.length})
            ${BACKOFF_INTERVALS.map((interval, i) => `WHEN ${i + 1} THEN INTERVAL '${interval}'`).join(' ')}
          END`;
}

// Stays that wait for or have a public page, with no usable photo (none, or only
// an expired TikTok link: usable means a copy on our media host or a YouTube
// thumbnail), a TikTok link or a video of ours to take the cover from, and not
// given up on.
const USABLE_PHOTO_SQL = `m.url ~* '^https://(media\\.makaug\\.com|i\\.ytimg\\.com)/'`;

function selectionQuery() {
  return `
    SELECT l.id::text AS id, l.moderation_stage, l.extra_fields
      FROM st_listing l
     WHERE l.moderation_stage = ANY(ARRAY[${LIVE_OR_WAITING.map((stage) => `'${stage}'`).join(',')}])
       AND NOT EXISTS (SELECT 1 FROM st_listing_media m WHERE m.listing_id = l.id AND ${USABLE_PHOTO_SQL})
       AND (
         l.extra_fields::text ~* 'tiktok\\.com/@[^/"]+/video/[0-9]'
         OR l.extra_fields::text ~* 'media\\.makaug\\.com[^"]*\\.(mp4|mov|webm)'
       )
       AND COALESCE(l.extra_fields->>'stay_cover_status', '') NOT IN ('saved', 'unavailable')
       AND COALESCE((l.extra_fields->>'stay_cover_attempts')::int, 0) < ${MAX_ATTEMPTS}
       AND (
         l.extra_fields->>'stay_cover_attempted_at' IS NULL
         OR (l.extra_fields->>'stay_cover_attempted_at')::timestamptz < NOW() - ${backoffSql('l')}
       )
     ORDER BY (l.moderation_stage = 'approved') DESC, l.created_at DESC
     LIMIT $1`;
}

async function frameFromOwnVideo(stay, videoUrl, deps) {
  const backfill = deps.backfill || require('../scripts/backfill-whatsapp-video-stills');
  const uploaded = await backfill.uploadStillAtTimestamp({ id: `stay-${stay.id}` }, videoUrl, 2, { fetchImpl: deps.fetchImpl || fetch });
  return uploaded && uploaded[0] && uploaded[0].url ? { hostedUrl: uploaded[0].url, kind: 'own_video_frame', sourceUrl: videoUrl } : null;
}

async function insertCoverRow(db, stayId, { hostedUrl, kind, sourceUrl }) {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    // Lock the stay so two ticks can't both add a cover.
    await client.query('SELECT 1 FROM st_listing WHERE id = $1::uuid FOR UPDATE', [stayId]);
    const existing = await client.query(`SELECT 1 FROM st_listing_media m WHERE m.listing_id = $1::uuid AND ${USABLE_PHOTO_SQL} LIMIT 1`, [stayId]);
    if (existing.rows.length) {
      await client.query('COMMIT');
      return { saved: false, reason: 'already_has_photo' };
    }
    // An expired link stays on the stay but no longer leads.
    await client.query('UPDATE st_listing_media SET is_primary = FALSE WHERE listing_id = $1::uuid', [stayId]);
    await client.query(
      `INSERT INTO st_listing_media (listing_id, url, caption, is_primary, sort_order)
       VALUES ($1::uuid, $2, $3, TRUE, 0)`,
      [stayId, hostedUrl, COVER_CAPTION]
    );
    await client.query(
      `UPDATE st_listing
          SET extra_fields = (COALESCE(extra_fields, '{}'::jsonb) - 'stay_cover_error' - 'stay_cover_attempts')
              || jsonb_build_object(
                   'stay_cover_status', 'saved',
                   'stay_cover_url', $2::text,
                   'stay_cover_source', $3::text,
                   'stay_cover_source_url', $4::text,
                   'stay_cover_saved_at', NOW()::text)
        WHERE id = $1::uuid`,
      [stayId, hostedUrl, kind, sourceUrl]
    );
    await client.query('COMMIT');
    return { saved: true };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// One stay: find, download, save. Returns { status, ... }.
async function saveCoverForStay(db, stay, deps = {}) {
  const tiktokUrl = tiktokUrlFor(stay.extra_fields);
  let picked = null;
  if (tiktokUrl) {
    const found = await (deps.findSource || findTikTokCoverSource)(tiktokUrl, deps);
    if (found.coverUrl) {
      try {
        const hostedUrl = await saveCoverCopy(found.coverUrl, tiktokUrl, deps);
        picked = { hostedUrl, kind: `tiktok_${found.kind}`, sourceUrl: tiktokUrl };
      } catch (error) {
        return { status: 'failed', error: `cover_download_${String(error.status || error.code || error.name || 'error')}` };
      }
    } else if (found.unavailable) {
      return { status: 'unavailable', error: found.unavailable };
    } else {
      return { status: 'failed', error: found.errors[0] || 'no_cover_found' };
    }
  } else {
    const videoUrl = ownVideoUrlFor(stay.extra_fields);
    if (!videoUrl) return { status: 'failed', error: 'no_video_to_take_a_cover_from' };
    try {
      picked = await frameFromOwnVideo(stay, videoUrl, deps);
    } catch (error) {
      return { status: 'failed', error: `frame_${String(error.code || error.name || 'error')}`.slice(0, 80) };
    }
    if (!picked) return { status: 'failed', error: 'no_frame' };
  }
  const result = await insertCoverRow(db, stay.id, picked);
  return result.saved ? { status: 'saved', hostedUrl: picked.hostedUrl, kind: picked.kind } : { status: 'skipped', reason: result.reason };
}

async function writeOutcome(db, id, result) {
  if (result.status === 'saved' || result.status === 'skipped') return;
  await db.query(
    `UPDATE st_listing
        SET extra_fields = COALESCE(extra_fields, '{}'::jsonb) || jsonb_build_object(
              'stay_cover_status', $2::text,
              'stay_cover_error', $3::text,
              'stay_cover_attempted_at', NOW()::text,
              'stay_cover_attempts', COALESCE((extra_fields->>'stay_cover_attempts')::int, 0) + 1)
      WHERE id = $1::uuid`,
    [id, result.status === 'unavailable' ? 'unavailable' : 'failed', String(result.error || 'unknown').slice(0, 200)]
  );
}

module.exports = {
  COVER_CAPTION,
  MAX_ATTEMPTS,
  selectionQuery,
  saveCoverForStay,
  writeOutcome,
  tiktokUrlFor,
  ownVideoUrlFor,
  tiktokVideoId,
};
