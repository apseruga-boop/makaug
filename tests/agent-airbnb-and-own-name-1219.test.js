'use strict';

/**
 * 19 Dec 2026, the morning's agent chats.
 *
 * - "DAAD Home is an air bnb on Gayaza Zirobwe rd …", sent with a photo by an
 *   approved agent, was asked twice whether it was for rent or for sale. A
 *   place let by the night goes on Short stays, which the agent plan
 *   includes, and their SHORT STAY starts it from the posting chat.
 * - "Iam Mukasa Joseph operating in Kampala city ." was thanked as "musa", the
 *   name on his WhatsApp, and his page kept it. An agent saying who they are,
 *   while their page shows a stand-in, names their page.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const svc = require('../services/whatsappShortStayService');
const { resolveWhatsappLocation, whatsappLocationPrompt } = require('../services/whatsappLocationResolverService');
const route = require('../routes/whatsapp').__test;

const AIRBNB = 'Test Home is an air bnb on Gayaza Zirobwe rd. We have a living room and single bedroom at Ugx. 100,000, a double bed room at Ugx. 200,000 and single studio Ugx 60,000';

test('an agent\'s advert for a place let by the night is a short stay', () => {
  assert.strictEqual(svc.looksLikeShortStayAdvert(AIRBNB), true);
  assert.strictEqual(svc.looksLikeShortStayAdvert('Book now! Airbnb in Kololo, 150k per night'), true);
  assert.strictEqual(svc.looksLikeShortStayAdvert('Guest house for sale in Entebbe 800m'), false, 'for sale');
  assert.strictEqual(svc.looksLikeShortStayAdvert('I need an airbnb in Kololo for 2 nights'), false, 'a guest');
  assert.strictEqual(svc.looksLikeShortStayAdvert('3 bedroom house for rent in Kira 1.5m'), false);
});

test('their Airbnb is answered with Short stays, not "rent or sale?"', () => {
  const data = (extra = {}) => ({
    whatsapp_agent_self_intake: true,
    agent_self_intake_phone_key: '700000317',
    agent: { id: 'agent-317', full_name: 'Test Home' },
    pending_property_caption: AIRBNB,
    pending_property_media: [{ url: 'https://media.example/p1.jpg', sha256: 'sha-p1', mimeType: 'image/jpeg', kind: 'image', name: 'p1.jpg' }],
    pending_property_media_stored_at: new Date().toISOString(),
    ...extra
  });
  const reply = route.agentPendingNotice(data());
  assert.match(reply, /sounds like a \*short stay\*/);
  assert.match(reply, /reply \*SHORT STAY\*/);
  assert.match(reply, /included in your agent plan/);
  assert.match(reply, /just reply \*rent\* or \*sale\*/);
  assert.doesNotMatch(reply, /is it for \*rent\* or for \*sale\*/);
  // An agent still waiting for approval is asked as before.
  assert.match(route.agentPendingNotice(data({ agent_self_intake_phone_key: '700000318', agent_profile_pending: true })), /is it for \*rent\* or for \*sale\*/);
  // Any other advert missing its type is asked as before.
  const other = route.agentPendingNotice(data({ agent_self_intake_phone_key: '700000319', pending_property_caption: 'Nice place in Kira, call for the price' }));
  assert.match(other, /is it for \*rent\* or for \*sale\*/);
  assert.doesNotMatch(other, /short stay/i);
});

function shortStayChat({ sessionData, agent }) {
  const saved = [];
  const db = {
    query: async (sql, params = []) => {
      if (/UPDATE whatsapp_sessions/.test(sql)) {
        saved.push({ step: params[1], draft: params[2] === 'null' ? null : JSON.parse(params[2]) });
        return { rows: [] };
      }
      if (/FROM agents/.test(sql)) return { rows: agent ? [agent] : [] };
      return { rows: [] };
    }
  };
  const deps = {
    db,
    env: { PUBLIC_SITE_URL: 'https://makaug.com' },
    now: () => new Date('2026-12-19T10:00:00Z'),
    logger: { warn() {}, error() {} },
    intakeEnabled: () => true,
    pricing: () => ({ ownerMonthly: 20000, agentMonthly: 50000 }),
    resolveLocation: resolveWhatsappLocation,
    locationPrompt: whatsappLocationPrompt,
    agentIdOnFile: async () => null,
    kit: {
      t: (key) => `<${key}>`,
      contactPrompt: (number) => `<contact ${number}>`,
      photos: { min: 2, max: 10, store: async (draft) => ({ photos: draft.photos, outcomes: [] }), checklist: (n) => `<checklist ${n}>` }
    }
  };
  const send = (body, step = 'employee_property_media') => svc.handleShortStayWhatsapp({
    phone: '256700000317',
    body,
    step,
    session: { session_data: sessionData },
    contactName: 'Test Home',
    photoCandidates: [],
    mediaCandidates: [],
    mediaUrl: '',
    mediaType: ''
  }, deps);
  return { send, saved };
}

test('SHORT STAY from an approved agent\'s posting chat starts the short stay there', async () => {
  const agent = { id: 'agent-317', full_name: 'Test Home', status: 'approved', phone: '+256700000317', whatsapp: '+256700000317' };
  const posting = { whatsapp_employee_intake: true, whatsapp_agent_self_intake: true, agent, pending_property_caption: AIRBNB };
  const { send, saved } = shortStayChat({ sessionData: posting, agent });
  const res = await send('SHORT STAY');
  assert.strictEqual(res.handled, true);
  assert.match(res.message, /List a short stay/);
  assert.match(res.message, /included in your agent plan/);
  const draft = saved[saved.length - 1].draft;
  assert.strictEqual(draft.host_type, 'agent');
  assert.strictEqual(draft.area, 'Gayaza', 'the place from the advert they had sent');
  assert.strictEqual(draft.nightly, undefined, 'its several prices are asked for, not guessed');

  // A batch staff are sending for somebody else is never taken over.
  const staff = shortStayChat({ sessionData: { whatsapp_employee_intake: true, whatsapp_agent_self_intake: false }, agent });
  assert.strictEqual((await staff.send('SHORT STAY')).handled, false);
  // Nor an agent still waiting for approval.
  const pendingAgent = shortStayChat({ sessionData: { ...posting, agent_profile_pending: true }, agent });
  assert.strictEqual((await pendingAgent.send('SHORT STAY')).handled, false);
  // A guest house for sale is a property for the posting chat.
  const forSale = shortStayChat({ sessionData: posting, agent });
  assert.strictEqual((await forSale.send('We have a guest house for sale in Entebbe at 800m')).handled, false);
});

test('"I am <name>" is a name, and only a name', () => {
  assert.strictEqual(route.selfIntroducedName('Iam Mukasa Joseph operating in Kampala city .'), 'Mukasa Joseph');
  assert.strictEqual(route.selfIntroducedName('Iam Mukas Joseph 0700000172 operating in Kampala city .'), 'Mukas Joseph');
  assert.strictEqual(route.selfIntroducedName('Hello, my name is Sarah Nakato from Kira'), 'Sarah Nakato');
  assert.strictEqual(route.selfIntroducedName('i am mukasa joseph'), 'Mukasa Joseph');
  assert.strictEqual(route.selfIntroducedName('Am Okello Peter.'), 'Okello Peter');
  for (const said of ['I am an agent', 'Im coming tomorrow', 'I am fine', 'I am Sarah', 'I\'m selling land in Kira', 'I am waiting for the photos', 'I am in Kampala now', 'I am Blue Wave Property', 'Kira 3 bedroom house 300m']) {
    assert.strictEqual(route.selfIntroducedName(said), '', said);
  }
  assert.strictEqual(route.agentPageNameIsStandIn({ full_name: 'musa' }), true);
  assert.strictEqual(route.agentPageNameIsStandIn({ full_name: 'sentumbwe bernard' }), true);
  assert.strictEqual(route.agentPageNameIsStandIn({ full_name: 'Elijah' }), true);
  assert.strictEqual(route.agentPageNameIsStandIn({ full_name: 'tiktok.com' }), true);
  assert.strictEqual(route.agentPageNameIsStandIn({ full_name: 'Mukasa Joseph' }), false);
  assert.strictEqual(route.agentPageNameIsStandIn({ full_name: 'Test Home' }), false);
});

test('an agent who says who they are names a stand-in page, and can put it right', async () => {
  const follow = require('../services/callingFollowThrough');
  const original = follow.fixProfileName;
  const renamed = [];
  follow.fixProfileName = async ({ agentId, name, by }) => { renamed.push({ agentId, name, by }); return { agent_id: agentId, name, approved: false }; };
  try {
    const data = { whatsapp_agent_self_intake: true, agent: { id: 'agent-650', full_name: 'musa', greeting_name: 'musa' } };
    const first = await route.agentSelfIntroductionReply({ phone: '256700000650', data, cleanBody: 'Iam Mukas Joseph 0700000172 operating in Kampala city .' });
    assert.strictEqual(first, '👍 Thank you, Mukas! Your makaug page now shows your name: *Mukas Joseph*.');
    assert.strictEqual(data.agent.full_name, 'Mukas Joseph');
    // Three minutes later, spelt right: put right, though the page now shows a name.
    const second = await route.agentSelfIntroductionReply({ phone: '256700000650', data, cleanBody: 'Iam Mukasa Joseph operating in Kampala city .' });
    assert.match(second, /\*Mukasa Joseph\*/);
    assert.deepStrictEqual(renamed.map((item) => item.name), ['Mukas Joseph', 'Mukasa Joseph']);
    assert.strictEqual(renamed[0].by, 'agent_self_introduction');
    // The same name again changes nothing.
    assert.strictEqual(await route.agentSelfIntroductionReply({ phone: '256700000650', data, cleanBody: 'I am Mukasa Joseph' }), '');

    // A page with a real name is not renamed by a stray "I am …". Since 29 Dec
    // 2026 they are thanked by that name, so it is never kept as a description.
    const named = { whatsapp_agent_self_intake: true, agent: { id: 'agent-651', full_name: 'Test Home' } };
    assert.match(await route.agentSelfIntroductionReply({ phone: '256700000651', data: named, cleanBody: 'I am Okello Peter' }), /^👍 Thank you, Okello/);
    assert.strictEqual(named.agent.full_name, 'Test Home');
    // Staff in Agent 007 are not renaming anyone.
    const staff = { whatsapp_agent_self_intake: false, agent: { id: 'agent-652', full_name: 'musa' } };
    assert.strictEqual(await route.agentSelfIntroductionReply({ phone: '256700000652', data: staff, cleanBody: 'I am Okello Peter' }), '');
    assert.strictEqual(renamed.length, 2);
  } finally {
    follow.fixProfileName = original;
  }
});
