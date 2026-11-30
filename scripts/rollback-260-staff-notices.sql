-- Rollback for migration 260: the Message from Arthur banner table and
-- Ronald's seeded notice are removed if you run this.
BEGIN;
DELETE FROM staff_notices
WHERE from_label = 'Arthur'
  AND body = 'Ronald: you have 31 calls logged so far today. The 1pm mark is 40. You need to reach 100 by the end of the day, with every outcome logged here, including the 11 numbers you opened that have no outcome yet. Reply and tell me when you''ll catch up. Arthur';
DROP TABLE IF EXISTS staff_notices;
DELETE FROM schema_migrations WHERE filename = '260_staff_notices.sql';
COMMIT;
