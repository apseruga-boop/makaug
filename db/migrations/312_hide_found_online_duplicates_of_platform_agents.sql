-- Hide live Found Online property duplicates and imported short-stay duplicates
-- whose contact phone matches an active approved or real removed/suspended
-- platform agent. Reversible (preserves previous status in extra_fields),
-- idempotent, contains zero PII, and never alters agents or call_blocks.

WITH target_agent_phones AS (
  SELECT DISTINCT RIGHT(REGEXP_REPLACE(v, '\D', '', 'g'), 9) AS norm9
    FROM public.agents a
    CROSS JOIN LATERAL unnest(ARRAY[a.phone, a.whatsapp]) AS v
   WHERE (
     a.status = 'approved'
     OR a.billing_suspended_at IS NOT NULL
     OR (
       a.removed_at IS NOT NULL
       AND (
         COALESCE(a.removed_reason, '') ILIKE 'Has not paid yet%'
         OR COALESCE(a.removed_reason, '') ILIKE 'They''re leaving%'
         OR COALESCE(a.removed_reason, '') ILIKE 'has not posted%'
         OR COALESCE(a.removed_reason, '') ILIKE 'Broke the rules%'
         OR COALESCE(a.removed_reason, '') ILIKE 'Merged into%'
         OR COALESCE(a.removed_reason, '') ILIKE 'Duplicate or test record — Second profile%'
         OR LOWER(TRIM(COALESCE(a.removed_reason, ''))) = 'duplicate'
       )
     )
   )
     AND LENGTH(REGEXP_REPLACE(COALESCE(v, ''), '\D', '', 'g')) >= 9
)
UPDATE public.properties fp
   SET status = 'hidden',
       moderation_reason = 'duplicate_of_platform_agent',
       extra_fields = COALESCE(fp.extra_fields, '{}'::jsonb)
         || jsonb_build_object(
              'found_online_hidden_reason', 'duplicate_of_platform_agent',
              'found_online_hidden_at', NOW()::text,
              'found_online_previous_status', fp.status
            ),
       updated_at = NOW()
 WHERE fp.status IN ('approved', 'pending')
   AND (
     fp.source = 'found_online_property_source_v1'
     OR fp.extra_fields->>'found_online' = 'true'
   )
   AND (
     (LENGTH(REGEXP_REPLACE(COALESCE(fp.lister_phone, ''), '\D', '', 'g')) >= 9
       AND RIGHT(REGEXP_REPLACE(fp.lister_phone, '\D', '', 'g'), 9) IN (SELECT norm9 FROM target_agent_phones))
     OR (LENGTH(REGEXP_REPLACE(COALESCE(fp.extra_fields->>'contact_phone', ''), '\D', '', 'g')) >= 9
       AND RIGHT(REGEXP_REPLACE(fp.extra_fields->>'contact_phone', '\D', '', 'g'), 9) IN (SELECT norm9 FROM target_agent_phones))
     OR (LENGTH(REGEXP_REPLACE(COALESCE(fp.extra_fields->>'contact_phone_alt', ''), '\D', '', 'g')) >= 9
       AND RIGHT(REGEXP_REPLACE(fp.extra_fields->>'contact_phone_alt', '\D', '', 'g'), 9) IN (SELECT norm9 FROM target_agent_phones))
     OR (LENGTH(REGEXP_REPLACE(COALESCE(fp.extra_fields->>'public_contact_phone', ''), '\D', '', 'g')) >= 9
       AND RIGHT(REGEXP_REPLACE(fp.extra_fields->>'public_contact_phone', '\D', '', 'g'), 9) IN (SELECT norm9 FROM target_agent_phones))
     OR (LENGTH(REGEXP_REPLACE(COALESCE(fp.extra_fields->>'harvest_caption_phone', ''), '\D', '', 'g')) >= 9
       AND RIGHT(REGEXP_REPLACE(fp.extra_fields->>'harvest_caption_phone', '\D', '', 'g'), 9) IN (SELECT norm9 FROM target_agent_phones))
     OR (LENGTH(REGEXP_REPLACE(COALESCE(fp.extra_fields->>'poster_bio_phone', ''), '\D', '', 'g')) >= 9
       AND RIGHT(REGEXP_REPLACE(fp.extra_fields->>'poster_bio_phone', '\D', '', 'g'), 9) IN (SELECT norm9 FROM target_agent_phones))
   );

WITH target_agent_phones AS (
  SELECT DISTINCT RIGHT(REGEXP_REPLACE(v, '\D', '', 'g'), 9) AS norm9
    FROM public.agents a
    CROSS JOIN LATERAL unnest(ARRAY[a.phone, a.whatsapp]) AS v
   WHERE (
     a.status = 'approved'
     OR a.billing_suspended_at IS NOT NULL
     OR (
       a.removed_at IS NOT NULL
       AND (
         COALESCE(a.removed_reason, '') ILIKE 'Has not paid yet%'
         OR COALESCE(a.removed_reason, '') ILIKE 'They''re leaving%'
         OR COALESCE(a.removed_reason, '') ILIKE 'has not posted%'
         OR COALESCE(a.removed_reason, '') ILIKE 'Broke the rules%'
         OR COALESCE(a.removed_reason, '') ILIKE 'Merged into%'
         OR COALESCE(a.removed_reason, '') ILIKE 'Duplicate or test record — Second profile%'
         OR LOWER(TRIM(COALESCE(a.removed_reason, ''))) = 'duplicate'
       )
     )
   )
     AND LENGTH(REGEXP_REPLACE(COALESCE(v, ''), '\D', '', 'g')) >= 9
)
UPDATE public.st_listing st
   SET status = 'suspended',
       moderation_stage = 'suspended',
       moderation_notes = CASE
         WHEN COALESCE(st.moderation_notes, '') = '' THEN 'duplicate_of_platform_agent'
         WHEN st.moderation_notes LIKE '%duplicate_of_platform_agent%' THEN st.moderation_notes
         ELSE st.moderation_notes || ' | duplicate_of_platform_agent'
       END,
       extra_fields = COALESCE(st.extra_fields, '{}'::jsonb)
         || jsonb_build_object(
              'found_online_hidden_reason', 'duplicate_of_platform_agent',
              'found_online_hidden_at', NOW()::text,
              'found_online_previous_status', st.status
            ),
       updated_at = NOW()
 WHERE st.source = 'imported'
   AND st.status IN ('approved', 'pending')
   AND (
     (LENGTH(REGEXP_REPLACE(COALESCE(st.host_phone, ''), '\D', '', 'g')) >= 9
       AND RIGHT(REGEXP_REPLACE(st.host_phone, '\D', '', 'g'), 9) IN (SELECT norm9 FROM target_agent_phones))
     OR (LENGTH(REGEXP_REPLACE(COALESCE(st.host_whatsapp, ''), '\D', '', 'g')) >= 9
       AND RIGHT(REGEXP_REPLACE(st.host_whatsapp, '\D', '', 'g'), 9) IN (SELECT norm9 FROM target_agent_phones))
   );
