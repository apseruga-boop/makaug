'use strict';

// Next-day follow-up calls for people who post a listing on the website themselves (23 Dec 2026).
// Pure checks always run. Queue checks run against a throwaway PostgreSQL given as
// POSTER_FOLLOWUP_TEST_DB (a URL for an empty scratch database). Fixture people are made up
// and use placeholder numbers in the 7010001xx range only.

if (process.env.POSTER_FOLLOWUP_TEST_DB) process.env.DATABASE_URL = process.env.POSTER_FOLLOWUP_TEST_DB;
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const fu = require('../services/onlinePosterFollowUp');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('label and payment / ID wording', () => {
  assert.equal(fu.onlinePosterLabel({ posted_day: '2026-12-23' }), 'New online poster · posted 2026-12-23 · follow up payment and ID');
  assert.equal(fu.onlinePosterReason({ paid: false, id_on_file: true, title: 'Two bed', area: 'Ntinda' }), 'Paid: no · ID on file: yes · Two bed · Ntinda');
  assert.equal(fu.onlinePosterReason({ paid: true, id_on_file: false }), 'Paid: yes · ID on file: no');
});

test('due from the next Kampala day, only while a post is pending or live', () => {
  const rows = [
    { phone_key: '701000101', phone: '+256701000101', full_name: 'Fixture A', status: 'pending', posted_day: '2026-12-23', paid: false, id_on_file: true },
    { phone_key: '701000102', phone: '+256701000102', full_name: 'Fixture B', status: 'rejected', posted_day: '2026-12-23', paid: false, id_on_file: true },
    { phone_key: '701000103', phone: '+256701000103', full_name: 'Fixture C', status: 'approved', posted_day: '2026-12-24', paid: true, id_on_file: false }
  ];
  assert.deepEqual(fu.pickOnlinePosters(rows, { today: '2026-12-23' }), [], 'nothing on the day they post');
  const next = fu.pickOnlinePosters(rows, { today: '2026-12-24' });
  assert.deepEqual(next.map((p) => p.phone_key), ['701000101'], 'rejected post stays out');
  assert.equal(next[0].id_on_file, true);
  const later = fu.pickOnlinePosters(rows, { today: '2026-12-30' });
  assert.deepEqual(later.map((p) => p.phone_key), ['701000101', '701000103'], 'a missed day is not lost');
});

test('start day is the day this was agreed, and the selection uses the Posted on website channel rules', () => {
  assert.equal(fu.ONLINE_POSTER_FOLLOWUP_FROM, '2026-12-23');
  const sql = fu.onlinePosterRowsSql();
  assert.match(sql, /channelSql|END = 'website'/);
  assert.match(sql, /NOT LIKE '%broker%'/);
  assert.match(sql, /p\.agent_id IS NULL/);
  assert.doesNotMatch(sql, /id_number AS|id_document_url AS/, 'no ID details are selected');
});

test('wiring: posters go near the top of Get new agents, and no message is sent', () => {
  const s = read('services/callingScreen.js');
  assert.match(s, /out\.splice\(beforeOwn, 0, \.\.\.posters\);/);
  assert.match(s, /if \(c\.online_poster\) return 87;/);
  const m = read('services/onlinePosterFollowUp.js');
  assert.doesNotMatch(m, /sendWhatsApp|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM/i);
});

// ------------------------------------------------------------------ database --

const dbOpt = { skip: !process.env.POSTER_FOLLOWUP_TEST_DB && 'Needs a throwaway PostgreSQL (POSTER_FOLLOWUP_TEST_DB).' };
const SCHEMA = fs.readFileSync(path.join(__dirname, 'fixtures', 'online-poster-followup-schema.sql'), 'utf8');

// Kampala is UTC+3. 10:00 Kampala = 07:00 UTC.
const at = (day, hhmm = '10:00') => new Date(new Date(day + 'T' + hhmm + ':00+03:00').toISOString());

async function setup() {
  const pg = require('../config/database');
  await pg.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pg.query(SCHEMA);
  return pg;
}

async function post(pg, { key, name = 'Fixture poster', status = 'pending', day, time = '11:00', via = 'website', source = 'website', agent = null, paid = null, idNumber = null, idDoc = null, title = 'Fixture flat' }) {
  await pg.query(
    'INSERT INTO properties (title, area, lister_name, lister_phone, status, listed_via, source, agent_id, lister_paid_until, id_number, id_document_url, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)',
    [title, 'Ntinda', name, '+256' + key, status, via, source, agent, paid, idNumber, idDoc, at(day, time)]
  );
}

const TASK = { key: 'new_agents', name: 'Get new agents', queue_kind: 'new_agents', active: true, config: { cooldown_days: null, max_no_answer: 3 }, outcomes: [] };

async function queue(person, now) {
  const c = require('../services/callingScreen');
  return c.eligibleQueue(TASK, person, { now, tasks: [TASK] });
}

test('queue: next-day website posters near the top, with label, paid and ID yes/no', dbOpt, async () => {
  const pg = await setup();
  // Due: posted 23 Dec (Kampala), pending, ID given, not paid.
  await post(pg, { key: '701000101', name: 'Fixture Poster A', day: '2026-12-23', idNumber: 'FIXTURE-ID' });
  // Posted late on 23 Dec UTC but already 24 Dec in Kampala (00:30 Kampala): due on 25 Dec, not 24 Dec.
  await post(pg, { key: '701000102', name: 'Fixture Poster B', day: '2026-12-24', time: '00:30', status: 'approved', paid: '2027-01-24' });
  // Posted 24 Dec Kampala: not due on 24 Dec.
  await post(pg, { key: '701000103', name: 'Fixture Poster C', day: '2026-12-24', time: '09:00' });
  // Rejected / deleted / hidden: out.
  await post(pg, { key: '701000104', status: 'rejected', day: '2026-12-23' });
  await post(pg, { key: '701000105', status: 'deleted', day: '2026-12-23' });
  await post(pg, { key: '701000106', status: 'hidden', day: '2026-12-23' });
  // Older website poster (before the start day), live: out.
  await post(pg, { key: '701000107', status: 'approved', day: '2026-10-16' });
  // Broker-dashboard post by an agent: out.
  const agentId = (await pg.query("INSERT INTO agents (full_name, phone, status) VALUES ('Fixture Agent', '+256701000108', 'approved') RETURNING id")).rows[0].id;
  await post(pg, { key: '701000108', via: 'broker_dashboard', source: 'broker_dashboard', agent: agentId, status: 'approved', day: '2026-12-23' });
  // Found online and WhatsApp posts: out.
  await post(pg, { key: '701000109', via: 'found_online', source: 'found_online_property_source_v1', status: 'approved', day: '2026-12-23' });
  await post(pg, { key: '701000110', via: 'whatsapp', source: 'whatsapp_employee_intake', agent: agentId, status: 'approved', day: '2026-12-23' });
  // Blocked / asked not to be contacted: out.
  await post(pg, { key: '701000111', day: '2026-12-23' });
  await pg.query("INSERT INTO call_blocks (phone_key, reason) VALUES ('701000111', 'do_not_contact')");
  await post(pg, { key: '701000112', day: '2026-12-23' });
  await pg.query("INSERT INTO agent_prospects (phone, phone_key, do_not_contact) VALUES ('+256701000112', '701000112', true)");
  // Now a current agent: out (existing rule).
  await post(pg, { key: '701000113', day: '2026-12-23' });
  await pg.query("INSERT INTO agents (full_name, whatsapp, status) VALUES ('Fixture Agent Two', '0701000113', 'approved')");
  // Other numbers on the caller's list, to check the order.
  for (const k of ['701000120', '701000121']) {
    await pg.query("INSERT INTO outreach_list_numbers (person_key, list_day, full_name, phone, phone_key, accepted) VALUES ('fixturecaller', '2026-12-24', 'Fixture list', $1, $2, true)", ['+256' + k, k]);
  }
  // A lead, to check posters come before leads.
  await pg.query("INSERT INTO leads (source, category, metadata, created_at) VALUES ('website', 'rent', $1, $2)", [JSON.stringify({ phone: '+256701000122', name: 'Fixture lead' }), at('2026-12-23')]);

  const sameDay = await queue('fixturecaller', at('2026-12-23', '15:00'));
  assert.ok(!sameDay.some((c) => c.online_poster), 'nobody is offered on the day they post');
  assert.ok(!sameDay.some((c) => c.phone_key === '701000101'), 'not offered the same day through the old listing or lead route either');

  const q = await queue('fixturecaller', at('2026-12-24', '09:00'));
  const keys = q.map((c) => c.phone_key);
  assert.deepEqual(keys.filter((k) => q.find((c) => c.phone_key === k).online_poster), ['701000101'], 'only the due poster');
  const a = q.find((c) => c.phone_key === '701000101');
  assert.equal(a.source_label, 'New online poster · posted 2026-12-23 · follow up payment and ID');
  assert.match(a.reason, /^Paid: no · ID on file: yes/);
  assert.ok(!JSON.stringify(q).includes('FIXTURE-ID'), 'ID details never reach the caller');
  assert.ok(keys.indexOf('701000101') < keys.indexOf('701000120'), 'before the caller list');
  assert.ok(keys.indexOf('701000101') < keys.indexOf('701000122'), 'before leads');
  for (const k of ['701000104', '701000105', '701000106', '701000107', '701000108', '701000110', '701000111', '701000112', '701000113']) {
    assert.ok(!keys.includes(k), k + ' stays out');
  }

  const q25 = await queue('fixturecaller', at('2026-12-25', '09:00'));
  const b = q25.find((c) => c.phone_key === '701000102');
  assert.ok(b && b.online_poster, 'Kampala date decides the posting day');
  assert.equal(b.source_label, 'New online poster · posted 2026-12-24 · follow up payment and ID');
  assert.match(b.reason, /^Paid: yes · ID on file: no/);
  assert.ok(q25.some((c) => c.phone_key === '701000103' && c.online_poster));
  assert.ok(q25.some((c) => c.phone_key === '701000101' && c.online_poster), 'still queued days later if nobody called');

  // Once a call is logged (spoke), the poster leaves the queue.
  await pg.query("INSERT INTO call_attempts (person_key, task_key, phone, phone_key, status, outcome, spoke, shown_at, wrapped_at) VALUES ('fixturecaller', 'new_agents', '+256701000101', '701000101', 'done', 'interested', true, $1, $1)", [at('2026-12-24', '10:00')]);
  const q26 = await queue('fixturecaller', at('2026-12-26', '09:00'));
  assert.ok(!q26.some((c) => c.phone_key === '701000101'), 'leaves once a call is logged');
});

test('queue: a due callback still comes before a next-day poster', dbOpt, async () => {
  const pg = await setup();
  await post(pg, { key: '701000101', day: '2026-12-23' });
  await pg.query("INSERT INTO call_attempts (person_key, task_key, phone, phone_key, status, outcome, shown_at, wrapped_at, callback_at) VALUES ('fixturecaller', 'new_agents', '+256701000130', '701000130', 'done', 'call_back', $1, $1, $2)", [at('2026-12-23', '10:00'), new Date(Date.now() - 3600000)]);
  const q = await queue('fixturecaller', at('2026-12-24', '09:00'));
  const keys = q.map((c) => c.phone_key);
  assert.ok(keys.indexOf('701000130') >= 0 && keys.indexOf('701000130') < keys.indexOf('701000101'), JSON.stringify(keys));
});

test('queue: a poster whose listing is rejected after posting drops out', dbOpt, async () => {
  const pg = await setup();
  await post(pg, { key: '701000101', day: '2026-12-23' });
  assert.ok((await queue('fixturecaller', at('2026-12-24'))).some((c) => c.phone_key === '701000101'));
  await pg.query("UPDATE properties SET status = 'rejected' WHERE lister_phone = '+256701000101'");
  assert.ok(!(await queue('fixturecaller', at('2026-12-25'))).some((c) => c.phone_key === '701000101'));
});
