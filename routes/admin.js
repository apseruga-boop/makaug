const { parseSocialLinksPatch, mergeAgentSocialFields } = require('../utils/agentSocialLinks');
const agentIdentityStorage = require('../services/agentIdentityStorageService');
const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const db = require('../config/database');
const logger = require('../config/logger');
const { requireAdminApiKey, requireStaffOrAdminAccess, loadActiveUserFromToken } = require('../middleware/auth');
const { isStaffSharedKingTool, isCallerAgentsTool } = require('../utils/staffSharedKingTools');
const { isIdentityDocumentPath, isKingRequest, KING_ONLY_ID_ERROR, scrubIdentityForNonKing, refuseNonKing } = require('../utils/identityPrivacy');
const { registerOutreachTrackerRoutes } = require('./outreachTracker');
const { registerStaffPerformanceRoutes } = require('./staffPerformance');
const { registerCallingRoutes } = require('./calling');
const { registerKingDeskRoutes } = require('./kingDesk');
const { registerStaffDeskRoutes, ownPersonOnly } = require('./staffDesk');
const { grantVerifiedTickIfComplete } = require('../services/agentVerifiedTickService');
const { hideFoundOnlineDuplicatesForPhones } = require('../services/socialSourceBlocklistService');
const { registerAgentManagerRoutes, HAS_ID_DOCUMENT_SQL: AGENT_HAS_ID_DOCUMENT_SQL } = require('./adminAgentManager');
const { asArray, cleanText, toNullableInt, toNullableFloat, isValidEmail, isValidPhone } = require('../middleware/validation');
const {
  evaluatePendingAgentApproval,
  loadLinkedAgentStatus,
  pendingAgentOverrideRequest
} = require('../utils/listingApprovalAgentGuard');
const { parsePagination, toPagination } = require('../utils/pagination');
const { listingDirectLookup, listingDirectLookupClause, propertyListingSearchClause } = require('../utils/listingReferenceSearch');
const { priceEvidenceNote, resolveStaffPriceChoice, staffPriceExtraPatch } = require('../utils/staffPriceChoice');
const { appendModerationNote, moderationActorLabel } = require('../utils/moderationNotes');
const { patchAsksForShortStay, movePropertyToShortStay } = require('../services/moderationMoveToShortStay');
const { listingPriceQuality } = require('../utils/listingPriceQuality');
const { DISTRICTS: UGANDA_DISTRICTS, LISTING_TYPES, listingTypeMatchSql } = require('../utils/constants');
const {
  normalizeReviewLocationHierarchy,
  districtForKnownArea,
  districtForKnownLocationText
} = require('../utils/ugandaLocationHierarchy');
const { canonicalLocationByKey, canonicalizeUgandaLocation, PROVINCES: SOUTH_AFRICA_PROVINCES = [] } = require('../utils/locationRegistry');
const { pinFollowsPlace } = require('../services/listingCoordinateRepairService');
const { wordsFollowPlace } = require('../utils/wordsFollowPlace');
const { rowIsFoundOnline } = require('../utils/reviewQueueSplit');
const { normalizeEmail, normalizeUgPhone } = require('../utils/adminOtpOverride');
const { tenantFor } = require('../packages/shared-country-core');
const {
  normalizeCommercialTransactionType,
  normalizeCommercialPropertyType,
} = require('../utils/commercialClassification');
const { createListingSubmitToken } = require('../utils/listingSubmitOtp');
const { publicLivePropertyStatusSql } = require('../utils/publicInventoryStatus');
const { socialSweepPublishedAfter } = require('../utils/socialSweepWindow');
const {
  landTitleAvailabilityLabel,
  normalizeLandTitleAvailability
} = require('../utils/landTitleAvailability');
const { sourceQualitySuppressedSql } = require('../utils/sourceContentQuality');
const {
  buildUgNlisLandVerificationPack,
  sanitizeUgNlisLandVerificationFields
} = require('../services/ugnlisLandVerificationService');
const { processPendingCampaignQueue, refreshCampaignStatus } = require('../services/whatsappCampaignService');
const { generateCampaignCopy, suggestWhatsappAssistantReply } = require('../services/aiService');
const { sendWhatsAppText } = require('../services/whatsappNotificationService');
const {
  buildAutomatedListingReview,
  createOwnerEditToken,
  getOwnerPreviewUrl,
  hashOwnerEditToken,
  normalizeReviewChecklist,
  ownerEditTokenExpiry
} = require('../services/listingModerationService');
const {
  loadHarvestSummary,
  recordHarvestImportResult,
} = require('../services/propertyHarvestMonitoringService');
const {
  KING_HARVEST_ROUTE_CONTRACT_MARKER,
  listHarvestCreators,
  loadNextHarvestCreator,
  markHarvestCreatorChecked,
} = require('../services/propertyHarvestCreatorRotationService');
const {
  getCachedExternalDuplicateScan,
  scanAndCacheExternalDuplicates
} = require('../services/externalDuplicateScanService');
const {
  WHATSAPP_CONVERSATION_AI_MODES,
  WHATSAPP_CONVERSATION_CATEGORIES,
  WHATSAPP_CONVERSATION_PRIORITIES,
  WHATSAPP_CONVERSATION_STATUSES,
  buildManualWhatsAppUrl,
  normalizeConversationAiMode,
  normalizeConversationCategory,
  normalizeConversationPhone,
  normalizeConversationPriority,
  normalizeConversationStatus,
  updateWhatsappConversationControl,
  mapIntentToConversationCategory,
  syncWhatsappConversationState
} = require('../services/whatsappConversationService');
const {
  getWhatsappDeliveryMode,
  getWhatsappWebBridgeStatus,
  isWhatsappWebBridgeEnabled,
  queueWhatsappWebBridgeMessage
} = require('../services/whatsappWebBridgeService');
const { buildWhatsappPropertyCard } = require('../services/whatsappPropertyCardService');
const {
  RECOVERY_MARKER,
  buildBacklogRecoveryProposal,
  recountBacklog,
  recordBuckets,
} = require('../services/backlogRecoveryService');
const { evaluateHostedWhatsappBridgeReadiness } = require('../services/whatsappBridgeReadiness');
const {
  emailProviderConfigured: emailProviderConfiguredByService,
  emailProviderDiagnostic,
  getDefaultEmailFrom,
  getSupportEmail,
  getSupportWhatsappUrl,
  lookupResendDomainRecords,
  sendBrokerApprovalEmail,
  sendBrokerInvitationEmail,
  sendSupportEmail
} = require('../services/emailService');
const {
  buildAdvertisingQuoteBreakdown,
  estimateAdvertisingQuote,
  findAdvertisingPackage,
  findAdvertisingPlacement,
  getAdvertisingPlacements,
  getAdvertisingPackages,
  getAdvertisingRateCard,
  mergePlacementWithCatalog,
  mergePlacementRowsWithCatalog,
  summarizeAdvertisingPackageKeys
} = require('../services/advertisingCatalogService');
const leadDesk = require('../services/leadDeskService');
const leadReferral = require('../services/leadReferralService');
const leadHandoff = require('../services/leadHandoffService');
const agentHowToPost = require('../services/agentHowToPostBroadcastService');
const agentBrief = require('../services/agentBriefBroadcastService');
const { agentGreetingName, setCachedGreetingName } = require('../services/agentNameService');
const revenue = require('../services/revenueService');
const billingOps = require('../services/billingOpsService');
const payLinks = require('../services/payLinkService');
const aiCeo = require('../services/aiCeoControlService');
const revolutMerchant = require('../services/revolutMerchantService');
const { addLeadActivity, buildLeadListFilters, createLead, deleteLead, restoreLead, CLOSED_LEAD_STATUSES, LEAD_STATUSES, OPEN_LEAD_STATUS_SQL, normalizeLeadStatus } = require('../services/leadService');
const { getAlertSummary, matchListingToSavedSearches } = require('../services/alertSchedulerService');
const { MONETIZATION_SPINE_MARKER, markInvoicePaidManually, paymentProviderConfigured } = require('../services/paymentProviderService');
const { logNotification, notificationStatusFromDelivery } = require('../services/notificationLogService');
const { logEmailEvent } = require('../services/emailLogService');
const { logWhatsAppMessage } = require('../services/whatsappMessageLogService');
const { prepareMediaUrlForStorage, prepareUploadObjectForStorage, uploadBufferToS3, storeRemoteImageUrl } = require('../services/cloudMediaStorageService');

/**
 * Hosts whose images we will copy onto makaug storage.
 *
 * A listing photo has to be served by us: approval refuses anything that is
 * not "uploaded to MakaUg", and a picture hosted on somebody else's server
 * disappears from a live listing the day they clear it. prepareMediaUrlForStorage
 * only ever re-hosted data: URLs, so a photo attached by URL was stored as that
 * URL and stayed unapprovable for ever — which is what happened to Migadde
 * Hakim's plot on 8 Oct 2026 after its photos were recovered from the chat.
 *
 * Deliberately a short allow-list and not "any https URL": this makes the
 * server fetch what it is given, so it may only be pointed at our own WhatsApp
 * media bridge.
 */
const ADMIN_IMAGE_REHOST_HOSTS = String(process.env.ADMIN_IMAGE_REHOST_HOSTS || 'makaug-waha-bridge.onrender.com')
  .split(',').map((host) => host.trim().toLowerCase()).filter(Boolean);
const {
  PUBLIC_INVENTORY_METRICS_MARKER,
  invalidatePublicInventoryMetricsCache,
  loadPublicOpportunitySummary,
  normalizePublicOpportunitySummary,
  publicVisibleInventoryWhere
} = require('../services/publicInventoryMetricsService');
const {
  buildListingIdentityDocumentPayload
} = require('../services/listingIdentityDocumentService');
const {
  approveOutlookEmailAction,
  getOutlookAgentStatus,
  listOutlookEmailActions,
  queueOutlookReplyDraft,
  rejectOutlookEmailAction,
  sendApprovedOutlookEmailAction,
  syncOutlookInbox
} = require('../services/outlookAiEmailAgentService');
const { buildListingReference } = require('../services/listingReferenceService');
const { hideReportedProperty } = require('../services/reportListingModerationService');
const { propertyPriceMetadata } = require('../utils/propertyPriceCurrency');
const { listingDataIntegrityReport } = require('../utils/listingDataIntegrity');
const { FAILED_WHATSAPP_SQL, listWhatsappActivity, whatsappActivityFreshness } = require('../services/whatsappActivityService');
const { normalizeStaffSourcePostDate, staffSourcePostDateExtra } = require('../utils/sourcePostDate');
const { listingPhotoOrVideoCheck, NO_PHOTO_OR_VIDEO_MESSAGE } = require('../utils/realListingPhoto');
const { harvestAutomationEnabled } = require('../utils/harvestFeatureFlags');
const {
  LISTING_EXTRA_TIMESTAMP_FIELDS,
  isListingTimestampField,
  normalizeListingTimestampFields
} = require('../utils/listingTimestamp');
const SOURCED_INVENTORY_CANDIDATE_SOURCE = 'sourced_inventory_candidate_v1';
const {
  BAKAIMA_BATCH_ID,
  seedBakaimaAuthorisedListings
} = require('../services/bakaimaSourcedListingsService');
const {
  CARNELIAN_BATCH_ID,
  seedCarnelianAuthorisedListings
} = require('../services/carnelianSourcedListingsService');
const {
  FOUND_ONLINE_SOURCE_POST_IMPORT_BATCH_ID,
  SOCIAL_SEARCH_BATCH_ID,
  queueFoundOnlineSourcePostListings,
  seedSocialSearchAuthorisedListings
} = require('../services/socialSearchSourcedListingsService');
const {
  PROPERTY_SOURCE_REGISTRY_BATCH_ID,
  listPropertySourceRegistry,
  seedPropertySourceRegistry,
  summarizePropertySourceRegistry
} = require('../services/propertySourceRegistryService');
const {
  SOCIAL_PLATFORM_POST_DISCOVERY_BATCH_ID,
  importExactSocialSourcePosts,
  importTikTokExactVideoPosts,
  runSocialPlatformPostSweep
} = require('../services/socialPlatformPostDiscoveryService');
const {
  getXSourceDripStatus,
  pauseXSourceDrip,
  runXSourceDripOnce,
  startXSourceDrip,
  updateXSourceDripConfig
} = require('../services/xSourceDripService');
const {
  getYouTubeSourceDripStatus,
  pauseYouTubeSourceDrip,
  runYouTubeSourceDripOnce,
  startYouTubeSourceDrip,
  updateYouTubeSourceDripConfig
} = require('../services/youtubeSourceDripService');
const {
  FEATURED_ROTATION_MARKER,
  loadFeaturedRotationStatus,
  runFeaturedRotation
} = require('../services/featuredRotationService');
const {
  auditMarketplaceRelevance,
  getMarketplaceDripStatus,
  importMarketplaceSourceCandidates,
  pauseMarketplaceDrip,
  runMarketplaceDripOnce,
  seedMarketplaceSourceRegistry,
  startMarketplaceDrip,
  updateMarketplaceDripConfig
} = require('../services/marketplaceNationalDripService');
const {
  runTikTokAutopublishAgent
} = require('../services/tiktokAutopublishAgentService');
const { getProviderMeta } = require('../services/llmProvider');
const { translationProviderStatus } = require('../services/translationProviderService');
const { DEFAULT_SEARCH_RADIUS_MILES, DEFAULT_SEARCH_RADIUS_KM } = require('../services/locationSearchService');
const { isPointInUganda } = require('../services/locationSearchService');
const {
  retryEmailLog,
  retryNotification,
  retryWhatsAppLog
} = require('../services/notificationRetryService');
const {
  normalizeObjectKey,
  storageEnvConfigured,
  uploadBufferToS3: uploadBackupBufferToS3
} = require('../services/s3ObjectStorageService');

const agentWeeklyReports = require('../services/agentWeeklyReportService');
const agentReportCards = require('../services/agentReportCardService');
const agentReportVideos = require('../services/agentReportVideoService');
const agentWelcome = require('../services/agentWelcomeService');
const agentGoodbye = require('../services/agentGoodbyeService');
const agentRemovalRequests = require('../services/agentRemovalRequestService');

const { DUPLICATE_CANDIDATES_SQL, classifyDuplicates, duplicateCandidateParams } = require('../utils/duplicateEvidence');
const router = express.Router();
const STAFF_NEVER_REMOVE_RE = /^\/agents\/[^/]+\/remove(-preview)?$/;
const STAFF_NEVER_REMOVE_ERROR = 'Only Arthur can remove an agent. Use "Ask Arthur to remove" and give the reason.';

// Staff may use a named set of King tools (Accounts people list is already
// on /api/staff; Outreach, Agents, Public, and Live & Featured are shared
// here). Lead-outreach email/WhatsApp sends, billing, and other King-only
// routes stay behind requireAdminApiKey.
router.use((req, res, next) => {
  if (isStaffSharedKingTool(req.path, req.method)) {
    // A 'caller' login (Ronald) only gets the calling screen of the shared tools.
    return requireStaffOrAdminAccess(req, res, (err) => {
      if (err) return next(err);
      const scope = req.staffAuth && req.userAuth && req.userAuth.profile_data && req.userAuth.profile_data.staff_scope;
      if (scope === 'caller' && !/^\/(calling|desk)(\/|$)/.test(req.path) && !isCallerAgentsTool(req.path, req.method)) return res.status(403).json({ ok: false, error: 'Your login is for the calling screen only.' });
      // People's IDs are King's (Arthur, 19 Dec 2026): what a shared tool sends
      // a staff login never carries an ID number or an ID document.
      return scrubIdentityForNonKing(req, res, next);
    });
  }
  // An ID document, ID file or ID file's details: King only. A staff login gets
  // 403 and why, not the 401 that would sign the staff dashboard out.
  if (isIdentityDocumentPath(req.path) && req.get('x-api-key') !== process.env.ADMIN_API_KEY) {
    return Promise.resolve(loadActiveUserFromToken(req)).catch(() => null).then((user) => {
      if (user && String(user.role || '').toLowerCase() === 'moderator') return res.status(403).json({ ok: false, error: KING_ONLY_ID_ERROR, king_only: true });
      return requireAdminApiKey(req, res, next);
    }).catch(next);
  }
  // Staff never remove an agent (Arthur, 15 Dec 2026): a staff login gets 403
  // and what to do instead, not the 401 that would sign them out. King is unchanged.
  if (STAFF_NEVER_REMOVE_RE.test(req.path) && req.get('x-api-key') !== process.env.ADMIN_API_KEY) {
    return Promise.resolve(loadActiveUserFromToken(req)).catch(() => null).then((user) => {
      if (user && String(user.role || '').toLowerCase() === 'moderator') return res.status(403).json({ ok: false, error: STAFF_NEVER_REMOVE_ERROR });
      return requireAdminApiKey(req, res, next);
    }).catch(next);
  }
  return requireAdminApiKey(req, res, next);
});

router.get('/social-source-blocks/dream-home-real-estate', async (_req, res, next) => {
  try {
    const [auditResult, blockResult, remainingResult] = await Promise.all([
      db.query(
        `SELECT purge_key, source_key, reason, deleted_property_count, deleted_agent_count,
                status_counts, deleted_property_ids, verified_remaining_property_count, created_at
         FROM social_source_purge_audits
         WHERE purge_key = 'dream-home-v8-20260909'
         LIMIT 1`
      ),
      db.query(
        `SELECT platform, match_type, match_value, source_key, reason, created_at, updated_at
         FROM blocked_social_sources
         WHERE source_key = 'dream-home-real-estate'
         ORDER BY platform, match_type, match_value`
      ),
      db.query(
        `SELECT COUNT(*)::int AS count
         FROM properties p
         WHERE (
             LOWER(COALESCE(p.source, '')) IN ('found_online_property_source_v1','sourced_inventory_candidate')
             OR LOWER(COALESCE(p.listed_via, '')) = 'found_online'
           )
           AND (
             LOWER(COALESCE(p.extra_fields->>'source_registry_key', '')) IN ('dream-home-real-estate','ucfvusmhrd9iinxi3jgl6qga','williolevis')
             OR LOWER(COALESCE(p.extra_fields::text, '')) LIKE '%ucfvusmhrd9iinxi3jgl6qga%'
             OR LOWER(COALESCE(p.extra_fields::text, '')) LIKE '%@williolevis%'
             OR REGEXP_REPLACE(COALESCE(p.lister_phone, ''), '[^0-9]', '', 'g') IN ('256732639346','256750719382','256750819382','256777647991')
           )`
      ),
    ]);
    return res.json({
      ok: true,
      source_key: 'dream-home-real-estate',
      audit: auditResult.rows[0] || null,
      permanent_blocks: blockResult.rows,
      permanent_block_count: blockResult.rows.length,
      remaining_property_count: Number(remainingResult.rows[0]?.count || 0),
    });
  } catch (error) {
    if (error?.code === '42P01') {
      return res.status(503).json({ ok: false, error: 'Apply migration 125_block_and_purge_dream_home_v8.sql first.' });
    }
    return next(error);
  }
});

router.get('/harvest/summary', async (req, res, next) => {
  try {
    const data = await loadHarvestSummary(db, { days: req.query.days });
    return res.json({ ok: true, data });
  } catch (error) {
    if (error?.code === '42P01') {
      return res.status(503).json({ ok: false, error: 'Apply migration 112_always_on_property_harvest.sql before opening Harvest monitoring.' });
    }
    return next(error);
  }
});

router.get('/harvest/coverage', async (req, res, next) => {
  try {
    const data = await loadHarvestSummary(db, { days: req.query.days });
    return res.json({
      ok: true,
      data: {
        ...data,
        marker: KING_HARVEST_ROUTE_CONTRACT_MARKER,
        review_only: true,
      },
    });
  } catch (error) {
    if (error?.code === '42P01') {
      return res.status(503).json({ ok: false, error: 'Apply migration 112_always_on_property_harvest.sql before opening Harvest monitoring.' });
    }
    return next(error);
  }
});

router.get('/harvest/creators', async (req, res, next) => {
  try {
    const data = await listHarvestCreators(db, {
      platform: req.query.platform,
      limit: req.query.limit,
    });
    return res.json({ ok: true, data });
  } catch (error) {
    return next(error);
  }
});

async function sendAdminNextHarvestCreator(req, res, next) {
  try {
    const data = await loadNextHarvestCreator(db, { platform: req.query.platform });
    return res.json({ ok: true, data });
  } catch (error) {
    return next(error);
  }
}

router.get('/harvest/creators/next', sendAdminNextHarvestCreator);
router.get('/harvest/next-creator', sendAdminNextHarvestCreator);

router.post('/harvest/creators/:sourceKey/checked', async (req, res, next) => {
  try {
    const creator = await markHarvestCreatorChecked(db, {
      platform: req.body?.platform,
      sourceKey: req.params.sourceKey,
    });
    if (!creator) return res.status(404).json({ ok: false, error: 'Tracked creator not found' });
    return res.json({
      ok: true,
      data: {
        ...creator,
        marker: KING_HARVEST_ROUTE_CONTRACT_MARKER,
        review_only: true,
      },
    });
  } catch (error) {
    return next(error);
  }
});

const ACTIVE_COUNTRY_CODE = String(process.env.COUNTRY_CODE || 'UG').trim().toUpperCase();
const IS_SOUTH_AFRICA = ACTIVE_COUNTRY_CODE === 'ZA';
const ACTIVE_TENANT = tenantFor(ACTIVE_COUNTRY_CODE);
const ACTIVE_BRAND = ACTIVE_TENANT.publicName || ACTIVE_TENANT.brandName;
const DISTRICTS = IS_SOUTH_AFRICA ? SOUTH_AFRICA_PROVINCES : UGANDA_DISTRICTS;
const FIELD_AGENT_DEFAULT_PAYOUT_UGX = 5000;
const ACTIVE_FIELD_AGENT_DEFAULT_PAYOUT = IS_SOUTH_AFRICA ? 0 : FIELD_AGENT_DEFAULT_PAYOUT_UGX;
const FIELD_AGENT_PAYOUT_DAY = 'Friday';
const FIELD_AGENT_ID_START = 7300;
const FIELD_AGENT_UPLOAD_MAX_BYTES = 2 * 1024 * 1024;
const FIELD_AGENT_DIRECTORY_LIMIT = 10000;
const ADMIN_LISTING_IMAGE_MAX_BYTES = 6 * 1024 * 1024;
const ADMIN_LISTING_IMAGE_MAX_COUNT = 20;
const ADMIN_LISTING_VIDEO_MAX_BYTES = 8 * 1024 * 1024;
const ADMIN_LISTING_VIDEO_MAX_COUNT = 8;
const DIRECT_AGENT_PROFILE_MARKER = '[DIRECT_AGENT_AUTHORISED]';
const REVIEWED_PRIVATE_ID_PROFILE_MARKER = '[STAFF_REVIEWED_PRIVATE_ID_PROFILE]';
const LAUNCH_TEST_LISTING_MARKERS = ['SOFT LAUNCH TEST - DELETE', 'QA TEST - DELETE'];
const LAUNCH_TEST_DUMMY_TITLES = ['sdgsdgd', 'sgsgsgsgs'];
const PUBLIC_SITE_URL = String(process.env.PUBLIC_BASE_URL || process.env.APP_BASE_URL || ACTIVE_TENANT.domain).replace(/\/+$/, '');
let propertySourceRegistrySeedJob = null;
const LEAD_PROPERTY_MATCH_LIMIT = 10;
const ADMIN_PENDING_REVIEW_STATUSES = [
  'pending',
  'pending_review',
  'test_pending_review',
  'pending_review_hidden',
  'draft',
  'submitted',
  'resubmitted',
  'in_review',
  'under_review',
  'needs_review',
  'awaiting_review',
  'queued',
  'source_review',
  'source_review_required',
  'pending_king_source_review',
  'king_review'
];
const ADMIN_FINAL_REVIEW_STATUSES = [
  'approved',
  'live',
  'published',
  'sold',
  'hidden',
  'deleted',
  'rejected',
  'declined',
  'fraud',
  'archived',
  'off_market',
  'paused',
  'inactive',
  'expired',
  'removed',
  'unavailable',
  'duplicate',
  'actioned'
];
function adminSqlList(values = []) {
  return values.map((value) => `'${String(value).replace(/'/g, "''")}'`).join(', ');
}

function adminColumn(alias, column) {
  return alias ? `${alias}.${column}` : column;
}

function adminLowerColumn(alias, column) {
  return `LOWER(COALESCE(${adminColumn(alias, column)}, ''))`;
}

function adminPendingReviewWhere(alias = 'p') {
  const statusExpr = adminLowerColumn(alias, 'status');
  const stageExpr = adminLowerColumn(alias, 'moderation_stage');
  const rawStatusExpr = `COALESCE(${adminColumn(alias, 'status')}, '')`;
  const pending = adminSqlList(ADMIN_PENDING_REVIEW_STATUSES);
  return `(
    ${statusExpr} IN (${pending})
    OR (
      ${rawStatusExpr} = ''
      AND ${stageExpr} IN (${pending})
    )
  )`;
}

function adminPendingReviewFastWhere(alias = 'p') {
  const status = adminColumn(alias, 'status');
  const stage = adminColumn(alias, 'moderation_stage');
  const pending = adminSqlList(ADMIN_PENDING_REVIEW_STATUSES);
  return `(
    COALESCE(${status}, '') IN (${pending})
    OR (
      COALESCE(${status}, '') = ''
      AND COALESCE(${stage}, '') IN (${pending})
    )
  )`;
}

function adminSourceQualitySuppressedFlagSql(alias = 'p') {
  const extra = adminColumn(alias, 'extra_fields');
  return `(
    COALESCE(${extra}->'source_quality_review'->>'suppressed', '') ~* '^(true|1|yes)$'
    OR COALESCE(${extra}->>'source_quality_suppressed', '') ~* '^(true|1|yes)$'
  )`;
}

function adminActiveReviewQueueWhere(alias = 'p') {
  return `(
    ${adminPendingReviewWhere(alias)}
    AND NOT ${adminSourceQualitySuppressedFlagSql(alias)}
  )`;
}

function adminLaunchTestListingFastCondition(alias = 'p') {
  const col = (column) => adminColumn(alias, column);
  return `(
    COALESCE(${col('source')}, '') ~* '(qa|test|demo|soft_launch|launch_proof)'
    OR COALESCE(${col('listed_via')}, '') ~* '(qa|test|demo|soft_launch|launch_proof)'
    OR COALESCE(${col('lister_email')}, '') ~* '(makaug\\.invalid|test@|qa@|dummy|sample)'
    OR COALESCE(${col('inquiry_reference')}, '') ~* '^(SLT|QA|TEST|DUMMY|SAMPLE)-'
    OR COALESCE(${col('extra_fields')}->>'is_test', '') ~* '^(true|1|yes)$'
    OR COALESCE(${col('extra_fields')}->>'qa_test_delete', '') ~* '^(true|1|yes)$'
    OR COALESCE(${col('extra_fields')}->>'soft_launch_test', '') ~* '^(true|1|yes)$'
    OR COALESCE(${col('extra_fields')}->>'launch_proof', '') ~* '^(true|1|yes)$'
    OR COALESCE(${col('extra_fields')}->>'non_public_test', '') ~* '^(true|1|yes)$'
  )`;
}

function adminDefaultReviewQueueWhere(alias = 'p') {
  return `(
    ${adminActiveReviewQueueWhere(alias)}
    AND NOT ${adminLaunchTestListingFastCondition(alias)}
  )`;
}

function adminFoundOnlineReviewQueueWhere(alias = 'p') {
  const source = adminColumn(alias, 'source');
  const listedVia = adminColumn(alias, 'listed_via');
  return `(
    ${adminPendingReviewFastWhere(alias)}
    AND (
      ${source} = 'found_online_property_source_v1'
      OR ${listedVia} = 'found_online'
    )
    AND NOT ${adminLaunchTestListingFastCondition(alias)}
  )`;
}

function adminActionableReviewQueueWhere(alias = 'p') {
  const source = adminColumn(alias, 'source');
  const listedVia = adminColumn(alias, 'listed_via');
  return `(
    ${adminPendingReviewWhere(alias)}
    AND NOT ${adminLaunchTestListingFastCondition(alias)}
    AND (
      NOT ${adminSourceQualitySuppressedFlagSql(alias)}
      OR ${source} = 'found_online_property_source_v1'
      OR ${listedVia} = 'found_online'
    )
  )`;
}

function adminLaunchTestListingCondition(alias = 'p') {
  const col = (column) => adminColumn(alias, column);
  return `(
    ${LAUNCH_TEST_LISTING_MARKERS.map((marker) => `(COALESCE(${col('title')}, '') ILIKE '%${marker}%' OR COALESCE(${col('description')}, '') ILIKE '%${marker}%')`).join(' OR ')}
    OR LOWER(TRIM(COALESCE(${col('title')}, ''))) IN (${LAUNCH_TEST_DUMMY_TITLES.map((title) => `'${title}'`).join(', ')})
    OR COALESCE(${col('source')}, '') ~* '(qa|test|demo|soft_launch|launch_proof)'
    OR COALESCE(${col('listed_via')}, '') ~* '(qa|test|demo|soft_launch|launch_proof)'
    OR COALESCE(${col('lister_name')}, '') ~* '(qa test delete|qa owner|dummy|sample)'
    OR COALESCE(${col('lister_email')}, '') ~* '(makaug\\.invalid|test@|qa@|dummy|sample)'
    OR COALESCE(${col('inquiry_reference')}, '') ~* '^(SLT|QA|TEST|DUMMY|SAMPLE)-'
    OR COALESCE(${col('extra_fields')}->>'is_test', '') ~* '^(true|1|yes)$'
    OR COALESCE(${col('extra_fields')}->>'qa_test_delete', '') ~* '^(true|1|yes)$'
    OR COALESCE(${col('extra_fields')}->>'soft_launch_test', '') ~* '^(true|1|yes)$'
    OR COALESCE(${col('extra_fields')}->>'launch_proof', '') ~* '^(true|1|yes)$'
    OR COALESCE(${col('extra_fields')}->>'non_public_test', '') ~* '^(true|1|yes)$'
  )`;
}

function adminFeaturedListingCondition(alias = 'p') {
  return `(COALESCE(${adminColumn(alias, 'extra_fields')}->>'featured', 'false') IN ('true', '1', 'yes'))`;
}

function adminPublicLiveListingCondition(alias = 'p') {
  const markers = LAUNCH_TEST_LISTING_MARKERS.map((marker) => {
    const safeMarker = marker.replace(/'/g, "''");
    return `(COALESCE(${adminColumn(alias, 'title')}, '') NOT ILIKE '%${safeMarker}%' AND COALESCE(${adminColumn(alias, 'description')}, '') NOT ILIKE '%${safeMarker}%')`;
  });
  const dummyTitles = LAUNCH_TEST_DUMMY_TITLES.map((title) => `'${title.replace(/'/g, "''")}'`).join(', ');
  return `(
    ${markers.join('\n    AND ')}
    AND LOWER(TRIM(COALESCE(${adminColumn(alias, 'title')}, ''))) NOT IN (${dummyTitles})
    AND COALESCE(${adminColumn(alias, 'source')}, '') !~* '(qa|test|demo|soft_launch|launch_proof)'
    AND COALESCE(${adminColumn(alias, 'listed_via')}, '') !~* '(qa|test|demo|soft_launch|launch_proof)'
    AND COALESCE(${adminColumn(alias, 'lister_name')}, '') !~* '(qa test delete|qa owner|dummy|sample)'
    AND COALESCE(${adminColumn(alias, 'lister_email')}, '') !~* '(makaug\\.invalid|test@|qa@|dummy|sample)'
    AND COALESCE(${adminColumn(alias, 'inquiry_reference')}, '') !~* '^(SLT|QA|TEST|DUMMY|SAMPLE)-'
    AND COALESCE(${adminColumn(alias, 'extra_fields')}->>'qa_test_delete', '') !~* '^(true|1|yes)$'
    AND COALESCE(${adminColumn(alias, 'extra_fields')}->>'soft_launch_test', '') !~* '^(true|1|yes)$'
    AND COALESCE(${adminColumn(alias, 'extra_fields')}->>'is_test', '') !~* '^(true|1|yes)$'
    AND COALESCE(${adminColumn(alias, 'extra_fields')}->>'launch_proof', '') !~* '^(true|1|yes)$'
    AND COALESCE(${adminColumn(alias, 'extra_fields')}->>'non_public_test', '') !~* '^(true|1|yes)$'
  )`;
}

function adminPublicLiveListingWhere(alias = 'p') {
  return `(${adminColumn(alias, 'status')} = 'approved' OR (${adminColumn(alias, 'status')} = 'sold' AND ${adminColumn(alias, 'sold_at')} >= NOW() - INTERVAL '7 days')) AND ${adminPublicLiveListingCondition(alias)}`;}

function adminPublicLiveListingFastWhere(alias = 'p') {
  return `(${adminColumn(alias, 'status')} = 'approved' OR (${adminColumn(alias, 'status')} = 'sold' AND ${adminColumn(alias, 'sold_at')} >= NOW() - INTERVAL '7 days')) AND NOT ${adminLaunchTestListingFastCondition(alias)}`;
}

function safeJsonObject(value, fallback = {}) {
  if (!value) return fallback;
  if (typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : fallback;
    } catch (_error) {
      return fallback;
    }
  }
  return fallback;
}

function normalizeLeadListingType(value = 'any') {
  const clean = cleanText(value).toLowerCase().replace(/[\s-]+/g, '_');
  if (['sale', 'sell', 'buy', 'for_sale', 'purchase'].includes(clean)) return 'sale';
  if (['rent', 'rental', 'to_rent', 'lease'].includes(clean)) return 'rent';
  if (['land', 'plot'].includes(clean)) return 'land';
  if (['student', 'students', 'hostel', 'student_accommodation'].includes(clean)) return 'student';
  if (['commercial', 'office', 'shop', 'business'].includes(clean)) return 'commercial';
  return 'any';
}

function numberOrNull(value) {
  if (value == null || value === '') return null;
  const parsed = Number(String(value).replace(/[^\d.-]/g, ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function leadSearchCriteria(lead = {}) {
  const metadata = safeJsonObject(lead.metadata);
  const filters = safeJsonObject(metadata.filters);
  const searchType = normalizeLeadListingType(metadata.search_type || filters.searchType || filters.search_type || lead.category || lead.lead_type);
  const area = cleanText(metadata.preferred_area || filters.area || lead.location);
  const maxBudget = numberOrNull(filters.maxBudgetUgx || filters.max_budget_ugx || metadata.max_budget_ugx || lead.budget);
  const bedsMin = numberOrNull(filters.bedsMin || filters.beds_min || metadata.beds_min);
  const propertyType = cleanText(filters.propertyType || filters.property_type || metadata.property_type);
  return {
    searchType,
    area: area && area.toLowerCase() !== 'any' ? area : '',
    maxBudget,
    bedsMin,
    propertyType,
    originalMessage: cleanText(metadata.original_message || lead.message),
    metadata
  };
}

function addLeadPropertyMatchFilters(values, criteria = {}, relax = {}) {
  let where = `WHERE ${adminPublicLiveListingWhere('p')}`;
  const searchType = normalizeLeadListingType(criteria.searchType || 'any');
  if (!relax.searchType && searchType !== 'any') {
    if (searchType === 'student') {
      where += ` AND (
        p.listing_type IN ('student', 'students')
        OR p.students_welcome = TRUE
        OR p.title ILIKE '%student%'
        OR p.title ILIKE '%hostel%'
        OR p.description ILIKE '%student%'
        OR p.description ILIKE '%hostel%'
        OR COALESCE(p.property_type, '') ILIKE '%hostel%'
      )`;
    } else {
      values.push(searchType);
      where += ` AND p.listing_type = $${values.length}`;
    }
  }

  const area = cleanText(criteria.area);
  if (!relax.area && area) {
    values.push(`%${area}%`);
    const idx = values.length;
    where += ` AND (
      p.district ILIKE $${idx}
      OR p.area ILIKE $${idx}
      OR p.title ILIKE $${idx}
      OR COALESCE(p.address, '') ILIKE $${idx}
      OR COALESCE(p.description, '') ILIKE $${idx}
      OR COALESCE(p.extra_fields->>'city', '') ILIKE $${idx}
      OR COALESCE(p.extra_fields->>'neighborhood', '') ILIKE $${idx}
      OR COALESCE(p.extra_fields->>'region', '') ILIKE $${idx}
      OR COALESCE(p.extra_fields->>'resolved_location_label', '') ILIKE $${idx}
    )`;
  }

  const maxBudget = numberOrNull(criteria.maxBudget);
  if (!relax.budget && maxBudget) {
    values.push(maxBudget);
    where += ` AND p.price IS NOT NULL AND p.price <= $${values.length}`;
  }

  const bedsMin = numberOrNull(criteria.bedsMin);
  if (!relax.beds && bedsMin) {
    values.push(bedsMin);
    where += ` AND COALESCE(p.bedrooms, 0) >= $${values.length}`;
  }

  const propertyType = cleanText(criteria.propertyType);
  if (!relax.propertyType && propertyType) {
    values.push(`%${propertyType}%`);
    const idx = values.length;
    where += ` AND (
      COALESCE(p.property_type, '') ILIKE $${idx}
      OR p.title ILIKE $${idx}
      OR p.description ILIKE $${idx}
    )`;
  }
  return where;
}

async function queryLeadPropertyMatches(criteria = {}, strength = 'exact', relax = {}, limit = LEAD_PROPERTY_MATCH_LIMIT) {
  const values = [];
  const where = addLeadPropertyMatchFilters(values, criteria, relax);
  values.push(Math.max(1, Math.min(LEAD_PROPERTY_MATCH_LIMIT, Number(limit) || LEAD_PROPERTY_MATCH_LIMIT)));
  const limitIdx = values.length;
  const result = await db.query(
    `SELECT p.id, p.title, p.listing_type, p.district, p.area, p.price, p.price_period,
            p.bedrooms, p.bathrooms, p.property_type, p.inquiry_reference, p.created_at,
            img.url AS primary_image_url
     FROM properties p
     LEFT JOIN LATERAL (
       SELECT CASE WHEN url ~* '^https?://' AND length(url) < 500 THEN url ELSE NULL END AS url
       FROM property_images
       WHERE property_id = p.id
       ORDER BY is_primary DESC, sort_order ASC, created_at ASC
       LIMIT 1
     ) img ON TRUE
     ${where}
     ORDER BY
       CASE WHEN p.price IS NULL THEN 1 ELSE 0 END ASC,
       p.created_at DESC
     LIMIT $${limitIdx}`,
    values
  );
  return result.rows.map((row) => ({
    ...row,
    match_strength: strength,
    public_url: `${PUBLIC_SITE_URL}/property/${row.id}`
  }));
}

async function findLeadPropertyMatches(lead = {}, limit = LEAD_PROPERTY_MATCH_LIMIT) {
  const criteria = leadSearchCriteria(lead);
  const attempts = [
    { strength: 'exact', relax: {} },
    { strength: 'similar_area', relax: { budget: true, beds: true, propertyType: true } },
    { strength: 'similar_type', relax: { area: true, budget: true, beds: true, propertyType: true } },
    { strength: 'broader_live', relax: { searchType: true, area: true, budget: true, beds: true, propertyType: true } }
  ];
  const seen = new Set();
  const matches = [];
  let exactCount = 0;
  for (const attempt of attempts) {
    if (matches.length >= limit) break;
    const rows = await queryLeadPropertyMatches(criteria, attempt.strength, attempt.relax, limit);
    rows.forEach((row) => {
      const id = String(row.id || '');
      if (!id || seen.has(id) || matches.length >= limit) return;
      seen.add(id);
      if (attempt.strength === 'exact') exactCount += 1;
      matches.push(row);
    });
  }
  return { criteria, exactCount, matches };
}

function formatLeadMatchPrice(row = {}) {
  const price = numberOrNull(row.price);
  if (!price) return '';
  const period = cleanText(row.price_period);
  return `${ACTIVE_TENANT.currencyLabel} ${Math.round(price).toLocaleString(ACTIVE_TENANT.dateLocale || 'en-UG')}${period ? ` ${period}` : ''}`;
}

function buildLeadMatchWhatsappMessage({ lead = {}, property = {}, criteria = {} } = {}) {
  const title = cleanText(property.title) || `a ${ACTIVE_BRAND} property`;
  const location = [property.area, property.district].map(cleanText).filter(Boolean).join(', ') || cleanText(criteria.area) || ACTIVE_TENANT.countryName;
  const price = formatLeadMatchPrice(property);
  const original = cleanText(criteria.originalMessage || lead.message);
  const url = property.public_url || `${PUBLIC_SITE_URL}/property/${property.id}`;
  return [
    `Hi, this is ${ACTIVE_BRAND}.`,
    original ? `You previously asked us for: "${original.slice(0, 180)}"` : 'You previously asked us to help find a property.',
    'We found a live property that may match what you were looking for:',
    `${title}`,
    `Location: ${location}`,
    price ? `Price: ${price}` : '',
    `View photos, map, and enquiry options: ${url}`,
    'Reply here if you would like help booking a viewing or requesting a callback.',
    `Reply STOP if you no longer want ${ACTIVE_BRAND} property follow-ups.`
  ].filter(Boolean).join('\n');
}

function numberOrZero(value) {
  const n = Number(value || 0);
  return Number.isFinite(n) ? n : 0;
}

function fieldAgentProfile(row = {}) {
  return row.profile_data && typeof row.profile_data === 'object' ? row.profile_data : {};
}

function fieldAgentTerritory(row = {}) {
  const profile = fieldAgentProfile(row);
  return cleanText(profile.field_agent_territory || profile.territory || row.territory || 'Uganda') || 'Uganda';
}

function fieldAgentPayoutRate(row = {}) {
  const profile = fieldAgentProfile(row);
  const rate = numberOrZero(profile.payout_rate_ugx || row.payout_rate_ugx || ACTIVE_FIELD_AGENT_DEFAULT_PAYOUT);
  return rate > 0 ? rate : ACTIVE_FIELD_AGENT_DEFAULT_PAYOUT;
}

function fieldAgentReachScore(row = {}) {
  return numberOrZero(row.property_views_count)
    + numberOrZero(row.property_saves_count)
    + numberOrZero(row.inquiries_count)
    + numberOrZero(row.route_events_count);
}

function decorateFieldAgentPerformanceRows(rows = []) {
  const decorated = rows.map((row) => {
    const accepted = numberOrZero(row.approved_listings_count);
    const payoutRate = fieldAgentPayoutRate(row);
    const reachScore = fieldAgentReachScore(row);
    return {
      ...row,
      field_agent_territory: fieldAgentTerritory(row),
      field_agent_reach_score: reachScore,
      field_agent_payout_rate_ugx: payoutRate,
      field_agent_friday_due_ugx: accepted * payoutRate
    };
  });

  const sortPerformance = (a, b) => {
    const acceptedDelta = numberOrZero(b.approved_listings_count) - numberOrZero(a.approved_listings_count);
    if (acceptedDelta) return acceptedDelta;
    const listingDelta = numberOrZero(b.listings_count) - numberOrZero(a.listings_count);
    if (listingDelta) return listingDelta;
    const reachDelta = numberOrZero(b.field_agent_reach_score) - numberOrZero(a.field_agent_reach_score);
    if (reachDelta) return reachDelta;
    return String(a.created_at || '').localeCompare(String(b.created_at || ''));
  };

  [...decorated].sort(sortPerformance).forEach((row, index) => {
    row.field_agent_rank = index + 1;
  });

  const byTerritory = new Map();
  decorated.forEach((row) => {
    const territory = row.field_agent_territory || 'Uganda';
    if (!byTerritory.has(territory)) byTerritory.set(territory, []);
    byTerritory.get(territory).push(row);
  });

  byTerritory.forEach((territoryRows, territory) => {
    const regionAccepted = territoryRows.reduce((total, row) => total + numberOrZero(row.approved_listings_count), 0);
    const regionReach = territoryRows.reduce((total, row) => total + numberOrZero(row.field_agent_reach_score), 0);
    territoryRows.sort(sortPerformance).forEach((row, index) => {
      row.field_agent_region_rank = index + 1;
      row.field_agent_region_count = territoryRows.length;
      row.field_agent_region_accepted_count = regionAccepted;
      row.field_agent_region_reach_score = regionReach;
      row.field_agent_region = territory;
    });
  });

  return decorated;
}

function startOfUtcDay(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function addUtcDays(date, days) {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function startOfUtcWeekMonday(date = new Date()) {
  const start = startOfUtcDay(date);
  const dayOffset = (start.getUTCDay() + 6) % 7;
  return addUtcDays(start, -dayOffset);
}

function normalizeFieldAgentPayoutPeriod(value = '') {
  const raw = cleanText(value).toLowerCase().replace(/\s+/g, '_');
  if (['this_friday', 'current_friday', 'friday', 'current_week_pay'].includes(raw)) return 'this_friday';
  if (['previous_friday', 'last_friday', 'previous_week', 'last_week'].includes(raw)) return 'previous_friday';
  if (['this_week', 'week_to_date'].includes(raw)) return 'this_week';
  if (['last_7_days', 'rolling_7_days'].includes(raw)) return 'last_7_days';
  if (['all', 'all_time'].includes(raw)) return 'all';
  return 'current_due';
}

function fieldAgentPayoutWindow(period = 'current_due') {
  const key = normalizeFieldAgentPayoutPeriod(period);
  const now = new Date();
  const thisWeekStart = startOfUtcWeekMonday(now);
  const thisWeekEnd = addUtcDays(thisWeekStart, 7);
  const currentFriday = addUtcDays(thisWeekStart, 4);
  const previousWeekStart = addUtcDays(thisWeekStart, -7);
  const previousWeekEnd = thisWeekStart;
  const weekBeforePreviousStart = addUtcDays(thisWeekStart, -14);
  const weekBeforePreviousEnd = previousWeekStart;

  const windows = {
    current_due: {
      period_key: 'current_due',
      period_label: 'Current due ledger',
      period_description: 'All accepted Field Agent-linked listings currently counted as payable. Use the weekly filters to audit the Friday pay window.',
      pay_by_date: currentFriday.toISOString(),
      period_start: null,
      period_end: null,
      has_range: false
    },
    this_friday: {
      period_key: 'this_friday',
      period_label: 'This Friday payout',
      period_description: 'Accepted listings from the previous completed week, paid on this Friday.',
      pay_by_date: currentFriday.toISOString(),
      period_start: previousWeekStart.toISOString(),
      period_end: previousWeekEnd.toISOString(),
      has_range: true
    },
    previous_friday: {
      period_key: 'previous_friday',
      period_label: 'Previous Friday payout',
      period_description: 'Accepted listings from the week before the current Friday payout window.',
      pay_by_date: addUtcDays(previousWeekStart, 4).toISOString(),
      period_start: weekBeforePreviousStart.toISOString(),
      period_end: weekBeforePreviousEnd.toISOString(),
      has_range: true
    },
    this_week: {
      period_key: 'this_week',
      period_label: 'This week so far',
      period_description: 'Accepted listings from the current week. This is a projection until the week closes.',
      pay_by_date: addUtcDays(thisWeekEnd, 4).toISOString(),
      period_start: thisWeekStart.toISOString(),
      period_end: thisWeekEnd.toISOString(),
      has_range: true
    },
    last_7_days: {
      period_key: 'last_7_days',
      period_label: 'Last 7 days',
      period_description: 'Rolling seven-day audit of accepted listings linked to Field Agents.',
      pay_by_date: currentFriday.toISOString(),
      period_start: addUtcDays(now, -7).toISOString(),
      period_end: now.toISOString(),
      has_range: true
    },
    all: {
      period_key: 'all',
      period_label: 'All accepted listings',
      period_description: 'Every accepted Field Agent-linked listing in the backend feed.',
      pay_by_date: currentFriday.toISOString(),
      period_start: null,
      period_end: null,
      has_range: false
    }
  };

  return {
    payout_day: FIELD_AGENT_PAYOUT_DAY,
    ...(windows[key] || windows.current_due)
  };
}

async function writeAudit(action, details = {}, actorId = 'admin_api_key') {
  try {
    await db.query(
      `INSERT INTO audit_logs (actor_id, action, details)
       VALUES ($1, $2, $3::jsonb)`,
      [actorId, action, JSON.stringify(details || {})]
    );
  } catch (_error) {
    // Avoid failing admin APIs when audit table is temporarily unavailable.
  }
}

function adminActorId(req) {
  return req.adminAuth?.userId || req.staffAuth?.userId || req.userAuth?.id || req.adminAuth?.type || 'admin_api_key';
}

function adminActorName(req) {
  const user = req.userAuth || {};
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
  return name || user.email || (req.staffAuth ? 'staff' : '') || String(adminActorId(req));
}

function parseBooleanLike(value, fallback = false) {
  if (typeof value === 'boolean') return value;
  const text = cleanText(value).toLowerCase();
  if (!text) return fallback;
  if (['1', 'true', 'yes', 'y', 'on', 'authorised', 'authorized'].includes(text)) return true;
  if (['0', 'false', 'no', 'n', 'off'].includes(text)) return false;
  return fallback;
}

function dataUrlApproxBytes(value = '') {
  const match = String(value || '').match(/^data:[^,]+,([a-z0-9+/=\s]+)$/i);
  if (!match) return 0;
  const base64 = match[1].replace(/\s+/g, '');
  return Math.floor((base64.length * 3) / 4);
}

function cleanAdminListingImageUpload(value = {}, fallbackLabel = 'Authorised property photo') {
  if (!value || typeof value !== 'object') return null;
  const url = String(value.url || value.data_url || value.dataUrl || '').trim();
  if (!url) return null;
  const isImageDataUrl = /^data:image\/(?:jpe?g|png|webp|gif);base64,/i.test(url);
  const isRemoteImageUrl = /^https?:\/\//i.test(url);
  if (!isImageDataUrl && !isRemoteImageUrl) {
    const err = new Error('Listing image must be an image upload or HTTPS image URL.');
    err.status = 400;
    throw err;
  }
  if (isImageDataUrl) {
    const approxBytes = dataUrlApproxBytes(url);
    if (approxBytes > ADMIN_LISTING_IMAGE_MAX_BYTES) {
      const err = new Error('Listing image is too large. Upload must be 6MB or smaller after compression.');
      err.status = 400;
      throw err;
    }
  }
  return {
    url,
    slot_key: cleanText(value.slot_key || value.slot || '').slice(0, 80) || null,
    room_label: cleanText(value.room_label || value.label || fallbackLabel).slice(0, 120) || fallbackLabel,
    is_primary: parseBooleanLike(value.is_primary || value.primary, false),
    sort_order: Math.max(0, parseInt(value.sort_order, 10) || 0)
  };
}

function cleanAdminListingVideoUpload(value = {}, fallbackLabel = 'Authorised property video') {
  if (!value || typeof value !== 'object') return null;
  const url = String(value.url || value.data_url || value.dataUrl || '').trim();
  if (!url) return null;
  const isMp4DataUrl = /^data:video\/mp4;base64,/i.test(url);
  const isRemoteVideoUrl = /^https:\/\/.+(?:\.mp4)(?:[?#].*)?$/i.test(url);
  if (!isMp4DataUrl && !isRemoteVideoUrl) {
    const err = new Error('Listing video must be an MP4 upload or HTTPS MP4 URL.');
    err.status = 400;
    throw err;
  }
  if (isMp4DataUrl && dataUrlApproxBytes(url) > ADMIN_LISTING_VIDEO_MAX_BYTES) {
    const err = new Error('Listing video is too large. Each MP4 must be 8MB or smaller.');
    err.status = 400;
    throw err;
  }
  return {
    url,
    label: cleanText(value.label || value.room_label || fallbackLabel).slice(0, 120) || fallbackLabel,
    sort_order: Math.max(0, parseInt(value.sort_order, 10) || 0)
  };
}

function directAgentProfileReason(note = '') {
  const detail = cleanText(note).slice(0, 800);
  return [
    DIRECT_AGENT_PROFILE_MARKER,
    'Direct agent-authorised submission. Profile identity verification and account claim are pending.',
    detail
  ].filter(Boolean).join(' ');
}

function isDirectAgentAuthorisedRecord(row = {}) {
  const extra = row.extra_fields && typeof row.extra_fields === 'object' ? row.extra_fields : {};
  return extra.direct_agent_authorised === true
    || String(row.verification_reason || '').includes(DIRECT_AGENT_PROFILE_MARKER);
}

function normalizeFieldAgentCode(value = '') {
  const raw = cleanText(value).toUpperCase().replace(/\s+/g, '');
  if (!raw) return '';
  if (/^FA-\d{4,6}$/.test(raw)) return raw;
  if (/^FA\d{4,6}$/.test(raw)) return `FA-${raw.slice(2)}`;
  if (/^\d{1,6}$/.test(raw)) return `FA-${raw.padStart(4, '0')}`;
  return '';
}

function normalizeAdminPropertyStatus(value = '') {
  const raw = cleanText(value).toLowerCase();
  if (['approved', 'live', 'published'].includes(raw)) return 'approved';
  if (['pending', 'pending_review', 'test_pending_review', 'pending_review_hidden', 'draft', 'submitted', 'in_review', 'under_review'].includes(raw)) return 'pending';
  if (['rejected', 'declined', 'fraud'].includes(raw)) return 'rejected';
  if (['hidden', 'off_market', 'paused', 'archived'].includes(raw)) return 'hidden';
  if (['sold', 'completed'].includes(raw)) return 'sold';
  if (['deleted', 'removed', 'trash'].includes(raw)) return 'deleted';
  return raw || 'pending';
}

function normalizeFieldAgentContactPhone(value = '') {
  const raw = cleanText(value).replace(/[^\d+]/g, '');
  if (!raw) return '';
  if (/^00\d{10,15}$/.test(raw)) return `+${raw.slice(2)}`;
  if (IS_SOUTH_AFRICA && /^0\d{9}$/.test(raw)) return `+27${raw.slice(1)}`;
  if (IS_SOUTH_AFRICA && /^27\d{9}$/.test(raw)) return `+${raw}`;
  if (!IS_SOUTH_AFRICA && /^0\d{9}$/.test(raw)) return `+256${raw.slice(1)}`;
  if (!IS_SOUTH_AFRICA && /^256\d{9}$/.test(raw)) return `+${raw}`;
  if (/^\+\d{10,15}$/.test(raw)) return raw;
  if (/^\d{10,15}$/.test(raw)) return raw;
  return raw;
}

function normalizeCountryPhone(value = '') {
  return IS_SOUTH_AFRICA ? normalizeFieldAgentContactPhone(value) : normalizeUgPhone(value);
}

function isLegacyZeroFieldAgentCode(value = '') {
  return /^FA-0+$/.test(String(value || '').trim().toUpperCase());
}

async function generateNextFieldAgentCode() {
  const result = await db.query(
    `SELECT profile_data->>'field_agent_code' AS field_agent_code,
            profile_data->>'employee_number' AS employee_number
     FROM users
     WHERE role = 'field_agent'`
  );
  let max = FIELD_AGENT_ID_START;
  for (const row of result.rows) {
    for (const value of [row.field_agent_code, row.employee_number]) {
      const normalized = normalizeFieldAgentCode(value);
      const number = parseInt(normalized.replace(/\D/g, ''), 10);
      if (Number.isFinite(number) && number > max) max = number;
    }
  }
  return `FA-${String(max + 1).padStart(4, '0')}`;
}

function cleanFieldAgentUpload(value, fallbackName = 'document') {
  if (!value || typeof value !== 'object') return null;
  const name = cleanText(value.name || fallbackName).slice(0, 160) || fallbackName;
  const type = cleanText(value.type || value.mime || 'application/octet-stream').slice(0, 120);
  const size = Number(value.size || 0) || 0;
  const dataUrl = String(value.data_url || value.dataUrl || '').trim();
  const url = cleanText(value.url || value.href || '').slice(0, 2000);
  if (size > FIELD_AGENT_UPLOAD_MAX_BYTES) {
    const err = new Error(`${fallbackName} is too large. Upload must be 2MB or smaller.`);
    err.status = 400;
    throw err;
  }
  const allowedDataUrl = dataUrl.startsWith('data:application/pdf')
    || dataUrl.startsWith('data:image/')
    || dataUrl.startsWith('data:application/msword')
    || dataUrl.startsWith('data:application/vnd.openxmlformats-officedocument');
  const allowedUrl = /^https?:\/\//i.test(url) || url.startsWith('/assets/docs/field-agent/');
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

function envSet(key) {
  return Boolean(String(process.env[key] || '').trim());
}

function emailProviderConfigured() {
  return emailProviderConfiguredByService();
}

function outboundEmailDisclosureOk(text = '') {
  const body = String(text || '').toLowerCase();
  const brand = ACTIVE_BRAND.toLowerCase();
  return body.includes(brand)
    && body.includes('unsubscribe')
    && (body.includes(ACTIVE_TENANT.domain.toLowerCase()) || body.includes(brand));
}

function outboundWhatsappDisclosureOk(text = '') {
  const body = String(text || '').toLowerCase();
  return body.includes(ACTIVE_BRAND.toLowerCase()) && /\bstop\b/.test(body);
}

function emailDomain(value = '') {
  const email = normalizeEmail(value);
  const [, domain] = email.split('@');
  return domain || '';
}

function phoneLastDigits(value = '') {
  const digits = String(value || '').replace(/\D/g, '');
  return digits ? digits.slice(-4) : '';
}

function splitBrokerName(fullName = '') {
  const parts = cleanText(fullName).split(/\s+/).filter(Boolean);
  if (!parts.length) return { firstName: 'Broker', lastName: 'Account' };
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' ') || 'Broker'
  };
}

function generateBrokerTemporaryPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let output = 'Mk';
  for (let i = 0; i < 12; i += 1) {
    output += alphabet[crypto.randomInt(0, alphabet.length)];
  }
  return `${output}!`;
}

const STAFF_DEFAULT_PERMISSIONS = {
  listing_moderation: true,
  lead_generation: true,
  advertising_sales: true,
  whatsapp_conversations: true,
  training_library: true,
  ai_assistant: true,
  financial_admin: false,
  user_admin: false,
  system_settings: false
};

function normalizeStaffCode(value = '', fallbackIndex = 1) {
  const cleaned = cleanText(value)
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 24);
  if (cleaned) return cleaned;
  const number = Math.max(1, parseInt(fallbackIndex, 10) || 1);
  return `MOD-${String(number).padStart(3, '0')}`;
}

function normalizeStaffPermissions(value = {}) {
  const source = safeJsonObject(value, {});
  return Object.keys(STAFF_DEFAULT_PERMISSIONS).reduce((permissions, key) => {
    permissions[key] = typeof source[key] === 'boolean'
      ? source[key]
      : STAFF_DEFAULT_PERMISSIONS[key];
    return permissions;
  }, {});
}

function normalizeStaffChannelAccess(value = {}) {
  const source = safeJsonObject(value, {});
  return {
    listings: source.listings !== false,
    leads: source.leads !== false,
    advertising: source.advertising !== false,
    whatsapp: source.whatsapp !== false,
    social_media: source.social_media !== false,
    ai_assistant: source.ai_assistant !== false
  };
}

function generateStaffTemporaryPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let output = 'MkStaff';
  for (let i = 0; i < 10; i += 1) {
    output += alphabet[crypto.randomInt(0, alphabet.length)];
  }
  return `${output}!`;
}

function defaultStaffSeed(index = 1) {
  const number = Math.max(1, parseInt(index, 10) || 1);
  const suffix = String(number).padStart(2, '0');
  return {
    first_name: `Moderator ${number}`,
    last_name: IS_SOUTH_AFRICA ? 'Seshaikhaya' : 'Makaug',
    email: `moderator${number}@staff.${IS_SOUTH_AFRICA ? 'seshaikhaya' : 'makaug'}.internal`,
    personal_email: '',
    phone: IS_SOUTH_AFRICA ? `+278200001${suffix}` : `+2567000010${suffix}`,
    staff_code: normalizeStaffCode('', number),
    status: 'active'
  };
}

function buildStaffProfilePatch(input = {}, staffCode, existingProfile = {}) {
  const existing = safeJsonObject(existingProfile, {});
  const personalEmail = normalizeEmail(input.personal_email || input.personalEmail || existing.personal_email || '');
  return {
    ...existing,
    audience: 'moderator',
    account_kind: 'moderator',
    staff_dashboard_enabled: true,
    staff_code: staffCode,
    employee_number: staffCode,
    personal_email: personalEmail,
    channel_access: normalizeStaffChannelAccess(input.channel_access || existing.channel_access),
    permissions: normalizeStaffPermissions(input.permissions || existing.permissions),
    staff_notes: cleanText(input.notes || input.staff_notes || existing.staff_notes || '').slice(0, 500),
    password_managed_by_admin: true,
    force_password_change: false
  };
}

function publicStaffAccount(row = {}, temporaryPassword = '') {
  const profile = safeJsonObject(row.profile_data, {});
  return {
    id: row.id,
    first_name: row.first_name,
    last_name: row.last_name,
    phone: row.phone,
    email: row.email,
    role: row.role,
    status: row.status,
    phone_verified: row.phone_verified,
    preferred_contact_channel: row.preferred_contact_channel,
    preferred_language: row.preferred_language,
    staff_code: profile.staff_code || profile.employee_number || '',
    personal_email: profile.personal_email || '',
    channel_access: normalizeStaffChannelAccess(profile.channel_access),
    permissions: normalizeStaffPermissions(profile.permissions),
    staff_notes: profile.staff_notes || '',
    last_login_at: row.last_login_at || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    temporary_password: temporaryPassword || undefined
  };
}

async function upsertModeratorStaffAccount(input = {}, req = null, fallbackIndex = 1) {
  const seed = { ...defaultStaffSeed(fallbackIndex), ...safeJsonObject(input, input || {}) };
  const firstName = cleanText(seed.first_name || seed.firstName || seed.name || `Moderator ${fallbackIndex}`).slice(0, 80);
  const lastName = cleanText(seed.last_name || seed.lastName || 'Makaug').slice(0, 80);
  const email = normalizeEmail(seed.email);
  const phone = normalizeCountryPhone(seed.phone) || cleanText(seed.phone);
  const status = cleanText(seed.status || 'active').toLowerCase();
  const staffCode = normalizeStaffCode(seed.staff_code || seed.staffCode || seed.employee_number, fallbackIndex);
  const suppliedPassword = cleanText(seed.password || seed.temporary_password || seed.tempPassword);
  const allowedStatuses = ['active', 'suspended', 'deleted'];

  if (!firstName || !lastName || !email || !phone) {
    const error = new Error('Staff first name, surname, email, and phone are required');
    error.status = 400;
    throw error;
  }
  if (!isValidEmail(email)) {
    const error = new Error('Enter a valid staff email address');
    error.status = 400;
    throw error;
  }
  if (!isValidPhone(phone)) {
    const error = new Error('Enter a full staff phone number with country code, e.g. +256701123456');
    error.status = 400;
    throw error;
  }
  if (!allowedStatuses.includes(status)) {
    const error = new Error('Invalid staff account status');
    error.status = 400;
    throw error;
  }

  const existing = await db.query(
    `SELECT *
     FROM users
     WHERE LOWER(email) = LOWER($1)
        OR phone = $2
        OR UPPER(COALESCE(profile_data->>'staff_code', profile_data->>'employee_number', '')) = $3
     ORDER BY created_at ASC
     LIMIT 1`,
    [email, phone, staffCode]
  );
  const existingUser = existing.rows[0] || null;
  const shouldResetPassword = !existingUser || Boolean(suppliedPassword) || parseBooleanLike(seed.reset_password || seed.resetPassword, false);
  const temporaryPassword = shouldResetPassword ? (suppliedPassword || generateStaffTemporaryPassword()) : '';
  const passwordHash = shouldResetPassword ? await bcrypt.hash(temporaryPassword, 12) : null;
  const existingProfile = existingUser?.profile_data && typeof existingUser.profile_data === 'object'
    ? existingUser.profile_data
    : {};
  const profilePatch = buildStaffProfilePatch(seed, staffCode, existingProfile);
  const actorId = adminActorId(req || {});

  let saved;
  if (existingUser) {
    const updated = await db.query(
      `UPDATE users
       SET first_name = $2,
           last_name = $3,
           phone = $4,
           email = $5,
           role = 'moderator',
           password_hash = COALESCE($6::text, password_hash),
           phone_verified = TRUE,
           status = $7,
           marketing_opt_in = FALSE,
           weekly_tips_opt_in = FALSE,
           preferred_contact_channel = 'whatsapp',
           preferred_language = COALESCE(NULLIF($8, ''), preferred_language, 'en'),
           profile_data = COALESCE(profile_data, '{}'::jsonb) || $9::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, first_name, last_name, phone, email, role, status, phone_verified, preferred_contact_channel, preferred_language, profile_data, last_login_at, created_at, updated_at`,
      [
        existingUser.id,
        firstName,
        lastName,
        phone,
        email,
        passwordHash,
        status,
        cleanText(seed.preferred_language || seed.preferredLanguage || 'en').slice(0, 8),
        JSON.stringify(profilePatch)
      ]
    );
    saved = updated.rows[0];
  } else {
    const inserted = await db.query(
      `INSERT INTO users (
        first_name,
        last_name,
        phone,
        email,
        role,
        password_hash,
        phone_verified,
        status,
        marketing_opt_in,
        weekly_tips_opt_in,
        preferred_contact_channel,
        preferred_language,
        profile_data
      ) VALUES ($1,$2,$3,$4,'moderator',$5,TRUE,$6,FALSE,FALSE,'whatsapp',$7,$8::jsonb)
      RETURNING id, first_name, last_name, phone, email, role, status, phone_verified, preferred_contact_channel, preferred_language, profile_data, last_login_at, created_at, updated_at`,
      [
        firstName,
        lastName,
        phone,
        email,
        passwordHash,
        status,
        cleanText(seed.preferred_language || seed.preferredLanguage || 'en').slice(0, 8) || 'en',
        JSON.stringify(profilePatch)
      ]
    );
    saved = inserted.rows[0];
  }

  await writeAudit(existingUser ? 'moderator_staff_account_updated' : 'moderator_staff_account_created', {
    staff_user_id: saved.id,
    staff_code: staffCode,
    email,
    phone
  }, actorId);

  return publicStaffAccount(saved, temporaryPassword);
}

async function provisionApprovedBrokerAccount(agent = {}, req = null, options = {}) {
  const pendingVerification = options.pendingVerification === true;
  const email = normalizeEmail(agent.email);
  const phone = normalizeCountryPhone(agent.phone) || cleanText(agent.phone);
  if (!email) {
    return { status: 'skipped', reason: 'broker_email_missing' };
  }
  if (!phone) {
    return { status: 'skipped', reason: 'broker_phone_missing' };
  }

  const existing = await db.query(
    `SELECT *
     FROM users
     WHERE LOWER(email) = LOWER($1)
        OR phone = $2
     ORDER BY created_at ASC
     LIMIT 1`,
    [email, phone]
  );
  const existingUser = existing.rows[0] || null;
  const existingProfile = existingUser?.profile_data && typeof existingUser.profile_data === 'object'
    ? existingUser.profile_data
    : {};
  const alreadyProvisioned = Boolean(existingProfile.broker_account_provisioned_at);
  // Someone who signed up on the website already has a password: never replace
  // it with a temporary one just because staff approved them.
  const hasOwnPassword = Boolean(existingUser?.password_hash);
  const temporaryPassword = alreadyProvisioned || hasOwnPassword ? '' : generateBrokerTemporaryPassword();
  const passwordHash = temporaryPassword ? await bcrypt.hash(temporaryPassword, 12) : null;
  const { firstName, lastName } = splitBrokerName(agent.full_name);
  const nowIso = new Date().toISOString();
  const profilePatch = {
    ...existingProfile,
    audience: 'agent',
    account_kind: 'agent',
    broker_review_status: pendingVerification ? 'pending_verification' : 'approved',
    broker_account_status: pendingVerification ? 'invited' : 'approved',
    broker_agent_id: agent.id,
    makaug_agent_number: agent.makaug_agent_number || '',
    broker_company: agent.company_name || '',
    agent_company: agent.company_name || '',
    agent_districts: Array.isArray(agent.districts_covered) ? agent.districts_covered.join(', ') : '',
    agent_specialities: Array.isArray(agent.specializations) ? agent.specializations.join(', ') : '',
    agent_experience_years: Number(agent.experience_years || 0) || 0,
    national_id_number: agent.nin || existingProfile.national_id_number || '',
    national_id_expiry_date: agent.id_expiry_date || existingProfile.national_id_expiry_date || '',
    broker_identity_document_uploaded: Boolean(agent.identity_document_url),
    broker_identity_document_name: agent.identity_document_name || '',
    broker_identity_document_uploaded_at: agent.identity_document_uploaded_at || '',
    broker_privacy_consent_accepted: agent.privacy_consent_accepted === true,
    broker_data_retention_notice_accepted: agent.data_retention_notice_accepted === true,
    broker_verification_reason: agent.verification_reason || '',
    approved_by_admin: !pendingVerification,
    broker_approved_at: pendingVerification ? (existingProfile.broker_approved_at || '') : nowIso,
    broker_invited_at: pendingVerification ? (existingProfile.broker_invited_at || nowIso) : (existingProfile.broker_invited_at || ''),
    broker_phone_verification_required: false,
    broker_manual_phone_review_required: pendingVerification,
    broker_identity_verification_required: pendingVerification,
    broker_account_provisioned_at: existingProfile.broker_account_provisioned_at || nowIso,
    force_password_change: Boolean(temporaryPassword) || existingProfile.force_password_change === true
  };

  let saved;
  if (existingUser) {
    const updated = await db.query(
      `UPDATE users
       SET first_name = $2,
           last_name = $3,
           phone = $4,
           email = $5,
           role = 'agent_broker',
           password_hash = CASE WHEN $6::text IS NULL THEN password_hash ELSE $6 END,
           phone_verified = CASE WHEN $8::boolean THEN phone_verified ELSE TRUE END,
           status = 'active',
           preferred_contact_channel = 'whatsapp',
           profile_data = COALESCE(profile_data, '{}'::jsonb) || $7::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, first_name, last_name, phone, email, role, status, phone_verified, preferred_language, profile_data, created_at, updated_at`,
      [
        existingUser.id,
        firstName,
        lastName,
        phone,
        email,
        passwordHash,
        JSON.stringify(profilePatch),
        pendingVerification
      ]
    );
    saved = updated.rows[0];
  } else {
    const inserted = await db.query(
      `INSERT INTO users (
        first_name,
        last_name,
        phone,
        email,
        role,
        password_hash,
        phone_verified,
        status,
        marketing_opt_in,
        weekly_tips_opt_in,
        preferred_contact_channel,
        preferred_language,
        profile_data
      ) VALUES ($1,$2,$3,$4,'agent_broker',$5,$7::boolean,'active',TRUE,TRUE,'whatsapp','en',$6::jsonb)
      RETURNING id, first_name, last_name, phone, email, role, status, phone_verified, preferred_language, profile_data, created_at, updated_at`,
      [
        firstName,
        lastName,
        phone,
        email,
        passwordHash,
        JSON.stringify(profilePatch),
        !pendingVerification
      ]
    );
    saved = inserted.rows[0];
  }

  await db.query(
    `UPDATE agents
     SET user_id = $2,
         approved_user_id = $2,
         approved_at = CASE WHEN $3::boolean THEN approved_at ELSE COALESCE(approved_at, NOW()) END,
         updated_at = NOW()
     WHERE id = $1`,
    [agent.id, saved.id, pendingVerification]
  );

  const siteUrl = String(process.env.PUBLIC_BASE_URL || process.env.APP_BASE_URL || 'https://makaug.com').replace(/\/$/, '');
  const dashboardUrl = `${siteUrl}/broker-dashboard`;
  const supportUrl = getSupportWhatsappUrl();
  let emailDelivery = { sent: false, reason: 'email_provider_missing' };
  if (emailProviderConfigured()) {
    const sendBrokerAccessEmail = pendingVerification ? sendBrokerInvitationEmail : sendBrokerApprovalEmail;
    emailDelivery = await sendBrokerAccessEmail({
      to: email,
      firstName,
      agent,
      temporaryPassword,
      dashboardUrl,
      supportUrl
    });
  }
  const emailStatus = emailProviderConfigured()
    ? notificationStatusFromDelivery(emailDelivery)
    : 'provider_missing';

  await logEmailEvent(db, {
    eventType: pendingVerification ? 'broker_account_invited' : 'broker_account_approved',
    recipientUserId: saved.id,
    recipientEmail: email,
    recipientRole: 'agent_broker',
    templateKey: pendingVerification
      ? (temporaryPassword ? 'broker_account_invited_temp_password' : 'broker_account_invited_existing_login')
      : (temporaryPassword ? 'broker_account_approved_temp_password' : 'broker_account_approved_existing_login'),
    subject: pendingVerification
      ? 'Your makaug.com broker profile is ready to complete'
      : (temporaryPassword ? 'Your makaug.com broker account is ready' : 'Your makaug.com broker account has been approved'),
    language: saved.preferred_language || 'en',
    status: emailStatus,
    provider: emailDelivery.provider || null,
    providerMessageId: emailDelivery.id || null,
    failureReason: emailDelivery.error || emailDelivery.reason || null,
    sentAt: emailDelivery.sent ? new Date() : null
  });
  await logNotification(db, {
    userId: saved.id,
    recipientPhone: phone,
    recipientEmail: email,
    channel: 'email',
    type: pendingVerification ? 'broker_account_invited' : 'broker_account_approved',
    status: emailStatus,
    failureReason: emailDelivery.error || emailDelivery.reason || null,
    payloadSummary: {
      agent_id: agent.id,
      makaug_agent_number: agent.makaug_agent_number || null,
      temporary_password_issued: Boolean(temporaryPassword),
      provider_configured: emailProviderConfigured(),
      dashboard_url: dashboardUrl
    }
  });
  await writeAudit(pendingVerification ? 'broker_account_invited' : 'broker_account_provisioned', {
    agent_id: agent.id,
    makaug_agent_number: agent.makaug_agent_number || null,
    user_id: saved.id,
    temporary_password_issued: Boolean(temporaryPassword),
    email_status: emailStatus
  }, adminActorId(req || {}));

  return {
    status: 'provisioned',
    user_id: saved.id,
    email_status: emailStatus,
    temporary_password_issued: Boolean(temporaryPassword),
    force_password_change: Boolean(profilePatch.force_password_change),
    pending_verification: pendingVerification
  };
}

function escapeHtml(value = '') {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function buildFieldAgentProvisionEmail({ firstName, fieldAgentCode, pin, territory, payoutRateUgx, dashboardUrl, supportUrl }) {
  const safeFirstName = firstName || 'there';
  const safePayoutRate = Number(payoutRateUgx || ACTIVE_FIELD_AGENT_DEFAULT_PAYOUT);
  const text = [
    `Hello ${safeFirstName},`,
    '',
    'You have been registered as a makaug.com Field Agent.',
    '',
    `Field Agent ID: ${fieldAgentCode}`,
    `4-digit PIN: ${pin}`,
    `Territory: ${territory || 'Uganda'}`,
    `Payout per approved listing: USh ${safePayoutRate.toLocaleString('en-UG')}`,
    `Payout schedule: every ${FIELD_AGENT_PAYOUT_DAY}, based on approved listings from the previous week.`,
    '',
    'Keep your PIN private. Use your Field Agent ID and PIN to sign in, track approved listings, see rejected listings, contest rejections, download payout slips, and read training resources.',
    `Open your dashboard: ${dashboardUrl}`,
    `WhatsApp Operations: ${supportUrl}`,
    '',
    'Welcome aboard.'
  ].join('\n');
  const html = `<!doctype html>
<html>
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Your makaug.com Field Agent access</title></head>
  <body style="margin:0;background:#eff6ff;font-family:Arial,Helvetica,sans-serif;color:#111827;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px;background:#eff6ff;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:680px;background:#ffffff;border:1px solid #bfdbfe;border-radius:22px;overflow:hidden;">
          <tr><td style="padding:30px;background:linear-gradient(135deg,#0f3b6d,#2563eb,#22c55e);color:#ffffff;">
            <div style="font-size:28px;font-weight:900;"><span>makaug</span><span style="color:#f8d767;">.com</span></div>
            <div style="margin-top:8px;font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#dbeafe;">Field Agent access</div>
            <h1 style="margin:18px 0 0;font-size:27px;line-height:1.2;">Welcome ${escapeHtml(safeFirstName)}, your Field Agent account is ready.</h1>
          </td></tr>
          <tr><td style="padding:28px;">
            <div style="border:1px solid #bfdbfe;background:#eff6ff;border-radius:18px;padding:16px;margin-bottom:18px;">
              <div style="font-size:13px;color:#1e3a8a;font-weight:900;text-transform:uppercase;">Private sign-in details</div>
              <div style="font-size:24px;font-weight:900;color:#111827;margin-top:8px;">${escapeHtml(fieldAgentCode)}</div>
              <div style="font-size:16px;color:#111827;margin-top:8px;">PIN: <strong>${escapeHtml(pin)}</strong></div>
              <div style="font-size:13px;color:#475569;margin-top:8px;">Keep this PIN private. makaug.com admin will never ask you to post it publicly.</div>
              <div style="font-size:13px;color:#475569;margin-top:8px;">Payout: <strong>USh ${safePayoutRate.toLocaleString('en-UG')}</strong> per approved listing, reviewed every ${FIELD_AGENT_PAYOUT_DAY}.</div>
            </div>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td style="width:50%;padding:7px;"><div style="border:1px solid #dcfce7;background:#f0fdf4;border-radius:16px;padding:14px;"><strong>Track listings</strong><br><span style="font-size:13px;color:#4b5563;">See submitted, approved, pending, and rejected listings linked to your Field Agent ID.</span></div></td>
                <td style="width:50%;padding:7px;"><div style="border:1px solid #dcfce7;background:#f0fdf4;border-radius:16px;padding:14px;"><strong>Payout slips</strong><br><span style="font-size:13px;color:#4b5563;">Download weekly and monthly payment slips from your dashboard.</span></div></td>
              </tr>
              <tr>
                <td style="width:50%;padding:7px;"><div style="border:1px solid #dcfce7;background:#f0fdf4;border-radius:16px;padding:14px;"><strong>Training</strong><br><span style="font-size:13px;color:#4b5563;">Preview and download the welcome pack, training deck, contract, and FAQs.</span></div></td>
                <td style="width:50%;padding:7px;"><div style="border:1px solid #dcfce7;background:#f0fdf4;border-radius:16px;padding:14px;"><strong>Support</strong><br><span style="font-size:13px;color:#4b5563;">Use WhatsApp Operations for listing, rejection, contract, or payout help.</span></div></td>
              </tr>
            </table>
            <div style="margin-top:22px;">
              <a href="${escapeHtml(dashboardUrl)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:13px;padding:14px 18px;font-size:14px;font-weight:900;margin-right:8px;">Open Field Agent dashboard</a>
              <a href="${escapeHtml(supportUrl)}" style="display:inline-block;background:#ecfdf3;color:#166534;text-decoration:none;border:1px solid #bbf7d0;border-radius:13px;padding:13px 16px;font-size:14px;font-weight:900;">WhatsApp Operations</a>
            </div>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
  return { text, html };
}

function buildFieldAgentPaymentEmail({ firstName, fieldAgentCode, amountUgx, paymentReference, paymentMethod, paidAt, receiptHref, dashboardUrl }) {
  const safeFirstName = firstName || 'there';
  const safeAmount = Number(amountUgx || 0);
  const methodLabel = cleanText(paymentMethod || 'mobile_money').replace(/_/g, ' ');
  const text = [
    `Hello ${safeFirstName},`,
    '',
    'A makaug.com Field Agent payment has been recorded for your account.',
    '',
    `Field Agent ID: ${fieldAgentCode}`,
    `Amount: USh ${safeAmount.toLocaleString('en-UG')}`,
    `Payment method: ${methodLabel}`,
    `Payment reference: ${paymentReference}`,
    `Payment date: ${paidAt}`,
    receiptHref ? `Receipt/proof: ${receiptHref}` : '',
    '',
    `You can also see this payment inside your dashboard: ${dashboardUrl}`,
    '',
    'Thank you for your field work.'
  ].filter(Boolean).join('\n');
  const html = `<!doctype html>
<html>
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>makaug.com Field Agent payment</title></head>
  <body style="margin:0;background:#fffbeb;font-family:Arial,Helvetica,sans-serif;color:#111827;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px;background:#fffbeb;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border:1px solid #fde68a;border-radius:22px;overflow:hidden;">
          <tr><td style="padding:26px;background:linear-gradient(135deg,#14532d,#15803d,#f59e0b);color:#ffffff;">
            <div style="font-size:26px;font-weight:900;"><span>makaug</span><span style="color:#fde68a;">.com</span></div>
            <h1 style="margin:16px 0 0;font-size:25px;line-height:1.2;">Payment recorded for ${escapeHtml(safeFirstName)}</h1>
          </td></tr>
          <tr><td style="padding:26px;">
            <div style="border:1px solid #fde68a;background:#fffbeb;border-radius:18px;padding:16px;">
              <div style="font-size:13px;color:#92400e;font-weight:900;text-transform:uppercase;">Field Agent payment</div>
              <div style="font-size:28px;font-weight:900;color:#14532d;margin-top:8px;">USh ${safeAmount.toLocaleString('en-UG')}</div>
              <div style="font-size:14px;color:#374151;margin-top:10px;">Reference: <strong>${escapeHtml(paymentReference)}</strong></div>
              <div style="font-size:14px;color:#374151;margin-top:6px;">Method: <strong>${escapeHtml(methodLabel)}</strong></div>
              <div style="font-size:14px;color:#374151;margin-top:6px;">Date: <strong>${escapeHtml(paidAt)}</strong></div>
            </div>
            <div style="margin-top:22px;">
              <a href="${escapeHtml(dashboardUrl)}" style="display:inline-block;background:#15803d;color:#ffffff;text-decoration:none;border-radius:13px;padding:14px 18px;font-size:14px;font-weight:900;margin-right:8px;">Open dashboard</a>
              ${receiptHref ? `<a href="${escapeHtml(receiptHref)}" style="display:inline-block;background:#fffbeb;color:#92400e;text-decoration:none;border:1px solid #fde68a;border-radius:13px;padding:13px 16px;font-size:14px;font-weight:900;">View receipt</a>` : ''}
            </div>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
  return { text, html };
}

function anyEnv(keys = []) {
  return keys.some((key) => envSet(key));
}

function smsProviderWarnings() {
  return ['SMS is disabled (not used). Phone verification codes go on WhatsApp, then by email.'];
}

function missingSmsEnv() {
  return [];
}

function mediaStorageProvider() {
  return String(process.env.MEDIA_STORAGE_PROVIDER || 'local').trim().toLowerCase();
}

function mediaStorageRequiredEnv(provider = mediaStorageProvider()) {
  if (provider === 's3') {
    return ['MEDIA_STORAGE_PROVIDER', 'S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'];
  }
  if (provider === 's3_presigned') {
    return ['MEDIA_STORAGE_PROVIDER', 'S3_PRESIGN_ENDPOINT'];
  }
  if (provider === 'supabase') {
    return ['MEDIA_STORAGE_PROVIDER', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_STORAGE_BUCKET'];
  }
  return ['MEDIA_STORAGE_PROVIDER', 'S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'];
}

function missingMediaStorageEnv() {
  const provider = mediaStorageProvider();
  if (provider === 'local') return mediaStorageRequiredEnv('s3');
  if (!['s3', 's3_presigned', 'supabase'].includes(provider)) return ['MEDIA_STORAGE_PROVIDER'];
  return missingEnv(mediaStorageRequiredEnv(provider));
}

function mediaStorageConfigured() {
  const provider = mediaStorageProvider();
  return ['s3', 's3_presigned', 'supabase'].includes(provider) && missingMediaStorageEnv().length === 0;
}

function backupStorageProvider() {
  return process.env.DATA_BACKUP_BUCKET ? 's3' : 'missing';
}
function backupStorageRequiredEnv() {
  return ['DATA_BACKUP_BUCKET', 'DATA_BACKUP_PREFIX', 'DATA_BACKUP_LOCAL_PATHS', 'S3_ENDPOINT', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'];
}

function missingBackupStorageEnv() {
  return missingEnv(backupStorageRequiredEnv());
}

function backupStorageConfigured() {
  return storageEnvConfigured({ bucket: process.env.DATA_BACKUP_BUCKET }) && missingBackupStorageEnv().length === 0;}

const META_WHATSAPP_REQUIRED_ENV = [
  'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_VERIFY_TOKEN',
  'WHATSAPP_APP_SECRET'
];

function metaWhatsappConfigured() {
  return META_WHATSAPP_REQUIRED_ENV.every((key) => envSet(key));
}

function whatsappWebBridgeConfigured() {
  return String(process.env.WHATSAPP_WEB_BRIDGE_ENABLED || '').trim().toLowerCase() === 'true'
    && envSet('WHATSAPP_WEB_BRIDGE_TOKEN');
}

function twilioWhatsappConfigured() {
  const hasSender = envSet('TWILIO_WHATSAPP_FROM')
    || envSet('TWILIO_FROM_WHATSAPP')
    || envSet('WHATSAPP_FROM');
  return envSet('TWILIO_ACCOUNT_SID') && envSet('TWILIO_AUTH_TOKEN') && hasSender;
}

function whatsappTestTransportConfigured() {
  return String(process.env.WHATSAPP_DELIVERY_MODE || '').trim().toLowerCase() === 'test';
}

function whatsappProviderConfigured() {
  return whatsappTestTransportConfigured()
    || metaWhatsappConfigured()
    || whatsappWebBridgeConfigured()
    || twilioWhatsappConfigured();
}

function missingWhatsappEnv() {
  const deliveryMode = String(process.env.WHATSAPP_DELIVERY_MODE || '').trim().toLowerCase();
  if (deliveryMode === 'test') return [];
  const hasMetaSignal = deliveryMode === 'provider'
    || META_WHATSAPP_REQUIRED_ENV.some((key) => envSet(key));
  const hasBridgeSignal = deliveryMode === 'web_bridge'
    || envSet('WHATSAPP_WEB_BRIDGE_ENABLED')
    || envSet('WHATSAPP_WEB_BRIDGE_TOKEN');
  const hasTwilioSignal = deliveryMode === 'twilio'
    || envSet('TWILIO_WHATSAPP_FROM')
    || envSet('TWILIO_FROM_WHATSAPP')
    || envSet('WHATSAPP_FROM');

  if (hasMetaSignal) return missingEnv(META_WHATSAPP_REQUIRED_ENV);
  if (hasBridgeSignal) {
    const missing = [];
    if (String(process.env.WHATSAPP_WEB_BRIDGE_ENABLED || '').trim().toLowerCase() !== 'true') {
      missing.push('WHATSAPP_WEB_BRIDGE_ENABLED');
    }
    if (!envSet('WHATSAPP_WEB_BRIDGE_TOKEN')) missing.push('WHATSAPP_WEB_BRIDGE_TOKEN');
    return missing;
  }
  if (hasTwilioSignal) {
    const missing = [];
    if (!envSet('TWILIO_ACCOUNT_SID')) missing.push('TWILIO_ACCOUNT_SID');
    if (!envSet('TWILIO_AUTH_TOKEN')) missing.push('TWILIO_AUTH_TOKEN');
    if (!envSet('TWILIO_WHATSAPP_FROM') && !envSet('TWILIO_FROM_WHATSAPP') && !envSet('WHATSAPP_FROM')) {
      missing.push('TWILIO_WHATSAPP_FROM');
    }
    return missing;
  }
  return [...META_WHATSAPP_REQUIRED_ENV];
}

function providerConfigured(provider) {
  const keyGroups = {
    email: ['RESEND_API_KEY', 'SMTP_HOST', 'MAIL_WEBHOOK_URL', 'MS_GRAPH_CLIENT_ID'],
    google_places: ['GOOGLE_MAPS_API_KEY', 'PUBLIC_GOOGLE_MAPS_API_KEY'],
    openai_llm: ['OPENAI_API_KEY', 'LLM_API_KEY', 'OLLAMA_BASE_URL'],
    payment_link: ['PAYMENT_LINK_BASE_URL', 'PAYMENT_PROVIDER_API_KEY', 'PAYMENT_PROVIDER_WEBHOOK_SECRET'],
    backups: ['DATA_BACKUP_BUCKET', 'DATA_BACKUP_PREFIX', 'DATA_BACKUP_LOCAL_PATHS', 'S3_ENDPOINT', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'],
    public_base_url: ['PUBLIC_BASE_URL', 'APP_BASE_URL']
  };
  if (provider === 'sms') return false;
  if (provider === 'whatsapp') return whatsappProviderConfigured();
  if (provider === 'media_storage') return mediaStorageConfigured();
  if (provider === 'backups') return backupStorageConfigured();
  return anyEnv(keyGroups[provider] || []);
}

function providerEnvKeys(provider) {
  const keyGroups = {
    email: ['RESEND_API_KEY', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'EMAIL_FROM'],
    whatsapp: ['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_APP_SECRET', 'WHATSAPP_WEB_BRIDGE_ENABLED', 'WHATSAPP_WEB_BRIDGE_TOKEN', 'TWILIO_ACCOUNT_SID'],
    sms: [],
    media_storage: mediaStorageRequiredEnv(),
    google_places: ['GOOGLE_MAPS_API_KEY', 'PUBLIC_GOOGLE_MAPS_API_KEY'],
    openai_llm: ['OPENAI_API_KEY', 'LLM_PROVIDER', 'LLM_API_KEY', 'OLLAMA_BASE_URL'],
    payment_link: ['PAYMENT_LINK_BASE_URL', 'PAYMENT_PROVIDER_API_KEY', 'PAYMENT_PROVIDER_WEBHOOK_SECRET'],
    backups: backupStorageRequiredEnv(),
    super_admin: ['SUPER_ADMIN_EMAIL', 'SUPER_ADMIN_INITIAL_PASSWORD', 'DATABASE_URL', 'JWT_SECRET'],
    public_base_url: ['PUBLIC_BASE_URL', 'APP_BASE_URL']
  };
  return keyGroups[provider] || [];
}

function missingEnv(keys = []) {
  return keys.filter((key) => !envSet(key));
}

function missingProviderEnv(provider) {
  if (provider === 'sms') return missingSmsEnv();
  if (provider === 'whatsapp') return missingWhatsappEnv();
  if (provider === 'media_storage') return missingMediaStorageEnv();
  if (provider === 'backups') return missingBackupStorageEnv();
  return missingEnv(providerEnvKeys(provider));
}

const ADMIN_DASHBOARD_CACHE_TTL_MS = 15000;
const ADMIN_REVIEW_QUEUE_CACHE_TTL_MS = 8000;
const ADMIN_SAFE_QUERY_TIMEOUT_MS = 3500;
const ADMIN_REVIEW_QUEUE_QUERY_TIMEOUT_MS = Math.max(
  1000,
  Number(process.env.ADMIN_REVIEW_QUEUE_QUERY_TIMEOUT_MS || 4000)
);
const ADMIN_REVIEW_QUEUE_ACQUIRE_TIMEOUT_MS = Math.max(
  250,
  Number(process.env.ADMIN_REVIEW_QUEUE_ACQUIRE_TIMEOUT_MS || 3000)
);
const adminDashboardResponseCache = new Map();
let adminSummaryLastKnownGoodPayload = null;

function clearAdminReviewQueueCache() {
  for (const cacheKey of adminDashboardResponseCache.keys()) {
    const key = String(cacheKey);
    if (
      key.includes('admin-review-queue-v')
      || key.includes('admin-command-centre-v')
      || key.includes('admin-summary-v')
      || key.includes('admin-actionable-review-count-v')
    ) {
      adminDashboardResponseCache.delete(cacheKey);
    }
  }
}

function cloneJson(value) {
  if (value == null) return value;
  return JSON.parse(JSON.stringify(value));
}

function hasUsefulAdminSummaryNumbers(payload = {}) {
  const properties = payload?.data?.properties || {};
  return Number(properties.public_live || 0) > 0
    || Number(properties.approved || 0) > 0
    || Number(properties.total || 0) > 0;
}

function rememberAdminSummaryLastKnownGood(payload = {}) {
  if (payload?.meta?.partial || payload?.meta?.stale || !hasUsefulAdminSummaryNumbers(payload)) return payload;
  adminSummaryLastKnownGoodPayload = cloneJson(payload);
  return payload;
}

function buildAdminSummaryLastKnownGoodPayload(error, source = 'admin_summary_last_known_good') {
  if (!adminSummaryLastKnownGoodPayload) return null;
  const payload = cloneJson(adminSummaryLastKnownGoodPayload);
  payload.meta = {
    ...(payload.meta || {}),
    cache: source,
    stale: true,
    partial: true,
    fallback_reason: adminSummaryFallbackReason(error),
    generated_at: new Date().toISOString(),
    last_known_good_generated_at: payload.meta?.generated_at || null
  };
  if (payload.data?.properties) {
    payload.data.properties = {
      ...payload.data.properties,
      _fallback_reason: adminSummaryFallbackReason(error)
    };
  }
  return payload;
}

function adminCacheEntryIsFresh(entry) {
  return entry?.value && Number(entry.expiresAt || 0) > Date.now();
}

async function adminCachedPayload(cacheKey, ttlMs, producer) {
  const existing = adminDashboardResponseCache.get(cacheKey);
  if (adminCacheEntryIsFresh(existing)) return existing.value;
  if (existing?.promise) return existing.promise;

  const promise = Promise.resolve()
    .then(producer)
    .then((value) => {
      if (String(cacheKey).startsWith('admin-summary') && value?.meta?.partial) {
        if (existing?.value && !existing.value?.meta?.partial) {
          const stalePayload = cloneJson(existing.value);
          stalePayload.meta = {
            ...(stalePayload.meta || {}),
            cache: `${cacheKey}_last_known_good`,
            stale: true,
            partial: true,
            fallback_reason: value.meta.fallback_reason || 'partial_query_fallback',
            generated_at: new Date().toISOString(),
            last_known_good_generated_at: stalePayload.meta?.generated_at || null
          };
          adminDashboardResponseCache.set(cacheKey, {
            value: stalePayload,
            expiresAt: Date.now() + Math.max(1000, Math.min(Number(ttlMs) || ADMIN_DASHBOARD_CACHE_TTL_MS, 5000))
          });
          return stalePayload;
        }
        adminDashboardResponseCache.delete(cacheKey);
        return value;
      }
      adminDashboardResponseCache.set(cacheKey, {
        value,
        expiresAt: Date.now() + Math.max(1000, Number(ttlMs) || ADMIN_DASHBOARD_CACHE_TTL_MS)
      });
      return value;
    })
    .catch((error) => {
      if (existing?.value) {
        const stalePayload = cloneJson(existing.value);
        stalePayload.meta = {
          ...(stalePayload.meta || {}),
          cache: `${cacheKey}_stale`,
          stale: true,
          partial: true,
          fallback_reason: adminSafeQueryFallbackReason(error) || error?.code || 'query_failed',
          generated_at: new Date().toISOString(),
          last_known_good_generated_at: stalePayload.meta?.generated_at || null
        };
        adminDashboardResponseCache.set(cacheKey, {
          value: stalePayload,
          expiresAt: Date.now() + Math.max(1000, Math.min(Number(ttlMs) || ADMIN_DASHBOARD_CACHE_TTL_MS, 5000))
        });
        return stalePayload;
      }
      adminDashboardResponseCache.delete(cacheKey);
      throw error;
    });

  adminDashboardResponseCache.set(cacheKey, { promise, expiresAt: 0 });
  return promise;
}

function adminSafeQueryFallbackReason(error) {
  if (['42P01', '42703', '42704'].includes(error?.code)) return error.code;
  if (error?.code === '57014') return 'statement_timeout';
  if (error?.code === 'POOL_TIMEOUT') return 'pool_timeout';
  if (/statement timeout|canceling statement/i.test(String(error?.message || ''))) return 'statement_timeout';
  if (/client acquisition timed out|connection timeout|timeout exceeded/i.test(String(error?.message || ''))) return 'pool_timeout';
  return '';
}

async function adminTimedQuery(sql, values = [], timeoutMs = ADMIN_SAFE_QUERY_TIMEOUT_MS, extra = {}) {
  let acquireTimedOut = false;
  const acquireTimeoutMs = Math.max(250, Math.min(
    Number(timeoutMs) || ADMIN_SAFE_QUERY_TIMEOUT_MS,
    Number(extra.acquireTimeoutMs) || 900
  ));
  const clientPromise = db.getClient().then((client) => {
    if (acquireTimedOut) {
      client.release();
      return null;
    }
    return client;
  });
  const timeoutPromise = new Promise((_, reject) => {
    setTimeout(() => {
      acquireTimedOut = true;
      if (typeof db.notePoolTimeout === 'function') db.notePoolTimeout(typeof db.isStaffWork === 'function' && db.isStaffWork() ? 'staff' : 'public', 'admin_query');
      const error = new Error('Database client acquisition timed out');
      error.code = 'POOL_TIMEOUT';
      reject(error);
    }, acquireTimeoutMs);
  });
  const client = await Promise.race([clientPromise, timeoutPromise]);
  if (!client) {
    const error = new Error('Database client acquisition timed out');
    error.code = 'POOL_TIMEOUT';
    throw error;
  }
  try {
    await client.query('BEGIN');
    await client.query('SELECT set_config($1, $2, true)', [
      'statement_timeout',
      `${Math.max(250, Number(timeoutMs) || ADMIN_SAFE_QUERY_TIMEOUT_MS)}ms`
    ]);
    const result = await client.query(sql, values);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}
    throw error;
  } finally {
    client.release();
  }
}

async function safeOne(sql, values = [], fallback = {}, options = {}) {
  try {
    const result = options.timeoutMs === 0
      ? await db.query(sql, values)
      : await adminTimedQuery(sql, values, options.timeoutMs || ADMIN_SAFE_QUERY_TIMEOUT_MS, options);
    return result.rows[0] || fallback;
  } catch (error) {
    const fallbackReason = adminSafeQueryFallbackReason(error);
    if (fallbackReason) return { ...fallback, _fallback_reason: fallbackReason };
    throw error;
  }
}

async function safeRows(sql, values = [], options = {}) {
  try {
    const result = options.timeoutMs === 0
      ? await db.query(sql, values)
      : await adminTimedQuery(sql, values, options.timeoutMs || ADMIN_SAFE_QUERY_TIMEOUT_MS, options);
    return result.rows || [];
  } catch (error) {
    if (adminSafeQueryFallbackReason(error)) return [];
    throw error;
  }
}

async function safeCount(sql, values = [], options = {}) {
  const row = await safeOne(sql, values, { total: 0 }, options);
  return Number(row.total || 0);
}

const ADMIN_COMMAND_CENTRE_METRIC_CONCURRENCY = 4;
let adminCommandCentreMetricActive = 0;
const adminCommandCentreMetricWaiters = [];

async function withAdminCommandCentreMetricSlot(producer) {
  if (adminCommandCentreMetricActive >= ADMIN_COMMAND_CENTRE_METRIC_CONCURRENCY) {
    await new Promise((resolve) => adminCommandCentreMetricWaiters.push(resolve));
  }
  adminCommandCentreMetricActive += 1;
  try {
    return await producer();
  } finally {
    adminCommandCentreMetricActive = Math.max(0, adminCommandCentreMetricActive - 1);
    const next = adminCommandCentreMetricWaiters.shift();
    if (next) next();
  }
}

async function adminCommandCentreMetric(key, producer, fallback = 0) {
  try {
    return {
      key,
      value: Number(await withAdminCommandCentreMetricSlot(producer)) || 0,
      fallback_reason: null
    };
  } catch (error) {
    const fallbackReason = adminSummaryFallbackReason(error);
    logger.warn('Admin command-centre metric fell back after query failure', {
      metric: key,
      reason: fallbackReason,
      code: error?.code,
      message: error?.message
    });
    return {
      key,
      value: Number(fallback) || 0,
      fallback_reason: fallbackReason
    };
  }
}

async function adminActionableReviewQueueCount({ timeoutMs = ADMIN_SAFE_QUERY_TIMEOUT_MS } = {}) {
  const payload = await adminCachedPayload('admin-actionable-review-count-v2-authoritative-status', ADMIN_DASHBOARD_CACHE_TTL_MS, async () => {
    const result = await adminTimedQuery(
      `SELECT COUNT(*)::int AS total
       FROM properties p
       WHERE ${adminActionableReviewQueueWhere('p')}`,
      [],
      timeoutMs
    );
    return {
      total: Number(result.rows[0]?.total || 0),
      status_precedence: 'final_property_status_overrides_stale_moderation_stage'
    };
  });
  return Number(payload?.total || 0);
}

function adminSummaryFallbackReason(error) {
  return adminSafeQueryFallbackReason(error) || error?.code || 'query_failed';
}

async function adminSummaryOne(sql, values = [], fallback = {}, options = {}) {
  try {
    return await safeOne(sql, values, fallback, options);
  } catch (error) {
    const fallbackReason = adminSummaryFallbackReason(error);
    logger.warn('Admin summary widget fell back after query failure', {
      reason: fallbackReason,
      code: error?.code,
      message: error?.message
    });
    return { ...fallback, _fallback_reason: fallbackReason };
  }
}

async function adminSummaryRows(sql, values = [], options = {}) {
  try {
    return await safeRows(sql, values, options);
  } catch (error) {
    logger.warn('Admin summary list widget fell back after query failure', {
      reason: adminSummaryFallbackReason(error),
      code: error?.code,
      message: error?.message
    });
    return [];
  }
}

function adminNullableSummaryRow(row = {}) {
  if (!row?._fallback_reason) return row;
  return Object.fromEntries(Object.entries(row).map(([key, value]) => (
    key.startsWith('_') ? [key, value] : [key, null]
  )));
}

function zeroPublicInventorySummary() {
  return normalizePublicOpportunitySummary({});
}

async function safePublicInventorySummaryForAdmin() {
  try {
    return await loadPublicOpportunitySummary({ timeoutMs: 750 });
  } catch (error) {
    return {
      summary: zeroPublicInventorySummary(),
      meta: {
        marker: PUBLIC_INVENTORY_METRICS_MARKER,
        cache: 'fallback',
        fallback_reason: error?.code === '57014'
          ? 'statement_timeout'
          : error?.code === 'POOL_TIMEOUT' ? 'pool_timeout' : 'query_failed'
      }
    };
  }
}

async function loadAdminCoreSummarySnapshot() {
  return adminSummaryOne(
    `SELECT
       (SELECT COUNT(*)::int FROM agents) AS agents_total,
       (SELECT COUNT(*)::int FROM agents WHERE status = 'pending') AS agents_pending,
       (SELECT COUNT(*)::int FROM agents WHERE status = 'approved') AS agents_approved,
       (SELECT COUNT(*)::int FROM report_listings) AS reports_total,
       (SELECT COUNT(*)::int FROM report_listings WHERE status = 'open') AS reports_open,
       (SELECT COUNT(*)::int FROM property_requests) AS property_requests_total,
       (SELECT COUNT(*)::int FROM property_inquiries) AS inquiries_total,
       (SELECT COUNT(*)::int FROM users) AS users_total,
       (SELECT COUNT(*)::int FROM users WHERE status = 'active') AS users_active,
       (SELECT COUNT(*)::int FROM users WHERE status = 'suspended') AS users_suspended,
       (SELECT COUNT(*)::int FROM users WHERE phone_verified = TRUE) AS users_phone_verified,
       (SELECT COUNT(*)::int FROM users WHERE weekly_tips_opt_in = TRUE) AS users_weekly_tips_opt_in,
       (SELECT COUNT(*)::int FROM users WHERE marketing_opt_in = TRUE) AS users_marketing_opt_in,
       (SELECT COUNT(*)::int FROM users WHERE oauth_provider IS NOT NULL) AS users_social_linked`,
    [],
    {},
    { timeoutMs: 1200 }
  );
}

// King's traffic figures count real visitors: not our team, not robots (29 Dec 2026).
const ADMIN_COUNTABLE_EVENT = require('../services/analyticsEventFilter').countableListingViewSql('analytics_events');

async function loadAdminEngagementSummarySnapshot() {
  return adminSummaryOne(
    `SELECT
       COUNT(*) FILTER (WHERE event_name IN ('property_open','property_view'))::int AS property_views,
       COUNT(*) FILTER (WHERE event_name IN ('property_save','property_saved','save_property'))::int AS property_saves,
       COUNT(*) FILTER (WHERE event_name IN ('broker_profile_open','broker_profile_view'))::int AS broker_profile_views,
       COUNT(*) FILTER (WHERE event_name IN ('property_inquiry_submit','property_inquiry'))::int AS property_inquiries,
       COUNT(*) FILTER (WHERE event_name IN ('property_directions_open','directions_open','route_time_view'))::int AS route_events,
       COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '2 days' AND event_name IN ('property_open','property_view') AND ${ADMIN_COUNTABLE_EVENT})::int AS property_views_48h,
       COUNT(DISTINCT client_id) FILTER (WHERE created_at >= NOW() - INTERVAL '2 days' AND event_name IN ('property_open','property_view','page_view','property_search') AND ${ADMIN_COUNTABLE_EVENT})::int AS unique_visitors_48h,
       COUNT(DISTINCT client_id) FILTER (WHERE created_at >= NOW() - INTERVAL '30 minutes' AND event_name IN ('property_open','property_view','page_view','property_search','page_open') AND ${ADMIN_COUNTABLE_EVENT})::int AS unique_visitors_30m,
       COUNT(DISTINCT client_id) FILTER (
         WHERE created_at >= ((NOW() AT TIME ZONE 'Africa/Kampala')::date AT TIME ZONE 'Africa/Kampala')
           AND event_name IN ('property_open','property_view','page_view','property_search','page_open')
           AND ${ADMIN_COUNTABLE_EVENT}
       )::int AS unique_visitors_today,
       COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '2 days' AND event_name IN ('property_save','property_saved','save_property'))::int AS property_saves_48h,
       COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '2 days' AND event_name IN ('property_inquiry_submit','property_inquiry'))::int AS property_inquiries_48h,
       COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '2 days' AND event_name IN ('property_directions_open','directions_open','route_time_view'))::int AS route_events_48h
     FROM analytics_events`,
    [],
    {},
    { timeoutMs: 1200 }
  );
}

async function loadAdminLaunchTrafficSnapshot() {
  return adminSummaryOne(
    `SELECT
       COUNT(*) FILTER (WHERE event_name IN ('property_open','property_view'))::int AS property_views_48h,
       COUNT(DISTINCT client_id) FILTER (WHERE event_name IN ('property_open','property_view','page_view','property_search'))::int AS unique_visitors_48h,
       COUNT(DISTINCT client_id) FILTER (
         WHERE created_at >= NOW() - INTERVAL '30 minutes'
           AND event_name IN ('property_open','property_view','page_view','property_search','page_open')
       )::int AS unique_visitors_30m,
       COUNT(DISTINCT client_id) FILTER (
         WHERE created_at >= ((NOW() AT TIME ZONE 'Africa/Kampala')::date AT TIME ZONE 'Africa/Kampala')
           AND event_name IN ('property_open','property_view','page_view','property_search','page_open')
       )::int AS unique_visitors_today,
       COUNT(*) FILTER (WHERE event_name IN ('property_save','property_saved','save_property'))::int AS property_saves_48h,
       COUNT(*) FILTER (WHERE event_name IN ('property_inquiry_submit','property_inquiry'))::int AS property_inquiries_48h,
       COUNT(*) FILTER (WHERE event_name IN ('property_directions_open','directions_open','route_time_view'))::int AS route_events_48h
     FROM analytics_events
     WHERE created_at >= NOW() - INTERVAL '2 days'
       AND ${ADMIN_COUNTABLE_EVENT}
       AND event_name IN (
         'property_open','property_view','page_view','property_search','page_open',
         'property_save','property_saved','save_property',
         'property_inquiry_submit','property_inquiry',
         'property_directions_open','directions_open','route_time_view'
       )`,
    [],
    {},
    { timeoutMs: 1200 }
  );
}

function adminSummarySlice(snapshot = {}, fields = {}) {
  if (snapshot?._fallback_reason) {
    return Object.fromEntries([
      ...Object.keys(fields).map((key) => [key, null]),
      ['_fallback_reason', snapshot._fallback_reason]
    ]);
  }
  return Object.fromEntries(Object.entries(fields).map(([key, sourceKey]) => [key, Number(snapshot[sourceKey] || 0)]));
}

async function loadAdminPropertiesSummaryFast() {
  const [
    publicInventory,
    totalRow,
    pendingResult,
    statusRow
  ] = await Promise.all([
    safePublicInventorySummaryForAdmin(),
    adminSummaryOne(
      "SELECT GREATEST(COALESCE(reltuples::bigint, 0), 0)::int AS total FROM pg_class WHERE oid = 'properties'::regclass",
      [],
      { total: 0 },
      { timeoutMs: 500 }
    ),
    adminActionableReviewQueueCount({ timeoutMs: 2500 })
      .then((value) => ({ value, fallback_reason: null }))
      .catch((error) => ({ value: null, fallback_reason: adminSummaryFallbackReason(error) })),
    adminSummaryOne(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'approved')::int AS approved,
         COUNT(*) FILTER (
           WHERE ${publicVisibleInventoryWhere('p')}
             AND ${adminFeaturedListingCondition('p')}
         )::int AS public_featured,
         COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected,
         COUNT(*) FILTER (WHERE status = 'hidden')::int AS hidden,
         COUNT(*) FILTER (WHERE status = 'deleted')::int AS deleted,
         COUNT(*) FILTER (WHERE COALESCE(lister_type, 'owner') <> 'agent' AND agent_id IS NULL)::int AS private_listed,
         COUNT(*) FILTER (WHERE COALESCE(lister_type, 'owner') = 'agent' OR agent_id IS NOT NULL)::int AS agent_listed,
         COUNT(*) FILTER (WHERE listing_type IN ('student', 'students') OR students_welcome = TRUE)::int AS student_discoverable
       FROM properties p`,
      [],
      {
        approved: 0,
        public_featured: 0,
        rejected: 0,
        hidden: 0,
        deleted: 0,
        private_listed: 0,
        agent_listed: 0,
        student_discoverable: 0
      },
      { timeoutMs: 2500 }
    )
  ]);
  const total = totalRow?._fallback_reason ? null : Number(totalRow?.total || 0);
  const publicLive = publicInventory?.meta?.fallback_reason
    ? null
    : Number(publicInventory?.summary?.total || 0);
  const statusUnavailable = Boolean(statusRow?._fallback_reason);
  const pending = pendingResult.value;
  const approved = statusUnavailable ? null : Number(statusRow.approved || 0);
  const publicFeatured = statusUnavailable ? null : Number(statusRow.public_featured || 0);
  const rejected = statusUnavailable ? null : Number(statusRow.rejected || 0);
  const hidden = statusUnavailable ? null : Number(statusRow.hidden || 0);
  const deleted = statusUnavailable ? null : Number(statusRow.deleted || 0);
  const privateListed = statusUnavailable ? null : Number(statusRow.private_listed || 0);
  const agentListed = statusUnavailable ? null : Number(statusRow.agent_listed || 0);
  const studentDiscoverable = statusUnavailable ? null : Number(statusRow.student_discoverable || 0);
  const fallbackReasons = [
    totalRow?._fallback_reason,
    publicInventory?.meta?.fallback_reason,
    pendingResult.fallback_reason,
    statusRow?._fallback_reason
  ].filter(Boolean);
  return {
    total,
    pending,
    approved,
    public_live: publicLive,
    public_featured: publicFeatured,
    rejected,
    hidden,
    deleted,
    private: privateListed,
    agent_listed: agentListed,
    student_discoverable: studentDiscoverable,
    approval_rate_pct: total != null && publicLive != null && total > 0 ? Math.round((publicLive / total) * 100) : null,
    rejection_rate_pct: total != null && rejected != null && total > 0 ? Math.round((rejected / total) * 100) : null,
    public_opportunities: publicInventory.summary || null,
    public_count_marker: publicInventory.meta?.marker || PUBLIC_INVENTORY_METRICS_MARKER,
    public_count_cache: publicInventory.meta?.cache || 'unknown',
    ...(fallbackReasons.length ? { _fallback_reason: [...new Set(fallbackReasons)].join(',') } : {})
  };
}

async function buildAdminSummaryFallbackPayload(error) {
  const lastKnownGood = buildAdminSummaryLastKnownGoodPayload(error);
  if (lastKnownGood) return lastKnownGood;

  const publicInventory = await safePublicInventorySummaryForAdmin();
  const publicLive = Number(publicInventory?.summary?.total || 0) || 0;
  const reason = adminSummaryFallbackReason(error);
  const unknownCount = null;
  return {
    ok: true,
    data: {
      properties: {
        total: publicLive || null,
        pending: unknownCount,
        approved: publicLive || null,
        public_live: publicLive || null,
        public_featured: unknownCount,
        rejected: unknownCount,
        hidden: unknownCount,
        deleted: unknownCount,
        private: unknownCount,
        agent_listed: unknownCount,
        student_discoverable: publicLive > 0 ? publicInventory?.summary?.student || 0 : null,
        approval_rate_pct: publicLive ? 100 : null,
        rejection_rate_pct: publicLive ? 0 : null,
        public_opportunities: publicInventory.summary || zeroPublicInventorySummary(),
        public_count_marker: publicInventory.meta?.marker || PUBLIC_INVENTORY_METRICS_MARKER,
        public_count_cache: publicInventory.meta?.cache || 'fallback',
        _fallback_reason: reason
      },
      agents: { total: null, pending: null, approved: null, _fallback_reason: reason },
      users: { total: null, active: null, suspended: null, phone_verified: null, weekly_tips_opt_in: null, marketing_opt_in: null, social_linked: null, _fallback_reason: reason },
      reports: { total: null, open: null, _fallback_reason: reason },
      propertyRequests: { total: null, _fallback_reason: reason },
      inquiries: { total: null, _fallback_reason: reason },
      engagement: { property_views: null, property_saves: null, broker_profile_views: null, property_inquiries: null, route_events: null, _fallback_reason: reason },
      ai_insights: {
        last_48h: { property_views: null, unique_visitors: null, property_saves: null, property_inquiries: null, route_events: null, _fallback_reason: reason },
        top_areas: [],
        top_listing_types: []
      }
    },
    meta: {
      cache: 'admin_summary_route_fallback',
      cache_ttl_ms: ADMIN_DASHBOARD_CACHE_TTL_MS,
      public_count_marker: PUBLIC_INVENTORY_METRICS_MARKER,
      generated_at: new Date().toISOString(),
      partial: true,
      stale: true,
      fallback_reason: reason
    }
  };
}

async function createLaunchAudit(req, action, details = {}) {
  await writeAudit(action, {
    ...details,
    launch_proof: true,
    created_by: 'admin_setup_status'
  }, adminActorId(req));
}

function adminTestEmail() {
  return process.env.SUPER_ADMIN_EMAIL || process.env.SUPPORT_EMAIL || process.env.EMAIL_FROM || `owner@${ACTIVE_BRAND}`;
}

function adminTestPhone() {
  return process.env.SMS_TEST_PHONE || process.env.SUPER_ADMIN_PHONE || process.env.SUPPORT_WHATSAPP || process.env.WHATSAPP_TEST_PHONE || (IS_SOUTH_AFRICA ? '+27821234567' : '+256780863394');
}

function launchTimestamp() {
  return new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
}

async function uploadBackupStorageCanary() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const prefix = normalizeObjectKey(process.env.DATA_BACKUP_PREFIX || 'makaug');
  const payload = Buffer.from(`${JSON.stringify({
    app: 'makaug',
    kind: 'admin_backup_storage_canary',
    created_at: new Date().toISOString(),
    data_backup_local_paths: process.env.DATA_BACKUP_LOCAL_PATHS || null
  }, null, 2)}\n`, 'utf8');

  return uploadBackupBufferToS3({
    bucket: process.env.DATA_BACKUP_BUCKET,
    key: `${prefix}/canary/${stamp}-admin-backup-storage.json`,
    bytes: payload,
    mimeType: 'application/json',
    isPrivate: true
  });
}

async function uploadMediaStorageCanary() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const tinyPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lzv9WQAAAABJRU5ErkJggg==',
    'base64'
  );

  return uploadBufferToS3({
    key: `provider-tests/media-storage/${stamp}-admin-media-storage.png`,
    bytes: tinyPng,
    mimeType: 'image/png'
  });
}

async function createSafeLaunchProperty(req, overrides = {}) {
  const reference = buildListingReference();
  const defaultLocation = IS_SOUTH_AFRICA
    ? {
      district: 'Western Cape', area: 'Sea Point', city: 'Cape Town', country: 'South Africa',
      address: 'Launch proof landmark, Sea Point', latitude: -33.9173, longitude: 18.3844,
      canonical: canonicalizeUgandaLocation('Sea Point', 'Western Cape')
    }
    : {
      district: 'Kampala', area: 'Ntinda', city: 'Kampala', country: 'Uganda',
      address: 'Launch proof landmark, Ntinda', latitude: 0.353, longitude: 32.616,
      canonical: canonicalizeUgandaLocation('Ntinda', 'Kampala')
    };
  const result = await db.query(
    `INSERT INTO properties (
       listing_type, title, description, district, area, address, price,
       bedrooms, bathrooms, property_type, amenities, extra_fields,
       lister_name, lister_phone, lister_email, lister_type, status, source, listed_via
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13,$14,$15,$16,$17,$18,$19)
     RETURNING *`,
    [
      overrides.listing_type || 'sale',
      overrides.title || `Launch proof hidden listing ${reference}`,
      overrides.description || 'Admin-only safe property submission test. This record is for launch proof and should not be approved publicly.',
      overrides.district || defaultLocation.district,
      overrides.area || defaultLocation.area,
      overrides.address || defaultLocation.address,
      overrides.price || (IS_SOUTH_AFRICA ? 2500000 : 150000000),
      overrides.bedrooms || 2,
      overrides.bathrooms || 1,
      overrides.property_type || 'house',
      JSON.stringify(['launch_test']),
      JSON.stringify({
        is_test: true,
        launch_proof: true,
        non_public_test: true,
        reference,
        canonical_location_id: defaultLocation.canonical?.key || null,
        canonical_location_level: defaultLocation.canonical?.level || null,
        province: IS_SOUTH_AFRICA ? defaultLocation.district : null,
        suburb: IS_SOUTH_AFRICA ? defaultLocation.area : null,
        location_object: {
          query: `${defaultLocation.area} launch proof`,
          fullAddress: `${defaultLocation.address}, ${defaultLocation.city}, ${defaultLocation.country}`,
          area: defaultLocation.area,
          city: defaultLocation.city,
          district: defaultLocation.district,
          country: defaultLocation.country,
          latitude: defaultLocation.latitude,
          longitude: defaultLocation.longitude,
          locationConfidence: 'test',
          locationPrivacy: 'admin_only'
        }
      }),
      overrides.lister_name || `${ACTIVE_BRAND} Launch Proof`,
      overrides.lister_phone || adminTestPhone(),
      overrides.lister_email || adminTestEmail(),
      'owner',
      'pending',
      'admin_test',
      'admin_setup_status'
    ]
  );
  const listing = result.rows[0];
  const lead = await createLead(db, {
    source: 'admin_property_submission_test',
    leadType: 'listing_submission',
    category: listing.listing_type,
    location: `${listing.area}, ${listing.district}`,
    listingId: listing.id,
    contact: {
      name: listing.lister_name,
      email: listing.lister_email,
      phone: listing.lister_phone,
      roleType: 'owner',
      preferredContactChannel: 'whatsapp'
    },
    message: `Safe property submission proof for ${reference}`,
    metadata: { reference, launch_proof: true, non_public_test: true }
  });
  await logEmailEvent(db, {
    eventType: 'listing_submitted',
    recipientEmail: listing.lister_email,
    recipientRole: 'property_owner',
    templateKey: 'listing_submitted_confirmation',
    subject: `Your ${ACTIVE_BRAND} property listing has been submitted`,
    status: providerConfigured('email') ? 'queued' : 'provider_missing',
    provider: providerConfigured('email') ? 'configured' : null,
    relatedListingId: listing.id,
    relatedLeadId: lead?.id || null,
    failureReason: providerConfigured('email') ? null : 'email_provider_missing'
  });
  await logNotification(db, {
    recipientPhone: listing.lister_phone,
    recipientEmail: listing.lister_email,
    channel: 'in_app',
    type: 'listing_submitted',
    status: 'logged',
    relatedListingId: listing.id,
    relatedLeadId: lead?.id || null,
    payloadSummary: { reference, launch_proof: true, status: 'pending_review' }
  });
  await logWhatsAppMessage(db, {
    recipientPhone: listing.lister_phone,
    templateKey: 'listing_submitted_confirmation',
    messageType: 'template',
    status: providerConfigured('whatsapp') ? 'queued' : 'provider_missing',
    relatedListingId: listing.id,
    relatedLeadId: lead?.id || null,
    failureReason: providerConfigured('whatsapp') ? null : 'whatsapp_provider_missing'
  });
  await createLaunchAudit(req, 'safe_property_submission_test', {
    listing_id: listing.id,
    lead_id: lead?.id || null,
    reference
  });
  return { listing, lead, reference };
}

function whatsappPayloadPreview(payload = {}, messageType = 'text') {
  const safePayload = payload && typeof payload === 'object' ? payload : {};
  const type = String(messageType || safePayload?.message_type || 'text').toLowerCase();
  const text = String(
    safePayload.effectiveBody
      || safePayload.body
      || safePayload.reply
      || safePayload.text
      || ''
  ).trim();

  if (text) return text.slice(0, 280);
  if (type === 'location') {
    const label = String(safePayload?.sharedLocation?.label || safePayload?.sharedLocation?.address || '').trim();
    return label ? `Shared location: ${label}` : 'Shared location';
  }
  if (type === 'voice') return 'Voice note';
  if (type === 'image') return 'Image';
  if (type === 'document') return 'Document';
  if (type === 'media' || type === 'video') return 'Media attachment';
  return 'Message';
}

function buildConversationNeedsAttention(conversation = {}) {
  const status = String(conversation.status || 'open').toLowerCase();
  if (['needs_human', 'escalated'].includes(status)) return true;
  const lastInbound = new Date(conversation.last_inbound_at || 0).getTime();
  const lastResponse = Math.max(
    new Date(conversation.last_human_reply_at || 0).getTime(),
    new Date(conversation.last_ai_reply_at || 0).getTime(),
    new Date(conversation.last_outbound_at || 0).getTime()
  );
  return lastInbound > 0 && lastInbound > lastResponse;
}

const WHATSAPP_CONVERSATION_BASE_SQL = `
  WITH phones AS (
    SELECT phone FROM whatsapp_conversation_state
    UNION
    SELECT DISTINCT user_phone AS phone FROM whatsapp_messages
  ),
  latest_message AS (
    SELECT DISTINCT ON (m.user_phone)
      m.user_phone,
      m.direction,
      m.message_type,
      m.payload,
      m.created_at
    FROM whatsapp_messages m
    ORDER BY m.user_phone, m.created_at DESC
  ),
  message_counts AS (
    SELECT
      user_phone,
      COUNT(*)::int AS total_messages,
      COUNT(*) FILTER (WHERE direction = 'inbound')::int AS inbound_count,
      COUNT(*) FILTER (WHERE direction = 'outbound')::int AS outbound_count,
      MAX(created_at) AS last_message_at
    FROM whatsapp_messages
    GROUP BY user_phone
  ),
  latest_intent AS (
    SELECT DISTINCT ON (i.user_phone)
      i.user_phone,
      i.detected_intent,
      i.confidence,
      i.language,
      i.current_step,
      i.created_at
    FROM whatsapp_intent_logs i
    ORDER BY i.user_phone, i.created_at DESC
  )
  SELECT
    p.phone,
    COALESCE(c.status, 'open') AS status,
    COALESCE(c.category, 'uncategorized') AS category,
    COALESCE(c.priority, 'normal') AS priority,
    COALESCE(c.ai_mode, 'autopilot') AS ai_mode,
    COALESCE(c.category_source, 'auto') AS category_source,
    c.assigned_to,
    c.last_summary,
    c.admin_notes,
    COALESCE(c.tags, '[]'::jsonb) AS tags,
    COALESCE(c.metadata, '{}'::jsonb) AS metadata,
    COALESCE(c.last_message_at, mc.last_message_at, lm.created_at, s.last_message_at) AS last_message_at,
    c.last_inbound_at,
    c.last_outbound_at,
    c.last_ai_reply_at,
    c.last_human_reply_at,
    COALESCE(mc.total_messages, 0) AS total_messages,
    COALESCE(mc.inbound_count, 0) AS inbound_count,
    COALESCE(mc.outbound_count, 0) AS outbound_count,
    lm.direction AS latest_direction,
    lm.message_type AS latest_message_type,
    lm.payload AS latest_payload,
    li.detected_intent AS last_intent,
    li.confidence AS last_intent_confidence,
    li.language AS detected_language,
    COALESCE(wup.preferred_language, s.language, li.language, 'en') AS preferred_language,
    COALESCE(s.current_step, li.current_step, 'greeting') AS current_step,
    u.id AS user_id,
    CONCAT_WS(' ', NULLIF(u.first_name, ''), NULLIF(u.last_name, '')) AS user_name,
    u.role AS user_role,
    u.status AS user_status,
    u.email AS user_email,
    a.id AS agent_id,
    a.full_name AS agent_name,
    a.company_name AS agent_company,
    a.status AS agent_status,
    a.registration_status AS agent_registration_status
  FROM phones p
  LEFT JOIN whatsapp_conversation_state c
    ON c.phone = p.phone
  LEFT JOIN message_counts mc
    ON mc.user_phone = p.phone
  LEFT JOIN latest_message lm
    ON lm.user_phone = p.phone
  LEFT JOIN latest_intent li
    ON li.user_phone = p.phone
  LEFT JOIN whatsapp_user_profiles wup
    ON wup.phone = p.phone
  LEFT JOIN whatsapp_sessions s
    ON s.phone = p.phone
  LEFT JOIN LATERAL (
    SELECT id, first_name, last_name, role, status, email
    FROM users
    WHERE phone = p.phone
    ORDER BY created_at DESC
    LIMIT 1
  ) u ON true
  LEFT JOIN LATERAL (
    SELECT id, full_name, company_name, status, registration_status
    FROM agents
    WHERE phone = p.phone
       OR whatsapp = p.phone
    ORDER BY created_at DESC
    LIMIT 1
  ) a ON true
`;

async function listWhatsappConversations(query = {}) {
  const { page, limit, offset } = parsePagination(query);
  const search = String(query.search || '').trim().toLowerCase();
  const status = String(query.status || '').trim().toLowerCase();
  const category = String(query.category || '').trim().toLowerCase();
  const aiMode = String(query.ai_mode || '').trim().toLowerCase();
  const priority = String(query.priority || '').trim().toLowerCase();

  const filters = [];
  const values = [];

  if (search) {
    values.push(`%${search}%`);
    filters.push(`(
      convo.phone ILIKE $${values.length}
      OR COALESCE(convo.user_name, '') ILIKE $${values.length}
      OR COALESCE(convo.user_email, '') ILIKE $${values.length}
      OR COALESCE(convo.agent_name, '') ILIKE $${values.length}
      OR COALESCE(convo.agent_company, '') ILIKE $${values.length}
      OR COALESCE(convo.last_summary, '') ILIKE $${values.length}
      OR COALESCE(convo.admin_notes, '') ILIKE $${values.length}
      OR COALESCE(convo.last_intent, '') ILIKE $${values.length}
      OR COALESCE(convo.latest_payload->>'body', '') ILIKE $${values.length}
      OR COALESCE(convo.latest_payload->>'effectiveBody', '') ILIKE $${values.length}
      OR COALESCE(convo.latest_payload->>'reply', '') ILIKE $${values.length}
    )`);
  }

  if (status) {
    values.push(normalizeConversationStatus(status));
    filters.push(`convo.status = $${values.length}`);
  }

  if (category) {
    values.push(normalizeConversationCategory(category));
    filters.push(`convo.category = $${values.length}`);
  }

  if (aiMode) {
    values.push(normalizeConversationAiMode(aiMode));
    filters.push(`convo.ai_mode = $${values.length}`);
  }

  if (priority) {
    values.push(normalizeConversationPriority(priority));
    filters.push(`convo.priority = $${values.length}`);
  }

  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const countResult = await db.query(
    `SELECT COUNT(*)::int AS total
     FROM (${WHATSAPP_CONVERSATION_BASE_SQL}) convo
     ${where}`,
    values
  );
  const total = countResult.rows[0]?.total || 0;

  const listValues = [...values, limit, offset];
  const rows = await db.query(
    `SELECT *
     FROM (${WHATSAPP_CONVERSATION_BASE_SQL}) convo
     ${where}
     ORDER BY convo.last_message_at DESC NULLS LAST, convo.phone ASC
     LIMIT $${values.length + 1}
     OFFSET $${values.length + 2}`,
    listValues
  );

  const conversations = rows.rows.map((row) => {
    const latestPreview = whatsappPayloadPreview(row.latest_payload, row.latest_message_type);
    const contactName = row.user_name || row.agent_name || null;
    const participantType = row.agent_id
      ? 'broker'
      : row.user_id
        ? 'account'
        : 'guest';
    return {
      ...row,
      latest_preview: latestPreview,
      contact_name: contactName,
      participant_type: participantType,
      needs_attention: buildConversationNeedsAttention(row)
    };
  });

  const summaryResult = await db.query(
    `SELECT
      COUNT(*)::int AS total_conversations,
      COUNT(*) FILTER (WHERE last_message_at >= NOW() - INTERVAL '7 days')::int AS active_7d,
      COUNT(*) FILTER (WHERE status IN ('needs_human', 'escalated'))::int AS needs_human,
      COUNT(*) FILTER (WHERE status = 'resolved')::int AS resolved,
      COUNT(*) FILTER (WHERE ai_mode = 'autopilot')::int AS autopilot,
      COUNT(*) FILTER (WHERE ai_mode = 'copilot')::int AS copilot,
      COUNT(*) FILTER (WHERE ai_mode = 'off')::int AS manual_only
     FROM (${WHATSAPP_CONVERSATION_BASE_SQL}) convo`,
    []
  );

  return {
    conversations,
    summary: summaryResult.rows[0] || {},
    pagination: toPagination(total, page, limit)
  };
}

async function loadWhatsappConversationDetail(phone) {
  const normalizedPhone = normalizeConversationPhone(phone);
  if (!normalizedPhone) {
    const error = new Error('Invalid WhatsApp phone');
    error.status = 400;
    throw error;
  }

  const conversationResult = await db.query(
    `SELECT *
     FROM (${WHATSAPP_CONVERSATION_BASE_SQL}) convo
     WHERE convo.phone = $1
     LIMIT 1`,
    [normalizedPhone]
  );

  if (!conversationResult.rows.length) return null;

  const conversation = conversationResult.rows[0];
  conversation.latest_preview = whatsappPayloadPreview(conversation.latest_payload, conversation.latest_message_type);
  conversation.contact_name = conversation.user_name || conversation.agent_name || null;
  conversation.participant_type = conversation.agent_id
    ? 'broker'
    : conversation.user_id
      ? 'account'
      : 'guest';
  conversation.needs_attention = buildConversationNeedsAttention(conversation);

  const [messagesResult, intentsResult, relatedResult] = await Promise.all([
    db.query(
      `SELECT *
       FROM (
         SELECT id, user_phone, wa_message_id, direction, message_type, payload, created_at
         FROM whatsapp_messages
         WHERE user_phone = $1
         ORDER BY created_at DESC
         LIMIT 120
       ) m
       ORDER BY created_at ASC`,
      [normalizedPhone]
    ),
    db.query(
      `SELECT id, detected_intent, confidence, language, current_step, raw_text, transcript, entities, model_used, created_at
       FROM whatsapp_intent_logs
       WHERE user_phone = $1
       ORDER BY created_at DESC
       LIMIT 25`,
      [normalizedPhone]
    ),
    db.query(
      `SELECT
        (SELECT COUNT(*)::int FROM property_search_requests WHERE user_phone = $1) AS search_requests,
        (SELECT COUNT(*)::int FROM property_leads WHERE phone = $1) AS property_leads,
        (SELECT COUNT(*)::int FROM mortgage_enquiries WHERE user_phone = $1) AS mortgage_leads,
        (SELECT COUNT(*)::int FROM agent_applications WHERE phone = $1) AS agent_applications,
        (SELECT COUNT(*)::int FROM properties WHERE lister_phone = $1) AS listings`,
      [normalizedPhone]
    )
  ]);

  // The photo, video or voice note that came with a message, to open in the
  // chat (1 Jan 2027: "a person will listen to it" was said of voice notes
  // nobody could play).
  const chatFiles = require('../services/chatFileService');
  const kept = await chatFiles.filesForMessages(db, messagesResult.rows.map((row) => row.wa_message_id));
  return {
    conversation,
    messages: messagesResult.rows.map((row) => ({
      ...row,
      preview: whatsappPayloadPreview(row.payload, row.message_type),
      file: chatFiles.describeForInbox(row, kept.get(String(row.wa_message_id || '').trim()) || null)
    })),
    intents: intentsResult.rows,
    related: relatedResult.rows[0] || {}
  };
}

function publicPreviewExtraFields(extraFields = {}) {
  const extra = extraFields && typeof extraFields === 'object' ? extraFields : {};
  return {
    city: extra.city || null,
    neighborhood: extra.neighborhood || null,
    street_name: extra.street_name || null,
    region: extra.region || null,
    resolved_location_label: extra.resolved_location_label || null,
    public_display_name: extra.public_display_name || null,
    preferred_contact_method: extra.preferred_contact_method || null,
    video_url: extra.video_url || null,
    youtube_url: extra.youtube_url || null,
    area_highlights: extra.area_highlights || '',
    nearby_facilities: Array.isArray(extra.nearby_facilities) ? extra.nearby_facilities : [],
    translations: extra.translations && typeof extra.translations === 'object' ? extra.translations : {},
    size_raw: extra.size_raw || '',
    featured: extra.featured === true,
    featured_at: extra.featured_at || null
  };
}

function buildAdminLivePreviewPayload(review = {}) {
  const images = Array.isArray(review.images) ? review.images : [];
  const primaryImage = images.find((image) => image?.is_primary)?.url || images[0]?.url || null;
  const {
    owner_edit_token_hash: _ownerEditTokenHash,
    owner_edit_token_expires_at: _ownerEditTokenExpiresAt,
    id_number: _idNumber,
    id_document_name: _idDocumentName,
    id_document_url: _idDocumentUrl,
    review: _review,
    quality_signals: _qualitySignals,
    events: _events,
    moderation_notes: _moderationNotes,
    moderation_reason: _moderationReason,
    extra_fields: rawExtraFields,
    ...safe
  } = review || {};
  return {
    ...safe,
    listingId: safe.id,
    slug: safe.id,
    url: safe.id ? `/property/${safe.id}` : '',
    category: safe.listing_type,
    location: [safe.area, safe.district].filter(Boolean).join(', '),
    image: primaryImage,
    primary_image_url: primaryImage,
    extra_fields: publicPreviewExtraFields(rawExtraFields),
    featured: rawExtraFields?.featured === true,
    featured_at: rawExtraFields?.featured_at || null,
    owner_preview_visible: true,
    admin_preview: true,
    preview_status: safe.status || 'pending',
    images
  };
}

async function loadPropertyReview(propertyId) {
  const lookup = cleanText(propertyId);
  const property = await db.query(
    `SELECT
      p.*,
      a.id AS agent_id,
      a.full_name AS agent_name,
      a.company_name AS agent_company,
      a.phone AS agent_phone,
      a.email AS agent_email,
      a.licence_number AS agent_licence_number,
      a.registration_status AS agent_registration_status
     FROM properties p
     LEFT JOIN agents a ON a.id = p.agent_id
     WHERE p.id::text = $1 OR p.inquiry_reference = $1
     LIMIT 1`,
    [lookup]
  );

  if (!property.rows.length) return null;
  const listing = property.rows[0];
  const resolvedPropertyId = listing.id;

  const [
    images,
    previousListerListings,
    likelyDuplicates,
    reusedImages,
    idNumberMatches,
    matchingUsers,
    events
  ] = await Promise.all([
    db.query(
      `SELECT id, url, is_primary, sort_order, slot_key, room_label, created_at
       FROM property_images
       WHERE property_id = $1
       ORDER BY is_primary DESC, sort_order ASC, created_at ASC`,
      [resolvedPropertyId]
    ),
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
      [resolvedPropertyId, listing.lister_phone || null, listing.lister_email || null]
    ),
    // C10: strong-evidence candidates only (utils/duplicateEvidence.js).
    db.query(DUPLICATE_CANDIDATES_SQL, duplicateCandidateParams({ ...listing, id: resolvedPropertyId })),
    db.query(
      `SELECT DISTINCT p.id, p.title, p.status, i.url
       FROM property_images current_i
       JOIN property_images i ON i.url = current_i.url AND i.property_id <> current_i.property_id
       JOIN properties p ON p.id = i.property_id
       WHERE current_i.property_id = $1
       ORDER BY p.title ASC
       LIMIT 20`,
      [resolvedPropertyId]
    ),
    db.query(
      `SELECT id, title, lister_name, lister_phone, lister_email, status, created_at
       FROM properties
       WHERE id <> $1
         AND $2::text IS NOT NULL
         AND id_number = $2
       ORDER BY created_at DESC
       LIMIT 20`,
      [resolvedPropertyId, listing.id_number || null]
    ),
    db.query(
      `SELECT id, first_name, last_name, phone, email, role, status, created_at
       FROM users
       WHERE ($1::text IS NOT NULL AND phone = $1)
          OR ($2::text IS NOT NULL AND LOWER(COALESCE(email, '')) = LOWER($2))
       ORDER BY created_at DESC
       LIMIT 20`,
      [listing.lister_phone || null, listing.lister_email || null]
    ),
    db.query(
      `SELECT id, actor_id, action, status_from, status_to, checklist, reason, notes, delivery, created_at
       FROM property_moderation_events
       WHERE property_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [resolvedPropertyId]
    )
  ]);

  const externalDuplicateScan = getCachedExternalDuplicateScan(listing);

  const automatedReview = buildAutomatedListingReview({
    listing,
    images: images.rows,
    previousListerListings: previousListerListings.rows,
    likelyDuplicates: classifyDuplicates({ ...listing, id: resolvedPropertyId }, likelyDuplicates.rows, reusedImages.rows),
    reusedImages: reusedImages.rows,
    idNumberMatches: idNumberMatches.rows,
    matchingUsers: matchingUsers.rows,
    externalDuplicateScan
  });

  let videoCaptionOcr = null;
  try {
    const { loadVideoCaptionRecord, publicOcrView } = require('../services/videoCaptionOcrService');
    const ocrRecord = await loadVideoCaptionRecord(listing);
    videoCaptionOcr = ocrRecord ? publicOcrView(ocrRecord, listing) : null;
  } catch (error) {
    logger.warn('Admin review OCR record failed', { property_id: resolvedPropertyId, message: error.message });
  }

  return {
    ...listing,
    video_caption_ocr: videoCaptionOcr,
    owner_edit_token_hash: undefined,
    id_document_url: undefined,
    id_document_available: !!(listing.id_document_url || listing.extra_fields?.verify?.id_document_url),
    images: images.rows,
    review: {
      checklist: automatedReview.checklist,
      checklist_items: automatedReview.checks,
      notes: listing.moderation_notes || '',
      reason: listing.moderation_reason || listing.extra_fields?.moderation_reason || '',
      warning_overrides: listing.extra_fields?.review_warning_overrides || {},
      automated: automatedReview
    },
    quality_signals: {
      previous_lister_listing_count: previousListerListings.rows.length,
      previous_lister_listings: previousListerListings.rows,
      likely_duplicate_count: classifyDuplicates({ ...listing, id: resolvedPropertyId }, likelyDuplicates.rows, reusedImages.rows).length,
      likely_duplicates: classifyDuplicates({ ...listing, id: resolvedPropertyId }, likelyDuplicates.rows, reusedImages.rows),
      reused_image_count: reusedImages.rows.length,
      reused_images: reusedImages.rows,
      id_number_match_count: idNumberMatches.rows.length,
      id_number_matches: idNumberMatches.rows,
      matching_user_count: matchingUsers.rows.length,
      matching_users: matchingUsers.rows,
      external_duplicate_check: externalDuplicateScan
    },
    events: events.rows
  };
}

async function updatePropertyEditableFields({ propertyId, patch = {} }) {
  const normalizedPatch = normalizeListingTimestampFields(patch);
  if (!Object.prototype.hasOwnProperty.call(normalizedPatch, 'listing_type')) {
    const typeAlias = normalizedPatch.listingType ?? normalizedPatch.type ?? normalizedPatch.category;
    if (typeAlias != null) normalizedPatch.listing_type = typeAlias;
  }
  if (!Object.prototype.hasOwnProperty.call(normalizedPatch, 'latitude')) {
    const latAlias = normalizedPatch.lat;
    if (latAlias != null) normalizedPatch.latitude = latAlias;
  }
  if (!Object.prototype.hasOwnProperty.call(normalizedPatch, 'longitude')) {
    const lngAlias = normalizedPatch.lng ?? normalizedPatch.lon ?? normalizedPatch.long;
    if (lngAlias != null) normalizedPatch.longitude = lngAlias;
  }
  if (!Object.prototype.hasOwnProperty.call(normalizedPatch, 'land_title_available')) {
    const landTitleAlias = normalizedPatch.landTitleAvailable ?? normalizedPatch.title_available ?? normalizedPatch.titleAvailable;
    if (landTitleAlias != null) normalizedPatch.land_title_available = landTitleAlias;
  }
  if (!Object.prototype.hasOwnProperty.call(normalizedPatch, 'transaction_type')) {
    const transactionAlias = normalizedPatch.transactionType ?? normalizedPatch.commercial_mode ?? normalizedPatch.commercial_intent;
    if (transactionAlias != null) normalizedPatch.transaction_type = transactionAlias;
  }
  const effectiveListingType = cleanText(normalizedPatch.listing_type || normalizedPatch.listingType).toLowerCase();
  if (effectiveListingType === 'commercial' && Object.prototype.hasOwnProperty.call(normalizedPatch, 'property_type')) {
    normalizedPatch.property_type = normalizeCommercialPropertyType(normalizedPatch.property_type, {
      title: normalizedPatch.title,
      description: normalizedPatch.description
    });
  }

  if (['price', 'price_on_application', 'price_period'].some((key) => Object.prototype.hasOwnProperty.call(normalizedPatch, key))) {
    if (normalizedPatch.price_period) {
      normalizedPatch.price_period = require('../utils/propertyPriceCurrency').normalizePricePeriodForWrite(normalizedPatch.price_period);
      if (normalizedPatch.price_period === 'poa') normalizedPatch.price_on_application = true;
    }
    const priceChoice = resolveStaffPriceChoice(normalizedPatch);
    Object.assign(normalizedPatch, priceChoice.patch);
    normalizedPatch.__priceChoice = priceChoice.mode;
  }

  const fieldMap = {
    title: { column: 'title', value: cleanText(normalizedPatch.title), required: true },
    description: { column: 'description', value: cleanText(normalizedPatch.description), required: true },
    area: { column: 'area', value: cleanText(normalizedPatch.area), required: true },
    address: { column: 'address', value: cleanText(normalizedPatch.address) || null },
    price: { column: 'price', value: toNullableInt(normalizedPatch.price) },
    price_on_application: { column: 'price_on_application', value: normalizedPatch.price_on_application === true },
    price_fx_as_of: { column: 'price_fx_as_of', value: normalizedPatch.price_fx_as_of || null },
    price_period: { column: 'price_period', value: cleanText(normalizedPatch.price_period) || null },
    transaction_type: { column: 'transaction_type', value: normalizeCommercialTransactionType(normalizedPatch.transaction_type) || null },
    property_type: { column: 'property_type', value: cleanText(normalizedPatch.property_type) || null },
    title_type: { column: 'title_type', value: cleanText(normalizedPatch.title_type) || null },
    lister_name: { column: 'lister_name', value: cleanText(normalizedPatch.lister_name) || null },
    lister_phone: { column: 'lister_phone', value: cleanText(normalizeCountryPhone(normalizedPatch.lister_phone)) || null },
    lister_email: { column: 'lister_email', value: normalizeEmail(normalizedPatch.lister_email) || null },
    bedrooms: { column: 'bedrooms', value: toNullableInt(normalizedPatch.bedrooms) },
    bathrooms: { column: 'bathrooms', value: toNullableInt(normalizedPatch.bathrooms) },
    nearest_university: { column: 'nearest_university', value: cleanText(normalizedPatch.nearest_university) || null },
    distance_to_uni_km: { column: 'distance_to_uni_km', value: toNullableFloat(normalizedPatch.distance_to_uni_km) },
    room_type: { column: 'room_type', value: cleanText(normalizedPatch.room_type) || null },
    students_welcome: { column: 'students_welcome', value: parseBooleanLike(normalizedPatch.students_welcome, false) }
  };

  const setParts = [];
  const values = [propertyId];
  const errors = [];
  const correctedFields = [];
  const extraPatch = {};
  let idx = 2;

  // C12: "Posted on <platform> on" date confirmed by a moderator.
  const sourcePostDateInput = normalizedPatch.source_post_date ?? normalizedPatch.source_published_at;
  if (sourcePostDateInput != null && String(sourcePostDateInput).trim() !== '') {
    const sourcePostDate = normalizeStaffSourcePostDate(sourcePostDateInput);
    if (sourcePostDate.ok) Object.assign(extraPatch, staffSourcePostDateExtra(sourcePostDate, { actorId: normalizedPatch.__actor_id || null }));
    else errors.push(sourcePostDate.error);
  }

  const hasLocationHierarchyPatch = ['region', 'province', 'district', 'city', 'suburb', 'neighborhood', 'area'].some((key) => (
    Object.prototype.hasOwnProperty.call(normalizedPatch, key)
  ));
  if (hasLocationHierarchyPatch) {
    const sourceAreaRaw = cleanText(normalizedPatch.area);
    if (IS_SOUTH_AFRICA) {
      const province = cleanText(normalizedPatch.province || normalizedPatch.district);
      const area = cleanText(normalizedPatch.suburb || normalizedPatch.area || normalizedPatch.city);
      const canonical = canonicalLocationByKey(normalizedPatch.canonical_location_id)
        || canonicalizeUgandaLocation(area, province);
      if (!canonical || canonical.level !== 'suburb') {
        errors.push('location must match an exact South African suburb and province from the shared registry');
      } else {
        normalizedPatch.area = canonical.suburb;
        normalizedPatch.suburb = canonical.suburb;
        normalizedPatch.city = canonical.city;
        normalizedPatch.province = canonical.province;
        normalizedPatch.district = canonical.province;
        fieldMap.area.value = canonical.suburb;
        extraPatch.moderator_area_input_raw = sourceAreaRaw || canonical.suburb;
        extraPatch.canonical_location_id = canonical.key;
        extraPatch.canonical_location_level = canonical.level;
        extraPatch.province = canonical.province;
        extraPatch.city = canonical.city;
        extraPatch.suburb = canonical.suburb;
        extraPatch.location_resolution_status = 'canonical_moderator_edit';
        extraPatch.location_resolution_confidence = 1;
      }
    } else {
      const hierarchy = normalizeReviewLocationHierarchy(normalizedPatch, {
        allowDistrictNode: true,
        allowCanonicalHierarchy: true,
        // C11: the town the moderator picks in this save is kept.
        preferChosenCity: Boolean(String(normalizedPatch.city || '').trim())
      });
      errors.push(...hierarchy.errors);
      if (hierarchy.region) normalizedPatch.region = hierarchy.region;
      if (Object.prototype.hasOwnProperty.call(normalizedPatch, 'city')) normalizedPatch.city = hierarchy.city;
      if (Object.prototype.hasOwnProperty.call(normalizedPatch, 'neighborhood')) normalizedPatch.neighborhood = hierarchy.neighborhood;
      const canonical = canonicalLocationByKey(normalizedPatch.canonical_location_id)
        || hierarchy.canonical
        || canonicalizeUgandaLocation(normalizedPatch.area, normalizedPatch.district);
      if (canonical && canonical.level !== 'region') {
        normalizedPatch.area = canonical.name;
        normalizedPatch.district = canonical.district;
        normalizedPatch.city = hierarchy.city || normalizedPatch.city || '';
        normalizedPatch.neighborhood = hierarchy.neighborhood || canonical.name;
        fieldMap.area.value = canonical.name;
        extraPatch.moderator_area_input_raw = sourceAreaRaw || canonical.name;
        extraPatch.canonical_location_id = canonical.key;
        extraPatch.canonical_location_level = canonical.level;
        extraPatch.location_resolution_status = 'canonical_moderator_edit';
        extraPatch.location_resolution_confidence = 1;
      }
    }
  }
  const selectedDistrict = cleanText(normalizedPatch.district);
  if (!IS_SOUTH_AFRICA && selectedDistrict && Object.prototype.hasOwnProperty.call(normalizedPatch, 'address')) {
    const addressDistrict = districtForKnownLocationText(normalizedPatch.address);
    if (addressDistrict && addressDistrict !== selectedDistrict) {
      errors.push('address/location note must match the selected district');
    }
  }

  // A place that is put right takes its pin along, unless the pin was set by
  // hand in this save, and our own title and first line (1 Jan 2027).
  let pinMove = null;
  if (extraPatch.canonical_location_id && !IS_SOUTH_AFRICA) {
    const was = (await db.query(
      'SELECT title, description, area, district, latitude, longitude, source, listed_via, extra_fields FROM properties WHERE id = $1',
      [propertyId]
    ))?.rows?.[0];
    if (was) {
      pinMove = pinFollowsPlace(was, normalizedPatch, canonicalLocationByKey(extraPatch.canonical_location_id));
      if (pinMove) Object.assign(normalizedPatch, { latitude: pinMove.latitude, longitude: pinMove.longitude });
      const words = rowIsFoundOnline(was) ? {} : wordsFollowPlace(was, normalizedPatch);
      Object.entries(words).forEach(([key, value]) => {
        normalizedPatch[key] = value;
        fieldMap[key].value = value;
      });
    }
  }

  Object.entries(fieldMap).forEach(([bodyKey, spec]) => {
    if (!Object.prototype.hasOwnProperty.call(normalizedPatch, bodyKey)) return;
    if (spec.required && !spec.value) errors.push(`${bodyKey} cannot be empty`);
    setParts.push(`${spec.column} = $${idx}`);
    values.push(spec.value);
    correctedFields.push(spec.column);
    idx += 1;
  });

  if (Object.prototype.hasOwnProperty.call(normalizedPatch, 'lister_phone')) {
    const phone = cleanText(normalizeCountryPhone(normalizedPatch.lister_phone));
    if (phone && !isValidPhone(phone)) errors.push('lister_phone is invalid');
  }

  if (Object.prototype.hasOwnProperty.call(normalizedPatch, 'lister_email')) {
    const email = normalizeEmail(normalizedPatch.lister_email);
    if (email && !isValidEmail(email)) errors.push('lister_email is invalid');
  }

  if (Object.prototype.hasOwnProperty.call(normalizedPatch, 'listing_type')) {
    const listingType = cleanText(normalizedPatch.listing_type).toLowerCase();
    const normalizedType = listingType === 'students' ? 'student' : listingType;
    if (!LISTING_TYPES.includes(normalizedType)) {
      errors.push('listing_type must be one of sale, rent, land, commercial, or student');
    }
    setParts.push(`listing_type = $${idx}`);
    values.push(normalizedType);
    correctedFields.push('listing_type');
    idx += 1;
  }

  if (Object.prototype.hasOwnProperty.call(normalizedPatch, 'district')) {
    const district = cleanText(normalizedPatch.district);
    if (district && !DISTRICTS.includes(district)) errors.push(`${IS_SOUTH_AFRICA ? 'province' : 'district'} must be one of ${ACTIVE_TENANT.countryName}'s valid ${IS_SOUTH_AFRICA ? 'provinces' : 'districts'}`);
    setParts.push(`district = $${idx}`);
    values.push(district || null);
    correctedFields.push('district');
    idx += 1;
  }

  const toNullableCoordinate = (value) => {
    if (value == null || value === '') return null;
    const raw = String(value).trim().replace(/\s/g, '');
    const normalized = raw.includes(',') && !raw.includes('.') && raw.split(',').length === 2
      ? raw.replace(',', '.')
      : raw.replace(/,/g, '');
    const n = parseFloat(normalized);
    return Number.isFinite(n) ? n : null;
  };

  if (Object.prototype.hasOwnProperty.call(normalizedPatch, 'latitude')) {
    const latitude = toNullableCoordinate(normalizedPatch.latitude);
    const longitude = toNullableCoordinate(normalizedPatch.longitude);
    if (latitude != null && longitude != null && !isPointInUganda(latitude, longitude) && !errors.includes(`map pin must be inside ${ACTIVE_TENANT.countryName}`)) errors.push(`map pin must be inside ${ACTIVE_TENANT.countryName}`);
    else if (latitude != null && (latitude < -90 || latitude > 90)) errors.push('latitude is out of range');
    setParts.push(`latitude = $${idx}`);
    values.push(latitude);
    correctedFields.push('latitude');
    idx += 1;
  }

  if (Object.prototype.hasOwnProperty.call(normalizedPatch, 'longitude')) {
    const longitude = toNullableCoordinate(normalizedPatch.longitude);
    const latitude = toNullableCoordinate(normalizedPatch.latitude);
    if (latitude != null && longitude != null && !isPointInUganda(latitude, longitude) && !errors.includes(`map pin must be inside ${ACTIVE_TENANT.countryName}`)) errors.push(`map pin must be inside ${ACTIVE_TENANT.countryName}`);
    else if (longitude != null && (longitude < -180 || longitude > 180)) errors.push('longitude is out of range');
    setParts.push(`longitude = $${idx}`);
    values.push(longitude);
    correctedFields.push('longitude');
    idx += 1;
  }

  if (
    (Object.prototype.hasOwnProperty.call(normalizedPatch, 'latitude') || Object.prototype.hasOwnProperty.call(normalizedPatch, 'longitude'))
    && ((toNullableCoordinate(normalizedPatch.latitude) == null) !== (toNullableCoordinate(normalizedPatch.longitude) == null))
    && !errors.includes('latitude and longitude must be confirmed together')
  ) {
    errors.push('latitude and longitude must be confirmed together');
  }

  if (Object.prototype.hasOwnProperty.call(normalizedPatch, 'amenities')) {
    const amenities = asArray(normalizedPatch.amenities).map((x) => cleanText(x)).filter(Boolean);
    setParts.push(`amenities = $${idx}::jsonb`);
    values.push(JSON.stringify(amenities));
    correctedFields.push('amenities');
    idx += 1;
  }

  const addExtraPatch = (bodyKey, extraKey = bodyKey) => {
    if (!Object.prototype.hasOwnProperty.call(normalizedPatch, bodyKey)) return;
    const value = cleanText(normalizedPatch[bodyKey]);
    extraPatch[extraKey] = value || null;
    correctedFields.push(extraKey);
  };
  addExtraPatch('region');
  addExtraPatch('province');
  addExtraPatch('city');
  addExtraPatch('suburb');
  addExtraPatch('neighborhood');
  addExtraPatch('street_name');
  addExtraPatch('location_name');
  addExtraPatch('location_confidence');
  addExtraPatch('geocoding_provider');
  addExtraPatch('place_id');
  addExtraPatch('map_pin_source');
  addExtraPatch('nearest_university');
  addExtraPatch('distance_to_uni_km');
  addExtraPatch('room_type');
  addExtraPatch('room_arrangement');
  addExtraPatch('gender_pref');
  addExtraPatch('student_room_label');

  LISTING_EXTRA_TIMESTAMP_FIELDS.forEach((field) => {
    if (!Object.prototype.hasOwnProperty.call(normalizedPatch, field)) return;
    extraPatch[field] = normalizedPatch[field];
    correctedFields.push(field);
  });

  if (Object.prototype.hasOwnProperty.call(normalizedPatch, 'students_welcome')) {
    extraPatch.students_welcome = parseBooleanLike(normalizedPatch.students_welcome, false);
    correctedFields.push('students_welcome');
  }

  if (Object.prototype.hasOwnProperty.call(normalizedPatch, 'lister_phone')) {
    const phone = cleanText(normalizeCountryPhone(normalizedPatch.lister_phone));
    extraPatch.contact_phone = phone || null;
    extraPatch.public_contact_phone = phone || null;
  }

  if (Object.prototype.hasOwnProperty.call(normalizedPatch, 'student_universities')) {
    extraPatch.student_universities = asArray(normalizedPatch.student_universities).map((item) => cleanText(item)).filter(Boolean);
    correctedFields.push('student_universities');
  }

  if (normalizedPatch.__priceChoice === 'amount' || normalizedPatch.__priceChoice === 'poa') {
    const poa = normalizedPatch.__priceChoice === 'poa';
    const priceExtra = staffPriceExtraPatch({
      mode: normalizedPatch.__priceChoice,
      existing: { price: normalizedPatch.price, price_on_application: poa },
      existingExtra: {}
    }) || {};
    Object.assign(extraPatch, priceExtra);
    extraPatch.price_quality = listingPriceQuality({
      price: normalizedPatch.price,
      price_period: normalizedPatch.price_period,
      price_on_application: poa,
      listing_type: normalizedPatch.listing_type,
      transaction_type: normalizedPatch.transaction_type,
      extra_fields: { ...priceExtra }
    });
  }

  if (Object.prototype.hasOwnProperty.call(normalizedPatch, 'land_title_available')) {
    const landTitleAvailable = normalizeLandTitleAvailability(normalizedPatch.land_title_available);
    extraPatch.land_title_available = landTitleAvailable || null;
    extraPatch.land_title_available_label = landTitleAvailabilityLabel(landTitleAvailable) || null;
    correctedFields.push('land_title_available');
  }

  if (errors.length) {
    const err = new Error('Validation failed');
    err.status = 400;
    err.details = errors;
    throw err;
  }

  if (!setParts.length && !Object.keys(extraPatch).length) return null;

  const latitude = toNullableCoordinate(normalizedPatch.latitude);
  const longitude = toNullableCoordinate(normalizedPatch.longitude);
  const hasExactCoordinates = latitude != null && longitude != null && isPointInUganda(latitude, longitude);
  const resolvedLocationLabel = [
    cleanText(normalizedPatch.street_name),
    cleanText(normalizedPatch.neighborhood) || cleanText(normalizedPatch.area),
    cleanText(normalizedPatch.city),
    cleanText(normalizedPatch.district)
  ].filter(Boolean).join(', ');
  setParts.push(`extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $${idx}::jsonb`);
  values.push(JSON.stringify({
    ...extraPatch,
    king_review_corrected_fields: Array.from(new Set(correctedFields)),
    king_review_corrected_at: new Date().toISOString(),
    king_review_facts_confirmed: true,
    king_review_public_listing_facts: {
      title: cleanText(normalizedPatch.title),
      listing_type: cleanText(normalizedPatch.listing_type),
      region: cleanText(normalizedPatch.region),
      district: cleanText(normalizedPatch.district),
      city: cleanText(normalizedPatch.city),
      neighborhood: cleanText(normalizedPatch.neighborhood),
      area: cleanText(normalizedPatch.area),
      address: cleanText(normalizedPatch.address),
      street_name: cleanText(normalizedPatch.street_name),
      property_type: cleanText(normalizedPatch.property_type),
      title_type: cleanText(normalizedPatch.title_type),
      land_title_available: extraPatch.land_title_available || null,
      land_title_available_label: extraPatch.land_title_available_label || null,
      lister_phone: cleanText(normalizeCountryPhone(normalizedPatch.lister_phone)) || null,
      nearest_university: cleanText(normalizedPatch.nearest_university),
      distance_to_uni_km: toNullableFloat(normalizedPatch.distance_to_uni_km),
      room_type: cleanText(normalizedPatch.room_type),
      students_welcome: parseBooleanLike(normalizedPatch.students_welcome, false),
      room_arrangement: cleanText(normalizedPatch.room_arrangement),
      gender_pref: cleanText(normalizedPatch.gender_pref),
      student_universities: asArray(normalizedPatch.student_universities).map((item) => cleanText(item)).filter(Boolean),
      price: toNullableInt(normalizedPatch.price),
      price_period: cleanText(normalizedPatch.price_period),
      latitude,
      longitude
    },
    review_location_hierarchy: {
      region: cleanText(normalizedPatch.region),
      district: cleanText(normalizedPatch.district),
      city: cleanText(normalizedPatch.city),
      neighborhood: cleanText(normalizedPatch.neighborhood),
      area: cleanText(normalizedPatch.area),
      street_name: cleanText(normalizedPatch.street_name)
    },
    ...(resolvedLocationLabel ? { resolved_location_label: resolvedLocationLabel } : {}),
    ...(pinMove ? pinMove.extra : {}),
    ...(hasExactCoordinates && !pinMove ? {
      map_pin_confirmed: true,
      map_pin_source: cleanText(normalizedPatch.map_pin_source) || 'king_review',
      map_pin_confirmed_at: new Date().toISOString()
    } : {})
  }));
  idx += 1;

  setParts.push('updated_at = NOW()');

  const updated = await db.query(
    `UPDATE properties
     SET ${setParts.join(', ')}
     WHERE id = $1
     RETURNING id`,
    values
  );

  return updated.rows[0] || null;
}

const ADMIN_REVIEW_STAGES = new Set([
  'submitted',
  'source_review',
  'review_queue',
  'pending_review',
  'in_review',
  'under_review',
  'needs_more_details',
  'held',
  'resubmitted'
]);

const ADMIN_REVIEW_EDITABLE_FIELDS = new Set([
  'title', 'description', 'listing_type', 'listingType', 'type', 'category',
  'property_type', 'price', 'price_period', 'transaction_type', 'transactionType',
  'commercial_mode', 'commercial_intent', 'title_type', 'region', 'district',
  'city', 'neighborhood', 'area', 'address', 'street_name', 'location_name',
  'location_confidence', 'geocoding_provider', 'place_id', 'map_pin_source',
  'latitude', 'longitude', 'lat', 'lng', 'lon', 'long', 'lister_name',
  'lister_phone', 'lister_email', 'bedrooms', 'bathrooms', 'amenities',
  'nearest_university', 'distance_to_uni_km', 'room_type', 'room_arrangement',
  'gender_pref', 'students_welcome', 'student_universities',
  'student_room_label', 'land_title_available', 'landTitleAvailable',
  'title_available', 'titleAvailable', 'price_fx_as_of',
  ...LISTING_EXTRA_TIMESTAMP_FIELDS
]);

function adminReviewListingPatchFromBody(body = {}) {
  const nested = body.listing && typeof body.listing === 'object' && !Array.isArray(body.listing)
    ? body.listing
    : (body.listing_patch && typeof body.listing_patch === 'object' && !Array.isArray(body.listing_patch)
      ? body.listing_patch
      : (body.listingPatch && typeof body.listingPatch === 'object' && !Array.isArray(body.listingPatch)
        ? body.listingPatch
        : null));
  if (nested) return normalizeListingTimestampFields(nested);
  return normalizeListingTimestampFields(Object.fromEntries(
    Object.entries(body || {}).filter(([key]) => ADMIN_REVIEW_EDITABLE_FIELDS.has(key) || isListingTimestampField(key))
  ));
}

router.get('/summary', async (req, res, next) => {
  try {
    const payload = await adminCachedPayload('admin-summary-v6-launch-traffic', ADMIN_DASHBOARD_CACHE_TTL_MS, async () => {
      const [
        properties,
        coreSnapshot,
        engagementSnapshot,
        launchTrafficSnapshot,
        topAreas48h,
        topListingTypes48h,
        trafficSources48h
      ] = await Promise.all([
        loadAdminPropertiesSummaryFast(),
        loadAdminCoreSummarySnapshot(),
        loadAdminEngagementSummarySnapshot(),
        loadAdminLaunchTrafficSnapshot(),
        adminSummaryRows(
          `SELECT
            p.extra_fields->>'canonical_location_id' AS canonical_location_id,
            COUNT(*)::int AS events
           FROM analytics_events e
           JOIN properties p
             ON p.id::text = COALESCE(NULLIF(e.payload->>'property_id', ''), NULLIF(e.payload->>'listing_id', ''))
           WHERE e.created_at >= NOW() - INTERVAL '2 days'
             AND e.event_name IN ('property_open','property_view','property_search','near_me_search')
             AND COALESCE(p.extra_fields->>'canonical_location_id', '') <> ''
             AND COALESCE(p.extra_fields->>'canonical_location_level', '') NOT IN ('district', 'region')
           GROUP BY 1
           ORDER BY events DESC, canonical_location_id ASC
           LIMIT 5`,
          [],
          { timeoutMs: 1200 }
        ),
        adminSummaryRows(
          `SELECT
            COALESCE(NULLIF(payload->>'listing_type', ''), NULLIF(payload->>'tab', ''), 'unknown') AS listing_type,
            COUNT(*)::int AS events
           FROM analytics_events
           WHERE created_at >= NOW() - INTERVAL '2 days'
             AND event_name IN ('property_open','property_view','property_search','near_me_search')
           GROUP BY 1
           ORDER BY events DESC, listing_type ASC
           LIMIT 5`,
          [],
          { timeoutMs: 650 }
        ),
        adminSummaryRows(
          `SELECT
            COALESCE(NULLIF(payload->>'traffic_source', ''), NULLIF(payload->>'utm_source', ''), NULLIF(source, ''), 'direct') AS source,
            COALESCE(NULLIF(payload->>'traffic_medium', ''), NULLIF(payload->>'utm_medium', ''), 'none') AS medium,
            COUNT(DISTINCT client_id)::int AS visitors,
            COUNT(*)::int AS events
           FROM analytics_events
           WHERE created_at >= NOW() - INTERVAL '2 days'
             AND event_name IN ('property_open','property_view','page_view','property_search','page_open')
           GROUP BY 1, 2
           ORDER BY visitors DESC, events DESC, source ASC
           LIMIT 8`,
          [],
          { timeoutMs: 1200 }
        )
      ]);

      const agents = adminSummarySlice(coreSnapshot, {
        total: 'agents_total',
        pending: 'agents_pending',
        approved: 'agents_approved'
      });
      const reports = adminSummarySlice(coreSnapshot, { total: 'reports_total', open: 'reports_open' });
      const requests = adminSummarySlice(coreSnapshot, { total: 'property_requests_total' });
      const inquiries = adminSummarySlice(coreSnapshot, { total: 'inquiries_total' });
      const users = adminSummarySlice(coreSnapshot, {
        total: 'users_total',
        active: 'users_active',
        suspended: 'users_suspended',
        phone_verified: 'users_phone_verified',
        weekly_tips_opt_in: 'users_weekly_tips_opt_in',
        marketing_opt_in: 'users_marketing_opt_in',
        social_linked: 'users_social_linked'
      });
      const engagement = adminSummarySlice(engagementSnapshot, {
        property_views: 'property_views',
        property_saves: 'property_saves',
        broker_profile_views: 'broker_profile_views',
        property_inquiries: 'property_inquiries',
        route_events: 'route_events'
      });
      const engagement48h = adminSummarySlice(launchTrafficSnapshot, {
        property_views: 'property_views_48h',
        unique_visitors: 'unique_visitors_48h',
        property_saves: 'property_saves_48h',
        property_inquiries: 'property_inquiries_48h',
        route_events: 'route_events_48h'
      });
      const launchTraffic = adminSummarySlice(launchTrafficSnapshot, {
        unique_visitors_30m: 'unique_visitors_30m',
        unique_visitors_today: 'unique_visitors_today'
      });
      const fallbackReasons = [properties, coreSnapshot, engagementSnapshot, launchTrafficSnapshot]
        .map((row) => row?._fallback_reason)
        .filter(Boolean);
      return rememberAdminSummaryLastKnownGood({
      ok: true,
      data: {
        properties,
        agents: adminNullableSummaryRow(agents),
        users: adminNullableSummaryRow(users),
        reports: adminNullableSummaryRow(reports),
        propertyRequests: adminNullableSummaryRow(requests),
        inquiries: adminNullableSummaryRow(inquiries),
        engagement: adminNullableSummaryRow(engagement),
        ai_insights: {
          launch_traffic: adminNullableSummaryRow(launchTraffic),
          last_48h: adminNullableSummaryRow(engagement48h),
          top_areas: topAreas48h.map((row) => {
            const canonical = canonicalLocationByKey(row.canonical_location_id);
            return canonical ? {
              area: `${canonical.name}, ${canonical.district}`,
              canonical_location_id: canonical.key,
              canonical_location_level: canonical.level,
              events: row.events
            } : null;
          }).filter(Boolean),
          top_listing_types: topListingTypes48h,
          traffic_sources: trafficSources48h
        }
      },
      meta: {
        cache: 'admin_summary_v6_launch_traffic',
        cache_ttl_ms: ADMIN_DASHBOARD_CACHE_TTL_MS,
        public_count_marker: PUBLIC_INVENTORY_METRICS_MARKER,
        generated_at: new Date().toISOString(),
        partial: fallbackReasons.length > 0,
        ...(fallbackReasons.length ? { fallback_reason: [...new Set(fallbackReasons)].join(',') } : {})
      }
      });
    });

    return res.json(rememberAdminSummaryLastKnownGood(payload));
  } catch (error) {
    logger.warn('Admin summary route returned fallback payload after producer failure', {
      reason: adminSummaryFallbackReason(error),
      code: error?.code,
      message: error?.message
    });
    try {
      return res.status(200).json(await buildAdminSummaryFallbackPayload(error));
    } catch (fallbackError) {
      return next(fallbackError);
    }
  }
});

router.get('/command-centre', async (_req, res, next) => {
  try {
    const payload = await adminCachedPayload('admin-command-centre-v5-partial-safe', ADMIN_DASHBOARD_CACHE_TTL_MS, async () => {
    const metricResults = await Promise.all([
      adminCommandCentreMetric('pending_listings', () => adminActionableReviewQueueCount({ timeoutMs: 3000 })),
      adminCommandCentreMetric('live_listings', () => safeCount(`SELECT COUNT(*)::int AS total FROM properties p WHERE ${adminPublicLiveListingFastWhere('p')}`)),
      adminCommandCentreMetric('deleted_listings', () => safeCount("SELECT COUNT(*)::int AS total FROM properties WHERE status = 'deleted'")),
      adminCommandCentreMetric('hidden_listings', () => safeCount("SELECT COUNT(*)::int AS total FROM properties WHERE status = 'hidden'")),
      adminCommandCentreMetric('broker_pending', () => safeCount("SELECT COUNT(*)::int AS total FROM agents WHERE status = 'pending' OR COALESCE(registration_status, 'not_registered') <> 'registered'")),
      adminCommandCentreMetric('broker_approved', () => safeCount("SELECT COUNT(*)::int AS total FROM agents WHERE status = 'approved' AND COALESCE(registration_status, 'not_registered') = 'registered'")),
      adminCommandCentreMetric('open_leads', () => safeCount(`${adminLeadUnionSql()} SELECT COUNT(*)::int AS total FROM all_leads WHERE is_test = FALSE AND deleted_at IS NULL AND lead_status IN ${OPEN_LEAD_STATUS_SQL}`)),
      adminCommandCentreMetric('hot_leads', () => safeCount(`${adminLeadUnionSql()} SELECT COUNT(*)::int AS total FROM all_leads WHERE priority IN ('high','urgent') OR lead_score >= 50`)),
      adminCommandCentreMetric('overdue_tasks', () => safeCount("SELECT COUNT(*)::int AS total FROM lead_tasks WHERE status = 'open' AND due_at < NOW()")),
      adminCommandCentreMetric('whatsapp_needs_human', () => safeCount("SELECT COUNT(*)::int AS total FROM whatsapp_conversation_state WHERE status IN ('needs_human','escalated')")),
      adminCommandCentreMetric('failed_emails', () => safeCount("SELECT COUNT(*)::int AS total FROM email_logs WHERE status IN ('failed','provider_missing','bounced','error')")),
      adminCommandCentreMetric('failed_whatsapp', () => safeCount(FAILED_WHATSAPP_SQL)),
      adminCommandCentreMetric('advertising_open_leads', () => safeCount("SELECT COUNT(*)::int AS total FROM advertising_inquiries WHERE status IN ('new','contacted','proposal_sent')")),
      adminCommandCentreMetric('live_ads', () => safeCount("SELECT COUNT(*)::int AS total FROM advertising_campaigns WHERE status = 'live'")),
      adminCommandCentreMetric('paid_revenue_ugx', () => safeOne("SELECT COALESCE(SUM(paid_amount_ugx), 0)::bigint AS total FROM advertising_campaigns WHERE payment_status = 'paid'", [], { total: 0 }).then((row) => Number(row.total || 0))),
      adminCommandCentreMetric('quoted_pipeline_ugx', () => safeOne("SELECT COALESCE(SUM(quoted_amount_ugx), 0)::bigint AS total FROM advertising_campaigns WHERE status NOT IN ('cancelled')", [], { total: 0 }).then((row) => Number(row.total || 0))),
      adminCommandCentreMetric('test_listings', () => safeCount(
        `SELECT COUNT(*)::int AS total
         FROM properties
         WHERE COALESCE(extra_fields->>'is_test', '') = 'true'
            OR COALESCE(extra_fields->>'launch_proof', '') = 'true'
            OR LOWER(COALESCE(title, '')) ~ '(qa|test|delete|dummy|sample|launch proof)'
            OR LOWER(COALESCE(lister_email, '')) LIKE '%makaug.invalid%'`
      )),
      adminCommandCentreMetric('test_users', () => safeCount(
        `SELECT COUNT(*)::int AS total
         FROM users
         WHERE LOWER(COALESCE(email, '')) LIKE '%makaug.invalid%'
            OR LOWER(CONCAT_WS(' ', first_name, last_name, email)) ~ '(qa|test|delete|dummy|sample)'`
      )),
      adminCommandCentreMetric('property_requests', () => safeCount('SELECT COUNT(*)::int AS total FROM property_requests'))
    ]);
    const metricsByKey = Object.fromEntries(metricResults.map((metric) => [metric.key, metric.value]));
    const metricFallbacks = metricResults
      .filter((metric) => metric.fallback_reason)
      .map((metric) => ({ metric: metric.key, reason: metric.fallback_reason }));
    const {
      pending_listings: pendingListings,
      live_listings: liveListings,
      deleted_listings: deletedListings,
      hidden_listings: hiddenListings,
      broker_pending: brokerPending,
      broker_approved: brokerApproved,
      open_leads: crmLeads,
      hot_leads: hotLeads,
      overdue_tasks: overdueTasks,
      whatsapp_needs_human: whatsappNeedsHuman,
      failed_emails: failedEmails,
      failed_whatsapp: failedWhatsapp,
      advertising_open_leads: adOpenLeads,
      live_ads: liveAds,
      paid_revenue_ugx: paidRevenue,
      quoted_pipeline_ugx: quotedPipeline,
      test_listings: testListings,
      test_users: testUsers,
      property_requests: propertyRequests
    } = metricsByKey;

    const decisions = [
      {
        key: 'listing_review',
        label: 'Listings waiting for approval',
        value: pendingListings,
        priority: pendingListings ? 'high' : 'clear',
        route: '/admin/moderation',
        tab: 'review',
        action: 'Approve, reject, hide, or request changes before anything goes live.'
      },
      {
        key: 'broker_review',
        label: 'Broker accounts needing review',
        value: brokerPending,
        priority: brokerPending ? 'high' : 'clear',
        route: '/admin/accounts',
        tab: 'accounts',
        action: 'Review ID, privacy consent, status, and send access only after approval.'
      },
      {
        key: 'lead_follow_up',
        label: 'Open CRM leads',
        value: crmLeads,
        priority: hotLeads || overdueTasks ? 'high' : crmLeads ? 'medium' : 'clear',
        route: '/admin/crm',
        tab: 'notifications',
        action: 'Follow hot and overdue leads first; assign owner action where needed.'
      },
      {
        key: 'whatsapp_handoff',
        label: 'WhatsApp needs human',
        value: whatsappNeedsHuman,
        priority: whatsappNeedsHuman ? 'high' : 'clear',
        route: '/admin/whatsapp-inbox',
        tab: 'whatsapp',
        action: 'Open escalated conversations, reply, resolve, or hand over to owner.'
      },
      {
        key: 'advertising_revenue',
        label: 'Advertising pipeline',
        value: adOpenLeads,
        priority: adOpenLeads ? 'medium' : 'clear',
        route: '/admin/advertising',
        tab: 'ads',
        action: 'Turn advertiser interest into campaign drafts, invoices, payments, and live placements.'
      },
      {
        key: 'communication_health',
        label: 'Failed communication logs',
        value: failedEmails + failedWhatsapp,
        priority: failedEmails + failedWhatsapp ? 'high' : 'clear',
        route: '/admin/notifications',
        tab: 'notifications',
        action: 'Check failed email and WhatsApp logs before launch traffic increases.'
      },
      {
        key: 'launch_cleanup',
        label: 'QA/test records hidden by clean mode',
        value: testListings + testUsers,
        priority: testListings + testUsers ? 'medium' : 'clear',
        route: '/admin/listings',
        tab: 'listings',
        action: 'Default view hides obvious test records; uncheck clean mode when you need to audit them.'
      }
    ];

    return {
      ok: true,
      data: {
        generated_at: new Date().toISOString(),
        metrics: {
          pending_listings: pendingListings,
          live_listings: liveListings,
          hidden_listings: hiddenListings,
          deleted_listings: deletedListings,
          broker_pending: brokerPending,
          broker_approved: brokerApproved,
          open_leads: crmLeads,
          hot_leads: hotLeads,
          overdue_tasks: overdueTasks,
          whatsapp_needs_human: whatsappNeedsHuman,
          failed_emails: failedEmails,
          failed_whatsapp: failedWhatsapp,
          advertising_open_leads: adOpenLeads,
          live_ads: liveAds,
          paid_revenue_ugx: paidRevenue,
          quoted_pipeline_ugx: quotedPipeline,
          test_records: testListings + testUsers,
          property_requests: propertyRequests
        },
        decisions
      },
      meta: {
        cache: 'admin_command_centre_v5_partial_safe',
        cache_ttl_ms: ADMIN_DASHBOARD_CACHE_TTL_MS,
        generated_at: new Date().toISOString(),
        partial: metricFallbacks.length > 0,
        metric_fallbacks: metricFallbacks
      }
    };
    });

    return res.json(payload);
  } catch (error) {
    return next(error);
  }
});

router.get('/recent', async (req, res, next) => {
  try {
    const [recentProperties, recentAgents, recentReports, recentUsers, recentPropertyRequests] = await Promise.all([
      db.query(
        `SELECT id, title, listing_type, district, status, created_at
         FROM properties
         ORDER BY created_at DESC
         LIMIT 20`
      ),
      db.query(
        `SELECT id, full_name, company_name, licence_number, status, created_at
         FROM agents
         ORDER BY created_at DESC
         LIMIT 20`
      ),
      db.query(
        `SELECT id, property_reference, reason, status, created_at
         FROM report_listings
         ORDER BY created_at DESC
         LIMIT 20`
      ),
      db.query(
        `SELECT
          id,
          first_name,
          last_name,
          phone,
          email,
          role,
          status,
          phone_verified,
          marketing_opt_in,
          weekly_tips_opt_in,
          preferred_contact_channel,
          oauth_provider,
          last_login_at,
          created_at
         FROM users
         ORDER BY created_at DESC
         LIMIT 20`
      ),
      db.query(
        `SELECT
          id,
          full_name,
          phone,
          email,
          preferred_locations,
          listing_type,
          max_budget,
          requirements,
          created_at
         FROM property_requests
         ORDER BY created_at DESC
         LIMIT 20`
      )
    ]);

    return res.json({
      ok: true,
      data: {
        recentProperties: recentProperties.rows,
        recentAgents: recentAgents.rows,
        recentReports: recentReports.rows,
        recentUsers: recentUsers.rows,
        recentPropertyRequests: recentPropertyRequests.rows
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/properties/review-queue', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const includeTestLike = parseBooleanLike(req.query.include_test_like || req.query.includeTestLike, false);
    const includeTotal = parseBooleanLike(req.query.include_total || req.query.includeTotal, false);
    const includeImages = parseBooleanLike(req.query.include_images || req.query.includeImages, false);
    const queueType = cleanText(req.query.queue || req.query.queue_type || req.query.queueType).toLowerCase();
    const filters = [queueType === 'found_online'
      ? adminFoundOnlineReviewQueueWhere('p')
      : (includeTestLike ? adminActiveReviewQueueWhere('p') : adminActionableReviewQueueWhere('p'))];
    const values = [];
    const search = cleanText(req.query.search || req.query.q);
    const listingType = cleanText(req.query.listing_type || req.query.type).toLowerCase();

    if (listingType && LISTING_TYPES.includes(listingType)) {
      filters.push(listingTypeMatchSql('p', listingType, values));
    }
    if (search) filters.push(propertyListingSearchClause('p', search, values));

    const where = `WHERE ${filters.join(' AND ')}`;
    const cacheKey = JSON.stringify({
      route: 'admin-review-queue-v7-authoritative-status',
      page,
      limit,
      includeTestLike,
      includeTotal,
      includeImages,
      search,
      listingType,
      queueType
    });

    const payload = await adminCachedPayload(cacheKey, ADMIN_REVIEW_QUEUE_CACHE_TTL_MS, async () => {
      let exactTotal = null;
      let exactTotalAvailable = false;
      let countFallbackReason = '';
      if (includeTotal || search || listingType) {
        const countRow = await safeOne(
          `SELECT COUNT(*)::int AS total FROM properties p ${where}`,
          values,
          { total: 0 },
          { timeoutMs: 2000, acquireTimeoutMs: ADMIN_REVIEW_QUEUE_ACQUIRE_TIMEOUT_MS }
        );
        exactTotal = Number(countRow.total || 0);
        countFallbackReason = countRow._fallback_reason || '';
        exactTotalAvailable = !countFallbackReason;
      }

      const imageSelect = includeImages
        ? "COALESCE(img.url, NULLIF(p.extra_fields->>'primary_image_url', ''), NULLIF(p.extra_fields->'video_still_urls'->>0, '')) AS primary_image_url"
        : "COALESCE(NULLIF(p.extra_fields->>'primary_image_url', ''), NULLIF(p.extra_fields->'video_still_urls'->>0, '')) AS primary_image_url";
      const imageJoin = includeImages
        ? `LEFT JOIN LATERAL (
           SELECT i.url
           FROM property_images i
           WHERE i.property_id = p.id
           ORDER BY i.is_primary DESC, i.sort_order ASC, i.created_at ASC
           LIMIT 1
         ) img ON true`
        : '';
      const rowLimit = limit + 1;
      const rows = await adminTimedQuery(
          `SELECT
             p.id,
             p.title,
             p.listing_type,
             p.property_type,
             p.district,
             p.area,
             p.price,
             p.price_currency,
             p.price_original_currency,
             p.price_original,
             p.price_fx_rate_ugx,
             p.price_fx_as_of,
             p.price_on_application,
             p.price_period,
             p.status,
             p.moderation_stage,
             p.moderation_notes,
             p.moderation_reason,
             p.inquiry_reference,
             p.source,
             p.listed_via,
             p.lister_type,
             p.agent_id,
             p.lister_name,
             p.lister_phone,
             p.lister_email,
             p.created_at,
             p.updated_at,
             p.extra_fields,
             CONCAT('/property/', p.id::text) AS property_url,
             ${imageSelect}
           FROM properties p
           ${imageJoin}
           ${where}
           ORDER BY p.updated_at DESC NULLS LAST, p.created_at DESC NULLS LAST, p.id DESC
           LIMIT $${values.length + 1}
           OFFSET $${values.length + 2}`,
        [...values, rowLimit, offset],
        ADMIN_REVIEW_QUEUE_QUERY_TIMEOUT_MS,
        { acquireTimeoutMs: ADMIN_REVIEW_QUEUE_ACQUIRE_TIMEOUT_MS }
      );
      const rawRows = rows.rows || [];

      const hasMore = rawRows.length > limit;
      const responseRows = rawRows.slice(0, limit);
      const inferredTotal = offset + responseRows.length + (hasMore ? 1 : 0);
      const total = exactTotalAvailable ? exactTotal : inferredTotal;
      const pagination = toPagination(total, page, limit);
      if (!exactTotalAvailable) pagination.totalPages = page + (hasMore ? 1 : 0);

      return {
        ok: true,
        data: responseRows,
        pagination,
        meta: {
          status: 'review_queue',
          cache: 'admin_review_queue_v7_authoritative_status',
          cache_ttl_ms: ADMIN_REVIEW_QUEUE_CACHE_TTL_MS,
          include_test_like: includeTestLike,
          include_total: includeTotal,
          include_images: includeImages,
          queue_type: queueType || 'all',
          has_more: hasMore,
          total_exact: exactTotalAvailable,
          partial_total: !exactTotalAvailable,
          count_fallback_reason: countFallbackReason,
          row_fallback_reason: '',
          count_filter: queueType === 'found_online'
            ? 'admin_found_online_review_queue'
            : (includeTestLike ? 'admin_active_review_queue' : 'admin_actionable_review_queue'),
          source_quality_filter: 'stored_suppression_flag_only',
          status_precedence: 'final_property_status_overrides_stale_moderation_stage',
          pending_statuses: ADMIN_PENDING_REVIEW_STATUSES,
          final_statuses_excluded: ADMIN_FINAL_REVIEW_STATUSES
        }
      };
    });

    return res.json(payload);
  } catch (error) {
    return next(error);
  }
});

router.get('/properties/actioned', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const includeTestLike = parseBooleanLike(req.query.include_test_like || req.query.includeTestLike, false);
    const includeTotal = parseBooleanLike(req.query.include_total || req.query.includeTotal, false);
    const includeImages = parseBooleanLike(req.query.include_images || req.query.includeImages, false);
    const finalStatuses = adminSqlList(ADMIN_FINAL_REVIEW_STATUSES);
    const filters = [`(
      LOWER(COALESCE(p.status, '')) IN (${finalStatuses})
      OR LOWER(COALESCE(p.moderation_stage, '')) IN (${finalStatuses})
    )`];
    const values = [];
    const search = cleanText(req.query.search || req.query.q);
    const listingType = cleanText(req.query.listing_type || req.query.type).toLowerCase();

    if (!includeTestLike) filters.push(`NOT ${adminLaunchTestListingFastCondition('p')}`);
    if (listingType && LISTING_TYPES.includes(listingType)) {
      filters.push(listingTypeMatchSql('p', listingType, values));
    }
    if (search) filters.push(propertyListingSearchClause('p', search, values));

    const where = `WHERE ${filters.join(' AND ')}`;
    const cacheKey = JSON.stringify({
      route: 'admin-actioned-v1',
      page,
      limit,
      includeTestLike,
      includeTotal,
      includeImages,
      search,
      listingType
    });

    const payload = await adminCachedPayload(cacheKey, ADMIN_REVIEW_QUEUE_CACHE_TTL_MS, async () => {
      let exactTotal = null;
      let exactTotalAvailable = false;
      let countFallbackReason = '';
      if (includeTotal || search || listingType) {
        const countRow = await safeOne(
          `SELECT COUNT(*)::int AS total FROM properties p ${where}`,
          values,
          { total: 0 },
          { timeoutMs: 2000 }
        );
        exactTotal = Number(countRow.total || 0);
        countFallbackReason = countRow._fallback_reason || '';
        exactTotalAvailable = !countFallbackReason;
      }

      const imageSelect = includeImages
        ? "COALESCE(img.url, NULLIF(p.extra_fields->>'primary_image_url', ''), NULLIF(p.extra_fields->'video_still_urls'->>0, '')) AS primary_image_url"
        : "COALESCE(NULLIF(p.extra_fields->>'primary_image_url', ''), NULLIF(p.extra_fields->'video_still_urls'->>0, '')) AS primary_image_url";
      const imageJoin = includeImages
        ? `LEFT JOIN LATERAL (
           SELECT i.url
           FROM property_images i
           WHERE i.property_id = p.id
           ORDER BY i.is_primary DESC, i.sort_order ASC, i.created_at ASC
           LIMIT 1
         ) img ON true`
        : '';
      const rowLimit = limit + 1;
      let rowFallbackReason = '';
      let rawRows = [];
      try {
        const rows = await adminTimedQuery(
          `SELECT
             p.id,
             p.title,
             p.listing_type,
             p.property_type,
             p.district,
             p.area,
             p.price,
             p.price_currency,
             p.price_original_currency,
             p.price_original,
             p.price_fx_rate_ugx,
             p.price_fx_as_of,
             p.price_on_application,
             p.price_period,
             p.status,
             p.moderation_stage,
             p.moderation_notes,
             p.moderation_reason,
             p.inquiry_reference,
             p.source,
             p.listed_via,
             p.lister_type,
             p.agent_id,
             p.lister_name,
             p.lister_phone,
             p.lister_email,
             p.created_at,
             p.updated_at,
             p.reviewed_at,
             p.approved_at,
             p.extra_fields,
             CONCAT('/property/', p.id::text) AS property_url,
             ${imageSelect}
           FROM properties p
           ${imageJoin}
           ${where}
           ORDER BY COALESCE(p.reviewed_at, p.approved_at, p.updated_at, p.created_at) DESC NULLS LAST, p.id DESC
           LIMIT $${values.length + 1}
           OFFSET $${values.length + 2}`,
          [...values, rowLimit, offset],
          9000
        );
        rawRows = rows.rows || [];
      } catch (error) {
        rowFallbackReason = adminSafeQueryFallbackReason(error);
        if (!rowFallbackReason) throw error;
      }

      const hasMore = rawRows.length > limit;
      const responseRows = rawRows.slice(0, limit);
      const inferredTotal = offset + responseRows.length + (hasMore ? 1 : 0);
      const total = exactTotalAvailable ? exactTotal : inferredTotal;
      const pagination = toPagination(total, page, limit);
      if (!exactTotalAvailable) pagination.totalPages = page + (hasMore ? 1 : 0);

      return {
        ok: true,
        data: responseRows,
        pagination,
        meta: {
          status: 'actioned',
          cache: 'admin_actioned_v1',
          cache_ttl_ms: ADMIN_REVIEW_QUEUE_CACHE_TTL_MS,
          include_test_like: includeTestLike,
          include_total: includeTotal,
          include_images: includeImages,
          has_more: hasMore,
          total_exact: exactTotalAvailable,
          partial_total: !exactTotalAvailable,
          count_fallback_reason: countFallbackReason,
          row_fallback_reason: rowFallbackReason,
          final_statuses_included: ADMIN_FINAL_REVIEW_STATUSES
        }
      };
    });

    return res.json(payload);
  } catch (error) {
    return next(error);
  }
});

// GET /api/admin/properties/video-still-candidates
//
// What the cover-photo job would pick up next, and why it is not picking
// anything up. On 9 Oct 2026 eight WhatsApp properties sat with no usable
// image; the job had either never looked at them or looked and failed, and
// both cases were invisible from the outside because a failure to SELECT has
// no property to attach itself to. This runs the scheduler's own query and
// returns the rows, or the database error, so the next one is read rather
// than guessed at.
router.get('/video-caption-conflicts', async (req, res, next) => {
  try {
    const { listVideoCaptionConflicts } = require('../services/videoCaptionOcrService');
    const data = await listVideoCaptionConflicts();
    return res.json({ ok: true, data });
  } catch (error) {
    return next(error);
  }
});

router.get('/properties/video-still-candidates', async (req, res) => {
  try {
    const backfill = require('../scripts/backfill-whatsapp-video-stills');
    const { selectionQuery } = require('../services/videoStillScheduler');
    const sql = selectionQuery(backfill);
    const result = await db.query(sql.replace(/LIMIT 1\s*$/, 'LIMIT 20'));
    return res.json({
      ok: true,
      data: {
        count: result.rows.length,
        candidates: result.rows.map((row) => ({
          id: row.id,
          status: row.status,
          created_at: row.created_at,
          attempted_at: row.extra_fields?.video_still_auto_attempted_at || null,
          attempts: Number(row.extra_fields?.video_still_auto_attempts || 0),
          last_error: row.extra_fields?.video_still_auto_error || null
        }))
      }
    });
  } catch (error) {
    // Deliberately returned rather than passed to next(): the error IS the
    // answer this endpoint exists to give.
    return res.json({ ok: false, error: String(error?.message || error).slice(0, 500) });
  }
});

// Admin > Live & Featured (C19, 10 Oct 2026). It timed out after 8 s on every
// refresh ("Rows loaded here 0 / 4353"): two whole-table counts with ILIKE on
// every description, then 100 rows with their full extra_fields. Now: one count
// (cached for 60 s when there is no search), 50 rows a page by default, a small
// extra_fields subset, and a server-side search by id, MK ref or title.
const ADMIN_LIVE_COUNT_CACHE_MS = 60 * 1000;
const adminLiveCountCache = new Map();
const ADMIN_LIVE_EXTRA_KEYS = [
  'featured', 'featured_at', 'found_online', 'found_online_candidate', 'sourced_inventory_candidate',
  'social_search_candidate', 'source_platform', 'source_url', 'price_on_application',
  'is_test', 'qa_test_delete', 'soft_launch_test', 'launch_proof', 'non_public_test'
];
function adminLiveSearchClause(q, values, alias = 'p') {
  const term = cleanText(q).slice(0, 120);
  if (!term) return '';
  const direct = listingDirectLookup(term);
  if (direct) {
    return `AND ${listingDirectLookupClause(alias, direct, values)}`;
  }
  values.push(`%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`);
  return `AND (${alias}.title ILIKE $${values.length} OR ${alias}.inquiry_reference ILIKE $${values.length} OR ${alias}.area ILIKE $${values.length})`;
}

async function adminLiveCounts(publicLiveCondition, cacheKey, { search = '', values = [] } = {}) {
  const cached = !search ? adminLiveCountCache.get(cacheKey) : null;
  if (cached && Date.now() - cached.at < ADMIN_LIVE_COUNT_CACHE_MS) return cached.counts;
  const result = await db.query(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE ${adminFeaturedListingCondition('p')})::int AS featured_total
       FROM properties p
      WHERE ${publicLiveCondition} ${search}`,
    values
  );
  const counts = { total: Number(result.rows[0]?.total || 0), featured_total: Number(result.rows[0]?.featured_total || 0) };
  if (!search) adminLiveCountCache.set(cacheKey, { at: Date.now(), counts });
  return counts;
}

router.get('/properties/live', async (req, res, next) => {
  try {
    const { page } = parsePagination(req.query);
    const limit = Math.min(Math.max(parseInt(req.query.limit || '50', 10) || 50, 1), 100);
    const offset = (page - 1) * limit;
    const includeTestLike = parseBooleanLike(req.query.include_test_like || req.query.includeTestLike, false);
    const publicLiveCondition = includeTestLike ? publicLivePropertyStatusSql('p') : adminPublicLiveListingWhere('p');
    const searchValues = [];
    const search = adminLiveSearchClause(req.query.q || req.query.search || '', searchValues);

    const counts = await adminLiveCounts(publicLiveCondition, includeTestLike ? 'all' : 'public', { search, values: searchValues });
    // Without a search the public total is the same query as the page total
    // (no second whole-table scan); with include_test_like it is counted once.
    const publicInventory = includeTestLike
      ? await adminLiveCounts(adminPublicLiveListingWhere('p'), 'public')
      : (search ? await adminLiveCounts(publicLiveCondition, 'public') : counts);
    const total = counts.total;
    const values = [...searchValues, limit, offset];
    const rows = await db.query(
      `SELECT
        p.id,
        p.title,
        p.listing_type,
        p.district,
        p.area,
        p.price,
        p.price_period,
        p.status,
        p.source,
        p.listed_via,
        p.sold_at,
        p.inquiry_reference,
        p.lister_name,
        p.lister_phone,
        p.lister_email,
        p.created_at,
        p.updated_at,
        p.reviewed_at,
        p.approved_at,
        p.last_moderation_notification_at,
        jsonb_strip_nulls(jsonb_build_object(${ADMIN_LIVE_EXTRA_KEYS.map((key) => `'${key}', p.extra_fields->'${key}'`).join(', ')})) AS extra_fields,
        CONCAT('/property/', p.id::text) AS property_url,
        TRUE AS public_visible,
        (COALESCE(p.extra_fields->>'featured', 'false') IN ('true', '1', 'yes')) AS featured,
        p.extra_fields->>'featured_at' AS featured_at,
        COALESCE(p.approved_at, p.reviewed_at, p.updated_at, p.created_at) AS live_at,
        COALESCE(p.approved_at, p.reviewed_at, p.updated_at, p.created_at) + INTERVAL '14 days' AS follow_up_due_at,
        (NOW() >= COALESCE(p.approved_at, p.reviewed_at, p.updated_at, p.created_at) + INTERVAL '14 days') AS follow_up_due,
        img.url AS primary_image_url
       FROM properties p
       LEFT JOIN LATERAL (
         SELECT i.url
         FROM property_images i
         WHERE i.property_id = p.id
         ORDER BY i.is_primary DESC, i.sort_order ASC, i.created_at ASC
         LIMIT 1
       ) img ON true
       WHERE ${publicLiveCondition} ${search}
       ORDER BY live_at DESC, p.id DESC
       LIMIT $${values.length - 1}
       OFFSET $${values.length}`,
      values
    );

    const parity = {
      public_visible_total: publicInventory.total,
      featured_total: publicInventory.featured_total
    };
    return res.json({
      ok: true,
      data: rows.rows,
      pagination: toPagination(total, page, limit),
      summary: {
        public_inventory: {
          ...parity,
          page_rows: rows.rows.length,
          total_rows: total
        }
      },
      meta: {
        status: 'live',
        include_test_like: includeTestLike,
        search: search ? cleanText(req.query.q || req.query.search || '').slice(0, 120) : null,
        public_parity: {
          ...parity,
          page_rows: rows.rows.length,
          total_rows: total,
          same_as_public_api: Boolean(search) || (!includeTestLike && total === parity.public_visible_total),
          public_api_endpoint: '/api/properties?status=approved&public_only=1',
          featured_api_endpoint: '/api/properties?status=approved&featured=true&public_only=1&sort=featured'
        }
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/sourced-inventory-candidates/seed', async (req, res, next) => {
  try {
    await writeAudit('admin_generic_candidate_seed_rejected', {
      source: SOURCED_INVENTORY_CANDIDATE_SOURCE,
      reason: 'generic_candidates_retired_found_online_only'
    }, adminActorId(req));
    return res.status(410).json({
      ok: false,
      error: 'Generic placeholder candidates are retired. Use found-online source posts/imports only.'
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/bakaima-authorised-land-listings/seed', async (req, res, next) => {
  try {
    const replace = req.body?.replace !== false;
    const result = await seedBakaimaAuthorisedListings({
      db,
      replace
    });
    await writeAudit('admin_bakaima_authorised_land_listings_seeded', {
      source: SOURCED_INVENTORY_CANDIDATE_SOURCE,
      batch_id: BAKAIMA_BATCH_ID,
      replace,
      created_properties: result.created_properties,
      contact: result.contact
    }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return next(error);
  }
});

router.post('/carnelian-authorised-listings/seed', async (req, res, next) => {
  try {
    const replace = req.body?.replace !== false;
    const result = await seedCarnelianAuthorisedListings({
      db,
      replace
    });
    await writeAudit('admin_carnelian_authorised_listings_seeded', {
      source: SOURCED_INVENTORY_CANDIDATE_SOURCE,
      batch_id: CARNELIAN_BATCH_ID,
      replace,
      created_properties: result.created_properties,
      agent: result.agent
    }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return next(error);
  }
});

router.post('/social-search-authorised-listings/seed', async (req, res, next) => {
  try {
    const replace = req.body?.replace !== false;
    const result = await seedSocialSearchAuthorisedListings({
      db,
      replace
    });
    await writeAudit('admin_social_search_authorised_listings_seeded', {
      source: SOURCED_INVENTORY_CANDIDATE_SOURCE,
      batch_id: SOCIAL_SEARCH_BATCH_ID,
      replace,
      created_properties: result.created_properties,
      existing_properties: result.existing_properties,
      review_queue_properties: result.review_queue_properties,
      already_live_or_approved_properties: result.already_live_or_approved_properties?.length || 0,
      source_review_count: result.source_review_count || 0,
      daily_target_status: result.daily_target_status,
      agents: result.agents
    }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return next(error);
  }
});

router.post('/found-online-source-posts/import', async (req, res, next) => {
  try {
    const posts = Array.isArray(req.body?.posts)
      ? req.body.posts
      : (Array.isArray(req.body) ? req.body : []);
    const dryRun = req.body?.dry_run === true || req.body?.dryRun === true;
    const result = await queueFoundOnlineSourcePostListings({
      db,
      posts,
      dryRun,
      createProfilesForRepeatedSourcesOnly: false
    });
    await writeAudit('admin_found_online_source_posts_imported', {
      source: SOURCED_INVENTORY_CANDIDATE_SOURCE,
      batch_id: FOUND_ONLINE_SOURCE_POST_IMPORT_BATCH_ID,
      dry_run: dryRun,
      received_posts: result.received_posts,
      normalized_posts: result.normalized_posts,
      eligible_to_queue_count: result.eligible_to_queue_count,
      created_properties: result.created_properties,
      existing_properties: result.existing_properties,
      review_queue_properties: result.review_queue_properties,
      source_review_count: result.source_review_count,
      daily_target_status: result.daily_target_status
    }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return next(error);
  }
});

router.post('/social-platform-posts/sweep', async (req, res, next) => {
  try {
    const platform = req.body?.platform || 'all';
    const dryRun = req.body?.dry_run === true || req.body?.dryRun === true;
    const maxSources = Math.min(60, Math.max(1, parseInt(req.body?.max_sources || req.body?.maxSources || 50, 10) || 50));
    const sourceOffset = req.body?.source_offset || req.body?.sourceOffset || 0;
    const maxResultsPerSource = Math.min(25, Math.max(1, parseInt(req.body?.max_results || req.body?.maxResults || 25, 10) || 25));
    const maxPagesPerSource = 1;
    const youtubeJobMode = req.body?.youtube_job_mode || req.body?.youtubeJobMode || 'all';
    const searchMode = req.body?.x_search_mode || req.body?.xSearchMode || 'all';
    const lookbackDays = req.body?.lookback_days || req.body?.lookbackDays || 0;
    const publishedAfter = req.body?.published_after || req.body?.publishedAfter || socialSweepPublishedAfter();
    const xPublishedAfter = req.body?.x_published_after || req.body?.xPublishedAfter || publishedAfter;
    const focus = req.body?.focus || req.body?.sweep_focus || req.body?.sweepFocus || '';
    const result = await runSocialPlatformPostSweep({
      db,
      platform,
      focus,
      dryRun,
      maxSources,
      sourceOffset,
      maxResultsPerSource,
      maxPagesPerSource,
      youtubeJobMode,
      searchMode,
      lookbackDays,
      xPublishedAfter,
      publishedAfter,
      timeBudgetMs: 45000
    });
    await writeAudit('admin_social_platform_posts_sweep', {
      source: SOURCED_INVENTORY_CANDIDATE_SOURCE,
      batch_id: SOCIAL_PLATFORM_POST_DISCOVERY_BATCH_ID,
      platform,
      focus,
      dry_run: dryRun,
      published_after: publishedAfter,
      x_published_after: xPublishedAfter,
      tiktok_capture_task_count: result.tiktok?.capture_task_count || 0,
      facebook_capture_task_count: result.facebook?.capture_task_count || 0,
      instagram_capture_task_count: result.instagram?.capture_task_count || 0,
      youtube_search_job_count: result.youtube?.search_job_count || 0,
      youtube_api_configured: result.youtube?.api_configured === true,
      youtube_live_ready_count: result.youtube?.confidence_summary?.live_ready_count || 0,
      youtube_direct_phone_count: result.youtube?.confidence_summary?.direct_phone_count || 0,
      x_search_job_count: result.x?.search_job_count || 0,
      x_api_configured: result.x?.api_configured === true,
      discovered_posts_count: result.discovered_posts_count || 0,
      created_properties: result.import_result?.created_properties || 0,
      existing_properties: result.import_result?.existing_properties || 0,
      review_queue_properties: result.import_result?.review_queue_properties || 0,
      elapsed_ms: result.performance?.elapsed_ms || 0,
      time_budget_ms: result.performance?.time_budget_ms || 0,
      partial_results: result.partial_results === true || result.performance?.partial_results === true,
      time_budget_exhausted: result.time_budget_exhausted === true || result.performance?.time_budget_exhausted === true,
    }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return next(error);
  }
});

router.get('/x-source-drip', async (_req, res, next) => {
  try {
    const result = await getXSourceDripStatus(db);
    return res.json({ ok: true, data: result });
  } catch (error) {
    return next(error);
  }
});

router.patch('/x-source-drip', async (req, res, next) => {
  try {
    const state = await updateXSourceDripConfig(db, req.body || {});
    await writeAudit('admin_x_source_drip_configured', {
      state: {
        enabled: state.enabled,
        cursor_offset: state.cursor_offset,
        source_count: state.source_count,
        base_interval_minutes: state.base_interval_minutes,
        batch_size: state.batch_size,
        max_results: state.max_results,
        search_mode: state.search_mode,
        published_after: state.published_after,
        target_reviewable: state.target_reviewable,
        monthly_read_cap: state.monthly_read_cap,
        monthly_read_count: state.monthly_read_count
      }
    }, adminActorId(req));
    return res.json({ ok: true, data: await getXSourceDripStatus(db) });
  } catch (error) {
    return next(error);
  }
});

router.get('/featured-rotation', async (_req, res, next) => {
  try {
    return res.json({
      ok: true,
      data: await loadFeaturedRotationStatus(db)
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/featured-rotation/run-once', async (req, res, next) => {
  try {
    const actorId = adminActorId(req);
    const result = await runFeaturedRotation(db, {
      force: true,
      actorId
    });
    await writeAudit('admin_featured_rotation_run_once', {
      marker: FEATURED_ROTATION_MARKER,
      status: result.status || result.reason || '',
      changed: result.changed === true,
      selected_count: Number(result.selected_count || 0),
      selected_ids: result.selected_ids || [],
      missing: result.missing || [],
      rejection_summary: result.rejection_summary || {}
    }, actorId);
    return res.status(result.ok === false ? 409 : 200).json({ ok: result.ok !== false, data: result });
  } catch (error) {
    return next(error);
  }
});

router.post('/x-source-drip/start', async (req, res, next) => {
  try {
    const state = await startXSourceDrip(db, req.body || {});
    await writeAudit('admin_x_source_drip_started', {
      cursor_offset: state.cursor_offset,
      source_count: state.source_count,
      interval_minutes: state.base_interval_minutes,
      batch_size: state.batch_size,
      max_results: state.max_results,
      published_after: state.published_after,
      monthly_read_cap: state.monthly_read_cap,
      monthly_read_count: state.monthly_read_count
    }, adminActorId(req));
    return res.json({ ok: true, data: await getXSourceDripStatus(db) });
  } catch (error) {
    return next(error);
  }
});

router.post('/x-source-drip/pause', async (req, res, next) => {
  try {
    const reason = cleanText(req.body?.reason || 'paused_by_admin');
    const state = await pauseXSourceDrip(db, reason);
    await writeAudit('admin_x_source_drip_paused', {
      reason: state.pause_reason,
      cursor_offset: state.cursor_offset
    }, adminActorId(req));
    return res.json({ ok: true, data: await getXSourceDripStatus(db) });
  } catch (error) {
    return next(error);
  }
});

router.post('/x-source-drip/run-once', async (req, res, next) => {
  try {
    const result = await runXSourceDripOnce(db, {
      force: req.body?.force !== false,
      actorId: adminActorId(req)
    });
    await writeAudit('admin_x_source_drip_run_once', {
      ok: result.ok === true,
      skipped: result.skipped === true,
      reason: result.reason || result.error || '',
      result: result.result || null
    }, adminActorId(req));
    return res.status(result.ok === false ? 500 : 200).json({ ok: result.ok !== false, data: result });
  } catch (error) {
    return next(error);
  }
});

router.get('/youtube-source-drip', async (_req, res, next) => {
  try {
    const result = await getYouTubeSourceDripStatus(db);
    return res.json({ ok: true, data: result });
  } catch (error) {
    return next(error);
  }
});

router.patch('/youtube-source-drip', async (req, res, next) => {
  try {
    const state = await updateYouTubeSourceDripConfig(db, req.body || {});
    await writeAudit('admin_youtube_source_drip_configured', {
      state: {
        enabled: state.enabled,
        cursor_offset: state.cursor_offset,
        source_count: state.source_count,
        base_interval_minutes: state.base_interval_minutes,
        batch_size: state.batch_size,
        max_results: state.max_results,
        job_mode: state.job_mode,
        published_after: state.published_after,
        target_reviewable: state.target_reviewable,
        monthly_read_cap: state.monthly_read_cap,
        monthly_read_count: state.monthly_read_count
      }
    }, adminActorId(req));
    return res.json({ ok: true, data: await getYouTubeSourceDripStatus(db) });
  } catch (error) {
    return next(error);
  }
});

router.post('/youtube-source-drip/start', async (req, res, next) => {
  try {
    const state = await startYouTubeSourceDrip(db, req.body || {});
    await writeAudit('admin_youtube_source_drip_started', {
      cursor_offset: state.cursor_offset,
      source_count: state.source_count,
      interval_minutes: state.base_interval_minutes,
      batch_size: state.batch_size,
      max_results: state.max_results,
      job_mode: state.job_mode,
      published_after: state.published_after,
      monthly_read_cap: state.monthly_read_cap,
      monthly_read_count: state.monthly_read_count
    }, adminActorId(req));
    return res.json({ ok: true, data: await getYouTubeSourceDripStatus(db) });
  } catch (error) {
    return next(error);
  }
});

router.post('/youtube-source-drip/pause', async (req, res, next) => {
  try {
    const reason = cleanText(req.body?.reason || 'paused_by_admin');
    const state = await pauseYouTubeSourceDrip(db, reason);
    await writeAudit('admin_youtube_source_drip_paused', {
      reason: state.pause_reason,
      cursor_offset: state.cursor_offset
    }, adminActorId(req));
    return res.json({ ok: true, data: await getYouTubeSourceDripStatus(db) });
  } catch (error) {
    return next(error);
  }
});

router.post('/youtube-source-drip/run-once', async (req, res, next) => {
  try {
    const result = await runYouTubeSourceDripOnce(db, {
      force: req.body?.force !== false,
      actorId: adminActorId(req)
    });
    await writeAudit('admin_youtube_source_drip_run_once', {
      ok: result.ok === true,
      skipped: result.skipped === true,
      reason: result.reason || result.error || '',
      result: result.result || null
    }, adminActorId(req));
    return res.status(result.ok === false ? 500 : 200).json({ ok: result.ok !== false, data: result });
  } catch (error) {
    return next(error);
  }
});

router.get('/marketplace-drip', async (_req, res, next) => {
  try {
    return res.json({ ok: true, data: await getMarketplaceDripStatus(db) });
  } catch (error) {
    return next(error);
  }
});

router.post('/marketplace-drip/seed-registry', async (req, res, next) => {
  try {
    const result = await seedMarketplaceSourceRegistry(db);
    await writeAudit('admin_marketplace_drip_registry_seeded', result, adminActorId(req));
    return res.json({ ok: true, data: { result, status: await getMarketplaceDripStatus(db) } });
  } catch (error) {
    return next(error);
  }
});

router.post('/marketplace-drip/import-source-candidates', async (req, res, next) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!rows.length) return res.status(400).json({ ok: false, error: 'rows[] is required.' });
    const result = await importMarketplaceSourceCandidates(db, rows, { actorId: adminActorId(req) });
    await writeAudit('admin_marketplace_source_candidates_imported', result, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return next(error);
  }
});

router.post('/marketplace-drip/relevance-audit', async (req, res, next) => {
  try {
    const dryRun = req.body?.dry_run !== false;
    const result = await auditMarketplaceRelevance(db, {
      dryRun,
      actorId: adminActorId(req)
    });
    await writeAudit(dryRun ? 'admin_marketplace_relevance_dry_run' : 'admin_marketplace_relevance_purge', {
      marker: result.marker,
      scanned: result.scanned,
      clean: result.clean,
      hidden: result.hidden,
      queued_review: result.queued_review,
      reasons: result.reasons
    }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return next(error);
  }
});

router.patch('/marketplace-drip', async (req, res, next) => {
  try {
    const state = await updateMarketplaceDripConfig(db, req.body || {});
    await writeAudit('admin_marketplace_drip_configured', {
      cursor_offset: state.cursor_offset,
      interval_minutes: state.base_interval_minutes,
      batch_size: state.batch_size,
      monthly_request_cap: state.monthly_request_cap,
      target_businesses: state.target_businesses
    }, adminActorId(req));
    return res.json({ ok: true, data: await getMarketplaceDripStatus(db) });
  } catch (error) {
    return next(error);
  }
});

router.post('/marketplace-drip/start', async (req, res, next) => {
  try {
    const state = await startMarketplaceDrip(db, req.body || {});
    await writeAudit('admin_marketplace_drip_started', {
      cursor_offset: state.cursor_offset,
      interval_minutes: state.base_interval_minutes,
      batch_size: state.batch_size,
      monthly_request_cap: state.monthly_request_cap
    }, adminActorId(req));
    return res.json({ ok: true, data: await getMarketplaceDripStatus(db) });
  } catch (error) {
    return next(error);
  }
});

router.post('/marketplace-drip/pause', async (req, res, next) => {
  try {
    const state = await pauseMarketplaceDrip(db, cleanText(req.body?.reason || 'paused_by_admin'));
    await writeAudit('admin_marketplace_drip_paused', {
      reason: state.pause_reason,
      cursor_offset: state.cursor_offset
    }, adminActorId(req));
    return res.json({ ok: true, data: await getMarketplaceDripStatus(db) });
  } catch (error) {
    return next(error);
  }
});

router.post('/marketplace-drip/run-once', async (req, res, next) => {
  try {
    const result = await runMarketplaceDripOnce(db, {
      force: req.body?.force !== false,
      actorId: adminActorId(req)
    });
    await writeAudit('admin_marketplace_drip_run_once', {
      ok: result.ok === true,
      skipped: result.skipped === true,
      reason: result.reason || result.error || '',
      result: result.result || null
    }, adminActorId(req));
    return res.status(result.ok === false ? 500 : 200).json({ ok: result.ok !== false, data: result });
  } catch (error) {
    return next(error);
  }
});

router.post('/tiktok-source-posts/import', async (req, res, next) => {
  try {
    const posts = Array.isArray(req.body?.posts)
      ? req.body.posts
      : (Array.isArray(req.body) ? req.body : []);
    const urls = Array.isArray(req.body?.urls) ? req.body.urls : [];
    const rawText = req.body?.raw_text || req.body?.rawText || req.body?.text || '';
    const dryRun = req.body?.dry_run === true || req.body?.dryRun === true;
    const fetchOembed = req.body?.fetch_oembed !== false && req.body?.fetchOembed !== false;
    const result = await importTikTokExactVideoPosts({
      db,
      posts,
      urls,
      rawText,
      dryRun,
      fetchOembed
    });
    await writeAudit('admin_tiktok_exact_posts_imported', {
      source: SOURCED_INVENTORY_CANDIDATE_SOURCE,
      batch_id: SOCIAL_PLATFORM_POST_DISCOVERY_BATCH_ID,
      dry_run: dryRun,
      exact_video_url_count: result.exact_video_url_count,
      oembed_fetch_count: result.oembed_fetch_count,
      created_properties: result.created_properties,
      existing_properties: result.existing_properties,
      review_queue_properties: result.review_queue_properties,
      source_review_count: result.source_review_count,
    }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return next(error);
  }
});

router.post('/tiktok-autopublish-agent/run', async (req, res, next) => {
  try {
    const dryRun = req.body?.dry_run !== false && req.body?.dryRun !== false;
    if (!dryRun && !harvestAutomationEnabled()) {
      return res.status(503).json({
        ok: false,
        error: 'Harvest automation is disabled pending Dave verification.',
      });
    }
    const confirmReview = req.body?.confirm_review === true || req.body?.confirmReview === true
      || req.body?.confirm_live === true || req.body?.confirmLive === true;
    const posts = Array.isArray(req.body?.posts)
      ? req.body.posts
      : (Array.isArray(req.body) ? req.body : []);
    const urls = Array.isArray(req.body?.urls) ? req.body.urls : [];
    const hashtagSequence = Array.isArray(req.body?.hashtag_sequence)
      ? req.body.hashtag_sequence
      : (Array.isArray(req.body?.hashtagSequence) ? req.body.hashtagSequence : undefined);
    const result = await runTikTokAutopublishAgent({
      db,
      hashtag: req.body?.hashtag || req.body?.tag || 'ugandarealestate',
      hashtagSequence,
      policyMode: req.body?.policy_mode || req.body?.policyMode || 'strict',
      liveLimit: req.body?.live_limit || req.body?.liveLimit || 5,
      reviewLimit: req.body?.review_limit || req.body?.reviewLimit || 100,
      scanLimit: req.body?.scan_limit || req.body?.scanLimit || 250,
      dryRun,
      confirmReview,
      posts,
      urls,
      rawText: req.body?.raw_text || req.body?.rawText || req.body?.text || '',
      fetchOembed: req.body?.fetch_oembed !== false && req.body?.fetchOembed !== false
    });
    await writeAudit('admin_tiktok_autopublish_agent_run', {
      batch_id: SOCIAL_PLATFORM_POST_DISCOVERY_BATCH_ID,
      dry_run: dryRun,
      confirm_review: confirmReview,
      legacy_confirm_live_alias_used: req.body?.confirm_live === true || req.body?.confirmLive === true,
      hashtag: result.hashtag,
      review_queue_before: result.review_queue_before,
      review_queue_after: result.review_queue_after,
      scanned_candidates: result.scanned_candidates,
      published_live_count: result.published_live_count,
      ready_review_count: result.ready_review_count,
      blocked_count: result.blocked_count,
      not_100_percent_reason: result.not_100_percent_reason || ''
    }, adminActorId(req));
    return res.status(result.ok === false ? 400 : 200).json({ ok: result.ok !== false, data: result });
  } catch (error) {
    return next(error);
  }
});

router.post('/exact-social-source-posts/import', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    const posts = Array.isArray(req.body?.posts)
      ? req.body.posts
      : (Array.isArray(req.body) ? req.body : []);
    const urls = Array.isArray(req.body?.urls) ? req.body.urls : [];
    const rawText = req.body?.raw_text || req.body?.rawText || req.body?.text || '';
    const dryRun = req.body?.dry_run === true || req.body?.dryRun === true;
    const fetchOembed = req.body?.fetch_oembed !== false && req.body?.fetchOembed !== false;
    const fetchPublicMetadata = req.body?.fetch_public_metadata !== false && req.body?.fetchPublicMetadata !== false;
    const preparedFromPreview = req.body?.prepared_from_preview === true || req.body?.preparedFromPreview === true;
    const result = await importExactSocialSourcePosts({
      db,
      posts,
      urls,
      rawText,
      dryRun,
      fetchOembed,
      fetchPublicMetadata,
      skipImageHashLookup: dryRun || preparedFromPreview
    });
    if (!dryRun) {
      await recordHarvestImportResult(db, result, { eventType: 'exact_social_import' }).catch((error) => {
        logger.warn('Admin harvest import event logging failed', { message: error.message });
      });
    }
    if (!dryRun && (
      Number(result.created_properties || 0) > 0
      || Number(result.existing_properties || 0) > 0
    )) {
      clearAdminReviewQueueCache();
    }
    await writeAudit('admin_exact_social_source_posts_imported', {
      source: SOURCED_INVENTORY_CANDIDATE_SOURCE,
      batch_id: SOCIAL_PLATFORM_POST_DISCOVERY_BATCH_ID,
      dry_run: dryRun,
      exact_social_url_count: result.exact_social_url_count,
      metadata_fetch_count: result.metadata_fetch_count,
      image_hash_lookup_count: result.image_hash_lookup_count,
      prepared_from_preview: preparedFromPreview,
      tiktok_oembed_attempted: result.server_enrichment?.attempted || 0,
      tiktok_oembed_succeeded: result.server_enrichment?.succeeded || 0,
      tiktok_oembed_failed: result.server_enrichment?.failed || 0,
      harvest_marker: result.marker || '',
      created_properties: result.created_properties,
      existing_properties: result.existing_properties,
      review_queue_properties: result.review_queue_properties,
      source_review_count: result.source_review_count,
    }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    const missingQueueSchema = error?.code === '42703' && /transaction_type/i.test(String(error?.message || ''));
    const persistenceFailure = missingQueueSchema
      || error?.code === 'FOUND_ONLINE_PERSISTENCE_CHECK_FAILED'
      || error?.code === 'FOUND_ONLINE_QUEUE_EMPTY';
    if (persistenceFailure) {
      return res.status(503).json({
        ok: false,
        error: missingQueueSchema
          ? 'Found Online queue storage is not ready. Apply database migration 079_commercial_transaction_subtype.sql, then retry.'
          : 'Found Online rows were not persisted. Nothing was queued; retry after the storage check is repaired.',
        code: error.code || 'FOUND_ONLINE_QUEUE_UNAVAILABLE'
      });
    }
    return next(error);
  }
});

router.post('/property-source-registry/seed', async (req, res, next) => {
  try {
    const result = await seedPropertySourceRegistry({ db });
    await writeAudit('admin_property_source_registry_seeded', {
      source: SOURCED_INVENTORY_CANDIDATE_SOURCE,
      batch_id: PROPERTY_SOURCE_REGISTRY_BATCH_ID,
      upserted_sources: result.upserted_sources,
      pruned_stale_sources: result.pruned_stale_sources,
      by_platform: result.by_platform
    }, adminActorId(req));
    return res.json({
      ok: true,
      data: {
        ...result,
        summary: summarizePropertySourceRegistry()
      }
    });
  } catch (error) {
    return next(error);
  }
});

function publicPropertySourceRegistrySeedJob(job = propertySourceRegistrySeedJob) {
  if (!job) {
    return {
      exists: false,
      status: 'idle',
      marker: 'source-registry-async-seed-20260715',
    };
  }
  return {
    exists: true,
    id: job.id,
    status: job.status,
    marker: 'source-registry-async-seed-20260715',
    started_at: job.started_at,
    finished_at: job.finished_at || null,
    elapsed_ms: job.finished_at
      ? new Date(job.finished_at).getTime() - new Date(job.started_at).getTime()
      : Date.now() - new Date(job.started_at).getTime(),
    phase: job.phase || '',
    upserted_sources: job.upserted_sources || 0,
    total_sources: job.total_sources || 0,
    batch_size: job.batch_size || 0,
    result: job.result || null,
    error: job.error || null,
  };
}

function startPropertySourceRegistrySeedJob(req) {
  if (propertySourceRegistrySeedJob?.status === 'running') {
    return {
      already_running: true,
      job: publicPropertySourceRegistrySeedJob(propertySourceRegistrySeedJob),
    };
  }

  const job = {
    id: crypto.randomUUID(),
    status: 'running',
    started_at: new Date().toISOString(),
    phase: 'queued',
    upserted_sources: 0,
    total_sources: 0,
    batch_size: 0,
    result: null,
    error: null,
  };
  propertySourceRegistrySeedJob = job;
  const actorId = adminActorId(req);

  setImmediate(async () => {
    try {
      const result = await seedPropertySourceRegistry({
        db,
        onProgress: (progress = {}) => {
          job.phase = progress.phase || job.phase;
          job.upserted_sources = Number(progress.upserted_sources || job.upserted_sources || 0);
          job.total_sources = Number(progress.total_sources || job.total_sources || 0);
          job.batch_size = Number(progress.batch_size || job.batch_size || 0);
        },
      });
      job.status = 'completed';
      job.phase = 'completed';
      job.finished_at = new Date().toISOString();
      job.result = {
        upserted_sources: result.upserted_sources,
        pruned_stale_sources: result.pruned_stale_sources,
        by_platform: result.by_platform,
        by_status: result.by_status,
        returned_count: result.returned_count,
      };
      await writeAudit('admin_property_source_registry_seeded_async', {
        source: SOURCED_INVENTORY_CANDIDATE_SOURCE,
        batch_id: PROPERTY_SOURCE_REGISTRY_BATCH_ID,
        job_id: job.id,
        upserted_sources: result.upserted_sources,
        pruned_stale_sources: result.pruned_stale_sources,
        by_platform: result.by_platform,
      }, actorId);
    } catch (error) {
      job.status = 'failed';
      job.phase = 'failed';
      job.finished_at = new Date().toISOString();
      job.error = {
        message: error.message || 'Source registry seed failed',
        code: error.code || null,
      };
    }
  });

  return {
    already_running: false,
    job: publicPropertySourceRegistrySeedJob(job),
  };
}

router.get('/property-source-registry/seed-status', async (_req, res) => {
  return res.json({
    ok: true,
    data: publicPropertySourceRegistrySeedJob(),
  });
});

router.post('/property-source-registry/seed-async', async (req, res) => {
  const result = startPropertySourceRegistrySeedJob(req);
  return res.status(result.already_running ? 200 : 202).json({
    ok: true,
    data: result,
  });
});

router.get('/property-source-registry', async (req, res, next) => {
  try {
    const result = await listPropertySourceRegistry({
      db,
      limit: req.query.limit || 250
    });
    return res.json({
      ok: true,
      data: {
        ...result,
        summary: summarizePropertySourceRegistry()
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/test-listings/cleanup-april-29', async (req, res, next) => {
  try {
    const actorId = adminActorId(req);
    const reason = 'Removed April 29 test batch per founder launch cleanup';
    const targetRows = await db.query(
      `SELECT
         id::text AS id,
         title,
         status,
         created_at,
         inquiry_reference,
         source,
         listed_via
       FROM properties
       WHERE created_at >= TIMESTAMPTZ '2026-04-29 00:00:00+00'
         AND created_at < TIMESTAMPTZ '2026-04-30 00:00:00+00'
         AND COALESCE(status, '') <> 'deleted'
         AND (
           COALESCE(source, '') ~* '(qa|test|seed|demo|soft_launch|launch_proof)'
           OR COALESCE(listed_via, '') ~* '(qa|test|seed|demo|soft_launch|launch_proof)'
           OR COALESCE(title, '') ~* '(qa|test|delete|dummy|sample|launch proof|soft launch|hajsk|dbdd|fgfgf|hssjjk|dkskdk|akdk|fsbf|bxb|xcv|sdgsdgd|sgsgsgsgs)'
           OR COALESCE(description, '') ~* '(qa|test|delete|dummy|sample|launch proof|soft launch|hajsk|dbdd|fgfgf|hssjjk|dkskdk|akdk|fsbf|bxb|xcv|sdgsdgd|sgsgsgsgs)'
           OR COALESCE(lister_name, '') ~* '(qa|test|delete|dummy|sample)'
           OR COALESCE(lister_email, '') ~* '(makaug\\.invalid|test@|qa@|dummy|sample)'
           OR COALESCE(inquiry_reference, '') ~* '(qa|test|dummy|sample)'
           OR COALESCE(extra_fields->>'is_test', '') ~* '^(true|1|yes)$'
           OR COALESCE(extra_fields->>'launch_proof', '') ~* '^(true|1|yes)$'
           OR COALESCE(extra_fields->>'non_public_test', '') ~* '^(true|1|yes)$'
         )
       ORDER BY created_at ASC
       LIMIT 500`
    );

    const ids = targetRows.rows.map((row) => row.id).filter(Boolean);
    if (!ids.length) {
      await writeAudit('april_29_test_batch_cleanup_checked', {
        matched: 0,
        action: 'none'
      }, actorId);
      return res.json({
        ok: true,
        data: {
          matched: 0,
          deleted: 0,
          listings: []
        }
      });
    }

    const cleanupMeta = {
      cleaned_at: new Date().toISOString(),
      actor_id: actorId,
      reason,
      scope: 'test-like properties created on 2026-04-29 only'
    };
    const updated = await db.query(
      `UPDATE properties
       SET
         status = 'deleted',
         moderation_stage = 'deleted',
         moderation_reason = $2,
         updated_at = NOW(),
         extra_fields = COALESCE(extra_fields, '{}'::jsonb)
           || jsonb_build_object('april_29_test_batch_cleanup', $3::jsonb)
       WHERE id::text = ANY($1::text[])
       RETURNING id::text AS id, title, status, created_at, inquiry_reference`,
      [ids, reason, JSON.stringify(cleanupMeta)]
    );

    for (const row of updated.rows) {
      try {
        const previous = targetRows.rows.find((item) => item.id === row.id);
        await db.query(
          `INSERT INTO property_moderation_events (
            property_id,
            actor_id,
            action,
            status_from,
            status_to,
            reason,
            notes,
            delivery
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
          [
            row.id,
            actorId,
            'april_29_test_batch_cleanup',
            previous?.status || null,
            'deleted',
            reason,
            'Soft-deleted from Motherboard Listing Control; ordinary non-test listings from the same date were not matched.',
            JSON.stringify(cleanupMeta)
          ]
        );
      } catch (_error) {
        // The cleanup itself should not fail if the audit trail insert has a temporary schema issue.
      }
    }

    await writeAudit('april_29_test_batch_cleanup', {
      matched: ids.length,
      deleted: updated.rows.length,
      listings: updated.rows.map((row) => ({
        id: row.id,
        title: row.title,
        inquiry_reference: row.inquiry_reference
      }))
    }, actorId);

    return res.json({
      ok: true,
      data: {
        matched: ids.length,
        deleted: updated.rows.length,
        listings: updated.rows
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/test-listings/cleanup-live', async (req, res, next) => {
  try {
    const actorId = adminActorId(req);
    const reason = 'Removed launch/test listings from live and featured controls';
    const testCondition = adminLaunchTestListingCondition('p');
    const targetRows = await db.query(
      `SELECT
         p.id::text AS id,
         p.title,
         p.status,
         p.created_at,
         p.approved_at,
         p.inquiry_reference,
         p.source,
         p.listed_via,
         (COALESCE(p.extra_fields->>'featured', 'false') IN ('true', '1', 'yes')) AS featured
       FROM properties p
       WHERE COALESCE(p.status, '') <> 'deleted'
         AND (
           p.status IN ('approved','sold','hidden')
           OR COALESCE(p.extra_fields->>'featured', 'false') IN ('true', '1', 'yes')
         )
         AND ${testCondition}
       ORDER BY COALESCE(p.approved_at, p.reviewed_at, p.updated_at, p.created_at) DESC
       LIMIT 1000`
    );

    const ids = targetRows.rows.map((row) => row.id).filter(Boolean);
    if (!ids.length) {
      await writeAudit('live_test_listing_cleanup_checked', {
        matched: 0,
        action: 'none'
      }, actorId);
      return res.json({
        ok: true,
        data: {
          matched: 0,
          deleted: 0,
          listings: []
        }
      });
    }

    const cleanupMeta = {
      cleaned_at: new Date().toISOString(),
      actor_id: actorId,
      reason,
      scope: 'test-like approved, sold, hidden, or featured properties only'
    };
    const updated = await db.query(
      `UPDATE properties
       SET
         status = 'deleted',
         moderation_stage = 'deleted',
         moderation_reason = $2,
         updated_at = NOW(),
         extra_fields = COALESCE(extra_fields, '{}'::jsonb)
           || jsonb_build_object(
             'featured', false,
             'featured_removed_at', NOW()::text,
             'live_test_listing_cleanup', $3::jsonb
           )
       WHERE id::text = ANY($1::text[])
       RETURNING id::text AS id, title, status, created_at, approved_at, inquiry_reference`,
      [ids, reason, JSON.stringify(cleanupMeta)]
    );

    for (const row of updated.rows) {
      try {
        const previous = targetRows.rows.find((item) => item.id === row.id);
        await db.query(
          `INSERT INTO property_moderation_events (
            property_id,
            actor_id,
            action,
            status_from,
            status_to,
            reason,
            notes,
            delivery
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
          [
            row.id,
            actorId,
            'live_test_listing_cleanup',
            previous?.status || null,
            'deleted',
            reason,
            'Soft-deleted because the record matched launch/test markers and should not appear in Live & Featured controls.',
            JSON.stringify({
              ...cleanupMeta,
              was_featured: previous?.featured === true
            })
          ]
        );
      } catch (_error) {
        // The cleanup should still succeed if moderation event logging is temporarily unavailable.
      }
    }

    await writeAudit('live_test_listing_cleanup', {
      matched: ids.length,
      deleted: updated.rows.length,
      listings: updated.rows.map((row) => ({
        id: row.id,
        title: row.title,
        inquiry_reference: row.inquiry_reference
      }))
    }, actorId);

    return res.json({
      ok: true,
      data: {
        matched: ids.length,
        deleted: updated.rows.length,
        listings: updated.rows
      }
    });
  } catch (error) {
    return next(error);
  }
});

async function sendAdminPropertyReview(req, res, next) {
  try {
    const review = await loadPropertyReview(req.params.id);
    if (!review) {
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }

    return res.json({ ok: true, data: review });
  } catch (error) {
    return next(error);
  }
}

router.get('/properties/:id', sendAdminPropertyReview);
router.get('/properties/:id/review', sendAdminPropertyReview);

router.get('/properties/:id/id-document', async (req, res, next) => {
  const actorId = adminActorId(req);
  try {
    if (refuseNonKing(req, res)) return undefined;
    const data = await buildListingIdentityDocumentPayload(db, req.params.id, {
      actorId,
      actorRole: req.adminAuth?.role || req.adminAuth?.type || 'admin',
      source: 'king_dashboard'
    });
    await writeAudit('admin_identity_document_accessed', {
      property_id: data.property_id,
      inquiry_reference: data.inquiry_reference || null,
      storage: data.document?.storage || null,
      expires_at: data.document?.expires_at || null
    }, actorId);
    return res.json({ ok: true, data });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

router.get('/properties/:id/live-preview', async (req, res, next) => {
  try {
    const review = await loadPropertyReview(req.params.id);
    if (!review) {
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }

    return res.json({
      ok: true,
      data: buildAdminLivePreviewPayload(review)
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/properties/:id/images', async (req, res, next) => {
  const actorId = adminActorId(req);
  const client = await db.pool.connect();
  try {
    const confirmRights = parseBooleanLike(req.body?.confirm_rights || req.body?.image_rights_confirmed, false);
    if (!confirmRights) {
      return res.status(400).json({
        ok: false,
        error: 'Admin image upload requires image rights confirmation'
      });
    }
    const requestedImages = Array.isArray(req.body?.images) ? req.body.images : [req.body || {}];
    const uploads = requestedImages
      .map((item, index) => cleanAdminListingImageUpload(item, index === 0 ? 'Primary authorised photo' : `Authorised photo ${index + 1}`))
      .filter(Boolean);
    if (!uploads.length) {
      return res.status(400).json({ ok: false, error: 'No listing images were provided' });
    }
    if (uploads.length > ADMIN_LISTING_IMAGE_MAX_COUNT) {
      return res.status(400).json({ ok: false, error: `Upload no more than ${ADMIN_LISTING_IMAGE_MAX_COUNT} listing images at once` });
    }

    await client.query('BEGIN');
    const property = await client.query('SELECT id, status FROM properties WHERE id = $1 LIMIT 1', [req.params.id]);
    if (!property.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }
    const replaceAll = parseBooleanLike(req.body?.replace_all || req.body?.replaceAll, false);
    const existingCount = await client.query('SELECT COUNT(*)::int AS count FROM property_images WHERE property_id = $1', [req.params.id]);
    const shouldMakeFirstPrimary = replaceAll || Number(existingCount.rows[0]?.count || 0) === 0 || uploads.some((image) => image.is_primary);
    if (replaceAll) {
      await client.query('DELETE FROM property_images WHERE property_id = $1', [req.params.id]);
    }
    if (shouldMakeFirstPrimary) {
      await client.query('UPDATE property_images SET is_primary = false WHERE property_id = $1', [req.params.id]);
    }
    const storedUploads = [];
    for (const [index, image] of uploads.entries()) {
      storedUploads.push({
        ...image,
        url: await (async () => {
          const storageOptions = {
            keyPrefix: `properties/${req.params.id}/admin-images`,
            filename: image.room_label || image.slot_key || `admin-photo-${index + 1}`,
            isPrivate: false,
            allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
            maxBytes: ADMIN_LISTING_IMAGE_MAX_BYTES,
            label: 'Admin listing image'
          };
          // A photo recovered from the WhatsApp bridge arrives as a link. Copy
          // it onto our own storage, or the listing points at a relay that will
          // drop it, and approval refuses it for not being uploaded to makaug.
          if (/^https:\/\//i.test(String(image.url || ''))) {
            const cached = await storeRemoteImageUrl(image.url, {
              ...storageOptions,
              allowedHosts: ADMIN_IMAGE_REHOST_HOSTS
            }).catch((error) => {
              console.warn('[admin-images] remote image could not be cached:', error.message);
              return null;
            });
            if (cached) return cached;
          }
          return prepareMediaUrlForStorage(image.url, storageOptions);
        })()
      });
    }
    // prepareMediaUrlForStorage hands back the original data: URL when storage
    // fails. Saving that leaves a "photo" approval refuses as a generated
    // image, so stop and say the upload failed instead.
    if (storedUploads.some((image) => /^data:/i.test(String(image.url || '')))) {
      await client.query('ROLLBACK');
      return res.status(502).json({
        ok: false,
        error: 'The photo could not be saved to makaug media storage, so nothing was added. Try again in a minute; if it keeps failing, media storage needs checking.'
      });
    }
    const requestedPrimaryIndex = uploads.findIndex((image) => image.is_primary);
    const created = [];
    for (const [index, image] of storedUploads.entries()) {
      const isPrimary = shouldMakeFirstPrimary
        ? (requestedPrimaryIndex >= 0 ? index === requestedPrimaryIndex : index === 0)
        : false;
      const inserted = await client.query(
        `INSERT INTO property_images (property_id, url, is_primary, sort_order, slot_key, room_label)
         VALUES ($1,$2,$3,$4,$5,$6)
         RETURNING id, url, is_primary, sort_order, slot_key, room_label, created_at`,
        [
          req.params.id,
          image.url,
          isPrimary,
          image.sort_order || index,
          image.slot_key,
          image.room_label
        ]
      );
      created.push(inserted.rows[0]);
    }
    await client.query(
      `UPDATE properties
       SET extra_fields = COALESCE(extra_fields, '{}'::jsonb)
         || jsonb_build_object(
           'consent_confirmed', true,
           'image_rights_confirmed', true,
           'image_rights_status', 'admin_uploaded_authorised_images',
           'admin_image_upload', $2::jsonb
         ),
         updated_at = NOW()
       WHERE id = $1`,
      [req.params.id, JSON.stringify({
        at: new Date().toISOString(),
        actor_id: actorId,
        action: replaceAll ? 'replace_all' : 'add',
        image_count: created.length
      })]
    );
    // The property now has usable photos, so a "no usable property image"
    // verdict from intake is out of date. Nothing used to rewrite it, and on
    // 8 Oct 2026 that left Migadde Hakim's Kasanje-Nakawuka plot unapprovable
    // with four good pictures on the screen — the only way through being
    // "Approve anyway (human verified)", which is how a gate stops meaning
    // anything. Only this one status is cleared: a social-source or
    // video-recovery block is a judgement about the media we hold, not a count,
    // and is left exactly as it was.
    await client.query(
      `UPDATE properties
          SET extra_fields = COALESCE(extra_fields, '{}'::jsonb)
            || jsonb_build_object('media_validation_status', 'passed_automated_image_gate'),
              updated_at = NOW()
        WHERE id = $1
          AND extra_fields->>'media_validation_status' = 'blocked_no_usable_property_image'`,
      [req.params.id]
    );
    await require('../services/staffPropertyMediaService').syncListingImageSummary(client, req.params.id);
    await client.query(
      `INSERT INTO property_moderation_events (property_id, actor_id, action, status_from, status_to, reason, notes, delivery)
       VALUES ($1,$2,$3,$4,$4,$5,$6,$7::jsonb)`,
      [
        req.params.id,
        actorId,
        replaceAll ? 'admin_listing_images_replaced' : 'admin_listing_images_uploaded',
        property.rows[0].status,
        'Admin confirmed image rights and uploaded authorised listing photos.',
        `${created.length} authorised image(s) ${replaceAll ? 'replaced all existing listing images' : 'added to the listing'}.`,
        JSON.stringify({ image_count: created.length, replace_all: replaceAll })
      ]
    );
    await client.query('COMMIT');
    await writeAudit(replaceAll ? 'admin_listing_images_replaced' : 'admin_listing_images_uploaded', {
      property_id: req.params.id,
      image_count: created.length,
      replace_all: replaceAll
    }, actorId);
    // Admin added photos: the cover-photo job's failure count starts afresh.
    await require('../services/videoStillScheduler').clearVideoStillAttempts(db, req.params.id);
    const review = await loadPropertyReview(req.params.id);
    return res.json({ ok: true, data: review });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  } finally {
    client.release();
  }
});

router.post('/properties/:id/videos', async (req, res, next) => {
  const actorId = adminActorId(req);
  const client = await db.pool.connect();
  try {
    const confirmRights = parseBooleanLike(req.body?.confirm_rights || req.body?.video_rights_confirmed, false);
    if (!confirmRights) {
      return res.status(400).json({
        ok: false,
        error: 'Admin video upload requires video rights confirmation'
      });
    }
    const requestedVideos = Array.isArray(req.body?.videos) ? req.body.videos : [req.body || {}];
    const uploads = requestedVideos
      .map((item, index) => cleanAdminListingVideoUpload(item, `Property video ${index + 1}`))
      .filter(Boolean);
    if (!uploads.length) {
      return res.status(400).json({ ok: false, error: 'No listing videos were provided' });
    }
    if (uploads.length > ADMIN_LISTING_VIDEO_MAX_COUNT) {
      return res.status(400).json({ ok: false, error: `Upload no more than ${ADMIN_LISTING_VIDEO_MAX_COUNT} listing videos at once` });
    }

    await client.query('BEGIN');
    const property = await client.query(
      'SELECT id, status, extra_fields FROM properties WHERE id = $1 LIMIT 1 FOR UPDATE',
      [req.params.id]
    );
    if (!property.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }
    const existingExtra = property.rows[0].extra_fields && typeof property.rows[0].extra_fields === 'object'
      ? property.rows[0].extra_fields
      : {};
    const existingUrls = Array.isArray(existingExtra.video_urls)
      ? existingExtra.video_urls.filter((url) => /^https?:\/\//i.test(String(url || '')))
      : [];
    const stored = [];
    for (const [index, video] of uploads.entries()) {
      const url = await prepareMediaUrlForStorage(video.url, {
        keyPrefix: `properties/${req.params.id}/admin-videos`,
        filename: video.label || `property-video-${index + 1}`,
        isPrivate: false,
        allowedMimeTypes: ['video/mp4'],
        maxBytes: ADMIN_LISTING_VIDEO_MAX_BYTES,
        label: 'Admin listing video'
      });
      stored.push({ url, label: video.label, sort_order: video.sort_order || index });
    }
    const mergedUrls = [...new Set([...existingUrls, ...stored.map((item) => item.url)])]
      .slice(0, ADMIN_LISTING_VIDEO_MAX_COUNT);
    const videoMetadata = mergedUrls.map((url, index) => {
      const uploaded = stored.find((item) => item.url === url);
      return {
        url,
        label: uploaded?.label || `Property video ${index + 1}`,
        sort_order: uploaded?.sort_order ?? index
      };
    });
    await client.query(
      `UPDATE properties
       SET extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $2::jsonb,
           updated_at = NOW()
       WHERE id = $1`,
      [
        req.params.id,
        JSON.stringify({
          video_url: mergedUrls[0] || null,
          video_urls: mergedUrls,
          video_tours: videoMetadata,
          video_count: mergedUrls.length,
          video_rights_confirmed: true,
          video_rights_status: 'admin_uploaded_authorised_videos',
          listing_media_pending: false,
          admin_video_upload: {
            at: new Date().toISOString(),
            actor_id: actorId,
            added_count: stored.length
          }
        })
      ]
    );
    await client.query(
      `INSERT INTO property_moderation_events (
         property_id, actor_id, action, status_from, status_to, reason, notes, delivery
       ) VALUES ($1,$2,'admin_listing_videos_uploaded',$3,$3,$4,$5,$6::jsonb)`,
      [
        req.params.id,
        actorId,
        property.rows[0].status,
        'Admin confirmed video rights.',
        `${stored.length} authorised MP4 video(s) added to the listing.`,
        JSON.stringify({ added_count: stored.length, video_count: mergedUrls.length })
      ]
    );
    await client.query('COMMIT');
    await writeAudit('admin_listing_videos_uploaded', {
      property_id: req.params.id,
      added_count: stored.length,
      video_count: mergedUrls.length
    }, actorId);
    return res.json({
      ok: true,
      data: {
        property_id: req.params.id,
        videos: videoMetadata,
        video_count: mergedUrls.length
      }
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  } finally {
    client.release();
  }
});

/**
 * A listing's videos without their sound (29 Dec 2026: an agent asked "Plz
 * mute the sound in the videos"). Each file is copied without its sound track
 * and put in place of the old one (services/listingVideoMuteService.js). One
 * call does what fits in its time; `remaining` says to call again.
 */
router.post('/properties/:id/videos/mute', async (req, res, next) => {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(String(req.params.id || ''))) return res.status(400).json({ ok: false, error: 'Invalid listing id' });
    if (!parseBooleanLike(req.body?.confirm, false)) {
      return res.status(400).json({ ok: false, error: 'Confirm before taking the sound off this listing\'s videos.' });
    }
    const data = await require('../services/listingVideoMuteService').muteListingVideos(req.params.id, { actorId: adminActorId(req) });
    if (data.muted || data.already_silent) {
      try { require('./properties').clearPublicPropertiesCache('admin_listing_videos_muted'); } catch (_) { /* best effort */ }
      await writeAudit('admin_listing_videos_muted', { property_id: req.params.id, muted: data.muted, failed: data.failed.length }, adminActorId(req)).catch(() => null);
    }
    return res.json({ ok: true, data });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

/**
 * Re-pull a listing's own video from the WhatsApp message it arrived in.
 *
 * 9 Oct 2026: two of Francis's listings (Mbalwa, Kira Shimoni) reached review
 * with no media because the duplicate-photo guard dropped their only file. The
 * original is still on the WhatsApp bridge, referenced by the message row, so
 * this fetches it, stores it, and records it on the listing. The cover-photo
 * scheduler then makes stills from it. Only the listing's own source message is
 * used; no URL is accepted from the caller.
 */
const RECOVERY_BRIDGE_HOSTS = () => new Set([
  'makaug-waha-bridge.onrender.com',
  ...[process.env.WHATSAPP_WEB_BRIDGE_URL, process.env.WAHA_BRIDGE_URL, process.env.WHATSAPP_BRIDGE_URL]
    .map((value) => { try { return new URL(String(value || '')).hostname; } catch (_e) { return ''; } })
    .filter(Boolean)
]);

router.post('/properties/:id/reattach-whatsapp-video', async (req, res, next) => {
  const actorId = adminActorId(req);
  try {
    if (!parseBooleanLike(req.body?.confirm_rights || req.body?.video_rights_confirmed, false)) {
      return res.status(400).json({ ok: false, error: 'Re-attaching a video requires video rights confirmation' });
    }
    const found = await db.query(
      `SELECT id, status, source, extra_fields FROM properties WHERE id = $1 LIMIT 1`,
      [req.params.id]
    );
    const property = found.rows[0];
    if (!property) return res.status(404).json({ ok: false, error: 'Property not found' });
    if (property.source !== 'whatsapp_employee_intake') {
      return res.status(400).json({ ok: false, error: 'Only WhatsApp employee-intake listings can be recovered this way' });
    }
    const extra = property.extra_fields && typeof property.extra_fields === 'object' ? property.extra_fields : {};
    const messageIds = [...new Set([extra.whatsapp_employee_message_id, extra.whatsapp_employee_message_id_received]
      .map((value) => String(value || '').trim()).filter(Boolean))];
    if (!messageIds.length) {
      return res.status(409).json({ ok: false, error: 'This listing does not record its source message' });
    }
    const message = await db.query(
      `SELECT payload FROM whatsapp_messages
        WHERE wa_message_id = ANY($1::text[]) AND direction = 'inbound'
        ORDER BY created_at DESC LIMIT 1`,
      [messageIds]
    );
    const payload = message.rows[0]?.payload || {};
    const mediaUrl = String(payload.mediaUrl || '').trim();
    if (!mediaUrl) return res.status(404).json({ ok: false, error: 'The source message has no media on record' });
    let parsed;
    try { parsed = new URL(mediaUrl); } catch (_e) { parsed = null; }
    if (!parsed || parsed.protocol !== 'https:' || !RECOVERY_BRIDGE_HOSTS().has(parsed.hostname)) {
      return res.status(400).json({ ok: false, error: 'The recorded media is not on the WhatsApp bridge' });
    }
    const response = await fetch(parsed.toString(), { signal: AbortSignal.timeout(90000) });
    if (!response.ok) {
      return res.status(502).json({ ok: false, error: `The bridge no longer has this file (${response.status})` });
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    const MAX_RECOVERY_BYTES = 100 * 1024 * 1024;
    if (!bytes.length || bytes.length > MAX_RECOVERY_BYTES) {
      return res.status(400).json({ ok: false, error: 'The recovered file is empty or larger than 100MB' });
    }
    if (bytes.subarray(4, 8).toString('latin1') !== 'ftyp') {
      return res.status(400).json({ ok: false, error: 'The recovered file is not an MP4 video' });
    }
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    const key = `whatsapp-employee-intake/video/${Date.now()}-${crypto.randomUUID()}-recovered.mp4`;
    const stored = await uploadBufferToS3({ bytes, mimeType: 'video/mp4', key });
    const url = stored.publicUrl || stored.internalRef;
    const existingUrls = Array.isArray(extra.video_urls) ? extra.video_urls.filter(Boolean) : [];
    const mergedUrls = [...new Set([...existingUrls, url])];
    const hashes = [...new Set([...(Array.isArray(extra.media_sha256) ? extra.media_sha256 : []), sha256])];
    await db.query(
      `UPDATE properties
          SET extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $2::jsonb,
              updated_at = NOW()
        WHERE id = $1`,
      [req.params.id, JSON.stringify({
        video_url: mergedUrls[0],
        video_urls: mergedUrls,
        video_tours: mergedUrls.map((item, index) => ({ url: item, label: `Property video ${index + 1}`, sort_order: index })),
        video_count: mergedUrls.length,
        media_sha256: hashes,
        media_count: Math.max(Number(extra.media_count) || 0, 0) + 1,
        listing_media_pending: false,
        video_still_auto_attempted_at: null,
        // A staff re-pull starts the cover-photo job's failure count afresh.
        video_still_auto_attempts: 0,
        video_still_auto_gave_up_at: null,
        media_recovered_from_whatsapp: { at: new Date().toISOString(), actor_id: actorId, bytes: bytes.length, sha256 }
      })]
    );
    await db.query(
      `INSERT INTO property_moderation_events (
         property_id, actor_id, action, status_from, status_to, reason, notes, delivery
       ) VALUES ($1,$2,'admin_whatsapp_video_reattached',$3,$3,$4,$5,$6::jsonb)`,
      [req.params.id, actorId, property.status, 'Admin confirmed video rights.',
        'Original video re-pulled from the WhatsApp message it arrived in.',
        JSON.stringify({ bytes: bytes.length, sha256 })]
    ).catch(() => {});
    await writeAudit('admin_whatsapp_video_reattached', { property_id: req.params.id, bytes: bytes.length }, actorId);
    return res.json({ ok: true, data: { property_id: req.params.id, video_count: mergedUrls.length, bytes: bytes.length } });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

router.post('/properties/:id/direct-publish', async (req, res, next) => {
  const actorId = adminActorId(req);
  const client = await db.pool.connect();
  try {
    const confirmations = {
      source_reviewed: parseBooleanLike(req.body?.source_reviewed, false),
      location_confirmed: parseBooleanLike(req.body?.location_confirmed, false),
      listing_facts_confirmed: parseBooleanLike(req.body?.listing_facts_confirmed, false),
      contact_permission_confirmed: parseBooleanLike(req.body?.contact_permission_confirmed, false),
      media_rights_confirmed: parseBooleanLike(req.body?.media_rights_confirmed, false)
    };
    const missingConfirmations = Object.entries(confirmations)
      .filter(([, value]) => !value)
      .map(([key]) => key);
    if (missingConfirmations.length) {
      return res.status(400).json({
        ok: false,
        error: 'Direct publication confirmation is incomplete',
        details: missingConfirmations
      });
    }

    await client.query('BEGIN');
    const propertyResult = await client.query(
      `SELECT p.*, a.verification_reason
       FROM properties p
       LEFT JOIN agents a ON a.id = p.agent_id
       WHERE p.id = $1
       LIMIT 1
       FOR UPDATE OF p`,
      [req.params.id]
    );
    if (!propertyResult.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }
    const property = propertyResult.rows[0];
    if (!isDirectAgentAuthorisedRecord(property) || property.source !== 'direct_agent_whatsapp') {
      await client.query('ROLLBACK');
      return res.status(403).json({ ok: false, error: 'Direct publication is limited to authorised direct-agent records' });
    }
    const photoCheck = await listingPhotoOrVideoCheck(client, property.id);
    const extra = property.extra_fields && typeof property.extra_fields === 'object' ? property.extra_fields : {};
    const videoUrls = Array.isArray(extra.video_urls)
      ? extra.video_urls.filter((url) => /^https?:\/\//i.test(String(url || '')))
      : [];
    const blockers = [];
    if (parseBooleanLike(extra.location_review_required, false)) {
      blockers.push('individual canonical location reclassification review');
    }
    if (!property.agent_id) blockers.push('agent profile');
    if (!property.district || !property.area) blockers.push('location');
    // A missing price publishes as POA. Only a missing location blocks here.
    // Implausible prices stay flagged by listingDataIntegrityReport below.
    if (!property.lister_phone) blockers.push('agent contact');
    if (!photoCheck.ok) blockers.push(`property photo: ${NO_PHOTO_OR_VIDEO_MESSAGE}`);
    if (videoUrls.length < 1) blockers.push('property video');
    const dataIntegrity = listingDataIntegrityReport(property);
    if (!dataIntegrity.ok) blockers.push(...dataIntegrity.issue_codes.map((code) => `data integrity: ${code}`));

    const pendingAgentOverride = pendingAgentOverrideRequest({
      body: req.body,
      adminAuth: req.adminAuth
    });
    const linkedAgent = await loadLinkedAgentStatus(client, property.agent_id);
    const pendingAgentDecision = evaluatePendingAgentApproval({
      agent: linkedAgent,
      override: pendingAgentOverride
    });
    if (pendingAgentDecision.blocked) {
      await client.query('ROLLBACK');
      return res.status(pendingAgentDecision.httpStatus).json(pendingAgentDecision.response);
    }

    if (blockers.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        ok: false,
        error: 'Direct listing is not ready to publish',
        details: blockers
      });
    }

    const checklist = {
      source_reviewed: true,
      location_confirmed: true,
      listing_facts_confirmed: true,
      contact_permission_confirmed: true,
      media_rights_confirmed: true,
      duplicate_checked: true,
      direct_agent_identity_pending_disclosed: true
    };
    const updated = await client.query(
      `UPDATE properties
       SET status = 'approved',
           moderation_stage = 'approved',
           moderation_checklist = $2::jsonb,
           moderation_notes = $3,
           moderation_reason = $4,
           reviewed_at = NOW(),
           approved_at = NOW(),
           reviewed_by = COALESCE($5::uuid, reviewed_by),
           extra_fields = COALESCE(extra_fields, '{}'::jsonb)
             || jsonb_build_object(
               'direct_agent_published', true,
               'direct_agent_published_at', NOW()::text,
               'direct_agent_published_by', $6::text,
               'listing_media_pending', false
             ) || (${require('../utils/listingSourcePrice').APPROVED_PRICE_EXTRA_SYNC_SQL}),
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, title, status, moderation_stage, approved_at, agent_id, extra_fields`,
      [
        req.params.id,
        JSON.stringify(checklist),
        'King reviewed the direct agent evidence, property facts, location, contact permission, photos, and videos.',
        'Approved as a direct agent-authorised listing. Agent identity verification and profile claim remain pending.',
        req.adminAuth?.userId || null,
        actorId
      ]
    );
    await client.query(
      `INSERT INTO property_moderation_events (
         property_id, actor_id, action, status_from, status_to, checklist, reason, notes, delivery
       ) VALUES ($1,$2,'direct_agent_listing_published',$3,'approved',$4::jsonb,$5,$6,$7::jsonb)`,
      [
        req.params.id,
        actorId,
        property.status,
        JSON.stringify(checklist),
        'Direct agent submission approved after evidence review.',
        'Profile remains unverified and claim-pending until identity evidence is supplied.',
        JSON.stringify({ image_count: photoCheck.total, real_photo_count: photoCheck.real_photos, video_count: videoUrls.length })
      ]
    );
    if (pendingAgentDecision.override) {
      await client.query(
        `INSERT INTO property_moderation_events (
           property_id, actor_id, action, status_from, status_to, checklist, reason, notes, delivery
         ) VALUES ($1,$2,'pending_agent_approval_override',$3,'approved',$4::jsonb,$5,$6,$7::jsonb)`,
        [
          req.params.id,
          actorId,
          property.status,
          JSON.stringify(checklist),
          pendingAgentDecision.override.reason,
          pendingAgentDecision.override.reason,
          JSON.stringify(pendingAgentDecision.override)
        ]
      );
    }
    await client.query('COMMIT');
    invalidatePublicInventoryMetricsCache('admin_direct_agent_listing_published');
    require('../services/indexNowService').notifyListing(updated.rows[0]);
    require('../services/leadDeskService').onListingApproved(db, updated.rows[0].id).catch((err) => logger.warn('Lead desk auto-match on direct agent publish failed', { property_id: updated.rows[0].id, error: err.message }));
    await writeAudit('admin_direct_agent_listing_published', {
      property_id: req.params.id,
      agent_id: updated.rows[0].agent_id,
      image_count: photoCheck.total, real_photo_count: photoCheck.real_photos,
      video_count: videoUrls.length
    }, actorId);
    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    return next(error);
  } finally {
    client.release();
  }
});

router.patch('/properties/:id/images/:imageId', async (req, res, next) => {
  const actorId = adminActorId(req);
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      `SELECT p.id AS property_id, p.status, i.id AS image_id, i.is_primary
       FROM properties p
       JOIN property_images i ON i.property_id = p.id
       WHERE p.id = $1 AND i.id = $2
       LIMIT 1`,
      [req.params.id, req.params.imageId]
    );
    if (!existing.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ ok: false, error: 'Listing image not found' });
    }

    const hasNewImage = Boolean(String(req.body?.url || req.body?.data_url || req.body?.dataUrl || '').trim());
    if (hasNewImage && !parseBooleanLike(req.body?.confirm_rights || req.body?.image_rights_confirmed, false)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ ok: false, error: 'Replacing a listing image requires image rights confirmation' });
    }
    let image = hasNewImage
      ? cleanAdminListingImageUpload(req.body || {}, cleanText(req.body?.room_label || req.body?.label) || 'Authorised property photo')
      : null;
    if (image) {
      image = {
        ...image,
        url: await prepareMediaUrlForStorage(image.url, {
          keyPrefix: `properties/${req.params.id}/admin-images`,
          filename: image.room_label || image.slot_key || `admin-photo-${req.params.imageId}`,
          isPrivate: false,
          allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
          maxBytes: ADMIN_LISTING_IMAGE_MAX_BYTES,
          label: 'Admin listing image'
        })
      };
    }
    const setParts = [];
    const values = [req.params.id, req.params.imageId];
    let paramIndex = 3;
    if (image) {
      setParts.push(`url = $${paramIndex++}`);
      values.push(image.url);
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'room_label') || Object.prototype.hasOwnProperty.call(req.body || {}, 'label') || image) {
      setParts.push(`room_label = $${paramIndex++}`);
      values.push(image?.room_label || cleanText(req.body?.room_label || req.body?.label).slice(0, 120) || null);
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'slot_key') || Object.prototype.hasOwnProperty.call(req.body || {}, 'slot') || image) {
      setParts.push(`slot_key = $${paramIndex++}`);
      values.push(image?.slot_key || cleanText(req.body?.slot_key || req.body?.slot).slice(0, 80) || null);
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'sort_order')) {
      setParts.push(`sort_order = $${paramIndex++}`);
      values.push(Math.max(0, parseInt(req.body.sort_order, 10) || 0));
    }
    const makePrimary = parseBooleanLike(req.body?.is_primary || req.body?.primary, false);
    if (makePrimary) {
      await client.query('UPDATE property_images SET is_primary = false WHERE property_id = $1', [req.params.id]);
      setParts.push('is_primary = true');
    }
    if (!setParts.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ ok: false, error: 'No image changes were provided' });
    }
    const updated = await client.query(
      `UPDATE property_images
       SET ${setParts.join(', ')}
       WHERE property_id = $1 AND id = $2
       RETURNING id, url, is_primary, sort_order, slot_key, room_label, created_at`,
      values
    );
    if (hasNewImage) {
      await client.query(
        `UPDATE properties
         SET extra_fields = COALESCE(extra_fields, '{}'::jsonb)
           || jsonb_build_object(
             'consent_confirmed', true,
             'image_rights_confirmed', true,
             'image_rights_status', 'admin_uploaded_authorised_images',
             'admin_image_upload', $2::jsonb
           ),
           updated_at = NOW()
         WHERE id = $1`,
        [req.params.id, JSON.stringify({
          at: new Date().toISOString(),
          actor_id: actorId,
          action: 'replace_one',
          image_id: req.params.imageId
        })]
      );
    }
    await client.query(
      `INSERT INTO property_moderation_events (property_id, actor_id, action, status_from, status_to, reason, notes, delivery)
       VALUES ($1,$2,$3,$4,$4,$5,$6,$7::jsonb)`,
      [
        req.params.id,
        actorId,
        hasNewImage ? 'admin_listing_image_replaced' : 'admin_listing_image_updated',
        existing.rows[0].status,
        hasNewImage ? 'Admin confirmed image rights and replaced a listing photo.' : 'Admin updated listing image metadata.',
        hasNewImage ? 'One authorised listing image was replaced.' : 'Listing image metadata was updated.',
        JSON.stringify({ image_id: req.params.imageId, primary: makePrimary, replaced: hasNewImage })
      ]
    );
    await require('../services/staffPropertyMediaService').syncListingImageSummary(client, req.params.id);
    await client.query('COMMIT');
    await writeAudit(hasNewImage ? 'admin_listing_image_replaced' : 'admin_listing_image_updated', {
      property_id: req.params.id,
      image_id: req.params.imageId,
      primary: makePrimary,
      replaced: hasNewImage
    }, actorId);
    const review = await loadPropertyReview(req.params.id);
    return res.json({ ok: true, data: review, image: updated.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  } finally {
    client.release();
  }
});


// King → Agents → Manage → Edit → Photos: put a listing's photos in a new
// order in one go (drag or the arrows). The cover stays the cover unless
// cover_id names another photo of this listing. Logged with who did it.
router.post('/properties/:id/images/reorder', async (req, res, next) => {
  const actorId = adminActorId(req);
  const ids = asArray(req.body?.image_ids).map((id) => String(id || '').trim()).filter(Boolean);
  const coverId = cleanText(req.body?.cover_id) || '';
  if (!ids.length || ids.length > 60 || new Set(ids).size !== ids.length || ids.some((id) => !/^[0-9a-f-]{36}$/i.test(id))) {
    return res.status(400).json({ ok: false, error: 'Send every photo id of the listing once, in the new order' });
  }
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const property = await client.query('SELECT id, status FROM properties WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!property.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }
    const current = (await client.query(
      `SELECT id::text AS id, is_primary, sort_order FROM property_images
        WHERE property_id = $1 AND COALESCE(slot_key, '') NOT IN ('source_evidence_original', 'quarantined_source_evidence')
        ORDER BY is_primary DESC, sort_order ASC, created_at ASC, id ASC`,
      [req.params.id]
    )).rows;
    const known = new Set(current.map((row) => row.id));
    if (ids.length !== known.size || ids.some((id) => !known.has(id))) {
      await client.query('ROLLBACK');
      return res.status(409).json({ ok: false, error: 'The photos changed since you opened this listing. Reload and try again.' });
    }
    if (coverId && !known.has(coverId)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ ok: false, error: 'The cover must be one of this listing\'s photos' });
    }
    for (const [index, id] of ids.entries()) {
      await client.query('UPDATE property_images SET sort_order = $3 WHERE property_id = $1 AND id = $2', [req.params.id, id, index]);
    }
    if (coverId) {
      await client.query('UPDATE property_images SET is_primary = (id = $2) WHERE property_id = $1', [req.params.id, coverId]);
    }
    const before = current.map((row) => row.id);
    await client.query(
      `INSERT INTO property_moderation_events (property_id, actor_id, action, status_from, status_to, reason, notes, delivery)
       VALUES ($1,$2,'admin_listing_images_reordered',$3,$3,$4,$5,$6::jsonb)`,
      [
        req.params.id,
        actorId,
        property.rows[0].status,
        'Admin reordered listing photos.',
        coverId ? 'Listing photos reordered and the cover changed.' : 'Listing photos reordered.',
        JSON.stringify({ before, after: ids, cover_id: coverId || null })
      ]
    );
    await require('../services/staffPropertyMediaService').syncListingImageSummary(client, req.params.id);
    await client.query('COMMIT');
    await writeAudit('admin_listing_images_reordered', {
      property_id: req.params.id, before, after: ids, cover_id: coverId || null
    }, actorId);
    try { require('./properties').clearPublicPropertiesCache('admin_listing_images_reordered'); } catch (_) { /* best effort */ }
    return res.json({ ok: true, data: { property_id: req.params.id, image_ids: ids, cover_id: coverId || null } });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    return next(error);
  } finally {
    client.release();
  }
});

// Rewrites the photo summary the review card reads from every row that is
// still pending (or the ids given), from property_images as they stand now.
router.post('/properties/resync-image-summaries', async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const ids = asArray(req.body?.property_ids).filter((id) => /^[0-9a-f-]{36}$/i.test(String(id)));
    const rows = ids.length
      ? ids.map((id) => ({ id }))
      : (await client.query(`SELECT id FROM properties WHERE status IN ('pending', 'pending_review', 'draft') ORDER BY created_at DESC LIMIT 500`)).rows;
    const { syncListingImageSummary } = require('../services/staffPropertyMediaService');
    const results = [];
    for (const row of rows) {
      const summary = await syncListingImageSummary(client, row.id);
      results.push({ id: row.id, ...summary });
    }
    await writeAudit('admin_listing_image_summaries_resynced', { count: results.length }, adminActorId(req));
    return res.json({ ok: true, data: { results } });
  } catch (error) {
    return next(error);
  } finally {
    client.release();
  }
});

router.delete('/properties/:id/images/:imageId', async (req, res, next) => {
  const actorId = adminActorId(req);
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      `DELETE FROM property_images
       WHERE property_id = $1 AND id = $2
       RETURNING id, is_primary, url`,
      [req.params.id, req.params.imageId]
    );
    if (!existing.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ ok: false, error: 'Listing image not found' });
    }
    if (existing.rows[0].is_primary) {
      await client.query(
        `UPDATE property_images
         SET is_primary = true
         WHERE id = (
           SELECT id
           FROM property_images
           WHERE property_id = $1
           ORDER BY sort_order ASC, created_at ASC
           LIMIT 1
         )`,
        [req.params.id]
      );
    }
    await require('../services/staffPropertyMediaService').syncListingImageSummary(client, req.params.id);
    await client.query(
      `INSERT INTO property_moderation_events (property_id, actor_id, action, reason, notes, delivery)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
      [
        req.params.id,
        actorId,
        'admin_listing_image_deleted',
        'Admin removed listing photo.',
        'One listing image was removed from King review.',
        JSON.stringify({ image_id: req.params.imageId })
      ]
    );
    await client.query('COMMIT');
    // Its fingerprint goes with it: Agent 007 can then put the photo on the
    // listing it belongs to (8 Dec 2026, the Kira house's photos).
    if (existing.rows[0].url) {
      require('../services/propertyPhotoFingerprintService')
        .releasePhotoFingerprint(db, { propertyId: req.params.id, url: existing.rows[0].url })
        .catch(() => null);
    }
    await writeAudit('admin_listing_image_deleted', {
      property_id: req.params.id,
      image_id: req.params.imageId
    }, actorId);
    const review = await loadPropertyReview(req.params.id);
    return res.json({ ok: true, data: review });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    return next(error);
  } finally {
    client.release();
  }
});

router.post('/properties/:id/external-duplicate-scan', async (req, res, next) => {
  try {
    const property = await db.query(
      `SELECT *
       FROM properties
       WHERE id = $1
       LIMIT 1`,
      [req.params.id]
    );
    if (!property.rows.length) {
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }

    const images = await db.query(
      `SELECT id, url, is_primary, sort_order, slot_key, room_label, created_at
       FROM property_images
       WHERE property_id = $1
       ORDER BY is_primary DESC, sort_order ASC, created_at ASC`,
      [req.params.id]
    );

    const scan = await scanAndCacheExternalDuplicates({
      db,
      listing: property.rows[0],
      images: images.rows,
      force: req.body?.force !== false
    });

    await writeAudit('admin_property_external_duplicate_scan_run', {
      property_id: req.params.id,
      status: scan.status,
      provider: scan.provider
    }, adminActorId(req));

    return res.json({ ok: true, data: scan });
  } catch (error) {
    return next(error);
  }
});

router.patch('/properties/:id/review', async (req, res, next) => {
  try {
    const existing = await db.query('SELECT id, status, moderation_checklist, moderation_notes, moderation_reason, extra_fields, listing_type, transaction_type, price_period FROM properties WHERE id = $1 LIMIT 1', [req.params.id]);
    if (!existing.rows.length) {
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }

    const listingPatch = adminReviewListingPatchFromBody(req.body || {});
    // Short-term stay picked in the review editor: move the row into the
    // short-stay queue (st_listing) rather than saving an unsupported type.
    if (patchAsksForShortStay(listingPatch)) {
      const moved = await movePropertyToShortStay(db, {
        propertyId: req.params.id,
        patch: listingPatch,
        actor: moderationActorLabel(req.userAuth || req.adminAuth || {})
      });
      return res.json({ ok: true, ...moved, data: { id: moved.property_id, status: 'hidden', moved_to_short_stay: true, short_stay: moved.short_stay } });
    }
    if (Object.keys(listingPatch).length) {
      await updatePropertyEditableFields({ propertyId: req.params.id, patch: listingPatch });
    }

    const checklist = req.body.checklist && typeof req.body.checklist === 'object'
      ? normalizeReviewChecklist(req.body.checklist)
      : normalizeReviewChecklist(existing.rows[0].moderation_checklist);
    const incomingNotes = cleanText(req.body.notes || req.body.review_notes);
    const notes = incomingNotes
      ? appendModerationNote(existing.rows[0].moderation_notes, incomingNotes, {
        author: moderationActorLabel(req.adminAuth?.user || { name: 'admin' }),
        at: new Date()
      })
      : null;
    let reason = cleanText(req.body.reason) || null;
    let replaceReason = false;
    if (!reason && listingPatch && ['price', 'price_on_application', 'price_period'].some((key) => Object.prototype.hasOwnProperty.call(listingPatch, key))) {
      const choiceInput = { ...listingPatch };
      if (choiceInput.price_period) {
        choiceInput.price_period = require('../utils/propertyPriceCurrency').normalizePricePeriodForWrite(choiceInput.price_period);
        if (choiceInput.price_period === 'poa') choiceInput.price_on_application = true;
      }
      const choice = resolveStaffPriceChoice(choiceInput);
      if (choice.mode === 'amount' || choice.mode === 'poa') {
        const poa = choice.mode === 'poa';
        const row = existing.rows[0];
        const quality = listingPriceQuality({
          ...row,
          price: choice.patch.price,
          price_period: choice.patch.price_period || row.price_period,
          price_on_application: poa,
          extra_fields: { ...(row.extra_fields || {}), price_on_application: poa, price_upon_application: poa }
        });
        const nextNote = priceEvidenceNote(row.moderation_reason, quality);
        if (nextNote !== cleanText(row.moderation_reason)) {
          reason = nextNote || null;
          replaceReason = true;
        }
      }
    }
    const stage = cleanText(req.body.stage) || 'in_review';
    if (!ADMIN_REVIEW_STAGES.has(stage)) {
      return res.status(400).json({
        ok: false,
        error: 'Invalid moderation stage',
        details: [`stage must be one of: ${Array.from(ADMIN_REVIEW_STAGES).join(', ')}`]
      });
    }
    const warningOverrides = req.body.warning_overrides && typeof req.body.warning_overrides === 'object'
      ? req.body.warning_overrides
      : (existing.rows[0].extra_fields?.review_warning_overrides || {});
    const actorId = adminActorId(req);
    const reviewerUserId = req.adminAuth?.userId || null;

    const updated = await db.query(
      `UPDATE properties
       SET
         moderation_stage = $2,
         moderation_checklist = $3::jsonb,
         moderation_notes = COALESCE($4::text, moderation_notes),
         moderation_reason = CASE WHEN $8::boolean THEN $5::text ELSE COALESCE($5::text, moderation_reason) END,
         reviewed_by = COALESCE($6::uuid, reviewed_by),
         extra_fields = COALESCE(extra_fields, '{}'::jsonb) || jsonb_build_object('review_warning_overrides', $7::jsonb),
         updated_at = NOW()
       WHERE id = $1
       RETURNING id, status, moderation_stage, moderation_checklist, moderation_notes, moderation_reason,
         reviewed_by, extra_fields, listing_type, title, description, district, area, address,
         price, price_period, transaction_type, property_type, bedrooms, bathrooms, latitude, longitude, amenities, updated_at`,
      [
        req.params.id,
        stage,
        JSON.stringify(checklist),
        notes,
        reason,
        reviewerUserId,
        JSON.stringify(warningOverrides),
        replaceReason
      ]
    );

    await db.query(
      `INSERT INTO property_moderation_events (property_id, actor_id, action, checklist, reason, notes)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6)`,
      [
        req.params.id,
        actorId,
        Object.keys(listingPatch).length ? 'listing_review_updated_with_listing_edits' : 'listing_review_updated',
        JSON.stringify(checklist),
        reason,
        notes
      ]
    );

    await writeAudit('admin_property_review_updated', {
      property_id: req.params.id,
      stage,
      listing_edited: Object.keys(listingPatch).length > 0,
      listing_edited_fields: Object.keys(listingPatch),
      warning_override_count: Object.keys(warningOverrides || {}).length
    }, actorId);

    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        ok: false,
        error: error.message,
        details: error.details || undefined
      });
    }
    return next(error);
  }
});

router.patch('/properties/:id/land-verification', async (req, res, next) => {
  try {
    const patch = sanitizeUgNlisLandVerificationFields(req.body || {});
    if (!Object.keys(patch).length) {
      return res.status(400).json({ ok: false, error: 'No land verification fields supplied' });
    }
    const updated = await db.query(
      `UPDATE properties
       SET extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $2::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, title, listing_type, extra_fields, updated_at`,
      [req.params.id, JSON.stringify(patch)]
    );
    if (!updated.rows.length) {
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }
    const actorId = adminActorId(req);
    await db.query(
      `INSERT INTO property_moderation_events (property_id, actor_id, action, notes)
       VALUES ($1, $2, $3, $4)`,
      [req.params.id, actorId, 'land_verification_updated', cleanText(req.body?.ugnlis_search_notes || req.body?.verification_notes || '') || null]
    );
    await writeAudit('admin_land_verification_updated', {
      property_id: req.params.id,
      fields: Object.keys(patch)
    }, actorId);
    const row = updated.rows[0];
    return res.json({
      ok: true,
      data: {
        ...row,
        land_verification: buildUgNlisLandVerificationPack({ extra_fields: row.extra_fields || {} })
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/properties/:id/review-token', async (req, res, next) => {
  try {
    const property = await db.query(
      `SELECT id, title, inquiry_reference, lister_name, lister_phone, lister_email
       FROM properties
       WHERE id = $1
       LIMIT 1`,
      [req.params.id]
    );
    if (!property.rows.length) {
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }

    const token = createOwnerEditToken();
    const expiresAt = ownerEditTokenExpiry();
    await db.query(
      `UPDATE properties
       SET owner_edit_token_hash = $2,
           owner_edit_token_expires_at = $3,
           updated_at = NOW()
       WHERE id = $1`,
      [req.params.id, hashOwnerEditToken(token), expiresAt]
    );

    const url = getOwnerPreviewUrl(property.rows[0], token);
    await writeAudit('admin_property_review_token_created', {
      property_id: req.params.id,
      expires_at: expiresAt
    }, adminActorId(req));

    return res.json({
      ok: true,
      data: {
        property_id: req.params.id,
        owner_preview_url: url,
        expires_at: expiresAt
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/listing-submit-otp-override', async (req, res, next) => {
  try {
    const channel = cleanText(req.body.channel).toLowerCase() === 'email' ? 'email' : 'phone';
    const phone = normalizeCountryPhone(req.body.phone);
    const email = normalizeEmail(req.body.email);
    const identifier = channel === 'email' ? email : phone;

    if (channel === 'email') {
      if (!identifier || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)) {
        return res.status(400).json({ ok: false, error: 'Valid email is required' });
      }
    } else if (!identifier || !(IS_SOUTH_AFRICA ? /^\+27\d{9}$/ : /^\+256\d{9}$/).test(identifier)) {
      return res.status(400).json({ ok: false, error: `Valid ${ACTIVE_TENANT.countryName} phone is required` });
    }

    const token = createListingSubmitToken({ channel, phone, email });
    await writeAudit('admin_listing_submit_otp_override_created', {
      channel,
      identifier
    }, adminActorId(req));

    return res.json({
      ok: true,
      data: {
        channel,
        identifier,
        phone: channel === 'phone' ? phone : undefined,
        email: channel === 'email' ? email : undefined,
        listing_otp_token: token,
        expires_in: process.env.LISTING_OTP_EXPIRES_IN || '30m'
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/users', async (req, res, next) => {
  try {
    let { page, limit, offset } = parsePagination(req.query);
    const search = String(req.query.search || '').trim().toLowerCase();
    const rawStatus = String(req.query.status || '').trim().toLowerCase();
    const status = rawStatus;
    const role = String(req.query.role || '').trim().toLowerCase();
    const weeklyTipsOnly = String(req.query.weekly_tips_only || '').trim().toLowerCase();

    if (role === 'field_agent') {
      limit = Math.min(Math.max(parseInt(req.query.limit || String(FIELD_AGENT_DIRECTORY_LIMIT), 10), 1), FIELD_AGENT_DIRECTORY_LIMIT);
      offset = (page - 1) * limit;
    }

    const filters = [];
    const values = [];

    if (search) {
      values.push(`%${search}%`);
      filters.push(`(
        u.first_name ILIKE $${values.length}
        OR u.last_name ILIKE $${values.length}
        OR u.phone ILIKE $${values.length}
        OR COALESCE(u.email, '') ILIKE $${values.length}
      )`);
    }
    if (status) {
      values.push(status);
      filters.push(`u.status = $${values.length}`);
    }
    if (role) {
      values.push(role);
      filters.push(`u.role = $${values.length}`);
    }
    if (['1', 'true', 'yes'].includes(weeklyTipsOnly)) {
      filters.push('u.weekly_tips_opt_in = TRUE');
    }

    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const countResult = await db.query(`SELECT COUNT(*)::int AS total FROM users u ${where}`, values);
    const total = countResult.rows[0]?.total || 0;

    const listValues = [...values, limit, offset];
    const rows = await db.query(
      `SELECT
        u.id,
        u.first_name,
        u.last_name,
        u.phone,
        u.email,
        u.role,
        u.status,
        u.phone_verified,
        u.marketing_opt_in,
        u.weekly_tips_opt_in,
        u.preferred_contact_channel,
        u.preferred_language,
        u.profile_data,
        u.oauth_provider,
        u.last_login_at,
        u.created_at,
        COALESCE(p.listings_count, 0) AS listings_count,
        COALESCE(p.approved_listings_count, 0) AS approved_listings_count,
        COALESCE(p.pending_listings_count, 0) AS pending_listings_count,
        COALESCE(p.rejected_listings_count, 0) AS rejected_listings_count,
        COALESCE(p.approved_this_week_count, 0) AS approved_this_week_count,
        COALESCE(p.last_listing_at, NULL) AS last_listing_at,
        COALESCE(i.inquiries_count, 0) AS inquiries_count,
        COALESCE(e.property_views_count, 0) AS property_views_count,
        COALESCE(e.property_saves_count, 0) AS property_saves_count,
        COALESCE(e.route_events_count, 0) AS route_events_count,
        e.last_activity_at
      FROM users u
      LEFT JOIN LATERAL (
        SELECT
          COUNT(*)::int AS listings_count,
          COUNT(*) FILTER (WHERE LOWER(COALESCE(p.status, p.moderation_stage, '')) IN ('approved', 'live', 'published'))::int AS approved_listings_count,
          COUNT(*) FILTER (WHERE LOWER(COALESCE(p.status, p.moderation_stage, '')) IN ('pending', 'pending_review', 'test_pending_review', 'pending_review_hidden', 'draft', 'submitted', 'in_review', 'under_review'))::int AS pending_listings_count,
          COUNT(*) FILTER (WHERE LOWER(COALESCE(p.status, p.moderation_stage, '')) IN ('rejected', 'declined', 'fraud'))::int AS rejected_listings_count,
          COUNT(*) FILTER (
            WHERE LOWER(COALESCE(p.status, p.moderation_stage, '')) IN ('approved', 'live', 'published')
              AND COALESCE(p.updated_at, p.created_at) >= NOW() - INTERVAL '7 days'
          )::int AS approved_this_week_count,
          MAX(p.created_at) AS last_listing_at
        FROM properties p
        WHERE p.lister_phone = u.phone
           OR (
             u.role = 'field_agent'
             AND COALESCE(u.profile_data->>'field_agent_code', u.profile_data->>'employee_number', '') <> ''
             AND UPPER(COALESCE(p.extra_fields->>'field_agent_id', p.extra_fields->>'field_agent_code', p.extra_fields->>'field_agent_reference', p.extra_fields->>'agent_field_id', ''))
               = UPPER(COALESCE(u.profile_data->>'field_agent_code', u.profile_data->>'employee_number', ''))
           )
      ) p ON true
      LEFT JOIN LATERAL (
        SELECT COUNT(*)::int AS inquiries_count
        FROM property_inquiries i
        WHERE i.contact_phone = u.phone OR i.contact_email = u.email
      ) i ON true
      LEFT JOIN LATERAL (
        SELECT
          COUNT(*) FILTER (WHERE ae.event_name IN ('property_open','property_view'))::int AS property_views_count,
          COUNT(*) FILTER (WHERE ae.event_name IN ('property_save','property_saved','save_property'))::int AS property_saves_count,
          COUNT(*) FILTER (WHERE ae.event_name IN ('property_directions_open','directions_open','route_time_view'))::int AS route_events_count,
          MAX(ae.created_at) AS last_activity_at
        FROM analytics_events ae
        WHERE ae.user_phone = u.phone
           OR ae.payload->>'user_id' = u.id::text
           OR ae.payload->>'user_phone' = u.phone
           OR (u.email IS NOT NULL AND ae.payload->>'user_email' = LOWER(u.email))
      ) e ON true
      ${where}
      ORDER BY u.created_at DESC
      LIMIT $${values.length + 1}
      OFFSET $${values.length + 2}`,
      listValues
    );

    const data = role === 'field_agent'
      ? decorateFieldAgentPerformanceRows(rows.rows)
      : rows.rows;

    return res.json({
      ok: true,
      data,
      pagination: toPagination(total, page, limit)
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/users/:id', async (req, res, next) => {
  try {
    const user = await db.query(
      `SELECT
         id,
         first_name,
         last_name,
         phone,
         email,
         role,
         status,
         phone_verified,
         marketing_opt_in,
         weekly_tips_opt_in,
         preferred_contact_channel,
         preferred_language,
         profile_data,
         oauth_provider,
         last_login_at,
         last_weekly_tip_sent_at,
         created_at,
         updated_at
       FROM users
       WHERE id = $1
       LIMIT 1`,
      [req.params.id]
    );

    if (!user.rows.length) {
      return res.status(404).json({ ok: false, error: 'User not found' });
    }

    const profile = user.rows[0].profile_data && typeof user.rows[0].profile_data === 'object'
      ? user.rows[0].profile_data
      : {};
    const fieldAgentCode = normalizeFieldAgentCode(profile.field_agent_code || profile.employee_number);
    const [listings, inquiries, engagement] = await Promise.all([
      db.query(
        `SELECT id, title, listing_type, district, area, status, moderation_stage, created_at, updated_at
         FROM properties
         WHERE lister_phone = $1
            OR (
              $2 <> ''
              AND UPPER(COALESCE(extra_fields->>'field_agent_id', extra_fields->>'field_agent_code', extra_fields->>'field_agent_reference', extra_fields->>'agent_field_id', '')) = $2
            )
         ORDER BY created_at DESC
         LIMIT 1000`,
        [user.rows[0].phone, fieldAgentCode]
      ),
      db.query(
        `SELECT id, property_id, message, channel, created_at
         FROM property_inquiries
         WHERE contact_phone = $1 OR contact_email = $2
         ORDER BY created_at DESC
         LIMIT 100`,
        [user.rows[0].phone, user.rows[0].email]
      ),
      db.query(
        `SELECT
          COUNT(*) FILTER (WHERE event_name IN ('property_open','property_view'))::int AS property_views_count,
          COUNT(*) FILTER (WHERE event_name IN ('property_save','property_saved','save_property'))::int AS property_saves_count,
          COUNT(*) FILTER (WHERE event_name IN ('property_directions_open','directions_open','route_time_view'))::int AS route_events_count,
          MAX(created_at) AS last_activity_at
         FROM analytics_events
         WHERE user_phone = $1
            OR payload->>'user_id' = $2
            OR payload->>'user_phone' = $1`,
        [user.rows[0].phone, String(user.rows[0].id)]
      )
    ]);

    return res.json({
      ok: true,
      data: {
        ...user.rows[0],
        listings: listings.rows,
        inquiries: inquiries.rows,
        engagement: engagement.rows[0] || {}
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/staff', async (req, res, next) => {
  try {
    const rows = await db.query(
      `SELECT
         u.id,
         u.first_name,
         u.last_name,
         u.phone,
         u.email,
         u.role,
         u.status,
         u.phone_verified,
         u.preferred_contact_channel,
         u.preferred_language,
         u.profile_data,
         u.last_login_at,
         u.created_at,
         u.updated_at,
         COALESCE(m.moderated_count, 0)::int AS moderated_count,
         COALESCE(m.approved_count, 0)::int AS approved_count,
         COALESCE(m.rejected_count, 0)::int AS rejected_count,
         m.last_moderation_at,
         COALESCE(a.activity_count, 0)::int AS activity_count,
         a.last_activity_at
       FROM users u
       LEFT JOIN LATERAL (
         SELECT
           COUNT(*)::int AS moderated_count,
           COUNT(*) FILTER (WHERE action ILIKE '%approved%' OR status_to IN ('approved','live','published'))::int AS approved_count,
           COUNT(*) FILTER (WHERE action ILIKE '%rejected%' OR status_to IN ('rejected','declined','fraud'))::int AS rejected_count,
           MAX(created_at) AS last_moderation_at
         FROM property_moderation_events
         WHERE actor_id::text = u.id::text
       ) m ON true
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS activity_count, MAX(created_at) AS last_activity_at
         FROM staff_activity_logs
         WHERE staff_user_id::text = u.id::text
       ) a ON true
       WHERE u.role = 'moderator'
          OR COALESCE(u.profile_data->>'staff_dashboard_enabled', '') ILIKE 'true'
       ORDER BY COALESCE(u.profile_data->>'staff_code', u.profile_data->>'employee_number', u.created_at::text) ASC`
    );

    return res.json({
      ok: true,
      data: rows.rows.map((row) => ({
        ...publicStaffAccount(row),
        moderated_count: row.moderated_count,
        approved_count: row.approved_count,
        rejected_count: row.rejected_count,
        last_moderation_at: row.last_moderation_at,
        activity_count: row.activity_count,
        last_activity_at: row.last_activity_at
      }))
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/staff/bootstrap-five', async (req, res, next) => {
  try {
    const requestedStaff = Array.isArray(req.body?.staff) && req.body.staff.length
      ? req.body.staff.slice(0, 5)
      : [1, 2, 3, 4, 5].map((index) => defaultStaffSeed(index));
    while (requestedStaff.length < 5) {
      requestedStaff.push(defaultStaffSeed(requestedStaff.length + 1));
    }

    const accounts = [];
    for (const [index, staffInput] of requestedStaff.entries()) {
      accounts.push(await upsertModeratorStaffAccount({
        ...staffInput,
        reset_password: parseBooleanLike(req.body?.reset_password || req.body?.resetPassword, false)
      }, req, index + 1));
    }

    await writeAudit('moderator_staff_bootstrap_five', {
      staff_count: accounts.length,
      passwords_returned_count: accounts.filter((account) => account.temporary_password).length
    }, adminActorId(req));

    return res.json({
      ok: true,
      data: {
        accounts,
        login_url: '/staff-dashboard',
        password_policy: 'Moderator passwords are created or reset by King/admin only.',
        passwords_returned_count: accounts.filter((account) => account.temporary_password).length
      }
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

router.post('/staff', async (req, res, next) => {
  try {
    const account = await upsertModeratorStaffAccount(req.body || {}, req, 1);
    return res.status(201).json({
      ok: true,
      data: {
        account,
        login_url: '/staff-dashboard',
        password_policy: 'Moderator passwords are created or reset by King/admin only.'
      }
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

router.patch('/staff/:id', async (req, res, next) => {
  try {
    const existing = await db.query(
      `SELECT id, first_name, last_name, phone, email, role, status, preferred_language, profile_data
       FROM users
       WHERE id = $1 AND (role = 'moderator' OR COALESCE(profile_data->>'staff_dashboard_enabled', '') ILIKE 'true')
       LIMIT 1`,
      [req.params.id]
    );
    if (!existing.rows.length) {
      return res.status(404).json({ ok: false, error: 'Moderator staff account not found' });
    }

    const current = existing.rows[0];
    const profile = safeJsonObject(current.profile_data, {});
    const account = await upsertModeratorStaffAccount({
      first_name: Object.prototype.hasOwnProperty.call(req.body || {}, 'first_name') ? req.body.first_name : current.first_name,
      last_name: Object.prototype.hasOwnProperty.call(req.body || {}, 'last_name') ? req.body.last_name : current.last_name,
      phone: Object.prototype.hasOwnProperty.call(req.body || {}, 'phone') ? req.body.phone : current.phone,
      email: Object.prototype.hasOwnProperty.call(req.body || {}, 'email') ? req.body.email : current.email,
      status: Object.prototype.hasOwnProperty.call(req.body || {}, 'status') ? req.body.status : current.status,
      preferred_language: Object.prototype.hasOwnProperty.call(req.body || {}, 'preferred_language') ? req.body.preferred_language : current.preferred_language,
      staff_code: Object.prototype.hasOwnProperty.call(req.body || {}, 'staff_code') ? req.body.staff_code : (profile.staff_code || profile.employee_number),
      personal_email: Object.prototype.hasOwnProperty.call(req.body || {}, 'personal_email') ? req.body.personal_email : profile.personal_email,
      channel_access: Object.prototype.hasOwnProperty.call(req.body || {}, 'channel_access') ? req.body.channel_access : profile.channel_access,
      permissions: Object.prototype.hasOwnProperty.call(req.body || {}, 'permissions') ? req.body.permissions : profile.permissions,
      staff_notes: Object.prototype.hasOwnProperty.call(req.body || {}, 'staff_notes') ? req.body.staff_notes : profile.staff_notes,
      reset_password: parseBooleanLike(req.body?.reset_password || req.body?.resetPassword, false),
      password: req.body?.password
    }, req, 1);

    return res.json({ ok: true, data: account });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

router.post('/staff/:id/password-reset', async (req, res, next) => {
  try {
    const existing = await db.query(
      `SELECT id, first_name, last_name, phone, email, role, status, preferred_language, profile_data
       FROM users
       WHERE id = $1 AND (role = 'moderator' OR COALESCE(profile_data->>'staff_dashboard_enabled', '') ILIKE 'true')
       LIMIT 1`,
      [req.params.id]
    );
    if (!existing.rows.length) {
      return res.status(404).json({ ok: false, error: 'Moderator staff account not found' });
    }
    const current = existing.rows[0];
    const profile = safeJsonObject(current.profile_data, {});
    const account = await upsertModeratorStaffAccount({
      first_name: current.first_name,
      last_name: current.last_name,
      phone: current.phone,
      email: current.email,
      status: current.status,
      preferred_language: current.preferred_language,
      staff_code: profile.staff_code || profile.employee_number,
      personal_email: profile.personal_email,
      channel_access: profile.channel_access,
      permissions: profile.permissions,
      staff_notes: profile.staff_notes,
      password: req.body?.password,
      reset_password: true
    }, req, 1);

    await writeAudit('moderator_staff_password_reset', {
      staff_user_id: current.id,
      staff_code: account.staff_code
    }, adminActorId(req));

    return res.json({
      ok: true,
      data: {
        account,
        temporary_password: account.temporary_password,
        password_policy: 'Share this password once. Staff cannot reset it themselves.'
      }
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

router.get('/staff/activity', async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit || '100', 10) || 100, 1), 500);
    const staffUserId = cleanText(req.query.staff_user_id || req.query.staffUserId);
    const action = cleanText(req.query.action).slice(0, 120);
    const filters = [];
    const values = [];
    if (staffUserId) {
      values.push(staffUserId);
      filters.push(`sal.staff_user_id = $${values.length}`);
    }
    if (action) {
      values.push(`%${action}%`);
      filters.push(`sal.action ILIKE $${values.length}`);
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    values.push(limit);
    const rows = await db.query(
      `SELECT
         sal.id,
         sal.staff_user_id,
         sal.action,
         sal.target_type,
         sal.target_id,
         sal.metadata,
         sal.created_at,
         u.first_name,
         u.last_name,
         u.email,
         u.phone,
         COALESCE(u.profile_data->>'staff_code', u.profile_data->>'employee_number', '') AS staff_code
       FROM staff_activity_logs sal
       LEFT JOIN users u ON u.id = sal.staff_user_id
       ${where}
       ORDER BY sal.created_at DESC
       LIMIT $${values.length}`,
      values
    );
    return res.json({ ok: true, data: rows.rows });
  } catch (error) {
    return next(error);
  }
});

router.get('/field-agents/listings', async (req, res, next) => {
  try {
    const requestedStatus = normalizeAdminPropertyStatus(req.query.status || 'all');
    const limit = Math.min(Math.max(parseInt(req.query.limit || '1000', 10) || 1000, 1), 5000);
    const payoutWindow = fieldAgentPayoutWindow(req.query.period || 'all');
    const statusExpr = "LOWER(COALESCE(p.status, p.moderation_stage, ''))";
    let statusClause = '';
    if (requestedStatus === 'approved') {
      statusClause = `AND ${statusExpr} IN ('approved', 'live', 'published')`;
    } else if (requestedStatus === 'pending') {
      statusClause = `AND ${statusExpr} IN ('pending', 'pending_review', 'test_pending_review', 'pending_review_hidden', 'draft', 'submitted', 'in_review', 'under_review')`;
    } else if (requestedStatus === 'rejected') {
      statusClause = `AND ${statusExpr} IN ('rejected', 'declined', 'fraud')`;
    } else if (requestedStatus === 'hidden') {
      statusClause = `AND ${statusExpr} IN ('hidden', 'off_market', 'paused', 'archived')`;
    }
    const values = [limit];
    let payoutWindowClause = '';
    if (requestedStatus === 'approved' && payoutWindow.has_range) {
      values.push(payoutWindow.period_start, payoutWindow.period_end);
      payoutWindowClause = `AND COALESCE(p.updated_at, p.created_at) >= $2::timestamptz
                            AND COALESCE(p.updated_at, p.created_at) < $3::timestamptz`;
    }

    const rows = await db.query(
      `SELECT
         p.id,
         p.title,
         p.listing_type,
         p.property_type,
         p.district,
         p.area,
         p.price,
         p.status,
         p.moderation_stage,
         p.created_at,
         p.updated_at,
         u.id AS field_agent_user_id,
         u.first_name AS field_agent_first_name,
         u.last_name AS field_agent_last_name,
         u.phone AS field_agent_phone,
         u.email AS field_agent_email,
         u.status AS field_agent_status,
         COALESCE(u.profile_data->>'field_agent_code', u.profile_data->>'employee_number', '') AS field_agent_code,
         COALESCE(u.profile_data->>'field_agent_territory', u.profile_data->>'territory', 'Uganda') AS field_agent_territory,
         CASE
           WHEN COALESCE(u.profile_data->>'payout_rate_ugx', '') ~ '^[0-9]+$'
             THEN (u.profile_data->>'payout_rate_ugx')::int
           ELSE ${ACTIVE_FIELD_AGENT_DEFAULT_PAYOUT}
         END AS payout_rate_ugx
       FROM properties p
       JOIN users u
         ON u.role = 'field_agent'
        AND (
          p.lister_phone = u.phone
          OR (
            COALESCE(u.profile_data->>'field_agent_code', u.profile_data->>'employee_number', '') <> ''
            AND UPPER(COALESCE(p.extra_fields->>'field_agent_id', p.extra_fields->>'field_agent_code', p.extra_fields->>'field_agent_reference', p.extra_fields->>'agent_field_id', ''))
              = UPPER(COALESCE(u.profile_data->>'field_agent_code', u.profile_data->>'employee_number', ''))
          )
       )
       WHERE 1=1
       ${statusClause}
       ${payoutWindowClause}
       ORDER BY COALESCE(p.updated_at, p.created_at) DESC
       LIMIT $1`,
      values
    );

    const data = rows.rows.map((row) => {
      const normalizedStatus = normalizeAdminPropertyStatus(row.status || row.moderation_stage);
      const payoutRate = Number(row.payout_rate_ugx || ACTIVE_FIELD_AGENT_DEFAULT_PAYOUT) || ACTIVE_FIELD_AGENT_DEFAULT_PAYOUT;
      return {
        id: row.id,
        title: row.title,
        listing_type: row.listing_type,
        property_type: row.property_type,
        district: row.district,
        area: row.area,
        price: row.price,
        status: row.status,
        moderation_stage: row.moderation_stage,
        status_normalized: normalizedStatus,
        created_at: row.created_at,
        updated_at: row.updated_at,
        field_agent_user_id: row.field_agent_user_id,
        field_agent_name: `${row.field_agent_first_name || ''} ${row.field_agent_last_name || ''}`.trim() || 'Field Agent',
        field_agent_phone: row.field_agent_phone,
        field_agent_email: row.field_agent_email,
        field_agent_status: row.field_agent_status,
        field_agent_code: row.field_agent_code,
        field_agent_territory: row.field_agent_territory,
        payout_rate_ugx: payoutRate,
        payout_due_ugx: normalizedStatus === 'approved' ? payoutRate : 0
      };
    });

    return res.json({
      ok: true,
      data,
      meta: {
        status: requestedStatus,
        payout_window: requestedStatus === 'approved' ? payoutWindow : undefined,
        limit,
        count: data.length
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/field-agents/payouts', async (req, res, next) => {
  try {
    const payoutWindow = fieldAgentPayoutWindow(req.query.period || 'current_due');
    const limit = Math.min(Math.max(parseInt(req.query.limit || String(FIELD_AGENT_DIRECTORY_LIMIT), 10) || FIELD_AGENT_DIRECTORY_LIMIT, 1), FIELD_AGENT_DIRECTORY_LIMIT);
    const values = [];
    let payoutWindowClause = '';
    if (payoutWindow.has_range) {
      values.push(payoutWindow.period_start, payoutWindow.period_end);
      payoutWindowClause = `AND COALESCE(p.updated_at, p.created_at) >= $1::timestamptz
                            AND COALESCE(p.updated_at, p.created_at) < $2::timestamptz`;
    }
    values.push(limit);
    const limitParam = values.length;

    const rows = await db.query(
      `SELECT
         u.id,
         u.first_name,
         u.last_name,
         u.phone,
         u.email,
         u.status,
         u.profile_data,
         COALESCE(u.profile_data->>'field_agent_code', u.profile_data->>'employee_number', '') AS field_agent_code,
         COALESCE(u.profile_data->>'field_agent_territory', u.profile_data->>'territory', 'Uganda') AS field_agent_territory,
         COALESCE(pay.accepted_count, 0)::int AS accepted_count,
         COALESCE(pay.listings, '[]'::jsonb) AS listings
       FROM users u
       LEFT JOIN LATERAL (
         SELECT
           COUNT(*)::int AS accepted_count,
           COALESCE(
             jsonb_agg(
               jsonb_build_object(
                 'id', p.id,
                 'title', p.title,
                 'listing_type', p.listing_type,
                 'property_type', p.property_type,
                 'district', p.district,
                 'area', p.area,
                 'price', p.price,
                 'status', p.status,
                 'moderation_stage', p.moderation_stage,
                 'created_at', p.created_at,
                 'updated_at', p.updated_at
               )
               ORDER BY COALESCE(p.updated_at, p.created_at) DESC
             ) FILTER (WHERE p.id IS NOT NULL),
             '[]'::jsonb
           ) AS listings
         FROM properties p
         WHERE (
           p.lister_phone = u.phone
           OR (
             COALESCE(u.profile_data->>'field_agent_code', u.profile_data->>'employee_number', '') <> ''
             AND UPPER(COALESCE(p.extra_fields->>'field_agent_id', p.extra_fields->>'field_agent_code', p.extra_fields->>'field_agent_reference', p.extra_fields->>'agent_field_id', ''))
               = UPPER(COALESCE(u.profile_data->>'field_agent_code', u.profile_data->>'employee_number', ''))
           )
         )
           AND LOWER(COALESCE(p.status, p.moderation_stage, '')) IN ('approved', 'live', 'published')
           ${payoutWindowClause}
       ) pay ON true
       WHERE u.role = 'field_agent'
       ORDER BY COALESCE(pay.accepted_count, 0) DESC, u.created_at DESC
       LIMIT $${limitParam}`,
      values
    );

    const data = rows.rows.map((row) => {
      const payoutRate = fieldAgentPayoutRate(row);
      const acceptedCount = numberOrZero(row.accepted_count);
      return {
        id: row.id,
        first_name: row.first_name,
        last_name: row.last_name,
        phone: row.phone,
        email: row.email,
        status: row.status,
        field_agent_code: row.field_agent_code,
        field_agent_territory: row.field_agent_territory,
        payout_rate_ugx: payoutRate,
        accepted_count: acceptedCount,
        payout_due_ugx: acceptedCount * payoutRate,
        pay_by_date: payoutWindow.pay_by_date,
        listings: Array.isArray(row.listings) ? row.listings : []
      };
    });

    const totalDue = data.reduce((total, row) => total + numberOrZero(row.payout_due_ugx), 0);
    const dueCount = data.filter((row) => numberOrZero(row.payout_due_ugx) > 0).length;

    return res.json({
      ok: true,
      data,
      meta: {
        ...payoutWindow,
        count: data.length,
        due_count: dueCount,
        total_due_ugx: totalDue,
        limit
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/property-requests', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const search = String(req.query.search || '').trim();
    const filters = [];
    const values = [];

    if (search) {
      values.push(`%${search}%`);
      filters.push(`(
        dr.full_name ILIKE $${values.length}
        OR COALESCE(dr.phone, '') ILIKE $${values.length}
        OR COALESCE(dr.email, '') ILIKE $${values.length}
        OR COALESCE(dr.preferred_locations, '') ILIKE $${values.length}
        OR COALESCE(dr.listing_type, '') ILIKE $${values.length}
        OR COALESCE(dr.requirements, '') ILIKE $${values.length}
        OR COALESCE(dr.metadata->>'original_message', '') ILIKE $${values.length}
      )`);
    }

    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const demandRequestsCte = `
      WITH demand_requests AS (
        SELECT
          pr.id::text AS id,
          pr.id::text AS request_id,
          NULL::text AS lead_id,
          'property_request' AS source,
          pr.full_name,
          pr.phone,
          pr.email,
          pr.preferred_locations,
          pr.listing_type,
          pr.max_budget,
          pr.requirements,
          pr.created_at,
          NULL::text AS lead_status,
          NULL::text AS lifecycle_stage,
          '{}'::jsonb AS metadata,
          NULL::text AS match_status
        FROM property_requests pr
        UNION ALL
        SELECT
          ('lead:' || l.id::text) AS id,
          NULL::text AS request_id,
          l.id::text AS lead_id,
          'whatsapp_no_match' AS source,
          COALESCE(NULLIF(c.name, ''), 'WhatsApp property seeker') AS full_name,
          COALESCE(NULLIF(c.whatsapp, ''), NULLIF(c.phone, '')) AS phone,
          c.email,
          COALESCE(NULLIF(l.location, ''), NULLIF(l.metadata->>'preferred_area', ''), 'Any area') AS preferred_locations,
          COALESCE(NULLIF(l.category, ''), NULLIF(l.metadata->>'search_type', ''), NULLIF(l.lead_type, ''), 'property need') AS listing_type,
          l.budget AS max_budget,
          COALESCE(NULLIF(l.metadata->>'original_message', ''), NULLIF(l.message, ''), 'WhatsApp property request had no exact match.') AS requirements,
          l.created_at,
          l.lead_status,
          l.lifecycle_stage,
          COALESCE(l.metadata, '{}'::jsonb) AS metadata,
          COALESCE(NULLIF(l.metadata->>'match_status', ''), 'waiting_for_listing') AS match_status
        FROM leads l
        LEFT JOIN contacts c ON c.id = l.contact_id
        WHERE l.source = 'whatsapp_no_match'
          AND l.lead_type = 'property_need_unavailable'
          AND l.lead_status = 'open'
      )`;
    const countResult = await db.query(
      `${demandRequestsCte}
       SELECT COUNT(*)::int AS total
       FROM demand_requests dr
       ${where}`,
      values
    );
    const total = countResult.rows[0]?.total || 0;

    const listValues = [...values, limit, offset];
    const rows = await db.query(
      `${demandRequestsCte}
       SELECT
        dr.id,
        dr.request_id,
        dr.lead_id,
        dr.source,
        dr.full_name,
        dr.phone,
        dr.email,
        dr.preferred_locations,
        dr.listing_type,
        dr.max_budget,
        dr.requirements,
        dr.created_at,
        dr.lead_status,
        dr.lifecycle_stage,
        dr.metadata,
        dr.match_status
       FROM demand_requests dr
       ${where}
       ORDER BY dr.created_at DESC
       LIMIT $${values.length + 1}
       OFFSET $${values.length + 2}`,
      listValues
    );

    return res.json({
      ok: true,
      data: rows.rows,
      pagination: toPagination(total, page, limit)
    });
  } catch (error) {
    return next(error);
  }
});

function normalizeJsonList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item || '').trim()).filter(Boolean);
  }
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function safeJsonb(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(String(value));
  } catch (_error) {
    return fallback;
  }
}

function advertisingMoney(value) {
  return `UGX ${Number(value || 0).toLocaleString('en-UG')}`;
}

async function notifyAdvertisingCampaignChange(campaign = {}, previous = {}) {
  const email = String(campaign.advertiser_email || '').trim();
  const phone = String(campaign.advertiser_phone || '').trim();
  const supportEmail = getSupportEmail();
  const whatsappUrl = getSupportWhatsappUrl();
  const becamePaid = campaign.payment_status === 'paid' && previous.payment_status !== 'paid';
  const becameLive = campaign.status === 'live' && previous.status !== 'live';

  if (!becamePaid && !becameLive) return;

  const lines = [
    `Hello ${campaign.advertiser_name || 'there'},`,
    '',
    becameLive
      ? 'Your makaug advertising campaign is now live.'
      : 'makaug has recorded your advertising payment.',
    '',
    `Campaign: ${campaign.campaign_name || '-'}`,
    `Package: ${campaign.package_label || campaign.package_key || '-'}`,
    `Status: ${campaign.status || '-'}`,
    `Payment: ${campaign.payment_status || '-'}`,
    `Paid Amount: ${advertisingMoney(campaign.paid_amount_ugx)}`,
    campaign.payment_reference ? `Payment Reference: ${campaign.payment_reference}` : '',
    campaign.starts_at ? `Starts: ${campaign.starts_at}` : '',
    campaign.ends_at ? `Ends: ${campaign.ends_at}` : '',
    campaign.creative_preview_url ? `Creative Preview: ${campaign.creative_preview_url}` : '',
    '',
    'makaug will track impressions, clicks, and leads while the campaign is active.',
    `Need help? WhatsApp: ${whatsappUrl}`,
    `Email: ${supportEmail}`
  ].filter(Boolean).join('\n');

  if (email) {
    await sendSupportEmail({
      to: email,
      subject: becameLive
        ? `[makaug Ads] Campaign live - ${campaign.campaign_name || 'Your ad'}`
        : `[makaug Ads] Payment received - ${campaign.campaign_name || 'Your ad'}`,
      text: lines
    });
  }

  if (phone) {
    await sendWhatsAppText({
      to: phone,
      body: [
        becameLive ? 'Your makaug ad is live.' : 'makaug has recorded your ad payment.',
        `Campaign: ${campaign.campaign_name || '-'}`,
        `Status: ${campaign.status || '-'}`,
        campaign.ends_at ? `Runs until: ${new Date(campaign.ends_at).toLocaleDateString('en-GB')}` : '',
        'We will keep tracking performance for you.'
      ].filter(Boolean).join('\n')
    });
  }
}

router.get('/advertising/packages', (_req, res) => {
  return res.json({ ok: true, data: getAdvertisingPackages() });
});

router.get('/advertising/rate-card', (_req, res) => {
  return res.json({ ok: true, data: getAdvertisingRateCard() });
});

router.get('/monetization/products', async (_req, res, next) => {
  try {
    const rows = await db.query(
      `SELECT key, type, name, description, price, currency, billing, active, feature_flag, metadata, updated_at
       FROM products
       ORDER BY type ASC, key ASC`
    );
    return res.json({
      ok: true,
      marker: MONETIZATION_SPINE_MARKER,
      data: rows.rows
    });
  } catch (error) {
    if (['42P01', '42703'].includes(error.code)) {
      return res.json({ ok: true, marker: MONETIZATION_SPINE_MARKER, data: [], provider_missing: true });
    }
    return next(error);
  }
});

router.patch('/monetization/products/:key', async (req, res, next) => {
  try {
    const productKey = cleanText(req.params.key);
    const updates = [];
    const values = [];
    const add = (column, value, cast = '') => {
      values.push(value);
      updates.push(`${column} = $${values.length}${cast}`);
    };
    if (Object.prototype.hasOwnProperty.call(req.body, 'price')) {
      add('price', Math.max(0, Number(req.body.price) || 0));
    }
    if (Object.prototype.hasOwnProperty.call(req.body, 'currency')) {
      add('currency', cleanText(req.body.currency || 'UGX').toUpperCase().slice(0, 8) || 'UGX');
    }
    if (Object.prototype.hasOwnProperty.call(req.body, 'billing')) {
      add('billing', cleanText(req.body.billing || 'one_off').toLowerCase().slice(0, 40) || 'one_off');
    }
    if (Object.prototype.hasOwnProperty.call(req.body, 'active')) {
      add('active', parseBooleanLike(req.body.active, false));
    }
    if (Object.prototype.hasOwnProperty.call(req.body, 'description')) {
      add('description', cleanText(req.body.description || ''));
    }
    if (Object.prototype.hasOwnProperty.call(req.body, 'metadata')) {
      add('metadata', JSON.stringify(safeJsonb(req.body.metadata, {})), '::jsonb');
    }
    if (!productKey) return res.status(400).json({ ok: false, error: 'product key is required' });
    if (!updates.length) return res.status(400).json({ ok: false, error: 'No product updates provided' });

    values.push(productKey);
    const updated = await db.query(
      `UPDATE products
       SET ${updates.join(', ')},
           updated_at = NOW()
       WHERE key = $${values.length}
       RETURNING *`,
      values
    );
    if (!updated.rows.length) return res.status(404).json({ ok: false, error: 'Product not found' });
    await writeAudit('monetization_product_updated', { product_key: productKey }, adminActorId(req));
    return res.json({ ok: true, marker: MONETIZATION_SPINE_MARKER, data: updated.rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.get('/advertising/placements', async (_req, res, next) => {
  try {
    const rows = await db.query(
      `SELECT *
       FROM advertising_placements
       ORDER BY sort_order ASC, label ASC`
    );
    const data = mergePlacementRowsWithCatalog(rows.rows);
    return res.json({ ok: true, data });
  } catch (error) {
    if (['42P01', '42703'].includes(error.code) || String(error.message || '').includes('advertising_placements')) {
      return res.json({ ok: true, data: getAdvertisingPlacements() });
    }
    return next(error);
  }
});

router.patch('/advertising/placements/:key', async (req, res, next) => {
  try {
    const placementKey = String(req.params.key || '').trim();
    const updates = [];
    const values = [];
    const add = (column, value) => {
      values.push(value);
      updates.push(`${column} = $${values.length}`);
    };

    if (Object.prototype.hasOwnProperty.call(req.body, 'is_active')) add('is_active', !!req.body.is_active);
    if (Object.prototype.hasOwnProperty.call(req.body, 'base_price_ugx')) add('base_price_ugx', Math.max(0, parseInt(req.body.base_price_ugx, 10) || 0));
    if (Object.prototype.hasOwnProperty.call(req.body, 'notes')) add('notes', String(req.body.notes || '').trim() || null);
    if (Object.prototype.hasOwnProperty.call(req.body, 'preview_image_url')) add('preview_image_url', String(req.body.preview_image_url || '').trim() || null);
    if (Object.prototype.hasOwnProperty.call(req.body, 'headline')) add('headline', String(req.body.headline || '').trim() || null);
    if (Object.prototype.hasOwnProperty.call(req.body, 'subline')) add('subline', String(req.body.subline || '').trim() || null);
    if (Object.prototype.hasOwnProperty.call(req.body, 'cta_label')) add('cta_label', String(req.body.cta_label || '').trim() || null);
    if (Object.prototype.hasOwnProperty.call(req.body, 'cta_url')) add('cta_url', String(req.body.cta_url || '').trim() || null);
    if (Object.prototype.hasOwnProperty.call(req.body, 'background_position')) add('background_position', String(req.body.background_position || '').trim() || null);
    if (Object.prototype.hasOwnProperty.call(req.body, 'copy_side')) {
      const copySide = String(req.body.copy_side || '').trim().toLowerCase();
      if (!['left', 'right'].includes(copySide)) {
        return res.status(400).json({ ok: false, error: 'copy_side must be left or right' });
      }
      add('copy_side', copySide);
    }

    if (!updates.length) return res.status(400).json({ ok: false, error: 'No placement updates provided' });

    values.push(placementKey);
    const updated = await db.query(
      `UPDATE advertising_placements
       SET ${updates.join(', ')},
           updated_at = NOW()
       WHERE key = $${values.length}
       RETURNING *`,
      values
    );
    if (!updated.rows.length) return res.status(404).json({ ok: false, error: 'Advertising placement not found' });
    await writeAudit('advertising_placement_updated', { placement_key: placementKey }, adminActorId(req));
    return res.json({ ok: true, data: mergePlacementWithCatalog(updated.rows[0]) });
  } catch (error) {
    return next(error);
  }
});

router.get('/advertising/summary', async (_req, res, next) => {
  try {
    const rows = await db.query(
      `SELECT
        (SELECT COUNT(*)::int FROM advertising_inquiries WHERE status = 'new') AS new_inquiries,
        (SELECT COUNT(*)::int FROM advertising_inquiries WHERE status IN ('new','contacted','proposal_sent')) AS open_inquiries,
        (SELECT COUNT(*)::int FROM advertising_campaigns WHERE status = 'live') AS live_campaigns,
        (SELECT COUNT(*)::int FROM advertising_campaigns WHERE status IN ('draft','awaiting_payment','paid')) AS pipeline_campaigns,
        (SELECT COALESCE(SUM(paid_amount_ugx),0)::bigint FROM advertising_campaigns WHERE payment_status = 'paid') AS paid_revenue_ugx,
        (SELECT COALESCE(SUM(quoted_amount_ugx),0)::bigint FROM advertising_campaigns WHERE status NOT IN ('cancelled')) AS quoted_pipeline_ugx,
        (SELECT COALESCE(SUM(impressions),0)::bigint FROM advertising_campaigns) AS impressions,
        (SELECT COALESCE(SUM(clicks),0)::bigint FROM advertising_campaigns) AS clicks,
        (SELECT COALESCE(SUM(leads),0)::bigint FROM advertising_campaigns) AS leads,
        (SELECT COUNT(*)::int FROM advertising_placements WHERE is_active = true) AS active_placements,
        (SELECT COUNT(*)::int FROM advertising_placements WHERE is_premium = true AND is_active = true) AS premium_placements`
    );
    return res.json({ ok: true, data: rows.rows[0] || {} });
  } catch (error) {
    if (String(error.message || '').includes('advertising_placements')) {
      try {
        const rows = await db.query(
          `SELECT
            (SELECT COUNT(*)::int FROM advertising_inquiries WHERE status = 'new') AS new_inquiries,
            (SELECT COUNT(*)::int FROM advertising_inquiries WHERE status IN ('new','contacted','proposal_sent')) AS open_inquiries,
            (SELECT COUNT(*)::int FROM advertising_campaigns WHERE status = 'live') AS live_campaigns,
            (SELECT COUNT(*)::int FROM advertising_campaigns WHERE status IN ('draft','awaiting_payment','paid')) AS pipeline_campaigns,
            (SELECT COALESCE(SUM(paid_amount_ugx),0)::bigint FROM advertising_campaigns WHERE payment_status = 'paid') AS paid_revenue_ugx,
            (SELECT COALESCE(SUM(quoted_amount_ugx),0)::bigint FROM advertising_campaigns WHERE status NOT IN ('cancelled')) AS quoted_pipeline_ugx,
            (SELECT COALESCE(SUM(impressions),0)::bigint FROM advertising_campaigns) AS impressions,
            (SELECT COALESCE(SUM(clicks),0)::bigint FROM advertising_campaigns) AS clicks,
            (SELECT COALESCE(SUM(leads),0)::bigint FROM advertising_campaigns) AS leads`
        );
        return res.json({ ok: true, data: { ...(rows.rows[0] || {}), active_placements: 0, premium_placements: 0 } });
      } catch (fallbackError) {
        return next(fallbackError);
      }
    }
    return next(error);
  }
});

router.get('/advertising/inquiries', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const status = String(req.query.status || '').trim().toLowerCase();
    const search = String(req.query.search || '').trim();
    const values = [];
    const filters = [];

    if (status) {
      values.push(status);
      filters.push(`status = $${values.length}`);
    }
    if (search) {
      values.push(`%${search}%`);
      filters.push(`(
        full_name ILIKE $${values.length}
        OR COALESCE(business_name, '') ILIKE $${values.length}
        OR COALESCE(email, '') ILIKE $${values.length}
        OR COALESCE(phone, '') ILIKE $${values.length}
        OR COALESCE(message, '') ILIKE $${values.length}
      )`);
    }

    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const countResult = await db.query(`SELECT COUNT(*)::int AS total FROM advertising_inquiries ${where}`, values);
    const total = countResult.rows[0]?.total || 0;
    const rows = await db.query(
      `SELECT *
       FROM advertising_inquiries
       ${where}
       ORDER BY created_at DESC
       LIMIT $${values.length + 1}
       OFFSET $${values.length + 2}`,
      [...values, limit, offset]
    );

    return res.json({ ok: true, data: rows.rows, pagination: toPagination(total, page, limit) });
  } catch (error) {
    return next(error);
  }
});

router.patch('/advertising/inquiries/:id', async (req, res, next) => {
  try {
    const inquiryId = req.params.id;
    const allowedStatuses = ['new', 'contacted', 'proposal_sent', 'won', 'lost', 'archived'];
    const status = req.body.status ? String(req.body.status).trim().toLowerCase() : undefined;
    if (status && !allowedStatuses.includes(status)) {
      return res.status(400).json({ ok: false, error: 'Invalid inquiry status' });
    }

    const updates = [];
    const values = [];
    const add = (column, value, cast = '') => {
      values.push(value);
      updates.push(`${column} = $${values.length}${cast}`);
    };

    if (status) add('status', status);
    if (Object.prototype.hasOwnProperty.call(req.body, 'internal_notes')) add('internal_notes', String(req.body.internal_notes || '').trim() || null);
    if (Object.prototype.hasOwnProperty.call(req.body, 'estimated_value_ugx')) add('estimated_value_ugx', Math.max(0, parseInt(req.body.estimated_value_ugx, 10) || 0));

    if (!updates.length) {
      return res.status(400).json({ ok: false, error: 'No updates provided' });
    }

    values.push(inquiryId);
    const updated = await db.query(
      `UPDATE advertising_inquiries
       SET ${updates.join(', ')},
           updated_at = NOW()
       WHERE id = $${values.length}
       RETURNING *`,
      values
    );

    if (!updated.rows.length) return res.status(404).json({ ok: false, error: 'Advertising inquiry not found' });
    await writeAudit('advertising_inquiry_updated', { inquiry_id: inquiryId, status }, adminActorId(req));
    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.get('/advertising/campaigns', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const status = String(req.query.status || '').trim().toLowerCase();
    const values = [];
    const where = status ? 'WHERE c.status = $1' : '';
    if (status) values.push(status);

    const countResult = await db.query(`SELECT COUNT(*)::int AS total FROM advertising_campaigns c ${where}`, values);
    const total = countResult.rows[0]?.total || 0;
    const rows = await db.query(
      `SELECT c.*, i.full_name AS inquiry_full_name, i.business_name AS inquiry_business_name
       FROM advertising_campaigns c
       LEFT JOIN advertising_inquiries i ON i.id = c.inquiry_id
       ${where}
       ORDER BY c.created_at DESC
       LIMIT $${values.length + 1}
       OFFSET $${values.length + 2}`,
      [...values, limit, offset]
    );

    return res.json({ ok: true, data: rows.rows, pagination: toPagination(total, page, limit) });
  } catch (error) {
    return next(error);
  }
});

router.post('/advertising/campaigns', async (req, res, next) => {
  try {
    const inquiryId = String(req.body.inquiry_id || '').trim() || null;
    let inquiry = null;
    if (inquiryId) {
      const found = await db.query(`SELECT * FROM advertising_inquiries WHERE id = $1`, [inquiryId]);
      inquiry = found.rows[0] || null;
      if (!inquiry) return res.status(404).json({ ok: false, error: 'Advertising inquiry not found' });
    }

    const packageKey = String(req.body.package_key || req.body.package || '').trim().toLowerCase();
    const pkg = findAdvertisingPackage(packageKey) || summarizeAdvertisingPackageKeys(safeJsonb(inquiry?.product_interests, [])).at(0) || null;
    const advertiserName = String(req.body.advertiser_name || inquiry?.business_name || inquiry?.full_name || '').trim();
    const campaignName = String(req.body.campaign_name || req.body.name || `${advertiserName || 'Advertiser'} campaign`).trim();
    if (!advertiserName) return res.status(400).json({ ok: false, error: 'advertiser_name is required' });
    if (!campaignName) return res.status(400).json({ ok: false, error: 'campaign_name is required' });

    const selectedPlacements = normalizeJsonList(req.body.placements);
    const placements = selectedPlacements.length
      ? selectedPlacements
      : (pkg?.placement_keys || pkg?.placements || []);
    const inferredTargetPages = placements
      .map((key) => findAdvertisingPlacement(key)?.page_key)
      .filter(Boolean);
    const targetPages = normalizeJsonList(req.body.target_pages || req.body.pages).length
      ? normalizeJsonList(req.body.target_pages || req.body.pages)
      : inferredTargetPages;
    const placementQuote = buildAdvertisingQuoteBreakdown({
      placementKeys: placements,
      durationDays: req.body.duration_days || pkg?.duration_days || inquiry?.desired_duration_days || 7
    });
    const packageQuote = buildAdvertisingQuoteBreakdown({
      packageKeys: pkg?.key ? [pkg.key] : safeJsonb(inquiry?.product_interests, [])
    });
    const quotedAmount = Math.max(
      0,
      parseInt(req.body.quoted_amount_ugx, 10)
        || Number(packageQuote.total_ugx || 0)
        || Number(placementQuote.total_ugx || 0)
        || Number(pkg?.price_ugx || estimateAdvertisingQuote(safeJsonb(inquiry?.product_interests, [])))
        || 0
    );
    const targetLocations = normalizeJsonList(req.body.target_locations).length
      ? normalizeJsonList(req.body.target_locations)
      : safeJsonb(inquiry?.target_locations, []);
    const targetListingTypes = normalizeJsonList(req.body.target_listing_types).length
      ? normalizeJsonList(req.body.target_listing_types)
      : safeJsonb(inquiry?.target_listing_types, []);
    const audienceSegments = normalizeJsonList(req.body.audience_segments).length
      ? normalizeJsonList(req.body.audience_segments)
      : safeJsonb(inquiry?.audience_segments, []);
    const durationDays = Math.max(0, parseInt(req.body.duration_days, 10) || Number(pkg?.duration_days || inquiry?.desired_duration_days || 7));
    const reportCadence = ['none', 'daily', 'weekly', 'post_campaign', 'dashboard'].includes(String(req.body.report_cadence || '').trim())
      ? String(req.body.report_cadence).trim()
      : 'weekly';
    const approvalStatus = ['draft', 'sent', 'approved', 'changes_requested', 'rejected'].includes(String(req.body.advertiser_approval_status || '').trim())
      ? String(req.body.advertiser_approval_status).trim()
      : 'draft';
    const headline = String(req.body.creative_headline || '').trim();
    const body = String(req.body.creative_body || '').trim();
    const cta = String(req.body.creative_cta || 'View on makaug').trim();
    const ctaUrl = String(req.body.creative_cta_url || '').trim();

    const inserted = await db.query(
      `INSERT INTO advertising_campaigns (
        inquiry_id,
        advertiser_name,
        advertiser_email,
        advertiser_phone,
        campaign_name,
        package_key,
        package_label,
        placements,
        target_locations,
        target_listing_types,
        audience_segments,
        linked_property_id,
        creative_brief,
        logo_url,
        creative_preview_url,
        ai_copy,
        advertiser_approval_status,
        report_cadence,
        target_pages,
        pricing_model,
        quoted_amount_ugx,
        status,
        starts_at,
        ends_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb,$12,$13,$14,$15,$16::jsonb,$17,$18,$19::jsonb,$20,$21,'draft',NULL,NULL)
      RETURNING *`,
      [
        inquiryId,
        advertiserName,
        String(req.body.advertiser_email || inquiry?.email || '').trim() || null,
        String(req.body.advertiser_phone || inquiry?.phone || '').trim() || null,
        campaignName,
        pkg?.key || packageKey || null,
        pkg?.label || null,
        JSON.stringify(placements),
        JSON.stringify(targetLocations),
        JSON.stringify(targetListingTypes),
        JSON.stringify(audienceSegments),
        String(req.body.linked_property_id || inquiry?.linked_property_id || '').trim() || null,
        String(req.body.creative_brief || inquiry?.message || '').trim() || null,
        String(req.body.logo_url || '').trim() || null,
        String(req.body.creative_preview_url || '').trim() || null,
        JSON.stringify({
          headline: headline || `${pkg?.label || 'makaug advertising'} for ${targetLocations.join(', ') || 'Uganda'}`,
          body: body || pkg?.description || 'Reach active property seekers on makaug.',
          call_to_action: cta || 'View on makaug',
          cta_url: ctaUrl || null
        }),
        approvalStatus,
        reportCadence,
        JSON.stringify(targetPages),
        pkg?.pricing_model || 'fixed_days',
        quotedAmount
      ]
    );

    if (inquiryId) {
      await db.query(`UPDATE advertising_inquiries SET status = 'proposal_sent', updated_at = NOW() WHERE id = $1`, [inquiryId]);
    }

    await writeAudit('advertising_campaign_created', { campaign_id: inserted.rows[0].id, inquiry_id: inquiryId }, adminActorId(req));
    return res.status(201).json({ ok: true, data: { ...inserted.rows[0], duration_days: durationDays } });
  } catch (error) {
    return next(error);
  }
});

router.patch('/advertising/campaigns/:id', async (req, res, next) => {
  try {
    const campaignId = req.params.id;
    const allowedStatuses = ['draft', 'awaiting_payment', 'paid', 'live', 'paused', 'completed', 'cancelled'];
    const allowedPaymentStatuses = ['unpaid', 'invoiced', 'paid', 'refunded', 'waived'];
    const allowedCreativeStatuses = ['brief_needed', 'draft', 'review', 'approved', 'live_asset'];
    const allowedApprovalStatuses = ['draft', 'sent', 'approved', 'changes_requested', 'rejected'];
    const allowedReportCadences = ['none', 'daily', 'weekly', 'post_campaign', 'dashboard'];
    const updates = [];
    const values = [];
    const add = (column, value, cast = '') => {
      values.push(value);
      updates.push(`${column} = $${values.length}${cast}`);
    };
    const previousResult = await db.query(
      `SELECT *
       FROM advertising_campaigns
       WHERE id = $1
       LIMIT 1`,
      [campaignId]
    );
    const previousCampaign = previousResult.rows[0] || null;
    if (!previousCampaign) return res.status(404).json({ ok: false, error: 'Advertising campaign not found' });

    if (req.body.status) {
      const status = String(req.body.status).trim().toLowerCase();
      if (!allowedStatuses.includes(status)) return res.status(400).json({ ok: false, error: 'Invalid campaign status' });
      const effectivePaymentStatus = String(req.body.payment_status || previousCampaign.payment_status || '').trim().toLowerCase();
      const effectiveApprovalStatus = String(req.body.advertiser_approval_status || previousCampaign.advertiser_approval_status || '').trim().toLowerCase();
      if (status === 'live' && effectiveApprovalStatus !== 'approved') {
        return res.status(409).json({ ok: false, error: 'Advertiser approval is required before a campaign can go live.' });
      }
      if (status === 'live' && !['paid', 'waived'].includes(effectivePaymentStatus)) {
        return res.status(409).json({ ok: false, error: 'Paid or waived payment status is required before a campaign can go live.' });
      }
      add('status', status);
      if (status === 'live') add('activated_at', new Date().toISOString(), '::timestamptz');
    }
    if (req.body.payment_status) {
      const status = String(req.body.payment_status).trim().toLowerCase();
      if (!allowedPaymentStatuses.includes(status)) return res.status(400).json({ ok: false, error: 'Invalid payment status' });
      add('payment_status', status);
    }
    if (req.body.creative_status) {
      const status = String(req.body.creative_status).trim().toLowerCase();
      if (!allowedCreativeStatuses.includes(status)) return res.status(400).json({ ok: false, error: 'Invalid creative status' });
      add('creative_status', status);
    }
    if (req.body.advertiser_approval_status) {
      const status = String(req.body.advertiser_approval_status).trim().toLowerCase();
      if (!allowedApprovalStatuses.includes(status)) return res.status(400).json({ ok: false, error: 'Invalid advertiser approval status' });
      add('advertiser_approval_status', status);
    }
    if (req.body.report_cadence) {
      const cadence = String(req.body.report_cadence).trim().toLowerCase();
      if (!allowedReportCadences.includes(cadence)) return res.status(400).json({ ok: false, error: 'Invalid report cadence' });
      add('report_cadence', cadence);
    }

    [
      'campaign_name',
      'payment_reference',
      'payment_method',
      'payment_url',
      'creative_brief',
      'logo_url',
      'creative_preview_url'
    ].forEach((field) => {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) add(field, String(req.body[field] || '').trim() || null);
    });
    if (Object.prototype.hasOwnProperty.call(req.body, 'quoted_amount_ugx')) add('quoted_amount_ugx', Math.max(0, parseInt(req.body.quoted_amount_ugx, 10) || 0));
    if (Object.prototype.hasOwnProperty.call(req.body, 'paid_amount_ugx')) add('paid_amount_ugx', Math.max(0, parseInt(req.body.paid_amount_ugx, 10) || 0));
    if (Object.prototype.hasOwnProperty.call(req.body, 'starts_at')) add('starts_at', String(req.body.starts_at || '').trim() || null, '::timestamptz');
    if (Object.prototype.hasOwnProperty.call(req.body, 'ends_at')) add('ends_at', String(req.body.ends_at || '').trim() || null, '::timestamptz');
    if (Object.prototype.hasOwnProperty.call(req.body, 'impressions')) add('impressions', Math.max(0, parseInt(req.body.impressions, 10) || 0));
    if (Object.prototype.hasOwnProperty.call(req.body, 'clicks')) add('clicks', Math.max(0, parseInt(req.body.clicks, 10) || 0));
    if (Object.prototype.hasOwnProperty.call(req.body, 'leads')) add('leads', Math.max(0, parseInt(req.body.leads, 10) || 0));
    if (Object.prototype.hasOwnProperty.call(req.body, 'placements')) add('placements', JSON.stringify(normalizeJsonList(req.body.placements)), '::jsonb');
    if (Object.prototype.hasOwnProperty.call(req.body, 'target_pages')) add('target_pages', JSON.stringify(normalizeJsonList(req.body.target_pages)), '::jsonb');
    if (
      Object.prototype.hasOwnProperty.call(req.body, 'creative_headline')
      || Object.prototype.hasOwnProperty.call(req.body, 'creative_body')
      || Object.prototype.hasOwnProperty.call(req.body, 'creative_cta')
      || Object.prototype.hasOwnProperty.call(req.body, 'creative_cta_url')
    ) {
      const previousAiCopy = safeJsonb(previousCampaign.ai_copy, {});
      add('ai_copy', JSON.stringify({
        ...previousAiCopy,
        headline: Object.prototype.hasOwnProperty.call(req.body, 'creative_headline') ? String(req.body.creative_headline || '').trim() : previousAiCopy.headline,
        body: Object.prototype.hasOwnProperty.call(req.body, 'creative_body') ? String(req.body.creative_body || '').trim() : previousAiCopy.body,
        call_to_action: Object.prototype.hasOwnProperty.call(req.body, 'creative_cta') ? String(req.body.creative_cta || 'View on makaug').trim() : (previousAiCopy.call_to_action || 'View on makaug'),
        cta_url: Object.prototype.hasOwnProperty.call(req.body, 'creative_cta_url') ? String(req.body.creative_cta_url || '').trim() || null : (previousAiCopy.cta_url || null)
      }), '::jsonb');
    }

    if (!updates.length) return res.status(400).json({ ok: false, error: 'No updates provided' });

    values.push(campaignId);
    const updated = await db.query(
      `UPDATE advertising_campaigns
       SET ${updates.join(', ')},
           updated_at = NOW()
       WHERE id = $${values.length}
       RETURNING *`,
      values
    );
    if (!updated.rows.length) return res.status(404).json({ ok: false, error: 'Advertising campaign not found' });
    try {
      await notifyAdvertisingCampaignChange(updated.rows[0], previousCampaign);
    } catch (notifyError) {
      await writeAudit('advertising_campaign_notification_failed', {
        campaign_id: campaignId,
        error: notifyError.message || 'notification_failed'
      }, adminActorId(req));
    }
    await writeAudit('advertising_campaign_updated', { campaign_id: campaignId }, adminActorId(req));
    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.patch('/users/:id', async (req, res, next) => {
  try {
    const status = req.body.status ? String(req.body.status).trim().toLowerCase() : undefined;
    const role = req.body.role ? String(req.body.role).trim().toLowerCase() : undefined;
    const phoneVerified = typeof req.body.phone_verified === 'boolean' ? req.body.phone_verified : undefined;

    const allowedStatuses = ['active', 'suspended', 'deleted'];
    const allowedRoles = ['buyer_renter', 'property_owner', 'agent_broker', 'field_agent', 'moderator', 'admin'];

    if (status && !allowedStatuses.includes(status)) {
      return res.status(400).json({ ok: false, error: 'Invalid status value' });
    }
    if (role && !allowedRoles.includes(role)) {
      return res.status(400).json({ ok: false, error: 'Invalid role value' });
    }
    if (status === undefined && role === undefined && phoneVerified === undefined) {
      return res.status(400).json({ ok: false, error: 'No supported fields to update' });
    }

    const setParts = [];
    const values = [req.params.id];
    let idx = 2;

    if (status !== undefined) {
      setParts.push(`status = $${idx}`);
      values.push(status);
      idx += 1;
    }
    if (role !== undefined) {
      setParts.push(`role = $${idx}`);
      values.push(role);
      idx += 1;
    }
    if (phoneVerified !== undefined) {
      setParts.push(`phone_verified = $${idx}`);
      values.push(phoneVerified);
      idx += 1;
    }

    const updated = await db.query(
      `UPDATE users
       SET ${setParts.join(', ')}
       WHERE id = $1
       RETURNING id, first_name, last_name, phone, email, role, status, phone_verified, updated_at`,
      values
    );

    if (!updated.rows.length) {
      return res.status(404).json({ ok: false, error: 'User not found' });
    }

    await writeAudit('admin_user_updated', {
      user_id: req.params.id,
      status: status || null,
      role: role || null,
      phone_verified: phoneVerified
    });

    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.post('/field-agents/provision', async (req, res, next) => {
  try {
    const firstName = cleanText(req.body.first_name);
    const lastName = cleanText(req.body.last_name || req.body.surname);
    const email = normalizeEmail(req.body.email);
    const phone = normalizeFieldAgentContactPhone(req.body.phone);
    const whatsappPhone = normalizeFieldAgentContactPhone(req.body.whatsapp_phone || req.body.whatsapp || req.body.phone);
    const idNumber = cleanText(req.body.id_number || req.body.national_id_number || req.body.field_agent_id_number).slice(0, 80);
    const pin = cleanText(req.body.pin);
    const territory = cleanText(req.body.territory);
    const requestedFieldAgentCode = normalizeFieldAgentCode(req.body.field_agent_code || req.body.employee_number);
    const payoutRateUgx = toNullableInt(req.body.payout_rate_ugx) || ACTIVE_FIELD_AGENT_DEFAULT_PAYOUT;
    const status = cleanText(req.body.status || 'active').toLowerCase();
    const preferredLanguage = cleanText(req.body.preferred_language || 'en').toLowerCase();
    const notes = cleanText(req.body.notes);
	    const supportPhone = normalizeFieldAgentContactPhone(req.body.support_phone || process.env.SUPPORT_WHATSAPP || process.env.SUPPORT_PHONE || '0780863394');
	    const actorId = adminActorId(req);
	    let idDocument = cleanFieldAgentUpload(req.body.id_document || req.body.id_document_file, 'Field Agent ID document');
	    let signedContract = cleanFieldAgentUpload(req.body.signed_contract || req.body.contract || req.body.signed_contract_file, 'Field Agent signed contract');

    if (!firstName || !lastName || !email || !idNumber || !phone || !whatsappPhone || !pin) {
      return res.status(400).json({ ok: false, error: 'First name, surname, email, ID number, phone, WhatsApp number, and 4-digit PIN are required' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ ok: false, error: 'Enter a valid email address' });
    }
    if (!isValidPhone(phone)) {
      return res.status(400).json({
        ok: false,
        error: 'Enter a full phone number with country code, e.g. +256701123456 or +447757773202'
      });
    }
    if (!isValidPhone(whatsappPhone)) {
      return res.status(400).json({
        ok: false,
        error: 'Enter a full WhatsApp number with country code, e.g. +256701123456 or +447757773202'
      });
    }
    if (!/^\d{4}$/.test(pin)) {
      return res.status(400).json({ ok: false, error: 'Field Agent PIN must be exactly 4 digits' });
    }
    if (!['active', 'suspended'].includes(status)) {
      return res.status(400).json({ ok: false, error: 'Field Agent status must be active or suspended' });
    }

    const existing = await db.query(
      `SELECT id, profile_data
       FROM users
       WHERE phone = $1
          OR LOWER(email) = LOWER($2)
          OR COALESCE(profile_data->>'field_agent_whatsapp', '') = $3
          OR COALESCE(profile_data->>'field_agent_id_number', '') = $4
       LIMIT 1`,
      [phone, email, whatsappPhone, idNumber]
    );
    const existingProfile = existing.rows[0]?.profile_data && typeof existing.rows[0].profile_data === 'object'
      ? existing.rows[0].profile_data
      : {};
	    const existingCode = normalizeFieldAgentCode(existingProfile.field_agent_code || existingProfile.employee_number);
	    const reusableExistingCode = existingCode && !isLegacyZeroFieldAgentCode(existingCode) ? existingCode : '';
	    const reusableRequestedCode = requestedFieldAgentCode && !isLegacyZeroFieldAgentCode(requestedFieldAgentCode) ? requestedFieldAgentCode : '';
	    const generatedCode = reusableExistingCode || reusableRequestedCode || await generateNextFieldAgentCode();
		    if ((req.body.field_agent_code || req.body.employee_number) && !reusableRequestedCode) {
		      return res.status(400).json({ ok: false, error: 'Field Agent ID must look like FA-7301, or leave it blank to auto-generate' });
	    }
		    const conflictQuery = existing.rows.length
      ? await db.query(
        `SELECT id
         FROM users
         WHERE role = 'field_agent'
           AND id <> $2
           AND (
             UPPER(COALESCE(profile_data->>'field_agent_code', '')) = $1
             OR UPPER(COALESCE(profile_data->>'employee_number', '')) = $1
           )
         LIMIT 1`,
        [generatedCode, existing.rows[0].id]
      )
      : await db.query(
        `SELECT id
         FROM users
         WHERE role = 'field_agent'
           AND (
             UPPER(COALESCE(profile_data->>'field_agent_code', '')) = $1
             OR UPPER(COALESCE(profile_data->>'employee_number', '')) = $1
           )
         LIMIT 1`,
        [generatedCode]
      );
	    if (conflictQuery.rows.length) {
	      return res.status(409).json({ ok: false, error: 'Field Agent ID is already assigned' });
	    }
	    idDocument = await prepareUploadObjectForStorage(idDocument, {
	      keyPrefix: `field-agents/${generatedCode}/documents`,
	      isPrivate: true,
	      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
	      maxBytes: FIELD_AGENT_UPLOAD_MAX_BYTES,
	      label: 'Field Agent ID document'
	    });
	    signedContract = await prepareUploadObjectForStorage(signedContract, {
	      keyPrefix: `field-agents/${generatedCode}/contracts`,
	      isPrivate: true,
	      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
	      maxBytes: FIELD_AGENT_UPLOAD_MAX_BYTES,
	      label: 'Field Agent signed contract'
	    });
	    const passwordHash = await bcrypt.hash(pin, 12);
    const profileData = {
      ...existingProfile,
      audience: 'field_agent',
      account_kind: 'field_agent',
      field_agent_application_status: 'approved',
      field_agent_code: generatedCode,
      employee_number: generatedCode,
      field_agent_id_number: idNumber,
      national_id_number: idNumber,
      field_agent_whatsapp: whatsappPhone,
      whatsapp_phone: whatsappPhone,
      field_agent_territory: territory || existingProfile.field_agent_territory || '',
      payout_rate_ugx: payoutRateUgx,
      payout_frequency: 'weekly',
      payout_day: FIELD_AGENT_PAYOUT_DAY,
      payout_rule: `${ACTIVE_FIELD_AGENT_DEFAULT_PAYOUT} ${ACTIVE_TENANT.currencyCode} per approved listing, paid every ${FIELD_AGENT_PAYOUT_DAY} based on previous week approvals`,
      next_payout_source: 'admin_set',
      field_agent_support_phone: supportPhone || existingProfile.field_agent_support_phone || '',
	      field_agent_notes: notes || existingProfile.field_agent_notes || '',
	      field_agent_pin_set: true,
	      field_agent_pin_last_set_at: new Date().toISOString(),
	      manual_review_required: true,
	      approved_by_admin: true,
	      ...(idDocument ? {
	        field_agent_id_document: idDocument,
	        field_agent_id_document_uploaded_at: idDocument.uploaded_at
	      } : {}),
	      ...(signedContract ? {
	        field_agent_signed_contract: signedContract,
	        field_agent_signed_contract_uploaded_at: signedContract.uploaded_at
	      } : {})
	    };

    let saved;
    if (existing.rows.length) {
      const updated = await db.query(
        `UPDATE users
         SET first_name = $2,
             last_name = $3,
             phone = $4,
             email = $5,
             role = 'field_agent',
             password_hash = $6,
             phone_verified = TRUE,
             status = $7,
             preferred_contact_channel = 'whatsapp',
             preferred_language = $8,
             profile_data = COALESCE(profile_data, '{}'::jsonb) || $9::jsonb,
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, first_name, last_name, phone, email, role, status, phone_verified, preferred_language, profile_data, created_at, updated_at`,
        [
          existing.rows[0].id,
          firstName,
          lastName,
          phone,
          email,
          passwordHash,
          status,
          ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm'].includes(preferredLanguage) ? preferredLanguage : 'en',
          JSON.stringify(profileData)
        ]
      );
      saved = updated.rows[0];
    } else {
      const inserted = await db.query(
        `INSERT INTO users (
           first_name,
           last_name,
           phone,
           email,
           role,
           password_hash,
           phone_verified,
           status,
           marketing_opt_in,
           weekly_tips_opt_in,
           preferred_contact_channel,
           preferred_language,
           profile_data
         ) VALUES ($1,$2,$3,$4,'field_agent',$5,TRUE,$6,FALSE,TRUE,'whatsapp',$7,$8::jsonb)
         RETURNING id, first_name, last_name, phone, email, role, status, phone_verified, preferred_language, profile_data, created_at, updated_at`,
        [
          firstName,
          lastName,
          phone,
          email,
          passwordHash,
          status,
          ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm'].includes(preferredLanguage) ? preferredLanguage : 'en',
          JSON.stringify(profileData)
        ]
      );
      saved = inserted.rows[0];
    }

    await writeAudit('field_agent_provisioned', {
      user_id: saved.id,
      email,
      phone_masked: phone.replace(/(\d{4})\d+(\d{3})$/, '$1***$2'),
      whatsapp_masked: whatsappPhone.replace(/(\d{4})\d+(\d{3})$/, '$1***$2'),
	      field_agent_code: generatedCode,
	      employee_number: generatedCode,
	      id_number_saved: Boolean(idNumber),
	      id_document_uploaded: Boolean(idDocument),
	      signed_contract_uploaded: Boolean(signedContract),
	      pin_set: true
	    }, actorId);

    await logNotification(db, {
      userId: saved.id,
      recipientPhone: whatsappPhone || phone,
      recipientEmail: email,
      channel: 'in_app',
      type: 'field_agent_account_provisioned',
      status: 'logged',
      payloadSummary: {
        message: 'Field Agent account provisioned by makaug admin',
        field_agent_code: generatedCode,
        employee_number: generatedCode,
        login_identifier_hint: 'Use Field Agent ID and the admin-issued 4-digit PIN'
      }
    });

    const siteUrl = String(process.env.PUBLIC_BASE_URL || process.env.APP_BASE_URL || 'https://makaug.com').replace(/\/$/, '');
    const dashboardUrl = `${siteUrl}/field-agent-dashboard`;
    const supportUrl = buildManualWhatsAppUrl
      ? buildManualWhatsAppUrl(supportPhone || phone, `Hi makaug.com Operations, this is ${firstName} (${generatedCode}). I need Field Agent support.`)
      : getSupportWhatsappUrl();
    const emailPayload = buildFieldAgentProvisionEmail({
      firstName,
      fieldAgentCode: generatedCode,
      pin,
      territory: profileData.field_agent_territory || 'Uganda',
      payoutRateUgx,
      dashboardUrl,
      supportUrl
    });
    let emailDelivery = { sent: false, reason: 'email_provider_missing' };
    if (emailProviderConfigured()) {
      emailDelivery = await sendSupportEmail({
        to: email,
        subject: `Your makaug.com Field Agent ID ${generatedCode}`,
        text: emailPayload.text,
        html: emailPayload.html
      });
    }
    const emailStatus = emailProviderConfigured()
      ? notificationStatusFromDelivery(emailDelivery)
      : 'provider_missing';
    await logEmailEvent(db, {
      eventType: 'field_agent_registered',
      recipientUserId: saved.id,
      recipientEmail: email,
      recipientRole: 'field_agent',
      templateKey: 'field_agent_registered',
      subject: `Your makaug.com Field Agent ID ${generatedCode}`,
      language: preferredLanguage || 'en',
      status: emailStatus,
      provider: emailDelivery.provider || null,
      providerMessageId: emailDelivery.id || null,
      failureReason: emailDelivery.error || emailDelivery.reason || null,
      sentAt: emailDelivery.sent ? new Date() : null
    });
    await logNotification(db, {
      userId: saved.id,
      recipientEmail: email,
      channel: 'email',
      type: 'field_agent_registered_email',
      status: emailStatus,
      failureReason: emailDelivery.error || emailDelivery.reason || null,
      payloadSummary: {
        field_agent_code: generatedCode,
        pin_delivered_by_email: Boolean(emailDelivery.sent),
        provider_configured: emailProviderConfigured()
      }
    });

    const whatsappMessage = [
      `Hello ${firstName}, welcome aboard as a makaug.com Field Agent.`,
      `Your Field Agent ID is ${generatedCode}.`,
      'Please check your email for your private 4-digit PIN.',
      `Open your dashboard: ${dashboardUrl}`,
      'Use your Field Agent ID on owner listings so approved properties count toward your payout.'
    ].join('\n');
    const whatsappDelivery = await sendWhatsAppText({ to: whatsappPhone || phone, body: whatsappMessage });
    const whatsappStatus = notificationStatusFromDelivery(whatsappDelivery);
    await logWhatsAppMessage(db, {
      userId: saved.id,
      recipientPhone: whatsappPhone || phone,
      templateKey: 'field_agent_registered',
      messageType: 'field_agent_onboarding',
      language: preferredLanguage || 'en',
      status: whatsappStatus,
      failureReason: whatsappDelivery.error || whatsappDelivery.reason || null,
      sentAt: whatsappDelivery.sent ? new Date() : null
    });
    await logNotification(db, {
      userId: saved.id,
      recipientPhone: whatsappPhone || phone,
      recipientEmail: email,
      channel: 'whatsapp',
      type: 'field_agent_registered_whatsapp',
      status: whatsappStatus,
      failureReason: whatsappDelivery.error || whatsappDelivery.reason || null,
      payloadSummary: {
        field_agent_code: generatedCode,
        pin_in_whatsapp: false,
        delivery_provider: whatsappDelivery.provider || null
      }
    });

	    return res.status(existing.rows.length ? 200 : 201).json({
	      ok: true,
	      data: {
        id: saved.id,
        first_name: saved.first_name,
        last_name: saved.last_name,
        email: saved.email,
        phone: saved.phone,
        whatsapp_phone: saved.profile_data?.field_agent_whatsapp || whatsappPhone,
        role: saved.role,
        status: saved.status,
        phone_verified: saved.phone_verified,
        field_agent_code: saved.profile_data?.field_agent_code,
        employee_number: saved.profile_data?.employee_number,
        payout_rate_ugx: saved.profile_data?.payout_rate_ugx,
        pin_set: true
      }
    });
	  } catch (error) {
	    return next(error);
	  }
	});

router.post('/field-agents/:id/documents', async (req, res, next) => {
  try {
    const userResult = await db.query(
      `SELECT id, first_name, last_name, phone, email, role, status, preferred_language, profile_data
       FROM users
       WHERE id = $1 AND role = 'field_agent'
       LIMIT 1`,
      [req.params.id]
    );
    const user = userResult.rows[0];
    if (!user) return res.status(404).json({ ok: false, error: 'Field Agent not found' });

    const profile = user.profile_data && typeof user.profile_data === 'object' ? user.profile_data : {};
    let idDocument = cleanFieldAgentUpload(req.body.id_document || req.body.id_document_file, 'Field Agent ID document');
    let signedContract = cleanFieldAgentUpload(req.body.signed_contract || req.body.contract || req.body.signed_contract_file, 'Field Agent signed contract');
    if (!idDocument && !signedContract) {
      return res.status(400).json({ ok: false, error: 'Upload an ID document or signed contract first' });
    }
    const fieldAgentCode = normalizeFieldAgentCode(profile.field_agent_code || profile.employee_number || req.params.id);
    idDocument = await prepareUploadObjectForStorage(idDocument, {
      keyPrefix: `field-agents/${fieldAgentCode || req.params.id}/documents`,
      isPrivate: true,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      maxBytes: FIELD_AGENT_UPLOAD_MAX_BYTES,
      label: 'Field Agent ID document'
    });
    signedContract = await prepareUploadObjectForStorage(signedContract, {
      keyPrefix: `field-agents/${fieldAgentCode || req.params.id}/contracts`,
      isPrivate: true,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      maxBytes: FIELD_AGENT_UPLOAD_MAX_BYTES,
      label: 'Field Agent signed contract'
    });

    const patch = {
      ...(idDocument ? {
        field_agent_id_document: idDocument,
        field_agent_id_document_uploaded_at: idDocument.uploaded_at
      } : {}),
      ...(signedContract ? {
        field_agent_signed_contract: signedContract,
        field_agent_signed_contract_uploaded_at: signedContract.uploaded_at
      } : {})
    };

    const updated = await db.query(
      `UPDATE users
       SET profile_data = COALESCE(profile_data, '{}'::jsonb) || $2::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, first_name, last_name, email, phone, role, status, profile_data, updated_at`,
      [user.id, JSON.stringify(patch)]
    );

    await writeAudit('field_agent_documents_updated', {
      user_id: user.id,
      field_agent_code: profile.field_agent_code || profile.employee_number || null,
      id_document_uploaded: Boolean(idDocument),
      signed_contract_uploaded: Boolean(signedContract)
    }, adminActorId(req));

    await logNotification(db, {
      userId: user.id,
      recipientPhone: user.phone,
      recipientEmail: user.email,
      channel: 'in_app',
      type: 'field_agent_documents_updated',
      status: 'logged',
      payloadSummary: {
        id_document_uploaded: Boolean(idDocument),
        signed_contract_uploaded: Boolean(signedContract)
      }
    });

    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.post('/field-agents/:id/payment', async (req, res, next) => {
  try {
    const userResult = await db.query(
      `SELECT id, first_name, last_name, phone, email, role, status, preferred_language, profile_data
       FROM users
       WHERE id = $1 AND role = 'field_agent'
       LIMIT 1`,
      [req.params.id]
    );
    const user = userResult.rows[0];
    if (!user) return res.status(404).json({ ok: false, error: 'Field Agent not found' });

    const amountUgx = toNullableInt(req.body.amount_ugx || req.body.amount);
    const paymentReference = cleanText(req.body.payment_reference || req.body.reference).slice(0, 120);
    const paymentMethod = cleanText(req.body.payment_method || 'mobile_money').slice(0, 80);
    const paidAt = cleanText(req.body.paid_at || new Date().toISOString().slice(0, 10)).slice(0, 40);
    const periodStart = cleanText(req.body.period_start || '').slice(0, 40);
    const periodEnd = cleanText(req.body.period_end || '').slice(0, 40);
    const notes = cleanText(req.body.notes || '').slice(0, 800);
    let receipt = cleanFieldAgentUpload(req.body.receipt || req.body.receipt_file, 'Field Agent payment receipt');
    const receiptUrl = cleanText(req.body.receipt_url || '').slice(0, 2000);
    if (!receipt && receiptUrl) {
      receipt = cleanFieldAgentUpload({ url: receiptUrl, name: 'Payment receipt link' }, 'Field Agent payment receipt');
    }

    if (!amountUgx || amountUgx <= 0) {
      return res.status(400).json({ ok: false, error: 'Payment amount is required' });
    }
    if (!paymentReference) {
      return res.status(400).json({ ok: false, error: 'Payment reference is required' });
    }

    const profile = user.profile_data && typeof user.profile_data === 'object' ? user.profile_data : {};
    const fieldAgentCode = profile.field_agent_code || profile.employee_number || '';
    receipt = await prepareUploadObjectForStorage(receipt, {
      keyPrefix: `field-agents/${normalizeFieldAgentCode(fieldAgentCode) || req.params.id}/payments`,
      isPrivate: true,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      maxBytes: FIELD_AGENT_UPLOAD_MAX_BYTES,
      label: 'Field Agent payment receipt'
    });
    const payment = {
      id: `FAP-${Date.now()}`,
      amount_ugx: amountUgx,
      payment_reference: paymentReference,
      payment_method: paymentMethod,
      paid_at: paidAt,
      period_start: periodStart || undefined,
      period_end: periodEnd || undefined,
      receipt: receipt || undefined,
      notes: notes || undefined,
      created_at: new Date().toISOString(),
      created_by: adminActorId(req)
    };
    const payments = [payment, ...asArray(profile.field_agent_payments)].slice(0, 100);
    const patch = {
      field_agent_payments: payments,
      field_agent_latest_payment: payment,
      field_agent_last_payment_at: payment.created_at,
      field_agent_payment_status: 'paid'
    };

    const updated = await db.query(
      `UPDATE users
       SET profile_data = COALESCE(profile_data, '{}'::jsonb) || $2::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, first_name, last_name, email, phone, role, status, profile_data, updated_at`,
      [user.id, JSON.stringify(patch)]
    );

    const siteUrl = String(process.env.PUBLIC_BASE_URL || process.env.APP_BASE_URL || 'https://makaug.com').replace(/\/$/, '');
    const dashboardUrl = `${siteUrl}/field-agent-dashboard`;
    const receiptHref = receipt?.url || '';
    const emailPayload = buildFieldAgentPaymentEmail({
      firstName: user.first_name,
      fieldAgentCode,
      amountUgx,
      paymentReference,
      paymentMethod,
      paidAt,
      receiptHref,
      dashboardUrl
    });
    let emailDelivery = { sent: false, reason: 'email_provider_missing' };
    if (user.email && emailProviderConfigured()) {
      emailDelivery = await sendSupportEmail({
        to: user.email,
        subject: `makaug.com Field Agent payment ${paymentReference}`,
        text: emailPayload.text,
        html: emailPayload.html
      });
    }
    const emailStatus = user.email
      ? (emailProviderConfigured() ? notificationStatusFromDelivery(emailDelivery) : 'provider_missing')
      : 'skipped';
    await logEmailEvent(db, {
      eventType: 'field_agent_payment_recorded',
      recipientUserId: user.id,
      recipientEmail: user.email,
      recipientRole: 'field_agent',
      templateKey: 'field_agent_payment_recorded',
      subject: `makaug.com Field Agent payment ${paymentReference}`,
      language: user.preferred_language || 'en',
      status: emailStatus,
      provider: emailDelivery.provider || null,
      providerMessageId: emailDelivery.id || null,
      failureReason: emailDelivery.error || emailDelivery.reason || null,
      sentAt: emailDelivery.sent ? new Date() : null
    });

    const whatsappBody = [
      `Hello ${user.first_name || 'there'}, makaug.com has recorded a Field Agent payment for ${fieldAgentCode || 'your account'}.`,
      `Amount: USh ${amountUgx.toLocaleString('en-UG')}`,
      `Reference: ${paymentReference}`,
      `Date: ${paidAt}`,
      `Open your dashboard: ${dashboardUrl}`
    ].join('\n');
    const whatsappTo = profile.field_agent_whatsapp || profile.whatsapp_phone || user.phone;
    const whatsappDelivery = whatsappTo ? await sendWhatsAppText({ to: whatsappTo, body: whatsappBody }) : { sent: false, reason: 'missing_phone' };
    const whatsappStatus = whatsappTo ? notificationStatusFromDelivery(whatsappDelivery) : 'skipped';
    await logWhatsAppMessage(db, {
      userId: user.id,
      recipientPhone: whatsappTo || null,
      templateKey: 'field_agent_payment_recorded',
      messageType: 'field_agent_payment_recorded',
      language: user.preferred_language || 'en',
      status: whatsappStatus,
      failureReason: whatsappDelivery.error || whatsappDelivery.reason || null,
      sentAt: whatsappDelivery.sent ? new Date() : null
    });
    await logNotification(db, {
      userId: user.id,
      recipientPhone: whatsappTo || null,
      recipientEmail: user.email,
      channel: 'in_app',
      type: 'field_agent_payment_recorded',
      status: 'logged',
      payloadSummary: {
        field_agent_code: fieldAgentCode,
        amount_ugx: amountUgx,
        payment_reference: paymentReference,
        email_status: emailStatus,
        whatsapp_status: whatsappStatus
      }
    });
    await writeAudit('field_agent_payment_recorded', {
      user_id: user.id,
      field_agent_code: fieldAgentCode,
      amount_ugx: amountUgx,
      payment_reference: paymentReference,
      payment_method: paymentMethod,
      receipt_uploaded: Boolean(receipt)
    }, adminActorId(req));

    return res.json({ ok: true, data: { payment, user: updated.rows[0], email_status: emailStatus, whatsapp_status: whatsappStatus } });
  } catch (error) {
    return next(error);
  }
});

router.post('/field-agents/broadcast', async (req, res, next) => {
  try {
    const territory = cleanText(req.body.territory || '').slice(0, 80);
    const channel = cleanText(req.body.channel || 'whatsapp').toLowerCase();
    const message = cleanText(req.body.message || '').slice(0, 1200);
    const bannerMessage = cleanText(req.body.banner_message || '').slice(0, 500);
    const actorId = adminActorId(req);
    const allowedChannels = ['whatsapp', 'email', 'both', 'banner'];

    if (!allowedChannels.includes(channel)) {
      return res.status(400).json({ ok: false, error: 'Choose WhatsApp, email, both, or banner' });
    }
    if (!message && !bannerMessage) {
      return res.status(400).json({ ok: false, error: 'Add a message or dashboard banner before broadcasting' });
    }

    const values = [];
    const filters = [`role = 'field_agent'`, `status <> 'deleted'`];
    if (territory) {
      values.push(territory);
      filters.push(`LOWER(COALESCE(profile_data->>'field_agent_territory', profile_data->>'territory', '')) = LOWER($${values.length})`);
    }
    const targets = await db.query(
      `SELECT id, first_name, last_name, phone, email, preferred_language, profile_data
       FROM users
       WHERE ${filters.join(' AND ')}
       ORDER BY created_at DESC
       LIMIT 5000`,
      values
    );

    if (bannerMessage) {
      const bannerPayload = JSON.stringify({
        field_agent_banner_message: bannerMessage,
        field_agent_banner_territory: territory || 'all',
        field_agent_banner_updated_at: new Date().toISOString()
      });
      await db.query(
        `UPDATE users
         SET profile_data = COALESCE(profile_data, '{}'::jsonb) || $${values.length + 1}::jsonb,
             updated_at = NOW()
         WHERE ${filters.join(' AND ')}`,
        [...values, bannerPayload]
      );
    }

    let whatsappSent = 0;
    let whatsappFailed = 0;
    let emailSent = 0;
    let emailFailed = 0;
    const sendWhatsApp = ['whatsapp', 'both'].includes(channel) && Boolean(message);
    const sendEmail = ['email', 'both'].includes(channel) && Boolean(message);
    const subject = `makaug.com Field Agent update${territory ? ` - ${territory}` : ''}`;

    for (const agent of targets.rows) {
      const profile = agent.profile_data && typeof agent.profile_data === 'object' ? agent.profile_data : {};
      const toPhone = profile.field_agent_whatsapp || profile.whatsapp_phone || agent.phone;
      if (sendWhatsApp && toPhone) {
        const delivery = await sendWhatsAppText({ to: toPhone, body: message });
        const status = notificationStatusFromDelivery(delivery);
        if (delivery.sent) whatsappSent += 1;
        if (!delivery.sent) whatsappFailed += 1;
        await logWhatsAppMessage(db, {
          userId: agent.id,
          recipientPhone: toPhone,
          templateKey: 'field_agent_broadcast',
          messageType: 'field_agent_broadcast',
          language: agent.preferred_language || 'en',
          status,
          failureReason: delivery.error || delivery.reason || null,
          sentAt: delivery.sent ? new Date() : null
        });
        await logNotification(db, {
          userId: agent.id,
          recipientPhone: toPhone,
          channel: 'whatsapp',
          type: 'field_agent_broadcast',
          status,
          failureReason: delivery.error || delivery.reason || null,
          payloadSummary: { territory: territory || 'all', provider: delivery.provider || null }
        });
      }
      if (sendEmail && agent.email) {
        let delivery = { sent: false, reason: 'email_provider_missing' };
        if (emailProviderConfigured()) {
          delivery = await sendSupportEmail({
            to: agent.email,
            subject,
            text: message,
            html: `<p>${escapeHtml(message).replace(/\n/g, '<br>')}</p>`
          });
        }
        const status = emailProviderConfigured() ? notificationStatusFromDelivery(delivery) : 'provider_missing';
        if (delivery.sent) emailSent += 1;
        if (!delivery.sent) emailFailed += 1;
        await logEmailEvent(db, {
          eventType: 'field_agent_broadcast',
          recipientUserId: agent.id,
          recipientEmail: agent.email,
          recipientRole: 'field_agent',
          templateKey: 'field_agent_broadcast',
          subject,
          language: agent.preferred_language || 'en',
          status,
          provider: delivery.provider || null,
          providerMessageId: delivery.id || null,
          failureReason: delivery.error || delivery.reason || null,
          sentAt: delivery.sent ? new Date() : null
        });
        await logNotification(db, {
          userId: agent.id,
          recipientEmail: agent.email,
          channel: 'email',
          type: 'field_agent_broadcast',
          status,
          failureReason: delivery.error || delivery.reason || null,
          payloadSummary: { territory: territory || 'all', provider_configured: emailProviderConfigured() }
        });
      }
    }

    await writeAudit('field_agent_broadcast_sent', {
      territory: territory || 'all',
      channel,
      target_count: targets.rows.length,
      banner_updated: Boolean(bannerMessage),
      whatsapp_sent: whatsappSent,
      whatsapp_failed: whatsappFailed,
      email_sent: emailSent,
      email_failed: emailFailed
    }, actorId);

    return res.json({
      ok: true,
      data: {
        territory: territory || 'all',
        channel,
        target_count: targets.rows.length,
        banner_updated: Boolean(bannerMessage),
        whatsapp_sent: whatsappSent,
        whatsapp_failed: whatsappFailed,
        email_sent: emailSent,
        email_failed: emailFailed
      }
    });
  } catch (error) {
    return next(error);
  }
});

// Who has been pitched the joining film, and what is owed on each of them.
// This is the list that answers "where is everyone" — a prospect is invisible
// in every other view until they become an agent row.
router.get('/agent-prospects', async (req, res, next) => {
  try {
    const prospects = require('../services/agentProspectService');
    const rows = await prospects.listProspects({
      status: String(req.query.status || '').trim(),
      pitchedBy: String(req.query.pitched_by || '').trim(),
      limit: Number(req.query.limit || 200)
    });
    const data = rows.map((row) => ({ ...row, next_step: prospects.prospectNextStep(row) }));
    return res.json({
      ok: true,
      data,
      summary: data.reduce((totals, row) => {
        totals[row.status] = (totals[row.status] || 0) + 1;
        return totals;
      }, {})
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/agents', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const status = String(req.query.status || '').trim().toLowerCase();
    const search = String(req.query.search || '').trim().toLowerCase();

    const filters = [];
    const values = [];

    if (status) {
      values.push(status);
      filters.push(`a.status = $${values.length}`);
    }
    if (search) {
      values.push(`%${search}%`);
      filters.push(`(
        a.full_name ILIKE $${values.length}
        OR COALESCE(a.company_name, '') ILIKE $${values.length}
        OR COALESCE(a.email, '') ILIKE $${values.length}
        OR a.phone ILIKE $${values.length}
      )`);
    }

    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const countResult = await db.query(`SELECT COUNT(*)::int AS total FROM agents a ${where}`, values);
    const total = countResult.rows[0]?.total || 0;

    const listValues = [...values, limit, offset];
    const rows = await db.query(
      `SELECT
        a.id,
        a.makaug_agent_number,
        a.full_name,
        a.company_name,
        a.phone,
        a.email,
        a.licence_number,
        a.registration_status,
        a.user_id,
        a.nin,
        a.id_expiry_date,
        a.experience_years,
        a.identity_document_name,
        CASE WHEN COALESCE(a.identity_document_url, '') = '' THEN NULL
             WHEN a.identity_document_url ~* '^https://' THEN a.identity_document_url
             WHEN a.identity_document_url ILIKE 's3://%' THEN 'private'
             ELSE 'inline' END AS identity_document_url,
        a.identity_document_type,
        a.identity_document_uploaded_at,
        a.profile_photo_url,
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
        a.approved_at,
        a.greeting_name,
        a.removed_at,
        a.removed_reason,
        a.paid_until,
        a.paid_awaiting_approval_at,
        a.fee_exempt,
        a.fee_exempt_reason,
        a.fee_offer_mode,
        a.fee_offer_reason,
        a.fee_offer_until,
        a.billing_plan,
        a.monthly_fee_ugx,
        a.welcome_sent_at,
        a.pay_link_on_approval,
        a.pay_link_sent_at,
        a.registered_by_phone,
        COALESCE(p.total_listings, 0) AS total_listings,
        COALESCE(p.live_listings, 0) AS live_listings,
        COALESCE(p.pending_listings, 0) AS pending_listings,
        COALESCE(p.rejected_listings, 0) AS rejected_listings
      FROM agents a
      LEFT JOIN LATERAL (
        SELECT
          COUNT(*)::int AS total_listings,
          COUNT(*) FILTER (WHERE ${publicLivePropertyStatusSql('p')})::int AS live_listings,
          COUNT(*) FILTER (WHERE p.status = 'pending')::int AS pending_listings,
          COUNT(*) FILTER (WHERE p.status = 'rejected')::int AS rejected_listings
        FROM properties p
        WHERE p.agent_id = a.id
      ) p ON true
      ${where}
      ORDER BY a.created_at DESC
      LIMIT $${values.length + 1}
      OFFSET $${values.length + 2}`,
      listValues
    );

    return res.json({
      ok: true,
      data: rows.rows,
      pagination: toPagination(total, page, limit)
    });
  } catch (error) {
    return next(error);
  }
});

// King → Agents manager (see routes/adminAgentManager.js).
registerAgentManagerRoutes(router, {
  db,
  writeAudit,
  adminActorId,
  cleanText,
  isValidEmail,
  normalizePhone: (value) => normalizeCountryPhone(value),
  actorLabel: (user) => moderationActorLabel(user),
  onListingsChanged: (reason) => invalidatePublicInventoryMetricsCache(reason),
  loadRequestUser: loadActiveUserFromToken
});

registerOutreachTrackerRoutes(router, {
  writeAudit,
  actorLabel: (user) => moderationActorLabel(user)
});

registerStaffPerformanceRoutes(router, {
  writeAudit,
  actorLabel: (user) => moderationActorLabel(user)
});

// Staff logins with their own calling name only ever see their own numbers.
router.use('/calling', ownPersonOnly);
registerCallingRoutes(router, {
  writeAudit,
  actorLabel: (user) => moderationActorLabel(user)
});

registerKingDeskRoutes(router, { writeAudit });
registerStaffDeskRoutes(router);

router.post('/agents/invite', async (req, res, next) => {
  try {
    const body = req.body || {};
    const fullName = cleanText(body.full_name || body.agent_name || body.company_name).slice(0, 160);
    const companyName = cleanText(body.company_name || fullName).slice(0, 160);
    const email = normalizeEmail(body.email);
    const phone = normalizeCountryPhone(body.phone || body.whatsapp);
    const whatsapp = normalizeCountryPhone(body.whatsapp || body.phone);
    const districtsCovered = asArray(body.districts_covered || body.districts)
      .flatMap((value) => String(value || '').split(','))
      .map((value) => cleanText(value))
      .filter((value) => DISTRICTS.includes(value))
      .slice(0, 20);
    const specializations = asArray(body.specializations)
      .flatMap((value) => String(value || '').split(','))
      .map((value) => cleanText(value).slice(0, 120))
      .filter(Boolean)
      .slice(0, 20);
    const bio = cleanText(body.bio).slice(0, 1500);
    const profilePhotoUrl = cleanText(body.profile_photo_url).slice(0, 5 * 1024 * 1024);
    const errors = [];

    if (!fullName) errors.push('Agent or agency name is required');
    if (!companyName) errors.push('Company name is required');
    if (!email || !isValidEmail(email)) errors.push('A valid agent email is required');
    if (!phone || !isValidPhone(phone)) errors.push(`A valid ${ACTIVE_TENANT.countryName} phone is required`);
    if (!districtsCovered.length) errors.push(`At least one valid ${IS_SOUTH_AFRICA ? 'South African province' : 'Uganda district'} is required`);
    if (!bio) errors.push('A public broker bio is required');
    if (profilePhotoUrl && !(/^data:image\//i.test(profilePhotoUrl) || /^https?:\/\//i.test(profilePhotoUrl))) {
      errors.push('Profile photo must be an image data URL or public HTTPS URL');
    }
    if (errors.length) {
      return res.status(400).json({ ok: false, error: 'Broker invitation validation failed', details: errors });
    }

    const existingResult = await db.query(
      `SELECT *
       FROM agents
       WHERE LOWER(COALESCE(email, '')) = LOWER($1)
          OR (
            length(regexp_replace($2, '\\D', '', 'g')) >= 9 AND (
              RIGHT(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 9) = RIGHT(regexp_replace($2, '\\D', '', 'g'), 9)
              OR RIGHT(regexp_replace(COALESCE(whatsapp, ''), '\\D', '', 'g'), 9) = RIGHT(regexp_replace($2, '\\D', '', 'g'), 9)
            )
          )
          OR LOWER(COALESCE(company_name, '')) = LOWER($3)
       ORDER BY user_id IS NOT NULL DESC, updated_at DESC
       LIMIT 1`,
      [email, phone, companyName]
    );
    const existingAgent = existingResult.rows[0] || null;
    let agent;

    if (existingAgent) {
      const updated = await db.query(
        `UPDATE agents
         SET full_name = $2,
             company_name = $3,
             phone = $4,
             whatsapp = $5,
             email = $6,
             districts_covered = $7::text[],
             specializations = $8::text[],
             bio = $9,
             profile_photo_url = COALESCE(NULLIF($10, ''), profile_photo_url),
             registration_status = 'registered',
             listing_limit = 2147483647,
             status = CASE WHEN status = 'approved' THEN status ELSE 'pending' END,
             agent_application_channel = COALESCE(NULLIF(agent_application_channel, ''), 'admin_invite'),
             verification_reason = CONCAT_WS(' ', NULLIF(verification_reason, ''), '[ADMIN_BROKER_INVITE] National ID and phone contact require manual staff review after first login; no OTP.'),
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          existingAgent.id,
          fullName,
          companyName,
          phone,
          whatsapp,
          email,
          districtsCovered,
          specializations,
          bio,
          profilePhotoUrl
        ]
      );
      agent = updated.rows[0];
    } else {
      const licenceNumber = `INVITE-${crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;
      const inserted = await db.query(
        `INSERT INTO agents (
           full_name, company_name, licence_number, registration_status, listing_limit,
           phone, whatsapp, email, districts_covered, specializations, profile_photo_url,
           bio, status, agent_application_channel, verification_reason
         ) VALUES (
           $1,$2,$3,'registered',2147483647,$4,$5,$6,$7::text[],$8::text[],NULLIF($9,''),$10,
           'pending','admin_invite','[ADMIN_BROKER_INVITE] National ID and phone contact require manual staff review after first login; no OTP.'
         )
         RETURNING *`,
        [
          fullName,
          companyName,
          licenceNumber,
          phone,
          whatsapp,
          email,
          districtsCovered,
          specializations,
          profilePhotoUrl,
          bio
        ]
      );
      agent = inserted.rows[0];
    }

    const accountProvisioning = await provisionApprovedBrokerAccount(agent, req, { pendingVerification: true });
    await writeAudit(existingAgent ? 'admin_broker_invitation_updated' : 'admin_broker_invitation_created', {
      agent_id: agent.id,
      company_name: companyName,
      email,
      phone_last_digits: phoneLastDigits(phone),
      districts_covered: districtsCovered,
      account_status: accountProvisioning.status,
      email_status: accountProvisioning.email_status
    }, adminActorId(req));

    return res.status(existingAgent ? 200 : 201).json({
      ok: true,
      data: {
        agent_id: agent.id,
        company_name: companyName,
        status: agent.status,
        registration_status: agent.registration_status,
        identity_verification_status: agent.identity_document_url ? 'uploaded' : 'pending',
        phone_verification_status: agent.contact_phone_verified_at ? 'verified' : 'pending',
        phone_review_mode: 'manual_staff_review',
        account_provisioning: accountProvisioning
      }
    });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ ok: false, error: 'An account already uses that email, phone, or broker identity' });
    }
    return next(error);
  }
});

router.post('/agents/direct-onboarding', async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const body = req.body || {};
    const fullName = cleanText(body.full_name || body.agent_name).slice(0, 160);
    const companyName = cleanText(body.company_name || fullName).slice(0, 160);
    const phone = normalizeCountryPhone(body.phone || body.whatsapp);
    const whatsapp = normalizeCountryPhone(body.whatsapp || body.phone);
    const email = normalizeEmail(body.email);
    const district = cleanText(body.district).slice(0, 120);
    const area = cleanText(body.area).slice(0, 160);
    const address = cleanText(body.address || body.location || area).slice(0, 300);
    const title = cleanText(body.title).slice(0, 240);
    const description = cleanText(body.description).slice(0, 5000);
    const propertyType = cleanText(body.property_type || 'house').slice(0, 100);
    const bedrooms = toNullableInt(body.bedrooms);
    const bathrooms = toNullableInt(body.bathrooms);
    const featureAgent = parseBooleanLike(body.feature_agent, false);
    const sourceConfirmed = parseBooleanLike(body.direct_submission_confirmed, false);
    const contactPermissionConfirmed = parseBooleanLike(body.contact_permission_confirmed, false);
    const mediaRightsConfirmed = parseBooleanLike(body.media_rights_confirmed, false);
    const priceMetadata = propertyPriceMetadata(body.price, {
      currency: body.price_currency || body.currency || 'UGX',
      fxAsOf: body.price_fx_as_of || undefined
    });
    const errors = [];

    if (!fullName) errors.push('Agent name is required');
    if (!phone || !isValidPhone(phone)) errors.push(`A valid ${ACTIVE_TENANT.countryName} agent phone is required`);
    if (email && !isValidEmail(email)) errors.push('Agent email is invalid');
    if (!district || !DISTRICTS.includes(district)) errors.push(`A valid ${IS_SOUTH_AFRICA ? 'South African province' : 'Uganda district'} is required`);
    if (!area) errors.push('Property area is required');
    if (!title) errors.push('Property title is required');
    if (!description) errors.push('Property description is required');
    if (!bedrooms || bedrooms < 1) errors.push('Bedroom count is required');
    if (!priceMetadata.price || priceMetadata.price < 10000) errors.push('A valid UGX or USD property price is required');
    if (!sourceConfirmed) errors.push('Confirm that the agent directly authorised the submission');
    if (!contactPermissionConfirmed) errors.push('Confirm permission to publish the agent contact route');
    if (!mediaRightsConfirmed) errors.push('Confirm rights to publish the supplied media');
    if (errors.length) {
      return res.status(400).json({ ok: false, error: 'Direct agent onboarding validation failed', details: errors });
    }

    const specializations = asArray(body.specializations)
      .map((value) => cleanText(value).slice(0, 120))
      .filter(Boolean)
      .slice(0, 12);
    const amenities = asArray(body.amenities)
      .map((value) => cleanText(value).slice(0, 120))
      .filter(Boolean)
      .slice(0, 30);
    const bio = cleanText(body.bio).slice(0, 1500)
      || `${fullName} handles residential sales and property opportunities in ${area} and surrounding areas.`;
    const evidenceFiles = asArray(body.source_evidence_files)
      .map((value) => cleanText(value).slice(0, 180))
      .filter(Boolean)
      .slice(0, 20);
    const verificationReason = directAgentProfileReason(body.verification_note);
    const licenceNumber = `DIRECT-${crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;
    const inquiryReference = buildListingReference();
    const actorId = adminActorId(req);

    await client.query('BEGIN');
    const existingAgent = await client.query(
      `SELECT id, user_id, registration_status, verification_reason
       FROM agents
       WHERE ($1::text <> '' AND length(regexp_replace($1, '\\D', '', 'g')) >= 9 AND (
              RIGHT(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 9) = RIGHT(regexp_replace($1, '\\D', '', 'g'), 9)
              OR RIGHT(regexp_replace(COALESCE(whatsapp, ''), '\\D', '', 'g'), 9) = RIGHT(regexp_replace($1, '\\D', '', 'g'), 9)
            ))
          OR ($2::text <> '' AND LOWER(COALESCE(email, '')) = LOWER($2))
          OR LOWER(COALESCE(company_name, '')) = LOWER($3)
       ORDER BY user_id IS NOT NULL DESC, updated_at DESC
       LIMIT 1`,
      [phone || '', email || '', companyName]
    );

    let agentId;
    if (existingAgent.rows[0]?.id) {
      const existing = existingAgent.rows[0];
      const updatedAgent = await client.query(
        `UPDATE agents
         SET full_name = $2,
             company_name = $3,
             phone = COALESCE(NULLIF($4, ''), phone),
             whatsapp = COALESCE(NULLIF($5, ''), whatsapp),
             email = COALESCE(NULLIF($6, ''), email),
             districts_covered = ARRAY[$7]::text[],
             specializations = $8::text[],
             bio = $9,
             status = 'approved',
             approved_at = COALESCE(approved_at, NOW()),
             featured_homepage = $10,
             featured_at = CASE WHEN $10::boolean THEN COALESCE(featured_at, NOW()) ELSE featured_at END,
             registration_status = CASE WHEN user_id IS NULL THEN 'not_registered' ELSE registration_status END,
             verification_reason = CASE WHEN user_id IS NULL THEN $11 ELSE verification_reason END,
             updated_at = NOW()
         WHERE id = $1
         RETURNING id`,
        [
          existing.id,
          fullName,
          companyName,
          phone,
          whatsapp,
          email,
          district,
          specializations,
          bio,
          featureAgent,
          verificationReason
        ]
      );
      agentId = updatedAgent.rows[0].id;
    } else {
      const insertedAgent = await client.query(
        `INSERT INTO agents (
           full_name, company_name, licence_number, phone, whatsapp, email,
           districts_covered, specializations, bio, status, approved_at,
           registration_status, listing_limit, featured_homepage, featured_at,
           verification_reason
         ) VALUES (
           $1,$2,$3,$4,$5,$6,ARRAY[$7]::text[],$8::text[],$9,
           'approved',NOW(),'not_registered',5,$10,
           CASE WHEN $10::boolean THEN NOW() ELSE NULL END,$11
         )
         RETURNING id`,
        [
          fullName,
          companyName,
          licenceNumber,
          phone,
          whatsapp,
          email || null,
          district,
          specializations,
          bio,
          featureAgent,
          verificationReason
        ]
      );
      agentId = insertedAgent.rows[0].id;
    }
    await hideFoundOnlineDuplicatesForPhones(client, [phone, whatsapp])
      .catch((error) => console.warn('[found-online-dedupe] direct-onboarding hide failed:', error?.message || error));

    const directEvidenceFields = {
      direct_agent_authorised: true,
      direct_agent_profile_claim_pending: true,
      direct_agent_identity_verification_status: 'pending',
      direct_agent_submission_channel: 'whatsapp',
      direct_agent_submission_confirmed: true,
      direct_agent_contact_permission_confirmed: true,
      media_rights_confirmed: true,
      image_rights_confirmed: true,
      consent_confirmed: true,
      source_platform: 'whatsapp',
      source_name: fullName,
      source_contact_phone: phone,
      source_evidence_files: evidenceFiles,
      source_evidence_reviewed_by: actorId,
      source_evidence_reviewed_at: new Date().toISOString(),
      price_currency: priceMetadata.price_currency,
      price_original_currency: priceMetadata.price_original_currency,
      price_original: priceMetadata.price_original,
      price_fx_rate_ugx: priceMetadata.price_fx_rate_ugx,
      price_fx_as_of: priceMetadata.price_fx_as_of,
      price_on_application: false,
      price_conversion_basis: priceMetadata.price_original_currency === 'USD'
        ? 'Original agent-supplied USD guide converted to canonical UGX for search and valuation.'
        : 'Original agent-supplied UGX price.',
      development_status_note: cleanText(body.development_status_note).slice(0, 500),
      lister_registration_status: 'not_registered',
      profile_claim_pending: true
    };
    const existingProperty = await client.query(
      `SELECT id, status, agent_id, source
       FROM properties
       WHERE LOWER(COALESCE(title, '')) = LOWER($2)
         AND LOWER(COALESCE(area, '')) = LOWER($3)
         AND COALESCE(price, 0) = $4
         AND COALESCE(status, '') <> 'deleted'
         AND (
           agent_id = $1
           OR (
             ($5::text <> '' AND regexp_replace(COALESCE(lister_phone, ''), '\\D', '', 'g') = regexp_replace($5, '\\D', '', 'g'))
             OR ($6::text <> '' AND LOWER(COALESCE(lister_email, '')) = LOWER($6))
           )
         )
       ORDER BY created_at DESC
       LIMIT 1`,
      [agentId, title, area, priceMetadata.price, phone || '', email || '']
    );

    let propertyId = existingProperty.rows[0]?.id || null;
    let propertyCreated = false;
    let propertyLinked = false;
    if (!propertyId) {
      const extraFields = {
        ...directEvidenceFields,
        video_urls: [],
        listing_media_pending: true,
      };
      const insertedProperty = await client.query(
        `INSERT INTO properties (
           listing_type, transaction_type, title, description, district, area, address,
           price, price_currency, price_original_currency, price_original, price_fx_rate_ugx, price_fx_as_of,
           price_period, price_on_application, bedrooms, bathrooms, property_type, amenities, extra_fields,
           lister_name, lister_phone, lister_email, lister_type, agent_id, source,
           listed_via, status, moderation_stage, moderation_notes, moderation_reason,
           inquiry_reference, new_until, verification_terms_accepted
         ) VALUES (
           'sale','sale',$1,$2,$3,$4,$5,
           $6,$7,$8,$9,$10,$11,'once',FALSE,$12,$13,$14,$15::jsonb,$16::jsonb,
           $17,$18,$19,'agent',$20,'direct_agent_whatsapp',
           'admin_direct_agent_onboarding','pending','in_review',
           'Direct agent submission created by King; media upload and final moderation pending.',
           'Direct submission evidence reviewed; identity verification and account claim remain pending.',
           $21,NOW() + INTERVAL '5 days',TRUE
         )
         RETURNING id`,
        [
          title,
          description,
          district,
          area,
          address,
          priceMetadata.price,
          priceMetadata.price_currency,
          priceMetadata.price_original_currency,
          priceMetadata.price_original,
          priceMetadata.price_fx_rate_ugx,
          priceMetadata.price_fx_as_of,
          bedrooms,
          bathrooms,
          propertyType,
          JSON.stringify(amenities),
          JSON.stringify(extraFields),
          fullName,
          phone,
          email || null,
          agentId,
          inquiryReference
        ]
      );
      propertyId = insertedProperty.rows[0].id;
      propertyCreated = true;
      await client.query(
        `INSERT INTO property_moderation_events (
           property_id, actor_id, action, status_from, status_to, reason, notes, delivery
         ) VALUES ($1,$2,'direct_agent_submission_created',NULL,'pending',$3,$4,$5::jsonb)`,
        [
          propertyId,
          actorId,
          'Agent authority, contact permission, and media rights confirmed by King.',
          'Property facts and source evidence saved. Identity verification and profile claim remain pending.',
          JSON.stringify({ agent_id: agentId, evidence_files: evidenceFiles })
        ]
      );
    } else {
      const matched = existingProperty.rows[0];
      propertyLinked = String(matched.agent_id || '') !== String(agentId)
        || matched.source !== 'direct_agent_whatsapp';
      await client.query(
        `UPDATE properties
         SET agent_id = $2,
             lister_name = $3,
             lister_phone = $4,
             lister_email = NULLIF($5, ''),
             lister_type = 'agent',
             source = 'direct_agent_whatsapp',
             listed_via = 'admin_direct_agent_onboarding',
             verification_terms_accepted = TRUE,
             extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $6::jsonb,
             moderation_notes = CASE
               WHEN COALESCE(moderation_notes, '') ILIKE '%Direct agent submission%'
                 THEN moderation_notes
               ELSE CONCAT_WS(' ', NULLIF(moderation_notes, ''), 'Direct agent authority, contact permission, and media rights confirmed by King.')
             END,
             moderation_reason = 'Direct submission evidence reviewed; identity verification and account claim remain pending.',
             updated_at = NOW()
         WHERE id = $1`,
        [
          propertyId,
          agentId,
          fullName,
          phone,
          email || '',
          JSON.stringify(directEvidenceFields)
        ]
      );
      if (propertyLinked) {
        await client.query(
          `INSERT INTO property_moderation_events (
             property_id, actor_id, action, status_from, status_to, reason, notes, delivery
           ) VALUES ($1,$2,'direct_agent_existing_listing_linked',$3,$3,$4,$5,$6::jsonb)`,
          [
            propertyId,
            actorId,
            matched.status || 'pending',
            'Existing matching listing linked to the directly authorised agent profile.',
            'The existing listing and media were preserved; direct-agent evidence and claim-pending disclosure were added.',
            JSON.stringify({ agent_id: agentId, evidence_files: evidenceFiles })
          ]
        );
      }
    }

    const propertyImageCount = await client.query(
      'SELECT COUNT(*)::int AS count FROM property_images WHERE property_id = $1',
      [propertyId]
    );
    await client.query('COMMIT');
    await writeAudit('admin_direct_agent_onboarding_saved', {
      agent_id: agentId,
      property_id: propertyId,
      property_created: propertyCreated,
      property_linked: propertyLinked,
      featured_homepage: featureAgent,
      evidence_file_count: evidenceFiles.length
    }, actorId);

    return res.status(propertyCreated ? 201 : 200).json({
      ok: true,
      data: {
        agent_id: agentId,
        property_id: propertyId,
        property_created: propertyCreated,
        property_linked: propertyLinked,
        existing_image_count: Number(propertyImageCount.rows[0]?.count || 0),
        profile_claim_pending: true,
        identity_verification_status: 'pending'
      }
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  } finally {
    client.release();
  }
});

// Send whatever an approved agent should have had and didn't: the welcome pack
// and, if they haven't paid, the payment link. Never sends anything twice.
router.post('/agents/:id/approval-follow-up', async (req, res, next) => {
  try {
    const data = await runAgentApprovalFollowUps({ agentId: req.params.id, req, wasApproved: true });
    if (data.follow_up === 'skipped_not_approved') return res.status(409).json({ ok: false, error: 'This agent is not approved yet.' });
    await writeAudit('admin_agent_approval_follow_up', { agent_id: req.params.id, welcome: Boolean(data.welcome && !data.welcome.skipped), fee_link: Boolean(data.fee_link?.sent) }, adminActorId(req));
    return res.json({ ok: true, data });
  } catch (error) {
    return next(error);
  }
});

router.post('/agents/:id/public-profile-approval', async (req, res, next) => {
  try {
    const body = req.body || {};
    const identityDocumentReviewed = parseBooleanLike(body.identity_document_reviewed, false);
    const contactPermissionConfirmed = parseBooleanLike(body.contact_permission_confirmed, false);
    const profileFactsConfirmed = parseBooleanLike(body.profile_facts_confirmed, false);

    if (!identityDocumentReviewed || !contactPermissionConfirmed || !profileFactsConfirmed) {
      return res.status(400).json({
        ok: false,
        error: 'Private ID review, contact permission, and public profile facts must all be confirmed'
      });
    }

    const existing = await db.query(
      `SELECT id, full_name, company_name, phone, whatsapp, identity_document_url, verification_reason, status,
              ${AGENT_HAS_ID_DOCUMENT_SQL} AS has_id_document
       FROM agents a
       WHERE id = $1
       LIMIT 1`,
      [req.params.id]
    );
    const agent = existing.rows[0] || null;
    if (!agent) {
      return res.status(404).json({ ok: false, error: 'Agent not found' });
    }
    if (!agent.has_id_document && !String(agent.identity_document_url || '').trim()) {
      return res.status(409).json({ ok: false, error: 'A private identity document must be stored before the public profile can be approved' });
    }
    if (!normalizeCountryPhone(agent.phone || agent.whatsapp)) {
      return res.status(409).json({ ok: false, error: 'A valid contact number must be stored before the public profile can be approved' });
    }

    const existingReason = String(agent.verification_reason || '').trim();
    const alreadyReviewed = existingReason.includes(REVIEWED_PRIVATE_ID_PROFILE_MARKER);
    const markers = [DIRECT_AGENT_PROFILE_MARKER, REVIEWED_PRIVATE_ID_PROFILE_MARKER]
      .filter((marker) => !existingReason.includes(marker));
    const reviewedReason = [
      existingReason,
      ...markers,
      alreadyReviewed ? '' : 'Staff reviewed the private identity evidence, public profile facts, and permission to publish the agent contact route. Listings remain separately moderated.'
    ].filter(Boolean).join(' ');

    const updated = await db.query(
      `UPDATE agents
       SET status = 'approved',
           approved_at = COALESCE(approved_at, NOW()),
           contact_phone_verified_at = COALESCE(contact_phone_verified_at, NOW()),
           verification_reason = $2,
           updated_at = NOW()
       WHERE id = $1
       RETURNING
         id,
         makaug_agent_number,
         full_name,
         company_name,
         phone,
         whatsapp,
         registration_status,
         approved_at,
         contact_phone_verified_at,
         featured_homepage,
         status,
         updated_at`,
      [req.params.id, reviewedReason]
    );

    await writeAudit('admin_agent_public_profile_approved', {
      agent_id: req.params.id,
      identity_document_reviewed: true,
      contact_permission_confirmed: true,
      profile_facts_confirmed: true,
      listing_status_unchanged: true
    }, adminActorId(req));

    // Approving here must do what every approval does: account access, the
    // welcome pack, and (if they haven't paid) the payment link.
    const followUp = await runAgentApprovalFollowUps({ agentId: req.params.id, req, wasApproved: agent.status === 'approved' })
      .catch((error) => ({ error: error.message || String(error) }));

    return res.json({
      ok: true,
      data: {
        ...updated.rows[0],
        private_identity_document_stored: true,
        listings_remain_separately_moderated: true,
        ...followUp
      }
    });
  } catch (error) {
    return next(error);
  }
});

/**
 * Move listings that came in under a person's own name onto an agent profile.
 *
 * WhatsApp intake asks "agent or new customer?" first, and an agent loaded as a
 * private owner produces listings with no agent profile behind them. Re-sending
 * the batch does not fix it — the listings are already there, so they come back
 * as duplicates. Until now the only repair was in the database. This is the
 * repair as an ordinary staff action: find or create the agent, carry the ID
 * that was already collected across, and move the listings.
 */
router.post('/agents/from-listings', async (req, res, next) => {
  const client = await db.getClient();
  try {
    const body = req.body || {};
    const propertyIds = asArray(body.property_ids || body.properties)
      .map((value) => cleanText(value))
      .filter(Boolean)
      .slice(0, 50);
    const requestedAgentId = cleanText(body.agent_id);
    const fullName = cleanText(body.full_name || body.agent_name).slice(0, 160);
    const companyName = cleanText(body.company_name).slice(0, 160);
    const phone = normalizeCountryPhone(body.phone || body.whatsapp);
    const bio = cleanText(body.bio).slice(0, 1500);
    const profilePhotoUrl = cleanText(body.profile_photo_url).slice(0, 5 * 1024 * 1024);
    const districts = asArray(body.districts_covered || body.districts)
      .flatMap((value) => String(value || '').split(','))
      .map((value) => cleanText(value))
      .filter((value) => DISTRICTS.includes(value))
      .slice(0, 20);

    if (!propertyIds.length) {
      return res.status(400).json({ ok: false, error: 'At least one property id is required' });
    }
    if (!requestedAgentId && !fullName) {
      return res.status(400).json({ ok: false, error: 'An agent name is required when no existing agent is chosen' });
    }
    if (profilePhotoUrl && !(/^data:image\//i.test(profilePhotoUrl) || /^https?:\/\//i.test(profilePhotoUrl))) {
      return res.status(400).json({ ok: false, error: 'Profile photo must be an image data URL or public HTTPS URL' });
    }

    await client.query('BEGIN');

    const propertyRows = await client.query(
      `SELECT id::text AS id, status, lister_type, lister_name, lister_phone,
              agent_id::text AS agent_id, id_document_url, id_document_name
         FROM properties
        WHERE id = ANY($1::uuid[])
        FOR UPDATE`,
      [propertyIds]
    );
    if (!propertyRows.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ ok: false, error: 'None of those properties were found' });
    }

    const listingPhone = phone
      || normalizeCountryPhone(propertyRows.rows.find((row) => row.lister_phone)?.lister_phone || '');
    const phoneDigits = String(listingPhone || '').replace(/\D/g, '');

    let agent = null;
    if (requestedAgentId) {
      const found = await client.query(
        `SELECT id::text AS id, full_name, company_name, phone, whatsapp, email, status,
                identity_document_url, profile_photo_url
           FROM agents WHERE id = $1 FOR UPDATE`,
        [requestedAgentId]
      );
      agent = found.rows[0] || null;
      if (!agent) {
        await client.query('ROLLBACK');
        return res.status(404).json({ ok: false, error: 'Agent not found' });
      }
    } else if (phoneDigits) {
      // The same number is stored every which way — "+256708020927", "0708020927",
      // and, after a typed separator survived, "/0708020927". Comparing whole
      // digit strings misses all but an exact match and quietly creates a second
      // profile for someone who already has one, so the national part is what is
      // compared.
      const phoneSuffix = phoneDigits.slice(-9);
      const found = await client.query(
        `SELECT id::text AS id, full_name, company_name, phone, whatsapp, email, status,
                identity_document_url, profile_photo_url
           FROM agents
          WHERE RIGHT(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 9) = $1
             OR RIGHT(regexp_replace(COALESCE(whatsapp, ''), '\\D', '', 'g'), 9) = $1
          ORDER BY status = 'approved' DESC, updated_at DESC
          LIMIT 1
          FOR UPDATE`,
        [phoneSuffix]
      );
      agent = found.rows[0] || null;
    }

    let created = false;
    if (!agent) {
      const licenceNumber = `STAFF-REASSIGN-${crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;
      const inserted = await client.query(
        `INSERT INTO agents (
           full_name, company_name, licence_number, registration_status, listing_limit,
           phone, whatsapp, districts_covered, specializations, bio, profile_photo_url,
           privacy_consent_accepted, data_retention_notice_accepted, status,
           agent_application_channel, verification_reason
         ) VALUES (
           $1,$2,$3,'not_registered',2147483647,$4,$4,$5::text[],'{}'::text[],
           NULLIF($6::text, ''), NULLIF($7::text, ''),
           FALSE, FALSE, 'pending', 'staff_listing_reassignment', $8
         ) RETURNING id::text AS id, full_name, company_name, phone, whatsapp, email, status,
                     identity_document_url, profile_photo_url`,
        [
          fullName,
          companyName || fullName,
          licenceNumber,
          listingPhone || null,
          districts,
          bio,
          profilePhotoUrl,
          '[STAFF_LISTING_REASSIGNMENT] Listings first taken as a private-owner submission were moved onto this agent profile by staff. Identity, phone and permission to publish still require manual verification before approval.'
        ]
      );
      agent = inserted.rows[0];
      created = true;
    } else {
      const refreshed = await client.query(
        `UPDATE agents
            SET full_name = COALESCE(NULLIF($2::text, ''), full_name),
                company_name = COALESCE(NULLIF($3::text, ''), company_name),
                bio = COALESCE(NULLIF($4::text, ''), bio),
                profile_photo_url = COALESCE(NULLIF($5::text, ''), profile_photo_url),
                districts_covered = CASE
                  WHEN COALESCE(array_length($6::text[], 1), 0) > 0 THEN $6::text[]
                  ELSE districts_covered END,
                phone = COALESCE(NULLIF($7::text, ''), phone),
                whatsapp = COALESCE(NULLIF($7::text, ''), whatsapp),
                updated_at = NOW()
          WHERE id = $1
          RETURNING id::text AS id, full_name, company_name, phone, whatsapp, email, status,
                    identity_document_url, profile_photo_url`,
        [agent.id, fullName, companyName, bio, profilePhotoUrl, districts, listingPhone || '']
      );
      if (refreshed.rows[0]) agent = refreshed.rows[0];
    }

    // The ID was collected once already, against the listing. Carrying it to the
    // agent is what lets staff run the normal public-profile approval instead of
    // asking the same person for the same document a second time.
    const listingIdDocument = propertyRows.rows.find((row) => row.id_document_url);
    let identityCarried = false;
    if (!agent.identity_document_url && listingIdDocument) {
      const withIdentity = await client.query(
        `UPDATE agents
            SET identity_document_url = $2,
                identity_document_name = COALESCE(NULLIF($3::text, ''), 'WhatsApp intake ID'),
                identity_document_uploaded_at = COALESCE(identity_document_uploaded_at, NOW()),
                verification_reason = CONCAT_WS(' ', NULLIF(verification_reason, ''), $4::text),
                updated_at = NOW()
          WHERE id = $1 AND COALESCE(identity_document_url, '') = ''
          RETURNING id::text AS id, full_name, company_name, phone, whatsapp, email, status,
                    identity_document_url, profile_photo_url`,
        [
          agent.id,
          listingIdDocument.id_document_url,
          listingIdDocument.id_document_name,
          '[STAFF_LISTING_REASSIGNMENT] Identity document carried over from the listing it was supplied with. Staff must still review it before the public profile is approved.'
        ]
      );
      if (withIdentity.rows[0]) {
        agent = withIdentity.rows[0];
        identityCarried = true;
      }
    }

    const moved = await client.query(
      `UPDATE properties
          SET agent_id = $2::uuid,
              lister_type = 'agent',
              lister_name = COALESCE(NULLIF($3::text, ''), lister_name),
              updated_at = NOW()
        WHERE id = ANY($1::uuid[])
        RETURNING id::text AS id, title, status`,
      [propertyRows.rows.map((row) => row.id), agent.id, agent.full_name]
    );

    const actorId = adminActorId(req);
    for (const row of moved.rows) {
      await client.query(
        `INSERT INTO property_moderation_events
           (property_id, actor_id, action, status_from, status_to, reason, notes)
         VALUES ($1,$2,'listing_reassigned_to_agent',$3,$3,$4,$5)`,
        [
          row.id,
          actorId,
          row.status,
          'Listing moved from a private-owner submission to an agent profile by staff.',
          `Agent ${agent.full_name} (${agent.id}); profile ${created ? 'created' : 'existing'}.`
        ]
      );
    }

    await client.query('COMMIT');

    await writeAudit('admin_listings_reassigned_to_agent', {
      agent_id: agent.id,
      agent_created: created,
      identity_carried_from_listing: identityCarried,
      property_ids: moved.rows.map((row) => row.id)
    }, actorId);

    return res.json({
      ok: true,
      data: {
        agent,
        agent_created: created,
        identity_carried_from_listing: identityCarried,
        properties_moved: moved.rows,
        public_profile_still_requires_approval: agent.status !== 'approved'
      }
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) { /* the transaction is already gone */ }
    // A phone number belongs to one agent. Hitting that is a real answer about
    // the data, not a server fault, so it should read like one.
    if (error?.code === '23505') {
      return res.status(409).json({
        ok: false,
        error: 'Another agent profile already holds that phone number. Choose that agent instead of creating a second profile for the same person.'
      });
    }
    return next(error);
  } finally {
    client.release();
  }
});

/**
 * An agent with no logo reads as an empty profile on a portal people are being
 * asked to trust. The WhatsApp intake now asks for one, and this is how staff
 * add or replace it for an agent who was onboarded before that, or whose logo
 * arrives by email afterwards.
 */
/**
 * The ID an agent promised to send later has to be able to arrive.
 *
 * "Approve public profile" refuses without a stored identity document, and
 * until now nothing in the dashboard could store one — so an agent who said
 * LATER on WhatsApp could be marked approved and still never appear on the
 * site, with no way forward at all. Staff can now attach the ID here when it
 * comes through by any route. It is stored privately and never published.
 */
// Listing pins that don't match the listing's own area: check (apply=false)
// or fix (apply=true). Returns counts and the listings involved.
// mode 'pin_unpinned': live listings with no pin get their area centre
// (dry run unless apply=true; never from a district-only or blank area).
// mode 'rollback_auto_pins' with batch: undo one such run.
// mode 'restore_place_ids': listings with no place id (an approval had blanked
// it) get the one their area and district name, so searches by place find them;
// 'rollback_place_ids' with batch undoes one such run. Dry run unless apply.
router.post('/maintenance/listing-coordinates', async (req, res, next) => {
  try {
    const apply = req.body?.apply === true;
    const mode = String(req.body?.mode || '').trim();
    if (mode === 'restore_place_ids' || mode === 'rollback_place_ids') {
      const service = require('../services/listingPlaceIdService');
      const batch = String(req.body?.batch || '').trim().slice(0, 80) || null;
      if (mode === 'rollback_place_ids' && !batch) {
        return res.status(400).json({ ok: false, error: 'batch is required to roll back place ids' });
      }
      const result = mode === 'restore_place_ids'
        ? await service.restoreListingPlaceIds(db, { apply, batch, limit: req.body?.limit, actor: adminActorId(req) })
        : await service.rollbackListingPlaceIds(db, { apply, batch });
      if (apply && (result.applied || result.reverted)) {
        require('./properties').clearPublicPropertiesCache(mode);
      }
      await writeAudit(mode === 'restore_place_ids' ? 'admin_listing_place_ids_restored' : 'admin_listing_place_ids_rollback', {
        apply,
        batch: result.batch,
        checked: result.checked ?? null,
        restorable: result.restorable ?? null,
        applied: result.applied ?? null,
        reverted: result.reverted ?? null
      }, adminActorId(req));
      return res.json({ ok: true, data: { mode, ...result } });
    }
    // Listings saved only under their district, given the place their title
    // names (services/listingPlaceFromTitleService.js). Those that would move
    // to another district are written only when their ids are in move_ids.
    if (mode === 'places_from_titles' || mode === 'rollback_places_from_titles') {
      const service = require('../services/listingPlaceFromTitleService');
      const batch = String(req.body?.batch || '').trim().slice(0, 80) || null;
      if (mode === 'rollback_places_from_titles' && !batch) {
        return res.status(400).json({ ok: false, error: 'batch is required to roll back places from titles' });
      }
      const result = mode === 'places_from_titles'
        ? await service.placesFromTitles(db, {
          apply,
          batch,
          limit: req.body?.limit,
          moveIds: (Array.isArray(req.body?.move_ids) ? req.body.move_ids : []).slice(0, 200),
          actor: adminActorId(req)
        })
        : await service.rollbackPlacesFromTitles(db, { apply, batch });
      if (apply && (result.applied || result.reverted)) {
        require('./properties').clearPublicPropertiesCache(mode);
      }
      await writeAudit(mode === 'places_from_titles' ? 'admin_listing_places_from_titles' : 'admin_listing_places_from_titles_rollback', {
        apply,
        batch: result.batch,
        checked: result.checked ?? null,
        placeable: result.placeable ?? null,
        moves: result.moves ?? null,
        pins: result.pins ?? null,
        applied: result.applied ?? null,
        reverted: result.reverted ?? null
      }, adminActorId(req));
      return res.json({ ok: true, data: { mode, ...result } });
    }
    if (mode === 'pin_unpinned' || mode === 'rollback_auto_pins') {
      const service = require('../services/listingCoordinateRepairService');
      const batch = String(req.body?.batch || '').trim().slice(0, 80) || null;
      if (mode === 'rollback_auto_pins' && !batch) {
        return res.status(400).json({ ok: false, error: 'batch is required to roll back auto-pins' });
      }
      const result = mode === 'pin_unpinned'
        ? await service.pinUnpinnedListings(db, { apply, actor: adminActorId(req), batch })
        : await service.rollbackAutoPinnedListings(db, { apply, batch });
      await writeAudit(mode === 'pin_unpinned' ? 'admin_listing_auto_pin' : 'admin_listing_auto_pin_rollback', {
        apply,
        batch: result.batch,
        checked: result.checked ?? null,
        pinnable: result.pinnable ?? null,
        applied: result.applied ?? null,
        reverted: result.reverted ?? null
      }, adminActorId(req));
      return res.json({ ok: true, data: { mode, ...result } });
    }
    const summary = await require('../services/listingCoordinateRepairService').repairListingCoordinates(db, {
      apply,
      actor: adminActorId(req)
    });
    await writeAudit('admin_listing_coordinates_repair', {
      apply,
      checked: summary.checked,
      relabel: summary.relabel,
      repin: summary.repin,
      review: summary.review,
      applied: summary.applied
    }, adminActorId(req));
    return res.json({ ok: true, data: { apply, ...summary } });
  } catch (error) {
    return next(error);
  }
});

// Listings whose location still needs a person to check it.
router.get('/maintenance/listing-coordinates/review', async (req, res, next) => {
  try {
    const rows = (await db.query(
      `SELECT id, title, area, district, latitude, longitude, status, extra_fields->'coords_fix' AS coords_fix
         FROM properties
        WHERE extra_fields->'coords_fix'->>'needs_review' = 'true'
          AND COALESCE(extra_fields->'coords_fix'->>'reviewed_ok', 'false') <> 'true'
        ORDER BY updated_at DESC
        LIMIT 500`
    )).rows;
    return res.json({ ok: true, data: rows });
  } catch (error) {
    return next(error);
  }
});

// A short-lived link to view an agent's ID photo (it is kept privately).
router.get('/agents/:id/identity-document', async (req, res, next) => {
  try {
    if (refuseNonKing(req, res)) return undefined;
    const row = (await db.query('SELECT id, full_name, identity_document_url FROM agents WHERE id = $1', [req.params.id])).rows[0];
    if (!row) return res.status(404).json({ ok: false, error: 'Agent not found' });
    const view = await agentIdentityStorage.viewableIdentityUrlAsync(row.identity_document_url, { expiresSeconds: 600 });
    await writeAudit('admin_agent_identity_viewed', { agent_id: row.id, storage: view.storage }, adminActorId(req));
    if (!view.available) return res.status(404).json({ ok: false, error: 'No ID photo on file for this agent' });
    return res.json({ ok: true, data: view });
  } catch (error) {
    return next(error);
  }
});

router.patch('/agents/:id/identity-document', async (req, res, next) => {
  try {
    if (refuseNonKing(req, res)) return undefined;
    const body = req.body || {};
    const documentUrl = cleanText(body.identity_document_url || body.document_url).slice(0, 8 * 1024 * 1024);
    const documentName = cleanText(body.identity_document_name || body.document_name).slice(0, 200);

    if (!documentUrl) {
      return res.status(400).json({ ok: false, error: 'An identity document is required' });
    }
    if (!(/^data:(image\/|application\/pdf)/i.test(documentUrl) || /^https?:\/\//i.test(documentUrl))) {
      return res.status(400).json({ ok: false, error: 'The identity document must be an image or PDF data URL, or an HTTPS URL' });
    }

    const storedDocumentUrl = await agentIdentityStorage.toPrivateIdentityRef(documentUrl, { keyPrefix: `agents/${req.params.id}/identity` });
    const updated = await db.query(
      `UPDATE agents
       SET identity_document_url = $2,
           identity_document_name = COALESCE(NULLIF($3::text, ''), 'Staff-supplied agent ID'),
           identity_document_uploaded_at = NOW(),
           verification_reason = CONCAT_WS(' ', NULLIF(verification_reason, ''), $4::text),
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, full_name, status, identity_document_name, identity_document_uploaded_at, updated_at`,
      [
        req.params.id,
        storedDocumentUrl,
        documentName,
        '[STAFF_SUPPLIED_AGENT_ID] Identity document attached by staff after the agent sent it separately. It still has to be reviewed before the public profile is approved.'
      ]
    );
    if (!updated.rows.length) {
      return res.status(404).json({ ok: false, error: 'Agent not found' });
    }

    await writeAudit('admin_agent_identity_document_attached', {
      agent_id: req.params.id,
      document_name: documentName || null
    }, adminActorId(req));
    await grantVerifiedTickIfComplete(db, req.params.id, { source: 'id_upload', actorId: adminActorId(req), writeAudit });

    // The document itself is deliberately never echoed back.
    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.patch('/agents/:id/profile-photo', async (req, res, next) => {
  try {
    const body = req.body || {};
    const clear = parseBooleanLike(body.clear, false);
    const profilePhotoUrl = clear ? '' : cleanText(body.profile_photo_url).slice(0, 5 * 1024 * 1024);

    if (!clear) {
      if (!profilePhotoUrl) {
        return res.status(400).json({ ok: false, error: 'A profile photo or logo is required' });
      }
      if (!(/^data:image\//i.test(profilePhotoUrl) || /^https?:\/\//i.test(profilePhotoUrl))) {
        return res.status(400).json({ ok: false, error: 'Profile photo must be an image data URL or public HTTPS URL' });
      }
    }

    const updated = await db.query(
      `UPDATE agents
       SET profile_photo_url = NULLIF($2::text, ''),
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, full_name, company_name, profile_photo_url, status, updated_at`,
      [req.params.id, profilePhotoUrl]
    );
    if (!updated.rows.length) {
      return res.status(404).json({ ok: false, error: 'Agent not found' });
    }

    await writeAudit('admin_agent_profile_photo_updated', {
      agent_id: req.params.id,
      cleared: clear,
      source: /^data:image\//i.test(profilePhotoUrl) ? 'upload' : 'url'
    }, adminActorId(req));

    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.patch('/agents/:id/featured', async (req, res, next) => {
  try {
    const featured = req.body.featured === true || String(req.body.featured || '').toLowerCase() === 'true';
    const updated = await db.query(
      `UPDATE agents
       SET
         featured_homepage = $2,
         featured_at = CASE WHEN $2::boolean THEN NOW() ELSE NULL END,
         updated_at = NOW()
       WHERE id = $1
       RETURNING id, full_name, company_name, featured_homepage, featured_at, updated_at`,
      [req.params.id, featured]
    );

    if (!updated.rows.length) {
      return res.status(404).json({ ok: false, error: 'Agent not found' });
    }

    await writeAudit('admin_agent_featured_updated', {
      agent_id: req.params.id,
      featured
    }, adminActorId(req));

    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    return next(error);
  }
});

/** Every payment recorded is announced to the team on WhatsApp — nobody records money quietly. */
// The team's "💰 Payment recorded" note lives with the billing code, so a
// payment confirmed from WhatsApp says exactly what one confirmed here does.
function notifyTeamOfPayment({ entry, agentName = '', actor = 'admin', periodEnd = null } = {}) {
  billingOps.notifyTeamOfPayment(db, { entry, agentName, actor, periodEnd });
}

function sendRevenueError(res, error, next) {
  if (error?.status) return res.status(error.status).json({ ok: false, error: error.message, details: error.details });
  return next(error);
}

// Remove an agent: off the admin list, their profile and listings off the site.
// Staff choose why (reason_code), and the rest follows from the reason
// (services/agentGoodbyeService.js). Listings are hidden, never deleted, and
// Restore puts them back. "They're leaving" also sets their WhatsApp back to an
// ordinary number, sends them the goodbye message and film, and has their
// personal details deleted 30 days later unless they are restored first
// (Arthur, 10 Nov 2026). The other reasons send nothing and delete nothing.
router.post('/agents/:id/remove', async (req, res, next) => {
  if (!/^[0-9a-f-]{36}$/i.test(String(req.params.id))) return res.status(400).json({ ok: false, error: 'Invalid agent id' });
  const note = cleanText(req.body?.reason || req.body?.note || '').slice(0, 300);
  // Older callers send only a typed reason: that is "Something else".
  const reason = agentGoodbye.removalReason(req.body?.reason_code) || (!req.body?.reason_code && note ? agentGoodbye.removalReason('other') : null);
  if (!reason) return res.status(400).json({ ok: false, error: 'Choose why this agent is being removed' });
  if (reason.needsNote && !note) return res.status(400).json({ ok: false, error: 'Say why this agent is being removed' });
  const reasonText = agentGoodbye.removedReasonText(reason, note);
  const actor = adminActorId(req);
  let goodbyePayload = null;
  try {
    // Made before anything changes: their first name and their properties' numbers.
    if (reason.goodbye) goodbyePayload = await agentGoodbye.buildGoodbyePayload(req.params.id);
  } catch (error) {
    if (error.status === 404) return res.status(404).json({ ok: false, error: 'Agent not found' });
    return next(error);
  }
  const client = await db.getClient();
  let agent;
  let listings = [];
  let offPlanDevelopments = [];
  let loginClosed = false;
  let removedAt = null;
  let personalDeleteAfter = null;
  try {
    await client.query('BEGIN');
    agent = (await client.query(
      `SELECT id, full_name, greeting_name, status, removed_at, phone, whatsapp, user_id, billing_suspended_at, billing_snapshot, makaug_agent_number
         FROM agents WHERE id = $1 FOR UPDATE`,
      [req.params.id]
    )).rows[0];
    if (!agent) { await client.query('ROLLBACK'); return res.status(404).json({ ok: false, error: 'Agent not found' }); }
    if (agent.removed_at) { await client.query('ROLLBACK'); return res.status(409).json({ ok: false, error: 'Already removed' }); }
    listings = (await client.query(
      `UPDATE properties p SET status = 'hidden', updated_at = NOW()
         FROM (SELECT id, status FROM properties
                WHERE (agent_id = $1::uuid OR COALESCE(extra_fields, '{}'::jsonb)->>'broker_agent_id' = $1::text)
                  AND status IN ('approved', 'pending') FOR UPDATE) old
        WHERE p.id = old.id
        RETURNING p.id, old.status AS previous_status`,
      [req.params.id]
    )).rows;
    offPlanDevelopments = (await client.query(
      `UPDATE off_plan_developments d SET status = 'archived', updated_at = NOW()
         FROM (SELECT id, status FROM off_plan_developments
                WHERE source_agent_id = $1::uuid
                  AND status IN ('published', 'pending_review', 'changes_requested') FOR UPDATE) old
        WHERE d.id = old.id
        RETURNING d.id, old.status AS previous_status`,
      [req.params.id]
    )).rows;
    let previousStatus = agent.status;
    let billingCleared = false;
    if (reason.goodbye && agent.billing_suspended_at) {
      // They were paused for an unpaid fee and are now leaving: the removal
      // takes over the paused listings, so a later payment cannot half-restore
      // a former agent and Restore brings everything back in one place.
      const paused = agent.billing_snapshot || {};
      for (const item of Array.isArray(paused.listings) ? paused.listings : []) {
        if (item?.id && !listings.some((l) => String(l.id) === String(item.id))) listings.push({ id: item.id, previous_status: item.previous_status });
      }
      for (const item of Array.isArray(paused.off_plan_developments) ? paused.off_plan_developments : []) {
        if (item?.id && !offPlanDevelopments.some((d) => String(d.id) === String(item.id))) offPlanDevelopments.push({ id: item.id, previous_status: item.previous_status });
      }
      if (['approved', 'pending'].includes(paused.previous_status)) previousStatus = paused.previous_status;
      billingCleared = true;
    }
    // Their details are kept for 30 days in case they come back, then deleted
    // by the former-agent check (services/agentGoodbyeService.js).
    if (reason.deletePersonal) personalDeleteAfter = new Date(Date.now() + agentGoodbye.detailKeepDays() * 86400000).toISOString();
    if (reason.closeLogin && agent.user_id) {
      loginClosed = (await client.query(
        `UPDATE users SET status = 'suspended', updated_at = NOW() WHERE id = $1 AND status = 'active' RETURNING id`,
        [agent.user_id]
      )).rows.length > 0;
    }
    const snapshot = {
      previous_status: previousStatus,
      listings,
      off_plan_developments: offPlanDevelopments,
      reason_code: reason.code,
      login_closed: loginClosed,
      personal_delete_after: personalDeleteAfter,
      billing_cleared: billingCleared,
      whatsapp_reset: Boolean(reason.closeLogin),
      goodbye: goodbyePayload,
      goodbye_version: reason.goodbye ? String(Date.now()) : null,
      goodbye_to: reason.goodbye ? String(agent.whatsapp || agent.phone || '').replace(/\D+/g, '') : null
    };
    removedAt = (await client.query(
      `UPDATE agents
          SET removed_at = NOW(), removed_reason = $2, removed_by = $3, status = 'suspended',
              removal_snapshot = $4::jsonb,
              billing_suspended_at = CASE WHEN $5::boolean THEN NULL ELSE billing_suspended_at END,
              billing_snapshot = CASE WHEN $5::boolean THEN NULL ELSE billing_snapshot END,
              updated_at = NOW()
        WHERE id = $1
        RETURNING removed_at`,
      [req.params.id, reasonText, actor, JSON.stringify(snapshot), billingCleared]
    )).rows[0]?.removed_at;
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    return next(error);
  } finally {
    client.release();
  }

  const result = {
    id: agent.id,
    full_name: agent.full_name,
    reason_code: reason.code,
    listings_hidden: listings.length,
    off_plan_hidden: offPlanDevelopments.length,
    login_closed: loginClosed,
    personal_delete_after: personalDeleteAfter
  };
  await writeAudit('admin_agent_removed', {
    agent_id: agent.id, reason: reasonText, reason_code: reason.code, listings_hidden: listings.length,
    off_plan_hidden: offPlanDevelopments.length,
    login_closed: loginClosed, personal_delete_after: personalDeleteAfter, goodbye: Boolean(reason.goodbye)
  }, actor);
  try {
    // Nothing still queued for them as an agent goes (24 Nov 2026: a Morning
    // Brief queued that afternoon went to an agent removed that evening).
    result.queued_messages_stopped = await agentGoodbye.cancelQueuedForFormerAgent(db, agent);
    if (reason.closeLogin) {
      const day = new Date().toISOString().slice(0, 10);
      result.whatsapp = await agentGoodbye.resetFormerAgentWhatsapp({ agent, note: `Former agent: removed ${day} (${reason.label}).` });
    }
    // Removed for not paying: a kind note with their payment link, so they
    // know, and paying brings everything back (Arthur, 24 Nov 2026). It waits
    // for them to write first when the 7-day rule says so.
    if (reason.code === 'not_paying') {
      setImmediate(() => {
        billingOps.sendRejoinMessage(db, { agentId: agent.id, actor })
          .catch((error) => console.warn('[agent-rejoin] removal note not sent:', error.message));
      });
      // 24 Nov 2026: two agents removed that afternoon had not written in a
      // week, so their notes waited for them, and King told Arthur and Ronald
      // they had been sent. Say which.
      const waits = await require('../services/whatsappWebBridgeService')
        .waitsForThem(String(agent.whatsapp || agent.phone || ''))
        .catch(() => false);
      result.rejoin_note = waits ? 'waiting_for_them' : 'sending';
    }
    if (reason.goodbye) {
      // In the background: the film is made first so the message can say it
      // follows; if the server has no room to make it now, the message goes
      // without that line and the former-agent check sends the film later.
      const number = String(agent.whatsapp || agent.phone || '').replace(/\D+/g, '');
      result.goodbye = number.length >= 9 ? { status: 'sending', to: `…${number.slice(-4)}` } : { status: 'no_whatsapp_number' };
      setImmediate(() => {
        agentGoodbye.deliverGoodbye(agent.id, { actorId: actor })
          .catch((error) => console.warn('[agent-goodbye] goodbye not delivered yet:', error.message));
      });
    }
  } catch (error) {
    // The removal is done; a failed message is reported, not rolled back.
    console.warn('[agent-goodbye] after-removal step failed:', error.message);
    result.after_error = error.message;
  }
  // Arthur and Ronald hear about every removal, whatever the reason.
  const by = await adminActorDisplayName(req).catch(() => '');
  setImmediate(() => {
    agentGoodbye.alertRemoval({
      agent: { ...agent, makaug_agent_number: goodbyePayload?.agent?.makaug_agent_number || agent.makaug_agent_number },
      reason,
      reasonText,
      by,
      listingsHidden: listings.length,
      loginClosed,
      goodbye: result.goodbye || null,
      rejoinNote: result.rejoin_note || false,
      personalDeleteAfter,
      baseUrl: agentWeeklyReports.siteUrl()
    }).catch((error) => console.warn('[agent-goodbye] removal notice not sent:', error.message));
  });
  result.team_notified = true;
  // Hide any Found Online duplicates for real removed platform agents (never test/not-interested rows).
  if (['not_paying', 'leaving', 'rules', 'duplicate', 'other'].includes(reason.code)
      && !/^(?:test|bug|said not interested)/i.test(String(reasonText || '').trim())) {
    const foHidden = await hideFoundOnlineDuplicatesForPhones(db, [agent.phone, agent.whatsapp])
      .catch((error) => {
        console.warn('[found-online-dedupe] after-removal hide failed:', error?.message || error);
        return null;
      });
    if (foHidden && (foHidden.hiddenProperties > 0 || foHidden.suspendedShortStays > 0)) {
      result.found_online_duplicates_hidden = foHidden.hiddenProperties;
      result.found_online_short_stays_suspended = foHidden.suspendedShortStays;
    }
  }
  // A staff removal request for this agent is now done.
  const closed = await agentRemovalRequests.approveForAgent(agent.id, { decidedBy: String(actor) });
  if (closed.length) result.removal_requests_closed = closed.length;
  return res.json({ ok: true, data: result });
});

// Staff can't remove agents (Arthur, 21 Nov 2026): they ask King, with a reason.
router.post('/agents/:id/removal-request', async (req, res, next) => {
  try {
    const out = await agentRemovalRequests.createRequest({
      agentId: req.params.id,
      reasonCode: req.body?.reason_code,
      note: req.body?.reason || req.body?.note,
      requestedBy: String(adminActorId(req)),
      requestedByName: await adminActorDisplayName(req).catch(() => adminActorName(req))
    });
    await writeAudit('agent_removal_requested', { agent_id: out.agent_id, request_id: out.id, reason_code: out.reason_code, note: out.note }, adminActorId(req));
    return res.json({ ok: true, data: out });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

// King only (not in the staff-shared list).
router.get('/agent-removal-requests', async (req, res, next) => {
  try {
    const list = await agentRemovalRequests.listRequests({ status: String(req.query.status || 'open') });
    return res.json({ ok: true, data: list, open: await agentRemovalRequests.countOpen() });
  } catch (error) { return next(error); }
});

router.post('/agent-removal-requests/:id/decline', async (req, res, next) => {
  try {
    const out = await agentRemovalRequests.decline(req.params.id, { decidedBy: String(adminActorId(req)), note: req.body?.note });
    await writeAudit('agent_removal_request_declined', { request_id: out.id, agent_id: out.agent_id, note: out.decision_note || '' }, adminActorId(req));
    return res.json({ ok: true, data: out });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

// What King shows before Remove: the reasons, what the chosen one does, and
// for "They're leaving" the exact goodbye message and a link to the film made
// from today's numbers. Nothing is changed or sent.
router.get('/agents/:id/remove-preview', async (req, res, next) => {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(String(req.params.id))) return res.status(400).json({ ok: false, error: 'Invalid agent id' });
    const reason = agentGoodbye.removalReason(req.query.reason_code);
    const reasons = agentGoodbye.REMOVAL_REASONS.map(({ code, label, does, needsNote }) => ({ code, label, does, needs_note: Boolean(needsNote) }));
    const agent = (await db.query('SELECT id, full_name, phone, whatsapp, removed_at FROM agents WHERE id = $1', [req.params.id])).rows[0];
    if (!agent) return res.status(404).json({ ok: false, error: 'Agent not found' });
    const data = { reasons, reason: reason ? reason.code : null, does: agentGoodbye.describeRemoval(reason) };
    if (reason?.goodbye) {
      const payload = await agentGoodbye.buildGoodbyePayload(agent.id);
      const number = String(agent.whatsapp || agent.phone || '').replace(/\D+/g, '');
      data.goodbye = {
        to: number ? `…${number.slice(-4)}` : '',
        message: agentGoodbye.buildGoodbyeMessage(payload),
        caption: agentGoodbye.buildGoodbyeCaption(payload),
        stats: payload.stats,
        film_url: agentReportVideos.isVideoRenderingAvailable()
          ? agentReportVideos.goodbyeVideoUrl(payload.agent, agentWeeklyReports.siteUrl(), `p${new Date().toISOString().slice(0, 10).replace(/\D/g, '')}`)
          : ''
      };
    }
    return res.json({ ok: true, data });
  } catch (error) {
    return next(error);
  }
});

// Staff test: the goodbye message and film, made from today's numbers, sent to
// a number of the staff member's choosing (their own). The agent gets nothing.
router.post('/agents/:id/goodbye-preview', async (req, res, next) => {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(String(req.params.id))) return res.status(400).json({ ok: false, error: 'Invalid agent id' });
    const previewTo = String(req.body?.preview_to || '').replace(/\D+/g, '');
    if (previewTo.length < 9) return res.status(400).json({ ok: false, error: 'Type the number to send the test to' });
    const payload = await agentGoodbye.buildGoodbyePayload(req.params.id);
    // Made in the background like the real one: the film first if the server
    // has room for it, then the message (with or without the film line).
    setImmediate(() => {
      agentGoodbye.sendGoodbyeNow({
        payload,
        to: previewTo,
        preview: true,
        version: `p${new Date().toISOString().slice(0, 10).replace(/\D/g, '')}`,
        source: agentReportWhatsappSource(),
        actorId: adminActorId(req),
        baseUrl: agentWeeklyReports.siteUrl(),
        queue: queueWhatsappWebBridgeMessage,
        videos: agentReportVideos
      }).catch((error) => console.warn('[agent-goodbye] test not sent:', error.message));
    });
    return res.json({ ok: true, data: { status: 'sending', to: `…${previewTo.slice(-4)}` } });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

// The goodbye film, made in the staff member's browser (Arthur, 10 Nov 2026:
// George and Kelham got the goodbye message but no film, because the server
// refuses to make films while its memory is high). King asks for the frames,
// makes the MP4 on the staff device and sends it back here; the server keeps
// it where the film link looks first and sends it to the agent once.
async function goodbyeFilmSubject(agentId) {
  const row = (await db.query('SELECT id, removed_at, removal_snapshot FROM agents WHERE id = $1', [agentId])).rows[0];
  if (!row) return null;
  const snap = row.removal_snapshot || {};
  if (row.removed_at && snap.goodbye && snap.goodbye.agent) {
    return {
      removed: true,
      payload: snap.goodbye,
      version: String(snap.goodbye_version || new Date(row.removed_at).getTime()),
      film_sent: Boolean(snap.goodbye_film_at),
      message_sent: Boolean(snap.goodbye_message_at)
    };
  }
  // Not removed: the staff preview, made from today's numbers.
  return {
    removed: false,
    payload: await agentGoodbye.buildGoodbyePayload(agentId),
    version: `p${new Date().toISOString().slice(0, 10).replace(/\D/g, '')}`,
    film_sent: false,
    message_sent: false
  };
}

router.get('/agents/:id/goodbye-film/frames', async (req, res, next) => {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(String(req.params.id))) return res.status(400).json({ ok: false, error: 'Invalid agent id' });
    const subject = await goodbyeFilmSubject(req.params.id);
    if (!subject) return res.status(404).json({ ok: false, error: 'Agent not found' });
    const frames = agentReportVideos.goodbyeFilmFrames(subject.payload);
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, data: { ...frames, removed: subject.removed, film_sent: subject.film_sent, first_name: subject.payload?.agent?.greeting_name || '' } });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

router.post('/agents/:id/goodbye-film', express.raw({ type: ['video/mp4', 'application/octet-stream'], limit: '12mb' }), async (req, res, next) => {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(String(req.params.id))) return res.status(400).json({ ok: false, error: 'Invalid agent id' });
    const bytes = Buffer.isBuffer(req.body) ? req.body : null;
    if (!bytes || bytes.length < 20 * 1024 || bytes.slice(4, 8).toString('latin1') !== 'ftyp') {
      return res.status(400).json({ ok: false, error: 'That is not an MP4 film' });
    }
    const subject = await goodbyeFilmSubject(req.params.id);
    if (!subject) return res.status(404).json({ ok: false, error: 'Agent not found' });
    if (!subject.removed) return res.status(409).json({ ok: false, error: 'This agent has not been removed, so there is no goodbye to send' });
    if (subject.film_sent) return res.json({ ok: true, data: { film: 'already_sent' } });
    await agentReportVideos.saveGoodbyeVideo(subject.payload, subject.version, bytes);
    // Made by hand, so it goes even if the automatic tries had given up.
    await db.query(`UPDATE agents SET removal_snapshot = removal_snapshot - 'goodbye_film_gave_up_at' WHERE id = $1`, [req.params.id]);
    const result = await agentGoodbye.deliverGoodbye(req.params.id, { actorId: adminActorId(req) });
    if (result.skipped) {
      // The 10-minute check is sending right now; it will find the film.
      return res.status(202).json({ ok: true, data: { film: 'saved', note: 'The film is saved and goes with the next check, within 10 minutes.' } });
    }
    return res.json({ ok: true, data: { film: result.film, message: result.message } });
  } catch (error) {
    if (error.type === 'entity.too.large') return res.status(413).json({ ok: false, error: 'The film is too large' });
    return next(error);
  }
});

/**
 * Two records for one agent: staff registered "Charles" through Agent 007 at
 * 15:30 on 26 Oct 2026 (no email, no login) and Charles signed himself up an
 * hour later (email, ID, login). His listings sat on the first record and his
 * dashboard was empty. Move every listing, booking and lead link onto the
 * record that has the login, then retire the duplicate. Nothing is sent.
 */
router.post('/agents/:id/merge-into', async (req, res, next) => {
  const client = await db.getClient();
  try {
    const sourceId = String(req.params.id || '');
    const targetId = String(req.body?.target_id || req.body?.targetId || '');
    if (!/^[0-9a-f-]{36}$/i.test(sourceId) || !/^[0-9a-f-]{36}$/i.test(targetId) || sourceId === targetId) {
      return res.status(400).json({ ok: false, error: 'Give a different target_id to merge this agent into' });
    }
    await client.query('BEGIN');
    const rows = (await client.query('SELECT id, full_name, phone, whatsapp, removed_at FROM agents WHERE id = ANY($1::uuid[]) FOR UPDATE', [[sourceId, targetId]])).rows;
    const source = rows.find((row) => row.id === sourceId);
    const target = rows.find((row) => row.id === targetId);
    if (!source || !target) { await client.query('ROLLBACK'); return res.status(404).json({ ok: false, error: 'Agent not found' }); }
    if (target.removed_at) { await client.query('ROLLBACK'); return res.status(409).json({ ok: false, error: 'The target agent was removed' }); }
    const moved = (await client.query(
      `UPDATE properties
          SET agent_id = $2::uuid,
              lister_name = COALESCE(NULLIF($3, ''), lister_name),
              extra_fields = CASE
                WHEN COALESCE(extra_fields, '{}'::jsonb) ? 'broker_agent_id'
                  THEN jsonb_set(extra_fields, '{broker_agent_id}', to_jsonb($2::text))
                ELSE extra_fields END
                || jsonb_build_object('merged_from_agent_id', $1::text),
              updated_at = NOW()
        WHERE agent_id = $1::uuid OR COALESCE(extra_fields, '{}'::jsonb)->>'broker_agent_id' = $1::text
        RETURNING id, status`,
      [sourceId, targetId, cleanText(target.full_name)]
    )).rows;
    const reason = `Merged into ${target.full_name} (${targetId}) — duplicate record`;
    await client.query(
      `UPDATE agents
          SET removed_at = NOW(), removed_reason = $2::text, removed_by = $3::text, status = 'suspended',
              removal_snapshot = $4::jsonb, updated_at = NOW()
        WHERE id = $1::uuid`,
      [sourceId, reason, adminActorId(req), JSON.stringify({ merged_into: targetId, listings_moved: moved.map((row) => row.id) })]
    );
    await client.query('COMMIT');
    await hideFoundOnlineDuplicatesForPhones(db, [source.phone, source.whatsapp, target.phone, target.whatsapp])
      .catch((error) => console.warn('[found-online-dedupe] after-merge hide failed:', error?.message || error));
    await writeAudit('admin_agent_merged', { source_agent_id: sourceId, target_agent_id: targetId, listings_moved: moved.length }, adminActorId(req));
    return res.json({ ok: true, data: { source_id: sourceId, target_id: targetId, listings_moved: moved.length, listings: moved } });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    return next(error);
  } finally {
    client.release();
  }
});

/**
 * Give an agent's login a temporary password chosen by staff, for agents with
 * no email to receive one. They are asked to change it after signing in.
 * Nothing is sent: staff pass the password on themselves.
 */
router.post('/agents/:id/temporary-password', async (req, res, next) => {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(String(req.params.id))) return res.status(400).json({ ok: false, error: 'Invalid agent id' });
    const password = cleanText(req.body?.password);
    if (password.length < 4 || password.length > 64) {
      return res.status(400).json({ ok: false, error: 'Temporary password must be 4 to 64 characters' });
    }
    const agent = (await db.query('SELECT id, user_id, full_name, phone, whatsapp, email, company_name, makaug_agent_number FROM agents WHERE id = $1', [req.params.id])).rows[0];
    if (!agent) return res.status(404).json({ ok: false, error: 'Agent not found' });
    const hash = await bcrypt.hash(password, 12);
    if (!agent.user_id) {
      // Agents registered on WhatsApp have no email, so provisionApprovedBrokerAccount
      // skipped them and they had no way to sign in (Katamba Bonny, 26 Oct 2026:
      // "How do I log in"). A phone-only broker login is enough: the sign-in form
      // takes a phone number, and the dashboard links the broker profile by phone.
      const phone = normalizeCountryPhone(agent.whatsapp || agent.phone) || cleanText(agent.whatsapp || agent.phone);
      if (!phone) return res.status(409).json({ ok: false, error: 'This agent has no phone number to sign in with' });
      const clash = (await db.query('SELECT id, role FROM users WHERE phone = $1 ORDER BY created_at ASC LIMIT 1', [phone])).rows[0];
      const { firstName, lastName } = splitBrokerName(agent.full_name);
      const profile = {
        audience: 'agent',
        account_kind: 'agent',
        broker_review_status: 'approved',
        broker_account_status: 'approved',
        broker_agent_id: agent.id,
        makaug_agent_number: agent.makaug_agent_number || '',
        broker_company: agent.company_name || '',
        agent_company: agent.company_name || '',
        approved_by_admin: true,
        broker_phone_verification_required: false,
        broker_account_provisioned_at: new Date().toISOString(),
        force_password_change: true,
        temporary_password_set_at: new Date().toISOString()
      };
      let userId;
      if (clash) {
        userId = clash.id;
        await db.query(
          `UPDATE users SET first_name = $2, last_name = $3, role = 'agent_broker', status = 'active', password_hash = $4,
                            phone_verified = TRUE, preferred_contact_channel = 'whatsapp',
                            profile_data = COALESCE(profile_data, '{}'::jsonb) || $5::jsonb, updated_at = NOW()
            WHERE id = $1`,
          [userId, firstName, lastName, hash, JSON.stringify(profile)]
        );
      } else {
        userId = (await db.query(
          `INSERT INTO users (first_name, last_name, phone, email, role, password_hash, phone_verified, status,
                              marketing_opt_in, weekly_tips_opt_in, preferred_contact_channel, preferred_language, profile_data)
           VALUES ($1, $2, $3, NULLIF($4, ''), 'agent_broker', $5, TRUE, 'active', TRUE, TRUE, 'whatsapp', 'en', $6::jsonb)
           RETURNING id`,
          [firstName, lastName, phone, normalizeEmail(agent.email) || '', hash, JSON.stringify(profile)]
        )).rows[0].id;
      }
      await db.query('UPDATE agents SET user_id = $2, approved_user_id = COALESCE(approved_user_id, $2), updated_at = NOW() WHERE id = $1', [agent.id, userId]);
      await writeAudit('admin_agent_login_created', { agent_id: agent.id, user_id: userId, phone_only: !agent.email }, adminActorId(req));
      return res.json({ ok: true, data: { agent_id: agent.id, user: { id: userId, phone, role: 'agent_broker', status: 'active' }, created: true, force_password_change: true } });
    }
    const updated = await db.query(
      `UPDATE users
          SET password_hash = $2,
              role = 'agent_broker',
              status = 'active',
              profile_data = COALESCE(profile_data, '{}'::jsonb)
                || jsonb_build_object('force_password_change', true, 'broker_agent_id', $3::text, 'temporary_password_set_at', NOW()::text),
              updated_at = NOW()
        WHERE id = $1
        RETURNING id, phone, email, role, status`,
      [agent.user_id, hash, agent.id]
    );
    if (!updated.rows.length) return res.status(404).json({ ok: false, error: 'Login account not found' });
    await writeAudit('admin_agent_temporary_password_set', { agent_id: agent.id, user_id: agent.user_id }, adminActorId(req));
    return res.json({ ok: true, data: { agent_id: agent.id, user: updated.rows[0], force_password_change: true } });
  } catch (error) {
    return next(error);
  }
});

/**
 * An agent's waiting adverts, settled now: what has become complete is saved
 * for review, what is already saved leaves the list, and what has waited more
 * than three days for a detail stops being raised. dry_run lists what is
 * waiting and what each one needs. Nothing is sent to anyone.
 */
router.post('/whatsapp/conversations/:phone/settle-waiting-adverts', async (req, res, next) => {
  try {
    const whatsapp = require('./whatsapp');
    const phone = String(req.params.phone || '').replace(/\D/g, '');
    if (phone.length < 9) return res.status(400).json({ ok: false, error: 'Invalid phone' });
    const dryRun = parseBooleanLike(req.body?.dry_run, true);
    // Everything waiting set aside, so the agent can send it again cleanly.
    const setAsideAll = parseBooleanLike(req.body?.set_aside_all, false);
    const result = await whatsapp.settleAgentWaitingAdvertsForPhone(phone, { dryRun, setAsideAll });
    if (!result.found) return res.status(404).json({ ok: false, error: 'No agent listing session for that number' });
    if (!dryRun) {
      await writeAudit('whatsapp_agent_waiting_adverts_settled', {
        phone_suffix: phone.slice(-3),
        saved: result.saved,
        already_saved: result.already_saved,
        retired: result.retired,
        ...(setAsideAll ? { set_aside: result.set_aside } : {})
      }, adminActorId(req)).catch(() => null);
    }
    return res.json({ ok: true, data: result });
  } catch (error) {
    return next(error);
  }
});

/**
 * Photos or videos from somebody's WhatsApp chat, put on one of their listings
 * (29 Dec 2026). Body: property_id, message_ids (the ids of the chat's photo
 * or video messages), mute (take the sound off the listing's videos after),
 * any_agent (the listing is another number's: a colleague forwarded them),
 * dry_run (default true: says what would be added). Nothing is sent to anyone.
 */
router.post('/whatsapp/conversations/:phone/add-media-to-listing', async (req, res, next) => {
  try {
    const whatsapp = require('./whatsapp');
    const phone = String(req.params.phone || '').replace(/\D/g, '');
    const propertyId = cleanText(req.body?.property_id);
    const messageIds = Array.isArray(req.body?.message_ids) ? req.body.message_ids.map((id) => cleanText(id)).filter(Boolean) : [];
    const dryRun = parseBooleanLike(req.body?.dry_run, true);
    const mute = parseBooleanLike(req.body?.mute, false);
    const result = await whatsapp.addChatMediaToListing({
      phone,
      propertyId,
      messageIds,
      anyAgent: parseBooleanLike(req.body?.any_agent, false),
      dryRun
    });
    if (!result.ok) return res.status(result.status || 400).json({ ok: false, error: result.error, ...(result.data ? { data: result.data } : {}) });
    const data = { ...result.data };
    if (!dryRun) {
      if (mute && Number(data.added?.videos || 0) > 0) {
        try {
          const muted = await require('../services/listingVideoMuteService').muteListingVideos(propertyId, { actorId: adminActorId(req) });
          data.muted = { muted: muted.muted, already_silent: muted.already_silent, failed: Array.isArray(muted.failed) ? muted.failed.length : 0, remaining: muted.remaining || 0 };
        } catch (error) {
          data.muted = { error: String(error?.message || error).slice(0, 160) };
        }
      }
      if (Number(data.added?.total || 0) > 0) {
        try { require('./properties').clearPublicPropertiesCache('admin_chat_media_added'); } catch (_) { /* best effort */ }
      }
      await writeAudit('admin_chat_media_added_to_listing', {
        phone_suffix: phone.slice(-3),
        property_id: propertyId,
        asked: messageIds.length,
        added: data.added || null,
        muted: data.muted || null
      }, adminActorId(req)).catch(() => null);
    }
    return res.json({ ok: true, data });
  } catch (error) {
    if (error?.message) error.message = String(error.message).replace(/\d{9,}/g, '…');
    return next(error);
  }
});

/**
 * Import the adverts a broker forwarded into a WhatsApp chat as listings for
 * staff review, under an approved agent. dry_run returns the groups so the
 * pairing of captions and photos can be checked first; `groups` lets staff
 * override that pairing by caption message id. Nothing is sent to anyone.
 */
router.post('/whatsapp/conversations/:phone/import-forwarded-adverts', async (req, res, next) => {
  try {
    const whatsapp = require('./whatsapp');
    const phone = String(req.params.phone || '').replace(/\D/g, '');
    if (phone.length < 9) return res.status(400).json({ ok: false, error: 'Invalid phone' });
    const dryRun = parseBooleanLike(req.body?.dry_run, false);
    const since = cleanText(req.body?.since) || null;
    const until = cleanText(req.body?.until) || null;
    const grouped = await whatsapp.groupForwardedAdverts(phone, { since, until });
    let groups = grouped.groups;
    if (Array.isArray(req.body?.groups) && req.body.groups.length) {
      // Captions and media kept apart: a captioned video is both, under one
      // message id, and one map lost the caption to the video (14 Dec 2026).
      const captionsById = new Map();
      const mediaById = new Map();
      groups.forEach((g) => { captionsById.set(g.caption_message_id, g); g.media.forEach((m) => mediaById.set(m.message_id, m)); });
      grouped.orphans.forEach((m) => mediaById.set(m.message_id, m));
      groups = req.body.groups.map((spec) => {
        const base = captionsById.get(spec.caption_message_id);
        const media = (spec.media_message_ids || []).map((id) => mediaById.get(id)).filter((m) => m && m.url);
        // What staff would answer if the assistant had asked — "Wakiso" for a
        // plot whose caption names Lutembe and no district. It goes under the
        // caption the way an agent's own reply does, so the same reading applies.
        const answer = cleanText(spec.answer || spec.district || '').slice(0, 120);
        if (!base || !base.caption) {
          // No caption message: the words written on the video, typed by staff
          // (caption_text), for those videos only.
          const typed = cleanText(spec.caption_text || '').slice(0, 1000);
          if (!typed || !media.length) return null;
          return { ...whatsapp.forwardedAdvertGroupFromText(typed, media), ...(answer ? { answer } : {}) };
        }
        return { ...base, media, ...(answer ? { answer } : {}) };
      }).filter(Boolean);
    }
    const summary = groups.map((g) => ({
      caption_message_id: g.caption_message_id, caption: g.caption.slice(0, 160), at: g.caption_at,
      listing_type: g.facts?.listingType, price: g.facts?.price, area: g.facts?.locationPatch?.area, district: g.facts?.locationPatch?.district,
      missing: g.missing, media: g.media.map((m) => ({ id: m.message_id, url: m.url, at: m.at }))
    }));
    if (dryRun) return res.json({ ok: true, data: { dry_run: true, groups: summary, orphans: grouped.orphans } });
    let agentId = cleanText(req.body?.agent_id);
    let agent = null;
    let agentCreated = false;
    if (/^[0-9a-f-]{36}$/i.test(agentId)) {
      agent = (await db.query('SELECT * FROM agents WHERE id = $1::uuid', [agentId])).rows[0] || null;
      if (!agent) return res.status(404).json({ ok: false, error: 'Agent not found' });
    } else {
      // No agent chosen: use the profile already on this number, or open one for the
      // sender when staff give a name. It starts pending; approval stays a staff call.
      const byPhone = await db.query(
        `SELECT * FROM agents
          WHERE RIGHT(REGEXP_REPLACE(COALESCE(whatsapp, ''), '[^0-9]', '', 'g'), 9) = $1
             OR RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g'), 9) = $1
          ORDER BY (status = 'approved') DESC, updated_at DESC LIMIT 1`,
        [phone.slice(-9)]
      );
      agent = byPhone.rows[0] || null;
      const wanted = req.body?.create_agent && typeof req.body.create_agent === 'object' ? req.body.create_agent : null;
      const fullName = cleanText(wanted?.full_name).slice(0, 160);
      if (!agent && fullName) {
        const licenceNumber = `WA-FORWARD-${crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;
        const inserted = await db.query(
          `INSERT INTO agents (
             full_name, company_name, licence_number, registration_status, listing_limit,
             phone, whatsapp, districts_covered, specializations,
             privacy_consent_accepted, data_retention_notice_accepted, status,
             agent_application_channel, verification_reason
           ) VALUES (
             $1, $2, $3, 'not_registered', 2147483647, $4, $4, '{}'::text[], '{}'::text[],
             FALSE, FALSE, 'pending', 'whatsapp_forwarded_adverts', $5
           ) RETURNING *`,
          [
            fullName,
            cleanText(wanted?.company_name).slice(0, 160) || fullName,
            licenceNumber,
            normalizeCountryPhone(phone) || `+${phone}`,
            '[WHATSAPP_FORWARDED_ADVERTS] Profile opened by staff so adverts this number forwarded on WhatsApp could be imported for review. Identity and permission to publish still need verification before approval.'
          ]
        );
        agent = inserted.rows[0];
        agentCreated = true;
      }
      if (!agent) return res.status(400).json({ ok: false, error: 'agent_id is required (or create_agent.full_name to open a profile for this number)' });
      agentId = agent.id;
    }
    const only = Array.isArray(req.body?.only_caption_message_ids) ? new Set(req.body.only_caption_message_ids) : null;
    const results = [];
    for (const g of groups) {
      if (only && !only.has(g.caption_message_id)) continue;
      try {
        const r = await whatsapp.importForwardedAdvert({ phone, agent, group: g, inboundMessageId: `${g.caption_message_id}:forward-import` });
        results.push({ caption_message_id: g.caption_message_id, caption: g.caption.slice(0, 80), ...r });
      } catch (error) {
        results.push({ caption_message_id: g.caption_message_id, caption: g.caption.slice(0, 80), error: error.message });
      }
    }
    await writeAudit('admin_whatsapp_forwarded_adverts_imported', { phone, agent_id: agentId, agent_created: agentCreated, created: results.filter((r) => r.property_id).length }, adminActorId(req));
    return res.json({ ok: true, data: { agent: { id: agentId, full_name: agent.full_name, status: agent.status, created: agentCreated }, results } });
  } catch (error) {
    return next(error);
  }
});

router.post('/agents/:id/restore', async (req, res, next) => {
  const client = await db.getClient();
  try {
    if (!/^[0-9a-f-]{36}$/i.test(String(req.params.id))) return res.status(400).json({ ok: false, error: 'Invalid agent id' });
    await client.query('BEGIN');
    // The same undo a removed agent's payment uses (services/agentGoodbyeService.js).
    const restored = await agentGoodbye.restoreRemovedAgent(client, req.params.id);
    if (!restored) { await client.query('ROLLBACK'); return res.status(404).json({ ok: false, error: 'No removed agent with that id' }); }
    const { agent, snapshot: snap, loginReopened, personalDeleted } = restored;
    await client.query('COMMIT');
    if (snap.whatsapp_reset || snap.login_closed) await agentGoodbye.unmarkFormerAgentWhatsapp({ agent }).catch(() => null);
    // What they sent while they were away goes to staff review, as when they
    // pay (4 Dec 2026: an agent removed for not paying sent shops in Nateete
    // and was told they would go for review "as soon as you rejoin"; brought
    // back from King, they would have stayed in his chat).
    const imported = await agentGoodbye.importAdvertsSentWhileAway(db, { agent, since: agent.removed_at })
      .catch((error) => ({ imported: 0, error: error.message || String(error) }));
    await writeAudit('admin_agent_restored', {
      agent_id: req.params.id,
      listings_restored: restored.listingsRestored || 0,
      off_plan_restored: restored.offPlanRestored || 0,
      login_reopened: loginReopened,
      details_to_ask_again: personalDeleted,
      adverts_imported: imported.imported || 0,
      adverts_not_saved: Array.isArray(imported.not_saved) ? imported.not_saved.length : 0
    }, adminActorId(req));
    if (imported.imported || (Array.isArray(imported.not_saved) && imported.not_saved.length) || imported.loose_media) {
      await require('../services/leadDeskService').sendToTeam(db, agentGoodbye.restoredAdvertsNote({ agent, imported }), 'agent_restored_adverts').catch(() => null);
    }
    return res.json({
      ok: true,
      data: {
        id: agent.id,
        full_name: agent.full_name,
        listings_restored: restored.listingsRestored || 0,
        off_plan_restored: restored.offPlanRestored || 0,
        login_reopened: loginReopened,
        details_to_ask_again: personalDeleted,
        adverts_imported: imported.imported || 0,
        property_ids: imported.property_ids || [],
        adverts_not_saved: imported.not_saved || [],
        loose_media: imported.loose_media || 0
      }
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    return next(error);
  } finally {
    client.release();
  }
});

// --- Sales & revenue ---------------------------------------------------------
// New agents on the free trial: who ends when, who has not paid, who is closed.
router.get('/revenue/agent-trials', async (req, res, next) => {
  try {
    const rows = await billingOps.listAgentTrials(db, { includeClosed: req.query.include_closed === 'true' });
    return res.json({ ok: true, data: { trial_days: revenue.agentTrialDays(), agents: rows } });
  } catch (error) {
    return next(error);
  }
});

router.get('/revenue/summary', async (req, res, next) => {
  try {
    const [summary, settings, claims, listers, links, awaiting, linkStats, reconciliation, payChase] = await Promise.all([
      revenue.revenueSummary(db),
      billingOps.getSettings(db, { fresh: true }),
      db.query(
        `SELECT c.*, a.full_name AS agent_name, p.title AS property_title,
                s.amount_ugx AS sms_amount_ugx, s.account_key AS sms_account_key, s.counterparty AS sms_counterparty, s.received_at AS sms_received_at
           FROM payment_claims c
           LEFT JOIN agents a ON a.id = c.agent_id
           LEFT JOIN properties p ON p.id = c.property_id
           LEFT JOIN money_sms_inbox s ON s.id = c.sms_id
          ORDER BY (c.status = 'pending') DESC, c.created_at DESC LIMIT 100`
      ),
      billingOps.listerBillingRows(db),
      payLinks.listPayLinks(db, { limit: 60 }).catch(() => []),
      // Who has been asked for money and gone quiet. Three days is the point
      // at which "they have not got round to it" becomes "nobody is chasing".
      payLinks.payLinksAwaitingPayment(db, { afterDays: 3, limit: 50 }).catch(() => []),
      payLinks.payLinkSendStats(db, { sinceDays: 30 }).catch(() => null),
      revenue.moneyReconciliation(db).catch(() => null),
      // The "Asked for money" card: one row per person, tiles/charts counted from those rows.
      require('../services/payChaseService').payChaseOverview(db).catch((error) => {
        logger.warn('Pay chase overview failed', { error: error.message });
        return null;
      })
    ]);
    const { revolut_webhook: revolutWebhook, ...publicSettings } = settings || {};
    // Everyone with money due, agents and private owners on one list: the same
    // list, in the same order and words, that Agent 007 option 7 reads out.
    const whoOwes = await require('../services/agent007ControlRoom')
      .whoOwes(db, { summary, listerRows: listers })
      .catch((error) => {
        logger.warn('Who still owes list failed for King', { error: error.message });
        return null;
      });
    return res.json({
      ok: true,
      data: {
        ...summary,
        settings: publicSettings,
        who_owes: whoOwes,
        pay_links: links,
        pay_links_awaiting: awaiting,
        pay_link_stats: linkStats,
        pay_chase: payChase,
        card_payments: {
          ...payLinks.cardSettings(settings),
          configured: revolutMerchant.isConfigured(),
          webhook_ready: Boolean(revolutWebhook?.signing_secret)
        },
        pay_to_line: billingOps.payToLine(settings),
        claims: claims.rows,
        listers,
        reconciliation,
        final_after_days: Number(settings.agent_fee?.final_after_days_overdue || 7)
      }
    });
  } catch (error) {
    return next(error);
  }
});

// --- Payment links (card via Revolut, or MoMo) -------------------------------
router.post('/revenue/pay-links', async (req, res, next) => {
  try {
    const actor = adminActorId(req);
    const created = await payLinks.createPayLink(db, req.body || {}, actor);
    let sent = null;
    if (req.body?.send === true || req.body?.send === 'true' || req.body?.send_to) {
      sent = await payLinks.sendPayLink(db, { code: created.link.code, to: req.body.send_to, actor });
    }
    return res.json({ ok: true, data: { ...created, card_text: payLinks.money(created.link.card_amount_minor, created.link.card_currency), sent } });
  } catch (error) {
    return next(error);
  }
});

router.get('/revenue/pay-links', async (req, res, next) => {
  try {
    return res.json({ ok: true, data: await payLinks.listPayLinks(db, { limit: req.query.limit }) });
  } catch (error) {
    return next(error);
  }
});

/**
 * The open loop, as a worklist.
 *
 * Links that went out and were never paid make no noise at all, so they were
 * invisible: nobody could answer "who have we asked for money and heard
 * nothing from". This is that list — oldest first, with the next step on each
 * one spelled out, plus the counts for the period.
 */
router.get('/revenue/pay-links/awaiting-payment', async (req, res, next) => {
  try {
    const [waiting, stats] = await Promise.all([
      payLinks.payLinksAwaitingPayment(db, { afterDays: req.query.after_days ?? 3, limit: req.query.limit }),
      payLinks.payLinkSendStats(db, { sinceDays: req.query.since_days ?? 30 })
    ]);
    return res.json({ ok: true, data: { stats, waiting, count: waiting.length } });
  } catch (error) {
    return next(error);
  }
});

router.post('/revenue/pay-links/:code/send', async (req, res, next) => {
  try {
    const actor = adminActorId(req);
    return res.json({ ok: true, data: await payLinks.sendPayLink(db, { code: req.params.code, to: req.body?.to, actor }) });
  } catch (error) {
    return next(error);
  }
});

router.post('/revenue/pay-links/:code/check', async (req, res, next) => {
  try {
    return res.json({ ok: true, data: await payLinks.refreshLink(db, req.params.code) });
  } catch (error) {
    return next(error);
  }
});

router.post('/revenue/pay-links/:code/cancel', async (req, res, next) => {
  try {
    return res.json({ ok: true, data: await payLinks.cancelPayLink(db, req.params.code, adminActorId(req)) });
  } catch (error) {
    return next(error);
  }
});

router.post('/revenue/card-payments/connect', async (req, res, next) => {
  try {
    return res.json({ ok: true, data: await payLinks.ensureRevolutWebhook(db) });
  } catch (error) {
    return next(error);
  }
});

router.get('/revenue/export.csv', async (req, res, next) => {
  try {
    const csv = await revenue.entriesCsv(db);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="makaug-revenue-${revenue.kampalaDate()}.csv"`);
    return res.send(csv);
  } catch (error) {
    return next(error);
  }
});

// Record a payment from an existing agent (monthly renewal).
router.post('/revenue/agents/:id/payment', async (req, res, next) => {
  try {
    const agent = (await db.query('SELECT id, full_name, phone, whatsapp, paid_until, fee_exempt FROM agents WHERE id = $1', [req.params.id])).rows[0];
    if (!agent) return res.status(404).json({ ok: false, error: 'Agent not found' });
    const result = await revenue.recordAgentPayment(db, { agent, payment: req.body || {}, actor: adminActorId(req) });
    // Paying brings a taken-down agent straight back, exactly as they were.
    // The receipt says so (6 Dec 2026); one who rejoined gets the welcome back.
    result.reinstatement = await billingOps.reinstateAgentAfterPayment(db, { agentId: agent.id, actor: adminActorId(req), notify: false }).catch((error) => ({ error: error.message }));
    if (!result.reinstatement?.rejoined) {
      result.receipt = await require('../services/paymentReceiptService').sendPaymentReceipt(db, {
        entryId: result.entry.id, backLive: Boolean(result.reinstatement?.reinstated), actor: adminActorId(req)
      });
    }
    notifyTeamOfPayment({ entry: result.entry, agentName: agent.full_name, actor: adminActorId(req), periodEnd: result.period_end });
    await writeAudit('revenue_agent_payment_recorded', { agent_id: agent.id, entry_id: result.entry.id, amount_ugx: result.entry.amount_ugx }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return sendRevenueError(res, error, next);
  }
});

// Any other money in or out (other income, withdrawals, expenses).
router.post('/revenue/entries', async (req, res, next) => {
  try {
    const entry = await revenue.recordEntry(db, req.body || {}, adminActorId(req));
    notifyTeamOfPayment({ entry, actor: adminActorId(req) });
    await writeAudit('revenue_entry_recorded', { entry_id: entry.id, direction: entry.direction, amount_ugx: entry.amount_ugx }, adminActorId(req));
    return res.json({ ok: true, data: entry });
  } catch (error) {
    return sendRevenueError(res, error, next);
  }
});

// A second person confirms the money is really in the account.
router.post('/revenue/entries/:id/verify', async (req, res, next) => {
  try {
    const actor = adminActorId(req);
    const entry = (await db.query('SELECT id, recorded_by, verified_status, voided_at FROM revenue_entries WHERE id = $1', [req.params.id])).rows[0];
    if (!entry) return res.status(404).json({ ok: false, error: 'Entry not found' });
    if (entry.voided_at) return res.status(409).json({ ok: false, error: 'This entry was voided' });
    const status = req.body?.status === 'disputed' ? 'disputed' : 'verified';
    const updated = (await db.query(
      `UPDATE revenue_entries SET verified_status = $2, verified_by = $3, verified_at = NOW(),
              verification_source = COALESCE($4, 'manual'), note = CASE WHEN $5::text IS NULL THEN note ELSE CONCAT_WS(' · ', note, $5::text) END
        WHERE id = $1 RETURNING *`,
      [req.params.id, status, actor, cleanText(req.body?.source || '') || null, cleanText(req.body?.note || '') || null]
    )).rows[0];
    await writeAudit('revenue_entry_verified', { entry_id: req.params.id, status, same_person_as_recorder: entry.recorded_by === actor }, actor);
    return res.json({ ok: true, data: { ...updated, same_person_as_recorder: entry.recorded_by === actor } });
  } catch (error) {
    return next(error);
  }
});

// Mistakes are voided with a reason, never deleted.
router.post('/revenue/entries/:id/void', async (req, res, next) => {
  try {
    const reason = cleanText(req.body?.reason || '').slice(0, 300);
    if (!reason) return res.status(400).json({ ok: false, error: 'Say why this entry is being voided' });
    const updated = (await db.query(
      `UPDATE revenue_entries SET voided_at = NOW(), void_reason = $2, voided_by = $3 WHERE id = $1 AND voided_at IS NULL RETURNING *`,
      [req.params.id, reason, adminActorId(req)]
    )).rows[0];
    if (!updated) return res.status(404).json({ ok: false, error: 'Entry not found or already voided' });
    if (updated.kind === 'agent_subscription' && updated.agent_id) {
      // Move the agent's paid-until date back to the latest payment that still stands.
      await db.query(
        `UPDATE agents SET paid_until = (
            SELECT MAX(period_end) FROM revenue_entries
             WHERE agent_id = $1 AND kind = 'agent_subscription' AND voided_at IS NULL), updated_at = NOW()
          WHERE id = $1`,
        [updated.agent_id]
      );
    }
    await writeAudit('revenue_entry_voided', { entry_id: req.params.id, reason }, adminActorId(req));
    return res.json({ ok: true, data: updated });
  } catch (error) {
    return next(error);
  }
});

// What the wallet / bank statement actually shows, compared with the ledger.
router.post('/revenue/balance-checks', async (req, res, next) => {
  try {
    const accountKey = cleanText(req.body?.account_key || '');
    const actual = Math.round(Number(String(req.body?.actual_balance ?? '').replace(/[^\d.-]/g, '')));
    if (!accountKey || !Number.isFinite(actual)) return res.status(400).json({ ok: false, error: 'Choose the account and enter the balance it shows' });
    const row = await revenue.recordBalanceCheck(db, {
      accountKey, actual, source: 'manual', note: cleanText(req.body?.note || '') || null,
      evidenceUrl: cleanText(req.body?.evidence_url || '') || null, actor: adminActorId(req)
    });
    await writeAudit('revenue_balance_checked', { account_key: accountKey, difference: row.difference }, adminActorId(req));
    return res.json({ ok: true, data: row });
  } catch (error) {
    return next(error);
  }
});

// Starting balance of an account, so the ledger can say what it should hold.
router.patch('/revenue/accounts/:key', async (req, res, next) => {
  try {
    const updated = (await db.query(
      `UPDATE money_accounts
          SET name = COALESCE(NULLIF($2, ''), name),
              number_hint = COALESCE(NULLIF($3, ''), number_hint),
              opening_balance = COALESCE($4::bigint, opening_balance),
              opening_date = COALESCE($5::date, opening_date)
        WHERE key = $1 RETURNING *`,
      [req.params.key, cleanText(req.body?.name || ''), cleanText(req.body?.number_hint || ''),
        req.body?.opening_balance != null && req.body.opening_balance !== '' ? Math.round(Number(String(req.body.opening_balance).replace(/[^\d.-]/g, ''))) : null,
        req.body?.opening_date || null]
    )).rows[0];
    if (!updated) return res.status(404).json({ ok: false, error: 'Account not found' });
    await writeAudit('revenue_account_updated', { key: req.params.key, opening_balance: updated.opening_balance }, adminActorId(req));
    return res.json({ ok: true, data: updated });
  } catch (error) {
    return next(error);
  }
});

// Billing settings: pay-to number and name, confirmers, fees, editable messages.
router.put('/revenue/settings/:key', async (req, res, next) => {
  try {
    await billingOps.setSetting(db, req.params.key, req.body?.value, adminActorId(req));
    await writeAudit('billing_setting_updated', { key: req.params.key }, adminActorId(req));
    return res.json({ ok: true, data: await billingOps.getSettings(db, { fresh: true }) });
  } catch (error) {
    return sendRevenueError(res, error, next);
  }
});

// What a removed agent has just sent, for their kind note: a plot, a property, or nothing.
function rejoinSentThing(value) {
  const thing = cleanText(value || '').toLowerCase();
  return ['plot', 'property'].includes(thing) ? thing : '';
}

// Preview any billing message before sending it.
router.get('/revenue/agents/:id/billing-message/:kind', async (req, res, next) => {
  try {
    const agent = (await db.query('SELECT id, full_name, greeting_name, paid_until, monthly_fee_ugx, removed_at, removed_reason, removal_snapshot FROM agents WHERE id = $1::uuid', [req.params.id])).rows[0];
    if (!agent) return res.status(404).json({ ok: false, error: 'Agent not found' });
    const settings = await billingOps.getSettings(db, { fresh: true });
    const payLink = ['pre_due', 'due_today', 'reminder', 'final_reminder', 'taken_down', 'rejoin'].includes(req.params.kind)
      ? (await payLinks.createPayLink(db, { purpose: 'agent_subscription', agent_id: agent.id }, 'billing').catch(() => ({}))).url || ''
      : '';
    const extra = req.params.kind === 'rejoin'
      ? { sentThing: rejoinSentThing(req.query?.sent_thing), left: agentGoodbye.removalCode(agent) === 'cancelled' }
      : {};
    return res.json({ ok: true, data: { text: billingOps.buildAgentBillingMessage(req.params.kind, { agent, settings, payLink, extra }), pay_to_set: Boolean(billingOps.payToLine(settings)) } });
  } catch (error) {
    return next(error);
  }
});

router.post('/revenue/agents/:id/billing-message', async (req, res, next) => {
  try {
    // A removed agent's kind note goes the way it goes at removal and when
    // they write (24 Nov 2026): an older one still waiting is replaced, the
    // day it went is kept so they are not sent it again when they reply, and
    // it can thank them for what they have just sent.
    if (cleanText(req.body?.kind) === 'rejoin') {
      const note = await billingOps.sendRejoinMessage(db, { agentId: req.params.id, sentThing: rejoinSentThing(req.body?.sent_thing), actor: adminActorId(req) });
      if (note?.skipped) {
        return res.status(409).json({
          ok: false,
          error: note.skipped === 'not_removed'
            ? 'This agent has not been removed, so there is nothing to rejoin'
            : 'This agent was not removed for not paying or for leaving, so is not invited back'
        });
      }
      await writeAudit('agent_billing_message_sent', { agent_id: req.params.id, kind: 'rejoin', status: note.status }, adminActorId(req));
      return res.json({ ok: true, data: note });
    }
    const result = await billingOps.sendAgentBillingMessage(db, { agentId: req.params.id, kind: cleanText(req.body?.kind), actor: adminActorId(req) });
    await writeAudit('agent_billing_message_sent', { agent_id: req.params.id, kind: result.kind, status: result.status }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return sendRevenueError(res, error, next);
  }
});

router.post('/revenue/agents/:id/take-down', async (req, res, next) => {
  try {
    const result = await billingOps.takeDownAgentForBilling(db, { agentId: req.params.id, actor: adminActorId(req) });
    await writeAudit('agent_billing_taken_down', { agent_id: req.params.id, listings_hidden: result.listings_hidden }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return sendRevenueError(res, error, next);
  }
});

// Put an agent back without a payment (e.g. paid in another way, or a mistake).
router.post('/revenue/agents/:id/reinstate', async (req, res, next) => {
  try {
    const reason = cleanText(req.body?.reason || '');
    if (!reason) return res.status(400).json({ ok: false, error: 'Say why they are being put back without a payment' });
    const result = await billingOps.reinstateAgentAfterPayment(db, { agentId: req.params.id, actor: adminActorId(req) });
    await writeAudit('agent_billing_reinstated_manually', { agent_id: req.params.id, reason }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return sendRevenueError(res, error, next);
  }
});

router.post('/revenue/listings/:id/billing-message', async (req, res, next) => {
  try {
    const result = await billingOps.sendListerBillingMessage(db, { propertyId: req.params.id, kind: cleanText(req.body?.kind), actor: adminActorId(req), textOverride: req.body?.text || '' });
    await writeAudit('lister_billing_message_sent', { property_id: req.params.id, kind: result.kind, status: result.status }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return sendRevenueError(res, error, next);
  }
});

router.get('/revenue/listings/:id/billing-message/:kind', async (req, res, next) => {
  try {
    const property = (await db.query(
      `SELECT id, title, lister_name, lister_phone, created_at, reviewed_at, lister_paid_until FROM properties WHERE id = $1::uuid`, [req.params.id])).rows[0];
    if (!property) return res.status(404).json({ ok: false, error: 'Listing not found' });
    const settings = await billingOps.getSettings(db, { fresh: true });
    const payLink = ['views', 'reminder', 'final_reminder', 'taken_down'].includes(req.params.kind)
      ? (await payLinks.createPayLink(db, { purpose: 'listing_fee', property_id: property.id }, 'billing').catch(() => ({}))).url || ''
      : '';
    return res.json({ ok: true, data: { text: await billingOps.buildListerMessage(db, req.params.kind, property, settings, payLink), stats: await billingOps.listingStats(db, property.id) } });
  } catch (error) {
    return next(error);
  }
});

router.post('/revenue/listings/:id/take-down', async (req, res, next) => {
  try {
    const result = await billingOps.takeDownListingForBilling(db, { propertyId: req.params.id, actor: adminActorId(req) });
    await writeAudit('lister_billing_taken_down', { property_id: req.params.id }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return sendRevenueError(res, error, next);
  }
});

router.post('/revenue/listings/:id/payment', async (req, res, next) => {
  try {
    const result = await billingOps.recordListingPayment(db, { propertyId: req.params.id, payment: req.body || {}, actor: adminActorId(req) });
    // The receipt, with the days it covers and the listing's link (6 Dec 2026).
    result.receipt = await require('../services/paymentReceiptService').sendPaymentReceipt(db, {
      entryId: result.entry.id, backLive: Boolean(result.back_live), actor: adminActorId(req)
    });
    notifyTeamOfPayment({ entry: result.entry, agentName: 'listing fee', actor: adminActorId(req), periodEnd: result.period_end });
    return res.json({ ok: true, data: result });
  } catch (error) {
    return sendRevenueError(res, error, next);
  }
});

// The payer's receipt for one recorded payment, for a payment recorded before
// receipts went out by themselves (6 Dec 2026). Once per payment: a second
// press says it was already sent.
router.post('/revenue/entries/:id/receipt', async (req, res, next) => {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(String(req.params.id || ''))) return res.status(400).json({ ok: false, error: 'Invalid payment id' });
    const receipt = await require('../services/paymentReceiptService').sendPaymentReceipt(db, { entryId: req.params.id, actor: adminActorId(req) });
    if (receipt.status === 'skipped' && receipt.reason === 'no_entry') return res.status(404).json({ ok: false, error: 'Payment not found' });
    await writeAudit('payment_receipt_sent', { entry_id: req.params.id, status: receipt.status, reason: receipt.reason || null }, adminActorId(req));
    return res.json({ ok: true, data: receipt });
  } catch (error) {
    return sendRevenueError(res, error, next);
  }
});

// Payment claims ("I have paid") — the third check is a person confirming.
router.post('/revenue/claims/:id/confirm', async (req, res, next) => {
  try {
    const result = await billingOps.confirmClaim(db, {
      claimId: req.params.id,
      actor: adminActorId(req),
      method: cleanText(req.body?.method || ''),
      accountKey: cleanText(req.body?.account_key || ''),
      amountUgx: req.body?.amount,
      amountOriginal: req.body?.amount_original,
      fxRate: req.body?.fx_rate_ugx,
      note: cleanText(req.body?.note || '')
    });
    // The receipt and the team note: the same as a confirm from WhatsApp.
    await billingOps.afterClaimConfirmed(db, { claimId: req.params.id, result, actor: adminActorId(req), audit: false });
    await writeAudit('payment_claim_confirmed', { claim_id: req.params.id, entry_id: result.entry?.id }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return sendRevenueError(res, error, next);
  }
});

router.post('/revenue/claims/:id/reject', async (req, res, next) => {
  try {
    const note = cleanText(req.body?.note || '');
    if (!note) return res.status(400).json({ ok: false, error: 'Say why the claim is rejected' });
    const claim = await billingOps.rejectClaim(db, { claimId: req.params.id, actor: adminActorId(req), note });
    await writeAudit('payment_claim_rejected', { claim_id: req.params.id, note }, adminActorId(req));
    return res.json({ ok: true, data: claim });
  } catch (error) {
    return sendRevenueError(res, error, next);
  }
});

// Weekly reconciliation: upload a statement (CSV) for an account.
router.post('/revenue/statements', async (req, res, next) => {
  try {
    const result = await revenue.importStatement(db, { accountKey: cleanText(req.body?.account_key || ''), csv: String(req.body?.csv || ''), actor: adminActorId(req) });
    await writeAudit('revenue_statement_imported', { account_key: req.body?.account_key, lines: result.lines_read, matched: result.matched }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return sendRevenueError(res, error, next);
  }
});

// Paste a money SMS by hand (when the forwarder app is not set up yet).
router.post('/revenue/sms', async (req, res, next) => {
  try {
    const result = await revenue.ingestMoneySms(db, { body: req.body?.body, sender: req.body?.sender || '', accountKey: req.body?.account_key || null, raw: { pasted_by: adminActorId(req) } });
    return res.json({ ok: true, data: result });
  } catch (error) {
    return sendRevenueError(res, error, next);
  }
});

// The name an agent is greeted by in every WhatsApp message ("Amos", not "Agaba").
/**
 * The public profile details staff can fill in for an agent: company, bio,
 * email, WhatsApp, districts and specialisations. Added 6 Nov 2026 for the
 * Vanta House developer contact, whose profile had "Independent agent", no
 * email and no bio after the Agent 007 sign-up. Blank fields are left alone.
 */
router.patch('/agents/:id/profile', async (req, res, next) => {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(String(req.params.id))) return res.status(400).json({ ok: false, error: 'Invalid agent id' });
    const body = req.body || {};
    const fullName = cleanText(body.full_name || '').slice(0, 160);
    const companyName = cleanText(body.company_name || '').slice(0, 160);
    const bio = cleanText(body.bio || '').slice(0, 1000);
    const email = normalizeEmail(body.email || '') || '';
    const whatsapp = body.whatsapp || body.phone ? normalizeUgPhone(body.whatsapp || body.phone) : '';
    if ((body.whatsapp || body.phone) && !whatsapp) return res.status(400).json({ ok: false, error: 'whatsapp is invalid' });
    if (body.email && !email) return res.status(400).json({ ok: false, error: 'email is invalid' });
    const list = (value) => (Array.isArray(value) ? value : String(value || '').split(',')).map((item) => cleanText(item).slice(0, 80)).filter(Boolean).slice(0, 20);
    const districts = list(body.districts_covered);
    const specializations = list(body.specializations);
    const nin = cleanText(body.nin || body.national_id_number || '').slice(0, 80);
    const existingRes = await db.query('SELECT a.full_name, COALESCE(to_jsonb(a)->\'social_links\', \'{}\'::jsonb) AS social_links FROM agents a WHERE id = $1::uuid LIMIT 1', [req.params.id]);
    if (!existingRes.rows[0]) return res.status(404).json({ ok: false, error: 'Agent not found' });
    const socialPatch = parseSocialLinksPatch(body, existingRes.rows[0].social_links || {});
    if (socialPatch.invalid.length) {
      return res.status(400).json({ ok: false, error: `Invalid social link URL for: ${socialPatch.invalid.join(', ')}` });
    }
    const updated = await db.query(
      `UPDATE agents
          SET full_name = COALESCE(NULLIF($2::text, ''), full_name),
              company_name = COALESCE(NULLIF($3::text, ''), company_name),
              bio = COALESCE(NULLIF($4::text, ''), bio),
              email = COALESCE(NULLIF($5::text, ''), email),
              whatsapp = COALESCE(NULLIF($6::text, ''), whatsapp),
              phone = COALESCE(NULLIF($6::text, ''), phone),
              districts_covered = CASE WHEN cardinality($7::text[]) > 0 THEN $7::text[] ELSE districts_covered END,
              specializations = CASE WHEN cardinality($8::text[]) > 0 THEN $8::text[] ELSE specializations END,
              nin = COALESCE(NULLIF($9::text, ''), nin),
              social_links = CASE WHEN $10::boolean THEN $11::jsonb ELSE social_links END,
              updated_at = NOW()
        WHERE id = $1::uuid
        RETURNING id, full_name, company_name, bio, email, whatsapp, phone, districts_covered, specializations, nin, COALESCE(to_jsonb(agents)->'social_links', '{}'::jsonb) AS social_links, status`,
      [req.params.id, fullName, companyName, bio, email, whatsapp, districts, specializations, nin, socialPatch.hasUpdate, JSON.stringify(socialPatch.links)]
    );
    if (!updated.rows[0]) return res.status(404).json({ ok: false, error: 'Agent not found' });
    if (fullName && fullName !== existingRes.rows[0].full_name) {
      await require('../services/agentNameOnListings').carryAgentNameToListings({ agentId: req.params.id, from: existingRes.rows[0].full_name, to: fullName });
      await require('../services/agentNameOnListings').carryAgentNameToGreeting({ agentId: req.params.id, from: existingRes.rows[0].full_name, to: fullName });
    }
    await writeAudit('admin_agent_profile_updated', { agent_id: req.params.id, fields: Object.keys(body).filter((key) => body[key] != null && body[key] !== '') }, adminActorId(req));
    return res.json({ ok: true, data: { ...updated.rows[0], ...mergeAgentSocialFields(updated.rows[0]) } });
  } catch (error) {
    return next(error);
  }
});

router.patch('/agents/:id/greeting-name', async (req, res, next) => {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(String(req.params.id))) return res.status(400).json({ ok: false, error: 'Invalid agent id' });
    const name = cleanText(req.body?.greeting_name || '').slice(0, 40) || null;
    const updated = await db.query(
      'UPDATE agents SET greeting_name = $2, updated_at = NOW() WHERE id = $1::uuid RETURNING id, full_name, greeting_name',
      [req.params.id, name]
    );
    if (!updated.rows[0]) return res.status(404).json({ ok: false, error: 'Agent not found' });
    setCachedGreetingName(req.params.id, name);
    await writeAudit('admin_agent_greeting_name_updated', { agent_id: req.params.id, greeting_name: name }, adminActorId(req));
    return res.json({ ok: true, data: { ...updated.rows[0], greets_as: agentGreetingName(updated.rows[0]) } });
  } catch (error) {
    return next(error);
  }
});

// Who did it, in words, for the audit log ("Arthur Seruga", or "admin key").
async function adminActorDisplayName(req) {
  if (req.adminAuth?.userId) {
    const user = (await db.query('SELECT first_name, last_name, email, phone FROM users WHERE id = $1', [req.adminAuth.userId]).catch(() => ({ rows: [] }))).rows[0];
    if (user) return moderationActorLabel(user);
  }
  return req.adminAuth?.type === 'api_key' ? 'admin key' : 'staff';
}

router.patch('/agents/:id/status', async (req, res, next) => {
  try {
    const status = String(req.body.status || '').trim().toLowerCase();
    const allowedStatuses = ['pending', 'approved', 'rejected', 'suspended'];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ ok: false, error: 'Invalid status value' });
    }

    // "Approve anyway" (King → Agents): the same approval as below, on purpose
    // while something is still missing (the ID, usually). Owner accounts only,
    // with a reason; recorded in the audit log once the approval has gone through.
    let approvalOverride = null;
    if (req.body.approval_override && typeof req.body.approval_override === 'object') {
      if (status !== 'approved') return res.status(400).json({ ok: false, error: 'Approve anyway only approves.' });
      const auth = req.adminAuth || {};
      if (!(auth.type === 'api_key' || ['admin', 'super_admin'].includes(String(auth.role || '').toLowerCase()))) {
        return res.status(403).json({ ok: false, error: 'Only the owner (King) account can approve anyway.' });
      }
      const reason = cleanText(req.body.approval_override.reason || '').slice(0, 500);
      if (reason.length < 3) return res.status(400).json({ ok: false, error: 'Say why you are approving before the details are complete.' });
      const current = (await db.query(
        `SELECT status, removed_at, COALESCE(btrim(nin), '') <> '' AS has_nin,
                ${AGENT_HAS_ID_DOCUMENT_SQL} AS has_id_document,
                COALESCE(phone, whatsapp, '') <> '' AS has_phone
           FROM agents a WHERE id = $1`, [req.params.id])).rows[0];
      if (!current) return res.status(404).json({ ok: false, error: 'Agent not found' });
      const missing = [];
      if (!current.has_nin) missing.push('nin');
      if (!current.has_id_document) missing.push('id_document');
      if (!current.has_phone) missing.push('phone');
      approvalOverride = { reason, missing, status_before: current.status };
    }

    // From 5 Oct 2026 a new agent is only approved once their first month is paid.
    let paymentResult = null;
    let beforeApproval = null;
    if (status === 'approved') {
      beforeApproval = (await db.query(
        `SELECT id, full_name, phone, whatsapp, status, fee_exempt, paid_until, approved_at, removed_at, welcome_sent_at
           FROM agents WHERE id = $1`,
        [req.params.id]
      )).rows[0];
      if (!beforeApproval) return res.status(404).json({ ok: false, error: 'Agent not found' });
      if (beforeApproval.removed_at) return res.status(409).json({ ok: false, error: 'This agent was removed. Restore them first.' });
      let feeOverride = req.body.fee_override && typeof req.body.fee_override === 'object' ? req.body.fee_override : null;
      // From 10 Nov 2026 a new agent is not put on an automatic free trial.
      // A staff member can still pass fee_override (free period, pay later, or
      // waive) with a reason. A free_period of 0 days is ignored so an old
      // caller cannot invent a trial.
      if (feeOverride && String(feeOverride.mode || '').trim().toLowerCase() === 'free_period') {
        const offeredDays = Math.round(Number(feeOverride.days));
        if (!Number.isFinite(offeredDays) || offeredDays < 1) feeOverride = null;
      }
      if (feeOverride && revenue.agentFeeRequired(beforeApproval)) {
        // Approve without a payment, on purpose: an offer, pay later, or waived.
        const mode = String(feeOverride.mode || '').trim().toLowerCase();
        const reason = String(feeOverride.reason || '').replace(/\s+/g, ' ').trim().slice(0, 300);
        if (!['free_period', 'pay_later', 'waive'].includes(mode)) {
          return res.status(400).json({ ok: false, error: 'fee_override.mode must be free_period, pay_later or waive' });
        }
        if (reason.length < 3) return res.status(400).json({ ok: false, error: 'Say why (the offer or reason) to approve without payment.' });
        let offerUntil = null;
        if (mode === 'free_period') {
          const days = Math.round(Number(feeOverride.days));
          if (!Number.isFinite(days) || days < 1 || days > 366) {
            return res.status(400).json({ ok: false, error: 'Free period must be between 1 and 366 days.' });
          }
          offerUntil = revenue.addDays(revenue.kampalaDate(), days - 1);
        }
        await db.query(
          `UPDATE agents
              SET fee_offer_mode = $2, fee_offer_reason = $3, fee_offer_until = $4::date,
                  fee_offer_by = $5, fee_offer_at = NOW(),
                  paid_until = CASE WHEN $2 = 'free_period' THEN GREATEST(COALESCE(paid_until, $4::date), $4::date) ELSE paid_until END,
                  fee_exempt = CASE WHEN $2 = 'waive' THEN true ELSE fee_exempt END,
                  fee_exempt_reason = CASE WHEN $2 = 'waive' THEN $3 ELSE fee_exempt_reason END,
                  updated_at = NOW()
            WHERE id = $1`,
          [req.params.id, mode, reason, offerUntil, adminActorId(req)]
        );
        await writeAudit('admin_agent_fee_override', { agent_id: req.params.id, mode, reason, offer_until: offerUntil }, adminActorId(req));
        paymentResult = null;
        req.feeOverrideApplied = { mode, reason, offer_until: offerUntil };
        // "Pay later" sends the pay link as part of approving.
        if (mode === 'pay_later') req.body.send_pay_link = true;
      } else if (revenue.agentFeeRequired(beforeApproval)) {
        const payment = req.body.payment && typeof req.body.payment === 'object' ? req.body.payment : null;
        if (!payment) {
          const { feeUgx } = revenue.feeConfig();
          return res.status(402).json({
            ok: false,
            error: 'payment_required',
            message: `Did they pay? New agents pay UGX ${feeUgx.toLocaleString('en-US')} a month. Record the payment (how it was paid, into which account, and the transaction ID) to approve.`,
            fee_ugx: feeUgx,
            methods: revenue.METHODS
          });
        }
        try {
          paymentResult = await revenue.recordAgentPayment(db, { agent: beforeApproval, payment, actor: adminActorId(req) });
        } catch (error) {
          if (error.status) return res.status(error.status).json({ ok: false, error: error.message, details: error.details });
          throw error;
        }
      }
    }

    const approvalActorId = req.adminAuth?.userId || req.staffAuth?.userId || req.userAuth?.id || null;
    const approvalActorName = adminActorName(req);
    const updated = await db.query(
      `UPDATE agents
       SET status = $2,
           approved_at = CASE WHEN $2 = 'approved' THEN COALESCE(approved_at, NOW()) ELSE approved_at END,
           approved_by = CASE WHEN $2 = 'approved' THEN COALESCE(approved_by, $3::uuid) ELSE approved_by END,
           approved_by_name = CASE WHEN $2 = 'approved' THEN COALESCE(approved_by_name, NULLIF($4, '')) ELSE approved_by_name END,
           paid_awaiting_approval_at = CASE WHEN $2 = 'approved' THEN NULL ELSE paid_awaiting_approval_at END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING
         id,
         makaug_agent_number,
         full_name,
         company_name,
         phone,
         whatsapp,
         email,
         licence_number,
         registration_status,
         districts_covered,
         specializations,
         nin,
         id_expiry_date,
         experience_years,
         identity_document_name,
         identity_document_url,
         identity_document_type,
         identity_document_uploaded_at,
         verification_reason,
         privacy_consent_accepted,
         privacy_consent_at,
         data_retention_notice_accepted,
         data_retention_notice_at,
         user_id,
         approved_at,
         contact_phone_verified_at,
         agent_application_channel,
         status,
         fee_exempt,
         paid_until,
         monthly_fee_ugx,
         pay_link_on_approval,
         registered_by_phone,
         approved_by,
         approved_by_name,
         updated_at`,
      [req.params.id, status, approvalActorId, approvalActorName]
    );

    if (!updated.rows.length) {
      return res.status(404).json({ ok: false, error: 'Agent not found' });
    }

    await writeAudit('admin_agent_status_updated', {
      agent_id: req.params.id,
      status,
      approved_by: approvalActorId,
      approved_by_name: approvalActorName
    }, adminActorId(req));
    if (status === 'approved') {
      await grantVerifiedTickIfComplete(db, req.params.id, { source: 'approval', actorId: adminActorId(req), writeAudit });
    }
    if (status === 'approved' || status === 'suspended') {
      await hideFoundOnlineDuplicatesForPhones(db, [updated.rows[0]?.phone, updated.rows[0]?.whatsapp])
        .catch((error) => console.warn('[found-online-dedupe] status-update hide failed:', error?.message || error));
    }
    if (approvalOverride) {
      const overrideActor = await adminActorDisplayName(req);
      await writeAudit('admin_agent_approved_anyway', {
        agent_id: req.params.id,
        by: overrideActor,
        reason: approvalOverride.reason,
        missing: approvalOverride.missing,
        status_before: approvalOverride.status_before,
        approved_at: new Date().toISOString()
      }, adminActorId(req));
    }

    let accountProvisioning = null;
    let welcome = null;
    if (status === 'approved') {
      accountProvisioning = await provisionApprovedBrokerAccount(updated.rows[0], req);
      // Approval sends the welcome (approved, the how-to-post film, then the
      // payment message) once per agent (resend_welcome: true to send it again).
      if (req.body.send_welcome !== false && (!beforeApproval?.welcome_sent_at || req.body.resend_welcome === true)) {
        // The payment message (when one is due) is the last of the welcome, never before it.
        const feeLinkDue = !paymentResult && !['free_period', 'waive'].includes(req.feeOverrideApplied?.mode);
        welcome = await queueAgentWelcomePack({
          agentId: req.params.id,
          actorId: adminActorId(req),
          feeLink: feeLinkDue ? { agent: updated.rows[0], force: req.body.send_pay_link === true } : null
        })
          .catch((error) => ({ error: error.message }));
        req.feeLinkAfterWelcome = feeLinkDue && !welcome?.error;
      } else {
        welcome = { skipped: beforeApproval?.welcome_sent_at ? 'already_sent' : 'not_requested' };
      }
    }
    // Approved before the fee starts: free listing, now and after the start date.
    if (status === 'approved' && !paymentResult && beforeApproval && !beforeApproval.fee_exempt
        && revenue.kampalaDate() < revenue.feeConfig().startDate) {
      await db.query(
        `UPDATE agents SET fee_exempt = true, fee_exempt_reason = 'Approved before the monthly fee started' WHERE id = $1`,
        [req.params.id]
      );
    }
    if (paymentResult) {
      paymentResult.reinstatement = await billingOps.reinstateAgentAfterPayment(db, { agentId: req.params.id, actor: adminActorId(req) }).catch((error) => ({ error: error.message }));
    }
    if (paymentResult) notifyTeamOfPayment({ entry: paymentResult.entry, agentName: updated.rows[0].full_name, actor: adminActorId(req), periodEnd: paymentResult.period_end });

    // The welcome pack and the fee have always been two separate errands, and
    // the second one was nobody's job: no pay link was ever sent by approving an
    // agent, so an agent could go live having never been asked for money. If the
    // employee who registered them said to send it, it goes now, and both they
    // and the owner are told — with the amount, and whether it has been paid.
    let feeLink = null;
    if (req.feeLinkAfterWelcome) {
      // What actually happened to the payment message, not what was meant to.
      feeLink = welcome?.fee_link
        ? { ...welcome.fee_link, ...(welcome.fee_link.sent ? { after_welcome: true } : {}) }
        : { sent: false, reason: revenue.agentFeeRequired(updated.rows[0]) ? 'employee_declined' : 'fee_not_due' };
    } else if (status === 'approved' && !paymentResult && req.feeOverrideApplied?.mode !== 'free_period' && req.feeOverrideApplied?.mode !== 'waive') {
      feeLink = await sendAgentFeeLinkOnApproval({
        agent: updated.rows[0],
        actor: adminActorId(req),
        force: req.body.send_pay_link === true
      }).catch((error) => ({ error: error.message || String(error) }));
    }

    return res.json({
      ok: true,
      data: {
        ...updated.rows[0],
        account_provisioning: accountProvisioning,
        payment: paymentResult,
        welcome,
        fee_link: feeLink,
        fee_override: req.feeOverrideApplied || null
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.patch('/agents/:id/registration-status', async (req, res, next) => {
  try {
    const registrationStatus = String(req.body.registration_status || '').trim().toLowerCase();
    const allowedStatuses = ['registered', 'not_registered'];

    if (!allowedStatuses.includes(registrationStatus)) {
      return res.status(400).json({ ok: false, error: 'Invalid registration_status value' });
    }

    const updated = await db.query(
      `UPDATE agents
       SET registration_status = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING id, full_name, company_name, registration_status, updated_at`,
      [req.params.id, registrationStatus]
    );

    if (!updated.rows.length) {
      return res.status(404).json({ ok: false, error: 'Agent not found' });
    }

    await writeAudit('admin_agent_registration_status_updated', {
      agent_id: req.params.id,
      registration_status: registrationStatus
    }, adminActorId(req));

    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.patch('/properties/:id/registration-status', async (req, res, next) => {
  try {
    const registrationStatus = String(req.body.registration_status || '').trim().toLowerCase();
    const allowedStatuses = ['registered', 'not_registered'];

    if (!allowedStatuses.includes(registrationStatus)) {
      return res.status(400).json({ ok: false, error: 'Invalid registration_status value' });
    }

    const updated = await db.query(
      `UPDATE properties
       SET
         extra_fields = COALESCE(extra_fields, '{}'::jsonb)
           || jsonb_build_object(
             'lister_registration_status', $2::text,
             'lister_registration_reviewed_at', NOW()::text
           ),
         updated_at = NOW()
       WHERE id = $1
       RETURNING id, title, extra_fields, updated_at`,
      [req.params.id, registrationStatus]
    );

    if (!updated.rows.length) {
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }

    await writeAudit('admin_property_lister_registration_status_updated', {
      property_id: req.params.id,
      registration_status: registrationStatus
    }, adminActorId(req));

    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.patch('/properties/:id/featured', async (req, res, next) => {
  try {
    const featured = req.body.featured === true || String(req.body.featured || '').toLowerCase() === 'true';
    const updated = await db.query(
      `UPDATE properties
       SET
         extra_fields = CASE
           WHEN $2::boolean THEN COALESCE(extra_fields, '{}'::jsonb)
             || jsonb_build_object(
               'featured', true,
               'featured_at', NOW()::text,
               'featured_by', $3::text
             )
           ELSE (COALESCE(extra_fields, '{}'::jsonb)
             || jsonb_build_object(
               'featured', false,
               'featured_removed_at', NOW()::text,
               'featured_removed_by', $3::text
             ))
         END,
         updated_at = NOW()
       WHERE id = $1
       RETURNING
         id,
         title,
         status,
         extra_fields,
         (COALESCE(extra_fields->>'featured', 'false') IN ('true', '1', 'yes')) AS featured,
         extra_fields->>'featured_at' AS featured_at,
         updated_at`,
      [req.params.id, featured, adminActorId(req)]
    );

    if (!updated.rows.length) {
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }

    await writeAudit('admin_property_featured_updated', {
      property_id: req.params.id,
      featured,
      by: adminActorName(req)
    }, adminActorId(req));

    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    return next(error);
  }
});

function normalizeReportStatus(value) {
  const status = cleanText(value).toLowerCase();
  return ['open', 'in_review', 'resolved', 'dismissed'].includes(status) ? status : '';
}

function extractLinkedPropertyIdFromReference(reference = '') {
  const match = String(reference || '').match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return match ? match[0] : null;
}

function normalizeReportRow(row = {}) {
  const linkedPropertyId = row.linked_property_id || extractLinkedPropertyIdFromReference(row.property_reference);
  return {
    ...row,
    request_type: row.request_type || 'report',
    request_source: row.request_source || '',
    structured_fields: row.structured_fields && typeof row.structured_fields === 'object' ? row.structured_fields : {},
    linked_property_id: linkedPropertyId,
    resolution_note: row.resolution_note || '',
    actioned_by: row.actioned_by || '',
    actioned_at: row.actioned_at || null
  };
}

async function listReportRows({ status = '', search = '', limit = 20, offset = 0 } = {}) {
  const filters = [];
  const values = [];

  if (status) {
    values.push(status);
    filters.push(`r.status = $${values.length}`);
  }
  if (search) {
    values.push(`%${search}%`);
    filters.push(`(
      r.property_reference ILIKE $${values.length}
      OR r.reason ILIKE $${values.length}
      OR COALESCE(r.details, '') ILIKE $${values.length}
      OR COALESCE(r.reporter_contact, '') ILIKE $${values.length}
    )`);
  }

  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const countResult = await db.query(`SELECT COUNT(*)::int AS total FROM report_listings r ${where}`, values);
  const total = countResult.rows[0]?.total || 0;
  const listValues = [...values, limit, offset];

  try {
    const rows = await db.query(
      `SELECT
        r.id,
        r.property_reference,
        r.reason,
        r.details,
        r.reporter_contact,
        r.status,
        r.request_type,
        r.request_source,
        r.structured_fields,
        r.linked_property_id,
        r.resolution_note,
        r.actioned_by,
        r.actioned_at,
        r.created_at,
        r.updated_at,
        p.title AS linked_property_title,
        p.status AS linked_property_status
      FROM report_listings r
      LEFT JOIN properties p ON p.id = r.linked_property_id
      ${where}
      ORDER BY r.created_at DESC
      LIMIT $${values.length + 1}
      OFFSET $${values.length + 2}`,
      listValues
    );
    return { total, rows: rows.rows.map(normalizeReportRow) };
  } catch (error) {
    if (error?.code !== '42703') throw error;
    const rows = await db.query(
      `SELECT
        r.id,
        r.property_reference,
        r.reason,
        r.details,
        r.reporter_contact,
        r.status,
        r.created_at,
        r.updated_at
      FROM report_listings r
      ${where}
      ORDER BY r.created_at DESC
      LIMIT $${values.length + 1}
      OFFSET $${values.length + 2}`,
      listValues
    );
    return { total, rows: rows.rows.map(normalizeReportRow) };
  }
}

async function hidePropertyForReport({ propertyId, reportId, note, actorId }) {
  const id = cleanText(propertyId);
  if (!id) return null;
  return hideReportedProperty({
    query: (sql, params) => db.query(sql, params),
    propertyId: id,
    reportId,
    note,
    actorId
  });
}

async function notifyReporterOfReportOutcome(row = {}, status = '', note = '') {
  const reporter = cleanText(row.reporter_contact);
  if (!reporter || !isValidEmail(reporter)) {
    await logNotification(db, {
      recipientEmail: null,
      recipientPhone: reporter && isValidPhone(reporter) ? reporter : null,
      channel: 'in_app',
      type: 'listing_report_outcome',
      status: 'logged',
      payloadSummary: {
        report_id: row.id,
        status,
        reporter_contact: reporter || null
      }
    });
    return { sent: false, reason: 'no_reporter_email' };
  }

  const delivery = await sendSupportEmail({
    to: reporter,
    subject: `makaug listing request updated: ${status}`,
    text: [
      'Your makaug listing request has been reviewed.',
      '',
      `Report ID: ${row.id}`,
      `Status: ${status}`,
      `Listing: ${row.property_reference || '-'}`,
      note ? `Moderator note: ${note}` : '',
      '',
      'Thank you for helping keep makaug accurate and safe.'
    ].filter(Boolean).join('\n')
  });
  const deliveryStatus = notificationStatusFromDelivery(delivery);
  await Promise.allSettled([
    logEmailEvent(db, {
      eventType: 'listing_report_outcome',
      recipientEmail: reporter,
      recipientRole: 'reporter',
      templateKey: 'listing_report_outcome',
      subject: `makaug listing request updated: ${status}`,
      status: deliveryStatus,
      failureReason: delivery?.error || delivery?.reason || null,
      sentAt: delivery?.sent ? new Date() : null
    }),
    logNotification(db, {
      recipientEmail: reporter,
      channel: 'email',
      type: 'listing_report_outcome',
      status: deliveryStatus,
      payloadSummary: {
        report_id: row.id,
        status
      }
    })
  ]);
  return delivery;
}

async function updateReportStatusWithAction(req, { actorId = 'admin_api_key', auditAction = 'admin_report_status_updated' } = {}) {
  const status = normalizeReportStatus(req.body.status);
  const resolutionNote = cleanText(req.body.resolution_note || req.body.note || req.body.moderator_note);
  const hideListing = parseBooleanLike(req.body.hide_listing || req.body.remove_listing || req.body.unpublish_listing, false);

  if (!status) {
    const error = new Error('Invalid status value');
    error.status = 400;
    throw error;
  }
  if (!resolutionNote) {
    const error = new Error('Moderator note is required');
    error.status = 400;
    throw error;
  }

  const existing = await db.query(
    `SELECT * FROM report_listings WHERE id = $1`,
    [req.params.id]
  );
  if (!existing.rows.length) {
    const error = new Error('Report not found');
    error.status = 404;
    throw error;
  }
  const current = normalizeReportRow(existing.rows[0]);
  const requestedPropertyId = cleanText(req.body.property_id || req.body.linked_property_id);
  const propertyId = extractLinkedPropertyIdFromReference(requestedPropertyId) || current.linked_property_id;

  let updated;
  try {
    updated = await db.query(
      `UPDATE report_listings
       SET
         status = $2,
         resolution_note = $3,
         actioned_by = $4,
         actioned_at = NOW(),
         linked_property_id = COALESCE(linked_property_id, $5),
         details = CONCAT(COALESCE(details, ''), CASE WHEN COALESCE(details, '') = '' THEN '' ELSE E'\n\n' END, 'Moderator note: ', $3::text),
         updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [req.params.id, status, resolutionNote, actorId, propertyId || null]
    );
  } catch (error) {
    if (error?.code !== '42703') throw error;
    updated = await db.query(
      `UPDATE report_listings
       SET
         status = $2,
         details = CONCAT(COALESCE(details, ''), CASE WHEN COALESCE(details, '') = '' THEN '' ELSE E'\n\n' END, 'Moderator note: ', $3::text),
         updated_at = NOW()
       WHERE id = $1
       RETURNING id, property_reference, reason, details, reporter_contact, status, created_at, updated_at`,
      [req.params.id, status, resolutionNote]
    );
  }

  const hiddenProperty = hideListing ? await hidePropertyForReport({
    propertyId,
    reportId: req.params.id,
    note: resolutionNote,
    actorId
  }) : null;

  const row = normalizeReportRow(updated.rows[0] || {});
  await Promise.allSettled([
    writeAudit(auditAction, {
      report_id: req.params.id,
      status,
      resolution_note: resolutionNote,
      hide_listing: hideListing,
      hidden_property_id: hiddenProperty?.id || null
    }, actorId),
    notifyReporterOfReportOutcome(row, status, resolutionNote)
  ]);

  return { row, hiddenProperty };
}

router.get('/reports', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const status = normalizeReportStatus(req.query.status);
    const search = String(req.query.search || '').trim().toLowerCase();
    const { total, rows } = await listReportRows({ status, search, limit, offset });

    return res.json({
      ok: true,
      data: rows,
      pagination: toPagination(total, page, limit)
    });
  } catch (error) {
    return next(error);
  }
});

router.patch('/reports/:id/status', async (req, res, next) => {
  try {
    const result = await updateReportStatusWithAction(req, {
      actorId: adminActorId(req),
      auditAction: 'admin_report_status_updated'
    });
    return res.json({ ok: true, data: result.row, hidden_property: result.hiddenProperty || null });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ ok: false, error: error.message });
    }
    return next(error);
  }
});

router.get('/whatsapp/insights', async (req, res, next) => {
  try {
    const [
      msgCounts,
      activeUsers,
      optIn,
      queueCounts,
      topIntents,
      transcriptionCounts,
      bridgeStatus
    ] = await Promise.all([
      db.query(
        `SELECT
          COUNT(*) FILTER (WHERE direction = 'inbound')::int AS inbound,
          COUNT(*) FILTER (WHERE direction = 'outbound')::int AS outbound,
          COUNT(*)::int AS total
         FROM whatsapp_messages`
      ),
      db.query(
        `SELECT
          COUNT(DISTINCT user_phone)::int AS active_7d
         FROM whatsapp_messages
         WHERE created_at >= NOW() - INTERVAL '7 days'`
      ),
      db.query(
        `SELECT
          COUNT(*) FILTER (WHERE marketing_opt_in = TRUE)::int AS opted_in,
          COUNT(*) FILTER (WHERE marketing_opt_in = FALSE)::int AS opted_out
         FROM whatsapp_user_profiles`
      ),
      db.query(
        `SELECT
          COUNT(*) FILTER (WHERE status IN ('pending','retry'))::int AS pending,
          COUNT(*) FILTER (WHERE status = 'sent')::int AS sent,
          COUNT(*) FILTER (WHERE status = 'failed')::int AS failed
         FROM outbound_message_queue
         WHERE channel = 'whatsapp'`
      ),
      db.query(
        `SELECT detected_intent, COUNT(*)::int AS total
         FROM whatsapp_intent_logs
         WHERE created_at >= NOW() - INTERVAL '14 days'
         GROUP BY detected_intent
         ORDER BY total DESC
         LIMIT 10`
      ),
      db.query(
        `SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS last_7d
         FROM transcriptions`
      ),
      getWhatsappWebBridgeStatus()
    ]);

    const readiness = evaluateHostedWhatsappBridgeReadiness(bridgeStatus?.clients || [], {
      freshSeconds: Number(process.env.WHATSAPP_WEB_BRIDGE_FRESH_SECONDS || 180) || 180
    });

    return res.json({
      ok: true,
      data: {
        messages: msgCounts.rows[0],
        activeUsers: activeUsers.rows[0],
        optIn: optIn.rows[0],
        queue: queueCounts.rows[0],
        topIntents: topIntents.rows,
        transcriptions: transcriptionCounts.rows[0],
        webBridge: {
          ...bridgeStatus,
          readiness
        }
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/whatsapp/conversations', async (req, res, next) => {
  try {
    const result = await listWhatsappConversations(req.query);
    return res.json({
      ok: true,
      data: result.conversations,
      summary: result.summary,
      pagination: result.pagination
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/whatsapp/conversations/:phone', async (req, res, next) => {
  try {
    const detail = await loadWhatsappConversationDetail(req.params.phone);
    if (!detail) {
      return res.status(404).json({ ok: false, error: 'Conversation not found' });
    }
    return res.json({ ok: true, data: detail });
  } catch (error) {
    return next(error);
  }
});

router.patch('/whatsapp/conversations/:phone', async (req, res, next) => {
  try {
    const patch = {};
    if (Object.prototype.hasOwnProperty.call(req.body, 'status')) patch.status = normalizeConversationStatus(req.body.status);
    if (Object.prototype.hasOwnProperty.call(req.body, 'category')) patch.category = normalizeConversationCategory(req.body.category);
    if (Object.prototype.hasOwnProperty.call(req.body, 'priority')) patch.priority = normalizeConversationPriority(req.body.priority);
    if (Object.prototype.hasOwnProperty.call(req.body, 'assigned_to')) patch.assigned_to = String(req.body.assigned_to || '').trim();
    if (Object.prototype.hasOwnProperty.call(req.body, 'ai_mode')) patch.ai_mode = normalizeConversationAiMode(req.body.ai_mode);
    if (Object.prototype.hasOwnProperty.call(req.body, 'last_summary')) patch.last_summary = String(req.body.last_summary || '').trim();
    if (Object.prototype.hasOwnProperty.call(req.body, 'admin_notes')) patch.admin_notes = String(req.body.admin_notes || '').trim();
    if (Object.prototype.hasOwnProperty.call(req.body, 'tags')) patch.tags = Array.isArray(req.body.tags) ? req.body.tags : [];

    const updated = await updateWhatsappConversationControl(
      req.params.phone,
      patch,
      adminActorId(req)
    );

    await writeAudit('admin_whatsapp_conversation_updated', {
      phone: normalizeConversationPhone(req.params.phone),
      patch
    }, adminActorId(req));

    return res.json({ ok: true, data: updated });
  } catch (error) {
    return next(error);
  }
});

// The file that came with a WhatsApp message: our own copy, or WhatsApp's while
// it still has one (services/chatFileService.js). King only, because a photo
// in a chat can be somebody's ID; each opening is written to the audit log.
router.get('/whatsapp/messages/:id/file', async (req, res, next) => {
  try {
    if (!isKingRequest(req)) return res.status(403).json({ ok: false, error: 'Only King (Arthur and Sharon) can open the files in a chat.', king_only: true });
    const message = (await db.query(
      `SELECT id::text AS id, wa_message_id, user_phone, direction, message_type, payload, created_at
         FROM whatsapp_messages WHERE id::text = $1 AND direction = 'inbound' LIMIT 1`,
      [cleanText(req.params.id)]
    )).rows[0];
    if (!message) return res.status(404).json({ ok: false, error: 'Message not found' });
    const chatFiles = require('../services/chatFileService');
    const opened = await chatFiles.openForMessage(db, message);
    if (!opened) return res.status(410).json({ ok: false, gone: true, error: chatFiles.GONE_MESSAGE });
    await writeAudit('admin_whatsapp_file_opened', { message_id: message.id, kind: opened.kind, phone_suffix: String(message.user_phone || '').slice(-3) }, adminActorId(req));
    return await chatFiles.sendFile(res, opened, { message, mp3: cleanText(req.query.sound) === 'mp3' });
  } catch (error) {
    if (res.headersSent) return res.destroy();
    return next(error);
  }
});

/**
 * The stored copies of an agent's photos and videos, found again and written
 * down beside their messages (chatFileService.findStoredCopies). Body: since,
 * until. They can then be opened in the chat, and put on a listing with
 * add-media-to-listing. Nothing is sent to anyone.
 */
router.post('/whatsapp/conversations/:phone/find-stored-files', async (req, res, next) => {
  try {
    const phone = String(req.params.phone || '').replace(/\D/g, '');
    const result = await require('../services/chatFileService').findStoredCopies(db, { phone, since: cleanText(req.body?.since), until: cleanText(req.body?.until) || null });
    if (!result.ok) return res.status(400).json({ ok: false, error: result.error });
    await writeAudit('admin_whatsapp_stored_files_found', { phone_suffix: phone.slice(-3), messages: result.messages, found: result.found }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return next(error);
  }
});

// Photos or videos held in an Agent 007 chat waiting for a caption, once a
// person has dealt with them by hand. Left in the session they join whatever
// property that person sends next (John Yan's two headshots, 7 Nov 2026, would
// have gone onto his next listing). Clears the held media and any retries;
// the chat, its step and its caption are left alone.
// With clear_drafts, the descriptions still waiting go too (8 Dec 2026: an
// agent's one plot, already live, had left three "not saved yet" drafts that
// she would have been reminded of).
router.post('/whatsapp/conversations/:phone/clear-held-media', async (req, res, next) => {
  try {
    const phone = normalizeConversationPhone(req.params.phone);
    if (!phone) return res.status(400).json({ ok: false, error: 'Invalid phone' });
    const clearDrafts = parseBooleanLike(req.body?.clear_drafts, false);
    const before = await db.query(
      `SELECT current_step,
              COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(session_data->'pending_property_media') = 'array' THEN session_data->'pending_property_media' END), 0) AS held,
              COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(session_data->'media_retry_queue') = 'array' THEN session_data->'media_retry_queue' END), 0) AS retries,
              COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(session_data->'employee_unassigned_media') = 'array' THEN session_data->'employee_unassigned_media' END), 0) AS loose,
              (CASE WHEN COALESCE(session_data->>'pending_property_caption', '') <> '' THEN 1 ELSE 0 END)
                + COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(session_data->'pending_property_queue') = 'array' THEN session_data->'pending_property_queue' END), 0) AS drafts
         FROM whatsapp_sessions WHERE phone = $1`,
      [phone]
    );
    if (!before.rows[0]) return res.status(404).json({ ok: false, error: 'No WhatsApp session for that number' });
    await db.query(
      `UPDATE whatsapp_sessions
          SET session_data = COALESCE(session_data, '{}'::jsonb)
                - 'pending_property_media' - 'pending_property_media_message_id'
                - 'pending_property_media_stored_at' - 'pending_media_from_burst' - 'media_retry_queue'
                - 'employee_unassigned_media' - 'employee_unassigned_notice_sent'
                - (CASE WHEN $2::boolean THEN ARRAY['pending_property_caption', 'pending_caption_sender_ms', 'pending_caption_media_too_large',
                     'pending_property_queue', 'pending_orphan_sender_ms', 'employee_incomplete_notice'] ELSE ARRAY[]::text[] END)
        WHERE phone = $1`,
      [phone, clearDrafts]
    );
    const cleared = {
      held_media: Number(before.rows[0].held || 0),
      loose_media: Number(before.rows[0].loose || 0),
      retries: Number(before.rows[0].retries || 0),
      drafts: clearDrafts ? Number(before.rows[0].drafts || 0) : 0,
      step: before.rows[0].current_step
    };
    await writeAudit('admin_whatsapp_held_media_cleared', { phone, ...cleared, reason: String(req.body?.reason || '').slice(0, 300) || null }, adminActorId(req));
    return res.json({ ok: true, data: cleared });
  } catch (error) {
    return next(error);
  }
});

router.post('/whatsapp/conversations/:phone/suggest-reply', async (req, res, next) => {
  try {
    const detail = await loadWhatsappConversationDetail(req.params.phone);
    if (!detail) {
      return res.status(404).json({ ok: false, error: 'Conversation not found' });
    }

    const recentMessages = detail.messages.slice(-12).map((message) => ({
      direction: message.direction,
      text: message.preview,
      created_at: message.created_at
    }));
    const latestInbound = [...detail.messages].reverse().find((message) => message.direction === 'inbound');
    const fallbackIntent = detail.conversation.category === 'property_search'
      ? 'property_search'
      : detail.conversation.category === 'property_listing'
        ? 'property_listing'
        : detail.conversation.category === 'broker_help'
          ? 'agent_search'
          : detail.conversation.category === 'mortgage'
            ? 'mortgage_help'
            : detail.conversation.category === 'account'
              ? 'account_help'
              : detail.conversation.category === 'fraud_report'
                ? 'report_listing'
                : 'support';

    const suggestion = await suggestWhatsappAssistantReply({
      userMessage: latestInbound?.preview || detail.conversation.latest_preview || 'Customer needs support.',
      intent: detail.conversation.last_intent || fallbackIntent,
      language: detail.conversation.preferred_language || 'en',
      context: {
        category: detail.conversation.category,
        status: detail.conversation.status,
        priority: detail.conversation.priority,
        ai_mode: detail.conversation.ai_mode,
        participant_type: detail.conversation.participant_type,
        contact_name: detail.conversation.contact_name,
        account_role: detail.conversation.user_role || null,
        broker_company: detail.conversation.agent_company || null,
        current_step: detail.conversation.current_step || null,
        related: detail.related,
        admin_notes: detail.conversation.admin_notes || null,
        recent_messages: recentMessages
      },
      source: 'admin_whatsapp_inbox'
    });

    await writeAudit('admin_whatsapp_reply_suggested', {
      phone: detail.conversation.phone,
      intent: detail.conversation.last_intent || fallbackIntent,
      language: detail.conversation.preferred_language || 'en'
    }, adminActorId(req));

    return res.json({ ok: true, data: suggestion });
  } catch (error) {
    return next(error);
  }
});

// A message somebody sent while the number was unlinked. WhatsApp kept it on
// the phone, but makaug never saw it: on 16 Nov 2026 three people had written
// while the link was down, and two replies staff approved were held because
// makaug had no record of them writing. Staff record what they sent and when
// (read from the WhatsApp session), and from then the inbox shows it and the
// only-to-people-who-wrote rule knows they wrote. Nothing is sent from here.
router.post('/whatsapp/conversations/:phone/missed-message', async (req, res, next) => {
  try {
    const phone = normalizeConversationPhone(req.params.phone);
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length < 9) return res.status(400).json({ ok: false, error: 'Invalid phone' });
    const text = String(req.body?.text || '').trim().slice(0, 4000);
    const at = new Date(req.body?.at || '');
    const waId = String(req.body?.wa_message_id || '').trim().slice(0, 200);
    if (!text) return res.status(400).json({ ok: false, error: 'The text they sent is required' });
    if (Number.isNaN(at.getTime()) || at.getTime() > Date.now() + 60 * 1000 || Date.now() - at.getTime() > 14 * 86400 * 1000) {
      return res.status(400).json({ ok: false, error: 'When they sent it is required, within the last 14 days' });
    }
    const actorId = adminActorId(req);
    const result = await db.query(
      `INSERT INTO whatsapp_messages (user_phone, wa_message_id, direction, message_type, payload, created_at)
       VALUES ($1, NULLIF($2, ''), 'inbound', 'text', $3::jsonb, $4)
       ON CONFLICT (wa_message_id) DO NOTHING
       RETURNING id`,
      [
        digits,
        waId ? `missed:${waId}` : '',
        JSON.stringify({ body: text, source: 'recorded_by_staff', missed_while_unlinked: true, recorded_by: String(actorId || 'admin') }),
        at.toISOString()
      ]
    );
    await writeAudit('whatsapp_missed_message_recorded', { phone_suffix: digits.slice(-3), at: at.toISOString(), recorded: result.rowCount }, actorId);
    return res.json({ ok: true, data: { recorded: result.rowCount } });
  } catch (error) {
    return next(error);
  }
});

router.post('/whatsapp/conversations/:phone/reply', async (req, res, next) => {
  try {
    const phone = normalizeConversationPhone(req.params.phone);
    let text = String(req.body.text || '').trim();
    let mediaUrl = String(req.body.media_url || req.body.mediaUrl || '').trim();
    const propertyId = cleanText(req.body.property_id || req.body.propertyId);
    const source = String(req.body.source || 'human').trim().toLowerCase();
    const requestedStatus = req.body.status ? normalizeConversationStatus(req.body.status) : null;
    const requestedDeliveryMode = String(req.body.delivery_mode || '').trim().toLowerCase();
    const actor = adminActorId(req);

    if (!phone) {
      return res.status(400).json({ ok: false, error: 'Invalid destination phone' });
    }
    if (propertyId) {
      const propertyResult = await db.query(
        `SELECT p.id, p.title, p.listing_type, p.transaction_type, p.district, p.area,
                p.price, p.price_period, p.extra_fields, img.url AS primary_image_url
         FROM properties p
         LEFT JOIN LATERAL (
           SELECT CASE WHEN url ~* '^https?://' AND length(url) < 2000 THEN url ELSE NULL END AS url
           FROM property_images
           WHERE property_id = p.id
           ORDER BY is_primary DESC, sort_order ASC, created_at ASC
           LIMIT 1
         ) img ON TRUE
         WHERE p.id = $1 AND p.status = 'approved'
         LIMIT 1`,
        [propertyId]
      );
      if (!propertyResult.rows[0]) {
        return res.status(404).json({ ok: false, error: 'Approved property not found' });
      }
      const card = buildWhatsappPropertyCard(propertyResult.rows[0], {
        homeUrl: (process.env.PUBLIC_BASE_URL || 'https://makaug.com').replace(/\/+$/, '')
      });
      text = card.caption;
      mediaUrl = card.imageUrl;
    }
    if (!text) {
      return res.status(400).json({ ok: false, error: 'Reply text is required' });
    }

    // Nobody on the team is asked to ring somebody who asked us to stop
    // (2 Jan 2027). Before it goes, so that it can be taken out.
    if (source !== 'ai' && req.body.board !== false && require('./whatsapp').staffNameForNumber(phone)) {
      const staffJobs = require('../services/staffJobs');
      const stop = await staffJobs.askedUsToStop(db, staffJobs.jobsInBrief(text)).catch(() => []);
      if (stop.length) return res.status(409).json({ ok: false, error: staffJobs.stopWords(stop), asked_to_stop: stop });
    }

    // A reply that waits for its time (24 Nov 2026: an agent asked at 23:04,
    // and the answer goes at 07:00, after quiet hours). A time that has passed,
    // or is not a time, means now. Only the WhatsApp bridge can hold one.
    const sendAtDate = req.body.send_at ? new Date(String(req.body.send_at)) : null;
    const sendAt = sendAtDate && !Number.isNaN(sendAtDate.getTime()) && sendAtDate.getTime() > Date.now() && isWhatsappWebBridgeEnabled()
      ? sendAtDate.toISOString()
      : null;

    const manualUrl = buildManualWhatsAppUrl(phone, text);
    const effectiveDeliveryMode = sendAt
      ? 'web_bridge'
      : ['provider', 'web_bridge', 'test', 'auto'].includes(requestedDeliveryMode)
        ? requestedDeliveryMode
        : getWhatsappDeliveryMode();

    let delivery = {
      sent: false,
      provider: null
    };
    let queuedForBridge = false;
    let bridgeQueueId = null;

    if (effectiveDeliveryMode === 'web_bridge') {
      const queued = await queueWhatsappWebBridgeMessage({
        recipient: phone,
        text,
        mediaUrl,
        mediaType: mediaUrl ? (/\.mp4(?:[?#]|$)/i.test(mediaUrl) ? 'video' : 'image') : 'text',
        // The bridge claims an allow-listed set of sources, and neither
        // admin_human_reply nor admin_ai_reply was ever on it — so every reply
        // staff typed in the WhatsApp inbox was written, answered "queued", and
        // never sent. Two were found sitting there on 4 and 5 Oct 2026, days
        // old: one to Ronald, one to a customer asking for restaurant premises.
        //
        // Queue under the source the bridge actually drains; who wrote it stays
        // in the metadata, where it was always the more useful place for it.
        source: whatsappReplyBridgeSource(),
        actorId: actor,
        metadata: {
          requested_status: requestedStatus || 'awaiting_customer',
          reply_kind: source === 'ai' ? 'admin_ai_reply' : 'admin_human_reply',
          replied_by: actor || null
        },
        sendAt
      });
      queuedForBridge = true;
      bridgeQueueId = queued?.id || null;
      delivery = {
        sent: false,
        queued: true,
        provider: 'whatsapp_web_bridge',
        id: bridgeQueueId,
        ...(sendAt ? { scheduled_for: sendAt } : {})
      };
    } else {
      delivery = await sendWhatsAppText({ to: phone, body: text });

      if (!delivery.sent && isWhatsappWebBridgeEnabled()) {
        const queued = await queueWhatsappWebBridgeMessage({
          recipient: phone,
          text,
          mediaUrl,
          mediaType: mediaUrl ? (/\.mp4(?:[?#]|$)/i.test(mediaUrl) ? 'video' : 'image') : 'text',
          source: whatsappReplyBridgeSource(),
          actorId: actor,
          metadata: {
            fallback_from: delivery.provider || 'provider',
            requested_status: requestedStatus || 'awaiting_customer',
            reply_kind: source === 'ai' ? 'admin_ai_reply' : 'admin_human_reply',
            replied_by: actor || null
          }
        });
        queuedForBridge = true;
        bridgeQueueId = queued?.id || null;
      }
    }

    // 20 Nov 2026: a reply to somebody who has not written lately waits in the
    // queue until they do, and whoever typed it is told so, not that it went.
    const bridgeRules = require('../services/whatsappWebBridgeService');
    const waitingForThem = queuedForBridge ? await bridgeRules.waitsForThem(phone).catch(() => false) : false;

    if (delivery.sent) {
      await db.query(
        `INSERT INTO whatsapp_messages (user_phone, wa_message_id, direction, message_type, payload)
         VALUES ($1, NULLIF($2, ''), 'outbound', 'text', $3::jsonb)`,
        [
          phone,
          delivery.id || null,
          JSON.stringify({
            provider: delivery.provider || 'whatsapp',
            reply: text,
            source: source === 'ai' ? 'admin_ai_reply' : 'admin_human_reply',
            actor_id: actor
          })
        ]
      );

      await syncWhatsappConversationState({
        phone,
        direction: 'outbound',
        provider: delivery.provider || 'whatsapp',
        messageType: 'text',
        ai: source === 'ai',
        human: source !== 'ai',
        metadata: {
          last_reply_source: source,
          last_reply_actor: actor,
          last_reply_preview: text.slice(0, 240)
        }
      });

      await updateWhatsappConversationControl(phone, {
        status: requestedStatus || 'awaiting_customer'
      }, actor);
    } else if (queuedForBridge) {
      await updateWhatsappConversationControl(phone, {
        status: requestedStatus || 'awaiting_customer',
        metadata: {
          pending_bridge_queue_id: bridgeQueueId,
          pending_bridge_reply_preview: text.slice(0, 240)
        }
      }, actor);
    }

    await writeAudit('admin_whatsapp_reply_sent', {
      phone,
      sent: delivery.sent === true,
      provider: delivery.provider || null,
      source,
      delivery_mode: effectiveDeliveryMode,
      queued_for_bridge: queuedForBridge,
      bridge_queue_id: bridgeQueueId,
      waiting_for_first_message: waitingForThem,
      scheduled_for: sendAt,
      manual_required: delivery.sent !== true,
      manual_url: manualUrl || null
    }, actor);

    // What one of ours is asked to do goes on their board too, to be ticked when
    // it is done (services/staffJobs.js, 2 Jan 2027). `board: false` leaves it out.
    let board = null;
    if (source !== 'ai' && req.body.board !== false && (delivery.sent || queuedForBridge)) {
      const staffName = require('./whatsapp').staffNameForNumber(phone);
      if (staffName) {
        board = await require('../services/staffJobs').fromWhatsapp(db, {
          staffName,
          text,
          messageId: /^[0-9a-f-]{36}$/i.test(String(bridgeQueueId || '')) ? bridgeQueueId : require('crypto').randomUUID(),
          at: sendAt ? new Date(sendAt) : new Date(),
          by: actor
        }).catch((error) => {
          logger.warn('A message to the team could not be put on the board', { error: error.message || String(error) });
          return null;
        });
      }
    }

    return res.json({
      ok: true,
      data: {
        sent: delivery.sent === true,
        delivery,
        queued_for_bridge: queuedForBridge,
        bridge_queue_id: bridgeQueueId,
        waiting_for_first_message: waitingForThem,
        ...(waitingForThem ? { wrote_within_days: bridgeRules.wroteWithinDays(), hello_link: require('../services/filmLinkService').helloLink() } : {}),
        scheduled_for: sendAt,
        manual_required: delivery.sent !== true,
        manual_url: manualUrl || null,
        ...(board ? { board } : {})
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/whatsapp/messages', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const direction = String(req.query.direction || '').trim().toLowerCase();
    const phone = String(req.query.phone || '').trim();
    const type = String(req.query.type || '').trim().toLowerCase();

    const filters = [];
    const values = [];

    if (direction) {
      values.push(direction);
      filters.push(`direction = $${values.length}`);
    }
    if (phone) {
      values.push(`%${phone}%`);
      filters.push(`user_phone ILIKE $${values.length}`);
    }
    if (type) {
      values.push(type);
      filters.push(`message_type = $${values.length}`);
    }

    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const countResult = await db.query(`SELECT COUNT(*)::int AS total FROM whatsapp_messages ${where}`, values);
    const total = countResult.rows[0]?.total || 0;

    const listValues = [...values, limit, offset];
    const rows = await db.query(
      `SELECT id, user_phone, wa_message_id, direction, message_type, payload, created_at
       FROM whatsapp_messages
       ${where}
       ORDER BY created_at DESC
       LIMIT $${values.length + 1}
       OFFSET $${values.length + 2}`,
      listValues
    );

    return res.json({
      ok: true,
      data: rows.rows,
      pagination: toPagination(total, page, limit)
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/whatsapp/intents', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const phone = String(req.query.phone || '').trim();
    const intent = String(req.query.intent || '').trim().toLowerCase();

    const filters = [];
    const values = [];

    if (phone) {
      values.push(`%${phone}%`);
      filters.push(`user_phone ILIKE $${values.length}`);
    }
    if (intent) {
      values.push(intent);
      filters.push(`detected_intent = $${values.length}`);
    }

    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const countResult = await db.query(`SELECT COUNT(*)::int AS total FROM whatsapp_intent_logs ${where}`, values);
    const total = countResult.rows[0]?.total || 0;

    const listValues = [...values, limit, offset];
    const rows = await db.query(
      `SELECT id, user_phone, wa_message_id, detected_intent, confidence, language, current_step, raw_text, transcript, entities, model_used, created_at
       FROM whatsapp_intent_logs
       ${where}
       ORDER BY created_at DESC
       LIMIT $${values.length + 1}
       OFFSET $${values.length + 2}`,
      listValues
    );

    return res.json({
      ok: true,
      data: rows.rows,
      pagination: toPagination(total, page, limit)
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/campaigns', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const status = String(req.query.status || '').trim().toLowerCase();

    const values = [];
    const where = status ? `WHERE status = $1` : '';
    if (status) values.push(status);

    const countResult = await db.query(`SELECT COUNT(*)::int AS total FROM marketing_campaigns ${where}`, values);
    const total = countResult.rows[0]?.total || 0;

    const listValues = [...values, limit, offset];
    const rows = await db.query(
      `SELECT
        c.*,
        COALESCE(q.total_recipients, 0) AS total_recipients,
        COALESCE(q.sent_count, 0) AS sent_count,
        COALESCE(q.pending_count, 0) AS pending_count,
        COALESCE(q.failed_count, 0) AS failed_count
       FROM marketing_campaigns c
       LEFT JOIN LATERAL (
         SELECT
           COUNT(*)::int AS total_recipients,
           COUNT(*) FILTER (WHERE status = 'sent')::int AS sent_count,
           COUNT(*) FILTER (WHERE status IN ('pending','retry'))::int AS pending_count,
           COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_count
         FROM outbound_message_queue q
         WHERE q.campaign_id = c.id
       ) q ON true
       ${where}
       ORDER BY c.created_at DESC
       LIMIT $${values.length + 1}
       OFFSET $${values.length + 2}`,
      listValues
    );

    return res.json({
      ok: true,
      data: rows.rows,
      pagination: toPagination(total, page, limit)
    });
  } catch (error) {
    return next(error);
  }
});

async function loadCampaign(campaignId) {
  const campaignResult = await db.query(
    `SELECT *
     FROM marketing_campaigns
     WHERE id = $1
     LIMIT 1`,
    [campaignId]
  );
  return campaignResult.rows[0] || null;
}

function getCampaignTargetFilter(campaign = {}) {
  return campaign.target_filter && typeof campaign.target_filter === 'object'
    ? campaign.target_filter
    : {};
}

async function queueCampaignRecipients({ campaign, limit = 2000 } = {}) {
  if (!campaign) {
    const error = new Error('Campaign not found');
    error.status = 404;
    throw error;
  }
  if (campaign.channel !== 'whatsapp') {
    const error = new Error('Only whatsapp channel queueing is currently supported');
    error.status = 400;
    throw error;
  }
  if (campaign.status === 'cancelled') {
    const error = new Error('Cancelled campaigns cannot be set live');
    error.status = 400;
    throw error;
  }
  if (!String(campaign.message_template || '').trim()) {
    const error = new Error('Campaign message is empty');
    error.status = 400;
    throw error;
  }

  const normalizedLimit = Math.max(1, Math.min(parseInt(limit, 10) || 2000, 20000));
  const filter = getCampaignTargetFilter(campaign);
  const languageFilter = Array.isArray(filter.languages)
    ? filter.languages.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean)
    : [];
  const sinceDays = Math.max(0, parseInt(filter.active_within_days, 10) || 0);
  const minSeenAtClause = sinceDays > 0 ? `AND p.last_seen_at >= NOW() - ($2::text || ' days')::interval` : '';

  const profileValues = [normalizedLimit];
  if (sinceDays > 0) profileValues.push(String(sinceDays));

  const profiles = await db.query(
    `SELECT p.phone, p.preferred_language, p.marketing_opt_in
     FROM whatsapp_user_profiles p
     WHERE p.marketing_opt_in = TRUE
     ${minSeenAtClause}
     ORDER BY p.last_seen_at DESC
     LIMIT $1`,
    profileValues
  );

  let eligibleCount = 0;
  let insertedCount = 0;
  let skippedDuplicateCount = 0;
  for (const profile of profiles.rows) {
    const preferredLanguage = String(profile.preferred_language || '').toLowerCase();
    if (languageFilter.length && !languageFilter.includes(preferredLanguage)) {
      continue;
    }

    eligibleCount += 1;
    const inserted = await db.query(
      `INSERT INTO outbound_message_queue
        (user_phone, payload, status, attempts, next_attempt_at, campaign_id, channel, user_consent_snapshot, metadata)
       SELECT $1, $2::jsonb, 'pending', 0, NOW(), $3, 'whatsapp', TRUE, $4::jsonb
       WHERE NOT EXISTS (
         SELECT 1
         FROM outbound_message_queue q
         WHERE q.campaign_id = $3
           AND q.user_phone = $1
           AND q.status IN ('pending','retry','sent')
       )
       RETURNING id`,
      [
        profile.phone,
        JSON.stringify({
          text: campaign.message_template
        }),
        campaign.id,
        JSON.stringify({
          source: 'admin_campaign_queue',
          preferred_language: profile.preferred_language || 'en'
        })
      ]
    );
    if (inserted.rows.length) insertedCount += 1;
    else skippedDuplicateCount += 1;
  }

  const updated = await db.query(
    `UPDATE marketing_campaigns
     SET status = 'queued',
         queued_at = COALESCE(queued_at, NOW()),
         updated_at = NOW()
     WHERE id = $1
       AND status <> 'cancelled'
     RETURNING id, status, queued_at, sent_at, updated_at`,
    [campaign.id]
  );

  return {
    campaign: updated.rows[0] || campaign,
    eligible_recipients: eligibleCount,
    queued_recipients: insertedCount,
    skipped_duplicate_recipients: skippedDuplicateCount,
    requested_limit: normalizedLimit
  };
}

router.post('/campaigns/draft', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const objective = String(req.body.objective || '').trim();
    const audience = String(req.body.audience || '').trim();
    const language = String(req.body.language || 'English').trim();
    const channel = String(req.body.channel || 'whatsapp').trim().toLowerCase();
    const targetFilter = req.body.target_filter && typeof req.body.target_filter === 'object'
      ? req.body.target_filter
      : {};

    if (!name) {
      return res.status(400).json({ ok: false, error: 'name is required' });
    }
    if (!['whatsapp', 'sms', 'email'].includes(channel)) {
      return res.status(400).json({ ok: false, error: 'channel must be whatsapp, sms, or email' });
    }

    const generated = await generateCampaignCopy({
      objective,
      audience,
      language,
      channel
    });

    const inserted = await db.query(
      `INSERT INTO marketing_campaigns
        (name, channel, objective, message_template, target_filter, status, created_by)
       VALUES ($1, $2, $3, $4, $5::jsonb, 'draft', $6)
       RETURNING *`,
      [
        name,
        channel,
        objective || null,
        generated.text,
        JSON.stringify(targetFilter),
        req.clientIp || req.ip || 'admin_api_key'
      ]
    );

    await writeAudit('campaign_draft_created', {
      campaign_id: inserted.rows[0].id,
      channel,
      objective,
      model: generated.model
    });

    return res.status(201).json({
      ok: true,
      data: {
        ...inserted.rows[0],
        generated_by_model: generated.model
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/campaigns/:id/queue', async (req, res, next) => {
  try {
    const campaignId = req.params.id;
    const limit = Math.max(1, Math.min(parseInt(req.body.limit, 10) || 2000, 20000));

    const campaign = await loadCampaign(campaignId);
    if (!campaign) {
      return res.status(404).json({ ok: false, error: 'Campaign not found' });
    }
    const queued = await queueCampaignRecipients({ campaign, limit });

    await writeAudit('campaign_queued', {
      campaign_id: campaign.id,
      eligible_recipients: queued.eligible_recipients,
      queued_recipients: queued.queued_recipients,
      skipped_duplicate_recipients: queued.skipped_duplicate_recipients,
      requested_limit: limit
    });

    return res.json({
      ok: true,
      data: {
        campaign_id: campaign.id,
        status: queued.campaign.status,
        queued_at: queued.campaign.queued_at,
        eligible_recipients: queued.eligible_recipients,
        queued_recipients: queued.queued_recipients,
        skipped_duplicate_recipients: queued.skipped_duplicate_recipients,
        requested_limit: queued.requested_limit
      }
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ ok: false, error: error.message });
    }
    return next(error);
  }
});

router.post('/campaigns/:id/live', async (req, res, next) => {
  try {
    const campaignId = req.params.id;
    const campaign = await loadCampaign(campaignId);
    if (!campaign) {
      return res.status(404).json({ ok: false, error: 'Campaign not found' });
    }

    const limit = Math.max(1, Math.min(parseInt(req.body.limit, 10) || 2000, 20000));
    const maxAttempts = Math.max(1, Math.min(parseInt(req.body.max_attempts, 10) || 4, 10));
    const queued = await queueCampaignRecipients({ campaign, limit });
    const processLimit = Math.max(1, Math.min(parseInt(req.body.process_limit, 10) || Math.max(queued.queued_recipients, 100), 500));
    const processing = queued.queued_recipients > 0
      ? await processPendingCampaignQueue({ limit: processLimit, maxAttempts, campaignId: campaign.id })
      : { processed: 0, sent: 0, failed: 0, retried: 0, campaigns: [] };
    const status = await refreshCampaignStatus(campaign.id);

    await writeAudit('campaign_set_live', {
      campaign_id: campaign.id,
      eligible_recipients: queued.eligible_recipients,
      queued_recipients: queued.queued_recipients,
      skipped_duplicate_recipients: queued.skipped_duplicate_recipients,
      processing
    });

    return res.json({
      ok: true,
      data: {
        campaign_id: campaign.id,
        status: status?.status || queued.campaign.status,
        queued_at: status?.queued_at || queued.campaign.queued_at,
        sent_at: status?.sent_at || queued.campaign.sent_at || null,
        eligible_recipients: queued.eligible_recipients,
        queued_recipients: queued.queued_recipients,
        skipped_duplicate_recipients: queued.skipped_duplicate_recipients,
        processing,
        total_recipients: status?.total_recipients ?? queued.eligible_recipients,
        pending_count: status?.pending_count ?? 0,
        sent_count: status?.sent_count ?? 0,
        failed_count: status?.failed_count ?? 0
      }
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ ok: false, error: error.message });
    }
    return next(error);
  }
});

router.patch('/campaigns/:id/status', async (req, res, next) => {
  try {
    const campaignId = req.params.id;
    const requestedStatus = String(req.body.status || '').trim().toLowerCase();
    const campaign = await loadCampaign(campaignId);
    if (!campaign) {
      return res.status(404).json({ ok: false, error: 'Campaign not found' });
    }

    if (['live', 'active', 'queued'].includes(requestedStatus)) {
      const limit = Math.max(1, Math.min(parseInt(req.body.limit, 10) || 2000, 20000));
      const queued = await queueCampaignRecipients({ campaign, limit });
      await writeAudit('campaign_status_set_live', {
        campaign_id: campaign.id,
        requested_status: requestedStatus,
        eligible_recipients: queued.eligible_recipients,
        queued_recipients: queued.queued_recipients,
        skipped_duplicate_recipients: queued.skipped_duplicate_recipients
      });
      return res.json({
        ok: true,
        data: {
          campaign_id: campaign.id,
          status: queued.campaign.status,
          queued_at: queued.campaign.queued_at,
          eligible_recipients: queued.eligible_recipients,
          queued_recipients: queued.queued_recipients,
          skipped_duplicate_recipients: queued.skipped_duplicate_recipients
        }
      });
    }

    if (requestedStatus === 'cancelled' || requestedStatus === 'canceled') {
      const updated = await db.query(
        `UPDATE marketing_campaigns
         SET status = 'cancelled',
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, status, updated_at`,
        [campaign.id]
      );
      await db.query(
        `UPDATE outbound_message_queue
         SET status = 'failed',
             last_error = 'cancelled_by_admin',
             updated_at = NOW()
         WHERE campaign_id = $1
           AND status IN ('pending','retry')`,
        [campaign.id]
      );
      await writeAudit('campaign_status_cancelled', { campaign_id: campaign.id });
      return res.json({ ok: true, data: updated.rows[0] });
    }

    if (!['draft', 'queued', 'sending', 'sent'].includes(requestedStatus)) {
      return res.status(400).json({ ok: false, error: 'Unsupported campaign status' });
    }

    const updated = await db.query(
      `UPDATE marketing_campaigns
       SET status = $2,
           updated_at = NOW()
       WHERE id = $1
         AND status <> 'cancelled'
       RETURNING id, status, queued_at, sent_at, updated_at`,
      [campaign.id, requestedStatus]
    );
    await writeAudit('campaign_status_updated', {
      campaign_id: campaign.id,
      requested_status: requestedStatus
    });
    return res.json({ ok: true, data: updated.rows[0] || null });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ ok: false, error: error.message });
    }
    return next(error);
  }
});

router.post('/campaigns/process-queue', async (req, res, next) => {
  try {
    const limit = Math.max(1, Math.min(parseInt(req.body.limit, 10) || 100, 500));
    const maxAttempts = Math.max(1, Math.min(parseInt(req.body.max_attempts, 10) || 4, 10));
    const result = await processPendingCampaignQueue({ limit, maxAttempts });

    await writeAudit('campaign_queue_processed', {
      limit,
      max_attempts: maxAttempts,
      result
    });

    return res.json({
      ok: true,
      data: result
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/campaigns/:id/cancel', async (req, res, next) => {
  try {
    const campaignId = req.params.id;
    const updated = await db.query(
      `UPDATE marketing_campaigns
       SET status = 'cancelled',
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, status, updated_at`,
      [campaignId]
    );
    if (!updated.rows.length) {
      return res.status(404).json({ ok: false, error: 'Campaign not found' });
    }

    await db.query(
      `UPDATE outbound_message_queue
       SET status = 'failed',
           last_error = 'cancelled_by_admin',
           updated_at = NOW()
       WHERE campaign_id = $1
         AND status IN ('pending','retry')`,
      [campaignId]
    );

    await writeAudit('campaign_cancelled', { campaign_id: campaignId });

    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.get('/crm/summary', async (_req, res, next) => {
  try {
    const [summary, bySource, byType, demand, tasks] = await Promise.all([
      db.query(
        `${adminLeadUnionSql()}
         SELECT
           COUNT(*)::int AS total_leads,
           COUNT(*) FILTER (WHERE lead_status IN ${OPEN_LEAD_STATUS_SQL})::int AS open_leads,
           COUNT(*) FILTER (WHERE assigned_to_user_id IS NULL)::int AS unassigned_leads,
           COUNT(*) FILTER (WHERE priority IN ('high','urgent'))::int AS hot_leads,
           COUNT(*) FILTER (WHERE next_follow_up_at < NOW() AND lead_status IN ${OPEN_LEAD_STATUS_SQL})::int AS overdue_followups,
           COALESCE(SUM(budget), 0)::bigint AS budget_pipeline
         FROM all_leads
         WHERE deleted_at IS NULL`
      ),
      db.query(
        `${adminLeadUnionSql()}
         SELECT source, COUNT(*)::int AS total
         FROM all_leads
         WHERE deleted_at IS NULL
         GROUP BY source
         ORDER BY total DESC
         LIMIT 12`
      ),
      db.query(
        `${adminLeadUnionSql()}
         SELECT lead_type, COUNT(*)::int AS total
         FROM all_leads
         WHERE deleted_at IS NULL
         GROUP BY lead_type
         ORDER BY total DESC
         LIMIT 12`
      ),
      db.query(
        `${adminLeadUnionSql()}
         SELECT location, category, COUNT(*)::int AS total, COALESCE(AVG(budget), 0)::bigint AS avg_budget
         FROM all_leads
         WHERE location IS NOT NULL OR category IS NOT NULL
         GROUP BY location, category
         ORDER BY total DESC
         LIMIT 20`
      ),
      db.query(
        `SELECT status, COUNT(*)::int AS total
         FROM lead_tasks
         GROUP BY status
         ORDER BY total DESC`
      )
    ]);
    return res.json({
      ok: true,
      data: {
        summary: summary.rows[0] || {},
        bySource: bySource.rows,
        byType: byType.rows,
        demand: demand.rows,
        tasks: tasks.rows
      }
    });
  } catch (error) {
    if (['42P01', '42703'].includes(error.code)) {
      return res.json({
        ok: true,
        data: {
          summary: { total_leads: 0, open_leads: 0, unassigned_leads: 0, hot_leads: 0, overdue_followups: 0, budget_pipeline: 0 },
          bySource: [],
          byType: [],
          demand: [],
          tasks: [],
          provider_missing: true
        }
      });
    }
    return next(error);
  }
});

router.get('/notifications', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const status = cleanText(req.query.status);
    const channel = cleanText(req.query.channel);
    const values = [];
    const filters = [];
    if (status) {
      values.push(status);
      filters.push(`status = $${values.length}`);
    }
    if (channel) {
      values.push(channel);
      filters.push(`channel = $${values.length}`);
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const count = await db.query(`SELECT COUNT(*)::int AS total FROM notifications ${where}`, values);
    const total = count.rows[0]?.total || 0;
    const rows = await db.query(
      `SELECT *
       FROM notifications
       ${where}
       ORDER BY created_at DESC
       LIMIT $${values.length + 1}
       OFFSET $${values.length + 2}`,
      [...values, limit, offset]
    );
    return res.json({ ok: true, data: rows.rows, pagination: toPagination(total, page, limit) });
  } catch (error) {
    if (['42P01', '42703'].includes(error.code)) return res.json({ ok: true, data: [], pagination: toPagination(0, 1, 50) });
    return next(error);
  }
});

router.get('/emails', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const status = cleanText(req.query.status);
    const values = [];
    const filters = [];
    if (status) {
      values.push(status);
      filters.push(`status = $${values.length}`);
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const count = await db.query(`SELECT COUNT(*)::int AS total FROM email_logs ${where}`, values);
    const total = count.rows[0]?.total || 0;
    const rows = await db.query(
      `SELECT *
       FROM email_logs
       ${where}
       ORDER BY created_at DESC
       LIMIT $${values.length + 1}
       OFFSET $${values.length + 2}`,
      [...values, limit, offset]
    );
    return res.json({ ok: true, data: rows.rows, pagination: toPagination(total, page, limit) });
  } catch (error) {
    if (['42P01', '42703'].includes(error.code)) {
      const fallback = await db.query(
        `SELECT id, type AS event_type, recipient_email AS recipient_email_masked,
                type AS template_key, status, channel AS provider, failure_reason,
                related_listing_id, related_lead_id, created_at, sent_at
         FROM notifications
         WHERE channel = 'email'
         ORDER BY created_at DESC
         LIMIT 100`
      ).catch(() => ({ rows: [] }));
      return res.json({ ok: true, data: fallback.rows, pagination: toPagination(fallback.rows.length, 1, 100), fallback: true });
    }
    return next(error);
  }
});

router.post('/outreach/email/send', async (req, res, next) => {
  try {
    const recipientEmail = normalizeEmail(req.body?.to || req.body?.email);
    const subject = cleanText(req.body?.subject);
    const bodyText = cleanText(req.body?.body || req.body?.text);
    const leadId = cleanText(req.body?.lead_id || req.body?.leadId);
    const leadName = cleanText(req.body?.name || req.body?.lead_name || req.body?.leadName);
    const source = cleanText(req.body?.source);
    const reviewed = req.body?.reviewed === true || String(req.body?.reviewed || '').toLowerCase() === 'true';
    const errors = [];

    if (!reviewed) errors.push('reviewed=true is required before sending');
    if (!isValidEmail(recipientEmail)) errors.push('to must be a valid email address');
    if (!subject) errors.push('subject is required');
    if (subject.length > 180) errors.push('subject must be 180 characters or fewer');
    if (!bodyText) errors.push('body is required');
    if (bodyText.length > 8000) errors.push('body must be 8000 characters or fewer');
    if (!outboundEmailDisclosureOk(bodyText)) {
      errors.push('body must include makaug.com and an unsubscribe instruction');
    }
    if (errors.length) {
      return res.status(400).json({ ok: false, error: 'Invalid outreach email payload', details: errors });
    }
    if (!emailProviderConfigured()) {
      return res.status(409).json({
        ok: false,
        error: 'Email provider is not configured',
        missingEnv: missingProviderEnv('email')
      });
    }

    const delivery = await sendSupportEmail({
      to: recipientEmail,
      subject,
      text: bodyText,
      replyTo: getSupportEmail()
    });
    const status = notificationStatusFromDelivery(delivery);
    await logEmailEvent(db, {
      eventType: 'outreach_email_send_attempt',
      recipientEmail,
      recipientRole: 'outreach_lead',
      templateKey: 'lead_outreach_launch_invitation',
      subject,
      status,
      provider: delivery.provider || null,
      providerMessageId: delivery.id || null,
      failureReason: delivery.sent ? null : (delivery.error || delivery.reason || 'outreach_email_send_failed'),
      sentAt: delivery.sent ? new Date() : null
    });
    await writeAudit('outreach_email_send_attempt', {
      lead_id: leadId || null,
      lead_name: leadName || null,
      recipient_domain: emailDomain(recipientEmail),
      source: source || null,
      subject,
      sent: delivery.sent === true,
      provider: delivery.provider || null,
      from: getDefaultEmailFrom(),
      status,
      reason: delivery.sent ? null : (delivery.error || delivery.reason || null)
    }, adminActorId(req));

    return res.status(delivery.sent ? 200 : 502).json({
      ok: delivery.sent === true,
      data: {
        status,
        provider: delivery.provider || null,
        message_id: delivery.id || null,
        accepted: delivery.accepted || [],
        from: getDefaultEmailFrom()
      },
      reason: delivery.sent ? null : (delivery.error || delivery.reason || 'outreach_email_send_failed')
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/outreach/whatsapp/send', async (req, res, next) => {
  try {
    const phone = normalizeConversationPhone(req.body?.to || req.body?.phone || req.body?.whatsapp);
    const bodyText = cleanText(req.body?.body || req.body?.text || req.body?.message);
    const leadId = cleanText(req.body?.lead_id || req.body?.leadId);
    const leadName = cleanText(req.body?.name || req.body?.lead_name || req.body?.leadName);
    const source = cleanText(req.body?.source);
    const reviewed = req.body?.reviewed === true || String(req.body?.reviewed || '').toLowerCase() === 'true';
    const requestedDeliveryMode = String(req.body?.delivery_mode || '').trim().toLowerCase();
    const effectiveDeliveryMode = ['provider', 'web_bridge', 'test', 'auto'].includes(requestedDeliveryMode)
      ? requestedDeliveryMode
      : getWhatsappDeliveryMode();
    const manualUrl = buildManualWhatsAppUrl(phone, bodyText);
    const errors = [];

    if (!reviewed) errors.push('reviewed=true is required before sending');
    if (!phone || phone.replace(/\D/g, '').length < 9) errors.push('to/phone must be a valid WhatsApp number');
    if (!bodyText) errors.push('body is required');
    if (bodyText.length > 1200) errors.push('body must be 1200 characters or fewer');
    if (!outboundWhatsappDisclosureOk(bodyText)) {
      errors.push('body must include makaug.com and STOP opt-out wording');
    }
    if (errors.length) {
      return res.status(400).json({ ok: false, error: 'Invalid outreach WhatsApp payload', details: errors, manual_url: manualUrl || null });
    }

    const bridgeEnabled = isWhatsappWebBridgeEnabled();
    const canUseProvider = providerConfigured('whatsapp');
    if (!bridgeEnabled && !canUseProvider) {
      return res.status(409).json({
        ok: false,
        error: 'WhatsApp provider is not configured',
        missingEnv: missingProviderEnv('whatsapp'),
        manual_url: manualUrl || null
      });
    }

    let delivery = { sent: false, provider: null };
    let queuedForBridge = false;
    let bridgeQueueId = null;

    if (effectiveDeliveryMode === 'web_bridge' || (effectiveDeliveryMode === 'auto' && bridgeEnabled)) {
      try {
        const queued = await queueWhatsappWebBridgeMessage({
          recipient: phone,
          text: bodyText,
          source: 'admin_outreach_whatsapp',
          actorId: adminActorId(req),
          metadata: {
            lead_id: leadId || null,
            lead_name: leadName || null,
            source: source || null,
            reviewed: true,
            outbound_type: 'lead_outreach_opt_in'
          }
        });
        queuedForBridge = true;
        bridgeQueueId = queued?.id || null;
        delivery = {
          sent: false,
          queued: true,
          provider: 'whatsapp_web_bridge',
          id: bridgeQueueId,
          duplicate_suppressed: queued?.duplicate_suppressed === true
        };
      } catch (error) {
        delivery = {
          sent: false,
          provider: 'whatsapp_web_bridge',
          error: error.message || 'whatsapp_web_bridge_queue_failed'
        };
      }
    } else {
      delivery = await sendWhatsAppText({ to: phone, body: bodyText });
      if (!delivery.sent && bridgeEnabled) {
        const providerFailure = delivery;
        try {
          const queued = await queueWhatsappWebBridgeMessage({
            recipient: phone,
            text: bodyText,
            source: 'admin_outreach_whatsapp',
            actorId: adminActorId(req),
            metadata: {
              fallback_from: providerFailure.provider || 'provider',
              lead_id: leadId || null,
              lead_name: leadName || null,
              source: source || null,
              reviewed: true,
              outbound_type: 'lead_outreach_opt_in'
            }
          });
          queuedForBridge = true;
          bridgeQueueId = queued?.id || null;
          delivery = {
            sent: false,
            queued: true,
            provider: 'whatsapp_web_bridge',
            id: bridgeQueueId,
            fallback_reason: providerFailure.reason || providerFailure.error || null,
            duplicate_suppressed: queued?.duplicate_suppressed === true
          };
        } catch (error) {
          delivery = {
            sent: false,
            provider: providerFailure.provider || 'whatsapp_web_bridge',
            reason: providerFailure.reason || null,
            error: error.message || providerFailure.error || 'whatsapp_web_bridge_queue_failed'
          };
        }
      }
    }

    const status = notificationStatusFromDelivery(delivery);
    await logWhatsAppMessage(db, {
      recipientPhone: phone,
      templateKey: 'lead_outreach_opt_in',
      messageType: 'outreach',
      status,
      failureReason: delivery.sent || delivery.queued ? null : (delivery.error || delivery.reason || 'outreach_whatsapp_send_failed'),
      sentAt: delivery.sent ? new Date() : null
    });
    await logNotification(db, {
      recipientPhone: phone,
      channel: 'whatsapp',
      type: 'outreach_whatsapp_send_attempt',
      status,
      payloadSummary: {
        lead_id: leadId || null,
        lead_name: leadName || null,
        source: source || null,
        provider: delivery.provider || null,
        queued_for_bridge: queuedForBridge,
        message_preview: bodyText.slice(0, 160)
      },
      failureReason: delivery.sent || delivery.queued ? null : (delivery.error || delivery.reason || 'outreach_whatsapp_send_failed'),
      sentAt: delivery.sent ? new Date() : null
    });
    await writeAudit('outreach_whatsapp_send_attempt', {
      lead_id: leadId || null,
      lead_name: leadName || null,
      recipient_last4: phoneLastDigits(phone),
      source: source || null,
      sent: delivery.sent === true,
      queued_for_bridge: queuedForBridge,
      bridge_queue_id: bridgeQueueId,
      provider: delivery.provider || null,
      delivery_mode: effectiveDeliveryMode,
      status,
      reason: delivery.sent || delivery.queued ? null : (delivery.error || delivery.reason || null)
    }, adminActorId(req));

    const ok = delivery.sent === true || delivery.queued === true;
    return res.status(ok ? 200 : 502).json({
      ok,
      data: {
        status,
        provider: delivery.provider || null,
        queued_for_bridge: queuedForBridge,
        bridge_queue_id: bridgeQueueId,
        duplicate_suppressed: delivery.duplicate_suppressed === true,
        manual_url: manualUrl || null
      },
      reason: ok ? null : (delivery.error || delivery.reason || 'outreach_whatsapp_send_failed')
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/outlook-agent/status', async (req, res, next) => {
  try {
    const data = await getOutlookAgentStatus(db);
    return res.json({ ok: true, data });
  } catch (error) {
    return next(error);
  }
});

router.get('/outlook-agent/actions', async (req, res, next) => {
  try {
    const { limit } = parsePagination(req.query);
    const data = await listOutlookEmailActions(db, {
      limit,
      status: cleanText(req.query.status)
    });
    return res.json({ ok: true, data, pagination: toPagination(data.length, 1, limit) });
  } catch (error) {
    return next(error);
  }
});

router.post('/outlook-agent/sync', async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.body?.limit || req.query?.limit || '10', 10) || 10, 1), 50);
    const result = await syncOutlookInbox(db, {
      limit,
      unreadOnly: req.body?.unread_only !== false,
      createGraphDraft: req.body?.create_graph_draft !== false
    });
    await writeAudit('outlook_agent_sync', {
      ok: result.ok,
      synced: result.synced || 0,
      reason: result.reason || null
    }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    return next(error);
  }
});

router.post('/outlook-agent/draft', async (req, res, next) => {
  try {
    const fromEmail = cleanText(req.body?.from_email || req.body?.fromEmail || req.body?.email);
    const subject = cleanText(req.body?.subject);
    const body = cleanText(req.body?.body || req.body?.body_preview || req.body?.bodyPreview);
    const errors = [];
    if (!isValidEmail(fromEmail)) errors.push('from_email must be a valid email address');
    if (!subject) errors.push('subject is required');
    if (!body) errors.push('body is required');
    if (errors.length) {
      return res.status(400).json({ ok: false, error: 'Invalid Outlook draft payload', details: errors });
    }
    const result = await queueOutlookReplyDraft(db, {
      ...req.body,
      fromEmail,
      subject,
      body
    }, {
      source: 'king_dashboard_manual_draft',
      createGraphDraft: req.body?.create_graph_draft !== false
    });
    await writeAudit('outlook_agent_draft_created', {
      action_id: result.action?.id || null,
      category: result.draft?.category || null,
      graph_draft_id: result.graphDraft?.graphDraftId || null
    }, adminActorId(req));
    return res.status(201).json({ ok: true, data: result });
  } catch (error) {
    return next(error);
  }
});

router.post('/outlook-agent/actions/:id/approve', async (req, res, next) => {
  try {
    const action = await approveOutlookEmailAction(db, req.params.id, adminActorId(req));
    if (!action) return res.status(404).json({ ok: false, error: 'Outlook email action not found' });
    await writeAudit('outlook_agent_draft_approved', { action_id: action.id }, adminActorId(req));
    return res.json({ ok: true, data: action });
  } catch (error) {
    if (['22P02', '42P01', '42703'].includes(error.code)) {
      return res.status(error.code === '22P02' ? 400 : 404).json({ ok: false, error: 'Outlook email action not available' });
    }
    return next(error);
  }
});

router.post('/outlook-agent/actions/:id/reject', async (req, res, next) => {
  try {
    const action = await rejectOutlookEmailAction(db, req.params.id, adminActorId(req), cleanText(req.body?.reason));
    if (!action) return res.status(404).json({ ok: false, error: 'Outlook email action not found' });
    await writeAudit('outlook_agent_draft_rejected', { action_id: action.id }, adminActorId(req));
    return res.json({ ok: true, data: action });
  } catch (error) {
    if (['22P02', '42P01', '42703'].includes(error.code)) {
      return res.status(error.code === '22P02' ? 400 : 404).json({ ok: false, error: 'Outlook email action not available' });
    }
    return next(error);
  }
});

router.post('/outlook-agent/actions/:id/send', async (req, res, next) => {
  try {
    const result = await sendApprovedOutlookEmailAction(db, req.params.id, adminActorId(req));
    const status = result.sent ? 200 : 409;
    await writeAudit('outlook_agent_send_attempt', {
      action_id: req.params.id,
      sent: result.sent,
      reason: result.reason || result.error || null
    }, adminActorId(req));
    return res.status(status).json({ ok: result.sent, data: result.action || null, reason: result.reason || result.error || null });
  } catch (error) {
    if (['22P02', '42P01', '42703'].includes(error.code)) {
      return res.status(error.code === '22P02' ? 400 : 404).json({ ok: false, error: 'Outlook email action not available' });
    }
    return next(error);
  }
});

// The cards a WhatsApp search is answered with (1 Jan 2027): how many links
// went out in the last days, and how many were opened. Never who.
router.get('/whatsapp/shuffle-cards', async (req, res, next) => {
  try {
    const data = await require('../services/shuffleDeckService').deckStats(db, { days: req.query.days });
    return res.json({ ok: true, data });
  } catch (error) {
    return next(error);
  }
});

// What somebody writing these words would be answered. Nothing is sent, no
// lead is made and nobody is told.
router.post('/whatsapp/search-preview', async (req, res, next) => {
  try {
    const text = String(req.body?.text || '').trim();
    if (text.length < 3) return res.status(400).json({ ok: false, error: 'Type what somebody would write, for example "house to rent in Ntinda"' });
    return res.json({ ok: true, data: await require('./whatsapp').previewSearchAnswer(text) });
  } catch (error) {
    return next(error);
  }
});

// The WhatsApp watchdog (8 Dec 2026): what it sees now, the outage it is
// tracking if any, and its last emails. Read-only.
router.get('/whatsapp/watchdog', async (req, res, next) => {
  try {
    const data = await require('../services/whatsappWatchdogService').watchdogStatus(db);
    return res.json({ ok: true, data });
  } catch (error) {
    return next(error);
  }
});

// Send the watchdog's test email to Arthur and Ronald, so the address and the
// email provider are known to work before an outage needs them.
router.post('/whatsapp/watchdog/test-email', async (req, res, next) => {
  try {
    const delivery = await require('../services/whatsappWatchdogService').sendTestEmail();
    await db.query(`INSERT INTO audit_logs (actor_id, action, details) VALUES ($1, 'whatsapp_watchdog_test_email', $2::jsonb)`,
      [adminActorId(req), JSON.stringify(delivery)]).catch(() => {});
    return res.status(delivery.anySent ? 200 : 502).json({ ok: delivery.anySent, data: delivery.results });
  } catch (error) {
    return next(error);
  }
});

// Read-only look at the WhatsApp send queue: what is waiting, for whom, since
// when, and why it has not gone. Changes nothing and sends nothing.
router.get('/whatsapp/outbox-health', async (req, res, next) => {
  try {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 60));
    const status = cleanText(req.query.status || '');
    const statuses = status ? [status] : ['pending', 'retry'];
    // ?to=<digits> looks at one recipient (a stuck one, say); ?order=desc
    // shows the newest first, which is what a live incident needs.
    const toDigits = String(req.query.to || '').replace(/\D/g, '').slice(0, 24);
    const newestFirst = String(req.query.order || '').trim().toLowerCase() === 'desc';
    const rows = await db.query(
      `SELECT id, status, attempts, created_at, next_attempt_at, sent_at, last_error,
              regexp_replace(COALESCE(user_phone, ''), '\\D', '', 'g') AS digits,
              COALESCE(metadata->>'source', '') AS source,
              COALESCE(NULLIF(metadata->>'message_kind', ''), metadata->>'kind', '') AS kind,
              COALESCE(metadata->>'delivery_mode', '') AS delivery_mode,
              COALESCE(NULLIF(metadata->>'claim_count', ''), '0')::int AS claim_count,
              metadata->>'claimed_at' AS claimed_at,
              COALESCE(metadata->>'retry_suppressed', '') AS retry_suppressed,
              COALESCE(metadata->>'failure_class', '') AS failure_class,
              (payload->>'media_type') AS media_type,
              LEFT(COALESCE(payload->>'text', ''), 90) AS preview,
              campaign_id,
              (status IN ('pending', 'retry') AND $5::boolean AND NOT ${require('../services/whatsappWebBridgeService').hasWrittenSql('outbound_message_queue')}) AS waiting_for_first_message
         FROM outbound_message_queue
        WHERE channel = 'whatsapp'
          AND status = ANY($1::text[])
          AND ($3::text = '' OR regexp_replace(COALESCE(user_phone, ''), '\\D', '', 'g') = $3::text)
        ORDER BY CASE WHEN $4::boolean THEN created_at END DESC, created_at ASC
        LIMIT $2`,
      [statuses, limit, toDigits, newestFirst, require('../services/whatsappWebBridgeService').onlyToPeopleWhoWrote()]
    );
    const mask = (digits) => (digits.length > 6 ? `${digits.slice(0, 5)}***${digits.slice(-3)}` : digits);
    const data = rows.rows.map((row) => ({
      id: row.id,
      status: row.status,
      to: mask(row.digits),
      source: row.source,
      kind: row.kind,
      delivery_mode: row.delivery_mode,
      media_type: row.media_type,
      attempts: row.attempts,
      claim_count: row.claim_count,
      age_minutes: Math.round((Date.now() - new Date(row.created_at).getTime()) / 60000),
      next_attempt_in_minutes: Math.round((new Date(row.next_attempt_at).getTime() - Date.now()) / 60000),
      claimed_at: row.claimed_at,
      retry_suppressed: row.retry_suppressed,
      failure_class: row.failure_class,
      last_error: row.last_error ? String(row.last_error).slice(0, 160) : null,
      campaign: Boolean(row.campaign_id),
      // Held because the person has never written to the number: it goes when they do.
      waiting_for_first_message: row.waiting_for_first_message === true,
      // A one-time code is not shown here, sent or not.
      preview: (row.kind === 'otp' || row.source === 'otp')
        ? require('../services/whatsappWebBridgeService').withoutTheCode(row.preview)
        : row.preview
    }));
    const summary = await db.query(
      `SELECT status, COALESCE(metadata->>'delivery_mode', '') AS delivery_mode,
              COALESCE(metadata->>'source', '') AS source, COUNT(*)::int AS total
         FROM outbound_message_queue
        WHERE channel = 'whatsapp' AND status IN ('pending','retry','failed')
          AND created_at >= NOW() - INTERVAL '30 days'
        GROUP BY 1,2,3 ORDER BY total DESC LIMIT 30`
    );
    // Which Node and OpenSSL the server runs on (4 Dec 2026, the move to Node 22
    // for post-quantum TLS on our own outgoing connections): staff only.
    return res.json({ ok: true, data, summary: summary.rows, server: { node: process.versions.node, openssl: process.versions.openssl } });
  } catch (error) {
    return next(error);
  }
});

// Numbers that are sent nothing unasked for now (a member of staff who should
// not get the notices, say). GET lists them, masked; POST { phone, paused,
// note } pauses one or lets it receive again. An answer to a message of
// theirs still goes.
router.get('/whatsapp/paused-numbers', async (req, res, next) => {
  try {
    const { tails, notes } = await require('../services/whatsappWebBridgeService').pausedNumbers({ fresh: true });
    return res.json({ ok: true, data: tails.map((tail) => ({ number: `•••${tail.slice(-3)}`, ...(notes[tail] || {}) })) });
  } catch (error) {
    return next(error);
  }
});

router.post('/whatsapp/paused-numbers', async (req, res, next) => {
  try {
    const phone = String(req.body?.phone || '').trim();
    const paused = req.body?.paused !== false && String(req.body?.paused).toLowerCase() !== 'false';
    const actorId = adminActorId(req);
    const { tails, notes, let_go: letGo } = await require('../services/whatsappWebBridgeService')
      .setNumberPaused(phone, paused, { by: actorId, note: cleanText(req.body?.note) });
    await writeAudit(paused ? 'whatsapp_number_paused' : 'whatsapp_number_unpaused', { number: `•••${phone.replace(/\D/g, '').slice(-3)}`, let_go: letGo }, actorId);
    return res.json({ ok: true, let_go: letGo, data: tails.map((tail) => ({ number: `•••${tail.slice(-3)}`, ...(notes[tail] || {}) })) });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

// Cancel specific queued WhatsApp messages so they never go out. Takes explicit
// ids only, touches only rows still waiting (never one already sent), and marks
// them failed with a reason rather than deleting them, so the record stays.
router.post('/whatsapp/outbox-cancel', async (req, res, next) => {
  try {
    const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : [])
      .map((value) => String(value || '').trim())
      .filter((value) => /^[0-9a-f-]{36}$/i.test(value)))].slice(0, 100);
    if (!ids.length) return res.status(400).json({ ok: false, error: 'Provide the ids of the messages to cancel' });
    const actorId = adminActorId(req);
    const result = await db.query(
      `UPDATE outbound_message_queue
          SET status = 'failed',
              last_error = 'cancelled_by_admin',
              next_attempt_at = NOW(),
              metadata = COALESCE(metadata, '{}'::jsonb)
                || jsonb_build_object('cancelled_by_admin', TRUE, 'cancelled_at', NOW()::text, 'cancelled_by', $2::text),
              updated_at = NOW()
        WHERE id = ANY($1::uuid[])
          AND channel = 'whatsapp'
          AND status IN ('pending', 'retry')
        RETURNING id`,
      [ids, String(actorId || 'admin')]
    );
    await writeAudit('whatsapp_outbox_cancelled', { requested: ids.length, cancelled: result.rowCount }, actorId);
    return res.json({ ok: true, data: { requested: ids.length, cancelled: result.rowCount } });
  } catch (error) {
    return next(error);
  }
});

// C5: the panel reads what the web bridge actually writes (whatsapp_messages)
// plus failed outbox sends; whatsapp_message_logs stopped on 12 Sep 2026.
router.get('/whatsapp-message-logs', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const [activity, freshness] = await Promise.all([
      listWhatsappActivity(db, { limit, offset, status: cleanText(req.query.status) }),
      whatsappActivityFreshness(db).catch(() => null)
    ]);
    return res.json({
      ok: true,
      data: activity.rows,
      pagination: toPagination(activity.total, page, limit),
      source: 'whatsapp_messages+outbound_message_queue',
      as_of: new Date().toISOString(),
      freshness
    });
  } catch (error) {
    if (['42P01', '42703'].includes(error.code)) {
      return res.json({ ok: true, data: [], pagination: toPagination(0, 1, 50), fallback: true });
    }
    return next(error);
  }
});

function buildAdminLeadFilters(query = {}) {
  return buildLeadListFilters(query);
}

function adminLeadUnionSql() {
  return `
    WITH crm_leads AS (
      SELECT
        l.id::text AS id,
        l.contact_id::text AS contact_id,
        l.user_id::text AS user_id,
        l.listing_id::text AS listing_id,
        l.campaign_id::text AS campaign_id,
        l.source,
        l.lead_type,
        l.category,
        l.location,
        l.budget,
        l.message,
        l.lifecycle_stage,
        l.lead_status,
        l.lead_score,
        l.priority,
        l.assigned_to_user_id::text AS assigned_to_user_id,
        l.next_follow_up_at,
        l.last_contacted_at,
        l.sla_status,
        l.outcome,
        l.lost_reason,
        l.metadata,
        l.created_at,
        l.updated_at,
        c.name AS contact_name,
        c.phone AS contact_phone,
        c.email AS contact_email,
        c.whatsapp AS contact_whatsapp,
        p.title AS listing_title,
        p.inquiry_reference AS listing_reference,
        l.agent_id::text AS agent_id,
        a.full_name AS agent_name,
        l.billable,
        l.channel,
        l.handoff_status,
        l.handoff_at,
        l.repeat_count,
        l.is_test,
        l.deleted_at,
        l.deleted_by_user_id::text AS deleted_by_user_id
      FROM leads l
      LEFT JOIN contacts c ON c.id = l.contact_id
      LEFT JOIN properties p ON p.id = l.listing_id
      LEFT JOIN agents a ON a.id = l.agent_id
    ),
    mortgage_enquiry_fallback AS (
      SELECT
        ('mortgage-enquiry:' || me.id::text) AS id,
        NULL::text AS contact_id,
        NULL::text AS user_id,
        NULL::text AS listing_id,
        NULL::text AS campaign_id,
        COALESCE(NULLIF(me.payload->>'source', ''), 'website_mortgage_finder') AS source,
        'mortgage' AS lead_type,
        COALESCE(NULLIF(me.property_purpose, ''), 'mortgage_help') AS category,
        NULLIF(COALESCE(me.payload->>'location', me.payload->>'preferred_area'), '') AS location,
        COALESCE(me.property_price, NULL)::bigint AS budget,
        trim(concat(
          'Mortgage help requested',
          CASE WHEN NULLIF(me.payload->>'reference', '') IS NOT NULL THEN ' • ' || (me.payload->>'reference') ELSE '' END,
          CASE WHEN NULLIF(me.payload->>'preferredProviderName', '') IS NOT NULL THEN ' • ' || (me.payload->>'preferredProviderName') ELSE '' END
        )) AS message,
        'new' AS lifecycle_stage,
        'open' AS lead_status,
        60 AS lead_score,
        'normal' AS priority,
        NULL::text AS assigned_to_user_id,
        NULL::timestamptz AS next_follow_up_at,
        NULL::timestamptz AS last_contacted_at,
        'open' AS sla_status,
        NULL::text AS outcome,
        NULL::text AS lost_reason,
        me.payload || jsonb_build_object(
          'mortgage_enquiry_id', me.id::text,
          'crm_lead_missing', true,
          'admin_visible_fallback', true
        ) AS metadata,
        me.created_at,
        me.created_at AS updated_at,
        COALESCE(NULLIF(me.payload->>'name', ''), 'Mortgage lead') AS contact_name,
        me.user_phone AS contact_phone,
        NULLIF(me.payload->>'email', '') AS contact_email,
        me.user_phone AS contact_whatsapp,
        NULL::text AS listing_title,
        NULL::text AS listing_reference,
        NULL::text AS agent_id,
        NULL::text AS agent_name,
        FALSE AS billable,
        'web'::text AS channel,
        'makaug_team'::text AS handoff_status,
        NULL::timestamptz AS handoff_at,
        0 AS repeat_count,
        (COALESCE(me.payload->>'launch_proof', '') ~* '^(true|1|yes)$') AS is_test,
        NULL::timestamptz AS deleted_at,
        NULL::text AS deleted_by_user_id
      FROM mortgage_enquiries me
      WHERE NOT EXISTS (
        SELECT 1
        FROM leads l
        WHERE l.metadata->>'mortgage_enquiry_id' = me.id::text
      )
    ),
    all_leads AS (
      SELECT * FROM crm_leads
      UNION ALL
      SELECT * FROM mortgage_enquiry_fallback
    )`;
}

router.get('/leads', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const { values, where } = buildAdminLeadFilters(req.query);
    const leadUnion = adminLeadUnionSql();
    const count = await db.query(
      `SELECT COUNT(*)::int AS total
       FROM (${leadUnion}
         SELECT * FROM all_leads
       ) lead_rows
       ${where}`,
      values
    );
    const total = count.rows[0]?.total || 0;
    const rows = await db.query(
      `${leadUnion}
       SELECT *
       FROM all_leads
       ${where}
       ORDER BY created_at DESC
       LIMIT $${values.length + 1}
       OFFSET $${values.length + 2}`,
      [...values, limit, offset]
    );
    return res.json({ ok: true, data: rows.rows, pagination: toPagination(total, page, limit) });
  } catch (error) {
    if (['42P01', '42703'].includes(error.code)) {
      return res.json({ ok: true, data: [], pagination: toPagination(0, 1, 50), provider_missing: true });
    }
    return next(error);
  }
});

function csvCell(value) {
  const text = value == null
    ? ''
    : (typeof value === 'object' ? JSON.stringify(value) : String(value));
  const safeText = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}

router.get('/leads-export.csv', async (req, res, next) => {
  try {
    const { values, where } = buildAdminLeadFilters(req.query);
    const rows = await db.query(
      `${adminLeadUnionSql()}
       SELECT *
       FROM all_leads
       ${where}
       ORDER BY created_at DESC
       LIMIT 10000`,
      values
    );
    const columns = [
      'id', 'created_at', 'lead_status', 'lifecycle_stage', 'priority', 'source',
      'lead_type', 'category', 'location', 'budget', 'contact_name', 'contact_phone',
      'contact_email', 'contact_whatsapp', 'message', 'listing_title', 'listing_reference',
      'listing_id', 'agent_name', 'agent_id', 'billable', 'channel', 'handoff_status', 'handoff_at',
      'repeat_count', 'lead_score', 'assigned_to_user_id', 'bundle_tag'
    ];
    const lines = [columns.map(csvCell).join(',')];
    rows.rows.forEach((row) => {
      const output = { ...row, bundle_tag: row.metadata?.bundle_tag || '' };
      lines.push(columns.map((column) => csvCell(output[column])).join(','));
    });
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="makaug-leads-${stamp}.csv"`);
    return res.send(`\uFEFF${lines.join('\n')}`);
  } catch (error) {
    if (['42P01', '42703'].includes(error.code)) {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      return res.send('id,created_at,lead_status,category,location\n');
    }
    return next(error);
  }
});

async function queryAdminMortgageLeads(req) {
  const { page, limit, offset } = parsePagination(req.query);
  const filters = [];
  const values = [];
  if (req.query.search) {
    values.push(`%${String(req.query.search).trim()}%`);
    filters.push(`(me.user_phone ILIKE $${values.length} OR (me.payload->>'name') ILIKE $${values.length} OR (me.payload->>'email') ILIKE $${values.length} OR (me.payload->>'preferredProviderName') ILIKE $${values.length})`);
  }
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const count = await db.query(
    `SELECT COUNT(*)::int AS total
     FROM mortgage_enquiries me
     ${where}`,
    values
  );
  const rows = await db.query(
    `SELECT
       me.*,
       l.id AS crm_lead_id,
       l.lead_status AS crm_lead_status,
       l.source AS crm_lead_source,
       c.name AS contact_name,
       c.email AS contact_email,
       c.phone AS contact_phone
     FROM mortgage_enquiries me
     LEFT JOIN leads l ON l.metadata->>'mortgage_enquiry_id' = me.id::text
     LEFT JOIN contacts c ON c.id = l.contact_id
     ${where}
     ORDER BY me.created_at DESC
     LIMIT $${values.length + 1}
     OFFSET $${values.length + 2}`,
    [...values, limit, offset]
  );
  return { page, limit, total: count.rows[0]?.total || 0, rows: rows.rows };
}

/**
 * What people asked makaug for and makaug did not have.
 *
 * Every failed WhatsApp search writes a row saying "I have saved this request
 * so makaug can follow up when a matching listing appears". Those rows were
 * going into property_leads, which nothing reads — the admin leads list unions
 * `leads` and `mortgage_enquiries` and has never included them. So the promise
 * was being made hundreds of times and kept none of them, and the clearest
 * signal the business has about what stock to go and find was invisible.
 *
 * This groups them: what type, where, how many people, what they were willing
 * to pay, and whether anything matching has been approved since they asked —
 * which is exactly the list of people worth calling back.
 */
router.get('/demand-gaps', async (req, res, next) => {
  try {
    const days = Math.max(1, Math.min(365, Number(req.query.days) || 90));
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 25));
    const rows = await db.query(
      `WITH unmet AS (
         SELECT
           LOWER(COALESCE(NULLIF(category, ''), 'any')) AS search_type,
           INITCAP(COALESCE(NULLIF(TRIM(preferred_area), ''), 'anywhere')) AS area,
           phone,
           budget,
           created_at,
           payload->'last_referral' AS last_referral
         FROM property_leads
         WHERE purpose = 'search'
           AND created_at >= NOW() - ($1 || ' days')::interval
       ),
       grouped AS (
         SELECT
           search_type,
           area,
           COUNT(*)::int                       AS times_asked,
           COUNT(DISTINCT phone)::int          AS people,
           MIN(budget)::bigint                 AS lowest_budget,
           MAX(budget)::bigint                 AS highest_budget,
           ROUND(AVG(budget))::bigint          AS typical_budget,
           MAX(created_at)                     AS last_asked_at,
           (ARRAY_AGG(DISTINCT phone))[1:10]   AS recent_phones,
           (ARRAY_AGG(last_referral ORDER BY (last_referral->>'at') DESC NULLS LAST))[1] AS last_referral,
           COUNT(*) FILTER (WHERE last_referral IS NULL)::int AS not_yet_referred
         FROM unmet
         GROUP BY search_type, area
       )
       SELECT
         g.*,
         supply.total        AS supply_now,
         supply.within       AS supply_within_budget
       FROM grouped g
       LEFT JOIN LATERAL (
         SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (
             WHERE g.highest_budget IS NOT NULL
               AND p.price IS NOT NULL
               AND p.price <= g.highest_budget
           )::int AS within
         FROM properties p
         WHERE p.status = 'approved'
           AND (g.search_type = 'any' OR LOWER(COALESCE(p.listing_type, '')) = g.search_type)
           AND (g.area = 'Anywhere' OR p.area ILIKE g.area OR p.district ILIKE g.area)
       ) supply ON TRUE
       ORDER BY g.times_asked DESC, g.people DESC, g.last_asked_at DESC
       LIMIT $2`,
      [String(days), limit]
    );

    const totals = await db.query(
      `SELECT
         COUNT(*)::int                  AS requests,
         COUNT(DISTINCT phone)::int     AS people,
         COUNT(DISTINCT COALESCE(NULLIF(TRIM(preferred_area), ''), 'anywhere'))::int AS areas
       FROM property_leads
       WHERE purpose = 'search'
         AND created_at >= NOW() - ($1 || ' days')::interval`,
      [String(days)]
    );

    return res.json({
      ok: true,
      data: {
        window_days: days,
        totals: totals.rows[0] || { requests: 0, people: 0, areas: 0 },
        gaps: rows.rows
      }
    });
  } catch (error) {
    if (['42P01', '42703'].includes(error.code)) {
      return res.json({ ok: true, data: { window_days: 0, totals: { requests: 0, people: 0, areas: 0 }, gaps: [] }, provider_missing: true });
    }
    return next(error);
  }
});

// ---------------------------------------------------------------------------
// Refer a lead to an agent: pick a registered agent, makaug WhatsApps them the
// lead. Only approved, registered agents are offered (never scraped posters).
// Every send can be previewed on the admin's own phone first.
// ---------------------------------------------------------------------------

router.get('/lead-referrals/agents', async (req, res, next) => {
  try {
    const agents = await leadReferral.listReferralAgents(db, {
      area: cleanText(req.query.area || ''),
      want: cleanText(req.query.want || ''),
      budget: req.query.budget ? Number(req.query.budget) : null,
      search: cleanText(req.query.q || ''),
      limit: req.query.limit
    });
    return res.json({ ok: true, data: agents });
  } catch (error) {
    return next(error);
  }
});

async function runReferral(req, res, { need, onSent, relatedLeadId = null, kind }) {
  const agent = await leadReferral.loadReferralAgent(db, cleanText(req.body.agent_id));
  if (!agent) return res.status(400).json({ ok: false, error: 'Pick an approved makaug agent with a WhatsApp number' });
  if (!need.people.length) return res.status(400).json({ ok: false, error: 'This lead has no phone number to pass on' });
  if (need.people.every((person) => leadDesk.wroteItThemselves({ phone: person.phone }, agent))) {
    return res.status(409).json({ ok: false, error: `${agent.full_name || 'This agent'} wrote this request, so it can't go back to them. Choose another agent, or archive it.` });
  }
  const coveredAgent = await leadReferral.withAreaCoverage(db, agent, need.area);
  const generated = leadReferral.buildAgentReferralMessage({ agent: coveredAgent, need });
  const body = String(req.body.text || '').trim().slice(0, 3500) || generated;
  const notifyClients = !(req.body.notify_clients === false || req.body.notify_clients === 'false');
  if (req.body.dry_run === true || req.body.dry_run === 'true') {
    const sample = (await leadReferral.withLiveMatches({ ...need, people: need.people.slice(0, 1) })).people[0] || {};
    const clientText = leadReferral.buildClientReferralMessage({ agent: coveredAgent, need, person: sample });
    return res.json({ ok: true, data: {
      text: generated, agent, people: need.people.length,
      client_text: need.people.length > 1 && sample.name ? clientText.replace(`Hi ${String(sample.name).split(/\s+/)[0]},`, 'Hi {name},') : clientText,
      client_count: Math.min(need.people.length, 10)
    } });
  }
  const previewTo = cleanText(req.body.preview_to || '');
  if (previewTo && previewTo.replace(/\D/g, '').length < 9) {
    return res.status(400).json({ ok: false, error: 'Preview number looks wrong — include the country code, e.g. +44… or +256…' });
  }
  const delivery = await leadReferral.sendReferral(db, {
    agent, text: body, previewTo, actor: adminActorId(req), relatedLeadId, kind
  });
  const delivered = ['queued', 'sent', 'simulated'].includes(delivery.status);
  let clients = [];
  if (delivered && notifyClients) {
    clients = await leadReferral.notifyClientsOfReferral(db, {
      agent: coveredAgent, need, overrideText: String(req.body.client_text || ''), previewTo, actor: adminActorId(req)
    });
  }
  if (delivered && !previewTo) {
    const referral = {
      agent_id: agent.id,
      agent_name: agent.full_name,
      at: new Date().toISOString(),
      by: adminActorId(req),
      people: need.people.length
    };
    await onSent(referral);
    await writeAudit('lead_referred_to_agent', { kind, agent_id: agent.id, people: need.people.length, lead_id: relatedLeadId }, adminActorId(req));
  }
  return res.status(delivered ? 200 : 502).json({
    ok: delivered,
    data: {
      delivery, text: body, agent: { id: agent.id, full_name: agent.full_name }, preview: Boolean(previewTo),
      clients_told: clients.filter((c) => ['queued', 'sent', 'simulated'].includes(c.status)).length
    },
    error: delivered ? undefined : `WhatsApp not sent (${delivery.reason || delivery.status})`
  });
}

router.post('/demand-gaps/referral', async (req, res, next) => {
  try {
    const group = await leadReferral.loadDemandGroup(db, {
      searchType: cleanText(req.body.search_type || 'any'),
      area: cleanText(req.body.area || 'Anywhere'),
      days: req.body.days
    });
    return await runReferral(req, res, {
      kind: 'demand_gap',
      need: { type: cleanText(req.body.search_type || 'any'), area: cleanText(req.body.area || ''), people: group.people },
      onSent: (referral) => leadReferral.markDemandReferred(db, group.ids, referral)
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/leads/:id/referral', async (req, res, next) => {
  try {
    const loaded = await leadReferral.loadLeadNeed(db, req.params.id);
    if (!loaded) return res.status(404).json({ ok: false, error: 'Lead not found' });
    return await runReferral(req, res, {
      kind: 'lead',
      relatedLeadId: loaded.lead.id,
      need: loaded.need,
      onSent: (referral) => leadReferral.markLeadReferred(db, loaded.lead, referral)
    });
  } catch (error) {
    return next(error);
  }
});

// ---------------------------------------------------------------------------
// Lead desk: every unmet request from every source, due to an agent within a
// day, with agent responses, removals, property matches and a daily report.
// ---------------------------------------------------------------------------

function deskReply(res, result) {
  if (result?.error) return res.status(result.status || 400).json({ ok: false, error: result.error, ...(result.data ? { data: result.data } : {}) });
  if (result && result.delivered === false) {
    return res.status(502).json({ ok: false, error: `WhatsApp not sent (${result.data?.delivery?.reason || result.data?.delivery?.status || 'failed'})`, data: result.data });
  }
  return res.json({ ok: true, data: result?.data ?? result });
}

router.get('/lead-desk', async (req, res, next) => {
  try {
    // A failed refresh (busy database) must not stop the desk loading.
    try {
      if (req.query.refresh === 'force') await leadDesk.refreshIfStale(db, { force: true });
      else if (req.query.refresh !== '0') await leadDesk.refreshIfStale(db);
    } catch (refreshError) {
      logger.warn('Lead desk refresh failed; serving what is stored', { error: refreshError.message });
    }
    const data = await leadDesk.loadDesk(db, {
      view: ['open', 'all', 'archived'].includes(String(req.query.view)) ? String(req.query.view) : 'open',
      source: cleanText(req.query.source || ''),
      want: cleanText(req.query.want || '')
    });
    return res.json({ ok: true, data });
  } catch (error) {
    if (['42P01', '42703'].includes(error.code)) return res.json({ ok: true, data: { summary: {}, groups: [] }, provider_missing: true });
    return next(error);
  }
});

router.post('/lead-desk/referral', async (req, res, next) => {
  try {
    const previewTo = cleanText(req.body.preview_to || '');
    if (previewTo && previewTo.replace(/\D/g, '').length < 9) return res.status(400).json({ ok: false, error: 'Preview number looks wrong — include the country code' });
    const result = await leadDesk.referLeads(db, {
      ids: req.body.lead_ids,
      agentId: cleanText(req.body.agent_id),
      text: String(req.body.text || ''),
      previewTo,
      dryRun: req.body.dry_run === true || req.body.dry_run === 'true',
      actor: adminActorId(req),
      notifyClients: !(req.body.notify_clients === false || req.body.notify_clients === 'false'),
      clientText: String(req.body.client_text || '')
    });
    if (result.delivered && !previewTo) await writeAudit('lead_desk_referral', { agent_id: req.body.agent_id, leads: (req.body.lead_ids || []).length }, adminActorId(req));
    return deskReply(res, result);
  } catch (error) {
    return next(error);
  }
});

router.post('/lead-desk/referrals/:id/response', async (req, res, next) => {
  try {
    return deskReply(res, await leadDesk.recordResponse(db, req.params.id, { response: cleanText(req.body.response), notes: String(req.body.notes || ''), quality: cleanText(req.body.quality || '') }));
  } catch (error) {
    return next(error);
  }
});

router.post('/lead-desk/referrals/:id/nudge', async (req, res, next) => {
  try {
    return deskReply(res, await leadDesk.nudgeReferral(db, req.params.id, {
      previewTo: cleanText(req.body.preview_to || ''),
      dryRun: req.body.dry_run === true || req.body.dry_run === 'true',
      actor: adminActorId(req)
    }));
  } catch (error) {
    return next(error);
  }
});

router.post('/lead-desk/remove', async (req, res, next) => {
  try {
    const result = await leadDesk.archiveLeads(db, { ids: req.body.lead_ids, reason: cleanText(req.body.reason || 'other'), actor: adminActorId(req) });
    await writeAudit('lead_desk_removed', { count: result.data.removed, reason: req.body.reason }, adminActorId(req));
    return deskReply(res, result);
  } catch (error) {
    return next(error);
  }
});

router.post('/lead-desk/remove-older', async (req, res, next) => {
  try {
    const result = await leadDesk.archiveOlderThan(db, { days: req.body.days, actor: adminActorId(req) });
    await writeAudit('lead_desk_removed_older', result.data, adminActorId(req));
    return deskReply(res, result);
  } catch (error) {
    return next(error);
  }
});

router.post('/lead-desk/restore', async (req, res, next) => {
  try {
    return deskReply(res, await leadDesk.restoreLeads(db, { ids: req.body.lead_ids }));
  } catch (error) {
    return next(error);
  }
});

router.post('/lead-desk/notify-all-matches', async (req, res, next) => {
  try {
    const result = await leadDesk.notifyAllEligibleMatches(db, {
      actor: adminActorId(req),
      limit: req.body?.limit
    });
    if (result?.data?.sent) {
      await writeAudit('lead_desk_notify_all_matches', { sent: result.data.sent, skipped_outside_7d: result.data.skipped_outside_7d, failed: result.data.failed }, adminActorId(req));
    }
    return deskReply(res, result);
  } catch (error) {
    return next(error);
  }
});

router.post('/lead-desk/:id/notify-match', async (req, res, next) => {
  try {
    const previewTo = cleanText(req.body.preview_to || '');
    return deskReply(res, await leadDesk.notifyClientOfMatch(db, {
      leadId: req.params.id,
      listingId: cleanText(req.body.listing_id),
      text: String(req.body.text || ''),
      previewTo,
      dryRun: req.body.dry_run === true || req.body.dry_run === 'true',
      actor: adminActorId(req)
    }));
  } catch (error) {
    return next(error);
  }
});

router.post('/lead-desk/:id/contacted', async (req, res, next) => {
  try {
    const result = await leadDesk.markClientContacted(db, {
      leadId: req.params.id,
      listingId: cleanText(req.body.listing_id || ''),
      channel: cleanText(req.body.channel || 'sms'),
      notes: String(req.body.notes || ''),
      actor: adminActorId(req)
    });
    if (!result?.error) {
      await writeAudit('lead_desk_client_contacted', { lead_id: req.params.id, channel: cleanText(req.body.channel || 'sms') }, adminActorId(req));
    }
    return deskReply(res, result);
  } catch (error) {
    return next(error);
  }
});

router.post('/lead-desk/report', async (req, res, next) => {
  try {
    if (req.body.dry_run === true || req.body.dry_run === 'true') {
      const report = await leadDesk.buildDailyReport(db);
      return res.json({ ok: true, data: report });
    }
    const to = cleanText(req.body.to || '');
    if (!to || to.replace(/\D/g, '').length < 9) return res.status(400).json({ ok: false, error: 'Add the WhatsApp number to send the report to' });
    const result = await leadDesk.sendDailyReport(db, { to, actor: adminActorId(req), text: String(req.body.text || '') });
    return res.json({ ok: result.results.some((r) => ['queued', 'sent', 'simulated'].includes(r.status)), data: result });
  } catch (error) {
    return next(error);
  }
});

router.get('/lead-desk/export.csv', async (req, res, next) => {
  try {
    const csv = await leadDesk.deskCsv(db, { view: ['open', 'all', 'archived'].includes(String(req.query.view)) ? String(req.query.view) : 'all' });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="makaug-lead-desk-${new Date().toISOString().slice(0, 10)}.csv"`);
    return res.send(csv);
  } catch (error) {
    return next(error);
  }
});

router.get('/mortgage-leads', async (req, res, next) => {
  try {
    const result = await queryAdminMortgageLeads(req);
    return res.json({
      ok: true,
      data: result.rows,
      pagination: toPagination(result.total, result.page, result.limit)
    });
  } catch (error) {
    if (['42P01', '42703'].includes(error.code)) {
      return res.json({ ok: true, data: [], pagination: toPagination(0, 1, 50), provider_missing: true });
    }
    return next(error);
  }
});

router.get('/mortgage-enquiries', async (req, res, next) => {
  try {
    const result = await queryAdminMortgageLeads(req);
    return res.json({
      ok: true,
      data: result.rows,
      pagination: toPagination(result.total, result.page, result.limit)
    });
  } catch (error) {
    if (['42P01', '42703'].includes(error.code)) {
      return res.json({ ok: true, data: [], pagination: toPagination(0, 1, 50), provider_missing: true });
    }
    return next(error);
  }
});

router.get('/leads/:id/matches', async (req, res, next) => {
  try {
    const leadId = req.params.id;
    const found = await db.query(
      `SELECT l.*, c.name AS contact_name, c.phone AS contact_phone, c.email AS contact_email,
              c.whatsapp AS contact_whatsapp
       FROM leads l
       LEFT JOIN contacts c ON c.id = l.contact_id
       WHERE l.id = $1
       LIMIT 1`,
      [leadId]
    );
    if (!found.rows.length) return res.status(404).json({ ok: false, error: 'Lead not found' });
    const { criteria, exactCount, matches } = await findLeadPropertyMatches(found.rows[0], LEAD_PROPERTY_MATCH_LIMIT);
    return res.json({
      ok: true,
      data: {
        lead: found.rows[0],
        criteria,
        exact_match_count: exactCount,
        matches,
        keep_open_until_contacted: true
      }
    });
  } catch (error) {
    if (['42P01', '42703'].includes(error.code)) {
      return res.status(503).json({ ok: false, error: 'CRM matching tables are not ready' });
    }
    return next(error);
  }
});

router.post('/leads/:id/match-message', async (req, res, next) => {
  try {
    const leadId = req.params.id;
    const selectedPropertyId = cleanText(req.body.property_id || req.body.propertyId);
    const found = await db.query(
      `SELECT l.*, c.name AS contact_name, c.phone AS contact_phone, c.email AS contact_email,
              c.whatsapp AS contact_whatsapp
       FROM leads l
       LEFT JOIN contacts c ON c.id = l.contact_id
       WHERE l.id = $1
       LIMIT 1`,
      [leadId]
    );
    if (!found.rows.length) return res.status(404).json({ ok: false, error: 'Lead not found' });
    const lead = found.rows[0];
    const phone = normalizeConversationPhone(lead.contact_whatsapp || lead.contact_phone);
    if (!phone) return res.status(400).json({ ok: false, error: 'Lead does not have a WhatsApp/phone number' });

    const { criteria, exactCount, matches } = await findLeadPropertyMatches(lead, LEAD_PROPERTY_MATCH_LIMIT);
    const property = selectedPropertyId
      ? matches.find((row) => String(row.id) === selectedPropertyId)
      : matches[0];
    if (!property) return res.status(404).json({ ok: false, error: 'No approved matching property is available for this lead yet' });

    const message = buildLeadMatchWhatsappMessage({ lead, property, criteria });
    const manualUrl = buildManualWhatsAppUrl(phone, message);
    await db.query(
      `UPDATE leads
       SET lifecycle_stage = 'matched_property_available',
           lead_status = 'open',
           metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb,
           updated_at = NOW()
       WHERE id = $1`,
      [
        leadId,
        JSON.stringify({
          match_status: 'matched_waiting_customer_contact',
          last_matched_listing_id: property.id,
          last_match_strength: property.match_strength || null,
          last_match_message_created_at: new Date().toISOString(),
          exact_match_count: exactCount,
          lead_status_policy: 'kept_open_until_customer_contact_or_agent_assignment'
        })
      ]
    );
    await addLeadActivity(db, {
      leadId,
      actorUserId: req.adminAuth?.userId || null,
      actorType: 'admin',
      activityType: 'whatsapp_no_match_property_matched',
      message: `Prepared WhatsApp match follow-up for ${property.title || property.id}`,
      metadata: {
        listing_id: property.id,
        match_strength: property.match_strength || null,
        manual_url_created: Boolean(manualUrl),
        lead_status_after_action: 'open'
      }
    });
    await logWhatsAppMessage(db, {
      recipientPhone: phone,
      templateKey: 'whatsapp_no_match_property_available',
      messageType: 'freeform',
      status: 'logged',
      relatedListingId: property.id,
      relatedLeadId: leadId
    });
    await writeAudit('crm_no_match_property_match_message_prepared', {
      lead_id: leadId,
      listing_id: property.id,
      match_strength: property.match_strength || null,
      exact_match_count: exactCount,
      recipient_last4: phoneLastDigits(phone),
      lead_status_after_action: 'open'
    }, adminActorId(req));

    return res.json({
      ok: true,
      data: {
        lead_id: leadId,
        property,
        phone,
        message,
        manual_url: manualUrl,
        exact_match_count: exactCount,
        lead_status: 'open'
      }
    });
  } catch (error) {
    if (['42P01', '42703'].includes(error.code)) {
      return res.status(503).json({ ok: false, error: 'CRM matching tables are not ready' });
    }
    return next(error);
  }
});

router.get('/leads/:id', async (req, res, next) => {
  try {
    const leadId = req.params.id;
    const lead = await db.query(
      `SELECT l.*, c.name AS contact_name, c.phone AS contact_phone, c.email AS contact_email,
              c.whatsapp AS contact_whatsapp, c.preferred_contact_channel, c.preferred_language,
              p.title AS listing_title, p.inquiry_reference AS listing_reference
       FROM leads l
       LEFT JOIN contacts c ON c.id = l.contact_id
       LEFT JOIN properties p ON p.id = l.listing_id
       WHERE l.id = $1
       LIMIT 1`,
      [leadId]
    );
    if (!lead.rows.length) return res.status(404).json({ ok: false, error: 'Lead not found' });
    const [activities, tasks] = await Promise.all([
      db.query('SELECT * FROM lead_activities WHERE lead_id = $1 ORDER BY created_at DESC LIMIT 100', [leadId]),
      db.query('SELECT * FROM lead_tasks WHERE lead_id = $1 ORDER BY created_at DESC LIMIT 100', [leadId])
    ]);
    return res.json({ ok: true, data: { lead: lead.rows[0], activities: activities.rows, tasks: tasks.rows } });
  } catch (error) {
    return next(error);
  }
});

router.patch('/leads/:id', async (req, res, next) => {
  try {
    let leadId = String(req.params.id || '');
    // Mortgage enquiries shown without a CRM lead get one the moment staff act on them.
    if (leadId.startsWith('mortgage-enquiry:')) {
      const enquiryId = leadId.slice('mortgage-enquiry:'.length);
      if (!/^[0-9a-f-]{36}$/i.test(enquiryId)) return res.status(404).json({ ok: false, error: 'Lead not found' });
      const enquiry = await db.query('SELECT * FROM mortgage_enquiries WHERE id = $1 LIMIT 1', [enquiryId]);
      if (!enquiry.rows.length) return res.status(404).json({ ok: false, error: 'Lead not found' });
      const me = enquiry.rows[0];
      const existingLead = await db.query(`SELECT id FROM leads WHERE metadata->>'mortgage_enquiry_id' = $1 LIMIT 1`, [String(me.id)]);
      const created = existingLead.rows[0] || await createLead(db, {
        contact: { name: me.payload?.name || 'Mortgage lead', phone: me.user_phone, email: me.payload?.email || null, roleType: 'mortgage_seeker' },
        source: me.payload?.source || 'website_mortgage_finder',
        leadType: 'mortgage',
        category: me.property_purpose || 'mortgage_help',
        budget: me.property_price,
        message: 'Mortgage help requested',
        dedupe: false,
        metadata: { mortgage_enquiry_id: me.id, promoted_from_fallback: true }
      });
      if (!created?.id) return res.status(500).json({ ok: false, error: 'Could not create CRM lead for this mortgage enquiry' });
      leadId = created.id;
    }
    if (!/^[0-9a-f-]{36}$/i.test(leadId)) return res.status(404).json({ ok: false, error: 'Lead not found' });
    if (Object.prototype.hasOwnProperty.call(req.body, 'lead_status')) {
      const normalized = normalizeLeadStatus(req.body.lead_status, null);
      if (!normalized) {
        return res.status(400).json({ ok: false, error: `lead_status must be one of: ${LEAD_STATUSES.join(', ')}` });
      }
      req.body.lead_status = normalized;
    }
    const previous = await db.query('SELECT * FROM leads WHERE id = $1 LIMIT 1', [leadId]);
    if (!previous.rows.length) return res.status(404).json({ ok: false, error: 'Lead not found' });
    const updates = [];
    const values = [];
    const add = (field, value, cast = '') => {
      values.push(value);
      updates.push(`${field} = $${values.length}${cast}`);
    };
    [
      'lead_status',
      'lifecycle_stage',
      'priority',
      'sla_status',
      'outcome',
      'lost_reason'
    ].forEach((field) => {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) add(field, cleanText(req.body[field]) || null);
    });
    if (Object.prototype.hasOwnProperty.call(req.body, 'assigned_to_user_id')) add('assigned_to_user_id', cleanText(req.body.assigned_to_user_id) || null);
    if (Object.prototype.hasOwnProperty.call(req.body, 'next_follow_up_at')) add('next_follow_up_at', cleanText(req.body.next_follow_up_at) || null, '::timestamptz');
    if (Object.prototype.hasOwnProperty.call(req.body, 'last_contacted_at')) add('last_contacted_at', cleanText(req.body.last_contacted_at) || null, '::timestamptz');
    if (Object.prototype.hasOwnProperty.call(req.body, 'bundle_tag')) {
      const bundleTag = cleanText(req.body.bundle_tag);
      add(
        'metadata',
        JSON.stringify(bundleTag ? { bundle_tag: bundleTag } : { bundle_tag: null }),
        "::jsonb"
      );
      updates[updates.length - 1] = `metadata = COALESCE(metadata, '{}'::jsonb) || $${values.length}::jsonb`;
    }
    if (!updates.length) return res.status(400).json({ ok: false, error: 'No lead updates provided' });
    if (req.body.lead_status) {
      updates.push(CLOSED_LEAD_STATUSES.includes(req.body.lead_status) ? 'closed_at = COALESCE(closed_at, NOW())' : 'closed_at = NULL');
    }
    values.push(leadId);
    const updated = await db.query(
      `UPDATE leads
       SET ${updates.join(', ')}, updated_at = NOW()
       WHERE id = $${values.length}
       RETURNING *`,
      values
    );
    await addLeadActivity(db, {
      leadId,
      actorUserId: req.adminAuth?.userId || null,
      actorType: 'admin',
      activityType: 'status_change',
      oldStatus: previous.rows[0].lead_status,
      newStatus: updated.rows[0].lead_status,
      message: cleanText(req.body.note) || 'Lead updated by admin',
      metadata: { changed_fields: updates.map((item) => item.split(' = ')[0]) }
    });
    await writeAudit('crm_lead_updated', { lead_id: leadId }, adminActorId(req));
    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.delete('/leads/:id', async (req, res, next) => {
  try {
    const leadId = String(req.params.id || '');
    if (leadId.startsWith('mortgage-enquiry:')) {
      return res.status(400).json({ ok: false, error: 'Close this mortgage enquiry first so it becomes a full CRM lead, then delete it.' });
    }
    if (!/^[0-9a-f-]{36}$/i.test(leadId)) return res.status(404).json({ ok: false, error: 'Lead not found' });
    const deleted = await deleteLead(db, leadId, {
      actorUserId: req.adminAuth?.userId || null,
      note: cleanText(req.body?.note) || 'Lead deleted in CRM'
    });
    if (!deleted) return res.status(404).json({ ok: false, error: 'Lead not found or already deleted' });
    await writeAudit('crm_lead_deleted', { lead_id: leadId }, adminActorId(req));
    return res.json({ ok: true, data: { id: deleted.id, deleted_at: deleted.deleted_at } });
  } catch (error) {
    return next(error);
  }
});

router.post('/leads/:id/restore', async (req, res, next) => {
  try {
    const leadId = String(req.params.id || '');
    if (!/^[0-9a-f-]{36}$/i.test(leadId)) return res.status(404).json({ ok: false, error: 'Lead not found' });
    const restored = await restoreLead(db, leadId, {
      actorUserId: req.adminAuth?.userId || null,
      note: cleanText(req.body?.note) || 'Lead restored in CRM'
    });
    if (!restored) return res.status(404).json({ ok: false, error: 'Lead not found or not deleted' });
    await writeAudit('crm_lead_restored', { lead_id: leadId }, adminActorId(req));
    return res.json({ ok: true, data: restored });
  } catch (error) {
    return next(error);
  }
});

router.post('/leads/:id/activities', async (req, res, next) => {
  try {
    const leadId = req.params.id;
    const found = await db.query('SELECT id FROM leads WHERE id = $1 LIMIT 1', [leadId]);
    if (!found.rows.length) return res.status(404).json({ ok: false, error: 'Lead not found' });
    const activity = await addLeadActivity(db, {
      leadId,
      actorUserId: req.adminAuth?.userId || null,
      actorType: 'admin',
      activityType: cleanText(req.body.activity_type || req.body.activityType) || 'note',
      message: cleanText(req.body.message || req.body.note) || null,
      metadata: req.body.metadata && typeof req.body.metadata === 'object' ? req.body.metadata : {}
    });
    await writeAudit('crm_lead_activity_added', { lead_id: leadId, activity_id: activity?.id }, adminActorId(req));
    return res.status(201).json({ ok: true, data: activity });
  } catch (error) {
    return next(error);
  }
});

router.post('/leads/:id/tasks', async (req, res, next) => {
  try {
    const leadId = req.params.id;
    const title = cleanText(req.body.title);
    if (!title) return res.status(400).json({ ok: false, error: 'title is required' });
    const found = await db.query('SELECT id FROM leads WHERE id = $1 LIMIT 1', [leadId]);
    if (!found.rows.length) return res.status(404).json({ ok: false, error: 'Lead not found' });
    const task = await db.query(
      `INSERT INTO lead_tasks (lead_id, assigned_to_user_id, title, due_at, status, created_by_user_id)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING *`,
      [
        leadId,
        cleanText(req.body.assigned_to_user_id) || req.adminAuth?.userId || null,
        title,
        cleanText(req.body.due_at) || null,
        cleanText(req.body.status) || 'open',
        req.adminAuth?.userId || null
      ]
    );
    await addLeadActivity(db, {
      leadId,
      actorUserId: req.adminAuth?.userId || null,
      actorType: 'admin',
      activityType: 'task_created',
      message: title,
      metadata: { task_id: task.rows[0]?.id }
    });
    await writeAudit('crm_lead_task_created', { lead_id: leadId, task_id: task.rows[0]?.id }, adminActorId(req));
    return res.status(201).json({ ok: true, data: task.rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.get('/property-need-requests', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const status = cleanText(req.query.status);
    const values = [];
    const filters = [];
    if (status && status !== 'all') {
      values.push(status);
      filters.push(`pnr.status = $${values.length}`);
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const count = await db.query(`SELECT COUNT(*)::int AS total FROM property_need_requests pnr ${where}`, values);
    const total = count.rows[0]?.total || 0;
    const rows = await db.query(
      `SELECT pnr.*, c.name AS contact_name, c.email AS contact_email, c.phone AS contact_phone,
              l.id AS lead_id, l.lead_status, l.priority, l.next_follow_up_at
       FROM property_need_requests pnr
       LEFT JOIN contacts c ON c.id = pnr.contact_id
       LEFT JOIN leads l ON l.metadata->>'property_need_request_id' = pnr.id::text
       ${where}
       ORDER BY pnr.created_at DESC
       LIMIT $${values.length + 1}
       OFFSET $${values.length + 2}`,
      [...values, limit, offset]
    );
    return res.json({ ok: true, data: rows.rows, pagination: toPagination(total, page, limit) });
  } catch (error) {
    if (['42P01', '42703'].includes(error.code)) {
      return res.json({ ok: true, data: [], pagination: toPagination(0, 1, 50), provider_missing: true });
    }
    return next(error);
  }
});

router.patch('/property-need-requests/:id', async (req, res, next) => {
  try {
    const requestId = req.params.id;
    const status = cleanText(req.body.status || req.body.lead_status || req.body.leadStatus);
    const allowed = new Set(['new', 'in_review', 'agent_contacted', 'matched', 'resolved', 'closed']);
    if (!allowed.has(status)) return res.status(400).json({ ok: false, error: 'Unsupported property need status' });
    const previous = await db.query('SELECT * FROM property_need_requests WHERE id = $1 LIMIT 1', [requestId]);
    if (!previous.rows.length) return res.status(404).json({ ok: false, error: 'Property need request not found' });
    const updated = await db.query(
      `UPDATE property_need_requests
       SET status = $2,
           assigned_to_user_id = COALESCE($3, assigned_to_user_id),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [requestId, status, cleanText(req.body.assigned_to_user_id) || req.adminAuth?.userId || null]
    );
    const lead = await db.query(
      `SELECT id, lead_status FROM leads WHERE metadata->>'property_need_request_id' = $1 LIMIT 1`,
      [requestId]
    );
    if (lead.rows[0]?.id) {
      const leadStatus = ['resolved', 'closed'].includes(status) ? 'closed' : 'open';
      await db.query(
        `UPDATE leads
         SET lead_status = $2,
             lifecycle_stage = $3,
             outcome = CASE WHEN $3 = 'resolved' THEN 'resolved' ELSE outcome END,
             updated_at = NOW()
         WHERE id = $1`,
        [lead.rows[0].id, leadStatus, status]
      );
      await addLeadActivity(db, {
        leadId: lead.rows[0].id,
        actorUserId: req.adminAuth?.userId || null,
        actorType: 'admin',
        activityType: 'property_need_status_changed',
        oldStatus: previous.rows[0].status,
        newStatus: status,
        message: cleanText(req.body.note) || `Property need marked ${status}`,
        metadata: { property_need_request_id: requestId }
      });
    }
    await writeAudit('property_need_request_status_updated', {
      property_need_request_id: requestId,
      status,
      previous_status: previous.rows[0].status
    }, adminActorId(req));
    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    return next(error);
  }
});

async function buildSetupStatus() {
  const superAdmin = await safeOne(
    `SELECT COUNT(*)::int AS total,
            MAX(last_login_at) AS last_login_at
     FROM users
     WHERE role = 'super_admin'`,
    [],
    { total: 0, last_login_at: null, force_password_change: null }
  );
  const adminSecurity = await safeOne(
    `SELECT
       COUNT(*)::int AS total,
       BOOL_OR(COALESCE(mfa_enabled, false)) AS mfa_enabled,
       BOOL_OR(COALESCE(force_password_change, false)) AS force_password_change,
       MAX(last_password_change_at) AS last_password_change_at
     FROM admin_security_settings`,
    [],
    { total: 0, mfa_enabled: false, last_password_change_at: null }
  );
  const auditCount = await safeCount(
    `SELECT COUNT(*)::int AS total FROM audit_logs WHERE action ILIKE '%admin%' OR action ILIKE '%launch%'`
  );
  const migrations = await safeRows(
    `SELECT name, applied_at FROM schema_migrations
     WHERE name IN ('033_task3_engagement_crm.sql','034_task4_super_admin_alerts_payments.sql')
     ORDER BY name`
  );
  const latestProof = await safeRows(
    `SELECT DISTINCT ON (action) action, details, created_at
     FROM audit_logs
     WHERE action IN (
       'safe_property_submission_test',
       'provider_test_email',
       'provider_test_whatsapp',
       'provider_test_sms',
       'provider_test_google_places',
       'provider_test_openai_llm',
       'provider_test_payment_link',
       'provider_test_backups',
       'ai_chatbot_smoke_test',
       'alert_matching_manual_run',
       'viewing_callback_launch_test',
       'advertising_payment_launch_test',
       'support_flows_launch_test'
     )
     ORDER BY action, created_at DESC`
  );
  const proofByAction = latestProof.reduce((acc, row) => {
    acc[row.action] = {
      createdAt: row.created_at,
      details: row.details || {}
    };
    return acc;
  }, {});

  const providers = [
    ['email', 'Email'],
    ['whatsapp', 'WhatsApp'],
    ['sms', 'SMS (disabled, not used)'],
    ['media_storage', 'Media storage / Cloudflare R2'],
    ['google_places', 'Google Maps/Places'],
    ['openai_llm', 'OpenAI/LLM'],
    ['payment_link', 'Payment provider'],
    ['backups', 'Backup storage / Cloudflare R2'],
    ['public_base_url', 'PUBLIC_BASE_URL']
  ].map(([key, label]) => ({
    key,
    label,
    configured: providerConfigured(key),
    requiredEnv: providerEnvKeys(key),
    missingEnv: missingProviderEnv(key),
    diagnostic: key === 'email' ? emailProviderDiagnostic() : null,
    warnings: key === 'sms' ? smsProviderWarnings() : []
  }));
  const llmMeta = getProviderMeta();
  const counts = {
    leads: await safeCount('SELECT COUNT(*)::int AS total FROM leads'),
    listingsPending: await safeCount(`SELECT COUNT(*)::int AS total FROM properties p WHERE ${adminPendingReviewWhere('p')}`),
    listingsApproved: await safeCount("SELECT COUNT(*)::int AS total FROM properties WHERE status = 'approved'"),    listingTests: await safeCount("SELECT COUNT(*)::int AS total FROM properties WHERE source = 'admin_test'"),
    failedEmails: await safeCount("SELECT COUNT(*)::int AS total FROM email_logs WHERE status IN ('failed','provider_missing')"),
    failedWhatsApp: await safeCount(FAILED_WHATSAPP_SQL),
    failedSms: await safeCount("SELECT COUNT(*)::int AS total FROM notifications WHERE channel = 'sms' AND status IN ('failed','provider_missing')"),
    savedSearches: await safeCount("SELECT COUNT(*)::int AS total FROM saved_searches WHERE status = 'active'"),
    propertyNeedRequests: await safeCount("SELECT COUNT(*)::int AS total FROM property_need_requests"),
    unresolvedPropertyNeedRequests: await safeCount("SELECT COUNT(*)::int AS total FROM property_need_requests WHERE status NOT IN ('resolved','closed')"),
    resolvedPropertyNeedRequests: await safeCount("SELECT COUNT(*)::int AS total FROM property_need_requests WHERE status IN ('resolved','closed')"),
    alertMatches: await safeCount("SELECT COUNT(*)::int AS total FROM alert_matches"),
    viewings: await safeCount('SELECT COUNT(*)::int AS total FROM viewing_bookings'),
    callbacks: await safeCount('SELECT COUNT(*)::int AS total FROM callback_requests'),
    campaigns: await safeCount('SELECT COUNT(*)::int AS total FROM advertising_campaigns'),
    invoices: await safeCount('SELECT COUNT(*)::int AS total FROM invoices'),
    fraudReports: await safeCount('SELECT COUNT(*)::int AS total FROM report_listings'),
    mortgageEnquiries: await safeCount('SELECT COUNT(*)::int AS total FROM mortgage_enquiries'),
    locationSearches: await safeCount("SELECT COUNT(*)::int AS total FROM property_search_requests WHERE payload ? 'location' AND payload->'location' IS NOT NULL"),
    whatsappLocationSearches: await safeCount("SELECT COUNT(*)::int AS total FROM property_search_requests WHERE user_phone IS NOT NULL AND payload ? 'location' AND payload->'location' IS NOT NULL"),
    languageFallbackLogs: await safeCount("SELECT COUNT(*)::int AS total FROM whatsapp_message_logs WHERE COALESCE(fallback_used, false) = true OR fallback_reason IS NOT NULL"),
    otpFailures: await safeCount("SELECT COUNT(*)::int AS total FROM otp_attempt_logs WHERE status IN ('failed','expired','provider_missing')")
  };
  const translation = translationProviderStatus();
  const requiredSuperAdminEnv = providerEnvKeys('super_admin');
  const missingSuperAdminEnv = missingEnv(requiredSuperAdminEnv);
  const ownerActions = [];
  if (missingSuperAdminEnv.length) {
    ownerActions.push({
      title: 'Create live super_admin',
      status: 'blocked',
      missingEnv: missingSuperAdminEnv,
      command: 'npm run admin:create-super'
    });
  } else if (!Number(superAdmin.total || 0)) {
    ownerActions.push({
      title: 'Run super_admin bootstrap',
      status: 'required',
      command: 'npm run admin:create-super'
    });
  }
  providers.forEach((provider) => {
    if (!provider.configured && provider.key !== 'sms') {
      ownerActions.push({
        title: `Configure ${provider.label}`,
        status: 'provider_missing',
        missingEnv: provider.missingEnv,
        warnings: provider.warnings || []
      });
    }
  });
  ownerActions.push({
    title: 'Run proof buttons',
    status: 'required',
    command: 'Open /admin/setup-status and run safe property, provider, AI, alert, payment, and support proof actions.'
  });

  return {
    superAdmin: {
      exists: Number(superAdmin.total || 0) > 0,
      count: Number(superAdmin.total || 0),
      lastLoginAt: superAdmin.last_login_at || null,
      forcePasswordChange: adminSecurity.force_password_change === true,
      adminSecuritySettings: {
        rows: Number(adminSecurity.total || 0),
        mfaEnabled: adminSecurity.mfa_enabled === true,
        lastPasswordChangeAt: adminSecurity.last_password_change_at || null
      },
      auditLogStatus: auditCount > 0 ? 'available' : 'no_admin_audit_rows_found'
    },
    providers,
    database: {
      databaseUrlConnected: true,
      migrations033034: migrations,
      missingMigrations: ['033_task3_engagement_crm.sql', '034_task4_super_admin_alerts_payments.sql']
        .filter((name) => !migrations.some((row) => row.name === name)),
      migrationTableStatus: migrations.length ? 'readable' : 'missing_or_no_rows'
    },
    launchProof: {
      latest: proofByAction,
      counts,
      llm: {
        provider: llmMeta.provider,
        configured: Boolean(llmMeta.hasApiKey || llmMeta.baseURL)
      },
      paymentProviderConfigured: paymentProviderConfigured()
    },
    languageSystem: {
      registry: 'canonical',
      supportedLanguages: translation.supportedLanguages,
      defaultLanguage: translation.defaultLanguage,
      missingTranslationFallback: translation.fallbackMode,
      wrongLanguageGuard: 'Rukiga/Runyankole never map to Kinyarwanda; English fallback is used when unreviewed translations are missing.',
      providerStatus: translation
    },
    mediaStorage: {
      provider: mediaStorageProvider(),
      durableCloudConfigured: mediaStorageConfigured(),
      requiredEnv: providerEnvKeys('media_storage'),
      missingEnv: missingProviderEnv('media_storage'),
      publicBaseUrlConfigured: envSet('S3_PUBLIC_BASE_URL') || envSet('SUPABASE_URL'),
      productionRequirement: 'Use MEDIA_STORAGE_PROVIDER=s3 with Cloudflare R2/S3-compatible credentials for live listing and WhatsApp media.'
    },
    backupStorage: {
      provider: backupStorageProvider(),
      durableCloudConfigured: backupStorageConfigured(),
      requiredEnv: providerEnvKeys('backups'),
      missingEnv: missingProviderEnv('backups'),
      bucketConfigured: envSet('DATA_BACKUP_BUCKET'),
      productionRequirement: 'Use DATA_BACKUP_BUCKET with S3/R2 credentials so database backups, restore manifests, and AI export artifacts are not stored only on Render disk.'    },
    locationSystem: {
      geolocation: 'browser_permission_plus_manual_fallback',
      backendRadiusSearch: true,
      defaultRadiusMiles: DEFAULT_SEARCH_RADIUS_MILES,
      defaultRadiusKm: Number(DEFAULT_SEARCH_RADIUS_KM.toFixed(2)),
      ugandaBounds: 'lat -1.7..4.5, lng 29.2..35.2',
      googlePlacesConfigured: providerConfigured('google_places'),
      privacy: 'Exact listing coordinates are kept for listing moderation after consent; search analytics use rounded coordinates.'
    },
    ownerActions
  };
}

router.get('/setup-status', async (_req, res, next) => {
  try {
    return res.json({ ok: true, data: await buildSetupStatus() });
  } catch (error) {
    return next(error);
  }
});

router.get('/setup-status/resend-domain-records', async (req, res, next) => {
  try {
    const domain = cleanText(req.query.domain);
    const result = await lookupResendDomainRecords(domain);
    return res.status(result.ok ? 200 : 502).json({ ok: result.ok, data: result });
  } catch (error) {
    return next(error);
  }
});

router.post('/setup-status/provider-test', async (req, res, next) => {
  try {
    const provider = cleanText(req.body.provider || req.body.type);
    const allowed = ['email', 'whatsapp', 'sms', 'media_storage', 'google_places', 'openai_llm', 'payment_link', 'backups'];    if (!allowed.includes(provider)) {
      return res.status(400).json({ ok: false, error: 'Unsupported provider test' });
    }
    const configured = providerConfigured(provider);
    const base = {
      provider,
      configured,
      status: configured ? 'logged' : 'provider_missing',
      missingEnv: configured ? [] : missingProviderEnv(provider),
      warnings: provider === 'sms' ? smsProviderWarnings() : [],
      diagnostic: provider === 'email' ? emailProviderDiagnostic() : null
    };
    let log = null;
    if (provider === 'email') {
      let delivery = { sent: false, reason: 'email_provider_missing' };
      if (configured) {
        delivery = await sendSupportEmail({
          to: adminTestEmail(),
          subject: 'makaug email provider test',
          text: [
            'makaug email provider test.',
            'No action needed.',
            `Created: ${new Date().toISOString()}`
          ].join('\n')
        });
      }
      const deliveryStatus = configured ? notificationStatusFromDelivery(delivery) : 'provider_missing';
      log = await logEmailEvent(db, {
        eventType: 'admin_provider_test_email',
        recipientEmail: adminTestEmail(),
        recipientRole: 'admin',
        templateKey: 'provider_test_email',
        subject: 'makaug email provider test',
        status: deliveryStatus,
        provider: delivery.provider || (configured ? 'configured' : null),
        providerMessageId: delivery.id || null,
        failureReason: deliveryStatus === 'sent' || deliveryStatus === 'queued'
          ? null
          : (delivery.error || delivery.reason || delivery.setupAction || 'email_provider_test_failed'),
        sentAt: delivery.sent ? new Date() : null
      });
      await logNotification(db, {
        recipientEmail: adminTestEmail(),
        channel: 'email',
        type: 'provider_test_email',
        status: deliveryStatus,
        payloadSummary: {
          provider,
          configured,
          launch_proof: true,
          delivery_provider: delivery.provider || null,
          provider_status: delivery.status || null,
          setup_action: delivery.setupAction || null
        },
        failureReason: deliveryStatus === 'sent' || deliveryStatus === 'queued'
          ? null
          : (delivery.error || delivery.reason || delivery.setupAction || 'email_provider_test_failed'),
        sentAt: delivery.sent ? new Date() : null
      });
      base.status = deliveryStatus;
      base.deliveryChannel = 'email';
      base.deliveryProvider = delivery.provider || null;
      base.providerStatus = delivery.status || null;
      base.setupAction = delivery.setupAction || null;
      base.durationMs = delivery.durationMs || null;
      base.attemptedProviders = Array.isArray(delivery.attemptedProviders) ? delivery.attemptedProviders : [];
      base.failureReason = deliveryStatus === 'sent' || deliveryStatus === 'queued'
        ? null
        : (delivery.error || delivery.reason || delivery.setupAction || 'email_provider_test_failed');
      base.mocked = delivery.mocked === true;
    } else if (provider === 'whatsapp') {
      log = await logWhatsAppMessage(db, {
        recipientPhone: adminTestPhone(),
        templateKey: 'provider_test_whatsapp',
        messageType: 'template',
        status: configured ? 'queued' : 'provider_missing',
        failureReason: configured ? null : 'whatsapp_provider_missing'
      });
    } else if (provider === 'sms') {
      base.status = 'disabled';
      base.configured = false;
      base.deliveryChannel = 'sms';
      base.failureReason = 'sms_disabled';
      base.note = 'SMS is disabled (not used). Phone verification codes go on WhatsApp, then by email.';
      log = await logNotification(db, {
        recipientPhone: adminTestPhone(),
        channel: 'sms',
        type: 'provider_test_sms',
        status: 'skipped',
        payloadSummary: {
          provider,
          configured: false,
          launch_proof: true,
          sms_disabled: true
        },
        failureReason: 'sms_disabled'
      });
    } else if (provider === 'media_storage') {
      let canary = null;
      if (configured) {
        canary = await uploadMediaStorageCanary();
        base.status = 'uploaded';
        base.cloudRef = canary.internalRef;
        base.publicUrl = canary.publicUrl || null;
        base.bytes = canary.bytes;
        base.sha256 = canary.sha256;
      }
      log = await logNotification(db, {
        recipientEmail: adminTestEmail(),
        channel: 'in_app',
        type: 'provider_test_media_storage',
        status: configured ? base.status : 'provider_missing',
        payloadSummary: {
          provider,
          configured,
          launch_proof: true,
          cloud_ref: canary?.internalRef || null,
          public_url: canary?.publicUrl || null,
          key: canary?.key || null,
          bytes: canary?.bytes || null,
          sha256: canary?.sha256 || null
        },
        failureReason: configured ? null : 'media_storage_provider_missing'
      });
    } else if (provider === 'backups') {
      let canary = null;
      if (configured) {
        canary = await uploadBackupStorageCanary();
        base.status = 'uploaded';
        base.cloudRef = canary.internalRef;
        base.bytes = canary.bytes;
        base.sha256 = canary.sha256;
      }
      log = await logNotification(db, {
        recipientEmail: adminTestEmail(),
        channel: 'in_app',
        type: 'provider_test_backups',
        status: configured ? 'logged' : 'provider_missing',        payloadSummary: {
          provider,
          configured,
          launch_proof: true,
          cloud_ref: canary?.internalRef || null,
          bucket: canary?.bucket || null,
          key: canary?.key || null,
          bytes: canary?.bytes || null,
          sha256: canary?.sha256 || null
        },
        failureReason: configured ? null : 'backups_provider_missing'      });
    } else {
      log = await logNotification(db, {
        recipientPhone: provider === 'sms' ? adminTestPhone() : null,
        recipientEmail: provider !== 'sms' ? adminTestEmail() : null,
        channel: provider === 'sms' ? 'sms' : 'in_app',
        type: `provider_test_${provider}`,
        status: configured ? 'logged' : 'provider_missing',
        payloadSummary: { provider, configured, launch_proof: true },
        failureReason: configured ? null : `${provider}_provider_missing`
      });
    }
    await createLaunchAudit(req, `provider_test_${provider}`, {
      configured,
      log_id: log?.id || null,
      missing_env: base.missingEnv,
      cloud_ref: base.cloudRef || null
    });
    return res.json({ ok: true, data: { ...base, logId: log?.id || null } });
  } catch (error) {
    return next(error);
  }
});

router.post('/setup-status/property-submission-test', async (req, res, next) => {
  try {
    const { listing, lead, reference } = await createSafeLaunchProperty(req);
    return res.status(201).json({
      ok: true,
      data: {
        reference,
        listingId: listing.id,
        listingStatus: listing.status,
        source: listing.source,
        leadId: lead?.id || null,
        nonPublicTest: true,
        logs: {
          email: providerConfigured('email') ? 'queued' : 'provider_missing',
          whatsapp: providerConfigured('whatsapp') ? 'queued' : 'provider_missing',
          notification: 'logged'
        }
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/setup-status/ai-smoke-test', async (req, res, next) => {
  try {
    const prompts = [
      ['search_rent', 'Find me a 2 bedroom rental in Ntinda under 1.5m.'],
      ['search_student', 'I need student accommodation near Makerere.'],
      ['create_alert', 'Save this search and alert me.'],
      ['book_viewing', 'Book a viewing.'],
      ['request_callback', 'Request a callback.'],
      ['list_property_whatsapp', 'I want to list property on WhatsApp.'],
      ['report_fraud', 'I think this listing is fraud.'],
      ['ask_mortgage', 'Can I get mortgage help?'],
      ['advertiser_interest', 'I want to advertise on makaug.'],
      ['language_change', 'Use Luganda.'],
      ['human_handoff', 'I need a human.']
    ];
    const llmMeta = getProviderMeta();
    const configured = providerConfigured('openai_llm');
    const results = [];
    for (const [intent, prompt] of prompts) {
      const lead = ['book_viewing', 'request_callback', 'list_property_whatsapp', 'report_fraud', 'ask_mortgage', 'advertiser_interest', 'human_handoff'].includes(intent)
        ? await createLead(db, {
          source: 'ai_admin_smoke_test',
          leadType: intent,
          category: 'ai_chatbot',
          contact: {
            name: 'makaug AI Smoke Test',
            email: adminTestEmail(),
            phone: adminTestPhone(),
            roleType: 'admin_test'
          },
          message: prompt,
          metadata: { launch_proof: true, intent, provider_configured: configured }
        })
        : null;
      await logNotification(db, {
        recipientEmail: adminTestEmail(),
        channel: 'in_app',
        type: 'ai_chatbot_smoke_prompt',
        status: configured ? 'logged' : 'provider_missing',
        relatedLeadId: lead?.id || null,
        payloadSummary: { prompt, intent, launch_proof: true, provider: llmMeta.provider },
        failureReason: configured ? null : 'llm_provider_missing'
      });
      results.push({
        prompt,
        intent,
        safeResponse: configured ? 'provider configured; prompt logged for smoke execution' : 'LLM provider missing; safe provider-missing state logged',
        leadId: lead?.id || null
      });
    }
    await createLaunchAudit(req, 'ai_chatbot_smoke_test', {
      configured,
      provider: llmMeta.provider,
      prompts: prompts.length,
      actionable_leads: results.filter((item) => item.leadId).length
    });
    return res.json({ ok: true, data: { configured, provider: llmMeta.provider, results } });
  } catch (error) {
    return next(error);
  }
});

router.post('/setup-status/run-alert-matcher', async (req, res, next) => {
  try {
    const { listing, reference } = await createSafeLaunchProperty(req, {
      title: `Launch proof alert listing ${buildListingReference()}`
    });
    const savedSearch = await db.query(
      `INSERT INTO saved_searches (
         phone, category, filters, label, location, min_price, max_price,
         alert_frequency, alert_channels, created_from, status
       )
       VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7,$8,$9::jsonb,$10,$11)
       RETURNING *`,
      [
        adminTestPhone(),
        listing.listing_type,
        JSON.stringify({ district: listing.district, area: listing.area, launch_proof: true }),
        `Launch proof alert ${reference}`,
        listing.area,
        0,
        Number(listing.price || 0) + 1,
        'instant',
        JSON.stringify(['in_app', 'email']),
        'admin_setup_status',
        'active'
      ]
    );
    const result = await matchListingToSavedSearches(db, listing);
    const summary = await getAlertSummary(db);
    await createLaunchAudit(req, 'alert_matching_manual_run', {
      listing_id: listing.id,
      saved_search_id: savedSearch.rows[0]?.id,
      matches_created: result?.created || 0,
      duplicates: result?.duplicates || 0
    });
    return res.json({
      ok: true,
      data: {
        listingId: listing.id,
        savedSearchId: savedSearch.rows[0]?.id,
        reference,
        matcher: result,
        summary
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/setup-status/viewing-callback-test', async (req, res, next) => {
  try {
    const { listing, reference } = await createSafeLaunchProperty(req, { title: `Launch proof viewing ${buildListingReference()}` });
    await db.query(
      `INSERT INTO viewing_configs (
         listing_id, accepts_viewings, booking_mode, manager_type, contact_method,
         available_days, available_time_windows, public_instructions
       )
       VALUES ($1,true,'request','owner','whatsapp',$2::jsonb,$3::jsonb,$4)
       ON CONFLICT (listing_id) DO UPDATE
       SET accepts_viewings = true, booking_mode = 'request', updated_at = NOW()`,
      [listing.id, JSON.stringify(['monday', 'tuesday']), JSON.stringify(['09:00-12:00']), 'Launch proof viewing config']
    );
    const viewingLead = await createLead(db, {
      source: 'admin_viewing_test',
      leadType: 'viewing',
      listingId: listing.id,
      contact: { name: 'Launch Viewing Test', email: adminTestEmail(), phone: adminTestPhone(), roleType: 'property_finder' },
      message: `Launch viewing proof for ${reference}`,
      metadata: { launch_proof: true, reference }
    });
    const booking = await db.query(
      `INSERT INTO viewing_bookings (
         listing_id, name, phone, email, preferred_date, preferred_time, contact_method, message, source, lead_id
       )
       VALUES ($1,$2,$3,$4,CURRENT_DATE + INTERVAL '2 days',$5,$6,$7,$8,$9)
       RETURNING *`,
      [listing.id, 'Launch Viewing Test', adminTestPhone(), adminTestEmail(), '10:00', 'whatsapp', `Launch viewing proof ${reference}`, 'admin_setup_status', viewingLead?.id || null]
    );
    const callbackLead = await createLead(db, {
      source: 'admin_callback_test',
      leadType: 'callback',
      listingId: listing.id,
      contact: { name: 'Launch Callback Test', email: adminTestEmail(), phone: adminTestPhone(), roleType: 'property_finder' },
      message: `Launch callback proof for ${reference}`,
      metadata: { launch_proof: true, reference }
    });
    const callback = await db.query(
      `INSERT INTO callback_requests (
         listing_id, name, phone, email, preferred_callback_time, contact_method, message, source, lead_id
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [listing.id, 'Launch Callback Test', adminTestPhone(), adminTestEmail(), 'Tomorrow morning', 'whatsapp', `Launch callback proof ${reference}`, 'admin_setup_status', callbackLead?.id || null]
    );
    await logNotification(db, {
      recipientEmail: adminTestEmail(),
      channel: 'in_app',
      type: 'viewing_callback_launch_test',
      status: 'logged',
      relatedListingId: listing.id,
      relatedLeadId: viewingLead?.id || callbackLead?.id || null,
      payloadSummary: { reference, booking_id: booking.rows[0]?.id, callback_id: callback.rows[0]?.id }
    });
    await createLaunchAudit(req, 'viewing_callback_launch_test', {
      listing_id: listing.id,
      booking_id: booking.rows[0]?.id,
      callback_id: callback.rows[0]?.id
    });
    return res.json({
      ok: true,
      data: {
        reference,
        listingId: listing.id,
        viewingBookingId: booking.rows[0]?.id,
        callbackRequestId: callback.rows[0]?.id,
        viewingLeadId: viewingLead?.id || null,
        callbackLeadId: callbackLead?.id || null
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/setup-status/advertising-payment-test', async (req, res, next) => {
  try {
    const stamp = launchTimestamp();
    const campaign = await db.query(
      `INSERT INTO advertising_campaigns (
         advertiser_name, advertiser_email, advertiser_phone, campaign_name,
         package_key, package_label, placements, target_locations, target_listing_types,
         audience_segments, creative_status, creative_brief, quoted_amount_ugx,
         payment_status, status
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12,$13,$14,$15)
       RETURNING *`,
      [
        'makaug Launch Proof Advertiser',
        adminTestEmail(),
        adminTestPhone(),
        `Launch proof campaign ${stamp}`,
        'featured_property_boost',
        'Featured property boost',
        JSON.stringify(['homepage', 'category']),
        JSON.stringify(['Kampala']),
        JSON.stringify(['sale']),
        JSON.stringify(['buyers']),
        'brief_needed',
        'Admin-only launch proof campaign.',
        100000,
        'invoiced',
        'awaiting_payment'
      ]
    );
    const invoiceNumber = `MK-INV-${stamp}`;
    const invoice = await db.query(
      `INSERT INTO invoices (
         campaign_id, invoice_number, amount, currency, status, payment_method, payment_provider, due_date
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,CURRENT_DATE + INTERVAL '7 days')
       RETURNING *`,
      [campaign.rows[0].id, invoiceNumber, 100000, 'UGX', 'pending_payment', 'manual', paymentProviderConfigured() ? 'configured_provider' : 'manual']
    );
    const paymentLink = await db.query(
      `INSERT INTO payment_links (
         provider, amount, currency, purpose, related_campaign_id, invoice_id,
         status, provider_reference, checkout_url, expires_at
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW() + INTERVAL '7 days')
       RETURNING *`,
      [
        paymentProviderConfigured() ? 'configured_provider' : 'manual',
        100000,
        'UGX',
        'campaign',
        campaign.rows[0].id,
        invoice.rows[0].id,
        paymentProviderConfigured() ? 'created' : 'provider_missing',
        invoiceNumber,
        process.env.PAYMENT_LINK_BASE_URL ? `${process.env.PAYMENT_LINK_BASE_URL.replace(/\/$/, '')}/${invoiceNumber}` : null
      ]
    );
    const paid = await markInvoicePaidManually(db, {
      invoiceId: invoice.rows[0].id,
      adminUserId: req.adminAuth?.userId || null,
      reason: 'Launch proof manual payment fallback',
      reference: `MANUAL-${stamp}`,
      req
    });
    await createLaunchAudit(req, 'advertising_payment_launch_test', {
      campaign_id: campaign.rows[0].id,
      invoice_id: invoice.rows[0].id,
      payment_link_id: paymentLink.rows[0]?.id,
      provider_configured: paymentProviderConfigured()
    });
    return res.json({
      ok: true,
      data: {
        campaignId: campaign.rows[0].id,
        invoiceId: invoice.rows[0].id,
        paymentLinkId: paymentLink.rows[0]?.id,
        invoiceStatus: paid.status,
        providerConfigured: paymentProviderConfigured(),
        manualFallbackAudited: true
      }
    });
  } catch (error) {
    return next(error);
  }
});

async function loadUgandaBacklogRecoveryRows() {
  const result = await db.query(
    `SELECT p.*
       FROM properties p
      WHERE ${adminActionableReviewQueueWhere('p')}
      ORDER BY p.created_at ASC`
  );
  return result.rows;
}

router.get('/backlog-recovery/recount', async (_req, res, next) => {
  try {
    const [rows, agentDiagnostics] = await Promise.all([
      loadUgandaBacklogRecoveryRows(),
      db.query(
        `SELECT
           COUNT(*) FILTER (WHERE p.agent_id IS NOT NULL)::int AS linked_total,
           COUNT(*) FILTER (WHERE p.agent_id IS NOT NULL AND p.status = 'approved')::int AS linked_approved,
           COUNT(*) FILTER (WHERE p.agent_id IS NOT NULL AND p.status <> 'approved')::int AS linked_not_live,
           COUNT(*) FILTER (WHERE p.lister_type = 'agent' AND p.agent_id IS NULL)::int AS agent_lister_missing_profile_link,
           COUNT(*) FILTER (WHERE p.agent_id IS NOT NULL AND a.id IS NULL)::int AS orphaned_agent_links,
           COUNT(*) FILTER (WHERE p.agent_id IS NOT NULL AND COALESCE(a.status, '') <> 'approved')::int AS linked_to_unapproved_agent,
           COUNT(*) FILTER (WHERE p.agent_id IS NOT NULL AND a.status = 'approved' AND p.status = 'approved')::int AS healthy_live_agent_listings
         FROM properties p
         LEFT JOIN agents a ON a.id = p.agent_id`
      )
    ]);
    return res.json({
      ok: true,
      marker: RECOVERY_MARKER,
      data: {
        ...recountBacklog(rows),
        agent_listing_diagnostics: agentDiagnostics.rows[0] || {},
        agent_listing_diagnosis_only: true,
        agent_listing_mutations_performed: 0,
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/backlog-recovery/sample', async (req, res, next) => {
  try {
    const allowedBuckets = new Set(['missing_price', 'missing_location', 'junk_title', 'category_ambiguous', 'district_only', 'student']);
    const bucket = cleanText(req.query.bucket || 'missing_price').toLowerCase();
    if (!allowedBuckets.has(bucket)) return res.status(400).json({ ok: false, error: 'Unknown recovery bucket.' });
    const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 50));
    const districtOnlyPolicy = cleanText(req.query.district_only_policy || 'hold').toLowerCase();
    if (!['hold', 'release'].includes(districtOnlyPolicy)) {
      return res.status(400).json({ ok: false, error: 'district_only_policy must be hold or release.' });
    }
    const rows = await loadUgandaBacklogRecoveryRows();
    const selected = rows.filter((row) => recordBuckets(row)[bucket]).slice(0, limit);
    return res.json({
      ok: true,
      marker: RECOVERY_MARKER,
      data: selected.map((row) => buildBacklogRecoveryProposal(row, { districtOnlyPolicy })),
      meta: {
        bucket,
        sample_size: selected.length,
        requested_limit: limit,
        district_only_policy: districtOnlyPolicy,
        proposals_only: true,
        rows_updated: 0,
        rows_published: 0,
        students_excluded_from_automation: true,
        rejected_deleted_untouched: true,
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/backlog-recovery/proposal/:id', async (req, res, next) => {
  try {
    const result = await db.query('SELECT * FROM properties WHERE id = $1 LIMIT 1', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ ok: false, error: 'Listing not found.' });
    const row = result.rows[0];
    const districtOnlyPolicy = cleanText(req.query.district_only_policy || 'hold').toLowerCase();
    return res.json({
      ok: true,
      marker: RECOVERY_MARKER,
      data: buildBacklogRecoveryProposal(row, { districtOnlyPolicy }),
      meta: { proposals_only: true, rows_updated: 0, rows_published: 0 },
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/setup-status/support-flow-test', async (req, res, next) => {
  try {
    const stamp = launchTimestamp();
    const mortgage = await createLead(db, {
      source: 'admin_mortgage_test',
      leadType: 'mortgage',
      category: 'mortgage_help',
      budget: 100000000,
      contact: { name: 'Launch Mortgage Test', email: adminTestEmail(), phone: adminTestPhone(), roleType: 'mortgage' },
      message: 'Launch proof mortgage help request.',
      metadata: { launch_proof: true, stamp }
    });
    const mortgageRow = await db.query(
      `INSERT INTO mortgage_enquiries (user_phone, property_price, property_purpose, deposit_percent, term_years, household_income, payload)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)
       RETURNING id`,
      [adminTestPhone(), 150000000, 'home_purchase', 20, 20, 4500000, JSON.stringify({ launch_proof: true, lead_id: mortgage?.id || null })]
    ).catch(() => ({ rows: [] }));
    const help = await createLead(db, {
      source: 'admin_help_test',
      leadType: 'help_request',
      category: 'support',
      contact: { name: 'Launch Help Test', email: adminTestEmail(), phone: adminTestPhone(), roleType: 'support' },
      message: 'Launch proof help request.',
      metadata: { launch_proof: true, stamp }
    });
    const career = await createLead(db, {
      source: 'admin_careers_test',
      leadType: 'career_interest',
      category: 'field_agent',
      contact: { name: 'Launch Career Test', email: adminTestEmail(), phone: adminTestPhone(), roleType: 'career' },
      message: 'Launch proof careers request.',
      metadata: { launch_proof: true, role_interest: 'field_agent', stamp }
    });
    const fraud = await createLead(db, {
      source: 'admin_fraud_test',
      leadType: 'fraud_report',
      category: 'fraud',
      contact: { name: 'Launch Fraud Test', email: adminTestEmail(), phone: adminTestPhone(), roleType: 'fraud_reporter' },
      message: 'Launch proof fraud report.',
      metadata: { launch_proof: true, stamp }
    });
    const report = await db.query(
      `INSERT INTO report_listings (property_reference, reason, details, reporter_contact, status)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING *`,
      [`LAUNCH-${stamp}`, 'launch proof', 'Admin-only fraud report proof.', adminTestEmail(), 'open']
    );
    for (const [eventType, lead] of [
      ['mortgage_help_requested', mortgage],
      ['help_request_submitted', help],
      ['careers_request_submitted', career],
      ['fraud_report_submitted', fraud]
    ]) {
      await logEmailEvent(db, {
        eventType,
        recipientEmail: adminTestEmail(),
        recipientRole: 'admin',
        templateKey: eventType,
        subject: `makaug ${eventType.replace(/_/g, ' ')}`,
        status: providerConfigured('email') ? 'queued' : 'provider_missing',
        provider: providerConfigured('email') ? 'configured' : null,
        relatedLeadId: lead?.id || null,
        relatedMortgageLeadId: eventType === 'mortgage_help_requested' ? (mortgageRow.rows[0]?.id || null) : null,
        failureReason: providerConfigured('email') ? null : 'email_provider_missing'
      });
      await logNotification(db, {
        recipientEmail: adminTestEmail(),
        channel: 'in_app',
        type: eventType,
        status: 'logged',
        relatedLeadId: lead?.id || null,
        payloadSummary: { launch_proof: true, stamp }
      });
    }
    await createLaunchAudit(req, 'support_flows_launch_test', {
      mortgage_lead_id: mortgage?.id || null,
      mortgage_enquiry_id: mortgageRow.rows[0]?.id || null,
      help_lead_id: help?.id || null,
      career_lead_id: career?.id || null,
      fraud_lead_id: fraud?.id || null,
      report_id: report.rows[0]?.id || null
    });
    return res.json({
      ok: true,
      data: {
        mortgageLeadId: mortgage?.id || null,
        mortgageEnquiryId: mortgageRow.rows[0]?.id || null,
        helpLeadId: help?.id || null,
        careerLeadId: career?.id || null,
        fraudLeadId: fraud?.id || null,
        fraudReportId: report.rows[0]?.id || null
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/alerts', async (_req, res, next) => {
  try {
    const summary = await getAlertSummary(db);
    return res.json({ ok: true, data: summary });
  } catch (error) {
    return next(error);
  }
});

router.post('/alerts/:id/retry', async (req, res, next) => {
  try {
    const alert = await db.query(
      `UPDATE alert_matches
       SET status = 'pending',
           failure_reason = NULL
       WHERE id = $1
       RETURNING *`,
      [req.params.id]
    );
    if (!alert.rows.length) return res.status(404).json({ ok: false, error: 'Alert match not found' });
    await writeAudit('alert_retry_requested', { alert_match_id: req.params.id }, adminActorId(req));
    return res.json({ ok: true, data: alert.rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.post('/payments/invoices/:id/manual-paid', async (req, res, next) => {
  try {
    const invoice = await markInvoicePaidManually(db, {
      invoiceId: req.params.id,
      adminUserId: req.adminAuth?.userId || null,
      reason: cleanText(req.body.reason),
      reference: cleanText(req.body.reference || req.body.payment_reference),
      req
    });
    return res.json({ ok: true, data: invoice });
  } catch (error) {
    return res.status(error.status || 500).json({ ok: false, error: error.message || 'Manual payment update failed' });
  }
});

router.post('/notifications/:id/retry', async (req, res, next) => {
  try {
    const result = await retryNotification(db, {
      id: req.params.id,
      adminUserId: req.adminAuth?.userId || null,
      req
    });
    return res.json({ ok: true, data: result });
  } catch (error) {
    return res.status(error.status || 500).json({ ok: false, error: error.message || 'Notification retry failed' });
  }
});

router.post('/emails/:id/retry', async (req, res, next) => {
  try {
    const result = await retryEmailLog(db, {
      id: req.params.id,
      adminUserId: req.adminAuth?.userId || null,
      req
    });
    return res.json({ ok: true, data: result });
  } catch (error) {
    return res.status(error.status || 500).json({ ok: false, error: error.message || 'Email retry failed' });
  }
});

router.post('/whatsapp-message-logs/:id/retry', async (req, res, next) => {
  try {
    const result = await retryWhatsAppLog(db, {
      id: req.params.id,
      adminUserId: req.adminAuth?.userId || null,
      req
    });
    return res.json({ ok: true, data: result });
  } catch (error) {
    return res.status(error.status || 500).json({ ok: false, error: error.message || 'WhatsApp retry failed' });
  }
});

// ---------------------------------------------------------------------------
// Agent weekly performance reports: generate, edit, preview, send via WhatsApp
// ---------------------------------------------------------------------------

// Reports go out from the makaug WhatsApp number through the WAHA bridge. The
// bridge only claims whitelisted sources (OUTBOX_ALLOWED_SOURCES, default
// "whatsapp_runtime,whatsapp_missed_call"), so reports ride the runtime source
// unless AGENT_REPORT_WHATSAPP_SOURCE names one the bridge has been told to allow.
/**
 * The source staff replies are queued under.
 *
 * It has to be one the WhatsApp bridge claims from the outbox
 * (OUTBOX_ALLOWED_SOURCES, default whatsapp_runtime,whatsapp_missed_call),
 * or the reply is stored, reported as queued, and never delivered.
 */
function whatsappReplyBridgeSource() {
  return String(process.env.WHATSAPP_REPLY_BRIDGE_SOURCE || 'whatsapp_runtime').trim().toLowerCase()
    || 'whatsapp_runtime';
}

function agentReportWhatsappSource() {
  return String(process.env.AGENT_REPORT_WHATSAPP_SOURCE || 'whatsapp_runtime').trim().toLowerCase() || 'whatsapp_runtime';
}

function agentReportPayload(report) {
  return {
    report,
    whatsapp_text: agentWeeklyReports.buildWhatsAppReportMessage(report),
    whatsapp_caption: agentWeeklyReports.buildWhatsAppCardCaption(report),
    card_url: agentReportCards.reportCardUrl(report, agentWeeklyReports.siteUrl()),
    video_url: agentReportVideos.isVideoRenderingAvailable() ? agentReportVideos.reportVideoUrl(report, agentWeeklyReports.siteUrl()) : '',
    video_error: agentReportVideos.lastVideoError(report.id)
  };
}

// The agent gets the visual first, then the full report as text: most agents
// read WhatsApp rather than the portal, so the message has to stand alone.
async function deliverAgentReportWhatsapp({ to, text, actor, reportId, preview, cardUrl = '', videoUrl = '', caption = '' }) {
  const mode = getWhatsappDeliveryMode();
  const source = agentReportWhatsappSource();
  // Key the bridge's duplicate guard on the report itself, so a report that has
  // been edited (or a preview asked for again) is not swallowed as a repeat.
  const dedupeBase = `agent_report:${reportId}:${preview ? `preview:${Date.now()}` : 'final'}`;
  const metadata = { message_kind: 'agent_weekly_report', agent_weekly_report_id: reportId, preview: Boolean(preview) };
  if (mode === 'web_bridge' || isWhatsappWebBridgeEnabled()) {
    const queued = await queueWhatsappWebBridgeMessage({
      recipient: to,
      text: (videoUrl || cardUrl) && caption ? caption : text,
      mediaUrl: videoUrl || cardUrl,
      mediaType: videoUrl ? 'video' : cardUrl ? 'image' : 'text',
      source,
      actorId: actor,
      metadata: { ...metadata, card: Boolean(cardUrl), video: Boolean(videoUrl), reply_dedupe_key: `${dedupeBase}:media` }
    });
    let fullTextId = null;
    if ((videoUrl || cardUrl) && text) {
      const queuedText = await queueWhatsappWebBridgeMessage({
        recipient: to, text, source, actorId: actor, metadata: { ...metadata, part: 'full_report', reply_dedupe_key: `${dedupeBase}:text` }
      });
      fullTextId = queuedText?.id || null;
    }
    return { sent: false, queued: true, provider: 'whatsapp_web_bridge', id: queued?.id || null, full_text_id: fullTextId };
  }
  const delivery = await sendWhatsAppText({ to, body: text });
  if (!delivery.sent && isWhatsappWebBridgeEnabled()) {
    const queued = await queueWhatsappWebBridgeMessage({
      recipient: to, text, source, actorId: actor, metadata: { ...metadata, fallback_from: delivery.provider || 'provider' }
    });
    return { sent: false, queued: true, provider: 'whatsapp_web_bridge', id: queued?.id || null };
  }
  return delivery;
}

router.get('/agent-reports/agents', async (req, res, next) => {
  try {
    const rows = await agentWeeklyReports.searchAgents(cleanText(req.query.q || ''), req.query.limit);
    return res.json({ ok: true, data: rows });
  } catch (error) {
    return next(error);
  }
});

router.get('/agent-reports', async (req, res, next) => {
  try {
    const week = agentWeeklyReports.resolveReportWeek(cleanText(req.query.week_start || ''));
    const rows = await agentWeeklyReports.listReports({ weekStart: week.weekStart, status: cleanText(req.query.status || '') });
    return res.json({ ok: true, data: rows, meta: { week_start: week.weekStart, week_end: week.weekEnd } });
  } catch (error) {
    return next(error);
  }
});

router.get('/agent-reports/:id', async (req, res, next) => {
  try {
    const report = await agentWeeklyReports.getReportById(req.params.id);
    if (!report) return res.status(404).json({ ok: false, error: 'Report not found' });
    return res.json({ ok: true, data: agentReportPayload(report) });
  } catch (error) {
    return next(error);
  }
});

router.post('/agent-reports/generate', async (req, res, next) => {
  try {
    const body = req.body || {};
    const agent = await agentWeeklyReports.findAgent({
      agentId: cleanText(body.agent_id || ''),
      agentNumber: cleanText(body.agent_number || '')
    });
    if (!agent) return res.status(404).json({ ok: false, error: 'Agent not found — use the agent ID (MKA-AG-…) or pick from the list' });
    const report = await agentWeeklyReports.generateReport({
      agentId: agent.id,
      weekStart: cleanText(body.week_start || ''),
      actor: adminActorId(req),
      refreshNumbers: body.refresh_numbers === true
    });
    return res.status(201).json({ ok: true, data: agentReportPayload(report) });
  } catch (error) {
    return next(error);
  }
});

router.patch('/agent-reports/:id', async (req, res, next) => {
  try {
    const body = req.body || {};
    const report = await agentWeeklyReports.updateReport(req.params.id, {
      metrics: body.metrics && typeof body.metrics === 'object' ? body.metrics : undefined,
      previous_metrics: body.previous_metrics && typeof body.previous_metrics === 'object' ? body.previous_metrics : undefined,
      top_listings: Array.isArray(body.top_listings) ? body.top_listings : undefined,
      top_countries: Array.isArray(body.top_countries) ? body.top_countries : undefined,
      insights: Array.isArray(body.insights) ? body.insights : undefined,
      next_steps: Array.isArray(body.next_steps) ? body.next_steps : undefined,
      social_views: body.social_views && typeof body.social_views === 'object' ? body.social_views : undefined,
      status: cleanText(body.status || '') || undefined
    }, adminActorId(req));
    return res.json({ ok: true, data: agentReportPayload(report) });
  } catch (error) {
    return next(error);
  }
});

// What a new agent's welcome will say, message by message, before it is sent.
/**
 * Who the assistant asks for a photo and an ID (agentPhotoIdAskService, 2 Jan
 * 2027). GET lists every approved agent with one missing and whether they are
 * due, with the words; nobody is written to. POST { skip_agent_id } takes one
 * agent out for good.
 */
router.get('/agent-photo-id-ask', async (req, res, next) => {
  try {
    const service = require('../services/agentPhotoIdAskService');
    const result = await service.runAgentPhotoIdAsk(db, { dryRun: true, limit: 200, isTeamNumber: require('./whatsapp').isTeamNumber });
    return res.json({ ok: true, data: result.list, meta: { due: result.list.filter((row) => row.due).length, asking_hours: service.askingHours() } });
  } catch (error) {
    return next(error);
  }
});

router.post('/agent-photo-id-ask', async (req, res, next) => {
  try {
    const agentId = cleanText(req.body?.skip_agent_id);
    if (!/^[0-9a-f-]{36}$/i.test(agentId)) return res.status(400).json({ ok: false, error: 'Say which agent is not to be asked (skip_agent_id)' });
    const agent = (await db.query('SELECT id FROM agents WHERE id = $1::uuid', [agentId])).rows[0];
    if (!agent) return res.status(404).json({ ok: false, error: 'Agent not found' });
    await require('../services/agentPhotoIdAskService').neverAsk(db, agentId, { by: adminActorId(req) });
    return res.json({ ok: true, data: { agent_id: agentId, asked: false, never: true } });
  } catch (error) {
    return next(error);
  }
});

router.get('/agent-welcome/:agentId', async (req, res, next) => {
  try {
    const pack = await agentWelcome.buildWelcomePack(cleanText(req.params.agentId));
    const number = String(pack.agent.whatsapp || pack.agent.phone || '').replace(/\D+/g, '');
    const [lang, inChat, byHand] = await Promise.all([agentFilmLanguageFor(number), agentIsInChat(number), handSentWelcomeFee(pack.agent.id)]);
    const feeDue = revenue.agentFeeRequired(pack.agent);
    // The messages "Send to agent" would send them now.
    const built = await buildAgentWelcomeMessages(pack, { lang, sampleFee: byHand.payMessage });
    const schedule = agentWelcome.welcomeSchedule({ now: new Date(), inChat });
    return res.json({
      ok: true,
      data: {
        agent: pack.agent,
        greeting_name: agentGreetingName(pack.agent),
        listings: pack.listings,
        profile_url: pack.profile_url,
        messages: built.messages,
        terms_accepted: built.terms_accepted,
        fee_due: feeDue,
        pay_message: byHand.payMessage,
        pay_message_off: feeDue && !byHand.payMessage ? byHand.reason : '',
        welcomed_at: byHand.agent?.welcome_sent_at || null,
        language: lang || 'en',
        held_until: schedule.held_until
      }
    });
  } catch (error) {
    return next(error);
  }
});

// Lead handoff preview: send the exact WhatsApp a lister/agent receives for a
// new lead to a phone of the admin's choosing (their own), using a live listing
// and sample enquirer details. Goes out on the same bridge source as real
// handoffs, so it proves the whole path.
router.post('/lead-handoff/preview', async (req, res, next) => {
  try {
    const to = cleanText(req.body.to || req.body.phone);
    if (!to || to.replace(/\D/g, '').length < 9) return res.status(400).json({ ok: false, error: 'A phone number to send the preview to is required' });
    const kind = ['enquiry', 'viewing', 'callback', 'whatsapp_bot'].includes(cleanText(req.body.kind)) ? cleanText(req.body.kind) : 'enquiry';
    let listing = null;
    if (req.body.listing_id) listing = await leadHandoff.loadListingContact(db, cleanText(req.body.listing_id));
    if (!listing) {
      const latest = await db.query(
        `SELECT id FROM properties WHERE LOWER(COALESCE(status, '')) IN ('approved', 'live', 'published')
          ORDER BY created_at DESC LIMIT 1`
      );
      listing = latest.rows[0] ? await leadHandoff.loadListingContact(db, latest.rows[0].id) : null;
    }
    if (!listing) return res.status(404).json({ ok: false, error: 'No live listing to use for the preview' });
    const seeker = {
      name: cleanText(req.body.seeker_name) || 'Grace Namata',
      phone: cleanText(req.body.seeker_phone) || '0772 000 000',
      email: cleanText(req.body.seeker_email) || 'grace@example.com'
    };
    const body = leadHandoff.buildListerMessage({
      kind,
      listing,
      seeker,
      message: cleanText(req.body.message) || 'Hello, is this still available? Can I view it on Saturday morning?',
      extra: { preferred_date: cleanText(req.body.preferred_date) || null, preferred_time: cleanText(req.body.preferred_time) || null, preferred_callback_time: cleanText(req.body.preferred_callback_time) || null }
    });
    const delivery = await leadHandoff.deliverWhatsapp({ to, body, kind: `preview_${kind}`, leadId: null, nonce: Date.now() });
    await writeAudit('lead_handoff_preview_sent', { to_masked: `${to.replace(/\D/g, '').slice(0, 4)}***`, kind, listing_id: listing.id, status: delivery.status }, adminActorId(req));
    return res.json({ ok: ['queued', 'sent', 'simulated'].includes(delivery.status), data: { delivery, text: body } });
  } catch (error) {
    return next(error);
  }
});

// "How to post on WhatsApp" broadcast to approved agents.
// GET: who it would go to and the exact words. POST preview: one number only.
// POST send: every approved agent not already sent it; needs confirm=SEND_TO_ALL_AGENTS.
router.get('/agent-broadcast/how-to-post', async (req, res, next) => {
  try {
    const all = await agentHowToPost.listRecipients(db, { excludeKeys: leadHandoff.makaugOwnNumbers() });
    const sent = await agentHowToPost.alreadySentAgentIds(db);
    return res.json({
      ok: true,
      data: {
        video_url: agentHowToPost.videoUrl(),
        caption: agentHowToPost.buildCaption({ name: 'Grace' }),
        message: agentHowToPost.buildMessage({ name: 'Grace' }),
        recipients: all.map((r) => ({ id: r.id, name: r.name, number_masked: `${r.number.slice(0, 5)}***${r.number.slice(-2)}`, already_sent: sent.has(String(r.id)) })),
        to_send: all.filter((r) => !sent.has(String(r.id))).length
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/agent-broadcast/how-to-post/preview', async (req, res, next) => {
  try {
    const to = String(req.body?.to || '').replace(/\D+/g, '');
    if (to.length < 9) return res.status(400).json({ ok: false, error: 'A number to send the preview to is required' });
    const queued = await agentHowToPost.queueFor({
      queue: queueWhatsappWebBridgeMessage,
      to,
      name: cleanText(req.body?.name) || 'Arthur',
      preview: true,
      source: agentReportWhatsappSource(),
      actorId: adminActorId(req),
      nonce: Date.now()
    });
    await writeAudit('agent_how_to_post_preview_sent', { to_masked: `${to.slice(0, 4)}***`, ...queued }, adminActorId(req));
    return res.json({ ok: true, data: { to, queued, video_url: agentHowToPost.videoUrl() } });
  } catch (error) {
    return next(error);
  }
});

// Re-send the "new property from an agent" alerts already sent today to one
// number (e.g. Ronald, when he is added after the first alerts went out).
router.post('/agent-property-alerts/replay', async (req, res, next) => {
  try {
    const to = String(req.body?.to || '').replace(/\D+/g, '');
    if (to.length < 9) return res.status(400).json({ ok: false, error: 'A number to send to is required' });
    const hours = Math.min(72, Math.max(1, Number(req.body?.hours) || 24));
    const rows = (await db.query(
      `SELECT DISTINCT ON (payload->>'text') payload->>'text' AS text, MIN(created_at) OVER (PARTITION BY payload->>'text') AS first_at
         FROM outbound_message_queue
        WHERE metadata->>'message_kind' IN ('lead_handoff_agent_property_submitted', 'lead_handoff_agent_property_submitted_contact')
          AND created_at >= NOW() - ($1::text || ' hours')::interval
        ORDER BY payload->>'text', created_at ASC`,
      [String(hours)]
    )).rows.sort((a, b) => new Date(a.first_at) - new Date(b.first_at));
    const results = [];
    for (let i = 0; i < rows.length; i += 1) {
      const delivery = await leadHandoff.deliverWhatsapp({ to, body: rows[i].text, kind: 'agent_property_alert_replay', leadId: null, nonce: `${Date.now()}-${i}` });
      results.push(delivery.status);
    }
    await writeAudit('agent_property_alerts_replayed', { to_masked: `${to.slice(0, 5)}***`, count: rows.length }, adminActorId(req));
    return res.json({ ok: true, data: { sent: results.filter((s) => ['queued', 'sent', 'simulated'].includes(s)).length, total: rows.length } });
  } catch (error) {
    return next(error);
  }
});

router.post('/agent-broadcast/how-to-post/send', async (req, res, next) => {
  try {
    if (cleanText(req.body?.confirm) !== 'SEND_TO_ALL_AGENTS') {
      return res.status(400).json({ ok: false, error: 'Add confirm: "SEND_TO_ALL_AGENTS" to send to every approved agent' });
    }
    const all = await agentHowToPost.listRecipients(db, { excludeKeys: leadHandoff.makaugOwnNumbers() });
    const sent = await agentHowToPost.alreadySentAgentIds(db);
    const only = Array.isArray(req.body?.agent_ids) ? new Set(req.body.agent_ids.map(String)) : null;
    const greetNames = req.body?.greet_names && typeof req.body.greet_names === 'object' ? req.body.greet_names : {};
    // Whatever name we greet them by here is the name the bot uses from now on.
    for (const [agentId, name] of Object.entries(greetNames)) {
      const clean = cleanText(name).slice(0, 40);
      if (!clean || !/^[0-9a-f-]{36}$/i.test(agentId)) continue;
      await db.query('UPDATE agents SET greeting_name = $2, updated_at = NOW() WHERE id = $1::uuid', [agentId, clean]);
      setCachedGreetingName(agentId, clean);
    }
    const targets = all.filter((r) => !sent.has(String(r.id)) && (!only || only.has(String(r.id))));
    const results = [];
    for (const agent of targets) {
      try {
        const queued = await agentHowToPost.queueFor({
          queue: queueWhatsappWebBridgeMessage,
          to: agent.number,
          // Ugandan names are often written surname first ("Kimuli Brian"), so
          // the sender can say which name each agent should be greeted by.
          name: cleanText(greetNames[String(agent.id)]) || agentGreetingName({ id: agent.id, full_name: agent.name }),
          agentId: agent.id,
          source: agentReportWhatsappSource(),
          actorId: adminActorId(req)
        });
        results.push({ id: agent.id, name: agent.name, status: 'queued', ...queued });
      } catch (error) {
        results.push({ id: agent.id, name: agent.name, status: 'failed', error: error.message });
      }
    }
    await writeAudit('agent_how_to_post_broadcast_sent', {
      queued: results.filter((r) => r.status === 'queued').length,
      failed: results.filter((r) => r.status === 'failed').length,
      skipped_already_sent: all.length - targets.length
    }, adminActorId(req));
    return res.json({ ok: true, data: { queued: results.filter((r) => r.status === 'queued').length, skipped_already_sent: all.length - targets.length, results } });
  } catch (error) {
    return next(error);
  }
});
// The agents' brief (Morning Brief): a 30-second news video with a caption.
// See services/agentBriefBroadcastService.js. The video is made outside the
// server and hosted on makaug.com; these say who gets it and when.
// GET: who it goes to, who it skips and why, and where a brief stands.
router.get('/agent-broadcast/brief', async (req, res, next) => {
  try {
    const date = cleanText(req.query?.date);
    const slot = cleanText(req.query?.slot) || 'morning';
    const { recipients, skipped } = await agentBrief.listRecipients(db, { excludeKeys: leadHandoff.makaugOwnNumbers() });
    const status = date ? await agentBrief.briefStatus(db, { date, slot }) : null;
    // What was made and shipped for that date, so the 9:47pm check can finish
    // a brief whose 4:47pm run stopped before the preview (14 Nov 2026).
    const edition = date ? agentBrief.shippedEdition({ date, slot }) : null;
    const mask = (n) => `${String(n).slice(0, 5)}***${String(n).slice(-2)}`;
    return res.json({
      ok: true,
      data: {
        recipients: recipients.map((r) => ({ id: r.id, name: r.name, number_masked: mask(r.number) })),
        skipped: skipped.map((r) => ({ id: r.id, name: r.name, reason: r.reason })),
        status,
        edition
      }
    });
  } catch (error) {
    return next(error);
  }
});

// POST preview: the brief now, to a few numbers (Arthur and Ronald), before the agents get it.
router.post('/agent-broadcast/brief/preview', async (req, res, next) => {
  try {
    const result = await agentBrief.previewBrief({
      queue: queueWhatsappWebBridgeMessage,
      date: cleanText(req.body?.date),
      slot: cleanText(req.body?.slot) || 'morning',
      videoUrl: cleanText(req.body?.video_url),
      caption: String(req.body?.caption || ''),
      to: req.body?.to,
      source: agentReportWhatsappSource(),
      actorId: adminActorId(req)
    });
    await writeAudit('agent_brief_preview_sent', { key: result.key, count: result.queued.length }, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ ok: false, error: error.message });
    return next(error);
  }
});

// POST schedule: every approved agent, at send_at (a morning brief: 7:00am Kampala).
// Needs confirm=SEND_TO_ALL_AGENTS. Sending the same brief again only adds agents who do not have it.
router.post('/agent-broadcast/brief/schedule', async (req, res, next) => {
  try {
    if (cleanText(req.body?.confirm) !== 'SEND_TO_ALL_AGENTS') {
      return res.status(400).json({ ok: false, error: 'Add confirm: "SEND_TO_ALL_AGENTS" to send the brief to every approved agent' });
    }
    const result = await agentBrief.scheduleBrief({
      db,
      queue: queueWhatsappWebBridgeMessage,
      date: cleanText(req.body?.date),
      slot: cleanText(req.body?.slot) || 'morning',
      videoUrl: cleanText(req.body?.video_url),
      caption: String(req.body?.caption || ''),
      sendAt: cleanText(req.body?.send_at) || null,
      source: agentReportWhatsappSource(),
      actorId: adminActorId(req),
      excludeKeys: leadHandoff.makaugOwnNumbers(),
      excludeAgentIds: Array.isArray(req.body?.exclude_agent_ids) ? req.body.exclude_agent_ids : []
    });
    await writeAudit('agent_brief_scheduled', {
      key: result.key,
      send_at: result.send_at,
      queued: result.queued,
      already_queued: result.already_queued,
      failed: result.failed,
      skipped: result.skipped.length
    }, adminActorId(req));
    return res.json({ ok: true, data: { ...result, results: result.results.map((r) => ({ id: r.id, name: r.name, status: r.status, goes_at: r.goes_at || null, error: r.error || null })) } });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ ok: false, error: error.message });
    return next(error);
  }
});

// POST hold: withdraw every message of a brief that has not gone yet.
router.post('/agent-broadcast/brief/hold', async (req, res, next) => {
  try {
    const result = await agentBrief.holdBrief(db, { date: cleanText(req.body?.date), slot: cleanText(req.body?.slot) || 'morning' });
    await writeAudit('agent_brief_held', result, adminActorId(req));
    return res.json({ ok: true, data: result });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ ok: false, error: error.message });
    return next(error);
  }
});

/**
 * The fee link, at the moment of approval.
 *
 * Approval already sent the welcome pack. It never sent a pay link, and nothing
 * else in the Agent 007 path did either, so an agent registered on WhatsApp
 * could be approved, welcomed and live without once being asked for the monthly
 * fee. The employee answered "shall I send the link on approval?" when they
 * registered them; this is where that answer is spent.
 *
 * Everyone who needs to know is told in the same breath: the agent gets the
 * link, and the employee who brought them in and the owner both get the amount
 * and the fact that it is now outstanding.
 */
/** Whether the payment message goes to this agent now, and if not, why not. Nothing is sent or made here. */
function agentFeeLinkDecision(agent = {}, { force = false } = {}) {
  if (!agent?.id) return { send: false, reason: 'no_agent' };
  if (agent.pay_link_on_approval === false && !force) return { send: false, reason: 'employee_declined' };
  if (!revenue.agentFeeRequired(agent)) {
    return { send: false, reason: agent.fee_exempt ? 'fee_exempt' : 'fee_not_due' };
  }
  const agentPhone = String(agent.whatsapp || agent.phone || '').replace(/\D/g, '');
  if (agentPhone.length < 9) return { send: false, reason: 'no_agent_phone' };
  return { send: true, agentPhone };
}

/**
 * The payment link and the words that go with it, made before anything is
 * sent: the welcome's first message says "how to pay is in the last message
 * below", and it must not say so unless there is one.
 */
async function prepareAgentFeeLink({ agent = {}, actor = 'admin', force = false } = {}) {
  const decision = agentFeeLinkDecision(agent, { force });
  if (!decision.send) return decision;

  const { feeUgx } = revenue.feeConfig();
  let link;
  try {
    link = await payLinks.createPayLink(db, { purpose: 'agent_subscription', agent_id: agent.id }, actor);
  } catch (error) {
    return { send: false, reason: 'pay_link_failed', error: error.message || String(error) };
  }
  const url = link?.url || '';
  if (!url) return { send: false, reason: 'pay_link_empty' };
  const code = link.link?.code || link.code;

  // Say only what the payment page will actually offer them. Card, Apple Pay
  // and Google Pay appear only when Revolut is configured; promising them when
  // it is not sends an agent to a page that offers mobile money alone. MoMo is
  // the merchant code (27248497), with the card image on top (10 Nov 2026).
  const page = await payLinks.pageData(db, code, { track: false }).catch(() => null);
  const methodLine = [
    billingOps.momoHowToPay({ amountUgx: feeUgx }),
    page?.card_available ? 'Or pay by card, Apple Pay or Google Pay on your payment page.' : ''
  ].filter(Boolean).join('\n');
  // The card is this link's own: it carries the amount.
  const cardUrl = require('../services/momoMerchantCardService').momoCardUrl({ code: link.link?.code || link.code });
  return { send: true, agentPhone: decision.agentPhone, feeUgx, url, code, cardUrl, methodLine };
}

/**
 * Whether what we send this agent waits for them to write first: the makaug
 * number writes to nobody who has not written to it lately (16 Nov 2026; the
 * last seven days since 20 Nov). Asked only while that rule is on. When it
 * cannot be told, they have not written.
 */
async function agentWaitsForFirstMessage(phone = '') {
  const bridge = require('../services/whatsappWebBridgeService');
  if (!bridge.onlyToPeopleWhoWrote()) return false;
  return !(await bridge.hasWrittenToUs(phone).catch(() => false));
}

/**
 * Queue a prepared payment message for the agent, note that it went, and tell
 * the team. When the agent has never written to the number, everything for them
 * waits until they do, and the team is told that, with a link to send them,
 * not that it went; once it goes, they are told again (17 Nov 2026).
 */
async function queueAgentFeeLink(prepared = {}, { agent = {}, actor = 'admin', sendAt = null, withWelcome = false, heldUntil = null, waitsForThem = null } = {}) {
  const { agentPhone, feeUgx, url, cardUrl, methodLine } = prepared;
  const feeLabel = `UGX ${Number(feeUgx || 0).toLocaleString('en-GB')}`;
  const waits = typeof waitsForThem === 'boolean' ? waitsForThem : await agentWaitsForFirstMessage(agentPhone);
  // The employee who registered them, and the owner. They are told now, whenever the agent's own message goes.
  const recipients = new Set();
  if (agent.registered_by_phone) recipients.add(String(agent.registered_by_phone).replace(/\D/g, ''));
  for (const owner of aiCeo.getConfiguredOwnerPhones()) recipients.add(String(owner).replace(/\D/g, ''));
  // And whoever is saved in King to get the owner's notices (9 Dec 2026).
  for (const copy of require('../services/teamNoticeCopiesService').noticeCopyPhones()) {
    const digits = String(copy).replace(/\D/g, '');
    if (![...recipients].some((kept) => kept.slice(-9) === digits.slice(-9))) recipients.add(digits);
  }
  const team = [...recipients].filter((recipient) => recipient.length >= 9);
  await queueWhatsappWebBridgeMessage({
    recipient: agentPhone,
    text: agentWelcome.buildPlanMessage({ agent, methodLine, url, withWelcome }),
    mediaUrl: cardUrl,
    mediaType: 'image',
    // The browser worker only claims an allow-listed set of sources; 'admin' is
    // not one of them, so a message queued under it is never sent at all.
    source: agentReportWhatsappSource(),
    actorId: actor,
    sendAt,
    metadata: {
      message_kind: 'agent_fee_link_on_approval',
      agent_id: agent.id,
      ...(withWelcome ? { part: 'welcome_plan' } : {}),
      // The last of their welcome. When it goes, these people hear that it has.
      ...(waits ? { held_for_first_message: true, agent_name: String(agent.full_name || '').trim(), tell_when_sent: team } : {}),
      reply_dedupe_key: `agent_fee_link:${agent.id}`
    }
  }).catch(() => null);

  await db.query('UPDATE agents SET pay_link_sent_at = NOW() WHERE id = $1', [agent.id]).catch(() => null);
  // The link itself is marked as sent too. Until 15 Nov 2026 it was not, so it
  // read "made, not sent": the agent's "how do I pay?" was answered with the
  // menu, and they were missing from King's list of people asked and gone quiet.
  await payLinks.recordPayLinkSent(db, { code: prepared.code, to: agentPhone, status: 'queued' }).catch(() => null);

  const told = [];
  const waiting = withWelcome
    ? 'Their welcome, the payment link and any "your property is live" messages are waiting, and go'
    : 'Their payment link is waiting, and goes';
  const opening = waits
    ? `💳 *${agent.full_name} is approved*, but nothing has reached them yet.\n\n`
      + `They haven't written to the makaug WhatsApp number in the last ${require('../services/whatsappWebBridgeService').wroteWithinDays()} days, and it only writes to people who have. `
      + `${waiting} the moment they send it a message.\n\n`
      + `Send them this to tap and send:\n${require('../services/filmLinkService').helloLink()}\n\n`
    : (heldUntil
      ? `💳 *${agent.full_name} is approved.* It is night in Kampala, so their welcome and the payment link go to them at ${agentWelcome.kampalaClock(heldUntil)}.\n\n`
      : `💳 *${agent.full_name} is approved and the payment link has gone to them.*\n\n`);
  const staffNote = opening
    + `Amount: ${feeLabel} a month\nNumber: ${agentPhone}\nPaid: not yet\n\n`
    + (waits ? 'I will tell you when their messages go, and when the payment lands.' : 'I will tell you when the payment lands.');
  for (const recipient of team) {
    await queueWhatsappWebBridgeMessage({
      recipient,
      text: staffNote,
      source: agentReportWhatsappSource(),
      actorId: actor,
      metadata: { message_kind: 'agent_fee_link_notice', agent_id: agent.id, reply_dedupe_key: `agent_fee_notice:${agent.id}:${recipient}` }
    }).catch(() => null);
    told.push(recipient);
  }
  return { sent: true, url, fee_ugx: feeUgx, agent_phone: agentPhone, notified: told, ...(waits ? { waiting_for_first_message: true } : {}), ...(heldUntil && sendAt ? { goes_at: new Date(sendAt).toISOString() } : {}) };
}

/** The payment message on its own: for an agent welcomed earlier, or approved without a welcome. */
async function sendAgentFeeLinkOnApproval({ agent = {}, actor = 'admin', force = false } = {}) {
  const prepared = await prepareAgentFeeLink({ agent, actor, force });
  if (!prepared.send) return { sent: false, reason: prepared.reason, ...(prepared.error ? { error: prepared.error } : {}) };
  return queueAgentFeeLink(prepared, { agent, actor });
}

/**
 * What happens whenever an agent becomes approved, by any route: their account
 * is switched on, the welcome pack goes once, and if they haven't paid, the
 * payment link follows (recorded as "pay later"). Safe to call twice.
 */
async function runAgentApprovalFollowUps({ agentId, req = null, wasApproved = false, actor = '' } = {}) {
  const actorId = actor || (req ? adminActorId(req) : 'admin');
  const agent = (await db.query(
    `SELECT id, makaug_agent_number, full_name, greeting_name, company_name, phone, whatsapp, email, districts_covered, specializations,
            status, fee_exempt, paid_until, welcome_sent_at, pay_link_sent_at, pay_link_on_approval,
            registered_by_phone, fee_offer_mode
       FROM agents WHERE id = $1`,
    [agentId]
  )).rows[0];
  if (!agent || agent.status !== 'approved') return { follow_up: 'skipped_not_approved' };
  forgetAgentLookup(agent);

  const result = {};
  if (!wasApproved) {
    result.account_provisioning = await provisionApprovedBrokerAccount(agent, req).catch((error) => ({ error: error.message }));
  }

  const feeDue = revenue.agentFeeRequired(agent);
  if (feeDue && !agent.fee_offer_mode) {
    await db.query(
      `UPDATE agents SET fee_offer_mode = 'pay_later', fee_offer_reason = COALESCE(fee_offer_reason, 'Approved — payment link sent after the welcome pack'),
              fee_offer_by = $2, fee_offer_at = NOW() WHERE id = $1`,
      [agentId, actorId]
    ).catch(() => null);
  }
  const sendFeeLink = () => sendAgentFeeLinkOnApproval({ agent, actor: actorId, force: true });
  const feeLinkWanted = feeDue && !agent.pay_link_sent_at;

  if (agent.welcome_sent_at) {
    result.welcome = { skipped: 'already_sent' };
    result.fee_link = feeLinkWanted
      ? await sendFeeLink().catch((error) => ({ error: error.message }))
      : (feeDue ? { sent: false, reason: 'already_sent', sent_at: agent.pay_link_sent_at } : { sent: false, reason: agent.fee_exempt ? 'fee_exempt' : 'already_paid' });
  } else {
    // The welcome's three messages in order; the payment message is the last of them.
    let fellBack = null;
    result.welcome = await queueAgentWelcomePack({ agentId, actorId, feeLink: feeLinkWanted ? { agent, force: true } : null })
      .catch(async (error) => {
        if (feeLinkWanted) fellBack = await sendFeeLink().catch(() => null);
        return { error: error.message };
      });
    result.fee_link = feeLinkWanted
      ? (result.welcome?.fee_link ? { ...result.welcome.fee_link, after_welcome: true } : (fellBack || { sent: false, reason: 'welcome_failed' }))
      : (feeDue ? { sent: false, reason: 'already_sent', sent_at: agent.pay_link_sent_at } : { sent: false, reason: agent.fee_exempt ? 'fee_exempt' : 'already_paid' });
  }
  return result;
}

/**
 * The assistant remembers for five minutes whether a number belongs to an
 * approved agent. Somebody approved a minute after writing to us would have
 * their AGREE, or their first property, answered as a stranger's until that
 * lapsed. Approval makes it look again.
 */
function forgetAgentLookup(agent = {}) {
  try {
    const whatsapp = require('./whatsapp');
    if (typeof whatsapp.forgetAgentPhone !== 'function') return;
    [agent.whatsapp, agent.phone].filter(Boolean).forEach((number) => whatsapp.forgetAgentPhone(number));
  } catch (_error) { /* best effort: it lapses on its own */ }
}

/** The language an agent was first written to in: the intro film a member of staff sent them (Agent 007 → 3). */
async function agentFilmLanguageFor(phone = '') {
  const tail = String(phone || '').replace(/\D/g, '').slice(-9);
  if (tail.length !== 9) return '';
  const row = (await db.query(
    `SELECT details->>'lang' AS lang
       FROM audit_logs
      WHERE action = 'explainer_video_sent'
        AND created_at > NOW() - INTERVAL '120 days'
        AND details->>'kind' IN ('agent', 'agent_howto')
        AND RIGHT(regexp_replace(COALESCE(details->>'phone', ''), '\D', '', 'g'), 9) = $1
      ORDER BY created_at DESC
      LIMIT 1`,
    [tail]
  ).catch(() => ({ rows: [] }))).rows[0];
  return require('../services/filmLanguageService').filmLanguage(row?.lang || '');
}

/**
 * A welcome sent by hand from King (the preview, "Send to my WhatsApp" and
 * "Send to agent"): whether how to pay is its third message, and the agent as
 * that message needs them. One answer for all three, so what staff are shown
 * is what goes. A payment has to be due from an approved agent, and nobody
 * must have asked for no payment link when they were registered.
 */
async function handSentWelcomeFee(agentId) {
  const agent = (await db.query(
    `SELECT id, makaug_agent_number, full_name, greeting_name, company_name, phone, whatsapp, email,
            status, fee_exempt, paid_until, welcome_sent_at, pay_link_sent_at, pay_link_on_approval,
            registered_by_phone, fee_offer_mode
       FROM agents WHERE id = $1`,
    [cleanText(agentId)]
  ).catch(() => ({ rows: [] }))).rows[0] || null;
  if (!agent) return { agent: null, payMessage: false, reason: 'no_agent' };
  if (agent.status !== 'approved') return { agent, payMessage: false, reason: 'not_approved' };
  const decision = agentFeeLinkDecision(agent);
  return { agent, payMessage: decision.send === true, reason: decision.send ? '' : decision.reason };
}

/** Whether they have written to us in the last half hour: awake, and in the chat. */
async function agentIsInChat(phone = '') {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 9) return false;
  const row = (await db.query(
    `SELECT 1 FROM whatsapp_messages
      WHERE user_phone = ANY($1::text[]) AND direction = 'inbound'
        AND created_at > NOW() - ($2::int * INTERVAL '1 minute')
      LIMIT 1`,
    [[digits, `+${digits}`], agentWelcome.WELCOME_IN_CHAT_MINUTES]
  ).catch(() => ({ rows: [] }))).rows[0];
  return Boolean(row);
}

/**
 * The three messages of a new agent's welcome, as they will be sent: used by
 * the preview in King and by the send itself, so what staff are shown is what goes.
 * fee: a prepared payment link ({ url, code, methodLine }), or null when none goes.
 */
async function buildAgentWelcomeMessages(pack, { fee = null, lang = '', sampleFee = false } = {}) {
  const termsAccepted = Boolean(await require('../services/agentTermsService').acceptedAt(db, pack.agent.id).catch(() => null));
  const film = agentWelcome.buildHowToFilm(pack, { lang });
  const messages = [
    { part: 'approved', kind: 'text', text: agentWelcome.buildApprovedMessage(pack, { payment: fee || sampleFee ? 'follows' : '', termsAccepted }) },
    { part: 'how_to_film', kind: 'video', text: film.caption, media_url: film.url, lang: film.lang }
  ];
  if (fee) {
    messages.push({
      part: 'plan',
      kind: 'image',
      text: agentWelcome.buildPlanMessage({ agent: pack.agent, methodLine: fee.methodLine, url: fee.url, withWelcome: true }),
      media_url: fee.cardUrl
    });
  } else if (sampleFee && !agentWelcome.trialTerms(pack.agent)) {
    // A preview makes no payment link: the words and the card are the real ones, the link is theirs alone.
    messages.push({
      part: 'plan',
      kind: 'image',
      sample: true,
      text: agentWelcome.buildPlanMessage({
        agent: pack.agent,
        methodLine: billingOps.momoHowToPay({ amountUgx: revenue.feeConfig().feeUgx }),
        url: `${agentWeeklyReports.siteUrl()}/pay/(their own link)`,
        withWelcome: true
      }),
      media_url: require('../services/momoMerchantCardService').momoCardUrl({})
    });
  }
  return { messages, terms_accepted: termsAccepted };
}

/**
 * A new agent's welcome: three messages, in order (15 Nov 2026).
 *   1. approved: their ID, their page and what to do, numbered;
 *   2. the one-minute how-to-post film;
 *   3. the payment message with the MoMo card, when a payment is due.
 * Sent by the button in King and, since 2 Oct 2026, the moment an agent is
 * approved. Between 22:00 and 07:00 in Kampala it waits for 7:30am unless the
 * agent is in the chat with us. services/agentWelcomeService.js has the words
 * and why it is three and not the seven it was.
 *
 * feeLink: { agent, force } when the payment message should be the third.
 * samplePayMessage: for a preview, whether to show that third message (with no
 *   link made); left out, it is shown whenever a payment is due.
 * afterQueued: anything else that must follow once the welcome is in the queue.
 */
async function queueAgentWelcomePack({ agentId, previewTo: previewToRaw = '', previewTrial = false, actorId = 'admin', afterQueued = null, feeLink = null, samplePayMessage, now = new Date() } = {}) {
  let pack = await agentWelcome.buildWelcomePack(cleanText(agentId));
  const previewTo = String(previewToRaw || '').replace(/\D+/g, '');
  const preview = Boolean(previewTo);
  // Staff preview only: show the pack as an agent on a free period sees it.
  if (preview && previewTrial) pack = agentReportVideos.trialVariant(pack);
  const agentNumber = String(pack.agent.whatsapp || pack.agent.phone || '').replace(/\D+/g, '');
  const to = preview ? previewTo : agentNumber;
  if (!to || to.length < 9) throw Object.assign(new Error('No WhatsApp number to send to'), { status: 400 });
  // They are about to be asked to reply AGREE: the assistant must know them when they do.
  if (!preview) forgetAgentLookup(pack.agent);

  const actor = actorId || 'admin';
  const source = agentReportWhatsappSource();
  const version = `${preview && previewTrial ? 't' : ''}${new Date().toISOString().slice(0, 10).replace(/\D/g, '')}`;
  const dedupeBase = `agent_welcome:${pack.agent.id}:${preview ? `preview:${Date.now()}` : version}`;

  // The payment link is made first, so the first message only promises a payment message that exists.
  const fee = !preview && feeLink?.agent
    ? await prepareAgentFeeLink({ agent: feeLink.agent, actor, force: feeLink.force === true })
      .catch((error) => ({ send: false, reason: 'pay_link_failed', error: error.message || String(error) }))
    : null;
  // waitsForThem: they have never written to the number, so all of it waits until they do.
  const [lang, inChat, waitsForThem] = await Promise.all([
    agentFilmLanguageFor(agentNumber),
    preview ? false : agentIsInChat(agentNumber),
    preview ? false : agentWaitsForFirstMessage(agentNumber)
  ]);
  const { messages } = await buildAgentWelcomeMessages(pack, {
    fee: fee?.send ? fee : null,
    lang,
    sampleFee: preview && (samplePayMessage === undefined ? revenue.agentFeeRequired(pack.agent) : samplePayMessage === true)
  });
  const schedule = agentWelcome.welcomeSchedule({ now, inChat, preview });
  const byPart = Object.fromEntries(messages.map((message) => [message.part, message]));

  const queued = { text_id: null, how_to_id: null, plan_id: null };
  const first = await queueWhatsappWebBridgeMessage({
    recipient: to,
    text: byPart.approved.text,
    source,
    actorId: actor,
    sendAt: schedule.approved_at,
    metadata: { message_kind: 'agent_welcome', agent_id: pack.agent.id, preview, part: 'approved', reply_dedupe_key: `${dedupeBase}:text` }
  });
  queued.text_id = first?.id || null;
  // An agent counts as welcomed only once the welcome is actually in the queue.
  // If it is not, welcome_sent_at stays empty so the start-up catch-up tries
  // them again, and neither the film nor the payment message goes without it.
  if (!queued.text_id) {
    console.warn('[agent-welcome] nothing was queued; agent left un-welcomed', pack.agent.id);
    return { to, preview, format: 'three_messages', held_until: schedule.held_until, language: lang || 'en', queued, fee_link: fee ? { sent: false, reason: fee.send ? 'welcome_not_queued' : fee.reason } : null };
  }
  if (!preview) await db.query('UPDATE agents SET welcome_sent_at = NOW() WHERE id = $1', [pack.agent.id]).catch(() => {});
  // It says "Send your next property, in this chat": the assistant has to be there for it.
  if (!preview) {
    await require('../services/whatsappPersonThreadService').handBackToAssistant(db, to)
      .catch((error) => console.warn('[agent-welcome] the chat could not be given back to the assistant:', error.message));
  }

  // The film is marked with the broadcast key so the all-agents broadcast never sends it to them twice.
  try {
    const film = await queueWhatsappWebBridgeMessage({
      recipient: to,
      text: byPart.how_to_film.text,
      mediaUrl: byPart.how_to_film.media_url,
      mediaType: 'video',
      source,
      actorId: actor,
      sendAt: schedule.film_at,
      metadata: {
        message_kind: 'agent_how_to_post',
        broadcast_key: agentHowToPost.BROADCAST_KEY,
        agent_id: pack.agent.id,
        preview,
        part: 'welcome_how_to_film',
        ...(byPart.how_to_film.lang ? { film_language: byPart.how_to_film.lang } : {}),
        reply_dedupe_key: `${dedupeBase}:how_to`
      }
    });
    queued.how_to_id = film?.id || null;
  } catch (error) {
    console.warn('[agent-welcome] how-to film queue failed:', error.message);
  }

  // Third and last: how to pay. For a real agent it is their own link, and the
  // team is told; a preview shows the same words without making a link.
  let feeResult = null;
  if (preview && byPart.plan) {
    const plan = await queueWhatsappWebBridgeMessage({
      recipient: to,
      text: byPart.plan.text,
      mediaUrl: byPart.plan.media_url,
      mediaType: 'image',
      source,
      actorId: actor,
      sendAt: schedule.plan_at,
      metadata: { message_kind: 'agent_welcome', agent_id: pack.agent.id, preview, part: 'welcome_plan', reply_dedupe_key: `${dedupeBase}:plan` }
    }).catch(() => null);
    queued.plan_id = plan?.id || null;
  } else if (fee) {
    feeResult = fee.send
      ? await queueAgentFeeLink(fee, { agent: feeLink.agent, actor, sendAt: schedule.plan_at, withWelcome: true, heldUntil: schedule.held_until, waitsForThem })
        .catch((error) => ({ sent: false, error: error.message || String(error) }))
      : { sent: false, reason: fee.reason, ...(fee.error ? { error: fee.error } : {}) };
  }
  if (!preview && typeof afterQueued === 'function') {
    await Promise.resolve().then(afterQueued).catch((error) => console.warn('[agent-welcome] follow-up failed:', error.message));
  }
  return {
    to,
    preview,
    format: 'three_messages',
    held_until: schedule.held_until,
    language: lang || 'en',
    queued,
    fee_link: feeResult,
    // Staff are told it waits for them, with the link to send them, not that it went.
    ...(waitsForThem ? { waiting_for_first_message: true, hello_link: require('../services/filmLinkService').helloLink() } : {})
  };
}

router.post('/agent-welcome/:agentId/send', async (req, res, next) => {
  try {
    // A welcome sent by hand is the one King's preview shows. When a payment is
    // due from them, how to pay is its third message: their own link for the
    // agent, the same words with no link made for a preview to a member of staff.
    const byHand = await handSentWelcomeFee(req.params.agentId);
    const data = await queueAgentWelcomePack({
      agentId: req.params.agentId,
      previewTo: req.body?.preview_to,
      previewTrial: Boolean(req.body?.preview_trial),
      actorId: adminActorId(req),
      feeLink: byHand.payMessage ? { agent: byHand.agent, force: false } : null,
      samplePayMessage: byHand.payMessage
    });
    return res.json({ ok: true, data });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

router.post('/agent-reports/bulk-send', async (req, res, next) => {
  try {
    if (req.body?.confirm !== true) {
      return res.status(400).json({ ok: false, error: 'Confirm the send before reports go out' });
    }
    const ids = Array.isArray(req.body?.report_ids)
      ? [...new Set(req.body.report_ids.map((id) => cleanText(id)).filter(Boolean))]
      : [];
    if (!ids.length) return res.status(400).json({ ok: false, error: 'Pick at least one report' });
    if (ids.length > 50) return res.status(400).json({ ok: false, error: 'Send at most 50 reports at a time' });
    const actor = adminActorId(req);
    const results = [];
    for (const id of ids) {
      const report = await agentWeeklyReports.getReportById(id);
      const prepared = agentWeeklyReports.prepareBulkReportSends([report])[0];
      if (!prepared?.ok) {
        results.push({
          id,
          ok: false,
          error: prepared?.error || 'Report not found',
          agent_name: report?.agent?.full_name || '',
          agent_number: report?.agent?.makaug_agent_number || ''
        });
        continue;
      }
      try {
        const payload = agentReportPayload(report);
        const delivery = await deliverAgentReportWhatsapp({
          to: prepared.to,
          text: payload.whatsapp_text,
          caption: payload.whatsapp_caption,
          cardUrl: payload.card_url,
          videoUrl: '',
          actor,
          reportId: report.id,
          preview: false
        });
        if (!delivery.sent && !delivery.queued) {
          results.push({
            id,
            ok: false,
            error: 'WhatsApp delivery is not available right now',
            agent_name: report.agent?.full_name || '',
            agent_number: report.agent?.makaug_agent_number || ''
          });
          continue;
        }
        await agentWeeklyReports.recordReportSent(report.id, { to: prepared.to, preview: false });
        results.push({
          id,
          ok: true,
          agent_name: report.agent?.full_name || '',
          agent_number: report.agent?.makaug_agent_number || '',
          format: 'card'
        });
      } catch (error) {
        results.push({
          id,
          ok: false,
          error: error.message || 'Could not send this report',
          agent_name: report.agent?.full_name || '',
          agent_number: report.agent?.makaug_agent_number || ''
        });
      }
    }
    return res.json({
      ok: true,
      data: {
        results,
        sent: results.filter((row) => row.ok).length,
        failed: results.filter((row) => !row.ok).length
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/agent-reports/:id/send', async (req, res, next) => {
  try {
    const report = await agentWeeklyReports.getReportById(req.params.id);
    if (!report) return res.status(404).json({ ok: false, error: 'Report not found' });
    const previewTo = String(req.body?.preview_to || '').replace(/\D+/g, '');
    const preview = Boolean(previewTo);
    if (!preview && report.status !== 'approved' && report.status !== 'sent') {
      return res.status(409).json({ ok: false, error: 'Approve the report before sending it to the agent' });
    }
    const to = preview ? previewTo : String(report.agent?.whatsapp || report.agent?.phone || '').replace(/\D+/g, '');
    if (!to || to.length < 9) return res.status(400).json({ ok: false, error: 'No WhatsApp number to send to' });
    const payload = agentReportPayload(report);
    const actor = adminActorId(req);
    const send = (videoUrl) => deliverAgentReportWhatsapp({
      to,
      text: payload.whatsapp_text,
      caption: payload.whatsapp_caption,
      cardUrl: payload.card_url,
      videoUrl,
      actor,
      reportId: report.id,
      preview
    });
    let delivery;
    let format = 'card';
    if (payload.video_url) {
      format = 'video';
      // Render in the background so the request returns at once; the message
      // is queued when the video is ready, or as the card image if it fails.
      agentReportVideos.ensureReportVideo(report, agentReportCards.cardVersion(report))
        .then(() => send(payload.video_url))
        .catch((error) => {
          console.warn('[agent-report] video render failed, sending the card image instead:', error.message);
          return send('');
        })
        .catch((error) => console.warn('[agent-report] WhatsApp queue failed:', error.message));
      delivery = { sent: false, queued: false, rendering: true, provider: 'whatsapp_web_bridge' };
    } else {
      delivery = await send('');
      if (!delivery.sent && !delivery.queued) {
        return res.status(502).json({ ok: false, error: 'WhatsApp delivery is not available right now', data: { delivery } });
      }
    }
    const updated = await agentWeeklyReports.recordReportSent(report.id, { to, preview });
    return res.json({ ok: true, data: { report: updated, delivery, to, preview, format } });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
module.exports.runAgentApprovalFollowUps = runAgentApprovalFollowUps;
module.exports.queueAgentWelcomePack = queueAgentWelcomePack;
module.exports.handSentWelcomeFee = handSentWelcomeFee;
module.exports._test = {
  ADMIN_REVIEW_STAGES,
  adminReviewListingPatchFromBody,
  sendAgentFeeLinkOnApproval
};
