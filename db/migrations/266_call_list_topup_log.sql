-- 266: daily call-list top-up log (Arthur, 1 Dec 2026 05:50 UK: "Top Ronald
-- up to 100 every morning from his uncalled backlog" and "Load the 13 via a
-- private server setting").
-- New table only. services/callListTopUp.js writes one row for every list row
-- it moves onto a day (old_list_day kept, so this table is the backup) or
-- inserts (inserted = true). Phone numbers are not stored here.
-- Rollback: scripts/rollback-266-call-list-topup.sql
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS call_list_topup_log (
  id BIGSERIAL PRIMARY KEY,
  day DATE NOT NULL,
  person_key TEXT NOT NULL,
  outreach_id UUID NOT NULL,
  source TEXT NOT NULL,
  old_list_day DATE,
  inserted BOOLEAN NOT NULL DEFAULT FALSE,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (outreach_id, day)
);
CREATE INDEX IF NOT EXISTS call_list_topup_log_day ON call_list_topup_log (person_key, day);
