-- Manual rollback for db/migrations/295_staff_payslips.sql.
-- This file is not in db/migrations, so scripts/migrate.js does not run it.
-- Removes every payslip notice and the staff_payslips table (this also removes
-- any payslip King uploaded later, so download them first if they are needed),
-- and the two staff_notices columns the migration added.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DELETE FROM staff_notices WHERE notice_key LIKE 'payslip:%' OR payslip_id IS NOT NULL;
ALTER TABLE staff_notices DROP COLUMN IF EXISTS payslip_id;
ALTER TABLE staff_notices DROP COLUMN IF EXISTS visible_from;
DROP TABLE IF EXISTS staff_payslips;

DELETE FROM schema_migrations WHERE filename = '295_staff_payslips.sql';
COMMIT;
