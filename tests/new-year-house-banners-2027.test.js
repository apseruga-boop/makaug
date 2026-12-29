const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const { getAdvertisingPlacements } = require('../services/advertisingCatalogService');

// New Year 2027 house banners (approved by the owner 29 Dec 2026), running
// until the end of Wed 6 Jan 2027. They replace the Christmas banners with
// MP4 loops, a poster still for reduced motion, a dark green scrim and a
// footer photo credit. The Christmas files stay in the repo for the switch-back.

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'assets/makaug-app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const renderer = source.slice(source.indexOf('const HOUSE_AD_SAMPLES = {'), source.indexOf('function ensureRevenuePlacements()'));
const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

function loadRenderer({ phone = false, reduced = false } = {}) {
  const matchMedia = (query) => ({
    matches: (phone && query.includes('max-width: 640px')) || (reduced && query.includes('prefers-reduced-motion'))
  });
  const context = { translateListingLabel: (text) => text, adminEscape: escape, adminAttr: escape, URLSearchParams, window: { location: { search: '?noskin=1', pathname: '/' }, matchMedia } };
  vm.runInNewContext(renderer + '\nthis.render = buildRevenuePlacementMarkup; this.placements = liveRevenuePlacements;', context);
  return context;
}

test('New Year banners: every slot plays its MP4 with a poster, phone file on phones', () => {
  for (const phone of [false, true]) {
    const { render } = loadRenderer({ phone });
    for (const placement of getAdvertisingPlacements()) {
      const base = placement.preview_image_url.replace('.webp', '') + (phone ? '-mobile' : '');
      const markup = render(placement.key, placement.label);
      const version = base.endsWith('/mortgage-mobile') ? 'ny2027-mortgage-2' : 'ny2027-1';
      assert.match(markup, /<video class="mk-house-band__image mk-house-band__video" autoplay muted loop playsinline/, placement.key);
      assert.ok(markup.includes('poster="' + base + '-poster.png?v=' + version + '"'), placement.key);
      assert.ok(markup.includes('<source src="' + base + '.mp4?v=' + version + '" type="video/mp4">'), placement.key);
      assert.ok(markup.includes('mk-house-band--ny'), placement.key);
      assert.doesNotMatch(markup, /<picture>|\.webp\?v=|xmas/, placement.key);
      for (const suffix of ['.mp4', '-poster.png']) {
        assert.ok(fs.existsSync(path.join(root, 'assets/house-ads-v3', base.split('/').pop() + suffix)), base + suffix);
      }
    }
  }
});

test('New Year banners: reduced motion gets the poster still instead of the video', () => {
  for (const phone of [false, true]) {
    const { render } = loadRenderer({ phone, reduced: true });
    const markup = render('sale-grid', 'For Sale');
    assert.doesNotMatch(markup, /<video/);
    assert.ok(markup.includes('<img class="mk-house-band__image" src="/assets/house-ads-v3/sale' + (phone ? '-mobile' : '') + '-poster.png?v=ny2027-1"'));
  }
});

test('New Year banners: only the mortgage mobile fix uses its own version, including reduced motion', () => {
  for (const placement of getAdvertisingPlacements()) {
    for (const phone of [false, true]) {
      const { render } = loadRenderer({ phone, reduced: true });
      const markup = render(placement.key, placement.label);
      const base = placement.preview_image_url.replace('.webp', '') + (phone ? '-mobile' : '');
      const version = base.endsWith('/mortgage-mobile') ? 'ny2027-mortgage-2' : 'ny2027-1';
      assert.doesNotMatch(markup, /<video/);
      assert.ok(markup.includes('src="' + base + '-poster.png?v=' + version + '"'), placement.key);
    }
  }
  assert.match(html, /Must be removed when the banners revert on 6 Jan 2027\. \*\/\s*@media \(min-width: 390px\) and \(max-width: 480px\) \{\s*\.mk-house-band--ny\[data-house-placement="mortgage-results"\] \.mk-house-band__image \{\s*object-fit: cover;\s*object-position: left top !important;/);
});

test('New Year banners: a paid or custom banner image stays an image without the New Year frame', () => {
  const { render, placements } = loadRenderer();
  placements.set('home-featured', { preview_image_url: 'https://example.com/custom.webp' });
  const markup = render('home-featured');
  assert.match(markup, /<picture>/);
  assert.doesNotMatch(markup, /<video|mk-house-band--ny/);
});

test('New Year banners: commercial keeps its copy on the left', () => {
  const { render } = loadRenderer();
  assert.ok(render('commercial-grid').includes('data-copy-side="left"'));
});

test('New Year banners: dark green scrim, white text and gold pill, with the left-side rule', () => {
  assert.match(html, /\.mk-house-band--ny \.mk-house-band__scrim,[\s\S]*?background: linear-gradient\(to left, rgba\(7,34,22,\.88\), rgba\(7,34,22,0\) 46%\);/);
  assert.match(html, /\.mk-house-band--ny\[data-copy-side="left"\] \.mk-house-band__scrim \{\s*background: linear-gradient\(to right, rgba\(7,34,22,\.88\), rgba\(7,34,22,0\) 46%\);/);
  assert.match(html, /@media \(max-width: 639px\) \{\s*\.mk-house-band--ny \.mk-house-band__scrim,[\s\S]*?rgba\(7,34,22,\.94\), rgba\(7,34,22,0\) 64%\);[\s\S]*?\.mk-house-band--ny\[data-copy-side="left"\] \.mk-house-band__scrim \{\s*background: linear-gradient\(to right, rgba\(7,34,22,\.94\), rgba\(7,34,22,0\) 64%\);/);
  assert.ok(html.includes('.mk-house-band--ny .mk-house-band__headline { color: #f7f4eb;'));
  assert.ok(html.includes('.mk-house-band--ny .mk-house-band__pill { background: #f59e0b; color: #0a2618; }'));
});

test('New Year banners: the footer photo credit is on every page and not translated away', () => {
  const footer = html.slice(html.indexOf('<footer'), html.indexOf('</footer>'));
  assert.ok(footer.includes('id="footer-ny-photo-credit"'));
  assert.ok(footer.includes('Photo: Abdushariff Muhumuza, <a href="https://creativecommons.org/licenses/by-sa/4.0/"'));
  assert.ok(footer.includes('CC BY-SA 4.0</a>, via <a href="https://commons.wikimedia.org/"'));
  assert.ok(footer.includes('Wikimedia Commons</a>'));
  assert.match(footer, /id="footer-ny-photo-credit"[^>]*dir="ltr"/);
  assert.ok(!source.includes('footer-ny-photo-credit'), 'language switching must not rewrite the credit');
});

test('New Year banners: the Christmas files are kept for the switch-back', () => {
  for (const placement of getAdvertisingPlacements()) {
    const file = placement.preview_image_url.split('/').pop();
    assert.ok(fs.existsSync(path.join(root, 'assets/house-ads-v3', file)), file);
    assert.ok(fs.existsSync(path.join(root, 'assets/house-ads-v3-xmas-static', file)), file);
  }
});

test('New Year banners: the served bundle carries the video markup', () => {
  const bundle = fs.readFileSync(path.join(root, 'assets/build/makaug-app.min.js'), 'utf8');
  assert.ok(bundle.includes('ny2027-1'));
  assert.ok(bundle.includes('mk-house-band__video'));
  assert.ok(!bundle.includes('xmas-20261214'));
});
