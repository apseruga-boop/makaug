-- Undo migration 255: put every picture's is_primary and sort_order back
-- exactly as they were, from migration_255_cover_backup. Nothing was deleted,
-- so nothing needs re-adding. For ONE listing add
-- "AND b.property_id = '<uuid>'" to the UPDATE.
BEGIN;
UPDATE property_images i
   SET is_primary = b.old_is_primary,
       sort_order = b.old_sort_order
  FROM migration_255_cover_backup b
 WHERE i.id = b.image_id;
COMMIT;
