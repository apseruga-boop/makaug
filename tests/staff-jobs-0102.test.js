'use strict';

/**
 * Jobs from Phillip (Arthur, 2 Jan 2027): what the team is asked on WhatsApp is
 * on their own dashboard, with "Was this done?", shared between the two of
 * them, and King sees what is open and what is done.
 * Every name and number here is made up.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const jobs = require('../services/staffJobs');
const { isStaffSharedKingTool } = require('../utils/staffSharedKingTools');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const ID = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;

// ------------------------------------------------------------ reading a message --
test('each numbered line is a job: who it is about, what is asked, and what to do', () => {
  const list = jobs.jobsInBrief(`Hi Testa 👋 Two short calls for you, please. We can't write to these agents, because this number only sends to people who wrote to it in the last 7 days:

1. *Grace Homes* (number ending 110): her 4.5 acres at USD 5M, is it in Makerere or Kitende?
2. *Musa Realtors* (ending 112): his plots on Hoima Road (UGX 70M), which town or village? His page also has no photo yet: he can send one here.

Please ask each of them to send *hi* to this number, so that our messages reach them again. Then reply here with what they say, and we'll put their listings right.

Phillip, makaug.com`);
  assert.deepStrictEqual(list.map((job) => job.title), ['Grace Homes (…110)', 'Musa Realtors (…112)']);
  assert.strictEqual(list[0].detail, 'Her 4.5 acres at USD 5M, is it in Makerere or Kitende?');
  assert.match(list[1].detail, /^His plots on Hoima Road/);
  assert.match(list[0].ask, /^Please ask each of them to send hi to this number/);
  assert.deepStrictEqual(list[0].subject, { name: 'Grace Homes', tail: '110' });
  assert.ok(list.every((job) => job.needsAnswer), 'a question is asked, so its answer is typed');
});

test('lines under a number stay with it, and what to do is taken from the nearest sentence', () => {
  const list = jobs.jobsInBrief(`Hi Testa 👋 A few things, please:

1. *Blue Test Property* (number ending 111) replied last night that he wants to rejoin. He had 80 properties live.
2. *Henry Testa* (ending 106) replied the same this morning.
Please call both: we've told them you will.

3. *Grace Testa's* new 4-bedroom home with boys' quarters at 650M: which area and district is it in?
4. *Warehouse on 2 acres in Mpererwe* (USD 2.5M)
• Grace (number ending 108): makaug.com/p/a1b2c3d4
• Musa (ending 113): makaug.com/p/b2c3d4e5

Please ask Grace and Musa who holds it, or whether they work together.

Phillip, makaug.com`);
  assert.strictEqual(list.length, 4);
  assert.strictEqual(list[0].ask, "Please call both: we've told them you will.");
  assert.strictEqual(list[0].detail, 'Replied last night that he wants to rejoin. He had 80 properties live.');
  assert.strictEqual(list[0].needsAnswer, false, 'a call to make: nothing has to be typed');
  assert.match(list[2].title, /^Grace Testa's new 4-bedroom home with boys' quarters at 650M$/);
  assert.match(list[2].detail, /^Which area and district is it in\?$/);
  assert.match(list[3].detail, /• Grace \(number ending 108\): makaug\.com\/p\/a1b2c3d4\n• Musa/);
  assert.strictEqual(list[3].needsAnswer, true, '"ask … who holds it"');
  assert.strictEqual(list[3].subject.tail, '', 'about a place, not a person');
});

test('somebody with no name yet, and a last paragraph about something else', () => {
  const list = jobs.jobsInBrief(`Hi Testa 👋

1. *Number ending 104*, new today: a 2-bedroom house in Kira at UGX 40M.
2. The *10 acres in Gayaza*: who holds it, Grace or Musa?

One more thing: when you log a call, please ask them to spell the name they want on their page 🙏

Phillip, makaug.com`);
  assert.deepStrictEqual(list.map((job) => [job.title, job.subject.name, job.subject.tail, job.ask]), [['Number ending 104', '', '104', ''], ['The 10 acres in Gayaza', '', '', '']]);
  assert.strictEqual(list[0].detail, 'New today: a 2-bedroom house in Kira at UGX 40M.');
});

test('a message about one person, with nothing numbered, is one job', () => {
  const one = jobs.jobsInBrief(`Hi Testa 👋 Musa's properties from last night are live now, and the other house was already on makaug.

One call, please: Joanie (number ending 107) wrote this morning that he missed our calls.

Phillip, makaug.com`);
  assert.deepStrictEqual(one, [{ title: 'Joanie (…107)', detail: 'Wrote this morning that he missed our calls.', ask: '', needsAnswer: false, subject: { name: 'Joanie', tail: '107' } }]);
  const voice = jobs.jobsInBrief(`Hi Testa 👋 One for you, please: *Grace B* (number ending 108) sent 4 photos and a voice note today, and our assistant can't make out the Luganda.

Please reply here with what she says: what it is, for sale or rent, the place and the price.

Phillip, makaug.com`);
  assert.strictEqual(voice.length, 1);
  assert.strictEqual(voice[0].title, 'Grace B (…108)');
  assert.match(voice[0].detail, /^Sent 4 photos and a voice note today.*Please reply here with what she says/);
  assert.strictEqual(voice[0].needsAnswer, true);
});

test('a message with nothing numbered, or a price list, is not a list of jobs', () => {
  for (const text of ['Hi Testa, thank you for today!', "One change to this morning's list, please: *don't call Grace* (number ending 109).", 'Meet at 2. Bring the forms.', '', '3. a list that starts at three', 'Thank you 🙏 Grace (number ending 108) is live now.', 'Please ignore the note about Grace (number ending 108).']) {
    assert.deepStrictEqual(jobs.jobsInBrief(text), [], text);
  }
});

// -------------------------------------------------------------- a stand-in table --
function table() {
  const state = { rows: [], audits: [], team: [
    { user_id: ID(1), first_name: 'Ronnie', key: 'ronnie', scope: 'caller' },
    { user_id: ID(2), first_name: 'Zamira', key: 'zamira', scope: 'caller' },
    { user_id: ID(3), first_name: 'Shona', key: 'shona', scope: 'staff' }
  ] };
  const find = (id) => state.rows.find((row) => row.id === id);
  const log = (row, json) => { row.log = [...row.log, ...JSON.parse(json)]; };
  const query = async (sql, params = []) => {
    const q = String(sql).replace(/\s+/g, ' ').trim();
    if (/FROM users WHERE role = 'moderator'/.test(q)) return { rows: state.team };
    if (/FROM agents WHERE RIGHT/.test(q)) return { rows: params[0] === '100' ? [{ phone: '0700000100', name: 'Grace Homes' }, { phone: '+256700009100', name: 'Somebody Else' }] : [] };
    if (/FROM whatsapp_conversation_state/.test(q)) return { rows: params[0] === '101' ? [{ phone: '256700000101', name: 'Musa' }] : [] };
    if (/^INSERT INTO staff_jobs/.test(q)) {
      if (state.rows.some((row) => row.brief_id === params[0] && row.position === params[1])) return { rows: [], rowCount: 0 };
      state.rows.push({ id: ID(10 + state.rows.length), brief_id: params[0], position: params[1], via: params[2], brief_from: params[3], brief_text: params[4], briefed_at: params[5], title: params[6], detail: params[7], ask: params[8], needs_answer: params[9], people: params[10], subject_name: params[11], subject_phone: params[12], log: JSON.parse(params[13]), status: 'open', not_yet_at: null, not_yet_by: null, not_yet_note: '', done_at: null, done_by: null, answer: '' });
      return { rows: [], rowCount: 1 };
    }
    if (/^SELECT \* FROM staff_jobs WHERE id = /.test(q)) return { rows: [find(params[0])].filter(Boolean).map((row) => ({ ...row })) };
    if (/^SELECT \* FROM staff_jobs WHERE status = 'open' OR/.test(q)) return { rows: state.rows.filter((row) => row.status === 'open' || (row.status === 'done' && new Date(row.done_at) > new Date(params[0]))).map((row) => ({ ...row })) };
    if (/^SELECT COUNT\(\*\)::int AS n FROM staff_jobs/.test(q)) return { rows: [{ n: state.rows.filter((row) => row.status === 'open' && (!params[0] || row.people.includes(params[0]))).length }] };
    if (/^UPDATE staff_jobs SET status = 'done'/.test(q)) { const row = find(params[0]); if (!row || row.status !== 'open') return { rows: [] }; Object.assign(row, { status: 'done', done_at: new Date().toISOString(), done_by: params[1], answer: params[2] }); log(row, params[3]); return { rows: [row] }; }
    if (/^UPDATE staff_jobs SET not_yet_at/.test(q)) { const row = find(params[0]); Object.assign(row, { not_yet_at: new Date().toISOString(), not_yet_by: params[1], not_yet_note: params[2] }); log(row, params[3]); return { rows: [row] }; }
    if (/^UPDATE staff_jobs SET people = array_append/.test(q)) { const row = find(params[0]); row.people = [...row.people, params[1]]; log(row, params[2]); return { rows: [row] }; }
    if (/^UPDATE staff_jobs SET people = \$2/.test(q)) { const row = find(params[0]); row.people = params[1]; log(row, params[2]); return { rows: [row] }; }
    if (/^UPDATE staff_jobs SET status = 'open'/.test(q)) { const row = find(params[0]); Object.assign(row, { status: 'open', done_at: null, done_by: null, answer: '' }); log(row, params[1]); return { rows: [row] }; }
    if (/^UPDATE staff_jobs SET status = 'dropped'/.test(q)) { const row = find(params[0]); row.status = 'dropped'; log(row, params[1]); return { rows: [row] }; }
    if (/^SELECT 1 FROM audit_logs/.test(q)) return { rows: state.audits.filter((entry) => entry.person === params[1] && entry.day === params[2]) };
    if (/^INSERT INTO audit_logs/.test(q)) { state.audits.push(JSON.parse(params[2])); return { rows: [], rowCount: 1 }; }
    throw new Error(`not expected: ${q.slice(0, 90)}`);
  };
  return { state, db: { query } };
}

const NOTE = 'Hi Ronnie 👋\n\n1. *Grace Homes* (number ending 100): is it Kira or Kitende?\n2. *Musa* (ending 101): he has a buyer.\n\nPlease call both of them.\n\nPhillip, makaug.com';
const AGO = (hours) => new Date(Date.now() - hours * 3600 * 1000);

test('a numbered message to one of ours is on their board once, from whoever signed it', async () => {
  const { db, state } = table();
  const made = await jobs.fromWhatsapp(db, { staffName: 'Ronnie', text: NOTE, messageId: ID(90), at: AGO(3), by: 'king' });
  assert.deepStrictEqual(made, { person: 'ronnie', name: 'Ronnie', count: 2 });
  assert.strictEqual((await jobs.fromWhatsapp(db, { staffName: 'Ronnie', text: NOTE, messageId: ID(90), at: AGO(3) })).count, 0, 'the same message twice');
  assert.deepStrictEqual(state.rows.map((row) => [row.brief_from, row.subject_phone]), [['Phillip', '+256700000100'], ['Phillip', '+256700000101']], 'the number is found by its ending and the name');
  // "Zam" on the staff list is Zamira's login; a stranger and a chat with no numbers are nobody's job.
  assert.strictEqual((await jobs.fromWhatsapp(db, { staffName: 'Zam', text: NOTE, messageId: ID(91) })).person, 'zamira');
  assert.strictEqual(await jobs.fromWhatsapp(db, { staffName: 'Arthur', text: NOTE, messageId: ID(92) }), null);
  assert.strictEqual(await jobs.fromWhatsapp(db, { staffName: 'Ronnie', text: 'Thank you for today', messageId: ID(93) }), null);
});

test('"Was this done?": words when it needs them, not yet until tomorrow, and closed once for both', async () => {
  const { db, state } = table();
  await jobs.fromWhatsapp(db, { staffName: 'Ronnie', text: NOTE, messageId: ID(90), at: AGO(26) });
  let board = await jobs.board(db, 'ronnie');
  assert.deepStrictEqual(board.counts, { mine: 2, ask_now: 2 });
  assert.deepStrictEqual(board.team.map((person) => person.name), ['Zamira'], 'shared with who makes the calls');
  const [first, second] = board.mine;
  assert.ok(!JSON.stringify(board).includes('700000100'), 'never a full number');
  assert.strictEqual(first.has_phone, true);

  await assert.rejects(jobs.answer(db, { id: first.id, personKey: 'ronnie', done: true }), /Type what they said first/);
  await assert.rejects(jobs.answer(db, { id: first.id, personKey: 'ronnie' }), /Say if it was done/);
  await jobs.answer(db, { id: first.id, personKey: 'ronnie', done: true, text: 'Kitende. My NIN is CF88012345KLMN, call 0772123456' });
  await jobs.answer(db, { id: second.id, personKey: 'ronnie', done: false, text: 'Not picking up' });

  board = await jobs.board(db, 'ronnie');
  assert.deepStrictEqual(board.counts, { mine: 1, ask_now: 0 }, 'not asked again today');
  assert.strictEqual(board.done[0].done.answer, 'Kitende. My NIN is [ID number, King only], call …456');
  const tomorrow = await jobs.board(db, 'ronnie', { now: new Date(Date.now() + 24 * 3600 * 1000) });
  assert.strictEqual(tomorrow.counts.ask_now, 1, 'asked again the next day');

  // Shared: both have it, and whoever does it ticks it.
  await jobs.share(db, { id: second.id, by: 'ronnie', withKey: 'zamira' });
  assert.strictEqual((await jobs.board(db, 'zamira')).mine.length, 1);
  await jobs.answer(db, { id: second.id, personKey: 'zamira', done: true });
  assert.strictEqual((await jobs.board(db, 'ronnie')).mine.length, 0);
  await assert.rejects(jobs.answer(db, { id: second.id, personKey: 'ronnie', done: true }), /closed already/);
  await assert.rejects(jobs.reopen(db, { id: second.id, personKey: 'ronnie' }), /Only King/);
  await jobs.reopen(db, { id: second.id, personKey: 'zamira' });
  assert.strictEqual((await jobs.board(db, 'ronnie')).mine.length, 1);
  assert.deepStrictEqual(state.rows[1].log.map((entry) => entry.what), ['given', 'not_yet', 'shared', 'done', 'reopened']);
  await assert.rejects(jobs.board(db, ''), /no calling name/);
});

test('a job given a moment ago is on the board but not asked about yet', async () => {
  const { db } = table();
  await jobs.fromWhatsapp(db, { staffName: 'Ronnie', text: NOTE, messageId: ID(90), at: AGO(0.5) });
  assert.deepStrictEqual((await jobs.board(db, 'ronnie')).counts, { mine: 2, ask_now: 0 });
});

test('King sees every job, moves it, adds one by hand, closes and drops', async () => {
  const { db, state } = table();
  await jobs.kingAdd(db, { personKeys: ['ronnie'], message: NOTE, briefedAt: AGO(50).toISOString() });
  let king = await jobs.kingBoard(db);
  assert.deepStrictEqual(king.counts, { open: 2, late: 2, done_week: 0 });
  assert.deepStrictEqual(king.team.map((person) => [person.name, person.open]), [['Ronnie', 2], ['Zamira', 0], ['Shona', 0]]);
  const [one, two] = king.open;
  await jobs.kingChange(db, { id: one.id, action: 'give', personKeys: ['zamira', 'nobody'] });
  await jobs.kingChange(db, { id: two.id, action: 'done', text: 'He told me himself' });
  await jobs.kingAdd(db, { personKeys: ['ronnie', 'zamira'], title: 'Ring Frank about the plots in Kira', needsAnswer: true });
  king = await jobs.kingBoard(db);
  assert.deepStrictEqual(king.open.map((job) => [job.title, job.people.map((person) => person.key).join('+'), job.via, job.from]), [
    ['Grace Homes (…100)', 'zamira', 'whatsapp', 'Phillip'], ['Ring Frank about the plots in Kira', 'ronnie+zamira', 'king', 'Arthur']]);
  assert.deepStrictEqual([king.done[0].done.by, king.done[0].done.answer], ['King', 'He told me himself']);
  await jobs.kingChange(db, { id: one.id, action: 'drop' });
  assert.strictEqual((await jobs.kingBoard(db)).open.length, 1);
  await assert.rejects(jobs.kingChange(db, { id: two.id, action: 'give', personKeys: ['nobody'] }), /Choose who/);
  const items = [{ title: 'Call Musa (…101)', name: 'Musa', tail: '101', phone: '0700000101' }, { title: 'Call Jane (…105)', name: 'Jane', tail: '105' }, { title: 'Call Joy (…106)', name: 'Joy', tail: '106', phone: 'not a number' }];
  assert.strictEqual((await jobs.kingAdd(db, { personKeys: ['zamira'], message: 'Hi', items })).count, 3);
  assert.deepStrictEqual(state.rows.slice(-3).map((row) => row.subject_phone), ['+256700000101', '', ''], 'King may say which number it is');
  await assert.rejects(jobs.kingAdd(db, { personKeys: ['ronnie'], title: ' ' }), /needs a title/);
  await assert.rejects(jobs.kingAdd(db, { personKeys: [], title: 'x' }), /Choose who/);
  await assert.rejects(jobs.kingChange(db, { id: two.id, action: 'sell' }), /Unknown change/);
});

// ------------------------------------------------------------- the morning word --
test('the morning word: working days at nine, jobs from before today, once', async () => {
  assert.strictEqual(jobs.remindersGoNow(new Date('2027-01-04T06:20:00Z')), true, 'Monday 9:20 in Kampala');
  for (const [at, why] of [['2027-01-04T05:50:00Z', 'before nine'], ['2027-01-04T07:05:00Z', 'after ten'], ['2027-01-02T06:20:00Z', 'Saturday'], ['2027-01-01T06:20:00Z', 'office closed']]) {
    assert.strictEqual(jobs.remindersGoNow(new Date(at)), false, why);
  }
  const { db } = table();
  const now = new Date('2027-01-04T06:20:00Z');
  await jobs.fromWhatsapp(db, { staffName: 'Ronnie', text: NOTE, messageId: ID(90), at: new Date('2027-01-02T07:00:00Z') });
  await jobs.fromWhatsapp(db, { staffName: 'Zam', text: NOTE, messageId: ID(91), at: new Date('2027-01-04T05:00:00Z') });
  const sent = [];
  const go = (waits) => jobs.remindTeam(db, { now, phoneForPerson: (person) => (person.key === 'ronnie' ? '+256700000102' : ''), waits: async () => waits, deliver: async (message) => { sent.push(message); return { status: 'queued' }; } });
  assert.deepStrictEqual((await go(true)).list.map((item) => [item.person, item.why]), [['ronnie', 'has_not_written']], 'nothing piles up for somebody our messages do not reach');
  assert.strictEqual(sent.length, 0);
  await go(false); await go(false);
  assert.strictEqual(sent.length, 1, 'once a day, and not about what was asked this morning');
  assert.strictEqual(sent[0].body, [
    '☀️ Good morning Ronnie! These jobs from Phillip are still open on your makaug board:', '',
    '1. Grace Homes (…100)', '2. Musa (…101)', '',
    'If some are done, please tick them on your dashboard: makaug.com/staff-dashboard',
    'If one is stuck, press *Not yet* and tell us why, or share it with a colleague.', '', 'Thank you 🙏'
  ].join('\n'));
  assert.match(jobs.reminderText({ name: 'Ronnie', jobs: [{ title: 'Grace (…100)' }] }), /^☀️ Good morning Ronnie! This job from Phillip is still open on your makaug board:\n\n• Grace \(…100\)\n\nIf it is done, please tick it on/);
});

test('our number writes only to people who wrote lately, the team too: their desk asks for a "Hi" in time', async () => {
  const wrote = { '256700000102': '2026-12-28T13:21:00Z', '256700000103': '2026-12-20T09:00:00Z', '256700000104': '2027-01-02T09:00:00Z' };
  const { db: base } = table();
  const db = { query: async (sql, params) => (/SELECT MAX\(created_at\) AS at FROM whatsapp_messages/.test(sql)
    ? (assert.match(sql, /direction = 'inbound' AND message_type <> 'call'/), { rows: [{ at: wrote[params[0][0]] || null }] }) : base.query(sql, params)) };
  const bridge = { onlyToPeopleWhoWrote: () => true, wroteWithinDays: () => 7 };
  const now = new Date('2027-01-02T09:30:00Z');
  const ask = (tail, more = {}) => jobs.sayHi(db, 'ronnie', { now, bridge, phoneForPerson: () => (tail ? `+256700000${tail}` : ''), ...more });
  const soon = await ask('102');
  assert.deepStrictEqual([soon.until, soon.stopped], ['2027-01-04T13:21:00.000Z', false]);
  assert.match(soon.link, /^https:\/\/wa\.me\/\d+\?text=Hi%20makaug$/);
  assert.strictEqual((await ask('103')).stopped, true, 'it stopped days ago');
  assert.strictEqual((await ask('105')).stopped, true, 'never wrote');
  assert.strictEqual(await ask('104'), null, 'wrote this morning');
  assert.strictEqual(await ask(''), null, 'we do not have their number');
  assert.strictEqual(await ask('102', { bridge: { onlyToPeopleWhoWrote: () => false, wroteWithinDays: () => 7 } }), null, 'the rule is off');
});

// --------------------------------------------------------------------- who may --
test('staff use their own board; King’s list stays King’s', () => {
  const id = ID(10);
  assert.strictEqual(isStaffSharedKingTool('/desk/jobs', 'GET'), true);
  for (const what of ['answer', 'share', 'take', 'reopen']) assert.strictEqual(isStaffSharedKingTool(`/desk/jobs/${id}/${what}`, 'POST'), true, what);
  for (const [p, m] of [['/king/jobs', 'GET'], ['/king/jobs', 'POST'], [`/king/jobs/${id}`, 'POST'], ['/desk/jobs', 'POST'], [`/desk/jobs/${id}/drop`, 'POST'], [`/desk/jobs/${id}/answer`, 'GET']]) assert.strictEqual(isStaffSharedKingTool(p, m), false, `${m} ${p}`);
  const routes = read('routes/staffDesk.js');
  assert.match(routes, /router\.post\('\/desk\/jobs\/:id\/answer'[\s\S]{0,80}const pk = needMe\(req\);/, 'a staff login always acts as itself');
  assert.strictEqual((routes.match(/kingOnly\(req\);/g) || []).length, 3);
  assert.match(read('services/staffDeskPhoneReveal.js'), /FROM staff_jobs WHERE id = \$1 AND status = 'open'/, 'the eye shows a number only while the job is open');
});

test('the Hi line: on the card, alone when there is no job, and only to WhatsApp', async () => {
  const empty = { me: 'ronnie', team: [], mine: [], others: [], done: [], counts: { mine: 0, ask_now: 0 } };
  const show = async (data) => { const { api } = page(); await api.init({ api: async () => data }); return [api.homeCard(), api.boardSection()]; };
  const link = 'https://wa.me/256700000000?text=Hi%20makaug';
  for (const html of await show({ ...empty, mine: [JOB], say_hi: { link, stopped: false } })) assert.match(html, /Please send us a Hi\.<\/span><a class="sd-btn"[^>]*href="https:\/\/wa\.me\/256700000000\?text=Hi%20makaug"[^>]*>👋 Send Hi</);
  const [alone] = await show({ ...empty, say_hi: { link, stopped: true } });
  assert.match(alone, /data-sj-hi/); assert.ok(!/Jobs from Phillip/.test(alone));
  assert.strictEqual((await show({ ...empty, say_hi: null }))[0], '');
  assert.strictEqual((await show({ ...empty, say_hi: { link: 'javascript:alert(1)' } }))[0], '');
});

test('nobody is asked to ring somebody who asked us to stop: told before it goes', async () => {
  const { db, state } = table();
  const stopKeys = async (keys) => new Set(keys.filter((key) => key === '700000100'));
  assert.deepStrictEqual(await jobs.askedUsToStop(db, jobs.jobsInBrief(NOTE), { stopKeys }), ['Grace Homes (…100)']);
  await assert.rejects(jobs.kingAdd(db, { personKeys: ['ronnie'], message: NOTE, stopKeys }), (error) => error.status === 409 && error.message === 'Grace Homes (…100) asked us to stop contacting them. Take this one out first.');
  assert.strictEqual(state.rows.length, 0, 'none of it is kept');
  assert.strictEqual(jobs.stopWords(['Call Grace (…100)', 'Call Musa (…101)']), 'Grace (…100), Musa (…101) asked us to stop contacting them. Take these out first.');
  assert.deepStrictEqual(await jobs.askedUsToStop(db, [{ title: 'The 10 acres in Gayaza' }], { stopKeys }), [], 'about nobody in particular');
  const admin = read('routes/admin.js');
  const route = admin.slice(admin.indexOf("router.post('/whatsapp/conversations/:phone/reply'"));
  assert.ok(route.indexOf('staffJobs.askedUsToStop(') > 0 && route.indexOf('staffJobs.askedUsToStop(') < route.indexOf('queueWhatsappWebBridgeMessage('), 'before the message goes');
  const claim = read('services/callingExtras.js');
  assert.match(claim, /const stop = dnc \|\| \(await calling\.askedToStopKeys\(\[key\]\)\)\.has\(key\);/);
  assert.match(claim, /hasOpenJobAbout\(db, key\)/, 'a job on the board lets them ring somebody an old call marked not interested');
});

test('King can take back what was dropped or closed by a slip, and somebody is never kept from their work', async () => {
  const { db, state } = table();
  await jobs.fromWhatsapp(db, { staffName: 'Ronnie', text: NOTE, messageId: ID(90), at: new Date(Date.now() - 864e5) });
  const id = state.rows[0].id;
  await jobs.kingChange(db, { id, action: 'drop' });
  assert.strictEqual((await jobs.kingBoard(db)).open.some((job) => job.id === id), false);
  await jobs.kingChange(db, { id, action: 'reopen' });
  assert.strictEqual((await jobs.kingBoard(db)).open.some((job) => job.id === id), true);
  const king = read('assets/king-team.js');
  assert.match(king, /data-kt-job-undo>Undo</);
  assert.match(king, /jobsSend\('\/king\/jobs\/' \+ J\.undo, \{ action: 'reopen' \}/);
  const desk = read('assets/staff-jobs.js');
  assert.match(desk, /S\.err\[job\.id\] && S\.failed === job\.id \? '<button type="button" class="sd-btn ghost" data-sj-later/, 'a line that is down: a way on to the desk');
  assert.match(desk, /later\.onclick = function \(\) \{ closeAsk\(true\); \};/, 'and the next visit asks again');
  assert.match(desk, /if \(!later\) try \{ sessionStorage\.setItem/);
});

test('wiring: the inbox puts numbered messages to staff on their board, and the server reminds', () => {
  const admin = read('routes/admin.js');
  assert.match(admin, /source !== 'ai' && req\.body\.board !== false && \(delivery\.sent \|\| queuedForBridge\)[\s\S]{0,260}fromWhatsapp\(db,/);
  assert.match(read('server.js'), /startStaffJobsReminder\(db, \{ phoneForPerson: whatsappRoutes\.staffPhoneForPerson \}\)/);
  const html = read('index.html');
  assert.ok(html.indexOf('/assets/staff-jobs.js') > 0 && html.indexOf('/assets/staff-jobs.js') < html.indexOf('/assets/staff-desk.js'));
  const desk = read('assets/staff-desk.js');
  assert.match(desk, /\+ jobsHtml\('homeCard'\)\n\s+\+ blackboardHomeCard\(\)/);
  assert.match(desk, /\+ jobsHtml\('boardSection'\)/);
  assert.match(desk, /window\.makaugCalling\.busy\(\)\) return;/, 'never in front of a calling session');
  assert.match(read('assets/calling-screen.js'), /busy: function \(\) \{ return Boolean\(S\); \}/);
  assert.match(read('assets/king-team.js'), /'\/king\/jobs\/' \+ id/);
});

// -------------------------------------------------------------- what they read --
function page() {
  const store = {};
  const context = vm.createContext({
    window: {}, localStorage: { getItem: () => context.lang || null }, sessionStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } },
    document: { querySelector: () => null, querySelectorAll: () => [] }, setTimeout, Date, console
  });
  vm.runInContext(read('assets/staff-jobs.js'), context);
  return { api: context.window.makaugJobs, context };
}
const JOB = { id: ID(10), via: 'whatsapp', from: 'Phillip', briefed_at: '2027-01-02T07:23:00Z', days_open: 2, title: 'Grace Homes (…100)', detail: 'Is it <b>Kira</b>? makaug.com/p/a1b2c3d4.', ask: '', message: NOTE, needs_answer: true, people: [{ key: 'ronnie', name: 'Ronnie' }], mine: true, has_phone: false, status: 'open', not_yet: null, ask_now: true, done: null };

test('the words on the desk: who asked, when, and "Was this done?", in nine languages', async () => {
  const { api, context } = page();
  await api.init({ api: async () => ({ me: 'ronnie', team: [{ key: 'zamira', name: 'Zamira' }], mine: [JOB], others: [{ ...JOB, id: ID(11), mine: false, people: [{ key: 'zamira', name: 'Zamira' }] }], done: [], counts: { mine: 1, ask_now: 1 } }) });
  const home = api.homeCard();
  assert.match(home, /Jobs from Phillip/);
  assert.match(home, /Phillip from makaug asked you this on WhatsApp, Sat,? 2 Jan,? (?:at )?10:23\./);
  assert.match(home, /Was this done\?<\/b><button type="button" class="sd-btn" data-sj-yes>✓ Yes, done<\/button>/);
  assert.match(home, /data-sj-share="zamira">👥 Share with Zamira/);
  assert.match(home, /Is it &lt;b&gt;Kira&lt;\/b&gt;\? <a href="https:\/\/makaug\.com\/p\/a1b2c3d4"/, 'nothing typed is run as a page');
  assert.ok(!/data-sj-hi/.test(home), 'nothing to ask');
  assert.match(api.boardSection(), /Zamira&#39;s open jobs/);
  assert.match(api.boardSection(), /data-sj-take>🙋 I will do it/);
  const words = api.words;
  const keys = Object.keys(words.en);
  assert.strictEqual(Object.keys(words).length, 9);
  for (const [lang, own] of Object.entries(words)) {
    for (const key of keys) {
      assert.ok(own[key], `${lang}: ${key}`);
      assert.deepStrictEqual((own[key].match(/\{\w+\}/g) || []).sort(), (words.en[key].match(/\{\w+\}/g) || []).sort(), `${lang}: ${key} names the same things`);
    }
  }
  context.lang = 'lg';
  assert.match(api.homeCard(), /Kyakoleddwa\?/);
});
