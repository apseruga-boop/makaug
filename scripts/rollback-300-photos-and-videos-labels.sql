-- Rollback for migration 300 (photos and videos labels).
-- Puts back the description and checklist of the new-agents and re-call tabs from the backup
-- 300 made (the words 299 gave them). No call or answer is touched. Run inside one transaction.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
UPDATE call_tasks t SET description = b.description, checklist = b.checklist
  FROM call_tasks_300_backup b WHERE b.key = t.key;
DELETE FROM schema_migrations WHERE filename = '300_photos_and_videos_labels.sql';
COMMIT;
-- When happy, drop the backup: DROP TABLE call_tasks_300_backup;
