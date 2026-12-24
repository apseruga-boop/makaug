-- 306_fix_video_ocr_and_parser_pending_listings.sql
-- Idempotent, zero-PII repair for pending listings affected by:
--   1. Plot dimensions (e.g. 50 x 80ft / 50 x 801t) misparsed as bedrooms.
--   2. Video-frame OCR typos (Sbedrooms, 801t, seit contained, maliotand, boysquetars, etc.).
--   3. Modifier words ("Greater") extracted as area instead of the stated area before them.
--   4. property_video_ocr marked unreadable or noisy when video first-frame text was already captured.

BEGIN;

-- 1. Clear misparsed plot-dimension bedroom counts on pending listings.
UPDATE properties
   SET bedrooms = NULL,
       title = CASE
         WHEN title ~* '^[0-9]+-bed\s+'
         THEN UPPER(SUBSTRING(REGEXP_REPLACE(title, '^[0-9]+-bed\s+', '', 'i') FROM 1 FOR 1))
              || SUBSTRING(REGEXP_REPLACE(title, '^[0-9]+-bed\s+', '', 'i') FROM 2)
         ELSE title
       END,
       updated_at = NOW()
 WHERE status = 'pending'
   AND bedrooms >= 15
   AND COALESCE(extra_fields->>'source_caption', description, '') ~* '[0-9]+\s*(?:x|by|\*)\s*[0-9]+'
   AND COALESCE(extra_fields->>'source_caption', '') !~* '\y[0-9]{1,2}\s*(?:self[\s-]*contained\s+)?(?:bed\s*rooms?|bedrooms?|bedroomed|beds?|bdrm)\y';

-- 2. Recover OCR "Sbedrooms" -> 5 bedrooms on pending listings missing a bedroom count.
UPDATE properties
   SET bedrooms = 5,
       title = CASE
         WHEN title !~* '^[0-9]+-bed\y' AND title ~* '^(house|apartment|flat|villa|bungalow|home|property)\y'
         THEN '5-bed ' || LOWER(SUBSTRING(title FROM 1 FOR 1)) || SUBSTRING(title FROM 2)
         ELSE title
       END,
       updated_at = NOW()
 WHERE status = 'pending'
   AND bedrooms IS NULL
   AND COALESCE(extra_fields->>'source_caption', description, '') ~ '\yS(?:bed\s*rooms?|bedrooms?)\y';

-- 3. Clean common video-frame OCR typos in pending listing descriptions.
UPDATE properties
   SET description = REGEXP_REPLACE(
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
                             description,
                             '\yHOUSE ON QUICK SALE\s+house for sale', 'House for sale', 'g'
                           ),
                           '\yseit\s+contained\y', 'self-contained', 'gi'
                         ),
                         '\.\s*#[0-9]+\s+sitting on\y', ' sitting on', 'gi'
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
       ),
       updated_at = NOW()
 WHERE status = 'pending'
   AND description ~* 'seit\s+contained|801t|maliotand|Sbedrooms|boysquetar|bativoom|masska|awalkable|fumished';

-- 4. Fix modifier words ("Greater") saved as area on pending listings.
WITH candidates AS (
  SELECT id,
         area AS old_area,
         district,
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
         WHEN p.extra_fields ? 'resolved_location_label'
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

-- 5. Backfill property_video_ocr and extra_fields.video_caption_ocr for pending
--    listings whose caption was already read from the video's first frame, when
--    the full-video OCR row was marked unreadable or filled with scenery noise.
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
       OR COALESCE(o.ocr_text, '') ~ '(\n\|\||\nLC\n|\n——|\nI L \|)'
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

COMMIT;
