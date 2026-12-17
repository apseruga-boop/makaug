'use strict';

// 17 Dec 2026: homepage Featured Properties must rotate every Kampala day,
// show different agents, and include newly added approved agents/listings.
const assert = require('node:assert/strict');
const test = require('node:test');

const {
  approvedSignedUpAgentListingSql,
  publicFeaturedOrderSql,
  sortPublicFeaturedListings
} = require('../utils/featuredAgentSelection');
const { selectFeaturedCandidates } = require('../services/featuredRotationService');

function uuid(n) {
  const hex = n.toString(16).padStart(12, '0');
  return `00000000-0000-4000-8000-${hex}`;
}

// Prod-like pool: one big older agent ("katamba") with many old listings that
// were featured before, plus other approved agents, including agents and
// listings added in the last few days.
function pool() {
  const rows = [];
  let n = 1;
  for (let i = 0; i < 12; i += 1) {
    rows.push({
      id: uuid(n++),
      agent_id: 'agent-katamba',
      created_at: '2026-11-1' + (i % 7) + 'T10:00:00Z',
      featured_at: '2026-12-17 04:28:15+00',
      extra_fields: { featured_at: '2026-12-17 04:28:15+00' }
    });
  }
  const others = [
    ['agent-francis', 8, '2026-12-12T10:00:00Z'],
    ['agent-kimuli', 8, '2026-12-17T01:00:00Z'],
    ['agent-blue-wave', 6, '2026-12-16T10:00:00Z'],
    ['agent-new-dec16', 4, '2026-12-16T12:00:00Z'],
    ['agent-kazi', 5, '2026-12-15T10:00:00Z'],
    ['agent-segawa', 5, '2026-12-15T08:00:00Z']
  ];
  for (const [agent, count, created] of others) {
    for (let i = 0; i < count; i += 1) {
      rows.push({ id: uuid(n++), agent_id: agent, created_at: created, extra_fields: {} });
    }
  }
  return rows;
}

const DAYS = ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'];

function addDays(key, d) {
  return new Date(Date.parse(`${key}T00:00:00Z`) + d * 86400000).toISOString().slice(0, 10);
}
const day = (i) => addDays('2026-12-17', i);

test('approved agents qualify for Featured whether or not they have a login', () => {
  const sql = approvedSignedUpAgentListingSql('p');
  assert.doesNotMatch(sql, /user_id/);
  assert.match(sql, /lower\(featured_agent\.status\) IN \('approved', 'verified'\)/);
  assert.match(sql, /featured_agent\.removed_at IS NULL/);
  assert.match(sql, /found_online_property_source_v1/);
});

test('the featured order no longer ranks by when a listing was last featured, and round-robins agents', () => {
  const sql = publicFeaturedOrderSql('p', '2026-12-17');
  assert.doesNotMatch(sql, /\) ASC, p\.extra_fields->>'featured_at' DESC/);
  assert.match(sql, /ROW_NUMBER\(\) OVER \(PARTITION BY COALESCE\(p\.agent_id::text/);
  assert.match(sql, /md5\('2026-12-17' \|\| COALESCE\(p\.agent_id::text/);
});

test('(a) different days pick different agents and listings, and one day is stable', () => {
  const rows = pool();
  const tops = DAYS.map((d) => sortPublicFeaturedListings(rows, d).slice(0, 3).map((r) => r.id).join(','));
  DAYS.forEach((d, i) => {
    const again = sortPublicFeaturedListings([...rows].reverse(), d).slice(0, 3).map((r) => r.id).join(',');
    assert.equal(again, tops[i], `same day ${d} gives the same three cards`);
  });
  assert.ok(new Set(tops).size >= 5, `top three changes across days: ${new Set(tops).size} distinct sets in 7 days`);
  for (let i = 1; i < tops.length; i += 1) {
    assert.notEqual(tops[i], tops[i - 1], `day ${DAYS[i]} differs from the day before`);
  }
  const agentSets = new Set(DAYS.map((d) => sortPublicFeaturedListings(rows, d).slice(0, 3).map((r) => r.agent_id).sort().join(',')));
  assert.ok(agentSets.size >= 4, 'the agents on the homepage change across the week');
});

test('(b) the three homepage cards are three different agents, not one agent filling every slot', () => {
  const rows = pool();
  for (let i = 0; i < 30; i += 1) {
    const top = sortPublicFeaturedListings(rows, day(i)).slice(0, 3);
    assert.equal(new Set(top.map((r) => r.agent_id)).size, 3, `three agents on ${day(i)}`);
  }
  // Previously featured listings (featured_at set today) no longer jump the queue.
  const katambaDays = DAYS.filter((d) => sortPublicFeaturedListings(rows, d).slice(0, 3).every((r) => r.agent_id === 'agent-katamba'));
  assert.equal(katambaDays.length, 0);
});

test('(b) with only one eligible agent, that agent may still fill the slots', () => {
  const rows = pool().filter((r) => r.agent_id === 'agent-katamba');
  const top = sortPublicFeaturedListings(rows, '2026-12-17').slice(0, 3);
  assert.equal(top.length, 3);
});

test('(c) newly added agents and latest properties are in the rotation and reach the homepage', () => {
  const rows = pool();
  const seenAgents = new Set();
  const seenListings = new Set();
  for (let i = 0; i < 30; i += 1) {
    sortPublicFeaturedListings(rows, day(i)).slice(0, 3).forEach((r) => {
      seenAgents.add(r.agent_id);
      seenListings.add(r.id);
    });
  }
  for (const agent of ['agent-blue-wave', 'agent-new-dec16', 'agent-kimuli', 'agent-francis', 'agent-kazi', 'agent-segawa', 'agent-katamba']) {
    assert.ok(seenAgents.has(agent), `${agent} is featured on the homepage within 30 days`);
  }
  const newest = rows.filter((r) => r.agent_id === 'agent-kimuli').map((r) => r.id);
  assert.ok(newest.some((id) => seenListings.has(id)), 'a listing added today gets featured');
  // A brand-new listing from an agent whose other listings are old is that agent's pick.
  const withFresh = [...rows, { id: uuid(999), agent_id: 'agent-francis', created_at: '2026-12-17T03:00:00Z', extra_fields: {} }];
  let freshShown = 0;
  for (let i = 0; i < 30; i += 1) {
    const ordered = sortPublicFeaturedListings(withFresh, day(i));
    const francis = ordered.filter((r) => r.agent_id === 'agent-francis');
    if (francis[0].id === uuid(999)) freshShown += 1;
  }
  assert.ok(freshShown >= 1, 'the newly added listing can represent its agent');
  const old = { id: uuid(998), agent_id: 'agent-old', created_at: '2026-09-01T00:00:00Z', extra_fields: {} };
  const fresh = { id: uuid(997), agent_id: 'agent-old', created_at: '2026-12-16T00:00:00Z', extra_fields: {} };
  for (let i = 0; i < 30; i += 1) {
    const mine = sortPublicFeaturedListings([...rows, old, fresh], day(i)).filter((r) => r.agent_id === 'agent-old');
    assert.equal(mine[0].id, fresh.id, 'a listing older than 30 days never goes ahead of the agents recent listing');
  }
});

test('staff pins still come first, newest pin first', () => {
  const rows = pool();
  const pin = { id: uuid(500), agent_id: 'agent-pinned', created_at: '2026-10-01T00:00:00Z', extra_fields: { featured: true, featured_pinned: true, featured_at: '2026-12-16T10:00:00Z' } };
  const ordered = sortPublicFeaturedListings([...rows, pin], '2026-12-17');
  assert.equal(ordered[0].id, pin.id);
});

test('the overnight rotation spreads its picks across agents when it can', () => {
  const base = { district: 'Kampala', area: 'Ntinda', property_type: 'house', description: 'Nice house' };
  const rows = [];
  let n = 600;
  for (const category of ['sale', 'rent', 'land', 'commercial', 'student']) {
    for (let i = 0; i < 3; i += 1) {
      rows.push({ ...base, id: uuid(n++), agent_id: 'agent-katamba', listing_type: category, title: `${category} listing ${i}`, price_period: ['rent', 'student'].includes(category) ? 'month' : 'once', price: ['rent', 'student'].includes(category) ? 800000 : 150000000 });
    }
    rows.push({ ...base, id: uuid(n++), agent_id: `agent-other-${category}`, listing_type: category, title: `${category} other agent`, price_period: ['rent', 'student'].includes(category) ? 'month' : 'once', price: ['rent', 'student'].includes(category) ? 800000 : 150000000 });
  }
  for (const d of DAYS) {
    const { selectedRows } = selectFeaturedCandidates(rows, 2, d);
    const agents = selectedRows.map((r) => r.agent_id);
    for (const category of ['sale', 'rent', 'land', 'commercial', 'student']) {
      const inCategory = selectedRows.filter((r) => r.listing_type === category).map((r) => r.agent_id);
      assert.equal(new Set(inCategory).size, inCategory.length, `${category} shows two agents on ${d}`);
    }
  }
});
