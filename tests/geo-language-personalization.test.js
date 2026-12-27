'use strict';

// Country-based language personalization (27 Dec 2026).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const express = require('express');
const acorn = require('acorn');

const geoLib = require('../utils/geoLanguage');

const root = path.join(__dirname, '..');
const appSource = fs.readFileSync(path.join(root, 'assets/makaug-app.js'), 'utf8');
const serverSource = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const languages = ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar'];
const appAst = acorn.parse(appSource, { ecmaVersion: 'latest' });

function startServer() {
  const app = express();
  app.use('/api/geo', geoLib.createGeoRouter());
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function request(server, headers = {}, method = 'GET') {
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/geo', method, headers }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('/api/geo returns the country and suggested language with no-store headers and no cookies', async () => {
  const server = await startServer();
  try {
    const cases = [
      ['SD', 'SD', 'ar'],
      ['ET', 'ET', 'am'],
      ['TZ', 'TZ', 'sw'],
      ['AE', 'AE', 'en'],
      ['KE', 'KE', 'en'],
      ['UG', 'UG', 'en'],
      ['sd', 'SD', 'ar'],
      ['XX', null, null],
      ['T1', null, null],
      ['', null, null],
      ['UGA', null, null],
      [undefined, null, null]
    ];
    for (const [header, country, suggestedLang] of cases) {
      const headers = header === undefined ? {} : { 'cf-ipcountry': header };
      const res = await request(server, headers);
      assert.equal(res.status, 200, String(header));
      assert.deepEqual(JSON.parse(res.body), { country, suggestedLang }, String(header));
      assert.equal(res.headers['cache-control'], 'no-store, private', String(header));
      assert.equal(res.headers['cdn-cache-control'], 'no-store', String(header));
      assert.equal(res.headers['set-cookie'], undefined, String(header));
    }
  } finally {
    server.close();
  }
});

test('country mapping covers the Arabic countries, Ethiopia, Tanzania, and keeps UAE, Kenya and Uganda English', () => {
  for (const code of ['SD', 'EG', 'SA', 'QA', 'KW', 'BH', 'OM', 'YE', 'IQ', 'JO', 'LB', 'SY', 'PS', 'LY', 'TN', 'DZ', 'MA', 'MR']) {
    assert.equal(geoLib.languageForCountry(code), 'ar', code);
  }
  assert.equal(geoLib.ARABIC_COUNTRIES.length, 18);
  assert.equal(geoLib.languageForCountry('ET'), 'am');
  assert.equal(geoLib.languageForCountry('TZ'), 'sw');
  for (const code of ['AE', 'KE', 'UG', 'SS', 'RW', 'BI', 'GB', 'US', 'FR']) {
    assert.equal(geoLib.languageForCountry(code), 'en', code);
  }
  assert.equal(geoLib.languageForCountry('XX'), null);
  assert.equal(geoLib.languageForCountry(undefined), null);
});

test('server mounts /api/geo and does not change public HTML language handling', () => {
  assert.match(serverSource, /app\.use\('\/api\/geo', require\('\.\/utils\/geoLanguage'\)\.createGeoRouter\(\)\)/);
  assert.doesNotMatch(serverSource, /cf-ipcountry/i);
});

// ---- client resolution -----------------------------------------------------

function extractFunction(name) {
  const ast = appAst;
  const node = ast.body.find((item) => item.type === 'FunctionDeclaration' && item.id.name === name);
  assert.ok(node, name);
  return appSource.slice(node.start, node.end);
}

function extractStatement(predicate, label) {
  const ast = appAst;
  const node = ast.body.find(predicate);
  assert.ok(node, label);
  return appSource.slice(node.start, node.end);
}

const clientNames = [
  'normalizeMakaugLanguageCode', 'getSupportedMakaugLanguageCode', 'readMakaugLanguageCookie',
  'getStoredMakaugLanguagePreference', 'getCurrentLanguageControlValue', 'getStartupLanguagePreference',
  'makaugLanguageForCountry', 'isMakaugSearchOrPreviewBot', 'readMakaugCookieValue', 'readMakaugRawStoredLanguage',
  'hasMakaugManualLanguageMarker', 'getMakaugManualLanguageChoice', 'markMakaugLanguageChoiceManual', 'installMakaugManualLanguageChoiceTracking',
  'getMakaugQueryLanguage', 'getMakaugBrowserLanguage', 'resolveMakaugPersonalizedLanguage',
  'readMakaugSessionGeo', 'fetchMakaugVisitorGeo', 'applyMakaugPersonalizedLanguage',
  'startMakaugGeoLanguagePersonalization'
];

function clientFixture(options = {}) {
  const {
    storage = {}, cookies = '', session = {}, search = '', userAgent = 'Mozilla/5.0 (iPhone)',
    geo = null, geoFails = false, trace = null, currentLang = 'en'
  } = options;
  const navLangs = options.languages || ['en-GB'];
  const local = new Map(Object.entries(storage));
  const sess = new Map(Object.entries(session));
  const cookieJar = new Map();
  for (const part of cookies.split(';')) {
    const [k, v] = part.trim().split('=');
    if (k) cookieJar.set(k, v || '');
  }
  const setLangCalls = [];
  const fetches = [];
  const documentElement = { lang: 'en', dir: 'ltr' };
  const context = {
    currentLang,
    console,
    URLSearchParams,
    JSON,
    I18N_UI: Object.fromEntries(languages.map((code) => [code, {}])),
    localStorage: {
      getItem: (k) => (local.has(k) ? local.get(k) : null),
      setItem: (k, v) => local.set(k, String(v))
    },
    sessionStorage: {
      getItem: (k) => (sess.has(k) ? sess.get(k) : null),
      setItem: (k, v) => sess.set(k, String(v))
    },
    navigator: { userAgent, languages: navLangs, language: navLangs[0] },
    window: { location: { search }, __makaugManualLangTracking: true },
    document: {
      documentElement,
      getElementById: () => null,
      get cookie() { return [...cookieJar.entries()].map(([k, v]) => k + '=' + v).join('; '); },
      set cookie(value) {
        const [pair] = String(value).split(';');
        const [k, v] = pair.split('=');
        cookieJar.set(k.trim(), v);
      }
    },
    fetch: async (url) => {
      fetches.push(url);
      if (url === '/api/geo') {
        if (geoFails) throw new Error('offline');
        return { ok: true, json: async () => geo || { country: null, suggestedLang: null } };
      }
      if (url === '/cdn-cgi/trace') {
        if (trace === null) return { ok: false, text: async () => '' };
        return { ok: true, text: async () => 'fl=1\nloc=' + trace + '\n' };
      }
      throw new Error('unexpected ' + url);
    }
  };
  context.setLang = (lang) => {
    setLangCalls.push(lang);
    context.currentLang = lang;
    documentElement.lang = lang;
    documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    local.set('makaug_lang', lang);
  };
  vm.createContext(context);
  for (const name of ['MAKAUG_MANUAL_LANG_KEY', 'MAKAUG_GEO_SESSION_KEY', 'MAKAUG_GEO_ARABIC_COUNTRIES', 'MAKAUG_BOT_UA_PATTERN']) {
    vm.runInContext(extractStatement((item) => item.type === 'VariableDeclaration' && item.declarations.some((d) => d.id.name === name), name), context);
  }
  vm.runInContext('let makaugGeoLanguageToken = 0;', context);
  for (const name of clientNames) vm.runInContext(extractFunction(name), context);
  return { context, local, sess, cookieJar, setLangCalls, fetches, documentElement };
}

async function runStartup(f) {
  const startup = f.context.getStartupLanguagePreference(f.context.getStoredMakaugLanguagePreference());
  f.context.setLang(startup);
  f.setLangCalls.length = 0;
  await f.context.startMakaugGeoLanguagePersonalization();
  return f.context.currentLang;
}

test('client country mapping matches the server mapping', () => {
  const f = clientFixture();
  for (const code of ['SD', 'EG', 'MA', 'MR', 'ET', 'TZ', 'AE', 'KE', 'UG', 'SS', 'RW', 'BI', 'GB', 'XX', 'T1', '']) {
    assert.equal(f.context.makaugLanguageForCountry(code), geoLib.languageForCountry(code), code);
  }
});

test('a first-time visitor gets the language of their country', async () => {
  for (const [country, suggestedLang, expected] of [['SD', 'ar', 'ar'], ['ET', 'am', 'am'], ['TZ', 'sw', 'sw'], ['AE', 'en', 'en'], ['KE', 'en', 'en'], ['UG', 'en', 'en']]) {
    const f = clientFixture({ geo: { country, suggestedLang }, languages: ['ar-AE'] });
    assert.equal(await runStartup(f), expected, country);
    assert.equal(f.documentElement.dir, expected === 'ar' ? 'rtl' : 'ltr', country);
  }
});

test('a known English country is not overridden by an Arabic browser language', async () => {
  const f = clientFixture({ geo: { country: 'AE', suggestedLang: 'en' }, languages: ['ar'] });
  assert.equal(await runStartup(f), 'en');
});

test('browser language is used only when the country is unknown', async () => {
  const f = clientFixture({ geo: { country: null, suggestedLang: null }, languages: ['fr-FR', 'am-ET'] });
  assert.equal(await runStartup(f), 'am');
  const g = clientFixture({ geo: { country: null, suggestedLang: null }, languages: ['fr-FR'] });
  assert.equal(await runStartup(g), 'en');
});

test('legacy auto-saved English without the manual marker still allows geo-targeting', async () => {
  const f = clientFixture({ storage: { makaug_lang: 'en' }, cookies: 'makaug_lang=en', geo: { country: 'SD', suggestedLang: 'ar' } });
  assert.equal(await runStartup(f), 'ar');
});

test('a manual choice wins over the country, and a manual switch back to English sticks', async () => {
  const picked = clientFixture({ storage: { makaug_lang: 'lg', makaug_lang_manual: '1' }, geo: { country: 'SD', suggestedLang: 'ar' } });
  assert.equal(await runStartup(picked), 'lg');
  assert.deepEqual(picked.fetches, []);

  const english = clientFixture({ storage: { makaug_lang: 'en', makaug_lang_manual: '1' }, geo: { country: 'SD', suggestedLang: 'ar' } });
  assert.equal(await runStartup(english), 'en');

  const englishCookie = clientFixture({ cookies: 'makaug_lang=en; makaug_lang_manual=1', geo: { country: 'ET', suggestedLang: 'am' } });
  assert.equal(await runStartup(englishCookie), 'en');

  const legacyNonEnglish = clientFixture({ storage: { makaug_lang: 'sw' }, geo: { country: 'SD', suggestedLang: 'ar' } });
  assert.equal(await runStartup(legacyNonEnglish), 'sw');
});

test('?lang= wins over the country but not over a manual choice', async () => {
  const f = clientFixture({ search: '?lang=ar', geo: { country: 'AE', suggestedLang: 'en' } });
  assert.equal(await runStartup(f), 'ar');
  const invalid = clientFixture({ search: '?lang=fr', geo: { country: 'ET', suggestedLang: 'am' } });
  assert.equal(await runStartup(invalid), 'am');
  const manual = clientFixture({ search: '?lang=ar', storage: { makaug_lang: 'en', makaug_lang_manual: '1' }, geo: { country: 'SD', suggestedLang: 'ar' } });
  assert.equal(await runStartup(manual), 'en');
});

test('search and preview bots always stay English', async () => {
  for (const ua of [
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Mozilla/5.0 (compatible; bingbot/2.0)',
    'facebookexternalhit/1.1',
    'Twitterbot/1.0',
    'WhatsApp/2.23',
    'Slackbot-LinkExpanding 1.0',
    'LinkedInBot/1.0',
    'Applebot/0.1',
    'Mozilla/5.0 (compatible; YandexBot/3.0)',
    'DuckDuckBot/1.1',
    'Baiduspider/2.0'
  ]) {
    const f = clientFixture({ userAgent: ua, storage: { makaug_lang: 'ar' }, geo: { country: 'SD', suggestedLang: 'ar' } });
    assert.equal(await runStartup(f), 'en', ua);
    assert.deepEqual(f.fetches, [], ua);
  }
});

test('/cdn-cgi/trace is the fallback when /api/geo fails, and the result is cached per session', async () => {
  const f = clientFixture({ geoFails: true, trace: 'SD' });
  assert.equal(await runStartup(f), 'ar');
  assert.deepEqual(f.fetches, ['/api/geo', '/cdn-cgi/trace']);
  assert.deepEqual(JSON.parse(f.sess.get('makaug_geo_lang')), { country: 'SD', suggestedLang: 'ar' });

  const cached = clientFixture({ session: { makaug_geo_lang: JSON.stringify({ country: 'ET', suggestedLang: 'am' }) }, geoFails: true });
  assert.equal(await runStartup(cached), 'am');
  assert.deepEqual(cached.fetches, []);
});

test('switching back from Arabic to a left-to-right language resets dir', async () => {
  const f = clientFixture({ geo: { country: 'UG', suggestedLang: 'en' } });
  f.context.currentLang = 'ar';
  f.documentElement.dir = 'rtl';
  f.context.applyMakaugPersonalizedLanguage('en');
  assert.equal(f.documentElement.dir, 'ltr');
});

test('manual marker is only written by language switcher interaction tracking', () => {
  const tracking = extractFunction('installMakaugManualLanguageChoiceTracking');
  for (const id of ['lang-sel', 'lang-sel-spotlight', 'lp-review-lang-sel', 'auth-drawer-language']) assert.ok(tracking.includes(id), id);
  assert.ok(tracking.includes('[data-ai-lang]'));
  const setLang = extractFunction('setLang');
  assert.doesNotMatch(setLang, /markMakaugLanguageChoiceManual|makaug_lang_manual/);
  assert.match(appSource, /startMakaugGeoLanguagePersonalization\(\)/);
  assert.match(indexHtml, /makaug_lang_manual/);
  assert.match(indexHtml, /makaug_geo_lang/);
});
