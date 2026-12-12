-- Manual rollback for db/migrations/290_public_listing_flags.sql and
-- 291_public_listing_flags_backfill.sql.
-- This file is not in db/migrations, so scripts/migrate.js does not run it.
--
-- Deploy the previous application first. That build reads found-online,
-- post date and test-listing answers from extra_fields again and ignores the
-- stored columns. Dropping them while the new build is still serving will
-- make public listing queries fail.
--
-- Listing rows, extra_fields and updated_at are left as they are.

SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '120s';

DROP INDEX IF EXISTS idx_properties_public_live_bucket_count_v4;

DROP TRIGGER IF EXISTS properties_set_public_flags ON properties;

DROP FUNCTION IF EXISTS properties_set_public_flags();
DROP FUNCTION IF EXISTS property_is_found_online(properties);
DROP FUNCTION IF EXISTS property_found_online_posted_at(properties);
DROP FUNCTION IF EXISTS property_is_launch_test(properties);
DROP FUNCTION IF EXISTS makaug_source_date(text);

ALTER TABLE properties
  DROP COLUMN IF EXISTS is_found_online,
  DROP COLUMN IF EXISTS found_online_posted_at,
  DROP COLUMN IF EXISTS is_launch_test;
