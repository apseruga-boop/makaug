-- Restore live status for listings hidden by migration 277 whose lister
-- phone matches a current agent's phone or WhatsApp number. Arthur
-- approved putting these back on 7 Dec 2026.
--
-- The match is looked up at run time from agents.phone and agents.whatsapp
-- (last 9 digits, non-removed agents only). No phone numbers are stored
-- in this file. Removed or suspended agent records are not used.
--
-- Only rows still hidden by 277, and not edited by staff since that hide
-- (same guard as scripts/rollback-277-hide-june-found-online.sql), are
-- restored. Status, moderation_reason, extra_fields and updated_at come
-- back from migration_277_hide_june_found_online_backup. The 277
-- unpublish event is removed and a restore audit event is written.
-- Nothing is deleted.
--
-- A production read on 7 Dec 2026 05:20 UK found 59 matching listings,
-- all still hidden and unedited. The migration re-counts at run time and
-- aborts if the restore count is outside 45-65, unless a test overrides
-- the bounds. (Matching removed agents as well would be 85, which is out
-- of the approved scope.)
--
-- Backup: migration_278_restore_agent_phone_june_backup.
-- Rollback: scripts/rollback-278-restore-agent-phone-june.sql
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '180s';

CREATE TABLE IF NOT EXISTS migration_278_restore_agent_phone_june_backup (
  property_id uuid PRIMARY KEY,
  inquiry_reference text,
  restored_status text NOT NULL,
  restored_updated_at timestamptz,
  hidden_row jsonb NOT NULL,
  event_id uuid,
  prior_event_id uuid,
  applied_at timestamptz NOT NULL,
  rolled_back_at timestamptz
);

DO $restore$
DECLARE
  v_applied timestamptz := clock_timestamp();
  v_has_trigger boolean;
  v_restore int;
  v_min int;
  v_max int;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'restore_agent_phone_june_278 skipped country_not_ug';
    RETURN;
  END IF;
  IF to_regclass('public.migration_277_hide_june_found_online_backup') IS NULL THEN
    RAISE NOTICE 'restore_agent_phone_june_278 skipped no_277_backup';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM migration_278_restore_agent_phone_june_backup) THEN
    RAISE NOTICE 'restore_agent_phone_june_278 skipped already_recorded';
    RETURN;
  END IF;

  v_min := COALESCE(NULLIF(current_setting('app.migration_278_restore_min', true), '')::int, 45);
  v_max := COALESCE(NULLIF(current_setting('app.migration_278_restore_max', true), '')::int, 65);

  SELECT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_properties_updated_at'
      AND tgrelid = 'properties'::regclass
      AND NOT tgisinternal
  ) INTO v_has_trigger;

  CREATE TEMP TABLE restore_agent_phone_june_278_targets ON COMMIT DROP AS
  SELECT
    b.property_id AS id,
    b.inquiry_reference,
    b.before_status,
    b.before_row,
    b.event_id AS prior_event_id,
    b.applied_at AS hidden_at
  FROM migration_277_hide_june_found_online_backup b
  JOIN properties p ON p.id = b.property_id
  WHERE b.rolled_back_at IS NULL
    AND p.status = 'hidden'
    AND p.updated_at = b.applied_at
    AND COALESCE(p.extra_fields, '{}'::jsonb) ? 'hide_june_found_online_277'
    AND length(right(regexp_replace(coalesce(p.lister_phone, ''), '[^0-9]', '', 'g'), 9)) >= 9
    AND EXISTS (
      SELECT 1
      FROM agents a
      WHERE a.removed_at IS NULL
        AND (
          (
            length(right(regexp_replace(coalesce(a.phone, ''), '[^0-9]', '', 'g'), 9)) >= 9
            AND right(regexp_replace(coalesce(a.phone, ''), '[^0-9]', '', 'g'), 9)
              = right(regexp_replace(coalesce(p.lister_phone, ''), '[^0-9]', '', 'g'), 9)
          )
          OR (
            length(right(regexp_replace(coalesce(a.whatsapp, ''), '[^0-9]', '', 'g'), 9)) >= 9
            AND right(regexp_replace(coalesce(a.whatsapp, ''), '[^0-9]', '', 'g'), 9)
              = right(regexp_replace(coalesce(p.lister_phone, ''), '[^0-9]', '', 'g'), 9)
          )
        )
    )
  FOR UPDATE OF p;

  SELECT count(*) INTO v_restore FROM restore_agent_phone_june_278_targets;

  RAISE NOTICE 'restore_agent_phone_june_278 dry_run restore % bounds %-%',
    v_restore, v_min, v_max;

  IF v_restore < v_min OR v_restore > v_max THEN
    RAISE EXCEPTION 'restore_agent_phone_june_278 unexpected_count % (expected %-%)',
      v_restore, v_min, v_max;
  END IF;

  IF v_has_trigger THEN
    ALTER TABLE properties DISABLE TRIGGER trg_properties_updated_at;
  END IF;

  INSERT INTO migration_278_restore_agent_phone_june_backup (
    property_id, inquiry_reference, restored_status, restored_updated_at, hidden_row, prior_event_id, applied_at
  )
  SELECT
    t.id,
    t.inquiry_reference,
    t.before_status,
    COALESCE((t.before_row->>'updated_at')::timestamptz, p.updated_at),
    to_jsonb(p),
    t.prior_event_id,
    v_applied
  FROM restore_agent_phone_june_278_targets t
  JOIN properties p ON p.id = t.id;

  UPDATE properties p
  SET status = t.before_status,
      moderation_reason = t.before_row->>'moderation_reason',
      extra_fields = COALESCE(t.before_row->'extra_fields', '{}'::jsonb),
      updated_at = COALESCE((t.before_row->>'updated_at')::timestamptz, p.updated_at)
  FROM restore_agent_phone_june_278_targets t
  WHERE p.id = t.id;

  DELETE FROM property_moderation_events e
  USING restore_agent_phone_june_278_targets t
  WHERE e.id = t.prior_event_id
    AND e.property_id = t.id
    AND e.action = 'june_found_online_unpublished';

  WITH inserted AS (
    INSERT INTO property_moderation_events (
      property_id, actor_id, action, status_from, status_to, checklist, reason, notes, delivery
    )
    SELECT
      t.id,
      NULL,
      'june_found_online_restored_agent_phone',
      'hidden',
      t.before_status,
      '{}'::jsonb,
      'Restored: lister phone matches a current agent.',
      'Restored by migration 278 from the 277 backup. The listing was hidden as found-online dated before July 2026, then put back because it matches a current agent.',
      '{}'::jsonb
    FROM restore_agent_phone_june_278_targets t
    RETURNING id, property_id
  )
  UPDATE migration_278_restore_agent_phone_june_backup b
  SET event_id = inserted.id
  FROM inserted
  WHERE b.property_id = inserted.property_id;

  IF v_has_trigger THEN
    ALTER TABLE properties ENABLE TRIGGER trg_properties_updated_at;
  END IF;

  RAISE NOTICE 'restore_agent_phone_june_278 restored %', v_restore;
END;
$restore$;
