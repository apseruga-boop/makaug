-- Take found-online / harvested listings off the public site when they are
-- more than 180 days old. Status becomes hidden, the same recoverable status
-- the staff Unpublish button uses. Nothing is deleted. Publish again restores
-- the previous live status.
--
-- This file never hides agent, owner or short-stay listings, whatever their
-- age. Short stays live in st_listing and are not read or written here.
--
-- Age rule (found-online only): use the original source post date when one
-- is stored (source_published_at, first_posted_online_at, video_published_at,
-- youtube_source_published_at, source_posted_at, original_posted_at).
-- Otherwise use created_at.
--
-- Exclusions, left on the site even when the found-online listing is old:
--   * a listing whose agent currently has paid_until on or after today
--     (Africa/Kampala), and has not been removed
--   * a listing whose private lister_paid_until is still in the future
--   * a listing an owner edited in the last 180 days (owner_last_edited_at)
--   * a listing an agent confirmed in the last 180 days, when
--     last_confirmed_at is after approval (so the Oct 2026 backfill from
--     approved_at / updated_at is not treated as a confirmation)
--
-- A production read on 30 Nov 2026 08:15 UK matched 172 live found-online
-- listings, all with public media, none excluded:
-- sale 88, rent 35, land 45, commercial 4.
-- Examples: MK-20260607-F8C597 (rent), MK-20260529-6CD2A2 (sale),
-- MK-20260710-6E8AEE (sale). 0 of the 172 belong to a currently paying
-- agent, a fee-exempt agent, or a private lister still in a paid period.
-- 473 found-online listings were already hidden by migration 210.
-- Live approved was 5,056. After this hide: 4,884. The migration re-checks
-- the same rule when it runs.
--
-- A public query filter in utils/foundOnlineSql.js
-- (publicNotStaleFoundOnlineSql) also keeps older found-online listings off
-- search, the homepage and public counts going forward.
--
-- Backup: migration_259_hide_listings_older_than_180_days_backup.
-- Rollback: scripts/rollback-259-hide-listings-older-than-180-days.sql.
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '120s';

CREATE TABLE IF NOT EXISTS migration_259_hide_listings_older_than_180_days_backup (
  property_id uuid PRIMARY KEY,
  inquiry_reference text,
  listing_type text NOT NULL,
  before_status text NOT NULL,
  before_row jsonb NOT NULL,
  age_at timestamptz,
  source_posted_at timestamptz,
  event_id uuid,
  applied_at timestamptz NOT NULL,
  rolled_back_at timestamptz
);

DO $hide$
DECLARE
  v_applied timestamptz := clock_timestamp();
  v_reason text := 'This listing is more than 180 days old.';
  v_has_trigger boolean;
  v_live_before int;
  v_hide int;
  r record;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'hide_listings_259 skipped country_not_ug';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM migration_259_hide_listings_older_than_180_days_backup) THEN
    RAISE NOTICE 'hide_listings_259 skipped already_recorded';
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_properties_updated_at'
      AND tgrelid = 'properties'::regclass
      AND NOT tgisinternal
  ) INTO v_has_trigger;

  CREATE TEMP TABLE hide_listings_259_targets ON COMMIT DROP AS
  SELECT
    p.id,
    p.inquiry_reference,
    p.listing_type,
    p.status AS before_status,
    posted.source_posted_at,
    COALESCE(posted.source_posted_at, p.created_at) AS age_at
  FROM properties p
  CROSS JOIN LATERAL (
    SELECT COALESCE(
      CASE
        WHEN btrim(coalesce(p.extra_fields->>'source_published_at', '')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
          THEN (p.extra_fields->>'source_published_at')::timestamptz
      END,
      CASE
        WHEN btrim(coalesce(p.extra_fields->>'first_posted_online_at', '')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
          THEN (p.extra_fields->>'first_posted_online_at')::timestamptz
      END,
      CASE
        WHEN btrim(coalesce(p.extra_fields->>'video_published_at', '')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
          THEN (p.extra_fields->>'video_published_at')::timestamptz
      END,
      CASE
        WHEN btrim(coalesce(p.extra_fields->>'youtube_source_published_at', '')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
          THEN (p.extra_fields->>'youtube_source_published_at')::timestamptz
      END,
      CASE
        WHEN btrim(coalesce(p.extra_fields->>'source_posted_at', '')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
          THEN (p.extra_fields->>'source_posted_at')::timestamptz
      END,
      CASE
        WHEN btrim(coalesce(p.extra_fields->>'original_posted_at', '')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
          THEN (p.extra_fields->>'original_posted_at')::timestamptz
      END
    ) AS source_posted_at
  ) posted
  WHERE lower(coalesce(p.status, '')) IN ('approved', 'live', 'published')
    AND (
      lower(coalesce(p.source, '')) = 'found_online_property_source_v1'
      OR lower(coalesce(p.listed_via, '')) = 'found_online'
      OR lower(coalesce(p.extra_fields->>'found_online', 'false')) IN ('true', '1', 'yes')
      OR lower(coalesce(p.extra_fields->>'found_online_candidate', 'false')) IN ('true', '1', 'yes')
      OR lower(coalesce(p.extra_fields->>'social_search_candidate', 'false')) IN ('true', '1', 'yes')
      OR lower(coalesce(p.extra_fields->>'sourced_inventory_candidate', 'false')) IN ('true', '1', 'yes')
      OR lower(coalesce(p.extra_fields->>'source_badge', '')) IN ('found_online', 'found online', 'sourced_online', 'sourced online')
    )
    AND COALESCE(posted.source_posted_at, p.created_at) < (NOW() - INTERVAL '180 days')
    AND COALESCE(p.owner_last_edited_at, '-infinity'::timestamptz) < (NOW() - INTERVAL '180 days')
    AND NOT (
      p.agent_id IS NOT NULL
      AND p.last_confirmed_at IS NOT NULL
      AND p.last_confirmed_at >= (NOW() - INTERVAL '180 days')
      AND p.last_confirmed_at > (COALESCE(p.approved_at, p.created_at) + INTERVAL '1 hour')
    )
    AND NOT (
      p.lister_paid_until IS NOT NULL
      AND p.lister_paid_until >= (NOW() AT TIME ZONE 'Africa/Kampala')::date
    )
    AND NOT EXISTS (
      SELECT 1
      FROM agents a
      WHERE a.id = p.agent_id
        AND a.removed_at IS NULL
        AND a.paid_until IS NOT NULL
        AND a.paid_until >= (NOW() AT TIME ZONE 'Africa/Kampala')::date
    )
  FOR UPDATE OF p;

  SELECT count(*) INTO v_live_before
  FROM properties
  WHERE lower(coalesce(status, '')) IN ('approved', 'live', 'published');
  SELECT count(*) INTO v_hide FROM hide_listings_259_targets;

  IF v_hide = 0 THEN
    RAISE NOTICE 'hide_listings_259 skipped no_matching_rows live_before %', v_live_before;
    RETURN;
  END IF;

  IF v_has_trigger THEN
    ALTER TABLE properties DISABLE TRIGGER trg_properties_updated_at;
  END IF;

  INSERT INTO migration_259_hide_listings_older_than_180_days_backup (
    property_id, inquiry_reference, listing_type, before_status, before_row, age_at, source_posted_at, applied_at
  )
  SELECT t.id, t.inquiry_reference, t.listing_type, t.before_status, to_jsonb(p), t.age_at, t.source_posted_at, v_applied
  FROM hide_listings_259_targets t
  JOIN properties p ON p.id = t.id;

  UPDATE properties p
  SET status = 'hidden',
      moderation_reason = v_reason,
      extra_fields = COALESCE(p.extra_fields, '{}'::jsonb) || jsonb_build_object(
        'unpublished_from_status', t.before_status,
        'unpublished_reason', v_reason,
        'unpublished_at', to_jsonb(v_applied),
        'unpublished_by', 'migration_259',
        'unpublished_previous_moderation_reason', to_jsonb(COALESCE(p.moderation_reason, '')),
        'unpublished_previous_moderation_stage', to_jsonb(COALESCE(p.moderation_stage, '')),
        'hide_listings_older_than_180_259', jsonb_build_object(
          'applied_at', v_applied,
          'age_at', t.age_at,
          'source_posted_at', t.source_posted_at
        )
      ),
      updated_at = v_applied
  FROM hide_listings_259_targets t
  WHERE p.id = t.id
    AND lower(coalesce(p.status, '')) IN ('approved', 'live', 'published');

  WITH inserted AS (
    INSERT INTO property_moderation_events (
      property_id, actor_id, action, status_from, status_to, checklist, reason, notes, delivery
    )
    SELECT
      t.id,
      NULL,
      'stale_listing_unpublished',
      t.before_status,
      'hidden',
      '{}'::jsonb,
      v_reason,
      'Hidden by migration 259. The listing is not deleted. Publish again restores the previous live status.',
      '{}'::jsonb
    FROM hide_listings_259_targets t
    RETURNING id, property_id
  )
  UPDATE migration_259_hide_listings_older_than_180_days_backup b
  SET event_id = inserted.id
  FROM inserted
  WHERE b.property_id = inserted.property_id;

  IF v_has_trigger THEN
    ALTER TABLE properties ENABLE TRIGGER trg_properties_updated_at;
  END IF;

  FOR r IN
    SELECT listing_type, count(*)::int AS n
    FROM hide_listings_259_targets
    GROUP BY listing_type
    ORDER BY listing_type
  LOOP
    RAISE NOTICE 'hide_listings_259 category % %', r.listing_type, r.n;
  END LOOP;
  RAISE NOTICE 'hide_listings_259 live_before % hide % live_after %', v_live_before, v_hide, v_live_before - v_hide;
END;
$hide$;
