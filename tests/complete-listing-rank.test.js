'use strict';

// Lead boost change 4 (Arthur, 9 Dec 2026): a gentle lift for complete,
// contactable listings in the default order only. See utils/completeListingRank.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const rank = require('../utils/completeListingRank');

const DAY = 86400000;
// The SQL order, in JS: created_at + score x 7 days, newest first.
function order(rows) {
  return [...rows].sort((a, b) => (b.created + b.score * rank.COMPLETE_POINT_DAYS * DAY) - (a.created + a.score * rank.COMPLETE_POINT_DAYS * DAY));
}

test('the score: 2 for an approved agent, 1 each for a real photo, a price (or POA) and a map pin', () => {
  const full = { agent_id: 'a', price: 1500000, latitude: 0.3, longitude: 32.6 };
  assert.equal(rank.completeListingScore(full, { approvedAgent: true, realPhoto: true }), 5);
  assert.equal(rank.completeListingScore(full, { approvedAgent: true, realPhoto: true, foundOnline: true }), 3, 'found online never gets the agent points');
  assert.equal(rank.completeListingScore({ agent_id: 'a', price: 0, price_on_application: true }, { approvedAgent: false }), 1);
  assert.equal(rank.completeListingScore({ latitude: 0.3, longitude: 32.6, extra_fields: { location_precision: 'district' } }), 0, 'a district-centre pin is not a map pin');
});

test('the order is gentle: complete listings rise a little, nothing is dropped, found-online still shows', () => {
  const now = Date.UTC(2026, 11, 12);
  const rows = [
    { id: 'new-found-online', created: now, score: 2 },
    { id: 'agent-3-days-old', created: now - 3 * DAY, score: 5 },
    { id: 'agent-60-days-old', created: now - 60 * DAY, score: 5 },
    { id: 'owner-1-day-old', created: now - DAY, score: 3 }
  ];
  const ids = order(rows).map((r) => r.id);
  assert.deepEqual(ids, ['agent-3-days-old', 'owner-1-day-old', 'new-found-online', 'agent-60-days-old']);
  assert.equal(ids.length, rows.length);
});

test('the SQL: approved agents only, real hosted photos, price or POA, a real pin; one clear order', () => {
  const score = rank.completeListingScoreSql('p');
  assert.match(score, /cla\.status = 'approved'/);
  assert.match(score, /FROM property_images rhp/);
  assert.match(score, /price_on_application/);
  assert.match(score, /location_precision', ''\) <> 'district'/);
  assert.match(rank.completeListingOrderSql('p'), /^\(p\.created_at \+ \([\s\S]+ \* INTERVAL '7 days'\)\) DESC NULLS LAST, p\.created_at DESC, p\.id DESC$/);
});

test('only the default sort changes; Newest, price and agent-first, featured and homepage are as before', () => {
  const src = fs.readFileSync(path.join(__dirname, '../routes/properties.js'), 'utf8');
  assert.match(src, /recommended: completeListingOrderSql\('p'\)/);
  assert.match(src, /const defaultSort = featuredFilterRequested && featuredOnly \? 'featured' : 'recommended';/);
  assert.match(src, /newest: 'p\.created_at DESC, p\.id DESC'/);
  assert.match(src, /featured: publicFeaturedOrderSql\('p', featuredAgentDate\)/);
  assert.match(src, /agent_first: agentFirstOrderSql\('p'\)/);
  assert.match(src, /newestSql: sortBy === 'recommended' \? sortMap\.recommended : sortMap\.newest/);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../services/publicSeoRenderService.js'), 'utf8'), /completeListingRank/, 'server-rendered pages are not changed');
});
