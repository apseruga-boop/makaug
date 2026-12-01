-- 264: Pace notices + Arthur's 1 Dec morning message for Ronald.
-- Arthur, 1 Dec 2026 05:04 UK: "I want the notifications".
--
-- 1. Adds a nullable notice_key column to staff_notices, with a unique index
--    per staff user, so the automatic pace notices (11:00, 13:00, 15:45 and
--    17:30 Kampala, weekdays) are written at most once per checkpoint per day.
--    Existing rows keep notice_key NULL and are unchanged.
-- 2. Seeds Arthur's morning message for Ronald once (looked up by email so
--    this public repo has no user id). Idempotent.
-- In-app only: nothing here sends a WhatsApp, SMS or email.
-- Backup: no existing row is changed or deleted, so there is nothing to back
-- up; the rollback removes only what this migration (and the pace code) adds.
-- Rollback: scripts/rollback-264-staff-notice-pace-and-morning.sql
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE staff_notices ADD COLUMN IF NOT EXISTS notice_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS staff_notices_user_key
  ON staff_notices (staff_user_id, notice_key)
  WHERE notice_key IS NOT NULL;

INSERT INTO staff_notices (staff_user_id, from_label, body, notice_key)
SELECT u.id, 'Arthur', 'Good morning Ronald, hope you''re well! Yesterday you did 58 of 100 calls, so thank you for pushing on. Today let''s hit the full 100. Your list and call backs are on your screen. Log every outcome as you go. You''ve got this! Arthur', 'morning:2026-12-01'
FROM users u
WHERE lower(u.email) = 'ronald@staff.makaug.internal'
ON CONFLICT (staff_user_id, notice_key) WHERE notice_key IS NOT NULL DO NOTHING;
