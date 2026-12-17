const COMMERCIAL_TRANSACTION_TYPES = Object.freeze(['rent', 'sale']);
const COMMERCIAL_PROPERTY_TYPES = Object.freeze([
  'office',
  'shop_retail',
  'warehouse_industrial',
  'commercial_land',
  'hospitality',
  'other'
]);

// Public labels for stored enum values (API titles showed "shop_retail in Kampala").
const COMMERCIAL_PROPERTY_TYPE_LABELS = Object.freeze({
  office: 'Office',
  shop_retail: 'Shop / retail space',
  warehouse_industrial: 'Warehouse / industrial',
  commercial_land: 'Commercial land',
  hospitality: 'Hospitality property',
  other: 'Commercial property'
});

function humanPropertyTypeLabel(value = '') {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return '';
  const key = raw.toLowerCase();
  if (COMMERCIAL_PROPERTY_TYPE_LABELS[key]) return COMMERCIAL_PROPERTY_TYPE_LABELS[key];
  if (!/_/.test(raw)) return raw;
  const spaced = raw.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function compactText(...values) {
  return values
    .flat(Infinity)
    .filter((value) => value !== undefined && value !== null)
    .map((value) => String(value).trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeCommercialTransactionType(value, options = {}) {
  const explicit = compactText(value).toLowerCase().replace(/[\s-]+/g, '_');
  const aliases = {
    rent: 'rent',
    rental: 'rent',
    lease: 'rent',
    let: 'rent',
    to_let: 'rent',
    for_rent: 'rent',
    sale: 'sale',
    sell: 'sale',
    selling: 'sale',
    buy: 'sale',
    for_sale: 'sale'
  };
  if (aliases[explicit]) return aliases[explicit];

  const text = compactText(options.text, options.title, options.description).toLowerCase();
  if (/\b(for sale|on sale|available for sale|selling|purchase)\b/.test(text)) return 'sale';
  if (/\b(for rent|to rent|to let|for lease|available to rent|rental)\b/.test(text)) return 'rent';

  const period = compactText(options.pricePeriod, options.price_period).toLowerCase().replace(/[\s-]+/g, '_');
  if (['month', 'monthly', 'mo', 'per_month', 'week', 'weekly', 'per_week', 'night', 'daily'].includes(period)) return 'rent';
  if (['once', 'one_off', 'total', 'sale', 'cash', 'plot', 'acre'].includes(period)) return 'sale';
  return '';
}

function normalizeListingPricePeriod(value, options = {}) {
  const listingType = compactText(options.listingType, options.listing_type)
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  const text = compactText(options.text, options.title, options.description).toLowerCase();

  // Source wording is stronger evidence than a period guessed from the source
  // registry category. Check sale first because "rental property for sale"
  // describes an income-producing asset sale, not a monthly rental.
  if (/\b(for sale|on sale|available for sale|selling|purchase|asking price)\b/.test(text)) return 'once';
  if (/\b(for rent|to rent|to let|for lease|available to rent|monthly rent|per month)\b|\/(?:month|mo)\b/.test(text)) return 'month';

  const explicit = compactText(value).toLowerCase().replace(/[\s-]+/g, '_');
  const recurring = {
    month: 'month',
    monthly: 'month',
    mo: 'month',
    per_month: 'month',
    week: 'week',
    weekly: 'week',
    per_week: 'week',
    night: 'night',
    nightly: 'night',
    day: 'day',
    daily: 'day',
    semester: 'sem',
    sem: 'sem',
    term: 'sem'
  };
  const oneOff = {
    once: 'once',
    one_off: 'once',
    total: 'once',
    sale: 'once',
    cash: 'once',
    plot: 'once',
    acre: 'once'
  };
  if (recurring[explicit]) return recurring[explicit];
  if (oneOff[explicit]) return oneOff[explicit];
  if (listingType === 'sale' || listingType === 'land') return 'once';
  if (listingType === 'rent') return 'month';
  if (listingType === 'student' || listingType === 'students') return 'sem';
  return '';
}

function normalizeCommercialPropertyType(value, options = {}) {
  const explicit = compactText(value).toLowerCase().replace(/[\s/.-]+/g, '_');
  const aliases = {
    office: 'office',
    offices: 'office',
    office_space: 'office',
    retail: 'shop_retail',
    shop: 'shop_retail',
    shops: 'shop_retail',
    retail_shop: 'shop_retail',
    shop_retail: 'shop_retail',
    showroom: 'shop_retail',
    warehouse: 'warehouse_industrial',
    warehouses: 'warehouse_industrial',
    industrial: 'warehouse_industrial',
    industrial_space: 'warehouse_industrial',
    warehouse_industrial: 'warehouse_industrial',
    land: 'commercial_land',
    plot: 'commercial_land',
    commercial_plot: 'commercial_land',
    commercial_land: 'commercial_land',
    hospitality: 'hospitality',
    hotel: 'hospitality',
    leisure: 'hospitality',
    restaurant: 'hospitality',
    lodge: 'hospitality',
    other: 'other',
    commercial: 'other',
    commercial_space: 'other'
  };
  if (aliases[explicit] && !['commercial', 'commercial_space'].includes(explicit)) return aliases[explicit];

  const text = compactText(value, options.text, options.title, options.description).toLowerCase();
  if (/\b(commercial land|commercial plot)\b/.test(text)) return 'commercial_land';
  // "Commercial Building On Quick Sale … Seated On 35Decimals … Private Mailo
  // land title" (17 Dec 2026) was filed as commercial land, and the agent wrote
  // back "Commercial building not land". The plot under a building, and the
  // title to it, are not what is for sale.
  // A hotel on 50 decimals is a hotel (16 Dec 2026, Lumumba Avenue). A place
  // named as a landmark ("near Speke Resort") is not what is on offer.
  const plotWords = text.replace(/\b(?:private\s+)?(?:mailo\s+|freehold\s+|leasehold\s+)?land\s+titles?\b/g, ' ');
  const subjectText = plotWords.replace(/\b(?:near|opposite|next\s+to|behind|beside|close\s+to|adjacent\s+to|off|along)\s+[^,.;\n]{0,40}/g, ' ');
  const aBuilding = /\b(?:building|buildings|plaza|arcade|storey|storeyed|storied|floors|shopping (?:complex|centre|center|mall)|hotel|lodge|guest ?house|resort)\b/.test(subjectText);
  if (!aBuilding && /\b(land|plots?|acre|acres|decimal|decimals)\b/.test(plotWords)) return 'commercial_land';
  if (/\b(warehouse|industrial|factory|workshop|storage|depot|logistics|distribution centre|distribution center)\b/.test(text)) return 'warehouse_industrial';
  if (/\b(office|business centre|business center|coworking|co-working)\b/.test(text)) return 'office';
  if (/\b(hotel|hospitality|restaurant|lodge|guest house|guesthouse|leisure|bar|resort)\b/.test(text)) return 'hospitality';
  if (/\b(shop|retail|showroom|mall|store|boutique|market stall)\b/.test(text)) return 'shop_retail';
  if (/\b(commercial|business premises|business space)\b/.test(text)) return 'other';
  return '';
}

function commercialMisclassificationWarning(record = {}) {
  const listingType = compactText(record.listing_type, record.listingType, record.type).toLowerCase();
  if (listingType !== 'commercial') return '';
  const text = compactText(
    record.title,
    record.description,
    record.caption,
    record.source_title,
    record.source_text,
    record.source_visual_text
  ).toLowerCase();
  const hasDwelling = /\b(house|home|apartment|flat|villa|mansion|bungalow|bedroom|bedrooms)\b/.test(text);
  const hasCommercialSignal = /\b(office|shop|retail|warehouse|industrial|factory|commercial|showroom|hotel|hospitality|restaurant|business premises)\b/.test(text);
  if (hasDwelling && !hasCommercialSignal) {
    return 'Possible residential listing classified as commercial; confirm category before approval.';
  }
  return '';
}

// Public pages: the label above with a capital first letter, so a stored code
// like 'land' or 'house' reads "Land" / "House". Staff tools keep the code.
function publicPropertyTypeLabel(value) {
  const label = humanPropertyTypeLabel(value);
  if (!label) return value;
  return /^[a-z]/.test(label) ? label.charAt(0).toUpperCase() + label.slice(1) : label;
}

module.exports = {
  COMMERCIAL_TRANSACTION_TYPES,
  COMMERCIAL_PROPERTY_TYPES,
  COMMERCIAL_PROPERTY_TYPE_LABELS,
  humanPropertyTypeLabel,
  publicPropertyTypeLabel,
  normalizeCommercialTransactionType,
  normalizeListingPricePeriod,
  normalizeCommercialPropertyType,
  commercialMisclassificationWarning
};
