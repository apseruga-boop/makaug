-- Manual rollback for db/migrations/304_zam_december_payslip_update.sql
-- This file is not in db/migrations, so scripts/migrate.js does not run it.
-- Restores Zam's previous December payslip file and her payslip notice from
-- migration_304_zam_payslip_backup (kept inside the database, never in the
-- repo). Ronald's slip is not touched. Then removes the migration record so
-- it could be applied again.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

UPDATE staff_payslips p
   SET file_name = b.file_name, file_bytes = b.file_bytes, byte_size = b.byte_size,
       sha256 = b.sha256, viewed_at = b.viewed_at, updated_at = b.updated_at
  FROM migration_304_zam_payslip_backup b
 WHERE p.id = b.payslip_id AND p.id = 2;

UPDATE staff_notices n
   SET body = b.notice_body, acknowledged_at = b.notice_acknowledged_at,
       pinned_until = b.notice_pinned_until, payslip_id = b.notice_payslip_id
  FROM migration_304_zam_payslip_backup b
 WHERE n.id = b.notice_id;

DELETE FROM schema_migrations WHERE filename = '304_zam_december_payslip_update.sql';
COMMIT;
