'use strict';
// Daily call-list top-up (Arthur, 1 Dec 2026). Public repo: only obviously fake numbers here.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const src = read('services/callListTopUp.js');
const t = require('../services/callListTopUp');
const pack = (o) => zlib.gzipSync(JSON.stringify(o)).toString('base64');

test('reads the private setting; bad or missing gives an empty plan', () => {
  const plan = t.parsePrivate(pack({ v: 1, person_key: 'ronald', today: { day: '2026-12-01', rows: [{ p: '+256 700 000 001', n: 'A', w: 'posted' }, { p: '12345', n: 'bad' }] }, ledger: [{ p: '0700000002', n: 'B', s: 'fb' }] }));
  assert.equal(plan.person_key, 'ronald');
  assert.deepEqual(plan.today.rows.map((r) => r.key), ['700000001']);
  assert.equal(plan.today.rows[0].source, 'today_private');
  assert.equal(plan.ledger[0].key, '700000002');
  assert.equal(plan.ledger[0].lead, 'number_ledger');
  assert.deepEqual(t.parsePrivate('not base64 gzip').ledger, []);
  assert.deepEqual(t.parsePrivate('').ledger, []);
});

test('runs weekdays from 06:00 Kampala only', async () => {
  t._resetForTests();
  assert.equal((await t.topUp({ now: new Date('2026-12-01T02:59:00Z'), plan: t.parsePrivate('') })).skipped, 'not_time');
  assert.equal((await t.topUp({ now: new Date('2026-12-05T06:00:00Z'), plan: t.parsePrivate('') })).skipped, 'not_time');
  assert.equal((await t.topUp({ now: new Date('2026-12-06T06:00:00Z'), plan: t.parsePrivate('') })).skipped, 'not_time');
  assert.deepEqual(t.kampalaNow(new Date('2026-12-01T03:00:00Z')), { day: '2026-12-01', dow: 2, min: 360 });
});

test('dedupes against agents, prospects (incl. do not contact), call attempts, blocks, lists, in-person users and Fortune', () => {
  for (const s of ['FROM agent_prospects', 'FROM call_attempts', 'FROM call_blocks', 'FROM outreach_list_numbers', 'FROM agents', "marketing_consent_wording_version = 'in_person_pre_2026_10_26'"]) assert.ok(src.includes(s), s);
  assert.match(src, /isFortune\(\{ full_name: r\.name \}\)/);
  assert.match(src, /<> 'fortune'/);
  assert.match(src, /ON CONFLICT \(phone_key\) WHERE accepted IS TRUE DO NOTHING/);
  assert.match(src, /ON CONFLICT \(outreach_id, day\) DO NOTHING/);
  assert.match(src, /FOR UPDATE SKIP LOCKED/);
});

test('no phone numbers in the code or the logs; nothing is sent', () => {
  assert.doesNotMatch(src, /\b0?7\d{8}\b|256\d{9}/);
  assert.match(src, /logger\.info\('Call list topped up', out\)/);
  assert.doesNotMatch(src, /whatsapp_messages|sendText|sendSms|call_sms_log/i);
});

test('migration is a new log table only; rollback restores moved rows and removes uncalled inserted ones', () => {
  const sql = read('db/migrations/266_call_list_topup_log.sql');
  const rb = read('scripts/rollback-266-call-list-topup.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS call_list_topup_log/);
  assert.doesNotMatch(sql, /UPDATE |DELETE |INSERT /i);
  assert.match(rb, /SET list_day = l\.old_list_day/);
  assert.match(rb, /NOT EXISTS \(SELECT 1 FROM call_attempts a WHERE a\.list_number_id = o\.id\)/);
  assert.match(rb, /DROP TABLE IF EXISTS call_list_topup_log/);
});

test('server starts the job (off with CALL_LIST_TOPUP=false)', () => {
  assert.match(read('server.js'), /require\('\.\/services\/callListTopUp'\)\.startCallListTopUp\(\)/);
  assert.match(src, /CALL_LIST_TOPUP/);
});
