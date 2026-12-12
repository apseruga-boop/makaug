-- Rollback for migration 290 (weekly agent check-in calls).
-- Removes only what 290 added: the agent_checkin task row and its two tables.
-- Calls already made stay in call_attempts (task_key 'agent_checkin') as history.
BEGIN;
DELETE FROM call_tasks WHERE key = 'agent_checkin';
DROP TABLE IF EXISTS retention_call_details;
DROP TABLE IF EXISTS retention_daily_list;
COMMIT;
