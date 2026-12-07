-- Manual rollback for db/migrations/280_calling_permanent_block_backfill.sql.
-- Not run by scripts/migrate.js. Removes only the call_blocks rows that
-- migration 280 added and nobody has touched since (blocked_by is still
-- 'migration_280' and the block is still active). A block King lifted, or a
-- number the app has since re-blocked under a caller's name, is left as it is.
-- The backup table is kept.
BEGIN;
SET LOCAL lock_timeout = '8s';
WITH gone AS (
  DELETE FROM call_blocks b
   USING migration_280_call_blocks_backup m
   WHERE b.phone_key = m.phone_key AND b.blocked_by = 'migration_280' AND b.removed_at IS NULL
     AND m.rolled_back_at IS NULL
  RETURNING b.phone_key
)
UPDATE migration_280_call_blocks_backup m SET rolled_back_at = NOW()
  FROM gone WHERE m.phone_key = gone.phone_key;
COMMIT;
