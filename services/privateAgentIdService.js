'use strict';

// Agent / broker ID documents in Postgres, readable only through the existing
// King-only ID routes. Older documents were stored as private s3:// refs in
// the media bucket, but that bucket is served publicly at media.makaug.com,
// so anyone who knew the key could open the ID. The move copies the bytes
// here, points every reference at pgid://<id>, and then removes the copy in
// the bucket. Nothing is lost: the bytes and the old ref stay in
// private_agent_id_files for rollback.

const crypto = require('crypto');

const PG_REF_PREFIX = 'pgid://';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ID_BYTES = 25 * 1024 * 1024;

function storage() {
  return require('./cloudMediaStorageService');
}

function defaultDb() {
  return require('../config/database');
}

function isPgIdRef(value = '') {
  return String(value || '').trim().toLowerCase().startsWith(PG_REF_PREFIX);
}

function pgIdRef(id) {
  return PG_REF_PREFIX + id;
}

function pgIdFromRef(value = '') {
  const id = String(value || '').trim().slice(PG_REF_PREFIX.length);
  return UUID_RE.test(id) ? id.toLowerCase() : null;
}

function isS3Ref(value = '') {
  return /^s3:\/\//i.test(String(value || '').trim());
}

// Magic bytes: the file must really be a JPG, PNG, WebP, GIF, HEIC/HEIF or PDF.
function sniffIdBytes(bytes) {
  if (!bytes || bytes.length < 12) return '';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.slice(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (bytes.slice(0, 4).toString('latin1') === 'RIFF' && bytes.slice(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (bytes.slice(0, 6).toString('latin1') === 'GIF87a' || bytes.slice(0, 6).toString('latin1') === 'GIF89a') return 'image/gif';
  if (bytes.slice(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (bytes.slice(4, 8).toString('latin1') === 'ftyp') {
    const brand = bytes.slice(8, 12).toString('latin1').toLowerCase();
    if (brand.startsWith('hei') || brand.startsWith('hev') || brand === 'mif1' || brand === 'msf1') return 'image/heic';
  }
  return '';
}

function publicUrlForRef(ref) {
  try {
    const parsed = storage().parseS3InternalRef(ref);
    if (!parsed || !parsed.key) return null;
    const base = String(process.env.S3_PUBLIC_BASE_URL || '').trim();
    if (!base) return null;
    return base.replace(/\/+$/, '') + '/' + parsed.key.split('/').map(encodeURIComponent).join('/');
  } catch (_error) {
    return null;
  }
}

async function savePrivateIdFile(db, { bytes, mimeType, originalRef = null, publicUrl = null, source = null }) {
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  if (originalRef) {
    const result = await db.query(
      'INSERT INTO private_agent_id_files (original_ref, public_url, mime_type, content, byte_size, sha256, source)'
      + ' VALUES ($1, $2, $3, $4, $5, $6, $7)'
      + ' ON CONFLICT (original_ref) DO UPDATE SET rolled_back_at = NULL'
      + ' RETURNING id::text AS id',
      [originalRef, publicUrl, mimeType, bytes, bytes.length, sha256, source]
    );
    return result.rows[0].id;
  }
  const existing = await db.query(
    'SELECT id::text AS id FROM private_agent_id_files WHERE sha256 = $1 AND original_ref IS NULL AND rolled_back_at IS NULL LIMIT 1',
    [sha256]
  );
  if (existing.rows[0]) return existing.rows[0].id;
  const result = await db.query(
    'INSERT INTO private_agent_id_files (original_ref, public_url, mime_type, content, byte_size, sha256, source)'
    + ' VALUES (NULL, NULL, $1, $2, $3, $4, $5) RETURNING id::text AS id',
    [mimeType, bytes, bytes.length, sha256, source]
  );
  return result.rows[0].id;
}

async function loadPrivateIdFile(db, ref) {
  const id = pgIdFromRef(ref);
  if (!id) return null;
  const result = await db.query(
    'SELECT mime_type, content FROM private_agent_id_files WHERE id = $1',
    [id]
  );
  const row = result.rows[0];
  if (!row) return null;
  return { bytes: Buffer.from(row.content), mimeType: row.mime_type || 'application/octet-stream' };
}

async function privateIdDataUrl(db, ref) {
  const file = await loadPrivateIdFile(db || defaultDb(), ref);
  if (!file) return null;
  return 'data:' + file.mimeType + ';base64,' + file.bytes.toString('base64');
}

// Store a new ID upload in Postgres. Returns pgid://<id>, or null when the
// database cannot take it (the caller then keeps the old private s3 path).
async function storeNewIdUpload(bytes, mimeType, { db = null, source = 'upload' } = {}) {
  try {
    const id = await savePrivateIdFile(db || defaultDb(), { bytes, mimeType, source });
    return id ? pgIdRef(id) : null;
  } catch (_error) {
    return null;
  }
}

async function readStoredObject(ref, { fetchImpl = fetch } = {}) {
  const cloud = storage();
  const signed = cloud.createSignedS3GetUrl(ref, { expiresSeconds: 120 });
  const response = await fetchImpl(signed.url, { redirect: 'error' });
  if (response.status === 404) return { missing: true };
  if (!response.ok) throw new Error('ID file read failed (' + response.status + ')');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_ID_BYTES) throw new Error('ID file is empty or too large');
  const headerType = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  return { bytes, mimeType: sniffIdBytes(bytes) || headerType || 'application/octet-stream' };
}

async function listS3IdRefs(db) {
  const result = await db.query(
    "SELECT DISTINCT ref FROM ("
    + " SELECT identity_document_url AS ref FROM agents WHERE identity_document_url LIKE 's3://%'"
    + " UNION"
    + " SELECT profile_data->>'broker_identity_document_url' FROM users WHERE profile_data->>'broker_identity_document_url' LIKE 's3://%'"
    + " UNION"
    + " SELECT id_document_url FROM properties WHERE id_document_url LIKE 's3://%'"
    + " UNION"
    + " SELECT extra_fields->'verify'->>'id_document_url' FROM properties"
    + "  WHERE jsonb_typeof(extra_fields) = 'object' AND extra_fields->'verify'->>'id_document_url' LIKE 's3://%'"
    + ") s WHERE ref IS NOT NULL"
  );
  return result.rows.map((row) => row.ref);
}

async function repointIdReferences(db, oldRef, newRef) {
  const counts = {};
  counts.agents = (await db.query(
    'UPDATE agents SET identity_document_url = $2 WHERE identity_document_url = $1', [oldRef, newRef]
  )).rowCount || 0;
  counts.users = (await db.query(
    "UPDATE users SET profile_data = jsonb_set(profile_data, '{broker_identity_document_url}', to_jsonb($2::text))"
    + " WHERE profile_data->>'broker_identity_document_url' = $1", [oldRef, newRef]
  )).rowCount || 0;
  counts.properties = (await db.query(
    'UPDATE properties SET id_document_url = $2 WHERE id_document_url = $1', [oldRef, newRef]
  )).rowCount || 0;
  counts.property_verify = (await db.query(
    "UPDATE properties SET extra_fields = jsonb_set(extra_fields, '{verify,id_document_url}', to_jsonb($2::text))"
    + " WHERE jsonb_typeof(extra_fields) = 'object' AND extra_fields->'verify'->>'id_document_url' = $1", [oldRef, newRef]
  )).rowCount || 0;
  return counts;
}

async function usedAsPublicMedia(db, ref) {
  const key = ref.replace(/^s3:\/\/[^/]+\//i, '');
  if (!key) return true;
  const images = await db.query(
    'SELECT 1 FROM property_images WHERE strpos(url, $1) > 0 LIMIT 1', [key]
  );
  if (images.rowCount) return true;
  const photos = await db.query(
    "SELECT 1 FROM agents WHERE strpos(COALESCE(profile_photo_url, ''), $1) > 0 LIMIT 1", [key]
  );
  if (photos.rowCount) return true;
  const publicExtra = await db.query(
    "SELECT 1 FROM properties WHERE extra_fields IS NOT NULL"
    + " AND strpos(replace(extra_fields::text, COALESCE(extra_fields->'verify'->>'id_document_url', '@@none@@'), ''), $1) > 0"
    + " LIMIT 1", [key]
  );
  return Boolean(publicExtra.rowCount);
}

async function removeBucketCopy(db, row, deps = {}) {
  if (!row.original_ref || !isS3Ref(row.original_ref)) return false;
  if ((await listS3IdRefs(db)).includes(row.original_ref)) return false;
  if (await usedAsPublicMedia(db, row.original_ref)) {
    await db.query("UPDATE private_agent_id_files SET public_delete_skipped_reason = 'also_used_as_public_media' WHERE id = $1", [row.id]);
    return false;
  }
  await storage().deleteStoredS3Object(row.original_ref, deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {});
  await db.query('UPDATE private_agent_id_files SET public_object_removed_at = NOW(), public_delete_skipped_reason = NULL WHERE id = $1', [row.id]);
  return true;
}

async function moveExistingIdDocuments(db, deps = {}) {
  const summary = { found: 0, moved: 0, missing: 0, failed: 0, bucket_copies_removed: 0, public_urls: [] };
  if (!storage().cloudMediaStorageConfigured()) {
    summary.skipped_no_storage = true;
    return summary;
  }
  const refs = await listS3IdRefs(db);
  summary.found = refs.length;
  for (const ref of refs) {
    try {
      const existing = await db.query(
        'SELECT id::text AS id FROM private_agent_id_files WHERE original_ref = $1', [ref]
      );
      let id = existing.rows[0] && existing.rows[0].id;
      if (!id) {
        const stored = await readStoredObject(ref, deps);
        if (stored.missing) { summary.missing += 1; continue; }
        id = await savePrivateIdFile(db, {
          bytes: stored.bytes,
          mimeType: stored.mimeType,
          originalRef: ref,
          publicUrl: publicUrlForRef(ref),
          source: 's3_move'
        });
      } else {
        await db.query('UPDATE private_agent_id_files SET rolled_back_at = NULL WHERE id = $1', [id]);
      }
      await repointIdReferences(db, ref, pgIdRef(id));
      summary.moved += 1;
    } catch (error) {
      summary.failed += 1;
      if (deps.logger && deps.logger.warn) deps.logger.warn('Private agent ID move failed', { error: error.message });
    }
  }
  const pending = await db.query(
    "SELECT id::text AS id, original_ref, public_url FROM private_agent_id_files"
    + " WHERE original_ref LIKE 's3://%' AND public_object_removed_at IS NULL AND rolled_back_at IS NULL"
    + " AND COALESCE(public_delete_skipped_reason, '') <> 'also_used_as_public_media'"
    + " LIMIT 500"
  );
  for (const row of pending.rows) {
    try {
      if (await removeBucketCopy(db, row, deps)) {
        summary.bucket_copies_removed += 1;
        if (row.public_url) summary.public_urls.push(row.public_url);
      }
    } catch (error) {
      if (deps.logger && deps.logger.warn) deps.logger.warn('Private agent ID: bucket copy not removed yet', { error: error.message });
    }
  }
  return summary;
}

// Runs after boot and then every 10 minutes, so an ID that arrives through
// WhatsApp (stored as an s3:// ref) is moved out of the public bucket soon
// after it arrives. Safe to repeat.
function schedulePrivateAgentIdMove(db, { logger = console, firstDelayMs = 75000, everyMs = 600000 } = {}) {
  if (process.env.NODE_ENV === 'test' || process.env.PRIVATE_AGENT_ID_MOVE === 'off') return null;
  const run = async () => {
    try {
      const summary = await moveExistingIdDocuments(db, { logger });
      if (summary.moved || summary.failed || summary.bucket_copies_removed || summary.missing) {
        logger.info('Private agent ID move finished', Object.assign({}, summary, { public_urls: summary.public_urls.length }));
      }
    } catch (error) {
      logger.warn('Private agent ID move skipped:', error.message || String(error));
    }
  };
  const first = setTimeout(() => {
    run();
    const repeat = setInterval(run, everyMs);
    if (repeat.unref) repeat.unref();
  }, firstDelayMs);
  if (first.unref) first.unref();
  return first;
}

module.exports = {
  PG_REF_PREFIX,
  isPgIdRef,
  pgIdRef,
  pgIdFromRef,
  sniffIdBytes,
  savePrivateIdFile,
  loadPrivateIdFile,
  privateIdDataUrl,
  storeNewIdUpload,
  listS3IdRefs,
  repointIdReferences,
  moveExistingIdDocuments,
  schedulePrivateAgentIdMove,
  publicUrlForRef
};
