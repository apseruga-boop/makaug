'use strict';

/**
 * A listing started from the "List via WhatsApp" button on makaug.com, 29 Nov
 * 2026, one in the morning in Kampala, replayed on 30 Nov.
 *
 * 1. The page's message was saved as the listing's title ("Hi Makaug, I Would
 *    Like To List A Property For Sale On Makaug.com. the Property Is Called")
 *    and as its description, so neither was ever asked for.
 * 2. "What area or neighbourhood?" came straight after "I have saved the
 *    details you sent (area: Kayabwe)" (fixed on 29 Nov, whatsapp-chats-1129).
 * 3. Answering "Kayabwe" a day later got "Welcome back: carry on or start
 *    again?", and "Kayabwe" once more was taken as a new request and sent to
 *    a property search.
 * 4. Describing the plot as "2 acres of fenced land with a title" got the
 *    land-safety answer, and the listing dropped to the menu.
 * 5. "1 km from the Masaka road" in the description moved the plot from
 *    Kayabwe, Mpigi to "the Masaka Road", Masaka; at AGREE the lister was asked
 *    for the area again.
 * 6. A word at the price question of a plot was answered "Saved bedrooms".
 * 7. "1️⃣" for "1" was not understood (25 Oct 2026, another lister from the page).
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const route = require('../routes/whatsapp').__test;

const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');
const PAGE = (kind, name, place) => [
  `Hi makaug, I would like to list a property${kind ? ` ${kind}` : ''} on makaug.com.`,
  name ? `The property is called ${name}.` : '',
  place ? `It is in ${place}.` : '',
  'Please guide me through the WhatsApp listing process.'
].filter(Boolean).join(' ');
const TESTA = PAGE('for sale', 'Testa Master', 'Kayabwe, Testa Village');

// ── 1. The page's message ───────────────────────────────────────────────────

test('the page\'s message is read for what the visitor typed, and nothing else', () => {
  assert.deepStrictEqual(route.parseWebsiteListingRequest(TESTA), {
    type: 'sale',
    title: 'Testa Master',
    place: 'Kayabwe, Testa Village',
    ownWords: 'The property is called Testa Master. It is in Kayabwe, Testa Village.'
  });
  assert.deepStrictEqual(route.parseWebsiteListingRequest(PAGE('', '', '')), { type: '', title: '', place: '', ownWords: '' });
  assert.strictEqual(route.parseWebsiteListingRequest(PAGE('for rent', '', 'Ntinda')).type, 'rent');
  assert.strictEqual(route.parseWebsiteListingRequest(PAGE('as land', '2 acres in Mukono', '')).title, '2 acres in Mukono');
  assert.strictEqual(route.parseWebsiteListingRequest(PAGE('as student accommodation', '', '')).type, 'student');
  assert.strictEqual(route.parseWebsiteListingRequest(PAGE('as commercial property', '', '')).type, 'commercial');
  // A full stop of the name's own is kept.
  assert.strictEqual(route.parseWebsiteListingRequest(PAGE('for sale', "St. Testa's Villa", 'Kira')).title, "St. Testa's Villa");
  // Anything else somebody types is not the page's message.
  for (const said of ['Hi makaug, I need a house in Kira', 'I would like to list a property for sale', 'Hi makaug, I would like to list a property for sale on makaug.com. It is a 3 bedroom house.'])
    assert.strictEqual(route.parseWebsiteListingRequest(said), null, said);
});

test('a new draft gets the name and the place, never the page\'s words', () => {
  const hints = route.websiteListingHints(route.parseWebsiteListingRequest(TESTA), TESTA);
  assert.strictEqual(hints.title, 'Testa Master');
  assert.strictEqual(hints.listing_type, 'sale');
  assert.strictEqual(hints.source_description_hint, null, 'nothing stands in for a description');
  assert.strictEqual(hints.whatsapp_seller_statement, TESTA, 'the message is kept as it came');
  // A plot picked "for sale" is land.
  assert.strictEqual(route.websiteListingHints(route.parseWebsiteListingRequest(PAGE('for sale', 'Testa Land', 'Kira')), '').listing_type, 'land');
  // Names typed all in capitals or all in small letters are tidied; others are as typed.
  assert.strictEqual(route.websiteListingHints(route.parseWebsiteListingRequest(PAGE('for sale', 'testa villa', 'Kira')), '').title, 'Testa Villa');
  assert.strictEqual(route.websiteListingHints(route.parseWebsiteListingRequest(PAGE('for sale', 'TestaHomes Kira', 'Kira')), '').title, 'TestaHomes Kira');
  // The first reply says the name was read.
  assert.match(route.listingStartReply('en', 'sale', { ...route.websiteListingHints(route.parseWebsiteListingRequest(TESTA), TESTA), area: 'Kayabwe' }),
    /^Got it - I will help you list this for sale\.\nI have saved the details you sent \(name: Testa Master, area: Kayabwe\)\./);
  // Wired in where a listing is started.
  assert.match(source, /const website = parseWebsiteListingRequest\(cleanBody\);\s+const startText = website \? website\.ownWords : cleanBody;\s+const naturalDetailDraft = website \? \{\} : \(buildNaturalListingDetailDraft\(cleanBody, draft\) \|\| \{\}\);/);
  assert.match(source, /\.\.\.\(website \? websiteListingHints\(website, cleanBody\) : \{\}\)/);
  assert.match(source, /const directPrice = parseListingPriceDraft\(startText\);\s+const directBedroomDraft = parseBedroomDraft\(startText\);/);
});

test('a draft already made from the page\'s message is mended on their next message', () => {
  const broken = {
    title: 'Hi Makaug, I Would Like To List A Property For Sale On Makaug.com. the Property Is Called',
    description: TESTA,
    source_description_hint: TESTA,
    whatsapp_seller_statement: TESTA,
    area: 'Kayabwe',
    district: 'Mpigi'
  };
  assert.deepStrictEqual(route.websiteTemplateDraftRepair(broken), { title: 'Testa Master', description: null, source_description_hint: null });
  // Without a name typed, the title is asked for.
  const noName = PAGE('for sale', '', 'Kira');
  assert.deepStrictEqual(route.websiteTemplateDraftRepair({ title: 'Hi Makaug, I Would Like To List A Property For Sale On Makaug.com. It Is In Kira', whatsapp_seller_statement: noName }), { title: null });
  // A draft that is fine is left alone.
  assert.strictEqual(route.websiteTemplateDraftRepair({ title: 'Testa Master', description: 'Two acres, fenced', whatsapp_seller_statement: TESTA }), null);
  assert.strictEqual(route.websiteTemplateDraftRepair({ title: 'Anything', description: 'Anything at all' }), null);
  assert.match(source, /const repairedDraft = websiteTemplateDraftRepair\(draft\);\s+if \(repairedDraft\) \{\s+await patchDraft\(phone, repairedDraft\);\s+Object\.assign\(draft, repairedDraft\);\s+\}/);
});

// ── 3. Picking up where they left off ───────────────────────────────────────

test('an answer that fits the question is that answer, however long they were away', () => {
  const yes = [['area', 'kayabwe'], ['area', 'kayabwe, testa village'], ['district', 'mpigi'], ['price', '45000000'], ['price', '45m'],
    ['bedrooms', '2'], ['ask_id_number', 'cm900000000000'], ['ask_terms', 'agree'], ['ask_terms', 'no'], ['photos', 'done']];
  for (const [step, said] of yes) assert.strictEqual(route.isActionableStepReply(step, said), true, `${step}: ${said}`);
  const no = [['area', 'ok'], ['area', 'thank you'], ['price', 'hello'], ['bedrooms', 'later'], ['ask_id_number', '12345'], ['photos', 'hi'],
    ['title', 'testa master'], ['description', 'a nice plot']];
  for (const [step, said] of no) assert.strictEqual(route.isActionableStepReply(step, said), false, `${step}: ${said}`);
});

test('a hello, an ok or a thank you after a while gets the question again, not "carry on or start again?"', () => {
  assert.match(source, /isIdleResumeDue\(session\)\s+&& \(isGreetingText\(cleanBody\) \|\| \(!actionableStepReply && \(isAffirmativeReply\(cleanBody\) \|\| isCourtesyOnly\(cleanBody\)\)\)\)\s+&& !\['greeting', 'main_menu', 'submitted', 'choose_language'\]\.includes\(step\)/);
});

// ── 4. Answering a listing question ─────────────────────────────────────────

test('a description about the land\'s title is a description', () => {
  assert.strictEqual(route.isListingAnswer('description', '2 acres of fenced land with a title, 1 km from the Testa road.'), true);
  assert.strictEqual(route.isListingAnswer('title', 'Testa Land with title'), true);
  // A question is still a question, and the steering words still steer.
  for (const said of ['Does makaug check land titles?', 'How do I verify the title', 'MENU', 'language', ''])
    assert.strictEqual(route.isListingAnswer('description', said), false, said);
  // Outside the listing questions nothing changes.
  assert.strictEqual(route.isListingAnswer('main_menu', 'land with a title for sale'), false);
  assert.strictEqual(route.isListingAnswer('photos', 'DONE'), false);
  assert.match(source, /const answeringListing = isListingAnswer\(step, cleanBody\);/);
  assert.match(source, /if \(!answeringListing && isOffPlanRequest\(cleanBody, intentResult\?\.intent\)\) \{/);
  assert.match(source, /if \(!answeringListing && isUgNlisLandVerificationIntent\(cleanBody\)\) \{/);
  assert.match(source, /if \(!explicitListingStart && !answeringListing && isLandSafetyQuestion\(cleanBody\)\) \{/);
  assert.match(source, /const trustKind = !explicitListingStart && !answeringListing && !isEmployeeIntakeStep\(step\)/);
});

// ── 5. What they already said stays said ────────────────────────────────────

test('a description fills in what is missing and moves nothing', () => {
  const placed = { listing_type: 'land', title: 'Testa Master', district: 'Mpigi', area: 'Kayabwe', canonical_location_id: 'mpigi:kayabwe', price: 45000000, whatsapp_seller_statement: TESTA };
  const patch = route.buildNaturalListingDetailDraft('2 acres of fenced land with a title, 1 km from the Masaka road, going at 50m', placed);
  for (const key of ['area', 'district', 'price', 'listing_type', 'title', 'whatsapp_seller_statement'])
    assert.strictEqual(patch[key], undefined, key);
  assert.strictEqual(patch.land_size_text, '2 acres');
  assert.strictEqual(patch.description, '2 acres of fenced land with a title, 1 km from the Masaka road, going at 50m');
  // An empty draft is filled as before.
  const fresh = route.buildNaturalListingDetailDraft('3 bedroom house for sale in Kira, Wakiso at 350m', {});
  assert.strictEqual(fresh.area, 'Kira');
  assert.strictEqual(fresh.district, 'Wakiso');
  assert.strictEqual(fresh.price, 350000000);
  assert.strictEqual(fresh.bedrooms, 3);
});

// ── 6 and 7. Small words ────────────────────────────────────────────────────

test('only a count of bedrooms is saved as bedrooms, and land has none', () => {
  const price = source.slice(source.indexOf("  if (step === 'price') {"), source.indexOf("  // DEPOSIT (rent)"));
  assert.match(price, /if \(\(!price \|\| price < 10000\) && Object\.keys\(bedroomDraft\)\.length\s+&& !\['land', 'commercial'\]\.includes\(normalizeInput\(draft\.listing_type\)\)\s+&& isDraftMissingValue\(draft, 'bedrooms'\)\) \{/);
});

test('a number sent as its emoji is the number', () => {
  assert.strictEqual(route.keycapChoiceToDigit('1️⃣'), '1');
  assert.strictEqual(route.keycapChoiceToDigit('2⃣'), '2');
  assert.strictEqual(route.keycapChoiceToDigit(' 3️⃣ '), '3');
  assert.strictEqual(route.keycapChoiceToDigit('1️⃣ I am the owner'), '1️⃣ I am the owner');
  assert.strictEqual(route.keycapChoiceToDigit('10'), '10');
  // (2 Dec 2026: a website button's message is read without the site's own words first.)
  assert.match(source, /const cleanBody = keycapChoiceToDigit\(websitePrefillSearchText\(body\) \|\| websiteButton\?\.own \|\| normalizeInput\(body\)\);/);
});
