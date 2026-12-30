'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const service = require('../services/privateEvidenceService');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('staff evidence path helpers', () => {
  const id = '11111111-2222-3333-4444-555555555555';
  assert.equal(service.staffEvidencePath(id), `/api/staff/private-evidence/${id}`);
  assert.equal(service.isStaffEvidencePath(service.staffEvidencePath(id)), true);
  assert.equal(service.isStaffEvidencePath('https://media.example.test/a.jpg'), false);
  assert.equal(service.UUID_RE.test(id), true);
  assert.equal(service.UUID_RE.test('../x'), false);
});

test('repoint only touches evidence slots and listings without a public copy', async () => {
  const calls = [];
  const db = { query: async (sql, params) => { calls.push({ sql, params }); return { rowCount: 1, rows: [{ id: 'p' }] }; } };
  const out = await service.repointEvidenceReferences(db, 'https://media.example.test/e.jpg', '/api/staff/private-evidence/abc');
  assert.deepEqual(out, { images: 1, properties: 1 });
  assert.match(calls[0].sql, /COALESCE\(slot_key, ''\) = ANY/);
  assert.match(calls[1].sql, /NOT EXISTS/);
  assert.match(calls[1].sql, /<> ALL/);
});

test('evidence route sits behind the staff login and is never cached', () => {
  const staff = read('routes/staff.js');
  const guard = staff.indexOf('router.use(requireStaffAccess)');
  const route = staff.indexOf("router.get('/private-evidence/:id'");
  assert.ok(guard > 0 && route > guard, 'route must be registered after requireStaffAccess');
  const body = staff.slice(route, route + 1600);
  assert.match(body, /private, no-store/);
  assert.ok(body.includes("Cloudflare-CDN-Cache-Control': 'no-store'"));
  assert.match(body, /status\(404\)/);
});

test('new held-back intake evidence is moved to private storage', () => {
  const wa = read('routes/whatsapp.js');
  assert.match(wa, /kind === 'image' && !publicEligible && !privateMedia[\s\S]{0,200}privatizeEvidenceUrl/);
});

test('existing public evidence is moved on startup', () => {
  assert.match(read('server.js'), /privatizeExistingEvidence\(db, \{ logger \}\)/);
  const sql = read('db/migrations/318_private_evidence_files.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS private_evidence_files/);
  assert.match(sql, /original_url TEXT NOT NULL UNIQUE/);
});

test('public listing queries still exclude evidence slots', () => {
  assert.match(read('routes/properties.js'), /NOT IN \('source_evidence_original', 'quarantined_source_evidence'\)/);
});
