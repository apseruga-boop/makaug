-- 316: correct two listings, approved on 29 Dec 2026.
-- Each update applies only while every value it depends on is unchanged.
-- Prices, price periods and price wording are not changed.

SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '60s';

UPDATE properties
   SET description = replace(description,
         'The total size is 50 acres, and the.',
         'The total size is 50 acres of farmland in Kikyusa, Luwero.')
 WHERE current_setting('app.country_code', true) = 'UG'
   AND inquiry_reference = 'MK-20261213-7AEF74'
   AND description = 'Land for sale in Kikyusa, Luwero, listed at UGX 14,000,000. 50 acres of farmland are available for sale in Kikyusa, Luwero. This agricultural land offers a great investment opportunity. The total size is 50 acres, and the. Watch the attached video tour before enquiring. Contact the listed agent to confirm current availability, full specifications and viewing arrangements.';

UPDATE properties
   SET district = 'Kayunga',
       area = 'Kayonza',
       latitude = 0.885833,
       longitude = 32.855278,
       extra_fields = COALESCE(extra_fields, '{}'::jsonb) || '{
  "neighborhood": "Kayonza",
  "city": "Kayonza",
  "region": "Central",
  "resolved_location_label": "Kayonza, Kayunga",
  "canonical_location_id": "kayunga:kayonza",
  "canonical_location_level": "subcounty",
  "location_review_confirmed_area": "Kayonza",
  "location_review_confirmed_district": "Kayunga",
  "location_review_confirmed_canonical_location_id": "kayunga:kayonza",
  "location_review_confirmed_canonical_location_level": "subcounty",
  "location_precision": "area"
}'::jsonb,
       description = replace(description,
         'Land for sale in Kyadondo, Wakiso, listed at ',
         'Land for sale in Kayonza, Kayunga, listed at ')
 WHERE current_setting('app.country_code', true) = 'UG'
   AND inquiry_reference = 'MK-20261212-D2B4CA'
   AND district = 'Wakiso'
   AND area = 'Kyadondo'
   AND latitude IS NULL
   AND longitude IS NULL
   AND description = 'Land for sale in Kyadondo, Wakiso, listed at UGX 8,000,000. Farmland for sale in Kayunga, Uganda. The property consists of 10 acres located in Kayonza Kaato, offered at 8 million UGX per acre. Watch the attached video tour before enquiring. Contact the listed agent to confirm current availability, full specifications and viewing arrangements.'
   AND (
         SELECT COALESCE(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
           FROM jsonb_each(properties.extra_fields) e
          WHERE e.key = ANY (ARRAY['neighborhood', 'city', 'region', 'resolved_location_label', 'canonical_location_id', 'canonical_location_level', 'location_review_confirmed_area', 'location_review_confirmed_district', 'location_review_confirmed_canonical_location_id', 'location_review_confirmed_canonical_location_level', 'location_precision'])
       ) = '{"neighborhood":"Kyadondo","city":"Kyadondo","region":"Central","resolved_location_label":"","canonical_location_id":"wakiso:kyadondo","canonical_location_level":"county","location_review_confirmed_area":"Kyadondo","location_review_confirmed_district":"Wakiso","location_review_confirmed_canonical_location_id":"wakiso:kyadondo","location_review_confirmed_canonical_location_level":"county","location_precision":"none"}'::jsonb;
