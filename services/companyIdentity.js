'use strict';

// Legal identity of the company that operates makaug.com, shown as visible
// text in the site-wide footer and on /contact (Google Ads appeal fixes,
// 1 Jan 2027). Change the company details HERE ONLY: the footer, the /contact
// page, the schema legalName and the tests all read this one object.
//
// The display line is the wording approved for the site on 1 Jan 2027. The
// registration number matches the URSB Certificate of Incorporation.
const COMPANY_IDENTITY = Object.freeze({
  legalName: 'MAKAUG ONLINE REAL ESTATE LTD',
  registrationLabel: 'URSB Reg. No.',
  registrationNumber: '80034870435842',
  address: 'Kabalagala, Makindye Division, Kampala, Uganda',
  postalAddress: 'P.O. Box 209646, Kampala GPO',
  displayLine: 'MAKAUG ONLINE REAL ESTATE LTD, URSB Reg. No. 80034870435842, Kabalagala, Makindye Division, Kampala, Uganda. P.O. Box 209646, Kampala GPO.',
  contactEmail: 'info@makaug.com',
  whatsappDisplay: '0780 863 394',
  whatsappUrl: 'https://wa.me/256780863394'
});

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

// The company line is a legal identity and is never translated.
function companyIdentityFooterHtml(identity = COMPANY_IDENTITY) {
  return `<div id="footer-company-identity" class="text-xs text-green-400 mt-1" data-company-identity="1" translate="no" data-no-translate>${escapeHtml(identity.displayLine)}</div>`;
}

// Adds the identity line straight after the copyright line in the shared
// footer. Idempotent, and leaves documents without that footer alone.
function injectCompanyIdentityFooter(html, identity = COMPANY_IDENTITY) {
  const source = String(html || '');
  if (!source.includes('id="footer-copyright"') || source.includes('data-company-identity="1"')) return source;
  const marker = /(<div id="footer-copyright"[^>]*>[\s\S]*?<\/div>)/;
  if (!marker.test(source)) return source;
  return source.replace(marker, (block) => `${block}\n        ${companyIdentityFooterHtml(identity)}`);
}

module.exports = {
  COMPANY_IDENTITY,
  companyIdentityFooterHtml,
  injectCompanyIdentityFooter,
  escapeHtml
};
