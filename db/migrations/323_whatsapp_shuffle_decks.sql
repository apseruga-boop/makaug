-- 323: one link for a WhatsApp search (services/shuffleDeckService.js).
-- Somebody who asks for "a house in Rubaga" is sent makaug.com/s/<code>: the
-- properties we found, in the order we found them, as Shuffle cards in the
-- language they wrote in (Arthur, 1 Jan 2027: "we share one link").
--
-- facts: what was asked for and how many there are (the kind, the place, the
-- bedrooms, the budget), never words, so the page can say it in any language.
-- Nothing here says who asked: no phone number, no name, no message.
-- deck_key: the same cards in the same language share one link.

SET LOCAL lock_timeout = '8s';

CREATE TABLE IF NOT EXISTS whatsapp_shuffle_decks (
  code TEXT PRIMARY KEY,
  deck_key TEXT NOT NULL UNIQUE,
  property_ids UUID[] NOT NULL,
  facts JSONB NOT NULL DEFAULT '{}'::jsonb,
  lang TEXT NOT NULL DEFAULT 'en',
  times_sent INTEGER NOT NULL DEFAULT 1,
  opens INTEGER NOT NULL DEFAULT 0,
  opened_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_shuffle_decks_last_sent
  ON whatsapp_shuffle_decks (last_sent_at);
