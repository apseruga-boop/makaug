-- Migration 314: Continuous 5-caller lead & number pipeline (zero PII, free-only).
-- 1. Backfills untapped Found Online property and short-stay phones into the
--    shared unassigned calling reserve (person_key = 'shared', list_day = '2099-01-01').
-- 2. Ramps up YouTube source drip cadence from 240 min to 120 min (~13% of free quota).
-- 3. Fixes broken source carnelian-properties-uganda (404 handle -> live canonical channel URL).
-- 4. Cleanly pauses capped X drip and auth-walled/paid-API X/Facebook/Instagram active sources.
-- 5. Seeds Uganda Source Rotation with public property & short-stay sources and enables timer.

-- 1a. Backfill untapped Found Online property phones into shared calling reserve
WITH raw_fo AS (
  SELECT
    RIGHT(regexp_replace(COALESCE(p.lister_phone, ''), '[^0-9]', '', 'g'), 9) AS phone_key,
    NULLIF(left(regexp_replace(COALESCE(p.lister_name, ''), '\s+', ' ', 'g'), 80), '') AS full_name,
    NULLIF(left(regexp_replace(
      COALESCE(p.title, 'Found online property')
      || CASE WHEN COALESCE(p.district, '') <> '' THEN ' (' || p.district || ')' ELSE '' END,
      '\s+', ' ', 'g'
    ), 300), '') AS what_they_posted,
    p.created_at
  FROM properties p
  WHERE p.lister_phone IS NOT NULL
    AND p.lister_phone <> ''
    AND (p.is_found_online IS TRUE OR p.source = 'found_online' OR p.listed_via = 'found_online')
    AND lower(trim(COALESCE(p.lister_name, ''))) <> 'fortune'
),
dedup_fo AS (
  SELECT DISTINCT ON (phone_key)
    phone_key, full_name, what_they_posted
  FROM raw_fo
  WHERE phone_key ~ '^7[0-9]{8}$'
  ORDER BY phone_key, created_at DESC NULLS LAST
),
eligible_fo AS (
  SELECT f.phone_key, f.full_name, f.what_they_posted
  FROM dedup_fo f
  WHERE NOT EXISTS (SELECT 1 FROM outreach_list_numbers o WHERE o.phone_key = f.phone_key)
    AND NOT EXISTS (SELECT 1 FROM call_blocks b WHERE b.phone_key = f.phone_key)
    AND NOT EXISTS (SELECT 1 FROM agent_prospects ap WHERE ap.phone_key = f.phone_key)
    AND NOT EXISTS (SELECT 1 FROM call_attempts ca WHERE ca.phone_key = f.phone_key)
    AND NOT EXISTS (
      SELECT 1 FROM agents a
      WHERE RIGHT(regexp_replace(COALESCE(a.phone, ''), '[^0-9]', '', 'g'), 9) = f.phone_key
         OR RIGHT(regexp_replace(COALESCE(a.whatsapp, ''), '[^0-9]', '', 'g'), 9) = f.phone_key
    )
    AND NOT EXISTS (
      SELECT 1 FROM users u
      WHERE u.marketing_consent_wording_version = 'in_person_pre_2026_10_26'
        AND RIGHT(regexp_replace(COALESCE(u.phone, ''), '[^0-9]', '', 'g'), 9) = f.phone_key
    )
)
INSERT INTO outreach_list_numbers (
  campaign_key, person_key, list_day, full_name, phone, phone_key,
  accepted, lead_source, added_by, added_by_person, list_source, what_they_posted
)
SELECT
  'road_to_1000',
  'shared',
  DATE '2099-01-01',
  e.full_name,
  '+256' || e.phone_key,
  e.phone_key,
  TRUE,
  'found_online',
  'migration_314_5caller_pipeline',
  'found online backfill',
  'found_online_auto',
  e.what_they_posted
FROM eligible_fo e
ON CONFLICT (phone_key) WHERE accepted IS TRUE DO NOTHING;

-- 1b. Backfill any untapped imported short-stay host phones into shared calling reserve
WITH raw_st AS (
  SELECT
    RIGHT(regexp_replace(COALESCE(v.raw_phone, ''), '[^0-9]', '', 'g'), 9) AS phone_key,
    NULLIF(left(regexp_replace(
      CASE WHEN lower(trim(COALESCE(s.host_name, ''))) = 'found online' THEN '' ELSE COALESCE(s.host_name, '') END,
      '\s+', ' ', 'g'
    ), 80), '') AS full_name,
    NULLIF(left(regexp_replace(
      'Short stay: ' || COALESCE(s.title, 'Short stay found online')
      || CASE WHEN COALESCE(s.district, '') <> '' THEN ' (' || s.district || ')' ELSE '' END,
      '\s+', ' ', 'g'
    ), 300), '') AS what_they_posted,
    s.created_at
  FROM st_listing s
  CROSS JOIN LATERAL (VALUES
    (s.host_phone),
    (s.host_whatsapp),
    (s.extra_fields->>'alt_host_phone'),
    (s.extra_fields->>'source_phone'),
    (s.extra_fields->>'lister_phone')
  ) AS v(raw_phone)
  WHERE s.source = 'imported'
    AND v.raw_phone IS NOT NULL
    AND v.raw_phone <> ''
    AND lower(trim(COALESCE(s.host_name, ''))) <> 'fortune'
),
dedup_st AS (
  SELECT DISTINCT ON (phone_key)
    phone_key, full_name, what_they_posted
  FROM raw_st
  WHERE phone_key ~ '^7[0-9]{8}$'
  ORDER BY phone_key, created_at DESC NULLS LAST
),
eligible_st AS (
  SELECT f.phone_key, f.full_name, f.what_they_posted
  FROM dedup_st f
  WHERE NOT EXISTS (SELECT 1 FROM outreach_list_numbers o WHERE o.phone_key = f.phone_key)
    AND NOT EXISTS (SELECT 1 FROM call_blocks b WHERE b.phone_key = f.phone_key)
    AND NOT EXISTS (SELECT 1 FROM agent_prospects ap WHERE ap.phone_key = f.phone_key)
    AND NOT EXISTS (SELECT 1 FROM call_attempts ca WHERE ca.phone_key = f.phone_key)
    AND NOT EXISTS (
      SELECT 1 FROM agents a
      WHERE RIGHT(regexp_replace(COALESCE(a.phone, ''), '[^0-9]', '', 'g'), 9) = f.phone_key
         OR RIGHT(regexp_replace(COALESCE(a.whatsapp, ''), '[^0-9]', '', 'g'), 9) = f.phone_key
    )
    AND NOT EXISTS (
      SELECT 1 FROM users u
      WHERE u.marketing_consent_wording_version = 'in_person_pre_2026_10_26'
        AND RIGHT(regexp_replace(COALESCE(u.phone, ''), '[^0-9]', '', 'g'), 9) = f.phone_key
    )
)
INSERT INTO outreach_list_numbers (
  campaign_key, person_key, list_day, full_name, phone, phone_key,
  accepted, lead_source, added_by, added_by_person, list_source, what_they_posted
)
SELECT
  'road_to_1000',
  'shared',
  DATE '2099-01-01',
  e.full_name,
  '+256' || e.phone_key,
  e.phone_key,
  TRUE,
  'short_stay_found_online',
  'migration_314_5caller_pipeline',
  'found online backfill',
  'short_stay_found_online',
  e.what_they_posted
FROM eligible_st e
ON CONFLICT (phone_key) WHERE accepted IS TRUE DO NOTHING;

-- 2. Ramp up YouTube source drip cadence from 240 min to 120 min (well under 10k/month free quota)
UPDATE source_drip_state
   SET base_interval_minutes = 120,
       current_interval_minutes = LEAST(COALESCE(current_interval_minutes, 120), 120),
       next_run_at = CASE
         WHEN next_run_at IS NOT NULL THEN LEAST(next_run_at, NOW() + INTERVAL '120 minutes')
         ELSE NOW() + INTERVAL '15 minutes'
       END,
       updated_at = NOW()
 WHERE drip_key = 'youtube_source_drip';

-- 3. Cleanly pause the capped X source drip (free-only policy; X API free tier is permanently capped)
UPDATE source_drip_state
   SET enabled = FALSE,
       status = 'paused',
       pause_reason = NULL,
       next_run_at = NULL,
       updated_at = NOW()
 WHERE drip_key = 'x_source_drip';

-- 4. Fix broken source carnelian-properties-uganda (404 handle -> live canonical YouTube channel URL)
UPDATE property_source_registry
   SET source_url = 'https://www.youtube.com/channel/UCGUlH8jHFdTf0hYzIjt6aUQ',
       updated_at = NOW()
 WHERE source_key = 'carnelian-properties-uganda'
   AND source_url = 'https://www.youtube.com/@CarnelianPropertiesuganda';

-- 5. Pause active X/Facebook/Instagram sources (auth-walled / paid API) so free harvesting focuses on YouTube & TikTok
UPDATE property_source_registry
   SET status = 'paused',
       notes = COALESCE(NULLIF(notes, ''), '')
               || CASE WHEN COALESCE(notes, '') = '' THEN '' ELSE ' ' END
               || '[Paused by migration 314: free-only pipeline focuses on public YouTube and TikTok.]',
       updated_at = NOW()
 WHERE platform IN ('x', 'facebook', 'instagram')
   AND status = 'active';

-- 6a. Seed Uganda Source Rotation with public Uganda property & short-stay hashtags and search terms
INSERT INTO uganda_source_rotation_sources (source_key, platform, kind, value, source_url, discovered_from, enabled)
VALUES
  ('tiktok:tag:ugandarealestate', 'tiktok', 'hashtag', '#ugandarealestate', 'https://www.tiktok.com/tag/ugandarealestate', 'migration_314', TRUE),
  ('tiktok:tag:landforsaleinuganda', 'tiktok', 'hashtag', '#landforsaleinuganda', 'https://www.tiktok.com/tag/landforsaleinuganda', 'migration_314', TRUE),
  ('tiktok:tag:housesforsaleinkampala', 'tiktok', 'hashtag', '#housesforsaleinkampala', 'https://www.tiktok.com/tag/housesforsaleinkampala', 'migration_314', TRUE),
  ('tiktok:tag:kampalarentals', 'tiktok', 'hashtag', '#kampalarentals', 'https://www.tiktok.com/tag/kampalarentals', 'migration_314', TRUE),
  ('tiktok:tag:kampalarealestate', 'tiktok', 'hashtag', '#kampalarealestate', 'https://www.tiktok.com/tag/kampalarealestate', 'migration_314', TRUE),
  ('tiktok:tag:plotsforsaleuganda', 'tiktok', 'hashtag', '#plotsforsaleuganda', 'https://www.tiktok.com/tag/plotsforsaleuganda', 'migration_314', TRUE),
  ('tiktok:tag:airbnbkampala', 'tiktok', 'hashtag', '#airbnbkampala', 'https://www.tiktok.com/tag/airbnbkampala', 'migration_314', TRUE),
  ('tiktok:tag:kampalaairbnb', 'tiktok', 'hashtag', '#kampalaairbnb', 'https://www.tiktok.com/tag/kampalaairbnb', 'migration_314', TRUE),
  ('tiktok:tag:airbnbuganda', 'tiktok', 'hashtag', '#airbnbuganda', 'https://www.tiktok.com/tag/airbnbuganda', 'migration_314', TRUE),
  ('tiktok:tag:shortstayuganda', 'tiktok', 'hashtag', '#shortstayuganda', 'https://www.tiktok.com/tag/shortstayuganda', 'migration_314', TRUE),
  ('tiktok:tag:entebbeairbnb', 'tiktok', 'hashtag', '#entebbeairbnb', 'https://www.tiktok.com/tag/entebbeairbnb', 'migration_314', TRUE),
  ('tiktok:tag:jinjaairbnb', 'tiktok', 'hashtag', '#jinjaairbnb', 'https://www.tiktok.com/tag/jinjaairbnb', 'migration_314', TRUE),
  ('tiktok:tag:kampalashortstay', 'tiktok', 'hashtag', '#kampalashortstay', 'https://www.tiktok.com/tag/kampalashortstay', 'migration_314', TRUE),
  ('tiktok:tag:furnishedshortstaykampala', 'tiktok', 'hashtag', '#furnishedshortstaykampala', 'https://www.tiktok.com/tag/furnishedshortstaykampala', 'migration_314', TRUE),
  ('youtube:search:land-for-sale-in-uganda', 'youtube', 'search', 'land for sale in Uganda', '', 'migration_314', TRUE),
  ('youtube:search:house-for-sale-in-kampala', 'youtube', 'search', 'house for sale in Kampala', '', 'migration_314', TRUE),
  ('youtube:search:plots-for-sale-wakiso', 'youtube', 'search', 'plots for sale Wakiso', '', 'migration_314', TRUE),
  ('youtube:search:airbnb-kampala-uganda', 'youtube', 'search', 'Airbnb Kampala Uganda', '', 'migration_314', TRUE),
  ('youtube:search:short-stay-apartment-kampala', 'youtube', 'search', 'short stay apartment Kampala', '', 'migration_314', TRUE),
  ('youtube:search:furnished-apartment-per-night-kampala', 'youtube', 'search', 'furnished apartment per night Kampala', '', 'migration_314', TRUE),
  ('youtube:search:airbnb-entebbe-uganda', 'youtube', 'search', 'Airbnb Entebbe Uganda', '', 'migration_314', TRUE),
  ('youtube:search:short-stay-jinja-uganda', 'youtube', 'search', 'short stay Jinja Uganda', '', 'migration_314', TRUE),
  ('youtube:search:vacation-rental-kampala-uganda', 'youtube', 'search', 'vacation rental Kampala Uganda', '', 'migration_314', TRUE)
ON CONFLICT (source_key) DO NOTHING;

-- 6b. Also seed tracked public YouTube channels from property_harvest_channels into Uganda Source Rotation
INSERT INTO uganda_source_rotation_sources (source_key, platform, kind, value, source_url, discovered_from, enabled)
SELECT
  'youtube:creator:' || c.external_channel_id,
  'youtube',
  'creator',
  left(COALESCE(NULLIF(trim(c.display_name), ''), c.external_channel_id), 200),
  'https://www.youtube.com/channel/' || c.external_channel_id,
  'migration_314_harvest_channels',
  TRUE
FROM property_harvest_channels c
WHERE c.platform = 'youtube'
  AND c.subscription_status = 'tracked'
  AND c.external_channel_id ~ '^UC[A-Za-z0-9_-]{20,}$'
ORDER BY c.newest_post_at DESC NULLS LAST, c.updated_at DESC NULLS LAST
LIMIT 40
ON CONFLICT (source_key) DO NOTHING;

-- 6c. Enable Uganda Source Rotation timer and raise pending pause threshold so rotation runs smoothly
INSERT INTO uganda_source_rotation_settings (
  id, daily_cap, pending_pause_threshold, youtube_daily_unit_budget,
  min_reharvest_hours, sources_per_run, timer_enabled, updated_at
)
VALUES (1, 150, 200, 4500, 24, 12, TRUE, NOW())
ON CONFLICT (id) DO UPDATE
   SET timer_enabled = TRUE,
       pending_pause_threshold = GREATEST(uganda_source_rotation_settings.pending_pause_threshold, 200),
       updated_at = NOW();
