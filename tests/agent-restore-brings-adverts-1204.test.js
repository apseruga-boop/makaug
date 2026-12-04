'use strict';

/**
 * 4 Dec 2026. An agent removed for not paying sent shops in Nateete with a
 * voice note, and was told: "It goes to our team for review as soon as you
 * rejoin". Only paying brought what he had sent into review: an agent
 * brought back in King (Restore) would have found it still in his chat. And
 * his voice note was counted as one of the shops' photos, its transcript
 * written into their description.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const db = require('../config/database');
const goodbye = require('../services/agentGoodbyeService');
const whatsapp = require('../routes/whatsapp');

const admin = fs.readFileSync(path.join(__dirname, '../routes/admin.js'), 'utf8');

test("King's Restore brings what they sent while away into staff review, as paying does", () => {
  const start = admin.indexOf("router.post('/agents/:id/restore'");
  const block = admin.slice(start, admin.indexOf('router.', start + 10));
  const commit = block.indexOf("await client.query('COMMIT');");
  const importing = block.indexOf('await agentGoodbye.importAdvertsSentWhileAway(db, { agent, since: agent.removed_at })');
  assert.ok(commit > 0 && importing > commit, 'imported once the restore is saved');
  assert.match(block, /adverts_imported: imported\.imported \|\| 0/);
  assert.match(block, /agentGoodbye\.restoredAdvertsNote\(\{ agent, imported \}\), 'agent_restored_adverts'/);
});

test("the team's note says what came in, and what to load by hand", () => {
  const note = goodbye.restoredAdvertsNote({
    agent: { full_name: 'Testa Byansi' },
    imported: { imported: 1, not_saved: [{ caption: 'Plot in Kawempe', why: 'needs price' }], loose_media: 8 }
  });
  assert.match(note, /^✅ \*Testa Byansi is back on makaug \(restored in King\)\*/);
  assert.match(note, /1 property they sent while away is waiting in staff review\./);
  assert.match(note, /• "Plot in Kawempe" \(needs price\)/);
  assert.match(note, /📸 8 photos came without a description: check their chat\./);
});

test('a voice note is neither a photo of the place nor part of its description', async () => {
  assert.strictEqual(whatsapp.isVoiceNoteRow({ message_type: 'voice' }, {}), true);
  assert.strictEqual(whatsapp.isVoiceNoteRow({ message_type: 'media' }, { mediaType: 'audio/ogg; codecs=opus' }), true);
  assert.strictEqual(whatsapp.isVoiceNoteRow({ message_type: 'media' }, { mediaType: 'image/jpeg' }), false);
  const t0 = Date.parse('2026-12-04T16:39:18Z');
  const at = (s) => new Date(t0 + s * 1000).toISOString();
  const rows = [
    { id: 1, wa_message_id: 'v1', created_at: at(0), message_type: 'voice', payload: { body: 'Kubali koba memba hao walama', mediaUrl: 'https://bridge.example/media?p=v1', mediaType: 'audio/ogg' } },
    { id: 2, wa_message_id: 'p1', created_at: at(8), message_type: 'media', payload: { mediaUrl: 'https://bridge.example/media?p=p1', mediaType: 'image/jpeg' } },
    { id: 3, wa_message_id: 'p2', created_at: at(9), message_type: 'media', payload: { mediaUrl: 'https://bridge.example/media?p=p2', mediaType: 'image/jpeg' } },
    { id: 4, wa_message_id: 'p3', created_at: at(11), message_type: 'media', payload: { body: 'Shops at sale located in Natete at a price of 550M they occupying land of decimal of 17 and it also has a land title', mediaUrl: 'https://bridge.example/media?p=p3', mediaType: 'image/jpeg' } }
  ];
  const original = db.query;
  db.query = async (sql) => (/FROM whatsapp_messages/.test(String(sql)) ? { rows } : { rows: [] });
  try {
    const { groups, orphans } = await whatsapp.groupForwardedAdverts('256700000443', { since: at(-60) });
    assert.strictEqual(groups.length, 1);
    assert.doesNotMatch(groups[0].caption, /Kubali/, 'the voice note is not in the description');
    assert.deepStrictEqual(groups[0].media.map((m) => m.message_id).sort(), ['p1', 'p2', 'p3']);
    assert.ok(!orphans.some((m) => m.message_id === 'v1'), 'nor left over as a photo with no description');
  } finally {
    db.query = original;
  }
});
