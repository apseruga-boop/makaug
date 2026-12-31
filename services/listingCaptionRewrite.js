'use strict';

// Arthur, 14 Dec 2026: an agent's advert went onto the staff desk word for word
// as the public description: "Money urgently needed! A hoouse for sale in
// namulanda- entebbe road! * 5 bedroomed, swimming pool, sitted on 36 decimals
// with a private milo land. Price is ugx. 400m". "It needs to be written
// properly, professionally ... whenever we get things from these people."
//
// professionalCaption() rewrites the agent's or owner's own text before it is
// put between the generated opening line (type, place, price) and the video /
// contact lines:
// - it uses the site's existing AI provider (services/llmProvider.js) when one
//   is set up, and keeps the draft only if it passes the checks below;
// - otherwise, or when the AI fails, times out or adds a figure the agent never
//   wrote, it falls back to a deterministic clean-up (casing, spelling, pushy
//   filler, the repeated price line). It never throws and never blocks intake.
// The agent's original text is kept unchanged in extra_fields.source_caption.

const { getProviderClient, getTaskModel } = require('./llmProvider');

const MAX_CAPTION = 1500;
const AI_TIMEOUT_MS = 8000;

function clean(value) {
  return String(value === null || value === undefined ? '' : value).replace(/\s+/g, ' ').trim();
}

// Common misspellings in Ugandan property adverts. Whole words only.
const TYPO_FIXES = [
  // "munyonyo mulungu hse at 120m shs" (a broker's video, 18 Dec 2026).
  [/\b(?:hoouse|housse|hause|huose|houes|hosue|houss|hse)\b/gi, 'house'],
  [/\b(?:hoouses|hauses|huoses)\b/gi, 'houses'],
  [/\b(\d{1,2})\s*-?\s*bed\s*roome?d\b/gi, (_m, n) => (Number(n) === 1 ? '1 bedroom' : n + ' bedrooms')],
  [/\bbed\s*roome?d\b/gi, 'bedroom'],
  [/\b(?:bedroms|bedromms|bedrrooms|bedrooom?s)\b/gi, 'bedrooms'],
  [/\b(?:bathroms|bathromms|bathrooom?s)\b/gi, 'bathrooms'],
  [/\b(?:sitted|siting|seated|sited)\s+on\b/gi, 'sitting on'],
  [/\bm(?:ilo|olo|airo|iilo)\b(?=\s+(?:land|title|tittle))/gi, 'mailo'],
  [/\btittle\b/gi, 'title'],
  [/\bswiming\b/gi, 'swimming'],
  [/\b(?:availlable|availabe|avilable|availble)\b/gi, 'available'],
  [/\b(?:comercial|commecial)\b/gi, 'commercial'],
  [/\b(?:negotiabe|negociable|negotiatable|negotible)\b/gi, 'negotiable'],
  [/\bnego\b\.?/gi, 'negotiable'],
  [/\b(?:aprox|approx)\b\.?/gi, 'approximately'],
  [/\bacess\b/gi, 'access'],
  [/\bself\s+contained\b/gi, 'self-contained'],
  [/\bboys\s+quarters?\b/gi, "boys' quarters"],
  // "LAND F0R SALE ... I deal for real estate or industrial activities" (Kira,
  // 14 Dec 2026): a zero for the O, and "I deal" for "ideal".
  [/\bf0r\b/gi, 'for'],
  [/\bi[ -]deal(?=\s+(?:for|use)\b)/gi, 'ideal'],
  // Common video-frame OCR misreads (24 Dec 2026).
  [/(\b\d{2,3}\s*(?:x|by|\*)\s*\d{2,3})1t\b/gi, '$1ft'],
  [/\bS(bed\s*rooms?|bedrooms?)\b/g, '5 $1'],
  [/\bseit\s+contained\b/gi, 'self-contained'],
  [/\bfumished\b/gi, 'furnished'],
  [/\bmaliotand\b/gi, 'mailo land'],
  [/\bboysquetars?\b/gi, "boys' quarters"],
  [/\b(\d{1,2})\s*bativoom\b/gi, '$1 bathroom'],
  [/\bmasska\b/gi, 'Masaka'],
  [/\bawalkable\b/gi, 'a walkable'],
  [/\barce\b/gi, 'acre'],
  [/\b(W|w)are\s+(houses?)\b/g, '$1are$2'],
  [/\bWARE\s+(HOUSES?)\b/g, 'WARE$1']
];

// The spelling fixes that change what a caption is read as (a "hoouse" is a
// house, "5 bedroomed" is 5 bedrooms). Used by the intake parser too, so they
// must not change punctuation the parser's own patterns rely on.
const PARSE_TYPO_COUNT = 6;

// "4&half acres" (a school on Kabaka's land, 31 Dec 2026) went live on half an
// acre: only the "half acres" was read. "Two and a half acres" and "4 1/2
// acres" are the same figure written other ways.
const COUNT_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const AND_A_HALF = new RegExp(String.raw`(?<![\d.,/])\b(\d{1,4}|${Object.keys(COUNT_WORDS).join('|')})\s*(?:(?:and|&|\+)\s*(?:an?\s+)?(?:half|1\s*/\s*2|½)|½|\s1\s*/\s*2)\s*(?:of\s+)?(?:an?\s+)?(acre|acer|decimal|hectare)s?\b`, 'gi');

function writeOutHalves(text = '') {
  return String(text || '').replace(AND_A_HALF, (_m, count, unit) => {
    const whole = COUNT_WORDS[String(count).toLowerCase()] || Number(count);
    return `${whole + 0.5} ${String(unit).toLowerCase().replace('acer', 'acre')}s`;
  });
}

function fixParsingTypos(text = '') {
  let out = writeOutHalves(text);
  for (const [re, to] of TYPO_FIXES.slice(0, PARSE_TYPO_COUNT)) out = out.replace(re, to);
  return out.replace(/\bm(?:ilo|olo|airo|iilo)\b(?=\s+(?:land|title|tittle))/gi, 'mailo')
    .replace(/(\b\d{2,3}\s*(?:x|by|\*)\s*\d{2,3})1t\b/gi, '$1ft')
    .replace(/\bS(bed\s*rooms?|bedrooms?)\b/g, '5 $1')
    .replace(/\barce\b/gi, 'acre')
    .replace(/\bacer(s?)\b/gi, 'acre$1')
    // "A ware house for sale in Mpererwe" (30 Dec 2026) went live as land.
    .replace(/\bware\s+(houses?)\b/gi, 'ware$1')
    // "I deal for industrial activities" is "ideal for": read as a use, not as
    // what is for sale.
    .replace(/\bi[ -]deal(?=\s+(?:for|use)\b)/gi, 'ideal');
}

function fixTypos(text = '') {
  let out = String(text || '');
  for (const [re, to] of TYPO_FIXES) out = out.replace(re, to);
  return out;
}

// Pushy filler that says nothing about the property. A whole sentence only.
const PUSHY_SENTENCE = /^(?:money\s+(?:is\s+)?(?:urgently\s+)?needed|urgent(?:ly)?(?:\s+(?:sale|money|deal))?|quick\s+(?:deal|sale|money)|hot\s+(?:deal|cake)|very\s+cheap|cheap\s+deal|deal\s+of\s+the\s+(?:day|week|year)|don'?t\s+miss(?:\s+(?:out|this))?|do\s+not\s+miss(?:\s+(?:out|this))?|hurry(?:\s+up)?(?:\s+now)?|call\s+now|act\s+(?:fast|now)|first\s+come,?\s+first\s+served?|grab\s+(?:it|this)(?:\s+now)?)$/i;

// The same filler opening a sentence that goes on: "QUICK DEAL 15 DECIMALS ...".
const PUSHY_PREFIX = new RegExp(PUSHY_SENTENCE.source.slice(0, -1) + String.raw`\s*[:,;\-–]?\s+(?=\S)`, 'i');

// A sentence that only restates the asking price, which the opening line gives.
const PRICE_ONLY_SENTENCE = /^(?:(?:the\s+)?(?:asking\s+|selling\s+|sale\s+|last\s+)?price\s*(?:is|:|at|of)?|selling\s+(?:at|for)?|going\s+(?:at|for)|asking|at)\s*\(?\s*(?:ugx|ushs?|shs?|usd|us\$|\$)?\.?\s*#?\d[\d,.]*\s*(?:m|mn|million|bn|billion|k|thousand)?\s*(?:ugx|ushs?|shs?|usd|dollars?)?\s*\)?\s*(?:only)?\s*(?:\(?\s*(?:negotiable|slightly\s+negotiable)\s*\)?)?\s*(?:\(\s*reduced\s+from\s+([^)]+)\))?\s*(?:only)?$/i;

// A sentence that only restates the asking price, however it opens: "Priced at
// UGX 650 million each." (Kira, 14 Dec 2026, written by the AI rewrite). The
// opening line of the description already gives the price.
const PRICE_RESTATED_SENTENCE = /^(?:priced(?:\s+at)?|the\s+asking\s+price\s+is|asking\s+price)\s*:?\s*(?:ugx|ushs?|shs?|usd|us\$|\$)?\.?\s*#?\d[\d,.]*\s*(?:m|mn|million|bn|billion|k|thousand)?\s*(?:ugx|ushs?|shs?|usd|dollars?)?\s*(?:each|per\s+(?:acre|plot|decimal|unit))?\s*(?:\(?\s*(?:slightly\s+)?negotiable\s*\)?)?$/i;

// Tenure the agent never wrote is not added: "titled" stays "titled".
const TENURE_WORDS = [
  [/\bmailo\b/i, /\bm(?:ailo|ilo|olo|airo|iilo)\b/i],
  [/\bfreehold\b/i, /\bfree\s*hold\b/i],
  [/\bleasehold\b/i, /\blease\s*hold\b/i]
];

function dropInventedTenure(draft = '', source = '') {
  let out = String(draft || '');
  for (const [inDraft, inSource] of TENURE_WORDS) {
    if (inDraft.test(out) && !inSource.test(String(source || ''))) {
      out = out.replace(new RegExp('\\s*' + inDraft.source.replace(/\\b/g, ''), 'gi'), '');
    }
  }
  return out.replace(/\s{2,}/g, ' ').replace(/\s+([,.;])/g, '$1').trim();
}

// The asking price written inside a sentence of facts, which the opening line
// already gives: "37 Acres each at UGX 650m titled in Kira Shimon" (14 Dec
// 2026). Only a plain figure straight after at / @ / for / price, never a
// "per acre" or "each" price, a range, a dollar figure or a reduced-from price.
const INLINE_ASKING_PRICE = /(?<!\b(?:reduced|down|dropped|cut)\s)(?<!\bfrom\s)(?:\s+(?<!\b(?:acres?|plots?|decimals?|units?)\s{1,3})\b(?:at|for|@)\s*|\s*[,;]?\s*\b(?:asking\s+|selling\s+|sale\s+)?price\s*(?:is|of|:)?\s*)(?:ugx|ushs?|shs)\.?\s*#?\d[\d,.]*\s*(?:m|mn|million|bn|billion|k)?\b(?!\s*(?:per\b|each\b|\/|a\s+month|monthly|to\b|-|–|or\b|and\b))/gi;

function dropInlineAskingPrice(text = '') {
  return String(text || '').split(/(?<=[.!?])\s+/).map((sentence) => {
    const stripped = sentence.replace(INLINE_ASKING_PRICE, '');
    // "The asking price is UGX 85 million, slightly negotiable." went live as
    // "The, slightly negotiable." (30 Dec 2026).
    const left = stripped === sentence ? null : stripped.replace(/[^A-Za-z]+/g, ' ').trim()
      .match(/^(?:the\s*)?(?:(?:is|at|of|for|but|and)\s+)*(?:(slightly|a little|a bit|still)\s+)?(?:negotiable|negotiatble)$/i);
    if (left) return `The price is ${left[1] ? `${left[1].toLowerCase()} ` : ''}negotiable.`;
    // Keep the sentence if taking the price out leaves almost nothing.
    if (stripped.replace(/[^A-Za-z]/g, '').length < 12) return sentence;
    return stripped.replace(/\s+([,.;])/g, '$1').replace(/\s{2,}/g, ' ');
  }).join(' ');
}

const PICTOGRAPHIC = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}]/gu;

function titleCase(words = '') {
  return String(words).toLowerCase().replace(/(^|[\s(\-–/])([a-z])/g, (_m, a, b) => a + b.toUpperCase());
}

function escapeRe(text = '') {
  return String(text).replace(/[.*+?^$\{}()|[\]\\]/g, '\\$&');
}

function splitSentences(text = '') {
  // "1.5bn" and "2.5 acres" are one figure, not the end of a sentence.
  return (clean(text).match(/(?:[^.!?]|\.(?=\d))+(?:[.!?]+|$)/g) || []).map((s) => s.trim()).filter(Boolean);
}

function isShouting(sentence = '') {
  const letters = sentence.replace(/[^A-Za-z]/g, '');
  if (letters.length < 8) return false;
  const upper = letters.replace(/[^A-Z]/g, '').length;
  return upper / letters.length > 0.6;
}

/**
 * The deterministic clean-up. Facts are never changed: only casing, spelling,
 * spacing, decoration, pushy filler and the price line the opening repeats.
 */
function cleanupCaption(caption = '', facts = {}) {
  let text = String(caption || '').replace(/\r/g, '\n');
  text = text.replace(PICTOGRAPHIC, ' ');
  // Bullets and WhatsApp bold/italic markers.
  text = text.replace(/(^|\n)\s*(?:[*•\-–]|\d+[.)])\s+/g, '$1').replace(/[*_~]+/g, ' ');
  // One line, one sentence: a line break with no stop after it ends a sentence.
  text = text.split(/\n+/).map((line) => clean(line)).filter(Boolean)
    .map((line) => (/[.!?:,;]$/.test(line) ? line : line + '.')).join(' ');
  text = fixTypos(text);
  text = text
    .replace(/([!?.])\1+/g, '$1')
    .replace(/!/g, '.')
    .replace(/\(\s+/g, '(').replace(/\s+\)/g, ')')
    .replace(/\s+([,.;:?])/g, '$1')
    .replace(/([,;:])(?=[A-Za-z])/g, '$1 ')
    .replace(/\b([A-Za-z]{3,})-\s+(?=[A-Za-z])/g, '$1, ')
    .replace(/\bwith\s+(?:a\s+)?(private\s+)?mailo\s+land\b(?!\s+title)/gi, (_m, priv) => 'on ' + (priv ? 'private ' : '') + 'mailo land')
    .replace(/\bugx\s*\.\s*/gi, 'UGX ')
    .replace(/\b(?:ugx|ushs?|shs)\b\.?/gi, 'UGX')
    .replace(/\busd\b/gi, 'USD')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const kept = [];
  for (const raw of splitSentences(text)) {
    let sentence = raw.replace(/[.]+$/, '').trim();
    if (!sentence || /^[\W_]+$/.test(sentence)) continue;
    if (PUSHY_SENTENCE.test(sentence)) continue;
    sentence = sentence.replace(PUSHY_PREFIX, '').trim();
    if (!sentence) continue;
    if (PRICE_RESTATED_SENTENCE.test(sentence)) continue;
    const priceOnly = sentence.match(PRICE_ONLY_SENTENCE);
    if (priceOnly) {
      if (/negotiable/i.test(sentence)) kept.push('The price is negotiable');
      if (priceOnly[1]) kept.push('Price reduced from ' + clean(priceOnly[1]));
      continue;
    }
    if (isShouting(sentence)) sentence = sentence.toLowerCase();
    kept.push(sentence);
  }
  let out = kept.map((s) => s.charAt(0).toUpperCase() + s.slice(1) + '.').join(' ');

  // Place names: the resolved area, town and district, and any "<name> road".
  const places = [facts.area, facts.city, facts.district, facts.region]
    .map(clean).filter((p) => p && p.length > 2);
  for (const place of places) {
    out = out.replace(new RegExp('\\b' + escapeRe(place) + '\\b', 'gi'), place);
  }
  const ROAD_LEAD = /^(?:the|a|an|on|off|main|along|of|to|tarmac|access|murram|good|near|from|with|and|in|at|located|is|by)$/i;
  out = out.replace(/\b([a-z][a-z'-]{2,}(?:\s+[a-z][a-z'-]{2,})?)\s+(road|rd|street|highway|bypass|by-pass)\b/gi, (m, name, kind) => {
    const road = kind.toLowerCase() === 'rd' ? 'road' : kind;
    const parts = name.split(/\s+/);
    if (ROAD_LEAD.test(parts[0])) {
      if (parts.length === 2 && !ROAD_LEAD.test(parts[1])) return parts[0] + ' ' + titleCase(parts[1] + ' ' + road);
      return m;
    }
    return titleCase(name + ' ' + road);
  });
  out = dropInlineAskingPrice(out);
  out = out
    .replace(/\bugx\b/gi, 'UGX')
    .replace(/\bkampala\b/gi, 'Kampala')
    .replace(/\buganda\b/gi, 'Uganda')
    .replace(/\s{2,}/g, ' ')
    .replace(/\.\s*\./g, '.')
    .trim();
  return out.slice(0, MAX_CAPTION);
}

// Every figure the draft states must be one the agent wrote.
function numbersIn(text = '') {
  return (String(text || '').replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\d+(?:\.\d+)?/g) || []);
}

function draftKeepsFacts(draft = '', source = '') {
  const allowed = new Set([...numbersIn(source), ...numbersIn(fixTypos(source))]);
  return numbersIn(draft).every((n) => allowed.has(n));
}

// "Commercial building for sale in ntinda making 150m selling $5m" (29 Dec
// 2026) went live as "measuring 150 square meters". "150m" after making,
// earning or collecting is 150 million shillings the building earns, and a
// bare "m" on a figure is millions in an advert unless the agent wrote square
// metres. A size the draft states must be a size the agent wrote: the same
// figure, followed by a unit of area or length.
const DRAFT_METRIC_SIZE = /(\d+(?:\.\d+)?)\s*(?:square\s+met(?:er|re)s?|sq\.?\s*m(?:et(?:er|re)s?)?\b|sqm\b|m²|m2\b|met(?:er|re)s?\b)/gi;

function draftKeepsSizes(draft = '', source = '') {
  const text = String(source || '').replace(/(\d),(?=\d{3}\b)/g, '$1');
  DRAFT_METRIC_SIZE.lastIndex = 0;
  let found;
  while ((found = DRAFT_METRIC_SIZE.exec(String(draft || '').replace(/(\d),(?=\d{3}\b)/g, '$1'))) !== null) {
    const figure = found[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const written = new RegExp(`(?<![\\d.])${figure}\\s*(?:square|sq\\.?\\s*m|sqm|m²|m2\\b|met(?:er|re)s?\\b|mtrs?\\b|m\\s+(?:away\\s+)?(?:off|from|frm|to)\\b)`, 'i');
    if (!written.test(text)) return false;
  }
  return true;
}

// "The price is negotiable." (29 Dec 2026) was written onto 36 acres whose
// agent said only "at 750 per acre". Whether a price can move is the agent's
// to say: a draft that says so when the text does not loses that sentence,
// and a draft that works it into another sentence is not used.
const ONLY_NEGOTIABLE = /^(?:(?:the\s+)?(?:asking\s+)?price\s+is\s+)?(?:slightly\s+|a\s+little\s+)?negotiable$/i;

function dropInventedNegotiable(draft = '', source = '') {
  const said = fixTypos(String(source || ''));
  if (/\bnegotiab|\bneg\b/i.test(said)) return String(draft || '');
  const kept = splitSentences(String(draft || '')).filter((sentence) => !ONLY_NEGOTIABLE.test(sentence.replace(/[.!?]+$/, '').trim()));
  const out = kept.join(' ');
  return /\bnegotiab/i.test(out) ? '' : out;
}

const CONTACT_DETAIL = /(?:\+?\d[\d\s-]{8,}\d|@[a-z0-9-]+\.|https?:\/\/|www\.)/i;

const SYSTEM_PROMPT = [
  'You tidy up the description an agent or owner wrote for a property listing on makaug, a Ugandan property site.',
  'Rewrite the text so it reads professionally: correct grammar, spelling, punctuation and capitalisation. Capitalise place names (for example Namulanda, Entebbe Road, Kira) and write "mailo" for mailo land.',
  'Keep every fact exactly as given: rooms, sizes, tenure, features, location and any price history. Never add a fact, feature, distance, amenity or number that the text does not give.',
  'Money is never a size. In these adverts "m" straight after a figure means million shillings ("150m" is UGX 150 million) and "k" means thousand. A figure after making, earning, collecting, income, revenue or rent is what the property earns: write "making 150m" as "It makes UGX 150M" (keep "a month" or "a year" only if the text says so). Write square metres only where the text itself says sqm, square metres or m².',
  'Do not state the asking price: the listing already shows it in its first line. Keep "negotiable" if the text says so.',
  'Remove pushy or desperate filler such as "Money urgently needed!", "Hurry!", "Call now", and remove emoji, hashtags, stars and bullet points.',
  'Do not add a phone number, email, link, name or contact instruction.',
  'Write one or two short plain sentences or a short paragraph, in the same language as the text.',
  'Reply with the rewritten text only.'
].join('\n');

function buildMessages(caption = '', facts = {}) {
  const context = {
    text: clean(caption).slice(0, MAX_CAPTION),
    listing_type: clean(facts.listingType) || undefined,
    property_type: clean(facts.propertyType) || undefined,
    area: clean(facts.area) || undefined,
    district: clean(facts.district) || undefined
  };
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify(context) }
  ];
}

function finishAiDraft(raw = '', caption = '', _facts = {}) {
  let draft = clean(String(raw || '').replace(/^\s*["'“]|["'”]\s*$/g, '').replace(/^\s*[-*•]\s+/gm, ''));
  if (!draft) return '';
  if (CONTACT_DETAIL.test(draft) && !CONTACT_DETAIL.test(caption)) return '';
  if (!draftKeepsFacts(draft, caption)) return '';
  // An income read as a size ("making 150m" → "measuring 150 square meters").
  if (!draftKeepsSizes(draft, caption)) return '';
  if (draft.length > Math.max(400, clean(caption).length * 2 + 200)) return '';
  // The model's own restated price or pushy line goes the same way as ours.
  draft = splitSentences(draft).filter((s) => {
    const bare = s.replace(/[.!?]+$/, '').trim();
    return !PUSHY_SENTENCE.test(bare) && !PRICE_ONLY_SENTENCE.test(bare) && !PRICE_RESTATED_SENTENCE.test(bare);
  }).map((s) => s.replace(PUSHY_PREFIX, '')).filter((s) => {
    const bare = s.replace(/[.!?]+$/, '').trim();
    return Boolean(bare);
  }).join(' ');
  draft = dropInventedTenure(draft, caption);
  draft = dropInventedNegotiable(draft, caption);
  if (!draft) return '';
  // "I deal for" is "ideal for".
  draft = fixTypos(draft);
  draft = dropInlineAskingPrice(draft);
  return draft.replace(/!/g, '.').trim();
}

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error('ai_timeout')), ms); })
  ]).finally(() => clearTimeout(timer));
}

/**
 * { text, method: 'ai' | 'cleanup' | 'empty', model?, reason? }. Never throws.
 */
async function professionalCaption(caption = '', facts = {}, { client, model, timeoutMs = AI_TIMEOUT_MS, useAi = true } = {}) {
  const source = String(caption || '');
  if (!clean(source)) return { text: '', method: 'empty' };
  let fallbackReason = 'ai_not_configured';
  if (useAi && process.env.LISTING_CAPTION_AI_REWRITE !== 'off') {
    try {
      const ai = client === undefined ? getProviderClient() : client;
      if (ai) {
        const useModel = model || getTaskModel('listing_caption_rewrite', 'gpt-4.1-mini');
        const completion = await withTimeout(ai.chat.completions.create({
          model: useModel,
          temperature: 0.2,
          max_tokens: 500,
          messages: buildMessages(source, facts)
        }), timeoutMs);
        const draft = finishAiDraft(completion?.choices?.[0]?.message?.content || '', source, facts);
        if (draft) return { text: draft.slice(0, MAX_CAPTION), method: 'ai', model: useModel };
        fallbackReason = 'ai_draft_failed_checks';
      }
    } catch (error) {
      fallbackReason = error?.message === 'ai_timeout' ? 'ai_timeout' : 'ai_error';
    }
  }
  try {
    return { text: cleanupCaption(source, facts), method: 'cleanup', reason: fallbackReason };
  } catch (_error) {
    return { text: clean(source).slice(0, MAX_CAPTION), method: 'cleanup', reason: 'cleanup_error' };
  }
}

module.exports = {
  professionalCaption,
  cleanupCaption,
  fixTypos,
  fixParsingTypos,
  writeOutHalves,
  finishAiDraft,
  draftKeepsFacts,
  draftKeepsSizes,
  buildMessages,
  PUSHY_SENTENCE,
  PRICE_ONLY_SENTENCE,
  PRICE_RESTATED_SENTENCE,
  dropInventedTenure,
  dropInventedNegotiable,
  dropInlineAskingPrice,
  PUSHY_PREFIX,
  SYSTEM_PROMPT
};
