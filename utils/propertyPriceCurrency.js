const DEFAULT_USD_TO_UGX_RATE = 3800;
const DEFAULT_USD_TO_ZAR_RATE = 18;
const DEFAULT_EUR_TO_ZAR_RATE = 21;
const DEFAULT_GBP_TO_ZAR_RATE = 24;
const ACTIVE_COUNTRY_CODE = String(process.env.COUNTRY_CODE || 'UG').trim().toUpperCase();
const CANONICAL_PROPERTY_CURRENCY = ACTIVE_COUNTRY_CODE === 'ZA' ? 'ZAR' : 'UGX';
const SUPPORTED_PROPERTY_PRICE_CURRENCIES = new Set(
  ACTIVE_COUNTRY_CODE === 'ZA' ? ['ZAR', 'USD', 'EUR', 'GBP'] : ['UGX', 'USD']
);

function configuredUsdToUgxRate() {
  const configured = Number(process.env.USD_TO_UGX_RATE || process.env.USD_TO_UGX_GUIDE_RATE);
  return Number.isFinite(configured) && configured > 0
    ? configured
    : DEFAULT_USD_TO_UGX_RATE;
}

function configuredRateToCanonicalCurrency(currency = 'USD') {
  const normalized = String(currency || '').toUpperCase();
  if (normalized === CANONICAL_PROPERTY_CURRENCY) return 1;
  if (CANONICAL_PROPERTY_CURRENCY === 'UGX' && normalized === 'USD') return configuredUsdToUgxRate();
  const defaults = { USD: DEFAULT_USD_TO_ZAR_RATE, EUR: DEFAULT_EUR_TO_ZAR_RATE, GBP: DEFAULT_GBP_TO_ZAR_RATE };
  const configured = Number(process.env[`${normalized}_TO_ZAR_RATE`]);
  return Number.isFinite(configured) && configured > 0 ? configured : (defaults[normalized] || NaN);
}

function normalizePropertyPriceCurrency(value = CANONICAL_PROPERTY_CURRENCY) {
  const normalized = String(value || CANONICAL_PROPERTY_CURRENCY).trim().toUpperCase();
  if (normalized === 'USH' || normalized === 'UGS') return 'UGX';
  if (normalized === 'R' || normalized === 'RAND') return 'ZAR';
  return SUPPORTED_PROPERTY_PRICE_CURRENCIES.has(normalized) ? normalized : '';
}

function sourceCurrencyForValue(value, explicitCurrency = '') {
  const explicit = String(explicitCurrency || '').trim();
  if (explicit) return normalizePropertyPriceCurrency(explicit);
  const raw = String(value ?? '').trim();
  if (ACTIVE_COUNTRY_CODE === 'ZA') {
    if (/\b(?:UGX|USH|RWF|FRW|KES|KSH|TZS|TSH|INR|LKR|NGN)\b|₹|₦/i.test(raw)) return '';
    if (/(?:^|\s)(?:USD|US\$)\s*[\d.]|\$\s*[\d.]/i.test(raw)) return 'USD';
    if (/(?:^|\s)EUR\s*[\d.]|€\s*[\d.]/i.test(raw)) return 'EUR';
    if (/(?:^|\s)GBP\s*[\d.]|£\s*[\d.]/i.test(raw)) return 'GBP';
    if (/(?:^|[\s(])R\s*\d|\bZAR\s*\d/i.test(raw)) return 'ZAR';
    return 'ZAR';
  }
  // Euro, sterling and other non-USD currencies are not converted into UGX.
  // A €159.000 Amsterdam price must stay flagged, not become USh 159,000,000.
  if (/(?:€|£|₹|\b(?:EUR|EURO|GBP|ZAR|RWF|FRW|KES|KSH|TZS|TSH|INR|LKR|IDR|NGN)\b|\brs\.?\s*\d|\brp\.?\s*\d|\blakhs?\b|\bcrores?\b|(?:^|[^\w])R\s*\d)/i.test(raw)) return '';
  return /(?:^|\s)(?:USD|US\$)\s*[\d.]|\$\s*[\d.]/i.test(raw) ? 'USD' : 'UGX';
}

// Above this a "USD" original is almost certainly a shilling figure that was
// tagged USD (and would be multiplied by ~3,800 again).
const MAX_PLAUSIBLE_USD_ORIGINAL = 3_000_000;

const GROUPED = '\u2063';
const MULTIPLIERS = { b: 1e9, bn: 1e9, billion: 1e9, billions: 1e9, m: 1e6, mn: 1e6, million: 1e6, millions: 1e6, k: 1e3, thousand: 1e3, thousands: 1e3 };

/**
 * Find the price in free text. It prefers the number next to a currency or a
 * price word ("UGX 9,500,000", "$2000/mo", "price 650m"), reads b/bn/m/k, and
 * for "X or Y" takes the first. Numbers that are bedrooms, plot sizes,
 * distances or phone numbers are skipped. Returns { amount, currency } where
 * currency is 'UGX' / 'USD' when the text says so next to the number, else ''.
 */
const EUROPEAN_DECIMAL_MAGNITUDE = /\b\d{1,3},\d{1,2}\s*(?:bn|billions?|b|mn|millions?|m|k|thousands?)\b/gi;
const EUROPEAN_DECIMAL_COMMA = /(\d{1,3}),(\d{1,2})(?=\s*(?:bn|billions?|b|mn|millions?|m|k|thousands?)\b)/gi;

function acceptEuropeanDecimalMagnitudes(value) {
  return String(value ?? '').replace(EUROPEAN_DECIMAL_COMMA, '$1.$2');
}

function hasExplicitPriceCurrencyMarker(value) {
  return /\b(?:ugx|ush|shs?|usd|zar)\b|(?:^|\s)us\$\s*[\d.]|\$\s*[\d.]|(?:^|[^\w])r\s*\d/i.test(String(value ?? ''));
}

// "500M From Tarmac" and "500 metres from the main road" are distances.
// The M/m is metres, not a million. A later "30M to 40M" is the price.
function maskRoadDistanceAmounts(value) {
  return String(value ?? '').replace(
    /\b\d+(?:\.\d+)?\s*(?:metres?|meters?|m)\s+(?:off|from)\s+(?:the\s+)?(?:tarmac|main\s+road|road)\b/gi,
    ' '
  );
}

function parseSourcePrice(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return { amount: Math.round(value), currency: '' };
  // A figure written with thousands separators ("1,000,000,000") is marked
  // with GROUPED so a 10-digit grouped price isn't mistaken for a phone number.
  // "18,5M" is a European decimal, not the "5M" after the comma. Keep it only
  // when a currency marker is already written next to it; otherwise drop it
  // so it cannot become UGX 5,000,000.
  const original = maskRoadDistanceAmounts(value);
  const prepared = hasExplicitPriceCurrencyMarker(original)
    ? acceptEuropeanDecimalMagnitudes(original)
    : original.replace(EUROPEAN_DECIMAL_MAGNITUDE, ' ');
  let raw = prepared.toLowerCase()
    .replace(/\b\d{1,3}(?:[, ]\d{3})+\b/g, (figure) => `${figure}${GROUPED}`)
    .replace(/(\d),(?=\d{3}\b)/g, '$1') // 9,500,000 -> 9500000
    .replace(/(\d)\s(?=\d{3}\b)/g, '$1'); // 9 500 000 -> 9500000
  const rx = /(?<!\d,)(ugx|ush|shs?|usd|us\$|\$)?\s*(\d+(?:\.\d+)?)\u2063?\s*(bn|billions?|b|mn|millions?|m|k|thousands?)?(?=ugx|ush|shs|usd|[^a-z0-9]|$)\s*(ugx|ush|shs?|usd|\/=|\/-)?/g;
  const candidates = [];
  let m;
  while ((m = rx.exec(raw))) {
    if (!m[2]) continue;
    const start = m.index;
    const end = m.index + m[0].length;
    const before = raw.slice(Math.max(0, start - 24), start);
    const after = raw.slice(end, end + 18);
    const near = raw.slice(Math.max(0, start - 2), Math.min(raw.length, end + 3));
    const suffix = m[3] || '';
    const amount = Number(m[2]) * (MULTIPLIERS[suffix] || 1);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const curToken = m[1] || m[4] || '';
    const currency = /usd|\$/.test(curToken) ? 'USD' : (/ugx|ush|shs?|\/=|\/-/.test(curToken) ? 'UGX' : '');
    let score = 0;
    if (curToken) score += 4;
    if (suffix) score += 2;
    if (/(price|cost|asking|selling at|sale price|going for|rent|@|\bat\b|for\b|only|negotiable|nego)\W*$/.test(before)) score += 2;
    if (/^\s*(per|\/|a)\s*(month|mo|year|yr|semester|sem|night)/.test(after)) score += 2;
    if (/^\s*(bed|bedroom|br\b|bath|toilet|acre|decimal|ft|feet|sqm|sq|m2|km|miles?|minutes?|mins?|%|units?|rooms?|storey|floors?|plots?\b)/.test(after)) score -= 8;
    if (/^(?:m|mn)$/.test(suffix) && /^\s*(?:off|from)\s+(?:the\s+)?(?:tarmac|main\s+road|road)\b/.test(after)) score -= 12;
    if (/^\s*(?:metres?|meters?)\s+(?:off|from)\s+/.test(after)) score -= 12;
    // "30M to 40M" is a price range. Prefer it (the lower end, which is first)
    // over a lone shorthand figure.
    if (/^\s*(?:-|–|—|to)\s*\d/.test(after) || /\d(?:\s*(?:bn|billions?|b|mn|millions?|m|k|thousands?))?\s*(?:-|–|—|to)\s*$/.test(before)) score += 4;
    if (/x\s*$/.test(before) || /^\s*x\s*\d/.test(after) || /\d\s*x\s*\d/.test(near)) score -= 8; // 50x100
    const integerDigits = m[2].split('.')[0].length;
    const numberEnd = m.index + m[0].indexOf(m[2]) + m[2].length;
    const grouped = raw.charAt(numberEnd) === GROUPED;
    if (/^(?:0|256)7\d{8}$/.test(m[2]) || (m[2].length >= 10 && !suffix && !grouped)) score -= 8; // phone numbers
    // C17: "+2567507535461.2K views" is a phone number run into a view count
    // (it was read as UGX 2.57 quadrillion). An ungrouped 10+ digit figure with
    // a k/m/b suffix, a "+" in front, or a views/followers/likes count after is
    // never a price.
    if ((integerDigits >= 10 && !grouped && suffix) || /\+\s*$/.test(before)) score -= 12;
    if (/^\s*(views?|followers?|likes?|comments?|shares?|subscribers?|plays?|watching|reposts?)\b/.test(after)) score -= 12;
    // A shorthand suffix on an already-long figure ("1300000m") is a typo, not
    // a price: don't multiply it again.
    if (suffix && integerDigits >= 5) score -= 12;
    if (amount < 1000 && !suffix && !curToken) score -= 3;
    candidates.push({ amount: Math.round(amount), currency, score, start });
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => (b.score - a.score) || (a.start - b.start));
  const best = candidates[0];
  if (best.score < -2) return null;
  return { amount: best.amount, currency: best.currency };
}

function sourcePriceAmount(value) {
  const parsed = parseSourcePrice(value);
  return parsed ? parsed.amount : null;
}

function propertyPriceMetadata(value, options = {}) {
  const prepared = options.ugandaConfirmed ? acceptEuropeanDecimalMagnitudes(value) : value;
  const parsed = parseSourcePrice(prepared);
  // The currency written next to the chosen number wins over a "$" elsewhere in
  // the text ("USh 9,500,000 … $" was read as USD and multiplied by 3,800).
  const currency = options.currency
    ? normalizePropertyPriceCurrency(options.currency)
    : (ACTIVE_COUNTRY_CODE !== 'ZA' && parsed?.currency ? parsed.currency : sourceCurrencyForValue(prepared, ''));
  if (!currency) {
    return {
      price: null,
      price_currency: null,
      price_original_currency: null,
      price_original: null,
      price_fx_rate_ugx: null,
      price_fx_as_of: null,
      supported: false,
      rejection_reason: 'unsupported_property_price_currency'
    };
  }
  const originalAmount = parsed ? parsed.amount : null;
  // A dollar figure written with its million ("$20M", "USD 20 million") is
  // dollars, however large: the caller says so (10 Dec 2026).
  // "$5m" / "$5 million" written in the price text is dollars too, as long as
  // the converted shilling price stays sensible (27 Dec 2026).
  const usdEvidence = [prepared, options.evidenceText].map((part) => (typeof part === 'string' ? part : '')).join(' ');
  const usdLooksLikeShillings = usdOriginalLooksLikeShillings(originalAmount, usdEvidence, {
    category: options.category,
    transactionType: options.transactionType,
    pricePeriod: options.pricePeriod
  });
  if (currency === 'USD' && CANONICAL_PROPERTY_CURRENCY === 'UGX' && Number(originalAmount) > MAX_PLAUSIBLE_USD_ORIGINAL && options.usdMagnitudeWritten !== true && usdLooksLikeShillings) {
    return {
      price: null,
      price_currency: CANONICAL_PROPERTY_CURRENCY,
      price_original_currency: null,
      price_original: null,
      price_fx_rate_ugx: null,
      price_fx_as_of: null,
      supported: false,
      rejection_reason: 'usd_original_looks_like_ugx'
    };
  }
  if (!Number.isFinite(originalAmount) || originalAmount <= 0) {
    return {
      price: null,
      price_currency: CANONICAL_PROPERTY_CURRENCY,
      price_original_currency: currency,
      price_original: null,
      price_fx_rate_ugx: null,
      price_fx_as_of: null,
      supported: true,
      rejection_reason: ''
    };
  }

  const optionRate = currency === 'USD'
    ? Number(options.usdToUgxRate || options.usdToZarRate)
    : Number(options[`${currency.toLowerCase()}ToZarRate`]);
  const fxRate = currency === CANONICAL_PROPERTY_CURRENCY
    ? 1
    : (Number.isFinite(optionRate) && optionRate > 0 ? optionRate : configuredRateToCanonicalCurrency(currency));
  return {
    price: Math.round(originalAmount * fxRate),
    // `price` is the canonical country value used by search and sorting.
    // Preserve source-currency provenance separately.
    price_currency: CANONICAL_PROPERTY_CURRENCY,
    price_original_currency: currency,
    price_original: originalAmount,
    price_fx_rate_ugx: currency === CANONICAL_PROPERTY_CURRENCY ? null : fxRate,
    price_fx_rate: currency === CANONICAL_PROPERTY_CURRENCY ? null : fxRate,
    price_fx_as_of: currency !== CANONICAL_PROPERTY_CURRENCY
      ? (options.fxAsOf || new Date().toISOString())
      : null,
    supported: true,
    rejection_reason: ''
  };
}

// A "USD" original above MAX_PLAUSIBLE_USD_ORIGINAL is usually a shilling
// figure tagged USD. It is genuine dollars only when the listing's own text
// writes that same figure as dollars ("$5m", "$5 million", "USD 5,000,000")
// and the converted shilling price is sensible for the category.
const { PRICE_BOUNDS_UGX, priceBoundKind } = require('./pricePlausibility');
const IMPOSSIBLE_CONVERTED_UGX = 1e12;

const DOLLAR_BEFORE = /(?:(?:us\s*)?\$|\b(?:usd|us\s*dollars?))\s*(\d+(?:[.,]\d+)*)\s*(bn|billions?|b|mn|millions?|mil|m|k|thousands?)?(?![a-z0-9])/gi;
const DOLLAR_AFTER = /(?<![\d.,$])(\d+(?:[.,]\d+)*)\s*(bn|billions?|b|mn|millions?|mil|m|k|thousands?)?\s*(?:usd\b|us\s*dollars?\b|dollars?\b|\$)/gi;

function dollarFigureAmount(numberText, suffix) {
  let text = String(numberText || '');
  const mult = MULTIPLIERS[String(suffix || '').toLowerCase()] || (String(suffix || '').toLowerCase() === 'mil' ? 1e6 : 1);
  if (mult !== 1 && /^\d{1,3},\d{1,2}$/.test(text)) text = text.replace(',', '.'); // "3,5m"
  else text = text.replace(/,/g, '');
  const value = Number(text) * mult;
  return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
}

function dollarAmountsWrittenInText(text) {
  const raw = String(text ?? '');
  const found = [];
  for (const rx of [DOLLAR_BEFORE, DOLLAR_AFTER]) {
    rx.lastIndex = 0;
    let m;
    while ((m = rx.exec(raw))) {
      const suffix = String(m[2] || '').toLowerCase();
      const after = raw.slice(m.index + m[0].length, m.index + m[0].length + 24);
      // "$500m from the tarmac" is metres, not money.
      if (/^m$/.test(suffix) && /^\s*(?:off|from)\s+(?:the\s+)?(?:tarmac|main\s+road|road)\b/i.test(after)) continue;
      const amount = dollarFigureAmount(m[1], suffix);
      if (amount) found.push(amount);
    }
  }
  return found;
}

function textWritesDollarAmount(text, amount) {
  const target = Number(amount);
  if (!Number.isFinite(target) || target <= 0) return false;
  return dollarAmountsWrittenInText(text).some((written) => Math.abs(written - target) <= Math.max(1, target * 0.001));
}

function convertedUgxSensibleForCategory(convertedUgx, options = {}) {
  const ugx = Number(convertedUgx);
  if (!Number.isFinite(ugx) || ugx <= 0 || ugx > IMPOSSIBLE_CONVERTED_UGX) return false;
  const category = String(options.category || '').trim();
  if (!category) return ugx <= PRICE_BOUNDS_UGX.sale[1];
  const kind = priceBoundKind({
    listing_type: category,
    transaction_type: options.transactionType || options.transaction_type,
    price_period: options.pricePeriod || options.price_period
  });
  return ugx <= PRICE_BOUNDS_UGX[kind][1];
}

function usdOriginalLooksLikeShillings(amount, evidenceText, options = {}) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= MAX_PLAUSIBLE_USD_ORIGINAL) return false;
  if (!textWritesDollarAmount(evidenceText, value)) return true;
  const converted = Number(options.convertedUgx) > 0
    ? Number(options.convertedUgx)
    : value * configuredUsdToUgxRate();
  if (!convertedUgxSensibleForCategory(converted, options)) return true;
  return false;
}

// Title, description and stored source caption/text of a listing, plus any
// text staff typed in this edit.
function listingDollarEvidenceText(...rows) {
  const parts = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    let extra = row.extra_fields;
    if (typeof extra === 'string') { try { extra = JSON.parse(extra); } catch { extra = {}; } }
    extra = extra && typeof extra === 'object' ? extra : {};
    parts.push(
      row.title, row.description, row.source_caption, row.source_text, row.source_title, row.source_visual_text,
      extra.source_caption, extra.source_caption_display, extra.source_text, extra.source_title,
      extra.source_description, extra.source_visual_text, extra.video_ocr_text, extra.frame_ocr_text
    );
  }
  return parts.map((part) => (typeof part === 'string' ? part.trim() : '')).filter(Boolean).join(' \n ');
}

// One spelling per price period when saving (C20): the shared table in
// config/pricePeriods.js covers every value the forms send (mo, yr, wk, sem,
// neg, poa, acre, plot, acre_yr) plus older spellings.
const { PRICE_PERIOD_ALIASES, normalizePricePeriod } = require('../config/pricePeriods');

function normalizePricePeriodForWrite(value) {
  return normalizePricePeriod(value);
}

module.exports = {
  MAX_PLAUSIBLE_USD_ORIGINAL,
  PRICE_PERIOD_ALIASES,
  normalizePricePeriodForWrite,
  acceptEuropeanDecimalMagnitudes,
  maskRoadDistanceAmounts,
  parseSourcePrice,
  DEFAULT_USD_TO_UGX_RATE,
  DEFAULT_USD_TO_ZAR_RATE,
  CANONICAL_PROPERTY_CURRENCY,
  configuredRateToCanonicalCurrency,
  configuredUsdToUgxRate,
  normalizePropertyPriceCurrency,
  propertyPriceMetadata,
  sourceCurrencyForValue,
  sourcePriceAmount,
  usdOriginalLooksLikeShillings,
  textWritesDollarAmount,
  dollarAmountsWrittenInText,
  listingDollarEvidenceText
};
