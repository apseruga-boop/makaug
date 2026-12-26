const controlRoom = require('./agent007ControlRoom');
const filmLanguages = require('./filmLanguageService');
const { fixParsingTypos } = require('./listingCaptionRewrite');

const EMPLOYEE_INTAKE_TRIGGER = 'Agent 007';

const EMPLOYEE_INTAKE_STEPS = Object.freeze([
  'employee_intake_role',
  'employee_pitch_contact',
  'employee_pay_link_who',
  'employee_pay_link_lookup',
  'employee_pay_link_confirm',
  'employee_pay_link_prospect',
  'employee_agent_existing',
  'employee_agent_lookup',
  'employee_agent_confirm',
  'employee_new_agent_details',
  'employee_customer_details',
  'employee_identity_photo',
  'employee_agent_logo',
  'employee_intake_confirm',
  'employee_intake_fix',
  'employee_agent_pay_link',
  'employee_property_count',
  'employee_property_media',
  // The control room (14 Nov 2026): owner film, how-to videos, a private
  // owner's payment link, who still owes, look someone up.
  ...controlRoom.CONTROL_ROOM_STEPS
]);

function cleanText(value = '') {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function cleanEmployeePropertyCaption(value = '') {
  const lines = String(value || '')
    .replace(/\r/g, '\n')
    .split(/\n+/)
    .map((line) => cleanText(line))
    .filter(Boolean)
    .filter((line) => !/^(?:forwarded(?:\s+many\s+times)?|forwarded\s+message)$/i.test(line));
  return cleanText(lines.join(' '))
    .replace(/^(?:forwarded(?:\s+many\s+times)?|forwarded\s+message)\s*[:\-–—]?\s*/i, '')
    .trim();
}

function employeePriceLabel(facts = {}) {
  const metadata = facts.priceMetadata && typeof facts.priceMetadata === 'object'
    ? facts.priceMetadata
    : {};
  const currency = cleanText(metadata.price_original_currency || metadata.price_currency || 'UGX').toUpperCase();
  const amount = Number(metadata.price_original || metadata.price || facts.price || 0);
  if (!Number.isFinite(amount) || amount <= 0) return '';
  return `${currency} ${Math.round(amount).toLocaleString('en-GB')}`;
}

// "5-bedroom house for sale" when the type and rooms are known (14 Dec 2026),
// so the opening line says what the property is.
const LABEL_PROPERTY_NOUNS = Object.freeze({
  house: 'house', villa: 'villa', bungalow: 'bungalow', mansion: 'house', townhouse: 'townhouse',
  apartment: 'apartment', condo: 'apartment', duplex: 'duplex', maisonette: 'maisonette', cottage: 'cottage'
});

function employeeListingLabel(listingType = '', { propertyType = '', bedrooms = null } = {}) {
  const type = cleanText(listingType).toLowerCase();
  const noun = LABEL_PROPERTY_NOUNS[cleanText(propertyType).toLowerCase()];
  if (noun && (type === 'sale' || type === 'rent')) {
    const beds = Number(bedrooms) >= 1 && Number(bedrooms) <= 30 ? `${Number(bedrooms)}-bedroom ` : '';
    const label = `${beds}${noun} ${type === 'sale' ? 'for sale' : 'for rent'}`;
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  return ({
    sale: 'Property for sale',
    rent: 'Rental property',
    land: 'Land for sale',
    commercial: 'Commercial property',
    student: 'Student accommodation'
  })[cleanText(listingType).toLowerCase()] || 'Property listing';
}

function sentence(value = '') {
  const text = cleanText(value);
  if (!text) return '';
  const capitalized = `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
  return /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;
}

function buildEmployeePublicDescription({
  caption = '',
  facts = {},
  listerName = '',
  videoCount = 0,
  keyFrameCount = 0,
  // The agent's text after services/listingCaptionRewrite (14 Dec 2026). When
  // it is given it replaces the raw caption; the raw caption stays in
  // extra_fields.source_caption.
  rewrittenCaption = null,
  propertyType = ''
} = {}) {
  const cleanCaption = cleanEmployeePropertyCaption(caption);
  const location = [facts.locationPatch?.area, facts.locationPatch?.district]
    .map(cleanText)
    .filter((value, index, values) => value && values.indexOf(value) === index)
    .join(', ');
  const price = employeePriceLabel(facts);
  const label = propertyType
    ? employeeListingLabel(facts.listingType, { propertyType, bedrooms: facts.bedroomDraft?.bedrooms })
    : employeeListingLabel(facts.listingType);
  const lead = `${label}${location ? ` in ${location}` : ''}${price ? `, listed at ${price}` : ''}.`;
  const rewritten = typeof rewrittenCaption === 'string' ? cleanText(rewrittenCaption) : '';
  const sourceDetail = rewritten ? sentence(rewritten) : (cleanCaption ? sentence(cleanCaption) : '');
  const videoDetail = Number(videoCount) > 0
    ? `Watch ${Number(videoCount) === 1 ? 'the attached video tour' : `the ${Number(videoCount)} attached video tours`}${Number(keyFrameCount) > 0 ? ` and view ${Number(keyFrameCount)} photo${Number(keyFrameCount) === 1 ? '' : 's'} from the video` : ''} before enquiring.`
    : '';
  const contact = cleanText(listerName)
    ? `Contact ${cleanText(listerName)} to confirm current availability, full specifications and viewing arrangements.`
    : 'Contact the listed agent to confirm current availability, full specifications and viewing arrangements.';
  return [lead, sourceDetail, videoDetail, contact].filter(Boolean).join(' ').slice(0, 2000);
}

function digits(value = '') {
  return String(value || '').replace(/\D/g, '');
}

// What is left of a message once the quotes, stars and full stop a phone adds are off it.
function bareKeyText(value = '') {
  return cleanText(value).toLowerCase().replace(/^[\s"'“”‘’*_]+|[\s"'“”‘’*_.!?,;:]+$/g, '');
}

/**
 * "Agent 007", however a thumb types it: Agent 007, agent007, AGENT-007,
 * Agent OO7, "Agent 007." On 14 Nov 2026 a new member of staff typed AGENT007,
 * twice, and was asked whether she wanted to find a broker. It is still the
 * whole message: "Agent 007 please" is a sentence, not the key.
 */
function isEmployeeIntakeTrigger(value = '') {
  return /^agent[\s\-_.]*[0o]\s*[0o]\s*7$/.test(bareKeyText(value));
}

/**
 * The number on its own: "007". Only the key from a number that is already
 * staff (routes/whatsapp.js asks), and only when they are not half way through
 * something, where 007 could be part of what they are typing.
 */
function isEmployeeIntakeShortTrigger(value = '') {
  return /^[0o]\s*[0o]\s*7$/.test(bareKeyText(value));
}

function isEmployeeIntakeStep(value = '') {
  return EMPLOYEE_INTAKE_STEPS.includes(String(value || '').trim());
}

function isEmployeeIntakeComplete(value = '') {
  // Keep the command exact so captions containing the word "complete" are not
  // closed accidentally, while accepting the small mobile-keyboard typos seen
  // in real employee batches. The bold stars and a full stop are not words:
  // 28 Nov 2026, an agent told to type *COMPLETE* typed "COMPLETE *", and the
  // batch stayed open while the team was told of a message nobody could place.
  const bare = cleanText(String(value || '').replace(/[*_~`]+/g, ' ').replace(/[.!]+\s*$/, ''));
  // 30 Nov 2026: "Compete", typed by Arthur to close a batch.
  return /^(?:complete|completed|done|clomplete|complte|compelete|compete|complet|comlete|completee|complette)(?:\s+(?:complete|completed|done|clomplete|complte|compelete|compete|complet|comlete|completee|complette))?$/i.test(bare);
}

/**
 * Walking away from an unfinished batch.
 *
 * COMPLETE only closes a batch that is actually finishable. When it refuses —
 * a property still missing its media, say — there was previously no way out at
 * all, and anything typed instead got stored as that property's caption. An
 * employee who wrote "Close the batch" ended up creating a property called
 * "Close the batch". This is the exit.
 */
function isEmployeeIntakeCancel(value = '') {
  const clean = cleanText(value).toLowerCase().replace(/[.!]+$/, '');
  return /^(?:cancel|cancel (?:the )?batch|close (?:the )?batch|end (?:the )?batch|stop|stop (?:the )?batch|exit|quit|abort|leave|nevermind|never mind|start over|restart)$/i.test(clean);
}

/**
 * Does this text look like it is describing a property at all?
 *
 * Any message at the media step that was not COMPLETE used to be saved as the
 * pending caption, so ordinary conversation — "close the batch", "hello",
 * "thanks" — silently became a phantom property with no media, which then
 * blocked the batch from ever completing. A caption has to carry at least one
 * property signal: a keyword, a number of rooms, a price, or a size.
 */

/**
 * The Luganda and Swahili words agents actually write, turned into the English
 * the caption parser reads. Used for understanding only — the agent's own words
 * are what get stored and shown to the moderator.
 *
 *   "Ennyumba ya kupangisa e Ntinda, ebisenge bisatu, 800k buli mwezi"
 *     -> "house for rent e Ntinda, 3 bedrooms, 800k per month"
 *   "Nyumba ya kupangisha Ntinda, vyumba 3, shilingi laki nane kwa mwezi"
 *     -> "house for rent Ntinda, 3 bedrooms, UGX 800000 per month"
 */
const LOCAL_NUMBER_WORDS = {
  // Swahili
  moja: 1, mbili: 2, tatu: 3, nne: 4, tano: 5, sita: 6, saba: 7, nane: 8, tisa: 9, kumi: 10,
  // Luganda
  emu: 1, kimu: 1, kimú: 1, bibiri: 2, bbiri: 2, bisatu: 3, ssatu: 3, bina: 4, nnya: 4,
  bitaano: 5, ttaano: 5, mukaaga: 6, musanvu: 7, munaana: 8, mwenda: 9, kkumi: 10
};
const LOCAL_NUMBER_RE = `(?:\\d+(?:[.,]\\d+)?|${Object.keys(LOCAL_NUMBER_WORDS).join('|')})`;

function localNumber(token = '') {
  const t = String(token || '').toLowerCase();
  if (Object.prototype.hasOwnProperty.call(LOCAL_NUMBER_WORDS, t)) return LOCAL_NUMBER_WORDS[t];
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/**
 * Advert text as a parser can read it.
 *
 * Brokers decorate adverts with WhatsApp's "fancy" letters — 𝗤𝗨𝗜𝗖𝗞 𝗦𝗔𝗟𝗘,
 * 𝟮𝟱 𝗗𝗘𝗖𝗜𝗠𝗔𝗟𝗦 — which are Mathematical Alphanumeric Symbols, not letters
 * and digits, so "𝟮𝟱" is not 25 to a regex. On 26 Oct 2026 two of fourteen
 * forwarded adverts were lost that way, and their photos were glued to the
 * advert before them. NFKC folds those code points back to ASCII; only the
 * fancy ranges are folded, so "m²" and friends are left alone. Hashtags are
 * words too: "#MUKONO_NSAMBWE ESTATE" is Mukono, not a token the location
 * resolver has never seen.
 */
function foldAdvertText(value = '') {
  let text = String(value || '');
  if (!text) return text;
  // Mathematical Alphanumeric Symbols (U+1D400–U+1D7FF), enclosed/fullwidth
  // letters and digits (U+FF01–U+FF5E), circled numbers (U+2460–U+24FF).
  text = text.replace(/[\u{1D400}-\u{1D7FF}！-～①-⓿]+/gu, (run) => run.normalize('NFKC'));
  // Only word-like tags: "#MUKONO_NSAMBWE", "#TITLED". A price written as
  // "#180m" or "#2.5m" stays as it is for the price scan, which reads it.
  text = text.replace(/#([A-Za-z]\w*)/g, (_m, tag) => ' ' + tag.replace(/_+/g, ' ') + ' ');
  return text;
}

function withEnglishPropertyTerms(value = '') {
  // "A hoouse ... 5 bedroomed ... milo land" (14 Dec 2026) went to review as
  // land with no bedrooms: the spelling hid the house and its rooms.
  let text = fixParsingTypos(foldAdvertText(value));
  if (!text) return text;
  const before = text;
  // Money first, while the number words are still words.
  const money = (multiplier) => (_m, n) => {
    const v = localNumber(n);
    return v ? ` UGX ${Math.round(v * multiplier)} ` : _m;
  };
  // "Nina ttaaka50ku100.kyapa.mungalo mulukwanga,milion.30" (23 Dec 2026, a
  // seller writing in Luganda: land of 50 by 100, the title in hand, 30
  // million) was read as a search for a house in Kasese's Kyapa parish, and
  // a buyer's lead went to an agent. "Milion" with one l, a stop between it
  // and its figure, and "obukade" with one d are how the millions are written.
  // A figure before the word ("1.5 million 2 bedrooms") is the million, and
  // the number after it is something else.
  text = text
    .replace(new RegExp(`\\blaki\\s+(${LOCAL_NUMBER_RE})\\b`, 'gi'), money(100000))
    .replace(new RegExp(`(?<!\\d[.,]?\\s*)\\b(?:mil+ioni|mil+ion[iy]?|obukad+e|bukad+e)[\\s.,:]+(\\d{1,4}(?:[.,]\\d{1,2})?(?!\\d)|${Object.keys(LOCAL_NUMBER_WORDS).join('|')})\\b`, 'gi'), money(1000000))
    .replace(/\b(?:akakadde|kakadde)(?:\s+kamu)?\b/gi, ' UGX 1000000 ')
    .replace(new RegExp(`\\b(?:emitwalo|mitwalo)\\s+(${LOCAL_NUMBER_RE})\\b`, 'gi'), money(10000))
    .replace(/\b(?:shilingi|shillingi|ssente|sente)\b(?!\s+UGX)/gi, ' UGX ')
    .replace(/\bUGX\s+UGX\b/g, 'UGX');
  // Rooms: "ebisenge bisatu", "vyumba 3", "vyumba vitatu".
  text = text.replace(
    new RegExp(`\\b(?:ebisenge|bisenge|ebisenge\\s+by'?okwebakamu|vyumba|vyumba\\s+vya\\s+kulala)\\s+(?:vi|bi)?(${LOCAL_NUMBER_RE})\\b`, 'gi'),
    (_m, n) => { const v = localNumber(n); return v ? ` ${v} bedrooms ` : _m; }
  );
  // A plot's two sides in Luganda: "50 ku 100", "ft 30kwa50".
  text = text.replace(/(?<!\d)(\d{2,4})\s*(?:ku|kwa)\s*(\d{2,4})(?!\d)/gi, ' $1 by $2 ');
  const swaps = [
    [/\b(?:ya\s+)?(?:o?ku?pangisa|okupangisa|kupangisha|inapangishwa|ya\s+kodi|eby'?okupangisa|ppangisa)\b/gi, ' for rent '],
    [/\b(?:ya\s+|ery'?|eky'?|ey'?)?(?:okutunda|kutunda|etundibwa|kitundibwa|kuuza|(?:ki|i|li|zi|vi)nauzwa|ya\s+kuuza)\b/gi, ' for sale '],
    // "Ntunda" (I am selling), "tujitunda" (we are selling it), "ngitunda".
    // Never "tunda" alone, which is Swahili for a fruit.
    [/\b(?:n|tu|tw|a|ba)(?:ki|gi|ji|bi|li|zi|ya)?tunda\b/gi, ' for sale '],
    [/\b(?:ettaka|kiwanja|viwanja|shamba)\b/gi, ' land plot '],
    // "ttaaka" and "ttaka", and joined to its size ("ttaaka50ku100"). Never
    // "taka" alone, which is Swahili for "want".
    [/(?<![a-z])(?:ettaa?ka|ttaa?ka)(?![a-z])/gi, ' land plot '],
    // "Kyapa" is a land title ("kyapa mu ngalo": the title in hand), and only
    // a parish in Kasese when Kasese is named.
    [/(?<![a-z])e?kyapa(?![a-z])/gi, ' title '],
    [/\b(?:ennyumba|enyumba|nyumba|enju|ennju)\b/gi, ' house '],
    [/\b(?:edduuka|dduuka|duuka|duka|maduka)\b/gi, ' shop '],
    [/\b(?:buli\s+mwezi|kwa\s+mwezi|omwezi|mwezi)\b/gi, ' per month ']
  ];
  for (const [re, english] of swaps) text = text.replace(re, english);
  if (text === before) return before;
  return text.replace(/\s+/g, ' ').replace(/\s+([,.])/g, '$1').trim();
}

// A question to us is not a property (23 Nov 2026). An agent we had sent a
// renter's request for a single room at 150k asked "Is it a mistake or they
// really want something of 150k", and was told "Got the details for 'Is it a
// mistake ...'. Now send the photos". The price in it read as a caption.
const QUESTION_OPENING = /^\s*(?:is|are|was|were|do|does|did|can|could|will|would|should|shall|has|have|how|what|why|when|where|who|whom|which|u mean|you mean|do you mean|so|but|ok but|please confirm|confirm)\b/i;
const PROPERTY_THING = /\b(?:house|home|mansion|bungalow|villa|townhouse|apartments?|flats?|condo|rentals?|units?|land|plots?|acres?|decimals?|shops?|offices?|warehouses?|hostels?|bedrooms?|storey|duplex|building|title)\b|\b\d+\s*(?:bed|br)\b/i;
const ABOUT_A_LEAD = /\b(?:client|customer|lead|they|them|their|someone|somebody|the person|this person|mistake|budget|really)\b/i;
// "Were are you offices?" (24 Dec 2026, an agent): "offices" made it a
// commercial property, in Kapchorwa's Were parish, waiting for its photos.
// Where we are, and how to reach us, is a question to us.
const ABOUT_US = /\b(?:your|you|ur|yo|makaug'?s?)\s+(?:offices?|office\s+location|location|address|premises|physical\s+address|headquarters|hq)\b|\bwhere\s+(?:are|r|is)\s+(?:you|u|makaug)\b|\b(?:are|r)\s+(?:you|u)\s+(?:located|based|found)\b|\b(?:do|does)\s+(?:you|u|makaug)\s+have\s+(?:an?\s+)?(?:physical\s+)?(?:offices?|premises)\b/i;

/** A question to us, about a request we sent or anything else, rather than a property to post. */
function isQuestionToUs(value = '') {
  const clean = cleanText(value);
  if (!clean || clean.length > 220) return false;
  if (!/\?\s*$/.test(clean) && !QUESTION_OPENING.test(clean)) return false;
  if (ABOUT_US.test(clean)) return true;
  if (!PROPERTY_THING.test(clean)) return true;
  return ABOUT_A_LEAD.test(clean) && !/\b(?:for sale|for rent|to let|selling)\b/i.test(clean);
}

function looksLikePropertyCaption(value = '') {
  const clean = cleanText(withEnglishPropertyTerms(value));
  if (!clean) return false;
  if (/\b(?:property|house|home|mansion|bungalow|villa|townhouse|apartments?|flats?|condo|rentals?|units?|land|plots?|acres?|decimals?|commercial|shops?|offices?|warehouses?|hostels?|bedrooms?|bathrooms?|selling|for sale|for rent|to let|rent|sale)\b/i.test(clean)) return true;
  if (/\b\d+\s*(?:bed|bedroom|br|bath|bathroom)\b/i.test(clean)) return true;
  // A price: 600m, 450k, UGX 200,000,000, $600k
  if (/(?:ugx|usd|shs|\$|£|€)\s*[\d,.]+|\b[\d,.]+\s*(?:m|k|bn|million|billion)\b/i.test(clean)) return true;
  return false;
}

// Arthur, 13 Nov 2026: Agent 007 is for Arthur and Ronald. It was open to any
// number that typed the code (WHATSAPP_EMPLOYEE_INTAKE_NUMBERS was never set),
// and that morning a number that is not staff opened it and started adding an
// agent. The environment list, when it is set, replaces these two.
const DEFAULT_EMPLOYEE_INTAKE_NUMBERS = Object.freeze(['447757773202', '256709402189']);

// Arthur, 15 Nov 2026: "we have a new employee working with us ... can you add
// her number to agent 007 she will be doing the same as ronald". Anyone after
// the first two is added in King (Sales & Revenue › Settings › "Who else can
// use Agent 007"), not here: a new member of staff needs no deploy, and their
// number stays out of the code. routes/whatsapp.js reads the saved list before
// it asks whether a number may come in.
const MAX_SAVED_AGENT_007_STAFF = 20;
let savedAgent007Staff = Object.freeze([]);

/** A number as WhatsApp gives it: every digit, country code first. '' when it is not one. */
function fullStaffNumber(value = '') {
  let number = digits(value && typeof value === 'object' ? value.phone : value);
  if (number.startsWith('00')) number = number.slice(2);
  // A Ugandan mobile typed the local way.
  if (/^07\d{8}$/.test(number)) number = `256${number.slice(1)}`;
  return number.length >= 10 && number.length <= 15 && !number.startsWith('0') ? number : '';
}

/**
 * The saved list as King sends it ([{ name, phone }]), tidied. `rejected` is
 * every entry that has no name or no full number, so the person saving it is
 * told instead of someone being left out without a word.
 */
function parseAgent007Staff(list) {
  const staff = [];
  const rejected = [];
  const seen = new Set();
  for (const entry of Array.isArray(list) ? list : []) {
    const name = cleanText(entry && typeof entry === 'object' ? entry.name : '').slice(0, 60);
    const phone = fullStaffNumber(entry);
    if (!name || !phone) { rejected.push(name || 'a line with no name'); continue; }
    if (seen.has(phone)) continue;
    seen.add(phone);
    staff.push({ name, phone });
  }
  return { staff: staff.slice(0, MAX_SAVED_AGENT_007_STAFF), rejected };
}

/** Keep the saved list for the checks below. Returns what was kept. */
function rememberAgent007Staff(list) {
  savedAgent007Staff = Object.freeze(parseAgent007Staff(list).staff);
  return savedAgent007Staff;
}

function savedAgent007StaffList() {
  return savedAgent007Staff;
}

/**
 * The saved member of staff this number belongs to, or null. The whole number
 * has to match: the last nine digits of a British number are also the last
 * nine of numbers in other countries.
 */
function savedAgent007StaffFor(phone, staff = savedAgent007Staff) {
  const incoming = fullStaffNumber(phone);
  if (!incoming) return null;
  return (Array.isArray(staff) ? staff : []).find((member) => member.phone === incoming) || null;
}

function employeeIntakePhoneAllowed(phone, {
  ownerAuthorized = false,
  allowlist = process.env.WHATSAPP_EMPLOYEE_INTAKE_NUMBERS || '',
  staff = savedAgent007Staff
} = {}) {
  if (ownerAuthorized) return true;
  const normalizedPhone = digits(phone);
  if (normalizedPhone.length < 9) return false;
  if (savedAgent007StaffFor(normalizedPhone, staff)) return true;
  const configured = String(allowlist || '')
    .split(/[,;\r\n]+/)
    .map(digits)
    .filter((candidate) => candidate.length >= 8);
  const allowed = configured.length ? configured : DEFAULT_EMPLOYEE_INTAKE_NUMBERS;
  return allowed.some((candidate) => normalizedPhone === candidate
    || normalizedPhone.endsWith(candidate)
    || normalizedPhone.slice(-9) === candidate.slice(-9));
}

function choice(value, options = {}) {
  const input = cleanText(value).toLowerCase();
  for (const [answer, aliases] of Object.entries(options)) {
    if (aliases.some((alias) => input === String(alias).toLowerCase())) return answer;
  }
  return '';
}

/**
 * The option chosen at the Agent 007 menu:
 *   agent · customer (a private owner) · pitch (agent intro film)
 *   owner_pitch (owner intro film) · how_to · pay_link · owes · lookup
 * The numbers and the words are in agent007ControlRoom.js. Until 14 Nov 2026
 * there were four options and the payment link was 4; it is 6 now.
 */
function parseEmployeeRole(value = '') {
  return controlRoom.parseControlRoomChoice(value);
}

/**
 * Registered agent, or somebody who is not on makaug yet?
 *
 * The two answers are genuinely different errands. A registered agent has a
 * profile, so the link can be attached to it and the payment lands against
 * their subscription. A prospect has nothing, so they need the joining film in
 * the same breath as the link — a bare payment link from a number they do not
 * know is indistinguishable from a scam.
 */
function employeePayLinkWhoPrompt(feeLabel = 'UGX 50,000') {
  return controlRoom.payLinkWhoPrompt({ agentFee: feeLabel });
}

/** registered · prospect · owner (a private owner with a listing, since 14 Nov 2026). */
function parsePayLinkWho(value = '') {
  return controlRoom.parsePayLinkWho(value);
}

function employeePayLinkLookupPrompt() {
  return 'Could you please confirm the name of the agent?\n\nSend their exact name or their makaug agent number.';
}

function employeePayLinkProspectPrompt(feeLabel = 'UGX 50,000') {
  return `\u{1F4B3} *New prospect* — they get the joining video and the ${feeLabel} payment link together.\n\n`
    + 'Send their details like this:\n\n*Name | phone number*\n\n'
    + 'For example: Kato Brian | 0772123456\n\nType *CANCEL* to stop.';
}

/**
 * "Name | phone" for the person the film is going to. The same shape as the
 * other details prompts in this flow, minus everything a prospect does not have
 * yet — no district, no company, no ID.
 */
function parsePitchContact(value = '') {
  const parts = splitDetails(value).map(trimFieldEdges).filter(Boolean);
  if (parts.length < 2) return null;
  const fullName = parts[0];
  let phone = parts[1];
  // The film in Luganda or Swahili (14 Nov 2026): "Kato Brian | 0772123456 | Luganda",
  // or the language straight after the number. English is what goes when nothing is said.
  let lang = filmLanguages.filmLanguage(filmLanguages.languageWord(parts[2] || ''));
  const tail = String(phone || '').match(/^(.*\d)\s+([A-Za-z]+)\.?$/);
  if (tail && filmLanguages.languageWord(tail[2])) {
    phone = tail[1];
    if (!parts[2]) lang = filmLanguages.filmLanguage(filmLanguages.languageWord(tail[2]));
  }
  const digits = String(phone || '').replace(/\D/g, '');
  if (!fullName || digits.length < 8) return null;
  // No language named: the same two fields as ever, and the English film.
  return lang ? { fullName, phone, lang } : { fullName, phone };
}

/**
 * Asked once, right after a new agent is created, because approval can be days
 * later and whoever approves will not know what was agreed on the doorstep.
 */
function employeeAgentPayLinkPrompt(agentName = '', feeLabel = 'UGX 50,000') {
  const who = String(agentName || '').trim() || 'this agent';
  return `\u{1F4B3} *Payment* \u2014 ${who} pays ${feeLabel} a month.\n\nShall I send them the payment link as soon as they are approved?\n\n1 \u2014 Yes, send it on approval\n2 \u2014 No, I will handle the payment myself`;
}

/**
 * The note the employee gets instead of a question. From 10 Oct 2026 it told
 * them about the 14-day trial; since 10 Nov 2026 there is none, so it gives the
 * fee and says the payment link goes with the welcome pack.
 */
function employeeAgentTrialNotice(agentName = '', days = 0, feeLabel = 'UGX 50,000') {
  const who = String(agentName || '').trim() || 'This agent';
  if (!(Number(days) >= 1)) {
    return `\u{1F4B3} *${who}* pays ${feeLabel} a month from the day they are approved. There is no free trial. When a moderator approves them, the payment link goes with their welcome pack, and I will tell you when they pay.`;
  }
  return `\u{1F381} *${who}* gets ${days} days free. They go live on the free trial as soon as a moderator approves them, and pay ${feeLabel} a month after that. I will remind them before it ends and tell you when they pay.`;
}

function parsePayLinkChoice(value = '') {
  return choice(value, {
    yes: ['1', 'yes', 'y', 'send', 'send it', 'ok', 'okay', 'yeah'],
    no: ['2', 'no', 'n', 'later', 'not now', 'skip', 'i will']
  });
}

function employeePitchContactPrompt(feeLabel = 'UGX 50,000') {
  return controlRoom.agentFilmPrompt({ agentFee: feeLabel });
}

function parseYesNo(value = '') {
  return choice(value, {
    yes: ['1', 'yes', 'y', 'already registered', 'on website'],
    no: ['2', 'no', 'n', 'new agent', 'not registered']
  });
}

function parsePropertyBatchMode(value = '') {
  return choice(value, {
    single: ['1', 'single', 'one', 'one property', 'single property'],
    multiple: ['2', 'multiple', 'many', 'several', 'multiple properties', 'more than one']
  });
}

/**
 * Agents at a brand-new platform often will not hand over an ID on the spot.
 * Refusing to go further loses the listings; the honest answer is to let them
 * say LATER, record it, and make staff chase the ID before approval.
 */
function parseIdentityLaterRequest(value = '') {
  const text = cleanText(value).toLowerCase().replace(/[.!]+$/, '');
  if (!text) return false;
  return /^(?:later|share later|send later|send it later|id later|no id|not now|skip|skip id|skip for now|will send later|i will send later|we will send later|he will send later|she will send later|they will send later|no id for now)$/.test(text);
}

function parseIntakeConfirmation(value = '') {
  return choice(value, {
    yes: ['1', 'yes', 'y', 'correct', 'confirm', 'confirmed', 'ok', 'okay', 'proceed', 'continue'],
    no: ['2', 'no', 'n', 'wrong', 'incorrect', 'change', 'edit', 'fix']
  });
}

/**
 * The Quickway batch was loaded against the wrong answer to the very first
 * question — "agent" was meant, "new customer" was sent — so no agent profile
 * was ever created, nothing reached the approval queue and nothing could go
 * live. The confirmation caught it in writing; the only thing missing was a way
 * to change that answer without starting the batch again.
 */
function parseIntakeFixChoice(value = '') {
  return choice(value, {
    details: ['1', 'details', 'name', 'phone', 'location', 'district'],
    role: ['2', 'role', 'agent', 'owner', 'customer', 'private owner', 'who'],
    logo: ['3', 'logo', 'photo', 'picture', 'profile photo']
  });
}

/** Only read after a search has already come back empty. */
function parseAgentLookupChoice(value = '') {
  return choice(value, {
    search: ['1', 'search', 'search again', 'try again', 'again'],
    new: ['2', 'new', 'new agent', 'add', 'add them', 'not registered', 'add new']
  });
}

function parseSkipRequest(value = '') {
  const text = cleanText(value).toLowerCase().replace(/[.!]+$/, '');
  if (!text) return false;
  return /^(?:skip|no logo|no photo|none|no|later|skip logo|skip for now|do not have one|dont have one|don't have one|not now)$/.test(text);
}

function employeeAgentLogoPrompt(agentName = '') {
  const name = cleanText(agentName) || 'this agent';
  const possessive = /s$/i.test(name) ? `${name}’` : `${name}’s`;
  return `🖼 Now send ${possessive} logo or profile photo. It is what people see on their makaug profile and next to their listings.\n\nReply *SKIP* if there is no logo yet — staff can add one from the dashboard later.`;
}

function employeeIntakeFixPrompt({ role = 'agent', hasLogo = false } = {}) {
  const lines = ['What needs changing?', '', '1 — The details (name, phone, location)'];
  lines.push(role === 'agent'
    ? '2 — This is a *private owner*, not an agent'
    : '2 — This is an *agent*, not a private owner');
  if (role === 'agent') lines.push(`3 — The ${hasLogo ? 'logo' : 'logo (none sent yet)'}`);
  return lines.join('\n');
}

/** The check an employee sees before any property is sent. */
function employeeIntakeConfirmPrompt({
  role = 'agent',
  fullName = '',
  phone = '',
  company = '',
  district = '',
  identityReceived = false,
  profileLine = '',
  logoReceived = null,
  warningLine = ''
} = {}) {
  const lines = [
    '📋 *Please confirm before we start*',
    '',
    `👤 Name: ${cleanText(fullName) || '—'}`,
    `📞 Phone: ${cleanText(phone) || '—'}`
  ];
  if (role === 'agent' && cleanText(company)) lines.push(`🏢 Company: ${cleanText(company)}`);
  if (cleanText(district)) lines.push(`${role === 'agent' ? '📍 Primary district' : '📍 Property location'}: ${cleanText(district)}`);
  lines.push(`🪪 ID: ${identityReceived ? 'received and stored privately' : '*not supplied yet* — staff will chase it before approval'}`);
  if (logoReceived !== null) {
    lines.push(`🖼 Logo: ${logoReceived ? 'received — it goes on their profile' : 'none yet — staff can add one later'}`);
  }
  if (cleanText(profileLine)) lines.push(`📂 ${cleanText(profileLine)}`);
  if (cleanText(warningLine)) lines.push('', `⚠️ ${cleanText(warningLine)}`);
  lines.push('', 'Is this correct?', '', '1 — Yes, continue', '2 — No, something needs changing');
  return lines.join('\n');
}

function employeePropertyCountPrompt() {
  return 'How many properties are you sending in this batch?\n\n1 — One property\n2 — Multiple properties';
}

/**
 * People type the separator they were shown even when they are already using
 * new lines, so real submissions arrive as "Kimuli Brian/ ⏎ 0774505232/ ⏎
 * Kampala" or "Tuyisengye innocent ⏎ /0708020927 ⏎ /Kampala". Keeping those
 * strays produced an agent literally called "Kimuli Brian/" with the phone
 * "0774505232/" — a number nothing can dial, match or link a listing by. Any
 * separator character left clinging to the edge of a field is dropped.
 */
function trimFieldEdges(value = '') {
  return cleanText(value).replace(/^[\s/\\|,;:·•\-–—]+/, '').replace(/[\s/\\|,;:·•\-–—]+$/, '');
}

// "|" is what we ask for. People also write "/" ("Benard Gaita/+256…/Kampala and
// Beyond property agency/Wakiso district", 13 Nov 2026) or one item per line.
function splitDetails(value = '') {
  const raw = String(value || '').trim();
  const parts = raw.includes('|')
    ? raw.split('|')
    : (raw.includes('/') ? raw.split('/') : raw.split(/\r?\n/));
  return parts.map(trimFieldEdges).filter(Boolean);
}

/** "Wakiso district" is Wakiso. */
function cleanDistrict(value = '') {
  return trimFieldEdges(String(value || '').replace(/\s+district\s*$/i, ''));
}

/**
 * The details however they were written: the phone number found wherever it
 * is, the name before it, the district last and anything between them the
 * company. "Benard Gaita +256… / Wakiso" (13 Nov 2026) was refused twice.
 */
function parseNewAgentDetailsLoose(value = '') {
  const compact = String(value || '').trim().replace(/(\d)[\s.-]+(?=\d)/g, '$1');
  const match = compact.match(/(?:\+?256|0)?7\d{8}(?!\d)/);
  if (!match) return null;
  const fullName = trimFieldEdges(compact.slice(0, match.index).replace(/[|/,;\r\n]+/g, ' ').replace(/\s+/g, ' '));
  const rest = compact.slice(match.index + match[0].length).split(/[|/,;\r\n]+/).map(trimFieldEdges).filter(Boolean);
  if (!fullName || !/\p{L}/u.test(fullName) || !rest.length) return null;
  const district = cleanDistrict(rest[rest.length - 1]);
  if (!district || !/\p{L}/u.test(district)) return null;
  return {
    fullName,
    phone: match[0],
    company: rest.length > 1 ? trimFieldEdges(rest.slice(0, -1).join(', ')) : 'Independent agent',
    district
  };
}

function parseNewAgentDetails(value = '') {
  const parts = splitDetails(value);
  if (parts.length < 3 || parts.length > 4) return parseNewAgentDetailsLoose(value);
  const [fullName = '', phone = ''] = parts;
  const company = parts.length === 4 ? parts[2] : 'Independent agent';
  const district = parts.length === 4 ? parts[3] : parts[2];
  if (!fullName || digits(phone).length < 8 || !district) return parseNewAgentDetailsLoose(value);
  return {
    fullName: trimFieldEdges(fullName),
    phone: trimFieldEdges(phone),
    company: trimFieldEdges(company) || 'Independent agent',
    district: cleanDistrict(district)
  };
}

function parseCustomerDetails(value = '') {
  const [fullName = '', phone = '', location = ''] = splitDetails(value);
  if (!fullName || digits(phone).length < 8 || !location) return null;
  return {
    fullName: trimFieldEdges(fullName),
    phone: trimFieldEdges(phone),
    location: trimFieldEdges(location)
  };
}

/**
 * The Agent 007 menu (agent007ControlRoom.controlRoomMenu). "2" is still the
 * most expensive answer on it: the listings belong to the person who owns
 * them, so no agent profile is created. It was being chosen for agents over
 * and over, so each option says what it does.
 */
function employeeRolePrompt(feeLabel = 'UGX 50,000') {
  return controlRoom.controlRoomMenu({ agentFee: feeLabel });
}

function employeeAgentExistingPrompt() {
  return 'Is the agent already registered on makaug.com?\n\n1 — Yes\n2 — No';
}

function employeeMediaPrompt(subjectName = '', batchMode = 'multiple') {
  const subject = cleanText(subjectName) || 'this person';
  if (batchMode === 'single') {
    return `✅ ${subject} is ready for *one property*. Send its first photo, video or document with the property type, exact location and price in the caption. Send any additional media without a new property caption and it will stay attached to that property.\n\nWhen the property is finished, type *COMPLETE*. It will stay in staff review until a moderator approves it.\n\nTo stop without finishing, type *CANCEL*.`;
  }
  return `✅ ${subject} is ready for *multiple properties*. Start each property by sending its first photo, video or document with the property type, exact location and price in the caption. Additional media without a new full property caption stays attached to the current property. A new full property caption starts the next property.\n\nYou can send property 1, 2, 3 and continue through the whole batch. Only when every property is finished, type *COMPLETE*. Everything will stay in staff review until a moderator approves it.\n\nTo stop without finishing, type *CANCEL*.`;
}

module.exports = {
  EMPLOYEE_INTAKE_STEPS,
  EMPLOYEE_INTAKE_TRIGGER,
  buildEmployeePublicDescription,
  cleanEmployeePropertyCaption,
  employeeAgentExistingPrompt,
  employeeAgentLogoPrompt,
  employeeIntakePhoneAllowed,
  parseAgent007Staff,
  rememberAgent007Staff,
  savedAgent007StaffList,
  savedAgent007StaffFor,
  employeeIntakeConfirmPrompt,
  employeeIntakeFixPrompt,
  employeeMediaPrompt,
  employeePropertyCountPrompt,
  parseAgentLookupChoice,
  parseIdentityLaterRequest,
  parseIntakeConfirmation,
  parseIntakeFixChoice,
  parseSkipRequest,
  employeeRolePrompt,
  employeePitchContactPrompt,
  employeeAgentPayLinkPrompt,
  employeeAgentTrialNotice,
  employeePayLinkWhoPrompt,
  employeePayLinkLookupPrompt,
  employeePayLinkProspectPrompt,
  parsePayLinkWho,
  parsePayLinkChoice,
  parsePitchContact,
  looksLikePropertyCaption,
  isQuestionToUs,
  ABOUT_US,
  withEnglishPropertyTerms,
  foldAdvertText,
  isEmployeeIntakeCancel,
  isEmployeeIntakeComplete,
  isEmployeeIntakeStep,
  isEmployeeIntakeTrigger,
  isEmployeeIntakeShortTrigger,
  parseCustomerDetails,
  parseEmployeeRole,
  parseNewAgentDetails,
  parsePropertyBatchMode,
  parseYesNo,
  trimFieldEdges
};
