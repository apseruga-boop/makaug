-- Manual rollback for db/migrations/281_lift_one_agent_migration_280_block.sql.
-- Not run by scripts/migrate.js. Puts the one call_blocks row back to
-- active, from the before-row snapshot, and restores agent_prospects
-- do_not_contact if this migration cleared it. If King or the app has
-- since changed the block (removed_at, removed_by or removed_note no
-- longer match the after-row snapshot), the row is left as they left
-- it. The backup table is kept.
--
-- Run inside a transaction after SELECT set_config('app.country_code', 'UG', true);
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '30s';

DO $rollback$
DECLARE
  v_restored int := 0;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'lift_one_agent_block_281 rollback skipped country_not_ug';
    RETURN;
  END IF;
  IF to_regclass('public.migration_281_lift_one_agent_block_backup') IS NULL THEN
    RAISE NOTICE 'lift_one_agent_block_281 rollback skipped no_backup';
    RETURN;
  END IF;

  UPDATE call_blocks c
     SET removed_at = (b.before_block->>'removed_at')::timestamptz,
         removed_by = b.before_block->>'removed_by',
         removed_note = b.before_block->>'removed_note'
    FROM migration_281_lift_one_agent_block_backup b
   WHERE c.phone_key = b.phone_key
     AND b.rolled_back_at IS NULL
     AND b.after_block IS NOT NULL
     AND c.removed_at IS NOT DISTINCT FROM (b.after_block->>'removed_at')::timestamptz
     AND c.removed_by IS NOT DISTINCT FROM (b.after_block->>'removed_by')
     AND c.removed_note IS NOT DISTINCT FROM (b.after_block->>'removed_note');

  GET DIAGNOSTICS v_restored = ROW_COUNT;

  UPDATE agent_prospects p
     SET do_not_contact = COALESCE(b.before_prospect_dnc, p.do_not_contact)
    FROM migration_281_lift_one_agent_block_backup b
   WHERE p.phone_key = b.phone_key
     AND b.rolled_back_at IS NULL
     AND b.before_prospect_dnc IS DISTINCT FROM b.after_prospect_dnc
     AND p.do_not_contact IS NOT DISTINCT FROM b.after_prospect_dnc;

  UPDATE migration_281_lift_one_agent_block_backup b
     SET rolled_back_at = clock_timestamp()
   WHERE b.rolled_back_at IS NULL
     AND EXISTS (
       SELECT 1
         FROM call_blocks c
        WHERE c.phone_key = b.phone_key
          AND c.removed_at IS NOT DISTINCT FROM (b.before_block->>'removed_at')::timestamptz
          AND c.removed_by IS NOT DISTINCT FROM (b.before_block->>'removed_by')
     );

  RAISE NOTICE 'lift_one_agent_block_281 rolled_back %', v_restored;
END;
$rollback$;
