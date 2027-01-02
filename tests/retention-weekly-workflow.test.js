'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../config/database');
const rw = require('../services/callingRetentionWeekly');
const i18n = require('../services/callingRetentionI18n');
const sharedTools = require('../utils/staffSharedKingTools');

const ROOT = path.join(__dirname, '..');
const UUID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/**
 * Stateful in-memory DB stub bound to config/database.query matching the exact
 * SQL queries in services/callingRetentionWeekly.js.
 */
function installMockDb(seed = {}) {
  const origQuery = db.query;
  const settings = Object.assign(
    { id: 1, frequency: 'weekly', week_start_dow: 1, max_listings_per_call: 30, lock_ttl_minutes: 15, updated_by: null, updated_at: new Date().toISOString() },
    seed.settings || {}
  );
  const agents = (seed.agents || []).map((a, idx) => Object.assign({
    id: UUID(100 + idx), full_name: 'Synthetic Agent ' + (idx + 1), company_name: '',
    makaug_agent_number: 'MK-' + (1000 + idx),
    phone: '0700000' + String(100 + idx), whatsapp: '0700000' + String(100 + idx),
    email: 'agent' + idx + '@example.com', profile_photo_url: 'https://example.com/a.jpg',
    bio: 'Experienced Kampala property agent.', identity_document_url: 'https://private.example.com/id.jpg',
    nin: 'CM99999999XXXX', status: 'approved', removed_at: null, created_at: '2026-06-01T00:00:00Z'
  }, a));
  const properties = (seed.properties || []).map((p, idx) => Object.assign({
    id: UUID(1000 + idx), agent_id: agents[0] ? agents[0].id : UUID(100),
    inquiry_reference: 'MK-' + (2000 + idx), title: '3BR House Kololo #' + (idx + 1),
    property_type: 'house', listing_type: 'sale', price: 450000000, price_currency: 'UGX',
    price_period: null, bedrooms: 3, district: 'Kampala', area: 'Kololo',
    status: 'approved', moderation_reason: null, moderation_stage: null,
    created_at: '2026-07-01T00:00:00Z', updated_at: '2026-07-01T00:00:00Z',
    last_confirmed_at: null, sold_at: null, extra_fields: {},
    images: ['https://example.com/p1.jpg', 'https://example.com/p2.jpg']
  }, p));
  const weekAgents = [];
  const attempts = [];
  const checks = [];
  const removals = [];
  const modEvents = [];
  let seq = 10000;
  let simNow = new Date().toISOString();
  const nextUuid = () => UUID(++seq);

  db.query = async (sql, params = []) => {
    const s = String(sql).replace(/\s+/g, ' ').trim();

    if (/FROM retention_settings WHERE id = 1/i.test(s)) {
      return { rows: [Object.assign({}, settings)], rowCount: 1 };
    }
    if (/^INSERT INTO retention_settings/i.test(s)) {
      settings.frequency = params[0];
      settings.max_listings_per_call = params[1];
      settings.lock_ttl_minutes = params[2];
      settings.updated_by = params[3];
      settings.updated_at = new Date().toISOString();
      return { rows: [Object.assign({}, settings)], rowCount: 1 };
    }
    if (/SELECT id, full_name, COALESCE.*FROM agents WHERE status = 'approved'/i.test(s)) {
      const rows = agents.filter((a) => a.status === 'approved' && !a.removed_at)
        .map((a) => ({ id: a.id, full_name: a.full_name, phone: a.phone || a.whatsapp }));
      return { rows, rowCount: rows.length };
    }
    if (/^INSERT INTO retention_week_agents/i.test(s)) {
      const [weekStart, ids] = params;
      let added = 0;
      for (const id of ids || []) {
        if (!weekAgents.find((w) => w.week_start === weekStart && w.agent_id === id)) {
          weekAgents.push({
            id: nextUuid(), week_start: weekStart, agent_id: id,
            state: 'not_called', attempts: 0, last_attempt_at: null, last_outcome: null,
            last_caller_key: null, done_at: null, done_by: null, flagged_for_king: false, flag_reason: null,
            locked_by: null, locked_session_id: null, locked_at: null,
            created_at: new Date().toISOString(), updated_at: new Date().toISOString()
          });
          added++;
        }
      }
      return { rows: [], rowCount: added };
    }
    // Release expired locks
    if (/^UPDATE retention_week_agents SET locked_by = NULL, locked_session_id = NULL, locked_at = NULL.*make_interval/i.test(s)) {
      const [weekStart, nowIso, ttlMin] = params;
      const nowMs = new Date(nowIso).getTime();
      const ttlMs = Number(ttlMin || 15) * 60000;
      let n = 0;
      for (const w of weekAgents) {
        if (w.week_start === weekStart && w.locked_by && w.locked_at && (nowMs - new Date(w.locked_at).getTime()) > ttlMs) {
          w.locked_by = null; w.locked_session_id = null; w.locked_at = null; n++;
        }
      }
      return { rows: [], rowCount: n };
    }
    // Release other locks held by caller
    if (/^UPDATE retention_week_agents SET locked_by = NULL, locked_session_id = NULL, locked_at = NULL.*agent_id <>/i.test(s)) {
      const [weekStart, agentId, pk] = params;
      for (const w of weekAgents) {
        if (w.week_start === weekStart && w.agent_id !== agentId && w.locked_by === pk) {
          w.locked_by = null; w.locked_session_id = null; w.locked_at = null;
        }
      }
      return { rows: [], rowCount: 1 };
    }
    // Release specific lock
    if (/^UPDATE retention_week_agents SET locked_by = NULL, locked_session_id = NULL, locked_at = NULL/i.test(s)) {
      const [weekStart, agentId, pk] = params;
      const w = weekAgents.find((x) => x.week_start === weekStart && x.agent_id === agentId);
      if (w && (!pk || w.locked_by === pk)) { w.locked_by = null; w.locked_session_id = null; w.locked_at = null; }
      return { rows: [], rowCount: 1 };
    }
    // Acquire atomic lock
    if (/^UPDATE retention_week_agents SET locked_by = \$3, locked_session_id = \$4/i.test(s)) {
      const [weekStart, agentId, pk, sessionId, nowIso, ttlMin] = params;
      simNow = new Date(nowIso).toISOString();
      const w = weekAgents.find((x) => x.week_start === weekStart && x.agent_id === agentId);
      if (!w) return { rows: [], rowCount: 0 };
      const nowMs = new Date(nowIso).getTime();
      const ttlMs = Number(ttlMin || 15) * 60000;
      const expired = !w.locked_at || (nowMs - new Date(w.locked_at).getTime()) > ttlMs;
      if (!w.locked_by || w.locked_by === pk || expired) {
        w.locked_by = pk; w.locked_session_id = sessionId; w.locked_at = nowIso;
        return { rows: [Object.assign({}, w)], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
    if (/^SELECT locked_by, locked_at FROM retention_week_agents WHERE week_start/i.test(s)) {
      const w = weekAgents.find((x) => x.week_start === params[0] && x.agent_id === params[1]);
      return { rows: w ? [{ locked_by: w.locked_by, locked_at: w.locked_at }] : [], rowCount: w ? 1 : 0 };
    }
    if (/FROM retention_week_agents r JOIN agents a ON a\.id = r\.agent_id/i.test(s)) {
      const [weekStart] = params;
      const rows = weekAgents.filter((w) => w.week_start === weekStart).map((w) => {
        const a = agents.find((x) => x.id === w.agent_id);
        if (!a || a.status !== 'approved' || a.removed_at) return null;
        const myProps = properties.filter((p) => p.agent_id === a.id);
        const live = myProps.filter((p) => p.status === 'approved');
        const pending = myProps.filter((p) => p.status === 'pending');
        const rejected = myProps.filter((p) => p.status === 'rejected');
        const lastCall = attempts.filter((c) => c.agent_id === a.id).map((c) => c.wrapped_at || c.shown_at).sort().pop() || null;
        return {
          agent_id: a.id, state: w.state, attempts: w.attempts, last_attempt_at: w.last_attempt_at,
          last_outcome: w.last_outcome, last_caller_key: w.last_caller_key, done_at: w.done_at, done_by: w.done_by,
          flagged_for_king: w.flagged_for_king, flag_reason: w.flag_reason,
          locked_by: w.locked_by, locked_at: w.locked_at,
          full_name: a.full_name, company_name: a.company_name, makaug_agent_number: a.makaug_agent_number,
          phone: a.phone, whatsapp: a.whatsapp, profile_photo_url: a.profile_photo_url,
          has_id: !!(a.identity_document_url || a.nin),
          has_bio: !!(a.bio && a.bio.trim().length >= 10),
          has_photo: !!a.profile_photo_url,
          live_count: live.length, pending_count: pending.length, rejected_count: rejected.length,
          live_no_photos: live.filter((p) => !p.images || !p.images.length).length,
          last_ever_call_at: lastCall
        };
      }).filter(Boolean);
      return { rows, rowCount: rows.length };
    }
    if (/SELECT id::text AS id, full_name, company_name, makaug_agent_number/i.test(s)) {
      const a = agents.find((x) => x.id === params[0] && x.status === 'approved' && !x.removed_at);
      if (!a) return { rows: [], rowCount: 0 };
      return {
        rows: [{
          id: a.id, full_name: a.full_name, company_name: a.company_name, makaug_agent_number: a.makaug_agent_number,
          phone: a.phone, whatsapp: a.whatsapp, email: a.email, profile_photo_url: a.profile_photo_url, bio: a.bio,
          has_id: !!(a.identity_document_url || a.nin),
          has_bio: !!(a.bio && a.bio.trim().length >= 10),
          has_photo: !!a.profile_photo_url
        }],
        rowCount: 1
      };
    }
    if (/FROM call_attempts WHERE task_key = \$1 AND agent_id = \$2::uuid AND person_key = \$3 AND status = 'shown'/i.test(s)) {
      const [taskKey, agentId, pk] = params;
      const open = attempts.find((a) => a.task_key === taskKey && a.agent_id === agentId && a.person_key === pk && a.status === 'shown');
      return { rows: open ? [Object.assign({}, open)] : [], rowCount: open ? 1 : 0 };
    }
    if (/^INSERT INTO call_attempts/i.test(s)) {
      const [sessionId, personKey, taskKey, phone, phoneKey, fullName, agentId, actorAccount, actorUserId] = params;
      const sourceKind = 'agent', sourceLabel = 'Retention call', reason = 'Weekly retention check';
      const rec = {
        id: nextUuid(), session_id: sessionId, person_key: personKey, task_key: taskKey,
        phone, phone_key: phoneKey, full_name: fullName, source_kind: sourceKind, source_label: sourceLabel,
        reason, agent_id: agentId, status: 'shown', shown_at: simNow,
        tapped_at: null, wrapped_at: null, outcome: null, note: null, spoke: false,
        actor_account: actorAccount, actor_user_id: actorUserId
      };
      attempts.push(rec);
      return { rows: [{ id: rec.id, session_id: rec.session_id, person_key: rec.person_key, agent_id: rec.agent_id, status: rec.status, shown_at: rec.shown_at, tapped_at: rec.tapped_at }], rowCount: 1 };
    }
    if (/FROM properties p JOIN links l ON l\.id = p\.id/i.test(s)) {
      const [agentId, excludeAttemptId] = params;
      const rows = properties
        .filter((p) => p.agent_id === agentId && ['approved', 'pending', 'rejected', 'hidden'].includes(p.status))
        .map((p) => {
          const prev = checks.filter((c) => c.property_id === p.id && (!excludeAttemptId || c.attempt_id !== excludeAttemptId)).map((c) => c.checked_at).sort().pop() || null;
          return {
            id: p.id, ref: p.inquiry_reference, title: p.title, area: p.area, district: p.district,
            price: p.price, price_currency: p.price_currency, price_period: p.price_period,
            status: p.status, moderation_reason: p.moderation_reason, moderation_stage: p.moderation_stage,
            updated_at: p.updated_at, created_at: p.created_at, last_confirmed_at: p.last_confirmed_at,
            thumb_url: (p.images && p.images[0]) || null,
            photo_count: (p.images && p.images.length) || 0,
            prev_checked_at: prev
          };
        })
        .sort((a, b) => {
          const ac = a.prev_checked_at || '';
          const bc = b.prev_checked_at || '';
          if (ac !== bc) return ac < bc ? -1 : 1;
          return String(a.updated_at).localeCompare(String(b.updated_at));
        });
      return { rows, rowCount: rows.length };
    }
    if (/FROM retention_listing_checks WHERE attempt_id = \$1::uuid/i.test(s)) {
      const rows = checks.filter((c) => c.attempt_id === params[0]);
      return { rows, rowCount: rows.length };
    }
    if (/FROM retention_listing_removals WHERE attempt_id = \$1::uuid/i.test(s)) {
      const rows = removals.filter((r) => r.attempt_id === params[0] && !r.restored_at);
      return { rows, rowCount: rows.length };
    }
    if (/FROM call_attempts WHERE id = \$1::uuid/i.test(s)) {
      const rec = attempts.find((a) => a.id === params[0]);
      return { rows: rec ? [Object.assign({}, rec)] : [], rowCount: rec ? 1 : 0 };
    }
    if (/FROM properties WHERE id = \$1::uuid/i.test(s)) {
      const p = properties.find((x) => x.id === params[0]);
      return { rows: p ? [Object.assign({}, p, { ref: p.inquiry_reference })] : [], rowCount: p ? 1 : 0 };
    }
    if (/^INSERT INTO retention_listing_checks/i.test(s)) {
      const isAvailable = /'available'/.test(s);
      const weekStart = params[0], attemptId = params[1], agentId = params[2], propertyId = params[3];
      const result = isAvailable ? 'available' : params[4];
      const note = isAvailable ? null : params[5];
      const personKey = isAvailable ? params[4] : params[6];
      const now = isAvailable ? params[5] : params[7];
      let existing = checks.find((c) => c.attempt_id === attemptId && c.property_id === propertyId);
      if (existing) { existing.result = result; existing.note = note; existing.checked_at = now; }
      else { checks.push({ id: nextUuid(), week_start: weekStart, attempt_id: attemptId, agent_id: agentId, property_id: propertyId, result, note, person_key: personKey, checked_at: now }); }
      return { rows: [], rowCount: 1 };
    }
    if (/^UPDATE properties SET last_confirmed_at/i.test(s)) {
      const p = properties.find((x) => x.id === params[0]);
      if (p) p.last_confirmed_at = params[1];
      return { rows: [], rowCount: p ? 1 : 0 };
    }
    if (/^UPDATE properties SET status = 'hidden'/i.test(s)) {
      const [pid, reason, _actorUuid, _curStatus, staffName, _mr, _ms, cleanReason] = params;
      const isSold = cleanReason === 'sold';
      const p = properties.find((x) => x.id === pid);
      if (p) {
        p.status = 'hidden';
        if (isSold) p.sold_at = new Date().toISOString();
        p.extra_fields = Object.assign({}, p.extra_fields || {}, {
          unpublished_at: new Date().toISOString(),
          unpublished_by: staffName,
          unpublished_reason: reason,
          unpublished_previous_status: 'approved'
        });
      }
      return { rows: p ? [{ id: p.id }] : [], rowCount: p ? 1 : 0 };
    }
    if (/^INSERT INTO property_moderation_events/i.test(s)) {
      const actMatch = s.match(/'(staff_listing_unpublished|staff_listing_republished)'/);
      modEvents.push({ property_id: params[0], actor_id: params[1], action: actMatch ? actMatch[1] : params[2], status_from: params[2], reason: params[3] });
      return { rows: [], rowCount: 1 };
    }
    if (/^INSERT INTO retention_listing_removals/i.test(s)) {
      const [weekStart, attemptId, agentId, propertyId, reason, note, prevStatus, removedBy, removedById, removedAt] = params;
      const rec = {
        id: nextUuid(), week_start: weekStart, attempt_id: attemptId, agent_id: agentId,
        property_id: propertyId, reason, note, prev_status: prevStatus,
        removed_by: removedBy, removed_by_id: removedById, removed_at: removedAt,
        restored_at: null, restored_by: null
      };
      removals.push(rec);
      return { rows: [Object.assign({}, rec)], rowCount: 1 };
    }
    if (/FROM retention_listing_removals WHERE id = \$1::uuid/i.test(s)) {
      const rec = removals.find((r) => r.id === params[0]);
      return { rows: rec ? [Object.assign({}, rec)] : [], rowCount: rec ? 1 : 0 };
    }
    if (/^UPDATE properties SET status = \$2/i.test(s)) {
      const [pid, prevStatus] = params;
      const p = properties.find((x) => x.id === pid);
      if (p) {
        p.status = prevStatus;
        p.sold_at = null;
      }
      return { rows: [], rowCount: p ? 1 : 0 };
    }
    if (/^UPDATE retention_listing_removals SET restored_at/i.test(s)) {
      const [rid, restoredAt, restoredBy] = params;
      const rec = removals.find((r) => r.id === rid);
      if (rec) { rec.restored_at = restoredAt || new Date().toISOString(); rec.restored_by = restoredBy; }
      return { rows: [rec], rowCount: rec ? 1 : 0 };
    }
    if (/^DELETE FROM retention_listing_checks WHERE attempt_id = \$1::uuid AND property_id = \$2::uuid/i.test(s)) {
      const idx = checks.findIndex((c) => c.attempt_id === params[0] && c.property_id === params[1]);
      if (idx >= 0) checks.splice(idx, 1);
      return { rows: [], rowCount: idx >= 0 ? 1 : 0 };
    }
    if (/^UPDATE call_attempts SET status = 'done'/i.test(s)) {
      const [aid, outcome, spoke, note, wrappedAt] = params;
      const rec = attempts.find((a) => a.id === aid);
      if (rec) { rec.status = 'done'; rec.outcome = outcome; rec.spoke = spoke; rec.note = note; rec.wrapped_at = wrappedAt || new Date().toISOString(); }
      return { rows: [], rowCount: rec ? 1 : 0 };
    }
    if (/^UPDATE retention_week_agents SET state = \$3/i.test(s)) {
      const [weekStart, agentId, nextState, nowIso, outcome, callerKey, _doneAttemptId, flagged, flagReason] = params;
      const w = weekAgents.find((x) => x.week_start === weekStart && x.agent_id === agentId);
      if (w) {
        w.state = nextState;
        w.attempts += 1;
        w.last_attempt_at = nowIso || new Date().toISOString();
        w.last_outcome = outcome;
        w.last_caller_key = callerKey;
        if (nextState === 'done') { w.done_at = nowIso || new Date().toISOString(); w.done_by = callerKey; }
        w.locked_by = null; w.locked_session_id = null; w.locked_at = null;
        if (flagged) { w.flagged_for_king = true; w.flag_reason = flagReason; }
      }
      return { rows: [w], rowCount: w ? 1 : 0 };
    }
    if (/FROM property_images WHERE property_id = \$1::uuid/i.test(s)) {
      const p = properties.find((x) => x.id === params[0]);
      const urls = (p && p.images) || [];
      return { rows: urls.map((u, i) => ({ id: UUID(8000 + i), url: u, is_primary: i === 0, sort_order: i, room_label: null })), rowCount: urls.length };
    }
    // Report queries
    if (/FROM call_attempts c/i.test(s)) {
      const rows = attempts.filter((a) => a.task_key === 'retention_weekly' && a.status === 'done').map((a) => {
        const ag = agents.find((x) => x.id === a.agent_id);
        return Object.assign({}, a, { agent_name: ag ? ag.full_name : '' });
      });
      return { rows, rowCount: rows.length };
    }
    if (/FROM retention_listing_checks/i.test(s)) {
      const [weekStart] = params;
      const rows = checks.filter((x) => x.week_start === weekStart);
      return { rows, rowCount: rows.length };
    }
    if (/FROM retention_listing_removals r/i.test(s)) {
      const [weekStart] = params;
      const rows = removals.filter((r) => r.week_start === weekStart).map((r) => {
        const ag = agents.find((x) => x.id === r.agent_id);
        const pr = properties.find((x) => x.id === r.property_id);
        return Object.assign({}, r, { agent_name: ag ? ag.full_name : '', property_title: pr ? pr.title : '', property_ref: pr ? pr.inquiry_reference : '' });
      });
      return { rows, rowCount: rows.length };
    }
    if (/FROM properties/i.test(s) && /created_at/i.test(s)) {
      return { rows: [], rowCount: 0 };
    }
    throw new Error('Unhandled mock SQL: ' + s);
  };

  return {
    state: { settings, agents, properties, weekAgents, attempts, checks, removals, modEvents },
    restore: () => { db.query = origQuery; }
  };
}

test('migration 324 is strictly additive and creates all 4 retention tables', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'db/migrations/324_retention_weekly_workflow.sql'), 'utf8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS retention_settings/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS retention_week_agents/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS retention_listing_checks/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS retention_listing_removals/i);
  assert.doesNotMatch(sql, /\bDROP\s+TABLE\b/i);
  assert.doesNotMatch(sql, /\bTRUNCATE\b/i);
});

test('Kampala Monday-Sunday weekly reset rolls over cleanly at Monday 00:00 EAT', () => {
  const sunLate = new Date('2027-01-03T20:59:00Z');
  assert.equal(rw.weekRange('', sunLate).week_start, '2026-12-28');
  assert.equal(rw.weekRange('', sunLate).week_end, '2027-01-03');
  const monStart = new Date('2027-01-03T21:00:00Z');
  assert.equal(rw.weekRange('', monStart).week_start, '2027-01-04');
  assert.equal(rw.weekRange('', monStart).week_end, '2027-01-10');
});

test('big-agent 30-listing batching rotates oldest-checked first across weeks', () => {
  const live = [];
  for (let i = 1; i <= 442; i++) {
    live.push({ id: UUID(2000 + i), status: 'approved', updated_at: `2026-01-${String(((i - 1) % 28) + 1).padStart(2, '0')}T00:00:00Z`, last_checked_at: null });
  }
  const week1Set = rw.selectRequiredBatch(live, new Set(), 30);
  assert.equal(week1Set.size, 30);
  const rotatedLive = live.filter((p) => !week1Set.has(p.id)).concat(live.filter((p) => week1Set.has(p.id)));
  const week2Set = rw.selectRequiredBatch(rotatedLive, new Set(), 30);
  assert.equal(week2Set.size, 30);
  assert.equal([...week2Set].filter((id) => week1Set.has(id)).length, 0);
  assert.equal(rw.selectRequiredBatch(live.slice(0, 12), new Set(), 30).size, 12);
});

test('missing details summary counts missing ID, bio, photo, and listings without photos', () => {
  const m = rw.computeMissing({ has_id: false, has_bio: false, has_photo: false }, 3);
  assert.equal(m.missing_id, true);
  assert.equal(m.missing_bio, true);
  assert.equal(m.missing_photo, true);
  assert.equal(m.live_no_photos, 3);
  assert.equal(m.count, 4);
});

test('full workflow: lock conflict (409), confirm, remove (Sold + Other note), undo, strict complete-gating, requeue, King flag, and weekly reset', async () => {
  const A1 = UUID(10), A2 = UUID(11), A3 = UUID(12);
  const P1 = UUID(101), P2 = UUID(102), P3 = UUID(103), P4 = UUID(201);
  const mock = installMockDb({
    agents: [
      { id: A1, full_name: 'Synthetic Agent One', phone: '0700000010' },
      { id: A2, full_name: 'Synthetic Agent Two', phone: '0700000011' },
      { id: A3, full_name: 'Synthetic Agent Three', phone: '0700000012' }
    ],
    properties: [
      { id: P1, agent_id: A1, title: 'Plot Kira', status: 'approved' },
      { id: P2, agent_id: A1, title: 'House Ntinda', status: 'approved' },
      { id: P3, agent_id: A1, title: 'Pending Flat', status: 'pending' },
      { id: P4, agent_id: A2, title: 'Land Wakiso', status: 'approved' }
    ]
  });

  try {
    const q0 = await rw.getQueue({ weekStart: '2026-12-28', now: new Date('2027-01-02T10:00:00Z') });
    assert.equal(q0.coverage.total, 3);
    assert.equal(q0.coverage.done, 0);

    const openA = await rw.openAgent(A1, { personKey: 'caller_a', sessionId: UUID(901), weekStart: '2026-12-28', now: new Date('2027-01-02T10:00:00Z'),
      actorId: UUID(801), actorLabel: 'caller_a'
    });
    assert.equal(openA.batch.required_count, 2);
    assert.equal(openA.agent.identity_document_url, undefined);
    assert.equal(openA.agent.nin, undefined);

    // Caller B tries to open Agent 1 while locked -> 409 conflict
    await assert.rejects(
      () => rw.openAgent(A1, { personKey: 'caller_b', sessionId: UUID(902), weekStart: '2026-12-28', now: new Date('2027-01-02T10:00:00Z'), actor: { account: 'caller_b' } }),
      (err) => err.status === 409
    );

    // Complete 'reached' BEFORE checking all required live listings -> 400
    await assert.rejects(
      () => rw.completeCall(openA.attempt.id, { personKey: 'caller_a', outcome: 'reached' }),
      (err) => err.status === 400
    );

    // Confirm property P1
    const c1 = await rw.checkProperty(openA.attempt.id, { propertyId: P1, personKey: 'caller_a' });
    assert.equal(c1.batch.confirmed_count, 1);
    assert.equal(c1.batch.can_complete, false);

    // Remove property P2 with Other but NO note -> 400
    await assert.rejects(
      () => rw.removeProperty(openA.attempt.id, { propertyId: P2, personKey: 'caller_a', reason: 'other', note: '', actorId: UUID(801), actorLabel: 'caller_a' }),
      (err) => err.status === 400
    );

    // Remove property P2 as Sold -> immediately unpublishes + logs moderation event
    const rem = await rw.removeProperty(openA.attempt.id, { propertyId: P2, personKey: 'caller_a', reason: 'sold', note: '', actorId: UUID(801), actorLabel: 'caller_a' });
    assert.equal(rem.batch.can_complete, true);
    assert.equal(mock.state.properties.find((p) => p.id === P2).status, 'hidden');
    assert.ok(mock.state.properties.find((p) => p.id === P2).sold_at);
    assert.equal(mock.state.modEvents.some((e) => e.action === 'staff_listing_unpublished' && e.property_id === P2), true);

    // Undo removal -> restores approved, clears sold_at, writes staff_listing_republished
    await rw.undoRemoval(rem.removal.id, { actorId: UUID(801), actorLabel: 'caller_a' });
    assert.equal(mock.state.properties.find((p) => p.id === P2).status, 'approved');
    assert.equal(mock.state.properties.find((p) => p.id === P2).sold_at, null);
    assert.equal(mock.state.modEvents.some((e) => e.action === 'staff_listing_republished' && e.property_id === P2), true);

    // Re-remove with 'other' + note, then complete 'reached' -> succeeds and marks done!
    await rw.removeProperty(openA.attempt.id, { propertyId: P2, personKey: 'caller_a', reason: 'other', note: 'Owner took off market', actorId: UUID(801), actorLabel: 'caller_a' });
    const doneA = await rw.completeCall(openA.attempt.id, { personKey: 'caller_a', outcome: 'reached', note: 'All good', now: new Date('2027-01-02T10:00:00Z') });
    assert.equal(doneA.week_row.state, 'done');

    // Agent 2: No Answer -> returns to queue as called_not_done
    const open2 = await rw.openAgent(A2, { personKey: 'caller_b', sessionId: UUID(902), weekStart: '2026-12-28', now: new Date('2027-01-02T10:00:00Z'), actor: { account: 'caller_b' } });
    const noAns = await rw.completeCall(open2.attempt.id, { personKey: 'caller_b', outcome: 'no_answer', now: new Date('2027-01-02T10:00:00Z') });
    assert.equal(noAns.week_row.state, 'called_not_done');

    // Agent 3: Don't Contact Again -> flagged for King & counts as done for the week
    const open3 = await rw.openAgent(A3, { personKey: 'caller_b', sessionId: UUID(902), weekStart: '2026-12-28', now: new Date('2027-01-02T10:00:00Z'), actor: { account: 'caller_b' } });
    const dnc = await rw.completeCall(open3.attempt.id, { personKey: 'caller_b', outcome: 'do_not_contact', note: 'Asked not to be called', now: new Date('2027-01-02T10:00:00Z') });
    assert.equal(dnc.week_row.state, 'done');
    assert.equal(dnc.week_row.flagged_for_king, true);

    // Weekly report + CSV
    const rep = await rw.weeklyReport({ weekStart: '2026-12-28', now: new Date('2027-01-02T10:00:00Z') });
    assert.equal(rep.coverage.total, 3);
    assert.equal(rep.coverage.done, 2);
    assert.equal(rep.coverage.called_not_done, 1);
    assert.equal(rep.flagged_for_king.length, 1);
    assert.equal(rep.active_removals.length, 1);
    assert.ok(rw.reportCsv(rep).includes('Week start,Caller,Agents done'));

    // Next week (Monday 2027-01-04): fresh reset!
    const qNext = await rw.getQueue({ weekStart: '2027-01-04' });
    assert.equal(qNext.coverage.total, 3);
    assert.equal(qNext.coverage.done, 0);
    assert.equal(qNext.coverage.not_called, 3);
  } finally {
    mock.restore();
  }
});

test('100-call stress simulation across 30 agents (big agent 442 live, concurrent locks, requeues, removals/undos, weekly resets)', async () => {
  const agents = [];
  const properties = [];
  let propSeq = 1;
  for (let i = 1; i <= 30; i++) {
    const aid = UUID(500 + i);
    agents.push({ id: aid, full_name: 'Broker ' + i, phone: '0701000' + String(100 + i) });
    const liveCount = i === 1 ? 442 : (i <= 5 ? 0 : ((i % 7) + 1));
    for (let j = 0; j < liveCount; j++) {
      properties.push({ id: UUID(20000 + propSeq++), agent_id: aid, title: `Listing ${i}-${j}`, status: 'approved', updated_at: `2026-06-${String((j % 28) + 1).padStart(2, '0')}T00:00:00Z` });
    }
    if (i % 3 === 0) {
      properties.push({ id: UUID(20000 + propSeq++), agent_id: aid, title: `Pending ${i}`, status: 'pending' });
    }
  }

  const mock = installMockDb({ agents, properties });
  const callers = ['caller_1', 'caller_2', 'caller_3'];
  const weeks = ['2026-12-28', '2027-01-04', '2027-01-11'];
  let totalCalls = 0, lockConflicts = 0, totalChecks = 0, totalRemovals = 0, totalUndos = 0;

  try {
    for (const wk of weeks) {
      const q = await rw.getQueue({ weekStart: wk });
      assert.equal(q.coverage.total, 30);

      for (let idx = 0; idx < agents.length && totalCalls < 100; idx++) {
        const ag = agents[idx];
        const caller = callers[totalCalls % callers.length];
        const otherCaller = callers[(totalCalls + 1) % callers.length];

        // Simulate no_answer requeue first on every 4th agent
        if (idx % 4 === 0 && totalCalls < 99) {
          const open1 = await rw.openAgent(ag.id, { personKey: caller, sessionId: UUID(990 + (totalCalls % 3)), weekStart: wk, now: new Date(wk + 'T10:00:00Z'), actor: { account: caller } });
          // Concurrent caller lock test
          await assert.rejects(
            () => rw.openAgent(ag.id, { personKey: otherCaller, sessionId: UUID(995), weekStart: wk, now: new Date(wk + 'T10:00:00Z'), actor: { account: otherCaller } }),
            (err) => err.status === 409
          );
          lockConflicts++;
          const res1 = await rw.completeCall(open1.attempt.id, { personKey: caller, outcome: idx % 8 === 0 ? 'call_back' : 'no_answer', now: new Date(wk + 'T10:00:00Z') });
          assert.equal(res1.week_row.state, 'called_not_done');
          totalCalls++;
        }

        if (totalCalls >= 100) break;

        // Second call: complete the agent
        const open2 = await rw.openAgent(ag.id, { personKey: caller, sessionId: UUID(990 + (totalCalls % 3)), weekStart: wk, now: new Date(wk + 'T10:00:00Z'), actor: { account: caller } });
        if (idx === 0) {
          assert.equal(open2.batch.required_count, 30); // Big agent capped at 30!
        }

        if (idx === 28) {
          const r = await rw.completeCall(open2.attempt.id, { personKey: caller, outcome: 'wrong_number', now: new Date(wk + 'T10:00:00Z') });
          assert.equal(r.week_row.state, 'done'); assert.equal(r.week_row.flagged_for_king, true);
          totalCalls++;
          continue;
        }
        if (idx === 29) {
          const r = await rw.completeCall(open2.attempt.id, { personKey: caller, outcome: 'do_not_contact', now: new Date(wk + 'T10:00:00Z') });
          assert.equal(r.week_row.state, 'done'); assert.equal(r.week_row.flagged_for_king, true);
          totalCalls++;
          continue;
        }

        // Check every required listing (mix of available, sold, other + undo)
        const reqIds = open2.listings.filter((l) => l.required).map((l) => l.id);
        for (let k = 0; k < reqIds.length; k++) {
          const pid = reqIds[k];
          if (k === 0 && idx % 5 === 1) {
            const rem = await rw.removeProperty(open2.attempt.id, { propertyId: pid, personKey: caller, reason: 'sold', note: '', actorId: UUID(888), actorLabel: caller });
            totalRemovals++;
            if (idx === 6) {
              await rw.undoRemoval(rem.removal.id, { actorId: UUID(888), actorLabel: caller });
              totalUndos++;
              await rw.checkProperty(open2.attempt.id, { propertyId: pid, personKey: caller });
              totalChecks++;
            }
          } else if (k === 0 && idx % 5 === 2) {
            await rw.removeProperty(open2.attempt.id, { propertyId: pid, personKey: caller, reason: 'other', note: 'Taken off market', actorId: UUID(888), actorLabel: caller });
            totalRemovals++;
          } else {
            await rw.checkProperty(open2.attempt.id, { propertyId: pid, personKey: caller });
            totalChecks++;
          }
        }
        const done = await rw.completeCall(open2.attempt.id, { personKey: caller, outcome: 'reached', note: 'Verified', now: new Date(wk + 'T10:00:00Z') });
        assert.equal(done.week_row.state, 'done');
        totalCalls++;
      }
    }

    assert.equal(totalCalls, 100);
    assert.ok(lockConflicts >= 15);
    assert.ok(totalChecks > 150);
    assert.ok(totalRemovals >= 10);
    assert.ok(totalUndos >= 1);
  } finally {
    mock.restore();
  }
});

test('all 9 languages have complete UI strings and greetings; Arabic is RTL', () => {
  const expectedLangs = ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar'];
  assert.deepEqual(i18n.LANG_OPTIONS.map((x) => x.code), expectedLangs);
  assert.equal(i18n.LANG_OPTIONS.find((x) => x.code === 'ar').dir, 'rtl');
  const enKeys = Object.keys(i18n.STRINGS.en);
  for (const code of expectedLangs) {
    assert.ok(i18n.STRINGS[code], 'Missing STRINGS for ' + code);
    assert.ok(i18n.GREETINGS[code], 'Missing GREETINGS for ' + code);
    for (const k of enKeys) {
      assert.ok(typeof i18n.STRINGS[code][k] === 'string' && i18n.STRINGS[code][k].length > 0, `Missing UI key ${k} in ${code}`);
    }
  }
});

test('staffSharedKingTools allows staff on retention-weekly routes but keeps PUT /settings King-only', () => {
  const id = UUID(42);
  assert.equal(sharedTools.isStaffSharedKingTool('/calling/retention-weekly/queue', 'GET'), true);
  assert.equal(sharedTools.isStaffSharedKingTool(`/calling/retention-weekly/agents/${id}/open`, 'POST'), true);
  assert.equal(sharedTools.isStaffSharedKingTool(`/calling/retention-weekly/agents/${id}/release`, 'POST'), true);
  assert.equal(sharedTools.isStaffSharedKingTool(`/calling/retention-weekly/properties/${id}/photos`, 'GET'), true);
  assert.equal(sharedTools.isStaffSharedKingTool(`/calling/retention-weekly/attempts/${id}/check`, 'POST'), true);
  assert.equal(sharedTools.isStaffSharedKingTool(`/calling/retention-weekly/attempts/${id}/remove`, 'POST'), true);
  assert.equal(sharedTools.isStaffSharedKingTool(`/calling/retention-weekly/removals/${id}/undo`, 'POST'), true);
  assert.equal(sharedTools.isStaffSharedKingTool(`/calling/retention-weekly/attempts/${id}/complete`, 'POST'), true);
  assert.equal(sharedTools.isStaffSharedKingTool('/calling/retention-weekly/report', 'GET'), true);
  assert.equal(sharedTools.isStaffSharedKingTool('/calling/retention-weekly/settings', 'PUT'), false);
});

test('UI wiring: agent_checkin hidden from tabs, retention relabelled Renewals, retention-weekly.js loaded', () => {
  const cs = fs.readFileSync(path.join(ROOT, 'assets/calling-screen.js'), 'utf8');
  const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(cs, /retention:\s*'Renewals'/);
  assert.match(cs, /t\.key !== 'agent_checkin'/);
  assert.match(cs, /data-mkc-mode="retention_weekly"/);
  assert.match(cs, /MakaRetentionWeekly\.mount/);
  assert.match(cs, /MakaRetentionWeekly\.drawKingPanel/);
  assert.match(idx, /\/assets\/retention-weekly\.js/);
});
