-- Manual rollback for db/migrations/305_ronald_december_paid_notice.sql
-- This file is not in db/migrations, so scripts/migrate.js does not run it.
-- Restores Ronald's previous December payslip notice from
-- migration_305_ronald_notice_backup. No payslip file is touched. Then removes
-- the migration record so it could be applied again.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

UPDATE staff_notices n
   SET from_label = b.from_label, body = b.body, acknowledged_at = b.acknowledged_at,
       pinned_until = b.pinned_until, visible_from = b.visible_from, payslip_id = b.payslip_id
  FROM migration_305_ronald_notice_backup b
 WHERE n.id = b.notice_id AND n.id = 81;

DELETE FROM schema_migrations WHERE filename = '305_ronald_december_paid_notice.sql';
COMMIT;
