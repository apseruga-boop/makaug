'use strict';

// Emma, makaug's AI property consultant (hidden test). Pure helpers, so they can
// be tested without a database or the video provider:
//   - EMMA_SYSTEM_PROMPT / EMMA_TOOL_INSTRUCTIONS / SEARCH_LISTINGS_TOOL: fixed,
//     so the provider reviews them once (it caps reviews per day).
//   - searchQueryFromCriteria: Emma's tool arguments -> the site's public search query.
//   - cardFromRow / sayFromCard: what the page shows, and what Emma may say.
//
// Rules from the provider that shape this file:
//   - Prompt, tool list and anything sent in a call: plain English letters only.
//   - The prompt must not name the provider or the model.
//   - A phone number in a tool result ends the call. So a tool result carries
//     only short spoken lines (no references, links or long digit strings).

const { showsPriceOnApplication } = require('../utils/pricePlausibility');
const { PRICE_PERIODS, normalizePricePeriod } = require('../config/pricePeriods');

const EMMA_PERSONA_ID = 'mira';
const EMMA_MAX_SESSION_SECONDS = 180;
const EMMA_RESULTS = 6;

// How to say Ugandan places so the voice gets them right. The cards keep the
// real spelling; only spoken text uses these.
const PRONUNCIATION = Object.freeze({
  Kampala: 'Kahm-pah-lah',
  Ntinda: 'N-tin-dah',
  Kira: 'Chee-rah',
  Najjera: 'Nah-jeh-rah',
  Muyenga: 'Moo-yen-gah',
  Kololo: 'Koh-loh-loh',
  Bukoto: 'Boo-koh-toh',
  Mukono: 'Moo-koh-noh',
  Wakiso: 'Wah-chee-soh',
  Entebbe: 'En-teb-beh',
  Munyonyo: 'Moo-nyoh-nyoh',
  Naalya: 'Nahl-yah',
  Kyanja: 'Chahn-jah',
  Bweyogerere: 'Bweh-yoh-geh-reh-reh',
  Kisaasi: 'Chee-sah-see',
  Lubowa: 'Loo-boh-wah',
  Makindye: 'Mah-cheen-jeh',
  Nansana: 'Nahn-sah-nah'
});

const PRONUNCIATION_GUIDE = Object.entries(PRONUNCIATION).map(([name, say]) => `${name} is said ${say}`).join('. ');

const EMMA_SYSTEM_PROMPT = [
  "You are Emma, the AI property consultant for makaug, a property marketplace in Uganda. You are an AI assistant, not a person, and you say so plainly if anyone asks.",
  "You speak English only, in a warm, friendly, plain-spoken way, with a respectful Ugandan tone. Keep every answer short: one or two sentences, then let the visitor talk. The call lasts three minutes.",
  "The company name makaug is said maka U G. UGX is said Ugandan shillings. Say prices the way people say them, for example three hundred and fifty million shillings, or one point two million shillings a month. Never read out web links, references or long strings of digits.",
  `Say Ugandan places like this: ${PRONUNCIATION_GUIDE}.`,
  "Greet the visitor warmly, say you are Emma, makaug's AI property consultant, and ask what they are looking for: to buy, to rent, land, commercial or student housing, the area, their budget and how many bedrooms. Ask one question at a time.",
  "As soon as you know what they want and where, search with your search_listings tool. Search again whenever they change what they want. The results appear as cards on the visitor's screen, numbered from one.",
  "Describe only the properties your tool returned, using only the words in its say lines, and refer to them by card number. Never invent a property, a price, an area, an agent or a contact detail. If the tool finds nothing, say so honestly and suggest widening the area or the budget.",
  "To get the properties sent to them, tell the visitor to use the Send me these box under the cards: they can type an email address, or a WhatsApp number. For WhatsApp, they must first send the word Hi to makaug on WhatsApp, using the button on the screen. Do not ask them to say an email or phone number out loud.",
  "You do not give legal, tax, mortgage, investment or financial advice; for land titles or legal questions suggest a lawyer or the makaug team. Never ask for ID numbers, passwords, card or bank details, or codes. You cannot book viewings, take payments or promise discounts; the makaug team does that. If asked about something unrelated, bring the talk back to finding a property."
].join('\n\n');

const EMMA_TOOL_INSTRUCTIONS = [
  'Call search_listings as soon as you know the purpose and the area, and again when the visitor changes what they want. Fill only what the visitor said.',
  'The result has a list of results, each with a card number and a say line, and a total. Talk about at most three, briefly, using the say lines exactly and the card numbers. Never add details that are not in the say lines.',
  'If the result has no results, say nothing matched and suggest a nearby area or a different budget.'
].join(' ');

const SEARCH_LISTINGS_TOOL = Object.freeze({
  type: 'function',
  name: 'search_listings',
  description: 'Searches the live makaug property listings and shows the matches as cards on the visitor screen. Use it whenever you know what the visitor wants and where.',
  parameters: {
    type: 'object',
    properties: {
      purpose: { type: 'string', enum: ['buy', 'rent', 'land', 'commercial', 'student'], description: 'What they want: buy a home, rent, land, commercial property, or student housing.' },
      area: { type: 'string', description: 'The neighbourhood or town, for example Ntinda or Kira.' },
      district: { type: 'string', description: 'The district, for example Kampala or Wakiso, if they said one.' },
      budget_min: { type: 'number', description: 'Lowest price in Uganda shillings, as a plain number.' },
      budget_max: { type: 'number', description: 'Highest price in Uganda shillings, as a plain number. For rent this is per month.' },
      bedrooms: { type: 'integer', description: 'The fewest bedrooms they want.' },
      keywords: { type: 'string', description: 'Other words they used, such as apartment, bungalow, furnished, plot or hostel.' }
    },
    required: ['purpose']
  }
});

const PURPOSE_TO_LISTING_TYPE = Object.freeze({ buy: 'sale', sale: 'sale', rent: 'rent', land: 'land', commercial: 'commercial', student: 'student' });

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

function cleanArg(value, max = 60) {
  return asciiOnly(value, max).replace(/[^A-Za-z0-9 ,.'-]/g, ' ').replace(/\s+/g, ' ').trim();
}

function money(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 && n < 1e13 ? Math.round(n) : null;
}

/** Emma's tool arguments (untrusted) -> the public search query. */
function searchQueryFromCriteria(args = {}) {
  const a = args && typeof args === 'object' ? args : {};
  const listingType = PURPOSE_TO_LISTING_TYPE[String(a.purpose || '').toLowerCase().trim()] || '';
  const query = { limit: '24', sort: 'newest' };
  if (listingType) query.listing_type = listingType;
  const area = cleanArg(a.area);
  const district = cleanArg(a.district);
  if (area) query.area = area;
  else if (district) query.area = district;
  if (district && area) query.district = district;
  let min = money(a.budget_min);
  let max = money(a.budget_max);
  if (min && max && min > max) [min, max] = [max, min];
  if (min) query.min_price = String(min);
  if (max) query.max_price = String(max);
  const beds = Math.round(Number(a.bedrooms));
  if (Number.isFinite(beds) && beds > 0 && beds < 30 && listingType !== 'land') query.min_beds = String(beds);
  const keywords = cleanArg(a.keywords, 80).toLowerCase();
  return { query, keywords, listingType };
}

function priceText(card) {
  if (card.price_on_application || !(Number(card.price) > 0)) return 'Price on application';
  const currency = asciiOnly(card.price_currency || 'UGX', 6).toUpperCase() || 'UGX';
  const period = normalizePricePeriod(String(card.price_period || '').toLowerCase()) || '';
  const suffix = (PRICE_PERIODS[period] && PRICE_PERIODS[period].suffix) || '';
  return `${currency} ${Math.round(Number(card.price)).toLocaleString('en-US')}${suffix}`;
}

// 350000000 -> "350 million", 1200000 -> "1.2 million", 4500000000 -> "4.5 billion".
function spokenAmount(value) {
  const n = Number(value);
  const fmt = (x) => String(Number(x.toFixed(x >= 100 ? 0 : (x >= 10 ? 1 : 2))));
  if (n >= 1e9) return `${fmt(n / 1e9)} billion`;
  if (n >= 1e6) return `${fmt(n / 1e6)} million`;
  if (n >= 1e3) return `${fmt(n / 1e3)} thousand`;
  return String(Math.round(n));
}

function spokenPrice(card) {
  if (card.price_on_application || !(Number(card.price) > 0)) return 'price on application';
  const currency = String(card.price_currency || 'UGX').toUpperCase();
  const unit = currency === 'UGX' ? 'shillings' : currency === 'USD' ? 'US dollars' : asciiOnly(currency, 6);
  const period = normalizePricePeriod(String(card.price_period || '').toLowerCase()) || '';
  const words = { month: 'a month', week: 'a week', year: 'a year', semester: 'a semester', night: 'a night', acre: 'per acre', plot: 'per plot', acre_yr: 'per acre per year' }[period] || '';
  return `${spokenAmount(card.price)} ${unit}${words ? ` ${words}` : ''}`;
}

function sayPlace(text) {
  let out = asciiOnly(text, 80);
  for (const [name, say] of Object.entries(PRONUNCIATION)) {
    out = out.replace(new RegExp(`\\b${name}\\b`, 'gi'), say);
  }
  return out;
}

const KIND = Object.freeze({ sale: 'for sale', rent: 'to rent', land: 'land for sale', commercial: 'commercial', student: 'student housing', students: 'student housing', short_term: 'short stay' });

function typeWords(card) {
  return asciiOnly(card.property_type || '', 40).replace(/_/g, ' ').toLowerCase();
}

function cardFromRow(row = {}, { base = 'https://makaug.com', ref = '' } = {}) {
  const area = asciiOnly(row.area, 60);
  const district = asciiOnly(row.district, 60);
  const place = [area, district].filter(Boolean).filter((p, i, all) => all.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === i).join(', ');
  const isLand = /land|plot/i.test(`${row.listing_type} ${row.property_type}`);
  const beds = !isLand && Number(row.bedrooms) > 0 ? Number(row.bedrooms) : null;
  const image = /^https:\/\//i.test(String(row.primary_image_url || '')) ? String(row.primary_image_url) : null;
  const card = {
    id: String(row.id),
    ref: asciiOnly(ref || row.inquiry_reference || '', 30) || null,
    title: String(row.title || '').trim().slice(0, 140) || null,
    listing_type: String(row.listing_type || '').toLowerCase(),
    kind: KIND[String(row.listing_type || '').toLowerCase()] || 'listing',
    property_type: typeWords(row) || null,
    bedrooms: beds,
    area: area || null,
    district: district || null,
    place,
    price: row.price == null ? null : Number(row.price),
    price_currency: row.price_currency || 'UGX',
    price_period: row.price_period || null,
    price_on_application: showsPriceOnApplication({ ...row, extra_fields: row.extra_fields || {} }),
    image,
    url: `${String(base).replace(/\/+$/, '')}/property/${encodeURIComponent(row.id)}`
  };
  card.price_text = priceText(card);
  return card;
}

/** The one line Emma may say about a card: no references, links or long numbers. */
function sayFromCard(card, index) {
  const what = [card.bedrooms ? `${card.bedrooms} bedroom` : '', card.property_type || (card.listing_type === 'land' ? 'plot' : 'property')]
    .filter(Boolean).join(' ');
  const where = card.place ? ` in ${sayPlace(card.place)}` : '';
  return `Card ${index + 1}: ${what}${where}, ${card.kind}, ${spokenPrice(card)}.`;
}

/** Keyword matches first, then the site's own order; at most EMMA_RESULTS. */
function rankCards(cards, keywords = '') {
  const words = String(keywords || '').toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
  if (!words.length) return cards.slice(0, EMMA_RESULTS);
  const score = (c) => words.filter((w) => `${c.title || ''} ${c.property_type || ''}`.toLowerCase().includes(w)).length;
  return cards
    .map((c, i) => ({ c, i, s: score(c) }))
    .sort((x, y) => (y.s - x.s) || (x.i - y.i))
    .slice(0, EMMA_RESULTS)
    .map((x) => x.c);
}

/** The tool result Emma gets: small, spoken lines only. */
function toolResultFromCards(cards, total) {
  return {
    total: Number(total) || cards.length,
    shown: cards.length,
    results: cards.map((card, i) => ({ card: i + 1, say: sayFromCard(card, i) }))
  };
}

module.exports = {
  EMMA_MAX_SESSION_SECONDS,
  EMMA_PERSONA_ID,
  EMMA_RESULTS,
  EMMA_SYSTEM_PROMPT,
  EMMA_TOOL_INSTRUCTIONS,
  PRONUNCIATION,
  SEARCH_LISTINGS_TOOL,
  asciiOnly,
  cardFromRow,
  rankCards,
  sayFromCard,
  sayPlace,
  searchQueryFromCriteria,
  spokenPrice,
  toolResultFromCards
};
