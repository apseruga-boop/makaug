'use strict';

// Short stays moderation desk bugs reported 17 Dec 2026:
//  1. Clearing the nightly price (POA) did not stick after a reload.
//  2. Approve refused a found-online stay whose one photo is a saved cover.
//  3. Opening several review sheets in a row left earlier ones on "Loading the review sheet…".
//
// The database parts run on a scratch Postgres only when SHORT_STAY_TEST_PG is set, e.g.
//   SHORT_STAY_TEST_PG="host=/tmp port=55432 user=postgres dbname=ssbugs1712" node --test tests/short-stays-moderation-bugs-1712.test.js
// The desk part runs in linkedom when it is installed (optional, not an app dependency).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const moderation = require('../services/shortTermModerationService');
const { usableShortStayPhotoCount } = require('../utils/staffSourceMedia');

// ---------------------------------------------------------------- 1. POA

test('a blank, 0 or POA nightly price is read as POA; a number is a price', () => {
  const base = { title: 'Stay', district: 'Kampala', area: 'Naguru', host_name: 'Host', place_type: 'entire_place' };
  for (const blank of ['', '0', 'POA', null]) {
    assert.equal(moderation.parseListingFacts({ ...base, base_nightly_ugx: blank }).value.price_mode, 'poa', String(blank));
  }
  assert.equal(moderation.parseListingFacts({ ...base, base_nightly_ugx: '250,000' }).value.price_mode, 'price');
  assert.equal(moderation.parseListingFacts(base).value.price_mode, null, 'not sent leaves the price alone');
});

test('the review sheet and the save reply carry the POA flag the desk reads', () => {
  const routes = read('routes/short-term.js');
  const review = routes.slice(routes.indexOf("router.get('/staff/listings/:id/review'"));
  const reviewBody = review.slice(0, review.indexOf("router.get('/staff/listings/:id/id-document'"));
  assert.match(reviewBody, /extra_fields: \{\s*price_on_application:/);
  const facts = routes.slice(routes.indexOf("router.post('/staff/listings/:id/facts'"));
  const factsBody = facts.slice(0, facts.indexOf("router.post('/staff/listings/:id/payment'"));
  assert.match(factsBody, /extra_fields: \{\s*price_on_application:/);
  const desk = read('assets/short-term-admin.js');
  assert.match(desk, /price_on_application === true\) \? '' : l\.base_nightly_ugx/);
});

// ---------------------------------------------------------------- 2. photos

const st90 = {
  id: 'x', reference: 'ST-000090', source: 'imported', photo_count: 1,
  extra_fields: {
    found_online_label: 'Found online', source_platform: 'TikTok',
    stay_cover_url: 'https://media.makaug.com/tiktok-covers/example-cover.jpg'
  }
};
const st90Media = [{ url: 'https://media.makaug.com/tiktok-covers/example-cover.jpg' }];

test('a found-online stay with a saved cover photo counts as having a photo when its media rows are read', () => {
  assert.equal(usableShortStayPhotoCount(st90, st90Media), 1);
  // Without the media rows the same stay counted 0, which is what Approve used to do.
  assert.equal(usableShortStayPhotoCount(st90), 0);
});

test('both Approve gates read the media rows before the photo check', () => {
  const src = read('services/shortTermModerationService.js');
  const calls = src.match(/usableShortStayPhotoCount\(listing, await loadListingMediaForPhotoCheck\(client, listingId\)\) === 0/g) || [];
  assert.equal(calls.length, 2, 'staff Approve and King Approve');
  assert.doesNotMatch(src, /usableShortStayPhotoCount\(listing\) === 0/);
});

test('a found-online stay with no usable photo is still refused', () => {
  const none = { source: 'imported', photo_count: 1, extra_fields: { found_online_label: 'Found online' } };
  assert.equal(usableShortStayPhotoCount(none, [{ url: 'https://p16-sign.tiktokcdn.com/expired.jpeg?x-expires=1' }]), 0);
  assert.equal(usableShortStayPhotoCount(none, []), 0);
});

// ---------------------------------------------------------------- database

const pgConn = process.env.SHORT_STAY_TEST_PG;

test('scratch DB: POA sticks after reload, and Approve accepts the saved-cover photo', { skip: !pgConn }, async (t) => {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: undefined, ...(pgConn.includes('=') ? {} : { connectionString: pgConn }) });
  if (pgConn.includes('=')) {
    const cfg = {};
    for (const part of pgConn.split(/\s+/)) { const [k, v] = part.split('='); cfg[k] = v; }
    pool.options.host = cfg.host; pool.options.port = Number(cfg.port); pool.options.user = cfg.user; pool.options.database = cfg.dbname;
  }
  const db = { query: (...a) => pool.query(...a), getClient: () => pool.connect() };
  const ids = [];
  t.after(async () => {
    for (const id of ids) await pool.query('DELETE FROM st_listing WHERE id = $1', [id]);
    await pool.end();
  });

  async function seed(ref, extra, price, media) {
    const r = await pool.query(
      `INSERT INTO st_listing (reference, slug, title, description, district, area, base_nightly_ugx, host_name, host_phone, status, moderation_stage, source, extra_fields)
       VALUES ($1, $2, 'Test stay in Naguru', 'Furnished 1-bedroom apartment in Naguru, Kampala. The source lists the rate as USD 50 per night.', 'Kampala', 'Naguru', $3, 'Found online', '0', 'pending', 'submitted', 'imported', $4::jsonb)
       RETURNING id`,
      [ref, `test-${ref.toLowerCase()}-${Date.now()}`, price, JSON.stringify(extra)]
    );
    const id = r.rows[0].id;
    ids.push(id);
    for (const url of media || []) await pool.query('INSERT INTO st_listing_media (listing_id, url, is_primary) VALUES ($1, $2, TRUE)', [id, url]);
    return id;
  }

  const facts = {
    title: 'Test stay in Naguru', district: 'Kampala', area: 'Naguru', host_name: 'Found online',
    place_type: 'entire_place', cleaning_fee_ugx: '', min_nights: ''
  };

  await t.test('clearing the price saves POA and it is still POA when read again', async () => {
    const id = await seed('ST-T1712A', { found_online_label: 'Found online', price_on_application: false }, 190000);
    const saved = await moderation.updateListingFacts(db, id, { ...facts, base_nightly_ugx: '' }, { userId: 'test' });
    assert.equal(Number(saved.base_nightly_ugx), 0, 'the old converted price is cleared');
    assert.equal(saved.extra_fields.price_on_application, true);
    // "Reload": read the row fresh, as the queue and review sheet do.
    const again = await pool.query('SELECT base_nightly_ugx, extra_fields FROM st_listing WHERE id = $1', [id]);
    assert.equal(Number(again.rows[0].base_nightly_ugx), 0);
    assert.equal(again.rows[0].extra_fields.price_on_application, true);
    // Saving other facts without touching the price keeps POA.
    const kept = await moderation.updateListingFacts(db, id, { ...facts, area: 'Naguru' }, { userId: 'test' });
    assert.equal(kept.extra_fields.price_on_application, true);
    assert.equal(Number(kept.base_nightly_ugx), 0);
    // A real price afterwards clears POA.
    const priced = await moderation.updateListingFacts(db, id, { ...facts, base_nightly_ugx: '200000' }, { userId: 'test' });
    assert.equal(Number(priced.base_nightly_ugx), 200000);
    assert.equal(priced.extra_fields.price_on_application, false);
    // Not sending the price leaves it.
    const same = await moderation.updateListingFacts(db, id, { ...facts }, { userId: 'test' });
    assert.equal(Number(same.base_nightly_ugx), 200000);
  });

  await t.test('Approve accepts a found-online stay whose photo is a saved cover in st_listing_media', async () => {
    const id = await seed('ST-T1712B', st90.extra_fields, 0, [st90Media[0].url]);
    const out = await moderation.applyStaffDecision(db, id, { action: 'approve', actor: { userId: 'test', role: 'moderator' } });
    assert.equal(out.moderation_stage, 'approved');
  });

  await t.test('Approve still refuses a stay with no photo at all', async () => {
    const id = await seed('ST-T1712C', { found_online_label: 'Found online' }, 0, []);
    await assert.rejects(
      moderation.applyStaffDecision(db, id, { action: 'approve', actor: { userId: 'test', role: 'moderator' } }),
      /no photos/
    );
  });
});

// ---------------------------------------------------------------- 3. review sheet

let parseHTML = null;
try { ({ parseHTML } = require('linkedom')); } catch (_) { /* optional */ }

test('opening several review sheets in a row leaves every open sheet loaded', { skip: !parseHTML }, async () => {
  const { document, window } = parseHTML('<html><body><div id="staff-short-term-queue"></div></body></html>');
  const ids = ['a1', 'b2', 'c3'].map((s) => `00000000-0000-4000-8000-0000000000${s}`);
  const listings = ids.map((id, i) => ({ id, reference: `ST-00009${i + 1}`, title: `Stay ${i + 1}`, base_nightly_ugx: 0, moderation_stage: 'submitted', extra_fields: {} }));
  const pending = [];
  const fetchStub = (url) => {
    const u = String(url);
    let payload;
    if (u.includes('/staff/queue')) payload = { ok: true, listings, counts: { submitted: 3 } };
    else {
      const id = ids.find((x) => u.includes(x));
      payload = { ok: true, listing: { ...listings.find((l) => l.id === id), photo_count: 1, listing_fee_status: 'unpaid' }, photos: [], checks: [], checklist: {}, history: [] };
      // Hold review replies so they can land in any order.
      return new Promise((resolve) => pending.push(() => resolve({ ok: true, status: 200, json: async () => payload })));
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => payload });
  };
  const ctx = {
    window, document, fetch: fetchStub, Promise, setTimeout, clearTimeout, console,
    URL, JSON, Math, Number, String, Array, Object, Boolean, Date
  };
  ctx.window.fetch = fetchStub;
  vm.createContext(ctx);
  vm.runInContext(read('assets/short-term-admin.js'), ctx);
  const tick = () => new Promise((r) => setTimeout(r, 5));
  await tick(); await tick();

  const click = (id) => {
    const btn = document.querySelector(`[data-st-desk-open="${id}"]`);
    assert.ok(btn, 'open button');
    btn.dispatchEvent(new window.Event('click', { bubbles: true }));
  };
  const bodyText = (id) => (document.querySelector(`[data-st-desk-body="${id}"]`) || {}).textContent || '';

  // Open three stays in a row before any reply arrives, then answer out of order.
  click(ids[0]); click(ids[1]); click(ids[2]);
  await tick();
  assert.equal(pending.length, 3);
  pending[2](); pending[0](); pending[1]();
  await tick(); await tick(); await tick();
  for (const id of ids) {
    assert.ok(document.querySelector(`[data-st-desk-body="${id}"]`), 'sheet body exists');
    assert.doesNotMatch(bodyText(id), /Loading the review sheet/, `sheet ${id} loaded`);
    assert.match(document.querySelector(`[data-st-desk-body="${id}"]`).innerHTML, /st-desk-sheet/);
  }

  // Opening a fourth redraw is simulated by closing and reopening one: the others stay drawn.
  click(ids[1]);
  await tick();
  assert.equal(document.querySelector(`[data-st-desk-body="${ids[1]}"]`), null, 'closed');
  for (const id of [ids[0], ids[2]]) assert.match(document.querySelector(`[data-st-desk-body="${id}"]`).innerHTML, /st-desk-sheet/);
});
