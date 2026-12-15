'use strict';
/**
 * Agents & owners on the staff desk (Arthur, 15 Dec 2026). Ronald and Zam
 * (caller logins) get King's agents view: they list, open and manage agents
 * and can reinstate one, but never remove one (they ask Arthur, with a
 * reason). Phone numbers reach a staff login masked; the eye shows one number
 * for 10 seconds and every look is logged. Every name and number is made up.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

process.env.ADMIN_API_KEY = 'fixture-mc52-admin-key';
process.env.JWT_SECRET = 'fixture-mc52-auth-secret-not-production';
const STAFF_ID = 'aaaaaaaa-0000-4000-8000-0000000000c1';
const AGENT_ID = 'bbbbbbbb-0000-4000-8000-0000000000a1';
const FULL = '+256701234279';
const WA = '0772555123';
let staffScope = 'caller';
const authDb = {
  async query(sql, values) {
    if (/FROM users WHERE id = \$1/.test(String(sql))) {
      return { rows: [{ id: values[0], role: 'moderator', status: 'active', first_name: 'Ronnie', last_name: 'Fixture', email: 'ronnie@staff.example.test', profile_data: { staff_scope: staffScope, person_key: 'ronnie' } }] };
    }
    return { rows: [] };
  }
};
require.cache[require.resolve('../config/database')] = { id: 'database', filename: 'database', loaded: true, exports: authDb };
const auth = require('../middleware/auth');
const { isStaffSharedKingTool, isCallerAgentsTool } = require('../utils/staffSharedKingTools');
const { registerAgentManagerRoutes, maskPhonesDeep, PHONE_REVEAL_SECONDS } = require('../routes/adminAgentManager');
const removalRequests = require('../services/agentRemovalRequestService');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const digitsOf = (s) => String(s).replace(/\D/g, '');

function agentRow(extra = {}) {
  return { id: AGENT_ID, full_name: 'Fixture Homes', company_name: 'Fixture Homes Ltd', phone: FULL, whatsapp: WA, email: 'f@example.test', status: 'approved',
    removed_at: null, monthly_fee_ugx: 50000, total_listings: 2, live_listings: 1, registered_by_phone: '0700999888', districts_covered: [], specializations: [], nin: null, ...extra };
}

function buildApp() {
  const audits = [];
  const hits = { remove: 0, restore: 0, removal: 0 };
  const db = {
    async query(sql) {
      const text = String(sql).replace(/\s+/g, ' ');
      if (/BOOL_OR\(paid_at >=/.test(text)) return { rows: [agentRow()] };
      if (/LIMIT 500/.test(text) && /FROM agents a/.test(text) && !/WHERE removed_at IS NULL AND id <>/.test(text)) return { rows: [agentRow()] };
      if (/SELECT id, full_name, phone, whatsapp FROM agents WHERE id = \$1/.test(text)) return { rows: [agentRow()] };
      if (/FROM agents a LEFT JOIN users u/.test(text)) return { rows: [agentRow()] };
      if (/WHERE removed_at IS NULL AND id <>/.test(text)) return { rows: [{ id: 'x', full_name: 'Other', phone: '0788111222' }] };
      if (/FROM audit_logs/.test(text)) return { rows: [{ action: 'admin_agent_updated', details: { changes: { phone: { from: '0700111222', to: FULL } } } }] };
      if (/RIGHT\(regexp_replace/.test(text)) return { rows: [{ id: 'dup', full_name: 'Dup', phone: '0701234279' }] };
      if (/SELECT first_name, last_name, email, phone FROM users/.test(text)) return { rows: [{ first_name: 'Ronnie', last_name: 'Fixture', email: 'ronnie@staff.example.test', phone: '0700000001' }] };
      return { rows: [] };
    },
    async getClient() { throw new Error('no writes in this test'); }
  };
  const router = express.Router();
  // The same gate routes/admin.js puts in front of every /api/admin route.
  router.use((req, res, next) => {
    if (isStaffSharedKingTool(req.path, req.method)) {
      return auth.requireStaffOrAdminAccess(req, res, (err) => {
        if (err) return next(err);
        const scope = req.staffAuth && req.userAuth && req.userAuth.profile_data && req.userAuth.profile_data.staff_scope;
        if (scope === 'caller' && !/^\/(calling|desk)(\/|$)/.test(req.path) && !isCallerAgentsTool(req.path, req.method)) return res.status(403).json({ ok: false, error: 'Your login is for the calling screen only.' });
        return next();
      });
    }
    if (/^\/agents\/[^/]+\/remove(-preview)?$/.test(req.path) && req.get('x-api-key') !== process.env.ADMIN_API_KEY) {
      return Promise.resolve(auth.loadActiveUserFromToken(req)).catch(() => null).then((user) => {
        if (user && String(user.role || '').toLowerCase() === 'moderator') return res.status(403).json({ ok: false, error: 'Only Arthur can remove an agent.' });
        return auth.requireAdminApiKey(req, res, next);
      }).catch(next);
    }
    return auth.requireAdminApiKey(req, res, next);
  });
  registerAgentManagerRoutes(router, {
    db, writeAudit: async (action, details, actor) => { audits.push({ action, details, actor }); },
    adminActorId: (req) => req.adminAuth?.userId || req.staffAuth?.userId || 'admin_api_key',
    cleanText: (v) => String(v || '').trim(), isValidEmail: () => true, normalizePhone: (v) => v,
    actorLabel: (u) => [u.first_name, u.last_name].filter(Boolean).join(' '), onListingsChanged: () => {}, loadRequestUser: async () => null
  });
  router.post('/agents/:id/remove', (req, res) => { hits.remove += 1; res.json({ ok: true }); });
  router.post('/agents/:id/restore', (req, res) => { hits.restore += 1; res.json({ ok: true, data: { id: req.params.id } }); });
  router.post('/agents/:id/removal-request', (req, res) => {
    try { removalRequests.validateRequest({ agentId: req.params.id, reasonCode: req.body?.reason_code, note: req.body?.reason }); } catch (e) { return res.status(e.status || 500).json({ ok: false, error: e.message }); }
    hits.removal += 1; return res.json({ ok: true });
  });
  const app = express();
  app.use(express.json());
  app.use('/api/admin', router);
  app.use((error, _req, res, _next) => res.status(500).json({ ok: false, error: error.message }));
  return { app, audits, hits };
}
const staff = () => ({ Authorization: 'Bearer ' + jwt.sign({ sub: STAFF_ID }, process.env.JWT_SECRET) });

test('the admin gate lets callers into Agents & owners only (source check)', () => {
  assert.match(read('routes/admin.js'), /if \(STAFF_NEVER_REMOVE_RE\.test\(req\.path\) && req\.get\('x-api-key'\) !== process\.env\.ADMIN_API_KEY\) \{\s*return Promise\.resolve\(loadActiveUserFromToken\(req\)\)\.catch\(\(\) => null\)\.then\(\(user\) => \{\s*if \(user && String\(user\.role \|\| ''\)\.toLowerCase\(\) === 'moderator'\) return res\.status\(403\)/);
  assert.match(read('routes/admin.js'), /const STAFF_NEVER_REMOVE_RE = \/\^\\\/agents\\\/\[\^\/\]\+\\\/remove\(-preview\)\?\$\/;/);
  assert.match(read('routes/admin.js'), /scope === 'caller' && !\/\^\\\/\(calling\|desk\)\(\\\/\|\$\)\/\.test\(req\.path\) && !isCallerAgentsTool\(req\.path, req\.method\)/);
});

test('callers may list, open, manage and reinstate agents, never remove them', () => {
  const id = AGENT_ID;
  for (const [p, m] of [['/agent-manager/agents', 'GET'], [('/agent-manager/agents/' + id), 'GET'], [('/agent-manager/agents/' + id), 'PATCH'], [('/agent-manager/agents/' + id + '/reveal-phone'), 'POST'], ['/agent-manager/listings/' + id + '/state', 'POST'], [('/agents/' + id + '/restore'), 'POST'], [('/agents/' + id + '/removal-request'), 'POST'], [('/agents/' + id + '/status'), 'PATCH']]) {
    assert.equal(isCallerAgentsTool(p, m), true, m + ' ' + p);
  }
  for (const [p, m] of [[('/agents/' + id + '/remove'), 'POST'], [('/agents/' + id + '/remove-preview'), 'GET'], [('/agent-manager/agents/' + id + '/free-days'), 'POST'], ['/agent-removal-requests', 'GET'], ['/staff-performance', 'GET'], ['/outreach-tracker', 'GET']]) {
    assert.equal(isCallerAgentsTool(p, m), false, m + ' ' + p);
  }
  assert.equal(isStaffSharedKingTool(('/agents/' + id + '/remove'), 'POST'), false, 'remove stays King-only for every staff login');
  assert.equal(auth.isCallerPathAllowed('/api/admin/agent-manager/agents?show=active', 'GET'), true);
  assert.equal(auth.isCallerPathAllowed(('/api/admin/agents/' + id + '/remove'), 'POST'), false);
  assert.equal(auth.isCallerPathAllowed('/api/admin/agents', 'GET'), false, 'the old all-accounts list is not opened to callers');
});

test('a caller lists agents: same counts and money, no full phone numbers in the payload', async () => {
  const { app } = buildApp();
  const res = await request(app).get('/api/admin/agent-manager/agents?show=active').set(staff());
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.ok(res.body.counts && res.body.money_totals, 'cards and chips come through');
  const row = res.body.data[0];
  assert.equal(row.phone, '•••279');
  assert.equal(row.whatsapp, '•••123');
  const raw = JSON.stringify(res.body);
  for (const n of [FULL, WA, '0700999888']) assert.ok(!raw.includes(digitsOf(n)), 'no full number ' + n.slice(-3));
});

test('King (admin key) still sees full numbers', async () => {
  const { app } = buildApp();
  const res = await request(app).get('/api/admin/agent-manager/agents?show=active').set('x-api-key', process.env.ADMIN_API_KEY);
  assert.equal(res.status, 200);
  assert.equal(res.body.data[0].phone, FULL);
});

test('a caller opens an agent: numbers masked everywhere, history and duplicates too', async () => {
  const { app } = buildApp();
  const res = await request(app).get(('/api/admin/agent-manager/agents/' + AGENT_ID)).set(staff());
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const raw = JSON.stringify(res.body);
  assert.ok(res.body.data.agent);
  assert.equal(res.body.data.agent.phone, '•••279');
  for (const n of [FULL, WA, '0700999888', '0700111222', '0788111222']) assert.ok(!raw.includes(digitsOf(n)), 'no full number ' + n.slice(-3));
});

test('the eye reveals one number to a caller and logs who looked', async () => {
  const { app, audits } = buildApp();
  const res = await request(app).post(('/api/admin/agent-manager/agents/' + AGENT_ID + '/reveal-phone')).set(staff()).send({});
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.phone, FULL);
  assert.equal(res.body.data.seconds, 10);
  assert.equal(PHONE_REVEAL_SECONDS, 10);
  const log = audits.find((a) => a.action === 'agent_phone_revealed');
  assert.ok(log, 'reveal is logged');
  assert.equal(log.details.agent_id, AGENT_ID);
  assert.equal(log.actor, STAFF_ID);
  assert.equal(log.details.by, 'Ronnie Fixture');
  assert.ok(log.details.at);
});

test('a caller can reinstate but gets 403 on remove, which never runs', async () => {
  const { app, hits } = buildApp();
  const ok = await request(app).post(('/api/admin/agents/' + AGENT_ID + '/restore')).set(staff()).send({});
  assert.equal(ok.status, 200);
  assert.equal(hits.restore, 1);
  const no = await request(app).post(('/api/admin/agents/' + AGENT_ID + '/remove')).set(staff()).send({ reason_code: 'other', reason: 'gone' });
  assert.equal(no.status, 403, JSON.stringify(no.body));
  assert.equal(hits.remove, 0);
  staffScope = 'staff';
  try {
    const no2 = await request(app).post(('/api/admin/agents/' + AGENT_ID + '/remove')).set(staff()).send({ reason_code: 'other', reason: 'gone' });
    assert.equal(no2.status, 403, 'a full staff login cannot remove either');
    assert.equal(hits.remove, 0);
  } finally { staffScope = 'caller'; }
});

test('King (admin key) still removes', async () => {
  const { app, hits } = buildApp();
  const res = await request(app).post('/api/admin/agents/' + AGENT_ID + '/remove').set('x-api-key', process.env.ADMIN_API_KEY).send({});
  assert.equal(res.status, 200);
  assert.equal(hits.remove, 1);
});

test('a removal request needs a typed reason', async () => {
  const { app, hits } = buildApp();
  const none = await request(app).post(('/api/admin/agents/' + AGENT_ID + '/removal-request')).set(staff()).send({ reason_code: 'other', reason: '' });
  assert.equal(none.status, 400);
  assert.equal(hits.removal, 0);
  const ok = await request(app).post(('/api/admin/agents/' + AGENT_ID + '/removal-request')).set(staff()).send({ reason_code: 'other', reason: 'Same photos as another agent' });
  assert.equal(ok.status, 200);
  assert.equal(hits.removal, 1);
});

test('a masked or empty number sent back by a staff form is dropped, not saved', () => {
  let body = { phone: '•••279', whatsapp: '', full_name: 'X' };
  const mw = [];
  const router = { use: (p, fn) => { if (p === '/agent-manager') mw.push(fn); }, get() {}, post() {}, patch() {}, put() {}, delete() {} };
  registerAgentManagerRoutes(router, { db: { query: async () => ({ rows: [] }) }, writeAudit: async () => {}, adminActorId: () => null, cleanText: (v) => String(v || ''), isValidEmail: () => true, normalizePhone: (v) => v, actorLabel: () => '', onListingsChanged: () => {} });
  const req = { method: 'PATCH', body, staffAuth: { userId: STAFF_ID } };
  const res = { json: () => {}, locals: {} };
  mw[0](req, res, () => {});
  assert.deepEqual(req.body, { full_name: 'X' });
  assert.deepEqual(maskPhonesDeep({ rows: [{ contact_phone_verified_at: '2026-12-01T10:00:00Z', lister_phone: '0780234567' }] }), { rows: [{ contact_phone_verified_at: '2026-12-01T10:00:00Z', lister_phone: '•••567' }] });
});

// ---- front end ----
function extractFunction(src, name) {
  const start = src.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' exists');
  let i = src.indexOf('{', start); let depth = 0;
  for (; i < src.length; i += 1) { if (src[i] === '{') depth += 1; else if (src[i] === '}') { depth -= 1; if (depth === 0) break; } }
  return src.slice(start, i + 1);
}

test('the eye shows the number as a call link and masks it again after 10 seconds', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const src = read('assets/makaug-app.js');
  const ctx = { adminEscape: (v) => String(v), adminAttr: (v) => String(v), STAFF_PHONE_REVEAL_MS: 10000, ADMIN_PHONE_REVEAL_TIMERS: new Map(), setTimeout, clearTimeout };
  vm.createContext(ctx);
  vm.runInContext(extractFunction(src, 'adminAgentManagerShowRevealed'), ctx);
  const el = { attrs: { 'data-phone-mask': '•••279' }, innerHTML: '•••279', set textContent(v) { this.innerHTML = v; }, getAttribute(k) { return this.attrs[k]; } };
  ctx.adminAgentManagerShowRevealed(el, FULL);
  assert.match(el.innerHTML, /tel:\+256701234279/);
  t.mock.timers.tick(9999);
  assert.match(el.innerHTML, /701234279/, 'still shown just before 10 seconds');
  t.mock.timers.tick(1);
  assert.equal(el.innerHTML, '•••279', 'masked again at 10 seconds');
  assert.match(src, /const STAFF_PHONE_REVEAL_MS = 10 \* 1000;/);
});

test('the staff desk has Agents & owners for every staff login, translated, with its own page', () => {
  const sd = read('assets/staff-desk.js');
  assert.match(sd, /\['agents', '👩‍💼', 'Agents & owners', \['staff-agents-owners'\]\]/);
  assert.ok(!/\['agents', '👩‍💼', 'Agents & owners', \['staff-agents-owners'\], 1\]/.test(sd), 'not staff-only: callers see it');
  assert.match(sd, /'staff-agents-owners'\];/);
  const html = read('index.html');
  assert.match(html, /<section id="staff-agents-owners"[\s\S]*?id="staff-agents-owners-root" data-agent-manager-root/);
  const app = read('assets/makaug-app.js');
  const block = app.slice(app.indexOf('const STAFF_AGENTS_I18N = {'), app.indexOf('const STAFF_PHONE_REVEAL_MS'));
  const keys = ['staff_intro', 'nav', 'show', 'hidden', 'ask_remove', 'ask_remove_note', 'reason_ph', 'send', 'sent', 'reinstate', 'reinstate_confirm'];
  for (const lang of ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
    const line = block.split('\n').find((l) => l.trim().startsWith(lang + ': {'));
    assert.ok(line, 'labels in ' + lang);
    for (const k of keys) assert.ok(line.includes(k + ': "'), lang + ' has ' + k);
    assert.ok(new RegExp(lang + ': ').test(sd.slice(sd.indexOf('var AGENTS_LABEL'), sd.indexOf('function navLabel'))), 'menu label in ' + lang);
  }
  // Staff never get the Remove button; they ask Arthur and can reinstate.
  assert.match(app, /data-agent-reinstate/);
  assert.match(app, /staffAgentsT\("ask_remove"\)/);
});
