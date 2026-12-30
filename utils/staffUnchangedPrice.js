'use strict';

// Preview & edit submits the whole form, including price controls the moderator
// did not touch. Remove those echoed controls before normalizing the edit so
// the stored price, currencies and their extra_fields copies stay untouched.
const { PRICE_PERIOD_FORM_OPTIONS, normalizePricePeriod, pricePeriodSection } = require('../config/pricePeriods');
const { CANONICAL_PROPERTY_CURRENCY, configuredUsdToUgxRate } = require('./propertyPriceCurrency');

const PRICE_FIELDS = [
  'price', 'price_currency', 'price_original_currency', 'price_original',
  'price_fx_rate_ugx', 'price_fx_as_of', 'price_on_application',
  'price_period', 'price_unit'
];
const ALIASES = ['pricePeriod', 'period', 'priceOnApplication', 'priceCurrency'];

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const blank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const upper = (v) => String(v ?? '').trim().toUpperCase();
const truthy = (v) => v === true || ['true', '1', 'yes', 'y', 'on'].includes(String(v ?? '').trim().toLowerCase());

function sameNumber(a, b, zeroIsBlank = false) {
  const parse = (v) => {
    if (blank(v)) return null;
    const s = String(v).trim();
    const cleaned = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replace(/,/g, '') : s;
    const n = Number(cleaned);
    if (!Number.isFinite(n)) return NaN;
    return zeroIsBlank && n === 0 ? null : n;
  };
  const x = parse(a);
  const y = parse(b);
  return !Number.isNaN(x) && !Number.isNaN(y) && x === y;
}

function unit(v) {
  const s = String(v ?? '').trim().toLowerCase().replace(/[\s/.-]+/g, '_');
  if (!s) return 'total';
  if (s === 'peracre') return 'per_acre';
  if (s === 'perdecimal') return 'per_decimal';
  return s;
}

function period(v) {
  if (blank(v)) return '';
  return normalizePricePeriod(String(v).trim().toLowerCase());
}

function sameTime(a, b) {
  if (blank(a) || blank(b)) return blank(a) && blank(b);
  const x = new Date(a).getTime();
  const y = new Date(b).getTime();
  return Number.isFinite(x) && x === y;
}

function displayedFallbackPeriod(existing) {
  const type = String(existing.listing_type || 'sale').toLowerCase();
  let transaction = String(existing.transaction_type || '').toLowerCase();
  if (!['sale', 'rent'].includes(transaction)) {
    transaction = ['month', 'week', 'year', 'semester', 'night', 'acre_yr'].includes(period(existing.price_period))
      ? 'rent' : 'sale';
  }
  const section = pricePeriodSection(type, transaction) || 'sale';
  return PRICE_PERIOD_FORM_OPTIONS[section] || [];
}

function staffPriceInputUnchanged(existing = {}, patch = {}) {
  const extra = existing.extra_fields && typeof existing.extra_fields === 'object' && !Array.isArray(existing.extra_fields)
    ? existing.extra_fields : {};
  const storedSource = upper(existing.price_original_currency || extra.price_original_currency || CANONICAL_PROPERTY_CURRENCY);
  // The editor's currency control only offers the canonical currency and USD.
  const displayedSource = storedSource === 'USD' ? 'USD'
    : (storedSource === 'UGX' || !storedSource ? CANONICAL_PROPERTY_CURRENCY : storedSource);

  if (has(patch, 'price') && !sameNumber(patch.price, existing.price, true)) return false;

  if (has(patch, 'price_original_currency') && patch.price_original_currency != null) {
    const submitted = upper(patch.price_original_currency);
    const uiCanonical = displayedSource !== 'USD' && displayedSource !== CANONICAL_PROPERTY_CURRENCY
      ? 'UGX' : displayedSource;
    if (submitted !== storedSource && submitted !== displayedSource && submitted !== uiCanonical) return false;
    // With two currency fields the editor hard-codes price_currency to the
    // canonical currency. A different explicit value is still a change unless
    // it matches the stored currency.
    if (has(patch, 'price_currency') && patch.price_currency != null) {
      const c = upper(patch.price_currency);
      if (c !== CANONICAL_PROPERTY_CURRENCY && c !== upper(existing.price_currency)) return false;
    }
  } else if (has(patch, 'price_currency') && patch.price_currency != null) {
    const c = upper(patch.price_currency);
    if (c !== upper(existing.price_currency) && c !== storedSource) return false;
  }

  const original = existing.price_original ?? extra.price_original ?? null;
  if (has(patch, 'price_original')) {
    const matchesStored = sameNumber(patch.price_original, existing.price_original);
    const matchesDisplayed = sameNumber(patch.price_original, original);
    if (!matchesStored && !matchesDisplayed) return false;
  }

  if (has(patch, 'price_fx_rate_ugx')) {
    const displayedRate = existing.price_fx_rate_ugx ?? extra.price_fx_rate_ugx ?? configuredUsdToUgxRate();
    if (!sameNumber(patch.price_fx_rate_ugx, existing.price_fx_rate_ugx)
      && !sameNumber(patch.price_fx_rate_ugx, displayedRate)) return false;
  }

  if (has(patch, 'price_fx_as_of') && !sameTime(patch.price_fx_as_of, existing.price_fx_as_of)) return false;

  const storedPeriod = existing.price_period ?? '';
  const incomingPeriod = has(patch, 'price_period') ? patch.price_period
    : (has(patch, 'pricePeriod') ? patch.pricePeriod : (has(patch, 'period') ? patch.period : undefined));
  if (incomingPeriod !== undefined && period(incomingPeriod) !== period(storedPeriod)) {
    // A browser select shows its first option when the stored period is empty
    // or is not offered for this listing type.
    const options = displayedFallbackPeriod(existing).map((o) => period(o.value));
    const echo = options.length > 0 && !options.includes(period(storedPeriod)) && period(incomingPeriod) === options[0];
    if (!echo) return false;
  }

  const shownPoa = period(storedPeriod) === 'poa'
    || existing.price_on_application === true
    || ((extra.price_on_application === true || extra.price_upon_application === true)
      && !(Number(existing.price) > 1));
  for (const key of ['price_on_application', 'priceOnApplication']) {
    if (!has(patch, key)) continue;
    const incoming = truthy(patch[key]);
    if (incoming !== shownPoa && incoming !== (existing.price_on_application === true)) return false;
  }

  if (has(patch, 'priceCurrency') && upper(patch.priceCurrency) !== upper(existing.price_currency)) return false;
  return true;
}

function withoutUnchangedStaffPrice(existing = {}, patch = {}) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { patch, preserve: false };
  if (!staffPriceInputUnchanged(existing, patch)) return { patch, preserve: false };
  const next = { ...patch };
  for (const key of [...PRICE_FIELDS, ...ALIASES]) {
    if (key !== 'price_unit') delete next[key];
  }
  const extra = existing.extra_fields && typeof existing.extra_fields === 'object' ? existing.extra_fields : {};
  if (has(next, 'price_unit')) {
    const displayedUnit = unit(existing.price_unit || extra.price_unit);
    if (unit(next.price_unit) === displayedUnit) delete next.price_unit;
  }
  return { patch: next, preserve: true };
}

module.exports = { staffPriceInputUnchanged, withoutUnchangedStaffPrice, PRICE_FIELDS };
