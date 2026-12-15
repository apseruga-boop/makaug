'use strict';
/**
 * Staff desk phone eye (15 Dec 2026): Ronald and Zam could only see the last 3
 * digits of the people to call back to chase payment. The desk lists stay
 * masked; an eye shows one number for 10 seconds, logged. All names and
 * numbers here are made up.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const db = require('../config/database');
const reveal = require('../services/staffDeskPhoneReveal');
const { isStaffSharedKingTool } = require('../utils/staffSharedKingTools');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
test.after(async () => { try { await db.pool.end(); } catch (_) {} });

const ATTEMPT = 'cccccccc-0000-4000-8000-0000000000a1';
const AGENT = 'bbbbbbbb-0000-4000-8000-0000000000a1';

async function withDb(handler, fn) {
  const orig = db.query; const seen = [];
  db.query = async (sql, params) => { seen.push({ sql: String(sql), params }); return { rows: (await handler(String(sql), params)) || [] }; };
  try { return await fn(seen); } finally { db.query = orig; }
}

test('a caller can reveal a number from one of their own calls, as a full number', async () => {
  await withDb((sql) => (/FROM call_attempts WHERE id/.test(sql) ? [{ phone: '0701234279', name: 'Fixture Homes', person_key: 'ronnie' }] : []), async () => {
    const out = await reveal.lookup('attempt', ATTEMPT, { personKey: 'ronnie' });
    assert.match(out.phone.replace(/\D/g, ''), /701234279$/);
    assert.ok(!out.phone.includes('•'));
  });
});

test("a caller cannot reveal another caller's call", async () => {
  await withDb((sql) => (/FROM call_attempts WHERE id/.test(sql) ? [{ phone: '0701234279', name: 'Fixture', person_key: 'other' }] : []), async () => {
    await assert.rejects(reveal.lookup('attempt', ATTEMPT, { personKey: 'ronnie' }), (e) => e.status === 404);
    const king = await reveal.lookup('attempt', ATTEMPT, { personKey: '', king: true });
    assert.ok(king.phone);
  });
});

test('Owes us money: an agent row and a loose pay link both resolve', async () => {
  await withDb((sql) => {
    if (/FROM pay_links l/.test(sql)) return [{ phone: '0772555123', name: 'Loose Link' }];
    if (/FROM agents WHERE id/.test(sql)) return [{ phone: '', name: 'Agent Row' }].map((r) => ({ ...r, phone: '0701234279' }));
    return [];
  }, async (seen) => {
    assert.match((await reveal.lookup('owe', AGENT, {})).phone, /279$/);
    assert.match((await reveal.lookup('owe', 'pay:MKTEST123', {})).phone, /123$/);
    assert.equal(seen.find((s) => /FROM pay_links l/.test(s.sql)).params[0], 'MKTEST123');
  });
});

test('bad kinds and ids are refused before any query', async () => {
  await withDb(() => { throw new Error('should not query'); }, async () => {
    await assert.rejects(reveal.lookup('user', AGENT, {}), (e) => e.status === 400);
    await assert.rejects(reveal.lookup('agent', "1' OR '1'='1", {}), (e) => e.status === 400);
    await assert.rejects(reveal.lookup('missed', 'abc', {}), (e) => e.status === 400);
    await assert.rejects(reveal.lookup('owe', 'pay:XX1', {}), (e) => e.status === 400);
  });
});

test('every look is logged without the phone number', async () => {
  await withDb(() => [], async (seen) => {
    await reveal.logLook({ kind: 'owe', id: AGENT, name: 'Fixture', userId: 'u1', by: 'Ronnie' });
    const ins = seen.find((s) => /INSERT INTO audit_logs/.test(s.sql));
    assert.ok(ins);
    assert.equal(ins.params[1], 'staff_desk_phone_revealed');
    assert.ok(!/phone/.test(ins.params[2]), 'no phone in the log');
  });
});

test('the route is open to staff and caller logins, POST only', () => {
  assert.equal(isStaffSharedKingTool('/desk/reveal-phone', 'POST'), true);
  assert.equal(isStaffSharedKingTool('/desk/reveal-phone', 'GET'), false);
  const routes = read('routes/staffDesk.js');
  assert.match(routes, /router\.post\('\/desk\/reveal-phone'/);
});

test('the desk lists keep last-3 phones and add an eye beside each one', () => {
  const sd = read('assets/staff-desk.js');
  for (const kind of ['attempt', 'agent', 'owe', "m.source === 'whatsapp' ? 'wa_missed' : 'missed'"]) {
    assert.ok(sd.includes('phoneEye(' + (kind.includes('?') ? kind : "'" + kind + "'")), 'eye for ' + kind);
  }
  assert.equal((sd.match(/bindPhoneEyes\(host\);/g) || []).length, 4, 'bound on pipeline, approve, owes and missed');
  assert.match(sd, /var EYE_MS = 10 \* 1000;/);
  const block = sd.slice(sd.indexOf('var EYE_I18N = {'), sd.indexOf('function eyeLang'));
  for (const lang of ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
    const line = block.split('\n').find((l) => l.trim().startsWith(lang + ': {'));
    assert.ok(line, 'eye labels in ' + lang);
    for (const k of ['show', 'hide', 'none']) assert.ok(line.includes(k + ': '), lang + ' has ' + k);
  }
  // The list payloads themselves are unchanged: still masked.
  assert.match(read('services/staffPipeline.js'), /phone: last3\(/);
});

test('the revealed number shows as a call link and hides again after 10 seconds', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sd = read('assets/staff-desk.js');
  const start = sd.indexOf('function hideEye(');
  let i = sd.indexOf('{', start); let depth = 0;
  for (; i < sd.length; i += 1) { if (sd[i] === '{') depth += 1; else if (sd[i] === '}') { depth -= 1; if (depth === 0) break; } }
  const ctx = { EYE_MS: 10000, setTimeout, clearTimeout, eyeT: (k) => k };
  vm.createContext(ctx);
  vm.runInContext(sd.slice(start, i + 1), ctx);
  const attrs = { 'data-sd-phone-masked': '•••279', 'data-sd-phone-open': '1' };
  const span = { textContent: '+256701234279', getAttribute: (k) => attrs[k] || null };
  const b = { attrs, getAttribute(k) { return this.attrs[k] || null; }, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; }, title: '', };
  ctx.hideEye(b, span);
  assert.equal(span.textContent, '•••279');
  assert.equal(b.getAttribute('data-sd-phone-open'), null);
});
