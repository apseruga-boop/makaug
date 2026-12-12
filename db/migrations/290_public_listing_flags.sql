-- Public search read each listing's large extra_fields again and again: up to
-- five times to tell whether it was found online, twice more for its original
-- post date, and once more (with its description) to rule out a launch test
-- listing. On 12 Dec 2026 that kept makaug-postgres at full CPU and the site
-- went down. On a copy shaped like production (5,455 live rows; extra_fields
-- about 25 KB for a found-online post, 11 KB for an agent's), the first page
-- of the public list read 118,000 buffers; without those reads, 581.
--
-- The three answers are stored on the row, as has_public_media (180) stores
-- the photo-or-video one:
--   is_found_online        utils/foundOnlineSql.js foundOnlinePropertySql('p')
--   found_online_posted_at for found-online rows, the first readable date in
--                          FOUND_ONLINE_SOURCE_DATE_KEYS. A date that cannot be
--                          read is skipped; it used to fail the whole search.
--   is_launch_test         services/publicInventoryMetricsService.js
--                          launchTestListingSql('p') IS NOT FALSE
-- The expressions below must stay textually identical to those helpers;
-- tests/public-listing-flags-1212.test.js checks.
--
-- Only the columns, functions and trigger are in this file, so properties is
-- locked for a moment. 291 fills the existing rows in small batches and
-- builds the count index without blocking writes.

SET LOCAL lock_timeout = '8s';

ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS is_found_online boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS found_online_posted_at timestamptz,
  ADD COLUMN IF NOT EXISTS is_launch_test boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION makaug_source_date(value text)
RETURNS timestamptz
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $fn$
BEGIN
  IF btrim(coalesce(value, '')) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN
    RETURN NULL;
  END IF;
  RETURN value::timestamptz;
EXCEPTION WHEN others THEN
  RETURN NULL;
END;
$fn$;

CREATE OR REPLACE FUNCTION property_is_found_online(p properties)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $fn$
  SELECT ((
    LOWER(COALESCE(p.source, '')) = 'found_online_property_source_v1'
    OR LOWER(COALESCE(p.listed_via, '')) = 'found_online'
    OR LOWER(COALESCE(p.extra_fields->>'source_badge', '')) IN ('found_online', 'found online', 'sourced_online', 'sourced online')
    OR LOWER(COALESCE(p.extra_fields->>'found_online', 'false')) IN ('true', '1', 'yes')
    OR LOWER(COALESCE(p.extra_fields->>'found_online_candidate', 'false')) IN ('true', '1', 'yes')
    OR LOWER(COALESCE(p.extra_fields->>'social_search_candidate', 'false')) IN ('true', '1', 'yes')
    OR LOWER(COALESCE(p.extra_fields->>'sourced_inventory_candidate', 'false')) IN ('true', '1', 'yes')
  )) IS TRUE;
$fn$;

CREATE OR REPLACE FUNCTION property_found_online_posted_at(p properties)
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path = public
AS $fn$
  SELECT COALESCE(
    makaug_source_date(p.extra_fields->>'source_published_at'),
    makaug_source_date(p.extra_fields->>'first_posted_online_at'),
    makaug_source_date(p.extra_fields->>'video_published_at'),
    makaug_source_date(p.extra_fields->>'youtube_source_published_at'),
    makaug_source_date(p.extra_fields->>'source_posted_at'),
    makaug_source_date(p.extra_fields->>'original_posted_at')
  );
$fn$;

CREATE OR REPLACE FUNCTION property_is_launch_test(p properties)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $fn$
  SELECT ((
    COALESCE(p.title, '') ILIKE '%SOFT LAUNCH TEST - DELETE%' OR COALESCE(p.title, '') ILIKE '%QA TEST - DELETE%' OR COALESCE(p.title, '') ILIKE '%MAKAUG TRAINING%' OR COALESCE(p.title, '') ILIKE '%REMOVE AFTER QA%'
    OR COALESCE(p.description, '') ~* '(SOFT LAUNCH TEST - DELETE|QA TEST - DELETE|MAKAUG TRAINING|REMOVE AFTER QA)'
    OR LOWER(TRIM(COALESCE(p.title, ''))) IN ('sdgsdgd', 'sgsgsgsgs')
    OR COALESCE(p.source, '') ~* '(qa|test|demo|soft_launch|launch_proof)'
    OR COALESCE(p.listed_via, '') ~* '(qa|test|demo|soft_launch|launch_proof)'
    OR COALESCE(p.lister_name, '') ~* '(qa test delete|qa owner|dummy|sample)'
    OR COALESCE(p.lister_email, '') ~* '(makaug\.invalid|test@|qa@|dummy|sample)'
    OR COALESCE(p.inquiry_reference, '') ~* '^(SLT|QA|TEST|DUMMY|SAMPLE)-'
    OR (
      p.extra_fields ?| ARRAY['qa_test_delete', 'soft_launch_test', 'is_test', 'launch_proof', 'non_public_test']::text[]
      AND (
      COALESCE(p.extra_fields->>'qa_test_delete', '') ~* '^(true|1|yes)$'
      OR COALESCE(p.extra_fields->>'soft_launch_test', '') ~* '^(true|1|yes)$'
      OR COALESCE(p.extra_fields->>'is_test', '') ~* '^(true|1|yes)$'
      OR COALESCE(p.extra_fields->>'launch_proof', '') ~* '^(true|1|yes)$'
      OR COALESCE(p.extra_fields->>'non_public_test', '') ~* '^(true|1|yes)$'
      )
    )
  )) IS NOT FALSE;
$fn$;

CREATE OR REPLACE FUNCTION properties_set_public_flags()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $fn$
BEGIN
  NEW.is_found_online := property_is_found_online(NEW);
  NEW.found_online_posted_at := CASE WHEN NEW.is_found_online THEN property_found_online_posted_at(NEW) END;
  NEW.is_launch_test := property_is_launch_test(NEW);
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS properties_set_public_flags ON properties;

-- Every column the three answers read. Fires after properties_assign_inquiry_reference
-- (names run in order), so a new row's reference is already set.
CREATE TRIGGER properties_set_public_flags
  BEFORE INSERT OR UPDATE OF title, description, source, listed_via, lister_name, lister_email, inquiry_reference, extra_fields, created_at
  ON properties
  FOR EACH ROW
  EXECUTE FUNCTION properties_set_public_flags();
