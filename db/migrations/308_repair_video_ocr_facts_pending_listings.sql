-- Repair stale stored video OCR parsed_facts on pending listings where
-- "flat house" or highway corridor text left outdated facts in property_video_ocr
-- and properties.extra_fields.video_caption_ocr.
-- Idempotent and contains zero PII.

WITH updated_ocr AS (
  UPDATE property_video_ocr o
     SET parsed_facts = jsonb_strip_nulls(jsonb_build_object(
           'price', CASE
             WHEN p.price_original IS NOT NULL AND p.price_original > 1
                  AND UPPER(COALESCE(p.price_original_currency, '')) <> ''
                  AND UPPER(COALESCE(p.price_original_currency, '')) <> 'UGX'
               THEN p.price_original
             WHEN p.price IS NOT NULL AND p.price > 1
               THEN p.price
             ELSE NULL
           END,
           'currency', CASE
             WHEN p.price_original IS NOT NULL AND p.price_original > 1
                  AND UPPER(COALESCE(p.price_original_currency, '')) <> ''
                  AND UPPER(COALESCE(p.price_original_currency, '')) <> 'UGX'
               THEN UPPER(p.price_original_currency)
             WHEN p.price IS NOT NULL AND p.price > 1
               THEN UPPER(COALESCE(NULLIF(TRIM(p.price_currency), ''), 'UGX'))
             ELSE NULL
           END,
           'beds', p.bedrooms,
           'type', CASE
             WHEN LOWER(COALESCE(p.property_type, '')) IN ('apartment', 'house', 'land', 'commercial')
               THEN LOWER(p.property_type)
             ELSE NULL
           END,
           'location', CASE
             WHEN COALESCE(NULLIF(TRIM(p.area), ''), '') <> ''
               THEN jsonb_build_object('name', p.area, 'district', p.district)
             ELSE NULL
           END
         )),
         conflicts = '[]'::jsonb,
         updated_at = NOW()
    FROM properties p
   WHERE o.property_id = p.id
     AND p.status = 'pending'
     AND o.status = 'done'
     AND (
       (o.ocr_text ~* '\yflat[-\s]+houses?\y' AND COALESCE(o.parsed_facts->>'type', '') <> 'house')
       OR (LOWER(COALESCE(p.property_type, '')) = 'apartment' AND COALESCE(o.parsed_facts->>'type', '') = 'house')
       OR (
         COALESCE(o.parsed_facts->>'currency', '') = 'USD'
         AND COALESCE((o.parsed_facts->>'price')::numeric, 0) > 100000
         AND p.price IS NOT NULL
         AND COALESCE((o.parsed_facts->>'price')::numeric, 0) = p.price
       )
       OR (
         COALESCE(o.parsed_facts->'location'->>'name', '') = 'Masaka'
         AND o.ocr_text ~* '\yMasaka\s+road\y'
         AND COALESCE(NULLIF(TRIM(p.area), ''), '') <> 'Masaka'
       )
     )
  RETURNING o.property_id, o.ocr_text, o.parsed_facts, o.updated_at
)
UPDATE properties p
   SET extra_fields = jsonb_set(
         COALESCE(p.extra_fields, '{}'::jsonb),
         '{video_caption_ocr}',
         jsonb_build_object(
           'status', 'done',
           'text', u.ocr_text,
           'facts', u.parsed_facts,
           'conflicts', '[]'::jsonb,
           'override', NULL,
           'resolution', NULL,
           'error', NULL,
           'updated_at', u.updated_at
         ),
         true
       ),
       updated_at = NOW()
  FROM updated_ocr u
 WHERE p.id = u.property_id;
