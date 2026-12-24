'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const billingOps = require('../services/billingOpsService');
const agentGoodbye = require('../services/agentGoodbyeService');
const offPlan = require('../services/offPlanService');

const AGENT_ID = '11111111-1111-4111-8111-111111111111';
const PROP_ID = '22222222-2222-4222-8222-222222222222';
const DEV_ID = '33333333-3333-4333-8333-333333333333';

function makeInMemoryDb(initial = {}) {
  const state = {
    agent: {
      id: AGENT_ID,
      full_name: 'Sample Agent',
      greeting_name: 'Sample',
      phone: '0700000001',
      whatsapp: '256700000001',
      user_id: null,
      status: 'approved',
      fee_exempt: false,
      removed_at: null,
      removed_reason: null,
      removed_by: null,
      removal_snapshot: null,
      billing_suspended_at: null,
      billing_snapshot: null,
      ...initial.agent
    },
    properties: (initial.properties || [{ id: PROP_ID, agent_id: AGENT_ID, status: 'approved' }]).map((p) => ({ ...p })),
    developments: (initial.developments || [{ id: DEV_ID, source_agent_id: AGENT_ID, status: 'published' }]).map((d) => ({ ...d }))
  };

  async function query(sql, params = []) {
    const s = String(sql).replace(/\s+/g, ' ').trim();
    if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(s)) return { rows: [] };

    if (/SELECT .* FROM agents WHERE id = \$1/i.test(s)) {
      return { rows: params[0] === state.agent.id ? [{ ...state.agent }] : [] };
    }

    if (/UPDATE properties p SET status = 'hidden'/i.test(s)) {
      const updated = [];
      for (const p of state.properties) {
        if (p.agent_id === params[0] && ['approved', 'pending'].includes(p.status)) {
          const prev = p.status;
          p.status = 'hidden';
          updated.push({ id: p.id, previous_status: prev });
        }
      }
      return { rows: updated };
    }

    if (/UPDATE off_plan_developments d SET status = 'archived'/i.test(s)) {
      const updated = [];
      for (const d of state.developments) {
        if (d.source_agent_id === params[0] && ['published', 'pending_review', 'changes_requested'].includes(d.status)) {
          const prev = d.status;
          d.status = 'archived';
          updated.push({ id: d.id, previous_status: prev });
        }
      }
      return { rows: updated };
    }

    if (/UPDATE agents SET billing_suspended_at = NOW\(\)/i.test(s)) {
      state.agent.billing_suspended_at = new Date().toISOString();
      state.agent.status = 'suspended';
      state.agent.billing_snapshot = JSON.parse(params[1]);
      return { rows: [] };
    }

    if (/UPDATE properties SET status = \$2, updated_at = NOW\(\) WHERE id = \$1 AND status = 'hidden'/i.test(s)) {
      const prop = state.properties.find((p) => p.id === params[0] && p.status === 'hidden');
      if (!prop) return { rows: [] };
      prop.status = params[1];
      return { rows: [{ id: prop.id }] };
    }

    if (/UPDATE off_plan_developments SET status = \$2, updated_at = NOW\(\) WHERE id = \$1 AND status = 'archived'/i.test(s)) {
      const dev = state.developments.find((d) => d.id === params[0] && d.status === 'archived');
      if (!dev) return { rows: [] };
      dev.status = params[1];
      return { rows: [{ id: dev.id }] };
    }

    if (/UPDATE agents SET billing_suspended_at = NULL, billing_snapshot = NULL/i.test(s)) {
      state.agent.billing_suspended_at = null;
      state.agent.billing_snapshot = null;
      state.agent.status = params[1];
      return { rows: [] };
    }

    if (/UPDATE agents SET removed_at = NULL, removed_reason = NULL, removed_by = NULL, removal_snapshot = NULL/i.test(s)) {
      state.agent.removed_at = null;
      state.agent.removed_reason = null;
      state.agent.removed_by = null;
      state.agent.removal_snapshot = null;
      state.agent.status = params[1];
      return { rows: [] };
    }

    return { rows: [] };
  }

  return {
    state,
    query,
    async getClient() {
      return { query, release() {} };
    }
  };
}

test('billing take-down hides both properties and off-plan developments and reinstatement restores both', async () => {
  const db = makeInMemoryDb();
  const takenDown = await billingOps.takeDownAgentForBilling(db, { agentId: AGENT_ID, actor: 'admin' });

  assert.equal(takenDown.listings_hidden, 1);
  assert.equal(takenDown.off_plan_hidden, 1);
  assert.equal(db.state.agent.status, 'suspended');
  assert.ok(db.state.agent.billing_suspended_at);
  assert.equal(db.state.properties[0].status, 'hidden');
  assert.equal(db.state.developments[0].status, 'archived');
  assert.deepEqual(db.state.agent.billing_snapshot.off_plan_developments, [
    { id: DEV_ID, previous_status: 'published' }
  ]);

  const restored = await billingOps.reinstateAgentAfterPayment(db, { agentId: AGENT_ID, actor: 'payment', notify: false });
  assert.equal(restored.reinstated, true);
  assert.equal(restored.listings_restored, 1);
  assert.equal(restored.off_plan_restored, 1);
  assert.equal(db.state.agent.status, 'approved');
  assert.equal(db.state.agent.billing_suspended_at, null);
  assert.equal(db.state.agent.billing_snapshot, null);
  assert.equal(db.state.properties[0].status, 'approved');
  assert.equal(db.state.developments[0].status, 'published');
});

test('restoreRemovedAgent restores both hidden properties and archived off-plan developments', async () => {
  const db = makeInMemoryDb({
    agent: {
      status: 'suspended',
      removed_at: '2026-11-27T14:05:03.000Z',
      removed_reason: 'Has not paid yet',
      removal_snapshot: {
        previous_status: 'approved',
        reason_code: 'not_paying',
        listings: [{ id: PROP_ID, previous_status: 'approved' }],
        off_plan_developments: [{ id: DEV_ID, previous_status: 'published' }]
      }
    },
    properties: [{ id: PROP_ID, agent_id: AGENT_ID, status: 'hidden' }],
    developments: [{ id: DEV_ID, source_agent_id: AGENT_ID, status: 'archived' }]
  });

  const client = await db.getClient();
  const restored = await agentGoodbye.restoreRemovedAgent(client, AGENT_ID);

  assert.ok(restored);
  assert.equal(restored.listingsRestored, 1);
  assert.equal(restored.offPlanRestored, 1);
  assert.equal(db.state.agent.removed_at, null);
  assert.equal(db.state.agent.removal_snapshot, null);
  assert.equal(db.state.agent.status, 'approved');
  assert.equal(db.state.properties[0].status, 'approved');
  assert.equal(db.state.developments[0].status, 'published');
});

test('isPubliclyVisible blocks off-plan projects when archived or when source agent is removed or suspended', () => {
  const liveProject = {
    id: DEV_ID,
    country_code: 'UG',
    slug: 'sample-towers',
    name: 'Sample Towers',
    developer_name: 'Sample Dev',
    source_agent_id: AGENT_ID,
    source_display_name: 'Sample Dev',
    status: 'published',
    verification_status: 'verified',
    description: 'A verified off-plan residential development with modern apartments, landscaped gardens, and flexible payment schedules.',
    area: 'Kololo',
    district: 'Kampala',
    latitude: 0.326,
    longitude: 32.595,
    project_type: 'apartments',
    completion_date: '2028-06-01',
    construction_progress: 35,
    units_total: 40,
    units_sold: 10,
    units_available: 30,
    launch_price_ugx: 450000000,
    payment_plan_months: 24,
    unit_types: [{ name: '2 Bedroom', bedrooms: 2, price_ugx: 450000000 }],
    payment_plan: [{ stage: 'Booking', percentage: 20 }],
    images: [
      { url: 'https://example.com/1.jpg', caption: 'Exterior render', category: 'exterior' },
      { url: 'https://example.com/2.jpg', caption: 'Living room render', category: 'interior' },
      { url: 'https://example.com/3.jpg', caption: 'Master plan layout', category: 'site' }
    ],
    extra_fields: {},
    source_agent_status: 'approved',
    source_agent_removed_at: null,
    source_agent_billing_suspended_at: null
  };

  assert.equal(offPlan.isPubliclyVisible(liveProject), true);
  assert.equal(offPlan.isPubliclyVisible({ ...liveProject, status: 'archived' }), false);
  assert.equal(offPlan.isPubliclyVisible({ ...liveProject, source_agent_removed_at: '2026-11-27T14:05:03.000Z' }), false);
  assert.equal(offPlan.isPubliclyVisible({ ...liveProject, source_agent_billing_suspended_at: '2026-12-01T00:00:00.000Z' }), false);
  assert.equal(offPlan.isPubliclyVisible({ ...liveProject, source_agent_status: 'suspended' }), false);
});

test('public off-plan queries and admin remove/restore routes enforce source-agent non-payment guards', async () => {
  const seenSql = [];
  const fakeDb = {
    async query(sql) {
      seenSql.push(String(sql));
      return { rows: [] };
    }
  };
  await offPlan.listPublicDevelopments(fakeDb, { country_code: 'UG' });
  await offPlan.getPublicDevelopment(fakeDb, 'sample-towers', 'UG');
  await offPlan.listPublicMarkets(fakeDb);
  assert.equal(seenSql.length, 3);
  for (const sql of seenSql) {
    assert.match(sql, /a\.removed_at IS NULL AND a\.billing_suspended_at IS NULL/);
  }

  const adminSrc = fs.readFileSync(path.join(__dirname, '..', 'routes', 'admin.js'), 'utf8');
  assert.match(adminSrc, /UPDATE off_plan_developments d SET status = 'archived'/);
  assert.match(adminSrc, /off_plan_developments: offPlanDevelopments/);

  const mig310 = fs.readFileSync(
    path.join(__dirname, '..', 'db', 'migrations', '310_hide_off_plan_for_removed_agents.sql'),
    'utf8'
  );
  assert.match(mig310, /FROM off_plan_developments d/);
  assert.match(mig310, /JOIN agents a ON a\.id = d\.source_agent_id/);
  assert.match(mig310, /SET status = 'archived'/);
  assert.match(mig310, /off_plan_developments/);
});
