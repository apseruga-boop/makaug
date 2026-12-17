-- Rollback for migration 299 ("send your properties" labels).
-- Puts back the name, description, checklist and outcome labels of the new-agents and re-call
-- tabs from the backup 299 made. No call or answer is touched. Run inside one transaction.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
UPDATE call_tasks t
   SET name = b.name, description = b.description, checklist = b.checklist, outcomes = b.outcomes
  FROM call_tasks_299_backup b WHERE b.key = t.key;
DELETE FROM schema_migrations WHERE filename = '299_send_properties_labels.sql';
COMMIT;
-- When happy, drop the backup: DROP TABLE call_tasks_299_backup;
