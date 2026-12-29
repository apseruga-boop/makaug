'use strict';

// Staff Preview & edit, 30 Nov 2026: a Short public description save returned
// 200 but F5 showed the old text (D09D85, 2F85EF). Approvals of 71A073 and
// 73968B later went back to pending. Found-online "Load more" stopped at 200.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const {
  looksLikePastedWhatsAppCopy,
  cleanPastedListingCopy,
  staffTypedDescriptionChanged,
  nextStaffDescriptionAfterCleanup
} = require('../utils/pastedListingCopy');
const { keepPendingBlockedReason } = require('../utils/keepPendingModeration');

const app = fs.readFileSync(path.join(root, 'assets', 'makaug-app.js'), 'utf8');
const staff = fs.readFileSync(path.join(root, 'routes', 'staff.js'), 'utf8');
const properties = fs.readFileSync(path.join(root, 'routes', 'properties.js'), 'utf8');

const TEMPLATE = [
  '3-bedroom apartment for rent in Muyenga, USD 700 a month, covered balcony is a 3-bedroom home around Muyenga.',
  ' It is presented as a 3-bedroom Apartment.',
  ' The guide price shown in the source is USh 2,660,000/month.',
  ' Muyenga, Uganda - 3-bedroom apartment for rent in Muyenga, USD 700 a month, covered balcony.',
  ' The source post is titled "Muyenga, Uganda - 3-bedroom apartment for rent in Muyenga, USD 700 a month, covered balcony".',
  ' Original post date is being confirmed from the source platform for the 2026+ found-online window.',
  " It is connected to tiktok.com's public property source, with the available contact route shown on the listing for direct enquiry.",
  ' Viewers should use the gallery, source evidence, map area and contact route to confirm availability and arrange a viewing.'
].join('');

test('a staff-typed Price line is not replaced by the pasted-copy rewriter', () => {
  const existing = {
    title: '3-bedroom apartment for rent in Muyenga, USD 700 a month, covered balcony',
    description: TEMPLATE,
    area: 'Muyenga',
    extra_fields: { source_caption: 'Muyenga, Uganda - 3-bedroom apartment for rent in Muyenga, USD 700 a month, covered balcony' }
  };
  const typed = `Price: USD 700 a month\n${TEMPLATE}`;
  const patch = { title: existing.title, description: typed };
  assert.equal(staffTypedDescriptionChanged(existing, patch), true);
  assert.equal(staffTypedDescriptionChanged(existing, { description: TEMPLATE }), false);

  const rebuilt = cleanPastedListingCopy({ ...existing, description: typed }).description;
  const kept = nextStaffDescriptionAfterCleanup(existing, patch, rebuilt);
  assert.match(kept, /Price: USD 700 a month/);
  assert.equal(kept, typed);
});

test('adding a UGX Price line can look like pasted copy, but the typed text is still kept', () => {
  const existing = { title: 'Apartment for rent in Bunga', description: TEMPLATE };
  const typed = `Price: UGX 2,000,000 a month\n${TEMPLATE}`;
  assert.equal(looksLikePastedWhatsAppCopy(typed), true);
  const rebuilt = cleanPastedListingCopy({ ...existing, description: typed }).description;
  const kept = nextStaffDescriptionAfterCleanup(existing, { description: typed }, rebuilt);
  assert.match(kept, /Price: UGX 2,000,000 a month/);
});

test('staff copy cleanup on save uses the preserve helper', () => {
  assert.match(staff, /nextStaffDescriptionAfterCleanup\(existing, patch, cleaned\.description\)/);
});

test('Keep pending cannot take a live or rejected listing back to pending', () => {
  const live = keepPendingBlockedReason('approved');
  assert.equal(live.blocked, true);
  assert.equal(live.httpStatus, 409);
  assert.equal(live.code, 'use_unpublish_for_live_listing');
  assert.equal(keepPendingBlockedReason('pending').blocked, false);
  assert.equal(keepPendingBlockedReason('rejected').blocked, true);
  assert.equal(keepPendingBlockedReason('rejected').code, 'rejected_not_kept_pending');
  // Since 29 Dec 2026 a turned-down listing goes back to review with what has
  // changed typed in the reason box, and only then (listing-video-mute-1229).
  assert.match(properties, /keepPendingBlockedReason\(current\.status, \{ typedReason: moderationReason \}\)/);
  assert.match(app, /staffListingIsLive\(preview\.status\) \? "" : `<button type="button" onclick="staffModerateListing\(\$\{propertyIdArg\(preview\.id\)\}, 'pending'\)/);
  assert.match(app, /keepPending && staffListingIsLive\(adminActiveReview\?\.status/);
});

test('the found-online auto-fill can page past 200 rows', () => {
  const start = app.indexOf('async function staffFillFoundOnlineQueue');
  const end = app.indexOf('function staffFoundOnlineSettleCount', start);
  const fill = app.slice(start, end);
  assert.match(fill, /guard < 40/);
  assert.doesNotMatch(fill, /guard < 4;/);
  assert.match(staff, /queued_found_online_meta: staffFoundOnlinePanelMeta\(foundOnlineRows, foundOnlineCount\?\.total, panelLimit\)/);
  assert.doesNotMatch(staff, /staffFoundOnlinePanelMeta\(foundOnlineRows, STAFF_DASHBOARD_PANEL_SCAN_LIMIT/);
});

test('Preview & edit collects the short description from a remembered draft', () => {
  assert.match(app, /let staffPreviewDescriptionDraft = null/);
  assert.match(app, /function staffPreviewRememberDescription/);
  const collectStart = app.indexOf('function collectAdminReviewListingPatch');
  const collect = app.slice(collectStart, collectStart + 2500);
  assert.match(collect, /staffPreviewDescriptionDraft/);
});
