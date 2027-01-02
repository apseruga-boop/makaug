'use strict';

/**
 * Jobs from Phillip: what we ask the team on WhatsApp, tracked until it is done.
 *
 * Arthur, 2 Jan 2027, about the notes going to Ronald and Zamu: "how can we
 * track them? … share them between Ronald and Zam … on their notice boards:
 * you were briefed by Phillip from makaug to do this on WhatsApp. Was this
 * done? And then they have to go in the next time, tick it as completed."
 *
 * A message typed to a member of staff with numbered lines becomes one job per
 * line on their desk, with the words we used. They are asked "Was this done?"
 * the next time they open it; "Yes" closes it, with what the person said when
 * the job asks for an answer, and "Not yet" asks again the next day. Either of
 * them can share a job with the other, or take one of the other's. King sees
 * every one on Team & calls, and can add, move, reopen or drop a job.
 *
 * Phone numbers stay the last three digits here as everywhere on the desk; the
 * phone eye (staffDeskPhoneReveal, kind "job") shows one, and logs it.
 */

const dbDefault = require('../config/database');
const logger = require('../config/logger');
const { hideTypedIdNumbers } = require('../utils/identityPrivacy');

const KAMPALA_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
// A job is asked about once it has had a little time, and once a day after that.
const ASK_AFTER_MS = 2 * 60 * 60 * 1000;
const DONE_SHOWN_DAYS = 7;
const MOST_IN_A_BRIEF = 20;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function httpError(status, message) { const error = new Error(message); error.status = status; return error; }
function oneLine(value, max = 300) { return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max); }
function kampalaDay(value) { return new Date(new Date(value).getTime() + KAMPALA_MS).toISOString().slice(0, 10); }

// ------------------------------------------------------------ reading a message --

const ITEM = /^\s*(\d{1,2})\s*[.)]\s+(\S.*)$/;
const BULLET = /^\s*[•·–-]\s*\S/;
const SIGN_OFF = /^\W*(?:phillip|philip|arthur|sharon)\b.{0,40}$/i;
const WANTS_WORDS_BACK = /\?|\b(?:reply here|tell us|let us know|what (?:he|she|they) says?)\b|\b(?:ask|find out|check)\b.{0,80}\b(?:who|which|whether|what|where|how|if)\b/i;
// "A few things, please:" says nothing about what to do.
const SAYS_WHAT_TO_DO = /\b(?:please|kindly|can you|could you)\s+(?:\w+ly\s+)?(?:call|ring|ask|send|check|listen|find|help|tell|message|post|put|remind|reply|take|confirm)\b/i;
const ENDING = /\(\s*(?:the\s+)?(?:number\s+)?ending\s+(?:in\s+)?(\d{3})\b[^)]*\)|\bnumber\s+ending\s+(?:in\s+)?(\d{3})\b/i;

/** Without WhatsApp's stars, underscores and code marks. */
function plain(text = '') {
  return String(text || '').replace(/```/g, '').replace(/(^|[\s(“"'])[*_~]+(?=\S)/g, '$1').replace(/(\S)[*_~]+(?=$|[\s).,:;!?”"'’])/g, '$1').trim();
}

/** "*Grace Homes* (number ending 100): her 4.5 acres…": who or what it is about, and what is asked. */
function titleAndDetail(first = '', rest = []) {
  const bold = /^\s*\*([^*\n]{2,90})\*\s*/.exec(first);
  const ending = ENDING.exec(first);
  const tail = ending ? (ending[1] || ending[2]) : '';
  let title = '';
  let after = '';
  if (bold && !(/[’']s\s*$/.test(bold[1]) && !tail)) {
    title = plain(bold[1]);
    after = first.slice(bold[0].length);
  } else {
    // "*Musa's* new 4-bedroom home at 650M: which area…" is named by all of it.
    const cut = /^(.{4,90}?)(?:[:.!?]\s|$)/.exec(plain(first));
    title = cut ? cut[1] : plain(first).slice(0, 90);
    after = plain(first).slice(title.length);
  }
  const name = bold && tail ? title.replace(/[’']s$/, '') : '';
  // "(number ending 008)" straight behind the name is part of it, in short.
  after = after.replace(/^\s*\((?:the\s+)?(?:number\s+)?ending\s+(?:in\s+)?\d{3}([^)]*)\)/i, (_whole, more) => (oneLine(more).replace(/^[,;]\s*/, '') ? ` (${oneLine(more).replace(/^[,;]\s*/, '')})` : ''));
  // "*Number ending 104*": somebody whose name we do not have.
  const nameless = /^(?:the\s+)?number\s+ending\b/i.test(title);
  title = `${title.replace(/[’']s$/, (own) => (tail ? '' : own))}${tail && !nameless ? ` (…${tail})` : ''}`;
  const detail = [plain(after).replace(/^[\s:,;.–-]+/, ''), ...rest.map((line) => plain(line))].filter(Boolean).join('\n').trim();
  return { title: oneLine(title, 120), detail: detail.charAt(0).toUpperCase() + detail.slice(1, 900), name: nameless ? '' : name, tail };
}

// "One call, please: Grace (number ending 100) wrote this morning…".
const ONE_PERSON = /(\*[^*\n]{2,60}\*|[\p{L}][\p{L}\p{N}.'’-]*(?:\s+[\p{L}\p{N}.'’-]+){0,3})\s*\((?:the\s+)?(?:number\s+)?ending\s+(?:in\s+)?(\d{3})\b[^)]*\)/u;
const ONE_ASK = /\b(?:one|a)\s+(?:more\s+)?(?:\w+\s+)?(?:call|job|favour|thing|for you)\b[^.!?\n]{0,30}\bplease\b|\bplease\b/i;
const ASKS_NOT_TO = /\b(?:don[’']?t|do\s+not|no\s+need|ignore|stop|leave)\b/i;

/** A message about one person, with nothing numbered: one job, or null. Never one that says not to do something. */
function oneJobInBrief(text = '') {
  const lines = String(text || '').replace(/\r/g, '').split('\n').map((line) => line.trim()).filter((line) => line && !(SIGN_OFF.test(line) && line.length < 60));
  const body = lines.join('\n');
  const hit = ONE_PERSON.exec(body);
  if (!hit || !ONE_ASK.test(body) || !(SAYS_WHAT_TO_DO.test(body) || /\bcalls?\b[^.!?\n]{0,20}\bplease\b/i.test(body))) return null;
  const from = body.lastIndexOf('\n', hit.index) + 1;
  const sentences = body.slice(from).split(/(?<=[.!?])\s+/);
  let seen = 0;
  const at = sentences.findIndex((sentence) => { seen += sentence.length + 1; return from + seen > hit.index + hit[0].length - 1; });
  const about = sentences.slice(Math.max(0, at)).join(' ');
  if (ASKS_NOT_TO.test(about.split(/(?<=[.!?])\s+/)[0])) return null;
  const name = plain(hit[1]).replace(/^(?:for\s+you|please)\s+/i, '');
  const rest = plain(body.slice(hit.index + hit[0].length)).replace(/^[\s:,;.–-]+/, '');
  const detail = oneLine(rest, 900);
  return {
    title: oneLine(`${name} (…${hit[2]})`, 120),
    detail: detail.charAt(0).toUpperCase() + detail.slice(1),
    ask: '',
    needsAnswer: WANTS_WORDS_BACK.test(rest),
    subject: { name, tail: hit[2] }
  };
}

/**
 * The jobs in a message to the team: one for each numbered line, with the
 * lines under it, and the sentence that says what to do with them ("Please
 * call all three"); or one, when it is about one person and nothing is
 * numbered. [] when it asks for nothing we can track.
 */
function jobsInBrief(text = '') {
  const items = [];
  const intro = [];
  let current = null;
  let gap = false;
  const waitingForAsk = () => items.filter((item) => !item.ask);
  for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    const hit = ITEM.exec(raw);
    if (hit && Number(hit[1]) === items.length + 1 && items.length < MOST_IN_A_BRIEF) {
      current = { first: hit[2].trim(), rest: [], ask: '' };
      items.push(current);
      gap = false;
      continue;
    }
    if (!line) { gap = true; continue; }
    if (SIGN_OFF.test(line) && line.length < 60) { current = null; continue; }
    // "Please call all three: we've told them you will", right under the third.
    if (current && !BULLET.test(raw) && /^(?:please|kindly|can you|could you)\b/i.test(plain(line))) {
      for (const item of waitingForAsk()) item.ask = oneLine(plain(line), 400);
      current = null;
      continue;
    }
    if (current && (BULLET.test(raw) || !gap)) { current.rest.push(line); gap = false; continue; }
    current = null;
    if (!items.length) { intro.push(line); continue; }
    // "Please ask each of them…", not "One more thing: …".
    if (/^(?:please|kindly|when you can|if you can|can you|could you|then)\b/i.test(plain(line))) for (const item of waitingForAsk()) item.ask = oneLine(plain(line), 400);
  }
  const opening = oneLine(plain(intro.join(' ')).split(/(?<=[.!?:])\s+/).filter((part) => SAYS_WHAT_TO_DO.test(part) && !/:$/.test(part)).join(' '), 400);
  if (!items.length) return [oneJobInBrief(text)].filter(Boolean);
  return items.map((item) => {
    const read = titleAndDetail(item.first, item.rest);
    const ask = item.ask || opening;
    return {
      title: read.title,
      detail: read.detail,
      ask,
      needsAnswer: read.detail.includes('?') || WANTS_WORDS_BACK.test(ask),
      subject: { name: read.name, tail: read.tail }
    };
  }).filter((item) => item.title);
}

// ------------------------------------------------------------------- who is who --

/** The staff logins that have a calling name: { key, name, user_id, scope }. Practice logins are left out. */
async function people(db = dbDefault) {
  const rows = (await db.query(
    `SELECT id::text AS user_id, first_name, profile_data->>'person_key' AS key, COALESCE(profile_data->>'staff_scope', '') AS scope
       FROM users
      WHERE role = 'moderator' AND status = 'active'
        AND COALESCE(profile_data->>'person_key', '') <> ''
        AND COALESCE(profile_data->>'sandbox', '') <> 'true'
      ORDER BY first_name, created_at`
  )).rows;
  const seen = new Set();
  return rows.filter((row) => !seen.has(row.key) && seen.add(row.key))
    .map((row) => ({ key: row.key, name: oneLine(row.first_name, 40) || row.key, user_id: row.user_id, scope: row.scope || '' }));
}

/** Whose desk a WhatsApp number's owner has: "Zam" on the staff list is Zamu's. */
async function personForName(db, name = '') {
  const clean = (value) => String(value || '').toLowerCase().replace(/[^a-z]/g, '');
  const wanted = clean(String(name || '').split(/\s+/)[0]);
  if (wanted.length < 2) return null;
  const list = await people(db);
  const exact = list.find((person) => clean(person.key) === wanted || clean(person.name) === wanted);
  if (exact) return exact;
  if (wanted.length < 3) return null;
  const near = list.filter((person) => [clean(person.key), clean(person.name)].some((own) => own.startsWith(wanted) || wanted.startsWith(own)));
  return near.length === 1 ? near[0] : null;
}

/** The full number of somebody named with its last three digits, when only one fits. '' otherwise. */
async function phoneOfSubject(db, { name = '', tail = '' } = {}) {
  if (!/^\d{3}$/.test(String(tail || ''))) return '';
  const words = String(name || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 3);
  const digits = (value) => String(value || '').replace(/\D/g, '');
  const pick = (rows) => {
    const byName = rows.filter((row) => words.some((word) => String(row.name || '').toLowerCase().includes(word)));
    const numbers = [...new Set((byName.length ? byName : rows).map((row) => digits(row.phone)).filter((value) => value.length >= 9 && value.endsWith(tail)))];
    return numbers.length === 1 && (byName.length || !words.length || rows.length === 1) ? `+${numbers[0].replace(/^0(?=\d{9}$)/, '256')}` : '';
  };
  const agents = (await db.query(
    `SELECT COALESCE(NULLIF(whatsapp, ''), phone) AS phone, COALESCE(full_name, '') || ' ' || COALESCE(company_name, '') AS name
       FROM agents
      WHERE RIGHT(regexp_replace(COALESCE(NULLIF(whatsapp, ''), phone, ''), '\\D', '', 'g'), 3) = $1
      LIMIT 200`, [tail]).catch(() => ({ rows: [] }))).rows;
  const agent = pick(agents.filter((row) => words.some((word) => String(row.name || '').toLowerCase().includes(word))));
  if (agent) return agent;
  const chats = (await db.query(
    `SELECT phone, COALESCE(metadata->>'contact_name', metadata->>'push_name', '') AS name
       FROM whatsapp_conversation_state
      WHERE RIGHT(regexp_replace(phone, '\\D', '', 'g'), 3) = $1 AND COALESCE(last_message_at, updated_at) > NOW() - INTERVAL '60 days'
      LIMIT 50`, [tail]).catch(() => ({ rows: [] }))).rows;
  return pick(chats);
}

/**
 * The people in these jobs who asked us to stop (King's Do not contact). On
 * 2 Jan 2027 a note asked a caller to ring an agent who had told her colleague
 * two weeks before not to contact him again. "Not interested" on an old call
 * is not that, and does not count. Returns their titles.
 */
async function askedUsToStop(db, items = [], { stopKeys = null } = {}) {
  const found = [];
  for (const item of items.slice(0, MOST_IN_A_BRIEF)) {
    const phone = item.phone || await phoneOfSubject(db, item.subject || {});
    const key = String(phone || '').replace(/\D/g, '').slice(-9);
    if (key.length === 9) found.push({ title: oneLine(item.title, 120), key });
  }
  if (!found.length) return [];
  const stopped = await (stopKeys || require('./callingScreen').askedToStopKeys)(found.map((one) => one.key));
  return found.filter((one) => stopped.has(one.key)).map((one) => one.title);
}

/** What is said instead of sending or keeping such a job. */
function stopWords(titles = []) {
  const who = titles.map((title) => title.replace(/^call\s+/i, '')).join(', ');
  return `${who} asked us to stop contacting them. Take ${titles.length === 1 ? 'this one' : 'these'} out first.`;
}

/** Whether the team has an open job about this number (its last nine digits). */
async function hasOpenJobAbout(db = dbDefault, key = '') {
  if (!/^\d{9}$/.test(String(key || ''))) return false;
  return (await db.query(
    `SELECT 1 FROM staff_jobs WHERE status = 'open' AND RIGHT(regexp_replace(subject_phone, '\\D', '', 'g'), 9) = $1 LIMIT 1`, [String(key)]
  )).rows.length > 0;
}

// -------------------------------------------------------------------- keeping them --

const logLine = (what, by, more = {}) => JSON.stringify([{ at: new Date().toISOString(), what, by: String(by || ''), ...more }]);

/** Write a brief's jobs. The same brief twice writes them once. Returns how many are new. */
async function addBrief(db, { briefId, via = 'whatsapp', from = 'Phillip', text = '', at = new Date(), personKeys = [], items = [], by = '' } = {}) {
  const keys = [...new Set(personKeys.map((key) => String(key || '').trim()).filter(Boolean))];
  if (!UUID_RE.test(String(briefId || '')) || !keys.length) throw httpError(400, 'Say who the jobs are for.');
  let added = 0;
  let position = 0;
  for (const item of items.slice(0, MOST_IN_A_BRIEF)) {
    position += 1;
    const title = oneLine(item.title, 120);
    if (!title) continue;
    const phone = item.phone || await phoneOfSubject(db, item.subject || {});
    const result = await db.query(
      `INSERT INTO staff_jobs (brief_id, position, via, brief_from, brief_text, briefed_at, title, detail, ask, needs_answer, people, subject_name, subject_phone, log, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::text[], $12, $13, $14::jsonb, $15)
       ON CONFLICT (brief_id, position) DO NOTHING`,
      [briefId, position, via === 'king' ? 'king' : 'whatsapp', oneLine(from, 40) || 'Phillip', String(text || '').slice(0, 6000), new Date(at).toISOString(),
        title, String(item.detail || '').slice(0, 900), oneLine(item.ask, 400), item.needsAnswer === true, keys,
        oneLine(item.subject?.name, 90), String(phone || ''), logLine('given', by, { people: keys }), oneLine(by, 80)]
    );
    added += result.rowCount || 0;
  }
  return added;
}

/**
 * A message typed to one of ours from the WhatsApp inbox: its numbered lines go
 * on that person's board. { person, count } or null when there is nothing to track.
 */
async function fromWhatsapp(db = dbDefault, { staffName = '', text = '', messageId = '', at = new Date(), by = '', from = '' } = {}) {
  const items = jobsInBrief(text);
  if (!items.length || !UUID_RE.test(String(messageId || ''))) return null;
  const person = await personForName(db, staffName);
  if (!person) return null;
  const signed = String(text || '').split('\n').map((line) => line.trim()).filter(Boolean).pop() || '';
  const signer = from || (SIGN_OFF.test(signed) ? signed.replace(/[^\p{L}].*$/u, '') : '') || 'Phillip';
  const count = await addBrief(db, { briefId: messageId, via: 'whatsapp', from: signer, text, at, personKeys: [person.key], items, by });
  return { person: person.key, name: person.name, count };
}

// ------------------------------------------------------------------- reading them --

function masked(text = '') { return require('./leadDeskService').maskNumbersForTeam(hideTypedIdNumbers(text)); }

/** One job as the desk shows it: never a full number. */
function forDesk(row, names = new Map(), { now = new Date(), me = '' } = {}) {
  const who = (key) => names.get(key) || key || '';
  const notYetToday = Boolean(row.not_yet_at) && kampalaDay(row.not_yet_at) === kampalaDay(now);
  return {
    id: row.id,
    via: row.via,
    from: row.brief_from,
    briefed_at: row.briefed_at,
    days_open: Math.max(0, Math.round((Date.parse(kampalaDay(now)) - Date.parse(kampalaDay(row.briefed_at))) / DAY_MS)),
    title: masked(row.title),
    detail: masked(row.detail),
    ask: masked(row.ask),
    message: masked(row.brief_text),
    needs_answer: row.needs_answer === true,
    people: (row.people || []).map((key) => ({ key, name: who(key) })),
    mine: Boolean(me) && (row.people || []).includes(me),
    has_phone: Boolean(row.subject_phone),
    status: row.status,
    not_yet: row.not_yet_at ? { at: row.not_yet_at, by: who(row.not_yet_by), note: masked(row.not_yet_note) } : null,
    // Asked when it has had two hours, and not again on a day they said "not yet".
    ask_now: row.status === 'open' && !notYetToday && new Date(now).getTime() - new Date(row.briefed_at).getTime() >= ASK_AFTER_MS,
    done: row.status === 'done' ? { at: row.done_at, by: who(row.done_by), by_me: Boolean(me) && row.done_by === me, answer: masked(row.answer) } : null
  };
}

async function shownRows(db, now = new Date()) {
  return (await db.query(
    `SELECT * FROM staff_jobs
      WHERE status = 'open' OR (status = 'done' AND done_at > $1::timestamptz)
      ORDER BY briefed_at ASC, created_at ASC, position ASC
      LIMIT 400`,
    [new Date(new Date(now).getTime() - DONE_SHOWN_DAYS * DAY_MS).toISOString()]
  )).rows;
}

/** One person's board: theirs to close, the others' open ones, and what was closed this week. */
async function board(db = dbDefault, personKey = '', { now = new Date() } = {}) {
  const me = String(personKey || '').trim();
  if (!me) throw httpError(403, 'Your login has no calling name yet. Ask King.');
  const [rows, team] = await Promise.all([shownRows(db, now), people(db)]);
  const names = new Map(team.map((person) => [person.key, person.name]));
  const all = rows.map((row) => forDesk(row, names, { now, me }));
  const open = all.filter((job) => job.status === 'open');
  const mine = open.filter((job) => job.mine);
  return {
    me,
    // Who a job can be shared with: the people who make the calls.
    team: team.filter((person) => person.key !== me && (person.scope === 'caller' || open.some((job) => job.people.some((item) => item.key === person.key)))).map(({ key, name }) => ({ key, name })),
    mine,
    others: open.filter((job) => !job.mine),
    done: all.filter((job) => job.status === 'done' && (job.mine || job.done.by_me)).sort((a, b) => new Date(b.done.at) - new Date(a.done.at)).slice(0, 30),
    counts: { mine: mine.length, ask_now: mine.filter((job) => job.ask_now).length }
  };
}

/** How many a person has to close, for the red number in the menu. */
async function openCount(db = dbDefault, personKey = '') {
  const row = (await db.query(
    `SELECT COUNT(*)::int AS n FROM staff_jobs WHERE status = 'open' AND ($1::text = '' OR $1::text = ANY(people))`, [String(personKey || '')]
  )).rows[0];
  return Number(row?.n || 0);
}

async function oneJob(db, id) {
  if (!UUID_RE.test(String(id || ''))) throw httpError(400, 'That job was not found.');
  const row = (await db.query('SELECT * FROM staff_jobs WHERE id = $1::uuid', [id])).rows[0];
  if (!row) throw httpError(404, 'That job was not found.');
  return row;
}

/** "Was this done?" answered. done: true closes it; false is "not yet", and it is asked again tomorrow. */
async function answer(db = dbDefault, { id, personKey = '', king = false, done = null, text = '' } = {}) {
  const row = await oneJob(db, id);
  const by = king ? 'King' : String(personKey || '');
  if (!by) throw httpError(403, 'Your login has no calling name yet. Ask King.');
  if (typeof done !== 'boolean') throw httpError(400, 'Say if it was done.');
  if (row.status !== 'open') throw httpError(409, 'This job is closed already.');
  const words = hideTypedIdNumbers(String(text || '').trim().slice(0, 1500));
  if (done && row.needs_answer && words.length < 2) throw httpError(400, 'Type what they said first.');
  const result = await db.query(
    done
      ? `UPDATE staff_jobs SET status = 'done', done_at = NOW(), done_by = $2, answer = $3, log = log || $4::jsonb, updated_at = NOW()
          WHERE id = $1::uuid AND status = 'open' RETURNING *`
      : `UPDATE staff_jobs SET not_yet_at = NOW(), not_yet_by = $2, not_yet_note = $3, log = log || $4::jsonb, updated_at = NOW()
          WHERE id = $1::uuid AND status = 'open' RETURNING *`,
    [row.id, by, words, logLine(done ? 'done' : 'not_yet', by, words ? { text: words.slice(0, 300) } : {})]
  );
  if (!result.rows[0]) throw httpError(409, 'This job is closed already.');
  return result.rows[0];
}

/** Share it with a colleague (both have it, whoever does it ticks it), or take one of theirs. */
async function share(db = dbDefault, { id, by = '', withKey = '' } = {}) {
  const row = await oneJob(db, id);
  if (row.status !== 'open') throw httpError(409, 'This job is closed already.');
  const person = (await people(db)).find((item) => item.key === String(withKey || ''));
  if (!person) throw httpError(400, 'Choose who to share it with.');
  if ((row.people || []).includes(person.key)) return row;
  return (await db.query(
    `UPDATE staff_jobs SET people = array_append(people, $2::text), log = log || $3::jsonb, updated_at = NOW()
      WHERE id = $1::uuid AND NOT ($2::text = ANY(people)) RETURNING *`,
    [row.id, person.key, logLine('shared', by, { with: person.key })]
  )).rows[0] || row;
}

/** Ticked by mistake: open again. The person who closed it, within a day; King at any time. */
async function reopen(db = dbDefault, { id, personKey = '', king = false, now = new Date() } = {}) {
  const row = await oneJob(db, id);
  if (row.status === 'open') return row;
  const own = row.done_by === personKey && new Date(now).getTime() - new Date(row.done_at).getTime() < DAY_MS;
  if (!king && !own) throw httpError(403, 'Only King can open this again.');
  return (await db.query(
    `UPDATE staff_jobs SET status = 'open', done_at = NULL, done_by = NULL, answer = '', log = log || $2::jsonb, updated_at = NOW()
      WHERE id = $1::uuid RETURNING *`,
    [row.id, logLine('reopened', king ? 'King' : personKey)]
  )).rows[0];
}

// -------------------------------------------------------------------------- King --

/** Every job for King: each person's open ones, oldest first, and what was closed this week. */
async function kingBoard(db = dbDefault, { now = new Date(), phoneForPerson = null } = {}) {
  const [rows, team] = await Promise.all([shownRows(db, now), people(db)]);
  const reach = new Map(await Promise.all(team.map(async (person) => [person.key, phoneForPerson ? await reachedUntil(db, person, { phoneForPerson, now }).catch(() => null) : null])));
  const names = new Map(team.map((person) => [person.key, person.name]));
  const jobs = rows.map((row) => forDesk(row, names, { now }));
  const open = jobs.filter((job) => job.status === 'open');
  const done = jobs.filter((job) => job.status === 'done').sort((a, b) => new Date(b.done.at) - new Date(a.done.at));
  return {
    team: team.map((person) => ({
      key: person.key,
      name: person.name,
      open: open.filter((job) => job.people.some((item) => item.key === person.key)).length,
      oldest_days: Math.max(0, ...open.filter((job) => job.people.some((item) => item.key === person.key)).map((job) => job.days_open)),
      done_week: done.filter((job) => job.done.by === person.name).length,
      whatsapp: reach.get(person.key) || null
    })),
    open,
    done,
    counts: { open: open.length, late: open.filter((job) => job.days_open >= 2).length, done_week: done.length }
  };
}

/** King changes a job: who has it, its words, closed, reopened or dropped. */
async function kingChange(db = dbDefault, { id, action = '', personKeys = [], title = '', detail = '', text = '' } = {}) {
  if (action === 'done') return answer(db, { id, king: true, done: true, text: text || 'Closed by King' });
  if (action === 'reopen') return reopen(db, { id, king: true });
  const row = await oneJob(db, id);
  if (action === 'drop') {
    return (await db.query(
      `UPDATE staff_jobs SET status = 'dropped', log = log || $2::jsonb, updated_at = NOW() WHERE id = $1::uuid RETURNING *`, [row.id, logLine('dropped', 'King')]
    )).rows[0];
  }
  if (action === 'give') {
    const known = new Set((await people(db)).map((person) => person.key));
    const keys = [...new Set((Array.isArray(personKeys) ? personKeys : []).map(String))].filter((key) => known.has(key));
    if (!keys.length) throw httpError(400, 'Choose who should do it.');
    return (await db.query(
      `UPDATE staff_jobs SET people = $2::text[], log = log || $3::jsonb, updated_at = NOW() WHERE id = $1::uuid RETURNING *`, [row.id, keys, logLine('given', 'King', { people: keys })]
    )).rows[0];
  }
  if (action === 'edit') {
    const words = oneLine(title, 120);
    if (!words) throw httpError(400, 'A job needs a title.');
    return (await db.query(
      `UPDATE staff_jobs SET title = $2, detail = $3, log = log || $4::jsonb, updated_at = NOW() WHERE id = $1::uuid RETURNING *`,
      [row.id, words, String(detail || '').trim().slice(0, 900), logLine('edited', 'King')]
    )).rows[0];
  }
  throw httpError(400, 'Unknown change.');
}

/** King writes jobs by hand, or puts an earlier message's on the board. */
async function kingAdd(db = dbDefault, { personKeys = [], title = '', detail = '', needsAnswer = false, message = '', briefedAt = '', from = '', items = null, by = 'King', stopKeys = null } = {}) {
  const known = new Set((await people(db)).map((person) => person.key));
  const keys = [...new Set((Array.isArray(personKeys) ? personKeys : []).map(String))].filter((key) => known.has(key));
  if (!keys.length) throw httpError(400, 'Choose who should do it.');
  const at = briefedAt ? new Date(briefedAt) : new Date();
  if (Number.isNaN(at.getTime()) || at.getTime() > Date.now() + 60 * 1000) throw httpError(400, 'That time is not right.');
  const given = Array.isArray(items)
    ? items.map((item) => ({
      title: item.title,
      detail: item.detail,
      ask: item.ask,
      needsAnswer: item.needs_answer === true,
      // Two people can share the last three digits: King may say which one.
      phone: /^\d{9,15}$/.test(String(item.phone || '').replace(/\D/g, '')) ? `+${String(item.phone).replace(/\D/g, '').replace(/^0?(?=7\d{8}$)/, '256')}` : '',
      subject: { name: item.name, tail: item.tail }
    }))
    : (message && !title ? jobsInBrief(message) : [{ title, detail, needsAnswer: needsAnswer === true, subject: {} }]);
  if (!given.some((item) => oneLine(item.title))) throw httpError(400, 'A job needs a title.');
  const stop = await askedUsToStop(db, given, { stopKeys });
  if (stop.length) throw httpError(409, stopWords(stop));
  const briefId = require('crypto').randomUUID();
  const count = await addBrief(db, { briefId, via: message ? 'whatsapp' : 'king', from: from || (message ? 'Phillip' : 'Arthur'), text: message, at, personKeys: keys, items: given, by });
  return { brief_id: briefId, count };
}

// --------------------------------------------- whether a message still reaches them --

const SAY_HI_DAYS_AHEAD = 3;

/**
 * The makaug number writes only to people who wrote to it in the last seven
 * days (whatsappWebBridgeService), the team included: somebody who reads our
 * notes and never answers stops getting them. { until, stopped, say_hi } for
 * one of the team, or null when the rule is off or we do not have their number.
 */
async function reachedUntil(db = dbDefault, person = {}, { phoneForPerson = () => '', now = new Date(), bridge = null } = {}) {
  const rule = bridge || require('./whatsappWebBridgeService');
  if (!rule.onlyToPeopleWhoWrote()) return null;
  const digits = String(phoneForPerson(person) || '').replace(/\D/g, '');
  if (digits.length < 9) return null;
  const row = (await db.query(
    `SELECT MAX(created_at) AS at FROM whatsapp_messages
      WHERE direction = 'inbound' AND message_type <> 'call' AND user_phone = ANY($1::text[])`, [[digits, `+${digits}`]]
  )).rows[0];
  const until = row?.at ? new Date(new Date(row.at).getTime() + rule.wroteWithinDays() * DAY_MS) : null;
  const left = until ? until.getTime() - new Date(now).getTime() : 0;
  return { until: until ? until.toISOString() : null, stopped: left <= 0, say_hi: left <= SAY_HI_DAYS_AHEAD * DAY_MS };
}

/** The line on their desk that asks for a "Hi", a few days before our messages stop. null when there is no need. */
async function sayHi(db = dbDefault, personKey = '', options = {}) {
  const person = (await people(db)).find((item) => item.key === String(personKey || ''));
  const reach = person ? await reachedUntil(db, person, options) : null;
  return reach?.say_hi ? { until: reach.until, stopped: reach.stopped, link: require('./filmLinkService').helloLink() } : null;
}

// ------------------------------------------------------------------ a morning word --

const REMINDED = 'staff_jobs_reminded';

/** What somebody with jobs still open from before today is sent, once in the morning of a working day. */
function reminderText({ name = '', jobs = [], siteUrl = 'https://makaug.com' } = {}) {
  const shown = jobs.slice(0, 8);
  const more = jobs.length - shown.length;
  const one = jobs.length === 1;
  return [
    `☀️ Good morning${name ? ` ${name}` : ''}! ${one ? 'This job from Phillip is' : 'These jobs from Phillip are'} still open on your makaug board:`,
    '',
    ...shown.map((job, index) => (one ? `• ${job.title}` : `${index + 1}. ${job.title}`)),
    ...(more > 0 ? [`…and ${more} more`] : []),
    '',
    `If ${one ? 'it is done, please tick it' : 'some are done, please tick them'} on your dashboard: ${String(siteUrl).replace(/^https?:\/\//, '').replace(/\/+$/, '')}/staff-dashboard`,
    `If ${one ? 'it is' : 'one is'} stuck, press *Not yet* and tell us why, or share it with a colleague.`,
    '',
    'Thank you 🙏'
  ].join('\n');
}

/** Monday to Friday, nine to ten in Kampala, not on a day the office is closed. */
function remindersGoNow(now = new Date()) {
  const k = new Date(new Date(now).getTime() + KAMPALA_MS);
  if ([0, 6].includes(k.getUTCDay()) || k.getUTCHours() !== 9) return false;
  return !require('../config/staffClosedDays').isStaffClosedDay(k.toISOString().slice(0, 10));
}

async function remindTeam(db = dbDefault, { now = new Date(), phoneForPerson = () => '', deliver = null, waits = null, dryRun = false } = {}) {
  if (!dryRun && !remindersGoNow(now)) return { sent: 0, list: [] };
  const today = kampalaDay(now);
  const team = await people(db);
  const list = [];
  let sent = 0;
  for (const person of team) {
    const open = (await board(db, person.key, { now })).mine.filter((job) => kampalaDay(job.briefed_at) < today);
    if (!open.length) continue;
    const to = phoneForPerson(person);
    const body = reminderText({ name: person.name, jobs: open });
    if (dryRun || !to) { list.push({ person: person.key, jobs: open.length, body, sent: false, why: to ? 'dry_run' : 'no_number' }); continue; }
    const already = (await db.query(
      `SELECT 1 FROM audit_logs WHERE action = $1 AND details->>'person' = $2 AND details->>'day' = $3 LIMIT 1`, [REMINDED, person.key, today]
    )).rows.length > 0;
    if (already) continue;
    // It would only wait, one more every morning. Their desk asks them for a "Hi" instead.
    if (await (waits || require('./whatsappWebBridgeService').waitsForThem)(to)) { list.push({ person: person.key, jobs: open.length, body, sent: false, why: 'has_not_written' }); continue; }
    await db.query('INSERT INTO audit_logs (actor_id, action, details) VALUES ($1, $2, $3::jsonb)', ['makaug_assistant', REMINDED, JSON.stringify({ person: person.key, day: today, jobs: open.length })]);
    await (deliver || require('./leadHandoffService').deliverWhatsapp)({ to, body, kind: 'staff_jobs_reminder', leadId: null, nonce: `${person.key}:${today}` });
    sent += 1;
    list.push({ person: person.key, jobs: open.length, body, sent: true });
  }
  return { sent, list };
}

let timer = null;

/** Looks every ten minutes; STAFF_JOBS_REMINDER=off stops it. */
function startStaffJobsReminder(db = dbDefault, { phoneForPerson = () => '' } = {}) {
  if (timer || !process.env.DATABASE_URL || String(process.env.STAFF_JOBS_REMINDER || '').toLowerCase() === 'off') return null;
  const { startStaggeredInterval } = require('../utils/schedulerStagger');
  const { observeJob } = require('../utils/memoryLog');
  const tick = async () => {
    if (!remindersGoNow()) return;
    try {
      const result = await remindTeam(db, { phoneForPerson });
      if (result.sent) logger.info('Staff reminded of their open jobs', { sent: result.sent });
    } catch (error) {
      logger.warn('Staff could not be reminded of their open jobs', { error: error.message || String(error) });
    }
  };
  timer = startStaggeredInterval('staff_jobs_reminder', () => observeJob('staff_jobs_reminder', tick), 10 * 60_000);
  return timer;
}

module.exports = {
  addBrief,
  answer,
  askedUsToStop,
  board,
  forDesk,
  fromWhatsapp,
  hasOpenJobAbout,
  jobsInBrief,
  kingAdd,
  kingBoard,
  kingChange,
  openCount,
  people,
  personForName,
  phoneOfSubject,
  reachedUntil,
  reminderText,
  remindersGoNow,
  remindTeam,
  reopen,
  sayHi,
  share,
  startStaffJobsReminder,
  stopWords
};
