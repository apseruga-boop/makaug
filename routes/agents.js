const { recordContactEvent, eventFromRequest } = require('../services/contactEventService');
const { toPrivateIdentityRef } = require('../services/agentIdentityStorageService');
const { countableListingViewSql, isLikelyBotRequest } = require('../services/analyticsEventFilter');
// Real views only: not our team's, not robots' (29 Dec 2026).
const COUNTABLE_EVENT = countableListingViewSql('analytics_events');
const express = require('express');
const { cleanListingTitle, buildThirdPartyPublicTitle, isFoundOnlinePublicRow } = require('../services/publicListingCopy');
const jwt = require('jsonwebtoken');

const db = require('../config/database');
const { asArray, cleanText, isValidEmail, isValidPhone } = require('../middleware/validation');
const { createLeadFormLimiter, leadHoneypot } = require('../middleware/leadGuard');
const { createLead } = require('../services/leadService');
const { logNotification } = require('../services/notificationLogService');
const { loadAgentPublicSummary, loadAgentCardBios } = require('../services/agentPublicProfileService');
const { inferProfilePhotoKind } = require('../services/agentProfileImageService');
const { carryAgentNameToGreeting, carryAgentNameToListings } = require('../services/agentNameOnListings');
const { ensurePostVerificationRecords } = require('../services/authFlowService');
const {
  DIRECT_AGENT_PROFILE_MARKER,
  agentIdOnFileSql,
  addPublicWebAgentDirectoryFilters,
  addPublicAgentLaunchTestFilter,
  publicAgentProfileVisible,
  verifiedByMakaugSql
} = require('../services/publicAgentEligibilityService');
const { basicAgentProfileVisible } = require('../services/agentBasicProfile');
const { grantVerifiedTickIfComplete } = require('../services/agentVerifiedTickService');
const {
  approvedAgentListingsCountSql,
  publishedOffPlanProjectsCountSql,
  approvedListingPriceRange,
  listApprovedAgentListingPage
} = require('../services/agentListingCount');
const { shortPathForAgent } = require('../services/agentShortLink');
const { normalizeEmail, normalizeUgPhone } = require('../utils/adminOtpOverride');
const { canonicalUgPhone, findAgentByNormalisedPhone, duplicatePhoneBody, takenFromDbError } = require('../services/agentPhoneService');
const { parsePagination, toPagination } = require('../utils/pagination');
const { getAgentFacingReport, getReportById, listAgentReportWeeks, siteUrl } = require('../services/agentWeeklyReportService');
const { renderReportCardPng, renderAgentShareCardPng, reportCardUrl, verifyCardToken } = require('../services/agentReportCardService');
const { ensureReportVideo, ensureWelcomeVideo, ensureGoodbyeVideo, reportVideoUrl, isVideoRenderingAvailable } = require('../services/agentReportVideoService');
const { agentProfileUrl, buildWelcomePack, countAgentListings } = require('../services/agentWelcomeService');
const { publicAgentPayload, publicAgentListingPayload } = require('../utils/publicListingPayload');
const { parseSocialLinksPatch, mergeAgentSocialFields } = require('../utils/agentSocialLinks');
const {
  availabilityView,
  buildDaysAndSlots,
  createAgentBooking,
  loadResponseTimeLabel,
  mergeSchedule
} = require('../services/agentBookingService');
const { createBookingRequest } = require('../services/shortTermBookingService');

const router = express.Router();
const KNOWN_AGENT_SOCIAL_LINKS = [
  {
    licence: 'CARNELIAN-YOUTUBE-20260519',
    email: 'carnelianproperties4@gmail.com',
    youtube: 'https://www.youtube.com/@CarnelianPropertiesuganda',
    tiktok: 'https://www.tiktok.com/@carnelian.propert',
    website: 'https://www.youtube.com/@CarnelianPropertiesuganda',
  },
  {
    licence: 'SOCIAL-REALTOR-MAHAD-20260520',
    name: 'realtor mahad',
    tiktok: 'https://www.tiktok.com/@realtor_mahad',
    website: 'https://www.youtube.com/@realtormahad',
  },
  {
    licence: 'SOCIAL-ROBS-PROPERTIES-TRAVELS-20260524',
    tiktok: 'https://www.tiktok.com/@robpropertiestravel',
  },
  {
    licence: 'SOCIAL-KNIGHT-FRANK-UGANDA-20260524',
    tiktok: 'https://www.tiktok.com/@knightfrankuganda',
    facebook: 'https://www.facebook.com/372685259596951',
    x: 'https://x.com/knightfrankug',
    website: 'https://www.knightfrank.ug/',
  },
  { licence: 'SOCIAL-BROLL-UGANDA-X-20260524', x: 'https://x.com/BrollUganda', website: 'https://broll.ug/' },
  { licence: 'SOCIAL-CHRIS-PROPERTY-UGANDA-X-20260524', x: 'https://x.com/chrispropertyug', website: 'https://chrispropertyuganda.com/' },
  { licence: 'SOCIAL-ECOLAND-PROPERTY-SERVICES-X-20260524', x: 'https://x.com/ecolandproperty', website: 'https://www.ecolandproperty.com/' },
  { licence: 'SOCIAL-BIGWAYS-UG-X-20260524', x: 'https://x.com/Bigways_UG', website: 'https://bigways.co.ug/' },
  { licence: 'SOCIAL-KHP-ESTATES-20260524', facebook: 'https://www.facebook.com/109087123897182', website: 'https://khpestates.com/' },
  { licence: 'SOCIAL-NAS-REALTORS-20260524', facebook: 'https://www.facebook.com/Nasrealtors/' },
  { licence: 'SOCIAL-DELTA-REAL-ESTATES-UGANDA-20260524', facebook: 'https://www.facebook.com/Deltarealestatesuganda/' },
  { licence: 'SOCIAL-ROYALE-PROPERTY-CONSULTANTS-20260524', facebook: 'https://www.facebook.com/Royalepropertiesuganda/' },
  { licence: 'SOCIAL-ANOMA-GROUP-20260524', facebook: 'https://www.facebook.com/anomagroupltd', website: 'https://www.anomaproperties.com/' },
  { licence: 'SOCIAL-CINAM-INVESTMENTS-20260524', facebook: 'https://www.facebook.com/CinamInvestments/' },
  { licence: 'SOCIAL-HONEST-ESTATE-DEVELOPERS-20260524', facebook: 'https://www.facebook.com/174491755991678/', website: 'https://www.honestestatedevelopers.com' },
  { licence: 'SOCIAL-PRIME-HOUSING-ESTATES-20260524', facebook: 'https://www.facebook.com/primehousingestates', website: 'https://primeestates.co.ug' },
  { licence: 'SOCIAL-JAKANA-HEIGHTS-20260524', facebook: 'https://www.facebook.com/286687085651624/' },
  { licence: 'SOCIAL-PROPERTY-SERVICES-LIMITED-20260524', facebook: 'https://www.facebook.com/164016330337117/', website: 'https://www.propertyservicesltd.com' },
  { licence: 'SOCIAL-KAMERUKA-PROPERTIES-20260524', facebook: 'https://www.facebook.com/327009134464566/', website: 'https://www.kameruka.com' },
  { licence: 'SOCIAL-KINGMAKER-PROPERTIES-UGANDA-20260524', facebook: 'https://www.facebook.com/KingMakerPropertiesUganda/', website: 'https://www.kingmakerproperties.co.ug/' },
];
function sqlLiteral(value = '') {
  return String(value).replace(/'/g, "''");
}

function knownAgentMatch(alias, link) {
  const checks = [];
  if (link.licence) checks.push(`COALESCE(${alias}.licence_number, '') = '${sqlLiteral(link.licence)}'`);
  if (link.email) checks.push(`LOWER(COALESCE(${alias}.email, '')) = '${sqlLiteral(link.email.toLowerCase())}'`);
  if (link.name) {
    checks.push(`LOWER(COALESCE(${alias}.full_name, '')) = '${sqlLiteral(link.name.toLowerCase())}'`);
    checks.push(`LOWER(COALESCE(${alias}.company_name, '')) = '${sqlLiteral(link.name.toLowerCase())}'`);
  }
  return checks.length ? `(${checks.join(' OR ')})` : 'FALSE';
}

function knownAgentSocialCase(alias, field, columnAlias) {
  const clauses = KNOWN_AGENT_SOCIAL_LINKS
    .filter((link) => link[field])
    .map((link) => `WHEN ${knownAgentMatch(alias, link)} THEN '${sqlLiteral(link[field])}'`)
    .join('\n          ');
  return `CASE
          ${clauses}
          ELSE NULL
        END AS ${columnAlias}`;
}

function knownAgentSocialSelect(alias = 'a') {
  const safeAlias = alias === 'a' ? 'a' : alias;
  return `
        COALESCE(to_jsonb(${safeAlias})->'social_links', '{}'::jsonb) AS social_links,
        ${knownAgentSocialCase(safeAlias, 'youtube', 'youtube_url')},
        ${knownAgentSocialCase(safeAlias, 'tiktok', 'tiktok_url')},
        ${knownAgentSocialCase(safeAlias, 'facebook', 'facebook_url')},
        ${knownAgentSocialCase(safeAlias, 'x', 'x_url')},
        ${knownAgentSocialCase(safeAlias, 'website', 'website_url')}`;
}

function verifyListingSubmitToken(token) {
  const secret = process.env.LISTING_OTP_JWT_SECRET
    || process.env.JWT_SECRET
    || (process.env.NODE_ENV === 'production' ? '' : 'dev-listing-otp-secret');
  if (!secret) return { ok: false, error: 'missing_jwt_secret' };

  try {
    const decoded = jwt.verify(token, secret);
    const channel = String(decoded?.channel || 'phone').toLowerCase() === 'email' ? 'email' : 'phone';
    const identifier = channel === 'email'
      ? normalizeEmail(decoded?.email || decoded?.identifier)
      : normalizeUgPhone(decoded?.phone || decoded?.identifier);

    if (decoded?.purpose !== 'listing_submit' || !identifier) {
      return { ok: false, error: 'invalid_purpose' };
    }

    return { ok: true, channel, identifier };
  } catch (error) {
    return { ok: false, error: 'invalid_or_expired' };
  }
}

function parseCsvList(value) {
  if (Array.isArray(value)) {
    return value.map((x) => cleanText(x)).filter(Boolean);
  }
  return String(value || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

function parseBooleanLike(value, fallback = false) {
  if (typeof value === 'boolean') return value;
  const text = cleanText(value).toLowerCase();
  if (!text) return fallback;
  if (['1', 'true', 'yes', 'y', 'on'].includes(text)) return true;
  if (['0', 'false', 'no', 'n', 'off'].includes(text)) return false;
  return fallback;
}

function cleanBrokerUpload(value, fallbackName = 'broker document') {
  if (!value || typeof value !== 'object') return null;
  const name = cleanText(value.name || fallbackName).slice(0, 160) || fallbackName;
  const type = cleanText(value.type || value.mime || 'application/octet-stream').slice(0, 120);
  const size = Number(value.size || 0) || 0;
  const dataUrl = String(value.data_url || value.dataUrl || '').trim();
  const url = cleanText(value.url || value.href || '').slice(0, 2000);
  if (size > 5 * 1024 * 1024) {
    const err = new Error(`${fallbackName} is too large. Upload must be 5MB or smaller.`);
    err.status = 400;
    throw err;
  }
  const allowedDataUrl = dataUrl.startsWith('data:image/');
  const allowedUrl = /^https?:\/\//i.test(url);
  if (!allowedDataUrl && !allowedUrl) return null;
  return {
    name,
    type,
    size,
    data_url: allowedDataUrl ? dataUrl : undefined,
    url: allowedUrl ? url : undefined,
    uploaded_at: new Date().toISOString()
  };
}

function getBearerToken(req) {
  const authHeader = req.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) return authHeader.slice(7).trim();
  const cookieHeader = req.get('cookie') || '';
  const match = cookieHeader.match(/(?:^|;\s*)makaug_auth_token=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

async function getAuthenticatedUser(req) {
  const token = getBearerToken(req);
  if (!token || !process.env.JWT_SECRET) return null;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const result = await db.query(
      `SELECT id, first_name, last_name, phone, email, role, status, preferred_language, profile_data
       FROM users
       WHERE id = $1
       LIMIT 1`,
      [decoded.sub]
    );
    return result.rows[0] || null;
  } catch (_) {
    return null;
  }
}

function phoneDigits(value = '') {
  return cleanText(value).replace(/\D+/g, '');
}

async function fetchBrokerAgentForUser(user) {
  if (!user?.id) return null;
  const email = normalizeEmail(user.email || '');
  const digits = phoneDigits(user.phone || '');
  const result = await db.query(
    `SELECT
      a.id,
      a.makaug_agent_number,
      a.full_name,
      a.company_name,
      a.phone,
      a.whatsapp,
      a.email,
      a.licence_number,
      a.registration_status,
      a.listing_limit,
      a.user_id,
      a.nin,
      a.id_expiry_date,
      a.area_certificate_url,
      a.districts_covered,
      a.specializations,
      a.experience_years,
      a.identity_document_name,
      a.identity_document_url,
      a.identity_document_type,
      a.identity_document_uploaded_at,
      a.profile_photo_url,
      a.bio,
      a.verification_reason,
      a.privacy_consent_accepted,
      a.privacy_consent_at,
      a.data_retention_notice_accepted,
      a.data_retention_notice_at,
      a.approved_at,
      a.contact_phone_verified_at,
      a.agent_application_channel,
      a.featured_homepage,
      a.featured_at,
      a.rating,
      a.sales_count,
      a.status,
      a.created_at,
      a.updated_at,
      ${knownAgentSocialSelect('a')},
      COALESCE(p.active_listings, 0) AS listings_count,
      COALESCE(lp.pending_listings, 0) AS pending_listings_count,
      COALESCE(li.lead_enquiries, 0) AS lead_enquiries
     FROM agents a
     LEFT JOIN LATERAL (
       SELECT COUNT(*)::int AS active_listings
       FROM properties p
       WHERE (p.agent_id = a.id OR COALESCE(p.extra_fields, '{}'::jsonb)->>'broker_agent_id' = a.id::text)
         AND p.status = 'approved'
     ) p ON true
     LEFT JOIN LATERAL (
       SELECT COUNT(*)::int AS pending_listings
       FROM properties p
       WHERE (p.agent_id = a.id OR COALESCE(p.extra_fields, '{}'::jsonb)->>'broker_agent_id' = a.id::text)
         AND p.status = 'pending'
     ) lp ON true
     LEFT JOIN LATERAL (
       -- One per person per listing (repeat clicks are one lead), no test leads.
       SELECT COUNT(l.*)::int AS lead_enquiries
       FROM properties p
       JOIN leads l ON l.listing_id = p.id
       WHERE (p.agent_id = a.id OR COALESCE(p.extra_fields, '{}'::jsonb)->>'broker_agent_id' = a.id::text)
         AND l.is_test = FALSE
         AND l.lead_type IN ('enquiry', 'viewing', 'callback')
     ) li ON true
     WHERE a.user_id = $1
        OR ($2::text <> '' AND LOWER(COALESCE(a.email, '')) = LOWER($2))
        OR ($3::text <> '' AND regexp_replace(COALESCE(a.phone, ''), '\\D', '', 'g') = $3)
        OR ($3::text <> '' AND regexp_replace(COALESCE(a.whatsapp, ''), '\\D', '', 'g') = $3)
     ORDER BY a.user_id = $1 DESC, a.updated_at DESC
     LIMIT 1`,
    [user.id, email, digits]
  );
  return result.rows[0] || null;
}

/**
 * The agent's real leads: who asked, about which listing, how, and when.
 * One row per person per listing (repeats are counted, not duplicated).
 */
async function fetchBrokerLeads(agent, limit = 100) {
  if (!agent?.id) return [];
  const result = await db.query(
    `SELECT l.id, l.created_at, l.lead_type, l.channel, l.source, l.message, l.lead_status,
            l.handoff_status, l.repeat_count, l.last_repeat_at,
            p.id AS listing_id, p.title AS listing_title, p.inquiry_reference AS listing_reference,
            -- Only what the person gave for THIS listing (a form, viewing,
            -- callback or WhatsApp enquiry) — never details merged from other
            -- enquiries, and nothing for a bare button click.
            NULLIF(l.metadata->'submitted_contact'->>'name', '') AS contact_name,
            NULLIF(l.metadata->'submitted_contact'->>'phone', '') AS contact_phone,
            NULLIF(l.metadata->'submitted_contact'->>'email', '') AS contact_email
       FROM leads l
       JOIN properties p ON p.id = l.listing_id
      WHERE (p.agent_id::text = $1::text OR COALESCE(p.extra_fields, '{}'::jsonb)->>'broker_agent_id' = $1::text)
        AND l.is_test = FALSE
        AND l.lead_type IN ('enquiry', 'viewing', 'callback')
      ORDER BY COALESCE(l.last_repeat_at, l.created_at) DESC
      LIMIT $2`,
    [agent.id, Math.min(Math.max(Number(limit) || 100, 1), 500)]
  ).catch(() => ({ rows: [] }));
  return result.rows;
}

async function fetchBrokerListings({ agent, user }) {
  if (!agent?.id) return [];
  const result = await db.query(
    `SELECT p.id, p.title, p.listing_type, p.district, p.area, p.price, p.price_period, p.status, p.created_at, p.updated_at,
            p.inquiry_reference, p.lister_email, p.lister_phone, p.agent_id, p.listed_via, p.source, p.extra_fields,
            img.url AS primary_image_url,
            COALESCE(i.inquiry_count, 0) AS inquiry_count
     FROM properties p
     LEFT JOIN LATERAL (
       SELECT COUNT(*)::int AS inquiry_count
       FROM leads l
       WHERE l.listing_id = p.id
         AND l.is_test = FALSE
         AND l.lead_type IN ('enquiry', 'viewing', 'callback')
     ) i ON true
     LEFT JOIN LATERAL (
       SELECT pi.url
       FROM property_images pi
       WHERE pi.property_id = p.id
       ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.created_at ASC
       LIMIT 1
     ) img ON true
     WHERE NULLIF(BTRIM($1::text), '') IS NOT NULL
       AND (
         p.agent_id::text = $1::text
         OR COALESCE(p.extra_fields, '{}'::jsonb)->>'broker_agent_id' = $1::text
       )
     ORDER BY p.created_at DESC
     LIMIT 100`,
    [agent.id]
  );
  return result.rows;
}

// Public (signed) PNG of a weekly report card, fetched by WhatsApp when the
// report is sent. The HMAC token in the URL is the only way in.
router.get('/report-card/:id.png', async (req, res, next) => {
  try {
    const id = cleanText(req.params.id);
    if (!/^[0-9a-f-]{36}$/i.test(id) || !verifyCardToken(id, cleanText(req.query.v || ''), cleanText(req.query.t || ''))) {
      return res.status(404).json({ ok: false, error: 'Not found' });
    }
    const report = await getReportById(id);
    if (!report) return res.status(404).json({ ok: false, error: 'Not found' });
    const png = await renderReportCardPng(report);
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'private, max-age=300');
    res.set('X-Robots-Tag', 'noindex');
    return res.send(png);
  } catch (error) {
    return next(error);
  }
});

// Public (signed) MP4 recap of a weekly report, fetched by WhatsApp on send.
router.get('/report-video/:id.mp4', async (req, res, next) => {
  try {
    const id = cleanText(req.params.id);
    const version = cleanText(req.query.v || '');
    if (!/^[0-9a-f-]{36}$/i.test(id) || !verifyCardToken(`${id}:video`, version, cleanText(req.query.t || ''))) {
      return res.status(404).json({ ok: false, error: 'Not found' });
    }
    const report = await getReportById(id);
    if (!report) return res.status(404).json({ ok: false, error: 'Not found' });
    const file = await ensureReportVideo(report, version);
    res.set('Cache-Control', 'private, max-age=300');
    res.set('X-Robots-Tag', 'noindex');
    // Already rendered and kept in storage: send people there, no render here.
    if (/^https?:\/\//i.test(String(file))) return res.redirect(302, file);
    return res.sendFile(file, { headers: { 'Content-Type': 'video/mp4' } });
  } catch (error) {
    return next(error);
  }
});

// Public (signed) share card: the agent's own poster for WhatsApp status.
router.get('/share-card/:id.png', async (req, res, next) => {
  try {
    const id = cleanText(req.params.id);
    if (!/^[0-9a-f-]{36}$/i.test(id) || !verifyCardToken(`${id}:share`, cleanText(req.query.v || ''), cleanText(req.query.t || ''))) {
      return res.status(404).json({ ok: false, error: 'Not found' });
    }
    const pack = await buildWelcomePack(id);
    const png = await renderAgentShareCardPng({
      agent: pack.agent,
      listings: pack.listings,
      profileUrl: agentProfileUrl(pack.agent)
    });
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'private, max-age=600');
    res.set('X-Robots-Tag', 'noindex');
    return res.send(png);
  } catch (error) {
    return next(error);
  }
});

// Public (signed) welcome film for a new agent, fetched by WhatsApp on send.
router.get('/welcome-video/:id.mp4', async (req, res, next) => {
  try {
    const id = cleanText(req.params.id);
    const version = cleanText(req.query.v || '');
    if (!/^[0-9a-f-]{36}$/i.test(id) || !verifyCardToken(`${id}:welcome`, version, cleanText(req.query.t || ''))) {
      return res.status(404).json({ ok: false, error: 'Not found' });
    }
    const pack = await buildWelcomePack(id);
    const file = await ensureWelcomeVideo(pack, version);
    res.set('Cache-Control', 'private, max-age=600');
    res.set('X-Robots-Tag', 'noindex');
    // Already rendered and kept in storage: send people there, no render here.
    if (/^https?:\/\//i.test(String(file))) return res.redirect(302, file);
    return res.sendFile(file, { headers: { 'Content-Type': 'video/mp4' } });
  } catch (error) {
    return next(error);
  }
});

// The goodbye film sent to an agent who cancelled. It is made from what was
// kept at removal (first name and their properties' numbers — no personal
// details), so it still plays after their details are deleted. A version that
// starts with "p" is the staff preview, made from today's numbers.
router.get('/goodbye-video/:id.mp4', async (req, res, next) => {
  try {
    const id = cleanText(req.params.id);
    const version = cleanText(req.query.v || '');
    if (!/^[0-9a-f-]{36}$/i.test(id) || !version || !verifyCardToken(`${id}:goodbye`, version, cleanText(req.query.t || ''))) {
      return res.status(404).json({ ok: false, error: 'Not found' });
    }
    const goodbye = require('../services/agentGoodbyeService');
    const row = (await db.query('SELECT removal_snapshot FROM agents WHERE id = $1', [id])).rows[0];
    if (!row) return res.status(404).json({ ok: false, error: 'Not found' });
    const kept = row.removal_snapshot?.goodbye;
    const payload = !/^p/i.test(version) && kept?.agent ? kept : await goodbye.buildGoodbyePayload(id);
    let file;
    try {
      file = await ensureGoodbyeVideo(payload, version);
    } catch (error) {
      // The server refuses to make films while its memory is high.
      if (error.code === 'VIDEO_MEMORY_GUARD') {
        res.set('Retry-After', '300');
        return res.status(503).type('text/plain').send('The server is busy, so the film could not be made just now. Try again in a few minutes.');
      }
      throw error;
    }
    res.set('Cache-Control', 'private, max-age=600');
    res.set('X-Robots-Tag', 'noindex');
    if (/^https?:\/\//i.test(String(file))) return res.redirect(302, file);
    return res.sendFile(file, { headers: { 'Content-Type': 'video/mp4' } });
  } catch (error) {
    return next(error);
  }
});

router.get('/me/weekly-report', async (req, res, next) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ ok: false, error: 'Sign in required' });
    if (user.role !== 'agent_broker') return res.status(403).json({ ok: false, error: 'Broker account required' });
    const agent = await fetchBrokerAgentForUser(user);
    if (!agent) return res.status(404).json({ ok: false, error: 'No broker profile is linked to this account yet' });
    const weekStart = cleanText(req.query.week_start || '');
    const [report, weeks] = await Promise.all([
      getAgentFacingReport(agent, weekStart),
      listAgentReportWeeks(agent.id)
    ]);
    const cardUrl = report?.id && ['approved', 'sent'].includes(report.status) ? reportCardUrl(report, siteUrl()) : '';
    const videoUrl = cardUrl && isVideoRenderingAvailable() ? reportVideoUrl(report, siteUrl()) : '';
    return res.json({ ok: true, data: { report, weeks, agent_number: agent.makaug_agent_number || null, card_url: cardUrl || null, video_url: videoUrl || null } });
  } catch (error) {
    return next(error);
  }
});

router.get('/me', async (req, res, next) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ ok: false, error: 'Sign in required' });
    if (user.role !== 'agent_broker') return res.status(403).json({ ok: false, error: 'Broker account required' });

    let agent = await fetchBrokerAgentForUser(user);
    if (!agent) {
      await ensurePostVerificationRecords(db, user);
      agent = await fetchBrokerAgentForUser(user);
    }

    const listings = await fetchBrokerListings({ agent, user });
    const linkedListingIds = listings.map((item) => item.id);
    const saveCountResult = linkedListingIds.length
      ? await db.query(
          `SELECT COUNT(*)::int AS total
           FROM saved_properties
           WHERE property_id = ANY($1::uuid[])`,
          [linkedListingIds]
        ).catch(() => ({ rows: [{ total: 0 }] }))
      : { rows: [{ total: 0 }] };

    const leads = await fetchBrokerLeads(agent);

    const dbListingViews = listings.reduce((sum, item) => sum + Number(item.views_count || 0), 0);
    const dbListingEngagements = listings.reduce((sum, item) => sum + Number(item.engagement_count || 0), 0);
    const dbProfileViews = Number(agent?.profile_views_count || 0);
    const dbProfileEngagements = Number(agent?.engagement_count || 0);

    const analyticsMetricsResult = agent?.id
      ? await db.query(
          `SELECT
             COUNT(*) FILTER (
               WHERE event_name IN ('property_view', 'property_open')
                 AND ($1::text[] IS NOT NULL AND payload->>'property_id' = ANY($1::text[]))
                 AND ${COUNTABLE_EVENT}
             )::int AS event_listing_views,
             COUNT(*) FILTER (
               WHERE event_name IN ('property_engagement', 'property_open')
                 AND ($1::text[] IS NOT NULL AND payload->>'property_id' = ANY($1::text[]))
             )::int AS event_listing_engagements,
             COUNT(*) FILTER (
               WHERE event_name IN ('broker_profile_view', 'broker_profile_open')
                 AND COALESCE(payload->>'agent_id', payload->>'broker_id') = $2::text
                 AND ${COUNTABLE_EVENT}
             )::int AS event_profile_views,
             COUNT(*) FILTER (
               WHERE event_name IN ('broker_engagement', 'broker_profile_open')
                 AND COALESCE(payload->>'agent_id', payload->>'broker_id') = $2::text
             )::int AS event_profile_engagements
           FROM analytics_events`,
          [linkedListingIds.map(String), String(agent.id)]
        ).catch(() => ({ rows: [{}] }))
      : { rows: [{}] };
    const analyticsMetrics = analyticsMetricsResult.rows[0] || {};
    const totalListingViews = Math.max(dbListingViews, Number(analyticsMetrics.event_listing_views || 0));
    const totalListingEngagements = Math.max(dbListingEngagements, Number(analyticsMetrics.event_listing_engagements || 0));
    const totalProfileViews = Math.max(dbProfileViews, Number(analyticsMetrics.event_profile_views || 0));
    const totalProfileEngagements = Math.max(dbProfileEngagements, Number(analyticsMetrics.event_profile_engagements || 0));

    return res.json({
      ok: true,
      data: {
        user,
        agent,
        listings,
        leads,
        stats: {
          active_listings: listings.filter((item) => item.status === 'approved').length,
          pending_listings: listings.filter((item) => item.status === 'pending').length,
          listing_saves: Number(saveCountResult.rows[0]?.total || 0),
          lead_enquiries: listings.reduce((sum, item) => sum + Number(item.inquiry_count || 0), 0),
          listing_views: totalListingViews,
          profile_views: totalProfileViews,
          listing_engagements: totalListingEngagements,
          profile_engagements: totalProfileEngagements
        },
        capabilities: {
          can_skip_listing_otp: true,
          can_skip_listing_identity_upload: Boolean(
            agent?.identity_document_url && (agent?.phone || agent?.whatsapp)
          ),
          listings_require_admin_approval: true,
          can_boost_properties: true
        }
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.patch('/me', async (req, res, next) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ ok: false, error: 'Sign in required' });
    if (user.role !== 'agent_broker') return res.status(403).json({ ok: false, error: 'Broker account required' });

    let agent = await fetchBrokerAgentForUser(user);
    if (!agent) {
      await ensurePostVerificationRecords(db, user);
      agent = await fetchBrokerAgentForUser(user);
    }
    if (!agent?.id) return res.status(404).json({ ok: false, error: 'Broker profile not found' });

    const body = req.body || {};
    const fullName = cleanText(body.full_name).slice(0, 160);
    const companyName = cleanText(body.company_name).slice(0, 160);
    const bio = cleanText(body.bio).slice(0, 1000);
    const whatsapp = normalizeUgPhone(body.whatsapp || body.phone || '');
    const profilePhotoUrl = String(body.profile_photo_url || '').trim();
    const districtsCovered = parseCsvList(body.districts_covered || body.areas);
    const specializations = parseCsvList(body.specializations);

    if (whatsapp && !isValidPhone(whatsapp)) return res.status(400).json({ ok: false, error: 'whatsapp is invalid' });
    if (profilePhotoUrl && !(/^data:image\//i.test(profilePhotoUrl) || /^https?:\/\//i.test(profilePhotoUrl))) {
      return res.status(400).json({ ok: false, error: 'profile_photo_url must be an image data URL or remote image URL' });
    }

    const socialPatch = parseSocialLinksPatch(body, agent.social_links || {});
    if (socialPatch.invalid.length) {
      return res.status(400).json({ ok: false, error: `Invalid social link URL for: ${socialPatch.invalid.join(', ')}` });
    }

    const updated = await db.query(
      `UPDATE agents
       SET full_name = COALESCE(NULLIF($1, ''), full_name),
           company_name = COALESCE(NULLIF($2, ''), company_name),
           bio = COALESCE(NULLIF($3, ''), bio),
           whatsapp = COALESCE(NULLIF($4, ''), whatsapp),
           phone = COALESCE(NULLIF($4, ''), phone),
           profile_photo_url = COALESCE(NULLIF($5, ''), profile_photo_url),
           districts_covered = CASE WHEN cardinality($6::text[]) > 0 THEN $6::text[] ELSE districts_covered END,
           specializations = CASE WHEN cardinality($7::text[]) > 0 THEN $7::text[] ELSE specializations END,
           social_links = CASE WHEN $9::boolean THEN $10::jsonb ELSE social_links END,
           updated_at = NOW()
       WHERE id = $8
       RETURNING *`,
      [
        fullName,
        companyName,
        bio,
        whatsapp,
        profilePhotoUrl.slice(0, 5 * 1024 * 1024),
        districtsCovered,
        specializations,
        agent.id,
        socialPatch.hasUpdate,
        JSON.stringify(socialPatch.links)
      ]
    );
    // Their listings carry the name too (30 Dec 2026).
    if (fullName && fullName !== agent.full_name) {
      await carryAgentNameToListings({ agentId: agent.id, from: agent.full_name, to: fullName });
      await carryAgentNameToGreeting({ agentId: agent.id, from: agent.full_name, to: fullName });
    }

    await db.query(
      `UPDATE users
       SET profile_data = COALESCE(profile_data, '{}'::jsonb) || $2::jsonb,
           updated_at = NOW()
       WHERE id = $1`,
      [user.id, JSON.stringify({
        broker_agent_id: agent.id,
        agent_company: companyName || agent.company_name || '',
        agent_districts: districtsCovered.length ? districtsCovered.join(', ') : (agent.districts_covered || []).join(', '),
        agent_specialities: specializations.length ? specializations.join(', ') : (agent.specializations || []).join(', '),
        broker_profile_photo_url: profilePhotoUrl || agent.profile_photo_url || '',
        broker_bio: bio || agent.bio || ''
      })]
    );

    return res.json({ ok: true, data: { ...updated.rows[0], ...mergeAgentSocialFields(updated.rows[0]) } });
  } catch (error) {
    return next(error);
  }
});

router.post('/me/verification', async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ ok: false, error: 'Sign in required' });
    if (user.role !== 'agent_broker') return res.status(403).json({ ok: false, error: 'Broker account required' });

    const agent = await fetchBrokerAgentForUser(user);
    if (!agent?.id) return res.status(404).json({ ok: false, error: 'Broker profile not found' });

    const body = req.body || {};
    const phone = normalizeUgPhone(body.phone || body.whatsapp);
    const nin = cleanText(body.nin || body.national_id_number).slice(0, 80);
    const identityDocument = cleanBrokerUpload(body.identity_document || body.national_id_document, 'National ID photo');
    // Kept in private storage, not as base64 in the database.
    if (identityDocument?.data_url) identityDocument.data_url = await toPrivateIdentityRef(identityDocument.data_url, { keyPrefix: 'brokers/identity' });
    const privacyConsentAccepted = parseBooleanLike(body.privacy_consent_accepted, false);
    const retentionNoticeAccepted = parseBooleanLike(body.data_retention_notice_accepted, false);
    const errors = [];

    if (!phone || !isValidPhone(phone)) errors.push('A valid Uganda phone is required');
    if (!nin) errors.push('National ID number is required');
    if (!identityDocument || !String(identityDocument.type || '').toLowerCase().startsWith('image/')) {
      errors.push('A clear National ID photo is required; PDFs are not accepted');
    }
    if (!privacyConsentAccepted) errors.push('Privacy consent is required');
    if (!retentionNoticeAccepted) errors.push('Data-retention notice acceptance is required');
    if (errors.length) {
      return res.status(400).json({ ok: false, error: 'Broker verification validation failed', details: errors });
    }

    await client.query('BEGIN');
    const updatedAgent = await client.query(
      `UPDATE agents
       SET phone = $2,
           whatsapp = $2,
           nin = $3,
           identity_document_name = $4,
           identity_document_url = $5,
           identity_document_type = $6,
           identity_document_uploaded_at = NOW(),
           privacy_consent_accepted = TRUE,
           privacy_consent_at = COALESCE(privacy_consent_at, NOW()),
           data_retention_notice_accepted = TRUE,
           data_retention_notice_at = COALESCE(data_retention_notice_at, NOW()),
           registration_status = 'registered',
           verification_reason = CONCAT_WS(' ', NULLIF(verification_reason, ''), '[BROKER_SELF_VERIFICATION_SUBMITTED] Phone contact and National ID received for manual Makaug review.'),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        agent.id,
        phone,
        nin,
        identityDocument.name,
        identityDocument.data_url || identityDocument.url,
        identityDocument.type
      ]
    );
    await client.query(
      `UPDATE users
       SET phone = $2,
           profile_data = COALESCE(profile_data, '{}'::jsonb) || $3::jsonb,
           updated_at = NOW()
       WHERE id = $1`,
      [
        user.id,
        phone,
        JSON.stringify({
          broker_agent_id: agent.id,
          broker_identity_document_uploaded: true,
          broker_identity_document_name: identityDocument.name,
          broker_identity_document_uploaded_at: identityDocument.uploaded_at,
          broker_privacy_consent_accepted: true,
          broker_data_retention_notice_accepted: true,
          broker_phone_verification_required: false,
          broker_manual_phone_review_required: true,
          broker_identity_verification_required: false,
          broker_onboarding_completed_at: new Date().toISOString(),
          broker_review_status: 'pending_admin_review'
        })
      ]
    );
    await client.query('COMMIT');

    await logNotification(db, {
      userId: user.id,
      recipientPhone: phone,
      recipientEmail: user.email,
      channel: 'in_app',
      type: 'broker_verification_submitted',
      status: 'logged',
      payloadSummary: {
        agent_id: agent.id,
        phone_submitted_for_manual_review: true,
        identity_document_uploaded: true,
        admin_review_required: true
      }
    });

    return res.json({
      ok: true,
      data: {
        agent: updatedAgent.rows[0],
        phone_verified: false,
        phone_submitted_for_manual_review: true,
        identity_document_uploaded: true,
        admin_review_required: true,
        message: 'Trust details received. You can submit listings while Makaug manually reviews the phone and National ID.'
      }
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') {
      return res.status(409).json({ ok: false, error: 'That phone number is already used by another Makaug account' });
    }
    return next(error);
  } finally {
    client.release();
  }
});

router.get('/', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const search = cleanText(req.query.search);
    const district = cleanText(req.query.district);
    const status = cleanText(req.query.status || 'approved');

    const filters = [];
    const values = [];

    if (search) {
      values.push(`%${search}%`);
      filters.push(`(a.full_name ILIKE $${values.length} OR a.company_name ILIKE $${values.length})`);
    }

    if (district) {
      values.push(district);
      filters.push(`$${values.length} = ANY(a.districts_covered)`);
    }

    if (status && status !== 'all') {
      values.push(status);
      filters.push(`a.status = $${values.length}`);
    }
    addPublicWebAgentDirectoryFilters(filters, values);

    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';

    const totalResult = await db.query(`SELECT COUNT(*)::int AS total FROM agents a ${where}`, values);
    const total = totalResult.rows[0]?.total || 0;

    const listValues = [...values, limit, offset];
    const rows = await db.query(
      `SELECT
        a.id,
        a.full_name,
        a.company_name,
        a.phone,
        a.whatsapp,
        a.email,
        a.user_id,
        a.registration_status,
        a.featured_homepage,
        a.featured_at,
        a.bio,
        a.profile_photo_url,
        a.profile_photo_kind,
        a.licence_number,
        a.verification_reason,
        a.status,
        a.rating,
        a.sales_count,
        COALESCE(NULLIF(to_jsonb(a)->>'profile_views_count', '')::int, 0) AS profile_views_count,
        COALESCE(NULLIF(to_jsonb(a)->>'engagement_count', '')::int, 0) AS engagement_count,
        a.districts_covered,
        a.specializations,
        ${verifiedByMakaugSql('a')} AS verified_by_makaug,
        ${knownAgentSocialSelect('a')},
        ${approvedAgentListingsCountSql('a')} AS listings_count,
        COALESCE(ld.districts, ARRAY[]::text[]) AS listing_districts
      FROM agents a
      LEFT JOIN LATERAL (
        SELECT ARRAY_AGG(d.district ORDER BY d.n DESC, d.district) AS districts
        FROM (
          SELECT INITCAP(TRIM(p2.district)) AS district, COUNT(*) AS n
          FROM properties p2
          WHERE p2.agent_id = a.id AND p2.status = 'approved' AND NULLIF(TRIM(p2.district), '') IS NOT NULL
          GROUP BY 1
        ) d
      ) ld ON true
      ${where}
      ORDER BY a.created_at DESC
      LIMIT $${values.length + 1}
      OFFSET $${values.length + 2}`,
      listValues
    );

    let cardBios = new Map();
    try {
      cardBios = await loadAgentCardBios(db, rows.rows);
    } catch (error) {
      console.warn('[agents] card bios unavailable', { message: error.message });
    }
    const data = [];
    for (const row of rows.rows) {
      const card = cardBios.get(String(row.id)) || { text: '', source: 'generated' };
      let profilePhotoKind = 'portrait';
      try {
        profilePhotoKind = await inferProfilePhotoKind(row.profile_photo_url, row.profile_photo_kind);
      } catch (_) {
        profilePhotoKind = row.profile_photo_kind === 'logo' ? 'logo' : 'portrait';
      }
      const payload = publicAgentPayload({
        ...row,
        bio_display: card.text,
        bio_source: card.source,
        bio_parts: card.parts || null,
        profile_photo_kind: profilePhotoKind
      });
      payload.profile_kind = publicAgentProfileVisible(row) ? 'full' : 'unclaimed';
      if (payload.profile_kind === 'unclaimed') delete payload.email;
      data.push(payload);
    }

    return res.json({
      ok: true,
      data,
      pagination: toPagination(total, page, limit)
    });
  } catch (error) {
    return next(error);
  }
});

// A profile request is an enquiry to the agent, not a listing enquiry.
// Same spam controls as the other public lead forms. Source stays agent_profile.
const agentProfileEnquiryLimiter = createLeadFormLimiter();

function buildAgentProfileEnquiry(agent, body = {}) {
  const contactName = cleanText(body.contact_name || body.name);
  const contactPhone = cleanText(body.contact_phone || body.phone);
  const message = cleanText(body.message);
  const errors = [];
  if (!contactName) errors.push('contact_name is required');
  if (!contactPhone) errors.push('contact_phone is required');
  else if (!isValidPhone(contactPhone)) errors.push('contact_phone is invalid');
  if (errors.length || !agent?.id) return { errors };
  return {
    errors,
    input: {
      agentId: agent.id,
      buyerRef: contactPhone,
      channel: 'web',
      contact: {
        name: contactName,
        phone: contactPhone,
        preferredContactChannel: 'phone',
        roleType: 'property_seeker'
      },
      source: 'agent_profile',
      leadType: 'enquiry',
      explicitContact: true,
      message: message || `Request from the agent profile of ${cleanText(agent.full_name) || 'an agent'}.`,
      activityType: 'agent_profile_enquiry',
      visitorId: cleanText(body.visitor_id).slice(0, 80) || null,
      metadata: {
        agent_id: agent.id,
        agent_name: cleanText(agent.full_name) || null
      }
    }
  };
}

const AGENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// "null", a slug, or any other non-UUID used to reach `a.id = $1` and Postgres
// raised 22P02, which the booking routes turned into a 500. A malformed id is
// 400. A real UUID that is not a public agent stays 404.
function rejectMalformedAgentId(res, agentId) {
  if (AGENT_ID_PATTERN.test(String(agentId || '').trim())) return false;
  res.status(400).json({ ok: false, error: 'Invalid agent id' });
  return true;
}

async function findPublicAgentForEnquiry(agentId) {
  const filters = ['a.id = $1'];
  const values = [agentId];
  addPublicAgentLaunchTestFilter(filters, values, 'a');
  filters.push(`LOWER(COALESCE(a.status, 'pending')) NOT IN ('rejected', 'declined', 'suspended', 'deleted', 'removed', 'blocked')`);
  filters.push(`COALESCE(a.verification_reason, '') NOT ILIKE '%public social source onboarding%'`);
  filters.push(`COALESCE(a.verification_reason, '') NOT ILIKE '%source profile%'`);
  filters.push(`COALESCE(a.licence_number, '') !~* '^(SOCIAL|FOUND-ONLINE|TIKTOK|FACEBOOK|X)-'`);
  filters.push(`(
    a.user_id IS NOT NULL
    OR COALESCE(a.verification_reason, '') ILIKE '%${DIRECT_AGENT_PROFILE_MARKER}%'
    OR ${approvedAgentListingsCountSql('a')} >= 1
  )`);
  const result = await db.query(
    `SELECT a.id, a.full_name
     FROM agents a
     WHERE ${filters.join('\n       AND ')}
     LIMIT 1`,
    values
  );
  return result.rows[0] || null;
}

function isAgentMetricStorageUnavailable(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  return !process.env.DATABASE_URL
    || msg.includes('database_url')
    || msg.includes('does not exist')
    || msg.includes('econnrefused')
    || msg.includes('econnreset')
    || msg.includes('enotfound')
    || msg.includes('etimedout')
    || msg.includes('timeout');
}

router.post('/:id/view', async (req, res, next) => {
  try {
    if (rejectMalformedAgentId(res, req.params.id)) return undefined;
    const agentId = cleanText(req.params.id);
    const body = req.body || {};
    const source = cleanText(body.source || 'agent_card').slice(0, 80);
    const surface = cleanText(body.surface || 'mobile_shuffle').slice(0, 80);
    const sessionId = cleanText(body.session_id || body.client_id || (req.clientIp || req.ip)).slice(0, 120);
    const pagePath = cleanText(body.page_path || '/brokers').slice(0, 240);

    let profileViewsCount = null;
    let engagementCount = null;
    // A robot's look is recorded as one and not counted (29 Dec 2026).
    const robot = isLikelyBotRequest(req, body);
    try {
      const updated = await db.query(
        robot
          ? `SELECT id, profile_views_count, engagement_count FROM agents WHERE id = $1::uuid`
          : `UPDATE agents
         SET profile_views_count = COALESCE(profile_views_count, 0) + 1
         WHERE id = $1::uuid
         RETURNING id, profile_views_count, engagement_count`,
        [agentId]
      );
      if (!updated.rows.length) {
        return res.status(404).json({ ok: false, error: 'Agent not found' });
      }
      profileViewsCount = Number(updated.rows[0].profile_views_count || 0);
      engagementCount = Number(updated.rows[0].engagement_count || 0);
    } catch (error) {
      if (!isAgentMetricStorageUnavailable(error)) throw error;
    }

    try {
      await db.query(
        `INSERT INTO analytics_events (event_name, client_id, page_path, source, payload)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          'broker_profile_view',
          sessionId || 'anonymous',
          pagePath,
          surface,
          JSON.stringify({ agent_id: agentId, broker_id: agentId, source, surface, session_id: sessionId, ...(body.visitor_timezone ? { visitor_timezone: cleanText(body.visitor_timezone).slice(0, 64) } : {}), ...(robot ? { is_bot: true } : {}) })
        ]
      );
    } catch (error) {
      if (!isAgentMetricStorageUnavailable(error)) {
        console.warn('[agents] analytics_events view insert skipped:', error.message);
      }
    }

    return res.status(200).json({
      ok: true,
      data: {
        agent_id: agentId,
        profile_views_count: profileViewsCount,
        engagement_count: engagementCount
      }
    });
  } catch (error) {
    if (isAgentMetricStorageUnavailable(error)) {
      return res.status(202).json({ ok: true, data: { agent_id: cleanText(req.params.id), stored: false } });
    }
    return next(error);
  }
});

router.post('/:id/engagement', async (req, res, next) => {
  try {
    if (rejectMalformedAgentId(res, req.params.id)) return undefined;
    const agentId = cleanText(req.params.id);
    const body = req.body || {};
    const action = cleanText(body.action || 'interact').slice(0, 60);
    const source = cleanText(body.source || 'mobile_shuffle').slice(0, 80);
    const surface = cleanText(body.surface || 'mobile_shuffle').slice(0, 80);
    const direction = cleanText(body.direction || '').slice(0, 32);
    const sessionId = cleanText(body.session_id || body.client_id || (req.clientIp || req.ip)).slice(0, 120);
    const pagePath = cleanText(body.page_path || '/brokers').slice(0, 240);
    const alsoCountView = body.count_view === true || action === 'swipe_right' || action === 'open_profile';

    let profileViewsCount = null;
    let engagementCount = null;
    try {
      const updated = await db.query(
        `UPDATE agents
         SET engagement_count = COALESCE(engagement_count, 0) + 1,
             profile_views_count = COALESCE(profile_views_count, 0) + $2
         WHERE id = $1::uuid
         RETURNING id, profile_views_count, engagement_count`,
        [agentId, alsoCountView ? 1 : 0]
      );
      if (!updated.rows.length) {
        return res.status(404).json({ ok: false, error: 'Agent not found' });
      }
      profileViewsCount = Number(updated.rows[0].profile_views_count || 0);
      engagementCount = Number(updated.rows[0].engagement_count || 0);
    } catch (error) {
      if (!isAgentMetricStorageUnavailable(error)) throw error;
    }

    const eventName = (action === 'swipe_right' || action === 'open_profile') ? 'broker_profile_open' : 'broker_engagement';
    try {
      await db.query(
        `INSERT INTO analytics_events (event_name, client_id, page_path, source, payload)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          eventName,
          sessionId || 'anonymous',
          pagePath,
          surface,
          JSON.stringify({ agent_id: agentId, broker_id: agentId, action, direction, source, surface, session_id: sessionId })
        ]
      );
    } catch (error) {
      if (!isAgentMetricStorageUnavailable(error)) {
        console.warn('[agents] analytics_events engagement insert skipped:', error.message);
      }
    }

    return res.status(200).json({
      ok: true,
      data: {
        agent_id: agentId,
        action,
        profile_views_count: profileViewsCount,
        engagement_count: engagementCount
      }
    });
  } catch (error) {
    if (isAgentMetricStorageUnavailable(error)) {
      return res.status(202).json({ ok: true, data: { agent_id: cleanText(req.params.id), stored: false } });
    }
    return next(error);
  }
});

router.post('/:id/enquiries', agentProfileEnquiryLimiter, leadHoneypot, async (req, res, next) => {
  try {
    if (rejectMalformedAgentId(res, req.params.id)) return undefined;
    const agent = await findPublicAgentForEnquiry(req.params.id);
    if (!agent) return res.status(404).json({ ok: false, error: 'Agent not found' });
    const built = buildAgentProfileEnquiry(agent, req.body || {});
    if (built.errors.length) {
      return res.status(400).json({ ok: false, error: 'Validation failed', details: built.errors });
    }
    const lead = await createLead(db, built.input);
    return res.status(201).json({
      ok: true,
      data: {
        lead_id: lead?.id || null,
        repeat: Boolean(lead?._isRepeat)
      }
    });
  } catch (error) {
    return next(error);
  }
});

function bookingErrorStatus(error) {
  const status = Number(error?.status);
  return status >= 400 && status < 500 ? status : 0;
}

// One property page only needs this listing and its agent, not the directory
// and not the agent's other listings. The property page paints a skeleton
// from the listing payload, then fills days from this response.
router.get('/:id/listing-booking', async (req, res, next) => {
  try {
    if (rejectMalformedAgentId(res, req.params.id)) return undefined;
    const listingId = String(req.query.listing_id || '').trim();
    if (!listingId) return res.status(400).json({ ok: false, error: 'listing_id is required' });
    const agent = await findPublicAgentForEnquiry(req.params.id);
    if (!agent) return res.status(404).json({ ok: false, error: 'Agent not found' });
    let listing = null;
    try {
      const card = await db.query(
        `/* listing-booking:card */
         SELECT p.id, p.title, p.area, p.district, p.price, p.price_period, p.bedrooms, p.property_type,
                p.availability_status, p.last_confirmed_at,
                img.url AS image_url,
                a.id AS agent_id, a.full_name, a.company_name, a.phone, a.whatsapp,
                a.profile_photo_url, a.status, a.registration_status, a.experience_years,
                a.makaug_agent_number,
                ${verifiedByMakaugSql('a')} AS verified_by_makaug
           FROM properties p
           JOIN agents a ON a.id = p.agent_id
           LEFT JOIN LATERAL (
             SELECT i.url
               FROM property_images i
              WHERE i.property_id = p.id
              ORDER BY i.is_primary DESC, i.sort_order ASC, i.created_at ASC
              LIMIT 1
           ) img ON true
          WHERE p.id = $1
            AND p.agent_id = $2
            AND LOWER(COALESCE(p.status, '')) = 'approved'
          LIMIT 1`,
        [listingId, agent.id]
      );
      listing = card.rows[0] || null;
    } catch (error) {
      if (error.code === '22P02') return res.status(404).json({ ok: false, error: 'Property not found' });
      if (error.code !== '42703' && error.code !== '42P01') throw error;
      const card = await db.query(
        `/* listing-booking:card-fallback */
         SELECT p.id, p.title, p.area, p.district, p.bedrooms, p.property_type,
                a.id AS agent_id, a.full_name, a.company_name, a.phone, a.whatsapp, a.status
           FROM properties p
           JOIN agents a ON a.id = p.agent_id
          WHERE p.id = $1
            AND p.agent_id = $2
            AND LOWER(COALESCE(p.status, '')) = 'approved'
          LIMIT 1`,
        [listingId, agent.id]
      );
      listing = card.rows[0] || null;
    }
    if (!listing) return res.status(404).json({ ok: false, error: 'Property not found' });
    let schedule = mergeSchedule(null, null);
    let counts = [];
    try {
      const [configRow, defaultsRow, slotCounts] = await Promise.all([
        db.query(`/* listing-booking:config */ SELECT * FROM viewing_configs WHERE listing_id = $1 LIMIT 1`, [listing.id]),
        db.query(`/* listing-booking:defaults */ SELECT * FROM agent_viewing_defaults WHERE agent_id = $1 LIMIT 1`, [agent.id]),
        db.query(
          `/* listing-booking:slot-count */
           SELECT preferred_date::text AS preferred_date, preferred_time, COUNT(*)::int AS n
             FROM viewing_bookings
            WHERE listing_id = $1 AND preferred_date >= CURRENT_DATE
              AND status NOT IN ('cancelled', 'declined')
            GROUP BY 1, 2`,
          [listing.id]
        )
      ]);
      schedule = mergeSchedule(configRow.rows[0] || null, defaultsRow.rows[0] || null);
      counts = slotCounts.rows;
    } catch (error) {
      if (error.code !== '42P01' && error.code !== '42703') throw error;
    }
    const built = buildDaysAndSlots({ schedule, bookings: counts });
    const responseTime = await loadResponseTimeLabel(db, agent.id);
    const view = availabilityView(listing);
    return res.json({
      ok: true,
      data: {
        agent: {
          id: listing.agent_id,
          full_name: listing.full_name,
          company_name: listing.company_name || '',
          phone: listing.phone || '',
          whatsapp: listing.whatsapp || '',
          profile_photo_url: listing.profile_photo_url || '',
          status: listing.status || 'approved',
          registration_status: listing.registration_status || '',
          experience_years: listing.experience_years || 0,
          makaug_agent_number: listing.makaug_agent_number || '',
          verified_by_makaug: listing.verified_by_makaug === true,
          response_time_label: responseTime
        },
        listing: {
          id: listing.id,
          kind: 'property',
          title: listing.title,
          area: listing.area,
          district: listing.district,
          bedrooms: listing.bedrooms,
          property_type: listing.property_type,
          price: listing.price || null,
          price_period: listing.price_period || '',
          image_url: listing.image_url || '',
          availability_label: view.label,
          availability_tone: view.tone
        },
        days: built.days,
        slots_by_date: built.slotsByDate,
        response_time_label: responseTime
      }
    });
  } catch (error) {
    if (error.code === '22P02') return res.status(404).json({ ok: false, error: 'Property not found' });
    return next(error);
  }
});

router.get('/:id/booking-options', async (req, res, next) => {
  try {
    if (rejectMalformedAgentId(res, req.params.id)) return undefined;
    const agent = await findPublicAgentForEnquiry(req.params.id);
    if (!agent) return res.status(404).json({ ok: false, error: 'Agent not found' });
    const contact = await db.query(
      `SELECT id, user_id, phone, whatsapp FROM agents WHERE id = $1 LIMIT 1`,
      [agent.id]
    );
    const agentRow = contact.rows[0] || { id: agent.id };
    let propertyRows = [];
    try {
      const properties = await db.query(
        `SELECT p.id, p.title, p.area, p.district, p.bedrooms, p.property_type, p.availability_status, p.last_confirmed_at,
                p.price, p.price_period, img.url AS image_url
           FROM properties p
           LEFT JOIN LATERAL (
             SELECT i.url
               FROM property_images i
              WHERE i.property_id = p.id
              ORDER BY i.is_primary DESC, i.sort_order ASC, i.created_at ASC
              LIMIT 1
           ) img ON true
          WHERE p.agent_id = $1 AND LOWER(COALESCE(p.status, '')) = 'approved'
          ORDER BY p.created_at DESC
          LIMIT 40`,
        [agent.id]
      );
      propertyRows = properties.rows;
    } catch (error) {
      if (error.code !== '42703' && error.code !== '42P01') throw error;
      const properties = await db.query(
        `SELECT id, title, area, district, bedrooms, property_type
           FROM properties
          WHERE agent_id = $1 AND LOWER(COALESCE(status, '')) = 'approved'
          ORDER BY created_at DESC
          LIMIT 40`,
        [agent.id]
      );
      propertyRows = properties.rows;
    }
    let stayRows = [];
    try {
      const stays = await db.query(
        `SELECT l.id, l.title, l.area, l.district, l.slug, l.availability_status, l.last_confirmed_at
           FROM st_listing l
           JOIN agents a ON a.id = $1
          WHERE l.status = 'approved'
            AND l.moderation_stage = 'approved'
            AND l.king_facts_confirmed = TRUE
            AND l.listing_fee_status IN ('paid', 'waived', 'unpaid', 'pending')
            AND (
              (a.user_id IS NOT NULL AND l.host_user_id::text = a.user_id::text)
              OR (
                length(regexp_replace(COALESCE(a.phone, a.whatsapp, ''), '\\D', '', 'g')) >= 9
                AND (
                  regexp_replace(COALESCE(l.host_phone, ''), '\\D', '', 'g') = regexp_replace(COALESCE(a.phone, a.whatsapp, ''), '\\D', '', 'g')
                  OR regexp_replace(COALESCE(l.host_whatsapp, ''), '\\D', '', 'g') = regexp_replace(COALESCE(a.phone, a.whatsapp, ''), '\\D', '', 'g')
                )
              )
            )
          ORDER BY l.created_at DESC
          LIMIT 20`,
        [agent.id]
      );
      stayRows = stays.rows;
    } catch (error) {
      if (error.code !== '42P01' && error.code !== '42703') throw error;
    }
    const listingId = String(req.query.listing_id || propertyRows[0]?.id || '');
    let schedule = mergeSchedule(null, null);
    if (listingId) {
      try {
        const configRow = await db.query(`SELECT * FROM viewing_configs WHERE listing_id = $1 LIMIT 1`, [listingId]);
        const defaultsRow = await db.query(`SELECT * FROM agent_viewing_defaults WHERE agent_id = $1 LIMIT 1`, [agent.id]);
        schedule = mergeSchedule(configRow.rows[0] || null, defaultsRow.rows[0] || null);
      } catch (error) {
        if (error.code !== '42P01') throw error;
      }
    }
    let counts = [];
    if (listingId) {
      try {
        const slotCounts = await db.query(
          `SELECT preferred_date::text AS preferred_date, preferred_time, COUNT(*)::int AS n
             FROM viewing_bookings
            WHERE listing_id = $1 AND preferred_date >= CURRENT_DATE
              AND status NOT IN ('cancelled', 'declined')
            GROUP BY 1, 2`,
          [listingId]
        );
        counts = slotCounts.rows;
      } catch (error) {
        if (error.code !== '42P01') throw error;
      }
    }
    const built = buildDaysAndSlots({ schedule, bookings: counts });
    let blocked = [];
    const stayId = String(req.query.stay_listing_id || '');
    if (stayId) {
      try {
        const ranges = await db.query(
          `SELECT to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on
             FROM st_availability
            WHERE listing_id = $1::uuid AND is_available = FALSE
            ORDER BY starts_on
            LIMIT 12`,
          [stayId]
        );
        blocked = ranges.rows;
      } catch (error) {
        if (error.code !== '42P01') throw error;
      }
    }
    return res.json({
      ok: true,
      data: {
        agent_id: agent.id,
        response_time_label: await loadResponseTimeLabel(db, agent.id),
        properties: propertyRows.map((row) => {
          const view = availabilityView(row);
          return {
            id: row.id,
            kind: 'property',
            title: row.title,
            area: row.area,
            district: row.district,
            bedrooms: row.bedrooms,
            property_type: row.property_type,
            price: row.price || null,
            price_period: row.price_period || "",
            image_url: row.image_url || "",
            availability_label: view.label,
            availability_tone: view.tone
          };
        }),
        stays: stayRows.map((row) => {
          const view = availabilityView(row);
          return {
            id: row.id,
            kind: 'stay',
            title: row.title,
            area: row.area,
            district: row.district,
            slug: row.slug,
            availability_label: view.label,
            availability_tone: view.tone
          };
        }),
        days: built.days,
        slots_by_date: built.slotsByDate,
        blocked_dates: blocked,
        host_phone_known: Boolean(agentRow.phone || agentRow.whatsapp)
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/:id/bookings', agentProfileEnquiryLimiter, leadHoneypot, async (req, res, next) => {
  try {
    if (rejectMalformedAgentId(res, req.params.id)) return undefined;
    const agent = await findPublicAgentForEnquiry(req.params.id);
    if (!agent) return res.status(404).json({ ok: false, error: 'Agent not found' });
    const body = req.body || {};
    if (body.stay_listing_id) {
      const owned = await db.query(
        `SELECT l.id
           FROM st_listing l
           JOIN agents a ON a.id = $2
          WHERE l.id = $1::uuid
            AND l.status = 'approved'
            AND (
              (a.user_id IS NOT NULL AND l.host_user_id::text = a.user_id::text)
              OR (
                length(regexp_replace(COALESCE(a.phone, a.whatsapp, ''), '\\D', '', 'g')) >= 9
                AND (
                  regexp_replace(COALESCE(l.host_phone, ''), '\\D', '', 'g') = regexp_replace(COALESCE(a.phone, a.whatsapp, ''), '\\D', '', 'g')
                  OR regexp_replace(COALESCE(l.host_whatsapp, ''), '\\D', '', 'g') = regexp_replace(COALESCE(a.phone, a.whatsapp, ''), '\\D', '', 'g')
                )
              )
            )
          LIMIT 1`,
        [body.stay_listing_id, agent.id]
      );
      if (!owned.rows.length) return res.status(404).json({ ok: false, error: 'Property not found' });
      const rawIntent = String(body.intent || 'dates');
      const intent = rawIntent === 'callback' || rawIntent === 'question' ? rawIntent : 'dates';
      if (rawIntent === 'offer') return res.status(400).json({ ok: false, error: 'Choose a property for the offer.' });
      const created = await createBookingRequest(db, body.stay_listing_id, {
        guest_name: body.name || body.contact_name,
        guest_phone: body.phone || body.contact_phone,
        guest_email: body.email || body.guest_email || '',
        guests: body.guests || 1,
        message: body.message || body.callback_window || '',
        check_in: body.check_in || '',
        check_out: body.check_out || '',
        intent,
        terms_accepted: body.terms_accepted === true || body.terms_accepted === 'true',
        language: body.language || 'en'
      });
      return res.status(201).json({ ok: true, data: created, source: 'agent_profile' });
    }
    const created = await createAgentBooking(db, {
      agentId: agent.id,
      intent: body.intent,
      name: body.name || body.contact_name,
      phone: body.phone || body.contact_phone,
      message: body.message,
      listingId: body.listing_id || null,
      preferredDate: body.preferred_date,
      preferredTime: body.preferred_time,
      callbackWindow: body.callback_window,
      contactChannel: body.contact_channel,
      offerAmount: body.offer_amount,
      language: body.language || 'en'
    });
    void recordContactEvent(db, eventFromRequest(req, {
      channel: 'request',
      agent_id: agent.id,
      listing_id: body.listing_id || null,
      surface: 'agent_profile_booking',
      language: body.language,
      visitor_id: body.visitor_id
    }));
    return res.status(201).json({
      ok: true,
      source: 'agent_profile',
      data: {
        id: created.request?.id || null,
        status: created.request?.status || 'pending',
        message: created.visitor_message
      }
    });
  } catch (error) {
    const status = bookingErrorStatus(error);
    if (status) return res.status(status).json({ ok: false, error: error.message });
    return next(error);
  }
});

// The agent page shows the same title as the property page. It used to send
// the stored title ("Commercial property in Transformer") while the property
// page built its own ("6-bed commercial land for sale in Transformer"), so the
// listing open on screen did not look like any card on the agent's page.
function agentProfileListingTitle(row = {}) {
  const extra = row.extra_fields && typeof row.extra_fields === 'object' ? row.extra_fields : {};
  try {
    const title = isFoundOnlinePublicRow(row, extra) ? buildThirdPartyPublicTitle(row, extra) : cleanListingTitle(row);
    return title || row.title;
  } catch (_) {
    return row.title;
  }
}

function mapAgentProfileListings(rows) {
  return (Array.isArray(rows) ? rows : []).map((row) => {
    const view = availabilityView(row);
    return {
      ...publicAgentListingPayload(row),
      title: agentProfileListingTitle(row),
      availability_label: view.label,
      availability_tone: view.tone
    };
  });
}

async function loadPublicAgentProfileRow(agentId) {
  const agent = await db.query(
      `SELECT
        a.id,
        a.full_name,
        a.company_name,
        a.phone,
        a.whatsapp,
        a.email,
        a.user_id,
        a.registration_status,
        a.featured_homepage,
        a.featured_at,
        a.bio,
        a.profile_photo_url,
        a.licence_number,
        a.status,
        a.rating,
        a.sales_count,
        a.districts_covered,
        a.specializations,
        a.experience_years,
        a.makaug_agent_number,
        a.created_at,
        a.verification_reason,
        ${agentIdOnFileSql('a')} AS identity_document_stored,
        ${verifiedByMakaugSql('a')} AS verified_by_makaug,
        ${knownAgentSocialSelect('a')},
        ${approvedAgentListingsCountSql('a')} AS listings_count,
        ${publishedOffPlanProjectsCountSql('a')} AS off_plan_projects_count
      FROM agents a
      WHERE a.id = $1
        AND (
          a.user_id IS NOT NULL
          OR COALESCE(a.verification_reason, '') ILIKE '%${DIRECT_AGENT_PROFILE_MARKER}%'
          OR ${approvedAgentListingsCountSql('a')} + ${publishedOffPlanProjectsCountSql('a')} >= 1
        )
        AND LOWER(COALESCE(a.status, 'pending')) NOT IN ('rejected', 'declined', 'suspended', 'deleted', 'removed', 'blocked')
        AND COALESCE(a.verification_reason, '') NOT ILIKE '%public social source onboarding%'
        AND COALESCE(a.verification_reason, '') NOT ILIKE '%source profile%'
        AND COALESCE(a.licence_number, '') !~* '^(SOCIAL|FOUND-ONLINE|TIKTOK|FACEBOOK|X)-'
        AND COALESCE(a.full_name, '') NOT ILIKE '%QA TEST - DELETE%'
        AND COALESCE(a.full_name, '') NOT ILIKE '%SOFT LAUNCH TEST - DELETE%'
        AND COALESCE(a.company_name, '') NOT ILIKE '%QA TEST - DELETE%'
        AND COALESCE(a.company_name, '') NOT ILIKE '%SOFT LAUNCH TEST - DELETE%'
        AND COALESCE(a.bio, '') NOT ILIKE '%QA TEST - DELETE%'
        AND COALESCE(a.bio, '') NOT ILIKE '%SOFT LAUNCH TEST - DELETE%'
        AND COALESCE(a.full_name, '') !~* '(training|demo|sample|placeholder)'
        AND COALESCE(a.company_name, '') !~* '(training|demo|sample|placeholder)'
        AND COALESCE(a.bio, '') !~* '(training|demo|sample|placeholder)'
        AND COALESCE(a.verification_reason, '') !~* '(training|demo|sample|placeholder)'
        AND COALESCE(a.email, '') !~* '(qa-test|makaug\\.invalid|dummy|sample)'
        AND COALESCE(a.licence_number, '') !~* '^(QA|TEST|DUMMY|SAMPLE)-'
        AND COALESCE(a.specializations::text, '') !~* '(qa test delete|soft launch test|dummy|sample|training|demo|placeholder)'`,
      [agentId]
    );

    if (!agent.rows.length) return null;
    const row = agent.rows[0];
    // A published off-plan project counts as live inventory for the page,
    // not in the listings number the page shows.
    const visibilityRow = {
      ...row,
      approved_listing_count: Number(row.listings_count || 0) + Number(row.off_plan_projects_count || 0)
    };
    const profileKind = publicAgentProfileVisible(visibilityRow)
      ? 'full'
      : (basicAgentProfileVisible(visibilityRow) ? 'unclaimed' : '');
    if (!profileKind) return null;
    return { row, profileKind };
}

// --- A broker managing their own listings -------------------------------------
// 26 Oct 2026: the dashboard's Edit button only opened a blank upload form and
// "Request removal" only showed a toast; nothing reached the listing. These let a
// signed-in broker change the details of their own listing and take it down.
const BROKER_PRICE_PERIODS = new Set(['once', 'month', 'year', 'week', 'day', 'night', 'acre', 'plot', 'decimal']);
function brokerIntOrNull(value, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const n = Math.round(Number(String(value).replace(/[,\s]/g, '')));
  if (!Number.isFinite(n) || n < min || n > max) return undefined;
  return n;
}

async function loadOwnedBrokerListing(req, res) {
  const user = await getAuthenticatedUser(req);
  if (!user) { res.status(401).json({ ok: false, error: 'Sign in required' }); return null; }
  if (user.role !== 'agent_broker') { res.status(403).json({ ok: false, error: 'Broker account required' }); return null; }
  const agent = await fetchBrokerAgentForUser(user);
  if (!agent?.id) { res.status(403).json({ ok: false, error: 'No broker profile is linked to this account yet' }); return null; }
  if (!AGENT_ID_PATTERN.test(String(req.params.id || ''))) { res.status(400).json({ ok: false, error: 'Invalid listing id' }); return null; }
  const row = (await db.query(
    `SELECT id, title, description, price, price_period, bedrooms, bathrooms, status, listing_type,
            area, district, land_size_value, land_size_unit, agent_id, extra_fields
       FROM properties
      WHERE id = $1
        AND (agent_id = $2::uuid OR COALESCE(extra_fields, '{}'::jsonb)->>'broker_agent_id' = $2::text)
      LIMIT 1`,
    [req.params.id, agent.id]
  )).rows[0];
  if (!row) { res.status(404).json({ ok: false, error: 'This listing is not on your profile' }); return null; }
  return { user, agent, row };
}

router.get('/me/listings/:id', async (req, res, next) => {
  try {
    const owned = await loadOwnedBrokerListing(req, res);
    if (!owned) return undefined;
    const { extra_fields: _extra, ...listing } = owned.row;
    return res.json({ ok: true, data: listing });
  } catch (error) {
    return next(error);
  }
});

router.patch('/me/listings/:id', async (req, res, next) => {
  try {
    const owned = await loadOwnedBrokerListing(req, res);
    if (!owned) return undefined;
    const { user, row } = owned;
    const status = String(row.status || '').toLowerCase();
    if (!['pending', 'approved'].includes(status)) {
      return res.status(409).json({ ok: false, error: 'Only a live or in-review listing can be edited. Message makaug on WhatsApp to bring this one back.' });
    }
    const body = req.body?.listing && typeof req.body.listing === 'object' ? req.body.listing : (req.body || {});
    const changes = {};
    const errors = [];
    if (Object.prototype.hasOwnProperty.call(body, 'title')) {
      const title = cleanText(body.title).slice(0, 140);
      if (title.length < 5) errors.push('Title needs at least 5 characters');
      else changes.title = title;
    }
    if (Object.prototype.hasOwnProperty.call(body, 'description')) {
      const description = String(body.description || '').replace(/\r\n/g, '\n').trim().slice(0, 4000);
      if (description.length < 10) errors.push('Description needs at least 10 characters');
      else changes.description = description;
    }
    if (Object.prototype.hasOwnProperty.call(body, 'price')) {
      const price = brokerIntOrNull(body.price, { min: 1000, max: 100000000000000 });
      if (price === undefined || price === null) errors.push('Enter the price in Uganda shillings, numbers only');
      else changes.price = price;
    }
    if (Object.prototype.hasOwnProperty.call(body, 'price_period')) {
      const period = cleanText(body.price_period).toLowerCase();
      if (!BROKER_PRICE_PERIODS.has(period)) errors.push('Choose how the price is charged');
      else changes.price_period = period;
    }
    for (const key of ['bedrooms', 'bathrooms']) {
      if (!Object.prototype.hasOwnProperty.call(body, key)) continue;
      const value = brokerIntOrNull(body[key], { min: 0, max: 200 });
      if (value === undefined) errors.push(`${key} must be a number`);
      else changes[key] = value;
    }
    if (errors.length) return res.status(400).json({ ok: false, error: errors.join('. '), details: errors });
    const keys = Object.keys(changes).filter((key) => String(changes[key] ?? '') !== String(row[key] ?? ''));
    if (!keys.length) return res.json({ ok: true, data: { id: row.id, changed: [] } });
    const sets = keys.map((key, index) => `${key} = $${index + 2}`);
    const values = [row.id, ...keys.map((key) => changes[key])];
    values.push(JSON.stringify({ broker_last_edit_at: new Date().toISOString(), broker_last_edit_fields: keys }));
    const updated = await db.query(
      `UPDATE properties
          SET ${sets.join(', ')},
              extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $${values.length}::jsonb,
              updated_at = NOW()
        WHERE id = $1
        RETURNING id, title, description, price, price_period, bedrooms, bathrooms, status`,
      values
    );
    const before = Object.fromEntries(keys.map((key) => [key, row[key]]));
    await db.query(
      `INSERT INTO property_moderation_events (property_id, actor_id, action, status_from, status_to, reason)
       VALUES ($1, $2, 'broker_listing_edited', $3, $3, $4)`,
      [row.id, user.id, status, JSON.stringify({ before, after: Object.fromEntries(keys.map((key) => [key, changes[key]])) }).slice(0, 4000)]
    ).catch(() => {});
    return res.json({ ok: true, data: { ...updated.rows[0], changed: keys } });
  } catch (error) {
    return next(error);
  }
});

router.post('/me/listings/:id/remove', async (req, res, next) => {
  try {
    const owned = await loadOwnedBrokerListing(req, res);
    if (!owned) return undefined;
    const { user, row } = owned;
    const status = String(row.status || '').toLowerCase();
    if (!['pending', 'approved'].includes(status)) {
      return res.status(409).json({ ok: false, error: 'This listing is already off makaug.' });
    }
    const reason = cleanText(req.body?.reason || 'Removed by the broker').slice(0, 300);
    await db.query(
      `UPDATE properties
          SET status = 'hidden',
              extra_fields = COALESCE(extra_fields, '{}'::jsonb)
                || jsonb_build_object('broker_removed_at', NOW()::text, 'broker_removed_reason', $2::text, 'broker_removed_from_status', $3::text),
              updated_at = NOW()
        WHERE id = $1`,
      [row.id, reason, status]
    );
    await db.query(
      `INSERT INTO property_moderation_events (property_id, actor_id, action, status_from, status_to, reason)
       VALUES ($1, $2, 'broker_listing_removed', $3, 'hidden', $4)`,
      [row.id, user.id, status, reason]
    ).catch(() => {});
    return res.json({ ok: true, data: { id: row.id, status: 'hidden' } });
  } catch (error) {
    return next(error);
  }
});

// Sold or let: the listing keeps its place on makaug with a SOLD badge for
// 7 days (buyers like to see what moves), then comes off by itself. Same
// thing the WhatsApp "SOLD" announcement does (1 Nov 2026).
router.post('/me/listings/:id/mark-sold', async (req, res, next) => {
  try {
    const owned = await loadOwnedBrokerListing(req, res);
    if (!owned) return undefined;
    const { user, row } = owned;
    const status = String(row.status || '').toLowerCase();
    if (status === 'sold') return res.json({ ok: true, data: { id: row.id, status: 'sold', already: true } });
    if (!['approved', 'live', 'published'].includes(status)) {
      return res.status(409).json({ ok: false, error: 'Only a live listing can be marked as sold.' });
    }
    const note = cleanText(req.body?.note || req.body?.reason || 'Marked sold by the broker').slice(0, 300);
    await db.query(
      `UPDATE properties
          SET status = 'sold',
              sold_at = NOW(),
              moderation_stage = 'sold',
              availability_status = 'sold',
              last_confirmed_at = NOW(),
              extra_fields = COALESCE(extra_fields, '{}'::jsonb)
                || jsonb_build_object('sold_marked_via', 'broker_dashboard', 'sold_marked_at', NOW()::text, 'sold_marked_note', $2::text, 'sold_public_until', (NOW() + INTERVAL '7 days')::text),
              updated_at = NOW()
        WHERE id = $1`,
      [row.id, note]
    );
    await db.query(
      `INSERT INTO property_moderation_events (property_id, actor_id, action, status_from, status_to, reason)
       VALUES ($1, $2, 'broker_listing_marked_sold', $3, 'sold', $4)`,
      [row.id, user.id, status, note]
    ).catch(() => {});
    return res.json({ ok: true, data: { id: row.id, status: 'sold', public_for_days: 7 } });
  } catch (error) {
    return next(error);
  }
});

router.get('/:id/listings', async (req, res, next) => {
  try {
    if (rejectMalformedAgentId(res, req.params.id)) return undefined;
    const loaded = await loadPublicAgentProfileRow(req.params.id);
    if (!loaded) return res.status(404).json({ ok: false, error: 'Agent not found', fallback: '/brokers' });
    const page = await listApprovedAgentListingPage(db, loaded.row.id, req.query);
    return res.json({
      ok: true,
      data: mapAgentProfileListings(page.rows),
      listings_count: page.page.total,
      pagination: page.page
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    if (rejectMalformedAgentId(res, req.params.id)) return undefined;
    const loaded = await loadPublicAgentProfileRow(req.params.id);
    if (!loaded) return res.status(404).json({ ok: false, error: 'Agent not found', fallback: '/brokers' });

    const page = await listApprovedAgentListingPage(db, loaded.row.id, { page: 1, limit: 24 });
    let prices = { listing_price_min: null, listing_price_max: null };
    try {
      prices = await approvedListingPriceRange(db, loaded.row.id);
    } catch (error) {
      console.warn('[agents] price range unavailable', { agentId: req.params.id, message: error.message });
    }
    let shortPath = '';
    try {
      shortPath = await shortPathForAgent(db, loaded.row.id);
    } catch (error) {
      console.warn('[agents] short link unavailable', { agentId: req.params.id, message: error.message });
    }

    // About text and areas covered, written from all of the agent's live
    // listings (never stored; an agent's own bio stays first).
    let publicSummary = null;
    try {
      publicSummary = await loadAgentPublicSummary(db, loaded.row);
    } catch (error) {
      console.warn('[agents] public summary unavailable', { agentId: req.params.id, message: error.message });
    }

    const responseTime = await loadResponseTimeLabel(db, loaded.row.id);
    const payload = publicAgentPayload(loaded.row);
    delete payload.identity_document_stored;
    if (loaded.profileKind === 'unclaimed') delete payload.email;
    payload.profile_kind = loaded.profileKind;

    return res.json({
      ok: true,
      data: {
        ...payload,
        listings_count: page.page.total,
        listing_price_min: prices.listing_price_min,
        listing_price_max: prices.listing_price_max,
        short_path: shortPath,
        response_time_label: responseTime,
        public_summary: publicSummary,
        listings_page: page.page,
        listings: mapAgentProfileListings(page.rows)
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/register', async (req, res, next) => {
  try {
    const body = req.body || {};

    const fullName = cleanText(body.full_name);
    const licenceNumber = cleanText(body.licence_number);
    const registrationStatus = 'not_registered';
    const listingLimit = 2147483647;
    const resolvedLicence = licenceNumber || `PENDING-${Date.now()}`;
    const phone = cleanText(body.phone);
    const email = cleanText(body.email);
    const listingOtpToken = cleanText(body.listing_otp_token);
    const otpChannelInput = cleanText(body.otp_channel || 'phone').toLowerCase();
    const otpChannel = otpChannelInput === 'email' ? 'email' : 'phone';
    const nin = cleanText(body.nin || body.national_id_number);
    const verificationReason = cleanText(body.verification_reason || body.reason).slice(0, 1200);
    const identityDocument = cleanBrokerUpload(body.identity_document || body.national_id_document || body.id_document, 'National ID photo');
    // Kept in private storage, not as base64 in the database.
    if (identityDocument?.data_url) identityDocument.data_url = await toPrivateIdentityRef(identityDocument.data_url, { keyPrefix: 'brokers/identity' });
    const privacyConsentAccepted = parseBooleanLike(body.privacy_consent_accepted || body.privacy_accepted, false);
    const dataRetentionNoticeAccepted = parseBooleanLike(body.data_retention_notice_accepted || body.data_deletion_notice_accepted, false);
    const districtsCovered = parseCsvList(body.districts_covered);
    const specializations = parseCsvList(body.specializations);

    const errors = [];

    if (!fullName) errors.push('full_name is required');
    if (!phone) errors.push('phone is required');
    if (!email) errors.push('email is required');
    if (!districtsCovered.length) errors.push('districts_covered is required');
    if (!nin) errors.push('national_id_number is required');
    if (!verificationReason) errors.push('verification_reason is required');
    if (!identityDocument) errors.push('national_id_document is required');
    if (!privacyConsentAccepted) errors.push('privacy_consent_accepted is required');
    if (!dataRetentionNoticeAccepted) errors.push('data_retention_notice_accepted is required');

    if (phone && !isValidPhone(phone)) errors.push('phone is invalid');
    if (email && !isValidEmail(email)) errors.push('email is invalid');
    if (!listingOtpToken) {
      errors.push('listing_otp_token is required. Verify OTP before broker registration');
    } else {
      const verified = verifyListingSubmitToken(listingOtpToken);
      if (!verified.ok) {
        errors.push('listing_otp_token is invalid or expired');
      } else if (verified.channel !== otpChannel) {
        errors.push('listing_otp_token channel does not match otp_channel');
      } else if (verified.channel === 'email') {
        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail || verified.identifier !== normalizedEmail) {
          errors.push('listing_otp_token does not match email');
        }
      } else {
        const normalizedPhone = normalizeUgPhone(phone);
        if (!normalizedPhone || verified.identifier !== normalizedPhone) {
          errors.push('listing_otp_token does not match phone');
        }
      }
    }

    if (errors.length) {
      return res.status(400).json({ ok: false, error: 'Validation failed', details: errors });
    }

    const storedPhone = canonicalUgPhone(phone) || phone;
    const storedWhatsapp = canonicalUgPhone(cleanText(body.whatsapp)) || storedPhone;
    const existingPhone = await findAgentByNormalisedPhone(db, storedPhone);
    if (existingPhone) return res.status(409).json(duplicatePhoneBody(existingPhone));

    const inserted = await db.query(
      `INSERT INTO agents (
        full_name,
        company_name,
        licence_number,
        registration_status,
        listing_limit,
        phone,
        whatsapp,
        email,
        districts_covered,
        specializations,
        nin,
        area_certificate_url,
        identity_document_name,
        identity_document_url,
        identity_document_type,
        identity_document_uploaded_at,
        verification_reason,
        privacy_consent_accepted,
        privacy_consent_at,
        data_retention_notice_accepted,
        data_retention_notice_at,
        profile_photo_url,
        bio,
        status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NOW(),$16,$17,NOW(),$18,NOW(),$19,$20,'pending')
      RETURNING id, status, registration_status, created_at`,
      [
        fullName,
        cleanText(body.company_name) || null,
        resolvedLicence,
        registrationStatus,
        listingLimit,
        storedPhone,
        storedWhatsapp,
        email || null,
        districtsCovered,
        specializations,
        nin || null,
        cleanText(body.area_certificate_url) || null,
        identityDocument.name,
        identityDocument.data_url || identityDocument.url || null,
        identityDocument.type || null,
        verificationReason,
        privacyConsentAccepted,
        dataRetentionNoticeAccepted,
        cleanText(body.profile_photo_url) || null,
        cleanText(body.bio) || null
      ]
    );
    // New sign-ups are pending, so this is normally a no-op; it keeps the rule in one place.
    await grantVerifiedTickIfComplete(db, inserted.rows[0]?.id, { source: 'register', actorId: 'agent_self_registration' });

    await logNotification(db, {
      recipientPhone: phone,
      recipientEmail: email,
      channel: 'in_app',
      type: 'new_broker_verification_request',
      status: 'logged',
      payloadSummary: {
        agent_id: inserted.rows[0]?.id,
        full_name: fullName,
        company_name: cleanText(body.company_name) || null,
        districts_covered: districtsCovered,
        national_id_document_uploaded: Boolean(identityDocument),
        privacy_consent_accepted: privacyConsentAccepted,
        data_retention_notice_accepted: dataRetentionNoticeAccepted
      }
    });

    return res.status(201).json({ ok: true, data: inserted.rows[0] });
  } catch (error) {
    if (error.code === '23505') {
      const taken = takenFromDbError(error);
      if (taken) return res.status(409).json(taken);
      return res.status(409).json({ ok: false, error: 'Licence number or contact already registered' });
    }
    return next(error);
  }
});

module.exports = router;
module.exports.buildAgentProfileEnquiry = buildAgentProfileEnquiry;
