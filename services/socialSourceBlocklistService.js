'use strict';

const DREAM_HOME_V8_BLOCK = Object.freeze({
  key: 'dream-home-real-estate',
  reason: 'owner_requested_permanent_social_source_block_20260909',
  accountIds: ['ucfvusmhrd9iinxi3jgl6qga'],
  handles: ['williolevis'],
  names: [
    'dream home real estate',
    'dream home real estate aka v8',
    'agaba lewis william',
  ],
  phones: [
    '256732639346',
    '256750719382',
    '256750819382',
    '256777647991',
  ],
});

const PERMANENT_SOCIAL_SOURCE_BLOCKS = Object.freeze([DREAM_HOME_V8_BLOCK]);

const PLATFORM_AGENT_DUPLICATE_REASON = 'duplicate_of_platform_agent';

// Matches active approved platform agents and real removed/suspended platform
// agents (non-payment, cancelled/leaving, inactive, rule breach, merged or
// second-profile duplicates, or billing-suspended) so the Found Online scraper
// never re-imports their listings as Found Online duplicates. Explicitly
// excludes legacy test/bug rows, "not interested" call profiles, and pending
// outreach leads. Never blocks or alters any agent record.
const PLATFORM_AGENT_FO_EXCLUSION_SQL = `(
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
)`;

function clean(value = '') {
  return String(value || '').trim();
}

function normalizedIdentity(value = '') {
  return clean(value).toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function normalizedPhone(value = '') {
  const digits = clean(value).replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.length === 10 && digits.startsWith('0')) return `256${digits.slice(1)}`;
  return digits;
}

function normalizedPhone9(value = '') {
  const digits = clean(value).replace(/\D+/g, '');
  if (digits.length < 9) return '';
  return digits.slice(-9);
}

function identityValues(source = {}) {
  const raw = source.raw_source_post && typeof source.raw_source_post === 'object'
    ? source.raw_source_post
    : {};
  const youtubeSnippet = raw.youtube_search_item?.snippet || raw.youtubeSearchItem?.snippet || {};
  return [
    source.key,
    source.source_key,
    source.source_registry_key,
    source.sourceRegistryKey,
    source.agentKey,
    source.agent_key,
    source.external_channel_id,
    source.channel_id,
    source.youtube_channel_id,
    source.youtubeChannelId,
    source.name,
    source.source_name,
    source.source_agent_name,
    source.author_name,
    source.authorName,
    source.public_display_name,
    source.company,
    source.handle,
    source.username,
    source.author_url,
    source.url,
    source.source_url,
    source.sourceUrl,
    source.post_url,
    source.profile_url,
    source.profileUrl,
    source.source_page_url,
    source.sourcePageUrl,
    source.source_contact_url,
    source.sourceContactUrl,
    source.source_channel_url,
    source.sourceChannelUrl,
    source.youtube_channel_url,
    source.youtubeChannelUrl,
    raw.channel_id,
    raw.youtube_channel_id,
    raw.author_name,
    raw.author_url,
    raw.source_page_url,
    youtubeSnippet.channelId,
    youtubeSnippet.videoOwnerChannelId,
    youtubeSnippet.channelTitle,
  ].map(clean).filter(Boolean);
}

function phoneValues(source = {}) {
  const extra = source.extra_fields && typeof source.extra_fields === 'object'
    ? source.extra_fields
    : {};
  return [
    source.phone,
    source.phoneAlt,
    source.phone_alt,
    source.contact_phone,
    source.contact_phone_alt,
    source.public_contact_phone,
    source.harvest_caption_phone,
    source.poster_bio_phone,
    source.source_agent_phone,
    source.lister_phone,
    source.whatsapp,
    source.host_phone,
    source.host_whatsapp,
    extra.contact_phone,
    extra.contact_phone_alt,
    extra.public_contact_phone,
    extra.harvest_caption_phone,
    extra.poster_bio_phone,
    extra.source_agent_phone,
  ].map(normalizedPhone).filter(Boolean);
}

function phone9Values(source = {}) {
  const seen = new Set();
  for (const value of phoneValues(source)) {
    const norm9 = normalizedPhone9(value);
    if (norm9) seen.add(norm9);
  }
  return Array.from(seen);
}

function blockedSocialSourceMatch(source = {}, blocks = PERMANENT_SOCIAL_SOURCE_BLOCKS) {
  const identities = identityValues(source);
  const compactIdentities = identities.map(normalizedIdentity);
  const phones = phoneValues(source);
  for (const block of blocks) {
    const accountIds = block.accountIds.map(normalizedIdentity);
    const handles = block.handles.map(normalizedIdentity);
    const names = block.names.map(normalizedIdentity);
    const blockPhones = block.phones.map(normalizedPhone);
    const matchedIdentity = compactIdentities.find((value) => (
      accountIds.some((candidate) => value === candidate || value.includes(candidate))
      || handles.some((candidate) => value === candidate || value.includes(candidate))
      || names.includes(value)
      || value === normalizedIdentity(block.key)
    ));
    const matchedPhone = phones.find((value) => blockPhones.includes(value));
    if (matchedIdentity || matchedPhone) {
      return {
        key: block.key,
        reason: block.reason,
        matched_identity: matchedIdentity || '',
        matched_phone: matchedPhone || '',
      };
    }
  }
  return null;
}

function isPermanentlyBlockedSocialSource(source = {}) {
  return Boolean(blockedSocialSourceMatch(source));
}

async function loadPlatformAgentExcludedPhones(db) {
  const excluded = new Set();
  if (!db || typeof db.query !== 'function') return excluded;
  try {
    const result = await db.query(
      `SELECT DISTINCT RIGHT(REGEXP_REPLACE(v, '\\D', '', 'g'), 9) AS norm9
         FROM public.agents a
         CROSS JOIN LATERAL unnest(ARRAY[a.phone, a.whatsapp]) AS v
        WHERE ${PLATFORM_AGENT_FO_EXCLUSION_SQL}
          AND LENGTH(REGEXP_REPLACE(COALESCE(v, ''), '\\D', '', 'g')) >= 9`
    );
    for (const row of result?.rows || []) {
      const norm9 = normalizedPhone9(row.norm9);
      if (norm9) excluded.add(norm9);
    }
  } catch (error) {
    console.warn('[found-online-dedupe] failed to load platform agent excluded phones:', error?.message || error);
  }
  return excluded;
}

function platformAgentPhoneExclusionMatch(source = {}, excludedPhones = null) {
  if (!excludedPhones || typeof excludedPhones.has !== 'function' || excludedPhones.size === 0) {
    return null;
  }
  const phones9 = phone9Values(source);
  const matched9 = phones9.find((norm9) => excludedPhones.has(norm9));
  if (!matched9) return null;
  return {
    key: 'platform-agent-phone-exclusion',
    reason: PLATFORM_AGENT_DUPLICATE_REASON,
    matched_identity: '',
    matched_phone: matched9,
  };
}

async function hideFoundOnlineDuplicatesForPhones(db, phones = [], {
  reason = PLATFORM_AGENT_DUPLICATE_REASON,
} = {}) {
  if (!db || typeof db.query !== 'function') {
    return { hiddenProperties: 0, suspendedShortStays: 0, propertyIds: [], shortStayReferences: [] };
  }
  const norm9List = Array.from(new Set(
    (Array.isArray(phones) ? phones : [phones]).map(normalizedPhone9).filter(Boolean)
  ));
  if (norm9List.length === 0) {
    return { hiddenProperties: 0, suspendedShortStays: 0, propertyIds: [], shortStayReferences: [] };
  }
  const hiddenPropsRes = await db.query(
    `UPDATE public.properties
        SET status = 'hidden',
            moderation_reason = $2::text,
            extra_fields = COALESCE(extra_fields, '{}'::jsonb)
              || jsonb_build_object(
                   'found_online_hidden_reason', $2::text,
                   'found_online_hidden_at', NOW()::text,
                   'found_online_previous_status', status
                 ),
            updated_at = NOW()
      WHERE status IN ('approved', 'pending')
        AND (
          source = 'found_online_property_source_v1'
          OR extra_fields->>'found_online' = 'true'
        )
        AND (
          (LENGTH(REGEXP_REPLACE(COALESCE(lister_phone, ''), '\\D', '', 'g')) >= 9
            AND RIGHT(REGEXP_REPLACE(lister_phone, '\\D', '', 'g'), 9) = ANY($1::text[]))
          OR (LENGTH(REGEXP_REPLACE(COALESCE(extra_fields->>'contact_phone', ''), '\\D', '', 'g')) >= 9
            AND RIGHT(REGEXP_REPLACE(extra_fields->>'contact_phone', '\\D', '', 'g'), 9) = ANY($1::text[]))
          OR (LENGTH(REGEXP_REPLACE(COALESCE(extra_fields->>'contact_phone_alt', ''), '\\D', '', 'g')) >= 9
            AND RIGHT(REGEXP_REPLACE(extra_fields->>'contact_phone_alt', '\\D', '', 'g'), 9) = ANY($1::text[]))
          OR (LENGTH(REGEXP_REPLACE(COALESCE(extra_fields->>'public_contact_phone', ''), '\\D', '', 'g')) >= 9
            AND RIGHT(REGEXP_REPLACE(extra_fields->>'public_contact_phone', '\\D', '', 'g'), 9) = ANY($1::text[]))
          OR (LENGTH(REGEXP_REPLACE(COALESCE(extra_fields->>'harvest_caption_phone', ''), '\\D', '', 'g')) >= 9
            AND RIGHT(REGEXP_REPLACE(extra_fields->>'harvest_caption_phone', '\\D', '', 'g'), 9) = ANY($1::text[]))
          OR (LENGTH(REGEXP_REPLACE(COALESCE(extra_fields->>'poster_bio_phone', ''), '\\D', '', 'g')) >= 9
            AND RIGHT(REGEXP_REPLACE(extra_fields->>'poster_bio_phone', '\\D', '', 'g'), 9) = ANY($1::text[]))
        )
      RETURNING id::text AS id`,
    [norm9List, reason]
  );
  const suspendedStRes = await db.query(
    `UPDATE public.st_listing
        SET status = 'suspended',
            moderation_stage = 'suspended',
            moderation_notes = CASE
              WHEN COALESCE(moderation_notes, '') = '' THEN $2::text
              WHEN moderation_notes LIKE '%' || $2::text || '%' THEN moderation_notes
              ELSE moderation_notes || ' | ' || $2::text
            END,
            extra_fields = COALESCE(extra_fields, '{}'::jsonb)
              || jsonb_build_object(
                   'found_online_hidden_reason', $2::text,
                   'found_online_hidden_at', NOW()::text,
                   'found_online_previous_status', status
                 ),
            updated_at = NOW()
      WHERE source = 'imported'
        AND status IN ('approved', 'pending')
        AND (
          (LENGTH(REGEXP_REPLACE(COALESCE(host_phone, ''), '\\D', '', 'g')) >= 9
            AND RIGHT(REGEXP_REPLACE(host_phone, '\\D', '', 'g'), 9) = ANY($1::text[]))
          OR (LENGTH(REGEXP_REPLACE(COALESCE(host_whatsapp, ''), '\\D', '', 'g')) >= 9
            AND RIGHT(REGEXP_REPLACE(host_whatsapp, '\\D', '', 'g'), 9) = ANY($1::text[]))
        )
      RETURNING id::text AS id, reference`,
    [norm9List, reason]
  );
  const propertyIds = (hiddenPropsRes?.rows || []).map((r) => r.id);
  const shortStayReferences = (suspendedStRes?.rows || []).map((r) => r.reference);
  return {
    hiddenProperties: propertyIds.length,
    suspendedShortStays: shortStayReferences.length,
    propertyIds,
    shortStayReferences,
  };
}

module.exports = {
  DREAM_HOME_V8_BLOCK,
  PERMANENT_SOCIAL_SOURCE_BLOCKS,
  PLATFORM_AGENT_DUPLICATE_REASON,
  PLATFORM_AGENT_FO_EXCLUSION_SQL,
  blockedSocialSourceMatch,
  hideFoundOnlineDuplicatesForPhones,
  isPermanentlyBlockedSocialSource,
  loadPlatformAgentExcludedPhones,
  normalizedIdentity,
  normalizedPhone,
  normalizedPhone9,
  platformAgentPhoneExclusionMatch,
};
