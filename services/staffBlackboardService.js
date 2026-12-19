'use strict';

// Staff Notification Blackboard (Arthur, 19 Dec 2026):
// Lists active agents missing National IDs, clean real names, or social media
// profile links, with step-by-step update/share guidance and the Monday Calling
// Script for Zam & Ronald.

const { normalizeAgentDisplayName, isHandleLikeAgentName } = require('../utils/agentDisplayName');
const { normalizeSocialLinks, parseSocialLinksPatch, mergeAgentSocialFields } = require('../utils/agentSocialLinks');

const PUBLIC_BASE_URL = 'https://makaug.com';

const HOW_TO_STEPS = Object.freeze([
  {
    step: 1,
    title: 'Check what is missing on the blackboard',
    detail: 'Start from the top of the list (agents with the most live properties first). Look at the red/amber badges beside their name: Missing ID, Handle / messy name, or Missing socials.'
  },
  {
    step: 2,
    title: 'Call the agent using the Monday Calling Script',
    detail: 'Greet them warmly, confirm their real full name, ask them to send a clear photo of their National ID (or NIN) on the MakaUG WhatsApp (0780 863 394), and ask for their Facebook, TikTok, Instagram, X, YouTube, or website links.'
  },
  {
    step: 3,
    title: 'Update their details right here',
    detail: 'Click "Edit details" on their row to save their clean real name, National ID number (NIN), and social media links. To upload an ID photo they send on WhatsApp, open Agents & owners -> select the agent -> Upload ID.'
  },
  {
    step: 4,
    title: 'Share their MakaUG profile link with them',
    detail: 'Click "Copy profile link" on their row (or tap the Share button on their live MakaUG profile page) and send it to them if they have messaged us within the last 7 days — or read out makaug.com/brokers during the call so they can see their live profile and share it on their WhatsApp Status, Facebook, and TikTok.'
  }
]);

const MONDAY_CALLING_SCRIPT = Object.freeze({
  title: 'Monday Calling Script — Agent IDs, Real Names & Social Links',
  audience: 'For Zam & Ronald when calling agents listed on the Notification Blackboard',
  sections: [
    {
      heading: '1. Warm opening',
      text: 'Hello [Agent Name], this is [Caller Name] calling from MakaUG.com — thank you for listing your properties with us! Your properties are live on MakaUG right now and people are already viewing your profile.'
    },
    {
      heading: '2. Confirm their real full name & agency name',
      text: 'We are upgrading every agent profile on MakaUG so it looks personal and trustworthy to buyers and renters. Can I quickly confirm your full real name (and your agency name if you work under one) so your profile displays cleanly instead of a username?'
    },
    {
      heading: '3. Ask for their National ID for verification',
      text: 'To give buyers full confidence that you are a genuine agent, we are adding ID verification to active profiles. Could you please send a clear photo of your National ID — or your NIN — to our MakaUG WhatsApp on 0780 863 394? It stays strictly private with MakaUG and helps your profile earn buyer trust.'
    },
    {
      heading: '4. Ask for their social media links (for legitimacy)',
      text: 'We can also link your Facebook, TikTok, Instagram, YouTube, X, or website directly on your MakaUG profile page. Linking your real social pages shows clients you are a real person with real properties. Which social media pages do you post your properties on? You can drop the links on our WhatsApp 0780 863 394.'
    },
    {
      heading: '5. How to share their profile + content we are building for them',
      text: 'As we speak, our team in the background is actively building marketing content and videos using your listings so you can update and share them easily. Once you open your MakaUG profile link ([Profile Link]), just tap the Share button at the top to post your full property catalogue straight to your WhatsApp Status, Facebook, and TikTok.'
    },
    {
      heading: '6. Friendly close',
      text: 'Thank you so much [Agent Name]! As soon as you drop your ID photo and social links on 0780 863 394, I will update your profile today and you will see the changes live straight away. Have a great week!'
    }
  ],
  full_text: [
    'MONDAY CALLING SCRIPT — AGENT IDS, REAL NAMES & SOCIAL LINKS (MakaUG.com)',
    '',
    '1. WARM OPENING:',
    '"Hello [Agent Name], this is [Caller Name] calling from MakaUG.com — thank you for listing your properties with us! Your properties are live on MakaUG right now and people are already viewing your profile."',
    '',
    '2. REAL FULL NAME:',
    '"We are upgrading every agent profile on MakaUG so it looks personal and trustworthy to buyers and renters. Can I quickly confirm your full real name (and your agency name if you work under one) so your profile displays cleanly instead of a username?"',
    '',
    '3. NATIONAL ID FOR VERIFICATION:',
    '"To give buyers full confidence that you are a genuine agent, we are adding ID verification to active profiles. Could you please send a clear photo of your National ID — or your NIN — to our MakaUG WhatsApp on 0780 863 394? It stays strictly private with MakaUG and helps your profile earn buyer trust."',
    '',
    '4. SOCIAL MEDIA LINKS (LEGITIMACY):',
    '"We can also link your Facebook, TikTok, Instagram, YouTube, X, or website directly on your MakaUG profile page. Linking your real social pages shows clients you are a real person with real properties. Which social media pages do you post your properties on? You can drop the links on our WhatsApp 0780 863 394."',
    '',
    '5. HOW TO SHARE + CONTENT IN THE BACKGROUND:',
    '"As we speak, our team in the background is actively building marketing content and videos using your listings so you can update and share them easily. Once you open your MakaUG profile link ([Profile Link]), just tap the Share button at the top to post your full property catalogue straight to your WhatsApp Status, Facebook, and TikTok."',
    '',
    '6. FRIENDLY CLOSE:',
    '"Thank you so much [Agent Name]! As soon as you drop your ID photo and social links on 0780 863 394, I will update your profile today and you will see the changes live straight away. Have a great week!"'
  ].join('\n')
});

function buildAgentProfileUrl(row = {}) {
  const slugBase = normalizeAgentDisplayName(row.full_name || '', { verified: row.verified_badge === true })
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const id = String(row.id || '').trim();
  if (!id) return PUBLIC_BASE_URL + '/brokers';
  return slugBase ? PUBLIC_BASE_URL + '/agent/' + slugBase + '-' + id.slice(0, 8) : PUBLIC_BASE_URL + '/agent/' + id;
}

function classifyBlackboardAgent(row = {}) {
  const rawName = String(row.full_name || '').trim();
  const displayName = normalizeAgentDisplayName(rawName, { verified: row.verified_badge === true }) || rawName || 'Unnamed agent';
  const hasNin = Boolean(String(row.nin || '').trim()) || row.has_nin === true;
  const hasIdDoc = Boolean(String(row.identity_document_url || '').trim()) || row.has_id_doc === true;
  const missingId = !hasNin || !hasIdDoc;
  const missingRealName = isHandleLikeAgentName(rawName);
  const socials = normalizeSocialLinks({
    social_links: row.social_links,
    facebook_url: row.facebook_url,
    instagram_url: row.instagram_url,
    tiktok_url: row.tiktok_url,
    x_url: row.x_url,
    youtube_url: row.youtube_url,
    linkedin_url: row.linkedin_url,
    website_url: row.website_url
  });
  const socialCount = Object.keys(socials).length;
  const missingSocials = socialCount === 0;
  const missingAgentNumber = !String(row.makaug_agent_number || '').trim();

  const missing = [];
  if (missingId) {
    if (!hasNin && !hasIdDoc) missing.push('missing_id_both');
    else if (!hasIdDoc) missing.push('missing_id_photo');
    else missing.push('missing_nin');
  }
  if (missingRealName) missing.push('missing_real_name');
  if (missingSocials) missing.push('missing_socials');
  if (missingAgentNumber) missing.push('missing_agent_number');

  return {
    id: String(row.id || ''),
    makaug_agent_number: String(row.makaug_agent_number || '').trim() || null,
    full_name: rawName,
    display_name: displayName,
    company_name: String(row.company_name || '').trim() || null,
    live_listings: Number(row.live_listings || 0),
    has_nin: hasNin,
    has_id_doc: hasIdDoc,
    verified_badge: row.verified_badge === true,
    missing_id: missingId,
    missing_real_name: missingRealName,
    missing_socials: missingSocials,
    missing_agent_number: missingAgentNumber,
    missing,
    social_links: socials,
    social_count: socialCount,
    profile_url: buildAgentProfileUrl(row),
    created_at: row.created_at || null
  };
}

function buildBlackboardPayload(rows = [], { filter = 'all' } = {}) {
  const all = rows.map(classifyBlackboardAgent);
  const summary = {
    total_agents: all.length,
    missing_id_count: all.filter((a) => a.missing_id).length,
    missing_real_name_count: all.filter((a) => a.missing_real_name).length,
    missing_socials_count: all.filter((a) => a.missing_socials).length,
    needs_attention_count: all.filter((a) => a.missing.length > 0).length
  };

  const normalizedFilter = String(filter || 'all').toLowerCase();
  const filtered = all.filter((agent) => {
    if (normalizedFilter === 'missing_id') return agent.missing_id;
    if (normalizedFilter === 'missing_real_name') return agent.missing_real_name;
    if (normalizedFilter === 'missing_socials') return agent.missing_socials;
    return agent.missing.length > 0;
  });

  filtered.sort((a, b) => {
    if (b.live_listings !== a.live_listings) return b.live_listings - a.live_listings;
    if (b.missing.length !== a.missing.length) return b.missing.length - a.missing.length;
    return a.display_name.localeCompare(b.display_name);
  });

  return {
    generated_at: new Date().toISOString(),
    filter: normalizedFilter,
    summary,
    agents: filtered,
    how_to: HOW_TO_STEPS,
    monday_script: MONDAY_CALLING_SCRIPT
  };
}

async function getBlackboardData(db, { filter = 'all' } = {}) {
  const res = await db.query(
    "SELECT a.id, a.full_name, a.company_name, a.makaug_agent_number, a.verified_badge, a.created_at, " +
    "(COALESCE(TRIM(a.nin), '') <> '') AS has_nin, " +
    "(COALESCE(TRIM(a.identity_document_url), '') <> '') AS has_id_doc, " +
    "COALESCE(to_jsonb(a)->'social_links', '{}'::jsonb) AS social_links, " +
    "COUNT(p.id) FILTER (WHERE p.status = 'approved')::int AS live_listings " +
    "FROM agents a LEFT JOIN properties p ON p.agent_id = a.id " +
    "WHERE a.status = 'approved' AND a.removed_at IS NULL " +
    "AND COALESCE(a.full_name, '') NOT ILIKE '%QA TEST - DELETE%' " +
    "AND COALESCE(a.full_name, '') NOT ILIKE '%SOFT LAUNCH TEST - DELETE%' " +
    "GROUP BY a.id ORDER BY live_listings DESC, a.created_at DESC LIMIT 250"
  );
  return buildBlackboardPayload(res.rows || [], { filter });
}

async function updateBlackboardAgent(db, agentId, body = {}, { actor = 'staff' } = {}) {
  if (!/^[0-9a-f-]{36}$/i.test(String(agentId || ''))) {
    const err = new Error('Invalid agent id');
    err.status = 400;
    throw err;
  }
  const existing = await db.query(
    "SELECT id, full_name, company_name, nin, makaug_agent_number, verified_badge, " +
    "(COALESCE(TRIM(identity_document_url), '') <> '') AS has_id_doc, " +
    "COALESCE(to_jsonb(agents)->'social_links', '{}'::jsonb) AS social_links " +
    "FROM agents WHERE id = $1::uuid LIMIT 1",
    [agentId]
  );
  const current = existing.rows && existing.rows[0];
  if (!current) {
    const err = new Error('Agent not found');
    err.status = 404;
    throw err;
  }

  const fullName = String(body.full_name || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  const companyName = String(body.company_name || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  const nin = String(body.nin || body.national_id_number || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const socialPatch = parseSocialLinksPatch(body, current.social_links || {});
  if (socialPatch.invalid.length) {
    const err = new Error('Invalid social link URL for: ' + socialPatch.invalid.join(', '));
    err.status = 400;
    throw err;
  }

  const updated = await db.query(
    "UPDATE agents " +
    "SET full_name = COALESCE(NULLIF($2::text, ''), full_name), " +
    "company_name = COALESCE(NULLIF($3::text, ''), company_name), " +
    "nin = COALESCE(NULLIF($4::text, ''), nin), " +
    "social_links = CASE WHEN $5::boolean THEN $6::jsonb ELSE social_links END, " +
    "updated_at = NOW() " +
    "WHERE id = $1::uuid " +
    "RETURNING id, full_name, company_name, makaug_agent_number, verified_badge, created_at, " +
    "(COALESCE(TRIM(nin), '') <> '') AS has_nin, " +
    "(COALESCE(TRIM(identity_document_url), '') <> '') AS has_id_doc, " +
    "COALESCE(to_jsonb(agents)->'social_links', '{}'::jsonb) AS social_links",
    [agentId, fullName, companyName, nin, socialPatch.hasUpdate, JSON.stringify(socialPatch.links)]
  );
  const row = updated.rows[0];
  return {
    ...classifyBlackboardAgent(row),
    ...mergeAgentSocialFields(row),
    updated_by: actor
  };
}

module.exports = {
  HOW_TO_STEPS,
  MONDAY_CALLING_SCRIPT,
  classifyBlackboardAgent,
  buildBlackboardPayload,
  getBlackboardData,
  updateBlackboardAgent
};
