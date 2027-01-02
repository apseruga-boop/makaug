'use strict';

// Shared intake checks for the 11 Oct data-quality batch:
// per-plot "each" prices, apartment blocks filed as land, and repeat
// listings (same video, phone+area+price, or caption) including a lower
// price on a listing that is already in review or live.

const PLOT_DIMENSION = /\b\d{1,4}\s*(?:x|by|\*|×)\s*\d{1,4}(?:\s*(?:ft|fts|feet|m))?\b/gi;

// "apartment block" / "block of apartments" is a building. A lone "apartment"
// is one dwelling, so the optional group must not swallow that word.
const APARTMENT_BLOCK_PATTERN = /\b(?:apartments?\s+blocks?|blocks?\s+of\s+(?:apartments?|flats?|rentals?)|rental\s+units?\s+apartments?)\b/i;

function isApartmentBlockText(value = '') {
  const text = String(value || '');
  if (!text.trim()) return false;
  if (APARTMENT_BLOCK_PATTERN.test(text)) return true;
  // "2 bedroom block for sale on a 50x100 plot" is a building, not the plot.
  // "block of land" with no dwelling word stays land.
  if (/\b(?:office|shopping|commercial)\s+blocks?\b/i.test(text)) return false;
  // "[Block 926 Plots 15-20]" is where land is registered, and "flat fertile
  // land" is how it lies (23 Dec 2026: 120 acres in Nakaseke went live as a
  // 25-bed house).
  const words = text
    .replace(/\bblocks?\s*(?:no\.?\s*)?\d+\b/gi, ' ')
    .replace(/\bflat\s+(?:fertile|land|terrain|ground|area|plot|surface|and)\b/gi, ' ');
  return /\bblocks?\b/i.test(words)
    && /\b(?:apartments?|flats?|rental\s+units?|bed(?:room)?s?)\b/i.test(words);
}

function stripPlotDimensions(value = '') {
  return String(value || '').replace(PLOT_DIMENSION, ' ');
}

const EACH_AMOUNT = String.raw`(\d+(?:\.\d+)?)\s*(bn|billion|billions|m|mn|million|millions|k|thousand|thousands)?`;
const EACH_MULTIPLIERS = { b: 1e9, bn: 1e9, billion: 1e9, billions: 1e9, m: 1e6, mn: 1e6, million: 1e6, millions: 1e6, k: 1e3, thousand: 1e3, thousands: 1e3 };

function amountFromEachMatch(numberText, suffix) {
  const amount = Number(numberText) * (EACH_MULTIPLIERS[String(suffix || '').toLowerCase()] || 1);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount) : 0;
}

/**
 * The figure next to "each" / "per plot" when the caption is selling plots
 * one at a time. Acre and hectare rates are left alone: those are one farm.
 */
function quotedEachPlotAmount(text = '') {
  const raw = String(text || '');
  if (!/\b(?:plots?|units?)\b/i.test(raw)) return null;
  if (/\b(?:per\s+acre|each\s+acre|acres?\s+each|per\s+hectare|each\s+hectare)\b/i.test(raw)
    && !/\b(?:plots?|units?)\s+each\b|\beach\s+(?:plot|unit)\b/i.test(raw)) {
    return null;
  }
  if (!/\b(?:each|apiece|per\s+plot|per\s+unit)\b/i.test(raw)) return null;
  const before = raw.match(new RegExp(`${EACH_AMOUNT}\\s*(?:each|apiece)\\b`, 'i'));
  const after = raw.match(new RegExp(`\\b(?:each|apiece|per\\s+plot|per\\s+unit)\\s*(?:at|of|@|ugx|ush|shs)?\\s*${EACH_AMOUNT}\\b`, 'i'));
  const match = before || after;
  if (!match) return null;
  const amount = amountFromEachMatch(match[1], match[2]);
  return amount || null;
}

function preferEachPlotPrice(text = '', amount = 0) {
  return preferQuotedUnitPrice(text, amount);
}

/**
 * A caption that prices land by the acre or the plot. The stored price is
 * that rate, and the period is what the listing prints after it (`/acre`,
 * `/plot`). Acreage in the same caption is the size, not a multiplier.
 */
// "50 decimals (half an acre) on sale at a price of 85m" (14 Dec 2026) is half
// an acre for 85M, and went live as 85M an acre: a part of an acre is a size.
const PART_OF_AN_ACRE = /\b(?:(?:a\s+|one\s+)?half|(?:a\s+|one\s+)?quarter|three\s+quarters?|(?:a\s+|one\s+)?third|two\s+thirds?)\s+(?:of\s+)?an?\s+acres?\b|\b(?:half|quarter)[\s-]acres?\b/gi;

// "6 units , each unit has 3 bedrooms … Price is ugx. 600m" and "3 self
// contained bedrooms each … on 1.5 acres … 570m" (17 and 18 Dec 2026) went to
// review at "a plot" and "an acre": that "each" says what every unit or quarter
// is, not what one costs.
function withoutDescriptiveEach(text = '') {
  return String(text || '')
    .replace(/\beach\s+(?:unit|apartment|flat|room|house|home|block|one)s?\s+(?:has|have|having|with|comprises|comprising|contains|containing|consists|is|of)\b/gi, ' ')
    .replace(/\beach\b(?=[^.\n]{0,25}\bbed(?:\s*rooms?|rooms?|s)?\b)/gi, ' ')
    .replace(/(\bbed(?:\s*rooms?|rooms?|s)?\b[^.\n\d]{0,12})\beach\b/gi, '$1 ');
}

// "UGX 7M / Acre (Fixed)" (30 Dec 2026): with a space before the stroke, 1,645
// acres went to review at UGX 7,000,000 in all. After a figure, a stroke and
// the unit is "per". Only after a figure: "land / plots for sale" is not.
const SLASHED_RATE = /(\d[\d,.]*\s*(?:m|mn|k|b|bn|million|billion|thousand)?\s*(?:ugx|ush|shs?|usd|\/?=)?)\s*\/\s*(acres?|decimals?|plots?|units?|hectares?)\b/gi;

function slashedRatesSpelled(text = '') {
  return String(text || '').replace(SLASHED_RATE, (_all, figure, unit) => `${figure} per ${unit}`);
}

function unitPriceQuote(text = '') {
  const raw = withoutDescriptiveEach(slashedRatesSpelled(text).replace(PART_OF_AN_ACRE, ' '));
  const perAcre = /\b(?:per|each|an|a|\/)\s*acres?\b|\bacres?\s+(?:each|apiece)\b|\/acre\b/i.test(raw);
  const perPlot = /\b(?:per|each)\s+plots?\b|\bplots?\s+(?:each|apiece)\b|\/plot\b|\bper\s+unit\b/i.test(raw);
  const bareEach = /\b(?:each|apiece|a\s?piece)\b/i.test(raw);
  const acreCount = /\b\d[\d,.]*\s*acres?\b/i.test(raw);
  const plotEach = perPlot || (bareEach && /\bplots?\b/i.test(raw) && !perAcre);
  const acreEach = perAcre || (bareEach && acreCount && !plotEach);
  const pricePeriod = acreEach ? 'acre' : (plotEach ? 'plot' : '');
  if (!pricePeriod) return null;
  const unitWord = pricePeriod === 'acre' ? 'acres?' : 'plots?';
  const before = raw.match(new RegExp(`${EACH_AMOUNT}\\s*(?:per|each|an|a|/)\\s*${unitWord}\\b`, 'i'))
    || raw.match(new RegExp(`${EACH_AMOUNT}\\s*${unitWord}\\s*(?:each|apiece)\\b`, 'i'));
  const after = raw.match(new RegExp(`\\b(?:per|each|an|a|/)\\s*${unitWord}\\s*(?:at|of|@|ugx|ush|shs)?\\s*${EACH_AMOUNT}\\b`, 'i'))
    || (bareEach ? raw.match(new RegExp(`\\beach(?:\\s+at|\\s+of|\\s+@)?\\s*(?:ugx|ush|shs)?\\s*${EACH_AMOUNT}\\b`, 'i')) : null);
  const match = before || after;
  const amount = match ? amountFromEachMatch(match[1], match[2]) : 0;
  return { amount: amount || null, unit: pricePeriod, pricePeriod };
}

function pricePeriodForUnitQuote(text = '') {
  return unitPriceQuote(text)?.pricePeriod || '';
}

const EACH_BESIDE_A_FIGURE = new RegExp(`${EACH_AMOUNT}\\s*(?:\\/=|ugx|ush|shs?)?\\s*(?:(?:per|a|\\/)\\s*month\\s*)?(?:each|apiece|a\\s?piece)\\b`, 'gi');
const EACH_BEFORE_A_FIGURE = new RegExp(`\\b(?:each|apiece)\\s*(?:(?:one|is|for|at|of|goes\\s+for|@|ugx|ush|shs?)\\s*){0,3}${EACH_AMOUNT}\\b`, 'gi');

/**
 * Every "each" in the words stands beside a figure, and none of those figures
 * is the price: "3 bedrooms are 3m per month each, 1 bedrooms are 1.8m each.
 * Price is ugx 2.5bn" (2 Jan 2027). Those are what each unit lets for.
 */
function eachIsAnotherFigure(text = '', price = 0) {
  const rate = Number(price) || 0;
  const raw = String(text || '').replace(/(\d),(?=\d{3}(?:\D|$))/g, '$1');
  // A dollar figure is not the price in shillings it became.
  if (!(rate > 0) || !/\b(?:each|apiece|a\s?piece)\b/i.test(raw) || /\$|\b(?:usd|dollars?)\b/i.test(raw)) return false;
  const figures = [...raw.matchAll(EACH_BESIDE_A_FIGURE), ...raw.matchAll(EACH_BEFORE_A_FIGURE)]
    .map((match) => amountFromEachMatch(match[1], match[2]))
    // "35 each" is 35 million: too short to say it is another figure.
    .filter((amount) => amount >= 10000);
  return figures.length > 0 && figures.every((amount) => Math.abs(amount - rate) / rate > 0.02);
}

/** The unit the advert's price is for: 'acre', 'plot', or '' when its "each" is about other figures. */
function quotedUnitOfThePrice(text = '', price = 0) {
  const quoted = pricePeriodForUnitQuote(text);
  if (!quoted) return '';
  const spelled = slashedRatesSpelled(String(text || '')).replace(PART_OF_AN_ACRE, ' ');
  const named = quoted === 'acre'
    ? /\b(?:per|an?|each|every)\s+acres?\b|\bacres?\s+(?:each|apiece)\b/i.test(spelled)
    : /\b(?:per|each|every)\s+(?:plots?|units?)\b|\bplots?\s+(?:each|apiece)\b/i.test(spelled);
  return !named && eachIsAnotherFigure(text, price) ? '' : quoted;
}

function preferQuotedUnitPrice(text = '', amount = 0) {
  const numeric = Number(amount);
  const quote = unitPriceQuote(text);
  const each = quote?.amount || quotedEachPlotAmount(text);
  if (!each || !Number.isFinite(numeric) || numeric <= 0) return Number.isFinite(numeric) ? numeric : null;
  if (Math.abs(numeric - each) / each <= 0.02) return numeric;
  const ratio = numeric / each;
  const rounded = Math.round(ratio);
  if (rounded >= 2 && Math.abs(ratio - rounded) < 0.02) return each;
  return numeric;
}

function localPhone(value = '') {
  return String(value || '').replace(/\D/g, '').replace(/^(?:256|0)/, '');
}

function videoIdFromText(value = '') {
  const text = String(value || '');
  const youtube = text.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/|youtube\.com\/embed\/)([A-Za-z0-9_-]{6,})/i);
  if (youtube) return youtube[1];
  const tiktok = text.match(/tiktok\.com\/(?:@[^/\s]+\/)?video\/(\d{6,})/i);
  if (tiktok) return tiktok[1];
  return '';
}

function priceStrippedCaption(caption = '') {
  return String(caption || '')
    .toLowerCase()
    .replace(/\b(?:ugx|ush|usd|shs|shillings|million|millions|billion|billions|bn|mn)\b/g, ' ')
    .replace(/\b\d[\d,.]*(?:\s*(?:bn|billion|billions|m|mn|million|millions|k|thousand|thousands))?\b/gi, ' ')
    .replace(/[^a-z]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const CAPTION_IDENTITY_STOPWORDS = new Set([
  'forwarded', 'for', 'sale', 'on', 'the', 'and', 'in', 'at', 'with', 'of', 'to', 'is', 'a', 'an',
  'selling', 'sell', 'now', 'price', 'negotiable', 'call', 'contact', 'whatsapp', 'located', 'location'
]);

function captionIdentityTokens(caption = '') {
  return new Set(priceStrippedCaption(caption)
    .split(' ')
    .filter((word) => word.length >= 3 && !CAPTION_IDENTITY_STOPWORDS.has(word)));
}

/**
 * Two captions that plainly describe different things. 26 Oct 2026: "Namugongo
 * Sonde 6 double rental units monthly income 3.9 million on sale UGX 400 million"
 * was refused as a repeat of the same agent's August "Namugongo 2 houses in same
 * compound each 2 bedrooms" because both were Namugongo at 400 million. An agent
 * with a lot of stock in one area will often have two listings at one price.
 */
function captionsDescribeDifferentListings(left = '', right = '') {
  const a = captionIdentityTokens(left);
  const b = captionIdentityTokens(right);
  if (a.size < 3 || b.size < 3) return false;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  const union = a.size + b.size - shared;
  return union > 0 && shared / union < 0.34;
}

/** The land a caption states, in decimals ("50 decimals", "1 acre" = 100, "1 hectare" = 247). */
function captionLandDecimals(caption = '') {
  const lower = String(caption || '').toLowerCase();
  let match = lower.match(/\b(\d+(?:\.\d+)?)\s*(decimals?|dec\b|acres?|hectares?|ha\b)/);
  // "land of decimal 17" (10 Dec 2026): the unit before the figure.
  if (!match) {
    const before = lower.match(/\b(decimals?|acres?|hectares?)\s*(?:of\s*)?[:=-]?\s*(\d+(?:\.\d+)?)\b/);
    if (before) match = [before[0], before[2], before[1]];
  }
  if (!match) return 0;
  const value = Number(match[1]);
  if (!(value > 0)) return 0;
  const unit = match[2];
  if (unit.startsWith('acre')) return value * 100;
  if (unit.startsWith('hectare') || unit === 'ha') return value * 247.1;
  return value;
}

/** The bedrooms a caption states ("5 bedrooms", "4bedroom", "4 bedroomes", "3 bed"), or 0. */
function captionBedrooms(caption = '') {
  const match = String(caption || '').toLowerCase().match(/\b(\d{1,2})\s*-?\s*(?:bed\s?ro+ms?|bedro+m\w*|bedrom\w*|beds?|bdrms?|br)\b/);
  return match ? Number(match[1]) : 0;
}

/*
 * What a caption sells, by its own words: one home, places let out (rentals,
 * studios, apartments), or bare land. Shops, schools and "commercial" are left
 * out, because the same shops are sent as "commercial land" the next day
 * (10 Dec 2026). Empty when the words do not say.
 *
 * 1 Jan 2027: a house in Seguku on 12 decimals at 480M, then ten studio rooms
 * in Seguku on 12 decimals at 290M, seconds apart. Same agent, same place, same
 * land, so the studios were taken for the house at a lower price: the house
 * went live at 290M with their video, and the studios were never saved.
 */
const SELLS_LET_PLACES = /\b(?:rentals?|studios?|apartments?|flats?|condos?|condominiums?|hostels?|(?:single|double|rental|self[\s-]*contained)\s+(?:rooms?|units?)|singles|doubles|mizigo|muzigo)\b/;
const SELLS_A_HOME = /\b(?:houses?|bungalows?|mansions?|maisonettes?|villas?|duplex(?:es)?|town\s*houses?|residences?)\b/;
const SELLS_ANOTHER_BUILDING = /\b(?:shops?|arcade|mall|offices?|ware\s*houses?|godown|factory|school|hotel|lodge|hospital|clinic|petrol|fuel\s+station|building|commercial|plaza|church)\b/;
const SELLS_LAND = /\b(?:plots?|land|acres?|decimals?|hectares?|kibanja|bibanja)\b/;

function captionKinds(caption = '') {
  const clean = String(caption || '').toLowerCase().replace(/[*_~]+/g, ' ');
  const kinds = new Set();
  if (SELLS_LET_PLACES.test(clean)) kinds.add('let');
  if (SELLS_A_HOME.test(clean) || (!kinds.size && captionBedrooms(clean) > 0)) kinds.add('home');
  if (!kinds.size && !SELLS_ANOTHER_BUILDING.test(clean) && SELLS_LAND.test(clean)) kinds.add('land');
  return kinds;
}

/** How many places a caption says it sells ("10 studio rooms", "6 units of 2 bedrooms"), or 0. */
function captionUnits(caption = '') {
  const clean = String(caption || '').toLowerCase().replace(/[*_~]+/g, ' ');
  const counts = [...clean.matchAll(/\b(\d{1,3})\s+(?:(?:self[\s-]*contained|rental|double|single|studio|executive|modern|new|nice)\s+)*(?:units?|apartments?|flats?|rentals?|rooms?|studios?|singles|doubles)\b/g)]
    .map((match) => Number(match[1]))
    .filter((count) => count >= 2 && count <= 400);
  return counts.length ? Math.max(...counts) : 0;
}

/**
 * Two captions that state different facts: a different amount of land, a
 * different number of bedrooms or units, or another kind of place
 * (captionKinds). 22 Nov 2026: "50 decimals Commercial plot
 * Mbalwa namugongo road UGX 600 million" was skipped as a repeat of the same
 * agent's "Mbalwa Kyaliwajjala road 5 bedrooms, staff quarters 14 decimals plot
 * UGX 600 million": same agent, same area, same price, and enough words in
 * common (Mbalwa, road, decimals, plot) to pass for the same advert. Fifty
 * decimals is not fourteen.
 */
function captionsStateDifferentFacts(left = '', right = '') {
  const leftLand = captionLandDecimals(left);
  const rightLand = captionLandDecimals(right);
  if (leftLand > 0 && rightLand > 0 && Math.abs(leftLand - rightLand) > 0.1 * Math.max(leftLand, rightLand)) return true;
  const leftBeds = captionBedrooms(left);
  const rightBeds = captionBedrooms(right);
  if (leftBeds > 0 && rightBeds > 0 && leftBeds !== rightBeds) return true;
  // A house is not ten studio rooms, and ten of them are not six (1 Jan 2027).
  const leftUnits = captionUnits(left);
  const rightUnits = captionUnits(right);
  if (leftUnits > 0 && rightUnits > 0 && leftUnits !== rightUnits) return true;
  const leftKinds = captionKinds(left);
  const rightKinds = captionKinds(right);
  return leftKinds.size > 0 && rightKinds.size > 0 && ![...leftKinds].some((kind) => rightKinds.has(kind));
}

function modestPriceDrop(nextPrice, currentPrice) {
  const next = Number(nextPrice);
  const current = Number(currentPrice);
  if (!(next > 0) || !(current > 0) || next >= current) return false;
  // 170m → 140m is a drop. 35m against a 3.5bn mis-parse is not.
  return next >= current * 0.5;
}

function rowHasRepeatSignals(row = {}) {
  return row.price != null
    || row.caption_hash
    || row.video_url
    || row.youtube_video_id
    || row.tiktok_video_id
    || row.source_video_id
    || row.source_caption
    || row.phone_digits;
}

/**
 * Decide whether an incoming caption is a repeat of a row already stored.
 * A row with only id/status (older query fixtures) stays a duplicate.
 * A lower price on the same video, caption, or phone+area is a price update,
 * not a second pending listing.
 */
function decideIntakeRepeat(incoming = {}, rows = []) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return null;
  const incomingCaption = priceStrippedCaption(incoming.caption || '');
  const incomingPhone = localPhone(incoming.phoneDigits || incoming.phone || '');
  const incomingArea = String(incoming.area || '').trim().toLowerCase();
  const incomingVideo = String(incoming.videoId || videoIdFromText(`${incoming.caption || ''} ${incoming.videoUrl || ''}`) || '').trim();
  const incomingHash = String(incoming.captionHash || '').trim();
  const incomingPrice = Number(incoming.price) || 0;
  let fallback = null;

  for (const row of list) {
    if (!row || !row.id) continue;
    if (!rowHasRepeatSignals(row)) return { ...row, match_type: 'duplicate' };

    const rowVideo = String(
      row.youtube_video_id
      || row.tiktok_video_id
      || row.source_video_id
      || videoIdFromText(`${row.video_url || ''} ${row.source_url || ''} ${row.source_caption || ''}`)
      || ''
    ).trim();
    const sameVideo = Boolean(incomingVideo && rowVideo && incomingVideo === rowVideo);
    const sameHash = Boolean(incomingHash && row.caption_hash && incomingHash === row.caption_hash);
    const rowPhone = localPhone(row.phone_digits || '');
    const samePhone = Boolean(
      incomingPhone && rowPhone
      && (incomingPhone === rowPhone || rowPhone.endsWith(incomingPhone) || incomingPhone.endsWith(rowPhone))
    );
    const rowArea = String(row.area || '').trim().toLowerCase();
    const sameArea = Boolean(incomingArea && rowArea && incomingArea === rowArea);
    const rowPrice = Number(row.price) || 0;
    const samePrice = incomingPrice > 0 && rowPrice > 0 && incomingPrice === rowPrice;
    const rowCaption = priceStrippedCaption(row.source_caption || '');
    const sameCaptionIdentity = incomingCaption.length >= 24
      && rowCaption.length >= 24
      && incomingCaption === rowCaption;
    const differentDescription = Boolean(incoming.caption && row.source_caption)
      && (captionsDescribeDifferentListings(incoming.caption, row.source_caption)
        || captionsStateDifferentFacts(incoming.caption, row.source_caption));
    // 10 Dec 2026: one agent's shops in Nateete, on 17 decimals, went live
    // three times in five days (550M, then 460M, then 460M as "commercial
    // land"), each time in other words. The same agent, place and amount of
    // land within a month is the same property; a lower price is its new price.
    const incomingLand = captionLandDecimals(incoming.caption || '');
    const rowLand = captionLandDecimals(row.source_caption || '');
    const rowAgeMs = Date.now() - (Date.parse(row.created_at || '') || 0);
    const sameLand = incomingLand > 0 && rowLand > 0
      && Math.abs(incomingLand - rowLand) <= 0.02 * Math.max(incomingLand, rowLand)
      && rowAgeMs >= 0 && rowAgeMs <= 31 * 24 * 60 * 60 * 1000;
    // In other words, and for less than seven tenths of the price (1 Jan 2027:
    // 480M and 290M), it is another property: our team sees both.
    const samePlot = samePhone && sameArea && sameLand
      && !captionsStateDifferentFacts(incoming.caption || '', row.source_caption || '')
      && (samePrice || (modestPriceDrop(incomingPrice, rowPrice) && incomingPrice >= rowPrice * 0.7));
    const sameListing = sameVideo
      || sameHash
      || (samePhone && sameArea && samePrice && !differentDescription)
      || (samePhone && sameArea && sameCaptionIdentity)
      || samePlot;
    if (!sameListing) continue;
    const priceUpdate = modestPriceDrop(incomingPrice, rowPrice)
      && (sameVideo || sameCaptionIdentity || (samePhone && sameArea));
    const decision = { ...row, match_type: priceUpdate ? 'price_update' : 'duplicate' };
    if (decision.match_type === 'price_update') return decision;
    fallback = fallback || decision;
  }
  return fallback;
}

module.exports = {
  slashedRatesSpelled,
  captionBedrooms,
  captionKinds,
  captionLandDecimals,
  captionUnits,
  captionsDescribeDifferentListings,
  captionsStateDifferentFacts,
  decideIntakeRepeat,
  isApartmentBlockText,
  localPhone,
  modestPriceDrop,
  PART_OF_AN_ACRE,
  preferEachPlotPrice,
  preferQuotedUnitPrice,
  pricePeriodForUnitQuote,
  quotedUnitOfThePrice,
  eachIsAnotherFigure,
  priceStrippedCaption,
  quotedEachPlotAmount,
  stripPlotDimensions,
  unitPriceQuote,
  videoIdFromText,
  withoutDescriptiveEach,
};
