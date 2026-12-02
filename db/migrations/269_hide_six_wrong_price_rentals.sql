-- 269: Take six rentals with a price that cannot be right off the public site
-- until someone has checked them.
--
-- Found on 2 Dec 2026 while replaying two renters' searches. Each is an
-- advert found online and saved as "to rent" with a monthly price that was
-- never the rent:
--   MK-20260927-A865D9  USh 950,000,000 a month. "Invest ugx 950m and earn
--                       ugx 9m per month from rental income": the price of
--                       the building.
--   MK-20260918-4C72D2  USh 1,300,000,000 a month. A one-bedroom flat in
--                       Ntinda.
--   MK-20260927-DED9E5  USh 494,000,000 a month. "Your Future Home Is Taking
--                       Shape!": a sale price, from USD 130,000.
--   MK-20261114-6B95A7  USh 70,000,000 a month. "This is not Usual, it's an
--                       opportunity!"
--   MK-20261016-335B0A  USh 300 a month. A short stay in Kyanja.
--   MK-20260810-A51350  USh 500,000,000 a month. "House for Rent in Bunga,
--                       Zebra 500m away from Gabba Road": "500m away" read as
--                       the price.
-- The site and the WhatsApp cards already put "Price upon application" in
-- place of five of these numbers (utils/pricePlausibility.js: a rent outside
-- USh 50,000 to 100M a month is never shown), and show USh 70M a month for
-- the sixth. A search still reads the number, so USh 300 a month sits inside
-- every budget; and two of the six are not homes to rent at all.
--
-- Status becomes hidden, the same recoverable status the staff Unpublish
-- button uses, with the reason on the listing, so it is in front of a
-- moderator under Hidden. Put the right price on it and Publish again
-- restores the status it had; or reject it. Nothing is deleted, and nobody is
-- messaged: none of the six has a lister's number or an agent.
--
-- A listing that is no longer live, or whose price somebody has changed
-- since, is left as it is. Uganda only. Idempotent.
-- Backup: migration_269_hide_wrong_price_rentals_backup.
-- Rollback: scripts/rollback-269-hide-six-wrong-price-rentals.sql
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '120s';

CREATE TABLE IF NOT EXISTS migration_269_hide_wrong_price_rentals_backup (
  property_id uuid PRIMARY KEY,
  inquiry_reference text,
  before_status text NOT NULL,
  before_price bigint,
  before_row jsonb NOT NULL,
  event_id uuid,
  applied_at timestamptz NOT NULL,
  rolled_back_at timestamptz
);

DO $hide$
DECLARE
  v_applied timestamptz := clock_timestamp();
  v_reason text := 'The price on this listing cannot be right. It is hidden until someone has checked it.';
  v_has_trigger boolean;
  v_hide int;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'hide_wrong_price_rentals_269 skipped country_not_ug';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM migration_269_hide_wrong_price_rentals_backup) THEN
    RAISE NOTICE 'hide_wrong_price_rentals_269 skipped already_recorded';
    RETURN;
  END IF;

  CREATE TEMP TABLE hide_wrong_price_rentals_269_targets ON COMMIT DROP AS
  SELECT p.id, p.inquiry_reference, p.status AS before_status, p.price AS before_price
  FROM properties p
  JOIN (VALUES
    ('9eaebb6e-d777-453b-83cc-426410f77bb0'::uuid, 950000000::bigint),
    ('0db7607d-c5d1-48c2-ba1d-f02061f2645f'::uuid, 1300000000::bigint),
    ('b9ae4ba3-24f1-47c8-8e87-915eec6b4fc1'::uuid, 494000000::bigint),
    ('6bb8cef1-d585-49e1-bb22-46be956b8864'::uuid, 70000000::bigint),
    ('e04b0250-0bdf-49ef-8385-673e0230c258'::uuid, 300::bigint),
    ('0c33fd8b-c806-4470-9d77-f5bae31e8776'::uuid, 500000000::bigint)
  ) AS wrong(id, price) ON wrong.id = p.id
  WHERE lower(coalesce(p.status, '')) IN ('approved', 'live', 'published')
    AND lower(coalesce(p.listing_type, '')) = 'rent'
    AND p.price = wrong.price
  FOR UPDATE OF p;

  SELECT count(*) INTO v_hide FROM hide_wrong_price_rentals_269_targets;
  IF v_hide = 0 THEN
    RAISE NOTICE 'hide_wrong_price_rentals_269 skipped no_matching_rows';
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_properties_updated_at'
      AND tgrelid = 'properties'::regclass
      AND NOT tgisinternal
  ) INTO v_has_trigger;
  IF v_has_trigger THEN
    ALTER TABLE properties DISABLE TRIGGER trg_properties_updated_at;
  END IF;

  INSERT INTO migration_269_hide_wrong_price_rentals_backup (
    property_id, inquiry_reference, before_status, before_price, before_row, applied_at
  )
  SELECT t.id, t.inquiry_reference, t.before_status, t.before_price, to_jsonb(p), v_applied
  FROM hide_wrong_price_rentals_269_targets t
  JOIN properties p ON p.id = t.id;

  UPDATE properties p
  SET status = 'hidden',
      moderation_reason = v_reason,
      extra_fields = COALESCE(p.extra_fields, '{}'::jsonb) || jsonb_build_object(
        'unpublished_from_status', t.before_status,
        'unpublished_reason', v_reason,
        'unpublished_at', to_jsonb(v_applied),
        'unpublished_by', 'migration_269',
        'unpublished_previous_moderation_reason', to_jsonb(COALESCE(p.moderation_reason, '')),
        'unpublished_previous_moderation_stage', to_jsonb(COALESCE(p.moderation_stage, '')),
        'hide_wrong_price_rentals_269', jsonb_build_object(
          'applied_at', v_applied,
          'price_when_hidden', t.before_price
        )
      ),
      updated_at = v_applied
  FROM hide_wrong_price_rentals_269_targets t
  WHERE p.id = t.id
    AND lower(coalesce(p.status, '')) IN ('approved', 'live', 'published');

  WITH inserted AS (
    INSERT INTO property_moderation_events (
      property_id, actor_id, action, status_from, status_to, checklist, reason, notes, delivery
    )
    SELECT
      t.id,
      NULL,
      'wrong_price_unpublished',
      t.before_status,
      'hidden',
      '{}'::jsonb,
      v_reason,
      'Hidden by migration 269. The listing is not deleted. Put the right price on it, then Publish again restores the status it had.',
      '{}'::jsonb
    FROM hide_wrong_price_rentals_269_targets t
    RETURNING id, property_id
  )
  UPDATE migration_269_hide_wrong_price_rentals_backup b
  SET event_id = inserted.id
  FROM inserted
  WHERE b.property_id = inserted.property_id;

  IF v_has_trigger THEN
    ALTER TABLE properties ENABLE TRIGGER trg_properties_updated_at;
  END IF;

  RAISE NOTICE 'hide_wrong_price_rentals_269 hidden %', v_hide;
END;
$hide$;
