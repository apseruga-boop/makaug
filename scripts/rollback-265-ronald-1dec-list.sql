-- Manual rollback for db/migrations/265_ronald_1dec_list.sql.
-- This file is not in db/migrations, so scripts/migrate.js does not run it.
-- Restores list_day and list_order on every row migration 265 changed, from
-- its backup table. Rows Ronald has called since keep their call history.
-- The backup table is kept.
BEGIN;
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '30s';

UPDATE outreach_list_numbers o
   SET list_day = b.old_list_day,
       list_order = b.old_list_order
  FROM migration_265_ronald_1dec_backup b
 WHERE o.id = b.outreach_id
   AND b.applied IS NOT NULL;

DELETE FROM schema_migrations WHERE filename = '265_ronald_1dec_list.sql';
COMMIT;
