-- Manual rollback for db/migrations/303_unpin_christmas_break_notice_2212.sql.
-- This file is not in db/migrations, so scripts/migrate.js does not run it.
-- Pins the Christmas break notice again until its original end
-- (2027-01-03 21:00 UTC). Acknowledged stamps are left as they are, because a
-- pinned notice shows whether or not it was acknowledged.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

UPDATE staff_notices
   SET pinned_until = TIMESTAMPTZ '2027-01-03 21:00:00+00'
 WHERE notice_key = 'pinned:break-2026';

DELETE FROM schema_migrations WHERE filename = '303_unpin_christmas_break_notice_2212.sql';
COMMIT;
