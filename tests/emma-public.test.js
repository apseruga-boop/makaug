'use strict';
// Emma public (8 Dec 2026): status endpoint, limits, the 120 s cap, refusal logging, the AI page button.
// No database, no network. Run: node --test tests/emma-public.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { createEmmaRouter } = require('../routes/emma');
const emma = require('../services/emmaConsultantService');
const access = require('../services/emmaAccess');
const { renderEmmaTestPage, emmaEnglishOnly, PHRASES } = require('../services/emmaTestPage');

const KEY = 'nk_FAKE_KEY_FOR_TESTS_0123456789abcdef';
const quiet = { warn() {}, info() {}, error() {} };
const root = path.join(__dirname, '..');

async function start({ env = {}, usage = {}, counts = {}, tokenStatus = 201, tokenBody = { token: 'st_fake' }, active = [] } = {}) {
  const calls = [];
  const sql = [];
  const ended = [];
  const state = { usage: { limits: { concurrent_sessions: 1 }, active_sessions: 0, available_credits: 8, credits: { used: 2 }, ...usage }, counts: { sessions_today: 0, visitor_today: 0, ip_today: 0, active_now: 0, ...counts } };
  const db = {
    async query(text, params) {
      sql.push({ text, params });
      if (/COUNT\(\*\) FILTER/.test(text) && /sessions_today/.test(text)) return { rows: [state.counts] };
      return { rows: [] };
    }
  };
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.endsWith('/usage')) return { ok: true, status: 200, json: async () => state.usage };
    if (url.endsWith('/conversations/active')) return { ok: true, status: 200, json: async () => ({ items: active }) };
    if (/\/conversation\/.+\/end$/.test(url)) { ended.push(url); return { ok: true, status: 200, json: async () => ({}) }; }
    return { ok: tokenStatus < 400, status: tokenStatus, json: async () => tokenBody };
  };
  let clock = Date.parse('2026-12-08T10:00:00Z');
  const app = express();
  app.use(express.json());
  app.use(createEmmaRouter({
    db, env: { NUANCE_API_KEY: KEY, PUBLIC_BASE_URL: 'https://makaug.com', ...env }, fetchImpl, logger: quiet, now: () => clock,
    helloLink: () => 'https://wa.me/10000000000', createLead: async () => ({ id: 1 }), sendEmail: async () => ({ sent: true }),
    requireAdmin: (req, res, next) => (req.get('x-admin') === 'yes' ? next() : res.status(401).json({ ok: false }))
  }));
  const server = await new Promise((resolve) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const pageToken = async () => /'x-emma-public': "([^"]+)"/.exec(await (await fetch(`${base}/emma-consultant?embed=1`)).text())[1];
  return { base, calls, sql, ended, state, pageToken, tick: (ms) => { clock += ms; }, close: () => new Promise((r) => server.close(r)) };
}
const post = (base, p, headers = {}, body = {}) => fetch(`${base}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('the call is 2 minutes everywhere: constant, prompt, token response, page clock', async () => {
  assert.equal(emma.EMMA_MAX_SESSION_SECONDS, 120);
  assert.match(emma.EMMA_SYSTEM_PROMPT, /about two minutes/);
  assert.ok(!/three minutes/.test(emma.EMMA_SYSTEM_PROMPT));
  const s = await start();
  try {
    const t = await s.pageToken();
    const minted = await (await post(s.base, '/api/emma/session', { 'x-emma-public': t }, { lang: 'en' })).json();
    assert.equal(minted.max_session_seconds, 120);
    assert.equal(minted.idle_seconds, 20);
    assert.equal(minted.wrap_up_seconds, 15);
    const html = await (await fetch(`${s.base}/emma-consultant?embed=1`)).text();
    assert.match(html, /const MAX = 120;/);
    assert.match(html, />2:00</);
    assert.match(html, /up to 2 minutes/);
    assert.match(html, /class="embed"/);
  } finally { await s.close(); }
});

test('status: available, busy, out_of_credits, disabled; no session and no credit is spent', async () => {
  const cases = [
    [{}, {}, 'available'],
    [{ usage: { active_sessions: 1 } }, {}, 'busy'],
    [{ counts: { active_now: 1 } }, {}, 'busy'],
    [{ usage: { available_credits: 0 } }, {}, 'out_of_credits'],
    [{ counts: { sessions_today: 10 } }, {}, 'out_of_credits'],
    [{}, { EMMA_PUBLIC_ENABLED: 'false' }, 'disabled'],
    [{}, { NUANCE_API_KEY: '' }, 'disabled']
  ];
  for (const [opts, env, want] of cases) {
    const s = await start({ ...opts, env });
    try {
      const res = await fetch(`${s.base}/api/emma/status`);
      const body = await res.json();
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal(body.status, want, JSON.stringify(opts) + JSON.stringify(env));
      assert.ok(!JSON.stringify(body).includes(KEY));
      assert.ok(!('available_credits' in body), 'no balance in a public answer');
      assert.ok(!s.calls.some((c) => /session-tokens|\/conversation$/.test(c.url)), 'never starts a call');
      assert.ok(!s.sql.some((q) => /INSERT/.test(q.text)), 'writes nothing');
    } finally { await s.close(); }
  }
});

test('status: the Nuance balance is cached for 45 s; this visitor having had the call is reported', async () => {
  const s = await start({ counts: { visitor_today: 1 } });
  try {
    const first = await (await fetch(`${s.base}/api/emma/status`)).json();
    await fetch(`${s.base}/api/emma/status`);
    assert.equal(s.calls.filter((c) => c.url.endsWith('/usage')).length, 1);
    assert.equal(first.visitor_used, true);
    s.tick(46000);
    await fetch(`${s.base}/api/emma/status`);
    assert.equal(s.calls.filter((c) => c.url.endsWith('/usage')).length, 2);
  } finally { await s.close(); }
});

test('the daily cap defaults to 10 and the other limits are what Arthur asked for', () => {
  const l = access.limitsFrom({});
  assert.deepEqual([l.dailyCap, l.visitorDaily, l.concurrent, l.publicEnabled], [10, 1, 1, true]);
  assert.equal(access.limitsFrom({ EMMA_DAILY_SESSION_CAP: '6' }).dailyCap, 6);
  assert.equal(access.limitsFrom({ EMMA_PUBLIC_ENABLED: 'false' }).publicEnabled, false);
});

test('session limits (public): page token needed; visitor, IP, daily cap, busy and switched-off are refused and logged', async () => {
  const cases = [
    [{ counts: { visitor_today: 1 } }, 429, 'visitor_limit', 'visitor_limit'],
    [{ counts: { ip_today: 3 } }, 429, 'visitor_limit', 'ip_limit'],
    [{ counts: { sessions_today: 10 } }, 429, 'credits_spent', 'daily_cap'],
    [{ counts: { active_now: 1 } }, 409, 'busy', 'busy'],
    [{ usage: { available_credits: 0 } }, 429, 'credits_spent', 'out_of_credits'],
    [{ env: { EMMA_PUBLIC_ENABLED: 'false' } }, 404, undefined, null]
  ];
  for (const [opts, status, code, reason] of cases) {
    const s = await start(opts);
    try {
      assert.equal((await post(s.base, '/api/emma/session', {}, {})).status, 404, 'no token');
      assert.equal((await post(s.base, '/api/emma/session', { 'x-emma-public': 'x.y' }, {})).status, 404, 'bad token');
      const t = await s.pageToken().catch(() => '');
      if (!t) { assert.equal(status, 404); continue; }
      const res = await post(s.base, '/api/emma/session', { 'x-emma-public': t }, { lang: 'sw' });
      assert.equal(res.status, status, JSON.stringify(opts));
      assert.equal((await res.json()).code, code);
      assert.ok(!s.calls.some((c) => c.url.endsWith('/session-tokens')), 'no call is asked for');
      const refusal = s.sql.find((q) => /INSERT INTO emma_conversations/.test(q.text) && /'refused'/.test(q.text));
      assert.ok(refusal, 'the refusal is logged');
      assert.equal(refusal.params[2], reason);
      assert.ok(!JSON.stringify(refusal.params).includes('127.0.0.1'), 'no raw IP address is stored');
    } finally { await s.close(); }
  }
});

test('session (public): a start is logged with source, page and hashes; the visitor cookie is set; a second start while one runs is refused', async () => {
  const s = await start();
  try {
    const t = await s.pageToken();
    const res = await post(s.base, '/api/emma/session', { 'x-emma-public': t, 'x-emma-page': '/discover-ai-chatbot' }, { lang: 'lg' });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('set-cookie'), /emma_v=[0-9a-f]{32}.*HttpOnly.*SameSite=Lax/);
    const body = await res.json();
    const insert = s.sql.find((q) => /INSERT INTO emma_conversations \(session_key/.test(q.text) && /'started'/.test(q.text));
    assert.deepEqual(insert.params.slice(0, 5), [body.log_key, 'lg', 2, 'public', '/discover-ai-chatbot']);
    assert.match(insert.params[5], /^[0-9a-f]{40}$/);
    assert.match(insert.params[6], /^[0-9a-f]{40}$/);
    s.state.counts.active_now = 1;
    assert.equal((await post(s.base, '/api/emma/session', { 'x-emma-public': t }, {})).status, 409);
  } finally { await s.close(); }
});

test('server-side time limit: a call still running past 120 s plus the grace is ended, a young one is not', async () => {
  const now = Date.parse('2026-12-08T10:00:00Z');
  const old = { id: '00000000-0000-4000-8000-000000000001', status: 'connected', created_at: new Date(now - 200000).toISOString(), started_at: null };
  const young = { id: '00000000-0000-4000-8000-000000000002', status: 'connected', created_at: new Date(now - 60000).toISOString(), started_at: null };
  const s = await start({ usage: { active_sessions: 1 }, active: [old, young] });
  try {
    const t = await s.pageToken();
    const res = await post(s.base, '/api/emma/session', { 'x-emma-public': t }, {});
    assert.equal(res.status, 409, 'busy this time');
    assert.deepEqual(s.ended.map((u) => u.split('/').slice(-2, -1)[0]), [old.id]);
  } finally { await s.close(); }
});

test('Nuance refusing a call for credits greys the status out at once, even with fewer than 10 calls', async () => {
  const s = await start({ tokenStatus: 429, tokenBody: { code: 'credits_spent' }, counts: { sessions_today: 2 } });
  try {
    const t = await s.pageToken();
    assert.equal((await post(s.base, '/api/emma/session', { 'x-emma-public': t }, {})).status, 429);
    s.state.usage.available_credits = 8;
    s.tick(60000);
    assert.equal((await (await fetch(`${s.base}/api/emma/status`)).json()).status, 'out_of_credits');
    s.tick(15 * 3600 * 1000);
    assert.equal((await (await fetch(`${s.base}/api/emma/status`)).json()).status, 'available', 'back after 00:00 UTC');
  } finally { await s.close(); }
});

test('a refusal Nuance makes in the browser is reported: confirmed by the balance, it lasts to midnight; unconfirmed only 10 minutes', async () => {
  const s = await start();
  try {
    const t = await s.pageToken();
    s.state.usage.available_credits = 0;
    assert.equal((await post(s.base, '/api/emma/report', { 'x-emma-public': t }, { reason: 'out_of_credits' })).status, 200);
    assert.equal((await (await fetch(`${s.base}/api/emma/status`)).json()).status, 'out_of_credits');
    assert.equal((await post(s.base, '/api/emma/report', {}, { reason: 'out_of_credits' })).status, 404);
  } finally { await s.close(); }
  const u = await start();
  try {
    const t = await u.pageToken();
    await post(u.base, '/api/emma/report', { 'x-emma-public': t }, { reason: 'out_of_credits' });
    u.tick(11 * 60 * 1000);
    assert.equal((await (await fetch(`${u.base}/api/emma/status`)).json()).status, 'available');
  } finally { await u.close(); }
});

test('the hidden /emma-test page keeps working and public tokens do not open it', async () => {
  const s = await start({ env: { EMMA_TEST_ENABLED: 'true', EMMA_TEST_TOKEN: 'test-token-0123456789-abcdefghij' } });
  try {
    assert.equal((await fetch(`${s.base}/emma-test?t=test-token-0123456789-abcdefghij`)).status, 200);
    assert.equal((await fetch(`${s.base}/emma-test`)).status, 404);
    const html = await (await fetch(`${s.base}/emma-test?t=test-token-0123456789-abcdefghij`)).text();
    assert.match(html, /const PUBLIC = false;/);
    const pub = await (await fetch(`${s.base}/emma-consultant`)).text();
    assert.match(pub, /const PUBLIC = true;/);
    assert.ok(!pub.includes(KEY) && !pub.includes('test-token-0123456789'));
  } finally { await s.close(); }
});

test('page: no call or token before Start in public mode, idle 20 s, wrap-up, Esc and close hooks, countdown', () => {
  const html = renderEmmaTestPage({ query: {} }, { mode: 'public', pageToken: 'tok', embed: true, wrapUpInstructions: 'wrap up now' });
  assert.match(html, /function prewarm\(\) \{[^]*?if \(PUBLIC \|\|/);
  assert.match(html, /IDLE_SECONDS \* 1000/);
  assert.match(html, /const IDLE_SECONDS = 20;/);
  assert.match(html, /const WRAP_UP_SECONDS = 15;/);
  assert.match(html, /endCall\('idle'\)/);
  assert.match(html, /e\.data\.source !== 'emma-host'/);
  assert.match(html, /e\.key === 'Escape'/);
  assert.match(html, /id="clock">2:00</);
  assert.ok(!/fetch\('\/api\/emma\/session'[^]*?on load/.test(html));
});

test('page strings: every v5 string is translated in all 9 languages', () => {
  for (const key of ['notice', 'idleEnded', 'visitorLimit', 'timeUp']) {
    for (const lang of ['lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
      assert.ok(!emmaEnglishOnly(lang).includes(key), `${lang} ${key}`);
    }
  }
  assert.ok(PHRASES.notice.includes('2 minutes'));
});

test('page strings: the one-frame call labels are translated in all 9 languages', () => {
  for (const key of ['micMute', 'micUnmute', 'camShort', 'you']) {
    for (const lang of ['lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']) {
      assert.ok(!emmaEnglishOnly(lang).includes(key), `${lang} ${key}`);
    }
  }
});

test('migration 284: only adds nullable columns and indexes; rollback drops them', () => {
  const sql = fs.readFileSync(path.join(root, 'db/migrations/284_emma_public_usage.sql'), 'utf8').replace(/--.*$/gm, '');
  assert.ok(!/\b(UPDATE|DELETE|DROP)\b/.test(sql));
  assert.equal((sql.match(/ADD COLUMN IF NOT EXISTS/g) || []).length, 4);
  assert.ok(!/NOT NULL/.test(sql));
  const rb = fs.readFileSync(path.join(root, 'scripts/rollback-284-emma-public-usage.sql'), 'utf8');
  assert.match(rb, /DROP COLUMN IF EXISTS visitor_hash/);
});

test('admin usage report: behind the admin login, per day with refusals, no personal data', async () => {
  const s = await start();
  try {
    assert.equal((await fetch(`${s.base}/api/admin/emma/usage`)).status, 401);
    const res = await fetch(`${s.base}/api/admin/emma/usage?days=7`, { headers: { 'x-admin': 'yes' } });
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.limits.max_session_seconds, 120);
    assert.equal(body.limits.daily_session_cap, 10);
    assert.ok(!JSON.stringify(body).includes(KEY));
    const q = s.sql.map((x) => x.text).join('\n');
    assert.match(q, /refused_busy/);
    assert.match(q, /refused_out_of_credits/);
    assert.match(q, /total_seconds/);
  } finally { await s.close(); }
});

test('the AI page: the consultant button sits next to Continue on WhatsApp, opens a full-screen overlay with a close, greys out, 9 languages', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /id="ai-cta-btn"[^]*?id="emma-consultant-btn"[^>]*onclick="emmaConsultantOpen\(\)"/);
  const app = fs.readFileSync(path.join(root, 'assets/makaug-app.js'), 'utf8');
  const block = app.slice(app.indexOf('const DISCOVER_UI_I18N'), app.indexOf('function aiTr(key)'));
  for (const key of ['emmaBtn', 'emmaNoteDown', 'emmaNoteBusy', 'emmaClose']) assert.equal((block.match(new RegExp(`${key}:`, 'g')) || []).length, 9, key);
  assert.match(app, /function emmaConsultantOpen\(\)[^]*?\/emma-consultant\?embed=1/);
  assert.match(app, /event\.key === "Escape" && emmaConsultantOverlay/);
  assert.match(app, /type: "close"/);
  assert.match(app, /btn\.disabled = down/);
  const built = fs.readFileSync(path.join(root, 'assets/build/makaug-app.min.js'), 'utf8');
  assert.ok(built.includes('emma-consultant-btn') && built.includes('/emma-consultant?embed=1'), 'the built bundle is current');
});

test('the overlay gives its top bar back once Emma\'s page says it is ready (one full frame)', () => {
  const app = fs.readFileSync(path.join(root, 'assets/makaug-app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'assets/design-refresh-1104.css'), 'utf8');
  assert.match(app, /event\.data\.type === "ready" && emmaConsultantOverlay/);
  assert.match(css, /\.mk-emma-overlay\.mk-emma-ready \.mk-emma-bar \{ display: none; \}/);
  assert.match(css, /\.mk-emma-overlay \{[^}]*height: 100dvh/);
});
