-- 295: Payslips on the staff desk (Arthur, 15 Dec 2026: "post them stamped PAID on the 23rd").
-- A private "Payslips" page for each staff login. The PDF bytes live only in
-- this table (never in the repo, a public path or the logs) and are served by
-- GET /api/admin/desk/payslips/:id/file to their owner once release_at has
-- passed (King may view any). King uploads later months from the staff desk
-- (POST /api/admin/king/payslips).
--
-- December 2026: the repo is public, so the two PDFs, their file names and the
-- notice texts are NOT in this file. They come from the one-off Render setting
-- MIGRATION_SECRET_JSON (split over MIGRATION_SECRET_JSON_2, merged by
-- scripts/migrate.js) as app.migration_secret_json:
--   {"payslip_2026_12_a": {"email","period","file_name","sha256","release_at","notice","pdf_b64"},
--    "payslip_2026_12_b": {...}}
-- A slip is stored only when its email matches the slot, the bytes are a PDF
-- and their sha256 matches. Otherwise nothing is written for it (NOTICE) and
-- the site still starts.
--
-- staff_notices gets visible_from (a notice is hidden until then, and a
-- "Got it" from before then does not count) and payslip_id (tapping the
-- notice opens that payslip). Existing rows keep NULL, so nothing changes for them.
-- Idempotent: one slip per login per month (unique), notice_key 'payslip:<period>'.
-- In-app only: nothing here sends a WhatsApp, SMS or email.
-- Rollback: scripts/rollback-295-staff-payslips.sql
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS staff_payslips (
  id BIGSERIAL PRIMARY KEY,
  staff_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period TEXT NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/pdf',
  file_bytes BYTEA NOT NULL,
  byte_size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  release_at TIMESTAMPTZ NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'King',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  viewed_at TIMESTAMPTZ,
  UNIQUE (staff_user_id, period)
);

ALTER TABLE staff_notices ADD COLUMN IF NOT EXISTS visible_from TIMESTAMPTZ;
ALTER TABLE staff_notices ADD COLUMN IF NOT EXISTS payslip_id BIGINT REFERENCES staff_payslips(id) ON DELETE CASCADE;

DO $p295$
DECLARE
  secret JSONB;
  rec RECORD;
  e JSONB;
  bytes BYTEA;
  rel TIMESTAMPTZ;
  per TEXT;
  uid UUID;
  sid BIGINT;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'staff_payslips_295 skipped country_not_ug';
    RETURN;
  END IF;
  BEGIN
    secret := NULLIF(current_setting('app.migration_secret_json', true), '')::jsonb;
  EXCEPTION WHEN others THEN
    secret := NULL;
  END;

  FOR rec IN
    SELECT * FROM (VALUES
      ('caller_a', 'ronald@staff.makaug.internal', 'payslip_2026_12_a'),
      ('caller_b', 'zamu@staff.makaug.internal', 'payslip_2026_12_b')
    ) AS v(slot, email, secret_key)
  LOOP
    e := CASE WHEN secret IS NULL THEN NULL ELSE secret -> rec.secret_key END;
    IF e IS NULL OR jsonb_typeof(e) <> 'object' THEN
      RAISE NOTICE 'staff_payslips_295 % skipped: not in the one-off setting', rec.slot;
      CONTINUE;
    END IF;
    IF lower(btrim(COALESCE(e ->> 'email', ''))) <> rec.email THEN
      RAISE NOTICE 'staff_payslips_295 % skipped: email does not match the slot', rec.slot;
      CONTINUE;
    END IF;
    SELECT u.id INTO uid FROM users u WHERE lower(u.email) = rec.email LIMIT 1;
    IF uid IS NULL THEN
      RAISE NOTICE 'staff_payslips_295 % skipped: staff login not found', rec.slot;
      CONTINUE;
    END IF;
    per := COALESCE(e ->> 'period', '');
    IF per !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
      RAISE NOTICE 'staff_payslips_295 % skipped: bad period', rec.slot;
      CONTINUE;
    END IF;
    BEGIN
      bytes := decode(COALESCE(e ->> 'pdf_b64', ''), 'base64');
      rel := (e ->> 'release_at')::timestamptz;
    EXCEPTION WHEN others THEN
      RAISE NOTICE 'staff_payslips_295 % skipped: unreadable file or release time', rec.slot;
      CONTINUE;
    END;
    IF bytes IS NULL OR length(bytes) < 100 OR substring(bytes FROM 1 FOR 5) <> '\x255044462d'::bytea THEN
      RAISE NOTICE 'staff_payslips_295 % skipped: not a PDF', rec.slot;
      CONTINUE;
    END IF;
    IF encode(sha256(bytes), 'hex') IS DISTINCT FROM lower(COALESCE(e ->> 'sha256', '')) THEN
      RAISE NOTICE 'staff_payslips_295 % skipped: sha256 does not match', rec.slot;
      CONTINUE;
    END IF;
    IF rel IS NULL THEN
      RAISE NOTICE 'staff_payslips_295 % skipped: no release time', rec.slot;
      CONTINUE;
    END IF;

    INSERT INTO staff_payslips (staff_user_id, period, file_name, file_bytes, byte_size, sha256, release_at, created_by)
    VALUES (uid, per, left(COALESCE(NULLIF(btrim(e ->> 'file_name'), ''), 'payslip_' || per || '.pdf'), 120),
            bytes, length(bytes), encode(sha256(bytes), 'hex'), rel, 'Arthur')
    ON CONFLICT (staff_user_id, period) DO NOTHING;
    SELECT p.id INTO sid FROM staff_payslips p WHERE p.staff_user_id = uid AND p.period = per;

    IF length(btrim(COALESCE(e ->> 'notice', ''))) >= 20 THEN
      INSERT INTO staff_notices (staff_user_id, from_label, body, notice_key, visible_from, payslip_id)
      SELECT uid, 'Arthur', e ->> 'notice', 'payslip:' || per, p.release_at, p.id
        FROM staff_payslips p WHERE p.id = sid
      ON CONFLICT (staff_user_id, notice_key) WHERE notice_key IS NOT NULL DO NOTHING;
      RAISE NOTICE 'staff_payslips_295 % stored with its notice', rec.slot;
    ELSE
      RAISE NOTICE 'staff_payslips_295 % stored; notice text missing', rec.slot;
    END IF;
  END LOOP;
END
$p295$;
