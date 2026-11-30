-- Show the real video still on the public page for the 178 listings fixed in 255.
--
-- Arthur, 30 Nov 2026 05:36 UK: "Yes, show the real stills publicly on those
-- listings".
--
-- Migration 255 made the real still (on media.makaug.com) the first picture,
-- but public pages only show found-online pictures whose slot_key starts with
-- video_still_ / video_key_frame_ / video_recovery_still_
-- (utils/foundOnlinePublicImages.js). These stills were saved as
-- slot harvest_cover_frame, so public pages showed no photo.
--
-- This re-slots ONLY the primary still that 255 picked on each listing it
-- backed up (migration_255_cover_backup) to video_still_harvest_cover.
-- URL, order, status, text and price are untouched. Idempotent.
--
-- Rollback: scripts/rollback-256-public-real-still-slot.sql

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS migration_256_slot_backup (
  image_id UUID PRIMARY KEY,
  property_id UUID NOT NULL,
  old_slot_key TEXT,
  backed_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TEMP TABLE m256_targets ON COMMIT DROP AS
SELECT i.id AS image_id, i.property_id, i.slot_key
  FROM property_images i
 WHERE i.is_primary
   AND i.slot_key = 'harvest_cover_frame'
   AND i.url ~* '^https://media\.makaug\.com/.+'
   AND i.property_id IN (SELECT DISTINCT property_id FROM migration_255_cover_backup);

INSERT INTO migration_256_slot_backup (image_id, property_id, old_slot_key)
SELECT image_id, property_id, slot_key FROM m256_targets
ON CONFLICT (image_id) DO NOTHING;

UPDATE property_images i
   SET slot_key = 'video_still_harvest_cover'
  FROM m256_targets t
 WHERE i.id = t.image_id;

DO $$
DECLARE n INTEGER;
BEGIN
  SELECT COUNT(*) INTO n FROM m256_targets;
  RAISE NOTICE 'migration 256: % stills made public', n;
END $$;
