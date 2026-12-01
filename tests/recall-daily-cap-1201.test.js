'use strict';
// Arthur, 1 Dec 2026 06:19 UK: "Cap re-calls at 50 a day, oldest yes first". Fake numbers only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const recall = require('../services/callingRecall');
const db = require('../config/database');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const NOW = new Date('2026-12-01T06:30:00Z'); // 09:30 Kampala
const H = 3600000;
const ago = (h) => new Date(NOW.getTime() - h * H).toISOString();

function withDb(handler, fn) {
  const orig = db.query;
  const calls = [];
  db.query = async (sql, params) => { calls.push({ sql, params }); const out = handler(sql, params) || []; return { rows: out, rowCount: out.length }; };
  return Promise.resolve(fn(calls)).finally(() => { db.query = orig; });
}

const people = (count) => Array.from({ length: count }, (_, i) => ({
  id: `a${i}`, phone_key: String(700000000 + i), phone: `+256${700000000 + i}`, full_name: `P${i}`, person_key: 'ronald', task_key: 'new_agents', outcome: 'interested', at: ago(30 + i)
}));

test('cap: env-tunable, default 50, 0 allowed, junk falls back to 50', () => {
  assert.equal(recall.recallDailyCap({}), 50);
  assert.equal(recall.recallDailyCap({ RECALL_DAILY_CAP: '30' }), 30);
  assert.equal(recall.recallDailyCap({ RECALL_DAILY_CAP: '0' }), 0);
  assert.equal(recall.recallDailyCap({ RECALL_DAILY_CAP: 'lots' }), 50);
  assert.equal(recall.recallDailyCap({ RECALL_DAILY_CAP: '-4' }), 50);
});

test('oldest yes first; re-calls done today use up the cap; the rest roll over', () => {
  const due = [{ called_at: ago(30), n: 'new' }, { called_at: ago(100), n: 'old' }, { called_at: ago(50), n: 'mid' }];
  assert.deepEqual(recall.applyDailyCap(due, { cap: 2 }).due.map((x) => x.n), ['old', 'mid']);
  assert.deepEqual(recall.applyDailyCap(due, { cap: 2 }).rolled.map((x) => x.n), ['new']);
  assert.deepEqual(recall.applyDailyCap(due, { cap: 2, doneToday: 1 }).due.map((x) => x.n), ['old']);
  assert.equal(recall.applyDailyCap(due, { cap: 2, doneToday: 5 }).due.length, 0);
});

test('a day is a Kampala day', () => {
  assert.equal(recall.kampalaDayStart(new Date('2026-12-01T06:30:00Z')).toISOString(), '2026-11-30T21:00:00.000Z');
  assert.equal(recall.kampalaDayStart(new Date('2026-11-30T21:30:00Z')).toISOString(), '2026-11-30T21:00:00.000Z');
  assert.equal(recall.kampalaDayStart(new Date('2026-11-30T20:59:00Z')).toISOString(), '2026-11-29T21:00:00.000Z');
});

test('recallBoard: 112 due, 7 re-calls done today -> 43 on screen (oldest first), 69 roll over; Home counts match', async () => {
  const latest = people(112);
  await withDb((sql) => {
    if (/COUNT\(DISTINCT phone_key\)/.test(sql)) return [{ n: 7 }];
    if (/FROM call_attempts/.test(sql)) return latest;
    return [];
  }, async (calls) => {
    const b = await recall.recallBoard('ronald', { now: NOW });
    assert.equal(b.due.length, 43);
    assert.equal(b.due[0].full_name, 'P111', 'oldest yes first');
    assert.equal(b.rolled_over.length, 69);
    assert.ok(b.rolled_over.every((x) => x.due === false && x.rolled_over === true));
    assert.equal(b.waiting.filter((x) => x.due).length, 43, 'the Home list marks only the capped ones as on screen now');
    const countSql = calls.find((c) => /COUNT\(DISTINCT phone_key\)/.test(c.sql));
    assert.equal(countSql.params[1], 'Re-call ·%');
    assert.equal(new Date(countSql.params[2]).toISOString(), '2026-11-30T21:00:00.000Z');
    for (const c of calls) assert.doesNotMatch(c.sql, /INSERT|UPDATE|DELETE/i);
    assert.deepEqual(recall.publicBoard(b).counts, { said_hi: 0, waiting: 112, due: 43, rolled_over: 69, cap: 50, done_today: 7 });
  });
});

test('screen queue uses the capped list and the label the done-today count looks for', () => {
  const src = read('services/callingScreen.js');
  assert.match(src, /recallLib\.recallBoard\(personKey, \{ now \}\)\)\.due/);
  assert.match(src, /source_label: `\$\{recallLib\.RECALL_LABEL_PREFIX\} said/);
  const sd = read('assets/staff-desk.js');
  assert.match(sd, /Said yes and said Hi \(' \+ n\(r\.counts\.said_hi\) \+ '\)/, 'said-Hi card unchanged');
  assert.match(sd, /re-calls a day, oldest first/);
  assert.match(read('index.html'), /staff-desk\.js\?v=20261201-recallcap1/);
});
