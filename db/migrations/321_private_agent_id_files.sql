-- 321: agent and broker ID documents were kept as private s3:// refs in the
-- public media bucket. The bucket is served publicly at media.makaug.com, so
-- anyone who knew a file's key could open the ID. Keep the bytes here, in
-- Postgres, instead, and serve them only through the existing King-only ID
-- routes (Arthur, 19 Dec 2026: ID documents are King only).
--
-- original_ref keeps the old s3:// ref so the move can be rolled back
-- (scripts/rollback-private-agent-id-files.js re-uploads the bytes to the old
-- key and points every reference back). No file is deleted from this table.
-- public_url is the old public media address, kept for the cache purge.

SET LOCAL lock_timeout = '8s';

CREATE TABLE IF NOT EXISTS private_agent_id_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  original_ref TEXT UNIQUE,
  public_url TEXT,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  content BYTEA NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  sha256 TEXT NOT NULL,
  source TEXT,
  public_object_removed_at TIMESTAMPTZ,
  public_delete_skipped_reason TEXT,
  rolled_back_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
