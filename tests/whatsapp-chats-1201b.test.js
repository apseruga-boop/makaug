'use strict';

/**
 * What the WhatsApp chats of 1 Dec 2026 taught the bot, read that afternoon.
 *
 * 1. Thirteen agents taken off for not paying, none of whom had written in a
 *    week, each had a kind note with their payment link waiting for their next
 *    message; staff were told "it goes the moment they do". Every note was let
 *    go twelve hours later with the team's notices, because it is sent the way
 *    a lead is, and nobody was told.
 * 2. At 08:37 somebody on our team wrote to a man about the room he wanted. At
 *    08:49 Ronald rang him about joining as an agent. At 11:11 he wrote "Ok",
 *    and the assistant sent him "your agent application is already with our
 *    team" and the agents' film, and told staff he had "got the agent film on
 *    1 Dec, 8:49". No film had gone: 8:49 was the call.
 * 3. He then sent his request again, "a small commercial room for rent … UGX
 *    100,000–150,000 per month", and was shown shops for sale at USh 85M and
 *    USh 120M.
 * 4. An agent sent a plot "located at Busika town council" with a scan of its
 *    title, a PDF. He was told "Got your photos for "Wooooo,woooo 😂, members
 *    Christmas 🌲🌲 offer Banange Have ahot cake 🍰, H…"", asked "Luwero or
 *    Kyankwanzi?", and told there was no need to send the photos again.
 *
 * 5. A lead sent to an agent read 'What they said: "Nothing live inside the
 *    budget. They said: Hello, I'm looking for a two bedroom apartment…"': the
 *    bot's own note, in front of the customer's words.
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
const agentFilm = require('../services/agentFilmReplyService');
const leadReferral = require('../services/leadReferralService');
const route = require('../routes/whatsapp').__test;

const read = (...parts) => fs.readFileSync(path.join(__dirname, '..', ...parts), 'utf8');

function withFakeDb(reply, run) {
  const originalQuery = db.query;
  const calls = [];
  db.query = async (sql, params = []) => {
    calls.push({ sql: String(sql), params });
    return reply(String(sql), params) || { rowCount: 0, rows: [] };
  };
  return Promise.resolve(run(calls)).finally(() => { db.query = originalQuery; });
}

/** What the bot does once its reply has gone (a note to the team, a row in the log) is given a moment to finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

function withRule(value, run) {
  const before = process.env.WHATSAPP_ONLY_TO_PEOPLE_WHO_WROTE;
  process.env.WHATSAPP_ONLY_TO_PEOPLE_WHO_WROTE = value;
  return Promise.resolve(run()).finally(() => {
    if (before === undefined) delete process.env.WHATSAPP_ONLY_TO_PEOPLE_WHO_WROTE;
    else process.env.WHATSAPP_ONLY_TO_PEOPLE_WHO_WROTE = before;
  });
}

// ── 1. What waits the week for somebody who has not written ─────────────────

test('the note to an agent we took off waits the week for them; a notice to staff still goes after twelve hours', async () => {
  for (const kind of ['lead_handoff_agent_billing_rejoin', 'lead_handoff_agent_billing_welcome_back', 'lead_handoff_agent_billing_paid', 'lead_handoff_pay_link_paid', 'lead_handoff_off_plan_walkthrough_ready']) {
    assert.ok(bridge.WAITS_THE_WEEK_KINDS.includes(kind), `${kind} waits the week`);
  }
  // A reminder with a date in it, a lead for an agent and a notice to staff are not kept.
  for (const kind of ['lead_handoff_agent_billing_due_today', 'lead_handoff_lister_enquiry', 'lead_handoff_former_agent_wrote', 'lead_handoff_desk_referral', 'agent_brief']) {
    assert.ok(!bridge.WAITS_THE_WEEK_KINDS.includes(kind), `${kind} is let go after twelve hours`);
  }
  const rule = bridge.lapsesSoonSql('q');
  assert.match(rule, /~ '\^\(agent_brief\|lead_handoff_\)\|_notice\$' AND COALESCE\(q\.metadata->>'message_kind', ''\) NOT IN \('lead_handoff_agent_billing_rejoin', /);
  assert.match(rule, /OR LOWER\(COALESCE\(q\.metadata->>'source', ''\)\) = 'whatsapp_missed_call'\)$/);

  await withRule('on', () => withFakeDb((sql) => (/had not written to the makaug number lately/.test(sql) ? { rows: [], rowCount: 2 } : null), async (calls) => {
    assert.strictEqual(await bridge.letGoOfWhatNobodyCameFor({ force: true }), 2);
    const sweep = calls[0].sql;
    assert.ok(sweep.includes(`CASE WHEN ${rule}`), 'the sweep reads the one rule');
    assert.match(sweep, /THEN INTERVAL '12 hours' ELSE INTERVAL '7 days' END/);
  }));

  // The team's own note about a walkthrough has its own kind, so the agent's link can wait.
  assert.match(read('services', 'offPlanWalkthroughRequestService.js'), /'off_plan_walkthrough_ready_team'\n\s+\)\.catch/);
  assert.match(read('services', 'offPlanWalkthroughRequestService.js'), /sendToAgent\(\{ to, body, kind: 'off_plan_walkthrough_ready', key: job\.id \}\)/);
});

test('the rejoin note is dropped once they are back, and looked at before anything is handed over', async () => {
  await withFakeDb((sql) => (/they are back on makaug/.test(sql) ? { rows: [], rowCount: 1 } : null), async (calls) => {
    assert.strictEqual(await bridge.letGoOfRejoinNotesNoLongerTrue({ force: true }), 1);
    const sweep = calls[0].sql;
    assert.match(sweep, /"failure_class":"agent_no_longer_removed"/);
    assert.match(sweep, /= 'lead_handoff_agent_billing_rejoin'/);
    assert.match(sweep, /AND NOT EXISTS \(\s+SELECT 1 FROM agents a\s+WHERE a\.removed_at IS NOT NULL/);
    assert.match(sweep, /NOT \(status = 'retry' AND next_attempt_at > NOW\(\)\)/, 'one that is being sent this second is left alone');
    // Once a minute at most: it runs beside every hand-over.
    assert.strictEqual(await bridge.letGoOfRejoinNotesNoLongerTrue(), 0);
    assert.strictEqual(calls.length, 1);
  });
  const source = read('services', 'whatsappWebBridgeService.js');
  const claim = source.slice(source.indexOf('async function claimWhatsappWebBridgeMessages'));
  assert.ok(claim.indexOf('await letGoOfRejoinNotesNoLongerTrue();') > 0 && claim.indexOf('await letGoOfRejoinNotesNoLongerTrue();') < claim.indexOf('WITH claimable AS'));
});

test('the morning report names them: an agent taken off, with the note about coming back waiting', async () => {
  const since = new Date('2026-11-30T15:00:00Z');
  await withRule('on', () => withFakeDb((sql) => {
    if (/FROM outbound_message_queue q/.test(sql) && /GROUP BY 1, 2/.test(sql)) {
      return { rows: [{ tail: '700000951', kind: 'lead_handoff_agent_billing_rejoin', phone: '+256700000951', waiting: 1, since }] };
    }
    if (/FROM agents/.test(sql) && /full_name/.test(sql)) return { rows: [{ tail: '700000951', full_name: 'Testa Benard', removed: true }] };
    return null;
  }, async (calls) => {
    const people = await leadDesk.waitingForAHello(db, { limit: 6 });
    assert.strictEqual(people.length, 1);
    assert.strictEqual(leadDesk.waitingForAHelloLine(people[0]), '• Testa Benard (no longer an agent): 1 waiting since 30 Nov (1 rejoin note) · has never written');
    const waiting = calls.find((c) => /GROUP BY 1, 2/.test(c.sql)).sql;
    assert.ok(waiting.includes(`AND NOT ${bridge.lapsesSoonSql('q')}`), 'the same rule as the sweep: what waits the week is what is listed');
    const names = calls.find((c) => /FROM agents/.test(c.sql) && /full_name/.test(c.sql)).sql;
    assert.doesNotMatch(names, /WHERE removed_at IS NULL/, 'an agent we took off still has a name');
    assert.match(names, /ORDER BY \(removed_at IS NULL\) DESC/, 'the profile they have now comes first');
  }));
  assert.strictEqual(leadDesk.waitingKindWord('lead_handoff_agent_billing_rejoin'), 'rejoin note');
  assert.strictEqual(leadDesk.waitingKindWord('lead_handoff_agent_billing_paid'), 'payment receipt');
  assert.strictEqual(leadDesk.waitingKindWord('lead_handoff_off_plan_walkthrough_ready'), 'walkthrough link');
  assert.strictEqual(leadDesk.waitingKindWord('agent_fee_link_on_approval'), 'welcome');
});

// ── 2. "Ok" to a person on our team is not a yes to the assistant ───────────

const CALLED_AT = new Date(Date.now() - 2.5 * 3600000);
const TYPED_AT = new Date(CALLED_AT.getTime() - 12 * 60000);
const calledProspect = (extra = {}) => ({
  id: 'p-1', full_name: 'Testa Isaac', phone: '+256700000941', phone_key: '700000941', status: 'interested', video_kind: 'agent',
  // The column fills itself in with the time the row was made: the time of the call.
  pitched_at: CALLED_AT, pitched_by: null, pitched_by_name: null, logged_manually: false,
  called_by: 'ronald', called_at: CALLED_AT, metadata: { interested_call_id: 'c-1', shown_name: 'Testa Isaac' }, ...extra
});

/** The database as the bot finds it: who is on the list, whether a film went, whether a person typed to them. */
function chatDb({ prospect = null, filmAudit = null, typed = null, agent = null } = {}) {
  return (sql) => {
    if (/FROM agent_prospects WHERE phone_key/.test(sql)) return { rows: prospect ? [prospect] : [] };
    if (/action = 'explainer_video_sent'/.test(sql) && /SELECT created_at, details/.test(sql)) return { rows: filmAudit ? [filmAudit] : [] };
    if (/metadata->>'reply_kind' = ANY/.test(sql)) return { rows: typed ? [typed] : [] };
    if (/FROM agents/.test(sql) && /status/.test(sql) && !/UPDATE/.test(sql)) return { rows: agent ? [agent] : [] };
    return null;
  };
}
const PENDING = { id: 'a-1', full_name: 'Testa Isaac', greeting_name: 'Testa Isaac', status: 'pending', removed_at: null, removal_snapshot: null };

test('a bare "Ok" answers the last thing said; "AGENT" and a question about the price say what they mean', () => {
  for (const text of ['Ok', 'ok.', 'Okay', 'Yes', 'Yes please', 'Hi yes', 'Sure', 'No', 'Not now', 'Mwana binkutemu but speed million am going to reply U', 'Thanks']) {
    assert.strictEqual(agentFilm.answersWhateverCameLast(text), true, text);
  }
  // Said to us, whoever else is in the conversation: joining, the price, and above all stopping.
  for (const text of ['AGENT', 'Yes agent', 'I am an agent', 'How much is it?', 'I want to join', 'Call me', 'No thanks', 'Not interested', 'STOP', 'Wrong number', 'Remove me', '']) {
    assert.strictEqual(agentFilm.answersWhateverCameLast(text), false, text);
  }
  // What a reply to the film means is unchanged.
  assert.strictEqual(agentFilm.agentFilmAnswer('Ok'), 'interested');
  assert.strictEqual(agentFilm.agentFilmAnswer('AGENT'), 'agent');
});

test('somebody rung by the calling desk was called, not sent a film', async () => {
  assert.strictEqual(route.prospectCameFromACall(calledProspect()), true);
  assert.strictEqual(route.prospectCameFromACall(calledProspect({ pitched_by: '256700000189' })), false, 'the film went too');
  assert.strictEqual(route.prospectCameFromACall(calledProspect({ pitched_by_name: 'Ronald' })), false);
  assert.strictEqual(route.prospectCameFromACall(calledProspect({ logged_manually: true })), false);
  assert.strictEqual(route.prospectCameFromACall(calledProspect({ video_kind: 'owner' })), false);
  assert.strictEqual(route.prospectCameFromACall({ pitched_at: CALLED_AT, pitched_by: null, metadata: {} }), false, 'no call on the row');
  assert.strictEqual(route.prospectCameFromACall(null), false);
  assert.strictEqual(route.staffNameForCaller('ronald'), 'Ronald');
  assert.strictEqual(route.staffNameForCaller(''), '');

  await withFakeDb(chatDb({ prospect: calledProspect() }), async () => {
    const film = await route.agentFilmSentTo('+256700000941');
    assert.strictEqual(film.viaCall, true);
    assert.strictEqual(film.by, 'Ronald');
    assert.strictEqual(new Date(film.at).getTime(), CALLED_AT.getTime());
    assert.strictEqual(film.status, 'interested');
  });
  // A film that did go, after the call, is the film.
  const sentAt = new Date(Date.now() - 3600000);
  await withFakeDb(chatDb({ prospect: calledProspect(), filmAudit: { created_at: sentAt, details: { name: 'Testa Isaac' } } }), async () => {
    const film = await route.agentFilmSentTo('+256700000941');
    assert.ok(!film.viaCall);
    assert.strictEqual(new Date(film.at).getTime(), sentAt.getTime());
  });
  // And somebody the film was sent to is as before.
  await withFakeDb(chatDb({ prospect: calledProspect({ pitched_by: '256700000189', pitched_by_name: 'Ronald', called_by: null, metadata: {} }) }), async () => {
    const film = await route.agentFilmSentTo('+256700000941');
    assert.ok(!film.viaCall);
    assert.strictEqual(film.by, 'Ronald');
  });

  const told = agentFilm.agentInterestNotice({ digits: '256700000941', name: 'Testa Isaac', said: 'Ok', film: { viaCall: true, by: 'Ronald', at: new Date('2026-12-01T05:49:06Z') } });
  assert.match(told, /\nRonald called them on 1 Dec, 8:49 and logged Interested\.\n/);
  assert.doesNotMatch(told, /Got the agent film/);
  assert.match(agentFilm.agentInterestNotice({ digits: '256700000941', said: 'Agent', film: { by: 'Ronald', at: new Date('2026-12-01T05:49:06Z') } }), /\nGot the agent film on 1 Dec, 8:49 from Ronald\.\n/);
});

test('"Ok" from somebody a person on our team is writing to is left for that person', async () => {
  const typed = { at: TYPED_AT, text: "Hi 👋 It's Phillip from makaug. Our team is asking our agents around Nansana for a room." };
  const ask = (body) => route.handleAgentFilmReply({ phone: '+256700000941', body, step: 'main_menu', contactName: 'Testa Isaac', lastMessageAt: new Date(Date.now() - 600000) });

  // Rung about joining, and in the middle of a conversation with a person.
  await withFakeDb(chatDb({ prospect: calledProspect(), typed, agent: PENDING }), async () => {
    assert.strictEqual(await ask('Ok'), null, 'not a yes to the assistant');
    assert.strictEqual(await ask('Yes'), null);
    const price = await ask('How much is it?');
    assert.match(price.message, /your agent application is already with our team/);
    assert.match(price.message, /The plan is UGX [\d,]+ a month, short stays included\. No commission\./, 'a question about the price is answered');
    const agent = await ask('AGENT');
    assert.match(agent.message, /your agent application is already with our team/);
    await settle();
  });

  // Rung about joining, and nobody is writing to them: "Ok" is still theirs to say.
  await withFakeDb(chatDb({ prospect: calledProspect(), agent: PENDING }), async () => {
    const reply = await ask('Ok');
    assert.match(reply.message, /Thanks Testa — your agent application is already with our team\. \*Ronald\* will call you/);
    assert.doesNotMatch(reply.message, /The plan is UGX/);
    await settle();
  });

  // The film itself sent after the person last wrote: the film is the last thing said.
  const pitched = calledProspect({ pitched_at: new Date(TYPED_AT.getTime() + 30 * 60000), pitched_by: '256700000189', pitched_by_name: 'Ronald', called_by: null, called_at: null, metadata: {}, status: 'pitched' });
  await withFakeDb(chatDb({ prospect: pitched, typed }), async () => {
    const reply = await ask('Ok');
    assert.match(reply.message, /Great to hear from you/);
    await settle();
  });
  // ... and the film sent before it: the person is.
  const earlier = { ...pitched, pitched_at: new Date(TYPED_AT.getTime() - 30 * 60000) };
  await withFakeDb(chatDb({ prospect: earlier, typed }), async () => {
    assert.strictEqual(await ask('Ok'), null);
    assert.strictEqual(await ask('Who is that one'), null, 'talk is for the person too');
    await settle();
  });
});

test('somebody not yet approved as an agent is no different: their "Ok" is noted for the team and not answered', async () => {
  const typed = { at: TYPED_AT, text: 'Hello, Phillip here from makaug.' };
  const recent = [{ text: 'Hello, Phillip here from makaug.', created_at: TYPED_AT }];
  const reply = (extra) => (sql) => {
    if (/FROM whatsapp_messages/.test(sql) && /direction = 'outbound'/.test(sql)) return { rows: recent };
    return chatDb(extra)(sql);
  };
  await withFakeDb(reply({ typed, agent: PENDING }), async () => {
    const out = await route.handleReplyPlaybook({ phone: '+256700000941', body: 'Ok', step: 'main_menu', contactName: 'Testa Isaac', session: {} });
    assert.deepStrictEqual({ message: out.message, silent: out.silent }, { message: '', silent: true });
    await settle();
  });
  assert.strictEqual(route.okIsForAPerson('other', null), true, 'a customer');
  assert.strictEqual(route.okIsForAPerson('agent', { status: 'pending' }), true, 'not yet approved');
  assert.strictEqual(route.okIsForAPerson('agent', { status: 'approved' }), false, 'an approved agent is left for the person in their posting session');
  assert.strictEqual(route.okIsForAPerson('former_agent', { status: 'approved' }), false);
  const source = read('routes', 'whatsapp.js');
  assert.match(source, /if \(okIsForAPerson\(role, agent\) && \['thanks', 'praise', 'ack'\]\.includes\(kind\) && !isTeamNumber\(phone\)\) \{/);
  // The team's note carries their name as it is on their application.
  assert.match(source, /noteAgentTalkForTeam\(\{ phone, agent: \{ full_name: \(role === 'agent' && agent\.full_name\) \|\| contactName \|\| '' \}, said, typed, customer: true \}\);/);
});

// ── 3. Somebody renting is not shown what is for sale ───────────────────────

const ROOM = "Hello. I'm looking for a small commercial room for rent within Nansana Division, Wakiso District.\n\nMy budget is UGX 100,000–150,000 per month.\n\nI want to establish a printing, graphic design and branding business. I need a secure room with electricity.\n\nDo you have any available rooms within my budget?";

test('a budget by the month, or "for rent", says they are renting', () => {
  assert.strictEqual(route.searchIsToRent(ROOM, { searchType: 'commercial', budgetPeriod: 'month' }), true);
  assert.strictEqual(route.searchIsToRent('shop for rent in Nansana', { searchType: 'commercial' }), true);
  assert.strictEqual(route.searchIsToRent('office to let in Kololo', { searchType: 'commercial' }), true);
  assert.strictEqual(route.searchIsToRent('I want to buy a commercial building in Nansana, my budget is 100m', { searchType: 'commercial' }), false);
  assert.strictEqual(route.searchIsToRent('rentals for sale in Kira', { searchType: 'commercial' }), false, 'buying, said in words, wins');
  assert.strictEqual(route.searchIsToRent('shops to buy making 2m per month', { searchType: 'commercial', budgetPeriod: 'month' }), false, 'the month is the income');
  assert.strictEqual(route.searchIsToRent('a shop to rent, not to buy, 500k', { searchType: 'commercial' }), true);
  assert.strictEqual(route.searchIsToRent('shops in Nansana', { searchType: 'commercial' }), false, 'not said: both are shown');
  assert.strictEqual(route.searchIsToRent('plot in Gayaza', { searchType: 'land', budgetPeriod: 'month' }), false);
  assert.strictEqual(route.searchIsToRent('', { searchType: 'rent' }), true);

  assert.strictEqual(route.commercialSearchTenure({ searchType: 'commercial', sourceText: 'shop for rent in Nansana' }), 'rent');
  assert.strictEqual(route.commercialSearchTenure({ searchType: 'commercial', sourceText: 'I want to buy a shop in Nansana' }), 'sale');
  assert.strictEqual(route.commercialSearchTenure({ searchType: 'commercial', sourceText: 'shops in Nansana' }), '');
  assert.strictEqual(route.commercialSearchTenure({ searchType: 'rent', sourceText: 'house for rent' }), '', 'a home to rent is already its own kind');
  assert.strictEqual(route.commercialSearchTenure({ searchType: 'any', toRentOnly: true }), 'rent');

  assert.match(route.searchTenureFilterSql({ searchType: 'commercial', sourceText: 'shop for rent' }, 'p'), /^ AND \(COALESCE\(p\.transaction_type, ''\) <> 'sale'\s+AND LOWER\(COALESCE\(p\.price_period, ''\)\) NOT IN \('once', /);
  assert.match(route.searchTenureFilterSql({ searchType: 'commercial', sourceText: 'buy a shop' }, 'p'), /^ AND \(COALESCE\(p\.transaction_type, ''\) <> 'rent'\s+AND LOWER\(COALESCE\(p\.price_period, ''\)\) NOT IN \('month', /);
  assert.strictEqual(route.searchTenureFilterSql({ searchType: 'commercial', sourceText: 'shops in Nansana' }, 'p'), '');
  assert.strictEqual(route.searchWhatPhrase({ searchType: 'commercial', toRentOnly: true }), 'commercial spaces to rent');
  assert.strictEqual(route.searchWhatPhrase({ searchType: 'commercial' }), 'commercial spaces');
});

const FOR_SALE = [
  { id: 'bbbbbbbb-0000-4000-8000-000000000002', title: 'Cheap Shops On Sale @ 85m Ugx.', listing_type: 'commercial', district: 'Wakiso', area: 'Nansana', price: '85000000', price_period: 'once', property_type: 'shop_retail', extra_fields: {}, total_count: '2' },
  { id: 'bbbbbbbb-0000-4000-8000-000000000003', title: 'COMMERCIAL CORNER BUILDING FOR SALE Location: Nansana', listing_type: 'commercial', district: 'Wakiso', area: 'Nansana', price: '120000000', price_period: 'once', property_type: 'shop_retail', extra_fields: {}, total_count: '2' }
];

test('a room to rent where only buildings for sale are live: told so, and nothing for sale shown', async () => {
  const filters = route.extractNaturalSearchFilters(ROOM, {}, 'any', {});
  // The database, with the two shops for sale in it and nothing to rent.
  const database = (sql) => {
    const notForSale = /transaction_type, ''\) <> 'sale'/.test(sql);
    if (/FROM properties p/.test(sql) && /COUNT\(\*\) OVER\(\) AS total_count/.test(sql)) return { rows: notForSale || /p\.price <= \$/.test(sql) ? [] : FOR_SALE };
    if (/FROM properties p/.test(sql) && /MIN\(p\.price\) AS min_price/.test(sql)) {
      return { rows: notForSale || /p\.price <= \$/.test(sql) ? [] : [{ area_label: 'Nansana', district: 'Wakiso', min_price: '85000000', price_period: 'once', listing_count: 2 }] };
    }
    return null;
  };
  await withFakeDb(database, async (calls) => {
    const reply = await route.buildAffordabilityAdviceReply({ phone: '+256700000931', text: ROOM, lang: 'en', filters });
    assert.strictEqual(reply, [
      '🟩🟨 *makaug.com* | *Affordability search*',
      'Nothing in Nansana is live at USh 150,000/month yet, so I have passed your request to our team. They will ask our agents in Nansana and send you what they find.'
    ].join('\n'));
    const searches = calls.filter((c) => /FROM properties p/.test(c.sql) && /total_count/.test(c.sql));
    assert.ok(searches.length >= 2, 'inside the budget, then without it');
    for (const search of searches) assert.match(search.sql, /transaction_type, ''\) <> 'sale'/, 'never among what is for sale');
    await settle();
    assert.ok(calls.some((c) => /INSERT INTO property_leads/.test(c.sql)), 'and the request is on the lead desk');
  });

  // Somebody buying is still shown what is for sale, and nothing to let.
  const buying = 'I want to buy a commercial building in Nansana, my budget is 100m';
  await withFakeDb((sql) => (/FROM properties p/.test(sql) && /total_count/.test(sql) ? { rows: FOR_SALE.slice(0, 1) } : null), async (calls) => {
    const reply = await route.buildAffordabilityAdviceReply({ phone: '+256700000932', text: buying, lang: 'en', filters: route.extractNaturalSearchFilters(buying, {}, 'any', {}) });
    assert.match(reply, /Here are the cheapest commercial spaces for sale I have in Nansana, all within USh 100M:/);
    const search = calls.find((c) => /FROM properties p/.test(c.sql) && /total_count/.test(c.sql));
    assert.match(search.sql, /transaction_type, ''\) <> 'rent'/);
    assert.doesNotMatch(search.sql, /transaction_type, ''\) <> 'sale'/);
    await settle();
  });
});

test('a shop is found however it is filed', () => {
  const values = [];
  const sql = route.whatsappPropertyTypeFilterSql(values, 'retail shop', 'commercial', 'p');
  assert.match(sql, /COALESCE\(p\.property_type, ''\) ~\* \$1\s+OR COALESCE\(p\.title, ''\) ~\* \$1/);
  // Not Postgres's \m and \M: an underscore is part of a word to it, and "shop_retail" is one word.
  assert.doesNotMatch(values[0], /\\m|\\M/);
  const pattern = new RegExp(values[0].replace(/\[\^\[:alnum:\]\]/g, '[^A-Za-z0-9]'), 'i');
  for (const stored of ['shop_retail', 'Shop to let on the main road, Nansana', 'Retail space in Kira', '2 shops for rent', 'Lock-up in Kikuubo']) assert.ok(pattern.test(stored), stored);
  for (const stored of ['office', 'warehouse', 'Workshop space', 'Photoshop studio']) assert.ok(!pattern.test(stored), stored);
  assert.strictEqual(route.listingMatchesPropertyType({ property_type: 'shop_retail', title: 'Commercial property in Nansana' }, 'retail shop'), true);
  assert.strictEqual(route.listingMatchesPropertyType({ property_type: null, title: 'Shop to let on the main road' }, 'retail shop'), true);
  assert.strictEqual(route.listingMatchesPropertyType({ property_type: 'office', title: 'Office space in Kololo' }, 'retail shop'), false);
  // Every other kind is matched as it was.
  const house = [];
  assert.match(route.whatsappPropertyTypeFilterSql(house, 'house', 'rent', 'p'), /COALESCE\(p\.description, ''\) ~\* \$1/);
  assert.strictEqual(house[0], '\\mhouse');
});

test('when the budget is what gave way, the one nearest it comes first', async () => {
  // 13:44 in Kampala: "1 bedroom in kiwatule, 800k" was told "the lowest I have
  // is USh 850,000" over a list that opened with one at 1M.
  const asked = [];
  const found = await route.findBroaderPropertyFallback({ searchType: 'rent', area: 'Kiwatule', bedsMin: 1, maxBudgetUgx: 800000 }, {
    findPropertiesByNaturalFilters: async (filters) => { asked.push(filters); return [{ id: 'one', price: 850000 }]; },
    findPropertiesForWhatsapp: async () => []
  });
  assert.strictEqual(found.relaxed.budget, true);
  assert.strictEqual(asked[0].maxBudgetUgx, null, 'everything they asked for except the price');
  assert.strictEqual(asked[0].cheapestFirst, true);
  await withFakeDb(() => null, async (calls) => {
    await route.findPropertiesByNaturalFilters({ searchType: 'rent', area: 'Kiwatule', bedsMin: 1, cheapestFirst: true });
    await route.findPropertiesByNaturalFilters({ searchType: 'rent', area: 'Kiwatule', bedsMin: 1 });
    const [cheapest, usual] = calls.filter((c) => /COUNT\(\*\) OVER\(\) AS total_count/.test(c.sql)).map((c) => c.sql);
    assert.match(cheapest, /ORDER BY p\.price ASC NULLS LAST, /);
    assert.doesNotMatch(usual, /ORDER BY p\.price ASC NULLS LAST, /, 'a search inside the budget is ordered as it was');
  });
});

// ── 4. A document is not a photo, and an advert is named by what it is ──────

const PLOT = "Wooooo,woooo 😂, members Christmas 🌲🌲 offer Banange Have ahot cake 🍰, Have 50 by 100 feet on sale located at Busika town council village koko only few kilometres from the turmac road the owner wants only 9m, with its tittle on the table, come and grab this opportunity before the end of the year, attached it's the tittle";
const PDF = { url: 'https://media.makaug.com/e2e/title.pdf', mimeType: 'application/pdf' };
const PHOTO = { url: 'https://media.makaug.com/e2e/plot.jpg', mimeType: 'image/jpeg' };
const agentSession = (extra = {}) => ({ whatsapp_agent_self_intake: true, agent: { full_name: 'Testa Robert' }, ...extra });

test('"Busika town council" is the town council in Luwero, not a question', () => {
  const facts = route.employeePropertyFacts(PLOT, agentSession());
  assert.strictEqual(facts.listingType, 'land');
  assert.strictEqual(facts.price, 9000000);
  assert.strictEqual(facts.locationPatch.area, 'Busiika');
  assert.strictEqual(facts.locationPatch.district, 'Luwero');
  assert.deepStrictEqual(route.employeePropertyMissing(facts), []);
  // Spelt with one i and no more, it was asked about until 1 Jan 2027. All ten
  // listings that say Busika are on the Zirobwe road, in Luwero: it is that one.
  const village = route.employeePropertyFacts(PLOT.replace('Busika town council village koko', 'Busika village koko'), agentSession());
  assert.deepStrictEqual([route.employeePropertyMissing(village), village.locationPatch.district], [[], 'Luwero']);
  // A name that is in two districts and could be either is still asked about.
  const either = route.employeePropertyFacts(PLOT.replace('Busika town council village koko', 'Gobero village koko'), agentSession());
  assert.match(route.employeePropertyMissing(either).join(' | '), /which district Gobero is in — Wakiso or Mukono/);
});

test('a waiting advert is named by what it is, not by its greeting', () => {
  assert.strictEqual(route.agentAdvertLabel(PLOT, agentSession()), 'your land for sale in Busiika (UGX 9,000,000)');
  assert.strictEqual(route.agentAdvertLabel('3 bedroom house for rent in Kira, Wakiso — UGX 1.2m a month', agentSession(), { article: 'the' }), 'the 3-bed house for rent in Kira (UGX 1,200,000)');
  // Nothing read from it: its own words, as before.
  assert.strictEqual(route.agentAdvertLabel('Good morning members, hope you are well', agentSession()), '"Good morning members, hope you are well"');
});

test('a scan of the title is a document: it is not "your photos", and the property still needs one', () => {
  const village = PLOT.replace('Busika town council village koko', 'Gobero village koko');
  const withPdf = route.agentPendingNotice(agentSession({ pending_property_caption: village, pending_property_media: [PDF] }));
  assert.strictEqual(withPdf, [
    '📝 Got the details for your land for sale in Gobero (UGX 9,000,000), and the document you sent with it.',
    '',
    'I just need:',
    '• which district *Gobero* is in — *Wakiso or Mukono*? Just the district name is enough, and say so if it is another one.',
    '• a few *photos or a short video* of the property itself — it cannot go live without one',
    '',
    'No need to send the document again.'
  ].join('\n'));
  assert.doesNotMatch(withPdf, /Wooooo|Got your photos|send the photos again/);

  // With a photo it is as it was, by its name.
  const withPhoto = route.agentPendingNotice(agentSession({ pending_property_caption: village, pending_property_media: [PHOTO, PDF] }));
  assert.match(withPhoto, /^📝 Got your 1 photo for the land for sale in Gobero \(UGX 9,000,000\)\.\n\nI just need:\n• which district \*Gobero\*/);
  assert.match(withPhoto, /Reply with just that — no need to send the photos again\.$/);
  assert.doesNotMatch(withPhoto, /cannot go live without one/);

  // Saved with only the document: said to be kept, and the photos asked for.
  const facts = route.employeePropertyFacts(PLOT, agentSession());
  const saved = route.agentSelfIntakeSavedReply({ data: agentSession(), facts, storedMedia: [{ ...PDF, kind: 'document' }], caption: PLOT, albumCount: 1 });
  assert.match(saved, /^✅ \*Saved — your property in Busiika is with our team for review\.\*/);
  assert.match(saved, /\n📄 The document you sent is kept for our team — it is not shown on the site\.\n📸 \*Still needed:\* a few photos or a short video of the property itself — it cannot go live without one\.\n/);
  assert.doesNotMatch(saved, /photos are being added/);
  // Photos still on their way are still said to be.
  const more = route.agentSelfIntakeSavedReply({ data: agentSession(), facts, storedMedia: [{ ...PHOTO, kind: 'image' }], caption: PLOT, albumCount: 4 });
  assert.match(more, /📸 Your 4 photos are being added to this property/);
});

// ── 5. A lead says what the customer said, not what the bot noted ────────────

test("an agent's lead quotes the customer, without the bot's own note in front", () => {
  const theirs = "Hello, I'm looking for a two bedroom apartment in Ntinda for 800k";
  assert.strictEqual(leadReferral.cleanSaid(`Nothing live inside the budget. They said: Hello,\nI'm looking for a two bedroom apartment in Ntinda for 800k`), theirs);
  assert.strictEqual(leadReferral.cleanSaid('Wanted more than the one we had live. They asked: single room in Kireka under 150k'), 'single room in Kireka under 150k');
  assert.strictEqual(leadReferral.cleanSaid('No approved listings found for natural query: 2 bed in Kira'), '2 bed in Kira');
  assert.strictEqual(leadReferral.cleanSaid('No approved listings found for natural query in search_area: 2 bed in Kira'), '2 bed in Kira');
  assert.strictEqual(leadReferral.cleanSaid('No approved listings found for location-only WhatsApp search: Bulindo'), 'Bulindo');
  assert.strictEqual(leadReferral.cleanSaid('No approved listings found from typed area search.'), '', 'a note with none of their words in it is not quoted as theirs');
  assert.strictEqual(leadReferral.cleanSaid('Customer gave up on WhatsApp: "you people are not serious". Looking for a place to rent in Kira.'), 'you people are not serious');
  assert.strictEqual(leadReferral.cleanSaid('student accommodation near the office · 150000-250000 · Nakawa'), 'student accommodation near the office · 150000-250000 · Nakawa');

  const brief = leadReferral.buildAgentReferralMessage({
    agent: { full_name: 'Testa Brian' },
    need: { type: 'rent', area: 'Ntinda', people: [{ phone: '256700000113', budget: 800000, said: `Nothing live inside the budget. They said: Hello,\nI'm looking for a two bedroom apartment in Ntinda for 800k`, askedAt: new Date() }] }
  });
  assert.match(brief, /\nWhat they said: "Hello, I'm looking for a two bedroom apartment in Ntinda for 800k"\n/);
  assert.doesNotMatch(brief, /Nothing live inside the budget|They said:/);
});
