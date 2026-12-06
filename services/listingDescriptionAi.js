'use strict';

// King → Agents → Manage → Edit → "Improve with AI" (Arthur, 6 Dec 2026:
// "AI would improve and add more stuff in terms of adding in the location,
// amenities around it"). It drafts a better description from the listing's
// own fields with the site's existing AI provider (services/llmProvider.js,
// the same one Maka AI and the staff assistant use). It only returns a draft:
// staff read it in the textarea and press Save themselves.
//
// Guard rails, enforced in code as well as asked of the model:
// - the contact / viewing sentence of the current description is kept;
// - an exact distance or travel time the listing never stated is cut;
// - the draft stays in the language of the current description.

const { getProviderClient, getTaskModel } = require('./llmProvider');

const MAX_DESCRIPTION = 1800;

function clean(value) {
  return String(value === null || value === undefined ? '' : value).replace(/\s+/g, ' ').trim();
}

function splitSentences(text) {
  return clean(text).match(/[^.!?]+(?:[.!?]+|$)/g)?.map((s) => s.trim()).filter(Boolean) || [];
}

// The sentence that tells a buyer how to reach the lister or book a viewing.
const CONTACT_RE = /\b(contact|call|whatsapp|phone|enquir|inquir|viewing|book a view|kubira|tukirire|wasiliana|piga simu)\b/i;
function contactSentence(description) {
  const sentences = splitSentences(description);
  for (let i = sentences.length - 1; i >= 0; i -= 1) {
    if (CONTACT_RE.test(sentences[i])) return sentences[i];
  }
  return '';
}

// "5 km", "10 minutes", "300m", "2 hrs": a number with a distance or time unit.
const EXACT_DISTANCE_RE = /\b\d+(?:[.,]\d+)?\s*(?:km|kms|kilomet\w*|mi|miles?|m|metres?|meters?|min|mins|minutes?|hrs?|hours?)\b/gi;
function stripInventedDistances(draft, sourceText) {
  const allowed = new Set((clean(sourceText).match(EXACT_DISTANCE_RE) || []).map((m) => m.toLowerCase().replace(/\s+/g, '')));
  return splitSentences(draft).filter((sentence) => {
    const found = sentence.match(EXACT_DISTANCE_RE) || [];
    return found.every((m) => allowed.has(m.toLowerCase().replace(/\s+/g, '')));
  }).join(' ');
}

function listingFacts(listing = {}) {
  const facts = {
    area: clean(listing.area),
    town: clean(listing.city || listing.town),
    district: clean(listing.district),
    listing_type: clean(listing.listing_type),
    property_type: clean(listing.property_type),
    transaction_type: clean(listing.transaction_type),
    price_ugx: Number(listing.price) > 0 ? Number(listing.price) : null,
    price_period: clean(listing.price_period) || null,
    bedrooms: Number(listing.bedrooms) > 0 ? Number(listing.bedrooms) : null,
    bathrooms: Number(listing.bathrooms) > 0 ? Number(listing.bathrooms) : null,
    land_size: Number(listing.land_size_value) > 0 ? `${listing.land_size_value} ${clean(listing.land_size_unit)}`.trim() : null,
    title: clean(listing.title),
    current_description: clean(listing.description).slice(0, MAX_DESCRIPTION)
  };
  Object.keys(facts).forEach((key) => { if (facts[key] === '' || facts[key] === null) delete facts[key]; });
  return facts;
}

const SYSTEM_PROMPT = [
  'You improve property listing descriptions for makaug, a Ugandan property site.',
  'Rewrite the description from the listing facts given as JSON. Write 90 to 170 words of plain prose in short paragraphs, no headings, no bullet points, no emoji, no hashtags.',
  'Open with what the property is, where it is and the price. Then add location context: the main road or corridor it is on, the nearby towns, and that Kampala is within reach where that is true.',
  'Mention nearby amenities (main roads, schools, hospitals or health centres, markets, malls, transport) only when they are real and well known for that exact area. If you are not sure a facility exists there, speak generally ("schools and shops nearby") instead of naming one.',
  'Hedge every location claim with words such as "nearby", "close to" or "within reach". Never state an exact distance, travel time or walking time in numbers, and never invent rooms, features, titles, utilities or facilities the facts do not give.',
  'Keep every fact the current description gives (price, size, rooms, tenure). Do not add a phone number, email or name.',
  'Write in the same language as current_description (English if it is empty).',
  'End with the contact and viewing sentence from the current description, copied word for word, if it has one.',
  'Reply with the description text only.'
].join('\n');

function buildMessages(listing) {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify(listingFacts(listing)) }
  ];
}

// Applies the code-side rules to whatever the model wrote.
function finishDraft(raw, listing = {}) {
  let draft = String(raw || '').replace(/^\s*["'“]|["'”]\s*$/g, '').replace(/\r/g, '').trim();
  draft = draft.replace(/^#+\s.*$/gm, '').replace(/^\s*[-*•]\s+/gm, '');
  const paragraphs = draft.split(/\n\s*\n/).map((p) => stripInventedDistances(p, listing.description)).filter(Boolean);
  draft = paragraphs.join('\n\n').trim();
  const contact = contactSentence(listing.description);
  if (contact && !clean(draft).includes(clean(contact))) {
    const withoutModelContact = draft.split(/\n\s*\n/).map((p) => splitSentences(p).filter((s) => !CONTACT_RE.test(s)).join(' ')).filter(Boolean).join('\n\n');
    draft = `${withoutModelContact}\n\n${contact}`.trim();
  }
  return draft.slice(0, MAX_DESCRIPTION * 2).trim();
}

async function improveListingDescription(listing = {}, { client = getProviderClient(), model } = {}) {
  if (!client) {
    const error = new Error('The AI writer is not set up on this server.');
    error.status = 503;
    throw error;
  }
  const useModel = model || getTaskModel('listing_description', 'gpt-4.1-mini');
  const completion = await client.chat.completions.create({
    model: useModel,
    temperature: 0.3,
    max_tokens: 600,
    messages: buildMessages(listing)
  });
  const draft = finishDraft(completion?.choices?.[0]?.message?.content || '', listing);
  if (!draft) {
    const error = new Error('The AI writer returned nothing usable. Try again.');
    error.status = 502;
    throw error;
  }
  return { description: draft, model: useModel };
}

module.exports = {
  improveListingDescription,
  buildMessages,
  finishDraft,
  contactSentence,
  stripInventedDistances,
  listingFacts,
  SYSTEM_PROMPT
};
