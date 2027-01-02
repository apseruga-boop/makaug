const crypto = require('crypto');
const express = require('express');
const { refuseNonKing, scrubIdentityForNonKing, hideTypedIdNumbers } = require('../utils/identityPrivacy');
const { wordsFollowPlace } = require('../utils/wordsFollowPlace');
const { pinFollowsPlace } = require('../services/listingCoordinateRepairService');

const db = require('../config/database');
const reviewQueueSplit = require('../utils/reviewQueueSplit');
const logger = require('../config/logger');
const { trackWork } = require('../utils/eventLoopLagMonitor');
const { changeStaffPropertyImage, addStaffPropertyImages, removeStaffPropertyVideo, moveOrSwapStaffPropertyVideo, splitStaffPropertyVideoToNewListing } = require('../services/staffPropertyMediaService');
const { requireStaffAccess } = require('../middleware/auth');
const { cleanText, isValidEmail, isValidPhone } = require('../middleware/validation');
const { parsePagination, toPagination } = require('../utils/pagination');
const { DISTRICTS, LISTING_TYPES, listingTypeMatchSql } = require('../utils/constants');
const { publicLivePropertyStatusSql, isPublicLivePropertyStatus } = require('../utils/publicInventoryStatus');
const { socialSweepPublishedAfter } = require('../utils/socialSweepWindow');
const {
  invalidatePublicInventoryMetricsCache,
  loadPublicOpportunitySummary,
  publicVisibleInventoryWhere
} = require('../services/publicInventoryMetricsService');
const { loadShortTermPublicCount } = require('../services/shortTermService');
const {
  normalizeCommercialTransactionType,
  normalizeCommercialPropertyType,
} = require('../utils/commercialClassification');
const { listingPriceQuality } = require('../utils/listingPriceQuality');
const { positiveCanonicalPrice, priceEvidenceNote, resolveStaffPriceChoice, staffPriceExtraPatch } = require('../utils/staffPriceChoice');
const { appendModerationNote, moderationActorLabel } = require('../utils/moderationNotes');
const { patchAsksForShortStay, movePropertyToShortStay } = require('../services/moderationMoveToShortStay');
const {
  applyStaffBulkPendingAgentGate,
  evaluatePendingAgentApproval,
  loadLinkedAgentStatus
} = require('../utils/listingApprovalAgentGuard');
const { listingDirectLookup, listingDirectLookupClause, propertyListingSearchClause } = require('../utils/listingReferenceSearch');
const { computedListingTotal, normalizeLandSizeUnit, normalizePriceUnit } = require('../utils/listingLandPrice');
const { loadListingMediaSummaries, listingPhotoOrVideoCheck, NO_REAL_PHOTO_CODE, NO_PHOTO_OR_VIDEO_MESSAGE } = require('../utils/realListingPhoto');
const { categoryAmbiguousClearedExtra, listingDataIntegrityReport, moderationReasonWithoutCategoryAmbiguous } = require('../utils/listingDataIntegrity');
const {
  districtForKnownArea,
  districtsForKnownLocationText,
  normalizeReviewLocationHierarchy,
  regionForDistrict
} = require('../utils/ugandaLocationHierarchy');
const { canonicalizeUgandaLocation, normalizeDistrict } = require('../utils/locationRegistry');
const { addLeadActivity, CLOSED_LEAD_STATUSES, LEAD_STATUSES, normalizeLeadStatus } = require('../services/leadService');
const { buildAutomatedListingReview, normalizeReviewChecklist } = require('../services/listingModerationService');
const { getCachedExternalDuplicateScan } = require('../services/externalDuplicateScanService');
const { getProviderClient, getProviderMeta, getTaskModel } = require('../services/llmProvider');
const {
  SOCIAL_PLATFORM_POST_DISCOVERY_BATCH_ID,
  extractExactSocialPostUrls,
  extractTikTokVideoUrls,
  importExactSocialSourcePosts,
  normalizeExactSocialPostUrl,
  runSocialPlatformPostSweep
} = require('../services/socialPlatformPostDiscoveryService');
const {
  PROPERTY_SOURCE_REGISTRY_BATCH_ID,
  PROPERTY_SOURCE_REGISTRY_TARGET_COUNT,
  getPropertySourceRegistry,
} = require('../services/propertySourceRegistryService');
const {
  requestYouTubeWebSubSubscription,
} = require('../services/youtubeWebSubService');
const {
  sourcePositiveListingGateForRecord,
  sourceQualitySuppressionForRecord
} = require('../utils/sourceContentQuality');
const {
  normalizeSourceUrl,
  upsertSuppressedSourceRows
} = require('../services/suppressedSourceService');
const { harvestAutomationEnabled } = require('../utils/harvestFeatureFlags');
const {
  getUgandaSourceRotationStatus,
  runUgandaSourceRotation,
  updateSettings: updateUgandaSourceRotationSettings,
} = require('../services/ugandaSourceRotationService');
const {
  buildListingIdentityDocumentPayload
} = require('../services/listingIdentityDocumentService');
const { sendSupportEmail } = require('../services/emailService');
const { logEmailEvent } = require('../services/emailLogService');
const { logNotification, notificationStatusFromDelivery } = require('../services/notificationLogService');
const { hideReportedProperty } = require('../services/reportListingModerationService');
const {
  loadHarvestSummary,
  recordHarvestImportResult,
} = require('../services/propertyHarvestMonitoringService');
const {
  SOURCE_COVERAGE_MARKER,
  createSourceCoverageRun,
  getSourceCoverageRun,
  listSourceCoverageRuns,
  getSourceCoverageItem,
  claimSourceCoverageBatch,
  completeSourceCoverageItem,
} = require('../services/sourceCoverageService');
const {
  listHarvestCreators,
  loadNextHarvestCreator,
  markHarvestCreatorChecked,
} = require('../services/propertyHarvestCreatorRotationService');

const {
  DUPLICATE_CANDIDATES_SQL,
  DUPLICATE_CANDIDATE_COLUMNS_SQL,
  classifyDuplicates,
  duplicateCandidateParams,
  duplicateGroupsCountSql,
  duplicateReason,
  sourcePostKey
} = require('../utils/duplicateEvidence');
const { duplicateRef: duplicateRefOf, listerKeys, possibleDuplicateWarning } = require('../utils/crossVideoDuplicate');
const { normalizeStaffSourcePostDate, staffSourcePostDateExtra } = require('../utils/sourcePostDate');

const router = express.Router();

router.use(requireStaffAccess);

// People's IDs are King's (Arthur, 19 Dec 2026: "The staff people do not have
// access to people's IDs at all"). A staff login gets every ID number and ID
// document reference in these responses replaced by "(King only)"; an admin or
// super admin login, which is King, sees them as before.
router.use(scrubIdentityForNonKing);

// C5: every successful staff write clears the staff dashboard caches, so the
// queue and counts reflect it on the next load (only the assistant, which
// writes nothing to listings, is left out).
const STAFF_WRITE_CACHE_EXEMPT = /^\/(?:assistant)(?:\/|$)/;
router.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || STAFF_WRITE_CACHE_EXEMPT.test(req.path)) return next();
  res.on('finish', () => {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      try { clearStaffFastDashboardCache(); } catch (_) { /* cache clearing is best-effort */ }
    }
  });
  return next();
});

const PENDING_REVIEW_STATUSES = ['pending', 'pending_review', 'submitted', 'in_review', 'under_review'];
const ACTIONABLE_PENDING_REVIEW_STATUSES = [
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
const FINAL_REVIEW_STATUSES = ['approved', 'live', 'published', 'sold', 'hidden', 'deleted', 'rejected', 'declined', 'fraud', 'archived'];
const STAFF_REMOVED_STATUSES = ['deleted', 'rejected', 'declined', 'fraud', 'archived', 'test_pending_review'];
const OPEN_LEAD_STATUSES = ['open', 'handed_over', 'contacted', 'qualified'];
const OPEN_AD_STATUSES = ['new', 'contacted', 'proposal_sent'];
const STAFF_CONTACT_EXPORT_LIMIT = 50;
const STAFF_DASHBOARD_QUEUE_LIMIT = 12;
const STAFF_DASHBOARD_PANEL_LIMIT = 8;
const STAFF_DASHBOARD_QUEUE_SCAN_LIMIT = STAFF_DASHBOARD_QUEUE_LIMIT * 20;
const STAFF_DASHBOARD_PANEL_SCAN_LIMIT = STAFF_DASHBOARD_PANEL_LIMIT * 20;
const STAFF_DASHBOARD_PANEL_QUERY_TIMEOUT_MS = Math.max(1000, parseInt(process.env.STAFF_DASHBOARD_PANEL_QUERY_TIMEOUT_MS || '5000', 10) || 5000);
const STAFF_DASHBOARD_PANEL_CACHE_TTL_MS = Math.max(500, parseInt(process.env.STAFF_DASHBOARD_PANEL_CACHE_TTL_MS || '30000', 10) || 30000);
const STAFF_DASHBOARD_FAST_COUNT_TIMEOUT_MS = Math.max(500, parseInt(process.env.STAFF_DASHBOARD_FAST_COUNT_TIMEOUT_MS || '4000', 10) || 4000);
// 700 ms timed out the small widgets (my approvals, leads, ads) on a busy
// minute and left them on "Loading"; they run alongside the 4 s counts.
const STAFF_DASHBOARD_FAST_WIDGET_TIMEOUT_MS = Math.max(250, parseInt(process.env.STAFF_DASHBOARD_FAST_WIDGET_TIMEOUT_MS || '2500', 10) || 2500);
const STAFF_REVIEW_QUEUE_QUERY_TIMEOUT_MS = Math.max(1500, parseInt(process.env.STAFF_REVIEW_QUEUE_QUERY_TIMEOUT_MS || '4000', 10) || 4000);
const STAFF_REVIEW_QUEUE_ACQUIRE_TIMEOUT_MS = Math.max(250, parseInt(process.env.STAFF_REVIEW_QUEUE_ACQUIRE_TIMEOUT_MS || '3000', 10) || 3000);
const STAFF_PREVIEW_QUERY_TIMEOUT_MS = Math.max(500, parseInt(process.env.STAFF_PREVIEW_QUERY_TIMEOUT_MS || '900', 10) || 900);
const STAFF_MODERATION_WRITE_TIMEOUT_MS = Math.max(1000, parseInt(process.env.STAFF_MODERATION_WRITE_TIMEOUT_MS || '5000', 10) || 5000);
const STAFF_BULK_REVIEW_QUERY_TIMEOUT_MS = Math.max(5000, parseInt(process.env.STAFF_BULK_REVIEW_QUERY_TIMEOUT_MS || '15000', 10) || 15000);
const STAFF_BULK_REVIEW_LIMIT = Math.min(2000, Math.max(1, parseInt(process.env.STAFF_BULK_REVIEW_LIMIT || '1000', 10) || 1000));
const STAFF_CLEAR_JUNK_REJECT_REASONS = ['non_uganda_location', 'not_a_listing'];
const STAFF_EXACT_SOCIAL_IMPORT_LIMIT = 500;
const STAFF_FAST_DASHBOARD_CACHE_TTL_MS = Math.max(5000, parseInt(process.env.STAFF_FAST_DASHBOARD_CACHE_TTL_MS || '60000', 10) || 60000);
const STAFF_SOURCE_INTAKE_JOB_TTL_MS = Math.max(300000, parseInt(process.env.STAFF_SOURCE_INTAKE_JOB_TTL_MS || '3600000', 10) || 3600000);
const STAFF_SOURCE_INTAKE_JOB_LIMIT = Math.max(10, parseInt(process.env.STAFF_SOURCE_INTAKE_JOB_LIMIT || '50', 10) || 50);
const STAFF_SOCIAL_SWEEP_SOURCE_LIMIT = Math.min(60, Math.max(15, parseInt(process.env.STAFF_SOCIAL_SWEEP_SOURCE_LIMIT || '50', 10) || 50));
const STAFF_SOCIAL_SWEEP_RESULT_LIMIT = Math.min(25, Math.max(10, parseInt(process.env.STAFF_SOCIAL_SWEEP_RESULT_LIMIT || '25', 10) || 25));
const STAFF_SOCIAL_SWEEP_PAGE_LIMIT = 1;
const STAFF_SOCIAL_SWEEP_TIME_BUDGET_MS = Math.min(45000, Math.max(10000, parseInt(process.env.STAFF_SOCIAL_SWEEP_TIME_BUDGET_MS || '45000', 10) || 45000));
const UGANDA_DISTRICT_SET = new Set(DISTRICTS.map((district) => district.toLowerCase()));
const EXACT_SOCIAL_URL_PATTERN = /https?:\/\/[^\s<>"']*(?:tiktok\.com\/@[^/\s?#]+\/video\/\d+|youtube\.com\/watch\?[^ \n\r\t<>"']*v=|youtube\.com\/shorts\/|youtu\.be\/|instagram\.com\/(?:p|reel|tv)\/|facebook\.com\/.+\/(?:posts|videos|reel)|fb\.watch\/|(?:x|twitter)\.com\/[^/\s?#]+\/status\/\d+)/ig;
const STAFF_UGANDA_BBOX = { minLat: -1.5, maxLat: 4.3, minLng: 29.5, maxLng: 35.1 };
const STAFF_FOREIGN_LOCATION_TOKEN_PATTERN = /(^|\b)(ajah|lekki|ibeju|lagos|abuja|ikeja|ikoyi|nigeria|naira|nairobi|mombasa|kenya|accra|ghana|dar\s+es\s+salaam|tanzania|kigali|rwanda|johannesburg|cape\s+town|south\s+africa|dubai|uae|texas|florida|london|uk|canada|portugal|golden\s+visa|passport|citizenship|residency|owerri|asaba|enugu|awka|onitsha|nnewi|imo|anambra|delta\s+state|edo|certificate\s+of\s+occupancy|ibusa|apogazi|avu|sangotedo|ibeju|eneka|port\s+harcourt|gra\s+phase|ph\s+city)(\b|$)|\bc\s*(?:of|\/|-)\s*o\b|\b(?:apogazi\s+nike|nike\s+enugu)\b|\u20a6/i;
const STAFF_NOT_LISTING_TITLE_PATTERN = /^\s*what\s+\$/i;
const STAFF_NOT_LISTING_CONTENT_PATTERN = /(?:\$\s*\d{2,}\s*k?\s+can\s+(?:buy|get)|\b\d+\s+countries\b|\bgolden\s+visa\b|\bland\s+banking\b|\bhow\s+to\b|\btop\s+\d+\b|\bexplained\b|\btour\s+of\b|\bforget\s+\$|\bltd\b|\blimited\b|\bcompany\b|welcome\s+to|well\s*come\s+to|\bep\s?\d+\b|\bepisode\b|podcast|ifma|association|new\s+chapter|your\s+(?:construction|real\s+estate)|ai[- ]powered|ecosystem|getting\s+smarter|\.com\b|real\s+estate\s+ltd|consultants\s+ltd|agencies\b)/i;
const PUBLIC_SUPPRESSED_LISTING_MARKERS = ['SOFT LAUNCH TEST - DELETE', 'QA TEST - DELETE'];
const PUBLIC_SUPPRESSED_DUMMY_TITLES = ['sdgsdgd', 'sgsgsgsgs'];
const STAFF_SOURCE_PRESETS = [
  { label: 'Kampala rentals', value: '#KampalaRentals #HouseForRentUganda #KampalaApartments', language: 'English' },
  { label: 'Student rooms', value: '#MakerereHostel #KyambogoHostel #StudentHostelUganda #RoomsNearCampus', language: 'English' },
  { label: 'Land / plots', value: '#LandForSaleUganda #PlotsForSaleUganda #Ekibanja #Ettaka', language: 'English + Luganda' },
  { label: 'Luganda homes', value: '#Ennyumba #Obupangisa #Amayumba #Muzigo #KampalaRent', language: 'Luganda' },
  { label: 'Swahili homes', value: '#NyumbaUganda #NyumbaYaKupanga #ViwanjaUganda #KodiKampala', language: 'Kiswahili' },
  { label: 'Wakiso growth', value: '#Nansana #Kira #Namugongo #Gayaza #WakisoHomes #WakisoRentals', language: 'Local areas' }
];
const STAFF_BULK_APPROVAL_CHECK_KEYS = [
  'required_listing_fields',
  'contact_details_verified',
  'identity_number_supplied',
  'identity_number_format',
  'identity_document_available',
  'identity_number_not_reused',
  'previous_lister_checked',
  'makaug_duplicate_checked',
  'image_count_checked',
  'image_quality_checked',
  'location_verified',
  'pricing_checked',
  'otp_verified',
  'terms_accepted',
  'external_duplicate_checked'
];
const STAFF_SOURCE_MONITOR_GUIDE = {
  title: 'Continuous source monitor',
  status: 'The web service runs this once a day at 05:30 Europe/London and reports broken and stale sources here and in the logs.',
  dry_run_command: 'npm run inventory:continuous-monitor -- --dry-run',
  confirm_command: 'npm run inventory:continuous-monitor -- --confirm --platforms=youtube,x --youtube-job-mode=channel_uploads --max-sources=15 --max-results=25 --max-pages=1',
  deep_channel_command: 'npm run inventory:sweep-social-platforms -- --platform=youtube --confirm --youtube-job-mode=channel_uploads --lookback-days=30 --max-sources=50 --max-results=25 --max-pages=1',
  broad_search_command: 'npm run inventory:sweep-social-platforms -- --platform=youtube --confirm --youtube-job-mode=search --lookback-days=30 --max-sources=20 --max-results=10 --max-pages=1',
  daily_registry_command: 'npm run inventory:daily-source-sweep -- --confirm',
  high_frequency_cadence: 'Once a day at 05:30 London: health report, then YouTube, X and TikTok when automatic harvesting is switched on.',
  tiktok_public_sweep_cadence: 'Included in the 05:30 London run when the TikTok sweep is switched on.',
  deep_channel_cadence: 'Every 1-2 hours: deeper known-channel upload scans for agency sources that post heavily.',
  broad_search_cadence: 'Every 2-4 hours: broader hashtag/search discovery in small batches so YouTube Search quota is protected.',
  daily_registry_cadence: 'Once daily: refresh the source registry and review baseline.',
  render_trigger_path: 'The website runs it at 05:30 London every day.',
  lookback_days: 30,
  source_registry_batch_id: PROPERTY_SOURCE_REGISTRY_BATCH_ID,
  source_registry_target_count: PROPERTY_SOURCE_REGISTRY_TARGET_COUNT,
  social_platform_batch_id: SOCIAL_PLATFORM_POST_DISCOVERY_BATCH_ID,
  audit_log_action: 'continuous_social_monitor_run',
  auto_live_rule: 'Disabled for all harvesting. No harvested source can publish automatically.',
  review_rule: 'Every harvested candidate stays pending for King/staff review. Explicit foreign and obvious non-listing rows remain visible in outcome monitoring with their reason.',
  board_update: 'Staff see the same queue, source registry, cadence, commands, and rules in this dashboard before running any source work.'
};
const staffFastDashboardCache = new Map();
const staffFastDashboardRefreshes = new Map();
const staffFastDashboardRefreshBackoff = new Map();
const staffDashboardPanelsCache = new Map();
const previewSignalCache = new Map();
const PREVIEW_SIGNAL_CACHE_TTL_MS = 60_000;
const staffDuplicateGroupCache = { at: 0, row: null };
const STAFF_DUPLICATE_GROUP_CACHE_TTL_MS = 60_000;
const staffSourceIntakeJobs = new Map();

function activeStaffSourceIntakeJob(type = '') {
  const targetType = cleanText(type);
  const activeStatuses = new Set(['queued', 'running']);
  return [...staffSourceIntakeJobs.values()]
    .filter((job) => activeStatuses.has(job.status))
    .find((job) => !targetType || job.type === targetType) || null;
}

function publicStaffSourceIntakeJob(job = {}) {
  const result = job.result && typeof job.result === 'object' ? job.result : {};
  const importResult = result.import_result && typeof result.import_result === 'object' ? result.import_result : result;
  const backlogResult = result.pending_backlog_reprocess_result
    || result.youtube?.pending_backlog_reprocess
    || {};
  const backlogReprocess = backlogResult.reprocess_result || {};
  const partialResults = result.partial_results === true || result.performance?.partial_results === true;
  const completedPartial = job.status === 'completed' && partialResults;
  return {
    async_job: true,
    job_id: job.id || '',
    type: job.type || 'source_intake',
    status: job.status || 'queued',
    completion_state: completedPartial ? 'completed_partial' : (job.status || 'queued'),
    created_at: job.createdAt || null,
    started_at: job.startedAt || null,
    finished_at: job.finishedAt || null,
    exact_input_count: job.exactInputCount || result.exact_input_count || 0,
    requested_source_count: job.requestedSourceCount || result.requested_source_count || 0,
    dry_run: job.dryRun === true,
    message: job.message || '',
    error: job.error || '',
    result: job.status === 'completed' ? result : undefined,
    result_summary: job.status === 'completed' ? {
      discovered_posts_count: Number(result.discovered_posts_count || 0),
      tiktok_capture_task_count: Number(result.tiktok?.capture_task_count || 0),
      auto_live_properties: Number(importResult.auto_live_properties || result.auto_live_properties || 0),
      created_properties: Number(importResult.created_properties || result.created_properties || 0),
      existing_properties: Number(importResult.existing_properties || result.existing_properties || 0),
      review_queue_properties: Number(importResult.review_queue_properties || result.review_queue_properties || 0),
      source_review_count: Number(importResult.source_review_count || result.source_review_count || 0),
      low_signal_source_location_count: Number(importResult.low_signal_source_location_count || result.low_signal_source_location_count || 0),
      source_quality_suppressed_count: Number(importResult.source_quality_suppressed_count || result.source_quality_suppressed_count || 0),
      registry_source_offset: Number(result.registry_rotation?.source_offset ?? result.youtube?.source_offset ?? 0),
      registry_next_source_offset: Number(result.registry_rotation?.youtube?.next_source_offset ?? result.youtube?.next_source_offset ?? 0),
      registry_selected_sources: Number(result.registry_rotation?.youtube?.selected_source_count ?? result.youtube?.selected_source_count ?? 0),
      pending_backlog_rows_considered: Number(backlogResult.rows_considered || 0),
      pending_backlog_video_details_fetched_count: Number(backlogResult.video_details_fetched_count || 0),
      pending_backlog_comment_threads_attempted_count: Number(backlogResult.comment_threads_attempted_count || 0),
      pending_backlog_comment_threads_fetched_count: Number(backlogResult.comment_threads_fetched_count || 0),
      pending_backlog_updated_properties: Number(backlogReprocess.updated_properties || 0),
      pending_backlog_auto_live_properties: Number(backlogReprocess.auto_live_properties || 0),
      pending_backlog_review_queue_properties: Number(backlogReprocess.review_queue_properties || 0),
      elapsed_ms: Number(result.performance?.elapsed_ms || 0),
      time_budget_ms: Number(result.performance?.time_budget_ms || 0),
      partial_results: partialResults,
      time_budget_exhausted: result.time_budget_exhausted === true || result.performance?.time_budget_exhausted === true,
      sweep_source_cap: Number(result.performance?.caps?.source_limit || 0),
      sweep_max_pages_per_source: Number(result.performance?.caps?.max_pages_per_source || 0),
      sweep_import_post_cap: Number(result.performance?.caps?.import_post_limit || 0),
    } : undefined,
  };
}

function pruneStaffSourceIntakeJobs(now = Date.now()) {
  for (const [jobId, job] of staffSourceIntakeJobs.entries()) {
    const created = new Date(job.createdAt || 0).getTime();
    if (created && now - created > STAFF_SOURCE_INTAKE_JOB_TTL_MS) staffSourceIntakeJobs.delete(jobId);
  }
  while (staffSourceIntakeJobs.size > STAFF_SOURCE_INTAKE_JOB_LIMIT) {
    const oldest = [...staffSourceIntakeJobs.entries()]
      .sort((a, b) => new Date(a[1].createdAt || 0) - new Date(b[1].createdAt || 0))[0];
    if (!oldest) break;
    staffSourceIntakeJobs.delete(oldest[0]);
  }
}

// staff-source-intake-inflight-reuse-20261101: a resubmitted identical import
// (same links, same mode) returns the job already running instead of starting
// a second, overlapping one. Two overlapping runs created 34 duplicates on
// 1 Nov 2026.
function staffSourceIntakePayloadKey(payload = {}) {
  const urls = [
    ...(Array.isArray(payload.urls) ? payload.urls : []),
    ...(Array.isArray(payload.posts) ? payload.posts.map((post) => post?.url || post?.post_url || post?.postUrl || post?.source_url || JSON.stringify(post || {})) : []),
  ].map((value) => String(value || '').trim().toLowerCase().replace(/[?#].*$/, '')).filter(Boolean).sort();
  const text = String(payload.rawText || '').trim();
  return crypto.createHash('sha1')
    .update(JSON.stringify({ type: payload.type || 'exact_social_import', dryRun: Boolean(payload.dryRun), urls, text }))
    .digest('hex');
}

function findActiveStaffSourceIntakeJob(payloadKey = '') {
  if (!payloadKey) return null;
  pruneStaffSourceIntakeJobs();
  for (const job of staffSourceIntakeJobs.values()) {
    if (job.payloadKey === payloadKey && (job.status === 'queued' || job.status === 'running')) return job;
  }
  return null;
}

function createStaffSourceIntakeJob({ type = 'exact_social_import', exactInputCount = 0, requestedSourceCount = 0, dryRun = false, payloadKey = '' } = {}) {
  pruneStaffSourceIntakeJobs();
  const id = `staff-source-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const job = {
    id,
    type,
    status: 'queued',
    createdAt: new Date().toISOString(),
    startedAt: null,
    finishedAt: null,
    exactInputCount,
    requestedSourceCount,
    dryRun,
    payloadKey,
    message: 'Source intake job accepted. You can keep using the dashboard while makaug imports in the background.',
    result: null,
    error: '',
  };
  staffSourceIntakeJobs.set(id, job);
  return job;
}

function runStaffSourceIntakeJob(jobId, runner) {
  setImmediate(async () => {
    const job = staffSourceIntakeJobs.get(jobId);
    if (!job) return;
    const done = trackWork('job staff_source_intake');
    job.status = 'running';
    job.startedAt = new Date().toISOString();
    job.message = 'Source intake is running in the background.';
    try {
      const result = await runner();
      job.status = 'completed';
      job.result = result;
      job.finishedAt = new Date().toISOString();
      job.message = 'Source intake completed. Review queue counts can be refreshed when you are ready.';
    } catch (error) {
      job.status = 'failed';
      job.error = error.message || 'source_intake_failed';
      job.finishedAt = new Date().toISOString();
      job.message = 'Source intake failed. Check the error before retrying.';
      logger.warn('Staff source intake background job failed', { job_id: jobId, message: job.error });
    } finally {
      done();
      pruneStaffSourceIntakeJobs();
    }
  });
}

function boolLike(value) {
  return ['true', '1', 'yes', 'y', 'on'].includes(String(value || '').trim().toLowerCase());
}

function safeJsonObject(value, fallback = {}) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : fallback;
}

function sourceQualitySuppressedFlagSql(alias = 'p') {
  const prefix = alias ? `${alias}.` : '';
  return `(
    LOWER(COALESCE(${prefix}extra_fields->'source_quality_review'->>'suppressed', '')) IN ('true', '1', 'yes')
    OR LOWER(COALESCE(${prefix}extra_fields->>'source_quality_suppressed', '')) IN ('true', '1', 'yes')
  )`;
}

function indexedSourceQualitySuppressedFlagSql(alias = 'p') {
  const prefix = alias ? `${alias}.` : '';
  return `(
    COALESCE(${prefix}extra_fields->'source_quality_review'->>'suppressed', '') ~* '^(true|1|yes)$'
    OR COALESCE(${prefix}extra_fields->>'source_quality_suppressed', '') ~* '^(true|1|yes)$'
  )`;
}

function rowSourceQualitySuppressed(row = {}) {
  const extra = safeJsonObject(row.extra_fields, {});
  const sourceQuality = safeJsonObject(extra.source_quality_review, {});
  if (boolLike(sourceQuality.suppressed) || boolLike(extra.source_quality_suppressed)) return true;
  return sourceQualitySuppressionForRecord(row).suppressed;
}

function staffActiveReviewRows(rows = [], limit = STAFF_DASHBOARD_QUEUE_LIMIT) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => !rowSourceQualitySuppressed(row))
    .slice(0, limit);
}

function staffModerationPanelRows(rows = [], limit = STAFF_DASHBOARD_QUEUE_LIMIT) {
  return (Array.isArray(rows) ? rows : []).slice(0, limit);
}

function toUuidOrNull(value) {
  const text = cleanText(value);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text)
    ? text
    : null;
}

function staffListingSourceUrl(row = {}) {
  const extra = safeJsonObject(row.extra_fields, {});
  return firstNonEmpty(extra.source_url, extra.source_post_url, extra.tiktok_url, extra.youtube_url, extra.video_url, row.source_url);
}

function staffListingSourceUrlCandidates(row = {}) {
  const extra = safeJsonObject(row.extra_fields, {});
  return [
    row.source_url,
    extra.source_url,
    extra.source_post_url,
    extra.tiktok_url,
    extra.youtube_url,
    extra.video_url,
    extra.original_url,
    extra.source_original_url,
    extra.raw_source_post?.url,
    extra.raw_source_post?.source_url,
    extra.raw_source_post?.post_url,
  ].map(cleanText).filter(Boolean);
}

function normalizedStaffListingSourceUrl(row = {}) {
  return normalizeSourceUrl(staffListingSourceUrl(row))
    || staffListingSourceUrlCandidates(row).map(normalizeSourceUrl).find(Boolean)
    || '';
}

function normalizeBulkRejectReasons(value) {
  const raw = Array.isArray(value)
    ? value
    : String(value || '').split(/[,\s]+/);
  const reasons = raw.map((item) => cleanText(item).toLowerCase()).filter(Boolean);
  return reasons.length ? Array.from(new Set(reasons)) : [...STAFF_CLEAR_JUNK_REJECT_REASONS];
}

function normalizeDuplicateText(value = '') {
  return cleanText(value).toLowerCase().replace(/\s+/g, ' ').trim();
}

function duplicateTitlePrefix(value = '') {
  return normalizeDuplicateText(value).slice(0, 25);
}

function normalizedInternalDuplicateTitle(value = '') {
  return normalizeDuplicateText(value)
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/#[^\s]+/g, ' ')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

function staffGateSearchText(row = {}) {
  const extra = safeJsonObject(row.extra_fields, {});
  return [
    row.title,
    row.description,
    row.address,
    row.area,
    row.district,
    row.location,
    row.source_url,
    extra.title,
    extra.description,
    extra.caption,
    extra.source_caption,
    extra.source_description,
    extra.source_text,
    extra.source_location,
    extra.location,
    extra.location_label,
    extra.resolved_location_label
  ].map((value) => cleanText(value)).filter(Boolean).join(' | ');
}

function staffBulkCoordinates(row = {}) {
  const extra = safeJsonObject(row.extra_fields, {});
  const lat = toNullableFloat(row.latitude ?? row.lat ?? extra.latitude ?? extra.lat ?? extra.map_latitude ?? extra.map_lat);
  const lng = toNullableFloat(row.longitude ?? row.lng ?? row.lon ?? row.long ?? extra.longitude ?? extra.lng ?? extra.lon ?? extra.long ?? extra.map_longitude ?? extra.map_lng);
  if (lat == null || lng == null) return null;
  if (Number(lat) === 0 && Number(lng) === 0) return null;
  return { lat, lng };
}

function staffCoordinatesInsideUganda(coords = null) {
  if (!coords) return false;
  return coords.lat >= STAFF_UGANDA_BBOX.minLat
    && coords.lat <= STAFF_UGANDA_BBOX.maxLat
    && coords.lng >= STAFF_UGANDA_BBOX.minLng
    && coords.lng <= STAFF_UGANDA_BBOX.maxLng;
}

function staffUgandaLocationHoldReason(row = {}) {
  const coords = staffBulkCoordinates(row);
  if (coords && !staffCoordinatesInsideUganda(coords)) {
    return {
      reason: 'non_uganda_location',
      details: [`Coordinates ${coords.lat}, ${coords.lng} are outside Uganda's bounding box.`]
    };
  }
  const district = cleanText(row.district);
  const hasUgandaDistrict = district && UGANDA_DISTRICT_SET.has(district.toLowerCase());
  const hasUgandaCoordinates = coords && staffCoordinatesInsideUganda(coords);
  if (!hasUgandaDistrict && !hasUgandaCoordinates) {
    return {
      reason: 'non_uganda_location',
      details: district
        ? [`District "${district}" is not a canonical Uganda district, and no in-Uganda coordinates are present.`]
        : ['Canonical Uganda district or in-Uganda coordinates are required before bulk approval.']
    };
  }
  const searchText = staffGateSearchText(row);
  if (STAFF_FOREIGN_LOCATION_TOKEN_PATTERN.test(searchText)) {
    return {
      reason: 'non_uganda_location',
      details: ['Foreign location/citizenship token detected in title, caption, address, or source text.']
    };
  }
  return null;
}

function staffNotListingReason(title = '') {
  const text = cleanText(title);
  if (!text) return '';
  if (STAFF_NOT_LISTING_TITLE_PATTERN.test(text) || STAFF_NOT_LISTING_CONTENT_PATTERN.test(text)) {
    return 'informational, explainer, residency, or clickbait content is not a specific property listing';
  }
  return '';
}

function staffInternalDuplicateCompletenessScore(row = {}) {
  const extra = safeJsonObject(row.extra_fields, {});
  const lat = toNullableFloat(row.latitude ?? extra.latitude);
  const lng = toNullableFloat(row.longitude ?? extra.longitude);
  const fields = [
    row.title,
    row.description,
    row.listing_type,
    row.property_type,
    row.area,
    row.district,
    row.address,
    row.price,
    row.bedrooms,
    row.bathrooms,
    row.lister_phone,
    row.lister_email,
    staffListingSourceUrl(row),
    extra.city,
    extra.neighborhood,
    extra.source_caption,
    extra.source_description
  ];
  let score = fields.filter((value) => cleanText(value)).length;
  if (lat != null && lng != null && !(Number(lat) === 0 && Number(lng) === 0)) score += 3;
  return score;
}

function districtNameMentioned(text = '', district = '') {
  const name = cleanText(district);
  if (!name) return false;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Za-z0-9])${escaped}([^A-Za-z0-9]|$)`, 'i').test(String(text || ''));
}

// "<Place> Road" and "<A> - <B> Road" name the street, not the district.
// "Gulu - Kampala Road" at Matugga must not read as Gulu district.
function stripRoadNamePhrases(value = '') {
  const place = '[\\p{L}][\\p{L}0-9\'’.-]{0,40}';
  const road = '(?:road|rd|street|st|avenue|ave|highway|bypass|expressway)';
  return String(value || '')
    .replace(new RegExp(`\\b${place}(?:\\s+${place}){0,2}\\s*[-–—/]\\s*${place}(?:\\s+${place}){0,2}\\s+${road}\\b`, 'giu'), ' ')
    .replace(new RegExp(`\\b${place}(?:\\s+${place})?\\s+${road}\\b`, 'giu'), ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;|/:-]+|[\s,;|/:-]+$/g, '')
    .trim();
}

function staffLocationEvidenceText(row = {}) {
  const extra = safeJsonObject(row.extra_fields, {});
  return [
    row.title,
    row.description,
    row.address,
    extra.caption,
    extra.source_caption,
    extra.source_description,
    extra.source_text,
    extra.source_location
  ].map((value) => stripRoadNamePhrases(cleanText(value))).filter(Boolean).join(' | ');
}

// A place of that name in the district staff chose too: Mutungo is a hill in
// Kampala and a village in Wakiso. Moving the hill's listing to Kampala was
// refused with "Mutungo belongs to Wakiso, not Kampala" (16 Nov 2026).
function placeAlsoInDistrict(place = '', district = '') {
  const name = cleanText(place);
  const chosen = normalizeDistrict(district) || cleanText(district);
  if (!name || !chosen) return false;
  const node = canonicalizeUgandaLocation(name, chosen);
  return Boolean(node && node.district === chosen && !['district', 'region'].includes(node.level));
}

function staffLocationWarnings(row = {}) {
  const warnings = [];
  const area = cleanText(row.area);
  const district = cleanText(row.district);
  const knownDistrict = districtForKnownArea(area);
  if (knownDistrict && knownDistrict !== district && !placeAlsoInDistrict(area, district)) warnings.push(`${area} belongs to ${knownDistrict}, not ${district}`);
  const extra = safeJsonObject(row.extra_fields, {});
  const evidenceText = staffLocationEvidenceText(row);
  const identityTerms = [
    row.lister_name,
    extra.source_name,
    extra.public_display_name,
    extra.agent_name,
    extra.broker_name
  ].map((value) => cleanText(value)).filter(Boolean);
  const staffConfirmed = boolLike(extra.staff_location_confirmed);
  districtsForKnownLocationText(evidenceText, { excludedTerms: identityTerms })
    .filter((evidenceDistrict) => district && evidenceDistrict !== district)
    .forEach((evidenceDistrict) => {
      // The district's own name is strong evidence. A shorter place token
      // (for example the Kalungu parish "Kiti" inside a Kasangati title) is
      // weak: a location staff have already confirmed overrides it.
      const strong = districtNameMentioned(evidenceText, evidenceDistrict);
      if (!strong && staffConfirmed) return;
      warnings.push(`Source/title/address evidence points to ${evidenceDistrict}, not ${district}`);
    });
  return warnings;
}

// Same-district title vs town (Gombe town, title says Nansana Municipality)
// is a check for the moderator, not a reason to block save or approval.
function staffLocationSoftWarnings(row = {}) {
  const extra = safeJsonObject(row.extra_fields, {});
  const district = cleanText(row.district);
  const city = cleanText(extra.city || row.city);
  const title = stripRoadNamePhrases(cleanText(row.title));
  if (!district || !city || !title) return [];
  return staffTitleTownMismatches(title, district, city);
}

function staffTitleTownMismatches(title = '', district = '', city = '') {
  let options = [];
  try {
    options = require('../utils/ugandaLocationRegistry').canonicalLocationOptions();
  } catch (_) {
    options = [];
  }
  const wanted = cleanText(city).toLowerCase();
  const hits = [];
  options
    .filter((item) => item.district === district && ['city', 'town'].includes(item.level))
    .filter((item) => cleanText(item.location).toLowerCase() !== wanted)
    .forEach((item) => {
      const aliases = [item.location, ...(item.aliases || [])].map((alias) => cleanText(alias)).filter((alias) => alias.length >= 4);
      const mentioned = aliases.find((alias) => {
        const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`(^|[^A-Za-z0-9])${escaped}([^A-Za-z0-9]|$)`, 'i').test(title);
      });
      if (!mentioned || hits.some((hit) => hit.location === item.location)) return;
      hits.push(item);
    });
  return hits.map((item) => `Title mentions ${item.location}, while the town is ${city}. Check they are the same place. This does not block saving or approval.`);
}

function staffWeakEvidenceDistricts(row = {}) {
  const district = cleanText(row.district);
  const extra = safeJsonObject(row.extra_fields, {});
  const evidenceText = staffLocationEvidenceText(row);
  const identityTerms = [
    row.lister_name,
    extra.source_name,
    extra.public_display_name,
    extra.agent_name,
    extra.broker_name
  ].map((value) => cleanText(value)).filter(Boolean);
  return districtsForKnownLocationText(evidenceText, { excludedTerms: identityTerms })
    .filter((evidenceDistrict) => district && evidenceDistrict !== district)
    .filter((evidenceDistrict) => !districtNameMentioned(evidenceText, evidenceDistrict));
}

function staffTitleSpamReason(title = '') {
  const text = cleanText(title);
  const commaCount = (text.match(/,/g) || []).length;
  const hashtagCount = (text.match(/#/g) || []).length;
  const housesPhraseCount = (text.match(/houses?\s+for\s+(?:sale|rent)/gi) || []).length;
  if (commaCount >= 5 && /for sale/i.test(text) && /for rent/i.test(text)) return 'comma keyword stuffing mixes sale and rent intent';
  if (hashtagCount > 7) return 'too many hashtags in title';
  if (housesPhraseCount >= 3) return 'repeated houses for sale/rent keyword spam';
  return '';
}

function isStaffSourcedInventoryCandidate(row = {}) {
  const extra = safeJsonObject(row.extra_fields, {});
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

function staffSourcedCandidateHasApprovalLocation(row = {}) {
  const extra = safeJsonObject(row.extra_fields, {});
  const lat = toNullableFloat(row.latitude ?? extra.latitude);
  const lng = toNullableFloat(row.longitude ?? extra.longitude);
  const hasCoordinates = lat != null && lng != null && !(Number(lat) === 0 && Number(lng) === 0);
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

function staffSourceMonitorGuide() {
  const publishedAfter = socialSweepPublishedAfter();
  const deepChannelCommand = `${STAFF_SOURCE_MONITOR_GUIDE.deep_channel_command} --published-after=${publishedAfter}`;
  const broadSearchCommand = `${STAFF_SOURCE_MONITOR_GUIDE.broad_search_command} --published-after=${publishedAfter}`;
  return {
    ...STAFF_SOURCE_MONITOR_GUIDE,
    published_after: publishedAfter,
    deep_channel_command: deepChannelCommand,
    broad_search_command: broadSearchCommand,
    cadences: [
      { label: 'Daily monitor', value: STAFF_SOURCE_MONITOR_GUIDE.high_frequency_cadence },
      { label: 'TikTok public sweep', value: STAFF_SOURCE_MONITOR_GUIDE.tiktok_public_sweep_cadence },
      { label: 'Broad search', value: STAFF_SOURCE_MONITOR_GUIDE.broad_search_cadence },
      { label: 'Registry refresh', value: STAFF_SOURCE_MONITOR_GUIDE.daily_registry_cadence }
    ],
    commands: [
      { label: 'Dry proof', value: STAFF_SOURCE_MONITOR_GUIDE.dry_run_command },
      { label: 'Daily run', value: 'npm run inventory:continuous-monitor -- --confirm --platforms=youtube,x,tiktok --youtube-job-mode=channel_uploads --max-sources=8 --max-results=10 --max-pages=1' },
      { label: 'Trigger now', value: STAFF_SOURCE_MONITOR_GUIDE.confirm_command },
      { label: 'Broad YouTube search', value: broadSearchCommand },
      { label: 'Daily registry', value: STAFF_SOURCE_MONITOR_GUIDE.daily_registry_command }
    ]
  };
}

async function latestListingSourceHealthForMonitor() {
  const row = await safeOne(
    `SELECT created_at, details
     FROM audit_logs
     WHERE action = 'listing_source_health_report'
     ORDER BY created_at DESC
     LIMIT 1`,
    [],
    {},
    { timeoutMs: 800, label: 'staff_source_health' }
  );
  const details = row?.details && typeof row.details === 'object' ? row.details : {};
  if (!row?.created_at && !details.reported_at) return null;
  const broken = Array.isArray(details.broken) ? details.broken.slice(0, 8) : [];
  const stale = Array.isArray(details.stale) ? details.stale.slice(0, 8) : [];
  return {
    reported_at: row.created_at || details.reported_at || null,
    summary: details.summary || '',
    broken_count: Number(details.broken_count || broken.length || 0),
    stale_count: Number(details.stale_count || stale.length || 0),
    auth_wall_count: Number(details.auth_wall_count || 0),
    tiktok_sweep_enabled: details.tiktok_sweep_enabled === true,
    broken,
    stale,
  };
}

async function staffSourceMonitorPayload() {
  const guide = staffSourceMonitorGuide();
  const health = await latestListingSourceHealthForMonitor();
  return {
    ...guide,
    health,
    health_audit_action: 'listing_source_health_report',
  };
}

function normalizePhoneLite(value) {
  const raw = cleanText(value);
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('256')) return `+${digits}`;
  if (digits.startsWith('0') && digits.length === 10) return `+256${digits.slice(1)}`;
  if (digits.length === 9) return `+256${digits}`;
  return raw.startsWith('+') ? raw : `+${digits}`;
}

function toNullableInt(value) {
  if (value == null || value === '') return null;
  const n = parseInt(String(value).replace(/[^\d-]/g, ''), 10);
  return Number.isFinite(n) ? n : null;
}

function toNullableFloat(value) {
  if (value == null || value === '') return null;
  const n = parseFloat(String(value).replace(/,/g, '.').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : null;
}

function firstNonEmpty(...values) {
  return values.map((value) => cleanText(value)).find(Boolean) || '';
}

function cleanArray(value) {
  if (Array.isArray(value)) return value.map((item) => cleanText(item)).filter(Boolean);
  if (value == null || value === '') return [];
  return String(value)
    .split(/[,;\n]/)
    .map((item) => cleanText(item))
    .filter(Boolean);
}

function countExactSocialInputs({ posts = [], urls = [], rawText = '' } = {}) {
  const rawMatches = String(rawText || '').match(EXACT_SOCIAL_URL_PATTERN) || [];
  return posts.length + urls.length + rawMatches.length;
}

function staffExactSocialUrlsForInput({ posts = [], urls = [], rawText = '' } = {}) {
  const fromPosts = (Array.isArray(posts) ? posts : [])
    .map((post) => (typeof post === 'string' ? post : (post?.post_url || post?.source_url || post?.url || post?.video_url || '')));
  const fromUrls = Array.isArray(urls) ? urls : [];
  return [...fromPosts, ...fromUrls, ...extractExactSocialPostUrls(rawText)]
    .map((url) => normalizeExactSocialPostUrl(url))
    .filter(Boolean);
}

function staffTikTokOembedOnlyBatch({ posts = [], urls = [], rawText = '' } = {}) {
  const exactUrls = staffExactSocialUrlsForInput({ posts, urls, rawText });
  if (!exactUrls.length || exactUrls.length > 50) return false;
  return exactUrls.every((url) => extractTikTokVideoUrls(url).includes(url));
}

function boolField(value) {
  if (value === true || value === false) return value;
  const text = String(value || '').trim().toLowerCase();
  if (['false', '0', 'no', 'n', 'off'].includes(text)) return false;
  return boolLike(text);
}

function staffMetricDefinitions(listings = {}) {
  const shortTerm = Number(listings.short_term || 0);
  const shortTermNote = Number.isFinite(shortTerm) && shortTerm > 0
    ? ` Includes ${shortTerm.toLocaleString('en-UG')} short stay${shortTerm === 1 ? '' : 's'}.`
    : ' Includes live short stays once they are published.';
  return {
    total_properties: {
      label: 'Live Properties',
      meaning: `Listings currently online for customers, including short stays.${shortTermNote} Rejected, deleted, archived, hidden, and test rows are excluded from this staff number.`,
      action: 'Click to jump to the moderation queue. Use the public website for customer-facing availability.'
    },
    pending_review: {
      label: 'Pending Review',
      meaning: 'Listings not public yet because they still need staff or King moderation.',
      action: 'Open Preview & edit, confirm location/contact/photos/duplicates, then approve live or reject with a reason.'
    },
    my_approvals: {
      label: 'My Approvals',
      meaning: 'Listings this staff account personally approved through the real publish route.',
      action: 'Use this to track your daily contribution. King can audit each approval in moderation history.'
    },
    open_leads: {
      label: 'Open Leads',
      meaning: 'People who asked for property help or listing follow-up and have not been closed.',
      action: 'Claim the lead, call or WhatsApp the person, add a note, then update status after contact.'
    },
    ad_leads: {
      label: 'Ad Leads',
      meaning: 'Businesses or agents interested in paid makaug advertising space.',
      action: 'Claim, contact, record target area/package/budget, then move to proposal sent.'
    },
    whatsapp_human: {
      label: 'WhatsApp Chats',
      meaning: 'Open or recently active WhatsApp conversations available for staff follow-up.',
      action: 'Open the chat, answer the customer, then add notes or move related leads forward.'
    },
    source_duplicates: {
      label: 'Duplicate Risk',
      meaning: 'Pending rows that match another listing by phone, title, address, price/location, or exact social source URL.',
      action: 'Do not approve until you compare the duplicate warning and decide whether to merge, reject, or keep pending.'
    },
    bank_leads: {
      label: 'Bank / Mortgage Leads',
      meaning: 'People who used mortgage, affordability, or bank-finance flows.',
      action: 'Contact with the approved mortgage script and capture which bank/product they need.'
    }
  };
}

function sqlList(values = []) {
  return values.map((value) => `'${String(value).replace(/'/g, "''")}'`).join(', ');
}

function pendingReviewWhere(alias = 'p') {
  const prefix = alias ? `${alias}.` : '';
  return `
    LOWER(COALESCE(${prefix}status, '')) NOT IN (${sqlList(FINAL_REVIEW_STATUSES)})
    AND LOWER(COALESCE(${prefix}status, '')) NOT IN (${sqlList(STAFF_REMOVED_STATUSES)})
    AND LOWER(COALESCE(${prefix}moderation_stage, '')) NOT IN (${sqlList(STAFF_REMOVED_STATUSES)})
    AND (
      LOWER(COALESCE(${prefix}status, '')) IN (${sqlList(PENDING_REVIEW_STATUSES)})
      OR LOWER(COALESCE(${prefix}moderation_stage, '')) IN (${sqlList(PENDING_REVIEW_STATUSES)})
    )
  `;
}

function activePendingReviewWhere(alias = 'p') {
  return `
    ${pendingReviewWhere(alias)}
    AND NOT ${sourceQualitySuppressedFlagSql(alias)}
  `;
}

function sourceQualitySuppressedPendingWhere(alias = 'p') {
  return `
    ${pendingReviewWhere(alias)}
    AND ${sourceQualitySuppressedFlagSql(alias)}
  `;
}

function brokerReviewWhere(alias = 'p') {
  const prefix = alias ? `${alias}.` : '';
  return `(
    LOWER(COALESCE(${prefix}listed_via, '')) LIKE '%broker%'
    OR LOWER(COALESCE(${prefix}source, '')) LIKE '%broker%'
    OR LOWER(COALESCE(${prefix}lister_type, '')) IN ('agent', 'broker')
    OR ${prefix}agent_id IS NOT NULL
    OR COALESCE(${prefix}extra_fields->>'broker_submission', '') IN ('true', '1', 'yes')
    OR NULLIF(${prefix}extra_fields->>'broker_agent_id', '') IS NOT NULL
  )`;
}

function launchTestListingWhere(alias = 'p') {
  const prefix = alias ? `${alias}.` : '';
  return `(
    COALESCE(${prefix}source, '') ~* '(qa|test|demo|soft_launch|launch_proof)'
    OR COALESCE(${prefix}listed_via, '') ~* '(qa|test|demo|soft_launch|launch_proof)'
    OR COALESCE(${prefix}lister_email, '') ~* '(makaug\\.invalid|test@|qa@|dummy|sample)'
    OR COALESCE(${prefix}inquiry_reference, '') ~* '^(SLT|QA|TEST|DUMMY|SAMPLE)-'
    OR COALESCE(${prefix}extra_fields->>'is_test', '') ~* '^(true|1|yes)$'
    OR COALESCE(${prefix}extra_fields->>'qa_test_delete', '') ~* '^(true|1|yes)$'
    OR COALESCE(${prefix}extra_fields->>'soft_launch_test', '') ~* '^(true|1|yes)$'
    OR COALESCE(${prefix}extra_fields->>'launch_proof', '') ~* '^(true|1|yes)$'
    OR COALESCE(${prefix}extra_fields->>'non_public_test', '') ~* '^(true|1|yes)$'
  )`;
}

// THE pending-review predicate for staff. The header count ("Pending Review N"),
// the dashboard lists, the panel lists and GET /properties/review-queue all use
// this one, so every listing counted in the header can be reached by paging.
// (pendingReviewWhere / activePendingReviewWhere remain for reports only.)
// Broker rows are counted in N and listed only in the broker queue.
const STAFF_REVIEW_QUEUE_ORDER = 'p.created_at ASC NULLS LAST, p.id ASC'; // oldest first
const STAFF_REVIEW_QUEUE_SEGMENTS = ['all', 'main', 'broker', 'found_online'];

// One rule for every review list (utils/reviewQueueSplit.js, Arthur 23 Nov 2026):
// the staff desk, its badges and King's queues all split found-online vs agent
// listings the same way. Our own hosted WhatsApp video is not "found online".
function foundOnlineReviewWhere(alias = 'p') {
  return reviewQueueSplit.foundOnlineSql(alias);
}

function staffReviewQueueSegmentWhere(segment = 'all', alias = 'p') {
  if (segment === 'main') return `NOT ${brokerReviewWhere(alias)}`;
  if (segment === 'broker') return brokerReviewWhere(alias);
  if (segment === 'found_online') return foundOnlineReviewWhere(alias);
  return '';
}

// The Pending Review tile and GET /properties/review-queue?segment=all share
// this predicate. segment=all adds nothing on top of the actionable queue.
function staffReviewQueueWhereSql(segment = 'all', alias = 'p') {
  const filters = [actionablePendingReviewWhere(alias)];
  const segmentWhere = staffReviewQueueSegmentWhere(segment, alias);
  if (segmentWhere) filters.push(segmentWhere);
  return filters.join(' AND ');
}

// "Showing X of N" for the found-online panel, and where "Load more" pages.
function staffFoundOnlinePanelMeta(returned, total, limit = STAFF_DASHBOARD_PANEL_LIMIT) {
  const shown = Array.isArray(returned) ? returned.length : Number(returned) || 0;
  const n = Number.isFinite(Number(total)) && total !== null ? Number(total) : null;
  return {
    segment: 'found_online',
    order: 'oldest_first',
    returned_count: shown,
    total: n,
    label: n === null ? `Showing ${shown}` : `Showing ${shown} of ${n}`,
    has_more: n === null ? shown >= limit : n > shown,
    page_limit: limit,
    page_endpoint: `/api/staff/properties/review-queue?segment=found_online&limit=${limit}`
  };
}

function staffReviewQueueMeta(segment, returnedCount, total, extra = {}) {
  return {
    segment,
    count_filter: segment === 'broker' ? 'staff_actionable_pending_review_and_broker'
      : segment === 'main' ? 'staff_actionable_pending_review_not_broker'
        : segment === 'found_online' ? 'staff_actionable_pending_review_found_online'
          : 'staff_actionable_pending_review',
    order: 'oldest_first',
    returned_count: returnedCount,
    total: total === null || total === undefined || total === '' || !Number.isFinite(Number(total)) ? null : Number(total),
    page_endpoint: `/api/staff/properties/review-queue?segment=${segment}&limit=50`,
    ...extra
  };
}

function actionablePendingReviewWhere(alias = 'p') {
  const prefix = alias ? `${alias}.` : '';
  return `(
    (
      LOWER(COALESCE(${prefix}status, '')) IN (${sqlList(ACTIONABLE_PENDING_REVIEW_STATUSES)})
      OR (
        COALESCE(${prefix}status, '') = ''
        AND LOWER(COALESCE(${prefix}moderation_stage, '')) IN (${sqlList(ACTIONABLE_PENDING_REVIEW_STATUSES)})
      )
    )
    AND NOT ${launchTestListingWhere(alias)}
    AND (
      NOT ${indexedSourceQualitySuppressedFlagSql(alias)}
      OR ${prefix}source = 'found_online_property_source_v1'
      OR ${prefix}listed_via = 'found_online'
    )
  )`;
}

function rowIsBrokerReview(row = {}) {
  const extra = safeJsonObject(row.extra_fields, {});
  return /broker/i.test(cleanText(row.listed_via))
    || /broker/i.test(cleanText(row.source))
    || ['agent', 'broker'].includes(cleanText(row.lister_type).toLowerCase())
    || Boolean(row.agent_id)
    || boolLike(extra.broker_submission)
    || Boolean(cleanText(extra.broker_agent_id));
}

function rowIsFoundOnlineReview(row = {}) {
  return reviewQueueSplit.rowIsFoundOnline(row);
}

function staffVisiblePropertyWhere(alias = 'p') {
  const prefix = alias ? `${alias}.` : '';
  return `
    LOWER(COALESCE(${prefix}status, '')) NOT IN (${sqlList(STAFF_REMOVED_STATUSES)})
    AND LOWER(COALESCE(${prefix}moderation_stage, '')) NOT IN (${sqlList(STAFF_REMOVED_STATUSES)})
  `;
}

function publicCustomerVisiblePropertyWhere(alias = 'p') {
  const prefix = alias ? `${alias}.` : '';
  const markerFilters = PUBLIC_SUPPRESSED_LISTING_MARKERS.map((marker) => {
    const escaped = String(marker).replace(/'/g, "''");
    return `(COALESCE(${prefix}title, '') NOT ILIKE '%${escaped}%' AND COALESCE(${prefix}description, '') NOT ILIKE '%${escaped}%')`;
  }).join('\n    AND ');
  const dummyTitleFilters = PUBLIC_SUPPRESSED_DUMMY_TITLES.map((title) => {
    const escaped = String(title).replace(/'/g, "''");
    return `LOWER(TRIM(COALESCE(${prefix}title, ''))) <> '${escaped}'`;
  }).join('\n    AND ');

  return `
    ${publicLivePropertyStatusSql(alias)}
    AND ${markerFilters}
    AND ${dummyTitleFilters}
    AND COALESCE(${prefix}source, '') !~* '(qa|test|demo|soft_launch|launch_proof)'
    AND COALESCE(${prefix}listed_via, '') !~* '(qa|test|demo|soft_launch|launch_proof)'
    AND COALESCE(${prefix}lister_name, '') !~* '(qa test delete|qa owner|dummy|sample)'
    AND COALESCE(${prefix}lister_email, '') !~* '(makaug\\.invalid|test@|qa@|dummy|sample)'
    AND COALESCE(${prefix}inquiry_reference, '') !~* '^(SLT|QA|TEST|DUMMY|SAMPLE)-'
    AND COALESCE(${prefix}extra_fields->>'qa_test_delete', '') !~* '^(true|1|yes)$'
    AND COALESCE(${prefix}extra_fields->>'soft_launch_test', '') !~* '^(true|1|yes)$'
    AND COALESCE(${prefix}extra_fields->>'is_test', '') !~* '^(true|1|yes)$'
    AND COALESCE(${prefix}extra_fields->>'launch_proof', '') !~* '^(true|1|yes)$'
    AND COALESCE(${prefix}extra_fields->>'non_public_test', '') !~* '^(true|1|yes)$'
  `;
}

function actorId(req) {
  return req.userAuth?.id || req.staffAuth?.userId || null;
}

function staffProfile(user = {}) {
  return user.profile_data && typeof user.profile_data === 'object' && !Array.isArray(user.profile_data)
    ? user.profile_data
    : {};
}

function publicStaffUser(user = {}) {
  const profile = staffProfile(user);
  const paymentProfile = safeJsonObject(profile.payment_profile, {});
  const channelAccess = profile.channel_access && typeof profile.channel_access === 'object' && !Array.isArray(profile.channel_access)
    ? profile.channel_access
    : {
      listings: true,
      leads: true,
      advertising: true,
      whatsapp: true,
      social_media: true,
      ai_assistant: true
    };
  const permissions = profile.permissions && typeof profile.permissions === 'object' && !Array.isArray(profile.permissions)
    ? profile.permissions
    : {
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
  return {
    id: user.id,
    first_name: user.first_name,
    last_name: user.last_name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    status: user.status,
    preferred_contact_channel: user.preferred_contact_channel || 'whatsapp',
    preferred_language: user.preferred_language || 'en',
    staff_code: profile.staff_code || profile.employee_number || '',
    personal_email: profile.personal_email || '',
    payment_profile: {
      simba_account: firstNonEmpty(paymentProfile.simba_account, profile.simba_account, profile.simba_pay_id),
      payment_provider: firstNonEmpty(paymentProfile.payment_provider, profile.payment_provider, profile.mobile_money_provider, 'mobile_money'),
      mobile_money_name: firstNonEmpty(paymentProfile.mobile_money_name, profile.mobile_money_name),
      mobile_money_phone: firstNonEmpty(paymentProfile.mobile_money_phone, profile.mobile_money_phone, user.phone),
      bank_name: firstNonEmpty(paymentProfile.bank_name, profile.bank_name),
      bank_account_name: firstNonEmpty(paymentProfile.bank_account_name, profile.bank_account_name),
      bank_account_last4: firstNonEmpty(paymentProfile.bank_account_last4, profile.bank_account_last4),
      payout_notes: firstNonEmpty(paymentProfile.payout_notes, profile.payout_notes)
    },
    channel_access: channelAccess,
    permissions
  };
}

function safeNumber(row, key) {
  return Number(row?.[key] || 0) || 0;
}

function safeNumberOrNull(row, key) {
  if (row?._fallback_reason || row?.[key] == null || !Number.isFinite(Number(row[key]))) return null;
  return Number(row[key]);
}

function dashboardNullableRow(row = {}) {
  if (!row?._fallback_reason) return row;
  return Object.fromEntries(Object.entries(row).map(([key, value]) => (
    key.startsWith('_') ? [key, value] : [key, null]
  )));
}

async function safeOne(sql, params = [], fallback = {}, options = {}) {
  try {
    const result = await staffQuery(sql, params, options);
    return result.rows[0] || fallback;
  } catch (error) {
    if (!['42P01', '42703'].includes(error.code)) {
      logger.warn('Staff dashboard query failed', {
        label: options.label || 'staff_one',
        code: error.code || null,
        message: error.message
      });
    }
    return {
      ...fallback,
      _fallback_reason: error.code === '57014'
        ? 'statement_timeout'
        : error.code === 'POOL_TIMEOUT' || /client acquisition timed out|connection timeout|timeout exceeded/i.test(String(error.message || ''))
          ? 'pool_timeout'
          : error.code || 'query_failed'
    };
  }
}

async function safeRows(sql, params = [], options = {}) {
  try {
    const result = await staffQuery(sql, params, options);
    return result.rows;
  } catch (error) {
    if (!['42P01', '42703'].includes(error.code)) {
      logger.warn('Staff dashboard rows query failed', {
        label: options.label || 'staff_rows',
        code: error.code || null,
        message: error.message
      });
    }
    return [];
  }
}

async function safeRowsResult(sql, params = [], options = {}) {
  try {
    const result = await staffQuery(sql, params, options);
    return { rows: result.rows, ok: true, error: null, timed_out: false };
  } catch (error) {
    if (!['42P01', '42703'].includes(error.code)) {
      logger.warn('Staff dashboard rows query failed', {
        label: options.label || 'staff_rows',
        code: error.code,
        message: error.message
      });
    }
    return {
      rows: [],
      ok: false,
      error: error.code || error.message || 'query_failed',
      timed_out: error.code === '57014'
    };
  }
}

function normalizeStaffReportStatus(value) {
  const status = cleanText(value).toLowerCase();
  return ['open', 'in_review', 'resolved', 'dismissed'].includes(status) ? status : '';
}

function extractStaffReportPropertyId(reference = '') {
  const match = String(reference || '').match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return match ? match[0] : null;
}

function normalizeStaffReportRow(row = {}) {
  const linkedPropertyId = row.linked_property_id || extractStaffReportPropertyId(row.property_reference);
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

async function staffListReportRows({ status = '', search = '', limit = 20, offset = 0 } = {}) {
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
  const totalRows = await staffQuery(`SELECT COUNT(*)::int AS total FROM report_listings r ${where}`, values, { timeoutMs: STAFF_REVIEW_QUEUE_QUERY_TIMEOUT_MS, label: 'staff_reports' });
  const total = totalRows.rows[0]?.total || 0;
  const listValues = [...values, limit, offset];
  try {
    const rows = await staffQuery(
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
      listValues,
      { timeoutMs: STAFF_REVIEW_QUEUE_QUERY_TIMEOUT_MS, label: 'staff_reports' }
    );
    return { total, rows: rows.rows.map(normalizeStaffReportRow) };
  } catch (error) {
    if (error?.code !== '42703') throw error;
    const rows = await staffQuery(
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
      listValues,
      { timeoutMs: STAFF_REVIEW_QUEUE_QUERY_TIMEOUT_MS, label: 'staff_reports' }
    );
    return { total, rows: rows.rows.map(normalizeStaffReportRow) };
  }
}

async function staffHidePropertyForReport({ propertyId, reportId, note, actor }) {
  const id = cleanText(propertyId);
  if (!id) return null;
  return hideReportedProperty({
    query: (sql, params) => staffQuery(sql, params, { timeoutMs: STAFF_MODERATION_WRITE_TIMEOUT_MS }),
    propertyId: id,
    reportId,
    note,
    actorId: actor || 'staff_user'
  });
}

async function staffNotifyReporterOutcome(row = {}, status = '', note = '') {
  const reporter = cleanText(row.reporter_contact);
  if (!reporter || !isValidEmail(reporter)) {
    await logNotification(db, {
      recipientEmail: null,
      recipientPhone: reporter && isValidPhone(reporter) ? reporter : null,
      channel: 'in_app',
      type: 'listing_report_outcome',
      status: 'logged',
      payloadSummary: { report_id: row.id, status, reporter_contact: reporter || null }
    }).catch(() => {});
    return;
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
      payloadSummary: { report_id: row.id, status }
    })
  ]);
}

// Staff dashboard load fans out ~20 panel/summary queries. Staff work now has
// a reserved pool of three connections, so the default cap is 2: that leaves
// one connection free for the review queue, reports and saves even while a
// dashboard is loading. Raise STAFF_DASHBOARD_DB_CONCURRENCY in Render if the
// dashboard itself is too slow; do not raise the database plan for this.
const STAFF_DASHBOARD_DB_CONCURRENCY = Math.max(1, parseInt(process.env.STAFF_DASHBOARD_DB_CONCURRENCY || '2', 10) || 2);
const STAFF_DASHBOARD_SLOT_WAIT_MS = Math.max(1000, parseInt(process.env.STAFF_DASHBOARD_SLOT_WAIT_MS || '8000', 10) || 8000);
const staffDashboardDbLane = { active: 0, waiting: [] };
const STAFF_ACQUIRE_ATTEMPTS = 3;
const STAFF_ACQUIRE_BACKOFF_MS = [250, 750];

function isStaffDashboardQueryLabel(label) {
  return /^staff_(panel|dashboard)_/.test(String(label || ''));
}

function acquireStaffDashboardSlot() {
  if (staffDashboardDbLane.active < STAFF_DASHBOARD_DB_CONCURRENCY) {
    staffDashboardDbLane.active += 1;
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const waiter = { resolve, timer: null };
    waiter.timer = setTimeout(() => {
      const index = staffDashboardDbLane.waiting.indexOf(waiter);
      if (index >= 0) staffDashboardDbLane.waiting.splice(index, 1);
      if (typeof db.notePoolTimeout === 'function') db.notePoolTimeout('staff', 'staff_dashboard_lane');
      const error = new Error('Staff database client acquisition timed out');
      error.code = 'POOL_TIMEOUT';
      reject(error);
    }, STAFF_DASHBOARD_SLOT_WAIT_MS);
    staffDashboardDbLane.waiting.push(waiter);
  });
}

function releaseStaffDashboardSlot() {
  const next = staffDashboardDbLane.waiting.shift();
  if (next) {
    clearTimeout(next.timer);
    next.resolve();
    return;
  }
  staffDashboardDbLane.active = Math.max(0, staffDashboardDbLane.active - 1);
}

async function staffQuery(sql, params = [], options = {}) {
  if (isStaffDashboardQueryLabel(options.label) && !options.dashboardSlotHeld) {
    await acquireStaffDashboardSlot();
    try {
      return await staffQuery(sql, params, { ...options, dashboardSlotHeld: true });
    } finally {
      releaseStaffDashboardSlot();
    }
  }
  const timeoutMs = Math.max(0, Number(options.timeoutMs || 0) || 0);
  if (!timeoutMs) return db.query(sql, params);
  let acquireTimer = null;
  // How long to wait for a free database connection. 900 ms by default; the
  // review queue asks for more (STAFF_REVIEW_QUEUE_ACQUIRE_TIMEOUT_MS) so
  // moderators are not the first to be turned away when the pool is busy.
  const acquireTimeoutMs = Math.max(250, Math.min(timeoutMs, Number(options.acquireTimeoutMs) || 900));
  // A busy moment is usually over in a second: try again twice, 250 ms then
  // 750 ms later, before giving up (7 Dec 2026). Waiting for a connection does
  // no database work, so a retry adds no load; nothing ran on the first try.
  let client = null;
  for (let attempt = 0; attempt < STAFF_ACQUIRE_ATTEMPTS && !client; attempt += 1) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, STAFF_ACQUIRE_BACKOFF_MS[attempt - 1] || 750));
    let timedOutThisTry = false;
    const clientPromise = db.getClient().then((c) => {
      if (timedOutThisTry) {
        c.release();
        return null;
      }
      return c;
    }, (error) => {
      if (timedOutThisTry) return null;
      throw error;
    });
    const acquireTimeout = new Promise((resolve) => {
      acquireTimer = setTimeout(() => {
        timedOutThisTry = true;
        resolve(null);
      }, acquireTimeoutMs);
    });
    try {
      client = await Promise.race([clientPromise, acquireTimeout]);
    } finally {
      if (acquireTimer) clearTimeout(acquireTimer);
    }
  }
  if (!client) {
    if (typeof db.notePoolTimeout === 'function') db.notePoolTimeout('staff', options.label || 'staff_query');
    const error = new Error('Staff database client acquisition timed out');
    error.code = 'POOL_TIMEOUT';
    throw error;
  }
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL statement_timeout = ${Math.max(1, Math.floor(timeoutMs))}`);
    const result = await client.query(sql, params);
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

async function logStaffActivity(req, action, { targetType = null, targetId = null, metadata = {} } = {}) {
  const staffUserId = actorId(req);
  const payload = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};
  await db.query(
    `INSERT INTO staff_activity_logs (staff_user_id, action, target_type, target_id, metadata)
     VALUES ($1,$2,$3,$4,$5::jsonb)`,
    [staffUserId, action, targetType, targetId ? String(targetId) : null, JSON.stringify(payload)]
  ).catch(async (error) => {
    if (!['42P01', '42703'].includes(error.code)) throw error;
    await db.query(
      `INSERT INTO audit_logs (actor_id, action, details)
       VALUES ($1,$2,$3::jsonb)`,
      [staffUserId || 'staff_user', action, JSON.stringify({ target_type: targetType, target_id: targetId, ...payload })]
    ).catch(() => {});
  });
}

function logStaffActivityInBackground(req, action, options = {}) {
  logStaffActivity(req, action, options).catch((error) => {
    logger.warn('Staff activity background log failed', {
      action,
      target_id: options?.targetId || null,
      message: error.message
    });
  });
}

function trainingGuide() {
  return {
    moderation: {
      goal: 'Only accurate, contactable, non-duplicate listings should go live.',
      steps: [
        'Open Preview & edit before any approval. Do not approve from the queue card.',
        'Confirm location from strongest evidence first: address/map pin, source caption, phone conversation, then extracted area.',
        'Fix hierarchy before saving: Nansana belongs to Wakiso, Masindi belongs to Masindi, Arua City/Pokea belongs to Arua.',
        'Check title, listing type, property type, price, title type, contact number, description, image rights, and duplicate warnings.',
        'Approve only after preview is saved. Reject when ownership, contact path, source evidence, or location cannot be confirmed.'
      ]
    },
    source_intake: {
      goal: 'Bring TikTok, YouTube, Facebook, X/Twitter, student housing, and WhatsApp source leads into one shared queue without duplicates.',
      steps: [
        'Continuous monitor runs from Render: fast channel-upload sweeps every 10-15 minutes, broader hashtag/search sweeps every 2-4 hours, and source-registry refresh once daily.',
        'Paste exact post/video links or copied source text into Source intake.',
        'Preview first. The preview shows how many rows are new, existing, duplicates, source-review only, or queue-ready.',
        'Queue only exact property posts with a location, source/contact route, and usable evidence. Source pages alone stay in source review.',
        'After queueing, all staff see the same moderation queue. Whoever cleans it first should save notes so nobody duplicates work.',
        'If a duplicate warning appears, compare source URL, title, phone, area, price, and image evidence before publishing.'
      ]
    },
    leads: {
      goal: 'Turn customer demand into a contacted lead, then into a viewing, broker handoff, or saved requirement.',
      steps: [
        'Open leads with high priority, overdue status, or WhatsApp no-match first.',
        'Claim means the lead is assigned to you and marked contacted. Add a note after every call or WhatsApp.',
        'Ask for desired location, budget, property type, timing, and whether they want rent, sale, land, student, commercial, or bank finance.',
        'Match customers to approved live listings only. Never promise a pending listing is available.',
        'Close only after outcome is known: contacted, qualified, lost, or handed to King/admin.'
      ]
    },
    advertising: {
      goal: 'Sell makaug advertising space while keeping payment confirmation with King/admin.',
      steps: [
        'Record business name, phone, target district/area, product interest, package, budget, and next follow-up.',
        'Available products: sponsored search space, student page space, land/commercial placements, broker spotlight, WhatsApp sponsored matches, and homepage/category slots.',
        'Move to contacted after first call, proposal_sent after package/price is sent, and won only when King/admin confirms payment proof.',
        'Do not mark paid, discount, or refund from staff dashboard.'
      ]
    },
    whatsapp: {
      goal: 'Make WhatsApp conversations human-readable and actioned quickly.',
      steps: [
        'Open conversations marked needs_human, escalated, hot, or open with recent customer messages.',
        'Use the WhatsApp link to respond, then create or update the matching lead/listing note.',
        'Escalate fraud, deposit, payment, legal, abuse, or safety questions to King/admin.',
        'If AI gave no results, capture the customer requirement and create a lead instead of leaving the chat idle.'
      ]
    },
    bank_leads: {
      goal: 'Capture mortgage and bank-finance demand for follow-up and future lender partnerships.',
      steps: [
        'Ask property price, deposit available, term length, household income range, preferred bank, and target area.',
        'Do not promise approval. Explain that makaug records the request and prepares the bank/mortgage callback path.',
        'Tag the lead as mortgage/bank finance and add next follow-up.'
      ]
    },
    scripts: {
      goal: 'Keep staff responses consistent.',
      steps: [
        'Listing check: Hello, this is makaug.com. I am checking your property so we only publish accurate information. Please confirm exact area, district, price, contact number, and image permission.',
        'Buyer lead: Hello, this is makaug.com. I saw your property request. Which area, budget, property type, and timeline should I use to match you with live listings?',
        'Advertising: makaug can place sponsored space across search, student pages, land/commercial pages, broker spotlight, and WhatsApp sponsored matches. Which area and budget should we prepare?',
        'Bank lead: makaug can record your mortgage or bank-finance request. Please share property price, deposit, term, income range, and preferred bank if any.'
      ]
    },
    videos: [
      { title: 'Moderation walkthrough', url: '/assets/docs/field-agent/makaug-field-agent-training-deck.pptx' },
      { title: 'Field agent welcome pack', url: '/assets/docs/field-agent/makaug-field-agent-welcome-pack.pptx' }
    ]
  };
}

function staffFastDashboardCacheKey(req) {
  return String(actorId(req) || req.userAuth?.email || req.userAuth?.phone || 'staff');
}

function cloneDashboardPayload(payload = {}) {
  return JSON.parse(JSON.stringify(payload || {}));
}

function clearStaffFastDashboardCache() {
  staffFastDashboardCache.clear();
  staffFastDashboardRefreshBackoff.clear();
  staffDashboardPanelsCache.clear();
  previewSignalCache.clear();
  staffDuplicateGroupCache.at = 0;
  staffDuplicateGroupCache.row = null;
}
// routes/properties.js calls this after a moderation decision.
router.clearStaffFastDashboardCache = clearStaffFastDashboardCache;
router.__mergeStaffFastDashboardPayload = mergeStaffFastDashboardPayload;

function staffFastDashboardFallbackReasons(payload = {}) {
  const reasons = new Set();
  const visit = (value) => {
    if (!value || typeof value !== 'object') return;
    if (value._fallback_reason) reasons.add(String(value._fallback_reason));
    Object.values(value).forEach(visit);
  };
  visit(payload);
  return [...reasons];
}

function staffFastDashboardRefreshIsBackedOff(cacheKey, now = Date.now()) {
  return Number(staffFastDashboardRefreshBackoff.get(cacheKey)?.nextRetryAt || 0) > now;
}

function recordStaffFastDashboardRefreshFailure(cacheKey) {
  const previous = staffFastDashboardRefreshBackoff.get(cacheKey) || { failures: 0 };
  const failures = Math.min(6, Number(previous.failures || 0) + 1);
  const delayMs = Math.min(60000, 1000 * (2 ** (failures - 1)));
  staffFastDashboardRefreshBackoff.set(cacheKey, { failures, nextRetryAt: Date.now() + delayMs });
}

// C5 (10 Oct 2026): a refresh where one widget timed out used to throw and keep
// the WHOLE old snapshot, so one slow count froze every number until a restart
// (9 Oct 13:47 and 10 Oct 06:42, staff_dashboard_partial:pool_timeout). Now each
// widget is merged on its own: a widget that failed keeps its last good value,
// marked stale with its age; every other widget takes the fresh value.
const STAFF_FAST_WIDGET_KEYS = ['listings', 'my_moderation', 'leads', 'advertising', 'whatsapp', 'sources', 'bank_leads', 'payments'];

function staffWidgetFailed(widget) {
  return staffFastDashboardFallbackReasons(widget || {}).length > 0;
}

function mergeStaffFastDashboardPayload(previous, fresh, { previousAt = Date.now(), now = Date.now() } = {}) {
  const out = cloneDashboardPayload(fresh);
  out.summary = out.summary || {};
  const previousAsOf = previous?.widget_as_of || {};
  const asOf = {};
  const stale = {};
  const unavailable = [];
  for (const key of STAFF_FAST_WIDGET_KEYS) {
    const freshWidget = fresh?.summary?.[key];
    if (freshWidget === undefined) continue;
    if (key === 'listings' && freshWidget?._pending_count_ok === true && staffWidgetFailed(freshWidget)) {
      const previousWidget = previous?.summary?.listings;
      // Number(null) is 0, which is finite. A missing live total must stay missing.
      const finiteCount = (value) => (value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
      const keptLive = finiteCount(previousWidget?.live);
      const freshLive = finiteCount(freshWidget.live);
      const live = freshLive == null ? keptLive : freshLive;
      out.summary.listings = {
        ...(previousWidget || {}),
        ...freshWidget,
        pending_review: finiteCount(freshWidget.pending_review) ?? 0,
        broker_pending_review: finiteCount(freshWidget.broker_pending_review) ?? 0,
        live,
        count_source: freshWidget.count_source || 'review_queue_segment_all',
      };
      delete out.summary.listings._fallback_reason;
      asOf.listings = new Date(now).toISOString();
      if (freshLive == null && keptLive != null) {
        const liveAsOf = previousAsOf.listings || null;
        stale.listings = {
          reason: 'live_count_unavailable',
          as_of: liveAsOf,
          age_ms: liveAsOf ? Math.max(0, now - Date.parse(liveAsOf)) : null,
        };
      }
      continue;
    }
    if (!staffWidgetFailed(freshWidget)) {
      asOf[key] = new Date(now).toISOString();
      continue;
    }
    const reasons = staffFastDashboardFallbackReasons(freshWidget).join(',');
    const previousWidget = previous?.summary?.[key];
    if (previousWidget && !staffWidgetFailed(previousWidget)) {
      out.summary[key] = cloneDashboardPayload(previousWidget);
      if (key === 'whatsapp' && freshWidget.bridge) out.summary[key].bridge = freshWidget.bridge;
      asOf[key] = previousAsOf[key] || new Date(previousAt).toISOString();
      stale[key] = { reason: reasons, as_of: asOf[key], age_ms: Math.max(0, now - Date.parse(asOf[key])) };
    } else {
      asOf[key] = null;
      stale[key] = { reason: reasons, as_of: null, age_ms: null };
      unavailable.push(key);
    }
  }
  if (out.source_intake && out.summary.sources) out.source_intake.summary = out.summary.sources;
  if (out.bank_leads && out.summary.bank_leads) out.bank_leads.summary = out.summary.bank_leads;
  if (out.payments && out.summary.payments) out.payments.summary = out.summary.payments;
  out.widget_as_of = asOf;
  out.stale_widgets = stale;
  out.partial = unavailable.length > 0;
  out.meta = { ...(out.meta || {}), partial: unavailable.length > 0, stale_widgets: Object.keys(stale), unavailable_widgets: unavailable, as_of: new Date(now).toISOString() };
  return out;
}

function refreshStaffFastDashboardCache(req, cacheKey) {
  if (staffFastDashboardRefreshes.has(cacheKey) || staffFastDashboardRefreshIsBackedOff(cacheKey)) return;
  const refresh = buildDashboardFastPayload(req)
    .then((payload) => {
      const previous = staffFastDashboardCache.get(cacheKey);
      const now = Date.now();
      const merged = mergeStaffFastDashboardPayload(previous?.payload, payload, { previousAt: previous?.at || now, now });
      staffFastDashboardCache.set(cacheKey, { at: now, payload: merged });
      if (Object.keys(merged.stale_widgets || {}).length) {
        recordStaffFastDashboardRefreshFailure(cacheKey);
        logger.warn('Staff fast dashboard refreshed with stale widgets', { stale: Object.keys(merged.stale_widgets) });
      } else {
        staffFastDashboardRefreshBackoff.delete(cacheKey);
      }
    })
    .catch((error) => {
      recordStaffFastDashboardRefreshFailure(cacheKey);
      logger.warn('Staff fast dashboard cache refresh failed; retaining last-known-good values', { message: error.message });
    })
    .finally(() => staffFastDashboardRefreshes.delete(cacheKey));
  staffFastDashboardRefreshes.set(cacheKey, refresh);
}

async function dashboardFastPayload(req) {
  const cacheKey = staffFastDashboardCacheKey(req);
  const cached = staffFastDashboardCache.get(cacheKey);
  const now = Date.now();
  if (cached?.payload) {
    if (now - cached.at > STAFF_FAST_DASHBOARD_CACHE_TTL_MS) {
      refreshStaffFastDashboardCache(req, cacheKey);
    }
    return {
      ...cloneDashboardPayload(cached.payload),
      cache: {
        status: now - cached.at > STAFF_FAST_DASHBOARD_CACHE_TTL_MS
          ? (staffFastDashboardRefreshIsBackedOff(cacheKey, now) ? 'stale_backoff' : 'stale_refreshing')
          : 'hit',
        age_ms: now - cached.at,
        ttl_ms: STAFF_FAST_DASHBOARD_CACHE_TTL_MS
      }
    };
  }
  const built = await buildDashboardFastPayload(req);
  const fallbackReasons = staffFastDashboardFallbackReasons(built);
  const builtAt = Date.now();
  const payload = mergeStaffFastDashboardPayload(null, built, { now: builtAt });
  if (!fallbackReasons.length) {
    staffFastDashboardCache.set(cacheKey, { at: builtAt, payload: cloneDashboardPayload(payload) });
    staffFastDashboardRefreshBackoff.delete(cacheKey);
  } else {
    // Keep the good widgets, but mark the entry expired so the next request
    // refreshes the failed ones in the background.
    staffFastDashboardCache.set(cacheKey, { at: builtAt - STAFF_FAST_DASHBOARD_CACHE_TTL_MS - 1, payload: cloneDashboardPayload(payload) });
    recordStaffFastDashboardRefreshFailure(cacheKey);
  }
  return {
    ...payload,
    cache: {
      status: fallbackReasons.length ? 'miss_degraded_not_cached' : 'miss',
      age_ms: 0,
      ttl_ms: STAFF_FAST_DASHBOARD_CACHE_TTL_MS,
      fallback_reasons: fallbackReasons
    }
  };
}

function staffDashboardPanelsCacheKey(req) {
  return String(actorId(req) || req.userAuth?.email || req.userAuth?.phone || 'staff');
}

async function dashboardPanelsPayload(req) {
  const cacheKey = staffDashboardPanelsCacheKey(req);
  const cached = staffDashboardPanelsCache.get(cacheKey);
  const now = Date.now();
  if (cached?.payload && now - cached.at <= STAFF_DASHBOARD_PANEL_CACHE_TTL_MS) {
    return {
      ...cloneDashboardPayload(cached.payload),
      panels_as_of: new Date(cached.at).toISOString(),
      cache: { status: 'hit', age_ms: now - cached.at, ttl_ms: STAFF_DASHBOARD_PANEL_CACHE_TTL_MS }
    };
  }
  if (cached?.promise) {
    const payload = await cached.promise;
    return {
      ...cloneDashboardPayload(payload),
      panels_as_of: new Date().toISOString(),
      cache: { status: 'shared_inflight', age_ms: 0, ttl_ms: STAFF_DASHBOARD_PANEL_CACHE_TTL_MS }
    };
  }
  const promise = buildDashboardPanelsPayload(req)
    .then((payload) => {
      const queryOk = payload?.review_queue_meta?.query_ok === true
        && payload?.broker_review_queue_meta?.query_ok === true;
      if (queryOk) {
        staffDashboardPanelsCache.set(cacheKey, { at: Date.now(), payload: cloneDashboardPayload(payload) });
      } else {
        staffDashboardPanelsCache.delete(cacheKey);
      }
      return payload;
    })
    .catch((error) => {
      staffDashboardPanelsCache.delete(cacheKey);
      throw error;
    });
  staffDashboardPanelsCache.set(cacheKey, { at: now, promise });
  const payload = await promise;
  const queryOk = payload?.review_queue_meta?.query_ok === true
    && payload?.broker_review_queue_meta?.query_ok === true;
  return {
    ...payload,
    panels_as_of: new Date().toISOString(),
    cache: {
      status: queryOk ? 'miss' : 'miss_degraded_not_cached',
      age_ms: 0,
      ttl_ms: queryOk ? STAFF_DASHBOARD_PANEL_CACHE_TTL_MS : 0
    }
  };
}


function listingSummaryWithShortStays(listingSummary, shortTerm, { alreadyIncluded = false } = {}) {
  const n = Number.isFinite(Number(shortTerm)) ? Math.max(0, Number(shortTerm)) : 0;
  const baseLive = (listingSummary?.live == null || listingSummary.live === '' || !Number.isFinite(Number(listingSummary.live)))
    ? null
    : Number(listingSummary.live);
  return {
    ...listingSummary,
    live: baseLive == null ? baseLive : (alreadyIncluded ? baseLive : baseLive + n),
    short_term: n
  };
}

async function buildStaffFastListingSummary() {
  const [publicInventory, reviewRow, totalRow] = await Promise.all([
    loadPublicOpportunitySummary({ timeoutMs: STAFF_DASHBOARD_FAST_COUNT_TIMEOUT_MS })
      .catch((error) => ({
        summary: null,
        meta: {
          fallback_reason: error.code === '57014'
            ? 'statement_timeout'
            : error.code === 'POOL_TIMEOUT' ? 'pool_timeout' : error.code || 'query_failed'
        }
      })),
    safeOne(
      `SELECT
         COUNT(*)::int AS pending_review,
         COUNT(*) FILTER (WHERE ${brokerReviewWhere('p')})::int AS broker_pending_review
       FROM properties p
       WHERE ${staffReviewQueueWhereSql('all', 'p')}`,
      [],
      { pending_review: null, broker_pending_review: null },
      { timeoutMs: STAFF_DASHBOARD_FAST_COUNT_TIMEOUT_MS, label: 'staff_fast_pending_review_count' }
    ),
    safeOne(
      `SELECT GREATEST(COALESCE(reltuples::bigint, 0), 0)::int AS database_total
       FROM pg_class
       WHERE oid = 'properties'::regclass`,
      [],
      { database_total: 0 },
      { timeoutMs: STAFF_DASHBOARD_FAST_WIDGET_TIMEOUT_MS }
    )
  ]);
  const databaseTotal = safeNumberOrNull(totalRow, 'database_total');
  const publicLive = publicInventory?.summary && Number.isFinite(Number(publicInventory.summary.total))
    ? Number(publicInventory.summary.total)
    : null;
  const reviewFailed = Boolean(reviewRow?._fallback_reason);
  const fallbackReasons = [
    reviewRow?._fallback_reason,
    totalRow?._fallback_reason,
    publicInventory?.meta?.fallback_reason
  ].filter(Boolean);
  return listingSummaryWithShortStays({
    database_total: databaseTotal,
    staff_visible_total: databaseTotal,
    pending_review: safeNumberOrNull(reviewRow, 'pending_review'),
    broker_pending_review: safeNumberOrNull(reviewRow, 'broker_pending_review'),
    source_quality_suppressed_pending: 0,
    live: publicLive,
    staff_removed: 0,
    found_online: 0,
    website_submitted: 0,
    count_source: 'review_queue_segment_all',
    // A slow public-inventory count must not freeze this number at the last
    // cached 0. The review-queue total is authoritative when this is true.
    _pending_count_ok: !reviewFailed,
    ...(fallbackReasons.length ? { _fallback_reason: [...new Set(fallbackReasons)].join(',') } : {})
  }, publicInventory?.summary?.short_term, { alreadyIncluded: true });
}

async function runStaffDashboardTasks(tasks = [], concurrency = 3) {
  const results = new Array(tasks.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, concurrency), tasks.length) }, async () => {
    while (nextIndex < tasks.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await tasks[index]();
    }
  });
  await Promise.all(workers);
  return results;
}

const STAFF_SOURCE_PLATFORM_VARIANTS = {
  tiktok: ['tiktok', 'TikTok', 'TIKTOK'],
  youtube: ['youtube', 'YouTube', 'YOUTUBE'],
  facebook: ['facebook', 'Facebook', 'FACEBOOK'],
  x: ['x', 'X', 'twitter', 'Twitter', 'TWITTER']
};
const STAFF_SOURCE_COUNT_FALLBACK = {
  total_sources: 0,
  active_sources: 0,
  tiktok_sources: 0,
  youtube_sources: 0,
  facebook_sources: 0,
  x_sources: 0,
  direct_contact_sources: 0
};

// The fast dashboard used ILIKE on platform, which cannot use
// idx_property_source_registry_platform_status and timed out at 700ms. Equality
// can use that index. If the count still fails, reltuples keeps the widget
// from rendering as "sources unavailable".
async function staffFastSourceSummary() {
  const variants = STAFF_SOURCE_PLATFORM_VARIANTS;
  const counted = await safeOne(
    `SELECT
       COUNT(*)::int AS total_sources,
       COUNT(*) FILTER (WHERE status = 'active')::int AS active_sources,
       COUNT(*) FILTER (WHERE platform = ANY($1::text[]))::int AS tiktok_sources,
       COUNT(*) FILTER (WHERE platform = ANY($2::text[]))::int AS youtube_sources,
       COUNT(*) FILTER (WHERE platform = ANY($3::text[]))::int AS facebook_sources,
       COUNT(*) FILTER (WHERE platform = ANY($4::text[]))::int AS x_sources,
       COUNT(*) FILTER (WHERE can_contact_directly = true)::int AS direct_contact_sources
     FROM property_source_registry`,
    [variants.tiktok, variants.youtube, variants.facebook, variants.x],
    STAFF_SOURCE_COUNT_FALLBACK,
    { timeoutMs: STAFF_DASHBOARD_FAST_COUNT_TIMEOUT_MS }
  );
  if (!counted?._fallback_reason) return counted;
  const estimate = await safeOne(
    `SELECT GREATEST(COALESCE(reltuples::bigint, 0), 0)::int AS total_sources
     FROM pg_class
     WHERE oid = 'property_source_registry'::regclass`,
    [],
    { total_sources: 0 },
    { timeoutMs: STAFF_DASHBOARD_FAST_COUNT_TIMEOUT_MS }
  );
  if (estimate?._fallback_reason) return counted;
  const total = Number(estimate.total_sources) || 0;
  return {
    total_sources: total,
    active_sources: total,
    tiktok_sources: null,
    youtube_sources: null,
    facebook_sources: null,
    x_sources: null,
    direct_contact_sources: null,
    count_source: 'pg_class_reltuples'
  };
}

async function buildDashboardFastPayload(req) {
  const staffId = actorId(req);
  const listingSummary = await buildStaffFastListingSummary();
  const [
    myModeration,
    leadSummary,
    adSummary,
    whatsappSummary,
    sourceSummary,
    mortgageSummary,
    paymentSummary
  ] = await runStaffDashboardTasks([
    () => safeOne(
      `SELECT
         COUNT(*)::int AS total_actions,
         COUNT(*) FILTER (WHERE status_to IN ('approved','live','published'))::int AS approvals,
         COUNT(*) FILTER (WHERE status_to = 'rejected')::int AS rejections,
         COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '1 day')::int AS actions_24h
       FROM property_moderation_events
       WHERE actor_id = $1`,
      [staffId],
      { total_actions: null, approvals: null, rejections: null, actions_24h: null },
      { timeoutMs: STAFF_DASHBOARD_FAST_WIDGET_TIMEOUT_MS, label: 'staff_fast_my_moderation' }
    ),
    () => safeOne(
      `SELECT
         COUNT(*) FILTER (WHERE lead_status = ANY($1::text[]))::int AS open,
         COUNT(*) FILTER (WHERE assigned_to_user_id = $2)::int AS assigned_to_me,
         COUNT(*) FILTER (WHERE priority IN ('high','urgent') OR lead_score >= 50)::int AS hot,
         COUNT(*) FILTER (WHERE next_follow_up_at < NOW() AND lead_status IN ('open','handed_over','contacted','qualified'))::int AS overdue
       FROM leads`,
      [OPEN_LEAD_STATUSES, staffId],
      { open: 0, assigned_to_me: 0, hot: 0, overdue: 0 },
      { timeoutMs: STAFF_DASHBOARD_FAST_WIDGET_TIMEOUT_MS }
    ),
    () => safeOne(
      `SELECT
         COUNT(*) FILTER (WHERE status = ANY($1::text[]))::int AS open_inquiries,
         COUNT(*) FILTER (WHERE assigned_to_user_id = $2)::int AS assigned_to_me,
         COUNT(*) FILTER (WHERE status = 'won')::int AS won_inquiries,
         COALESCE(SUM(estimated_value_ugx) FILTER (WHERE status IN ('proposal_sent','won')), 0)::bigint AS staff_visible_pipeline_ugx
       FROM advertising_inquiries`,
      [OPEN_AD_STATUSES, staffId],
      { open_inquiries: 0, assigned_to_me: 0, won_inquiries: 0, staff_visible_pipeline_ugx: 0 },
      { timeoutMs: STAFF_DASHBOARD_FAST_WIDGET_TIMEOUT_MS }
    ),
    () => safeOne(
      `SELECT
         COUNT(*) FILTER (WHERE status IN ('needs_human','escalated'))::int AS needs_human,
         COUNT(*) FILTER (WHERE status IN ('open','ai_active','awaiting_customer','needs_human','escalated'))::int AS open,
         COUNT(*) FILTER (WHERE last_message_at >= NOW() - INTERVAL '7 days')::int AS active_7d,
         COUNT(*) FILTER (WHERE assigned_to = $1)::int AS assigned_to_me
       FROM whatsapp_conversation_state`,
      [staffId],
      { needs_human: 0, open: 0, active_7d: 0, assigned_to_me: 0 },
      { timeoutMs: STAFF_DASHBOARD_FAST_WIDGET_TIMEOUT_MS }
    ),
    () => staffFastSourceSummary(),
    () => safeOne(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS last_7_days,
         COUNT(*) FILTER (WHERE user_phone IS NOT NULL AND user_phone <> '')::int AS with_phone
       FROM mortgage_enquiries`,
      [],
      { total: 0, last_7_days: 0, with_phone: 0 },
      { timeoutMs: STAFF_DASHBOARD_FAST_WIDGET_TIMEOUT_MS }
    ),
    () => safeOne(
      `SELECT
         (SELECT COUNT(*)::int FROM payment_links WHERE status IN ('created','pending','sent')) AS open_payment_links,
         (SELECT COUNT(*)::int FROM invoices WHERE status IN ('draft','sent','unpaid','pending')) AS open_invoices,
         (SELECT COUNT(*)::int FROM invoices WHERE status = 'paid') AS paid_invoices
       `,
      [],
      { open_payment_links: 0, open_invoices: 0, paid_invoices: 0 },
      { timeoutMs: STAFF_DASHBOARD_FAST_WIDGET_TIMEOUT_MS }
    )
  ], 3);

  const widgetRows = {
    my_moderation: dashboardNullableRow(myModeration),
    leads: dashboardNullableRow(leadSummary),
    advertising: dashboardNullableRow(adSummary),
    whatsapp: dashboardNullableRow(whatsappSummary),
    sources: dashboardNullableRow(sourceSummary),
    bank_leads: dashboardNullableRow(mortgageSummary),
    payments: dashboardNullableRow(paymentSummary)
  };
  const fallbackReasons = staffFastDashboardFallbackReasons({ listingSummary, widgetRows });

  return {
    staff: publicStaffUser(req.userAuth),
    partial: fallbackReasons.length > 0,
    deferred_dashboard_endpoint: '/api/staff/dashboard?panels=1',
    summary: {
      listings: listingSummary,
      my_moderation: widgetRows.my_moderation,
      leads: widgetRows.leads,
      advertising: widgetRows.advertising,
      whatsapp: { ...widgetRows.whatsapp, bridge: { status: 'loading' } },
      sources: widgetRows.sources,
      duplicates: { possible_duplicates: 0 },
      bank_leads: widgetRows.bank_leads,
      payments: widgetRows.payments,
      definitions: staffMetricDefinitions(listingSummary)
    },
    review_queue: [],
    leads: [],
    advertising_inquiries: [],
    whatsapp_conversations: [],
    source_intake: {
      batch_id: SOCIAL_PLATFORM_POST_DISCOVERY_BATCH_ID,
      summary: widgetRows.sources,
      possible_duplicates: 0,
      monitor: await staffSourceMonitorPayload(),
      source_presets: STAFF_SOURCE_PRESETS,
      source_registry: [],
      queued_found_online: [],
      exact_import_endpoint: '/api/staff/source-intake/exact-social/import',
      sweep_endpoint: '/api/staff/source-intake/social-sweep'
    },
    bank_leads: { summary: widgetRows.bank_leads, rows: [] },
    payments: {
      summary: widgetRows.payments,
      staff_payment_profile: publicStaffUser(req.userAuth).payment_profile,
      note: 'Staff can save their payout details here. Payment confirmation, paid invoices, discounts, and refunds remain King/admin controlled.'
    },
    recent_activity: [],
    training: trainingGuide(),
    meta: {
      partial: fallbackReasons.length > 0,
      fallback_reasons: fallbackReasons
    },
    ai: {
      provider: getProviderMeta(),
      assistant_endpoint: '/api/staff/assistant/query'
    }
  };
}

// Panel lists shared by the full dashboard and the deferred panels payload
// (?panels=1). The panels payload lost these in cce22a3 (6 Jul), so a
// dashboard loaded the fast way showed empty leads, WhatsApp and source
// registry lists, and a bridge stuck on "loading".
function staffPanelLeadRows(staffId, panelLimit, options = {}) {
  return safeRows(
    `SELECT l.*, c.name AS contact_name, c.phone AS contact_phone, c.email AS contact_email, c.whatsapp AS contact_whatsapp, p.title AS listing_title
     FROM leads l
     LEFT JOIN contacts c ON c.id = l.contact_id
     LEFT JOIN properties p ON p.id = l.listing_id
     WHERE l.is_test = FALSE AND (l.assigned_to_user_id = $1 OR l.lead_status = ANY($2::text[]))
     ORDER BY CASE WHEN l.assigned_to_user_id = $1 THEN 0 ELSE 1 END, l.created_at DESC
     LIMIT $3`,
    [staffId, OPEN_LEAD_STATUSES, panelLimit],
    options
  );
}

function staffPanelWhatsappConversationRows(staffId, panelLimit, options = {}) {
  // Pick the visible conversations before reading their message/intent payloads.
  // The timestamp-only fallback keeps the existing order for imported rows
  // without last_message_at, using the same per-phone history index.
  return safeRows(
    `WITH candidate_conversations AS MATERIALIZED (
       SELECT c.phone, c.status, c.category, c.priority, c.assigned_to,
              c.last_summary, c.last_message_at, c.last_inbound_at, c.last_outbound_at,
              c.last_ai_reply_at, c.last_human_reply_at, c.metadata, c.updated_at,
              COALESCE(c.last_message_at, (
                SELECT m.created_at
                FROM whatsapp_messages m
                WHERE m.user_phone = c.phone
                ORDER BY m.created_at DESC
                LIMIT 1
              ), c.updated_at) AS panel_sort_at
       FROM whatsapp_conversation_state c
       WHERE c.assigned_to::text = $1::text
          OR c.status IN ('needs_human','escalated','open','ai_active','awaiting_customer')
       ORDER BY panel_sort_at DESC
       LIMIT $2
     )
     SELECT c.phone::text AS phone,
            c.status::text AS status,
            c.category::text AS category,
            c.priority::text AS priority,
            c.assigned_to::text AS assigned_to,
            LEFT(COALESCE(
              lm.payload->>'effectiveBody',
              lm.payload->>'body',
              lm.payload->>'text',
              lm.payload->>'reply',
              c.last_summary,
              lm.message_type,
              'WhatsApp conversation'
            ), 240) AS latest_preview,
            li.detected_intent::text AS last_intent,
            COALESCE(li.language, 'en')::text AS preferred_language,
            c.last_message_at,
            c.last_inbound_at,
            c.last_outbound_at,
            c.last_ai_reply_at,
            c.last_human_reply_at,
            c.metadata,
            c.updated_at
     FROM candidate_conversations c
     LEFT JOIN LATERAL (
       SELECT m.message_type, m.payload
       FROM whatsapp_messages m
       WHERE m.user_phone = c.phone
       ORDER BY m.created_at DESC
       LIMIT 1
     ) lm ON TRUE
     LEFT JOIN LATERAL (
       SELECT i.detected_intent, i.language
       FROM whatsapp_intent_logs i
       WHERE i.user_phone = c.phone
       ORDER BY i.created_at DESC
       LIMIT 1
     ) li ON TRUE
     ORDER BY c.panel_sort_at DESC`,
    [staffId, panelLimit],
    options
  );
}

/** An ID number somebody typed in a chat is King's only (2 Jan 2027). */
function previewsWithoutIdNumbers(rows) {
  return Array.isArray(rows)
    ? rows.map((row) => (row && row.latest_preview ? { ...row, latest_preview: hideTypedIdNumbers(row.latest_preview) } : row))
    : rows;
}

function staffPanelWhatsappBridgeStatus(options = {}) {
  return safeOne(
    `SELECT status, operator_name, unread_count, last_error, last_seen_at,
            EXTRACT(EPOCH FROM (NOW() - last_seen_at))::int AS age_seconds
     FROM whatsapp_web_bridge_clients
     ORDER BY last_seen_at DESC
     LIMIT 1`,
    [],
    { status: 'unknown', operator_name: '', unread_count: 0, last_error: '', last_seen_at: null, age_seconds: null },
    options
  );
}

function staffPanelSourceRegistryRows(panelLimit, options = {}) {
  return safeRows(
    `SELECT id, source_name, platform, source_type, source_url, handle, contact_phone, contact_phone_alt,
            contact_email, districts, listing_types, status, trust_level, consent_status, scrape_policy,
            can_contact_directly, last_seen_at, last_checked_at, notes
     FROM property_source_registry
     WHERE status IN ('active','candidate','review_needed')
     ORDER BY COALESCE(last_seen_at, last_checked_at, created_at) DESC
     LIMIT $1`,
    [panelLimit],
    options
  );
}

// The pending-listing self-join plus md5 photo groups is the heaviest staff
// read. Cache a successful result for a minute and bound it, so a moderator
// refreshing the full dashboard does not start that scan on every request.
async function staffDuplicateGroupSummary() {
  const now = Date.now();
  if (staffDuplicateGroupCache.row && now - staffDuplicateGroupCache.at < STAFF_DUPLICATE_GROUP_CACHE_TTL_MS) {
    return staffDuplicateGroupCache.row;
  }
  const row = await safeOne(
    duplicateGroupsCountSql(activePendingReviewWhere('p')),
    [],
    { possible_duplicates: 0 },
    { timeoutMs: STAFF_DASHBOARD_PANEL_QUERY_TIMEOUT_MS, label: 'staff_duplicate_groups' }
  );
  if (!row?._fallback_reason) {
    staffDuplicateGroupCache.at = now;
    staffDuplicateGroupCache.row = row;
  }
  return row;
}

async function dashboardPayload(req) {
  const staffId = actorId(req);
  const queueLimit = STAFF_DASHBOARD_QUEUE_LIMIT;
  const panelLimit = STAFF_DASHBOARD_PANEL_LIMIT;
  const shortTermCountPromise = loadShortTermPublicCount(db, {
    timeoutMs: STAFF_DASHBOARD_PANEL_QUERY_TIMEOUT_MS
  }).catch(() => 0);
  const [
    listingSummaryRaw,
    myModeration,
    leadSummary,
    adSummary,
    whatsappSummary,
    recentActivity,
    reviewRows,
    brokerReviewRows,
    leadRows,
    adRows,
    whatsappRows,
    whatsappBridge,
    sourceSummary,
    duplicateSummary,
    sourceRows,
    sourceQueueRows,
    mortgageSummary,
    mortgageRows,
    paymentSummary
  ] = await Promise.all([
    safeOne(
      `SELECT
         COUNT(*)::int AS database_total,
         COUNT(*) FILTER (WHERE ${staffVisiblePropertyWhere('p')})::int AS staff_visible_total,
         COUNT(*) FILTER (WHERE ${actionablePendingReviewWhere('p')})::int AS pending_review,
         COUNT(*) FILTER (WHERE ${actionablePendingReviewWhere('p')} AND ${brokerReviewWhere('p')})::int AS broker_pending_review,
         COUNT(*) FILTER (WHERE ${sourceQualitySuppressedPendingWhere('p')})::int AS source_quality_suppressed_pending,
         COUNT(*) FILTER (WHERE ${publicCustomerVisiblePropertyWhere('p')})::int AS live,
         COUNT(*) FILTER (WHERE LOWER(COALESCE(p.status, '')) IN (${sqlList(STAFF_REMOVED_STATUSES)}))::int AS staff_removed,
         COUNT(*) FILTER (WHERE ${staffVisiblePropertyWhere('p')} AND COALESCE(p.extra_fields->>'found_online', p.extra_fields->>'found_online_candidate', p.extra_fields->>'social_search_candidate', '') ~* '^(true|1|yes)$')::int AS found_online,
         COUNT(*) FILTER (WHERE ${staffVisiblePropertyWhere('p')} AND LOWER(COALESCE(p.source, p.listed_via, '')) IN ('website','web'))::int AS website_submitted
       FROM properties p`,
      [],
      { database_total: 0, staff_visible_total: 0, pending_review: 0, broker_pending_review: 0, source_quality_suppressed_pending: 0, live: 0, staff_removed: 0, found_online: 0, website_submitted: 0 },
      { timeoutMs: STAFF_DASHBOARD_PANEL_QUERY_TIMEOUT_MS, label: 'staff_dashboard_listing_summary' }
    ),
    safeOne(
      `SELECT
         COUNT(*)::int AS total_actions,
         COUNT(*) FILTER (WHERE status_to IN ('approved','live','published'))::int AS approvals,
         COUNT(*) FILTER (WHERE status_to = 'rejected')::int AS rejections,
         COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '1 day')::int AS actions_24h
       FROM property_moderation_events
       WHERE actor_id = $1`,
      [staffId],
      { total_actions: 0, approvals: 0, rejections: 0, actions_24h: 0 }
    ),
    safeOne(
      `SELECT
         COUNT(*) FILTER (WHERE lead_status = ANY($1::text[]))::int AS open,
         COUNT(*) FILTER (WHERE assigned_to_user_id = $2)::int AS assigned_to_me,
         COUNT(*) FILTER (WHERE priority IN ('high','urgent') OR lead_score >= 50)::int AS hot,
         COUNT(*) FILTER (WHERE next_follow_up_at < NOW() AND lead_status IN ('open','handed_over','contacted','qualified'))::int AS overdue
       FROM leads`,
      [OPEN_LEAD_STATUSES, staffId],
      { open: 0, assigned_to_me: 0, hot: 0, overdue: 0 }
    ),
    safeOne(
      `SELECT
         COUNT(*) FILTER (WHERE status = ANY($1::text[]))::int AS open_inquiries,
         COUNT(*) FILTER (WHERE assigned_to_user_id = $2)::int AS assigned_to_me,
         COUNT(*) FILTER (WHERE status = 'won')::int AS won_inquiries,
         COALESCE(SUM(estimated_value_ugx) FILTER (WHERE status IN ('proposal_sent','won')), 0)::bigint AS staff_visible_pipeline_ugx
       FROM advertising_inquiries`,
      [OPEN_AD_STATUSES, staffId],
      { open_inquiries: 0, assigned_to_me: 0, won_inquiries: 0, staff_visible_pipeline_ugx: 0 }
    ),
    safeOne(
      `SELECT
         COUNT(*) FILTER (WHERE status IN ('needs_human','escalated'))::int AS needs_human,
         COUNT(*) FILTER (WHERE status IN ('open','ai_active','awaiting_customer','needs_human','escalated'))::int AS open,
         COUNT(*) FILTER (WHERE last_message_at >= NOW() - INTERVAL '7 days')::int AS active_7d,
         COUNT(*) FILTER (WHERE assigned_to = $1)::int AS assigned_to_me
       FROM whatsapp_conversation_state`,
      [staffId],
      { needs_human: 0, open: 0, active_7d: 0, assigned_to_me: 0 }
    ),
    safeRows(
      `SELECT id, action, target_type, target_id, metadata, created_at
       FROM staff_activity_logs
       WHERE staff_user_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [staffId, panelLimit]
    ),
    safeRows(
      `SELECT p.id, p.title, p.description, p.listing_type, p.property_type, p.district, p.area, p.address,
              p.price, p.price_period, p.bedrooms, p.bathrooms, p.title_type,
              p.status, p.moderation_stage, p.moderation_reason, p.created_at, p.updated_at,
              p.inquiry_reference, p.lister_name, p.lister_phone, p.lister_email, p.source, p.listed_via,
              p.lister_type, p.agent_id, p.extra_fields,
              COALESCE(p.extra_fields->>'source_url', p.extra_fields->>'source_post_url', p.extra_fields->>'tiktok_url', p.extra_fields->>'youtube_url', p.extra_fields->>'video_url') AS source_url,
              COALESCE(p.extra_fields->>'source_platform', p.extra_fields->>'source_badge', p.source, p.listed_via) AS source_platform,
              0::int AS duplicate_count,
              img.url AS primary_image_url
       FROM properties p
       LEFT JOIN LATERAL (
         SELECT url FROM property_images i WHERE i.property_id = p.id AND COALESCE(i.slot_key, '') <> 'source_evidence_card' ORDER BY i.is_primary DESC, i.sort_order ASC, i.created_at ASC LIMIT 1
       ) img ON true
       WHERE ${actionablePendingReviewWhere('p')}
         AND NOT ${brokerReviewWhere('p')}
       ORDER BY ${STAFF_REVIEW_QUEUE_ORDER}
       LIMIT $1`,
      [STAFF_DASHBOARD_QUEUE_LIMIT]
    ),
    safeRows(
      `SELECT p.id, p.title, p.description, p.listing_type, p.property_type, p.district, p.area, p.address,
              p.price, p.price_period, p.bedrooms, p.bathrooms, p.title_type,
              p.status, p.moderation_stage, p.moderation_reason, p.created_at, p.updated_at,
              p.inquiry_reference, p.lister_name, p.lister_phone, p.lister_email, p.source, p.listed_via,
              p.lister_type, p.agent_id, p.extra_fields,
              COALESCE(p.extra_fields->>'source_url', p.extra_fields->>'source_post_url', p.extra_fields->>'tiktok_url', p.extra_fields->>'youtube_url', p.extra_fields->>'video_url') AS source_url,
              COALESCE(p.extra_fields->>'source_platform', p.extra_fields->>'source_badge', p.source, p.listed_via) AS source_platform,
              0::int AS duplicate_count,
              img.url AS primary_image_url
       FROM properties p
       LEFT JOIN LATERAL (
         SELECT url FROM property_images i WHERE i.property_id = p.id AND COALESCE(i.slot_key, '') <> 'source_evidence_card' ORDER BY i.is_primary DESC, i.sort_order ASC, i.created_at ASC LIMIT 1
       ) img ON true
       WHERE ${actionablePendingReviewWhere('p')}
         AND ${brokerReviewWhere('p')}
       ORDER BY ${STAFF_REVIEW_QUEUE_ORDER}
       LIMIT $1`,
      [STAFF_DASHBOARD_QUEUE_LIMIT]
    ),
    staffPanelLeadRows(staffId, panelLimit),
    safeRows(
      `SELECT id, full_name, business_name, email, phone, product_interests, target_locations,
              target_listing_types, budget_ugx, status, estimated_value_ugx, assigned_to_user_id,
              internal_notes, created_at, updated_at
       FROM advertising_inquiries
       WHERE assigned_to_user_id = $1 OR status = ANY($2::text[])
       ORDER BY CASE WHEN assigned_to_user_id = $1 THEN 0 ELSE 1 END, created_at DESC
       LIMIT $3`,
      [staffId, OPEN_AD_STATUSES, panelLimit]
    ),
    staffPanelWhatsappConversationRows(staffId, panelLimit).then(previewsWithoutIdNumbers),
    staffPanelWhatsappBridgeStatus(),
    staffFastSourceSummary(),
    // C10: groups of pending listings with strong evidence only.
    staffDuplicateGroupSummary(),
    staffPanelSourceRegistryRows(panelLimit),
    safeRows(
      `SELECT p.id, p.title, p.area, p.district, p.status, p.updated_at,
              COALESCE(p.extra_fields->>'source_platform', p.source, p.listed_via) AS platform,
              COALESCE(p.extra_fields->>'source_url', p.extra_fields->>'source_post_url', p.extra_fields->>'youtube_url', p.extra_fields->>'tiktok_url') AS source_url,
              p.lister_phone,
              COALESCE(p.extra_fields->>'source_name', p.lister_name, 'Found online') AS source_name
       FROM properties p
       WHERE ${pendingReviewWhere('p')}
         AND (
           COALESCE(p.extra_fields->>'found_online', p.extra_fields->>'found_online_candidate', p.extra_fields->>'social_search_candidate', '') ~* '^(true|1|yes)$'
           OR COALESCE(p.extra_fields->>'source_url', p.extra_fields->>'source_post_url', p.extra_fields->>'youtube_url', p.extra_fields->>'tiktok_url', '') <> ''
         )
       ORDER BY COALESCE(p.updated_at, p.created_at) DESC
       LIMIT $1`,
      [STAFF_DASHBOARD_PANEL_SCAN_LIMIT]
    ),
    safeOne(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS last_7_days,
         COUNT(*) FILTER (WHERE user_phone IS NOT NULL AND user_phone <> '')::int AS with_phone
       FROM mortgage_enquiries`,
      [],
      { total: 0, last_7_days: 0, with_phone: 0 }
    ),
    safeRows(
      `SELECT id, user_phone, property_price, property_purpose, deposit_percent, term_years,
              household_income, payload, created_at
       FROM mortgage_enquiries
       ORDER BY created_at DESC
       LIMIT $1`,
      [panelLimit]
    ),
    safeOne(
      `SELECT
         (SELECT COUNT(*)::int FROM payment_links WHERE status IN ('created','pending','sent')) AS open_payment_links,
         (SELECT COUNT(*)::int FROM invoices WHERE status IN ('draft','sent','unpaid','pending')) AS open_invoices,
         (SELECT COUNT(*)::int FROM invoices WHERE status = 'paid') AS paid_invoices
       `,
      [],
      { open_payment_links: 0, open_invoices: 0, paid_invoices: 0 }
    )
  ]);

  // No JS-side filtering here: the lists must match the header count exactly.
  const listingSummary = listingSummaryWithShortStays(
    listingSummaryRaw,
    await shortTermCountPromise,
    { alreadyIncluded: false }
  );
  const activeReviewRows = staffModerationPanelRows(reviewRows, queueLimit);
  const activeBrokerReviewRows = staffModerationPanelRows(brokerReviewRows, queueLimit);
  const pendingTotal = safeNumber(listingSummary, 'pending_review');
  const brokerPendingTotal = safeNumber(listingSummary, 'broker_pending_review');
  const activeSourceQueueRows = staffActiveReviewRows(sourceQueueRows, panelLimit);

  return {
    staff: publicStaffUser(req.userAuth),
    summary: {
      listings: listingSummary,
      my_moderation: myModeration,
      leads: leadSummary,
      advertising: adSummary,
      whatsapp: { ...whatsappSummary, bridge: whatsappBridge },
      sources: sourceSummary,
      duplicates: duplicateSummary,
      bank_leads: mortgageSummary,
      payments: paymentSummary,
      definitions: staffMetricDefinitions(listingSummary)
    },
    review_queue: activeReviewRows,
    review_queue_meta: staffReviewQueueMeta('main', activeReviewRows.length, Math.max(0, pendingTotal - brokerPendingTotal)),
    broker_review_queue: activeBrokerReviewRows,
    broker_review_queue_meta: staffReviewQueueMeta('broker', activeBrokerReviewRows.length, brokerPendingTotal),
    leads: leadRows,
    advertising_inquiries: adRows,
    whatsapp_conversations: whatsappRows,
    source_intake: {
      batch_id: SOCIAL_PLATFORM_POST_DISCOVERY_BATCH_ID,
      summary: sourceSummary,
      possible_duplicates: safeNumber(duplicateSummary, 'possible_duplicates'),
      source_quality_suppressed: {
        pending_count: safeNumber(listingSummary, 'source_quality_suppressed_pending'),
        hidden_from_active_review: true,
        reason: 'Construction tutorials, design showcases, building-cost videos, and similar non-listing source posts are filtered out of the active moderator queue.'
      },
      monitor: await staffSourceMonitorPayload(),
      source_presets: STAFF_SOURCE_PRESETS,
      source_registry: sourceRows,
      queued_found_online: activeSourceQueueRows,
      exact_import_endpoint: '/api/staff/source-intake/exact-social/import',
      sweep_endpoint: '/api/staff/source-intake/social-sweep'
    },
    bank_leads: {
      summary: mortgageSummary,
      rows: mortgageRows
    },
    payments: {
      summary: paymentSummary,
      staff_payment_profile: publicStaffUser(req.userAuth).payment_profile,
      note: 'Staff can save their payout details here. Payment confirmation, paid invoices, discounts, and refunds remain King/admin controlled.'
    },
    recent_activity: recentActivity,
    training: trainingGuide(),
    ai: {
      provider: getProviderMeta(),
      assistant_endpoint: '/api/staff/assistant/query'
    }
  };
}

async function buildDashboardPanelsPayload(req) {
  const staffId = actorId(req);
  const queueLimit = STAFF_DASHBOARD_QUEUE_LIMIT;
  const panelLimit = STAFF_DASHBOARD_PANEL_LIMIT;
  const panelQueryOptions = { timeoutMs: STAFF_DASHBOARD_PANEL_QUERY_TIMEOUT_MS };
  // Each with its own statement timeout, so one slow list cannot blank the rest.
  const foundOnlineWhere = `${actionablePendingReviewWhere('p')} AND ${foundOnlineReviewWhere('p')}`;
  const [leadRows, whatsappRows, whatsappBridge, sourceRegistryRows, foundOnlineRows, foundOnlineCount, pendingCount, duplicateSummary] = await Promise.all([
    staffPanelLeadRows(staffId, panelLimit, { ...panelQueryOptions, label: 'staff_panel_leads' }),
    staffPanelWhatsappConversationRows(staffId, panelLimit, { ...panelQueryOptions, label: 'staff_panel_whatsapp' }).then(previewsWithoutIdNumbers),
    staffPanelWhatsappBridgeStatus({ ...panelQueryOptions, label: 'staff_panel_bridge' }),
    staffPanelSourceRegistryRows(panelLimit, { ...panelQueryOptions, label: 'staff_panel_source_registry' }),
    safeRows(
      `WITH found_online_candidates AS MATERIALIZED (
         SELECT p.id, p.created_at
         FROM properties p
         WHERE ${foundOnlineWhere}
       ),
       paged_found_online AS MATERIALIZED (
         SELECT p.id
         FROM found_online_candidates p
         ORDER BY ${STAFF_REVIEW_QUEUE_ORDER}
         LIMIT $1
       )
       SELECT p.id, p.title, p.area, p.district, p.status, p.created_at, p.updated_at,
              COALESCE(p.extra_fields->>'source_platform', p.source, p.listed_via) AS platform,
              COALESCE(p.extra_fields->>'source_url', p.extra_fields->>'source_post_url', p.extra_fields->>'youtube_url', p.extra_fields->>'tiktok_url', p.extra_fields->>'video_url') AS source_url,
              COALESCE(p.extra_fields->>'source_name', p.lister_name, 'Found online') AS source_name
       FROM properties p
       JOIN paged_found_online q ON q.id = p.id
       ORDER BY ${STAFF_REVIEW_QUEUE_ORDER}`,
      [panelLimit],
      { ...panelQueryOptions, label: 'staff_panel_found_online' }
    ),
    safeOne(
      `SELECT COUNT(*)::int AS total FROM properties p WHERE ${foundOnlineWhere}`,
      [],
      { total: null },
      { ...panelQueryOptions, label: 'staff_panel_found_online_count' }
    ),
    safeOne(
      `SELECT
         COUNT(*)::int AS pending_review,
         COUNT(*) FILTER (WHERE ${brokerReviewWhere('p')})::int AS broker_pending_review
       FROM properties p
       WHERE ${staffReviewQueueWhereSql('all', 'p')}`,
      [],
      { pending_review: null, broker_pending_review: null },
      { ...panelQueryOptions, label: 'staff_panel_pending_review_count' }
    ),
    // staff-panels-duplicate-risk-20261101: the fast payload ships 0 and the
    // page never loads the full payload, so the panels must carry the count.
    staffDuplicateGroupSummary()
  ]);
  const [recentActivity, reviewResult] = await Promise.all([
    safeRows(
      `SELECT id, action, target_type, target_id, metadata, created_at
       FROM staff_activity_logs
       WHERE staff_user_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [staffId, panelLimit],
      { ...panelQueryOptions, label: 'staff_panel_recent_activity' }
    ),
    safeRowsResult(
      `WITH panel_candidates AS MATERIALIZED (
         SELECT p.id
         FROM properties p
         WHERE ${actionablePendingReviewWhere('p')}
         ORDER BY ${STAFF_REVIEW_QUEUE_ORDER}
         LIMIT $1
       )
       SELECT p.id, p.title, p.listing_type, p.property_type, p.district, p.area,
              p.price,
              p.status, p.moderation_stage, p.moderation_reason, p.created_at, p.updated_at,
              p.inquiry_reference, p.lister_name, p.lister_phone, p.lister_email, p.source, p.listed_via,
              p.lister_type, p.agent_id,
              jsonb_build_object(
                'broker_submission', p.extra_fields->>'broker_submission',
                'broker_agent_id', p.extra_fields->>'broker_agent_id',
                'found_online', p.extra_fields->>'found_online',
                'found_online_candidate', p.extra_fields->>'found_online_candidate',
                'social_search_candidate', p.extra_fields->>'social_search_candidate',
                'source_url', p.extra_fields->>'source_url',
                'source_post_url', p.extra_fields->>'source_post_url',
                'tiktok_url', p.extra_fields->>'tiktok_url',
                'youtube_url', p.extra_fields->>'youtube_url',
                'video_url', p.extra_fields->>'video_url',
                'source_name', p.extra_fields->>'source_name',
                'source_platform', p.extra_fields->>'source_platform',
                'media_validation_status', p.extra_fields->>'media_validation_status',
                'video_recovery_required', COALESCE(p.extra_fields->'video_recovery_required', 'false'::jsonb),
                'media_quality_blockers', COALESCE(p.extra_fields->'media_quality_blockers', '[]'::jsonb),
                'source_evidence_urls', COALESCE(p.extra_fields->'source_evidence_urls', '[]'::jsonb),
                'public_image_count', COALESCE(p.extra_fields->'public_image_count', '0'::jsonb),
                'primary_image_url', p.extra_fields->>'primary_image_url',
                'possible_duplicate_of', p.extra_fields->'possible_duplicate_of'
              ) AS extra_fields,
              COALESCE(p.extra_fields->>'source_url', p.extra_fields->>'source_post_url', p.extra_fields->>'tiktok_url', p.extra_fields->>'youtube_url', p.extra_fields->>'video_url') AS source_url,
              COALESCE(p.extra_fields->>'source_platform', p.extra_fields->>'source_badge', p.source, p.listed_via) AS source_platform,
              COALESCE(p.extra_fields->>'source_platform', p.extra_fields->>'source_badge', p.source, p.listed_via) AS platform,
              COALESCE(p.extra_fields->>'source_name', p.lister_name, 'Found online') AS source_name,
              0::int AS duplicate_count,
              NULL::text AS primary_image_url
       FROM properties p
       JOIN panel_candidates c ON c.id = p.id
       ORDER BY ${STAFF_REVIEW_QUEUE_ORDER}
       LIMIT $1`,
      [STAFF_DASHBOARD_PANEL_SCAN_LIMIT],
      { ...panelQueryOptions, label: 'staff_panel_review_queue' }
    )
  ]);
  // Broker rows go only to the broker queue, so no listing renders twice.
  const reviewQueue = staffModerationPanelRows(reviewResult.rows.filter((row) => !rowIsBrokerReview(row)), queueLimit);
  const brokerReviewQueue = staffModerationPanelRows(reviewResult.rows.filter(rowIsBrokerReview), queueLimit);

  const pendingCountOk = pendingCount && !pendingCount._fallback_reason
    && Number.isFinite(Number(pendingCount.pending_review))
    && Number.isFinite(Number(pendingCount.broker_pending_review));
  const duplicateSummaryOk = duplicateSummary && !duplicateSummary._fallback_reason
    && Number.isFinite(Number(duplicateSummary.possible_duplicates));
  const panelSummary = {
    ...(pendingCountOk ? {
      listings: {
        pending_review: Number(pendingCount.pending_review),
        broker_pending_review: Number(pendingCount.broker_pending_review),
        count_source: 'review_queue_segment_all',
      }
    } : {}),
    ...(duplicateSummaryOk ? { duplicates: duplicateSummary } : {}),
  };
  return {
    staff: publicStaffUser(req.userAuth),
    panel_payload: true,
    ...(Object.keys(panelSummary).length ? { summary: panelSummary } : {}),
    review_queue: reviewQueue,
    review_queue_meta: {
      ...staffReviewQueueMeta('main', reviewQueue.length, null),
      source_quality_filter: 'stored_suppression_flag_only',
      returned_count: reviewQueue.length,
      query_ok: reviewResult.ok,
      query_error: reviewResult.error,
      timed_out: reviewResult.timed_out,
      empty_is_authoritative: reviewResult.ok
    },
    broker_review_queue: brokerReviewQueue,
    broker_review_queue_meta: {
      ...staffReviewQueueMeta('broker', brokerReviewQueue.length, null),
      source_quality_filter: 'stored_suppression_flag_only',
      returned_count: brokerReviewQueue.length,
      query_ok: reviewResult.ok,
      query_error: reviewResult.error,
      timed_out: reviewResult.timed_out,
      empty_is_authoritative: reviewResult.ok
    },
    recent_activity: recentActivity,
    leads: leadRows,
    whatsapp_conversations: whatsappRows,
    whatsapp_bridge: whatsappBridge,
    source_intake: {
      source_registry: sourceRegistryRows,
      // Oldest first, from the same set the review queue's found_online
      // segment pages through, so "Load more" continues exactly where this
      // stops. (It used to be the first 8 of a scan, with no total.)
      queued_found_online: foundOnlineRows,
      queued_found_online_meta: staffFoundOnlinePanelMeta(foundOnlineRows, foundOnlineCount?.total, panelLimit)
    }
  };
}

/**
 * A timestamp as an ISO string, or null when it is not one.
 *
 * pg hands back timestamptz columns as JavaScript Dates, and cleanText(Date)
 * turns one into "Tue Oct 06 2026 12:55:57 GMT+0100 (British Summer Time)",
 * which Postgres rejects as a timestamptz. A moderator saving a USD preview hit
 * that on every row whose price_fx_as_of already had a value.
 */
function toIsoTimestampOrNull(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const text = String(value).trim();
  if (!text) return null;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

// True for a 0,0 pin, or a longitude of 0 (nowhere near Uganda). A latitude of
// about 0 is real here (the equator crosses Uganda), so it is kept when the
// longitude is real. Only applies when a coordinate was sent at all.
function isMissingPin(latitude, longitude) {
  const sent = (value) => value !== undefined && value !== null && String(value).trim() !== '';
  if (!sent(latitude) && !sent(longitude)) return false;
  const lat = toNullableFloat(latitude);
  const lng = toNullableFloat(longitude);
  const zero = (value) => value != null && Math.abs(value) < 1e-9;
  return (zero(lat) && (lng == null || zero(lng))) || zero(lng);
}

function normalizeStaffListingPatch(existing = {}, patch = {}) {
  const normalized = safeJsonObject(patch, {});
  if (!Object.prototype.hasOwnProperty.call(normalized, 'listing_type')) {
    const typeAlias = normalized.listingType ?? normalized.type ?? normalized.category;
    if (typeAlias != null) normalized.listing_type = typeAlias;
  }
  if (!Object.prototype.hasOwnProperty.call(normalized, 'latitude')) {
    const latAlias = normalized.lat;
    if (latAlias != null) normalized.latitude = latAlias;
  }
  if (!Object.prototype.hasOwnProperty.call(normalized, 'longitude')) {
    const lngAlias = normalized.lng ?? normalized.lon ?? normalized.long;
    if (lngAlias != null) normalized.longitude = lngAlias;
  }
  // A 0,0 pin (Null Island, in the Gulf of Guinea) is never a real listing
  // location; "Use current pin" saved one when the map pin wasn't ready (P5).
  // Treat it as missing: neither coordinate is saved and the stored pin stays.
  if (isMissingPin(normalized.latitude, normalized.longitude)) {
    delete normalized.latitude;
    delete normalized.longitude;
    delete normalized.lat;
    delete normalized.lng;
    delete normalized.lon;
    delete normalized.long;
  }
  if (!Object.prototype.hasOwnProperty.call(normalized, 'land_title_available')) {
    const landTitleAlias = normalized.landTitleAvailable ?? normalized.title_available ?? normalized.titleAvailable;
    if (landTitleAlias != null) normalized.land_title_available = landTitleAlias;
  }
  // The review form's Town dropdown is saved as `city`. Accept `town` when
  // that is the only key a caller sent.
  if (!Object.prototype.hasOwnProperty.call(normalized, 'city') && Object.prototype.hasOwnProperty.call(normalized, 'town')) {
    normalized.city = normalized.town;
  }
  const currentExtra = safeJsonObject(existing.extra_fields, {});
  const base = {
    area: Object.prototype.hasOwnProperty.call(normalized, 'area') ? cleanText(normalized.area) : cleanText(existing.area),
    district: Object.prototype.hasOwnProperty.call(normalized, 'district') ? cleanText(normalized.district) : cleanText(existing.district),
    region: Object.prototype.hasOwnProperty.call(normalized, 'region') ? cleanText(normalized.region) : cleanText(currentExtra.region),
    city: Object.prototype.hasOwnProperty.call(normalized, 'city') ? cleanText(normalized.city) : cleanText(currentExtra.city),
    neighborhood: Object.prototype.hasOwnProperty.call(normalized, 'neighborhood') ? cleanText(normalized.neighborhood) : cleanText(currentExtra.neighborhood)
  };
  // "Luweero" and "Jinja City" are the same districts as Luwero and Jinja.
  // Compare and save the canonical district so a town of that name is not
  // rejected as belonging to a different district.
  const canonicalDistrictName = normalizeDistrict(base.district);
  if (canonicalDistrictName) {
    base.district = canonicalDistrictName;
    normalized.district = canonicalDistrictName;
  }

  // B04113: the row was harvested as area "Kampala" (a district). Staff chose
  // District Wakiso and Town Nansana, and the stale district-level area made
  // the save fail with "Kampala belongs to Kampala, not Wakiso". A district or
  // region name left in the area box is not a place; the town chosen in this
  // save, when it belongs to the chosen district, replaces it.
  if (base.area && base.district) {
    const staleAreaNode = canonicalizeUgandaLocation(base.area);
    const staleIsBroad = Boolean(staleAreaNode && ['district', 'region'].includes(staleAreaNode.level))
      || DISTRICTS.some((name) => name.toLowerCase() === base.area.toLowerCase());
    const chosenPlace = base.neighborhood || base.city;
    const chosenDistrict = chosenPlace ? districtForKnownArea(chosenPlace) : '';
    if (staleIsBroad && districtForKnownArea(base.area) !== base.district && chosenDistrict === base.district) {
      normalized.area = chosenPlace;
      base.area = chosenPlace;
    }
  }
  const knownAreaDistrict = districtForKnownArea(base.area) || districtForKnownArea(base.neighborhood) || districtForKnownArea(base.city);
  const callerSuppliedDistrict = Object.prototype.hasOwnProperty.call(normalized, 'district');
  const errors = [];
  if (knownAreaDistrict && base.district && base.district !== knownAreaDistrict
    && placeAlsoInDistrict(base.area || base.neighborhood || base.city, base.district)) {
    // The same name in the chosen district: keep the district.
  } else if (knownAreaDistrict && base.district && base.district !== knownAreaDistrict && callerSuppliedDistrict) {
    errors.push(`${base.area || base.neighborhood || base.city} belongs to ${knownAreaDistrict}, not ${base.district}`);
  } else if (knownAreaDistrict && (!base.district || base.district !== knownAreaDistrict)) {
    normalized.district = knownAreaDistrict;
    base.district = knownAreaDistrict;
  }
  if (base.district && DISTRICTS.includes(base.district) && !base.region) {
    normalized.region = regionForDistrict(base.district);
    base.region = normalized.region;
  }
  // Saving the town alone used to send the district name as the area (the
  // neighbourhood dropdown had been cleared) and fail with "must be more
  // specific than a district". Keep the specific place already on the listing.
  const neighborhoodProvided = Object.prototype.hasOwnProperty.call(normalized, 'neighborhood');
  const neighborhoodText = neighborhoodProvided ? cleanText(normalized.neighborhood) : cleanText(currentExtra.neighborhood);
  const areaNode = base.area ? canonicalizeUgandaLocation(base.area, base.district) : null;
  const areaIsBroad = !base.area
    || (base.district && base.area.toLowerCase() === base.district.toLowerCase())
    || Boolean(areaNode && ['district', 'region'].includes(areaNode.level));
  // An explicit clear of both the area box and the neighbourhood must stay
  // clear. Restoring the previous place is only for a town-only save that
  // still sent the district name in the area box.
  const areaExplicitlyCleared = Object.prototype.hasOwnProperty.call(normalized, 'area') && !cleanText(normalized.area);
  const neighborhoodExplicitlyCleared = neighborhoodProvided && !neighborhoodText;
  if (areaIsBroad && !(areaExplicitlyCleared && neighborhoodExplicitlyCleared)) {
    const keptRaw = neighborhoodText || cleanText(currentExtra.neighborhood) || cleanText(existing.area);
    const keptNode = keptRaw ? canonicalizeUgandaLocation(keptRaw, base.district) : null;
    if (keptNode && !['district', 'region'].includes(keptNode.level)) {
      normalized.area = keptNode.name;
      if (!neighborhoodText) normalized.neighborhood = keptNode.name;
      base.area = keptNode.name;
      base.neighborhood = neighborhoodText || keptNode.name;
    }
  }
  // The district name is not an area or a neighbourhood. Drop it so a save
  // does not fail with "must be more specific than a district" and does not
  // store Wakiso as the place when staff only chose a town.
  if (base.district && base.area && base.area.toLowerCase() === base.district.toLowerCase()) {
    normalized.area = '';
    base.area = '';
  }
  if (base.district && base.neighborhood && base.neighborhood.toLowerCase() === base.district.toLowerCase()) {
    normalized.neighborhood = '';
    base.neighborhood = '';
  }
  // C11: a town staff pick in this save is kept (it used to revert to the area's default town).
  const hierarchy = normalizeReviewLocationHierarchy(base, { preferChosenCity: Object.prototype.hasOwnProperty.call(normalized, 'city') && Boolean(cleanText(normalized.city)) });
  errors.push(...hierarchy.errors);
  // Neighbourhood Najjera under town Kira: the area text may still be the
  // town. Keep the child as the saved place instead of rewriting it to Kira.
  const childPlace = hierarchy.neighborhood && hierarchy.canonical && hierarchy.neighborhood !== hierarchy.canonical.name
    ? canonicalizeUgandaLocation(hierarchy.neighborhood, hierarchy.district || base.district)
    : null;
  if (childPlace && !['district', 'region', 'city'].includes(childPlace.level)) {
    hierarchy.canonical = childPlace;
    hierarchy.neighborhood = childPlace.name;
    if (childPlace.town && !hierarchy.city) hierarchy.city = childPlace.town;
  }
  const canonical = hierarchy.canonical || canonicalizeUgandaLocation(base.area, base.district);
  if (canonical && !['district', 'region'].includes(canonical.level)) {
    normalized.area = canonical.name;
    normalized.district = canonical.district;
    normalized.region = regionForDistrict(canonical.district);
    base.area = canonical.name;
    base.district = canonical.district;
    base.region = normalized.region;
  }

  const listingTypeRaw = cleanText(normalized.listing_type || normalized.listingType || normalized.type || normalized.category);
  if (listingTypeRaw) {
    const listingType = listingTypeRaw.toLowerCase() === 'students' ? 'student' : listingTypeRaw.toLowerCase();
    if (!LISTING_TYPES.includes(listingType)) errors.push('listing_type must be sale, rent, land, commercial, or student');
    normalized.listing_type = listingType;
  }

  if (Object.prototype.hasOwnProperty.call(normalized, 'district') && normalized.district && !DISTRICTS.includes(cleanText(normalized.district))) {
    errors.push('district must be one of Uganda\'s valid districts');
  }

  const sourceCurrencyInput = normalized.price_original_currency ?? normalized.price_currency;
  if (sourceCurrencyInput != null) {
    normalized.price_original_currency = cleanText(sourceCurrencyInput).toUpperCase();
    if (!['UGX', 'USD'].includes(normalized.price_original_currency)) {
      errors.push('price_original_currency must be UGX or USD');
    }
    normalized.price_currency = 'UGX';
  }
  // Convert from USD only when this edit gives both the currency and the USD
  // amount. A price on its own is shillings and is never saved as a USD
  // original (that is how UGX figures got multiplied by 3,800 again).
  const currencyGivenNow = sourceCurrencyInput != null;
  const originalGivenNow = Object.prototype.hasOwnProperty.call(normalized, 'price_original');
  const patchSourceUsd = normalized.price_original;
  const pickedUsdNow = currencyGivenNow && cleanText(sourceCurrencyInput).toUpperCase() === 'USD';
  const poaPickedNow = String(normalized.price_period || '').trim().toLowerCase() === 'poa'
    || (Object.prototype.hasOwnProperty.call(normalized, 'price_on_application')
      && ['true', '1', 'yes', 'on'].includes(String(normalized.price_on_application).trim().toLowerCase())
      && positiveCanonicalPrice(normalized.price) == null);
  let effectiveCurrency = normalized.price_original_currency || existing.price_original_currency || 'UGX';
  if (effectiveCurrency === 'USD' && !(currencyGivenNow && originalGivenNow)) {
    if (pickedUsdNow && poaPickedNow) {
      // USD picked with Price on application and no USD amount: keep USD.
    } else if (Object.prototype.hasOwnProperty.call(normalized, 'price')) {
      normalized.price_original_currency = 'UGX';
      effectiveCurrency = 'UGX';
    } else if (originalGivenNow || currencyGivenNow) {
      errors.push('Give the USD amount and the currency together to convert a USD price');
    }
  }
  // On a USD-source row the form still sends the USD amount from its box. A
  // POA tick (with the UGX price blank) or the POA period must not be turned
  // back into a price by converting that amount; it used to persist only after
  // switching the currency to UGX.
  const poaRequestedNow = String(normalized.price_period || '').trim().toLowerCase() === 'poa'
    || (Object.prototype.hasOwnProperty.call(normalized, 'price_on_application')
      && ['true', '1', 'yes', 'on'].includes(String(normalized.price_on_application).trim().toLowerCase())
      && positiveCanonicalPrice(normalized.price) == null);
  if (effectiveCurrency === 'USD' && currencyGivenNow && originalGivenNow && !poaRequestedNow) {
    const originalAmount = toNullableFloat(normalized.price_original);
    const fxRate = toNullableFloat(normalized.price_fx_rate_ugx ?? existing.price_fx_rate_ugx) || require('../utils/propertyPriceCurrency').configuredUsdToUgxRate();
    if (originalAmount == null || originalAmount <= 0) errors.push('price_original must be a positive USD amount');
    // Above USD 3,000,000 is allowed only when the listing text writes that
    // same figure as dollars and the shilling value is sensible.
    const usdLooksLikeShillings = require('../utils/propertyPriceCurrency').usdOriginalLooksLikeShillings(originalAmount, require('../utils/propertyPriceCurrency').listingDollarEvidenceText(existing, normalized), {
      category: normalized.listing_type || existing.listing_type,
      transactionType: normalized.transaction_type || existing.transaction_type,
      pricePeriod: normalized.price_period || existing.price_period,
      convertedUgx: fxRate > 0 ? originalAmount * fxRate : undefined
    });
    if (usdLooksLikeShillings) errors.push('A USD amount above 3,000,000 looks like a shilling price; enter it as UGX');
    if (fxRate == null || fxRate <= 0) errors.push('price_fx_rate_ugx must be positive for USD prices');
    if (originalAmount > 0 && !usdLooksLikeShillings && fxRate > 0) {
      normalized.price = Math.round(originalAmount * fxRate);
      normalized.price_fx_rate_ugx = fxRate;
      normalized.price_fx_as_of = toIsoTimestampOrNull(normalized.price_fx_as_of) || toIsoTimestampOrNull(existing.price_fx_as_of) || new Date().toISOString();
    }
  }
  if (effectiveCurrency === 'UGX' && Object.prototype.hasOwnProperty.call(normalized, 'price')) {
    normalized.price_original = toNullableFloat(normalized.price);
    normalized.price_fx_rate_ugx = null;
    normalized.price_fx_as_of = null;
  }
  if (Object.prototype.hasOwnProperty.call(normalized, 'price') && Number(normalized.price) > 1e12) {
    errors.push('price is over UGX 1 trillion; please check the number');
  }
  if (Object.prototype.hasOwnProperty.call(normalized, 'price_period')) {
    normalized.price_period = require('../utils/propertyPriceCurrency').normalizePricePeriodForWrite(normalized.price_period);
    // C20: choosing "Price on application" as the period is a POA listing.
    if (normalized.price_period === 'poa') normalized.price_on_application = true;
  }
  // A canonical amount typed into Preview & edit wins over the POA checkbox
  // that was already on because the stored price was null. The POA period, or
  // the checkbox with the price left blank, still saves Price on application.
  const priceChoice = resolveStaffPriceChoice(normalized, existing);
  Object.assign(normalized, priceChoice.patch);
  normalized.__priceChoice = priceChoice.mode;
  // Keep the USD source amount when Preview & edit saves POA, as approval does.
  if (priceChoice.mode === 'poa' && String(effectiveCurrency).toUpperCase() === 'USD') {
    const supplied = toNullableFloat(patchSourceUsd);
    const retained = originalGivenNow
      ? supplied
      : require('../utils/listingSourcePrice').retainedUsdSourceAmount(existing);
    normalized.price_original_currency = 'USD';
    normalized.price_original = retained > 0 ? retained : null;
    // The moderator picked USD, so the stored currency is USD, also when no
    // USD amount was given.
    normalized.price_currency = 'USD';
  }
  // Thousand separators ("1,000,000,000") are a real amount. The UGX original
  // has to follow the resolved number, not parseFloat of the commas.
  if (effectiveCurrency === 'UGX' && priceChoice.mode === 'amount') {
    normalized.price_original = normalized.price;
    normalized.price_fx_rate_ugx = null;
    normalized.price_fx_as_of = null;
  }
  if (priceChoice.mode === 'amount' && Number(normalized.price) > 1e12) {
    errors.push('price is over UGX 1 trillion; please check the number');
  }
  if (Object.prototype.hasOwnProperty.call(normalized, 'land_size_unit')) {
    const unit = normalizeLandSizeUnit(normalized.land_size_unit);
    if (cleanText(normalized.land_size_unit) && !unit) errors.push('Plot size unit must be acres, decimals, sq ft, or m²');
    normalized.land_size_unit = unit || null;
  }
  if (Object.prototype.hasOwnProperty.call(normalized, 'land_size_value')) {
    normalized.land_size_value = toNullableFloat(normalized.land_size_value);
    if (normalized.land_size_value != null && normalized.land_size_value < 0) errors.push('Plot size must be a positive number');
  }
  if (Object.prototype.hasOwnProperty.call(normalized, 'price_unit')) {
    const unit = normalizePriceUnit(normalized.price_unit);
    if (cleanText(normalized.price_unit) && !unit) errors.push('Price unit must be total, per acre, or per decimal');
    // NULL stays "total" for rows this editor has not saved. An explicit
    // Total choice is stored as total and does not rewrite the price.
    normalized.price_unit = unit || null;
  }
  // C17: staff can't save a price outside the plausibility bounds; they fix
  // the number or tick Price on application.
  if (Object.prototype.hasOwnProperty.call(normalized, 'price') && normalized.price != null && normalized.price_on_application !== true) {
    const comparable = computedListingTotal({
      price: normalized.price,
      price_unit: normalized.price_unit || existing.price_unit,
      land_size_value: Object.prototype.hasOwnProperty.call(normalized, 'land_size_value') ? normalized.land_size_value : existing.land_size_value,
      land_size_unit: Object.prototype.hasOwnProperty.call(normalized, 'land_size_unit') ? normalized.land_size_unit : existing.land_size_unit
    });
    const priceForBounds = comparable != null ? comparable : normalized.price;
    const plausibility = require('../utils/pricePlausibility').pricePlausibility({
      listing_type: normalized.listing_type || existing.listing_type,
      transaction_type: normalized.transaction_type || existing.transaction_type,
      price_period: normalized.price_period || existing.price_period,
      price: priceForBounds
    });
    if (plausibility.reason === 'price_above_plausible_bounds') {
      const [min, max] = plausibility.bounds;
      errors.push(`That price is outside the plausible range for this listing (UGX ${min.toLocaleString('en-UG')} to ${max.toLocaleString('en-UG')}${plausibility.kind.includes('monthly') ? ' a month' : ''}). Check the number, or tick Price on application.`);
    }
  }

  return {
    patch: normalized,
    hierarchy,
    errors: [...new Set(errors)]
  };
}

const STAFF_LIVE_EDIT_STATUSES = ['approved', 'live', 'published', 'sold'];
const LIVE_EDIT_AUDIT_COLUMNS = ['title', 'description', 'price', 'price_period', 'price_on_application', 'listing_type', 'property_type', 'area', 'district', 'address', 'latitude', 'longitude', 'bedrooms', 'bathrooms'];

// Before/after values of the plain columns a live edit changed (for the audit trail).
function liveEditSnapshot(row = {}, changed = []) {
  return Object.fromEntries(LIVE_EDIT_AUDIT_COLUMNS
    .filter((column) => changed.includes(column))
    .map((column) => [column, column === 'description' ? String(row[column] ?? '').slice(0, 500) : (row[column] ?? null)]));
}

async function persistStaffReviewNoteOnly(req, propertyId, existing, reviewPatch = {}) {
  const incomingNotes = cleanText(reviewPatch.notes || reviewPatch.review_notes);
  if (!incomingNotes) return false;
  const notes = appendModerationNote(existing.moderation_notes, incomingNotes, {
    author: moderationActorLabel(req.userAuth),
    at: new Date()
  });
  // Already on the listing (same note sent again): nothing to write.
  if (notes === String(existing.moderation_notes == null ? '' : existing.moderation_notes).trim()) return true;
  await db.query(
    'UPDATE properties SET moderation_notes = $2, updated_at = NOW() WHERE id = $1',
    [propertyId, notes]
  );
  await db.query(
    `INSERT INTO property_moderation_events (property_id, actor_id, action, notes)
     VALUES ($1,$2,'staff_listing_note_saved',$3)`,
    [propertyId, toUuidOrNull(actorId(req)), incomingNotes]
  ).catch((error) => {
    logger.warn('Staff review note event failed', { property_id: propertyId, message: error.message });
  });
  return true;
}

function isLocationValidationError(message) {
  return /area\/neighbourhood|must match a canonical Uganda location|must match the selected district|must be more specific than a district|belongs to .+, not |neighbourhood must belong|city\/town must belong/i.test(String(message || ''));
}

function isPriceValidationError(message) {
  return /\bprice\b/i.test(String(message || '')) && !isLocationValidationError(message);
}

const STAFF_SAFE_COPY_FIELDS = ['title', 'description'];
const STAFF_SAFE_PRICE_FIELDS = [
  'price', 'price_currency', 'price_original_currency', 'price_original',
  'price_fx_rate_ugx', 'price_fx_as_of', 'price_on_application', 'price_period'
];

// When a location (or other) validation error blocks the full save, still
// write title, description and price from the same request. The rejected
// area must not discard those fields (A30066, 12 Nov 2026).
async function persistStaffReviewSafeFields(req, propertyId, existing, patch = {}, priceChoiceMode = 'unchanged', errors = [], preservePrice = false) {
  applyStaffCopyCleanupToPatch(existing, patch);
  const canSavePrice = !preservePrice && !errors.some(isPriceValidationError);
  const setParts = [];
  const values = [propertyId];
  const changed = [];
  const add = (column, value, cast = '') => {
    values.push(value);
    setParts.push(`${column} = $${values.length}${cast}`);
    changed.push(column);
  };
  const transforms = {
    title: (value) => cleanText(value),
    description: (value) => cleanText(value),
    price: (value) => toNullableInt(value),
    price_currency: (value) => cleanText(value).toUpperCase(),
    price_original_currency: (value) => cleanText(value).toUpperCase(),
    price_original: (value) => toNullableFloat(value),
    price_fx_rate_ugx: (value) => toNullableFloat(value),
    price_fx_as_of: (value) => toIsoTimestampOrNull(value),
    price_on_application: (value) => boolLike(value),
    price_period: (value) => cleanText(value) || null
  };
  for (const key of STAFF_SAFE_COPY_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
    const value = transforms[key](patch[key]);
    if (!value) continue;
    add(key, value);
  }
  if (canSavePrice) {
    for (const key of STAFF_SAFE_PRICE_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
      add(key, transforms[key](patch[key]));
    }
  }
  const existingExtra = safeJsonObject(existing.extra_fields, {});
  const extraPatch = {};
  const correctedCopyFields = STAFF_SAFE_COPY_FIELDS.filter((key) => {
    if (!Object.prototype.hasOwnProperty.call(patch, key)) return false;
    const next = cleanText(patch[key]);
    return Boolean(next) && next !== cleanText(existing[key]);
  });
  if (correctedCopyFields.length) {
    extraPatch.staff_corrected_fields = [...new Set([
      ...(Array.isArray(existingExtra.staff_corrected_fields) ? existingExtra.staff_corrected_fields : []),
      ...correctedCopyFields
    ])];
    extraPatch.staff_corrected_at = new Date().toISOString();
    extraPatch.staff_corrected_by = actorId(req);
    Object.assign(extraPatch, require('../services/publicListingCopy').staffTitleCorrectionMarker(existing, patch));
  }
  if (canSavePrice) {
    const priceExtra = staffPriceExtraPatch({ mode: priceChoiceMode, existing, existingExtra });
    if (priceExtra) Object.assign(extraPatch, priceExtra);
  }
  if (Object.keys(extraPatch).length) {
    values.push(JSON.stringify(extraPatch));
    setParts.push(`extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $${values.length}::jsonb`);
    changed.push('extra_fields');
  }
  if (!setParts.length) return { fieldsSaved: false, savedFields: [] };
  if (!preservePrice) require('../utils/listingSourcePrice').appendStaffPriceExtraSync(setParts, changed, existing);
  await db.query(
    `UPDATE properties SET ${setParts.join(', ')}, updated_at = NOW() WHERE id = $1`,
    values
  );
  await db.query(
    `INSERT INTO property_moderation_events (property_id, actor_id, action, delivery)
     VALUES ($1,$2,'staff_listing_preview_partial_saved',$3::jsonb)`,
    [propertyId, toUuidOrNull(actorId(req)), JSON.stringify({ changed_fields: changed, validation_errors: errors })]
  ).catch((error) => {
    logger.warn('Staff review partial-save event failed', { property_id: propertyId, message: error.message });
  });
  return { fieldsSaved: true, savedFields: changed };
}

async function updateStaffEditableListing(req, propertyId, listingPatch = {}, reviewPatch = {}) {
  const existingResult = await db.query('SELECT * FROM properties WHERE id = $1 LIMIT 1', [propertyId]);
  if (!existingResult.rows.length) {
    const error = new Error('Property not found');
    error.status = 404;
    throw error;
  }
  const existing = existingResult.rows[0];
  const priceInput = require('../utils/staffUnchangedPrice').withoutUnchangedStaffPrice(existing, listingPatch);
  const preservePrice = priceInput.preserve;
  const { patch, hierarchy, errors } = normalizeStaffListingPatch(existing, priceInput.patch);
  applyStaffCopyCleanupToPatch(existing, patch);
  const priceChoiceMode = patch.__priceChoice || 'unchanged';
  delete patch.__priceChoice;
  if (!Object.prototype.hasOwnProperty.call(patch, 'transaction_type')) {
    const alias = patch.transactionType ?? patch.commercial_mode ?? patch.commercial_intent;
    if (alias != null) patch.transaction_type = alias;
  }
  if (cleanText(patch.listing_type || existing.listing_type).toLowerCase() === 'commercial' && Object.prototype.hasOwnProperty.call(patch, 'property_type')) {
    patch.property_type = normalizeCommercialPropertyType(patch.property_type, {
      title: patch.title || existing.title,
      description: patch.description || existing.description
    });
  }
  // C12: "Posted on <platform> on" date, confirmed by staff (found-online rows).
  let sourcePostDate = null;
  const sourcePostDateInput = patch.source_published_at ?? patch.source_post_date;
  delete patch.source_published_at;
  delete patch.source_post_date;
  if (sourcePostDateInput != null && String(sourcePostDateInput).trim() !== '') {
    sourcePostDate = normalizeStaffSourcePostDate(sourcePostDateInput);
    if (!sourcePostDate.ok) errors.push(sourcePostDate.error);
  }
  if (errors.length) {
    // A location failure used to throw before the note was written, so the
    // internal note disappeared with the rejected save. Title, description and
    // price from the same request must also be kept; only the bad area is refused.
    let fieldsSaved = false;
    let savedFields = [];
    try {
      const partial = await persistStaffReviewSafeFields(req, propertyId, existing, patch, priceChoiceMode, errors, preservePrice);
      fieldsSaved = partial.fieldsSaved;
      savedFields = partial.savedFields || [];
    } catch (saveError) {
      logger.warn('Staff review safe fields were not saved with the validation error', { property_id: propertyId, message: saveError.message });
    }
    const noteSaved = await persistStaffReviewNoteOnly(req, propertyId, existing, reviewPatch).catch((error) => {
      logger.warn('Staff review note was not saved with the location error', { property_id: propertyId, message: error.message });
      return false;
    });
    const error = new Error(errors[0]);
    error.status = 400;
    error.details = errors;
    error.note_saved = noteSaved;
    error.fields_saved = fieldsSaved;
    error.saved_fields = savedFields;
    throw error;
  }

  // Our own title and first line follow a place that is put right. What was
  // found online is titled from its facts already (services/publicListingCopy.js).
  if (!rowIsFoundOnlineReview(existing)) Object.assign(patch, wordsFollowPlace(existing, patch));
  // So does the pin, unless it was set by hand in this save.
  const pinMove = pinFollowsPlace(existing, patch, hierarchy.canonical || canonicalizeUgandaLocation(patch.area, patch.district));
  if (pinMove) Object.assign(patch, { latitude: pinMove.latitude, longitude: pinMove.longitude });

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
    listing_type: (value) => cleanText(value).toLowerCase(),
    area: (value) => cleanText(value),
    district: (value) => cleanText(value),
    address: (value) => cleanText(value) || null,
    price: (value) => toNullableInt(value),
    price_currency: (value) => cleanText(value).toUpperCase(),
    price_original_currency: (value) => cleanText(value).toUpperCase(),
    price_original: (value) => toNullableFloat(value),
    price_fx_rate_ugx: (value) => toNullableFloat(value),
    price_fx_as_of: (value) => toIsoTimestampOrNull(value),
    price_on_application: (value) => boolLike(value),
    price_period: (value) => cleanText(value) || null,
    transaction_type: (value) => normalizeCommercialTransactionType(value) || null,
    property_type: (value) => cleanText(value) || null,
    title_type: (value) => cleanText(value) || null,
    bedrooms: (value) => toNullableInt(value),
    bathrooms: (value) => toNullableInt(value),
    lister_name: (value) => cleanText(value) || null,
    lister_phone: (value) => normalizePhoneLite(value) || null,
    lister_email: (value) => cleanText(value).toLowerCase() || null,
    latitude: (value) => toNullableFloat(value),
    longitude: (value) => toNullableFloat(value),
    nearest_university: (value) => cleanText(value) || null,
    distance_to_uni_km: (value) => toNullableFloat(value),
    room_type: (value) => cleanText(value) || null,
    students_welcome: (value) => boolField(value),
    land_size_value: (value) => toNullableFloat(value),
    land_size_unit: (value) => normalizeLandSizeUnit(value) || null,
    price_unit: (value) => normalizePriceUnit(value) || null
  };

  Object.entries(fieldMap).forEach(([key, transform]) => {
    if (!Object.prototype.hasOwnProperty.call(patch, key)) return;
    const value = transform(patch[key]);
    // Empty area and district are real clears. Title, description and listing
    // type still keep the stored value when the form sends a blank.
    if (['title', 'description', 'listing_type'].includes(key) && !value) return;
    add(key, value);
  });

  // Title/description typed by staff must reach the public page. Found-online
  // rows otherwise get a generated title/summary (services/publicListingCopy.js).
  const existingExtra = safeJsonObject(existing.extra_fields, {});
  let resolvedPriceQuality = null;
  const correctedCopyFields = ['title', 'description'].filter((key) => {
    if (!Object.prototype.hasOwnProperty.call(patch, key)) return false;
    const next = cleanText(patch[key]);
    return Boolean(next) && next !== cleanText(existing[key]);
  });
  const copyPatch = correctedCopyFields.length ? {
    staff_corrected_fields: [...new Set([
      ...(Array.isArray(existingExtra.staff_corrected_fields) ? existingExtra.staff_corrected_fields : []),
      ...correctedCopyFields
    ])],
    staff_corrected_at: new Date().toISOString(),
    staff_corrected_by: actorId(req),
    ...require('../services/publicListingCopy').staffTitleCorrectionMarker(existing, patch)
  } : null;

  const extraPatch = {};
  const priceExtra = preservePrice ? null : staffPriceExtraPatch({ mode: priceChoiceMode, existing, existingExtra });
  if (priceExtra) {
    Object.assign(extraPatch, priceExtra);
    const poa = priceChoiceMode === 'poa';
    if (priceChoiceMode === 'amount' || priceChoiceMode === 'poa') {
      resolvedPriceQuality = listingPriceQuality({
        ...existing,
        price: patch.price,
        price_period: patch.price_period || existing.price_period,
        price_on_application: poa,
        listing_type: patch.listing_type || existing.listing_type,
        transaction_type: patch.transaction_type || existing.transaction_type,
        price_original: patch.price_original,
        price_original_currency: patch.price_original_currency || existing.price_original_currency,
        extra_fields: {
          ...existingExtra,
          ...priceExtra
        }
      });
      extraPatch.price_quality = resolvedPriceQuality;
    }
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
    'nearest_university',
    'distance_to_uni_km',
    'room_type',
    'room_arrangement',
    'gender_pref',
    'student_room_label'
  ].forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(patch, key)) extraPatch[key] = cleanText(patch[key]) || null;
  });
  if (Object.prototype.hasOwnProperty.call(patch, 'land_title_available')) {
    extraPatch.land_title_available = cleanText(patch.land_title_available) || null;
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'contact_phone_alt')) {
    extraPatch.contact_phone_alt = normalizePhoneLite(patch.contact_phone_alt) || null;
  }
  // The number buyers are shown, apart from the one makaug writes to (14 Dec
  // 2026). An agency asked buyers to call its office line; set as the lister's
  // phone, it also took our "your property is live" notices, to a number that
  // had never written to us, so they waited for ever. public_contact_phone is
  // what buyers see and call; lister_phone stays the number we talk to.
  if (Object.prototype.hasOwnProperty.call(patch, 'public_contact_phone')) {
    const shown = normalizePhoneLite(patch.public_contact_phone) || null;
    extraPatch.public_contact_phone = shown;
    extraPatch.contact_phone = shown;
  }
  let locationConfirmNote = '';
  const locationFieldsTouched = ['city', 'town', 'area', 'district', 'neighborhood', 'region', 'address', 'street_name']
    .some((key) => Object.prototype.hasOwnProperty.call(listingPatch, key));
  if (locationFieldsTouched) {
    const evidenceRow = {
      ...existing,
      title: Object.prototype.hasOwnProperty.call(patch, 'title') ? patch.title : existing.title,
      description: Object.prototype.hasOwnProperty.call(patch, 'description') ? patch.description : existing.description,
      address: Object.prototype.hasOwnProperty.call(patch, 'address') ? patch.address : existing.address,
      district: patch.district || existing.district,
      area: patch.area || existing.area,
      extra_fields: existingExtra
    };
    const weakDistricts = staffWeakEvidenceDistricts(evidenceRow);
    if (weakDistricts.length) {
      const place = [patch.area || existing.area, extraPatch.city || patch.city || existingExtra.city, patch.district || existing.district].filter(Boolean).join(', ');
      extraPatch.staff_location_confirmed = true;
      extraPatch.staff_location_confirmed_at = new Date().toISOString();
      extraPatch.staff_location_confirmed_by = actorId(req);
      locationConfirmNote = `Staff confirmed location ${place}. Text evidence mentioned ${weakDistricts.join(', ')} as a place-name token, not as that district.`;
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'student_universities')) {
    extraPatch.student_universities = cleanArray(patch.student_universities);
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'students_welcome')) {
    extraPatch.students_welcome = boolField(patch.students_welcome);
  }
  if (sourcePostDate?.ok) Object.assign(extraPatch, staffSourcePostDateExtra(sourcePostDate, { actorId: actorId(req) }));
  const explicitListingType = cleanText(patch.listing_type).toLowerCase();
  if (['sale', 'rent', 'land', 'commercial', 'student'].includes(explicitListingType)) {
    const clearedIntegrity = categoryAmbiguousClearedExtra(existingExtra, explicitListingType, {
      by: actorId(req)
    });
    if (clearedIntegrity) Object.assign(extraPatch, clearedIntegrity);
  }
  if (hierarchy.region) extraPatch.region = hierarchy.region;
  else if (Object.prototype.hasOwnProperty.call(patch, 'region')) extraPatch.region = null;
  if (hierarchy.city) extraPatch.city = hierarchy.city;
  else if (Object.prototype.hasOwnProperty.call(patch, 'city')) extraPatch.city = null;
  if (hierarchy.neighborhood) extraPatch.neighborhood = hierarchy.neighborhood;
  else if (Object.prototype.hasOwnProperty.call(patch, 'neighborhood')) extraPatch.neighborhood = null;
  const canonical = hierarchy.canonical || canonicalizeUgandaLocation(patch.area, patch.district);
  if (canonical && !['district', 'region'].includes(canonical.level)) {
    extraPatch.staff_area_input_raw = cleanText(listingPatch.area) || canonical.name;
    extraPatch.canonical_location_id = canonical.key;
    extraPatch.canonical_location_level = canonical.level;
    extraPatch.location_resolution_status = 'canonical_staff_edit';
    extraPatch.location_resolution_confidence = 1;
    // Keep the approval-time confirmation in step with the place just saved,
    // or the preview header can keep showing the old confirmed area (FF0F12
    // still read Maya, Wakiso after Nakirebe was saved, 5 Dec 2026).
    extraPatch.location_review_confirmed_canonical_location_id = canonical.key;
    extraPatch.location_review_confirmed_canonical_location_level = canonical.level;
    extraPatch.location_review_confirmed_area = canonical.name;
    extraPatch.location_review_confirmed_district = canonical.district;
  } else if (locationFieldsTouched) {
    // A town with no specific place, and a cleared location, must not keep a
    // district node or a previous canonical id. Town lives in extra_fields.city.
    extraPatch.canonical_location_id = null;
    extraPatch.canonical_location_level = null;
    extraPatch.location_resolution_status = 'unresolved';
    extraPatch.location_resolution_confidence = null;
    extraPatch.location_review_confirmed_canonical_location_id = null;
    extraPatch.location_review_confirmed_canonical_location_level = null;
    extraPatch.location_review_confirmed_area = cleanText(patch.area) || null;
    extraPatch.location_review_confirmed_district = cleanText(patch.district) || null;
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'amenities')) {
    values.push(JSON.stringify(cleanArray(patch.amenities)));
    setParts.push(`amenities = $${values.length}::jsonb`);
    changed.push('amenities');
  }
  const warningOverrides = safeJsonObject(reviewPatch.warning_overrides, null);
  if (warningOverrides) {
    extraPatch.review_warning_overrides = warningOverrides;
    extraPatch.staff_review_warning_overrides = warningOverrides;
    extraPatch.staff_review_warning_overrides_at = new Date().toISOString();
    extraPatch.staff_review_warning_overrides_by = actorId(req);
  }
  if (Object.keys(extraPatch).length) {
    const latitude = toNullableFloat(patch.latitude ?? patch.lat);
    const longitude = toNullableFloat(patch.longitude ?? patch.lng ?? patch.lon ?? patch.long);
    const samePlace = (left, right) => {
      const a = cleanText(left).toLowerCase();
      const b = cleanText(right).toLowerCase();
      return Boolean(a) && a === b;
    };
    const labelDistrict = Object.prototype.hasOwnProperty.call(patch, 'district') ? cleanText(patch.district) : '';
    const labelArea = Object.prototype.hasOwnProperty.call(patch, 'area') ? cleanText(patch.area) : '';
    const labelNeighborhood = cleanText(extraPatch.neighborhood);
    const labelPlace = samePlace(labelNeighborhood, labelDistrict)
      ? ''
      : (labelNeighborhood || (samePlace(labelArea, labelDistrict) ? '' : labelArea));
    const labelParts = [];
    const pushLabel = (value) => {
      const text = cleanText(value);
      if (!text || labelParts.some((item) => item.toLowerCase() === text.toLowerCase())) return;
      labelParts.push(text);
    };
    pushLabel(extraPatch.street_name);
    pushLabel(labelPlace);
    pushLabel(extraPatch.city);
    pushLabel(labelDistrict);
    // A clear must wipe the previous label. Do not fall back to the address
    // note or the label already stored on the row.
    const resolvedLocationLabel = locationFieldsTouched ? (labelParts.join(', ') || null) : '';
    extraPatch.staff_location_reviewed_at = new Date().toISOString();
    extraPatch.staff_location_reviewed_by = actorId(req);
    extraPatch.staff_review_public_listing_facts = {
      title: cleanText(patch.title),
      listing_type: cleanText(patch.listing_type),
      region: cleanText(extraPatch.region),
      district: cleanText(patch.district),
      city: cleanText(extraPatch.city),
      neighborhood: cleanText(extraPatch.neighborhood),
      area: cleanText(patch.area),
      address: cleanText(patch.address),
      street_name: cleanText(extraPatch.street_name),
      property_type: cleanText(patch.property_type),
      title_type: cleanText(patch.title_type),
      land_title_available: cleanText(extraPatch.land_title_available),
      lister_phone: normalizePhoneLite(patch.lister_phone),
      nearest_university: cleanText(extraPatch.nearest_university),
      distance_to_uni_km: toNullableFloat(extraPatch.distance_to_uni_km),
      room_type: cleanText(extraPatch.room_type),
      room_arrangement: cleanText(extraPatch.room_arrangement),
      gender_pref: cleanText(extraPatch.gender_pref),
      student_universities: cleanArray(extraPatch.student_universities),
      price: toNullableInt(patch.price),
      price_period: cleanText(patch.price_period),
      latitude,
      longitude
    };
    if (locationFieldsTouched) extraPatch.resolved_location_label = resolvedLocationLabel;
    if (pinMove) Object.assign(extraPatch, pinMove.extra);
    else if (latitude != null && longitude != null) {
      extraPatch.map_pin_confirmed = true;
      extraPatch.map_pin_source = cleanText(extraPatch.map_pin_source) || 'staff_review';
      extraPatch.map_pin_confirmed_at = new Date().toISOString();
    }
    if (copyPatch) Object.assign(extraPatch, copyPatch);
    values.push(JSON.stringify(extraPatch));
    setParts.push(`extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $${values.length}::jsonb`);
    changed.push('extra_fields');
  } else if (copyPatch) {
    values.push(JSON.stringify(copyPatch));
    setParts.push(`extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $${values.length}::jsonb`);
    changed.push('extra_fields');
  }

  const checklist = safeJsonObject(reviewPatch.checklist, null);
  if (checklist) {
    add('moderation_checklist', JSON.stringify(checklist), '::jsonb');
  }
  const incomingNotes = cleanText(reviewPatch.notes || reviewPatch.review_notes);
  const noteBody = [incomingNotes, locationConfirmNote].filter(Boolean).join(' ');
  if (noteBody) {
    add('moderation_notes', appendModerationNote(existing.moderation_notes, noteBody, {
      author: moderationActorLabel(req.userAuth),
      at: new Date()
    }));
  }
  const reason = cleanText(reviewPatch.reason);
  const clearedCategoryReason = ['sale', 'rent', 'land', 'commercial', 'student'].includes(explicitListingType)
    ? moderationReasonWithoutCategoryAmbiguous(existing.moderation_reason)
    : null;
  if (reason) add('moderation_reason', reason);
  else if (clearedCategoryReason != null && clearedCategoryReason !== cleanText(existing.moderation_reason)) {
    add('moderation_reason', clearedCategoryReason || null);
  } else if (resolvedPriceQuality) {
    const nextNote = priceEvidenceNote(existing.moderation_reason, resolvedPriceQuality);
    if (nextNote !== cleanText(existing.moderation_reason)) add('moderation_reason', nextNote || null);
  }
  // C17b: editing a LIVE listing keeps it exactly as live. The stage stays as it
  // is (it used to become 'in_review', which put live rows back in the queues),
  // and the event records the before/after values of what changed.
  const existingStatus = cleanText(existing.status).toLowerCase();
  const liveEdit = STAFF_LIVE_EDIT_STATUSES.includes(existingStatus);
  const stage = liveEdit ? (cleanText(existing.moderation_stage) || 'approved') : (cleanText(reviewPatch.stage) || 'in_review');
  if (!liveEdit) add('moderation_stage', stage);

  if (!setParts.length) return { changed_fields: [], property: existing };
  if (!preservePrice) require('../utils/listingSourcePrice').appendStaffPriceExtraSync(setParts, changed, existing);

  const reviewerId = toUuidOrNull(actorId(req));
  let updated;
  try {
    updated = await db.query(
      `UPDATE properties
       SET ${setParts.join(', ')}, reviewed_by = COALESCE($${values.length + 1}::uuid, reviewed_by), updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [...values, reviewerId]
    );
  } catch (error) {
    if (['57014', '55P03', '40P01', '40001', 'POOL_TIMEOUT'].includes(error.code)) {
      logger.warn('Staff preview save waiting on the database', {
        property_id: propertyId,
        code: error.code,
        message: error.message
      });
      const busy = new Error('Preview save is busy. Wait a moment and try again.');
      busy.status = 503;
      busy.code = error.code;
      throw busy;
    }
    throw error;
  }
  // The listing row is already saved. A missing note binding, or a lock on
  // the activity log, must not turn that into Internal Server Error.
  await db.query(
    `INSERT INTO property_moderation_events (property_id, actor_id, action, reason, notes, checklist, delivery)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb)`,
    [
      propertyId,
      reviewerId,
      liveEdit ? 'staff_live_listing_edited' : 'staff_listing_preview_saved',
      reason || null,
      noteBody || null,
      JSON.stringify(checklist || {}),
      JSON.stringify({
        changed_fields: changed,
        hierarchy,
        warning_override_count: warningOverrides ? Object.keys(warningOverrides).length : 0,
        ...(liveEdit ? { status_kept: existingStatus, before: liveEditSnapshot(existing, changed), after: liveEditSnapshot(updated.rows[0] || {}, changed) } : {})
      })
    ]
  ).catch((error) => {
    logger.warn('Staff preview moderation event failed', {
      property_id: propertyId,
      code: error.code || null,
      message: error.message
    });
  });
  logStaffActivityInBackground(req, 'staff_listing_preview_saved', {
    targetType: 'property',
    targetId: propertyId,
    metadata: { changed_fields: changed, hierarchy }
  });
  return { changed_fields: changed, property: updated.rows[0] };
}

function previewQueryOptions(label) {
  return { timeoutMs: STAFF_PREVIEW_QUERY_TIMEOUT_MS, label };
}

function previewImageHashes(images = []) {
  const hashes = [];
  const seen = new Set();
  for (const image of images) {
    const url = cleanText(image?.url);
    if (!url) continue;
    const hash = crypto.createHash('md5').update(url).digest('hex');
    if (seen.has(hash)) continue;
    seen.add(hash);
    hashes.push(hash);
    if (hashes.length >= 40) break;
  }
  return hashes;
}

async function loadStaffPropertyPreview(propertyId) {
  const lookup = cleanText(propertyId);
  const lookupUuid = toUuidOrNull(lookup);
  const property = await safeOne(
    lookupUuid
      ? `SELECT p.* FROM properties p WHERE p.id = $1::uuid LIMIT 1`
      : `SELECT p.* FROM properties p WHERE p.inquiry_reference = $1 LIMIT 1`,
    [lookup],
    null,
    previewQueryOptions('staff_preview_property')
  );
  // 31 Dec 2026: a busy database (pool or statement timeout) made the preview
  // answer 404 "Property not found" for a listing that exists, e.g. the
  // Kira-Najjera bungalow at 12:12. Report it as temporarily unavailable.
  if (property && property._fallback_reason) {
    const error = new Error('The listing could not be loaded right now. Please try again.');
    error.status = 503;
    error.code = property._fallback_reason;
    throw error;
  }
  if (!property || !property.id) return null;
  // Photos first. The hash lookup below uses md5(url) = ANY($hashes), which
  // matches idx_property_images_duplicate_url_lookup. The old join computed
  // md5() across property_images inside the same Promise.all as the duplicate
  // sequential scan, and both were cancelled at 900ms.
  const images = await safeRows(
    `SELECT id, url, is_primary, sort_order, slot_key, room_label, created_at
     FROM property_images
     WHERE property_id = $1
     ORDER BY is_primary DESC, sort_order ASC, created_at ASC`,
    [property.id],
    previewQueryOptions('staff_preview_images')
  );
  const signalKey = `${property.id}|${property.updated_at || ''}`;
  const cachedSignals = previewSignalCache.get(signalKey);
  const signalFresh = !!(cachedSignals && cachedSignals.expires > Date.now());
  const imageHashes = signalFresh ? [] : previewImageHashes(images);
  const [duplicateResult, events, previousListerListings, reusedResult, idNumberMatches, matchingUsers] = await Promise.all([
    signalFresh
      ? null
      : safeRowsResult(DUPLICATE_CANDIDATES_SQL, duplicateCandidateParams(property), previewQueryOptions('staff_preview_duplicates')),
    safeRows(
      `SELECT id, actor_id, action, status_from, status_to, reason, notes, created_at
       FROM property_moderation_events
       WHERE property_id = $1
       ORDER BY created_at DESC
      LIMIT 30`,
      [property.id],
      previewQueryOptions('staff_preview_events')
    ),
    safeRows(
      `SELECT id, title, listing_type, district, area, price, status, created_at
       FROM (
         (
           SELECT id, title, listing_type, district, area, price, status, created_at
           FROM properties
           WHERE id <> $1
             AND $2::text IS NOT NULL
             AND lister_phone = $2
           ORDER BY created_at DESC
           LIMIT 20
         )
         UNION ALL
         (
           SELECT id, title, listing_type, district, area, price, status, created_at
           FROM properties
           WHERE id <> $1
             AND $3::text IS NOT NULL
             AND lister_email IS NOT NULL
             AND btrim(lister_email) <> ''
             AND lower(lister_email) = lower($3)
             AND ($2::text IS NULL OR lister_phone IS DISTINCT FROM $2)
           ORDER BY created_at DESC
           LIMIT 20
         )
       ) previous_lister
       ORDER BY created_at DESC
       LIMIT 20`,
      [property.id, property.lister_phone || null, property.lister_email || null],
      previewQueryOptions('staff_preview_previous_lister')
    ),
    signalFresh || !imageHashes.length
      ? null
      : safeRowsResult(
        `SELECT DISTINCT p.id, p.title, p.status, i.url
         FROM property_images i
         JOIN properties p ON p.id = i.property_id
         WHERE i.property_id <> $1
           AND COALESCE(i.url, '') <> ''
           AND md5(i.url) = ANY($2::text[])
         ORDER BY p.title ASC
         LIMIT 20`,
        [property.id, imageHashes],
        previewQueryOptions('staff_preview_image_hashes')
      ),
    safeRows(
      `SELECT id, title, lister_name, lister_phone, lister_email, status, created_at
       FROM properties
       WHERE id <> $1
         AND $2::text IS NOT NULL
         AND id_number = $2
       ORDER BY created_at DESC
       LIMIT 20`,
      [property.id, property.id_number || null],
      previewQueryOptions('staff_preview_id_number')
    ),
    safeRows(
      `SELECT id, first_name, last_name, phone, email, role, status, created_at
       FROM users
       WHERE ($1::text IS NOT NULL AND phone = $1)
          OR ($2::text IS NOT NULL AND LOWER(COALESCE(email, '')) = LOWER($2))
       ORDER BY created_at DESC
       LIMIT 20`,
      [property.lister_phone || null, property.lister_email || null],
      previewQueryOptions('staff_preview_matching_users')
    )
  ]);
  const duplicateCandidates = signalFresh ? cachedSignals.duplicateCandidates : (duplicateResult?.rows || []);
  const reusedImages = signalFresh ? cachedSignals.reusedImages : (reusedResult?.rows || []);
  if (!signalFresh && duplicateResult?.ok && (reusedResult == null || reusedResult.ok)) {
    previewSignalCache.set(signalKey, {
      duplicateCandidates,
      reusedImages,
      expires: Date.now() + PREVIEW_SIGNAL_CACHE_TTL_MS
    });
    if (previewSignalCache.size > 200) previewSignalCache.delete(previewSignalCache.keys().next().value);
  }
  const extra = safeJsonObject(property.extra_fields, {});
  const sourceUrl = firstNonEmpty(extra.source_url, extra.source_post_url, extra.tiktok_url, extra.youtube_url, extra.video_url);
  const duplicates = classifyDuplicates(property, duplicateCandidates, reusedImages);
  const automatedReview = buildAutomatedListingReview({
    listing: property,
    images,
    previousListerListings,
    likelyDuplicates: duplicates,
    reusedImages,
    idNumberMatches,
    matchingUsers,
    externalDuplicateScan: getCachedExternalDuplicateScan(property)
  });
  const bulkGatePreview = staffBulkModerationDecision(
    { ...property, source_url: sourceUrl },
    approvedDuplicateIndexFromRows(duplicates)
  );
  return {
    ...property,
    id_document_url: undefined,
    id_document_available: !!(property.id_document_url || extra.verify?.id_document_url),
    images,
    duplicate_review: {
      count: duplicates.length,
      rows: duplicates.map((row) => ({ ...row, duplicate_ref: duplicateRefOf(row), review_url: staffReviewUrlFor(row.id) })),
      must_check_before_approval: duplicates.length > 0,
      possible_duplicate_of: staffPossibleDuplicateOf(duplicates, extra)
    },
    source_evidence: {
      platform: firstNonEmpty(extra.source_platform, extra.source_badge, property.source, property.listed_via),
      source_url: sourceUrl,
      source_contact_url: firstNonEmpty(extra.source_contact_url, extra.source_channel_url),
      source_name: firstNonEmpty(extra.source_name, extra.public_display_name, property.lister_name),
      first_posted_online: firstNonEmpty(extra.first_posted_online_label, extra.source_published_label, extra.first_posted_online_at)
    },
    location_review: {
      region: firstNonEmpty(extra.region, regionForDistrict(property.district)),
      city: firstNonEmpty(extra.city, extra.town, safeJsonObject(extra.staff_review_public_listing_facts, {}).city),
      neighborhood: firstNonEmpty(extra.neighborhood, safeJsonObject(extra.staff_review_public_listing_facts, {}).neighborhood),
      known_area_district: districtForKnownArea(property.area) || '',
      warnings: staffLocationWarnings(property),
      soft_warnings: staffLocationSoftWarnings(property)
    },
    review: {
      checklist: automatedReview.checklist || safeJsonObject(property.moderation_checklist, {}),
      checklist_items: automatedReview.checks || [],
      notes: property.moderation_notes || '',
      reason: property.moderation_reason || extra.moderation_reason || '',
      warning_overrides: safeJsonObject(extra.review_warning_overrides, {}),
      automated: automatedReview,
      bulk_gate_preview: bulkGatePreview
    },
    approved_by_name: await staffApprovedByName(property.approved_by),
    rejected_by_name: String(property.status || '').toLowerCase() === 'rejected' ? await staffApprovedByName(property.reviewed_by) : '',
    display_location: staffPreviewDisplayLocation(property),
    editor_title: staffEditorTitle(property, extra),
    editor_description: staffEditorDescription(property, extra),
    video_caption_ocr: await staffPreviewOcr(property),
    events
  };
}

// The preview header must show the place staff just saved, not an older
// confirmation or a caption-facts guess. location_review_confirmed_* stays at
// the approval-time place (Maya, Wakiso on FF0F12) unless we refresh it on
// save, so the header never reads those fields (5 Dec 2026).
function staffPreviewDisplayLocation(property = {}) {
  const extra = safeJsonObject(property.extra_fields, {});
  const facts = safeJsonObject(extra.staff_review_public_listing_facts, {});
  let canonicalArea = '';
  let canonicalDistrict = '';
  try {
    const display = require('../utils/ugandaLocationRegistry').canonicalDisplayLocationForRow(property) || {};
    canonicalArea = cleanText(display.area);
    canonicalDistrict = cleanText(display.district);
  } catch (_) { /* keep stored */ }
  const area = firstNonEmpty(extra.neighborhood, canonicalArea, property.area, facts.area, facts.neighborhood);
  const district = firstNonEmpty(canonicalDistrict, property.district, extra.district, facts.district);
  const parts = [area, district].filter(Boolean);
  const unique = [];
  parts.forEach((part) => {
    if (!unique.some((item) => item.toLowerCase() === part.toLowerCase())) unique.push(part);
  });
  return unique.join(', ');
}

function staffEditorCopy(property = {}, extra = {}) {
  const {
    tidyCreatorListingTitle,
    copyReviewState,
    isPlaceholderOrGenericTitle,
    factualListingTitle,
    rewritePlaceholderDescription
  } = require('../services/publicListingCopy');
  const { looksLikePastedWhatsAppCopy, cleanPastedListingCopy, staffWroteDescription, isOneLineOfferSummary } = require('../utils/pastedListingCopy');
  // A description staff wrote is shown and saved as they wrote it (14 Dec 2026).
  const keepStaffDescription = staffWroteDescription({ extra_fields: extra && Object.keys(extra).length ? extra : property.extra_fields });
  const storedTitle = cleanText(property.title);
  const storedDescription = String(property.description || '');
  let title = storedTitle;
  let description = storedDescription;
  if (isPlaceholderOrGenericTitle(title)) {
    title = factualListingTitle(property);
    if (!keepStaffDescription) description = rewritePlaceholderDescription(storedTitle, title, storedDescription) || description;
  } else if (looksLikePastedWhatsAppCopy(title) || looksLikePastedWhatsAppCopy(description)) {
    const cleaned = cleanPastedListingCopy(property);
    if (looksLikePastedWhatsAppCopy(title) || isPlaceholderOrGenericTitle(title)) title = cleaned.title;
    if (looksLikePastedWhatsAppCopy(description) && !keepStaffDescription) description = cleaned.description;
    // Never swap a longer stored description for the one-line offer summary.
    // Found-online descriptions carry the source post's own words ("... is a
    // land listing around Kiwatule. The guide price ..."), and the summary
    // dropped them when staff saved or approved (29 Dec 2026).
    if (isOneLineOfferSummary(description)
      && storedDescription.trim().length > description.trim().length + 40
      && !/[\n*]/.test(storedDescription)) {
      description = storedDescription;
    }
  } else if (rowIsFoundOnlineReview(property)) {
    try {
      const review = copyReviewState(property, extra);
      if (!(review.staffTitle || review.kingTitle)) {
        const tidied = cleanText(tidyCreatorListingTitle(property, extra));
        // Tidying clips the advert at its first sentence. For 15D465 and 5F5549
        // that dropped "plots for sale" and "UGX 2,500,000 per month", and the
        // editor then saved the clipped line as the title (5 Dec 2026). A tidied
        // title that loses the sale/rent wording or the price is not offered.
        if (tidied && !staffTidyTitleLosesFacts(storedTitle, tidied)) title = tidied;
      }
    } catch (_) { /* keep stored */ }
  }
  return {
    title,
    description,
    changed: title !== storedTitle || description !== storedDescription
  };
}

const STAFF_TITLE_FACT_PATTERNS = [
  /\b(for\s+sale|for\s+rent|to\s+let|for\s+lease|plots?\s+for\s+sale|per\s+(month|night|day|week|year|acre|plot)|a\s+month|monthly)\b/i,
  /\b(ugx|usd|shs?|ush)\s*[\d.,]+\s*[mk]?\b|\b\d[\d.,]*\s*(m|k|million|b|billion)\b/i
];

// True when the stored title says something about sale/rent or price that the
// tidied title no longer says.
function staffTidyTitleLosesFacts(stored = '', tidied = '') {
  const before = String(stored || '');
  const after = String(tidied || '');
  if (!before || !after || before === after) return false;
  return STAFF_TITLE_FACT_PATTERNS.some((pattern) => pattern.test(before) && !pattern.test(after));
}

function staffEditorTitle(property = {}, extra = {}) {
  return staffEditorCopy(property, extra).title;
}

function staffEditorDescription(property = {}, extra = {}) {
  return staffEditorCopy(property, extra).description;
}

function applyStaffCopyCleanupToPatch(existing = {}, patch = {}) {
  const { isPlaceholderOrGenericTitle } = require('../services/publicListingCopy');
  const { looksLikePastedWhatsAppCopy, nextStaffDescriptionAfterCleanup, isOneLineOfferSummary, staffWroteDescription } = require('../utils/pastedListingCopy');
  const merged = { ...existing, ...patch };
  if (Object.prototype.hasOwnProperty.call(patch, 'title')) merged.title = patch.title;
  if (Object.prototype.hasOwnProperty.call(patch, 'description')) merged.description = patch.description;
  const incomingTitle = Object.prototype.hasOwnProperty.call(patch, 'title') ? patch.title : existing.title;
  const incomingDesc = Object.prototype.hasOwnProperty.call(patch, 'description') ? patch.description : existing.description;
  // The review form posts back what it showed. A form opened before the
  // description fix shows the one-line offer summary, so a save would write
  // that line over a longer stored description. Keep the stored one (29 Dec 2026).
  const postedDescription = Object.prototype.hasOwnProperty.call(patch, 'description') ? String(patch.description || '').trim() : '';
  const storedDescription = String(existing.description || '').trim();
  if (postedDescription && isOneLineOfferSummary(postedDescription)
    && storedDescription.length > postedDescription.length + 40
    && !/[\n*]/.test(storedDescription)
    && !staffWroteDescription(existing)) {
    patch.description = existing.description;
    merged.description = existing.description;
  }
  const titleNeedsClean = isPlaceholderOrGenericTitle(incomingTitle) || looksLikePastedWhatsAppCopy(incomingTitle);
  const descNeedsClean = looksLikePastedWhatsAppCopy(incomingDesc)
    || (isPlaceholderOrGenericTitle(incomingTitle) && String(incomingDesc || '').includes(String(incomingTitle || '')));
  if (!titleNeedsClean && !descNeedsClean) return patch;
  const cleaned = staffEditorCopy(merged, existing.extra_fields || {});
  if (titleNeedsClean && cleaned.title) patch.title = cleaned.title;
  if (descNeedsClean && cleaned.description) {
    patch.description = nextStaffDescriptionAfterCleanup(existing, patch, cleaned.description);
  }
  return patch;
}

async function staffPreviewOcr(property = {}) {
  try {
    const { loadVideoCaptionRecord, publicOcrView } = require('../services/videoCaptionOcrService');
    const record = await loadVideoCaptionRecord(property);
    return record ? publicOcrView(record, property) : null;
  } catch (error) {
    logger.warn('Staff preview OCR record failed', { property_id: property.id, message: error.message });
    return null;
  }
}

async function staffApprovedByName(userId) {
  const id = toUuidOrNull(userId);
  if (!id) return '';
  const user = await safeOne(
    `SELECT first_name, last_name, email
     FROM users
     WHERE id = $1::uuid
     LIMIT 1`,
    [id],
    null,
    previewQueryOptions('staff_preview_approved_by')
  );
  if (!user || user._fallback_reason) return '';
  return [user.first_name, user.last_name].filter(Boolean).join(' ').trim() || cleanText(user.email);
}

function staffBulkApprovalChecklist() {
  return normalizeReviewChecklist(Object.fromEntries(STAFF_BULK_APPROVAL_CHECK_KEYS.map((key) => [key, true])));
}

function staffBulkWarningOverrides(reason = 'Staff QA found-online bulk approval') {
  return Object.fromEntries(STAFF_BULK_APPROVAL_CHECK_KEYS.map((key) => [key, {
    overridden: true,
    source: 'staff_bulk_found_online_review',
    reason
  }]));
}

async function loadStaffBulkReviewCandidates({ ids = [], allPending = false } = {}) {
  if (allPending) {
    const result = await staffQuery(
      `SELECT p.*,
              COALESCE(p.extra_fields->>'source_url', p.extra_fields->>'source_post_url', p.extra_fields->>'tiktok_url', p.extra_fields->>'youtube_url', p.extra_fields->>'video_url') AS source_url
       FROM properties p
       WHERE ${activePendingReviewWhere('p')}
       ORDER BY p.updated_at DESC NULLS LAST, p.created_at DESC NULLS LAST, p.id DESC
       LIMIT $1`,
      [STAFF_BULK_REVIEW_LIMIT],
      { timeoutMs: STAFF_BULK_REVIEW_QUERY_TIMEOUT_MS }
    );
    return { rows: result.rows, missing_ids: [] };
  }

  const requested = Array.from(new Set((Array.isArray(ids) ? ids : [])
    .map((id) => cleanText(id))
    .filter(Boolean)))
    .slice(0, STAFF_BULK_REVIEW_LIMIT);
  const uuidIds = requested.filter((id) => toUuidOrNull(id));
  const textIds = requested;
  if (!requested.length) return { rows: [], missing_ids: [] };

  const result = await staffQuery(
    `SELECT p.*,
            COALESCE(p.extra_fields->>'source_url', p.extra_fields->>'source_post_url', p.extra_fields->>'tiktok_url', p.extra_fields->>'youtube_url', p.extra_fields->>'video_url') AS source_url
     FROM properties p
     WHERE p.id = ANY($1::uuid[])
        OR p.inquiry_reference = ANY($2::text[])
     ORDER BY p.updated_at DESC NULLS LAST, p.created_at DESC NULLS LAST, p.id DESC
     LIMIT $3`,
    [uuidIds, textIds, requested.length],
    { timeoutMs: STAFF_BULK_REVIEW_QUERY_TIMEOUT_MS }
  );
  const found = new Set(result.rows.flatMap((row) => [String(row.id), cleanText(row.inquiry_reference)].filter(Boolean)));
  return {
    rows: result.rows,
    missing_ids: requested.filter((id) => !found.has(id))
  };
}

async function loadApprovedDuplicateIndex() {
  const result = await staffQuery(
    `SELECT ${DUPLICATE_CANDIDATE_COLUMNS_SQL}
     FROM properties p
     WHERE LOWER(COALESCE(p.status, '')) = 'approved'
     ORDER BY p.updated_at DESC NULLS LAST, p.created_at DESC NULLS LAST
     LIMIT 5000`,
    [],
    { timeoutMs: STAFF_BULK_REVIEW_QUERY_TIMEOUT_MS }
  );
  return buildApprovedDuplicateIndex(result.rows);
}

function staffReviewUrlFor(id) {
  return id ? `/staff-dashboard/review/${encodeURIComponent(String(id))}` : '';
}

// "Possible duplicate of <ref>": the first duplicate found now, else the one
// the harvester stored when it created this pending listing.
function staffPossibleDuplicateOf(duplicates = [], extra = {}) {
  const row = (Array.isArray(duplicates) ? duplicates : [])[0];
  if (row) {
    return {
      id: row.id,
      ref: duplicateRefOf(row),
      reason: row.duplicate_reason || '',
      warning: possibleDuplicateWarning(row),
      review_url: staffReviewUrlFor(row.id)
    };
  }
  const stored = extra && typeof extra.possible_duplicate_of === 'object' ? extra.possible_duplicate_of : null;
  if (!stored || !stored.id) return null;
  return {
    id: stored.id,
    ref: stored.ref || duplicateRefOf(stored),
    reason: stored.reason || '',
    warning: possibleDuplicateWarning(stored),
    review_url: staffReviewUrlFor(stored.id)
  };
}

function buildApprovedDuplicateIndex(rows = []) {
  const bySourceKey = new Map();
  const byPhoneRows = new Map();
  const byListerRows = new Map();
  (Array.isArray(rows) ? rows : [])
    .filter((row) => ['approved', 'live', 'published'].includes(String(row.status || '').toLowerCase()))
    .forEach((row) => {
      const post = sourcePostKey(row.source_url);
      if (post && !bySourceKey.has(post.key)) bySourceKey.set(post.key, row);
      const phone = normalizePhoneLite(row.lister_phone);
      if (phone) byPhoneRows.set(phone, [...(byPhoneRows.get(phone) || []), row]);
      for (const key of listerKeys(row)) byListerRows.set(key, [...(byListerRows.get(key) || []), row]);
    });
  return { bySourceKey, byPhoneRows, byListerRows };
}

function approvedDuplicateIndexFromRows(rows = []) {
  return buildApprovedDuplicateIndex(rows);
}

// C10: bulk approval holds a row only for strong evidence against an approved
// listing (same source post, or same agent + area + type + bedrooms + price
// within 5%); the same phone or a similar title alone no longer holds it.
function staffBulkDuplicateMatch(row = {}, approvedIndex = {}) {
  const listing = { ...row, source_url: staffListingSourceUrl(row) };
  const post = sourcePostKey(listing.source_url);
  const bySource = post ? approvedIndex.bySourceKey?.get(post.key) : null;
  if (bySource && String(bySource.id) !== String(row.id)) return { ...bySource, duplicate_reason: post.label };
  const phone = normalizePhoneLite(row.lister_phone);
  const sameAgent = phone ? (approvedIndex.byPhoneRows?.get(phone) || []) : [];
  for (const candidate of sameAgent) {
    const reason = duplicateReason(listing, candidate);
    if (reason) return { ...candidate, duplicate_reason: reason.label };
  }
  // Same channel or lister name (no shared phone): cross-video duplicates.
  for (const key of listerKeys(listing)) {
    for (const candidate of approvedIndex.byListerRows?.get(key) || []) {
      const reason = duplicateReason(listing, candidate);
      if (reason) return { ...candidate, duplicate_reason: reason.label };
    }
  }
  return null;
}

function staffBulkModerationDecision(row = {}, approvedIndex = {}) {
  if (String(row.status || '').toLowerCase() === 'approved') {
    return { id: row.id, title: row.title, decision: 'hold', reason: 'already_approved' };
  }
  const rowExtraFields = safeJsonObject(row.extra_fields, {});
  if (boolLike(rowExtraFields.location_review_required)) {
    return {
      id: row.id,
      title: row.title,
      decision: 'hold',
      reason: 'location_reclassification_requires_individual_review',
      details: ['Open this listing in King, compare the source and proposed canonical location, save a specific area, and confirm it individually.']
    };
  }
  if (!isStaffSourcedInventoryCandidate(row)) {
    return { id: row.id, title: row.title, decision: 'hold', reason: 'not_found_online' };
  }
  const positiveGate = sourcePositiveListingGateForRecord({
    ...row,
    source_url: staffListingSourceUrl(row)
  });
  if (!positiveGate.ok) {
    return { id: row.id, title: row.title, decision: 'hold', reason: positiveGate.reason || 'not_a_listing', details: positiveGate.details || [] };
  }
  const ugandaLocationHold = staffUgandaLocationHoldReason(row);
  if (ugandaLocationHold) {
    return { id: row.id, title: row.title, decision: 'hold', ...ugandaLocationHold };
  }
  const locationWarnings = staffLocationWarnings(row);
  if (locationWarnings.length || !staffSourcedCandidateHasApprovalLocation(row)) {
    return { id: row.id, title: row.title, decision: 'hold', reason: 'location', details: locationWarnings };
  }
  const notListingReason = staffNotListingReason(row.title);
  if (notListingReason) return { id: row.id, title: row.title, decision: 'hold', reason: 'not_a_listing', details: [notListingReason] };
  const spamReason = staffTitleSpamReason(row.title);
  if (spamReason) return { id: row.id, title: row.title, decision: 'hold', reason: 'spam', details: [spamReason] };
  if (String(row.listing_type || '').toLowerCase() === 'sale' && Number(row.price || 0) > 0 && Number(row.price || 0) < 20000000) {
    return { id: row.id, title: row.title, decision: 'hold', reason: 'misclassified_sale' };
  }
  const priceQuality = listingPriceQuality(row);
  if (!priceQuality.ok) {
    return {
      id: row.id,
      title: row.title,
      decision: 'hold',
      reason: 'price_data_quality',
      details: priceQuality.reasons
    };
  }
  const confirmedListingType = String(safeJsonObject(row.extra_fields, {}).staff_confirmed_listing_type || '').toLowerCase();
  const dataIntegrity = listingDataIntegrityReport(row, {
    trustStaffListingType: Boolean(confirmedListingType) && confirmedListingType === String(row.listing_type || '').toLowerCase()
  });
  if (!dataIntegrity.ok) {
    return {
      id: row.id,
      title: row.title,
      decision: 'hold',
      reason: 'data_integrity',
      details: dataIntegrity.issue_codes
    };
  }
  const duplicate = staffBulkDuplicateMatch(row, approvedIndex);
  if (duplicate) {
    return {
      id: row.id,
      title: row.title,
      decision: 'hold',
      reason: 'duplicate',
      duplicate_id: duplicate.id,
      duplicate_title: duplicate.title
    };
  }
  return { id: row.id, title: row.title, decision: 'approve' };
}

function applyStaffBulkInternalDuplicateGate(decisions = [], rows = []) {
  const rowsById = new Map((Array.isArray(rows) ? rows : []).map((row) => [String(row.id), row]));
  const approvalsByKey = new Map();
  decisions.forEach((decision, index) => {
    if (decision?.decision !== 'approve') return;
    const row = rowsById.get(String(decision.id));
    const key = normalizedInternalDuplicateTitle(row?.title || decision.title);
    if (!key || key.length < 12) return;
    if (!approvalsByKey.has(key)) approvalsByKey.set(key, []);
    approvalsByKey.get(key).push({
      index,
      decision,
      row,
      score: staffInternalDuplicateCompletenessScore(row)
    });
  });

  approvalsByKey.forEach((items) => {
    if (items.length < 2) return;
    const keeper = items.reduce((best, item) => (item.score > best.score ? item : best), items[0]);
    items.forEach((item) => {
      if (item.index === keeper.index) return;
      decisions[item.index] = {
        id: item.decision.id,
        title: item.decision.title,
        decision: 'hold',
        reason: 'internal_duplicate',
        duplicate_id: keeper.decision.id,
        duplicate_title: keeper.decision.title,
        details: ['Duplicate within the same bulk-review run; keeping the most complete row.']
      };
    });
  });
  return decisions;
}

// Public JSON and server-rendered listing caches; both must drop a listing
// after staff edit it, or the public keeps the old title for the cache TTL.
function clearPublicListingCaches(reason = 'staff_listing_changed') {
  try {
    require('./properties').clearPublicPropertiesCache(reason);
  } catch (error) {
    logger.warn('Public properties cache clear failed', { message: error.message });
  }
}

// Approve-decisions for listings without a real hosted photo become holds.
async function applyStaffBulkRealPhotoGate(decisions = [], queryable = db) {
  const approveIds = decisions.filter((item) => item.decision === 'approve').map((item) => item.id);
  if (!approveIds.length) return decisions;
  const photos = await loadListingMediaSummaries(queryable, approveIds);
  return decisions.map((item) => {
    if (item.decision !== 'approve') return item;
    const summary = photos.get(String(item.id).toLowerCase());
    if (summary && summary.ok) return item;
    return {
      ...item,
      decision: 'hold',
      reason: NO_REAL_PHOTO_CODE,
      details: [NO_PHOTO_OR_VIDEO_MESSAGE],
      photo_check: summary || null
    };
  });
}

async function approveStaffBulkFoundOnlineListing(client, req, row = {}) {
  // Checked again inside the transaction; the caller skips a null result.
  const photos = await listingPhotoOrVideoCheck(client, row.id);
  if (!photos.ok) return null;
  const linkedAgent = await loadLinkedAgentStatus(client, row.agent_id);
  if (evaluatePendingAgentApproval({ agent: linkedAgent }).blocked) return null;
  const reason = 'Staff QA - found-online source verified';
  const reviewerUserId = toUuidOrNull(actorId(req));
  const checklist = staffBulkApprovalChecklist();
  const warningOverrides = staffBulkWarningOverrides(reason);
  const dispensation = {
    used: true,
    source: 'found_online_property_source_v1',
    at: new Date().toISOString(),
    actor_id: actorId(req),
    approval_policy: 'location_required_non_location_checks_staff_or_admin_override',
    location_confirmed: true,
    source_reviewed: true,
    consent_confirmed: false,
    image_rights_confirmed: false,
    missing_checks_overridden: [],
    warning_checks_overridden: [],
    reason,
    bulk_review: true,
    manual_notification_only: true
  };
  const extraPatch = {
    sourced_candidate_special_dispensation: dispensation,
    found_online_approval_policy: 'location_required_non_location_checks_staff_or_admin_override',
    found_online_location_confirmed: true,
    found_online_source_reviewed: true,
    found_online_non_location_checks_overridden: true,
    staff_source_reviewed: true,
    review_warning_overrides: warningOverrides,
    bulk_staff_review: {
      approved: true,
      at: dispensation.at,
      actor_id: actorId(req),
      no_owner_whatsapp_auto_sent: true
    }
  };
  const {
    isPlaceholderOrGenericTitle,
    factualListingTitle,
    rewritePlaceholderDescription
  } = require('../services/publicListingCopy');
  let nextTitle = row.title;
  let nextDescription = row.description;
  if (isPlaceholderOrGenericTitle(nextTitle)) {
    const factual = factualListingTitle(row);
    if (isPlaceholderOrGenericTitle(factual)) return null;
    nextDescription = rewritePlaceholderDescription(nextTitle, factual, nextDescription);
    nextTitle = factual;
  }
  const result = await client.query(
    `UPDATE properties
     SET status = 'approved',
         title = $8,
         description = COALESCE($9, description),
         reviewed_at = NOW(),
         reviewed_by = COALESCE($2::uuid, reviewed_by),
         moderation_stage = 'approved',
         moderation_checklist = $3::jsonb,
         moderation_notes = COALESCE($4::text, moderation_notes),
         moderation_reason = $5::text,
         approved_at = NOW(),
         sold_at = NULL,
         updated_at = NOW(),
         extra_fields = COALESCE(extra_fields, '{}'::jsonb)
           || jsonb_build_object('moderation_reason', $5::text, 'review_warning_overrides', $6::jsonb)
           || $7::jsonb
           || (${require('../utils/listingSourcePrice').APPROVED_PRICE_EXTRA_SYNC_SQL})
     WHERE id = $1
     RETURNING id, title, status`,
    [
      row.id,
      reviewerUserId,
      JSON.stringify(checklist),
      'Bulk staff review approved found-online source; owner notification left manual.',
      reason,
      JSON.stringify(warningOverrides),
      JSON.stringify(extraPatch),
      nextTitle,
      nextDescription || null
    ]
  );
  await client.query(
    `INSERT INTO property_moderation_events (
      property_id, actor_id, action, status_from, status_to, checklist, reason, notes, delivery
    ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::jsonb)`,
    [
      row.id,
      actorId(req),
      'staff_bulk_found_online_approved',
      row.status || null,
      'approved',
      JSON.stringify(checklist),
      reason,
      'Bulk staff approval used found-online override; owner WhatsApp was not auto-sent.',
      JSON.stringify({
        email: { sent: false, reason: 'manual_bulk_review' },
        whatsapp: { sent: false, reason: 'manual_notification_only' },
        sourced_candidate_special_dispensation: dispensation
      })
    ]
  );
  return result.rows[0] || { id: row.id, title: row.title, status: 'approved' };
}

async function rejectStaffBulkFoundOnlineListing(client, req, row = {}, decision = {}) {
  const actor = toUuidOrNull(actorId(req));
  const normalizedSourceUrl = normalizedStaffListingSourceUrl(row);
  const reason = cleanText(decision.reason || 'bulk_rejected') || 'bulk_rejected';
  const moderationReason = `Staff bulk rejected clear junk: ${reason}`;
  const extraPatch = {
    moderation_reason: moderationReason,
    bulk_staff_reject: {
      rejected: true,
      at: new Date().toISOString(),
      actor_id: actorId(req),
      reason,
      details: decision.details || [],
      source_url_suppressed: Boolean(normalizedSourceUrl),
      normalized_source_url: normalizedSourceUrl || null,
      manual_notification_only: true
    }
  };
  const result = await client.query(
    `UPDATE properties
     SET status = 'rejected',
         reviewed_at = NOW(),
         reviewed_by = COALESCE($2::uuid, reviewed_by),
         moderation_stage = 'rejected',
         moderation_reason = $3::text,
         updated_at = NOW(),
         extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $4::jsonb
     WHERE id = $1
     RETURNING id::text AS id, title, status, moderation_stage`,
    [
      row.id,
      actor,
      moderationReason,
      JSON.stringify(extraPatch)
    ]
  );
  await client.query(
    `INSERT INTO property_moderation_events (
      property_id, actor_id, action, status_from, status_to, checklist, reason, notes, delivery
    ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::jsonb)`,
    [
      row.id,
      actorId(req),
      'staff_bulk_found_online_rejected_suppressed',
      row.status || null,
      'rejected',
      JSON.stringify({
        found_online_candidate: true,
        clear_junk_rejection: true,
        suppression_registry: Boolean(normalizedSourceUrl)
      }),
      moderationReason,
      'Bulk staff rejection suppressed the exact source URL; no owner/source notification was sent.',
      JSON.stringify({
        whatsapp: { sent: false, reason: 'manual_notification_only' },
        email: { sent: false, reason: 'manual_bulk_reject' },
        source_url: staffListingSourceUrl(row),
        normalized_source_url: normalizedSourceUrl || null,
      })
    ]
  );
  return {
    ...(result.rows[0] || { id: row.id, title: row.title, status: 'rejected', moderation_stage: 'rejected' }),
    source_url: staffListingSourceUrl(row),
    normalized_source_url: normalizedSourceUrl,
    reason
  };
}

function staffBulkRejectTargets(rows = [], decisions = [], reasons = STAFF_CLEAR_JUNK_REJECT_REASONS) {
  const reasonSet = new Set((Array.isArray(reasons) ? reasons : STAFF_CLEAR_JUNK_REJECT_REASONS).map((reason) => cleanText(reason).toLowerCase()).filter(Boolean));
  const rowsById = new Map((Array.isArray(rows) ? rows : []).map((row) => [String(row.id), row]));
  return (Array.isArray(decisions) ? decisions : [])
    .filter((decision) => decision?.decision === 'hold' && reasonSet.has(cleanText(decision.reason).toLowerCase()))
    .map((decision) => {
      const row = rowsById.get(String(decision.id));
      if (!row) return null;
      const normalizedSourceUrl = normalizedStaffListingSourceUrl(row);
      return {
        row,
        decision,
        id: row.id,
        title: row.title,
        reason: decision.reason,
        source_url: staffListingSourceUrl(row),
        normalized_source_url: normalizedSourceUrl,
        suppressible: Boolean(normalizedSourceUrl),
      };
    })
    .filter(Boolean);
}

function extractQuestionFilter(question = '') {
  const lower = String(question || '').toLowerCase();
  const district = DISTRICTS.find((item) => lower.includes(item.toLowerCase())) || '';
  const quoted = question.match(/["']([^"']{2,60})["']/)?.[1] || '';
  const locationMatches = [...String(question || '').matchAll(/\b(?:in|around|near|at)\s+([a-z][a-z\s-]{2,60})/gi)];
  const rawLocation = quoted || locationMatches.at(-1)?.[1] || '';
  let area = cleanText(rawLocation)
    .split(/\b(?:as|with|who|that|are|is|have|has|looking|want|need|needing|csv|download|phone|phones|number|numbers|contact|contacts|people|properties|property|houses|house|land|rent|sale|area|district|website|uganda)\b/i)[0]
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (district && area.toLowerCase().includes(district.toLowerCase())) area = '';
  const limitMatch = question.match(/\b(?:top|first|limit|show)\s+(\d{1,3})\b/i)
    || question.match(/\b(\d{1,3})\s+(?:phone|phones|number|numbers|contact|contacts|rows|people)\b/i);
  return {
    district,
    area: area && area.length > 2 ? area : '',
    limit: Math.min(STAFF_CONTACT_EXPORT_LIMIT, Math.max(1, parseInt(limitMatch?.[1] || STAFF_CONTACT_EXPORT_LIMIT, 10) || STAFF_CONTACT_EXPORT_LIMIT))
  };
}

function wantsContactExport(question = '') {
  return /\b(phone|phones|number|numbers|contact|contacts|whatsapp|email|emails|download|csv|list)\b/i.test(question);
}

function csvEscape(value) {
  const text = String(value == null ? '' : value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function contactsCsv(rows = []) {
  const headers = ['source', 'name', 'phone', 'email', 'location', 'label', 'reference', 'status'];
  return [
    headers.join(','),
    ...rows.map((row) => headers.map((key) => csvEscape(row[key])).join(','))
  ].join('\n');
}

function normalizeContactRow(row = {}) {
  return {
    source: row.source || '',
    name: row.name || '',
    phone: normalizePhoneLite(row.phone || row.whatsapp || ''),
    email: row.email || '',
    location: row.location || '',
    label: row.label || '',
    reference: row.reference || '',
    status: row.status || ''
  };
}

async function collectStaffContactRows(question = '') {
  const filter = extractQuestionFilter(question);
  const like = `%${filter.area || filter.district || ''}%`;
  const params = [filter.area || filter.district || '', like, filter.limit];
  const contactQuery = (label) => ({ timeoutMs: STAFF_DASHBOARD_PANEL_QUERY_TIMEOUT_MS, label });
  const [listingRows, leadRows, propertyLeadRows, mortgageRows, whatsappRows, adRows] = await Promise.all([
    safeRows(
      `SELECT 'property_listing' AS source, id::text AS reference, COALESCE(lister_name, title) AS name,
              lister_phone AS phone, lister_email AS email,
              CONCAT_WS(', ', NULLIF(area, ''), NULLIF(district, '')) AS location,
              title AS label, status
       FROM properties p
       WHERE ${publicCustomerVisiblePropertyWhere('p')}
         AND (COALESCE(lister_phone, '') <> '' OR COALESCE(lister_email, '') <> '')
         AND ($1::text = '' OR area ILIKE $2 OR district ILIKE $2 OR address ILIKE $2 OR title ILIKE $2)
       ORDER BY approved_at DESC NULLS LAST, updated_at DESC
       LIMIT $3`,
      params,
      contactQuery('staff_contact_listings')
    ),
    safeRows(
      `SELECT 'lead' AS source, l.id::text AS reference, COALESCE(c.name, 'Lead contact') AS name,
              COALESCE(c.phone, c.whatsapp) AS phone, c.email AS email,
              COALESCE(NULLIF(l.location, ''), l.metadata->>'preferred_area', '') AS location,
              COALESCE(l.message, l.lead_type, 'Lead') AS label, l.lead_status AS status
       FROM leads l
       LEFT JOIN contacts c ON c.id = l.contact_id
       WHERE (COALESCE(c.phone, c.whatsapp, c.email, '') <> '')
         AND ($1::text = '' OR l.location ILIKE $2 OR l.message ILIKE $2 OR l.metadata->>'preferred_area' ILIKE $2)
       ORDER BY l.created_at DESC
       LIMIT $3`,
      params,
      contactQuery('staff_contact_leads')
    ),
    safeRows(
      `SELECT 'property_lead' AS source, id::text AS reference, COALESCE(name, 'Property lead') AS name,
              phone, email, preferred_area AS location,
              COALESCE(notes, purpose, category, 'Property lead') AS label, 'open' AS status
       FROM property_leads
       WHERE (COALESCE(phone, email, '') <> '')
         AND ($1::text = '' OR preferred_area ILIKE $2 OR notes ILIKE $2 OR category ILIKE $2)
       ORDER BY created_at DESC
       LIMIT $3`,
      params,
      contactQuery('staff_contact_property_leads')
    ),
    safeRows(
      `SELECT 'mortgage_enquiry' AS source, id::text AS reference, 'Mortgage lead' AS name,
              user_phone AS phone, '' AS email,
              COALESCE(payload->>'location', payload->>'preferred_area', '') AS location,
              CONCAT_WS(' ', property_purpose, property_price::text) AS label, 'open' AS status
       FROM mortgage_enquiries
       WHERE COALESCE(user_phone, '') <> ''
         AND ($1::text = '' OR payload->>'location' ILIKE $2 OR payload->>'preferred_area' ILIKE $2 OR property_purpose ILIKE $2)
       ORDER BY created_at DESC
       LIMIT $3`,
      params,
      contactQuery('staff_contact_mortgage')
    ),
    safeRows(
      `SELECT 'whatsapp_conversation' AS source, phone AS reference, 'WhatsApp contact' AS name,
              phone, '' AS email, COALESCE(metadata->>'location', metadata->>'preferred_area', '') AS location,
              COALESCE(last_summary, category, 'WhatsApp conversation') AS label, status
       FROM whatsapp_conversation_state
       WHERE COALESCE(phone, '') <> ''
         AND ($1::text = '' OR last_summary ILIKE $2 OR category ILIKE $2 OR metadata->>'location' ILIKE $2)
       ORDER BY COALESCE(last_message_at, updated_at) DESC
       LIMIT $3`,
      params,
      contactQuery('staff_contact_whatsapp')
    ),
    safeRows(
      `SELECT 'advertising_inquiry' AS source, id::text AS reference, COALESCE(full_name, business_name, 'Advertiser') AS name,
              phone, email, COALESCE(target_locations::text, '') AS location,
              COALESCE(product_interests::text, 'Advertising inquiry') AS label, status
       FROM advertising_inquiries
       WHERE COALESCE(phone, email, '') <> ''
         AND ($1::text = '' OR full_name ILIKE $2 OR business_name ILIKE $2 OR target_locations::text ILIKE $2)
       ORDER BY created_at DESC
       LIMIT $3`,
      params,
      contactQuery('staff_contact_advertising')
    )
  ]);
  const seen = new Set();
  const rows = [...listingRows, ...leadRows, ...propertyLeadRows, ...mortgageRows, ...whatsappRows, ...adRows]
    .map(normalizeContactRow)
    .filter((row) => row.phone || row.email)
    .filter((row) => {
      const key = `${row.source}:${row.phone || row.email}:${row.reference}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, filter.limit);
  return { rows, filter };
}

const staffDashboardFlights = new Map();

function shareDashboard(key, factory) {
  const existing = staffDashboardFlights.get(key);
  if (existing) {
    logger.info('Staff dashboard request joined an in-flight payload', { key });
    return existing;
  }
  const flight = Promise.resolve().then(factory).finally(() => {
    if (staffDashboardFlights.get(key) === flight) staffDashboardFlights.delete(key);
  });
  staffDashboardFlights.set(key, flight);
  return flight;
}

router.get('/dashboard', async (req, res, next) => {
  try {
    logStaffActivity(req, 'staff_dashboard_opened', { metadata: { role: req.userAuth?.role } })
      .catch((error) => logger.warn('Staff dashboard activity log failed', { message: error.message }));
    const fast = boolLike(req.query?.fast || req.query?.light);
    const panels = boolLike(req.query?.panels);
    const staffId = actorId(req) || 'anonymous';
    if (fast) return res.json({ ok: true, data: await shareDashboard(`fast:${staffId}`, () => dashboardFastPayload(req)) });
    if (panels) return res.json({ ok: true, data: await shareDashboard(`panels:${staffId}`, () => dashboardPanelsPayload(req)) });
    return res.json({ ok: true, data: await shareDashboard(`full:${staffId}`, () => dashboardPayload(req)) });
  } catch (error) {
    return next(error);
  }
});

router.get('/reports', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const status = normalizeStaffReportStatus(req.query.status);
    const search = cleanText(req.query.search || req.query.q).toLowerCase();
    const { total, rows } = await staffListReportRows({ status, search, limit, offset });
    return res.json({
      ok: true,
      data: rows,
      pagination: toPagination(total, page, limit)
    });
  } catch (error) {
    // The staff dashboard fires many panels at once; when the database pool is
    // busy the reports panel should say "try again", not crash with a 500.
    if (error?.code === 'POOL_TIMEOUT') {
      res.set('Retry-After', '2');
      return res.status(503).json({ ok: false, retryable: true, error: 'Reports are busy loading. Please try again.' });
    }
    return next(error);
  }
});

router.patch('/reports/:id/status', async (req, res, next) => {
  try {
    const status = normalizeStaffReportStatus(req.body.status);
    const resolutionNote = cleanText(req.body.resolution_note || req.body.note || req.body.moderator_note);
    const hideListing = boolLike(req.body.hide_listing || req.body.remove_listing || req.body.unpublish_listing);
    if (!status) {
      return res.status(400).json({ ok: false, error: 'Invalid status value' });
    }
    if (!resolutionNote) {
      return res.status(400).json({ ok: false, error: 'Moderator note is required' });
    }

    const existing = await staffQuery(`SELECT * FROM report_listings WHERE id = $1`, [req.params.id], { timeoutMs: STAFF_MODERATION_WRITE_TIMEOUT_MS });
    if (!existing.rows.length) {
      return res.status(404).json({ ok: false, error: 'Report not found' });
    }

    const current = normalizeStaffReportRow(existing.rows[0]);
    const actor = actorId(req) || 'staff_user';
    const requestedPropertyId = cleanText(req.body.property_id || req.body.linked_property_id);
    const propertyId = extractStaffReportPropertyId(requestedPropertyId) || current.linked_property_id;

    let updated;
    try {
      updated = await staffQuery(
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
        [req.params.id, status, resolutionNote, actor, propertyId || null],
        { timeoutMs: STAFF_MODERATION_WRITE_TIMEOUT_MS }
      );
    } catch (error) {
      if (error?.code !== '42703') throw error;
      updated = await staffQuery(
        `UPDATE report_listings
         SET
           status = $2,
           details = CONCAT(COALESCE(details, ''), CASE WHEN COALESCE(details, '') = '' THEN '' ELSE E'\n\n' END, 'Moderator note: ', $3::text),
           updated_at = NOW()
         WHERE id = $1
         RETURNING id, property_reference, reason, details, reporter_contact, status, created_at, updated_at`,
        [req.params.id, status, resolutionNote],
        { timeoutMs: STAFF_MODERATION_WRITE_TIMEOUT_MS }
      );
    }

    const hiddenProperty = hideListing ? await staffHidePropertyForReport({
      propertyId,
      reportId: req.params.id,
      note: resolutionNote,
      actor
    }) : null;

    const row = normalizeStaffReportRow(updated.rows[0] || {});
    await Promise.allSettled([
      logStaffActivity(req, 'staff_report_status_updated', {
        targetType: 'listing_report',
        targetId: req.params.id,
        metadata: {
          status,
          hide_listing: hideListing,
          hidden_property_id: hiddenProperty?.id || null
        }
      }),
      staffNotifyReporterOutcome(row, status, resolutionNote)
    ]);

    return res.json({ ok: true, data: row, hidden_property: hiddenProperty || null });
  } catch (error) {
    return next(error);
  }
});

router.get('/properties', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const includeTotalParam = req.query?.include_total ?? req.query?.includeTotal;
    const includeTotal = includeTotalParam == null ? false : boolLike(includeTotalParam);
    const search = cleanText(req.query.search || req.query.q);
    const listingType = cleanText(req.query.listing_type || req.query.type).toLowerCase();
    const status = cleanText(req.query.status).toLowerCase();
    const values = [];
    const filters = [];

    if (['pending', 'pending_review', 'review'].includes(status)) {
      filters.push(actionablePendingReviewWhere('p'));
    } else {
      filters.push(staffVisiblePropertyWhere('p'));
      if (status && status !== 'all') {
        const statusGroups = {
          live: ['approved', 'live', 'published'],
          approved: ['approved', 'live', 'published'],
          hidden: ['hidden'],
          sold: ['sold'],
        };
        const allowed = statusGroups[status] || (ACTIONABLE_PENDING_REVIEW_STATUSES.includes(status) ? [status] : []);
        if (!allowed.length) {
          return res.status(400).json({ ok: false, error: 'Unsupported property status filter' });
        }
        filters.push(`LOWER(COALESCE(p.status, '')) IN (${sqlList(allowed)})`);
      }
    }
    if (listingType && LISTING_TYPES.includes(listingType)) {
      filters.push(listingTypeMatchSql('p', listingType, values));
    }
    if (search) filters.push(propertyListingSearchClause('p', search, values));

    const where = `WHERE ${filters.join(' AND ')}`;
    const rowLimit = limit + 1;
    const rowsPromise = safeRowsResult(
      `SELECT p.id, p.title, p.listing_type, p.property_type, p.district, p.area, p.address,
              p.price, p.price_period, p.status, p.moderation_stage, p.moderation_reason,
              p.created_at, p.updated_at, p.inquiry_reference, p.lister_name, p.lister_phone,
              p.lister_email, p.source, p.listed_via, p.lister_type, p.agent_id,
              p.land_size_value, p.land_size_unit, p.price_unit,
              jsonb_build_object(
                'source_name', p.extra_fields->>'source_name',
                'source_platform', p.extra_fields->>'source_platform',
                'price_review', p.extra_fields->>'price_review',
                'broker_submission', p.extra_fields->>'broker_submission',
                'broker_agent_id', p.extra_fields->>'broker_agent_id'
              ) AS extra_fields,
              COALESCE(p.extra_fields->>'source_url', p.extra_fields->>'source_post_url', p.extra_fields->>'tiktok_url', p.extra_fields->>'youtube_url', p.extra_fields->>'video_url') AS source_url
       FROM properties p
       ${where}
       ORDER BY p.updated_at DESC NULLS LAST, p.created_at DESC NULLS LAST, p.id DESC
       LIMIT $${values.length + 1}
       OFFSET $${values.length + 2}`,
      [...values, rowLimit, offset],
      { timeoutMs: STAFF_REVIEW_QUEUE_QUERY_TIMEOUT_MS, label: 'staff_properties_list' }
    );
    const countPromise = includeTotal
      ? staffQuery(
        `SELECT COUNT(*)::int AS total FROM properties p ${where}`,
        values,
        { timeoutMs: STAFF_REVIEW_QUEUE_QUERY_TIMEOUT_MS }
      ).then((result) => ({ ok: true, row: result.rows[0] || { total: 0 } }))
        .catch((error) => ({ ok: false, error }))
      : Promise.resolve({ ok: true, row: null });
    const [rowsResult, countResult] = await Promise.all([rowsPromise, countPromise]);
    if (!rowsResult.ok || !countResult.ok) {
      const error = rowsResult.ok ? countResult.error : rowsResult.error;
      return res.status(503).json({
        ok: false,
        error: 'staff_properties_query_failed',
        details: [error?.code || error?.message || 'query_failed'],
        meta: { query_ok: false, timed_out: error?.code === '57014', empty_is_authoritative: false }
      });
    }

    const rows = rowsResult.rows.slice(0, limit);
    const hasMore = rowsResult.rows.length > limit;
    const total = includeTotal
      ? safeNumber(countResult.row, 'total')
      : offset + rows.length + (hasMore ? 1 : 0);
    const pagination = toPagination(total, page, limit);
    if (!includeTotal) pagination.totalPages = page + (hasMore ? 1 : 0);
    return res.json({
      ok: true,
      data: rows,
      pagination,
      meta: {
        status: status || 'all_staff_visible',
        include_total: includeTotal,
        has_more: hasMore,
        total_exact: includeTotal,
        query_ok: true,
        returned_count: rows.length,
      }
    });
  } catch (error) {
    return next(error);
  }
});

// Sidebar badges on the staff desk: the same predicates as the two review pages, so the
// numbers match what each page lists. found_online = the found-online page; agent = the rest.
router.get('/properties/review-counts', async (_req, res, next) => {
  try {
    const result = await staffQuery(
      // The agent badge counts with the exact filter its page lists with (the
      // actionable queue AND NOT found-online, exclude_found_online=1), not
      // total minus found: a row the list leaves out must not be in the badge.
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE ${foundOnlineReviewWhere('p')})::int AS found_online,
              COUNT(*) FILTER (WHERE NOT ${foundOnlineReviewWhere('p')})::int AS agent
         FROM properties p WHERE ${staffReviewQueueWhereSql('all', 'p')}`,
      [],
      { timeoutMs: STAFF_REVIEW_QUEUE_QUERY_TIMEOUT_MS, acquireTimeoutMs: STAFF_REVIEW_QUEUE_ACQUIRE_TIMEOUT_MS, label: 'staff_review_counts' }
    );
    const row = result.rows[0] || {};
    const total = Number(row.total || 0); const foundOnline = Number(row.found_online || 0);
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, data: { total, found_online: foundOnline, agent: Number(row.agent || 0) } });
  } catch (error) {
    return next(error);
  }
});

router.get('/properties/review-queue', async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const includeTotalParam = req.query?.include_total ?? req.query?.includeTotal;
    const includeTotal = includeTotalParam == null ? true : boolLike(includeTotalParam);
    const includeImages = boolLike(req.query?.include_images || req.query?.includeImages);
    const search = cleanText(req.query.search || req.query.q);
    const directLookup = listingDirectLookup(search);
    const listingType = cleanText(req.query.listing_type || req.query.type).toLowerCase();
    const segmentParam = cleanText(req.query.segment).toLowerCase();
    const segment = STAFF_REVIEW_QUEUE_SEGMENTS.includes(segmentParam) ? segmentParam : 'all';
    const filters = [staffReviewQueueWhereSql(segment, 'p')];
    const values = [];

    if (directLookup) {
      // An MK ref, its 6-character suffix, a property id, or an 8-hex id prefix
      // is that listing, including one that is already live.
      filters.length = 0;
      filters.push(listingDirectLookupClause('p', directLookup, values));
    } else if (search) {
      // Title, area, source and phone searches include live listings so a
      // moderator can check duplicates. Removed and rejected rows stay out.
      // The queue with no search term stays pending.
      // Found online keeps its own segment for a text search. A direct lookup
      // above still ignores the segment, so an MK ref opens that listing.
      filters.length = 0;
      filters.push(staffVisiblePropertyWhere('p'));
      filters.push(propertyListingSearchClause('p', search, values));
      if (segment === 'found_online') filters.push(foundOnlineReviewWhere('p'));
    }
    if (listingType && LISTING_TYPES.includes(listingType)) {
      filters.push(listingTypeMatchSql('p', listingType, values));
    }
    // Staff desk (Arthur, 22 Nov 2026): "Agent properties to review" and "Found online to review"
    // are separate pages, so the agent lists leave the found-online rows out.
    if (!directLookup && !search && boolLike(req.query?.exclude_found_online) && segment !== 'found_online') {
      filters.push(`NOT ${foundOnlineReviewWhere('p')}`);
    }

    const where = `WHERE ${filters.join(' AND ')}`;
    const imageSelect = includeImages ? 'img.url AS primary_image_url' : 'NULL::text AS primary_image_url';
    const imageJoin = includeImages
      ? `LEFT JOIN LATERAL (
           SELECT i.url
           FROM property_images i
           WHERE i.property_id = p.id
             AND COALESCE(i.slot_key, '') <> 'source_evidence_card'
           ORDER BY i.is_primary DESC, i.sort_order ASC, i.created_at ASC
           LIMIT 1
         ) img ON true`
      : '';
    const rowLimit = limit + 1;
    const rawResult = await safeRowsResult(
      `WITH review_queue_candidates AS MATERIALIZED (
         SELECT p.id, p.created_at
         FROM properties p
         ${where}
       ),
       paged_review_queue AS MATERIALIZED (
         SELECT p.id
         FROM review_queue_candidates p
         ORDER BY ${STAFF_REVIEW_QUEUE_ORDER}
         LIMIT $${values.length + 1}
         OFFSET $${values.length + 2}
       )
       SELECT p.id, p.title, p.description, p.listing_type, p.property_type, p.district, p.area, p.address,
              p.price, p.price_period, p.bedrooms, p.bathrooms, p.title_type,
              p.status, p.moderation_stage, p.moderation_reason, p.created_at, p.updated_at,
              p.inquiry_reference, p.lister_name, p.lister_phone, p.lister_email, p.source, p.listed_via,
              p.lister_type, p.agent_id, p.extra_fields,
              COALESCE(p.extra_fields->>'source_url', p.extra_fields->>'source_post_url', p.extra_fields->>'tiktok_url', p.extra_fields->>'youtube_url', p.extra_fields->>'video_url') AS source_url,
              COALESCE(p.extra_fields->>'source_platform', p.extra_fields->>'source_badge', p.source, p.listed_via) AS source_platform,
              0::int AS duplicate_count,
              ${imageSelect}
       FROM properties p
       JOIN paged_review_queue q ON q.id = p.id
       ${imageJoin}
       ORDER BY ${STAFF_REVIEW_QUEUE_ORDER}`,
      [...values, rowLimit, offset],
      { timeoutMs: STAFF_REVIEW_QUEUE_QUERY_TIMEOUT_MS, acquireTimeoutMs: STAFF_REVIEW_QUEUE_ACQUIRE_TIMEOUT_MS, label: 'staff_review_queue_page' }
    );
    if (!rawResult.ok) {
      return res.status(503).json({
        ok: false,
        error: 'review_queue_query_failed',
        details: rawResult.error ? [rawResult.error] : undefined,
        meta: {
          status: 'active_review_queue',
          query_ok: false,
          query_error: rawResult.error,
          timed_out: rawResult.timed_out,
          empty_is_authoritative: false
        }
      });
    }

    const rawRows = rawResult.rows;
    const rows = rawRows.slice(0, limit);
    const hasMore = rawRows.length > limit;
    // The three staff-lane connections used to run the page and COUNT at
    // once, and the desk also asked for main and broker together (four
    // queries). When the page already holds every remaining row, the total
    // is just offset + rows, so COUNT does not need another connection.
    let countResult;
    if (!includeTotal) {
      countResult = { ok: true, row: null };
    } else if (!hasMore) {
      countResult = { ok: true, row: { total: offset + rows.length } };
    } else {
      countResult = await staffQuery(
        `SELECT COUNT(*)::int AS total FROM properties p ${where}`,
        values,
        { timeoutMs: STAFF_REVIEW_QUEUE_QUERY_TIMEOUT_MS, acquireTimeoutMs: STAFF_REVIEW_QUEUE_ACQUIRE_TIMEOUT_MS }
      )
        .then((result) => ({ ok: true, row: result.rows[0] || { total: 0 } }))
        .catch((error) => ({ ok: false, error }));
    }
    const countRow = countResult.row;
    // When only the count fails (a busy pool, a slow COUNT), moderators still
    // get the list: the count comes back null and marked stale instead of the
    // whole queue answering 503.
    const countStale = includeTotal && !countResult.ok;
    if (countStale) {
      const error = countResult.error || {};
      logger.warn('Staff review queue count failed; returning the list with a stale count', { code: error.code, message: error.message });
    }
    const exactTotal = includeTotal && !countStale;
    const total = exactTotal
      ? safeNumber(countRow, 'total')
      : offset + rows.length + (hasMore ? 1 : 0);
    const pagination = toPagination(total, page, limit);
    if (!exactTotal) pagination.totalPages = page + (hasMore ? 1 : 0);
    if (countStale) pagination.total = null;

    return res.json({
      ok: true,
      data: rows,
      pagination,
      count: countStale ? null : (includeTotal ? total : null),
      count_status: countStale ? 'stale' : (includeTotal ? 'exact' : 'not_requested'),
      meta: {
        count_status: countStale ? 'stale' : (includeTotal ? 'exact' : 'not_requested'),
        count_error: countStale ? (countResult.error?.code || countResult.error?.message || 'count_failed') : undefined,
        status: 'active_review_queue',
        include_total: includeTotal,
        include_images: includeImages,
        has_more: hasMore,
        total_exact: exactTotal,
        ...staffReviewQueueMeta(segment, rows.length, exactTotal ? total : null, directLookup ? {
          count_filter: 'staff_listing_lookup_any_status',
          status_scope: 'any',
          lookup: directLookup.kind
        } : search ? {
          count_filter: 'staff_visible_pending_and_live',
          status_scope: 'pending_and_live'
        } : { status_scope: 'pending' }),
        search: search || null,
        source_quality_filter: 'stored_suppression_flag_only',
        query_ok: true,
        timed_out: false,
        returned_count: rows.length
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.patch('/profile', async (req, res, next) => {
  try {
    const userId = actorId(req);
    const currentProfile = staffProfile(req.userAuth);
    const firstName = cleanText(req.body.first_name || req.body.firstName);
    const lastName = cleanText(req.body.last_name || req.body.lastName);
    const phone = normalizePhoneLite(req.body.phone);
    const personalEmail = cleanText(req.body.personal_email || req.body.personalEmail).toLowerCase();
    const paymentProfile = {
      simba_account: cleanText(req.body.simba_account || req.body.simbaAccount),
      payment_provider: cleanText(req.body.payment_provider || req.body.paymentProvider || 'mobile_money'),
      mobile_money_name: cleanText(req.body.mobile_money_name || req.body.mobileMoneyName),
      mobile_money_phone: normalizePhoneLite(req.body.mobile_money_phone || req.body.mobileMoneyPhone || phone || req.userAuth.phone),
      bank_name: cleanText(req.body.bank_name || req.body.bankName),
      bank_account_name: cleanText(req.body.bank_account_name || req.body.bankAccountName),
      bank_account_last4: cleanText(req.body.bank_account_last4 || req.body.bankAccountLast4).replace(/\D/g, '').slice(-4),
      payout_notes: cleanText(req.body.payout_notes || req.body.payoutNotes)
    };
    const profilePatch = {
      ...currentProfile,
      personal_email: personalEmail || currentProfile.personal_email || '',
      payment_profile: {
        ...safeJsonObject(currentProfile.payment_profile, {}),
        ...paymentProfile
      },
      staff_settings_updated_at: new Date().toISOString()
    };
    const updated = await db.query(
      `UPDATE users
       SET first_name = COALESCE(NULLIF($2, ''), first_name),
           last_name = COALESCE(NULLIF($3, ''), last_name),
           phone = COALESCE(NULLIF($4, ''), phone),
           profile_data = COALESCE(profile_data, '{}'::jsonb) || $5::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, first_name, last_name, phone, email, role, status, preferred_language, preferred_contact_channel, profile_data`,
      [userId, firstName, lastName, phone, JSON.stringify(profilePatch)]
    );
    req.userAuth = updated.rows[0] || req.userAuth;
    await logStaffActivity(req, 'staff_profile_saved', {
      targetType: 'staff_profile',
      targetId: userId,
      metadata: { has_payment_profile: true, has_personal_email: !!personalEmail }
    });
    return res.json({ ok: true, data: publicStaffUser(req.userAuth) });
  } catch (error) {
    return next(error);
  }
});

router.post('/properties/bulk-review', async (req, res, next) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const allPending = boolLike(req.body?.all_pending || req.body?.allPending);
    const dryRun = boolLike(req.body?.dry_run || req.body?.dryRun);
    if (!allPending && !ids.length) {
      return res.status(400).json({
        ok: false,
        error: 'ids or all_pending=true is required'
      });
    }

    const [candidateResult, approvedIndex] = await Promise.all([
      loadStaffBulkReviewCandidates({ ids, allPending }),
      loadApprovedDuplicateIndex()
    ]);
    const decisions = await applyStaffBulkPendingAgentGate(
      await applyStaffBulkRealPhotoGate(applyStaffBulkInternalDuplicateGate(
        candidateResult.rows.map((row) => staffBulkModerationDecision(row, approvedIndex)),
        candidateResult.rows
      )),
      candidateResult.rows,
      db
    );
    candidateResult.missing_ids.forEach((id) => {
      decisions.push({ id, title: '', decision: 'hold', reason: 'not_found' });
    });
    const approveIds = new Set(decisions.filter((item) => item.decision === 'approve').map((item) => String(item.id)));
    const rowsById = new Map(candidateResult.rows.map((row) => [String(row.id), row]));
    const approvedRows = [];

    if (!dryRun && approveIds.size) {
      const client = await db.getClient();
      try {
        await client.query('BEGIN');
        for (const id of approveIds) {
          const row = rowsById.get(id);
          if (!row) continue;
          const approved = await approveStaffBulkFoundOnlineListing(client, req, row);
          if (approved) approvedRows.push(approved);
        }
        await client.query('COMMIT');
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch (_) {}
        throw error;
      } finally {
        client.release();
      }
      clearStaffFastDashboardCache();
      invalidatePublicInventoryMetricsCache('staff_bulk_found_online_review');
      for (const approved of approvedRows) {
        require('../services/indexNowService').notifyListing(approved);
        if (approved && approved.id) require('../services/leadDeskService').onListingApproved(db, approved.id).catch((err) => logger.warn('Lead desk auto-match on bulk approval failed', { property_id: approved.id, error: err.message }));
      }
      logStaffActivityInBackground(req, 'staff_bulk_found_online_review', {
        targetType: 'property',
        metadata: {
          approved: approvedRows.length,
          held: decisions.filter((item) => item.decision !== 'approve').length,
          dry_run: false
        }
      });
    }

    return res.json({
      ok: true,
      data: {
        dry_run: dryRun,
        all_pending: allPending,
        requested: allPending ? candidateResult.rows.length : ids.length,
        approved: dryRun ? approveIds.size : approvedRows.length,
        held: decisions.filter((item) => item.decision !== 'approve').length,
        decisions,
        approved_rows: approvedRows
      }
    });
  } catch (error) {
    logger.error('Staff bulk review failed', { message: error.message });
    return next(error);
  }
});

router.post('/properties/bulk-reject', async (req, res, next) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const allPending = boolLike(req.body?.all_pending || req.body?.allPending);
    const dryRun = boolLike(req.body?.dry_run || req.body?.dryRun);
    const reasons = normalizeBulkRejectReasons(req.body?.reasons || req.body?.reason);
    if (!allPending && !ids.length) {
      return res.status(400).json({
        ok: false,
        error: 'ids or all_pending=true is required'
      });
    }

    const [candidateResult, approvedIndex] = await Promise.all([
      loadStaffBulkReviewCandidates({ ids, allPending }),
      loadApprovedDuplicateIndex()
    ]);
    const decisions = applyStaffBulkInternalDuplicateGate(
      candidateResult.rows.map((row) => staffBulkModerationDecision(row, approvedIndex)),
      candidateResult.rows
    );
    candidateResult.missing_ids.forEach((id) => {
      decisions.push({ id, title: '', decision: 'hold', reason: 'not_found' });
    });
    const targets = staffBulkRejectTargets(candidateResult.rows, decisions, reasons);
    const reasonCounts = targets.reduce((acc, item) => {
      acc[item.reason] = (acc[item.reason] || 0) + 1;
      return acc;
    }, {});
    const suppressibleTargets = targets.filter((item) => item.suppressible);
    const rejectedRows = [];
    let suppressedSources = 0;

    if (!dryRun && targets.length) {
      const client = await db.getClient();
      try {
        await client.query('BEGIN');
        for (const target of targets) {
          const rejected = await rejectStaffBulkFoundOnlineListing(client, req, target.row, target.decision);
          rejectedRows.push(rejected);
        }
        suppressedSources = await upsertSuppressedSourceRows(client, suppressibleTargets.map((target) => ({
          source_url: target.normalized_source_url,
          reason: target.reason,
          rejected_property_id: target.id,
          created_by: toUuidOrNull(actorId(req)),
          metadata: {
            original_source_url: target.source_url,
            title: target.title,
            moderation_decision: target.decision,
            source: 'staff_bulk_reject'
          }
        })));
        await client.query('COMMIT');
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch (_) {}
        throw error;
      } finally {
        client.release();
      }
      clearStaffFastDashboardCache();
      logStaffActivityInBackground(req, 'staff_bulk_found_online_reject_suppress', {
        targetType: 'property',
        metadata: {
          rejected: rejectedRows.length,
          suppressed_sources: suppressedSources,
          reasons,
          dry_run: false
        }
      });
    }

    return res.json({
      ok: true,
      data: {
        dry_run: dryRun,
        all_pending: allPending,
        requested: allPending ? candidateResult.rows.length : ids.length,
        reasons,
        rejected: dryRun ? targets.length : rejectedRows.length,
        suppressible_sources: suppressibleTargets.length,
        suppressed_sources: dryRun ? 0 : suppressedSources,
        kept_fixable: decisions.filter((item) => item.decision === 'hold' && !reasons.includes(cleanText(item.reason).toLowerCase())).length,
        reason_counts: reasonCounts,
        targets: targets.map((item) => ({
          id: item.id,
          title: item.title,
          reason: item.reason,
          source_url: item.source_url,
          normalized_source_url: item.normalized_source_url,
          suppressible: item.suppressible,
        })),
        rejected_rows: rejectedRows,
        decisions,
      }
    });
  } catch (error) {
    logger.error('Staff bulk reject failed', { message: error.message });
    return next(error);
  }
});

// Quarantined / held-back listing evidence. Staff only (router.use above
// requires a signed-in staff, admin or super admin login). Never cached.
router.get('/private-evidence/:id', async (req, res, next) => {
  try {
    res.set({
      'Cache-Control': 'private, no-store, max-age=0',
      'CDN-Cache-Control': 'no-store',
      'Cloudflare-CDN-Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff'
    });
    const file = await require('../services/privateEvidenceService').loadPrivateEvidence(db, req.params.id);
    if (!file) return res.status(404).json({ ok: false, error: 'Evidence file not found' });
    const bytes = Buffer.from(file.content);
    res.set('Content-Type', file.mime_type || 'application/octet-stream');
    res.set('Content-Length', String(bytes.length));
    res.set('Content-Disposition', 'inline');
    if (req.method === 'HEAD') return res.status(200).end();
    return res.status(200).end(bytes);
  } catch (error) {
    return next(error);
  }
});

router.get('/properties/:id/preview', async (req, res, next) => {
  try {
    const preview = await loadStaffPropertyPreview(req.params.id);
    if (!preview) return res.status(404).json({ ok: false, error: 'Property not found' });
    // C1: what the approval gate counts as this listing's picture.
    preview.media_check = await listingPhotoOrVideoCheck(db, preview.id).catch(() => null);
    logStaffActivityInBackground(req, 'staff_listing_preview_opened', {
      targetType: 'property',
      targetId: preview.id,
      metadata: { duplicate_count: preview.duplicate_review?.count || 0 }
    });
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, data: preview });
  } catch (error) {
    return next(error);
  }
});

router.get('/properties/:id/id-document', async (req, res, next) => {
  try {
    if (refuseNonKing(req, res)) return undefined;
    const data = await buildListingIdentityDocumentPayload(db, req.params.id, {
      actorId: actorId(req),
      actorRole: req.userAuth?.role || req.userAuth?.portal_mode || 'staff',
      source: 'staff_dashboard'
    });
    logStaffActivityInBackground(req, 'staff_identity_document_accessed', {
      targetType: 'property',
      targetId: data.property_id,
      metadata: {
        inquiry_reference: data.inquiry_reference || null,
        storage: data.document?.storage || null,
        expires_at: data.document?.expires_at || null
      }
    });
    return res.json({ ok: true, data });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ ok: false, error: error.message });
    }
    return next(error);
  }
});

async function staffChangePropertyImage(req, res, next) {
  try {
    if (!toUuidOrNull(req.params.id) || !toUuidOrNull(req.params.imageId)) {
      return res.status(400).json({ ok: false, error: 'Invalid listing or photo id' });
    }
    const data = await changeStaffPropertyImage({
      propertyId: req.params.id,
      imageId: req.params.imageId,
      actorId: actorId(req),
      restore: req.method === 'POST'
    });
    clearStaffFastDashboardCache();
    require('./properties').clearPublicPropertiesCache(data.action);
    invalidatePublicInventoryMetricsCache(data.action);
    logStaffActivityInBackground(req, data.action, { targetType: 'property', targetId: req.params.id });
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, data });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
}

// Reviewers add the property's own photos from the review screen, so a
// listing that arrived without any can still be approved.
router.post('/properties/:id/images', async (req, res, next) => {
  try {
    if (!toUuidOrNull(req.params.id)) return res.status(400).json({ ok: false, error: 'Invalid listing id' });
    const data = await addStaffPropertyImages({
      propertyId: req.params.id,
      actorId: actorId(req),
      images: Array.isArray(req.body?.images) ? req.body.images : [],
      confirmRights: req.body?.confirm_rights === true || String(req.body?.confirm_rights || '').toLowerCase() === 'true'
    });
    // Staff added photos: the cover-photo job's failure count starts afresh.
    await require('../services/videoStillScheduler').clearVideoStillAttempts(db, req.params.id);
    clearStaffFastDashboardCache();
    require('./properties').clearPublicPropertiesCache(data.action);
    invalidatePublicInventoryMetricsCache(data.action);
    logStaffActivityInBackground(req, data.action, { targetType: 'property', targetId: req.params.id, metadata: { image_count: data.added } });
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, data });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

// C1: "Make a cover from the video" — stills from this listing's own video,
// uncropped, under the cover job's limits. One listing per click.
router.post('/properties/:id/video-cover', async (req, res, next) => {
  try {
    if (!toUuidOrNull(req.params.id)) return res.status(400).json({ ok: false, error: 'Invalid listing id' });
    const result = await require('../services/videoStillScheduler').makeVideoCoverForListing(db, req.params.id, {
      actorId: String(actorId(req) || 'staff'),
      videoUrl: String(req.body?.video_url || req.body?.url || ''),
      preview: req.body?.preview === true || String(req.body?.preview || '').toLowerCase() === 'true',
      stillUrl: String(req.body?.still_url || ''),
      timestampSeconds: req.body?.timestamp_seconds
    });
    res.set('Cache-Control', 'no-store');
    if (!result.ok) return res.status(result.status || 422).json({ ok: false, error: result.error });
    // Also when the stills were already there (A64E8E: a second press finds
    // them), so a listing left with a stale summary is repaired.
    if (result.preview !== true) {
      await require('../services/staffPropertyMediaService').syncListingImageSummaryAfterVideoCover(db, req.params.id);
    }
    const [images, property] = await Promise.all([
      db.query(
        `SELECT id, url, is_primary, sort_order, slot_key, room_label
           FROM property_images WHERE property_id = $1
          ORDER BY is_primary DESC, sort_order ASC, created_at ASC`,
        [req.params.id]
      ),
      db.query('SELECT extra_fields FROM properties WHERE id = $1', [req.params.id])
    ]);
    clearStaffFastDashboardCache();
    if (['approved', 'live', 'published'].includes(String(result.listingStatus || '').toLowerCase())) {
      clearPublicListingCaches('staff_live_video_cover');
      try {
        require('../services/publicInventoryMetricsService').invalidatePublicInventoryMetricsCache('staff_live_video_cover');
      } catch (error) {
        logger.warn('Public HTML cache clear failed after a live video cover', { message: error.message });
      }
    }
    logStaffActivityInBackground(req, 'staff_video_cover_made', { targetType: 'property', targetId: req.params.id, metadata: { stills: result.attached, listing_status: result.listingStatus || null } });
    return res.json({
      ok: true,
      data: {
        added: result.attached,
        reused: result.reused || 0,
        preview: result.preview === true,
        candidates: result.candidates || property.rows[0]?.extra_fields?.video_cover_candidates || [],
        note: result.note || null,
        images: images.rows,
        extra_fields: property.rows[0]?.extra_fields || {},
        media_check: await listingPhotoOrVideoCheck(db, req.params.id).catch(() => null)
      }
    });
  } catch (error) {
    return next(error);
  }
});

// Drop duplicate video stills on one listing. Staff open the editor and press
// the button. Nothing here edits a database outside that request.
router.post('/properties/:id/video-stills/dedupe', async (req, res, next) => {
  try {
    if (!toUuidOrNull(req.params.id)) return res.status(400).json({ ok: false, error: 'Invalid listing id' });
    const result = await require('../services/videoStillDuplicateService').dedupeListingVideoStills(db, req.params.id, {
      actorId: String(actorId(req) || 'staff')
    });
    res.set('Cache-Control', 'no-store');
    if (!result.ok) return res.status(result.status || 422).json({ ok: false, error: result.error });
    const [images, property] = await Promise.all([
      db.query(
        `SELECT id, url, is_primary, sort_order, slot_key, room_label
           FROM property_images WHERE property_id = $1
          ORDER BY is_primary DESC, sort_order ASC, created_at ASC`,
        [req.params.id]
      ),
      db.query('SELECT extra_fields, status FROM properties WHERE id = $1', [req.params.id])
    ]);
    clearStaffFastDashboardCache();
    if (result.removed && ['approved', 'live', 'published'].includes(String(property.rows[0]?.status || '').toLowerCase())) {
      clearPublicListingCaches('staff_video_still_dedupe');
      try {
        require('../services/publicInventoryMetricsService').invalidatePublicInventoryMetricsCache('staff_video_still_dedupe');
      } catch (error) {
        logger.warn('Public HTML cache clear failed after duplicate still cleanup', { message: error.message });
      }
    }
    logStaffActivityInBackground(req, 'staff_video_still_duplicates_removed', {
      targetType: 'property',
      targetId: req.params.id,
      metadata: { removed: result.removed || 0 }
    });
    return res.json({
      ok: true,
      data: {
        removed: result.removed || 0,
        images: images.rows,
        extra_fields: property.rows[0]?.extra_fields || {}
      }
    });
  } catch (error) {
    return next(error);
  }
});

// Move one video onto another listing, or swap it with a video on that listing.
// Staff record an audit note. The files stay in storage. This route does not
// itself swap any particular pair of listings.
router.post('/properties/:id/videos/move', async (req, res, next) => {
  try {
    if (!toUuidOrNull(req.params.id)) return res.status(400).json({ ok: false, error: 'Invalid listing id' });
    const data = await moveOrSwapStaffPropertyVideo({
      propertyId: req.params.id,
      videoUrl: req.body?.url || req.body?.video_url,
      target: req.body?.target_id || req.body?.target || req.body?.target_reference,
      targetVideoUrl: req.body?.target_video_url || req.body?.swap_url,
      mode: req.body?.mode,
      note: req.body?.note || req.body?.reason,
      actorId: actorId(req),
      confirm: req.body?.confirm === true || String(req.body?.confirm || '').toLowerCase() === 'true'
    });
    clearStaffFastDashboardCache();
    require('./properties').clearPublicPropertiesCache(data.action);
    invalidatePublicInventoryMetricsCache(data.action);
    logStaffActivityInBackground(req, data.action, {
      targetType: 'property',
      targetId: req.params.id,
      metadata: { target_id: data.target_id, mode: data.mode }
    });
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, data });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

// Split one video off a listing into its own new pending listing for review.
router.post('/properties/:id/videos/split', async (req, res, next) => {
  try {
    if (!toUuidOrNull(req.params.id)) return res.status(400).json({ ok: false, error: 'Invalid listing id' });
    const data = await splitStaffPropertyVideoToNewListing({
      propertyId: req.params.id,
      videoUrl: req.body?.url || req.body?.video_url,
      note: req.body?.note || req.body?.reason,
      actorId: actorId(req),
      confirm: req.body?.confirm === true || String(req.body?.confirm || '').toLowerCase() === 'true'
    });
    clearStaffFastDashboardCache();
    require('./properties').clearPublicPropertiesCache(data.action);
    invalidatePublicInventoryMetricsCache(data.action);
    logStaffActivityInBackground(req, data.action, {
      targetType: 'property',
      targetId: req.params.id,
      metadata: { new_property_id: data.new_property_id, new_reference: data.new_reference }
    });
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, data });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

router.post('/properties/:id/video-caption-ocr', async (req, res, next) => {
  try {
    if (!toUuidOrNull(req.params.id)) return res.status(400).json({ ok: false, error: 'Invalid listing id' });
    const { runVideoCaptionOcr, publicOcrView } = require('../services/videoCaptionOcrService');
    const record = await runVideoCaptionOcr(req.params.id);
    const propRow = await safeOne('SELECT * FROM properties WHERE id = $1::uuid LIMIT 1', [req.params.id], null);
    const view = publicOcrView(record, propRow) || { status: 'not_checked', text: '', facts: {}, conflicts: [] };
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, data: { id: req.params.id, video_caption_ocr: view } });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

// Detach one video from the listing. The file stays in storage.
router.post('/properties/:id/videos/remove', async (req, res, next) => {
  try {
    if (!toUuidOrNull(req.params.id)) return res.status(400).json({ ok: false, error: 'Invalid listing id' });
    const data = await removeStaffPropertyVideo({
      propertyId: req.params.id,
      videoUrl: req.body?.url || req.body?.video_url,
      actorId: actorId(req),
      confirm: req.body?.confirm === true || String(req.body?.confirm || '').toLowerCase() === 'true'
    });
    clearStaffFastDashboardCache();
    require('./properties').clearPublicPropertiesCache(data.action);
    invalidatePublicInventoryMetricsCache(data.action);
    logStaffActivityInBackground(req, data.action, {
      targetType: 'property',
      targetId: req.params.id,
      metadata: { video_url: data.removed_url, stills_cleared: data.stills_cleared, storage_deleted: false }
    });
    data.media_check = await listingPhotoOrVideoCheck(db, req.params.id).catch(() => null);
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, data });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    return next(error);
  }
});

router.delete('/properties/:id/images/:imageId', staffChangePropertyImage);
router.post('/properties/:id/images/:imageId/restore', staffChangePropertyImage);

// A refused or failed save still keeps the internal note the moderator typed
// (it used to vanish on these early returns). Returns true when the note is
// on the listing. Never throws.
async function saveStaffReviewNoteBeforeRefusal(req, propertyId, reviewPatch = {}) {
  if (!cleanText(reviewPatch.notes || reviewPatch.review_notes) || !toUuidOrNull(propertyId)) return false;
  try {
    const existing = await db.query('SELECT id, moderation_notes FROM properties WHERE id = $1 LIMIT 1', [propertyId]);
    if (!existing.rows.length) return false;
    return await persistStaffReviewNoteOnly(req, propertyId, existing.rows[0], reviewPatch);
  } catch (error) {
    logger.warn('Staff review note was not saved with the refused save', { property_id: propertyId, message: error.message });
    return false;
  }
}

// A refused save still keeps the staff note. The note goes on the listing
// named in the URL (the one open in the editor), then the refusal is sent
// with note_saved so the editor can say "Note saved".
async function refuseStaffReviewSave(req, res, reviewPatch, status, body) {
  const noteSaved = await saveStaffReviewNoteBeforeRefusal(req, req.params.id, reviewPatch);
  return res.status(status).json({ ok: false, ...body, note_saved: noteSaved });
}

router.patch('/properties/:id/review', async (req, res, next) => {
  let reviewPatch = null;
  let mainSaveDone = false;
  try {
    const listingPatch = safeJsonObject(req.body.listing, req.body || {});
    const routeId = cleanText(req.params.id);
    const bodyId = cleanText(listingPatch.id || listingPatch.property_id || req.body?.property_id);
    reviewPatch = {
      checklist: safeJsonObject(req.body.checklist, {}),
      notes: req.body.notes || req.body.review_notes,
      reason: req.body.reason,
      stage: req.body.stage || 'in_review',
      warning_overrides: safeJsonObject(req.body.warning_overrides, {})
    };
    if (bodyId && bodyId !== routeId) {
      return refuseStaffReviewSave(req, res, reviewPatch, 409, { error: 'Save target does not match the open listing.' });
    }
    delete listingPatch.id;
    delete listingPatch.property_id;
    // C2 addendum: Save never rejects. Rejecting goes through Reject, with a
    // typed reason and a confirmation (PATCH /api/properties/:id/status).
    if (['rejected', 'declined', 'fraud', 'deleted', 'archived'].includes(String(reviewPatch.stage || '').trim().toLowerCase())) {
      return refuseStaffReviewSave(req, res, reviewPatch, 400, { code: 'reject_via_decision_panel', error: 'Saving can\'t reject a listing. Use Reject in the Decision panel, type the reason and confirm.' });
    }
    if (['approved', 'live', 'published'].includes(String(reviewPatch.stage || '').trim().toLowerCase())) {
      const photos = await listingPhotoOrVideoCheck(db, req.params.id);
      if (!photos.ok) {
        return refuseStaffReviewSave(req, res, reviewPatch, 422, {
          error: NO_PHOTO_OR_VIDEO_MESSAGE,
          code: NO_REAL_PHOTO_CODE,
          override_available: false,
          photo_check: photos
        });
      }
    }
    // Short-term stay picked in the preview: move the row into the short-stay
    // queue (st_listing) instead of saving a type the properties table cannot hold.
    if (patchAsksForShortStay(listingPatch)) {
      const moved = await movePropertyToShortStay(db, {
        propertyId: req.params.id,
        patch: listingPatch,
        actor: moderationActorLabel(req.userAuth || req.staffAuth?.user || req.adminAuth || {})
      });
      mainSaveDone = true;
      clearPublicListingCaches('staff_listing_moved_to_short_stay');
      clearStaffFastDashboardCache();
      return res.json({ ok: true, ...moved, data: { id: moved.property_id, status: 'hidden', moved_to_short_stay: true, short_stay: moved.short_stay } });
    }
    const saved = await updateStaffEditableListing(req, req.params.id, listingPatch, reviewPatch);
    mainSaveDone = true;
    // Saving a pending listing must not clear the public caches (FF0F12 timeout).
    if ((saved.changed_fields || []).length && isPublicLivePropertyStatus(saved.property?.status)) {
      clearPublicListingCaches('staff_listing_preview_saved');
    }
    // C5: the queue showed the old title after Preview & edit saved a new one.
    clearStaffFastDashboardCache();
    const preview = await loadStaffPropertyPreview(req.params.id);
    return res.json({ ok: true, data: preview, changed_fields: saved.changed_fields || [] });
  } catch (error) {
    // The main save writes the note with the listing; after it, the note is in.
    // appendModerationNote skips a note that is already there, so a retry here
    // after a partial write does not duplicate it.
    const noteSaved = mainSaveDone
      || error.note_saved === true
      || (error.note_saved === undefined && reviewPatch
        ? await saveStaffReviewNoteBeforeRefusal(req, req.params.id, reviewPatch)
        : false);
    if (error.status) {
      return res.status(error.status).json({
        ok: false,
        error: error.message,
        details: error.details || undefined,
        note_saved: noteSaved,
        fields_saved: error.fields_saved === true,
        saved_fields: error.saved_fields || undefined
      });
    }
    logger.error('Staff listing preview save failed', { property_id: req.params.id, message: error.message, note_saved: noteSaved });
    return res.status(500).json({ ok: false, error: 'The listing changes could not be saved. Please try again.', note_saved: noteSaved });
  }
});

// Send an approved listing back to the review queue.
//
// Until now the only ways out of "approved" were reject and delete, so a listing that simply
// needed another look — a duplicate, a wrong price — could not be put back in front of a
// moderator. It comes off the public site and lands in the review queue, where it can be
// approved again or rejected through the normal path. Nothing is destroyed.
const STAFF_UNPUBLISH_LIVE_STATUSES = new Set(['approved', 'live', 'published', 'sold']);

function staffUnpublishReason(reason, property = {}) {
  const typed = cleanText(reason);
  if (!typed) return '';
  if (/^\s*(pending\s+(king\s+)?review\b|awaiting\s+(king\s+|staff\s+)?review\b|submitted for review\b)/i.test(typed)) return '';
  const stored = [property.moderation_reason, safeJsonObject(property.extra_fields, {}).moderation_reason]
    .map((value) => cleanText(value).toLowerCase())
    .filter(Boolean);
  if (stored.includes(typed.toLowerCase()) && String(property.status || '').toLowerCase() !== 'rejected') return '';
  return typed;
}

router.post('/properties/:id/unpublish', async (req, res, next) => {
  try {
    const existing = await db.query(
      `SELECT id, status, title, moderation_reason, moderation_stage, extra_fields, inquiry_reference
       FROM properties WHERE id = $1 LIMIT 1`,
      [req.params.id]
    );
    if (!existing.rows.length) return res.status(404).json({ ok: false, error: 'Property not found' });
    const row = existing.rows[0];
    const currentStatus = String(row.status || '').toLowerCase();
    if (!STAFF_UNPUBLISH_LIVE_STATUSES.has(currentStatus)) {
      return res.status(409).json({ ok: false, error: 'Only a live listing can be unpublished from the editor.' });
    }
    const reason = staffUnpublishReason(req.body?.reason || req.body?.notes, row);
    if (!reason) {
      return res.status(400).json({ ok: false, error: 'A reason is required to unpublish a live listing.' });
    }
    const actor = actorId(req);
    const updated = await db.query(
      `UPDATE properties
          SET status = 'hidden',
              moderation_reason = $2,
              reviewed_by = COALESCE($3::uuid, reviewed_by),
              extra_fields = COALESCE(extra_fields, '{}'::jsonb) || jsonb_build_object(
                'unpublished_from_status', $4::text,
                'unpublished_reason', $2::text,
                'unpublished_at', to_jsonb(NOW()),
                'unpublished_by', $3::text,
                'unpublished_previous_moderation_reason', to_jsonb($6::text),
                'unpublished_previous_moderation_stage', to_jsonb($7::text)
              ),
              updated_at = NOW()
        WHERE id = $1
          AND lower(status) = $5
        RETURNING id::text AS id, title, status, moderation_reason, moderation_stage,
                  extra_fields, inquiry_reference`,
      [req.params.id, reason, actor, currentStatus, currentStatus, row.moderation_reason, row.moderation_stage]
    );
    if (!updated.rows.length) {
      return res.status(409).json({ ok: false, error: 'This listing changed before it could be unpublished.' });
    }
    await db.query(
      `INSERT INTO property_moderation_events (
         property_id, actor_id, action, status_from, status_to, reason
       ) VALUES ($1,$2,'staff_listing_unpublished',$3,'hidden',$4)`,
      [req.params.id, actor, row.status, reason]
    );
    clearStaffFastDashboardCache();
    // Public /property/:id caches a miss. Without this, the page keeps saying
    // "Property not found" after the row is hidden, and again after Publish again.
    clearPublicListingCaches('staff_listing_unpublished');
    invalidatePublicInventoryMetricsCache('staff_listing_unpublished');
    logStaffActivityInBackground(req, 'staff_listing_unpublished', {
      targetType: 'property',
      targetId: req.params.id,
      metadata: { from_status: row.status, reason }
    });
    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    logger.error('Staff unpublish failed', { message: error.message });
    return next(error);
  }
});

router.post('/properties/:id/republish', async (req, res, next) => {
  try {
    const existing = await db.query(
      `SELECT id, status, title, moderation_reason, moderation_stage, extra_fields, inquiry_reference
       FROM properties WHERE id = $1 LIMIT 1`,
      [req.params.id]
    );
    if (!existing.rows.length) return res.status(404).json({ ok: false, error: 'Property not found' });
    const row = existing.rows[0];
    const extra = safeJsonObject(row.extra_fields, {});
    const restore = String(extra.unpublished_from_status || '').toLowerCase();
    if (String(row.status || '').toLowerCase() !== 'hidden' || !STAFF_UNPUBLISH_LIVE_STATUSES.has(restore)) {
      return res.status(409).json({ ok: false, error: 'Only a listing unpublished from the editor can be published again.' });
    }
    const actor = actorId(req);
    const note = cleanText(req.body?.reason || req.body?.notes) || 'Published again from the moderation editor';
    // Restore the public status and the moderation note unpublish overwrote.
    // Status alone is what the public query checks (approved/live/published).
    // The previous note is restored so the editor does not keep the unpublish
    // reason as the listing's status note. Audit keys that are not part of
    // the public predicate are removed so the row matches its pre-unpublish
    // public state, plus a republish note.
    const updated = await db.query(
      `UPDATE properties
          SET status = $2,
              moderation_reason = CASE
                WHEN COALESCE(extra_fields, '{}'::jsonb) ? 'unpublished_previous_moderation_reason'
                  THEN NULLIF(extra_fields->>'unpublished_previous_moderation_reason', '')
                ELSE moderation_reason
              END,
              moderation_stage = CASE
                WHEN NULLIF(extra_fields->>'unpublished_previous_moderation_stage', '') IS NOT NULL
                  THEN extra_fields->>'unpublished_previous_moderation_stage'
                ELSE moderation_stage
              END,
              reviewed_by = COALESCE($3::uuid, reviewed_by),
              extra_fields = (
                COALESCE(extra_fields, '{}'::jsonb)
                  - 'unpublished_from_status'
                  - 'unpublished_reason'
                  - 'unpublished_at'
                  - 'unpublished_by'
                  - 'unpublished_previous_moderation_reason'
                  - 'unpublished_previous_moderation_stage'
              ) || jsonb_build_object(
                'republished_at', to_jsonb(NOW()),
                'republished_by', $3::text,
                'republished_note', $4::text
              ),
              updated_at = NOW()
        WHERE id = $1
          AND lower(status) = 'hidden'
        RETURNING id::text AS id, title, status, moderation_reason, moderation_stage,
                  extra_fields, inquiry_reference`,
      [req.params.id, restore, actor, note]
    );
    if (!updated.rows.length) {
      return res.status(409).json({ ok: false, error: 'This listing changed before it could be published again.' });
    }
    await db.query(
      `INSERT INTO property_moderation_events (
         property_id, actor_id, action, status_from, status_to, reason
       ) VALUES ($1,$2,'staff_listing_republished','hidden',$3,$4)`,
      [req.params.id, actor, restore, note]
    );
    clearStaffFastDashboardCache();
    // Listing 9BBB26 (1691d2bd-ffed-4e16-a9f5-2f9666dba642) was approved again
    // in the editor while /property/:id kept the cached 404. The cache key is
    // the property id, so a query-string cache-buster does not drop it, and
    // a stale hit keeps serving "Property not found" until a later refresh.
    clearPublicListingCaches('staff_listing_republished');
    invalidatePublicInventoryMetricsCache('staff_listing_republished');
    logStaffActivityInBackground(req, 'staff_listing_republished', {
      targetType: 'property',
      targetId: req.params.id,
      metadata: { to_status: restore, from_status: 'hidden' }
    });
    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    logger.error('Staff republish failed', { message: error.message });
    return next(error);
  }
});

router.post('/properties/:id/return-to-review', async (req, res, next) => {
  try {
    const reason = cleanText(req.body?.reason || req.body?.notes);
    const existing = await db.query(
      `SELECT id, status, title FROM properties WHERE id = $1 LIMIT 1`,
      [req.params.id]
    );
    if (!existing.rows.length) {
      return res.status(404).json({ ok: false, error: 'Property not found' });
    }
    const row = existing.rows[0];
    const currentStatus = String(row.status || '').toLowerCase();
    // A listing we turned down comes back when it is fixed (29 Dec 2026).
    if (STAFF_REMOVED_STATUSES.includes(currentStatus) && !['rejected', 'declined'].includes(currentStatus)) {
      return res.status(409).json({
        ok: false,
        error: `This listing is ${currentStatus} and cannot be returned to review.`
      });
    }
    if (PENDING_REVIEW_STATUSES.includes(currentStatus)) {
      return res.json({ ok: true, data: { id: row.id, status: currentStatus, already_in_review: true } });
    }

    const updated = await db.query(
      `UPDATE properties
          SET status = 'pending',
              moderation_stage = 'in_review',
              moderation_reason = COALESCE($2::text, moderation_reason),
              reviewed_by = COALESCE($3::uuid, reviewed_by),
              updated_at = NOW()
        WHERE id = $1
        RETURNING id::text AS id, title, status, moderation_stage`,
      [req.params.id, reason || null, actorId(req)]
    );

    await db.query(
      `INSERT INTO property_moderation_events (
         property_id, actor_id, action, status_from, status_to, reason
       ) VALUES ($1,$2,$3,$4,$5,$6)`,
      [req.params.id, actorId(req), 'staff_returned_to_review', row.status || null, 'pending', reason || null]
    ).catch(() => {});

    clearStaffFastDashboardCache();
    invalidatePublicInventoryMetricsCache('staff_return_to_review');
    logStaffActivityInBackground(req, 'staff_return_to_review', {
      targetType: 'property',
      targetId: req.params.id,
      metadata: { from_status: row.status || null, reason: reason || null }
    });

    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    logger.error('Staff return to review failed', { message: error.message });
    return next(error);
  }
});

router.post('/source-intake/exact-social/import', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    const inputPosts = Array.isArray(req.body?.posts) ? req.body.posts : (Array.isArray(req.body) ? req.body : []);
    const inputUrls = Array.isArray(req.body?.urls) ? req.body.urls : [];
    const rawText = cleanText(req.body?.raw_text || req.body?.rawText || req.body?.text || '');
    const dryRun = req.body?.dry_run !== false && req.body?.dryRun !== false;
    const asyncJob = !dryRun && (
      req.body?.async_job === true
      || req.body?.asyncJob === true
      || req.body?.background === true
    );
    const exactInputCount = countExactSocialInputs({ posts: inputPosts, urls: inputUrls, rawText });
    if (!exactInputCount) {
      return res.status(400).json({
        ok: false,
        error: 'Paste at least one exact social post/video URL before importing.'
      });
    }
    if (exactInputCount > STAFF_EXACT_SOCIAL_IMPORT_LIMIT) {
      return res.status(400).json({
        ok: false,
        error: `Staff exact social import is capped at ${STAFF_EXACT_SOCIAL_IMPORT_LIMIT} posts per batch.`
      });
    }
    const tiktokOembedOnlyBatch = staffTikTokOembedOnlyBatch({ posts: inputPosts, urls: inputUrls, rawText });
    const fetchOembed = tiktokOembedOnlyBatch || (req.body?.fetch_oembed !== false && req.body?.fetchOembed !== false);
    const fetchPublicMetadata = tiktokOembedOnlyBatch
      ? (req.body?.fetch_public_metadata === true || req.body?.fetchPublicMetadata === true)
      : (req.body?.fetch_public_metadata !== false && req.body?.fetchPublicMetadata !== false);
    const importPayload = {
      db,
      posts: inputPosts.slice(0, STAFF_EXACT_SOCIAL_IMPORT_LIMIT),
      urls: inputUrls.slice(0, STAFF_EXACT_SOCIAL_IMPORT_LIMIT),
      rawText,
      dryRun,
      fetchOembed,
      fetchPublicMetadata,
      skipImageHashLookup: dryRun || req.body?.prepared_from_preview === true || req.body?.preparedFromPreview === true
    };
    const runImport = async () => {
      const result = await importExactSocialSourcePosts(importPayload);
      if (!dryRun) {
        await recordHarvestImportResult(db, result, { eventType: 'exact_social_import' }).catch((error) => {
          logger.warn('Harvest import event logging failed', { message: error.message });
        });
      }
      const responseData = {
        ...result,
        exact_input_count: exactInputCount,
        metadata_skipped_for_large_batch: !fetchOembed && !fetchPublicMetadata,
        metadata_tiktok_oembed_enabled: tiktokOembedOnlyBatch && fetchOembed,
        metadata_mode: tiktokOembedOnlyBatch && fetchOembed
          ? 'tiktok_oembed_caption_author'
          : (!fetchOembed && !fetchPublicMetadata ? 'metadata_skipped_for_large_batch' : 'standard_metadata')
      };
      if (!dryRun) clearStaffFastDashboardCache();
      await logStaffActivity(req, dryRun ? 'staff_social_import_previewed' : 'staff_social_import_queued', {
        targetType: 'source_intake',
        metadata: {
          batch_id: SOCIAL_PLATFORM_POST_DISCOVERY_BATCH_ID,
          dry_run: dryRun,
          async_job: asyncJob,
          exact_input_count: exactInputCount,
          exact_social_url_count: result.exact_social_url_count || 0,
          metadata_fetch_count: result.metadata_fetch_count || 0,
          metadata_tiktok_oembed_enabled: tiktokOembedOnlyBatch && fetchOembed,
          metadata_mode: responseData.metadata_mode,
          created_properties: result.created_properties || 0,
          existing_properties: result.existing_properties || 0,
          review_queue_properties: result.review_queue_properties || 0,
          source_review_count: result.source_review_count || 0
        }
      });
      return responseData;
    };
    if (asyncJob) {
      const payloadKey = staffSourceIntakePayloadKey({ type: 'exact_social_import', ...importPayload });
      const activeJob = !dryRun ? findActiveStaffSourceIntakeJob(payloadKey) : null;
      if (activeJob) {
        return res.status(202).json({ ok: true, data: { ...publicStaffSourceIntakeJob(activeJob), reused_inflight_job: true } });
      }
      const job = createStaffSourceIntakeJob({
        type: 'exact_social_import',
        exactInputCount,
        dryRun,
        payloadKey
      });
      runStaffSourceIntakeJob(job.id, runImport);
      await logStaffActivity(req, 'staff_social_import_job_accepted', {
        targetType: 'source_intake',
        targetId: job.id,
        metadata: {
          batch_id: SOCIAL_PLATFORM_POST_DISCOVERY_BATCH_ID,
          dry_run: dryRun,
          exact_input_count: exactInputCount,
          metadata_fetch_enabled: fetchOembed || fetchPublicMetadata,
          metadata_tiktok_oembed_enabled: tiktokOembedOnlyBatch && fetchOembed
        }
      });
      return res.status(202).json({ ok: true, data: publicStaffSourceIntakeJob(job) });
    }
    return res.json({ ok: true, data: await runImport() });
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

router.get('/source-intake/jobs/:jobId', async (req, res) => {
  pruneStaffSourceIntakeJobs();
  const job = staffSourceIntakeJobs.get(cleanText(req.params.jobId));
  if (!job) {
    return res.status(404).json({ ok: false, error: 'Source intake job not found or already expired.' });
  }
  return res.json({ ok: true, data: publicStaffSourceIntakeJob(job) });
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

router.get('/source-intake/discover-helper', (req, res) => {
  const platform = cleanText(req.query.platform || 'tiktok').toLowerCase();
  const hashtag = cleanText(req.query.hashtag || req.query.q || '').replace(/^#/, '').replace(/[^\p{L}\p{N}_-]+/gu, '');
  if (platform !== 'tiktok') {
    return res.status(400).json({ ok: false, error: 'The assisted discover helper currently supports TikTok only.' });
  }
  if (!hashtag) return res.status(400).json({ ok: false, error: 'Enter a TikTok hashtag.' });
  return res.json({
    ok: true,
    data: {
      platform: 'tiktok',
      hashtag,
      discover_url: `https://www.tiktok.com/discover/${encodeURIComponent(hashtag)}`,
      mode: 'assisted_logged_out_capture',
      instructions: 'Open the public Discover page, copy exact /@handle/video/id links from visible listing cards, then paste those links into the exact social import panel. The server does not scrape the page.',
    },
  });
});

router.get('/source-intake/coverage/runs', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    const runs = await listSourceCoverageRuns(db, {
      limit: req.query.limit,
      platform: req.query.platform,
    });
    return res.json({ ok: true, data: { marker: SOURCE_COVERAGE_MARKER, runs } });
  } catch (error) {
    if (error?.code === '42P01') {
      return res.status(503).json({ ok: false, error: 'Apply migration 124_source_coverage_manifest.sql before starting exhaustive coverage.' });
    }
    return next(error);
  }
});

router.post('/source-intake/coverage/runs', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    const platforms = req.body?.platforms || req.body?.platform || ['tiktok', 'youtube'];
    const run = await createSourceCoverageRun({
      db,
      platforms,
      lookbackDays: req.body?.lookback_days || req.body?.lookbackDays || 30,
      sectionSize: req.body?.section_size || req.body?.sectionSize || 500,
      createdBy: actorId(req),
      reuseActive: req.body?.reuse_active !== false && req.body?.reuseActive !== false,
    });
    await logStaffActivity(req, run.reused_existing_run ? 'source_coverage_run_reused' : 'source_coverage_run_created', {
      targetType: 'source_coverage',
      targetId: run.id,
      metadata: {
        marker: SOURCE_COVERAGE_MARKER,
        platform_scope: run.platform_scope,
        source_record_count: run.source_record_count,
        canonical_source_count: run.canonical_source_count,
        review_only: true,
        auto_publish: false,
      },
    });
    return res.status(run.reused_existing_run ? 200 : 201).json({ ok: true, data: run });
  } catch (error) {
    if (error?.code === '42P01') {
      return res.status(503).json({ ok: false, error: 'Apply migration 124_source_coverage_manifest.sql before starting exhaustive coverage.' });
    }
    return next(error);
  }
});

router.get('/source-intake/coverage/runs/:runId', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, data: await getSourceCoverageRun(db, req.params.runId) });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    if (error?.code === '42P01') return res.status(503).json({ ok: false, error: 'Source coverage storage is not migrated.' });
    return next(error);
  }
});

router.post('/source-intake/coverage/runs/:runId/claim', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    const platform = cleanText(req.body?.platform || 'tiktok').toLowerCase();
    const items = await claimSourceCoverageBatch(db, req.params.runId, {
      platform,
      batchSize: req.body?.batch_size || req.body?.batchSize || 10,
      leaseMinutes: req.body?.lease_minutes || req.body?.leaseMinutes || 30,
    });
    const publicItems = items.map((item) => ({
      id: item.id,
      run_id: item.run_id,
      source_key: item.source_key,
      source_name: item.source_name,
      platform: item.platform,
      source_type: item.source_type,
      source_url: item.source_url,
      source_offset: item.source_offset,
      sequence_number: item.sequence_number,
      section_number: item.section_number,
      status: item.status,
      attempts: item.attempts,
      lease_expires_at: item.lease_expires_at,
    }));
    await logStaffActivity(req, 'source_coverage_batch_claimed', {
      targetType: 'source_coverage',
      targetId: req.params.runId,
      metadata: { marker: SOURCE_COVERAGE_MARKER, platform, claimed_count: publicItems.length },
    });
    return res.json({ ok: true, data: { marker: SOURCE_COVERAGE_MARKER, items: publicItems } });
  } catch (error) {
    if (error?.code === '42P01') return res.status(503).json({ ok: false, error: 'Source coverage storage is not migrated.' });
    return next(error);
  }
});

router.post('/source-intake/coverage/items/:itemId/complete', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    const item = await getSourceCoverageItem(db, req.params.itemId);
    if (item.platform !== 'tiktok') {
      return res.status(400).json({ ok: false, error: 'The assisted completion endpoint accepts TikTok coverage items only.' });
    }
    if (['completed', 'checked_empty', 'duplicate_source'].includes(item.status)) {
      // A repeated click (or a retry after a lost response) must not look like a failure.
      const run = await getSourceCoverageRun(db, item.run_id).catch(() => null);
      return res.json({ ok: true, data: { marker: SOURCE_COVERAGE_MARKER, already_recorded: true, item: { id: item.id, status: item.status }, run } });
    }
    if (!['processing', 'retry'].includes(item.status)) {
      return res.status(409).json({ ok: false, error: `This coverage item is ${item.status}; claim it before completing it.` });
    }
    const rawText = cleanText(req.body?.raw_text || req.body?.rawText || '');
    const inputUrls = Array.isArray(req.body?.urls) ? req.body.urls : [];
    const exactUrls = extractTikTokVideoUrls([...inputUrls, rawText].join('\n')).slice(0, 10);
    let importResult = null;
    if (exactUrls.length) {
      importResult = await importExactSocialSourcePosts({
        db,
        urls: exactUrls,
        rawText,
        dryRun: false,
        fetchOembed: true,
        fetchPublicMetadata: false,
        skipImageHashLookup: true,
      });
      if (Number(importResult.created_auto_live_properties || 0) !== 0) {
        const unsafe = new Error('Review-only safety check failed: an exhaustive coverage import reported automatic publication.');
        unsafe.status = 503;
        throw unsafe;
      }
      await recordHarvestImportResult(db, importResult, { eventType: 'source_coverage_tiktok' }).catch((error) => {
        logger.warn('Source coverage harvest event logging failed', { message: error.message });
      });
    }
    const outcome = exactUrls.length ? 'completed' : cleanText(req.body?.outcome || 'checked_empty');
    const completed = await completeSourceCoverageItem(db, req.params.itemId, {
      outcome,
      exactUrlCount: exactUrls.length,
      discoveredCount: exactUrls.length,
      reviewQueuedCount: Number(importResult?.review_queue_properties || 0),
      duplicateCount: Number(importResult?.existing_properties || 0),
      excludedCount: Number(importResult?.source_review_count || 0),
      failureReason: cleanText(req.body?.failure_reason || req.body?.failureReason || ''),
      error: cleanText(req.body?.error || ''),
      retryAfterMinutes: req.body?.retry_after_minutes || req.body?.retryAfterMinutes || 60,
      result: {
        marker: SOURCE_COVERAGE_MARKER,
        exact_urls: exactUrls,
        import_summary: importResult ? {
          created_properties: Number(importResult.created_properties || 0),
          existing_properties: Number(importResult.existing_properties || 0),
          review_queue_properties: Number(importResult.review_queue_properties || 0),
          source_review_count: Number(importResult.source_review_count || 0),
          created_auto_live_properties: Number(importResult.created_auto_live_properties || 0),
          existing_auto_live_properties: Number(importResult.existing_auto_live_properties || 0),
          auto_live_properties: Number(importResult.auto_live_properties || 0),
        } : { auto_live_properties: 0 },
      },
    });
    await logStaffActivity(req, 'source_coverage_item_completed', {
      targetType: 'source_coverage_item',
      targetId: req.params.itemId,
      metadata: {
        marker: SOURCE_COVERAGE_MARKER,
        outcome: completed.item.status,
        exact_url_count: exactUrls.length,
        review_queue_properties: Number(importResult?.review_queue_properties || 0),
        auto_live_properties: 0,
      },
    });
    clearStaffFastDashboardCache();
    return res.json({ ok: true, data: completed });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    if (error?.code === '42P01') return res.status(503).json({ ok: false, error: 'Source coverage storage is not migrated.' });
    return next(error);
  }
});

router.post('/harvest/youtube/subscriptions', async (req, res, next) => {
  try {
    if (!harvestAutomationEnabled()) {
      return res.status(503).json({ ok: false, error: 'Harvest automation is disabled pending Dave verification.' });
    }
    const channelId = cleanText(req.body?.channel_id || req.body?.channelId);
    if (!channelId) return res.status(400).json({ ok: false, error: 'channel_id is required' });
    const data = await requestYouTubeWebSubSubscription(db, channelId);
    return res.status(data.ok ? 202 : 400).json({ ok: data.ok, data, error: data.ok ? undefined : data.reason });
  } catch (error) {
    return next(error);
  }
});

router.post('/harvest/youtube/subscriptions/renew', async (_req, res, next) => {
  try {
    if (!harvestAutomationEnabled()) {
      return res.status(503).json({ ok: false, error: 'Harvest automation is disabled pending Dave verification.' });
    }
    const due = await db.query(
      `SELECT external_channel_id
       FROM property_harvest_channels
       WHERE platform = 'youtube'
         AND external_channel_id IS NOT NULL
         AND (lease_expires_at IS NULL OR lease_expires_at < NOW() + INTERVAL '2 days')
       ORDER BY lease_expires_at NULLS FIRST
       LIMIT 25`
    );
    const reports = [];
    for (const row of due.rows) reports.push(await requestYouTubeWebSubSubscription(db, row.external_channel_id));
    return res.status(202).json({ ok: true, data: { requested: reports.length, reports } });
  } catch (error) {
    return next(error);
  }
});

router.get('/harvest/uganda-rotation', async (_req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, data: await getUgandaSourceRotationStatus(db) });
  } catch (error) {
    if (error?.code === '42P01') return res.status(503).json({ ok: false, error: 'Apply migration 199_uganda_source_rotation.sql first.' });
    return next(error);
  }
});

router.post('/harvest/uganda-rotation/run', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    const run = await runUgandaSourceRotation(db, { trigger: 'staff' });
    await logStaffActivity(req, 'uganda_source_rotation_run', {
      targetType: 'harvest',
      targetId: run.day,
      metadata: { marker: run.marker, items_queued: run.items_queued, youtube_units: run.youtube_units, paused: run.paused, reason: run.reason, sources: run.sources.length },
    });
    clearStaffFastDashboardCache();
    return res.json({ ok: true, data: { run, status: await getUgandaSourceRotationStatus(db) } });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
    if (error?.code === '42P01') return res.status(503).json({ ok: false, error: 'Apply migration 199_uganda_source_rotation.sql first.' });
    return next(error);
  }
});

router.post('/harvest/uganda-rotation/settings', async (req, res, next) => {
  try {
    const body = req.body || {};
    const input = {};
    for (const key of ['daily_cap', 'pending_pause_threshold', 'youtube_daily_unit_budget', 'min_reharvest_hours', 'sources_per_run']) {
      if (body[key] !== undefined) input[key] = body[key];
    }
    if (body.timer_enabled !== undefined) input.timer_enabled = body.timer_enabled === true;
    const settings = await updateUgandaSourceRotationSettings(db, input);
    await logStaffActivity(req, 'uganda_source_rotation_settings', { targetType: 'harvest', targetId: 'uganda_rotation', metadata: settings });
    return res.json({ ok: true, data: await getUgandaSourceRotationStatus(db) });
  } catch (error) {
    if (error?.code === '42P01') return res.status(503).json({ ok: false, error: 'Apply migration 199_uganda_source_rotation.sql first.' });
    return next(error);
  }
});

router.get('/harvest/creators/next', async (req, res, next) => {
  try {
    return res.json({ ok: true, data: await loadNextHarvestCreator(db, { platform: req.query.platform }) });
  } catch (error) {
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

router.get('/harvest/next-creator', async (req, res, next) => {
  try {
    return res.json({ ok: true, data: await loadNextHarvestCreator(db, { platform: req.query.platform }) });
  } catch (error) {
    return next(error);
  }
});

router.post('/harvest/creators/:sourceKey/checked', async (req, res, next) => {
  try {
    const creator = await markHarvestCreatorChecked(db, {
      platform: req.body?.platform,
      sourceKey: req.params.sourceKey,
    });
    if (!creator) return res.status(404).json({ ok: false, error: 'Tracked creator not found' });
    return res.json({ ok: true, data: creator });
  } catch (error) {
    return next(error);
  }
});

router.post('/source-intake/social-sweep', async (req, res, next) => {
  try {
    const platform = cleanText(req.body?.platform || 'all').toLowerCase() || 'all';
    const focus = cleanText(req.body?.focus || req.body?.sweep_focus || req.body?.sweepFocus || '');
    const dryRun = req.body?.dry_run !== false && req.body?.dryRun !== false;
    const asyncJob = !dryRun && req.body?.async_job !== false && req.body?.asyncJob !== false && req.body?.background !== false;
    const maxSources = Math.min(
      STAFF_SOCIAL_SWEEP_SOURCE_LIMIT,
      Math.max(1, parseInt(req.body?.max_sources || req.body?.maxSources || (dryRun ? 12 : 50), 10) || (dryRun ? 12 : 50))
    );
    const youtubeJobMode = cleanText(req.body?.youtube_job_mode || req.body?.youtubeJobMode || 'channel_uploads') || 'channel_uploads';
    const sweepPayload = {
      db,
      platform,
      focus,
      dryRun,
      maxSources,
      sourceOffset: Math.max(0, parseInt(req.body?.source_offset || req.body?.sourceOffset || 0, 10) || 0),
      maxResultsPerSource: Math.min(
        STAFF_SOCIAL_SWEEP_RESULT_LIMIT,
        Math.max(1, parseInt(req.body?.max_results || req.body?.maxResults || (dryRun ? 10 : 25), 10) || (dryRun ? 10 : 25))
      ),
      maxPagesPerSource: Math.min(
        STAFF_SOCIAL_SWEEP_PAGE_LIMIT,
        Math.max(1, parseInt(req.body?.max_pages || req.body?.maxPages || (dryRun ? 1 : 2), 10) || (dryRun ? 1 : 2))
      ),
      searchMode: cleanText(req.body?.x_search_mode || req.body?.xSearchMode || 'all'),
      lookbackDays: Math.max(0, parseInt(req.body?.lookback_days || req.body?.lookbackDays || 0, 10) || 0),
      publishedAfter: cleanText(req.body?.published_after || req.body?.publishedAfter || socialSweepPublishedAfter()),
      youtubeJobMode,
      timeBudgetMs: STAFF_SOCIAL_SWEEP_TIME_BUDGET_MS
    };
    const runSweep = async () => {
      const result = await runSocialPlatformPostSweep(sweepPayload);
      const responseData = {
        ...result,
        requested_source_count: maxSources,
      };
      if (!dryRun) clearStaffFastDashboardCache();
      await logStaffActivity(req, dryRun ? 'staff_social_sweep_previewed' : 'staff_social_sweep_run', {
        targetType: 'source_intake',
        metadata: {
          batch_id: SOCIAL_PLATFORM_POST_DISCOVERY_BATCH_ID,
          platform,
          focus,
          youtube_job_mode: youtubeJobMode,
          dry_run: dryRun,
          async_job: asyncJob,
          max_sources: maxSources,
          max_results_per_source: sweepPayload.maxResultsPerSource,
          max_pages_per_source: sweepPayload.maxPagesPerSource,
          time_budget_ms: sweepPayload.timeBudgetMs,
          source_offset: sweepPayload.sourceOffset,
          discovered_posts_count: result.discovered_posts_count || 0,
          created_properties: result.import_result?.created_properties || 0,
          auto_live_properties: result.import_result?.auto_live_properties || 0,
          existing_properties: result.import_result?.existing_properties || 0,
          elapsed_ms: result.performance?.elapsed_ms || 0,
          partial_results: result.partial_results === true || result.performance?.partial_results === true,
          time_budget_exhausted: result.time_budget_exhausted === true || result.performance?.time_budget_exhausted === true
        }
      });
      return responseData;
    };
    if (asyncJob) {
      const activeSweep = activeStaffSourceIntakeJob('social_sweep');
      if (activeSweep) {
        activeSweep.message = 'A social sweep is already queued or running. Poll this job before launching another sweep.';
        logStaffActivityInBackground(req, 'staff_social_sweep_job_reused', {
          targetType: 'source_intake',
          targetId: activeSweep.id,
          metadata: {
            batch_id: SOCIAL_PLATFORM_POST_DISCOVERY_BATCH_ID,
            platform,
            focus,
            youtube_job_mode: youtubeJobMode,
            max_sources: maxSources,
            reason: 'social_sweep_already_running'
          }
        });
        return res.status(202).json({
          ok: true,
          data: {
            ...publicStaffSourceIntakeJob(activeSweep),
            already_running: true,
            reused_existing_job: true,
          }
        });
      }
      const job = createStaffSourceIntakeJob({
        type: 'social_sweep',
        requestedSourceCount: maxSources,
        dryRun
      });
      runStaffSourceIntakeJob(job.id, runSweep);
      logStaffActivityInBackground(req, 'staff_social_sweep_job_accepted', {
        targetType: 'source_intake',
        targetId: job.id,
        metadata: {
          batch_id: SOCIAL_PLATFORM_POST_DISCOVERY_BATCH_ID,
          platform,
          focus,
          youtube_job_mode: youtubeJobMode,
          max_sources: maxSources,
          max_results_per_source: sweepPayload.maxResultsPerSource,
          max_pages_per_source: sweepPayload.maxPagesPerSource,
          time_budget_ms: sweepPayload.timeBudgetMs,
          source_offset: sweepPayload.sourceOffset,
        }
      });
      return res.status(202).json({ ok: true, data: publicStaffSourceIntakeJob(job) });
    }
    return res.json({ ok: true, data: await runSweep() });
  } catch (error) {
    return next(error);
  }
});

router.patch('/leads/:id', async (req, res, next) => {
  try {
    const leadId = req.params.id;
    if (Object.prototype.hasOwnProperty.call(req.body, 'lead_status')) {
      const normalized = normalizeLeadStatus(req.body.lead_status, null);
      if (!normalized) return res.status(400).json({ ok: false, error: `lead_status must be one of: ${LEAD_STATUSES.join(', ')}` });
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
    ['lead_status', 'lifecycle_stage', 'priority', 'sla_status', 'outcome', 'lost_reason'].forEach((field) => {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) add(field, cleanText(req.body[field]) || null);
    });
    if (Object.prototype.hasOwnProperty.call(req.body, 'assigned_to_me')) {
      add('assigned_to_user_id', req.body.assigned_to_me === false ? null : actorId(req));
    } else if (Object.prototype.hasOwnProperty.call(req.body, 'assigned_to_user_id')) {
      const requestedAssignee = cleanText(req.body.assigned_to_user_id) || null;
      if (requestedAssignee && requestedAssignee !== actorId(req)) {
        return res.status(403).json({ ok: false, error: 'Moderators can only assign a lead to themselves from this dashboard' });
      }
      add('assigned_to_user_id', requestedAssignee);
    }
    if (Object.prototype.hasOwnProperty.call(req.body, 'next_follow_up_at')) add('next_follow_up_at', cleanText(req.body.next_follow_up_at) || null, '::timestamptz');
    if (Object.prototype.hasOwnProperty.call(req.body, 'last_contacted_at')) add('last_contacted_at', cleanText(req.body.last_contacted_at) || null, '::timestamptz');
    if (!updates.length) return res.status(400).json({ ok: false, error: 'No lead updates provided' });
    if (req.body.lead_status) {
      updates.push(CLOSED_LEAD_STATUSES.includes(req.body.lead_status) ? 'closed_at = COALESCE(closed_at, NOW())' : 'closed_at = NULL');
    }

    values.push(leadId);
    const updated = await db.query(
      `UPDATE leads SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${values.length} RETURNING *`,
      values
    );
    await addLeadActivity(db, {
      leadId,
      actorUserId: actorId(req),
      actorType: 'moderator',
      activityType: 'staff_lead_update',
      oldStatus: previous.rows[0].lead_status,
      newStatus: updated.rows[0].lead_status,
      message: cleanText(req.body.note) || 'Lead updated by staff',
      metadata: { changed_fields: updates.map((item) => item.split(' = ')[0]) }
    });
    await logStaffActivity(req, 'staff_lead_updated', { targetType: 'lead', targetId: leadId, metadata: { changed_fields: updates.map((item) => item.split(' = ')[0]) } });
    return res.json({ ok: true, data: updated.rows[0] });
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
      actorUserId: actorId(req),
      actorType: 'moderator',
      activityType: cleanText(req.body.activity_type || req.body.activityType) || 'note',
      message: cleanText(req.body.message || req.body.note) || null,
      metadata: req.body.metadata && typeof req.body.metadata === 'object' ? req.body.metadata : {}
    });
    await logStaffActivity(req, 'staff_lead_activity_added', { targetType: 'lead', targetId: leadId, metadata: { activity_id: activity?.id || null } });
    return res.status(201).json({ ok: true, data: activity });
  } catch (error) {
    return next(error);
  }
});

router.patch('/advertising/inquiries/:id', async (req, res, next) => {
  try {
    const inquiryId = req.params.id;
    const allowedStatuses = ['new', 'contacted', 'proposal_sent', 'won', 'lost', 'archived'];
    const status = req.body.status ? cleanText(req.body.status).toLowerCase() : undefined;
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
    if (Object.prototype.hasOwnProperty.call(req.body, 'internal_notes')) add('internal_notes', cleanText(req.body.internal_notes) || null);
    if (Object.prototype.hasOwnProperty.call(req.body, 'estimated_value_ugx')) add('estimated_value_ugx', Math.max(0, parseInt(req.body.estimated_value_ugx, 10) || 0));
    if (Object.prototype.hasOwnProperty.call(req.body, 'assigned_to_me')) add('assigned_to_user_id', req.body.assigned_to_me === false ? null : actorId(req));
    if (!updates.length) return res.status(400).json({ ok: false, error: 'No updates provided' });

    values.push(inquiryId);
    const updated = await db.query(
      `UPDATE advertising_inquiries
       SET ${updates.join(', ')}, last_staff_action_at = NOW(), updated_at = NOW()
       WHERE id = $${values.length}
       RETURNING *`,
      values
    );
    if (!updated.rows.length) return res.status(404).json({ ok: false, error: 'Advertising inquiry not found' });
    await logStaffActivity(req, 'staff_advertising_inquiry_updated', { targetType: 'advertising_inquiry', targetId: inquiryId, metadata: { status: updated.rows[0].status } });
    return res.json({ ok: true, data: updated.rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.post('/assistant/query', async (req, res, next) => {
  try {
    const question = cleanText(req.body.question || req.body.prompt);
    if (!question) return res.status(400).json({ ok: false, error: 'question is required' });

    if (wantsContactExport(question)) {
      const { rows: contacts, filter } = await collectStaffContactRows(question);
      const csv = contactsCsv(contacts);
      const answer = contacts.length
        ? [
          `Found ${contacts.length} staff-accessible contact${contacts.length === 1 ? '' : 's'}${filter.area || filter.district ? ` matching ${filter.area || filter.district}` : ''}.`,
          `Sources include live listing owners, CRM leads, WhatsApp conversations, mortgage/bank enquiries, property leads, and advertising inquiries where contact details exist.`,
          `Showing the first ${contacts.length}; use Copy CSV to download/share the working list.`
        ].join(' ')
        : 'No matching staff-accessible contact rows were found. Try a wider location, ask for all open leads, or check whether the record has a phone/email saved.';
      await logStaffActivity(req, 'staff_ai_contact_lookup', {
        targetType: 'staff_ai',
        metadata: {
          question,
          area: filter.area || null,
          district: filter.district || null,
          returned_contacts: contacts.length
        }
      });
      return res.json({
        ok: true,
        data: {
          answer,
          model: 'staff_contact_export_v1',
          provider: getProviderMeta(),
          contacts,
          csv,
          csv_filename: `makaug-staff-contacts-${new Date().toISOString().slice(0, 10)}.csv`,
          contact_count: contacts.length,
          filter
        }
      });
    }

    const areaMatch = question.match(/\b(?:in|around|near|for)\s+([a-z][a-z\s-]{2,40})/i);
    const area = cleanText(areaMatch?.[1] || '').replace(/\b(properties|property|houses|land|rent|sale|area|district)\b/gi, '').trim();
    const assistantQuery = (label) => ({ timeoutMs: STAFF_DASHBOARD_PANEL_QUERY_TIMEOUT_MS, label });
    const [demandRows, listingRows, whatsappRows, sourceRows, adRows, bankRows] = await Promise.all([
      safeRows(
        `SELECT
           COALESCE(NULLIF(location, ''), metadata->>'preferred_area', 'Unknown') AS location,
           COUNT(*)::int AS lead_count,
           COUNT(*) FILTER (WHERE lead_status IN ('open','handed_over','contacted','qualified'))::int AS open_count,
           COUNT(*) FILTER (WHERE priority IN ('high','urgent') OR lead_score >= 50)::int AS hot_count,
           COALESCE(AVG(budget), 0)::bigint AS avg_budget
         FROM leads
         WHERE ($1::text = '' OR location ILIKE $2 OR metadata->>'preferred_area' ILIKE $2 OR message ILIKE $2)
         GROUP BY 1
         ORDER BY lead_count DESC, location ASC
         LIMIT 10`,
        [area, `%${area}%`],
        assistantQuery('staff_assistant_demand')
      ),
      safeRows(
        `SELECT
           COALESCE(NULLIF(area, ''), NULLIF(district, ''), 'Unknown') AS location,
           COUNT(*) FILTER (WHERE ${publicCustomerVisiblePropertyWhere('p')})::int AS live_listings,
           COUNT(*) FILTER (WHERE ${activePendingReviewWhere('p')})::int AS pending_review,
           COUNT(*) FILTER (WHERE COALESCE(lister_phone, '') <> '')::int AS listings_with_phone
         FROM properties p
         WHERE (
           ($1::text <> '' AND (p.area ILIKE $2 OR p.district ILIKE $2 OR p.address ILIKE $2))
           OR ($1::text = '' AND p.created_at >= NOW() - INTERVAL '180 days')
         )
         GROUP BY 1
         ORDER BY live_listings DESC, pending_review DESC, location ASC
         LIMIT 10`,
        [area, `%${area}%`],
        assistantQuery('staff_assistant_listings')
      ),
      safeRows(
        `SELECT category, status, COUNT(*)::int AS count
         FROM whatsapp_conversation_state
         WHERE ($1::text = '' OR last_summary ILIKE $2 OR category ILIKE $2 OR metadata->>'location' ILIKE $2)
         GROUP BY category, status
         ORDER BY count DESC
         LIMIT 10`,
        [area, `%${area}%`],
        assistantQuery('staff_assistant_whatsapp')
      ),
      safeRows(
        `SELECT platform, status, COUNT(*)::int AS count
         FROM property_source_registry
         WHERE ($1::text = '' OR source_name ILIKE $2 OR source_url ILIKE $2 OR array_to_string(districts, ', ') ILIKE $2)
         GROUP BY platform, status
         ORDER BY count DESC
         LIMIT 10`,
        [area, `%${area}%`],
        assistantQuery('staff_assistant_sources')
      ),
      safeRows(
        `SELECT status, COUNT(*)::int AS count, COALESCE(SUM(estimated_value_ugx), 0)::bigint AS pipeline_ugx
         FROM advertising_inquiries
         WHERE ($1::text = '' OR target_locations::text ILIKE $2 OR business_name ILIKE $2 OR message ILIKE $2)
         GROUP BY status
         ORDER BY count DESC
         LIMIT 10`,
        [area, `%${area}%`],
        assistantQuery('staff_assistant_advertising')
      ),
      safeRows(
        `SELECT COALESCE(payload->>'preferred_area', payload->>'location', 'Unknown') AS location,
                COUNT(*)::int AS mortgage_count,
                COUNT(*) FILTER (WHERE user_phone IS NOT NULL AND user_phone <> '')::int AS with_phone
         FROM mortgage_enquiries
         WHERE ($1::text = '' OR payload->>'preferred_area' ILIKE $2 OR payload->>'location' ILIKE $2 OR property_purpose ILIKE $2)
         GROUP BY 1
         ORDER BY mortgage_count DESC
         LIMIT 10`,
        [area, `%${area}%`],
        assistantQuery('staff_assistant_mortgage')
      )
    ]);
    const context = {
      question,
      area: area || null,
      demand: demandRows,
      listings: listingRows,
      whatsapp: whatsappRows,
      sources: sourceRows,
      advertising: adRows,
      bank_mortgage: bankRows,
      metric_definitions: staffMetricDefinitions()
    };
    let answer = [
      area ? `For ${area}, I found these staff-safe signals:` : 'Here are the staff-safe makaug signals I can share:',
      `Leads: ${demandRows.reduce((total, row) => total + safeNumber(row, 'lead_count'), 0)} captured in the matching demand sample.`,
      `Live listings: ${listingRows.reduce((total, row) => total + safeNumber(row, 'live_listings'), 0)} in the matching listing sample.`,
      `Pending moderation: ${listingRows.reduce((total, row) => total + safeNumber(row, 'pending_review'), 0)}.`,
      `WhatsApp open/needs-human signals: ${whatsappRows.reduce((total, row) => total + safeNumber(row, 'count'), 0)}.`
    ].join(' ');
    let model = 'staff_safe_template';
    const client = getProviderClient();
    if (client) {
      model = getTaskModel('staff_assistant', 'gpt-4.1-mini');
      const completion = await client.chat.completions.create({
        model,
        temperature: 0.2,
        messages: [
          {
            role: 'system',
            content: 'You are the makaug staff data assistant. Answer from the provided JSON only. Be concise and action-oriented. Staff can use operational contact data only through the explicit contact export mode; do not invent phone numbers. Do not expose owner financials, secrets, admin API keys, passwords, discounts, refunds, or platform owner-only controls.'
          },
          { role: 'user', content: JSON.stringify(context) }
        ]
      });
      answer = cleanText(completion?.choices?.[0]?.message?.content || answer) || answer;
    }
    await logStaffActivity(req, 'staff_ai_question_answered', { targetType: 'staff_ai', metadata: { question, area: area || null, model } });
    return res.json({ ok: true, data: { answer, model, context, provider: getProviderMeta() } });
  } catch (error) {
    return next(error);
  }
});

router.get('/video-caption-conflicts', async (req, res, next) => {
  try {
    const { listVideoCaptionConflicts } = require('../services/videoCaptionOcrService');
    const data = await listVideoCaptionConflicts();
    return res.json({ ok: true, data });
  } catch (error) {
    return next(error);
  }
});

router._dashboardLane = { staffQuery, staffDashboardDbLane, STAFF_DASHBOARD_DB_CONCURRENCY };
module.exports = router;
// King → Agents → Manage → Edit reuses the staff live-edit save (routes/adminAgentManager.js).
module.exports.updateStaffEditableListing = updateStaffEditableListing;
module.exports._test = { staffPreviewDisplayLocation, approveStaffBulkFoundOnlineListing, staffBulkDuplicateMatch, buildApprovedDuplicateIndex, staffPossibleDuplicateOf, normalizeStaffListingPatch, staffEditorCopy, applyStaffCopyCleanupToPatch, applyStaffBulkRealPhotoGate, toIsoTimestampOrNull, isMissingPin, updateStaffEditableListing, persistStaffReviewSafeFields, loadStaffPropertyPreview, liveEditSnapshot, staffLocationWarnings, staffLocationSoftWarnings, staffWeakEvidenceDistricts, staffFastSourceSummary, stripRoadNamePhrases };
