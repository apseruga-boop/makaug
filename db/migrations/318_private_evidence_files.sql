-- 318: quarantined / held-back listing evidence (land titles, survey maps,
-- documents and other source evidence) was stored as public media URLs, so
-- anyone with the link could download it. Keep those files here instead, and
-- serve them only through the staff-authenticated evidence route.
--
-- original_url keeps the old public URL so the move can be rolled back:
-- re-upload content to original_url's object key and point the listing
-- references back at original_url. No file is deleted from this table.

SET LOCAL lock_timeout = '8s';

CREATE TABLE IF NOT EXISTS private_evidence_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  original_url TEXT NOT NULL UNIQUE,
  object_ref TEXT,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  content BYTEA NOT NULL,
  byte_size INTEGER NOT NULL,
  sha256 TEXT,
  public_object_removed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
