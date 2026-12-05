-- Rollback for db/migrations/272_short_stay_queue_cleanup.sql.
-- Run by hand. This file is not in db/migrations, so deploy does not run it.
-- Puts back, from short_stay_272_backup:
--   * the stays sent back to rentals (stay row, photos and review history
--     re-created; the rental goes back to hidden with its 208 marker),
--   * the rejected stays (stage, status, reason),
--   * the price, area, title and description of the fixed stays.
-- A stay changed by a person since (updated_at later than applied_at) is left
-- as they left it, except the ones that were deleted, which are re-created.
-- The backup table is kept. It does not send any message.
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '120s';

DO $rollback_272$
DECLARE
  v_at timestamptz := clock_timestamp();
BEGIN
  IF to_regclass('short_stay_272_backup') IS NULL THEN
    RAISE NOTICE 'short_stay_cleanup_272 rollback skipped no_backup';
    RETURN;
  END IF;

  -- Re-create the stays that were sent back.
  INSERT INTO st_listing
  SELECT (jsonb_populate_record(NULL::st_listing, b.before_row)).*
    FROM short_stay_272_backup b
   WHERE b.action = 'return_to_rentals' AND b.rolled_back_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM st_listing s WHERE s.id = b.st_listing_id);

  INSERT INTO st_listing_media
  SELECT m.*
    FROM short_stay_272_backup b,
         LATERAL jsonb_populate_recordset(NULL::st_listing_media, b.before_media) m
   WHERE b.action = 'return_to_rentals' AND b.rolled_back_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM st_listing_media x WHERE x.id = m.id);

  INSERT INTO st_listing_moderation_event
  SELECT e.*
    FROM short_stay_272_backup b,
         LATERAL jsonb_populate_recordset(NULL::st_listing_moderation_event, b.before_events) e
   WHERE b.action = 'return_to_rentals' AND b.rolled_back_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM st_listing_moderation_event x WHERE x.id = e.id);

  -- Hide the rentals again, as 208 left them.
  UPDATE properties p SET
    status = (b.property_before->>'status'),
    moderation_stage = (b.property_before->>'moderation_stage'),
    extra_fields = COALESCE(b.property_before->'extra_fields', '{}'::jsonb),
    updated_at = v_at
  FROM short_stay_272_backup b
  WHERE b.action = 'return_to_rentals' AND b.rolled_back_at IS NULL
    AND p.id = b.property_id;

  UPDATE short_stay_found_online_208_backup o SET rolled_back_at = NULL
    FROM short_stay_272_backup b
   WHERE b.action = 'return_to_rentals' AND b.rolled_back_at IS NULL
     AND o.property_id = b.property_id;

  -- Rejected and fixed stays: put the saved values back.
  UPDATE st_listing s SET
    status = b.before_row->>'status',
    moderation_stage = b.before_row->>'moderation_stage',
    rejection_reason = b.before_row->>'rejection_reason',
    reviewed_at = (b.before_row->>'reviewed_at')::timestamptz,
    king_facts_confirmed = COALESCE((b.before_row->>'king_facts_confirmed')::boolean, FALSE),
    base_nightly_ugx = (b.before_row->>'base_nightly_ugx')::bigint,
    area = b.before_row->>'area',
    district = b.before_row->>'district',
    title = b.before_row->>'title',
    description = b.before_row->>'description',
    extra_fields = COALESCE(b.before_row->'extra_fields', '{}'::jsonb),
    updated_at = v_at
  FROM short_stay_272_backup b
  WHERE b.action IN ('reject', 'fix') AND b.rolled_back_at IS NULL
    AND s.id = b.st_listing_id
    AND s.updated_at <= b.applied_at + interval '1 second';

  DELETE FROM st_listing_moderation_event e
   USING short_stay_272_backup b
   WHERE b.action IN ('reject', 'fix') AND b.rolled_back_at IS NULL
     AND e.listing_id = b.st_listing_id AND e.actor_id = 'migration-272';

  UPDATE short_stay_272_backup SET rolled_back_at = v_at WHERE rolled_back_at IS NULL;
END
$rollback_272$;
