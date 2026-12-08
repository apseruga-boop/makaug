-- Manual rollback for db/migrations/285_kololo_map_pins.sql.
-- Not run by scripts/migrate.js. Puts each moved Kololo listing back on the pin
-- it had before (from migration_285_kololo_map_pins_backup), unless somebody
-- has moved it again since (it is no longer on 0.33, 32.595), in which case it
-- is left where they put it. The backup table is kept.
--
-- Run inside a transaction after SELECT set_config('app.country_code', 'UG', true);
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '30s';

DO $rollback$
DECLARE
  v_restored int := 0;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'kololo_map_pins_285 rollback skipped country_not_ug';
    RETURN;
  END IF;

  UPDATE properties p
     SET latitude = b.old_latitude,
         longitude = b.old_longitude,
         extra_fields = COALESCE(p.extra_fields, '{}'::jsonb)
           - 'map_pin_corrected_from' - 'map_pin_corrected_reason' - 'map_pin_corrected_at',
         updated_at = clock_timestamp()
    FROM migration_285_kololo_map_pins_backup b
   WHERE b.property_id = p.id
     AND b.rolled_back_at IS NULL
     AND ROUND(p.latitude::numeric, 3) = 0.33
     AND ROUND(p.longitude::numeric, 3) = 32.595;

  GET DIAGNOSTICS v_restored = ROW_COUNT;

  UPDATE migration_285_kololo_map_pins_backup
     SET rolled_back_at = clock_timestamp()
   WHERE rolled_back_at IS NULL;

  RAISE NOTICE 'kololo_map_pins_285 rollback restored %', v_restored;
END
$rollback$;
