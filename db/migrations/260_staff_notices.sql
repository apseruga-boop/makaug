-- Staff notices (Arthur, 30 Nov 2026): a message from Arthur to one
-- staff login, shown as a banner on /staff-dashboard until they tap Got it.
-- New table only, plus one idempotent seed for Ronald. Nothing existing
-- changes. In-app only: nothing here sends a WhatsApp, SMS or email.
-- Rollback: scripts/rollback-260-staff-notices.sql
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS staff_notices (
  id BIGSERIAL PRIMARY KEY,
  staff_user_id UUID NOT NULL REFERENCES users(id),
  from_label TEXT NOT NULL DEFAULT 'Arthur',
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  acknowledged_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS staff_notices_unread
  ON staff_notices (staff_user_id, created_at ASC, id ASC)
  WHERE acknowledged_at IS NULL;

-- Seed Arthur's message for Ronald once. Look up the staff user by email so
-- this public repo does not hard-code a user id. Re-running is a no-op if an
-- unacknowledged copy of the same text is already waiting.
INSERT INTO staff_notices (staff_user_id, from_label, body)
SELECT u.id, 'Arthur', 'Ronald: you have 31 calls logged so far today. The 1pm mark is 40. You need to reach 100 by the end of the day, with every outcome logged here, including the 11 numbers you opened that have no outcome yet. Reply and tell me when you''ll catch up. Arthur'
FROM users u
WHERE lower(u.email) = 'ronald@staff.makaug.internal'
  AND NOT EXISTS (
    SELECT 1
    FROM staff_notices n
    WHERE n.staff_user_id = u.id
      AND n.body = 'Ronald: you have 31 calls logged so far today. The 1pm mark is 40. You need to reach 100 by the end of the day, with every outcome logged here, including the 11 numbers you opened that have no outcome yet. Reply and tell me when you''ll catch up. Arthur'
      AND n.acknowledged_at IS NULL
  );
