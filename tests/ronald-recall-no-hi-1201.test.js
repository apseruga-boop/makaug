'use strict';
// Re-call loop (Arthur, 1 Dec 2026): a yes with no Hi on WhatsApp comes back 24 hours after the call.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const db = require('../config/database');
const recall = require('../services/callingRecall');
const calling = require('../services/callingScreen');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const H = 3600000;
const NOW = new Date('2026-12-01T10:00:00+03:00');
const ago = (h) => new Date(NOW.getTime() - h * H).toISOString();

function withDb(handler, fn) {
  const orig = db.query;
  const calls = [];
  db.query = async (sql, params) => { calls.push({ sql, params }); const out = handler(sql, params) || []; return Array.isArray(out) ? { rows: out, rowCount: out.length } : out; };
  return Promise.resolve(fn(calls)).finally(() => { db.query = orig; });
}

test('recallDueAt: yes outcomes only, 24 hours after the call, never once they said Hi', () => {
  assert.equal(recall.recallDueAt({ outcome: 'interested', at: ago(30) }, false).toISOString(), new Date(NOW.getTime() - 6 * H).toISOString());
  for (const o of ['interested', 'will_list', 'promised', 'signed_up']) assert.ok(recall.recallDueAt({ outcome: o, at: ago(1) }, false));
  for (const o of ['rejected', 'call_back', 'no_answer', 'do_not_contact']) assert.equal(recall.recallDueAt({ outcome: o, at: ago(30) }, false), null);
  assert.equal(recall.recallDueAt({ outcome: 'interested', at: ago(30) }, true), null);
});

test('recallBoard: said Hi after the call vs not; due after 24h; WhatsApp is only read', async () => {
  const latest = [
    { id: 'a1', phone_key: '700000111', phone: '+256700000111', full_name: 'Amos', person_key: 'ronald', task_key: 'new_agents', outcome: 'interested', at: ago(30) },
    { id: 'a2', phone_key: '700000222', phone: '+256700000222', full_name: 'Betty', person_key: 'ronald', task_key: 'new_agents', outcome: 'promised', at: ago(5) },
    { id: 'a3', phone_key: '700000333', phone: '+256700000333', full_name: 'Carol', person_key: 'ronald', task_key: 'new_agents', outcome: 'interested', at: ago(40) }
  ];
  // 17 Dec 2026: a yes to listing is done by their first property (Carol's came 20 hours ago);
  // a payment promise by any WhatsApp message since the call (Betty's Hi came before it).
  await withDb((sql) => {
    if (/FROM call_attempts/.test(sql)) return latest;
    if (/WITH nums AS/.test(sql)) return [{ k: '700000333', at: ago(20), n: 1, ats: [ago(20)] }];
    return [{ k: '700000333', at: ago(20) }, { k: '700000222', at: ago(50) }];
  }, async (calls) => {
    const b = await recall.recallBoard('ronald', { now: NOW });
    assert.deepEqual(b.sent.map((x) => x.full_name), ['Carol']);
    assert.deepEqual(b.waiting.map((x) => x.full_name), ['Amos', 'Betty'], 'a Hi from before the call does not count');
    assert.deepEqual(b.due.map((x) => x.full_name), ['Amos']);
    assert.equal(calls.length, 4, 'latest calls, WhatsApp, their properties, re-calls done today (daily cap)');
    assert.match(calls[1].sql, /FROM whatsapp_messages WHERE direction = 'inbound'/);
    assert.match(calls[2].sql, /WITH nums AS/);
    for (const c of calls) assert.doesNotMatch(c.sql, /INSERT|UPDATE|DELETE/i);
    const pub = recall.publicBoard(b);
    assert.deepEqual(pub.counts, { sent: 1, waiting: 2, due: 1, cap: 50, done_today: 0 });
    assert.equal(pub.waiting[0].phone_tail, '•••111');
    assert.ok(!JSON.stringify(pub).includes('700000111'), 'no full numbers on the home page');
  });
  await withDb(() => [], async (calls) => {
    assert.deepEqual((await recall.recallBoard('', { now: NOW })).due, []);
    assert.equal(calls.length, 0);
  });
});

test('eligibility: a due re-call beats a later follow-up date; not before 24 hours; not other outcomes', () => {
  const task = { key: 'new_agents', queue_kind: 'new_agents' };
  const hist = (h, outcome = 'interested') => [{ status: 'done', task_key: 'new_agents', outcome, wrapped_at: ago(h), shown_at: ago(h), callback_at: new Date(NOW.getTime() + 72 * H).toISOString() }];
  assert.deepEqual(calling.eligibility(hist(30), task, { now: NOW, recall: true }), { ok: true, kind: 'callback' });
  assert.equal(calling.eligibility(hist(30), task, { now: NOW }).ok, false, 'without the re-call flag the later date holds');
  assert.equal(calling.eligibility(hist(10), task, { now: NOW, recall: true }).ok, false);
  assert.equal(calling.eligibility(hist(30, 'rejected'), task, { now: NOW, recall: true }).ok, false);
});

test('home shows who sent their properties vs not, last 3 digits only, no sending', () => {
  const sd = read('assets/staff-desk.js');
  assert.match(sd, /data-sd-recall/);
  assert.match(sd, /Said yes and came back to us/);
  assert.match(sd, /Said yes, no properties yet/);
  assert.match(read('services/staffDesk.js'), /recall: await recallLib\.recallBoard\(pk, \{ now \}\)\.then\(recallLib\.publicBoard\)/);
  const src = read('services/callingRecall.js');
  assert.doesNotMatch(src, /wa\.me|sendMessage|sendText|\/send-sms|INSERT INTO/i);
});
