'use strict';
// Arthur, 1 Dec 2026 06:19 UK: "Cap re-calls at 50 a day, oldest yes first"; since 14:41 the 50 is the
// day's aim on the Ask to say Hi tab, which lists everyone due. Fake numbers only.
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

test('daily aim: env-tunable, default 50, 0 allowed, junk falls back to 50', () => {
  assert.equal(recall.recallDailyCap({}), 50);
  assert.equal(recall.recallDailyCap({ RECALL_DAILY_CAP: '30' }), 30);
  assert.equal(recall.recallDailyCap({ RECALL_DAILY_CAP: '0' }), 0);
  assert.equal(recall.recallDailyCap({ RECALL_DAILY_CAP: 'lots' }), 50);
  assert.equal(recall.recallDailyCap({ RECALL_DAILY_CAP: '-4' }), 50);
});

test('oldest yes first', () => {
  const due = [{ called_at: ago(30), n: 'new' }, { called_at: ago(100), n: 'old' }, { called_at: ago(50), n: 'mid' }];
  assert.deepEqual(recall.oldestFirst(due).map((x) => x.n), ['old', 'mid', 'new']);
});

test('a day is a Kampala day', () => {
  assert.equal(recall.kampalaDayStart(new Date('2026-12-01T06:30:00Z')).toISOString(), '2026-11-30T21:00:00.000Z');
  assert.equal(recall.kampalaDayStart(new Date('2026-11-30T21:30:00Z')).toISOString(), '2026-11-30T21:00:00.000Z');
  assert.equal(recall.kampalaDayStart(new Date('2026-11-30T20:59:00Z')).toISOString(), '2026-11-29T21:00:00.000Z');
});

test('recallBoard: all 112 due are listed (the 50 is the day\'s aim on the Ask to say Hi tab), oldest first; Home counts match', async () => {
  const latest = people(112);
  await withDb((sql) => {
    if (/COUNT\(DISTINCT phone_key\)/.test(sql)) return [{ n: 7 }];
    if (/FROM call_attempts/.test(sql)) return latest;
    return [];
  }, async (calls) => {
    const b = await recall.recallBoard('ronald', { now: NOW });
    assert.equal(b.due.length, 112);
    assert.equal(b.due[0].full_name, 'P111', 'oldest yes first');
    const countSql = calls.find((c) => /COUNT\(DISTINCT phone_key\)/.test(c.sql));
    assert.equal(countSql.params[1], 'Re-call ·%');
    assert.equal(countSql.params[3], 'say_hi');
    assert.equal(new Date(countSql.params[2]).toISOString(), '2026-11-30T21:00:00.000Z');
    for (const c of calls) assert.doesNotMatch(c.sql, /INSERT|UPDATE|DELETE/i);
    assert.deepEqual(recall.publicBoard(b).counts, { sent: 0, waiting: 112, due: 112, cap: 50, done_today: 7 });
  });
});

test('screen queue uses the capped list and the label the done-today count looks for', () => {
  const src = read('services/callingScreen.js');
  assert.match(src, /recallLib\.recallBoard\(personKey, \{ now \}\)\)\.due/);
  assert.match(src, /source_label: `\$\{recallLib\.RECALL_LABEL_PREFIX\} said/);
  const sd = read('assets/staff-desk.js');
  // 17 Dec 2026: a yes to listing is done by their first property (tests/send-properties-1217.test.js).
  assert.match(sd, /Said yes and came back to us \(' \+ n\(r\.counts\.sent\) \+ '\)/);
  assert.match(sd, /Ask to send properties tab of your calling screen, oldest yes first/);
  assert.match(read('index.html'), /staff-desk\.js\?v=2026\d{4}-[a-z0-9]+/);
});
