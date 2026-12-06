-- Rollback for db/migrations/276_calling_release_reason_pool_alerts.sql.
-- Run by hand (psql) only if Arthur asks. Removes the release reasons and the
-- pool alert rows; nothing else is touched. Deploy the code before 276 first,
-- or the app will try to write release_reason and fail.
BEGIN;
SET LOCAL lock_timeout = '8s';
DROP INDEX IF EXISTS idx_call_attempts_released_day;
ALTER TABLE call_attempts DROP COLUMN IF EXISTS release_reason;
DROP TABLE IF EXISTS ops_pool_alerts;
DELETE FROM schema_migrations WHERE filename = '276_calling_release_reason_pool_alerts.sql';
COMMIT;
