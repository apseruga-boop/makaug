-- 315: Persistent view & engagement counters for properties and agents (mobile Shuffle + site-wide traction)
ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS views_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS engagement_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE agents
  ADD COLUMN IF NOT EXISTS profile_views_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE agents
  ADD COLUMN IF NOT EXISTS engagement_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_analytics_events_name_created
  ON analytics_events (event_name, created_at DESC);
