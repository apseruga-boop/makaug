-- 290: Weekly agent check-in calls (Arthur, 12 Dec 2026).
-- Active agents who have not added a property in 7 days, a daily list split
-- between the callers, six outcomes, and proof of what the agent did in the
-- 48 hours after the call. New tables and one new call_tasks row only:
-- nothing existing is changed, so no backup table is needed.
-- Phone calls only: nothing here sends a WhatsApp or an SMS. Listings are
-- never hidden or removed by this feature; King approves removal requests
-- and staff then use the normal moderation tool.
-- Rollback: scripts/rollback-290-agent-checkin-calls.sql
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS retention_daily_list (
  list_day DATE NOT NULL,
  agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  assigned_person_key TEXT NOT NULL CHECK (assigned_person_key ~ '^[a-z0-9]{1,40}$'),
  days_quiet INTEGER,
  last_added_at TIMESTAMPTZ,
  live_count INTEGER NOT NULL DEFAULT 0,
  paid BOOLEAN NOT NULL DEFAULT FALSE,
  fee_exempt BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (list_day, agent_id)
);
CREATE INDEX IF NOT EXISTS idx_retention_daily_person ON retention_daily_list (assigned_person_key, list_day DESC);

CREATE TABLE IF NOT EXISTS retention_call_details (
  attempt_id UUID PRIMARY KEY REFERENCES call_attempts(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL,
  person_key TEXT NOT NULL,
  outcome TEXT NOT NULL,
  called_at TIMESTAMPTZ NOT NULL,
  live_listing_ids UUID[] NOT NULL DEFAULT '{}',
  removal_listing_ids UUID[] NOT NULL DEFAULT '{}',
  -- pending | approved | declined (King decides before anything is removed)
  removal_status TEXT CHECK (removal_status IS NULL OR removal_status IN ('pending', 'approved', 'declined')),
  removal_decided_by TEXT,
  removal_decided_at TIMESTAMPTZ,
  removal_note TEXT,
  leads_note TEXT,
  followup_due_at TIMESTAMPTZ NOT NULL,
  followup JSONB,
  followup_final_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_retention_details_person_time ON retention_call_details (person_key, called_at DESC);
CREATE INDEX IF NOT EXISTS idx_retention_details_agent ON retention_call_details (agent_id, called_at DESC);
CREATE INDEX IF NOT EXISTS idx_retention_details_open ON retention_call_details (followup_due_at) WHERE followup_final_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_retention_details_removal ON retention_call_details (removal_status) WHERE removal_status IS NOT NULL;

INSERT INTO call_tasks (key, name, description, queue_kind, sort_order, active, script_variants, checklist, outcomes, config, updated_by)
VALUES (
  'agent_checkin',
  'Weekly agent check-in',
  'Active agents who have not added a property in the last 7 days. Ask how makaug is working, whether they have new properties, and whether clients are reaching them.',
  'retention_weekly',
  25,
  TRUE,
  '["agent_checkin"]'::jsonb,
  '[{"key":"name","label":"Confirmed their name","required":true},
    {"key":"checkin","label":"Asked how makaug is working for them","required":true},
    {"key":"new","label":"Asked if they have new properties to list","required":true},
    {"key":"leads","label":"Asked if enquiries and calls from clients are reaching them","required":true}]'::jsonb,
  '[{"key":"has_new_properties","label":"Has new properties","spoke":true,"close":false,"date":"optional","terminal":false},
    {"key":"wants_listings_removed","label":"Wants listings removed","spoke":true,"close":false,"date":null,"terminal":false,"detail":"listings"},
    {"key":"leads_not_reaching","label":"Leads not reaching them","spoke":true,"close":false,"date":"optional","terminal":false,"detail":"leads_note"},
    {"key":"no_change","label":"No change","spoke":true,"close":false,"date":null,"terminal":false},
    {"key":"no_answer","label":"Not reachable","spoke":false,"close":false,"date":null,"terminal":false},
    {"key":"wants_to_leave","label":"Wants to leave","spoke":true,"close":false,"date":"optional","terminal":false},
    {"key":"do_not_contact","label":"Don''t contact again","spoke":true,"close":false,"date":null,"terminal":true},
    {"key":"wrong_number","label":"Wrong number","spoke":false,"close":false,"date":null,"terminal":true}]'::jsonb,
  '{"cooldown_days":7,"max_no_answer":3,"park_days":7,"quiet_days":7,"leave_park_days":30,"skip_if_called_days":3,"callers":["ronald","zamu"]}'::jsonb,
  'migration_290'
)
ON CONFLICT (key) DO NOTHING;
