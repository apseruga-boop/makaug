-- 302_seed_verified_agent_social_links.sql
-- Attach the verified public social links to 11 active agents (Arthur approved 19 Dec 2026, 15:08 London).
-- Source: agent audit of 19 Dec 2026. 18 verified social links plus Quickway Auctioneers' verified company website.
-- SFK (MKA-AG-3956234) is deliberately excluded: its TikTok profile was not found during verification.
--
-- Rules:
--  * Only agents.social_links (and the automatic updated_at) changes, and only for these 11 public agent numbers.
--  * Only missing keys are filled: existing values already on the agent win (seeded || existing).
--  * Idempotent: each agent's previous social_links is backed up once; re-running does not overwrite
--    values an agent or staff member has entered since.
--  * Runs once (tracked in schema_migrations).
--
-- Rollback: scripts/rollback-302-verified-agent-social-links.sql

CREATE TABLE IF NOT EXISTS agent_social_seed_20261219_backup (
  agent_id UUID PRIMARY KEY,
  makaug_agent_number TEXT,
  previous_social_links JSONB NOT NULL,
  previous_updated_at TIMESTAMPTZ,
  backed_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO agent_social_seed_20261219_backup (agent_id, makaug_agent_number, previous_social_links, previous_updated_at)
SELECT a.id, a.makaug_agent_number, COALESCE(a.social_links, '{}'::jsonb), a.updated_at
FROM agents a
WHERE a.makaug_agent_number IN (
  'MKA-AG-8504867', 'MKA-AG-4745562', 'MKA-AG-0605699', 'MKA-AG-6967927', 'MKA-AG-9193789',
  'MKA-AG-0219868', 'MKA-AG-6518560', 'MKA-AG-5282286', 'MKA-AG-3731468', 'MKA-AG-4607577',
  'MKA-AG-8690735'
)
ON CONFLICT (agent_id) DO NOTHING;

WITH seed (makaug_agent_number, links) AS (
  VALUES
    ('MKA-AG-8504867', '{"tiktok":"https://www.tiktok.com/@kimulirealtor256"}'::jsonb),
    ('MKA-AG-4745562', '{"x":"https://x.com/arafat_kiy29178"}'::jsonb),
    ('MKA-AG-0605699', '{"youtube":"https://www.youtube.com/@KakxtheRealest","x":"https://x.com/prixkakxbonifac","facebook":"https://www.facebook.com/kakxpropertyagency"}'::jsonb),
    ('MKA-AG-6967927', '{"tiktok":"https://www.tiktok.com/@yourrealestateguy256"}'::jsonb),
    ('MKA-AG-9193789', '{"x":"https://x.com/KaganziVicent"}'::jsonb),
    ('MKA-AG-0219868', '{"tiktok":"https://www.tiktok.com/@canomeorealestate"}'::jsonb),
    ('MKA-AG-6518560', '{"tiktok":"https://www.tiktok.com/@realtorjonathan1","youtube":"https://www.youtube.com/@RealtorJonathan-e5s"}'::jsonb),
    ('MKA-AG-5282286', '{"tiktok":"https://www.tiktok.com/@quickwayauctions","youtube":"https://www.youtube.com/@quickwayauctioneers","facebook":"https://www.facebook.com/p/Quickway-Auctioneers-Court-Bailiffs-61582088197643/","x":"https://x.com/QuickwayAuction","website":"https://quickwayauctioneersandcourtbailiffs.com/"}'::jsonb),
    ('MKA-AG-3731468', '{"tiktok":"https://www.tiktok.com/@sudahome.and.land","youtube":"https://www.youtube.com/@sudahomeandland"}'::jsonb),
    ('MKA-AG-4607577', '{"tiktok":"https://www.tiktok.com/@iguana.realtors"}'::jsonb),
    ('MKA-AG-8690735', '{"x":"https://x.com/MosesNsubuga19"}'::jsonb)
)
UPDATE agents a
SET social_links = seed.links || COALESCE(a.social_links, '{}'::jsonb)
FROM seed
WHERE a.makaug_agent_number = seed.makaug_agent_number
  AND (seed.links || COALESCE(a.social_links, '{}'::jsonb)) IS DISTINCT FROM COALESCE(a.social_links, '{}'::jsonb);
