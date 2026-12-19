BEGIN;
UPDATE properties p
   SET latitude = b.old_latitude,
       longitude = b.old_longitude,
       extra_fields = b.extra_fields
  FROM map_pin_cleanup_20261219_backup b
 WHERE p.id = b.property_id
   AND b.rolled_back_at IS NULL
   AND p.extra_fields->'coords_fix'->>'batch' = 'map-pin-cleanup-2026-12-19';
UPDATE map_pin_cleanup_20261219_backup SET rolled_back_at = NOW() WHERE rolled_back_at IS NULL;
COMMIT;
