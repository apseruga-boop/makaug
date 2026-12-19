'use strict';

const { isPriceImplausible } = require('../utils/pricePlausibility');

const { tenantFor } = require('../packages/shared-country-core');

const ACTIVE_COUNTRY_CODE = String(process.env.COUNTRY_CODE || 'UG').trim().toUpperCase();
const ACTIVE_TENANT = tenantFor(ACTIVE_COUNTRY_CODE);
const DEFAULT_HOME_URL = ACTIVE_TENANT.domain;
// How many properties one answer lists. Three until 1 Dec 2026, with "Reply
// 1, 2 or 3 to see one, MORE for more" under them: Arthur, that afternoon,
// "we give a list of like 10 properties that they can check … I do not like
// that 2 for 1 more, 3". Ten, each with its own link, and nothing to type.
const WHATSAPP_PROPERTY_SEARCH_PREVIEW_LIMIT = 10;

function cleanText(value = '') {
  return String(value || '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanWhatsappTitleText(value = '') {
  // A title pasted with **stars** or _underscores_ round it: WhatsApp would
  // print some of them and embolden the rest ("**1 acre of land**", Oct 2026).
  return require('./publicListingCopy').stripMarkdownEmphasis(cleanText(value))
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '')
    .replace(/\+?\d[\d\s()./-]{6,}\d/g, '')
    .replace(/#[\p{L}\p{N}_.-]+/gu, '')
    .replace(/[\p{Regional_Indicator}\p{Extended_Pictographic}]/gu, '')
    .replace(/[|•]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.;:!?-]+|[\s,.;:!?-]+$/g, '')
    .trim();
}

function normalizedListingType(row = {}) {
  const raw = cleanText(row.listing_type || row.category || row.type).toLowerCase();
  if (['sale', 'for_sale', 'buy'].includes(raw)) return 'sale';
  if (['rent', 'rental', 'to_rent'].includes(raw)) return 'rent';
  if (['student', 'students', 'hostel'].includes(raw)) return 'student';
  if (raw === 'commercial') return 'commercial';
  if (raw === 'land') return 'land';
  return 'sale';
}

function whatsappListingTypeLabel(row = {}) {
  const labels = {
    sale: 'For Sale',
    rent: 'For Rent',
    student: 'Student',
    commercial: 'Commercial',
    land: 'Land'
  };
  return labels[normalizedListingType(row)] || labels.sale;
}

const COUNT_WORDS = Object.freeze({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 });

/**
 * What a place is, from the words its own post opens with, when the listing
 * has no type or bedrooms of its own: "Single rooms in kireka self contained
 * available …" is a self-contained single room. 19 Dec 2026: a renter asking
 * for a house in Kireka at 400k was sent ten lines of "Property, Kireka", and
 * could not tell the single rooms from the two-bedroom. '' when it does not say.
 */
function homeKindFromWords(row = {}) {
  const text = `${cleanText(row.title)} ${cleanText(row.description).slice(0, 200)}`.toLowerCase();
  if (!text.trim()) return '';
  const selfContained = /\bself[\s-]*contain(?:ed)?\b/.test(text);
  const room = text.match(/\b(single|double)\s+rooms?\b/);
  if (room) return `${selfContained ? 'Self-contained ' : ''}${room[1]} room`.replace(/^\w/, (first) => first.toUpperCase());
  const beds = text.match(/\b(\d|one|two|three|four|five|six)\s*-?\s*bed(?:room)?s?\b/);
  if (beds) {
    const count = Number(beds[1]) || COUNT_WORDS[beds[1]] || 0;
    if (count > 0) return `${count}-bedroom ${/\b(?:apartment|flat)s?\b/.test(text) ? 'apartment' : (/\b(?:house|bungalow)s?\b/.test(text) ? 'house' : 'home')}`;
  }
  if (/\bstudio\b/.test(text)) return 'Studio';
  if (/\bbed[\s-]?sitters?\b/.test(text)) return 'Bedsitter';
  return '';
}

function generatedWhatsappTitle(row = {}) {
  const area = cleanText(row.area || row.district || ACTIVE_TENANT.countryName);
  const type = normalizedListingType(row);
  const ownType = cleanText(row.property_type).toLowerCase();
  const kind = (type === 'rent' || type === 'sale') && !Number(row.bedrooms) && (!ownType || /^(?:property|properties|other|residential)$/.test(ownType))
    ? homeKindFromWords(row)
    : '';
  if (kind) return `${kind} ${type === 'rent' ? 'for rent' : 'for sale'} in ${area}`;
  if (type === 'rent') return `Property for rent in ${area}`;
  if (type === 'student') return `Student accommodation in ${area}`;
  if (type === 'commercial') return `Commercial property in ${area}`;
  if (type === 'land') return `Land for sale in ${area}`;
  return `Property for sale in ${area}`;
}

function cleanWhatsappPropertyTitle(row = {}) {
  const raw = cleanText(row.title);
  const cleaned = cleanWhatsappTitleText(raw);
  const sourceLike = raw.length > 100
    || /#|https?:\/\/|\b(?:call|whats ?app|contact|more information|more info|fyp|tiktok|posted online|sourced online)\b/i.test(raw)
    || /\+?\d[\d\s()./-]{6,}\d/.test(raw)
    || cleaned.length > 90;
  if (!sourceLike && cleaned.length >= 4) return cleaned;
  return generatedWhatsappTitle(row);
}

function compactNumber(value, divisor, suffix) {
  const scaled = value / divisor;
  const digits = Number.isInteger(scaled) ? 0 : (scaled >= 10 ? 1 : 2);
  return `${scaled.toFixed(digits).replace(/\.0+$|(?<=\.\d)0+$/g, '')}${suffix}`;
}

const STUDENT_PRICE_PERIODS = Object.freeze({
  mo: 'month', month: 'month', monthly: 'month',
  sem: 'semester', semester: 'semester',
  yr: 'year', year: 'year', yearly: 'year',
  wk: 'week', week: 'week', weekly: 'week'
});

function meaningfulWhatsappPeriod(row = {}) {
  const type = normalizedListingType(row);
  if (type === 'sale') return '';
  if (type === 'rent') return 'month';
  if (type === 'student') {
    // By the semester, unless the listing says otherwise. A room at 450K a
    // month was being shown to students as "450K/semester": a different room
    // at a quarter of the price.
    const stored = cleanText(row.price_period || row.period || '').toLowerCase();
    return STUDENT_PRICE_PERIODS[stored] || 'semester';
  }

  const transaction = cleanText(row.transaction_type || row.transaction || '').toLowerCase();
  const rawPeriod = cleanText(row.price_period || row.period || '').toLowerCase();
  if (/sale|sell|buy|once/.test(transaction)) return '';
  const rental = /rent|lease|let/.test(transaction)
    || /^(?:mo|month|monthly|yr|year|yearly|week|weekly|day|daily|night|nightly|acre_yr|acre-year)$/.test(rawPeriod);
  if (!rental) return '';

  const periodMap = {
    mo: 'month', monthly: 'month', month: 'month',
    yr: 'year', yearly: 'year', year: 'year',
    weekly: 'week', week: 'week',
    daily: 'day', day: 'day',
    nightly: 'night', night: 'night',
    acre_yr: 'acre/year', 'acre-year': 'acre/year'
  };
  return periodMap[rawPeriod] || 'month';
}

function formatWhatsappPropertyPrice(row = {}) {
  const extra = row.extra_fields && typeof row.extra_fields === 'object' ? row.extra_fields : {};
  const amount = Number(row.price);
  // C17: an implausible price is never sent as a number.
  if (row.price_on_application === true || extra.price_on_application === true || extra.price_review === 'implausible'
    || !Number.isFinite(amount) || amount <= 0 || isPriceImplausible(row)) {
    return 'Price on application (POA)';
  }
  let amountText = '';
  if (amount >= 1_000_000_000) amountText = compactNumber(amount, 1_000_000_000, 'B');
  else if (amount >= 1_000_000) amountText = compactNumber(amount, 1_000_000, 'M');
  else if (amount >= 1_000) amountText = compactNumber(amount, 1_000, 'K');
  else amountText = Math.round(amount).toLocaleString(ACTIVE_TENANT.dateLocale || 'en-UG');
  const period = meaningfulWhatsappPeriod(row) || pricedPerUnit(row);
  return `${ACTIVE_TENANT.currencyLabel} ${amountText}${period ? `/${period}` : ''}`;
}

/**
 * Land priced by the acre, the decimal or the plot says so. "40 square miles
 * for sale in Masaka" at UGX 6,000,000 an acre was shown as "USh 6M" (1 Dec
 * 2026): the price of one acre, read as the price of the land.
 */
function pricedPerUnit(row = {}) {
  const period = cleanText(row.price_period || row.period || '').toLowerCase();
  return { acre: 'acre', per_acre: 'acre', decimal: 'decimal', per_decimal: 'decimal', plot: 'plot', per_plot: 'plot', hectare: 'hectare' }[period] || '';
}

function publicMediaUrl(value = '') {
  const candidate = cleanText(value);
  if (!candidate || candidate.length > 2000) return '';
  try {
    const parsed = new URL(candidate);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return '';
    return parsed.toString();
  } catch (_error) {
    return '';
  }
}

function firstImageFromCollection(value) {
  if (!Array.isArray(value)) return '';
  for (const item of value) {
    const url = publicMediaUrl(typeof item === 'string' ? item : item?.url || item?.src || item?.image_url);
    if (url) return url;
  }
  return '';
}

/**
 * Only a picture we serve ourselves goes on a WhatsApp card.
 *
 * WhatsApp cannot be handed a link; the transport has to download the file
 * first. A thumbnail hotlinked from the site a listing was found on — a signed
 * TikTok CDN URL, say — answers that download with 403. The send then fails,
 * and because the photo and the words travel as one message, the words are
 * lost with it: on 25 Sep 2026 someone asking for a house in Lweza got nothing
 * back at all, twice.
 *
 * A card with no photo is worth immeasurably more than a card that cannot be
 * sent, so anything we do not host is not offered as the image.
 */
function ownMediaHost(host = '') {
  const candidate = String(host || '').toLowerCase();
  if (!candidate) return false;
  const hosts = new Set();
  const add = (value) => {
    try {
      const parsed = new URL(String(value || '').trim());
      if (parsed.host) hosts.add(parsed.host.toLowerCase());
    } catch (_error) { /* not a URL we can learn a host from */ }
  };
  add(ACTIVE_TENANT.domain);
  add(process.env.PUBLIC_BASE_URL);
  add(process.env.S3_PUBLIC_BASE_URL);
  for (const known of hosts) {
    if (candidate === known) return true;
    // media.makaug.com is ours; p19-common-sign.tiktokcdn-us.com is not.
    const root = known.replace(/^www\./, '');
    if (candidate === root || candidate.endsWith(`.${root}`)) return true;
  }
  return false;
}

function servablePropertyImageUrl(value = '') {
  const url = publicMediaUrl(value);
  if (!url) return '';
  try {
    return ownMediaHost(new URL(url).host) ? url : '';
  } catch (_error) {
    return '';
  }
}

function whatsappPropertyImageUrl(row = {}) {
  const extra = row.extra_fields && typeof row.extra_fields === 'object' ? row.extra_fields : {};
  const rawSource = extra.raw_source_post && typeof extra.raw_source_post === 'object' ? extra.raw_source_post : {};
  const candidates = [
    row.primary_image_url,
    row.primaryImageUrl,
    firstImageFromCollection(row.images),
    firstImageFromCollection(row.image_urls),
    extra.tiktok_thumbnail_cache_url,
    extra.thumbnail_cache_url,
    extra.source_thumbnail_cache_url,
    extra.cached_thumbnail_url,
    extra.oembed_thumbnail_url,
    extra.tiktok_thumbnail_url,
    extra.video_thumbnail_url,
    extra.source_thumbnail_url,
    extra.thumbnail_url,
    rawSource.oembed_thumbnail_url,
    rawSource.tiktok_thumbnail_url,
    rawSource.video_thumbnail_url,
    rawSource.source_thumbnail_url,
    rawSource.thumbnail_url
  ];
  for (const candidate of candidates) {
    const url = servablePropertyImageUrl(candidate);
    if (url) return url;
  }
  return '';
}

function safeHomeUrl(value = DEFAULT_HOME_URL) {
  return publicMediaUrl(value) || DEFAULT_HOME_URL;
}

function propertyUrlForWhatsapp(row = {}, homeUrl = DEFAULT_HOME_URL) {
  const direct = publicMediaUrl(row.property_url || row.url);
  if (direct) return direct;
  const base = safeHomeUrl(homeUrl).replace(/\/+$/, '');
  return `${base}/property/${encodeURIComponent(cleanText(row.id))}`;
}

function buildWhatsappPropertyCard(row = {}, {
  homeUrl = DEFAULT_HOME_URL,
  allPropertiesUrl = ''
} = {}) {
  const base = safeHomeUrl(homeUrl).replace(/\/+$/, '');
  const browseUrl = publicMediaUrl(allPropertiesUrl) || base;
  const location = [cleanText(row.area), cleanText(row.district)].filter(Boolean).join(', ') || ACTIVE_TENANT.countryName;
  const propertyUrl = propertyUrlForWhatsapp(row, base);
  const caption = [
    `🏡 ${cleanWhatsappPropertyTitle(row)}`,
    `📍 ${location}`,
    `🏷️ ${whatsappListingTypeLabel(row)}`,
    `💰 ${formatWhatsappPropertyPrice(row)}`,
    `🔗 View photos, map & enquire: ${propertyUrl}`,
    `🔎 View all properties: ${browseUrl}`
  ].join('\n');
  return {
    caption,
    imageUrl: whatsappPropertyImageUrl(row),
    propertyUrl,
    allPropertiesUrl: browseUrl
  };
}

function propertyIdsFromWhatsappReply(value = '', homeUrl = DEFAULT_HOME_URL) {
  const base = safeHomeUrl(homeUrl).replace(/\/+$/, '');
  const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = String(value || '').matchAll(new RegExp(`${escaped}/property/([A-Za-z0-9-]{6,})`, 'ig'));
  return [...new Set(Array.from(matches, (match) => match[1]).filter(Boolean))];
}

function propertyIdFromWhatsappReply(value = '', homeUrl = DEFAULT_HOME_URL) {
  return propertyIdsFromWhatsappReply(value, homeUrl)[0] || '';
}

function whatsappSearchTypeLabel(searchType = '') {
  const clean = cleanText(searchType).toLowerCase();
  const labels = {
    sale: 'properties for sale',
    rent: 'rental properties',
    student: 'student accommodation listings',
    commercial: 'commercial property listings',
    land: 'land listings',
    any: 'properties'
  };
  return labels[clean] || labels.any;
}

function whatsappHomeTypeLine(row = {}, title = '') {
  const type = cleanText(row.property_type).toLowerCase().replace(/_/g, ' ');
  const beds = Number(row.bedrooms);
  const titleLower = cleanText(title).toLowerCase();
  const typeInTitle = type && titleLower.includes(type);
  const bedsInTitle = /\b\d+\s*-?\s*(?:bed|bdrm|bedroom)/i.test(titleLower) || /\b(?:single|double) room\b|\bstudio\b|\bbedsitter\b/i.test(titleLower);
  const parts = [];
  if (Number.isFinite(beds) && beds > 0 && !bedsInTitle) parts.push(`${beds} bedroom${beds === 1 ? '' : 's'}`);
  if (type && !typeInTitle && !/^(?:property|properties|other)$/.test(type)) parts.push(type);
  return parts.join(' · ');
}

function totalWhatsappSearchMatches(rows = []) {
  const safeRows = Array.isArray(rows) ? rows : [];
  return Math.max(
    safeRows.length,
    ...safeRows
      .map((row) => Number(row?.total_count || 0))
      .filter((value) => Number.isFinite(value) && value > 0)
  );
}

/**
 * A property's short link: makaug.com/p/74234ea2, the first part of its id.
 * The long one (makaug.com/property/74234ea2-2cfe-4ecb-…) filled half a line
 * of every result and told nobody anything (16 Nov 2026: "naff and a bit
 * boring"). /p/<code> on the site sends it to the property page.
 */
function shortPropertyCode(id = '') {
  const match = cleanText(id).toLowerCase().match(/^([0-9a-f]{8})-?[0-9a-f]{4}/);
  return match ? match[1] : '';
}

function homeHost(homeUrl = DEFAULT_HOME_URL) {
  return safeHomeUrl(homeUrl).replace(/\/+$/, '').replace(/^https?:\/\//i, '');
}

function shortPropertyUrl(row = {}, homeUrl = DEFAULT_HOME_URL) {
  const code = shortPropertyCode(row.id);
  return code ? `${homeHost(homeUrl)}/p/${code}` : propertyUrlForWhatsapp(row, homeUrl);
}

/** The short codes in a reply, in the order they appear. */
function shortCodesFromWhatsappReply(value = '', homeUrl = DEFAULT_HOME_URL) {
  const escaped = homeHost(homeUrl).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = String(value || '').matchAll(new RegExp(`(?:https?://)?${escaped}/p/([0-9a-f]{8})\\b`, 'ig'));
  return [...new Set(Array.from(matches, (match) => match[1].toLowerCase()))];
}

/**
 * The picture that goes with a property on WhatsApp: the card makaug.com
 * already draws for every listing (its photo, the price, where, and whether it
 * is verified). A listing with no photo gets the card for its kind.
 */
function shareCardImageUrl(row = {}, homeUrl = DEFAULT_HOME_URL) {
  const id = cleanText(row.id);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return '';
  const updated = Date.parse(row.updated_at || '');
  const version = Number.isFinite(updated) ? Math.floor(updated / 1000).toString(36) : '3';
  return `${safeHomeUrl(homeUrl).replace(/\/+$/, '')}/og/property/${encodeURIComponent(id)}.jpg?v=${version}`;
}

/** "USh 900K/month" → "USh 900K a month". */
function whatsappPriceWords(row = {}) {
  return formatWhatsappPropertyPrice(row)
    .replace(/\/(?:mo|month)\b/i, ' a month')
    .replace(/\/night\b/i, ' a night')
    .replace(/\/(?:sem|semester)\b/i, ' a semester')
    .replace(/\/(?:yr|year)\b/i, ' a year')
    .replace(/\/(?:wk|week)\b/i, ' a week')
    .replace(/\/acre\b/i, ' an acre')
    .replace(/\/(decimal|plot|hectare)\b/i, ' a $1');
}

/** "2-bed house for rent in Kira" → "2-bed house, Kira". Anything else as it is. */
function shortListingLabel(row = {}) {
  const title = cleanWhatsappPropertyTitle(row);
  const match = title.match(/^(.{3,60}?)\s+(?:(?:for|to)\s+(?:rent|sale|let|lease)\s+)?(?:in|at)\s+([^,]{2,40})$/i);
  const label = match ? `${match[1]}, ${match[2]}` : title;
  return label.length > 56 ? `${label.slice(0, 55).trim()}…` : label;
}

/**
 * A result's label: what it is and where. "Property for rent in Bunga" says
 * nothing about what it is, so the listing's own type and bedrooms say it
 * (a renter asking for a single room cannot tell a room from a villa).
 */
function resultLabel(row = {}) {
  const title = cleanWhatsappPropertyTitle(row);
  const label = shortListingLabel(row);
  const homeLine = whatsappHomeTypeLine(row, title);
  if (!homeLine) return label;
  const what = homeLine
    .replace(/^(\d+) bedrooms? · (.+)$/, '$1-bed $2')
    .replace(/^(\d+) bedrooms?$/, (_all, n) => `${n} bedroom${Number(n) === 1 ? '' : 's'}`);
  const generic = label.match(/^(?:Property|Properties|Home|Listing)(, .+)?$/i);
  if (generic) return `${what.charAt(0).toUpperCase()}${what.slice(1)}${generic[1] || ''}`;
  // "4-bed property, Ntinda · house" (19 Dec 2026) is a 4-bed house in Ntinda.
  const bedsGeneric = label.match(/^(\d+-bed) (?:property|home|listing)(, .+)?$/i);
  if (bedsGeneric && /^\d+-bed [a-z]/i.test(what)) return `${what}${bedsGeneric[2] || ''}`;
  if (bedsGeneric && /^[a-z][a-z -]{2,30}$/i.test(what)) return `${bedsGeneric[1]} ${what.toLowerCase()}${bedsGeneric[2] || ''}`;
  return `${label} · ${what}`;
}

function searchNoun(searchType = '', count = 2) {
  const nouns = {
    sale: 'properties for sale',
    rent: 'homes to rent',
    student: 'student rooms',
    commercial: 'commercial spaces',
    land: 'plots and land',
    any: 'properties'
  };
  // "1 homes to rent in Kyanja" (1 Dec 2026): one is one.
  const one = {
    sale: 'property for sale',
    rent: 'home to rent',
    student: 'student room',
    commercial: 'commercial space',
    land: 'plot',
    any: 'property'
  };
  const key = cleanText(searchType).toLowerCase();
  return Number(count) === 1 ? (one[key] || one.any) : (nouns[key] || nouns.any);
}

/** The last words of a list of results: what a link gives. Also how a reply is known to be one. */
const RESULTS_FOOTER = 'Tap a link for the photos, the map and who to contact.';

/**
 * Whose listing it is: 0 a makaug agent's, 1 listed with us by its owner, 2
 * found online. The search ranks by the same three (utils/searchRankingSql)
 * and hands the answer over as source_tier; a row from anywhere else is read
 * from what it carries.
 */
function listingSourceTier(row = {}) {
  const stored = row && row.source_tier;
  if (stored !== null && stored !== undefined && stored !== '' && [0, 1, 2].includes(Number(stored))) return Number(stored);
  let foundOnline = false;
  try {
    foundOnline = require('./whatsappListingEnquiryService').listingSourceFacts(row).foundOnline === true;
  } catch (_error) {
    foundOnline = false;
  }
  if (foundOnline) return 2;
  return cleanText(row && row.agent_id) ? 0 : 1;
}

/**
 * Where each listing came from, always as its own heading, our agents' first
 * (Arthur, 19 Dec 2026: "agent properties first, where we clearly show these
 * are from our agents ... and these are from found online, which means we
 * have no ownership"). Every list is in these sections and in this order;
 * nothing found online is ever listed above an agent's listing.
 */
const SOURCE_SECTIONS = Object.freeze([
  { tier: 0, title: '👔 *From makaug agents* · approved by makaug, every listing checked by our team' },
  { tier: 1, title: '🏠 *Listed with makaug* · checked by our team' },
  { tier: 2, title: '🌐 *Found online* · found across the web by our search, not posted or checked by us' }
]);
// Inside a section, after what they asked for: the ones that are only close to it.
const CLOSE_MATCHES_TITLE = '➕ _Close to what you asked for:_';

/** The agent's name as a person would say it, or '' when the row carries none. */
function listingAgentName(row = {}) {
  if (listingSourceTier(row) !== 0) return '';
  const name = cleanText(row.agent_name).replace(/\+?\d[\d\s()./-]{6,}\d/g, '').replace(/\s+/g, ' ').trim();
  return name.length >= 2 && name.length <= 60 ? name : '';
}

/**
 * The heading a listing goes under. "From makaug agents" is said of an agent
 * we can name: approved, and with us now. A listing whose agent is still
 * waiting to be approved is listed with us, and goes under that.
 */
function listSectionTier(row = {}) {
  const tier = listingSourceTier(row);
  return tier === 0 && !listingAgentName(row) ? 1 : tier;
}

/**
 * The rows in the order a list shows them, which is the order their numbers
 * go by.
 *
 * Which ten make the list: what they asked for first, ours first among it;
 * then what is only close to it, the nearest first (one bedroom more, nearby,
 * another kind or a little over the budget before two or more bedrooms more:
 * "size before agents", 2 Dec 2026), and ours first at each of those.
 *
 * How they are shown: our agents' first, then listed with us, then found
 * online (Arthur, 19 Dec 2026: "agent properties first"), and in each of
 * those what they asked for before what is close to it.
 */
function closeMatchRank(row = {}) {
  return row && row.close_match === 'much_bigger' ? 2 : 1;
}

function orderRowsForList(rows = [], limit = WHATSAPP_PROPERTY_SEARCH_PREVIEW_LIMIT) {
  const safeRows = (Array.isArray(rows) ? rows : []).filter(Boolean);
  const byTier = (list) => [0, 1, 2].flatMap((tier) => list.filter((row) => listSectionTier(row) === tier));
  const exact = safeRows.filter((row) => !row.close_match);
  const close = safeRows.filter((row) => row.close_match);
  const nearestFirst = [1, 2].flatMap((rank) => byTier(close.filter((row) => closeMatchRank(row) === rank)));
  const kept = [...byTier(exact), ...nearestFirst].slice(0, Math.max(1, Number(limit) || WHATSAPP_PROPERTY_SEARCH_PREVIEW_LIMIT));
  return [0, 1, 2].flatMap((tier) => [
    ...kept.filter((row) => listSectionTier(row) === tier && !row.close_match),
    ...kept.filter((row) => listSectionTier(row) === tier && row.close_match)
  ]);
}

/**
 * The terms, under any list with something found online on it (the found
 * online terms of 8 Dec 2026: we only find them, we don't own or check them,
 * see the place before paying).
 */
function foundOnlineTermsLine(homeUrl = DEFAULT_HOME_URL) {
  return `⚠️ *Found online* means posted elsewhere, not on makaug: we haven't checked it and we aren't responsible for it. Please call first and see the place before you pay anything. Terms: ${homeHost(homeUrl)}/terms`;
}

/**
 * "to rent" or "for sale", for a list that has both on it. A search that does
 * not say which ("a house in Masaka") is shown what is live there, to rent and
 * to buy together (the owner, 1 Dec 2026), and each line says which it is.
 */
function listingKindWords(row = {}) {
  const type = normalizedListingType(row);
  if (type === 'rent' || type === 'student') return 'to rent';
  if (type === 'sale' || type === 'land') return 'for sale';
  const tenure = cleanText(row.transaction_type).toLowerCase();
  if (tenure === 'rent' || tenure === 'sale') return tenure === 'rent' ? 'to rent' : 'for sale';
  const period = cleanText(row.price_period).toLowerCase();
  if (/^(?:month|mo|monthly|week|wk|year|yr|night|semester|sem)$/.test(period)) return 'to rent';
  return period === 'once' ? 'for sale' : '';
}

/** "1.2 km (0.7 mi) from Kyanja" → "1.2 km from Kyanja": one measure is enough on a list. */
function shortDistance(label = '') {
  return cleanText(label).replace(/\s*\([^)]*\bmi\)/i, '');
}

/**
 * One property on a list, in three short lines a phone does not have to wrap:
 * its number with what and where; the price (and how far, when it is not in
 * the place asked for); whose it is, and its link.
 */
function resultLines(row = {}, number = 1, { homeUrl = DEFAULT_HOME_URL, sayKind = false } = {}) {
  const distance = shortDistance(row.distance_label);
  const kind = sayKind ? listingKindWords(row) : '';
  const agent = listingAgentName(row);
  // Where it came from is the heading it is under.
  const whose = [
    agent ? `👔 ${agent}` : '',
    shortPropertyUrl(row, homeUrl)
  ].filter(Boolean).join(' · ');
  return [
    `*${number}.* ${resultLabel(row)}`,
    `    *${whatsappPriceWords(row)}*${kind ? ` · ${kind}` : ''}${distance ? ` · ${distance}` : ''}`,
    `    ${whose}`
  ];
}

/**
 * Results as one list somebody can read down and tap: up to ten, each with
 * its own link, under the heading that says where it came from. Nothing to
 * type to see one, and no "MORE". `total` is how many there are in all, for
 * "See all 23".
 */
function buildWhatsappResultsList(rows = [], {
  homeUrl = DEFAULT_HOME_URL,
  header = '',
  startAt = 1,
  browseUrl = '',
  total = 0,
  sayKind = null
} = {}) {
  const safeRows = (Array.isArray(rows) ? rows : []).filter(Boolean);
  const lines = [];
  if (header) lines.push(header);
  let number = startAt;
  // To rent and for sale on one list, or a search that did not say which: each line says which.
  if (sayKind === null) sayKind = new Set(safeRows.map((row) => listingKindWords(row)).filter(Boolean)).size > 1;
  const exact = safeRows.filter((row) => !row.close_match);
  // Every listing under the heading of where it came from, our agents' first;
  // in each, what they asked for, then what is close to it.
  for (const section of SOURCE_SECTIONS) {
    const mine = safeRows.filter((row) => listSectionTier(row) === section.tier);
    if (!mine.length) continue;
    lines.push('', section.title);
    const asked = mine.filter((row) => !row.close_match);
    const near = mine.filter((row) => row.close_match);
    for (const row of [...asked, ...near]) {
      if (row === near[0]) lines.push(CLOSE_MATCHES_TITLE);
      lines.push(...resultLines(row, number, { homeUrl, sayKind }));
      number += 1;
    }
  }
  if (safeRows.length) lines.push('', RESULTS_FOOTER);
  const all = cleanText(browseUrl).replace(/^https?:\/\//i, '');
  if (all && total > exact.length) lines.push(`See all ${total}: ${all}`);
  if (safeRows.some((row) => listSectionTier(row) === 2)) lines.push('', foundOnlineTermsLine(homeUrl));
  return lines.join('\n').trim();
}

/**
 * What CONTACT will give for this property, said truthfully. 25 Nov 2026: two
 * rooms found on TikTok, with no number on either post, each said "Reply
 * CONTACT for the owner's number"; CONTACT gave the poster's page and "There
 * is no phone number on the post". A listing found online gets who posted it
 * (and their number when the post had one); one listed with us, its owner's.
 */
function contactPromise(row = {}) {
  let facts = {};
  try {
    facts = require('./whatsappListingEnquiryService').listingSourceFacts(row) || {};
  } catch (_error) {
    facts = {};
  }
  if (!facts.foundOnline) return listingAgentName(row) ? "for the agent's number" : "for the owner's number";
  return facts.phone ? 'for their number' : 'to see who posted it';
}

/**
 * One property, when somebody has picked it from a list (or it was the only
 * match): what it is, the price, where, the short link, and the word that gets
 * them the person holding it. `others` are the other numbers they can pick.
 */
function buildWhatsappPropertyPickCard(row = {}, { homeUrl = DEFAULT_HOME_URL } = {}) {
  // "Masaka, Masaka" (1 Dec 2026): a town that is its district is said once.
  const place = [cleanText(row.area), cleanText(row.district)].filter(Boolean);
  const location = (place.length === 2 && place[0].toLowerCase() === place[1].toLowerCase() ? place.slice(0, 1) : place).join(', ') || ACTIVE_TENANT.countryName;
  const title = cleanWhatsappPropertyTitle(row);
  const homeLine = whatsappHomeTypeLine(row, title);
  const lines = [
    `🏡 *${title}*`,
    `💰 ${whatsappPriceWords(row)}`,
    `📍 ${location}`
  ];
  if (homeLine) lines.push(`🛏️ ${homeLine.charAt(0).toUpperCase()}${homeLine.slice(1)}`);
  if (cleanText(row.distance_label)) lines.push(`📏 ${cleanText(row.distance_label)}`);
  if (cleanText(row.nearest_place_label)) lines.push(`📍 ${cleanText(row.nearest_place_label)}`);
  // Whose it is, as the list says it (1 Dec 2026).
  const agent = listingAgentName(row);
  if (agent) lines.push(`👔 makaug agent: ${agent}`);
  else if (listingSourceTier(row) === 2) lines.push('🌐 Found online by our search · not posted or checked by us');
  lines.push(`🔗 ${shortPropertyUrl(row, homeUrl)} · photos and map`);
  lines.push('');
  lines.push(`Reply *CONTACT* ${contactPromise(row)}.`);
  // One found online, alone or picked from a list, carries the terms too (19 Dec 2026).
  if (!agent && listingSourceTier(row) === 2) lines.push('', foundOnlineTermsLine(homeUrl));
  return lines.join('\n');
}

function buildWhatsappPropertySearchReply(rows = [], {
  homeUrl = DEFAULT_HOME_URL,
  location = '',
  searchType = 'any',
  searchResultsUrl = ''
} = {}) {
  const safeRows = Array.isArray(rows) ? rows.filter(Boolean) : [];
  const browseUrl = publicMediaUrl(searchResultsUrl) || safeHomeUrl(homeUrl).replace(/\/+$/, '');
  if (!safeRows.length) {
    return `No approved properties are available right now.\n🔎 View all properties: ${browseUrl}`;
  }
  if (safeRows.length === 1) {
    return buildWhatsappPropertyPickCard(safeRows[0], { homeUrl });
  }

  const visibleRows = orderRowsForList(safeRows);
  // How many there are of what they asked for: the close ones are not counted in.
  const asked = safeRows.filter((row) => !row.close_match);
  const totalMatches = totalWhatsappSearchMatches(asked.length ? asked : safeRows);
  // "2 properties in Ntinda" over a list of ten (19 Dec 2026): the heading
  // says how many more are only close to what they asked.
  const closeShown = visibleRows.filter((row) => row.close_match).length;
  // With nothing of what they asked on it, the heading counts what is there, as before.
  const andClose = closeShown && asked.length ? ` and ${closeShown} close to what you asked` : '';
  // "2 homes to rent in Any area" (25 Nov 2026): no place said is no place named.
  const cleanLocation = /^(?:any|any ?where|any area)$/i.test(cleanText(location)) ? '' : cleanText(location);
  const proximityHeader = cleanText(safeRows[0]?.proximity_header);
  // "3 homes to rent in Kira", or "3 homes to rent within 2 km of Ntinda".
  const header = proximityHeader
    ? `🔎 *${totalMatches} ${searchNoun(searchType, totalMatches)} ${proximityHeader}*${andClose}`
    : `🔎 *${totalMatches} ${searchNoun(searchType, totalMatches)}${cleanLocation ? ` in ${cleanLocation}` : ''}*${andClose}`;
  return buildWhatsappResultsList(visibleRows, {
    homeUrl,
    header,
    startAt: 1,
    browseUrl,
    total: totalMatches,
    // "A house in Masaka", to rent or to buy not said: every line says which it is.
    sayKind: /^(?:any|all|)$/.test(cleanText(searchType).toLowerCase()) ? true : null
  });
}

module.exports = {
  buildWhatsappPropertyCard,
  buildWhatsappPropertySearchReply,
  buildWhatsappResultsList,
  orderRowsForList,
  listingSourceTier,
  listSectionTier,
  listingAgentName,
  listingKindWords,
  RESULTS_FOOTER,
  CLOSE_MATCHES_TITLE,
  SOURCE_SECTIONS,
  foundOnlineTermsLine,
  buildWhatsappPropertyPickCard,
  shortPropertyCode,
  shortPropertyUrl,
  shortCodesFromWhatsappReply,
  shareCardImageUrl,
  whatsappPriceWords,
  shortListingLabel,
  resultLabel,
  searchNoun,
  cleanWhatsappPropertyTitle,
  formatWhatsappPropertyPrice,
  meaningfulWhatsappPeriod,
  propertyIdFromWhatsappReply,
  propertyIdsFromWhatsappReply,
  publicMediaUrl,
  servablePropertyImageUrl,
  totalWhatsappSearchMatches,
  whatsappHomeTypeLine,
  WHATSAPP_PROPERTY_SEARCH_PREVIEW_LIMIT,
  whatsappListingTypeLabel,
  whatsappPropertyImageUrl
};
