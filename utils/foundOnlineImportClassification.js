'use strict';

// Corrections applied only when normalizing new found-online imports.
const SALE = /\b(?:(?:for|on)\s+(?:(?:an?\s+)?(?:urgent|quick)\s+)?sale|urgent\s+sale|quick\s+sale|selling|asking\s+price)\b/i;
const RENT = /\b(?:for\s+(?:rent|lease)|to\s+rent|to\s+let|rent\s+to\s+own)\b/i;
const DIRECT = /\b(?:houses?|homes?|villas?|mansions?|bungalows?|duplex(?:es)?|townhouses?|maisonettes?)\s+(?:(?:is|are)\s+)?(?:(?:for|on)\s+(?:(?:an?\s+)?(?:urgent|quick)\s+)?sale|available\s+for\s+sale)\b/i;
const HOUSE_WITH_FEATURES = /\b(?:houses?|homes?|villas?|mansions?|bungalows?|duplex(?:es)?|townhouses?|maisonettes?)\s+with\s+(?:\d+\s+)?(?:[a-z-]+\s+){0,3}(?:(?:is|are)\s+)?(?:(?:for|on)\s+(?:(?:an?\s+)?(?:urgent|quick)\s+)?sale|available\s+for\s+sale)\b/i;
const SELLING = /\b(?:selling|sell)\s+(?:(?:a|an|this|my|our)\s+)?(?:[a-z0-9-]+\s+){0,3}?(?:houses?|homes?|villas?|mansions?|bungalows?|duplex(?:es)?|townhouses?|maisonettes?)\b/i;
const BEDROOM_HOUSE = /(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s*[- ]?bed(?:room)?s?(?:\s*(?:[,|]|and)\s*\d+\s*[- ]?bath(?:room)?s?)?(?:\s+(?:family|residential|modern|luxury|brand|new|classy|self-contained|standalone|shell|executive)){0,3}\s+(?:houses?|homes?|villas?|mansions?|bungalows?|duplex(?:es)?|townhouses?|maisonettes?)\b/i;
const ROOM_OFFER = /(?<!(?:living|sitting|dining|guest) )\b(?:rooms?|muzigos?|bedsitters?|quarters?)\s+(?:(?:is|are)\s+)?(?:for\s+(?:sale|rent)|to\s+let|to\s+rent|on\s+sale)\b/i;
const LAND_OFFER = /\b(?:land|plots?|acres?|decimals?|kibanja|bibanja)\s+(?:(?:is|are)\s+)?(?:for|on)\s+sale\b/i;

// Discovery puts generated labels in front of the advert, for example
// "Property for rent in Kampala Kampala, Uganda - <caption>".
function sourceCaption(value = '') {
  let text = String(value || '').replace(/\s+/g, ' ').trim();
  text = text.replace(/\b(?:land|property|commercial property|house|apartment|\d+[- ]?bed(?:room)?(?:\s+property)?)\s+for\s+(?:sale|rent)\s+in\s+([^#.!?]{0,100}?),\s*uganda\s+[-–—]\s*/gi, (whole, place) => {
    const words = place.trim().split(/\s+/);
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(' ').toLowerCase();
      const b = words.slice(i).join(' ').toLowerCase();
      if (b === a || b.startsWith(a + ' ')) return ' ';
    }
    return whole;
  });
  return text.replace(/\b(?:suitable|ideal|good|perfect|great)\s+for\s+(?:build(?:ing)?\s+)?(?:[a-z0-9-]+\s+){0,4}(?:houses?|homes?|villas?|mansions?|bungalows?|duplex(?:es)?|townhouses?|maisonettes?)\b/gi, ' # ').trim();
}

function houseForSale(value = '') {
  const text = sourceCaption(value);
  if (!SALE.test(text)) return null;
  const primaryOffers = [text.match(DIRECT), text.match(HOUSE_WITH_FEATURES), text.match(SELLING)].filter(Boolean)
    .sort((a, b) => a.index - b.index);
  const primary = primaryOffers[0];
  const subject = primary || text.match(BEDROOM_HOUSE);
  if (!subject) return null;
  const room = text.match(ROOM_OFFER);
  if (room && (room.index < subject.index || !primary)) return null;
  const land = text.match(LAND_OFFER);
  if (land && (land.index < subject.index || !primary)) return null;
  const apartment = text.match(/\b(?:apartments?|condominiums?|condos?|flats?)\s+(?:(?:is|are)\s+)?(?:for|on)\s+sale\b/i);
  if (apartment && apartment.index < subject.index && !/flat[ -]house/i.test(text)) return null;
  const specific = subject[0].match(/\b(mansion|villa|bungalow|duplex)s?\b/i)
    || text.match(/\d+\s*[- ]?bed(?:room)?s?\s+(?:(?:modern|luxury|shell|new)\s+)?(mansion|villa|bungalow|duplex)\b/i)
    || text.match(/(?:houses?|homes?|villas?|mansions?|bungalows?|duplex(?:es)?|townhouses?|maisonettes?)\s+(mansion|villa|bungalow|duplex)\b/i);
  if (specific) return specific[1][0].toUpperCase() + specific[1].slice(1).toLowerCase();
  return 'House';
}

function urgentRentalSale(value = '') {
  const text = sourceCaption(value);
  return /\b(?:rentals?|rental\s+(?:units?|houses?|property|properties)|houses?|homes?|apartments?|buildings?|property|villas?|mansions?|units?)\s+(?:(?:is|are)\s+)?(?:on\s+(?:an?\s+)?(?:urgent|quick)\s+sale|(?:for\s+)?(?:urgent|quick)\s+sale)\b/i.test(text)
    && !RENT.test(text);
}

function commercialBuildingForSale(value = '') {
  const text = sourceCaption(value);
  return /\bcommercial\s+(?:buildings?|plazas?)\s+(?:(?:is|are)\s+)?(?:(?:for|on)\s+(?:(?:an?\s+)?(?:urgent|quick)\s+)?sale|(?:urgent|quick)\s+sale)\b|\b(?:selling|sell)\s+(?:(?:a|an|this)\s+)?commercial\s+buildings?\b/i.test(text)
    && !RENT.test(text);
}

function houseListingBecomesSale(propertyType, value, transactionType = '') {
  if (!/^(house|villa|mansion|bungalow|duplex|townhouse)$/i.test(String(propertyType || ''))) return false;
  const text = sourceCaption(value);
  if (String(transactionType || '').toLowerCase() === 'rent' || RENT.test(text)) return false;
  return SALE.test(text);
}

module.exports = { houseForSale, urgentRentalSale, commercialBuildingForSale, houseListingBecomesSale };
