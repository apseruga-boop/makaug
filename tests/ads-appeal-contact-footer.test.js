'use strict';

// Google Ads appeal fixes (1 Jan 2027): visible company identity in the
// footer, a real /contact page, and the Google Ads gtag slot.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { COMPANY_IDENTITY, injectCompanyIdentityFooter } = require('../services/companyIdentity');
const { sanitizePublicHtml, isKnownPublicRoute } = require('../services/publicHtmlSanitizer');
const { resolvePublicPathAlias } = require('../services/publicPathAliases');
const { publicPageSeoFor, sitemapEntries } = require('../services/publicSeoService');

const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

test('company identity comes from one constant and is injected once after the copyright line', () => {
  const once = injectCompanyIdentityFooter(indexHtml);
  assert.equal(once.split('data-company-identity="1"').length - 1, 1);
  assert.equal(injectCompanyIdentityFooter(once), once);
  const block = once.match(/<div id="footer-company-identity"[\s\S]*?<\/div>\s*(?=<span class="block mt-0.5">)?/);
  assert.ok(once.indexOf('footer-company-identity') > once.indexOf('id="footer-copyright"'));
  assert.ok(once.includes(COMPANY_IDENTITY.displayLine));
  assert.equal(COMPANY_IDENTITY.displayLine, 'MAKAUG ONLINE REAL ESTATE LTD, URSB Reg. No. 80034870435842, Kabalagala, Makindye Division, Kampala, Uganda. P.O. Box 209646, Kampala GPO.');
  assert.ok(!once.includes('WHISPERS GLOBAL'));
  assert.ok(block);
});

test('/contact is a known route and no longer redirects to /help', () => {
  assert.equal(isKnownPublicRoute('/contact'), true);
  assert.equal(resolvePublicPathAlias('/contact', '/contact'), '');
  assert.equal(resolvePublicPathAlias('/contact/', '/contact/'), '');
  assert.equal(resolvePublicPathAlias('/faq', '/faq'), '/help');
});

test('/contact page shows company details, email, WhatsApp and a mailto link', () => {
  const html = sanitizePublicHtml(indexHtml, { pathname: '/contact' });
  assert.match(html, /id="page-contact"/);
  assert.match(html, /id="contact-company-details"/);
  for (const value of [COMPANY_IDENTITY.legalName, COMPANY_IDENTITY.registrationNumber, COMPANY_IDENTITY.contactEmail]) {
    assert.ok(html.includes(value), value);
  }
  assert.ok(html.includes('href="mailto:info@makaug.com"'));
  assert.ok(html.includes(COMPANY_IDENTITY.displayLine));
  assert.ok(html.includes('href="https://wa.me/256780863394"'));
  assert.ok(html.includes('0780 863 394'));
});

test('/help keeps its own content', () => {
  const html = sanitizePublicHtml(indexHtml, { pathname: '/help' });
  assert.match(html, /id="help-request-form"/);
  assert.doesNotMatch(html, /id="contact-company-details"/);
});

test('/contact is indexable with a self canonical and is in the sitemap', () => {
  const seo = publicPageSeoFor('/contact');
  assert.equal(seo.canonical, 'https://makaug.com/contact');
  assert.equal(seo.robots, 'index,follow');
  const locs = sitemapEntries({}, 'https://makaug.com').map((e) => e.loc);
  assert.ok(locs.includes('https://makaug.com/contact'));
  assert.ok(locs.includes('https://makaug.com/help'));
});

test('footer links to /contact', () => {
  assert.match(indexHtml, /id="footer-link-contact" href="\/contact"/);
});

test('new visible strings are translated in all eight non-English site packs', () => {
  for (const lang of ['lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
    const phrases = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'i18n', `site-${lang}.json`), 'utf8')).phrases;
    for (const key of ['Contact us', 'Email us', 'Address']) {
      assert.ok(phrases[key], `${lang}: ${key}`);
    }
  }
});

test('schema Organization legalName is the operating company', () => {
  const { publicOrganizationNode } = require('../services/publicOrganizationSchema');
  assert.equal(publicOrganizationNode().legalName, 'MAKAUG ONLINE REAL ESTATE LTD');
});
