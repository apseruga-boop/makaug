-- Rollback for db/migrations/288_contact_impressions.sql.
-- Drops only the new contact_impressions table (and its index); nothing else
-- depends on it, and contact_events is untouched. Then removes the 288 row from
-- schema_migrations so the migration is not marked as applied.
-- Run by hand: psql "$DATABASE_URL" -f scripts/rollback-288-contact-impressions.sql
BEGIN;
DROP TABLE IF EXISTS contact_impressions;
DELETE FROM schema_migrations WHERE filename = '288_contact_impressions.sql';
COMMIT;
