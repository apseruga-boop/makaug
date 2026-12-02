-- Manual rollback for db/migrations/268_bedrooms_from_titles.sql.
-- Not run by scripts/migrate.js. Puts bedrooms back to what it was on every
-- listing the migration filled, from migration_268_bedrooms_from_titles_backup.
-- A listing whose bedrooms somebody has changed since (it no longer holds the
-- number the migration wrote) is left as they left it. updated_at is not
-- touched. The backup table is kept.
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '120s';

DO $rollback$
DECLARE
  v_has_trigger boolean;
  v_restored int := 0;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'bedrooms_from_titles_268 rollback skipped country_not_ug';
    RETURN;
  END IF;
  IF to_regclass('migration_268_bedrooms_from_titles_backup') IS NULL THEN
    RAISE NOTICE 'bedrooms_from_titles_268 rollback skipped no_backup';
    RETURN;
  END IF;

  CREATE TEMP TABLE bedrooms_from_titles_268_rollback_ids ON COMMIT DROP AS
  SELECT b.property_id
  FROM migration_268_bedrooms_from_titles_backup b
  JOIN properties p ON p.id = b.property_id
  WHERE b.rolled_back_at IS NULL
    AND p.bedrooms = b.new_bedrooms;

  SELECT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_properties_updated_at'
      AND tgrelid = 'properties'::regclass
      AND NOT tgisinternal
  ) INTO v_has_trigger;
  IF v_has_trigger THEN
    ALTER TABLE properties DISABLE TRIGGER trg_properties_updated_at;
  END IF;

  UPDATE properties p
  SET bedrooms = b.before_bedrooms
  FROM migration_268_bedrooms_from_titles_backup b
  JOIN bedrooms_from_titles_268_rollback_ids r ON r.property_id = b.property_id
  WHERE p.id = b.property_id;

  GET DIAGNOSTICS v_restored = ROW_COUNT;

  UPDATE migration_268_bedrooms_from_titles_backup b
  SET rolled_back_at = clock_timestamp()
  FROM bedrooms_from_titles_268_rollback_ids r
  WHERE b.property_id = r.property_id;

  IF v_has_trigger THEN
    ALTER TABLE properties ENABLE TRIGGER trg_properties_updated_at;
  END IF;

  RAISE NOTICE 'bedrooms_from_titles_268 rollback restored %', v_restored;
END;
$rollback$;
