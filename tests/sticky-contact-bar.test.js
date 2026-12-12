'use strict';

// Lead boost change 3 (Arthur, 9 Dec 2026): the phone listing page's sticky
// WhatsApp and Call bar is the "sticky_bar" surface. Its taps reach the lister
// through the existing tracking (/go/contact, contact_events) and its views are
// counted (POST /go/impression, contact_impressions) only when it can reach the
// lister. makaug's own floating WhatsApp button moves above it on phones.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'assets/makaug-app.js'), 'utf8');

function fnSource(name) {
  const start = app.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  let i = app.indexOf('{', app.indexOf(')', app.indexOf('} = {}', start) > 0 && app.indexOf('} = {}', start) < start + 400 ? app.indexOf('} = {}', start) + 6 : start));
  let depth = 0;
  for (; i < app.length; i += 1) {
    if (app[i] === '{') depth += 1;
    else if (app[i] === '}') { depth -= 1; if (depth === 0) return app.slice(start, i + 1); }
  }
  throw new Error(`could not read ${name}`);
}

function barSandbox() {
  const ctx = {
    MAKAUG_SUPPORT_WHATSAPP: '256780863394',
    propertyDetailContactTheme: () => ({ primary: 'p', secondary: 's', icon: 'i', bar: 'b' }),
    normalizePhoneInput: (v) => String(v || '').trim(),
    adminAttr: (v) => String(v).replace(/"/g, '&quot;'),
    adminEscape: (v) => String(v),
    translatePropertyUi: (v) => v,
    formatPublicPhoneDisplay: (v) => `•••${String(v).slice(-3)}`,
    buildWhatsAppUrl: (to, text) => `https://wa.me/${String(to).replace(/\D/g, '')}?text=${encodeURIComponent(text || '')}`,
    getPropertyShareUrl: () => 'https://makaug.com/property/x'
  };
  vm.createContext(ctx);
  vm.runInContext(fnSource('detailMobileContactBarHtml'), ctx);
  return ctx;
}

test('the bar renders WhatsApp and Call to the lister, tagged sticky_bar, with the prefilled text', () => {
  const ctx = barSandbox();
  const html = ctx.detailMobileContactBarHtml({ type: 'rent', callPhone: '+256700000111', whatsappPhone: '+256700000111', contactMessage: 'Hello, I am writing to enquire', detailIdArg: "'abc'" });
  assert.match(html, /id="property-detail-mobile-contact-bar" data-sticky-contactable="1"/);
  assert.match(html, /lg:hidden fixed inset-x-0 bottom-0/, 'phones only; desktop unchanged');
  assert.match(html, /href="tel:\+256700000111" data-contact-surface="sticky_bar"/);
  assert.match(html, /href="https:\/\/wa\.me\/256700000111\?text=Hello%2C%20I%20am%20writing%20to%20enquire"[^>]*data-contact-surface="sticky_bar"/);
  assert.match(html, /recordListingWhatsappClick\('abc'/);
});

test('a found-online listing with only its source keeps its source button; the makaug fallback is not counted', () => {
  const ctx = barSandbox();
  const source = ctx.detailMobileContactBarHtml({ type: 'rent', sourceUrl: 'https://www.tiktok.com/@x/video/1' });
  assert.match(source, /data-sticky-contactable="1"/);
  assert.match(source, /data-contact-channel="source" data-contact-surface="sticky_bar"/);
  assert.doesNotMatch(source, /wa\.me|tel:/, 'no WhatsApp or call to a poster who did not publish a number');
  const none = ctx.detailMobileContactBarHtml({ type: 'rent', property: { title: 'House' } });
  assert.match(none, /data-sticky-contactable="0"/);
  assert.doesNotMatch(none, /data-contact-surface="sticky_bar"/);
  assert.match(none, /wa\.me\/256780863394/);
});

test('taps in the bar are tracked as sticky_bar', () => {
  const ctx = { currentPage: 'detail' };
  vm.createContext(ctx);
  vm.runInContext(fnSource('contactSurfaceForElement'), ctx);
  const inBar = { getAttribute: () => '', closest: (sel) => (sel === '#property-detail-mobile-contact-bar' ? {} : null), classList: { contains: () => false } };
  assert.equal(ctx.contactSurfaceForElement(inBar), 'sticky_bar');
  const tagged = { getAttribute: (n) => (n === 'data-contact-surface' ? 'sticky_bar' : ''), closest: () => null };
  assert.equal(ctx.contactSurfaceForElement(tagged), 'sticky_bar');
  const elsewhere = { getAttribute: () => '', closest: () => null, classList: { contains: () => false } };
  assert.equal(ctx.contactSurfaceForElement(elsewhere), 'listing_detail');
});

test('a view is logged once per listing on phones, only when the bar reaches the lister', () => {
  const sent = [];
  const bar = { attr: '1', getAttribute() { return this.attr; } };
  let desktop = false;
  const ctx = {
    document: { getElementById: (id) => (id === 'property-detail-mobile-contact-bar' ? bar : null) },
    window: { matchMedia: () => ({ matches: desktop }) },
    logContactImpression: (surface, id) => { sent.push([surface, id]); return true; }
  };
  vm.createContext(ctx);
  vm.runInContext(fnSource('logStickyContactBarImpression'), ctx);
  assert.equal(ctx.logStickyContactBarImpression({ id: 'L1' }), true);
  assert.deepEqual(sent, [['sticky_bar', 'L1']]);
  bar.attr = '0';
  assert.equal(ctx.logStickyContactBarImpression({ id: 'L2' }), false);
  bar.attr = '1'; desktop = true;
  assert.equal(ctx.logStickyContactBarImpression({ id: 'L3' }), false);
  assert.equal(sent.length, 1);
  assert.match(app, /showPage\("detail"\);\n  logStickyContactBarImpression\(p\);/);
});

test('makaug\'s floating WhatsApp button moves above the bar on phones, and page content keeps its spacer', () => {
  const css = fs.readFileSync(path.join(root, 'assets/design-refresh-1104.css'), 'utf8');
  assert.match(css, /@media \(max-width: 1023\.98px\) \{\s*body:has\(#page-detail\.active #property-detail-mobile-contact-bar\) #floating-whatsapp-link \{ bottom: calc\(env\(safe-area-inset-bottom, 0px\) \+ 88px\); \}/);
  assert.match(app, /\$\{mobileContactBarHtml\}\n    <div class="lg:hidden h-24" aria-hidden="true"><\/div>/);
  assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /design-refresh-1104\.css\?v=20261212-sticky-bar/);
});
