-- Rollback for db/migrations/283_emma_conversations.sql.
-- Drops the Emma conversation log. Export it first if it should be kept:
--   GET /api/admin/emma/conversations?format=jsonl&days=90 (admin login)
-- Then run this, and remove the 283 row from schema_migrations so the
-- migration is not marked as applied:
BEGIN;
DROP TABLE IF EXISTS emma_conversations;
DELETE FROM schema_migrations WHERE filename = '283_emma_conversations.sql';
COMMIT;
