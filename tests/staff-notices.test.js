'use strict';
// Message from Arthur banner: unacknowledged notices for the signed-in staff
// user, shown at the top of /staff-dashboard until they tap Got it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const db = require('../config/database');
const notices = require('../services/staffNotices');
const { registerStaffDeskRoutes } = require('../routes/staffDesk');
const { isStaffSharedKingTool } = require('../utils/staffSharedKingTools');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const RONALD = '11111111-2222-4333-8444-5555555555bb';
const AMINA = '11111111-2222-4333-8444-5555555555aa';
const ARTHUR_TEXT = "Ronald: you have 31 calls logged so far today. The 1pm mark is 40. You need to reach 100 by the end of the day, with every outcome logged here, including the 11 numbers you opened that have no outcome yet. Reply and tell me when you'll catch up. Arthur";

function withDb(handler, fn) {
  const orig = db.query;
  const calls = [];
  db.query = async (sql, params) => {
    calls.push({ sql, params });
    const out = handler(sql, params) || [];
    return Array.isArray(out) ? { rows: out, rowCount: out.length } : out;
  };
  return Promise.resolve(fn(calls)).finally(() => { db.query = orig; });
}

function fakeRouter() {
  const r = { routes: {} };
  ['get', 'post', 'put', 'patch', 'delete'].forEach((m) => {
    r[m] = (p, ...h) => { r.routes[`${m.toUpperCase()} ${p}`] = h[h.length - 1]; };
  });
  return r;
}

function call(handler, req) {
  return new Promise((resolve) => {
    const res = {
      code: 200,
      set() {},
      status(c) { this.code = c; return this; },
      json(b) { resolve({ code: this.code, body: b }); }
    };
    handler(req, res, (e) => resolve({ code: 500, body: String(e) }));
  });
}

const staffReq = (userId, extra) => ({
  adminAuth: { type: 'moderator' },
  userAuth: { id: userId, first_name: 'Ronald', profile_data: {} },
  query: {},
  params: { id: '1' },
  body: {},
  ...(extra || {})
});

test('unread notices are only the signed-in staff user\'s unacknowledged rows', async () => {
  await withDb(() => [{ id: 1, staff_user_id: RONALD, from_label: 'Arthur', body: ARTHUR_TEXT, created_at: '2026-11-30T10:46:00Z', acknowledged_at: null }], async (calls) => {
    const rows = await notices.unreadFor(RONALD);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].body, ARTHUR_TEXT);
    assert.match(calls[0].sql, /acknowledged_at IS NULL/);
    assert.deepEqual(calls[0].params, [RONALD]);
  });
  await assert.rejects(notices.unreadFor(''), /Sign in first/);
  await assert.rejects(notices.unreadFor('ronald'), /Sign in first/);
});

test('Got it acknowledges only my notice, and a second tap is harmless', async () => {
  await withDb((sql) => (/UPDATE staff_notices/.test(sql) ? [{ id: 1, staff_user_id: RONALD, from_label: 'Arthur', body: ARTHUR_TEXT, acknowledged_at: '2026-11-30T11:00:00Z' }] : []), async (calls) => {
    const out = await notices.acknowledge(RONALD, '1');
    assert.equal(out.already, false);
    assert.equal(out.notice.id, 1);
    assert.match(calls[0].sql, /SET acknowledged_at = NOW()/);
    assert.deepEqual(calls[0].params, [1, RONALD]);
  });
  await withDb((sql) => (/UPDATE staff_notices/.test(sql) ? [] : [{ id: 1, staff_user_id: RONALD, from_label: 'Arthur', body: ARTHUR_TEXT, acknowledged_at: '2026-11-30T11:00:00Z' }]), async () => {
    const out = await notices.acknowledge(RONALD, 1);
    assert.equal(out.already, true);
  });
  await withDb(() => [], async () => {
    await assert.rejects(notices.acknowledge(AMINA, 1), /Message not found/);
  });
});

test('routes: staff read their own notices and say Got it; signed-out is 401', async () => {
  const s = fakeRouter();
  registerStaffDeskRoutes(s);
  assert.ok(s.routes['GET /desk/notices'] && s.routes['POST /desk/notices/:id/ack']);
  const signedOut = { adminAuth: { type: 'moderator' }, userAuth: {}, params: { id: '1' }, query: {}, body: {} };
  assert.equal((await call(s.routes['GET /desk/notices'], signedOut)).code, 401);
  assert.equal((await call(s.routes['POST /desk/notices/:id/ack'], signedOut)).code, 401);
  await withDb(() => [{ id: 1, staff_user_id: RONALD, from_label: 'Arthur', body: ARTHUR_TEXT, created_at: '2026-11-30T10:46:00Z', acknowledged_at: null }], async (calls) => {
    const out = await call(s.routes['GET /desk/notices'], staffReq(RONALD, { query: { user_id: AMINA } }));
    assert.equal(out.code, 200);
    assert.equal(out.body.data[0].body, ARTHUR_TEXT);
    assert.deepEqual(calls[0].params, [RONALD], 'a staff login always reads its own notices');
  });
});

test('allowlist: staff get /desk/notices and /desk/notices/:id/ack only', () => {
  assert.equal(isStaffSharedKingTool('/desk/notices', 'GET'), true);
  assert.equal(isStaffSharedKingTool('/desk/notices/12/ack', 'POST'), true);
  assert.equal(isStaffSharedKingTool('/desk/notices', 'POST'), false);
  assert.equal(isStaffSharedKingTool('/desk/notices/12', 'POST'), false);
  assert.equal(isStaffSharedKingTool('/desk/notices/12/ack', 'GET'), false);
});

test('migration 260: new table only, seeds Ronald by email, rollback drops the table', () => {
  const sql = read('db/migrations/260_staff_notices.sql');
  assert.doesNotMatch(sql, /^\s*(ALTER TABLE|DROP |DELETE FROM|UPDATE )/im);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS staff_notices/);
  assert.match(sql, /staff_user_id UUID NOT NULL REFERENCES users\(id\)/);
  assert.match(sql, /from_label TEXT NOT NULL DEFAULT 'Arthur'/);
  assert.match(sql, /acknowledged_at TIMESTAMPTZ/);
  assert.match(sql, /lower\(u\.email\) = 'ronald@staff\.makaug\.internal'/);
  assert.match(sql, /NOT EXISTS/);
  const escaped = ARTHUR_TEXT.replace(/'/g, "''");
  assert.ok(sql.includes(escaped), 'migration must include Arthur\'s exact text');
  assert.doesNotMatch(sql, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i, 'look up Ronald by email, do not hard-code a user id');
  assert.doesNotMatch(sql, /INSERT INTO whatsapp|wa\.me|whatsapp\/send/i);
  const rb = read('scripts/rollback-260-staff-notices.sql');
  assert.match(rb, /DROP TABLE IF EXISTS staff_notices;/);
  assert.match(rb, /DELETE FROM schema_migrations WHERE filename = '260_staff_notices\.sql'/);
  assert.ok(rb.includes(escaped));
});

test('desk banner: title uses from_label as Message from {name}, body is not translated, no WhatsApp', () => {
  const sd = read('assets/staff-desk.js');
  assert.match(sd, /function noticeTitle\(label\)/);
  assert.match(sd, /return 'Message from ' \+ name/);
  assert.match(sd, /esc\(noticeTitle\(n\.from_label\)\)/);
  assert.doesNotMatch(sd, /sd-arthur-notice-title">Message from Arthur/);
  assert.match(sd, />Got it</);
  assert.match(sd, /data-no-translate/);
  assert.match(sd, /id = 'sd-arthur-notice'/);
  assert.match(sd, /loadArthurNotices\(\)/);
  assert.match(sd, /\/desk\/notices\/' \+ encodeURIComponent\(/);
  assert.match(sd, /\/ack'/);
  assert.doesNotMatch(sd, /wa\.me|whatsapp\/send|\/send-sms/i);
  assert.match(read('index.html'), /staff-desk\.js\?v=2026\d{4}-[a-z0-9]+/);
  const langs = ['ac', 'am', 'ar', 'lg', 'ny', 'rn', 'sm', 'sw'];
  for (const lang of langs) {
    const pack = JSON.parse(read(`assets/i18n/site-${lang}.json`));
    const pat = pack.patterns.find((row) => row[0] === '^Message from (.+)$');
    assert.ok(pat && pat[1].includes('{1}'), `${lang} must translate "Message from {name}"`);
    assert.equal(Object.prototype.hasOwnProperty.call(pack.phrases, 'Message from Arthur'), false, lang);
    assert.ok(pack.phrases['Got it'] && pack.phrases['Got it'] !== 'Got it', lang);
    assert.equal(Object.prototype.hasOwnProperty.call(pack.phrases, ARTHUR_TEXT), false, `${lang} must not translate the notice body`);
  }
});

test("migration 261: backs up Ronald's unacknowledged notice and signs it Philip", () => {
  const sql = read('db/migrations/261_staff_notice_from_philip.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS migration_261_staff_notice_backup/);
  assert.match(sql, /lower\(u\.email\) = 'ronald@staff\.makaug\.internal'/);
  assert.match(sql, /n\.from_label = 'Arthur'/);
  assert.match(sql, /SET from_label = 'Philip'/);
  assert.match(sql, /catch up\. Arthur/);
  assert.match(sql, /catch up\. Philip/);
  assert.doesNotMatch(sql, /Phillip/);
  assert.doesNotMatch(sql, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i, 'look up Ronald by email');
  const rb = read('scripts/rollback-261-staff-notice-from-philip.sql');
  assert.match(rb, /FROM migration_261_staff_notice_backup/);
  assert.match(rb, /DELETE FROM schema_migrations WHERE filename = '261_staff_notice_from_philip\.sql'/);
});

test("migration 262: supersedes the 31-calls notice and seeds Ronald's 43-calls Philip notice", () => {
  const sql = read('db/migrations/262_staff_notice_43_calls.sql');
  const body = "Ronald, you are at 43 calls against 100 today and most were call backs. Please start on today's list now and aim for 25 more before 18:00. We speak at 4pm Kampala time. Reply with a quick yes. Philip";
  const escaped = body.replace(/'/g, "''");
  const oldPhilip = "Ronald: you have 31 calls logged so far today. The 1pm mark is 40. You need to reach 100 by the end of the day, with every outcome logged here, including the 11 numbers you opened that have no outcome yet. Reply and tell me when you'll catch up. Philip";
  assert.match(sql, /CREATE TABLE IF NOT EXISTS migration_262_staff_notice_backup/);
  assert.match(sql, /lower\(u\.email\) = 'ronald@staff\.makaug\.internal'/);
  assert.match(sql, /SET acknowledged_at = NOW()/);
  assert.ok(sql.includes(oldPhilip.replace(/'/g, "''")), 'must target the older 31-calls Philip notice');
  assert.ok(sql.includes(escaped), 'migration must include the exact 43-calls text');
  assert.match(sql, /from_label, body\)\nSELECT u.id, 'Philip'/);
  assert.match(sql, /NOT EXISTS/);
  assert.doesNotMatch(sql, /Phillip/);
  assert.doesNotMatch(sql, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i, 'look up Ronald by email');
  assert.doesNotMatch(sql, /INSERT INTO whatsapp|wa\.me|whatsapp\/send/i);
  const rb = read('scripts/rollback-262-staff-notice-43-calls.sql');
  assert.ok(rb.includes(escaped));
  assert.match(rb, /FROM migration_262_staff_notice_backup/);
  assert.match(rb, /acknowledged_at = b\.acknowledged_at/);
  assert.match(rb, /DELETE FROM schema_migrations WHERE filename = '262_staff_notice_43_calls\.sql'/);
});
