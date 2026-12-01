-- Manual rollback for db/migrations/266_call_list_topup_log.sql and the daily
-- top-up job. Set CALL_LIST_TOPUP=false (or revert the code) first.
-- Moves reserve rows back to the day they had, deletes the rows the job
-- inserted (only ones nobody has called yet), then drops the log table.
BEGIN;
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '60s';

UPDATE outreach_list_numbers o
   SET list_day = l.old_list_day
  FROM call_list_topup_log l
 WHERE o.id = l.outreach_id AND l.inserted IS FALSE AND l.old_list_day IS NOT NULL;

DELETE FROM outreach_list_numbers o
 USING call_list_topup_log l
 WHERE o.id = l.outreach_id AND l.inserted IS TRUE
   AND NOT EXISTS (SELECT 1 FROM call_attempts a WHERE a.list_number_id = o.id);

DROP TABLE IF EXISTS call_list_topup_log;
DELETE FROM schema_migrations WHERE filename = '266_call_list_topup_log.sql';
COMMIT;
