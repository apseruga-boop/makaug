-- 268: Fill in the bedrooms on live listings that state them in their own title.
--
-- An advert found online was saved with no bedrooms unless its title used the
-- singular ("2 bedroom", "3-bed"). "2 bedrooms", "3bedrooms 2bathrooms" and
-- "one bedroom & sitting room" got none, and a search by bedrooms never shows
-- such a listing. New adverts are read properly since #944. This is for the
-- ones already live.
--
-- It sets bedrooms on a live rent or sale listing that has none, when its
-- title names exactly one number of bedrooms from 1 to 10: "2 bedrooms",
-- "3bedrooms", "two bedroomed", "4 bed", "2br". These are left for a person:
--   * two sizes on offer ("2 & 3 bedrooms", "2 or 3 bedroom", "2-3 bedrooms")
--   * several homes sold or let together ("9 two-bedroom apartments",
--     "3 units each has 2 bedrooms", an apartment block, rentals for sale)
--   * an office, a shop, a hotel or a hostel
--   * more than ten bedrooms
-- Run against the 3,288 live rent and sale titles read from the public site
-- on 2 Dec 2026, it filled 354: 132 to rent and 222 for sale. A looser count
-- that morning was 382; the other 28 are the blocks, the lists of sizes and
-- an office.
-- Nothing else on the row changes: not the title, the kind of home, the
-- price, the status or updated_at.
--
-- Uganda only. Idempotent. Backup: migration_268_bedrooms_from_titles_backup.
-- Rollback: scripts/rollback-268-bedrooms-from-titles.sql
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '120s';

CREATE TABLE IF NOT EXISTS migration_268_bedrooms_from_titles_backup (
  property_id uuid PRIMARY KEY,
  inquiry_reference text,
  listing_type text NOT NULL,
  title text NOT NULL,
  before_bedrooms integer,
  new_bedrooms integer NOT NULL,
  applied_at timestamptz NOT NULL,
  rolled_back_at timestamptz
);

DO $fill$
DECLARE
  v_applied timestamptz := clock_timestamp();
  v_has_trigger boolean;
  v_fill int;
  r record;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'bedrooms_from_titles_268 skipped country_not_ug';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM migration_268_bedrooms_from_titles_backup) THEN
    RAISE NOTICE 'bedrooms_from_titles_268 skipped already_recorded';
    RETURN;
  END IF;

  -- The number has to stand on its own ("4.5 bedroom" and "A12 bedroom" name
  -- none; ",one bedroom" after a stray comma names one), and the word has to
  -- end there ("1 bedsitter" and "2 brand new" name none).
  CREATE TEMP TABLE bedrooms_from_titles_268_targets ON COMMIT DROP AS
  WITH named AS (
    SELECT
      p.id,
      p.inquiry_reference,
      p.listing_type,
      p.title,
      p.bedrooms,
      ARRAY(
        SELECT DISTINCT
          CASE lower(m[1])
            WHEN 'one' THEN 1 WHEN 'two' THEN 2 WHEN 'three' THEN 3 WHEN 'four' THEN 4 WHEN 'five' THEN 5
            WHEN 'six' THEN 6 WHEN 'seven' THEN 7 WHEN 'eight' THEN 8 WHEN 'nine' THEN 9 WHEN 'ten' THEN 10
            ELSE m[1]::int
          END
        FROM regexp_matches(
          p.title,
          '(?<![[:alnum:]])(?<!\d[.,])(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s*[-–—]?\s*(?:bed\s?rooms?|bedroomed|beds?|bdrms?|brs?)(?![[:alpha:]])',
          'gi'
        ) AS m
      ) AS counts
    FROM properties p
    WHERE lower(coalesce(p.status, '')) IN ('approved', 'live', 'published')
      AND lower(coalesce(p.listing_type, '')) IN ('rent', 'sale')
      AND coalesce(p.bedrooms, 0) = 0
      AND p.title IS NOT NULL
      -- Two sizes on offer: "2 & 3 bedrooms", "2 or 3 bedroom", "2-3 bedrooms", "2, 3 bedrooms".
      AND p.title !~* '(?<![[:alnum:].])(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:&amp;|&|\+|/|,|-|–|—|and|or|to)\s*(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s*[-–—]?\s*(?:bed\s?rooms?|bedroomed|beds?|bdrms?|brs?)(?![[:alpha:]])'
      -- Several homes, not one: "9 two-bedroom apartments", "3 2 Bedrooms House".
      AND p.title !~* '(?<![[:alnum:].,])\d{1,3}\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s*[-–—]?\s*(?:bed\s?rooms?|bedroomed|beds?|bdrms?|brs?)(?![[:alpha:]])'
      AND p.title !~* '\m(units?|blocks?|bloc|rentals|each)\M'
      AND p.title !~* '\m\d{1,3}\s+(houses|homes|apartments|flats)\M'
      -- An office, a shop, a hotel or a hostel is not a home of that size.
      AND p.title !~* '\m(commercial|offices?|shops?|warehouses?|hotels?|hostels?|lodges?|motels?|guest\s?houses?|schools?)\M'
  )
  SELECT id, inquiry_reference, listing_type, title, bedrooms AS before_bedrooms, counts[1] AS new_bedrooms
  FROM named
  WHERE cardinality(counts) = 1
    AND counts[1] BETWEEN 1 AND 10;

  SELECT count(*) INTO v_fill FROM bedrooms_from_titles_268_targets;
  IF v_fill = 0 THEN
    RAISE NOTICE 'bedrooms_from_titles_268 skipped no_matching_rows';
    RETURN;
  END IF;

  -- updated_at is left as it is: these listings have not been looked at again.
  SELECT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_properties_updated_at'
      AND tgrelid = 'properties'::regclass
      AND NOT tgisinternal
  ) INTO v_has_trigger;
  IF v_has_trigger THEN
    ALTER TABLE properties DISABLE TRIGGER trg_properties_updated_at;
  END IF;

  INSERT INTO migration_268_bedrooms_from_titles_backup (
    property_id, inquiry_reference, listing_type, title, before_bedrooms, new_bedrooms, applied_at
  )
  SELECT id, inquiry_reference, listing_type, title, before_bedrooms, new_bedrooms, v_applied
  FROM bedrooms_from_titles_268_targets;

  UPDATE properties p
  SET bedrooms = t.new_bedrooms
  FROM bedrooms_from_titles_268_targets t
  WHERE p.id = t.id
    AND coalesce(p.bedrooms, 0) = 0;

  IF v_has_trigger THEN
    ALTER TABLE properties ENABLE TRIGGER trg_properties_updated_at;
  END IF;

  FOR r IN
    SELECT listing_type, count(*)::int AS n
    FROM bedrooms_from_titles_268_targets
    GROUP BY listing_type
    ORDER BY listing_type
  LOOP
    RAISE NOTICE 'bedrooms_from_titles_268 % %', r.listing_type, r.n;
  END LOOP;
  RAISE NOTICE 'bedrooms_from_titles_268 filled %', v_fill;
END;
$fill$;
