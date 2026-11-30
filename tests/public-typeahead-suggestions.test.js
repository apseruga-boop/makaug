'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const {
  canonicalLocationSuggestions,
} = require('../utils/ugandaLocationRegistry');
const {
  simplifyPublicTypeaheadSuggestions,
} = require('../utils/publicLocationTypeahead');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function baseName(item) {
  return String(item.display_label || item.location || item.name || '')
    .replace(/\s*\(.*\)$/, '')
    .trim()
    .toLowerCase();
}


function kololoPool(counts) {
  return canonicalLocationSuggestions('Kolo', counts, 40);
}

test('Kololo namesakes collapse to the Kampala place that has listings', () => {
  const counts = new Map([
    ['kampala:kololo', 63],
    ['amuru:kololo', 0],
    ['bugiri:kololo', 0],
    ['mpigi:kololo', 0],
    ['napak:kololo', 0],
    ['serere:kololo', 0],
  ]);
  const raw = kololoPool(counts);
  assert.ok(raw.length >= 6, `expected several Kololo rows, got ${raw.length}`);
  const suggestions = simplifyPublicTypeaheadSuggestions(raw, 8);
  const kololo = suggestions.filter((item) => baseName(item) === 'kololo');
  assert.equal(kololo.length, 1);
  assert.equal(kololo[0].canonical_key, 'kampala:kololo');
  assert.equal(kololo[0].display_label, 'Kololo');
  assert.equal(kololo[0].listing_count, 63);
  assert.equal(suggestions[0].canonical_key, 'kampala:kololo');
  assert.ok(!suggestions.some((item) => /Kololo I/i.test(item.location || item.name || item.display_label || '')));
  assert.ok(!suggestions.some((item) => ['Amuru', 'Bugiri', 'Mpigi', 'Napak', 'Serere'].includes(item.district) && baseName(item) === 'kololo'));
  assert.equal(suggestions.length, 1, 'empty also-rans should not pad the list');
});

test('the same name in two districts stays listed when both have properties, with the district in the label', () => {
  const suggestions = simplifyPublicTypeaheadSuggestions([
    { canonical_key: 'kampala:bunga', location: 'Bunga', district: 'Kampala', listing_count: 74, match: 'exact_alias' },
    { canonical_key: 'nwoya:bunga', location: 'Bunga', district: 'Nwoya', listing_count: 12, match: 'alternative_exact_alias' },
  ], 8);
  assert.equal(suggestions.length, 2);
  assert.deepEqual(
    suggestions.map((item) => item.display_label),
    ['Bunga (Kampala)', 'Bunga (Nwoya)']
  );
});

test('when no namesake has listings, each place stays once and is labelled with its district', () => {
  const suggestions = simplifyPublicTypeaheadSuggestions([
    { canonical_key: 'amuru:kololo', location: 'Kololo', district: 'Amuru', listing_count: 0 },
    { canonical_key: 'bugiri:kololo', location: 'Kololo', district: 'Bugiri', listing_count: 0 },
    { canonical_key: 'kampala:kololo i', location: 'Kololo I', district: 'Kampala', listing_count: 0 },
    { canonical_key: 'kampala:kololo', location: 'Kololo', district: 'Kampala', listing_count: 0 },
  ], 8);
  const labels = suggestions.map((item) => item.display_label).sort();
  assert.deepEqual(labels, ['Kololo (Amuru)', 'Kololo (Bugiri)', 'Kololo (Kampala)']);
});

test('a unique place with no listings is kept so the list can say there are none yet', () => {
  const suggestions = simplifyPublicTypeaheadSuggestions([
    { canonical_key: 'ngora:koloin', location: 'Koloin', district: 'Ngora', listing_count: 0, match: 'prefix' },
  ], 8);
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].display_label, 'Koloin');
  assert.equal(suggestions[0].listing_count, 0);
});

test('homepage and section typeaheads use a simple place · count line', () => {
  const app = read('assets/makaug-app.js');
  const render = app.slice(app.indexOf('function typeaheadListingCountLabel('), app.indexOf('function handleTypeaheadKeydown('));
  assert.match(render, /no listings yet/);
  assert.match(render, /translateListingLabel\("properties"\)/);
  assert.match(render, /translateListingLabel\("property"\)/);
  assert.doesNotMatch(render, /none here yet, nearby shown/);
  assert.doesNotMatch(render, /Did you mean/);
  assert.doesNotMatch(render, /\$\{Number\(m\.listing_count\)\} live/);

  const hero = app.slice(app.indexOf('function heroCanonicalSuggestionItems('), app.indexOf('async function fetchHeroCanonicalLocationSuggestions('));
  assert.doesNotMatch(hero, /Did you mean/);
  assert.doesNotMatch(hero, /Choose district/);
  assert.match(hero, /item\.label \|\| item\.name/);

  const section = app.slice(app.indexOf('function renderCanonicalLocationSuggestions('), app.indexOf('async function fetchCanonicalLocationSuggestions('));
  assert.match(section, /publicLocationSuggestionLine\(item\)/);
  assert.doesNotMatch(section, /Did you mean\?/);
  assert.doesNotMatch(section, /0 live/);
});

test('suggestion rows wrap and stay tappable on a narrow screen', () => {
  function block(source, selector) {
    const start = source.indexOf(`${selector} {`);
    assert.ok(start >= 0, `missing ${selector}`);
    const end = source.indexOf('}', start);
    return source.slice(start, end + 1);
  }
  const css = read('index.html');
  const shared = read('packages/shared-country-core/assets/homepage.css');
  for (const source of [css, shared]) {
    const item = block(source, '.rm-sugg-item');
    const main = block(source, '.rm-sugg-main');
    const meta = block(source, '.rm-sugg-meta');
    assert.match(item, /min-height: 44px;/);
    assert.match(item, /text-align: start;/);
    assert.match(main, /overflow-wrap: anywhere;/);
    assert.match(meta, /white-space: normal;/);
    assert.doesNotMatch(meta, /nowrap/);
  }
});

test('new typeahead wording is translated in every site language', () => {
  const langs = ['lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar'];
  for (const lang of langs) {
    const pack = JSON.parse(read(`assets/i18n/site-${lang}.json`));
    assert.ok(pack.phrases['no listings yet'], `${lang} needs "no listings yet"`);
    assert.ok(pack.phrases.properties, `${lang} needs "properties"`);
    assert.ok(pack.phrases.property || pack.phrases.Property, `${lang} needs "property"`);
    assert.notEqual(pack.phrases['no listings yet'], 'no listings yet', `${lang} must translate "no listings yet"`);
  }
});
