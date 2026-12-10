'use strict';
// Contact stats by surface (10 Dec 2026, migration 288): each tracked surface
// (no_results_rescue, sticky_bar) logs its views, its taps keep landing in
// contact_events, and /api/admin/contact-stats shows taps, views and conversion.
// No database, no network. Run: node --test tests/contact-surface-stats.test.js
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
const quiet = { warn() {}, info() {}, error() {} };
const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';

function fakeDb() {
  const events = [];
  const views = [];
  const sql = [];
  return {
    events, views, sql,
    async query(text, params = []) {
      sql.push({ text, params });
      if (/INSERT INTO contact_events/.test(text)) {
        const [channel, listingId, agentId, surface, , country, , visitor, , , , via, listerType] = params;
        if (!listingId && !agentId && !listerType) return { rows: [] };
        const row = { id: events.length + 1, channel, listing_id: listingId, surface, country_code: country, visitor_id: visitor, via, lister_type: listerType || 'agent', lister_id: listerType === 'makaug' ? 'makaug' : 'agent-x' };
        events.push(row);
        return { rows: [row] };
      }
      if (/INSERT INTO contact_impressions/.test(text)) {
        const [surface, listingId, language, country, device, visitor] = params;
        const row = { id: views.length + 1, surface, listing_id: listingId, language, country_code: country, device_type: device, visitor_id: visitor };
        views.push(row);
        return { rows: [row] };
      }
      if (/FROM contact_impressions/.test(text)) {
        return { rows: [{ surface: 'no_results_rescue', impressions: 40, unique_visitors: 20 }, { surface: 'sticky_bar', impressions: 100, unique_visitors: 50 }] };
      }
      if (/AS surface/.test(text)) {
        return { rows: [{ surface: 'listing_detail', contacts: 9, unique_visitors: 7, whatsapp: 8, calls: 1 }, { surface: 'sticky_bar', contacts: 6, unique_visitors: 5, whatsapp: 4, calls: 2 }, { surface: 'no_results_rescue', contacts: 3, unique_visitors: 2, whatsapp: 3, calls: 0 }] };
      }
      if (/listers_reached/.test(text)) return { rows: [{ contacts: 18, unique_visitors: 14, listers_reached: 3 }] };
      return { rows: [] };
    }
  };
}

async function start(db = fakeDb()) {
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

const form = (fields) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'cf-ipcountry': 'UG', 'user-agent': PHONE_UA }, body: new URLSearchParams(fields) });

test('a view of a tracked surface is one contact_impressions row; other surfaces and bots are ignored', async () => {
  const s = await start();
  try {
    assert.equal((await fetch(`${s.base}/go/impression`, form({ s: 'sticky_bar', l: LISTING, v: 'v1', lang: 'ar' }))).status, 204);
    assert.equal((await fetch(`${s.base}/go/impression`, form({ s: 'no_results_rescue', v: 'v2' }))).status, 204);
    assert.equal((await fetch(`${s.base}/go/impression`, form({ s: 'listing_detail', v: 'v3' }))).status, 204);
    await fetch(`${s.base}/go/impression`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'user-agent': 'Googlebot/2.1' }, body: 's=sticky_bar' });
    await s.settle();
    assert.deepEqual(s.db.views.map((v) => [v.surface, v.listing_id, v.country_code, v.device_type]), [
      ['sticky_bar', LISTING, 'UG', 'mobile'],
      ['no_results_rescue', null, 'UG', 'mobile']
    ]);
    assert.equal(s.db.views[0].language, 'ar');
  } finally { await s.close(); }
});

test('a rescue WhatsApp tap with no listing is logged as a contact to makaug; other listing-less taps are not', async () => {
  const s = await start();
  try {
    const text = 'Hi makaug, please send me matches: rent in Bugolobi';
    const q = new URLSearchParams({ c: 'whatsapp', s: 'no_results_rescue', to: '256700000394', text, v: 'v9' });
    const res = await fetch(`${s.base}/go/contact?${q}`, { redirect: 'manual', headers: { 'cf-ipcountry': 'GB' } });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), `https://wa.me/256700000394?text=${encodeURIComponent(text)}`);
    // A page can't make up a lister type for itself.
    await fetch(`${s.base}/go/contact?${new URLSearchParams({ c: 'whatsapp', s: 'listing_detail', listerType: 'makaug', to: '256700000394' })}`, { redirect: 'manual' });
    await s.settle();
    assert.equal(s.db.events.length, 1);
    assert.deepEqual([s.db.events[0].surface, s.db.events[0].lister_type, s.db.events[0].lister_id, s.db.events[0].country_code], ['no_results_rescue', 'makaug', 'makaug', 'GB']);
    assert.ok(!JSON.stringify(s.db.sql.map((x) => x.params)).includes('Bugolobi'), 'the message is never stored');
  } finally { await s.close(); }
});

test('contact-stats by surface: taps, visitors, views and conversion where views are counted', async () => {
  const s = await start();
  try {
    const res = await fetch(`${s.base}/api/admin/contact-stats?days=7`, { headers: { 'x-admin': 'yes' } });
    assert.equal(res.status, 200);
    const body = await res.json();
    const by = Object.fromEntries(body.by_surface.map((r) => [r.surface, r]));
    assert.deepEqual([by.sticky_bar.contacts, by.sticky_bar.impressions, by.sticky_bar.conversion], [6, 100, 0.1]);
    assert.deepEqual([by.no_results_rescue.contacts, by.no_results_rescue.whatsapp, by.no_results_rescue.conversion], [3, 3, 0.1]);
    assert.equal(by.listing_detail.impressions, null);
    assert.equal(by.listing_detail.conversion, null);
    assert.equal(body.surfaces.length, 3, 'the old surfaces list is still there');
    const q = s.db.sql.map((x) => x.text).filter((t) => /contact_impressions/.test(t)).join('\n');
    assert.match(q, /NOT is_internal/);
  } finally { await s.close(); }
});

test('stats still work before migration 288 has run', async () => {
  const db = fakeDb();
  const real = db.query.bind(db);
  db.query = async (text, params) => { if (/FROM contact_impressions/.test(text)) throw new Error('relation "contact_impressions" does not exist'); return real(text, params); };
  const data = await service.contactStats(db, { days: 30 });
  const by = Object.fromEntries(data.by_surface.map((r) => [r.surface, r]));
  assert.equal(by.sticky_bar.impressions, 0);
  assert.equal(by.sticky_bar.conversion, null);
});

test('migration 288 is additive with a rollback, and the page has the view beacon', () => {
  const sql = fs.readFileSync(path.join(root, 'db/migrations/288_contact_impressions.sql'), 'utf8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS contact_impressions/);
  const body = sql.replace(/^--.*$/gm, '');
  assert.ok(!/\b(DROP|DELETE|UPDATE|TRUNCATE|ALTER)\b/i.test(body));
  assert.ok(!/phone|message|email/i.test(body), 'no visitor phone, message or email column');
  assert.match(fs.readFileSync(path.join(root, 'scripts/rollback-288-contact-impressions.sql'), 'utf8'), /DROP TABLE IF EXISTS contact_impressions/);
  const app = fs.readFileSync(path.join(root, 'assets/makaug-app.js'), 'utf8');
  assert.match(app, /function logContactImpression\(surface, listingId = ""\)/);
  assert.match(app, /`\$\{API_BASE\}\/go\/impression`/);
  assert.deepEqual(service.IMPRESSION_SURFACES, ['no_results_rescue', 'sticky_bar']);
});
