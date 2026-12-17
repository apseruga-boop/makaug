-- 298: Morning "Message from Arthur" notices for the two caller dashboards (Thu 17 Dec 2026).
-- The repo is public and the texts name people with masked numbers, so the
-- texts are NOT in this file. They come from the one-off Render setting
-- MIGRATION_SECRET_JSON ({"staff_notice_1712_ronald": "...", "staff_notice_1712_zam": "..."}),
-- exposed by scripts/migrate.js as the transaction-local setting app.migration_secret_json.
-- Each caller is looked up by staff email (as in 294, 296 and 297).
-- A normal, dismissible notice (not pinned). The same text is also saved once
-- for each of them in their "Messages from King" inbox (team_messages),
-- labelled as from Arthur.
-- No existing row is changed or deleted: older notices are left alone.
-- If a text is missing, nothing is written for that login (NOTICE), so the
-- site still starts; the notice can then be added by a later migration.
-- Idempotent: notice_key 'morning:2026-12-17' is unique per login.
-- In-app only: nothing here sends a WhatsApp, SMS or email.
-- Rollback: scripts/rollback-298-staff-morning-notices-1712.sql
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $n298$
DECLARE
  secret JSONB;
  rec RECORD;
  txt TEXT;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'staff_notices_298 skipped country_not_ug';
    RETURN;
  END IF;
  BEGIN
    secret := NULLIF(current_setting('app.migration_secret_json', true), '')::jsonb;
  EXCEPTION WHEN others THEN
    secret := NULL;
  END;

  FOR rec IN
    SELECT * FROM (VALUES
      ('caller_a', 'ronald@staff.makaug.internal', 'staff_notice_1712_ronald'),
      ('caller_b', 'zamu@staff.makaug.internal', 'staff_notice_1712_zam')
    ) AS v(slot, email, secret_key)
  LOOP
    txt := CASE WHEN secret IS NULL THEN NULL ELSE secret ->> rec.secret_key END;
    IF NOT EXISTS (SELECT 1 FROM users u WHERE lower(u.email) = rec.email) THEN
      RAISE NOTICE 'staff_notices_298 % skipped: staff login not found', rec.slot;
      CONTINUE;
    END IF;
    IF txt IS NULL OR length(btrim(txt)) < 20 THEN
      RAISE NOTICE 'staff_notices_298 % skipped: text missing', rec.slot;
      CONTINUE;
    END IF;

    INSERT INTO staff_notices (staff_user_id, from_label, body, notice_key)
    SELECT u.id, 'Arthur', txt, 'morning:2026-12-17'
      FROM users u WHERE lower(u.email) = rec.email
    ON CONFLICT (staff_user_id, notice_key) WHERE notice_key IS NOT NULL DO NOTHING;

    IF to_regclass('public.team_messages') IS NOT NULL THEN
      INSERT INTO team_messages (audience, to_user_id, kind, title, body, created_by)
      SELECT 'person', u.id::text, 'note', 'Message from Arthur', txt, 'Arthur'
        FROM users u
       WHERE lower(u.email) = rec.email
         AND NOT EXISTS (SELECT 1 FROM team_messages m WHERE m.to_user_id = u.id::text AND m.created_by = 'Arthur' AND m.body = txt);
    END IF;
    RAISE NOTICE 'staff_notices_298 % done', rec.slot;
  END LOOP;
END
$n298$;
