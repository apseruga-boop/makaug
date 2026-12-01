'use strict';

/**
 * 1 Dec 2026. An agent who had not written to the makaug number for a month
 * had 19 messages waiting for him: 18 "your property is live" and one "your
 * listing is in review" for a listing that had gone live since. Arthur: "if
 * they do eventually say hi, I don't want us to then bombard them ... they're
 * not saying hi for a reason ... he needs someone to help him."
 *
 * Replayed through the real bridge claim on a scratch database (13 live and
 * two "in review" waiting, then Hi): today's code hands out 15 messages within
 * seconds and 16 in all. Here: the "in review" that is still true, then one
 * message naming the newest three with the profile page for the rest.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const db = require('../config/database');
const bridge = require('../services/whatsappWebBridgeService');
const leadDesk = require('../services/leadDeskService');

const bridgeSource = fs.readFileSync(path.join(__dirname, '..', 'services', 'whatsappWebBridgeService.js'), 'utf8');
const deskSource = fs.readFileSync(path.join(__dirname, '..', 'services', 'leadDeskService.js'), 'utf8');

const notice = (n) => [
  '🎉 *Your property is live on makaug.com*',
  `Test plot ${n} for sale`,
  `Place ${n}, Wakiso · USh ${n}0,000,000`,
  `🔗 https://makaug.com/property/0000000${n}`,
  '',
  '👤 Your profile page is updated with it — 400 properties live:',
  'https://makaug.com/agents/testa-quiet',
  '',
  'Share both on your WhatsApp status and in your groups — buyers see your name and number.',
  'Got another one? Send it here.'
].join('\n');

function withFakeDb(reply, run) {
  const originalQuery = db.query;
  const calls = [];
  db.query = async (sql, params = []) => {
    calls.push({ sql: String(sql), params });
    return reply(String(sql), params) || { rowCount: 1, rows: [] };
  };
  return Promise.resolve(run(calls)).finally(() => { db.query = originalQuery; });
}

test('eighteen waiting become one message: the newest three, and the profile page for all of them', () => {
  const texts = Array.from({ length: 18 }, (_, i) => notice(i + 1));
  const one = bridge.combinedLiveNotice(texts);
  assert.match(one, /^🎉 \*18 of your properties are live on makaug\.com\*\n\nThe newest 3:\n1\. Test plot 18 for sale — Place 18, Wakiso/);
  assert.strictEqual((one.match(/🔗/g) || []).length, 3, 'three links, not eighteen');
  assert.match(one, /3\. Test plot 16 for sale/);
  assert.match(one, /👤 All 18 are on your profile page:\nhttps:\/\/makaug\.com\/agents\/testa-quiet/);
  assert.ok(one.split('\n').length <= 16, 'short enough to read on a phone');
  // A few are still listed in full, in the order they went live.
  const three = bridge.combinedLiveNotice([notice(1), notice(2), notice(3)]);
  assert.match(three, /^🎉 \*3 of your properties are live on makaug\.com\*\n\n1\. Test plot 1 for sale/);
  assert.match(three, /👤 Your profile page has them all:/);
  // The same property said twice counts once.
  assert.strictEqual(bridge.combinedLiveNotice([notice(1), notice(1)]), '');
  assert.match(bridge.combinedLiveNotice([notice(1), notice(1), notice(2)]), /^🎉 \*2 of your properties/);
});

test('a message that is several already keeps every property when another joins it', async () => {
  const carrierParts = [1, 2, 3, 4, 5].map((n) => ({ title: `Test plot ${n} for sale`, where: `Place ${n}, Wakiso`, link: `https://makaug.com/property/0000000${n}`, profile: 'https://makaug.com/agents/testa-quiet' }));
  await withFakeDb((sql) => (/GROUP BY 1/.test(sql)
    ? { rows: [{ tail: '700000777', ids: ['00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c2'], texts: ['(the combined text)', notice(6)], parts: [carrierParts, null] }] }
    : null), async (calls) => {
    assert.strictEqual(await bridge.combineWaitingLiveNotices({ force: true }), 1);
    const keep = calls.find((c) => /SET payload = jsonb_set/.test(c.sql));
    assert.strictEqual(keep.params[0], '00000000-0000-4000-8000-0000000000c1');
    assert.match(keep.params[1], /^🎉 \*6 of your properties are live/);
    assert.strictEqual(keep.params[2], 6);
    assert.strictEqual(JSON.parse(keep.params[3]).length, 6, 'the parts go with it, for the next one');
    const closed = calls.find((c) => /combined_into_one/.test(c.sql));
    assert.deepStrictEqual(closed.params[0], ['00000000-0000-4000-8000-0000000000c2']);
    // Not one being sent this minute, nor one that may not be handed out again.
    const select = calls[0].sql;
    assert.match(select, /AND NOT \(status = 'retry' AND next_attempt_at > NOW\(\)\)/);
    assert.match(select, /claim_count', ''\)::int, 0\) < \$1::int/);
    assert.match(select, /LIKE '%🔗 http%'/);
  });
  // The same property twice: the first goes, the second is closed, and nothing is rewritten.
  await withFakeDb((sql) => (/GROUP BY 1/.test(sql)
    ? { rows: [{ tail: '700000777', ids: ['00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000d2'], texts: [notice(7), notice(7)], parts: [null, null] }] }
    : null), async (calls) => {
    assert.strictEqual(await bridge.combineWaitingLiveNotices({ force: true }), 1);
    assert.ok(!calls.some((c) => /SET payload = jsonb_set/.test(c.sql)));
    assert.deepStrictEqual(calls.find((c) => /combined_into_one/.test(c.sql)).params[0], ['00000000-0000-4000-8000-0000000000d2']);
  });
});

test('the bridge never hands out a pile of "live" notices before they are one', () => {
  const claimAt = bridgeSource.indexOf('WITH claimable AS');
  const cte = bridgeSource.slice(claimAt, bridgeSource.indexOf('ORDER BY q.next_attempt_at ASC', claimAt));
  const guard = cte.indexOf("COALESCE(q.metadata->>'message_kind', '') = 'listing_status_approved'");
  assert.ok(guard > 0, 'the claim holds a live notice back');
  const block = cte.slice(guard - 40, cte.indexOf('-- A one-time code', guard));
  assert.match(block, /AND NOT \(/);
  assert.match(block, /EXISTS \(\s*SELECT 1 FROM outbound_message_queue o\s*WHERE o\.id <> q\.id/);
  assert.match(block, /RIGHT\(regexp_replace\(COALESCE\(o\.user_phone, ''\), '\\\\D', '', 'g'\), 9\)\s*= RIGHT\(regexp_replace\(COALESCE\(q\.user_phone, ''\), '\\\\D', '', 'g'\), 9\)/);
  // The sweeps run before the claim, after the check that the session can send.
  const sessionCheck = bridgeSource.indexOf('if (await bridgeSessionCannotSend(normalizedClientId)) return [];');
  const review = bridgeSource.indexOf('await letGoOfReviewNoticesNoLongerTrue();', sessionCheck);
  const combine = bridgeSource.indexOf('await combineWaitingLiveNotices();', sessionCheck);
  assert.ok(sessionCheck > 0 && review > sessionCheck && combine > review && claimAt > combine);
});

test('"in review" for a listing decided since is dropped; a combined message is not lost for one listing', async () => {
  await withFakeDb(() => ({ rowCount: 1, rows: [] }), async (calls) => {
    assert.strictEqual(await bridge.letGoOfReviewNoticesNoLongerTrue({ force: true }), 1);
    const sql = calls[0].sql;
    assert.match(sql, /message_kind', ''\) = 'listing_status_pending'/);
    assert.match(sql, /NOT EXISTS \(\s*SELECT 1 FROM properties p\s*WHERE p\.id = \(outbound_message_queue\.metadata->>'listing_id'\)::uuid\s*AND p\.status = 'pending'/);
    assert.match(sql, /listing_no_longer_in_review/);
  });
  await withFakeDb(() => ({ rowCount: 0, rows: [] }), async (calls) => {
    await bridge.letGoOfLiveNoticesNoLongerTrue({ force: true });
    assert.match(calls[0].sql, /COALESCE\(metadata->>'combined_live_notices', ''\) = ''/);
  });
});

test('the morning report names who is waiting for a Hi, so a person can help', async () => {
  assert.strictEqual(
    leadDesk.waitingForAHelloLine({ name: 'Testa Quiet', waiting: 19, since: '2026-11-25T08:00:00Z', kinds: { live: 18, 'in review': 1 }, lastWrote: '2026-11-01T13:50:00Z' }),
    '• Testa Quiet: 19 waiting since 25 Nov (18 live, 1 in review) · last wrote 1 Nov'
  );
  assert.strictEqual(
    leadDesk.waitingForAHelloLine({ tail: '700000302', waiting: 1, since: '2026-11-30T08:00:00Z', kinds: { 'booking request': 1 } }),
    '• Number ending 302: 1 waiting since 30 Nov (1 booking request) · has never written'
  );
  assert.strictEqual(leadDesk.waitingKindWord('agent_fee_link_on_approval'), 'welcome');
  assert.strictEqual(leadDesk.waitingKindWord('agent_pay_link_staff_sent'), 'payment link');
  assert.strictEqual(leadDesk.waitingKindWord('listing_status_rejected'), 'listing update');

  // Notices to staff lapse by themselves and are left out; an answer to them is not waiting.
  const original = process.env.WHATSAPP_ONLY_TO_PEOPLE_WHO_WROTE;
  process.env.WHATSAPP_ONLY_TO_PEOPLE_WHO_WROTE = 'on';
  try {
    await withFakeDb((sql) => {
      if (/FROM outbound_message_queue q/.test(sql)) {
        return { rows: [
          { tail: '700000777', kind: 'listing_status_approved', phone: '256700000777', waiting: 18, since: '2026-11-25T08:00:00Z' },
          { tail: '700000777', kind: 'listing_status_pending', phone: '256700000777', waiting: 1, since: '2026-11-28T08:00:00Z' },
          { tail: '700000302', kind: 'short_stay_request', phone: '256700000302', waiting: 1, since: '2026-11-30T08:00:00Z' }
        ] };
      }
      if (/FROM agents/.test(sql)) return { rows: [{ tail: '700000777', full_name: 'Testa Quiet' }] };
      if (/FROM whatsapp_messages/.test(sql)) return { rows: [{ tail: '700000777', at: '2026-11-01T13:50:00Z' }] };
      return { rows: [] };
    }, async (calls) => {
      const people = await leadDesk.waitingForAHello(db);
      assert.deepStrictEqual(people.map(leadDesk.waitingForAHelloLine), [
        '• Testa Quiet: 19 waiting since 25 Nov (18 live, 1 in review) · last wrote 1 Nov',
        '• Number ending 302: 1 waiting since 30 Nov (1 booking request) · has never written'
      ]);
      const sql = calls[0].sql;
      // What is let go after twelve hours is left out, by the sweep's own rule (the same afternoon).
      assert.ok(sql.includes(`AND NOT ${bridge.lapsesSoonSql('q')}`));
      assert.match(bridge.lapsesSoonSql('q'), /~ '\^\(agent_brief\|lead_handoff_\)\|_notice\$'/);
      assert.match(sql, /COALESCE\(q\.metadata->>'inbound_message_id', ''\) = ''/);
      assert.match(sql, /AND NOT \(\s*EXISTS/);
    });
  } finally {
    if (original === undefined) delete process.env.WHATSAPP_ONLY_TO_PEOPLE_WHO_WROTE;
    else process.env.WHATSAPP_ONLY_TO_PEOPLE_WHO_WROTE = original;
  }
  // In the report, with the link to tap, after the requests nobody answered.
  const report = deskSource.slice(deskSource.indexOf('async function buildDailyReport(db)'));
  assert.ok(report.indexOf('const quiet = await waitingForAHello(db)') > report.indexOf('staleReferralLine(row)'));
  assert.match(report, /Waiting for a Hi — they have not written to makaug in \$\{bridge\.wroteWithinDays\(\)\} days, so what we send them only waits\. Ring them, or send them this link to tap and press send: \$\{require\('\.\/filmLinkService'\)\.helloLink\(\)\}/);
});
