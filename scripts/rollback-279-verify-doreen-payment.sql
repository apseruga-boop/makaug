-- Manual rollback for db/migrations/279_verify_doreen_payment.sql.
-- Not run by scripts/migrate.js. Restores the verification columns on
-- the one revenue entry this migration marked verified, from the
-- before-row snapshot. If staff changed verification after the
-- migration (verified_at, verified_by, verified_status, verification
-- source or note no longer match the after-row snapshot), the row is
-- left as staff left it. The backup table is kept.
--
-- Run inside a transaction after SELECT set_config('app.country_code', 'UG', true);
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '30s';

DO $rollback$
DECLARE
  v_restored int := 0;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'verify_doreen_payment_279 rollback skipped country_not_ug';
    RETURN;
  END IF;
  IF to_regclass('public.migration_279_verify_doreen_payment_backup') IS NULL THEN
    RAISE NOTICE 'verify_doreen_payment_279 rollback skipped no_backup';
    RETURN;
  END IF;

  UPDATE revenue_entries e
     SET verified_status = COALESCE(b.before_row->>'verified_status', 'unverified'),
         verified_by = b.before_row->>'verified_by',
         verified_at = (b.before_row->>'verified_at')::timestamptz,
         verification_source = b.before_row->>'verification_source',
         note = b.before_row->>'note'
    FROM migration_279_verify_doreen_payment_backup b
   WHERE e.id = b.entry_id
     AND b.rolled_back_at IS NULL
     AND b.after_row IS NOT NULL
     AND e.verified_status IS NOT DISTINCT FROM (b.after_row->>'verified_status')
     AND e.verified_by IS NOT DISTINCT FROM (b.after_row->>'verified_by')
     AND e.verified_at IS NOT DISTINCT FROM (b.after_row->>'verified_at')::timestamptz
     AND e.verification_source IS NOT DISTINCT FROM (b.after_row->>'verification_source')
     AND e.note IS NOT DISTINCT FROM (b.after_row->>'note');

  GET DIAGNOSTICS v_restored = ROW_COUNT;

  UPDATE migration_279_verify_doreen_payment_backup b
     SET rolled_back_at = clock_timestamp()
   WHERE b.rolled_back_at IS NULL
     AND EXISTS (
       SELECT 1
         FROM revenue_entries e
        WHERE e.id = b.entry_id
          AND e.verified_at IS NOT DISTINCT FROM (b.before_row->>'verified_at')::timestamptz
          AND e.verified_by IS NOT DISTINCT FROM (b.before_row->>'verified_by')
     );

  RAISE NOTICE 'verify_doreen_payment_279 rolled_back %', v_restored;
END;
$rollback$;
