'use strict';

// 1 Jan 2027: "A Nature/ Tourist hotel for sale in Wakiso - Nkoowe", with 10
// unfinished cottages, came with an architect's 3D picture of it. The picture
// was turned away as "not a real photo", and the agent was told "the photo of
// a document (a title, say) is kept private".

process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');

// The picture check, answered by a stand-in for the vision model.
let answer = {};
const provider = require('../services/llmProvider');
provider.getProviderClient = () => ({
  chat: { completions: { create: async () => ({ choices: [{ message: { content: JSON.stringify(answer) } }] }) } }
});
const ai = require('../services/aiService');
const { __test } = require('../routes/whatsapp');

const check = (reply) => { answer = reply; return ai.classifyWhatsappListingPhoto({ imageDataUrl: `data:image/jpeg;base64,${'A'.repeat(400)}` }); };
const HOTEL = `A Nature/ Tourist hotel for sale in Wakiso - Nkoowe( 1.3km off main road)
10 unfinished cottages, functional restaurant and bar, works residence, standby generator, sitted on 5 acres, with a private milo land title on table!
Price is ugx. 1.2bn`;
const saved = (storedMedia, extra = {}) => __test.agentSelfIntakeSavedReply({
  data: { whatsapp_agent_self_intake: true, agent: { id: 'a1', full_name: 'Test Agent', profile_photo_url: 'x' } },
  facts: __test.employeePropertyFacts(HOTEL, {}), storedMedia, caption: HOTEL, ...extra
});

test("an architect's 3D picture is taken, and known for what it is", async () => {
  const byFlag = await check({ is_property_photo: false, is_screenshot_or_document: false, is_render: true, confidence: 0.9, reason: 'aerial picture of a hotel' });
  assert.deepEqual([byFlag.accepted, byFlag.render, byFlag.verdict], [true, true, 'accepted']);
  // The very words the check gave on the night, with no answer to is_render.
  const byWords = await check({ is_property_photo: false, is_screenshot_or_document: false, confidence: 0.9, reason: 'This is a 3D architectural rendering, not a real photo of a property.' });
  assert.deepEqual([byWords.accepted, byWords.render], [true, true]);
});

test('a photo, a screenshot, a title, a plan, a car and a sandwich are judged as before', async () => {
  const photo = await check({ is_property_photo: true, confidence: 0.95, reason: 'house exterior' });
  assert.deepEqual([photo.accepted, photo.render], [true, false]);
  const rendered = await check({ is_property_photo: true, confidence: 0.95, reason: 'walls rendered and painted, house exterior' });
  assert.deepEqual([rendered.accepted, rendered.render], [true, false], 'a wall that is rendered is a wall');
  const title = await check({ is_property_photo: false, is_screenshot_or_document: true, is_render: false, confidence: 0.95, reason: 'a land title document' });
  assert.deepEqual([title.accepted, title.render, title.verdict], [false, false, 'screenshot_or_document']);
  const screenshot = await check({ is_property_photo: false, is_screenshot_or_document: true, is_render: true, confidence: 0.95, reason: 'a screenshot of an app with a 3D render' });
  assert.deepEqual([screenshot.accepted, screenshot.render], [false, false]);
  const plan = await check({ is_property_photo: false, is_floor_plan: true, confidence: 0.95, reason: 'a 3D rendered floor plan' });
  assert.deepEqual([plan.accepted, plan.render, plan.floor_plan], [false, false, true]);
  const car = await check({ is_property_photo: false, is_vehicle: true, confidence: 0.95, reason: 'a car' });
  assert.deepEqual([car.accepted, car.verdict], [false, 'vehicle']);
  const food = await check({ is_property_photo: false, confidence: 0.95, reason: 'a sandwich' });
  assert.deepEqual([food.accepted, food.render, food.verdict], [false, false, 'non_property']);
});

test('the agent is told it is a 3D picture, and asked for real photos', () => {
  const reply = saved([{ kind: 'image', url: 'https://x/1.jpg', publicEligible: true, mediaValidation: { accepted: true, render: true, verdict: 'accepted' } }]);
  assert.match(reply, /Saved — your property in Nkoowe/);
  assert.match(reply, /1 photo saved/);
  assert.match(reply, /🖼️ Your picture is a 3D drawing of how it will look, I think\. Please send a few real photos too, or a short video/);
  assert.doesNotMatch(reply, /document|title, say|Still needed/);
  // With a real photo or a video beside it there is nothing to ask.
  for (const beside of [{ kind: 'image', url: 'https://x/2.jpg', publicEligible: true }, { kind: 'video', url: 'https://x/3.mp4' }]) {
    const more = saved([{ kind: 'image', url: 'https://x/1.jpg', publicEligible: true, mediaValidation: { render: true } }, beside]);
    assert.doesNotMatch(more, /3D drawing/);
  }
});

test('only a document is called a document', () => {
  const kept = (verdict) => ({ kind: 'image', url: `https://x/${verdict}.jpg`, publicEligible: false, evidenceOnly: true, ...(verdict ? { mediaValidation: { verdict } } : {}) });
  assert.match(saved([kept('screenshot_or_document')]), /🔒 The photo of a document \(a title, say\) is kept private/);
  const unclear = saved([kept('non_property')]);
  assert.match(unclear, /🔎 I could not see the property in one of your pictures, so it is not on the page\. Our team will have a look at it\./);
  assert.doesNotMatch(unclear, /document/);
  const both = saved([kept('screenshot_or_document'), kept('non_property'), kept('wrong_property_scene')]);
  assert.match(both, /🔒 The photo of a document/);
  assert.match(both, /in 2 of your pictures, so they are not on the page/);
  // Kept before the reason was recorded: as it always was.
  assert.match(saved([kept('')]), /🔒 The photo of a document/);
});

test('the same holds when the "Saved" message waits for the rest of the photos', () => {
  const data = { whatsapp_agent_self_intake: true, agent: { id: 'a1', full_name: 'Test Agent', profile_photo_url: 'x' } };
  __test.holdAgentSavedReply(data, {
    propertyId: 'p1', caption: HOTEL,
    storedMedia: [
      { kind: 'image', publicEligible: true, mediaValidation: { render: true } },
      { kind: 'image', publicEligible: false, evidenceOnly: true, mediaValidation: { verdict: 'non_property' } }
    ]
  });
  const reply = __test.releaseAgentSavedReply(data, { force: true });
  assert.match(reply, /3D drawing of how it will look/);
  assert.match(reply, /I could not see the property in one of your pictures/);
  assert.doesNotMatch(reply, /photo of a document/);
});

test('a hotel on sale is titled as one', () => {
  const building = __test.advertCommercialBuilding(HOTEL, 1200000000);
  assert.deepEqual([building.noun, building.type, building.deal], ['hotel', 'hospitality', 'for sale']);
  assert.equal(__test.employeePropertyFacts(HOTEL, {}).listingType, 'commercial');
  assert.equal(__test.advertCommercialBuilding('Beach resort for sale in Entebbe, 20 cottages, 3bn', 3000000000).noun, 'resort');
  // A plot beside a hotel is a plot, and a country house is a home.
  assert.equal(__test.advertCommercialBuilding('Plot for sale next to a hotel in Kira 50x100 at 80m', 80000000), null);
  assert.equal(__test.advertCommercialBuilding('Country house for sale in Mukono, 5 bedrooms, 600m', 600000000), null);
});
