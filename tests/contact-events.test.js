'use strict';
// Contact tracking (9 Dec 2026, migration 287): every WhatsApp, call, social,
// enquiry, request and Emma contact is one contact_events row with the lister,
// the country and the visitor; /go/contact still lands on the same wa.me / tel:.
// No database, no network. Run: node --test tests/contact-events.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const service = require('../services/contactEventService');
const { createContactEventsRouter } = require('../routes/contactEvents');

const root = path.join(__dirname, '..');
const LISTING = '11111111-2222-4333-8444-555555555555';
const AGENT = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const quiet = { warn() {}, info() {}, error() {} };

// A fake database that behaves like the INSERT … SELECT: the listing's agent is
// looked up from the listing id, and the row comes back.
function fakeDb() {
  const rows = [];
  const sql = [];
  return {
    rows,
    sql,
    async query(text, params = []) {
      sql.push({ text, params });
      if (/INSERT INTO contact_events/.test(text)) {
        const [channel, listingId, agentId, surface, language, country, device, visitor, session, page, internal, via, listerType] = params;
        const agent = listingId === LISTING ? AGENT : agentId;
        const row = {
          id: rows.length + 1, channel, listing_id: listingId, agent_id: agent,
          lister_type: listerType || (agent ? 'agent' : 'unknown'),
          lister_id: listerType === 'makaug' ? 'makaug' : (agent || 'unknown'),
          surface, language, country_code: country, device_type: device, visitor_id: visitor,
          session_id: session, page_path: page, is_internal: internal, via
        };
        rows.push(row);
        return { rows: [row] };
      }
      if (/COUNT\(\*\)::int AS contacts, COUNT\(DISTINCT/.test(text) && /listers_reached/.test(text)) {
        return { rows: [{ contacts: 3, unique_visitors: 2, listers_reached: 1 }] };
      }
      if (/GROUP BY channel/.test(text)) return { rows: [{ channel: 'whatsapp', contacts: 2, unique_visitors: 2 }, { channel: 'call', contacts: 1, unique_visitors: 1 }] };
      if (/GROUP BY e\.lister_id/.test(text)) return { rows: [{ lister_id: AGENT, lister_type: 'agent', name: 'Test Agent', contacts: 3 }] };
      if (/GROUP BY lister_type/.test(text)) return { rows: [{ lister_type: 'agent', contacts: 2, unique_visitors: 2 }, { lister_type: 'found_online', contacts: 1, unique_visitors: 1 }] };
      if (/AS country/.test(text)) return { rows: [{ country: 'UG', contacts: 2 }, { country: 'GB', contacts: 1 }] };
      if (/AS month/.test(text)) return { rows: [{ month: '2026-12', contacts: 3 }] };
      return { rows: [] };
    }
  };
}

async function start() {
  const db = fakeDb();
  const pending = [];
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(createContactEventsRouter({
    db, logger: quiet, onRecorded: (p) => pending.push(p),
    requireAdmin: (req, res, next) => (req.get('x-admin') === 'yes' ? next() : res.status(401).json({ ok: false }))
  }));
  const server = await new Promise((resolve) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { db, base, settle: () => Promise.all(pending), close: () => new Promise((r) => server.close(r)) };
}

const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';

test('a WhatsApp tap: /go/contact lands on the same wa.me link and logs the agent, country and visitor', async () => {
  const s = await start();
  try {
    const text = 'Hello, I am writing to enquire about this rental property on makaug.com: 2 bed in Ntinda.';
    const q = new URLSearchParams({ c: 'whatsapp', l: LISTING, s: 'listing_detail', lang: 'sw', v: '17000.123', sid: 'abc123', to: '256700000123', text, p: '/property/x' });
    const res = await fetch(`${s.base}/go/contact?${q}`, { redirect: 'manual', headers: { 'cf-ipcountry': 'KE', 'user-agent': PHONE_UA } });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), `https://wa.me/256700000123?text=${encodeURIComponent(text)}`);
    assert.match(res.headers.get('cache-control'), /no-store/);
    await s.settle();
    assert.equal(s.db.rows.length, 1);
    const row = s.db.rows[0];
    assert.equal(row.channel, 'whatsapp');
    assert.equal(row.listing_id, LISTING);
    assert.equal(row.agent_id, AGENT);
    assert.equal(row.lister_id, AGENT);
    assert.equal(row.country_code, 'KE');
    assert.equal(row.device_type, 'mobile');
    assert.equal(row.language, 'sw');
    assert.equal(row.visitor_id, '17000.123');
    assert.equal(row.via, 'redirect');
    // The visitor's message and the number are passed on, never stored.
    const params = JSON.stringify(s.db.sql.map((x) => x.params));
    assert.ok(!params.includes('Ntinda'));
    assert.ok(!params.includes('256700000123'));
  } finally { await s.close(); }
});

test('a call tap: GET lands on tel:, and the page beacon (POST) logs the agent and country', async () => {
  const s = await start();
  try {
    const res = await fetch(`${s.base}/go/contact?c=call&l=${LISTING}&to=0700000123`, { redirect: 'manual', headers: { 'cf-ipcountry': 'UG' } });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), 'tel:+256700000123');
    const beacon = await fetch(`${s.base}/go/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'cf-ipcountry': 'GB' },
      body: new URLSearchParams({ c: 'call', a: AGENT, s: 'broker_card', v: 'v1' })
    });
    assert.equal(beacon.status, 204);
    await s.settle();
    assert.equal(s.db.rows.length, 2);
    assert.deepEqual(s.db.rows.map((r) => [r.channel, r.agent_id, r.country_code]), [['call', AGENT, 'UG'], ['call', AGENT, 'GB']]);
  } finally { await s.close(); }
});

test('a "Message via social" tap logs a source_link event with the lister and the country', async () => {
  const s = await start();
  try {
    const res = await fetch(`${s.base}/go/contact`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-ipcountry': 'US' }, body: JSON.stringify({ c: 'source', l: LISTING, s: 'listing_detail' }) });
    assert.equal(res.status, 204);
    await s.settle();
    assert.equal(s.db.rows[0].channel, 'source_link');
    assert.equal(s.db.rows[0].agent_id, AGENT);
    assert.equal(s.db.rows[0].country_code, 'US');
  } finally { await s.close(); }
});

test('enquiry, request and Emma lead events carry the lister (agent or makaug) and the country', async () => {
  const db = fakeDb();
  const req = { get: (h) => ({ 'cf-ipcountry': 'RW', 'user-agent': PHONE_UA }[h.toLowerCase()] || '') };
  const enquiry = await service.recordContactEvent(db, service.eventFromRequest(req, { channel: 'enquiry', listing_id: LISTING, surface: 'listing_detail_form' }));
  const request = await service.recordContactEvent(db, service.eventFromRequest(req, { channel: 'request', agent_id: AGENT, surface: 'agent_profile_booking' }));
  const emma = await service.recordContactEvent(db, service.eventFromRequest(req, { channel: 'emma_lead', listerType: 'makaug' }));
  assert.deepEqual([enquiry.channel, enquiry.agent_id, enquiry.country_code], ['enquiry', AGENT, 'RW']);
  assert.deepEqual([request.channel, request.agent_id, request.country_code], ['request', AGENT, 'RW']);
  assert.deepEqual([emma.channel, emma.lister_id, emma.country_code], ['emma_lead', 'makaug', 'RW']);
  // The real routes call it, without waiting on it.
  const src = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  assert.match(src('routes/properties.js'), /void recordContactEvent\(db, eventFromRequest\(req, \{\s*channel: 'enquiry'/);
  assert.match(src('routes/agents.js'), /void recordContactEvent\(db, eventFromRequest\(req, \{\s*channel: 'request',\s*agent_id: agent\.id/);
  assert.match(src('routes/contact.js'), /channel: 'request',[^]*?listerType: 'makaug'/);
  assert.match(src('routes/emma.js'), /channel: 'emma_lead'/);
});

test('the SQL fills the lister for every kind of listing and never throws', async () => {
  const db = fakeDb();
  await service.recordContactEvent(db, { channel: 'whatsapp', listingId: LISTING });
  const sql = db.sql[0].text;
  assert.match(sql, /'found_online'/);
  assert.match(sql, /'developer'/);
  assert.match(sql, /'owner'/);
  assert.match(sql, /'phone:' \|\| LEFT\(MD5/);
  assert.match(sql, /'listing:' \|\| p\.id::text/);
  assert.equal(await service.recordContactEvent({ query: async () => { throw new Error('down'); } }, { channel: 'call' }), null);
  assert.equal(await service.recordContactEvent(null, { channel: 'call' }), null);
});

test('the redirect only ever goes to wa.me or tel:, and ignores taps with no lister', async () => {
  assert.equal(service.contactTarget({ channel: 'whatsapp', to: 'https://evil.example/256700000123' }), 'https://wa.me/256700000123');
  assert.equal(service.contactTarget({ channel: 'whatsapp', to: 'evil.example' }), 'https://wa.me/');
  assert.equal(service.contactTarget({ channel: 'call', to: 'javascript:alert(1)' }), null);
  assert.equal(service.contactTarget({ channel: 'enquiry', to: '256700000123' }), null);
  const s = await start();
  try {
    const bad = await fetch(`${s.base}/go/contact?c=call&to=abc`, { redirect: 'manual' });
    assert.equal(bad.status, 302);
    assert.equal(bad.headers.get('location'), '/');
    await fetch(`${s.base}/go/contact?c=whatsapp&to=256700000123`, { redirect: 'manual' });
    await s.settle();
    assert.equal(s.db.rows.length, 0);
  } finally { await s.close(); }
});

test('admin contact stats: behind the admin login; channels, visitors, top listers, split, countries, months', async () => {
  const s = await start();
  try {
    assert.equal((await fetch(`${s.base}/api/admin/contact-stats`)).status, 401);
    const res = await fetch(`${s.base}/api/admin/contact-stats?days=90`, { headers: { 'x-admin': 'yes' } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.days, 90);
    assert.equal(body.totals.contacts, 3);
    assert.equal(body.totals.unique_visitors, 2);
    assert.equal(body.by_channel[0].channel, 'whatsapp');
    assert.equal(body.top_listers[0].lister_id, AGENT);
    assert.equal(body.lister_split.found_online.contacts, 1);
    assert.equal(body.lister_split.agent.contacts, 2);
    assert.equal(body.countries[0].country, 'UG');
    assert.equal(body.monthly[0].month, '2026-12');
    const q = s.db.sql.map((x) => x.text).join('\n');
    assert.match(q, /NOT is_internal/);
    assert.match(q, /<> 'bot'/);
    assert.equal(service.clampDays('9999'), 400);
  } finally { await s.close(); }
});

test('the page: WhatsApp taps go through /go/contact, calls and social taps are beaconed, support taps are left out', () => {
  const app = fs.readFileSync(path.join(root, 'assets/makaug-app.js'), 'utf8');
  assert.match(app, /function logContactTap\(link, channel, context\)/);
  assert.match(app, /link\.setAttribute\("href", `\$\{API_BASE\}\/go\/contact\?/);
  assert.match(app, /setTimeout\(\(\) => \{ try \{ link\.setAttribute\("href", href\); \} catch \(_\) \{\} \}, 0\)/);
  assert.match(app, /target\.to === MAKAUG_SUPPORT_WHATSAPP/);
  assert.match(app, /navigator\.sendBeacon\(url, body\)/);
  assert.equal((app.match(/data-contact-channel="source"/g) || []).length, 3);
  assert.match(app, /href="tel:\$\{adminAttr\(phone\)\}" data-agent-id=/);
  assert.match(app, /class="agent-profile-btn is-wa" href="[^"]*" data-agent-id=/);
  const bundle = fs.readFileSync(path.join(root, 'assets/build/makaug-app.min.js'), 'utf8');
  assert.ok(bundle.includes('/go/contact'), 'the public bundle is rebuilt');
});

test('migration 287 is additive with a rollback, and the router is mounted', () => {
  const sql = fs.readFileSync(path.join(root, 'db/migrations/287_contact_events.sql'), 'utf8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS contact_events/);
  assert.ok(!/\b(DROP|DELETE|UPDATE|TRUNCATE|ALTER TABLE (?!contact_events))\b/i.test(sql.replace(/^--.*$/gm, '')));
  assert.ok(!/contact_phone|message/i.test(sql.replace(/^--.*$/gm, '')), 'no visitor phone or message column');
  assert.match(fs.readFileSync(path.join(root, 'scripts/rollback-287-contact-events.sql'), 'utf8'), /DROP TABLE IF EXISTS contact_events/);
  assert.match(fs.readFileSync(path.join(root, 'server.js'), 'utf8'), /createContactEventsRouter\(\{ db \}\)/);
});
