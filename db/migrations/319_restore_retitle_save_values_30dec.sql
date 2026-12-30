-- 319: restore the values recorded before title-only editor saves on 30 Dec 2026.
-- Migration 317 changed only price_currency to USD for this sale listing;
-- its source currency was already UGX. Restore that exact state.
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '60s';

UPDATE properties
   SET price_currency = 'USD'
 WHERE current_setting('app.country_code', true) = 'UG'
   AND id = '608c3250-2d7c-49c0-8693-7cf4b702d1b3'
   AND inquiry_reference = 'MK-20261227-39834C'
   AND status = 'approved'
   AND price_on_application = true
   AND price IS NULL
   AND price_currency = 'UGX'
   AND price_original_currency = 'UGX';

-- The requested title is already stored in properties.title. Mark that exact
-- title as the staff editor's title so every public view uses it.
UPDATE properties
   SET extra_fields = COALESCE(extra_fields, '{}'::jsonb)
       || jsonb_build_object(
            'staff_edited_title', title,
            'staff_corrected_fields',
              CASE
                WHEN jsonb_typeof(extra_fields->'staff_corrected_fields') = 'array'
                  THEN CASE WHEN extra_fields->'staff_corrected_fields' ? 'title'
                            THEN extra_fields->'staff_corrected_fields'
                            ELSE (extra_fields->'staff_corrected_fields') || '["title"]'::jsonb END
                ELSE '["title"]'::jsonb
              END
          )
 WHERE current_setting('app.country_code', true) = 'UG'
   AND id = '36e2f7c0-1db4-4b8c-b35f-3e3110e90f04'
   AND inquiry_reference = 'MK-20261227-E5D78E'
   AND status = 'approved'
   AND title = '4-bedroom duplex penthouse for rent in Kololo, near Acacia Mall'
   AND (extra_fields->>'staff_edited_title') IS NULL;
