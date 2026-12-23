'use strict';
// 23 Dec 2026 staff dashboard moderation problems reported while moderating Found online.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'assets', 'makaug-app.js'), 'utf8');
const { isStaffSharedKingTool } = require('../utils/staffSharedKingTools');

function slice(startMarker, endMarker) {
  const start = app.indexOf(startMarker);
  assert.ok(start >= 0, `missing ${startMarker}`);
  const end = app.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing ${endMarker}`);
  return app.slice(start, end);
}

test('a save that answers after another listing was opened does not take over the editor', () => {
  const save = slice('async function saveStaffListingPreview(', 'function staffShowSavedReviewNote(');
  assert.match(save, /const saveSeq = staffPreviewOpenSeq;/);
  const guard = save.indexOf('saveSeq !== staffPreviewOpenSeq');
  const assign = save.indexOf('adminActiveReview = {');
  assert.ok(guard > 0 && assign > guard, 'the stale-save guard runs before adminActiveReview is replaced');
  assert.match(save, /openNow && openNow !== targetId/);
});

test('extracted source details and short description only use the listing that is open', () => {
  const extracted = slice('async function adminApplyExtractedReviewFacts(', 'const priceProposal');
  assert.match(extracted, /staffOpenPreviewListingMismatch\(\)/);
  assert.match(extracted, /extractedForId/);
  const concise = slice('function adminUseConciseReviewDescription(', 'adminSetReviewEditValue');
  assert.match(concise, /staffOpenPreviewListingMismatch\(\)/);
});

test('found-online search results show the decision straight away', () => {
  const remove = slice('function staffOptimisticallyRemoveFoundOnline(', 'function staffOptimisticallyApplyDecision(');
  assert.match(remove, /staffFoundOnlineState\.search/);
  assert.match(remove, /status: nextStatus/);
  const apply = slice('function staffOptimisticallyApplyDecision(', 'let staffReviewQueueSearchTimer');
  assert.match(apply, /staffFoundOnlineDecidedStatus\.set\(id, status\)/);
  const restore = slice('function staffRestoreDecisionQueueSnapshot(', 'const staffFoundOnlineDecidedStatus');
  assert.match(restore, /searchRows/);
});

test('Notification Blackboard can be read by staff, but saving stays King-only', () => {
  assert.equal(isStaffSharedKingTool('/desk/blackboard', 'GET'), true);
  assert.equal(isStaffSharedKingTool('/desk/blackboard/agents/00000000-0000-4000-8000-000000000000', 'PATCH'), false);
  assert.equal(isStaffSharedKingTool('/desk/blackboard', 'PATCH'), false);
});

test('picking a canonical place moves the pin to that place or keeps it, never blanks it', () => {
  const helpers = slice('function adminReviewShouldReplaceStalePin', 'function applyAdminReviewCanonicalLocation');
  const context = {
    document: {
      values: { 'admin-review-latitude-edit': '0.364000', 'admin-review-longitude-edit': '32.520000' },
      getElementById(id) { return { get value() { return context.document.values[id]; } }; }
    },
    adminSetReviewEditValue(id, value) { context.document.values[id] = value; }
  };
  vm.createContext(context);
  vm.runInContext(`
    function adminReviewHasUsableCoordinates(lat, lng) {
      return String(lat ?? "").trim() !== "" && String(lng ?? "").trim() !== "" && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
    }
    function adminReviewNormalizeCoordinateInputs(latitude, longitude) {
      return { latitude: Number(latitude).toFixed(6), longitude: Number(longitude).toFixed(6), exact: true };
    }
    function haversineKm(lat1, lng1, lat2, lng2) {
      const toRad = (deg) => deg * Math.PI / 180;
      const dLat = toRad(lat2 - lat1);
      const dLng = toRad(lng2 - lng1);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
      return 2 * 6371 * Math.asin(Math.sqrt(a));
    }
    ${helpers}
    this.discard = adminReviewDiscardStalePinForCanonicalLocation;
  `, context);
  // A far place with its own point: the pin moves to that place.
  context.discard({ latitude: 0.051, longitude: 32.463 });
  assert.equal(context.document.values['admin-review-latitude-edit'], '0.051000');
  assert.equal(context.document.values['admin-review-longitude-edit'], '32.463000');
  // A place with no stored point (Naluvule): the pin stays.
  context.document.values['admin-review-latitude-edit'] = '0.364000';
  context.document.values['admin-review-longitude-edit'] = '32.520000';
  context.discard({ latitude: null, longitude: null }, true);
  assert.equal(context.document.values['admin-review-latitude-edit'], '0.364000');
  assert.equal(context.document.values['admin-review-longitude-edit'], '32.520000');
});

test('a refused area save shows the reason beside the area and the location still saved', () => {
  const show = slice('function staffShowPreviewSaveError(', 'function openStaffOwnerStatusWhatsApp(');
  assert.match(show, /#admin-review-area-edit/);
  assert.match(show, /staffShowStoredLocationAfterRefusedSave/);
  assert.match(show, /staffPreviewLocationErrorText/);
});

test('TikTok page videos offer the frame saved at import', () => {
  const reason = slice('function staffCoverDisableReason(', 'function staffSyncCoverFrameNote(');
  assert.match(reason, /staffCoverHarvestFrameUrl\(\)/);
  const make = slice('async function staffMakeVideoCover(', 'async function staffDedupeVideoStills(');
  assert.match(make, /data-staff-cover-frame-choices/);
});

test('a canonical location approval block is explained in plain words', () => {
  const banner = slice('function showApprovalBlockerBanner(', 'async function approvePendingAgentOverride(');
  assert.match(banner, /canonicalLocationBlocked/);
  assert.match(banner, /Not approved: the location is not confirmed\./);
});

test('new staff wording is translated in all 8 non-English site languages', () => {
  const phrases = [
    'Saved. Another listing is open now, so this editor was left as it is.',
    'These details belong to another listing. Close this review and open the listing again.',
    'Not approved: the location is not confirmed. Choose the district, town and area from the location lists (use Find if the area is not listed), check the map pin, save, then approve again.',
    'This video is a TikTok or Facebook page. Show frame choices offers the frame saved when the post was imported.'
  ];
  for (const lang of ['lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
    const pack = JSON.parse(fs.readFileSync(path.join(root, 'assets', 'i18n', `site-${lang}.json`), 'utf8'));
    for (const phrase of phrases) assert.ok(pack.phrases[phrase], `${lang} missing: ${phrase}`);
    assert.ok(pack.patterns.some((entry) => entry[0].startsWith('Still saved:')), `${lang} missing stored-location pattern`);
  }
});
