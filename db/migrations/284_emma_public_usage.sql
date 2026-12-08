-- 284: Emma goes public: who started a call, which page, and the calls we turned away
-- (Arthur, 8 Dec 2026).
--
-- Adds four nullable columns to emma_conversations (migration 283):
--   source        'public' (the AI page) or 'test' (the hidden test page)
--   page          the page the call was started from (a short path, no query string)
--   visitor_hash  sha256 of a random visitor cookie + a server secret
--   ip_hash       sha256 of the visitor's IP address + a server secret
-- The two hashes only count "one call per visitor per day"; they cannot be turned
-- back into a cookie or an IP address, and no raw IP address is stored.
-- A call we refuse (busy, out of credits, daily cap, one-a-day limit, switched off)
-- is a row with outcome 'refused' and the reason in end_reason, so we can see
-- the demand we missed. Nothing is changed in the rows that exist today.
--
-- Backup: additive only (new nullable columns and an index), no existing value is
-- changed, so there is nothing to back up. Rollback: scripts/rollback-284-emma-public-usage.sql
ALTER TABLE emma_conversations ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE emma_conversations ADD COLUMN IF NOT EXISTS page TEXT;
ALTER TABLE emma_conversations ADD COLUMN IF NOT EXISTS visitor_hash TEXT;
ALTER TABLE emma_conversations ADD COLUMN IF NOT EXISTS ip_hash TEXT;

CREATE INDEX IF NOT EXISTS emma_conversations_visitor_idx ON emma_conversations (visitor_hash, started_at DESC);
CREATE INDEX IF NOT EXISTS emma_conversations_ip_idx ON emma_conversations (ip_hash, started_at DESC);
