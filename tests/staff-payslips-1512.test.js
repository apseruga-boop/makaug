'use strict';
// 15 Dec 2026: private payslips on the staff desk (Arthur: "post them stamped PAID on the 23rd").
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const request = require('supertest');
const db = require('../config/database');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
test.after(async () => { try { await db.pool.end(); } catch (_) {} });

const RONALD = '11111111-2222-4333-8444-5555555555bb';
const ZAM = '11111111-2222-4333-8444-5555555555cc';
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200, 65)]);
const PAST = new Date(Date.now() - 3600000).toISOString();
const FUTURE = new Date(Date.now() + 86400000).toISOString();

// A tiny stand-in for the two payslip queries, over an in-memory table.
function fakeDb(slips) {
  const seen = [];
  const released = (s) => new Date(s.release_at).getTime() <= Date.now();
  const query = async (sql, params = []) => {
    seen.push(sql);
    if (/UPDATE staff_payslips SET viewed_at/.test(sql)) return { rowCount: 1, rows: [] };
    if (/FROM staff_payslips WHERE id = \$1 AND staff_user_id = \$2 AND release_at <= NOW\(\)/.test(sql)) {
      return { rows: slips.filter((s) => String(s.id) === String(params[0]) && s.staff_user_id === params[1] && released(s)) };
    }
    if (/FROM staff_payslips WHERE id = \$1$/.test(sql.trim())) return { rows: slips.filter((s) => String(s.id) === String(params[0])) };
    if (/FROM staff_payslips\s+WHERE staff_user_id = \$1 AND release_at <= NOW\(\)/.test(sql)) {
      return { rows: slips.filter((s) => s.staff_user_id === params[0] && released(s)) };
    }
    throw new Error('unexpected query: ' + sql.slice(0, 80));
  };
  return { query, seen };
}

function deskApp(who) {
  const { registerStaffDeskRoutes } = require('../routes/staffDesk');
  const app = express();
  app.use((req, _res, next) => {
    if (who === 'king') { req.adminAuth = { type: 'bearer' }; req.userAuth = { id: '11111111-2222-4333-8444-5555555555dd', profile_data: {} }; }
    else if (who) { req.userAuth = { id: who, role: 'moderator', profile_data: { person_key: who === RONALD ? 'ronald' : 'zamu', staff_scope: 'caller' } }; req.staffAuth = { userId: who }; }
    next();
  });
  const router = express.Router();
  registerStaffDeskRoutes(router);
  app.use('/api/admin', router);
  return app;
}

function withSlips(slips, fn) {
  return async () => {
    const orig = db.query; const f = fakeDb(slips); db.query = f.query;
    try { await fn(f); } finally { db.query = orig; }
  };
}

const SLIPS = [
  { id: 1, staff_user_id: RONALD, period: '2026-12', file_name: 'payslip_a.pdf', mime_type: 'application/pdf', file_bytes: PDF, byte_size: PDF.length, release_at: PAST },
  { id: 2, staff_user_id: ZAM, period: '2026-12', file_name: 'payslip_b.pdf', mime_type: 'application/pdf', file_bytes: PDF, byte_size: PDF.length, release_at: PAST },
  { id: 3, staff_user_id: RONALD, period: '2027-01', file_name: 'payslip_c.pdf', mime_type: 'application/pdf', file_bytes: PDF, byte_size: PDF.length, release_at: FUTURE }
];

test('a caller gets their own released payslip, with no-store headers', withSlips(SLIPS, async () => {
  const res = await request(deskApp(RONALD)).get('/api/admin/desk/payslips/1/file');
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-type'], 'application/pdf');
  assert.match(res.headers['cache-control'], /private/);
  assert.match(res.headers['cache-control'], /no-store/);
  assert.equal(res.headers.pragma, 'no-cache');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.match(res.headers['content-disposition'], /^inline; filename="payslip_a\.pdf"$/);
  assert.ok(Buffer.from(res.body).equals(PDF));
  const dl = await request(deskApp(RONALD)).get('/api/admin/desk/payslips/1/file?download=1');
  assert.match(dl.headers['content-disposition'], /^attachment;/);
}));

test("Ronald can't fetch Zam's payslip, and Zam can't fetch Ronald's", withSlips(SLIPS, async () => {
  const a = await request(deskApp(RONALD)).get('/api/admin/desk/payslips/2/file');
  assert.equal(a.status, 404);
  assert.notEqual(a.headers['content-type'], 'application/pdf');
  const b = await request(deskApp(ZAM)).get('/api/admin/desk/payslips/1/file');
  assert.equal(b.status, 404);
  const c = await request(deskApp(ZAM)).get('/api/admin/desk/payslips/3/file');
  assert.equal(c.status, 404);
}));

test('no one sees a payslip before release_at: not listed, file is 404', withSlips(SLIPS, async () => {
  const f = await request(deskApp(RONALD)).get('/api/admin/desk/payslips/3/file');
  assert.equal(f.status, 404);
  const list = await request(deskApp(RONALD)).get('/api/admin/desk/payslips');
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.data.items.map((s) => s.id), [1]);
  assert.ok(!JSON.stringify(list.body).includes('2027-01'));
  assert.match(list.headers['cache-control'], /no-store/);
  assert.equal(list.body.data.king, false);
  // The list never carries the file itself.
  assert.ok(!JSON.stringify(list.body).includes('file_bytes'));
}));

test('a bad id is a 404, never a database error', withSlips(SLIPS, async () => {
  for (const id of ['abc', '0', '-1', '1;drop']) {
    const r = await request(deskApp(RONALD)).get('/api/admin/desk/payslips/' + encodeURIComponent(id) + '/file');
    assert.equal(r.status, 404, id);
  }
}));

test('King may view any payslip; a request with no login is refused', withSlips(SLIPS, async () => {
  const k = await request(deskApp('king')).get('/api/admin/desk/payslips/3/file');
  assert.equal(k.status, 200);
  const anon = await request(deskApp(null)).get('/api/admin/desk/payslips/1/file');
  assert.equal(anon.status, 401);
}));

test('anonymous requests to the real admin router are refused', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/admin', require('../routes/admin'));
  for (const p of ['/api/admin/desk/payslips', '/api/admin/desk/payslips/1/file', '/api/admin/king/payslips']) {
    const r = await request(app).get(p);
    assert.ok(r.status === 401 || r.status === 403, p + ' ' + r.status);
    assert.notEqual(r.headers['content-type'], 'application/pdf');
  }
  const up = await request(app).post('/api/admin/king/payslips').send({});
  assert.ok(up.status === 401 || up.status === 403);
});

test('staff may read their own payslips; upload stays King-only', () => {
  const { isStaffSharedKingTool } = require('../utils/staffSharedKingTools');
  const { isCallerPathAllowed } = require('../middleware/auth');
  assert.equal(isStaffSharedKingTool('/desk/payslips', 'GET'), true);
  assert.equal(isStaffSharedKingTool('/desk/payslips/12/file', 'GET'), true);
  assert.equal(isStaffSharedKingTool('/desk/payslips/12/file', 'POST'), false);
  assert.equal(isStaffSharedKingTool('/king/payslips', 'GET'), false);
  assert.equal(isStaffSharedKingTool('/king/payslips', 'POST'), false);
  assert.equal(isCallerPathAllowed('/api/admin/desk/payslips/12/file', 'GET'), true);
});

test('King upload and King list are refused for a staff login', withSlips([], async () => {
  const a = await request(deskApp(RONALD)).get('/api/admin/king/payslips');
  assert.equal(a.status, 403);
  const b = await request(deskApp(RONALD)).post('/api/admin/king/payslips').send({});
  assert.equal(b.status, 403);
}));

test('upload accepts only a PDF and a real month', async () => {
  const ps = require('../services/staffPayslips');
  assert.throws(() => ps.pdfFromBase64(Buffer.from('hello world, not a pdf at all '.repeat(10)).toString('base64')), /not a PDF/);
  assert.throws(() => ps.pdfFromBase64(''), /Choose a PDF/);
  assert.ok(ps.pdfFromBase64('data:application/pdf;base64,' + PDF.toString('base64')).equals(PDF));
  await assert.rejects(ps.upload({}, { staff_user_id: RONALD, period: '2026-13', release_at: FUTURE, pdf_base64: PDF.toString('base64') }), /month/);
  await assert.rejects(ps.upload({}, { staff_user_id: 'x', period: '2026-12', release_at: FUTURE, pdf_base64: PDF.toString('base64') }), /who/);
  assert.equal(ps.safeFileName('../../etc/passwd', '2026-12'), 'etc_passwd.pdf');
  assert.equal(ps.safeFileName('', '2026-12'), 'payslip_2026-12.pdf');
});

test('scheduled notices: hidden until visible_from, and an early Got it does not count', async () => {
  const sn = require('../services/staffNotices');
  const orig = db.query; const seen = [];
  db.query = async (sql) => { seen.push(sql); return { rows: [{ id: 5, staff_user_id: RONALD, from_label: 'Arthur', body: 'x', created_at: PAST, acknowledged_at: null, pinned_until: null, visible_from: PAST, payslip_id: 1 }], rowCount: 1 }; };
  try {
    const rows = await sn.unreadFor(RONALD);
    assert.equal(rows[0].payslip_id, 1);
    // Marked read before it was due (e.g. by a later notice migration): still unread on the desk.
    db.query = async (sql) => { seen.push(sql); return { rows: [{ id: 6, staff_user_id: RONALD, from_label: 'Arthur', body: 'x', created_at: PAST, acknowledged_at: new Date(Date.now() - 7200000).toISOString(), pinned_until: null, visible_from: PAST, payslip_id: 1 }], rowCount: 1 }; };
    assert.equal((await sn.unreadFor(RONALD))[0].acknowledged_at, null);
    const sql = seen.join('\n');
    assert.match(sql, /visible_from IS NULL OR visible_from <= NOW\(\)/);
    assert.match(sql, /acknowledged_at < visible_from/);
    seen.length = 0;
    await sn.acknowledge(RONALD, 5);
    assert.match(seen[0], /visible_from IS NULL OR visible_from <= NOW\(\)/);
  } finally { db.query = orig; }
});

test('migration 295 keeps the files, names and texts out of the public repo', () => {
  const mig = read('db/migrations/295_staff_payslips.sql');
  const rb = read('scripts/rollback-295-staff-payslips.sql');
  assert.match(mig, /app\.migration_secret_json/);
  assert.match(mig, /CREATE TABLE IF NOT EXISTS staff_payslips/);
  assert.match(mig, /encode\(sha256\(bytes\), 'hex'\) IS DISTINCT FROM/);
  assert.match(mig, /ADD COLUMN IF NOT EXISTS visible_from/);
  assert.match(mig, /country_not_ug/);
  for (const t of [mig, rb, read('services/staffPayslips.js')]) {
    assert.doesNotMatch(t, /payslip_[a-z]+_[a-z]+_\d{4}-\d{2}\.pdf/i); // no real file names
    assert.doesNotMatch(t, /JVBERi0/); // base64 of %PDF-
    assert.doesNotMatch(t, /Hi (Ronald|Zam), hope/); // notice texts come from the one-off setting
    assert.doesNotMatch(t, /UGX\s*\d/);
  }
  assert.match(rb, /DROP TABLE IF EXISTS staff_payslips/);
  assert.match(rb, /DELETE FROM schema_migrations WHERE filename = '295_staff_payslips\.sql'/);
  assert.ok(!fs.readdirSync(path.join(root, 'db', 'migrations')).includes('rollback-295-staff-payslips.sql'));
  // No PDF anywhere in the repo's public folders.
  const pdfs = [];
  for (const dir of ['assets', 'media', 'data', 'db', 'docs']) {
    const walk = (d) => { if (!fs.existsSync(d)) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/payslip/i.test(e.name) && /\.(pdf|b64|base64)$/i.test(e.name)) pdfs.push(p); } };
    walk(path.join(root, dir));
  }
  assert.deepEqual(pdfs, []);
});

test('a large one-off secret can be split over MIGRATION_SECRET_JSON_2', () => {
  const { migrationSecretJson } = require('../scripts/migrate');
  assert.equal(migrationSecretJson({ MIGRATION_SECRET_JSON: '{"a":1}' }), '{"a":1}');
  assert.equal(migrationSecretJson({}), '');
  assert.deepEqual(JSON.parse(migrationSecretJson({ MIGRATION_SECRET_JSON: '{"a":1}', MIGRATION_SECRET_JSON_2: '{"b":2}' })), { a: 1, b: 2 });
  assert.deepEqual(JSON.parse(migrationSecretJson({ MIGRATION_SECRET_JSON: '', MIGRATION_SECRET_JSON_2: '{"b":2}' })), { b: 2 });
});

test('the Payslips page is in the staff sidebar, translated into all 9 languages', () => {
  const s = read('assets/staff-desk.js');
  assert.match(s, /\['payslips', '📄', 'Payslips'\]/);
  const a = s.indexOf('  var PS_I18N = {'); const b = s.indexOf('  function psLang()');
  assert.ok(a > 0 && b > a);
  const PS = new Function(s.slice(a, b) + '; return PS_I18N;')();
  const keys = Object.keys(PS.en);
  for (const lang of ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
    assert.ok(PS[lang], lang);
    for (const k of keys) assert.ok(PS[lang][k] && String(PS[lang][k]).trim(), lang + '.' + k);
  }
  // The file is fetched with the session and opened from memory, never from a public link.
  assert.match(s, /\/api\/admin\/desk\/payslips\/' \+ encodeURIComponent\(id\) \+ '\/file/);
  assert.match(s, /cache: 'no-store'/);
  assert.match(s, /data-sd-notice-payslip/);
  assert.match(read('index.html'), /staff-desk\.js\?v=20261215-noticelinks-payslips/);
});
