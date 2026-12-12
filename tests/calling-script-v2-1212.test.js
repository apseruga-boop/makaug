'use strict';

// Calling script v2 (Arthur approved building it, 12 Dec 2026): the new branches, the Say-Hi route,
// the Payments branches, the Luganda lines and the call-back choices. Checked for each caller.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROUTES, LG, WHEN_KEYS, TEXT_NEXT } = require('../services/callingRoutes');
const rules = require('../services/callingRules');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
// Callers are data (call_tasks / staff rows), never names in the script. Two sample callers.
const CALLERS = [{ key: 'caller_a', name: 'Caller A' }, { key: 'caller_b', name: 'Caller B' }];
const fill = (t, c) => String(t).replace(/\{(\w+)\}/g, (m, k) => ({ caller: c.name, name: 'Sam', greeting: 'Good morning', wa: '0780 000 000', momo: '000', opener: '', last_call_day: 'Monday' })[k] ?? m);

function walk(route) {
  const seen = new Set([route.start]); const q = [route.start];
  while (q.length) { const n = route.nodes[q.shift()]; for (const [, to] of n.replies || []) if (!seen.has(to)) { seen.add(to); q.push(to); } }
  return seen;
}

test('every route: replies land on a node, every end has an outcome and a known when', () => {
  for (const [key, R] of Object.entries(ROUTES)) {
    for (const [id, n] of Object.entries(R.nodes)) {
      assert.ok(n, key + '.' + id + ' is empty');
      for (const [label, to] of n.replies || []) assert.ok(R.nodes[to], key + '.' + id + ' → ' + to + ' (' + label + ')');
      if (n.end) { assert.ok(n.end.outcome, key + '.' + id); if (n.end.when) assert.ok(WHEN_KEYS.includes(n.end.when), key + '.' + id + ' when ' + n.end.when); }
    }
  }
});

test('Say-Hi tab has its own branching route, wired into ROUTES', () => {
  const R = ROUTES.say_hi; assert.ok(R && R.nodes[R.start]);
  const reach = walk(R);
  for (const id of ['sh_sent', 'sh_already', 'sh_nowa', 'later', 'sh_notint', 'dnc', 'sh_hi_place', 'sh_will']) assert.ok(reach.has(id), id);
  const outs = new Set(Object.values(R.nodes).filter((n) => n.end).map((n) => n.end.outcome));
  assert.ok(outs.has('hi_arrived') && outs.has('will_say_hi'));
  assert.ok(!outs.has('promised'), 'Say Hi never saves "promised"');
});

test('New agents: good-moment opener, say_hi_now and every v2 objection is reachable', () => {
  const R = ROUTES.new_agents; const reach = walk(R);
  assert.match(R.nodes.open.say, /good moment/);
  for (const id of ['say_hi_now', 'hi_done', 'no_money_date', 'pay_later_month', 'broker_commission', 'no_properties_now', 'trust', 'results', 'meet', 'objections']) assert.ok(reach.has(id), id);
  assert.equal(R.nodes.meet.form, 'meet');
  const notint = R.nodes.notint.replies.concat(R.nodes.notint2.replies).map((r) => r[1]);
  for (const id of ['no_broker', 'nprop_notint', 'meet']) assert.ok(notint.includes(id), 'notint → ' + id);
  for (const n of Object.values(R.nodes)) if (n && n.end) assert.notEqual(n.end.outcome, 'promised', 'new agents never save "promised"');
});

test('"promised" is only Payments (Promised to pay)', () => {
  for (const [key, R] of Object.entries(ROUTES)) for (const n of Object.values(R.nodes)) if (n && n.end && n.end.outcome === rules.PAYMENT_PROMISE) assert.equal(key, 'payments');
  const mig = read('db/migrations/289_calling_v2_outcomes.sql');
  assert.match(mig, /Promised to pay/); assert.match(mig, /will_say_hi/); assert.match(mig, /hi_arrived/); assert.match(mig, /_289_backup/);
  assert.match(read('scripts/rollback-289-calling-v2-outcomes.sql'), /call_tasks_289_backup/);
  assert.ok(rules.FOLLOW_UP_OUTCOMES.has('will_say_hi') && rules.FOLLOW_UP_OUTCOMES.has('hi_arrived'));
});

test('Payments: trial_ended, meet_first, momo_failed and the never-ask-for-a-PIN line', () => {
  const R = ROUTES.payments; const reach = walk(R);
  for (const id of ['trial_ended', 'meet_first', 'momo_failed']) assert.ok(reach.has(id), id);
  assert.match(R.nodes.momo_failed.say, /PIN/); assert.match(R.nodes.pay_now.say, /PIN/);
  assert.equal(R.nodes.pay_now.replies.find((r) => /MoMo is not working/.test(r[0]))[1], 'momo_failed');
});

test('call-back choices: later today, tomorrow 9-10 and pick a date on every route', () => {
  for (const [key, R] of Object.entries(ROUTES)) {
    const whens = R.nodes.later.replies.map(([, to]) => R.nodes[to].end.when);
    for (const w of ['24h', 'today', 'tom9', 'pick']) assert.ok(whens.includes(w), key + ' later → ' + w);
  }
  const screen = read('services/callingScreen.js');
  assert.match(screen, /cb_today === true/); assert.match(screen, /CALLBACK_MIN_HOURS = 24/);
});

test('Luganda: section 12 lines on every main node', () => {
  for (const key of ['new_agents', 'payments', 'say_hi']) {
    const R = ROUTES[key];
    assert.ok(R.nodes.open.lg, key + '.open'); assert.ok(R.nodes.luganda.lg, key + '.luganda'); assert.ok(R.nodes.later.lg, key + '.later');
  }
  for (const id of ['who_are_you', 'pitch_agent', 'pitch_owner', 'how', 'say_hi_now', 'close_ask', 'notint', 'think']) assert.ok(ROUTES.new_agents.nodes[id].lg, id);
  assert.ok(Object.values(LG).every((t) => t.length > 10));
});

test('every "Text them…" end offers Send text now', () => {
  for (const [key, R] of Object.entries(ROUTES)) for (const [id, n] of Object.entries(R.nodes)) {
    if (n && n.end && /^Text them/.test(n.end.next || '')) assert.equal(n.end.text, true, key + '.' + id);
  }
  assert.match(TEXT_NEXT, /^Text them/);
});

for (const caller of CALLERS) {
  test('script reads right for ' + caller.key + ' (no caller names baked in)', () => {
    for (const [key, R] of Object.entries(ROUTES)) for (const [id, n] of Object.entries(R.nodes)) {
      if (!n || !n.say) continue;
      assert.doesNotMatch(n.say + ' ' + (n.lg || ''), /\b(Ronald|Zam|Zamu)\b/, key + '.' + id);
      const said = fill(n.say, caller);
      assert.doesNotMatch(said, /\{(caller|name|wa|momo|greeting|last_call_day)\}/, key + '.' + id);
    }
    assert.ok(fill(ROUTES.new_agents.nodes.open.say, caller).includes(caller.name));
    assert.ok(fill(ROUTES.say_hi.nodes.open.say, caller).includes(caller.name));
  });
}

test('calling screen: Hi arrived check reads stored WhatsApp only; Send text now uses the sms log; number kept on tab switch', () => {
  const js = read('assets/calling-screen.js');
  assert.match(js, /'\/hi-check'/); assert.match(js, /data-mkc-textnow/); assert.match(js, /S\.pendingTask = key/); assert.match(js, /preCallHtml\(\)/);
  assert.match(js, /ev\('save_failed'/);
  const contact = read('services/callingContact.js');
  const fn = contact.slice(contact.indexOf('async function hiArrived'), contact.indexOf('async function videoState'));
  assert.match(fn, /direction = 'inbound'/); assert.match(fn, /15|minutes/); assert.doesNotMatch(fn, /INSERT|UPDATE|send/i);
  assert.match(read('routes/calling.js'), /calling_save_failed/);
});
