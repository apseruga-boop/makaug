'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const {
  PUBLIC_FORBIDDEN_STRINGS,
  isProtectedPath,
  roleCanAccessProtectedPath,
  renderProtectedLoginShell,
  sanitizePublicHtml
} = require('../services/publicHtmlSanitizer');
const {
  buildOtpSuccessPayload,
  dashboardForUser,
  normalizeSignupAudience,
  roleForSignup
} = require('../services/authFlowService');
const { EMAIL_NOTIFICATION_EVENT_MATRIX } = require('../services/emailNotificationEventMatrix');
const { buildListingReference, isListingReference } = require('../services/listingReferenceService');
const { buildListingWhatsappMessage, buildWhatsAppUrl } = require('../services/whatsappLinkService');
const { savedSearchMatchesListing } = require('../services/alertSchedulerService');
const { normalizePaymentStatus, paymentProviderConfigured } = require('../services/paymentProviderService');
const { isSmsOtpDeliveryConfirmed } = require('../services/phoneOtpDeliveryService');
const { notificationStatusFromDelivery } = require('../services/notificationLogService');
const { buildMortgageEstimate, computeMonthlyRepayment: computeMortgagePayment } = require('../services/mortgageCalculatorService');
const { HOW_TO_VIDEO_SLOTS } = require('../config/howToVideos');
const {
  LANGUAGE_REGISTRY,
  SUPPORTED_AI_LANGUAGES,
  languageDisplayName,
  normalizeLanguageCode,
  toCanonicalLanguageCode,
  toLegacyLanguageCode,
  shouldUseEnglishFallback
} = require('../config/languageRegistry');
const {
  DEFAULT_SEARCH_RADIUS_MILES,
  haversineKm,
  isPointInUganda,
  normalizeRadiusKm,
  normalizeRadiusMiles,
  roundLocationForAnalytics
} = require('../services/locationSearchService');
const { applyUgandaHomepage } = require('../packages/shared-country-core');

const PUBLIC_ROUTES = [
  '/',
  '/for-sale',
  '/to-rent',
  '/student-accommodation',
  '/students',
  '/land',
  '/off-plan',
  '/commercial',
  '/brokers',
  '/mortgage',
  '/advertise',
  '/marketplace',
  '/about',
  '/how-it-works',
  '/careers',
  '/help',
  '/safety',
  '/anti-fraud',
  '/privacy-policy',
  '/cookie-policy',
  '/terms',
  '/report-fraud',
  '/list-property',
  '/login'
];

const PUBLIC_ROUTE_MARKERS = {
  '/': ['makaug: find your next home, land, rental, or student room'],
  '/for-sale': ['For Sale', 'No homes for sale', 'Save Search'],
  '/to-rent': ['To Rent', 'No rentals', 'Save Search'],
  '/student-accommodation': ['Student accommodation', 'Campus', 'No student rooms'],
  '/students': ['Student accommodation', 'Campus', 'No student rooms'],
  '/land': ['Land', 'No land listings', 'title'],
  '/off-plan': ['Find your future home, before it is built', 'New projects', 'List an off-plan project'],
  '/commercial': ['Commercial', 'No commercial spaces', 'business'],
  '/brokers': ['Brokers', 'Find your perfect broker', 'Broker directory'],
  '/mortgage': ['Mortgage Finder', 'Repayment calculator', 'Gross Monthly Income Required'],
  '/advertise': ['Advertise', 'Campaign', 'Sponsored'],
  '/marketplace': ['Find trusted property professionals', 'Register your property service', 'Uganda property services'],
  '/about': ['About makaug', 'Standard products', 'Advertise with makaug'],
  '/how-it-works': ['How makaug Works', 'List property'],
  '/careers': ['Careers at makaug', 'Field agent signup'],
  '/help': ['Help Centre', 'WhatsApp support'],
  '/safety': ['Safety Tips', 'Verify before paying'],
  '/anti-fraud': ['Fraud', 'Report suspicious'],
  '/privacy-policy': ['Privacy Policy', 'Data protection'],
  '/cookie-policy': ['Cookie Policy', 'Cookies'],
  '/terms': ['Terms and Conditions', 'Legal review'],
  '/report-fraud': ['Fraud', 'Report suspicious'],
  '/list-property': ['List Property', 'Find address or place', 'Submit for review'],
  '/login': ['Opening your makaug.com account panel', 'Open account panel']
};

const PUBLIC_ROUTE_ACTIVE_IDS = {
  '/': 'page-home',
  '/for-sale': 'page-sale',
  '/to-rent': 'page-rent',
  '/student-accommodation': 'page-students',
  '/students': 'page-students',
  '/land': 'page-land',
  '/off-plan': 'page-off-plan',
  '/commercial': 'page-commercial',
  '/brokers': 'page-brokers',
  '/mortgage': 'page-mortgage',
  '/advertise': 'page-advertise',
  '/marketplace': 'page-marketplace',
  '/about': 'page-about',
  '/how-it-works': 'page-how-it-works',
  '/careers': 'page-careers',
  '/help': 'page-help',
  '/safety': 'page-safety',
  '/anti-fraud': 'page-fraud',
  '/privacy-policy': 'page-privacy-policy',
  '/cookie-policy': 'page-cookie-policy',
  '/terms': 'page-terms',
  '/report-fraud': 'page-fraud',
  '/list-property': 'page-list-property',
  '/login': 'page-login'
};

const FORBIDDEN_PUBLIC_IDS = [
  'page-account',
  'page-finder-dashboard',
  'page-student-dashboard',
  'page-agent-dashboard',
  'page-field-dashboard',
  'page-staff-dashboard',
  'page-advertiser-dashboard',
  'page-admin-dashboard',
  'page-admin-setup-status',
  'admin-evidence-modal',
  'admin-whatsapp-modal',
  'admin-photo-delete-modal',
  'list-choice-modal',
  'listing-submit-modal',
  'save-property-modal',
  'auth-modal',
  'looking-modal',
  'broker-reg-modal',
  'preview-photo-modal',
  'detail-photo-modal',
  'off-plan-create-modal'
];

function assertNoProtectedStrings(label, html) {
  for (const forbidden of PUBLIC_FORBIDDEN_STRINGS) {
    assert(!html.includes(forbidden), `${label} leaked protected string: ${forbidden}`);
  }
  assert(!/moderation/i.test(html), `${label} leaked moderation text`);
  assert(!/Inquiry Number:\s*-/i.test(html.replace(/<[^>]*>/g, ' ')), `${label} leaked blank inquiry reference`);
}

function normalizeText(html) {
  return html.replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function assertNoProtectedIds(label, html) {
  for (const id of FORBIDDEN_PUBLIC_IDS) {
    if (label === '/list-property' && id === 'listing-submit-modal') continue;
    if (label === '/list-property' && id === 'list-choice-modal') continue;
    assert(!html.includes(`id="${id}"`), `${label} leaked protected/modal id: ${id}`);
  }
}

function run() {
  const sourceHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const appSource = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  const frontendSource = `${sourceHtml}\n${appSource}`;
  const propertySeekerRoutes = fs.readFileSync(path.join(__dirname, '..', 'routes', 'property-seeker.js'), 'utf8');
  const studentRoutes = fs.readFileSync(path.join(__dirname, '..', 'routes', 'student.js'), 'utf8');
  const fieldAgentRoutes = fs.readFileSync(path.join(__dirname, '..', 'routes', 'field-agent.js'), 'utf8');
  const agentsRoutes = fs.readFileSync(path.join(__dirname, '..', 'routes', 'agents.js'), 'utf8');
  const adminRoutes = fs.readFileSync(path.join(__dirname, '..', 'routes', 'admin.js'), 'utf8');
  const adminAgentsRoutes = fs.readFileSync(path.join(__dirname, '..', 'routes', 'admin-agents.js'), 'utf8');
  const authRoutes = fs.readFileSync(path.join(__dirname, '..', 'routes', 'auth.js'), 'utf8');
  const serverSource = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const authFlowServiceSource = fs.readFileSync(path.join(__dirname, '..', 'services', 'authFlowService.js'), 'utf8');
  const advertisingRoutes = fs.readFileSync(path.join(__dirname, '..', 'routes', 'advertising.js'), 'utf8');
  const aiRoutes = fs.readFileSync(path.join(__dirname, '..', 'routes', 'ai.js'), 'utf8');
  const aiAgentOrchestratorService = fs.readFileSync(path.join(__dirname, '..', 'services', 'aiAgentOrchestratorService.js'), 'utf8');
  const healthRoutes = fs.readFileSync(path.join(__dirname, '..', 'routes', 'health.js'), 'utf8');
  const whatsappRoutes = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');
  const aiServiceSource = fs.readFileSync(path.join(__dirname, '..', 'services', 'aiService.js'), 'utf8');
  const whatsappWebBridgeServiceSource = fs.readFileSync(path.join(__dirname, '..', 'services', 'whatsappWebBridgeService.js'), 'utf8');
  const whatsappWebCopilotScript = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'whatsapp-web-copilot.js'), 'utf8');
  const languageRegistrySource = fs.readFileSync(path.join(__dirname, '..', 'config', 'languageRegistry.js'), 'utf8');
  const alertSchedulerSource = fs.readFileSync(path.join(__dirname, '..', 'services', 'alertSchedulerService.js'), 'utf8');
  const leadService = fs.readFileSync(path.join(__dirname, '..', 'services', 'leadService.js'), 'utf8');
  const phoneOtpDeliveryServiceSource = fs.readFileSync(path.join(__dirname, '..', 'services', 'phoneOtpDeliveryService.js'), 'utf8');
  const whatsappNotificationServiceSource = fs.readFileSync(path.join(__dirname, '..', 'services', 'whatsappNotificationService.js'), 'utf8');
  const propertiesRoutes = fs.readFileSync(path.join(__dirname, '..', 'routes', 'properties.js'), 'utf8');
  const locationSearchServiceSource = fs.readFileSync(path.join(__dirname, '..', 'services', 'locationSearchService.js'), 'utf8');
  const translationProviderServiceSource = fs.readFileSync(path.join(__dirname, '..', 'services', 'translationProviderService.js'), 'utf8');
  const contactRoutes = fs.readFileSync(path.join(__dirname, '..', 'routes', 'contact.js'), 'utf8');
  const mortgageRoutes = fs.readFileSync(path.join(__dirname, '..', 'routes', 'mortgage.js'), 'utf8');
  const listingModerationService = fs.readFileSync(path.join(__dirname, '..', 'services', 'listingModerationService.js'), 'utf8');
  const emailLogService = fs.readFileSync(path.join(__dirname, '..', 'services', 'emailLogService.js'), 'utf8');
  const whatsappMessageLogService = fs.readFileSync(path.join(__dirname, '..', 'services', 'whatsappMessageLogService.js'), 'utf8');
  const clickProbeScript = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'probe-click-actions.js'), 'utf8');
  const backendConnectionProbeScript = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'probe-backend-connections.js'), 'utf8');
  const backendReadinessReport = fs.readFileSync(path.join(__dirname, '..', 'docs', 'backend-readiness-report.md'), 'utf8');
  const backendTraceabilityMatrix = fs.readFileSync(path.join(__dirname, '..', 'docs', 'backend-traceability-matrix.md'), 'utf8');
  const goLiveManualQa = fs.readFileSync(path.join(__dirname, '..', 'docs', 'go-live-manual-qa.md'), 'utf8');
  const fieldAgentSetupDoc = fs.readFileSync(path.join(__dirname, '..', 'docs', 'field-agent-live-setup.md'), 'utf8');
  const kingDashboardControlMap = fs.readFileSync(path.join(__dirname, '..', 'docs', 'king-dashboard-control-map.md'), 'utf8');
  const task3Migration = fs.readFileSync(path.join(__dirname, '..', 'db', 'migrations', '033_task3_engagement_crm.sql'), 'utf8');
  const task4Migration = fs.readFileSync(path.join(__dirname, '..', 'db', 'migrations', '034_task4_super_admin_alerts_payments.sql'), 'utf8');
  const missedCallMigration = fs.readFileSync(path.join(__dirname, '..', 'db', 'migrations', '037_whatsapp_missed_call_leads.sql'), 'utf8');
  const aiCeoMigration = fs.readFileSync(path.join(__dirname, '..', 'db', 'migrations', '038_ai_ceo_operating_system.sql'), 'utf8');
  const superAdminScript = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'create-super-admin.js'), 'utf8');
  for (const publicRoute of PUBLIC_ROUTES) {
    const publicHtml = sanitizePublicHtml(sourceHtml, { pathname: publicRoute });
    const publicText = normalizeText(publicHtml);
    assertNoProtectedStrings(publicRoute, publicHtml);
    assertNoProtectedIds(publicRoute, publicHtml);
    assert(!publicText.includes('This area only This area only'), `${publicRoute} has duplicate location-scope labels`);
    assert(/class="[^"]*\bactive\b[^"]*"/.test(publicHtml), `${publicRoute} should have an active public content section`);
    const activeId = PUBLIC_ROUTE_ACTIVE_IDS[publicRoute];
    assert(new RegExp(`id="${activeId}"[^>]*class="[^"]*\\bactive\\b[^"]*"`, 'i').test(publicHtml), `${publicRoute} should activate ${activeId}`);
    const markers = PUBLIC_ROUTE_MARKERS[publicRoute] || [];
    assert(markers.some((marker) => publicText.toLowerCase().includes(marker.toLowerCase())), `${publicRoute} missing route-specific content marker`);
    assert(!publicHtml.includes('id="page-admin-docs"'), `${publicRoute} leaked admin docs`);
    assert(!publicHtml.includes('id="page-admin-setup-status"'), `${publicRoute} leaked owner setup status`);
  }

  const homeHtml = sanitizePublicHtml(sourceHtml, { pathname: '/' });
  assert.doesNotThrow(
    () => applyUgandaHomepage(homeHtml),
    'homepage shared components must be rebuilt whenever the canonical navigation or homepage changes'
  );
  const homeText = normalizeText(homeHtml);
  assert(homeHtml.includes('id="page-home"'), 'homepage should render the homepage section');
  assert(!homeHtml.includes('id="page-list-property"'), 'homepage should not render the full list-property route');
  assert(!homeHtml.includes('id="page-about"'), 'homepage should not render the full about route');
  assert(!homeHtml.includes('id="page-mortgage"'), 'homepage should not render the full mortgage route');
  assert(!homeHtml.includes('id="page-fraud"'), 'homepage should not render the full fraud route');
  assert(!homeText.includes('# List Your Property - Free'), 'homepage should not contain raw list-property heading');
  assert(homeText.includes('List Property'), 'homepage should show the short List Property CTA');
  assert(!homeText.includes('List your property for free'), 'homepage header should not use the long list-property CTA');
  assert(!homeText.includes('Listing submitted successfully'), 'homepage should not contain listing success panel');
  assert(!homeText.includes('Inquiry Number'), 'homepage should not contain inquiry number text before submission');
  assert(!homeText.includes('Our Mission'), 'homepage should not contain full about page body');
  assert(homeText.includes('Saved'), 'anonymous homepage should keep the saved entry point');
  assert(homeText.includes('Sign In'), 'anonymous homepage should show Sign In');
  assert(!homeText.includes('Dashboard'), 'anonymous homepage should not show Dashboard before auth');
  assert(!homeText.includes('Sign Out'), 'anonymous homepage should not show Sign Out before auth');
  assert(homeText.includes('makaug: find your next home, land, rental, or student room'), 'homepage hero copy should be the go-live wording');
  assert(!homeText.includes('Discover your perfect maka'), 'old incomplete homepage hero copy should be gone');
  assert(/id="top-signout-link"[^>]*><\/a>/.test(sourceHtml), 'public header sign-out link should start empty until auth is present');
  assert(/id="top-dashboard-link"[^>]*><\/a>/.test(sourceHtml), 'public header dashboard link should start empty until auth is present');
  assert(frontendSource.includes('id="top-dashboard-link"'), 'logged-in header dashboard link target should exist');
  assert(frontendSource.includes('openSignedInDashboard()'), 'dashboard header link should route to the role dashboard');
  assert(frontendSource.includes('translateListingLabel("Sign Out")'), 'logged-in header should inject Sign Out through auth UI');
  assert(frontendSource.includes('? "Admin"'), 'super admin/admin should see Admin in logged-in header');
  assert(homeText.includes('© 2026 makaug.com. All rights reserved.'), 'homepage footer should use lowercase public brand copyright');
  assert(!homeText.includes('© 2026 Uganda Property'), 'old Uganda Property footer should be gone');
  const oldBrand = 'Maka' + 'Ug';
  for (const badBrandText of [
    `Use ${oldBrand} in 7 Ugandan languages`,
    `Welcome to ${oldBrand}`,
    `Create your free ${oldBrand} account to:`,
    `You authorize ${oldBrand}`,
    `${oldBrand} may contact`,
    `keep ${oldBrand} safer`,
    `Hello+${oldBrand}+`,
    `Hello%20${oldBrand}%20`,
    'MakarUG',
    'Makar'
  ]) {
    assert(!homeText.includes(badBrandText), `public-facing homepage text should use lowercase brand display: ${badBrandText}`);
  }
  assert(frontendSource.includes('BrandConfig') && frontendSource.includes('productDisplayName: "makaug.com"'), 'public brand display should be controlled by BrandConfig');
  assert(frontendSource.includes('function navigatePublicRoute'), 'frontend should have a SPA route navigator to prevent full-page public route reloads');
  assert(frontendSource.includes('installPublicRouteInterceptor'), 'frontend should install the public route click interceptor');
  assert(frontendSource.includes('window.history.pushState({ page, source: options.source || "spa_link" }'), 'public route navigation should push history without reloading');
  assert(!frontendSource.includes('window.scrollTo({ top: 0, behavior: "smooth" })'), 'route switches should not use smooth scrolling that causes visible transition lag');
  assert(frontendSource.includes('closeRouteTransientModals'), 'route switches should close route-specific modal overlays');
  assert(fs.existsSync(path.join(__dirname, '..', 'scripts', 'probe-route-transitions.js')), 'route transition probe should exist');
  assert(!frontendSource.includes('Makar') && !frontendSource.includes('Makai') && !frontendSource.includes('Makaid') && !frontendSource.includes('makaug.co.uk'), 'public source should not contain wrong brand variants');
  assert.strictEqual(toCanonicalLanguageCode('rukiga'), 'rkg', 'Rukiga should have a canonical language code');
  assert.strictEqual(toCanonicalLanguageCode('runyankole'), 'rnynk', 'Runyankole should have a canonical language code');
  assert.strictEqual(Object.keys(LANGUAGE_REGISTRY).length, 9, 'language registry should expose nine supported languages');
  assert(LANGUAGE_REGISTRY.am && LANGUAGE_REGISTRY.am.displayName === 'Amharic', 'language registry should define Amharic');
  assert(LANGUAGE_REGISTRY.ar && LANGUAGE_REGISTRY.ar.displayName === 'Arabic', 'language registry should define Arabic');
  assert.strictEqual(LANGUAGE_REGISTRY.ar.direction, 'rtl', 'Arabic should be marked as right-to-left');
  assert.strictEqual(toLegacyLanguageCode('8'), 'am', 'WhatsApp language option 8 should select Amharic');
  assert.strictEqual(toLegacyLanguageCode('9'), 'ar', 'WhatsApp language option 9 should select Arabic');
  assert.strictEqual(toLegacyLanguageCode('amharic'), 'am', 'Amharic alias should resolve to legacy am code');
  assert.strictEqual(toLegacyLanguageCode('arabic'), 'ar', 'Arabic alias should resolve to legacy ar code');
  assert.strictEqual(toLegacyLanguageCode('العربية'), 'ar', 'Arabic native alias should resolve to legacy ar code');
  assert.strictEqual(languageDisplayName('am'), 'Amharic', 'language display name should include Amharic');
  assert.strictEqual(languageDisplayName('ar'), 'Arabic', 'language display name should include Arabic');
  assert.strictEqual(SUPPORTED_AI_LANGUAGES.am, 'Amharic', 'AI language list should include Amharic');
  assert.strictEqual(SUPPORTED_AI_LANGUAGES.ar, 'Arabic', 'AI language list should include Arabic');
  assert.strictEqual(normalizeLanguageCode('rkg'), 'rn', 'Rukiga should preserve legacy rn code for current UI compatibility');
  assert.strictEqual(normalizeLanguageCode('rnynk'), 'ny', 'Runyankole should preserve legacy ny code for current UI compatibility');
  assert(sourceHtml.includes('value="am">Amharic</option>'), 'public language dropdowns should include Amharic');
  assert(sourceHtml.includes('value="ar">Arabic</option>'), 'public language dropdowns should include Arabic');
  assert(sourceHtml.includes('amharic-i18n-20260529'), 'public HTML should bump the app asset version when Amharic UI changes');
  assert(sourceHtml.includes('arabic-i18n-20260606'), 'public HTML should bump the app asset version when Arabic UI changes');
  assert(frontendSource.includes('I18N_UI.am'), 'frontend UI translations should include Amharic');
  assert(frontendSource.includes('I18N_UI.ar'), 'frontend UI translations should include Arabic');
  assert(!frontendSource.includes('Tii ki makaug i lok 7 me Uganda'), 'frontend language packs should not show stale seven-language copy');
  assert(frontendSource.includes('CONTENT_I18N.am'), 'content translations should include Amharic');
  assert(frontendSource.includes('CONTENT_I18N.ar'), 'content translations should include Arabic');
  assert(frontendSource.includes('PROPERTY_UI_I18N.am'), 'property page translations should include Amharic');
  assert(frontendSource.includes('PROPERTY_UI_I18N.ar'), 'property page translations should include Arabic');
  assert(frontendSource.includes('LISTING_LABEL_I18N_SUPPLEMENTAL.am'), 'listing labels should include Amharic');
  assert(frontendSource.includes('LISTING_LABEL_I18N_SUPPLEMENTAL.ar'), 'listing labels should include Arabic');
  assert(frontendSource.includes('document.documentElement.dir = currentLang === "ar" ? "rtl" : "ltr"'), 'frontend should switch document direction for Arabic');
  assert(whatsappRoutes.includes("'8': 'am'"), 'WhatsApp language menu should route option 8 to Amharic');
  assert(whatsappRoutes.includes("'9': 'ar'"), 'WhatsApp language menu should route option 9 to Arabic');
  assert.strictEqual(shouldUseEnglishFallback('rukiga'), true, 'Rukiga must use English fallback until reviewed translations exist');
  assert(LANGUAGE_REGISTRY.rkg && LANGUAGE_REGISTRY.rkg.fallbackLanguage === 'en', 'language registry should define Rukiga fallback');
  assert(languageRegistrySource.includes('Do not use Kinyarwanda for Rukiga or Runyankole'), 'language registry should guard against Kinyarwanda substitution');
  assert(languageRegistrySource.includes('providerSupport'), 'language registry should document provider support per language');
  assert(languageRegistrySource.includes('humanReviewRequired'), 'language registry should document human review status per language');
  assert(translationProviderServiceSource.includes('human_table_then_provider_then_english'), 'translation provider should use safe fallback strategy');
  assert(frontendSource.includes('ABOUT_PAGE_I18N_EN'), 'About page body should use the approved content i18n pack');
  assert(frontendSource.includes('function applyAboutLanguageUI'), 'About page should apply body translations on language switch');
  assert(frontendSource.includes('window.MAKAUG_MISSING_TRANSLATIONS'), 'missing content translations should be logged in the browser session');
  assert(aiServiceSource.includes('wrong_nearby_language_guard'), 'AI replies should guard against nearby-language substitution');
  assert(aiServiceSource.includes('Do not use Kinyarwanda'), 'AI prompts should explicitly block Kinyarwanda fallback for Rukiga/Runyankole');
  assert(whatsappRoutes.includes("shouldUseEnglishFallback(raw)"), 'WhatsApp language resolver should apply registry fallback rules');

  const listPropertyHtml = sanitizePublicHtml(sourceHtml, { pathname: '/list-property' });
  const listPropertyText = normalizeText(listPropertyHtml);
  assert(listPropertyHtml.includes('id="page-list-property"'), '/list-property should render the listing form route');
  assert(listPropertyHtml.includes('id="list-choice-modal"'), '/list-property should include the listing path choice modal');
  assert(listPropertyHtml.includes('Choose the listing type, then pick List Online or List through WhatsApp.'), '/list-property choice modal should explain both listing paths');
  assert(listPropertyHtml.includes('id="list-choice-online-btn"'), '/list-property choice modal should include List Online action');
  assert(listPropertyHtml.includes('id="lp-whatsapp-option-btn"'), '/list-property choice modal should include WhatsApp AI action');
  assert(listPropertyHtml.includes('chooseListPropertyOnline'), '/list-property should open the form only after choosing online listing');
  assert(listPropertyHtml.includes('chooseListPropertyWhatsApp'), '/list-property should open WhatsApp AI from the listing choice');
  assert(listPropertyHtml.includes('lp-theme-student'), '/list-property should include the student accommodation theme');
  assert(frontendSource.includes('Student accommodation uses a purple campus flow'), '/list-property should explain the student accommodation colour/theme flow');
  assert(listPropertyHtml.includes('id="lp-wizard-shell" class="hidden'), '/list-property form should be gated until the user chooses List online');
  assert(listPropertyHtml.includes('id="listing-submit-modal"'), '/list-property should include the hidden post-submit success modal');
  assert(/id="listing-submit-modal"[^>]*class="modal-overlay"/.test(listPropertyHtml), 'listing submit modal should be hidden by default');
  assert(!/id="listing-submit-modal"[^>]*class="[^"]*\bopen\b/i.test(listPropertyHtml), 'listing submit modal should not be open before submission');
  assert(listPropertyText.includes('List Property'), '/list-property should use short page title');
  assert(!listPropertyText.includes('Always 100% Free.'), '/list-property must not claim listings are always free');
  assert(listPropertyText.includes('You pay from the day it is approved.'), '/list-property should say owners pay from approval');
  assert(listPropertyText.includes('One private listing costs UGX 20,000 per listing, per month'), '/list-property should state the current price');
  assert(!listPropertyText.includes('List Your Property - Free'), '/list-property should not use old long free title');
  assert(listPropertyText.includes('Find address or place'), '/list-property should show address-first location flow');
  assert(listPropertyHtml.includes('id="lp-current-location-btn"'), '/list-property should include share current location button');
  assert(frontendSource.includes('function shareLpCurrentLocation'), '/list-property current-location button needs a JS handler');
  assert(frontendSource.includes('Location captured. Please move the pin if needed'), 'current-location flow should tell users to adjust and confirm the pin');
  assert(frontendSource.includes('Location permission was denied. Search for an address or place instead.'), 'current-location flow should handle denied permission');
  assert(frontendSource.includes('The location appears outside Uganda. Search for a Ugandan address or place instead.'), 'current-location flow should block overseas listing pins');
  // C18 (10 Oct 2026): Google Maps is gone; the typed address flow uses the Uganda place catalogue and OSM.
  assert(!frontendSource.includes('&libraries=places'), 'no Google Maps loader may ship (C18)');
  assert(frontendSource.includes('function ensureGoogleMapsApi(){return Promise.resolve(false)}') || /function ensureGoogleMapsApi\(\)\s*\{\s*return Promise\.resolve\(false\);?\s*\}/.test(frontendSource), 'the Google loader is a no-op (C18)');
  assert(/<details\s+id="lp-location-advanced"[^>]*>/i.test(listPropertyHtml), '/list-property should keep advanced location details collapsed');
  assert(!/<details\s+id="lp-location-advanced"[^>]*\sopen\b/i.test(listPropertyHtml), 'advanced location details should be collapsed by default');
  assert(listPropertyHtml.includes('data-listing-translation-preview="1"'), 'listing description translation preview should exist');
  assert(frontendSource.includes('function removeLpSelectedPhoto'), '/list-property photo cards should let users remove unwanted selected photos before submission');
  assert(frontendSource.includes('reindexLpPhotoAssignments'), 'photo removal should preserve category assignments by photo identity instead of stale array indexes');
  assert(frontendSource.includes('LP_MAX_SUBMITTED_PHOTO_BYTES'), 'listing photos should be compressed below the backend upload limit before submission');
  assert(frontendSource.includes('Large phone photos are compressed before upload'), 'photo upload helper copy should explain large phone-photo handling');
  assert(frontendSource.includes('If this is an iPhone HEIC photo'), 'unsupported iPhone photo formats should show a useful workaround message');
  assert(!frontendSource.includes('JPG, PNG or WEBP - up to 10MB each'), 'photo upload copy should not claim a 10MB per-photo backend limit');
  assert(sourceHtml.includes('list-property-photo-upload-fix-20260708'), 'frontend cache version must be bumped for list-property photo upload fixes');
  assert(listPropertyHtml.includes('id="lp-verify-id-file" type="file" accept="image/*"'), 'National ID upload should accept photos only');
  assert(listPropertyText.includes('PDFs are not accepted'), 'National ID upload should tell users PDFs are not accepted');
  assert(!listPropertyHtml.includes('id="lp-verify-id-file" type="file" accept="image/*,.pdf"'), 'National ID upload must not accept PDFs');
  for (const oldLocationCopy of [
    'Location setup (step-by-step)',
    'Choose the location step by step',
    'Select region, then district',
    'Select city/town, then neighbourhood/zone',
    'The map follows your selected location'
  ]) {
    assert(!listPropertyText.includes(oldLocationCopy), `/list-property still contains old location copy: ${oldLocationCopy}`);
  }
  for (const invalidReference of [
    'Inquiry Number: -',
    'Inquiry Number: Pending reference',
    'Reference: Pending reference',
    'Pending reference'
  ]) {
    assert(!listPropertyText.includes(invalidReference), `/list-property leaked invalid default reference: ${invalidReference}`);
  }
  assert(frontendSource.includes('data-listing-submit-success-modal="1"'), 'listing submission success modal should exist in source');
  assert(frontendSource.includes('Your property has been submitted'), 'success modal should use the go-live submission title');
  assert(frontendSource.includes('listing-submit-email-status'), 'success modal should show email confirmation status');
  assert(frontendSource.includes('listing-submit-whatsapp-status'), 'success modal should show WhatsApp confirmation status');
  assert(frontendSource.includes('listing-submit-next-1') && frontendSource.includes('Broker Review Pending'), 'broker listing submissions should show clear broker-review status copy');
  assert(frontendSource.includes('List another property'), 'success modal should offer list-another action');
  assert(frontendSource.includes('Go to dashboard'), 'success modal should offer dashboard action');
  assert(frontendSource.includes('Email confirmation has been logged and will send when email is configured.'), 'success modal should explain provider-missing email fallback');
  assert(frontendSource.includes('WhatsApp confirmation logged for admin follow-up.'), 'success modal should explain WhatsApp fallback');
  assert(propertiesRoutes.includes('logEmailEvent'), 'property submission should create EmailLog entries');
  assert(propertiesRoutes.includes('National ID must be uploaded as a photo image. PDFs are not accepted'), 'property submission backend should reject National ID PDFs');
  assert(propertiesRoutes.includes("router.post('/listing-intent'"), 'listing path choice should have a backend intent endpoint');
  assert(propertiesRoutes.includes('list_property_path_selected'), 'listing path choice should create a backend lead/activity/log event');
  assert(propertiesRoutes.includes('list_property_whatsapp_ai'), 'WhatsApp AI listing path should be logged distinctly');
  assert(propertiesRoutes.includes('logWhatsAppMessage'), 'property submission should create WhatsAppMessageLog entries');
  assert(propertiesRoutes.includes('listing_submitted'), 'property submission should log listing_submitted event');
  assert(propertiesRoutes.includes("source: 'listing_submission'"), 'property submission should create a CRM lead source');
  assert(propertiesRoutes.includes("leadType: 'listing_owner'"), 'property submission should create listing-owner CRM lead');
  assert(propertiesRoutes.includes("activityType: 'whatsapp_contact_initiated'"), 'WhatsApp listing click should create CRM lead activity');
  assert(propertiesRoutes.includes("activityType: 'property_enquiry_created'"), 'property enquiry should create CRM lead activity');
  assert(listingModerationService.includes("We've received your makaug listing"), 'property submitted email subject should use the redesigned received copy');
  assert(listingModerationService.includes('Pending review'), 'property submitted email should include a pending-review status pill');
  assert(listingModerationService.includes('Browse listings'), 'property submitted email should use the single browse-listings CTA');
  assert(frontendSource.includes('Get your confirmation on WhatsApp'), 'success modal should expose the WhatsApp click-to-chat confirmation fallback');
  assert(emailLogService.includes('INSERT INTO email_logs'), 'email log service should persist email logs when table exists');
  assert(whatsappMessageLogService.includes('INSERT INTO whatsapp_message_logs'), 'WhatsApp log service should persist WhatsApp logs when table exists');
  assert(whatsappRoutes.includes('Do not send a PDF'), 'WhatsApp identity prompt should say PDFs are not accepted');
  assert(whatsappRoutes.includes('isPhotoMediaForIdentity'), 'WhatsApp identity upload should validate photo-only media');
  assert(frontendSource.includes('Land size / plot dimensions') && frontendSource.includes('100 by 50 ft') && frontendSource.includes('30 decimals'), 'land listing form should accept Uganda-style plot dimensions and land units');
  assert(frontendSource.includes('function parseLandSize') && frontendSource.includes('dimensions_label') && frontendSource.includes('"sqft"'), 'land size parser should preserve plot dimensions like 100 by 50 ft');

  const aboutHtml = sanitizePublicHtml(sourceHtml, { pathname: '/about' });
  const mortgageHtml = sanitizePublicHtml(sourceHtml, { pathname: '/mortgage' });
  const fraudHtml = sanitizePublicHtml(sourceHtml, { pathname: '/fraud' });
  const loginHtml = sanitizePublicHtml(sourceHtml, { pathname: '/login' });
  const staffLoginHtml = sanitizePublicHtml(sourceHtml, { pathname: '/login?next=%2Fstaff-dashboard' });
  const howItWorksHtml = sanitizePublicHtml(sourceHtml, { pathname: '/how-it-works' });
  const helpHtml = sanitizePublicHtml(sourceHtml, { pathname: '/help' });
  const safetyHtml = sanitizePublicHtml(sourceHtml, { pathname: '/safety' });
  const loginText = normalizeText(loginHtml);
  const aboutText = normalizeText(aboutHtml);
  const helpText = normalizeText(helpHtml);
  const howItWorksText = normalizeText(howItWorksHtml);
  assert(aboutHtml.includes('id="page-about"'), '/about should render the about route');
  assert(aboutText.includes('About makaug'), '/about should show About makaug');
  for (const expected of [
    'Every property in Uganda, in one place',
    'All Uganda properties in one place',
    'Everything you can do',
    'Standard products',
    'Get seen first',
    'Grow your property business',
    'Advertise with makaug',
    'How we find properties online',
    'Property made simple',
    'From search to sorted, in three steps',
    'How we work to prevent fraud',
    'Renters',
    'Buyers',
    'Students and parents',
    'Owners and sellers',
    'Brokers',
    'Businesses',
    'Ready to start?'
  ]) {
    assert(aboutText.includes(expected), `/about missing redesigned section: ${expected}`);
  }
  const pageAboutBlock = sourceHtml.slice(sourceHtml.indexOf('<div id="page-about"'), sourceHtml.indexOf('<div id="page-saved"'));
  assert(!/<h[12][^>]*>[^<]*Mortgage/i.test(pageAboutBlock), '/about should not make mortgage a major section');
  assert(helpText.includes('makaug Help Centre'), '/help should show Help Centre heading');
  for (const expected of [
    'Finding property',
    'Listing property',
    'Student accommodation',
    'Saved searches and alerts',
    'Book viewings and callbacks',
    'Brokers and agents',
    'Land and title safety',
    'Fraud and suspicious listings',
    'Account and login',
    'Advertising with makaug',
    'Contact makaug support'
  ]) {
    assert(helpText.includes(expected), `/help missing category or support form content: ${expected}`);
  }
  assert(contactRoutes.includes("router.post('/help-request'"), 'help request API should exist');
  assert(contactRoutes.includes("router.post('/career-interest'"), 'careers interest API should exist');
  assert(contactRoutes.includes('help_request_submitted'), 'help request should log an email/notification event');
  assert(contactRoutes.includes('career_interest_submitted'), 'career interest should log an email/notification event');
  assert(contactRoutes.includes('fraud_report_received'), 'fraud reports should create notification/email coverage');
  assert(contactRoutes.includes('property_need_request_created'), 'tell-makaug property need requests should create CRM/log events');
  assert(contactRoutes.includes('createLead'), 'help/fraud/careers/property need contact routes should create CRM leads');
  assert(frontendSource.includes('id="career-interest-form"'), '/careers should include a real lead capture form');
  assert(frontendSource.includes('submitCareerInterest'), '/careers form should submit to the backend');
  assert(howItWorksText.includes('How makaug Works'), '/how-it-works should show route heading');
  for (const expected of ['Search property', 'Use filters', 'Save options', 'Create alerts', 'WhatsApp contact', 'Book viewing', 'List property', 'Review checks', 'Use dashboards', 'Report suspicious']) {
    assert(howItWorksText.includes(expected), `/how-it-works missing step: ${expected}`);
  }
  assert(frontendSource.includes('data-howto-video-modal="1"'), 'how-to video modal should exist');
  const generalHowToKeys = ['what-is-makaug', 'search-property', 'use-filters', 'student-accommodation', 'list-property', 'location-and-photos', 'whatsapp-contact', 'save-searches-alerts', 'book-viewing-callback', 'stay-safe-report'];
  const aiHowToKeys = ['ai-can-help', 'ai-search-whatsapp', 'ai-list-property', 'ai-alerts-recommendations', 'ai-fraud-handoff'];
  assert.strictEqual(generalHowToKeys.filter((key) => HOW_TO_VIDEO_SLOTS.some((slot) => slot.key === key)).length, 10, 'there should be 10 general how-to video slots');
  assert.strictEqual(aiHowToKeys.filter((key) => HOW_TO_VIDEO_SLOTS.some((slot) => slot.key === key)).length, 5, 'there should be 5 AI chatbot how-to video slots');
  for (const requiredVideo of [...generalHowToKeys, ...aiHowToKeys]) {
    assert(HOW_TO_VIDEO_SLOTS.some((slot) => slot.key === requiredVideo), `missing how-to video slot: ${requiredVideo}`);
  }
  for (const context of ['about', 'how-it-works', 'help', 'list-property', 'students', 'safety', 'ai-chatbot']) {
    assert(frontendSource.includes(`data-howto-video-grid="${context}"`) || [aboutHtml, howItWorksHtml, helpHtml, listPropertyHtml, safetyHtml].some((html) => html.includes(`data-howto-video-grid="${context}"`)), `missing how-to video grid for ${context}`);
  }
  assert(frontendSource.includes('openHowToVideo'), 'how-to videos should open in a modal');
  assert(frontendSource.includes('youtubeVideoId'), 'how-to videos should support YouTube IDs');
  assert(mortgageHtml.includes('id="page-mortgage"'), '/mortgage should render the mortgage route');
  assert(!normalizeText(mortgageHtml).includes('Mortgage Playground'), '/mortgage should not use old playground wording');
  assert(!normalizeText(mortgageHtml).includes('Move sliders'), '/mortgage should not use slider playground copy');
  assert(normalizeText(mortgageHtml).includes('Gross Monthly Income Required'), '/mortgage should show professional result panel');
  assert(mortgageHtml.includes('data-mortgage-visual="light-3d"'), '/mortgage should use the light 3D calculator shell');
  assert(mortgageHtml.includes('mortgage-result-pop'), '/mortgage should include subtle result animation styling');
  assert(mortgageHtml.includes('mortgage-tab-panel'), '/mortgage should render a dynamic calculator tab panel');
  assert(mortgageHtml.includes('mortgage-lead-provider'), '/mortgage should collect preferred bank for callback routing');
  assert(frontendSource.includes('saveMortgageCalculation'), '/mortgage save action should be wired to an implementation');
  assert(frontendSource.includes('requestMortgageHelp'), '/mortgage help action should open the lead form');
  assert(fraudHtml.includes('id="page-fraud"'), '/fraud should render the fraud route');
  assert(loginHtml.includes('id="page-login"'), '/login should render clean auth route');
  assert(loginText.includes('Opening your makaug.com account panel'), '/login should launch the shared auth panel instead of a duplicate login page');
  assert(!loginText.includes('Choose how you want to continue'), '/login should not render a separate role-selection login page');
  assert(staffLoginHtml.includes("openAuthSignIn('moderator')"), '/login?next=/staff-dashboard should open the staff account panel');
  assert(staffLoginHtml.includes('Selected account type: Staff'), '/login?next=/staff-dashboard should show staff as the selected account type');
  for (const unrelated of ['Find your perfect rental property', 'Mortgage Finder Mortgage Finder', 'Fraud Prevention', 'Commercial Property Hub']) {
    assert(!loginText.includes(unrelated), `/login should not render marketplace route content: ${unrelated}`);
  }
  assert(frontendSource.includes('data-testid="list-property-free-cta"'), 'header should expose List Property CTA');
  assert(frontendSource.includes('id="nav-about"') && frontendSource.includes('>About Us</a>'), 'primary nav should show About Us');
  assert(!frontendSource.includes('id="nav-fraud"'), 'primary nav should not show Fraud as the main nav item');
  assert(frontendSource.includes('id="footer-link-anti-fraud"'), 'Anti-Fraud should remain available from footer/support');
  assert(!frontendSource.includes('List your property for free'), 'source should not keep old header CTA wording');
  assert(!frontendSource.includes('List a Property Free'), 'source should not keep old footer CTA wording');
  assert(!frontendSource.includes('data-testid="advertise-property-cta"'), 'header should not keep old Advertise Property CTA test id');
  assert(frontendSource.includes('handleListPropertyFreeCta(event)'), 'header List your property CTA should be wired');
  assert(frontendSource.includes('data-list-property-choice="1"'), '/list-property should offer online and WhatsApp listing choices');
  assert(frontendSource.includes('openListPropertyWhatsApp'), '/list-property WhatsApp listing action should be wired');
  assert(frontendSource.includes('id="student-login-cta"'), 'student login CTA should be globally addressable for tests');
  assert(frontendSource.includes('data-auth-role-card="1"'), 'auth drawer should use icon role cards');
  for (const iconClass of ['fa-house-chimney', 'fa-graduation-cap', 'fa-briefcase', 'fa-clipboard-list', 'fa-bullhorn']) {
    assert(frontendSource.includes(iconClass), `auth drawer missing role icon: ${iconClass}`);
  }
  assert(frontendSource.includes('ACCOUNT_ACCESS_SCREENING'), 'auth drawer should define quick screening questions');
  for (const role of ['finder', 'student', 'agent', 'field_agent', 'advertiser']) {
    const match = frontendSource.match(new RegExp(`${role}: \\[([\\s\\S]*?)\\n\\s*\\]`, 'm'));
    assert(match, `missing auth screening questions for ${role}`);
    const count = (match[1].match(/key:/g) || []).length;
    assert(count > 0 && count <= 5, `${role} should have 1-5 screening questions, got ${count}`);
  }
  assert(frontendSource.includes('id="account-access-email"'), 'create account journey should collect email');
  assert(frontendSource.includes('id="account-access-phone"'), 'create account journey should collect phone/WhatsApp');
  assert(frontendSource.includes('id="account-access-confirm-password"'), 'create account journey should collect password confirmation');
  assert(frontendSource.includes('id="account-access-create-details-step"'), 'create account should start with contact details before OTP');
  assert(frontendSource.includes('id="account-access-create-preferences-step"'), 'create account should move to role preferences after OTP');
  assert(frontendSource.includes('id="account-access-create-password-step"'), 'create account should collect password after preferences');
  assert(frontendSource.includes('contact_verification_token'), 'create account should use a verified-contact token before final registration');
  assert(frontendSource.includes('id="account-access-brand-kicker"'), 'auth drawer should expose a brand kicker that can be verified');
  assert(frontendSource.includes('tracking-normal text-white/85 font-bold">makaug.com account'), 'auth drawer brand kicker should display lowercase makaug.com, not uppercase');
  assert(frontendSource.includes('ACCOUNT_ACCESS_ROLE_THEME'), 'auth drawer should define role-specific accent themes');
  for (const roleTheme of ['name: "property finder"', 'name: "student"', 'name: "broker"', 'name: "field agent"', 'name: "advertiser"', 'name: "admin"']) {
    assert(frontendSource.includes(roleTheme), `auth drawer should expose role accent: ${roleTheme}`);
  }
  assert(frontendSource.includes('data-auth-role-theme'), 'auth drawer should apply selected role theme to the panel');
  assert(frontendSource.includes('authAudienceFromLoginParams'), '/login should derive the correct drawer audience from next= routes');
  assert(frontendSource.includes('normalizedNext === "/admin"') && frontendSource.includes('normalizedNext.startsWith("/admin/")'), '/login?next=/admin should open the admin drawer, not Property Finder');
  assert(frontendSource.includes('Admin email address'), 'admin drawer should ask for an admin email address');
  assert(frontendSource.includes('Admin access is invite-only and is not available through public signup.'), 'admin drawer should hide public signup ambiguity');
  assert(frontendSource.includes('Sign in with your admin or super_admin account to open Launch Control'), 'admin drawer should explain protected owner dashboard access');
  assert(frontendSource.includes('preferredAudience === "admin" && user.role !== "admin" && user.role !== "super_admin"'), 'admin drawer login should allow both admin and super_admin users to reach /admin');
  assert(frontendSource.includes('accountAccessScreeningText'), 'auth drawer screening questions should be language-aware');
  for (const langKey of ['ac: {', 'ny: {', 'rn: {', 'sm: {']) {
    assert(frontendSource.includes(langKey), `auth drawer should have safe language text for ${langKey}`);
  }
  assert(frontendSource.includes('Field Agent ID') && frontendSource.includes('4-digit PIN'), 'field-agent sign-in should visibly require the admin-issued Field Agent ID and 4-digit PIN');
  assert(frontendSource.includes('admin-issued Field Agent ID and PIN to track listings, approvals, rejections, ranking, balance, and payout updates'), 'field-agent drawer copy should explain the operational dashboard');
  assert(frontendSource.includes('body: { field_agent_code: fieldAgentCode, password, audience: "field_agent" }'), 'field-agent drawer should send Field Agent ID to auth login');
  assert(frontendSource.includes('id="admin-field-agent-provision-form"'), 'admin should have a field-agent provisioning form');
  assert(!frontendSource.includes('id="admin-fa-code"'), 'admin field-agent setup should auto-generate production-style agent codes instead of asking for them');
  assert(frontendSource.includes('id="admin-fa-last-name"') && frontendSource.includes('id="admin-fa-id-number"') && frontendSource.includes('id="admin-fa-whatsapp"'), 'admin field-agent setup should capture surname, ID number, and WhatsApp number');
  assert(frontendSource.includes('value="5000"'), 'admin field-agent setup should default payout to USh 5,000 per approved listing');
  assert(frontendSource.includes('adminProvisionFieldAgent'), 'admin field-agent provisioning form should be wired');
  assert(frontendSource.includes('normalizeAdminFieldAgentPhone') && frontendSource.includes('Short local test numbers are not saved'), 'admin field-agent setup should normalize full phone numbers and explain why short numbers are not saved');
  assert(frontendSource.includes('adminHighlightFieldAgentRow') && frontendSource.includes('Directory refreshed below'), 'admin field-agent save should refresh and highlight the newly saved directory row');
  assert(frontendSource.includes('Create Field Agent ID + PIN'), 'admin UI should expose the field-agent ID + PIN setup path');
  assert(frontendSource.includes('King Field Agent Command Centre'), 'King dashboard should expose a dedicated field-agent command centre');
  assert(frontendSource.includes('data-admin-tab-button="field-agents"'), 'King dashboard should expose Field Agents as its own workflow tab');
  assert(frontendSource.includes('id="admin-field-agent-control"'), 'Field Agent control centre should be a standalone admin panel');
  assert(frontendSource.includes('id="admin-field-agent-performance-board"'), 'Field Agent control centre should show performance and operations status');
  assert(frontendSource.includes('id="admin-field-agent-payout-control"'), 'Field Agent control centre should expose payout controls');
  assert(frontendSource.includes('id="admin-field-agent-training-control"'), 'Field Agent control centre should expose training and contract controls');
  assert(frontendSource.includes('id="admin-field-agent-notice-control"'), 'Field Agent control centre should expose notice-board controls');
  assert(frontendSource.includes('id="admin-field-agents-table"'), 'Field Agent control centre should expose the agent directory');
  assert(frontendSource.includes('id="admin-fa-id-document-file"') && frontendSource.includes('id="admin-fa-contract-file"'), 'admin field-agent setup should upload ID document and signed contract');
  assert(frontendSource.includes('id="admin-field-agent-detail-panel"'), 'admin field-agent directory should expose a review details panel');
  assert(frontendSource.includes('adminFieldAgentDetailPanel') && frontendSource.includes('adminRecordFieldAgentPayment') && frontendSource.includes('adminSaveFieldAgentDocuments'), 'admin field-agent directory should support review, document updates, and payment recording');
  assert(frontendSource.includes('limit: "10000", role: "field_agent"'), 'King Field Agent directory should request the full large-scale field-agent backend feed');
  assert(frontendSource.includes('const rows = adminFieldAgents;'), 'King Field Agent directory should render every returned field agent instead of a two-row or preview slice');
  assert(frontendSource.includes('Pending listings') && frontendSource.includes('Accepted listings') && frontendSource.includes('Rejected listings'), 'Field Agent KPI cards should clearly label listing statuses instead of implying they are people');
  assert(frontendSource.includes('id="admin-field-agent-kpi-panel"'), 'Field Agent KPI cards should open a dedicated drill-down panel');
  for (const kpiTarget of ['agents', 'active', 'pending', 'approved', 'rejected', 'payouts']) {
    assert(frontendSource.includes(`adminOpenFieldAgentKpi('${kpiTarget}')`), `Field Agent KPI card should drill into ${kpiTarget}`);
  }
  assert(frontendSource.includes('Open all agents') && frontendSource.includes('Open payday'), 'Field Agent KPI cards should make their drill-down action visible');
  for (const fieldAgentKpiRoute of ['/admin/field-agent-active', '/admin/field-agent-pending', '/admin/field-agent-accepted', '/admin/field-agent-rejected', '/admin/field-agent-payouts']) {
    assert(frontendSource.includes(`data-king-shortcut="${fieldAgentKpiRoute}"`), `King shortcuts should open Field Agent KPI route: ${fieldAgentKpiRoute}`);
  }
  for (const fieldAgentKpiKind of ['fieldAgentKpi: "active"', 'fieldAgentKpi: "pending"', 'fieldAgentKpi: "approved"', 'fieldAgentKpi: "rejected"', 'fieldAgentKpi: "payouts"']) {
    assert(frontendSource.includes(fieldAgentKpiKind), `admin route map should deep-link Field Agent drill-down: ${fieldAgentKpiKind}`);
  }
  assert(frontendSource.includes('adminLoadFieldAgentKpiListings') && frontendSource.includes('/api/admin/field-agents/listings?status='), 'Field Agent listing KPIs should load exact linked listings from the backend');
  assert(frontendSource.includes('adminLoadFieldAgentPayouts') && frontendSource.includes('/api/admin/field-agents/payouts?period='), 'Friday payday drill-down should load a backend payout ledger with selectable periods');
  assert(frontendSource.includes('adminSetFieldAgentPayoutPeriod') && frontendSource.includes('Current due ledger') && frontendSource.includes('Previous Friday'), 'Friday payday drill-down should allow current and historical payout windows');
  assert(frontendSource.includes('Friday payout is calculated as accepted listings multiplied by each agent') && frontendSource.includes('accepted listings x payout/listing'), 'Friday payday drill-down should explain the accepted-listing payout calculation');
  assert(frontendSource.includes('id="admin-field-agent-directory-summary"') && frontendSource.includes('The status totals above are linked property listings'), 'Field Agent directory should explain where accepted/pending/rejected totals can be viewed');
  assert(frontendSource.includes('id="${adminAttr(adminFieldAgentRowElementId(user.id))}"'), 'Field Agent directory rows should have stable row IDs for post-save highlighting');
  assert(frontendSource.includes('Linked properties') && frontendSource.includes('View pending') && frontendSource.includes('View accepted') && frontendSource.includes('View rejected') && frontendSource.includes('Open record'), 'Field Agent detail panel should show linked backend properties with status filters and open review records');
  assert(frontendSource.includes('adminFieldAgentFridayDue') && frontendSource.includes('adminFieldAgentAcceptedCount(user) * adminFieldAgentPayoutRate(user)'), 'Friday Field Agent payout should calculate accepted listings times payout/listing');
  assert(frontendSource.includes('admin-field-agent-region-board') && frontendSource.includes('Regional performance'), 'King Field Agent control centre should expose regional performance tracking');
  assert(frontendSource.includes('Region rank') && frontendSource.includes('Reach'), 'Field Agent rows should show position, reach, and regional ranking');
  assert(frontendSource.includes('openKingShortcut'), 'King shortcuts should use the admin control router instead of dead standalone links');
  for (const fieldAgentShortcutPath of ['/admin/field-agents', '/admin/field-agent-payouts', '/admin/field-agent-training', '/admin/field-agent-notices']) {
    assert(frontendSource.includes(`data-king-shortcut="${fieldAgentShortcutPath}"`), `King shortcuts should include field-agent path: ${fieldAgentShortcutPath}`);
  }
  assert(frontendSource.includes('id="admin-fa-notes"'), 'King dashboard should let owner control the Field Agent notice board');
  assert(!frontendSource.includes('id="admin-fa-video-1"') && !frontendSource.includes('id="admin-fa-video-2"'), 'King dashboard field-agent setup should not ask for training video URLs');
  assert(!frontendSource.includes('id="admin-fa-support-phone"') && !frontendSource.includes('id="admin-fa-broadcast-group"'), 'King dashboard field-agent setup should not ask for support phone or broadcast group fields');
  assert(frontendSource.includes('id="admin-field-agent-broadcast-form"') && frontendSource.includes('adminBroadcastFieldAgents'), 'King dashboard should broadcast messages and dashboard banners to Field Agents');
  assert(frontendSource.includes('adminDeleteFieldAgent'), 'King dashboard should allow Field Agent deletion from the directory');
  assert(frontendSource.includes('id="field-agent-dashboard-tabs"'), 'Field Agent dashboard should have standalone tabs');
  assert(frontendSource.includes('data-field-agent-tab-button="payouts"'), 'Field Agent dashboard should expose an earnings and payout tab');
  assert(frontendSource.includes('id="field-agent-earnings-chart"'), 'Field Agent dashboard should render an earnings graph');
  assert(frontendSource.includes('downloadFieldAgentPayoutSlip'), 'Field Agent dashboard should download payout slips through the protected API');
  assert(frontendSource.includes('id="field-agent-payment-history"'), 'Field Agent dashboard should show recorded King payment history');
  assert(frontendSource.includes('id="field-agent-training-videos"'), 'Field Agent dashboard should show two training video slots');
  assert(frontendSource.includes('id="field-agent-faq-list"'), 'Field Agent dashboard should include FAQ and support information');
  assert(frontendSource.includes('Preview / read') && frontendSource.includes('Download'), 'Field Agent resources should be previewable and downloadable');
  assert(frontendSource.includes('openAccountSettings()'), 'Field Agent settings should open role-aware account settings instead of falling back to Property Finder');
  assert(adminRoutes.includes("router.post('/field-agents/provision'"), 'admin API should provision field-agent accounts');
  assert(adminRoutes.includes('normalizeFieldAgentContactPhone') && adminRoutes.includes('Enter a full phone number with country code'), 'admin API should normalize field-agent contact phones and return clear validation errors');
  assert(adminRoutes.includes('generateNextFieldAgentCode') && adminRoutes.includes("FA-${String(max + 1).padStart(4, '0')}"), 'admin should generate sequential production-style field-agent IDs');
  assert(adminRoutes.includes('FIELD_AGENT_ID_START = 7300') && adminRoutes.includes('isLegacyZeroFieldAgentCode'), 'admin should start generated Field Agent IDs above legacy zero codes');
  assert(adminRoutes.includes('FIELD_AGENT_DIRECTORY_LIMIT = 10000'), 'admin API should support a 10,000-agent Field Agent directory feed');
  assert(adminRoutes.includes('decorateFieldAgentPerformanceRows') && adminRoutes.includes('field_agent_friday_due_ugx: accepted * payoutRate'), 'admin API should decorate Field Agents with rank, reach, region, and accepted-count payout due');
  assert(adminRoutes.includes('LIMIT 1000') && adminRoutes.includes('moderation_stage') && adminRoutes.includes("extra_fields->>'field_agent_code'"), 'admin user detail should pull linked Field Agent properties by phone, Field Agent code, and moderation status');
  assert(adminRoutes.includes("router.get('/field-agents/listings'"), 'admin API should expose Field Agent-linked listings for KPI drill-downs');
  assert(adminRoutes.includes('normalizeAdminPropertyStatus') && adminRoutes.includes('payout_due_ugx'), 'Field Agent listing drill-down API should normalize statuses and expose payout due');
  assert(adminRoutes.includes('field_agent_user_id') && adminRoutes.includes('field_agent_territory'), 'Field Agent listing drill-down API should show which agent and territory owns each listing');
  assert(adminRoutes.includes("status: requestedStatus") && adminRoutes.includes('count: data.length'), 'Field Agent listing drill-down API should return status/count metadata for the King dashboard');
  assert(adminRoutes.includes("router.get('/field-agents/payouts'"), 'admin API should expose a Field Agent payout ledger endpoint');
  assert(adminRoutes.includes('fieldAgentPayoutWindow') && adminRoutes.includes('normalizeFieldAgentPayoutPeriod'), 'admin API should normalize payout periods for current and historical Friday drill-downs');
  for (const payoutPeriod of ['current_due', 'this_friday', 'previous_friday', 'last_7_days']) {
    assert(adminRoutes.includes(payoutPeriod), `admin payout ledger should support period: ${payoutPeriod}`);
  }
  assert(adminRoutes.includes('period_start') && adminRoutes.includes('period_end') && adminRoutes.includes('pay_by_date'), 'admin payout ledger should explain the week/window and pay-by date');
  assert(adminRoutes.includes('total_due_ugx') && adminRoutes.includes('due_count'), 'admin payout ledger should return due totals for King drill-down cards');
  assert(adminRoutes.includes("router.post('/field-agents/:id/documents'"), 'admin API should save field-agent ID documents and signed contracts');
  assert(adminRoutes.includes("router.post('/field-agents/:id/payment'"), 'admin API should record field-agent payments and receipts');
  assert(adminRoutes.includes('field_agent_documents_updated') && adminRoutes.includes('field_agent_payment_recorded'), 'field-agent document/payment actions should create logs');
  assert(adminRoutes.includes('Field Agent ID is already assigned'), 'admin should prevent duplicate Field Agent IDs');
  assert(adminRoutes.includes('FIELD_AGENT_DEFAULT_PAYOUT_UGX = 5000'), 'admin API should default Field Agent payout to USh 5,000');
  assert(adminRoutes.includes("router.post('/field-agents/broadcast'"), 'admin API should broadcast Field Agent WhatsApp/email/banner messages');
  assert(adminRoutes.includes('field_agent_broadcast_sent'), 'Field Agent broadcasts should create admin audit events');
  assert(authRoutes.includes('profile_data->>\'field_agent_code\'') && authRoutes.includes('Invalid Field Agent ID or PIN'), 'auth login should support Field Agent ID + PIN');
  assert(serverSource.includes("app.use('/api/field-agent', fieldAgentRoutes)"), 'server should mount field-agent dashboard APIs');
  assert(fieldAgentRoutes.includes("router.get('/dashboard'") && fieldAgentRoutes.includes('requireFieldAgent'), 'field-agent API should expose a protected dashboard');
  assert(fieldAgentRoutes.includes("router.post('/listings/:id/rejection-response'"), 'field-agent API should allow rejected listing responses');
  assert(fieldAgentRoutes.includes('property_moderation_events') && fieldAgentRoutes.includes('field_agent_rejection_response_submitted'), 'field-agent rejection response should be logged for admin follow-up');
  assert(adminRoutes.includes('bcrypt.hash(pin, 12)'), 'field-agent PIN should be hashed before storage');
  assert(adminRoutes.includes('field_agent_account_provisioned'), 'field-agent provisioning should create a safe notification log');
  assert(adminRoutes.includes('field_agent_provisioned'), 'field-agent provisioning should create an admin audit event');
  assert(adminRoutes.includes('field_agent_registered_email') && adminRoutes.includes('field_agent_registered_whatsapp'), 'field-agent provisioning should log email and WhatsApp onboarding notifications');
  assert(adminRoutes.includes('emailProviderConfigured()'), 'field-agent PIN email should not be mocked into logs when email providers are missing');
  assert(adminRoutes.includes('Please check your email for your private 4-digit PIN'), 'field-agent WhatsApp onboarding should not include the PIN');
  assert(!adminRoutes.includes('pin, password_hash'), 'admin field-agent provisioning must not store raw PIN values');
  assert(fieldAgentRoutes.includes("router.get('/payout-slip.pdf'"), 'field-agent API should generate protected PDF payout slips');
  assert(fieldAgentRoutes.includes('field_agent_payout_slip_downloaded'), 'field-agent payout slip downloads should be logged');
  assert(fieldAgentRoutes.includes('field_agent_signed_contract') && fieldAgentRoutes.includes('field_agent_payments'), 'field-agent dashboard API should expose signed contract and recorded payments');
  assert(fieldAgentRoutes.includes('field_agent_training_video_1_url') && fieldAgentRoutes.includes('field_agent_training_video_2_url'), 'field-agent dashboard API should expose King-controlled training videos');
  assert(fieldAgentRoutes.includes('field_agent_support_phone'), 'field-agent dashboard API should expose King-controlled support phone');
  assert(frontendSource.includes('id="account-access-otp-code"'), 'create account journey should verify OTP inside the drawer');
  assert(frontendSource.includes('id="account-access-last-name"') && frontendSource.includes('data-auth-text="lastName"'), 'broker create-account drawer should capture second name / surname beside first name');
  assert(frontendSource.includes('lastName: (document.getElementById("account-access-last-name")') && frontendSource.includes('last_name: lastName'), 'broker create-account drawer should send surname through to the backend register API');
  assert(frontendSource.includes('email_fallback_to_sms') && frontendSource.includes('Email is temporarily unavailable, so we sent the code on WhatsApp instead.'), 'signup OTP journey should fall back visibly to WhatsApp when email delivery is unavailable');
  assert(frontendSource.includes('accountAccessDrawerMode === "verify"'), 'auth drawer should handle verification as an inline step');
  assert(frontendSource.includes('overflow-x-hidden'), 'mobile auth drawer should prevent horizontal overflow');
  assert(!frontendSource.includes('data-auth-progress-step="account"'), 'auth drawer should not show old Account/Details/Preferences/Verify pills on the first screen');
  assert(frontendSource.includes('id="account-access-progress-summary"'), 'auth drawer should show compact create-account progress only after create is selected');
  assert(frontendSource.includes('openPolicyPreviewModal'), 'auth drawer should expose terms/privacy preview interactions');
  assert(frontendSource.includes('account-access-otp-method-wrap'), 'auth drawer should let users choose email or SMS OTP');
  assert(frontendSource.includes('data-auth-text="otpPhone">WhatsApp'), 'auth drawer should label phone OTP as WhatsApp');
  assert(!frontendSource.includes('SMS / Text'), 'auth drawer should not offer SMS/Text OTP');
  assert(frontendSource.includes('We sent a verification code to your WhatsApp:'), 'auth drawer should show explicit WhatsApp OTP delivery copy');
  assert(authRoutes.includes("router.post('/request-signup-otp'"), 'auth route should support pre-account signup OTP delivery');
  assert(authRoutes.includes("router.post('/verify-signup-otp'"), 'auth route should verify signup contact before account creation');
  assert(authRoutes.includes("const lastName = cleanText(req.body.last_name || req.body.second_name || req.body.surname)") && authRoutes.includes("Second name / surname is required"), 'signup OTP backend should require and accept broker second-name/surname fields');
  assert(authRoutes.includes("signup_otp_email_fallback_to_sms") && authRoutes.includes("Email signup OTP failed; falling back to WhatsApp"), 'signup OTP backend should fall back to WhatsApp and log when email delivery fails');
  assert(authRoutes.includes("signup_otp_delivery_failed_all_channels") && authRoutes.includes("Email verification could not be sent and WhatsApp fallback is unavailable"), 'signup OTP backend should report a clear combined provider failure when email and WhatsApp both fail');
  assert(authRoutes.includes("otpDeliveryUnavailableResponse({ channel, purpose: 'signup', error })"), 'signup OTP backend should return retry guidance when the selected delivery channel is down');
  assert(authRoutes.includes('password_reset_otp_delivery_failed'), 'password reset OTP delivery failures should be logged with a clear type');
  assert(authRoutes.includes('retry_channels'), 'login/reset OTP delivery failures should return retry channel guidance');
  assert(authRoutes.includes("last_name is required"), 'auth register route should require surname before creating an account');
  assert(authRoutes.includes("const preferredAudience = normalizeSignupAudience(req.body.audience"), 'password login should accept selected account audience for dashboard redirect');
  assert(authRoutes.includes("message: 'Signed in. Opening your makaug.com dashboard.'"), 'password login should return a dashboard handoff message');
  assert(authRoutes.includes('data: successPayload'), 'password login should return redirectUrl/session handoff payload');
  assert(authRoutes.includes('Verification OTP sent to your WhatsApp'), 'auth register route should report WhatsApp OTP delivery accurately');
  assert(authRoutes.includes('terms_accepted is required'), 'auth register route should enforce terms acceptance on the backend');
  assert(authRoutes.includes('privacy_accepted is required'), 'auth register route should enforce privacy acceptance on the backend');
  assert(authRoutes.includes('makaug.com account verification'), 'auth OTP copy should use lowercase public brand display');
  assert(propertiesRoutes.includes('OTP sent to your WhatsApp'), 'listing OTP route should report WhatsApp OTP delivery accurately');
  assert(frontendSource.includes('openAccountAccessDrawer("signin"'), 'header sign-in should open the new drawer');
  assert(frontendSource.includes('openAccountAccessDrawer("create"'), 'create account should open the new drawer');
  assert(!frontendSource.includes('data-auth-text="changeType"'), 'auth drawer should not show messy Change account type action in the main flow');
  assert(frontendSource.includes('Back to account type'), 'create-account flow should expose only a subtle Back to account type link before OTP');
  assert(frontendSource.includes('resetAccountAccessPasswordFromDrawer'), 'forgot password should run inside the shared auth drawer');
  assert(frontendSource.includes('id="account-access-forgot-wrap"'), 'forgot password should use inline drawer fields instead of prompt-only reset');
  assert(frontendSource.includes('toggleAccountAccessMode'), 'account drawer should let existing brokers switch from create-account mode to sign in');
  assert(frontendSource.includes('account-access-mode-switch-btn'), 'account drawer should expose a visible create/sign-in mode switch');
  assert(frontendSource.includes('Already have an account? Sign in'), 'broker create flow should clearly show the existing-account sign-in path');
  assert(frontendSource.includes('portalModeForDashboardUrl'), 'auth success should understand backend dashboard redirect URLs');
  assert(frontendSource.includes('dashboardPageForPortalMode'), 'auth success should map dashboard redirects to mounted dashboard pages');
  assert(frontendSource.includes('window.location.href = targetRoute'), 'auth success should full-load protected dashboards when public HTML does not contain them');
  assert(frontendSource.includes('openSignedInDashboard(dashboardRouteForPortalMode(resolvedUser.portal_mode)'), 'auth success should force the role-specific dashboard route after sign-in');
  assert(frontendSource.includes('audience: accountAccessDrawerAudience'), 'drawer sign-in should send the selected role to the backend');
  const finderScreening = frontendSource.match(/finder: \[([\s\S]*?)\n\s*\],\n\s*student:/m)?.[1] || '';
  assert(finderScreening.includes('["WhatsApp", "Email"]'), 'property finder preferred contact should be limited to WhatsApp and Email');
  assert(frontendSource.includes('ACCOUNT_ACCESS_FINDER_DYNAMIC_BY_GOAL'), 'property finder signup should use dynamic questions after the first preference');
  for (const dynamicKey of ['student_room_type', 'land_need', 'commercial_space_type', 'buyer_property_type']) {
    assert(frontendSource.includes(dynamicKey), `property finder signup should capture dynamic preference: ${dynamicKey}`);
    assert(authRoutes.includes(`'${dynamicKey}'`), `auth backend should persist dynamic preference: ${dynamicKey}`);
  }
  assert(authRoutes.includes("'property_type_interest'"), 'auth backend should persist normalized property type interest');
  assert(authRoutes.includes("'bedrooms'"), 'auth backend should persist bedroom preference from finder signup');
  assert(frontendSource.includes('handleAccountAccessFinderGoalChange'), 'property finder signup should update questions when the selected need changes');
  assert(frontendSource.includes('data-auth-password-toggle="account-access-create-password"'), 'create-account password field should have a show/hide control');
  assert(frontendSource.includes('data-auth-password-toggle="account-access-confirm-password"'), 'confirm password field should have a show/hide control');
  assert(frontendSource.includes('toggleAccountAccessPasswordField'), 'auth drawer should use a shared password visibility toggle');
  assert(frontendSource.includes('id="account-access-final-next-step"'), 'final create-account step should explain that the account, welcome email, and dashboard come next');
  assert(frontendSource.includes('id="account-access-create-status"'), 'final create-account step should show inline readiness/error status');
  assert(frontendSource.includes('updateAccountAccessCreateFinalState'), 'final create-account step should update readiness as the user types and accepts policies');
  assert(frontendSource.includes('password.length < 8'), 'final create-account step should guard short passwords before submitting');
  assert(frontendSource.includes('Agree to the Terms & Conditions'), 'final create-account step should require Terms acceptance visibly');
  assert(frontendSource.includes('Confirm you have read the Privacy Policy'), 'final create-account step should require Privacy confirmation visibly');
  assert(frontendSource.includes('Ready. Click Create account to open your dashboard'), 'final create-account step should show the ready-to-open-dashboard state');
  assert(frontendSource.includes('Creating your account now'), 'final create-account step should show account creation progress inline');
  assert(frontendSource.includes('Account ready. Opening your dashboard'), 'final create-account step should show dashboard handoff progress inline');
  assert(frontendSource.includes('setAccountAccessCreateStatus(error.message || "Account creation failed'), 'final create-account step should show backend errors inline instead of appearing to do nothing');
  assert(frontendSource.includes('isExistingAccountCreateError'), 'final create-account step should recognize duplicate account handoff errors');
  assert(frontendSource.includes('signInExistingAccountFromCreate'), 'final create-account step should try to sign in an already-created account instead of leaving users stuck');
  assert(frontendSource.includes('drawer_existing_signup_handoff'), 'duplicate account handoff should still track as an auth dashboard handoff');
  const emailServiceSource = fs.readFileSync(path.join(__dirname, '..', 'services', 'emailService.js'), 'utf8');
  assert(emailServiceSource.includes('buildWelcomeEmailHtml'), 'welcome email should use a branded account-created template');
  assert(emailServiceSource.includes('What your account opens up'), 'welcome email should explain what the account unlocks');
  assert(emailServiceSource.includes('Your makaug.com account is ready'), 'welcome email should use lowercase public brand display');
  assert(emailServiceSource.includes('sendOtpEmail') && emailServiceSource.includes('Welcome broker, verify your application'), 'OTP email should use a branded, broker-aware template');
  assert(emailServiceSource.includes('sendBrokerApprovalEmail') && emailServiceSource.includes('Temporary password'), 'broker approval email should support temporary password onboarding');
  assert(propertiesRoutes.includes('sendOtpEmail') && propertiesRoutes.includes('Welcome to makaug broker verification'), 'broker listing OTP route should send branded email OTP copy');
  assert(agentsRoutes.includes('identity_document_url') && agentsRoutes.includes('privacy_consent_accepted') && agentsRoutes.includes('data_retention_notice_accepted'), 'broker application backend should require National ID upload and privacy/data-retention consent');
  assert(adminRoutes.includes('provisionApprovedBrokerAccount') && adminRoutes.includes('broker_account_approved') && adminRoutes.includes('force_password_change'), 'admin broker approval should provision dashboard access, email the broker, and force first password change');
  assert(frontendSource.includes('id="agent-id-photo-file"') && frontendSource.includes('agent-privacy-consent') && frontendSource.includes('agent-retention-consent'), 'broker signup form should collect National ID upload and privacy/data deletion notices');
  assert(frontendSource.includes('id="account-access-create-broker-id-step"') && frontendSource.includes('Broker ID details') && frontendSource.includes('broker_signup_without_contact_otp'), 'broker account drawer should require National ID details while skipping unavailable contact OTP');
  assert(frontendSource.includes('function isValidBrokerNationalId') && frontendSource.includes('isValidBrokerNationalId(details.nin)'), 'broker account drawer should accept National ID numbers as well as strict NINs before moving to password');
  assert(frontendSource.includes('startBrokerOnlineListing') && frontendSource.includes('broker_fast_track') && frontendSource.includes('broker_dashboard'), 'signed-in broker dashboard should use the fast-track online listing path');
  assert(frontendSource.includes('id="lp-broker-listing-context"') && frontendSource.includes('updateBrokerListingContextBanner'), 'signed-in broker listing form should show broker profile context before submission');
  assert(frontendSource.includes('id="staff-broker-review-queue"') && frontendSource.includes('renderStaffBrokerReviewQueue'), 'staff dashboard should surface broker listings in their own review queue');
  assert(frontendSource.includes('adminPendingQueueFilterButton("broker", "Broker", counts.broker)') && frontendSource.includes('adminBrokerSubmissionBadge'), 'King review queue should filter and badge broker submissions');
  assert(frontendSource.includes('id="broker-settings-panel"') && frontendSource.includes('openBrokerSettingsModal') && frontendSource.includes('Public broker card preview'), 'broker dashboard should expose broker settings in its own window and a public card preview');
  assert(frontendSource.includes('id="broker-leads-panel"') && frontendSource.includes('Shareable broker card') && frontendSource.includes('id="broker-boost-panel"') && frontendSource.includes('broker-dashboard-whatsapp-share-card'), 'broker dashboard should include lead centre, social broker card sharing, and boost planning surfaces');
  assert(frontendSource.includes('broker-quick-list-panel') && frontendSource.includes('Fast-track listing upload') && frontendSource.includes('polishBrokerBioDraft'), 'broker dashboard should include fast-track upload guidance and AI-assisted profile copy tools');
  assert(frontendSource.includes('function brokerDashboardListingBelongsToBroker') && frontendSource.includes('Boost after approval') && frontendSource.includes('BROKER_BOOST_FORMATS'), 'broker dashboard should keep listings tied to the signed-in broker and only boost approved live listings');
  assert(frontendSource.includes("shareBrokerCard('facebook')") && frontendSource.includes("shareBrokerCard('linkedin')") && frontendSource.includes("shareBrokerCard('x')") && frontendSource.includes("shareBrokerCard('link')"), 'broker dashboard share card should support social sharing and direct link copy');
  assert(frontendSource.includes('function findBrokerByIdIncludingLoadedProfile') && frontendSource.includes('existing?.remote_profile_loaded && id && !nextIds.has(id)') && frontendSource.includes('const broker = findBrokerByIdIncludingLoadedProfile(id)'), 'public broker profile share should keep and resolve direct-loaded pending broker cards even after approved-directory refresh');
  assert(frontendSource.includes('function showCopyFallbackLink') && frontendSource.includes('copy-fallback-panel') && frontendSource.includes('Copy the broker profile link from the box.'), 'broker profile share should show a selectable fallback link when browser clipboard copy is blocked');
  assert(frontendSource.includes('wireBrokerDashboardTabs') && frontendSource.includes('broker_dashboard_tab'), 'broker dashboard tabs should update the active tab and target panel');
  assert(agentsRoutes.includes("router.get('/me'") && agentsRoutes.includes("router.patch('/me'") && agentsRoutes.includes('can_skip_listing_identity_upload') && agentsRoutes.includes('lead_enquiries'), 'broker dashboard API should expose protected profile/listing data, lead counts, and broker listing capabilities');
  assert(agentsRoutes.includes("COALESCE(p.extra_fields, '{}'::jsonb)->>'broker_agent_id'") && !agentsRoutes.includes("LOWER(COALESCE(p.lister_email, '')) = LOWER($2)") && !agentsRoutes.includes("regexp_replace(COALESCE(p.lister_phone, ''), '\\\\D', '', 'g') = $3"), 'broker dashboard API must not pull unrelated listings by shared email or phone fallback');
  assert(agentsRoutes.includes("LOWER(COALESCE(a.status, 'pending')) NOT IN ('rejected', 'declined', 'suspended', 'deleted', 'removed', 'blocked')"), 'public broker profile route should allow safe self-registered pending profiles without exposing rejected or social-source agents');
  const publicAgentListRoute = agentsRoutes.slice(agentsRoutes.indexOf("router.get('/',"), agentsRoutes.indexOf("router.get('/:id'"));
  const publicAgentProfileRoute = agentsRoutes.slice(agentsRoutes.indexOf("router.get('/:id'"), agentsRoutes.indexOf("router.post('/register'"));
  const anonymousAgentRoutes = `${publicAgentListRoute}\n${publicAgentProfileRoute}`;
  assert(!/SELECT\s+a\.\*/.test(anonymousAgentRoutes) && !anonymousAgentRoutes.includes('a.identity_document_url') && !anonymousAgentRoutes.includes('a.privacy_consent_accepted') && !anonymousAgentRoutes.includes('a.data_retention_notice_accepted'), 'anonymous broker directory/profile APIs must not expose raw agent rows, National ID uploads, or private consent metadata');
  assert(propertiesRoutes.includes('brokerCanSkipOwnerIdentity') && propertiesRoutes.includes('agent_id = $2') && propertiesRoutes.includes("lister_type = 'agent'"), 'property submission API should link signed-in broker listings to agent_id while keeping review pending');
  assert(whatsappRoutes.includes('findBrokerAgentByContact') && whatsappRoutes.includes('whatsapp_broker_fast_track'), 'WhatsApp listing flow should match broker email/phone and attach listings to broker profiles');
  assert(frontendSource.includes('Approve & send access') && frontendSource.includes('Review ID'), 'admin broker review UI should expose ID review and approval/access actions');
  assert(aiAgentOrchestratorService.includes('runManagingDirectorCeo') && aiAgentOrchestratorService.includes('broker_approval_backlog'), 'Managing Director AI agent should monitor broker backlog and launch-critical business queues');

  const mortgagePayment = computeMortgagePayment(200000000, 16, 20);
  assert(mortgagePayment > 2700000 && mortgagePayment < 2900000, 'mortgage amortization formula should produce a realistic repayment');
  const mortgageEstimate = buildMortgageEstimate({ purchasePrice: 250000000, depositPercent: 20, annualRate: 16, termYears: 20 });
  assert.strictEqual(Math.round(mortgageEstimate.loanAmount), 200000000, 'mortgage estimate should calculate loan amount after deposit');
  assert(mortgageEstimate.onceOffCosts > mortgageEstimate.depositAmount, 'mortgage estimate should include once-off costs beyond deposit');

  const requiredDashboardShellText = [
    "How can makaug.com help you find what you're looking for?",
    'Message to makaug.com',
    'Your property requests',
    'Recommended For You',
    'Alerts',
    'Property enquiries',
    'Viewing Bookings',
    'Callback Requests',
    'Mortgage/Budget Centre',
    'My Listed Properties',
    'Safety Tips',
    'Search preference summary',
    'Sponsored slot',
    'Dashboard order',
    'Account settings',
    'Saved Student Searches',
    'Enquiry History and WhatsApp Requests',
    'Language Preference',
    'Broker account settings',
    'Field Agent settings',
    'Field Agent notice board',
    'Balance & payout tracker',
    'Money collected tracker',
    'How to work as a makaug.com Field Agent',
    'Advertiser settings',
    'Advertiser Dashboard',
    'Create Campaign',
    'Creatives',
    'Packages',
    'Payments / Invoices',
    'Performance Reports',
    'CRM Lead Centre',
    'Lead Pipeline',
    'Demand Intelligence',
    'Revenue Opportunities',
    'WhatsApp Lead Sources',
    'Lead, Email & Notification Control',
    'Notification Log',
    'Email Log',
    'WhatsApp Message Log'
  ];
  for (const expected of requiredDashboardShellText) {
    assert(frontendSource.includes(expected), `missing dashboard shell section: ${expected}`);
  }
  assert(frontendSource.includes('id="finder-weather-context"'), 'property finder dashboard should show weather-ready context');
  assert(!frontendSource.includes('id="finder-area-preference-context"'), 'property finder dashboard should remove the extra area preference tile');
  assert(!frontendSource.includes('id="finder-area-watch-title"'), 'property finder dashboard should remove Area Watch');
  assert(frontendSource.includes('id="finder-owned-listings"'), 'property finder dashboard should show listings linked to the signed-in account');
  assert(frontendSource.includes('openOwnedListingEditor'), 'property finder dashboard should let owners edit linked listings');
  assert(frontendSource.includes('deleteOwnedListing'), 'property finder dashboard should let owners remove linked listings from the site');
  assert(!frontendSource.includes('id="finder-compare-title"'), 'property finder dashboard should not show the removed Compare Properties panel');
  assert(frontendSource.includes('FINDER_DASHBOARD_I18N'), 'property finder dashboard should have language-aware labels');
  assert(frontendSource.includes('submitFinderNeedRequest'), 'property finder dashboard should submit property need requests');
  assert(frontendSource.includes('finder-need-category'), 'property finder need form should collect category');
  assert(frontendSource.includes('finder-need-location'), 'property finder need form should collect location');
  assert(frontendSource.includes('finder-need-contact'), 'property finder need form should collect preferred reply channel');
  assert(frontendSource.includes('finder-need-generated-message'), 'property finder need form should generate a message before sending');
  assert(frontendSource.includes('needUnresolved'), 'property finder need form should show unresolved status copy');
  assert(frontendSource.includes('data-safety-stakeholder-grid="1"'), 'safety page should include stakeholder safety guidance');
  assert(frontendSource.includes('data-safety-illustration="renters"'), 'safety page should include illustrated renter safety guidance');
  assert(frontendSource.includes('safe-viewings'), 'safety how-to videos should include safe viewing slot');
  assert(frontendSource.includes('land-title-safety'), 'safety how-to videos should include land/title safety slot');
  assert(frontendSource.includes('data-content-i18n="safety.title"'), 'safety page should be wired to content language switching');
  assert(frontendSource.includes('getLocalFinderRecommendations'), 'property finder dashboard should derive fallback recommendations from signup preferences');
  assert(frontendSource.includes('id="account-pref-goal"'), 'account settings should expose property finder goal preferences');
  assert(frontendSource.includes('id="account-pref-area"'), 'account settings should expose property finder area preferences');
  assert(frontendSource.includes('id="account-profile-status-msg"'), 'account profile updates should show inline confirmation');
  assert(frontendSource.includes('id="account-password-status-msg"'), 'password updates should show inline confirmation');
  assert(!frontendSource.includes('id="account-phone" disabled'), 'account phone number should be editable');
  assert(authRoutes.includes('phone = $4') && authRoutes.includes('account_phone_changed'), 'auth profile backend should update phone safely and log changed numbers');
  assert(propertySeekerRoutes.includes("router.get('/my-listings'"), 'property finder backend should expose linked owned listings');
  assert(propertySeekerRoutes.includes("router.post('/need-request'"), 'property finder backend should accept property need requests');
  assert(propertySeekerRoutes.includes('property_need_request_user_confirmation'), 'property need request should create user confirmation email logs');
  assert(propertySeekerRoutes.includes('property_need_request_admin_alert'), 'property need request should create admin alert notification logs');
  assert(propertySeekerRoutes.includes('sendWhatsAppText'), 'property need request should attempt WhatsApp confirmation when WhatsApp is selected');
  assert(propertySeekerRoutes.includes('userChannel'), 'property need request response should report the selected user delivery channel');
  assert(adminRoutes.includes("router.get('/property-need-requests'"), 'admin backend should list property need requests');
  assert(adminRoutes.includes("router.patch('/property-need-requests/:id'"), 'admin backend should update property need request status');
  assert(propertySeekerRoutes.includes("router.patch('/my-listings/:id'"), 'property finder backend should update owned listings');
  assert(propertySeekerRoutes.includes("router.delete('/my-listings/:id'"), 'property finder backend should remove owned listings from the public site');
  assert(propertySeekerRoutes.includes('ownerMatchSql'), 'owned listings should be matched by owner email or phone');
  assert(propertySeekerRoutes.includes('listing_updated_by_owner'), 'owned listing updates should be logged');
  assert(propertySeekerRoutes.includes('listing_deleted_by_owner'), 'owned listing removals should be logged');
  assert(authFlowServiceSource.includes('property_seeker_preferences'), 'verified property finder signup should create backend preference records');
  assert(authFlowServiceSource.includes('parseBudgetUpper(profile.budget_range)'), 'signup preferences should convert budget labels into usable recommendation budgets');
  assert(frontendSource.includes('id="page-admin-docs"'), 'admin docs page should exist for protected admin route');
  assert(frontendSource.includes('id="page-admin-setup-status"'), 'owner setup status page should exist for protected admin route');
  assert(frontendSource.includes('Owner Setup Status'), 'owner setup status page should be visible to signed-in admins');
  assert(frontendSource.includes('Run safe property submission test'), 'setup status should include safe property submission proof action');
  assert(frontendSource.includes('Run AI chatbot smoke test'), 'setup status should include AI smoke proof action');
  assert(frontendSource.includes('Run alert matching now'), 'setup status should include alert matcher proof action');
  assert(frontendSource.includes('Create payment fallback test'), 'setup status should include payment fallback proof action');
  assert(frontendSource.includes('renderAdminSetupStatus'), 'setup status should be wired to live admin API rendering');
  assert(frontendSource.includes('saveAdminGateApiKeyAndRefresh') && frontendSource.includes('ADMIN_API_KEY fallback'), 'King dashboard should recover stale admin sessions with ADMIN_API_KEY fallback');
  assert(frontendSource.includes('admin_api_key_fallback'), 'King dashboard deep link should render the API-key reconnect gate for signed-in non-admin sessions');
  assert(serverSource.includes('shouldServeAdminShellForApiKeyFallback') && serverSource.includes('X-makaug-Admin-Api-Key-Fallback'), 'server should serve the King shell for authenticated API-key fallback without granting moderator role access');
  assert(frontendSource.includes('/api/admin/setup-status'), 'setup status should call protected admin setup status API');
  assert(frontendSource.includes('makaug Go-Live Documentation'), 'admin docs should show launch documentation');
  assert(frontendSource.includes('Backend Traceability Matrix'), 'admin docs should link backend traceability matrix');
  assert(frontendSource.includes('docs/backend-readiness-report.md'), 'admin docs should link backend readiness report');
  assert(fs.existsSync(path.join(__dirname, '..', 'docs', 'backend-traceability-matrix.md')), 'backend traceability matrix doc should exist');
  assert(fs.existsSync(path.join(__dirname, '..', 'docs', 'backend-readiness-report.md')), 'backend readiness report doc should exist');
  assert(fieldAgentSetupDoc.includes('FA-7301') && fieldAgentSetupDoc.includes('4-digit PIN'), 'field-agent live setup doc should give starter codes and PIN instructions');
  assert(frontendSource.includes('/assets/docs/field-agent/makaug-field-agent-training-deck.pptx'), 'field-agent dashboard should expose training deck download');
  assert(frontendSource.includes('/assets/docs/field-agent/makaug-field-agent-contract.docx'), 'field-agent dashboard should expose contract download');
  for (const fieldAgentAsset of [
    'makaug-field-agent-job-ad.pdf',
    'makaug-field-agent-job-description.docx',
    'makaug-field-agent-welcome-pack.pptx',
    'makaug-field-agent-contract.docx',
    'makaug-field-agent-training-deck.pptx'
  ]) {
    assert(fs.existsSync(path.join(__dirname, '..', 'assets', 'docs', 'field-agent', fieldAgentAsset)), `field-agent downloadable resource should exist: ${fieldAgentAsset}`);
  }
  assert(backendReadinessReport.includes('Task 15 Backend Gate Addendum'), 'backend readiness report should include the Task 15 live audit addendum');
  assert(backendReadinessReport.includes('super_admin support exists, but live super_admin was not created because required env vars were not provided.'), 'backend readiness report should state exact super_admin live-creation blocker');
  assert(backendReadinessReport.includes('GET https://makaug.com/api/health'), 'backend readiness report should include live health proof');
  assert(backendReadinessReport.includes('033_task3_engagement_crm.sql') && backendReadinessReport.includes('034_task4_super_admin_alerts_payments.sql'), 'backend readiness report should include migration proof');
  assert(backendTraceabilityMatrix.includes('Task 15 Traceability Addendum'), 'backend traceability matrix should include Task 15 addendum');
  assert(backendTraceabilityMatrix.includes('npm run probe:backend-connections'), 'backend traceability matrix should mention the backend connection probe');
  assert(goLiveManualQa.includes('npm run probe:backend-connections'), 'manual QA should include the backend connection probe command');
  assert(backendConnectionProbeScript.includes('/api/health/migrations'), 'backend probe should verify migration status');
  assert(backendConnectionProbeScript.includes('/api/admin/summary'), 'backend probe should verify admin API anonymous blocking');
  assert(backendConnectionProbeScript.includes('/api/admin/setup-status'), 'backend probe should verify setup status anonymous blocking');
  assert(backendConnectionProbeScript.includes('SUPER_ADMIN_EMAIL'), 'backend probe should check super admin env presence without printing secrets');
  assert(backendConnectionProbeScript.includes("require('dotenv').config()"), 'backend probe should load local env for provider readiness checks');
  assert(!backendConnectionProbeScript.includes('AFRICASTALKING_API_KEY'), 'backend probe should not require Africa’s Talking SMS keys');
  assert(!backendConnectionProbeScript.includes('SMS_PROVIDER'), 'backend probe should not treat SMS_PROVIDER as a live provider');
  assert(backendConnectionProbeScript.includes('Phone verification (WhatsApp bridge, then email)'), 'backend probe should check the WhatsApp bridge used for phone codes');
  assert(backendConnectionProbeScript.includes('sourceWiringChecks'), 'backend probe should inspect source wiring for launch-critical flows');
  assert(frontendSource.includes('id="admin-launch-control"'), 'admin launch control should exist');
  assert(frontendSource.includes('id="admin-photo-delete-modal"'), 'admin photo deletion should use a persistent confirmation modal');
  assert(frontendSource.includes('data-modal-static="true" data-admin-photo-delete-modal="1"'), 'admin photo delete modal should not disappear on background clicks');
  assert(frontendSource.includes('closeAdminPhotoDeleteModal'), 'admin photo delete modal should have an explicit cancel/close handler');
  assert(frontendSource.includes('adminConfirmListingPhotoDelete'), 'admin photo delete modal should confirm deletion through a dedicated handler');
  assert(frontendSource.includes('renderAdminPhotoDeleteModal'), 'admin photo delete modal should render selected photo details before deletion');
  assert(frontendSource.includes('/admin/setup-status'), 'admin launch control should link owner setup status');
  assert(frontendSource.includes('id="admin-control-shortcuts"'), 'admin dashboard should expose direct owner control shortcuts');
  assert(frontendSource.includes('id="admin-command-centre"'), 'admin dashboard should expose the simplified command centre');
  assert(frontendSource.includes('id="admin-decision-queue"'), 'admin dashboard should show a decision-first queue');
  assert(frontendSource.includes('id="admin-command-search"') && frontendSource.includes('adminRunCommandSearch'), 'admin dashboard should support plain-English panel search');
  assert(frontendSource.includes('id="admin-live-clean-mode"') && frontendSource.includes('adminApplyLaunchCleanFilter'), 'admin dashboard should default to a clean launch view that hides obvious QA/test noise');
  assert(frontendSource.includes('AI CEO friendly') && frontendSource.includes('Run AI CEO'), 'admin dashboard should be structured for the AI CEO workflow');
  assert(adminRoutes.includes("router.get('/command-centre'"), 'admin backend should expose a compact command-centre API for dashboard and AI CEO decisions');
  assert(frontendSource.includes('/api/admin/command-centre'), 'admin dashboard should load the command-centre API');
  assert(frontendSource.includes('id="admin-ai-ceo-panel"') && frontendSource.includes('Founder-controlled AI CEO'), 'admin dashboard should expose the founder-controlled AI CEO panel');
  assert(appSource.includes('runAiCeoMorningReport') && appSource.includes('/api/admin/ai-agents/ceo/morning-report'), 'frontend should run and save AI CEO morning reports');
  assert(appSource.includes('askAiCeoCommand') && appSource.includes('/api/admin/ai-agents/ceo/command'), 'frontend should support founder commands for the AI CEO');
  assert(appSource.includes('loadAiCeoStatus') && appSource.includes('/api/admin/ai-agents/ceo/status'), 'frontend should load AI CEO status, approvals, and kill switches');
  assert(adminAgentsRoutes.includes("router.get('/ceo/status'") && adminAgentsRoutes.includes("router.post('/ceo/morning-report'") && adminAgentsRoutes.includes("router.post('/ceo/command'"), 'AI CEO should expose protected status, morning-report, and command APIs');
  assert(aiAgentOrchestratorService.includes('buildManagingDirectorMorningReport') && aiAgentOrchestratorService.includes('collectCeoOperatingMetrics'), 'AI CEO service should build a real operating report from backend metrics');
  assert(aiAgentOrchestratorService.includes('DEFAULT_CEO_KILL_SWITCHES') && aiAgentOrchestratorService.includes('Founder approval required before this AI CEO action can execute'), 'AI CEO service should enforce kill switches and founder approval gates');
  assert(aiCeoMigration.includes('CREATE TABLE IF NOT EXISTS ai_ceo_reports') && aiCeoMigration.includes('CREATE TABLE IF NOT EXISTS ai_ceo_commands'), 'AI CEO migration should persist reports and founder command history');
  assert(aiCeoMigration.includes('autonomous_listing_approval') && aiCeoMigration.includes('founder_approval_required_for_external_actions'), 'AI CEO migration should seed explicit kill switches');
  assert(frontendSource.includes('King Dashboard'), 'owner control centre should be labelled King Dashboard');
  assert(frontendSource.includes('id="king-control-map"'), 'King dashboard should expose the full control map');
  assert(frontendSource.includes('King Dashboard Control Map'), 'King control map should be visible in the protected dashboard');
  assert(kingDashboardControlMap.includes('makaug.com King Dashboard Control Map'), 'King dashboard control map doc should exist');
  assert(kingDashboardControlMap.includes('/admin/property-needs') && kingDashboardControlMap.includes('/admin/field-agents'), 'King dashboard doc should map property needs and field agents');
  assert(kingDashboardControlMap.includes('Feature area') && kingDashboardControlMap.includes('Backend/API source'), 'King dashboard doc should keep feature-to-backend traceability');
  assert(frontendSource.includes('adminControlForPath'), 'admin deep links should route to the correct dashboard control panel');
  assert(frontendSource.includes('pendingAdminControlAfterAuth'), 'admin sign-in should preserve the requested admin control route after authentication');
  for (const adminControlPath of [
    '/king',
    '/king/dashboard',
    '/admin/launch-control',
    '/admin/moderation',
    '/admin/listings',
    '/admin/field-agents',
    '/admin/field-agent-payouts',
    '/admin/field-agent-training',
    '/admin/field-agent-notices',
    '/admin/whatsapp-inbox',
    '/admin/crm',
    '/admin/property-needs',
    '/admin/viewings',
    '/admin/callbacks',
    '/admin/mortgage',
    '/admin/help',
    '/admin/careers',
    '/admin/notifications',
    '/admin/advertising',
    '/admin/revenue',
    '/admin/payments',
    '/admin/providers',
    '/admin/language',
    '/admin/location',
    '/admin/content-i18n',
    '/admin/how-to-videos',
    '/admin/fraud',
    '/admin/data-protection'
  ]) {
    assert(frontendSource.includes(`"${adminControlPath}"`) || frontendSource.includes(`href="${adminControlPath}"`), `admin control route should be wired: ${adminControlPath}`);
  }
  for (const adminControlId of [
    'admin-review-queue-control',
    'admin-listings-control',
    'admin-field-agent-control',
    'admin-field-agent-provision-form',
    'admin-field-agent-payout-control',
    'admin-field-agent-training-control',
    'admin-field-agent-notice-control',
    'admin-property-requests-table',
    'admin-whatsapp-control',
    'admin-notifications-control',
    'admin-advertising-control'
  ]) {
    assert(frontendSource.includes(`id="${adminControlId}"`) || frontendSource.includes(`#${adminControlId}`), `admin control target missing: ${adminControlId}`);
  }
  for (const kingShortcutPath of [
    '/admin/moderation',
    '/admin/listings',
    '/admin/field-agents',
    '/admin/field-agent-payouts',
    '/admin/field-agent-training',
    '/admin/field-agent-notices',
    '/admin/whatsapp-inbox',
    '/admin/crm',
    '/admin/property-needs',
    '/admin/viewings',
    '/admin/callbacks',
    '/admin/notifications',
    '/admin/advertising',
    '/admin/setup-status',
    '/admin/providers',
    '/admin/language',
    '/admin/location',
    '/admin/docs'
  ]) {
    assert(frontendSource.includes(`data-king-shortcut="${kingShortcutPath}"`), `King shortcut should be directly wired: ${kingShortcutPath}`);
    assert(frontendSource.includes(`openKingShortcut(event, '${kingShortcutPath}')`), `King shortcut should open routed control panel: ${kingShortcutPath}`);
  }
  for (const expected of [
    'Public Route Health',
    'CTA health',
    'Performance Health',
    'Email / Notification Health',
    'WhatsApp Health',
    'Listings Pending Review',
    'Saved-search Demand',
    'How-to Video Status',
    'Content / i18n Status',
    'Payment Status'
  ]) {
    assert(frontendSource.includes(expected), `admin launch control missing owner health section: ${expected}`);
  }
  assert(frontendSource.includes('data-admin-preview-links="1"'), 'super_admin dashboard preview links should exist');
  assert(frontendSource.includes('Admin preview mode — read only'), 'dashboard preview should show read-only admin banner');
  for (const previewPath of ['/dashboard?admin_preview=1', '/student-dashboard?admin_preview=1', '/broker-dashboard?admin_preview=1', '/field-agent-dashboard?admin_preview=1', '/advertiser-dashboard?admin_preview=1']) {
    assert(frontendSource.includes(previewPath), `missing dashboard preview link: ${previewPath}`);
  }
  assert(healthRoutes.includes("router.get('/migrations'"), 'health migration status route should exist');
  assert(!frontendSource.includes('id="web-ai-chatbot"'), 'discover page should not mount the describe-what-you-want box');
  assert(frontendSource.includes('data-discover-chip="rent-ntinda"'), 'discover page should offer quick search chips');
  assert(frontendSource.includes('function loadDiscoverChip'), 'discover chips should load live results');
  assert(frontendSource.includes('submitAiChatbotPrompt'), 'AI chatbot prompt should be wired to a safe API/fallback flow');
  assert(aiRoutes.includes('captureLearningEvent'), 'AI assistant API should capture conversation events');
  assert(aiRoutes.includes('conversation_logged'), 'AI assistant API should report that backend logging happened');
  assert(aiRoutes.includes('human_handoff_required'), 'AI assistant API should log human handoff events');
  assert(aiRoutes.includes('createLead'), 'AI assistant API should create CRM leads for handoff/fraud/mortgage/advertiser intents');
  for (const intent of ['search_property', 'search_rent', 'search_sale', 'search_student', 'search_land', 'search_commercial']) {
    assert(frontendSource.includes(`value="${intent}"`) || frontendSource.includes(`"${intent}"`), `AI chatbot missing search intent: ${intent}`);
  }
  assert(!sourceHtml.includes('id="ai-chatbot-intent"'), 'public Ask AI should not expose the old product intent dropdown');
  assert(frontendSource.includes('supported_intents: [\n            "search_property", "search_rent", "search_sale", "search_student", "search_land", "search_commercial"'), 'public Ask AI should advertise search-only supported intents');
  assert(frontendSource.includes('data-map-property-link="1"'), 'map listing popups should expose real property detail links');
  assert(frontendSource.includes('href="${adminAttr(detailPath)}"'), 'map listing popup should have a real /property fallback URL');
  assert(frontendSource.includes('openMapPropertyDetail(event'), 'map listing popup should use a delegated detail click handler');
  assert(frontendSource.includes('openGoogleMarkerInfoWindow(map, marker, infoWindow, content, { centerMarker: true })'), 'Google map clicks should center their marker before opening a compact popup below sticky search controls');
  assert(frontendSource.includes('data-map-broker-link="1"'), 'broker map popups should expose real broker profile links');
  assert(frontendSource.includes('openMapBrokerProfile(event'), 'broker map popup should use a delegated broker click handler');
  assert(frontendSource.includes('function clearStaleMapRegistry()'), 'public maps should clear stale registry entries after SPA route fragment swaps');
  assert(frontendSource.includes('function mapInstanceMatchesDom(mapId)'), 'public maps should verify map instances still belong to the live DOM node');
  assert(frontendSource.includes('function refreshActivePublicMapsAfterRoute()'), 'public maps should refresh/rebuild after route changes and browser back navigation');
  assert(frontendSource.includes('scheduleMapsInit({ force: targetPage !== previousPage })'), 'public route changes should force map recovery when the active map page changes');
  assert(frontendSource.includes('source: "popstate_missing_fragment"'), 'browser back/forward should reload a missing public route fragment before map recovery');
  assert(frontendSource.includes('google.maps.event.trigger(map, "resize")'), 'Google map routes should trigger resize when returning to a map page');
  assert(frontendSource.includes('if (!(await ensureLeafletApi())) return;'), 'property detail maps should load Leaflet fallback when Google Maps is unavailable');
  assert(frontendSource.includes('recordRemoteRecentlyViewed'), 'property detail opens should record backend recently-viewed events when possible');
  assert(frontendSource.includes('/api/property-seeker/recently-viewed'), 'property detail opens should connect to the backend recently-viewed API');
  assert(frontendSource.includes('map_property_click'), 'map View Property click should emit analytics');
  assert(clickProbeScript.includes('map popup View Property did not open a listing detail route/view'), 'click probe should fail if map View Property does not open detail');
  assert(frontendSource.includes('window.__makaugOpenFirstPublicMapMarker'), 'public maps should expose a safe QA marker-open helper');
  assert(clickProbeScript.includes('triggerGoogleMarkerObject'), 'click probe should verify Google marker objects when rendered marker DOM is not stable');
  assert(clickProbeScript.includes('__makaugOpenFirstPublicMapMarker'), 'click probe should use the safe public map marker QA helper');
  assert(clickProbeScript.includes("window.google.maps.event.trigger(candidate, 'click')"), 'click probe should trigger Google marker click handlers directly');
  assert(frontendSource.includes('id="hero-location-control"'), 'homepage should include compact Location control');
  assert(frontendSource.includes('aria-label="Use location search"'), 'homepage Location control should be accessible');
  assert(frontendSource.includes('Location search uses a 10 km radius by default.'), 'homepage Location helper should explain the default radius in local units');
  assert(frontendSource.includes('City, area, suburb or landmark'), 'homepage search input should support city, area, suburb, or landmark');
  assert(!frontendSource.includes('id="hero-use-location-btn"'), 'homepage should not keep the old bulky Use my location button');
  assert(frontendSource.includes('id="hero-filter-row"'), 'homepage should render the lower filter row');
  assert(frontendSource.includes('id="hero-property-type-f"'), 'homepage lower filter row should include Property Type');
  assert(frontendSource.includes('id="hero-min-price-f"'), 'homepage lower filter row should include Min Price');
  assert(frontendSource.includes('id="hero-max-price-f"'), 'homepage lower filter row should include Max Price');
  assert(frontendSource.includes('id="hero-bedrooms-f"'), 'homepage lower filter row should include Bedrooms');
  assert(frontendSource.includes('id="hero-filters-btn"'), 'homepage lower filter row should include a Filters button');
  assert(frontendSource.includes('id="hero-advanced-filters-panel"'), 'Filters button should open a real advanced filters panel');
  assert(frontendSource.includes('HERO_FILTER_CONFIG_BY_TAB'), 'homepage filters should be category-aware');
  assert(frontendSource.includes('commercial: { propertyLabelKey: "heroCommercialType", amenityOptionsKey: "commercial", showBedrooms: false'), 'Commercial homepage search should hide bedroom filters');
  assert(frontendSource.includes('land: { propertyLabelKey: "heroLandType", amenityOptionsKey: "land", showBedrooms: false'), 'Land homepage search should hide bedroom filters');
  assert(frontendSource.includes('HERO_PROPERTY_TYPE_OPTIONS_BY_TAB'), 'homepage Property Type options should change by category');
  assert(frontendSource.includes('HERO_PRICE_OPTIONS_BY_TAB'), 'homepage Min/Max Price options should change by category');
  assert(frontendSource.includes('HERO_AMENITY_OPTIONS_BY_TAB'), 'homepage Amenities options should change by category');
  assert(frontendSource.includes('{ value: "road access", labelKey: "heroAmenityRoadAccess" }'), 'Land search should expose land-relevant amenity filters');
  assert(frontendSource.includes('{ value: "loading bay", labelKey: "heroAmenityLoadingBay" }'), 'Commercial search should expose commercial-relevant amenity filters');
  assert(frontendSource.includes('{ value: "study area", labelKey: "heroAmenityStudyArea" }'), 'Student search should expose student-relevant amenity filters');
  assert(frontendSource.includes('{ value: "security", labelKey: "heroAmenityGuarded" }'), 'Amenity labels should avoid protected public sanitizer terms while still filtering security');
  assert(!frontendSource.includes('heroAmenitySecurity'), 'Amenity labels should not use the sanitizer-sensitive Security key');
  assert(frontendSource.includes('setHeroSelectOptions("hero-amenities-f", amenityOptions'), 'homepage should refresh the Amenities dropdown from category config');
  assert(frontendSource.includes('setHeroFilterControlVisible("hero-bedrooms-f", Boolean(config.showBedrooms))'), 'homepage should toggle Bedrooms visibility from category config');
  assert(frontendSource.includes('setFilter("commercialType", "commercial_type", filters.commercialType)'), 'homepage commercial searches should send commercialType to the backend');
  assert(frontendSource.includes('setFilter("landTitleType", "land_title_type", filters.landTitleType)'), 'homepage land searches should send landTitleType to the backend');
  assert(!frontendSource.includes('Manual area, radius, and property filters stay active.'), 'homepage advanced filters should not show the removed manual/radius helper copy');
  assert(frontendSource.includes('No exact matches yet.'), 'search no-results state should use the required launch copy');
  assert(frontendSource.includes('DEFAULT_NEAR_ME_RADIUS_KM = 10'), 'public near-me search should default to 10 km');
  assert(frontendSource.includes('SEARCH_RADIUS_KM_OPTIONS = [0, 1, 2, 5, 10, 15, 20, 30, 50, 75]'), 'public radius selector should use kilometre options');
  assert(frontendSource.includes('routedRadiusValue'), 'homepage near-me search should preserve radius when routing to category pages');
  assert(frontendSource.includes('HERO_SEARCH_HANDOFF_KEY'), 'homepage near-me search should persist search state across sanitized public route navigation');
  assert(frontendSource.includes('applyHeroSearchHandoff(publicRoutePage)'), 'public route loader should restore hero search handoff state');
  assert(/showPage\(page, \{ history: false, source, scroll: options\.scroll !== false \}\);\s*applyHeroSearchHandoff\(page\);/.test(frontendSource), 'async public route fragments should apply hero search handoff after mounting');
  assert(frontendSource.includes('You appear to be outside Uganda. Choose a Ugandan area to search, or search all Uganda.'), 'near-me search should handle overseas coordinates');
  assert(frontendSource.includes('decorateAndSortNearMeResults'), 'near-me results should be decorated and sorted by distance');
  assert(propertiesRoutes.includes("router.get('/search', listPropertiesHandler)"), 'backend should expose /api/properties/search');
  assert(propertiesRoutes.includes('req.query.area || req.query.search || req.query.query'), 'search API should accept query payloads from the homepage search module');
  assert(propertiesRoutes.includes('req.query.property_type || req.query.propertyType'), 'search API should accept propertyType payloads from the homepage filter row');
  assert(propertiesRoutes.includes('req.query.min_price || req.query.minPrice'), 'search API should accept minPrice payloads from the homepage filter row');
  assert(propertiesRoutes.includes('req.query.max_price || req.query.maxPrice'), 'search API should accept maxPrice payloads from the homepage filter row');
  assert(propertiesRoutes.includes('req.query.min_beds || req.query.bedrooms'), 'search API should accept bedroom payloads from the homepage search module');
  assert(propertiesRoutes.includes('req.query.bathrooms'), 'search API should accept advanced bathroom filters');
  assert(propertiesRoutes.includes('studentCampus'), 'search API should accept student campus filters');
  assert(propertiesRoutes.includes('landTitleType'), 'search API should accept land title filters');
  assert(propertiesRoutes.includes('commercialType'), 'search API should accept commercial type filters');
  assert(propertiesRoutes.includes('listingId'), 'search API results should expose listingId for result rendering');
  assert(propertiesRoutes.includes('radiusUnit'), 'search API should record radius unit metadata');
  assert(propertiesRoutes.includes('web_radius_no_results'), 'search API should log no-results radius demand');
  assert(propertiesRoutes.includes('distance_miles'), 'radius search API should return distance_miles');
  assert(propertiesRoutes.includes('outside_uganda'), 'radius search API should return outside-Uganda fallback');
  assert(propertiesRoutes.includes('web_radius_search'), 'radius search API should log backend search visibility');
  assert(adminRoutes.includes('locationSystem'), 'admin setup status should expose location-system status');
  assert(adminRoutes.includes('languageSystem'), 'admin setup status should expose language-system status');
  assert(adminRoutes.includes('locationSearches'), 'admin setup status should show recent location search counts');
  assert.strictEqual(DEFAULT_SEARCH_RADIUS_MILES, 10, 'shared default radius should be 10 miles');
  assert.strictEqual(normalizeRadiusMiles(undefined), 10, 'missing radius should default to 10 miles');
  assert.strictEqual(normalizeRadiusMiles(0.25), 0.25, 'backend should honor restored quarter-mile radius searches');
  assert.strictEqual(normalizeRadiusMiles(0.5), 0.5, 'backend should honor restored half-mile radius searches');
  assert.strictEqual(Number(normalizeRadiusKm(0.25 * 1.609344).toFixed(6)), Number((0.25 * 1.609344).toFixed(6)), 'backend should not clamp quarter-mile radius to 1km');
  assert(normalizeRadiusKm(undefined) > 16 && normalizeRadiusKm(undefined) < 17, 'default radius should be about 16.1 km');
  assert(isPointInUganda(0.3476, 32.5825), 'Kampala should be inside Uganda bounds');
  assert(!isPointInUganda(51.5072, -0.1276), 'London should be outside Uganda bounds');
  const kampalaToNtindaKm = haversineKm(0.3476, 32.5825, 0.353, 32.616);
  assert(kampalaToNtindaKm > 0 && kampalaToNtindaKm < 10, 'haversine should produce plausible Kampala distance');
  assert.deepStrictEqual(roundLocationForAnalytics(0.3476123, 32.5825123), { latitude: 0.348, longitude: 32.583 });
  assert(locationSearchServiceSource.includes('buildHaversineSql'), 'location search service should expose SQL distance helper');
  assert(whatsappRoutes.includes('search_radius_miles'), 'WhatsApp shared-location search should store radius');
  assert(whatsappRoutes.includes('DEFAULT_SEARCH_RADIUS_MILES'), 'WhatsApp shared-location search should use shared 10-mile default');
  assert(whatsappRoutes.includes('roundLocationForAnalytics'), 'WhatsApp shared-location logs should round analytics coordinates');
  assert(whatsappRoutes.includes('isPointInUganda'), 'WhatsApp shared-location flow should block out-of-country coordinates');
  assert(whatsappRoutes.includes('outsideUgandaLocation'), 'WhatsApp should explain when a shared location is outside Uganda');
  assert(whatsappRoutes.includes('outside_uganda'), 'WhatsApp outside-Uganda shared locations should be logged');
  assert(whatsappRoutes.includes('nextPropertySearchActions'), 'WhatsApp search results should drive the next conversation step');
  assert(whatsappRoutes.includes('book a viewing'), 'WhatsApp next-step prompt should guide users after listing results');

  for (const expected of [
    'GET /api/property-seeker/dashboard',
    'saved-searches',
    'viewings',
    'callbacks',
    'property-comparison',
    'hidden-listings',
    'listing-notes'
  ]) {
    const needle = expected === 'GET /api/property-seeker/dashboard' ? "router.get('/dashboard'" : expected;
    assert(propertySeekerRoutes.includes(needle), `property seeker API missing ${expected}`);
  }
  assert(studentRoutes.includes("router.post('/saved-searches'"), 'student saved-search API should exist');
  for (const expected of [
    "router.get('/crm/summary'",
    "router.get('/notifications'",
    "router.get('/emails'",
    "router.get('/whatsapp-message-logs'",
    "router.get('/leads'",
    "router.patch('/leads/:id'",
    "router.post('/leads/:id/activities'"
  ]) {
    assert(adminRoutes.includes(expected), `admin CRM/log route missing: ${expected}`);
  }
  for (const expected of [
    "router.get('/dashboard'",
    "router.post('/campaigns'",
    "router.post('/campaigns/:id/payment-link'",
    "router.get('/payment-links/:id/status'",
    "router.post('/payment-webhook/:provider?'",
    'providerMissing',
    'createLead'
  ]) {
    assert(advertisingRoutes.includes(expected), `advertising workflow missing: ${expected}`);
  }
  for (const expected of [
    "router.get('/alerts'",
    "router.post('/alerts/:id/retry'",
    "router.post('/payments/invoices/:id/manual-paid'",
    "router.post('/notifications/:id/retry'",
    "router.post('/emails/:id/retry'",
    "router.post('/whatsapp-message-logs/:id/retry'"
  ]) {
    assert(adminRoutes.includes(expected), `Task 4 admin route missing: ${expected}`);
  }
  for (const expected of ['createLead', 'addLeadActivity', 'lead_activities', 'contacts']) {
    assert(leadService.includes(expected), `lead service missing ${expected}`);
  }
  for (const tableName of [
    'contacts',
    'leads',
    'lead_activities',
    'lead_tasks',
    'viewing_configs',
    'viewing_bookings',
    'callback_requests',
    'invoices',
    'payment_links',
    'email_logs',
    'whatsapp_message_logs'
  ]) {
    assert(new RegExp(`CREATE TABLE IF NOT EXISTS\\s+${tableName}`, 'i').test(task3Migration), `Task 3 migration missing ${tableName}`);
  }
  assert(task4Migration.includes("'super_admin'"), 'Task 4 migration must allow super_admin role');
  assert(/CREATE TABLE IF NOT EXISTS\s+admin_security_settings/i.test(task4Migration), 'Task 4 migration should add admin security settings');
  assert(/CREATE TABLE IF NOT EXISTS\s+admin_audit_logs/i.test(task4Migration), 'Task 4 migration should add admin audit logs');
  assert(superAdminScript.includes('SUPER_ADMIN_EMAIL'), 'super admin bootstrap must use SUPER_ADMIN_EMAIL');
  assert(superAdminScript.includes('SUPER_ADMIN_INITIAL_PASSWORD'), 'super admin bootstrap must use one-time password env');
  assert(superAdminScript.includes('bcrypt.hash'), 'super admin bootstrap must hash the password');
  assert(!superAdminScript.includes('console.log(password'), 'super admin bootstrap must not print the password');
  assert(authRoutes.includes("if (!email) errors.push('email is required')"), 'backend registration should require email for account creation');
  assert(authRoutes.includes("if (!phone) errors.push('phone is required')"), 'backend registration should require phone/WhatsApp for account creation');
  assert(authRoutes.includes('recordAdminLogin'), 'admin/super_admin login should be audited');
  assert(authRoutes.includes('recordAdminPasswordChange'), 'admin/super_admin password changes should be audited');
  assert(mortgageRoutes.includes('mortgage_lead_received'), 'mortgage enquiry should create/log mortgage lead events');
  assert(mortgageRoutes.includes('createLead'), 'mortgage enquiry should create CRM leads');
  assert(mortgageRoutes.includes('logEmailEvent'), 'mortgage enquiry should create EmailLog entries');
  assert(mortgageRoutes.includes('mortgage_bank_callback'), 'mortgage bank callback should create bank-specific CRM leads');
  assert(mortgageRoutes.includes('bank_handoff_status'), 'mortgage bank leads should be marked for bank handoff');
  assert(propertySeekerRoutes.includes("router.post('/mortgage-calculations'"), 'property finder backend should save mortgage calculations');
  assert(frontendSource.includes('Mortgage bank lead:'), 'CRM dashboard should expose bank-specific mortgage lead handoff metadata');
  assert(adminRoutes.includes("router.get('/setup-status'"), 'admin setup status API should exist');
  assert(adminRoutes.includes("router.get('/setup-status/resend-domain-records'") && emailServiceSource.includes('lookupResendDomainRecords'), 'admin setup status should expose protected Resend DNS record diagnostics');
  assert(adminRoutes.includes("router.post('/setup-status/property-submission-test'"), 'admin setup status should run safe property submission proof');
  assert(adminRoutes.includes("router.post('/setup-status/provider-test'"), 'admin setup status should run provider proof');
  assert(adminRoutes.includes('sms_disabled'), 'admin SMS provider proof should report SMS as disabled');
  assert(!adminRoutes.includes('sendPhoneOtp'), 'admin SMS provider proof should not send a phone OTP');
  assert(adminRoutes.includes('sendSupportEmail({') && adminRoutes.includes('provider_test_email'), 'admin email provider proof should exercise real outbound email delivery');
  assert(adminRoutes.includes("base.deliveryChannel = 'email'"), 'admin email provider proof should report real delivery status');
  assert(adminRoutes.includes('base.failureReason') && adminRoutes.includes('base.mocked'), 'admin email provider proof should expose failed/mock delivery instead of hiding it as logged');
  assert(adminRoutes.includes('base.durationMs') && adminRoutes.includes('base.attemptedProviders'), 'admin email provider proof should expose send timing and provider attempts');
  assert(adminRoutes.includes('emailProviderDiagnostic'), 'admin setup status should expose safe email provider diagnostics');
  assert(emailServiceSource.includes('EMAIL_MOCK_MODE') && emailServiceSource.includes('no_working_email_provider'), 'email service should not silently mock failed production email sends');
  assert(emailServiceSource.includes('emailProviderOrder') && emailServiceSource.includes("order.push('resend')"), 'email service should prefer the verified Resend provider before slower legacy SMTP fallback');
  assert(emailServiceSource.includes('attemptedProviders') && emailServiceSource.includes('SMTP_CONNECTION_TIMEOUT_MS'), 'email service should expose provider attempts and cap slow SMTP fallback delays');
  assert(adminRoutes.includes('SMS_TEST_PHONE'), 'admin test phone helper can still read a legacy SMS test phone');
  assert(!adminRoutes.includes('AFRICASTALKING_USERNAME'), 'admin setup status should not require Africa\'s Talking');
  assert(!adminRoutes.includes('AFRICASTALKING_UESERNAME'), 'admin setup status should not mention the misspelled Africa\'s Talking username key');
  assert(adminRoutes.includes('SMS is disabled (not used)'), 'admin setup status should mark SMS as disabled');
  assert(adminRoutes.includes("router.post('/setup-status/ai-smoke-test'"), 'admin setup status should run AI proof');
  assert(adminRoutes.includes("router.post('/setup-status/run-alert-matcher'"), 'admin setup status should run alert matching proof');
  assert(adminRoutes.includes("router.post('/setup-status/viewing-callback-test'"), 'admin setup status should run viewing/callback proof');
  assert(adminRoutes.includes("router.post('/setup-status/advertising-payment-test'"), 'admin setup status should run advertising/payment proof');
  assert(adminRoutes.includes("router.post('/setup-status/support-flow-test'"), 'admin setup status should run mortgage/help/careers/fraud proof');
  assert(adminRoutes.includes('buildListingReference'), 'admin safe submission proof should generate real makaug references');
  assert(adminRoutes.includes('logEmailEvent'), 'admin proof actions should create EmailLog records');
  assert(adminRoutes.includes('logWhatsAppMessage'), 'admin proof actions should create WhatsAppMessageLog records');
  assert(adminRoutes.includes('matchListingToSavedSearches'), 'admin proof actions should run real alert matcher service');

  for (const protectedPath of ['/dashboard', '/student-dashboard', '/broker-dashboard', '/field-agent-dashboard', '/staff-dashboard', '/advertiser-dashboard', '/account', '/admin', '/king', '/king/dashboard', '/admin/docs', '/admin/setup-status', '/admin/moderation', '/admin/crm', '/admin/leads', '/admin/property-needs', '/admin/viewings', '/admin/callbacks', '/admin/advertising', '/admin/revenue', '/admin/notifications']) {
    assert(isProtectedPath(protectedPath), `${protectedPath} should be protected`);
    const shell = renderProtectedLoginShell(protectedPath);
    assert(shell.includes('noindex,noarchive'), `${protectedPath} protected shell needs noindex/noarchive`);
    assertNoProtectedStrings(`${protectedPath} login shell`, shell);
  }
  for (const publicPath of ['/', '/for-sale', '/to-rent', '/students', '/student-accommodation', '/land', '/commercial', '/signup', '/login', '/list-property']) {
    assert(!isProtectedPath(publicPath), `${publicPath} should be public`);
  }
  assert(roleCanAccessProtectedPath({ role: 'admin' }, '/admin'), 'admin should access admin');
  assert(roleCanAccessProtectedPath({ role: 'admin' }, '/king'), 'admin should access King dashboard alias');
  assert(roleCanAccessProtectedPath({ role: 'admin' }, '/admin/crm'), 'admin should access CRM centre');
  assert(roleCanAccessProtectedPath({ role: 'admin' }, '/admin/leads'), 'admin should access lead centre');
  for (const adminPath of ['/admin', '/king', '/king/dashboard', '/admin/setup-status', '/admin/crm', '/admin/leads', '/admin/property-needs', '/admin/viewings', '/admin/callbacks', '/admin/advertising', '/admin/revenue', '/admin/notifications', '/admin/emails', '/admin/whatsapp-inbox', '/admin/alerts', '/dashboard', '/student-dashboard', '/broker-dashboard', '/field-agent-dashboard', '/staff-dashboard', '/advertiser-dashboard']) {
    assert(roleCanAccessProtectedPath({ role: 'super_admin', audience: 'super_admin' }, adminPath), `super_admin should access ${adminPath}`);
  }
  assert(!roleCanAccessProtectedPath({ role: 'buyer_renter', audience: 'finder' }, '/admin'), 'normal users must not access admin');
  assert(roleCanAccessProtectedPath({ role: 'agent_broker', audience: 'agent' }, '/broker-dashboard'), 'broker should access broker dashboard');
  assert(!roleCanAccessProtectedPath({ role: 'buyer_renter', audience: 'finder' }, '/broker-dashboard'), 'finder must not access broker dashboard');
  assert(roleCanAccessProtectedPath({ role: 'field_agent', audience: 'field_agent' }, '/field-agent-dashboard'), 'field agent should access field dashboard');
  assert(!roleCanAccessProtectedPath({ role: 'buyer_renter', audience: 'finder' }, '/field-agent-dashboard'), 'finder must not access field dashboard');
  assert(roleCanAccessProtectedPath({ role: 'moderator', audience: 'moderator' }, '/staff-dashboard'), 'moderator should access staff dashboard');
  assert(!roleCanAccessProtectedPath({ role: 'moderator', audience: 'moderator' }, '/admin'), 'moderator must not access King dashboard');
  assert(!roleCanAccessProtectedPath({ role: 'buyer_renter', audience: 'finder' }, '/staff-dashboard'), 'finder must not access staff dashboard');
  assert(roleCanAccessProtectedPath({ role: 'buyer_renter', audience: 'student' }, '/student-dashboard'), 'student should access student dashboard');
  assert(!roleCanAccessProtectedPath({ role: 'buyer_renter', audience: 'finder' }, '/student-dashboard'), 'finder must not access student dashboard');
  assert(roleCanAccessProtectedPath({ role: 'buyer_renter', audience: 'advertiser' }, '/advertiser-dashboard'), 'advertiser should access advertiser dashboard');
  assert(!roleCanAccessProtectedPath({ role: 'buyer_renter', audience: 'finder' }, '/advertiser-dashboard'), 'finder must not access advertiser dashboard');

  assert.strictEqual(normalizeSignupAudience('student-signup'), 'student');
  assert.strictEqual(normalizeSignupAudience('super_admin'), 'super_admin');
  assert.strictEqual(normalizeSignupAudience('field-agent-signup'), 'field_agent');
  assert.strictEqual(normalizeSignupAudience('staff'), 'moderator');
  assert.strictEqual(roleForSignup({ audience: 'field_agent' }), 'field_agent');
  assert.strictEqual(roleForSignup({ audience: 'moderator' }), 'moderator');
  assert.strictEqual(roleForSignup({ audience: 'agent' }), 'agent_broker');
  assert.strictEqual(roleForSignup({ audience: 'student' }), 'buyer_renter');
  assert.strictEqual(roleForSignup({ audience: 'advertiser' }), 'buyer_renter');
  assert.strictEqual(dashboardForUser({ role: 'buyer_renter', profile_data: { audience: 'student' } }), '/student-dashboard');
  assert.strictEqual(dashboardForUser({ role: 'agent_broker', profile_data: { audience: 'agent' } }), '/broker-dashboard');
  assert.strictEqual(dashboardForUser({ role: 'field_agent', profile_data: { audience: 'field_agent' } }), '/field-agent-dashboard');
  assert.strictEqual(dashboardForUser({ role: 'moderator', profile_data: { audience: 'moderator' } }), '/staff-dashboard');
  assert.strictEqual(dashboardForUser({ role: 'buyer_renter', profile_data: { audience: 'advertiser' } }), '/advertiser-dashboard');
  assert.strictEqual(dashboardForUser({ role: 'super_admin', profile_data: { audience: 'super_admin' } }), '/admin');

  assert.strictEqual(normalizePaymentStatus('successful'), 'paid');
  assert.strictEqual(normalizePaymentStatus('declined'), 'failed');
  assert.strictEqual(typeof paymentProviderConfigured(), 'boolean');
  assert(savedSearchMatchesListing(
    { category: 'rent', location: 'Ntinda', max_price: 2000000, alert_channels: ['in_app'] },
    { id: 'listing-1', listing_type: 'rent', area: 'Ntinda', district: 'Kampala', price: 1400000 }
  ), 'saved-search matcher should match a relevant approved listing');
  assert(!savedSearchMatchesListing(
    { category: 'rent', location: 'Ntinda', max_price: 1000000 },
    { id: 'listing-2', listing_type: 'rent', area: 'Ntinda', price: 1400000 }
  ), 'saved-search matcher should reject over-budget listings');

  const listingReference = buildListingReference(new Date('2026-05-02T08:30:00.000Z'));
  assert(isListingReference(listingReference), `listing reference should match production format: ${listingReference}`);
  assert(/^MK-\d{8}-[A-Z0-9]{5,}$/.test(listingReference), `listing reference should be immediately usable: ${listingReference}`);

  const otpPayload = buildOtpSuccessPayload({
    token: 'token',
    user: { id: 'u1', role: 'buyer_renter', profile_data: { audience: 'student' } },
    preferredAudience: 'student'
  });
  assert.strictEqual(otpPayload.success, true);
  assert.strictEqual(otpPayload.sessionCreated, true);
  assert.strictEqual(otpPayload.contactVerified, true);
  assert.strictEqual(otpPayload.redirectUrl, '/student-dashboard');
  assert(otpPayload.message);
  assert.strictEqual(isSmsOtpDeliveryConfirmed({ mocked: true }), false, 'mock phone OTP delivery must not count as production send');
  assert.strictEqual(isSmsOtpDeliveryConfirmed({ status: 'Success' }), true, 'provider success status should count as confirmed');
  assert.strictEqual(isSmsOtpDeliveryConfirmed({ status: 'queued' }), true, 'queued WhatsApp bridge delivery should count as accepted');
  assert.strictEqual(isSmsOtpDeliveryConfirmed({ queued: true, provider: 'whatsapp_web_bridge' }), true, 'queued WhatsApp bridge row should count as accepted');
  assert.strictEqual(isSmsOtpDeliveryConfirmed({ status: 'failed' }), false, 'failed delivery status should not count as delivered');
  assert.strictEqual(notificationStatusFromDelivery({ status: 'Success' }), 'sent', 'successful OTP delivery should log sent status');
  assert.strictEqual(notificationStatusFromDelivery({ status: 'queued' }), 'queued', 'queued WhatsApp OTP should log queued status');
  assert(phoneOtpDeliveryServiceSource.includes('queueWhatsappWebBridgeMessage'), 'phone OTP must queue the WhatsApp web bridge');
  assert(phoneOtpDeliveryServiceSource.includes('sendOtpEmail'), 'phone OTP must fall back to email');
  assert(!phoneOtpDeliveryServiceSource.includes('smsService'), 'phone OTP must not use the SMS service');
  assert(!phoneOtpDeliveryServiceSource.includes("metadata: { kind: 'otp', code"), 'phone OTP bridge metadata must not store the code');
  assert(whatsappRoutes.includes('recent_bridge_message_fingerprint'), 'WhatsApp web bridge must suppress repeated inbound browser fingerprints');
  assert(whatsappRoutes.includes('WHATSAPP_WEB_BRIDGE_TEXT_INBOUND_DEDUPE_SECONDS || 180'), 'WhatsApp text fingerprints must outlive slow browser rescans that otherwise create duplicate replies');
  assert(whatsappWebBridgeServiceSource.includes('reply_dedupe_key'), 'WhatsApp web bridge queue must dedupe repeated auto replies');
  assert(whatsappWebBridgeServiceSource.includes('WHATSAPP_WEB_BRIDGE_CLAIM_SECONDS || 90'), 'WhatsApp web bridge claims must outlive the browser send path so an in-flight reply is not duplicated');
  assert(whatsappWebCopilotScript.includes('suppressed duplicate queued reply'), 'WhatsApp Web copilot must suppress recently sent duplicate queue rows');
  assert(whatsappWebCopilotScript.includes('refusing to mark reply as sent'), 'WhatsApp Web copilot must not mark unconfirmed sends as sent');
  assert(whatsappWebCopilotScript.includes('do_not_retry: ambiguousBrowserSend'), 'WhatsApp Web copilot must not automatically resend an ambiguous browser send');
  assert(whatsappRoutes.includes('retry_suppressed: suppressRetry'), 'WhatsApp bridge failures must retain ambiguous-send retry suppression evidence');
  assert(whatsappWebBridgeServiceSource.includes("status = CASE WHEN $5::boolean OR attempts + 1 >= 8 THEN 'failed' ELSE 'retry' END"), 'ambiguous WhatsApp browser sends must become terminal failures instead of duplicate retries');
  assert(whatsappWebCopilotScript.includes('[data-id^="true_"]'), 'WhatsApp Web copilot must detect outgoing bubbles with current WhatsApp Web selectors');
  assert(whatsappWebCopilotScript.includes('detectAndDeclineIncomingCall'), 'WhatsApp Web copilot must detect and decline incoming calls');
  assert(whatsappWebCopilotScript.includes('/api/whatsapp/web-bridge/call'), 'WhatsApp Web copilot must send call events to the backend');
  assert(whatsappWebCopilotScript.includes('claimWhatsappUseHere'), 'WhatsApp Web copilot must recover sessions that say WhatsApp is open in another window');
  assert(whatsappWebCopilotScript.includes('scoreWhatsappReadyState'), 'WhatsApp Web copilot must rank multiple WhatsApp tabs before choosing one');
  assert(whatsappWebCopilotScript.includes('open_elsewhere'), 'WhatsApp Web bridge heartbeat must expose the open-elsewhere recovery state');
  assert(!whatsappWebCopilotScript.includes('bodySnippet'), 'WhatsApp Web readiness telemetry must not log raw chat/sidebar text');
  assert(whatsappWebCopilotScript.includes('phoneFromMessageDataId'), 'WhatsApp Web copilot must recover recipient phone numbers from WhatsApp message data-id when the visible chat title is a saved contact name');
  assert(whatsappWebCopilotScript.includes('@(?:c\\.us|s\\.whatsapp\\.net)'), 'WhatsApp Web copilot must parse c.us and s.whatsapp.net JIDs from message data-id values');
  assert(whatsappWebCopilotScript.includes('isLikelyOutgoingSender'), 'WhatsApp Web copilot must not drop named incoming text bubbles when phone JIDs are hidden');
  assert(whatsappWebCopilotScript.includes('unreadPreviewSnapshot'), 'WhatsApp Web copilot must fall back to unread row previews when WhatsApp hides the active message DOM');
  assert(whatsappWebCopilotScript.includes('unread_preview_fallback'), 'WhatsApp Web unread-preview fallback must be tagged so stalled bot replies can be audited');
  assert(whatsappWebCopilotScript.includes('openChatRow'), 'WhatsApp Web copilot must reopen the exact unread row instead of relying only on a brittle selector index');
  assert(whatsappWebCopilotScript.includes('setComposerTextWithDom'), 'WhatsApp Web copilot must recover outbound sends when a transient WhatsApp overlay blocks the reply composer click');
  assert(whatsappWebCopilotScript.includes("WHATSAPP_WEB_COPILOT_TRUST_SEND_ON_COMPOSER_CLEAR || 'false'"), 'WhatsApp Web copilot must require a visible outgoing bubble by default, including on hosted headless WhatsApp Web');
  assert(whatsappWebCopilotScript.includes('RECENT_CHAT_FAST_LANE_LIMIT'), 'WhatsApp Web copilot must check the newest recent-chat row every loop');
  assert(whatsappWebCopilotScript.includes('RECENT_CHAT_SWEEP_OPEN_LIMIT'), 'WhatsApp Web copilot must cap wider recent-chat openings');
  assert(whatsappWebCopilotScript.includes('shouldSkipRecentChatRow'), 'WhatsApp Web copilot must skip unchanged recent-chat rows briefly');
  assert(whatsappWebCopilotScript.includes('hasCallLog'), 'WhatsApp Web copilot must detect WhatsApp no-answer call cards');
  assert(whatsappWebCopilotScript.includes("detected_from: 'whatsapp_call_log_card'"), 'WhatsApp Web copilot must tag call-card missed-call events');
  assert(whatsappWebCopilotScript.includes('recent_chat_call_preview'), 'WhatsApp Web copilot must detect missed calls from chat-list previews');
  assert(whatsappWebCopilotScript.includes('chat-list-call-preview'), 'WhatsApp Web copilot must dedupe missed-call previews without a message id');
  assert(whatsappRoutes.includes("router.post('/web-bridge/call'"), 'WhatsApp backend must expose a bridge call event endpoint');
  assert(whatsappRoutes.includes('web_bridge_inbound_fallback'), 'WhatsApp backend must handle call cards that arrive through the inbound bridge route');
  assert(whatsappRoutes.includes('call_log_card: true'), 'WhatsApp backend must mark inbound call-card handling in the bridge response');
  assert(whatsappRoutes.includes('parseMetaCallEvents'), 'WhatsApp backend must parse Meta call webhook events');
  assert(whatsappRoutes.includes('whatsapp_missed_call'), 'WhatsApp missed calls must create CRM leads with a dedicated source');
  assert(whatsappRoutes.includes('missed_call_resolved'), 'WhatsApp missed-call flow must ask whether the issue was resolved');
  assert(whatsappRoutes.includes("message: ''"), 'WhatsApp call events must not send unsolicited missed-call replies');
  assert(whatsappRoutes.includes("metadataLanguage && metadataLanguage !== 'auto'"), 'WhatsApp missed-call flow should preserve an existing conversation language');
  assert(whatsappRoutes.includes('getWhatsappCallInquiryContext'), 'WhatsApp calls should preserve and email the existing conversation context');
  assert(whatsappRoutes.includes('nextFollowUpAt'), 'WhatsApp missed-call leads should be visible in lead-gen follow-up timing');
  assert(whatsappRoutes.includes('WHATSAPP_CALL_NOTIFICATION_EMAILS'), 'WhatsApp call alerts must support the dedicated callback recipient list');
  assert(/CREATE TABLE IF NOT EXISTS\s+whatsapp_call_events/i.test(missedCallMigration), 'missed-call migration must create whatsapp_call_events');
  assert(missedCallMigration.includes('related_lead_id UUID REFERENCES leads'), 'missed-call events must link to CRM leads');
  assert(frontendSource.includes('missed WhatsApp calls'), 'Admin CRM copy should show missed WhatsApp calls as a lead source');
  assert(frontendSource.includes('Missed WhatsApp call'), 'Admin CRM lead rows should highlight missed WhatsApp call leads');
  assert(frontendSource.includes('Run Managing Director'), 'Admin dashboard should expose a Managing Director run control');
  assert(appSource.includes('runManagingDirectorAgent'), 'Frontend should call the Managing Director AI agent');
  assert(appSource.includes('agent_code: "managing_director_ceo"'), 'Managing Director run control must target the CEO agent');
  assert(appSource.includes('Morning report saved') && appSource.includes('Founder approval guardrail is active'), 'AI CEO dashboard responses should show morning-report proof and approval guardrails');
  assert(aiAgentOrchestratorService.includes('traffic_report') && aiAgentOrchestratorService.includes('advertising_revenue') && aiAgentOrchestratorService.includes('whatsapp_health'), 'AI CEO command router should answer traffic, revenue, and WhatsApp health questions');
  assert(aiCeoMigration.includes('social posts without founder approval') && aiAgentOrchestratorService.includes('bulk outreach'), 'AI CEO guardrails should cover social posting and lead-generation outreach');
  assert(whatsappRoutes.includes('🟩🟨 *makaug.com*'), 'WhatsApp runtime replies should use the makaug.com branded card header');
  assert(aiServiceSource.includes('Do not repeat the same instruction, menu, greeting, or link twice'), 'LLM prompt must explicitly avoid duplicated WhatsApp copy');
  assert(!fs.existsSync(path.join(__dirname, '..', 'models', 'smsService.js')), 'Africa\'s Talking SMS service should be removed');
  assert(!whatsappRoutes.includes('smsService'), 'WhatsApp bot must not send listing codes by SMS');
  assert(!whatsappRoutes.includes('via SMS'), 'WhatsApp bot must not claim a code was sent via SMS');
  assert(whatsappRoutes.includes('whatsappListerPhoneMatchesChat'), 'WhatsApp bot should skip the code when the listing phone is the chat number');
  assert(whatsappRoutes.includes('queueWhatsappWebBridgeMessage'), 'WhatsApp bot should send listing codes on the existing bridge');
  assert(alertSchedulerSource.includes("failureReason: 'sms_disabled'"), 'saved-search SMS alerts should be skipped instead of left pending');
  assert(!alertSchedulerSource.includes('SMS_PROVIDER'), 'saved-search alerts must not treat SMS_PROVIDER as a working sender');
  assert(!whatsappNotificationServiceSource.includes('logger.info(\'[WHATSAPP MOCK]\', { to: recipient, body: message })'), 'WhatsApp mock logging must not print OTP bodies');

  const base = 'https://makaug.com';
  const cases = [
    {
      label: 'rent',
      listing: { id: '1', title: '2 Bedroom Apartment', type: 'rent', area: 'Ntinda', district: 'Kampala', inquiry_reference: 'MK-RENT', price: 1400000, period: 'mo' },
      required: ['rental property', '2 Bedroom Apartment', 'Ntinda', 'MK-RENT', base]
    },
    {
      label: 'sale',
      listing: { id: '2', title: 'Family House', type: 'sale', area: 'Muyenga', district: 'Kampala', inquiry_reference: 'MK-SALE' },
      required: ['property for sale', 'Family House', 'Muyenga', 'MK-SALE', base]
    },
    {
      label: 'land',
      listing: { id: '3', title: 'Land in Wakiso', type: 'land', area: 'Wakiso', inquiry_reference: 'MK-LAND' },
      required: ['land listing', 'title/tenure status', 'Land in Wakiso', 'Wakiso', 'MK-LAND', base]
    },
    {
      label: 'student',
      listing: { id: '4', title: 'Hostel Room', type: 'student', campus: 'Makerere', area: 'Wandegeya', inquiry_reference: 'MK-STUDENT' },
      required: ['student accommodation', 'Hostel Room', 'Makerere', 'MK-STUDENT', base]
    }
  ];
  for (const item of cases) {
    const message = buildListingWhatsappMessage(item.listing, { baseUrl: base });
    for (const required of item.required) {
      assert(message.includes(required), `${item.label} WhatsApp message missing ${required}: ${message}`);
    }
    assert(!/undefined|null/i.test(message), `${item.label} WhatsApp message leaked undefined/null`);
    const url = buildWhatsAppUrl('+256760112587', message);
    assert(url.startsWith('https://wa.me/256760112587?text='), `${item.label} WhatsApp URL is invalid`);
  }

  for (const eventKey of [
    'otp_sent',
    'otp_verified',
    'account_created_property_finder',
    'account_created_student',
    'account_created_broker',
    'field_agent_application_received',
    'listing_submitted',
    'listing_approved',
    'listing_rejected',
    'saved_search_created',
    'viewing_requested',
    'callback_requested',
    'mortgage_lead_received',
    'help_request_submitted',
    'career_interest_submitted',
    'fraud_report_received',
    'advertiser_signup_received',
    'campaign_submitted',
    'payment_link_created',
    'new_listing_pending_review',
    'whatsapp_contact_initiated',
    'whatsapp_missed_call_lead',
    'whatsapp_missed_call_escalated',
    'email_failed',
    'whatsapp_failed'
  ]) {
    assert(EMAIL_NOTIFICATION_EVENT_MATRIX[eventKey], `Missing notification event ${eventKey}`);
  }
}

run();
console.log('go-live P0 tests passed');
