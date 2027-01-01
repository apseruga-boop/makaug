'use strict';

/**
 * 1 Jan 2027: "tidy everything".
 *
 * About 230 live listings only said a district, or a village of the same name
 * somewhere else, and no search for their place found them. Sixty places were
 * missing from the list, so no reviewer could have put them right; a name that
 * is in several districts was given the wrong one though the advert says which;
 * King's Find offered the first place of a name; and the site counted 173
 * properties nobody can open.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const registry = require('../utils/ugandaLocationRegistry');
const { wordsFollowPlace } = require('../utils/wordsFollowPlace');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const bare = (name) => { const found = registry.resolveCanonicalUgandaLocation(name); return found.status === 'matched' ? found.match.key : found.status; };
const inDistrict = (name, district) => { const found = registry.resolveCanonicalUgandaLocation(name, district); return found.status === 'matched' ? found.match.key : found.status; };
const inWords = (text) => { const found = registry.resolveCanonicalUgandaLocationFromText(text); return found.match ? found.match.key : ''; };

test('places people write that the list did not have', () => {
  const places = {
    Wakiso: ['Bulondo', 'Namasanga', 'Mubango', 'Kikokiro', 'Kasaje', 'Buyera', 'Kakunyu', 'Nakuwadde', 'Namagoma', 'Namavundu', 'Sekiwunga', 'Katooke', 'Kitovu'],
    Luwero: ['Kalagala', 'Nambeere', 'Buzibwera', 'Bukalasa', 'Kalukoma', 'Busiika'],
    Jinja: ['Budondo', 'Wakalenge', 'Nakabango', 'Kyamagwa', 'Kivubuka', 'Wabulenga', 'Muguluka', 'Nsenga'],
    Mukono: ['Kisoga', 'Kyetume', 'Nsambwe', 'Ndeese', 'Kyungu', 'Wantoni', 'Ngandu'],
    Mbarara: ['Nkokonjeru', 'Kijungu', 'Nyakisharara', 'Rwobuyenje']
  };
  for (const [district, names] of Object.entries(places)) {
    for (const name of names) assert.match(inDistrict(name, district), new RegExp(`^${district.toLowerCase()}:`), `${name}, ${district}`);
  }
});

test('one town under two spellings is one town, and the old code is still searched', () => {
  assert.strictEqual(inDistrict('Matuga', 'Wakiso'), inDistrict('Matugga', 'Wakiso'));
  assert.strictEqual(inDistrict('Busika', 'Luwero'), 'luwero:busiika');
  assert.strictEqual(inDistrict('Muduma', 'Mpigi'), inDistrict('Muduuma', 'Mpigi'));
  const scope = registry.canonicalLocationSearchScope(['wakiso:bujuuko'], 0).exact.map((place) => place.key);
  assert.ok(scope.includes('wakiso:bujuuko') && scope.includes('wakiso:bujjuko'), scope.join(' '));
});

test('a bare name is the place everybody means, and a town before a parish', () => {
  const means = { Buwaya: 'wakiso:buwaya', Kibuye: 'kampala:kibuye', Kololo: 'kampala:kololo', Kakooge: 'nakasongola:kakooge', Kigumba: 'kiryandongo:kigumba', Bukomero: 'kiboga:bukomero', Nkoni: 'lwengo:nkoni' };
  for (const [name, key] of Object.entries(means)) assert.strictEqual(bare(name), key, name);
  assert.strictEqual(bare('Kagoma'), 'ambiguous', 'three parishes and nothing to choose between them: still asked');
});

test('the district in the words decides between places of one name; a road names none', () => {
  assert.strictEqual(inWords('10 acres for sale in Nakasongola, Kalungi'), 'nakasongola:kalungi');
  assert.match(inWords('Land in Mukono Kisoga, along Katosi Rd'), /^mukono:/);
  assert.doesNotMatch(inWords('a flat in Kira, Uganda, with peace of mind'), /^yumbe:/);
});

test('the title and first line we wrote follow a place that is put right', () => {
  const row = { title: '6-bed house for sale in Nabusugwe', description: '6-bed house for sale in Nabusugwe, Wakiso. Ready title.', area: 'Nabusugwe', district: 'Wakiso' };
  assert.deepStrictEqual(wordsFollowPlace(row, { area: 'Nabusugwe', district: 'Mukono' }), { description: '6-bed house for sale in Nabusugwe, Mukono. Ready title.' });
  assert.strictEqual(wordsFollowPlace(row, { area: 'Goma', district: 'Mukono' }).title, '6-bed house for sale in Goma');
  // What the reviewer types in the same save is his; what does not name the old place is left alone.
  assert.deepStrictEqual(wordsFollowPlace(row, { district: 'Mukono', description: 'My own words in Nabusugwe, Wakiso' }), {});
  assert.deepStrictEqual(wordsFollowPlace({ ...row, title: 'Nice house', description: 'Come and see' }, { area: 'Goma', district: 'Mukono' }), {});
  assert.deepStrictEqual(wordsFollowPlace(row, { price: 1 }), {});
  assert.match(read('routes/staff.js'), /if \(!rowIsFoundOnlineReview\(existing\)\) Object\.assign\(patch, wordsFollowPlace\(existing, patch\)\);/);
});

test('King\'s Find: the district the advert names comes first, and is said', async () => {
  const source = read('assets/makaug-app.js');
  const take = (name) => { const at = source.search(new RegExp(`(?:async )?function ${name}\\(`)); let depth = 0; for (let i = source.indexOf('{', source.indexOf(')', at)); i < source.length; i += 1) { if (source[i] === '{') depth += 1; else if (source[i] === '}') { depth -= 1; if (!depth) return source.slice(at, i + 1); } } return ''; };
  const asked = [];
  const box = {
    DISTRICTS: ['Gomba', 'Kampala', 'Mpigi', 'Masaka', 'Mukono', 'Wakiso'],
    adminActiveReview: { title: 'Land for sale in Kisoga', description: 'Land for sale in Kisoga, Gomba. Mukono Kisoga, along Katosi Rd' },
    document: { getElementById: () => ({ value: 'Gomba' }) },
    adminReviewSourceText: (review) => `${review.title}\n${review.description}`,
    resolveUgandaLocationFromSharedRegistry: async (query, district) => { asked.push([query, district]); return { status: 'matched', location: { name: query, district } }; }
  };
  vm.runInNewContext(`${take('adminReviewDistrictsSaid')}\n${take('adminReviewPlaceInAdvertDistrict')}\nthis.said = adminReviewDistrictsSaid; this.find = adminReviewPlaceInAdvertDistrict;`, box);
  assert.deepStrictEqual(Array.from(box.said('plots along Masaka road in Mpigi, near Kampala', '')), ['Kampala', 'Mpigi']);
  const found = await box.find('Kisoga');
  assert.strictEqual(found.advertDistrict, 'Mukono');
  assert.deepStrictEqual(asked, [['Kisoga', 'Mukono']]);
  box.adminActiveReview = { title: 'Land', description: 'in Kisoga, Gomba. Near Mukono and Kampala' };
  assert.strictEqual(await box.find('Kisoga'), null, 'two other districts named: nothing is guessed');
  assert.match(source, /The advert says \$\{inAdvertDistrict\.advertDistrict\}/);
});

test('the site counts only what somebody can open', async () => {
  const metrics = require('../services/publicInventoryMetricsService');
  const { publicNotStaleFoundOnlineSql } = require('../utils/foundOnlineSql');
  const seen = [];
  metrics.resetPublicInventoryMetricsForTests();
  metrics.setPublicInventoryQueryRunnerForTests(async (sql) => { seen.push(sql); return { rows: [{ total: 0, sale: 0, rent: 0, student: 0, commercial: 0, land: 0, other: 0 }] }; });
  try { await metrics.loadPublicOpportunitySummary({ forceRefresh: true, timeoutMs: 1000 }); } finally { metrics.setPublicInventoryQueryRunnerForTests(null); metrics.resetPublicInventoryMetricsForTests(); }
  const sql = seen.find((entry) => entry.includes('public_inventory'));
  assert.strictEqual(sql.split(publicNotStaleFoundOnlineSql('p')).length - 1, 2, 'in both halves');
});
