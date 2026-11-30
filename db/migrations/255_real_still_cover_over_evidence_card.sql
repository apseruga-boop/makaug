-- Make the real video still the cover where the grey evidence card still leads.
--
-- Arthur, 30 Nov 2026 05:29 UK (via Fisher's question card, "Yes, go ahead"):
-- make the real still the cover on all 178, with a backup and a way to undo it.
--
-- Cause: older found-online imports (e.g. MK-20261119-B6E4DC, -B292FC) carry a
-- grey "makaug | found-online source evidence" SVG as their primary picture
-- (slot source_evidence_card) and also a real still on media.makaug.com (e.g.
-- slot harvest_cover_frame). Pages order pictures by is_primary DESC,
-- sort_order, so the grey card shows first. The TikTok cover job (253) skips
-- these because a real hosted still already exists.
--
-- Fix, per listing that has BOTH an evidence card as primary AND a real hosted
-- still: the first real still becomes primary; every other picture becomes
-- non-primary; the evidence card moves to the back. Nothing is deleted.
-- Listing status, text and price are not touched. Idempotent: after it runs,
-- no evidence card is primary on these listings, so a rerun selects nothing.
-- Expected at writing (read-only dry run): 178 listings (74 approved,
-- 75 pending, 29 rejected).
--
-- Rollback: scripts/rollback-255-real-still-cover.sql

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS migration_255_cover_backup (
  image_id UUID PRIMARY KEY,
  property_id UUID NOT NULL,
  old_is_primary BOOLEAN,
  old_sort_order INTEGER,
  backed_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TEMP TABLE m255_targets ON COMMIT DROP AS
SELECT t.property_id, t.still_id
  FROM (
    SELECT p.id AS property_id,
           (SELECT f.id
              FROM property_images f
             WHERE f.property_id = p.id
               AND f.url ~* '^https://media\.makaug\.com/.+'
               AND COALESCE(f.slot_key, '') <> 'source_evidence_card'
               AND f.url !~* 'photo-1560518883-ce09059eeffa|image[ _-]*pending|tiktokcdn|byteimg'
               AND COALESCE(f.room_label, '') !~* 'image[ _-]*pending'
             ORDER BY f.sort_order ASC, f.created_at ASC
             LIMIT 1) AS still_id
      FROM properties p
     WHERE EXISTS (
       SELECT 1 FROM property_images ev
        WHERE ev.property_id = p.id
          AND ev.slot_key = 'source_evidence_card'
          AND ev.is_primary
     )
  ) t
 WHERE t.still_id IS NOT NULL;

INSERT INTO migration_255_cover_backup (image_id, property_id, old_is_primary, old_sort_order)
SELECT i.id, i.property_id, i.is_primary, i.sort_order
  FROM property_images i
  JOIN m255_targets t ON t.property_id = i.property_id
ON CONFLICT (image_id) DO NOTHING;

-- Evidence card to the back, not primary.
UPDATE property_images ev
   SET is_primary = false,
       sort_order = mx.max_sort + 1
  FROM m255_targets t
  JOIN (SELECT property_id, MAX(COALESCE(sort_order, 0)) AS max_sort
          FROM property_images GROUP BY property_id) mx
    ON mx.property_id = t.property_id
 WHERE ev.property_id = t.property_id
   AND ev.slot_key = 'source_evidence_card';

-- Only the real still is primary.
UPDATE property_images i
   SET is_primary = (i.id = t.still_id)
  FROM m255_targets t
 WHERE i.property_id = t.property_id
   AND COALESCE(i.slot_key, '') <> 'source_evidence_card';

DO $$
DECLARE n INTEGER;
BEGIN
  SELECT COUNT(*) INTO n FROM m255_targets;
  RAISE NOTICE 'migration 255: real still made cover on % listings', n;
END $$;
