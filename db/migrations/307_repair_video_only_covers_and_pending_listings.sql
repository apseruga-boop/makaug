-- 307_repair_video_only_covers_and_pending_listings.sql
-- Idempotent, zero-PII repair for pending listings:
--   1. Backfill extra_fields.primary_image_url and public_image_count from real https:// property_images rows
--      so video-only listings show their cover still on review queue cards instead of a grey placeholder.
--   2. Fix pending listings typed as "house" whose source caption explicitly says "apartment(s)".
--   3. Clean noisy full-video OCR rows (e.g. starting with "LC\n") using video_first_frame text.
--   4. Fix modifier words ("Greater") saved as area on pending listings.

BEGIN;

-- 1. Backfill primary_image_url & public_image_count on pending listings that already have https:// stills/photos.
WITH img_summary AS (
  SELECT p.id AS property_id,
         COUNT(pi.id) FILTER (WHERE pi.url ~* '^https?://')::int AS public_count,
         (ARRAY_AGG(pi.url ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.created_at ASC)
           FILTER (WHERE pi.url ~* '^https?://'))[1] AS primary_url
    FROM properties p
    JOIN property_images pi ON pi.property_id = p.id
   WHERE p.status = 'pending'
     AND NULLIF(TRIM(COALESCE(p.extra_fields->>'primary_image_url', '')), '') IS NULL
   GROUP BY p.id
)
UPDATE properties p
   SET extra_fields = COALESCE(p.extra_fields, '{}'::jsonb)
         || jsonb_build_object(
              'primary_image_url', s.primary_url,
              'public_image_count', s.public_count
            ),
       has_public_media = TRUE,
       updated_at = NOW()
  FROM img_summary s
 WHERE p.id = s.property_id
   AND s.primary_url IS NOT NULL;

-- 2. Re-type pending "house" listings whose caption explicitly names "apartment(s)".
UPDATE properties
   SET property_type = 'apartment',
       title = CASE
         WHEN title ~* '^house\y'
         THEN REGEXP_REPLACE(title, '^house\y', 'Apartment', 'i')
         WHEN title ~* '^[0-9]+-bed\s+house\y'
         THEN REGEXP_REPLACE(title, '^([0-9]+-bed\s+)house\y', '\1apartment', 'i')
         ELSE title
       END,
       updated_at = NOW()
 WHERE status = 'pending'
   AND LOWER(COALESCE(property_type, '')) = 'house'
   AND COALESCE(extra_fields->>'source_caption', '') ~* '\yapartments?\y';

-- 3. Clean noisy full-video OCR rows (including ones starting with "LC\n") on pending video_first_frame listings.
WITH cleaned AS (
  SELECT p.id AS property_id,
         REGEXP_REPLACE(
           REGEXP_REPLACE(
             REGEXP_REPLACE(
               REGEXP_REPLACE(
                 REGEXP_REPLACE(
                   REGEXP_REPLACE(
                     REGEXP_REPLACE(
                       REGEXP_REPLACE(
                         REGEXP_REPLACE(
                           REGEXP_REPLACE(
                             COALESCE(
                               NULLIF(TRIM(p.extra_fields->>'source_caption'), ''),
                               NULLIF(TRIM(p.extra_fields->>'video_on_screen_text'), '')
                             ),
                             '\yseit\s+contained\y', 'self-contained', 'gi'
                           ),
                           '\.\s*#[0-9]+\s+seated on\y', ' seated on', 'gi'
                         ),
                         '([0-9]{2,3}\s*(?:x|by|\*)\s*[0-9]{2,3})1t\y', '\1ft', 'gi'
                       ),
                       '\ymaliotand\y', 'mailo land', 'gi'
                     ),
                     '\yS(bed\s*rooms?|bedrooms?)\y', '5 \1', 'g'
                   ),
                   '\yboysquetars?\y', 'boys'' quarters', 'gi'
                 ),
                 '\y([0-9]{1,2})\s*bativoom\y', '\1 bathroom', 'gi'
               ),
               '\ymasska\y', 'Masaka', 'gi'
             ),
             '\yawalkable\y', 'a walkable', 'gi'
           ),
           '\yfumished\y', 'furnished', 'gi'
         ) AS clean_text,
         jsonb_strip_nulls(jsonb_build_object(
           'price', p.price,
           'currency', COALESCE(NULLIF(p.price_original_currency, ''), 'UGX'),
           'beds', p.bedrooms,
           'type', p.property_type,
           'location', CASE
             WHEN NULLIF(TRIM(COALESCE(p.area, '')), '') IS NOT NULL
             THEN jsonb_strip_nulls(jsonb_build_object('name', p.area, 'district', p.district))
             ELSE NULL
           END
         )) AS parsed_facts
    FROM properties p
    LEFT JOIN property_video_ocr o ON o.property_id = p.id
   WHERE p.status = 'pending'
     AND p.extra_fields->>'caption_source' IN ('video_first_frame', 'video_on_screen_text')
     AND COALESCE(NULLIF(TRIM(p.extra_fields->>'source_caption'), ''), NULLIF(TRIM(p.extra_fields->>'video_on_screen_text'), '')) IS NOT NULL
     AND (
       o.property_id IS NULL
       OR o.status = 'unreadable'
       OR COALESCE(o.ocr_text, '') ~ '(^|\n)(LC|\|\||——|I L \|)'
     )
),
upserted AS (
  INSERT INTO property_video_ocr (
    property_id, status, ocr_text, parsed_facts, conflicts, error, updated_at
  )
  SELECT property_id, 'done', clean_text, parsed_facts, '[]'::jsonb, NULL, NOW()
    FROM cleaned
  ON CONFLICT (property_id) DO UPDATE SET
    status = 'done',
    ocr_text = EXCLUDED.ocr_text,
    parsed_facts = EXCLUDED.parsed_facts,
    conflicts = '[]'::jsonb,
    error = NULL,
    updated_at = NOW()
  RETURNING property_id, ocr_text, parsed_facts, updated_at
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
  FROM upserted u
 WHERE p.id = u.property_id;

-- 4. Fix modifier words ("Greater") saved as area on pending listings.
WITH candidates AS (
  SELECT id,
         area AS old_area,
         INITCAP((REGEXP_MATCH(
           COALESCE(extra_fields->>'source_caption', ''),
           '\yin\s+([A-Za-z]{4,40})\s+(?:greater|upper|lower|inner|outer|metro|metropolitan)\y',
           'i'
         ))[1]) AS new_area
    FROM properties
   WHERE status = 'pending'
     AND LOWER(TRIM(COALESCE(area, ''))) IN ('greater', 'upper', 'lower', 'inner', 'outer', 'metro', 'metropolitan')
)
UPDATE properties p
   SET area = c.new_area,
       title = REGEXP_REPLACE(p.title, '\yin\s+' || c.old_area || '\y', 'in ' || c.new_area, 'i'),
       description = REGEXP_REPLACE(p.description, '\yin\s+' || c.old_area || ',', 'in ' || c.new_area || ',', 'i'),
       extra_fields = CASE
         WHEN NULLIF(TRIM(COALESCE(p.extra_fields->>'resolved_location_label', '')), '') IS NOT NULL
         THEN jsonb_set(
                p.extra_fields,
                '{resolved_location_label}',
                to_jsonb(REGEXP_REPLACE(p.extra_fields->>'resolved_location_label', '^' || c.old_area || ',', c.new_area || ',', 'i'))
              )
         ELSE p.extra_fields
       END,
       updated_at = NOW()
  FROM candidates c
 WHERE p.id = c.id
   AND c.new_area IS NOT NULL
   AND LENGTH(TRIM(c.new_area)) >= 4;

COMMIT;
