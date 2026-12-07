-- Hide live found-online listings whose age date is before 1 July 2026
-- (Africa/Kampala). Status becomes hidden, the same recoverable status the
-- staff Unpublish button uses. Nothing is deleted. Publish again restores
-- the previous live status.
--
-- Age rule (same as migration 259 / utils/foundOnlineSql.js): for
-- found-online listings, use the original source post date when one is
-- stored (source_published_at, first_posted_online_at, video_published_at,
-- youtube_source_published_at, source_posted_at, original_posted_at).
-- Otherwise use created_at. first_seen_online_at and added_to_makaug_at
-- are not used (many rows were backfilled to 20 May 2026).
--
-- Scope: live (approved / live / published) found-online listings only.
-- Short stays (st_listing) are not read or written. Staff, website and
-- direct-agent listings are not targeted.
--
-- Left on the site, even when the found-online age date is before July:
--   * a listing linked to an agent account (properties.agent_id, or a
--     current agent's users.phone matching the lister phone via
--     agents.user_id). The match is looked up at run time; no phone
--     numbers are stored in this file.
--   * any listing whose lister phone matches a user with
--     marketing_consent_source = 'in_person' (the in-person-consent
--     accounts). Looked up at run time; no phone numbers are stored here.
--   * MK-20260620-9F10DD (kept after a recent enquiry)
--   * a listing that is featured, featured_pinned, or still inside
--     featured_until
--   * Fortune, matched by lister_name or the linked agent's full_name,
--     never by a phone number
--
-- A production read on 7 Dec 2026 (morning UK) matched 486 live
-- found-online listings dated before 1 July 2026 Kampala time (1 from
-- May, 485 from June). After the exclusions above: 430 to hide
-- (42 in-person-consent matches, 13 current-agent user_id matches,
-- 1 enquiry keep; 0 featured/pinned, 0 Fortune, 0 agent_id).
-- The migration re-counts at run time and aborts if the hide count is
-- outside 420-486, unless a test overrides the bounds.
--
-- Backup: migration_277_hide_june_found_online_backup.
-- Rollback: scripts/rollback-277-hide-june-found-online.sql
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '180s';

CREATE TABLE IF NOT EXISTS migration_277_hide_june_found_online_backup (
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
  v_reason text := 'Dated before July 2026 (found online)';
  v_has_trigger boolean;
  v_live_before int;
  v_hide int;
  v_min int;
  v_max int;
  r record;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'hide_june_found_online_277 skipped country_not_ug';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM migration_277_hide_june_found_online_backup) THEN
    RAISE NOTICE 'hide_june_found_online_277 skipped already_recorded';
    RETURN;
  END IF;

  v_min := COALESCE(NULLIF(current_setting('app.migration_277_hide_min', true), '')::int, 420);
  v_max := COALESCE(NULLIF(current_setting('app.migration_277_hide_max', true), '')::int, 486);

  SELECT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_properties_updated_at'
      AND tgrelid = 'properties'::regclass
      AND NOT tgisinternal
  ) INTO v_has_trigger;

  CREATE TEMP TABLE hide_june_found_online_277_targets ON COMMIT DROP AS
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
    AND (COALESCE(posted.source_posted_at, p.created_at) AT TIME ZONE 'Africa/Kampala')::date < DATE '2026-07-01'
    AND p.agent_id IS NULL
    AND p.inquiry_reference IS DISTINCT FROM 'MK-20260620-9F10DD'
    AND COALESCE(p.extra_fields->>'featured', 'false') NOT IN ('true', '1', 'yes')
    AND COALESCE(p.extra_fields->>'featured_pinned', 'false') NOT IN ('true', '1', 'yes')
    AND (p.featured_until IS NULL OR p.featured_until < v_applied)
    AND lower(btrim(coalesce(p.lister_name, ''))) <> 'fortune'
    AND NOT EXISTS (
      SELECT 1
      FROM agents a
      WHERE a.id = p.agent_id
        AND lower(btrim(coalesce(a.full_name, ''))) = 'fortune'
    )
    AND NOT EXISTS (
      SELECT 1
      FROM agents a
      JOIN users u ON u.id = a.user_id
      WHERE a.removed_at IS NULL
        AND length(right(regexp_replace(coalesce(u.phone, ''), '[^0-9]', '', 'g'), 9)) >= 9
        AND right(regexp_replace(coalesce(u.phone, ''), '[^0-9]', '', 'g'), 9)
          = right(regexp_replace(coalesce(p.lister_phone, ''), '[^0-9]', '', 'g'), 9)
    )
    AND NOT EXISTS (
      SELECT 1
      FROM users u
      WHERE u.marketing_consent_source = 'in_person'
        AND length(right(regexp_replace(coalesce(u.phone, ''), '[^0-9]', '', 'g'), 9)) >= 9
        AND right(regexp_replace(coalesce(u.phone, ''), '[^0-9]', '', 'g'), 9)
          = right(regexp_replace(coalesce(p.lister_phone, ''), '[^0-9]', '', 'g'), 9)
    )
  FOR UPDATE OF p;

  SELECT count(*) INTO v_live_before
  FROM properties
  WHERE lower(coalesce(status, '')) IN ('approved', 'live', 'published');
  SELECT count(*) INTO v_hide FROM hide_june_found_online_277_targets;

  RAISE NOTICE 'hide_june_found_online_277 dry_run hide % live_before % bounds %-%',
    v_hide, v_live_before, v_min, v_max;

  IF v_hide < v_min OR v_hide > v_max THEN
    RAISE EXCEPTION 'hide_june_found_online_277 unexpected_count % (expected %-%)',
      v_hide, v_min, v_max;
  END IF;

  IF v_has_trigger THEN
    ALTER TABLE properties DISABLE TRIGGER trg_properties_updated_at;
  END IF;

  INSERT INTO migration_277_hide_june_found_online_backup (
    property_id, inquiry_reference, listing_type, before_status, before_row, age_at, source_posted_at, applied_at
  )
  SELECT t.id, t.inquiry_reference, t.listing_type, t.before_status, to_jsonb(p), t.age_at, t.source_posted_at, v_applied
  FROM hide_june_found_online_277_targets t
  JOIN properties p ON p.id = t.id;

  UPDATE properties p
  SET status = 'hidden',
      moderation_reason = v_reason,
      extra_fields = COALESCE(p.extra_fields, '{}'::jsonb) || jsonb_build_object(
        'unpublished_from_status', t.before_status,
        'unpublished_reason', v_reason,
        'unpublished_at', to_jsonb(v_applied),
        'unpublished_by', 'migration_277',
        'unpublished_previous_moderation_reason', to_jsonb(COALESCE(p.moderation_reason, '')),
        'unpublished_previous_moderation_stage', to_jsonb(COALESCE(p.moderation_stage, '')),
        'hide_june_found_online_277', jsonb_build_object(
          'applied_at', v_applied,
          'age_at', t.age_at,
          'source_posted_at', t.source_posted_at
        )
      ),
      updated_at = v_applied
  FROM hide_june_found_online_277_targets t
  WHERE p.id = t.id
    AND lower(coalesce(p.status, '')) IN ('approved', 'live', 'published');

  WITH inserted AS (
    INSERT INTO property_moderation_events (
      property_id, actor_id, action, status_from, status_to, checklist, reason, notes, delivery
    )
    SELECT
      t.id,
      NULL,
      'june_found_online_unpublished',
      t.before_status,
      'hidden',
      '{}'::jsonb,
      v_reason,
      'Hidden by migration 277. The listing is not deleted. Publish again restores the previous live status.',
      '{}'::jsonb
    FROM hide_june_found_online_277_targets t
    RETURNING id, property_id
  )
  UPDATE migration_277_hide_june_found_online_backup b
  SET event_id = inserted.id
  FROM inserted
  WHERE b.property_id = inserted.property_id;

  IF v_has_trigger THEN
    ALTER TABLE properties ENABLE TRIGGER trg_properties_updated_at;
  END IF;

  FOR r IN
    SELECT listing_type, count(*)::int AS n
    FROM hide_june_found_online_277_targets
    GROUP BY listing_type
    ORDER BY listing_type
  LOOP
    RAISE NOTICE 'hide_june_found_online_277 category % %', r.listing_type, r.n;
  END LOOP;
  RAISE NOTICE 'hide_june_found_online_277 live_before % hide % live_after %',
    v_live_before, v_hide, v_live_before - v_hide;
END;
$hide$;
