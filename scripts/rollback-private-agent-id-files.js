#!/usr/bin/env node
'use strict';

// Rollback for the private agent ID move (migration 321).
// For every moved file: put the bytes back at the old bucket key, point every
// reference that now says pgid://<id> back at the old s3:// ref, and mark the
// row rolled back. Nothing is deleted from private_agent_id_files.
//
//   node scripts/rollback-private-agent-id-files.js --dry-run
//   node scripts/rollback-private-agent-id-files.js --apply
//
// New uploads stored only in Postgres (no old ref) are left as they are.
// Set PRIVATE_AGENT_ID_MOVE=off first, otherwise the 10-minute move puts them back.

const db = require('../config/database');
const cloud = require('../services/cloudMediaStorageService');
const { pgIdRef } = require('../services/privateAgentIdService');

async function main() {
  const apply = process.argv.includes('--apply');
  const rows = (await db.query(
    "SELECT id::text AS id, original_ref, mime_type, content FROM private_agent_id_files WHERE original_ref LIKE 's3://%' AND rolled_back_at IS NULL ORDER BY created_at"
  )).rows;
  const summary = { files: rows.length, restored_to_bucket: 0, references_repointed: 0, apply };
  for (const row of rows) {
    const ref = pgIdRef(row.id);
    if (!apply) continue;
    const parsed = cloud.parseS3InternalRef(row.original_ref);
    await cloud.uploadBufferToS3({ bytes: Buffer.from(row.content), mimeType: row.mime_type, key: parsed.key, bucket: parsed.bucket });
    summary.restored_to_bucket += 1;
    summary.references_repointed += (await db.query('UPDATE agents SET identity_document_url = $2 WHERE identity_document_url = $1', [ref, row.original_ref])).rowCount || 0;
    summary.references_repointed += (await db.query(
      "UPDATE users SET profile_data = jsonb_set(profile_data, '{broker_identity_document_url}', to_jsonb($2::text)) WHERE profile_data->>'broker_identity_document_url' = $1",
      [ref, row.original_ref]
    )).rowCount || 0;
    summary.references_repointed += (await db.query('UPDATE properties SET id_document_url = $2 WHERE id_document_url = $1', [ref, row.original_ref])).rowCount || 0;
    summary.references_repointed += (await db.query(
      "UPDATE properties SET extra_fields = jsonb_set(extra_fields, '{verify,id_document_url}', to_jsonb($2::text)) WHERE jsonb_typeof(extra_fields) = 'object' AND extra_fields->'verify'->>'id_document_url' = $1",
      [ref, row.original_ref]
    )).rowCount || 0;
    await db.query('UPDATE private_agent_id_files SET rolled_back_at = NOW() WHERE id = $1', [row.id]);
  }
  console.log(JSON.stringify(summary));
}

main().then(() => process.exit(0)).catch((error) => {
  console.error('Rollback failed:', error.message);
  process.exit(1);
});
