'use strict';

/**
 * The chats of the evening of 4 Dec 2026 (the owner: "relook at everything,
 * learn, and make sure there's no mistakes going forward").
 *
 * 1. An agent posted a house with its photo and was told, under its "Saved",
 *    "📸 Got your 4 photos and 4 videos — tell me about this property", and
 *    the same again four minutes later. They were photos he had sent the day
 *    before, after another house; nothing said so.
 * 2. Asked by our team that morning whether those photos were more of that
 *    house ("if so, just say and we'll add them"), a "yes" from him would
 *    have been met with "tell me about this property in one message".
 * 3. A house priced "USD 900,000" was announced live as "USh 3,420,000,000".
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const db = require('../config/database');
const route = require('../routes/whatsapp').__test;
const moderation = require('../services/listingModerationService');

const source = fs.readFileSync(require.resolve('../routes/whatsapp'), 'utf8');
const photo = (n, kind = 'image') => ({ url: `https://media.makaug.com/replay/${n}.${kind === 'image' ? 'jpg' : 'mp4'}`, kind, sha256: `s${n}`, mimeType: kind === 'image' ? 'image/jpeg' : 'video/mp4' });

test('photos waiting from earlier are named by when they came and what came before them', () => {
  const now = Date.parse('2026-12-04T17:13:52Z');
  const sent = Date.parse('2026-12-03T11:40:46Z');
  assert.strictEqual(route.kampalaWhenSaid(sent, now), 'yesterday at 2:40 pm');
  assert.strictEqual(route.kampalaWhenSaid(now - 3600000, now), 'today at 7:13 pm');
  assert.strictEqual(route.kampalaWhenSaid(Date.parse('2026-12-01T09:05:00Z'), now), 'Tue 1 Dec at 12:05 pm');

  const data = {
    whatsapp_agent_self_intake: true,
    pending_property_media: [photo(1), photo(2), photo(3), photo(4), photo(5, 'video'), photo(6, 'video'), photo(7, 'video'), photo(8, 'video')],
    pending_orphan_sender_ms: sent,
    property_media_meta: {
      a: { at: Date.parse('2026-12-03T11:40:00Z'), label: 'House for sale in Kira Town 3 Bedrooms' },
      b: { at: Date.parse('2026-12-03T09:28:00Z'), label: 'Mityana bulamu 40 acres estate' }
    }
  };
  const realNow = Date.now;
  Date.now = () => now;
  try {
    const notice = route.agentPendingNotice(data);
    assert.match(notice, /^📸 Still waiting from yesterday at 2:40 pm: the 4 photos and 4 videos you sent, just after "House for sale in Kira Town 3 Bedrooms"\. They are not on any property yet\./);
    assert.match(notice, /Which property are they\?/);
    assert.doesNotMatch(notice, /Got your 4 photos/);
    // Photos that have only just come are thanked for, as before.
    const fresh = route.agentPendingNotice({ ...data, pending_orphan_sender_ms: now - 60000 });
    assert.match(fresh, /^📸 Got your 4 photos and 4 videos — thank you!/);
    // With nothing saved just before them, no "just after".
    assert.match(route.agentPendingNotice({ ...data, property_media_meta: {} }), /you sent\. They are not on any property yet\./);
  } finally {
    Date.now = realNow;
  }
});

test('the same words are not sent to an agent again within six hours', async () => {
  const original = db.query;
  const seen = [];
  let found = true;
  db.query = async (sql, params = []) => { seen.push({ sql: String(sql), params }); return { rows: found ? [{ one: 1 }] : [] }; };
  try {
    assert.strictEqual(await route.sameWordsSentLately('+256700000201', '📸 Still waiting from yesterday at 2:40 pm: the 4 photos'), true);
    assert.match(seen[0].sql, /strpos\(COALESCE\(payload->>'text', ''\), \$2\) > 0/);
    assert.deepStrictEqual(seen[0].params[2], '6');
    found = false;
    assert.strictEqual(await route.sameWordsSentLately('+256700000201', '📸 Still waiting from yesterday at 2:40 pm: the 4 photos'), false);
    assert.strictEqual(await route.sameWordsSentLately('+256700000201', 'ok'), false, 'too short to judge');
  } finally {
    db.query = original;
  }
  const start = source.indexOf('async function sendEmployeeBatchSummary(phone, since) {');
  const body = source.slice(start, source.indexOf('\n}\n', start));
  assert.ok(body.indexOf('if (await sameWordsSentLately(phone, text)) return null;') > 0);
  assert.ok(body.indexOf('if (await sameWordsSentLately(phone, text)) return null;') < body.indexOf('return queueWhatsappWebBridgeAutoReply({'));
});

test('an answer to somebody on our team goes to the team, photos waiting or not', () => {
  for (const said of ['yes', 'Yes they are', 'same house', 'ok', 'No', 'Yes 👍']) assert.strictEqual(route.shortAnswer(said), true, said);
  for (const said of ['Kira Town 650M', 'House for sale in Ntinda 600m', '']) assert.strictEqual(route.shortAnswer(said), false, said);
  const answered = source.indexOf('if (data.whatsapp_agent_self_intake === true && pendingStoredMedia.length && shortAnswer(cleanBody)\n        && await agentTalkIsForAPerson({ phone, agent: data.agent || {}, said: cleanBody })) {');
  const courtesy = source.indexOf('if (data.whatsapp_agent_self_intake === true && pendingStoredMedia.length && isCourtesyOnly(cleanBody)) {');
  assert.ok(answered > 0 && courtesy > answered, 'asked before "your photos are safe with me"');
  assert.match(source.slice(answered, courtesy), /await markTalkLeftUnanswered\(phone\);\n\s+return \{ handled: true, nextStep: currentStep, message: '', leftUnanswered: true \};/);
});

test('a property priced in dollars is announced in dollars, with the shillings it is listed at', () => {
  const listing = {
    id: 'ee23e1f9-0000-4000-8000-000000000001',
    title: '10-bed house for sale in Ntinda',
    area: 'Ntinda',
    district: 'Kampala',
    price: 3420000000,
    currency: 'UGX',
    agent_id: 'c0a00001-0000-4000-8000-000000000001',
    extra_fields: { price_original: 900000, price_original_currency: 'USD', price_fx_rate_ugx: 3800 }
  };
  const live = moderation.buildOwnerStatusMessage({ listing, status: 'approved' });
  assert.match(live.whatsapp, /USD 900,000 \(about USh 3,420,000,000\)/);
  assert.match(live.text, /Price: USD 900,000 \(about USh 3,420,000,000\)/);
  // Shillings stay shillings.
  const ugx = moderation.buildOwnerStatusMessage({ listing: { ...listing, price: 600000000, extra_fields: {} }, status: 'approved' });
  assert.match(ugx.whatsapp, /USh 600,000,000/);
  assert.doesNotMatch(ugx.whatsapp, /about/);
  const sameCurrency = moderation.buildOwnerStatusMessage({ listing: { ...listing, price: 600000000, extra_fields: { price_original: 600000000, price_original_currency: 'UGX' } }, status: 'approved' });
  assert.doesNotMatch(sameCurrency.whatsapp, /about/);
});
