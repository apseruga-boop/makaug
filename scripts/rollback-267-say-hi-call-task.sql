-- Manual rollback for db/migrations/267_say_hi_call_task.sql.
-- Revert the code first (the tab is built from this row). If calls were already
-- logged under the task, the row is switched off (kept so their history still
-- reads right); otherwise it is deleted.
BEGIN;
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '30s';
UPDATE call_tasks SET active = FALSE, updated_by = 'rollback_267', updated_at = NOW()
 WHERE key = 'say_hi' AND EXISTS (SELECT 1 FROM call_attempts WHERE task_key = 'say_hi');
DELETE FROM call_tasks
 WHERE key = 'say_hi' AND NOT EXISTS (SELECT 1 FROM call_attempts WHERE task_key = 'say_hi');
DELETE FROM schema_migrations WHERE filename = '267_say_hi_call_task.sql';
COMMIT;
