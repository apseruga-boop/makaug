'use strict';

/**
 * A photo taken off a listing stops belonging to it (8 Dec 2026).
 *
 * Agent 007 leaves a photo on the listing that already holds it
 * (employeeMediaClaimedElsewhere in routes/whatsapp.js), by the file's
 * fingerprint in extra_fields.media_sha256. Taking the photo off the page left
 * the fingerprint behind. The Kira house's photos had gone up on the Buwaate
 * mansion that morning; they were taken off it, and when Ronald sent the Kira
 * house again, nine of its eleven photos were still "on Buwaate" and were left
 * out. Now the fingerprint goes with the photo, and comes back if the photo is
 * put back.
 *
 * The fingerprint of a file is known from extra_fields.media_hash_by_url
 * (kept for every file since this change) or, for older listings, from the file
 * itself on our own media storage: the intake stores the bytes it received, so
 * their SHA-256 is the one it noted. Nothing here ever stops a photo being
 * removed or put back; it is done after, and a failure is only logged.
 */
const crypto = require('crypto');
const logger = require('../config/logger');

const SHA256 = /^[0-9a-f]{64}$/;

/** Our own media storage: S3_PUBLIC_BASE_URL's host, and media.makaug.com. */
function ownMediaHost(url = '', env = process.env) {
  let host = '';
  try { host = new URL(String(url)).hostname.toLowerCase(); } catch (_) { return false; }
  const hosts = new Set(['media.makaug.com']);
  try {
    const base = String(env.S3_PUBLIC_BASE_URL || '').trim();
    if (base) hosts.add(new URL(base).hostname.toLowerCase());
  } catch (_) { /* no base set */ }
  return hosts.has(host);
}

/** SHA-256 of a file on our own media storage, or '' when it cannot be read. */
async function fingerprintOf(url = '', { fetchImpl = globalThis.fetch, timeoutMs = 8000, maxBytes = 120 * 1000 * 1000, env = process.env } = {}) {
  if (!/^https:\/\//i.test(String(url)) || !ownMediaHost(url, env) || typeof fetchImpl !== 'function') return '';
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await fetchImpl(url, controller ? { signal: controller.signal } : {});
    if (!response || !response.ok) return '';
    const length = Number(response.headers?.get?.('content-length') || 0);
    if (length > maxBytes) return '';
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > maxBytes) return '';
    return crypto.createHash('sha256').update(bytes).digest('hex');
  } catch (_) {
    return '';
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Take a removed photo's fingerprint off its listing. Returns
 * { released, sha256?, reason? }. Left alone when the same file is still shown
 * on the listing, or when its fingerprint is not known.
 */
async function releasePhotoFingerprint(db, { propertyId = '', url = '', fetchImpl, env } = {}) {
  if (!propertyId || !url) return { released: false, reason: 'nothing_to_release' };
  try {
    const row = (await db.query('SELECT extra_fields FROM properties WHERE id = $1 LIMIT 1', [propertyId])).rows[0];
    if (!row) return { released: false, reason: 'no_listing' };
    const extra = row.extra_fields || {};
    const held = Array.isArray(extra.media_sha256) ? extra.media_sha256.map((value) => String(value || '').toLowerCase()) : [];
    if (!held.length) return { released: false, reason: 'no_fingerprints' };
    const still = await db.query('SELECT 1 FROM property_images WHERE property_id = $1 AND url = $2 LIMIT 1', [propertyId, url]);
    if (still.rows && still.rows.length) return { released: false, reason: 'still_shown' };
    let sha = String((extra.media_hash_by_url || {})[url] || '').toLowerCase();
    if (!SHA256.test(sha)) sha = await fingerprintOf(url, { fetchImpl, env });
    if (!SHA256.test(sha)) return { released: false, reason: 'unknown' };
    if (!held.includes(sha)) return { released: false, reason: 'not_held', sha256: sha };
    await db.query(
      `UPDATE properties
          SET extra_fields = COALESCE(extra_fields, '{}'::jsonb)
                || jsonb_build_object(
                     'media_sha256', COALESCE((
                       SELECT jsonb_agg(h)
                         FROM jsonb_array_elements_text(COALESCE(extra_fields->'media_sha256', '[]'::jsonb)) AS h
                        WHERE LOWER(h) <> $2::text), '[]'::jsonb),
                     'released_media_hash_by_url', COALESCE(extra_fields->'released_media_hash_by_url', '{}'::jsonb) || jsonb_build_object($3::text, $2::text)),
              updated_at = NOW()
        WHERE id = $1`,
      [propertyId, sha, url]
    );
    return { released: true, sha256: sha };
  } catch (error) {
    logger.warn('Could not release a removed photo\'s fingerprint', { property_id: propertyId, error: error.message || String(error) });
    return { released: false, reason: 'error' };
  }
}

/** A photo put back takes its fingerprint back. */
async function restorePhotoFingerprint(db, { propertyId = '', url = '' } = {}) {
  if (!propertyId || !url) return { restored: false };
  try {
    const row = (await db.query('SELECT extra_fields FROM properties WHERE id = $1 LIMIT 1', [propertyId])).rows[0];
    const sha = String(((row && row.extra_fields) || {}).released_media_hash_by_url?.[url] || '').toLowerCase();
    if (!SHA256.test(sha)) return { restored: false };
    await db.query(
      `UPDATE properties
          SET extra_fields = (COALESCE(extra_fields, '{}'::jsonb)
                || jsonb_build_object(
                     'media_sha256', CASE
                       WHEN COALESCE(extra_fields->'media_sha256', '[]'::jsonb) ? $2::text THEN extra_fields->'media_sha256'
                       ELSE COALESCE(extra_fields->'media_sha256', '[]'::jsonb) || to_jsonb($2::text) END,
                     'released_media_hash_by_url', COALESCE(extra_fields->'released_media_hash_by_url', '{}'::jsonb) - $3::text)),
              updated_at = NOW()
        WHERE id = $1`,
      [propertyId, sha, url]
    );
    return { restored: true, sha256: sha };
  } catch (error) {
    logger.warn('Could not restore a photo\'s fingerprint', { property_id: propertyId, error: error.message || String(error) });
    return { restored: false };
  }
}

module.exports = {
  ownMediaHost,
  fingerprintOf,
  releasePhotoFingerprint,
  restorePhotoFingerprint
};
