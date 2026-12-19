'use strict';

/**
 * People's IDs are King's alone (Arthur, 19 Dec 2026): "the IDs are only
 * viewed to people on the King dashboard, myself and Sharon, who have access
 * to the King. The staff people do not have access to people's IDs at all."
 *
 * The 15 Dec staff desk shared all of King's Agents & owners with staff
 * logins, ID files included. Here a staff login (moderator, callers too) asks
 * for an agent and their ID files the way the dashboard does: the agent comes
 * back with no NIN and no ID file it could open, and every ID route says 403
 * and why. King, with the key or an admin login, sees everything as before.
 * Every name and number is made up.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

process.env.ADMIN_API_KEY = 'fixture-1219-admin-key';
process.env.JWT_SECRET = 'fixture-1219-auth-secret-not-production';
const STAFF_ID = 'aaaaaaaa-0000-4000-8000-0000000012c1';
const SHARON_ID = 'aaaaaaaa-0000-4000-8000-0000000012c2';
const AGENT_ID = 'bbbbbbbb-0000-4000-8000-0000000012a1';
const FILE_ID = 'dddddddd-0000-4000-8000-0000000012f1';
const NIN = 'CM00000000FAKE';
const USERS = {
  [STAFF_ID]: { id: STAFF_ID, role: 'moderator', status: 'active', first_name: 'Ronnie', last_name: 'Fixture', profile_data: { staff_scope: 'caller' } },
  [SHARON_ID]: { id: SHARON_ID, role: 'admin', status: 'active', first_name: 'Shaz', last_name: 'Fixture', profile_data: {} }
};
const audits = [];

function agentRow() {
  return {
    id: AGENT_ID, full_name: 'Fixture Homes', company_name: '', phone: '+256701234219', whatsapp: '+256701234219', email: 'f@example.test',
    status: 'approved', removed_at: null, nin: NIN, has_id_document: true, has_signup_id_document: true, signup_id_storage: 'private_bucket',
    identity_document_name: 'signup.jpg', districts_covered: [], specializations: [], monthly_fee_ugx: 50000
  };
}

const db = {
  async query(sql, values = []) {
    const text = String(sql).replace(/\s+/g, ' ');
    if (/FROM users WHERE id = \$1/.test(text)) return { rows: USERS[values[0]] ? [USERS[values[0]]] : [] };
    if (/SELECT first_name, last_name, email, phone FROM users/.test(text)) return { rows: [{ first_name: 'Ronnie', last_name: 'Fixture' }] };
    if (/FROM agents a LEFT JOIN users u/.test(text)) return { rows: [agentRow()] };
    if (/FROM agent_identity_files WHERE agent_id = \$1/.test(text)) {
      return { rows: [{ id: FILE_ID, agent_id: AGENT_ID, kind: 'id_front', label: 'ID front', original_name: 'whatsapp-id-front.jpg', mime_type: 'image/jpeg', byte_size: 1234, uploaded_by_label: 'The agent, on WhatsApp', uploaded_at: new Date('2026-12-19T10:00:00Z'), archived_at: null }] };
    }
    if (/FROM agent_identity_files f LEFT JOIN agents a/.test(text)) {
      return { rows: [{ id: FILE_ID, agent_id: AGENT_ID, kind: 'id_front', mime_type: 'image/jpeg', content: Buffer.from('fake-id-bytes'), uploaded_at: new Date(), archived_at: null, full_name: 'Fixture Homes' }] };
    }
    if (/FROM agents WHERE id = \$1/.test(text)) return { rows: [agentRow()] };
    if (/^UPDATE agents SET/.test(text)) return { rows: [], rowCount: 1 };
    return { rows: [] };
  },
  async getClient() { throw new Error('no transactions in this test'); }
};
require.cache[require.resolve('../config/database')] = { id: 'database', filename: 'database', loaded: true, exports: db };

const auth = require('../middleware/auth');
const { isStaffSharedKingTool, isCallerAgentsTool } = require('../utils/staffSharedKingTools');
const { isIdentityDocumentPath, KING_ONLY, KING_ONLY_ID_ERROR, scrubIdentityForNonKing } = require('../utils/identityPrivacy');
const { registerAgentManagerRoutes } = require('../routes/adminAgentManager');

function buildApp() {
  const router = express.Router();
  // The gate routes/admin.js puts in front of every /api/admin route.
  router.use((req, res, next) => {
    if (isStaffSharedKingTool(req.path, req.method)) {
      return auth.requireStaffOrAdminAccess(req, res, (err) => {
        if (err) return next(err);
        const scope = req.staffAuth && req.userAuth && req.userAuth.profile_data && req.userAuth.profile_data.staff_scope;
        if (scope === 'caller' && !/^\/(calling|desk)(\/|$)/.test(req.path) && !isCallerAgentsTool(req.path, req.method)) return res.status(403).json({ ok: false, error: 'Your login is for the calling screen only.' });
        return scrubIdentityForNonKing(req, res, next);
      });
    }
    if (isIdentityDocumentPath(req.path) && req.get('x-api-key') !== process.env.ADMIN_API_KEY) {
      return Promise.resolve(auth.loadActiveUserFromToken(req)).catch(() => null).then((user) => {
        if (user && String(user.role || '').toLowerCase() === 'moderator') return res.status(403).json({ ok: false, error: KING_ONLY_ID_ERROR, king_only: true });
        return auth.requireAdminApiKey(req, res, next);
      }).catch(next);
    }
    return auth.requireAdminApiKey(req, res, next);
  });
  registerAgentManagerRoutes(router, {
    db,
    writeAudit: async (action, details, actor) => { audits.push({ action, details, actor }); },
    adminActorId: (req) => req.adminAuth?.userId || req.staffAuth?.userId || 'admin_api_key',
    cleanText: (v) => String(v || '').trim(),
    isValidEmail: () => true,
    normalizePhone: (v) => v,
    actorLabel: (u) => [u.first_name, u.last_name].filter(Boolean).join(' '),
    onListingsChanged: () => {},
    loadRequestUser: async () => null
  });
  const app = express();
  app.use(express.json());
  app.use('/api/admin', router);
  app.use((error, _req, res, _next) => res.status(500).json({ ok: false, error: error.message }));
  return app;
}
const bearer = (id) => ({ Authorization: `Bearer ${jwt.sign({ sub: id }, process.env.JWT_SECRET)}` });
const STAFF = bearer(STAFF_ID);
const SHARON = bearer(SHARON_ID);
const KEY = { 'x-api-key': process.env.ADMIN_API_KEY };

test('a staff login opening an agent sees whether an ID is on file, never the ID', async () => {
  const res = await request(buildApp()).get(`/api/admin/agent-manager/agents/${AGENT_ID}`).set(STAFF);
  assert.equal(res.status, 200, JSON.stringify(res.body).slice(0, 200));
  const text = JSON.stringify(res.body);
  assert.doesNotMatch(text, /CM00000000FAKE/);
  assert.doesNotMatch(text, new RegExp(FILE_ID), 'no ID file it could ask for');
  assert.equal(res.body.data.agent.nin, KING_ONLY);
  assert.equal(res.body.data.agent.has_id_document, true);
  assert.deepEqual(res.body.data.id_files, [{ kind: 'id_front', label: 'ID front', uploaded_at: '2026-12-19T10:00:00.000Z', archived_at: null, king_only: true }]);
  assert.match(res.body.data.agent.phone, /^•••219$/, 'phones stay masked as before');
});

test('every ID route says 403 and why to a staff login, and never sends a file', async () => {
  const app = buildApp();
  for (const [method, url] of [
    ['get', `/api/admin/agent-manager/agents/${AGENT_ID}/id-files`],
    ['post', `/api/admin/agent-manager/agents/${AGENT_ID}/id-files`],
    ['get', `/api/admin/agent-manager/id-files/${FILE_ID}`],
    ['get', `/api/admin/agent-manager/id-files/${FILE_ID}?download=1`],
    ['post', `/api/admin/agent-manager/id-files/${FILE_ID}/archive`],
    ['get', `/api/admin/agent-manager/agents/${AGENT_ID}/signup-id`],
    ['delete', `/api/admin/agent-manager/id-files/${FILE_ID}`],
    ['get', `/api/admin/agents/${AGENT_ID}/identity-document`],
    ['patch', `/api/admin/agents/${AGENT_ID}/identity-document`],
    ['get', `/api/admin/properties/${crypto.randomUUID()}/id-document`]
  ]) {
    const res = await request(app)[method](url).set(STAFF).send(method === 'get' ? undefined : { reason: 'test', kind: 'id_front' });
    assert.equal(res.status, 403, `${method.toUpperCase()} ${url} → ${res.status}`);
    assert.equal(res.body.error, 'Only King (Arthur and Sharon) can open ID documents.');
    assert.match(res.headers['content-type'], /json/, 'no file bytes');
  }
});

test('King, with the key or an admin login (Sharon), opens the agent and the ID as before', async () => {
  const app = buildApp();
  for (const who of [KEY, SHARON]) {
    const res = await request(app).get(`/api/admin/agent-manager/agents/${AGENT_ID}`).set(who);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.agent.nin, NIN);
    assert.equal(res.body.data.id_files[0].id, FILE_ID);
    const file = await request(app).get(`/api/admin/agent-manager/id-files/${FILE_ID}`).set(who);
    assert.equal(file.status, 200);
    assert.equal(file.headers['cache-control'], 'no-store, private, max-age=0');
    assert.equal(file.body.toString(), 'fake-id-bytes');
  }
  assert.ok(audits.some((a) => a.action === 'admin_agent_id_file_viewed'), 'every look is logged');
});

test('a staff login cannot clear or overwrite an NIN it was never shown', async () => {
  const app = buildApp();
  const writes = [];
  const query = db.query;
  db.query = async (sql, values) => {
    if (/^UPDATE agents SET/.test(String(sql).trim())) writes.push({ sql: String(sql), values });
    return query(sql, values);
  };
  try {
    const masked = await request(app).patch(`/api/admin/agent-manager/agents/${AGENT_ID}`).set(STAFF).send({ nin: KING_ONLY });
    assert.equal(masked.status, 400, 'the shown "King only" is not a change: nothing to change');
    const typed = await request(app).patch(`/api/admin/agent-manager/agents/${AGENT_ID}`).set(STAFF).send({ nin: 'CM99999999NEWX' });
    assert.equal(typed.status, 200);
    assert.deepEqual(typed.body.data.changed, [], 'one is on file, so a staff login cannot replace it');
    assert.equal(writes.length, 0);
  } finally {
    db.query = query;
  }
});
