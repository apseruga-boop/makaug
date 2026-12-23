'use strict';

// "Posted on website" (King > Agents & owners) returned Internal Server Error:
// the channel and search filters inside the "c" CTE referred to "c" itself,
// which is not in scope there, and the pay-link literal in last_contact_kind
// left array_agg ambiguous. These tests run the real SQL on a throwaway
// PostgreSQL when one is given (POSTER_TEST_PG_SOCKET / POSTER_TEST_PG_PORT),
// and otherwise check the generated SQL text.

const test = require('node:test');
const assert = require('node:assert/strict');
const roster = require('../services/staffPosterRosterService');

function capturingDb() {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql: String(sql), params });
      return { rows: /follow_up_total/.test(sql) ? [{ total: 0, follow_up_total: 0 }] : [] };
    }
  };
}

function cteFilterBodies(sql) {
  const bodies = [];
  const re = /c AS \(\s*SELECT \* FROM classified WHERE([\s\S]*?)\n\s*\),/g;
  let m;
  while ((m = re.exec(sql))) bodies.push(m[1]);
  return bodies;
}

test('channel and search filters inside the c CTE read classified, not c', async () => {
  const db = capturingDb();
  await roster.listPosters(db, { channel: 'website', search: 'plot', follow_up: '1' });
  assert.equal(db.calls.length, 2);
  for (const call of db.calls) {
    const bodies = cteFilterBodies(call.sql);
    assert.equal(bodies.length, 1, 'one c CTE per query');
    assert.match(bodies[0], /classified\.channel = \$1/);
    assert.match(bodies[0], /classified\.lister_name/);
    assert.doesNotMatch(bodies[0], /\bc\./, 'the c CTE cannot reference c');
  }
  assert.equal(db.calls[0].params[0], 'website');
});

test('last contact kind can pick the pay-link label without an ambiguous array_agg', async () => {
  const db = capturingDb();
  await roster.listPosters(db, { channel: 'all' });
  assert.match(db.calls[0].sql, /array_agg\('pay_link'::text /);
});

const SOCKET = process.env.POSTER_TEST_PG_SOCKET || '';
const PORT = process.env.POSTER_TEST_PG_PORT || '';
const pgSkip = SOCKET && PORT ? false : 'Needs a throwaway PostgreSQL socket (POSTER_TEST_PG_SOCKET / POSTER_TEST_PG_PORT).';

const SCHEMA = `
  CREATE EXTENSION IF NOT EXISTS pgcrypto;
  CREATE TABLE properties (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, inquiry_reference text,
    lister_name text, lister_phone text, lister_email text, status text, district text, area text,
    source text, listed_via text, extra_fields jsonb DEFAULT '{}'::jsonb,
    moderation_reason text, last_moderation_notification_at timestamptz, lister_paid_until date,
    rejected_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
  );
  CREATE TABLE notifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, channel text, type text, status text,
    related_listing_id uuid, sent_at timestamptz, created_at timestamptz DEFAULT now()
  );
  CREATE TABLE email_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), template_key text, related_listing_id uuid, sent_at timestamptz
  );
  CREATE TABLE pay_links (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), property_id uuid, sent_at timestamptz, opened_at timestamptz
  );
  CREATE TABLE call_attempts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), phone text, phone_key text, status text, outcome text,
    shown_at timestamptz, ended_at timestamptz
  );
`;

// Fixture people use placeholder numbers and example.com addresses only.
const FIXTURES = `
  INSERT INTO properties (title, inquiry_reference, lister_name, lister_phone, lister_email, status, source, listed_via, moderation_reason, lister_paid_until, created_at) VALUES
    ('Fixture plot one', 'FX-1', 'Fixture Owner A', '+256700000001', 'ownera@example.com', 'rejected', 'website', 'website', 'Fixture reason', NULL, now() - interval '5 days'),
    ('Fixture plot two', 'FX-2', 'Fixture Owner A', '+256700000001', 'ownera@example.com', 'approved', 'website', 'website', NULL, NULL, now() - interval '4 days'),
    ('Fixture house', 'FX-3', 'Fixture Owner B', '+256700000002', 'ownerb@example.com', 'approved', 'owner', 'online', NULL, current_date + 20, now() - interval '3 days'),
    ('Fixture flat via chat', 'FX-4', 'Fixture Lister C', '+256700000003', NULL, 'approved', 'whatsapp_employee_intake', 'whatsapp', NULL, NULL, now() - interval '2 days'),
    ('Fixture staff entry', 'FX-5', 'Fixture Lister D', '+256700000004', NULL, 'approved', 'direct_agent_whatsapp', 'admin_direct_agent_onboarding', NULL, NULL, now() - interval '2 days'),
    ('Fixture found online', 'FX-6', 'Fixture Lister E', '+256700000005', NULL, 'approved', 'found_online_property_source_v1', 'found_online', NULL, NULL, now() - interval '1 day'),
    ('QA test listing', 'FX-7', 'QA tester', '+256700000006', NULL, 'approved', 'website', 'website', NULL, NULL, now());
`;

async function withDb(fn) {
  const { Pool } = require('pg');
  const admin = new Pool({ host: SOCKET, port: Number(PORT), user: 'postgres', database: 'postgres' });
  const name = `poster_roster_${process.pid}`;
  await admin.query(`DROP DATABASE IF EXISTS ${name}`);
  await admin.query(`CREATE DATABASE ${name}`);
  const pool = new Pool({ host: SOCKET, port: Number(PORT), user: 'postgres', database: name });
  try {
    await pool.query(SCHEMA);
    await pool.query(FIXTURES);
    const ids = await pool.query(`SELECT id, inquiry_reference FROM properties`);
    const byRef = Object.fromEntries(ids.rows.map((r) => [r.inquiry_reference, r.id]));
    await pool.query(`INSERT INTO pay_links (property_id, sent_at, opened_at) VALUES ($1, now() - interval '1 day', now() - interval '1 hour')`, [byRef['FX-3']]);
    await pool.query(`INSERT INTO notifications (channel, type, status, related_listing_id, sent_at) VALUES ('email', 'listing_removed_followup', 'sent', $1, now() - interval '2 days')`, [byRef['FX-1']]);
    await fn(pool);
  } finally {
    await pool.end();
    await admin.query(`DROP DATABASE IF EXISTS ${name}`);
    await admin.end();
  }
}

test('listPosters runs on PostgreSQL for every channel, search and follow-up filter', { skip: pgSkip }, async () => {
  await withDb(async (pool) => {
    const website = await roster.listPosters(pool, { channel: 'website', page: 1, limit: 25 });
    assert.deepEqual(website.data.map((p) => p.name).sort(), ['Fixture Owner A', 'Fixture Owner B']);
    assert.equal(website.pagination.total, 2);
    const ownerA = website.data.find((p) => p.name === 'Fixture Owner A');
    assert.equal(ownerA.listings_count, 2);
    assert.equal(ownerA.needs_follow_up, true);
    assert.equal(ownerA.phone_masked.endsWith('001'), true);

    const all = await roster.listPosters(pool, { channel: 'all' });
    assert.equal(all.pagination.total, 5, 'QA rows stay out');

    const ownerB = all.data.find((p) => p.name === 'Fixture Owner B');
    assert.equal(ownerB.payment_status, 'paid');
    assert.equal(ownerB.last_contact_kind, 'pay_link');

    for (const channel of ['whatsapp', 'staff_added', 'found_online', 'other']) {
      const r = await roster.listPosters(pool, { channel });
      assert.equal(r.pagination.total, channel === 'other' ? 0 : 1, channel);
    }

    const search = await roster.listPosters(pool, { channel: 'website', search: 'house' });
    assert.deepEqual(search.data.map((p) => p.name), ['Fixture Owner B']);
    const byPhone = await roster.listPosters(pool, { channel: 'all', search: '002' });
    assert.deepEqual(byPhone.data.map((p) => p.name), ['Fixture Owner B']);

    const follow = await roster.listPosters(pool, { channel: 'website', follow_up: '1' });
    assert.ok(follow.data.every((p) => p.needs_follow_up));
    assert.ok(follow.data.some((p) => p.name === 'Fixture Owner A'));
  });
});

test('GET /agent-manager/posters answers 200 with the roster', { skip: pgSkip }, async () => {
  await withDb(async (pool) => {
    const express = require('express');
    const request = require('supertest');
    const { registerPosterRosterRoutes } = require('../routes/adminPosterRoster');
    const app = express();
    const router = express.Router();
    registerPosterRosterRoutes(router, { db: pool, cleanText: (v) => String(v == null ? '' : v).trim() });
    app.use('/api/admin', router);
    app.use((err, req, res, next) => res.status(500).json({ error: 'Internal Server Error' }));

    const res = await request(app).get('/api/admin/agent-manager/posters?channel=website&follow_up=&search=&page=1&limit=25');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.ok, true);
    assert.equal(res.body.data.length, 2);
    assert.equal(res.body.pagination.total, 2);

    const key = res.body.data[0].person_key || res.body.data[0].key;
    if (key) {
      const detail = await request(app).get(`/api/admin/agent-manager/posters/${encodeURIComponent(key)}`);
      assert.equal(detail.status, 200);
    }
    const all = await request(app).get('/api/admin/agent-manager/posters?channel=all&search=flat');
    assert.equal(all.status, 200);
    assert.equal(all.body.data.length, 1);
  });
});
