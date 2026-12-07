-- Manual rollback for db/migrations/282_approve_one_pending_agent.sql.
-- Not run by scripts/migrate.js. Restores status, approved_at, approved_by,
-- approved_by_name, paid_awaiting_approval_at and updated_at on the one
-- agent this migration approved, from the before-row snapshot. If staff
-- have since changed those columns (they no longer match the after-row
-- snapshot), the row is left as staff left it. paid_until and listings
-- were not changed and are not touched. The audit log row is left in
-- place. The backup table is kept.
--
-- Run inside a transaction after SELECT set_config('app.country_code', 'UG', true);
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '30s';

DO $rollback$
DECLARE
  v_restored int := 0;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'approve_one_agent_282 rollback skipped country_not_ug';
    RETURN;
  END IF;
  IF to_regclass('public.migration_282_approve_one_agent_backup') IS NULL THEN
    RAISE NOTICE 'approve_one_agent_282 rollback skipped no_backup';
    RETURN;
  END IF;

  UPDATE agents a
     SET status = b.before_row->>'status',
         approved_at = (b.before_row->>'approved_at')::timestamptz,
         approved_by = (b.before_row->>'approved_by')::uuid,
         approved_by_name = b.before_row->>'approved_by_name',
         paid_awaiting_approval_at = (b.before_row->>'paid_awaiting_approval_at')::timestamptz,
         updated_at = (b.before_row->>'updated_at')::timestamptz
    FROM migration_282_approve_one_agent_backup b
   WHERE a.id = b.agent_id
     AND b.rolled_back_at IS NULL
     AND b.after_row IS NOT NULL
     AND a.status IS NOT DISTINCT FROM (b.after_row->>'status')
     AND a.approved_at IS NOT DISTINCT FROM (b.after_row->>'approved_at')::timestamptz
     AND a.approved_by IS NOT DISTINCT FROM (b.after_row->>'approved_by')::uuid
     AND a.approved_by_name IS NOT DISTINCT FROM (b.after_row->>'approved_by_name')
     AND a.paid_awaiting_approval_at IS NOT DISTINCT FROM (b.after_row->>'paid_awaiting_approval_at')::timestamptz
     AND a.updated_at IS NOT DISTINCT FROM (b.after_row->>'updated_at')::timestamptz
     AND a.paid_until IS NOT DISTINCT FROM (b.before_row->>'paid_until')::date;

  GET DIAGNOSTICS v_restored = ROW_COUNT;

  UPDATE migration_282_approve_one_agent_backup b
     SET rolled_back_at = clock_timestamp()
   WHERE b.rolled_back_at IS NULL
     AND EXISTS (
       SELECT 1
         FROM agents a
        WHERE a.id = b.agent_id
          AND a.status IS NOT DISTINCT FROM (b.before_row->>'status')
          AND a.approved_at IS NOT DISTINCT FROM (b.before_row->>'approved_at')::timestamptz
     );

  RAISE NOTICE 'approve_one_agent_282 rolled_back %', v_restored;
END;
$rollback$;
