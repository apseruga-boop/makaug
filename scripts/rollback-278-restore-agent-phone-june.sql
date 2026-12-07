-- Manual rollback for db/migrations/278_restore_agent_phone_june_found_online.sql.
-- Not run by scripts/migrate.js. Re-hides the listings this migration
-- restored, using the hidden-row snapshot taken before the restore, and
-- deletes the restore audit event. A listing that staff edited after the
-- restore (status no longer the restored live status, or updated_at no
-- longer equals the restored updated_at) is left as staff left it. The
-- backup table is kept.
--
-- Run inside a transaction after SELECT set_config('app.country_code', 'UG', true);
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '180s';

DO $rollback$
DECLARE
  v_has_trigger boolean;
  v_hidden int := 0;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'restore_agent_phone_june_278 rollback skipped country_not_ug';
    RETURN;
  END IF;
  IF to_regclass('public.migration_278_restore_agent_phone_june_backup') IS NULL THEN
    RAISE NOTICE 'restore_agent_phone_june_278 rollback skipped no_backup';
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_properties_updated_at'
      AND tgrelid = 'properties'::regclass
      AND NOT tgisinternal
  ) INTO v_has_trigger;

  CREATE TEMP TABLE restore_agent_phone_june_278_rollback_ids ON COMMIT DROP AS
  SELECT b.property_id
  FROM migration_278_restore_agent_phone_june_backup b
  JOIN properties p ON p.id = b.property_id
  WHERE b.rolled_back_at IS NULL
    AND p.status = b.restored_status
    AND p.updated_at IS NOT DISTINCT FROM b.restored_updated_at
    AND NOT (COALESCE(p.extra_fields, '{}'::jsonb) ? 'hide_june_found_online_277');

  IF v_has_trigger THEN
    ALTER TABLE properties DISABLE TRIGGER trg_properties_updated_at;
  END IF;

  DELETE FROM property_moderation_events e
  USING migration_278_restore_agent_phone_june_backup b
  JOIN restore_agent_phone_june_278_rollback_ids r ON r.property_id = b.property_id
  WHERE e.id = b.event_id
    AND e.property_id = b.property_id
    AND e.action = 'june_found_online_restored_agent_phone';

  UPDATE properties p
  SET status = 'hidden',
      moderation_reason = b.hidden_row->>'moderation_reason',
      extra_fields = COALESCE(b.hidden_row->'extra_fields', '{}'::jsonb),
      updated_at = COALESCE((b.hidden_row->>'updated_at')::timestamptz, p.updated_at)
  FROM migration_278_restore_agent_phone_june_backup b
  JOIN restore_agent_phone_june_278_rollback_ids r ON r.property_id = b.property_id
  WHERE p.id = b.property_id;

  GET DIAGNOSTICS v_hidden = ROW_COUNT;

  UPDATE migration_278_restore_agent_phone_june_backup b
  SET rolled_back_at = clock_timestamp()
  FROM restore_agent_phone_june_278_rollback_ids r
  WHERE b.property_id = r.property_id;

  IF v_has_trigger THEN
    ALTER TABLE properties ENABLE TRIGGER trg_properties_updated_at;
  END IF;

  RAISE NOTICE 'restore_agent_phone_june_278 rolled_back_rehidden %', v_hidden;
END;
$rollback$;
