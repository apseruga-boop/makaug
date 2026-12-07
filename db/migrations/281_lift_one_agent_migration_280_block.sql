-- 281: lift one migration-280 calling block (Arthur, 7 Dec 2026).
--
-- Arthur asked to unblock one agent so they can stay on Payments. That
-- agent's latest real outcome was a Say Hi rejection on 4 Dec, and
-- migration 280 wrote a permanent call_blocks row for them. This
-- migration lifts that one block the same way King does from the King
-- desk (services/callingScreen.js unblockNumber): set removed_at,
-- removed_by and removed_note on the active call_blocks row, and clear
-- do_not_contact on any matching agent_prospects row.
--
-- The row is selected by the agent's id, joined to the migration 280
-- backup (latest task say_hi, latest outcome rejected, still attributed
-- to migration 280 and still active). No phone number is stored in this
-- file. The migration aborts unless exactly one row matches.
--
-- Nothing else is changed: other migration-280 blocks stay, and any
-- other call_blocks or agent_prospects row stays as it is.
--
-- Agent: de8c8e7b-a89b-48d3-8b27-49b1c0dd0ba3
-- Backup: migration_281_lift_one_agent_block_backup
-- Rollback: scripts/rollback-281-lift-one-agent-block.sql
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS migration_281_lift_one_agent_block_backup (
  phone_key text PRIMARY KEY,
  agent_id uuid NOT NULL,
  before_block jsonb NOT NULL,
  after_block jsonb,
  before_prospect_dnc boolean,
  after_prospect_dnc boolean,
  applied_at timestamptz NOT NULL,
  rolled_back_at timestamptz
);

DO $lift$
DECLARE
  v_applied timestamptz := clock_timestamp();
  v_agent_id uuid := 'de8c8e7b-a89b-48d3-8b27-49b1c0dd0ba3';
  v_phone text;
  v_matched int;
  v_lifted int;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'lift_one_agent_block_281 skipped country_not_ug';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM migration_281_lift_one_agent_block_backup) THEN
    RAISE NOTICE 'lift_one_agent_block_281 skipped already_recorded';
    RETURN;
  END IF;

  SELECT m.phone_key, count(*) OVER ()
    INTO v_phone, v_matched
    FROM migration_280_call_blocks_backup m
    JOIN call_blocks b ON b.phone_key = m.phone_key
    JOIN agents a ON a.id = v_agent_id AND a.removed_at IS NULL
     AND (
       RIGHT(regexp_replace(COALESCE(a.phone, ''), '[^0-9]', '', 'g'), 9) = m.phone_key
       OR RIGHT(regexp_replace(COALESCE(a.whatsapp, ''), '[^0-9]', '', 'g'), 9) = m.phone_key
     )
   WHERE m.latest_task = 'say_hi'
     AND m.latest_outcome = 'rejected'
     AND m.rolled_back_at IS NULL
     AND b.blocked_by = 'migration_280'
     AND b.removed_at IS NULL;

  IF v_matched IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'migration 281 aborted: % rows matched, expected 1', COALESCE(v_matched, 0);
  END IF;

  INSERT INTO migration_281_lift_one_agent_block_backup (
    phone_key, agent_id, before_block, before_prospect_dnc, applied_at
  )
  SELECT b.phone_key, v_agent_id, to_jsonb(b),
         (SELECT p.do_not_contact FROM agent_prospects p WHERE p.phone_key = b.phone_key LIMIT 1),
         v_applied
    FROM call_blocks b
   WHERE b.phone_key = v_phone
     AND b.removed_at IS NULL
     AND b.blocked_by = 'migration_280';

  UPDATE call_blocks
     SET removed_at = v_applied,
         removed_by = 'migration_281',
         removed_note = 'Lifted by Arthur so this agent can stay on Payments.'
   WHERE phone_key = v_phone
     AND removed_at IS NULL
     AND blocked_by = 'migration_280';

  GET DIAGNOSTICS v_lifted = ROW_COUNT;
  IF v_lifted IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'migration 281 aborted: lifted % call_blocks rows, expected 1', v_lifted;
  END IF;

  UPDATE agent_prospects
     SET do_not_contact = false
   WHERE phone_key = v_phone
     AND do_not_contact IS TRUE;

  UPDATE migration_281_lift_one_agent_block_backup b
     SET after_block = to_jsonb(c),
         after_prospect_dnc = (SELECT p.do_not_contact FROM agent_prospects p WHERE p.phone_key = b.phone_key LIMIT 1)
    FROM call_blocks c
   WHERE c.phone_key = b.phone_key
     AND b.phone_key = v_phone;

  RAISE NOTICE 'lift_one_agent_block_281 lifted %', v_lifted;
END
$lift$;
