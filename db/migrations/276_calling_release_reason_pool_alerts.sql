-- 276: calling dashboard fixes, part 1 (Arthur, 7 Dec 2026; review of 30 Nov - 4 Dec).
--
-- 1. call_attempts.release_reason: why a number shown on a caller's screen went
--    back to the pool without a call (expired, exited, task_switch, other_task,
--    blocked, inbound_call, callback_search, lead_pick, session_end). Filled by
--    the app on every release from now on; older rows stay NULL.
-- 2. ops_pool_alerts: one row when more than 3 database pool timeouts happen in
--    10 minutes on one pool (public, staff, calling, background). Written by
--    config/database.js notePoolTimeout; Arthur's Companion reads it.
--
-- Schema only: no existing row is changed, so there is nothing to back up.
-- Rollback: scripts/rollback-276-calling-release-reason-pool-alerts.sql
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE call_attempts ADD COLUMN IF NOT EXISTS release_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_call_attempts_released_day
  ON call_attempts (person_key, shown_at)
  WHERE status = 'released';

CREATE TABLE IF NOT EXISTS ops_pool_alerts (
  id BIGSERIAL PRIMARY KEY,
  pool TEXT NOT NULL,
  timeouts INTEGER NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  window_end TIMESTAMPTZ NOT NULL,
  detail TEXT,
  pressure JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ops_pool_alerts_created ON ops_pool_alerts (created_at DESC);
