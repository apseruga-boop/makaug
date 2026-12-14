'use strict';

/**
 * 14 Dec 2026, 08:09 UTC. Ronald sent two captioned videos to Agent 007 and
 * typed COMPLETE. COMPLETE arrived ten seconds after the first video and two
 * and a half seconds before the second, which had been sent before it: the
 * batch closed, and "20 acres at Sesse" was not saved. COMPLETE now waits a
 * few seconds when the phone has been sending media, and media arriving while
 * it waits goes first.
 *
 * The same morning a pending listing was set to pending twice from the staff
 * desk, and its agent was sent "Pending Review" both times.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const sendOrder = require('../services/whatsappSendOrder');

function run(key, meta, label, order, options) {
  return sendOrder.runInSendOrder(key, meta, async () => { order.push(label); return label; }, { settleMs: 0, ...options });
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('COMPLETE waits for a video sent before it that arrives after it', async () => {
  sendOrder.resetSendOrderForTests();
  const order = [];
  await run('256700000189', { media: true, senderMs: 1000, describes: true }, 'video: 37 acres in Kira', order);
  const complete = run('256700000189', { senderMs: 2000, closes: true }, 'COMPLETE', order, { closeHoldMs: 120 });
  await wait(30);
  const late = run('256700000189', { media: true, senderMs: 2500, describes: true }, 'video: 20 acres at Sesse', order, { closeHoldMs: 120 });
  await Promise.all([complete, late]);
  assert.deepStrictEqual(order, ['video: 37 acres in Kira', 'video: 20 acres at Sesse', 'COMPLETE']);
});

test('COMPLETE with no media before it does not wait', async () => {
  sendOrder.resetSendOrderForTests();
  const order = [];
  const started = Date.now();
  await run('256700000190', { senderMs: 2000, closes: true }, 'COMPLETE', order, { closeHoldMs: 500 });
  assert.ok(Date.now() - started < 400, 'no hold without media');
  assert.deepStrictEqual(order, ['COMPLETE']);
});

test('words sent after COMPLETE stay after it', async () => {
  sendOrder.resetSendOrderForTests();
  const order = [];
  await run('256700000191', { media: true, senderMs: 1000 }, 'photo', order);
  const complete = run('256700000191', { senderMs: 2000, closes: true }, 'COMPLETE', order, { closeHoldMs: 100 });
  await wait(20);
  const next = run('256700000191', { senderMs: 3000 }, 'Agent 007', order, { closeHoldMs: 100 });
  await Promise.all([complete, next]);
  assert.deepStrictEqual(order, ['photo', 'COMPLETE', 'Agent 007']);
});

test('the hold is off in tests unless asked for, and bounded', () => {
  assert.strictEqual(sendOrder.closeHoldMs({ NODE_ENV: 'test' }), 0);
  assert.strictEqual(sendOrder.closeHoldMs({}), sendOrder.DEFAULT_CLOSE_HOLD_MS);
  assert.strictEqual(sendOrder.closeHoldMs({ WHATSAPP_CLOSE_HOLD_MS: '90000' }), 30000);
  assert.strictEqual(sendOrder.closeHoldMs({ WHATSAPP_CLOSE_HOLD_MS: '0' }), 0);
});

test('the inbound line marks COMPLETE as the word that closes a batch', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp.js'), 'utf8');
  const start = src.indexOf('async function processInboundRuntime(');
  const body = src.slice(start, src.indexOf('\nfunction processWhatsappCallEvent', start));
  assert.match(body, /closes: !hasMedia && isEmployeeIntakeComplete\(/);
});

test('a status that has not changed is not sent to the lister again', () => {
  const { ownerStatusUnchanged } = require('../routes/properties')._test;
  assert.strictEqual(ownerStatusUnchanged({ current: { status: 'pending' }, nextStatus: 'pending' }), true);
  assert.strictEqual(ownerStatusUnchanged({ current: { status: 'approved' }, nextStatus: 'approved' }), true);
  assert.strictEqual(ownerStatusUnchanged({ current: { status: 'pending' }, nextStatus: 'approved' }), false);
  assert.strictEqual(ownerStatusUnchanged({ current: { status: 'approved' }, nextStatus: 'rejected', reason: 'No clear photos' }), false);
  // A rejection again with a new reason is news; with the same one, it is not.
  assert.strictEqual(ownerStatusUnchanged({ current: { status: 'rejected', moderation_reason: 'No clear photos' }, nextStatus: 'rejected', reason: 'Wrong district' }), false);
  assert.strictEqual(ownerStatusUnchanged({ current: { status: 'rejected', moderation_reason: 'No clear photos' }, nextStatus: 'rejected', reason: 'No clear photos' }), true);
  assert.strictEqual(ownerStatusUnchanged({ current: {}, nextStatus: 'approved' }), false);
  const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'properties.js'), 'utf8');
  assert.match(src, /ownerStatusUnchanged\(\{ current: beforeDecision, nextStatus, reason: moderationReason \}\)/);
});

test('staff can import a captioned video with an answer: its caption is not lost to its video', () => {
  // The same message id is the caption and the video. One map held both, and
  // the video's entry replaced the caption's, so the override found no caption
  // and imported nothing.
  const admin = fs.readFileSync(path.join(__dirname, '..', 'routes', 'admin.js'), 'utf8');
  const route = admin.slice(admin.indexOf("router.post('/whatsapp/conversations/:phone/import-forwarded-adverts'"));
  const block = route.slice(0, route.indexOf("router.post('/agents/:id/restore'"));
  assert.match(block, /const base = captionsById\.get\(spec\.caption_message_id\)/);
  assert.match(block, /map\(\(id\) => mediaById\.get\(id\)\)/);
  assert.doesNotMatch(block, /byId\.set\(g\.caption_message_id, g\)/);
  const { employeePropertyFacts, employeePropertyMissing } = require('../routes/whatsapp').__test;
  const sesse = '20 ACRES FOR SALE AT SESSE AT 300M PER ACRE NEGOTIABLE';
  assert.deepStrictEqual(employeePropertyMissing(employeePropertyFacts(sesse, {})), ['which district Sesse is in']);
  const answered = employeePropertyFacts(`${sesse}\nKalangala`, {});
  assert.deepStrictEqual(employeePropertyMissing(answered), []);
  assert.strictEqual(answered.locationPatch.district, 'Kalangala');
});

const stays = require('../services/shortTermBookingService');

function hostDb({ rows = [], lastSent = '' } = {}) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql: String(sql), params });
      if (sql.includes('st-booking:weekly-correction') || sql.includes('st-booking:weekly-reply')) return { rows };
      if (sql.includes('st-booking:weekly-last-sent')) return { rows: lastSent ? [{ text: lastSent }] : [] };
      return { rows: [] };
    }
  };
}

const KISAASI = {
  id: '11111111-1111-4111-8111-111111111102',
  title: 'property for rent in Kisaasi',
  area: 'Kisaasi',
  district: 'Kampala',
  reference: 'ST-000002',
  slug: 'kisaasi-short-stay-st-000002',
  bedrooms: 1,
  property_type: 'apartment',
  source: 'imported',
  extra_fields: {},
  description: '',
  asked_at: new Date(Date.now() - 60 * 60 * 1000)
};

test('"It\'s a two bedroom please" after the weekly check is a correction for the team, not a new property', async () => {
  const fake = hostDb({ rows: [KISAASI], lastSent: 'Thanks 👍 *1-bed apartment in Kisaasi* (ST-000002) is marked open for bookings this week.' });
  const reply = await stays.handleHostStayReply(fake, { phone: '+256700000232', body: "It's a two bedroom please", dryRun: true });
  assert.strictEqual(reply.handled, true);
  assert.match(reply.message, /passed that to the team to correct on \*1-bed apartment in Kisaasi\* \(ST-000002\)/);
  assert.doesNotMatch(reply.message, /once it|will message|we will change/i, 'no promise about when');
});

test('only straight after the check-in, and only words about the stay', async () => {
  const after = 'Thanks 👍 *1-bed apartment in Kisaasi* (ST-000002) is marked open for bookings this week.';
  const notAfter = await stays.handleHostStayReply(hostDb({ rows: [KISAASI], lastSent: 'Here are the 3 cheapest homes' }), { phone: '+256700000232', body: "It's a two bedroom please", dryRun: true });
  assert.strictEqual(notAfter.handled, false);
  for (const advert of ['3 bedroom house in Kira for sale 450m', 'Two bedroom apartment Ntinda 1.2m per month', 'Plot 50x100 in Gayaza ugx 45m']) {
    const res = await stays.handleHostStayReply(hostDb({ rows: [KISAASI], lastSent: after }), { phone: '+256700000232', body: advert, dryRun: true });
    assert.strictEqual(res.handled, false, advert);
  }
  assert.strictEqual(stays.looksLikeStayCorrection('It has 3 bedrooms and sleeps 6 guests'), true);
  assert.strictEqual(stays.looksLikeStayCorrection('Thank you'), false);
});
