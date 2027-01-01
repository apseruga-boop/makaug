const { recordContactEvent, eventFromRequest } = require('../services/contactEventService');
const { keepPendingModerationFields, keepPendingBlockedReason } = require('../utils/keepPendingModeration');
const {
  evaluatePendingAgentApproval,
  loadLinkedAgentStatus,
  pendingAgentOverrideRequest,
  PENDING_AGENT_OVERRIDE_ACTION
} = require('../utils/listingApprovalAgentGuard');
const { moderationActorLabel, moderationNotesForApproval, moderationNotesForRejection } = require('../utils/moderationNotes');
const { patchAsksForShortStay, movePropertyToShortStay } = require('../services/moderationMoveToShortStay');
const { autoPinForApproval, correctedPinForNewListing } = require('../services/listingCoordinateRepairService');
const { placeIdAtApproval, placeIdForReviewSave, placeOfListing } = require('../services/listingPlaceIdService');
const { foundOnlinePropertySql, shufflePriorityRequested, shufflePriorityOrderSql } = require('../utils/foundOnlineSql');
const {
  approvedSignedUpAgentListingSql,
  featuredAgentDailyOrderSql,
  featuredAgentDateKey,
  publicFeaturedListingSql,
  publicFeaturedOrderSql
} = require('../utils/featuredAgentSelection');
const { agentFirstOrderSql } = require('../utils/agentFirstRank');
const { publicListingPayload, hideImplausiblePrice } = require('../utils/publicListingPayload');
const { publicSourceAccountName } = require('../utils/sourceAccountName');
const { handOffListingLead, loadListingContact } = require('../services/leadHandoffService');
const { createLeadClickLimiter, createLeadFormLimiter, leadHoneypot } = require('../middleware/leadGuard');
const leadFormLimiter = createLeadFormLimiter();
const leadClickLimiter = createLeadClickLimiter();
const { isLikelyBotRequest } = require('../services/analyticsEventFilter');
const express = require('express');
const jwt = require('jsonwebtoken');

const db = require('../config/database');
const logger = require('../config/logger');
const { sendPhoneOtp } = require('../services/phoneOtpDeliveryService');
const {
  sendOtpEmail,
  sendPropertySubmissionNotification,
  sendSupportEmail
} = require('../services/emailService');
const {
  buildOwnerStatusMessage,
  STAFF_SOURCED_OWNER_CHECKLIST_NOTE,
  isWhatsappEmployeeIntakeListing,
  buildAutomatedListingReview,
  createOwnerEditToken,
  getDirectWhatsAppUrl,
  getOwnerPreviewUrl,
  hashOwnerEditToken,
  isOwnerEditTokenValid,
  normalizeReviewChecklist,
  ownerEditTokenExpiry,
  sendOwnerListingStatusNotifications,
  sendOwnerListingSubmissionNotifications,
  isFoundOnlineListing
} = require('../services/listingModerationService');
const {
  evaluateVideoCaptionApproval,
  persistVideoCaptionResolution,
  MIN_OVERRIDE_REASON
} = require('../services/videoCaptionOcrService');
const { getCachedExternalDuplicateScan } = require('../services/externalDuplicateScanService');
const { captureLearningEvent } = require('../services/aiLearningCaptureService');
const { buildListingReference } = require('../services/listingReferenceService');
const { matchListingToSavedSearches } = require('../services/alertSchedulerService');
const { logNotification, notificationStatusFromDelivery } = require('../services/notificationLogService');
const { logEmailEvent } = require('../services/emailLogService');
const { logWhatsAppMessage } = require('../services/whatsappMessageLogService');
const { createLead, closeOpenListingIntentLeads } = require('../services/leadService');
const { ensurePostVerificationRecords } = require('../services/authFlowService');
const { prepareMediaUrlForStorage } = require('../services/cloudMediaStorageService');
const { effectivePriceUgxSql } = require('../services/fxRateService');
const {
  buildIdentityVerificationExtra,
  listingRequiresIdentityVerification
} = require('../services/listingIdentityDocumentService');
const { hasAdminAccess, requireAdminApiKey, requireListingModerationAccess } = require('../middleware/auth');
const {
  asArray,
  cleanText,
  toNullableInt,
  toNullableFloat,
  isValidEmail,
  isValidPhone
} = require('../middleware/validation');
const {
  canUseAdminOtpOverride,
  isAdminOtpOverrideMatch
} = require('../utils/adminOtpOverride');
const {
  createListingSubmitToken,
  verifyListingSubmitToken
} = require('../utils/listingSubmitOtp');
const { parsePagination, toPagination } = require('../utils/pagination');
const { publicLandSizeLabel, priceUnitCaption, computedListingTotal, listingPriceFacts, storedPriceUnit } = require('../utils/listingLandPrice');
const { DISTRICTS, UNIVERSITIES, LISTING_TYPES, PROPERTY_STATUSES } = require('../utils/constants');
const {
  isPublicLivePropertyStatus,
  publicLivePropertyStatusSql
} = require('../utils/publicInventoryStatus');
const { publicStaleAvailabilitySql } = require('../services/agentBookingService');
const {
  DEFAULT_SEARCH_RADIUS_MILES,
  buildHaversineSql,
  kmToMiles,
  normalizeRadiusKm,
  isPointInUganda,
  roundLocationForAnalytics
} = require('../services/locationSearchService');
const {
  buildUgNlisLandVerificationPack,
  sanitizeUgNlisLandVerificationFields
} = require('../services/ugnlisLandVerificationService');
const {
  landTitleAvailabilityLabel,
  normalizeLandTitleAvailability,
  publicLandTitleAvailabilityLabel
} = require('../utils/landTitleAvailability');
const {
  cleanPublicListingCopy,
  redactThirdPartyPublicText,
  buildThirdPartyPublicTitle,
  buildThirdPartyPublicSummary,
  isFoundOnlinePublicRow,
  filterPublicAmenities,
  publicContactLabelFor,
  publicCopyReviewed,
  foundOnlinePublicNotice,
  cleanListingTitle
} = require('../services/publicListingCopy');
const {
  foundOnlinePublicImages,
  foundOnlinePrimaryImageUrl,
  consentedStaffPrimaryImageLateralSql
} = require('../utils/foundOnlinePublicImages');
const {
  inferNearestUniversityFromListing,
  normalizeUniversityList,
  normalizeUniversityName
} = require('../utils/universityMatcher');
const {
  PUBLIC_INVENTORY_METRICS_MARKER,
  invalidatePublicInventoryMetricsCache,
  loadPublicOpportunitySummary,
  publicLaunchTestListingFastCondition
} = require('../services/publicInventoryMetricsService');
const { loadShortTermPublicCount } = require('../services/shortTermService');
const {
  COMMERCIAL_TRANSACTION_TYPES,
  COMMERCIAL_PROPERTY_TYPES,
  normalizeCommercialTransactionType,
  normalizeCommercialPropertyType,
  commercialMisclassificationWarning,
  publicPropertyTypeLabel
} = require('../utils/commercialClassification');
const { listingPriceQuality, IMPOSSIBLE_PRICE_UGX } = require('../utils/listingPriceQuality');

const { resolveStaffPriceChoice, staffPriceExtraPatch } = require('../utils/staffPriceChoice');
const { listingReferenceQuery } = require('../utils/listingReferenceSearch');
const { pricePlausibility } = require('../utils/pricePlausibility');
const { listingPhotoOrVideoCheck, summariseListingMedia, publicHasPhotoOrVideoSql, NO_REAL_PHOTO_CODE, NO_PHOTO_OR_VIDEO_MESSAGE } = require('../utils/realListingPhoto');
const { publicListingAreaRedirectPath } = require('../services/publicSeoService');
const { listingDataIntegrityReport } = require('../utils/listingDataIntegrity');
const { CANONICAL_PROPERTY_CURRENCY, propertyPriceMetadata, configuredRateToCanonicalCurrency, normalizePricePeriodForWrite, usdOriginalLooksLikeShillings, listingDollarEvidenceText } = require('../utils/propertyPriceCurrency');
const {
  HUMAN_APPROVAL_OVERRIDE_MARKER,
  HUMAN_INTEGRITY_OVERRIDE_MARKER,
  HUMAN_INTEGRITY_OVERRIDE_NOTE,
  humanApprovalOverrideAccess
} = require('../utils/humanIntegrityOverride');
const {
  LISTING_EXTRA_TIMESTAMP_FIELDS,
  normalizeListingTimestampFields,
  normalizeListingTimestampValue
} = require('../utils/listingTimestamp');
const {
  PROVINCES,
  areaTextMatchesCanonicalLocation,
  canonicalLocationByKey,
  canonicalDisplayLocationForRow,
  canonicalLocationForRow,
  canonicalizeLocationRows,
  canonicalizeUgandaLocation,
  canonicalLocationOptions,
  canonicalLocationRollupCounts,
  canonicalLocationSearchScope,
  inAreaKeysForSelectedLocations,
  canonicalLocationSuggestions,
  crossDistrictStaffLocationHints,
  resolveCanonicalUgandaLocation,
  normalizeDistrict,
  normalizeLocationKey
} = require('../utils/locationRegistry');
const { simplifyPublicTypeaheadSuggestions } = require('../utils/publicLocationTypeahead');
const {
  shouldRankInAreaFirst,
  inAreaPredicateSql,
  publicInAreaFirstOrderSql
} = require('../utils/publicInAreaFirstRank');
const { regionForDistrict } = require('../utils/ugandaLocationHierarchy');
const { kampalaTownsForArea } = require('../utils/kampalaDivisions');

const { DUPLICATE_CANDIDATES_SQL, classifyDuplicates, duplicateCandidateParams } = require('../utils/duplicateEvidence');
const router = express.Router();
const ACTIVE_COUNTRY_CODE = String(process.env.COUNTRY_CODE || 'UG').trim().toUpperCase();
const IS_SOUTH_AFRICA = ACTIVE_COUNTRY_CODE === 'ZA';
const ACTIVE_COUNTRY_NAME = IS_SOUTH_AFRICA ? 'South Africa' : 'Uganda';
const ACTIVE_REGION_LABEL = IS_SOUTH_AFRICA ? 'province' : 'district';
const ACTIVE_PRIMARY_REGIONS = IS_SOUTH_AFRICA ? (PROVINCES || []) : DISTRICTS;
const ACTIVE_PRICE_CURRENCIES = IS_SOUTH_AFRICA ? ['ZAR', 'USD', 'EUR', 'GBP'] : ['UGX', 'USD'];
const ACTIVE_BRAND_NAME = IS_SOUTH_AFRICA ? 'seshaikhaya' : 'makaug';
const ACTIVE_PUBLIC_DOMAIN = IS_SOUTH_AFRICA ? 'seshaikhaya.com' : 'makaug.com';
const ACTIVE_PUBLIC_BRAND_LABEL = IS_SOUTH_AFRICA ? ACTIVE_PUBLIC_DOMAIN : 'Makaug';
const activeRegionForDistrict = (district) => IS_SOUTH_AFRICA ? cleanText(district) : regionForDistrict(district);
const LAUNCH_SEED_LISTING_MARKERS = ['SOFT LAUNCH TEST - DELETE', 'QA TEST - DELETE'];
const LAUNCH_DUMMY_LISTING_TITLES = new Set(['sdgsdgd', 'sgsgsgsgs']);
const PUBLIC_LOCATION_SUGGEST_CACHE_TTL_MS = 5 * 60 * 1000;
const publicLocationSuggestCache = new Map();
const publicLocationSuggestInflight = new Map();


function resolvedDataIntegrityReview(review = {}, actorId = null) {
  const issues = Array.isArray(review.issues) ? review.issues : [];
  return {
    ...review,
    ok: true,
    issues: [],
    issue_codes: [],
    resolved_issues: issues,
    resolved_at: new Date().toISOString(),
    resolved_by: actorId || null
  };
}

function readPositiveIntegerEnv(names, fallback) {
  for (const name of names) {
    const value = Number(process.env[name]);
    if (Number.isFinite(value) && value > 0) return Math.floor(value);
  }
  return fallback;
}

function isPublicTikTokProfileUrl(value = '') {
  try {
    const url = new URL(String(value || '').trim());
    if (!/^(?:www\.)?tiktok\.com$/i.test(url.hostname)) return false;
    return /^\/@[^/]+\/?$/i.test(url.pathname);
  } catch (error) {
    return false;
  }
}

function isPublicTikTokVideoUrl(value = '') {
  try {
    const url = new URL(String(value || '').trim());
    if (!/(?:^|\.)tiktok\.com$/i.test(url.hostname)) return false;
    return /\/@[^/]+\/video\/\d+/i.test(url.pathname) || /^\/(?:t|v)\//i.test(url.pathname);
  } catch (error) {
    return false;
  }
}

const PUBLIC_PROPERTIES_CACHE_TTL_MS = readPositiveIntegerEnv(
  ['PUBLIC_PROPERTIES_CACHE_TTL_MS'],
  3 * 60 * 1000
);
const PUBLIC_PROPERTIES_CACHE_MAX_AGE_SECONDS = Math.max(1, Math.floor(PUBLIC_PROPERTIES_CACHE_TTL_MS / 1000));
const PUBLIC_PROPERTIES_CACHE_STALE_SECONDS = 300;
const PUBLIC_PROPERTIES_CACHE_MAX_ENTRIES = 120;
const PUBLIC_PROPERTIES_CACHE_MAX_BYTES = 8 * 1024 * 1024;
let publicPropertiesCacheBytes = 0;
const PUBLIC_PROPERTIES_CACHE_REFRESH_AGENT = 'makaug-public-inventory-cache-warmup';
const PUBLIC_LOCATION_SEARCH_PERFORMANCE_MARKER = 'properties-location-search-cache-key-20260725';
const PUBLIC_PROPERTIES_CACHE_IGNORED_QUERY_KEYS = new Set([
  'cache_refresh',
  'cacheRefresh',
  'deploy_probe',
  'v',
  '_',
  '_cb',
  'cb'
]);
const publicPropertiesResponseCache = new Map();

function runPublicInventoryFollowup(task, label, context = {}) {
  Promise.resolve()
    .then(task)
    .catch((error) => {
      logger.warn(label, { ...context, message: error.message });
    });
}

// One log line per decision, with the milliseconds spent in each step, so a
// slow Approve/Reject can be read from the Render logs afterwards.
function createDecisionTiming(context = {}) {
  const started = Date.now();
  const steps = [];
  let last = started;
  let finished = false;
  const state = { ...context };
  return {
    mark(step) {
      const now = Date.now();
      steps.push({ step, ms: now - last });
      last = now;
    },
    annotate(extra = {}) {
      Object.assign(state, extra);
    },
    finish(extra = {}) {
      if (finished) return null;
      finished = true;
      const payload = {
        ...state,
        ...extra,
        total_ms: Date.now() - started,
        steps
      };
      logger.info('Listing decision timing', payload);
      return payload;
    }
  };
}

function publicPropertiesCacheControl() {
  return `public, max-age=${PUBLIC_PROPERTIES_CACHE_MAX_AGE_SECONDS}, s-maxage=${PUBLIC_PROPERTIES_CACHE_MAX_AGE_SECONDS}, stale-while-revalidate=${PUBLIC_PROPERTIES_CACHE_STALE_SECONDS}`;
}

function setPublicPropertiesCacheHeaders(res, cacheable = true) {
  const value = cacheable ? publicPropertiesCacheControl() : 'no-store';
  res.removeHeader('Set-Cookie');
  res.set('Cache-Control', value);
  if (!cacheable) {
    res.removeHeader('CDN-Cache-Control');
    res.removeHeader('Cloudflare-CDN-Cache-Control');
    return;
  }
  res.set('CDN-Cache-Control', value);
  res.set('Cloudflare-CDN-Cache-Control', value);
}

function publicPropertiesCacheKey(req) {
  const query = req.query || {};
  const normalized = new Map();
  for (const [rawKey, rawValue] of Object.entries(query)) {
    const key = String(rawKey);
    if (PUBLIC_PROPERTIES_CACHE_IGNORED_QUERY_KEYS.has(key)) continue;
    if (['area', 'search', 'query'].includes(key)) continue;
    if (['listing_type', 'type', 'category'].includes(key)) continue;
    if (['status', 'public_only', 'publicOnly'].includes(key)) continue;
    if (['include_summary', 'includeSummary', 'summary'].includes(key)) {
      normalized.set('include_summary', parseBooleanLike(rawValue, true) ? '1' : '0');
      continue;
    }
    if (['featured', 'is_featured', 'isFeatured'].includes(key)) {
      normalized.set('featured', parseBooleanLike(rawValue, false) ? '1' : '0');
      continue;
    }
    normalized.set(key, Array.isArray(rawValue) ? rawValue.map(String).sort().join(',') : String(rawValue));
  }
  const area = cleanText(query.area || query.search || query.query);
  const listingType = normalizeListingType(query.listing_type || query.type || query.category);
  normalized.set('status', cleanText(query.status || 'approved').toLowerCase());
  normalized.set('public_only', '1');
  if (area) normalized.set('area', normalizePublicSearchNeedle(area));
  if (listingType) normalized.set('listing_type', listingType);
  const { page, limit } = parsePagination(query);
  normalized.set('page', String(page));
  normalized.set('limit', String(limit));
  if (!normalized.has('include_summary')) normalized.set('include_summary', '1');
  const entries = Array.from(normalized.entries()).sort(([a], [b]) => a.localeCompare(b));
  return entries.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&') || 'default';
}

function isPublicCacheRefreshRequest(req) {
  if (!parseBooleanLike(req.query.cache_refresh || req.query.cacheRefresh, false)) return false;
  return String(req.get('user-agent') || '').includes(PUBLIC_PROPERTIES_CACHE_REFRESH_AGENT);
}

// Stampede guard (12 Dec 2026 outage): a cache miss costs the database about 1.8 s of CPU
// (list 1.25 s + count 0.5 s for "kampala" on a 0.5-CPU database). Identical requests that
// arrive while one is already building share that build instead of each running it, and an
// entry up to 5 minutes past its TTL is served while that one rebuild runs.
const PUBLIC_PROPERTIES_STALE_SERVE_MS = 5 * 60 * 1000;
const PUBLIC_PROPERTIES_BUILD_WAIT_MS = 8000;
const publicPropertiesBuilds = new Map();

function getPublicPropertiesCache(req) {
  const key = publicPropertiesCacheKey(req);
  const cached = publicPropertiesResponseCache.get(key);
  if (!cached) return { key, payload: null, stalePayload: null };
  const age = Date.now() - cached.createdAt;
  if (age > PUBLIC_PROPERTIES_CACHE_TTL_MS) {
    if (age > PUBLIC_PROPERTIES_CACHE_TTL_MS + PUBLIC_PROPERTIES_STALE_SERVE_MS) {
      publicPropertiesResponseCache.delete(key);
      return { key, payload: null, stalePayload: null };
    }
    return { key, payload: null, stalePayload: cached.payload };
  }
  return { key, payload: cached.payload, stalePayload: null };
}

// The build in flight for this key, if any.
function publicPropertiesBuildFor(key) {
  return key ? publicPropertiesBuilds.get(key) || null : null;
}

// Mark this request as the one building key; ends when the response is sent.
function startPublicPropertiesBuild(key, res) {
  if (!key || publicPropertiesBuilds.has(key)) return;
  let done;
  const promise = new Promise((resolve) => { done = resolve; });
  const entry = { promise, done };
  publicPropertiesBuilds.set(key, entry);
  const finish = () => {
    if (publicPropertiesBuilds.get(key) === entry) publicPropertiesBuilds.delete(key);
    done();
  };
  res.once('finish', finish);
  res.once('close', finish);
}

async function waitForPublicPropertiesBuild(key) {
  const build = publicPropertiesBuildFor(key);
  if (!build) return null;
  let timer;
  await Promise.race([build.promise, new Promise((resolve) => { timer = setTimeout(resolve, PUBLIC_PROPERTIES_BUILD_WAIT_MS); })]);
  clearTimeout(timer);
  const cached = publicPropertiesResponseCache.get(key);
  if (cached && (Date.now() - cached.createdAt) <= PUBLIC_PROPERTIES_CACHE_TTL_MS) return cached.payload;
  return null;
}

function setPublicPropertiesCache(key, payload) {
  if (!key || !payload) return;
  let size = 0;
  try {
    size = Buffer.byteLength(JSON.stringify(payload));
  } catch (_error) {
    return;
  }
  if (!size || size > PUBLIC_PROPERTIES_CACHE_MAX_BYTES) return;
  const previous = publicPropertiesResponseCache.get(key);
  if (previous) {
    publicPropertiesCacheBytes -= previous.bytes || 0;
    publicPropertiesResponseCache.delete(key);
  }
  publicPropertiesResponseCache.set(key, { createdAt: Date.now(), payload, bytes: size });
  publicPropertiesCacheBytes += size;
  while (
    (publicPropertiesResponseCache.size > PUBLIC_PROPERTIES_CACHE_MAX_ENTRIES
      || publicPropertiesCacheBytes > PUBLIC_PROPERTIES_CACHE_MAX_BYTES)
    && publicPropertiesResponseCache.size
  ) {
    const oldestKey = publicPropertiesResponseCache.keys().next().value;
    if (!oldestKey) break;
    publicPropertiesCacheBytes -= publicPropertiesResponseCache.get(oldestKey)?.bytes || 0;
    publicPropertiesResponseCache.delete(oldestKey);
  }
  if (publicPropertiesCacheBytes < 0) publicPropertiesCacheBytes = 0;
}

// After a moderation decision: the public inventory, the SSR listing cache, and
// the staff dashboard (its header count and lists are cached per moderator, so
// an approval left "Pending Review 22" on screen until the cache expired).
function clearModerationDecisionCaches(reason) {
  clearPublicPropertiesCache(reason);
  try {
    require('./staff').clearStaffFastDashboardCache();
  } catch (error) {
    logger.warn('Staff dashboard cache clear failed', { reason, message: error.message });
  }
}

// A listing going live, or leaving the live set, is worth an IndexNow ping.
// Fire-and-forget: it never throws and never delays the moderation response.
function notifyIndexNowOnStatusChange(current = {}, listing = {}, nextStatus = '') {
  if (nextStatus !== 'approved' && current.status !== 'approved') return;
  if (nextStatus === current.status) return;
  require('../services/indexNowService').notifyListing({ ...current, ...listing });
  if (nextStatus === 'approved') {
    const approvedId = listing.id || current.id;
    if (approvedId) {
      require('../services/leadDeskService').onListingApproved(db, approvedId).catch((err) => {
        logger.warn('Lead desk auto-match on listing approval failed', { property_id: approvedId, error: err.message });
      });
    }
  }
}

function clearPublicPropertiesCache(reason = 'public_inventory_changed') {
  // The server-rendered /property/:id page has its own listing cache.
  try {
    require('../services/publicSeoRenderService').clearSeoListingCache();
  } catch (error) {
    logger.warn('SEO listing cache clear failed', { reason, message: error.message });
  }
  if (!publicPropertiesResponseCache.size) return;
  const entries = publicPropertiesResponseCache.size;
  publicPropertiesResponseCache.clear();
  publicPropertiesCacheBytes = 0;
  logger.info('Cleared public properties response cache', { reason, entries });
}

function addFilter(filters, values, clause, ...vals) {
  let prepared = clause;
  vals.forEach((v) => {
    values.push(v);
    prepared = prepared.replace('?', `$${values.length}`);
  });
  filters.push(prepared);
}

function isTransientPublicPropertyDatabaseError(error = {}) {
  if (['POOL_TIMEOUT', 'ETIMEDOUT', 'ECONNRESET', '53300', '57P01', '57P02', '57P03', '08000', '08003', '08006'].includes(error.code)) {
    return true;
  }
  return /client acquisition timed out|connection timeout|connection terminated|timeout exceeded/i.test(
    String(error.message || '')
  );
}

function sendPublicPropertySearchUnavailable(res, error = {}) {
  if (!isTransientPublicPropertyDatabaseError(error)) return false;
  setPublicPropertiesCacheHeaders(res, false);
  res.set('Retry-After', '2');
  res.status(503).json({
    ok: false,
    error: 'Property search is temporarily unavailable. Please try again.',
    code: 'property_search_temporarily_unavailable',
    retryable: true
  });
  return true;
}

async function withPublicPropertyDatabaseRetry(operation) {
  try {
    return await operation();
  } catch (error) {
    if (!isTransientPublicPropertyDatabaseError(error)) throw error;
    await new Promise((resolve) => setTimeout(resolve, 125));
    return operation();
  }
}

function normalizeListingOrigin(value = '') {
  const origin = cleanText(value).toLowerCase().replace(/[\s-]+/g, '_');
  const aliases = {
    found: 'found_online',
    online: 'found_online',
    sourced: 'found_online',
    owner: 'private',
    privately_listed: 'private',
    broker: 'agent',
    agency: 'agent',
    agent_listed: 'agent'
  };
  const normalized = aliases[origin] || origin;
  return ['found_online', 'private', 'agent'].includes(normalized) ? normalized : '';
}

function listingOriginSql(alias = 'p') {
  const a = alias ? `${alias}.` : '';
  return `(CASE
    WHEN ${foundOnlinePropertySql(alias)} THEN 'found_online'
    WHEN ${a}agent_id IS NOT NULL OR LOWER(COALESCE(${a}lister_type, '')) = 'agent' THEN 'agent'
    ELSE 'private'
  END)`;
}

function normalizePublicSearchNeedle(value = '') {
  return cleanText(value).toLowerCase().replace(/\s+/g, ' ').trim();
}

function addCanonicalLocationSearchFilter(filters, values, scope = {}) {
  if (!IS_SOUTH_AFRICA) {
    const selectedDistrictLocations = (scope.selected || [])
      .filter((location) => location.level === 'district');
    const selectedDistricts = selectedDistrictLocations
      .map((location) => normalizeDistrict(location.district || location.name))
      .filter(Boolean);
    const districtCanonicalPrefixes = selectedDistrictLocations
      .map((location) => `${normalizeLocationKey(location.district || location.name)}:%`)
      .filter((prefix) => prefix !== ':%');
    const canonicalKeys = [...(scope.exact || []), ...(scope.nearby || [])]
      .filter((location) => location.level !== 'district')
      .map((location) => location.key)
      .filter(Boolean);
    const uniqueCanonicalKeys = Array.from(new Set(canonicalKeys));
    if (!uniqueCanonicalKeys.length && !selectedDistricts.length) return false;
    const clauses = [];
    const clauseValues = [];
    if (uniqueCanonicalKeys.length) {
      clauses.push(`COALESCE(p.extra_fields->>'canonical_location_id', '') = ANY(?::text[])`);
      clauseValues.push(uniqueCanonicalKeys);
    }
    if (districtCanonicalPrefixes.length) {
      clauses.push(`COALESCE(p.extra_fields->>'canonical_location_id', '') LIKE ANY(?::text[])`);
      clauseValues.push(Array.from(new Set(districtCanonicalPrefixes)));
    }
    if (selectedDistricts.length) {
      clauses.push(`(
        COALESCE(p.extra_fields->>'canonical_location_id', '') = ''
        AND LOWER(TRIM(COALESCE(p.district, ''))) = ANY(?::text[])
      )`);
      clauseValues.push(selectedDistricts.map((district) => district.toLowerCase()));
    }
    const roadAreaNames = Array.from(new Set((scope.area_names || []).map((name) => String(name || '').trim().toLowerCase()).filter(Boolean)));
    const roadAreaDistricts = Array.from(new Set((scope.area_districts || []).map((name) => String(name || '').trim().toLowerCase()).filter(Boolean)));
    if (roadAreaNames.length && roadAreaDistricts.length) {
      // A corridor is the named places along the road, including rows saved
      // with the area text and no canonical id. It is not the whole district.
      clauses.push(`(
        LOWER(TRIM(SPLIT_PART(COALESCE(p.area, ''), ',', 1))) = ANY(?::text[])
        AND (
          COALESCE(TRIM(p.district), '') = ''
          OR LOWER(TRIM(p.district)) = ANY(?::text[])
        )
      )`);
      clauseValues.push(roadAreaNames, roadAreaDistricts);
    }
    addFilter(filters, values, `(${clauses.join(' OR ')})`, ...clauseValues);
    return true;
  }
  const selected = scope.selected || scope.exact || [];
  const clauses = [];
  const clauseValues = [];
  for (const location of selected) {
    if (IS_SOUTH_AFRICA && location.level === 'province') {
      clauses.push(`COALESCE(p.extra_fields->>'province', p.district, '') = ?`);
      clauseValues.push(location.province || location.name);
    } else if (IS_SOUTH_AFRICA && location.level === 'city') {
      clauses.push(`(COALESCE(p.extra_fields->>'province', p.district, '') = ? AND COALESCE(p.extra_fields->>'city', '') = ?)`);
      clauseValues.push(location.province || location.district, location.city || location.name);
    } else if (location.key) {
      clauses.push(`COALESCE(p.extra_fields->>'canonical_location_id', '') = ?`);
      clauseValues.push(location.key);
    }
  }
  for (const location of scope.nearby || []) {
    if (!location.key) continue;
    clauses.push(`COALESCE(p.extra_fields->>'canonical_location_id', '') = ?`);
    clauseValues.push(location.key);
  }
  if (!clauses.length) return false;
  addFilter(filters, values, `(${clauses.join(' OR ')})`, ...clauseValues);
  return true;
}

function parseCanonicalLocationKeys(query = {}) {
  const rawValues = [
    ...asArray(query.location_ids),
    ...asArray(query.location_id),
    ...asArray(query.locations)
  ];
  return Array.from(new Set(
    rawValues
      .flatMap((value) => String(value || '').split(','))
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean)
  )).slice(0, 5);
}

function publicLocationMatchForRow(row = {}, scope = {}) {
  const canonical = canonicalLocationForRow(row);
  if (!canonical) return null;
  const selectedKeys = new Set((scope.selected || []).map((location) => location.key));
  const exactKeys = new Set((scope.exact || []).map((location) => location.key));
  const nearbyByKey = new Map((scope.nearby || []).map((location) => [location.key, location]));
  if (selectedKeys.has(canonical.key)) {
    return { type: 'exact', label: canonical.name, canonical_location_id: canonical.key };
  }
  const inAreaKeys = new Set(scope.in_area_keys || []);
  const inAreaPrefixes = Array.isArray(scope.in_area_prefixes) ? scope.in_area_prefixes : [];
  if (inAreaKeys.has(canonical.key) || inAreaPrefixes.some((prefix) => String(canonical.key || '').startsWith(prefix))) {
    return { type: 'exact', label: canonical.name, canonical_location_id: canonical.key };
  }
  const parent = (scope.selected || []).find((location) => {
    if (!IS_SOUTH_AFRICA) return false;
    if (location.level === 'province') return canonical.province === location.province;
    if (location.level === 'city') {
      return canonical.province === location.province && canonical.city === location.city;
    }
    return false;
  });
  if (parent) {
    return { type: 'descendant', label: canonical.name, canonical_location_id: canonical.key };
  }
  if (nearbyByKey.has(canonical.key)) {
    return {
      type: 'nearby',
      label: `Nearby · ${canonical.name}`,
      canonical_location_id: canonical.key,
      distance_km: nearbyByKey.get(canonical.key).distance_km
    };
  }
  if (exactKeys.has(canonical.key)) {
    return { type: 'descendant', label: canonical.name, canonical_location_id: canonical.key };
  }
  return null;
}


function publicLocationSearchMeta(scope = {}, nearbyKm = 0, extras = {}) {
  if (!scope.selected || !scope.selected.length) return null;
  return {
    canonical: true,
    selected: scope.selected.map((location) => ({
      id: location.key,
      name: location.name,
      district: location.district,
      level: location.level
    })),
    nearby_km: nearbyKm,
    ...(Array.isArray(scope.nearby) ? {
      nearby_locations: scope.nearby.map((location) => ({
        id: location.key,
        name: location.name,
        district: location.district,
        distance_km: location.distance_km
      }))
    } : {}),
    ...extras
  };
}

function isLaunchSeedListing(row = {}) {
  const title = String(row.title || '');
  const normalizedTitle = title.trim().toLowerCase();
  const description = String(row.description || '');
  const extraText = (() => {
    try {
      return typeof row.extra_fields === 'string'
        ? row.extra_fields
        : JSON.stringify(row.extra_fields || {});
    } catch (_) {
      return '';
    }
  })();
  const publicTrainingDemoText = [
    title,
    description,
    row.source,
    row.listed_via,
    row.lister_name,
    row.moderation_notes,
    row.moderation_reason,
    extraText
  ].filter(Boolean).join(' ');
  return LAUNCH_DUMMY_LISTING_TITLES.has(normalizedTitle)
    || LAUNCH_SEED_LISTING_MARKERS.some((marker) => title.includes(marker) || description.includes(marker))
    || /\bmakaug training\b|\btraining visibility\b|\bvisibility check\b|\bstock unsplash\b|\bdemo listing\b|\bqa test\b|\btest zone\b|\bsoft_launch\b|\blaunch_proof\b/i.test(publicTrainingDemoText);
}

function addPublicLaunchSeedFilter(filters, values) {
  filters.push(`NOT ${publicLaunchTestListingFastCondition('p')}`);
}

// Same predicate the anonymous approved list uses for homepage, /for-sale,
// /to-rent and /land (no area, price or other extra filters). Kept beside
// listPropertiesHandler so a warmup fills the cache key those pages request.
function publicCategoryOpportunityQuery(listingType = '') {
  const filters = [];
  const values = [];
  addPublicLaunchSeedFilter(filters, values);
  filters.push(publicHasPhotoOrVideoSql('p'));
  if (listingType && LISTING_TYPES.includes(listingType)) {
    if (listingType === 'student') {
      addFilter(filters, values, 'p.listing_type IN (?, ?)', 'student', 'students');
    } else {
      addFilter(filters, values, 'p.listing_type = ?', listingType);
    }
  }
  filters.push(publicLivePropertyStatusSql('p'));
  const staleAvailability = publicStaleAvailabilitySql('p');
  if (staleAvailability) filters.push(staleAvailability);
  return { where: `WHERE ${filters.join(' AND ')}`, values };
}

function mainPublicOpportunityCountQueries() {
  const timeoutMs = 4000;
  return [
    { label: 'homepage', timeoutMs, includeShortTerm: true, ...publicCategoryOpportunityQuery('') },
    { label: 'for-sale', timeoutMs, ...publicCategoryOpportunityQuery('sale') },
    { label: 'to-rent', timeoutMs, ...publicCategoryOpportunityQuery('rent') },
    { label: 'land', timeoutMs, ...publicCategoryOpportunityQuery('land') }
  ];
}

function normalizeListingType(type) {
  const t = cleanText(type).toLowerCase();
  if (t === 'students') return 'student';
  return t;
}

function statusListingPatchFromBody(body = {}) {
  const candidate = body.listing && typeof body.listing === 'object'
    ? body.listing
    : (body.listing_patch && typeof body.listing_patch === 'object'
      ? body.listing_patch
      : (body.listingPatch && typeof body.listingPatch === 'object' ? body.listingPatch : null));
  if (!candidate || Array.isArray(candidate)) return {};
  return candidate;
}

async function applyStatusListingPatchBeforeModeration(req, propertyId, existing = {}, rawPatch = {}) {
  const incomingPatch = normalizeListingTimestampFields(statusListingPatchFromBody({ listing: rawPatch }));
  if (!Object.keys(incomingPatch).length) return { changed_fields: [], property: existing };
  // Approval still normalizes other price states as before. Protect a USD
  // Price on application listing when the approval form repeats its price.
  const usdPoa = String(existing.price_currency || '').trim().toUpperCase() === 'USD'
    && existing.price_on_application === true;
  const priceInput = usdPoa
    ? require('../utils/staffUnchangedPrice').withoutUnchangedStaffPrice(existing, incomingPatch)
    : { patch: incomingPatch, preserve: false };
  const patch = priceInput.patch;
  if (!Object.keys(patch).length) return { changed_fields: [], property: existing };
  const validateError = (message, details = []) => {
    const error = new Error(message);
    error.status = 400;
    error.details = details.length ? details : undefined;
    return error;
  };
  if (!Object.prototype.hasOwnProperty.call(patch, 'listing_type')) {
    const alias = patch.listingType ?? patch.type ?? patch.category;
    if (alias != null) patch.listing_type = alias;
  }
  if (!Object.prototype.hasOwnProperty.call(patch, 'price_period')) {
    const alias = patch.pricePeriod ?? patch.period;
    if (alias != null) patch.price_period = alias;
  }
  if (!Object.prototype.hasOwnProperty.call(patch, 'transaction_type')) {
    const alias = patch.transactionType ?? patch.commercial_mode ?? patch.commercial_intent;
    if (alias != null) patch.transaction_type = alias;
  }
  const effectiveListingType = normalizeListingType(patch.listing_type || existing.listing_type);
  if (effectiveListingType === 'commercial' && Object.prototype.hasOwnProperty.call(patch, 'property_type')) {
    patch.property_type = normalizeCommercialPropertyType(patch.property_type, {
      title: patch.title || existing.title,
      description: patch.description || existing.description
    });
  }
  // Same rule as Preview & edit: a POA tick with a blank canonical price, or
  // the POA period, must not be turned back into a price by currency conversion.
  // Rental periods have no POA option, so rentals use the checkbox.
  const { positiveCanonicalPrice } = require('../utils/staffPriceChoice');
  const requestedPeriod = String(patch.price_period || '').trim().toLowerCase();
  const poaRequestedNow = (requestedPeriod !== '' && normalizePricePeriodForWrite(requestedPeriod) === 'poa')
    || (Object.prototype.hasOwnProperty.call(patch, 'price_on_application')
      && ['true', '1', 'yes', 'on'].includes(String(patch.price_on_application).trim().toLowerCase())
      && positiveCanonicalPrice(patch.price) == null);
  const sourceCurrencyInput = patch.price_original_currency ?? patch.price_currency;
  const requestedSourceCurrency = String(sourceCurrencyInput ?? existing.price_original_currency ?? '').trim().toUpperCase();
  let retainedUsdOriginal = null;
  if (poaRequestedNow && requestedSourceCurrency === 'USD') {
    const suppliedUsd = toNullableFloat(patch.price_original);
    if (suppliedUsd != null && suppliedUsd > 0) retainedUsdOriginal = suppliedUsd;
    else if (!Object.prototype.hasOwnProperty.call(patch, 'price_original')) {
      retainedUsdOriginal = require('../utils/listingSourcePrice').retainedUsdSourceAmount(existing);
    }
  }
  if (sourceCurrencyInput != null) {
    const sourceCurrency = cleanText(sourceCurrencyInput).toUpperCase();
    if (!ACTIVE_PRICE_CURRENCIES.includes(sourceCurrency)) {
      throw validateError(`price_original_currency must be ${ACTIVE_PRICE_CURRENCIES.join(', ')}`);
    }
    patch.price_currency = CANONICAL_PROPERTY_CURRENCY;
    patch.price_original_currency = sourceCurrency;
    // Only convert when this request gives both the currency and the original
    // amount. Re-deriving from a stored "original" turned UGX figures saved as
    // USD into trillions (e.g. USh 3,230,000,000,000,000,000).
    const originalSuppliedNow = Object.prototype.hasOwnProperty.call(patch, 'price_original')
      && toNullableFloat(patch.price_original) > 0;
    if (poaRequestedNow && sourceCurrency === 'USD' && !originalSuppliedNow) {
      // No USD amount was supplied; an empty canonical price must not switch
      // this POA listing's source currency to shillings.
      patch.price_original = retainedUsdOriginal;
    } else if (sourceCurrency !== CANONICAL_PROPERTY_CURRENCY && !originalSuppliedNow) {
      if (Object.prototype.hasOwnProperty.call(patch, 'price')) {
        // A price on its own is a shilling figure: never store it as a USD original.
        patch.price_original_currency = CANONICAL_PROPERTY_CURRENCY;
        patch.price_original = toNullableFloat(patch.price);
        patch.price_fx_rate_ugx = null;
        patch.price_fx_as_of = null;
      } else {
        throw validateError(`Give the original ${sourceCurrency} amount together with the currency to convert it`);
      }
    } else if (sourceCurrency !== CANONICAL_PROPERTY_CURRENCY) {
      const originalAmount = toNullableFloat(patch.price_original);
      const fxRate = toNullableFloat(patch.price_fx_rate_ugx ?? existing.price_fx_rate_ugx) || configuredRateToCanonicalCurrency(sourceCurrency);
      // Above USD 3,000,000 is allowed only when the listing text writes that
      // same figure as dollars and the shilling value is sensible.
      if (sourceCurrency === 'USD' && CANONICAL_PROPERTY_CURRENCY === 'UGX' && usdOriginalLooksLikeShillings(
        originalAmount,
        listingDollarEvidenceText(existing, patch),
        {
          category: patch.listing_type || existing.listing_type,
          transactionType: patch.transaction_type || existing.transaction_type,
          pricePeriod: patch.price_period || existing.price_period,
          convertedUgx: fxRate > 0 ? originalAmount * fxRate : undefined
        }
      )) {
        throw validateError('A USD amount above 3,000,000 looks like a shilling price. Enter it as UGX instead.');
      }
      if (!(originalAmount > 0) || !(fxRate > 0)) {
        throw validateError(`A positive original ${sourceCurrency} amount and ${CANONICAL_PROPERTY_CURRENCY} FX rate are required`);
      }
      if (poaRequestedNow) patch.price = null;
      else patch.price = Math.round(originalAmount * fxRate);
      patch.price_original = originalAmount;
      patch.price_fx_rate_ugx = fxRate;
      patch.price_fx_as_of = normalizeListingTimestampValue(
        patch.price_fx_as_of ?? existing.price_fx_as_of ?? new Date(),
        'price_fx_as_of'
      );
    } else if (Object.prototype.hasOwnProperty.call(patch, 'price')) {
      patch.price_original = toNullableFloat(patch.price);
      patch.price_fx_rate_ugx = null;
      patch.price_fx_as_of = null;
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'price') && toNullableFloat(patch.price) > IMPOSSIBLE_PRICE_UGX) {
    throw validateError('That price is over UGX 1 trillion. Please check the number.');
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'price_period')) {
    patch.price_period = normalizePricePeriodForWrite(patch.price_period);
    // C20: choosing "Price on application" as the period is a POA listing.
    if (patch.price_period === 'poa') patch.price_on_application = true;
  }
  // A typed canonical amount wins over a POA checkbox left on from a null price.
  if (poaRequestedNow) {
    patch.price = null;
    patch.price_on_application = true;
  }
  const priceChoice = resolveStaffPriceChoice(patch);
  Object.assign(patch, priceChoice.patch);
  if (poaRequestedNow && requestedSourceCurrency === 'USD') {
    // Keep the source figure for staff while the public price stays POA.
    // The moderator picked USD, so the stored currency is USD, also when no
    // USD amount was given.
    patch.price_currency = 'USD';
    patch.price_original_currency = 'USD';
    patch.price_original = retainedUsdOriginal;
  }
  if (priceChoice.mode === 'amount' && (patch.price_original_currency || CANONICAL_PROPERTY_CURRENCY) === CANONICAL_PROPERTY_CURRENCY) {
    patch.price_original = patch.price;
    patch.price_fx_rate_ugx = null;
    patch.price_fx_as_of = null;
  }
  // C17: a price above the plausibility bounds can't be saved; fix the number
  // or choose Price on application.
  if (Object.prototype.hasOwnProperty.call(patch, 'price') && patch.price != null && patch.price_on_application !== true) {
    const plausibility = pricePlausibility({
      listing_type: patch.listing_type || existing.listing_type,
      transaction_type: patch.transaction_type || existing.transaction_type,
      price_period: patch.price_period || existing.price_period,
      price: toNullableFloat(patch.price)
    });
    if (plausibility.reason === 'price_above_plausible_bounds') {
      throw validateError(`That price is outside the plausible range for this listing (up to UGX ${plausibility.bounds[1].toLocaleString('en-UG')}${plausibility.kind.includes('monthly') ? ' a month' : ''}). Check the number, or choose Price on application.`);
    }
  }

  // A review form opened before the description fix can still post the one-line
  // offer summary the old editor showed. If the stored description is longer
  // and is not pasted advert copy, keep it (29 Dec 2026).
  if (Object.prototype.hasOwnProperty.call(patch, 'description')) {
    const { isOneLineOfferSummary, staffWroteDescription } = require('../utils/pastedListingCopy');
    const incoming = cleanText(patch.description);
    const stored = String(existing.description || '').trim();
    if (incoming && isOneLineOfferSummary(incoming) && stored.length > incoming.length + 40
      && !/[\n*]/.test(stored) && !staffWroteDescription(existing)) {
      patch.description = stored;
    }
  }

  const setParts = [];
  const values = [propertyId];
  const changed = [];
  const add = (column, value, cast = '') => {
    values.push(value);
    setParts.push(`${column} = $${values.length}${cast}`);
    changed.push(column);
  };
  const fieldMap = {
    title: (value) => cleanText(value),
    description: (value) => cleanText(value),
    listing_type: (value) => {
      const listingType = normalizeListingType(value);
      if (listingType && !LISTING_TYPES.includes(listingType)) {
        throw validateError('listing_type must be sale, rent, land, commercial, or student');
      }
      return listingType;
    },
    area: (value) => cleanText(value),
    district: (value) => {
      const district = cleanText(value);
      if (district && !ACTIVE_PRIMARY_REGIONS.includes(district)) {
        throw validateError(`${ACTIVE_REGION_LABEL} must be one of ${ACTIVE_COUNTRY_NAME}'s valid ${ACTIVE_REGION_LABEL}s`);
      }
      return district;
    },
    address: (value) => cleanText(value) || null,
    price: (value) => toNullableInt(value),
    price_currency: () => CANONICAL_PROPERTY_CURRENCY,
    price_original_currency: (value) => cleanText(value).toUpperCase() || CANONICAL_PROPERTY_CURRENCY,
    price_original: (value) => toNullableFloat(value),
    price_fx_rate_ugx: (value) => toNullableFloat(value),
    price_fx_as_of: (value) => cleanText(value) || null,
    price_on_application: (value) => parseBooleanLike(value, false),
    price_period: (value) => cleanText(value) || null,
    transaction_type: (value) => {
      const transactionType = normalizeCommercialTransactionType(value);
      if (value && !transactionType) {
        throw validateError('transaction_type must be rent or sale');
      }
      return transactionType || null;
    },
    property_type: (value) => cleanText(value) || null,
    title_type: (value) => cleanText(value) || null,
    bedrooms: (value) => toNullableInt(value),
    bathrooms: (value) => toNullableInt(value),
    lister_name: (value) => cleanText(value) || null,
    lister_phone: (value) => {
      const phone = normalizePhone(value) || null;
      if (phone && !isValidPhone(phone)) throw validateError('lister_phone must be a valid phone number');
      return phone;
    },
    lister_email: (value) => {
      const email = normalizeEmail(value) || null;
      if (email && !isValidEmail(email)) throw validateError('lister_email must be a valid email address');
      return email;
    },
    latitude: (value) => toNullableFloat(value),
    longitude: (value) => toNullableFloat(value)
  };

  Object.entries(fieldMap).forEach(([key, transform]) => {
    if (!Object.prototype.hasOwnProperty.call(patch, key)) return;
    const value = transform(patch[key]);
    if (['title', 'description', 'area', 'district', 'listing_type'].includes(key) && !value) return;
    // A USD Price on application listing keeps USD as its stored currency.
    if (key === 'price_currency' && cleanText(patch.price_currency).toUpperCase() === 'USD') {
      add(key, 'USD');
      return;
    }
    add(key, value);
  });

  const extraPatch = {};
  if (priceChoice.mode === 'amount' || priceChoice.mode === 'poa') {
    const poa = priceChoice.mode === 'poa';
    const existingExtra = existing.extra_fields && typeof existing.extra_fields === 'object' ? existing.extra_fields : {};
    const priceExtra = staffPriceExtraPatch({ mode: priceChoice.mode, existing, existingExtra }) || {};
    Object.assign(extraPatch, priceExtra);
    extraPatch.price_quality = listingPriceQuality({
      ...existing,
      price: patch.price,
      price_period: patch.price_period || existing.price_period,
      price_on_application: poa,
      listing_type: patch.listing_type || existing.listing_type,
      transaction_type: patch.transaction_type || existing.transaction_type,
      extra_fields: { ...existingExtra, ...priceExtra }
    });
  }
  [
    'region',
    'city',
    'neighborhood',
    'street_name',
    'location_note',
    'source_url',
    'source_platform',
    'geocoding_provider',
    'place_id',
    'location_confidence',
    'map_pin_source',
    'land_title_available',
    'nearest_university',
    'distance_to_uni_km',
    'room_type',
    'room_arrangement',
    'gender_pref',
    'student_room_label'
  ].forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(patch, key)) extraPatch[key] = cleanText(patch[key]) || null;
  });
  LISTING_EXTRA_TIMESTAMP_FIELDS.forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(patch, key)) extraPatch[key] = patch[key];
  });
  if (Object.prototype.hasOwnProperty.call(patch, 'location_confirmation_source')) {
    extraPatch.location_confirmation_source = cleanText(patch.location_confirmation_source) || null;
  }
  // The approval form sends a blank place id unless the place was looked up in
  // it, and the blank was saved over the id the listing is found by: 1,933 of
  // 5,275 live listings were in no search by place (31 Dec 2026).
  Object.assign(extraPatch, placeIdForReviewSave({ existing, patch }));
  if (Object.prototype.hasOwnProperty.call(patch, 'students_welcome')) {
    extraPatch.students_welcome = parseBooleanLike(patch.students_welcome, false);
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'student_universities')) {
    extraPatch.student_universities = asArray(patch.student_universities).map((item) => cleanText(item)).filter(Boolean);
  }
  const humanStaffRole = ['super_admin', 'moderator'].includes(String(req.adminAuth?.role || '').toLowerCase());
  if (humanStaffRole && Object.prototype.hasOwnProperty.call(patch, 'property_type')) {
    extraPatch.human_verified_property_type = cleanText(patch.property_type) || null;
    extraPatch.human_verified_property_type_at = new Date().toISOString();
    extraPatch.human_verified_property_type_by = req.adminAuth?.userId || req.adminAuth?.type || 'human_staff_session';
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'amenities')) {
    const amenities = asArray(patch.amenities).map((item) => cleanText(item)).filter(Boolean);
    values.push(JSON.stringify(amenities));
    setParts.push(`amenities = $${values.length}::jsonb`);
    changed.push('amenities');
  }
  if (Object.keys(extraPatch).length) {
    extraPatch.staff_status_listing_patch_applied_at = new Date().toISOString();
    extraPatch.staff_status_listing_patch_applied_by = req.adminAuth?.userId || req.adminAuth?.type || 'moderation_api';
    values.push(JSON.stringify(extraPatch));
    setParts.push(`extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $${values.length}::jsonb`);
    changed.push('extra_fields');
  }

  if (!setParts.length) return { changed_fields: [], property: existing };
  if (!priceInput.preserve) require('../utils/listingSourcePrice').appendStaffPriceExtraSync(setParts, changed, existing);

  const updated = await db.query(
    `UPDATE properties
     SET ${setParts.join(', ')}, updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    values
  );
  const property = updated.rows[0] || existing;
  await db.query(
    `INSERT INTO property_moderation_events (property_id, actor_id, action, status_from, status_to, notes, delivery)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
    [
      propertyId,
      req.adminAuth?.userId || req.adminAuth?.type || 'moderation_api',
      'listing_facts_updated_with_status',
      existing.status || null,
      property.status || null,
      'Listing facts were updated as part of the moderation status action.',
      JSON.stringify({ changed_fields: changed })
    ]
  ).catch((error) => {
    logger.warn('Listing status fact-update audit failed', {
      property_id: propertyId,
      message: error.message
    });
  });
  return { changed_fields: changed, property };
}

function publicOpportunityBucketSql(alias = 'p') {
  const a = alias;
  const directType = `LOWER(TRIM(COALESCE(${a}.listing_type, '')))`;
  const propertyType = `LOWER(COALESCE(${a}.property_type, ''))`;
  const period = `LOWER(COALESCE(${a}.price_period, ''))`;
  const text = `LOWER(CONCAT_WS(' ',
    ${a}.title,
    ${a}.description,
    ${a}.property_type,
    ${a}.price_period,
    ${a}.extra_fields->>'room_type',
    ${a}.extra_fields->>'commercial_type',
    ${a}.extra_fields->>'title_type'
  ))`;
  return `CASE
    WHEN ${directType} IN ('sale', 'rent', 'commercial', 'land') THEN ${directType}
    WHEN ${directType} IN ('student', 'students') THEN 'student'
    WHEN ${propertyType} ~* '(land|plot|acre|decimal|estate plots?)' THEN 'land'
    WHEN ${propertyType} ~* '(commercial|office|shop|retail|warehouse|showroom|restaurant|industrial)' THEN 'commercial'
    WHEN ${text} ~* '(student|hostel|university|campus|bedsitter)' THEN 'student'
    WHEN ${text} ~* '(commercial|office|shop|retail|warehouse|showroom|restaurant|industrial)' THEN 'commercial'
    WHEN ${text} ~* '(land|plot|acre|decimal|estate plots?)' THEN 'land'
    WHEN ${period} IN ('mo', 'month', 'monthly', 'per_month') OR ${text} ~* '(rent|rental|lease|per month|monthly)' THEN 'rent'
    WHEN ${text} ~* '(for sale|sale|selling|buy)' THEN 'sale'
    ELSE 'other'
  END`;
}

function fastPublicOpportunityBucketSql(alias = 'p') {
  const a = alias;
  const directType = `LOWER(TRIM(COALESCE(${a}.listing_type, '')))`;
  const propertyType = `LOWER(COALESCE(${a}.property_type, ''))`;
  const period = `LOWER(COALESCE(${a}.price_period, ''))`;
  return `CASE
    WHEN ${directType} IN ('sale', 'rent', 'commercial', 'land') THEN ${directType}
    WHEN ${directType} IN ('student', 'students') THEN 'student'
    WHEN ${directType} = 'rent' AND ${a}.students_welcome = TRUE THEN 'student'
    WHEN ${propertyType} ~* '(land|plot|acre|decimal|estate plots?)' THEN 'land'
    WHEN ${propertyType} ~* '(commercial|office|shop|retail|warehouse|showroom|restaurant|industrial)' THEN 'commercial'
    WHEN ${propertyType} ~* '(hostel|student|campus|dorm|bedsitter)' THEN 'student'
    WHEN ${period} IN ('mo', 'month', 'monthly', 'per_month') THEN 'rent'
    ELSE 'sale'
  END`;
}

function normalizePublicOpportunitySummary(row = {}) {
  const sale = Number(row.sale || 0) || 0;
  const rent = Number(row.rent || 0) || 0;
  const student = Number(row.student || 0) || 0;
  const commercial = Number(row.commercial || 0) || 0;
  const land = Number(row.land || 0) || 0;
  const other = Number(row.other || 0) || 0;
  const total = Number(row.total || 0) || (sale + rent + student + commercial + land + other);
  return {
    total,
    sale,
    rent,
    student,
    commercial,
    land,
    other,
    by_type: {
      sale,
      rent,
      student,
      commercial,
      land,
      other
    }
  };
}

function approximatePublicPagination({ page, limit, offset, rowCount, hasMore }) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.max(1, Number(limit) || 1);
  const safeOffset = Math.max(0, Number(offset) || 0);
  const safeRowCount = Math.max(0, Number(rowCount) || 0);
  return {
    total: null,
    page: safePage,
    limit: safeLimit,
    totalPages: null,
    hasMore: hasMore === true,
    has_more: hasMore === true,
    loadedThrough: safeOffset + safeRowCount,
    approximate: false
  };
}

function publicLocationOverrideForListing(row = {}, extra = row.extra_fields || {}) {
  const canonicalId = row.canonical_location_id
    || extra.canonical_location_id
    || row.admin_extra_fields?.canonical_location_id;
  const canonicalLocation = canonicalLocationByKey(canonicalId)
    || canonicalizeUgandaLocation(row.area, row.district);
  if (!canonicalLocation || !Number.isFinite(canonicalLocation.lat) || !Number.isFinite(canonicalLocation.lng)) {
    return null;
  }
  return {
    latitude: Number(canonicalLocation.lat),
    longitude: Number(canonicalLocation.lng),
    canonical_location_id: canonicalLocation.key
  };
}

function isUsablePublicCoordinate(latitude, longitude) {
  const lat = toNullableFloat(latitude);
  const lng = toNullableFloat(longitude);
  return lat != null && lng != null && isPointInUganda(lat, lng);
}

function listingLooksStudentLike(row = {}) {
  const text = [
    row.listing_type,
    row.category,
    row.property_type,
    row.title,
    row.description
  ].filter(Boolean).join(' ').toLowerCase();
  return row.students_welcome === true
    || row.students_welcome === 'true'
    || /\b(student|students|hostel|campus|university|dorm|dormitory)\b/i.test(text);
}

function studentUniversityContextFor(row = {}, safeExtra = null) {
  const extra = safeExtra || (row.extra_fields && typeof row.extra_fields === 'object' ? row.extra_fields : {});
  const explicit = normalizeUniversityName(
    row.nearest_university
    || extra.nearest_university
    || extra.nearest_uni
    || extra.student_campus
    || extra.student_university
    || extra.university
  );
  const nearestUniversity = explicit || (listingLooksStudentLike(row)
    ? inferNearestUniversityFromListing({ ...row, extra_fields: extra })
    : '');
  const distanceRaw = row.distance_to_uni_km ?? extra.distance_to_uni_km ?? extra.uni_distance ?? null;
  const distance = toNullableFloat(distanceRaw);
  const universities = normalizeUniversityList([
    ...(Array.isArray(extra.student_universities) ? extra.student_universities : []),
    nearestUniversity
  ]);
  return {
    nearest_university: nearestUniversity || null,
    distance_to_uni_km: distance,
    student_universities: universities
  };
}

function sourceTextFragments(value, depth = 0) {
  if (value == null || depth > 3) return [];
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return [String(value)];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => sourceTextFragments(item, depth + 1));
  }
  if (typeof value === 'object') {
    return [
      value.text,
      value.comment,
      value.caption,
      value.description,
      value.message,
      value.reply,
      value.creator_reply,
      value.creator_response,
      value.body,
      value.title
    ].flatMap((item) => sourceTextFragments(item, depth + 1));
  }
  return [];
}

function collapseRepeatedSourceText(value = '') {
  const words = cleanText(value).split(/\s+/).filter(Boolean);
  if (words.length < 6) return words.join(' ');
  let current = words;
  const maxSize = Math.min(36, Math.floor(current.length / 2));
  for (let size = maxSize; size >= 2; size -= 1) {
    const next = [];
    for (let i = 0; i < current.length;) {
      const chunk = current.slice(i, i + size);
      const key = chunk.join(' ').toLowerCase();
      let repeats = 1;
      while (
        i + ((repeats + 1) * size) <= current.length
        && current.slice(i + repeats * size, i + (repeats + 1) * size).join(' ').toLowerCase() === key
      ) {
        repeats += 1;
      }
      next.push(...chunk);
      i += repeats * size;
    }
    current = next;
  }
  return current.join(' ').replace(/\s+/g, ' ').trim();
}

function buildPublicSourceHoverDescription(extraFields = {}) {
  const extra = extraFields && typeof extraFields === 'object' ? extraFields : {};
  const fragments = [
    extra.source_visual_text,
    extra.video_ocr_text,
    extra.frame_ocr_text,
    extra.source_text,
    extra.source_caption,
    extra.source_description,
    extra.source_title,
    extra.source_comments
  ].flatMap((item) => sourceTextFragments(item));
  const seen = new Set();
  const parts = [];
  fragments.forEach((fragment) => {
    const cleaned = redactThirdPartyPublicText(fragment);
    if (!cleaned || cleaned.length < 3) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    parts.push(cleaned);
  });
  return collapseRepeatedSourceText(parts.join(' ')).slice(0, 900);
}

function normalizePhone(phone) {
  return cleanText(phone).replace(/\s+/g, '');
}

function normalizeEmail(email) {
  return cleanText(email).toLowerCase();
}

function getBearerToken(req) {
  const authHeader = req.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) return authHeader.slice(7).trim();
  const cookieHeader = req.get('cookie') || '';
  const match = cookieHeader.match(/(?:^|;\s*)makaug_auth_token=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

function hasAdminCredentialHint(req) {
  return Boolean(req.get('x-api-key') || getBearerToken(req));
}

async function getOptionalAuthUser(req) {
  const token = getBearerToken(req);
  if (!token || !process.env.JWT_SECRET) return null;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const result = await db.query(
      `SELECT id, first_name, last_name, phone, email, role, status, profile_data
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

function normalizeUgPhone(phone) {
  const value = normalizePhone(phone);
  if (IS_SOUTH_AFRICA) {
    if (/^0[6-8]\d{8}$/.test(value)) return `+27${value.slice(1)}`;
    if (/^27[6-8]\d{8}$/.test(value)) return `+${value}`;
    return value;
  }
  if (/^0\d{9}$/.test(value)) return `+256${value.slice(1)}`;
  if (/^256\d{9}$/.test(value)) return `+${value}`;
  return value;
}

function normalizePublicUgandaContactPhone(value = '') {
  const compact = String(value || '').replace(/[^\d+]+/g, '');
  const phone = normalizeUgPhone(compact);
  return phone && isValidPhone(phone) && isValidUgPhone(phone) ? phone : '';
}

function publicUgandaContactPhoneFromText(text = '') {
  const raw = String(text || '');
  const pattern = IS_SOUTH_AFRICA
    ? /(?:\+?27[\s().-]*|0)[6-8](?:[\s().-]*\d){8}/g
    : /(?:\+?256|0)(?:[\s().-]*\d){9}/g;
  const matches = raw.match(pattern) || [];
  for (const match of matches) {
    const phone = normalizePublicUgandaContactPhone(match);
    if (phone) return phone;
  }
  return '';
}

function publicContactPhoneFromExtra(extra = {}) {
  const raw = extra && typeof extra === 'object' ? extra : {};
  const rawSourcePost = raw.raw_source_post && typeof raw.raw_source_post === 'object' ? raw.raw_source_post : {};
  const directPhone = [
    raw.public_contact_phone,
    raw.contact_phone,
    raw.phone,
    raw.whatsapp,
    raw.whatsapp_phone,
    raw.lister_phone,
    raw.lister_whatsapp,
    raw.source_phone,
    raw.source_whatsapp,
    rawSourcePost.public_contact_phone,
    rawSourcePost.contact_phone,
    rawSourcePost.phone,
    rawSourcePost.whatsapp,
    rawSourcePost.lister_phone
  ].map(normalizePublicUgandaContactPhone).find(Boolean);
  if (directPhone) return directPhone;
  return publicUgandaContactPhoneFromText([
    raw.source_text,
    raw.source_caption,
    raw.source_description,
    raw.source_visual_text,
    raw.video_ocr_text,
    raw.frame_ocr_text,
    raw.source_hover_description,
    raw.source_card_description,
    rawSourcePost.source_text,
    rawSourcePost.caption,
    rawSourcePost.description,
    rawSourcePost.title,
    Array.isArray(rawSourcePost.comments) ? rawSourcePost.comments.join(' ') : ''
  ].filter(Boolean).join(' '));
}

function publicContactPhoneForRow(row = {}, safeExtra = null) {
  const extraPhone = publicContactPhoneFromExtra(row?.extra_fields || {});
  const safeExtraPhone = normalizePublicUgandaContactPhone(safeExtra?.public_contact_phone || safeExtra?.contact_phone || '');
  const rowPhone = normalizePublicUgandaContactPhone(row?.lister_phone || row?.contact_phone || row?.phone || row?.whatsapp || '');
  return safeExtraPhone || extraPhone || rowPhone || '';
}

function publicSizePriceFields(row = {}) {
  const facts = listingPriceFacts(row);
  const rawUnit = storedPriceUnit(row);
  const perUnit = rawUnit != null && (facts.priceUnit === 'per_acre' || facts.priceUnit === 'per_decimal');
  const label = rawUnit != null ? publicLandSizeLabel(row) : '';
  return {
    land_size_value: row.land_size_value == null || row.land_size_value === '' ? null : Number(row.land_size_value),
    land_size_unit: facts.sizeUnit || row.land_size_unit || null,
    land_size_label: label || null,
    price_unit: rawUnit == null ? null : (perUnit ? facts.priceUnit : 'total'),
    price_unit_label: perUnit ? priceUnitCaption(facts.priceUnit) : null,
    price_total: perUnit ? computedListingTotal(row) : null
  };
}

function compactPublicCardRow(row = {}, currency = CANONICAL_PROPERTY_CURRENCY, locationScope = {}) {
  const safeExtra = publicExtraFields(row.admin_extra_fields || row.extra_fields || {}, { createdAt: row.created_at || null });
  const canonicalDisplay = canonicalDisplayLocationForRow({
    ...row,
    canonical_location_id: row.canonical_location_id || safeExtra.canonical_location_id,
    extra_fields: safeExtra
  });
  const foundOnlinePublic = isFoundOnlinePublicRow(row, safeExtra);
  const locationOverride = publicLocationOverrideForListing(row, safeExtra);
  const hasUsablePublicPin = isUsablePublicCoordinate(row.latitude, row.longitude);
  const publicDistrict = canonicalDisplay.district;
  const publicLatitude = !hasUsablePublicPin && locationOverride ? locationOverride.latitude : row.latitude;
  const publicLongitude = !hasUsablePublicPin && locationOverride ? locationOverride.longitude : row.longitude;
  // Found online: only photos staff uploaded with the owner's/agent's consent.
  const primaryImageUrl = foundOnlinePublic
    ? normalizePublicImageUrl(foundOnlinePrimaryImageUrl(row))
    : normalizePublicImageUrl(row.primary_image_url);
  const publicTitle = foundOnlinePublic
    ? buildThirdPartyPublicTitle(row, safeExtra)
    : cleanListingTitle(row);
  const publicDescription = foundOnlinePublic
    ? buildThirdPartyPublicSummary(row, safeExtra)
    : cleanPublicListingCopy(row.description || '');
  const studentContext = studentUniversityContextFor(row, safeExtra);
  const publicContactPhone = publicContactPhoneForRow(row, safeExtra);
  const distanceKm = row.distance_km == null ? null : Number(Number(row.distance_km).toFixed(3));
  const distanceMiles = distanceKm == null ? null : Number(kmToMiles(Number(distanceKm)).toFixed(2));
  const locationMatch = publicLocationMatchForRow(row, locationScope);
  const publicExtra = {
    source_platform: safeExtra.source_platform || null,
    source_badge: safeExtra.source_badge || null,
    source_url: safeExtra.source_url || null,
    video_url: safeExtra.video_url || row.video_url || null,
    youtube_url: safeExtra.youtube_url || row.youtube_url || null,
    thumbnail_url: safeExtra.thumbnail_url || safeExtra.source_thumbnail_url || null,
    source_thumbnail_url: safeExtra.source_thumbnail_url || safeExtra.thumbnail_url || null,
    source_card_description: safeExtra.source_card_description || null,
    found_online: safeExtra.found_online === true,
    social_search_candidate: safeExtra.social_search_candidate === true,
    sourced_inventory_candidate: safeExtra.sourced_inventory_candidate === true,
    third_party_discovery_result: foundOnlinePublic,
    public_contact_phone: publicContactPhone || null,
    contact_phone: publicContactPhone || null,
    ...(publicContactPhone && cleanText(row?.extra_fields?.contact_phone_alt)
      ? { contact_phone_alt: cleanText(row.extra_fields.contact_phone_alt) }
      : {}),
    nearest_university: studentContext.nearest_university || null,
    student_campus: studentContext.nearest_university || null,
    student_universities: studentContext.student_universities || [],
    distance_to_uni_km: studentContext.distance_to_uni_km,
    location_precision: safeExtra.location_precision,
    resolved_location_label: safeExtra.resolved_location_label || row.resolved_location_label || null
  };
  return {
    id: row.id,
    listing_type: row.listing_type,
    title: publicTitle,
    description: publicDescription,
    found_online_notice: foundOnlinePublic ? foundOnlinePublicNotice(row, safeExtra) : null,
    public_copy_reviewed: publicCopyReviewed(row, safeExtra),
    district: publicDistrict,
    area: canonicalDisplay.area,
    address: row.address,
    price: row.price,
    price_currency: row.price_currency || CANONICAL_PROPERTY_CURRENCY,
    price_original_currency: row.price_original_currency || safeExtra.price_original_currency || CANONICAL_PROPERTY_CURRENCY,
    price_original: row.price_original,
    price_fx_rate_ugx: row.price_fx_rate_ugx,
    price_fx_as_of: row.price_fx_as_of,
    price_period: row.price_period,
    price_on_application: row.price_on_application === true || safeExtra.price_on_application === true || safeExtra.price_upon_application === true,
    transaction_type: row.transaction_type || null,
    bedrooms: row.bedrooms,
    bathrooms: row.bathrooms,
    property_type: publicPropertyTypeLabel(row.property_type),
    room_type: row.room_type || null,
    title_type: row.title_type || null,
    status: row.status,
    created_at: row.created_at,
    latitude: publicLatitude,
    longitude: publicLongitude,
    students_welcome: row.students_welcome,
    nearest_university: studentContext.nearest_university || null,
    distance_to_uni_km: studentContext.distance_to_uni_km,
    student_universities: studentContext.student_universities,
    primary_image_url: primaryImageUrl,
    currency,
    featured: row.featured === true,
    distance_km: distanceKm,
    distance_miles: distanceMiles,
    listed_by: row.listed_by || null,
    lister_type: row.lister_type || null,
    agent_id: foundOnlinePublic ? null : (row.agent_id || null),
    agent_name: foundOnlinePublic ? null : (cleanText(row.agent_name) || null),
    agent_company: foundOnlinePublic ? null : (cleanText(row.agent_company) || null),
    lister_name: foundOnlinePublic ? null : (cleanText(row.lister_name) || null),
    listing_origin: row.listing_origin || (foundOnlinePublic ? 'found_online' : (row.listed_by || 'private')),
    registration_status: row.registration_status || null,
    canonical_location_id: locationMatch?.canonical_location_id || canonicalDisplay.canonical?.key || null,
    canonical_location_level: canonicalDisplay.level,
    location_match: locationMatch,
    public_contact_phone: publicContactPhone || null,
    contact_phone: publicContactPhone || null,
    extra_fields: publicExtra,
    third_party_discovery_result: foundOnlinePublic,
    ...publicSizePriceFields(row)
  };
}

function phoneDigits(phone = '') {
  return normalizePhone(phone).replace(/\D+/g, '');
}

async function findBrokerAgentForUser(user = {}) {
  if (!user?.id || user.role !== 'agent_broker') return null;
  const email = normalizeEmail(user.email || '');
  const digits = phoneDigits(user.phone || '');
  const profile = user.profile_data && typeof user.profile_data === 'object' ? user.profile_data : {};
  const brokerAgentIdRaw = cleanText(profile.broker_agent_id || '');
  const brokerAgentId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(brokerAgentIdRaw)
    ? brokerAgentIdRaw
    : '';
  const result = await db.query(
    `SELECT id, full_name, phone, whatsapp, email, status
     FROM agents
     WHERE ($1::uuid IS NOT NULL AND id = $1)
        OR user_id = $2
        OR ($3::text <> '' AND LOWER(COALESCE(email, '')) = LOWER($3))
        OR ($4::text <> '' AND regexp_replace(COALESCE(phone, ''), '\\D', '', 'g') = $4)
        OR ($4::text <> '' AND regexp_replace(COALESCE(whatsapp, ''), '\\D', '', 'g') = $4)
     ORDER BY id = $1 DESC, user_id = $2 DESC, updated_at DESC
     LIMIT 1`,
    [brokerAgentId || null, user.id, email, digits]
  );
  return result.rows[0] || null;
}

function isValidUgPhone(phone) {
  return IS_SOUTH_AFRICA ? /^\+27[6-8]\d{8}$/.test(phone) : /^\+256\d{9}$/.test(phone);
}

function normalizeUgNin(value = '') {
  return cleanText(value).replace(/\s+/g, '').toUpperCase();
}

function isValidUgNin(value = '') {
  return IS_SOUTH_AFRICA
    ? /^\d{13}$/.test(normalizeUgNin(value))
    : /^(CM|CF|PM|PF)[A-Z0-9]{12}$/.test(normalizeUgNin(value));
}

function normalizePreferredLanguage(value) {
  const lang = cleanText(value).toLowerCase();
  const allowed = IS_SOUTH_AFRICA
    ? ['en', 'af', 'zu', 'xh', 'nso', 'tn', 'st', 'ts', 'ss', 've', 'nr']
    : ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm'];
  return allowed.includes(lang) ? lang : 'en';
}

function getListingOtpCopy(language = 'en', { otp, expiresMinutes, audience = 'listing' } = {}) {
  const lang = normalizePreferredLanguage(language);
  const catalog = {
    en: {
      listing: `${ACTIVE_BRAND_NAME} listing verification: your one-time code is ${otp}. It expires in ${expiresMinutes} minutes. Enter it on ${ACTIVE_PUBLIC_DOMAIN} to continue publishing your property.`,
      agent: `${ACTIVE_BRAND_NAME} agent verification: your one-time code is ${otp}. It expires in ${expiresMinutes} minutes. Enter it on ${ACTIVE_PUBLIC_DOMAIN} to continue your agent application.`
    },
    lg: {
      listing: `makaug okukakasa listing: code yo ey’omulundi gumu ye ${otp}. Eggwaako mu ddakiika ${expiresMinutes}. Giyingize ku makaug.com okutwaliza mu maaso okutangaza property yo.`,
      agent: `makaug okukakasa agent application: code yo ey’omulundi gumu ye ${otp}. Eggwaako mu ddakiika ${expiresMinutes}. Giyingize ku makaug.com okutwaliza mu maaso okusaba okuba agent.`
    },
    sw: {
      listing: `Uthibitishaji wa listing ya makaug: msimbo wako wa mara moja ni ${otp}. Unaisha baada ya dakika ${expiresMinutes}. Uweke kwenye makaug.com ili uendelee kuchapisha mali yako.`,
      agent: `Uthibitishaji wa ombi la agent la makaug: msimbo wako wa mara moja ni ${otp}. Unaisha baada ya dakika ${expiresMinutes}. Uweke kwenye makaug.com ili uendelee na ombi lako la agent.`
    },
    ac: {
      listing: `makaug kubeero me listing: code mamegi acel acel tye ${otp}. Bi toyo i dakika ${expiresMinutes}. Ket i makaug.com me mede ki keto property ni live.`,
      agent: `makaug kubeero me agent application: code mamegi acel acel tye ${otp}. Bi toyo i dakika ${expiresMinutes}. Ket i makaug.com me mede ki application me agent.`
    },
    ny: {
      listing: `Okwehamya listing ya makaug: koodi yawe y’omurundi gumwe ni ${otp}. Egiherwaaho omu dakikha ${expiresMinutes}. Gigyandike aha makaug.com kugira ogume n'okutangaza property yawe.`,
      agent: `Okwehamya okusaba kwa agent kwa makaug: koodi yawe y’omurundi gumwe ni ${otp}. Egiherwaaho omu dakikha ${expiresMinutes}. Gigyandike aha makaug.com kugira ogume n’okusaba kwawe kwa agent.`
    },
    rn: {
      listing: `Okuhamya listing ya makaug: code yawe y’omulundi gumwe ni ${otp}. Erahwa mu dakikha ${expiresMinutes}. Gishyire ku makaug.com kugira ogume n’okutangaza property yawe.`,
      agent: `Okuhamya application ya agent ya makaug: code yawe y’omulundi gumwe ni ${otp}. Erahwa mu dakikha ${expiresMinutes}. Gishyire ku makaug.com kugira ogume n’okusaba kwawe kwa agent.`
    },
    sm: {
      listing: `Okukakasa listing ya makaug: code yo ey’omulundi gumu ye ${otp}. Eggwaako mu ddakiika ${expiresMinutes}. Giyingize ku makaug.com osobole okutwala mu maaso okutangaza property yo.`,
      agent: `Okukakasa okusaba kwa agent ku makaug: code yo ey’omulundi gumu ye ${otp}. Eggwaako mu ddakiika ${expiresMinutes}. Giyingize ku makaug.com osobole okutwala mu maaso okusaba kwa agent.`
    }
  };
  return catalog[lang]?.[audience] || catalog.en[audience] || catalog.en.listing;
}

function isUsableSubmittedImageUrl(url) {
  const value = cleanText(url);
  return /^https?:\/\//i.test(value) || /^data:image\//i.test(value);
}

function isAcceptedNationalIdPhoto({ name = '', url = '', mimeType = '' } = {}) {
  const fileName = cleanText(name).toLowerCase();
  const mediaUrl = cleanText(url);
  const type = cleanText(mimeType).toLowerCase();
  if (!fileName && !mediaUrl && !type) return false;
  if (/\.pdf$/i.test(fileName) || type.includes('pdf') || /^data:application\/pdf/i.test(mediaUrl)) return false;
  if (/^data:image\//i.test(mediaUrl)) return true;
  if (type.startsWith('image/')) return true;
  if (/\.(jpe?g|png|webp|heic|heif)$/i.test(fileName)) return true;
  if (/\.(jpe?g|png|webp|heic|heif)(?:$|[?#])/i.test(mediaUrl)) return true;
  return false;
}

function toUuidOrNull(value) {
  const text = cleanText(value);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text)
    ? text
    : null;
}

function getOwnerEditTokenFromRequest(req) {
  return cleanText(
    req.get('x-listing-edit-token')
      || req.query.edit_token
      || req.query.token
      || req.body?.edit_token
      || req.body?.token
  );
}

function canUseOwnerEditToken(property, token) {
  if (!property?.owner_edit_token_hash || !token) return false;
  const expiresAt = property.owner_edit_token_expires_at
    ? new Date(property.owner_edit_token_expires_at)
    : null;
  if (!expiresAt || Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date()) return false;
  return isOwnerEditTokenValid(token, property.owner_edit_token_hash);
}

function isTwimgHostedUrl(value) {
  const raw = cleanText(value);
  if (!raw) return false;
  try {
    const host = new URL(raw).hostname.replace(/\.$/, '').toLowerCase();
    return host === 'twimg.com' || host.endsWith('.twimg.com');
  } catch (_error) {
    return false;
  }
}

function firstPublicImageUrl(candidates, { omitTwimg = true } = {}) {
  const list = Array.isArray(candidates) ? candidates : [];
  for (const candidate of list) {
    const url = normalizePublicImageUrl(candidate);
    if (!url) continue;
    if (omitTwimg && isTwimgHostedUrl(url)) continue;
    return url;
  }
  return null;
}

function normalizePublicImageUrl(value) {
  const raw = cleanText(value);
  if (!raw) return null;
  const svgMatch = raw.match(/^data:image\/svg\+xml(?:;charset=[^,;]+)?(?:;utf8)?,(.*)$/i);
  if (!svgMatch) return raw;
  const payload = svgMatch[1] || '';
  let svg = payload;
  if (!payload.includes('<')) {
    try {
      svg = decodeURIComponent(payload);
    } catch (error) {
      svg = payload;
    }
  }
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function safePublicSourceUrl(value) {
  const url = cleanText(value);
  return /^https?:\/\//i.test(url) ? url : '';
}

function inferPublicSourcePlatform(value = '') {
  const url = cleanText(value).toLowerCase();
  if (url.includes('tiktok.com')) return 'TikTok';
  if (url.includes('instagram.com')) return 'Instagram';
  if (url.includes('facebook.com') || url.includes('fb.watch')) return 'Facebook';
  if (url.includes('x.com') || url.includes('twitter.com')) return 'X/Twitter';
  if (url.includes('youtube.com') || url.includes('youtu.be')) return 'YouTube';
  return '';
}

function publicSourceDateConfidence(extra = {}) {
  const raw = extra.raw_source_post && typeof extra.raw_source_post === 'object' ? extra.raw_source_post : {};
  return cleanText(
    extra.source_post_date_confidence
      || extra.sourceDateConfidence
      || extra.date_confidence
      || raw.source_post_date_confidence
      || raw.sourceDateConfidence
      || raw.date_confidence
      || ''
  ).toLowerCase();
}

function publicSourceDateNeedsPlatformConfirmation(extra = {}) {
  const confidence = publicSourceDateConfidence(extra);
  const raw = extra.raw_source_post && typeof extra.raw_source_post === 'object' ? extra.raw_source_post : {};
  const importMethod = cleanText(raw.import_method || extra.import_method || '').toLowerCase();
  const platform = cleanText(extra.source_platform || '').toLowerCase();
  if (!confidence) return platform === 'tiktok' && importMethod === 'no_api_exact_social_url_intake';
  return /inferred_from_public_post_id|inferred.*(?:video|status|post|id)|estimated|needs_.*date_confirmation/.test(confidence);
}

function publicSourceDateMs(value) {
  if (!value) return null;
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

function publicSourceDateOutOfOrder(firstPostedRaw, firstSeenRaw, addedToMakaugRaw) {
  const firstPostedMs = publicSourceDateMs(firstPostedRaw);
  if (firstPostedMs == null) return false;
  const firstSeenMs = publicSourceDateMs(firstSeenRaw);
  const addedMs = publicSourceDateMs(addedToMakaugRaw);
  return (firstSeenMs != null && firstPostedMs > firstSeenMs)
    || (addedMs != null && firstPostedMs > addedMs);
}

function publicExtraFields(extraFields = {}, { createdAt = null, omitTwimg = true } = {}) {
  const extra = extraFields && typeof extraFields === 'object' ? extraFields : {};
  const locationPrecision = String(extra.location_precision || '').trim().toLowerCase();
  const rawSourcePost = extra.raw_source_post && typeof extra.raw_source_post === 'object' ? extra.raw_source_post : {};
  const landTitleAvailable = normalizeLandTitleAvailability(
    extra.land_title_available
      ?? extra.landTitleAvailable
      ?? extra.title_available
      ?? extra.land_title_status,
    extra.source_title,
    extra.source_caption,
    extra.source_description,
    extra.source_text,
    extra.source_visual_text,
    extra.video_ocr_text,
    extra.frame_ocr_text
  );
  const sourceHoverDescription = buildPublicSourceHoverDescription(extra);
  const sourceDateNeedsConfirmation = publicSourceDateNeedsPlatformConfirmation(extra);
  // Public wording only; the internal status stays in source_post_date_status.
  const sourceDateConfirmationLabel = 'Posted date not confirmed';
  // Imports also stored the internal sentence itself in these labels.
  const publicDateLabel = (value) => (
    /original post date is being confirmed|being confirmed from the source platform/i.test(String(value || ''))
      ? sourceDateConfirmationLabel
      : (value || null)
  );
  const safeSourceUrls = Array.isArray(extra.source_urls)
    ? extra.source_urls.filter((url) => /^https?:\/\//i.test(String(url || ''))).slice(0, 5)
    : [];
  const sourceUrl = safePublicSourceUrl(
    extra.source_url
      || extra.source_post_url
      || extra.post_url
      || extra.platform_url
      || extra.original_url
      || safeSourceUrls[0]
  );
  const sourceContactUrl = safePublicSourceUrl(
    extra.source_contact_url
      || extra.source_channel_url
      || extra.youtube_channel_url
      || extra.social_profile_url
      || extra.channel_url
      || extra.creator_url
      || sourceUrl
      || safeSourceUrls[0]
  );
  const sourcePlatform = cleanText(extra.source_platform)
    || inferPublicSourcePlatform(sourceUrl)
    || inferPublicSourcePlatform(sourceContactUrl);
  const sourceContactPlatform = cleanText(extra.source_contact_platform)
    || sourcePlatform
    || inferPublicSourcePlatform(sourceContactUrl);
  const publicContactPhone = publicContactPhoneFromExtra(extra);
  const rawSourceContactMethod = cleanText(extra.source_contact_method || '');
  const sourceContactHasPhoneClaim = /(?:phone|call|whatsapp)/i.test(`${rawSourceContactMethod} ${extra.source_contact_label || ''}`);
  // Derived from the contact actually shown; the label stored at import
  // (extra.source_contact_label) can contradict the Call/WhatsApp buttons.
  const sourceContactLabel = publicContactLabelFor({
    phone: publicContactPhone,
    email: extra.public_contact_email || '',
    platform: sourceContactPlatform,
    hasSourceUrl: Boolean(sourceContactUrl)
  });
  const sourceContactMethod = publicContactPhone || !sourceContactHasPhoneClaim
    ? (rawSourceContactMethod || null)
    : (sourceContactUrl ? 'social' : null);
  const nearestUniversity = normalizeUniversityName(
    extra.nearest_university
    || extra.nearest_uni
    || extra.student_campus
    || extra.student_university
    || extra.university
  );
  const studentUniversities = normalizeUniversityList([
    ...(Array.isArray(extra.student_universities) ? extra.student_universities : []),
    nearestUniversity
  ]);
  const tiktokUrl = safePublicSourceUrl(
    extra.tiktok_url
      || extra.tiktok_video_url
      || (/tiktok\.com/i.test(String(extra.video_url || '')) ? extra.video_url : '')
      || (/tiktok\.com/i.test(String(sourceUrl || '')) ? sourceUrl : '')
  );
  const youtubeUrl = safePublicSourceUrl(
    extra.youtube_url
      || (/youtube\.com|youtu\.be/i.test(String(extra.video_url || '')) ? extra.video_url : '')
      || (/youtube\.com|youtu\.be/i.test(String(sourceUrl || '')) ? sourceUrl : '')
  );
  const rawVideoTours = Array.isArray(extra.video_tours) ? extra.video_tours : [];
  const safeVideoUrls = [...new Set([
    ...(Array.isArray(extra.video_urls) ? extra.video_urls : []),
    ...rawVideoTours.map((item) => item && typeof item === 'object' ? item.url : item),
    extra.video_url,
    youtubeUrl,
    tiktokUrl,
    /youtube\.com|youtu\.be|tiktok\.com/i.test(String(sourceUrl || '')) ? sourceUrl : ''
  ]
    .map((url) => safePublicSourceUrl(url))
    .filter(Boolean))]
    .slice(0, 8);
  const safeVideoTours = safeVideoUrls.map((url, index) => {
    const metadata = rawVideoTours.find((item) => (
      item && typeof item === 'object' && safePublicSourceUrl(item.url) === url
    ));
    return {
      url,
      label: cleanText(metadata?.label || `Property video ${index + 1}`).slice(0, 120),
      sort_order: Number.isFinite(Number(metadata?.sort_order)) ? Number(metadata.sort_order) : index
    };
  });
  const videoUrl = safeVideoUrls[0] || null;
  const sourceHasTikTokVideoPost = isPublicTikTokVideoUrl(sourceUrl)
    || isPublicTikTokVideoUrl(tiktokUrl)
    || isPublicTikTokVideoUrl(videoUrl);
  const tiktokProfileOnlyContact = isPublicTikTokProfileUrl(sourceContactUrl) && !sourceHasTikTokVideoPost;
  const tiktokThumbnailUrl = firstPublicImageUrl([extra.tiktok_thumbnail_url], { omitTwimg });
  const oembedThumbnailUrl = firstPublicImageUrl([extra.oembed_thumbnail_url], { omitTwimg });
  // Public pages must not be handed pbs.twimg.com / video.twimg.com links.
  // Staff and admin responses pass omitTwimg: false and keep the stored URL.
  const sourceThumbnailUrl = firstPublicImageUrl([
    tiktokThumbnailUrl,
    oembedThumbnailUrl,
    extra.source_thumbnail_url,
    extra.video_thumbnail_url,
    extra.thumbnail_url,
    extra.cover_image_url,
    ...(Array.isArray(extra.photo_source_urls) ? extra.photo_source_urls : []),
    ...(Array.isArray(extra.authorised_photo_urls) ? extra.authorised_photo_urls : [])
  ], { omitTwimg });
  const mediaTypeRaw = cleanText(
    extra.media_type
      || extra.source_media_type
      || extra.post_media_type
      || rawSourcePost.media_type
      || rawSourcePost.source_media_type
      || ''
  ).toLowerCase();
  const mediaType = mediaTypeRaw.includes('photo') || mediaTypeRaw.includes('image')
    ? 'image'
    : mediaTypeRaw.includes('video') || mediaTypeRaw.includes('reel')
      ? 'video'
      : null;
  const mediaDuration = cleanText(
    extra.media_duration
      || extra.video_duration
      || extra.duration
      || extra.duration_label
      || rawSourcePost.media_duration
      || rawSourcePost.video_duration
      || rawSourcePost.duration
      || ''
  );
  const imageCount = Number(
    extra.image_count
      || extra.photo_count
      || extra.media_image_count
      || rawSourcePost.image_count
      || rawSourcePost.photo_count
      || (Array.isArray(extra.authorised_photo_urls) ? extra.authorised_photo_urls.length : 0)
      || (Array.isArray(extra.photo_source_urls) ? extra.photo_source_urls.length : 0)
      || 0
  ) || null;
  const sourceUnavailable = extra.source_unavailable === true
    || tiktokProfileOnlyContact
    || /(?:dead|deleted|removed|unavailable|not_found|not found|account_does_not_exist|account does not exist|404|410)/i.test(String(extra.source_url_status || extra.source_status || extra.source_availability_status || ''));
  const sourceUnavailableReason = tiktokProfileOnlyContact
    ? 'TikTok profile contact is not an exact property source and may be deleted or renamed.'
    : (extra.source_unavailable_reason || extra.source_url_status_reason || null);
  const firstPostedOnlineAt = sourceDateNeedsConfirmation ? null : (extra.first_posted_online_at || null);
  const sourcePublishedAt = sourceDateNeedsConfirmation ? null : (extra.source_published_at || null);
  const firstPostedRawForOrder = firstPostedOnlineAt
    || sourcePublishedAt
    || extra.video_published_at
    || extra.video_posted_at
    || extra.post_published_at
    || extra.post_posted_at
    || extra.platform_posted_at
    || extra.youtube_published_at
    || extra.youtube_source_published_at
    || extra.published_at
    || extra.publishedAt
    || extra.original_posted_at
    || extra.source_posted_at;
  const firstSeenOnlineAt = extra.first_seen_online_at || extra.source_first_seen_at || null;
  // C12: "Added to makaug" is when the row was created; the import metadata
  // (e.g. a hard-coded 20 May 2026) made a real post date look out of order.
  const addedToMakaugAt = createdAt || extra.added_to_makaug_at || null;
  const sourceDateOutOfOrder = publicSourceDateOutOfOrder(firstPostedRawForOrder, firstSeenOnlineAt, addedToMakaugAt);
  const sourceDateConflictLabel = 'Source date conflicts with first pickup, so makaug is confirming it from the platform.';
  return {
    city: extra.city || null,
    neighborhood: extra.neighborhood || null,
    street_name: extra.street_name || null,
    region: extra.region || null,
    resolved_location_label: extra.resolved_location_label || null,
    public_display_name: extra.public_display_name || null,
    preferred_contact_method: extra.preferred_contact_method || null,
    nearest_university: nearestUniversity || null,
    distance_to_uni_km: toNullableFloat(extra.distance_to_uni_km ?? extra.uni_distance),
    student_campus: nearestUniversity || extra.student_campus || null,
    student_universities: studentUniversities,
    land_title_available: landTitleAvailable || null,
    land_title_available_label: publicLandTitleAvailabilityLabel(landTitleAvailable) || null,
    video_url: videoUrl || null,
    video_urls: safeVideoUrls,
    video_tours: safeVideoTours,
    youtube_url: youtubeUrl || null,
    tiktok_url: tiktokUrl || null,
    thumbnail_url: sourceThumbnailUrl || null,
    source_thumbnail_url: sourceThumbnailUrl || null,
    video_thumbnail_url: sourceThumbnailUrl || null,
    cover_image_url: sourceThumbnailUrl || null,
    tiktok_thumbnail_url: tiktokThumbnailUrl || null,
    oembed_thumbnail_url: oembedThumbnailUrl || null,
    media_type: mediaType,
    media_duration: mediaDuration || null,
    image_count: imageCount,
    public_contact_phone: publicContactPhone || null,
    contact_phone: publicContactPhone || null,
    source_unavailable: sourceUnavailable,
    source_url_status: extra.source_url_status || extra.source_status || null,
    source_unavailable_reason: sourceUnavailableReason,
    found_online: extra.found_online === true,
    third_party_discovery_result: extra.found_online === true
      || extra.social_search_candidate === true
      || extra.sourced_inventory_candidate === true
      || /found|sourced/i.test(String(extra.source_badge || '')),
    social_search_candidate: extra.social_search_candidate === true,
    sourced_inventory_candidate: extra.sourced_inventory_candidate === true,
    source_badge: extra.source_badge || null,
    source_batch: extra.source_batch || null,
    source_registry_key: extra.source_registry_key || null,
    source_listing_key: extra.source_listing_key || null,
    canonical_location_id: extra.canonical_location_id || null,
    canonical_location_level: extra.canonical_location_level || null,
    location_precision: ['gps', 'area', 'district', 'region', 'country'].includes(locationPrecision) ? locationPrecision : null,
    location_resolution_status: extra.location_resolution_status || null,
    location_resolution_confidence: toNullableFloat(extra.location_resolution_confidence),
    source_platform: sourcePlatform || null,
    source_type: extra.source_type || null,
    source_name: extra.source_name ? publicSourceAccountName(extra.source_name, extra) : null,
    source_agent_name: (extra.source_agent_name || extra.source_name) ? publicSourceAccountName(extra.source_agent_name || extra.source_name, extra) : null,
    source_url: sourceUrl || null,
    source_urls: safeSourceUrls,
    first_seen_online_at: firstSeenOnlineAt,
    first_seen_online_label: extra.first_seen_online_label || null,
    first_posted_online_at: sourceDateOutOfOrder ? null : firstPostedOnlineAt,
    first_posted_online_label: sourceDateNeedsConfirmation
      ? sourceDateConfirmationLabel
      : (sourceDateOutOfOrder ? sourceDateConflictLabel : publicDateLabel(extra.first_posted_online_label)),
    source_published_at: sourceDateOutOfOrder ? null : sourcePublishedAt,
    source_published_label: sourceDateNeedsConfirmation
      ? sourceDateConfirmationLabel
      : (sourceDateOutOfOrder ? sourceDateConflictLabel : publicDateLabel(extra.source_published_label)),
    source_post_date_confidence: publicSourceDateConfidence(extra) || null,
    source_post_date_status: sourceDateNeedsConfirmation
      ? 'needs_source_platform_date_confirmation'
      : (sourceDateOutOfOrder ? 'source_date_conflicts_with_first_pickup' : (extra.source_post_date_status || null)),
    original_publish_date_status: sourceDateNeedsConfirmation
      ? sourceDateConfirmationLabel
      : (sourceDateOutOfOrder ? sourceDateConflictLabel : publicDateLabel(extra.original_publish_date_status)),
    added_to_makaug_at: addedToMakaugAt,
    added_to_makaug_label: extra.added_to_makaug_label || null,
    source_followers_label: extra.source_followers_label || null,
    source_audience_label: extra.source_audience_label || null,
    source_contact_url: sourceUnavailable ? null : (sourceContactUrl || null),
    source_contact_label: sourceUnavailable ? null : sourceContactLabel,
    source_contact_method: sourceContactMethod,
    source_contact_platform: sourceContactPlatform || null,
    source_hover_description: sourceHoverDescription || null,
    source_card_description: sourceHoverDescription || null,
    source_channel_url: extra.source_channel_url || extra.youtube_channel_url || null,
    youtube_channel_url: extra.youtube_channel_url || extra.source_channel_url || null,
    area_highlights: cleanPublicListingCopy(extra.area_highlights || ''),
    nearby_facilities: Array.isArray(extra.nearby_facilities) ? extra.nearby_facilities : [],
    size_raw: extra.size_raw || '',
    price_currency: extra.price_currency || null,
    price_original_currency: extra.price_original_currency || null,
    price_original: extra.price_original ?? null,
    price_fx_rate_ugx: extra.price_fx_rate_ugx ?? null,
    price_fx_as_of: extra.price_fx_as_of || null,
    featured: extra.featured === true,
    featured_at: extra.featured_at || null
  };
}

// The contact line must match the buttons shown (phone → Call/WhatsApp).
function publicListingContactLabel(safeExtra = {}, publicContactPhone = '', email = '') {
  return publicContactLabelFor({
    phone: publicContactPhone,
    email: email || '',
    platform: safeExtra.source_contact_platform || safeExtra.source_platform || '',
    hasSourceUrl: Boolean(safeExtra.source_contact_url)
  });
}

function publicPropertyRow(property, images = [], { privileged = false } = {}) {
  const {
    owner_edit_token_hash: _ownerEditTokenHash,
    id_number: _idNumber,
    id_document_name: _idDocumentName,
    id_document_url: _idDocumentUrl,
    ...safeProperty
  } = property || {};
  const safeExtra = publicExtraFields(property?.extra_fields, {
    createdAt: property?.created_at || null,
    omitTwimg: !privileged
  });
  const canonicalDisplay = canonicalDisplayLocationForRow({
    ...safeProperty,
    canonical_location_id: safeProperty.canonical_location_id || safeExtra.canonical_location_id,
    extra_fields: safeExtra
  });
  const foundOnlinePublic = isFoundOnlinePublicRow(property, safeExtra);
  // Found online: source media stays hidden; consented staff uploads are public.
  const foundOnlineImages = foundOnlinePublic ? foundOnlinePublicImages(images, property?.extra_fields) : null;
  const locationOverride = publicLocationOverrideForListing(safeProperty, safeExtra);
  const hasUsablePublicPin = isUsablePublicCoordinate(safeProperty.latitude, safeProperty.longitude);
  const publicTitle = foundOnlinePublic
    ? buildThirdPartyPublicTitle(safeProperty, safeExtra)
    : cleanListingTitle(safeProperty);
  const publicDescription = foundOnlinePublic
    ? buildThirdPartyPublicSummary(safeProperty, safeExtra)
    : cleanPublicListingCopy(safeProperty.description || '');
  const studentContext = studentUniversityContextFor(safeProperty, safeExtra);
  const publicContactPhone = publicContactPhoneForRow(property, safeExtra);
  const extraWithStudentContext = {
    ...safeExtra,
    // "Added to makaug" is when the listing was created here (P3), not a date
    // copied from the source record.
    added_to_makaug_at: safeProperty.created_at || safeExtra.added_to_makaug_at || null,
    added_to_makaug_label: null,
    source_contact_label: publicListingContactLabel(safeExtra, publicContactPhone, foundOnlinePublic ? '' : safeProperty.lister_email),
    public_contact_phone: publicContactPhone || null,
    contact_phone: publicContactPhone || null,
    ...(studentContext.nearest_university ? {
      nearest_university: studentContext.nearest_university,
      student_campus: studentContext.nearest_university,
      student_universities: studentContext.student_universities
    } : {}),
    ...(studentContext.distance_to_uni_km != null ? { distance_to_uni_km: studentContext.distance_to_uni_km } : {}),
    ...(publicContactPhone && cleanText(property?.extra_fields?.contact_phone_alt)
      ? { contact_phone_alt: cleanText(property.extra_fields.contact_phone_alt) }
      : {})
  };
  const row = {
    ...safeProperty,
    title: publicTitle,
    description: publicDescription,
    found_online_notice: foundOnlinePublic ? foundOnlinePublicNotice(property, safeExtra) : null,
    amenities: filterPublicAmenities(safeProperty.amenities),
    // Public label, not the stored enum ("shop_retail" → "Shop / retail space").
    property_type: publicPropertyTypeLabel(safeProperty.property_type),
    public_copy_reviewed: publicCopyReviewed(property, safeExtra),
    area: canonicalDisplay.area,
    district: canonicalDisplay.district,
    canonical_location_id: canonicalDisplay.canonical?.key || null,
    canonical_location_level: canonicalDisplay.level,
    latitude: !hasUsablePublicPin && locationOverride ? locationOverride.latitude : safeProperty.latitude,
    longitude: !hasUsablePublicPin && locationOverride ? locationOverride.longitude : safeProperty.longitude,
    nearest_university: studentContext.nearest_university || safeProperty.nearest_university || null,
    distance_to_uni_km: studentContext.distance_to_uni_km,
    student_universities: studentContext.student_universities,
    extra_fields: extraWithStudentContext,
    land_verification: buildUgNlisLandVerificationPack(property?.extra_fields || {}),    featured: safeProperty.featured === true || String(safeExtra?.featured || '').toLowerCase() === 'true',
    featured_at: safeProperty.featured_at || safeExtra?.featured_at || null,
    public_contact_phone: publicContactPhone || null,
    contact_phone: publicContactPhone || null,
    id_number_present: !!property?.id_number,
    id_document_present: !!property?.id_document_name,
    agent_id: foundOnlinePublic ? null : safeProperty.agent_id,
    lister_phone: foundOnlinePublic ? null : safeProperty.lister_phone,
    lister_email: foundOnlinePublic ? null : safeProperty.lister_email,
    // C15c: never a bare domain ("tiktok.com") for a found-online source.
    ...(foundOnlinePublic ? { lister_name: publicSourceAccountName(safeProperty.lister_name || safeExtra.source_name, safeExtra, safeProperty) } : {}),
    primary_image_url: foundOnlinePublic ? (foundOnlineImages[0]?.url || null) : safeProperty.primary_image_url,
    image: foundOnlinePublic ? (foundOnlineImages[0]?.url || null) : safeProperty.image,
    images: foundOnlinePublic ? foundOnlineImages : images,
    views_count: Math.max(0, Number(safeProperty.views_count || 0) || 0),
    engagement_count: Math.max(0, Number(safeProperty.engagement_count || 0) || 0),
    third_party_discovery_result: foundOnlinePublic,
    listing_origin: foundOnlinePublic ? 'found_online' : (safeProperty.listed_by || (safeProperty.agent_id || safeProperty.lister_type === 'agent' ? 'agent' : 'private')),
    ...publicSizePriceFields(safeProperty)
  };
  return publicListingPayload(row, { privileged });
}

async function loadPropertyWithImages(propertyId) {
  const property = await db.query(
    `SELECT
      p.*,
      CASE
        WHEN p.agent_id IS NOT NULL OR p.lister_type = 'agent' THEN 'agent'
        ELSE 'private'
      END AS listed_by,
      a.id AS agent_id,
      a.full_name AS agent_name,
      a.company_name AS agent_company,
      a.phone AS agent_phone,
      a.whatsapp AS agent_whatsapp,
      a.email AS agent_email,
      a.registration_status AS agent_registration_status
     FROM properties p
     LEFT JOIN agents a ON a.id = p.agent_id
     WHERE p.id = $1`,
    [propertyId]
  );

  if (!property.rows.length) return null;

  const images = await db.query(
    `SELECT id, url, is_primary, sort_order, slot_key, room_label
     FROM property_images
     WHERE property_id = $1
     ORDER BY is_primary DESC, sort_order ASC, created_at ASC`,
    [propertyId]
  );

  return {
    property: property.rows[0],
    images: images.rows
  };
}

async function loadAutomatedReviewForProperty(propertyId) {
  const loaded = await loadPropertyWithImages(propertyId);
  if (!loaded) return null;
  const { property, images } = loaded;
  const [
    previousListerListings,
    likelyDuplicates,
    reusedImages,
    idNumberMatches,
    matchingUsers
  ] = await Promise.all([
    db.query(
      `SELECT id, title, listing_type, district, area, price, status, created_at
       FROM properties
       WHERE id <> $1
         AND (
           ($2::text IS NOT NULL AND lister_phone = $2)
           OR ($3::text IS NOT NULL AND LOWER(COALESCE(lister_email, '')) = LOWER($3))
         )
       ORDER BY created_at DESC
       LIMIT 20`,
      [propertyId, property.lister_phone || null, property.lister_email || null]
    ),
    // C10: strong-evidence candidates only (utils/duplicateEvidence.js).
    db.query(DUPLICATE_CANDIDATES_SQL, duplicateCandidateParams({ ...property, id: propertyId })),
    db.query(
      `SELECT DISTINCT p.id, p.title, p.status, i.url
       FROM property_images current_i
       JOIN property_images i ON i.url = current_i.url AND i.property_id <> current_i.property_id
       JOIN properties p ON p.id = i.property_id
       WHERE current_i.property_id = $1
       ORDER BY p.title ASC
       LIMIT 20`,
      [propertyId]
    ),
    db.query(
      `SELECT id, title, lister_name, lister_phone, lister_email, status, created_at
       FROM properties
       WHERE id <> $1
         AND $2::text IS NOT NULL
         AND id_number = $2
       ORDER BY created_at DESC
       LIMIT 20`,
      [propertyId, property.id_number || null]
    ),
    db.query(
      `SELECT id, first_name, last_name, phone, email, role, status, created_at
       FROM users
       WHERE ($1::text IS NOT NULL AND phone = $1)
          OR ($2::text IS NOT NULL AND LOWER(COALESCE(email, '')) = LOWER($2))
       ORDER BY created_at DESC
       LIMIT 20`,
      [property.lister_phone || null, property.lister_email || null]
    )
  ]);

  const externalDuplicateScan = getCachedExternalDuplicateScan(property);

  return buildAutomatedListingReview({
    listing: property,
    images,
    previousListerListings: previousListerListings.rows,
    likelyDuplicates: classifyDuplicates({ ...property, id: propertyId }, likelyDuplicates.rows, reusedImages.rows),
    reusedImages: reusedImages.rows,
    idNumberMatches: idNumberMatches.rows,
    matchingUsers: matchingUsers.rows,
    externalDuplicateScan
  });
}

async function issueListingSubmitOtp({ channel = 'phone', phone = '', email = '', preferredLanguage = 'en', audience = 'listing' }) {
  const resolvedChannel = String(channel || 'phone').toLowerCase() === 'email' ? 'email' : 'phone';
  const identifier = resolvedChannel === 'email' ? normalizeEmail(email) : normalizeUgPhone(phone);
  const overrideAllowed = canUseAdminOtpOverride({ channel: resolvedChannel, identifier });
  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const expiresMinutes = Math.max(parseInt(process.env.OTP_EXPIRES_MINUTES || '10', 10), 1);
  const normalizedLanguage = normalizePreferredLanguage(preferredLanguage);
  const otpCopy = getListingOtpCopy(normalizedLanguage, { otp, expiresMinutes, audience });
  if (!identifier) {
    throw new Error('Missing OTP identifier');
  }

  await db.query(
    "UPDATE otps SET used = TRUE WHERE phone = $1 AND purpose = 'listing_submit' AND used = FALSE",
    [identifier]
  );

  await db.query(
    `INSERT INTO otps (phone, code, purpose, expires_at)
     VALUES ($1, $2, 'listing_submit', NOW() + ($3::text || ' minutes')::interval)`,
    [identifier, otp, String(expiresMinutes)]
  );

  const emailDeliveryConfirmed = (delivery) => delivery?.sent === true && delivery?.mocked !== true;

  if (resolvedChannel === 'email') {
    let delivery = null;
    try {
      delivery = await sendOtpEmail({
        to: identifier,
        subject: audience === 'agent' ? 'makaug agent verification code' : 'makaug listing verification code',
        otp,
        expiresMinutes,
        purpose: audience === 'agent' ? 'agent' : 'listing',
        intro: audience === 'agent'
          ? 'Welcome to makaug broker verification. Use this code to continue your broker application.'
          : 'Use this code to continue publishing your property on makaug.',
        footer: otpCopy
      });
    } catch (error) {
      logger.error('Listing OTP email failed:', error.message);
      if (overrideAllowed) {
        logger.warn('Listing OTP email failed, using ADMIN_OTP_OVERRIDE_CODE fallback');
        return { otp, expiresMinutes, channel: resolvedChannel, identifier };
      }
      const sendError = new Error('Failed to send OTP email');
      sendError.status = 400;
      throw sendError;
    }
    if (process.env.NODE_ENV === 'production' && !emailDeliveryConfirmed(delivery)) {
      logger.warn('Listing email OTP delivery unavailable', { channel: resolvedChannel, delivery });
      if (overrideAllowed) {
        logger.warn('Listing OTP email delivery unavailable, using ADMIN_OTP_OVERRIDE_CODE fallback');
        return { otp, expiresMinutes, channel: resolvedChannel, identifier };
      }
      const reason = String(delivery?.error || delivery?.reason || '').toLowerCase();
      const configError = new Error(
        (reason.includes('smtpclientauthentication') || reason.includes('5.7.139'))
          ? 'Email OTP is blocked by Microsoft 365 tenant policy. Enable Authenticated SMTP or configure Microsoft Graph mail delivery.'
          : 'Email OTP delivery provider is not configured'
      );
      configError.status = 400;
      throw configError;
    }
  } else {
    const deliveryResult = await sendPhoneOtp({
      to: identifier,
      message: otpCopy,
      email: normalizeEmail(email),
      otp,
      expiresMinutes
    });
    if (!deliveryResult.ok) {
      logger.error('Listing phone OTP failed', {
        attempts: deliveryResult.attempts,
        failureReason: deliveryResult.failureReason || 'phone_otp_delivery_failed'
      });
      if (overrideAllowed) {
        logger.warn('Listing phone OTP failed, using ADMIN_OTP_OVERRIDE_CODE fallback');
        return { otp, expiresMinutes, channel: resolvedChannel, identifier, deliveryChannel: 'whatsapp' };
      }
      const sendError = new Error('Failed to send OTP');
      sendError.status = 400;
      throw sendError;
    }
    return {
      otp,
      expiresMinutes,
      channel: resolvedChannel,
      identifier,
      deliveryChannel: deliveryResult.channel === 'email' ? 'email' : 'whatsapp'
    };
  }

  return { otp, expiresMinutes, channel: resolvedChannel, identifier, deliveryChannel: 'email' };
}

function parseBooleanLike(value, fallback = false) {
  if (typeof value === 'boolean') return value;
  const text = cleanText(value).toLowerCase();
  if (!text) return fallback;
  if (['1', 'true', 'yes', 'y', 'on'].includes(text)) return true;
  if (['0', 'false', 'no', 'n', 'off'].includes(text)) return false;
  return fallback;
}

function identityVerificationConfirmedFromBody(body = {}, checklist = {}) {
  if (parseBooleanLike(body.identity_verified, false)) return true;
  if (parseBooleanLike(body.identityVerified, false)) return true;
  if (parseBooleanLike(body.identity_document_verified, false)) return true;
  if (parseBooleanLike(body.identityDocumentVerified, false)) return true;
  if (parseBooleanLike(body.id_document_clear_and_matches, false)) return true;
  if (parseBooleanLike(checklist.identity_document_verified, false)
      && parseBooleanLike(checklist.identity_number_matches_document, false)) return true;
  if (parseBooleanLike(checklist.identity_verified, false)) return true;
  return false;
}

function normalizeStructuredRejectionReasons(body = {}) {
  const rawReasons = body.structured_rejection_reasons
    || body.rejection_reasons
    || body.structuredRejectionReasons
    || body.rejectionReasons
    || [];
  return asArray(rawReasons)
    .map((item) => cleanText(item).toLowerCase().replace(/[^a-z0-9_ -]+/g, '').replace(/\s+/g, '_'))
    .filter(Boolean)
    .slice(0, 8);
}

function buildManualOwnerStatusNotification({ listing = {}, status, reason }) {
  const message = buildOwnerStatusMessage({ listing, status, reason });
  const phone = cleanText(listing.lister_phone);
  const email = cleanText(listing.lister_email);
  return {
    email: {
      sent: false,
      reason: email ? 'manual_first_fast_status_update' : 'no_lister_email',
      subject: message.subject,
      message: message.text
    },
    whatsapp: {
      sent: false,
      reason: phone ? 'manual_first_fast_status_update' : 'no_lister_phone',
      phone: phone || null,
      message: message.whatsapp,
      manual_url: phone ? getDirectWhatsAppUrl(phone, message.whatsapp) : ''
    }
  };
}

async function getPrimaryImageUrlForProperty(propertyId) {
  if (!propertyId) return '';
  try {
    const result = await db.query(
      `SELECT url
       FROM property_images
       WHERE property_id = $1
       ORDER BY is_primary DESC, sort_order ASC, created_at ASC
       LIMIT 1`,
      [propertyId]
    );
    return cleanText(result.rows[0]?.url || '');
  } catch (error) {
    logger.warn('Unable to load primary listing image for notification', {
      property_id: propertyId,
      message: error.message
    });
    return '';
  }
}

function propertyExtraFieldsObject(row = {}) {
  return (() => {
    if (row.extra_fields && typeof row.extra_fields === 'object') return row.extra_fields;
    if (typeof row.extra_fields !== 'string') return {};
    try {
      const parsed = JSON.parse(row.extra_fields);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  })();
}

function isSourcedInventoryCandidateRecord(row = {}) {
  const extra = propertyExtraFieldsObject(row);
  const source = cleanText(row.source || extra.source).toLowerCase();
  const listedVia = cleanText(row.listed_via || extra.listed_via).toLowerCase();
  return row.sourced_inventory_candidate === true
    || row.found_online_candidate === true
    || extra.sourced_inventory_candidate === true
    || extra.found_online_candidate === true
    || extra.found_online === true
    || source === 'sourced_inventory_candidate_v1'
    || source === 'found_online_property_source_v1'
    || listedVia === 'sourced_inventory'
    || listedVia === 'found_online';
}

function sourcedInventoryApprovalPolicy({ nextStatus = '', row = {}, requestedOverride = false } = {}) {
  const isSourcedCandidate = isSourcedInventoryCandidateRecord(row);
  const approvalRequested = cleanText(nextStatus).toLowerCase() === 'approved';
  return {
    isSourcedCandidate,
    requestedOverride: approvalRequested && requestedOverride === true,
    usesExemption: approvalRequested && isSourcedCandidate,
    invalidOverride: approvalRequested && requestedOverride === true && !isSourcedCandidate,
    hasLocation: sourcedCandidateRecordHasApprovalLocation(row)
  };
}

function sourcedCandidateRecordHasApprovalLocation(row = {}) {
  const extra = propertyExtraFieldsObject(row);
  const hasCoordinates = row.latitude != null && row.longitude != null;
  return Boolean(
    cleanText(row.area)
      || cleanText(row.district)
      || cleanText(row.address)
      || cleanText(row.location)
      || cleanText(extra.area)
      || cleanText(extra.district)
      || cleanText(extra.location)
      || cleanText(extra.source_area)
      || cleanText(extra.source_location)
      || cleanText(extra.location_label)
      || hasCoordinates
  );
}

function canonicalApprovalLocationForRecord(row = {}, options = {}) {
  const allowDistrictNode = options.allowDistrictNode === true;
  const extra = propertyExtraFieldsObject(row);
  const stored = canonicalLocationByKey(extra.canonical_location_id);
  const exact = canonicalizeUgandaLocation(row.area, row.district);
  const candidate = stored || exact;
  if (!candidate || candidate.level === 'region') return null;
  if (IS_SOUTH_AFRICA && candidate.level !== 'suburb') return null;
  if (!IS_SOUTH_AFRICA && candidate.level === 'district' && !allowDistrictNode) return null;
  if (exact && stored && exact.key !== stored.key) return null;
  if (normalizeDistrict(row.district) !== candidate.district) return null;
  if (!areaTextMatchesCanonicalLocation(row.area, candidate)) return null;
  return candidate;
}

function publicCanonicalLocationPayload(item = {}) {
  const province = item.province || (IS_SOUTH_AFRICA ? item.district : null);
  const municipality = IS_SOUTH_AFRICA
    ? (item.municipality || item.district_municipality || province)
    : null;
  const parentPathParts = IS_SOUTH_AFRICA
    ? (item.level === 'province'
      ? ['South Africa']
      : [item.level === 'suburb' ? (item.city || item.town) : null, municipality, province])
    : [];
  return {
    id: item.canonical_key || item.key,
    canonical_location_id: item.canonical_key || item.key,
    name: item.display_label || item.location || item.name,
    label: item.display_label || item.label || item.location || item.name,
    district: IS_SOUTH_AFRICA ? municipality : item.district,
    province,
    municipality,
    district_municipality: IS_SOUTH_AFRICA ? (item.district_municipality || null) : null,
    city: item.city || item.town || null,
    suburb: item.suburb || (item.level === 'suburb' ? (item.location || item.name) : null),
    town: item.town || '',
    subcounty: item.subcounty || '',
    region: activeRegionForDistrict(IS_SOUTH_AFRICA ? province : item.district),
    level: item.level,
    type_label: IS_SOUTH_AFRICA
      ? (item.level === 'province' ? 'Province' : item.level === 'city' ? 'City / main place' : 'Suburb')
      : (item.level === 'road' ? 'Main road' : item.level === 'district' ? 'District' : ['city', 'town'].includes(item.level) ? 'Town / city' : 'Neighborhood'),
    parent_path: IS_SOUTH_AFRICA
      ? Array.from(new Set(parentPathParts.filter(Boolean))).join(', ')
      : (item.level === 'district' ? 'Uganda' : `${item.district} District`),
    listing_count: Number(item.listing_count) || 0,
    match: item.match || 'exact_alias',
    did_you_mean: item.did_you_mean === true,
    auto_resolvable: Object.prototype.hasOwnProperty.call(item, 'auto_resolvable')
      ? item.auto_resolvable === true
      : item.match === 'exact_alias',
    confidence: Number(item.confidence) || 0,
    latitude: Number.isFinite(item.latitude ?? item.lat) ? Number(item.latitude ?? item.lat) : null,
    longitude: Number.isFinite(item.longitude ?? item.lng) ? Number(item.longitude ?? item.lng) : null,
    hint: item.hint || ''
  };
}

router.get('/locations/catalog', (req, res) => {
  // One district at a time (C4): "?district=Entebbe" (a town, not a district)
  // or no district used to return all ~11,400 places in one answer.
  const district = normalizeDistrict(req.query.district);
  if (!district) {
    res.set('Cache-Control', 'public, max-age=300');
    return res.status(400).json({
      ok: false,
      error: 'Pass a known district, for example ?district=Kampala.',
      data: [],
      meta: { canonical: true, district: null, count: 0, requested: String(req.query.district || '').slice(0, 80) || null }
    });
  }
  // Location registry changes on deploy. Caching this the same way as listing
  // search left staff on a stale neighbourhood list (Kyaninga missing under
  // Fort Portal, 30 Nov 2026): fetch() follows the HTTP cache even after a
  // hard reload. The catalogue is small and loaded once per district per page.
  setPublicPropertiesCacheHeaders(res, false);
  const locations = canonicalLocationOptions()
    .filter((item) => (IS_SOUTH_AFRICA ? item.province === district : item.district === district))
    .filter((item) => !['district', 'region', 'province'].includes(item.level))
    .flatMap((item) => {
      const payload = publicCanonicalLocationPayload({ ...item, match: 'exact_alias', confidence: 1, auto_resolvable: true });
      const towns = !IS_SOUTH_AFRICA && item.district === 'Kampala'
        ? kampalaTownsForArea(item.location || item.name)
        : [];
      if (towns.length < 2) return [payload];
      return towns.map((town) => ({ ...payload, town, city: town }));
    });
  return res.json({
    ok: true,
    data: locations,
    meta: { canonical: true, district: district || null, count: locations.length }
  });
});

async function refreshPublicLocationSuggestionCounts(cacheKey, listingType, studentPortal) {
  if (publicLocationSuggestInflight.has(cacheKey)) return publicLocationSuggestInflight.get(cacheKey);
  const pending = (async () => {
  const values = [];
  const filters = [
    publicLivePropertyStatusSql('p'),
    `NOT ${publicLaunchTestListingFastCondition('p')}`,
    publicHasPhotoOrVideoSql('p')
  ];
  if (studentPortal || listingType === 'student') {
    addFilter(filters, values, '(p.listing_type IN (?, ?) OR (p.listing_type = ? AND p.students_welcome = ?))', 'student', 'students', 'rent', true);
  } else if (LISTING_TYPES.includes(listingType)) {
    addFilter(filters, values, 'p.listing_type = ?', listingType);
  }
  const result = await withPublicPropertyDatabaseRetry(() => db.query(
    `SELECT
       p.extra_fields->>'canonical_location_id' AS canonical_location_id,
       p.extra_fields->>'canonical_location_level' AS canonical_location_level,
       p.area,
       p.district,
       COUNT(*)::int AS listing_count
     FROM properties p
     WHERE ${filters.join(' AND ')}
     GROUP BY
       p.extra_fields->>'canonical_location_id',
       p.extra_fields->>'canonical_location_level',
       p.area,
       p.district`,
    values
  ));
  const canonicalRows = canonicalizeLocationRows(result.rows);
  const directCounts = new Map(canonicalRows.map((row) => [row.canonical_key, Number(row.listing_count) || 0]));
  const counts = canonicalLocationRollupCounts(directCounts);
  if (!IS_SOUTH_AFRICA) {
    const roads = require('../utils/ugandaLocationRegistry');
    roads.MAIN_ROAD_CORRIDORS.forEach((road) => {
      const corridor = roads.mainRoadCorridorByKey(road.key);
      counts.set(road.key, roads.mainRoadLiveListingCount(corridor, result.rows));
    });
  }
  const cached = {
    createdAt: Date.now(),
    counts
  };
  publicLocationSuggestCache.set(cacheKey, cached);
  return cached.counts;
  })();
  publicLocationSuggestInflight.set(cacheKey, pending);
  try {
    return await pending;
  } finally {
    publicLocationSuggestInflight.delete(cacheKey);
  }
}

async function loadPublicLocationSuggestionCounts({ listingType = '', studentPortal = false } = {}) {
  const cacheKey = studentPortal ? 'student' : (LISTING_TYPES.includes(listingType) ? listingType : 'all');
  const cached = publicLocationSuggestCache.get(cacheKey);
  const fresh = cached && (Date.now() - cached.createdAt) <= PUBLIC_LOCATION_SUGGEST_CACHE_TTL_MS;
  if (cached && !fresh) {
    const { runBackgroundWork } = require('../config/database');
    runBackgroundWork(() => refreshPublicLocationSuggestionCounts(cacheKey, listingType, studentPortal)).catch((error) => {
      logger.warn('Background location suggestion count refresh failed', { message: error.message });
    });
    return cached.counts;
  }
  if (fresh) return cached.counts;
  return refreshPublicLocationSuggestionCounts(cacheKey, listingType, studentPortal);
}

router.get('/locations/resolve', async (req, res, next) => {
  try {
    setPublicPropertiesCacheHeaders(res, true);
    const query = cleanText(req.query.q || req.query.query).slice(0, 180);
    const district = cleanText(req.query.district).slice(0, 80);
    const counts = await loadPublicLocationSuggestionCounts();
    const resolution = resolveCanonicalUgandaLocation(query, district, { counts });
    const match = resolution.match
      ? publicCanonicalLocationPayload({
        ...resolution.match,
        listing_count: Number(counts.get(resolution.match.key)) || 0,
        match: resolution.match_type,
        confidence: resolution.confidence,
        auto_resolvable: true
      })
      : null;
    let candidates = resolution.candidates.map((item) => {
      const selected = resolution.status === 'matched' && resolution.match?.key === item.key;
      return publicCanonicalLocationPayload({
        ...item,
        listing_count: Number(counts.get(item.key)) || 0,
        match: selected
          ? resolution.match_type
          : resolution.status === 'matched' ? 'alternative_exact_alias' : resolution.match_type,
        did_you_mean: resolution.status === 'matched' && !selected,
        confidence: selected ? 1 : 0,
        auto_resolvable: selected
      });
    });
    if (resolution.status === 'unmatched') {
      candidates = canonicalLocationSuggestions(query, counts, 8, { district })
        .filter((item) => item.auto_resolvable !== true)
        .map(publicCanonicalLocationPayload);
    }
    const hintPayloads = crossDistrictStaffLocationHints(query, district).map(publicCanonicalLocationPayload);
    if (hintPayloads.length) {
      const seen = new Set(candidates.map((item) => item.canonical_location_id || item.id));
      candidates = [
        ...hintPayloads.filter((item) => !seen.has(item.canonical_location_id || item.id)),
        ...candidates
      ];
    }
    const suggestionRequired = resolution.status === 'unmatched' && candidates.length > 0;
    return res.json({
      ok: true,
      data: match,
      meta: {
        canonical: true,
        query,
        status: suggestionRequired ? 'suggestion_required' : resolution.status,
        unmatched: resolution.status !== 'matched',
        approval_blocked: resolution.status !== 'matched',
        match: resolution.match_type,
        matched_query: resolution.matched_query || null,
        confidence: resolution.confidence,
        candidates,
        did_you_mean: suggestionRequired,
        did_you_mean_suggestions: suggestionRequired ? candidates : []
      }
    });
  } catch (error) {
    if (sendPublicPropertySearchUnavailable(res, error)) return undefined;
    return next(error);
  }
});

// The list-property map sends the geocoder's address parts and the pin when
// the typed text and the most specific part are not catalogue places
// ("Kira Junior School" -> Jjanda, Kira, Wakiso). Free: no geocoder is called here.
router.get('/locations/resolve-address', (req, res) => {
  setPublicPropertiesCacheHeaders(res, true);
  const registry = require('../utils/locationRegistry');
  const split = (value) => String(value || '').split('|').map((part) => cleanText(part).slice(0, 80)).filter(Boolean).slice(0, 8);
  const resolution = typeof registry.resolveCanonicalUgandaLocationFromAddress === 'function'
    ? registry.resolveCanonicalUgandaLocationFromAddress({
      specific: split(req.query.specific),
      broad: split(req.query.broad),
      lat: req.query.lat,
      lng: req.query.lng
    })
    : { status: 'unmatched', match: null };
  const data = resolution.status === 'matched' && resolution.match
    ? {
      ...publicCanonicalLocationPayload({
        ...resolution.match,
        // The cascade, the guard and submit accept one exact catalogue place;
        // resolved_by tells the page how it was chosen.
        match: 'exact_alias',
        confidence: 1,
        auto_resolvable: true
      }),
      resolved_by: resolution.resolved_by,
      matched_part: resolution.matched_part,
      distance_km: resolution.distance_km
    }
    : null;
  return res.json({
    ok: true,
    data,
    meta: {
      canonical: true,
      status: data ? 'matched' : 'unmatched',
      resolved_by: data ? resolution.resolved_by : null,
      district_hint: resolution.district_hint || null
    }
  });
});

router.get('/locations/suggest', async (req, res, next) => {
  try {
    setPublicPropertiesCacheHeaders(res, true);
    const query = cleanText(req.query.q || req.query.query).slice(0, 120);
    const district = cleanText(req.query.district).slice(0, 80);
    const rawListingCategory = cleanText(req.query.listing_type || req.query.type || req.query.category);
    const categoryToken = rawListingCategory.toLowerCase().replace(/[\s/.-]+/g, '_');
    const categoryCommercialType = COMMERCIAL_PROPERTY_TYPES.includes(categoryToken) ? categoryToken : '';
    const listingType = categoryCommercialType ? 'commercial' : normalizeListingType(rawListingCategory);
    const studentPortal = parseBooleanLike(req.query.student_portal, false);
    const limit = Math.max(1, Math.min(8, toNullableInt(req.query.limit) || 8));
    if (!query) {
      return res.json({ ok: true, data: [], meta: { canonical: true, max_results: limit } });
    }

    if (!IS_SOUTH_AFRICA) {
      const roads = require('../utils/ugandaLocationRegistry');
      const road = roads.mainRoadCorridorByQuery(query);
      if (road) {
        const districts = Array.from(new Set(road.areas.map((area) => area.district)));
        const counts = await loadPublicLocationSuggestionCounts({ listingType, studentPortal });
        return res.json({
          ok: true,
          data: [publicCanonicalLocationPayload({
            key: road.key,
            canonical_key: road.key,
            name: road.name,
            location: road.name,
            district: districts.length === 1 ? districts[0] : districts.slice(0, 2).join(', '),
            level: 'road',
            match: 'exact_alias',
            confidence: 1,
            auto_resolvable: true,
            listing_count: Number(counts.get(road.key)) || 0
          })],
          meta: {
            canonical: true,
            query,
            max_results: limit,
            road: true,
            road_areas: road.areas.map((area) => area.name),
            did_you_mean: false,
            did_you_mean_suggestions: [],
            disambiguation_required: false,
            disambiguation_suggestions: [],
            unmatched: false,
            approval_blocked: false
          }
        });
      }
    }

    const counts = await loadPublicLocationSuggestionCounts({ listingType, studentPortal });
    const suggestions = simplifyPublicTypeaheadSuggestions(
      canonicalLocationSuggestions(query, counts, 40, { district }),
      limit
    );
    const exactSuggestions = suggestions.filter((item) => item.match === 'exact_alias' && item.auto_resolvable === true);
    const disambiguationSuggestions = suggestions.filter((item) => item.match === 'exact_alias' && item.auto_resolvable !== true);
    const didYouMeanSuggestions = suggestions.filter((item) => item.match !== 'exact_alias');
    return res.json({
      ok: true,
      data: exactSuggestions.map(publicCanonicalLocationPayload),
      meta: {
        canonical: true,
        query,
        max_results: limit,
        did_you_mean: didYouMeanSuggestions.length > 0,
        did_you_mean_suggestions: didYouMeanSuggestions.map(publicCanonicalLocationPayload),
        disambiguation_required: disambiguationSuggestions.length > 0,
        disambiguation_suggestions: disambiguationSuggestions.map(publicCanonicalLocationPayload),
        unmatched: exactSuggestions.length === 0,
        approval_blocked: exactSuggestions.length === 0
      }
    });
  } catch (error) {
    if (sendPublicPropertySearchUnavailable(res, error)) return undefined;
    return next(error);
  }
});

router.get('/suggestions', async (req, res, next) => {
  try {
    const query = cleanText(req.query.query).toLowerCase();
    const type = normalizeListingType(req.query.type || req.query.listing_type);

    if (query.length < 1) {
      return res.json({ ok: true, data: [] });
    }

    const listingTypeFilter = LISTING_TYPES.includes(type) ? type : null;

    const values = [`%${query}%`];
    let whereType = '';
    if (listingTypeFilter) {
      if (listingTypeFilter === 'student') {
        values.push('student', 'students');
        whereType = ` AND listing_type IN ($2, $3)`;
      } else {
        values.push(listingTypeFilter);
        whereType = ` AND listing_type = $2`;
      }
    }

    const areas = await db.query(
      `SELECT DISTINCT area
       FROM properties p
       WHERE ${publicLivePropertyStatusSql('p')}
         AND ${publicHasPhotoOrVideoSql('p')}
         AND area ILIKE $1${whereType}
       ORDER BY area ASC
       LIMIT 20`,
      values
    );

    const streets = await db.query(
      `SELECT DISTINCT extra_fields->>'street_name' AS street_name
       FROM properties p
       WHERE ${publicLivePropertyStatusSql('p')}
         AND ${publicHasPhotoOrVideoSql('p')}
         AND COALESCE(extra_fields->>'street_name', '') ILIKE $1${whereType}
       ORDER BY extra_fields->>'street_name' ASC
       LIMIT 20`,
      values
    );

    const districts = ACTIVE_PRIMARY_REGIONS.filter((d) => d.toLowerCase().includes(query)).slice(0, 20);

    let universities = [];
    if (listingTypeFilter === 'student' || cleanText(req.query.for) === 'students') {
      universities = UNIVERSITIES.filter((u) => u.toLowerCase().includes(query)).slice(0, 20);
    }

    const items = [];

    areas.rows.forEach((r) => {
      if (r.area) items.push({ label: r.area, category: 'area' });
    });
    streets.rows.forEach((r) => {
      if (r.street_name) items.push({ label: r.street_name, category: 'street' });
    });

    districts.forEach((d) => items.push({ label: d, category: 'district' }));
    universities.forEach((u) => items.push({ label: u, category: 'university' }));

    const dedup = [];
    const seen = new Set();
    for (const item of items) {
      const key = item.label.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      dedup.push(item);
      if (dedup.length >= 25) break;
    }

    return res.json({ ok: true, data: dedup });
  } catch (error) {
    return next(error);
  }
});


// The homepage hero and about-page totals use the unfiltered public list
// (status=approved&public_only=1 only). Those counts should include live
// short stays. A typed, area, price or featured filter must not.
function isSiteWidePublicInventoryQuery({
  studentPortal,
  listingType,
  district,
  area,
  referenceLookup,
  canonicalLocationScope,
  featuredFilterRequested,
  listingOrigin,
  minPrice,
  maxPrice,
  minBeds,
  maxBeds,
  bathrooms,
  propertyType,
  amenities,
  furnished,
  minSize,
  maxSize,
  maxStudentDistanceKm,
  studentCampus,
  landTitleType,
  landTitleAvailable,
  transactionType,
  commercialType,
  hasRadiusSearch,
  listIds = null
} = {}) {
  return !studentPortal
    && !listingType
    && !district
    && !area
    && !referenceLookup
    && !(canonicalLocationScope?.selected && canonicalLocationScope.selected.length)
    && !featuredFilterRequested
    && !listingOrigin
    && minPrice == null && maxPrice == null
    && minBeds == null && maxBeds == null && bathrooms == null
    && !propertyType
    && !(Array.isArray(amenities) && amenities.length)
    && !furnished
    && minSize == null && maxSize == null
    && maxStudentDistanceKm == null
    && !studentCampus
    && !landTitleType && !landTitleAvailable
    && !transactionType && !commercialType
    && !hasRadiusSearch
    && !listIds;
}

// ?ids=<uuid>,<uuid>: these properties and no others, by the same rules as any
// list (what is taken off, sold or hidden is not in the answer). The cards of a
// WhatsApp search are read this way (services/shuffleDeckService.js).
const LIST_IDS_MAX = 100;
function requestedListIds(query = {}) {
  if (query.ids === undefined || query.ids === null) return null;
  return [...new Set((Array.isArray(query.ids) ? query.ids : String(query.ids).split(','))
    .map((id) => String(id || '').trim().toLowerCase())
    .filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)))].slice(0, LIST_IDS_MAX);
}

async function listPropertiesHandler(req, res, next) {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const filters = [];
    const values = [];
    const listIds = requestedListIds(req.query);
    if (listIds) addFilter(filters, values, 'p.id = ANY(?::uuid[])', listIds);

    const rawListingCategory = cleanText(req.query.listing_type || req.query.type || req.query.category);
    const categoryToken = rawListingCategory.toLowerCase().replace(/[\s/.-]+/g, '_');
    const categoryCommercialType = COMMERCIAL_PROPERTY_TYPES.includes(categoryToken) ? categoryToken : '';
    const listingType = categoryCommercialType ? 'commercial' : normalizeListingType(rawListingCategory);
    const studentPortal = parseBooleanLike(req.query.student_portal, false);
    const district = cleanText(req.query.district);
    const area = cleanText(req.query.area || req.query.search || req.query.query);
    const referenceLookup = listingReferenceQuery(area);
    let canonicalLocationKeys = parseCanonicalLocationKeys(req.query);
    let roadScope = null;
    if (!IS_SOUTH_AFRICA && !referenceLookup) {
      const roads = require('../utils/ugandaLocationRegistry');
      const matchedRoads = [
        ...canonicalLocationKeys.map((key) => roads.mainRoadCorridorByKey(key)).filter(Boolean),
        ...((!canonicalLocationKeys.length && area) ? [roads.mainRoadCorridorByQuery(area)].filter(Boolean) : [])
      ];
      if (matchedRoads.length) {
        const roadKeys = new Set(matchedRoads.map((road) => road.key));
        canonicalLocationKeys = canonicalLocationKeys.filter((key) => !roadKeys.has(key));
        roadScope = roads.mainRoadSearchScope(matchedRoads.map((road) => road.key));
      }
    }
    if (!canonicalLocationKeys.length && (area || district) && !referenceLookup && !roadScope) {
      const legacyCanonicalLocation = canonicalizeUgandaLocation(area, district);
      if (legacyCanonicalLocation) canonicalLocationKeys = [legacyCanonicalLocation.key];
    }
    const requestedNearbyKm = toNullableFloat(req.query.nearby_km ?? req.query.nearbyKm ?? req.query.nearby);
    const nearbyKm = Math.max(0, Math.min(7, requestedNearbyKm ?? 0));
    const placeScope = canonicalLocationSearchScope(canonicalLocationKeys, nearbyKm);
    const canonicalLocationScope = roadScope
      ? {
        selected: [...roadScope.selected, ...placeScope.selected],
        exact: [...roadScope.exact, ...placeScope.exact],
        nearby: placeScope.nearby,
        area_names: roadScope.area_names,
        area_districts: roadScope.area_districts
      }
      : placeScope;
    const inArea = inAreaKeysForSelectedLocations(canonicalLocationScope.selected);
    canonicalLocationScope.in_area_keys = inArea.keys;
    canonicalLocationScope.in_area_prefixes = inArea.prefixes;
    if (canonicalLocationKeys.length !== placeScope.selected.length) {
      return res.status(400).json({
        ok: false,
        error: `Choose a valid suggested ${ACTIVE_COUNTRY_NAME} location before searching.`,
        data: {
          invalid_location_ids: canonicalLocationKeys.filter((key) => !canonicalLocationByKey(key))
        }
      });
    }
    const status = cleanText(req.query.status || 'approved').toLowerCase();
    const minPrice = toNullableInt(req.query.min_price || req.query.minPrice);
    const maxPrice = toNullableInt(req.query.max_price || req.query.maxPrice);
    const minBeds = toNullableInt(req.query.min_beds || req.query.bedrooms);
    const maxBeds = toNullableInt(req.query.max_beds);
    const bathrooms = toNullableInt(req.query.bathrooms);
    const propertyType = cleanText(req.query.property_type || req.query.propertyType);
    const listingOrigin = normalizeListingOrigin(req.query.listing_origin || req.query.listingOrigin || req.query.origin_type);
    const amenities = asArray(req.query.amenities).map((item) => cleanText(item).toLowerCase()).filter(Boolean);
    const furnished = cleanText(req.query.furnished || req.query.furnishing).toLowerCase();
    const minSize = toNullableFloat(req.query.min_size || req.query.minSize || req.query.min_area_sqm || req.query.minAreaSqm || req.query.min_acres || req.query.minAcres);
    const maxSize = toNullableFloat(req.query.max_size || req.query.maxSize || req.query.max_area_sqm || req.query.maxAreaSqm || req.query.max_acres || req.query.maxAcres);
    const maxStudentDistanceKm = toNullableFloat(req.query.max_distance_km || req.query.distance_to_uni_km || req.query.distanceToUniKm);
    const studentCampus = cleanText(req.query.studentCampus || req.query.student_campus);
    const landTitleType = cleanText(req.query.landTitleType || req.query.land_title_type);
    const landTitleAvailable = normalizeLandTitleAvailability(req.query.landTitleAvailable ?? req.query.land_title_available ?? req.query.titleAvailable ?? req.query.title_available);
    const commercialType = cleanText(req.query.commercialType || req.query.commercial_type || categoryCommercialType);
    const transactionType = normalizeCommercialTransactionType(req.query.transactionType || req.query.transaction_type);
    const currency = cleanText(req.query.currency || CANONICAL_PROPERTY_CURRENCY).toUpperCase();
    const source = cleanText(req.query.source || 'web_search');
    const language = cleanText(req.query.language || req.query.lang || 'en').toLowerCase();
    const sessionId = cleanText(req.query.session || req.query.session_id || req.query.guest_session_id);
    const locationSource = cleanText(req.query.locationSource || req.query.location_source);
    const publicOnly = parseBooleanLike(req.query.public_only || req.query.publicOnly, false);
    const featuredRaw = req.query.featured ?? req.query.is_featured ?? req.query.isFeatured;
    const featuredFilterRequested = featuredRaw !== undefined && featuredRaw !== null && cleanText(featuredRaw) !== '';
    const featuredOnly = parseBooleanLike(featuredRaw, false);
    const summaryOnly = parseBooleanLike(req.query.summary_only || req.query.summaryOnly, false);
    const includeSummary = summaryOnly || parseBooleanLike(req.query.include_summary ?? req.query.includeSummary ?? true, true);
    const cardFieldsOnly = parseBooleanLike(req.query.card_fields ?? req.query.cardFields ?? false, false);
    const radiusUnit = cleanText(req.query.radiusUnit || req.query.radius_unit || (req.query.radiusMiles || req.query.radius_miles ? 'miles' : 'km')).toLowerCase();
    const requestingModerationData = status && status !== 'approved';
    const searchLat = toNullableFloat(req.query.lat || req.query.latitude);
    const searchLng = toNullableFloat(req.query.lng || req.query.longitude);
    const requestedRadiusKm = toNullableFloat(req.query.radiusKm ?? req.query.radius_km);
    const requestedRadiusMiles = toNullableFloat(req.query.radiusMiles ?? req.query.radius_miles ?? req.query.radius);
    const hasRadiusSearch = searchLat != null && searchLng != null;
    const radiusKm = requestedRadiusKm ?? normalizeRadiusKm(requestedRadiusMiles != null ? requestedRadiusMiles * 1.609344 : null, DEFAULT_SEARCH_RADIUS_MILES);
    let distanceSql = 'NULL::numeric';

    let adminAccess = false;
    if (requestingModerationData && !publicOnly) {
      adminAccess = await hasAdminAccess(req);
      if (!adminAccess) {
        return res.status(403).json({
          ok: false,
          error: 'Admin access is required to list non-public properties'
        });
      }
    } else if (!publicOnly && hasAdminCredentialHint(req)) {
      adminAccess = await hasAdminAccess(req);
    }

    const canUsePublicResponseCache = req.method === 'GET'
      && !adminAccess
      && !hasAdminCredentialHint(req)
      && !hasRadiusSearch
      // One person's cards: nobody else asks for the same ones.
      && !listIds
      && (publicOnly || status === 'approved' || !status);
    const forcePublicCacheRefresh = canUsePublicResponseCache && isPublicCacheRefreshRequest(req);
    const publicCache = canUsePublicResponseCache ? getPublicPropertiesCache(req) : { key: '', payload: null };
    if (publicCache.payload && !forcePublicCacheRefresh) {
      setPublicPropertiesCacheHeaders(res, true);
      res.set('X-Makaug-Properties-Cache', 'HIT');
      return res.json(publicCache.payload);
    }
    if (canUsePublicResponseCache && publicCache.key && !forcePublicCacheRefresh) {
      if (publicCache.stalePayload && publicPropertiesBuildFor(publicCache.key)) {
        setPublicPropertiesCacheHeaders(res, true);
        res.set('X-Makaug-Properties-Cache', 'STALE');
        return res.json(publicCache.stalePayload);
      }
      const shared = await waitForPublicPropertiesBuild(publicCache.key);
      if (shared) {
        setPublicPropertiesCacheHeaders(res, true);
        res.set('X-Makaug-Properties-Cache', 'SHARED');
        return res.json(shared);
      }
      startPublicPropertiesBuild(publicCache.key, res);
    }

    // Anonymous list callers only need public card data. Keep moderation fields
    // on authenticated paths so the common public route avoids the heavier
    // agent join and wide row materialization.
    const fastPublicCardFields = !adminAccess;

    if (publicOnly || !adminAccess) {
      addPublicLaunchSeedFilter(filters, values);
      filters.push(publicHasPhotoOrVideoSql('p'));
    }

    if (studentPortal) {
      addFilter(filters, values, "(p.listing_type IN (?, ?) OR (p.listing_type = ? AND p.students_welcome = ?))", 'student', 'students', 'rent', true);
    } else if (listingType && LISTING_TYPES.includes(listingType)) {
      if (listingType === 'student') {
        addFilter(filters, values, 'p.listing_type IN (?, ?)', 'student', 'students');
      } else {
        addFilter(filters, values, 'p.listing_type = ?', listingType);
      }
    }

    if (district && !canonicalLocationScope.selected.length) {
      if (publicOnly || !adminAccess) filters.push('FALSE');
      else addFilter(filters, values, 'p.district = ?', district);
    }

    if (referenceLookup && !canonicalLocationScope.selected.length) {
      addFilter(filters, values, 'p.inquiry_reference = ?', referenceLookup);
    } else if (canonicalLocationScope.selected.length) {
      addCanonicalLocationSearchFilter(filters, values, canonicalLocationScope);
    } else if (area) {
      if (publicOnly || !adminAccess) {
        filters.push('FALSE');
      } else {
        addFilter(
          filters,
          values,
          '(p.area ILIKE ? OR p.title ILIKE ? OR p.district ILIKE ? OR COALESCE(p.address, \'\') ILIKE ? OR COALESCE(p.description, \'\') ILIKE ? OR COALESCE(p.extra_fields->>\'city\', \'\') ILIKE ? OR COALESCE(p.extra_fields->>\'neighborhood\', \'\') ILIKE ? OR COALESCE(p.extra_fields->>\'street_name\', \'\') ILIKE ? OR COALESCE(p.extra_fields->>\'region\', \'\') ILIKE ? OR COALESCE(p.extra_fields->>\'resolved_location_label\', \'\') ILIKE ?)',
          `%${area}%`,
          `%${area}%`,
          `%${area}%`,
          `%${area}%`,
          `%${area}%`,
          `%${area}%`,
          `%${area}%`,
          `%${area}%`,
          `%${area}%`,
          `%${area}%`
        );
      }
    }

    if (status && status !== 'all') {
      if (status === 'approved') {
        filters.push(publicLivePropertyStatusSql('p'));
      } else {
        addFilter(filters, values, 'p.status = ?', status);
      }
    } else if (publicOnly || !adminAccess) {
      filters.push(publicLivePropertyStatusSql('p'));
    }
    if ((status === 'approved') || ((!status || status === 'all') && (publicOnly || !adminAccess))) {
      const staleAvailability = publicStaleAvailabilitySql('p');
      if (staleAvailability) filters.push(staleAvailability);
    }
    const featuredAgentDate = featuredAgentDateKey();
    if (featuredFilterRequested) {
      if (featuredOnly) {
        // Homepage and /featured: daily shuffle of signed-up agent listings,
        // plus staff-pinned live listings (King Move to Featured). The bare
        // featured flag is not enough, because rotation also sets it.
        filters.push(publicFeaturedListingSql('p'));
      } else {
        filters.push("(COALESCE(p.extra_fields->>'featured', 'false') NOT IN ('true', '1', 'yes'))");
      }
    }
    if (listingOrigin) {
      addFilter(filters, values, `${listingOriginSql('p')} = ?`, listingOrigin);
    }

    // A dollar-priced listing is filtered at today's rate (services/fxRateService),
    // not the rate stored when it was imported. Stored prices are unchanged.
    const effectivePriceSql = effectivePriceUgxSql('p');
    if (minPrice != null) addFilter(filters, values, `${effectivePriceSql} >= ?`, minPrice);
    if (maxPrice != null) addFilter(filters, values, `${effectivePriceSql} <= ?`, maxPrice);
    if (minBeds != null) addFilter(filters, values, 'p.bedrooms >= ?', minBeds);
    if (maxBeds != null) addFilter(filters, values, 'p.bedrooms <= ?', maxBeds);
    if (bathrooms != null) addFilter(filters, values, 'p.bathrooms >= ?', bathrooms);
    if (propertyType) {
      addFilter(
        filters,
        values,
        // Word start match: "house" must not match "warehouse_industrial".
        "(COALESCE(p.property_type, '') ~* ? OR COALESCE(p.listing_type, '') ~* ? OR COALESCE(p.extra_fields->>'room_type', '') ~* ? OR COALESCE(p.extra_fields->>'commercial_type', '') ~* ?)",
        ...Array(4).fill(`\\m${String(propertyType).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)
      );
    }
    if (amenities.length) {
      amenities.forEach((amenity) => {
        addFilter(
          filters,
          values,
          "(LOWER(COALESCE(p.amenities::text, '')) LIKE ? OR LOWER(COALESCE(p.description, '')) LIKE ? OR LOWER(COALESCE(p.extra_fields::text, '')) LIKE ?)",
          `%${amenity}%`,
          `%${amenity}%`,
          `%${amenity}%`
        );
      });
    }
    if (furnished) {
      const furnishedNeedle = `%${furnished}%`;
      addFilter(
        filters,
        values,
        "(LOWER(COALESCE(p.furnishing, '')) LIKE ? OR LOWER(COALESCE(p.extra_fields->>'furnished', p.extra_fields->>'furnishing', '')) LIKE ? OR LOWER(COALESCE(p.description, '')) LIKE ?)",
        furnishedNeedle,
        furnishedNeedle,
        furnishedNeedle
      );
    }
    if (minSize != null) {
      addFilter(filters, values, "COALESCE(p.floor_area_sqm, p.usable_size_sqm, p.land_size_value) >= ?", minSize);
    }
    if (maxSize != null) {
      addFilter(filters, values, "COALESCE(p.floor_area_sqm, p.usable_size_sqm, p.land_size_value) <= ?", maxSize);
    }
    if (maxStudentDistanceKm != null) {
      addFilter(filters, values, 'p.distance_to_uni_km <= ?', maxStudentDistanceKm);
    }
    if (studentCampus) {
      addFilter(
        filters,
        values,
        "(COALESCE(p.nearest_university, p.extra_fields->>'nearest_university', '') ILIKE ? OR COALESCE(p.extra_fields->>'student_campus', '') ILIKE ? OR COALESCE(p.description, '') ILIKE ?)",
        `%${studentCampus}%`,
        `%${studentCampus}%`,
        `%${studentCampus}%`
      );
    }
    if (landTitleType) {
      addFilter(filters, values, "(COALESCE(p.title_type, '') ILIKE ? OR COALESCE(p.extra_fields->>'title_type', '') ILIKE ?)", `%${landTitleType}%`, `%${landTitleType}%`);
    }
    if (landTitleAvailable) {
      addFilter(
        filters,
        values,
        "LOWER(COALESCE(p.extra_fields->>'land_title_available', p.extra_fields->>'landTitleAvailable', p.extra_fields->>'title_available', '')) = ?",
        landTitleAvailable
      );
    }
    if (transactionType) {
      // Most land/commercial listings have no transaction type recorded; keep them in.
      addFilter(filters, values, '(p.transaction_type = ? OR p.transaction_type IS NULL)', transactionType);
    }
    if (commercialType) {
      const normalizedCommercialType = normalizeCommercialPropertyType(commercialType) || commercialType.toLowerCase();
      addFilter(filters, values, "LOWER(COALESCE(p.property_type, p.extra_fields->>'commercial_type', '')) = ?", normalizedCommercialType);
    }

    if (hasRadiusSearch) {
      if (!isPointInUganda(searchLat, searchLng)) {
        try {
          await db.query(
            `INSERT INTO property_search_requests (user_phone, payload)
             VALUES (NULL, $1::jsonb)`,
            [JSON.stringify({
              source: source || 'web_radius_search',
              language,
              session_id: sessionId || null,
              location: {
                analytics: roundLocationForAnalytics(searchLat, searchLng)
              },
              radius_km: Number(radiusKm.toFixed(3)),
              radius_miles: Number(kmToMiles(radiusKm).toFixed(2)),
              radius_unit: radiusUnit || 'miles',
              location_source: locationSource || null,
              outside_uganda: true,
              fallback: 'manual_uganda_search'
            })]
          );
        } catch (logError) {
          logger.warn(`Failed to log outside-${ACTIVE_COUNTRY_CODE} radius search`, { error: logError.message });
        }
        return res.status(400).json({
          ok: false,
          error: `Location appears outside ${ACTIVE_COUNTRY_NAME}. Choose a local area or search all ${ACTIVE_COUNTRY_NAME}.`,
          data: {
            outside_uganda: true,
            fallback: 'manual_uganda_search'
          }
        });
      }
      values.push(searchLat);
      const latRef = `$${values.length}`;
      values.push(searchLng);
      const lngRef = `$${values.length}`;
      distanceSql = buildHaversineSql(latRef, lngRef);
      filters.push('p.latitude IS NOT NULL');
      filters.push('p.longitude IS NOT NULL');
      values.push(radiusKm);
      filters.push(`${distanceSql} <= $${values.length}`);
      // Listings whose only location is "somewhere in Kampala" (pinned at the
      // district centre) are not "near" a specific place in a short-range search.
      if (radiusKm <= 8.1) filters.push(`COALESCE(p.extra_fields->>'location_precision', '') <> 'district'`);
    }

    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';

    let opportunitySummary;
    let opportunitySummaryMeta = null;
    if (includeSummary) {
      try {
        const summaryResult = await loadPublicOpportunitySummary({
          where,
          values,
          timeoutMs: 4000,
          includeShortTerm: isSiteWidePublicInventoryQuery({
            studentPortal,
            listingType,
            district,
            area,
            referenceLookup,
            canonicalLocationScope,
            featuredFilterRequested,
            listingOrigin,
            minPrice,
            maxPrice,
            minBeds,
            maxBeds,
            bathrooms,
            propertyType,
            amenities,
            furnished,
            minSize,
            maxSize,
            maxStudentDistanceKm,
            studentCampus,
            landTitleType,
            landTitleAvailable,
            transactionType,
            commercialType,
            hasRadiusSearch,
            listIds
          })
        });
        opportunitySummary = summaryResult.summary;
        opportunitySummaryMeta = summaryResult.meta;
      } catch (error) {
        logger.warn('Public property list is continuing without a cold summary', {
          code: error?.code,
          message: error?.message
        });
        opportunitySummary = null;
        opportunitySummaryMeta = {
          cache: 'unavailable',
          marker: PUBLIC_INVENTORY_METRICS_MARKER,
          fallback_reason: error?.code === '57014'
            ? 'statement_timeout'
            : error?.code === 'POOL_TIMEOUT' ? 'pool_timeout' : 'query_failed'
        };
      }
    } else {
      opportunitySummary = null;
    }
    const hasOpportunitySummary = Boolean(opportunitySummary);
    const total = hasOpportunitySummary ? Number(opportunitySummary.total || 0) : null;
    if (summaryOnly) {
      if (opportunitySummaryMeta?.marker) res.set('X-Makaug-Properties-Count-Marker', opportunitySummaryMeta.marker);
      setPublicPropertiesCacheHeaders(res, canUsePublicResponseCache);
      return res.json({
        ok: true,
        data: [],
        summary: {
          public_opportunities: opportunitySummary || null
        },
        pagination: hasOpportunitySummary
          ? toPagination(total, page, limit)
          : { page, limit, total: null, total_pages: null },
        meta: {
          marker: PUBLIC_INVENTORY_METRICS_MARKER,
          ...(area ? { search_count_marker: PUBLIC_LOCATION_SEARCH_PERFORMANCE_MARKER } : {}),
          ...(canonicalLocationScope.selected.length ? {
            location_search: publicLocationSearchMeta(canonicalLocationScope, nearbyKm)
          } : {}),
          count_cache: opportunitySummaryMeta?.cache || 'unknown',
          ...(opportunitySummaryMeta?.fallback_reason ? { count_fallback_reason: opportunitySummaryMeta.fallback_reason } : {})
        }
      });
    }
    if (hasOpportunitySummary && total === 0) {
      try {
        await db.query(
          `INSERT INTO property_search_requests (user_phone, payload)
           VALUES (NULL, $1::jsonb)`,
          [JSON.stringify({
            source: hasRadiusSearch ? 'web_radius_no_results' : 'web_no_results',
            original_source: source || null,
            search_type: listingType || (studentPortal ? 'student' : 'any'),
            query: area || null,
            filters: {
              min_price: minPrice,
              max_price: maxPrice,
              currency,
              bedrooms: minBeds,
              bathrooms,
              property_type: propertyType || null,
              amenities,
              student_campus: studentCampus || null,
              land_title_type: landTitleType || null,
              land_title_available: landTitleAvailable || null,
              commercial_type: commercialType || null,
              transaction_type: transactionType || null,
              listing_origin: listingOrigin || null
            },
            location: hasRadiusSearch ? {
              lat: Number(searchLat.toFixed(5)),
              lng: Number(searchLng.toFixed(5)),
              analytics: roundLocationForAnalytics(searchLat, searchLng)
            } : null,
            radius_km: hasRadiusSearch ? Number(radiusKm.toFixed(3)) : null,
            radius_miles: hasRadiusSearch ? Number(kmToMiles(radiusKm).toFixed(2)) : null,
            radius_unit: hasRadiusSearch ? (radiusUnit || 'miles') : null,
            location_source: hasRadiusSearch ? (locationSource || null) : null,
            language,
            session_id: sessionId || null,
            result_count: 0
          })]
        );
      } catch (logError) {
        logger.warn('Failed to log no-results property search', { error: logError.message });
      }
    }

    const publicPriceSortMaxUgx = 100000000000;
    const priceSortRankSql = `(CASE WHEN p.price IS NOT NULL AND p.price > 0 AND p.price <= ${publicPriceSortMaxUgx} THEN 0 ELSE 1 END)`;
    const priceSortValueSql = effectivePriceUgxSql('p');
    const sortMap = {
      featured: publicFeaturedOrderSql('p', featuredAgentDate),
      newest: 'p.created_at DESC, p.id DESC',
      oldest: 'p.created_at ASC, p.id ASC',
      price_asc: `${priceSortRankSql} ASC, ${priceSortValueSql} ASC NULLS LAST, p.created_at DESC, p.id DESC`,
      price_desc: `${priceSortRankSql} ASC, ${priceSortValueSql} DESC NULLS LAST, p.created_at DESC, p.id DESC`,
      // The money pages' server-rendered order (utils/agentFirstRank), so hydration keeps it.
      agent_first: agentFirstOrderSql('p'),
      agent_first_homes: agentFirstOrderSql('p', { homesBeforeLand: true })
    };

    const defaultSort = featuredFilterRequested && featuredOnly ? 'featured' : 'newest';
    const sortBy = cleanText(req.query.sort || defaultSort).toLowerCase();
    // Recently sold listings keep their place on the site for a week, but
    // behind everything still for sale.
    const soldLastSql = "(CASE WHEN LOWER(COALESCE(p.status, '')) = 'sold' THEN 1 ELSE 0 END) ASC";
    const useInAreaFirst = shouldRankInAreaFirst({
      nearbyKm,
      selectedCount: canonicalLocationScope.selected.length,
      sortBy,
      hasRadiusSearch
    });
    let inAreaCount = null;
    if (useInAreaFirst) {
      const inAreaCountValues = [...values];
      const inAreaSql = inAreaPredicateSql('p', inAreaCountValues, inArea);
      if (inAreaSql) {
        try {
          const counted = await db.query(
            `SELECT COUNT(*)::int AS n FROM properties p ${where} AND ${inAreaSql}`,
            inAreaCountValues
          );
          inAreaCount = Number(counted.rows[0]?.n || 0);
        } catch (countError) {
          logger.warn('Unable to count in-area listings for nearby search', { message: countError.message });
        }
      } else {
        inAreaCount = 0;
      }
    }
    const locationSearchExtras = useInAreaFirst ? {
      in_area_first: true,
      in_area_count: inAreaCount,
      nearby_count: Number.isFinite(Number(total)) && inAreaCount != null
        ? Math.max(0, Number(total) - inAreaCount)
        : null
    } : {};
    const chosenOrderBy = useInAreaFirst
      ? publicInAreaFirstOrderSql({
        alias: 'p',
        values,
        inArea,
        nearbyLocations: canonicalLocationScope.nearby,
        soldLastSql,
        newestSql: sortMap.newest
      })
      : `${soldLastSql}, ${hasRadiusSearch
        ? `${distanceSql} ASC NULLS LAST, p.created_at DESC, p.id DESC`
        : (sortMap[sortBy] || sortMap.newest)}`;

    const orderBy = shufflePriorityRequested(req.query) ? shufflePriorityOrderSql(chosenOrderBy, 'p') : chosenOrderBy;

    const publicExtraFieldsSql = `(COALESCE(p.extra_fields, '{}'::jsonb)
        - 'raw_source_post'
        - 'source_text'
        - 'source_caption'
        - 'source_description'
        - 'source_visual_text'
        - 'video_ocr_text'
        - 'frame_ocr_text'
        - 'source_comments'
        - 'source_transcript'
        - 'transcript'
        - 'ocr_text'
        - 'raw_caption')`;
    const extraFieldsSelectSql = adminAccess
      ? 'p.extra_fields AS admin_extra_fields'
      : `${publicExtraFieldsSql} AS admin_extra_fields`;
    const rowLimit = hasOpportunitySummary ? limit : limit + 1;
    const listValues = [...values, rowLimit, offset];

    const listSql = fastPublicCardFields
      ? `WITH public_page_ids AS MATERIALIZED (
          SELECT
            p.id,
            ${distanceSql} AS distance_km
          FROM properties p
          ${where}
          ORDER BY ${orderBy}
          LIMIT $${values.length + 1}
          OFFSET $${values.length + 2}
        ),
        public_page AS (
          SELECT public_page_ids.*, ROW_NUMBER() OVER () AS __page_order
          FROM public_page_ids
        )
        SELECT
          p.id,
          p.listing_type,
          p.title,
          p.description,
          p.district,
          p.area,
          p.address,
          p.price,
          p.price_currency,
          p.price_original_currency,
          p.price_original,
          p.price_fx_rate_ugx,
          p.price_fx_as_of,
          p.price_period,
          p.price_on_application,
          p.transaction_type,
          p.bedrooms,
          p.bathrooms,
          p.property_type,
          p.nearest_university,
          p.distance_to_uni_km,
          p.room_type,
          p.title_type,
          p.status,
          COALESCE(NULLIF(to_jsonb(p)->>'views_count', '')::int, 0) AS views_count,
          COALESCE(NULLIF(to_jsonb(p)->>'engagement_count', '')::int, 0) AS engagement_count,
          p.created_at,
          p.latitude,
          p.longitude,
          p.students_welcome,
          p.agent_id,
          p.lister_name,
          p.lister_type,
          p.lister_phone,
          ${extraFieldsSelectSql},
          COALESCE(p.extra_fields->>'found_online_candidate', p.extra_fields->>'sourced_inventory_candidate') AS found_online_candidate,
          p.extra_fields->>'city' AS city,
          p.extra_fields->>'neighborhood' AS neighborhood,
          p.extra_fields->>'street_name' AS street_name,
          p.extra_fields->>'video_url' AS video_url,
          p.extra_fields->>'youtube_url' AS youtube_url,
          p.extra_fields->>'preferred_contact_method' AS preferred_contact_method,
          p.extra_fields->>'region' AS region,
          p.extra_fields->>'resolved_location_label' AS resolved_location_label,
          p.extra_fields->>'canonical_location_id' AS canonical_location_id,
          public_page.distance_km,
          (COALESCE(p.extra_fields->>'featured', 'false') IN ('true', '1', 'yes')) AS featured,
          p.extra_fields->>'featured_at' AS featured_at,
          CASE
            WHEN p.agent_id IS NOT NULL OR p.lister_type = 'agent' THEN 'agent'
            ELSE 'private'
          END AS listed_by,
          ${listingOriginSql('p')} AS listing_origin,
          COALESCE(p.extra_fields->>'lister_registration_status', 'not_registered') AS registration_status,
          a.full_name AS agent_name,
          a.company_name AS agent_company,
          img.url AS primary_image_url,
          staff_img.url AS staff_primary_image_url
        FROM public_page
        JOIN properties p ON p.id = public_page.id
        LEFT JOIN agents a ON a.id = p.agent_id
        LEFT JOIN LATERAL (
          SELECT i.url
          FROM property_images i
          WHERE i.property_id = p.id
          ORDER BY i.is_primary DESC, i.sort_order ASC, i.created_at ASC
          LIMIT 1
        ) img ON true
        ${consentedStaffPrimaryImageLateralSql('p')}
        ORDER BY public_page.__page_order`
      // Signed-in staff and King: choose the page of ids from cheap columns
      // first, then read the wide moderation row (full extra_fields, agent
      // join) for those ids only. Building every matching row before the
      // LIMIT read each listing's large extra_fields a dozen times, 3-4 s a
      // page for anyone signed in (12 Dec 2026). Same rows, same order.
      : `WITH public_page_source AS MATERIALIZED (
        SELECT
          p.id,
          ${distanceSql} AS distance_km
        FROM properties p
        ${where}
        ORDER BY ${orderBy}
        LIMIT $${values.length + 1}
        OFFSET $${values.length + 2}
      ),
      public_page AS (
        SELECT public_page_source.*, ROW_NUMBER() OVER () AS __page_order
        FROM public_page_source
      )
      SELECT
          p.id,
          p.listing_type,
          p.title,
          p.description,
          p.district,
          p.area,
          p.address,
          p.price,
          p.price_currency,
          p.price_original_currency,
          p.price_original,
          p.price_fx_rate_ugx,
          p.price_fx_as_of,
          p.price_period,
          p.price_on_application,
          p.transaction_type,
          p.bedrooms,
          p.bathrooms,
          p.property_type,
          p.nearest_university,
          p.distance_to_uni_km,
          p.room_type,
          p.room_arrangement,
          p.title_type,
          p.status,
          p.moderation_stage,
          p.moderation_notes,
          p.moderation_reason,
          p.sold_at,
          COALESCE(NULLIF(to_jsonb(p)->>'views_count', '')::int, 0) AS views_count,
          COALESCE(NULLIF(to_jsonb(p)->>'engagement_count', '')::int, 0) AS engagement_count,
          p.created_at,
          p.latitude,
          p.longitude,
          p.students_welcome,
          p.new_until,
          p.inquiry_reference,
          p.amenities,
          p.agent_id,
          p.source,
          p.listed_via,
          p.lister_name,
          p.lister_type,
          p.lister_phone,
          p.lister_email,
          ${extraFieldsSelectSql},
          COALESCE(p.extra_fields->>'found_online_candidate', p.extra_fields->>'sourced_inventory_candidate') AS found_online_candidate,
          p.extra_fields->>'city' AS city,
          p.extra_fields->>'neighborhood' AS neighborhood,
          p.extra_fields->>'street_name' AS street_name,
          p.extra_fields->>'video_url' AS video_url,
          p.extra_fields->>'youtube_url' AS youtube_url,
          p.extra_fields->>'preferred_contact_method' AS preferred_contact_method,
          p.extra_fields->>'region' AS region,
          p.extra_fields->>'resolved_location_label' AS resolved_location_label,
          p.extra_fields->>'canonical_location_id' AS canonical_location_id,
          public_page.distance_km,
          (COALESCE(p.extra_fields->>'featured', 'false') IN ('true', '1', 'yes')) AS featured,
          p.extra_fields->>'featured_at' AS featured_at,
          CASE
            WHEN p.agent_id IS NOT NULL OR p.lister_type = 'agent' THEN 'agent'
            ELSE 'private'
          END AS listed_by,
          ${listingOriginSql('p')} AS listing_origin,
          CASE
            WHEN p.agent_id IS NOT NULL THEN COALESCE(a.registration_status, 'not_registered')
            WHEN p.lister_type = 'agent' THEN COALESCE(p.extra_fields->>'lister_registration_status', 'not_registered')
            ELSE COALESCE(p.extra_fields->>'lister_registration_status', 'not_registered')
          END AS registration_status,
          a.full_name AS agent_name,
          a.company_name AS agent_company,
          public_page.__page_order,
          img.url AS primary_image_url,
          staff_img.url AS staff_primary_image_url
      FROM public_page
      JOIN properties p ON p.id = public_page.id
      LEFT JOIN agents a ON a.id = p.agent_id
      LEFT JOIN LATERAL (
        SELECT i.url
        FROM property_images i
        WHERE i.property_id = public_page.id
        ORDER BY i.is_primary DESC, i.sort_order ASC, i.created_at ASC
        LIMIT 1
      ) img ON true
      ${consentedStaffPrimaryImageLateralSql('public_page')}
      ORDER BY public_page.__page_order`;
    const listResult = await withPublicPropertyDatabaseRetry(() => db.query(listSql, listValues));
    const hasMoreRows = !hasOpportunitySummary && listResult.rows.length > limit;
    const responseRows = hasMoreRows ? listResult.rows.slice(0, limit) : listResult.rows;
    const pagination = hasOpportunitySummary
      ? toPagination(total, page, limit)
      : approximatePublicPagination({
        page,
        limit,
        offset,
        rowCount: responseRows.length,
        hasMore: hasMoreRows
      });
    if (hasRadiusSearch) {
      try {
        await db.query(
          `INSERT INTO property_search_requests (user_phone, payload)
           VALUES (NULL, $1::jsonb)`,
          [JSON.stringify({
            source: source || 'web_radius_search',
            search_type: listingType || (studentPortal ? 'student' : 'any'),
            query: area || null,
            language,
            session_id: sessionId || null,
            location: {
              lat: Number(searchLat.toFixed(5)),
              lng: Number(searchLng.toFixed(5)),
              analytics: roundLocationForAnalytics(searchLat, searchLng)
            },
            radius_km: Number(radiusKm.toFixed(3)),
            radius_miles: Number(kmToMiles(radiusKm).toFixed(2)),
            radius_unit: radiusUnit || 'miles',
            location_source: locationSource || null,
            filters: {
              min_price: minPrice,
              max_price: maxPrice,
              currency,
              bedrooms: minBeds,
              bathrooms,
              property_type: propertyType || null,
              amenities,
              student_campus: studentCampus || null,
              land_title_type: landTitleType || null,
              land_title_available: landTitleAvailable || null,
              commercial_type: commercialType || null,
              transaction_type: transactionType || null
            },
            result_count: responseRows.length,
            outside_uganda: false
          })]
        );
      } catch (logError) {
        logger.warn('Failed to log radius property search', { error: logError.message });
      }
    }

    const payload = {
      ok: true,
      data: responseRows.map((row) => {
        if (cardFieldsOnly && !adminAccess) {
          return compactPublicCardRow(row, currency, canonicalLocationScope);
        }
        const {
          admin_extra_fields: adminExtraFields,
          source: rowSource,
          listed_via: rowListedVia,
          lister_name: rowListerName,
          lister_phone: rowListerPhone,
          lister_email: rowListerEmail,
          moderation_stage: rowModerationStage,
          moderation_notes: rowModerationNotes,
          moderation_reason: rowModerationReason,
          found_online_candidate: rowFoundOnlineCandidate,
          __page_order: rowPageOrder,
          staff_primary_image_url: _rowStaffPrimaryImageUrl,
          ...publicRow
        } = row;
        const distanceKm = row.distance_km == null ? null : Number(Number(row.distance_km).toFixed(3));
        const safeExtra = publicExtraFields(adminExtraFields || {}, { createdAt: row.created_at || null });
        const canonicalDisplay = canonicalDisplayLocationForRow({
          ...row,
          canonical_location_id: row.canonical_location_id || safeExtra.canonical_location_id,
          extra_fields: safeExtra
        });
        const foundOnlinePublic = isFoundOnlinePublicRow(row, safeExtra);
        const primaryImageUrl = foundOnlinePublic
          ? normalizePublicImageUrl(foundOnlinePrimaryImageUrl(row))
          : normalizePublicImageUrl(row.primary_image_url);
        const locationOverride = publicLocationOverrideForListing(row, safeExtra);
        const hasUsablePublicPin = isUsablePublicCoordinate(row.latitude, row.longitude);
        const publicDistrict = canonicalDisplay.district;
        const publicArea = canonicalDisplay.area;
        const publicLatitude = !hasUsablePublicPin && locationOverride ? locationOverride.latitude : row.latitude;
        const publicLongitude = !hasUsablePublicPin && locationOverride ? locationOverride.longitude : row.longitude;
        const publicTitle = foundOnlinePublic
          ? buildThirdPartyPublicTitle(row, safeExtra)
          : cleanListingTitle(publicRow);
        const publicDescription = foundOnlinePublic
          ? buildThirdPartyPublicSummary(row, safeExtra)
          : cleanPublicListingCopy(publicRow.description || '');
        const studentContext = studentUniversityContextFor(row, safeExtra);
        const publicContactPhone = publicContactPhoneForRow(row, safeExtra);
        const publicExtra = {
          ...safeExtra,
          added_to_makaug_at: row.created_at || safeExtra.added_to_makaug_at || null,
          added_to_makaug_label: null,
          source_contact_label: publicListingContactLabel(safeExtra, publicContactPhone),
          public_contact_phone: publicContactPhone || null,
          contact_phone: publicContactPhone || null,
          ...(studentContext.nearest_university ? {
            nearest_university: studentContext.nearest_university,
            student_campus: studentContext.nearest_university,
            student_universities: studentContext.student_universities
          } : {}),
          ...(studentContext.distance_to_uni_km != null ? { distance_to_uni_km: studentContext.distance_to_uni_km } : {})
        };
        const responseRow = {
          ...publicRow,
          title: publicTitle,
          description: publicDescription,
          found_online_notice: foundOnlinePublic ? foundOnlinePublicNotice(row, safeExtra) : null,
          public_copy_reviewed: publicCopyReviewed(row, safeExtra),
          area: publicArea,
          district: publicDistrict,
          latitude: publicLatitude,
          longitude: publicLongitude,
          agent_id: foundOnlinePublic ? null : publicRow.agent_id,
          primary_image_url: primaryImageUrl,
          listingId: row.id,
          slug: row.id,
          url: `/property/${row.id}`,
          category: row.listing_type,
          currency,
          location: [publicArea, publicDistrict].filter(Boolean).join(', '),
          image: primaryImageUrl,
          verification_status: row.registration_status || null,
          availability: row.status,
          sponsored: row.featured === true,
          listing_origin: row.listing_origin || (foundOnlinePublic ? 'found_online' : (row.listed_by || 'private')),
          agent_name: foundOnlinePublic ? null : (cleanText(row.agent_name) || null),
          agent_company: foundOnlinePublic ? null : (cleanText(row.agent_company) || null),
          lister_name: foundOnlinePublic ? null : (rowListerName || null),
          lister_type: row.lister_type || null,
          canonical_location_id: publicLocationMatchForRow(row, canonicalLocationScope)?.canonical_location_id || row.canonical_location_id || null,
          canonical_location_level: canonicalDisplay.level,
          location_match: publicLocationMatchForRow(row, canonicalLocationScope),
          distance_km: distanceKm,
          distanceKm,
          distance_miles: distanceKm == null ? null : Number(kmToMiles(Number(distanceKm)).toFixed(2)),
          distanceMiles: distanceKm == null ? null : Number(kmToMiles(Number(distanceKm)).toFixed(2)),
          nearest_university: studentContext.nearest_university || null,
          distance_to_uni_km: studentContext.distance_to_uni_km,
          student_universities: studentContext.student_universities,
          public_contact_phone: publicContactPhone || null,
          contact_phone: publicContactPhone || null,
          extra_fields: publicExtra,
          third_party_discovery_result: foundOnlinePublic
        };
        if (!adminAccess) {
          responseRow.amenities = filterPublicAmenities(publicRow.amenities);
          responseRow.property_type = publicPropertyTypeLabel(publicRow.property_type);
        }
        if (adminAccess) {
          responseRow.source = rowSource || null;
          responseRow.listed_via = rowListedVia || null;
          responseRow.lister_name = rowListerName || null;
          responseRow.lister_phone = rowListerPhone || null;
          responseRow.lister_email = rowListerEmail || null;
          responseRow.moderation_stage = rowModerationStage || null;
          responseRow.moderation_notes = rowModerationNotes || null;
          responseRow.moderation_reason = rowModerationReason || null;
          responseRow.extra_fields = adminExtraFields || {};
          responseRow.found_online_candidate = rowFoundOnlineCandidate === 'true'
            || adminExtraFields?.found_online_candidate === true
            || adminExtraFields?.found_online === true;
        }
        return responseRow;
      }),
      search: hasRadiusSearch ? {
        latitude: searchLat,
        longitude: searchLng,
        radius_km: Number(radiusKm.toFixed(3)),
        radius_miles: Number(kmToMiles(radiusKm).toFixed(2)),
        privacy: {
          exact_location_public: false,
          analytics_location: roundLocationForAnalytics(searchLat, searchLng)
        }
      } : null,
      summary: {
        public_opportunities: hasOpportunitySummary ? opportunitySummary : null
      },
      pagination,
      meta: {
        marker: PUBLIC_INVENTORY_METRICS_MARKER,
        ...(area ? { search_count_marker: PUBLIC_LOCATION_SEARCH_PERFORMANCE_MARKER } : {}),
        ...(canonicalLocationScope.selected.length ? {
          location_search: publicLocationSearchMeta(canonicalLocationScope, nearbyKm, locationSearchExtras)
        } : {}),
        ...(includeSummary ? { count_cache: opportunitySummaryMeta?.cache || 'unknown' } : {}),
        ...(opportunitySummaryMeta?.fallback_reason ? { count_fallback_reason: opportunitySummaryMeta.fallback_reason } : {})
      }
    };
    // C17 read-time guard on the list and search results too (the live check
    // after #407 found rentals at UGX 1B a month in /api/properties): a price
    // outside the plausibility bounds is sent as Price on application.
    if (!adminAccess) {
      payload.data = payload.data.map((out, index) => {
        const source = responseRows[index] || {};
        return hideImplausiblePrice(out, { ...source, extra_fields: source.admin_extra_fields || source.extra_fields || {} });
      });
    }
    if (canUsePublicResponseCache) setPublicPropertiesCache(publicCache.key, payload);
    setPublicPropertiesCacheHeaders(res, canUsePublicResponseCache);
    res.set('X-Makaug-Properties-Cache', canUsePublicResponseCache ? (forcePublicCacheRefresh ? 'REFRESH' : 'MISS') : 'BYPASS');
    return res.json(payload);
  } catch (error) {
    if (sendPublicPropertySearchUnavailable(res, error)) return undefined;
    return next(error);
  }
}


// Lightweight map pins for the homepage "Explore on map" tabs. Reuses the
// public list handler (same visibility rules) page by page, keeps only what a
// price marker needs, and caches each tab for ten minutes.
const MAP_PIN_TYPES = new Set(['sale', 'rent', 'student', 'land', 'commercial']);
const MAP_PIN_MAX_PAGES = 12;
const mapPinCache = new Map();

function captureListPage(query) {
  return new Promise((resolve, reject) => {
    const fakeReq = { query, headers: {}, get: () => '', user: null, ip: '' };
    const fakeRes = {
      statusCode: 200,
      headersSent: false,
      locals: {},
      set() { return fakeRes; },
      setHeader() { return fakeRes; },
      removeHeader() { return fakeRes; },
      getHeader() { return undefined; },
      header() { return fakeRes; },
      append() { return fakeRes; },
      vary() { return fakeRes; },
      type() { return fakeRes; },
      status(code) { fakeRes.statusCode = code; return fakeRes; },
      json(body) { resolve(fakeRes.statusCode >= 400 ? null : body); return fakeRes; },
      send() { resolve(null); return fakeRes; },
      end() { resolve(null); return fakeRes; }
    };
    Promise.resolve(listPropertiesHandler(fakeReq, fakeRes, reject)).catch(reject);
  });
}

function mapPinCoverUrl(row = {}) {
  const extra = row.extra_fields && typeof row.extra_fields === 'object' ? row.extra_fields : {};
  const stable = (v) => /^https:\/\//i.test(String(v || '').trim()) && !/(?:tiktokcdn|byteimg|p16-|p19-|p77-|tos-|unsplash|placeholder)/i.test(String(v));
  const list = [
    extra.tiktok_thumbnail_cache_url, extra.thumbnail_cache_url, extra.source_thumbnail_cache_url,
    extra.cached_thumbnail_url, extra.cached_image_url, extra.thumbnail_url, extra.video_thumbnail_url,
    extra.source_thumbnail_url, extra.youtube_thumbnail_url, extra.oembed_thumbnail_url, extra.cover_image_url
  ];
  const hit = list.find(stable);
  if (hit) return String(hit).trim();
  const yt = String(extra.youtube_url || extra.video_url || extra.source_url || '').match(/(?:youtu\.be\/|v=|shorts\/)([A-Za-z0-9_-]{11})/);
  return yt ? `https://img.youtube.com/vi/${yt[1]}/hqdefault.jpg` : null;
}

function slimMapPin(row = {}) {
  const lat = toNullableFloat(row.latitude ?? row.lat);
  const lng = toNullableFloat(row.longitude ?? row.lng);
  if (!isUsablePublicCoordinate(lat, lng)) return null;
  return {
    id: row.id,
    slug: row.slug || row.public_slug || null,
    title: row.title || '',
    listing_type: row.listing_type || '',
    price: row.price ?? null,
    price_period: row.price_period || row.period || '',
    price_on_application: row.price_on_application === true,
    price_original: row.price_original ?? null,
    price_original_currency: row.price_original_currency || null,
    area: row.area || '',
    district: row.district || '',
    bedrooms: row.bedrooms ?? null,
    primary_image_url: row.primary_image_url || (Array.isArray(row.images) && row.images[0] ? (row.images[0].url || row.images[0]) : null),
    cover_url: mapPinCoverUrl(row),
    source_platform: row.extra_fields?.source_platform || null,
    latitude: lat,
    longitude: lng,
    extra_fields: { location_precision: row.extra_fields?.location_precision || null }
  };
}

const mapPinInflight = new Map();
const MAP_PIN_FRESH_MS = 10 * 60 * 1000;

function refreshMapPins(type) {
  if (mapPinInflight.has(type)) return mapPinInflight.get(type);
  const job = buildMapPins(type)
    .then((data) => { if (data.length || !mapPinCache.has(type)) mapPinCache.set(type, { at: Date.now(), data }); return mapPinCache.get(type); })
    .finally(() => mapPinInflight.delete(type));
  mapPinInflight.set(type, job);
  return job;
}

function sendMapPins(res, type, entry) {
  res.set('Cache-Control', 'public, max-age=120, stale-while-revalidate=600');
  return res.json({ ok: true, type, count: entry.data.length, data: entry.data });
}

// Warm the homepage tabs shortly after boot so the first visitor is not the
// one paying for twelve cold list pages.
if (process.env.NODE_ENV !== 'test' && !process.env.MAP_PINS_NO_WARM) {
  const warm = setTimeout(() => {
    ['sale', 'rent', 'student'].reduce((chain, t) => chain.then(() => refreshMapPins(t).catch(() => null)), Promise.resolve());
  }, 20000);
  if (warm.unref) warm.unref();
}

router.get('/map-pins', async (req, res, next) => {
  try {
    const rawType = cleanText(req.query.listing_type || req.query.type || 'sale').toLowerCase();
    const type = MAP_PIN_TYPES.has(rawType) ? rawType : (rawType === 'students' ? 'student' : 'sale');
    const cached = mapPinCache.get(type);
    if (cached && cached.data.length) {
      // Stale-while-revalidate: always answer from memory, refresh behind.
      if (Date.now() - cached.at >= MAP_PIN_FRESH_MS) refreshMapPins(type).catch(() => null);
      return sendMapPins(res, type, cached);
    }
    const entry = await refreshMapPins(type);
    return sendMapPins(res, type, entry);
  } catch (error) {
    if (sendPublicPropertySearchUnavailable(res, error)) return undefined;
    return next(error);
  }
});

async function buildMapPins(type) {
    const pins = [];
    const seen = new Set();
    for (let page = 1; page <= MAP_PIN_MAX_PAGES; page += 1) {
      const query = { status: 'approved', public_only: '1', card_fields: '1', include_summary: '0', limit: '100', page: String(page) };
      if (type === 'student') query.student_portal = '1';
      else query.listing_type = type;
      const body = await captureListPage(query);
      const rows = Array.isArray(body?.data) ? body.data : [];
      rows.forEach((row) => {
        const pin = slimMapPin(row);
        if (pin && !seen.has(String(pin.id))) { seen.add(String(pin.id)); pins.push(pin); }
      });
      if (rows.length < 100) break;
    }
    return pins;
}

// No-results rescue: the closest listings to a search that found nothing
// (services/closestMatchesService.js). Registered before '/:id'.
const closestMatches = require('../services/closestMatchesService').createClosestMatches({ runSearch: captureListPage, logger });
router.get('/closest', async (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  try {
    const result = await closestMatches(req.query || {});
    return res.json({ ok: true, data: result.rows, meta: { step: result.step, center: result.center } });
  } catch (error) {
    logger.warn('Closest matches failed', { message: error && error.message });
    return res.json({ ok: true, data: [], meta: { step: null, center: null } });
  }
});
router.get('/search', listPropertiesHandler);
router.get('/', listPropertiesHandler);

const PROPERTY_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

router.param('id', (req, res, next, id) => {
  if (!PROPERTY_UUID_PATTERN.test(String(id || '').trim())) {
    return res.status(400).json({
      ok: false,
      error: 'Invalid property id'
    });
  }
  return next();
});

function sendHiddenListingRedirect(res, property) {
  const redirect = publicListingAreaRedirectPath(property || {});
  res.set('X-Robots-Tag', 'noindex, noarchive');
  res.set('Cache-Control', 'private, no-store');
  res.set('CDN-Cache-Control', 'no-store');
  res.set('X-makaug-Listing-Redirect', 'area');
  return res.status(404).json({ ok: false, error: 'Property not found', redirect });
}

router.get('/:id', async (req, res, next) => {
  try {
    const loaded = await loadPropertyWithImages(req.params.id);

    if (!loaded) {
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }

    const { property, images } = loaded;
    const ownerToken = getOwnerEditTokenFromRequest(req);
    const ownerCanPreview = canUseOwnerEditToken(property, ownerToken);
    const adminAccess = hasAdminCredentialHint(req) ? await hasAdminAccess(req) : false;
    const canViewNonPublic = isPublicLivePropertyStatus(property.status)
      || ownerCanPreview
      || adminAccess;

    if (!canViewNonPublic || (isLaunchSeedListing(property) && !ownerCanPreview && !adminAccess) || (!ownerCanPreview && !adminAccess && !summariseListingMedia(images, property.extra_fields || {}).ok)) {
      return sendHiddenListingRedirect(res, property);
    }

    return res.json({
      ok: true,
      // Staff and an owner holding a valid edit token see the whole row;
      // everyone else gets the allow-listed public fields only.
      data: publicPropertyRow(property, images, { privileged: adminAccess || ownerCanPreview })
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/:id/preview', async (req, res, next) => {
  try {
    const loaded = await loadPropertyWithImages(req.params.id);
    if (!loaded) {
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }

    const { property, images } = loaded;
    const token = getOwnerEditTokenFromRequest(req);
    if (!canUseOwnerEditToken(property, token)) {
      return res.status(403).json({ ok: false, error: 'Invalid or expired listing preview token' });
    }

    return res.json({
      ok: true,
      data: {
        ...publicPropertyRow(property, images, { privileged: true }),
        owner_can_edit: ['pending', 'rejected'].includes(String(property.status || '').toLowerCase()),
        moderation_reason: property.moderation_reason || property.extra_fields?.moderation_reason || null
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.patch('/:id/preview', async (req, res, next) => {
  try {
    const loaded = await loadPropertyWithImages(req.params.id);
    if (!loaded) {
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }

    const { property } = loaded;
    const token = getOwnerEditTokenFromRequest(req);
    if (!canUseOwnerEditToken(property, token)) {
      return res.status(403).json({ ok: false, error: 'Invalid or expired listing preview token' });
    }

    const currentStatus = String(property.status || '').toLowerCase();
    if (!['pending', 'rejected'].includes(currentStatus)) {
      return res.status(400).json({
        ok: false,
        error: 'This listing can only be edited while pending or rejected'
      });
    }

    const patch = req.body?.listing && typeof req.body.listing === 'object' ? req.body.listing : req.body;
    const fieldMap = {
      title: { column: 'title', value: cleanText(patch.title), required: true },
      description: { column: 'description', value: cleanText(patch.description), required: true },
      area: { column: 'area', value: cleanText(patch.area), required: true },
      address: { column: 'address', value: cleanText(patch.address) || null },
      price: { column: 'price', value: toNullableInt(patch.price) },
      price_period: { column: 'price_period', value: normalizePricePeriodForWrite(cleanText(patch.price_period)) || null },
      transaction_type: {
        column: 'transaction_type',
        value: normalizeCommercialTransactionType(
          patch.transaction_type || patch.transactionType || patch.commercial_mode || patch.commercial_intent,
          {
            pricePeriod: patch.price_period || property.price_period,
            title: patch.title || property.title,
            description: patch.description || property.description
          }
        ) || null
      },
      property_type: { column: 'property_type', value: cleanText(patch.property_type) || null },
      title_type: { column: 'title_type', value: cleanText(patch.title_type) || null },
      bedrooms: { column: 'bedrooms', value: toNullableInt(patch.bedrooms) },
      bathrooms: { column: 'bathrooms', value: toNullableInt(patch.bathrooms) }
    };

    const setParts = [];
    const values = [req.params.id];
    let idx = 2;
    const errors = [];

    Object.entries(fieldMap).forEach(([bodyKey, spec]) => {
      if (!Object.prototype.hasOwnProperty.call(patch, bodyKey)) return;
      if (spec.required && !spec.value) errors.push(`${bodyKey} cannot be empty`);
      setParts.push(`${spec.column} = $${idx}`);
      values.push(spec.value);
      idx += 1;
    });

    if (Object.prototype.hasOwnProperty.call(patch, 'district')) {
      const district = cleanText(patch.district);
      if (!ACTIVE_PRIMARY_REGIONS.includes(district)) errors.push(`${ACTIVE_REGION_LABEL} must be one of ${ACTIVE_COUNTRY_NAME}'s valid ${ACTIVE_REGION_LABEL}s`);
      setParts.push(`district = $${idx}`);
      values.push(district);
      idx += 1;
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'amenities')) {
      const amenities = asArray(patch.amenities).map((x) => cleanText(x)).filter(Boolean);
      setParts.push(`amenities = $${idx}::jsonb`);
      values.push(JSON.stringify(amenities));
      idx += 1;
    }

    const resubmit = req.body?.resubmit === true || String(req.body?.resubmit || '').toLowerCase() === 'true';
    if (resubmit) {
      setParts.push("status = 'pending'");
      setParts.push("moderation_stage = 'resubmitted'");
      setParts.push('moderation_reason = NULL');
      setParts.push('reviewed_at = NULL');
    }

    if (errors.length) {
      return res.status(400).json({ ok: false, error: 'Validation failed', details: errors });
    }

    if (!setParts.length) {
      return res.status(400).json({ ok: false, error: 'No supported listing fields supplied' });
    }

    setParts.push('owner_last_edited_at = NOW()');
    setParts.push('updated_at = NOW()');

    const updated = await db.query(
      `UPDATE properties
       SET ${setParts.join(', ')}
       WHERE id = $1
       RETURNING id, title, description, district, area, price, price_period, property_type, title_type, status, moderation_stage, owner_last_edited_at`,
      values
    );

    await db.query(
      `INSERT INTO property_moderation_events (property_id, actor_id, action, status_from, status_to, notes)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        req.params.id,
        'listing_owner',
        resubmit ? 'owner_listing_resubmitted' : 'owner_listing_edited',
        currentStatus,
        updated.rows[0]?.status || currentStatus,
        cleanText(req.body?.edit_note) || null
      ]
    );

    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.post('/request-submit-otp', async (req, res, next) => {
  try {
    const channelInput = cleanText(req.body.channel).toLowerCase();
    const channel = channelInput === 'email' ? 'email' : 'phone';
    const phone = normalizeUgPhone(req.body.phone);
    const email = normalizeEmail(req.body.email);
    const preferredLanguage = normalizePreferredLanguage(req.body.preferred_language);
    const audience = cleanText(req.body.audience).toLowerCase() === 'agent' ? 'agent' : 'listing';

    if (channel === 'email') {
      if (!email || !isValidEmail(email)) {
        return res.status(400).json({ ok: false, error: 'Valid email is required' });
      }
    } else if (!phone || !isValidPhone(phone) || !isValidUgPhone(phone)) {
      return res.status(400).json({ ok: false, error: `Valid ${ACTIVE_COUNTRY_NAME} phone is required` });
    }

    const { otp, expiresMinutes, identifier, deliveryChannel } = await issueListingSubmitOtp({ channel, phone, email, preferredLanguage, audience });
    const deliveredByEmail = deliveryChannel === 'email' || channel === 'email';

    return res.json({
      ok: true,
      data: {
        channel,
        delivery_channel: deliveryChannel || (channel === 'email' ? 'email' : 'whatsapp'),
        identifier,
        phone: channel === 'phone' ? phone : undefined,
        email: channel === 'email' ? email : undefined,
        expires_minutes: expiresMinutes,
        message: deliveredByEmail ? 'OTP sent to email' : 'OTP sent to your WhatsApp',
        ...(process.env.NODE_ENV === 'production' ? {} : { dev_otp: otp })
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/verify-submit-otp', async (req, res, next) => {
  try {
    const channelInput = cleanText(req.body.channel).toLowerCase();
    const channel = channelInput === 'email' ? 'email' : 'phone';
    const phone = normalizeUgPhone(req.body.phone);
    const email = normalizeEmail(req.body.email);
    const code = cleanText(req.body.code);
    const identifier = channel === 'email' ? email : phone;

    if (!identifier || !code) {
      return res.status(400).json({ ok: false, error: `${channel} and code are required` });
    }
    if (channel === 'phone' && (!isValidPhone(phone) || !isValidUgPhone(phone))) {
      return res.status(400).json({ ok: false, error: `Valid ${ACTIVE_COUNTRY_NAME} phone is required` });
    }
    if (channel === 'email' && !isValidEmail(email)) {
      return res.status(400).json({ ok: false, error: 'Valid email is required' });
    }

    const usedOverride = isAdminOtpOverrideMatch({ code, channel, identifier });

    if (!usedOverride) {
      const otpResult = await db.query(
        `SELECT *
         FROM otps
         WHERE phone = $1
           AND code = $2
           AND purpose = 'listing_submit'
           AND used = FALSE
           AND expires_at > NOW()
         ORDER BY created_at DESC
         LIMIT 1`,
        [identifier, code]
      );

      if (!otpResult.rows.length) {
        return res.status(400).json({ ok: false, error: 'Invalid or expired OTP code' });
      }

      await db.query('UPDATE otps SET used = TRUE WHERE id = $1', [otpResult.rows[0].id]);
    } else {
      logger.warn('Listing OTP verified via ADMIN_OTP_OVERRIDE_CODE fallback', {
        channel,
        identifier
      });
    }
    const listingOtpToken = createListingSubmitToken({ channel, phone, email });

    return res.json({
      ok: true,
      data: {
        channel,
        identifier,
        phone: channel === 'phone' ? phone : undefined,
        email: channel === 'email' ? email : undefined,
        listing_otp_token: listingOtpToken,
        expires_in: process.env.LISTING_OTP_EXPIRES_IN || '30m'
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/listing-intent', async (req, res, next) => {
  try {
    const body = req.body || {};
    const modeRaw = cleanText(body.mode || body.listing_mode).toLowerCase();
    const mode = modeRaw === 'whatsapp_ai' || modeRaw === 'whatsapp' ? 'whatsapp_ai' : 'online';
    const listingTypeRaw = normalizeListingType(body.listing_type || body.type);
    const listingType = LISTING_TYPES.includes(listingTypeRaw) ? listingTypeRaw : 'sale';
    const title = cleanText(body.title) || null;
    const location = cleanText(body.location || body.full_address || body.area || body.district) || null;
    const phone = normalizeUgPhone(body.phone || body.whatsapp || body.user_phone);
    const email = normalizeEmail(body.email || body.user_email);
    const language = normalizePreferredLanguage(body.language || body.preferred_language);
    const sourcePage = cleanText(body.source_page) || '/list-property';

    const lead = await createLead(db, {
      contact: {
        name: cleanText(body.name) || 'Listing owner',
        phone: isValidPhone(phone) ? phone : null,
        email: isValidEmail(email) ? email : null,
        preferredContactChannel: mode === 'whatsapp_ai' ? 'whatsapp' : 'in_app',
        preferredLanguage: language,
        roleType: 'listing_owner',
        locationInterest: location || '',
        categoryInterest: listingType
      },
      source: mode === 'whatsapp_ai' ? 'list_property_whatsapp_ai' : 'list_property_online',
      leadType: 'listing_owner',
      category: listingType,
      location: location || '',
      message: mode === 'whatsapp_ai'
        ? 'Owner chose WhatsApp AI listing path.'
        : 'Owner chose online listing form.',
      activityType: 'listing_path_selected',
      metadata: {
        mode,
        listing_type: listingType,
        title,
        location,
        source_page: sourcePage
      }
    });

    await logNotification(db, {
      recipientPhone: isValidPhone(phone) ? phone : null,
      recipientEmail: isValidEmail(email) ? email : null,
      channel: mode === 'whatsapp_ai' ? 'whatsapp' : 'in_app',
      type: 'list_property_path_selected',
      status: mode === 'whatsapp_ai' ? 'provider_missing' : 'logged',
      failureReason: mode === 'whatsapp_ai' ? 'External WhatsApp handoff opens from browser; inbound provider confirms when configured.' : null,
      payloadSummary: {
        mode,
        listing_type: listingType,
        title,
        location,
        source_page: sourcePage
      },
      relatedLeadId: lead?.id || null
    });

    if (mode === 'whatsapp_ai') {
      await logWhatsAppMessage(db, {
        recipientPhone: process.env.MAKAUG_WHATSAPP_NUMBER || '+256780863394',
        templateKey: 'list_property_whatsapp_ai',
        messageType: 'handoff',
        language,
        status: 'manual_url',
        relatedLeadId: lead?.id || null,
        failureReason: 'wa.me handoff logged; provider inbox records delivery when configured.'
      });
    }

    captureLearningEvent({
      eventName: 'list_property_path_selected',
      source: sourcePage,
      channel: mode === 'whatsapp_ai' ? 'whatsapp' : 'web',
      sessionId: `list_property_intent:${Date.now()}`,
      externalUserId: phone || email || sourcePage,
      inputText: [mode, listingType, title, location].filter(Boolean).join(' | '),
      responseText: mode === 'whatsapp_ai' ? 'User selected WhatsApp AI listing path.' : 'User selected online listing path.',
      payload: {
        mode,
        listing_type: listingType,
        title,
        location,
        source_page: sourcePage,
        related_lead_id: lead?.id || null
      },
      entities: {
        listing_type: listingType,
        location: location || ''
      },
      dedupeKey: `list_property_intent:${mode}:${listingType}:${sourcePage}:${phone || email || 'anonymous'}`,
      requestIp: req.clientIp || req.ip,
      userAgent: req.get('user-agent')
    });

    return res.status(201).json({
      ok: true,
      data: {
        mode,
        listing_type: listingType,
        lead_id: lead?.id || null,
        logged: true
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const body = req.body || {};
    const authUser = await getOptionalAuthUser(req);
    const extraFields = typeof body.extra_fields === 'object' && body.extra_fields !== null ? body.extra_fields : {};
    const landVerificationPatch = sanitizeUgNlisLandVerificationFields({
      ...extraFields,
      ...body,
      land_verification: body.land_verification || extraFields.land_verification,
      ugnlis: body.ugnlis || extraFields.ugnlis,
      ugnlis_transaction_number: body.ugnlis_transaction_number ?? extraFields.ugnlis_transaction_number
    });
    if (Object.keys(landVerificationPatch).length) {
      Object.assign(extraFields, landVerificationPatch);
    }
    const requestedBrokerSubmission = authUser?.role === 'agent_broker'
      && (
        cleanText(body.lister_type).toLowerCase() === 'agent'
        || cleanText(body.listed_via).toLowerCase().includes('broker')
        || extraFields?.broker_submission === true
      );
    let brokerAgent = requestedBrokerSubmission ? await findBrokerAgentForUser(authUser) : null;
    if (requestedBrokerSubmission && !brokerAgent) {
      await ensurePostVerificationRecords(db, authUser);
      brokerAgent = await findBrokerAgentForUser(authUser);
    }
    const brokerCanSkipOwnerIdentity = Boolean(brokerAgent?.id);

    const listingType = normalizeListingType(body.listing_type);
    const title = cleanText(body.title);
    let district = cleanText(body.district);
    let area = cleanText(body.area);
    const sourceAreaRaw = area;
    let canonicalLocation = null;
    const description = cleanText(body.description);
    const priceMetadata = propertyPriceMetadata(body.price, {
      currency: body.price_currency || body.currency,
      fxAsOf: body.price_fx_as_of || undefined
    });
    // C20: the POA period means Price on application; any typed number is dropped.
    const submittedPricePeriod = normalizePricePeriodForWrite(cleanText(body.price_period)) || null;
    let priceOnApplication = parseBooleanLike(body.price_on_application || body.priceOnApplication, false) || submittedPricePeriod === 'poa';
    if (priceOnApplication) {
      priceMetadata.price = null;
      priceMetadata.price_original = null;
      priceMetadata.price_fx_rate_ugx = null;
      priceMetadata.price_fx_as_of = null;
    }
    const transactionType = normalizeCommercialTransactionType(
      body.transaction_type || body.transactionType || body.commercial_mode || body.commercial_intent,
      {
        pricePeriod: body.price_period,
        title,
        description
      }
    ) || (listingType === 'land' ? 'sale' : null);
    // C17: a price outside the plausibility bounds is stored as Price on
    // application with price_review 'implausible' (the form warns first and
    // offers POA). Don't guess a corrected number; keep the typed figure.
    let implausibleSubmittedPrice = null;
    if (!priceOnApplication && priceMetadata.price != null) {
      const plausibility = pricePlausibility({ listing_type: listingType, transaction_type: transactionType, price_period: submittedPricePeriod, price: priceMetadata.price });
      if (!plausibility.plausible) {
        implausibleSubmittedPrice = {
          price: priceMetadata.price,
          price_original: priceMetadata.price_original,
          price_original_currency: priceMetadata.price_original_currency,
          price_period: submittedPricePeriod,
          bounds_ugx: plausibility.bounds
        };
        priceOnApplication = true;
        priceMetadata.price = null;
        priceMetadata.price_original = null;
        priceMetadata.price_fx_rate_ugx = null;
        priceMetadata.price_fx_as_of = null;
      }
    }
    const price = priceMetadata.price;
    const commercialPropertyType = listingType === 'commercial'
      ? normalizeCommercialPropertyType(body.property_type || body.commercial_type, { title, description })
      : cleanText(body.property_type);

    const errors = [];

    if (!LISTING_TYPES.includes(listingType)) errors.push('listing_type is required and must be valid');
    if (!title) errors.push('title is required');
    if (!district) errors.push(`${ACTIVE_REGION_LABEL} is required`);
    if (!area) errors.push(IS_SOUTH_AFRICA ? 'suburb is required' : 'area is required');
    if (!description) errors.push('description is required');
    const minimumCanonicalPrice = IS_SOUTH_AFRICA ? 500 : 10000;
    if (!priceOnApplication && (price == null || price < minimumCanonicalPrice)) {
      errors.push(`price must use ${ACTIVE_PRICE_CURRENCIES.join('/')} and convert to at least ${CANONICAL_PROPERTY_CURRENCY} ${minimumCanonicalPrice.toLocaleString()}`);
    }
    if (priceOnApplication && price != null && price > 0) errors.push('price and price_on_application cannot both be set');
    if (price != null && price > IMPOSSIBLE_PRICE_UGX) errors.push('price is over UGX 1 trillion; please check the number');
    if (listingType === 'commercial' && !transactionType) {
      errors.push('transaction_type is required for commercial listings and must be rent or sale');
    }
    if (listingType === 'commercial' && !commercialPropertyType) {
      errors.push('property_type is required for commercial listings');
    }

    if (district && !ACTIVE_PRIMARY_REGIONS.includes(district)) {
      errors.push(`${ACTIVE_REGION_LABEL} must be one of ${ACTIVE_COUNTRY_NAME}'s valid ${ACTIVE_REGION_LABEL}s`);
    }
    if (district && area && ACTIVE_PRIMARY_REGIONS.includes(district)) {
      const canonicalAreaWithoutDistrict = canonicalizeUgandaLocation(area);
      const normalizedSubmittedDistrict = normalizeDistrict(district) || district;
      canonicalLocation = canonicalizeUgandaLocation(area, district);
      if (
        canonicalAreaWithoutDistrict
        && !['district', 'province'].includes(canonicalAreaWithoutDistrict.level)
        && canonicalAreaWithoutDistrict.district !== normalizedSubmittedDistrict
      ) {
        errors.push(`area belongs to ${canonicalAreaWithoutDistrict.district}, not ${normalizedSubmittedDistrict}`);
      } else if (!canonicalLocation) {
        errors.push(`${IS_SOUTH_AFRICA ? 'suburb' : 'area'} must match a canonical ${ACTIVE_COUNTRY_NAME} location`);
      } else if (IS_SOUTH_AFRICA && canonicalLocation.level !== 'suburb') {
        errors.push('suburb must resolve below the province and city levels');
      } else if (!IS_SOUTH_AFRICA && ['district', 'region'].includes(canonicalLocation.level)) {
        errors.push('area must be more specific than a district');
      } else {
        district = canonicalLocation.district;
        area = canonicalLocation.name;
      }
    }

    const brokerFullName = cleanText([authUser?.first_name, authUser?.last_name].filter(Boolean).join(' '));
    const listerName = brokerCanSkipOwnerIdentity
      ? (brokerAgent.full_name || brokerFullName || (IS_SOUTH_AFRICA ? 'seshaikhaya broker' : 'makaug broker'))
      : cleanText(body.lister_name);
    const listerEmail = brokerCanSkipOwnerIdentity
      ? cleanText(authUser?.email || brokerAgent?.email || body.lister_email)
      : cleanText(body.lister_email);
    const listerEmailNormalized = normalizeEmail(listerEmail);
    const listerPhone = brokerCanSkipOwnerIdentity
      ? normalizeUgPhone(authUser?.phone || brokerAgent?.phone || brokerAgent?.whatsapp || body.lister_phone)
      : normalizeUgPhone(body.lister_phone);
    const listingOtpToken = cleanText(body.listing_otp_token);
    const otpChannelInput = cleanText(body.otp_channel || body.extra_fields?.verify?.otp_channel || 'phone').toLowerCase();
    const otpChannel = otpChannelInput === 'email' ? 'email' : 'phone';
    let latitude = toNullableFloat(body.latitude);
    let longitude = toNullableFloat(body.longitude);
    const studentsWelcome = parseBooleanLike(body.students_welcome, false);
    const verificationTermsAccepted = parseBooleanLike(body.verification_terms_accepted, false);
    const inquiryReference = cleanText(body.inquiry_reference) || buildListingReference();
    const newUntilDate = body.new_until ? new Date(body.new_until) : new Date(Date.now() + (5 * 24 * 60 * 60 * 1000));
    const newUntil = Number.isNaN(newUntilDate.getTime()) ? new Date(Date.now() + (5 * 24 * 60 * 60 * 1000)) : newUntilDate;
    const idNumber = normalizeUgNin(body.id_number || extraFields?.verify?.nin || extraFields?.verify?.id_number);
    const idDocumentName = cleanText(body.id_document_name || extraFields?.verify?.id_document_name);
    let idDocumentUrl = cleanText(body.id_document_url || extraFields?.verify?.id_document_url);
    const idDocumentType = cleanText(body.id_document_type || body.id_document_mime_type || extraFields?.verify?.id_document_type || extraFields?.verify?.id_document_mime_type);

    if (listerEmail && !isValidEmail(listerEmail)) errors.push('lister_email is invalid');
    if (listerPhone && !isValidPhone(listerPhone)) errors.push('lister_phone is invalid');
    if (listerPhone && !isValidUgPhone(listerPhone)) {
      errors.push(`lister_phone must be a valid ${ACTIVE_COUNTRY_NAME} phone (${IS_SOUTH_AFRICA ? '+27XXXXXXXXX' : '+256XXXXXXXXX'})`);
    }
    if (latitude != null && (latitude < -90 || latitude > 90)) errors.push('latitude is out of range');
    if (longitude != null && (longitude < -180 || longitude > 180)) errors.push('longitude is out of range');

    const listedVia = cleanText(body.listed_via || (brokerCanSkipOwnerIdentity ? 'broker_dashboard' : 'website')).toLowerCase();
    const listedViaBrokerPath = listedVia.includes('broker');
    const enforceWebsiteSubmissionRules = !brokerCanSkipOwnerIdentity && (listedVia === 'website' || listedVia === 'web' || listedVia === 'desktop' || listedViaBrokerPath);
    const resolvedListerType = brokerCanSkipOwnerIdentity ? 'agent' : (cleanText(body.lister_type) || 'owner');
    if (listedViaBrokerPath && !brokerCanSkipOwnerIdentity) {
      errors.push('Signed-in broker profile is required before using the broker listing path');
    }
    const submittedImageItems = asArray(body.images)
      .map((item) => {
        if (typeof item === 'string') {
          return { url: cleanText(item), slot_key: null, room_label: null };
        }
        return {
          url: cleanText(item?.url),
          slot_key: cleanText(item?.slot_key || item?.slot) || null,
          room_label: cleanText(item?.room_label || item?.label || item?.slot_label) || null
        };
      })
      .filter((item) => item.url);
    const submittedImages = submittedImageItems.map((item) => item.url);
    const invalidSubmittedImages = submittedImages.filter((url) => !isUsableSubmittedImageUrl(url));
    // At least 2 photos for every listing — the same rule as WhatsApp.
    const websiteMinImages = 2;
    const websiteMaxImages = 20;

    if (enforceWebsiteSubmissionRules) {
      if (!listerEmailNormalized || !isValidEmail(listerEmailNormalized)) {
        errors.push('lister_email is required for online listing review updates');
      }
      if (!listerPhone) {
        errors.push('lister_phone is required for online listing contact');
      }
      if (submittedImages.length < websiteMinImages || submittedImages.length > websiteMaxImages) {
        errors.push(`At least ${websiteMinImages} and no more than ${websiteMaxImages} property images are required for website submissions`);
      }
      if (invalidSubmittedImages.length) {
        errors.push('Each property image must include a viewable image URL');
      }
      if (!idNumber) {
        errors.push('id_number is required for online listing review');
      } else if (!isValidUgNin(idNumber)) {
        errors.push(IS_SOUTH_AFRICA
          ? 'id_number must be a valid 13-digit South African ID number'
          : 'id_number must be a valid Uganda NIN');
      }
      if (!idDocumentName && !idDocumentUrl) {
        errors.push('National ID photo is required. Upload a photo image; PDFs are not accepted');
      } else if (!isAcceptedNationalIdPhoto({ name: idDocumentName, url: idDocumentUrl, mimeType: idDocumentType })) {
        errors.push('National ID must be uploaded as a photo image. PDFs are not accepted. Please take a picture and upload it');
      }
      if (listingOtpToken) {
        const verified = verifyListingSubmitToken(listingOtpToken);
        if (!verified.ok) {
          errors.push('listing_otp_token is invalid or expired');
        } else if (verified.channel === 'email') {
          if (!listerEmailNormalized || verified.identifier !== listerEmailNormalized) {
            errors.push('listing_otp_token does not match lister_email');
          }
        } else if (!listerPhone || verified.identifier !== listerPhone) {
          errors.push('listing_otp_token does not match lister_phone');
        }
      }
    }

    // All public submissions are forced to pending review.
    const status = 'pending';
    const ownerEditToken = createOwnerEditToken();
    const ownerEditTokenHash = hashOwnerEditToken(ownerEditToken);
    const ownerEditTokenExpiresAt = ownerEditTokenExpiry();

    if (errors.length) {
      return res.status(400).json({ ok: false, error: 'Validation failed', details: errors });
    }

    idDocumentUrl = await prepareMediaUrlForStorage(idDocumentUrl, {
      keyPrefix: `listing-submissions/${inquiryReference}/identity`,
      filename: idDocumentName || 'national-id-photo',
      isPrivate: true,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
      maxBytes: 5 * 1024 * 1024,
      label: 'National ID photo'
    });
    if (idDocumentUrl || idNumber) {
      extraFields.verify = {
        ...(extraFields.verify && typeof extraFields.verify === 'object' ? extraFields.verify : {}),
        ...(idDocumentUrl ? { id_document_url: idDocumentUrl } : {}),
        ...(idNumber ? { nin: idNumber, id_number: idNumber } : {})
      };
    }
    // A pin in the lake, outside Uganda, or far from the listing's own area
    // goes to a flipped latitude or the area centre. A listing saved with no
    // coordinates gets the area centre when the registry has one.
    if (!IS_SOUTH_AFRICA) {
      const pinFix = correctedPinForNewListing({
        title,
        area,
        district,
        latitude,
        longitude,
        extra_fields: { ...extraFields, canonical_location_id: canonicalLocation?.key || extraFields.canonical_location_id }
      });
      if (pinFix) {
        latitude = pinFix.latitude;
        longitude = pinFix.longitude;
        extraFields.coords_fix = pinFix.coords_fix;
      }
    }
    const storedSubmittedImageItems = [];
    for (const [index, item] of submittedImageItems.entries()) {
      storedSubmittedImageItems.push({
        ...item,
        url: await prepareMediaUrlForStorage(item.url, {
          keyPrefix: `listing-submissions/${inquiryReference}/photos`,
          filename: item.room_label || item.slot_key || `property-photo-${index + 1}`,
          isPrivate: false,
          allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
          maxBytes: 6 * 1024 * 1024,
          label: 'Property image'
        })
      });
    }

    const amenities = asArray(body.amenities).map((x) => cleanText(x)).filter(Boolean);
    const videoUrl = cleanText(body.video_url || body.youtube_url || extraFields.video_url || extraFields.youtube_url);
    const availableFrom = cleanText(body.available_from || extraFields.available_from);
    const preferredContactMethod = cleanText(body.preferred_contact_method || extraFields.preferred_contact_method || body.extra_fields?.contact_pref).toLowerCase();
    if (videoUrl) extraFields.video_url = videoUrl;
    if (/youtube\.com|youtu\.be/i.test(videoUrl)) extraFields.youtube_url = videoUrl;
    if (availableFrom) extraFields.available_from = availableFrom;
    if (['phone', 'whatsapp', 'email', 'both'].includes(preferredContactMethod)) {
      extraFields.preferred_contact_method = preferredContactMethod;
    }
    extraFields.raw_location = cleanText(body.location || body.address || [area, district].filter(Boolean).join(', '));
    extraFields.source_area_raw = sourceAreaRaw || null;
    extraFields.canonical_location_id = canonicalLocation?.key || null;
    extraFields.canonical_location_level = canonicalLocation?.level || null;
    extraFields.location_resolution_status = canonicalLocation ? 'canonical_match' : 'unresolved';
    extraFields.location_resolution_confidence = canonicalLocation ? 1 : 0;
    if (canonicalLocation) {
      extraFields.region = activeRegionForDistrict(canonicalLocation.district);
      extraFields.province = canonicalLocation.province || (IS_SOUTH_AFRICA ? canonicalLocation.district : null);
      extraFields.city = canonicalLocation.city || canonicalLocation.town || extraFields.city || null;
      extraFields.suburb = canonicalLocation.suburb || (canonicalLocation.level === 'suburb' ? canonicalLocation.name : null);
      extraFields.neighborhood = canonicalLocation.name;
    }
    extraFields.price_currency = priceMetadata.price_currency;
    extraFields.price_original_currency = priceMetadata.price_original_currency;
    extraFields.price_original = priceMetadata.price_original;
    extraFields.price_fx_rate_ugx = priceMetadata.price_fx_rate_ugx;
    extraFields.price_fx_as_of = priceMetadata.price_fx_as_of;
    extraFields.price_on_application = priceOnApplication;
    if (implausibleSubmittedPrice) {
      extraFields.price_review = 'implausible';
      extraFields.price_review_reason = 'submitted_price_outside_plausible_bounds';
      extraFields.implausible_price_raw = implausibleSubmittedPrice;
    }
    extraFields.price_conversion_basis = priceMetadata.price_original_currency !== CANONICAL_PROPERTY_CURRENCY
      ? `Original submitted ${priceMetadata.price_original_currency} guide converted to canonical ${CANONICAL_PROPERTY_CURRENCY} for search and sorting.`
      : `Original submitted ${CANONICAL_PROPERTY_CURRENCY} guide stored without conversion.`;
    const landTitleAvailable = normalizeLandTitleAvailability(
      body.land_title_available
        ?? body.landTitleAvailable
        ?? body.title_available
        ?? extraFields.land_title_available
        ?? extraFields.landTitleAvailable
        ?? extraFields.title_available
        ?? extraFields.land_title_status,
      title,
      description,
      extraFields.source_title,
      extraFields.source_caption,
      extraFields.source_description,
      extraFields.source_text,
      extraFields.source_visual_text
    );
    if (landTitleAvailable) {
      extraFields.land_title_available = landTitleAvailable;
      extraFields.land_title_available_label = landTitleAvailabilityLabel(landTitleAvailable);
    }
    if (brokerCanSkipOwnerIdentity) {
      extraFields.broker_submission = true;
      extraFields.broker_agent_id = brokerAgent.id;
      extraFields.broker_listing_review = 'Admin approval required before this broker listing goes live.';
      extraFields.skip_owner_identity_recheck = true;
    }
    const nearestUniversity = normalizeUniversityName(
      body.nearest_university
      || extraFields.nearest_university
      || extraFields.nearest_uni
      || extraFields.student_campus
      || extraFields.student_university
      || extraFields.university
    ) || ((listingType === 'student' || studentsWelcome)
      ? inferNearestUniversityFromListing({
        ...body,
        listing_type: listingType,
        title,
        description,
        district,
        area,
        address: cleanText(body.address) || '',
        extra_fields: extraFields
      })
      : '');
    const distanceToUniversityKm = toNullableFloat(body.distance_to_uni_km ?? extraFields.distance_to_uni_km ?? extraFields.uni_distance);
    if (nearestUniversity) {
      extraFields.nearest_university = nearestUniversity;
      extraFields.student_campus = nearestUniversity;
      extraFields.student_universities = normalizeUniversityList([
        ...(Array.isArray(extraFields.student_universities) ? extraFields.student_universities : []),
        nearestUniversity
      ]);
    }
    if (distanceToUniversityKm != null) {
      extraFields.distance_to_uni_km = distanceToUniversityKm;
    }

    const insertResult = await db.query(
      `INSERT INTO properties (
        listing_type,
        transaction_type,
        title,
        description,
        district,
        area,
        address,
        price,
        price_currency,
        price_original_currency,
        price_original,
        price_fx_rate_ugx,
        price_fx_as_of,
        price_period,
        price_on_application,
        bedrooms,
        bathrooms,
        property_type,
        title_type,
        year_built,
        furnishing,
        contract_months,
        deposit_amount,
        land_size_value,
        land_size_unit,
        floor_area_sqm,
        usable_size_sqm,
        parking_bays,
        nearest_university,
        distance_to_uni_km,
        room_type,
        room_arrangement,
        commercial_intent,
        latitude,
        longitude,
        students_welcome,
        verification_terms_accepted,
        inquiry_reference,
        id_number,
        id_document_name,
        id_document_url,
        new_until,
        amenities,
        extra_fields,
        lister_name,
        lister_phone,
        lister_email,
        lister_type,
        listed_via,
        source,
        status,
        moderation_stage,
        owner_edit_token_hash,
        owner_edit_token_expires_at,
        expires_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
        $11,$12,$13,$14,$15,$16,$17,$18,$19,$20,
        $21,$22,$23,$24,$25,$26,$27,$28,$29,$30,
        $31,$32,$33,$34,$35,$36,$37,$38,$39,$40,
        $41,$42,$43,$44,$45,$46,$47,$48,$49,$50,
        $51,$52,$53,$54,$55
      ) RETURNING id, created_at`,
      [
        listingType,
        transactionType || null,
        title,
        description,
        district,
        area,
        cleanText(body.address) || null,
        price,
        priceMetadata.price_currency,
        priceMetadata.price_original_currency,
        priceMetadata.price_original,
        priceMetadata.price_fx_rate_ugx,
        priceMetadata.price_fx_as_of,
        submittedPricePeriod,
        priceOnApplication,
        toNullableInt(body.bedrooms),
        toNullableInt(body.bathrooms),
        commercialPropertyType || null,
        cleanText(body.title_type) || null,
        toNullableInt(body.year_built),
        cleanText(body.furnishing) || null,
        toNullableInt(body.contract_months),
        toNullableInt(body.deposit_amount),
        toNullableFloat(body.land_size_value),
        cleanText(body.land_size_unit) || null,
        toNullableFloat(body.floor_area_sqm),
        toNullableFloat(body.usable_size_sqm),
        toNullableInt(body.parking_bays),
        nearestUniversity || null,
        distanceToUniversityKm,
        cleanText(body.room_type) || null,
        cleanText(body.room_arrangement) || null,
        cleanText(body.commercial_intent) || null,
        latitude,
        longitude,
        listingType === 'student' ? true : studentsWelcome,
        verificationTermsAccepted,
        inquiryReference,
        idNumber || null,
        idDocumentName || null,
        idDocumentUrl || null,
        newUntil,
        JSON.stringify(amenities),
        JSON.stringify(extraFields),
        listerName || null,
        listerPhone || null,
        listerEmailNormalized || null,
        resolvedListerType,
        listedVia || 'website',
        cleanText(body.source) || 'website',
        status,
        'submitted',
        ownerEditTokenHash,
        ownerEditTokenExpiresAt,
        body.expires_at ? new Date(body.expires_at) : null
      ]
    );

    const propertyId = insertResult.rows[0].id;
    if (brokerCanSkipOwnerIdentity) {
      await db.query(
        `UPDATE properties
         SET agent_id = $2,
             lister_type = 'agent',
             lister_name = COALESCE(NULLIF($3, ''), lister_name),
             lister_phone = COALESCE(NULLIF($4, ''), lister_phone),
             lister_email = COALESCE(NULLIF($5, ''), lister_email),
             extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $6::jsonb,
             updated_at = NOW()
         WHERE id = $1`,
        [
          propertyId,
          brokerAgent.id,
          listerName,
          listerPhone,
          listerEmailNormalized,
          JSON.stringify({
            broker_agent_id: brokerAgent.id,
            broker_status: brokerAgent.status || 'pending',
            broker_submission: true
          })
        ]
      );
    }
    captureLearningEvent({
      eventName: 'property_listing_submitted',
      source: cleanText(body.source) || 'website',
      channel: 'web',
      sessionId: `property_listing:${propertyId}`,
      externalUserId: listerPhone || listerEmailNormalized || listerName || propertyId,
      inputText: [title, description, district, area].filter(Boolean).join(' | '),
      responseText: 'Listing submitted for makaug admin review.',
      payload: {
        id: propertyId,
        listing_type: listingType,
        title,
        district,
        area,
        price,
        price_period: cleanText(body.price_period) || null,
        property_type: cleanText(body.property_type) || null,
        available_from: extraFields.available_from || null,
        lister_type: resolvedListerType,
        image_count: submittedImages.length,
        inquiry_reference: inquiryReference
      },
      entities: {
        location: [area, district].filter(Boolean).join(', '),
        listing_type: listingType,
        budget_ugx: price
      },
      dedupeKey: `property_listing:${propertyId}`,
      requestIp: req.clientIp || req.ip,
      userAgent: req.get('user-agent')
    });

    const imageItems = storedSubmittedImageItems.slice(0, enforceWebsiteSubmissionRules ? websiteMaxImages : 20);
    const imageUrls = imageItems.map((item) => item.url);

    for (let i = 0; i < imageUrls.length; i += 1) {
      await db.query(
        `INSERT INTO property_images (property_id, url, is_primary, sort_order, slot_key, room_label)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [propertyId, imageUrls[i], i === 0, i, imageItems[i]?.slot_key || null, imageItems[i]?.room_label || null]
      );
    }

    const submissionLead = await createLead(db, {
      listingId: propertyId,
      agentId: brokerCanSkipOwnerIdentity ? brokerAgent.id : null,
      buyerRef: listerPhone || listerEmailNormalized || inquiryReference,
      billable: false,
      charged: false,
      contact: {
        name: listerName || 'Listing owner',
        phone: listerPhone || null,
        email: listerEmailNormalized || null,
        preferredContactChannel: preferredContactMethod || 'whatsapp',
        preferredLanguage: normalizePreferredLanguage(body.preferred_language),
        roleType: brokerCanSkipOwnerIdentity ? 'broker' : (resolvedListerType || 'listing_owner'),
        locationInterest: [area, district].filter(Boolean).join(', '),
        categoryInterest: listingType,
        budgetRange: price ? String(price) : ''
      },
      source: 'listing_submission',
      leadType: 'listing_owner',
      category: listingType,
      location: [area, district].filter(Boolean).join(', '),
      budget: price,
      message: `Property submitted for review: ${title}`,
      activityType: 'listing_submitted',
      metadata: {
        inquiry_reference: inquiryReference,
        image_count: imageUrls.length,
        listed_via: listedVia || 'website',
        broker_agent_id: brokerCanSkipOwnerIdentity ? brokerAgent.id : null
      }
    });

    try {
      await closeOpenListingIntentLeads(db, {
        phone: listerPhone || null,
        email: listerEmailNormalized || null,
        listingId: propertyId,
        inquiryReference
      });
    } catch (_error) {}

    let supportEmailNotification = { sent: false, mocked: true };
    try {
      supportEmailNotification = await sendPropertySubmissionNotification({
        propertyId,
        payload: {
          ...body,
          lister_name: listerName,
          lister_phone: listerPhone,
          lister_email: listerEmailNormalized || null,
          listing_type: listingType,
          district,
          area,
          title,
          inquiry_reference: inquiryReference
        },
        imageCount: imageUrls.length
      });
    } catch (error) {
      logger.error('Property submission support email failed:', error.message);
    }

    let liveListingCount = null;
    try {
      const [liveCountResult, shortTermCount] = await Promise.all([
        db.query(
          "SELECT COUNT(*)::int AS total FROM properties WHERE status IN ('approved', 'live', 'published')"
        ),
        loadShortTermPublicCount(db).catch(() => 0)
      ]);
      const propertiesLive = liveCountResult.rows[0]?.total ?? null;
      const shortStaysLive = Number.isFinite(Number(shortTermCount)) ? Number(shortTermCount) : 0;
      liveListingCount = propertiesLive == null ? (shortStaysLive || null) : Number(propertiesLive) + shortStaysLive;
    } catch (error) {
      logger.warn('Unable to load public live listing count for submitted confirmation', { message: error.message });
    }

    const ownerNotificationListing = {
      id: propertyId,
      title,
      listing_type: listingType,
      inquiry_reference: inquiryReference,
      created_at: insertResult.rows[0].created_at,
      submitted_at: insertResult.rows[0].created_at,
      price,
      currency: cleanText(body.currency || body.price_currency) || CANONICAL_PROPERTY_CURRENCY,
      price_period: cleanText(body.price_period) || null,
      area,
      district,
      primary_image_url: imageUrls[0] || null,
      live_count: liveListingCount,
      lister_name: listerName || null,
      lister_phone: listerPhone || null,
      lister_email: listerEmailNormalized || null
    };

    let ownerNotification = {
      email: { sent: false, reason: 'not_attempted' },
      whatsapp: { sent: false, reason: 'not_attempted' }
    };
    try {
      ownerNotification = await sendOwnerListingSubmissionNotifications({
        listing: ownerNotificationListing,
        token: ownerEditToken
      });
      await db.query(
        `INSERT INTO property_moderation_events (property_id, actor_id, action, status_to, delivery)
         VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [
          propertyId,
          'system',
          'listing_submitted_for_review',
          status,
          JSON.stringify(ownerNotification)
        ]
      );
    } catch (error) {
      logger.error('Property submission owner notification failed:', error.message);
    }

    await Promise.allSettled([
      logEmailEvent(db, {
        eventType: 'listing_submitted',
        recipientEmail: listerEmailNormalized || null,
        recipientRole: resolvedListerType || 'owner',
        templateKey: 'property_submitted',
        subject: 'Your makaug property listing has been submitted',
        language: normalizePreferredLanguage(body.preferred_language),
        status: notificationStatusFromDelivery(ownerNotification.email),
        provider: ownerNotification.email?.provider || null,
        providerMessageId: ownerNotification.email?.messageId || ownerNotification.email?.provider_message_id || null,
        relatedListingId: propertyId,
        relatedLeadId: submissionLead?.id || null,
        failureReason: ownerNotification.email?.error || ownerNotification.email?.reason || null,
        sentAt: ownerNotification.email?.sent ? new Date() : null
      }),
      logEmailEvent(db, {
        eventType: 'new_listing_pending_review',
        recipientEmail: process.env.SUPPORT_EMAIL || 'info@makaug.com',
        recipientRole: 'admin',
        templateKey: 'admin_alert',
        subject: `New listing pending review • ${inquiryReference}`,
        language: 'en',
        status: notificationStatusFromDelivery(supportEmailNotification),
        relatedListingId: propertyId,
        failureReason: supportEmailNotification?.error || supportEmailNotification?.reason || null,
        sentAt: supportEmailNotification?.sent ? new Date() : null
      }),
      logWhatsAppMessage(db, {
        recipientPhone: listerPhone || null,
        templateKey: 'listing_submitted',
        messageType: 'template',
        language: normalizePreferredLanguage(body.preferred_language),
        status: notificationStatusFromDelivery(ownerNotification.whatsapp),
        relatedListingId: propertyId,
        relatedLeadId: submissionLead?.id || null,
        failureReason: ownerNotification.whatsapp?.error || ownerNotification.whatsapp?.reason || null,
        sentAt: ownerNotification.whatsapp?.sent ? new Date() : null
      }),
      logNotification(db, {
        recipientEmail: listerEmailNormalized || null,
        recipientPhone: listerPhone || null,
        channel: 'email',
        type: 'listing_submitted',
        status: notificationStatusFromDelivery(ownerNotification.email),
        payloadSummary: {
          title,
          inquiry_reference: inquiryReference,
          status,
          delivery: ownerNotification.email || {}
        },
        relatedListingId: propertyId,
        sentAt: ownerNotification.email?.sent ? new Date() : null,
        failureReason: ownerNotification.email?.error || ownerNotification.email?.reason || null
      }),
      logNotification(db, {
        recipientPhone: listerPhone || null,
        channel: 'whatsapp',
        type: 'listing_submitted',
        status: notificationStatusFromDelivery(ownerNotification.whatsapp),
        payloadSummary: {
          title,
          inquiry_reference: inquiryReference,
          status,
          manual_url_available: Boolean(ownerNotification.whatsapp?.manual_url)
        },
        relatedListingId: propertyId,
        sentAt: ownerNotification.whatsapp?.sent ? new Date() : null,
        failureReason: ownerNotification.whatsapp?.error || ownerNotification.whatsapp?.reason || null
      }),
      logNotification(db, {
        recipientEmail: process.env.SUPPORT_EMAIL || 'info@makaug.com',
        channel: 'email',
        type: 'new_listing_pending_review',
        status: notificationStatusFromDelivery(supportEmailNotification),
        payloadSummary: {
          title,
          inquiry_reference: inquiryReference,
          status,
          category: listingType,
          location: [area, district].filter(Boolean).join(', ')
        },
        relatedListingId: propertyId,
        sentAt: supportEmailNotification?.sent ? new Date() : null,
        failureReason: supportEmailNotification?.error || supportEmailNotification?.reason || null
      }),
      logNotification(db, {
        channel: 'in_app',
        type: 'listing_pending_review',
        status: 'logged',
        payloadSummary: { title, inquiry_reference: inquiryReference, status },
        relatedListingId: propertyId,
        relatedLeadId: submissionLead?.id || null
      })
    ]);

    return res.status(201).json({
      ok: true,
      data: {
        id: propertyId,
        status,
        imagesUploaded: imageUrls.length,
        inquiry_reference: inquiryReference,
        new_until: newUntil,
        ...(implausibleSubmittedPrice ? { price_saved_as_poa: true, price_warning: 'That price looks outside the normal range, so the listing was saved as Price on application. Our team will check it with you.' } : {}),
        owner_preview_url: getOwnerPreviewUrl(ownerNotificationListing, ownerEditToken),
        owner_edit_token_expires_at: ownerEditTokenExpiresAt,
        support_notified: !!supportEmailNotification.sent,
        owner_notified: !!(ownerNotification.email?.sent || ownerNotification.whatsapp?.sent),
        owner_email_sent: ownerNotification.email?.sent === true,
        owner_whatsapp_sent: ownerNotification.whatsapp?.sent === true,
        owner_whatsapp_url: ownerNotification.whatsapp?.manual_url || null,
        owner_notification: ownerNotification,
        support_email: process.env.SUPPORT_EMAIL || 'info@makaug.com'
      }
    });
  } catch (error) {
    return next(error);
  }
});

const UUID_RE_METRICS = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isMetricStorageUnavailableError(error) {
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
    const propertyId = cleanText(req.params.id);
    if (!UUID_RE_METRICS.test(propertyId)) {
      return res.status(400).json({ ok: false, error: 'Invalid property id' });
    }
    const body = req.body || {};
    const source = cleanText(body.source || 'property_card').slice(0, 80);
    const surface = cleanText(body.surface || 'mobile_shuffle').slice(0, 80);
    const sessionId = cleanText(body.session_id || body.client_id || (req.clientIp || req.ip)).slice(0, 120);
    const pagePath = cleanText(body.page_path || '/').slice(0, 240);

    let viewsCount = null;
    let engagementCount = null;
    // A robot's look is recorded as one and not counted (29 Dec 2026).
    const robot = isLikelyBotRequest(req, body);
    try {
      const updated = await db.query(
        robot
          ? `SELECT id, views_count, engagement_count FROM properties WHERE id = $1::uuid`
          : `UPDATE properties
         SET views_count = COALESCE(views_count, 0) + 1
         WHERE id = $1::uuid
         RETURNING id, views_count, engagement_count`,
        [propertyId]
      );
      if (!updated.rows.length) {
        return res.status(404).json({ ok: false, error: 'Property not found' });
      }
      viewsCount = Number(updated.rows[0].views_count || 0);
      engagementCount = Number(updated.rows[0].engagement_count || 0);
    } catch (error) {
      if (!isMetricStorageUnavailableError(error)) throw error;
    }

    try {
      await db.query(
        `INSERT INTO analytics_events (event_name, client_id, page_path, source, payload)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          'property_view',
          sessionId || 'anonymous',
          pagePath,
          surface,
          JSON.stringify({ property_id: propertyId, source, surface, session_id: sessionId, ...(body.visitor_timezone ? { visitor_timezone: cleanText(body.visitor_timezone).slice(0, 64) } : {}), ...(robot ? { is_bot: true } : {}) })
        ]
      );
    } catch (error) {
      if (!isMetricStorageUnavailableError(error)) {
        console.warn('[properties] analytics_events view insert skipped:', error.message);
      }
    }

    return res.status(200).json({
      ok: true,
      data: {
        property_id: propertyId,
        views_count: viewsCount,
        engagement_count: engagementCount
      }
    });
  } catch (error) {
    if (isMetricStorageUnavailableError(error)) {
      return res.status(202).json({ ok: true, data: { property_id: cleanText(req.params.id), stored: false } });
    }
    return next(error);
  }
});

router.post('/:id/engagement', async (req, res, next) => {
  try {
    const propertyId = cleanText(req.params.id);
    if (!UUID_RE_METRICS.test(propertyId)) {
      return res.status(400).json({ ok: false, error: 'Invalid property id' });
    }
    const body = req.body || {};
    const action = cleanText(body.action || 'interact').slice(0, 60);
    const source = cleanText(body.source || 'mobile_shuffle').slice(0, 80);
    const surface = cleanText(body.surface || 'mobile_shuffle').slice(0, 80);
    const direction = cleanText(body.direction || '').slice(0, 32);
    const sessionId = cleanText(body.session_id || body.client_id || (req.clientIp || req.ip)).slice(0, 120);
    const pagePath = cleanText(body.page_path || '/').slice(0, 240);
    const alsoCountView = body.count_view === true || action === 'swipe_right' || action === 'open_detail';

    let viewsCount = null;
    let engagementCount = null;
    try {
      const updated = await db.query(
        `UPDATE properties
         SET engagement_count = COALESCE(engagement_count, 0) + 1,
             views_count = COALESCE(views_count, 0) + $2
         WHERE id = $1::uuid
         RETURNING id, views_count, engagement_count`,
        [propertyId, alsoCountView ? 1 : 0]
      );
      if (!updated.rows.length) {
        return res.status(404).json({ ok: false, error: 'Property not found' });
      }
      viewsCount = Number(updated.rows[0].views_count || 0);
      engagementCount = Number(updated.rows[0].engagement_count || 0);
    } catch (error) {
      if (!isMetricStorageUnavailableError(error)) throw error;
    }

    const eventName = (action === 'swipe_right' || action === 'open_detail') ? 'property_open' : 'property_engagement';
    try {
      await db.query(
        `INSERT INTO analytics_events (event_name, client_id, page_path, source, payload)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          eventName,
          sessionId || 'anonymous',
          pagePath,
          surface,
          JSON.stringify({ property_id: propertyId, action, direction, source, surface, session_id: sessionId })
        ]
      );
    } catch (error) {
      if (!isMetricStorageUnavailableError(error)) {
        console.warn('[properties] analytics_events engagement insert skipped:', error.message);
      }
    }

    return res.status(200).json({
      ok: true,
      data: {
        property_id: propertyId,
        action,
        views_count: viewsCount,
        engagement_count: engagementCount
      }
    });
  } catch (error) {
    if (isMetricStorageUnavailableError(error)) {
      return res.status(202).json({ ok: true, data: { property_id: cleanText(req.params.id), stored: false } });
    }
    return next(error);
  }
});

router.post('/:id/whatsapp-click', leadClickLimiter, leadHoneypot, async (req, res, next) => {
  try {
    const propertyId = req.params.id;
    const source = cleanText(req.body.source) || 'listing_detail_whatsapp';
    const ctaLocation = cleanText(req.body.cta_location) || source;
    const message = cleanText(req.body.message) || 'WhatsApp contact initiated from makaug';
    const contactName = cleanText(req.body.contact_name) || 'WhatsApp contact initiated';
    const contactPhone = cleanText(req.body.contact_phone);
    const contactEmail = cleanText(req.body.contact_email);
    const visitorId = cleanText(req.body.visitor_id).slice(0, 80);
    const language = cleanText(req.body.language) || 'en';

    if (contactPhone && !isValidPhone(contactPhone)) {
      return res.status(400).json({ ok: false, error: 'contact_phone is invalid' });
    }
    if (contactEmail && !isValidEmail(contactEmail)) {
      return res.status(400).json({ ok: false, error: 'contact_email is invalid' });
    }

    const listing = await loadListingContact(db, propertyId);
    if (!listing || !(listing.is_live || String(listing.status || '').toLowerCase() === 'sold')) {
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }

    const lead = await createLead(db, {
      listingId: propertyId,
      agentId: listing.agent_id || null,
      visitorId,
      buyerRef: contactPhone || contactEmail || visitorId || null,
      billable: Boolean(listing.agent_id) && !listing.is_found_online,
      charged: false,
      channel: 'whatsapp',
      contact: {
        name: contactName,
        phone: contactPhone || null,
        email: contactEmail || null,
        preferredContactChannel: 'whatsapp',
        preferredLanguage: language,
        roleType: 'property_seeker'
      },
      source,
      leadType: 'enquiry',
      message,
      activityType: 'whatsapp_contact_initiated',
      metadata: {
        cta_location: ctaLocation,
        visitor_id: visitorId || null,
        target_phone_present: Boolean(listing.agent_whatsapp || listing.agent_phone || listing.lister_phone),
        property_reference: listing.inquiry_reference || null,
        found_online: Boolean(listing.is_found_online)
      }
    });

    // Raw click log (engagement), linked to the one lead it belongs to.
    const inserted = await db.query(
      `INSERT INTO property_inquiries (
        property_id, contact_name, contact_phone, contact_email, message, channel, lead_id, is_repeat
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      RETURNING id, created_at`,
      [propertyId, contactName, contactPhone || null, contactEmail || null, message, 'whatsapp', lead?.id || null, Boolean(lead?._isRepeat)]
    );

    const handoff = await handOffListingLead(db, {
      lead,
      listing,
      kind: 'whatsapp_click',
      seeker: { name: contactName, phone: contactPhone, email: contactEmail },
      message
    });

    return res.status(201).json({
      ok: true,
      data: {
        ...inserted.rows[0],
        lead_id: lead?.id || null,
        repeat: Boolean(lead?._isRepeat),
        handoff: handoff.status
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/:id/inquiries', leadFormLimiter, leadHoneypot, async (req, res, next) => {
  try {
    const propertyId = req.params.id;
    const contactName = cleanText(req.body.contact_name);
    const contactPhone = cleanText(req.body.contact_phone);
    const contactEmail = cleanText(req.body.contact_email);
    const message = cleanText(req.body.message);
    const channel = cleanText(req.body.channel) || 'web';
    const visitorId = cleanText(req.body.visitor_id).slice(0, 80);

    const errors = [];
    if (!contactName) errors.push('contact_name is required');
    if (!contactPhone && !contactEmail) errors.push('contact_phone or contact_email is required');
    if (contactPhone && !isValidPhone(contactPhone)) errors.push('contact_phone is invalid');
    if (contactEmail && !isValidEmail(contactEmail)) errors.push('contact_email is invalid');

    if (errors.length) {
      return res.status(400).json({ ok: false, error: 'Validation failed', details: errors });
    }

    const listing = await loadListingContact(db, propertyId);
    if (!listing || !listing.is_live) {
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }

    const lead = await createLead(db, {
      listingId: propertyId,
      agentId: listing.agent_id || null,
      visitorId,
      buyerRef: contactPhone || contactEmail || null,
      billable: Boolean(listing.agent_id) && !listing.is_found_online,
      charged: false,
      channel,
      contact: {
        name: contactName,
        phone: contactPhone || null,
        email: contactEmail || null,
        preferredContactChannel: channel,
        roleType: 'property_seeker'
      },
      source: channel,
      leadType: 'enquiry',
      explicitContact: true,
      message: message || 'Property enquiry submitted from makaug.',
      activityType: 'property_enquiry_created',
      metadata: {
        agent_id: listing.agent_id || null,
        property_reference: listing.inquiry_reference || null,
        property_title: listing.title || null
      }
    });

    const inserted = await db.query(
      `INSERT INTO property_inquiries (
        property_id, contact_name, contact_phone, contact_email, message, channel, lead_id, is_repeat
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      RETURNING id, created_at`,
      [propertyId, contactName, contactPhone || null, contactEmail || null, message || null, channel, lead?.id || null, Boolean(lead?._isRepeat)]
    );

    // Contact tracking (migration 287): who this enquiry reached. Never blocks the reply.
    void recordContactEvent(db, eventFromRequest(req, {
      channel: 'enquiry',
      listing_id: propertyId,
      surface: cleanText(req.body.source) || 'listing_detail_form',
      language: req.body.language,
      visitor_id: visitorId,
      page_path: req.body.page_path
    }));

    // A form enquiry after an earlier WhatsApp click (or with a new message)
    // still reaches the lister; handOffListingLead decides from the repeat flags.
    const handoff = await handOffListingLead(db, {
      lead,
      listing,
      kind: 'enquiry',
      seeker: { name: contactName, phone: contactPhone, email: contactEmail },
      message
    });

    return res.status(201).json({
      ok: true,
      data: {
        ...inserted.rows[0],
        lead_id: lead?.id || null,
        repeat: Boolean(lead?._isRepeat),
        handoff: handoff.status,
        lister_name: handoff.lister?.name || null,
        lister_phone: listing.is_found_online ? null : (handoff.lister?.phone || null)
      }
    });
  } catch (error) {
    return next(error);
  }
});

// The listing's own status note ("Pending King review of …", or whatever
// moderation_reason it already has) is not a reason a moderator typed.
const DEFAULT_STATUS_NOTE_RE = /^\s*(pending\s+(king\s+)?review\b|awaiting\s+(king\s+|staff\s+)?review\b|submitted for review\b)/i;
function isDefaultStatusNoteReason(reason, property = {}) {
  const typed = String(reason || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!typed) return true;
  if (DEFAULT_STATUS_NOTE_RE.test(typed)) return true;
  const stored = [property.moderation_reason, property.extra_fields?.moderation_reason]
    .map((value) => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase())
    .filter(Boolean);
  return stored.includes(typed) && String(property.status || '').toLowerCase() !== 'rejected';
}

/**
 * The lister hears about a status only when it changes. Setting a pending
 * listing to pending again told its agent "Pending Review" a second time
 * (14 Dec 2026). A rejection that comes with a different reason is still news.
 */
function ownerStatusUnchanged({ current = {}, nextStatus = '', reason = '' } = {}) {
  const from = String(current?.status || '').trim().toLowerCase();
  const to = String(nextStatus || '').trim().toLowerCase();
  if (!from || from !== to) return false;
  if (to === 'rejected') {
    const before = String(current?.moderation_reason || current?.extra_fields?.moderation_reason || '').trim();
    const now = String(reason || '').trim();
    if (now && now !== before) return false;
  }
  return true;
}

router.patch('/:id/status', requireListingModerationAccess, async (req, res, next) => {
  try {
    const nextStatus = cleanText(req.body.status).toLowerCase();
    const decisionTiming = createDecisionTiming({
      property_id: req.params.id,
      status: nextStatus
    });
    res.on('finish', () => {
      decisionTiming.finish({ http_status: res.statusCode });
    });
    let moderationReason = cleanText(req.body.reason) || null;
    let reviewNotes = cleanText(req.body.review_notes || req.body.notes) || null;
    const warningOverrides = req.body.warning_overrides && typeof req.body.warning_overrides === 'object'
      ? req.body.warning_overrides
      : {};
    const fastAdminRender = parseBooleanLike(req.body.fast_admin_render || req.body.fastAdminRender, false);
    const manualNotificationOnly = parseBooleanLike(
      req.body.manual_notification_only
        || req.body.manualNotificationOnly
        || fastAdminRender,
      false
    );

    if (!PROPERTY_STATUSES.includes(nextStatus)) {
      return res.status(400).json({ ok: false, error: 'Invalid status value' });
    }

    const actorRole = String(req.adminAuth?.role || '').toLowerCase();
    const humanApprovalOverrideRequested = nextStatus === 'approved'
      && parseBooleanLike(
        req.body.human_approval_override
          || req.body.approval_override
          || req.body.integrity_override,
        false
      );
    const humanApprovalAccess = humanApprovalOverrideAccess({
      adminAuth: req.adminAuth,
      requested: humanApprovalOverrideRequested,
      nextStatus
    });
    if (humanApprovalOverrideRequested && !humanApprovalAccess.allowed) {
      return res.status(403).json({
        ok: false,
        error: 'Human approval override requires an authenticated super-admin or moderator session',
        human_approval_override_allowed: false,
        integrity_override_allowed: false
      });
    }
    if (actorRole === 'moderator') {
      const moderatorAllowedStatuses = new Set(['approved', 'rejected', 'pending']);
      if (!moderatorAllowedStatuses.has(nextStatus)) {
        return res.status(403).json({
          ok: false,
          error: 'Moderator accounts can only approve, reject, or return listings to pending review'
        });
      }
    }

    if (nextStatus === 'rejected' && !moderationReason) {
      return res.status(400).json({ ok: false, error: 'reason is required when rejecting a listing' });
    }
    // C2 addendum (10 Oct 2026): ten found-online listings were rejected
    // through a moderator session with their own default status note as the
    // "reason". A moderator's reject must be confirmed in the review panel.
    const rejectionUiControl = nextStatus === 'rejected'
      ? (cleanText(req.body.ui_control || req.body.uiControl).slice(0, 80) || null)
      : null;
    if (nextStatus === 'rejected' && actorRole === 'moderator'
      && !parseBooleanLike(req.body.reject_confirmed || req.body.rejectConfirmed, false)) {
      return res.status(400).json({ ok: false, code: 'reject_not_confirmed', error: 'Confirm the rejection in the review panel: click Reject, type the reason, then confirm.' });
    }
    const structuredRejectionReasons = normalizeStructuredRejectionReasons(req.body);

    const currentResult = await db.query(
      `SELECT *
       FROM properties
       WHERE id = $1
       LIMIT 1`,
      [req.params.id]
    );

    if (!currentResult.rows.length) {
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }

    let current = currentResult.rows[0];
    // As it was before this decision, for "has the status changed?" (14 Dec 2026).
    const beforeDecision = { status: current.status, moderation_reason: current.moderation_reason, extra_fields: current.extra_fields };
    decisionTiming.mark('load_row');
    decisionTiming.annotate({
      inquiry_reference: current.inquiry_reference || null,
      status_from: current.status || null
    });
    // Keep pending: the internal note is added under the stored notes (it used
    // to replace them, or be dropped), and the hold reason already on the row
    // is kept when no new reason was typed, instead of "Staff moderation update".
    if (nextStatus === 'pending') {
      const blocked = keepPendingBlockedReason(current.status, { typedReason: moderationReason });
      if (blocked.blocked) {
        return res.status(blocked.httpStatus).json({
          ok: false,
          error: blocked.error,
          code: blocked.code
        });
      }
      const held = keepPendingModerationFields(current, {
        reason: moderationReason,
        notes: reviewNotes,
        author: moderationActorLabel(req.userAuth || req.adminAuth || {})
      });
      moderationReason = held.reason;
      reviewNotes = held.notes;
    }
    if (nextStatus === 'rejected' && isDefaultStatusNoteReason(moderationReason, current)) {
      return res.status(400).json({ ok: false, code: 'reject_reason_not_typed', error: 'Type the reason for rejecting this listing. Its own status note isn\'t a rejection reason.' });
    }
    // Short-term stay picked in the preview and Approve pressed: the row goes
    // to the short-stay queue (st_listing, pending) instead of being approved
    // as a main listing. The Short stays desk and the King still approve it there.
    const statusListingPatch = statusListingPatchFromBody(req.body);
    if (patchAsksForShortStay(statusListingPatch)) {
      if (nextStatus !== 'approved') {
        return res.status(400).json({
          ok: false,
          code: 'short_stay_move_needs_save_or_approve',
          error: 'To move this listing to short stays, use Save preview changes or Approve.'
        });
      }
      const moved = await movePropertyToShortStay(db, {
        propertyId: req.params.id,
        patch: statusListingPatch,
        actor: moderationActorLabel(req.userAuth || req.adminAuth || {})
      });
      clearPublicPropertiesCache('moderation_moved_to_short_stay');
      return res.json({
        ok: true,
        ...moved,
        data: { id: moved.property_id, status: 'hidden', moved_to_short_stay: true, short_stay: moved.short_stay }
      });
    }
    const approvalWarnings = [];
    const listingPatchResult = await applyStatusListingPatchBeforeModeration(
      req,
      req.params.id,
      current,
      statusListingPatchFromBody(req.body)
    );
    if (listingPatchResult.changed_fields.length) {
      current = listingPatchResult.property || current;
      approvalWarnings.push(`Listing facts updated before moderation status change: ${listingPatchResult.changed_fields.join(', ')}`);
    }
    decisionTiming.mark('listing_patch');

    let pendingAgentOverrideUsed = null;
    if (nextStatus === 'approved') {
      const pendingAgentOverride = pendingAgentOverrideRequest({
        body: req.body,
        adminAuth: req.adminAuth
      });
      const linkedAgent = await loadLinkedAgentStatus(db, current.agent_id);
      const pendingAgentDecision = evaluatePendingAgentApproval({
        agent: linkedAgent,
        override: pendingAgentOverride
      });
      if (pendingAgentDecision.blocked) {
        return res.status(pendingAgentDecision.httpStatus).json(pendingAgentDecision.response);
      }
      pendingAgentOverrideUsed = pendingAgentDecision.override || null;
    }
    let videoCaptionDecision = { blocked: false, conflicts: [] };
    if (nextStatus === 'approved') {
      const overrideRequested = parseBooleanLike(
        req.body.video_caption_ocr_override || req.body.videoCaptionOcrOverride,
        false
      );
      const overrideReason = cleanText(req.body.video_caption_ocr_override_reason || req.body.videoCaptionOcrOverrideReason);
      try {
        videoCaptionDecision = await evaluateVideoCaptionApproval(current, { overrideRequested, overrideReason });
      } catch (error) {
        logger.warn('Video caption approval check skipped', { property_id: current.id, error: error.message });
        videoCaptionDecision = { blocked: false, conflicts: [] };
      }
      if (videoCaptionDecision.blocked) {
        const hasMultiVideoMismatch = (videoCaptionDecision.conflicts || []).some(
          (item) => item && (item.against === 'video_1' || Number(item.video_index) >= 2)
        );
        return res.status(400).json({
          ok: false,
          code: 'video_caption_conflict',
          error: hasMultiVideoMismatch
            ? 'Attached videos describe different properties. Remove or split the extra video into its own listing, or record an override reason.'
            : 'Video text conflicts with the caption or listing. Edit the listing to match the video, or record an override reason.',
          details: (videoCaptionDecision.conflicts || []).map((item) => item.message),
          conflicts: videoCaptionDecision.conflicts || [],
          approval_blocker: 'video_caption_conflict',
          approval_blocked: true,
          human_approval_override_available: false,
          video_caption_override_required: true,
          video_caption_override_min_length: MIN_OVERRIDE_REASON
        });
      }
    }
    const currentLocationExtra = propertyExtraFieldsObject(current);
    const humanLocationConfirmed = nextStatus === 'approved'
      && humanApprovalAccess.human_session
      && parseBooleanLike(
        req.body.human_location_confirmed
          || req.body.canonical_location_confirmed
          || req.body.location_confirmed
          || req.body.found_online_location_confirmed,
        false
      );
    const approvalOverrideBlockers = [];
    const handleApprovalBlocker = ({
      code,
      error,
      details = [],
      missingFields = [],
      response = {}
    }) => {
      const normalizedDetails = asArray(details).map((item) => cleanText(item)).filter(Boolean);
      const normalizedFields = asArray(missingFields).map((item) => cleanText(item)).filter(Boolean);
      if (humanApprovalAccess.allowed) {
        approvalOverrideBlockers.push({
          code: cleanText(code) || 'approval_blocked',
          error: cleanText(error) || 'Approval blocked',
          details: normalizedDetails,
          missing_fields: normalizedFields
        });
        approvalWarnings.push(`Human approval override recorded for ${cleanText(code) || 'approval blocker'}.`);
        return true;
      }
      res.status(400).json({
        ok: false,
        error,
        details: normalizedDetails,
        missing_fields: normalizedFields,
        approval_blocker: cleanText(code) || 'approval_blocked',
        approval_blocked: true,
        human_approval_override_available: humanApprovalAccess.human_session,
        ...response
      });
      return false;
    };
    if (
      nextStatus === 'approved'
      && ['whatsapp_employee_intake', 'whatsapp_forward_review'].includes(cleanText(current.source).toLowerCase())
    ) {
      const mediaQuality = propertyExtraFieldsObject(current);
      const usableImageResult = await db.query(
        `SELECT COUNT(*)::int AS total
           FROM property_images
          WHERE property_id = $1
            AND COALESCE(slot_key, '') NOT IN ('source_evidence_original', 'quarantined_source_evidence')`,
        [req.params.id]
      );
      const usableImageCount = Number(usableImageResult.rows[0]?.total || 0);
      const mediaValidationStatus = cleanText(mediaQuality.media_validation_status);
      const videoRecoveryRequired = mediaQuality.video_recovery_required === true;
      // blocked_no_usable_property_image is a COUNT, not a verdict: intake
      // writes it when a property arrived with zero usable photos. Nothing ever
      // rewrites it, so a listing that gets its photos afterwards — an admin
      // attaching them, or the agent sending them a minute later — stayed
      // blocked for ever with four good pictures on screen, and the only way
      // through was "Approve anyway (human verified)". A gate that is wrong
      // this often teaches moderators to click the override, which is worse
      // than having no gate.
      //
      // 8 Oct 2026: Migadde Hakim's Kasanje-Nakawuka plot, photos attached and
      // visible, approval refused for a missing image.
      //
      // Every other blocked_ status says something about the media we DO hold
      // (a social source, a video that needs recovering) and still blocks. Only
      // this one is a statement about a count, and the count is right here.
      const staleNoImageBlock = mediaValidationStatus === 'blocked_no_usable_property_image'
        && usableImageCount >= 1;
      const blockingValidationStatus = mediaValidationStatus.startsWith('blocked_') && !staleNoImageBlock;
      if (blockingValidationStatus || videoRecoveryRequired || usableImageCount < 1) {
        if (!handleApprovalBlocker({
          code: 'employee_media_quality',
          error: videoRecoveryRequired
            ? 'The original WhatsApp property video is required before approval'
            : 'A clear property image is required before approval',
          details: videoRecoveryRequired
            ? [
              'WhatsApp video screenshots and poster fallbacks are retained as source evidence only.',
              'Recover the playable original video and attach clear video-derived key images before approving.'
            ]
            : [
              'WhatsApp chat screenshots and rendered message fallbacks are retained as source evidence only.',
              'Attach at least one validated property photo or a clear video-derived key image before approving.'
            ],
          missingFields: videoRecoveryRequired
            ? ['original_whatsapp_video', 'validated_property_image']
            : ['validated_property_image'],
          response: {
            media_validation_status: mediaValidationStatus || 'blocked_no_usable_property_image',
            video_recovery_required: videoRecoveryRequired,
            usable_property_image_count: usableImageCount
          }
        })) return;
      }
    }
    if (nextStatus === 'approved') {
      const canonicalApprovalLocation = canonicalApprovalLocationForRecord(current, {
        allowDistrictNode: humanLocationConfirmed
      });
      if (!canonicalApprovalLocation) {
        const missingFields = [
          !cleanText(currentLocationExtra.region) ? 'region' : '',
          !cleanText(current.district) ? 'district' : '',
          !cleanText(currentLocationExtra.city) ? 'town' : '',
          !cleanText(currentLocationExtra.neighborhood) ? 'neighborhood' : '',
          !cleanText(current.area) ? 'area' : '',
          !cleanText(currentLocationExtra.canonical_location_id) ? 'canonical_location' : ''
        ].filter(Boolean);
        if (!handleApprovalBlocker({
          code: 'canonical_location_confirmation',
          error: 'Canonical location confirmation is required before approval',
          details: [
            `Use Find to resolve an exact ${ACTIVE_COUNTRY_NAME} locality. A map pin or free-text address alone cannot approve a listing.`,
            `Unmatched or ambiguous locations must clear and leave the ${IS_SOUTH_AFRICA ? 'province, city and suburb' : 'region, district, town, neighbourhood and area'} unverified for automated publication. An authenticated human moderator may verify or override only after checking the cascade and pin.`
          ],
          missingFields,
          response: { location_resolution_status: 'unverified' }
        })) return;
      }
    }
    const requestedSourcedCandidateOverride = nextStatus === 'approved'
      && parseBooleanLike(req.body.sourced_candidate_override || req.body.sourced_candidate_special_dispensation, false);
    const sourcedApprovalPolicy = sourcedInventoryApprovalPolicy({
      nextStatus,
      row: current,
      requestedOverride: requestedSourcedCandidateOverride
    });
    const isSourcedCandidate = sourcedApprovalPolicy.isSourcedCandidate;
    const highMonthlyPriceConfirmed = parseBooleanLike(
      req.body.high_monthly_price_confirmed
        || req.body.highMonthlyPriceConfirmed
        || req.body.price_basis_confirmed
        || req.body.priceBasisConfirmed,
      false
    );
    if (nextStatus === 'approved') {
      const { placeholderTitleApprovalBlock } = require('../services/publicListingCopy');
      const titleBlock = placeholderTitleApprovalBlock(current);
      if (titleBlock) {
        return res.status(422).json({
          ok: false,
          error: titleBlock.error,
          code: 'placeholder_or_generic_title',
          details: [
            'Use a title built from the type, bedrooms, area, and sale or rent. Placeholder titles such as "Found-online TikTok property post 55" cannot be approved or published.'
          ],
          override_available: false
        });
      }
      // Impossible prices (over UGX 1 trillion, or a "USD" original that is
      // really a shilling figure) block approval for everyone: no override,
      // no sourced-listing exemption. The price has to be corrected.
      const hardPrice = listingPriceQuality(current, { highMonthlyPriceConfirmed });
      if (hardPrice.hard_reasons.length) {
        return res.status(422).json({
          ok: false,
          error: 'This price is impossible and must be corrected before approval (it cannot be overridden).',
          code: 'price_impossible',
          details: hardPrice.hard_reasons,
          override_available: false,
          price_quality: hardPrice
        });
      }
      // At least one real photo on our media host. No override, no exemption.
      const photos = await listingPhotoOrVideoCheck(db, current.id || req.params.id);
      if (!photos.ok) {
        return res.status(422).json({
          ok: false,
          error: NO_PHOTO_OR_VIDEO_MESSAGE,
          code: NO_REAL_PHOTO_CODE,
          details: Object.keys(photos.rejected).length ? Object.keys(photos.rejected) : ['no_photos'],
          override_available: false,
          photo_check: photos
        });
      }
    }
    if (nextStatus === 'approved' && !sourcedApprovalPolicy.usesExemption) {
      const priceQuality = listingPriceQuality(current, { highMonthlyPriceConfirmed });
      if (!priceQuality.ok) {
        if (!handleApprovalBlocker({
          code: 'price_quality',
          error: 'Listing price data must be corrected or confirmed before approval',
          details: priceQuality.reasons,
          missingFields: ['price', 'price_period'],
          response: { price_quality: priceQuality }
        })) return;
      }
      if (priceQuality.warnings.length) {
        approvalWarnings.push(`Price basis confirmed by staff: ${priceQuality.warnings.join(', ')}`);
      }
    }
    let dataIntegrity = null;
    let humanIntegrityOverride = null;
    let humanApprovalOverride = null;
    if (nextStatus === 'approved') {
      const humanVerifiedPropertyType = humanApprovalAccess.human_session
        && (
          listingPatchResult.changed_fields.includes('property_type')
          || Boolean(propertyExtraFieldsObject(current).human_verified_property_type)
        );
      const confirmedListingType = String(propertyExtraFieldsObject(current).staff_confirmed_listing_type || '').toLowerCase();
      const trustStaffListingType = Boolean(confirmedListingType)
        && confirmedListingType === String(current.listing_type || '').toLowerCase();
      dataIntegrity = listingDataIntegrityReport(current, {
        ...(humanVerifiedPropertyType ? { trustFormPropertyType: true } : {}),
        ...(trustStaffListingType ? { trustStaffListingType: true } : {})
      });
      if (!dataIntegrity.ok) {
        if (!handleApprovalBlocker({
          code: 'data_integrity',
          error: 'Listing data integrity issues must be corrected before approval',
          details: dataIntegrity.issues.map((issue) => issue.message),
          response: {
            data_integrity: dataIntegrity,
            integrity_override_available: humanApprovalAccess.human_session
          }
        })) return;
      }
    }
    const actorId = req.adminAuth?.userId || req.adminAuth?.type || 'admin_api_key';
    const reviewerUserId = toUuidOrNull(req.adminAuth?.userId);
    const currentExtraFields = current.extra_fields && typeof current.extra_fields === 'object'
      ? current.extra_fields
      : {};
    const locationReclassificationReviewRequired = parseBooleanLike(
      currentExtraFields.location_review_required,
      false
    );
    let locationReclassificationExtraFields = null;
    if (nextStatus === 'approved' && locationReclassificationReviewRequired) {
      const locationReclassificationConfirmed = parseBooleanLike(
        req.body.location_reclassification_confirmed || humanLocationConfirmed,
        false
      );
      if (!locationReclassificationConfirmed) {
        if (!handleApprovalBlocker({
          code: 'location_reclassification_confirmation',
          error: 'Human confirmation of the reclassified location is required before approval',
          details: [
            'Compare the raw source location with the proposed canonical location, correct it if necessary, confirm the map pin, and tick the location reclassification confirmation.'
          ],
          missingFields: ['location_confirmation']
        })) return;
      }
      const confirmedCanonicalLocation = canonicalLocationForRow(current);
      const canonicalLocationIsSpecific = confirmedCanonicalLocation
        && (IS_SOUTH_AFRICA
          ? confirmedCanonicalLocation.level === 'suburb'
          : confirmedCanonicalLocation.level !== 'region'
            && (confirmedCanonicalLocation.level !== 'district' || humanLocationConfirmed));
      const canonicalLocationMatchesStoredFields = canonicalLocationIsSpecific
        && areaTextMatchesCanonicalLocation(current.area, confirmedCanonicalLocation)
        && normalizeDistrict(current.district) === normalizeDistrict(confirmedCanonicalLocation.district);
      if (!canonicalLocationMatchesStoredFields) {
        if (!handleApprovalBlocker({
          code: 'canonical_location_specificity',
          error: 'Choose and save a specific canonical area before approval',
          details: [
            `${IS_SOUTH_AFRICA ? 'Province-only, city-only' : 'District-only, region-only'}, unmatched, or stale canonical assignments must remain in source review.`,
            `Save the corrected ${IS_SOUTH_AFRICA ? 'suburb and province' : 'area and district'} in King, then confirm the location reclassification again.`
          ],
          missingFields: ['canonical_location', 'area', 'district']
        })) return;
      }
      const confirmedAt = new Date().toISOString();
      locationReclassificationExtraFields = {
        location_review_required: false,
        location_review_confirmed_at: confirmedAt,
        location_review_confirmed_by: actorId,
        location_review_confirmation: 'individual_king_moderation_approval',
        location_review_confirmed_canonical_location_id: confirmedCanonicalLocation?.key || currentExtraFields.canonical_location_id || null,
        location_review_confirmed_canonical_location_level: confirmedCanonicalLocation?.level || currentExtraFields.canonical_location_level || null,
        location_review_confirmed_area: confirmedCanonicalLocation?.name || current.area || null,
        location_review_confirmed_district: confirmedCanonicalLocation?.district || current.district || null,
        location_resolution_status: canonicalLocationMatchesStoredFields ? 'canonical_human_confirmed' : 'human_override_verified'
      };
      approvalWarnings.push(`Canonical location reclassification confirmed by King: ${confirmedCanonicalLocation?.name || current.area || 'manual area'}, ${confirmedCanonicalLocation?.district || current.district || 'manual district'}.`);
    }
    if (nextStatus === 'approved' && normalizeListingType(current.listing_type) === 'commercial') {
      const commercialTransactionType = normalizeCommercialTransactionType(current.transaction_type);
      const commercialPropertyType = normalizeCommercialPropertyType(current.property_type, {
        title: current.title,
        description: current.description
      });
      const missingCommercialFields = [];
      if (!commercialTransactionType) missingCommercialFields.push('Select For rent or For sale.');
      if (!commercialPropertyType) missingCommercialFields.push('Select a commercial property type.');
      if (missingCommercialFields.length) {
        if (!handleApprovalBlocker({
          code: 'commercial_classification',
          error: 'Commercial transaction and property type are required before approval',
          details: missingCommercialFields,
          missingFields: [
            !commercialTransactionType ? 'transaction_type' : '',
            !commercialPropertyType ? 'property_type' : ''
          ].filter(Boolean)
        })) return;
      }
      const classificationWarning = commercialMisclassificationWarning(current);
      if (classificationWarning) approvalWarnings.push(classificationWarning);
    }
    const sourcedCandidateConsentConfirmed = parseBooleanLike(req.body.consent_confirmed, false);
    const sourcedCandidateImageRightsConfirmed = parseBooleanLike(req.body.image_rights_confirmed, false);
    const sourcedCandidateLocationConfirmed = parseBooleanLike(req.body.found_online_location_confirmed || req.body.location_confirmed, false);
    const sourcedCandidateSourceReviewed = parseBooleanLike(req.body.source_reviewed || req.body.staff_source_reviewed, false);

    if (sourcedApprovalPolicy.invalidOverride) {
      return res.status(403).json({
        ok: false,
        error: 'Found-online approval is only available for found-online intake records'
      });
    }

    if (sourcedApprovalPolicy.usesExemption && !sourcedApprovalPolicy.hasLocation) {
      if (!handleApprovalBlocker({
        code: 'found_online_location',
        error: 'Location is required before found-online approval',
        details: [
          'Add at least an area, district, address, source location, or valid coordinates before approving.',
          'Automated publication cannot override missing location. An authenticated human moderator may verify or override it after reviewing the source evidence.'
        ],
        missingFields: ['region', 'district', 'town', 'neighborhood', 'area']
      })) return;
    }

    const sourcedCandidateOverride = sourcedApprovalPolicy.usesExemption;
    decisionTiming.mark('approval_gates');
    let automatedReview = null;
    const canSkipAutomatedReviewForSourcedOverride = nextStatus === 'approved'
      && sourcedCandidateOverride
      && sourcedApprovalPolicy.hasLocation;
    if (nextStatus === 'approved' && !canSkipAutomatedReviewForSourcedOverride) {
      try {
        automatedReview = await loadAutomatedReviewForProperty(req.params.id);
      } catch (error) {
        logger.error('Automated approval review failed; continuing with saved checklist', {
          property_id: req.params.id,
          message: error.message
        });
        approvalWarnings.push('Automated review refresh failed; used saved checklist data.');
      }
    } else if (canSkipAutomatedReviewForSourcedOverride) {
      approvalWarnings.push('Found-online source override used saved checklist data for fast moderation write.');
    }
    decisionTiming.mark('automated_review');
    const checklistSource = automatedReview?.checklist
      || (req.body.checklist && typeof req.body.checklist === 'object' ? req.body.checklist : current.moderation_checklist);
    const checklist = { ...normalizeReviewChecklist(checklistSource) };
    if (locationReclassificationExtraFields) checklist.location_confirmed = true;
    const missingChecks = nextStatus === 'approved'
      ? (automatedReview?.checks || [])
        .filter((item) => {
          const status = String(item?.status || '').toLowerCase();
          return (status === 'fail' || status === 'error') && item?.blocking === true && item?.overrideable !== true;
        })
        .map((item) => `${item.label}: ${item.message}`)
      : [];
    const warningOverrideKeys = new Set(Object.keys(warningOverrides || {}).filter(Boolean));
    const missingWarningOverrides = nextStatus === 'approved'
      ? (automatedReview?.checks || [])
        .filter((item) => {
          const status = String(item?.status || '').toLowerCase();
          return status === 'warning' || ((status === 'fail' || status === 'error') && item?.overrideable === true);
        })
        .filter((item) => !warningOverrideKeys.has(cleanText(item.key || item.label)))
        .map((item) => `${item.label}: open evidence and override this review flag before approving`)
      : [];

    if (missingChecks.length && !sourcedCandidateOverride) {
      if (!handleApprovalBlocker({
        code: 'approval_checklist',
        error: 'Approval checklist is incomplete',
        details: missingChecks,
        missingFields: ['approval_checklist']
      })) return;
    }

    if (missingWarningOverrides.length && !sourcedCandidateOverride) {
      if (!handleApprovalBlocker({
        code: 'approval_warnings',
        error: 'Approval warnings require admin override',
        details: missingWarningOverrides,
        missingFields: ['warning_overrides']
      })) return;
    }

    const identityVerificationRequired = nextStatus === 'approved'
      && !sourcedCandidateOverride
      && listingRequiresIdentityVerification(current);
    const identityVerificationConfirmed = identityVerificationConfirmedFromBody(req.body, checklist);
    let identityVerificationExtraFields = null;
    if (identityVerificationRequired) {
      if (!identityVerificationConfirmed) {
        if (!handleApprovalBlocker({
          code: 'identity_verification',
          error: 'ID verification confirmation is required before approval',
          details: [
            'Open the Identity panel, check that the National ID photo is clear, and confirm the ID number matches the document before approving.'
          ],
          missingFields: ['identity_verification']
        })) return;
      }
      if (identityVerificationConfirmed) {
        const verifiedAt = new Date().toISOString();
        checklist.identity_document_verified = true;
        checklist.identity_number_matches_document = true;
        checklist.identity_verified = true;
        moderationReason = moderationReason || 'Approved - identity verified: ID photo clear and ID number matches. Listing details confirmed.';
        identityVerificationExtraFields = buildIdentityVerificationExtra({
          actorId,
          actorRole: actorRole || req.adminAuth?.type || 'staff',
          verifiedAt
        });
        approvalWarnings.push('National ID photo and ID number match were confirmed before approval.');
      }
    }

    if (approvalOverrideBlockers.length) {
      const overriddenAt = new Date().toISOString();
      reviewNotes = HUMAN_INTEGRITY_OVERRIDE_NOTE;
      humanApprovalOverride = {
        marker: HUMAN_APPROVAL_OVERRIDE_MARKER,
        used: true,
        at: overriddenAt,
        actor_id: humanApprovalAccess.user_id,
        actor_role: humanApprovalAccess.role,
        actor_auth_type: humanApprovalAccess.auth_type,
        listing_id: req.params.id,
        issue_codes: Array.from(new Set(approvalOverrideBlockers.map((item) => item.code))),
        blockers: approvalOverrideBlockers,
        review_notes: HUMAN_INTEGRITY_OVERRIDE_NOTE
      };
      if (dataIntegrity && !dataIntegrity.ok) {
        humanIntegrityOverride = {
          ...humanApprovalOverride,
          marker: HUMAN_INTEGRITY_OVERRIDE_MARKER,
          issue_codes: dataIntegrity.issue_codes,
          issues: dataIntegrity.issues.map((issue) => ({
            code: issue.code,
            message: issue.message,
            proposed_listing_type: issue.proposed_listing_type || null,
            proposed_price_period: issue.proposed_price_period || null
          }))
        };
      }
    }

    // The place the listing names, when it has no place id: read from the
    // district alone, this confirmed "Wakiso" for a house in Seguku.
    const humanConfirmedCanonicalLocation = humanLocationConfirmed
      ? (placeOfListing(current) || canonicalLocationForRow(current))
      : null;
    const approvedPlaceId = nextStatus === 'approved'
      ? placeIdAtApproval(current, { confirmed: humanLocationConfirmed })
      : {};
    const humanLocationConfirmationExtraFields = nextStatus === 'approved' && humanLocationConfirmed
      ? {
        human_location_confirmed: true,
        human_location_confirmed_at: new Date().toISOString(),
        human_location_confirmed_by: actorId,
        human_location_confirmation_role: actorRole || req.adminAuth?.type || 'staff',
        human_location_confirmation_source: cleanText(req.body.location_confirmation_source) || 'king_review',
        location_resolution_status: 'canonical_human_confirmed',
        location_review_required: false,
        // A listing approved on a human location confirmation with no stored
        // canonical id went live showing only its district (1E4B6D Ntinda,
        // 03F558 Bwebajja, 5 Dec 2026). Keep the id the approval just confirmed.
        ...(!currentExtraFields.canonical_location_id
          && humanConfirmedCanonicalLocation?.key
          && !['district', 'region'].includes(humanConfirmedCanonicalLocation.level)
          && normalizeDistrict(current.district) === normalizeDistrict(humanConfirmedCanonicalLocation.district)
          && areaTextMatchesCanonicalLocation(current.area, humanConfirmedCanonicalLocation)
          ? {
            canonical_location_id: humanConfirmedCanonicalLocation.key,
            canonical_location_level: humanConfirmedCanonicalLocation.level
          }
          : {}),
        location_review_confirmed_canonical_location_id: humanConfirmedCanonicalLocation?.key || currentExtraFields.canonical_location_id || null,
        location_review_confirmed_canonical_location_level: humanConfirmedCanonicalLocation?.level || currentExtraFields.canonical_location_level || null,
        location_review_confirmed_area: humanConfirmedCanonicalLocation?.name || current.area || null,
        location_review_confirmed_district: humanConfirmedCanonicalLocation?.district || current.district || null
      }
      : null;

    let sourcedCandidateDispensation = null;
    if (sourcedCandidateOverride) {
      moderationReason = moderationReason || 'Approved as found-online intake after location was confirmed and non-location source-review checks were overridden.';
      sourcedCandidateDispensation = {
        used: true,
        source: 'found_online_property_source_v1',
        at: new Date().toISOString(),
        actor_id: actorId,
        approval_policy: 'location_required_non_location_checks_staff_or_admin_override',
        location_confirmed: sourcedCandidateLocationConfirmed || sourcedCandidateRecordHasApprovalLocation(current),
        source_reviewed: true,
        source_review_confirmation: sourcedCandidateSourceReviewed
          ? 'explicit_request_confirmation'
          : 'moderation_approval_action',
        override_requested: sourcedApprovalPolicy.requestedOverride,
        consent_confirmed: sourcedCandidateConsentConfirmed,
        image_rights_confirmed: sourcedCandidateImageRightsConfirmed,
        missing_checks_overridden: missingChecks,
        warning_checks_overridden: missingWarningOverrides,
        reason: moderationReason
      };
      approvalWarnings.push('Found-online approval used; staff/admin confirmed location and overrode non-location review checks.');
    }
    const staffSourcedOwnerChecklistWaived = nextStatus === 'approved' && isWhatsappEmployeeIntakeListing(current);
    if (staffSourcedOwnerChecklistWaived) {
      const note = STAFF_SOURCED_OWNER_CHECKLIST_NOTE;
      const existingNotes = cleanText(reviewNotes);
      reviewNotes = existingNotes.includes(note) ? existingNotes : [existingNotes, note].filter(Boolean).join('\n');
      approvalWarnings.push(note);
    }
    const sourcedCandidateExtraFields = sourcedCandidateDispensation
      ? {
        sourced_candidate_special_dispensation: sourcedCandidateDispensation,
        found_online_approval_policy: 'location_required_non_location_checks_staff_or_admin_override',
        found_online_location_confirmed: sourcedCandidateDispensation.location_confirmed,
        found_online_source_reviewed: sourcedCandidateDispensation.source_reviewed,
        found_online_non_location_checks_overridden: true,
        ...(sourcedCandidateConsentConfirmed ? { consent_confirmed: true } : {}),
        ...(sourcedCandidateImageRightsConfirmed ? {
          image_rights_confirmed: true,
          image_rights_status: 'admin_confirmed_authorised'
        } : {})
      }
      : null;
    const structuredRejectionExtraFields = nextStatus === 'rejected' && structuredRejectionReasons.length
      ? {
        structured_rejection_reasons: structuredRejectionReasons,
        structured_rejection_message: moderationReason
      }
      : null;
    const priceBasisExtraFields = nextStatus === 'approved' && highMonthlyPriceConfirmed
      ? {
        price_basis_verified: true,
        price_basis_verified_at: new Date().toISOString(),
        price_basis_verified_by: actorId
      }
      : null;
    const moderationExtraFields = {
      ...(staffSourcedOwnerChecklistWaived ? {
        staff_sourced_owner_checklist_waived: true,
        staff_sourced_owner_checklist_note: STAFF_SOURCED_OWNER_CHECKLIST_NOTE
      } : {}),
      ...(sourcedCandidateExtraFields || {}),
      ...(identityVerificationExtraFields || {}),
      ...(structuredRejectionExtraFields || {}),
      ...(priceBasisExtraFields || {}),
      ...(humanLocationConfirmationExtraFields || {}),
      ...(locationReclassificationExtraFields || {}),
      ...approvedPlaceId,
      ...(nextStatus === 'approved' ? {
        data_integrity_review_required: false,
        data_integrity_issue_codes: [],
        data_integrity_proposed_listing_type: null,
        data_integrity_proposed_price_period: null,
        data_integrity_review_confirmed_at: new Date().toISOString(),
        data_integrity_review_confirmed_by: actorId,
        data_integrity_review_resolution: humanIntegrityOverride
          ? 'human_override_verified_manually'
          : 'human_corrections_passed_integrity_gate',
        data_integrity_resolved_issue_codes: humanIntegrityOverride?.issue_codes
          || (Array.isArray(currentExtraFields.data_integrity_issue_codes)
            ? currentExtraFields.data_integrity_issue_codes
            : []),
        // C95C82/19F6B4 (31 Oct 2026): approval cleared the issue codes but kept
        // the old data_integrity_review (ok:false, "student listings cannot use
        // the acre price period"), so the editor kept showing resolved issues.
        ...(currentExtraFields.data_integrity_review && typeof currentExtraFields.data_integrity_review === 'object'
          ? { data_integrity_review: resolvedDataIntegrityReview(currentExtraFields.data_integrity_review, actorId) }
          : {}),
        ...(humanIntegrityOverride ? { human_integrity_override: humanIntegrityOverride } : {}),
        ...(humanApprovalOverride ? { human_approval_override: humanApprovalOverride } : {}),
        ...(videoCaptionDecision?.override ? { video_caption_ocr_override: videoCaptionDecision.override } : {}),
        ...(videoCaptionDecision?.cleared_by_edit ? {
          video_caption_ocr_resolved_by_edit: true,
          video_caption_ocr_resolved_at: new Date().toISOString()
        } : {})
      } : {})
    };
    const moderationExtraFieldsJson = Object.keys(moderationExtraFields).length
      ? JSON.stringify(moderationExtraFields)
      : null;

    const regeneratedOwnerToken = nextStatus === 'rejected' ? createOwnerEditToken() : '';
    const regeneratedOwnerTokenHash = regeneratedOwnerToken ? hashOwnerEditToken(regeneratedOwnerToken) : null;
    const regeneratedOwnerTokenExpiresAt = regeneratedOwnerToken ? ownerEditTokenExpiry() : null;
    const moderationStage = nextStatus === 'approved'
      ? 'approved'
      : nextStatus === 'rejected'
        ? 'rejected'
        : nextStatus === 'pending'
          ? 'submitted'
          : nextStatus;

    const eventNotes = reviewNotes;
    const listingModerationNotes = nextStatus === 'approved'
      ? moderationNotesForApproval(current.moderation_notes, reviewNotes, {
        author: moderationActorLabel(req.userAuth || req.adminAuth || {})
      })
      : nextStatus === 'rejected'
        ? moderationNotesForRejection(current.moderation_notes, reviewNotes, {
          author: moderationActorLabel(req.userAuth || req.adminAuth || {})
        })
        : reviewNotes;

    let listing;
    try {
      const result = await db.query(
        `UPDATE properties
         SET
           status = $2,
           reviewed_at = NOW(),
           reviewed_by = COALESCE($7::uuid, reviewed_by),
           approved_by = CASE WHEN $2 = 'approved' THEN COALESCE($7::uuid, approved_by) ELSE approved_by END,
           moderation_stage = $8,
           moderation_checklist = $4::jsonb,
           moderation_notes = COALESCE($5::text, moderation_notes),
           moderation_reason = $3::text,
           approved_at = CASE WHEN $2 = 'approved' THEN NOW() ELSE approved_at END,
           sold_at = CASE WHEN $2 = 'sold' THEN NOW() WHEN $2 = 'approved' THEN NULL ELSE sold_at END,
           rejected_at = CASE WHEN $2 = 'rejected' THEN NOW() ELSE rejected_at END,
           owner_edit_token_hash = CASE WHEN $9::text IS NULL THEN owner_edit_token_hash ELSE $9::text END,
           owner_edit_token_expires_at = CASE WHEN $10::timestamptz IS NULL THEN owner_edit_token_expires_at ELSE $10::timestamptz END,
           updated_at = NOW(),
           price_on_application = CASE
             WHEN $2 = 'approved' AND (price IS NULL OR price <= 0) THEN TRUE
             ELSE price_on_application
           END,
           extra_fields = (
             CASE
               WHEN $3::text IS NULL OR trim($3::text) = '' THEN COALESCE(extra_fields, '{}'::jsonb)
               ELSE COALESCE(extra_fields, '{}'::jsonb) || jsonb_build_object('moderation_reason', $3::text)
             END
           ) || jsonb_build_object('review_warning_overrides', $11::jsonb)
             || CASE
               WHEN $2 = 'approved' AND (price IS NULL OR price <= 0)
                 THEN jsonb_build_object('price_on_application', true, 'price_label', 'POA')
               ELSE '{}'::jsonb
             END
             || jsonb_build_object('last_reviewed_by_actor', $6::text)
             || COALESCE($12::jsonb, '{}'::jsonb)
             || CASE WHEN $2 = 'approved' THEN (${require('../utils/listingSourcePrice').APPROVED_PRICE_EXTRA_SYNC_SQL}) ELSE '{}'::jsonb END
         WHERE id = $1
         RETURNING id, title, listing_type, inquiry_reference, lister_name, lister_phone, lister_email, agent_id, source, listed_via, status,
                   price, price_period, area, district, created_at,
                   reviewed_at, approved_at, last_moderation_notification_at, moderation_stage,
                   moderation_checklist, moderation_notes, moderation_reason, extra_fields`,
        [
          req.params.id,
          nextStatus,
          moderationReason,
          JSON.stringify(checklist),
          listingModerationNotes,
          actorId,
          reviewerUserId,
          moderationStage,
          regeneratedOwnerTokenHash,
          regeneratedOwnerTokenExpiresAt,
          JSON.stringify(warningOverrides),
          moderationExtraFieldsJson
        ]
      );
      listing = result.rows[0];
    } catch (error) {
      // This should never happen now ($6 is used); if it does, the Postgres code says why.
      logger.error('Full listing status update failed; trying compact fallback update', {
        property_id: req.params.id,
        status: nextStatus,
        pg_code: error.code || null,
        message: error.message
      });
      approvalWarnings.push('Full moderation column update failed; compact status update was used.');
      const fallbackResult = await db.query(
        `UPDATE properties
         SET
           status = $2,
           reviewed_at = NOW(),
           approved_by = CASE WHEN $2 = 'approved' THEN COALESCE($9::uuid, approved_by) ELSE approved_by END,
           sold_at = CASE WHEN $2 = 'sold' THEN NOW() WHEN $2 = 'approved' THEN NULL ELSE sold_at END,
           updated_at = NOW(),
           price_on_application = CASE
             WHEN $2 = 'approved' AND (price IS NULL OR price <= 0) THEN TRUE
             ELSE price_on_application
           END,
           extra_fields = COALESCE(extra_fields, '{}'::jsonb)
             || jsonb_build_object(
               'moderation_stage', $3::text,
               'moderation_checklist', $4::jsonb,
               'moderation_notes', $5::text,
               'moderation_reason', $6::text,
               'review_warning_overrides', $7::jsonb
             )
             || COALESCE($8::jsonb, '{}'::jsonb)
             || CASE WHEN $2 = 'approved' THEN (${require('../utils/listingSourcePrice').APPROVED_PRICE_EXTRA_SYNC_SQL}) ELSE '{}'::jsonb END
         WHERE id = $1
         RETURNING id, title, listing_type, inquiry_reference, lister_name, lister_phone, lister_email, agent_id, source, listed_via, status,
                   price, price_period, area, district, created_at, reviewed_at, extra_fields`,
        [
          req.params.id,
          nextStatus,
          moderationStage,
          JSON.stringify(checklist),
          listingModerationNotes,
          moderationReason,
          JSON.stringify(warningOverrides),
          moderationExtraFieldsJson,
          reviewerUserId
        ]
      );
      listing = {
        ...fallbackResult.rows[0],
        moderation_stage: moderationStage,
        moderation_checklist: checklist,
        moderation_notes: listingModerationNotes,
        moderation_reason: moderationReason
      };
    }
    decisionTiming.mark('status_committed');

    // Approved with no map pin: put it at the centre of its own area (never a
    // district-only or blank area), marked approximate. A pin set since is kept.
    if (nextStatus === 'approved' && listing?.id && !IS_SOUTH_AFRICA) {
      try {
        const autoPin = autoPinForApproval({
          area: listing.area,
          district: listing.district,
          extra_fields: listing.extra_fields || {},
          by: actorId || 'approval'
        });
        if (autoPin) {
          const pinned = await db.query(
            `UPDATE properties
                SET latitude = $2, longitude = $3,
                    extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $4::jsonb
              WHERE id = $1 AND latitude IS NULL AND longitude IS NULL
              RETURNING extra_fields`,
            [listing.id, autoPin.latitude, autoPin.longitude, JSON.stringify(autoPin.extra_fields_patch)]
          );
          if (pinned.rowCount) {
            listing = { ...listing, latitude: autoPin.latitude, longitude: autoPin.longitude, extra_fields: pinned.rows[0].extra_fields };
          }
        }
      } catch (error) {
        logger.warn('Auto-pin on approval failed', { property_id: listing.id, message: error.message });
      }
    }
    if (nextStatus === 'approved') {
      listing.primary_image_url = await getPrimaryImageUrlForProperty(listing.id);
      if (videoCaptionDecision?.persist) {
        await persistVideoCaptionResolution(listing.id, videoCaptionDecision, actorId);
      }
    }
    let notification = {
      email: { sent: false, reason: 'not_attempted' },
      whatsapp: { sent: false, reason: 'not_attempted' }
    };

    const notificationListing = {
      ...listing,
      owner_edit_token: regeneratedOwnerToken
    };
    // "Your listing is live" is sent by makaug, not left to a staff member.
    //
    // Every approve button in the dashboard posts manual_notification_only,
    // which used to mean "build the message but do not send it" — the UI then
    // opened a wa.me link for the moderator to send by hand. In practice
    // nobody ever does, so no agent has ever been told their property went
    // live. Tuyisengye Innocent had four listings approved on 30 Sep and
    // heard nothing about any of them.
    //
    // An approval now always sends. The send used to run on this request, so
    // Reject sat on "Saving decision…" for more than 50s after the row had
    // already left the queue (MK-20261010-FBF852). The manual message is
    // returned as soon as the status UPDATE commits. Email, WhatsApp, the
    // audit row, saved-search matching and IndexNow run after the response.
    //
    // A rejection used to be left to a person, on the reasoning that a
    // refusal deserves wording a human chose. In practice no human ever sent
    // one: Segawa Frederick Kevin's two plots of 31 Oct 2026 were rejected on
    // 2 Nov for "No clear photos" and he was never told — from his side the
    // listings simply vanished. Since 4 Nov a rejection is sent the same way
    // as an approval, with the moderator's typed reason, and the team is
    // alerted (leadDeskService.alertTeamListingRejected).
    const manualNotification = buildManualOwnerStatusNotification({
      listing: notificationListing,
      status: nextStatus,
      reason: moderationReason
    });
    notification = {
      email: { ...manualNotification.email, sent: false, reason: 'deferred_after_commit', deferred: true },
      whatsapp: { ...manualNotification.whatsapp, sent: false, reason: 'deferred_after_commit', deferred: true },
      manual: manualNotification,
      deferred: true
    };
    decisionTiming.mark('notification_payload');
    decisionTiming.annotate({
      fast_admin_render: fastAdminRender,
      manual_notification_only: manualNotificationOnly,
      notification_deferred: true
    });

    const writeModerationAuditEvents = async () => {
      try {
        const moderationEventDelivery = {
          ...notification,
          ...(sourcedCandidateDispensation ? { sourced_candidate_special_dispensation: sourcedCandidateDispensation } : {}),
          ...(identityVerificationExtraFields ? { identity_verification: identityVerificationExtraFields.identity_verification } : {}),
          ...(humanLocationConfirmationExtraFields ? { human_location_confirmation: humanLocationConfirmationExtraFields } : {}),
          ...(locationReclassificationExtraFields ? { location_reclassification_confirmation: locationReclassificationExtraFields } : {}),
          ...(humanIntegrityOverride ? { human_integrity_override: humanIntegrityOverride } : {}),
          ...(humanApprovalOverride ? { human_approval_override: humanApprovalOverride } : {}),
          ...(pendingAgentOverrideUsed ? { pending_agent_approval_override: pendingAgentOverrideUsed } : {}),
          ...(videoCaptionDecision?.override ? { video_caption_ocr_override: videoCaptionDecision.override } : {}),
          ...(videoCaptionDecision?.cleared_by_edit ? { video_caption_ocr_resolved_by_edit: true } : {}),
          ...(staffSourcedOwnerChecklistWaived ? { staff_sourced_owner_checklist_note: STAFF_SOURCED_OWNER_CHECKLIST_NOTE } : {}),
          ...(structuredRejectionReasons.length ? { structured_rejection_reasons: structuredRejectionReasons } : {}),
          ...(nextStatus === 'rejected' ? {
            rejection_ui_control: rejectionUiControl || 'not_sent',
            rejection_confirmed: parseBooleanLike(req.body.reject_confirmed || req.body.rejectConfirmed, false)
          } : {})
        };
        await db.query(
          `INSERT INTO property_moderation_events (
            property_id,
            actor_id,
            action,
            status_from,
            status_to,
            checklist,
            reason,
            notes,
            delivery
          ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::jsonb)`,
          [
            listing.id,
            actorId,
            'listing_status_changed',
            current.status,
            nextStatus,
            JSON.stringify(checklist),
            moderationReason,
            eventNotes,
            JSON.stringify(moderationEventDelivery)
          ]
        );
        if (sourcedCandidateDispensation) {
          await db.query(
            `INSERT INTO property_moderation_events (
              property_id,
              actor_id,
              action,
              status_from,
              status_to,
              checklist,
              reason,
              notes,
              delivery
            ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::jsonb)`,
            [
              listing.id,
              actorId,
              'found_online_approval_used',
              current.status,
              nextStatus,
              JSON.stringify(checklist),
              moderationReason,
              'Staff/admin confirmed location and overrode non-location checks for this found-online approval.',
              JSON.stringify(sourcedCandidateDispensation)
            ]
          );
        }
        if (humanIntegrityOverride) {
          await db.query(
            `INSERT INTO property_moderation_events (
              property_id,
              actor_id,
              action,
              status_from,
              status_to,
              checklist,
              reason,
              notes,
              delivery
            ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::jsonb)`,
            [
              listing.id,
              actorId,
              'human_integrity_override_approved',
              current.status,
              nextStatus,
              JSON.stringify(checklist),
              moderationReason,
              HUMAN_INTEGRITY_OVERRIDE_NOTE,
              JSON.stringify(humanIntegrityOverride)
            ]
          );
        }
        if (videoCaptionDecision?.override || videoCaptionDecision?.cleared_by_edit) {
          await db.query(
            `INSERT INTO property_moderation_events (
              property_id,
              actor_id,
              action,
              status_from,
              status_to,
              checklist,
              reason,
              notes,
              delivery
            ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::jsonb)`,
            [
              listing.id,
              actorId,
              videoCaptionDecision.override ? 'video_caption_ocr_override' : 'video_caption_ocr_listing_matched',
              current.status,
              nextStatus,
              JSON.stringify(checklist),
              videoCaptionDecision.override?.reason || moderationReason,
              videoCaptionDecision.override
                ? 'Moderator approved despite the video text, with a written reason.'
                : 'Moderator edited the listing so it matches the video text.',
              JSON.stringify({
                override: videoCaptionDecision.override || null,
                conflicts: videoCaptionDecision.conflicts || [],
                caption_conflicts: videoCaptionDecision.caption_conflicts || []
              })
            ]
          );
        }
        if (humanApprovalOverride) {
          await db.query(
            `INSERT INTO property_moderation_events (
              property_id,
              actor_id,
              action,
              status_from,
              status_to,
              checklist,
              reason,
              notes,
              delivery
            ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::jsonb)`,
            [
              listing.id,
              actorId,
              'human_approval_override_approved',
              current.status,
              nextStatus,
              JSON.stringify(checklist),
              moderationReason,
              HUMAN_INTEGRITY_OVERRIDE_NOTE,
              JSON.stringify(humanApprovalOverride)
            ]
          );
        }

        if (pendingAgentOverrideUsed) {
          await db.query(
            `INSERT INTO property_moderation_events (
              property_id,
              actor_id,
              action,
              status_from,
              status_to,
              checklist,
              reason,
              notes,
              delivery
            ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::jsonb)`,
            [
              listing.id,
              actorId,
              PENDING_AGENT_OVERRIDE_ACTION,
              current.status,
              nextStatus,
              JSON.stringify(checklist),
              pendingAgentOverrideUsed.reason,
              pendingAgentOverrideUsed.reason,
              JSON.stringify(pendingAgentOverrideUsed)
            ]
          );
        }
      } catch (error) {
        logger.error('Deferred fast moderation audit failed', {
          property_id: listing.id,
          status: nextStatus,
          message: error.message
        });
        approvalWarnings.push('Moderation history event could not be written, but the listing status was updated.');
      }

      if (actorRole === 'moderator') {
        await db.query(
          `INSERT INTO staff_activity_logs (staff_user_id, action, target_type, target_id, metadata)
           VALUES ($1,$2,$3,$4,$5::jsonb)`,
          [
            reviewerUserId,
            nextStatus === 'approved' ? 'staff_listing_approved' : (nextStatus === 'rejected' ? 'staff_listing_rejected' : 'staff_listing_returned_pending'),
            'property',
            listing.id,
            JSON.stringify({
              status_from: current.status,
              status_to: nextStatus,
              title: listing.title || null,
              reason: moderationReason || null,
              structured_rejection_reasons: structuredRejectionReasons,
              human_integrity_override: humanIntegrityOverride || null,
              human_approval_override: humanApprovalOverride || null,
              human_location_confirmation: humanLocationConfirmationExtraFields || null,
              identity_verified: !!identityVerificationExtraFields,
              lister_notified: !!(notification.email?.sent || notification.whatsapp?.sent)
            })
          ]
        ).catch(() => {});
      }
    };

    const buildStatusResponse = (alertMatching = null) => ({
      ok: true,
      data: {
        ...listing,
        moderation_reason: moderationReason || listing?.extra_fields?.moderation_reason || null,
        lister_notified: !!(notification.email?.sent || notification.whatsapp?.sent),
        notification,
        alert_matching: alertMatching,
        warnings: approvalWarnings,
        automated_review: automatedReview || undefined,
        integrity_override: humanIntegrityOverride || undefined,
        human_approval_override: humanApprovalOverride || undefined,
        human_location_confirmation: humanLocationConfirmationExtraFields || undefined
      }
    });

    const deliverDeferredDecisionWork = async () => {
      const followStarted = Date.now();
      const followSteps = [];
      let followLast = followStarted;
      const markFollow = (step) => {
        const now = Date.now();
        followSteps.push({ step, ms: now - followLast });
        followLast = now;
      };
      try {
        try {
          if (nextStatus === 'approved') {
            listing.primary_image_url = await getPrimaryImageUrlForProperty(listing.id);
            markFollow('primary_image');
          }
          // 14 Dec 2026: a pending listing was set to pending from the staff
          // desk twice, and its agent got "makaug listing update: Pending
          // Review" both times. A status that has not changed is not news to
          // the lister; a rejection with a new reason is.
          const sent = ownerStatusUnchanged({ current: beforeDecision, nextStatus, reason: moderationReason })
            ? { sent: false, reason: 'status_unchanged', email: { sent: false, reason: 'status_unchanged' }, whatsapp: { sent: false, reason: 'status_unchanged' } }
            : await sendOwnerListingStatusNotifications({
              listing: {
                ...notificationListing,
                primary_image_url: listing.primary_image_url || ''
              },
              status: nextStatus,
              reason: moderationReason
            });
          notification = manualNotificationOnly ? { ...sent, manual: manualNotification } : sent;
          if (notification.email?.sent || notification.whatsapp?.sent) {
            await db.query(
              'UPDATE properties SET last_moderation_notification_at = NOW() WHERE id = $1',
              [listing.id]
            );
          }
        } catch (error) {
          logger.error('Deferred owner listing notification failed', {
            property_id: listing.id,
            status: nextStatus,
            message: error.message
          });
          notification = {
            sent: false,
            reason: 'notification_failed',
            error: error.message || 'send_failed',
            deferred: true
          };
        }
        markFollow('owner_notification');
        if (nextStatus === 'rejected' && current.status !== 'rejected') {
          // Arthur hears about every rejection a staff member makes. His own
          // decisions from the admin dashboard need no alert back to him.
          const rejectedByAdmin = ['admin', 'super_admin'].includes(actorRole) || req.adminAuth?.type === 'api_key';
          // An ad we found online is ours to keep or drop: its lister never
          // listed with makaug and is never messaged, so a moderator clearing
          // junk from that queue is housekeeping, not news. Six weighing-scale
          // and no-area ads pinged Arthur one by one on 9 Nov 2026 the first
          // morning a moderator account worked the queue.
          const foundOnlineAd = isFoundOnlineListing({ ...current, ...listing });
          if (!rejectedByAdmin && !foundOnlineAd) {
            try {
              const desk = require('../services/leadDeskService');
              await desk.alertTeamListingRejected(db, {
                listing: { ...current, ...listing },
                reason: moderationReason,
                actorLabel: moderationActorLabel(req.userAuth || {}),
                listerNotified: !!(notification.whatsapp?.sent || notification.email?.sent)
              });
            } catch (error) {
              logger.warn('Rejection alert to the team failed', { property_id: listing.id, message: error.message });
            }
            markFollow('team_rejection_alert');
          }
        }
        await writeModerationAuditEvents();
        markFollow('moderation_audit');
        if (nextStatus === 'approved' && current.status !== 'approved') {
          await matchListingToSavedSearches(db, { ...current, ...listing });
          markFollow('saved_search');
        }
        notifyIndexNowOnStatusChange(current, listing, nextStatus);
        markFollow('indexnow');
      } finally {
        logger.info('Listing decision follow-up timing', {
          property_id: listing.id,
          inquiry_reference: listing.inquiry_reference || null,
          status: nextStatus,
          fast_admin_render: fastAdminRender,
          total_ms: Date.now() - followStarted,
          steps: followSteps
        });
      }
    };

    const cacheReason = `listing_status_${current.status || 'unknown'}_to_${nextStatus}`;
    const statusChanged = String(current.status || '') !== String(nextStatus || '');
    const wasLive = isPublicLivePropertyStatus(current.status);
    const willBeLive = isPublicLivePropertyStatus(nextStatus);
    // A hold note or description edit on a pending listing is pending-to-pending:
    // the public inventory did not change. Clearing those caches here used to
    // start a recount stampede that emptied the pool while Fisher was reviewing
    // (30 Nov 2026, 08:08 UK).
    if (statusChanged) {
      clearModerationDecisionCaches(cacheReason);
      invalidatePublicInventoryMetricsCache(cacheReason);
    } else if (wasLive && willBeLive) {
      clearPublicPropertiesCache(cacheReason);
    }
    decisionTiming.mark('caches_cleared');
    runPublicInventoryFollowup(
      deliverDeferredDecisionWork,
      'Deferred listing decision follow-up failed',
      { property_id: listing.id, status: nextStatus }
    );
    const fastAlertMatching = nextStatus === 'approved' && current.status !== 'approved'
      ? { deferred: true, reason: 'decision_committed' }
      : null;
    decisionTiming.mark('response');
    return res.json(buildStatusResponse(fastAlertMatching));
  } catch (error) {
    logger.error('Listing status update failed', {
      property_id: req.params.id,
      status: req.body?.status,
      message: error.message
    });
    const invalidTimestamp = error.code === 'INVALID_LISTING_TIMESTAMP';
    return res.status(error.status || error.statusCode || 500).json({
      ok: false,
      error: invalidTimestamp ? error.message : 'Status update failed',
      details: error.details || [error.message || 'Unknown server error'],
      ...(invalidTimestamp ? { invalid_field: error.field } : {})
    });
  }
});

module.exports = router;
module.exports.clearPublicPropertiesCache = clearPublicPropertiesCache;
module.exports.__publicPropertiesBuilds = publicPropertiesBuilds;
module.exports.mainPublicOpportunityCountQueries = mainPublicOpportunityCountQueries;
module.exports.publicCategoryOpportunityQuery = publicCategoryOpportunityQuery;
// The public search exactly as GET /api/properties/search answers an anonymous
// visitor (approved, public media, the 180-day found-online rule). Used by Emma.
module.exports.searchPublicListings = (query = {}) => captureListPage({ ...query, public_only: 'true', status: 'approved', card_fields: 'true' });
// One listing exactly as GET /api/properties/:id answers an anonymous visitor
// (live status, not a launch seed, public media), or null. Used by Emma.
module.exports.publicListingDetail = async (id) => {
  if (!PROPERTY_UUID_PATTERN.test(String(id || '').trim())) return null;
  const loaded = await loadPropertyWithImages(String(id).trim());
  if (!loaded) return null;
  const { property, images } = loaded;
  if (!isPublicLivePropertyStatus(property.status) || isLaunchSeedListing(property)) return null;
  if (!summariseListingMedia(images, property.extra_fields || {}).ok) return null;
  return publicPropertyRow(property, images, { privileged: false });
};
module.exports._test = {
  applyStatusListingPatchBeforeModeration,
  ownerStatusUnchanged,
  isDefaultStatusNoteReason,
  addCanonicalLocationSearchFilter,
  approximatePublicPagination,
  compactPublicCardRow,
  loadPublicLocationSuggestionCounts,
  parseCanonicalLocationKeys,
  publicLocationMatchForRow,
  publicPropertyRow,
  publicPropertyTypeLabel,
  publicPropertiesCacheKey,
  sendPublicPropertySearchUnavailable,
  isTwimgHostedUrl,
  isSourcedInventoryCandidateRecord,
  sourcedCandidateRecordHasApprovalLocation,
  sourcedInventoryApprovalPolicy,
  buildThirdPartyPublicSummary,
  createDecisionTiming
};
