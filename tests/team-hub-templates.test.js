'use strict';
// Team hub templates (Arthur, 5 Dec 2026): ready-made messages filled with live numbers. Nothing here sends anything.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const db = require('../config/database');
const hub = require('../services/teamHub');
const { buildTemplates, TEMPLATES } = require('../services/teamHubTemplates');
const { registerKingDeskRoutes } = require('../routes/kingDesk');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const RONALD = { first: 'Ronald', has_numbers: true, calls: 31, target_calls: 100, paid: 1, target_paid: 10, followups: 4, week_calls: 240, week_paid: 5, week_days: 3 };
const TEAM = { team: true, count: 7, has_numbers: true, calls: 60, target_calls: 160, paid: 2, target_paid: 16, followups: 6, week_calls: 400, week_paid: 9 };

test('six templates: morning, midday, end of day, weekly, nudge, well done', () => {
  assert.deepEqual(TEMPLATES.map((t) => t.key), ['morning', 'midday', 'endofday', 'weekly', 'nudge', 'welldone']);
  for (const ctx of [RONALD, TEAM, { first: 'Sharon', has_numbers: false }]) {
    for (const t of buildTemplates(ctx)) {
      assert.ok(t.title.length > 2 && t.title.length <= 120, t.key);
      assert.ok(t.body.length > 20 && t.body.length <= 2000, t.key);
      assert.doesNotMatch(t.body, /undefined|NaN|\{|\}/, t.key);
    }
  }
});

test('a person gets their own numbers; a morning template is a target only for one person', () => {
  const t = Object.fromEntries(buildTemplates(RONALD).map((x) => [x.key, x]));
  assert.match(t.morning.body, /Good morning Ronald/);
  assert.match(t.morning.body, /100 calls and 10 paid/);
  assert.match(t.morning.body, /4 follow-ups due/);
  assert.equal(t.morning.kind, 'target');
  assert.match(t.midday.body, /31 of 100 calls and 1 of 10 paid/);
  assert.match(t.midday.body, /69 calls to go/);
  assert.match(t.endofday.body, /31 of 100 calls and 1 of 10 paid/);
  assert.match(t.weekly.body, /240 calls and 5 paid/);
  assert.match(t.nudge.body, /69 calls short of the 100 and 9 paid short of the 10/);
  assert.match(t.welldone.body, /31 calls and 1 paid/);
  const team = Object.fromEntries(buildTemplates(TEAM).map((x) => [x.key, x]));
  assert.equal(team.morning.kind, 'note', 'a target never goes to the whole team');
  assert.match(team.morning.body, /160 calls and 16 paid between us/);
  assert.match(team.weekly.body, /400 calls and 9 paid/);
  assert.doesNotMatch(team.midday.body, /Ronald/);
});

test('on target: the nudge says so, midday says the calls target is done', () => {
  const ctx = { ...RONALD, calls: 101, paid: 10 };
  const t = Object.fromEntries(buildTemplates(ctx).map((x) => [x.key, x]));
  assert.match(t.nudge.body, /on target today/);
  assert.match(t.midday.body, /already done/);
});

test('people with no calling numbers (Sharon, shared logins) get general wording, never zeros', () => {
  const t = buildTemplates({ first: 'Sharon', has_numbers: false });
  assert.ok(t.every((x) => x.live === false));
  for (const x of t) assert.doesNotMatch(x.body, /\b0 of\b|\b0 calls\b/);
});

test('the picker is wired: a King-only route, a server fill, and the composer dropdown', () => {
  const routes = {};
  const router = { get: (p, h) => { routes[`GET ${p}`] = h; }, post() {}, put() {}, patch() {}, delete() {} };
  registerKingDeskRoutes(router, {});
  assert.ok(routes['GET /king/hub/templates']);
  const js = read('assets/team-hub.js');
  assert.match(js, /Use a template/);
  for (const k of ['morning', 'midday', 'endofday', 'weekly', 'nudge', 'welldone']) assert.match(js, new RegExp(`value="${k}"`));
  assert.match(js, /\/king\/hub\/templates\?to=/);
  assert.match(js, /Nothing is sent by WhatsApp, text or email/);
  // picking a template only fills the form; sending still needs the button
  assert.doesNotMatch(read('services/teamHubTemplates.js'), /require\(|db\.query|fetch\(/);
});

test('the route refuses staff logins', async () => {
  const routes = {};
  registerKingDeskRoutes({ get: (p, h) => { routes[p] = h; }, post() {}, put() {}, patch() {}, delete() {} }, {});
  const out = await new Promise((resolve) => {
    const res = { code: 200, set() {}, status(c) { this.code = c; return this; }, json(b) { resolve({ code: this.code, body: b }); } };
    routes['/king/hub/templates']({ adminAuth: { type: 'moderator' }, query: {} }, res, () => resolve({ code: 500 }));
  });
  assert.equal(out.code, 403);
});

test('templatesFor refuses someone who is not on the team', async () => {
  const orig = db.query;
  db.query = async () => ({ rows: [] });
  try { await assert.rejects(hub.templatesFor('99999999-2222-4333-8444-555555555500'), /Pick someone/); } finally { db.query = orig; }
});
