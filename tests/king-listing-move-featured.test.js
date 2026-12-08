'use strict';

// 6 Dec 2026 (Arthur): King → Agents → Manage → Move did nothing.
// Destinations now include Featured Properties and every current agent (not
// just the filtered table), the card and toast report success or failure,
// and featuring uses the same extra_fields.featured flag as Live & featured.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('path');
const express = require('express');
const vm = require('node:vm');

const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');

const LISTING_ID = '000f79c1-ca94-44e8-a25c-994d93c7b0a2';
const AGENT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const AGENT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function mount({ listing, agent, audits = [] }) {
  const manager = require('../routes/adminAgentManager');
  const queries = [];
  const client = {
    async query(sql, values) {
      const text = String(sql).replace(/\s+/g, ' ');
      queries.push({ sql: text, values });
      if (/^BEGIN|^COMMIT|^ROLLBACK/i.test(text.trim())) return { rows: [] };
      if (/FROM properties WHERE id = \$1 FOR UPDATE/.test(text)) return { rows: listing ? [listing] : [] };
      if (/UPDATE properties[\s\S]*extra_fields/.test(text)) return { rows: [{ id: LISTING_ID }] };
      if (/UPDATE properties SET agent_id/.test(text)) return { rows: [] };
      if (/FROM agents WHERE id = \$1/.test(text)) return { rows: agent ? [agent] : [] };
      if (/INSERT INTO property_moderation_events/.test(text)) return { rows: [] };
      throw new Error(`Unhandled: ${text}`);
    },
    release() { this.released = true; }
  };
  const router = express.Router();
  manager.registerAgentManagerRoutes(router, {
    db: { query: async () => ({ rows: [] }), getClient: async () => client },
    writeAudit: async (action, details, actor) => { audits.push({ action, details, actor }); },
    adminActorId: () => '11111111-1111-4111-8111-111111111111',
    cleanText: (v) => String(v || '').trim(),
    isValidEmail: () => true,
    normalizePhone: (v) => v,
    actorLabel: () => 'King',
    onListingsChanged: () => {}
  });
  const app = express();
  app.use(express.json());
  app.use(router);
  return { app, client, audits, queries };
}

async function post(app, body) {
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/agent-manager/listings/${LISTING_ID}/move`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
    });
    return { status: res.status, body: await res.json() };
  } finally {
    await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
}

test('Move to Featured Properties pins the listing and writes the audit log', async () => {
  const { app, client, audits, queries } = mount({
    listing: { id: LISTING_ID, agent_id: AGENT_A, status: 'approved', lister_name: 'Doreen', title: 'Kyengera', featured: false }
  });
  const res = await post(app, { destination: 'featured' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data && res.body.data.featured, true, JSON.stringify(res.body));
  assert.match(res.body.data.message, /Featured Properties/);
  const extra = queries.find((q) => /UPDATE properties SET extra_fields/.test(q.sql))?.values?.[1];
  const parsed = typeof extra === 'string' ? JSON.parse(extra) : extra;
  assert.equal(parsed.featured, true);
  assert.equal(parsed.featured_pinned, true);
  assert.equal(audits[0].action, 'admin_agent_listing_featured');
  assert.equal(audits[0].details.agent_id, AGENT_A);
  assert.equal(client.released, true);
});

test('Unpin from Featured clears the pin', async () => {
  const { app, audits, queries } = mount({
    listing: { id: LISTING_ID, agent_id: AGENT_A, status: 'approved', featured: true }
  });
  const res = await post(app, { destination: 'unfeatured' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const extra = queries.find((q) => /UPDATE properties SET extra_fields/.test(q.sql))?.values?.[1];
  const parsed = typeof extra === 'string' ? JSON.parse(extra) : extra;
  assert.equal(parsed.featured, false);
  assert.equal(parsed.featured_pinned, false);
  assert.equal(audits[0].action, 'admin_agent_listing_unfeatured');
});

test('a listing that is not live cannot be featured, and a twice-featured listing is refused', async () => {
  let res = await post(mount({ listing: { id: LISTING_ID, agent_id: AGENT_A, status: 'pending', featured: false } }).app, { destination: 'featured' });
  assert.equal(res.status, 409);
  res = await post(mount({ listing: { id: LISTING_ID, agent_id: AGENT_A, status: 'approved', featured: true } }).app, { destination: 'featured' });
  assert.equal(res.status, 409);
  res = await post(mount({ listing: { id: LISTING_ID, agent_id: AGENT_A, status: 'approved', featured: false } }).app, {});
  assert.equal(res.status, 400);
});

test('moving to another agent still works and is audited on both records', async () => {
  const { app, audits } = mount({
    listing: { id: LISTING_ID, agent_id: AGENT_A, status: 'approved', lister_name: 'Doreen', featured: false },
    agent: { id: AGENT_B, full_name: 'Nas Realtors Ltd', removed_at: null }
  });
  const res = await post(app, { agent_id: AGENT_B });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.to_agent_name, 'Nas Realtors Ltd');
  assert.deepEqual(audits.map((a) => a.action), ['admin_agent_listing_moved', 'admin_agent_listing_received']);
  assert.equal(audits[0].details.agent_id, AGENT_A);
  assert.equal(audits[1].details.agent_id, AGENT_B);
});

test('the Move to dropdown always offers Featured Properties and uses every current agent, not the filtered table', () => {
  const source = read('assets', 'makaug-app.js');
  const start = source.indexOf('function adminAgentManagerListingActions(l, agentId)');
  const end = source.indexOf('\nfunction adminAgentManagerListingEditForm', start);
  const context = { adminAttr: (v) => String(v), adminEscape: (v) => String(v), translateListingLabel: (v) => v, adminAgentManagerChip: (label) => label, adminAgentManagerListingEditForm: () => "", ADMIN_AGENT_MANAGER_STATE: { rows: [{ id: 'self', full_name: 'Only me' }], detail: { move_agents: [{ id: 'other', full_name: 'Other Agent', phone: '0700000278' }] } } };
  vm.runInNewContext(source.slice(start, end) + '\nthis.adminAgentManagerListingActions = adminAgentManagerListingActions;', context);
  const html = context.adminAgentManagerListingActions({ id: LISTING_ID, featured: false }, 'self');
  assert.match(html, /<option value="featured">Featured Properties</);
  assert.doesNotMatch(html, /value="unfeatured"/);
  assert.match(html, />Other Agent ·278</);
  assert.doesNotMatch(html, />Only me/);
  assert.match(html, /adminAgentManagerMoveListing\('.*', event\)/);
  const featured = context.adminAgentManagerListingActions({ id: LISTING_ID, featured: true }, 'self');
  assert.match(featured, /value="unfeatured">Unpin from Featured</);
  assert.match(source, /data-listing-move-msg/);
  assert.match(source, /Choose where to move this listing/);
  assert.match(source, /z-index: 11000/ === false ? /showMoveMessage/ : /showMoveMessage/);
});

test('the toast sits above the agent panel, and the daily rotation leaves a staff-pinned featured listing alone', () => {
  const page = read('index.html');
  const toast = page.slice(page.indexOf('    .toast {'), page.indexOf('.toast.show'));
  assert.match(toast, /z-index:\s*11000/);
  const rotation = read('services', 'featuredRotationService.js');
  // UPDATE properties has no alias "p": the helper is called with none (8 Dec
  // 2026: with its default "p" every rotation failed with "missing FROM-clause
  // entry for table p" from 7 Dec, and Featured stopped changing).
  assert.equal((rotation.match(/featuredPinProtectedSql\(''\)/g) || []).length, 2);
  assert.match(rotation, /AND NOT \$\{featuredPinProtectedSql\(''\)\}/);
  assert.doesNotMatch(rotation, /featuredPinProtectedSql\(\)/);
});

test('Move to labels are translated in every site language', () => {
  for (const lang of ['ac', 'am', 'ar', 'lg', 'ny', 'rn', 'sm', 'sw']) {
    const pack = JSON.parse(read('assets', 'i18n', `site-${lang}.json`)).phrases;
    for (const phrase of ['Move to…', 'Move', 'Featured Properties', 'Take off Featured Properties', 'Unpin from Featured', 'Pinned to Featured', 'Unpin this listing from Featured Properties?', 'Add this listing to Featured Properties on the public site? It will stay with this agent.', 'Choose where to move this listing.', 'Added to Featured Properties.', 'Taken off Featured Properties.']) {
      assert.ok(pack[phrase] && pack[phrase] !== phrase, `${lang}: ${phrase}`);
    }
  }
});

test('the staff-only admin move route refuses an unauthenticated request', async () => {
  const request = require('supertest');
  const app = express();
  app.use('/api/admin', require('../routes/admin'));
  const res = await request(app).post(`/api/admin/agent-manager/listings/${LISTING_ID}/move`).send({ destination: 'featured' });
  assert.ok([401, 403].includes(res.status), res.status);
  assert.equal(res.body.ok, false);
});
