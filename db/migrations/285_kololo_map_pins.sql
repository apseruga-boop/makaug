-- 285: Kololo listings off Ntinda's centre (Arthur, 8 Dec 2026).
--
-- The place catalogue had Kololo at 0.356, 32.612, which is Ntinda's centre
-- (utils/ugandaLocationRegistry.js, utils/ugandaLocationOverrides.js). Every
-- Kololo listing placed by its area was put there: on the map they sat in
-- Ntinda, and the WhatsApp assistant offered two Kololo offices to somebody in
-- Ntinda as "100 m from Ntinda". The catalogue now has Kololo hill, 0.33,
-- 32.595; this moves the pins that were put on the wrong point.
--
-- Only listings whose area is Kololo and whose pin is exactly that point
-- (to three decimals) are moved. A pin anywhere else, set by a person, a map
-- search or the lister, is left alone. Nothing else on the listing changes.
--
-- Backup: migration_285_kololo_map_pins_backup (id, the old pin, when).
-- Rollback: scripts/rollback-285-kololo-map-pins.sql
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS migration_285_kololo_map_pins_backup (
  property_id uuid PRIMARY KEY,
  old_latitude numeric,
  old_longitude numeric,
  applied_at timestamptz NOT NULL,
  rolled_back_at timestamptz
);

DO $kololo$
DECLARE
  v_applied timestamptz := clock_timestamp();
  v_moved int;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'kololo_map_pins_285 skipped country_not_ug';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM migration_285_kololo_map_pins_backup) THEN
    RAISE NOTICE 'kololo_map_pins_285 skipped already_recorded';
    RETURN;
  END IF;

  INSERT INTO migration_285_kololo_map_pins_backup (property_id, old_latitude, old_longitude, applied_at)
  SELECT p.id, p.latitude, p.longitude, v_applied
    FROM properties p
   WHERE LOWER(TRIM(COALESCE(p.area, ''))) = 'kololo'
     AND ROUND(p.latitude::numeric, 3) = 0.356
     AND ROUND(p.longitude::numeric, 3) = 32.612;

  UPDATE properties p
     SET latitude = 0.33,
         longitude = 32.595,
         extra_fields = COALESCE(p.extra_fields, '{}'::jsonb) || jsonb_build_object(
           'map_pin_corrected_from', p.latitude::text || ',' || p.longitude::text,
           'map_pin_corrected_reason', 'kololo_centre_was_ntinda',
           'map_pin_corrected_at', v_applied),
         updated_at = v_applied
    FROM migration_285_kololo_map_pins_backup b
   WHERE b.property_id = p.id
     AND b.applied_at = v_applied;

  GET DIAGNOSTICS v_moved = ROW_COUNT;
  RAISE NOTICE 'kololo_map_pins_285 moved %', v_moved;
END
$kololo$;
