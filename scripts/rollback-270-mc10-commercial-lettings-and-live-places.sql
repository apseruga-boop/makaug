-- Manual rollback for db/migrations/270_mc10_commercial_lettings_and_live_places.sql.
-- Not run by scripts/migrate.js. Puts transaction_type, price_period,
-- description and extra_fields back from migration_270_mc10_backup. A listing
-- somebody has changed since (extra_fields no longer carries the mc10_270
-- marker from this run) is left as they left it. The backup table is kept.
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '120s';

DO $rollback$
DECLARE
  v_restored int := 0;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'mc10_270 rollback skipped country_not_ug';
    RETURN;
  END IF;
  IF to_regclass('migration_270_mc10_backup') IS NULL THEN
    RAISE NOTICE 'mc10_270 rollback skipped no_backup';
    RETURN;
  END IF;

  UPDATE properties p
  SET transaction_type = b.before_row->>'transaction_type',
      price_period = b.before_row->>'price_period',
      description = b.before_row->>'description',
      extra_fields = coalesce(b.before_row->'extra_fields', '{}'::jsonb)
  FROM migration_270_mc10_backup b
  WHERE b.property_id = p.id
    AND b.rolled_back_at IS NULL
    AND (p.extra_fields->'mc10_270'->>'applied_at')::timestamptz = b.applied_at;
  GET DIAGNOSTICS v_restored = ROW_COUNT;

  UPDATE migration_270_mc10_backup b
  SET rolled_back_at = clock_timestamp()
  WHERE b.rolled_back_at IS NULL
    AND EXISTS (SELECT 1 FROM properties p WHERE p.id = b.property_id AND NOT (coalesce(p.extra_fields, '{}'::jsonb) ? 'mc10_270'));

  RAISE NOTICE 'mc10_270 rollback restored %', v_restored;
END;
$rollback$;
