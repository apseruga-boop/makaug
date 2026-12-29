'use strict';

const { cleanText } = require('../middleware/validation');
const {
  factualListingTitle,
  stripMarkdownEmphasis,
  isPlaceholderOrGenericTitle
} = require('../services/publicListingCopy');

// A finished public description is not pasted advert copy. The WhatsApp intake
// writes "<type> in <area>, <district>, listed at <price>. <rewritten caption>
// Watch the attached video tour ... Contact <lister> to confirm current
// availability ...", and a long one that mentions acres, decimals or UGX was
// caught by the length rule below. The review form then showed the one-line
// offer summary instead ("1.2 acres for sale in Bukoto at UGX 1.3 million."),
// and saving or approving the listing wrote that line over the full
// description (29 Dec 2026).
function isFinishedPublicDescription(value = '') {
  const text = String(value || '');
  if (/[\n*]/.test(text)) return false;
  return /\blisted at (?:UGX|USD)\b/i.test(text)
    && /\bto confirm current availability\b/i.test(text);
}

function looksLikePastedWhatsAppCopy(value = '') {
  const text = String(value || '');
  if (!text.trim()) return false;
  if (/\*[^*]{2,}\*/.test(text)) return true;
  if (/#\s*\d+\s*m\b/i.test(text)) return true;
  if (text.length > 90 && /(?:\bugx\b|\d+\s*m\b|acres?|hot\s*deal|money needed)/i.test(text) && /[\n*]/.test(text)) {
    return true;
  }
  if (text.length > 140 && /\b(?:acres?|ugx|viewing|warehouses?|decimals?)\b/i.test(text)) return true;
  return false;
}

function stripPastedMarkup(value = '') {
  return stripMarkdownEmphasis(String(value || ''))
    .replace(/[*_~`]+/g, ' ')
    .replace(/#+\s*/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u2600-\u26FF]/gu, ' ')
    .replace(/[📍🔥✅✔️▪️•·]+/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatAdvertAmount(amount, magnitude = '', currency = '') {
  const raw = String(amount || '').replace(/,/g, '').trim();
  if (!raw) return '';
  const mag = String(magnitude || '').toLowerCase();
  const cur = String(currency || '').toLowerCase().replace('$', 'usd');
  const usd = cur === 'usd' || cur === '$';
  if (mag === 'm' || mag === 'million') return usd ? `USD ${raw} million` : `UGX ${raw} million`;
  if (mag === 'bn' || mag === 'billion' || mag === 'b') return usd ? `USD ${raw} billion` : `UGX ${raw} billion`;
  if (usd) {
    const n = Number(raw);
    return Number.isFinite(n) ? `USD ${n.toLocaleString('en-US')}` : `USD ${raw}`;
  }
  const n = Number(raw);
  if (Number.isFinite(n) && n >= 1000) return `UGX ${n.toLocaleString('en-US')}`;
  if (cur === 'ugx') return `UGX ${raw}`;
  return raw;
}

function parseOfferBlocks(text = '') {
  const offers = [];
  const starBlocks = [...String(text).matchAll(/\*([^*]{5,160})\*/g)].map((match) => match[1].trim());
  const sources = starBlocks.length ? starBlocks : [text];
  const offerRe = /(.+?)\s+(\d+(?:\.\d+)?)\s*(acres?|decimals?|plots?)\s+(?:at|@|for|[-—])\s*(\$)?\s*([\d.,]+)\s*(m|million|bn|billion|b)?\s*(ugx|usd|\$)?/i;
  const compactRe = /(.+?)\s+(?:at|@)\s*(\$)?\s*([\d.,]+)\s*(m|million|bn|billion|b)?\s*(ugx|usd|\$)?/i;
  for (const block of sources) {
    const cleaned = stripPastedMarkup(block);
    const sized = cleaned.match(offerRe);
    if (sized) {
      const unitRaw = sized[3].toLowerCase();
      offers.push({
        place: cleanText(sized[1].replace(/^(?:hot deal|quick sale|only)\s*[-:]?\s*/i, '')),
        size: Number(sized[2]),
        unit: unitRaw.startsWith('acre') ? 'acres' : unitRaw,
        // A $ in front of the figure means dollars. It used to be dropped, so
        // a dollar advert was written as "UGX ..." (29 Dec 2026).
        price: formatAdvertAmount(sized[5], sized[6], sized[7] || sized[4])
      });
      continue;
    }
    const compact = cleaned.match(compactRe);
    if (compact && /\b(?:plot|house|warehouse|apartment|acre|bed)/i.test(cleaned)) {
      offers.push({
        place: cleanText(compact[1].replace(/^(?:hot deal|quick sale|only)\s*[-:]?\s*/i, '')),
        size: null,
        unit: '',
        price: formatAdvertAmount(compact[3], compact[4], compact[5] || compact[2]),
        detail: cleaned
      });
    }
  }
  const seen = new Set();
  return offers.filter((offer) => {
    const key = [offer.place, offer.size, offer.unit, offer.price].join('|').toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function featureClauses(plain = '') {
  const features = [];
  if (/\b(?:titled|has title|land title|mailo|freehold|leasehold)\b/i.test(plain)) {
    if (/\bfreehold\b/i.test(plain)) features.push('it is freehold titled land');
    else if (/\bmailo\b/i.test(plain)) features.push('it is Mailo titled land');
    else features.push('the land is titled');
  }
  if (/\bsquat+er[- ]?free\b/i.test(plain)) features.push('it is squatter-free');
  if (/\b(?:directly\s+)?touching the lake|lakefront|lake front\b/i.test(plain)) {
    features.push('it sits directly on the lake');
  }
  if (/\bviewing\s+entebbe\b/i.test(plain)) features.push('it can be viewed from Entebbe');
  if (/\bfor real estate,?\s*recreation\b/i.test(plain)) {
    features.push('it is suitable for real estate or recreation');
  }
  return features;
}

function sentenceCase(value = '') {
  const text = cleanText(value);
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function offerPlace(offer, fallbackArea = '') {
  return cleanText(offer?.place || fallbackArea);
}

/**
 * The text without the extra copies of a title at its front: "Land for sale in
 * Kasana Land for sale in Kasana, Luwero…" becomes "Land for sale in Kasana,
 * Luwero…". One copy is kept; nothing else changes.
 */
function withoutRepeatedLead(text = '', leads = []) {
  let out = String(text || '');
  for (const raw of leads) {
    const lead = String(raw || '').trim();
    if (lead.length < 8) continue;
    const twice = `${lead} ${lead}`.toLowerCase();
    while (out.toLowerCase().startsWith(twice)) out = out.slice(lead.length + 1);
  }
  return out;
}

// A title or opening line, compared the way a reader would: case, punctuation
// and "3-bed" / "3-bedroom" / "3 bedrooms" do not make two lines different.
function comparableLead(text = '') {
  return String(text || '')
    .toLowerCase()
    .replace(/(\d+)\s*-?\s*bed(?:room)?s?\b/g, '$1 bed')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * True when the description already opens with a line that says what the
 * listing is (14 Dec 2026). Staff wrote "Block of 8 apartments for sale in
 * Bunga, off Gaba Road…" and "3-bedroom, 2-bathroom condominium unit for sale
 * in Naalya…"; on the next save "Apartment for sale in Bunga." and "3-bed
 * apartment for sale in Naalya." were put in front of them. A line that is
 * already there, or a first sentence that already gives sale/rent and the
 * area, gets nothing in front.
 */
function descriptionOpensWithListingLine(description = '', leads = [], area = '') {
  const text = String(description || '').trim();
  if (!text) return false;
  const start = comparableLead(text);
  const first = comparableLead((text.match(/^(?:[^.!?]|\.(?=\d))+/) || [text])[0]);
  for (const raw of leads) {
    const lead = comparableLead(raw);
    if (lead.length >= 8 && (start.startsWith(lead) || first.includes(lead))) return true;
  }
  const place = comparableLead(area);
  return Boolean(place)
    && new RegExp('\\b(?:for sale|for rent|to let|for lease|on sale) in ' + place.replace(/[.*+?^$\{}()|[\]\\]/g, '\\$&') + '\\b').test(first);
}

/**
 * A generated opening line already in front of a description that opens with
 * its own listing line is taken off again: "Apartment for sale in Bunga. Block
 * of 8 apartments for sale in Bunga…" becomes "Block of 8 apartments…".
 */
function withoutGeneratedLeadBeforeOwnLine(description = '', leads = [], area = '') {
  const text = String(description || '').trim();
  for (const raw of leads) {
    const lead = comparableLead(raw);
    if (lead.length < 8) continue;
    const m = text.match(/^((?:[^.!?]|\.(?=\d))+)[.!?]\s+(\S[\s\S]*)$/);
    if (!m || comparableLead(m[1]) !== lead) continue;
    if (descriptionOpensWithListingLine(m[2], [], area)) return m[2];
  }
  return text;
}

function cleanPastedListingCopy(row = {}) {
  const extra = row.extra_fields && typeof row.extra_fields === 'object' ? row.extra_fields : {};
  const raw = [row.title, row.description, extra.source_caption, extra.source_title]
    .filter((part) => typeof part === 'string' && part.trim())
    .join('\n');
  const offers = parseOfferBlocks(raw);
  const plain = stripPastedMarkup(raw);
  const features = featureClauses(plain);
  const area = cleanText(row.area || '');
  const shouldSplit = offers.length > 1;
  const splitNote = shouldSplit
    ? `These are ${offers.length} separate properties and should be split into separate listings.`
    : '';

  let title = '';
  if (offers.length && offers[0].size && offers[0].unit) {
    title = sentenceCase(`${offers[0].size} ${offers[0].unit} for sale in ${area || offerPlace(offers[0])}`);
  } else if (offers.length && /warehouse/i.test(raw)) {
    const count = raw.match(/(\d+)\s+warehouses?/i);
    title = sentenceCase(`${count ? `${count[1]} warehouses` : 'Warehouses'} for sale in ${area || offerPlace(offers[0]) || 'Namanve'}`);
  } else if (!isPlaceholderOrGenericTitle(row.title) && !looksLikePastedWhatsAppCopy(row.title) && cleanText(row.title)) {
    title = cleanText(row.title);
  } else {
    title = factualListingTitle(row);
  }

  const featureText = features.length
    ? ` ${sentenceCase(features.join(', ').replace(/, ([^,]*)$/, ' and $1'))}.`
    : '';

  let description = '';
  if (offers.length === 1 && offers[0].size && offers[0].unit) {
    const place = area || offerPlace(offers[0]);
    const price = offers[0].price ? ` at ${offers[0].price}${row.price_period === 'acre' ? ' per acre' : ''}` : '';
    description = `${sentenceCase(`${offers[0].size} ${offers[0].unit} for sale in ${place}`)}${price}.${featureText}`.replace(/\.\./g, '.');
  } else if (offers.length > 1) {
    const first = offers[0];
    const rest = offers.slice(1);
    const firstPlace = area || offerPlace(first);
    const firstPrice = first.price ? ` at ${first.price}${row.price_period === 'acre' && first.unit === 'acres' ? ' per acre' : ''}` : '';
    const firstSize = first.size && first.unit ? `${first.size} ${first.unit}` : 'A property';
    const follow = rest.map((offer) => {
      const size = offer.size && offer.unit ? `${offer.size} ${offer.unit}` : 'another property';
      const price = offer.price ? ` at ${offer.price}` : '';
      return `${size} in ${offerPlace(offer)}${price}`;
    }).join('; ');
    description = `${sentenceCase(`${firstSize} for sale in ${firstPlace}`)}${firstPrice}.${featureText} The same advert also offers ${follow}. ${splitNote}`.replace(/\s+/g, ' ').trim();
  } else {
    // 22 Nov 2026: this description was built from the title, the description
    // and the source caption joined together, so every save in King's review
    // put the title in front again ("Land for sale in Kasana Land for sale in
    // Kasana Land for sale in Kasana, Luwero, listed at…") and cut the end
    // off at 420 characters. 9 of the 20 newest live listings had it. A
    // description is now tidied from itself, keeps its length, and gets the
    // title in front only when it is not there already. With no description,
    // the pasted copy is used as before.
    const ownDescription = cleanText(row.description || '');
    const source = ownDescription
      ? String(row.description)
      : [looksLikePastedWhatsAppCopy(row.title) ? row.title : '', extra.source_caption, extra.source_title]
        .filter((part) => typeof part === 'string' && part.trim())
        .join('\n');
    const compact = stripPastedMarkup(source)
      .replace(/\bmoney needed urgently!?\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    const lead = factualListingTitle(row);
    const withoutRepeats = withoutRepeatedLead(compact, [cleanText(row.title || ''), lead]);
    const deduped = ownDescription
      ? withoutGeneratedLeadBeforeOwnLine(withoutRepeats, [lead, cleanText(row.title || '')], area)
      : withoutRepeats;
    const limit = ownDescription ? 2000 : 420;
    const shortened = deduped.length > limit ? `${deduped.slice(0, limit - 3).replace(/\s+\S*$/, '')}…` : deduped;
    const opensWithLead = [lead, cleanText(row.title || '')]
      .some((text) => text && shortened.toLowerCase().startsWith(text.toLowerCase()))
      || Boolean(ownDescription && descriptionOpensWithListingLine(shortened, [lead, cleanText(row.title || '')], area));
    description = shortened
      ? (opensWithLead ? sentenceCase(shortened) : `${lead}. ${sentenceCase(shortened)}`)
      : `${lead}.`;
  }

  return {
    title: title.replace(/\s+/g, ' ').trim(),
    description: description.replace(/\s+/g, ' ').trim(),
    offers,
    shouldSplit,
    splitNote
  };
}

function shouldRewriteListingCopy(row = {}) {
  return isPlaceholderOrGenericTitle(row.title)
    || looksLikePastedWhatsAppCopy(row.title)
    || looksLikePastedWhatsAppCopy(row.description);
}

// A staff typo or Price line in Preview & edit must not be replaced by the
// pasted-copy rewriter. That rewriter can rebuild the public blurb from the
// title and source caption, so a Save returned 200 and F5 showed the old text
// (D09D85, 2F85EF, 30 Nov 2026).
function staffTypedDescriptionChanged(existing = {}, patch = {}) {
  if (!Object.prototype.hasOwnProperty.call(patch, 'description')) return false;
  const next = String(patch.description == null ? '' : patch.description).trim();
  if (!next) return false;
  return next !== String(existing.description == null ? '' : existing.description).trim();
}

// Staff have already written this listing's description themselves.
function staffWroteDescription(existing = {}) {
  let extra = existing && existing.extra_fields;
  if (typeof extra === 'string') {
    try { extra = JSON.parse(extra); } catch (_) { extra = {}; }
  }
  const fields = extra && Array.isArray(extra.staff_corrected_fields) ? extra.staff_corrected_fields : [];
  return fields.includes('description');
}

function nextStaffDescriptionAfterCleanup(existing = {}, patch = {}, cleanedDescription = '') {
  if (staffTypedDescriptionChanged(existing, patch)) return patch.description;
  // Saving again what staff wrote before keeps it as it is (14 Dec 2026).
  if (staffWroteDescription(existing)) {
    return Object.prototype.hasOwnProperty.call(patch, 'description') ? patch.description : existing.description;
  }
  return cleanedDescription || patch.description;
}

// The one-line summary the pasted-copy cleaner writes for a single sized offer,
// e.g. "1.2 acres for sale in Bukoto at UGX 1.3 million." or
// "12 decimals for sale in Najjera at UGX 830 million. The land is titled."
function isOneLineOfferSummary(value = '') {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 200) return false;
  return /^(?:\d+(?:\.\d+)?\s+(?:acres?|decimals?|plots?)|a property) for (?:sale|rent|lease)\b(?:[^.!?]|\.(?=\d))*[.!](?:\s+(?:it is [^.]*titled[^.]*|the land is titled|it is squatter-free|it sits directly on the lake|it can be viewed from entebbe|it is suitable for real estate or recreation)\.)*$/i.test(text);
}

module.exports = {
  looksLikePastedWhatsAppCopy,
  isFinishedPublicDescription,
  isOneLineOfferSummary,
  stripPastedMarkup,
  parseOfferBlocks,
  cleanPastedListingCopy,
  shouldRewriteListingCopy,
  withoutRepeatedLead,
  staffTypedDescriptionChanged,
  nextStaffDescriptionAfterCleanup,
  staffWroteDescription,
  comparableLead,
  descriptionOpensWithListingLine,
  withoutGeneratedLeadBeforeOwnLine
};
