-- 324: Weekly retention calling workflow (Option A, approved 2 Jan 2027).
-- Additive only: creates new tables for the weekly agent retention queue,
-- per-listing confirmation checks, immediate reversible listing removals,
-- and configurable frequency settings. Leaves existing tables (including
-- retention_daily_list, retention_call_details and call_tasks) untouched.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS retention_settings (
  id TEXT PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  frequency TEXT NOT NULL DEFAULT 'weekly' CHECK (frequency IN ('weekly', 'daily', 'biweekly')),
  week_start_dow SMALLINT NOT NULL DEFAULT 1 CHECK (week_start_dow BETWEEN 0 AND 6),
  max_listings_per_call INTEGER NOT NULL DEFAULT 30 CHECK (max_listings_per_call BETWEEN 1 AND 500),
  lock_ttl_minutes INTEGER NOT NULL DEFAULT 15 CHECK (lock_ttl_minutes BETWEEN 1 AND 120),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT
);

INSERT INTO retention_settings (id, frequency, week_start_dow, max_listings_per_call, lock_ttl_minutes, updated_by)
VALUES ('default', 'weekly', 1, 30, 15, 'migration_324')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS retention_week_agents (
  week_start DATE NOT NULL,
  agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'not_called' CHECK (state IN ('not_called', 'called_not_done', 'done')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_attempt_at TIMESTAMPTZ,
  last_outcome TEXT,
  done_at TIMESTAMPTZ,
  done_by TEXT,
  done_attempt_id UUID REFERENCES call_attempts(id) ON DELETE SET NULL,
  flagged_for_king BOOLEAN NOT NULL DEFAULT FALSE,
  flag_reason TEXT,
  locked_by TEXT,
  locked_session_id UUID,
  locked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (week_start, agent_id)
);

CREATE INDEX IF NOT EXISTS idx_ret_week_agents_queue
  ON retention_week_agents (week_start, state, last_attempt_at ASC NULLS FIRST);
CREATE INDEX IF NOT EXISTS idx_ret_week_agents_lock
  ON retention_week_agents (week_start, locked_by, locked_at)
  WHERE locked_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ret_week_agents_flagged
  ON retention_week_agents (week_start, flagged_for_king)
  WHERE flagged_for_king = TRUE;

CREATE TABLE IF NOT EXISTS retention_listing_checks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  week_start DATE NOT NULL,
  attempt_id UUID NOT NULL REFERENCES call_attempts(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  result TEXT NOT NULL CHECK (result IN ('available', 'removed_sold', 'removed_other')),
  note TEXT,
  person_key TEXT NOT NULL CHECK (person_key ~ '^[a-z0-9]{1,40}$'),
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (attempt_id, property_id)
);

CREATE INDEX IF NOT EXISTS idx_ret_checks_week_agent
  ON retention_listing_checks (week_start, agent_id, checked_at DESC);
CREATE INDEX IF NOT EXISTS idx_ret_checks_property_latest
  ON retention_listing_checks (property_id, checked_at DESC);

CREATE TABLE IF NOT EXISTS retention_listing_removals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  week_start DATE NOT NULL,
  attempt_id UUID REFERENCES call_attempts(id) ON DELETE SET NULL,
  agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('sold', 'other')),
  note TEXT,
  prev_status TEXT NOT NULL DEFAULT 'approved',
  removed_by TEXT NOT NULL,
  removed_by_id UUID,
  removed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  restored_at TIMESTAMPTZ,
  restored_by TEXT,
  restored_by_id UUID,
  restore_note TEXT
);

CREATE INDEX IF NOT EXISTS idx_ret_removals_week
  ON retention_listing_removals (week_start, removed_at DESC);
CREATE INDEX IF NOT EXISTS idx_ret_removals_property
  ON retention_listing_removals (property_id, removed_at DESC);
