'use strict';

// Real covers for new found-online TikTok imports (30 Dec 2026).
//
// Some TikTok imports skip the harvest cover capture, and the background
// TikTok cover job is switched off (TIKTOK_COVER_AUTO=false), so those
// listings went live with only the grey "source evidence" card. After an
// import commits, this saves our own copy of the TikTok cover for each NEW
// listing that has no real hosted photo, using the same fetch and storage as
// the cover job (services/tiktokCoverService.js, log table tiktok_cover_log).
//
// Safety: runs after COMMIT, never throws, never changes a listing's status,
// text or existing pictures, skips any listing that already has a real hosted
// photo, and stops at a time budget. Turn off with FOUND_ONLINE_IMPORT_COVERS=off.

const logger = require('../config/logger');
const { realHostedPhotoExistsSql } = require('../utils/realListingPhoto');
const { saveTikTokCoverForListing, tiktokVideoUrlFromExtra } = require('./tiktokCoverService');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_BUDGET_MS = 60_000;
const DEFAULT_MAX = 40;

function importCoversEnabled() {
  return String(process.env.FOUND_ONLINE_IMPORT_COVERS || '').trim().toLowerCase() !== 'off';
}

function candidateIdsSql() {
  return `
    SELECT p.id::text AS id, p.status, p.extra_fields
      FROM properties p
     WHERE p.id = ANY($1::uuid[])
       AND p.status IN ('pending', 'approved')
       AND NOT ${realHostedPhotoExistsSql('p')}
       AND COALESCE(p.extra_fields->>'tiktok_cover_status', '') NOT IN ('saved', 'rolled_back')`;
}

async function fillCoversForNewListings(db, ids = [], deps = {}) {
  const summary = { checked: 0, saved: 0, failed: 0, unavailable: 0, skipped: 0 };
  try {
    if (!importCoversEnabled() || !db) return { ...summary, off: true };
    const clean = [...new Set((ids || []).map((id) => String(id || '').trim().toLowerCase()).filter((id) => UUID_RE.test(id)))];
    if (!clean.length) return summary;
    const found = await db.query(candidateIdsSql(), [clean.slice(0, deps.max ?? DEFAULT_MAX)]);
    const save = deps.saveCover || saveTikTokCoverForListing;
    const deadline = Date.now() + (deps.budgetMs ?? DEFAULT_BUDGET_MS);
    for (const row of found.rows || []) {
      if (!tiktokVideoUrlFromExtra(row.extra_fields)) { summary.skipped += 1; continue; }
      if (Date.now() > deadline) { summary.skipped += 1; continue; }
      summary.checked += 1;
      let result;
      try {
        result = await save(db, row, deps);
      } catch (error) {
        result = { status: 'failed', error: String(error?.message || error).slice(0, 160) };
      }
      if (result.status === 'saved') summary.saved += 1;
      else if (result.status === 'unavailable') summary.unavailable += 1;
      else if (result.status === 'skipped') summary.skipped += 1;
      else summary.failed += 1;
      if (result.status !== 'saved') {
        logger.info('Import cover not saved', { propertyId: row.id, status: result.status, error: result.error });
      }
    }
    if (summary.checked) logger.info('Import covers finished', summary);
  } catch (error) {
    logger.warn('Import covers skipped', { message: String(error?.message || error).slice(0, 200) });
  }
  return summary;
}

module.exports = { fillCoversForNewListings, importCoversEnabled, candidateIdsSql };
