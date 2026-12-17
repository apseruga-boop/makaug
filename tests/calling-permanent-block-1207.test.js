'use strict';

// Calling screen, 7 Dec 2026 (Arthur approved): one permanent per-phone block for "not interested",
// 30-day park for Payments "Won't pay", a caller's Exit never waits for the cash check, no "King sees" wording.
// Every check runs for two callers (ronald and zamu). Pure checks always run; database checks only
// against a scratch database (CALLING_SANDBOX_DB). Names are made up; numbers are made up at run time.
if (process.env.CALLING_SANDBOX_DB) process.env.DATABASE_URL = process.env.CALLING_SANDBOX_DB;
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const dbOpt = { skip: !process.env.CALLING_SANDBOX_DB };
const CALLERS = ['ronald', 'zamu'];
const NOW = new Date('2026-12-07T12:00:00Z');
const day = (n) => new Date(NOW.getTime() - n * 86400000).toISOString();

const TASKS = [
  { key: 'new_agents', queue_kind: 'new_agents', config: {}, outcomes: [{ key: 'rejected', terminal: true }, { key: 'call_back' }, { key: 'do_not_contact', terminal: true }] },
  { key: 'payments', queue_kind: 'payments', config: { cooldown_days: 3, lapsed_split_days: 14, max_no_answer: 3 }, outcomes: [{ key: 'rejected' }, { key: 'promised' }, { key: 'paid' }, { key: 'call_back' }] },
  { key: 'say_hi', queue_kind: 'say_hi', config: {}, outcomes: [{ key: 'rejected', terminal: true }, { key: 'said_hi' }] },
  { key: 'retention', queue_kind: 'retention', config: {}, outcomes: [{ key: 'not_renewing' }] }
];
const task = (k) => TASKS.find((t) => t.key === k);
const done = (taskKey, outcome, daysAgo, extra = {}) => ({ status: 'done', task_key: taskKey, outcome, person_key: 'ronald', wrapped_at: day(daysAgo), shown_at: day(daysAgo), ...extra });

test('Payments "Won\'t pay" parks the agent for 30 days, then they can come back', () => {
  const c = require('../services/callingScreen');
  const pay = task('payments');
  assert.equal(c.WONT_PAY_PARK_DAYS, 30);
  for (const person of CALLERS) {
    const row = (daysAgo) => [done('payments', 'rejected', daysAgo, { person_key: person })];
    for (const daysAgo of [1, 10, 29]) {
      const e = c.eligibility(row(daysAgo), pay, { now: NOW, tasks: TASKS });
      assert.equal(e.ok, false, `${person}: parked ${daysAgo} days after`);
      assert.equal(e.why, 'parked_wont_pay');
    }
    for (const daysAgo of [31, 45]) {
      assert.equal(c.eligibility(row(daysAgo), pay, { now: NOW, tasks: TASKS }).ok, true, `${person}: back after ${daysAgo} days`);
    }
    // The park is for Payments only: it is not the permanent block.
    assert.equal(c.eligibility(row(5), task('new_agents'), { now: NOW, tasks: TASKS }).why === 'parked_wont_pay', false);
  }
});

test('a promised follow-up newer than a Won\'t pay answer wins over the park', () => {
  const c = require('../services/callingScreen');
  const hist = [
    done('payments', 'promised', 1, { callback_at: new Date(NOW.getTime() + 3600000).toISOString() }),
    done('payments', 'rejected', 3)
  ];
  assert.equal(c.eligibility(hist, task('payments'), { now: NOW, tasks: TASKS }).why, 'callback_later');
  const due = [done('payments', 'promised', 2, { callback_at: new Date(NOW.getTime() - 3600000).toISOString() }), done('payments', 'rejected', 5)];
  assert.deepEqual(c.eligibility(due, task('payments'), { now: NOW, tasks: TASKS }), { ok: true, kind: 'callback' });
});

test('only a final no (new agents / Say Hi) or a wrong number is a permanent block; Won\'t pay is not', () => {
  const c = require('../services/callingScreen');
  assert.equal(c.closesNumberForever({ key: 'rejected', terminal: true }), true);
  assert.equal(c.closesNumberForever({ key: 'wrong_number', terminal: true }), true);
  assert.equal(c.closesNumberForever({ key: 'rejected' }), false, 'Payments Won\'t pay');
  assert.equal(c.closesNumberForever({ key: 'not_renewing' }), false);
  assert.equal(c.closesNumberForever({ key: 'interested' }), false);
});

test('wiring: every queue and the lead claim respect the block; callbacks ignore a number rejected after the callback', () => {
  const s = read('services/callingScreen.js');
  assert.match(s, /if \(dnc\.has\(c\.phone_key\)\) continue;/, 'eligibleQueue skips blocked numbers for every queue kind');
  assert.match(s, /r\.outcome IN \('rejected', 'do_not_contact', 'wrong_number'\) AND COALESCE\(r\.wrapped_at, r\.shown_at\) > COALESCE\(a\.wrapped_at, a\.shown_at\)/, 'callbacks query');
  assert.match(s, /else if \(realPhone && closesNumberForever\(def\)\) await blockNumber\(/, 'wrap-up writes the block');
  assert.match(read('services/callingExtras.js'), /calling\.blockedKeys\(\[key\]\)/, 'claiming a lead');
  assert.match(read('services/callingCallBack.js'), /FROM call_blocks WHERE phone_key = ANY\(\$1\) AND removed_at IS NULL/, 'callback search');
  assert.match(read('services/callingRecall.js'), /FROM call_blocks b WHERE b\.phone_key = l\.phone_key AND b\.removed_at IS NULL/, 'Say Hi');
});

test('exit: callers never meet the cash check, everyone else still does', () => {
  const r = read('routes/calling.js');
  assert.match(r, /!isKing\(req\) && day\.kampalaHour\(\) >= 17 && !\(await calling\.isCallerSession\(req\.params\.id\)\) && !\(await day\.cashStatus\(\)\)\.done/);
  assert.equal(typeof require('../services/callingScreen').isCallerSession, 'function');
  const js = read('assets/calling-screen.js');
  assert.match(js, /openReport\(person, \{ exit: true \}\)/, 'exit goes to the summary');
  assert.match(js, /EXIT_TXT = \{\s*en:[\s\S]*lg:/, 'summary text in the screen languages');
  assert.match(js, /exitSummaryHtml\(r\)/);
});

test('no "King sees" wording is left in what callers read', () => {
  const sd = read('assets/staff-desk.js');
  const cs = read('assets/calling-screen.js');
  for (const bad of ['King can see this too', 'King has been told', 'King sees every skip', 'King will see this', 'Same numbers King sees', 'nudge (King sees it too)']) {
    assert.ok(!sd.includes(bad) && !cs.includes(bad), `still says: ${bad}`);
  }
  assert.match(sd, /short\)\. You can do it: start with the next call\./);
  // Browsers load the current screens (each later change bumps the version, so any date will do).
  assert.match(read('index.html'), /calling-screen\.js\?v=2026\d{4}-[a-z0-9-]+/);
  assert.match(read('index.html'), /staff-desk\.js\?v=2026\d{4}-[a-z0-9-]+/);
});

test('migration 280: backup table, rollback script, no phone numbers, unique number', () => {
  const dir = path.join(root, 'db', 'migrations');
  const files = fs.readdirSync(dir).filter((f) => /^280_/.test(f));
  assert.equal(files.length, 1, 'one migration 280');
  const sql = read(`db/migrations/${files[0]}`);
  assert.match(sql, /migration_280_call_blocks_backup/);
  assert.ok(fs.existsSync(path.join(root, 'scripts', 'rollback-280-calling-permanent-block-backfill.sql')));
  assert.ok(!/\b(?:\+?256)?7\d{8}\b/.test(sql.replace(/'\^\[0-9\]\{9\}\$'|'\^7000001'/g, '')), 'no phone numbers in the migration');
  assert.match(sql, /task_key IN \('new_agents', 'say_hi'\)/, 'Won\'t pay is not backfilled');
});

// ------------------------------------------------------------------ database --

async function cleanup(pg, persons, keys) {
  await pg.query('DELETE FROM call_session_events WHERE session_id IN (SELECT id FROM call_sessions WHERE person_key = ANY($1))', [persons]);
  await pg.query('DELETE FROM call_attempts WHERE person_key = ANY($1) OR phone_key = ANY($2)', [persons, keys]);
  await pg.query('DELETE FROM call_blocks WHERE phone_key = ANY($1)', [keys]);
  await pg.query('DELETE FROM call_sessions WHERE person_key = ANY($1)', [persons]);
  await pg.query('DELETE FROM outreach_list_numbers WHERE person_key = ANY($1)', [persons]);
  await pg.query('DELETE FROM agents WHERE phone = ANY($1)', [keys.map((k) => `+256${k}`)]).catch(() => null);
  await pg.query('DELETE FROM migration_280_call_blocks_backup WHERE phone_key = ANY($1)', [keys]).catch(() => null);
}

test('a rejected number appears in no queue for either caller, and only King lifting the block brings it back', dbOpt, async (t) => {
  const pg = require('../config/database');
  const c = require('../services/callingScreen');
  const persons = ['testcallera', 'testcallerb'];
  const k = () => '78' + String(Math.floor(1000000 + Math.random() * 8999999));
  const keys = [k(), k(), k()];
  await cleanup(pg, persons, keys);
  t.after(async () => { await cleanup(pg, persons, keys); });
  const today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
  const tasks = await c.loadTasks({ all: true });
  const wrapped = async (person, key, taskKey, outcome, hoursAgo, extraSql = '') => pg.query(
    `INSERT INTO call_sessions (person_key, task_key, started_at, last_heartbeat_at, device) VALUES ($1, $2, NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day', 'test') RETURNING id`, [person, taskKey])
    .then((s) => pg.query(
      `INSERT INTO call_attempts (session_id, person_key, task_key, phone, phone_key, full_name, source_kind, shown_at, tapped_at, wrapped_at, status, outcome, spoke ${extraSql ? ', callback_at' : ''})
       VALUES ($1, $2, $3, $4, $5, 'Test Person', 'list', NOW() - ($6 || ' hours')::interval, NOW() - ($6 || ' hours')::interval, NOW() - ($6 || ' hours')::interval, 'done', $7, true ${extraSql ? ', ' + extraSql : ''})`,
      [s.rows[0].id, person, taskKey, '+256' + key, key, String(hoursAgo), outcome]));
  await pg.query(`INSERT INTO outreach_list_numbers (person_key, list_day, full_name, phone, phone_key, accepted) VALUES ($1, $2, 'Test Person', $3, $4, true)`, [persons[0], today, '+256' + keys[0], keys[0]]);
  // keys[2] is also an approved agent whose renewal is overdue: the Payments queue offers it.
  await pg.query(`INSERT INTO agents (full_name, licence_number, phone, status, paid_until) VALUES ('Test Agent', $1, $2, 'approved', ($3::date - 3))`, ['T-' + keys[2], '+256' + keys[2], today]);
  await wrapped('testcallera', keys[1], 'new_agents', 'call_back', 72, "NOW() - INTERVAL '48 hours'");
  await wrapped('testcallera', keys[1], 'new_agents', 'rejected', 24);
  const queueKeys = async (person, key) => (await c.eligibleQueue(tasks.find((x) => x.key === key), person, { tasks })).map((r) => r.phone_key);
  assert.ok((await queueKeys(persons[0], 'new_agents')).includes(keys[0]), 'the fresh list number is offered');
  for (const person of persons) assert.ok((await queueKeys(person, 'payments')).includes(keys[2]), `${person}: Payments offers the overdue agent before any rejection`);
  for (const person of persons) assert.ok(!(await queueKeys(person, 'new_agents')).includes(keys[1]), `${person}: no callback behind a later rejection`);
  // Reject through the real wrap-up: the block is written.
  const s = (await c.startSession({ personKey: persons[0], taskKey: 'new_agents', isKing: true })).session;
  for (const key of [keys[0], keys[2]]) {
    const a = (await pg.query(
      `INSERT INTO call_attempts (session_id, person_key, task_key, phone, phone_key, full_name, source_kind, shown_at, tapped_at, status)
       VALUES ($1, $2, 'new_agents', $3, $4, 'Test Person', 'list', NOW(), NOW(), 'calling') RETURNING id`, [s.id, persons[0], '+256' + key, key])).rows[0];
    await c.wrapUp(a.id, { sessionId: s.id, outcome: 'rejected', note: 'Said they are not interested at all.' });
    const block = (await pg.query('SELECT reason, removed_at FROM call_blocks WHERE phone_key = $1', [key])).rows[0];
    assert.ok(block && block.removed_at === null && /^Not interested/.test(block.reason), 'a permanent block was written');
    for (const person of persons) {
      for (const taskKey of ['new_agents', 'payments', 'retention', 'say_hi']) {
        assert.ok(!(await queueKeys(person, taskKey)).includes(key), `${person}: ${taskKey} must not offer a rejected number`);
      }
    }
  }
  assert.equal((await c.blockedKeys([keys[2]])).has(keys[2]), true);
  // King lifts the block on the agent: Payments can offer them again (their new-agents rejection stays in new agents).
  await pg.query("UPDATE call_attempts SET shown_at = shown_at - INTERVAL '3 days', tapped_at = tapped_at - INTERVAL '3 days', wrapped_at = wrapped_at - INTERVAL '3 days' WHERE phone_key = $1", [keys[2]]);
  await c.unblockNumber(keys[2], { actor: 'king', note: 'test' });
  assert.equal((await c.blockedKeys([keys[2]])).has(keys[2]), false, 'the block is lifted');
  assert.ok((await queueKeys(persons[1], 'payments')).includes(keys[2]), 'back on Payments once King lifts it');
  assert.ok(!(await queueKeys(persons[1], 'new_agents')).includes(keys[2]));
});

test('an open scheduled promise is let through an automatic "not interested" block; do-not-contact never is', dbOpt, async (t) => {
  const pg = require('../config/database');
  const c = require('../services/callingScreen');
  const person = 'testcallera';
  const k = () => '79' + String(Math.floor(1000000 + Math.random() * 8999999));
  const keys = [k(), k()];
  await cleanup(pg, [person], keys);
  t.after(async () => { await cleanup(pg, [person], keys); });
  const sess = (await pg.query(`INSERT INTO call_sessions (person_key, task_key, started_at, last_heartbeat_at, device) VALUES ($1, 'payments', NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day', 'test') RETURNING id`, [person])).rows[0];
  const ins = (key, outcome, hours, cb) => pg.query(
    `INSERT INTO call_attempts (session_id, person_key, task_key, phone, phone_key, full_name, source_kind, shown_at, tapped_at, wrapped_at, status, outcome, spoke, callback_at)
     VALUES ($1, $2, 'payments', $3, $4, 'Test Person', 'agent', NOW() - ($5 || ' hours')::interval, NOW() - ($5 || ' hours')::interval, NOW() - ($5 || ' hours')::interval, 'done', $6, true, $7)`,
    [sess.id, person, '+256' + key, key, String(hours), outcome, cb]);
  await ins(keys[0], 'rejected', 72, null);
  await ins(keys[0], 'promised', 5, new Date(Date.now() + 20 * 3600000).toISOString());
  await ins(keys[1], 'rejected', 72, null);
  await ins(keys[1], 'promised', 5, new Date(Date.now() + 20 * 3600000).toISOString());
  await c.blockNumber(keys[0], { by: person, reason: 'Not interested: test' });
  await c.blockNumber(keys[1], { by: person, reason: 'Asked not to be called' });
  const blocked = await c.blockedKeys(keys);
  assert.equal(blocked.has(keys[0]), false, 'the promised follow-up stays');
  assert.equal(blocked.has(keys[1]), true, 'do-not-contact is never let through');
});

test('migration 280 blocks the rejected phones once, leaves Won\'t pay, promised and lifted ones, and rolls back', dbOpt, async (t) => {
  const pg = require('../config/database');
  const persons = ['testcallera'];
  const k = () => '76' + String(Math.floor(1000000 + Math.random() * 8999999));
  const [rej, wrong, wontPay, promised, lifted, sayHi, already] = [k(), k(), k(), k(), k(), k(), k()];
  const keys = [rej, wrong, wontPay, promised, lifted, sayHi, already];
  await cleanup(pg, persons, keys);
  await pg.query('DROP TABLE IF EXISTS migration_280_call_blocks_backup');
  t.after(async () => { await cleanup(pg, persons, keys); });
  const sess = (await pg.query(`INSERT INTO call_sessions (person_key, task_key, started_at, last_heartbeat_at, device) VALUES ('testcallera', 'new_agents', NOW() - INTERVAL '3 days', NOW() - INTERVAL '3 days', 'test') RETURNING id`)).rows[0];
  const ins = (key, taskKey, outcome, hours) => pg.query(
    `INSERT INTO call_attempts (session_id, person_key, task_key, phone, phone_key, full_name, source_kind, shown_at, tapped_at, wrapped_at, status, outcome, spoke)
     VALUES ($1, 'testcallera', $2, $3, $4, 'Test Person', 'list', NOW() - ($5 || ' hours')::interval, NOW() - ($5 || ' hours')::interval, NOW() - ($5 || ' hours')::interval, 'done', $6, true)`,
    [sess.id, taskKey, '+256' + key, key, String(hours), outcome]);
  await ins(rej, 'new_agents', 'rejected', 50);
  await ins(wrong, 'new_agents', 'wrong_number', 50);
  await ins(wontPay, 'payments', 'rejected', 50);
  await ins(promised, 'new_agents', 'rejected', 60); await ins(promised, 'payments', 'promised', 10);
  await ins(lifted, 'new_agents', 'rejected', 50);
  await ins(sayHi, 'say_hi', 'rejected', 50);
  await ins(already, 'new_agents', 'rejected', 50);
  await pg.query(`INSERT INTO call_blocks (phone_key, reason, blocked_by, removed_at, removed_by) VALUES ($1, 'x', 'staff', NOW(), 'king')`, [lifted]);
  await pg.query(`INSERT INTO call_blocks (phone_key, reason, blocked_by) VALUES ($1, 'Asked not to be called', 'staff')`, [already]);
  const sql = read('db/migrations/280_calling_permanent_block_backfill.sql');
  const client = await pg.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL app.migration_280_any_count = 'on'");
    await client.query(sql);
    const got = (await client.query('SELECT phone_key FROM call_blocks WHERE blocked_by = $1 AND phone_key = ANY($2)', ['migration_280', keys])).rows.map((r) => r.phone_key).sort();
    assert.deepEqual(got, [rej, sayHi, wrong].sort());
    const backup = (await client.query('SELECT count(*)::int AS n FROM migration_280_call_blocks_backup WHERE phone_key = ANY($1)', [keys])).rows[0].n;
    assert.equal(backup, 3, 'every added block is in the backup table');
    // Rollback script removes exactly those rows.
    await client.query(read('scripts/rollback-280-calling-permanent-block-backfill.sql').replace(/^BEGIN;|COMMIT;$/gm, ''));
    const left = (await client.query('SELECT phone_key FROM call_blocks WHERE blocked_by = $1 AND phone_key = ANY($2)', ['migration_280', keys])).rows;
    assert.equal(left.length, 0);
    assert.equal((await client.query('SELECT 1 FROM call_blocks WHERE phone_key = $1', [already])).rows.length, 1, 'an older block is untouched');
  } finally {
    await client.query('ROLLBACK').catch(() => null);
    client.release();
  }
});

test.after(async () => {
  if (!process.env.CALLING_SANDBOX_DB) return;
  const pg = require('../config/database');
  await Promise.allSettled([pg.pool.end(), pg.staffPool.end(), pg.backgroundPool.end()]);
});
