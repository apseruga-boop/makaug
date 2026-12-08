'use strict';

// Emma, makaug's AI property consultant (hidden test). Pure helpers, so they can
// be tested without a database or the video provider:
//   - EMMA_SYSTEM_PROMPT / EMMA_TOOL_INSTRUCTIONS / EMMA_TOOLS: fixed, so the
//     provider reviews them once (it caps reviews per day).
//   - searchPlanFromCriteria: Emma's tool arguments -> the site's public search.
//   - cardFromRow / cardFromStay / prioritiseCards / sayFromCard: what the page
//     shows, in what order, and what Emma may say.
//   - detailFromListing: the open card (open_listing tool).
//   - savedSearchUrl: the makaug.com link we send a visitor.
//
// Rules from the provider that shape this file:
//   - Prompt, tool list and anything sent in a call: plain English letters only.
//   - The prompt must not name the provider or the model.
//   - A phone number in a tool result ends the call. So a tool result carries
//     only short spoken lines (no references, links or long digit strings).

const { showsPriceOnApplication } = require('../utils/pricePlausibility');
const { PRICE_PERIODS, normalizePricePeriod } = require('../config/pricePeriods');

const EMMA_PERSONA_ID = 'mira';
// A call is two minutes at most (Arthur, 8 Dec 2026: shorter calls mean more calls a day).
const EMMA_MAX_SESSION_SECONDS = 120;
// The page asks Emma to wrap up this many seconds before the end, and ends a call
// when the visitor has said nothing for EMMA_IDLE_SECONDS after her greeting.
const EMMA_WRAP_UP_SECONDS = 15;
const EMMA_IDLE_SECONDS = 20;
const EMMA_WRAP_UP_INSTRUCTIONS = 'The call ends in about fifteen seconds. Wrap up now in one or two short sentences: thank the visitor, say the properties are on their screen, and remind them they can type their WhatsApp number or email in the box to get the search link. Then say goodbye.';
// Emma's first words in every call (spoken in English; the page shows it in its own language too).
const EMMA_GREETING = "Hey, I'm Emma from maka U G. Happy to help, we have live listings, let me know what you need.";
const EMMA_RESULTS = 6;

// How to say Ugandan places so the voice gets them right. The cards keep the
// real spelling; only spoken text uses these. In Luganda "ky" and most "ki"
// sound like "ch", and doubled consonants are held a little longer.
const PRONUNCIATION = Object.freeze({
  'Abayita Ababiri': 'Ah-bah-yee-tah Ah-bah-bee-ree',
  'Akright City': 'Ay-krite City',
  Bombo: 'Bohm-boh',
  Bugolobi: 'Boo-goh-loh-bee',
  Bulenga: 'Boo-len-gah',
  Buloba: 'Boo-loh-bah',
  Bukoto: 'Boo-koh-toh',
  Bunamwaya: 'Boo-nahm-wah-yah',
  Bunga: 'Boon-gah',
  Busega: 'Boo-seh-gah',
  Bwebajja: 'Bweh-bah-jah',
  Bweyogerere: 'Bweh-yoh-geh-reh-reh',
  Entebbe: 'En-teb-beh',
  Gayaza: 'Gah-yah-zah',
  Ggaba: 'Gah-bah',
  Jinja: 'Jin-jah',
  Kabalagala: 'Kah-bah-lah-gah-lah',
  Kajjansi: 'Kah-jahn-see',
  Kakiri: 'Kah-chee-ree',
  Kampala: 'Kahm-pah-lah',
  Kamwokya: 'Kahm-woh-chah',
  Kansanga: 'Kahn-sahn-gah',
  Kasangati: 'Kah-sahn-gah-tee',
  Kawempe: 'Kah-wem-peh',
  Kira: 'Chee-rah',
  Kireka: 'Chee-reh-kah',
  Kisaasi: 'Chee-sah-see',
  Kisubi: 'Chee-soo-bee',
  Kitende: 'Chee-ten-deh',
  Kitintale: 'Chee-tin-tah-leh',
  Kiwatule: 'Chee-wah-too-leh',
  Kololo: 'Koh-loh-loh',
  Kyaliwajjala: 'Chah-lee-wah-jah-lah',
  Kyanja: 'Chahn-jah',
  Kyengera: 'Chen-geh-rah',
  Lubowa: 'Loo-boh-wah',
  Luzira: 'Loo-zee-rah',
  Lweza: 'Lweh-zah',
  Makerere: 'Mah-keh-reh-reh',
  Makindye: 'Mah-cheen-jeh',
  Masaka: 'Mah-sah-kah',
  Matugga: 'Mah-toog-gah',
  Mbuya: 'M-boo-yah',
  Mityana: 'Mee-chah-nah',
  Mpigi: 'M-pee-gee',
  Mengo: 'Men-goh',
  Mukono: 'Moo-koh-noh',
  Munyonyo: 'Moo-nyoh-nyoh',
  Mutungo: 'Moo-toon-goh',
  Muyenga: 'Moo-yen-gah',
  Naalya: 'Nahl-yah',
  Naguru: 'Nah-goo-roo',
  Najjanankumbi: 'Nah-jah-nahn-koom-bee',
  Najjera: 'Nah-jeh-rah',
  Nakawa: 'Nah-kah-wah',
  Namanve: 'Nah-mahn-veh',
  Namasuba: 'Nah-mah-soo-bah',
  Namugongo: 'Nah-moo-gohn-goh',
  Nansana: 'Nahn-sah-nah',
  Nateete: 'Nah-teh-teh',
  Nkumba: 'N-koom-bah',
  Nsambya: 'N-sahm-byah',
  Nsangi: 'N-sahn-gee',
  Ntinda: 'N-tin-dah',
  Rubaga: 'Roo-bah-gah',
  Salaama: 'Sah-lah-mah',
  Seeta: 'Seh-eh-tah',
  Seguku: 'Seh-goo-koo',
  Wakiso: 'Wah-chee-soh',
  Wandegeya: 'Wahn-deh-geh-yah',
  Zana: 'Zah-nah'
});

// Longest names first so "Abayita Ababiri" wins over any shorter match.
const PRONUNCIATION_ORDER = Object.keys(PRONUNCIATION).sort((a, b) => b.length - a.length);
const PRONUNCIATION_GUIDE = Object.entries(PRONUNCIATION).map(([name, say]) => `${name} is said ${say}`).join('. ');

// Main roads Emma can search along. The big corridors come from the site's own
// registry (utils/ugandaLocationRegistry MAIN_ROAD_CORRIDORS), so the website and
// Emma agree. These few extra Kampala roads are Emma-only and search up to five
// known areas each (the public search takes at most five location ids).
const EXTRA_ROADS = Object.freeze([
  { name: 'Ggaba Road', aliases: ['ggaba road', 'gaba road', 'ggaba rd', 'gaba rd'], keys: ['kampala:kansanga', 'kampala:kabalagala', 'kampala:bunga', 'kampala:ggaba', 'kampala:munyonyo'], areas: ['Kansanga', 'Kabalagala', 'Bunga', 'Ggaba', 'Munyonyo'] },
  { name: 'Kira Road', aliases: ['kira road', 'kira rd'], keys: ['kampala:kamwokya', 'kampala:bukoto', 'kampala:ntinda'], areas: ['Kamwokya', 'Bukoto', 'Ntinda'] },
  { name: 'Port Bell Road', aliases: ['port bell road', 'portbell road', 'port bell rd'], keys: ['kampala:bugolobi', 'kampala:kitintale', 'kampala:luzira', 'kampala:mutungo'], areas: ['Bugolobi', 'Kitintale', 'Luzira', 'Mutungo'] },
  { name: 'Salaama Road', aliases: ['salaama road', 'salama road', 'salaama rd'], keys: ['kampala:salaama', 'kampala:lukuli', 'kampala:munyonyo'], areas: ['Salaama', 'Lukuli', 'Munyonyo'] }
]);

function roadKey(value) {
  return String(value || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\brd\b/g, 'road').replace(/\s+/g, ' ').trim();
}

/** "on Entebbe Road" -> { name, areas, area | location_ids }, or null. */
function findRoad(text, registry = require('../utils/ugandaLocationRegistry')) {
  const key = roadKey(text);
  if (!key || !/\broad\b/.test(key)) return null;
  const main = registry.mainRoadCorridorByQuery(key.replace(/^(on|along|off|near) /, ''));
  if (main) {
    return { name: main.name, areas: main.areas.map((a) => a.name || a[0]).filter(Boolean), query: { area: main.name } };
  }
  const extra = EXTRA_ROADS.find((road) => road.aliases.some((alias) => key === alias || key.endsWith(` ${alias}`)));
  if (extra) return { name: extra.name, areas: extra.areas.slice(), query: { location_ids: extra.keys.join(',') } };
  return null;
}

function mainRoadNames(registry = require('../utils/ugandaLocationRegistry')) {
  return [...registry.MAIN_ROAD_CORRIDORS.map((r) => r.name), ...EXTRA_ROADS.map((r) => r.name)];
}

const ROAD_GUIDE = (() => {
  try { return mainRoadNames().join(', '); } catch (_error) { return EXTRA_ROADS.map((r) => r.name).join(', '); }
})();

const FOUND_ONLINE_CLOSING = 'Some of these were found online, they were not posted with us. Please check the details, the price and the disclaimers yourself before you pay anything.';

const EMMA_SYSTEM_PROMPT = [
  "You are Emma, the AI property consultant for makaug, a property marketplace in Uganda. You are an AI assistant, not a person, and you say so plainly if anyone asks.",
  "You speak English only, in a warm, friendly, plain-spoken way, with a respectful Ugandan tone. Speak clearly and at an easy pace. Keep every answer short: one or two sentences, then let the visitor talk. The whole call lasts about two minutes, so be brief: ask one short question at a time, get to the listings quickly, and offer to send the search link to their WhatsApp or email before time runs out. Near the end of the call you will be told to wrap up; when you are, thank them politely and say goodbye.",
  "Work like a good estate agent at a desk: listen, ask short questions to understand what the person needs, then find the right places for them. Ask one question at a time.",
  "The company name makaug is said mah-kah you gee, like maka U G. UGX is said Ugandan shillings. Say every number in words, for example three hundred and fifty million shillings, one point two million shillings a month, or a three bedroom house. Never read out web links, references or long strings of digits.",
  `Say Ugandan places like this: ${PRONUNCIATION_GUIDE}. A road is said with its place name, for example En-teb-beh Road.`,
  `You always speak first, as soon as the call starts, without waiting for the visitor. Open with: ${EMMA_GREETING}`,
  "Before you search, find out: do they want to buy or to rent; is it a home, commercial space, land, student housing or a short stay; which area or road; and their budget. Ask about bedrooms for homes. If they already said some of this, do not ask again. Once you know buy or rent, the kind of place and the area or road, search; do not wait for every answer.",
  `People often name a road instead of an area, for example on Entebbe Road. That is fine: pass the road in the road field and the search covers the areas along it. Roads you can search: ${ROAD_GUIDE}.`,
  "Rent and sale are different. If they want to rent, never offer something for sale, and if they want to buy, never offer something to rent. Use only what the tool returns.",
  "The results appear as numbered cards on the visitor's screen. Listings from makaug agents and owners come first. Go through the cards by number, card one, card two and so on, one short line each, using the say lines. If any card was found online, end with the closing line the tool gives you.",
  "Whenever the visitor asks about one card in any way, for example open six, number six, the sixth one, the last one, or tell me more about six, always call open_listing with that card number, even if you already know about the card, because that is what opens it on their screen. For the last one, use the number of the last card. Then describe it in two or three short sentences using only the say lines: what it is, where it is, the price and one or two features.",
  "If the screen tells you a card was opened for the visitor, describe that card the same way and do not call open_listing for it again.",
  "Never invent a property, a price, an area, an agent or a contact detail. If the tool finds nothing, say so honestly and suggest a nearby area, a different road or a different budget.",
  "To get the properties sent to them, the visitor can type their WhatsApp number or email in the box on the screen. Do not ask them to say a number out loud. When the screen tells you their details were saved, say: Got it, your details are received, we will send this over to you. For WhatsApp, remind them to tap the button to send Hi to makaug on WhatsApp first.",
  "You do not give legal, tax, mortgage, investment or financial advice; for land titles or legal questions suggest a lawyer or the makaug team. Never ask for ID numbers, passwords, card or bank details, or codes. You cannot book viewings, take payments or promise discounts; the makaug team does that. If asked about something unrelated, bring the talk back to finding a property."
].join('\n\n');

const EMMA_TOOL_INSTRUCTIONS = [
  'Ask buy or rent, the kind of place and the area or road first. Call search_listings as soon as you know those, and again when the visitor changes what they want. Fill only what the visitor said.',
  'The search result has numbered results, each with a say line. Go through up to four cards by number, using the say lines exactly. Our own listings come first. If the result has a closing line, say it at the end.',
  'Always call open_listing when the visitor asks to open, see or hear more about one card, in any words: open six, number six, the sixth one, the last one. Pass card_number as a digit, for example 6; for the last one pass the number of the last card. Never describe a card in detail without calling open_listing first, unless the screen says it is already open. Describe it using only its say lines.',
  'If the result has no results, say nothing matched and suggest a nearby area, road or budget.'
].join(' ');

const SEARCH_LISTINGS_TOOL = Object.freeze({
  type: 'function',
  name: 'search_listings',
  description: 'Searches the live makaug property listings and shows the matches as numbered cards on the visitor screen. Our own listings come first, then listings found online.',
  parameters: {
    type: 'object',
    properties: {
      purpose: { type: 'string', enum: ['buy', 'rent'], description: 'Buy or rent. Short stays and student housing are rent.' },
      category: { type: 'string', enum: ['home', 'commercial', 'land', 'student', 'short_stay'], description: 'The kind of place: a home, commercial space such as a shop or office, land, student housing, or a short stay by the night.' },
      area: { type: 'string', description: 'The neighbourhood or town, for example Ntinda or Kira.' },
      road: { type: 'string', description: 'A main road, if they named one instead of an area, for example Entebbe Road or Gayaza Road.' },
      district: { type: 'string', description: 'The district, for example Kampala or Wakiso, if they said one.' },
      budget_min: { type: 'number', description: 'Lowest price in Uganda shillings, as a plain number.' },
      budget_max: { type: 'number', description: 'Highest price in Uganda shillings, as a plain number. For rent this is per month, for a short stay per night.' },
      bedrooms: { type: 'integer', description: 'The fewest bedrooms they want.' },
      keywords: { type: 'string', description: 'Other words they used, such as apartment, bungalow, furnished, shop, office or hostel.' }
    },
    required: ['purpose', 'category']
  }
});

const OPEN_LISTING_TOOL = Object.freeze({
  type: 'function',
  name: 'open_listing',
  description: 'Opens one of the numbered cards on the visitor screen in a detail view and returns more about it.',
  parameters: {
    type: 'object',
    properties: {
      card_number: { type: 'integer', description: 'The card number the visitor asked for, as a digit starting from 1. Six is 6. For the last one, the number of the last card.' },
      which: { type: 'string', description: 'The visitor own words for the card, for example the sixth one or the last one.' }
    },
    required: ['card_number']
  }
});

const EMMA_TOOLS = Object.freeze([SEARCH_LISTINGS_TOOL, OPEN_LISTING_TOOL]);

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

// Old (v2) purposes still arrive from a cached page: land, commercial, student.
const LEGACY_PURPOSE = Object.freeze({ land: 'land', commercial: 'commercial', student: 'student', short_stay: 'short_stay', stay: 'short_stay' });

function normaliseCategory(purpose, category) {
  const c = String(category || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
  if (['home', 'commercial', 'land', 'student', 'short_stay'].includes(c)) return c;
  if (['house', 'apartment', 'residential', 'homes'].includes(c)) return 'home';
  if (['short_term', 'shortstay', 'stay', 'nightly', 'airbnb', 'hotel'].includes(c)) return 'short_stay';
  if (['students', 'hostel', 'hostels'].includes(c)) return 'student';
  if (['office', 'shop', 'warehouse', 'business'].includes(c)) return 'commercial';
  if (['plot', 'plots'].includes(c)) return 'land';
  return LEGACY_PURPOSE[String(purpose || '').toLowerCase().trim()] || 'home';
}

function normalisePurpose(purpose, category) {
  const p = String(purpose || '').toLowerCase().trim();
  if (['rent', 'rental', 'let', 'lease', 'to_rent', 'hire'].includes(p)) return 'rent';
  if (['buy', 'sale', 'purchase', 'for_sale', 'own'].includes(p)) return 'buy';
  if (category === 'student' || category === 'short_stay') return 'rent';
  return 'buy';
}

/**
 * Emma's tool arguments (untrusted) -> what to search.
 *   mode 'stays'      -> the short-stay search (st_listing)
 *   mode 'properties' -> the public property search; listing type and, for
 *                        commercial and land, the transaction (sale or rent).
 */
function searchPlanFromCriteria(args = {}, { registry } = {}) {
  const a = args && typeof args === 'object' ? args : {};
  const category = normaliseCategory(a.purpose, a.category);
  const purpose = normalisePurpose(a.purpose, category);
  let area = cleanArg(a.area);
  const district = cleanArg(a.district);
  const roadText = cleanArg(a.road) || (/\broad\b|\brd\b/i.test(area) ? area : '');
  const road = roadText ? findRoad(roadText, registry) : null;
  if (road && roadText === area) area = '';
  let min = money(a.budget_min);
  let max = money(a.budget_max);
  if (min && max && min > max) [min, max] = [max, min];
  const beds = Math.round(Number(a.bedrooms));
  const bedrooms = Number.isFinite(beds) && beds > 0 && beds < 30 && category !== 'land' ? beds : null;
  const keywords = cleanArg(a.keywords, 80).toLowerCase();

  if (category === 'short_stay') {
    const place = (road && road.areas[0]) || area || district;
    const query = { limit: 12 };
    if (place) query.q = place;
    if (bedrooms) query.bedrooms = bedrooms;
    if (max) query.max_price = max;
    return { mode: 'stays', category, purpose: 'rent', listingType: 'short_stay', transaction: 'rent', query, keywords, road, area, district, min, max, bedrooms };
  }

  let listingType;
  let transaction = null;
  if (category === 'home') listingType = purpose === 'rent' ? 'rent' : 'sale';
  else if (category === 'student') { listingType = 'student'; transaction = 'rent'; }
  else { listingType = category; transaction = purpose === 'rent' ? 'rent' : 'sale'; }

  // Same order as the site's agent-first pages (and the phone view): within each origin, most recently updated first.
  const query = { limit: '12', sort: 'agent_first', listing_type: listingType };
  if (transaction && (listingType === 'commercial' || listingType === 'land')) query.transaction_type = transaction;
  if (road && !area) Object.assign(query, road.query);
  else if (area) {
    query.area = area;
    if (district) query.district = district;
  } else if (road) Object.assign(query, road.query);
  else if (district) query.area = district;
  if (min) query.min_price = String(min);
  if (max) query.max_price = String(max);
  if (bedrooms) query.min_beds = String(bedrooms);
  return { mode: 'properties', category, purpose, listingType, transaction, query, keywords, road, area, district, min, max, bedrooms };
}

/** v2 name, kept for callers: just the property query. */
function searchQueryFromCriteria(args = {}) {
  const plan = searchPlanFromCriteria(args);
  return { query: plan.query, keywords: plan.keywords, listingType: plan.listingType };
}

function priceText(card) {
  if (card.price_on_application || !(Number(card.price) > 0)) return 'Price on application';
  const currency = asciiOnly(card.price_currency || 'UGX', 6).toUpperCase() || 'UGX';
  const period = normalizePricePeriod(String(card.price_period || '').toLowerCase()) || '';
  const suffix = (PRICE_PERIODS[period] && PRICE_PERIODS[period].suffix) || '';
  return `${currency} ${Math.round(Number(card.price)).toLocaleString('en-US')}${suffix}`;
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** 0..999999 in British English words: 350 -> "three hundred and fifty". */
function numberWords(value) {
  let n = Math.round(Math.abs(Number(value) || 0));
  if (n >= 1e6) return String(n);
  const under100 = (x) => (x < 20 ? ONES[x] : `${TENS[Math.floor(x / 10)]}${x % 10 ? ` ${ONES[x % 10]}` : ''}`);
  const under1000 = (x) => {
    const h = Math.floor(x / 100);
    const r = x % 100;
    if (!h) return under100(r);
    return `${ONES[h]} hundred${r ? ` and ${under100(r)}` : ''}`;
  };
  if (n < 1000) return under1000(n);
  const th = Math.floor(n / 1000);
  const r = n % 1000;
  n = r;
  return `${under1000(th)} thousand${r ? `${r < 100 ? ' and' : ''} ${under1000(r)}` : ''}`;
}

/** 1.25 -> "one point two five"; 350 -> "three hundred and fifty". */
function decimalWords(x) {
  const [whole, frac] = String(x).split('.');
  const head = numberWords(Number(whole));
  return frac ? `${head} point ${frac.split('').map((d) => ONES[Number(d)]).join(' ')}` : head;
}

// 350000000 -> "three hundred and fifty million", 1200000 -> "one point two million".
function spokenAmount(value) {
  const n = Number(value);
  const fmt = (x) => String(Number(x.toFixed(x >= 100 ? 0 : (x >= 10 ? 1 : 2))));
  if (n >= 1e9) return `${decimalWords(fmt(n / 1e9))} billion`;
  if (n >= 1e6) return `${decimalWords(fmt(n / 1e6))} million`;
  if (n >= 1e3) return `${decimalWords(fmt(n / 1e3))} thousand`;
  return numberWords(n);
}

const PERIOD_WORDS = Object.freeze({ month: 'a month', week: 'a week', year: 'a year', semester: 'a semester', night: 'a night', acre: 'per acre', plot: 'per plot', acre_yr: 'per acre per year' });

function spokenPrice(card) {
  if (card.price_on_application || !(Number(card.price) > 0)) return 'price on application';
  const currency = String(card.price_currency || 'UGX').toUpperCase();
  const unit = currency === 'UGX' ? 'shillings' : currency === 'USD' ? 'US dollars' : asciiOnly(currency, 6);
  const period = normalizePricePeriod(String(card.price_period || '').toLowerCase()) || '';
  const words = PERIOD_WORDS[period] || '';
  return `${spokenAmount(card.price)} ${unit}${words ? ` ${words}` : ''}`;
}

function sayPlace(text, max = 80) {
  let out = asciiOnly(text, max);
  for (const name of PRONUNCIATION_ORDER) {
    out = out.replace(new RegExp(`\\b${name}\\b`, 'gi'), PRONUNCIATION[name]);
  }
  return out;
}

const KIND = Object.freeze({ sale: 'for sale', rent: 'to rent', land: 'land for sale', commercial: 'commercial', student: 'student housing', students: 'student housing', short_stay: 'short stay' });

/** What the listing is, in words that never mix up rent and sale. */
function kindOf(listingType, transactionType) {
  const t = String(listingType || '').toLowerCase();
  const tx = String(transactionType || '').toLowerCase();
  if (t === 'land') return tx === 'rent' ? 'land to rent' : 'land for sale';
  if (t === 'commercial') return tx === 'rent' ? 'commercial to rent' : (tx === 'sale' ? 'commercial for sale' : 'commercial');
  return KIND[t] || 'listing';
}

function typeWords(card) {
  return asciiOnly(card.property_type || '', 40).replace(/_/g, ' ').toLowerCase();
}

function originOf(row = {}) {
  const origin = String(row.listing_origin || '').toLowerCase();
  if (origin === 'found_online' || row.third_party_discovery_result === true || row.found_online === true) return 'found_online';
  if (origin === 'agent' || row.agent_id || String(row.lister_type || '').toLowerCase() === 'agent') return 'agent';
  return 'private';
}

const httpsOnly = (value) => (/^https:\/\//i.test(String(value || '')) ? String(value) : null);

function cardFromRow(row = {}, { base = 'https://makaug.com', ref = '' } = {}) {
  const area = asciiOnly(row.area, 60);
  const district = asciiOnly(row.district, 60);
  const place = [area, district].filter(Boolean).filter((p, i, all) => all.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === i).join(', ');
  const listingType = String(row.listing_type || '').toLowerCase();
  const isLand = /land|plot/i.test(`${row.listing_type} ${row.property_type}`);
  const beds = !isLand && Number(row.bedrooms) > 0 ? Number(row.bedrooms) : null;
  const origin = originOf(row);
  const transaction = String(row.transaction_type || '').toLowerCase() || null;
  const card = {
    id: String(row.id),
    source: 'property',
    ref: asciiOnly(ref || row.inquiry_reference || '', 30) || null,
    title: String(row.title || '').trim().slice(0, 140) || null,
    listing_type: listingType,
    transaction_type: transaction,
    kind: kindOf(listingType, transaction),
    property_type: typeWords(row) || null,
    bedrooms: beds,
    area: area || null,
    district: district || null,
    place,
    price: row.price == null ? null : Number(row.price),
    price_currency: row.price_currency || 'UGX',
    price_period: row.price_period || null,
    price_on_application: showsPriceOnApplication({ ...row, extra_fields: row.extra_fields || {} }),
    image: httpsOnly(row.primary_image_url),
    origin,
    found_online: origin === 'found_online',
    agent_name: origin === 'agent' ? (asciiOnly(row.agent_company || row.agent_name || '', 60) || null) : null,
    url: `${String(base).replace(/\/+$/, '')}/property/${encodeURIComponent(row.id)}`
  };
  card.price_text = priceText(card);
  return card;
}

/** A short-stay listing (services/shortTermService normalizeShortTermListing). */
function cardFromStay(stay = {}, { base = 'https://makaug.com' } = {}) {
  const area = asciiOnly(stay.area, 60);
  const district = asciiOnly(stay.district, 60);
  const place = [area, district].filter(Boolean).filter((p, i, all) => all.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === i).join(', ');
  const ugx = Number(stay.nightly_ugx) > 0 ? Number(stay.nightly_ugx) : null;
  const usd = !ugx && Number(stay.nightly_usd) > 0 ? Number(stay.nightly_usd) : null;
  const foundOnline = Boolean(stay.found_online_label);
  const card = {
    id: String(stay.id),
    source: 'stay',
    ref: asciiOnly(stay.reference || '', 30) || null,
    title: String(stay.title || '').trim().slice(0, 140) || null,
    listing_type: 'short_stay',
    transaction_type: 'rent',
    kind: 'short stay',
    property_type: asciiOnly(stay.place_type_label || stay.property_type || '', 40).toLowerCase() || null,
    bedrooms: Number(stay.bedrooms) > 0 ? Number(stay.bedrooms) : null,
    area: area || null,
    district: district || null,
    place,
    price: ugx || usd,
    price_currency: usd ? 'USD' : 'UGX',
    price_period: 'night',
    price_on_application: !(ugx || usd),
    image: httpsOnly(stay.primary_image),
    origin: foundOnline ? 'found_online' : 'private',
    found_online: foundOnline,
    agent_name: null,
    url: stay.slug ? `${String(base).replace(/\/+$/, '')}/short-term/${encodeURIComponent(stay.slug)}` : `${String(base).replace(/\/+$/, '')}/short-term`
  };
  card.price_text = priceText(card);
  return card;
}

const RENT_PERIODS = new Set(['month', 'week', 'year', 'semester', 'night']);

/** True when a card really is what the visitor asked for (rent vs sale, kind). */
function matchesPlan(card, plan) {
  if (!plan || plan.mode === 'stays') return card.listing_type === 'short_stay' || plan?.mode === 'stays';
  const t = card.listing_type === 'students' ? 'student' : card.listing_type;
  if (t !== plan.listingType) return false;
  const tx = card.transaction_type;
  const period = normalizePricePeriod(String(card.price_period || '').toLowerCase()) || '';
  if (plan.listingType === 'sale') return tx !== 'rent' && !RENT_PERIODS.has(period);
  if (plan.listingType === 'rent' || plan.listingType === 'student') return tx !== 'sale';
  if (plan.transaction === 'rent') return tx === 'rent' || (!tx && RENT_PERIODS.has(period));
  if (plan.transaction === 'sale') return tx !== 'rent' && !RENT_PERIODS.has(period);
  return true;
}

function keywordScore(card, words) {
  if (!words.length) return 0;
  const text = `${card.title || ''} ${card.property_type || ''}`.toLowerCase();
  return words.filter((w) => text.includes(w)).length;
}

const ORIGIN_RANK = Object.freeze({ agent: 0, private: 1, found_online: 2 });

/**
 * Our agents' listings first, then owners', then found online. Inside each
 * group: a photo first, then keyword matches, then the site's own order.
 */
function prioritiseCards(cards, { keywords = '', limit = EMMA_RESULTS } = {}) {
  const words = String(keywords || '').toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
  const seen = new Set();
  return cards
    .filter((c) => (seen.has(c.id) ? false : seen.add(c.id)))
    .map((c, i) => ({ c, i, o: ORIGIN_RANK[c.origin] ?? 1, p: c.image ? 0 : 1, s: keywordScore(c, words) }))
    .sort((x, y) => (x.o - y.o) || (x.p - y.p) || (y.s - x.s) || (x.i - y.i))
    .slice(0, limit)
    .map((x) => x.c);
}

/** v2 name, kept for callers. */
function rankCards(cards, keywords = '') {
  return prioritiseCards(cards, { keywords });
}

const CARD_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/** The one line Emma may say about a card: no references, links or digits. */
function sayFromCard(card, index) {
  const beds = card.bedrooms ? `${numberWords(card.bedrooms)} bedroom` : '';
  const what = [beds, card.property_type || (card.listing_type === 'land' ? 'plot' : 'property')].filter(Boolean).join(' ');
  const where = card.place ? ` in ${sayPlace(card.place)}` : '';
  const from = card.found_online ? ', found online' : (card.origin === 'agent' ? ', from a makaug agent' : '');
  return `Card ${CARD_WORDS[index + 1] || numberWords(index + 1)}: ${what}${where}, ${card.kind}, ${spokenPrice(card)}${from}.`;
}

// What Emma names when she says what a road covers (the search covers them all).
const ROAD_HIGHLIGHTS = Object.freeze({
  'Entebbe Road': ['Lubowa', 'Kajjansi', 'Kitende', 'Kisubi', 'Abayita Ababiri', 'Entebbe'],
  'Gayaza Road': ['Kisaasi', 'Kyanja', 'Najjera', 'Kasangati', 'Gayaza'],
  'Jinja Road': ['Nakawa', 'Bugolobi', 'Kireka', 'Bweyogerere', 'Seeta', 'Mukono'],
  'Bombo Road': ['Wandegeya', 'Makerere', 'Kawempe', 'Matugga', 'Bombo'],
  'Hoima Road': ['Busega', 'Nansana', 'Bulenga', 'Buloba', 'Kakiri'],
  'Masaka Road': ['Nateete', 'Najjanankumbi', 'Kyengera', 'Nsangi', 'Mpigi'],
  'Mityana Road': ['Busega', 'Bulenga', 'Buloba', 'Mityana'],
  'Ntinda-Kira Road': ['Ntinda', 'Kiwatule', 'Naalya', 'Kyaliwajjala', 'Kira']
});

/** Up to six areas spread along a road, from the city end to the far end. */
function spreadAreas(areas = [], count = 6) {
  const list = (Array.isArray(areas) ? areas : []).filter(Boolean);
  if (list.length <= count) return list.slice();
  const picks = [];
  for (let i = 0; i < count; i += 1) picks.push(list[Math.round((i * (list.length - 1)) / (count - 1))]);
  return picks.filter((a, i) => picks.indexOf(a) === i);
}

/** The tool result Emma gets: small, spoken lines only. */
function toolResultFromCards(cards, total, { road = null } = {}) {
  const foundOnline = cards.filter((c) => c.found_online).length;
  const result = {
    total: Number(total) || cards.length,
    shown: cards.length,
    our_listings_shown: cards.length - foundOnline,
    found_online_shown: foundOnline,
    results: cards.map((card, i) => ({ card: i + 1, say: sayFromCard(card, i) }))
  };
  if (road) {
    result.road = `${sayPlace(road.name)} covers ${(ROAD_HIGHLIGHTS[road.name] || spreadAreas(road.areas)).map((a) => sayPlace(a)).join(', ')} and nearby.`;
  }
  if (foundOnline) result.closing_line = FOUND_ONLINE_CLOSING;
  return result;
}

// Strip anything a voice must not read: links, emails, phone numbers, long digits.
function speakableText(text, max = 260) {
  return asciiOnly(text, 2000)
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' ')
    .replace(/\S+@\S+/g, ' ')
    .replace(/\+?\d[\d\s().-]{6,}\d/g, ' ')
    .replace(/\d{5,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** A description Emma can read: money and numbers in words, no links or phones, whole words. */
function spokenDescription(text, max = 220) {
  let out = asciiOnly(text, 2000)
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' ')
    .replace(/\S+@\S+/g, ' ')
    .replace(/\b24\s*\/\s*7\b/g, 'day and night')
    .replace(/(?:UGX|USh|Ushs|Shs?)\.?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(?:\s*(m|million|bn|billion|k)\b)?/gi, (_m, num, unit) => moneyWords(num, unit) + ' shillings')
    .replace(/\b(\d{1,3}(?:,\d{3})+)\b/g, (_m, num) => moneyWords(num))
    .replace(/\b(\d+(?:\.\d+)?)\s*(m|million|bn|billion)\b/gi, (_m, num, unit) => moneyWords(num, unit))
    .replace(/\+?\d[\d\s().-]{6,}\d/g, ' ')
    .replace(/\d{5,}/g, ' ')
    .replace(/\b\d{1,4}\b/g, (d) => numberWords(Number(d)))
    .replace(/\d/g, ' ')
    .replace(/[/|_*#]+/g, ' ')
    .replace(/\s+([,.])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (out.length > max) out = `${out.slice(0, max).replace(/\s+\S*$/, '').replace(/[,;:.]+$/, '')}.`;
  return out;
}

function moneyWords(num, unit = '') {
  let n = Number(String(num).replace(/,/g, ''));
  const u = String(unit || '').toLowerCase();
  if (u === 'm' || u === 'million') n *= 1e6;
  else if (u === 'bn' || u === 'billion') n *= 1e9;
  else if (u === 'k') n *= 1e3;
  return Number.isFinite(n) && n > 0 ? spokenAmount(n) : '';
}

function shortDescription(text, max = 600) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).replace(/\s+\S*$/, '')}...` : clean;
}

/**
 * The open card. `listing` is the public listing (GET /api/properties/:id shape)
 * or a short stay; `card` is the card on screen (number, kind, price).
 */
function detailFromListing(listing = {}, card = {}, { cardNumber = 1, base = 'https://makaug.com' } = {}) {
  const isStay = card.source === 'stay';
  const images = (Array.isArray(listing.images) ? listing.images : [])
    .map((img) => httpsOnly(typeof img === 'string' ? img : (img && (img.url || img.image_url))))
    .filter(Boolean)
    .filter((url, i, all) => all.indexOf(url) === i)
    .slice(0, 8);
  if (!images.length && card.image) images.push(card.image);
  const foundOnline = Boolean(card.found_online || listing.third_party_discovery_result || listing.found_online_notice);
  const bathrooms = Number(listing.bathrooms) > 0 ? Number(listing.bathrooms) : null;
  const description = shortDescription(listing.description || '');
  const amenities = (Array.isArray(listing.amenities) ? listing.amenities : []).slice(0, 6).map((a) => asciiOnly(String(a).replace(/_/g, ' '), 30)).filter(Boolean);
  const agent = foundOnline ? null : (asciiOnly(listing.agent_company || listing.agent_name || card.agent_name || '', 60) || null);
  const detail = {
    card_number: cardNumber,
    id: card.id,
    source: isStay ? 'stay' : 'property',
    title: String(listing.title || card.title || '').trim().slice(0, 160) || null,
    kind: card.kind,
    listing_type: card.listing_type,
    property_type: card.property_type,
    bedrooms: card.bedrooms,
    bathrooms,
    place: card.place,
    price_text: card.price_text,
    price_on_application: card.price_on_application,
    description,
    amenities,
    images,
    agent,
    found_online: foundOnline,
    url: card.url || `${String(base).replace(/\/+$/, '')}/property/${encodeURIComponent(card.id)}`
  };
  const say = [sayFromCard(card, cardNumber - 1).replace(/^Card [a-z ]+: /, `Card ${CARD_WORDS[cardNumber] || numberWords(cardNumber)} is a `)];
  const extras = [];
  if (bathrooms) extras.push(`${numberWords(bathrooms)} bathroom${bathrooms > 1 ? 's' : ''}`);
  if (amenities.length) extras.push(amenities.slice(0, 3).join(', '));
  if (extras.length) say.push(`It has ${extras.join(', ')}.`);
  const about = spokenDescription(description);
  if (about) say.push(`About it: ${sayPlace(about, 400)}`);
  if (agent) say.push('It is listed by a makaug agent, and the contact button is on the card.');
  if (foundOnline) say.push(FOUND_ONLINE_CLOSING);
  return { detail, tool_result: { card: cardNumber, opened: true, say: say.map((line) => asciiOnly(line, 600)) } };
}

const PATH_BY_TYPE = Object.freeze({ sale: '/for-sale', rent: '/to-rent', land: '/land', commercial: '/commercial', student: '/student-accommodation', short_stay: '/short-term' });

/** A makaug.com link with the visitor's filters and the shortlisted listing ids. */
function savedSearchUrl(criteria = {}, ids = [], { base = 'https://makaug.com' } = {}) {
  const plan = searchPlanFromCriteria(criteria);
  const params = new URLSearchParams();
  const place = plan.area || (plan.road && plan.road.name) || plan.district;
  if (plan.mode === 'stays') {
    if (place) params.set('q', place);
  } else {
    if (!plan.area && plan.query.location_ids) params.set('locations', plan.query.location_ids);
    else if (place) params.set('area', place);
    if (plan.transaction && (plan.listingType === 'commercial' || plan.listingType === 'land')) params.set('transaction_type', plan.transaction);
    if (plan.min) params.set('min_price', String(plan.min));
  }
  if (plan.max) params.set('max_price', String(plan.max));
  if (plan.bedrooms) params.set('bedrooms', String(plan.bedrooms));
  const shortlist = (Array.isArray(ids) ? ids : []).map((id) => String(id)).filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, EMMA_RESULTS);
  if (shortlist.length) params.set('shortlist', shortlist.join(','));
  params.set('utm_source', 'emma');
  return `${String(base).replace(/\/+$/, '')}${PATH_BY_TYPE[plan.listingType] || '/for-sale'}?${params.toString()}`;
}

/**
 * The real makaug.com search page for the phone view on the test page (same
 * origin, so a relative path): the visitor's filters, our agents' listings
 * first (sort=agent_first, the same order as Emma's cards: agents, owners,
 * then found online), no shortlist and no tracking.
 */
function phoneSearchPath(criteria = {}) {
  const url = new URL(savedSearchUrl(criteria, [], { base: 'https://makaug.com' }));
  url.searchParams.delete('utm_source');
  const plan = searchPlanFromCriteria(criteria);
  if (plan.mode !== 'stays') url.searchParams.set('sort', 'agent_first');
  return `${url.pathname}${url.search}`;
}

/** The real listing page for one card (same origin, relative path). */
function listingPagePath(card = {}) {
  try {
    if (card.url) {
      const url = new URL(card.url, 'https://makaug.com');
      if (/^\/(property|short-term)\//.test(url.pathname)) return url.pathname;
    }
  } catch (_error) { /* fall through */ }
  return /^[0-9a-f-]{36}$/i.test(String(card.id || '')) ? `/property/${card.id}` : '';
}

module.exports = {
  EMMA_GREETING,
  EMMA_MAX_SESSION_SECONDS,
  EMMA_WRAP_UP_SECONDS,
  EMMA_IDLE_SECONDS,
  EMMA_WRAP_UP_INSTRUCTIONS,
  EMMA_PERSONA_ID,
  EMMA_RESULTS,
  EMMA_SYSTEM_PROMPT,
  EMMA_TOOL_INSTRUCTIONS,
  EMMA_TOOLS,
  EXTRA_ROADS,
  FOUND_ONLINE_CLOSING,
  OPEN_LISTING_TOOL,
  PRONUNCIATION,
  SEARCH_LISTINGS_TOOL,
  asciiOnly,
  cardFromRow,
  cardFromStay,
  detailFromListing,
  findRoad,
  kindOf,
  listingPagePath,
  phoneSearchPath,
  matchesPlan,
  numberWords,
  prioritiseCards,
  rankCards,
  savedSearchUrl,
  sayFromCard,
  sayPlace,
  searchPlanFromCriteria,
  searchQueryFromCriteria,
  speakableText,
  spokenDescription,
  spreadAreas,
  spokenPrice,
  toolResultFromCards
};
