-- Undo the covers saved by services/shortStayCoverService.js.
-- Run by hand; deploy does not run it. Removes the photo rows captioned
-- 'Cover saved from the post', makes the first remaining photo of each stay
-- primary again, and clears the stay_cover_* notes. Nothing else changes.
BEGIN;
DELETE FROM st_listing_media WHERE caption = 'Cover saved from the post';
UPDATE st_listing_media m SET is_primary = TRUE
 WHERE m.id IN (
   SELECT DISTINCT ON (listing_id) id FROM st_listing_media x
    WHERE NOT EXISTS (SELECT 1 FROM st_listing_media y WHERE y.listing_id = x.listing_id AND y.is_primary)
    ORDER BY listing_id, sort_order, created_at);
UPDATE st_listing SET extra_fields = extra_fields
  - 'stay_cover_status' - 'stay_cover_url' - 'stay_cover_source' - 'stay_cover_source_url'
  - 'stay_cover_saved_at' - 'stay_cover_error' - 'stay_cover_attempts' - 'stay_cover_attempted_at'
 WHERE extra_fields ? 'stay_cover_status';
COMMIT;
