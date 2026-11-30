-- 261: Ronald's existing staff notice is from Philip, not Arthur.
-- Arthur, 30 Nov 2026 10:59 UK: the message should be from Philip. Approved to
-- change it and put it live. Spell the name Philip.
--
-- Idempotent data change only. Backs up the unacknowledged notice first.
-- Sets from_label to Philip and changes only the trailing signature in the
-- body from Arthur to Philip. Nothing else in the body changes. A notice
-- already updated, or already acknowledged, is left alone.
-- Rollback: scripts/rollback-261-staff-notice-from-philip.sql
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS migration_261_staff_notice_backup (
  notice_id BIGINT PRIMARY KEY,
  staff_user_id UUID NOT NULL,
  from_label TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  acknowledged_at TIMESTAMPTZ,
  backed_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO migration_261_staff_notice_backup (
  notice_id, staff_user_id, from_label, body, created_at, acknowledged_at
)
SELECT n.id, n.staff_user_id, n.from_label, n.body, n.created_at, n.acknowledged_at
  FROM staff_notices n
  JOIN users u ON u.id = n.staff_user_id
 WHERE lower(u.email) = 'ronald@staff.makaug.internal'
   AND n.acknowledged_at IS NULL
   AND n.from_label = 'Arthur'
   AND n.body = 'Ronald: you have 31 calls logged so far today. The 1pm mark is 40. You need to reach 100 by the end of the day, with every outcome logged here, including the 11 numbers you opened that have no outcome yet. Reply and tell me when you''ll catch up. Arthur'
ON CONFLICT (notice_id) DO NOTHING;

UPDATE staff_notices n
   SET from_label = 'Philip',
       body = 'Ronald: you have 31 calls logged so far today. The 1pm mark is 40. You need to reach 100 by the end of the day, with every outcome logged here, including the 11 numbers you opened that have no outcome yet. Reply and tell me when you''ll catch up. Philip'
  FROM migration_261_staff_notice_backup b
 WHERE n.id = b.notice_id
   AND n.acknowledged_at IS NULL
   AND (
     n.from_label IS DISTINCT FROM 'Philip'
     OR n.body IS DISTINCT FROM 'Ronald: you have 31 calls logged so far today. The 1pm mark is 40. You need to reach 100 by the end of the day, with every outcome logged here, including the 11 numbers you opened that have no outcome yet. Reply and tell me when you''ll catch up. Philip'
   );
