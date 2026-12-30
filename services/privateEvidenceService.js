'use strict';

// Quarantined / held-back listing evidence must only be readable by signed-in
// staff. Evidence files are copied into private_evidence_files (Postgres),
// every listing reference is pointed at the staff-only route, and the public
// copy in the media bucket is then removed. Nothing is lost: the bytes and the
// old public URL stay in private_evidence_files for rollback.

const crypto = require('crypto');

const STAFF_EVIDENCE_PREFIX = '/api/staff/private-evidence/';
const EVIDENCE_SLOTS = ['source_evidence_original', 'quarantined_source_evidence'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_EVIDENCE_BYTES = 60 * 1024 * 1024;

function staffEvidencePath(id) {
  return `${STAFF_EVIDENCE_PREFIX}${id}`;
}

function isStaffEvidencePath(value = '') {
  return String(value || '').startsWith(STAFF_EVIDENCE_PREFIX);
}

function isPublicMediaUrl(value = '') {
  return /^https:\/\//i.test(String(value || '').trim());
}

function storage() {
  return require('./cloudMediaStorageService');
}

async function readStoredObject(url, { fetchImpl = fetch } = {}) {
  const cloud = storage();
  const parsed = cloud.parseStoredS3ObjectRef(url);
  if (!parsed?.bucket || !parsed?.key) return null;
  const signed = cloud.createSignedS3GetUrl(`s3://${parsed.bucket}/${parsed.key}`, { expiresSeconds: 120 });
  const response = await fetchImpl(signed.url, { redirect: 'error' });
  if (response.status === 404) return { missing: true };
  if (!response.ok) throw new Error(`Evidence read failed (${response.status})`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_EVIDENCE_BYTES) throw new Error('Evidence file is empty or too large');
  const mimeType = String(response.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  return { bytes, mimeType, objectRef: `s3://${parsed.bucket}/${parsed.key}` };
}

async function savePrivateEvidence(db, { originalUrl, bytes, mimeType, objectRef = null }) {
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const result = await db.query(
    `INSERT INTO private_evidence_files (original_url, object_ref, mime_type, content, byte_size, sha256)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (original_url) DO UPDATE SET original_url = EXCLUDED.original_url
     RETURNING id::text AS id`,
    [originalUrl, objectRef, mimeType || 'application/octet-stream', bytes, bytes.length, sha256]
  );
  return result.rows[0].id;
}

// Point every listing reference at the staff-only route.
async function repointEvidenceReferences(db, originalUrl, staffPath) {
  const images = await db.query(
    `UPDATE property_images SET url = $2
      WHERE url = $1 AND COALESCE(slot_key, '') = ANY($3::text[])`,
    [originalUrl, staffPath, EVIDENCE_SLOTS]
  );
  const props = await db.query(
    `UPDATE properties
        SET extra_fields = REPLACE(extra_fields::text, $1, $2)::jsonb
      WHERE extra_fields IS NOT NULL AND strpos(extra_fields::text, $1) > 0
        AND NOT EXISTS (
          SELECT 1 FROM property_images pi
           WHERE pi.property_id = properties.id AND pi.url = $1
             AND COALESCE(pi.slot_key, '') <> ALL($3::text[]))
      RETURNING id`,
    [originalUrl, staffPath, EVIDENCE_SLOTS]
  );
  return { images: images.rowCount || 0, properties: props.rowCount || 0 };
}

async function removePublicCopy(db, id, originalUrl) {
  const cloud = storage();
  if (!cloud.parseStoredS3ObjectRef(originalUrl)) return false;
  await cloud.deleteStoredS3Object(originalUrl);
  await db.query('UPDATE private_evidence_files SET public_object_removed_at = NOW() WHERE id = $1', [id]);
  return true;
}

// Move one public evidence URL into private storage. Returns the staff path,
// or the original URL when the move could not be completed safely.
async function privatizeEvidenceUrl(db, url, deps = {}) {
  const originalUrl = String(url || '').trim();
  if (!isPublicMediaUrl(originalUrl)) return originalUrl;
  const cloud = storage();
  if (!cloud.cloudMediaStorageConfigured() || !cloud.parseStoredS3ObjectRef(originalUrl)) return originalUrl;
  // Never hide a file that is also a public photo of a listing.
  const shared = await db.query(
    `SELECT 1 FROM property_images WHERE url = $1 AND COALESCE(slot_key, '') <> ALL($2::text[]) LIMIT 1`,
    [originalUrl, EVIDENCE_SLOTS]
  );
  if (shared.rowCount) return originalUrl;
  const existing = await db.query('SELECT id::text AS id FROM private_evidence_files WHERE original_url = $1', [originalUrl]);
  let id = existing.rows[0]?.id;
  if (!id) {
    const stored = await readStoredObject(originalUrl, deps);
    if (!stored || stored.missing) return originalUrl;
    id = await savePrivateEvidence(db, { originalUrl, ...stored });
  }
  const staffPath = staffEvidencePath(id);
  await repointEvidenceReferences(db, originalUrl, staffPath);
  try {
    await removePublicCopy(db, id, originalUrl);
  } catch (error) {
    deps.logger?.warn?.('Private evidence: public copy not removed yet', { error: error.message });
  }
  return staffPath;
}

async function listPublicEvidenceUrls(db, limit = 500) {
  const result = await db.query(
    `SELECT DISTINCT u FROM (
       SELECT jsonb_array_elements_text(p.extra_fields->'source_evidence_urls') AS u
         FROM properties p WHERE jsonb_typeof(p.extra_fields->'source_evidence_urls') = 'array'
       UNION
       SELECT pi.url FROM property_images pi WHERE COALESCE(pi.slot_key, '') = ANY($1::text[])
     ) s WHERE u LIKE 'https://%' LIMIT $2`,
    [EVIDENCE_SLOTS, limit]
  );
  return result.rows.map((row) => row.u);
}

async function privatizeExistingEvidence(db, deps = {}) {
  const summary = { moved: 0, skipped: 0, failed: 0, public_removed: 0 };
  const urls = await listPublicEvidenceUrls(db);
  for (const url of urls) {
    try {
      const out = await privatizeEvidenceUrl(db, url, deps);
      if (out === url) summary.skipped += 1; else summary.moved += 1;
    } catch (error) {
      summary.failed += 1;
      deps.logger?.warn?.('Private evidence move failed', { error: error.message });
    }
  }
  // Retry removing public copies whose delete failed earlier.
  const pending = await db.query(
    `SELECT id::text AS id, original_url FROM private_evidence_files WHERE public_object_removed_at IS NULL LIMIT 1000`
  );
  for (const row of pending.rows) {
    try {
      if (await removePublicCopy(db, row.id, row.original_url)) summary.public_removed += 1;
    } catch (error) {
      deps.logger?.warn?.('Private evidence: public copy removal retry failed', { error: error.message });
    }
  }
  return summary;
}

async function loadPrivateEvidence(db, id) {
  if (!UUID_RE.test(String(id || ''))) return null;
  const result = await db.query(
    'SELECT id::text AS id, mime_type, content, byte_size FROM private_evidence_files WHERE id = $1',
    [id]
  );
  return result.rows[0] || null;
}

module.exports = {
  STAFF_EVIDENCE_PREFIX,
  UUID_RE,
  staffEvidencePath,
  isStaffEvidencePath,
  privatizeEvidenceUrl,
  privatizeExistingEvidence,
  listPublicEvidenceUrls,
  repointEvidenceReferences,
  loadPrivateEvidence
};
