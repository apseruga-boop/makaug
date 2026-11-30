-- Manual rollback for db/migrations/262_staff_notice_43_calls.sql.
-- This file is not in db/migrations, so scripts/migrate.js does not run it.
-- It removes the new 43-calls notice and restores the superseded 31-calls
-- notice from the backup (including acknowledged_at). The backup table is kept.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DELETE FROM staff_notices
WHERE from_label = 'Philip'
  AND body = 'Ronald, you are at 43 calls against 100 today and most were call backs. Please start on today''s list now and aim for 25 more before 18:00. We speak at 4pm Kampala time. Reply with a quick yes. Philip';

UPDATE staff_notices n
   SET from_label = b.from_label,
       body = b.body,
       acknowledged_at = b.acknowledged_at
  FROM migration_262_staff_notice_backup b
 WHERE n.id = b.notice_id;

DELETE FROM schema_migrations WHERE filename = '262_staff_notice_43_calls.sql';
COMMIT;
