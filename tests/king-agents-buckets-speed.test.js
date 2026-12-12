'use strict';

// King → Agents & owners (12 Dec 2026): every count chip is a bucket, the counts come from
// one cached read, and search reaches business name, any phone format and listing titles / MK refs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
const kingDesk = fs.readFileSync(path.join(__dirname, '..', 'assets', 'king-desk.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const { registerAgentManagerRoutes } = require('../routes/adminAgentManager');

function harness(rowsFor = () => []) {
  const handlers = {};
  const router = { get: (p, ...h) => { handlers['GET ' + p] = h[h.length - 1]; }, post: (p, ...h) => { handlers['POST ' + p] = h[h.length - 1]; }, patch() {}, put() {}, delete() {}, use() {} };
  const calls = [];
  const db = { query: async (sql, params = []) => { calls.push({ sql: String(sql), params }); return { rows: rowsFor(String(sql), params) }; } };
  registerAgentManagerRoutes(router, { db, writeAudit: async () => {}, adminActorId: () => null, cleanText: (v) => String(v || '').trim(), isValidEmail: () => true, normalizePhone: (v) => v, actorLabel: () => '', onListingsChanged: () => {}, loadRequestUser: async () => null });
  const list = async (query) => {
    let body = null;
    await handlers['GET /agent-manager/agents']({ query }, { json: (b) => { body = b; }, status() { return this; } }, (e) => { throw e; });
    return body;
  };
  return { list, calls, handlers };
}

const everyone = [
  { id: '00000000-0000-4000-8000-000000000001', status: 'approved', removed_at: null, has_nin: false, has_id_document: true, total_listings: 3, live_listings: 2, paid_month: true, recent: false, found_online: false },
  { id: '00000000-0000-4000-8000-000000000002', status: 'pending', removed_at: null, has_nin: true, has_id_document: false, total_listings: 1, live_listings: 0, paid_month: false, recent: true, found_online: true, user_id: null },
  { id: '00000000-0000-4000-8000-000000000003', status: 'approved', removed_at: '2026-12-01', has_nin: true, has_id_document: true, total_listings: 0, live_listings: 0 }
];
const isSummary = (sql) => /BOOL_OR\(paid_at >=/.test(sql);

test('chip counts cover every bucket and come from one cached read', async () => {
  const h = harness((sql) => (isSummary(sql) ? everyone : []));
  const first = await h.list({ show: 'active' });
  assert.equal(first.counts.active, 2);
  assert.equal(first.counts.removed, 1);
  assert.equal(first.counts.missing_id, 1, 'No NIN number');
  assert.equal(first.counts.approved_missing_id, 1);
  assert.equal(first.counts.id_document_missing, 1, 'No ID photo');
  assert.equal(first.counts.posting_not_approved, 1);
  assert.equal(first.counts.no_live, 1);
  assert.equal(first.counts.recent, 1);
  assert.equal(first.counts.found_online, 1);
  assert.equal(first.counts.paid_month, 1);
  const summaries = () => h.calls.filter((c) => isSummary(c.sql)).length;
  assert.equal(summaries(), 1);
  await h.list({ show: 'active', search: 'abc' });
  assert.equal(summaries(), 1, 'second load reuses the cached counts');
  await h.list({ show: 'active', fresh: '1' });
  assert.equal(summaries(), 2, 'Refresh asks for fresh counts');
});

test('each bucket filters the list on the server', async () => {
  const h = harness();
  const sqlFor = async (only) => { h.calls.length = 0; await h.list({ show: 'active', only }); return h.calls.find((c) => /LIMIT 500/.test(c.sql)); };
  assert.match((await sqlFor('no_nin')).sql, /COALESCE\(btrim\(a\.nin\), ''\) = ''/);
  assert.match((await sqlFor('no_live')).sql, /NOT EXISTS \(SELECT 1 FROM properties px WHERE px\.agent_id = a\.id AND px\.status = 'approved'\)/);
  assert.match((await sqlFor('posting_not_approved')).sql, /a\.status <> 'approved' AND EXISTS/);
  assert.match((await sqlFor('recent')).sql, /INTERVAL '7 days'/);
  assert.match((await sqlFor('paid_month')).sql, /date_trunc\('month'/);
  assert.match((await sqlFor('due_date_set')).sql, /a\.paid_until IS NOT NULL/);
  const removed = await sqlFor('removed');
  assert.match(removed.sql, /a\.removed_at IS NOT NULL/, 'Removed chip shows removed agents');
  const owes = await sqlFor('owes');
  assert.match(owes.sql, /a\.id = ANY\(\$\d+::uuid\[\]\)/);
});

test('search matches business, any phone format, agent number and listing title or MK ref', async () => {
  const h = harness();
  for (const q of ['0772 123 456', '+256 772123456', '256772123456']) {
    h.calls.length = 0;
    await h.list({ show: 'active', search: q });
    const main = h.calls.find((c) => /LIMIT 500/.test(c.sql));
    assert.ok(main.params.includes('%772123456%'), q + ' reduces to the last 9 digits');
  }
  h.calls.length = 0;
  await h.list({ show: 'active', search: 'MK-1234' });
  const main = h.calls.find((c) => /LIMIT 500/.test(c.sql));
  assert.match(main.sql, /ps\.title ILIKE/);
  assert.match(main.sql, /ps\.inquiry_reference/);
  assert.match(main.sql, /company_name/);
  assert.match(main.sql, /makaug_agent_number/);
});

test('every chip is a clickable bucket, grouped Status / ID / Money, kept in the URL', () => {
  for (const key of ['current', 'pending', 'posting_not_approved', 'recent', 'no_live', 'found_online', 'removed', 'id_needed', 'no_nin', 'id_doc_missing', 'owes', 'overdue', 'due_soon', 'paid_month', 'due_date_set']) {
    assert.ok(app.includes('key: "' + key + '"'), key);
  }
  assert.ok(app.includes('label: "No NIN number"') && app.includes('label: "No ID photo"'));
  assert.ok(app.includes('data-agent-bucket-group'));
  assert.ok(app.includes('agents_bucket'));
  assert.ok(app.includes('oninput="adminAgentManagerSearchInput(this)"'), 'search as you type');
  assert.ok(/only !== s\.only \? only : ""/.test(app), 'clicking again clears');
});

test('King desk opens without queueing behind other reads', () => {
  assert.ok(app.includes('accounts: normalized === "accounts"'), 'Agents tab no longer pulls the old accounts rows');
  assert.ok(app.includes('adminDeskPriorityWait(activeTab).then(() => apiRequest("/api/admin/summary"'));
  assert.ok(kingDesk.includes('loadBadges();'), 'badges read follows the Overview');
  assert.ok(html.includes('data-kd-overview-loading'), 'Overview shows a loading frame at once');
});

test('a failed Overview read says the data may be incomplete instead of a fake 0', async () => {
  const db = require('../config/database');
  const orig = db.query;
  db.query = async () => { throw new Error('timeout exceeded when trying to connect (staff share)'); };
  try {
    const king = require('../services/kingDesk');
    const o = await king.buildOverview({ now: new Date('2026-12-12T09:00:00Z') });
    assert.equal(o.partial, true);
    assert.ok(o.failed_reads >= 5);
  } finally { db.query = orig; }
  assert.ok(kingDesk.includes('data-kd-partial'), 'the page shows the note');
});

test('row chips use the same words as the buckets', () => {
  assert.ok(app.includes('adminAgentManagerChip("No NIN number"'));
  assert.ok(app.includes('adminAgentManagerChip("No ID photo"'));
});
