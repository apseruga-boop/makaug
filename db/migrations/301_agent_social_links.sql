-- Social media profile links on agents (Facebook, Instagram, TikTok, X, YouTube, LinkedIn, Website)
ALTER TABLE agents ADD COLUMN IF NOT EXISTS social_links JSONB NOT NULL DEFAULT '{}'::jsonb;
