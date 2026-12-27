-- Migration 313: Backfill missing host_phone and host_whatsapp on direct / staff-assisted
-- short-term stay listings from their owning agent / moved source property.
-- Zero-PII relational migration: no hardcoded phone numbers or personal names.
-- Found-online / imported short-stay listings intentionally remain phone-free.

-- 1) Backfill non-found-online short stays moved from a properties row whose
--    owning agent (or source property lister_phone) has a valid phone/WhatsApp.
WITH source_contacts AS (
  SELECT
    l.id AS listing_id,
    COALESCE(
      NULLIF(TRIM(a.phone), ''),
      NULLIF(TRIM(a.whatsapp), ''),
      NULLIF(TRIM(p.lister_phone), '')
    ) AS resolved_phone,
    COALESCE(
      NULLIF(TRIM(a.whatsapp), ''),
      NULLIF(TRIM(a.phone), ''),
      NULLIF(TRIM(p.lister_phone), '')
    ) AS resolved_whatsapp,
    NULLIF(TRIM(a.email), '') AS resolved_email,
    COALESCE(
      NULLIF(TRIM(a.full_name), ''),
      NULLIF(TRIM(a.company_name), '')
    ) AS resolved_name,
    (a.id IS NOT NULL) AS has_agent
  FROM st_listing l
  JOIN properties p
    ON p.id::text = l.extra_fields->>'moved_from_property_id'
  LEFT JOIN agents a
    ON a.id = p.agent_id
  WHERE COALESCE(TRIM(l.host_phone), '') = ''
    AND COALESCE(TRIM(l.host_whatsapp), '') = ''
    AND COALESCE(LOWER(TRIM(l.source)), '') <> 'imported'
    AND COALESCE(LOWER(TRIM(l.listed_via)), '') <> 'import'
    AND COALESCE(LOWER(TRIM(l.extra_fields->>'found_online_label')), '') = ''
    AND COALESCE(LOWER(TRIM(l.extra_fields->>'messaging_policy')), '') <> 'found_online_never_message'
)
UPDATE st_listing l
SET
  host_phone = sc.resolved_phone,
  host_whatsapp = sc.resolved_whatsapp,
  host_email = COALESCE(NULLIF(TRIM(l.host_email), ''), sc.resolved_email),
  host_name = CASE
    WHEN COALESCE(TRIM(l.host_name), '') IN ('', 'Owner') AND sc.resolved_name IS NOT NULL
      THEN sc.resolved_name
    ELSE l.host_name
  END,
  host_type = CASE
    WHEN sc.has_agent THEN 'agent'
    ELSE l.host_type
  END,
  updated_at = NOW()
FROM source_contacts sc
WHERE l.id = sc.listing_id
  AND sc.resolved_phone IS NOT NULL;

-- 2) Backfill any remaining non-found-online short stays linked via host_user_id
--    to an agent record that has a valid phone or WhatsApp.
WITH user_agent_contacts AS (
  SELECT
    l.id AS listing_id,
    COALESCE(NULLIF(TRIM(a.phone), ''), NULLIF(TRIM(a.whatsapp), '')) AS resolved_phone,
    COALESCE(NULLIF(TRIM(a.whatsapp), ''), NULLIF(TRIM(a.phone), '')) AS resolved_whatsapp,
    NULLIF(TRIM(a.email), '') AS resolved_email,
    COALESCE(NULLIF(TRIM(a.full_name), ''), NULLIF(TRIM(a.company_name), '')) AS resolved_name
  FROM st_listing l
  JOIN agents a
    ON a.user_id = l.host_user_id
  WHERE l.host_user_id IS NOT NULL
    AND COALESCE(TRIM(l.host_phone), '') = ''
    AND COALESCE(TRIM(l.host_whatsapp), '') = ''
    AND COALESCE(LOWER(TRIM(l.source)), '') <> 'imported'
    AND COALESCE(LOWER(TRIM(l.listed_via)), '') <> 'import'
    AND COALESCE(LOWER(TRIM(l.extra_fields->>'found_online_label')), '') = ''
    AND COALESCE(LOWER(TRIM(l.extra_fields->>'messaging_policy')), '') <> 'found_online_never_message'
)
UPDATE st_listing l
SET
  host_phone = uac.resolved_phone,
  host_whatsapp = uac.resolved_whatsapp,
  host_email = COALESCE(NULLIF(TRIM(l.host_email), ''), uac.resolved_email),
  host_name = CASE
    WHEN COALESCE(TRIM(l.host_name), '') IN ('', 'Owner') AND uac.resolved_name IS NOT NULL
      THEN uac.resolved_name
    ELSE l.host_name
  END,
  host_type = 'agent',
  updated_at = NOW()
FROM user_agent_contacts uac
WHERE l.id = uac.listing_id
  AND uac.resolved_phone IS NOT NULL;
