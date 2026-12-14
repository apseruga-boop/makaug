const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const { getAdvertisingPlacements } = require('../services/advertisingCatalogService');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'assets/makaug-app.js'), 'utf8');
const renderer = source.slice(source.indexOf('const HOUSE_AD_SAMPLES = {'), source.indexOf('function ensureRevenuePlacements()'));
const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

function loadRenderer(search = '?noskin=1') {
  const context = { translateListingLabel: (text) => text, adminEscape: escape, adminAttr: escape, URLSearchParams, window: { location: { search, pathname: '/' } } };
  vm.runInNewContext(renderer + '\nthis.render = buildRevenuePlacementMarkup; this.placements = liveRevenuePlacements;', context);
  return context;
}

const isAnimated = (file) => {
  const buf = fs.readFileSync(file);
  return buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP' && buf.includes(Buffer.from('ANIM'));
};

test('Christmas banners: every slot serves the animated file with the new ?v=, plus still frames for reduced motion', () => {
  const { render } = loadRenderer();
  for (const placement of getAdvertisingPlacements()) {
    const file = placement.preview_image_url.split('/').pop();
    const mobile = file.replace('.webp', '-mobile.webp');
    const markup = render(placement.key, placement.label);
    assert.ok(markup.includes('/assets/house-ads-v3/' + file + '?v=xmas-20261214'), placement.key);
    assert.ok(markup.includes('/assets/house-ads-v3/' + mobile + '?v=xmas-20261214'), placement.key);
    const rmMobile = markup.indexOf('<source media="(prefers-reduced-motion: reduce) and (max-width: 640px)" srcset="/assets/house-ads-v3-xmas-static/' + mobile + '?v=xmas-20261214">');
    const rmDesktop = markup.indexOf('<source media="(prefers-reduced-motion: reduce)" srcset="/assets/house-ads-v3-xmas-static/' + file + '?v=xmas-20261214">');
    const phone = markup.indexOf('<source media="(max-width: 640px)"');
    assert.ok(rmMobile > 0 && rmDesktop > rmMobile && phone > rmDesktop, placement.key + ': reduced-motion sources must come before the phone source');
    assert.ok(markup.includes('loading="lazy"'), placement.key + ': banners stay lazy');
    assert.ok(isAnimated(path.join(root, 'assets/house-ads-v3', file)), file + ' should be animated');
    assert.ok(isAnimated(path.join(root, 'assets/house-ads-v3', mobile)), mobile + ' should be animated');
    assert.ok(!isAnimated(path.join(root, 'assets/house-ads-v3-xmas-static', file)), file + ' still frame should not be animated');
    assert.ok(!isAnimated(path.join(root, 'assets/house-ads-v3-original', file)), file + ' original should not be animated');
  }
});

test('Christmas banners: a paid or custom banner image is left alone', () => {
  const { render, placements } = loadRenderer();
  placements.set('home-featured', { preview_image_url: 'https://example.com/custom.webp' });
  const markup = render('home-featured');
  assert.doesNotMatch(markup, /xmas|prefers-reduced-motion/);
});

test('Christmas banners: the About page keeps the pre-Christmas pictures', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.equal((html.match(/src="\/assets\/house-ads-v3-original\//g) || []).length, 13);
  assert.doesNotMatch(html, /src="\/assets\/house-ads-v3\//);
});
