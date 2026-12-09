-- 286: one row for every time a visitor contacts a lister through makaug.com
-- (Arthur, 9 Dec 2026: "we need to be tracking all of this").
--
-- channel      whatsapp | call | source_link | enquiry | request | emma_lead
-- listing_id   the listing the contact was about (NULL for an agent profile or a
--              request to makaug)
-- agent_id     the agent, when the listing has one or the tap was on a profile
-- lister_type  agent | found_online | owner | developer | makaug
-- lister_id    always filled: the agent id, or a key for an owner or found-online
--              poster ('phone:' + md5 of the last 9 digits of the public listing
--              number, or 'listing:<id>'), or 'makaug'
-- surface      the page or button it came from (listing_detail, broker_card, ...)
-- language, country_code (Cloudflare cf-ipcountry), device_type, visitor_id
-- (the site's anonymous analytics id), session_id (per browser tab), page_path.
-- is_internal  staff or admin browsing, left out of the stats.
-- No visitor phone number, name, email or message text is stored here.
--
-- Backup: additive only (a new table and its indexes); no existing row or column
-- is changed, so there is nothing to back up.
-- Rollback: scripts/rollback-286-contact-events.sql
CREATE TABLE IF NOT EXISTS contact_events (
  id BIGSERIAL PRIMARY KEY,
  channel TEXT NOT NULL,
  listing_id UUID,
  agent_id UUID,
  lister_type TEXT NOT NULL DEFAULT 'unknown',
  lister_id TEXT NOT NULL DEFAULT 'unknown',
  surface TEXT,
  language TEXT,
  country_code TEXT,
  device_type TEXT,
  visitor_id TEXT,
  session_id TEXT,
  page_path TEXT,
  is_internal BOOLEAN NOT NULL DEFAULT FALSE,
  via TEXT NOT NULL DEFAULT 'server',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS contact_events_created_idx ON contact_events (created_at DESC);
CREATE INDEX IF NOT EXISTS contact_events_lister_idx ON contact_events (lister_id, created_at DESC);
CREATE INDEX IF NOT EXISTS contact_events_listing_idx ON contact_events (listing_id, created_at DESC);
