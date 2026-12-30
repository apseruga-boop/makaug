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
// property_images row (slot video_still_tiktok_cover). The same 60-second-after-
// boot job uses this engine with run-id tiktok-covers-3012.
// tiktok_cover_backfill_items records the row added and the previous images,
// so a rollback only undoes this run. Listing status, text, price and existing
// pictures are never changed. A completed run-id does not run again.

require('dotenv').config();

const db = require('../config/database');
const { realHostedPhotoExistsSql } = require('../utils/realListingPhoto');
const { findTikTokCoverSource, tiktokVideoUrlFromExtra } = require('../services/tiktokCoverService');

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

// Apply and rollback share the boot job's engine, so both use the same backup
// tables and the same once-only guard.
async function apply(rows) {
  const { runBackfill } = require('../services/tiktokCoverBootBackfill');
  const summary = await runBackfill(db, { runId: RUN_ID, refs: REFS, limit: LIMIT, onChanged: () => {} });
  return summary;
}

async function rollback() {
  const exists = await db.query("SELECT to_regclass('tiktok_cover_backfill_items') AS items");
  const logs = exists.rows[0] && exists.rows[0].items
    ? await db.query(
      `SELECT p.inquiry_reference
         FROM tiktok_cover_backfill_items l JOIN properties p ON p.id = l.property_id
        WHERE l.rolled_back_at IS NULL AND l.run_id = $1
        ORDER BY p.inquiry_reference`,
      [RUN_ID]
    )
    : { rows: [] };
  const rows = logs.rows || [];
  console.log(JSON.stringify({ mode: CONFIRM ? 'rollback' : 'rollback_dry_run', run_id: RUN_ID, listings: rows.map((r) => r.inquiry_reference) }, null, 1));
  if (!CONFIRM) return;
  const { rollbackBackfill } = require('../services/tiktokCoverBootBackfill');
  const result = await rollbackBackfill(db, { runId: RUN_ID, onChanged: () => {} });
  if (result.status !== 'rolled_back' && result.status !== 'skipped') process.exitCode = 1;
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
      ? { saved: result.fixed, skipped: result.skipped, failed: result.failed }
      : { would_get_cover: result.would_get_cover.length, cannot: result.cannot.length } }, null, 1));
}

main()
  .catch((error) => { console.error(error.message); process.exitCode = 1; })
  .finally(() => db.pool.end());
