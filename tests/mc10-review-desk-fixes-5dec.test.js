'use strict';

// 5 Dec 2026 (MC-10): Fisher's 2 Dec bundle. Missing places, commercial
// lettings stored as sales, the Agent properties badge, the YouTube bot-check
// fallback, and live listings saved without a canonical place.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const { resolveCanonicalUgandaLocation } = require('../utils/ugandaLocationRegistry');
const { getDistrictLocationTree, normalizeReviewLocationHierarchy } = require('../utils/ugandaLocationHierarchy');
const { deriveListingClassification, listingDataIntegrityReport } = require('../utils/listingDataIntegrity');
const { factualListingTitle } = require('../services/publicListingCopy');
const { normalizeCommercialTransactionType } = require('../utils/commercialClassification');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const PLACES = [
  ['Karungi', 'Nakasongola', 'Nakasongola', 'nakasongola:karungi'],
  ['Bulaamu', 'Mityana', 'Mityana', 'mityana:bulaamu'],
  ['Kyesiga', 'Hoima', 'Hoima Town', 'hoima:kyesiga'],
  ['Butiki', 'Jinja', 'Jinja Town', 'jinja:butiki'],
  ['Luunga', 'Wakiso', 'Entebbe', 'wakiso:luunga'],
  ['Kitwe', 'Mukono', 'Kasawo', 'mukono:kitwe'],
  ['Lusanje', 'Mukono', 'Kasawo', 'mukono:lusanje'],
  ['Kyamujumbi', 'Mukono', 'Kasawo', 'mukono:kyamujumbi'],
  ['Nakirebe', 'Mpigi', 'Mpigi Town', 'mpigi:nakirebe']
];

test('each place Fisher held is pickable under its town and clears the canonical check', () => {
  for (const [name, district, town, key] of PLACES) {
    const resolved = resolveCanonicalUgandaLocation(name, district);
    assert.equal(resolved.status, 'matched', name);
    assert.equal(resolved.match.key, key, name);
    const node = getDistrictLocationTree(district).find((item) => item.city === town);
    assert.ok(node, `${town} should be a town in ${district}`);
    assert.ok(node.neighborhoods.some((item) => item.name === name), `${name} should be under ${district} / ${town}`);
    const hierarchy = normalizeReviewLocationHierarchy({ area: name, district, neighborhood: name });
    assert.deepEqual(hierarchy.errors, [], name);
    assert.equal(hierarchy.canonical.key, key, name);
    assert.ok(Number.isFinite(hierarchy.canonical.lat) && Number.isFinite(hierarchy.canonical.lng), `${name} has a pin`);
  }
});

test('Namalili is a spelling of Namaliri under Kasawo, not a second place', () => {
  for (const spelling of ['Namalili', 'Namaliri', 'Mukono Namalili']) {
    const resolved = resolveCanonicalUgandaLocation(spelling, 'Mukono');
    assert.equal(resolved.status, 'matched', spelling);
    assert.equal(resolved.match.key, 'mukono:namaliri', spelling);
    assert.equal(resolved.match.town, 'Kasawo');
  }
  const mukonoNames = getDistrictLocationTree('Mukono').flatMap((node) => node.neighborhoods.map((item) => item.name));
  assert.equal(mukonoNames.filter((name) => /^Namal/i.test(name)).length, 1, 'one Namaliri row');
});

test('Jeza on Mityana Road resolves to the one official place, Jjeza (Muduma, Mpigi)', () => {
  for (const spelling of ['Jeza', 'Jjeza', 'Jeza Mityana Road']) {
    const resolved = resolveCanonicalUgandaLocation(spelling, 'Mpigi');
    assert.equal(resolved.match.key, 'mpigi:jjeza', spelling);
  }
  const mpigiNames = getDistrictLocationTree('Mpigi').flatMap((node) => node.neighborhoods.map((item) => item.name));
  assert.equal(mpigiNames.filter((name) => /^Jj?eza$/i.test(name)).length, 1, 'one Jjeza row');
});

test('Kampala CBD is the existing Kampala Central, not a new place', () => {
  for (const spelling of ['Kampala CBD', 'CBD', 'Kampala Central']) {
    const resolved = resolveCanonicalUgandaLocation(spelling, 'Kampala');
    assert.equal(resolved.match.key, 'kampala:kampala central', spelling);
  }
});

test('a commercial advert with no known intent is never written up as for sale', () => {
  assert.equal(factualListingTitle({ listing_type: 'commercial', area: 'Kampala', district: 'Kampala' }), 'Commercial property in Kampala');
  assert.equal(factualListingTitle({ listing_type: 'commercial', price_period: 'month', area: 'Bulindo', district: 'Wakiso' }), 'Commercial property for rent in Bulindo');
  assert.equal(factualListingTitle({ listing_type: 'commercial', transaction_type: 'sale', area: 'Kampala' }), 'Commercial property for sale in Kampala');
  assert.match(factualListingTitle({ listing_type: 'sale', area: 'Kira', district: 'Wakiso' }), /for sale in Kira/);
});

test('the old filler "Commercial property for sale in X" is not sale evidence for a letting', () => {
  const letting = {
    listing_type: 'commercial', property_type: 'office', transaction_type: 'rent', price: 1500000, price_period: 'month',
    title: 'Commercial space for rent in Bulindo, UGX 1.5M per month', district: 'Wakiso', area: 'Bulindo',
    description: 'Office for rent in Bulindo. Rent: UGX 1,500,000 per month.',
    extra_fields: {
      commercial_type: 'office',
      source_text: 'Commercial property for sale in Uganda Uganda - 0790 COMMERCIAL SPACE FOR RENT. Rent: UGX 1,500,000 per month.'
    }
  };
  const classification = deriveListingClassification(letting);
  assert.equal(classification.explicit_sale, false);
  assert.equal(classification.explicit_rent, true);
  const report = listingDataIntegrityReport(letting);
  assert.ok(!report.issue_codes.includes('transaction_conflicts_with_sale_evidence'), report.issue_codes.join(','));
  assert.ok(!report.issue_codes.includes('transaction_conflicts_with_rent_evidence'), report.issue_codes.join(','));
  // A real "for sale" advert is still sale evidence.
  const sale = deriveListingClassification({ ...letting, title: 'Office block for sale in Bulindo', description: 'Office block for sale.', price_period: 'once', extra_fields: {} });
  assert.equal(sale.explicit_sale, true);
  assert.equal(normalizeCommercialTransactionType('', { text: 'Office for rent in Bulindo' }), 'rent');
});

test('the Agent properties badge counts with the filter its page lists with', () => {
  const src = read('routes/staff.js');
  const block = src.slice(src.indexOf("router.get('/properties/review-counts'"), src.indexOf("router.get('/properties/review-queue'"));
  assert.match(block, /COUNT\(\*\) FILTER \(WHERE NOT \$\{foundOnlineReviewWhere\('p'\)\}\)::int AS agent/);
  assert.match(block, /agent: Number\(row\.agent \|\| 0\)/);
  assert.doesNotMatch(block, /total - foundOnline/);
  assert.match(src, /filters\.push\(`NOT \$\{foundOnlineReviewWhere\('p'\)\}`\)/);
});

test('a YouTube embed keeps working and always offers the still and the YouTube link', () => {
  const app = read('assets/makaug-app.js');
  assert.match(app, /socialVideoAddYoutubeFallback\(wrap, id, url\);/);
  assert.match(app, /i\.ytimg\.com\/vi\/\$\{encodeURIComponent\(id\)\}\/hqdefault\.jpg/);
  assert.match(app, /data-youtube-open-link="1"/);
  // The iframe is still created first; the bar is added after it, not instead of it.
  const youtube = app.slice(app.indexOf('if (kind === "youtube") {', app.indexOf('async function playSocialVideo')));
  assert.ok(youtube.indexOf('wrap.innerHTML = iframe(') < youtube.indexOf('socialVideoAddYoutubeFallback(wrap, id, url);'));
  for (const lang of ['lg', 'sm', 'sw', 'ac', 'ny', 'rn', 'am', 'ar']) {
    const line = app.split('\n').find((row) => row.startsWith(`  ${lang}: { "Open on YouTube"`));
    assert.ok(line && /"Video will not load\? Show the still"/.test(line), `${lang} has both new labels`);
  }
});

test('approving on a human location confirmation keeps the canonical place on the listing', () => {
  const src = read('routes/properties.js');
  assert.match(src, /canonical_location_id: humanConfirmedCanonicalLocation\.key,/);
  assert.match(src, /!currentExtraFields\.canonical_location_id\s*&& humanConfirmedCanonicalLocation\?\.key/);
});

test('migration 270 backs up, moves only what it found, and has a rollback', () => {
  const up = read('db/migrations/270_mc10_commercial_lettings_and_live_places.sql');
  const down = read('scripts/rollback-270-mc10-commercial-lettings-and-live-places.sql');
  for (const ref of ['0882BD', '11697F', '605F2F', '5F5549']) assert.match(up, new RegExp(`MK-20261201-${ref}`));
  for (const ref of ['1E4B6D', '03F558']) assert.match(up, new RegExp(`MK-20261203-${ref}`));
  assert.match(up, /CREATE TABLE IF NOT EXISTS migration_270_mc10_backup/);
  assert.match(up, /INSERT INTO migration_270_mc10_backup/);
  assert.match(up, /ON CONFLICT \(property_id\) DO NOTHING/);
  assert.doesNotMatch(up, /\bstatus\s*=/, 'status is never touched');
  assert.doesNotMatch(up, /DELETE\s+FROM/i);
  assert.match(down, /FROM migration_270_mc10_backup/);
  assert.match(down, /rolled_back_at/);
});


// ---- Batch 2 (5 Dec 2026, after #956) ----

test('Nakirebe resolves to Mpigi with the OpenStreetMap pin, and Maya is still Wakiso', () => {
  const nakirebe = resolveCanonicalUgandaLocation('Nakirebe', 'Mpigi');
  assert.equal(nakirebe.match.key, 'mpigi:nakirebe');
  assert.ok(Math.abs(nakirebe.match.lat - 0.256) < 0.01 && Math.abs(nakirebe.match.lng - 32.4117) < 0.01);
  assert.equal(resolveCanonicalUgandaLocation('Maya Nakirebe', 'Mpigi').match.key, 'mpigi:nakirebe');
  assert.equal(resolveCanonicalUgandaLocation('Maya', 'Wakiso').match.key, 'wakiso:maya');
});

test('saving a pending listing does not clear the public caches (approve timeout)', () => {
  const src = read('routes/staff.js');
  assert.match(src, /isPublicLivePropertyStatus\(saved\.property\?\.status\)/);
  assert.doesNotMatch(src, /if \(\(saved\.changed_fields \|\| \[\]\)\.length\) clearPublicListingCaches/);
});

test('the staff editor keeps the stored title when tidying would drop sale, rent or price wording', () => {
  const { staffEditorCopy } = require('../routes/staff')._test;
  const rent = {
    id: 'x', title: 'Kampala, Uganda - Affordable Office Space, Kampala. As low as $550 appx UGX 2.5M per Month in the CBD. For Inquiries and Inspections',
    listing_type: 'commercial', property_type: 'office', area: 'Kampala', district: 'Kampala', listed_via: 'found_online', source_platform: 'tiktok',
    extra_fields: { found_online: true, source_title: 'Kampala, Uganda - Affordable Office Space, Kampala. As low as $550 appx UGX 2.5M per Month in the CBD. For Inquiries and Inspections' }
  };
  assert.match(staffEditorCopy(rent, rent.extra_fields).title, /per Month/i);
  const plots = {
    id: 'y', title: 'Wakiso, Uganda - BRAND NEW ESTATE, LUUNGA - WAKISO. Plot size 50 x 100 ft plots for sale, private mailo land titles.',
    listing_type: 'land', property_type: 'Land', area: 'Wakiso', district: 'Wakiso', listed_via: 'found_online', source_platform: 'tiktok',
    extra_fields: { found_online: true, source_title: 'Wakiso, Uganda - BRAND NEW ESTATE, LUUNGA - WAKISO. Plot size 50 x 100 ft plots for sale, private mailo land titles.' }
  };
  assert.match(staffEditorCopy(plots, plots.extra_fields).title, /plots for sale/i);
});

test('the staff preview header is patched after a save and live listings get a View live link', () => {
  const src = read('assets/makaug-app.js');
  assert.match(src, /function staffPatchPreviewHeaderAfterSave/);
  assert.match(src, /staffPatchPreviewHeaderAfterSave\(saved\);/);
  assert.match(src, /data-staff-preview-title/);
  assert.match(src, /data-staff-view-live="1"[^`]*>[^`]*View live/);
  assert.match(src, /staffLiveListingViewLinkHtml\(preview\)/);
  assert.match(src, /staffLiveListingViewLinkHtml\(next\)/);
  assert.match(src, /Rejected by <span/);
});

test('/desk/home answers a login with no calling name instead of 400', async () => {
  const express = require('express');
  const { registerStaffDeskRoutes } = require('../routes/staffDesk');
  const router = express.Router();
  registerStaffDeskRoutes(router);
  const app = express();
  app.use((req, _res, next) => { req.adminAuth = { type: 'moderator' }; req.userAuth = { id: 'u1', first_name: 'Fisher', profile_data: {} }; next(); });
  app.use(router);
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/desk/home`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.data.no_calling_name, true);
    assert.equal(body.data.me.first_name, 'Fisher');
  } finally {
    server.close();
  }
});


test('Nakirebe sits under Mpigi Town and Nkozi in the staff dropdown tree', () => {
  const tree = getDistrictLocationTree('Mpigi');
  const under = (city) => (tree.find((item) => item.city === city)?.neighborhoods || []).some((item) => item.name === 'Nakirebe');
  assert.equal(under('Mpigi Town'), true);
  assert.equal(under('Nkozi'), true);
});

test('the preview header prefers the saved canonical place, not an old confirmed area', () => {
  const { staffPreviewDisplayLocation } = require('../routes/staff')._test;
  const row = {
    area: 'Nakirebe',
    district: 'Mpigi',
    extra_fields: {
      neighborhood: 'Nakirebe',
      city: 'Nkozi',
      canonical_location_id: 'mpigi:nakirebe',
      canonical_location_level: 'area',
      location_review_confirmed_area: 'Maya',
      location_review_confirmed_district: 'Wakiso',
      location_review_confirmed_canonical_location_id: 'wakiso:maya'
    }
  };
  assert.equal(staffPreviewDisplayLocation(row), 'Nakirebe, Mpigi');
});

test('a location save overwrites the approval-time confirmed place, and preview GET is not cached', () => {
  const src = read('routes/staff.js');
  const start = src.indexOf('Keep the approval-time confirmation in step');
  assert.ok(start > 0);
  assert.match(src.slice(start, start + 800), /location_review_confirmed_area = canonical\.name/);
  assert.match(src.slice(start, start + 800), /location_review_confirmed_district = canonical\.district/);
  const preview = src.indexOf("router.get('/properties/:id/preview'");
  assert.match(src.slice(preview, preview + 1200), /res\.set\('Cache-Control', 'no-store'\)/);
});

test('View live sits next to Open on its own page, and on found-online cards', () => {
  const src = read('assets/makaug-app.js');
  assert.match(src, /staffLiveListingViewLinkHtml\(preview, \{ header: true \}\)/);
  assert.match(src, /Open on its own page/);
  assert.match(src, /function staffPreviewPlaceLine/);
  assert.match(src, /staffPreviewPlaceLine\(preview\)/);
  assert.match(src, /staffPreviewPlaceLine\(saved\)/);
  assert.match(src, /function staffFoundOnlineCardHtml[\s\S]*data-staff-view-live="1"[\s\S]*View live/);
});
