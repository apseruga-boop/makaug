-- Rollback for db/migrations/286_contact_events.sql.
-- Drops only the new contact_events table (and its indexes); nothing else uses it,
-- and no other table was changed. Then removes the 286 row from schema_migrations
-- so the migration is not marked as applied.
-- Run by hand: psql "$DATABASE_URL" -f scripts/rollback-286-contact-events.sql
BEGIN;
DROP TABLE IF EXISTS contact_events;
DELETE FROM schema_migrations WHERE filename = '286_contact_events.sql';
COMMIT;
