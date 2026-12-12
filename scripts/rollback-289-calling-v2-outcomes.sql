-- Rollback for migration 289 (calling script v2 outcomes).
-- Puts back the call_tasks outcomes and the re-keyed Say-Hi calls from the backups 289 made.
-- Calls saved with hi_arrived / will_say_hi AFTER the deploy keep their keys (they are real
-- answers); the old screen shows them as plain text. Run inside one transaction.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
UPDATE call_tasks t SET outcomes = b.outcomes FROM call_tasks_289_backup b WHERE b.key = t.key;
UPDATE call_attempts a SET outcome = b.outcome FROM call_attempts_289_backup b WHERE b.id = a.id AND a.outcome = 'will_say_hi';
DELETE FROM schema_migrations WHERE filename = '289_calling_v2_outcomes.sql';
COMMIT;
-- When happy, drop the backups: DROP TABLE call_tasks_289_backup; DROP TABLE call_attempts_289_backup;
