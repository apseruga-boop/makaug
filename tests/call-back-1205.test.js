'use strict';
// "Call back" + incoming-call list (Arthur, 5 Dec 2026). Public repo: obviously fake numbers only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const db = require('../config/database');
const sandbox = require('../services/callingSandbox');
const scripts = require('../services/callingScripts');
const cb = require('../services/callingCallBack');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const LANGS = ['ac', 'am', 'ar', 'en', 'lg', 'ny', 'rn', 'sm', 'sw'];
const KEY = '700000241'; const KEY2 = '700000242'; const FORT = '700000243'; const INP = '700000244'; const DNC = '700000245';
const SESSION = { id: 's1', person_key: 'ronald', task_key: 'new_agents', ended_at: null };
const TASK = { key: 'new_agents', name: 'Get new agents', queue_kind: 'new_agents', sort_order: 1, active: true, script_variants: ['cold_call'], checklist: [], outcomes: [], config: {} };

function withDb(handler, fn) {
  const orig = db.query; const calls = [];
  db.query = async (sql, params) => { calls.push({ sql, params }); const out = handler(sql, params, calls) || []; return { rows: out, rowCount: out.length }; };
  sandbox.clearCache();
  return Promise.resolve(fn(calls)).finally(() => { db.query = orig; sandbox.clearCache(); });
}
// Rows for describe(): who each number is, last call, WhatsApp, blocks, open numbers.
const world = (o = {}) => (sql) => {
  if (/INSERT INTO call_attempts/.test(sql)) return o.clash ? [] : [{ id: 'a1' }];
  if (/FROM call_sessions/.test(sql)) return [{ ...SESSION, ...(o.session || {}) }];
  if (/FROM call_tasks/.test(sql)) return [TASK];
  if (/^SELECT person_key FROM calling_sandbox_people$/.test(sql)) return o.sandbox ? [{ person_key: 'ronald' }] : [];
  if (/FROM agents WHERE RIGHT/.test(sql)) return [{ k: KEY, full_name: 'Jevic properties.' }];
  if (/FROM agent_prospects WHERE phone_key = ANY\(\$1\) AND COALESCE/.test(sql)) return [{ k: FORT, full_name: 'Fortune' }];
  if (/FROM contacts WHERE phone_key = ANY/.test(sql)) return [{ k: KEY2, full_name: 'Kisakye' }];
  if (/SELECT DISTINCT ON \(phone_key\) phone_key AS k, full_name/.test(sql)) return [];
  if (/AS k, person_key, task_key, outcome, direction/.test(sql)) return [{ k: KEY, person_key: 'ronald', task_key: 'new_agents', outcome: 'interested', direction: 'outbound', at: '2026-12-02T13:44:00Z' }];
  if (/FROM whatsapp_messages WHERE RIGHT\(regexp_replace\(user_phone, '\\D', '', 'g'\), 9\) = ANY/.test(sql)) return [{ k: KEY, first_in: '2026-12-02T22:18:00Z', last_in: '2026-12-05T06:19:00Z' }];
  if (/FROM call_blocks WHERE phone_key = ANY/.test(sql)) return o.blocked ? [{ k: KEY, reason: 'asked' }] : [{ k: DNC, reason: 'asked' }];
  if (/do_not_contact IS TRUE/.test(sql)) return [];
  if (/marketing_consent_wording_version/.test(sql)) return [{ k: INP }];
  if (/status IN \('shown', 'calling'\)/.test(sql) && /person_key FROM call_attempts WHERE phone_key = ANY/.test(sql)) return o.open ? [{ k: KEY, person_key: o.open }] : [];
  if (/SELECT id FROM call_attempts WHERE session_id = \$1 AND status = 'calling'/.test(sql)) return o.calling ? [{ id: 'x' }] : [];
  if (o.search && /SELECT k FROM \(/.test(sql)) return o.search.map((k) => ({ k }));
  return [];
};

test('every word of Call back is in all 9 languages, and every key the screen uses exists', () => {
  assert.deepEqual(Object.keys(scripts.CALLBACK_TEXT).sort(), LANGS);
  const keys = Object.keys(scripts.CALLBACK_TEXT.en);
  for (const l of LANGS) {
    assert.deepEqual(Object.keys(scripts.CALLBACK_TEXT[l]), keys, l);
    for (const [k, v] of Object.entries(scripts.CALLBACK_TEXT[l])) {
      assert.ok(String(v).trim().length > 0, `${l}.${k}`);
      for (const ph of (scripts.CALLBACK_TEXT.en[k].match(/\{\w+\}/g) || [])) assert.ok(String(v).includes(ph), `${l}.${k} keeps ${ph}`);
    }
  }
  const js = read('assets/calling-screen.js');
  const used = new Set([...js.matchAll(/cbT\('(\w+)'/g)].map((m) => m[1]).filter((k) => !k.endsWith('_')));
  for (const k of used) assert.ok(keys.includes(k), `cbT('${k}') has text`);
  assert.match(read('services/callingScreen.js'), /callback_text: scripts\.CALLBACK_TEXT/);
});

test('a ref hides the number, round-trips, and a tampered ref is refused', () => {
  const ref = cb.encodeRef(KEY);
  assert.ok(!ref.includes(KEY));
  assert.equal(cb.decodeRef(ref), KEY);
  assert.equal(cb.decodeRef(ref.slice(0, -2) + 'AA'), '');
  assert.equal(cb.decodeRef('x'), '');
  assert.equal(cb.decodeRef(''), '');
});

test('search by last 3 digits or name: masked, Fortune and in-person users never shown, DNC has no Call back', async () => {
  await withDb(world({ search: [KEY, KEY2, FORT, INP, DNC] }), async () => {
    const r = await cb.searchPeople('241', { personKey: 'ronald' });
    const all = JSON.stringify(r);
    for (const k of [KEY, KEY2, FORT, INP, DNC]) assert.ok(!all.includes(k), 'no full number in the response');
    const names = r.results.map((x) => x.name);
    assert.ok(names.includes('Jevic properties. (agent)'));
    assert.ok(!names.includes('Fortune'), 'Fortune left alone');
    assert.equal(r.results.length, 2, 'only Jevic and Kisakye; Fortune and the in-person user are gone, the DNC number has no name or record');
    const jev = r.results.find((x) => x.name.startsWith('Jevic'));
    assert.equal(jev.phone, '•••241'); assert.equal(jev.can_call, true);
    assert.equal(jev.last_call.outcome, 'interested'); assert.ok(jev.said_hi_at);
    assert.equal(cb.decodeRef(jev.ref), KEY);
  });
  await withDb(world({ search: [KEY], blocked: true }), async () => {
    const r = await cb.searchPeople('jevic', { personKey: 'ronald' });
    assert.equal(r.results[0].can_call, false); assert.equal(r.results[0].why, 'dnc');
  });
  await withDb(world({ search: [KEY], open: 'harriet' }), async () => {
    assert.equal((await cb.searchPeople('241', { personKey: 'ronald' })).results[0].why, 'busy');
  });
  await withDb(world(), async (calls) => {
    assert.deepEqual((await cb.searchPeople('a', { personKey: 'ronald' })).results, []);
    assert.deepEqual((await cb.searchPeople('12', { personKey: 'ronald' })).results, []);
    assert.equal(calls.filter((c) => /SELECT k FROM \(/.test(c.sql)).length, 0, 'too short: no query');
  });
  await withDb(world({ sandbox: true, search: [KEY] }), async () => {
    assert.deepEqual((await cb.searchPeople('241', { personKey: 'ronald' })).results, [], 'practice logins never see real people');
  });
});

test('call back puts the person on the screen whatever the queue says; the blocks hold', async () => {
  const ref = cb.encodeRef(KEY);
  await withDb(world(), async (calls) => {
    const r = await cb.callBack('s1', { ref });
    assert.equal(r.attempt_id, 'a1');
    const ins = calls.find((c) => /INSERT INTO call_attempts/.test(c.sql));
    assert.match(ins.sql, /'callback_search'/);
    assert.equal(ins.params[4], KEY); assert.equal(ins.params[3], '+256' + KEY);
    assert.equal(ins.params[5], 'Jevic properties.');
    assert.ok(!calls.some((c) => /called_today|eligib/i.test(c.sql)), 'no queue rules');
    assert.ok(calls.some((c) => /SET status = 'released'/.test(c.sql)), 'the number he was shown goes back');
  });
  const refuse = async (o, code, args = { ref }) => withDb(world(o), async () => {
    await assert.rejects(() => cb.callBack('s1', args), (e) => { assert.equal(e.code, code); assert.equal(e.status, args.ref === '' ? 400 : 409); return true; });
  });
  await refuse({ blocked: true }, 'dnc');
  await refuse({ open: 'harriet' }, 'busy');
  await refuse({ calling: true }, 'wrapup');
  await refuse({ clash: true }, 'busy');
  await refuse({ sandbox: true }, 'practice');
  await withDb(world(), async () => {
    await assert.rejects(() => cb.callBack('s1', { ref: cb.encodeRef(FORT) }), (e) => e.code === 'not_allowed');
    await assert.rejects(() => cb.callBack('s1', { ref: cb.encodeRef(INP) }), (e) => e.code === 'not_allowed');
    await assert.rejects(() => cb.callBack('s1', { ref: 'garbage' }), (e) => e.code === 'not_found');
  });
});

test('the WhatsApp popup uses the same action: wa_ref resolves to the number on the server', async () => {
  await withDb((sql, p) => (/SELECT user_phone FROM whatsapp_messages WHERE id/.test(sql) ? [{ user_phone: '+256' + KEY }] : world()(sql, p)), async (calls) => {
    const r = await cb.callBack('s1', { waRef: 'msg-1' });
    assert.equal(r.attempt_id, 'a1');
    assert.equal(calls.find((c) => /INSERT INTO call_attempts/.test(c.sql)).params[4], KEY);
  });
});

test('recent: incoming calls, who is waiting on a WhatsApp reply (3 days, no call since), and recent numbers', async () => {
  const NOW = new Date('2026-12-05T08:00:00Z');
  const h = (sql, p) => {
    if (/direction = 'inbound' AND status IN/.test(sql)) return [{ k: KEY2, full_name: 'Kisakye', person_key: 'ronald', outcome: 'interested', status: 'done', talk_s: 120, at: '2026-12-04T09:00:00Z' }];
    if (/MAX\(created_at\) AS last_in/.test(sql)) return [{ k: KEY, last_in: '2026-12-05T06:19:00Z', n: 5 }, { k: KEY2, last_in: '2026-12-01T06:19:00Z', n: 2 }];
    if (/WHERE phone_key = ANY\(\$1\) AND status = 'done' ORDER BY/.test(sql)) return [{ k: KEY2, at: '2026-12-04T09:00:00Z' }];
    if (/status = 'done' AND phone_key ~/.test(sql)) return [{ k: KEY, at: '2026-12-02T13:44:00Z' }];
    return world()(sql, p);
  };
  await withDb(h, async () => {
    const d = await cb.recent('ronald', { now: NOW });
    assert.equal(d.incoming.length, 1); assert.equal(d.incoming[0].name, 'Kisakye'); assert.equal(d.incoming[0].phone, '•••242');
    const jev = d.waiting.find((w) => w.phone === '•••241');
    assert.equal(jev.unanswered, true, 'wrote after we last called');
    assert.equal(d.waiting.find((w) => w.phone === '•••242').unanswered, false, 'older than 3 days');
    assert.equal(d.waiting_count, 1);
    assert.ok(d.recent.length >= 2);
    for (const k of [KEY, KEY2]) assert.ok(!JSON.stringify(d).includes(k), 'no number in the lists');
  });
});

test('wiring: routes, staff allowlist, the button and badge, Add a number, the Incoming call box', () => {
  const route = read('routes/calling.js');
  assert.match(route, /router\.get\('\/calling\/callback\/search'/);
  assert.match(route, /router\.get\('\/calling\/callback\/recent'/);
  assert.match(route, /router\.post\('\/calling\/sessions\/:id\/callback'/);
  assert.match(route, /callBack\.decodeRef\(req\.body\.ref\)/, 'incoming call can start from a picked ref');
  const staff = require('../utils/staffSharedKingTools');
  const fn = staff.isStaffSharedKingTool || staff.isAllowed || Object.values(staff).find((v) => typeof v === 'function');
  assert.match(read('utils/staffSharedKingTools.js'), /callback\/search/);
  assert.match(read('utils/staffSharedKingTools.js'), /\|inbound\|callback\)\$/);
  assert.ok(fn);
  const js = read('assets/calling-screen.js');
  assert.match(js, /data-mkc-callback/); assert.match(js, /mkc-cbbadge/);
  assert.match(js, /cbCallBack\(\{ wa_ref: ref \}/, '"Call this person now" no longer goes through the queue rules');
  assert.ok(!/claim\('whatsapp', ref\)/.test(js));
  assert.match(js, /data-cb-exists/, 'Add a number shows Call back for a known number');
  assert.match(js, /ref: fromRef \|\| undefined/);
  assert.match(js, /cbErr\(e\)/, 'a refusal is shown in the popup, not a toast that disappears');
  assert.ok(!/whatsapp.*send/i.test(read('services/callingCallBack.js').replace(/Nothing here sends[^.]*\./, '')), 'calls only');
});
