'use strict';
/**
 * Weekly agent check-in (Arthur, 12 Dec 2026): daily list split between the
 * callers, six outcomes, King approves removals first, weekly counts.
 * Public repo: no real names or phone numbers here.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const ret = require('../services/callingRetention');
const calling = require('../services/callingScreen');

test('migration 290 adds two tables and one task row, changes nothing else, and has a rollback', () => {
  const sql = read('db/migrations/290_agent_checkin_calls.sql');
  const rb = read('scripts/rollback-290-agent-checkin-calls.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS retention_daily_list/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS retention_call_details/);
  const inserts = [...sql.matchAll(/^\s*INSERT INTO\s+(\S+)/gim)].map((m) => m[1]);
  assert.deepEqual(inserts, ['call_tasks']);
  assert.doesNotMatch(sql, /^\s*(UPDATE|DELETE|ALTER TABLE|DROP)\b/im);
  assert.match(sql, /ON CONFLICT \(key\) DO NOTHING/);
  for (const k of ['has_new_properties', 'wants_listings_removed', 'leads_not_reaching', 'no_change', 'no_answer', 'wants_to_leave']) assert.match(sql, new RegExp('"key":"' + k + '"'));
  assert.match(sql, /"label":"Not reachable"/);
  assert.match(sql, /"callers":\["ronald","zamu"\]/);
  assert.match(rb, /DELETE FROM call_tasks WHERE key = 'agent_checkin'/);
  assert.match(rb, /DROP TABLE IF EXISTS retention_call_details/);
  assert.match(rb, /DROP TABLE IF EXISTS retention_daily_list/);
  assert.doesNotMatch(sql + rb, /\b0?7\d{8}\b|256\d{9}|@[a-z]+\.(com|ug)/i);
});

test('assignment splits evenly, keeps yesterday\'s caller, and copes with one or no callers', () => {
  const agents = Array.from({ length: 14 }, (_, i) => ({ id: 'a' + i }));
  const two = ret.assignAgents(agents, ['zamu', 'ronald']);
  const n = (m, k) => [...m.values()].filter((v) => v === k).length;
  assert.equal(n(two, 'ronald'), 7); assert.equal(n(two, 'zamu'), 7);
  const sticky = ret.assignAgents(agents.slice(0, 4), ['ronald', 'zamu'], new Map([['a0', 'zamu'], ['a1', 'zamu']]));
  assert.equal(sticky.get('a0'), 'zamu'); assert.equal(sticky.get('a1'), 'zamu');
  assert.equal(sticky.get('a2'), 'ronald'); assert.equal(sticky.get('a3'), 'ronald');
  // Sticky never takes more than an even share.
  const capped = ret.assignAgents(agents.slice(0, 4), ['ronald', 'zamu'], new Map(agents.slice(0, 4).map((a) => [a.id, 'zamu'])));
  assert.equal(n(capped, 'zamu'), 2); assert.equal(n(capped, 'ronald'), 2);
  const one = ret.assignAgents(agents.slice(0, 3), ['ronald'], new Map([['a0', 'zamu']]));
  assert.deepEqual([...one.values()], ['ronald', 'ronald', 'ronald']);
  assert.equal(ret.assignAgents(agents, []).size, 0);
});

test('order and reasons: paid with live listings first; fee-exempt tagged; never listed said plainly', () => {
  assert.equal(ret.priorityOf({ live: 2, paid: true }), 0);
  assert.equal(ret.priorityOf({ live: 2, paid: false }), 1);
  assert.equal(ret.priorityOf({ live: 0, paid: true }), 2);
  assert.equal(ret.reasonFor({ days_quiet: 9, live: 3, paid: true }), 'Check-in: Quiet 9 days · 3 live · paid');
  assert.equal(ret.reasonFor({ days_quiet: null, live: 0, fee_exempt: true }), 'Check-in: Never listed · 0 live · fee-exempt');
});

test('weekly counts: per caller and outcome, not reachable apart, counts only', () => {
  const rep = ret.weeklyFrom([
    { person_key: 'ronald', outcome: 'has_new_properties' },
    { person_key: 'ronald', outcome: 'no_answer' },
    { person_key: 'zamu', outcome: 'wants_listings_removed', removal_count: 2 },
    { person_key: 'zamu', outcome: 'wrong_number' }
  ], { ronald: 'Ronald' });
  const r = rep.callers.find((c) => c.person_key === 'ronald');
  assert.equal(r.name, 'Ronald'); assert.equal(r.attempts, 2); assert.equal(r.calls_connected, 1); assert.equal(r.not_reachable, 1);
  assert.equal(r.outcomes.has_new_properties, 1); assert.equal(r.outcomes.not_reachable, 1);
  assert.equal(rep.totals.removal_listings, 2); assert.equal(rep.totals.outcomes.other, 1);
  const csv = ret.weeklyCsv({ week_start: '2026-12-07', ...rep });
  assert.match(csv.split('\n')[0], /^week_start,caller,attempts,calls_connected,has_new_properties,/);
  assert.match(csv, /\ntotal,4,3,/.source ? /total,4,3,/ : /x/);
});

test('Kampala weeks run Monday to Sunday', () => {
  assert.equal(ret.mondayOf('2026-12-13'), '2026-12-07'); // Sunday
  assert.equal(ret.mondayOf('2026-12-14'), '2026-12-14'); // Monday
  const w = ret.weekRange('2026-12-10');
  assert.equal(w.week_start, '2026-12-07'); assert.equal(w.week_end, '2026-12-13');
  assert.equal(w.from, '2026-12-07T00:00:00+03:00'); assert.equal(w.to, '2026-12-14T00:00:00+03:00');
});

test('detail rules: listings must be ticked, a leads note is needed, a late outcome keeps the call', async () => {
  const listings = { key: 'wants_listings_removed', detail: 'listings' };
  const leads = { key: 'leads_not_reaching', detail: 'leads_note' };
  await assert.rejects(ret.validateDetail(listings, { agent_id: 'x' }, { listing_ids: [] }), /Tick the listings/);
  await assert.rejects(ret.validateDetail(leads, {}, { leads_note: 'no' }), /what they said about leads/);
  assert.deepEqual(await ret.validateDetail(leads, {}, { leads_note: 'No calls for two weeks' }), { listingIds: [], leadsNote: 'No calls for two weeks' });
  assert.equal((await ret.validateDetail(listings, { agent_id: 'x' }, null, { late: true })).missing, true);
  assert.deepEqual(await ret.validateDetail({ key: 'no_change' }, {}, null), { listingIds: [], leadsNote: '' });
});

test('eligibility: wants to leave parks the agent for 30 days; cooldown 7 days; other tasks unchanged', () => {
  const task = { key: 'agent_checkin', queue_kind: 'retention_weekly', outcomes: [{ key: 'wants_to_leave', spoke: true }, { key: 'no_change', spoke: true }], config: { cooldown_days: 7, leave_park_days: 30, max_no_answer: 3, park_days: 7 } };
  const now = new Date('2026-12-14T09:00:00+03:00');
  const ago = (d) => new Date(now.getTime() - d * 86400000).toISOString();
  assert.equal(calling.eligibility([{ status: 'done', task_key: 'agent_checkin', outcome: 'wants_to_leave', wrapped_at: ago(10) }], task, { now, tasks: [task] }).why, 'parked_wants_to_leave');
  assert.equal(calling.eligibility([{ status: 'done', task_key: 'agent_checkin', outcome: 'wants_to_leave', wrapped_at: ago(31) }], task, { now, tasks: [task] }).ok, true);
  assert.equal(calling.eligibility([{ status: 'done', task_key: 'agent_checkin', outcome: 'no_change', wrapped_at: ago(3) }], task, { now, tasks: [task] }).why, 'cooldown');
  assert.equal(calling.eligibility([{ status: 'done', task_key: 'agent_checkin', outcome: 'no_change', wrapped_at: ago(8) }], task, { now, tasks: [task] }).ok, true);
  assert.equal(calling.eligibility([], task, { now, tasks: [task] }).ok, true);
  const pay = { key: 'payments', queue_kind: 'payments', outcomes: [{ key: 'rejected', spoke: true }], config: { cooldown_days: 3 } };
  assert.equal(calling.eligibility([{ status: 'done', task_key: 'payments', outcome: 'rejected', wrapped_at: ago(5) }], pay, { now, tasks: [pay] }).why, 'parked_wont_pay');
});

test('wiring: queue builder, planner block, housekeeping, staff route, King-only routes, coach text', () => {
  const screen = read('services/callingScreen.js');
  assert.match(screen, /task\.queue_kind === 'retention_weekly'\) out\.push\(\.\.\.\(await require\('\.\/callingRetention'\)\.candidatesFor/);
  assert.match(screen, /withCoachText\(scripts\.coachForScreen\(\)\)/);
  assert.match(screen, /retention\.recordCall\(out, def/);
  assert.match(read('services/staffPipeline.js'), /validateDetail\(def, a, body\.detail \|\| null, \{ late: true \}\)/);
  const planner = require('../services/callingPlanner');
  assert.ok(planner.KINDS ? planner.KINDS.existing.tasks.includes('agent_checkin') : /'agent_checkin'\] \}/.test(read('services/callingPlanner.js')));
  assert.match(read('services/callingPlanner.js'), /\|removal\):/);
  const { isStaffSharedKingTool } = require('../utils/staffSharedKingTools');
  assert.equal(isStaffSharedKingTool('/calling/retention/attempts/0000/listings', 'GET'), true);
  for (const p of ['/calling/retention/today', '/calling/retention/log', '/calling/retention/removals', '/calling/retention/weekly']) assert.equal(isStaffSharedKingTool(p, 'GET'), false, p);
  assert.equal(isStaffSharedKingTool('/calling/retention/removals/x/decision', 'POST'), false);
  const coach = ret.withCoachText({ en: { a: 1 }, lg: { b: 2 } });
  assert.equal(coach.en.a, 1); assert.equal(coach.lg.b, 2);
  for (const lang of ['en', 'lg', 'sw']) for (const k of Object.keys(ret.RETENTION_TEXT.en)) assert.ok(ret.RETENTION_TEXT[lang][k], lang + ':' + k);
  assert.deepEqual(Object.keys(ret.RETENTION_TEXT).sort(), ['en', 'lg', 'sw']);
  const scripts = require('../services/callingScripts');
  assert.deepEqual(scripts.CLOSE_CHECKS.agent_checkin, []);
  assert.ok(scripts.OBJECTIONS.agent_checkin.length >= 4);
});

test('nothing in the check-in code sends a message or changes a listing', () => {
  const src = read('services/callingRetention.js');
  assert.doesNotMatch(src, /UPDATE\s+properties|DELETE\s+FROM\s+properties|INSERT\s+INTO\s+properties/i);
  assert.doesNotMatch(src, /sendWhatsApp|queueWhatsappWebBridgeMessage|outbound_message_queue|wa\.me|sendSupportEmail/);
  const js = read('assets/calling-screen.js');
  const block = js.slice(js.indexOf('weekly agent check-in --'), js.indexOf('  function renderKing(host) {'));
  assert.ok(block.length > 1000);
  assert.doesNotMatch(block, /wa\.me|whatsapp:\/\//i);
  assert.match(block, /ret_err_listings/); assert.match(block, /Approve removal/);
});
