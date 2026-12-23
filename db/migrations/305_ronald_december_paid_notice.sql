-- 305: Tell Ronald on his staff dashboard that his December 2026 salary has
-- been paid (Arthur, 23 Dec 2026: "Yes, update it now").
--
-- Only staff_notices id 81 (Ronald's December payslip notice, linked to
-- staff_payslips id 1) changes: its body gets the new wording, and it is left
-- unread (acknowledged_at NULL), visible, unpinned and linked to payslip 1.
-- Ronald's payslip file and Zam's payslip and notice are never touched.
--
-- The repo is public, so the notice text is NOT in this file. It comes from
-- the one-off Render setting merged by scripts/migrate.js
-- (MIGRATION_SECRET_JSON and MIGRATION_SECRET_JSON_2 ... _9) as
-- app.migration_secret_json:
--   {"staff_notice_ronald_2026_12_paid": {"email","notice_id","payslip_id","notice"}}
-- The notice changes only when the entry names Ronald's login, notice 81 and
-- payslip 1, and the text is present. Otherwise nothing is written (NOTICE)
-- and the site starts. If the setting is missing when this runs, it is
-- recorded as applied and does nothing, so the setting must be in place
-- before the deploy that runs it.
--
-- The previous notice is kept in migration_305_ronald_notice_backup for a
-- manual rollback: scripts/rollback-305-ronald-december-paid-notice.sql
-- In-app only: nothing here sends a WhatsApp, SMS or email.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $n305$
DECLARE
  secret JSONB;
  e JSONB;
  uid UUID;
  txt TEXT;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'ronald_notice_305 skipped country_not_ug';
    RETURN;
  END IF;
  IF to_regclass('public.staff_notices') IS NULL OR to_regclass('public.staff_payslips') IS NULL THEN
    RAISE NOTICE 'ronald_notice_305 skipped: staff tables missing';
    RETURN;
  END IF;

  BEGIN
    secret := NULLIF(current_setting('app.migration_secret_json', true), '')::jsonb;
  EXCEPTION WHEN others THEN
    secret := NULL;
  END;
  e := CASE WHEN secret IS NULL THEN NULL ELSE secret -> 'staff_notice_ronald_2026_12_paid' END;
  IF e IS NULL OR jsonb_typeof(e) <> 'object' THEN
    RAISE NOTICE 'ronald_notice_305 skipped: not in the one-off setting';
    RETURN;
  END IF;
  IF lower(btrim(COALESCE(e ->> 'email', ''))) <> 'ronald@staff.makaug.internal'
     OR COALESCE(e ->> 'notice_id', '') <> '81'
     OR COALESCE(e ->> 'payslip_id', '') <> '1' THEN
    RAISE NOTICE 'ronald_notice_305 skipped: entry does not name Ronald''s payslip notice';
    RETURN;
  END IF;
  txt := btrim(COALESCE(e ->> 'notice', ''));
  IF length(txt) < 20 OR length(txt) > 1000 THEN
    RAISE NOTICE 'ronald_notice_305 skipped: notice text missing or too long';
    RETURN;
  END IF;

  SELECT u.id INTO uid FROM users u WHERE lower(u.email) = 'ronald@staff.makaug.internal' LIMIT 1;
  IF uid IS NULL THEN
    RAISE NOTICE 'ronald_notice_305 skipped: Ronald''s staff login not found';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM staff_notices n
      JOIN staff_payslips p ON p.id = n.payslip_id
     WHERE n.id = 81 AND n.staff_user_id = uid
       AND n.payslip_id = 1 AND p.staff_user_id = uid AND p.period = '2026-12'
  ) THEN
    RAISE NOTICE 'ronald_notice_305 skipped: notice 81 is not Ronald''s December payslip notice';
    RETURN;
  END IF;

  CREATE TABLE IF NOT EXISTS migration_305_ronald_notice_backup (
    notice_id BIGINT PRIMARY KEY,
    staff_user_id UUID NOT NULL,
    from_label TEXT NOT NULL,
    body TEXT NOT NULL,
    acknowledged_at TIMESTAMPTZ,
    pinned_until TIMESTAMPTZ,
    visible_from TIMESTAMPTZ,
    payslip_id BIGINT,
    backed_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  INSERT INTO migration_305_ronald_notice_backup
    (notice_id, staff_user_id, from_label, body, acknowledged_at, pinned_until, visible_from, payslip_id)
  SELECT n.id, n.staff_user_id, n.from_label, n.body, n.acknowledged_at, n.pinned_until, n.visible_from, n.payslip_id
    FROM staff_notices n WHERE n.id = 81
  ON CONFLICT (notice_id) DO NOTHING;

  UPDATE staff_notices
     SET body = txt,
         from_label = 'Arthur',
         acknowledged_at = NULL,
         pinned_until = NULL,
         payslip_id = 1,
         visible_from = LEAST(COALESCE(visible_from, NOW()), NOW())
   WHERE id = 81 AND staff_user_id = uid AND payslip_id = 1;

  RAISE NOTICE 'ronald_notice_305 done: notice 81 updated';
END
$n305$;
