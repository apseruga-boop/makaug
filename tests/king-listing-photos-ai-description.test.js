'use strict';

// 6 Dec 2026 (Arthur): King → Agents → Manage → Edit gets a Photos section
// (add, remove, reorder, set cover) and an "Improve with AI" draft for the
// description that never saves by itself and never invents distances.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ai = require('../services/listingDescriptionAi');
const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');

const LISTING = {
  title: 'Rental units for sale in Testville',
  description: 'Rentals for sale in Testville town, 250m. Contact the owner to confirm current availability and viewing arrangements.',
  area: 'Testville', city: 'Testville', district: 'Wakiso', price: 250000000, price_period: 'once', listing_type: 'sale'
};

test('the draft keeps the contact and viewing sentence word for word', () => {
  const draft = ai.finishDraft('Rental units for sale in Testville, Wakiso. Shops and schools are nearby. Call us today!', LISTING);
  assert.match(draft, /Contact the owner to confirm current availability and viewing arrangements\.$/);
  assert.doesNotMatch(draft, /Call us today/);
});

test('exact distances and travel times the listing never gave are cut', () => {
  const draft = ai.finishDraft('A good home. Kampala is 12 km away. The market is a 5 minute walk. Kampala is within reach. The price is 250m.', LISTING);
  assert.doesNotMatch(draft, /12 km|5 minute/);
  assert.match(draft, /Kampala is within reach\./);
  assert.match(draft, /250m/, 'a figure the listing itself states is kept');
});

test('the prompt sends only listing fields and asks for hedged, real facts in the listing language', () => {
  const [system, user] = ai.buildMessages({ ...LISTING, phone: '0700000000', owner_name: 'Someone' });
  assert.match(system.content, /nearby/);
  assert.match(system.content, /Never state an exact distance/);
  assert.match(system.content, /same language as current_description/);
  const facts = JSON.parse(user.content);
  assert.deepEqual(Object.keys(facts).sort(), ['area', 'current_description', 'district', 'listing_type', 'price_period', 'price_ugx', 'title', 'town'].sort());
});

test('without an AI provider the writer says so instead of guessing', async () => {
  await assert.rejects(ai.improveListingDescription(LISTING, { client: null }), (error) => error.status === 503);
});

test('the writer uses the provider client it is given and returns a draft only', async () => {
  let sent;
  const client = { chat: { completions: { create: async (req) => { sent = req; return { choices: [{ message: { content: 'Rental units in Testville. Schools are nearby.' } }] }; } } } };
  const out = await ai.improveListingDescription(LISTING, { client, model: 'test-model' });
  assert.equal(sent.model, 'test-model');
  assert.match(out.description, /^Rental units in Testville\. Schools are nearby\.\n\nContact the owner/);
});

test('improve-description and photo reorder are staff-only admin routes that write the audit log', () => {
  const manager = read('routes', 'adminAgentManager.js');
  const start = manager.indexOf("router.post('/agent-manager/listings/:propertyId/improve-description'");
  assert.ok(start > 0);
  const block = manager.slice(start, manager.indexOf('router.post(', start + 10));
  assert.match(block, /writeAudit\('admin_agent_listing_description_ai_draft'/);
  assert.doesNotMatch(block, /updateStaffEditableListing|UPDATE properties/, 'the AI route never saves');
  assert.match(manager, /AS images,/, 'the agent listings carry their photos');
  const admin = read('routes', 'admin.js');
  const r = admin.indexOf("router.post('/properties/:id/images/reorder'");
  assert.ok(r > 0);
  const reorder = admin.slice(r, admin.indexOf('\nrouter.', r + 10));
  assert.match(reorder, /writeAudit\('admin_listing_images_reordered'/);
  assert.match(reorder, /syncListingImageSummary/);
});

test('the edit form shows every photo with reorder, cover and remove, plus the AI button', () => {
  const source = read('assets', 'makaug-app.js');
  const start = source.indexOf('const ADMIN_AGENT_MANAGER_PHOTOS = new Map();');
  const end = source.indexOf('async function adminAgentManagerPhotoRequest', start);
  const context = { adminAttr: (v) => String(v), adminEscape: (v) => String(v), Map };
  vm.runInNewContext(source.slice(start, end), context);
  const html = context.adminAgentManagerListingPhotosHtml({ id: 'p1', images: [
    { id: 'b', url: 'https://media.makaug.com/b.jpg', is_primary: false, sort_order: 1 },
    { id: 'a', url: 'https://media.makaug.com/a.jpg', is_primary: true, sort_order: 5 },
    { id: 'z', url: 'https://media.makaug.com/z.jpg', slot_key: 'source_evidence_original' }
  ] });
  assert.equal((html.match(/data-photo-id=/g) || []).length, 2, 'evidence photos are not offered');
  assert.ok(html.indexOf('data-photo-id="a"') < html.indexOf('data-photo-id="b"'), 'the cover comes first');
  assert.equal((html.match(/>Remove</g) || []).length, 2);
  assert.equal((html.match(/>Set cover</g) || []).length, 1);
  assert.match(html, /data-photo-upload-input/);
  assert.match(html, /data-photo-upload-rights/);
  assert.match(source, /window\.confirm\(`Remove photo/);
  assert.match(source, /data-improve-ai-label>Improve with AI</);
});

test('the AI button label is translated in every site language', () => {
  for (const lang of ['ac', 'am', 'ar', 'lg', 'ny', 'rn', 'sm', 'sw']) {
    const pack = JSON.parse(read('assets', 'i18n', `site-${lang}.json`)).phrases;
    for (const phrase of ['Improve with AI', 'Writing…', 'Set cover', 'Cover', 'Add photos', 'Remove', 'Photos']) {
      assert.ok(pack[phrase] && pack[phrase] !== phrase, `${lang}: ${phrase}`);
    }
  }
});
