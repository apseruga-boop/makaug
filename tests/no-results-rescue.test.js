'use strict';
// No-results rescue (10 Dec 2026): a search that finds nothing shows the
// closest listings (GET /api/properties/closest) and a "Send me matches on
// WhatsApp" button to makaug's own number with the search already written,
// tracked as surface no_results_rescue. No database, no network.
// Run: node --test tests/no-results-rescue.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const closest = require('../services/closestMatchesService');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'assets/makaug-app.js'), 'utf8');
const LANGS = ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar'];

// Pull top-level declarations out of the page script by name.
function extract(name) {
  const starts = [`const ${name} =`, `function ${name}(`, `async function ${name}(`];
  const at = starts.map((s) => app.indexOf(`\n${s}`)).filter((i) => i >= 0)[0];
  assert.ok(at >= 0, `${name} is in makaug-app.js`);
  const from = at + 1;
  const next = app.slice(from + 1).search(/\n(const|let|function|async function) /);
  return app.slice(from, from + 1 + next);
}

function pageSandbox(lang = 'en', selected = []) {
  const ctx = {
    currentLang: lang,
    API_BASE: '',
    MAKAUG_SUPPORT_WHATSAPP: '256780863394',
    URLSearchParams,
    window: { location: { pathname: '/to-rent', search: '?area=Bugolobi&max_price=300000&bedrooms=4' } },
    normalizeInput: (v) => String(v || '').trim(),
    countLabel: (n, one, many) => (Number(n) === 1 ? one : many),
    canonicalLocationStateFor: () => ({ selected }),
    publicCategoryApiPathForPagination: () => '/api/properties?status=approved&public_only=1&listing_type=rent&area=Bugolobi&max_price=300000&bedrooms=4',
    contactTapFields: (link, channel) => ({ c: channel, lang, v: 'v1', sid: 's1', p: '/to-rent' }),
    adminAttr: (v) => String(v).replace(/"/g, '&quot;'),
    adminEscape: (v) => String(v).replace(/</g, '&lt;')
  };
  vm.createContext(ctx);
  ['NO_RESULTS_RESCUE_GRIDS', 'NO_RESULTS_RESCUE_SURFACE', 'NO_RESULTS_RESCUE_I18N', 'noResultsRescueTr', 'noResultsRescueSearchPath',
    'noResultsRescueSearchText', 'noResultsRescueWhatsappHref', 'noResultsRescueHtml'].forEach((n) => vm.runInContext(extract(n).replace(/^const /, 'var '), ctx));
  return ctx;
}

test('the steps: same place and 7 km round it with a wider budget, then 15 km, 40 km, then the same budget anywhere', () => {
  const steps = closest.closestSearchSteps({ listing_type: 'rent', area: 'Bugolobi', max_price: '300000', bedrooms: '4' }, { name: 'Bugolobi', lat: 0.317, lng: 32.612 });
  assert.deepEqual(steps.map((s) => s.step), ['nearby_area', 'within_15km', 'within_40km', 'similar_price']);
  const [near, km15, km40, price] = steps.map((s) => s.query);
  assert.deepEqual([near.area, near.nearby, near.max_price, near.bedrooms, near.listing_type], ['Bugolobi', '7', '450000', undefined, 'rent']);
  assert.deepEqual([km15.lat, km15.lng, km15.radiusKm, km15.max_price], ['0.317', '32.612', '15', '450000']);
  assert.equal(km40.max_price, undefined, 'the widest step drops the budget');
  assert.equal(price.area, undefined);
  assert.equal(price.max_price, '450000');
  for (const q of [near, km15, km40, price]) {
    assert.equal(q.public_only, '1');
    assert.equal(q.status, 'approved');
    assert.equal(q.include_summary, '0', 'no count query, and no second no-results log');
  }
  assert.deepEqual(closest.widenedBudget({ min_price: '1000000', max_price: '2000000' }), { min_price: '600000', max_price: '3000000' });
});

test('the centre comes from the location registry or landmarks, never 0,0', () => {
  const c = closest.searchCenter({ area: 'Bugolobi' });
  assert.ok(c && closest.usablePoint(c.lat, c.lng), 'Bugolobi has a centre');
  assert.equal(closest.usablePoint(0, 0), false);
  assert.equal(closest.searchCenter({ area: 'zzqx-not-a-place' }), null);
});

test('the first step with listings wins; radius steps are nearest first; answers are cached', async () => {
  const calls = [];
  const runSearch = async (q) => {
    calls.push(q);
    if (q.radiusKm === '15') return { data: [{ id: 'far', distance_km: 9 }, { id: 'near', distance_km: 1.2 }, { id: 'mid', distance_km: 4 }] };
    return { data: [] };
  };
  const find = closest.createClosestMatches({ runSearch });
  const out = await find({ listing_type: 'rent', area: 'Bugolobi', max_price: '300000' });
  assert.equal(out.step, 'within_15km');
  assert.deepEqual(out.rows.map((r) => r.id), ['near', 'mid', 'far']);
  assert.equal(calls.length, 2);
  await find({ listing_type: 'rent', area: 'Bugolobi', max_price: '300000' });
  assert.equal(calls.length, 2, 'cached');
  const failing = closest.createClosestMatches({ runSearch: async () => { throw new Error('down'); } });
  assert.deepEqual((await failing({ listing_type: 'land' })).rows, []);
});

test('GET /api/properties/closest is registered before /:id and uses the public list handler', () => {
  const src = fs.readFileSync(path.join(root, 'routes/properties.js'), 'utf8');
  const at = src.indexOf("router.get('/closest'");
  assert.ok(at > 0 && at < src.indexOf("router.get('/:id'"));
  assert.match(src, /createClosestMatches\(\{ runSearch: captureListPage, logger \}\)/);
});

test('the WhatsApp button: makaug\'s own number, through /go/contact, with the visitor\'s search written in', () => {
  const ctx = pageSandbox('en', [{ name: 'Bugolobi' }]);
  const href = ctx.noResultsRescueWhatsappHref('rent', ctx.noResultsRescueSearchPath('rent'));
  assert.match(href, /^\/go\/contact\?/);
  const q = new URLSearchParams(href.split('?')[1]);
  assert.equal(q.get('c'), 'whatsapp');
  assert.equal(q.get('s'), 'no_results_rescue');
  assert.equal(q.get('to'), '256780863394');
  const text = q.get('text');
  assert.match(text, /^Hello makaug, I searched makaug\.com and found no exact matches\. Please send me matches on WhatsApp\./);
  assert.match(text, /My search: To rent · Bugolobi · ≤ USh 300,000 · 4 beds\./);
  assert.match(text, /Link: https:\/\/makaug\.com\/to-rent\?area=Bugolobi/);
  const html = ctx.noResultsRescueHtml('rent-grid');
  assert.match(html, /No exact matches, here are the closest/);
  assert.match(html, /Send me matches on WhatsApp/);
  assert.match(html, /data-contact-surface="no_results_rescue"/);
});

test('every new line is in all 9 languages, and Arabic is used for an Arabic visitor', () => {
  const ctx = pageSandbox('ar');
  const i18n = ctx.NO_RESULTS_RESCUE_I18N;
  const keys = Object.keys(i18n.en);
  for (const lang of LANGS) {
    assert.ok(i18n[lang], lang);
    for (const key of keys) assert.ok(String(i18n[lang][key] || '').trim(), `${lang}.${key}`);
    assert.ok(i18n[lang].message.includes('{search}') && i18n[lang].message.includes('{url}'), `${lang} message`);
    if (lang !== 'en') assert.notEqual(i18n[lang].title, i18n.en.title, `${lang} is translated`);
  }
  const text = new URLSearchParams(ctx.noResultsRescueWhatsappHref('rent', ctx.noResultsRescueSearchPath('rent')).split('?')[1]).get('text');
  assert.match(text, /^مرحباً makaug/);
  assert.match(ctx.noResultsRescueHtml('rent-grid'), /لا توجد نتائج مطابقة تماماً، إليك الأقرب/);
});

test('the empty rent, sale, land and commercial grids get the rescue; the view is counted once it settles', () => {
  assert.match(app, /if \(NO_RESULTS_RESCUE_GRIDS\[id\]\) \{\s*setHtmlIfChanged\(el, noResultsRescueHtml\(id\)\);\s*loadNoResultsRescue\(id\)/);
  assert.match(extract('loadNoResultsRescue'), /sendContactImpressionBeacon\(NO_RESULTS_RESCUE_SURFACE, ""\)/);
  assert.match(extract('loadNoResultsRescue'), /\/api\/properties\/closest\?/);
  const bundle = fs.readFileSync(path.join(root, 'assets/build/makaug-app.min.js'), 'utf8');
  assert.ok(bundle.includes('/api/properties/closest'), 'the public bundle is rebuilt');
});
