-- 262: New staff notice for Ronald from Philip (43 calls, talk at 4).
-- Arthur, 30 Nov 2026 12:42 UK: "Send it as from Philip with the
-- 'Calls: 43 of 100, let's talk at 4' text".
--
-- The banner shows every unacknowledged notice, oldest first, so the
-- outdated 31-calls Philip notice from migration 261 would appear above
-- this one. This migration backs that notice up, marks it acknowledged
-- (superseded), then inserts the new unacknowledged notice. Idempotent.
-- Ronald is looked up by email. No application code changes.
-- Rollback: scripts/rollback-262-staff-notice-43-calls.sql
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS migration_262_staff_notice_backup (
  notice_id BIGINT PRIMARY KEY,
  staff_user_id UUID NOT NULL,
  from_label TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  acknowledged_at TIMESTAMPTZ,
  backed_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO migration_262_staff_notice_backup (
  notice_id, staff_user_id, from_label, body, created_at, acknowledged_at
)
SELECT n.id, n.staff_user_id, n.from_label, n.body, n.created_at, n.acknowledged_at
  FROM staff_notices n
  JOIN users u ON u.id = n.staff_user_id
 WHERE lower(u.email) = 'ronald@staff.makaug.internal'
   AND n.acknowledged_at IS NULL
   AND n.from_label = 'Philip'
   AND n.body = 'Ronald: you have 31 calls logged so far today. The 1pm mark is 40. You need to reach 100 by the end of the day, with every outcome logged here, including the 11 numbers you opened that have no outcome yet. Reply and tell me when you''ll catch up. Philip'
ON CONFLICT (notice_id) DO NOTHING;

UPDATE staff_notices n
   SET acknowledged_at = NOW()
  FROM migration_262_staff_notice_backup b
 WHERE n.id = b.notice_id
   AND n.acknowledged_at IS NULL;

INSERT INTO staff_notices (staff_user_id, from_label, body)
SELECT u.id, 'Philip', 'Ronald, you are at 43 calls against 100 today and most were call backs. Please start on today''s list now and aim for 25 more before 18:00. We speak at 4pm Kampala time. Reply with a quick yes. Philip'
FROM users u
WHERE lower(u.email) = 'ronald@staff.makaug.internal'
  AND NOT EXISTS (
    SELECT 1
    FROM staff_notices n
    WHERE n.staff_user_id = u.id
      AND n.body = 'Ronald, you are at 43 calls against 100 today and most were call backs. Please start on today''s list now and aim for 25 more before 18:00. We speak at 4pm Kampala time. Reply with a quick yes. Philip'
      AND n.acknowledged_at IS NULL
  );
