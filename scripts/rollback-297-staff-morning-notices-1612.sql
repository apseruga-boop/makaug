-- Manual rollback for db/migrations/297_staff_morning_notices_1612.sql.
-- This file is not in db/migrations, so scripts/migrate.js does not run it.
-- Removes the two 16 Dec morning notices and withdraws (not deletes) their
-- inbox copies. Nothing else is touched.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $rb$ BEGIN
  IF to_regclass('public.team_messages') IS NOT NULL THEN
    UPDATE team_messages SET withdrawn_at = NOW()
     WHERE created_by = 'Arthur' AND audience = 'person' AND withdrawn_at IS NULL
       AND body IN (SELECT body FROM staff_notices WHERE notice_key = 'morning:2026-12-16');
  END IF;
END $rb$;

DELETE FROM staff_notices WHERE notice_key = 'morning:2026-12-16' AND from_label = 'Arthur';

DELETE FROM schema_migrations WHERE filename = '297_staff_morning_notices_1612.sql';
COMMIT;
