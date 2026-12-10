-- 288: how often a contact surface is shown, so its taps can be turned into a
-- conversion rate (Arthur, 9 Dec 2026: "make sure the website drives leads").
--
-- One row each time a page shows a tracked surface to a visitor:
--   no_results_rescue  the "no exact matches, here are the closest" box
--   sticky_bar         the WhatsApp / Call bar fixed to the bottom on phones
-- The taps themselves stay in contact_events (migration 287) with the same
-- surface value. No visitor phone number, name, email or message is stored.
--
-- Backup: additive only (a new table and its index); no existing row or column
-- is changed, so there is nothing to back up.
-- Rollback: scripts/rollback-288-contact-impressions.sql
CREATE TABLE IF NOT EXISTS contact_impressions (
  id BIGSERIAL PRIMARY KEY,
  surface TEXT NOT NULL,
  listing_id UUID,
  language TEXT,
  country_code TEXT,
  device_type TEXT,
  visitor_id TEXT,
  session_id TEXT,
  page_path TEXT,
  is_internal BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS contact_impressions_surface_idx ON contact_impressions (surface, created_at DESC);
