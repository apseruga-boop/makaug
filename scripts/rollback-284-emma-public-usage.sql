-- Rollback for db/migrations/284_emma_public_usage.sql (the new columns only; the conversations stay).
-- Then remove the 284 row from schema_migrations so the migration is not marked as applied.
BEGIN;
DROP INDEX IF EXISTS emma_conversations_visitor_idx;
DROP INDEX IF EXISTS emma_conversations_ip_idx;
ALTER TABLE emma_conversations DROP COLUMN IF EXISTS source;
ALTER TABLE emma_conversations DROP COLUMN IF EXISTS page;
ALTER TABLE emma_conversations DROP COLUMN IF EXISTS visitor_hash;
ALTER TABLE emma_conversations DROP COLUMN IF EXISTS ip_hash;
DELETE FROM schema_migrations WHERE filename = '284_emma_public_usage.sql';
COMMIT;
