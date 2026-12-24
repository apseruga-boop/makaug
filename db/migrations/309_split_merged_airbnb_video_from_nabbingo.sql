-- Add per_video column to property_video_ocr for per-video OCR comparison
-- and split the merged short-stay/Airbnb video off MK-20261223-9FFA33 into its
-- own pending short-stay draft awaiting nightly price confirmation.
-- Idempotent and contains zero PII (contact fields inherited via SQL SELECT).

ALTER TABLE property_video_ocr
  ADD COLUMN IF NOT EXISTS per_video jsonb;

DO $$
DECLARE
  v_prop RECORD;
  v_video1 text;
  v_video2 text;
  v_existing_st_id uuid;
  v_new_st_id uuid;
  v_new_ref text;
  v_slug text;
  v_ocr RECORD;
  v_per_video jsonb;
  v_new_extra jsonb;
BEGIN
  SELECT *
    INTO v_prop
    FROM properties
   WHERE inquiry_reference = 'MK-20261223-9FFA33'
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF jsonb_typeof(v_prop.extra_fields->'video_urls') <> 'array'
     OR jsonb_array_length(v_prop.extra_fields->'video_urls') < 2 THEN
    RETURN;
  END IF;

  v_video1 := v_prop.extra_fields->'video_urls'->>0;
  v_video2 := v_prop.extra_fields->'video_urls'->>1;

  IF COALESCE(TRIM(v_video1), '') = '' OR COALESCE(TRIM(v_video2), '') = '' THEN
    RETURN;
  END IF;

  SELECT id, reference
    INTO v_existing_st_id, v_new_ref
    FROM st_listing
   WHERE extra_fields->>'split_from_reference' = 'MK-20261223-9FFA33'
   LIMIT 1;

  IF v_existing_st_id IS NULL THEN
    SELECT 'ST-' || LPAD((COALESCE(MAX(NULLIF(regexp_replace(reference, '^ST-', ''), '')::int), 0) + 1)::text, 6, '0')
      INTO v_new_ref
      FROM st_listing
     WHERE reference ~ '^ST-[0-9]+$';

    v_slug := 'airbnb-munyonyo-' || LOWER(REPLACE(v_new_ref, '-', ''));

    INSERT INTO st_listing (
      reference, slug, title, description,
      district, area, address,
      place_type, property_type,
      bedrooms, beds, bathrooms, max_guests,
      base_nightly_ugx, cleaning_fee_ugx, security_deposit_ugx,
      weekly_discount_pct, monthly_discount_pct, min_nights,
      check_in_from, check_out_by,
      host_name, host_phone, host_whatsapp, host_email, host_type,
      cancellation_policy, right_to_let_declared, local_hotel_tax_ack,
      status, moderation_stage, moderation_checklist, king_facts_confirmed,
      listing_fee_ugx, listing_fee_status, listing_term_months,
      source, listed_via, availability_status, do_not_message,
      view_count, enquiry_count, extra_fields, created_at, updated_at
    ) VALUES (
      v_new_ref,
      v_slug,
      'Furnished Airbnb in Munyonyo (AC & lake views)',
      'Furnished Airbnb in Munyonyo / Buziga / Bunga with AC and lake views. Split from MK-20261223-9FFA33 into its own pending short-stay draft; nightly price awaiting confirmation from the agent.',
      'Kampala',
      'Munyonyo',
      'Munyonyo / Buziga / Bunga, Kampala',
      'entire_place',
      'apartment',
      1, 1, 1, 2,
      0, 0, 0,
      0, 0, 1,
      '14:00', '11:00',
      COALESCE(NULLIF(TRIM(v_prop.lister_name), ''), 'Agent'),
      COALESCE(NULLIF(TRIM(v_prop.lister_phone), ''), ''),
      NULLIF(TRIM(v_prop.lister_phone), ''),
      NULLIF(TRIM(v_prop.lister_email), ''),
      'agent',
      'flexible', false, false,
      'pending', 'submitted', '{}'::jsonb, false,
      0, 'unpaid', 1,
      'whatsapp', 'whatsapp', 'available', false,
      0, 0,
      jsonb_build_object(
        'video_url', v_video2,
        'video_urls', jsonb_build_array(v_video2),
        'video_count', 1,
        'price_on_application', true,
        'price_label', 'POA',
        'price_review', 'needs_nightly_confirmation',
        'agent_id', v_prop.agent_id,
        'split_from_property_id', v_prop.id,
        'split_from_reference', 'MK-20261223-9FFA33',
        'split_at', NOW(),
        'source_platform', 'WhatsApp employee intake',
        'review_only', true
      ),
      NOW(),
      NOW()
    )
    RETURNING id INTO v_new_st_id;
  ELSE
    v_new_st_id := v_existing_st_id;
  END IF;

  SELECT ocr_text, parsed_facts
    INTO v_ocr
    FROM property_video_ocr
   WHERE property_id = v_prop.id
   LIMIT 1;

  v_per_video := jsonb_build_array(
    jsonb_build_object(
      'index', 1,
      'url', v_video1,
      'text', COALESCE(v_ocr.ocr_text, v_prop.extra_fields->'video_caption_ocr'->>'text', ''),
      'readable', true,
      'facts', COALESCE(v_ocr.parsed_facts, v_prop.extra_fields->'video_caption_ocr'->'facts', '{}'::jsonb)
    )
  );

  UPDATE property_video_ocr
     SET video_count = 1,
         conflicts = '[]'::jsonb,
         per_video = v_per_video,
         updated_at = NOW()
   WHERE property_id = v_prop.id;

  v_new_extra := COALESCE(v_prop.extra_fields, '{}'::jsonb)
    || jsonb_build_object(
         'video_url', v_video1,
         'video_urls', jsonb_build_array(v_video1),
         'video_tours', jsonb_build_array(
           jsonb_build_object('label', 'WhatsApp property video 1', 'sort_order', 0, 'url', v_video1)
         ),
         'video_count', 1,
         'media_count', COALESCE((v_prop.extra_fields->>'public_image_count')::int, 5) + 1,
         'staff_split_videos', COALESCE(v_prop.extra_fields->'staff_split_videos', '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'new_short_stay_id', v_new_st_id,
             'new_short_stay_reference', v_new_ref,
             'split_at', NOW(),
             'reason', 'Split merged short-stay Airbnb video into its own pending draft'
           )
         ),
         'video_caption_ocr', COALESCE(v_prop.extra_fields->'video_caption_ocr', '{}'::jsonb) || jsonb_build_object(
           'status', 'done',
           'conflicts', '[]'::jsonb,
           'per_video', v_per_video,
           'updated_at', NOW()
         )
       );

  IF jsonb_typeof(v_new_extra->'media_hash_by_url') = 'object' THEN
    v_new_extra := jsonb_set(v_new_extra, '{media_hash_by_url}', (v_new_extra->'media_hash_by_url') - v_video2, true);
  END IF;

  UPDATE properties
     SET extra_fields = v_new_extra,
         updated_at = NOW()
   WHERE id = v_prop.id;

  INSERT INTO property_moderation_events (property_id, actor_id, action, reason, notes, delivery)
  VALUES (
    v_prop.id,
    NULL,
    'migration_split_merged_video',
    'Split merged short-stay Airbnb video into its own pending short-stay draft',
    'Migration 309 split video 2 into ' || v_new_ref,
    jsonb_build_object('new_short_stay_id', v_new_st_id, 'new_short_stay_reference', v_new_ref)
  );
END $$;
