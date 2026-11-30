'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const {
  canonicalLocationByKey,
  inAreaKeysForSelectedLocations,
} = require('../utils/ugandaLocationRegistry');
const {
  isDefaultNewestLocationSort,
  shouldRankInAreaFirst,
  nearbyDistanceBand,
  publicInAreaFirstOrderSql,
} = require('../utils/publicInAreaFirstRank');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('in-area keys include numbered wards for any selected place, and combine for several places', () => {
  const kololo = inAreaKeysForSelectedLocations([canonicalLocationByKey('kampala:kololo')]);
  assert.deepEqual(kololo.keys.sort(), [
    'kampala:kololo',
    'kampala:kololo i',
    'kampala:kololo ii',
    'kampala:kololo iii',
    'kampala:kololo iv'
  ].sort());
  const ntinda = inAreaKeysForSelectedLocations([canonicalLocationByKey('kampala:ntinda')]);
  assert.ok(ntinda.keys.includes('kampala:ntinda'));
  assert.ok(!ntinda.keys.includes('kampala:kololo'));
  const both = inAreaKeysForSelectedLocations([
    canonicalLocationByKey('kampala:kololo'),
    canonicalLocationByKey('kampala:ntinda')
  ]);
  assert.ok(both.keys.includes('kampala:kololo'));
  assert.ok(both.keys.includes('kampala:ntinda'));
  assert.ok(both.keys.includes('kampala:kololo i'));
  const kira = inAreaKeysForSelectedLocations([canonicalLocationByKey('wakiso:kira')]);
  assert.ok(kira.keys.includes('wakiso:kira'));
  const kampala = inAreaKeysForSelectedLocations([canonicalLocationByKey('kampala:kampala')]);
  assert.ok(kampala.prefixes.some((prefix) => prefix.startsWith('kampala:')));
});

test('default newest/recommended sorts put in-area first when nearby is on; other sorts do not', () => {
  assert.equal(isDefaultNewestLocationSort('newest'), true);
  assert.equal(isDefaultNewestLocationSort('recommended'), true);
  assert.equal(isDefaultNewestLocationSort(''), true);
  assert.equal(isDefaultNewestLocationSort('price_asc'), false);
  assert.equal(isDefaultNewestLocationSort('oldest'), false);
  assert.equal(shouldRankInAreaFirst({
    nearbyKm: 3, selectedCount: 1, sortBy: 'newest', hasRadiusSearch: false
  }), true);
  assert.equal(shouldRankInAreaFirst({
    nearbyKm: 3, selectedCount: 2, sortBy: '', hasRadiusSearch: false
  }), true);
  assert.equal(shouldRankInAreaFirst({
    nearbyKm: 3, selectedCount: 1, sortBy: 'price_desc', hasRadiusSearch: false
  }), false);
  assert.equal(shouldRankInAreaFirst({
    nearbyKm: 0, selectedCount: 1, sortBy: 'newest', hasRadiusSearch: false
  }), false);
  assert.equal(shouldRankInAreaFirst({
    nearbyKm: 3, selectedCount: 1, sortBy: 'newest', hasRadiusSearch: true
  }), false);
});

test('nearby listings are grouped into kilometre bands, closer first', () => {
  assert.equal(nearbyDistanceBand(0.11), 1);
  assert.equal(nearbyDistanceBand(0.99), 1);
  assert.equal(nearbyDistanceBand(1), 2);
  assert.equal(nearbyDistanceBand(1.74), 2);
  assert.equal(nearbyDistanceBand(2.78), 3);
});

test('the public list order SQL ranks in-area ahead of nearby, then band, then newest', () => {
  const values = [];
  const sql = publicInAreaFirstOrderSql({
    alias: 'p',
    values,
    inArea: { keys: ['kampala:kololo', 'kampala:kololo i'], prefixes: [] },
    nearbyLocations: [
      { key: 'kampala:bukoto', distance_km: 2.59 },
      { key: 'kampala:ntinda', distance_km: 0.11 }
    ],
    soldLastSql: 'sold_last',
    newestSql: 'p.created_at DESC, p.id DESC'
  });
  assert.match(sql, /sold_last, \(CASE WHEN .* THEN 0 ELSE 1 END\) ASC, \(CASE WHEN .* ELSE 8 END\) ASC, p\.created_at DESC/);
  assert.match(sql, /THEN 1 /);
  assert.match(sql, /THEN 3 /);
  assert.ok(values[0].includes('kampala:kololo'));
  assert.equal(values.includes('kampala:ntinda'), true);
  assert.equal(values.includes('kampala:bukoto'), true);
  const route = read('routes/properties.js');
  assert.match(route, /shouldRankInAreaFirst/);
  assert.match(route, /publicInAreaFirstOrderSql/);
  assert.match(route, /in_area_first: true/);
});

test('Kololo I listings are treated as in-area when Kololo is selected', () => {
  const keys = inAreaKeysForSelectedLocations([canonicalLocationByKey('kampala:kololo')]).keys;
  assert.ok(keys.includes('kampala:kololo i'));
  const match = read('routes/properties.js');
  const inAreaCheck = match.indexOf("inAreaKeys.has(canonical.key)");
  const nearbyCheck = match.indexOf('if (nearbyByKey.has(canonical.key))');
  assert.ok(inAreaCheck > 0);
  assert.ok(nearbyCheck > inAreaCheck, 'in-area keys must be marked exact before nearby matching');
  assert.match(match, /inAreaPrefixes\.some\(\(prefix\) => String\(canonical\.key \|\| ''\)\.startsWith\(prefix\)\)/);
});

test('result lists insert a translated nearby divider between in-area and nearby cards', () => {
  const app = read('assets/makaug-app.js');
  assert.match(app, /function nearbyResultsDividerHtml/);
  assert.match(app, /More within \{km\} km of \{place\}/);
  assert.match(app, /col-span-full nearby-results-divider/);
  assert.match(app, /publicCategoryCardsHtml/);
  const css = read('index.html');
  assert.match(css, /\.nearby-results-divider \{/);
  assert.match(css, /text-align: start;/);
  const langs = ['lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar'];
  for (const lang of langs) {
    const pack = JSON.parse(read(`assets/i18n/site-${lang}.json`));
    const value = pack.phrases['More within {km} km of {place}'];
    assert.ok(value, `${lang} is missing the nearby divider phrase`);
    assert.match(value, /\{km\}/);
    assert.match(value, /\{place\}/);
    assert.notEqual(value, 'More within {km} km of {place}');
  }
});

test('order SQL never uses a bare number, even when there are no nearby places', () => {
  const values = [];
  const sql = publicInAreaFirstOrderSql({
    alias: 'p',
    values,
    inArea: { keys: ['ngora:koloin'], prefixes: [] },
    nearbyLocations: [],
    soldLastSql: 'sold_last',
    newestSql: 'p.created_at DESC, p.id DESC'
  });
  assert.doesNotMatch(sql, /(?:^|,)\s*\d+\s+ASC/);
  assert.match(sql, /CAST\(8 AS INTEGER\)/);
  const emptyArea = publicInAreaFirstOrderSql({
    alias: 'p',
    values: [],
    inArea: { keys: [], prefixes: [] },
    nearbyLocations: [],
    soldLastSql: 'sold_last',
    newestSql: 'p.created_at DESC, p.id DESC'
  });
  assert.doesNotMatch(emptyArea, /(?:^|,)\s*\d+\s+ASC/);
  assert.match(emptyArea, /CAST\(1 AS INTEGER\)/);
});
