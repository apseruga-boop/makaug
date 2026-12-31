'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ids = require('../services/privateAgentIdService');
const storage = require('../services/agentIdentityStorageService');

const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 7)]);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

test('pgid refs are recognised and parsed', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  assert.equal(ids.isPgIdRef('pgid://' + id), true);
  assert.equal(ids.pgIdFromRef('pgid://' + id), id);
  assert.equal(ids.pgIdFromRef('pgid://nope'), null);
  assert.equal(ids.isPgIdRef('s3://bucket/key'), false);
});

test('magic bytes decide the ID file type', () => {
  assert.equal(ids.sniffIdBytes(JPG), 'image/jpeg');
  assert.equal(ids.sniffIdBytes(PDF), 'application/pdf');
  assert.equal(ids.sniffIdBytes(Buffer.from('<html><body>not an id</body></html>')), '');
  const fake = storage.parseIdentityDataUrl('data:image/jpeg;base64,' + Buffer.from('<html>hello hello</html>').toString('base64'));
  assert.equal(fake, null);
  assert.equal(storage.parseIdentityDataUrl('data:image/jpeg;base64,' + JPG.toString('base64')).mimeType, 'image/jpeg');
});

test('King view of a Postgres-backed ID is an inline data URL, missing rows are unavailable', async () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  const db = require('../config/database');
  const original = db.query;
  db.query = async () => ({ rows: [{ mime_type: 'image/jpeg', content: JPG }] });
  try {
    const view = await storage.viewableIdentityUrlAsync('pgid://' + id);
    assert.equal(view.available, true);
    assert.equal(view.storage, 'private_database');
    assert.ok(view.url.startsWith('data:image/jpeg;base64,'));
    db.query = async () => ({ rows: [] });
    const missing = await storage.viewableIdentityUrlAsync('pgid://' + id);
    assert.equal(missing.available, false);
  } finally {
    db.query = original;
  }
});
