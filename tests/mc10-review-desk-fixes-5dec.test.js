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
  ['Kyamujumbi', 'Mukono', 'Kasawo', 'mukono:kyamujumbi']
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
