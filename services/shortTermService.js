'use strict';

const crypto = require('crypto');

const logger = require('../config/logger');
const shortStayDisplay = require('./shortStayDisplay');
const { parseShortTermSearchText } = require('./shortTermQuery');
const { shortTermEnabled } = require('../utils/shortTermFeatureFlags');
const {
  findVerifiedAgentIdentityOnFile,
  persistHostIdentity,
  validateHostIdentity
} = require('./shortTermIdentityService');

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const { publicSafeStayImages, withFoundOnlinePublicCover } = require('../utils/staffSourceMedia');

const SHORT_TERM_MARKER = 'short-term-discovery-v1';

// Arthur's rule, decided 20 Oct 2026 and confirmed 23 Oct 2026.
// Ordinary (non-agent) listers pay UGX 20,000 a month from approval, with no
// free days. An approved agent's short stays are included in the agent plan
// (UGX 50,000 a month — that agent price is not set here). One listing fee,
// no commission on any stay. Commission would put makaug inside the
// transaction, which breaks the intermediary position this section is built on.
const LISTING_FEE_UGX = 20000;
const LISTING_TERM_MONTHS = 1;
const LISTING_FREE_DAYS = 0;
const SHORT_STAY_FEE_NOTE = 'Short stay listing fee, UGX 20,000 for one month. No free days. No commission on any stay.';

const MAX_SEARCH_LIMIT = 48;
const DEFAULT_SEARCH_LIMIT = 24;

const PUBLIC_STATUSES = ['approved'];

// How a listing reached makaug. 'staff_assisted' matters to the review
// pipeline: when a colleague typed the listing in, the first gate was not an
// independent pair of eyes, so the King should know before approving.
const LISTED_VIA = ['website', 'staff_assisted', 'whatsapp', 'import', 'partner'];

// Uganda-specific amenities matter more than the global Airbnb list here:
// backup power, a water tank and a borehole are the questions guests actually
// ask in Kampala.
const AMENITY_CATALOGUE = Object.freeze([
  { slug: 'wifi', label: 'Wi-Fi', group: 'essentials' },
  { slug: 'backup_power', label: 'Backup power / generator', group: 'essentials' },
  { slug: 'solar', label: 'Solar power', group: 'essentials' },
  { slug: 'water_tank', label: 'Water tank', group: 'essentials' },
  { slug: 'borehole', label: 'Borehole', group: 'essentials' },
  { slug: 'hot_water', label: 'Hot water', group: 'essentials' },
  { slug: 'air_conditioning', label: 'Air conditioning', group: 'comfort' },
  { slug: 'fan', label: 'Ceiling or standing fan', group: 'comfort' },
  { slug: 'mosquito_nets', label: 'Mosquito nets', group: 'comfort' },
  { slug: 'kitchen', label: 'Kitchen', group: 'comfort' },
  { slug: 'washing_machine', label: 'Washing machine', group: 'comfort' },
  { slug: 'tv', label: 'TV', group: 'comfort' },
  { slug: 'dstv', label: 'DStv', group: 'comfort' },
  { slug: 'workspace', label: 'Desk / workspace', group: 'comfort' },
  { slug: 'balcony', label: 'Balcony or terrace', group: 'comfort' },
  { slug: 'garden', label: 'Garden', group: 'comfort' },
  { slug: 'pool', label: 'Swimming pool', group: 'extras' },
  { slug: 'gym', label: 'Gym', group: 'extras' },
  { slug: 'bbq', label: 'BBQ / grill', group: 'extras' },
  { slug: 'lift', label: 'Lift', group: 'access' },
  { slug: 'step_free_access', label: 'Step-free access', group: 'access' },
  { slug: 'secure_parking', label: 'Secure parking', group: 'safety' },
  { slug: 'gated_security', label: 'Gated compound with security', group: 'safety' },
  { slug: 'cctv', label: 'CCTV', group: 'safety' },
  { slug: 'fire_extinguisher', label: 'Fire extinguisher', group: 'safety' },
  { slug: 'first_aid', label: 'First aid kit', group: 'safety' },
  { slug: 'self_check_in', label: 'Self check-in', group: 'service' },
  { slug: 'housekeeping', label: 'Housekeeping', group: 'service' },
  { slug: 'breakfast', label: 'Breakfast included', group: 'service' },
  { slug: 'airport_pickup', label: 'Airport pickup available', group: 'service' },
  { slug: 'pets_allowed', label: 'Pets allowed', group: 'rules' },
  { slug: 'smoking_allowed', label: 'Smoking allowed', group: 'rules' },
  { slug: 'events_allowed', label: 'Events allowed', group: 'rules' }
]);

const AMENITY_SLUGS = new Set(AMENITY_CATALOGUE.map((item) => item.slug));

const PLACE_TYPES = Object.freeze({
  entire_place: 'Entire place',
  private_room: 'Private room',
  shared_room: 'Shared room'
});

const CANCELLATION_POLICIES = Object.freeze({
  flexible: 'Flexible - full refund up to 24 hours before check-in',
  moderate: 'Moderate - full refund up to 5 days before check-in',
  strict: 'Strict - 50% refund up to 7 days before check-in',
  no_refund: 'No refund once the stay is agreed'
});

const PAYMENT_METHODS = Object.freeze({
  mtn_mobile_money: 'MTN Mobile Money',
  airtel_money: 'Airtel Money',
  bank_transfer: 'Bank transfer',
  cash: 'Cash',
  card: 'Card',
  other: 'Other'
});

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function toInt(value, fallback = 0) {
  const parsed = Number.parseInt(String(value ?? '').trim(), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toBigIntSafe(value, fallback = 0) {
  const parsed = Number.parseInt(String(value ?? '').replace(/[^0-9-]/g, ''), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function cleanText(value, maxLength = 2000) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function cleanMultiline(value, maxLength = 8000) {
  return String(value ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLength);
}

function slugify(value) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 70);
}

// Amenity slugs are keys, not URL segments. slugify() would turn
// backup_power into backup-power and the value would then fail the catalogue
// check and be dropped without a word. Keys get their own normaliser.
function normaliseAmenitySlug(value) {
  return String(value ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40);
}

// A referral code identifies whoever brought a host in. Kept to a plain,
// short, lowercase token so it survives being typed into WhatsApp, read off a
// business card, or shouted across a room.
function normaliseReferralCode(value) {
  return String(value ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_]|[-_]$/g, '')
    .slice(0, 40);
}

function hashContact(value) {
  const normalised = String(value ?? '').replace(/\s+/g, '').toLowerCase();
  if (!normalised) return null;
  return crypto.createHash('sha256').update(normalised).digest('hex');
}

// Uganda numbers arrive as 0780..., +256780..., 256780... Normalise to E.164
// so a host who typed it three different ways still gets one working link.
function normalisePhone(value) {
  const raw = String(value ?? '').replace(/[^\d+]/g, '');
  if (!raw) return '';
  let digits = raw.replace(/\+/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = `256${digits.slice(1)}`;
  if (digits.length === 9) digits = `256${digits}`;
  return `+${digits}`;
}

function isValidUgandaPhone(value) {
  return /^\+256\d{9}$/.test(normalisePhone(value));
}

function isValidEmail(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return true; // email is optional throughout
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw) && raw.length <= 200;
}

function parseDate(value) {
  const raw = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const date = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  if (date.toISOString().slice(0, 10) !== raw) return null;
  return raw;
}

function dateToUtc(value) {
  return new Date(`${value}T00:00:00Z`);
}

function nightsBetween(checkIn, checkOut) {
  if (!checkIn || !checkOut) return 0;
  const ms = dateToUtc(checkOut).getTime() - dateToUtc(checkIn).getTime();
  if (ms <= 0) return 0;
  return Math.round(ms / 86400000);
}

// Walks the nights of a stay. Check-out is exclusive: a guest arriving on the
// 4th and leaving on the 6th pays for the 4th and the 5th, two nights. Getting
// this wrong by one is the classic calendar bug, so it lives in one function.
function eachNight(checkIn, checkOut) {
  const nights = [];
  const total = nightsBetween(checkIn, checkOut);
  if (!total) return nights;
  const cursor = dateToUtc(checkIn);
  for (let i = 0; i < total; i += 1) {
    nights.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return nights;
}

function formatUgx(amount) {
  const value = Number(amount || 0);
  if (!Number.isFinite(value)) return 'UGX 0';
  return `UGX ${Math.round(value).toLocaleString('en-UG')}`;
}

function phoneTail(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : '';
}

// Approved agents include short stays in the agent plan. host_type is what the
// lister typed, so it is not proof. Match the host phone to an approved,
// non-removed agent the same way team billing matches an agent.
async function findApprovedAgentForHost(client, hostPhone, hostWhatsapp) {
  const tails = [...new Set([phoneTail(hostPhone), phoneTail(hostWhatsapp)].filter((tail) => tail.length === 9))];
  if (!tails.length) return null;
  const result = await client.query(
    `SELECT id, full_name
       FROM agents
      WHERE removed_at IS NULL
        AND status = 'approved'
        AND (
          RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g'), 9) = ANY($1::text[])
          OR RIGHT(REGEXP_REPLACE(COALESCE(whatsapp, ''), '[^0-9]', '', 'g'), 9) = ANY($1::text[])
        )
      ORDER BY created_at DESC
      LIMIT 1`,
    [tails]
  );
  return result.rows[0] || null;
}

// ---------------------------------------------------------------------------
// Pricing
// ---------------------------------------------------------------------------

function nightlyRateFor(night, baseNightly, overrides = []) {
  for (const override of overrides) {
    if (night >= override.starts_on && night <= override.ends_on) {
      return Number(override.nightly_ugx);
    }
  }
  return Number(baseNightly);
}

/**
 * Works out what a stay costs. Returns null when the dates are missing or
 * nonsensical, so callers can fall back to showing the nightly rate alone.
 *
 * Every figure returned here is the HOST'S price. makaug adds nothing and
 * takes nothing from it.
 */
function quoteStay(listing, { checkIn, checkOut, guests } = {}) {
  const from = parseDate(checkIn);
  const to = parseDate(checkOut);
  if (!from || !to) return null;

  const nights = nightsBetween(from, to);
  if (nights <= 0) return null;

  const overrides = Array.isArray(listing.rate_overrides) ? listing.rate_overrides : [];
  // Public listing objects expose nightly_ugx. base_nightly_ugx is the column
  // name and is not always still on the object by the time a quote is built.
  const base = Number(listing.base_nightly_ugx || listing.nightly_ugx || 0);

  const breakdown = eachNight(from, to).map((night) => ({
    night,
    nightly_ugx: nightlyRateFor(night, base, overrides)
  }));

  const nightsSubtotal = breakdown.reduce((sum, row) => sum + row.nightly_ugx, 0);

  let discountPct = 0;
  let discountLabel = null;
  if (nights >= 28 && Number(listing.monthly_discount_pct || 0) > 0) {
    discountPct = Number(listing.monthly_discount_pct);
    discountLabel = 'Monthly stay discount';
  } else if (nights >= 7 && Number(listing.weekly_discount_pct || 0) > 0) {
    discountPct = Number(listing.weekly_discount_pct);
    discountLabel = 'Weekly stay discount';
  }

  const discountAmount = Math.round((nightsSubtotal * discountPct) / 100);
  const cleaning = Number(listing.cleaning_fee_ugx || 0);
  const total = Math.max(0, nightsSubtotal - discountAmount + cleaning);

  const partySize = toInt(guests, 0);
  const overCapacity = partySize > 0 && partySize > Number(listing.max_guests || 0);

  return {
    check_in: from,
    check_out: to,
    nights,
    guests: partySize || null,
    over_capacity: overCapacity,
    meets_min_nights: nights >= Number(listing.min_nights || 1),
    min_nights: Number(listing.min_nights || 1),
    currency: 'UGX',
    nights_subtotal_ugx: nightsSubtotal,
    average_nightly_ugx: Math.round(nightsSubtotal / nights),
    discount_pct: discountPct,
    discount_label: discountLabel,
    discount_ugx: discountAmount,
    cleaning_fee_ugx: cleaning,
    security_deposit_ugx: Number(listing.security_deposit_ugx || 0),
    total_ugx: total,
    total_display: formatUgx(total),
    per_night_display: formatUgx(Math.round(nightsSubtotal / nights)),
    breakdown,
    // Said plainly because guests will read this figure as a booking price if
    // we let them. It is not one.
    disclaimer: 'This is the host\'s published rate, worked out from the dates you entered. It is an estimate, not a booking and not a quote from makaug. Agree the final price directly with the host.'
  };
}

/**
 * True when every night of the stay sits inside a published available window
 * and outside every blocked window. A listing with no availability rows at all
 * is treated as "ask the host" rather than "available", because we will not
 * imply a free calendar the host never published.
 */
function isStayAvailable(availability = [], checkIn, checkOut) {
  const nights = eachNight(parseDate(checkIn), parseDate(checkOut));
  if (!nights.length) return { available: null, reason: 'no_dates' };
  if (!availability.length) return { available: null, reason: 'no_calendar_published' };

  const open = availability.filter((row) => row.is_available !== false);
  const blocked = availability.filter((row) => row.is_available === false);

  for (const night of nights) {
    const isOpen = open.some((row) => night >= row.starts_on && night <= row.ends_on);
    if (!isOpen) return { available: false, reason: 'outside_published_dates', night };
    const isBlocked = blocked.some((row) => night >= row.starts_on && night <= row.ends_on);
    if (isBlocked) return { available: false, reason: 'blocked', night };
  }
  return { available: true, reason: 'open' };
}

// ---------------------------------------------------------------------------
// Row shaping
// ---------------------------------------------------------------------------

// ~500m. 1° of latitude is about 111km, so 0.0045° is about half a kilometre.
// Snapping to this grid (the cell centre) is stable for a given pin, so the
// map does not jump between requests, and it is coarse enough that the exact
// door is not recoverable from the public JSON.
const COARSE_STEP_DEG = 0.0045;

// Centre of the area, from the median pin of live makaug listings there
// (10 Nov 2026). Used when a short stay has no pin of its own, so it lands in
// its area instead of at 0,0 in the sea.
const AREA_CENTRES = Object.freeze({
  bunga: [0.2728, 32.6227],
  kisaasi: [0.364, 32.589],
  kira: [0.3978, 32.6414],
  kiwatule: [0.372, 32.625],
  kyanja: [0.384, 32.596],
  munyonyo: [0.236, 32.623],
  mutungo: [0.3159, 32.6426],
  muyenga: [0.2969, 32.615],
  najjera: [0.396, 32.615],
  zana: [0.2567, 32.5585]
});

function hasRealPin(lat, lng) {
  if (lat == null || lng == null || lat === '' || lng === '') return false;
  const a = Number(lat);
  const b = Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  if (a === 0 && b === 0) return false;
  // Uganda's bounding box, with a little slack.
  return a >= -1.6 && a <= 4.4 && b >= 29.4 && b <= 35.1;
}

function stayPin(row = {}) {
  if (hasRealPin(row.latitude, row.longitude)) {
    return [coarseCoordinate(row.latitude), coarseCoordinate(row.longitude)];
  }
  const centre = AREA_CENTRES[String(row.area || '').trim().toLowerCase()];
  return centre ? [coarseCoordinate(centre[0]), coarseCoordinate(centre[1])] : [null, null];
}

function coarseCoordinate(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const snapped = Math.round(n / COARSE_STEP_DEG) * COARSE_STEP_DEG;
  return Math.round(snapped * 10000) / 10000;
}

function checklistObject(raw) {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_error) {
      return {};
    }
  }
  return typeof raw === 'object' ? raw : {};
}

function checklistFlag(raw, key) {
  const value = checklistObject(raw)[key];
  return value === true || value === 'true' || value === 'pass';
}

/**
 * Public "verified" is a staff check, not the host's own tick box.
 * right_to_let_declared and king_facts_confirmed are not enough: the first
 * is self-declared, and the second is true of every live listing.
 */
function staffVerifiedStay(row = {}) {
  const checklist = row.moderation_checklist;
  return checklistFlag(checklist, 'identity_checked')
    || checklistFlag(checklist, 'contact_details_verified');
}

/**
 * Phone and WhatsApp only. Email is never part of a public or enquiry payload.
 */
function publicHostContact(row = {}) {
  const phone = normalisePhone(row.host_phone);
  const whatsapp = normalisePhone(row.host_whatsapp || row.host_phone);
  return {
    phone: phone || null,
    phone_display: phone ? phone.replace(/^\+256/, '0') : null,
    tel_href: phone ? `tel:${phone}` : null,
    whatsapp_href: whatsapp ? `https://wa.me/${whatsapp.replace(/^\+/, '')}` : null
  };
}

function extraObject(row = {}) {
  return checklistObject(row.extra_fields);
}

// Imported and do-not-message stays must not expose a lister number.
function stayBlocksDirectContact(row = {}) {
  const source = String(row.source || '').toLowerCase();
  if (source === 'imported') return true;
  const extra = extraObject(row);
  const flag = row.do_not_message ?? extra.do_not_message;
  return flag === true || flag === 'true' || flag === 1 || flag === '1';
}

// Public "ID still pending" / "ID checked". Found-online stays never show it.
// An approved agent with an ID on file is not pending. Staff ticking ID seen
// clears the pending badge; we then optionally show "ID checked".
function publicHostIdStatus(row = {}) {
  const extra = extraObject(row);
  if (stayBlocksDirectContact(row) || extra.found_online_label || extra.found_online === true) {
    return { id_pending: false, id_checked: false };
  }
  if (checklistFlag(row.moderation_checklist, 'identity_checked')) {
    return { id_pending: false, id_checked: true };
  }
  const identity = extra.identity && typeof extra.identity === 'object' ? extra.identity : {};
  if (identity.source === 'agent_on_file') {
    return { id_pending: false, id_checked: false };
  }
  return { id_pending: true, id_checked: false };
}

function publicSourceUrl(row = {}) {
  const extra = extraObject(row);
  const candidates = [extra.source_url, extra.source_post_url, extra.youtube_url, extra.tiktok_url, row.source_url];
  for (const value of candidates) {
    const raw = String(value || '').trim();
    if (!/^https:\/\//i.test(raw)) continue;
    if (/^https:\/\/media\.makaug\.com\//i.test(raw)) continue;
    return raw.slice(0, 500);
  }
  return null;
}

// Digits and a tel link only. No display string is added for the page to print.
function publicDirectContact(row = {}) {
  if (stayBlocksDirectContact(row)) return null;
  const contact = publicHostContact(row);
  const digits = String(contact.whatsapp_href || '').replace(/^https:\/\/wa\.me\//, '');
  if (!digits && !contact.tel_href) return null;
  return {
    whatsapp_digits: digits || null,
    tel_href: contact.tel_href || null
  };
}

const STAY_DATE_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatStayDate(value, withYear = true) {
  const iso = parseDate(value);
  if (!iso) return '';
  const [, month, day] = iso.split('-');
  const year = withYear ? ` ${iso.slice(0, 4)}` : '';
  return `${Number(day)} ${STAY_DATE_MONTHS[Number(month) - 1]}${year}`;
}

function buildStayWhatsAppMessage(input = {}) {
  const title = String(input.title || 'your stay').replace(/[\r\n"]/g, ' ').replace(/\s+/g, ' ').trim() || 'your stay';
  const reference = String(input.reference || '').trim();
  const url = String(input.url || '').trim();
  let text = `Hi, I saw your stay "${title}"`;
  if (reference) text += ` (${reference})`;
  text += ' on makaug.com';
  if (url) text += `: ${url}`;
  text += '.';
  const checkIn = input.checkIn || input.check_in;
  const checkOut = input.checkOut || input.check_out;
  const from = formatStayDate(checkIn, false);
  const to = formatStayDate(checkOut, true);
  const nights = from && to ? nightsBetween(parseDate(checkIn), parseDate(checkOut)) : 0;
  const guests = Math.max(0, toInt(input.guests, 0));
  if (from && to && nights > 0) {
    text += ` Is it available from ${from} to ${to} (${nights} night${nights === 1 ? '' : 's'})`;
    if (guests > 0) text += ` for ${guests} guest${guests === 1 ? '' : 's'}`;
    text += '?';
  } else {
    text += ' Is it available?';
  }
  return text;
}

const PARTNER_PRIVATE_KEYS = [
  'price_basis',
  'markup_percent',
  'source_currency',
  'source_total',
  'source_price',
  'fx_rate',
  'fx',
  'host_phone',
  'host_whatsapp',
  'host_email',
  'email',
  'phone',
  'contact',
  'address',
  'street',
  'street_address'
];

/**
 * Partner hotel cards are public search rows. Street (LiteAPI stores it in
 * `area`), exact pins, phone, email and the internal rate maths stay here.
 * The guest-facing UGX price fields are kept.
 */
function sanitizePublicPartnerListing(row = {}) {
  if (!row || typeof row !== 'object') return row;
  const out = { ...row };
  for (const key of PARTNER_PRIVATE_KEYS) delete out[key];
  const source = String(out.source || '').toLowerCase();
  if (source === 'liteapi' || source === 'hotelbeds') out.area = null;
  out.latitude = coarseCoordinate(row.latitude);
  out.longitude = coarseCoordinate(row.longitude);
  return out;
}

function stayAvailabilityLabel(row = {}) {
  try {
    const { availabilityView } = require('./agentBookingService');
    return availabilityView(row);
  } catch (_error) {
    return { label: 'Available', tone: 'fresh' };
  }
}

function stayDisplayTitle(row = {}) {
  const title = shortStayDisplay.cleanStayTitle(row) || row.title || '';
  const agent = row.agent_owned === true || row.agent_owned === 't';
  return agent ? agentStayTitle(title) : title;
}

function normalizeShortTermListing(row = {}, options = {}) {
  if (!row || !row.id) return null;
  const includeContact = options.includeContact === true;
  const media = withFoundOnlinePublicCover(row, publicSafeStayImages(Array.isArray(row.media) ? row.media : []));
  const primary = media.find((item) => item.is_primary) || media[0] || null;

  // What a guest reads. The stored caption stays as source_title.
  const usdNightly = shortStayDisplay.parseUsdNightly(row.title, row.description);
  const hasUgxPrice = Number(row.base_nightly_ugx || 0) > 0 && !(row.extra_fields && row.extra_fields.price_on_application === true);
  const guests = shortStayDisplay.effectiveGuests(row);

  const listing = {
    id: String(row.id),
    reference: row.reference || null,
    slug: row.slug || null,
    url: row.slug ? `/short-term/${row.slug}` : null,
    title: stayDisplayTitle(row),
    source_title: row.title || '',
    description: shortStayDisplay.cleanStayDescription(row.description || ''),
    district: row.district || '',
    area: row.area || '',
    latitude: stayPin(row)[0],
    longitude: stayPin(row)[1],
    place_type: row.place_type || 'entire_place',
    place_type_label: PLACE_TYPES[row.place_type] || PLACE_TYPES.entire_place,
    property_type: row.property_type || null,
    bedrooms: toInt(row.bedrooms, 0),
    beds: toInt(row.beds, 0),
    bathrooms: toInt(row.bathrooms, 0),
    max_guests: guests,
    guests_estimated: guests !== toInt(row.max_guests, 0),
    currency: 'UGX',
    nightly_ugx: hasUgxPrice ? Number(row.base_nightly_ugx) : null,
    nightly_usd: !hasUgxPrice && usdNightly ? usdNightly : null,
    nightly_display: hasUgxPrice
      ? formatUgx(row.base_nightly_ugx)
      : (usdNightly ? `USD ${usdNightly}` : 'POA'),
    price_on_application: !(Number(row.base_nightly_ugx) > 0) || (row.extra_fields && row.extra_fields.price_on_application === true),
    found_online_label: row.extra_fields && row.extra_fields.found_online_label ? row.extra_fields.found_online_label : null,
    cleaning_fee_ugx: Number(row.cleaning_fee_ugx || 0),
    security_deposit_ugx: Number(row.security_deposit_ugx || 0),
    weekly_discount_pct: toInt(row.weekly_discount_pct, 0),
    monthly_discount_pct: toInt(row.monthly_discount_pct, 0),
    min_nights: toInt(row.min_nights, 1),
    max_nights: row.max_nights == null ? null : toInt(row.max_nights, 0),
    check_in_from: row.check_in_from || null,
    check_out_by: row.check_out_by || null,
    house_rules: row.house_rules || null,
    terms_text: row.terms_text || null,
    cancellation_policy: row.cancellation_policy || 'moderate',
    cancellation_policy_label: CANCELLATION_POLICIES[row.cancellation_policy]
      || CANCELLATION_POLICIES.moderate,
    amenities: Array.isArray(row.amenities) ? row.amenities.filter(Boolean) : [],
    images: media.map((item) => ({
      url: item.url,
      caption: item.caption || null,
      is_primary: Boolean(item.is_primary)
    })),
    primary_image: primary ? primary.url : null,
    availability: Array.isArray(row.availability) ? row.availability : [],
    rate_overrides: Array.isArray(row.rate_overrides) ? row.rate_overrides : [],
    host_name: row.host_name || null,
    host_type: row.host_type || 'owner',
    source: row.source || 'direct',
    partner_name: row.partner_name || null,
    external_booking_url: row.external_booking_url || null,
    review_count: toInt(row.review_count, 0),
    review_average: row.review_average == null ? null : Number(Number(row.review_average).toFixed(2)),
    listed_at: row.listed_at || null,
    expires_at: row.expires_at || null,
    // Every private listing carries this. It is what makes the comment and
    // score section under it fair, and what tells a guest who they are dealing
    // with before they pick up the phone.
    is_private_listing: (row.source || 'direct') === 'direct',
    verified: staffVerifiedStay(row),
    source_url: publicSourceUrl(row),
    ...publicStayVideo(row),
    agent_owned: row.agent_owned === true || row.agent_owned === 't',
    found_online: stayBlocksDirectContact(row),
    do_not_message: stayBlocksDirectContact(row),
    ...publicHostIdStatus(row)
  };

  if (options.directContact === true) {
    listing.direct_contact = publicDirectContact(row);
  }

  const availability = stayAvailabilityLabel(row);
  listing.availability_status = availability.status || row.availability_status || 'available';
  listing.last_confirmed_at = row.last_confirmed_at || null;
  listing.availability_label = availability.label || 'Available';
  listing.availability_tone = availability.tone || 'fresh';

  if (includeContact) listing.contact = publicHostContact(row);
  return listing;
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

// THE PUBLICATION GATE.
//
// Four conditions, and all four have to hold before a short stay is visible
// to anybody:
//
//   status               the listing itself is approved
//   moderation_stage     it came through the review pipeline
//   king_facts_confirmed the King signed off the facts
//   listing_fee_status   the flat listing fee is paid or waived
//
// Approval can land before the fee ("approved, awaiting fee"). The listing
// stays off search, the map and its own page until the fee is paid. The King
// confirmation is still required: a stray status update is not enough.
const LIVE_LISTING_SQL = `
  l.status = ANY($LIVE_STATUSES$)
  AND l.moderation_stage = 'approved'
  AND l.king_facts_confirmed = TRUE
  AND l.listing_fee_status IN ('paid', 'waived', 'unpaid', 'pending')
  AND (l.expires_at IS NULL OR l.expires_at > NOW())
`.replace('$LIVE_STATUSES$', `'{${PUBLIC_STATUSES.join(',')}}'::text[]`);

function applyShortTermFreeText(query = {}) {
  const parsed = parseShortTermSearchText(query.q || '');
  const explicitBedrooms = toInt(query.bedrooms, 0);
  const explicitMax = toBigIntSafe(query.max_price, 0);
  const structured = Boolean(parsed.bedrooms || parsed.max_price);
  return {
    ...query,
    q: structured ? parsed.place : (parsed.place || query.q || ''),
    bedrooms: explicitBedrooms || parsed.bedrooms || undefined,
    max_price: explicitMax || parsed.max_price || undefined
  };
}

function buildSearchFilters(query = {}) {
  const normalized = applyShortTermFreeText(query);
  const where = [LIVE_LISTING_SQL];
  const values = [];

  const district = cleanText(normalized.district, 120);
  if (district) {
    values.push(district.toLowerCase());
    where.push(`LOWER(l.district) = $${values.length}`);
  }

  const area = cleanText(normalized.area, 120);
  if (area) {
    values.push(`%${area.toLowerCase()}%`);
    where.push(`LOWER(l.area) LIKE $${values.length}`);
  }

  const q = cleanText(normalized.q, 120);
  if (q) {
    values.push(`%${q.toLowerCase()}%`);
    where.push(`(LOWER(l.title) LIKE $${values.length}
      OR LOWER(l.area) LIKE $${values.length}
      OR LOWER(l.district) LIKE $${values.length}
      OR LOWER(COALESCE(l.description, '')) LIKE $${values.length})`);
  }

  const guests = toInt(normalized.guests, 0);
  if (guests > 0) {
    values.push(guests);
    where.push(`${shortStayDisplay.effectiveGuestsSql('l')} >= $${values.length}`);
  }

  const bedrooms = toInt(normalized.bedrooms, 0);
  if (bedrooms > 0) {
    values.push(bedrooms);
    where.push(`l.bedrooms >= $${values.length}`);
  }

  const minPrice = toBigIntSafe(normalized.min_price, 0);
  if (minPrice > 0) {
    values.push(minPrice);
    where.push(`l.base_nightly_ugx >= $${values.length}`);
  }

  const maxPrice = toBigIntSafe(normalized.max_price, 0);
  if (maxPrice > 0) {
    values.push(maxPrice);
    // A POA stay has no price to compare, so a price cap leaves it out.
    where.push(`l.base_nightly_ugx > 0 AND ${PRICED_SQL} AND l.base_nightly_ugx <= $${values.length}`);
  }

  const placeType = cleanText(normalized.place_type, 30);
  if (PLACE_TYPES[placeType]) {
    values.push(placeType);
    where.push(`l.place_type = $${values.length}`);
  }

  const amenities = String(normalized.amenities || '')
    .split(',')
    .map((slug) => normaliseAmenitySlug(slug))
    .filter((slug) => AMENITY_SLUGS.has(slug))
    .slice(0, 10);
  if (amenities.length) {
    values.push(amenities);
    where.push(`(
      SELECT COUNT(DISTINCT a.amenity_slug)
      FROM st_listing_amenity a
      WHERE a.listing_id = l.id AND a.amenity_slug = ANY($${values.length}::text[])
    ) = ${amenities.length}`);
  }

  const checkIn = parseDate(normalized.check_in);
  const checkOut = parseDate(normalized.check_out);
  try {
    const { publicStaleAvailabilitySql } = require('./agentBookingService');
    const staleAvailability = publicStaleAvailabilitySql('l');
    if (staleAvailability) where.push(staleAvailability);
  } catch (_error) {
    // Search stays available when the booking module cannot load.
  }

  if (checkIn && checkOut && checkOut > checkIn) {
    values.push(checkIn);
    const fromIdx = values.length;
    values.push(checkOut);
    const toIdx = values.length;
    where.push(`NOT EXISTS (
      SELECT 1 FROM st_availability blocked
      WHERE blocked.listing_id = l.id
        AND blocked.is_available = FALSE
        AND blocked.starts_on < $${toIdx}::date
        AND blocked.ends_on >= $${fromIdx}::date
    )`);
  }

  return { where: where.join(' AND '), values, amenities };
}

// A stay with a real UGX price. POA (no price, or flagged POA) is not.

// Whose short stay it is (23 Dec 2026, Arthur: agent properties first).
// st_listing has no agent_id, and host_type is whatever the lister typed, so
// neither says whose stay it is. A stay counts as a MakaUG agent's when the
// listing it was moved from belongs to an approved agent, or when its host
// phone or WhatsApp matches an approved agent (the same match billing uses).
const AGENT_OWNED_SQL = `(
  EXISTS (
    SELECT 1 FROM properties mp JOIN agents ma ON ma.id = mp.agent_id
     WHERE ma.status = 'approved' AND ma.removed_at IS NULL
       AND mp.id::text IN (
         SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(l.extra_fields->'moved_from_property_ids') = 'array' THEN l.extra_fields->'moved_from_property_ids' ELSE '[]'::jsonb END)
         UNION ALL
         SELECT l.extra_fields->>'moved_from_property_id' WHERE l.extra_fields->>'moved_from_property_id' IS NOT NULL
       )
  )
  OR EXISTS (
    SELECT 1 FROM agents pa
     WHERE pa.status = 'approved' AND pa.removed_at IS NULL
       AND (
         (length(regexp_replace(COALESCE(l.host_phone, ''), '[^0-9]', '', 'g')) >= 9 AND (
            RIGHT(regexp_replace(COALESCE(pa.phone, ''), '[^0-9]', '', 'g'), 9) = RIGHT(regexp_replace(l.host_phone, '[^0-9]', '', 'g'), 9)
            OR RIGHT(regexp_replace(COALESCE(pa.whatsapp, ''), '[^0-9]', '', 'g'), 9) = RIGHT(regexp_replace(l.host_phone, '[^0-9]', '', 'g'), 9)))
         OR (length(regexp_replace(COALESCE(l.host_whatsapp, ''), '[^0-9]', '', 'g')) >= 9 AND (
            RIGHT(regexp_replace(COALESCE(pa.phone, ''), '[^0-9]', '', 'g'), 9) = RIGHT(regexp_replace(l.host_whatsapp, '[^0-9]', '', 'g'), 9)
            OR RIGHT(regexp_replace(COALESCE(pa.whatsapp, ''), '[^0-9]', '', 'g'), 9) = RIGHT(regexp_replace(l.host_whatsapp, '[^0-9]', '', 'g'), 9)))
       )
  )
)`;

// The video a guest can play from the card, the same way the other listing
// pages play theirs: the original TikTok, YouTube or X post for a stay found
// online, or the agent's own mp4 on our media host. Only the URL is exposed.
function publicStayVideo(row = {}) {
  const extra = extraObject(row);
  const social = publicSourceUrl(row);
  if (social && /(tiktok\.com|youtube\.com|youtu\.be|(^|\/\/)(www\.)?(x|twitter)\.com)\//i.test(social)) {
    const kind = /tiktok\.com/i.test(social) ? 'tiktok' : (/youtube\.com|youtu\.be/i.test(social) ? 'youtube' : 'x');
    return { video_url: social, video_kind: kind };
  }
  const own = []
    .concat(Array.isArray(extra.video_urls) ? extra.video_urls : [])
    .concat(extra.video_url ? [extra.video_url] : [])
    .concat(extra.stay_cover_source_url ? [extra.stay_cover_source_url] : [])
    .map((value) => String(value || '').trim())
    .find((value) => /^https:\/\/media\.makaug\.com\/\S+\.(mp4|mov|webm|m4v)(\?\S*)?$/i.test(value));
  if (own) return { video_url: own.slice(0, 600), video_kind: 'mp4' };
  return { video_url: null, video_kind: null };
}

// Agent stays moved over from the rental listings kept rental titles such as
// "2-bed property for rent in Kulambiro". A guest on the short-stay page
// should read them as short stays. Display only; the stored title is untouched.
function agentStayTitle(title) {
  const text = String(title || '');
  return text
    .replace(/\bproperty for rent in\b/i, 'short stay in')
    .replace(/\bfor rent in\b/i, 'short stay in')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const PRICED_SQL = `COALESCE(l.extra_fields->>'price_on_application', 'false') <> 'true'`;
// A stay priced only in USD in its text ("USD 120 per night") counts as priced
// for ordering, matching what the card shows.
const USD_NIGHTLY_SQL = `(COALESCE(l.title, '') || ' ' || COALESCE(l.description, '')) ~* '(usd|us\\$|\\$)\\s?[0-9]{2,4}\\s*(per|a|/|each)\\s*(night|nite|day)|[0-9]{2,4}\\s?(usd|dollars?|\\$)\\s*(per|a|/|each)\\s*(night|nite|day)'`;
const POA_LAST_SQL = `(CASE WHEN (COALESCE(l.base_nightly_ugx, 0) > 0 AND ${PRICED_SQL}) OR ${USD_NIGHTLY_SQL} THEN 0 ELSE 1 END) ASC`;
// Price to order by: UGX when set, else the USD figure at a rough 3,700 UGX a
// dollar. Ordering only; nothing shown to visitors is converted.
const USD_TEXT_SQL = `lower(COALESCE(l.title, '') || ' ' || COALESCE(l.description, ''))`;
const SORT_PRICE_SQL = `(CASE WHEN COALESCE(l.base_nightly_ugx, 0) > 0 AND ${PRICED_SQL} THEN l.base_nightly_ugx
  ELSE COALESCE(
    substring(${USD_TEXT_SQL} from '(?:usd|us\\$|\\$)\\s?([0-9]{2,4})\\s*(?:per|a|/|each)\\s*(?:night|nite|day)'),
    substring(${USD_TEXT_SQL} from '([0-9]{2,4})\\s?(?:usd|dollars?|\\$)\\s*(?:per|a|/|each)\\s*(?:night|nite|day)')
  )::bigint * 3700 END)`;

const AGENT_FIRST_SQL = `(CASE WHEN ${AGENT_OWNED_SQL} THEN 0 ELSE 1 END) ASC`;

function orderByFor(sort) {
  switch (String(sort || '').trim()) {
    // POA stays go last in either price order: they have no price to sort by.
    case 'price_asc': return `${AGENT_FIRST_SQL}, ${POA_LAST_SQL}, ${SORT_PRICE_SQL} ASC NULLS LAST, l.created_at DESC`;
    case 'price_desc': return `${AGENT_FIRST_SQL}, ${POA_LAST_SQL}, ${SORT_PRICE_SQL} DESC NULLS LAST, l.created_at DESC`;
    case 'newest': return `${AGENT_FIRST_SQL}, ${POA_LAST_SQL}, l.listed_at DESC NULLS LAST, l.created_at DESC`;
    case 'rating': return `${AGENT_FIRST_SQL}, review_average DESC NULLS LAST, review_count DESC, l.created_at DESC`;
    // Default: stays with a price first, then the newest.
    default: return `${AGENT_FIRST_SQL}, ${POA_LAST_SQL}, l.listed_at DESC NULLS LAST, l.created_at DESC`;
  }
}

async function searchShortTermListings(db, query = {}) {
  const { where, values } = buildSearchFilters(query);
  const limit = Math.min(MAX_SEARCH_LIMIT, Math.max(1, toInt(query.limit, DEFAULT_SEARCH_LIMIT)));
  const page = Math.max(1, toInt(query.page, 1));
  const offset = (page - 1) * limit;

  const sql = `
    SELECT
      l.*,
      COALESCE(media.items, '[]'::json) AS media,
      COALESCE(amen.slugs, '{}'::text[]) AS amenities,
      COALESCE(rev.review_count, 0) AS review_count,
      rev.review_average,
      COUNT(*) OVER()::int AS total_matches,
      ${AGENT_OWNED_SQL} AS agent_owned
    FROM st_listing l
    LEFT JOIN LATERAL (
      SELECT json_agg(json_build_object(
        'url', m.url, 'caption', m.caption, 'is_primary', m.is_primary
      ) ORDER BY m.is_primary DESC, m.sort_order ASC) AS items
      FROM st_listing_media m WHERE m.listing_id = l.id
    ) media ON TRUE
    LEFT JOIN LATERAL (
      SELECT array_agg(a.amenity_slug ORDER BY a.amenity_slug) AS slugs
      FROM st_listing_amenity a WHERE a.listing_id = l.id
    ) amen ON TRUE
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::int AS review_count, AVG(r.rating)::numeric AS review_average
      FROM st_review r WHERE r.listing_id = l.id AND r.status = 'published'
    ) rev ON TRUE
    WHERE ${where}
    ORDER BY ${orderByFor(query.sort)}
    LIMIT ${limit} OFFSET ${offset}
  `;

  const result = await db.query(sql, values);
  const total = result.rows.length ? Number(result.rows[0].total_matches || 0) : 0;
  const listings = result.rows.map((row) => normalizeShortTermListing(row)).filter(Boolean);

  return {
    listings,
    total,
    page,
    limit,
    pages: limit > 0 ? Math.ceil(total / limit) : 0,
    marker: SHORT_TERM_MARKER
  };
}

async function getShortTermListing(db, slugOrId, options = {}) {
  const key = String(slugOrId || '').trim();
  if (!key) return null;
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);

  const result = await db.query(
    `SELECT
       l.*,
       COALESCE(media.items, '[]'::json) AS media,
       COALESCE(amen.slugs, '{}'::text[]) AS amenities,
       COALESCE(avail.items, '[]'::json) AS availability,
       COALESCE(rates.items, '[]'::json) AS rate_overrides,
       COALESCE(rev.review_count, 0) AS review_count,
       rev.review_average,
       ${AGENT_OWNED_SQL} AS agent_owned
     FROM st_listing l
     LEFT JOIN LATERAL (
       SELECT json_agg(json_build_object(
         'url', m.url, 'caption', m.caption, 'is_primary', m.is_primary
       ) ORDER BY m.is_primary DESC, m.sort_order ASC) AS items
       FROM st_listing_media m WHERE m.listing_id = l.id
     ) media ON TRUE
     LEFT JOIN LATERAL (
       SELECT array_agg(a.amenity_slug ORDER BY a.amenity_slug) AS slugs
       FROM st_listing_amenity a WHERE a.listing_id = l.id
     ) amen ON TRUE
     LEFT JOIN LATERAL (
       SELECT json_agg(json_build_object(
         'starts_on', to_char(v.starts_on, 'YYYY-MM-DD'),
         'ends_on', to_char(v.ends_on, 'YYYY-MM-DD'),
         'is_available', v.is_available,
         'note', v.note
       ) ORDER BY v.starts_on ASC) AS items
       FROM st_availability v
       WHERE v.listing_id = l.id AND v.ends_on >= CURRENT_DATE - 1
     ) avail ON TRUE
     LEFT JOIN LATERAL (
       SELECT json_agg(json_build_object(
         'starts_on', to_char(o.starts_on, 'YYYY-MM-DD'),
         'ends_on', to_char(o.ends_on, 'YYYY-MM-DD'),
         'nightly_ugx', o.nightly_ugx,
         'label', o.label
       ) ORDER BY o.starts_on ASC) AS items
       FROM st_rate_override o
       WHERE o.listing_id = l.id AND o.ends_on >= CURRENT_DATE - 1
     ) rates ON TRUE
     LEFT JOIN LATERAL (
       SELECT COUNT(*)::int AS review_count, AVG(r.rating)::numeric AS review_average
       FROM st_review r WHERE r.listing_id = l.id AND r.status = 'published'
     ) rev ON TRUE
     WHERE ${LIVE_LISTING_SQL}
       AND ${isUuid ? 'l.id = $1::uuid' : 'l.slug = $1'}
     LIMIT 1`,
    [key]
  );

  return normalizeShortTermListing(result.rows[0], options);
}

/**
 * Slugs and timestamps for the XML sitemap. Same publication gate as the
 * public pages, so nothing unapproved is ever advertised to a crawler.
 */
async function listShortTermSitemapEntries(db, { limit = 2000 } = {}) {
  if (!shortTermEnabled()) return [];
  const result = await db.query(
    `SELECT l.slug,
            GREATEST(COALESCE(l.updated_at, l.created_at), COALESCE(l.listed_at, l.created_at)) AS lastmod
     FROM st_listing l
     WHERE ${LIVE_LISTING_SQL}
     ORDER BY lastmod DESC
     LIMIT $1`,
    [Math.min(50000, Math.max(1, Number(limit) || 2000))]
  );
  return result.rows
    .filter((row) => row.slug)
    .map((row) => ({
      slug: row.slug,
      path: `/short-term/${row.slug}`,
      lastmod: row.lastmod ? new Date(row.lastmod).toISOString() : null
    }));
}

async function listPublishedReviews(db, listingId, limit = 30) {
  const result = await db.query(
    `SELECT id, reviewer_name, rating, comment, stayed_on, published_at, created_at,
            COALESCE(verified_stay, FALSE) AS verified_stay
     FROM st_review
     WHERE listing_id = $1::uuid AND status = 'published'
     ORDER BY COALESCE(published_at, created_at) DESC
     LIMIT $2`,
    [listingId, Math.min(100, Math.max(1, toInt(limit, 30)))]
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    reviewer_name: row.reviewer_name,
    rating: toInt(row.rating, 0),
    comment: row.comment || '',
    stayed_on: row.stayed_on ? String(row.stayed_on).slice(0, 10) : null,
    published_at: row.published_at || row.created_at,
    verified_stay: row.verified_stay === true,
    verified_stay_label: row.verified_stay === true ? 'Verified stay' : null
  }));
}

/**
 * Short term rows that belong in the site-wide property total.
 *
 * Guarded twice over: the feature flag, and to_regclass so a database that has
 * not run migration 132 returns 0 instead of throwing. The existing count must
 * never be able to fail because of anything in here.
 */
async function loadShortTermPublicCount(db, { timeoutMs = 900 } = {}) {
  if (!shortTermEnabled()) return 0;
  try {
    const result = await db.query(
      `SELECT CASE
                WHEN to_regclass('public.st_listing') IS NULL THEN 0
                ELSE (
                  SELECT COUNT(*)::int FROM st_listing l
                  WHERE ${LIVE_LISTING_SQL}
                )
              END AS total`
    );
    return Number(result.rows[0]?.total || 0);
  } catch (error) {
    logger.warn('Short term count unavailable; site-wide total is continuing without it', {
      marker: SHORT_TERM_MARKER,
      code: error?.code,
      message: error?.message,
      timeoutMs
    });
    return 0;
  }
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

function validateListingSubmission(payload = {}, options = {}) {
  const errors = [];
  let title = cleanText(payload.title, 160);
  let description = cleanMultiline(payload.description, 6000);
  const district = cleanText(payload.district, 120);
  const area = cleanText(payload.area, 120);
  const hostName = cleanText(payload.host_name, 120);
  const hostPhone = normalisePhone(payload.host_phone);
  const rawNightly = payload.base_nightly_ugx;
  const nightlyEmpty = rawNightly == null || String(rawNightly).trim() === '';
  let nightly = toBigIntSafe(rawNightly, 0);
  const explicitPoa = payload.price_on_application === true || String(payload.price_on_application) === 'true';
  const priceOnApplication = explicitPoa || nightlyEmpty || nightly <= 0;
  if (priceOnApplication) nightly = 0;

  const bedroomsGuess = Math.max(0, toInt(payload.bedrooms, 1));
  const guestsGuess = Math.max(1, toInt(payload.max_guests, 2));
  if (title.length < 8 && (area || district)) {
    title = bedroomsGuess === 0
      ? `Studio short stay in ${area || district}`
      : `${bedroomsGuess}-bedroom short stay in ${area || district}`;
  }
  if (description.length < 40) {
    const bits = [];
    if (area || district) bits.push(`A short stay in ${area || district}.`);
    bits.push(`Sleeps up to ${guestsGuess} guest${guestsGuess === 1 ? '' : 's'}.`);
    if (bedroomsGuess > 0) bits.push(`${bedroomsGuess} bedroom${bedroomsGuess === 1 ? '' : 's'}.`);
    const rules = cleanMultiline(payload.house_rules, 4000);
    if (rules) bits.push(rules);
    bits.push('Listed by the host on makaug for guests looking for a place by the night.');
    description = bits.join(' ').trim();
  }

  if (title.length < 8) errors.push('Give the place a title of at least 8 characters.');
  if (description.length < 40) errors.push('Describe the place in at least 40 characters.');
  if (!district) errors.push('District is required.');
  if (!area) errors.push('Area or neighbourhood is required.');
  if (!hostName) errors.push('We need the name guests should ask for.');
  if (!isValidUgandaPhone(hostPhone)) errors.push('A reachable Ugandan phone number is required, for example 0780 863 394.');
  if (!isValidEmail(payload.host_email)) errors.push('That email address does not look right.');
  if (!priceOnApplication && nightly > 50000000) errors.push('That nightly price looks wrong. Check the figure.');

  // The two declarations that carry the liability. Without them we do not
  // publish, full stop.
  if (payload.right_to_let_declared !== true && String(payload.right_to_let_declared) !== 'true') {
    errors.push('You must confirm you have the right to let this place out.');
  }
  if (payload.terms_accepted !== true && String(payload.terms_accepted) !== 'true') {
    errors.push('You must accept the makaug listing terms.');
  }

  // Arthur, 10 Nov 2026: hosts can submit and pay without an ID. We still
  // ask for it, and we still validate a photo or number if they send one.
  const requireHostIdentity = options.requireHostIdentity === true;
  const identityResult = validateHostIdentity(payload, {
    required: requireHostIdentity,
    identityOnFile: options.identityOnFile === true
  });
  if (!identityResult.ok) errors.push(...identityResult.errors);

  const placeType = cleanText(payload.place_type, 30) || 'entire_place';
  if (!PLACE_TYPES[placeType]) errors.push('Choose entire place, private room or shared room.');

  const cancellation = cleanText(payload.cancellation_policy, 30) || 'moderate';
  if (!CANCELLATION_POLICIES[cancellation]) errors.push('Choose a cancellation policy.');

  const payment = cleanText(payload.preferred_payment_method, 30);
  if (payment && !PAYMENT_METHODS[payment]) errors.push('Choose a payment method we support.');

  const amenities = Array.isArray(payload.amenities)
    ? Array.from(new Set(
      payload.amenities.map((slug) => normaliseAmenitySlug(slug)).filter((slug) => AMENITY_SLUGS.has(slug))
    ))
    : [];

  const availability = Array.isArray(payload.availability) ? payload.availability : [];
  const windows = [];
  for (const window of availability.slice(0, 60)) {
    const from = parseDate(window?.starts_on);
    const to = parseDate(window?.ends_on);
    if (!from || !to) {
      errors.push('Availability dates must be real dates in YYYY-MM-DD form.');
      break;
    }
    if (nightsBetween(from, to) < 0 || to < from) {
      errors.push('An availability window ends before it starts.');
      break;
    }
    windows.push({
      starts_on: from,
      ends_on: to,
      is_available: window?.is_available !== false,
      note: cleanText(window?.note, 200) || null
    });
  }

  return {
    ok: errors.length === 0,
    errors,
    value: {
      title,
      description,
      district,
      area,
      address: cleanText(payload.address, 240) || null,
      latitude: payload.latitude == null || payload.latitude === '' ? null : Number(payload.latitude),
      longitude: payload.longitude == null || payload.longitude === '' ? null : Number(payload.longitude),
      place_type: placeType,
      property_type: cleanText(payload.property_type, 80) || null,
      bedrooms: Math.max(0, toInt(payload.bedrooms, 1)),
      beds: Math.max(1, toInt(payload.beds, 1)),
      bathrooms: Math.max(0, toInt(payload.bathrooms, 1)),
      max_guests: Math.max(1, toInt(payload.max_guests, 2)),
      base_nightly_ugx: nightly,
      cleaning_fee_ugx: Math.max(0, toBigIntSafe(payload.cleaning_fee_ugx, 0)),
      security_deposit_ugx: Math.max(0, toBigIntSafe(payload.security_deposit_ugx, 0)),
      weekly_discount_pct: Math.min(90, Math.max(0, toInt(payload.weekly_discount_pct, 0))),
      monthly_discount_pct: Math.min(90, Math.max(0, toInt(payload.monthly_discount_pct, 0))),
      min_nights: Math.max(1, toInt(payload.min_nights, 1)),
      max_nights: payload.max_nights ? Math.max(1, toInt(payload.max_nights, 0)) : null,
      check_in_from: cleanText(payload.check_in_from, 10) || '14:00',
      check_out_by: cleanText(payload.check_out_by, 10) || '10:00',
      host_name: hostName,
      host_phone: hostPhone,
      host_whatsapp: normalisePhone(payload.host_whatsapp) || hostPhone,
      host_email: cleanText(payload.host_email, 200) || null,
      host_type: ['owner', 'manager', 'agent'].includes(payload.host_type) ? payload.host_type : 'owner',
      house_rules: cleanMultiline(payload.house_rules, 4000) || null,
      terms_text: cleanMultiline(payload.terms_text, 8000) || null,
      cancellation_policy: cancellation,
      right_to_let_declared: true,
      right_to_let_reference: cleanText(payload.right_to_let_reference, 120) || null,
      local_hotel_tax_ack: payload.local_hotel_tax_ack === true || String(payload.local_hotel_tax_ack) === 'true',
      preferred_payment_method: payment || null,
      payout_note: cleanText(payload.payout_note, 300) || null,
      referral_code: normaliseReferralCode(payload.referral_code) || null,
      utb_licence_number: cleanText(payload.utb_licence_number, 80) || null,
      amenities,
      availability: windows,
      price_on_application: priceOnApplication,
      host_identity: identityResult.value
    }
  };
}

async function createShortTermListing(db, payload = {}, context = {}) {
  const requireHostIdentity = context.requireHostIdentity === true;
  let agentOnFile = null;
  // A signed-in agent (website) or the approved agent matched to the sender's
  // number (WhatsApp). An ID already on file is not asked for again.
  if (context.hostUserId || context.hostAgentId) {
    agentOnFile = await findVerifiedAgentIdentityOnFile(db, {
      userId: context.hostUserId || '',
      agentId: context.hostAgentId || ''
    });
  }
  const validation = validateListingSubmission(payload, {
    requireHostIdentity,
    identityOnFile: Boolean(agentOnFile)
  });
  if (!validation.ok) {
    const error = new Error('Listing submission is not valid');
    error.status = 400;
    error.details = validation.errors;
    throw error;
  }
  const value = validation.value;

  const client = await db.getClient();
  try {
    await client.query('BEGIN');

    const refResult = await client.query("SELECT nextval('st_listing_reference_seq') AS n");
    const reference = `ST-${String(refResult.rows[0].n).padStart(6, '0')}`;
    const slugBase = slugify(`${value.title}-${value.area}`) || 'short-stay';
    const slug = `${slugBase}-${reference.toLowerCase()}`;
    const coveringAgent = await findApprovedAgentForHost(client, value.host_phone, value.host_whatsapp);
    const includedInAgentPlan = Boolean(coveringAgent);
    const feeUgx = includedInAgentPlan ? 0 : LISTING_FEE_UGX;
    const feeStatus = includedInAgentPlan ? 'waived' : 'unpaid';
    const paymentStatus = includedInAgentPlan ? 'waived' : 'initiated';
    const paymentNote = includedInAgentPlan
      ? `Short stays are included in the approved agent plan for ${coveringAgent.full_name || 'this agent'}. No separate short-stay fee. The agent plan is UGX 50,000 a month.`
      : SHORT_STAY_FEE_NOTE;

    const storedIdentity = await persistHostIdentity(value.host_identity, {
      reference,
      hostName: value.host_name,
      agentOnFile
    });

    const inserted = await client.query(
      `INSERT INTO st_listing (
         reference, slug, title, description, district, area, address, latitude, longitude,
         place_type, property_type, bedrooms, beds, bathrooms, max_guests,
         base_nightly_ugx, cleaning_fee_ugx, security_deposit_ugx,
         weekly_discount_pct, monthly_discount_pct, min_nights, max_nights,
         check_in_from, check_out_by,
         host_name, host_phone, host_whatsapp, host_email, host_type, host_user_id,
         house_rules, terms_text, cancellation_policy,
         right_to_let_declared, right_to_let_reference, local_hotel_tax_ack,
         terms_accepted_at, terms_accepted_ip,
         status, moderation_stage, listing_fee_ugx, listing_fee_status, listing_term_months,
         preferred_payment_method, payout_note, source,
         listed_via, entered_by_staff_id, entered_by_staff_name, referral_code, acquisition_notes,
         utb_licence_number, extra_fields
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,
         $10,$11,$12,$13,$14,$15,
         $16,$17,$18,
         $19,$20,$21,$22,
         $23,$24,
         $25,$26,$27,$28,$29,$30,
         $31,$32,$33,
         $34,$35,$36,
         NOW(),$37,
         'pending','submitted',$38,$39,$40,
         $41,$42,'direct',
         $43,$44,$45,$46,$47,$48,$49
       )
       RETURNING id, reference, slug, status, moderation_stage, listed_via`,
      [
        reference, slug, value.title, value.description, value.district, value.area,
        value.address, value.latitude, value.longitude,
        value.place_type, value.property_type, value.bedrooms, value.beds, value.bathrooms, value.max_guests,
        value.base_nightly_ugx, value.cleaning_fee_ugx, value.security_deposit_ugx,
        value.weekly_discount_pct, value.monthly_discount_pct, value.min_nights, value.max_nights,
        value.check_in_from, value.check_out_by,
        value.host_name, value.host_phone, value.host_whatsapp, value.host_email, value.host_type,
        context.hostUserId || null,
        value.house_rules, value.terms_text, value.cancellation_policy,
        value.right_to_let_declared, value.right_to_let_reference, value.local_hotel_tax_ack,
        context.ip || null,
        feeUgx, feeStatus, LISTING_TERM_MONTHS,
        value.preferred_payment_method, value.payout_note,
        // Provenance. Staff-assisted listings are flagged here so the King
        // review sheet can show that a colleague typed this in rather than a
        // host filling it themselves.
        LISTED_VIA.includes(context.listedVia) ? context.listedVia : 'website',
        context.enteredByStaffId || null,
        context.enteredByStaffName || null,
        value.referral_code || normaliseReferralCode(context.referralCode) || null,
        cleanMultiline(context.acquisitionNotes, 2000) || null,
        value.utb_licence_number,
        {
          price_on_application: value.price_on_application === true,
          right_to_let_declared_at: new Date().toISOString(),
          listed_from: cleanText(payload.listed_from, 40) || 'website',
          ...(storedIdentity ? { identity: storedIdentity } : {})
        }
      ]
    );

    const listingId = inserted.rows[0].id;

    for (const slugValue of value.amenities) {
      await client.query(
        `INSERT INTO st_listing_amenity (listing_id, amenity_slug)
         VALUES ($1, $2) ON CONFLICT (listing_id, amenity_slug) DO NOTHING`,
        [listingId, slugValue]
      );
    }

    for (const window of value.availability) {
      await client.query(
        `INSERT INTO st_availability (listing_id, starts_on, ends_on, is_available, note, source)
         VALUES ($1, $2::date, $3::date, $4, $5, 'host')`,
        [listingId, window.starts_on, window.ends_on, window.is_available, window.note]
      );
    }

    // The fee is raised as an unpaid record so it is visible to staff from the
    // moment the listing exists. Nothing is charged here, and makaug never
    // touches guest money at any point.
    await client.query(
      `INSERT INTO st_listing_payment (listing_id, amount_ugx, method, status, covers_from, covers_to, notes)
       VALUES ($1, $2, $3, $4, CURRENT_DATE, CURRENT_DATE + ($5 || ' months')::interval, $6)`,
      [
        listingId,
        feeUgx,
        value.preferred_payment_method || 'mtn_mobile_money',
        paymentStatus,
        String(LISTING_TERM_MONTHS),
        paymentNote
      ]
    );

    await client.query('COMMIT');

    logger.info('Short term listing submitted', {
      marker: SHORT_TERM_MARKER,
      listingId,
      reference: inserted.rows[0].reference
    });

    return {
      id: String(listingId),
      reference: inserted.rows[0].reference,
      slug: inserted.rows[0].slug,
      status: inserted.rows[0].status,
      moderation_stage: inserted.rows[0].moderation_stage,
      listed_via: inserted.rows[0].listed_via,
      listing_fee_ugx: feeUgx,
      listing_fee_display: includedInAgentPlan ? 'Included in the agent plan' : formatUgx(feeUgx),
      listing_fee_status: feeStatus,
      listing_term_months: LISTING_TERM_MONTHS,
      listing_free_days: LISTING_FREE_DAYS,
      listing_fee_included_in_agent_plan: includedInAgentPlan
    };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw error;
  } finally {
    client.release();
  }
}

function validateLead(payload = {}) {
  const errors = [];
  const guestName = cleanText(payload.guest_name, 120);
  const guestPhone = cleanText(payload.guest_phone, 30);
  const guestEmail = cleanText(payload.guest_email, 200);

  if (guestName.length < 2) errors.push('Tell the host your name.');
  if (!guestPhone && !guestEmail) errors.push('Leave a phone number or an email so the host can reply.');
  if (!isValidEmail(guestEmail)) errors.push('That email address does not look right.');

  const checkIn = parseDate(payload.check_in);
  const checkOut = parseDate(payload.check_out);
  if (checkIn && checkOut && nightsBetween(checkIn, checkOut) <= 0) {
    errors.push('Check-out must be after check-in.');
  }

  return {
    ok: errors.length === 0,
    errors,
    value: {
      guest_name: guestName,
      guest_phone: guestPhone ? normalisePhone(guestPhone) : null,
      guest_email: guestEmail || null,
      party_size: payload.party_size ? Math.max(1, toInt(payload.party_size, 1)) : null,
      check_in: checkIn,
      check_out: checkOut,
      message: cleanMultiline(payload.message, 2000) || null,
      channel: ['web', 'whatsapp', 'phone', 'email'].includes(payload.channel) ? payload.channel : 'web'
    }
  };
}

/**
 * Records that a guest asked about a place, then hands back the host's own
 * contact details so the guest can go straight to them.
 *
 * makaug does not message the host on the guest's behalf, does not chase a
 * reply, and does not show the guest whether the host answered. That is the
 * line between a discovery platform and a booking platform, and we stay on the
 * discovery side of it deliberately.
 */
async function recordShortTermLead(db, listingId, payload = {}) {
  const validation = validateLead(payload);
  if (!validation.ok) {
    const error = new Error('Enquiry is not valid');
    error.status = 400;
    error.details = validation.errors;
    throw error;
  }
  const value = validation.value;

  const result = await db.query(
    `INSERT INTO st_lead (
       listing_id, guest_name, guest_phone, guest_email, party_size,
       check_in, check_out, message, channel, consent_share_with_host
     ) VALUES ($1::uuid,$2,$3,$4,$5,$6::date,$7::date,$8,$9,TRUE)
     RETURNING id, created_at`,
    [
      listingId, value.guest_name, value.guest_phone, value.guest_email,
      value.party_size, value.check_in, value.check_out, value.message, value.channel
    ]
  );

  await db.query(
    'UPDATE st_listing SET enquiry_count = enquiry_count + 1 WHERE id = $1::uuid',
    [listingId]
  );

  return {
    id: String(result.rows[0].id),
    created_at: result.rows[0].created_at
  };
}

// A click on WhatsApp or Call. The browser opens the lister's own link.
// This row only records that the guest left for that channel.
async function recordStayContactClick(db, listingId, payload = {}) {
  const channel = payload.channel === 'phone' ? 'phone' : 'whatsapp';
  const checkIn = parseDate(payload.check_in);
  const checkOut = parseDate(payload.check_out);
  const guests = payload.guests ? Math.max(1, toInt(payload.guests, 1)) : null;
  const message = cleanMultiline(payload.message, 2000) || null;
  await db.query(
    `INSERT INTO st_lead (
       listing_id, guest_name, guest_phone, guest_email, party_size,
       check_in, check_out, message, channel, consent_share_with_host
     ) VALUES ($1::uuid,'Guest',NULL,NULL,$2,$3::date,$4::date,$5,$6,TRUE)`,
    [listingId, guests, checkIn, checkOut, message, channel]
  );
  await db.query(
    'UPDATE st_listing SET enquiry_count = enquiry_count + 1 WHERE id = $1::uuid',
    [listingId]
  );
}

function validateReview(payload = {}) {
  const errors = [];
  const reviewerName = cleanText(payload.reviewer_name, 120);
  const rating = toInt(payload.rating, 0);
  const comment = cleanMultiline(payload.comment, 3000);

  if (reviewerName.length < 2) errors.push('Add the name to show with your review.');
  if (rating < 1 || rating > 5) errors.push('Score the place from 1 to 5.');
  if (comment.length < 15) errors.push('Write at least a sentence about your stay.');

  const contact = cleanText(payload.reviewer_contact, 200);
  if (contact && !isValidUgandaPhone(contact) && !isValidEmail(contact)) {
    errors.push('Leave a phone number or email we can use to check the review is real.');
  }

  return {
    ok: errors.length === 0,
    errors,
    value: {
      reviewer_name: reviewerName,
      reviewer_contact_hash: hashContact(contact),
      rating,
      comment,
      stayed_on: parseDate(payload.stayed_on)
    }
  };
}

/**
 * Reviews land as 'pending'. Nothing a stranger types appears under someone's
 * house until a human has looked at it. That protects the host from a
 * competitor and the guest from a fake five star wall.
 */
async function submitShortTermReview(db, listingId, payload = {}) {
  const validation = validateReview(payload);
  if (!validation.ok) {
    const error = new Error('Review is not valid');
    error.status = 400;
    error.details = validation.errors;
    throw error;
  }
  const value = validation.value;

  if (value.reviewer_contact_hash) {
    const duplicate = await db.query(
      `SELECT id FROM st_review
       WHERE listing_id = $1::uuid AND reviewer_contact_hash = $2
         AND created_at > NOW() - INTERVAL '180 days'
       LIMIT 1`,
      [listingId, value.reviewer_contact_hash]
    );
    if (duplicate.rows.length) {
      const error = new Error('You have already reviewed this place recently');
      error.status = 409;
      error.details = ['A review from this contact is already on file for this place.'];
      throw error;
    }
  }

  const result = await db.query(
    `INSERT INTO st_review (
       listing_id, reviewer_name, reviewer_contact_hash, rating, comment, stayed_on, status
     ) VALUES ($1::uuid,$2,$3,$4,$5,$6::date,'pending')
     RETURNING id, created_at`,
    [listingId, value.reviewer_name, value.reviewer_contact_hash, value.rating, value.comment, value.stayed_on]
  );

  return {
    id: String(result.rows[0].id),
    status: 'pending',
    created_at: result.rows[0].created_at
  };
}

async function reportShortTermListing(db, listingId, payload = {}) {
  const reason = cleanText(payload.reason, 120);
  const details = cleanMultiline(payload.details, 2000);
  if (!reason) {
    const error = new Error('Tell us what is wrong with this listing');
    error.status = 400;
    error.details = ['A reason is required.'];
    throw error;
  }
  const result = await db.query(
    `INSERT INTO st_report (listing_id, reason, details, reporter_contact)
     VALUES ($1::uuid,$2,$3,$4) RETURNING id, created_at`,
    [listingId, reason, details || null, cleanText(payload.reporter_contact, 200) || null]
  );
  return { id: String(result.rows[0].id), created_at: result.rows[0].created_at };
}

module.exports = {
  AMENITY_CATALOGUE,
  LISTED_VIA,
  AMENITY_SLUGS,
  CANCELLATION_POLICIES,
  DEFAULT_SEARCH_LIMIT,
  LISTING_FEE_UGX,
  LISTING_FREE_DAYS,
  LISTING_TERM_MONTHS,
  SHORT_STAY_FEE_NOTE,
  findApprovedAgentForHost,
  findVerifiedAgentIdentityOnFile,
  MAX_SEARCH_LIMIT,
  PAYMENT_METHODS,
  PLACE_TYPES,
  PUBLIC_STATUSES,
  SHORT_TERM_MARKER,
  applyShortTermFreeText,
  createShortTermListing,
  coarseCoordinate,
  eachNight,
  formatUgx,
  getShortTermListing,
  publicHostContact,
  publicDirectContact,
  publicSourceUrl,
  stayBlocksDirectContact,
  publicStayVideo,
  agentStayTitle,
  AGENT_OWNED_SQL,
  buildStayWhatsAppMessage,
  recordStayContactClick,
  isStayAvailable,
  isValidUgandaPhone,
  listPublishedReviews,
  listShortTermSitemapEntries,
  loadShortTermPublicCount,
  nightsBetween,
  normaliseAmenitySlug,
  normaliseReferralCode,
  normalisePhone,
  normalizeShortTermListing,
  publicHostIdStatus,
  parseDate,
  quoteStay,
  recordShortTermLead,
  reportShortTermListing,
  sanitizePublicPartnerListing,
  searchShortTermListings,
  staffVerifiedStay,
  slugify,
  submitShortTermReview,
  validateLead,
  validateListingSubmission,
  validateReview
};
