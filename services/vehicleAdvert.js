'use strict';

/**
 * Cars, motorbikes, aircraft and boats are not property (23 Dec 2026).
 *
 * 22 Dec 2026, 21:31 to 21:40 in Kampala: a new agent sent two cars, "1.5cc",
 * "2010", "UBS", nine photos, "30m", "It is for sale", "Masanafu", then a
 * second one, "34m Year 2012", "Kireka Sentema road". Both were saved as
 * "Property for sale in Masanafu" and "Property for sale in Kireka", and the
 * car photos were kept private as if they were title deeds. The same day
 * another agent forwarded "🚁 FOR SALE: 1982 BELL 206B … $510,000", saved as
 * a 24-bed house in "Easa", and that night a dealer's whole car list: two
 * Toyota Hiluxes ("Model 2021 at 65m only"), a Sienta, "2.4cc installments
 * allowed" and twenty prices on their own. One Hilux's words went live on a
 * house in Garuga: "Model 2021 available at 65 million UGX".
 *
 * read() says whether words are a vehicle's advert. Two kinds of signs:
 * strong ones only a vehicle advert has (a make or model, an engine size, a
 * number plate, an aircraft, a motorbike, a boat, words like mileage or
 * double cabin, "Model 2021"), and the words of a property (house, plot,
 * acres, bedrooms…). One strong sign with no property words is a vehicle;
 * a property advert that names a make ("next to the Toyota showroom") needs
 * two kinds of strong sign before it is taken for one. Never a sign on its
 * own: "boda" (a boda fare is a distance), "Crown" and "Noah" (names), "Wish",
 * "Fit" and "Civic" (words).
 *
 * Trees sold without the land they stand on (kind 'trees') are not property
 * either. 30 Dec 2026: "MATURE PINE TREES … Selling at shs 9.5m per acre …
 * Only selling trees not Land" was taken for 408 acres of land; two adverts
 * like it had gone up the week before. Only when the advert says so itself.
 *
 * fragmentLike() is the rest of such an advert sent in pieces: a price, a
 * year, "It is for sale", a place on its own, "money needed". Never a
 * question, never anything with a property word in it.
 */

const MAKES = [
  'toyota', 'hilux', 'hi\\s?lux', 'prado', 'land\\s?cruiser', 'harrier', 'premio', 'allion', 'fielder', 'corolla',
  'camry', 'ipsum', 'spacio', 'vitz', 'rav\\s?-?4', 'kluger', 'mark\\s?x', 'mark\\s?ii', 'probox', 'succeed', 'hiace',
  'sienta', 'passo', 'ractis', 'rumion', 'belta', 'axio', 'raum', 'alphard', 'voxy', 'estima', 'fortuner', 'tundra',
  'tacoma', 'vanguard', 'avensis', 'caldina', 'runx', 'isis', 'porte', 'nissan', 'x-?trail', 'navara', 'caravan',
  'subaru', 'forester', 'impreza', 'mercedes', 'benz', 'bmw', 'audi', 'volkswagen', 'vw\\s?(?:golf|polo|passat|tiguan)',
  'honda\\s?(?:crv|cr-v|fit|civic|accord|stream|odyssey|vezel|xl\\d*)', 'mazda', 'demio', 'axela', 'atenza',
  'mitsubishi', 'pajero', 'outlander', 'isuzu', 'fuso', 'canter', 'scania', 'suzuki', 'escudo', 'hyundai', 'kia',
  'ford\\s?(?:ranger|everest|f-?150|transit)', 'range\\s?rover', 'land\\s?rover', 'lexus', 'jeep', 'daihatsu',
  'volvo\\s?(?:xc\\d+|fh|fm)', 'peugeot', 'chevrolet', 'tata\\s?truck', 'sino\\s?truck', 'howo'
];
const MAKE_RE = new RegExp(`(?:^|[^a-z0-9])(?:${MAKES.join('|')})(?![a-z0-9])`, 'i');
const ENGINE_RE = /(?:^|[^a-z0-9.])\d(?:\.\d)?\s?cc\b|\b\d{3,4}\s?cc\b|\bengine\s*:?\s*\d(?:\.\d)?\s?(?:l|ltr|litres?|liters?)\b|\b\d(?:\.\d)\s?(?:l|ltr)\s+(?:engine|diesel|petrol|turbo)\b/i;
const CAR_WORDS_RE = /\b(?:mileage|odometer|transmission|chassis|log\s?book|number\s?plate|double\s?cabin|single\s?cabin|pick-?up\s+trucks?|4\s?wd|4x4|awd|airbags?|alloy\s?(?:rims|wheels)|km\s+(?:on\s+the\s+clock|driven)|kms\s+driven|(?:diesel|petrol|hybrid)\s+engine|fuel\s*:?\s*(?:diesel|petrol)|duty\s+(?:paid|free)\s+(?:car|vehicle)|car\s+for\s+sale|vehicle\s+for\s+sale|cars?\s+on\s+(?:quick\s+)?sale)\b/i;
const MODEL_YEAR_RE = /\b(?:model|make\s*\/\s*model)\s*:?\s*(?:19|20)\d{2}\b|\b(?:19|20)\d{2}\s+model\b/i;
const PLATE_RE = /\bU[A-Z]{2}\s?\d{3}\s?[A-Z]\b/;
const AIRCRAFT_RE = /🚁|✈|\b(?:helicopter|aircraft|airframe|cessna|bell\s?20\d[a-z]?|piper\s+(?:pa|cub)|rotor\s+time|engine\s+total\s+time)\b/i;
const MOTORBIKE_RE = /\b(?:motor\s?bike|motor\s?cycle|bajaj|tvs\s+(?:star|apache)|yamaha|scooter)\b/i;
const BOAT_RE = /\b(?:speed\s?boat|yacht|outboard\s+engine|fishing\s+boat|boat\s+for\s+sale|jet\s?ski)\b/i;

// Trees or timber on their own, and the advert saying the land is not for sale.
const TREES = '(?:trees?|pines?|eucalyptus|timber|logs?|poles)';
const TREES_ONLY_RE = [
  new RegExp(`\\b(?:only\\s+sell(?:ing)?|sell(?:ing)?\\s+only|only\\s+for\\s+sale\\s+(?:are|is))\\s+(?:the\\s+|these\\s+|mature\\s+|standing\\s+)*(?:pine\\s+|eucalyptus\\s+)?${TREES}\\b`, 'i'),
  new RegExp(`\\bsell(?:ing)?\\s+(?:the\\s+|these\\s+|mature\\s+|standing\\s+)*(?:pine\\s+|eucalyptus\\s+)?${TREES}\\s+only\\b`, 'i'),
  new RegExp(`\\b${TREES}\\s+(?:only\\s+(?:for|on)\\s+sale|(?:for|on)\\s+sale\\s+only)\\b`, 'i'),
  // "PINE TREES FOR CUTTING … 14 acres at 6m per acre" (12 Dec 2026).
  new RegExp(`\\b${TREES}\\s+(?:ready\\s+)?for\\s+(?:cutting|harvest(?:ing)?|felling)\\b`, 'i'),
  new RegExp(`\\b${TREES}\\b[^.\\n]{0,25}\\b(?:not|without|excluding|minus)\\s+(?:selling\\s+)?(?:the\\s+|its\\s+)?land\\b(?!\\s*-?\\s*lock)`, 'i'),
  new RegExp(`\\b${TREES}\\b[\\s\\S]{0,200}\\bland\\s+(?:itself\\s+)?(?:is\\s+)?not\\s+(?:for\\s+sale|on\\s+sale|included|part\\s+of\\s+(?:it|the\\s+(?:sale|deal)))\\b`, 'i')
];
const TREES_AND_LAND_RE = /\b(?:not\s+only\s+(?:the\s+)?(?:pine\s+)?(?:trees|timber)|trees\s+and\s+(?:the\s+)?land|land\s+(?:and|with|plus)\s+(?:the\s+)?(?:pine\s+|eucalyptus\s+|mature\s+)*(?:trees|pines|eucalyptus|timber))\b/i;

function sellsOnlyTrees(text = '') {
  const words = normalize(text);
  if (!words || TREES_AND_LAND_RE.test(words)) return false;
  return TREES_ONLY_RE.some((re) => re.test(words));
}

// The words of a property. Any one of them and a single strong sign is not enough.
const PROPERTY_RE = /\b(?:house|houses|home|homes|bungalow|villa|mansion|apartments?|flats?|condos?|rooms?|bedrooms?|beds?|bed\s?rooms?|self[\s-]?contained|plots?|land|acres?|acers?|decimals?|hectares?|mailo|freehold|lease\s?hold|kibanja|title|titled|rentals?|shops?|offices?|warehouse|godown|stores?|hostels?|hotel|lodge|guest\s?house|school|church|building|storey|storied|estate|compound|farm|farmland|plantation|garden|sq\.?\s?(?:ft|feet|m)|square\s+(?:feet|metres|meters)|ft\s+by|\d+\s?x\s?\d+|\d+\s?by\s?\d+|units?|duplex|maisonette|town\s?house|commercial|residential|kitchen|toilet|bathroom|sitting\s?room|parking\s+for)\b/i;

const QUESTION_RE = /\?|^(?:why|what|how|when|where|who|which|is|are|can|could|do|does|did|will|would|should|have|has|please\s+(?:tell|explain|help))\b/i;

function normalize(text = '') {
  return String(text || '')
    .replace(/[*_~`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function signsIn(text = '') {
  const words = normalize(text);
  const strong = [];
  if (AIRCRAFT_RE.test(words)) strong.push('aircraft');
  if (BOAT_RE.test(words)) strong.push('boat');
  if (MOTORBIKE_RE.test(words)) strong.push('motorbike');
  if (MAKE_RE.test(words)) strong.push('make');
  if (ENGINE_RE.test(words)) strong.push('engine');
  if (CAR_WORDS_RE.test(words)) strong.push('car_words');
  if (MODEL_YEAR_RE.test(words)) strong.push('model_year');
  if (PLATE_RE.test(String(text || ''))) strong.push('plate');
  return { strong, property: PROPERTY_RE.test(words) };
}

function kindOf(strong = []) {
  if (strong.includes('aircraft')) return 'aircraft';
  if (strong.includes('boat')) return 'boat';
  if (strong.includes('motorbike')) return 'motorbike';
  return 'car';
}

/**
 * { vehicle, kind, signs }: `vehicle` means "not a property we list". It is
 * true for trees sold without the land, for one strong sign and no
 * property words, or for two kinds of strong sign whatever else is said.
 */
function read(text = '') {
  const words = normalize(text);
  if (!words) return { vehicle: false, kind: '', signs: [] };
  if (sellsOnlyTrees(words)) return { vehicle: true, kind: 'trees', signs: ['trees_only'], property: true };
  const { strong, property } = signsIn(words);
  const vehicle = strong.length >= 2 || (strong.length >= 1 && !property);
  return { vehicle, kind: vehicle ? kindOf(strong) : '', signs: strong, property };
}

function isVehicleAdvert(text = '') {
  return read(text).vehicle;
}

function hasPropertyWords(text = '') {
  return PROPERTY_RE.test(normalize(text));
}

/**
 * The rest of a vehicle advert sent in pieces: short, no property word, not a
 * question. "30m", "It is for sale", "Masanafu", "*7m* *Cash needed ASAP*".
 */
function fragmentLike(text = '') {
  const words = normalize(text);
  if (!words) return true;
  if (words.length > 160) return false;
  if (QUESTION_RE.test(words)) return false;
  return !PROPERTY_RE.test(words);
}

/** What the agent is told, once: kind, and what makaug lists instead. */
function notice(kind = 'car') {
  if (kind === 'trees') {
    return '🌲 That advert sells only the trees, not the land, so I have not saved it. makaug lists land and buildings: houses, land, rentals, shops, offices and short stays.\n\nIs the land for sale too? Send it again and say so, with the area and the price.';
  }
  const what = kind === 'aircraft' ? 'an aircraft'
    : kind === 'boat' ? 'a boat'
      : kind === 'motorbike' ? 'a motorbike'
        : 'a car';
  const icon = kind === 'aircraft' ? '🚁' : kind === 'boat' ? '🚤' : kind === 'motorbike' ? '🏍️' : '🚗';
  return `${icon} That looks like ${what}, not a property, so I have not saved it. makaug lists property only: houses, land, rentals, shops, offices and short stays.\n\nSend your properties the same way: photos or a video, with what it is, the area and the price.`;
}

const NOTICE_START = /^(?:(?:🚁|🚤|🏍️|🚗) That looks like (?:an aircraft|a boat|a motorbike|a car), not a property|🌲 That advert sells only the trees, not the land), so I have not saved it\./u;

module.exports = {
  read,
  isVehicleAdvert,
  hasPropertyWords,
  fragmentLike,
  notice,
  NOTICE_START,
  _signsIn: signsIn
};
