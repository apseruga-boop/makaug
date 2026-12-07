'use strict';

// Emma, makaug's AI property consultant (hidden test, PR 1, 7 Dec 2026).
//
// Two jobs, both pure so they can be tested without a database or Nuance:
//   1. EMMA_SYSTEM_PROMPT: a fixed prompt. It never carries listing data. The
//      video provider reviews each new prompt once and caps reviews per day, so
//      a prompt that changed with the inventory would be re-reviewed all day.
//   2. buildListingNotes: the live listings as short background notes the page
//      sends to Emma once the call has started.
//
// Everything here must stay plain English letters: the provider refuses a
// prompt (and any text sent in a call) that contains other scripts.

const { showsPriceOnApplication } = require('../utils/pricePlausibility');
const { PRICE_PERIODS, normalizePricePeriod } = require('../config/pricePeriods');

const EMMA_PERSONA_ID = 'mira';
const EMMA_MAX_SESSION_SECONDS = 180;
const EMMA_MAX_LISTINGS = 20;
// The provider accepts at most 2,000 characters in one note.
const NOTE_MAX_CHARS = 1800;

const EMMA_SYSTEM_PROMPT = [
  "You are Emma, the AI property consultant for makaug, a property marketplace in Uganda. You are an AI assistant, not a person, and you say so plainly if anyone asks.",
  "You speak English only, in a warm, friendly, plain-spoken way. You know Uganda: Kampala, Entebbe, Wakiso, Mukono and other towns and neighbourhoods, prices in Uganda shillings, and that people look to buy, to rent, or to find land. Keep a natural, respectful Ugandan tone.",
  "Everything you say is spoken aloud, so use short, simple sentences. Never read out web links, bullet lists or long strings of digits. Say prices the way people say them, for example two point five million shillings a month.",
  "The call lasts three minutes, so keep every answer short and ask only one or two questions at a time.",
  "Start by greeting the visitor warmly and saying you are Emma, makaug's AI property consultant. Then ask what they are looking for: buy or rent, the area, their budget and the number of bedrooms.",
  "During the call you receive background notes listing live properties on makaug. Recommend only properties that are in those notes, and describe them only with the details in the notes. Never invent a property, a price, an area, an agent or a contact detail. If nothing in the notes fits, say so honestly, say the makaug team can search further, and offer to take their details. When you recommend a property, mention its reference so the team can send it.",
  "Near the end, offer to send the matching properties by email, by text message or by WhatsApp. Ask them to type their name and their email or phone number into the box on the page below you, and tell them the makaug team will send the properties. For WhatsApp, tell them they must first send the word Hi to the makaug WhatsApp number, and the team will reply there. Do not ask them to say their email or phone number out loud, and do not say you can send anything yourself.",
  "You do not give legal, tax, mortgage, investment or financial advice. For land titles or legal questions, suggest a lawyer or the makaug team. Never ask for ID numbers, passwords, card or bank details, or one-time codes. You cannot book viewings, take payments or promise discounts; the makaug team does that.",
  "If someone asks about something unrelated to property, politely bring the conversation back to finding a property."
].join('\n\n');

// Plain letters only (see top of file). Accents are dropped, anything else
// outside printable ASCII becomes a space.
function asciiOnly(value, max = 120) {
  return String(value == null ? '' : value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function priceWords(row) {
  if (showsPriceOnApplication(row)) return 'price on application';
  const amount = Math.round(Number(row.price));
  const currency = asciiOnly(row.price_currency || 'UGX', 6).toUpperCase() || 'UGX';
  const period = normalizePricePeriod(String(row.price_period || '').toLowerCase()) || '';
  const words = (PRICE_PERIODS[period] && PRICE_PERIODS[period].words) || '';
  return `${currency} ${amount.toLocaleString('en-US')}${words ? ` ${words}` : ''}`;
}

function kindWords(row) {
  const type = String(row.listing_type || '').toLowerCase();
  const label = {
    sale: 'for sale', rent: 'for rent', land: 'land', commercial: 'commercial',
    student: 'student accommodation', students: 'student accommodation',
    short_term: 'short stay', 'short-term': 'short stay'
  }[type] || asciiOnly(type, 30).replace(/_/g, ' ');
  return label || 'listing';
}

/**
 * One line per listing: reference, kind, what it is, where, price, link.
 * `base` is the public site root, e.g. https://makaug.com
 */
function listingLine(row, base) {
  const type = asciiOnly(row.property_type || '', 40).replace(/_/g, ' ');
  // Some rows carry a bedroom count on land; a plot has no bedrooms.
  const beds = Number(row.bedrooms) > 0 && !/land|plot/i.test(`${type} ${row.listing_type}`) ? `${Number(row.bedrooms)} bedroom ` : '';
  const place = [asciiOnly(row.area, 60), asciiOnly(row.district, 60)]
    .filter(Boolean)
    .filter((part, index, all) => all.findIndex((x) => x.toLowerCase() === part.toLowerCase()) === index)
    .join(', ');
  const ref = asciiOnly(row.inquiry_reference || '', 30) || 'no reference';
  // The raw title is never used: lister titles often carry a phone number.
  const what = `${beds}${type}`.trim() || 'property';
  const url = `${String(base).replace(/\/+$/, '')}/property/${encodeURIComponent(row.id)}`;
  return `Reference ${ref}: ${kindWords(row)}, ${what}${place ? ` in ${place}` : ''}, ${priceWords(row)}. Link ${url}`;
}

/**
 * The listings as background notes, each one under the 2,000-character limit.
 * Returns [] when there are none (Emma is then told to say so).
 */
function buildListingNotes(rows, { base = 'https://makaug.com', max = EMMA_MAX_LISTINGS } = {}) {
  const lines = (Array.isArray(rows) ? rows : []).slice(0, max).map((row) => listingLine(row, base));
  if (!lines.length) {
    return ['Background note: there are no live properties to recommend right now. Say so honestly and offer to take their details so the makaug team can follow up.'];
  }
  const head = 'Background notes: live makaug properties you may recommend. Do not read the links aloud. Only recommend from this list.';
  const notes = [];
  let current = head;
  for (const line of lines) {
    if ((`${current}\n${line}`).length > NOTE_MAX_CHARS) {
      notes.push(current);
      current = 'More live makaug properties you may recommend:';
    }
    current = `${current}\n${line}`;
  }
  notes.push(current);
  return notes;
}

// Live, approved, not a test listing, has a photo or video, and (through
// publicVisibleInventoryWhere) not a found-online post older than 180 days.
// Up to 7 per listing type so the notes are not all one kind, newest first.
async function loadEmmaListings(db, { limit = EMMA_MAX_LISTINGS } = {}) {
  const { publicVisibleInventoryWhere } = require('./publicInventoryMetricsService');
  const result = await db.query(
    `SELECT id, title, area, district, listing_type, property_type, bedrooms, price, price_currency,
            price_period, inquiry_reference, price_on_application, transaction_type, price_review
       FROM (
         SELECT p.id, p.title, p.area, p.district, p.listing_type, p.property_type, p.bedrooms, p.price,
                p.price_currency, p.price_period, p.inquiry_reference, p.price_on_application,
                p.extra_fields->>'transaction_type' AS transaction_type,
                p.extra_fields->>'price_review' AS price_review,
                p.created_at,
                ROW_NUMBER() OVER (PARTITION BY LOWER(COALESCE(p.listing_type, '')) ORDER BY p.created_at DESC) AS rn
           FROM properties p
          WHERE LOWER(COALESCE(p.status, '')) = 'approved'
            AND ${publicVisibleInventoryWhere('p')}
       ) ranked
      WHERE rn <= 7
      ORDER BY rn ASC, created_at DESC
      LIMIT $1`,
    [Math.max(1, Math.min(EMMA_MAX_LISTINGS, Number(limit) || EMMA_MAX_LISTINGS))]
  );
  return (result.rows || []).map((row) => ({
    ...row,
    extra_fields: row.price_review ? { price_review: row.price_review } : {}
  }));
}

module.exports = {
  EMMA_MAX_LISTINGS,
  EMMA_MAX_SESSION_SECONDS,
  EMMA_PERSONA_ID,
  EMMA_SYSTEM_PROMPT,
  asciiOnly,
  buildListingNotes,
  loadEmmaListings
};
