-- Manual rollback for db/migrations/271_zamu_caller_login.sql.
-- This file is not in db/migrations, so scripts/migrate.js does not run it.
-- 1. Rows still uncalled go back to Ronald with their old day (2099 reserve).
--    Rows Zamu has already called stay hers, with their history.
-- 2. Moderator 2 is restored from the backup row (old name, email, phone,
--    password hash and profile). Her one-time setup links are revoked.
-- 3. Her commission, target and staff-change rows are removed (only if she has
--    no calls on record; otherwise she is only switched off).
-- The backup tables are kept.
BEGIN;
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '60s';

UPDATE outreach_list_numbers o
   SET person_key = b.old_person_key, list_day = b.old_list_day
  FROM migration_271_zamu_list_backup b
 WHERE o.id = b.outreach_id AND o.person_key = 'zamu'
   AND NOT EXISTS (SELECT 1 FROM call_attempts a WHERE a.phone_key = o.phone_key);

DELETE FROM call_list_topup_log WHERE source = 'split_reserve_271';

UPDATE staff_setup_links SET revoked_at = NOW()
 WHERE user_id IN (SELECT user_id FROM migration_271_zamu_user_backup) AND used_at IS NULL AND revoked_at IS NULL;

-- If she has made calls, keep her user row as she is but switch her off.
UPDATE users SET status = 'suspended', updated_at = NOW()
 WHERE id IN (SELECT user_id FROM migration_271_zamu_user_backup)
   AND EXISTS (SELECT 1 FROM call_attempts WHERE person_key = 'zamu');

UPDATE users u
   SET first_name = b.before_row->>'first_name',
       last_name = b.before_row->>'last_name',
       email = b.before_row->>'email',
       phone = b.before_row->>'phone',
       password_hash = b.before_row->>'password_hash',
       status = b.before_row->>'status',
       preferred_contact_channel = b.before_row->>'preferred_contact_channel',
       profile_data = b.before_row->'profile_data',
       updated_at = NOW()
  FROM migration_271_zamu_user_backup b
 WHERE u.id = b.user_id AND b.rolled_back_at IS NULL
   AND NOT EXISTS (SELECT 1 FROM call_attempts WHERE person_key = 'zamu');

DELETE FROM commission_staff WHERE person_key = 'zamu' AND NOT EXISTS (SELECT 1 FROM call_attempts WHERE person_key = 'zamu');
UPDATE commission_staff SET active = FALSE WHERE person_key = 'zamu';
DELETE FROM call_targets WHERE person_key = 'zamu' AND set_by LIKE 'migration 271%';
DELETE FROM staff_changes WHERE person_key = 'zamu' AND actor LIKE 'migration 271%'
  AND NOT EXISTS (SELECT 1 FROM call_attempts WHERE person_key = 'zamu');

UPDATE migration_271_zamu_user_backup SET rolled_back_at = NOW()
 WHERE NOT EXISTS (SELECT 1 FROM call_attempts WHERE person_key = 'zamu');
DELETE FROM schema_migrations WHERE filename = '271_zamu_caller_login.sql'
  AND EXISTS (SELECT 1 FROM migration_271_zamu_user_backup WHERE rolled_back_at IS NOT NULL);
COMMIT;
