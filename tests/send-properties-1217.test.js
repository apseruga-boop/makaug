'use strict';

/**
 * "Send your properties", not "say Hi" (Arthur, 17 Dec 2026): "rather than tell them to say
 * hi to the WhatsApp, because that prolongs the process, tell them send properties to this
 * WhatsApp number... once they send them through, then the message is welcome to makaug...
 * then we send them the video... and we say that the property has been saved... it goes into
 * review... personalized... update the dashboard... properties reviewed based on the calls
 * made... so you can see the number... and the text message."
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../config/database');
const scripts = require('../services/callingScripts');
const { ROUTES } = require('../services/callingRoutes');
const followThrough = require('../services/callingFollowThrough');
const hub = require('../services/teamHub');
const recall = require('../services/callingRecall');
const callProps = require('../services/callingProperties');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const WA = '0780 863 394';
const AGENT_ID = '0e0e0e0e-0000-4000-8000-000000001217';
const PHONE = '+256700000217';
const RONALD_USER = '0e0e0e0e-0000-4000-8000-0000000012aa';

test('the agent calls ask for their properties on WhatsApp; leads and payments still ask for a Hello', () => {
  for (const key of ['cold_call', 'found_online', 'existing_contact', 'say_hi']) {
    const en = scripts.VARIANTS[key].en.filter((st) => st[2] === 'hello');
    const lg = scripts.VARIANTS[key].lg.filter((st) => st[2] === 'hello');
    assert.strictEqual(en.length, 1, `${key}: one must-ask`);
    assert.strictEqual(lg.length, 1, `${key}: one must-ask in Luganda`);
    assert.match(en[0][1], /send your properties/i, key);
    assert.ok(en[0][1].includes(WA), key);
    assert.doesNotMatch(en[0][1], /"Hi"|"Hello"/, key);
    assert.match(lg[0][1], /ebifo byo/, key);
    assert.ok(lg[0][1].includes(WA), key);
    // Nothing in these calls asks for a Hi any more.
    for (const st of [...scripts.VARIANTS[key].en, ...scripts.VARIANTS[key].lg]) assert.doesNotMatch(st[1], /"Hi"/, `${key}: ${st[0]}`);
  }
  for (const key of ['lead_follow_up', 'payment_follow_up']) {
    assert.ok(scripts.VARIANTS[key].en.some((st) => st[2] === 'hello' && /"Hello"|"Hi"/.test(st[1])), key);
  }
  assert.ok(scripts.CLOSE_CHECKS.new_agents.includes(scripts.PROPS_CHECK));
  assert.ok(!scripts.CLOSE_CHECKS.new_agents.includes(scripts.HELLO_CHECK));
  assert.ok(scripts.CLOSE_CHECKS.say_hi.includes(scripts.PROPS_CHECK));
  assert.ok(scripts.CLOSE_CHECKS.payments.includes(scripts.HELLO_CHECK));
  assert.match(scripts.PROPS_CHECK, /^Asked them to send their properties on WhatsApp to makaug on 0780 863 394/);
  assert.match(scripts.COACH.en.hi, /send their properties on WhatsApp/);
});

test('the re-call tab is "Ask to send properties" in all nine languages', () => {
  assert.strictEqual(scripts.SAY_HI.label.en, 'Ask to send properties');
  assert.strictEqual(scripts.SAY_HI.hint.en, 'Said yes, no properties on WhatsApp yet');
  for (const kind of ['label', 'hint', 'ask']) {
    assert.deepStrictEqual(Object.keys(scripts.SAY_HI[kind]).sort(), ['ac', 'am', 'ar', 'en', 'lg', 'ny', 'rn', 'sm', 'sw'], kind);
    for (const [lang, text] of Object.entries(scripts.SAY_HI[kind])) assert.doesNotMatch(text, /\bHi\b(?! \{name\})/, `${kind}.${lang}`);
  }
  for (const text of Object.values(scripts.SAY_HI.ask)) { assert.match(text, /\{name\}/); assert.ok(text.includes(WA)); }
  assert.strictEqual(scripts.VARIANTS.say_hi.label, 'Ask to send properties');
});

test('the after-call texts ask them to send their properties to the WhatsApp number', () => {
  const first = Object.fromEntries(scripts.FIRST_TEXTS.map((t) => [t.key, t]));
  // Photos and videos, with a description (Arthur, 17 Dec 2026).
  assert.match(first.first_agent.text, /Please send your properties on WhatsApp to 0780 863 394: photos and videos, with a description \(area, price\)\. We'll set up your agent account when the first one arrives\./);
  assert.match(first.first_owner.text, /Please send your place on WhatsApp to 0780 863 394: photos and videos, with a description/);
  for (const t of [first.first_agent, first.first_owner]) {
    assert.doesNotMatch(t.text, /Reply Hi|WhatsApp Hi/);
    assert.doesNotMatch(t.text_lg, /Weereza Hi/);
    assert.match(t.text_lg, /Tuweereze/);
    assert.ok(t.text.replace('{name}', 'Grace Nakato').replace('{caller}', 'Ronald').length <= 306, `${t.key} stays within two SMS`);
  }
  const sayHi = scripts.SMS_TEXTS.find((t) => t.key === 'say_hi');
  assert.strictEqual(sayHi.label, 'Send properties on WhatsApp');
  assert.match(sayHi.text, /Please send your properties on WhatsApp to 0780 863 394: photos and videos of each, with a description/);
  assert.match(require('../services/callingContact').smsText('en', 'ronald'), /Send your properties there: photos and videos of each, with a description \(the area and the price\)/);
  assert.match(require('../services/callingContact').smsText('lg', 'ronald'), /Tuweereze ebifo byo eyo: ebifaananyi ne vidiyo/);
});

test('the call script asks for the first property while they talk, with the same steps and outcomes', () => {
  const na = ROUTES.new_agents.nodes;
  assert.match(na.say_hi_now.say, /send your first property to \{wa\}: photos and videos, with a description: what it is, the area and the price\?/);
  assert.strictEqual(na.say_hi_now.hi_check, true);
  assert.ok(na.say_hi_now.replies[0][0].includes(`“${scripts.CALLING_TEXT.en.v2_hi_check}”`), 'the reply names the button as it is');
  assert.match(na.how.say, /You send your properties to us on WhatsApp at \{wa\}: photos and videos of each, with a description/);
  assert.match(na.close_ask.say, /send your first property on WhatsApp now to \{wa\}/);
  const sh = ROUTES.say_hi.nodes;
  assert.match(sh.open.say, /Could you send us your first property at \{wa\} now while we are talking/);
  for (const [name, tree] of Object.entries({ new_agents: ROUTES.new_agents, say_hi: ROUTES.say_hi })) {
    for (const [id, node] of Object.entries(tree.nodes)) {
      if (node && node.say) assert.doesNotMatch(node.say, /"Hi"|“Hi”/, `${name}.${id}`);
      for (const r of (node && node.replies) || []) assert.doesNotMatch(r[0], /\bHi\b/, `${name}.${id}: ${r[0]}`);
    }
  }
  // The ids and outcomes the wrap-up and King count are unchanged.
  assert.strictEqual(na.think_will_hi.end.outcome, 'will_say_hi');
  assert.strictEqual(na.hi_see_first.end.outcome, 'hi_arrived');
  assert.strictEqual(sh.sh_hi_place.end.outcome, 'hi_arrived');
  assert.strictEqual(scripts.CALLING_TEXT.en.v2_hi_check, 'Arrived on WhatsApp?');
  for (const words of Object.values(scripts.CALLING_TEXT)) {
    for (const k of ['v2_hi_check', 'v2_hi_yes', 'v2_hi_no']) assert.doesNotMatch(String(words[k] || ''), /\bHi\b/, k);
  }
});

/** A database for one pending calling profile, and what was asked of it. */
function fakeDb({ fullName = 'Testa Brian', status = 'pending', heldAt = null, filmSent = false, agentId = AGENT_ID } = {}) {
  const calls = [];
  const queued = [];
  const state = { status, fullName, heldAt, filmSent };
  const query = async (sql, params = []) => {
    const text = String(sql);
    calls.push({ sql: text, params });
    if (/FROM agents WHERE removed_at IS NULL AND status = 'pending' AND agent_application_channel/.test(text)) {
      return { rows: state.status === 'pending' ? [{ id: agentId, full_name: state.fullName, whatsapp: PHONE, phone: PHONE, status: state.status, agent_application_channel: 'calling_interested' }] : [] };
    }
    if (/FROM call_attempts/.test(text) && /outcome = ANY/.test(text)) return { rows: [{ id: 'call-1217', person_key: 'ronald', callback_at: null, checklist: {} }] };
    if (/SELECT first_name FROM users/.test(text)) return { rows: [{ first_name: 'Ronald' }] };
    if (/SELECT metadata FROM agent_prospects/.test(text)) return { rows: [{ metadata: state.heldAt ? { held_for_name_at: state.heldAt } : {} }] };
    if (/UPDATE agents SET status = 'approved'/.test(text)) {
      state.status = 'approved';
      return { rows: [{ id: agentId, full_name: state.fullName, greeting_name: state.fullName, whatsapp: PHONE, phone: PHONE, status: 'approved', welcome_sent_at: null, id_number: 'never-in-a-session' }] };
    }
    if (/explainer_video_sent/.test(text) && /^\s*SELECT/.test(text)) return { rows: state.filmSent ? [{ '?column?': 1 }] : [] };
    if (/INSERT INTO audit_logs/.test(text) && /explainer_video_sent/.test(text)) { state.filmSent = true; return { rows: [] }; }
    if (/INSERT INTO outbound_message_queue/.test(text)) {
      const meta = params.map((p) => { try { return JSON.parse(p); } catch (_e) { return null; } }).find((p) => p && p.message_kind);
      const payload = params.map((p) => { try { return JSON.parse(p); } catch (_e) { return null; } }).find((p) => p && (p.text || p.media_url || p.mediaUrl));
      queued.push({ kind: meta ? meta.message_kind : '', text: payload ? String(payload.text || payload.caption || '') : '' });
      return { rows: [{ id: queued.length }] };
    }
    return { rows: [] };
  };
  return { calls, queued, state, query };
}

async function withFakes(fake, run) {
  const saved = { query: db.query, send: hub.send, people: hub.staffPeople };
  const sent = [];
  db.query = fake.query;
  hub.send = async (input, opts) => { sent.push({ input, opts }); return { id: sent.length }; };
  hub.staffPeople = async () => [{ user_id: RONALD_USER, name: 'Ronald', person_key: 'ronald' }];
  try {
    return await run(sent);
  } finally {
    db.query = saved.query;
    hub.send = saved.send;
    hub.staffPeople = saved.people;
  }
}

test('a called agent\'s first property approves them, with a welcome by name from the caller who rang', async () => {
  const fake = fakeDb({ fullName: 'Testa Brian' });
  await withFakes(fake, async (sent) => {
    const now = new Date('2026-12-17T08:05:00Z');
    const got = await followThrough.onFirstProperty({ phone: PHONE, now });
    assert.ok(got.agent, 'approved');
    assert.strictEqual(got.message, [
      'Hi Testa Brian! 👋 Welcome to makaug.com, and thank you for sending your properties. Ronald told us they were coming.',
      '',
      'Your agent account is ready, with 3 free days to load your places. Our team checks each property before it goes live, and I\'ll confirm each one here. Your page, the agent terms and a one-minute video on how to post follow shortly.'
    ].join('\n'));
    const approve = fake.calls.find((c) => /UPDATE agents SET status = 'approved'/.test(c.sql));
    assert.strictEqual(approve.params[1], 'Sent their first property after a call with Ronald');
    const call = fake.calls.find((c) => /UPDATE call_attempts/.test(c.sql) && /sent_property_at/.test(c.sql));
    assert.ok(call, 'the call is marked');
    assert.strictEqual(call.params[4], 'Sent their first property: help them load the rest');
    assert.strictEqual(call.params[5], true);
    const audit = fake.calls.find((c) => /calling_said_hi_approved/.test(c.sql));
    assert.strictEqual(JSON.parse(audit.params[0]).via, 'whatsapp_property');
    assert.strictEqual(sent.length, 0, 'the caller is not bothered when it went well');
  });
});

test('no real name anywhere: a kind hello, the property still saved, and the caller told it was a property', async () => {
  const fake = fakeDb({ fullName: 'tiktok.com' });
  await withFakes(fake, async (sent) => {
    const got = await followThrough.onFirstProperty({ phone: PHONE, whatsappName: '', now: new Date('2026-12-17T08:05:00Z') });
    assert.strictEqual(got.held, true);
    assert.strictEqual(got.agent, null);
    assert.match(got.message, /^Hi! 👋 Welcome to makaug\.com, and thank you for sending your properties\. Ronald told us they were coming\./);
    assert.match(got.message, /each property you send here is saved for our team to check/);
    assert.doesNotMatch(got.message, /tiktok/i);
    assert.ok(!fake.calls.some((c) => /UPDATE agents SET status = 'approved'/.test(c.sql)));
    assert.strictEqual(sent.length, 1);
    assert.match(sent[0].input.body, /^The agent on •••217 sent their first property on WhatsApp at/);
    assert.match(sent[0].input.body, /with their property saved for review/);
  });
});

test('their WhatsApp name stands in for a stand-in name; not for anyone else, nor when the assistant is off', async () => {
  // Its own profile id: the name it is given is remembered for that profile.
  const fake = fakeDb({ fullName: 'Unnamed', agentId: '0e0e0e0e-0000-4000-8000-000000001218' });
  await withFakes(fake, async () => {
    const got = await followThrough.onFirstProperty({ phone: PHONE, whatsappName: 'Testaro Homes', now: new Date('2026-12-17T08:05:00Z') });
    assert.ok(got.agent);
    assert.match(got.message, /^Hi Testaro/);
  });
  const notCalled = fakeDb({ status: 'approved' });
  await withFakes(notCalled, async () => {
    assert.strictEqual(await followThrough.onFirstProperty({ phone: PHONE }), null);
  });
  const off = fakeDb();
  await withFakes(off, async () => {
    assert.strictEqual(await followThrough.onFirstProperty({ phone: PHONE, conversationControl: { ai_mode: 'off' } }), null);
    assert.strictEqual(off.calls.length, 0);
  });
});

test('on WhatsApp: the welcome first, then the agent film once, then the welcome pack after the "Saved"', async () => {
  const route = require('../routes/whatsapp').__test;
  const fake = fakeDb({ fullName: 'Testa Brian' });
  const timers = [];
  const savedTimeout = global.setTimeout;
  global.setTimeout = (fn, ms) => { timers.push(ms); return { unref() {} }; };
  try {
    await withFakes(fake, async () => {
      const got = await route.welcomeCalledAgentOnFirstProperty({ phone: '256700000217', runtime: { language: 'en', whatsappName: 'Testa Brian' } });
      assert.ok(got.agent);
    });
  } finally {
    global.setTimeout = savedTimeout;
  }
  assert.deepStrictEqual(fake.queued.map((q) => q.kind), ['calling_property_welcome', 'explainer_video_agent'], 'welcome, then the film');
  assert.match(fake.queued[0].text, /^Hi Testa Brian! 👋 Welcome to makaug\.com, and thank you for sending your properties\./);
  assert.ok(timers.includes(route.CALLED_PROPERTY_PACK_DELAY_MS), 'the welcome pack waits for the "Saved" reply');
  assert.strictEqual(route.CALLED_PROPERTY_PACK_DELAY_MS, 120000);
  // A film they already had is not sent again.
  const again = fakeDb({ fullName: 'Testa Brian', filmSent: true });
  global.setTimeout = () => ({ unref() {} });
  try {
    await withFakes(again, async () => { await route.welcomeCalledAgentOnFirstProperty({ phone: '256700000217', runtime: {} }); });
  } finally {
    global.setTimeout = savedTimeout;
  }
  assert.deepStrictEqual(again.queued.map((q) => q.kind), ['calling_property_welcome']);
  // The posting session keeps the agent's working fields only.
  const kept = route.calledAgentForSession({ id: AGENT_ID, full_name: 'Testa Brian', whatsapp: PHONE, id_number: 'secret', status: 'pending' });
  assert.deepStrictEqual(kept, { id: AGENT_ID, full_name: 'Testa Brian', whatsapp: PHONE, status: 'approved' });
});

test('the intake opens the approved posting session for a called agent\'s first property', () => {
  const source = read('routes/whatsapp.js');
  const at = source.indexOf('let selfAgent = await findApprovedAgentByPhone(phone) || await findPendingAgentByPhone(phone);');
  assert.ok(at > 0);
  const branch = source.slice(at, at + 1600);
  assert.match(branch, /if \(selfAgent && selfAgent\.status === 'pending'\) \{\s+const welcomed = await welcomeCalledAgentOnFirstProperty\(\{ phone, runtime \}\)/);
  assert.match(branch, /if \(welcomed\?\.agent\) selfAgent = calledAgentForSession\(welcomed\.agent\);/);
  // The runtime hands over their WhatsApp name, language and whether the assistant may answer.
  assert.match(source, /whatsappName: normalizeInput\(inboundMetadata\.push_name \|\| ''\) \|\| contactName,\n\s+language: sessionLang,\n\s+conversationControl\n/);
});

test('their welcome pack says the property they sent is with the team, and asks for the next one', () => {
  const welcome = require('../services/agentWelcomeService');
  const text = welcome.buildApprovedMessage({ agent: { id: 'a1217', full_name: 'Testa Brian' }, listings: 0, in_review: 1 });
  assert.match(text, /The property you sent is with our team for review\./);
  assert.match(text, /Send your next property:/);
  assert.match(welcome.buildApprovedMessage({ agent: { id: 'a1217', full_name: 'Testa Brian' }, listings: 0, in_review: 3 }), /The 3 properties you sent are with our team for review\./);
  assert.match(welcome.buildApprovedMessage({ agent: { id: 'a1217', full_name: 'Testa Brian' } }), /Send your first property:/);
});

test('a yes to listing is done when their first property arrives, not when they say Hi', () => {
  assert.strictEqual(recall.recallDone('interested', { saidHi: true, sentProperty: false }), false);
  assert.strictEqual(recall.recallDone('interested', { saidHi: false, sentProperty: true }), true);
  assert.strictEqual(recall.recallDone('will_say_hi', { saidHi: true }), false);
  assert.strictEqual(recall.recallDone('signed_up', { sentProperty: true }), true);
  assert.strictEqual(recall.recallDone('promised', { saidHi: true }), true, 'a payment promise: writing to us is enough');
  assert.strictEqual(recall.recallDueAt({ outcome: 'interested', at: new Date('2026-12-15T08:00:00Z') }, false).toISOString(), '2026-12-16T08:00:00.000Z');
  assert.strictEqual(recall.recallDueAt({ outcome: 'interested', at: new Date('2026-12-15T08:00:00Z') }, true), null);
});

test('the re-call board reads their properties since the call and counts only theirs', async () => {
  const NOW = new Date('2026-12-17T08:00:00Z');
  const ago = (h) => new Date(NOW.getTime() - h * 3600000).toISOString();
  const calls = [];
  const saved = db.query;
  db.query = async (sql, params = []) => {
    const text = String(sql);
    calls.push({ sql: text, params });
    if (/WITH mine AS/.test(text)) {
      return { rows: [
        { id: 1, phone_key: '700000111', phone: '0700000111', full_name: 'Amos Test', person_key: 'ronald', task_key: 'new_agents', outcome: 'interested', at: ago(30) },
        { id: 2, phone_key: '700000222', phone: '0700000222', full_name: 'Betty Test', person_key: 'ronald', task_key: 'new_agents', outcome: 'interested', at: ago(30) },
        { id: 3, phone_key: '700000333', phone: '0700000333', full_name: 'Carol Test', person_key: 'ronald', task_key: 'payments', outcome: 'promised', at: ago(30) }
      ] };
    }
    if (/FROM whatsapp_messages/.test(text)) return { rows: [{ k: '700000111', at: ago(29) }, { k: '700000333', at: ago(29) }] };
    if (/WITH nums AS/.test(text)) return { rows: [{ k: '700000222', at: ago(20), n: 2, ats: [ago(20), ago(2)] }] };
    if (/COUNT\(DISTINCT phone_key\)/.test(text)) return { rows: [{ n: 0 }] };
    return { rows: [] };
  };
  try {
    const b = await recall.recallBoard('ronald', { now: NOW });
    assert.deepStrictEqual(b.sent.map((x) => x.full_name).sort(), ['Betty Test', 'Carol Test']);
    assert.deepStrictEqual(b.waiting.map((x) => x.full_name), ['Amos Test'], 'a Hi without a property is not done');
    assert.deepStrictEqual(b.due.map((x) => x.full_name), ['Amos Test']);
    assert.strictEqual(b.sent.find((x) => x.full_name === 'Betty Test').properties, 2);
    const pub = recall.publicBoard(b);
    assert.deepStrictEqual(pub.counts, { sent: 2, waiting: 1, due: 1, cap: 50, done_today: 0 });
    assert.ok(!JSON.stringify(pub).includes('700000111'), 'no full numbers');
    for (const c of calls) assert.doesNotMatch(c.sql, /INSERT|UPDATE|DELETE/i, 'read only');
  } finally {
    db.query = saved;
  }
});

test('properties from calls: who sent what since the call, counted once, last 3 digits only', async () => {
  const NOW = new Date('2026-12-17T08:00:00Z');
  const row = (over) => ({ id: '9ac1d65c-0000-4000-8000-000000000001', inquiry_reference: 'MK-20261217-AAAAAA', title: 'House for sale in Kira', status: 'approved', price: 350000000, area: 'Kira', district: 'Wakiso', created_at: '2026-12-17T06:00:00Z', full_name: 'Testa Brian', phone_key: '700000217', caller: 'ronald', ...over });
  const saved = db.query;
  const calls = [];
  db.query = async (sql, params = []) => {
    calls.push({ sql: String(sql), params });
    return { rows: [
      row({}),
      row({ id: '9ac1d65c-0000-4000-8000-000000000002', status: 'pending', title: 'Plot in Gayaza', created_at: '2026-12-16T10:00:00Z', price: 0, price_original: '20000', price_currency: 'USD' }),
      row({ id: '9ac1d65c-0000-4000-8000-000000000003', status: 'rejected', created_at: '2026-12-05T10:00:00Z', caller: 'zam', phone_key: '700000510', full_name: 'Testa Junior' })
    ] };
  };
  try {
    const mine = await callProps.forCaller('ronald', { now: NOW });
    assert.strictEqual(calls[0].params[0], 'ronald');
    assert.deepStrictEqual(calls[0].params[1], callProps.CALL_YES);
    assert.match(calls[0].sql, /a\.outcome = ANY\(\$2::text\[\]\)/);
    assert.match(calls[0].sql, /pr\.created_at >= n\.since/, 'only what came after the call');
    assert.match(calls[0].sql, /AND pr\.is_found_online IS NOT TRUE AND pr\.is_launch_test IS NOT TRUE/, 'never what we found online and posted ourselves');
    assert.doesNotMatch(calls[0].sql, /INSERT|UPDATE|DELETE/i);
    assert.deepStrictEqual(mine.counts, { total: 3, today: 1, week: 2, in_review: 1, live: 1, not_approved: 1, agents: 2 });
    assert.strictEqual(mine.items[0].title, 'House for sale in Kira');
    assert.strictEqual(mine.items[0].url, '/p/9ac1d65c');
    assert.strictEqual(mine.items[0].status_label, 'Live');
    assert.strictEqual(mine.items[1].url, '', 'no public link before it is live');
    assert.strictEqual(mine.items[1].price, 'USD 20,000');
    assert.strictEqual(mine.items[0].phone_tail, '•••217');
    assert.ok(!JSON.stringify(mine).includes('700000217'));
    const team = await callProps.forTeam({ now: NOW });
    assert.deepStrictEqual(team.by_caller.map((r) => [r.person_key, r.counts.total]), [['ronald', 2], ['zam', 1]]);
  } finally {
    db.query = saved;
  }
  assert.strictEqual(callProps.priceText({ price: 1500000, price_period: 'month' }), 'UGX 1,500,000 a month');
  assert.strictEqual(callProps.priceText({ price: 0 }), 'Price on application');
});

test('the staff desk shows the properties from each caller\'s calls, and King sees them by caller', () => {
  const desk = read('assets/staff-desk.js');
  assert.match(desk, /function callPropsCard\(cp\)/);
  assert.match(desk, /🏠 Properties from your calls \('/);
  assert.match(desk, /kpi\('Came in today', n\(c\.today\), 0\) \+ kpi\('Last 7 days', n\(c\.week\), 0\) \+ kpi\('In review', n\(c\.in_review\), 0\)/);
  assert.match(desk, /\+ callPropsCard\(h\.call_properties\)\n\s+\+ recallCard\(h\.recall\)/);
  assert.match(desk, /\+ teamCallPropsCard\(h\.call_properties_team\) \+ '<\/div>';/);
  assert.match(desk, /⏳ Said yes, no properties yet \('/);
  assert.match(desk, /Ask to \(\?:say Hi\|send properties\)/, 'morning notice links work with the new tab name');
  assert.match(read('services/staffDesk.js'), /call_properties: await require\('\.\/callingProperties'\)\.forCaller\(pk, \{ now \}\)\.catch\(\(\) => null\)/);
  assert.match(read('routes/staffDesk.js'), /call_properties_team: await teamCallProperties\(\)/);
  assert.match(read('index.html'), /staff-desk\.js\?v=20261217-sendprops/);
  assert.match(read('index.html'), /calling-screen\.js\?v=20261217-photosvideos/);
});

test('the calling screen asks for properties in its own words too', () => {
  const screen = read('assets/calling-screen.js');
  assert.match(screen, /return t\[l\] \|\| t\.en \|\| \(kind === 'label' \? 'Ask to send properties' : ''\);/);
  assert.match(screen, /Kindly ask each to send their properties on WhatsApp to ' \+ esc\(boot\.whatsapp_display\) \+ ': photos and videos of each, with a description \(the area and the price\)\./);
  assert.match(screen, /new_agents: 'Goal: sign them up \(UGX 50,000 a month\) and get their first property on WhatsApp\. Close = money\.'/);
  assert.match(screen, /var waStep = \['new_agents', 'say_hi'\]\.indexOf\(S\.task\) >= 0 \? 'Properties on WhatsApp' : 'WhatsApp "Hello"';/);
  assert.match(screen, /\/hello\|\\bhi\\b\|propert\|whatsapp\|sending it\|sends it\|arrived\/i\.test\(x\[0\]\)/);
  assert.doesNotMatch(screen, /Ask them to WhatsApp "Hi" to 0780 863 394/);
});

test('migration 299 changes words only, keeps every key, backs up and can be rolled back', () => {
  const sql = read('db/migrations/299_send_properties_labels.sql');
  const rb = read('scripts/rollback-299-send-properties-labels.sql');
  assert.match(sql, /SET LOCAL lock_timeout = '3s';/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS call_tasks_299_backup AS\n\s+SELECT key, name, description, checklist, outcomes, NOW\(\) AS backed_up_at FROM call_tasks WHERE key IN \('new_agents', 'say_hi'\);/);
  assert.match(sql, /SET name = 'Ask to send properties'/);
  assert.match(sql, /WHERE key = 'say_hi' AND name = 'Ask to say Hi';/);
  assert.match(sql, /WHEN o->>'key' = 'hi_arrived' THEN o \|\| '\{"label":"Property arrived ✓"\}'::jsonb/);
  assert.match(sql, /WHEN o->>'key' = 'will_say_hi' THEN o \|\| '\{"label":"Will send properties later"\}'::jsonb/);
  assert.match(sql, /WHERE t\.key IN \('new_agents', 'say_hi'\)/);
  // Labels only: no key is renamed, no row added or removed, no call touched.
  assert.doesNotMatch(sql, /"key":/);
  assert.doesNotMatch(sql, /DELETE |INSERT INTO|call_attempts/i);
  assert.match(rb, /UPDATE call_tasks t\n\s+SET name = b\.name, description = b\.description, checklist = b\.checklist, outcomes = b\.outcomes\n\s+FROM call_tasks_299_backup b WHERE b\.key = t\.key;/);
  assert.match(rb, /DELETE FROM schema_migrations WHERE filename = '299_send_properties_labels\.sql';/);
});

test('photos and videos, with a description, wherever callers look (Arthur, 17 Dec 2026)', () => {
  for (const key of ['cold_call', 'found_online', 'existing_contact', 'say_hi']) {
    const ask = scripts.VARIANTS[key].en.find((st) => st[2] === 'hello')[1];
    assert.match(ask, /photos and videos of each, with a description: what it is, the area and the price/, key);
    assert.match(scripts.VARIANTS[key].lg.find((st) => st[2] === 'hello')[1], /ebifaananyi ne vidiyo bya buli kifo/, key);
  }
  assert.match(scripts.PROPS_CHECK, /\(photos and videos of each, with a description: what it is, the area and the price\)$/);
  for (const [lang, text] of Object.entries(scripts.SAY_HI.ask)) assert.match(text, /video|vidiyo|ቪዲዮ|فيديو/i, lang);
  assert.match(ROUTES.new_agents.nodes.list_now.say, /Send photos and videos of the first place on WhatsApp to \{wa\}, with a description/);
  assert.match(ROUTES.say_hi.nodes.open.say, /photos and videos, with a description: what it is, the area and the price\?/);
  assert.match(require('../services/callingRoutes').LG.sendNow, /ebifaananyi ne vidiyo/);
  assert.match(followThrough.welcomeText('Testa', 'Ronald'), /Send them here: photos and videos of each, with a description: what it is, the area and the price, one property per message\./);
  const sql = read('db/migrations/300_photos_and_videos_labels.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS call_tasks_300_backup AS/);
  assert.match(sql, /photos and videos of each, with a description: what it is, the area and the price\.'\n WHERE key = 'say_hi';/);
  assert.doesNotMatch(sql, /"key":/);
  assert.doesNotMatch(sql, /DELETE |INSERT INTO|call_attempts/i);
  assert.match(read('scripts/rollback-300-photos-and-videos-labels.sql'), /DELETE FROM schema_migrations WHERE filename = '300_photos_and_videos_labels\.sql';/);
});

test('a budget given as two figures with "or" is up to the larger one', () => {
  const route = require('../routes/whatsapp').__test;
  const read2 = (text) => route.extractNaturalSearchFilters(text, {}, 'any', {}).maxBudgetUgx;
  // Before, "for rent" ahead of the first figure made it look like "for 350k".
  assert.strictEqual(read2('house for rent in Najjera 350 000 or 400000 per month'), 400000);
  assert.strictEqual(read2('350 000 or 400000'), 400000);
  assert.strictEqual(read2('300k or 350'), 350000);
  assert.strictEqual(read2('2 or 3 bedrooms at 350k or 400k'), 400000);
  assert.strictEqual(read2('2 or 3 bedrooms'), 0);
  assert.strictEqual(read2('house in kira 500k or less'), 500000);
  assert.strictEqual(read2('UGX 500,000 or nearest offer'), 500000);
  assert.strictEqual(read2('150k-200k'), 200000);
  assert.strictEqual(read2('2025-2026'), 0);
});

test('the spoken closing lines and the not-now answers ask for photos and videos too', () => {
  const src = read('services/callingScripts.js');
  for (const line of [
    "Shall I sign you up now? Please send your properties on WhatsApp to 0780 863 394: photos and videos of each, with a description.",
    "please send your properties on WhatsApp to 0780 863 394: photos and videos of each, with a description. Thank you so much for your time!",
    "Tuweereze ebifo byo ku WhatsApp ku 0780 863 394: ebifaananyi ne vidiyo bya buli kifo, n\\'okunnyonnyola. Era nsobola",
    "tuweereze ebifo byo ku WhatsApp ku 0780 863 394: ebifaananyi ne vidiyo bya buli kifo, n\\'okunnyonnyola.']"
  ]) assert(src.includes(line), line.slice(0, 60));
  const routes = read('services/callingRoutes.js');
  assert(routes.includes('Meanwhile, send us your properties on WhatsApp, photos and videos of each with a description, so we have them ready.'));
  assert(routes.includes('send your properties on WhatsApp to {wa}: photos and videos of each, with a description. The team answers there'));
});
