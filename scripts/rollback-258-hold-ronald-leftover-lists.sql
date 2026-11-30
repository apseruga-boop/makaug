-- Manual rollback for db/migrations/258_hold_ronald_leftover_lists.sql.
-- This file is not in db/migrations, so scripts/migrate.js does not run it.
-- It restores list_day (and only list_day) on the outreach rows this
-- migration held back. It keeps the backup table.

SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '30s';

UPDATE outreach_list_numbers o
   SET list_day = b.old_list_day
  FROM migration_258_held_outreach_backup b
 WHERE o.id = b.outreach_id
   AND o.list_day = DATE '2099-01-01';
