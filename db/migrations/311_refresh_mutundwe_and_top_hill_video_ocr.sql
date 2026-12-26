-- Refresh saved video OCR parsed_facts and conflicts on two pending listings
-- affected by the dropped-decimal billion OCR misread, land-with-house type
-- misread, and "Mutundwe top hill" -> Kasese location misread.
-- Both listings remain status = 'pending' for human approval.
-- Idempotent and contains zero PII.

WITH updated_mutundwe AS (
  UPDATE property_video_ocr o
     SET parsed_facts = jsonb_set(
           jsonb_set(
             COALESCE(o.parsed_facts, '{}'::jsonb),
             '{price}',
             to_jsonb(COALESCE(p.price, 1500000000)),
             true
           ),
           '{type}',
           '"land"'::jsonb,
           true
         ),
         per_video = CASE
           WHEN jsonb_typeof(o.per_video) = 'array' AND jsonb_array_length(o.per_video) > 0
             THEN jsonb_set(
               jsonb_set(
                 o.per_video,
                 '{0,facts,price}',
                 to_jsonb(COALESCE(p.price, 1500000000)),
                 true
               ),
               '{0,facts,type}',
               '"land"'::jsonb,
               true
             )
           ELSE o.per_video
         END,
         conflicts = '[]'::jsonb,
         updated_at = NOW()
    FROM properties p
   WHERE o.property_id = p.id
     AND p.inquiry_reference = 'MK-20261225-7B53B5'
     AND p.status = 'pending'
     AND o.status = 'done'
  RETURNING o.property_id, o.ocr_text, o.parsed_facts, o.per_video, o.frame_count, o.updated_at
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
           'frame_count', u.frame_count,
           'per_video', COALESCE(u.per_video, '[]'::jsonb),
           'updated_at', u.updated_at
         ),
         true
       ),
       updated_at = NOW()
  FROM updated_mutundwe u
 WHERE p.id = u.property_id;

WITH updated_top_hill AS (
  UPDATE property_video_ocr o
     SET parsed_facts = jsonb_set(
           jsonb_set(
             COALESCE(o.parsed_facts, '{}'::jsonb),
             '{location}',
             jsonb_build_object(
               'name', 'Mutundwe',
               'district', 'Kampala',
               'key', 'kampala:mutundwe',
               'level', 'area'
             ),
             true
           ),
           '{type}',
           '"land"'::jsonb,
           true
         ),
         conflicts = '[]'::jsonb,
         updated_at = NOW()
    FROM properties p
   WHERE o.property_id = p.id
     AND p.inquiry_reference = 'MK-20261225-721E34'
     AND p.status = 'pending'
     AND o.status = 'done'
  RETURNING o.property_id, o.ocr_text, o.parsed_facts, o.per_video, o.frame_count, o.updated_at
)
UPDATE properties p
   SET extra_fields = jsonb_set(
         jsonb_set(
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
             'frame_count', u.frame_count,
             'per_video', COALESCE(u.per_video, '[]'::jsonb),
             'updated_at', u.updated_at
           ),
           true
         ),
         '{resolved_location_label}',
         CASE
           WHEN p.area = 'Mutundwe' AND p.district = 'Kampala'
             THEN '"Mutundwe, Rubaga, Kampala, Central"'::jsonb
           ELSE COALESCE(p.extra_fields->'resolved_location_label', '"Mutundwe, Rubaga, Kampala, Central"'::jsonb)
         END,
         true
       ),
       updated_at = NOW()
  FROM updated_top_hill u
 WHERE p.id = u.property_id;
