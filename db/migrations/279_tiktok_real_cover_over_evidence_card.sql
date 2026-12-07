-- Make the real TikTok cover the picture where the grey evidence card still leads.
--
-- Arthur, 7 Dec 2026: TikTok listings in the review list showed the grey
-- "makaug | found-online source evidence" card instead of the TikTok cover.
--
-- Cause: the importer saved the grey card as the primary picture and added the
-- real cover frame (slot harvest_cover_frame, on media.makaug.com) behind it.
-- The cover job skips listings that already have a real hosted picture, so
-- nothing ever swapped them. Migration 255 fixed the older batch by hand; this
-- is the same fix for the newer batch. The importer is fixed in the same PR.
--
-- Per found-online listing with NO agent that has BOTH a primary evidence card
-- AND a real hosted still: the first real still becomes primary, every other
-- real picture becomes non-primary, and the evidence card moves to the back.
-- Nothing is deleted. Status, text and price are not touched. Listings that
-- belong to an agent (so never Fortune's or any in-person-consent user's) are
-- left alone. Idempotent: afterwards no evidence card is primary on these
-- listings, so a rerun selects nothing.
-- Expected at writing (read-only dry run): 107 listings
-- (58 pending, 45 approved, 4 rejected).
--
-- Rollback: scripts/rollback-279-tiktok-real-cover.sql

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS migration_279_cover_backup (
  image_id UUID PRIMARY KEY,
  property_id UUID NOT NULL,
  old_is_primary BOOLEAN,
  old_sort_order INTEGER,
  backed_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TEMP TABLE m279_targets ON COMMIT DROP AS
SELECT t.property_id, t.still_id
  FROM (
    SELECT p.id AS property_id,
           (SELECT f.id
              FROM property_images f
             WHERE f.property_id = p.id
               AND f.url ~* '^https://media\.makaug\.com/.+'
               AND COALESCE(f.slot_key, '') NOT IN ('source_evidence_card', 'land_size_guide_illustration')
               AND f.url !~* 'photo-1560518883-ce09059eeffa|image[ _-]*pending|tiktokcdn|byteimg'
               AND COALESCE(f.room_label, '') !~* 'image[ _-]*pending'
             ORDER BY f.sort_order ASC, f.created_at ASC
             LIMIT 1) AS still_id
      FROM properties p
     WHERE p.agent_id IS NULL
       AND COALESCE(p.extra_fields->>'found_online', '') = 'true'
       AND EXISTS (
         SELECT 1 FROM property_images ev
          WHERE ev.property_id = p.id
            AND ev.slot_key = 'source_evidence_card'
            AND ev.is_primary
       )
  ) t
 WHERE t.still_id IS NOT NULL;

INSERT INTO migration_279_cover_backup (image_id, property_id, old_is_primary, old_sort_order)
SELECT i.id, i.property_id, i.is_primary, i.sort_order
  FROM property_images i
  JOIN m279_targets t ON t.property_id = i.property_id
ON CONFLICT (image_id) DO NOTHING;

-- Evidence card to the back, not primary.
UPDATE property_images ev
   SET is_primary = false,
       sort_order = mx.max_sort + 1
  FROM m279_targets t
  JOIN (SELECT property_id, MAX(COALESCE(sort_order, 0)) AS max_sort
          FROM property_images GROUP BY property_id) mx
    ON mx.property_id = t.property_id
 WHERE ev.property_id = t.property_id
   AND ev.slot_key = 'source_evidence_card';

-- Only the real still is primary.
UPDATE property_images i
   SET is_primary = (i.id = t.still_id)
  FROM m279_targets t
 WHERE i.property_id = t.property_id
   AND COALESCE(i.slot_key, '') <> 'source_evidence_card';

DO $$
DECLARE n INTEGER;
BEGIN
  SELECT COUNT(*) INTO n FROM m279_targets;
  RAISE NOTICE 'migration 279: real cover made first on % listings', n;
END $$;
