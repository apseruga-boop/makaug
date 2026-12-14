-- 293: listing text clean-up approved by Arthur on 14 Dec 2026 ("yes to this").
--
-- 1. "browse N extracted key image(s)" becomes "view N photo(s) from the
--    video", the wording #1044 writes for new listings. Nothing else in those
--    descriptions changes.
-- 2. Four approved listings whose pasted advert repeats the price in a
--    sentence that only says the price lose that one sentence.
-- 3. Two found-online plots labelled commercial (the advert only lists
--    possible uses, no building) become land: listing_type land,
--    property_type cleared, title and opening line "Land for sale in <area>".
--    Latitude and longitude are not written.
--
-- Left alone: the Kira listing MK-20261214-1FF23E (fixed by staff), Fortune's
-- listings (by agent id), and listings of the in-person-consent users (by
-- marketing_consent_source = 'in_person', matched on the lister phone or the
-- linked agent's user). This file holds no description text, names or phone
-- numbers.
--
-- Guarded: only rows that still contain the old wording / sentence / type are
-- changed. Backup: cleanup_20261214_listing_text_backup (before and after
-- values). Idempotent: runs once; a second run finds nothing left to change.
-- Rollback: scripts/rollback-293-listing-text-cleanup-1412.sql (not run).

SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '120s';

CREATE TABLE IF NOT EXISTS cleanup_20261214_listing_text_backup (
  property_id uuid PRIMARY KEY,
  inquiry_reference text,
  groups text NOT NULL,
  before_description text,
  before_title text,
  before_listing_type text,
  before_property_type text,
  before_latitude numeric,
  before_longitude numeric,
  before_updated_at timestamptz,
  after_description text,
  after_title text,
  after_listing_type text,
  after_property_type text,
  applied_at timestamptz,
  rolled_back_at timestamptz
);

DO $cleanup$
DECLARE
  v_applied timestamptz := clock_timestamp();
  v_fortune_agent uuid := '27b475b1-176c-402c-8877-81ff7ea0e87d';
  v_eki int;
  v_price int;
  v_land int;
  v_bad int;
  r record;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'listing_text_cleanup_293 skipped country_not_ug';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM cleanup_20261214_listing_text_backup) THEN
    RAISE NOTICE 'listing_text_cleanup_293 skipped already_recorded';
    RETURN;
  END IF;

  CREATE TEMP TABLE c293_excluded ON COMMIT DROP AS
  SELECT p.id
    FROM properties p
   WHERE p.inquiry_reference = 'MK-20261214-1FF23E'
      OR p.agent_id = v_fortune_agent
      OR EXISTS (
           SELECT 1 FROM users u
            WHERE u.marketing_consent_source = 'in_person'
              AND length(right(regexp_replace(coalesce(u.phone, ''), '[^0-9]', '', 'g'), 9)) >= 9
              AND right(regexp_replace(coalesce(u.phone, ''), '[^0-9]', '', 'g'), 9)
                = right(regexp_replace(coalesce(p.lister_phone, ''), '[^0-9]', '', 'g'), 9))
      OR EXISTS (
           SELECT 1 FROM agents a JOIN users u ON u.id = a.user_id
            WHERE a.id = p.agent_id
              AND u.marketing_consent_source = 'in_person');

  -- Planned new values per row.
  CREATE TEMP TABLE c293_plan ON COMMIT DROP AS
  SELECT p.id, p.description AS d0, p.title AS t0, p.listing_type AS l0, p.property_type AS p0,
         p.description AS d1, p.title AS t1, p.listing_type AS l1, p.property_type AS p1,
         ''::text AS groups
    FROM properties p
   WHERE p.id NOT IN (SELECT id FROM c293_excluded)
     AND (p.description ~* 'browse [0-9]+ extracted key images?'
       OR p.inquiry_reference IN ('MK-20261210-F1002E', 'MK-20261212-851C1F', 'MK-20261212-FF8807', 'MK-20261212-15D00A',
                                  'MK-20260717-79CA7D', 'MK-20260725-A434C7'))
   FOR UPDATE OF p;

  -- 2. price-only sentence, only on the four named listings, only if present.
  UPDATE c293_plan c SET d1 = replace(c.d1, ' Asking price is 65m only.', ''), groups = groups || 'price'
    FROM properties p WHERE p.id = c.id AND p.inquiry_reference = 'MK-20261210-F1002E'
     AND c.d1 LIKE '% Asking price is 65m only.%';
  UPDATE c293_plan c SET d1 = replace(c.d1, ' Price is ugx..110m only.', ''), groups = groups || 'price'
    FROM properties p WHERE p.id = c.id AND p.inquiry_reference = 'MK-20261212-851C1F'
     AND c.d1 LIKE '% Price is ugx..110m only.%';
  UPDATE c293_plan c SET d1 = replace(c.d1, ' Price is ugx. 140m only.', ''), groups = groups || 'price'
    FROM properties p WHERE p.id = c.id AND p.inquiry_reference = 'MK-20261212-FF8807'
     AND c.d1 LIKE '% Price is ugx. 140m only.%';
  UPDATE c293_plan c SET d1 = replace(c.d1, ' Price is ugx..250m.', ''), groups = groups || 'price'
    FROM properties p WHERE p.id = c.id AND p.inquiry_reference = 'MK-20261212-15D00A'
     AND c.d1 LIKE '% Price is ugx..250m.%';

  -- 1. video wording.
  UPDATE c293_plan c
     SET d1 = regexp_replace(
                regexp_replace(c.d1, 'browse 1 extracted key image([^s]|$)', 'view 1 photo from the video\1', 'g'),
                'browse ([0-9]+) extracted key images', 'view \1 photos from the video', 'g'),
         groups = groups || '+eki'
   WHERE c.d1 ~ 'browse [0-9]+ extracted key images?';

  -- 3. the two plots become land; opening line = text before the first ". ".
  UPDATE c293_plan c
     SET l1 = 'land', p1 = NULL, t1 = 'Land for sale in Kyanja',
         d1 = 'Land for sale in Kyanja. ' || substr(c.d1, strpos(c.d1, '. ') + 2),
         groups = groups || '+land'
    FROM properties p
   WHERE p.id = c.id AND p.inquiry_reference = 'MK-20260717-79CA7D'
     AND c.l0 = 'commercial' AND strpos(c.d1, '. ') > 0;
  UPDATE c293_plan c
     SET l1 = 'land', p1 = NULL, t1 = 'Land for sale in Kibuli',
         d1 = 'Land for sale in Kibuli. ' || substr(c.d1, strpos(c.d1, '. ') + 2),
         groups = groups || '+land'
    FROM properties p
   WHERE p.id = c.id AND p.inquiry_reference = 'MK-20260725-A434C7'
     AND c.l0 = 'commercial' AND strpos(c.d1, '. ') > 0;

  DELETE FROM c293_plan WHERE groups = '';
  UPDATE c293_plan SET groups = ltrim(groups, '+');

  INSERT INTO cleanup_20261214_listing_text_backup (
    property_id, inquiry_reference, groups,
    before_description, before_title, before_listing_type, before_property_type,
    before_latitude, before_longitude, before_updated_at,
    after_description, after_title, after_listing_type, after_property_type, applied_at)
  SELECT c.id, p.inquiry_reference, c.groups,
         p.description, p.title, p.listing_type, p.property_type,
         p.latitude, p.longitude, p.updated_at,
         c.d1, c.t1, c.l1, c.p1, v_applied
    FROM c293_plan c JOIN properties p ON p.id = c.id;

  UPDATE properties p
     SET description = c.d1, title = c.t1, listing_type = c.l1, property_type = c.p1
    FROM c293_plan c
   WHERE p.id = c.id
     AND p.description IS NOT DISTINCT FROM c.d0
     AND p.title IS NOT DISTINCT FROM c.t0
     AND p.listing_type IS NOT DISTINCT FROM c.l0
     AND p.property_type IS NOT DISTINCT FROM c.p0;

  SELECT count(*) INTO v_bad
    FROM properties p JOIN cleanup_20261214_listing_text_backup b ON b.property_id = p.id
   WHERE p.latitude IS DISTINCT FROM b.before_latitude
      OR p.longitude IS DISTINCT FROM b.before_longitude
      OR p.description IS DISTINCT FROM b.after_description
      OR p.title IS DISTINCT FROM b.after_title
      OR p.listing_type IS DISTINCT FROM b.after_listing_type
      OR p.property_type IS DISTINCT FROM b.after_property_type;
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'listing_text_cleanup_293 verification_failed % rows', v_bad;
  END IF;

  SELECT count(*) FILTER (WHERE groups LIKE '%eki%'),
         count(*) FILTER (WHERE groups LIKE '%price%'),
         count(*) FILTER (WHERE groups LIKE '%land%')
    INTO v_eki, v_price, v_land
    FROM cleanup_20261214_listing_text_backup;
  RAISE NOTICE 'listing_text_cleanup_293 done video_wording % price_sentence % land %',
    v_eki, v_price, v_land;
END
$cleanup$;
