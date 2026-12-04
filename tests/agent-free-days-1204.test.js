'use strict';

/**
 * 4 Dec 2026. An agent whose free days ended that day wrote "I don't
 * understand how it works", and the owner agreed to give him two more. A free
 * period could only be given at approval, so there was no way to. Staff (King)
 * can now give an approved agent who has not paid more free days; the last
 * free day and paid_until move together.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const manager = require('../routes/adminAgentManager');
const { isStaffSharedKingTool } = require('../utils/staffSharedKingTools');

const ID = '286c366c-0000-4000-8000-000000000001';

function kampalaDay(offset = 0) {
  return new Date(Date.now() + 3 * 3600 * 1000 + offset * 86400000).toISOString().slice(0, 10);
}

function appWith(agent) {
  const calls = [];
  const audits = [];
  const db = {
    query: async (sql, params = []) => {
      calls.push({ sql: String(sql), params });
      if (/FROM agents WHERE id = \$1/.test(String(sql))) return { rows: agent ? [agent] : [] };
      return { rows: [], rowCount: 1 };
    }
  };
  const router = express.Router();
  manager.registerAgentManagerRoutes(router, {
    db,
    writeAudit: async (action, details) => { audits.push({ action, details }); },
    adminActorId: () => 'admin-1',
    cleanText: (v) => String(v || '').replace(/\s+/g, ' ').trim(),
    isValidEmail: () => true,
    normalizePhone: (v) => v,
    actorLabel: () => 'Arthur',
    onListingsChanged: () => {}
  });
  const app = express();
  app.use(express.json());
  app.use(router);
  return { app, calls, audits };
}

test('two more days from the last free day, when that is today', async () => {
  const today = kampalaDay();
  const { app, calls, audits } = appWith({ id: ID, status: 'approved', removed_at: null, fee_exempt: false, fee_offer_mode: 'free_period', fee_offer_until: today, paid_until: today });
  const res = await request(app).post(`/agent-manager/agents/${ID}/free-days`).send({ days: 2, reason: 'Two more days to load their places' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.free_until, kampalaDay(2));
  assert.equal(res.body.data.paid_until, kampalaDay(2));
  const update = calls.find((c) => /UPDATE agents/.test(c.sql));
  assert.ok(update);
  assert.match(update.sql, /fee_offer_mode = 'free_period', fee_offer_until = \$2::date/);
  assert.match(update.sql, /paid_until = GREATEST\(COALESCE\(paid_until, \$2::date\), \$2::date\)/);
  assert.equal(update.params[1], kampalaDay(2));
  assert.equal(audits[0].action, 'admin_agent_free_days_given');
  assert.equal(audits[0].details.before.fee_offer_until, today);
});

test('from today when the free days already ended, and from the last free day when it is still ahead', async () => {
  let { app } = appWith({ id: ID, status: 'approved', removed_at: null, fee_exempt: false, fee_offer_mode: 'free_period', fee_offer_until: kampalaDay(-3), paid_until: kampalaDay(-3) });
  let res = await request(app).post(`/agent-manager/agents/${ID}/free-days`).send({ days: 3, reason: 'Back to load places' });
  assert.equal(res.body.data.free_until, kampalaDay(3));
  ({ app } = appWith({ id: ID, status: 'approved', removed_at: null, fee_exempt: false, fee_offer_mode: 'free_period', fee_offer_until: kampalaDay(1), paid_until: kampalaDay(1) }));
  res = await request(app).post(`/agent-manager/agents/${ID}/free-days`).send({ days: 2, reason: 'More time' });
  assert.equal(res.body.data.free_until, kampalaDay(3));
  // An agent approved to pay straight away, who has not, can be given some too.
  ({ app } = appWith({ id: ID, status: 'approved', removed_at: null, fee_exempt: false, fee_offer_mode: 'pay_later', fee_offer_until: null, paid_until: null }));
  res = await request(app).post(`/agent-manager/agents/${ID}/free-days`).send({ days: 3, reason: 'Help to start' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.free_until, kampalaDay(3));
});

test('never for a paying, removed, exempt or unknown agent, or without a reason', async () => {
  const base = { id: ID, status: 'approved', removed_at: null, fee_exempt: false, fee_offer_mode: 'free_period', fee_offer_until: kampalaDay(-10), paid_until: kampalaDay(20) };
  let { app, calls } = appWith(base);
  let res = await request(app).post(`/agent-manager/agents/${ID}/free-days`).send({ days: 2, reason: 'More time' });
  assert.equal(res.status, 409, 'paid until well after the free days');
  assert.ok(!calls.some((c) => /UPDATE agents/.test(c.sql)));
  for (const agent of [{ ...base, paid_until: kampalaDay(-10), removed_at: '2026-11-30' }, { ...base, paid_until: kampalaDay(-10), status: 'pending' }, { ...base, paid_until: kampalaDay(-10), fee_exempt: true }]) {
    ({ app } = appWith(agent));
    res = await request(app).post(`/agent-manager/agents/${ID}/free-days`).send({ days: 2, reason: 'More time' });
    assert.equal(res.status, 409);
  }
  ({ app } = appWith(null));
  res = await request(app).post(`/agent-manager/agents/${ID}/free-days`).send({ days: 2, reason: 'More time' });
  assert.equal(res.status, 404);
  ({ app } = appWith({ ...base, paid_until: kampalaDay(-10) }));
  for (const bad of [{ days: 0, reason: 'x y z' }, { days: 40, reason: 'More time' }, { days: 2, reason: '' }]) {
    res = await request(app).post(`/agent-manager/agents/${ID}/free-days`).send(bad);
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
});

test('King only: staff cannot give free days', () => {
  assert.equal(isStaffSharedKingTool(`/agent-manager/agents/${ID}/free-days`, 'POST'), false);
});
