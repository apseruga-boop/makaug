'use strict';

// 1 Dec 2026: Fisher held MK-…345FEA because Kalagala was missing under Mukono,
// the Found online search box kept its filter after Ctrl+Shift+R, and the
// caption facts panel said "rent" on two sales and "District: Masaka" on a
// Mukono advert.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { normalizeFoundOnlineSourcePost } = require('../services/socialSearchSourcedListingsService');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'assets', 'makaug-app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function grab(source, name, next) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  let end = source.indexOf(`function ${next}(`, start + 10);
  assert.ok(end > start, `${next} follows ${name}`);
  if (source.slice(end - 'async '.length, end) === 'async ') end -= 'async '.length;
  return source.slice(start, end);
}

const PLACES = {
  'kalagala|mukono': { district: 'Mukono', city: 'Mukono', neighborhood: 'Kalagala' },
  'kalagala|masaka': { district: 'Masaka', city: 'Nyendo-Mukungwe', neighborhood: 'Kalagala' },
  'kalagala|': { district: 'Masaka', city: 'Nyendo-Mukungwe', neighborhood: 'Kalagala' },
  'namungoona|kampala': { district: 'Kampala', city: 'Rubaga', neighborhood: 'Namungoona' },
  'namungoona|': { district: 'Kampala', city: 'Rubaga', neighborhood: 'Namungoona' },
  'kyanja|kampala': { district: 'Kampala', city: 'Nakawa', neighborhood: 'Kyanja' },
  'kyanja|': { district: 'Kampala', city: 'Nakawa', neighborhood: 'Kyanja' }
};

function sandboxForFacts() {
  const context = {
    DISTRICTS: ['Buikwe', 'Kampala', 'Masaka', 'Mukono', 'Wakiso'],
    console
  };
  vm.createContext(context);
  context.normalizeType = function normalizeType(value) {
    return String(value || '').toLowerCase() || null;
  };
  context.adminReviewPlotSaleBeatsStudent = function adminReviewPlotSaleBeatsStudent(text) {
    const raw = String(text || '');
    return /\b(?:plots?|acres?|decimals?)\s+for\s+sale\b|\bland\s+(?:for|on)\s+sale\b|\b\d+\s*[x×]\s*\d+\s*fts?\b/i.test(raw);
  };
  context.findLpCanonicalAreaOption = function findLpCanonicalAreaOption(value, district) {
    const needle = String(value || '').trim().toLowerCase();
    const key = `${needle}|${String(district || '').trim().toLowerCase()}`;
    return PLACES[key] || null;
  };
  context.adminReviewOriginalSourceText = function adminReviewOriginalSourceText(review) {
    const extra = review && review.extra_fields && typeof review.extra_fields === 'object' ? review.extra_fields : {};
    return [extra.source_title, extra.source_caption, extra.source_text, extra.caption].filter(Boolean).join(' ');
  };
  context.adminReviewSourcePlaceTokens = function adminReviewSourcePlaceTokens(text) {
    const out = [];
    const seen = new Set();
    for (const word of String(text || '').match(/[A-Za-z][A-Za-z'’-]{3,}/g) || []) {
      const key = word.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(word);
    }
    return out.slice(0, 8);
  };
  context.adminReviewPlaceEqualsDistrict = function adminReviewPlaceEqualsDistrict(place, district) {
    return String(place || '').trim().toLowerCase() === String(district || '').trim().toLowerCase() && Boolean(place);
  };
  const priceStart = app.indexOf('function adminReviewPriceTextForParsing');
  const moneyStart = app.indexOf('function adminReviewMoneyFromText');
  const typeStart = app.indexOf('function adminReviewListingTypeFromText');
  const typeEnd = app.indexOf('function adminReviewBuildConciseDescription', typeStart);
  const mentionStart = app.indexOf('function adminReviewMentionedDistricts');
  const detectedEnd = app.indexOf('function adminReviewPropertyTypeFromText', mentionStart);
  vm.runInContext(
    [
      app.slice(priceStart, moneyStart),
      grab(app, 'adminReviewMoneyFromText', 'listingPriceIsPlausible'),
      app.slice(typeStart, typeEnd),
      app.slice(mentionStart, detectedEnd)
    ].join('\n'),
    context
  );
  return context;
}

test('the Found online search box clears on load so a restored filter cannot linger', () => {
  assert.match(html, /id="staff-found-online-search"/);
  assert.match(html, /autocomplete="off"/);
  assert.match(app, /function staffResetFoundOnlineSearchOnLoad/);
  assert.match(app, /function staffBindFoundOnlineSearchLoadReset/);
  assert.match(app, /addEventListener\("pageshow", staffResetFoundOnlineSearchOnLoad\)/);
  assert.match(app, /staffBindFoundOnlineSearchLoadReset\(\)/);
  const reset = grab(app, 'staffResetFoundOnlineSearchOnLoad', 'renderStaffSourceIntake');
  assert.match(reset, /staff-found-online-search/);
  assert.match(reset, /input\.value = ""/);
  assert.match(reset, /staffSearchFoundOnlineQueue\(""\)/);
  assert.match(reset, /addEventListener\("pageshow", staffResetFoundOnlineSearchOnLoad\)/);
});

test('caption facts prefer a sale asking price over rental or monthly income wording', () => {
  const box = sandboxForFacts();
  const namungoona = '10 rental units (fully occupied) for sale in Namungoona, Kampala; monthly income about UGX 3.5M. The guide price shown in the source is USh 280,000,000. 10 Rental Units Fully Occupied for sale in Namugona Kampala asking 280Million Making 3.5million Monthly income';
  const kyanja = 'APARTMENT BLOCK FOR SALE IN KYANJA ASKING PRICE 2.4 BN MONTHLY INCOME 24M ON 25 DECIMALS';
  assert.equal(box.adminReviewListingTypeFromText(namungoona, { price: 280000000 }, {}), 'sale');
  assert.equal(box.adminReviewListingTypeFromText(kyanja, { price: 2400000000 }, {}), 'sale');
  assert.equal(box.adminReviewMoneyFromText(namungoona), 280000000);
  assert.equal(box.adminReviewMoneyFromText(kyanja), 2400000000);
  assert.equal(
    box.adminReviewListingTypeFromText('Nice 2 bedroom apartment for rent in Ntinda 1.5m per month', { price: 1500000 }, {}),
    'rent'
  );
});

test('caption facts prefer a named district, so Kalagala, Mukono is not Masaka', () => {
  const box = sandboxForFacts();
  assert.deepEqual(Array.from(box.adminReviewMentionedDistricts('Location: Kalagala, Mukono District')), ['Mukono']);
  const found = box.adminReviewDetectedLocation('', {
    extra_fields: {
      source_title: 'Kalagala Estate Plots for Sale | 50ft x 100ft | UGX 30M',
      source_caption: 'Looking for land in KALAGALA? Location: Kalagala, Mukono District. Plot size: 11.5 decimal (50ft x 100ft). Price: UGX 30,000,000 per plot.'
    }
  });
  assert.equal(found.area, 'Kalagala');
  assert.equal(found.district, 'Mukono');
});

test('a source-row Kasangati location does not beat Kalagala, Mukono District in the advert', () => {
  const post = normalizeFoundOnlineSourcePost({
    title: 'Kalagala Estate Plots for Sale | 50ft x 100ft | UGX 30M',
    source_title: 'Kalagala Estate Plots for Sale | 50ft x 100ft | UGX 30M',
    caption: 'Looking for land in KALAGALA? Location: Kalagala, Mukono District. Plot size: 11.5 decimal (50ft x 100ft). Price: UGX 30,000,000 per plot. Tenure: Mailo land. 1 Km from Tarmac road.',
    description: 'Looking for land in KALAGALA? Location: Kalagala, Mukono District. Plot size: 11.5 decimal (50ft x 100ft). Price: UGX 30,000,000 per plot.',
    location: 'Kasangati',
    platform: 'youtube',
    country: 'Uganda'
  });
  assert.equal(post.area, 'Kalagala');
  assert.equal(post.district, 'Mukono');
  assert.notEqual(String(post.district || ''), 'Wakiso');
  assert.notEqual(String(post.area || ''), 'Kasangati');
  if (post.lat != null) {
    assert.ok(Math.abs(Number(post.lat) - 0.434) > 0.01 || Math.abs(Number(post.lng) - 32.61) > 0.01,
      'pin should not be Kasangati');
    assert.ok(Math.abs(Number(post.lat) - 0.4675) < 0.01);
    assert.ok(Math.abs(Number(post.lng) - 32.7030) < 0.01);
  }
});
