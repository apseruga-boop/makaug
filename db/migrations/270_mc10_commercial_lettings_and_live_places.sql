-- 270: Put four commercial lettings back to rent, and give two live listings
-- the canonical place they were approved with.
--
-- Fisher, 2 Dec 2026 (MC-10). The importer wrote "Commercial property for sale
-- in <place>" into the source text of every commercial advert whose sale/rent
-- intent it did not know yet, and the transaction check then read that filler
-- as the advert saying "for sale". Four office and shop lettings with a monthly
-- rent were held by it (the code fix is in this same change):
--   MK-20261201-0882BD  Bulindo, UGX 1.5M a month
--   MK-20261201-11697F  Luzira warehouse to let
--   MK-20261201-605F2F  Bugolobi commercial space for rent
--   MK-20261201-5F5549  Kampala CBD office, about UGX 2.5M a month (stored as
--                       sale with a one-off price period)
-- Each becomes rent (transaction_type, extra_fields.transaction_type), the
-- 5F5549 price period becomes month (commercial rent needs month, week or
-- year), and the filler line is taken out of the stored source text and
-- description. Status, price, photos and every other field are left as they
-- are; nobody approves or rejects anything here.
--
-- Two found-online listings went live with a place name but no canonical place
-- (extra_fields.canonical_location_id null), so the public page showed only the
-- district ("House for Sale in Kampala"):
--   MK-20261203-1E4B6D  Ntinda, Kampala   -> kampala:ntinda
--   MK-20261203-03F558  Bwebajja, Wakiso  -> wakiso:bwebajja
-- Only filled in when it is empty and the stored area and district already say
-- exactly that place.
--
-- A listing somebody changed since is left alone: each row only moves when it
-- still holds the value found on 5 Dec 2026. Uganda only. Idempotent.
-- Backup: migration_270_mc10_backup.
-- Rollback: scripts/rollback-270-mc10-commercial-lettings-and-live-places.sql
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '120s';

CREATE TABLE IF NOT EXISTS migration_270_mc10_backup (
  property_id uuid PRIMARY KEY,
  inquiry_reference text,
  change text NOT NULL,
  before_row jsonb NOT NULL,
  applied_at timestamptz NOT NULL,
  rolled_back_at timestamptz
);

DO $mc10$
DECLARE
  v_applied timestamptz := clock_timestamp();
  v_rent int := 0;
  v_place int := 0;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'mc10_270 skipped country_not_ug';
    RETURN;
  END IF;

  -- 1. Commercial lettings stored as sales.
  INSERT INTO migration_270_mc10_backup (property_id, inquiry_reference, change, before_row, applied_at)
  SELECT p.id, p.inquiry_reference, 'commercial_letting_to_rent', to_jsonb(p), v_applied
  FROM properties p
  WHERE p.inquiry_reference IN ('MK-20261201-0882BD', 'MK-20261201-11697F', 'MK-20261201-605F2F', 'MK-20261201-5F5549')
    AND lower(coalesce(p.listing_type, '')) = 'commercial'
    AND (
      lower(coalesce(p.transaction_type, '')) = 'sale'
      OR lower(coalesce(p.extra_fields->>'transaction_type', '')) = 'sale'
      OR coalesce(p.extra_fields->>'source_text', '') ~* 'commercial property for sale in'
      OR coalesce(p.description, '') ~* 'commercial property for sale in'
    )
  ON CONFLICT (property_id) DO NOTHING;

  UPDATE properties p
  SET transaction_type = 'rent',
      price_period = CASE
        WHEN lower(coalesce(p.price_period, '')) IN ('once', '', 'neg', 'poa') THEN 'month'
        ELSE p.price_period
      END,
      description = regexp_replace(coalesce(p.description, ''), 'Commercial property for sale in', 'Commercial property in', 'gi'),
      extra_fields = jsonb_set(
        CASE
          WHEN p.extra_fields ? 'source_text' THEN jsonb_set(
            coalesce(p.extra_fields, '{}'::jsonb), '{source_text}',
            to_jsonb(regexp_replace(coalesce(p.extra_fields->>'source_text', ''), 'Commercial property for sale in', 'Commercial property in', 'gi')))
          ELSE coalesce(p.extra_fields, '{}'::jsonb)
        END,
        '{transaction_type}', to_jsonb('rent'::text), true)
        || jsonb_build_object('mc10_270', jsonb_build_object('applied_at', v_applied, 'change', 'commercial_letting_to_rent'))
  FROM migration_270_mc10_backup b
  WHERE b.property_id = p.id
    AND b.change = 'commercial_letting_to_rent'
    AND b.applied_at = v_applied
    AND p.inquiry_reference IN ('MK-20261201-0882BD', 'MK-20261201-11697F', 'MK-20261201-605F2F', 'MK-20261201-5F5549');
  GET DIAGNOSTICS v_rent = ROW_COUNT;

  -- 2. Live listings approved with a place name but no canonical place.
  INSERT INTO migration_270_mc10_backup (property_id, inquiry_reference, change, before_row, applied_at)
  SELECT p.id, p.inquiry_reference, 'canonical_place_filled', to_jsonb(p), v_applied
  FROM properties p
  JOIN (VALUES
    ('MK-20261203-1E4B6D', 'Ntinda', 'Kampala', 'kampala:ntinda'),
    ('MK-20261203-03F558', 'Bwebajja', 'Wakiso', 'wakiso:bwebajja')
  ) AS t(ref, area, district, key) ON t.ref = p.inquiry_reference
  WHERE p.area = t.area
    AND p.district = t.district
    AND coalesce(p.extra_fields->>'canonical_location_id', '') = ''
  ON CONFLICT (property_id) DO NOTHING;

  UPDATE properties p
  SET extra_fields = coalesce(p.extra_fields, '{}'::jsonb) || jsonb_build_object(
        'canonical_location_id', t.key,
        'canonical_location_level', 'area',
        'mc10_270', jsonb_build_object('applied_at', v_applied, 'change', 'canonical_place_filled'))
  FROM migration_270_mc10_backup b
  JOIN (VALUES
    ('MK-20261203-1E4B6D', 'kampala:ntinda'),
    ('MK-20261203-03F558', 'wakiso:bwebajja')
  ) AS t(ref, key) ON t.ref = b.inquiry_reference
  WHERE b.property_id = p.id
    AND b.change = 'canonical_place_filled'
    AND b.applied_at = v_applied
    AND coalesce(p.extra_fields->>'canonical_location_id', '') = '';
  GET DIAGNOSTICS v_place = ROW_COUNT;

  RAISE NOTICE 'mc10_270 rent % places %', v_rent, v_place;
END;
$mc10$;
