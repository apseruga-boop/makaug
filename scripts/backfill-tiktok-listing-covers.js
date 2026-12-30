#!/usr/bin/env node
'use strict';

// Backfill real covers for live TikTok found-online listings that show only
// the grey "source evidence" card (30 Dec 2026).
//
//   node scripts/backfill-tiktok-listing-covers.js                 # dry run (default): reads only, probes TikTok, writes nothing
//   node scripts/backfill-tiktok-listing-covers.js --apply --run-id=<name>
//   node scripts/backfill-tiktok-listing-covers.js --rollback --run-id=<name>            # dry run of the rollback
//   node scripts/backfill-tiktok-listing-covers.js --rollback --run-id=<name> --confirm  # undo that run
//
// Options: --refs=57FBD3,18B97C (limit to these reference suffixes), --limit=N
//
// Apply saves our own copy of each video's cover on the media host as one new
// property_images row (slot video_still_tiktok_cover), the same way as the
// TikTok cover job. tiktok_cover_log records the row added and any rows it
// made non-primary. Each touched listing also gets extra_fields
// .tiktok_cover_backfill_run = <run-id>, so a rollback only undoes this run
// and never the older covers saved by the cover job. Listing status, text,
// price and existing pictures are never changed. Safe to repeat: a listing
// that already has a real hosted photo is skipped.

require('dotenv').config();

const db = require('../config/database');
const { realHostedPhotoExistsSql } = require('../utils/realListingPhoto');
const { findTikTokCoverSource, saveTikTokCoverForListing, tiktokVideoUrlFromExtra } = require('../services/tiktokCoverService');

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const value = (name) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : '';
};
const APPLY = has('--apply');
const ROLLBACK = has('--rollback');
const CONFIRM = has('--confirm');
const RUN_ID = value('run-id').trim();
const REFS = value('refs').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
const LIMIT = Math.max(0, parseInt(value('limit') || '0', 10) || 0);
const RUN_ID_RE = /^[a-z0-9][a-z0-9._-]{2,60}$/i;

function candidatesSql() {
  return `
    SELECT p.id::text AS id, p.inquiry_reference, p.status, p.extra_fields
      FROM properties p
     WHERE p.status = 'approved'
       AND COALESCE(p.is_found_online, false) = true
       AND lower(COALESCE(p.extra_fields->>'source_platform', '')) = 'tiktok'
       AND NOT ${realHostedPhotoExistsSql('p')}
       AND COALESCE(p.extra_fields->>'tiktok_cover_status', '') <> 'rolled_back'
     ORDER BY p.inquiry_reference`;
}

async function dryRun(rows) {
  const out = { would_get_cover: [], cannot: [] };
  for (const row of rows) {
    const videoUrl = tiktokVideoUrlFromExtra(row.extra_fields);
    if (!videoUrl) { out.cannot.push({ ref: row.inquiry_reference, reason: 'no_tiktok_video_url' }); continue; }
    const found = await findTikTokCoverSource(videoUrl);
    let ok = false;
    let why = found.unavailable || (found.errors || [])[0] || 'no_cover_found';
    if (found.coverUrl) {
      try {
        const resp = await fetch(found.coverUrl, { headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://www.tiktok.com/' } });
        const type = String(resp.headers.get('content-type') || '');
        ok = resp.ok && /^image\/(jpeg|png|webp)/.test(type);
        if (!ok) why = `cover_download_${resp.status}`;
      } catch (error) {
        why = `cover_download_${error.name || 'error'}`;
      }
    }
    if (ok) out.would_get_cover.push({ ref: row.inquiry_reference, kind: found.kind });
    else out.cannot.push({ ref: row.inquiry_reference, reason: why });
    await new Promise((r) => setTimeout(r, 400));
  }
  return out;
}

async function apply(rows) {
  const out = { saved: [], cannot: [] };
  for (const row of rows) {
    let result;
    try {
      result = await saveTikTokCoverForListing(db, row);
    } catch (error) {
      result = { status: 'failed', error: String(error?.message || error).slice(0, 160) };
    }
    if (result.status === 'saved') {
      await db.query(
        `UPDATE properties SET extra_fields = COALESCE(extra_fields, '{}'::jsonb) || jsonb_build_object('tiktok_cover_backfill_run', $2::text) WHERE id = $1::uuid`,
        [row.id, RUN_ID]
      );
      out.saved.push({ ref: row.inquiry_reference, kind: result.kind, url: result.hostedUrl });
    } else {
      out.cannot.push({ ref: row.inquiry_reference, reason: result.error || result.reason || result.status });
    }
    await new Promise((r) => setTimeout(r, 600));
  }
  return out;
}

async function rollback() {
  const logs = await db.query(
    `SELECT l.id, l.property_id::text AS property_id, p.inquiry_reference, l.image_id::text AS image_id, l.demoted_image_ids
       FROM tiktok_cover_log l JOIN properties p ON p.id = l.property_id
      WHERE l.rolled_back_at IS NULL AND p.extra_fields->>'tiktok_cover_backfill_run' = $1
      ORDER BY p.inquiry_reference`,
    [RUN_ID]
  );
  const rows = logs.rows || [];
  console.log(JSON.stringify({ mode: CONFIRM ? 'rollback' : 'rollback_dry_run', run_id: RUN_ID, listings: rows.map((r) => r.inquiry_reference) }, null, 1));
  if (!CONFIRM) return;
  for (const r of rows) {
    const client = await db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM property_images WHERE id = $1::uuid AND property_id = $2::uuid', [r.image_id, r.property_id]);
      if ((r.demoted_image_ids || []).length) {
        await client.query('UPDATE property_images SET is_primary = true WHERE id = ANY($1::uuid[]) AND property_id = $2::uuid', [r.demoted_image_ids, r.property_id]);
      }
      await client.query(
        `UPDATE properties SET extra_fields = (COALESCE(extra_fields, '{}'::jsonb)
             - 'tiktok_cover_url' - 'tiktok_cover_source' - 'tiktok_cover_saved_at' - 'tiktok_cover_backfill_run')
             || jsonb_build_object('tiktok_cover_status', 'rolled_back')
           WHERE id = $1::uuid`,
        [r.property_id]
      );
      await client.query('UPDATE tiktok_cover_log SET rolled_back_at = NOW() WHERE id = $1', [r.id]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('rollback failed', r.inquiry_reference, error.message);
    } finally {
      client.release();
    }
  }
}

async function main() {
  if ((APPLY || ROLLBACK) && !RUN_ID_RE.test(RUN_ID)) {
    throw new Error('--run-id=<name> is required with --apply or --rollback (letters, digits, dot, dash)');
  }
  if (ROLLBACK) return rollback();
  const found = await db.query(candidatesSql());
  let rows = found.rows || [];
  if (REFS.length) rows = rows.filter((r) => REFS.some((ref) => String(r.inquiry_reference || '').toUpperCase().endsWith(ref)));
  if (LIMIT) rows = rows.slice(0, LIMIT);
  console.log(`candidates: ${rows.length}`);
  const result = APPLY ? await apply(rows) : await dryRun(rows);
  console.log(JSON.stringify({ mode: APPLY ? 'apply' : 'dry_run', run_id: RUN_ID || null, candidates: rows.length, ...result,
    counts: APPLY
      ? { saved: result.saved.length, cannot: result.cannot.length }
      : { would_get_cover: result.would_get_cover.length, cannot: result.cannot.length } }, null, 1));
}

main()
  .catch((error) => { console.error(error.message); process.exitCode = 1; })
  .finally(() => db.pool.end());
