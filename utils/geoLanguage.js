'use strict';

// Country-based language personalization (27 Dec 2026).
// Cloudflare adds the visitor's country as the CF-IPCountry header. The
// uncached GET /api/geo endpoint turns it into a suggested site language for
// the 9 supported languages. The server HTML itself always stays English so
// SEO and the Cloudflare page cache are unaffected; the browser applies the
// suggestion client-side (see assets/makaug-app.js).

const ARABIC_COUNTRIES = [
  'SD', 'EG', 'SA', 'QA', 'KW', 'BH', 'OM', 'YE', 'IQ',
  'JO', 'LB', 'SY', 'PS', 'LY', 'TN', 'DZ', 'MA', 'MR'
];

const COUNTRY_LANGUAGE = Object.freeze(Object.assign(
  Object.fromEntries(ARABIC_COUNTRIES.map((code) => [code, 'ar'])),
  {
    ET: 'am', // Ethiopia
    TZ: 'sw', // Tanzania
    AE: 'en', // UAE: English (expats / diaspora)
    KE: 'en' // Kenya: English
  }
));

const SUPPORTED_GEO_LANGUAGES = Object.freeze(['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']);

// Returns an uppercased 2-letter ISO country code, or null for missing,
// invalid, unknown (XX) or Tor (T1) values.
function normalizeGeoCountry(value) {
  const code = String(Array.isArray(value) ? value[0] : value || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return null;
  if (code === 'XX' || code === 'T1') return null;
  return code;
}

// Known country -> its default language ('en' when the country has no
// non-English default). Unknown country -> null.
function languageForCountry(value) {
  const country = normalizeGeoCountry(value);
  if (!country) return null;
  return COUNTRY_LANGUAGE[country] || 'en';
}

function geoPayloadForCountry(value) {
  const country = normalizeGeoCountry(value);
  return { country, suggestedLang: country ? languageForCountry(country) : null };
}

function createGeoRouter() {
  const express = require('express');
  const router = express.Router();
  const handler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('CDN-Cache-Control', 'no-store');
    res.setHeader('Cloudflare-CDN-Cache-Control', 'no-store');
    res.setHeader('Vary', 'CF-IPCountry');
    res.status(200).json(geoPayloadForCountry(req.headers['cf-ipcountry']));
  };
  router.get('/', handler);
  router.head('/', handler);
  return router;
}

module.exports = {
  ARABIC_COUNTRIES,
  COUNTRY_LANGUAGE,
  SUPPORTED_GEO_LANGUAGES,
  normalizeGeoCountry,
  languageForCountry,
  geoPayloadForCountry,
  createGeoRouter
};
