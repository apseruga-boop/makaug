'use strict';

const {
  normalizeCommercialPropertyType,
  normalizeCommercialTransactionType,
  normalizeListingPricePeriod,
} = require('./commercialClassification');
const {
  COMMERCIAL_PATTERN,
  HOSPITALITY_PATTERN,
  LAND_PATTERN,
  RESIDENTIAL_PATTERN: DWELLING_PATTERN,
  SPECIFIC_PROPERTY_PATTERN,
  STUDENT_PATTERN,
  detectPropertyTypeEvidence,
} = require('./propertyTypeVocabulary');
const { allowedPricePeriods, normalizePricePeriod } = require('../config/pricePeriods');
const { staffConfirmedNumericPrice } = require('./staffPriceChoice');
const { listingSourcePrice, isExplicitPoaWithoutPrice } = require('./listingSourcePrice');
const { isApartmentBlockText, pricePeriodForUnitQuote } = require('./listingIntakeQuality');
const { plotSaleBeatsStudentWords } = require('./listingCategorySignals');

const HOSPITALITY_SHORT_TERM_MESSAGE = 'Nightly and short-stay places go in Short Term stays (/short-term), not the main listings.';

const ACTIVE_COUNTRY_CODE = String(process.env.COUNTRY_CODE || 'UG').trim().toUpperCase();
const CANONICAL_CURRENCY = ACTIVE_COUNTRY_CODE === 'ZA' ? 'ZAR' : 'UGX';
const MAX_CANONICAL_PRICE_UGX = ACTIVE_COUNTRY_CODE === 'ZA' ? 10_000_000_000 : 100_000_000_000;
const MIN_WHOLE_PROPERTY_PRICE_UGX = ACTIVE_COUNTRY_CODE === 'ZA' ? 10_000 : 1_000_000;
const MIN_RECURRING_PRICE_UGX = ACTIVE_COUNTRY_CODE === 'ZA' ? 500 : 30_000;

const STRONG_LAND_PATTERN = /\b(?:(?:prime|vacant|bare|titled)\s+land|(?:land|plots?|ettaka|kibanja|bibanja)\s+(?:is\s+)?(?:for|on)\s+sale|\d+(?:\.\d+)?\s*(?:acres?|decimals?|square\s+(?:miles?|kilomet(?:er|re)s?))(?:\s+of\s+land)?\s+(?:for|on)\s+sale|square\s+(?:miles?|kilomet(?:er|re)s?)\s+of\s+land)\b/i;
const LAND_ASSET_PATTERN = /\b(?:plots?|acres?|decimals?|farmland|bare[-\s]+land|vacant\s+land|prime\s+land|square\s+(?:miles?|kilomet(?:er|re)s?)(?:\s+of\s+land)?|ettaka|kibanja|bibanja)\b/i;
const LAND_TITLE_PATTERN = /\b(?:(?:private|milo|mailo|freehold|leasehold|kabaka)\s+)?land\s+title\b/gi;
const SALE_PATTERN = /\b(?:for\s+(?:sale|sell)|on\s+sale|available\s+for\s+sale|selling|asking\s+price|guide\s+price|purchase\s+price)\b/i;
const DIRECT_RENT_PATTERN = /\b(?:for\s*rent|to\s*rent|to\s*let|for\s+lease|available\s+to\s*rent|monthly\s+rent|forrent|housesforrent|propertiesforrent|apartmentsforrent|rooms?forrent)\b/i;
const PERIODIC_RENT_PATTERN = /(?:\b(?:per|a)\s+month\b|\/month\b|\/mo\b|\bmonthly\b)/i;
const YIELD_PATTERN = /\b(?:monthly|rental)\s+income\b|\b(?:collects?|generates?|earns?|brings?|making)\b.{0,80}\b(?:income|monthly|per\s+month|\/month)\b/i;

function compact(value = '') {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function normalizedListingType(value = '') {
  const type = compact(value).toLowerCase().replace(/[\s-]+/g, '_');
  return type === 'students' ? 'student' : type;
}

// Older importer runs wrote "Commercial property for sale in <place>" into the
// source text of every commercial advert whose intent was unknown. That is our
// own filler, not what the advert said, so it is never sale evidence.
const GENERATED_COMMERCIAL_SALE_FILLER = /\bcommercial\s+property\s+for\s+sale\s+in\b/gi;
function withoutGeneratedFiller(value = '') {
  return String(value ?? '').replace(GENERATED_COMMERCIAL_SALE_FILLER, 'Commercial property in');
}

function listingEvidenceTextRaw(record = {}) {
  const extra = object(record.extra_fields);
  const raw = object(extra.raw_source_post);
  return [
    record.title,
    record.description,
    record.caption,
    record.source_title,
    record.source_caption,
    record.source_text,
    record.source_visual_text,
    record.property_type,
    record.address,
    record.area,
    record.district,
    extra.source_title,
    extra.source_caption,
    extra.source_description,
    extra.source_text,
    extra.source_visual_text,
    extra.source_card_description,
    raw.title,
    raw.caption,
    raw.description,
    raw.source_text,
  ].map(compact).filter(Boolean).join(' ');
}

function listingEvidenceText(record = {}) {
  return withoutGeneratedFiller(listingEvidenceTextRaw(record));
}

function primaryListingEvidenceText(record = {}) {
  const extra = object(record.extra_fields);
  const raw = object(extra.raw_source_post);
  const title = compact(record.title);
  if (title) return title;
  return [
    record.source_title,
    record.caption,
    extra.source_title,
    extra.source_caption,
    raw.title,
    raw.caption,
  ].map(compact).filter(Boolean).join(' ');
}

function sourceClassificationEvidenceTextRaw(record = {}) {
  const extra = object(record.extra_fields);
  const raw = object(extra.raw_source_post);
  return [
    primaryListingEvidenceText(record),
    record.caption,
    record.source_title,
    record.source_caption,
    record.source_text,
    record.source_visual_text,
    extra.source_title,
    extra.source_caption,
    extra.source_description,
    extra.source_text,
    extra.source_visual_text,
    raw.title,
    raw.caption,
    raw.description,
    raw.source_text,
  ].map(compact).filter(Boolean).join(' ');
}

function sourceClassificationEvidenceText(record = {}) {
  return withoutGeneratedFiller(sourceClassificationEvidenceTextRaw(record));
}

function hasLandAssetEvidence(value = '') {
  const text = compact(value);
  if (!text) return false;
  if (LAND_ASSET_PATTERN.test(text) || STRONG_LAND_PATTERN.test(text)) return true;
  return LAND_PATTERN.test(text.replace(LAND_TITLE_PATTERN, ' '));
}

function hasPriceOnApplication(record = {}) {
  const extra = object(record.extra_fields);
  // Staff typed a number and cleared Price on application. That price wins
  // over harvest leftovers (price_status, price_label, source_price_label).
  if (staffConfirmedNumericPrice(record)) return false;
  const status = compact(extra.price_status).replace(/_/g, ' ');
  return record.price_on_application === true
    || record.priceOnApplication === true
    || extra.price_on_application === true
    || extra.price_upon_application === true
    || /\b(?:price\s*)?(?:upon\s+application|on\s+request|poa)\b/i.test(compact(
      record.price_label || extra.price_label || extra.source_price_label || status
    ));
}

function hasContactPath(record = {}) {
  const extra = object(record.extra_fields);
  const raw = object(extra.raw_source_post);
  return Boolean([
    record.lister_phone,
    record.lister_email,
    record.contact_phone,
    record.phone,
    record.whatsapp,
    record.source_contact_url,
    record.source_url,
    extra.public_contact_phone,
    extra.contact_phone,
    extra.source_contact_url,
    extra.source_channel_url,
    extra.source_url,
    raw.contact_phone,
    raw.phone,
    raw.source_url,
  ].map(compact).find(Boolean));
}

function hasSpecificLocation(record = {}) {
  const extra = object(record.extra_fields);
  const canonicalLevel = compact(record.canonical_location_level || extra.canonical_location_level).toLowerCase();
  const canonicalId = compact(record.canonical_location_id || extra.canonical_location_id);
  if (canonicalId && canonicalLevel && !['district', 'region'].includes(canonicalLevel)) return true;
  const area = compact(record.area);
  const district = compact(record.district);
  return Boolean(area && district && area.toLowerCase() !== district.toLowerCase());
}

function deriveListingClassification(record = {}, options = {}) {
  const text = listingEvidenceText(record);
  const primaryText = primaryListingEvidenceText(record) || text;
  const classificationText = sourceClassificationEvidenceText(record) || primaryText;
  const propertyEvidence = detectPropertyTypeEvidence(classificationText);
  const trustedFormPropertyType = options.trustFormPropertyType === true && compact(record.property_type);
  const currentType = normalizedListingType(record.listing_type || record.listingType || record.category);
  const bedroomBathroomEvidence = Number(record.bedrooms || record.beds || 0) > 0
    || Number(record.bathrooms || record.baths || 0) > 0
    || /\b\d+\s*(?:bed(?:room)?s?|bath(?:room)?s?)\b/i.test(primaryText);
  const primaryDwelling = DWELLING_PATTERN.test(primaryText);
  const primaryCommercial = COMMERCIAL_PATTERN.test(primaryText);
  const primaryStrongLand = STRONG_LAND_PATTERN.test(primaryText);
  const primaryLand = hasLandAssetEvidence(primaryText);
  const hasDwelling = DWELLING_PATTERN.test(classificationText) || bedroomBathroomEvidence || propertyEvidence.physical_type === 'residential';
  const hasCommercial = COMMERCIAL_PATTERN.test(classificationText);
  const hasStrongLand = STRONG_LAND_PATTERN.test(classificationText);
  const hasLand = hasLandAssetEvidence(classificationText);
  const hasStudent = STUDENT_PATTERN.test(classificationText);
  const explicitStudentAccommodation = /\b(?:student\s+(?:accommodation|hostel|room)|hostel\s+(?:room|bed|space)|per\s+semester)\b/i.test(classificationText);
  const primarySale = SALE_PATTERN.test(primaryText);
  const primaryDirectRent = DIRECT_RENT_PATTERN.test(primaryText);
  const primaryPeriodicRent = PERIODIC_RENT_PATTERN.test(primaryText) && !YIELD_PATTERN.test(primaryText);
  const evidenceSale = SALE_PATTERN.test(classificationText);
  const evidenceDirectRent = DIRECT_RENT_PATTERN.test(classificationText);
  const evidencePeriodicRent = PERIODIC_RENT_PATTERN.test(classificationText) && !YIELD_PATTERN.test(classificationText);
  // C20: a nightly/daily price is hospitality. "Airbnb" or "short stay" in the
  // text only counts when there is no monthly/weekly/yearly/semester price, so
  // a furnished flat let by the month that mentions Airbnb isn't blocked.
  const canonicalPeriod = normalizePricePeriod(compact(record.price_period || record.pricePeriod)) || '';
  const nightlyPeriod = canonicalPeriod === 'night';
  const longStayPrice = ['month', 'week', 'year', 'semester'].includes(canonicalPeriod) && Number(record.price) > 0;
  const nightlyText = /\b(?:per\s+night|nightly|a\s+night|per\s+day|daily\s+rate)\b|\/\s*night\b/i.test(text);
  const hospitality = nightlyPeriod || nightlyText || (HOSPITALITY_PATTERN.test(text) && !longStayPrice);
  const hasPrimaryPhysicalEvidence = bedroomBathroomEvidence
    || primaryStrongLand
    || primaryLand
    || primaryDwelling
    || primaryCommercial;
  const fallbackPhysicalTypeCount = [
    hasStrongLand || hasLand,
    hasDwelling,
    hasCommercial,
  ].filter(Boolean).length;

  let transactionIntent = '';
  let categoryAmbiguous = false;
  let ambiguityReason = '';
  if (primarySale && primaryDirectRent) {
    categoryAmbiguous = true;
    ambiguityReason = 'Source title contains both sale and rent intent.';
  } else if (primarySale) {
    transactionIntent = 'sale';
  } else if (primaryDirectRent || primaryPeriodicRent) {
    transactionIntent = 'rent';
  } else if (evidenceSale && evidenceDirectRent) {
    categoryAmbiguous = true;
    ambiguityReason = 'Source evidence contains both sale and rent intent.';
  } else if (evidenceSale) {
    transactionIntent = 'sale';
  } else if (evidenceDirectRent || evidencePeriodicRent) {
    transactionIntent = 'rent';
  }

  const plotSaleWins = plotSaleBeatsStudentWords(classificationText);
  let physicalType = '';
  if (plotSaleWins) physicalType = 'land';
  else if ((explicitStudentAccommodation || (currentType === 'student' && hasStudent)) && !evidenceSale) physicalType = 'student';
  else if (bedroomBathroomEvidence) physicalType = 'residential';
  else if (primaryStrongLand || primaryLand) physicalType = 'land';
  else if (primaryDwelling) physicalType = 'residential';
  else if (primaryCommercial) physicalType = 'commercial';
  else if (hasStrongLand || (hasLand && (currentType === 'land' || evidenceSale))) physicalType = 'land';
  else if (hasDwelling) physicalType = 'residential';
  else if (hasCommercial) physicalType = 'commercial';
  else if (trustedFormPropertyType) physicalType = 'residential';

  if (!plotSaleWins && !hasPrimaryPhysicalEvidence && fallbackPhysicalTypeCount > 1) {
    categoryAmbiguous = true;
    ambiguityReason = 'Fallback source evidence contains multiple physical property types.';
  } else if (!physicalType) {
    categoryAmbiguous = true;
    ambiguityReason = 'Source evidence does not identify a specific physical property type.';
  }

  if (isApartmentBlockText(classificationText) && physicalType === 'land') {
    physicalType = 'residential';
    if (!transactionIntent) transactionIntent = 'sale';
    categoryAmbiguous = false;
    ambiguityReason = '';
  }

  let listingType = currentType;
  // A moderator who saves sale, rent, land, commercial or student has decided
  // the category. Source text that still looks mixed must not keep
  // category_ambiguous on that listing.
  const confirmedType = normalizedListingType(object(record.extra_fields).staff_confirmed_listing_type);
  const trustStaffType = (options.trustStaffListingType === true || (confirmedType && confirmedType === currentType))
    && ['sale', 'rent', 'land', 'commercial', 'student'].includes(currentType);
  if (trustStaffType) {
    categoryAmbiguous = false;
    ambiguityReason = '';
    listingType = currentType;
    if (currentType === 'land') physicalType = 'land';
    else if (currentType === 'commercial') physicalType = 'commercial';
    else if (currentType === 'student') physicalType = 'student';
    else {
      physicalType = 'residential';
      if (!transactionIntent) transactionIntent = currentType;
    }
  }
  if (!categoryAmbiguous) {
    if (physicalType === 'student') listingType = 'student';
    else if (physicalType === 'land') listingType = 'land';
    else if (physicalType === 'commercial') listingType = 'commercial';
    else if (physicalType === 'residential' && transactionIntent) listingType = transactionIntent;
    else if (physicalType === 'residential' && !transactionIntent) {
      categoryAmbiguous = true;
      ambiguityReason = 'Residential evidence has no clear sale or rent intent.';
      listingType = currentType;
    }
  }

  const transactionType = ['commercial', 'land'].includes(listingType)
    ? transactionIntent
      || normalizeCommercialTransactionType(record.transaction_type || record.transactionType)
      || (listingType === 'land' ? 'sale' : '')
    : '';
  const commercialType = listingType === 'commercial'
    ? normalizeCommercialPropertyType(record.property_type || record.commercial_type, { text })
    : '';
  const pricePeriod = pricePeriodForUnitQuote(text)
    || normalizeListingPricePeriod('', {
      listingType,
      text,
    }) || (listingType === 'student' ? 'sem' : (listingType === 'rent' ? 'month' : 'once'));

  return {
    listing_type: listingType,
    transaction_type: transactionType || null,
    commercial_type: commercialType || null,
    price_period: pricePeriod,
    hospitality,
    has_specific_property: SPECIFIC_PROPERTY_PATTERN.test(text),
    explicit_sale: evidenceSale,
    explicit_rent: evidenceDirectRent || evidencePeriodicRent,
    transaction_intent: transactionIntent || null,
    physical_type: physicalType || null,
    property_type: propertyEvidence.property_type || (trustedFormPropertyType ? compact(record.property_type).toLowerCase() : null),
    form_property_type: compact(record.property_type) || null,
    source_evidence: propertyEvidence.evidence_excerpt || compact(classificationText).slice(0, 240),
    category_ambiguous: categoryAmbiguous,
    ambiguity_reason: ambiguityReason || null,
    confidence: !categoryAmbiguous && listingType && physicalType && (transactionIntent || ['student', 'land', 'commercial'].includes(physicalType)) ? 'strong' : 'weak',
  };
}

function normalizedPeriod(record = {}) {
  return compact(record.price_period || record.pricePeriod || record.period)
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function priceMatchesContact(record = {}, price = null) {
  if (!Number.isFinite(price) || price <= 0) return false;
  const priceDigits = String(Math.round(price));
  const extra = object(record.extra_fields);
  const evidence = listingEvidenceText(record);
  const contacts = [
    record.lister_phone,
    record.contact_phone,
    record.phone,
    record.whatsapp,
    extra.public_contact_phone,
    extra.contact_phone,
    ...(evidence.match(ACTIVE_COUNTRY_CODE === 'ZA' ? /(?:\+?27|0)?[6-8]\d{8}/g : /(?:\+?256|0)?7\d{8}/g) || []),
  ].map((value) => String(value || '').replace(/\D/g, '')).filter(Boolean);
  return contacts.some((digits) => {
    const local = digits.replace(ACTIVE_COUNTRY_CODE === 'ZA' ? /^27/ : /^256/, '').replace(/^0/, '');
    return priceDigits === digits || priceDigits === local || priceDigits === `0${local}`;
  });
}

function listingDataIntegrityReport(record = {}, options = {}) {
  const category = normalizedListingType(record.listing_type || record.listingType || record.category);
  const classification = deriveListingClassification(record, options);
  const period = normalizedPeriod(record);
  const price = Number(record.price);
  const poa = hasPriceOnApplication(record);
  const transactionType = normalizeCommercialTransactionType(record.transaction_type || record.transactionType);
  const commercialType = normalizeCommercialPropertyType(record.property_type || record.commercial_type);
  const storedCurrency = compact(record.price_currency || object(record.extra_fields).price_currency || CANONICAL_CURRENCY).toUpperCase();
  const sourcePrice = listingSourcePrice(record);
  const originalCurrency = compact(
    sourcePrice.sourceCurrency
    || (storedCurrency === 'USD' ? 'USD' : CANONICAL_CURRENCY)
  ).toUpperCase();
  const issues = [];
  const add = (code, message, details = {}) => issues.push({ code, message, ...details });

  if (classification.hospitality) {
    add('unsupported_hospitality_or_nightly', HOSPITALITY_SHORT_TERM_MESSAGE, { proposed_destination: '/short-term' });
  }
  if (options.requireCompleteEvidence === true && !classification.has_specific_property) {
    add('not_a_specific_property_listing', 'A specific property type or asset is required.');
  }
  if (options.requireCompleteEvidence === true && !hasSpecificLocation(record)) {
    add('missing_specific_canonical_location', 'A specific canonical area is required; district-only locations remain in review.');
  }
  if (options.requireCompleteEvidence === true && !hasContactPath(record)) {
    add('missing_public_contact_path', 'A phone, email, or exact public source/contact route is required.');
  }

  const numericPrice = Number.isFinite(price) && price > 0;
  // A missing price is POA. It does not block publication. A missing location
  // still does. A number and an explicit POA flag together stay a conflict.
  if (numericPrice && poa) {
    add('price_and_poa_conflict', 'A listing cannot carry both a numeric price and Price on application.');
  }
  if (Number.isFinite(price) && price > MAX_CANONICAL_PRICE_UGX) {
    add('price_above_canonical_sanity_limit', `Canonical ${CANONICAL_CURRENCY} price exceeds the configured integrity clamp.`);
  }
  if (priceMatchesContact(record, price)) {
    add('phone_number_stored_as_price', 'The stored price matches a captured contact number.');
  }
  if (Number.isFinite(price) && price > 0) {
    const commercialSale = category === 'commercial' && (transactionType === 'sale' || classification.transaction_type === 'sale');
    // C20: land let by the month or year is a recurring price, not a sale price.
    const recurringLandRent = category === 'land' && transactionType === 'rent'
      && ['month', 'year', 'acre_yr', 'week'].includes(normalizePricePeriod(period) || '');
    if ((['sale', 'land'].includes(category) || commercialSale) && !recurringLandRent && price < MIN_WHOLE_PROPERTY_PRICE_UGX) {
      add('whole_property_price_below_sanity_floor', `Whole-property sale/land prices below the ${CANONICAL_CURRENCY} sanity floor require review.`);
    }
    if ((['rent', 'student'].includes(category) || recurringLandRent) && price < MIN_RECURRING_PRICE_UGX) {
      add('recurring_price_below_sanity_floor', `Recurring residential/student prices below the ${CANONICAL_CURRENCY} sanity floor require review.`);
    }
  }

  // A Price on application listing with no stored price may record USD as its
  // currency when the moderator picked USD (30 Dec 2026).
  const usdPoaWithoutPrice = storedCurrency === 'USD' && poa && !numericPrice;
  if (storedCurrency !== CANONICAL_CURRENCY && !usdPoaWithoutPrice) {
    add('canonical_price_currency_mismatch', `The stored canonical price is ${CANONICAL_CURRENCY}, so price_currency must match.`);
  }
  if (originalCurrency !== CANONICAL_CURRENCY) {
    const original = Number(sourcePrice.original);
    const rate = Number(sourcePrice.rate);
    // Saving Price on application clears the FX rate because nothing is
    // converted. A retained source amount (including a per-m² quote) is fine,
    // and USD Price on application may also have no source amount.
    if (isExplicitPoaWithoutPrice(record)) {
      // No FX rate or converted price is required.
    } else if (!Number.isFinite(original) || original <= 0 || !Number.isFinite(rate) || rate <= 0) {
      add('fx_source_provenance_incomplete', `${originalCurrency} source amount and FX rate are required.`);
    } else if (Number.isFinite(price) && price > 0) {
      const expected = Math.round(original * rate);
      const drift = Math.abs(price - expected) / Math.max(price, expected);
      if (drift > 0.01) add('fx_magnitude_mismatch', `Canonical ${CANONICAL_CURRENCY} price does not match source ${originalCurrency} amount multiplied by the stored FX rate.`, { expected_price: expected });
    }
  }

  // Accept the corrected sale category for a whole house or rental property
  // explicitly offered for sale. This removes a false validation conflict only;
  // it does not reclassify or write any stored listing.
  if (ACTIVE_COUNTRY_CODE === 'UG' && category === 'sale') {
    const importSignals = require('./foundOnlineImportClassification');
    const evidence = sourceClassificationEvidenceText(record);
    const houseSale = importSignals.houseListingBecomesSale(record.property_type || record.subtype, evidence, record.transaction_type || record.transactionType);
    const rentalSale = importSignals.urgentRentalSale(evidence);
    const landConflict = classification.listing_type === 'land' && houseSale;
    const ambiguousRental = classification.category_ambiguous && rentalSale;
    const rentalConflict = classification.listing_type === 'rent' && rentalSale;
    if (landConflict || ambiguousRental || rentalConflict) {
      classification.listing_type = 'sale';
      classification.category_ambiguous = false;
      classification.ambiguity_reason = '';
      classification.confidence = 'strong';
    }
  }

  if (classification.category_ambiguous) {
    const missingPhysicalType = /does not identify a specific physical property type/i.test(classification.ambiguity_reason || '');
    add('category_ambiguous', missingPhysicalType
      ? `Source evidence does not confirm a specific physical property type. Form value: ${classification.form_property_type || 'not set'}.`
      : (classification.ambiguity_reason || 'Category evidence is contradictory or incomplete.'), {
      issue_subject: missingPhysicalType ? 'property_type' : 'category',
      form_property_type: classification.form_property_type,
      source_evidence: classification.source_evidence,
      ...(missingPhysicalType ? {} : { proposed_listing_type: category || classification.listing_type }),
    });
  } else if (classification.confidence === 'strong' && classification.listing_type && category && classification.listing_type !== category) {
    add('category_conflicts_with_source_evidence', `Source evidence indicates ${classification.listing_type}, not ${category}.`, {
      proposed_listing_type: classification.listing_type,
    });
  }
  if (['land'].includes(category) && Number(record.bedrooms || 0) > 0) {
    add('bedrooms_on_land_category', 'Land listings cannot carry residential bedroom counts.');
  }
  if (category === 'commercial' && ['commercial_land', 'office', 'warehouse_industrial'].includes(commercialType) && Number(record.bedrooms || 0) > 0) {
    add('bedrooms_on_non_residential_commercial_category', 'Commercial land, office and warehouse listings cannot carry residential bedroom counts.');
  }

  // C20: allowed periods are exactly what the forms offer (config/pricePeriods.js).
  const canonicalPeriod = normalizePricePeriod(period) || '';
  const effectiveCommercialTransaction = category === 'commercial' ? (transactionType || classification.transaction_type) : transactionType;
  const allowed = allowedPricePeriods(category, effectiveCommercialTransaction);
  if (category !== 'commercial' && allowed && canonicalPeriod && !allowed.has(canonicalPeriod)) {
    add('price_period_conflicts_with_category', `${category} listings cannot use the ${period} price period.`, {
      proposed_price_period: classification.price_period,
    });
  }
  // C95C82 (31 Oct 2026): a land sale stored price_unit per_acre with
  // price_period once, so USh 24,000,000/acre printed as a total for 5 acres.
  // A per-acre unit needs the acre period (or acre_yr for land rent).
  const priceUnit = compact(record.price_unit || object(record.extra_fields).price_unit).toLowerCase().replace(/[\s-]+/g, '_');
  if (category === 'land' && ['per_acre', 'acre'].includes(priceUnit) && ['once', 'neg'].includes(canonicalPeriod)) {
    add('land_price_unit_period_conflict', `The price is per acre, so the price period must be per acre, not ${period}.`, {
      proposed_price_period: transactionType === 'rent' ? 'acre_yr' : 'acre',
    });
  }
  if (category === 'commercial') {
    const effectiveTransaction = effectiveCommercialTransaction;
    // "Commercial acres for sale in Kayunga … 120 acres … Price per acre is
    // ugx. 12m" (25 Dec 2026) went live at UGX 12M for the lot: this rule set
    // the period to once. Commercial land is sold by the acre or the plot.
    const landByTheUnit = commercialType === 'commercial_land' && ['acre', 'plot'].includes(canonicalPeriod);
    if (effectiveTransaction === 'sale' && canonicalPeriod && !landByTheUnit && !allowedPricePeriods('commercial', 'sale').has(canonicalPeriod)) {
      add('commercial_sale_period_conflict', 'Commercial sales need a one-off, negotiable or POA price.', { proposed_price_period: 'once' });
    }
    if (effectiveTransaction === 'rent' && canonicalPeriod && !allowedPricePeriods('commercial', 'rent').has(canonicalPeriod)) {
      add('commercial_rent_period_conflict', 'Commercial rentals need a price per month, week or year.', { proposed_price_period: 'month' });
    }
    if (!commercialType) add('commercial_subtype_missing', 'Commercial listings require a canonical subtype.');
    if (!effectiveTransaction) add('commercial_transaction_missing', 'Commercial listings require rent or sale.');
  }
  if (classification.explicit_sale && transactionType === 'rent') {
    add('transaction_conflicts_with_sale_evidence', 'Stored transaction is rent but source evidence says for sale.', { proposed_transaction_type: 'sale' });
  }
  if (classification.explicit_rent && !classification.explicit_sale && transactionType === 'sale') {
    add('transaction_conflicts_with_rent_evidence', 'Stored transaction is sale but source evidence says for rent.', { proposed_transaction_type: 'rent' });
  }

  return {
    ok: issues.length === 0,
    marker: 'master-data-integrity-116',
    issues,
    issue_codes: issues.map((issue) => issue.code),
    price_on_application: poa || !numericPrice,
    canonical_price_currency: storedCurrency,
    original_price_currency: originalCurrency,
    classification,
  };
}

const STAFF_EXPLICIT_LISTING_TYPES = new Set(['sale', 'rent', 'land', 'commercial', 'student']);

function integrityIssueCodes(extra = {}) {
  const review = object(extra.data_integrity_review);
  const fromReview = Array.isArray(review.issue_codes)
    ? review.issue_codes
    : (Array.isArray(review.issues) ? review.issues.map((issue) => issue?.code) : []);
  const stored = Array.isArray(extra.data_integrity_issue_codes) ? extra.data_integrity_issue_codes : [];
  return [...new Set([...stored, ...fromReview].map((code) => compact(code)).filter(Boolean))];
}

// Saving an explicit listing type drops category_ambiguous. Other integrity
// codes stay, and the review flag stays on only while one of those remains.
function categoryAmbiguousClearedExtra(existingExtra = {}, listingType = '', { at = new Date().toISOString(), by = '' } = {}) {
  const type = normalizedListingType(listingType);
  if (!STAFF_EXPLICIT_LISTING_TYPES.has(type)) return null;
  const extra = object(existingExtra);
  const codes = integrityIssueCodes(extra);
  const nextCodes = codes.filter((code) => code !== 'category_ambiguous');
  const review = object(extra.data_integrity_review);
  const hadReview = Object.keys(review).length > 0;
  const nextReview = hadReview ? {
    ...review,
    issue_codes: (Array.isArray(review.issue_codes) ? review.issue_codes : nextCodes).filter((code) => compact(code) !== 'category_ambiguous'),
    issues: (Array.isArray(review.issues) ? review.issues : []).filter((issue) => issue?.code !== 'category_ambiguous'),
    ok: nextCodes.length === 0 ? true : review.ok
  } : null;
  return {
    staff_confirmed_listing_type: type,
    staff_confirmed_listing_type_at: at,
    ...(by ? { staff_confirmed_listing_type_by: by } : {}),
    data_integrity_issue_codes: nextCodes,
    data_integrity_review_required: nextCodes.length > 0,
    ...(nextReview ? { data_integrity_review: nextReview } : {})
  };
}

function moderationReasonWithoutCategoryAmbiguous(reason = '') {
  let text = compact(reason).replace(/\bcategory_ambiguous\b/gi, '');
  text = text
    .replace(/\s*,\s*(?=,|\.|$)/g, '')
    .replace(/:\s*,/g, ':')
    .replace(/:\s*\.?\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (/^data integrity review required:?$/i.test(text)) return '';
  return text;
}

module.exports = {
  HOSPITALITY_PATTERN,
  HOSPITALITY_SHORT_TERM_MESSAGE,
  MAX_CANONICAL_PRICE_UGX,
  MIN_RECURRING_PRICE_UGX,
  MIN_WHOLE_PROPERTY_PRICE_UGX,
  categoryAmbiguousClearedExtra,
  deriveListingClassification,
  hasContactPath,
  hasPriceOnApplication,
  hasSpecificLocation,
  listingDataIntegrityReport,
  listingEvidenceText,
  moderationReasonWithoutCategoryAmbiguous,
  normalizedListingType,
};
