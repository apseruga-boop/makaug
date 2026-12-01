'use strict';

/**
 * The same request from the same person is one entry on the lead desk.
 *
 * 1 Dec 2026: a renter typed "1 bedroom in kiwatule, 800k" at 13:44 in Kampala
 * and, not having what she wanted, typed it again at 14:09. Each was a new
 * request on the desk with its own two-hour clock, its own line in the note to
 * the team and its own reminder. Four of the seven requests open that
 * afternoon were hers.
 *
 * Asked again inside a day, with the place, to rent or to buy, the budget, the
 * bedrooms and the kind of home all the same, it is counted on the request the
 * team already has. Another place, size or budget is another request.
 *
 * The first half runs everywhere, on a database that only records what it is
 * asked. The second half runs the real statements, and only against a local
 * PostgreSQL: it writes requests.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert');

// The CRM keeps its own one-lead rule (services/leadService.js) and is not what is tested here.
const leadService = require('../services/leadService');
leadService.createLead = async () => ({ id: 'crm-lead' });

const db = require('../config/database');
const desk = require('../services/leadDeskService');
const route = require('../routes/whatsapp').__test;

const RENTER = '256700000113';
const ASK = {
  userPhone: RENTER,
  searchType: 'rent',
  preferredArea: 'Kiwatule',
  notes: '1 bedroom in kiwatule, 800k',
  filters: { maxBudgetUgx: 800000, bedsMin: 1, propertyType: 'apartment', pricePeriod: 'month' },
  queryText: '1 bedroom in kiwatule, 800k'
};

/** What the bot does once its reply has gone is given a moment to finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 25));

function withFakeDb(reply, run) {
  const originalQuery = db.query;
  const calls = [];
  db.query = async (sql, params = []) => {
    calls.push({ sql: String(sql), params });
    return (await reply(String(sql), params)) || { rowCount: 0, rows: [] };
  };
  return Promise.resolve(run(calls)).finally(() => { db.query = originalQuery; });
}

const isLookup = (sql) => /SELECT pl\.id AS earlier_request_id/.test(sql);
const isNewRequest = (sql) => /INSERT INTO property_leads/.test(sql);

// ── On a database that only records ─────────────────────────────────────────

test('asked again, it is counted on the request the team has and no new one is opened', async () => {
  const earlier = 'e0000001-0000-4000-8000-000000000001';
  await withFakeDb((sql) => {
    if (isLookup(sql)) return { rows: [{ earlier_request_id: earlier }] };
    if (/UPDATE property_leads/.test(sql)) return { rowCount: 1, rows: [{ asked_times: 2 }] };
    return null;
  }, async (calls) => {
    route.createNoMatchLead(ASK);
    await settle();
    assert.ok(!calls.some((c) => isNewRequest(c.sql)), 'no second request');

    const lookup = calls.find((c) => isLookup(c.sql));
    assert.deepStrictEqual(lookup.params, ['700000113', 'Kiwatule', 'rent', 800000, '1', 'apartment', '24'],
      'the person by the last nine digits, then the place, to rent, the budget, the bedrooms, the kind of home, and a day');
    // Each of them has to be the same, and nothing counts as the same as a figure that was not given.
    assert.match(lookup.sql, /pl\.budget IS NOT DISTINCT FROM \$4::numeric/);
    assert.match(lookup.sql, /\(pl\.payload->>'beds_min'\) IS NOT DISTINCT FROM \$5::text/);
    assert.match(lookup.sql, /\(pl\.payload->>'property_type'\) IS NOT DISTINCT FROM \$6::text/);
    // A request the team has archived, closed or answered with a match is finished.
    assert.match(lookup.sql, /dl\.id IS NULL OR \(dl\.archived_at IS NULL AND dl\.status IN \('new', 'matched', 'sent_to_agent'\)\)/);

    const counted = calls.find((c) => /UPDATE property_leads/.test(c.sql));
    assert.deepStrictEqual(counted.params, [earlier]);
    assert.match(counted.sql, /'asked_times', COALESCE\(NULLIF\(payload->>'asked_times', ''\)::int, 1\) \+ 1/);
    const onTheDesk = calls.find((c) => /UPDATE demand_leads/.test(c.sql));
    assert.deepStrictEqual(onTheDesk.params, [earlier, 2], "the desk's own copy is told how many times");
  });
});

test('a request nobody has made is saved as it always was', async () => {
  await withFakeDb(() => null, async (calls) => {
    route.createNoMatchLead(ASK);
    await settle();
    const saved = calls.find((c) => isNewRequest(c.sql));
    assert.ok(saved, 'the request is saved');
    assert.deepStrictEqual(saved.params.slice(0, 5), [RENTER, 'Kiwatule', 'rent', 800000, '1 bedroom in kiwatule, 800k']);
    assert.deepStrictEqual(JSON.parse(saved.params[5]), {
      source: 'whatsapp', search_type: 'rent', preferred_area: 'Kiwatule', max_budget_ugx: 800000, price_period: 'month',
      beds_min: 1, property_type: 'apartment', canonical_location_id: null, query_text: '1 bedroom in kiwatule, 800k'
    });
    assert.ok(calls.findIndex((c) => isLookup(c.sql)) < calls.indexOf(saved), 'after looking for an earlier one');
  });
});

test('a request is never lost to the check', async () => {
  // The check cannot be made.
  await withFakeDb((sql) => {
    if (isLookup(sql)) throw new Error('relation "demand_leads" does not exist');
    return null;
  }, async (calls) => {
    route.createNoMatchLead(ASK);
    await settle();
    assert.ok(calls.some((c) => isNewRequest(c.sql)), 'saved as before');
  });
  // The earlier request went between the look and the count.
  await withFakeDb((sql) => (isLookup(sql) ? { rows: [{ earlier_request_id: 'e0000002-0000-4000-8000-000000000002' }] } : null), async (calls) => {
    route.createNoMatchLead(ASK);
    await settle();
    assert.ok(calls.some((c) => isNewRequest(c.sql)), 'nothing was counted, so it is saved');
  });
  // A row that is not an earlier request is not taken for one.
  await withFakeDb((sql) => (isLookup(sql) ? { rows: [{ id: 'something-else' }] } : null), async (calls) => {
    route.createNoMatchLead(ASK);
    await settle();
    assert.ok(calls.some((c) => isNewRequest(c.sql)));
  });
  // The desk has no copy yet, or cannot be told: the request is still counted, once.
  await withFakeDb((sql) => {
    if (isLookup(sql)) return { rows: [{ earlier_request_id: 'e0000003-0000-4000-8000-000000000003' }] };
    if (/UPDATE property_leads/.test(sql)) return { rowCount: 1, rows: [{ asked_times: 3 }] };
    if (/UPDATE demand_leads/.test(sql)) throw new Error('relation "demand_leads" does not exist');
    return null;
  }, async (calls) => {
    route.createNoMatchLead(ASK);
    await settle();
    assert.ok(!calls.some((c) => isNewRequest(c.sql)));
  });
});

test('the team is told when somebody has asked again', () => {
  const lead = { phone: RENTER, want: 'rent', area: 'Kiwatule', budget: 800000, source: 'whatsapp', message: '1 bedroom in kiwatule, 800k', metadata: {} };
  const once = desk.leadLine(lead);
  assert.strictEqual(once, '• 256700000113 — a place to rent in Kiwatule, up to UGX 800,000 (WhatsApp) — "1 bedroom in kiwatule, 800k"');
  assert.strictEqual(desk.leadLine({ ...lead, metadata: { asked_times: 2 } }), `${once} — asked twice`);
  assert.strictEqual(desk.leadLine({ ...lead, metadata: { asked_times: '4' } }), `${once} — asked 4 times`);
  for (const metadata of [undefined, null, { asked_times: 1 }, { asked_times: 'many' }]) {
    assert.strictEqual(desk.leadLine({ ...lead, metadata }), once);
  }
  // In a note to the team the number is cut to its last three digits; "4 times" is not a number to cut.
  assert.strictEqual(desk.maskNumbersForTeam(desk.leadLine({ ...lead, metadata: { asked_times: 4 } })),
    '• …113 — a place to rent in Kiwatule, up to UGX 800,000 (WhatsApp) — "1 bedroom in kiwatule, 800k" — asked 4 times');
});

test("the desk's copy of a request reads how many times it was asked", async () => {
  const statements = [];
  const recorder = { query: async (sql) => { statements.push(String(sql)); return { rowCount: 0, rows: [] }; } };
  await desk.syncDemandLeads(recorder, { full: true });
  const copy = statements.find((sql) => /INSERT INTO demand_leads/.test(sql) && /FROM property_leads pl/.test(sql));
  assert.ok(copy, 'WhatsApp requests are copied onto the desk');
  assert.match(copy, /jsonb_strip_nulls\(jsonb_build_object\('asked_times', pl\.payload->'asked_times', 'asked_again_at', pl\.payload->'asked_again_at'\)\)/);
});

// ── On a real PostgreSQL ────────────────────────────────────────────────────

const LOCAL_DB = /@(?:127\.0\.0\.1|localhost|\[::1\])[:/]/.test(String(process.env.DATABASE_URL || ''));
const PEOPLE = ['256700000201', '256700000202', '256700000203', '256700000204', '256700000205'];
const KEYS = PEOPLE.map((phone) => phone.slice(-9));

async function clearOurs() {
  await db.query('DELETE FROM demand_leads WHERE phone_key = ANY($1::text[])', [KEYS]);
  await db.query('DELETE FROM property_leads WHERE phone = ANY($1::text[])', [PEOPLE]);
}

after(async () => {
  if (!LOCAL_DB) return;
  await clearOurs().catch(() => null);
  await db.pool.end().catch(() => {});
});

const requestsOf = async (phone) => (await db.query(
  `SELECT id, preferred_area, category, budget::bigint AS budget, payload, created_at
     FROM property_leads WHERE phone = $1 ORDER BY created_at, id`, [phone]
)).rows;

/** Ask, and wait until what follows the reply has been written. Returns that person's requests, oldest first. */
async function ask(phone, changes = {}, { writtenAs = phone } = {}) {
  const everyone = async () => (await Promise.all([phone, writtenAs].map(requestsOf))).flat();
  const fingerprint = (rows) => JSON.stringify(rows.map((row) => [row.id, row.payload.asked_times || 1]));
  const before = fingerprint(await everyone());
  route.createNoMatchLead({ ...ASK, ...changes, userPhone: writtenAs, filters: { ...ASK.filters, ...(changes.filters || {}) } });
  for (let i = 0; i < 80; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 25));
    if (fingerprint(await everyone()) !== before) return requestsOf(phone);
  }
  throw new Error('nothing was written for the request');
}

/** The desk's copy of a request, as the desk makes it. */
async function onTheDesk(requestId, { status = 'new', archived = false } = {}) {
  await db.query(
    `INSERT INTO demand_leads (source, source_ref, phone, phone_key, want, area, budget, message, asked_at, due_at, status, archived_at)
     SELECT 'whatsapp', 'property_leads:' || pl.id, pl.phone, RIGHT(pl.phone, 9), 'rent', pl.preferred_area, pl.budget::bigint,
            pl.notes, pl.created_at, pl.created_at + INTERVAL '2 hours', $2, CASE WHEN $3::boolean THEN NOW() END
       FROM property_leads pl WHERE pl.id = $1
     ON CONFLICT (source_ref) DO UPDATE SET status = EXCLUDED.status, archived_at = EXCLUDED.archived_at`,
    [requestId, status, archived]
  );
}

const deskCopy = async (requestId) => (await db.query(
  `SELECT status, metadata FROM demand_leads WHERE source_ref = 'property_leads:' || $1::text`, [requestId]
)).rows[0];

test('on PostgreSQL: asked three times it is one request; another place, size, budget or kind is another', async (t) => {
  if (!LOCAL_DB) return t.skip('needs a local PostgreSQL in DATABASE_URL: this writes requests');
  await clearOurs();
  const [her] = PEOPLE;

  let rows = await ask(her);
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].payload.asked_times, undefined, 'asked once, nothing is counted');

  // The desk has its copy by the time she asks again, 25 minutes later on the day.
  await onTheDesk(rows[0].id);
  rows = await ask(her);
  assert.strictEqual(rows.length, 1, 'the same again is the same request');
  assert.strictEqual(rows[0].payload.asked_times, 2);
  assert.ok(Date.parse(rows[0].payload.asked_again_at) > Date.parse(rows[0].created_at) - 1000);
  assert.strictEqual((await deskCopy(rows[0].id)).metadata.asked_times, 2, 'and the desk knows');

  // In other words, with the country code written another way, and the place in capitals.
  rows = await ask(her, { preferredArea: 'KIWATULE ', notes: 'One bedroomed apartment, Kiwatule, 800k', queryText: 'One bedroomed apartment, Kiwatule, 800k' }, { writtenAs: '+256 700 000201' });
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].payload.asked_times, 3);
  assert.strictEqual(rows[0].payload.query_text, '1 bedroom in kiwatule, 800k', 'what she first wrote stands');
  assert.strictEqual((await deskCopy(rows[0].id)).metadata.asked_times, 3);
  assert.strictEqual((await requestsOf('+256 700 000201')).length, 0);

  // Each of these is something else to look for.
  const others = [
    { preferredArea: 'Kyanja' },
    { filters: { bedsMin: 2 } },
    { filters: { maxBudgetUgx: 1000000 } },
    { filters: { maxBudgetUgx: 0 } },
    { filters: { propertyType: 'house' } },
    { filters: { propertyType: '' } },
    { filters: { bedsMin: 0 } },
    { searchType: 'sale' }
  ];
  for (const [index, other] of others.entries()) {
    rows = await ask(her, other);
    assert.strictEqual(rows.length, index + 2, JSON.stringify(other));
  }
  // And each of those, asked again, is counted on its own request.
  for (const other of others) {
    rows = await ask(her, other);
    assert.strictEqual(rows.length, others.length + 1, JSON.stringify(other));
  }
  assert.deepStrictEqual(rows.map((row) => row.payload.asked_times), [3, 2, 2, 2, 2, 2, 2, 2, 2]);

  // Somebody else asking for the same thing is somebody else.
  assert.strictEqual((await ask(PEOPLE[1])).length, 1);
  assert.strictEqual((await requestsOf(her)).length, others.length + 1);
});

test('on PostgreSQL: a finished request is not reopened; asking after it is a new request', async (t) => {
  if (!LOCAL_DB) return t.skip('needs a local PostgreSQL in DATABASE_URL: this writes requests');
  const person = PEOPLE[2];
  await db.query('DELETE FROM demand_leads WHERE phone_key = $1', [person.slice(-9)]);
  await db.query('DELETE FROM property_leads WHERE phone = $1', [person]);

  // Still with the team: waiting, matched, or with an agent.
  let rows = await ask(person);
  for (const status of ['new', 'matched', 'sent_to_agent']) {
    await onTheDesk(rows[0].id, { status });
    rows = await ask(person);
    assert.strictEqual(rows.length, 1, status);
  }
  assert.strictEqual(rows[0].payload.asked_times, 4);
  assert.strictEqual((await deskCopy(rows[0].id)).status, 'sent_to_agent', 'what the team did with it is left alone');

  // Finished, each in its own way: asking again opens a new one.
  let expected = 1;
  for (const finished of [{ status: 'archived', archived: true }, { status: 'new', archived: true }, { status: 'closed' }, { status: 'client_notified' }]) {
    const open = (await requestsOf(person)).at(-1);
    await onTheDesk(open.id, finished);
    rows = await ask(person);
    expected += 1;
    assert.strictEqual(rows.length, expected, JSON.stringify(finished));
  }

  // A day on, it is asked afresh.
  const last = rows.at(-1);
  await db.query(`UPDATE property_leads SET created_at = NOW() - INTERVAL '25 hours' WHERE id = $1`, [last.id]);
  rows = await ask(person);
  assert.strictEqual(rows.length, expected + 1, 'yesterday’s request is not today’s');
  await db.query(`UPDATE property_leads SET created_at = NOW() - INTERVAL '23 hours' WHERE id = $1`, [rows.at(-1).id]);
  rows = await ask(person);
  assert.strictEqual(rows.length, expected + 1, 'inside the day it is the same one');
});

test('on PostgreSQL: a copy the desk makes afterwards reads the count from the request', async (t) => {
  if (!LOCAL_DB) return t.skip('needs a local PostgreSQL in DATABASE_URL: this writes requests');
  const [twice, once] = [PEOPLE[3], PEOPLE[4]];
  for (const phone of [twice, once]) {
    await db.query('DELETE FROM demand_leads WHERE phone_key = $1', [phone.slice(-9)]);
    await db.query('DELETE FROM property_leads WHERE phone = $1', [phone]);
  }
  // Asked twice inside the five minutes before the desk next looks.
  await ask(twice);
  const [request] = await ask(twice);
  assert.strictEqual(request.payload.asked_times, 2);
  const [single] = await ask(once);
  assert.strictEqual(await deskCopy(request.id), undefined, 'not on the desk yet');

  await desk.syncDemandLeads(db, { full: true });

  const copy = await deskCopy(request.id);
  assert.ok(copy, 'one entry on the desk');
  assert.strictEqual(copy.metadata.asked_times, 2);
  assert.ok(copy.metadata.asked_again_at);
  assert.strictEqual(copy.metadata.raw_area, 'Kiwatule');
  const entries = await db.query('SELECT message, metadata FROM demand_leads WHERE phone_key = $1', [twice.slice(-9)]);
  assert.strictEqual(entries.rows.length, 1);
  assert.match(desk.leadLine({ ...entries.rows[0], phone: twice, want: 'rent', area: 'Kiwatule', budget: 800000, source: 'whatsapp' }), / — asked twice$/);

  const plain = await deskCopy(single.id);
  assert.ok(plain);
  assert.ok(!('asked_times' in plain.metadata) && !('asked_again_at' in plain.metadata), 'asked once, the copy says nothing about it');
});
