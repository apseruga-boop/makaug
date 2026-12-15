'use strict';
// Weekly agent check-in, part 2: the 48-hour proof and the lead line on the call card.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ret = require('../services/callingRetention');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('48h result: listings added after the call count; listings no longer live count as removed', () => {
  const r = ret.followupResult({ live_listing_ids: ['a', 'b', 'c'] }, { addedIds: ['n1'], liveNow: ['a'] });
  assert.equal(r.added, 1);
  assert.equal(r.removed, 2);
  assert.deepEqual(r.removed_ids, ['b', 'c']);
  const none = ret.followupResult({ live_listing_ids: [] }, {});
  assert.equal(none.added, 0); assert.equal(none.removed, 0);
});

test('48h totals: closed windows counted once each, open windows shown as pending', () => {
  const t = ret.followupTotals([
    { followup_final_at: new Date(), followup: { added: 2, removed: 0 } },
    { followup_final_at: new Date(), followup: { added: 0, removed: 1 } },
    { followup_final_at: new Date(), followup: { added: 0, removed: 0 } },
    { followup_final_at: null, followup: null }
  ]);
  assert.deepEqual(t, { added_48h: 1, removed_48h: 1, no_change_48h: 1, pending: 1 });
});

test('finaliser writes once and never edits listings or sends anything', () => {
  const src = read('services/callingRetention.js');
  assert.match(src, /followup_final_at IS NULL AND followup_due_at <= \$1/);
  assert.match(src, /WHERE attempt_id = \$1 AND followup_final_at IS NULL/);
  assert.doesNotMatch(src, /UPDATE\s+properties/i);
  assert.doesNotMatch(src, /sendWhatsApp|outbound_message_queue|sendEmail|sendMail/);
});

test('lead line: staff route allowed, bound to the caller session, counts only', async () => {
  assert.match(read('routes/calling.js'), /\/calling\/retention\/attempts\/:id\/context/);
  const shared = require('../utils/staffSharedKingTools');
  const src = read('utils/staffSharedKingTools.js');
  assert.match(src, /retention\\\/attempts\\\/\[\^\/\]\+\\\/\(listings\|context\)\$/);
  await assert.rejects(() => ret.leadContext('not-a-uuid', {}), /Invalid call id/);
  const card = read('assets/calling-screen.js');
  assert.match(card, /data-mkc-retctx/);
  assert.match(card, /renderNum = function/);
  assert.ok(shared);
});

test('King panel shows the 48-hour line; calling screen cache version bumped', () => {
  assert.match(read('assets/calling-screen.js'), /48 hours after the call/);
  assert.match(read('index.html'), /calling-screen\.js\?v=2026\d{4}-[a-z0-9-]+/);
});

test('check-in route: every end is a check-in outcome; Luganda and Swahili nodes; ROUTES entry wins later', () => {
  const r = ret.CHECKIN_ROUTE;
  const keys = ['has_new_properties', 'wants_listings_removed', 'leads_not_reaching', 'no_change', 'no_answer', 'wants_to_leave', 'do_not_contact', 'wrong_number'];
  for (const [id, n] of Object.entries(r.nodes)) {
    if (n.end) assert.ok(keys.includes(n.end.outcome), id);
    else for (const [, to] of n.replies) assert.ok(r.nodes[to], id + ' -> ' + to);
  }
  assert.equal(r.nodes.luganda.lang, 'lg');
  assert.equal(r.nodes.swahili.lang, 'sw');
  assert.match(read('services/callingScreen.js'), /checkin_route: require\('\.\/callingRetention'\)\.CHECKIN_ROUTE/);
  assert.match(read('assets/calling-screen.js'), /var r = retRouteForCore\.apply\(null, arguments\); if \(r\) return r;/);
});
