-- Manual rollback for db/migrations/263_listing_fee_sent_at_backfill.sql.
-- This file is not in db/migrations, so scripts/migrate.js does not run it.
-- It restores sent_at and sent_status on the backed-up pay links. The
-- backup table is kept.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

UPDATE pay_links l
   SET sent_at = b.before_sent_at,
       sent_status = b.before_sent_status,
       updated_at = NOW()
  FROM migration_263_pay_links_sent_backup b
 WHERE b.pay_link_id = l.id;

DELETE FROM schema_migrations WHERE filename = '263_listing_fee_sent_at_backfill.sql';
COMMIT;
