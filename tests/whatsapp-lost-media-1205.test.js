'use strict';

/**
 * 5 Dec 2026 (the owner: "go fam"). WhatsApp's connection here sometimes cannot
 * fetch a message's file ("didn't find any attachments in message"). The photo
 * or voice note then arrived with no file and often no words, was refused as
 * empty ("body, media, or location is required"), and the sender was never
 * told. Twelve were lost from 28 Nov, eight of them adverts Ronald forwarded,
 * two an agent's voice notes. The bridge now says when a file was meant to
 * come, and the sender is asked for it again, once in a burst.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';
process.env.WHATSAPP_WEB_BRIDGE_TOKEN = process.env.WHATSAPP_WEB_BRIDGE_TOKEN || 'lost-media-test-token';
process.env.WHATSAPP_DELIVERY_MODE = 'web_bridge';

const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const request = require('supertest');
const db = require('../config/database');
const whatsapp = require('../routes/whatsapp');
const route = whatsapp.__test;

const TOKEN = process.env.WHATSAPP_WEB_BRIDGE_TOKEN;

function fakeDb(state) {
  return async (sql, params = []) => {
    const s = String(sql);
    if (/INSERT INTO whatsapp_messages/.test(s) && /RETURNING id/.test(s)) return { rows: [{ id: 'm1' }] };
    if (/INSERT INTO whatsapp_messages/.test(s)) { state.logged.push({ type: params[3], payload: JSON.parse(params[4] || '{}') }); return { rows: [] }; }
    if (/INSERT INTO outbound_message_queue/.test(s)) { state.queued.push(params); return { rows: [{ id: `q${state.queued.length}`, status: 'pending' }] }; }
    if (/FROM whatsapp_sessions/.test(s)) {
      return { rows: [{ phone: params[0], current_step: 'main_menu', session_data: state.sessionData, listing_draft: {}, language: state.lang || 'en', last_message_at: new Date().toISOString() }] };
    }
    if (/UPDATE whatsapp_sessions/.test(s) && /session_data/.test(s)) {
      const patch = params.find((p) => typeof p === 'string' && p.startsWith('{'));
      if (patch) Object.assign(state.sessionData, JSON.parse(patch));
    }
    return { rows: [], rowCount: 1 };
  };
}

async function withDb(state, run) {
  const saved = { query: db.query, getClient: db.getClient };
  db.query = fakeDb(state);
  db.getClient = async () => ({ query: db.query, release() {} });
  try {
    return await run();
  } finally {
    db.query = saved.query;
    db.getClient = saved.getClient;
  }
}

const app = express();
app.use(express.json());
app.use('/api/whatsapp', whatsapp);
const post = (body) => request(app).post('/api/whatsapp/web-bridge/inbound').set({ 'x-whatsapp-web-bridge-token': TOKEN }).send(body);

test('a photo that never came is answered once, kindly, and is not refused as empty', async () => {
  const state = { sessionData: {}, logged: [], queued: [] };
  await withDb(state, async () => {
    const first = await post({ phone: '256700000998', body: '', message_id: 'false_998_1', media_missing: true, media_missing_kind: 'image', metadata: { source: 'waha_gows_inbound' } });
    assert.strictEqual(first.status, 200);
    assert.strictEqual(first.body.data.message, "📸 Sorry, a photo you just sent didn't come through on our side. Could you send it again?");
    assert.strictEqual(first.body.data.queued_reply, true);
    assert.ok(state.logged.some((row) => row.type === 'media_missing' && row.payload.metadata.media_missing === true), 'kept in the chat as a photo that never came');

    // The rest of an album that failed the same way: no second message.
    const second = await post({ phone: '256700000998', body: '', message_id: 'false_998_2', media_missing: true, media_missing_kind: 'image', metadata: { source: 'waha_gows_inbound' } });
    assert.strictEqual(second.status, 200, 'not refused, so the bridge does not keep retrying it');
    assert.strictEqual(second.body.data.message, '');
    assert.strictEqual(state.queued.length, 1);

    // An empty message with no file meant: refused as before.
    const empty = await post({ phone: '256700000999', body: '', message_id: 'false_999_1', metadata: { source: 'waha_gows_inbound' } });
    assert.strictEqual(empty.status, 400);
  });
});

test('its words are quoted so they know which one, and a voice note can be typed instead', async () => {
  assert.strictEqual(route.missingMediaNotice('en', 'image', '3 bedroom house for rent in Kira, 1.2m a month, call 0700 000 000 for viewing any day'),
    '📸 Sorry, the photo you sent with "3 bedroom house for rent in Kira, 1.2m a month, call…" didn\'t come through on our side. Could you send it again, with its words?');
  assert.strictEqual(route.missingMediaNotice('en', 'audio'), "🎙️ Sorry, your voice note didn't come through on our side. Could you send it again, or type it?");
  assert.match(route.missingMediaNotice('en', 'video'), /^🎬 Sorry, a video you just sent/);
  assert.match(route.missingMediaNotice('en', 'document'), /^📄 Sorry, a document you just sent/);
  assert.match(route.missingMediaNotice('en', 'unknown'), /^📎 Sorry, something you just sent/);
  assert.strictEqual(route.missingMediaNotice('sw', 'audio'), '🎙️ Samahani, ujumbe wa sauti uliotuma haukutufikia. Tafadhali utume tena, au uandike.');
  assert.strictEqual(route.missingMediaNotice('sw', 'image'), '📸 Samahani, picha uliyotuma haikutufikia. Tafadhali itume tena.');
  assert.match(route.missingMediaNotice('lg', 'image', 'Kira plot'), /^📸 Tusonyiwa, by'otuweerezza tebitutuuseeko\. Osobola okubiweereza nate n'ebigambo byabyo \("Kira plot"\)\?$/);
  for (const lang of ['en', 'sw', 'lg', 'ac']) {
    for (const kind of ['image', 'video', 'audio', 'document', 'unknown']) {
      assert.doesNotMatch(route.missingMediaNotice(lang, kind, ''), /undefined|\{|\}/, `${lang} ${kind}`);
    }
  }
});

test('the kinds the bridge can name, and only a flagged message counts', () => {
  assert.strictEqual(route.missingMediaKind({ media_missing: true, media_missing_kind: 'image' }), 'image');
  assert.strictEqual(route.missingMediaKind({ media_missing: 'true', media_missing_kind: 'ptt' }), 'audio');
  assert.strictEqual(route.missingMediaKind({ media_missing: true, media_missing_kind: 'hologram' }), 'unknown');
  assert.strictEqual(route.missingMediaKind({ media_missing_kind: 'image' }), '', 'not flagged: nothing missing');
  assert.strictEqual(route.missingMediaKind({}), '');
});

test('when a person from our team has the chat, the assistant says nothing', async () => {
  const state = { sessionData: {}, logged: [], queued: [] };
  await withDb(state, async () => {
    const quiet = await route.missingMediaReply({ phone: '256700001000', kind: 'image', session: { session_data: {} }, conversationControl: { ai_mode: 'off' }, step: 'main_menu' });
    assert.deepStrictEqual(quiet, { message: '', nextStep: 'main_menu' });
    const told = await route.missingMediaReply({ phone: '256700001000', kind: 'image', session: { session_data: {} }, conversationControl: { ai_mode: 'autopilot' }, step: 'employee_property_media' });
    assert.match(told.message, /^📸 Sorry/);
    assert.strictEqual(told.nextStep, 'employee_property_media', 'where they were is kept');
    assert.ok(state.sessionData.media_missing_notice_at, 'remembered, so a burst gets one message');
  });
});

test('a photo that never came is not part of an advert when adverts are gathered from the chat', async () => {
  const t0 = Date.parse('2026-12-03T14:42:50Z');
  const at = (s) => new Date(t0 + s * 1000).toISOString();
  const rows = [
    { id: 1, wa_message_id: 'p1', created_at: at(0), message_type: 'media', payload: { mediaUrl: 'https://bridge.example/media?p=p1', mediaType: 'image/jpeg' } },
    { id: 2, wa_message_id: 'lost', created_at: at(2), message_type: 'media_missing', payload: { body: '2 bedroom house for rent in Kira at 900k', metadata: { media_missing: true, media_missing_kind: 'image' } } },
    { id: 3, wa_message_id: 'p2', created_at: at(4), message_type: 'media', payload: { body: '3 bedroom house for sale in Najjera at 450m', mediaUrl: 'https://bridge.example/media?p=p2', mediaType: 'image/jpeg' } }
  ];
  const original = db.query;
  db.query = async (sql) => (/FROM whatsapp_messages/.test(String(sql)) ? { rows } : { rows: [] });
  try {
    const { groups } = await whatsapp.groupForwardedAdverts('256700001001', { since: at(-60) });
    assert.ok(groups.every((g) => !/Kira at 900k/.test(g.caption)), 'its words wait for the photo to be sent again');
    assert.ok(groups.some((g) => /Najjera/.test(g.caption)));
  } finally {
    db.query = original;
  }
});
