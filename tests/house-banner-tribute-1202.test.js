'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const { getAdvertisingPlacements } = require('../services/advertisingCatalogService');

// In memory of Jose Chameleone (1979 - 2026). From 2 Dec 2026 every house
// banner on makaug.com is a tribute: his photograph, a candle that does not go
// out, and words that change in English, Luganda and Swahili. It first ran
// until Saturday 5 Dec 07:00; the owner brought it back that afternoon until
// his burial, Wednesday 9 Dec 17:00 in Kampala, when the usual banners are
// back with no second deploy.
// These tests set the clock themselves, so they say the same thing during the
// tribute and long after it.

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'assets/makaug-app.js'), 'utf8');
const renderer = source.slice(source.indexOf('const HOUSE_AD_SAMPLES = {'), source.indexOf('function ensureRevenuePlacements()'));
const stays = fs.readFileSync(path.join(root, 'assets/short-term.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

const DURING = '2026-12-03T12:00:00+03:00';
const LAST_SECOND = '2026-12-09T16:59:59+03:00';
const BACK = '2026-12-09T17:00:00+03:00';
const at = (iso, more = '') => `?skin_at=${encodeURIComponent(iso)}${more}`;

function load(search, globals = {}) {
  const context = {
    translateListingLabel: (text) => text,
    adminEscape: escape,
    adminAttr: escape,
    URLSearchParams,
    window: { location: { search, pathname: '/' } },
    ...globals
  };
  vm.runInNewContext(`${renderer}
    this.render = buildRevenuePlacementMarkup;
    this.placements = liveRevenuePlacements;
    this.active = activeHouseAdCampaign;
    this.on = houseAdTributeOn;
    this.tribute = HOUSE_AD_TRIBUTE;
    this.band = tributeBandMarkup;`, context);
  return context;
}

function loadStays(search, config) {
  const block = stays.slice(stays.indexOf('  var HOUSE_AD_TRIBUTE_ST = {'), stays.indexOf('  function adBannerHtml() {'));
  assert.ok(block.includes('function tributeBannerHtml()'), 'the stays page has its own copy of the tribute');
  const context = { URLSearchParams, window: { location: { search }, __COUNTRY_CONFIG__: config }, esc: escape, isFinite, Date };
  vm.runInNewContext(`${block}
    this.on = tributeAdsOn;
    this.html = tributeBannerHtml;
    this.tribute = HOUSE_AD_TRIBUTE_ST;`, context);
  return context;
}

function webpSize(file) {
  const bytes = fs.readFileSync(file);
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF', file);
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', file);
  const kind = bytes.toString('ascii', 12, 16);
  if (kind === 'VP8X') return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
  if (kind === 'VP8L') {
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
}

const tributeRules = () => index.slice(index.indexOf('/* In memory of Jose Chameleone: the tribute band'), index.indexOf('    .mk-paid-placement {'));

test('until the burial, Wednesday 17:00 in Kampala, every house banner is the tribute', () => {
  for (const clock of [DURING, LAST_SECOND]) {
    const { render, tribute } = load(at(clock));
    for (const placement of getAdvertisingPlacements()) {
      const markup = render(placement.key, placement.label);
      assert.ok(markup.includes('class="mk-house-band mk-house-band--tribute" data-tribute="jose-chameleone"'), placement.key);
      assert.ok(markup.includes(`data-house-placement="${placement.key}"`), placement.key);
      assert.ok(markup.includes('aria-label="In memory of Jose Chameleone"'), placement.key);
      assert.ok(markup.includes(`<img src="${tribute.photo}?v=${tribute.version}" alt="Jose Chameleone on stage"`), placement.key);
      assert.ok(markup.includes(`<source media="${tribute.compactMedia}" srcset="${tribute.photoCompact}?v=${tribute.version}">`), placement.key);
      for (const line of tribute.lines) {
        assert.ok(markup.includes(`${line.lang ? ` lang="${line.lang}"` : ''}>${escape(line.text)}</span>`), `${placement.key}: ${line.text}`);
      }
      assert.ok(markup.includes('<span class="mk-tribute__name">Jose Chameleone</span> <span class="mk-tribute__years">1979\u00a0\u2013\u2060\u00a02026</span>'), placement.key);
      assert.equal((markup.match(/class="mk-tribute__line"/g) || []).length, 6, placement.key);
      assert.doesNotMatch(markup, /<button|candle is lit|Light a candle|data-tribute-count/, placement.key);
      assert.equal((markup.match(/<i style="--e:\d+"><\/i>/g) || []).length, 12, placement.key);
      assert.doesNotMatch(markup, /house-ads-v3|house-ads-vibe|mk-house-band--(?:strong|students|vibe-week)|mk-house-band__/, placement.key);
    }
  }
});

test('the words: English, Luganda and Swahili, three of his songs, read once to a screen reader', () => {
  const { tribute, band } = load(at(DURING));
  assert.deepEqual(JSON.parse(JSON.stringify(tribute.lines.map((line) => [line.text, line.lang || 'en']))), [
    ['Forever a legend.', 'en'],
    ['Wummula mirembe, Jose.', 'lg'],
    ['Enjoy life, like Jose did.', 'en'],
    ['Pumzika kwa amani, Jose.', 'sw'],
    ['Valu Valu. Jamila. Badilisha.', 'en'],
    ['Weebale nnyo, Jose.', 'lg']
  ]);
  const markup = band('home-featured');
  assert.ok(markup.includes('<span class="mk-tribute__sr">Forever a legend. Wummula mirembe, Jose. Enjoy life, like Jose did. Pumzika kwa amani, Jose. Valu Valu. Jamila. Badilisha. Weebale nnyo, Jose.</span>'));
  assert.ok(markup.includes('<span class="mk-tribute__lines" aria-hidden="true">'));
  // The years stay on one line.
  assert.equal(tribute.years, '1979\u00a0\u2013\u2060\u00a02026');
});

test('the tribute is not an advert: no "Sponsored" label, nothing to buy, no number to call', () => {
  const { render } = load(at(DURING));
  for (const placement of getAdvertisingPlacements()) {
    const markup = render(placement.key, placement.label);
    assert.doesNotMatch(markup, /Sponsored|Advertise|\/advertise|sponsored placement/i, placement.key);
    assert.doesNotMatch(markup, /0780\s*863\s*394|\+256|UGX|USh|WhatsApp|href=/i, placement.key);
  }
});

test('from 17:00 on Wednesday the usual banners are back, exactly as they were', () => {
  const back = load(at(BACK));
  const usual = load('?noskin=1');
  for (const placement of getAdvertisingPlacements()) {
    const markup = back.render(placement.key, placement.label);
    assert.equal(markup, usual.render(placement.key, placement.label), placement.key);
    assert.ok(markup.includes('/assets/house-ads-v3/' + placement.preview_image_url.split('/').pop().replace('.webp', '.mp4') + '?v=ny2027-1'), placement.key);
    assert.ok(markup.includes('Sponsored — Advertise here'), placement.key);
    assert.doesNotMatch(markup, /tribute/i, placement.key);
  }
  // The usual banner is drawn by main's own code: the tribute adds one line to it.
  const fn = source.slice(source.indexOf('function buildRevenuePlacementMarkup('), source.indexOf('function ensureRevenuePlacements()'));
  assert.doesNotMatch(fn, /HOUSE_AD_TRIBUTE/, 'another test may copy this function on its own');
  assert.match(fn, /const campaign = usingBundledImage \? activeHouseAdCampaign\(\) : null;\n  if \(campaign && campaign\.key === "tribute"\) return tributeBandMarkup\(slotKey\);/);
  // Main has had the tribute's line since #945, so the line is taken out of
  // both before they are compared: before the merge this said "main's code
  // plus one line", and it must not fail once main has that line too.
  const withoutTribute = (text) => text.replace('  if (campaign && campaign.key === "tribute") return tributeBandMarkup(slotKey);\n', '');
  const main = require('node:child_process').spawnSync('git', ['show', 'origin/main:assets/makaug-app.js'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (main.status === 0) {
    const was = main.stdout.slice(main.stdout.indexOf('function buildRevenuePlacementMarkup('), main.stdout.indexOf('function ensureRevenuePlacements()'));
    // Christmas 2026 banners changed the usual banner on purpose (new ?v=, still
    // frames for reduced motion). Undo just those lines before comparing with main.
    const withoutXmas = (text) => text
      .replace(/\n  \/\/ Christmas 2026 house banners[\s\S]*?\n    : "";/, '')
      .replace('<picture>${xmasStillSources}', '<picture>')
      .split('?v=xmas-20261214').join('?v=house-banners-20261023');
    // Main has had the Christmas banners since #1040, so they come out of both sides too:
    // otherwise this compared main's Christmas banner with this file's banner without one.
    // New Year 2027 banners changed the usual banner on purpose (video + poster,
    // ny2027-1). Put the Christmas form back before the comparison above.
    const withoutNewYearBanner = (text) => text
      .replace(/\n  \/\/ New Year 2027 house banners[\s\S]*?\n  const xmasStillSources = "";/, '')
      .replace('  const nyClass = nyBanner ? " mk-house-band--ny" : "";\n', '')
      .replace('${scrimClass}${nyClass}', '${scrimClass}')
      .replace(/\${nyBanner\n[\s\S]*?<\/picture>'}/, '<picture>${xmasStillSources}\n          <source media="(max-width: 640px)" srcset="${adminAttr(mobileImageUrl)}">\n          <img class="mk-house-band__image" src="${adminAttr(imageUrl)}" alt="" style="object-position:${adminAttr(backgroundPosition)}" loading="lazy" decoding="async">\n        </picture>')
      .split('?v=ny2027-1').join('?v=xmas-20261214')
      .replace(/\n\/\/ New Year 2027 banners: iOS[\s\S]*$/, '\n');
    assert.equal(withoutXmas(withoutTribute(withoutNewYearBanner(fn))), withoutXmas(withoutTribute(withoutNewYearBanner(was))));
    const ensure = (text) => text.slice(text.indexOf('function ensureRevenuePlacements()'), text.indexOf('async function hydrateRevenuePlacementCatalog()'));
    // New Year 2027 banners start their muted video after each placement is drawn.
    const withoutNewYear = (text) => text.replace('    startNewYearHouseBannerVideos(node);\n', '');
    assert.equal(withoutNewYear(ensure(source)), withoutNewYear(ensure(main.stdout)), 'placements are put on the page as before');
  }
});

test('the dates: on from 2 Dec, off at 14:00 UTC on Wed 9 Dec, whatever the visitor\'s own time zone', () => {
  const { on, active, tribute } = load('');
  assert.equal(Date.parse(tribute.endsAt), Date.UTC(2026, 11, 9, 14, 0, 0));
  assert.equal(new Date(Date.parse(tribute.endsAt)).getUTCDay(), 3, 'a Wednesday');
  assert.equal(on(Date.parse('2026-12-05T15:00:00+03:00'), ''), true, 'back on the Saturday afternoon it was asked for');
  assert.equal(on(Date.parse('2026-12-01T23:59:59+03:00'), ''), false);
  assert.equal(on(Date.parse('2026-12-02T00:00:00+03:00'), ''), true);
  assert.equal(on(Date.UTC(2026, 11, 9, 13, 59, 59), ''), true);
  assert.equal(on(Date.UTC(2026, 11, 9, 14, 0, 0), ''), false);
  assert.equal(on(Date.parse('2027-12-03T12:00:00+03:00'), ''), false, 'not again next year');
  assert.equal(on(NaN, ''), false);
  assert.equal(active(Date.parse(DURING)), tribute);
  assert.equal(active(Date.parse(BACK)), null);
  assert.equal(active(Date.parse('2026-11-25T12:00:00+03:00')).key, 'vibe-week');
  assert.equal(active(Date.parse('2026-11-30T00:00:00+03:00')), null);
});

test('it can be turned off at once, and looked at outside its dates', () => {
  const usual = load('?noskin=1').render('home-featured', 'Featured Properties');
  assert.equal(load(at(DURING, '&tribute=off')).render('home-featured', 'Featured Properties'), usual);
  assert.equal(load(at(DURING, '&noskin=1')).render('home-featured', 'Featured Properties'), usual);
  assert.match(load(at('2027-02-01T12:00:00+03:00', '&tribute=preview')).render('home-featured'), /mk-house-band--tribute/);
  assert.match(load(at(DURING, '&skin=preview')).render('home-featured'), /mk-house-band--vibe-week/);
});

test('a banner somebody has paid for keeps its own picture, words and label', () => {
  const { render, placements } = load(at(DURING));
  placements.set('home-featured', { preview_image_url: 'https://example.com/custom.webp', headline: 'Paid ad', cta_label: 'Book now', cta_url: 'https://example.com/book' });
  const paid = render('home-featured', 'Featured Properties');
  assert.match(paid, /Paid ad/);
  assert.match(paid, /Sponsored — Book now/);
  assert.doesNotMatch(paid, /tribute|Chameleone/i);
  assert.match(render('home-brokers', 'Featured Agents'), /mk-house-band--tribute/);
  placements.set('rent-grid', { is_active: false });
  assert.equal(render('rent-grid'), '');
});

test('Uganda only: another country\'s site keeps its own banners', () => {
  const za = load(at(DURING), { ACTIVE_LOCATION_COUNTRY: { countryCode: 'ZA' } });
  assert.equal(za.on(Date.parse(DURING), ''), false);
  assert.doesNotMatch(za.render('home-featured'), /tribute/);
  assert.match(load(at(DURING), { ACTIVE_LOCATION_COUNTRY: { countryCode: 'UG' } }).render('home-featured'), /mk-house-band--tribute/);
  assert.equal(loadStays(at(DURING), { countryCode: 'ZA' }).on(), false);
  assert.equal(loadStays(at(DURING), { countryCode: 'UG' }).on(), true);
});

test('the stays page draws the very same band, and its countdown is back on Wednesday', () => {
  const appHtml = load(at(DURING)).band('home-featured');
  const staysHtml = loadStays(at(DURING)).html();
  assert.equal(
    staysHtml.replace(' st-ad-wrap', '').replace(' id="st-countdown"', ''),
    appHtml.replace(/\n\s*/g, '').replace('data-house-placement="home-featured"', 'data-house-placement="short-term"')
  );
  const app = load('').tribute;
  const st = loadStays(at(DURING)).tribute;
  for (const key of ['slug', 'startsAt', 'endsAt', 'photo', 'photoCompact', 'compactMedia', 'version', 'name', 'years', 'photoAlt', 'label']) {
    assert.equal(st[key], app[key], key);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(st.lines)), JSON.parse(JSON.stringify(app.lines)));

  assert.equal(loadStays(at(DURING)).on(), true);
  assert.equal(loadStays(at(LAST_SECOND)).on(), true);
  assert.equal(loadStays(at(BACK)).on(), false);
  assert.equal(loadStays(at(DURING, '&tribute=off')).on(), false);
  assert.equal(loadStays(at(DURING, '&noskin=1')).on(), false);
  assert.equal(loadStays('?tribute=preview').on(Date.parse('2027-02-01T12:00:00+03:00')), true);
  assert.equal(loadStays('').on(Date.parse(DURING)), true);
  assert.equal(loadStays('').on(Date.parse(BACK)), false);

  assert.ok(staysHtml.includes('id="st-countdown" data-tribute="jose-chameleone" data-house-placement="short-term"'));
  assert.match(stays, /function adBannerHtml\(\) \{\s+var config = window\.__makaugShortTerm \|\| \{\};\s+if \(!config\.countdown\) return '';\s+if \(tributeAdsOn\(\)\) return tributeBannerHtml\(\);/);
  assert.match(index, /short-term\.js\?v=20261205-tribute/);
});

test('the photographs are in the repo, at twice the size they are shown, and light', () => {
  const { tribute } = load('');
  assert.deepEqual(Object.values(webpSize(path.join(root, tribute.photo))), [588, 400]);
  assert.deepEqual(Object.values(webpSize(path.join(root, tribute.photoCompact))), [278, 400]);
  for (const file of [tribute.photo, tribute.photoCompact]) {
    assert.ok(fs.statSync(path.join(root, file)).size < 60 * 1024, `${file} is light`);
  }
  assert.equal(fs.existsSync(path.join(root, 'assets/house-ads-tribute/tribute.webp')), false);
});

test('the band\'s styles: its own, under the tribute band, still for those who ask for less motion', () => {
  const rules = tributeRules();
  assert.ok(rules.length > 4000 && rules.length < 24000);
  // Every rule sits under the tribute band, so it cannot touch another banner,
  // and the site's ".mk-house-band picture" (fill the band) cannot win over it.
  const selectors = rules.replace(/@keyframes[\s\S]*?\n {4}\}\n/g, '').match(/^[ ]{4,6}[.#][^{\n]+(?=\{)/gm) || [];
  assert.ok(selectors.length > 40);
  for (const selector of selectors) {
    for (const part of selector.split(',')) assert.match(part.trim(), /^\.mk-house-band--tribute\b/, selector);
  }
  const multiLine = rules.match(/^ {4,6}\.mk-[^\n]*,\n(?: {4,6}\.mk-[^\n]*,\n)* {4,6}\.mk-[^\n]*\{/gm) || [];
  for (const block of multiLine) {
    for (const part of block.replace(/\{$/, '').split(',')) assert.match(part.trim(), /^\.mk-house-band--tribute\b/, block);
  }
  assert.match(rules, /\.mk-house-band--tribute \.mk-tribute__photo \{\s*position: relative;\s*inset: auto;\s*width: auto;/);
  assert.match(rules, /mask-image: linear-gradient\(to right, transparent 0, #000 22%, #000 58%, transparent 100%\)/);
  assert.match(rules, /container: mk-tribute \/ inline-size;/);
  assert.match(rules, /@container mk-tribute \(max-width: 760px\)/);
  assert.match(rules, /@container mk-tribute \(max-width: 560px\)/);
  assert.match(rules, /\.mk-house-band--tribute::before \{[^}]*#fcdc04[^}]*#d90000/);
  const still = rules.slice(rules.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(still, /\.mk-tribute__flame,[\s\S]*\.mk-tribute__embers i \{\s*animation: none !important;/);
  assert.match(still, /\.mk-house-band--tribute \.mk-tribute__line:first-child \{ opacity: 1; \}/);
  for (const name of rules.match(/@keyframes [\w-]+/g)) assert.match(name, /^@keyframes mk-tribute-/);
  // Six lines, 4.5 seconds each: the cycle in the styles is the markup's.
  assert.match(rules, /animation: mk-tribute-line 27s ease-in-out infinite;\s*animation-delay: calc\(var\(--i\) \* 4\.5s\);/);
  assert.match(rules, /16\.6% \{ opacity: 0;/);
  assert.doesNotMatch(rules, /__light|__count|__mini|__burst|is-flare|is-resting/);
});

test('the bundle the site serves carries the tribute, and nothing on the page talks to the server', () => {
  const built = fs.readFileSync(path.join(root, 'assets/build/makaug-app.min.js'), 'utf8');
  for (const piece of ['/assets/house-ads-tribute/jose-wide.webp', '2026-12-09T17:00:00+03:00', 'mk-tribute__line', 'Wummula mirembe, Jose.']) {
    assert.ok(built.includes(piece), `the bundle carries ${piece}`);
  }
  const tributeCode = source.slice(source.indexOf('const HOUSE_AD_TRIBUTE = {'), source.indexOf('function houseAdTributeOn('));
  assert.doesNotMatch(tributeCode, /fetch\(|addEventListener|localStorage/);
  assert.equal(fs.existsSync(path.join(root, 'services/tributeCandleService.js')), false);
  assert.equal(fs.readdirSync(path.join(root, 'db/migrations')).some((name) => /tribute/.test(name)), false);
});
