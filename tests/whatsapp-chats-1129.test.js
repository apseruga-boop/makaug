'use strict';

/**
 * What the WhatsApp chats of 28 and 29 Nov 2026 taught the bot.
 *
 * 1. An agent who had sent 100 photos and videos over the weeks was told "This
 *    batch has reached the 100-media safety limit. Type *COMPLETE*, then start
 *    another batch with *Agent 007*". Agent 007 is the staff control room, and
 *    an agent has no batch: two plots never went in.
 * 2. He then typed "COMPLETE *", and it was not taken as COMPLETE.
 * 3. A listing started from the website at one in the morning ("It is in
 *    Kayabwe, Jandira Village") was told "I have saved the details you sent
 *    (area: Kayabwe)" and then asked "What area or neighbourhood?". It went no
 *    further.
 * 4. An agent described two acres and then sent the block, plot and names on
 *    their title. These were kept as a property of their own. The next day his
 *    video of another plot went to them, and he was asked their price and
 *    "which district It's is in".
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const route = require('../routes/whatsapp').__test;
const { isEmployeeIntakeComplete } = require('../services/whatsappEmployeeIntakeService');

const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');

// ── 1. An agent has no batch to fill ────────────────────────────────────────

const photos = (n, tag = 'p') => Array.from({ length: n }, (_, i) => ({ url: `https://media.makaug.com/e2e/${tag}-${i}.jpg`, mimeType: 'image/jpeg' }));

test('a staff batch still counts everything sent in it', () => {
  assert.strictEqual(route.EMPLOYEE_BATCH_MEDIA_LIMIT, 100);
  assert.strictEqual(route.employeeMediaTowardsLimit({ total_media_count: 100 }), 100);
  assert.strictEqual(route.employeeMediaTowardsLimit({ total_media_count: 7, pending_property_media: photos(3) }), 7);
  assert.strictEqual(route.employeeMediaTowardsLimit({}), 0);
});

test('an agent posting their own properties counts only what is held and not saved yet', () => {
  // A hundred sent over the weeks, every one saved with its property.
  assert.strictEqual(route.employeeMediaTowardsLimit({ whatsapp_agent_self_intake: true, total_media_count: 100 }), 0);
  // Photos waiting for a description, adverts in line, photos not placed yet.
  const holding = {
    whatsapp_agent_self_intake: true,
    total_media_count: 140,
    pending_property_caption: '30 decimals plot at Testa Hill 160M',
    pending_property_media: photos(2, 'waiting'),
    pending_property_queue: [{ caption: '13 decimals at Testa Bay 87M', media: photos(3, 'queued') }, { caption: 'a description still without photos', media: [] }],
    employee_unassigned_media: photos(1, 'unplaced')
  };
  assert.strictEqual(route.employeeMediaTowardsLimit(holding), 6);
  // A description waiting for its photos holds no photos.
  assert.strictEqual(route.employeeMediaTowardsLimit({ whatsapp_agent_self_intake: true, total_media_count: 100, pending_property_caption: 'land in Testa 45m' }), 0);
});

test('the limit is checked that way, and an agent is not sent to Agent 007', () => {
  assert.match(source, /if \(employeeMediaTowardsLimit\(data\) \+ candidates\.length > EMPLOYEE_BATCH_MEDIA_LIMIT\) \{/);
  assert.doesNotMatch(source, /Number\(data\.total_media_count \|\| 0\) \+ candidates\.length > 100/);
  const block = source.slice(source.indexOf('if (employeeMediaTowardsLimit(data) + candidates.length > EMPLOYEE_BATCH_MEDIA_LIMIT) {'));
  const agentWords = block.match(/data\.whatsapp_agent_self_intake === true\s+\? '([^']+)'/);
  assert.ok(agentWords, 'an agent has words of their own');
  assert.match(agentWords[1], /^I am holding a lot of your photos and videos for properties that are not finished yet\. Type \*COMPLETE\* so I can save what is ready, then send this property again\.$/);
  assert.doesNotMatch(agentWords[1], /Agent 007|batch/i);
  // Staff are told as before.
  assert.match(block, /: 'This batch has reached the 100-media safety limit\. Type \*COMPLETE\*, then start another batch with \*Agent 007\*\.'/);
  // Nothing is reset: the count still says how many were sent, in the summary.
  assert.doesNotMatch(block.slice(0, 600), /total_media_count = 0/);
});

// ── 2. COMPLETE, however it is typed ────────────────────────────────────────

test('the bold stars and a full stop around COMPLETE are not words', () => {
  for (const typed of ['COMPLETE *', '*COMPLETE*', '* COMPLETE', 'COMPLETE.', 'Complete!', '_complete_', '*Done*', 'done.', 'COMPLETE COMPLETE', ' complete ', 'Clomplete *'])
    assert.strictEqual(isEmployeeIntakeComplete(typed), true, typed);
});

test('a caption with the word complete in it is still a caption', () => {
  for (const typed of ['complete this', 'Is it complete?', 'not complete', 'COMPLETE 3 more coming', 'complete house for sale 120m', 'Done deal at 87M', '*', '', 'COMPLETE?'])
    assert.strictEqual(isEmployeeIntakeComplete(typed), false, typed);
});

// ── 3. The place in the first message ───────────────────────────────────────

const WEBSITE_START = 'Hi makaug, I would like to list a property for sale on makaug.com. The property is called Testa Plot. It is in Kayabwe, Jandira Village. Please guide me through the WhatsApp listing process.';

test('a place named when a listing is started is saved as the place itself', () => {
  const { listing_type: listingType, ...hints } = route.extractSellerListingDraftHints(WEBSITE_START, {});
  assert.strictEqual(listingType, 'land');
  assert.strictEqual(hints.area, 'Kayabwe');
  assert.strictEqual(hints.canonical_location_id, undefined, 'as words only, before');
  route.placeListingStartArea(hints);
  assert.strictEqual(hints.canonical_location_id, 'mpigi:kayabwe');
  assert.strictEqual(hints.district, 'Mpigi');
  assert.strictEqual(hints.canonical_location_match, 'exact_alias');
  assert.strictEqual(hints.canonical_location_confidence, 1);
  // So after "owner or agent", the next question is the price, not the area.
  const draft = { listing_type: listingType, lister_type: 'agent', title: 'Testa Plot', ...hints };
  assert.strictEqual(route.nextListingDraftStep(draft), 'price');
  const { canonical_location_id: _id, ...asWords } = draft;
  assert.strictEqual(route.nextListingDraftStep(asWords), 'area', 'what it asked before');
});

test('anything less sure is still asked about', () => {
  const left = (patch) => {
    const before = JSON.stringify(patch);
    assert.strictEqual(JSON.stringify(route.placeListingStartArea(patch)), before, before);
  };
  left({ area: 'Kampala' }); // a district, not a place in it
  left({ area: 'Jandira Village' }); // not a place we know
  left({ area: 'Kayabwe', district: 'Wakiso' }); // they named another district
  left({});
  // A place already found is left as it was found.
  left({ area: 'Kira', canonical_location_id: 'wakiso:kira', district: 'Wakiso' });
  // Their own district, written their own way, is fine.
  const same = route.placeListingStartArea({ area: 'Kayabwe', district: 'mpigi' });
  assert.strictEqual(same.canonical_location_id, 'mpigi:kayabwe');
});

test('wired in where a listing is started', () => {
  // The price and bedrooms are read from the visitor's own words since
  // 30 Nov 2026 (whatsapp-website-listing-1130).
  assert.match(source, /const \{ listing_type: _listingTypeHint, \.\.\.draftHintPatch \} = draftHints;\s+placeListingStartArea\(draftHintPatch\);\s+const directPrice = parseListingPriceDraft\(startText\);/);
});

// ── 4. The numbers on a title ───────────────────────────────────────────────

const ZIROBWE = "Those are 2acres located at zirobwe near town council it's surrounded with in people good for residential rentals school the owner wants 160m for all title available";
const BLOCK_AND_PLOT = "It's Block number 12 And PLOT NUMBER 345, NAMES of Testa Owner";

test('the block, plot and names on a title are not an advert of their own', () => {
  for (const said of [BLOCK_AND_PLOT, 'Plot number 4321, Block 98', 'Kyadondo Block 244 Plot 1785', 'Plot No. 88 Block 3', 'BLK 215 PLOT 77 Mailo title in names of Testa Ssebunya', 'LRV 4526 Folio 12'])
    assert.strictEqual(route.isTitleDetailsOnly(said), true, said);
  // Anything that says what is on offer, its price, its size or where it is.
  for (const said of [ZIROBWE, 'Plot number 4321, Block 98, the owner wants 85m per Acre', 'plot 50 by 100 in Kira', 'Plots for sale in Kira', 'Block of 6 apartments in Ntinda', 'Plot 12 at 30m', 'It has a title', 'Block 56 plot 105 located in Zirobwe', ''])
    assert.strictEqual(route.isTitleDetailsOnly(said), false, said);
});

test('"It\'s" is never a place', () => {
  assert.strictEqual(route.statedAreaWithoutDistrict(BLOCK_AND_PLOT), '');
  assert.strictEqual(route.statedAreaWithoutDistrict('That’s the plot near the school'), '');
  const missing = route.employeePropertyMissing(route.employeePropertyFacts(BLOCK_AND_PLOT, {}));
  assert.ok(!missing.some((item) => /It's/.test(item)), missing.join(' | '));
  // A place with an apostrophe of its own is still read.
  assert.strictEqual(route.statedAreaWithoutDistrict("Testaville's best plot"), "Testaville's");
});

test('added to the description they follow, which keeps what it says', () => {
  const alone = route.employeePropertyFacts(ZIROBWE, {});
  const merged = route.employeePropertyFacts(`${ZIROBWE}\n${BLOCK_AND_PLOT}`, {});
  for (const facts of [alone, merged]) {
    assert.strictEqual(facts.listingType, 'land');
    assert.strictEqual(facts.price, 160000000);
    assert.strictEqual(facts.locationPatch.canonical_location_id, 'luwero:zirobwe');
    assert.deepStrictEqual(route.employeePropertyMissing(facts), []);
  }
  const block = source.slice(source.indexOf('if (pendingCaption && !pendingStoredMedia.length && isTitleDetailsOnly(cleanBody)) {'));
  assert.match(block, /^if \(pendingCaption && !pendingStoredMedia\.length && isTitleDetailsOnly\(cleanBody\)\) \{\s+data\.pending_property_caption = `\$\{pendingCaption\}\\n\$\{normalizeInput\(cleanBody\)\}`;\s+await replaceEmployeeSession\(phone, currentStep, data\);/);
  // Before it could be taken for a new advert, and an agent hears what they
  // would have heard had it come in one message.
  assert.ok(block.indexOf('let textCaption = cleanBody;') > 0 && block.indexOf('let textCaption = cleanBody;') < 1400);
  assert.match(block.slice(0, 1400), /data\.whatsapp_agent_self_intake === true\s+\? agentPendingNotice\(data\)/);
  // A description with a title but no photos is "Got the details", held until they go quiet.
  const notice = route.agentPendingNotice({ whatsapp_agent_self_intake: true, pending_property_caption: `${ZIROBWE}\n${BLOCK_AND_PLOT}` });
  assert.match(notice, route.AGENT_DETAILS_THEN_PHOTOS);
  assert.doesNotMatch(notice, /Block number 12/);
});

test('staff can set aside everything an agent has waiting, and nothing is lost', () => {
  const tangled = {
    whatsapp_agent_self_intake: true,
    pending_property_caption: BLOCK_AND_PLOT,
    pending_property_media: photos(1, 'another-plot'),
    pending_property_media_stored_at: '2026-11-29T19:20:00.000Z',
    pending_caption_sender_ms: 1795900000000,
    pending_property_queue: [{ caption: ZIROBWE, media: [] }, { caption: 'The above acre is on sale at Testa trading centre 32m', media: [] }],
    retired_agent_submissions: [{ caption: 'an older one', media: [] }],
    property_ids: ['kept']
  };
  assert.strictEqual(route.setAsideAgentSubmissions(tangled, Date.parse('2026-11-30T08:00:00Z')), 3);
  for (const key of ['pending_property_caption', 'pending_property_media', 'pending_property_media_stored_at', 'pending_caption_sender_ms', 'pending_property_queue'])
    assert.strictEqual(tangled[key], undefined, key);
  assert.deepStrictEqual(tangled.property_ids, ['kept'], 'what was saved is untouched');
  assert.strictEqual(tangled.retired_agent_submissions.length, 4);
  assert.deepStrictEqual(tangled.retired_agent_submissions.slice(1).map((item) => [item.caption.slice(0, 12), item.media.length, item.set_aside_by_staff, item.retired_at]), [
    ["It's Block n", 1, true, '2026-11-30T08:00:00.000Z'],
    ['Those are 2a', 0, true, '2026-11-30T08:00:00.000Z'],
    ['The above ac', 0, true, '2026-11-30T08:00:00.000Z']
  ]);
  assert.strictEqual(route.agentPendingNotice(tangled), '', 'nothing left to list');
  // Only an agent's own list, and only when there is something on it.
  assert.strictEqual(route.setAsideAgentSubmissions({ pending_property_caption: ZIROBWE }), 0);
  assert.strictEqual(route.setAsideAgentSubmissions({ whatsapp_agent_self_intake: true }), 0);
  // By staff, from the conversation, and only when asked for.
  const admin = fs.readFileSync(path.join(__dirname, '..', 'routes', 'admin.js'), 'utf8');
  assert.match(admin, /const setAsideAll = parseBooleanLike\(req\.body\?\.set_aside_all, false\);\s+const result = await whatsapp\.settleAgentWaitingAdvertsForPhone\(phone, \{ dryRun, setAsideAll \}\);/);
  assert.match(admin, /const dryRun = parseBooleanLike\(req\.body\?\.dry_run, true\);/, 'a dry run unless told otherwise');
  assert.match(source, /if \(dryRun\) return \{ found: true, dry_run: true, waiting: before \};\s+if \(setAsideAll\) \{\s+const setAside = setAsideAgentSubmissions\(data\);/);
});

test('sent after the property was saved, they are a note for the team on it', () => {
  const fix = source.slice(source.indexOf('async function applyAgentCorrection('));
  // 10 Dec 2026: a bare type and price just after a save restates that property (restatesSaved).
  assert.match(fix, /const titleDetails = isTitleDetailsOnly\(text\);[\s\S]*?\/\/ A full new caption[^\n]*\n\s+if \(facts\.listingType && !looksLikeFix && !titleDetails && !restatesSaved(?: && !resent)?\) return null;/);
  // "Kyadondo Block 244" names the county on the title, not a new place.
  assert.match(fix, /const newPrice = !titleDetails && /);
  assert.match(fix, /const newPlace = !titleDetails && /);
  assert.match(fix, /const newBedrooms = !titleDetails && /);
  assert.match(fix, /if \(!titleDetails && !\/\^\(\?:correction\|/);
  assert.match(fix, /`\$\{titleDetails \? 'Agent title details' : 'Agent correction'\}: "\$\{text\}"`/);
  assert.match(fix, /if \(titleDetails\) \{\s+return \[`📝 \*Noted\* — I have added this to \*\$\{noted\.title\}\* for our team:`, `_"\$\{text\}"_`, '', 'It stays with the team: buyers do not see it\.'\]\.join\('\\n'\);\s+\}/);
});
