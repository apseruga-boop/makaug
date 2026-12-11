'use strict';

// Calling screen, 11 Dec 2026 (Arthur): a booked callback stays with the caller who booked it.
// Before: a callback 2 hours overdue went to every caller, and a due callback also came through the
// shared lists (leads, listings, outreach, the other caller's own list), so Ronald's people reached
// Zamu's screen and were rung by two callers. Now it only passes on when the booker is no longer calling.
// Pure checks always run; database checks only against a scratch database (CALLING_SANDBOX_DB).
// Names are made up; numbers are made up at run time.
if (process.env.CALLING_SANDBOX_DB) process.env.DATABASE_URL = process.env.CALLING_SANDBOX_DB;
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const dbOpt = { skip: !process.env.CALLING_SANDBOX_DB };

test('a callback belongs to the caller who booked it while they are still calling', () => {
  const c = require('../services/callingScreen');
  const active = new Set(['ronald', 'zamu']);
  const booked = [{ status: 'done', person_key: 'ronald', outcome: 'call_back', callback_at: '2026-12-10T10:30:00Z' }];
  assert.equal(c.callbackHeldBy(booked, 'zamu', active), 'ronald', 'not offered to Zamu');
  assert.equal(c.callbackHeldBy(booked, 'ronald', active), '', 'offered to Ronald himself');
  assert.equal(c.callbackHeldBy(booked, 'Ronald ', active), '', 'key is cleaned');
  // The booker has stopped calling (removed, or no session for 14 days): it can pass on.
  assert.equal(c.callbackHeldBy(booked, 'zamu', new Set(['zamu'])), '');
  // The latest finished call decides: once Zamu has spoken to them, it is hers.
  const taken = [{ status: 'done', person_key: 'zamu', outcome: 'interested', callback_at: '2026-12-11T10:15:00Z' }, ...booked];
  assert.equal(c.callbackHeldBy(taken, 'ronald', active), 'zamu');
  assert.equal(c.callbackHeldBy(taken, 'zamu', active), '');
  // No callback on the latest call, or no calls at all: nobody holds it.
  assert.equal(c.callbackHeldBy([{ status: 'done', person_key: 'ronald', outcome: 'no_answer' }, ...booked], 'zamu', active), '');
  assert.equal(c.callbackHeldBy([], 'zamu', active), '');
  assert.equal(c.callbackHeldBy([{ status: 'skipped', person_key: 'ronald' }], 'zamu', active), '');
  assert.equal(c.CALLBACK_OWNER_ACTIVE_DAYS, 14);
});

test('wiring: both ways a callback reaches a screen respect the owner', () => {
  const s = read('services/callingScreen.js');
  assert.match(s, /c\.person_key === personKey \|\| \(!owners\.has\(cleanKey\(c\.person_key\)\) && new Date\(c\.callback_at\)\.getTime\(\) < late\)/, 'callbacks list');
  assert.match(s, /if \(e\.kind === 'callback' && callbackHeldBy\(h, personKey, owners\)\) continue;/, 'shared lists');
  assert.ok(!/c\.person_key === personKey \|\| new Date\(c\.callback_at\)\.getTime\(\) < late\)/.test(s), 'the old 2-hours-for-everyone rule is gone');
});

// ------------------------------------------------------------------ database --

async function cleanup(pg, persons, keys) {
  await pg.query('DELETE FROM call_session_events WHERE session_id IN (SELECT id FROM call_sessions WHERE person_key = ANY($1))', [persons]);
  await pg.query('DELETE FROM call_attempts WHERE person_key = ANY($1) OR phone_key = ANY($2)', [persons, keys]);
  await pg.query('DELETE FROM call_sessions WHERE person_key = ANY($1)', [persons]);
  await pg.query('DELETE FROM outreach_list_numbers WHERE person_key = ANY($1) OR phone_key = ANY($2)', [persons, keys]);
}

test('an overdue or due callback is offered to its own caller only; it passes on once the booker stops calling', dbOpt, async (t) => {
  const pg = require('../config/database');
  const c = require('../services/callingScreen');
  const persons = ['testcallera', 'testcallerb', 'testcallergone'];
  const k = () => '78' + String(Math.floor(1000000 + Math.random() * 8999999));
  const keys = [k(), k(), k(), k()];
  await cleanup(pg, persons, keys);
  t.after(async () => { await cleanup(pg, persons, keys); c.resetCallbackOwnersCache(); });
  const today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
  const tasks = await c.loadTasks({ all: true });
  const booked = async (person, key, taskKey, outcome, calledHoursAgo, callbackSql, sessionDaysAgo = 1) => {
    const s = await pg.query(
      `INSERT INTO call_sessions (person_key, task_key, started_at, last_heartbeat_at, ended_at, device)
       VALUES ($1, $2, NOW() - ($3 || ' days')::interval, NOW() - ($3 || ' days')::interval, NOW() - ($3 || ' days')::interval, 'test') RETURNING id`, [person, taskKey, String(sessionDaysAgo)]);
    await pg.query(
      `INSERT INTO call_attempts (session_id, person_key, task_key, phone, phone_key, full_name, source_kind, shown_at, tapped_at, wrapped_at, status, outcome, spoke, callback_at)
       VALUES ($1, $2, $3, $4, $5, 'Test Person', 'list', NOW() - ($6 || ' hours')::interval, NOW() - ($6 || ' hours')::interval, NOW() - ($6 || ' hours')::interval, 'done', $7, true, ${callbackSql})`,
      [s.rows[0].id, person, taskKey, '+256' + key, key, String(calledHoursAgo), outcome]);
  };
  const queue = async (person, taskKey) => { c.resetCallbackOwnersCache(); return c.eligibleQueue(tasks.find((x) => x.key === taskKey), person, { tasks }); };
  const has = (q, key) => q.some((r) => r.phone_key === key);

  // keys[0]: A booked a callback that is now 3 days overdue (the old rule gave it to everyone after 2 hours).
  await booked('testcallera', keys[0], 'new_agents', 'call_back', 96, "NOW() - INTERVAL '72 hours'");
  // keys[1]: A booked a callback that came due 30 minutes ago, and the number also sits on B's own list.
  await booked('testcallera', keys[1], 'new_agents', 'call_back', 48, "NOW() - INTERVAL '30 minutes'");
  await pg.query(`INSERT INTO outreach_list_numbers (person_key, list_day, full_name, phone, phone_key, accepted) VALUES ($1, $2, 'Test Person', $3, $4, true)`, ['testcallerb', today, '+256' + keys[1], keys[1]]);
  // keys[2]: a fresh number on B's list, to prove B's queue still works.
  await pg.query(`INSERT INTO outreach_list_numbers (person_key, list_day, full_name, phone, phone_key, accepted) VALUES ($1, $2, 'Test Person', $3, $4, true)`, ['testcallerb', today, '+256' + keys[2], keys[2]]);
  // keys[3]: booked by someone whose last calling session was 20 days ago; 3 hours overdue.
  await booked('testcallergone', keys[3], 'new_agents', 'call_back', 480, "NOW() - INTERVAL '3 hours'", 20);

  const a = await queue('testcallera', 'new_agents');
  const b = await queue('testcallerb', 'new_agents');
  assert.ok(has(a, keys[0]) && has(a, keys[1]), 'A keeps both of A\'s callbacks');
  assert.equal(a.find((r) => r.phone_key === keys[0]).kind, 'callback');
  assert.ok(!has(b, keys[0]), 'B is not offered A\'s overdue callback');
  assert.ok(!has(b, keys[1]), 'B is not offered A\'s due callback through B\'s own list');
  assert.ok(has(b, keys[2]), 'B still gets B\'s fresh number');
  assert.ok(has(a, keys[3]) && has(b, keys[3]), 'a callback whose booker stopped calling passes on, so none is lost');
  assert.match(b.find((r) => r.phone_key === keys[3]).source_label, /Callback set by testcallergone/);

  // Once A has no calling session for 14 days, A's overdue callback passes on too.
  await pg.query("UPDATE call_sessions SET started_at = NOW() - INTERVAL '15 days' WHERE person_key = 'testcallera'");
  assert.ok(has(await queue('testcallerb', 'new_agents'), keys[0]), 'passes on after 14 days without a session');
});

test.after(async () => {
  if (!process.env.CALLING_SANDBOX_DB) return;
  const pg = require('../config/database');
  await Promise.allSettled([pg.pool.end(), pg.staffPool.end(), pg.backgroundPool.end()]);
});
