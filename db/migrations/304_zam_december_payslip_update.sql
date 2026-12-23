-- 304: Replace Zam's December 2026 payslip with the updated PAID copy
-- (Arthur, 23 Dec 2026: "Could you please update her payment slip in her
-- dashboard as well so she knows that she's been paid?").
--
-- Only staff_payslips id 2 (Zam, 2026-12) changes: the PDF bytes, size and
-- sha256 are replaced and viewed_at is cleared so it shows as new. Her
-- December payslip notice (notice_key 'payslip:2026-12') gets the new wording,
-- is marked unread again, stays linked to payslip 2 and is not pinned.
-- Ronald's slip and notices are never touched.
--
-- The repo is public, so the PDF and the notice text are NOT in this file.
-- They come from the one-off Render setting merged by scripts/migrate.js
-- (MIGRATION_SECRET_JSON and MIGRATION_SECRET_JSON_2 ... _9) as
-- app.migration_secret_json:
--   {"payslip_2026_12_zam_update": {"email","payslip_id","period","file_name","sha256","notice","pdf_b64"}}
-- The slip is replaced only when the entry matches Zam's login, id 2 and
-- 2026-12, the bytes are a PDF, their sha256 matches the entry, and the notice
-- text is present. Otherwise nothing is written (NOTICE) and the site starts.
-- If the setting is missing when this runs, it is recorded as applied and does
-- nothing, so the setting must be in place before the deploy that runs it.
--
-- The previous file and notice are kept in migration_304_zam_payslip_backup
-- for a manual rollback: scripts/rollback-304-zam-december-payslip-update.sql
-- In-app only: nothing here sends a WhatsApp, SMS or email.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $p304$
DECLARE
  secret JSONB;
  e JSONB;
  bytes BYTEA;
  uid UUID;
  nid BIGINT;
  want_sha CONSTANT TEXT := '643783fc00fbfc789c8f4874d34d5a67cce32993988cfad77312335a78b8e715';
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'zam_payslip_304 skipped country_not_ug';
    RETURN;
  END IF;
  IF to_regclass('public.staff_payslips') IS NULL OR to_regclass('public.staff_notices') IS NULL THEN
    RAISE NOTICE 'zam_payslip_304 skipped: payslip tables missing';
    RETURN;
  END IF;

  BEGIN
    secret := NULLIF(current_setting('app.migration_secret_json', true), '')::jsonb;
  EXCEPTION WHEN others THEN
    secret := NULL;
  END;
  e := CASE WHEN secret IS NULL THEN NULL ELSE secret -> 'payslip_2026_12_zam_update' END;
  IF e IS NULL OR jsonb_typeof(e) <> 'object' THEN
    RAISE NOTICE 'zam_payslip_304 skipped: not in the one-off setting';
    RETURN;
  END IF;
  IF lower(btrim(COALESCE(e ->> 'email', ''))) <> 'zamu@staff.makaug.internal'
     OR COALESCE(e ->> 'payslip_id', '') <> '2'
     OR COALESCE(e ->> 'period', '') <> '2026-12' THEN
    RAISE NOTICE 'zam_payslip_304 skipped: entry does not name Zam''s December slip';
    RETURN;
  END IF;

  BEGIN
    bytes := decode(COALESCE(e ->> 'pdf_b64', ''), 'base64');
  EXCEPTION WHEN others THEN
    RAISE NOTICE 'zam_payslip_304 skipped: unreadable file';
    RETURN;
  END;
  IF bytes IS NULL OR length(bytes) < 100 OR substring(bytes FROM 1 FOR 5) <> '\x255044462d'::bytea THEN
    RAISE NOTICE 'zam_payslip_304 skipped: not a PDF';
    RETURN;
  END IF;
  IF encode(sha256(bytes), 'hex') IS DISTINCT FROM lower(COALESCE(e ->> 'sha256', ''))
     OR encode(sha256(bytes), 'hex') IS DISTINCT FROM want_sha THEN
    RAISE NOTICE 'zam_payslip_304 skipped: sha256 does not match';
    RETURN;
  END IF;
  IF length(btrim(COALESCE(e ->> 'notice', ''))) < 20 THEN
    RAISE NOTICE 'zam_payslip_304 skipped: notice text missing';
    RETURN;
  END IF;

  SELECT u.id INTO uid FROM users u WHERE lower(u.email) = 'zamu@staff.makaug.internal' LIMIT 1;
  IF uid IS NULL THEN
    RAISE NOTICE 'zam_payslip_304 skipped: Zam''s staff login not found';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM staff_payslips p
     WHERE p.id = 2 AND p.staff_user_id = uid AND p.period = '2026-12'
  ) THEN
    RAISE NOTICE 'zam_payslip_304 skipped: payslip 2 is not Zam''s December slip';
    RETURN;
  END IF;

  CREATE TABLE IF NOT EXISTS migration_304_zam_payslip_backup (
    payslip_id BIGINT PRIMARY KEY,
    file_name TEXT NOT NULL,
    file_bytes BYTEA NOT NULL,
    byte_size INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    viewed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ,
    notice_id BIGINT,
    notice_body TEXT,
    notice_acknowledged_at TIMESTAMPTZ,
    notice_pinned_until TIMESTAMPTZ,
    notice_payslip_id BIGINT,
    backed_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  SELECT n.id INTO nid FROM staff_notices n
   WHERE n.staff_user_id = uid AND n.notice_key = 'payslip:2026-12'
   LIMIT 1;

  INSERT INTO migration_304_zam_payslip_backup
    (payslip_id, file_name, file_bytes, byte_size, sha256, viewed_at, updated_at,
     notice_id, notice_body, notice_acknowledged_at, notice_pinned_until, notice_payslip_id)
  SELECT p.id, p.file_name, p.file_bytes, p.byte_size, p.sha256, p.viewed_at, p.updated_at,
         n.id, n.body, n.acknowledged_at, n.pinned_until, n.payslip_id
    FROM staff_payslips p
    LEFT JOIN staff_notices n ON n.id = nid
   WHERE p.id = 2
  ON CONFLICT (payslip_id) DO NOTHING;

  UPDATE staff_payslips
     SET file_bytes = bytes,
         byte_size = length(bytes),
         sha256 = encode(sha256(bytes), 'hex'),
         file_name = left(COALESCE(NULLIF(btrim(e ->> 'file_name'), ''), file_name), 120),
         viewed_at = NULL,
         updated_at = NOW()
   WHERE id = 2 AND staff_user_id = uid AND period = '2026-12';

  IF nid IS NOT NULL THEN
    UPDATE staff_notices
       SET body = e ->> 'notice',
           from_label = 'Arthur',
           acknowledged_at = NULL,
           pinned_until = NULL,
           payslip_id = 2,
           visible_from = LEAST(COALESCE(visible_from, NOW()), NOW())
     WHERE id = nid AND staff_user_id = uid;
  ELSE
    INSERT INTO staff_notices (staff_user_id, from_label, body, notice_key, visible_from, payslip_id, pinned_until)
    VALUES (uid, 'Arthur', e ->> 'notice', 'payslip:2026-12', NOW(), 2, NULL);
  END IF;

  RAISE NOTICE 'zam_payslip_304 done: payslip 2 replaced, notice reset';
END
$p304$;
