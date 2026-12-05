-- 271: Zamu Mutaasa's calling login (Arthur, 5 Dec 2026).
-- Arthur: Zamu takes the "Moderator 2" slot (MOD-002) and gets exactly what
-- Ronald has: a calling-only staff login, 20% commission, her own call list.
--
-- 1. Moderator 2 (moderator2@staff.makaug.internal) is converted in place into
--    Zamu's caller login: name, login zamu@staff.makaug.internal, the same
--    profile shape as Ronald's (staff_scope 'caller', person_key 'zamu', code
--    CALL-03). The wide moderator permissions and channel access are removed.
--    The old password is replaced by a random one nobody sees, so the shared
--    login stops working. She chooses her own password with a one-time setup
--    link that King makes (Staff, pay & targets > Setup link; 48 hours).
--    Only converted if Moderator 2 is still the untouched shared slot: not
--    used (no login, no staff activity) for 90 days (staff sessions last 30
--    days, so no old session can still be alive), and nothing called 'zamu'
--    exists yet. Otherwise the whole migration does nothing (NOTICE).
-- 2. Her commission_staff row (closer, 20%, linked to her user id) and a
--    commission_audit entry; a staff_changes entry for King's history.
-- 3. Her daily target: 60 calls, 6 paid (Ronald's 100 / 10, in proportion).
-- 4. Half (rounded down) of Ronald's usable, uncalled 2099 reserve rows move
--    to her. Same usable test as the daily top-up (services/callListTopUp.js
--    pullReserve): accepted, never called, not blocked, not a prospect or
--    agent, not Fortune, not an in-person-consent user. Every second row in
--    the top-up's own order moves, so both lists keep a mix. Her rows are
--    dated 60 a day: the first 60 today (ready on her first sign-in), then 60
--    per weekday from Tue 8 Dec. Anything she does not call carries over, as
--    on Ronald's screen. Logged in call_list_topup_log (source
--    'split_reserve_271'); rows are backed up in migration_271_zamu_list_backup.
-- 5. Her phone is NOT in this public repo. It is read from the one-off Render
--    setting MIGRATION_SECRET_JSON ({"zamu_phone": "+2567XXXXXXXX"}), exposed
--    by scripts/migrate.js as app.migration_secret_json. Missing or malformed
--    or already used: the phone stays the old placeholder (NOTICE).
--
-- Phone calls only. Nothing here sends a WhatsApp, SMS or email. Nothing is
-- deleted. Backups: migration_271_zamu_user_backup (the old Moderator 2 row,
-- including its old password hash, kept inside the database only) and
-- migration_271_zamu_list_backup. Rollback: scripts/rollback-271-zamu-caller-login.sql
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '60s';

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS migration_271_zamu_user_backup (
  user_id UUID PRIMARY KEY,
  before_row JSONB NOT NULL,
  phone_written BOOLEAN NOT NULL DEFAULT FALSE,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  rolled_back_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS migration_271_zamu_list_backup (
  outreach_id UUID PRIMARY KEY,
  old_person_key TEXT NOT NULL,
  old_list_day DATE NOT NULL,
  new_list_day DATE NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $zamu$
DECLARE
  u users%ROWTYPE;
  secret JSONB;
  ph TEXT;
  use_phone BOOLEAN := FALSE;
  moved INT := 0;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'zamu_271 skipped country_not_ug';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM migration_271_zamu_user_backup) THEN
    RAISE NOTICE 'zamu_271 skipped already_recorded';
    RETURN;
  END IF;

  SELECT * INTO u FROM users
   WHERE LOWER(email) = 'moderator2@staff.makaug.internal' AND role = 'moderator'
     AND profile_data->>'staff_code' = 'MOD-002'
   FOR UPDATE;
  IF u.id IS NULL THEN
    RAISE NOTICE 'zamu_271 skipped moderator2_not_found';
    RETURN;
  END IF;
  IF u.profile_data ? 'person_key' OR u.profile_data ? 'staff_scope' THEN
    RAISE NOTICE 'zamu_271 skipped moderator2_already_a_caller';
    RETURN;
  END IF;
  IF u.last_login_at > NOW() - INTERVAL '90 days'
     OR EXISTS (SELECT 1 FROM staff_activity_logs WHERE staff_user_id = u.id AND created_at > NOW() - INTERVAL '90 days') THEN
    RAISE NOTICE 'zamu_271 skipped moderator2_recently_used';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM users WHERE LOWER(email) = 'zamu@staff.makaug.internal' OR profile_data->>'person_key' = 'zamu')
     OR EXISTS (SELECT 1 FROM commission_staff WHERE person_key = 'zamu')
     OR EXISTS (SELECT 1 FROM call_targets WHERE person_key = 'zamu')
     OR EXISTS (SELECT 1 FROM outreach_list_numbers WHERE person_key = 'zamu')
     OR EXISTS (SELECT 1 FROM call_attempts WHERE person_key = 'zamu') THEN
    RAISE NOTICE 'zamu_271 skipped zamu_already_exists';
    RETURN;
  END IF;

  -- Phone from the one-off setting (never from this file).
  BEGIN
    secret := NULLIF(current_setting('app.migration_secret_json', true), '')::jsonb;
  EXCEPTION WHEN others THEN
    secret := NULL;
  END;
  ph := secret ->> 'zamu_phone';
  use_phone := COALESCE(ph ~ '^\+2567\d{8}$', FALSE)
               AND NOT EXISTS (SELECT 1 FROM users x WHERE x.phone = ph AND x.id <> u.id);
  IF NOT use_phone THEN
    RAISE NOTICE 'zamu_271 phone skipped (missing, malformed or already used): old placeholder kept';
  END IF;

  INSERT INTO migration_271_zamu_user_backup (user_id, before_row, phone_written) VALUES (u.id, to_jsonb(u), use_phone);

  UPDATE users SET
    first_name = 'Zamu',
    last_name = 'Mutaasa',
    email = 'zamu@staff.makaug.internal',
    phone = CASE WHEN use_phone THEN ph ELSE phone END,
    -- Nobody knows this password. She sets her own with the one-time link.
    password_hash = crypt(encode(gen_random_bytes(32), 'hex'), gen_salt('bf', 12)),
    phone_verified = TRUE,
    status = 'active',
    marketing_opt_in = FALSE,
    weekly_tips_opt_in = FALSE,
    preferred_contact_channel = 'email',
    preferred_language = 'en',
    profile_data = jsonb_build_object(
      'audience', 'moderator', 'account_kind', 'moderator', 'staff_dashboard_enabled', true,
      'staff_code', 'CALL-03', 'employee_number', 'CALL-03',
      'staff_scope', 'caller', 'person_key', 'zamu',
      'password_setup', 'pending', 'password_managed_by_admin', false,
      'converted_from', 'MOD-002',
      'created_by', 'migration 271 (Arthur approved 5 Dec 2026)')
   WHERE id = u.id;

  INSERT INTO commission_staff (person_key, name, role, rate_pct, active, phone_key, user_id, added_by)
  VALUES ('zamu', 'Zamu Mutaasa', 'closer', 20, TRUE,
          CASE WHEN use_phone THEN RIGHT(ph, 9) END, u.id::text, 'migration 271 (Arthur, 5 Dec 2026)');
  INSERT INTO commission_audit (action, actor, person_key, details)
  VALUES ('recruit_added', 'migration 271 (Arthur, 5 Dec 2026)', 'zamu',
          jsonb_build_object('name', 'Zamu Mutaasa', 'rate_pct', 20, 'role', 'closer', 'via', 'migration 271'));
  INSERT INTO staff_changes (person_key, user_id, action, reason, actor)
  VALUES ('zamu', u.id::text, 'added', 'Calling only (converted from Moderator 2, MOD-002)', 'migration 271 (Arthur, 5 Dec 2026)');
  INSERT INTO call_targets (person_key, calls_per_day, closes_per_day, effective_from, set_by)
  VALUES ('zamu', 60, 6, DATE '2026-12-05', 'migration 271 (Arthur, 5 Dec 2026)');

  -- Half of Ronald's usable uncalled reserve, 60 a day.
  INSERT INTO migration_271_zamu_list_backup (outreach_id, old_person_key, old_list_day, new_list_day)
  WITH pool AS (
    SELECT o.id, o.list_day, ROW_NUMBER() OVER (ORDER BY o.added_at DESC, o.list_order ASC NULLS LAST, o.id) AS rn
      FROM outreach_list_numbers o
     WHERE o.person_key = 'ronald' AND o.accepted IS TRUE AND o.list_day = DATE '2099-01-01'
       AND LOWER(TRIM(COALESCE(o.full_name, ''))) <> 'fortune'
       AND NOT EXISTS (SELECT 1 FROM call_attempts a WHERE a.phone_key = o.phone_key)
       AND NOT EXISTS (SELECT 1 FROM call_blocks b WHERE b.phone_key = o.phone_key)
       AND NOT EXISTS (SELECT 1 FROM agent_prospects p WHERE p.phone_key = o.phone_key)
       AND NOT EXISTS (SELECT 1 FROM agents a
                        WHERE RIGHT(regexp_replace(COALESCE(a.phone, ''), '[^0-9]', '', 'g'), 9) = o.phone_key
                           OR RIGHT(regexp_replace(COALESCE(a.whatsapp, ''), '[^0-9]', '', 'g'), 9) = o.phone_key)
       AND NOT EXISTS (SELECT 1 FROM users c WHERE c.marketing_consent_wording_version = 'in_person_pre_2026_10_26'
                        AND RIGHT(regexp_replace(COALESCE(c.phone, ''), '[^0-9]', '', 'g'), 9) = o.phone_key)
  ), pick AS (
    SELECT id, list_day, ROW_NUMBER() OVER (ORDER BY rn) AS ord FROM pool WHERE rn % 2 = 0
  ), weekdays AS (
    SELECT d::date AS day, ROW_NUMBER() OVER (ORDER BY d) AS n
      FROM generate_series(DATE '2026-12-08', DATE '2027-06-30', INTERVAL '1 day') d
     WHERE EXTRACT(ISODOW FROM d) <= 5
  )
  SELECT p.id, 'ronald', p.list_day,
         CASE WHEN (p.ord - 1) / 60 = 0 THEN DATE '2026-12-05' ELSE w.day END
    FROM pick p LEFT JOIN weekdays w ON w.n = (p.ord - 1) / 60;

  UPDATE outreach_list_numbers o
     SET person_key = 'zamu', list_day = b.new_list_day
    FROM migration_271_zamu_list_backup b
   WHERE o.id = b.outreach_id AND o.person_key = 'ronald' AND o.list_day = DATE '2099-01-01';
  GET DIAGNOSTICS moved = ROW_COUNT;

  INSERT INTO call_list_topup_log (day, person_key, outreach_id, source, old_list_day, inserted)
  SELECT b.new_list_day, 'zamu', b.outreach_id, 'split_reserve_271', b.old_list_day, FALSE
    FROM migration_271_zamu_list_backup b
  ON CONFLICT (outreach_id, day) DO NOTHING;

  RAISE NOTICE 'zamu_271 converted Moderator 2; % reserve rows moved to zamu', moved;
END
$zamu$;
