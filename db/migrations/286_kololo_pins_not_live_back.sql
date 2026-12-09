-- 286: the Kololo pins of listings that are not live go back (Arthur, 8 Dec 2026).
--
-- Migration 285 moved every Kololo listing that sat on Ntinda's centre
-- (0.356, 32.612) to Kololo hill (0.33, 32.595): 120 of them, of which only
-- 37 were live. Arthur asked for the ones that are not live (rejected, hidden,
-- deleted, drafts) to be put back where they were, and for the live ones to
-- stay on Kololo.
--
-- Each listing moved by 285 that is not live now, and is still on the point
-- 285 put it on, gets its old pin back from migration_285_kololo_map_pins_backup,
-- loses the map_pin_corrected_* notes 285 added, and its backup row is marked
-- rolled back (so scripts/rollback-285-kololo-map-pins.sql leaves it alone).
-- Live means what the site shows: approved, live or published, or sold in
-- the last seven days. A listing somebody has moved since is left where it is.
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '30s';

DO $kololo_back$
DECLARE
  v_restored int := 0;
  v_at timestamptz := clock_timestamp();
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'kololo_pins_not_live_back_286 skipped country_not_ug';
    RETURN;
  END IF;
  IF to_regclass('migration_285_kololo_map_pins_backup') IS NULL THEN
    RAISE NOTICE 'kololo_pins_not_live_back_286 skipped no_backup_table';
    RETURN;
  END IF;

  WITH back AS (
    UPDATE properties p
       SET latitude = b.old_latitude,
           longitude = b.old_longitude,
           extra_fields = COALESCE(p.extra_fields, '{}'::jsonb)
             - 'map_pin_corrected_from' - 'map_pin_corrected_reason' - 'map_pin_corrected_at',
           updated_at = v_at
      FROM migration_285_kololo_map_pins_backup b
     WHERE b.property_id = p.id
       AND b.rolled_back_at IS NULL
       AND ROUND(p.latitude::numeric, 3) = 0.33
       AND ROUND(p.longitude::numeric, 3) = 32.595
       AND NOT (
         LOWER(COALESCE(p.status, '')) IN ('approved', 'live', 'published')
         OR (LOWER(COALESCE(p.status, '')) = 'sold' AND p.sold_at >= NOW() - INTERVAL '7 days')
       )
    RETURNING p.id
  )
  UPDATE migration_285_kololo_map_pins_backup b
     SET rolled_back_at = v_at
    FROM back
   WHERE b.property_id = back.id;

  GET DIAGNOSTICS v_restored = ROW_COUNT;
  RAISE NOTICE 'kololo_pins_not_live_back_286 restored %', v_restored;
END
$kololo_back$;
