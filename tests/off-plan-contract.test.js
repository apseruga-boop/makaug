'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { sanitizePublicHtml } = require('../services/publicHtmlSanitizer');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('navigation places Off Plan after Land and before Find Brokers', () => {
  const html = read('index.html');
  for (const prefix of ['nav-', 'mnav-']) {
    const land = html.indexOf(`id="${prefix}land"`);
    const offPlan = html.indexOf(`id="${prefix}off-plan"`);
    const brokers = html.indexOf(`id="${prefix}brokers"`);
    assert.ok(land >= 0 && offPlan > land && brokers > offPlan);
  }
  assert.ok(html.indexOf('id="hero-tab-off-plan"') > html.indexOf('id="hero-tab-land"'));
  assert.match(html, /id="desktop-primary-nav" class="hidden xl:flex/);
});

test('public route, project detail route, API and protected dashboards are wired', () => {
  const app = read('assets/makaug-app.js');
  const server = read('server.js');
  const route = read('routes/off-plan.js');
  const html = read('index.html');
  assert.match(app, /"off-plan": "\/off-plan"/);
  assert.ok(app.includes('if (/^\\/off-plan(?:\\/[a-z0-9-]+){1,3}$/i.test(normalized)) return "off-plan";'));
  assert.match(server, /app\.use\('\/api\/off-plan', offPlanRoutes\)/);
  assert.match(server, /app\.use\('\/api\/staff\/off-plan', offPlanStaffRoutes\)/);
  assert.match(server, /app\.use\('\/api\/admin\/off-plan', offPlanAdminRoutes\)/);
  assert.match(route, /mountManagementRoutes\(staffRouter, requireStaffAccess, \{ allowPermanentDelete: 'super_admin' \}\)/);
  assert.match(route, /mountManagementRoutes\(adminRouter, requireAdminApiKey, \{ allowPermanentDelete: true \}\)/);
  // King slim-down (26 Oct 2026): the stale off-plan desks left King and the staff desk.
  // The routes, tables and public /off-plan page stay.
  assert.doesNotMatch(html, /id="staff-off-plan-control"/);
  assert.doesNotMatch(html, /id="admin-off-plan-control"/);
});

test('public Off Plan HTML keeps customer contact but strips staff creation controls', () => {
  const publicHtml = sanitizePublicHtml(read('index.html'), { pathname: '/off-plan' });
  assert.match(publicHtml, /id="page-off-plan"[^>]*\bactive\b/);
  assert.match(publicHtml, /id="off-plan-contact-modal"/);
  assert.doesNotMatch(publicHtml, /id="off-plan-create-modal"/);
  assert.doesNotMatch(publicHtml, /Staff review only/);
});

test('supplied project starts guarded then receives one explicit source-attributed public preview', () => {
  const migration = read('db/migrations/118_off_plan_developments.sql');
  const previewMigration = read('db/migrations/119_publish_kazi_victoria_palms_preview.sql');
  const service = read('services/offPlanService.js');
  assert.match(migration, /'entebbe-victoria-palms'/);
  assert.match(migration, /'Mackenzie'/);
  assert.match(migration, /'pending_review'[\s\S]*'needs_verification'/);
  assert.match(migration, /"price_original":108000/);
  assert.match(migration, /"price_original":144000/);
  assert.match(migration, /"price_original":177000/);
  assert.match(migration, /"price_ugx":null/g);
  assert.match(service, /d\.status = 'published'/);
  assert.match(service, /d\.verification_status = 'verified'/);
  assert.match(service, /Use the review status action to publish a verified project/);
  assert.match(previewMigration, /'Kazi Honest'/);
  assert.match(previewMigration, /c0bc49f9-aaaa-4093-b5c5-37ac73da7106/);
  assert.match(previewMigration, /'partially_verified'/);
  assert.match(previewMigration, /"public_preview_approved":true/);
  assert.match(previewMigration, /"facts_to_confirm"/);
  assert.match(previewMigration, /"price_ugx":410400000/);
});

test('Off Plan directory uses the compact search, map, AI and image-led project layout', () => {
  const html = read('index.html');
  const client = read('assets/off-plan.js');
  const css = read('assets/off-plan.css');
  assert.match(html, /off-plan-projectfinder-layout-v3-20260904/);
  assert.match(html, /id="off-plan-location-suggestions"/);
  assert.match(html, /id="off-plan-map"/);
  assert.match(html, /id="off-plan-ai-panel"/);
  assert.match(html, /data-ai-intent type="hidden" value="off_plan_search"/);
  assert.match(html, /data-ai-scope="off_plan"/);
  assert.doesNotMatch(html, /data-off-plan-i18n="sectionEyebrow">Off plan Uganda/);
  assert.match(client, /\/api\/properties\/locations\/suggest/);
  assert.match(client, /source_agent_profile_id/);
  assert.match(client, /renderOffPlanMap/);
  assert.match(css, /off-plan-card-image[\s\S]*min-height: 485px/);
});

test('an Off Plan source broker profile remains usable when the general agent API is slow', () => {
  const app = read('assets/makaug-app.js');
  assert.match(app, /offPlanProjectsPromise = apiRequest\('\/api\/off-plan\?limit=60'/);
  assert.match(app, /window\.setTimeout\(\(\) => controller\.abort\(\), 4000\)/);
  assert.match(app, /broker\.remote_off_plan_projects = offPlanProjects/);
  assert.match(app, /function brokerOffPlanProjectsHtml\(projects = \[\]\)/);
  assert.match(app, /Projects represented by this broker/);
  // The public payload carries only the broker's profile path, never their
  // ids, so a project is matched to its broker through that path (John Yan,
  // Vanta House, 6 Nov 2026: his page read "not on makaug" because the
  // filter compared ids the payload does not expose).
  assert.match(app, /\.filter\(\(project\) => offPlanProjectSourcedBy\(project, brokerId\)\)/);
  assert.match(app, /function offPlanProjectSourcedBy\(project = \{\}, brokerId = ''\)/);
  assert.match(app, /source_agent_public_path/);
  assert.match(app, /bio: String\(source\.source_agent_bio \|\| ''\)\.trim\(\) \|\| `Project contact for/);
});

test('brochure, payment, gallery, map, sharing, video and mortgage handoff are visible', () => {
  const html = read('index.html');
  const client = read('assets/off-plan.js');
  const css = read('assets/off-plan.css');
  const route = read('routes/off-plan.js');
  assert.match(html, /id="page-off-plan"/);
  assert.match(client, /Download brochure/);
  assert.match(client, /calculateOffPlanPayments/);
  assert.match(client, /id="off-plan-gallery-dialog"/);
  assert.match(client, /closeOffPlanGallery/);
  assert.match(client, /value == null \|\| \(typeof value === 'string' && !value\.trim\(\)\)/);
  assert.match(html, /off-plan\.js\?v=20261230-off-plan-v24/);
  assert.match(html, /off-plan\.css\?v=20261230-off-plan-v10/);
  // C18: nearby places come from the project's stored list (no Google Places).
  assert.match(client, /renderStoredNearbyPlaces\(project\)/);
  assert.match(client, /Archive this private project\?/);
  assert.match(client, /setOffPlanProjectStatus/);
  assert.match(client, /Publish sourced preview/);
  assert.match(client, /publication_mode: publicationMode/);
  assert.match(client, /off-plan-detail-grid/);
  assert.match(css, /\.off-plan-detail-grid\s*\{/);
  assert.match(css, /width: min\(1120px,calc\(100vw - 28px\)\)/);
  // C18: Leaflet + OpenStreetMap, no Google Maps.
  assert.match(client, /async function ensureOffPlanMaps\(\)/);
  assert.doesNotMatch(client, /google\.maps|maps\.google\.com\/mapfiles/);
  assert.match(client, /shareOffPlan\('whatsapp'\)/);
  assert.match(client, /projectVideo/);
  assert.match(client, /off-plan-mortgage-panel/);
  assert.match(route, /brochure\.pdf/);
  assert.match(client, /brochure\.pdf\?lang=\$\{encodeURIComponent\(offPlanLanguage\(\)\)\}/);
  assert.match(client, />View live<\/a>/);
  assert.match(client, /deleteOffPlanProject/);
  assert.match(route, /router\.delete\('\/developments\/:id'/);
});

test('Off Plan offers Uganda by default and a localized overseas country hierarchy', () => {
  const html = read('index.html');
  const client = read('assets/off-plan.js');
  const server = read('server.js');
  const migration = read('db/migrations/123_off_plan_overseas_spectre.sql');
  assert.match(html, /id="nav-off-plan" href="\/off-plan"/);
  assert.match(html, /id="off-plan-nav-uganda"/);
  assert.match(html, /id="off-plan-nav-overseas"/);
  assert.match(html, /href="\/off-plan\/overseas"/);
  assert.match(client, /\/api\/off-plan\/markets/);
  assert.match(client, /country_slug/);
  assert.match(client, /OFF_PLAN_NAV_I18N/);
  for (const language of ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
    assert.match(client, new RegExp(`\\n\\s{4}${language}: \\{ uganda:`), `missing localized Off Plan menu: ${language}`);
  }
  for (const placeholder of ['Tanzania', 'Americas']) assert.doesNotMatch(client.slice(client.indexOf('function renderOverseasLanding')), new RegExp(`>${placeholder}<`));
  assert.match(server, /app\.get\('\/off-plan\/overseas\/:countrySlug\/:slug'/);
  assert.ok(
    server.indexOf("app.get('/off-plan/overseas', sendPublicIndex)") < server.indexOf("app.get('/off-plan/:slug'"),
    'the overseas landing must be registered before the Uganda slug route'
  );
  assert.match(server, /\/off-plan\/overseas\/\$\{encodeURIComponent\(countrySlug\)\}\/\$\{encodeURIComponent\(project\.slug\)\}/);
  assert.match(migration, /'KE'[\s\S]*'spectre-westlands'[\s\S]*'Karim - supplied agent documents'/);
});

test('Spectre source facts, makaug.com coordination and Kenya safeguards are wired without invented completion facts', () => {
  const migration = read('db/migrations/123_off_plan_overseas_spectre.sql');
  const client = read('assets/off-plan.js');
  const brochure = read('services/offPlanBrochureService.js');
  for (const fact of ['8800000', '16700000', '100000', '36', '50', '65', '100']) assert.match(migration, new RegExp(fact));
  for (const missing of ['developer legal identity', 'expected completion date', 'exact site pin', 'construction progress', 'current stock and prices']) assert.match(migration, new RegExp(missing));
  assert.match(migration, /contact_mode":"makaug_managed"/);
  assert.match(migration, /Kenya Ministry of Lands - official search certificate/);
  assert.match(migration, /Kenya Land Registration Act/);
  assert.match(client, /makaug\.com overseas team/);
  assert.match(client, /finance for an overseas purchase/i);
  assert.match(client, /floor_plans/);
  assert.match(client, /overseasHighlightsMarkup/);
  assert.match(client, /officialBuyerGuidanceMarkup/);
  assert.match(client, /roi_projections/);
  assert.match(client, /OFF_PLAN_AMENITY_I18N/);
  assert.match(client, /guidePrices'\)\.replace\(\/USD\/g, clean\(project\.original_currency/);
  const editorial = read('services/offPlanBrochureDesigns.js');
  assert.match(brochure, /editorialBrochureBuffer/);
  assert.match(editorial, /floor_plans/);
  assert.match(editorial, /makaug_service_steps/);
  assert.match(editorial, /mailto:info@makaug\.com/);
});

test('AMRA is source-attributed in the UAE review queue and Spectre only keeps display-ready floor plans', () => {
  const migration = read('db/migrations/128_add_amra_and_repair_spectre_floor_plans.sql');
  const publicationMigration = read('db/migrations/129_publish_amra_sourced_preview.sql');
  const mapMigration = read('db/migrations/130_add_amra_area_map_marker.sql');
  const client = read('assets/off-plan.js');
  const route = read('routes/off-plan.js');
  for (const fact of ['AMRA', 'Citi Developers', 'Umm Al Quwain Blue Carbon Zone', '2029-12-31', '70/30', '5000', '2937']) {
    assert.match(migration, new RegExp(fact));
  }
  for (const missing of ['current unit prices and availability', 'exact project map pin', 'construction progress']) {
    assert.match(migration, new RegExp(missing));
  }
  assert.match(migration, /'pending_review'[\s\S]*'partially_verified'/);
  assert.match(migration, /"public_preview_approved":false/);
  assert.match(migration, /WHERE country_code = 'KE' AND slug = 'spectre-westlands'/);
  assert.equal((migration.match(/floor-plan-(?:1br-50|1br-65|2br-100)\.jpg/g) || []).length, 3);
  assert.doesNotMatch(migration, /spectre-floor-plans---agents-version\.pdf/);
  assert.match(client, /floorPlanImages[\s\S]*data:image[\s\S]*jpe\?g\|png\|webp/);
  assert.match(client, /input\.accept = 'image\/jpeg,image\/png,image\/webp'/);
  assert.match(route, /folder: 'floor-plans', allowedMimeTypes: \['image\/jpeg', 'image\/png', 'image\/webp'\]/);
  assert.match(publicationMigration, /status = 'published'/);
  assert.match(publicationMigration, /'public_preview_approved', true/);
  assert.match(publicationMigration, /'price_on_request_approved', true/);
  assert.match(publicationMigration, /'map_point_pending_approved', true/);
  assert.match(publicationMigration, /WHERE country_code = 'AE' AND slug = 'amra-umm-al-quwain'/);
  assert.match(mapMigration, /latitude = 25\.5777300/);
  assert.match(mapMigration, /longitude = 55\.5651400/);
  assert.match(mapMigration, /'map_precision', 'area_centroid'/);
  assert.match(mapMigration, /Approximate AMRA area marker/);
});

test('the four Karim Kenya source packs are published without inventing missing facts', () => {
  const migration = read('db/migrations/131_add_karim_kenya_off_plan_projects.sql');
  const service = read('services/offPlanService.js');
  const client = read('assets/off-plan.js');
  const brochure = read('services/offPlanBrochureDesigns.js');
  for (const slug of ['velar', 'ivy-myst-kileleshwa', 'high-street-lane-migaa', 'gaia-brookside']) {
    assert.match(migration, new RegExp(`'${slug}'`));
  }
  assert.equal((migration.match(/'published'/g) || []).length, 4, 'all four records should publish explicitly');
  assert.equal((migration.match(/"public_preview_approved":true/g) || []).length, 4);
  assert.match(migration, /"source_materials_verified":true/);
  assert.match(migration, /"payment_plan_pending_approved":true/);
  assert.match(migration, /A payment plan was not included in the supplied pack/);
  assert.match(migration, /A payment schedule was not included in the supplied brochure/);
  for (const fact of ['7900000', '29600000', '3250000', '20500000', '25000000']) assert.match(migration, new RegExp(fact));
  for (const missing of ['developer legal identity', 'exact project address', 'current unit sizes, prices and availability']) assert.match(migration, new RegExp(missing));
  assert.match(migration, /floor-plan-block-a-page-3\.jpg/);
  assert.match(migration, /floor-plan-block-b-page-8\.jpg/);
  assert.match(service, /source_materials_verified/);
  assert.match(service, /payment_plan_pending_approved/);
  assert.match(client, /price_original_max/);
  assert.match(client, /size_sqm_max/);
  assert.match(client, /firstPrice && project\.payment_plan_months \? calculatorMarkup/);
  assert.match(brochure, /originalPriceMax/);
  assert.match(brochure, /ugxPriceMax/);
  assert.match(brochure, /chunk\(model\.units, 3\)/);
});

test('Off Plan project details use readable mobile cards and an uncluttered mobile gallery', () => {
  const client = read('assets/off-plan.js');
  const css = read('assets/off-plan.css');
  assert.match(client, /off-plan-gallery-view-all-mobile/);
  assert.match(client, /data-label="\$\{escapeHtml\(offPlanText\('homeType'\)\)\}"/);
  assert.match(client, /data-label="\$\{escapeHtml\(offPlanText\('guidePrice'\)\)\}"/);
  assert.match(css, /@media \(max-width: 767px\)[\s\S]*\.off-plan-gallery figure:nth-child\(2\)[\s\S]*display: none/);
  assert.match(css, /\.off-plan-unit-table tr \{ display: grid; grid-template-columns: repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /\.off-plan-unit-table td:nth-child\(4\)[\s\S]*grid-column: 1 \/ -1/);
});

test('UAE project guidance and overseas brochure contact details are Dubai-specific', () => {
  const client = read('assets/off-plan.js');
  const brochure = read('services/offPlanBrochureService.js');
  const editorial = read('services/offPlanBrochureDesigns.js');
  assert.match(client, /Official Dubai buying checks/);
  assert.match(client, /verify the project status through the Dubai Land Department/);
  assert.match(client, /dubaiProject \? 'Official Dubai buying checks' : overseasDetailText\('buyerChecks'\)/);
  assert.match(brochure, /safeRemoteImageBuffer\(image\.url\)/);
  assert.match(editorial, /mailto:info@makaug\.com/);
});

test('contact workflow has all channels and exact operations recipients', () => {
  const html = read('index.html');
  const notifications = read('services/offPlanNotificationService.js');
  const route = read('routes/off-plan.js');
  assert.match(html, /data-off-plan-channel="whatsapp"/);
  assert.match(html, /data-off-plan-channel="email"/);
  assert.match(html, /data-off-plan-channel="call"/);
  assert.match(html, /Partner with makaug\.com/);
  assert.match(html, /id="off-plan-required-info-list"/);
  assert.match(html, /id="off-plan-contact-truth"/);
  assert.match(html, /id="off-plan-contact-details"/);
  for (const email of ['arthur@makaug.com', 'ronald@makaug.com', 'info@makaug.com']) assert.match(notifications, new RegExp(email.replace('.', '\\.')));
  assert.match(route, /I would like to enquire about listing a new off-plan project/);
  assert.match(route, /requestedDevelopmentId/);
  assert.match(route, /status = 'published'[\s\S]*verification_status = 'verified'[\s\S]*public_preview_approved/);
  assert.match(route, /source_agent_whatsapp \|\| development\?\.source_agent_phone/);
});

test('staff and King dashboards can edit enriched Off Plan facts', () => {
  const client = read('assets/off-plan.js');
  for (const field of ['source_agent_id', 'source_display_name', 'original_currency', 'discount_percentage', 'nearby_places', 'amenities', 'brochure_settings', 'extra_fields']) {
    assert.match(client, new RegExp(`data-op-(?:edit|json)="${field}"`));
  }
  assert.match(client, /data-op-json-default="object"/);
  assert.match(client, /off-plan-create-source-id/);
  assert.match(client, /off-plan-create-latitude/);
  assert.match(client, /off-plan-create-images/);
  assert.match(client, /off-plan-create-image-rights/);
  assert.match(client, /off-plan-create-brochure/);
  assert.match(client, /import-brochure/);
  assert.match(client, /confirm_rights: true, images/);
  assert.match(client, /Confirm and choose files/);
  assert.match(client, /confirmOffPlanMediaRights/);
  assert.match(client, /confirmOffPlanAction/);
  assert.match(client, /Publish sourced preview/);
  assert.match(client, /data-op-status-message/);
  assert.match(client, /function projectDisplayType/);
  assert.match(client, /apartment\|flat\|duplex\|studio/);
  assert.match(client, /value && typeof value === 'object'/);
  assert.match(client, /Amenities shown in the supplied developer materials/);
  assert.doesNotMatch(client, /confirm\('Publish this sourced project preview now/);
});

test('Off Plan family maps, contact and payment builder expose the requested interactive controls', () => {
  const html = read('index.html');
  const client = read('assets/off-plan.js');
  const css = read('assets/off-plan.css');
  const brochure = read('services/offPlanBrochureService.js');
  const brochureI18n = read('services/offPlanBrochureI18n.js');
  const enrichment = read('db/migrations/121_off_plan_family_area_enrichment.sql');
  const distanceEnrichment = read('db/migrations/122_off_plan_nearby_reference_coordinates.sql');
  assert.match(html, /Partner with makaug\.com/);
  assert.doesNotMatch(html, /uppercase[^>]*data-off-plan-i18n="partner"/);
  for (const id of ['off-plan-calc-unit', 'off-plan-calc-deposit', 'off-plan-calc-months']) assert.match(client, new RegExp(`id="${id}"`));
  assert.match(client, /openOffPlanCustomPaymentBuilder/);
  assert.match(client, /offPlanExperienceText\('mortgageTitle'\)/);
  assert.match(client, /provider\.logoUrl \|\| provider\.logo_url/);
  assert.match(client, /source_agent_whatsapp \|\| project\.source_agent_phone/);
  for (const type of ['school', 'hospital', 'university', 'shopping_mall', 'supermarket', 'restaurant', 'park', 'tourist_attraction', 'airport']) assert.match(client, new RegExp(`'${type}'`));
  assert.match(client, /window\.L\.map\(container, \{ scrollWheelZoom: false \}\)/);
  assert.match(client, /marker\.on\('mouseover'/);
  assert.match(client, /data-map-marker-popup="listing"/);
  assert.match(client, /distanceKmBetween/);
  assert.match(client, /formatDistanceLabel\(distanceFromProject/);
  assert.match(client, /id="off-plan-mortgage-amount"/);
  assert.match(client, /id="off-plan-mortgage-years"/);
  assert.match(client, /function mortgageEstimate/);
  assert.match(css, /\.off-plan-nearby-group h4/);
  assert.match(css, /\.off-plan-nearby-card \.off-plan-distance/);
  assert.match(css, /\.off-plan-mortgage-estimate/);
  assert.match(css, /max-width: 1720px/);
  assert.match(brochure, /GOOGLE_MAPS_STATIC_API_KEY \|\| process\.env\.GOOGLE_MAPS_API_KEY/);
  assert.match(brochureI18n, /Approx\. \{distance\} km from displayed area point/);
  assert.match(brochure, /computeMortgageEstimate/);
  assert.match(brochureI18n, /Phone \/ WhatsApp/);
  for (const place of ['Nkumba University', 'University of Kisubi', 'Victoria Mall Entebbe', 'Entebbe Botanical Gardens', 'Uganda Wildlife Conservation Education Centre']) assert.match(enrichment, new RegExp(place));
  for (const field of ['latitude', 'longitude', 'coordinate_precision', 'nearby_distance_basis']) assert.match(distanceEnrichment, new RegExp(field));
});

test('website and WhatsApp AI recognize off-plan search and listing requests', () => {
  const ai = read('services/aiService.js');
  const aiRoute = read('routes/ai.js');
  const app = read('assets/makaug-app.js');
  const whatsapp = read('routes/whatsapp.js');
  assert.match(ai, /'off_plan_search'/);
  assert.match(ai, /'off_plan_listing'/);
  assert.match(aiRoute, /assistantIsOffPlan/);
  assert.match(aiRoute, /Your request is recorded only after you submit that contact form or send the WhatsApp message/);
  assert.match(aiRoute, /action: 'open_off_plan_contact'/);
  assert.match(aiRoute, /listPublicDevelopments/);
  assert.match(aiRoute, /off_plan_projects: projects/);
  assert.match(app, /off_plan: \{ intent: "off_plan_search"/);
  assert.match(app, /window\.handleOffPlanListingAiPrompt\(message, responseBox\)/);
  assert.match(read('assets/off-plan.js'), /function handleOffPlanListingAiPrompt/);
  assert.match(app, /function aiAssistantOffPlanCardsHtml/);
  assert.match(app, /data\?\.off_plan_projects/);
  assert.match(whatsapp, /Off-plan project received/);
  for (const field of ['Project name', 'Location', 'Completion date', 'Brochure and project images', 'Current construction progress', 'Current sales and availability']) assert.match(whatsapp, new RegExp(field));
  assert.match(whatsapp, /createOffPlanEnquiry/);
  assert.match(whatsapp, /notifyOffPlanEnquiry/);
});

test('Off Plan follows all nine public language choices and refreshes on language change', () => {
  const html = read('index.html');
  const client = read('assets/off-plan.js');
  const app = read('assets/makaug-app.js');
  for (const language of ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
    assert.match(client, new RegExp(`\\n\\s{4}${language}: \\{`), `missing Off Plan language pack: ${language}`);
    assert.match(client, new RegExp(`\\n\\s{4}${language}: \\{[^\\n]*heroTitle`), `missing compact Off Plan copy: ${language}`);
  }
  assert.match(html, /data-off-plan-i18n="heroTitle"/);
  assert.match(html, /data-off-plan-i18n-placeholder="projectSearch"/);
  assert.match(client, /function applyOffPlanLanguageUI\(\)/);
  assert.match(client, /Object\.assign\(window, \{ applyOffPlanLanguageUI,/);
  assert.match(app, /typeof window\.applyOffPlanLanguageUI === "function"/);
  for (const language of ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
    assert.match(client, new RegExp(`OFF_PLAN_DETAIL_I18N\\.${language}, \\{ sourceAgentBio:`), `missing localized source-agent biography: ${language}`);
    assert.match(client, new RegExp(`OFF_PLAN_EXPERIENCE_I18N\\.${language}[^\\n]*approximateDistance`), `missing localized distance copy: ${language}`);
  }
});

test('public social previews never request expiring TikTok CDN image URLs', () => {
  const app = read('assets/makaug-app.js');
  assert.match(app, /function foundOnlineSourceThumbnailUrl/);
  assert.match(app, /tiktok_thumbnail_cache_url/);
  assert.ok(app.includes('return !/(?:tiktokcdn|byteimg|p16-|p19-|p77-|tos-)/i.test(url);'));
});

test('walkthrough workflow is approval-gated and does not claim generated output', () => {
  const service = read('services/offPlanService.js');
  const migration = read('db/migrations/118_off_plan_developments.sql');
  const client = read('assets/off-plan.js');
  assert.match(service, /Concept walkthrough - final construction and finishes may differ/);
  assert.match(service, /\['brief_ready', 'render_requested', 'draft_ready', 'approved'/);
  assert.match(migration, /"output_requires_staff_approval":true/);
  assert.match(client, /awaiting render/);
  assert.match(client, /walkthrough_output_video_url/);
});
