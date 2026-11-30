-- Manual rollback for db/migrations/257_ronald_30nov_lists.sql.
-- This file is not in db/migrations, so scripts/migrate.js does not run it.
-- It restores callback_at / next_step on the call_attempts rows this
-- migration changed, restores list_day / list_order on outreach rows it
-- rescheduled, and deletes only the outreach_list_numbers rows it inserted
-- (added_by = migration_257_week, or the ids stored in the backup).
-- It does not send anything, and it keeps the backup table.

SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '30s';

UPDATE call_attempts a
   SET callback_at = b.old_callback_at,
       next_step = b.old_next_step
  FROM migration_257_ronald_lists_backup b
 WHERE a.id = b.attempt_id
   AND b.applied = 'callback_updated';

UPDATE outreach_list_numbers o
   SET list_day = b.old_list_day,
       list_order = b.old_list_order
  FROM migration_257_ronald_lists_backup b
 WHERE o.id = b.outreach_id
   AND b.applied = 'list_updated';

DELETE FROM outreach_list_numbers o
 WHERE o.added_by = 'migration_257_week'
    OR o.id IN (
      SELECT inserted_outreach_id
        FROM migration_257_ronald_lists_backup
       WHERE inserted_outreach_id IS NOT NULL
    );
