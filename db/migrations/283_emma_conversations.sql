-- 283: save every Emma (AI property consultant) conversation (Arthur, 7 Dec 2026).
--
-- One row per Emma call, written by /api/emma/session (start) and
-- /api/emma/log (the page sends the conversation as it goes):
--   transcript   both sides' words from the call's transcript events, with any
--                phone number masked to its last 3 digits and any email address
--                replaced by [email] before it is stored
--   tool_calls   each search_listings / open_listing call with its filters
--   cards_shown  the numbered cards each search put on screen (listing ids only)
--   card_opens   which card was opened, and how (Emma's tool, the visitor's
--                words, or a tap)
--   lead_id      the lead row when the visitor left an email or WhatsApp
--                number (the contact itself stays on the lead, never here)
--   duration, language, outcome, and the provider's daily credit counter
--   before and after the call (to measure what one call costs).
-- Only our own random session key is stored, no IP address, no name, no
-- phone number, no email address.
--
-- Backup: this migration only creates a new, empty table. No existing row is
-- changed, so there is nothing to back up.
-- Rollback: scripts/rollback-283-emma-conversations.sql
--   (DROP TABLE IF EXISTS emma_conversations;)
CREATE TABLE IF NOT EXISTS emma_conversations (
  id BIGSERIAL PRIMARY KEY,
  session_key TEXT NOT NULL UNIQUE,
  provider_conversation_id TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  duration_seconds INTEGER,
  language TEXT,
  outcome TEXT,
  end_reason TEXT,
  transcript JSONB NOT NULL DEFAULT '[]'::jsonb,
  tool_calls JSONB NOT NULL DEFAULT '[]'::jsonb,
  cards_shown JSONB NOT NULL DEFAULT '[]'::jsonb,
  card_opens JSONB NOT NULL DEFAULT '[]'::jsonb,
  notices JSONB NOT NULL DEFAULT '[]'::jsonb,
  contact_captured BOOLEAN NOT NULL DEFAULT FALSE,
  contact_channel TEXT,
  lead_id UUID,
  credits_used_before INTEGER,
  credits_used_after INTEGER,
  greeted BOOLEAN,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS emma_conversations_started_idx ON emma_conversations (started_at DESC);
