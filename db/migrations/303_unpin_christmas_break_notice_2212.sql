-- 303: Take the pinned Christmas break "Message from Arthur" down from the two
-- caller dashboards, so the Staff desk sections show without it
-- (approved 22 Dec 2026).
-- Migration 294 posted it (notice_key 'pinned:break-2026', pinned until
-- 2027-01-03 21:00 UTC). 294 is recorded in schema_migrations and runs only
-- once, so it will not post or re-pin the notice again. No other code writes
-- this notice.
-- A pinned notice keeps showing even after Got it, so this ends the pin
-- (pinned_until = NOW()) and marks it read if it was never acknowledged.
-- The rows are kept, not deleted, and the inbox copies in "Messages from King"
-- are left alone.
-- Idempotent: once unpinned and acknowledged, no row matches again. A notice
-- that is re-pinned by hand later is not touched on later deploys, because
-- this file runs only once.
-- In-app only: nothing here sends a WhatsApp, SMS or email.
-- Rollback: scripts/rollback-303-unpin-christmas-break-notice-2212.sql
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $n303$
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'staff_notice_unpin_303 skipped country_not_ug';
    RETURN;
  END IF;
  IF to_regclass('public.staff_notices') IS NULL THEN
    RAISE NOTICE 'staff_notice_unpin_303 skipped: staff_notices missing';
    RETURN;
  END IF;

  UPDATE staff_notices
     SET pinned_until = NOW(),
         acknowledged_at = COALESCE(acknowledged_at, NOW())
   WHERE notice_key = 'pinned:break-2026'
     AND (pinned_until > NOW() OR acknowledged_at IS NULL);

  RAISE NOTICE 'staff_notice_unpin_303 done';
END
$n303$;
