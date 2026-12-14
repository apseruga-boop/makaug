-- Undo migration 293: put description, title, listing_type and property_type
-- back exactly as they were, from cleanup_20261214_listing_text_backup.
-- Only rows that still hold exactly what 293 wrote are restored, so a later
-- staff edit is not overwritten. Latitude and longitude are never written.
-- Not run by the migration runner; run by hand only if 293 must be undone.
BEGIN;
DO $rb$
DECLARE n int; m int; latbad int;
BEGIN
  UPDATE properties p
     SET description = b.before_description,
         title = b.before_title,
         listing_type = b.before_listing_type,
         property_type = b.before_property_type
    FROM cleanup_20261214_listing_text_backup b
   WHERE p.id = b.property_id
     AND b.applied_at IS NOT NULL
     AND p.description IS NOT DISTINCT FROM b.after_description
     AND p.title IS NOT DISTINCT FROM b.after_title
     AND p.listing_type IS NOT DISTINCT FROM b.after_listing_type
     AND p.property_type IS NOT DISTINCT FROM b.after_property_type;
  GET DIAGNOSTICS n = ROW_COUNT;
  SELECT count(*) INTO m FROM cleanup_20261214_listing_text_backup WHERE applied_at IS NOT NULL;
  SELECT count(*) INTO latbad FROM properties p JOIN cleanup_20261214_listing_text_backup b ON b.property_id = p.id
   WHERE p.latitude IS DISTINCT FROM b.before_latitude OR p.longitude IS DISTINCT FROM b.before_longitude;
  UPDATE cleanup_20261214_listing_text_backup SET rolled_back_at = now() WHERE applied_at IS NOT NULL;
  RAISE NOTICE 'rollback 293: restored % of % rows; rows with changed lat/lng: %', n, m, latbad;
END
$rb$;
COMMIT;
