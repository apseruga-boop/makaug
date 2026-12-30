'use strict';

const { publicSourceAccountName } = require('../utils/sourceAccountName');

// Public listing copy shared by the JSON API (routes/properties.js) and the
// server-rendered pages (services/publicSeoRenderService.js), so both show the
// same title, description, price label, amenities and contact line.
//
// Found-online titles keep the creator's wording, tidied. A generic template
// is only used when there is no usable creator title. Staff
// (extra_fields.staff_corrected_fields) or King (king_review_facts_confirmed /
// king_review_corrected_fields) corrections always win and skip the
// "looks copied" heuristics.

const { cleanText } = require('../middleware/validation');
const {
  normalizeLandTitleAvailability,
  publicLandTitleAvailabilityLabel
} = require('../utils/landTitleAvailability');
const { normalizePricePeriodForWrite } = require('../utils/propertyPriceCurrency');
const { pricePeriodSuffix: sharedPricePeriodSuffix } = require('../config/pricePeriods');
const { plotSaleBeatsStudentWords } = require('../utils/listingCategorySignals');
const { isPriceImplausible } = require('../utils/pricePlausibility');
const { humanPropertyTypeLabel } = require('../utils/commercialClassification');
const { detectPropertyTypeEvidence } = require('../utils/propertyTypeVocabulary');

// Fisher, Nov 2026: rows with a blank property type got generic titles such as
// "Property for sale in Najjera" although the caption said "House". A blank
// type falls back to what the listing's own text says (residential only).
const RESIDENTIAL_TYPE_WORDS = Object.freeze({
  house: 'House', mansion: 'Mansion', villa: 'Villa', bungalow: 'Bungalow',
  duplex: 'Duplex', apartment: 'Apartment', room: 'Room',
});
function inferredResidentialType(row = {}) {
  const extra = row.extra_fields && typeof row.extra_fields === 'object' ? row.extra_fields : {};
  const text = [row.title, row.description, extra.source_caption, extra.youtube_source_title]
    .filter((part) => typeof part === 'string' && part.trim()).join(' ');
  const evidence = detectPropertyTypeEvidence(text);
  if (evidence.physical_type !== 'residential') return '';
  return RESIDENTIAL_TYPE_WORDS[evidence.property_type] || '';
}
function generalisedListingTitle(row = {}, title = '') {
  const match = String(title || '').match(/^(\d+[- ]bed(?:room)?\s+)?property(\s+for\s+(?:sale|rent)\b.*)$/i);
  if (!match || cleanText(row.property_type || '')) return '';
  const type = inferredResidentialType(row);
  if (!type) return '';
  const label = match[1] ? `${match[1]}${type.toLowerCase()}` : type;
  const out = `${label}${match[2]}`;
  return out.charAt(0).toUpperCase() + out.slice(1);
}

const ACTIVE_COUNTRY_CODE = String(process.env.COUNTRY_CODE || 'UG').trim().toUpperCase();
const IS_SOUTH_AFRICA = ACTIVE_COUNTRY_CODE === 'ZA';
const ACTIVE_COUNTRY_NAME = IS_SOUTH_AFRICA ? 'South Africa' : 'Uganda';
const ACTIVE_PUBLIC_DOMAIN = IS_SOUTH_AFRICA ? 'seshaikhaya.com' : 'makaug.com';
const ACTIVE_PUBLIC_BRAND_LABEL = IS_SOUTH_AFRICA ? ACTIVE_PUBLIC_DOMAIN : 'Makaug';
const STAFF_COPY_MAX_CHARS = 2000;

function asStringList(value) {
  if (Array.isArray(value)) return value.map((item) => String(item || '').trim().toLowerCase()).filter(Boolean);
  if (typeof value === 'string' && value.trim()) {
    const text = value.trim();
    if (text.startsWith('[')) {
      try { return asStringList(JSON.parse(text)); } catch (_) { /* fall through */ }
    }
    return text.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
  }
  return [];
}

function truthy(value) {
  return value === true || ['true', '1', 'yes'].includes(String(value || '').trim().toLowerCase());
}

// Review flags live in the RAW extra_fields (publicExtraFields() drops them),
// so read property.extra_fields first and fall back to the extra passed in.
function copyReviewState(property = {}, extra = {}) {
  const candidates = [property?.admin_extra_fields, property?.extra_fields].filter((item) => item && typeof item === 'object');
  const raw = candidates.find((item) => item.staff_corrected_fields !== undefined || item.king_review_corrected_fields !== undefined || item.king_review_facts_confirmed !== undefined)
    || candidates[0]
    || {};
  const pick = (key) => (raw[key] !== undefined ? raw[key] : (extra || {})[key]);
  const staffFields = asStringList(pick('staff_corrected_fields'));
  const kingFields = asStringList(pick('king_review_corrected_fields'));
  const kingConfirmed = truthy(pick('king_review_facts_confirmed'));
  return {
    staffTitle: staffFields.includes('title'),
    staffDescription: staffFields.includes('description'),
    kingTitle: kingConfirmed || kingFields.includes('title'),
    kingDescription: kingConfirmed || kingFields.includes('description'),
    kingFields
  };
}

// Public flag so the SPA (assets/makaug-app.js) shows the reviewed title
// instead of building its own generic found-online title.
function publicCopyReviewed(property = {}, extra = {}) {
  const review = copyReviewState(property, extra);
  return { title: review.staffTitle || review.kingTitle, description: review.staffDescription || review.kingDescription };
}

function sanitizeStaffCopy(value = '') {
  return cleanPublicListingCopy(value)
    .replace(/#[\p{L}\p{N}_-]+/gu, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
    .slice(0, STAFF_COPY_MAX_CHARS)
    .trim();
}

// The "Found on TikTok … check the original post before paying" safety line.
// It is shown as its own notice in the source panel (found_online_notice on the
// API row), never appended to the description (P2, 10 Oct 2026).
function foundOnlineSourceLine(extra = {}) {
  const platform = redactThirdPartyPublicText(extra.source_platform || '') || 'the original source';
  // C15c: never "from tiktok.com"; the account handle or "<Platform> account".
  const rawSourceName = extra.source_name || extra.source_agent_name || '';
  const accountName = rawSourceName ? publicSourceAccountName(rawSourceName, extra) : '';
  // "Found on TikTok from TikTok account" says nothing; leave the name out.
  const sourceName = accountName && !/ account$|^Online source$/.test(accountName) ? redactThirdPartyPublicText(accountName) : '';
  return `Found on ${platform}${sourceName ? ` from ${sourceName}` : ''}. Check the original post before paying.`;
}

// Staff instructions that harvest and import code used to write into public
// copy: any "Confirm … before (public) approval." sentence (e.g. "Confirm the
// exact property pin and local amenities with the listing agent before
// approval."), "… before featuring.", and "Pending King review …" (P4).
// The same patterns are in assets/makaug-app.js sanitizePublicListingCopyForUi
// and scripts/report-staff-wording-in-public-copy.js.
const STAFF_INSTRUCTION_PATTERNS = [
  /\s*\bConfirm\b[^.!?]*?\bbefore\s+(?:public\s+)?approval\b[^.!?]*[.!?]?/gi,
  /\s*\bConfirm latest availability, exact pin, and ownership authority before featuring\.?/gi,
  /\s*\bPending King review\b[^.!?]*[.!?]?/gi
];

function stripStaffInstructions(value = '') {
  return STAFF_INSTRUCTION_PATTERNS.reduce((text, pattern) => text.replace(pattern, ''), String(value || ''));
}

/**
 * Adverts are often pasted from WhatsApp or written with an AI tool, and arrive
 * wrapped in *stars*, **double stars** or _underscores_ (a title of the form
 * "**1 acre of land for sale**" was live for a month in Oct 2026). On a page
 * those marks are noise. A pair around words is dropped, and so is a mark left
 * hanging at the very start or end. A star between two characters stays:
 * "50*100 ft" is a plot size.
 */
function stripMarkdownEmphasis(value = '') {
  return String(value || '')
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/(^|[^\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])/g, '$1$2')
    .replace(/(^|[^\w_])_(?=[^\s_])([^_\n]*?[^\s_])_(?![\w_])/g, '$1$2')
    .replace(/^[\s*_]*[*_]+(?=\S)/, '')
    .replace(/(\S)[*_]+[\s*_]*$/, '$1');
}

function cleanPublicListingCopy(value = '') {
  return stripStaffInstructions(stripMarkdownEmphasis(cleanText(value))).trim();
}

function redactThirdPartyPublicText(value = '') {
  return cleanPublicListingCopy(value)
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '')
    .replace(/\+?\d[\d\s().-]{6,}\d/g, '')
    .replace(/#[\p{L}\p{N}_-]+/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function publicAreaLabelFor(property = {}, extra = {}) {
  return cleanText(
    extra.resolved_location_label
    || property.area
    || property.district
    || property.address
    || ACTIVE_COUNTRY_NAME
  ) || ACTIVE_COUNTRY_NAME;
}

function publicListingTransaction(property = {}) {
  const transaction = cleanText(property.transaction_type || property.extra_fields?.transaction_type || '').toLowerCase();
  if (transaction === 'sale' || transaction === 'rent') return transaction;
  const type = cleanText(property.listing_type || property.category || '').toLowerCase();
  if (['rent', 'student', 'students', 'short_term', 'short-term'].includes(type)) return 'rent';
  if (type === 'sale') return 'sale';
  const period = normalizePricePeriodForWrite(cleanText(property.price_period || '').toLowerCase()) || '';
  if (['land', 'commercial'].includes(type) && ['month', 'week', 'year', 'semester', 'night', 'acre_yr'].includes(period)) return 'rent';
  if (type === 'land') return 'sale';
  return '';
}

function publicListingPricePeriod(property = {}) {
  const period = normalizePricePeriodForWrite(cleanText(property.price_period || '').toLowerCase()) || '';
  if (['month', 'week', 'year', 'semester', 'night', 'acre_yr'].includes(period)
    && publicListingTransaction(property) === 'sale') return '';
  return period;
}

function publicListingTitleContradictsFacts(property = {}, value = '') {
  const text = cleanText(value);
  const transaction = publicListingTransaction(property);
  if (transaction === 'sale' && /\b(?:for rent|to rent|to let|for lease)\b/i.test(text)) return true;
  if (transaction === 'sale' && /^rental\s+(?:property|apartments?|house|home)\s+in\b/i.test(text)) return true;
  if (transaction === 'sale' && /\/(?:month|mo|week|wk|year|yr|night|semester)\b/i.test(text)) return true;
  if (transaction === 'rent' && /\b(?:for sale|on sale)\b/i.test(text)) return true;
  const rawType = cleanText(property.property_type || '');
  const type = cleanText(property.listing_type || property.category || '').toLowerCase() === 'land'
    ? (/\bplots?\b/i.test(rawType) ? 'Plot' : 'Land') : rawType;
  if (!type || /^property$/i.test(type)) return false;
  if (/\bproperty\s+(?:for\s+(?:sale|rent)|in)\b/i.test(text) && !text.toLowerCase().includes(type.toLowerCase())) return true;
  const families = [
    /\b(?:land|plots?)\b/i,
    /\b(?:houses?|homes?|bungalows?|villas?|maisonettes?|duplex(?:es)?|townhouses?)\b/i,
    /\b(?:apartments?|flats?|condominiums?|condos?)\b/i,
    /\b(?:offices?)\b/i,
    /\b(?:shops?|retail)\b/i
  ];
  const family = families.find((pattern) => pattern.test(type));
  // A duplex penthouse or duplex apartment is still an apartment.
  const typeText = family === families[2]
    ? text.replace(/\bduplex(?:es)?[ -](?:penthouses?|apartments?|flats?|condominiums?|condos?)\b/gi, 'apartment')
    : text;
  return Boolean(family && !family.test(typeText) && families.some((pattern) => pattern.test(typeText)));
}

function thirdPartyTypeLabel(property = {}) {
  const type = cleanText(property.listing_type || property.category || '').toLowerCase();
  if (type === 'land') return 'land';
  if (type === 'commercial') return 'commercial property';
  if (type === 'student' || type === 'students') return 'student accommodation';
  return publicListingTransaction(property) === 'rent' ? 'property for rent' : 'property for sale';
}

function publicPriceLabelFor(property = {}) {
  const raw = property.price == null ? '' : String(property.price).replace(/[^\d.]/g, '');
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount <= 0) return 'Price on application';
  // C17: the found-online summary ("Guide price: …") printed the impossible
  // figure; a price outside the plausibility bounds reads Price on application.
  const extra = property.extra_fields && typeof property.extra_fields === 'object' ? property.extra_fields : {};
  const type = cleanText(property.listing_type || property.category || '').toLowerCase();
  const priceFacts = {
    ...property,
    price: amount,
    listing_type: ['sale', 'rent'].includes(type) ? publicListingTransaction(property) : type,
    price_period: publicListingPricePeriod(property)
  };
  if (property.price_on_application === true || extra.price_review === 'implausible'
    || isPriceImplausible(priceFacts)) return 'Price on application';
  const period = publicListingPricePeriod(property);
  const currencyLabel = IS_SOUTH_AFRICA ? 'R' : 'UGX';
  const locale = IS_SOUTH_AFRICA ? 'en-ZA' : 'en-US';
  // Rows store mo / monthly / per_month as well as month.
  return `${currencyLabel} ${Math.round(amount).toLocaleString(locale)}${sharedPricePeriodSuffix(normalizePricePeriodForWrite(period))}`;
}

function stripTransactionFromPublicPropertyType(value = '') {
  return redactThirdPartyPublicText(value)
    .replace(/\s+(?:for\s+sale|for\s+rent|to\s+rent)\s*$/i, '')
    .trim()
    .toLowerCase();
}

function collapseDuplicatePublicTransaction(value = '') {
  return redactThirdPartyPublicText(value)
    .replace(/\bfor\s+sale\s+for\s+sale\b/gi, 'for sale')
    .replace(/\bfor\s+rent\s+for\s+rent\b/gi, 'for rent')
    .replace(/\bto\s+rent\s+for\s+rent\b/gi, 'to rent')
    .trim();
}

// A title newly saved by the staff editor is the public title. The marker is
// bound to that exact title; older corrections keep their existing checks.
function authoritativeStaffTitle(property = {}, extra = {}) {
  const review = copyReviewState(property, extra);
  if (!review.staffTitle) return '';
  const candidates = [property?.admin_extra_fields, property?.extra_fields, extra];
  const current = cleanText(property?.title || '');
  if (!current) return '';
  const matched = candidates.some((item) => item && typeof item === 'object'
    && typeof item.staff_edited_title === 'string'
    && cleanText(item.staff_edited_title) === current);
  if (!matched) return '';
  const title = collapseDuplicatePublicTransaction(sanitizeStaffCopy(current));
  return title && !isPlaceholderOrGenericTitle(title) ? title : '';
}

function staffTitleCorrectionMarker(existing = {}, patch = {}) {
  if (!Object.prototype.hasOwnProperty.call(patch, 'title')) return {};
  const next = cleanText(patch.title);
  return next && next !== cleanText(existing.title) ? { staff_edited_title: next } : {};
}

function buildThirdPartyPublicTitle(property = {}, extra = {}) {
  const authoritative = authoritativeStaffTitle(property, extra);
  if (authoritative) return authoritative;
  const review = copyReviewState(property, extra);
  if (review.staffTitle) {
    const staffTitle = sanitizeStaffCopy(property.title || '');
    if (staffTitle && !publicListingTitleContradictsFacts(property, staffTitle)) return staffTitle;
  }
  const reviewedFields = review.kingFields;
  const reviewedTitle = collapseDuplicatePublicTransaction(property.title || '');
  const reviewedTitleLooksCopied = String(property.title || '').includes('#')
    || reviewedTitle.length > 160
    || reviewedTitle.split(/\s+/).filter(Boolean).length > 14;
  const typeForReview = cleanText(property.listing_type || property.category || '').toLowerCase();
  if (
    reviewedTitle
    && review.kingTitle
    && !reviewedTitleLooksCopied
    && !publicListingTitleContradictsFacts(property, reviewedTitle)
    && !(typeForReview !== 'land' && /^land\s+in\b/i.test(reviewedTitle))
  ) {
    return reviewedTitle;
  }
  const creatorTitle = tidyCreatorListingTitle(property, extra);
  // A stored "student" label must not throw away a plot-sale title. The
  // category is what was wrong, and the creator's wording stays.
  const creatorIsPlotSale = plotSaleBeatsStudentWords(creatorTitle);
  if (
    creatorTitle
    && !looksLikeMakaugTemplateTitle(creatorTitle)
    && (creatorIsPlotSale || !publicListingTitleContradictsFacts(property, creatorTitle))
  ) {
    return creatorTitle;
  }
  const area = publicAreaLabelFor(property, extra);
  const type = thirdPartyTypeLabel(property);
  const beds = Number(property.bedrooms);
  const roomLabel = Number.isFinite(beds) && beds > 0 && type !== 'land' && listingCarriesBedrooms(property) ? `${beds}-bed ` : '';
  const propertyType = stripTransactionFromPublicPropertyType(humanPropertyTypeLabel(property.property_type || ''))
    || (type === 'commercial property' || type === 'student accommodation' ? '' : inferredResidentialType(property));
  if (type === 'land') {
    const size = redactThirdPartyPublicText(extra.size_raw || property.land_size || '');
    return `${size ? `${size} ` : ''}Land in ${area}`.trim();
  }
  if (type === 'property for rent') return `${roomLabel}${propertyType || 'Property'} for rent in ${area}`.trim();
  if (type === 'commercial property') {
    const label = propertyType || 'commercial property';
    return `${label.charAt(0).toUpperCase()}${label.slice(1)} in ${area}`.trim();
  }
  if (type === 'student accommodation') return `Student accommodation in ${area}`.trim();
  return `${roomLabel}${propertyType || 'Property'} for sale in ${area}`.trim();
}

function buildThirdPartyPublicSummary(property = {}, extra = {}) {
  const review = copyReviewState(property, extra);
  if (review.staffDescription) {
    const staffDescription = sanitizeStaffCopy(property.description || '');
    // Staff's saved copy, unchanged; the safety line is found_online_notice.
    if (staffDescription) return staffDescription;
  }
  const area = publicAreaLabelFor(property, extra);
  const type = thirdPartyTypeLabel(property);
  const sourcePlatform = redactThirdPartyPublicText(extra.source_platform || 'the original source');
  const sourceName = redactThirdPartyPublicText(extra.source_name || extra.source_agent_name || '');
  const reviewedDescription = redactThirdPartyPublicText(property.description || '');
  const reviewedDescriptionLooksCopied = !reviewedDescription
    || reviewedDescription.length > 420
    || /\boriginal post date\b|\bsource post\b|\bthird-party\b|(?:makaug|seshaikhaya(?:\.com)?) has not verified/i.test(reviewedDescription);
  const price = publicPriceLabelFor(property);
  const bedrooms = Number(property.bedrooms);
  const bathrooms = Number(property.bathrooms);
  const landTitleAvailable = normalizeLandTitleAvailability(
    extra.land_title_available
      ?? extra.landTitleAvailable
      ?? extra.title_available
      ?? extra.land_title_status,
    extra.source_title,
    extra.source_caption,
    extra.source_description,
    extra.source_text,
    extra.source_visual_text
  );
  const landTitleLabel = publicLandTitleAvailabilityLabel(landTitleAvailable);
  const facts = [
    area && `Area: ${area}`,
    type && `Type: ${type}`,
    price && `Guide price: ${price}`,
    landTitleLabel && `Land title: ${landTitleLabel}`,
    Number.isFinite(bedrooms) && bedrooms > 0 ? `Bedrooms: ${bedrooms}` : '',
    Number.isFinite(bathrooms) && bathrooms > 0 ? `Bathrooms: ${bathrooms}` : ''
  ].filter(Boolean).join('. ');
  const source = sourceName ? `${sourceName} on ${sourcePlatform}` : sourcePlatform;
  if (
    reviewedDescription
    && review.kingDescription
    && !reviewedDescriptionLooksCopied
  ) {
    return `${reviewedDescription} Third-party property result found from ${source}. ${ACTIVE_PUBLIC_BRAND_LABEL} provides a search and discovery preview using limited factual information only. ${ACTIVE_PUBLIC_BRAND_LABEL} has not verified ownership, availability, price, land title, seller authority, image rights, or contact details. Open the original source before contacting the seller, arranging a viewing, or making any payment.`
      .replace(/\s+/g, ' ')
      .trim();
  }
  return `${buildThirdPartyPublicTitle(property, extra)} is a third-party property result found from ${source}. ${ACTIVE_PUBLIC_BRAND_LABEL} provides a search and discovery preview using limited factual information only. ${facts}. ${ACTIVE_PUBLIC_BRAND_LABEL} has not verified ownership, availability, price, land title, seller authority, image rights, or contact details. Open the original source before contacting the seller, arranging a viewing, or making any payment.`
    .replace(/\s+/g, ' ')
    .trim();
}

// Separate safety notice for found-online rows (null for everything else).
function foundOnlinePublicNotice(property = {}, extra = {}) {
  if (!isFoundOnlinePublicRow(property, extra)) return null;
  return foundOnlineSourceLine(extra || {});
}

function isFoundOnlinePublicRow(property = {}, safeExtra = null) {
  const extra = safeExtra || (property?.extra_fields && typeof property.extra_fields === 'object' ? property.extra_fields : {});
  const sourceText = [
    property?.source,
    property?.listed_via,
    extra?.source_badge,
    extra?.source_batch,
    extra?.source_platform,
    extra?.source_url,
    extra?.video_url
  ].filter(Boolean).join(' ').toLowerCase();
  return extra?.found_online === true
    || extra?.social_search_candidate === true
    || extra?.sourced_inventory_candidate === true
    || extra?.third_party_discovery_result === true
    || sourceText.includes('found_online')
    || sourceText.includes('found online')
    || sourceText.includes('sourced_online')
    || sourceText.includes('sourced online')
    || /tiktok\.com|youtube\.com|youtu\.be|instagram\.com|facebook\.com|fb\.watch|x\.com|twitter\.com/.test(sourceText);
}

// ---- Titles for owner/agent listings ---------------------------------------
// Captions were used as titles: "Land on sale!! Location: Gayaza Road … 120m
// per acre…", "NEW APARTMENT ALERT – KIWATULE! Looking for a modern…",
// "Plotforsale 50x100ft@15m team". Strip noise, sentence-case ALL CAPS, cut at
// a word boundary (≤ 160 chars), else fall back to a factual title.
// properties.title is unbounded text. 160 matches the listing form maxlength.
// Search-result titles are built separately by propertySeoTitle.
const TITLE_MAX_CHARS = 160;
const DANGLING_WORDS = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'in', 'at', 'on', 'for', 'to', 'with', 'near', 'from', 'by', 'off', 'along', 'opposite', 'behind', 'per', 'via', '&']);

function sentenceCaseSegment(segment = '') {
  const letters = segment.replace(/[^\p{L}]/gu, '');
  if (letters.length < 2 || letters !== letters.toUpperCase()) return segment;
  const lower = segment.toLowerCase();
  return lower.replace(/\p{L}/u, (char) => char.toUpperCase());
}

function stripTitleNoise(value = '') {
  return String(value || '')
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' ')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, ' ')
    .replace(/(^|\s|\S)@[\p{L}\p{N}_.]+/gu, '$1 ')
    .replace(/#[\p{L}\p{N}_-]+/gu, ' ')
    .replace(/\+?\d[\d\s().-]{7,}\d/g, ' ')
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}️︎‍⃣]/gu, ' ')
    .replace(/([!?.,:;\-–—*_~])\1+/g, '$1')
    .replace(/\s*([!?.,:;])\s*(?=[!?.,:;])/g, '')
    .replace(/[\s|•·]+/g, ' ')
    .replace(/\s+([!?.,:;])/g, '$1')
    .trim();
}

function cutTitleAtWord(value = '', max = TITLE_MAX_CHARS) {
  let text = value;
  if (text.length > max) {
    const slice = text.slice(0, max + 1);
    // Prefer a whole first sentence when one ends after 20 characters.
    const sentenceEnd = Math.max(slice.lastIndexOf('! '), slice.lastIndexOf('? '), slice.lastIndexOf('. '));
    const lastSpace = slice.lastIndexOf(' ');
    text = sentenceEnd >= 20
      ? slice.slice(0, sentenceEnd + 1).trim()
      : (lastSpace > 0 ? slice.slice(0, lastSpace) : slice.slice(0, max)).trim();
  }
  // Drop an unclosed "(" left by the cut, then never end on "(", punctuation
  // or a dangling preposition/article.
  if ((text.match(/\(/g) || []).length > (text.match(/\)/g) || []).length) {
    text = text.slice(0, text.lastIndexOf('(')).trim();
  }
  for (let guard = 0; guard < 8; guard += 1) {
    const before = text;
    text = text.replace(/[\s(\[{"'“‘\-–—:;,/&]+$/u, '').trim();
    if (/[!?.]$/.test(text) && text.length >= 20) break;
    const words = text.split(/\s+/);
    if (words.length > 1 && DANGLING_WORDS.has(words[words.length - 1].toLowerCase().replace(/[^\p{L}&]/gu, ''))) {
      words.pop();
      text = words.join(' ');
    }
    if (text === before) break;
  }
  return text;
}

// Bedrooms belong in a title only for places people live in. Land, plots,
// offices, shops and warehouses never get "6-bed" (Benard Gaita's 6-acre
// warehouse in MK-20261111-9D6051 showed "6-bed commercial land", 13 Nov 2026).
// A stray bedroom count on such a row is a data problem to review, not a title.
const NON_RESIDENTIAL_TYPE_KEYS = new Set(['commercial_land', 'office', 'shop_retail', 'warehouse_industrial', 'land', 'plot', 'plots']);
const NON_RESIDENTIAL_TYPE_WORDS = /\b(?:land|plots?|warehouses?|industrial|offices?|shops?|retail|godowns?|factory|factories|storage)\b/;
const BEDROOM_TYPE_WORDS = /\b(?:house|home|apartments?|flats?|bungalow|villa|mansion|maisonette|duplex|townhouse|hostel|hotel|guest|lodge|residential building|complex|mixed)\b/;
function listingCarriesBedrooms(row = {}) {
  const listingType = String(row.listing_type || row.category || row.type || '').toLowerCase().trim();
  if (listingType === 'land') return false;
  const rawType = String(row.property_type || row.subtype || '').toLowerCase().trim();
  const typeKey = rawType.replace(/[\s/.-]+/g, '_');
  if (NON_RESIDENTIAL_TYPE_KEYS.has(typeKey)) return false;
  const words = rawType.replace(/_/g, ' ');
  if (NON_RESIDENTIAL_TYPE_WORDS.test(words) && !BEDROOM_TYPE_WORDS.test(words)) return false;
  return true;
}

function factualListingTitle(row = {}) {
  const listingType = String(row.listing_type || row.category || '').toLowerCase();
  const typeKey = String(row.property_type || '').toLowerCase();
  const isLand = listingType === 'land'
    || (listingType !== 'commercial' && (/^(?:land|plots?)$/.test(typeKey) || (/\bplots?\b/.test(typeKey) && !/\b(house|home|apartment|flat)\b/.test(typeKey))));
  const forRent = publicListingTransaction(row) === 'rent';
  const typeLabel = isLand
    ? (/\bplots?\b/.test(typeKey) && !/\bland\b/.test(typeKey) && !/\b(house|home)\b/.test(typeKey) ? 'Plot' : 'Land')
    : (humanPropertyTypeLabel(row.property_type || '')
    || (listingType !== 'commercial' && listingType !== 'student' && listingType !== 'students' ? inferredResidentialType(row) : '')
    || (listingType === 'commercial' ? 'Commercial property' : (listingType === 'student' || listingType === 'students') ? 'Student room' : 'Property'));
  const beds = Number(row.bedrooms);
  const bedPrefix = !isLand && listingCarriesBedrooms(row) && Number.isFinite(beds) && beds > 0 ? `${beds}-bed ` : '';
  const area = String(row.area || row.district || '').trim() || ACTIVE_COUNTRY_NAME;
  const type = bedPrefix ? typeLabel.toLowerCase() : typeLabel;
  // A commercial advert with no known sale/rent intent must not be written up
  // as "for sale": the importer fed that line back in as source evidence and
  // office/shop lettings were stored as sales (MC-10, Dec 2026).
  const intentUnknown = listingType === 'commercial' && !publicListingTransaction(row);
  const title = intentUnknown
    ? `${bedPrefix}${type} in ${area}`
    : `${bedPrefix}${type} for ${forRent ? 'rent' : 'sale'} in ${area}`;
  return title.charAt(0).toUpperCase() + title.slice(1);
}

function looksLikeMakaugTemplateTitle(value = '') {
  const text = cleanText(value);
  if (!text) return false;
  if (/\((?:TikTok|YouTube|Instagram|Facebook)\s+\d{4}\)$/i.test(text)) return true;
  return /^(?:student accommodation(?:\s+in|\s+-)|land(?:\s+for\s+(?:sale|rent))?\s+in|plots?\s+for\s+(?:sale|rent)\s+in|property\s+for\s+(?:sale|rent)\s+in|commercial\s+property(?:\s+for\s+(?:sale|rent))?\s+in|\d+-bed\b)/i.test(text);
}

// Import fallbacks such as "Found-online TikTok property post 55" or
// "TikTok property post 12". These are not a creator title and must never
// be approved, published, or used as the start of a public description.
const PLACEHOLDER_TITLE_RE = /^(?:found[\s-]?online\s+)?(?:tiktok|facebook|instagram|youtube|x|twitter|linkedin)?\s*(?:property\s+)?(?:post|source)(?:\s+\d+)?\b/i;

function isPlaceholderOrGenericTitle(value = '') {
  const text = cleanText(value);
  if (!text) return true;
  if (/^found[\s-]?online property source$/i.test(text)) return true;
  if (/^property listing$/i.test(text)) return true;
  return PLACEHOLDER_TITLE_RE.test(text);
}

function rewritePlaceholderDescription(oldTitle, newTitle, description = '') {
  const desc = String(description || '');
  const nextTitle = cleanText(newTitle);
  const prevTitle = cleanText(oldTitle);
  if (!desc || !nextTitle) return desc;
  if (prevTitle && desc.startsWith(prevTitle)) return `${nextTitle}${desc.slice(prevTitle.length)}`;
  if (PLACEHOLDER_TITLE_RE.test(desc)) return desc.replace(PLACEHOLDER_TITLE_RE, nextTitle);
  return desc;
}

const PLACEHOLDER_TITLE_APPROVAL_ERROR = 'This listing still has a placeholder or generic title. Write a real title from the type, bedrooms, area, and sale or rent before approval.';

function placeholderTitleApprovalBlock(row = {}) {
  const title = cleanText(row.title);
  if (!isPlaceholderOrGenericTitle(title)) return null;
  return {
    code: 'placeholder_or_generic_title',
    error: PLACEHOLDER_TITLE_APPROVAL_ERROR,
    override_available: false
  };
}

// What a line of a caption has to carry to stand as a title: something a
// property is, or its size.
const TITLE_PROPERTY_SIGNAL = /\b(?:\d+(?:\.\d+)?\s*(?:acres?|decimals?|bed(?:room)?s?|rooms?|units?|plots?|sq\s*m|sqm|stor(?:e)?ys?)|lands?|plots?|acres?|decimals?|houses?|homes?|bungalows?|apartments?|flats?|rentals?|rooms?|shops?|offices?|warehouses?|hostels?|hotels?|lodges?|mansions?|villas?|buildings?|estates?|farms?|condos?|condominiums?|maisonettes?|duplex(?:es)?|commercial|residential|kibanja|bibanja|muzigo|mizigo|doubles|singles|studios?|arcades?|factory|factories|schools?)\b/i;

/**
 * The line of a caption that says what the property is.
 *
 * The first line was taken, whatever it said. 14 Nov 2026: four rental rooms
 * whose advert opened "Money needed" went live titled "Money needed", and two
 * acres whose advert opened "Members, members Hot Hot those are 2ACRES on
 * sale" went live titled exactly that. A line with no property in it is
 * passed over, and words in front of the property that are an address to the
 * reader are left off. '' when no line describes a property.
 */
function describingCaptionClause(caption = '', property = {}) {
  const clauses = String(caption || '').split(/[•|\n]/).map((part) => stripTitleNoise(part)).filter(Boolean);
  for (const raw of clauses) {
    const at = raw.search(TITLE_PROPERTY_SIGNAL);
    if (at < 0) continue;
    const lead = raw.slice(0, at).trim();
    const leadWords = lead ? lead.split(/\s+/).length : 0;
    // "Newly built 3 bedroom house" keeps its opening; "Hot deal! 2 acres"
    // and "Members, members those are 2 acres" start at the property.
    const dropLead = leadWords >= 4 || /[.!?:]$/.test(lead);
    let clause = (dropLead ? raw.slice(at) : raw).replace(/\b(\d+(?:\.\d+)?)(acres?|decimals?|bedrooms?)\b/gi, (_m, n, unit) => `${n} ${unit.toLowerCase()}`).trim();
    // "Three double rooms for sale, plot size 35x45ft, collecting ..." is
    // titled by what comes before its first comma, when that says enough.
    const head = clause.split(/,(?!\d)|[.;!?](?=\s|$)/)[0].trim();
    if (head.length >= 12 && TITLE_PROPERTY_SIGNAL.test(head)) clause = head;
    clause = clause.replace(/[\s.,;:!?-]+$/, '');
    if (clause.length < 8 && clauses.length === 1) return '';
    const area = cleanText(property.area || '');
    if (clause.length < 28 && area && !clause.toLowerCase().includes(area.toLowerCase())) {
      const deal = /\b(?:for|on)\s+(?:sale|rent)\b|\bto\s+let\b/i.test(clause)
        ? ''
        : ` for ${publicListingTransaction(property) === 'rent' ? 'rent' : 'sale'}`;
      clause = `${clause}${deal} in ${area}`;
    }
    return clause;
  }
  return '';
}

function creatorListingWording(property = {}, extra = {}) {
  const bag = extra && typeof extra === 'object' ? extra : {};
  const nested = property.extra_fields && typeof property.extra_fields === 'object' ? property.extra_fields : {};
  const stored = cleanText(property.title);
  const sources = [
    bag.youtube_source_title,
    nested.youtube_source_title,
    bag.source_title,
    nested.source_title,
    property.source_title,
  ].map(cleanText).filter(Boolean);
  const source = sources.find((value) => !looksLikeMakaugTemplateTitle(value) && !isPlaceholderOrGenericTitle(value));
  if ((looksLikeMakaugTemplateTitle(stored) || isPlaceholderOrGenericTitle(stored)) && source && source.toLowerCase() !== stored.toLowerCase()) return source;
  if (stored && !looksLikeMakaugTemplateTitle(stored) && !isPlaceholderOrGenericTitle(stored)) return stored;
  if (source) return source;
  const caption = String(bag.source_caption || nested.source_caption || property.source_caption || '');
  const clause = describingCaptionClause(caption, property);
  if (clause.length >= 8 && !looksLikeMakaugTemplateTitle(clause) && !isPlaceholderOrGenericTitle(clause)) return clause;
  return isPlaceholderOrGenericTitle(stored) ? '' : stored;
}

function tidyCreatorListingTitle(property = {}, extra = {}) {
  const wording = creatorListingWording(property, extra);
  if (!wording) return '';
  return cleanListingTitle({ ...property, title: wording }, { templateFallback: false });
}

function cleanListingTitle(row = {}, options = {}) {
  const allowTemplate = options.templateFallback !== false;
  const original = String(row.title || '').replace(/\s+/g, ' ').trim();
  const fallback = () => (allowTemplate ? factualListingTitle(row) : stripTitleNoise(original));
  // A title typed by staff or the King (Manage → Edit, Preview & edit) is the
  // public title, unless it contradicts the listing's facts.
  if (allowTemplate) {
    const authoritative = authoritativeStaffTitle(row, row.extra_fields);
    if (authoritative) return authoritative;
  }
  if (allowTemplate && copyReviewState(row, row.extra_fields).staffTitle) {
    const typed = collapseDuplicatePublicTransaction(sanitizeStaffCopy(original));
    if (typed && !isPlaceholderOrGenericTitle(typed) && !publicListingTitleContradictsFacts(row, typed)) return typed;
  }
  if (isPlaceholderOrGenericTitle(original) || publicListingTitleContradictsFacts(row, original)) return fallback();
  // Stored enums in titles ("shop_retail in Kampala") read as labels.
  const humanised = original.replace(/\b[a-z]+(?:_[a-z]+)+\b/gi, (word) => humanPropertyTypeLabel(word.toLowerCase()));
  const stripped = stripTitleNoise(cleanPublicListingCopy(humanised))
    .split(/(\s[–—-]\s|[!?.]\s)/)
    .map((part) => sentenceCaseSegment(part))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  const cleaned = cutTitleAtWord(stripped);
  const hasLetters = /\p{L}/u.test(cleaned);
  const lostTooMuch = original.length > 0 && stripped.length < original.length / 2;
  if (!cleaned || cleaned.length < 12 || !hasLetters || lostTooMuch) return fallback();
  if (allowTemplate) {
    const specific = generalisedListingTitle(row, cleaned);
    if (specific) return specific;
  }
  if (!/^\p{L}/u.test(cleaned)) return cleaned;
  return cleaned.replace(/\p{L}/u, (char) => char.toUpperCase());
}

// ---- Amenities -------------------------------------------------------------
// Only real amenities are public. Mirrors the LP_CONFIG amenity values and
// labels in assets/makaug-app.js, plus common amenities owners type freely.
// Internal moderation tags ("Found online", "TikTok source evidence", "Agent
// follow-up required", "HD photos to verify", "Road access to verify", "Title
// to verify") were written into amenities at import and must never show.
const LP_AMENITY_VALUES = [
  'parking', 'security', 'borehole', 'generator', 'garden', 'wall', 'servant', 'wifi', 'solar', 'water_tank',
  'paved', 'near_taxi', 'cctv', 'water', 'balcony', 'furnished', 'garbage', 'road', 'power', 'fenced',
  'surveyed', 'ready_docs', 'title_ready', 'near_tarmac', 'flat', 'drainage', 'loading', 'internet', 'fire',
  'dock', 'study', 'laundry', 'meals', 'shuttle', 'warden', 'curfew'
];
const LP_AMENITY_LABELS = [
  'Parking', 'Security', 'Borehole Water', 'Generator', 'Garden', 'Perimeter Wall', 'Servant Quarters',
  'WiFi/Internet', 'Solar', 'Water Tank', 'Paved Compound', 'Near Taxi Stage', 'CCTV', 'Reliable Water',
  'Balcony', 'Furnished', 'Garbage Collection', 'Road Access', 'Water Nearby', 'Electricity Nearby', 'Fenced',
  'Surveyed', 'Ready Documents', 'Title Available', 'Near Tarmac', 'Flat Land', 'Good Drainage',
  '3-Phase Power', 'Loading Bay', 'Fibre Internet', 'Generator Backup', 'Fire Safety Systems', 'Water Storage',
  'Delivery Dock', 'WiFi', 'Study Area', 'Laundry', 'Meals', 'Water', 'Reliable Power', 'Campus Shuttle',
  'Warden / Matron', 'Curfew Policy'
];
const COMMON_AMENITY_LABELS = [
  'Swimming Pool', 'Pool', 'Gym', 'Lift', 'Elevator', 'Air Conditioning', 'AC', 'Backup Generator',
  'Electricity', 'Power', 'Internet', 'TV', 'DSTV', 'Kitchen', 'Fitted Kitchen', 'Wardrobes', 'Built-in Wardrobes',
  'Gated Community', 'Gate', 'Compound', 'Garage', 'Boys Quarters', 'Servant Quarter', 'Store', 'Staff Quarters',
  'Playground', 'Water Heater', 'Hot Water', 'Shower', 'Bathtub', 'En-suite', 'Ensuite', 'Self-contained',
  'Tiled Floors', 'Electric Fence', 'Guard', 'Askari', 'Lake View', 'View', 'Rooftop', 'Terrace', 'Veranda',
  'Pet Friendly', 'Cleaning', 'Housekeeping', 'Reception', 'Conference Room', 'Office Space', 'Shops',
  'Tarmac Road', 'Murram Road', 'Title', 'Land Title', 'Mailo Title', 'Freehold Title', 'Leasehold Title',
  'Water Connected', 'Power Connected', 'Electricity Connected', 'Near School', 'Near Hospital', 'Near Market'
];

function amenityKey(value = '') {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}/&+-]+/gu, ' ')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

const PUBLIC_AMENITY_KEYS = new Set([
  ...LP_AMENITY_VALUES.map((value) => amenityKey(value.replace(/_/g, ' '))),
  ...LP_AMENITY_VALUES.map((value) => amenityKey(value)),
  ...LP_AMENITY_LABELS.map(amenityKey),
  ...COMMON_AMENITY_LABELS.map(amenityKey)
]);

const INTERNAL_REVIEW_TAG_PATTERNS = [
  /^found online$/i,
  /source evidence$/i,
  /follow[- ]?up required/i,
  /\bto verify$/i,
  /\bverify\b/i,
  /^hd photos/i
];

function isInternalReviewTag(value = '') {
  const text = String(value || '').trim();
  return Boolean(text) && INTERNAL_REVIEW_TAG_PATTERNS.some((pattern) => pattern.test(text));
}

function isPublicAmenity(value = '') {
  if (typeof value !== 'string') return false;
  if (isInternalReviewTag(value)) return false;
  return PUBLIC_AMENITY_KEYS.has(amenityKey(value));
}

function filterPublicAmenities(amenities) {
  const list = Array.isArray(amenities) ? amenities : [];
  const seen = new Set();
  return list.filter((item) => {
    if (!isPublicAmenity(item)) return false;
    const key = amenityKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ---- Contact line ----------------------------------------------------------
// Derived from the contact we actually show, never a label frozen at import
// ("Contact through the public TikTok source" next to Call/WhatsApp buttons).
function publicContactLabelFor({ phone = '', email = '', platform = '', hasSourceUrl = false } = {}) {
  if (String(phone || '').trim()) return 'Call or WhatsApp the agent';
  if (String(email || '').trim()) return 'Email the agent';
  if (hasSourceUrl) return `Contact via ${String(platform || '').trim() || 'source'} source`;
  return null;
}

// ---- Server-rendered pages -------------------------------------------------
// The SSR selects only the raw extra_fields keys listed here
// (LISTING_COPY_EXTRA_KEYS) and turns them into the same "safe extra" shape
// the JSON API passes to the builders, so both render identical copy.
const LISTING_COPY_EXTRA_KEYS = [
  'price_review',
  'found_online', 'social_search_candidate', 'sourced_inventory_candidate', 'found_online_candidate',
  'source_badge', 'source_batch', 'source_platform', 'source_url', 'source_post_url', 'post_url',
  'platform_url', 'original_url', 'source_contact_url', 'video_url', 'source_name', 'source_agent_name',
  'resolved_location_label', 'size_raw', 'land_title_available', 'landTitleAvailable', 'title_available',
  'land_title_status', 'source_title', 'source_caption', 'source_description', 'source_text',
  'source_visual_text', 'video_ocr_text', 'frame_ocr_text',
  'staff_corrected_fields', 'king_review_corrected_fields', 'king_review_facts_confirmed', 'staff_edited_title'
];

function listingCopyExtraSql(alias = 'p') {
  return `jsonb_build_object(${LISTING_COPY_EXTRA_KEYS.map((key) => `'${key}', ${alias}.extra_fields->'${key}'`).join(', ')})`;
}

function inferSourcePlatform(value = '') {
  const url = cleanText(value).toLowerCase();
  if (url.includes('tiktok.com')) return 'TikTok';
  if (url.includes('instagram.com')) return 'Instagram';
  if (url.includes('facebook.com') || url.includes('fb.watch')) return 'Facebook';
  if (url.includes('x.com') || url.includes('twitter.com')) return 'X/Twitter';
  if (url.includes('youtube.com') || url.includes('youtu.be')) return 'YouTube';
  return '';
}

function listingCopyExtraFromRaw(raw = {}) {
  const extra = raw && typeof raw === 'object' ? raw : {};
  const sourceUrl = cleanText(extra.source_url || extra.source_post_url || extra.post_url || extra.platform_url || extra.original_url);
  const landTitleAvailable = normalizeLandTitleAvailability(
    extra.land_title_available ?? extra.landTitleAvailable ?? extra.title_available ?? extra.land_title_status,
    extra.source_title,
    extra.source_caption,
    extra.source_description,
    extra.source_text,
    extra.source_visual_text,
    extra.video_ocr_text,
    extra.frame_ocr_text
  );
  return {
    price_review: cleanText(extra.price_review) || '',
    found_online: extra.found_online === true,
    social_search_candidate: extra.social_search_candidate === true,
    sourced_inventory_candidate: extra.sourced_inventory_candidate === true,
    found_online_candidate: truthy(extra.found_online_candidate),
    third_party_discovery_result: extra.found_online === true
      || extra.social_search_candidate === true
      || extra.sourced_inventory_candidate === true
      || /found|sourced/i.test(String(extra.source_badge || '')),
    source_badge: extra.source_badge || null,
    source_batch: extra.source_batch || null,
    source_platform: cleanText(extra.source_platform) || inferSourcePlatform(sourceUrl) || inferSourcePlatform(extra.source_contact_url) || null,
    source_url: sourceUrl || null,
    video_url: extra.video_url || null,
    source_name: extra.source_name || null,
    source_agent_name: extra.source_agent_name || extra.source_name || null,
    resolved_location_label: extra.resolved_location_label || null,
    size_raw: extra.size_raw || '',
    land_title_available: landTitleAvailable || null,
    staff_corrected_fields: extra.staff_corrected_fields,
    staff_edited_title: typeof extra.staff_edited_title === 'string' ? extra.staff_edited_title : null,
    king_review_corrected_fields: extra.king_review_corrected_fields,
    king_review_facts_confirmed: extra.king_review_facts_confirmed
  };
}

module.exports = {
  ACTIVE_PUBLIC_BRAND_LABEL,
  STAFF_COPY_MAX_CHARS,
  cleanPublicListingCopy,
  stripMarkdownEmphasis,
  redactThirdPartyPublicText,
  publicAreaLabelFor,
  publicListingTransaction,
  publicListingPricePeriod,
  publicListingTitleContradictsFacts,
  thirdPartyTypeLabel,
  publicPriceLabelFor,
  stripTransactionFromPublicPropertyType,
  collapseDuplicatePublicTransaction,
  copyReviewState,
  publicCopyReviewed,
  authoritativeStaffTitle,
  staffTitleCorrectionMarker,
  sanitizeStaffCopy,
  foundOnlineSourceLine,
  foundOnlinePublicNotice,
  STAFF_INSTRUCTION_PATTERNS,
  stripStaffInstructions,
  looksLikeMakaugTemplateTitle,
  isPlaceholderOrGenericTitle,
  rewritePlaceholderDescription,
  PLACEHOLDER_TITLE_APPROVAL_ERROR,
  placeholderTitleApprovalBlock,
  creatorListingWording,
  tidyCreatorListingTitle,
  buildThirdPartyPublicTitle,
  buildThirdPartyPublicSummary,
  isFoundOnlinePublicRow,
  isInternalReviewTag,
  isPublicAmenity,
  filterPublicAmenities,
  publicContactLabelFor,
  cleanListingTitle,
  factualListingTitle,
  listingCarriesBedrooms,
  TITLE_MAX_CHARS,
  LISTING_COPY_EXTRA_KEYS,
  listingCopyExtraSql,
  listingCopyExtraFromRaw
};
