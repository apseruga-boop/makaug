-- Manual rollback for db/migrations/264_staff_notice_pace_and_morning.sql.
-- This file is not in db/migrations, so scripts/migrate.js does not run it.
-- Revert the code (services/staffNotices.js pace notices) first, then run this.
-- It removes Arthur's 1 Dec morning notice and every automatic pace notice,
-- then drops the notice_key column and its index. Rows from 260-262 have
-- notice_key NULL and are not touched.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DELETE FROM staff_notices
 WHERE notice_key = 'morning:2026-12-01'
    OR notice_key LIKE 'pace:%';

DROP INDEX IF EXISTS staff_notices_user_key;
ALTER TABLE staff_notices DROP COLUMN IF EXISTS notice_key;

DELETE FROM schema_migrations WHERE filename = '264_staff_notice_pace_and_morning.sql';
COMMIT;
