-- 280: one permanent per-phone block for the calling screen (Arthur, 7 Dec 2026).
--
-- A rejection used to close a number only inside its own task. From now on the
-- app writes a call_blocks row at wrap-up for "not interested" (new agents and
-- Say Hi) and "wrong number", and every queue (new, callbacks, Payments, Say
-- Hi, Callback search, lead claim) skips blocked numbers. King can still lift
-- one block from the King desk.
--
-- This migration backfills the numbers that were already rejected before the
-- app change. A phone is blocked here when:
--   * its latest real outcome (not a no-answer; any task, any caller, real
--     people only, not practice logins) is do_not_contact, wrong_number, or
--     rejected in new_agents / say_hi; and
--   * it has no call_blocks row at all (an active block stays; a block King
--     lifted stays lifted).
-- Not blocked on purpose:
--   * Payments "Won't pay" (rejected in the payments task): that parks the
--     agent for 30 days in the app, it is not permanent.
--   * a phone whose latest real outcome is newer and positive, such as a
--     promised follow-up (this keeps the number ending 443: its promised
--     follow-up on 8 Dec stays).
--   * in-person-consent users and Fortune (left alone).
-- A production read on 7 Dec 2026 matched 176 phones (167 new_agents rejected,
-- 2 new_agents wrong number, 7 say_hi rejected; the do-not-contact ones are
-- already in call_blocks or agent_prospects). The migration aborts if the count
-- is outside 100-260.
--
-- No phone number is stored in this file. Phones are looked up at run time.
-- Backup: migration_280_call_blocks_backup (one row per block added).
-- Rollback: scripts/rollback-280-calling-permanent-block-backfill.sql
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '120s';

CREATE TABLE IF NOT EXISTS migration_280_call_blocks_backup (
  phone_key text PRIMARY KEY,
  attempt_id uuid,
  latest_task text,
  latest_outcome text,
  blocked_at timestamptz NOT NULL,
  rolled_back_at timestamptz
);

DO $backfill$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_added int;
BEGIN
  CREATE TEMP TABLE tmp_280_targets ON COMMIT DROP AS
  WITH latest AS (
    SELECT DISTINCT ON (a.phone_key) a.phone_key, a.id, a.task_key, a.outcome, a.full_name
      FROM call_attempts a
     WHERE a.status = 'done' AND a.phone_key IS NOT NULL
       AND a.outcome IS DISTINCT FROM 'no_answer'
       AND a.person_key NOT IN (SELECT person_key FROM calling_sandbox_people)
     ORDER BY a.phone_key, COALESCE(a.wrapped_at, a.shown_at) DESC
  )
  SELECT l.phone_key, l.id AS attempt_id, l.task_key, l.outcome
    FROM latest l
   WHERE (l.outcome IN ('do_not_contact', 'wrong_number') OR (l.outcome = 'rejected' AND l.task_key IN ('new_agents', 'say_hi')))
     AND l.phone_key ~ '^[0-9]{9}$' AND l.phone_key !~ '^7000001'
     AND lower(btrim(coalesce(l.full_name, ''))) <> 'fortune'
     AND NOT EXISTS (SELECT 1 FROM call_blocks b WHERE b.phone_key = l.phone_key)
     AND NOT EXISTS (SELECT 1 FROM users u WHERE u.marketing_consent_wording_version = 'in_person_pre_2026_10_26'
                       AND RIGHT(REGEXP_REPLACE(COALESCE(u.phone, ''), '[^0-9]', '', 'g'), 9) = l.phone_key);

  SELECT count(*) INTO v_added FROM tmp_280_targets;
  IF v_added NOT BETWEEN 100 AND 260 AND current_setting('app.migration_280_any_count', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'migration 280 aborted: % phones matched, expected 100-260', v_added;
  END IF;

  INSERT INTO migration_280_call_blocks_backup (phone_key, attempt_id, latest_task, latest_outcome, blocked_at)
  SELECT phone_key, attempt_id, task_key, outcome, v_now FROM tmp_280_targets
  ON CONFLICT (phone_key) DO NOTHING;

  INSERT INTO call_blocks (phone_key, reason, blocked_by, attempt_id, blocked_at)
  SELECT t.phone_key,
         CASE t.outcome WHEN 'do_not_contact' THEN 'Asked not to be called (backfill 280)'
                        WHEN 'wrong_number' THEN 'Not interested (wrong number, backfill 280)'
                        ELSE 'Not interested (backfill 280)' END,
         'migration_280', t.attempt_id, v_now
    FROM tmp_280_targets t
  ON CONFLICT (phone_key) DO NOTHING;

  RAISE NOTICE 'migration 280: % phones blocked', v_added;
END
$backfill$;
