-- Undo migration 256: put each re-slotted still back to its old slot_key.
BEGIN;
UPDATE property_images i
   SET slot_key = b.old_slot_key
  FROM migration_256_slot_backup b
 WHERE i.id = b.image_id;
COMMIT;
