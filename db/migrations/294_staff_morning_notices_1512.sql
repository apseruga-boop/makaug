-- 294: Morning "Message from Arthur" notices for the two caller dashboards (15 Dec 2026).
-- The repo is public, so the notice texts are NOT in this file. They come from
-- the one-off Render setting MIGRATION_SECRET_JSON
-- ({"staff_notice_1512_a": "...", "staff_notice_1512_b": "..."}), exposed by
-- scripts/migrate.js as the transaction-local setting app.migration_secret_json.
-- Each caller is looked up by staff email.
--
-- Older unread "Arthur" notices for these two logins would sit above the new
-- ones (the banner lists unread notices oldest first), so they are backed up
-- in migration_294_staff_notice_backup and marked acknowledged, as in 262.
-- Automatic pace notices (from_label 'the makaug.com team') are not touched.
-- If a text is missing, nothing is written for that login (NOTICE), so the
-- site still starts; the notice can then be added by a later migration.
-- Also posts one pinned notice (secret key staff_notice_1512_pin) to both
-- logins, shown until pinned_until (start of Mon 4 Jan 2027, Kampala) even
-- after Got it, and saves the same text once for each of them in their
-- "Messages from King" inbox (Messages & rules), labelled as from Arthur.
-- Adds two nullable columns: pinned_until and notice_ref. Existing rows keep NULL.
-- Idempotent: notice_key 'morning:2026-12-15' is unique per login.
-- In-app only: nothing here sends a WhatsApp, SMS or email.
-- Rollback: scripts/rollback-294-staff-morning-notices-1512.sql
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS migration_294_staff_notice_backup (
  notice_id BIGINT PRIMARY KEY,
  staff_user_id UUID NOT NULL,
  from_label TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  acknowledged_at TIMESTAMPTZ,
  backed_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE staff_notices ADD COLUMN IF NOT EXISTS pinned_until TIMESTAMPTZ;

DO $n294$
DECLARE
  secret JSONB;
  rec RECORD;
  txt TEXT;
  pin TEXT;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'staff_notices_294 skipped country_not_ug';
    RETURN;
  END IF;
  BEGIN
    secret := NULLIF(current_setting('app.migration_secret_json', true), '')::jsonb;
  EXCEPTION WHEN others THEN
    secret := NULL;
  END;

  FOR rec IN
    SELECT * FROM (VALUES
      ('caller_a', 'ronald@staff.makaug.internal', 'staff_notice_1512_a'),
      ('caller_b', 'zamu@staff.makaug.internal', 'staff_notice_1512_b')
    ) AS v(slot, email, secret_key)
  LOOP
    txt := CASE WHEN secret IS NULL THEN NULL ELSE secret ->> rec.secret_key END;
    IF NOT EXISTS (SELECT 1 FROM users u WHERE lower(u.email) = rec.email) THEN
      RAISE NOTICE 'staff_notices_294 % skipped: staff login not found', rec.slot;
      CONTINUE;
    END IF;
    IF txt IS NULL OR length(btrim(txt)) < 20 OR EXISTS (SELECT 1 FROM staff_notices n JOIN users u ON u.id = n.staff_user_id
                WHERE lower(u.email) = rec.email AND n.notice_key = 'morning:2026-12-15') THEN
      RAISE NOTICE 'staff_notices_294 % morning notice skipped (text missing or already posted)', rec.slot;
    ELSE

    INSERT INTO migration_294_staff_notice_backup (notice_id, staff_user_id, from_label, body, created_at, acknowledged_at)
    SELECT n.id, n.staff_user_id, n.from_label, n.body, n.created_at, n.acknowledged_at
      FROM staff_notices n JOIN users u ON u.id = n.staff_user_id
     WHERE lower(u.email) = rec.email AND n.acknowledged_at IS NULL AND n.from_label = 'Arthur'
    ON CONFLICT (notice_id) DO NOTHING;

    UPDATE staff_notices n SET acknowledged_at = NOW()
      FROM migration_294_staff_notice_backup b
     WHERE n.id = b.notice_id AND n.acknowledged_at IS NULL;

    INSERT INTO staff_notices (staff_user_id, from_label, body, notice_key)
    SELECT u.id, 'Arthur', txt, 'morning:2026-12-15'
      FROM users u WHERE lower(u.email) = rec.email
    ON CONFLICT (staff_user_id, notice_key) WHERE notice_key IS NOT NULL DO NOTHING;

    RAISE NOTICE 'staff_notices_294 % posted', rec.slot;
    END IF;

    pin := CASE WHEN secret IS NULL THEN NULL ELSE secret ->> 'staff_notice_1512_pin' END;
    IF pin IS NULL OR length(btrim(pin)) < 20 THEN
      RAISE NOTICE 'staff_notices_294 % pinned notice skipped: text missing from the one-off setting', rec.slot;
    ELSE
      INSERT INTO staff_notices (staff_user_id, from_label, body, notice_key, pinned_until)
      SELECT u.id, 'Arthur', pin, 'pinned:break-2026', TIMESTAMPTZ '2027-01-03 21:00:00+00'
        FROM users u WHERE lower(u.email) = rec.email
      ON CONFLICT (staff_user_id, notice_key) WHERE notice_key IS NOT NULL DO NOTHING;

      IF to_regclass('public.team_messages') IS NOT NULL THEN
        INSERT INTO team_messages (audience, to_user_id, kind, title, body, created_by)
        SELECT 'person', u.id::text, 'note', 'Message from Arthur', pin, 'Arthur'
          FROM users u
         WHERE lower(u.email) = rec.email
           AND NOT EXISTS (SELECT 1 FROM team_messages m WHERE m.to_user_id = u.id::text AND m.created_by = 'Arthur' AND m.body = pin);
      END IF;
      RAISE NOTICE 'staff_notices_294 % pinned notice posted', rec.slot;
    END IF;
  END LOOP;
END
$n294$;
