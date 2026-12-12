-- Fills is_found_online, found_online_posted_at and is_launch_test (290) on
-- the rows that existed before its trigger, then builds the count index.
--
-- The file holds CREATE INDEX CONCURRENTLY, so scripts/migrate.js runs it
-- outside a transaction, statement by statement. The backfill commits every
-- 250 rows: searches keep reading properties throughout, and writes wait
-- only for the batch in hand, while trg_properties_updated_at is switched
-- off as in 180 so updated_at is not touched. Only rows whose answer differs
-- are rewritten, so running it again changes nothing. A failed batch rolls
-- back with its trigger switch; the next run picks up where it stopped.

DO $backfill$
DECLARE
  last_id uuid := '00000000-0000-0000-0000-000000000000';
  batch_ids uuid[];
  keep_updated_at boolean := EXISTS (
    SELECT 1
      FROM pg_trigger
     WHERE tgname = 'trg_properties_updated_at'
       AND tgrelid = 'public.properties'::regclass
       AND NOT tgisinternal
  );
BEGIN
  LOOP
    PERFORM set_config('lock_timeout', '8s', true);

    SELECT array_agg(next_rows.id ORDER BY next_rows.id)
      INTO batch_ids
      FROM (
        SELECT id FROM properties WHERE id > last_id ORDER BY id LIMIT 250
      ) AS next_rows;
    EXIT WHEN batch_ids IS NULL;
    last_id := batch_ids[array_upper(batch_ids, 1)];

    IF keep_updated_at THEN
      ALTER TABLE properties DISABLE TRIGGER trg_properties_updated_at;
    END IF;

    UPDATE properties AS p
       SET is_found_online = computed.found_online,
           found_online_posted_at = computed.posted_at,
           is_launch_test = computed.launch_test
      FROM (
        SELECT id,
               property_is_found_online(properties) AS found_online,
               CASE WHEN property_is_found_online(properties)
                    THEN property_found_online_posted_at(properties)
               END AS posted_at,
               property_is_launch_test(properties) AS launch_test
          FROM properties
         WHERE id = ANY(batch_ids)
      ) AS computed
     WHERE p.id = computed.id
       AND (p.is_found_online IS DISTINCT FROM computed.found_online
         OR p.found_online_posted_at IS DISTINCT FROM computed.posted_at
         OR p.is_launch_test IS DISTINCT FROM computed.launch_test);

    IF keep_updated_at THEN
      ALTER TABLE properties ENABLE TRIGGER trg_properties_updated_at;
    END IF;

    COMMIT;
  END LOOP;
END
$backfill$;

ANALYZE properties;

-- The live half of the public inventory count, as 202, now that the
-- test-listing filter is the stored is_launch_test. The predicate is the
-- live half word for word (has_public_media, live status, NOT
-- publicLaunchTestListingFastCondition('')), so the count reads only the four
-- bucket columns. Keep it in sync with that function.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_properties_public_live_bucket_count_v4
  ON properties (listing_type, students_welcome, property_type, price_period)
  WHERE has_public_media
    AND LOWER(COALESCE(status, '')) IN ('approved', 'live', 'published')
    AND NOT is_launch_test;
