-- 274: MK-20261124-0B652A (rental units for sale in Kyengera, Wakiso).
--
-- On 6 Dec 2026 the owner sent Arthur the property's photos again so they
-- could be put on the listing. All eight are already on it, byte for byte the
-- same files (checked by checksum against media.makaug.com), so no photo is
-- added. Two things change:
--   1. The cover. It was a yard shot with a stick across the front of the
--      house. The clear front view becomes the cover and the photos are put
--      in a sensible order: front, wide front, side views, then the yard shots.
--   2. The description, rewritten with the King desk "Improve with AI" rules
--      (services/listingDescriptionAi.js): location context and nearby
--      amenities, hedged, no invented distances, and the listing's own
--      contact and viewing sentence kept word for word. That sentence is
--      copied from the current description here, so no name is written in
--      this public repository. The description is marked staff-corrected, as
--      a save from the King edit form would.
--
-- Only applies while the listing still has exactly these eight photos and
-- its original generated description; anything a person changed since is
-- left alone. Uganda only. Idempotent. Nothing is deleted, nobody is messaged.
-- Backup: migration_274_kyengera_listing_backup.
-- Rollback: scripts/rollback-274-kyengera-listing-cover-and-description.sql
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '120s';

CREATE TABLE IF NOT EXISTS migration_274_kyengera_listing_backup (
  property_id uuid PRIMARY KEY,
  before_description text,
  before_extra_fields jsonb,
  before_images jsonb NOT NULL,
  after_description text,
  event_id uuid,
  applied_at timestamptz NOT NULL,
  rolled_back_at timestamptz
);

DO $kyengera$
DECLARE
  v_applied timestamptz := clock_timestamp();
  v_id uuid := '82e58d5c-5e74-404e-94f5-f5c543e4a959';
  v_order uuid[] := ARRAY[
    '7a897a60-c3ab-4e99-bf1b-56cd33758db0',  -- clear front view (new cover)
    '4a59ba69-43f3-44d9-973c-c3da08b3a939',  -- wide front from the road
    'cd6b285c-5fbc-4d3a-ad9e-22868ab732a3',  -- side view
    'a04231ed-5633-4c17-a497-71885dd9aa95',  -- corner from the road
    '459eee34-02ba-4ede-813d-1b5eeef4c83b',  -- corner, closer
    '715eeea5-099c-46c8-b2d1-bf283f0f0d06',  -- back yard (old cover)
    '69e75343-8788-4938-ac38-22f154f8aad1',  -- back yard, second shot
    'd3113adc-6452-49b4-a2e1-0964bb3b220d'   -- front with a person at the edge
  ]::uuid[];
  v_body text := 'Rental units for sale in Kyengera, Wakiso District, at UGX 250,000,000. The property is a set of rental houses in Kyengera town, a busy and fast-growing town on the Kampala–Masaka Road, west of Kampala.'
    || E'\n\n'
    || 'It suits a buyer looking for rental income in an area where many people who work in Kampala choose to live. Kampala city centre is within reach along Masaka Road through Nateete and Busega, and taxis and boda bodas run along the main road. Kyengera''s trading centre, market, shops, schools and health centres are nearby, with Nsangi and Busega close by for wider shopping and services.';
  v_row properties%ROWTYPE;
  v_contact text;
  v_after text;
  v_images jsonb;
  v_event uuid;
  v_has_trigger boolean;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'kyengera_listing_274 skipped country_not_ug';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM migration_274_kyengera_listing_backup) THEN
    RAISE NOTICE 'kyengera_listing_274 skipped already_recorded';
    RETURN;
  END IF;

  SELECT * INTO v_row FROM properties WHERE id = v_id AND inquiry_reference = 'MK-20261124-0B652A' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE NOTICE 'kyengera_listing_274 skipped listing_missing';
    RETURN;
  END IF;
  IF (SELECT array_agg(id ORDER BY id) FROM property_images WHERE property_id = v_id)
     IS DISTINCT FROM (SELECT array_agg(x ORDER BY x) FROM unnest(v_order) AS x) THEN
    RAISE NOTICE 'kyengera_listing_274 skipped photos_changed';
    RETURN;
  END IF;
  IF v_row.description NOT LIKE 'Property for sale in Kyengera, Wakiso, listed at UGX 250,000,000.%'
     OR COALESCE(v_row.extra_fields->'staff_corrected_fields', '[]'::jsonb) ? 'description' THEN
    RAISE NOTICE 'kyengera_listing_274 skipped description_changed';
    RETURN;
  END IF;
  v_contact := substring(v_row.description FROM '(Contact [^.]*\.)\s*$');
  IF v_contact IS NULL THEN
    RAISE NOTICE 'kyengera_listing_274 skipped no_contact_sentence';
    RETURN;
  END IF;
  v_after := v_body || E'\n\n' || v_contact;

  SELECT jsonb_agg(jsonb_build_object('id', id, 'is_primary', is_primary, 'sort_order', sort_order) ORDER BY sort_order, id)
    INTO v_images FROM property_images WHERE property_id = v_id;

  SELECT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_properties_updated_at' AND tgrelid = 'properties'::regclass AND NOT tgisinternal
  ) INTO v_has_trigger;
  IF v_has_trigger THEN
    ALTER TABLE properties DISABLE TRIGGER trg_properties_updated_at;
  END IF;

  UPDATE property_images i
     SET sort_order = o.ord - 1,
         is_primary = (o.ord = 1)
    FROM unnest(v_order) WITH ORDINALITY AS o(id, ord)
   WHERE i.property_id = v_id AND i.id = o.id;

  UPDATE properties
     SET description = v_after,
         extra_fields = COALESCE(extra_fields, '{}'::jsonb)
           || jsonb_build_object(
                'staff_corrected_fields', (
                  SELECT jsonb_agg(DISTINCT f) FROM (
                    SELECT jsonb_array_elements_text(COALESCE(extra_fields->'staff_corrected_fields', '[]'::jsonb)) AS f
                    UNION SELECT 'description'
                  ) s),
                'primary_image_url', (SELECT url FROM property_images WHERE id = v_order[1]),
                'kyengera_listing_274', jsonb_build_object('applied_at', v_applied)
              ),
         updated_at = v_applied
   WHERE id = v_id;

  INSERT INTO property_moderation_events (property_id, actor_id, action, status_from, status_to, checklist, reason, notes, delivery)
  VALUES (v_id, NULL, 'migration_274_cover_and_description', v_row.status, v_row.status, '{}'::jsonb,
          'Cover photo changed to the clear front view and the description improved (Arthur, 6 Dec 2026).',
          'Migration 274. Photos reordered, no photo added or removed. The old description and photo order are in migration_274_kyengera_listing_backup.',
          jsonb_build_object('before_images', v_images, 'after_order', to_jsonb(v_order)))
  RETURNING id INTO v_event;

  INSERT INTO migration_274_kyengera_listing_backup (property_id, before_description, before_extra_fields, before_images, after_description, event_id, applied_at)
  VALUES (v_id, v_row.description, v_row.extra_fields, v_images, v_after, v_event, v_applied);

  IF v_has_trigger THEN
    ALTER TABLE properties ENABLE TRIGGER trg_properties_updated_at;
  END IF;
  RAISE NOTICE 'kyengera_listing_274 applied';
END
$kyengera$;
