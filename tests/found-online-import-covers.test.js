'use strict';

// New found-online TikTok imports get a saved cover (30 Dec 2026).
// No network and no database: the DB and the cover saver are stand-ins.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { fillCoversForNewListings, candidateIdsSql } = require('../services/foundOnlineImportCoverService');

const A = '3aa6397f-2dec-45e7-a27b-d5830f6e11af';
const B = 'e2c6924f-f2e2-46a1-8a56-ddef7bd8f070';
const TIKTOK = 'https://www.tiktok.com/@someagent/video/7689133677304925447';

function fakeDb(rows) {
  const calls = [];
  return { calls, query: async (sql, params) => { calls.push({ sql, params }); return { rows }; } };
}

test('saves a cover for each new TikTok listing that has none', async () => {
  const db = fakeDb([
    { id: A, status: 'approved', extra_fields: { source_url: TIKTOK } },
    { id: B, status: 'pending', extra_fields: { video_url: TIKTOK } },
  ]);
  const saved = [];
  const out = await fillCoversForNewListings(db, [A, B, 'not-a-uuid'], { saveCover: async (_db, row) => { saved.push(row.id); return { status: 'saved' }; } });
  assert.deepEqual(saved, [A, B]);
  assert.equal(out.saved, 2);
  assert.deepEqual(db.calls[0].params, [[A, B]]);
});

test('listings from other sources are left alone', async () => {
  const db = fakeDb([{ id: A, status: 'approved', extra_fields: { source_url: 'https://www.youtube.com/watch?v=abcdefghijk' } }]);
  let called = 0;
  const out = await fillCoversForNewListings(db, [A], { saveCover: async () => { called += 1; return { status: 'saved' }; } });
  assert.equal(called, 0);
  assert.equal(out.skipped, 1);
});

test('a failure never throws out of the import', async () => {
  const broken = { query: async () => { throw new Error('db down'); } };
  const out = await fillCoversForNewListings(broken, [A]);
  assert.equal(out.saved, 0);
  const db = fakeDb([{ id: A, status: 'approved', extra_fields: { source_url: TIKTOK } }]);
  const out2 = await fillCoversForNewListings(db, [A], { saveCover: async () => { throw new Error('tiktok down'); } });
  assert.equal(out2.failed, 1);
});

test('can be switched off, and does nothing with no new listings', async () => {
  const db = fakeDb([]);
  assert.equal((await fillCoversForNewListings(db, [])).checked, 0);
  process.env.FOUND_ONLINE_IMPORT_COVERS = 'off';
  try {
    assert.equal((await fillCoversForNewListings(db, [A])).off, true);
  } finally {
    delete process.env.FOUND_ONLINE_IMPORT_COVERS;
  }
  assert.equal(db.calls.length, 0);
});

test('only listings without a real hosted photo are picked', () => {
  const sql = candidateIdsSql();
  assert.match(sql, /NOT EXISTS/);
  assert.ok(sql.includes('media'));
});

test('the import fills covers only after COMMIT', () => {
  const src = fs.readFileSync(path.join(__dirname, '../services/socialSearchSourcedListingsService.js'), 'utf8');
  const commit = src.indexOf("await client.query('COMMIT');\n    const autoLiveCreated");
  const hook = src.indexOf('fillCoversForNewListings(db, created.map');
  assert.ok(hook > 0, 'hook present');
  assert.ok(hook > commit, 'hook runs after the commit');
  assert.ok(commit - hook < 400);
});

test('the backfill script is a dry run unless --apply, and rollback is scoped to one run', () => {
  const src = fs.readFileSync(path.join(__dirname, '../scripts/backfill-tiktok-listing-covers.js'), 'utf8');
  assert.match(src, /const APPLY = has\('--apply'\)/);
  assert.match(src, /APPLY \? await apply\(rows\) : await dryRun\(rows\)/);
  assert.match(src, /tiktok_cover_backfill_run' = \$1/);
  assert.match(src, /if \(!CONFIRM\) return;/);
});
