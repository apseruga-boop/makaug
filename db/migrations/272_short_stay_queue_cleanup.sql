-- 272: Tidy the short-stay queue.
--
-- Arthur, 5 Dec 2026: "fix everything". Read-only look at the queue that day:
--
--  1. Migration 208 (10 Nov) moved 73 found-online rentals into the short-stay
--     queue because a hashtag or the word "Airbnb" was in the post. 24 of those
--     still waiting have no nightly, daily or short-stay wording and a monthly
--     price (or none): they are ordinary rentals. They go back to the rentals
--     flow in the state they had before 208 (the status and stage kept in
--     short_stay_found_online_208_backup), and the stay row is removed. Photos
--     and moderation history of the stay are kept in this migration's backup.
--  2. Five waiting stays are junk or a copy: two houses and a guest house for
--     sale (ST-000080/81/82), a post with no details (ST-000084), and
--     ST-000012, the same Bunga apartment as ST-000011 from the same poster.
--     They are rejected, not deleted.
--  3. Real short stays keep their place in the queue, and get the nightly
--     price and area their own post states. Where a post names a price per
--     night (UGX, or USD at 3,800), that figure is set and "price on
--     application" is cleared. Where it names none, nothing is invented: the
--     stay stays "price on application" and shows under Needs price in the staff
--     desk. The sentence "The guide price shown in the source is USh X/month",
--     which 208 wrote from a monthly guess, is removed from these stays'
--     descriptions.
--
-- Nothing is approved or published here, no approval check is changed, and
-- nobody is messaged. A stay that is already live is not touched. Approval
-- stays with the moderator and the King.
--
-- Backup: short_stay_272_backup (whole stay row, photos and review history,
-- and the rental's row for the ones sent back).
-- Rollback: scripts/rollback-272-short-stay-cleanup.sql (outside db/migrations,
-- so deploy does not run it).
-- Idempotent: a stay already in the backup is skipped. Uganda only.
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '120s';

CREATE TABLE IF NOT EXISTS short_stay_272_backup (
  st_listing_id uuid PRIMARY KEY,
  reference text NOT NULL,
  action text NOT NULL,
  before_row jsonb NOT NULL,
  before_media jsonb NOT NULL DEFAULT '[]'::jsonb,
  before_events jsonb NOT NULL DEFAULT '[]'::jsonb,
  property_id uuid,
  property_before jsonb,
  applied_at timestamptz NOT NULL DEFAULT NOW(),
  rolled_back_at timestamptz
);

DO $cleanup_272$
DECLARE
  v_at timestamptz := clock_timestamp();
  v_returned int := 0;
  v_rejected int := 0;
  v_fixed int := 0;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'short_stay_cleanup_272 skipped country_not_ug';
    RETURN;
  END IF;
  IF to_regclass('st_listing') IS NULL OR to_regclass('short_stay_found_online_208_backup') IS NULL THEN
    RAISE NOTICE 'short_stay_cleanup_272 skipped no_short_stay_tables';
    RETURN;
  END IF;

  -- 1. Rentals sent back ---------------------------------------------------
  CREATE TEMP TABLE ss272_return ON COMMIT DROP AS
  SELECT s.id AS st_id, s.reference, b.property_id, b.before_status, b.before_moderation_stage
    FROM st_listing s
    JOIN short_stay_found_online_208_backup b ON b.st_listing_id = s.id AND b.rolled_back_at IS NULL
    JOIN properties p ON p.id = b.property_id
   WHERE s.reference IN (
           'ST-000005','ST-000006','ST-000013','ST-000014','ST-000020','ST-000021',
           'ST-000022','ST-000023','ST-000026','ST-000028','ST-000029','ST-000031',
           'ST-000032','ST-000034','ST-000038','ST-000040','ST-000042','ST-000044',
           'ST-000054','ST-000058','ST-000060','ST-000062','ST-000067','ST-000070')
     AND s.moderation_stage = 'staff_review'
     AND p.status = 'hidden'
     AND COALESCE(p.extra_fields->>'migration_208', '') = 'true'
     AND NOT EXISTS (SELECT 1 FROM short_stay_272_backup x WHERE x.st_listing_id = s.id);

  INSERT INTO short_stay_272_backup
    (st_listing_id, reference, action, before_row, before_media, before_events, property_id, property_before, applied_at)
  SELECT r.st_id, r.reference, 'return_to_rentals', to_jsonb(s),
         COALESCE((SELECT jsonb_agg(to_jsonb(m)) FROM st_listing_media m WHERE m.listing_id = s.id), '[]'::jsonb),
         COALESCE((SELECT jsonb_agg(to_jsonb(e)) FROM st_listing_moderation_event e WHERE e.listing_id = s.id), '[]'::jsonb),
         r.property_id, to_jsonb(p), v_at
    FROM ss272_return r
    JOIN st_listing s ON s.id = r.st_id
    JOIN properties p ON p.id = r.property_id;

  UPDATE properties p SET
    status = r.before_status,
    moderation_stage = r.before_moderation_stage,
    extra_fields = (COALESCE(p.extra_fields, '{}'::jsonb)
        - 'migration_208' - 'moved_to_st_listing_id' - 'moved_to_short_stay_reference' - 'hidden_reason')
      || jsonb_build_object('returned_from_short_stays_272', to_jsonb(v_at)),
    updated_at = v_at
  FROM ss272_return r
  WHERE p.id = r.property_id;

  UPDATE short_stay_found_online_208_backup b SET rolled_back_at = v_at
    FROM ss272_return r WHERE b.property_id = r.property_id;

  DELETE FROM st_listing s USING ss272_return r WHERE s.id = r.st_id;
  GET DIAGNOSTICS v_returned = ROW_COUNT;

  -- 2. Junk and copies rejected --------------------------------------------
  CREATE TEMP TABLE ss272_reject ON COMMIT DROP AS
  SELECT s.id AS st_id, s.reference, s.moderation_stage AS stage_from, v.reason
    FROM st_listing s
    JOIN (VALUES
      ('ST-000012', 'Same Bunga apartment, poster and price as ST-000011, which is kept.'),
      ('ST-000080', 'A house for sale, not a short stay.'),
      ('ST-000081', 'A guest house for sale, not a short stay.'),
      ('ST-000082', 'A guest house for sale, not a short stay.'),
      ('ST-000084', 'A found-online post with no price, area or description to review.')
    ) AS v(ref, reason) ON v.ref = s.reference
   WHERE s.moderation_stage IN ('submitted', 'staff_review')
     AND NOT EXISTS (SELECT 1 FROM short_stay_272_backup x WHERE x.st_listing_id = s.id);

  INSERT INTO short_stay_272_backup
    (st_listing_id, reference, action, before_row, before_media, before_events, applied_at)
  SELECT r.st_id, r.reference, 'reject', to_jsonb(s),
         COALESCE((SELECT jsonb_agg(to_jsonb(m)) FROM st_listing_media m WHERE m.listing_id = s.id), '[]'::jsonb),
         COALESCE((SELECT jsonb_agg(to_jsonb(e)) FROM st_listing_moderation_event e WHERE e.listing_id = s.id), '[]'::jsonb),
         v_at
    FROM ss272_reject r JOIN st_listing s ON s.id = r.st_id;

  UPDATE st_listing s SET
    status = 'rejected',
    moderation_stage = 'rejected',
    rejection_reason = r.reason,
    reviewed_at = v_at,
    king_facts_confirmed = FALSE,
    updated_at = v_at
  FROM ss272_reject r WHERE s.id = r.st_id;
  GET DIAGNOSTICS v_rejected = ROW_COUNT;

  INSERT INTO st_listing_moderation_event (listing_id, actor_id, actor_role, action, stage_from, stage_to, reason, notes)
  SELECT r.st_id, 'migration-272', 'system', 'migration:reject', r.stage_from, 'rejected', r.reason,
         'Rejected by migration 272 after a read-only review of the queue. Rollback restores the stage it had.'
    FROM ss272_reject r;

  -- 3. Real short stays: the price and area their own post states ----------
  CREATE TEMP TABLE ss272_fix ON COMMIT DROP AS
  SELECT s.id AS st_id, s.reference, v.nightly, v.area, v.district, v.title, s.moderation_stage AS stage_from
    FROM st_listing s
    JOIN (VALUES
      ('ST-000011', NULL::bigint,  'Bunga',    'Kampala', NULL::text),
      ('ST-000017', NULL,          NULL,       NULL,      NULL),
      ('ST-000024', 170000,        'Kisaasi',  'Kampala', NULL),
      ('ST-000036', NULL,          NULL,       NULL,      NULL),
      ('ST-000045', 760000,        NULL,       NULL,      NULL),
      ('ST-000046', 80000,         'Najjera',  'Wakiso',  NULL),
      ('ST-000047', NULL,          'Buziga',   'Kampala', NULL),
      ('ST-000048', 152000,        NULL,       NULL,      NULL),
      ('ST-000049', NULL,          NULL,       NULL,      NULL),
      ('ST-000050', NULL,          'Ntinda',   'Kampala', NULL),
      ('ST-000072', NULL,          'Kyengera', 'Wakiso',  NULL),
      ('ST-000087', NULL,          NULL,       NULL,      NULL),
      ('ST-000090', NULL,          NULL,       NULL,      NULL),
      ('ST-000091', NULL,          NULL,       NULL,      NULL),
      ('ST-000092', 180000,        NULL,       NULL,      NULL),
      ('ST-000093', NULL,          NULL,       NULL,      NULL),
      ('ST-000094', NULL,          NULL,       NULL,      NULL),
      ('ST-000095', NULL,          NULL,       NULL,      NULL),
      ('ST-000096', NULL,          NULL,       NULL,      NULL),
      ('ST-000097', NULL,          NULL,       NULL,      NULL),
      ('ST-000098', NULL,          NULL,       NULL,      '1-bedroom apartment for a short stay (Airbnb) in Kyanja')
    ) AS v(ref, nightly, area, district, title) ON v.ref = s.reference
   WHERE s.moderation_stage IN ('submitted', 'staff_review', 'changes_requested')
     AND NOT EXISTS (SELECT 1 FROM short_stay_272_backup x WHERE x.st_listing_id = s.id);

  INSERT INTO short_stay_272_backup
    (st_listing_id, reference, action, before_row, before_media, before_events, applied_at)
  SELECT f.st_id, f.reference, 'fix', to_jsonb(s),
         COALESCE((SELECT jsonb_agg(to_jsonb(m)) FROM st_listing_media m WHERE m.listing_id = s.id), '[]'::jsonb),
         '[]'::jsonb, v_at
    FROM ss272_fix f JOIN st_listing s ON s.id = f.st_id;

  UPDATE st_listing s SET
    base_nightly_ugx = COALESCE(f.nightly, s.base_nightly_ugx),
    area = COALESCE(f.area, s.area),
    district = COALESCE(f.district, s.district),
    title = COALESCE(f.title, s.title),
    description = btrim(regexp_replace(s.description,
        '\s*The guide price shown in the source is USh [0-9,]+(?:/month)?\.', '', 'g'))
      || CASE WHEN f.nightly IS NOT NULL
              THEN ' Price per night stated in the source post: UGX ' || to_char(f.nightly, 'FM999,999,999') || '.'
              ELSE '' END,
    extra_fields = COALESCE(s.extra_fields, '{}'::jsonb)
      || CASE WHEN f.nightly IS NOT NULL
              THEN jsonb_build_object('price_on_application', false, 'nightly_price_source', 'source_post', 'nightly_price_set_by', 'migration_272')
              ELSE '{}'::jsonb END,
    updated_at = v_at
  FROM ss272_fix f WHERE s.id = f.st_id;
  GET DIAGNOSTICS v_fixed = ROW_COUNT;

  INSERT INTO st_listing_moderation_event (listing_id, actor_id, actor_role, action, stage_from, stage_to, reason, notes)
  SELECT f.st_id, 'migration-272', 'system', 'migration:edit_facts', f.stage_from, f.stage_from,
         'Price, area and wording checked against the source post.',
         CASE WHEN f.nightly IS NOT NULL
              THEN 'Nightly price set to UGX ' || f.nightly || ' as stated in the post. Not approved: still waits for a moderator.'
              ELSE 'No nightly price stated in the post, so none was invented. Not approved.' END
    FROM ss272_fix f;

  RAISE NOTICE 'short_stay_cleanup_272 returned=% rejected=% fixed=%', v_returned, v_rejected, v_fixed;
END
$cleanup_272$;
