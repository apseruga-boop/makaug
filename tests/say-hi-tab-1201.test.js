'use strict';
// "Ask to say Hi" tab (Arthur, 1 Dec 2026 14:41 UK). Public repo: obviously fake numbers only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const db = require('../config/database');
const calling = require('../services/callingScreen');
const scripts = require('../services/callingScripts');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const NOW = new Date('2026-12-01T11:00:00Z'); // 14:00 Kampala
const H = 3600000;
const ago = (h) => new Date(NOW.getTime() - h * H).toISOString();
const SAY_HI = { key: 'say_hi', queue_kind: 'say_hi', config: { max_no_answer: 3, park_days: 7 } };
const NEW = { key: 'new_agents', queue_kind: 'new_agents', config: {} };
const done = (h, outcome, extra = {}) => ({ status: 'done', task_key: 'new_agents', outcome, wrapped_at: ago(h), shown_at: ago(h), ...extra });

function withDb(handler, fn) {
  const orig = db.query;
  const calls = [];
  db.query = async (sql, params) => { calls.push({ sql, params }); const out = handler(sql, params) || []; return { rows: out, rowCount: out.length }; };
  return Promise.resolve(fn(calls)).finally(() => { db.query = orig; });
}

test('the tab name and the ask are in all 9 site languages; the script opens warmly', () => {
  for (const kind of ['label', 'hint', 'ask']) {
    assert.deepEqual(Object.keys(scripts.SAY_HI[kind]).sort(), ['ac', 'am', 'ar', 'en', 'lg', 'ny', 'rn', 'sm', 'sw'], kind);
    for (const v of Object.values(scripts.SAY_HI[kind])) assert.ok(String(v).trim().length > 4);
  }
  // 17 Dec 2026: the tab asks for their properties, not a Hi (tests/send-properties-1217.test.js).
  assert.equal(scripts.SAY_HI.label.en, 'Ask to send properties');
  for (const v of Object.values(scripts.SAY_HI.ask)) { assert.match(v, /\{name\}/); assert.match(v, /0780 863 394/); }
  const en = scripts.VARIANTS.say_hi.en;
  assert.match(en[0][1], /^Hi \{name\}, how are you doing\? Hope you're well!/);
  assert.ok(en.some((st) => st[2] === 'hello' && /send your properties on WhatsApp to makaug/.test(st[1])));
  assert.equal(en.filter((st) => st[2] === 'hello').length, 1, 'no second must-ask added');
  assert.ok(scripts.CLOSE_CHECKS.say_hi.includes(scripts.PROPS_CHECK));
});

test('eligibility: a yes 24h+ ago with no Hi (any task) is on the tab; no-answer and parking rules hold', () => {
  const e = (h, o) => calling.eligibility(h, SAY_HI, { now: NOW, recall: true, ...o });
  assert.deepEqual(e([done(30, 'interested')]), { ok: true, kind: 'callback' });
  assert.deepEqual(e([done(30, 'promised', { task_key: 'payments' })]), { ok: true, kind: 'callback' });
  assert.equal(e([done(10, 'interested')]).ok, false, 'not before 24 hours');
  assert.equal(e([done(30, 'interested')], { recall: false }).ok, false, 'only people on the re-call board');
  assert.equal(e([done(2, 'no_answer', { task_key: 'say_hi' }), done(50, 'interested')]).why, 'no_answer_24h');
  assert.deepEqual(e([done(30, 'no_answer', { task_key: 'say_hi' }), done(60, 'interested')]), { ok: true, kind: 'callback' }, 'a no-answer does not end it');
  assert.equal(e([done(26, 'no_answer', { task_key: 'say_hi' }), done(51, 'no_answer', { task_key: 'say_hi' }), done(76, 'no_answer', { task_key: 'say_hi' }), done(100, 'interested')]).why, 'parked_no_answer');
  assert.deepEqual(e([done(30, 'promised', { task_key: 'say_hi' })]), { ok: true, kind: 'callback' }, 'will send Hi later comes back');
  assert.equal(e([done(30, 'said_hi', { task_key: 'say_hi' })]).ok, false);
  assert.equal(e([done(30, 'rejected', { task_key: 'say_hi' })]).ok, false);
  assert.equal(e([done(30, 'wrong_number')]).why, 'do_not_contact');
  assert.deepEqual(e([done(30, 'call_back', { task_key: 'say_hi', callback_at: ago(1) })], { recall: false }), { ok: true, kind: 'callback' });
  assert.equal(e([done(30, 'call_back', { task_key: 'say_hi', callback_at: ago(-5) })], { recall: false }).why, 'callback_later');
  assert.equal(e([]).ok, false, 'never a fresh number');
  assert.equal(e([done(3, 'interested')], {}).why, 'called_today');
});

function fakeDb(sql) {
  if (/WITH mine AS/.test(sql)) return [
    { id: 'a1', phone_key: '700000901', phone: '+256700000901', full_name: 'Amos', person_key: 'p1', task_key: 'new_agents', outcome: 'interested', at: ago(30) },
    { id: 'a2', phone_key: '700000902', phone: '+256700000902', full_name: 'Betty', person_key: 'p1', task_key: 'new_agents', outcome: 'promised', at: ago(80) },
    { id: 'a3', phone_key: '700000903', phone: '+256700000903', full_name: 'Fortune', person_key: 'p1', task_key: 'new_agents', outcome: 'interested', at: ago(40) }
  ];
  if (/FROM whatsapp_messages/.test(sql)) return [];
  if (/COUNT\(DISTINCT phone_key\)/.test(sql)) return [{ n: 0 }];
  if (/callback_at IS NOT NULL AND a\.callback_at <= NOW\(\)/.test(sql)) return [
    { phone_key: '700000901', phone: '+256700000901', full_name: 'Amos', person_key: 'p1', callback_at: ago(1), outcome: 'interested', task_key: 'new_agents' },
    { phone_key: '700000904', phone: '+256700000904', full_name: 'Cathy', person_key: 'p1', callback_at: ago(1), outcome: 'call_back', task_key: 'new_agents' }
  ];
  if (/FROM outreach_list_numbers/.test(sql)) return [
    { id: 'l1', full_name: 'Betty', phone: '+256700000902', phone_key: '700000902', list_day: '2026-11-28' },
    { id: 'l2', full_name: 'Dan', phone: '+256700000905', phone_key: '700000905', list_day: '2026-12-01' }
  ];
  return [];
}

test('say_hi queue: only the yes-no-Hi people, oldest yes first, never Fortune; Get new agents leaves them out (no double count)', async () => {
  await withDb(fakeDb, async () => {
    const hi = await calling._rawCandidates(SAY_HI, 'p1', { today: '2026-12-01' });
    assert.deepEqual(hi.map((c) => c.full_name), ['Betty', 'Amos']);
    assert.ok(hi.every((c) => c.recall && c.callback));
    const fresh = await calling._rawCandidates(NEW, 'p1', { today: '2026-12-01' });
    assert.deepEqual(fresh.map((c) => c.full_name), ['Cathy', 'Dan'], 'say-Hi people are not in Get new agents');
  });
});

test('the tab list shows names and the last 3 digits only', () => {
  const src = read('services/callingScreen.js');
  assert.match(src, /phone_tail: maskPhoneLast3\(c\.phone\)/);
  assert.match(read('routes/calling.js'), /router\.get\('\/calling\/say-hi'/);
  assert.match(read('utils/staffSharedKingTools.js'), /'\/calling\/say-hi'/);
});

test('migration adds the task row only; rollback switches it off or removes it', () => {
  const sql = read('db/migrations/267_say_hi_call_task.sql');
  const rb = read('scripts/rollback-267-say-hi-call-task.sql');
  assert.match(sql, /INSERT INTO call_tasks/);
  assert.match(sql, /'say_hi',\s*'Ask to say Hi'/);
  assert.match(sql, /ON CONFLICT \(key\) DO NOTHING/);
  assert.doesNotMatch(sql, /UPDATE |DELETE /i);
  for (const k of ['no_answer', 'said_hi', 'promised', 'call_back', 'rejected', 'do_not_contact', 'wrong_number']) assert.match(sql, new RegExp(`"key":"${k}"`));
  assert.match(rb, /SET active = FALSE/);
  assert.match(rb, /DELETE FROM call_tasks/);
});

test('screen: the tab with its count, the list, the 9-language ask; nothing is sent', () => {
  const cs = read('assets/calling-screen.js');
  assert.match(cs, /t\.key === 'say_hi' \? '👋 ' : ''/);
  assert.match(cs, /function sayHiListHtml/);
  assert.match(cs, /data-mkc-sayhi-langs/);
  assert.match(read('index.html'), /calling-screen\.js\?v=2026\d{4}/);
  for (const f of ['services/callingRecall.js', 'services/callingScripts.js']) assert.doesNotMatch(read(f), /sendMessage|sendText|\/send-sms|wa\.me\//);
  for (const f of ['services/callingScripts.js', 'db/migrations/267_say_hi_call_task.sql', 'tests/say-hi-tab-1201.test.js']) {
    const body = read(f).replace(/0780 863 394|\+256780863394|7000009\d\d/g, '');
    assert.doesNotMatch(body, /\+?256\d{9}|\b07\d{8}\b/, f);
  }
});
