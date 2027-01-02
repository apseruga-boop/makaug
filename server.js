require('dotenv').config();
require('./utils/sharpLimits').applySharpMemoryLimits();

const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const http = require('http');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { isAllowedCorsOrigin } = require('./utils/corsOrigin');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');

const logger = require('./config/logger');
const { logNotFound } = require('./utils/notFoundAccessLog');
const { resolvePublicPathAlias } = require('./services/publicPathAliases');
const {
  notFoundLanguageFromRequest,
  renderPublicNotFoundPage: renderBrandedNotFoundPage
} = require('./services/publicNotFoundPage');
const db = require('./config/database');
const { deployJitterMs, staggeredBootDelay } = require('./utils/schedulerStagger');
const healthRoutes = require('./routes/health');
const authRoutes = require('./routes/auth');
const propertiesRoutes = require('./routes/properties');
const agentsRoutes = require('./routes/agents');
const contactRoutes = require('./routes/contact');
const advertisingRoutes = require('./routes/advertising');
const monetizationRoutes = require('./routes/monetization');
const marketplaceRoutes = require('./routes/marketplace');
const valuationRoutes = require('./routes/valuation');
const tiktokDisplayRoutes = require('./routes/tiktok-display');
const socialVideoRoutes = require('./routes/socialVideo');
const analyticsRoutes = require('./routes/analytics');
const savedPropertiesRoutes = require('./routes/saved-properties');
const savesRoutes = require('./routes/saves');
const adminRoutes = require('./routes/admin');
const whatsappRoutes = require('./routes/whatsapp');
const mortgageRoutes = require('./routes/mortgage');
const aiRoutes = require('./routes/ai');
const aiCoreRoutes = require('./routes/ai-core');
const aiCeoRoutes = require('./routes/ai-ceo');
const adminAiAgentsRoutes = require('./routes/admin-agents');
const propertySeekerRoutes = require('./routes/property-seeker');
const studentRoutes = require('./routes/student');
const fieldAgentRoutes = require('./routes/field-agent');
const staffRoutes = require('./routes/staff');
const harvestRoutes = require('./routes/harvest');
const shortTermRoutes = require('./routes/short-term');
const {
  adminRouter: offPlanAdminRoutes,
  publicRouter: offPlanRoutes,
  staffRouter: offPlanStaffRoutes
} = require('./routes/off-plan');
const { notFound, errorHandler } = require('./middleware/errorHandler');
const { runMigrations } = require('./scripts/migrate');
const {
  isKnownPublicRoute,
  isProtectedPath,
  roleCanAccessProtectedPath,
  renderProtectedLoginShell,
  sanitizePublicHtml
} = require('./services/publicHtmlSanitizer');
const inlinePublicCoreStylesheets = require('./services/publicCoreStylesheets');
const inlinePublicFontFaces = require('./services/publicFontFaces');
const { startYouTubeSourceDripScheduler } = require('./services/youtubeSourceDripService');
const { startUgandaSourceRotationTimer } = require('./services/ugandaSourceRotationService');
const { startMarketplaceLifecycleScheduler } = require('./services/marketplaceLifecycleService');
const { startFeaturedRotationScheduler } = require('./services/featuredRotationService');
const { startLeadDeskScheduler } = require('./services/leadDeskService');
const { startAgentBookingScheduler } = require('./services/agentBookingService');
const agentBookingRoutes = require('./routes/agentBookings');
const { startVideoStillScheduler } = require('./services/videoStillScheduler');
const { startTikTokCoverScheduler } = require('./services/tiktokCoverScheduler');
const { startGreetingNameCache } = require('./services/agentNameService');
const { startBillingScheduler } = require('./services/billingOpsService');
const { startDailySourceMonitorScheduler } = require('./services/dailySourceMonitorScheduler');
const { PUBLIC_SOURCE_AGENT_EXISTS_SQL, getPublicDevelopment, getPublicMarket, isPubliclyVisible, normalizeDevelopmentRow } = require('./services/offPlanService');
const {
  applyHarvestPublicSubmissionVisibility,
  harvestAutomationEnabled
} = require('./utils/harvestFeatureFlags');
const {
  applyShortTermVisibility,
  injectShortTermRuntimeConfig,
  shortTermEnabled
} = require('./utils/shortTermFeatureFlags');
const travelpayoutsAffiliate = require('./services/travelpayoutsAffiliate');
const {
  getShortTermListing,
  listShortTermSitemapEntries,
  searchShortTermListings
} = require('./services/shortTermService');
const {
  renderShortTermSeoHtml,
  vacationRentalStructuredData
} = require('./services/shortTermSeoRenderService');
const { DISTRICTS: MARKETPLACE_DISTRICTS, MARKETPLACE_CATEGORIES } = require('./services/marketplaceService');
const { warmPublicInventoryCounts } = require('./services/publicInventoryMetricsService');
const { injectAboutCommercialProducts } = require('./services/aboutCommercialProductsService');
const { publishedPricing } = require('./config/publishedPricing');
const { buildAboutCommercialRateCardPdf } = require('./services/aboutCommercialRateCardPdfService');
const {
  SESHAIKHAYA_LAUNCH_MARKER,
  applyCountryHtml,
  applyCountryJavaScript,
  tenantFor
} = require('./packages/shared-country-core');
const {
  CATEGORY_SEO,
  loadPublicSeoInventorySnapshot,
  categoryPageSeoMeta,
  publicPageSeoFor,
  slugifySeoPart,
  canonicalLocationRouteSlug,
  publicListingAreaRedirectPath,
  publicPathIsNoindex,
  sitemapEntries
} = require('./services/publicSeoService');
const { canonicalLocationOptions } = require('./utils/locationRegistry');
const { hasStaffOrAdminAccess } = require('./middleware/auth');
const { clientIpMiddleware } = require('./utils/clientIp');
const { apiRateLimitKey, apiRateLimitMax, WINDOW_MS: API_RATE_LIMIT_WINDOW_MS } = require('./utils/apiRateLimit');
const { lagTrackingMiddleware, startEventLoopLagMonitor } = require('./utils/eventLoopLagMonitor');
const { injectVibeCitySkinTags } = require('./utils/vibeCitySkinWindow');
const {
  injectTributeTakeoverTags,
  stripTributeTakeoverTags,
  isCrawlerUA: isTributeCrawlerUA
} = require('./utils/tributeTakeoverWindow');
const { injectHreflangAlternates } = require('./services/hreflangAlternates');
const { injectCompanyIdentityFooter } = require('./services/companyIdentity');
const { buildLandingCopy } = require('./services/publicLandingCopy');
const {
  loadPublicSeoListings,
  loadPublicSeoListing,
  loadSeoListingBypassingPublicFilter,
  renderCategorySeoHtml,
  renderPropertySeoHtml,
  renderHomepageSeoHtml
} = require('./services/publicSeoRenderService');
const { createOgShareRouter } = require('./routes/ogShare');
const { mergePublicOrganizationSchema } = require('./services/publicOrganizationSchema');
const {
  shareImagePath,
  propertyShareRevision,
  shareCardAlt,
  shareCardKeyForPath,
  normalizeShareLang
} = require('./services/shareCardService');
const {
  SEO_FACET_MIN_LISTINGS,
  resolvePublicSeoLanding,
  publicSeoLandingMeta,
  siblingFacetLinks
} = require('./services/publicSeoLandingService');

const app = express();
// Required on Render so rate limiting uses the forwarded client IP correctly.
app.set('trust proxy', 1);

const ACTIVE_COUNTRY_CODE = String(process.env.COUNTRY_CODE || 'UG').trim().toUpperCase();
const ACTIVE_TENANT = tenantFor(ACTIVE_COUNTRY_CODE);
const IS_SOUTH_AFRICA = ACTIVE_COUNTRY_CODE === 'ZA';

const RUNTIME_BUILD_ID = 'bundle-version-commit-key-20260719';
const RUNTIME_STARTED_AT = new Date().toISOString();
let runtimeReady = false;

function escapeXml(value = '') {
  return String(value).replace(/[<>&'\"]/g, (character) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '\"': '&quot;' }[character]));
}

function runtimeBundleVersion() {
  return String(
    process.env.RENDER_GIT_COMMIT
      || process.env.SOURCE_VERSION
      || process.env.GIT_COMMIT
      || RUNTIME_BUILD_ID
  ).trim();
}

const corsOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    // One year of HTTPS-only. No preload (preload is hard to undo).
    strictTransportSecurity: { maxAge: 31536000, includeSubDomains: true, preload: false }
  })
);

// Content-Security-Policy in REPORT-ONLY mode: browsers report what a strict
// policy would block, but nothing is blocked yet. The lists match what the
// live pages load (Google Analytics/Ads, Meta pixel, maps, YouTube, TikTok,
// X, media.makaug.com, fonts and the Leaflet/Font Awesome CDNs).
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.google-analytics.com https://pagead2.googlesyndication.com https://www.googleadservices.com https://www.google.com https://googleads.g.doubleclick.net https://connect.facebook.net https://unpkg.com https://cdnjs.cloudflare.com https://static.cloudflareinsights.com",
  "script-src-elem 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.google-analytics.com https://pagead2.googlesyndication.com https://www.googleadservices.com https://www.google.com https://googleads.g.doubleclick.net https://connect.facebook.net https://unpkg.com https://cdnjs.cloudflare.com https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com https://unpkg.com",
  "style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com https://unpkg.com",
  "font-src 'self' data: https://fonts.gstatic.com https://cdnjs.cloudflare.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob: https://media.makaug.com https://*.tiktok.com https://*.tiktokcdn.com https://*.tiktokcdn-eu.com",
  "connect-src 'self' https://media.makaug.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://*.googletagmanager.com https://*.g.doubleclick.net https://stats.g.doubleclick.net https://www.google.com https://*.google.com https://www.google.co.uk https://pagead2.googlesyndication.com https://www.googleadservices.com https://*.googleadservices.com https://www.facebook.com https://connect.facebook.net https://nominatim.openstreetmap.org https://api.open-elevation.com https://unpkg.com https://cloudflareinsights.com",
  "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://www.tiktok.com https://platform.twitter.com https://www.google.com https://www.googletagmanager.com https://td.doubleclick.net https://www.facebook.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "form-action 'self'"
].join('; ');
app.use((req, res, next) => {
  if (process.env.CSP_REPORT_ONLY !== 'off') {
    res.setHeader('Content-Security-Policy-Report-Only', CSP_REPORT_ONLY);
  }
  next();
});

// Email clients load the logo from another origin, so this path only may be
// embedded across origins. Every other path keeps helmet's default
// Cross-Origin-Resource-Policy: same-origin.
app.use('/assets/email', (req, res, next) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  next();
});

app.use(
  cors({
    origin(origin, callback) {
      const tenantHost = new URL(ACTIVE_TENANT.domain).hostname;
      if (isAllowedCorsOrigin(origin, { allowedOrigins: corsOrigins, tenantHost })) {
        return callback(null, true);
      }
      // A rejected origin is a 403, not a 500 (a plain Error reached errorHandler as 500).
      const corsError = new Error('CORS origin not allowed');
      corsError.status = 403;
      corsError.code = 'cors_origin_not_allowed';
      return callback(corsError);
    },
    credentials: true
  })
);

app.use(express.urlencoded({ extended: true, limit: '15mb' }));
// JSON bodies: 1 MB by default. Only the routes that accept photos, ID
// documents or receipts as data URLs get the large limit, so a stray 40 MB
// body can't land on any other endpoint (the server has 512 MB in total).
const keepRawBody = (req, _res, buffer) => {
  if (req.originalUrl === '/api/whatsapp/webhook' || req.originalUrl === '/api/pay/webhooks/revolut') {
    req.rawBody = Buffer.from(buffer);
  }
};
const LARGE_JSON_BODY_PREFIXES = [
  '/api/properties', '/api/admin', '/api/staff', '/api/agents', '/api/auth', '/api/field-agent',
  '/api/whatsapp', '/api/short-term', '/api/off-plan', '/api/tiktok-display', '/api/harvest',
  '/api/marketplace', '/api/advertising'
];
const largeJsonParser = express.json({ limit: '40mb', verify: keepRawBody });
const smallJsonParser = express.json({ limit: process.env.DEFAULT_JSON_BODY_LIMIT || '1mb', verify: keepRawBody });
function needsLargeJsonBody(pathname = '') {
  return LARGE_JSON_BODY_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
app.use((req, res, next) => (needsLargeJsonBody(req.path) ? largeJsonParser : smallJsonParser)(req, res, next));

// Render's process-level health probe must not wait on database work. The
// existing /api/health route remains the deeper database readiness check.
app.get('/healthz', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  return res.status(200).json({
    ok: true,
    service: process.env.RENDER_SERVICE_NAME || ACTIVE_TENANT.brandName,
    country_code: ACTIVE_COUNTRY_CODE,
    ready: runtimeReady,
    started_at: RUNTIME_STARTED_AT
  });
});

// Real visitor IP (CF-Connecting-IP, trusted only from a Cloudflare hop).
app.use(clientIpMiddleware);

// Non-makaug hosts (makaug.onrender.com, old domains) 301 to the canonical
// host for GET/HEAD. Non-GET /api calls are only logged: webhooks don't follow
// redirects. /healthz above stays reachable on any host. render-start.js
// forwards the original Host as X-Forwarded-Host (it rewrites Host itself);
// see requestHostname() for when that header is believed.
const CANONICAL_PUBLIC_HOST = (() => {
  try { return new URL(ACTIVE_TENANT.domain).hostname.toLowerCase(); } catch (_) { return 'makaug.com'; }
})();
const ALLOWED_REQUEST_HOSTS = new Set([
  CANONICAL_PUBLIC_HOST,
  `www.${CANONICAL_PUBLIC_HOST}`,
  'localhost',
  '127.0.0.1',
  '::1',
  ...String(process.env.ALLOWED_HOSTS || '').split(',').map((host) => host.trim().toLowerCase()).filter(Boolean)
]);
// The host the visitor asked for. X-Forwarded-Host is client-controlled, so it
// is trusted only from scripts/render-start.js: that proxy runs this process as
// its child (RENDER_INTERNAL_APP=true), rewrites Host to 127.0.0.1, and always
// overwrites X-Forwarded-Host with the visitor's real Host. Any other request
// is judged by Host alone. Before 9 Oct, X-Forwarded-Host was read first from
// anyone, so `curl -H 'X-Forwarded-Host: makaug.com' https://makaug.onrender.com/help`
// got a 200 instead of the 301.
function fromLocalProxy(req) {
  if (process.env.RENDER_INTERNAL_APP !== 'true') return false;
  const remote = String(req.socket?.remoteAddress || '');
  return remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
}
function requestHostname(req) {
  const header = fromLocalProxy(req) ? (req.get('x-forwarded-host') || req.get('host')) : req.get('host');
  const raw = String(header || '').split(',')[0].trim().toLowerCase();
  if (raw.startsWith('[')) return raw.slice(1, raw.indexOf(']'));
  return raw.replace(/:\d+$/, '');
}
function isAllowedRequestHost(hostname = '') {
  return !hostname || ALLOWED_REQUEST_HOSTS.has(hostname) || hostname.endsWith('.localhost');
}
const HOST_REDIRECT_EXEMPT_PATHS = new Set(['/api/health', '/api/version']);
// Machine callers (the WAHA bridge polls with GET; Meta verifies its webhook
// with a GET challenge) must keep working on whatever host they were given,
// without a redirect that would route them through Cloudflare.
const HOST_REDIRECT_EXEMPT_PREFIXES = [
  '/api/whatsapp/webhook', '/api/whatsapp/web-bridge/', '/api/pay/webhooks/', '/api/money-sms/',
  '/api/advertising/payment-webhook', '/api/monetization/payments/webhook', '/api/ai-ceo/'
];
function isHostRedirectExempt(pathname = '') {
  return HOST_REDIRECT_EXEMPT_PATHS.has(pathname) || HOST_REDIRECT_EXEMPT_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}
app.use((req, res, next) => {
  const hostname = requestHostname(req);
  if (isAllowedRequestHost(hostname) || isHostRedirectExempt(req.path)) return next();
  if (['GET', 'HEAD'].includes(req.method)) {
    return res.redirect(301, `https://${CANONICAL_PUBLIC_HOST}${req.originalUrl || '/'}`);
  }
  if (req.path.startsWith('/api/')) {
    logger.warn('Non-GET API call on a non-canonical host (not redirected)', { host: hostname, method: req.method, path: req.path });
  }
  return next();
});

app.use((_req, res, next) => {
  if (runtimeReady) return next();
  res.set('Cache-Control', 'no-store');
  res.set('Retry-After', '2');
  return res.status(503).json({
    ok: false,
    error: 'service_starting',
    country_code: ACTIVE_COUNTRY_CODE
  });
});

// Per signed-in staff user (5,000 / 15 min), per IP for everyone else (C4).
app.use(lagTrackingMiddleware);

const apiLimiter = rateLimit({
  windowMs: API_RATE_LIMIT_WINDOW_MS,
  max: apiRateLimitMax,
  keyGenerator: apiRateLimitKey,
  skip: (req) => req.path === '/analytics/config',
  standardHeaders: true,
  legacyHeaders: false
});

app.use('/api', apiLimiter);

// API responses are not cacheable by default. Routes that deliberately allow
// public caching (anonymous inventory, off-plan, short-term…) still can, but
// never for a request that carries auth: that becomes private, no-store.
function requestCarriesAuth(req) {
  if (req.get('authorization') || req.get('x-api-key') || req.get('x-admin-api-key')) return true;
  return /(?:^|;\s*)makaug_auth_token=/.test(String(req.get('cookie') || ''));
}
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  if (requestCarriesAuth(req)) {
    const writeHead = res.writeHead;
    res.writeHead = function writeHeadPrivate(...args) {
      if (!/^private, no-store$/.test(String(res.getHeader('Cache-Control') || ''))) {
        const current = String(res.getHeader('Cache-Control') || '');
        if (/public|max-age=[1-9]|s-maxage/.test(current) || !current) res.setHeader('Cache-Control', 'private, no-store');
      }
      res.removeHeader('CDN-Cache-Control');
      res.removeHeader('Cloudflare-CDN-Cache-Control');
      return writeHead.apply(this, args);
    };
  }
  next();
});

app.get('/api/pricing', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  return res.status(200).json(publishedPricing());
});

app.get('/api/version', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  return res.status(200).json({
    ok: true,
    service: process.env.RENDER_SERVICE_NAME || ACTIVE_TENANT.brandName,
    country_code: ACTIVE_COUNTRY_CODE,
    tenant: ACTIVE_TENANT.brandName,
    build_id: RUNTIME_BUILD_ID,
    git_commit: process.env.RENDER_GIT_COMMIT || process.env.SOURCE_VERSION || process.env.GIT_COMMIT || null,
    instance_id: process.env.RENDER_INSTANCE_ID || process.env.HOSTNAME || null,
    started_at: RUNTIME_STARTED_AT,
    markers: [
      'canonical-location-source-review-115',
      'master-data-integrity-116',
      'shared-uganda-location-resolver-coverage',
      'location-query-normalization-prominence-20260811',
      'shared-country-location-query-normalization-20260811',
      'whatsapp-shared-location-resolver',
      'prelaunch-backlog-gates',
      'whatsapp-property-card-v2',
      'human-integrity-override-20260811',
      'human-approval-overlord-20260811',
      'staff-photo-removal-human-media-override-20260913',
      'king-timestamp-iso-normalization-20260811',
      ...(!IS_SOUTH_AFRICA ? ['makaug-homepage-seo-stale-while-revalidate-20260824'] : []),
      ...(!IS_SOUTH_AFRICA ? ['makaug-always-on-whatsapp-runtime-20260814'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-natural-ownership-replies-20260824'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-public-agent-parity-fast-replies-20260824'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-employee-agent-007-review-intake-20260829'] : []),
      ...(!IS_SOUTH_AFRICA ? ['off-plan-projectfinder-layout-v3-20260904'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent-007-multiple-property-batches-20260829'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent-007-ordered-batch-finalization-20260829'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent-007-complete-barrier-20260829'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent-007-history-reconciliation-20260829'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent-007-video-fetch-fallback-20260829'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent-007-acknowledged-media-reconciliation-20260829'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent-007-notification-ledger-recovery-20260829'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent-007-media-only-reconciliation-20260829'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent-007-retry-history-recovery-20260829'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent-007-retry-api-errors-20260829'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent-007-resume-replay-progress-20260829'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent-007-caption-reconciliation-20260829'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent-007-residential-caption-20260829'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent-007-post-complete-chat-resume-20260830'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-subsecond-response-pipeline-20260830'] : []),
      ...(!IS_SOUTH_AFRICA ? ['francis-agent-premium-share-preview-v3-20260829'] : []),
      ...(!IS_SOUTH_AFRICA ? ['francis-agent-authentic-brand-preview-v4-20260829'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-active-intake-call-shield-20260829'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-call-card-trust-gate-20260831'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-distinct-rapid-replies-20260831'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-video-still-dual-media-20260831'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-video-still-backfill-20260831'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-video-five-key-frames-20260831'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-video-distinct-clear-frames-20260903'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-employee-media-quality-guard-20260906'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-original-media-only-20260908'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-video-original-recovery-20260831'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-outgoing-preview-guard-20260831'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent007-replay-backoff-20260901'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent007-pending-media-idempotency-20260901'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent007-identity-media-firewall-20260909'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent007-album-original-capture-20260909'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent007-existing-row-media-repair-20260909'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent007-full-album-gallery-recovery-20260909'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent007-viewer-group-recovery-20260909'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent007-staff-media-proof-20260909'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent007-mixed-media-album-recovery-20260909'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent007-media-status-proof-20260909'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent007-identity-evidence-purge-20260909'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent007-forced-media-reconciliation-20260909'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent007-completion-ack-contract-20260909'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent007-property-boundary-guard-20260909'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent007-pending-property-queue-20260909'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent007-pending-agent-link-repair-20260909'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-agent007-history-latest-normalization-20260909'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-multi-result-fast-search-20260824'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-owner-forward-review-media-20260820'] : []),
      ...(!IS_SOUTH_AFRICA ? ['whatsapp-owner-history-backfill-20260820'] : []),
      ...(!IS_SOUTH_AFRICA ? ['uganda-master-intake-recovery-20260811'] : []),
      ...(!IS_SOUTH_AFRICA ? ['uganda-location-free-text-20260812'] : []),
      ...(IS_SOUTH_AFRICA ? [SESHAIKHAYA_LAUNCH_MARKER, 'seshaikhaya-national-gazetteer-20260811'] : [])
    ]
  });
});

// Visitor country -> suggested language (uncached, sets no cookies).
app.use('/api/geo', require('./utils/geoLanguage').createGeoRouter());
app.use('/api/health', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/properties', propertiesRoutes);
app.use('/api/off-plan', offPlanRoutes);
app.use('/api/agents', agentsRoutes);
app.use('/api/agent-bookings', agentBookingRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api/advertising', advertisingRoutes);
app.use('/api/monetization', monetizationRoutes);
if (ACTIVE_TENANT.publicFeatures?.marketplace !== false) app.use('/api/marketplace', marketplaceRoutes);
if (ACTIVE_TENANT.publicFeatures?.valuation !== false) app.use('/api/valuation', valuationRoutes);
app.use('/api/tiktok-display', tiktokDisplayRoutes);
app.use('/api/social-video', socialVideoRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/saved-properties', savedPropertiesRoutes);
app.use('/api/saves', savesRoutes);
app.use('/api/money-sms', require('./routes/moneySms'));
app.use('/api/pay', require('./routes/pay').api);
// Emma, the AI property consultant: hidden test page and its API. Off unless EMMA_TEST_ENABLED=true.
app.use(require('./routes/emma').createEmmaRouter({ db }));
app.use(require('./routes/contactEvents').createContactEventsRouter({ db }));
app.use('/legal', require('./routes/legalDocs'));
function withStaffDb(req, res, next) {
  const db = require('./config/database');
  if (typeof db.isStaffWork === 'function' && db.isStaffWork()) return next();
  // The calling screen has its own share of the staff pool (7 Dec 2026), so a
  // dashboard load or a slow King list can never take every staff connection.
  if (/^\/calling\//.test(req.path || '') && typeof db.runCallingWork === 'function') return db.runCallingWork(() => next());
  if (typeof db.runStaffWork === 'function') return db.runStaffWork(() => next());
  return next();
}

// One line per staff request (7 Dec 2026): method, path (no query string, no
// body), status, duration and the signed-in user id, so a failing call can be
// found by caller in Render's app logs. Render keeps no request logs for this
// service. Staff APIs and the calling screen only.
function logStaffRequest(req, res, next) {
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    const pathOnly = String(req.originalUrl || '').split('?')[0];
    // A good, quick heartbeat (every 30 s per screen) is not worth a line.
    if (res.statusCode < 400 && ms < 2000 && /\/heartbeat$/.test(pathOnly)) return;
    const user = String(req.staffAuth?.userId || req.adminAuth?.userId || req.userAuth?.id || '').slice(0, 64) || null;
    logger.info('staff_req', {
      method: req.method,
      path: pathOnly.slice(0, 160),
      status: res.statusCode,
      ms: Math.round(ms),
      user_id: user
    });
  });
  return next();
}
app.use('/api/staff', logStaffRequest);
app.use('/api/admin/calling', logStaffRequest);
app.use('/api/admin', withStaffDb, adminRoutes);
app.use('/api/admin/off-plan', withStaffDb, offPlanAdminRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/mortgage-rates', mortgageRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/ai-core', aiCoreRoutes);
app.use('/api/ai-ceo', aiCeoRoutes);
app.use('/api/admin/ai-agents', withStaffDb, adminAiAgentsRoutes);
app.use('/api/property-seeker', propertySeekerRoutes);
app.use('/api/student', studentRoutes);
app.use('/api/field-agent', fieldAgentRoutes);
app.use('/api/staff-setup', require('./routes/staff-setup'));
// Tesseract.js, self-hosted for the payment-SMS reader (free OCR in the browser).
app.use('/vendor/tesseract/core', express.static(path.join(__dirname, 'node_modules', 'tesseract.js-core'), { index: false, maxAge: '30d', immutable: true }));
app.get(['/vendor/tesseract/tesseract.min.js', '/vendor/tesseract/worker.min.js'], (req, res) => {
  res.set('Cache-Control', 'public, max-age=2592000, immutable');
  res.sendFile(path.join(__dirname, 'node_modules', 'tesseract.js', 'dist', path.basename(req.path)));
});
// English language data: fetched once from the public tessdata mirror, then served from here.
app.get('/vendor/tesseract/lang/eng.traineddata.gz', async (_req, res) => {
  const fs = require('fs');
  const file = path.join(require('os').tmpdir(), 'makaug-tesseract-web', 'eng.traineddata.gz');
  try {
    if (!fs.existsSync(file)) {
      const r = await fetch('https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz');
      if (!r.ok) throw new Error(`tessdata ${r.status}`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.part`, Buffer.from(await r.arrayBuffer()));
      fs.renameSync(`${file}.part`, file);
    }
    res.set('Cache-Control', 'public, max-age=2592000, immutable');
    res.type('application/gzip');
    return res.sendFile(file);
  } catch (e) {
    return res.status(503).json({ ok: false, error: 'Text reader data is not available right now.' });
  }
});
// Short addresses for the staff desk (King opened /desk and /staff and got a 404).
app.get(['/desk', '/desk/', '/staff', '/staff/'], (req, res) => {
  const q = req.originalUrl.indexOf('?');
  return res.redirect(302, `/staff-dashboard${q >= 0 ? req.originalUrl.slice(q) : ''}`);
});
// Agent video sent from the calling screen: count the open, then the film with its ref.
app.get('/v/:ref', async (req, res) => {
  const to = await require('./services/callingContact').openRef(req.params.ref).catch(() => null);
  res.set('Cache-Control', 'no-store');
  return res.redirect(302, to || '/');
});
// One-time staff setup page (token in the query; the page itself holds no secret).
app.get('/staff-setup', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'no-referrer');
  res.set('X-Robots-Tag', 'noindex');
  res.sendFile(path.join(__dirname, 'assets', 'staff-setup.html'));
});
// Calling-screen service worker. Registered with scope /staff-dashboard only,
// so it never touches public pages; it is network-first and only falls back to
// its cache when the connection is down.
app.get('/calling-sw.js', (_req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.type('application/javascript');
  res.sendFile(path.join(__dirname, 'assets', 'calling-sw.js'));
});
app.use('/api/staff/home-seekers', withStaffDb, require('./routes/staff-home-seekers'));
app.use('/api/staff', withStaffDb, staffRoutes);
app.use('/api/people', require('./routes/people'));
app.use('/api/staff/off-plan', withStaffDb, offPlanStaffRoutes);
app.use('/api/harvest', withStaffDb, harvestRoutes);
app.use('/api/short-term', shortTermRoutes);

// 410 Gone: it listed ~2,900 "?category=&district=" URLs that all
// canonicalised to /marketplace (8 Oct 2026). One sitemap.xml remains.
app.get('/marketplace-sitemap.xml', (_req, res) => {
  res.set('X-Robots-Tag', 'noindex');
  return res.status(410).type('text/plain').set('Cache-Control', 'public, max-age=3600').send('Gone');
});

// In-process HTML for anonymous list and area pages (3 min, byte-capped,
// cleared whenever inventory changes). Cookie-less GETs without a query
// string only. Personalised, admin and property pages stay out.
app.use((req, res, next) => {
  if (!isProduction || req.method !== 'GET') return next();
  const key = publicHtmlResponseCache.cacheKeyFor(req);
  if (!key || publicHtmlResponseCache.cacheDecision(req) !== 'edge') return next();
  const hit = publicHtmlResponseCache.get(key);
  if (hit) {
    for (const [name, value] of Object.entries(hit.headers || {})) res.setHeader(name, value);
    res.setHeader('X-makaug-Html-Cache', 'hit');
    return sendTextResponse(req, res, hit.html, { cacheControl: PUBLIC_HTML_CACHE_CONTROL });
  }
  req.publicHtmlCacheKey = key;
  return next();
});

app.get('/badge', (req, res) => {
  res.set('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=600');
  return res.type('html').send(require('./services/agentBadge').renderBadgePage());
});

app.get('/robots.txt', (_req, res) => {
  const baseUrl = String(process.env.PUBLIC_BASE_URL || process.env.APP_BASE_URL || ACTIVE_TENANT.domain).replace(/\/+$/, '');
  const lines = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /king',
    'Disallow: /staff',
    'Disallow: /dashboard',
    'Disallow: /emma-test',
    'Disallow: /emma-consultant',
    'Disallow: /api/',
    `Sitemap: ${baseUrl}/sitemap.xml`
  ];
  lines.push('');
  res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send(lines.join('\n'));
});

// IndexNow key file: served only at /<INDEXNOW_KEY>.txt, any other .txt path
// falls through untouched.
app.get(/^\/[A-Za-z0-9-]{8,128}\.txt$/, (req, res, next) => {
  const key = require('./services/indexNowService').keyFileFor(req.path);
  if (!key) return next();
  return res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send(key);
});

app.get('/sitemap.xml', async (_req, res, next) => {
  try {
    const baseUrl = String(process.env.PUBLIC_BASE_URL || process.env.APP_BASE_URL || ACTIVE_TENANT.domain).replace(/\/+$/, '');
    let snapshot = { counts: {}, properties: [] };
    try {
      snapshot = await loadPublicSeoInventorySnapshot(db);
    } catch (error) {
      logger.warn('Property sitemap is serving stable routes while inventory is unavailable', { message: error.message });
    }
    const urls = sitemapEntries(snapshot, baseUrl);
    urls.push({ loc: `${baseUrl}/off-plan`, changefreq: 'daily', priority: '0.8' });
    urls.push({ loc: `${baseUrl}/off-plan/overseas`, changefreq: 'weekly', priority: '0.7' });
    try {
      const offPlan = await db.query(`SELECT d.* FROM off_plan_developments d WHERE d.country_code ~ '^[A-Z]{2}$' AND d.status = 'published' AND (d.verification_status = 'verified' OR (d.verification_status = 'partially_verified' AND d.extra_fields->>'public_preview_approved' = 'true')) AND ${PUBLIC_SOURCE_AGENT_EXISTS_SQL} ORDER BY d.updated_at DESC LIMIT 500`);
      const marketPaths = new Set();
      offPlan.rows.map(normalizeDevelopmentRow).filter(isPubliclyVisible).forEach((project) => {
        const countrySlug = String(project.extra_fields?.country_slug || project.extra_fields?.country_name || project.country_code).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const projectPath = project.country_code === 'UG' ? `/off-plan/${encodeURIComponent(project.slug)}` : `/off-plan/overseas/${encodeURIComponent(countrySlug)}/${encodeURIComponent(project.slug)}`;
        if (project.country_code !== 'UG' && !marketPaths.has(countrySlug)) {
          marketPaths.add(countrySlug);
          urls.push({ loc: `${baseUrl}/off-plan/overseas/${encodeURIComponent(countrySlug)}`, changefreq: 'weekly', priority: '0.7' });
        }
        urls.push({ loc: `${baseUrl}${projectPath}`, lastmod: project.updated_at ? new Date(project.updated_at).toISOString() : null, changefreq: 'weekly', priority: '0.7' });
      });
    } catch (error) {
      logger.warn('Off-plan sitemap entries are unavailable until the feature migration is applied', { message: error.message });
    }

    // Short Term stays. Every listing page carries VacationRental structured
    // data, and Google distributes vacation rentals from that markup for
    // free - but only for pages it knows about. Without these entries the
    // structured data sits on pages no crawler has been told exist.
    if (shortTermEnabled()) {
      urls.push({ loc: `${baseUrl}/short-term`, changefreq: 'daily', priority: '0.8' });
      urls.push({ loc: `${baseUrl}/short-term/list-your-place`, changefreq: 'weekly', priority: '0.6' });
      try {
        const shortTermEntries = await listShortTermSitemapEntries(db);
        shortTermEntries.forEach((entry) => {
          urls.push({
            loc: `${baseUrl}${entry.path}`,
            lastmod: entry.lastmod,
            changefreq: 'daily',
            priority: '0.7'
          });
        });
      } catch (error) {
        logger.warn('Short term sitemap entries are unavailable; the rest of the sitemap is unaffected', {
          message: error.message
        });
      }
    }
    const indexableUrls = urls.filter((entry) => entry && entry.loc && !publicPathIsNoindex(entry.loc));
    res.type('application/xml').set('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
    res.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    if (!indexableUrls.length) res.write('\n');
    for (const entry of indexableUrls) {
      const block = [
        '  <url>',
        `    <loc>${escapeXml(entry.loc)}</loc>`,
        entry.lastmod ? `    <lastmod>${escapeXml(entry.lastmod)}</lastmod>` : '',
        entry.changefreq ? `    <changefreq>${escapeXml(entry.changefreq)}</changefreq>` : '',
        entry.priority ? `    <priority>${escapeXml(entry.priority)}</priority>` : '',
        '  </url>'
      ].filter(Boolean).join('\n');
      res.write(`\n${block}`);
    }
    res.write('\n</urlset>');
    return res.end();
  } catch (error) {
    return next(error);
  }
});

// Never expose local/private operator tools on public host.
app.use('/private-local', (_req, res) => {
  return res.status(404).send('Not found');
});

const { PRICE_PERIOD_FORM_OPTIONS } = require('./config/pricePeriods');
const { publicDisplayFx } = require('./utils/displayFx');
const { PRICE_BOUNDS_UGX } = require('./utils/pricePlausibility');
// C6: display exchange rates (UGX per unit) with their "as of" date.
app.get('/api/fx', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  return res.json({ ok: true, data: publicDisplayFx() });
});

const { publicHowToVideosConfig } = require('./config/howToGuides');
// Local preview only: serve built how-to videos from a folder on disk so the
// sections can be checked before the files are uploaded. Never in production.
const HOWTO_LOCAL_PREFIX = '/__howto-local';
const howToLocalDir = process.env.NODE_ENV !== 'production' && String(process.env.HOWTO_VIDEOS_LOCAL_DIR || '').trim();
if (howToLocalDir) {
  app.use(HOWTO_LOCAL_PREFIX, express.static(path.resolve(howToLocalDir), { fallthrough: false, index: false }));
}

app.get('/config.js', (_req, res) => {
  // Free maps only (Leaflet + OpenStreetMap). C18, 10 Oct 2026: Google Maps is
  // no longer used and no Google key is ever sent to browsers.
  const mapProvider = 'osm';
  const publicConfig = {
    mapProvider,
    googleMapsApiKey: '',
    apiBase: process.env.PUBLIC_API_BASE || '',
    // Phone-only sign-up (area B). Off until the WhatsApp code reaches people.
    signupPhoneOnly: String(process.env.SIGNUP_PHONE_ONLY_ENABLED || '').trim().toLowerCase() === 'true',
    adsenseClient: process.env.GOOGLE_ADSENSE_CLIENT || '',
    adsenseSlots: {
      default: process.env.GOOGLE_ADSENSE_SLOT_DEFAULT || ''
    }
  };

  res.type('application/javascript');
  res.set('Cache-Control', 'no-store');
  return res.send([
    `window.MAKAUG_CONFIG = ${JSON.stringify(publicConfig)};`,
    `window.MAKAUG_PRICE_PERIOD_OPTIONS = ${JSON.stringify(PRICE_PERIOD_FORM_OPTIONS)};`,
    `window.MAKAUG_FX = ${JSON.stringify(publicDisplayFx())};`,
    `window.MAKAUG_PRICE_BOUNDS = ${String(process.env.COUNTRY_CODE || 'UG').trim().toUpperCase() === 'UG' ? JSON.stringify(PRICE_BOUNDS_UGX) : 'false'};`,
    `window.MAKAUG_MAP_PROVIDER = ${JSON.stringify(publicConfig.mapProvider)};`,
    `window.MAKAUG_GOOGLE_MAPS_API_KEY = ${JSON.stringify(publicConfig.googleMapsApiKey)};`,
    `window.MAKAUG_API_BASE = window.MAKAUG_API_BASE || ${JSON.stringify(publicConfig.apiBase)};`,
    `window.MAKAUG_ADSENSE_CLIENT = window.MAKAUG_ADSENSE_CLIENT || ${JSON.stringify(publicConfig.adsenseClient)};`,
    `window.MAKAUG_ADSENSE_SLOTS = window.MAKAUG_ADSENSE_SLOTS || ${JSON.stringify(publicConfig.adsenseSlots)};`,
    `window.MAKAUG_HOWTO = ${JSON.stringify(publicHowToVideosConfig(process.env, { localBaseUrl: howToLocalDir ? HOWTO_LOCAL_PREFIX : '' }))};`,
    'if (typeof window.renderHowToGuides === "function") window.renderHowToGuides();'
  ].join('\n'));
});

const staticRoot = __dirname;
const publicHtmlResponseCache = require('./services/publicHtmlResponseCache');
const indexPath = path.join(staticRoot, 'index.html');
const appJsPath = path.join(staticRoot, 'assets', 'makaug-app.js');
const isProduction = process.env.NODE_ENV === 'production';
const captureHelperUsabilityVersion = 'capture-helper-usability-20260607';
const studentNearestUniversityVersion = 'student-nearest-university-20260616';
const staffOperationsDashboardVersion = 'staff-operations-dashboard-20260620a';
const mortgageUiTabsBankLogosVersion = 'mortgage-provider-badges-20260630';
const publicInventoryPerformanceVersion = 'public-inventory-performance-20260629';
const publicInventoryProgressiveRenderVersion = 'public-inventory-progressive-render-20260630';
const publicInventoryFirstPageVersion = 'public-inventory-first-page-24-20260630';
const publicInventoryCacheKeyVersion = 'public-inventory-cache-key-20260630';
const publicHomepageFeaturedFastVersion = 'public-home-featured-fast-20260630';
const publicHomepageSummaryFastVersion = 'public-home-summary-fast-20260630';
const publicCategoryFirstPaintVersion = 'public-category-first-paint-8-20260630';
const publicAppImmediateLoadVersion = 'public-app-immediate-load-20260630';
const publicAppInitImmediateVersion = 'public-app-init-immediate-20260630';
const publicSummaryPrefetchVersion = 'public-summary-prefetch-20260630';
const publicCategoryFocusedHydrationVersion = 'public-category-focused-hydration-20260630';
const publicCategoryDeferredHydrationVersion = 'public-category-deferred-hydration-20260630';
const kingDashboardAuthStateVersion = 'king-dashboard-auth-state-20260630';
const kingLiveTabTrustedRowsVersion = 'king-live-tab-trusted-rows-20260630';
const staffSourceMonitorGuideVersion = 'staff-source-monitor-guide-20260630';
const staffDashboardAuthRaceVersion = 'staff-dashboard-auth-race-20260701-staff-dashboard-hydration-20260701-staff-dashboard-retry-20260701';
const brokerDashboardOwnershipShareVersion = 'broker-dashboard-ownership-share-20260703d';
const whatsappMatchboardRouteLinksVersion = 'whatsapp-matchboard-route-links-20260703';
const whatsappMatchboardLegacyHashVersion = 'whatsapp-matchboard-legacy-hash-route-20260703';
const whatsappMatchboardQueryHandoffVersion = 'whatsapp-matchboard-query-handoff-20260703';
const whatsappMatchboardQueryHandoffRetryVersion = 'whatsapp-matchboard-query-handoff-retry-20260703';
const whatsappMatchboardInventorySyncVersion = 'whatsapp-matchboard-inventory-sync-20260703';
const whatsappMatchboardVisibleQuerySyncVersion = 'whatsapp-matchboard-visible-query-sync-20260703';
const whatsappMatchboardVisibleQueryGuardVersion = 'whatsapp-matchboard-visible-query-guard-20260703';
const publicI18nDetailPersistenceVersion = 'public-i18n-detail-persistence-20260707';
const publicI18nStartupRaceFixVersion = 'public-i18n-startup-race-fix-20260707';
const publicI18nCookiePersistenceVersion = 'public-i18n-cookie-persistence-20260707';
const publicI18nAuthLanguageGuardVersion = 'public-i18n-auth-language-guard-20260707';
const publicSearchAreaHandoffVersion = 'public-search-area-handoff-20260707';
const publicSearchNormalizeHelperVersion = 'public-search-normalize-helper-20260707';
const publicSearchRouteBackendResultsVersion = 'public-search-route-backend-results-20260707';
const publicHomeSearchBackendResultsVersion = 'public-home-search-backend-results-20260707';
const publicQaCleanupVersion = 'public-qa-cleanup-20260708';
const publicLocationLabelFixVersion = 'public-location-label-fix-20260708';
const publicResultsDeliveryFixVersion = 'public-results-delivery-fix-20260708';
const inpageVideoFacadeVersion = 'inpage-video-facade-20260709';
const numberedPaginationVersion = 'numbered-pagination-20260709';
const tilesContactConsistencyVersion = 'tiles-contact-consistency-20260709';
const deadTikTokSourceContactFixVersion = 'dead-tiktok-source-contact-fix-20260709';
const contactOptionMatrixVersion = 'contact-option-matrix-20260709';
const property24ContactBarVersion = 'property24-contact-bar-20260709';
const publicContactPhoneRoutingVersion = 'public-contact-phone-routing-20260709';
const contactBarCopyFitVersion = 'contact-bar-copy-fit-20260709';
const contactBarAllPropertiesI18nVersion = 'contact-bar-all-properties-i18n-20260709';
const detailP1P2P4FixVersion = 'detail-p1-p2-p4-fix-20260709';
const tiktokOembedFieldsVersion = 'tiktok-oembed-fields-20260709';
const badgeStandardisationVersion = 'badge-standardisation-20260709';
const foundOnlinePlayChipCleanupVersion = 'found-online-play-chip-cleanup-20260709';
const staffSourceSweepAsyncUnblockVersion = 'staff-source-sweep-async-unblock-20260709';
const tiktokThumbnailSourceVolumeUnlockVersion = 'tiktok-thumbnail-source-volume-unlock-20260709';
const tiktokThumbnailCacheProxyVersion = 'tiktok-thumbnail-cache-proxy-20260709';
const adminDashboardStabilityVersion = 'admin-dashboard-stability-20260709';
const adminDashboardStabilityV2Version = 'admin-dashboard-stability-v2-20260709';
const adminDashboardStabilityV3Version = 'admin-dashboard-stability-v3-20260709';
const kingDashboardCorrelationFixVersion = 'king-dashboard-correlation-fix-20260710';
const kingDashboardLiveAiFixVersion = 'king-dashboard-live-ai-fix-20260710';
const kingDashboardAiVisibleSummaryFixVersion = 'king-dashboard-ai-visible-summary-fix-20260710';
const listPropertyEmailOnlyVersion = 'list-property-email-only-20260710';
const listPropertyEmailOnlyCopyFixVersion = 'list-property-email-only-copy-fix-20260710';
const listPropertyContactIdRequiredVersion = 'list-property-contact-id-required-20260710';
const listPropertyCreateFixVersion = 'list-property-create-fix-20260711';
const publicFilterStandardisationVersion = 'public-filter-standardisation-20260710';
const mortgageLeadRoutingFixVersion = 'mortgage-lead-routing-fix-20260710';
const mortgageFinderRedesignVersion = 'mortgage-finder-redesign-20260710';
const mortgageI18nCompletionVersion = 'mortgage-i18n-completion-20260710';
const mortgageI18nPolishVersion = 'mortgage-i18n-polish-20260710';
const mortgageRealBankLogosVersion = 'mortgage-real-bank-logos-20260710';
const mortgageRealBankLogosEagerVersion = 'mortgage-real-bank-logos-eager-20260710';
const mortgageLogoCellPolishVersion = 'mortgage-logo-cell-polish-20260710';
const mortgageSourceRefreshVersion = 'mortgage-source-refresh-20260908';
const publicStickyMapRailVersion = 'public-sticky-map-rail-20260710';
const publicStickyMapAssistRailVersion = 'public-sticky-map-assist-rail-20260710';
const tailwindStaticCssVersion = 'tailwind-static-css-20260710';
const sourceRegistryRotationVersion = 'source-registry-rotation-20260710';
const sourceSweepPerformanceVersion = 'source-sweep-performance-20260710';
const sourceSweepHardBudgetVersion = 'source-sweep-hard-budget-20260710';
const staffTikTokPasteOembedVersion = 'staff-tiktok-paste-oembed-20260711';
const reviewQueueParityVersion = 'review-queue-list-count-parity-20260711';
const staffPanelsReviewQueueVersion = 'staff-panels-review-queue-20260711';
const staffPanelsReviewQueueRowsVersion = 'staff-panels-review-queue-rows-20260711';
const staffReviewQueuePerformanceVersion = 'staff-review-queue-performance-20260711';
const staffBulkModerationVersion = 'staff-bulk-moderation-20260711';
const staffBulkGateTightenVersion = 'staff-bulk-gate-tighten-20260711';
const staffBulkGateTightenV2Version = 'staff-bulk-gate-tighten-v2-20260711';
const staffBulkGatePositiveVersion = 'staff-bulk-gate-positive-20260711';
const staffBulkGateRound4Version = 'staff-bulk-gate-round4-20260711';
const staffSuppressedSourcesRegistryVersion = 'staff-suppressed-sources-registry-20260711';
const studentSupplyGateVersion = 'student-supply-gate-20260711';
const staffReviewQueuePanelRetryVersion = 'staff-review-queue-panel-retry-20260713';
const listingConfirmationsRedesignVersion = 'listing-confirmations-redesign-20260713';
const listPropertyDescLiveTranslateVersion = 'list-property-desc-live-translate-20260713';
const aboutPageFullCopyVersion = 'about-page-full-copy-20260713';
const aboutPageVisualRefineVersion = 'about-page-visual-refine-20260713';
const aboutCtaPrimaryVersion = 'about-cta-primary-20260713';
const aboutHeroContrastFixVersion = 'about-hero-contrast-fix-20260713';
const aboutLandStepsVersion = 'about-land-steps-20260713';
const socialImportTilesVersion = 'social-import-tiles-20260713';
const kingHarvesterRouteContractVersion = 'king-harvester-route-contract-20260809';
const kingTikTokHarvesterE2eVersion = 'king-tiktok-harvester-e2e-20260809';
const brokerSignupNoContactOtpVersion = 'broker-signup-no-contact-otp-20260910';
const publicAppVersionSuffixes = [
  brokerSignupNoContactOtpVersion,
  kingTikTokHarvesterE2eVersion,
  kingHarvesterRouteContractVersion,
  captureHelperUsabilityVersion,
  studentNearestUniversityVersion,
  staffOperationsDashboardVersion,
  mortgageUiTabsBankLogosVersion,
  publicInventoryPerformanceVersion,
  publicInventoryProgressiveRenderVersion,
  publicInventoryFirstPageVersion,
  publicInventoryCacheKeyVersion,
  publicHomepageFeaturedFastVersion,
  publicHomepageSummaryFastVersion,
  publicCategoryFirstPaintVersion,
  publicAppImmediateLoadVersion,
  publicAppInitImmediateVersion,
  publicSummaryPrefetchVersion,
  publicCategoryFocusedHydrationVersion,
  publicCategoryDeferredHydrationVersion,
  kingDashboardAuthStateVersion,
  kingLiveTabTrustedRowsVersion,
  staffSourceMonitorGuideVersion,
  staffDashboardAuthRaceVersion,
  brokerDashboardOwnershipShareVersion,
  whatsappMatchboardRouteLinksVersion,
  whatsappMatchboardLegacyHashVersion,
  whatsappMatchboardQueryHandoffVersion,
  whatsappMatchboardQueryHandoffRetryVersion,
  whatsappMatchboardInventorySyncVersion,
  whatsappMatchboardVisibleQuerySyncVersion,
  whatsappMatchboardVisibleQueryGuardVersion,
  publicI18nDetailPersistenceVersion,
  publicI18nStartupRaceFixVersion,
  publicI18nCookiePersistenceVersion,
  publicI18nAuthLanguageGuardVersion,
  publicSearchAreaHandoffVersion,
  publicSearchNormalizeHelperVersion,
  publicSearchRouteBackendResultsVersion,
  publicHomeSearchBackendResultsVersion,
  publicQaCleanupVersion,
  publicLocationLabelFixVersion,
  publicResultsDeliveryFixVersion,
  inpageVideoFacadeVersion,
  numberedPaginationVersion,
  tilesContactConsistencyVersion,
  deadTikTokSourceContactFixVersion,
  contactOptionMatrixVersion,
  property24ContactBarVersion,
  publicContactPhoneRoutingVersion,
  contactBarCopyFitVersion,
  contactBarAllPropertiesI18nVersion,
  detailP1P2P4FixVersion,
  tiktokOembedFieldsVersion,
  badgeStandardisationVersion,
  foundOnlinePlayChipCleanupVersion,
  staffSourceSweepAsyncUnblockVersion,
  tiktokThumbnailSourceVolumeUnlockVersion,
  tiktokThumbnailCacheProxyVersion,
  adminDashboardStabilityVersion,
  adminDashboardStabilityV2Version,
  adminDashboardStabilityV3Version,
  kingDashboardCorrelationFixVersion,
  kingDashboardLiveAiFixVersion,
  kingDashboardAiVisibleSummaryFixVersion,
  listPropertyEmailOnlyVersion,
  listPropertyEmailOnlyCopyFixVersion,
  listPropertyContactIdRequiredVersion,
  listPropertyCreateFixVersion,
  publicFilterStandardisationVersion,
  mortgageLeadRoutingFixVersion,
  mortgageFinderRedesignVersion,
  mortgageI18nCompletionVersion,
  mortgageI18nPolishVersion,
  mortgageRealBankLogosVersion,
  mortgageRealBankLogosEagerVersion,
  mortgageLogoCellPolishVersion,
  mortgageSourceRefreshVersion,
  publicStickyMapRailVersion,
  publicStickyMapAssistRailVersion,
  tailwindStaticCssVersion,
  sourceRegistryRotationVersion,
  sourceSweepPerformanceVersion,
  sourceSweepHardBudgetVersion,
  staffTikTokPasteOembedVersion,
  reviewQueueParityVersion,
  staffPanelsReviewQueueVersion,
  staffPanelsReviewQueueRowsVersion,
  staffReviewQueuePerformanceVersion,
  staffBulkModerationVersion,
  staffBulkGateTightenVersion,
  staffBulkGateTightenV2Version,
  staffBulkGatePositiveVersion,
  staffBulkGateRound4Version,
  staffSuppressedSourcesRegistryVersion,
  studentSupplyGateVersion,
  staffReviewQueuePanelRetryVersion,
  listingConfirmationsRedesignVersion,
  listPropertyDescLiveTranslateVersion,
  aboutPageFullCopyVersion,
  aboutPageVisualRefineVersion,
  aboutCtaPrimaryVersion,
  aboutHeroContrastFixVersion,
  aboutLandStepsVersion,
  socialImportTilesVersion
];
let cachedIndexHtml = null;
let countryAppAssetCache = null;
const publicHtmlCache = new Map();
const textAssetCache = new Map();
const TEXT_ASSET_CACHE_MAX_ENTRIES = 40;
const TEXT_ASSET_CACHE_MAX_BYTES = 12 * 1024 * 1024;
let textAssetCacheBytes = 0;
const PUBLIC_HTML_CACHE_MAX_ENTRIES = Math.max(
  4,
  Math.min(64, Number(process.env.PUBLIC_HTML_CACHE_MAX_ENTRIES || 16) || 16)
);
const PUBLIC_HTML_CACHE_MAX_BYTES = 8 * 1024 * 1024;
let publicHtmlCacheBytes = 0;
const PUBLIC_HTML_WARMUP_PATHS = [
  '/',
  '/sitemap.xml',
  '/for-sale',
  '/to-rent',
  '/land',
  '/commercial',
  '/student-accommodation'
];
const PUBLIC_INVENTORY_WARMUP_PATHS = [
  '/api/properties?status=approved&public_only=1&limit=1&page=1&include_summary=1',
  '/api/properties/search?search=Kira',
  '/api/properties?status=approved&public_only=1&limit=8&page=1&include_summary=0',
  '/api/properties?status=approved&public_only=1&listing_type=sale&limit=8&page=1&include_summary=0',
  '/api/properties?status=approved&public_only=1&listing_type=rent&limit=8&page=1&include_summary=0',
  '/api/properties/search?status=approved&public_only=1&listing_type=sale&limit=24&page=1&sort=price_desc',
  '/api/properties/search?status=approved&public_only=1&listing_type=rent&limit=24&page=1&sort=price_asc',
  '/api/properties/search?status=approved&public_only=1&listing_type=land&limit=24&page=1&sort=price_desc',
  '/api/properties/search?status=approved&public_only=1&listing_type=commercial&limit=24&page=1&sort=price_desc',
  '/api/properties?status=approved&featured=true&limit=12&page=1&public_only=1&sort=featured&include_summary=0'
];
// The warmup traverses several database-backed routes. Running it every 45
// seconds kept the single production instance permanently busy and delayed
// real category searches behind its own refresh traffic.
const PUBLIC_CACHE_WARMUP_INTERVAL_MS = 4 * 60 * 1000;
const PUBLIC_CACHE_WARMUP_REQUEST_TIMEOUT_MS = 5000;
const PUBLIC_CACHE_WARMUP_LOAD_SHED_MARKER = 'k32-launch-traffic-load-shed-20260805';
const PUBLIC_CACHE_WARMUP_OPT_IN_MARKER = 'k32-launch-warmup-opt-in-20260805';
const PUBLIC_CACHE_WARMUP_USER_AGENT = 'makaug-public-inventory-cache-warmup';
const PUBLIC_CACHE_WARMUP_ENABLED = String(process.env.PUBLIC_INVENTORY_CACHE_WARMUP || 'false').toLowerCase() === 'true';
let publicCacheWarmupInFlight = false;

function addPublicCacheRefreshParam(pathName) {
  if (!String(pathName || '').startsWith('/api/properties')) return pathName;
  return `${pathName}${pathName.includes('?') ? '&' : '?'}cache_refresh=1`;
}

async function warmPublicCache(baseUrl) {
  if (!PUBLIC_CACHE_WARMUP_ENABLED || typeof fetch !== 'function') return;
  for (const pathName of [...PUBLIC_HTML_WARMUP_PATHS, ...PUBLIC_INVENTORY_WARMUP_PATHS]) {
    const requestPath = addPublicCacheRefreshParam(pathName);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), PUBLIC_CACHE_WARMUP_REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${baseUrl}${requestPath}`, {
        headers: { 'User-Agent': PUBLIC_CACHE_WARMUP_USER_AGENT },
        signal: controller.signal
      });
      logger.info('Public cache warmup completed', {
        path: pathName,
        status: response.status,
        cache: response.headers.get('x-makaug-properties-cache') || null,
        marker: PUBLIC_CACHE_WARMUP_LOAD_SHED_MARKER
      });
      await response.arrayBuffer();
    } catch (error) {
      logger.warn('Public cache warmup failed', {
        path: pathName,
        error: error.message
      });
    } finally {
      clearTimeout(timeout);
    }
  }
}

function schedulePublicCacheWarmup(baseUrl) {
  if (!PUBLIC_CACHE_WARMUP_ENABLED) {
    logger.info('Public cache warmup disabled; real requests have priority', {
      marker: PUBLIC_CACHE_WARMUP_OPT_IN_MARKER
    });
    return;
  }
  const run = () => {
    if (publicCacheWarmupInFlight) return;
    publicCacheWarmupInFlight = true;
    warmPublicCache(baseUrl)
      .catch((error) => {
        logger.warn('Public cache warmup crashed', { error: error.message });
      })
      .finally(() => {
        publicCacheWarmupInFlight = false;
      });
  };
  setTimeout(run, 1000);
  const interval = setInterval(run, PUBLIC_CACHE_WARMUP_INTERVAL_MS);
  if (typeof interval.unref === 'function') interval.unref();
}
const PUBLIC_HTML_CACHE_CONTROL = isProduction
  ? 'no-cache, max-age=0, must-revalidate'
  : 'no-store';
// Cloudflare caches on these headers, so "immutable" is only promised when the
// URL changes with the content: a ?v= query or a content hash in the file name.
// Everything else may change in place and gets one hour.
const VERSIONED_STATIC_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const UNVERSIONED_STATIC_CACHE_CONTROL = 'public, max-age=3600';
const EMAIL_ASSET_CACHE_CONTROL = 'public, max-age=31536000';
function isEmailAssetUrl(url = '') {
  const pathname = String(url || '').split('?')[0];
  return pathname === '/assets/email' || pathname.startsWith('/assets/email/');
}
const CONTENT_HASH_FILENAME_PATTERN = /[.-][a-f0-9]{8,}\.[a-z0-9]+$/i;
function isVersionedStaticUrl(url = '') {
  const raw = String(url || '');
  const [pathname, query = ''] = raw.split('?');
  if (/(?:^|&)v=[^&]+/.test(query)) return true;
  return CONTENT_HASH_FILENAME_PATTERN.test(pathname || '');
}
function staticCacheControlForUrl(url = '') {
  return isVersionedStaticUrl(url) ? VERSIONED_STATIC_CACHE_CONTROL : UNVERSIONED_STATIC_CACHE_CONTROL;
}

function appendVaryHeader(res, value) {
  const next = String(value || '').trim();
  if (!next) return;
  const existing = res.getHeader('Vary');
  if (!existing) {
    res.setHeader('Vary', next);
    return;
  }
  const values = String(existing)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (values.includes('*')) return;
  if (!values.some((item) => item.toLowerCase() === next.toLowerCase())) {
    values.push(next);
  }
  res.setHeader('Vary', values.join(', '));
}

function acceptsContentEncoding(req, encoding) {
  const header = String(req.headers['accept-encoding'] || '');
  return header.split(',').some((part) => {
    const [name, ...params] = part.trim().toLowerCase().split(';').map((item) => item.trim());
    if (name !== encoding && name !== '*') return false;
    const q = params.find((item) => item.startsWith('q='));
    return !q || Number(q.slice(2)) !== 0;
  });
}

function preferredContentEncoding(req) {
  if (acceptsContentEncoding(req, 'br')) return 'br';
  if (acceptsContentEncoding(req, 'gzip')) return 'gzip';
  return '';
}

const SYNC_COMPRESS_MAX_BYTES = 128 * 1024;

function compressBody(body, encoding) {
  if (!body || body.length > SYNC_COMPRESS_MAX_BYTES) return null;
  if (encoding === 'br') {
    return zlib.brotliCompressSync(body, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 5
      }
    });
  }
  if (encoding === 'gzip') {
    return zlib.gzipSync(body, { level: 6 });
  }
  return body;
}

function rememberTextAsset(filePath, entry) {
  if (textAssetCache.has(filePath)) {
    textAssetCacheBytes -= textAssetCache.get(filePath).size || 0;
    textAssetCache.delete(filePath);
  }
  textAssetCache.set(filePath, entry);
  textAssetCacheBytes += entry.size || 0;
  while (
    textAssetCache.size > 1
    && (textAssetCache.size > TEXT_ASSET_CACHE_MAX_ENTRIES || textAssetCacheBytes > TEXT_ASSET_CACHE_MAX_BYTES)
  ) {
    const oldest = textAssetCache.keys().next().value;
    if (!oldest || oldest === filePath) break;
    const dropped = textAssetCache.get(oldest);
    textAssetCache.delete(oldest);
    textAssetCacheBytes -= dropped?.size || 0;
  }
}

function readCachedTextAsset(filePath, { compress = true } = {}) {
  const stat = fs.statSync(filePath);
  const cached = textAssetCache.get(filePath);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    if (compress && !cached.compressed) {
      cached.compressed = {
        br: compressBody(cached.body, 'br'),
        gzip: compressBody(cached.body, 'gzip')
      };
    }
    textAssetCache.delete(filePath);
    textAssetCache.set(filePath, cached);
    return cached;
  }
  const body = fs.readFileSync(filePath);
  const entry = {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    body,
    etag: `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`,
    lastModified: stat.mtime.toUTCString(),
    compressed: compress ? {
      br: compressBody(body, 'br'),
      gzip: compressBody(body, 'gzip')
    } : null
  };
  rememberTextAsset(filePath, entry);
  return entry;
}

function readCountryAppAsset() {
  const source = readCachedTextAsset(appJsPath, { compress: false });
  if (
    countryAppAssetCache
    && countryAppAssetCache.sourceEtag === source.etag
    && countryAppAssetCache.countryCode === ACTIVE_COUNTRY_CODE
  ) return countryAppAssetCache;

  const body = Buffer.from(applyCountryJavaScript(source.body.toString('utf8'), ACTIVE_COUNTRY_CODE), 'utf8');
  countryAppAssetCache = {
    sourceEtag: source.etag,
    countryCode: ACTIVE_COUNTRY_CODE,
    body,
    etag: `W/"${ACTIVE_COUNTRY_CODE.toLowerCase()}-${runtimeBundleVersion()}"`,
    lastModified: source.lastModified
  };
  return countryAppAssetCache;
}

function sendBufferResponse(req, res, body, options = {}) {
  const source = Buffer.isBuffer(body) ? body : Buffer.from(String(body || ''), 'utf8');
  const {
    contentType = 'text/plain; charset=utf-8',
    cacheControl = 'no-store',
    etag = '',
    lastModified = '',
    compressed = null,
    dynamicCompression = true
  } = options;

  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', cacheControl);
  if (etag) res.setHeader('ETag', etag);
  if (lastModified) res.setHeader('Last-Modified', lastModified);
  appendVaryHeader(res, 'Accept-Encoding');

  if (req.fresh) {
    return res.status(304).end();
  }

  const encoding = preferredContentEncoding(req);
  let output = source;
  if (encoding && source.length >= 1024 && source.length <= SYNC_COMPRESS_MAX_BYTES) {
    const candidate = compressed?.[encoding] || (dynamicCompression ? compressBody(source, encoding) : null);
    if (candidate && candidate.length < source.length) {
      output = candidate;
      res.setHeader('Content-Encoding', encoding);
    }
  }

  res.setHeader('Content-Length', String(output.length));
  if (req.method === 'HEAD') {
    return res.end();
  }
  return res.end(output);
}

function sendTextResponse(req, res, html, options = {}) {
  html = injectVibeCitySkinTags(html, {
    pathname: req.path || (req.originalUrl || req.url || ''),
    search: req.originalUrl || req.url || '',
    env: process.env
  });
  html = injectTributeTakeoverTags(html, {
    pathname: req.path || (req.originalUrl || req.url || ''),
    search: req.originalUrl || req.url || '',
    env: process.env
  });
  html = injectHreflangAlternates(html);
  // Company name, registration number and registered office as visible footer
  // text on every page that carries the site footer (Google Ads appeal, 1 Jan 2027).
  html = injectCompanyIdentityFooter(html);
  let cacheControl = options.cacheControl;
  let edgeCacheable = false;
  if (cacheControl === PUBLIC_HTML_CACHE_CONTROL && isProduction && res.statusCode === 200 && !res.locals?.publicHtmlDegraded) {
    // Public SSR pages: shared caches may keep an anonymous, cookie-less GET
    // for 5 minutes. Anything carrying auth is private; other cookies keep the
    // default (revalidate every time).
    const decision = publicHtmlResponseCache.cacheDecision(req);
    if (decision === 'private') cacheControl = publicHtmlResponseCache.PRIVATE_CACHE_CONTROL;
    if (decision === 'edge') {
      cacheControl = publicHtmlResponseCache.EDGE_CACHE_CONTROL;
      edgeCacheable = true;
    }
  }
  if (edgeCacheable) {
    res.setHeader('CDN-Cache-Control', publicHtmlResponseCache.EDGE_CACHE_CONTROL);
    res.removeHeader('Surrogate-Control');
    if (req.publicHtmlCacheKey) {
      const extra = {};
      for (const [name, value] of Object.entries(res.getHeaders())) {
        if (/^x-(?:robots-tag|makaug-)/i.test(name)) extra[name] = value;
      }
      publicHtmlResponseCache.set(req.publicHtmlCacheKey, { html: String(html || ''), headers: extra });
    }
  } else {
    res.setHeader('CDN-Cache-Control', 'no-store');
    res.setHeader('Surrogate-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
  const tributeHtml = isTributeCrawlerUA(req.headers['user-agent'])
    ? stripTributeTakeoverTags(html)
    : html;
  return sendBufferResponse(req, res, Buffer.from(String(tributeHtml || ''), 'utf8'), {
    contentType: 'text/html; charset=utf-8',
    dynamicCompression: false,
    ...options,
    cacheControl
  });
}

function applyCaptureHelperUsabilityIndexPatch(html) {
  if (!html) return html;
  const missingSuffixes = publicAppVersionSuffixes.filter((version) => !html.includes(version));
  if (!missingSuffixes.length) return html;
  const suffix = missingSuffixes.map((version) => `-${version}`).join('');
  return html.replace(
    /(window\.__makaugReleaseMarkers\s*=\s*")([^"]+)(")/,
    `$1$2${suffix}$3`
  );
}

// tailwind.css is served with a 1-year immutable cache, so its URL must change
// whenever its content does, or browsers keep an old copy that lacks new classes.
let tailwindCssVersion = '';
function tailwindCssCacheKey() {
  if (tailwindCssVersion) return tailwindCssVersion;
  try {
    const body = require('fs').readFileSync(require('path').join(__dirname, 'assets', 'tailwind.css'));
    tailwindCssVersion = require('crypto').createHash('sha1').update(body).digest('hex').slice(0, 12);
  } catch (_error) {
    tailwindCssVersion = String(runtimeBundleVersion()).slice(0, 12) || 'v1';
  }
  return tailwindCssVersion;
}

// Local scripts and stylesheets referenced from index.html are cached for a
// year once they carry ?v=, so the version is the file's own content hash:
// a hand-written ?v= label that nobody bumps can never pin a stale file.
// makaug-app.js keeps its runtime bundle version (set elsewhere).
const localAssetHashCache = new Map();
function localAssetContentHash(urlPath = '') {
  if (localAssetHashCache.has(urlPath)) return localAssetHashCache.get(urlPath);
  let hash = '';
  try {
    const relative = String(urlPath).replace(/^\/+/, '');
    if (!/^(assets|config)\//.test(relative) || relative.includes('..')) return '';
    const body = fs.readFileSync(path.join(staticRoot, relative));
    hash = require('crypto').createHash('sha1').update(body).digest('hex').slice(0, 12);
  } catch (_error) {
    hash = '';
  }
  localAssetHashCache.set(urlPath, hash);
  return hash;
}
function versionLocalAssetUrls(html) {
  return String(html || '').replace(
    /(")(\/(?:assets|config)\/[^"?#\s]+\.(?:js|css))(?:\?v=[^"#\s]*)?(")/g,
    (match, before, urlPath, after) => {
      if (/\/assets\/makaug-(app|admin)\.js$/.test(urlPath)) return match;
      const hash = localAssetContentHash(urlPath);
      return hash ? `${before}${urlPath}?v=${hash}${after}` : match;
    }
  );
}

function injectRuntimeBundleVersion(html) {
  if (!html) return html;
  const version = JSON.stringify(runtimeBundleVersion());
  html = html.replace('href="/assets/tailwind.css"', `href="/assets/tailwind.css?v=${tailwindCssCacheKey()}"`);
  html = versionLocalAssetUrls(html);
  return html.replace(
    'window.__makaugAppVersion = "__MAKAUG_BUNDLE_VERSION__";',
    `window.__makaugAppVersion = ${version};\n    document.documentElement.dataset.makaugAppVersion = window.__makaugAppVersion;`
  );
}

function injectRuntimeMetaPixelId(html) {
  if (!html) return html;
  const configuredId = String(process.env.META_PIXEL_ID || '').trim();
  const pixelId = /^\d{6,24}$/.test(configuredId) ? configuredId : '';
  return html.replace(
    'window.__makaugMetaPixelId = "__MAKAUG_META_PIXEL_ID__";',
    `window.__makaugMetaPixelId = ${JSON.stringify(pixelId)};`
  );
}


function injectPublishedPricing(html) {
  const payload = JSON.stringify(publishedPricing()).replace(/</g, '\\u003c');
  const tag = `<script>window.MAKAUG_PRICING=${payload};</script>`;
  return String(html || '').replace('</head>', `${tag}</head>`);
}

function readIndexHtml() {
  if (isProduction && cachedIndexHtml) return cachedIndexHtml;
  const patchedHtml = applyCaptureHelperUsabilityIndexPatch(fs.readFileSync(indexPath, 'utf8'));
  const html = injectPublishedPricing(injectAboutCommercialProducts(injectRuntimeMetaPixelId(injectRuntimeBundleVersion(patchedHtml))));
  if (isProduction) cachedIndexHtml = html;
  return html;
}

// The hero photo is only above the fold on the homepage; preloading it with
// fetchpriority=high on every other page competed with that page's own LCP.
function applyHomeHeroPreload(html, normalizedPath = '/') {
  if (normalizedPath === '/' || normalizedPath === '/index.html') return html;
  return String(html || '').replace(/\s*<link rel="preload" as="image"[^>]*data-home-hero-preload[^>]*>/g, '');
}

// Short Term's scoped styles do not affect other public pages. Keep fetching
// them for later SPA navigation without holding those pages' first paint.
function applyShortTermStylesheetLoading(html, pathname = '/') {
  const normalizedPath = String(pathname || '/').split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  if (/^\/short-term(?:\/|$)/i.test(normalizedPath)) return html;
  const source = String(html || '');
  if (source.includes('data-short-term-style-deferred')) return source;
  return source.replace(
    /<link\b(?=[^>]*\brel=["']stylesheet["'])(?=[^>]*\bhref=["']\/assets\/short-term\.css(?:\?[^"']*)?["'])[^>]*>/i,
    (stylesheet) => {
      const preload = stylesheet
        .replace(/\brel=(["'])stylesheet\1/i, 'rel="preload"')
        .replace(/\s*\/?>$/, ' as="style" onload="this.onload=null;this.rel=\'stylesheet\'" data-short-term-style-deferred="1">');
      return `${preload}<noscript>${stylesheet}</noscript>`;
    }
  );
}

// Keep the first public layout when the font arrives late on a slow connection.
// Fast/cached loads can still use Jakarta; review desks retain the index policy.
function applyPublicFontDisplayOptional(html) {
  return String(html || '').replace(/<link\b[^>]*>/gi, (link) => link.replace(
    /\bhref=(["'])(https:\/\/fonts\.googleapis\.com\/css2\?[^"']+)\1/i,
    (attribute, quote, url) => {
      if (!/[?&](?:amp;)?family=Plus\+Jakarta\+Sans(?=[:&]|$)/i.test(url)) return attribute;
      const stableUrl = url.replace(/([?&](?:amp;)?display=)swap(?=&|#|$)/i, '$1optional');
      return `href=${quote}${stableUrl}${quote}`;
    }
  ));
}

// C16: GA4 is in the server HTML <head> on every public page (it used to load
// only after /api/analytics/config answered, so early bounces were lost). One
// loader, anonymize_ip, one page_view; the SPA sees window.__MAKAUG_GA_SSR and
// doesn't load a second copy. Never on /admin or /staff pages.
const GA4_ID_PATTERN = /^G-[A-Z0-9]{4,20}$/;
function ga4HeadSnippet(measurementId) {
  const id = String(measurementId || '').trim();
  if (!GA4_ID_PATTERN.test(id)) return '';
  return `<script async src="https://www.googletagmanager.com/gtag/js?id=${id}" data-ga-id="${id}"></script>`
    + `<script data-ga-ssr="1">window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;`
    + `window.__MAKAUG_GA_SSR=${JSON.stringify(id)};gtag('js',new Date());gtag('config',${JSON.stringify(id)},{anonymize_ip:true});</script>`;
}

function injectGa4HeadTag(html, basePath = '/') {
  if (/^\/(?:admin|staff-dashboard|staff|king)(?:\/|$)/.test(String(basePath || '/'))) return html;
  if (String(html).includes('data-ga-ssr="1"') || String(html).includes('data-google-ads-id=')) return html;
  // Google Ads tag slot (Google Ads appeal, 1 Jan 2027). The AW- conversion ID
  // comes from GOOGLE_ADS_ID. Empty or invalid: nothing is rendered. When GA4 is
  // on the page, the Ads ID is configured on the same gtag loader (no second
  // gtag.js download); only if GA4 is off does the slot load gtag.js itself.
  const adsRaw = String(process.env.GOOGLE_ADS_ID || '').trim().toUpperCase();
  const adsId = /^AW-[0-9]{6,20}$/.test(adsRaw) ? adsRaw : '';
  const snippet = ga4HeadSnippet(process.env.GA4_MEASUREMENT_ID);
  let tags = snippet;
  if (adsId && snippet) {
    tags = snippet.replace(/<\/script>$/, `gtag('config',${JSON.stringify(adsId)});</script>`)
      .replace('data-ga-ssr="1">', `data-ga-ssr="1" data-google-ads-id="${adsId}">`);
  } else if (adsId) {
    tags = `<script async src="https://www.googletagmanager.com/gtag/js?id=${adsId}" data-google-ads-id="${adsId}"></script>`
      + `<script data-google-ads-loader="1">window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=window.gtag||gtag;`
      + `gtag('js',new Date());gtag('config',${JSON.stringify(adsId)});</script>`;
  }
  if (!tags) return html;
  return String(html).replace(/<\/head>/i, `${tags}</head>`);
}

// Travelpayouts Drive loader. Off unless TRAVELPAYOUTS_DRIVE_ENABLED is on.
// Project id is TRAVELPAYOUTS_DRIVE_PROJECT_ID, or 581854. Public pages only;
// admin and staff documents are skipped. Affiliate links do not use this script.
function injectTravelpayoutsDriveHeadTag(html, basePath = '/') {
  if (/^\/(?:admin|staff-dashboard|staff|king)(?:\/|$)/.test(String(basePath || '/'))) return html;
  const tag = travelpayoutsAffiliate.drivePublicHeadTag(process.env);
  if (!tag) return html;
  const src = travelpayoutsAffiliate.driveScriptSrc(travelpayoutsAffiliate.driveProjectId(process.env));
  if (String(html).includes(src)) return html;
  return String(html).replace(/<\/head>/i, `${tag}</head>`);
}

function renderPublicHtml(pathname) {
  const rawPath = pathname || '/';
  const basePath = String(rawPath).split('?')[0].split('#')[0] || '/';
  const normalizedBasePath = basePath.length > 1 ? basePath.replace(/\/+$/, '') : basePath;
  const key = normalizedBasePath === '/login' ? rawPath : normalizedBasePath;
  if (isProduction && publicHtmlCache.has(key)) {
    const cached = publicHtmlCache.get(key);
    // Refresh insertion order so the first entry is always the least recently used.
    publicHtmlCache.delete(key);
    publicHtmlCache.set(key, cached);
    return cached;
  }
  let rendered = sanitizePublicHtml(readIndexHtml(), { pathname: rawPath });
  if (process.env.SHARED_CORE_PHASE1_ENABLED !== 'false') {
    rendered = applyCountryHtml(rendered, ACTIVE_COUNTRY_CODE, { homepage: normalizedBasePath === '/' });
  }
  rendered = applyHarvestPublicSubmissionVisibility(rendered);
  rendered = injectShortTermRuntimeConfig(applyShortTermVisibility(rendered));
  rendered = applyHomeHeroPreload(rendered, normalizedBasePath);
  rendered = applyShortTermStylesheetLoading(rendered, normalizedBasePath);
  rendered = applyPublicFontDisplayOptional(rendered);
  rendered = inlinePublicFontFaces(rendered, {
    preloadMedia: ACTIVE_COUNTRY_CODE === 'UG'
      && (normalizedBasePath === '/' || normalizedBasePath === '/index.html')
      ? '(min-width: 768px)' : ''
  });
  rendered = inlinePublicCoreStylesheets(rendered);
  rendered = injectGa4HeadTag(rendered, normalizedBasePath);
  rendered = injectTravelpayoutsDriveHeadTag(rendered, normalizedBasePath);
  rendered = patchStructuredData(rendered, null);
  if (isProduction) {
    const size = Buffer.byteLength(rendered);
    if (publicHtmlCache.has(key)) publicHtmlCacheBytes -= Buffer.byteLength(publicHtmlCache.get(key) || '');
    if (size <= PUBLIC_HTML_CACHE_MAX_BYTES) {
      publicHtmlCache.set(key, rendered);
      publicHtmlCacheBytes += size;
      while (
        (publicHtmlCache.size > PUBLIC_HTML_CACHE_MAX_ENTRIES || publicHtmlCacheBytes > PUBLIC_HTML_CACHE_MAX_BYTES)
        && publicHtmlCache.size
      ) {
        const oldestKey = publicHtmlCache.keys().next().value;
        if (oldestKey === undefined) break;
        publicHtmlCacheBytes -= Buffer.byteLength(publicHtmlCache.get(oldestKey) || '');
        publicHtmlCache.delete(oldestKey);
      }
      if (publicHtmlCacheBytes < 0) publicHtmlCacheBytes = 0;
    }
  }
  return rendered;
}

function escapeMetaContent(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function absolutePublicUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  const base = String(process.env.PUBLIC_SITE_URL || process.env.PUBLIC_BASE_URL || process.env.APP_BASE_URL || ACTIVE_TENANT.domain).replace(/\/+$/, '');
  return `${base}${raw.startsWith('/') ? '' : '/'}${raw}`;
}

function patchMetaTag(html, propertyName, content) {
  const safeContent = escapeMetaContent(content);
  const safeName = escapeMetaContent(propertyName);
  const escapedName = propertyName.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
  const attribute = propertyName.startsWith('og:') ? 'property' : 'name';
  const replacement = `<meta ${attribute}="${safeName}" content="${safeContent}">`;
  const tagPattern = new RegExp(`<meta\\b(?=[^>]*(?:property|name)=["']${escapedName}["'])[^>]*>`, 'i');
  if (tagPattern.test(html)) return html.replace(tagPattern, () => replacement);
  return html.replace('</head>', () => `  ${replacement}\n</head>`);
}

function patchDocumentTitle(html, title) {
  const replacement = `<title>${escapeMetaContent(title)}</title>`;
  return /<title>[^<]*<\/title>/i.test(html)
    ? html.replace(/<title>[^<]*<\/title>/i, () => replacement)
    : html.replace('</head>', () => `  ${replacement}\n</head>`);
}

function patchCanonicalLink(html, canonical) {
  const replacement = `<link rel="canonical" href="${escapeMetaContent(canonical)}">`;
  return /<link\b(?=[^>]*rel=["']canonical["'])[^>]*>/i.test(html)
    ? html.replace(/<link\b(?=[^>]*rel=["']canonical["'])[^>]*>/i, () => replacement)
    : html.replace('</head>', () => `  ${replacement}\n</head>`);
}

function patchStructuredData(html, structuredData) {
  const pattern = /<script\b(?=[^>]*id=["']makaug-route-structured-data["'])[^>]*>([\s\S]*?)<\/script>/i;
  const existing = html.match(pattern);
  const data = mergePublicOrganizationSchema(structuredData || (existing ? JSON.parse(existing[1]) : null));
  if (!data) return html;
  const payload = JSON.stringify(data).replace(/</g, '\\u003c');
  const replacement = `<script type="application/ld+json" id="makaug-route-structured-data">${payload}</script>`;
  return pattern.test(html)
    ? html.replace(pattern, () => replacement)
    : html.replace('</head>', () => `  ${replacement}\n</head>`);
}

function patchPublicPageSeoMeta(html, meta = {}) {
  let patched = patchDocumentTitle(html, meta.title);
  patched = patchMetaTag(patched, 'description', meta.description);
  if (Number.isFinite(Number(meta.count))) {
    patched = patchMetaTag(patched, 'makaug:listing-count', String(meta.count));
  }
  patched = patchCanonicalLink(patched, meta.canonical);
  patched = patchMetaTag(patched, 'og:type', meta.ogType || 'website');
  patched = patchMetaTag(patched, 'og:title', meta.title);
  patched = patchMetaTag(patched, 'og:description', meta.description);
  patched = patchMetaTag(patched, 'og:url', meta.canonical);
  patched = patchMetaTag(patched, 'og:image', meta.image);
  if (meta.image) {
    patched = patchMetaTag(patched, 'og:image:width', String(meta.imageWidth || 1200));
    patched = patchMetaTag(patched, 'og:image:height', String(meta.imageHeight || 630));
    if (meta.imageAlt) patched = patchMetaTag(patched, 'og:image:alt', meta.imageAlt);
  }
  patched = patchMetaTag(patched, 'twitter:title', meta.title);
  patched = patchMetaTag(patched, 'twitter:description', meta.description);
  patched = patchMetaTag(patched, 'twitter:image', meta.image);
  patched = patchMetaTag(patched, 'twitter:card', 'summary_large_image');
  return patchStructuredData(patched, meta.structuredData);
}

function patchListingOpenGraphMeta(html, meta = {}) {
  return patchPublicPageSeoMeta(html, meta);
}

function requestShareLang(req) {
  const queryLang = req && req.query ? req.query.lang : '';
  if (queryLang) return normalizeShareLang(queryLang);
  const cookies = parseCookies(req && req.headers ? req.headers.cookie : '');
  return normalizeShareLang(cookies.makaug_lang || 'en');
}

const FRANCIS_ISABIRYE_AGENT_ID = '5674f6cb-37a0-4e1e-904f-06e03ec401ab';
const AGENT_SHARE_PREVIEW_VERSION = 'preview-v2';
const AGENT_SHARE_PREMIUM_PREVIEW_VERSION = 'preview-v3';
const AGENT_SHARE_BRAND_PREVIEW_VERSION = 'preview-v4';

const shuffleDecks = require('./services/shuffleDeckService');
const { renderDeckPage, deckMeta } = require('./services/shuffleDeckPage');
const agentPublicProfile = require('./services/agentPublicProfileService');
const { agentIdOnFileSql, publicAgentProfileVisible } = require('./services/publicAgentEligibilityService');
const { basicAgentProfileVisible } = require('./services/agentBasicProfile');
const { lookupAgentByShortSlug } = require('./services/agentShortLink');

async function loadPublicAgentOpenGraphMeta(agentId, options = {}) {
  const safeId = String(agentId || '').trim();
  if (!safeId) return null;
  const result = await db.query(
    `SELECT
       a.id,
       a.full_name,
       a.company_name,
       a.bio,
       a.email,
       a.user_id,
       a.licence_number,
       a.profile_photo_url,
       a.specializations,
       a.districts_covered,
       a.verification_reason,
       a.status,
       ${agentIdOnFileSql('a')} AS identity_document_stored,
       (
         SELECT COUNT(*)::int
         FROM properties p
         WHERE p.agent_id = a.id
           AND p.status = 'approved'
       ) + (
         SELECT COUNT(*)::int
         FROM off_plan_developments d
         WHERE d.source_agent_id = a.id
           AND d.status = 'published'
           AND (d.verification_status = 'verified' OR (d.verification_status = 'partially_verified' AND d.extra_fields->>'public_preview_approved' = 'true'))
       ) AS approved_listing_count
     FROM agents a
     WHERE a.id::text = $1
     LIMIT 1`,
    [safeId]
  );
  const row = result.rows[0];
  const full = Boolean(row) && publicAgentProfileVisible(row);
  const basic = Boolean(row) && !full && basicAgentProfileVisible(row);
  if (!full && !basic) return null;
  const name = String(row.full_name || row.company_name || 'MakaUG property agent').trim();
  const profilePath = `/agents/${encodeURIComponent(row.id)}`;
  const specializations = Array.isArray(row.specializations)
    ? row.specializations.map((value) => String(value || '').trim()).filter(Boolean).slice(0, 3)
    : [];
  const isSharePreview = Boolean(options.previewVersion) || options.approvedShare === true;
  let publicSummary = null;
  if (!isSharePreview) {
    try {
      publicSummary = await agentPublicProfile.loadAgentPublicSummary(db, row);
    } catch (error) {
      logger.warn('Agent profile summary unavailable for meta', { message: error.message });
    }
  }
  const description = publicSummary?.listings_counted
    ? agentPublicProfile.agentSummaryDescription(publicSummary, name)
    : specializations.length
      ? `${specializations.join(' - ')}. Review my property profile on makaug.com.`
      : 'Review my property profile on makaug.com.';
  const isFrancis = String(row.id) === FRANCIS_ISABIRYE_AGENT_ID;
  const isBrandFrancisPreview = isFrancis
    && options.previewVersion === AGENT_SHARE_BRAND_PREVIEW_VERSION;
  const isPremiumFrancisPreview = isFrancis
    && options.previewVersion === AGENT_SHARE_PREMIUM_PREVIEW_VERSION;
  const isApprovedFrancisShare = isFrancis
    && (options.approvedShare === true || options.previewVersion === AGENT_SHARE_PREVIEW_VERSION);
  const image = isBrandFrancisPreview
    ? absolutePublicUrl('/assets/marketing/francis-isabirye-agent-share-v4.png')
    : isPremiumFrancisPreview
      ? absolutePublicUrl('/assets/marketing/francis-isabirye-agent-share-v3.png')
      : isApprovedFrancisShare
        ? absolutePublicUrl('/assets/marketing/francis-isabirye-agent-share-v2.png')
        : absolutePublicUrl(shareImagePath('agent', row.id, options.lang));
  const title = isBrandFrancisPreview
    ? `${name} | Uganda property agent on MakaUG`
    : isPremiumFrancisPreview
      ? `${name} | Approved property agent on MakaUG`
      : `${name} | Property agent on MakaUG`;
  const shareDescription = isBrandFrancisPreview
    ? `Explore ${name}'s property profile and listings on makaug.com.`
    : isPremiumFrancisPreview
      ? `View ${name}'s live property profile and current listings on makaug.com.`
      : description;
  return {
    title,
    description: shareDescription,
    image,
    imageAlt: shareCardAlt('agent', options.lang, { agentName: name }),
    canonical: absolutePublicUrl(profilePath),
    ogType: 'profile',
    structuredData: {
      '@context': 'https://schema.org',
      '@type': 'RealEstateAgent',
      name,
      description: String(
        (publicSummary && agentPublicProfile.localizedPublicBio(publicSummary, options.lang))
        || publicSummary?.about_text
        || row.bio
        || shareDescription
      ).trim(),
      url: absolutePublicUrl(profilePath),
      image,
      areaServed: publicSummary?.districts?.length
        ? publicSummary.districts.map((district) => ({ '@type': 'AdministrativeArea', name: `${district}, Uganda` }))
        : 'Uganda'
    }
  };
}

app.get([
  '/student-accommodation/university/:universitySlug',
  '/hostels/:universitySlug',
  '/commercial/:transactionSlug/:locationSlug',
  '/for-sale/:locationSlug/:facetSlug',
  '/to-rent/:locationSlug/:facetSlug',
  '/land/:locationSlug/:facetSlug',
  '/commercial/:locationSlug/:facetSlug'
], async (req, res, next) => {
  try {
    res.set('X-makaug-Public-Sanitized', '1');
    const landing = resolvePublicSeoLanding(req.path);
    if (!landing) {
      res.set('X-Robots-Tag', 'noindex, noarchive');
      return res.status(404).send('Property landing page not found');
    }
    if (landing.kind === 'university-alias' || req.path !== landing.canonicalPath) {
      return res.redirect(301, landing.canonicalPath);
    }
    let snapshot = null;
    try {
      snapshot = await loadPublicSeoInventorySnapshot(db);
    } catch (error) {
      res.locals.publicHtmlDegraded = true; // never share-cache a degraded page
      logger.warn('Facet SEO is continuing without its cached inventory snapshot', { path: req.path, message: error.message });
    }
    let listings = [];
    try {
      listings = await loadPublicSeoListings(db, {
        categoryKey: landing.categoryKey,
        location: landing.location || null,
        facet: landing.facet || null,
        facetSlug: landing.facetSlug || '',
        university: landing.university || null,
        limit: 24
      });
    } catch (error) {
      res.locals.publicHtmlDegraded = true; // never share-cache a degraded page
      logger.warn('Facet SEO is continuing without server-rendered cards', { path: req.path, message: error.message });
    }
    const count = listings.length ? Number(listings[0].seo_total || listings.length) : 0;
    const meta = publicSeoLandingMeta(landing, snapshot, absolutePublicUrl('/'), { count, listings, page: req.query.page });
    let html = renderPublicHtml(req.originalUrl || req.url || req.path);
    const renderedSeo = renderCategorySeoHtml(html, {
      meta,
      snapshot,
      listings,
      siblingLinks: siblingFacetLinks(snapshot, landing),
      baseUrl: absolutePublicUrl('/')
    });
    html = patchPublicPageSeoMeta(renderedSeo.html, {
      ...meta,
      structuredData: renderedSeo.structuredData
    });
    if (count < SEO_FACET_MIN_LISTINGS) {
      html = patchMetaTag(html, 'robots', 'noindex,follow');
      res.set('X-Robots-Tag', 'noindex, follow');
    }
    res.set('X-makaug-SEO-Facet', landing.kind);
    res.set('X-makaug-SEO-Listings', String(count));
    return sendTextResponse(req, res, html, { cacheControl: PUBLIC_HTML_CACHE_CONTROL });
  } catch (error) {
    return next(error);
  }
});

function uniqueLocationForBareSlug(slug = '') {
  const normalized = slugifySeoPart(slug);
  if (!normalized) return null;
  const matches = canonicalLocationOptions().filter((location) => (
    slugifySeoPart(location.location) === normalized
    || (location.level === 'district' && slugifySeoPart(location.district) === normalized)
  ));
  const district = matches.find((location) => location.level === 'district');
  if (district) return district;
  return matches.length === 1 ? matches[0] : null;
}

app.get(Object.values(CATEGORY_SEO).flatMap((config) => [config.route, `${config.route}/:locationSlug`]), async (req, res, next) => {
  try {
    res.set('X-makaug-Public-Sanitized', '1');
    let snapshot = null;
    try {
      snapshot = await loadPublicSeoInventorySnapshot(db);
    } catch (error) {
      res.locals.publicHtmlDegraded = true; // never share-cache a degraded page
      logger.warn('Category SEO is continuing without an inventory count', { path: req.path, message: error.message });
    }
    const categoryLang = requestShareLang(req);
    let meta = categoryPageSeoMeta(req.path, snapshot, absolutePublicUrl('/'));
    if (meta) {
      meta = {
        ...meta,
        image: absolutePublicUrl(shareImagePath(meta.key, null, categoryLang)),
        imageAlt: shareCardAlt(meta.key, categoryLang)
      };
    }
    if (req.params.locationSlug && !meta?.location) {
      // /to-rent/kampala → 301 /to-rent/kampala-kampala when the bare slug is a
      // district or exactly one place; otherwise a real 404.
      const redirectLocation = uniqueLocationForBareSlug(req.params.locationSlug);
      if (redirectLocation && meta?.config?.route) {
        const query = String(req.originalUrl || '').includes('?') ? String(req.originalUrl).slice(String(req.originalUrl).indexOf('?')) : '';
        return res.redirect(301, `${meta.config.route}/${canonicalLocationRouteSlug(redirectLocation)}${query}`);
      }
      res.set('X-Robots-Tag', 'noindex, noarchive');
      return res.status(404).send('Property area not found');
    }
    let html = renderPublicHtml(req.originalUrl || req.url || req.path);
    if (meta) {
      // Marketing's landing copy for /for-sale, /land and /to-rent/kampala-kampala.
      const landing = buildLandingCopy(meta.key, meta.location, snapshot, { page: req.query.page });
      if (landing) {
        meta = {
          ...meta,
          title: landing.title || meta.title,
          description: landing.description || meta.description,
          h1: landing.h1,
          landingIntroHtml: landing.introHtml,
          landingBodyHtml: landing.bodyHtml,
          landingFaq: landing.faqStructuredData
        };
      }
      let listings = [];
      try {
        const landingRank = Boolean(landing?.rankListings);
        listings = await loadPublicSeoListings(db, {
          categoryKey: meta.key,
          location: meta.location,
          // The three money pages get 24 cards, agent-listed first.
          limit: landingRank ? 24 : 12,
          landingRank
        });
      } catch (error) {
        res.locals.publicHtmlDegraded = true; // never share-cache a degraded page
        logger.warn('Category SEO is continuing without server-rendered cards', { path: req.path, message: error.message });
      }
      const renderedSeo = renderCategorySeoHtml(html, {
        meta,
        snapshot,
        listings,
        baseUrl: absolutePublicUrl('/')
      });
      html = renderedSeo.html;
      html = patchPublicPageSeoMeta(html, {
        ...meta,
        structuredData: renderedSeo.structuredData
      });
      if (meta.location && snapshot && Number(meta.count || 0) < SEO_FACET_MIN_LISTINGS) {
        html = patchMetaTag(html, 'robots', 'noindex,follow');
        res.set('X-Robots-Tag', 'noindex, follow');
      }
      res.set('X-makaug-Category-SEO', meta.location ? 'area' : 'category');
      res.set('X-makaug-SEO-Listings', String(listings.length));
    }
    return sendTextResponse(req, res, html, { cacheControl: PUBLIC_HTML_CACHE_CONTROL });
  } catch (error) {
    return next(error);
  }
});

// makaug-app.js is served from the minified public bundle that
// `npm run build:js` commits under assets/build/, and the staff/admin code from
// makaug-admin.js (loaded only by the protected shell). If the bundles were
// built from an older makaug-app.js (someone edited the source without
// rebuilding), the full source is served and the admin URL is an empty
// script: slower, never broken. The ZA tenant always gets the adapted source.
const builtPublicAppPath = path.join(staticRoot, 'assets', 'build', 'makaug-app.min.js');
const builtAdminAppPath = path.join(staticRoot, 'assets', 'build', 'makaug-admin.min.js');
let appBundleState = null;
function builtBundleSourceHash(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const head = Buffer.alloc(300);
    const bytes = fs.readSync(fd, head, 0, head.length, 0);
    return (head.slice(0, bytes).toString('utf8').match(/source-sha1:([a-f0-9]+)/) || [])[1] || '';
  } catch (_error) {
    return '';
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
function appBundleBuildState() {
  try {
    const stat = fs.statSync(appJsPath);
    const key = `${stat.size}:${stat.mtimeMs}`;
    if (appBundleState && appBundleState.key === key) return appBundleState;
    const sourceSha = require('crypto').createHash('sha1').update(fs.readFileSync(appJsPath)).digest('hex').slice(0, 16);
    const fresh = builtBundleSourceHash(builtPublicAppPath) === sourceSha
      && builtBundleSourceHash(builtAdminAppPath) === sourceSha;
    if (!fresh) logger.warn('assets/build bundles are stale or missing; serving the full makaug-app.js source. Run npm run build:js.');
    appBundleState = { key, fresh };
  } catch (_error) {
    appBundleState = { key: '', fresh: false };
  }
  return appBundleState;
}
function useBuiltAppBundles() {
  return ACTIVE_COUNTRY_CODE === 'UG' && appBundleBuildState().fresh;
}

// Large bundles stay on disk. One async gzip is cached (raw + brotli are not),
// so a cold start does not synchronously compress a multi-megabyte file on
// the event loop or keep three copies of it in the heap.
const diskGzipCache = new Map();
const diskGzipInflight = new Map();
const DISK_GZIP_MAX_BYTES = 3 * 1024 * 1024;
let diskGzipBytes = 0;

function rememberDiskGzip(filePath, entry) {
  const previous = diskGzipCache.get(filePath);
  if (previous) {
    diskGzipBytes -= previous.gzip.length;
    diskGzipCache.delete(filePath);
  }
  while (diskGzipBytes + entry.gzip.length > DISK_GZIP_MAX_BYTES && diskGzipCache.size) {
    const oldest = diskGzipCache.keys().next().value;
    diskGzipBytes -= diskGzipCache.get(oldest).gzip.length;
    diskGzipCache.delete(oldest);
  }
  if (diskGzipBytes + entry.gzip.length > DISK_GZIP_MAX_BYTES) return null;
  diskGzipCache.set(filePath, entry);
  diskGzipBytes += entry.gzip.length;
  return entry;
}

function loadDiskGzip(filePath) {
  const stat = fs.statSync(filePath);
  const cached = diskGzipCache.get(filePath);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    diskGzipCache.delete(filePath);
    diskGzipCache.set(filePath, cached);
    return Promise.resolve(cached);
  }
  const inflight = diskGzipInflight.get(filePath);
  if (inflight) return inflight;
  const pending = new Promise((resolve, reject) => {
    const chunks = [];
    const input = fs.createReadStream(filePath);
    const gzip = zlib.createGzip({ level: 1 });
    input.on('error', reject);
    gzip.on('error', reject);
    gzip.on('data', (chunk) => chunks.push(chunk));
    gzip.on('end', () => {
      resolve({
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        gzip: Buffer.concat(chunks),
        etag: `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`,
        lastModified: stat.mtime.toUTCString()
      });
    });
    input.pipe(gzip);
  }).then((entry) => rememberDiskGzip(filePath, entry) || entry).finally(() => {
    if (diskGzipInflight.get(filePath) === pending) diskGzipInflight.delete(filePath);
  });
  diskGzipInflight.set(filePath, pending);
  return pending;
}

async function sendDiskJavaScript(req, res, filePath, cacheControl) {
  const stat = fs.statSync(filePath);
  const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('ETag', etag);
  res.setHeader('Last-Modified', stat.mtime.toUTCString());
  appendVaryHeader(res, 'Accept-Encoding');
  if (req.fresh) return res.status(304).end();
  if (req.method === 'HEAD') {
    res.setHeader('Content-Length', String(stat.size));
    return res.end();
  }
  if (acceptsContentEncoding(req, 'gzip')) {
    const packed = await loadDiskGzip(filePath);
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', String(packed.gzip.length));
    return res.end(packed.gzip);
  }
  if (acceptsContentEncoding(req, 'br')) {
    res.setHeader('Content-Encoding', 'br');
    const stream = fs.createReadStream(filePath);
    const brotli = zlib.createBrotliCompress({
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 }
    });
    stream.on('error', () => res.destroy());
    return stream.pipe(brotli).pipe(res);
  }
  res.setHeader('Content-Length', String(stat.size));
  return fs.createReadStream(filePath).pipe(res);
}

app.get('/assets/makaug-admin.js', async (req, res, next) => {
  try {
    if (!useBuiltAppBundles()) {
      res.set('X-makaug-App-Bundle', 'source');
      return sendBufferResponse(req, res, Buffer.from('/* makaug-app.js already includes the admin code. */\n'), {
        contentType: 'application/javascript; charset=utf-8',
        cacheControl: 'no-store',
        dynamicCompression: false
      });
    }
    res.set('X-makaug-App-Bundle', 'built');
    return await sendDiskJavaScript(req, res, builtAdminAppPath, staticCacheControlForUrl(req.originalUrl || req.url));
  } catch (error) {
    return next(error);
  }
});

app.get('/assets/makaug-app.js', async (req, res, next) => {
  try {
    if (ACTIVE_COUNTRY_CODE !== 'UG') {
      const adapted = readCountryAppAsset();
      return sendBufferResponse(req, res, adapted.body, {
        contentType: 'application/javascript; charset=utf-8',
        cacheControl: staticCacheControlForUrl(req.originalUrl || req.url),
        etag: adapted.etag,
        lastModified: adapted.lastModified,
        dynamicCompression: false
      });
    }
    const built = useBuiltAppBundles();
    res.set('X-makaug-App-Bundle', built ? 'built' : 'source');
    return await sendDiskJavaScript(
      req,
      res,
      built ? builtPublicAppPath : appJsPath,
      staticCacheControlForUrl(req.originalUrl || req.url)
    );
  } catch (error) {
    return next(error);
  }
});

app.use('/pay', require('./routes/pay').pages);

app.use('/og', createOgShareRouter({ db }));

app.get(/^\/for-rent(?:\/.*)?$/i, (req, res, next) => {
  if (ACTIVE_COUNTRY_CODE !== 'UG') return next();
  return res.redirect(301, req.originalUrl.replace(/^\/for-rent(?=\/|\?|$)/i, '/to-rent'));
});

app.get(['/', '/index.html', '/property'], (req, res, next) => {
  if (['listing_preview', 'preview_token', 'edit_token', 'owner_token', 'token'].some((key) => key in req.query)) return next();
  const id = req.query.property || req.query.listing;
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return next();
  const query = new URL(req.originalUrl, 'http://localhost').searchParams;
  query.delete('property');
  query.delete('listing');
  const suffix = query.size ? `?${query}` : '';
  return res.redirect(301, `/property/${encodeURIComponent(id)}${suffix}`);
});

// Listings moved to short stay (migration 205) redirect to their new page.
async function movedShortStaySlugForProperty(rawId) {
  const match = String(rawId || '').match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  if (!match) return null;
  const result = await db.query(
    `SELECT slug FROM st_listing
      WHERE extra_fields->'moved_from_property_ids' ? $1 AND status = 'approved'
      LIMIT 1`,
    [match[0].toLowerCase()]
  );
  return result.rows[0]?.slug || null;
}

// makaug.com/p/74234ea2: a property's short link, the first part of its id.
// WhatsApp results carry these instead of the full id (16 Nov 2026). It opens
// the property page; a code that matches nothing live opens the home page.
app.get('/p/:code', async (req, res, next) => {
  const code = String(req.params.code || '').trim().toLowerCase();
  if (!/^[0-9a-f]{8}$/.test(code)) return next();
  try {
    const result = await db.query(
      `SELECT id::text AS id
         FROM properties
        WHERE id::text LIKE $1
        ORDER BY (status = 'approved') DESC, updated_at DESC NULLS LAST
        LIMIT 1`,
      [`${code}%`]
    );
    const id = result.rows[0]?.id;
    res.set('Cache-Control', 'public, max-age=300');
    if (!id) return res.redirect(302, '/');
    return res.redirect(301, `/property/${encodeURIComponent(id)}`);
  } catch (error) {
    return next(error);
  }
});

// makaug.com/s/k7m2xqp: the cards of a WhatsApp search, in the language it was
// asked in (1 Jan 2027, services/shuffleDeckService.js). A link that is no
// longer known, or whose properties have all gone, opens the search itself.
app.get('/s/:code', async (req, res, next) => {
  const code = String(req.params.code || '').trim().toLowerCase();
  if (ACTIVE_COUNTRY_CODE !== 'UG' || !shuffleDecks.isCode(code)) return next();
  if (code !== req.params.code) return res.redirect(301, `/s/${code}`);
  try {
    const deck = await shuffleDecks.openDeck(db, code);
    res.set('X-Robots-Tag', 'noindex, nofollow');
    res.set('Cache-Control', 'private, no-store');
    if (!deck || !deck.rows.length) return res.redirect(302, deck?.facts?.browse || '/');
    res.set('X-makaug-Public-Sanitized', '1');
    const meta = deckMeta(deck);
    let html = renderDeckPage(renderPublicHtml('/s/cards'), deck);
    html = patchPublicPageSeoMeta(html, {
      title: meta.title,
      description: meta.description,
      canonical: absolutePublicUrl(`/s/${code}`),
      image: absolutePublicUrl(`/og/shuffle/${code}.jpg`),
      imageAlt: meta.heading
    });
    html = patchMetaTag(html, 'robots', 'noindex,nofollow');
    // A preview being made in a chat is not somebody opening their cards: a
    // browser says Mozilla, what makes previews says its own name.
    const visitor = String(req.headers['user-agent'] || '');
    if (/^Mozilla\//.test(visitor) && !/bot|crawl|spider|facebookexternalhit|whatsapp|telegram|preview|embedly|headless/i.test(visitor)) {
      shuffleDecks.noteDeckOpened(db, code).catch((error) => logger.warn('A deck could not be counted as opened', { message: error.message }));
    }
    return sendTextResponse(req, res, versionLocalAssetUrls(html), { cacheControl: 'private, no-store' });
  } catch (error) {
    return next(error);
  }
});

app.get('/property/:id', async (req, res, next) => {
  try {
    const movedSlug = await movedShortStaySlugForProperty(req.params.id).catch((error) => {
      logger.warn('Moved short stay lookup failed', { propertyId: req.params.id, message: error.message });
      return null;
    });
    if (movedSlug) return res.redirect(301, `/short-term/${encodeURIComponent(movedSlug)}`);
    res.set('X-makaug-Public-Sanitized', '1');
    let html = renderPublicHtml(req.originalUrl || req.url || req.path);
    let [listing, detailSnapshot] = await Promise.all([
      loadPublicSeoListing(db, req.params.id),
      loadPublicSeoInventorySnapshot(db).catch((error) => {
        logger.warn('Detail SEO is continuing without popular-area footer links', { propertyId: req.params.id, message: error.message });
        return null;
      })
    ]);
    let staffView = false;
    if (!listing) {
      // A cached public miss outlives Publish again. This lookup is uncached.
      const hidden = await loadSeoListingBypassingPublicFilter(db, req.params.id);
      if (!hidden) {
        res.set('X-Robots-Tag', 'noindex, noarchive');
        res.set('Cache-Control', 'private, no-store');
        res.set('CDN-Cache-Control', 'no-store');
        res.set('Surrogate-Control', 'no-store');
        return res.status(404).send('Property not found');
      }
      if (hidden.public_ok) {
        listing = hidden;
      } else {
        let staff = false;
        try {
          staff = await hasStaffOrAdminAccess(req);
        } catch (error) {
          logger.warn('Staff check failed while redirecting a hidden listing', { propertyId: req.params.id, message: error.message });
        }
        if (staff) {
          listing = hidden;
          staffView = true;
        } else {
          const target = publicListingAreaRedirectPath(hidden);
          res.set('X-Robots-Tag', 'noindex, noarchive');
          res.set('Cache-Control', 'private, no-store');
          res.set('CDN-Cache-Control', 'no-store');
          res.set('Surrogate-Control', 'no-store');
          res.set('X-makaug-Listing-Redirect', 'area');
          return res.redirect(302, target);
        }
      }
    }
    const renderedSeo = renderPropertySeoHtml(html, listing, { snapshot: detailSnapshot, baseUrl: absolutePublicUrl('/') });
    const propertyLang = requestShareLang(req);
    html = patchListingOpenGraphMeta(renderedSeo.html, {
      ...renderedSeo.meta,
      image: absolutePublicUrl(shareImagePath('property', listing.id, propertyLang, propertyShareRevision(listing))),
      imageAlt: shareCardAlt('property', propertyLang, {
        title: listing.title,
        area: listing.area,
        district: listing.district,
        foundOnline: Boolean(listing.found_online_notice)
      }),
      structuredData: renderedSeo.structuredData
    });
    if (listing.thin || listing.price_implausible) {
      // Thin found-online page, or (C17) a price outside the plausibility
      // bounds shown as "Price on application": stays live, but noindex,follow.
      html = patchMetaTag(html, 'robots', 'noindex,follow');
      res.set('X-Robots-Tag', 'noindex, follow');
    }
    if (staffView) {
      html = patchMetaTag(html, 'robots', 'noindex,follow');
      res.set('X-Robots-Tag', 'noindex, noarchive');
    }
    res.set('X-makaug-Listing-OG', '1');
    res.set('X-makaug-Listing-SSR', '1');
    return sendTextResponse(req, res, html, {
      cacheControl: staffView ? 'private, no-store' : PUBLIC_HTML_CACHE_CONTROL
    });
  } catch (error) {
    return next(error);
  }
});

app.get(['/', '/index.html'], async (req, res, next) => {
  try {
    res.set('X-makaug-Public-Sanitized', '1');
    let snapshot = null;
    let listings = [];
    try {
      [snapshot, listings] = await Promise.all([
        loadPublicSeoInventorySnapshot(db),
        loadPublicSeoListings(db, { limit: 3, homepage: true })
      ]);
    } catch (error) {
      res.locals.publicHtmlDegraded = true; // never share-cache a degraded page
      logger.warn('Homepage SEO is continuing with the available server-rendered data', { message: error.message });
    }
    const renderedSeo = renderHomepageSeoHtml(renderPublicHtml(req.originalUrl || req.url || req.path), {
      snapshot,
      listings,
      baseUrl: absolutePublicUrl('/')
    });
    const html = patchPublicPageSeoMeta(renderedSeo.html, {
      title: IS_SOUTH_AFRICA
        ? 'seshaikhaya.com | Property for Sale and Rent in South Africa'
        : 'makaug.com – Property for sale & rent in Uganda | Houses, Land, Rentals',
      description: IS_SOUTH_AFRICA
        ? "Find reviewed homes for sale, rentals, land, commercial property and student accommodation across South Africa on seshaikhaya.com."
        : "makaug.com lists houses for sale and rent, land and student rooms across Uganda. Search free and contact the owner or agent directly.",
      canonical: absolutePublicUrl('/'),
      image: absolutePublicUrl(shareImagePath('home', null, requestShareLang(req))),
      imageAlt: shareCardAlt('home', requestShareLang(req)),
      structuredData: renderedSeo.structuredData
    });
    res.set('X-makaug-Homepage-SSR', String(listings.length));
    return sendTextResponse(req, res, html, { cacheControl: PUBLIC_HTML_CACHE_CONTROL });
  } catch (error) {
    return next(error);
  }
});

// ---------------------------------------------------------------------------
// Short Term stays.
//
// Server-rendered so the section is crawlable and works without JavaScript.
// With SHORT_TERM_ENABLED off these handlers call next() and the request falls
// through to the ordinary single page app exactly as it does today.
// ---------------------------------------------------------------------------

const SHORT_TERM_PAGE_TITLE = 'Short Term Stays in Uganda | Nightly Rentals | makaug.com';
const SHORT_TERM_PAGE_DESCRIPTION = 'Short stays across Uganda by the night: apartments, cottages and guest houses in Kampala, Entebbe, Jinja and beyond, gathered from posts online. Contact the poster to check dates and price.';
const SHORT_TERM_GRID_LIMIT = 48;

// Filtered or empty variants of /short-term are not pages of their own. They
// keep their canonical (/short-term) and are kept out of the index.
const SHORT_TERM_NOINDEX_PARAMS = ['check_in', 'check_out', 'guests', 'max_price', 'min_price', 'sort', 'page', 'bedrooms', 'amenities', 'place_type', 'limit'];
function shortTermGridShouldNoindex(query = {}, total = 0) {
  if (!total) return true;
  return SHORT_TERM_NOINDEX_PARAMS.some((key) => String(query[key] || '').trim() !== '');
}

// A stay's own photo as its share image, when it is a public https image.
function shortTermShareImage(listing, req) {
  const photo = String((listing && listing.primary_image) || '').trim();
  if (/^https:\/\//i.test(photo) && photo.length <= 1000) return photo;
  return absolutePublicUrl(shareImagePath('short-stay', null, requestShareLang(req)));
}

function shortTermStayMetaDescription(listing) {
  const where = [listing.area, listing.district].filter(Boolean).join(', ');
  const bits = [];
  if (listing.bedrooms) bits.push(`${listing.bedrooms} bedroom${listing.bedrooms === 1 ? '' : 's'}`);
  if (listing.max_guests) bits.push(`sleeps ${listing.max_guests}`);
  const price = listing.nightly_display && listing.nightly_display !== 'POA'
    ? `${listing.nightly_display} per night`
    : 'Price on request';
  const found = listing.found_online ? ' Found online: contact the original poster to check availability.' : '';
  const titled = String(listing.title || '');
  const place = where && !(listing.area && titled.toLowerCase().includes(String(listing.area).toLowerCase()))
    ? ` in ${where}`
    : (listing.district && !titled.toLowerCase().includes(String(listing.district).toLowerCase()) ? `, ${listing.district}` : '');
  return `${titled}${place}. ${bits.length ? `${bits.join(', ')}. ` : ''}${price}.${found}`.slice(0, 300);
}

// The static search hero carries an H1. On a stay page the stay's title is the
// page's only H1, so the hero heading becomes the stay title for crawlers and
// the page script demotes the hero once the stay renders.
function shortTermStayHeroHeading(html, title) {
  return String(html || '').replace(
    /<h1>Find a short stay in Uganda<\/h1>/,
    `<h1 data-st-ssr-h1="1">${escapeHtmlText(title)}</h1>`
  );
}

function escapeHtmlText(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

app.get('/short-term', async (req, res, next) => {
  if (!shortTermEnabled()) return next();
  try {
    res.set('X-makaug-Public-Sanitized', '1');
    let listings = [];
    let total = 0;
    try {
      const result = await searchShortTermListings(db, { ...(req.query || {}), limit: SHORT_TERM_GRID_LIMIT });
      listings = result.listings;
      total = result.total;
    } catch (error) {
      logger.warn('Short term page is continuing without server-rendered cards', {
        path: req.path,
        message: error.message
      });
    }

    let html = renderPublicHtml(req.originalUrl || req.url || req.path);
    const rendered = renderShortTermSeoHtml(html, {
      listings,
      baseUrl: absolutePublicUrl('/')
    });
    html = patchPublicPageSeoMeta(rendered.html, {
      title: SHORT_TERM_PAGE_TITLE,
      description: SHORT_TERM_PAGE_DESCRIPTION,
      canonical: absolutePublicUrl('/short-term'),
      image: absolutePublicUrl(shareImagePath('short-stay', null, requestShareLang(req))),
      imageAlt: shareCardAlt('short-stay', requestShareLang(req)),
      count: total,
      structuredData: rendered.structuredData
    });

    if (shortTermGridShouldNoindex(req.query || {}, total)) {
      html = patchMetaTag(html, 'robots', 'noindex,follow');
      res.set('X-Robots-Tag', 'noindex, follow');
    }
    res.set('X-makaug-Short-Term-SSR', String(listings.length));
    res.set('X-makaug-Short-Term-Total', String(total));
    return sendTextResponse(req, res, html, { cacheControl: PUBLIC_HTML_CACHE_CONTROL });
  } catch (error) {
    return next(error);
  }
});

app.get('/short-term/list-your-place', (req, res, next) => {
  if (!shortTermEnabled()) return next();
  try {
    res.set('X-makaug-Public-Sanitized', '1');
    let html = renderPublicHtml(req.originalUrl || req.url || req.path);
    html = patchPublicPageSeoMeta(html, {
      title: 'List Your Short Stay on makaug | UGX 20,000 a Month',
      description: 'Put your Uganda short stay in front of guests for UGX 20,000 a month, with no free days. Approved agents include short stays in the UGX 50,000 a month agent plan. No commission on any booking. Guests contact you directly.',
      canonical: absolutePublicUrl('/short-term/list-your-place'),
      image: absolutePublicUrl(shareImagePath('short-stay', null, requestShareLang(req))),
      imageAlt: shareCardAlt('short-stay', requestShareLang(req))
    });
    res.set('X-makaug-Short-Term-Page', 'list-your-place');
    return sendTextResponse(req, res, html, { cacheControl: PUBLIC_HTML_CACHE_CONTROL });
  } catch (error) {
    return next(error);
  }
});

function sendShortTermShell(req, res, { title, description, canonical, page }) {
  res.set('X-makaug-Public-Sanitized', '1');
  let html = renderPublicHtml(req.originalUrl || req.url || req.path);
  html = patchPublicPageSeoMeta(html, {
    title,
    description,
    canonical,
    image: absolutePublicUrl(shareImagePath('short-stay', null, requestShareLang(req))),
    imageAlt: shareCardAlt('short-stay', requestShareLang(req))
  });
  res.set('X-makaug-Short-Term-Page', page);
  return sendTextResponse(req, res, html, { cacheControl: 'private, no-store' });
}

app.get('/short-term/terms', (req, res, next) => {
  if (!shortTermEnabled()) return next();
  try {
    return sendShortTermShell(req, res, {
      title: 'Short stay terms | makaug',
      description: 'makaug lists a short stay and introduces guest and host. The host is responsible for the stay. makaug does not take or hold payments.',
      canonical: absolutePublicUrl('/short-term/terms'),
      page: 'terms'
    });
  } catch (error) {
    return next(error);
  }
});

app.get('/short-term/host', (req, res, next) => {
  if (!shortTermEnabled()) return next();
  try {
    return sendShortTermShell(req, res, {
      title: 'Your short stay requests | makaug',
      description: 'Accept or decline a date request, update your price, and block dates. Payment is agreed directly with the guest.',
      canonical: absolutePublicUrl('/short-term/host'),
      page: 'host'
    });
  } catch (error) {
    return next(error);
  }
});

app.get('/short-term/requests/:reference', (req, res, next) => {
  if (!shortTermEnabled()) return next();
  try {
    return sendShortTermShell(req, res, {
      title: 'Stay request | makaug',
      description: 'The status of your short stay request. Payment is agreed directly with the host. makaug does not take or hold payments.',
      canonical: absolutePublicUrl(`/short-term/requests/${req.params.reference}`),
      page: 'request'
    });
  } catch (error) {
    return next(error);
  }
});

app.get('/short-term/hotel/:slug', (req, res, next) => {
  if (!shortTermEnabled()) return next();
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    res.set('X-makaug-Public-Sanitized', '1');
    let html = renderPublicHtml(req.originalUrl || req.url || req.path);
    html = patchPublicPageSeoMeta(html, {
      title: 'Compare hotel prices | Short stays | makaug.com',
      description: 'Compare prices for this hotel on partner sites. You book and pay on the partner site, which handles the booking.',
      canonical: absolutePublicUrl(`/short-term/hotel/${encodeURIComponent(slug)}`),
      image: absolutePublicUrl(shareImagePath('short-stay', null, requestShareLang(req))),
      imageAlt: shareCardAlt('short-stay', requestShareLang(req))
    });
    html = patchMetaTag(html, 'robots', 'noindex,follow');
    res.set('X-Robots-Tag', 'noindex, follow');
    res.set('X-makaug-Short-Term-Page', 'hotel');
    return sendTextResponse(req, res, html, { cacheControl: 'no-store' });
  } catch (error) {
    return next(error);
  }
});


app.get('/short-term/:slug', async (req, res, next) => {
  if (!shortTermEnabled()) return next();
  try {
    res.set('X-makaug-Public-Sanitized', '1');
    let listing = null;
    try {
      listing = await getShortTermListing(db, req.params.slug);
    } catch (error) {
      logger.warn('Short term listing page is continuing without server-rendered detail', {
        slug: req.params.slug,
        message: error.message
      });
    }

    let html = renderPublicHtml(req.originalUrl || req.url || req.path);

    if (!listing) {
      res.set('X-makaug-Short-Term-Listing', 'missing');
      return sendPublicNotFound(req, res);
    }

    const rendered = renderShortTermSeoHtml(html, {
      listings: [listing],
      baseUrl: absolutePublicUrl('/')
    });
    html = patchPublicPageSeoMeta(shortTermStayHeroHeading(rendered.html, listing.title), {
      title: `${listing.title} | Short stay | makaug.com`,
      description: shortTermStayMetaDescription(listing),
      canonical: absolutePublicUrl(`/short-term/${listing.slug}`),
      image: shortTermShareImage(listing, req),
      imageAlt: listing.title,
      structuredData: vacationRentalStructuredData(listing, absolutePublicUrl('/'))
    });

    res.set('X-makaug-Short-Term-Listing', String(listing.reference || listing.id));
    return sendTextResponse(req, res, html, { cacheControl: PUBLIC_HTML_CACHE_CONTROL });
  } catch (error) {
    return next(error);
  }
});

app.get('/a/:slug', async (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    let agent = null;
    try {
      agent = await lookupAgentByShortSlug(db, slug);
    } catch (error) {
      logger.warn('Agent short link lookup failed', { message: error.message });
    }
    if (!agent?.id) {
      // An unknown or retired short link goes to the agents directory instead
      // of a generic 200 page; noindex keeps the dead link out of search.
      res.set('X-Robots-Tag', 'noindex, follow');
      res.set('Cache-Control', 'no-store');
      res.set('X-makaug-Agent-Fallback', 'directory');
      return res.redirect(302, '/brokers');
    }
    const queryIndex = String(req.originalUrl || '').indexOf('?');
    const qs = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : '';
    return res.redirect(301, `/agents/${encodeURIComponent(agent.id)}${qs}`);
  } catch (error) {
    return next(error);
  }
});

app.get('/agents/:id', async (req, res, next) => {
  try {
    res.set('X-makaug-Public-Sanitized', '1');
    let html = renderPublicHtml(req.originalUrl || req.url || req.path);
    const previewVersion = String(req.query.share || '').trim();
    const isApprovedFrancisProfile = String(req.params.id || '') === FRANCIS_ISABIRYE_AGENT_ID;
    const isSupportedPreview = previewVersion === AGENT_SHARE_PREVIEW_VERSION
      || previewVersion === AGENT_SHARE_PREMIUM_PREVIEW_VERSION
      || previewVersion === AGENT_SHARE_BRAND_PREVIEW_VERSION;
    if (!isSupportedPreview && !isApprovedFrancisProfile) {
      // Every public agent gets a self-canonical and their name in the title;
      // a profile that isn't public is a 404 (it used to be the homepage).
      let meta = null;
      try {
        meta = await loadPublicAgentOpenGraphMeta(req.params.id, { lang: requestShareLang(req) });
      } catch (error) {
        logger.warn('Agent profile SEO is continuing without its meta', { message: error.message });
        meta = { canonical: absolutePublicUrl(`/agents/${encodeURIComponent(req.params.id)}`) };
      }
      if (!meta) return sendUnknownAgentDirectoryPage(req, res);
      html = patchPublicPageSeoMeta(html, meta);
    }
    if (isSupportedPreview || isApprovedFrancisProfile) {
      const meta = await loadPublicAgentOpenGraphMeta(req.params.id, {
        previewVersion,
        approvedShare: isApprovedFrancisProfile && !isSupportedPreview,
        lang: requestShareLang(req)
      });
      if (meta) {
        html = patchPublicPageSeoMeta(html, meta);
        res.set(
          isSupportedPreview ? 'X-makaug-Agent-OG-Preview' : 'X-makaug-Agent-OG',
          isSupportedPreview ? previewVersion : 'francis-v2'
        );
      }
    }
    return sendTextResponse(req, res, html, {
      cacheControl: previewVersion || isApprovedFrancisProfile
        ? 'public, max-age=60, s-maxage=60'
        : PUBLIC_HTML_CACHE_CONTROL
    });
  } catch (error) {
    return next(error);
  }
});

function parseCookies(header = '') {
  return String(header || '')
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .reduce((acc, part) => {
      const idx = part.indexOf('=');
      if (idx === -1) return acc;
      acc[decodeURIComponent(part.slice(0, idx).trim())] = decodeURIComponent(part.slice(idx + 1).trim());
      return acc;
    }, {});
}

function authFromCookie(req) {
  const token = parseCookies(req.headers.cookie || '').makaug_auth_token;
  if (!token || !process.env.JWT_SECRET) return null;
  try {
    return jwt.verify(token, process.env.JWT_SECRET);
  } catch (_) {
    return null;
  }
}

function shouldServeAdminShellForApiKeyFallback(auth, pathname = '') {
  const path = String(pathname || '').toLowerCase();
  return Boolean(auth && (path === '/admin' || path.startsWith('/admin/') || path === '/king' || path.startsWith('/king/')));
}

function renderOffPlanProjectPage(req, res, next, countryCode = 'UG') {
  return Promise.resolve().then(async () => {
    const project = await getPublicDevelopment(db, req.params.slug, countryCode);
    if (!project) {
      res.set('X-Robots-Tag', 'noindex, noarchive');
      return res.status(404).type('text/plain').send('Off-plan project not found');
    }
    const overseas = project.country_code !== 'UG';
    const countryName = project.extra_fields?.country_name || (overseas ? project.country_code : 'Uganda');
    const description = String(project.description || `Explore ${project.name}, an off-plan development in ${[project.area, project.district, countryName].filter(Boolean).join(', ')}.`).replace(/\s+/g, ' ').trim().slice(0, 240);
    const countrySlug = String(project.extra_fields?.country_slug || countryName || project.country_code).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const canonicalPath = overseas
      ? `/off-plan/overseas/${encodeURIComponent(countrySlug)}/${encodeURIComponent(project.slug)}`
      : `/off-plan/${encodeURIComponent(project.slug)}`;
    const canonical = absolutePublicUrl(canonicalPath);
    const image = absolutePublicUrl(project.images?.[0]?.url || '/assets/icons/makaug-icon-512.png');
    const html = patchPublicPageSeoMeta(renderPublicHtml(req.originalUrl || req.url || req.path), {
      title: `${project.name} | Off Plan ${countryName} | makaug.com`,
      description,
      canonical,
      image,
      ogType: 'website',
      structuredData: {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: project.name,
        description,
        image: (project.images || []).map((item) => absolutePublicUrl(item.url)).filter(Boolean),
        url: canonical,
        category: 'Off-plan property development',
        areaServed: [project.area, project.district, countryName].filter(Boolean).join(', ')
      }
    });
    res.set('X-makaug-Off-Plan-SSR', overseas ? `overseas-${project.country_code.toLowerCase()}` : '1');
    res.set('X-makaug-Public-Sanitized', '1');
    return sendTextResponse(req, res, html, { cacheControl: PUBLIC_HTML_CACHE_CONTROL });
  }).catch((error) => {
    if (error.code === '42P01') return sendPublicIndex(req, res, next);
    return next(error);
  });
}

// The 3D tour of an off-plan project is a page of its own: one HTML file kept
// beside that project's other assets. Only a project that has the file gets
// the page; anything else carries on to the routes below.
app.get('/off-plan/:slug/tour', (req, res, next) => {
  const slug = String(req.params.slug || '').toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,80}$/.test(slug)) return next();
  const file = path.join(staticRoot, 'assets', 'off-plan', slug, 'tour.html');
  return fs.access(file, fs.constants.R_OK, (error) => {
    if (error) return next();
    res.set('Cache-Control', 'no-cache');
    return res.sendFile(file);
  });
});

app.get('/off-plan/overseas/kenya/:slug', (req, res, next) => renderOffPlanProjectPage(req, res, next, 'KE'));

app.get('/off-plan/overseas/:countrySlug/:slug', async (req, res, next) => {
  try {
    const market = await getPublicMarket(db, req.params.countrySlug);
    if (!market) return res.status(404).type('text/plain').send('Off-plan market not found');
    return renderOffPlanProjectPage(req, res, next, market.country_code);
  } catch (error) { return next(error); }
});

app.get('/off-plan/overseas', sendPublicIndex);
app.get('/off-plan/overseas/:countrySlug', async (req, res, next) => {
  // Kenya has its own copy in sendPublicIndex; other countries need a market.
  if (String(req.params.countrySlug || '').toLowerCase() === 'kenya') return sendPublicIndex(req, res, next);
  let market = null;
  try {
    market = await getPublicMarket(db, req.params.countrySlug);
  } catch (error) {
    logger.warn('Overseas market lookup failed', { message: error.message });
    return sendPublicIndex(req, res, next);
  }
  if (!market) return sendPublicNotFound(req, res);
  req.offPlanMarket = market;
  return sendPublicIndex(req, res, next);
});

app.get('/off-plan/:slug', (req, res, next) => renderOffPlanProjectPage(req, res, next, 'UG'));

// Five obvious aliases people (and old links) use. Everything else unknown is a
// real 404: it used to be 200 + the homepage + canonical "/" (a soft 404).
function publicAliasRedirectTarget(pathname = '', originalUrl = '') {
  return resolvePublicPathAlias(pathname, originalUrl || pathname);
}

function renderPublicNotFoundPage(req) {
  const source = req || {};
  return renderBrandedNotFoundPage({
    path: source.path,
    query: source.query,
    headers: source.headers,
    brand: ACTIVE_TENANT.publicName || ACTIVE_TENANT.brandName || 'makaug.com'
  });
}

function sendUnknownAgentDirectoryPage(req, res) {
  res.set('X-Robots-Tag', 'noindex, follow');
  res.set('X-makaug-Agent-Fallback', 'directory');
  res.set('X-makaug-Public-Sanitized', '1');
  let html = renderPublicHtml(req.originalUrl || req.url || req.path);
  html = patchPublicPageSeoMeta(html, {
    title: 'Agents | makaug.com',
    description: 'This agent page is not on makaug. Open the agents directory to find a property agent.',
    canonical: absolutePublicUrl('/brokers')
  });
  html = patchMetaTag(html, 'robots', 'noindex,follow');
  const note = '<div id="unknown-agent-fallback"><h1>This agent page is not on makaug</h1><p>Open the agents directory to find a property agent.</p><p><a href="/brokers">Open the agents directory</a></p></div>';
  html = html.replace(/<body([^>]*)>/i, `<body$1>${note}`);
  return sendTextResponse(req, res, html, { cacheControl: 'no-store' });
}

function sendPublicNotFound(req, res) {
  logNotFound(req);
  res.set('X-Robots-Tag', 'noindex');
  res.set('Cache-Control', 'no-store');
  res.set('Vary', 'Cookie, Accept-Language');
  const chosen = notFoundLanguageFromRequest(req);
  if (req.query && req.query.lang && chosen) {
    res.setHeader('Set-Cookie', `makaug_lang=${encodeURIComponent(chosen)}; Max-Age=31536000; Path=/; SameSite=Lax`);
  }
  return res.status(404).type('html').send(req.method === 'HEAD' ? '' : renderPublicNotFoundPage(req));
}

async function sendPublicIndex(req, res, next) {
  if (req.path.startsWith('/api/')) return next();
  const aliasTarget = publicAliasRedirectTarget(req.path, req.originalUrl || req.url || '');
  if (aliasTarget) return res.redirect(301, aliasTarget);
  if (!isKnownPublicRoute(req.path)) return sendPublicNotFound(req, res);
  if (ACTIVE_TENANT.publicFeatures?.marketplace === false && /^\/marketplace(?:\/|$)/i.test(req.path)) {
    return res.status(404).type('text/plain').send('Not found');
  }
  if (ACTIVE_TENANT.publicFeatures?.valuation === false && /^\/valuation(?:\/|$)/i.test(req.path)) {
    return res.status(404).type('text/plain').send('Not found');
  }
  if (isProtectedPath(req.path)) {
    const auth = authFromCookie(req);
    res.set('X-Robots-Tag', 'noindex, noarchive');
    res.set('X-makaug-Protected-Route', '1');
    if (!auth) {
      return res.redirect(302, `/login?next=${encodeURIComponent(req.originalUrl || req.path)}`);
    }
    if (!roleCanAccessProtectedPath(auth, req.path)) {
      if (shouldServeAdminShellForApiKeyFallback(auth, req.path)) {
        try {
          const html = readIndexHtml();
          res.set('Cache-Control', 'no-store');
          res.set('X-makaug-Admin-Api-Key-Fallback', '1');
          return sendTextResponse(req, res, html, {
            cacheControl: 'no-store'
          });
        } catch (error) {
          return next(error);
        }
      }
      return res.status(403).send(renderProtectedLoginShell('/login?access=denied', {
        title: 'Access denied',
        message: 'This makaug area belongs to a different account type. Sign in with the right account to continue.'
      }));
    }
    try {
      // The review desks live on the staff and admin dashboards, which are
      // protected routes and therefore skip renderPublicHtml. They still need
      // the runtime config, or short-term.js will not boot there.
      const html = applyHomeHeroPreload(injectShortTermRuntimeConfig(readIndexHtml()), req.path);
      res.set('Cache-Control', 'no-store');
      return sendTextResponse(req, res, html, {
        cacheControl: 'no-store'
      });
    } catch (error) {
      return next(error);
    }
  }
  try {
    res.set('X-makaug-Public-Sanitized', '1');
    let html = renderPublicHtml(req.originalUrl || req.url || req.path);
    if (/^\/about\/?$/i.test(req.path)) {
      html = patchPublicPageSeoMeta(html, {
        title: 'About makaug — Products, pricing & how it works | makaug.com',
        description: 'Everything makaug offers: listings from UGX 20,000 per listing per month, agent plans from UGX 50,000 a month, short stays included in the agent plan, off-plan developments, featured and premium listings, market reports, agency websites and advertising.',
        canonical: absolutePublicUrl('/about'),
        image: absolutePublicUrl('/assets/og-cover.jpg'),
        imageAlt: shareCardAlt('home', requestShareLang(req)),
        structuredData: { '@context': 'https://schema.org', '@type': 'AboutPage', name: 'About makaug', url: absolutePublicUrl('/about') }
      });
    } else if (/^\/off-plan\/overseas\/kenya\/?$/i.test(req.path)) {
      html = patchPublicPageSeoMeta(html, {
        title: 'Off Plan Property in Kenya | makaug.com Overseas',
        description: 'Explore Kenya off-plan property with makaug.com-managed document review, legal coordination, payment guidance and currency information.',
        canonical: absolutePublicUrl('/off-plan/overseas/kenya'),
        image: absolutePublicUrl('/assets/off-plan/spectre-westlands/nairobi-skyline.jpg'),
        structuredData: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Off Plan Property in Kenya', url: absolutePublicUrl('/off-plan/overseas/kenya') }
      });
    } else if (/^\/off-plan\/overseas\/?$/i.test(req.path)) {
      html = patchPublicPageSeoMeta(html, {
        title: 'Overseas Off Plan Property | makaug.com',
        description: 'Browse overseas off-plan opportunities by region and country, beginning with verified-source projects in Africa.',
        canonical: absolutePublicUrl('/off-plan/overseas'),
        image: absolutePublicUrl('/assets/off-plan/spectre-westlands/nairobi-skyline.jpg'),
        structuredData: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Overseas Off Plan Property', url: absolutePublicUrl('/off-plan/overseas') }
      });
    } else if (req.offPlanMarket) {
      const marketPath = `/off-plan/overseas/${encodeURIComponent(req.offPlanMarket.country_slug)}`;
      html = patchPublicPageSeoMeta(html, {
        title: `Off Plan Property in ${req.offPlanMarket.country_name} | makaug.com Overseas`,
        description: `Overseas off-plan property in ${req.offPlanMarket.country_name}, with makaug.com document review, payment guidance and currency information.`.slice(0, 155),
        canonical: absolutePublicUrl(marketPath),
        image: absolutePublicUrl('/assets/off-plan/spectre-westlands/nairobi-skyline.jpg'),
        structuredData: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: `Off Plan Property in ${req.offPlanMarket.country_name}`, url: absolutePublicUrl(marketPath) }
      });
    } else if (/^\/off-plan\/?$/i.test(req.path)) {
      html = patchPublicPageSeoMeta(html, {
        title: 'Off Plan Property and New Developments in Uganda | makaug.com',
        description: 'Explore off-plan projects and new developments in Uganda with attributed pricing, progress, payment plans, maps and downloadable brochures.',
        canonical: absolutePublicUrl('/off-plan'),
        image: absolutePublicUrl('/assets/off-plan/entebbe-victoria-palms/residents-lounge-render.jpg'),
        structuredData: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Off Plan Property in Uganda', url: absolutePublicUrl('/off-plan') }
      });
    }
    // App pages: own title, description and self-canonical (they used to ship
    // the generic shell with canonical "/"). Unlisted known routes still get a
    // self-canonical so that no page but "/" claims to be the homepage.
    if (!/^\/(?:about|off-plan)(?:\/|$)/i.test(req.path) && req.path !== '/' && !/^\/index\.html$/i.test(req.path)) {
      const pageSeo = ACTIVE_COUNTRY_CODE === 'UG' ? publicPageSeoFor(req.path, absolutePublicUrl('/')) : null;
      const selfPath = (String(req.path || '/').replace(/\/+$/, '') || '/').toLowerCase();
      if (pageSeo && pageSeo.title) {
        const pageLang = requestShareLang(req);
        const cardKey = shareCardKeyForPath(req.path);
        html = patchPublicPageSeoMeta(html, {
          title: pageSeo.title,
          description: pageSeo.description,
          canonical: pageSeo.canonical,
          image: cardKey
            ? absolutePublicUrl(shareImagePath(cardKey, null, pageLang))
            : absolutePublicUrl('/assets/og-cover.jpg'),
          imageAlt: shareCardAlt(cardKey || 'home', pageLang)
        });
        html = patchMetaTag(html, 'robots', pageSeo.robots);
        if (pageSeo.robots.startsWith('noindex')) res.set('X-Robots-Tag', 'noindex, follow');
      } else {
        html = patchCanonicalLink(html, pageSeo?.canonical || absolutePublicUrl(selfPath));
        html = patchMetaTag(html, 'og:url', pageSeo?.canonical || absolutePublicUrl(selfPath));
      }
    }
    if (/^\/brokers\/?$/i.test(req.path)) {
      try {
        const brokersSsr = require('./services/publicBrokersSsr');
        html = brokersSsr.injectBrokerCards(html, await brokersSsr.loadBrokerCards(db));
      } catch (error) {
        res.locals.publicHtmlDegraded = true; // never share-cache a degraded page
        logger.warn('Brokers page is serving without server-rendered agents', { message: error.message });
      }
    }
    return sendTextResponse(req, res, html, {
      cacheControl: PUBLIC_HTML_CACHE_CONTROL
    });
  } catch (error) {
    return next(error);
  }
}

app.get('/about/rate-card.pdf', async (req, res, next) => {
  try {
    const pdf = await buildAboutCommercialRateCardPdf();
    res.type('application/pdf');
    res.set('Cache-Control', 'public, max-age=3600');
    res.set('Content-Disposition', 'attachment; filename="makaug-commercial-rate-card.pdf"');
    res.set('X-makaug-Rate-Card-Version', 'about-commercial-products-20261023-v4');
    return res.send(pdf);
  } catch (error) {
    return next(error);
  }
});

function shouldServeIndex(req) {
  if (!['GET', 'HEAD'].includes(req.method)) return false;
  if (req.path.startsWith('/api/') || req.path === '/config.js' || req.path.startsWith('/private-local')) return false;
  if (req.path === '/' || req.path === '/index.html') return true;
  return !path.extname(req.path);
}

// Booking reply links have to be registered before the public-shell catch-all
// below. That middleware answers an unknown GET or HEAD with the public 404
// and does not call next(), so /v/:token never reached the booking handler.
app.get('/v/:token', agentBookingRoutes.handleToken);
app.post('/v/:token', agentBookingRoutes.handleToken);

app.use((req, res, next) => {
  if (!shouldServeIndex(req)) return next();
  return sendPublicIndex(req, res, next);
});

// Static files come ONLY from this allowlist. Until 8 Oct 2026 the whole repo
// root was served, so /server.js, /routes/*, /package.json, /db/** etc. were
// public. Anything else with a file extension is a 404 (noindex).
const staticFileOptions = {
  index: false,
  dotfiles: 'ignore',
  cacheControl: false,
  setHeaders(res, filePath) {
    if (/\.(html?)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-store');
      return;
    }
    const req = res.req || {};
    res.setHeader('Cache-Control', staticCacheControlForUrl(req.originalUrl || req.url));
    const url = req.originalUrl || req.url || '';
    if (isEmailAssetUrl(url) || /(?:^|\/)assets\/email(?:\/|$)/.test(String(filePath || ''))) {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', EMAIL_ASSET_CACHE_CONTROL);
    }
  }
};
const STATIC_ROOT_FILE_ALLOWLIST = new Set([
  '/favicon.ico',
  '/site.webmanifest',
  '/seshaikhaya.webmanifest',
  '/google033e19e2016a21c2.html', // Search Console verification: keep
  '/config/aboutCommercialProducts.js' // loaded by index.html
]);
app.use('/assets', express.static(path.join(staticRoot, 'assets'), staticFileOptions));
app.use((req, res, next) => {
  if (!['GET', 'HEAD'].includes(req.method) || !STATIC_ROOT_FILE_ALLOWLIST.has(req.path)) return next();
  res.set('Cache-Control', req.path.endsWith('.html') ? 'no-store' : staticCacheControlForUrl(req.originalUrl || req.url));
  return res.sendFile(path.join(staticRoot, req.path), (error) => {
    if (error) next(error.status === 404 || error.code === 'ENOENT' ? undefined : error);
  });
});
app.use((req, res, next) => {
  if (!['GET', 'HEAD'].includes(req.method) || req.path.startsWith('/api/')) return next();
  if (!path.extname(req.path)) return next();
  logNotFound(req);
  res.set('X-Robots-Tag', 'noindex');
  res.set('Cache-Control', 'no-store');
  return res.status(404).type('text/plain').send('Not found');
});

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  return sendPublicIndex(req, res, next);
});

app.use(notFound);
app.use(errorHandler);

const port = parseInt(process.env.PORT || '8080', 10);
const listenHost = process.env.RENDER_INTERNAL_APP === 'true' ? '127.0.0.1' : '0.0.0.0';

async function start() {
  const httpServer = http.createServer(app);
  httpServer.keepAliveTimeout = 120_000;
  httpServer.headersTimeout = 121_000;
  httpServer.on('error', (error) => {
    logger.error('HTTP server failed', {
      code: error?.code,
      message: error?.message,
      port
    });
  });
  await new Promise((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, listenHost, () => {
      httpServer.removeListener('error', reject);
      resolve();
    });
  });
  const address = httpServer.address();
  logger.info(`${ACTIVE_TENANT.brandName} liveness endpoint accepting traffic`, {
    host: typeof address === 'object' && address ? address.address : listenHost,
    port: typeof address === 'object' && address ? address.port : port,
    family: typeof address === 'object' && address ? address.family : null
  });

  if (process.env.DATABASE_URL && process.env.RUN_MIGRATIONS_ON_START !== 'false') {
    await runMigrations();
  } else if (!process.env.DATABASE_URL) {
    logger.warn('Skipping startup migrations because DATABASE_URL is not set');
  }
  if (process.env.DATABASE_URL && typeof db.warmPool === 'function') {
    try {
      const warmResult = await db.warmPool();
      logger.info('Database pool warmed before accepting traffic', warmResult);
    } catch (error) {
      logger.warn('Database pool warmup failed; continuing startup', {
        code: error?.code,
        message: error?.message
      });
    }
  }
  try {
    // Uganda serves the built bundle from disk. Reading the full source here
    // kept a second multi-megabyte copy alive for the life of the process.
    const appBytes = (ACTIVE_COUNTRY_CODE === 'UG' && useBuiltAppBundles())
      ? fs.statSync(builtPublicAppPath).size
      : readCountryAppAsset().body.length;
    renderPublicHtml('/');
    logger.info('Country public assets verified before accepting traffic', {
      country_code: ACTIVE_COUNTRY_CODE,
      app_bytes: appBytes
    });
  } catch (error) {
    logger.error('Country public asset verification failed; refusing unready deployment', {
      country_code: ACTIVE_COUNTRY_CODE,
      message: error.message
    });
    throw error;
  }
  if (harvestAutomationEnabled()) {
    // The X source drip no longer arms here (King dashboard slim-down, 26 Oct 2026):
    // it was paused but still checked every minute. Its tables, routes and
    // manual one-batch run stay; only the background timer is gone.
    startYouTubeSourceDripScheduler(db);
    // Optional daily Uganda rotation: polls hourly but does nothing unless staff
    // switch its timer on (uganda_source_rotation_settings.timer_enabled, off by default).
    startUgandaSourceRotationTimer(db, { logger });
  } else {
    logger.info('Harvest automation schedulers disabled by rollout flag');
  }
  if (!IS_SOUTH_AFRICA) startDailySourceMonitorScheduler(db);
  if (ACTIVE_TENANT.publicFeatures?.marketplace !== false) {
    startMarketplaceLifecycleScheduler(db);
    // The marketplace national drip no longer arms here (26 Oct 2026); it had
    // not run since July. Its tables and the scripts that call it stay.
  }
  if (!IS_SOUTH_AFRICA) {
    startLeadDeskScheduler(db);
    startAgentBookingScheduler(db);
    startVideoStillScheduler(db);
    startTikTokCoverScheduler(db);
    // Daily call-list top-up to 100 (Arthur, 1 Dec 2026). Phones come from a private setting, never the repo.
    require('./services/callListTopUp').startCallListTopUp();
    const whatsappBatchDelay = staggeredBootDelay('whatsapp_batch_summary');
    const whatsappMediaDelay = staggeredBootDelay('whatsapp_media_retry');
    setTimeout(() => whatsappRoutes.startEmployeeBatchSummarySweeper?.(), whatsappBatchDelay).unref?.();
    setTimeout(() => whatsappRoutes.startEmployeeMediaRetrySweeper?.(), whatsappMediaDelay).unref?.();
    logger.info('WhatsApp employee sweepers delayed until after deploy settle', {
      batch_delay_ms: whatsappBatchDelay,
      media_delay_ms: whatsappMediaDelay
    });
    startGreetingNameCache(db);
    // Emails Arthur and Ronald when WhatsApp cannot answer for 10 minutes, and when it is back (8 Dec 2026).
    require('./services/whatsappWatchdogService').startWhatsappWatchdog(db);
    // WhatsApp keeps a file for hours only: what nobody has copied yet is copied
    // after a start and every hour, and our copies go after 90 days (1 Jan 2027).
    require('./services/chatFileService').startChatFileKeeper(db, {
      isTeamNumber: whatsappRoutes.isTeamNumber,
      bootDelayMs: staggeredBootDelay('whatsapp_chat_files')
    });
    // The links of WhatsApp searches, makaug.com/s/…, are kept half a year.
    require('./services/shuffleDeckService').startDeckCleaner(db, { bootDelayMs: staggeredBootDelay('whatsapp_shuffle_decks') });
    startBillingScheduler(db);
    require('./services/payLinkService').startPayLinkScheduler(db);
    // Every morning, the callers' "Names to fix" as a message from King on their dashboard (24 Nov 2026).
    require('./services/callingNames').startNameDigest();
    // Each agent is asked once for their photo and ID, the day after their first property goes live (2 Jan 2027).
    require('./services/agentPhotoIdAskService').startAgentPhotoIdAsk(db, { isTeamNumber: whatsappRoutes.isTeamNumber });
    // Jobs from Phillip still open from before today: one WhatsApp at nine on a working day (2 Jan 2027).
    require('./services/staffJobs').startStaffJobsReminder(db, { phoneForPerson: whatsappRoutes.staffPhoneForPerson });
    // Signed up calls from before #878 that opened no profile (25 Nov 2026): opened once at start-up.
    if (process.env.DATABASE_URL && process.env.SIGNED_UP_BACKFILL !== 'false') {
      setTimeout(() => {
        require('./services/callingFollowThrough').openMissedSignups({ days: 14 })
          .catch((error) => logger.warn('Signed-up backfill failed', { error: error.message }));
      }, require('./utils/schedulerStagger').staggeredBootDelay('signed_up_backfill')).unref?.();
    }
    // Agents who cancelled: their ID and personal details are deleted 30 days
    // after removal (name and number kept), unless they are restored first.
    require('./services/agentGoodbyeService').startFormerAgentDetailScheduler(db, {
      logger,
      bootDelayMs: staggeredBootDelay('former_agent_details')
    });
    // Daily USD/GBP/EUR to UGX rates. The last good rate is loaded from
    // fx_rates at once; the first fetch waits for the deploy to settle.
    require('./services/fxRateService').startFxRateScheduler(db, {
      logger,
      bootDelayMs: staggeredBootDelay('fx_rates')
    });
    // The master contact list (people): reconciled when the source tables
    // change (sign-up, lead, WhatsApp profile) and fully every night.
    require('./services/peopleService').startPeopleScheduler(db, {
      countryCode: ACTIVE_COUNTRY_CODE,
      bootDelayMs: staggeredBootDelay('people_reconcile')
    });
  }
  if (!IS_SOUTH_AFRICA || process.env.FEATURED_ROTATION_SCHEDULER_ENABLED === 'true') {
    startFeaturedRotationScheduler(db);
  } else {
    logger.info('Featured rotation scheduler disabled for South Africa staging');
  }
  runtimeReady = true;
  logger.info(`${ACTIVE_TENANT.brandName} backend ready for traffic`);
  schedulePublicInventoryCountWarmup();
  if (typeof process.send === 'function' && process.connected) {
    const sendRenderHeartbeat = () => {
      if (process.connected) process.send({ type: 'runtime_heartbeat' });
    };
    process.send({ type: 'runtime_ready' });
    const renderHeartbeatTimer = setInterval(sendRenderHeartbeat, 1000);
    renderHeartbeatTimer.unref?.();
  }
  schedulePublicCacheWarmup(`http://127.0.0.1:${port}`);
  scheduleHomepageSeoWarmup();
  scheduleStartupDataRepairs();
  schedulePrivateEvidenceMove();
  schedulePrivateAgentIdMove(db, { logger });
  scheduleTikTokCoverBackfill();
  // Writes WhatsApp alert digest rows only; never sends (area C, 26 Oct 2026).
  require('./services/whatsappAlertDigestService').startWhatsappAlertDigestSchedule();
  startMemoryLog();
  if (process.env.NODE_ENV !== 'test' && process.env.EVENT_LOOP_LAG_LOG !== 'off') startEventLoopLagMonitor({ logger });
}

// One "memory" line a minute, so the trend towards the 512 MB limit is in the logs.
function startMemoryLog() {
  if (process.env.NODE_ENV === 'test' || process.env.MEMORY_LOG === 'off') return;
  const mb = (n) => Math.round(n / 1048576);
  const timer = setInterval(() => {
    const m = process.memoryUsage();
    // The V8 heap ceiling, not the container's 512 MB, is what ends the process
    // with status 134: it sits near half the container unless NODE_OPTIONS says otherwise.
    const heapLimit = require('v8').getHeapStatistics().heap_size_limit;
    const heapPct = Math.round((m.heapUsed / heapLimit) * 100);
    logger.info(`memory phase=minute rss_mb=${mb(m.rss)} heap_used_mb=${mb(m.heapUsed)} heap_total_mb=${mb(m.heapTotal)} external_mb=${mb(m.external)} limit_mb=${Number(process.env.MEMORY_LIMIT_MB || 512)} heap_limit_mb=${mb(heapLimit)} heap_pct=${heapPct}`);
    if (heapPct >= 85) logger.warn(`memory heap at ${heapPct}% of its ${mb(heapLimit)} MB ceiling; the process will abort (exit 134) if this keeps rising`);
  }, 60_000);
  timer.unref?.();
  const tenMinute = setInterval(() => {
    const m = process.memoryUsage();
    logger.info(`memory phase=ten_minute rss_mb=${mb(m.rss)} heap_used_mb=${mb(m.heapUsed)}`);
  }, 10 * 60 * 1000);
  tenMinute.unref?.();
}

// Count queries are heavy. They start after the process is already serving so
// a slow recount cannot hold boot, and a visitor who arrives first shares the
// same in-flight query instead of starting another one.
function schedulePublicInventoryCountWarmup() {
  if (process.env.NODE_ENV === 'test' || !process.env.DATABASE_URL) return;
  const delayMs = 1000;
  const timer = setTimeout(() => {
    warmPublicInventoryCounts(propertiesRoutes.mainPublicOpportunityCountQueries())
      .catch((error) => {
        logger.warn('Public inventory count warmup crashed', { message: error?.message });
      });
  }, delayMs);
  timer.unref?.();
  logger.info('Public inventory counts warming in the background', { delay_ms: delayMs });
}

// Homepage SEO reads run after the instance is already serving, and not in the
// same second as migrations. The first request until then uses the bounded
// fallback inside loadPublicSeoListings.
function scheduleHomepageSeoWarmup() {
  if (process.env.NODE_ENV === 'test' || !process.env.DATABASE_URL) return;
  const delayMs = 90_000 + deployJitterMs();
  const timer = setTimeout(async () => {
    try {
      const [seoSnapshot, homepageListings] = await Promise.all([
        loadPublicSeoInventorySnapshot(db),
        loadPublicSeoListings(db, { limit: 3, homepage: true })
      ]);
      logger.info('Public homepage SEO cache warmed after deploy settle', {
        listings: homepageListings.length,
        generated_at: seoSnapshot?.generatedAt || null,
        html_cache_max_entries: PUBLIC_HTML_CACHE_MAX_ENTRIES,
        delay_ms: delayMs,
        marker: 'makaug-always-on-whatsapp-runtime-20260814'
      });
    } catch (error) {
      logger.warn('Public homepage SEO warmup failed; the first live request will use the bounded fallback', {
        code: error?.code,
        message: error?.message
      });
    }
  }, delayMs);
  timer.unref?.();
  logger.info('Public homepage SEO warmup scheduled after deploy settle', { delay_ms: delayMs });
}

// One-off tidy-ups that are safe to repeat on every start: move inline agent ID
// photos into private storage. The delay sits after the harvest schedulers so
// a deploy does not run repairs in the same minute as the drip ticks.
// Quarantined listing evidence: copy it into private storage, point staff
// previews at the staff-only route, then remove the public copy. Safe to repeat.
// Agent / broker ID documents kept as s3:// refs in the public media bucket
// move into Postgres, then the bucket copy is removed. Runs after boot and
// every 10 minutes. Safe to repeat.
function schedulePrivateAgentIdMove(db, { logger }) {
  try {
    require('./services/privateAgentIdService').schedulePrivateAgentIdMove(db, { logger });
  } catch (error) {
    logger.warn('Private agent ID move not scheduled', { message: error.message });
  }
}

function schedulePrivateEvidenceMove() {
  if (process.env.NODE_ENV === 'test' || process.env.PRIVATE_EVIDENCE_MOVE === 'off') return;
  const timer = setTimeout(async () => {
    try {
      const { privatizeExistingEvidence } = require('./services/privateEvidenceService');
      const moved = await privatizeExistingEvidence(db, { logger });
      logger.info('Private evidence move finished', moved);
    } catch (error) {
      logger.warn('Private evidence move skipped:', error.message || String(error));
    }
  }, 45_000);
  timer.unref?.();
}

// Once only (run-id tiktok-covers-3012): add real covers to live TikTok
// listings that have only a placeholder. Non-blocking, 60 s after boot.
function scheduleTikTokCoverBackfill() {
  try {
    require('./services/tiktokCoverBootBackfill').scheduleBootBackfill(db, { logger, countryCode: ACTIVE_COUNTRY_CODE });
  } catch (error) {
    logger.warn('TikTok cover backfill not scheduled', { message: error.message });
  }
}

function scheduleStartupDataRepairs() {
  if (process.env.NODE_ENV === 'test' || process.env.STARTUP_DATA_REPAIRS === 'off') return;
  const timer = setTimeout(async () => {
    try {
      const { migrateInlineAgentIdentityDocuments } = require('./services/agentIdentityStorageService');
      let total = { agents_moved: 0, users_moved: 0, failed: 0 };
      for (let round = 0; round < 20; round += 1) {
        const r = await migrateInlineAgentIdentityDocuments(db, { limit: 50, logger });
        if (r.skipped_no_storage) break;
        total = { agents_moved: total.agents_moved + r.agents_moved, users_moved: total.users_moved + r.users_moved, failed: total.failed + r.failed };
        if (!r.agents_moved && !r.users_moved) break;
      }
      if (total.agents_moved || total.users_moved || total.failed) logger.info('Agent ID photos moved to private storage', total);
    } catch (error) {
      logger.warn('Agent ID photo move skipped:', error.message || String(error));
    }
    // Agents approved in the last two weeks who never got their welcome pack
    // (e.g. approved by a route that skipped it): one at a time, no video rendering.
    try {
      const { runAgentApprovalFollowUps } = require('./routes/admin');
      await require('./services/agentWelcomeCatchUpService').runWelcomeCatchUp({ db, runFollowUps: runAgentApprovalFollowUps, logger });
    } catch (error) {
      logger.warn('Agent welcome catch-up skipped:', error.message || String(error));
    }
    // Plot titles / land-as-student restore. Migration 211 did this during
    // boot and took the site down; 216 only creates the backup table.
    // Each batch is its own short transaction on the background pool.
    try {
      const { runPlotTitleRestore216 } = require('./scripts/run-plot-title-restore-216');
      const restore = await runPlotTitleRestore216(db, { logger });
      if (restore && !restore.skipped && (restore.updated || restore.stopped_early)) {
        logger.info('Plot title restore 216 finished a pass', restore);
      }
    } catch (error) {
      logger.warn('Plot title restore 216 skipped:', error.message || String(error));
    }
    // Area-centre auto-pins for approved listings that still have no pin.
    // Migration 217 only creates the backup table. The listing updates
    // run here, in batches of 20, after the process is already serving.
    try {
      const { runAutoPinMissingAreaCentres217 } = require('./scripts/run-auto-pin-missing-area-centres-217');
      const autoPin = await runAutoPinMissingAreaCentres217(db, { logger });
      if (autoPin && !autoPin.skipped && (autoPin.updated || autoPin.stopped_early)) {
        logger.info('Auto-pin 217 finished a pass', autoPin);
      }
    } catch (error) {
      logger.warn('Auto-pin 217 skipped:', error.message || String(error));
    }
    // Restore moderation_notes wiped by the staff-preview approval
    // boilerplate. Migration 220 only creates the backup table. The
    // listing updates run here, in batches of 20, after the process
    // is already serving.
    try {
      const { runModerationNotesRestore220 } = require('./scripts/run-moderation-notes-restore-220');
      const notesRestore = await runModerationNotesRestore220(db, { logger });
      if (notesRestore && !notesRestore.skipped && (notesRestore.updated || notesRestore.stopped_early)) {
        logger.info('Moderation notes restore 220 finished a pass', notesRestore);
      }
    } catch (error) {
      logger.warn('Moderation notes restore 220 skipped:', error.message || String(error));
    }
    // Benard Gaita's Mukono listing and its duplicate (Arthur, 13 Nov
    // 2026). Migration 224 only creates the backup table.
    try {
      const { runBenardMukonoFix224 } = require('./scripts/run-benard-mukono-fix-224');
      const benardFix = await runBenardMukonoFix224(db, { logger });
      if (benardFix && !benardFix.skipped && (benardFix.updated || benardFix.stopped_early)) {
        logger.info('Benard Mukono fix 224 finished a pass', benardFix);
      }
    } catch (error) {
      logger.warn('Benard Mukono fix 224 skipped:', error.message || String(error));
    }
    // 003434 reopened with its 3 photos, 49C4BA rejected (Arthur, 14 Nov
    // 2026). Migration 225 only creates the backup table.
    try {
      const { runModerationReversal225 } = require('./scripts/run-moderation-reversal-225');
      const reversal = await runModerationReversal225(db, { logger });
      if (reversal && !reversal.skipped && (reversal.updated || reversal.stopped_early)) {
        logger.info('Moderation reversal 225 finished a pass', reversal);
      }
    } catch (error) {
      logger.warn('Moderation reversal 225 skipped:', error.message || String(error));
    }
    // Placeholder found-online titles and pasted WhatsApp copy (Arthur,
    // 20 Nov 2026). Migration 241 only creates the backup table.
    try {
      const { runPlaceholderTitlesAndPastedCopy241 } = require('./scripts/run-placeholder-titles-and-pasted-copy-241');
      const titleFix = await runPlaceholderTitlesAndPastedCopy241(db, { logger });
      if (titleFix && !titleFix.skipped && (titleFix.updated || titleFix.stopped_early)) {
        logger.info('Placeholder titles and pasted copy fix 241 finished a pass', titleFix);
      }
    } catch (error) {
      logger.warn('Placeholder titles and pasted copy fix 241 skipped:', error.message || String(error));
    }
    // Split combined adverts and set the Namanve USD price (Arthur,
    // 20 Nov 2026). Migration 242 only creates the backup table.
    try {
      const { runSplitMultiPlotListings242 } = require('./scripts/run-split-multi-plot-listings-242');
      const splitFix = await runSplitMultiPlotListings242(db, { logger });
      if (splitFix && !splitFix.skipped && (splitFix.updated || splitFix.stopped_early)) {
        logger.info('Split multi-plot listings fix 242 finished a pass', splitFix);
      }
    } catch (error) {
      logger.warn('Split multi-plot listings fix 242 skipped:', error.message || String(error));
    }
    // Map-pin cleanup approved by Arthur on 19 Dec 2026: exactly the 160
    // reviewed pin repairs, batch map-pin-cleanup-2026-12-19, backed up first.
    try {
      const { runMapPinCleanup20261219 } = require('./scripts/run-map-pin-cleanup-20261219');
      const pinCleanup = await runMapPinCleanup20261219(db, { logger });
      if (pinCleanup && !pinCleanup.skipped && (pinCleanup.updated || pinCleanup.stopped_early)) {
        logger.info('Map-pin cleanup 2026-12-19 finished a pass', pinCleanup);
      }
    } catch (error) {
      logger.warn('Map-pin cleanup 2026-12-19 skipped:', error.message || String(error));
    }
    // Restore full descriptions replaced by the one-line offer summary on the
    // review form (29 Dec 2026). Only properties.description changes, and a row
    // already restored no longer matches, so repeats do nothing.
    try {
      const { run } = require('./scripts/backfill-one-line-descriptions');
      const restored = await run(db, { apply: true });
      if (restored.updated || restored.candidates) {
        logger.info('One-line description restore finished a pass', {
          candidates: restored.candidates,
          updated: restored.updated,
          refs: restored.report.map((item) => item.ref)
        });
      }
    } catch (error) {
      logger.warn('One-line description restore skipped:', error.message || String(error));
    }
  }, staggeredBootDelay('startup_data_repairs'));
  timer.unref?.();
}

start().catch((error) => {
  logger.error('Startup failed', error);
  process.exit(1);
});
