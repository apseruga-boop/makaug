-- 322: the files people send us on WhatsApp, kept by us
-- (services/chatFileService.js). WhatsApp's server keeps a file for some
-- hours only. A newcomer's photos, whatever is sent in a chat a person on our
-- team has, and every voice note were never copied, so they were gone by the
-- time somebody went to look (1 Jan 2027).
--
-- The media bucket is served publicly at media.makaug.com, and a photo sent
-- in a chat can be an ID or a land title. What is put in the bucket is
-- encrypted, each file with a key of its own, and the keys are only here.
-- state: kept, gone (WhatsApp no longer had it), deleted (after 90 days).
-- stored_url: where a posting session put the same file, for an agent's photos.

SET LOCAL lock_timeout = '8s';

CREATE TABLE IF NOT EXISTS whatsapp_chat_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wa_message_id TEXT NOT NULL UNIQUE,
  user_phone TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  byte_size BIGINT,
  sha256 TEXT,
  state TEXT NOT NULL DEFAULT 'kept',
  object_ref TEXT,
  file_key BYTEA,
  file_iv BYTEA,
  file_tag BYTEA,
  stored_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_chat_files_state_created
  ON whatsapp_chat_files (state, created_at);
