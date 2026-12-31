const test = require('node:test');
const assert = require('node:assert/strict');
const { injectHreflangAlternates, languageHref, HREFLANG_LANGUAGES } = require('../services/hreflangAlternates');

const page = (canonical, robots = 'index,follow') =>
  '<!doctype html><html lang="en"><head><meta name="robots" content="' + robots + '"><link rel="canonical" href="' + canonical + '"></head><body></body></html>';

test('adds nine language alternates plus x-default after the canonical', () => {
  const out = injectHreflangAlternates(page('https://makaug.com/for-sale'));
  assert.equal((out.match(/rel="alternate" hreflang=/g) || []).length, 10);
  for (const code of HREFLANG_LANGUAGES) {
    const href = code === 'en' ? 'https://makaug.com/for-sale' : 'https://makaug.com/for-sale?lang=' + code;
    assert.ok(out.includes('hreflang="' + code + '" href="' + href + '"'), code);
  }
  assert.ok(out.includes('hreflang="x-default" href="https://makaug.com/for-sale"'));
  assert.ok(out.indexOf('rel="canonical"') < out.indexOf('hreflang="en"'));
});

test('keeps other query parameters and never stacks lang', () => {
  assert.equal(languageHref('https://makaug.com/to-rent?stay=short-term', 'ar'), 'https://makaug.com/to-rent?stay=short-term&lang=ar');
  assert.equal(languageHref('https://makaug.com/to-rent?lang=sw', 'lg'), 'https://makaug.com/to-rent?lang=lg');
});

test('is idempotent and skips noindex pages and pages without a canonical', () => {
  const once = injectHreflangAlternates(page('https://makaug.com/'));
  assert.equal(injectHreflangAlternates(once), once);
  const login = page('https://makaug.com/login', 'noindex,follow');
  assert.equal(injectHreflangAlternates(login), login);
  const bare = '<html><head></head><body></body></html>';
  assert.equal(injectHreflangAlternates(bare), bare);
});
