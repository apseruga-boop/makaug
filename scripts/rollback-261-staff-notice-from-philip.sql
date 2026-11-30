-- Manual rollback for db/migrations/261_staff_notice_from_philip.sql.
-- This file is not in db/migrations, so scripts/migrate.js does not run it.
-- It restores from_label and body on the backed-up notice, and keeps the
-- backup table.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

UPDATE staff_notices n
   SET from_label = b.from_label,
       body = b.body
  FROM migration_261_staff_notice_backup b
 WHERE n.id = b.notice_id;

DELETE FROM schema_migrations WHERE filename = '261_staff_notice_from_philip.sql';
COMMIT;
