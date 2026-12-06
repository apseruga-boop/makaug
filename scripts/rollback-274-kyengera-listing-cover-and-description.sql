-- Manual rollback for db/migrations/274_kyengera_listing_cover_and_description.sql.
-- Not run by scripts/migrate.js. Puts back the description, extra_fields and
-- photo order/cover from migration_274_kyengera_listing_backup and deletes the
-- moderation event the migration added. If somebody has edited the listing
-- since (its description is no longer the migration's), it is left alone.
-- The backup table is kept.
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '120s';

DO $rollback$
DECLARE
  b migration_274_kyengera_listing_backup%ROWTYPE;
BEGIN
  IF to_regclass('migration_274_kyengera_listing_backup') IS NULL THEN
    RAISE NOTICE 'kyengera_listing_274 rollback skipped no_backup';
    RETURN;
  END IF;
  SELECT * INTO b FROM migration_274_kyengera_listing_backup WHERE rolled_back_at IS NULL LIMIT 1;
  IF NOT FOUND THEN
    RAISE NOTICE 'kyengera_listing_274 rollback skipped nothing_to_roll_back';
    RETURN;
  END IF;
  IF (SELECT description FROM properties WHERE id = b.property_id) IS DISTINCT FROM b.after_description THEN
    RAISE NOTICE 'kyengera_listing_274 rollback skipped edited_since';
    RETURN;
  END IF;

  UPDATE property_images i
     SET sort_order = (img->>'sort_order')::int,
         is_primary = (img->>'is_primary')::boolean
    FROM jsonb_array_elements(b.before_images) AS img
   WHERE i.property_id = b.property_id AND i.id = (img->>'id')::uuid;

  UPDATE properties
     SET description = b.before_description,
         extra_fields = b.before_extra_fields,
         updated_at = NOW()
   WHERE id = b.property_id;

  DELETE FROM property_moderation_events
   WHERE id = b.event_id AND property_id = b.property_id AND action = 'migration_274_cover_and_description';

  UPDATE migration_274_kyengera_listing_backup SET rolled_back_at = NOW() WHERE property_id = b.property_id;
  RAISE NOTICE 'kyengera_listing_274 rolled back';
END
$rollback$;
