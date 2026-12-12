'use strict';
// King desk (Arthur, 5 Dec 2026): "the overview is slow … no lag", and "Open settings" left the desk.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const db = require('../config/database');
const king = require('../services/kingDesk');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
test.after(async () => { try { await db.pool.end(); } catch (_) {} });

async function withDb(fn) {
  const orig = db.query; let n = 0;
  db.query = async () => { n += 1; await new Promise((r) => setTimeout(r, 2)); return { rows: [], rowCount: 0 }; };
  try { return await fn(() => n); } finally { db.query = orig; }
}

test('overview is built once for requests that arrive together, then served for 20 s; Refresh rebuilds', async () => {
  king.resetOverviewCache();
  await withDb(async (count) => {
    const [a, b] = await Promise.all([king.overview(), king.overview()]);
    assert.equal(a, b, 'two requests at once share one build');
    const first = count();
    assert.ok(first > 0);
    const c = await king.overview();
    assert.equal(c, a);
    assert.equal(count(), first, 'a second read inside 20 s runs no queries');
    const d = await king.overview({ fresh: true });
    assert.notEqual(d, a);
    assert.ok(count() > first, 'Refresh (?fresh=1) builds again');
  });
  king.resetOverviewCache();
});

test('a test (or caller) that passes now always gets a fresh build', async () => {
  king.resetOverviewCache();
  await withDb(async (count) => {
    await king.overview({ now: new Date() });
    const n1 = count();
    await king.overview({ now: new Date() });
    assert.ok(count() > n1);
  });
});

test('the slow steps start together instead of one after another', () => {
  const src = read('services/kingDesk.js');
  const body = src.slice(src.indexOf('async function buildOverview'), src.indexOf('async function payments'));
  assert.doesNotMatch(body, /for \(const x of worked\) \{\s*const pl = await/);
  assert.doesNotMatch(body, /const left = await calling\.freshLeft/);
  assert.match(body, /freshLeftCached\(c\.key, now\)/);
  assert.match(body, /targets_unset: targetsUnsetN/);
  const perf = read('services/callingScreen.js');
  assert.match(perf, /const people = await Promise\.all\(\[\.\.\.keys\]\.map/);
  // the pool is not made bigger
  assert.match(read('config/database.js'), /DB_POOL_MAX \|\| '8'/);
});

test('route passes ?fresh=1 through; the page draws without waiting for the badges', () => {
  assert.match(read('routes/kingDesk.js'), /king\.overview\(\{ fresh: req\.query\.fresh === '1' \}\)/);
  const kd = read('assets/king-desk.js');
  const fn = kd.slice(kd.indexOf('function refreshCounts'), kd.indexOf('function onTab'));
  assert.ok(fn.indexOf('drawOverview(o)') < fn.indexOf('return loadBadges().then'), 'Overview draws before the badge call is awaited');
  assert.match(fn, /\/king\/overview' \+ \(fresh \? '\?fresh=1' : ''\)/);
});

test('Settings at the bottom of the King sidebar opens inside the desk', () => {
  const kd = read('assets/king-desk.js');
  const side = kd.slice(kd.indexOf('function sideHtml'), kd.indexOf('function openDrawer'));
  assert.match(side, /data-kd-settings/);
  assert.match(side, /go\('v:settings'\)/);
  assert.doesNotMatch(side, /showPage\('account'\)/);
  assert.match(kd, /'v:settings': \[\['Logs & mortgage rates'/);
});
