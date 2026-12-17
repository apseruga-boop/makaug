'use strict';

/**
 * Branching call scripts ("routing"). During a call the caller sees what to
 * say and the replies they are most likely to give. Tapping a reply shows what
 * to say next. Every branch ends in a suggested wrap-up (outcome, note, next
 * step, when to call back) that pre-fills the wrap-up, so he only confirms.
 *
 * Node: { say, replies: [[label, nodeId], ...] }
 * End:  { end: { outcome, note, next, when, checks, hello } }
 *   when:   '24h' | '2d' | '3d' | 'mon' | 'best' | '2w' | 'tom9' (tomorrow 09:00) | 'today' (later today, +3h,
 *           only when they asked for it) | 'pick' (the caller picks the date in the wrap-up)
 *   lg:     the same line in Luganda (script v2 section 12), shown when the call is in Luganda
 *   form:   'seeker' | 'meet' (area + day for a meeting)
 *   text:   true on an end whose next step is "Text them…": the wrap-up shows "Send text now"
 *   checks: true when the path covered every close check (price, MoMo code, Hello...)
 *   hello:  true when they sent (or agreed to send) their properties on WhatsApp, or a "Hello"
 * Placeholders: {greeting} {name} {caller} {opener} {momo} {wa}
 */

const WRONG = { end: { outcome: 'wrong_number', note: 'Wrong number' } };
const DNC = { end: { outcome: 'do_not_contact', note: 'Asked not to be called again' } };

// Every route is inbound-first: we ask them to send their properties to our WhatsApp ({wa}) and the
// team answers there (Arthur, 17 Dec 2026: their properties straight away, not a "Hi" first, which
// only made it longer; the first property sets up a profile opened on an Interested call). We never
// send WhatsApp messages or films from the calls (Arthur, 21 Nov 2026). A text by SMS (the Texts
// tab, sent from the company phone through Phone Link) is fine.

// Script v2 section 12: the short Luganda lines (callers who speak Luganda well correct them; Arthur/Sharon to check).
const LG = Object.freeze({
  greeting: 'Gyebale ko nnyabo/ssebo! Oli otya? Nsuubira oli bulungi.',
  intro: "Nze {caller} okuva ku makaug.com, omukutu gw'amayumba mu Uganda.",
  who: 'Oli agent, nnannyini kifo, oba okilabirira?',
  value: "Ebifo byo birabika eri abantu bonna abanoonya amayumba, n'erinnya lyo n'ennamba yo. Osasula 50,000 buli mwezi, osobola okuyimiriza mu mwezi gwonna.",
  sendNow: 'Osobola okutuweereza ebifo byo ku WhatsApp kati: ebifaananyi ne vidiyo, n\'okunnyonnyola (ekitundu ne bbeeyi)? Nkulindiridde.',
  pay: 'Osobola okusasula leero ku MoMo merchant code {momo}?',
  callBack: 'Nkukubire ddi? Enkya mu kiseera kino?',
  thanks: "Weebale nnyo! Obeere n'olunaku olulungi.",
  sorry: 'Nsonyiwa okukutawaanya. Tewali agenda kukukubira nate.'
});

const later = (outcome, next) => ({
  say: 'Of course! When is best for you: tomorrow at this time, later today, or another day?',
  lg: LG.callBack,
  replies: [
    ['Tomorrow, this time', `${outcome}_cb_24h`],
    ['Later today (+3h)', `${outcome}_cb_today`],
    ['Tomorrow morning 9–10', `${outcome}_cb_tom9`],
    ['In 2 days', `${outcome}_cb_2d`],
    ['Next week', `${outcome}_cb_mon`],
    ['Pick a date', `${outcome}_cb_pick`]
  ],
  _ends: {
    [`${outcome}_cb_today`]: { end: { outcome, note: 'Busy, asked to call back later today', next, when: 'today' } },
    [`${outcome}_cb_tom9`]: { end: { outcome, note: 'Busy, asked to call back tomorrow morning (9–10)', next, when: 'tom9' } },
    [`${outcome}_cb_pick`]: { end: { outcome, note: 'Busy, asked to call back on a day they chose', next, when: 'pick' } },
    [`${outcome}_cb_24h`]: { end: { outcome, note: 'Busy, asked to call back tomorrow', next, when: '24h' } },
    [`${outcome}_cb_2d`]: { end: { outcome, note: 'Busy, asked to call back in 2 days', next, when: '2d' } },
    [`${outcome}_cb_mon`]: { end: { outcome, note: 'Busy, asked to call back next week', next, when: 'mon' } }
  }
});

// Shared branches: angry / hung up, and switching to Luganda.
const angry = (back) => ({
  say: 'I am sorry to have disturbed you. I will note it so nobody calls you at a bad time. Have a good day.',
  lg: LG.sorry,
  replies: [['They hung up', 'angry_hungup'], ['Never call me again', 'dnc'], ['Calmed down, go on', back]]
});
const ANGRY_END = { end: { outcome: 'rejected', note: 'Angry / hung up', next: 'King to decide' } };

const TEXT_NEXT = 'Text them the makaug.com link (Send text now), then call back';
const OBJ = ['Has a worry / objection…', 'objections'];

const NEW_AGENTS = {
  start: 'open',
  nodes: {
    // Script v2 section 2: greet, ask how they are, and ask for a good moment first.
    open: {
      say: '{greeting} {name}! How are you doing today? I hope you and the family are well. It is {caller} calling from makaug.com, the Ugandan property website. {opener} Is this a good moment for two minutes?',
      lg: LG.greeting + ' ' + LG.intro,
      replies: [['Yes, go on', 'who_are_you'], ['Busy / call me later', 'later'], ['Who is this? / where did you get my number?', 'who'], ['Wrong person / looking for a place?', 'wrong_person'], ['Speak Luganda, please', 'luganda']]
    },
    who_are_you: {
      say: 'I saw your property post online, it looks great. Are you the agent, the owner, or looking after it for someone?',
      lg: LG.who,
      replies: [['I am an agent', 'pitch_agent'], ['I am the owner', 'pitch_owner'], ['I am the caretaker', 'caretaker'], ['Looking for a place', 'seeker'], ['Wrong number', 'wrong']]
    },
    luganda: {
      lang: 'lg',
      say: '(Switch to Luganda.) ' + LG.greeting + ' ' + LG.intro + ' ' + LG.who,
      lg: LG.greeting + ' ' + LG.intro + ' ' + LG.who,
      replies: [['Agent', 'pitch_agent'], ['Owner', 'pitch_owner'], ['Caretaker', 'caretaker'], ['Busy / call me later', 'later']]
    },
    pitch_agent: {
      say: 'Thank you! makaug.com puts your places in front of people searching for homes, land and offices all over Uganda. Every listing shows your name and number, so buyers and tenants call you directly, no middleman. It is UGX 50,000 a month, about UGX 1,700 a day, no contract, stop any month. How many places do you have right now?',
      lg: LG.value,
      replies: [['Sounds good, how do I join?', 'close_ask'], ['How does it work?', 'how'], ['I already use another site (Jiji, Facebook…)', 'elsewhere'], OBJ, ["I'm the owner, not an agent", 'pitch_owner'], ['Not interested', 'notint']]
    },
    pitch_owner: {
      say: 'Thank you! makaug.com shows your place to buyers and renters all over Uganda, and they call you directly. For owners it is UGX 20,000 a month, no contract, stop any month.',
      lg: LG.value.replace('50,000', '20,000'),
      replies: [['OK, how do I start?', 'close_ask'], ['How does it work?', 'how'], ['Has a place to list right now', 'list_now'], ['Send it on WhatsApp', 'send_wa'], OBJ, ['Not interested', 'notint']]
    },
    caretaker: {
      say: 'Thank you so much for looking after it! Who decides on renting or selling? Could you share their number, or pass on a message for me?',
      lg: LG.who,
      replies: [['Gives the owner / agent number', 'referral'], ['Caretaker can list it', 'pitch_owner'], ['Will pass the message on', 'caretaker_pass'], ['Not interested', 'notint']]
    },
    wrong_person: {
      say: 'Sorry about that! Who am I speaking to? I am {caller} from makaug.com, the property site.',
      replies: [['Looking for a place to rent or buy', 'seeker'], ['Wrong number', 'wrong'], ['Knows the owner / agent', 'referral'], ['Where did you get my number?', 'who'], ['Angry / hung up', 'angry']]
    },
    who: {
      say: 'It is {caller} from makaug.com. I saw your property post online, it looked lovely. If you would rather not get calls, just say and I will make sure nobody calls again.',
      lg: LG.intro,
      replies: [['OK, go on', 'who_are_you'], ['Do not call me again', 'dnc'], ['Not interested', 'notint'], ['Angry / hung up', 'angry']]
    },
    angry: angry('pitch_agent'),
    how: {
      say: 'You send your properties to us on WhatsApp at {wa}: photos and videos of each, with a description: what it is, the area and the price. The team puts them up with your name and number, usually within a day. You can also list them yourself on makaug.com. Shall we send the first one together now?',
      lg: LG.value + ' ' + LG.sendNow,
      replies: [['Yes, sending a property now', 'say_hi_now'], ['Sounds good, how do I join?', 'close_ask'], ['Has a place to list right now', 'list_now'], ['Send it on WhatsApp', 'send_wa'], OBJ, ['Let me think about it', 'think']]
    },
    // Script v2 section 6: sent WHILE we are on the call (124 "will send later", about 9 did). Since
    // 17 Dec 2026 it is their first property, not a Hi.
    say_hi_now: {
      say: 'Could you open WhatsApp now and send your first property to {wa}: photos and videos, with a description: what it is, the area and the price? I will wait. Tell me when it is sent and I will check it has arrived.',
      lg: LG.sendNow,
      hi_check: true,
      replies: [['Sent ✓ (tap “Arrived on WhatsApp?” to check)', 'hi_done'], ['Not on WhatsApp / owner not on WhatsApp', 'sayhi_nowa'], ['Cannot now (driving, busy)', 'sayhi_cant'], ['Wants details first', 'sayhi_details']]
    },
    hi_done: {
      say: 'Wonderful, thank you! The team checks it and puts it up with your name and number. The UGX 50,000 (owners UGX 20,000) goes by MoMo merchant code {momo}; send the reference in the same WhatsApp chat. Does that work for you?',
      lg: LG.thanks + ' ' + LG.pay,
      replies: [['Paying today ✓', 'signed_today'], ['Pay on a date', 'signed_date'], ['Needs to see it working first', 'hi_see_first'], ['Changed their mind', 'notint']]
    },
    // "Send it on WhatsApp" (Arthur, 22 Nov 2026): calls never send on WhatsApp; they send us their properties, or we text the link.
    send_wa: {
      say: 'Happy to! We do not send from calls, so the quickest is you send your properties to us on WhatsApp at {wa} now, and the team replies there with everything. If you are not on WhatsApp, I will text you the makaug.com link by SMS.',
      lg: LG.sendNow,
      replies: [['Sending a property now', 'say_hi_now'], ['No, text me ✓', 'send_wa_ok'], ['Let me think about it', 'think'], ['Not interested', 'notint']]
    },
    send_wa_ok: { end: { outcome: 'interested', note: 'Asked for WhatsApp; agreed to get the link by text', next: TEXT_NEXT, when: '24h', text: true } },
    price: {
      say: 'One tenant or one sale pays it back many times. It is less than UGX 1,700 a day for a month of buyers and renters seeing your places, and you can stop any month. There is no free trial and no long contract.',
      lg: LG.value,
      replies: [['OK, let us do it', 'close_ask'], ['How does it work?', 'how'], ['No money right now', 'no_money_date'], ['Let me think about it', 'think'], ['Still too much', 'no_price']]
    },
    elsewhere: {
      say: 'Keep them! Many agents list on both. makaug brings buyers to one place and shows your name and number. It is one more door for clients.',
      replies: [['OK, how do I join?', 'close_ask'], ['Send a property now', 'say_hi_now'], ['Price / fees too high', 'price'], ['Send it on WhatsApp', 'send_wa'], ['Let me think about it', 'think'], ['Not interested', 'no_other']]
    },
    // Script v2 section 7: pick the objection you heard.
    objections: {
      say: 'Pick the one you heard, then say the line.',
      replies: [['Too expensive', 'price'], ['No money now', 'no_money_date'], ['Will pay next month / next year', 'pay_later_month'], ['Broker, commission only', 'broker_commission'], ['More worries…', 'objections2'], ['Not interested', 'notint']]
    },
    objections2: {
      say: 'Pick the one you heard, then say the line.',
      replies: [['Uses another site', 'elsewhere'], ['Wants to meet first', 'meet'], ['No properties right now', 'no_properties_now'], ['Is this real? / scam worry', 'trust'], ['Will it bring clients?', 'results'], ['‹ Other worries', 'objections']]
    },
    no_money_date: {
      say: 'I understand, money is tight for many people this month. One tenant or one sale pays it back many times. Would it help to start next week, or on a day after payday?',
      lg: LG.pay,
      replies: [['Start next week', 'nm_week'], ['After payday: pick a date', 'nm_pick'], ['Send a property now meanwhile', 'say_hi_now'], ['Still no', 'no_price']]
    },
    pay_later_month: {
      say: 'Thank you for being honest. Shall I note a date and call you then? Meanwhile, send us your properties on WhatsApp, photos and videos of each with a description, so we have them ready.',
      lg: LG.callBack + ' ' + LG.sendNow,
      replies: [['Sends a property now', 'say_hi_now'], ['Note a date', 'plm_pick'], ['Will send properties later', 'plm_will_hi'], ['Not interested', 'notint']]
    },
    broker_commission: {
      say: 'I hear you. Our plan is a flat UGX 50,000 a month, so there is no commission on your deals at all. Everything you earn stays with you.',
      replies: [['OK, how do I join?', 'close_ask'], ['Let me think about it', 'think'], ['Still commission only', 'no_broker']]
    },
    no_properties_now: {
      say: 'No problem! When you get a new place, send it on WhatsApp and we will put it up the same day. Shall I check back in two weeks?',
      replies: [['Yes, check back in 2 weeks', 'nprop_2w'], ['Has one after all: sending it now', 'say_hi_now'], ['Not interested', 'nprop_notint']]
    },
    trust: {
      say: 'Good question, you should be careful. Have a look at makaug.com now while we talk, and you only pay to our MoMo merchant code {momo} in the name makaug. Nobody will ever ask for your PIN.',
      replies: [['OK, sending a property now', 'say_hi_now'], ['Text me the link', 'trust_text'], ['Still unsure', 'think']]
    },
    results: {
      say: 'Clear photos and a good price get the most calls. The team will help you with the photos when you send them on WhatsApp.',
      replies: [['Sending a property now', 'say_hi_now'], ['OK, how do I join?', 'close_ask'], ['Let me think about it', 'think']]
    },
    meet: {
      form: 'meet',
      say: 'That is very reasonable. We work by phone and WhatsApp so you can start today, and I will ask the team to arrange a time to meet you. Which area and day suit you?',
      replies: [['Fine, start by phone', 'close_ask'], ['Still wants to meet (area + day noted)', 'meet_end'], ['Let me think about it', 'think']]
    },
    list_now: {
      say: 'Let us do it now. Send photos and videos of the first place on WhatsApp to {wa}, with a description: what it is, the area and the price, or I can text you the link to list it yourself on makaug.com.',
      lg: LG.sendNow,
      hi_check: true,
      replies: [['Sending it now ✓', 'listnow_hello'], ['Text me the link', 'listnow_link'], ['Will do it later', 'think']]
    },
    think: {
      say: 'No problem. Have a look at makaug.com, and when you are ready, send your properties on WhatsApp to {wa}: photos and videos of each, with a description. The team answers there, questions too. When shall I call you back?',
      lg: LG.sendNow + ' ' + LG.callBack,
      replies: [['Sent a property ✓, call in 2 days', 'think_hello'], ['Will send properties later', 'think_will_hi'], ['Call me in 2 days', 'think_nohello'], ['Call me next week', 'think_mon']]
    },
    close_ask: {
      say: 'Lovely! Let us get your first place up today. Two quick steps: first, send your first property on WhatsApp now to {wa} (photos and videos, with a description: what it is, the area and the price), I will stay on the line; then the UGX 50,000 (owners UGX 20,000) by MoMo merchant code {momo}, and send the reference in the same chat. No free trial. Does that work for you?',
      lg: LG.sendNow + ' ' + LG.pay,
      replies: [['Send a property together now', 'say_hi_now'], ['Paying today ✓', 'signed_today'], ['Will pay tomorrow', 'signed_tomorrow'], ['Pay on a date', 'signed_date'], ['Needs to see it working first', 'see_first'], ['Changed their mind', 'notint']]
    },
    notint: {
      say: 'That is fine, thank you for your time. May I ask what would make it useful for you one day?',
      lg: LG.thanks,
      replies: [['Price', 'no_price'], ['Uses another site', 'no_other'], ['Broker, commission only', 'no_broker'], ['No properties now', 'nprop_notint'], ['More reasons…', 'notint2'], ['Do not call again', 'dnc']]
    },
    notint2: {
      say: 'Thank you. Which one is closest?',
      lg: LG.thanks,
      replies: [['Wants to meet first', 'meet'], ['Not an agent / no property', 'no_agent'], ['Looking for a place, not listing', 'seeker'], ['Just not interested', 'no_plain'], ['‹ Other reasons', 'notint']]
    },
    // Looking for a property (Arthur, 22 Nov 2026): the caller fills in area, budget, type and
    // bedrooms; that logs a home-seeker lead and opens a friendly text with a makaug.com search
    // link for the area. The call then ends as "Seeker, text sent".
    seeker: {
      form: 'seeker',
      say: 'No problem, we can help! makaug.com has places to rent and buy all over Uganda. Which area, what budget, to rent or to buy, and how many bedrooms? I will text you a search link for that area now.',
      replies: [['Search link texted ✓', 'seeker_link'], ['Will search myself', 'seeker_self'], ['Has a place to list too', 'list_now']]
    },
    later: null,
    wrong: WRONG,
    dnc: DNC,
    angry_hungup: ANGRY_END,
    referral: { end: { outcome: 'wrong_number', note: 'Not the decision-maker; gave the owner / agent number', next: 'Add their number with ➕ Add number and call them' } },
    caretaker_pass: { end: { outcome: 'call_back', note: 'Caretaker will pass the message to the owner', next: 'Call back to reach the owner', when: '2d' } },
    meet_end: { end: { outcome: 'interested', note: 'Wants to meet before joining', next: 'King to arrange a meeting', when: '2d' } },
    listnow_hello: { end: { outcome: 'interested', note: 'Has a place to list now; sent it on WhatsApp', next: 'Check their first places came in on WhatsApp, then call back', when: '24h', hello: true } },
    listnow_link: { end: { outcome: 'interested', note: 'Has a place to list now; wants the link by text', next: TEXT_NEXT, when: '24h', text: true } },
    think_hello: { end: { outcome: 'interested', note: 'Wants to think about it; sent a property on WhatsApp', next: 'Call back to sign them up', when: '2d', hello: true } },
    think_will_hi: { end: { outcome: 'will_say_hi', note: 'Wants to think about it; will send their properties on WhatsApp later', next: 'Check WhatsApp for their properties, then call back', when: '2d' } },
    think_nohello: { end: { outcome: 'interested', note: 'Wants to think about it', next: 'Call back; ask them to send their properties on WhatsApp', when: '2d' } },
    think_mon: { end: { outcome: 'interested', note: 'Wants to think about it, call next week', next: 'Call back; ask them to send their properties on WhatsApp', when: 'mon' } },
    sayhi_nowa: { end: { outcome: 'interested', note: 'Not on WhatsApp; getting the link by text', next: TEXT_NEXT, when: '24h', text: true } },
    sayhi_cant: { end: { outcome: 'will_say_hi', note: 'Could not send a property now (driving / busy); text sent so the number is saved', next: TEXT_NEXT, when: '24h', text: true } },
    sayhi_details: { end: { outcome: 'interested', note: 'Wants details first; link by text', next: TEXT_NEXT, when: '24h', text: true } },
    hi_see_first: { end: { outcome: 'hi_arrived', note: 'Their property arrived on the call; wants to see it live before paying', next: 'Help them send the rest, then call back once it is live', when: '24h', hello: true } },
    see_first: { end: { outcome: 'interested', note: 'Wants to see it working before paying', next: 'Call back once their first place is live', when: '24h' } },
    signed_today: { end: { outcome: 'signed_up', note: 'Signed up, paying by MoMo today', next: 'Confirm their first payment by MoMo', checks: true, hello: true } },
    signed_tomorrow: { end: { outcome: 'signed_up', note: 'Signed up, will pay tomorrow', next: 'Confirm their first payment by MoMo', when: '24h', checks: true, hello: true } },
    signed_date: { end: { outcome: 'signed_up', note: 'Signed up, will pay on the date they chose', next: 'Confirm their first payment by MoMo', when: 'pick', checks: true, hello: true } },
    nm_week: { end: { outcome: 'call_back', note: 'No money now; wants to start next week', next: 'Call back to sign them up', when: 'mon' } },
    nm_pick: { end: { outcome: 'call_back', note: 'No money now; call after payday', next: 'Call back to sign them up', when: 'pick' } },
    plm_pick: { end: { outcome: 'call_back', note: 'Will pay next month / next year', next: 'Call back to sign them up', when: 'pick' } },
    plm_will_hi: { end: { outcome: 'will_say_hi', note: 'Will pay later; will send their properties on WhatsApp meanwhile', next: 'Check WhatsApp for their properties, then call back', when: 'pick' } },
    nprop_2w: { end: { outcome: 'call_back', note: 'No properties right now; check back in 2 weeks', next: 'Call back: any new places?', when: '2w' } },
    trust_text: { end: { outcome: 'interested', note: 'Worried it is a scam; wants the link by text first', next: TEXT_NEXT, when: '24h', text: true } },
    seeker_link: { end: { outcome: 'seeker_texted', note: 'Looking for a place: home-seeker lead logged, search link texted' } },
    seeker_self: { end: { outcome: 'rejected', note: 'Seeker looking for a place, not a lister' } },
    no_price: { end: { outcome: 'rejected', note: 'Not interested: price too high' } },
    no_other: { end: { outcome: 'rejected', note: 'Not interested: uses another site' } },
    no_broker: { end: { outcome: 'rejected', note: 'Not interested: broker, commission only' } },
    nprop_notint: { end: { outcome: 'rejected', note: 'Not interested: no properties now' } },
    no_agent: { end: { outcome: 'rejected', note: 'Not an agent / no property' } },
    no_plain: { end: { outcome: 'rejected', note: 'Not interested' } }
  }
};

// Script v2 section 10: the re-call. Everyone here said yes before but none of their properties has
// reached our WhatsApp yet (17 Dec 2026: their properties, not a Hi).
const SAY_HI = {
  start: 'open',
  nodes: {
    open: {
      say: '{greeting} {name}, how are you doing? It is {caller} from makaug.com, we spoke on {last_call_day}. I am just checking you have our WhatsApp number. Could you send us your first property at {wa} now while we are talking: photos and videos, with a description: what it is, the area and the price?',
      lg: LG.greeting + ' ' + LG.intro + ' ' + LG.sendNow,
      hi_check: true,
      replies: [['Sends it now ✓ (tap “Arrived on WhatsApp?”)', 'sh_sent'], ['Already sent it', 'sh_already'], ['Not on WhatsApp', 'sh_nowa'], ['Busy / call me later', 'later'], ['No longer interested', 'sh_notint'], ['Something else…', 'sh_other']]
    },
    sh_other: {
      say: 'Of course. What is it?',
      replies: [['Speak Luganda, please', 'luganda'], ['Wrong number', 'wrong'], ['Do not call again', 'dnc'], ['Angry / hung up', 'angry']]
    },
    luganda: {
      lang: 'lg',
      say: '(Switch to Luganda.) ' + LG.greeting + ' ' + LG.intro + ' ' + LG.sendNow,
      lg: LG.greeting + ' ' + LG.intro + ' ' + LG.sendNow,
      hi_check: true,
      replies: [['Sends it now ✓', 'sh_sent'], ['Already sent it', 'sh_already'], ['Not on WhatsApp', 'sh_nowa'], ['Busy / call me later', 'later']]
    },
    sh_sent: {
      say: 'Wonderful, thank you! The team checks it and puts it up with your name and number, and replies to you there. Do you have more places to send?',
      lg: LG.thanks,
      hi_check: true,
      replies: [['Yes, more places to send', 'sh_hi_place'], ['That is all for now', 'sh_hi_end'], ['Wants to pay / sign up now', 'sh_hi_pay']]
    },
    sh_already: {
      say: 'Thank you! Let me check… If it has not reached us yet, could you check the number {wa} and send it once more while we talk?',
      hi_check: true,
      replies: [['It arrived ✓', 'sh_sent'], ['Sent it again now', 'sh_sent'], ['Will check later', 'sh_will']]
    },
    sh_notint: {
      say: 'That is fine, thank you for your time. May I ask why, so we can do better?',
      lg: LG.thanks,
      replies: [['Price', 'sh_no_price'], ['Uses another site', 'sh_no_other'], ['No property now', 'sh_no_prop'], ['Not an agent', 'sh_no_agent'], ['Just not interested', 'sh_no_plain'], ['Do not call again', 'dnc']]
    },
    angry: angry('open'),
    later: null,
    wrong: WRONG,
    dnc: DNC,
    angry_hungup: ANGRY_END,
    sh_hi_place: { end: { outcome: 'hi_arrived', note: 'Their property arrived; has more places to send', next: 'Check the rest of their places came in on WhatsApp', when: '24h', hello: true } },
    sh_hi_end: { end: { outcome: 'hi_arrived', note: 'Their property arrived; nothing more to send right now', next: 'Wait for more places on WhatsApp', hello: true } },
    sh_hi_pay: { end: { outcome: 'hi_arrived', note: 'Their property arrived; wants to sign up and pay', next: 'Confirm their first payment by MoMo', when: '24h', hello: true } },
    sh_will: { end: { outcome: 'will_say_hi', note: 'Says they sent it; not arrived yet, will check the number', next: 'Check WhatsApp for their properties, then call back', when: '24h' } },
    sh_nowa: { end: { outcome: 'call_back', note: 'Not on WhatsApp; getting the link by text', next: TEXT_NEXT, when: '2d', text: true } },
    sh_no_price: { end: { outcome: 'rejected', note: 'No longer interested: price' } },
    sh_no_other: { end: { outcome: 'rejected', note: 'No longer interested: uses another site' } },
    sh_no_prop: { end: { outcome: 'rejected', note: 'No longer interested: no property now' } },
    sh_no_agent: { end: { outcome: 'rejected', note: 'No longer interested: not an agent' } },
    sh_no_plain: { end: { outcome: 'rejected', note: 'No longer interested' } }
  }
};

const PAYMENTS = {
  start: 'open',
  nodes: {
    open: {
      say: '{greeting} {name}, how are you doing? I hope you\'re well! It is {caller} from makaug.com. {opener} Thank you so much for signing up as an agent, and your places go live once the UGX 50,000 is paid. Can you pay today by MoMo merchant code {momo}?',
      lg: LG.greeting + ' ' + LG.intro + ' ' + LG.pay,
      replies: [['Yes, paying now', 'pay_now'], ['I paid already', 'paid_already'], ['Tomorrow / on a date', 'promise'], ['I have no money now', 'nomoney'], ['Busy / call me later', 'later'], ['Something else…', 'other']]
    },
    other: {
      say: 'Of course. What is it?',
      replies: [['I want to stop', 'stop'], ['Trial ended / not willing', 'trial_ended'], ['Wants to meet first', 'meet_first'], ['Wrong number', 'wrong'], ['Speak Luganda, please', 'luganda'], ['Angry / hung up', 'angry']]
    },
    luganda: {
      lang: 'lg',
      say: '(Switch to Luganda.) ' + LG.greeting + ' ' + LG.intro + ' ' + LG.pay,
      lg: LG.greeting + ' ' + LG.intro + ' ' + LG.pay,
      replies: [['Yes, paying now', 'pay_now'], ['Paid already', 'paid_already'], ['Tomorrow / on a date', 'promise']]
    },
    angry: angry('open'),
    pay_now: {
      say: 'Thank you! Dial *165*3#, choose Merchant code {momo}, amount 50,000. When it goes through, send the MoMo reference on WhatsApp to {wa}. Your places stay live once it is confirmed. (Never ask for their PIN: nobody from makaug ever needs it.)',
      lg: LG.pay,
      pin: true,
      replies: [['Paid on the call ✓', 'paid_now'], ['Will pay right after the call', 'promise_today'], ['MoMo is not working', 'momo_failed']]
    },
    paid_already: {
      say: 'Thank you! Please send the MoMo reference on WhatsApp to {wa} so we can match it. The amount is UGX 50,000 to merchant code {momo}, and your places stay live once it is confirmed.',
      replies: [['Will send the reference ✓', 'paid_ref'], ['Cannot find the reference', 'paid_noref'], ['Paid to another number', 'paid_noref']]
    },
    promise: {
      say: 'No problem. Which day can you pay? I will note it and call you that morning to help.',
      lg: LG.callBack,
      replies: [['Tomorrow', 'pr_24h'], ['In 2–3 days', 'pr_3d'], ['Next week', 'pr_mon'], ['Pick a date', 'pr_pick']]
    },
    // Script v2 section 8: trial ended, wants to meet first, MoMo not working. Never ask for a PIN.
    trial_ended: {
      say: 'I understand. What would make it worth it for you? I will pass it on so King can decide.',
      replies: [['No clients calling', 'te_clients'], ['Too expensive', 'te_price'], ['Will think about it', 'stop_think']]
    },
    meet_first: {
      form: 'meet',
      say: 'That is very reasonable. We work by phone and WhatsApp so your places can go live today, and I will ask the team to arrange a time to meet you. Which area and day suit you?',
      replies: [['Fine, paying now', 'pay_now'], ['Still wants to meet (area + day noted)', 'mf_end'], ['Will think about it', 'stop_think']]
    },
    momo_failed: {
      say: 'No worries. Try again after the call and send the reference on WhatsApp to {wa}; I will call you tomorrow to check. Remember: nobody from makaug will ever ask for your PIN.',
      pin: true,
      replies: [['Paid after all ✓', 'paid_now'], ['OK, will try again ✓', 'momo_24h'], ['Pick another day', 'pr_pick']]
    },
    nomoney: {
      say: 'I understand. Which day can you pay? I will note it and call you that day, so your places are ready to go live.',
      replies: [['Gives a day', 'promise'], ['Can pay part now', 'pay_now'], ['Wants to stop', 'stop']]
    },
    stop: {
      say: 'Sorry to hear that. Can I ask why, so we can fix it?',
      replies: [['No clients calling', 'stop_clients'], ['Too expensive', 'stop_price'], ['Will think about it', 'stop_think']]
    },
    later: null,
    wrong: WRONG,
    dnc: DNC,
    angry_hungup: ANGRY_END,
    paid_now: { end: { outcome: 'paid', note: 'Paid by MoMo on the call, sending the reference on WhatsApp', next: 'Check MoMo for UGX 50,000 and confirm', checks: true, hello: true } },
    paid_ref: { end: { outcome: 'paid', note: 'Says already paid, sending the MoMo reference', next: 'Check MoMo for UGX 50,000 and confirm', checks: true, hello: true } },
    paid_noref: { end: { outcome: 'promised', note: 'Says paid, no reference yet', next: 'Check MoMo for UGX 50,000', when: '24h' } },
    promise_today: { end: { outcome: 'promised', note: 'Will pay today after the call', next: 'Chase payment: check MoMo for UGX 50,000', when: '24h' } },
    pr_24h: { end: { outcome: 'promised', note: 'Will pay tomorrow', next: 'Chase payment: check MoMo for UGX 50,000', when: '24h' } },
    pr_3d: { end: { outcome: 'promised', note: 'Will pay in 2–3 days', next: 'Chase payment: check MoMo for UGX 50,000', when: '3d' } },
    pr_mon: { end: { outcome: 'promised', note: 'Will pay next week', next: 'Chase payment: check MoMo for UGX 50,000', when: 'mon' } },
    stop_clients: { end: { outcome: 'rejected', note: 'Wants to stop: no clients calling', next: 'King to decide' } },
    stop_price: { end: { outcome: 'rejected', note: 'Wants to stop: too expensive', next: 'King to decide' } },
    te_clients: { end: { outcome: 'rejected', note: 'Trial ended, not willing: no clients calling', next: 'King to decide' } },
    te_price: { end: { outcome: 'rejected', note: 'Trial ended, not willing: too expensive', next: 'King to decide' } },
    mf_end: { end: { outcome: 'call_back', note: 'Wants to meet before paying', next: 'King to arrange a meeting', when: '2d' } },
    momo_24h: { end: { outcome: 'promised', note: 'MoMo not working on the call; will try again and send the reference', next: 'Chase payment: check MoMo for UGX 50,000', when: '24h' } },
    pr_pick: { end: { outcome: 'promised', note: 'Will pay on the date they chose', next: 'Chase payment: check MoMo for UGX 50,000', when: 'pick' } },
    stop_think: { end: { outcome: 'call_back', note: 'Wants to think about paying', next: 'Call back', when: '2d' } }
  }
};

const RETENTION = {
  start: 'open',
  nodes: {
    open: {
      say: '{greeting} {name}, how are you doing? I hope you\'re well! It is {caller} from makaug.com. {opener} Just checking in to see how you are: how is makaug working for you? Are clients calling about your places?',
      replies: [['Going well', 'good'], ['No clients calling', 'noclients'], ['I will renew later', 'renew_later'], ['Already renewed', 'renewed_ref'], ['Busy / call me later', 'later'], ['Something else…', 'other']]
    },
    other: {
      say: 'Of course. What is it?',
      replies: [['Not renewing', 'stop'], ['Wrong number', 'wrong'], ['Speak Luganda, please', 'luganda'], ['Angry / hung up', 'angry']]
    },
    luganda: {
      lang: 'lg',
      say: '(Switch to Luganda.) Kale, twogere Luganda. makaug ekukolera etya? Abantu bakukubira ku bifo byo?',
      replies: [['Going well', 'good'], ['No clients calling', 'noclients'], ['Will renew later', 'renew_later']]
    },
    angry: angry('open'),
    good: {
      say: 'Great to hear! Your renewal is UGX 50,000 by MoMo merchant code {momo}; send the reference on WhatsApp to {wa}. Any new places or photos I can put up for you?',
      replies: [['Renewing now ✓', 'renew_now'], ['Has new places to list', 'new_places'], ['Will renew later', 'renew_later']]
    },
    noclients: {
      say: 'Let me check your places with you. Good photos and a clear price get more calls. Send new photos on WhatsApp to {wa} and the team will update them.',
      replies: [['Will send new photos', 'help_photos'], ['Has new places to list', 'new_places'], ['Wants to stop', 'stop']]
    },
    renew_later: {
      say: 'No problem. Which day? I will note it so your places do not go down.',
      replies: [['Tomorrow', 'rl_24h'], ['In 2 days', 'rl_2d'], ['Next week', 'rl_mon']]
    },
    renewed_ref: {
      say: 'Thank you! Please send the MoMo reference on WhatsApp to {wa} (UGX 50,000 to merchant code {momo}) so we can confirm it. Any new places or photos to put up?',
      replies: [['Will send the reference ✓', 'renew_now'], ['Cannot find the reference', 'rl_24h'], ['Has new places to list', 'new_places']]
    },
    stop: {
      say: 'Sorry to hear that. What would make it worth it for you? I will pass it on to the team.',
      replies: [['Too expensive', 'nr_price'], ['No time / stopped the business', 'nr_time'], ['Will think about it', 'nr_think']]
    },
    later: null,
    wrong: WRONG,
    dnc: DNC,
    angry_hungup: ANGRY_END,
    renew_now: { end: { outcome: 'renewed', note: 'Renewed by MoMo, sending the reference', next: 'Check MoMo and confirm the renewal', checks: true, hello: true } },
    new_places: { end: { outcome: 'will_list', note: 'Has new places to list', next: 'Help them list new places', when: '24h' } },
    help_photos: { end: { outcome: 'needs_help', note: 'No clients calling; will send new photos', next: 'Help them list new places', when: '24h' } },
    rl_24h: { end: { outcome: 'call_back', note: 'Will renew tomorrow', next: 'Chase the renewal payment', when: '24h' } },
    rl_2d: { end: { outcome: 'call_back', note: 'Will renew in 2 days', next: 'Chase the renewal payment', when: '2d' } },
    rl_mon: { end: { outcome: 'call_back', note: 'Will renew next week', next: 'Chase the renewal payment', when: 'mon' } },
    nr_price: { end: { outcome: 'not_renewing', note: 'Not renewing: too expensive', next: 'King to decide' } },
    nr_time: { end: { outcome: 'not_renewing', note: 'Not renewing: no time / stopped', next: 'King to decide' } },
    nr_think: { end: { outcome: 'call_back', note: 'Thinking about renewing', next: 'Chase the renewal payment', when: '2d' } }
  }
};

function build(tree, laterOutcome, laterNext) {
  const l = later(laterOutcome, laterNext);
  const nodes = { ...tree.nodes, later: { say: l.say, lg: l.lg, replies: l.replies }, ...l._ends };
  return Object.freeze({ start: tree.start, nodes });
}

const ROUTES = Object.freeze({
  new_agents: build(NEW_AGENTS, 'call_back', 'Call back'),
  payments: build(PAYMENTS, 'call_back', 'Chase payment: check MoMo for UGX 50,000'),
  retention: build(RETENTION, 'call_back', 'Call back'),
  say_hi: build(SAY_HI, 'call_back', 'Call back')
  // A 'retention_call' list is being planned separately; add its tree here when it is approved.
});

// Before the script: did they pick up? "No answer" saves at once and brings the next number.
const PICKUP = Object.freeze([['They answered', 'answered'], ['No answer', 'no_answer'], ['Voicemail', 'no_answer'], ['Phone off / unreachable', 'no_answer'], ['Busy tone / declined', 'no_answer']]);

/** Every `when` a route end may carry (the screen turns each into a date). */
const WHEN_KEYS = Object.freeze(['24h', '2d', '3d', 'mon', 'best', '2w', 'tom9', 'today', 'pick']);

module.exports = { ROUTES, PICKUP, LG, WHEN_KEYS, TEXT_NEXT };
