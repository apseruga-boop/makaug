-- Manual rollback for db/migrations/294_staff_morning_notices_1512.sql.
-- This file is not in db/migrations, so scripts/migrate.js does not run it.
-- Removes the two 15 Dec morning notices and restores any older Arthur notice
-- that the migration marked acknowledged (from the backup). The backup is kept.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

-- Withdraw (not delete) the inbox copies, if that table exists.
DO $rb$ BEGIN
  IF to_regclass('public.team_messages') IS NOT NULL THEN
    UPDATE team_messages SET withdrawn_at = NOW()
     WHERE created_by = 'Arthur' AND audience = 'person' AND withdrawn_at IS NULL
       AND body IN (SELECT body FROM staff_notices WHERE notice_key = 'pinned:break-2026');
  END IF;
END $rb$;

DELETE FROM staff_notices WHERE notice_key IN ('morning:2026-12-15', 'pinned:break-2026') AND from_label = 'Arthur';

UPDATE staff_notices n
   SET acknowledged_at = b.acknowledged_at
  FROM migration_294_staff_notice_backup b
 WHERE n.id = b.notice_id;

ALTER TABLE staff_notices DROP COLUMN IF EXISTS pinned_until;

DELETE FROM schema_migrations WHERE filename = '294_staff_morning_notices_1512.sql';
COMMIT;
