'use strict';

/**
 * What the caller says, by script variant, in English and Luganda.
 * The Luganda is a first draft: every Luganda block carries `check: true`
 * and the screen labels it "Ronald to check" until he has read it.
 *
 * {greeting} is filled on the screen from the time in Kampala
 * (morning before 12:00, afternoon until 17:00, evening after).
 * {name} is the person's first name when we have it, {caller} the caller.
 */

const MOMO_CODE = '27248497';
const SITE = 'https://makaug.com';

const GREETINGS = Object.freeze({
  en: { morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening' },
  lg: { morning: 'Wasuze otya nno', afternoon: 'Osiibye otya nno', evening: 'Osiibye otya nno' }
});

function partOfDay(date = new Date(), timeZone = 'Africa/Kampala') {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone }).format(date)) % 24;
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

function greetingFor(lang = 'en', date = new Date()) {
  const set = GREETINGS[lang] || GREETINGS.en;
  return set[partOfDay(date)];
}

const PRICE_EN = 'Agents pay UGX 50,000 a month, owners UGX 20,000. There is no free trial. You pay by MoMo to merchant code 27248497.';
const PRICE_LG = 'Ba agenti basasula UGX 50,000 buli mwezi, bannannyini mayumba UGX 20,000. Tewali kugezesa kwa bwereere. Osasula ku MoMo merchant code 27248497.';

const VARIANTS = Object.freeze({
  lead_follow_up: {
    label: 'New enquiry / lead',
    en: [
      ['Greeting', '{greeting} {name}, how are you doing? I hope you\'re well! My name is {caller} from makaug.com. Thank you for getting in touch about a place. Is now a good time?'],
      ['Questions', 'What are you looking for? Which area, and what budget? When do you need it?'],
      ['Help', 'Please say "Hi" on WhatsApp to 0780 863 394 and our team will answer you there with places that match. I can also text you a search link now.'],
      ['Close', 'Thank you so much, it was lovely talking to you! Once you say Hi on WhatsApp, our team will answer you there. Have a wonderful day!']
    ],
    lg: [
      ['Okulamusa', '{greeting} {name}, oli otya? Nsuubira oli bulungi! Nze {caller} okuva ku makaug.com. Webale okututuukirira. Kati kiseera kirungi?'],
      ['Ebibuuzo', 'Onoonya ki? Kitundu ki, era ssente meka? Okyetaaga ddi?'],
      ['Okuyamba', 'Wandiika "Hi" ku WhatsApp ku 0780 863 394, ttiimu yaffe ejja kukuddamu eyo.'],
      ['Okumaliriza', 'Webale nnyo, kibadde kirungi okwogera naawe! Nja kukukomawo. Beera n\'olunaku olulungi!']
    ]
  },
  cold_call: {
    label: 'First-time cold call',
    en: [
      ['Greeting', '{greeting} {name}, how are you doing? I hope you\'re well! My name is {caller} from makaug.com. Do you have two minutes?'],
      ['Why I am calling', 'makaug.com is where people in Uganda search for houses, land and rentals. We help agents get those enquiries straight to their phone.'],
      ['Questions', 'Are you an agent or do you own the places? Which areas do you cover? How many places do you have right now?'],
      ['Offer', PRICE_EN],
      ['Close', 'Shall I sign you up now? Please send your properties on WhatsApp to 0780 863 394: photos and videos of each, with a description. I can text you the link right now. Thank you so much for your time!']
    ],
    lg: [
      ['Okulamusa', '{greeting} {name}, oli otya? Nsuubira oli bulungi! Nze {caller} okuva ku makaug.com. Olina eddakiika bbiri?'],
      ['Lwaki nkubira', 'makaug.com abantu mu Uganda we banoonyeza amayumba, ettaka n\'ebisulo. Tuyamba ba agenti okufuna abaagala okugula oba okupangisa.'],
      ['Ebibuuzo', 'Oli agenti oba ggwe nnannyini? Okola mu bitundu ki? Olina ebifo bimeka kaakano?'],
      ['Ekiweebwayo', PRICE_LG],
      ['Okumaliriza', 'Nkuwandiise kaakano? Tuweereze ebifo byo ku WhatsApp ku 0780 863 394: ebifaananyi ne vidiyo bya buli kifo, n\'okunnyonnyola. Era nsobola okukuweereza link mu SMS kaakano.']
    ]
  },
  found_online: {
    label: 'Found-online lister',
    en: [
      ['Greeting', '{greeting} {name}, how are you doing? I hope you\'re well! My name is {caller} from makaug.com.'],
      ['Why I am calling', 'I saw your place posted online and it looks lovely. People searching makaug.com can already see it, and I want to make sure the enquiries come to you, not someone else.'],
      ['Questions', 'Is it still available? Are you the agent or the owner? Do you have more places we can put up for you?'],
      ['Offer', PRICE_EN + ' With an agent account your places carry your name and your number.'],
      ['Close', 'Shall I set up your account now? I can text you the link right now, and please send your properties on WhatsApp to 0780 863 394: photos and videos of each, with a description. Thank you so much for your time!']
    ],
    lg: [
      ['Okulamusa', '{greeting} {name}, oli otya? Nsuubira oli bulungi! Nze {caller} okuva ku makaug.com.'],
      ['Lwaki nkubira', 'Nalabye ekifo kyo ku mutimbagano. Abanoonya ku makaug.com bakiraba, era njagala abakyagala bakutuukeko ggwe.'],
      ['Ebibuuzo', 'Kikyaliwo? Oli agenti oba nnannyini? Olina ebifo ebirala bye tuyinza okuteekako?'],
      ['Ekiweebwayo', PRICE_LG],
      ['Okumaliriza', 'Nkuggulire akawunti kaakano? Nsobola okukuweereza link mu SMS, era tuweereze ebifo byo ku WhatsApp ku 0780 863 394: ebifaananyi ne vidiyo bya buli kifo, n\'okunnyonnyola.']
    ]
  },
  existing_contact: {
    label: 'Existing contact',
    en: [
      ['Greeting', '{greeting} {name}, how are you doing? I hope you\'re well! It is {caller} from makaug.com again. It was lovely speaking with you before.'],
      ['Why I am calling', 'Last time: {history}. I wanted to follow up and see if you are ready to start.'],
      ['Questions', 'Did you have a look at makaug.com? Any questions about how it works or how clients reach you?'],
      ['Offer', PRICE_EN],
      ['Close', 'Shall we sign you up today? I would be happy to do it with you on this call. Thank you so much!']
    ],
    lg: [
      ['Okulamusa', '{greeting} {name}, oli otya? Nsuubira oli bulungi! Nze {caller} okuva ku makaug.com nate. Kyali kirungi okwogera naawe.'],
      ['Lwaki nkubira', 'Omulundi oguwedde: {history}. Njagala okumanya oba weetegese okutandika.'],
      ['Ebibuuzo', 'Walabye ku makaug.com? Olina ekibuuzo kyonna?'],
      ['Ekiweebwayo', PRICE_LG],
      ['Okumaliriza', 'Tukuwandiise leero? Nsobola okukikola naawe ku ssimu eno.']
    ]
  },
  // 17 Dec 2026 (Arthur): the re-call asks for their properties, not a Hi first ("that prolongs the process").
  say_hi: {
    label: 'Ask to send properties',
    en: [
      ['Greeting', 'Hi {name}, how are you doing? Hope you\'re well! It is {caller} from makaug.com. Thank you so much for saying yes when we spoke.'],
      ['Ask them to send their properties (must)', 'One small thing, please: send your properties on WhatsApp to makaug on 0780 863 394: photos and videos of each, with a description: what it is, the area and the price. We put them up for you with your name and number. Could you send the first one now while we talk?', 'hello'],
      ['If they already did', 'Thank you! Sometimes it goes from another number. Please send it from this number so we know it is you.'],
      ['Close', 'Thank you so much, it was lovely talking to you! Once the first one is in, send the rest the same way, one property per message. Have a wonderful day!']
    ],
    lg: [
      ['Okulamusa', 'Hi {name}, oli otya? Nsuubira oli bulungi! Nze {caller} okuva ku makaug.com. Webale nnyo okukkiriza bwe twayogera.'],
      ['Basabe baweereze ebifo byabwe (kyetaagisa)', 'Ekintu kimu kyokka: tuweereze ebifo byo ku WhatsApp eri makaug ku 0780 863 394: ebifaananyi ne vidiyo bya buli kifo, n\'okunnyonnyola: kiki, kiri wa ne bbeeyi. Tubiteeka ku mukutu n\'erinnya lyo n\'ennamba yo. Osobola okuweereza ekisooka kati nga twogera?', 'hello'],
      ['Bwe baba baakikola', 'Webale! Oluusi kiva ku nnamba endala. Kiweereze okuva ku nnamba eno tumanye nti ggwe.'],
      ['Okumaliriza', 'Webale nnyo, kibadde kirungi okwogera naawe! Ekisooka bwe kimala okutuuka, weereza n\'ebirala mu ngeri y\'emu, ekifo kimu mu bubaka bumu. Beera n\'olunaku olulungi!']
    ]
  },
  payment_follow_up: {
    label: 'Payment follow-up',
    en: [
      ['Greeting', '{greeting} {name}, how are you doing? I hope you\'re well! It is {caller} from makaug.com.'],
      ['Why I am calling', 'Thank you for joining us, your agent account is set up. To keep your places live and the enquiries coming, the monthly fee needs to be paid.'],
      ['How to pay', 'Pay UGX 50,000 by MoMo to merchant code 27248497, then send me the reference so we can confirm it.'],
      ['Questions', 'Would today work for you? If not, which day suits you best? Is there anything I can help with?'],
      ['Close', 'Thank you so much! I will look out for the payment and confirm on WhatsApp. Have a lovely day!']
    ],
    lg: [
      ['Okulamusa', '{greeting} {name}, oli otya? Nsuubira oli bulungi! Nze {caller} okuva ku makaug.com.'],
      ['Lwaki nkubira', 'Akawunti yo eya agenti etegekeddwa. Okusobola ebifo byo okusigala nga birabika, ssente za buli mwezi zeetaaga okusasulwa.'],
      ['Engeri y\'okusasula', 'Sasula UGX 50,000 ku MoMo merchant code 27248497, oluvannyuma ompeereze reference.'],
      ['Ebibuuzo', 'Osobola okusasula leero? Bwe kitaba, lunaku ki?'],
      ['Okumaliriza', 'Webale nnyo! Nja kukebera ssente era nkukakase ku WhatsApp. Beera n\'olunaku olulungi!']
    ]
  },
  retention: {
    label: 'Check-in and renewal',
    en: [
      ['Greeting', '{greeting} {name}, how are you doing? I hope you\'re well! It is {caller} from makaug.com. Just checking in to see how you are.'],
      ['Check in', 'How is makaug working for you? Are clients reaching you?'],
      ['Help them list', 'Do you have new places? Send me the photos and details on WhatsApp and I will help you put them up today.'],
      ['Renewal', 'Your renewal is UGX 50,000 by MoMo to merchant code 27248497. Paying on time keeps your places at the top.'],
      ['Close', 'Is there anything we can do better for you? Thank you so much for being with makaug.com!']
    ],
    lg: [
      ['Okulamusa', '{greeting} {name}, oli otya? Nsuubira oli bulungi! Nze {caller} okuva ku makaug.com. Nkukebera bukebezi.'],
      ['Okubuuza', 'makaug ekukolera etya? Abaguzi bakutuukako?'],
      ['Okuyamba okuteeka', 'Olina ebifo ebipya? Mpeereza ebifaananyi ku WhatsApp nkuyambe okubiteeka leero.'],
      ['Okuzza obuggya', 'Okuzza obuggya UGX 50,000 ku MoMo merchant code 27248497.'],
      ['Okumaliriza', 'Waliwo kye tuyinza okukola obulungi okusinga?']
    ]
  },
  // Weekly agent check-in (Arthur, 12 Dec 2026). No payment pitch: it is about listing and leads. lg: Ronald to check.
  agent_checkin: {
    label: 'Weekly agent check-in',
    en: [
      ['Greeting', '{greeting} {name}, how are you doing? I hope you\'re well! It is {caller} from makaug.com. Just a quick check-in.'],
      ['How is it going', 'How is makaug working for you this week?'],
      ['New places', 'Do you have any new properties we can put up for you? Send the photos, price and area on WhatsApp and the team will list them.'],
      ['Leads', 'Are clients reaching you, by WhatsApp or by phone? Have you had any enquiries from makaug lately?'],
      ['Close', 'Thank you so much for your time! Anything else we can do better for you?']
    ],
    lg: [
      ['Okulamusa', '{greeting} {name}, oli otya? Nsuubira oli bulungi! Nze {caller} okuva ku makaug.com. Nkukebera bukebezi.'],
      ['Bigenda bitya', 'makaug ekukolera etya wiiki eno?'],
      ['Ebifo ebipya', 'Olina ebifo ebipya bye tuyinza okukuteerako? Weereza ebifaananyi, ebbeeyi n’ekitundu ku WhatsApp, ttiimu ejja kubiteeka.'],
      ['Bakasitoma', 'Bakasitoma bakutuukako, ku WhatsApp oba ku ssimu?'],
      ['Okumaliriza', 'Webale nnyo okumpa obudde! Waliwo kye tuyinza okukola obulungi okusinga?']
    ],
    sw: [
      ['Salamu', '{greeting} {name}, habari yako? Natumaini uko salama! Ni {caller} kutoka makaug.com. Ni ukaguzi mfupi tu.'],
      ['Inaendeleaje', 'makaug inakufanyia kazi vipi wiki hii?'],
      ['Mali mpya', 'Una mali mpya tunazoweza kukuwekea? Tuma picha, bei na eneo kwenye WhatsApp na timu itaziweka.'],
      ['Wateja', 'Wateja wanakufikia, kwa WhatsApp au kwa simu?'],
      ['Kumaliza', 'Asante sana kwa muda wako! Kuna kitu tunachoweza kufanya vizuri zaidi?']
    ]
  }
});

const OBJECTIONS = Object.freeze({
  new_agents: [
    ['It is too expensive', 'I completely understand. One tenant or one sale pays it back many times. It is less than UGX 1,700 a day for a month of buyers and renters seeing your places.'],
    ['Can I try it free first?', 'I understand. There is no free trial, but you can stop any month; there is no long contract.'],
    ['Where did you get my number?', 'Good question! From your own public post online. If you would rather not get calls, I will mark that kindly and nobody will call again. Sorry to bother you.'],
    ['I already use another site (Jiji, Facebook…)', 'Keep them. makaug brings listings from everywhere so people search in one place, and your places carry your name.'],
    ["I'm the owner, not an agent", 'No problem: owners list too, UGX 20,000 a month per place, and buyers and renters call you directly.'],
    ['Send it on WhatsApp', "We don't send on WhatsApp from calls; I'll text you the makaug.com link by SMS now."],
    ['Who books the viewings?', 'Clients contact you directly. makaug is not responsible for bookings or payments between you and them.'],
    ['Call me later', 'Of course, no problem at all! What day and time is best for you? (pick Call back)']
  ],
  payments: [
    ['I have no money now', 'I completely understand, no worries. Which day would work for you? I will note it and call you kindly that day.'],
    ['I paid already', 'Thank you so much! Please send me the MoMo reference so we can match it.'],
    ['What do I get for paying?', 'Your places stay live with your name and number, and the enquiries come straight to you.'],
    ['I want to stop', 'I am so sorry to hear that. May I kindly ask why, so we can make it better for you?']
  ],
  retention: [
    ['No clients are calling', 'Let me check your places with you. Good photos and a clear price get more calls. Send me new photos and I will update them.'],
    ['I have no new places', 'No problem. Any place you hear about, send it to me and we will put it up under your name.'],
    ['It is too expensive', 'Tell me what would make it worth it for you. I will pass it on to the team.'],
    ['I will renew later', 'Which day? I will note it so your places do not go down.']
  ],
  agent_checkin: [
    ['No clients are calling', 'Let me note that for the team (pick "Leads not reaching them" and write what they said). Good photos and a clear price get more calls.'],
    ['I have no new places', 'No problem at all. Any place you hear about, send it on WhatsApp and we will put it up under your name.'],
    ['Please remove my listings', 'Of course. Which ones? (pick "Wants listings removed" and tick them; King approves, then the team takes them down.)'],
    ['I want to leave', 'I am sorry to hear that. May I kindly ask why, so the team can look at it? (pick "Wants to leave"; King decides.)']
  ]
});

// After-call texts. Sent by hand from the caller's phone (SMS or WhatsApp), free.
// Every template must carry: the caller's name, makaug.com, one link, the price
// and how to pay, and no promise of free time.
const TEMPLATE_RULES = 'Must have: your name, makaug.com, one link, the price, how to pay (MoMo merchant code 27248497). Never promise free time.';

const TEMPLATES = Object.freeze({
  interested: 'Hi {name}, how are you doing? Hope you\'re well! It is {caller} from makaug.com, thank you so much for your time. Here is how it works: ' + SITE + '/agents . Agents pay UGX 50,000 a month (no free trial) by MoMo merchant code 27248497. Reply here whenever you are ready and I will happily set you up.',
  signed_up: 'Hi {name}, how are you doing? Hope you\'re well! Welcome to makaug.com, we are so happy to have you. It is {caller}. To go live, pay UGX 50,000 by MoMo merchant code 27248497 and send me the reference. Your page: ' + SITE + '/agents',
  call_back: 'Hi {name}, how are you doing? Hope you\'re well! It is {caller} from makaug.com. Lovely to speak with you. As agreed I will call you back on {callback}. makaug.com: ' + SITE + ' . Agents UGX 50,000 a month, MoMo merchant code 27248497.',
  promised: 'Hi {name}, how are you doing? Hope you\'re well! It is {caller} from makaug.com. Thank you so much. As agreed, please pay UGX 50,000 by MoMo merchant code 27248497 by {callback} and send me the reference. ' + SITE,
  paid: 'Hi {name}, how are you doing? Hope you\'re well! Thank you so much! It is {caller} from makaug.com. Please send the MoMo reference for your UGX 50,000 payment to merchant code 27248497 so we can confirm it. ' + SITE,
  renewed: 'Hi {name}, how are you doing? Hope you\'re well! Thank you so much for renewing with makaug.com. It is {caller}. Send me the MoMo reference (merchant code 27248497, UGX 50,000). New places? Send photos here. ' + SITE,
  will_list: 'Hi {name}, how are you doing? Hope you\'re well! It is {caller} from makaug.com. Send me the photos, price and area of your new places here and I will happily help you put them up. Renewal: UGX 50,000, MoMo merchant code 27248497. ' + SITE,
  no_answer: 'Hi {name}, how are you doing? Hope you\'re well! It is {caller} from makaug.com. Sorry I missed you! I tried to call you about getting buyers and renters for your places. Agents UGX 50,000 a month, MoMo merchant code 27248497. ' + SITE
});

const SALES_KIT = Object.freeze([
  { key: 'join_agent', title: 'Join as an agent (film)', kind: 'film', lang: 'English', path: '/assets/marketing/makaug-join-as-agent-v4.mp4' },
  { key: 'agent_intro_en', title: 'Agent intro (film)', kind: 'film', lang: 'English', path: '/assets/marketing/makaug-agent-intro-v5.mp4' },
  { key: 'agent_intro_lg', title: 'Agent intro (film)', kind: 'film', lang: 'Luganda', path: '/assets/marketing/makaug-agent-intro-v5-lg.mp4' },
  { key: 'agent_intro_sw', title: 'Agent intro (film)', kind: 'film', lang: 'Swahili', path: '/assets/marketing/makaug-agent-intro-v5-sw.mp4' },
  { key: 'how_to_post_en', title: 'How to post a listing (film)', kind: 'film', lang: 'English', path: '/assets/marketing/makaug-agent-how-to-post-v3.mp4' },
  { key: 'how_to_post_lg', title: 'How to post a listing (film)', kind: 'film', lang: 'Luganda', path: '/assets/marketing/makaug-agent-how-to-post-v3-lg.mp4' },
  { key: 'owner_how_to_list', title: 'Owners: how to list (film)', kind: 'film', lang: 'English', path: '/assets/marketing/makaug-owner-how-to-list-v5.mp4' },
  { key: 'welcome_card', title: 'Agent welcome card', kind: 'image', lang: 'English', path: '/assets/marketing/makaug-agent-welcome-card.png' },
  { key: 'prices', title: 'Prices and how to pay', kind: 'text', lang: 'English', text: 'makaug.com prices: agents UGX 50,000 a month, owners UGX 20,000. No free trial. Pay by MoMo merchant code 27248497 and send the reference. ' + SITE }
]);

// Our WhatsApp line (the number on the site header). WhatsApp limits us from
// messaging first, so people write to us here first: agents send their
// properties (17 Dec 2026), everyone else says "Hello".
const WHATSAPP_NUMBER = '+256780863394';
const WHATSAPP_DISPLAY = '0780 863 394';

// "Ask to send properties" tab (was "Ask to say Hi", Arthur 1 Dec 2026; properties since 17 Dec
// 2026): people who said yes but whose properties have not reached our WhatsApp yet. The tab name
// and the ask in all 9 site languages (non-English: a friendly draft for a native speaker to
// check). ny = Runyankole, rn = Rukiga, sm = Lusoga, as on the site. The key stays say_hi.
// "Call back" (5 Dec 2026): every word of the Call back panel and the incoming-call list, in the 9 site languages.
// English is the fallback for any missing word. Non-English wording is a draft for native speakers to check.
const CALLBACK_TEXT = Object.freeze({
  en: Object.freeze({"title": "Call back", "close": "Close", "hint": "Type a name, or the last 3 digits of a number. Anyone we have a record of shows here, even if they were called today.", "ph": "Name or last 3 digits", "f_all": "Everyone", "f_wa": "Messaged us on WhatsApp", "f_called": "I called before", "f_agents": "Agents", "btn": "Call back", "saidhi": "Said Hi {when}", "last_call": "Last call: {when} · {by} · {outcome}", "you": "you", "never": "Never called", "same": "One tap puts them on your call screen with the full number and the normal Call now button. The call is logged on their record.", "incoming": "Incoming calls", "inc_note": "Calls you answered and logged show here with the time. Tap Call back to ring them.", "inc_none": "No incoming calls logged yet. When you answer one, tap 📲 Incoming call.", "on_call": "On a call now", "wa_head": "Messaged us on WhatsApp", "wa_new": "New message {when}", "none": "Nothing found. Try the last 3 digits or another spelling.", "type_more": "Type 2+ letters, or 3+ digits.", "searching": "Searching…", "recent_head": "Recent numbers", "dnc": "Do not contact", "busy": "On a colleague’s screen", "badge": "WhatsApp messages still waiting for a call", "o_interested": "interested", "o_promised": "promised", "o_signed_up": "signed up", "o_no_answer": "no answer", "o_rejected": "rejected", "o_call_back": "call back", "o_said_hi": "said Hi", "err_dnc": "This person asked not to be called.", "err_busy": "Someone else has this number on screen right now.", "err_wrapup": "Finish the wrap-up for this call first.", "err_practice": "Practice account: call back is not available.", "err_not_found": "That person was not found. Search again.", "err_generic": "Something went wrong. Try again.", "on_screen": "On your call screen now"}),
  lg: Object.freeze({"title": "Kuba okuddamu", "close": "Ggalawo", "hint": "Wandiika erinnya, oba ennamba essatu ez’enkomerero. Buli gwe tulina ku lukalala alabika wano, ne bwaba yakubibwa leero.", "ph": "Erinnya oba ennamba 3 ez’enkomerero", "f_all": "Bonna", "f_wa": "Batuwandiikidde ku WhatsApp", "f_called": "Nabakubira edda", "f_agents": "Abagenti", "btn": "Kuba okuddamu", "saidhi": "Yagambye Hi {when}", "last_call": "Okuyita okwasembayo: {when} · {by} · {outcome}", "you": "ggwe", "never": "Tebannakubibwa", "same": "Okukuba omulundi gumu kimutwala ku ssirini yo n’ennamba yonna n’akaano akatera “Call now”. Okuyita kwewandiisa ku mukutu gwe.", "incoming": "Okuyita okuyingira", "inc_note": "Okuyita kw’ofunye n’owandiika kulabika wano n’essaawa. Nyiga Kuba okuddamu okumukubira.", "inc_none": "Tewali kuyita kuyingira kuwandiikiddwa. Bw’ofuna ogumu, nyiga 📲 Incoming call.", "on_call": "Ali ku ssimu kati", "wa_head": "Batuwandiikidde ku WhatsApp", "wa_new": "Obubaka obupya {when}", "none": "Tewali kiriwo. Gezaako ennamba 3 ez’enkomerero oba enkozesa endala.", "type_more": "Wandiika ennukuta 2+ oba ennamba 3+.", "searching": "Banoonya…", "recent_head": "Ennamba ez’oluvannyuma", "dnc": "Tomukubira", "busy": "Ali ku ssirini ya munne", "badge": "Obubaka bwa WhatsApp obukyalinze okukubibwa", "o_interested": "alina ekyo ky’ayagala", "o_promised": "yasuubizza", "o_signed_up": "yewandiisa", "o_no_answer": "teyaddamu", "o_rejected": "yagaanyi", "o_call_back": "ddamu okukuba", "o_said_hi": "yagambye Hi", "err_dnc": "Omuntu ono yasaba aleme kukubirwa.", "err_busy": "Omulala alina ennamba eno ku ssirini kati.", "err_wrapup": "Malirizaawo okuwandiika ku kuyita kuno okusooka.", "err_practice": "Akawunti y’okugezesa: okuddamu okukuba tekuliiwo.", "err_not_found": "Omuntu ono tazuuliddwa. Ddamu onoonye.", "err_generic": "Waliwo ekiremye. Ddamu ogezeeko.", "on_screen": "Ali ku ssirini yo kati"}),
  sw: Object.freeze({"title": "Piga simu tena", "close": "Funga", "hint": "Andika jina, au tarakimu 3 za mwisho za namba. Mtu yeyote tuliye na rekodi yake anaonekana hapa, hata kama alipigiwa leo.", "ph": "Jina au tarakimu 3 za mwisho", "f_all": "Wote", "f_wa": "Walituandikia WhatsApp", "f_called": "Niliwapigia awali", "f_agents": "Mawakala", "btn": "Piga tena", "saidhi": "Alisema Hi {when}", "last_call": "Simu ya mwisho: {when} · {by} · {outcome}", "you": "wewe", "never": "Hajapigiwa", "same": "Mguso mmoja unamweka kwenye skrini yako ya simu ukiwa na namba kamili na kitufe cha kawaida cha Piga sasa. Simu inarekodiwa kwenye taarifa yake.", "incoming": "Simu zinazoingia", "inc_note": "Simu ulizopokea na kuziandika zinaonekana hapa na saa. Gusa Piga tena kumpigia.", "inc_none": "Hakuna simu inayoingia iliyorekodiwa bado. Ukipokea moja, gusa 📲 Incoming call.", "on_call": "Yuko kwenye simu sasa", "wa_head": "Walituandikia WhatsApp", "wa_new": "Ujumbe mpya {when}", "none": "Hakuna kilichopatikana. Jaribu tarakimu 3 za mwisho au tahajia nyingine.", "type_more": "Andika herufi 2+ au tarakimu 3+.", "searching": "Inatafuta…", "recent_head": "Namba za hivi karibuni", "dnc": "Usiwasiliane naye", "busy": "Yuko kwenye skrini ya mwenzako", "badge": "Ujumbe wa WhatsApp bado unasubiri simu", "o_interested": "anavutiwa", "o_promised": "aliahidi", "o_signed_up": "alijisajili", "o_no_answer": "hakupokea", "o_rejected": "alikataa", "o_call_back": "piga tena", "o_said_hi": "alisema Hi", "err_dnc": "Mtu huyu aliomba asipigiwe simu.", "err_busy": "Mtu mwingine ana namba hii kwenye skrini sasa.", "err_wrapup": "Maliza muhtasari wa simu hii kwanza.", "err_practice": "Akaunti ya mazoezi: kupiga tena haipatikani.", "err_not_found": "Mtu huyu hakupatikana. Tafuta tena.", "err_generic": "Kuna hitilafu. Jaribu tena.", "on_screen": "Yuko kwenye skrini yako sasa"}),
  ac: Object.freeze({"title": "Cok i dok", "close": "Gik", "hint": "Coo nying, onyo namba adek me agikki. Dano ducu ma wan ki rekod megi wanyutte kany, ento kadi ki dwok ni gicok i ngei i dwe-ni.", "ph": "Nying onyo namba adek me agikki", "f_all": "Ducu", "f_wa": "Gilwongo WhatsApp", "f_called": "An atiyo ki gi", "f_agents": "Ajenti", "btn": "Cok i dok", "saidhi": "Owacci Hi {when}", "last_call": "Dwoko ma okure: {when} · {by} · {outcome}", "you": "in", "never": "Pe giwoco", "same": "Dii acel kelo en i skiriin mamegi ki namba ducu ki batam me Call now. Dwoko-ni gicoyo i kwena.", "incoming": "Dwoko ma bino", "inc_note": "Dwoko ma in i yero gicoyo kany ki cawa. Dii Cok i dok me woco.", "inc_none": "Pe dwoko ma bino ma gicoyo. Ka in i yero, dii 📲 Incoming call.", "on_call": "En i cim kombedi", "wa_head": "Gilwongo WhatsApp", "wa_new": "Kwena manyen {when}", "none": "Pe ki nongo gin mo. Tem namba adek me agikki.", "type_more": "Coo cik 2+ onyo namba 3+.", "searching": "Ki yenyo…", "recent_head": "Namba ma cok", "dnc": "Pe i wor kwede", "busy": "En i skiriin pa osiki", "badge": "Kwena me WhatsApp pud gicegi me dwoko", "o_interested": "kare ki", "o_promised": "okok", "o_signed_up": "ocoyo nying", "o_no_answer": "pe odok", "o_rejected": "okok", "o_call_back": "cok i dok", "o_said_hi": "owacci Hi", "err_dnc": "Dano man openyo ni pe wawoo kwede.", "err_busy": "Dano mukene tye ki namba man i skiriin kombedi.", "err_wrapup": "Ngol dwoko-ni nyo me dwoko mukwongo.", "err_practice": "Akaunt me tyeko: cok i dok pe tye.", "err_not_found": "Dano man pe ki nongo. Yeny odoco.", "err_generic": "Gin mo otime marac. Tem odoco.", "on_screen": "En i skiriin mamegi kombedi"}),
  ny: Object.freeze({"title": "Kugarukamu kuhamba", "close": "Kuzibira", "hint": "Andika eriina, nari enamba 3 ez’okuhererekyera. Buri ou turikuhamu rekodi aragarurwa hanu, nobu yaba ahambirwe ahonyini.", "ph": "Eriina nari enamba 3 ez’okuhererekyera", "f_all": "Boona", "f_wa": "Batwandikire aha WhatsApp", "f_called": "Nabahamba kare", "f_agents": "Abagenti", "btn": "Kugarukamu kuhamba", "saidhi": "Agambire Hi {when}", "last_call": "Okuhamba okw’enyima: {when} · {by} · {outcome}", "you": "iwe", "never": "Tabahambirwe", "same": "Kukubita rimwe kumuta aha sikirini yaawe n’enamba yoona n’akabuto ka Call now. Okuhamba kwandikwa aha rekodi ye.", "incoming": "Okuhamba okurikwiija", "inc_note": "Okuhamba orikwakiire n’okwandika kurikuboneka hanu n’ebiro. Kubita Kugarukamu kuhamba kumuhamba.", "inc_none": "Tihariho kuhamba kurikwiija kwandikirwe. Orikukwakira, kubita 📲 Incoming call.", "on_call": "Ari aha ssimu hati", "wa_head": "Batwandikire aha WhatsApp", "wa_new": "Obutumwa bwa nyowe {when}", "none": "Tihariho ekirabirwe. Gyezaho enamba 3 ez’okuhererekyera.", "type_more": "Andika ebigambo 2+ nari enamba 3+.", "searching": "Nibashwijuma…", "recent_head": "Enamba z’ahabw’enyima", "dnc": "Otamuhamba", "busy": "Ari aha sikirini y’owundi", "badge": "Obutumwa bwa WhatsApp bukiri kurindiriza okuhamba", "o_interested": "arikwenda", "o_promised": "yasuubiza", "o_signed_up": "yehandiisa", "o_no_answer": "tayakiire", "o_rejected": "yaanga", "o_call_back": "garukamu kuhamba", "o_said_hi": "agambire Hi", "err_dnc": "Omuntu ogu yasabire atahambwa.", "err_busy": "Owundi aine enamba egi aha sikirini hati.", "err_wrapup": "Maliriza okuhandiika aha kuhamba oku kubanza.", "err_practice": "Akaunti y’okugyeza: okugarukamu kuhamba tikuriho.", "err_not_found": "Omuntu ogu tarabirwe. Ongyere oshwijume.", "err_generic": "Hariho ekigyendeire kubi. Ongyere ogyeze.", "on_screen": "Ari aha sikirini yaawe hati"}),
  rn: Object.freeze({"title": "Kugarukamu kuhamba", "close": "Kuzibira", "hint": "Andika eriina, nari enamba 3 ez’okuhererekyera. Buri ou turikuhamu rekodi aragarurwa hanu, nobu yaba ahambirwe ahonyini.", "ph": "Eriina nari enamba 3 ez’okuhererekyera", "f_all": "Boona", "f_wa": "Batwandikire aha WhatsApp", "f_called": "Nabahamba kare", "f_agents": "Abagenti", "btn": "Kugarukamu kuhamba", "saidhi": "Agambire Hi {when}", "last_call": "Okuhamba okw’enyima: {when} · {by} · {outcome}", "you": "iwe", "never": "Tabahambirwe", "same": "Kukubita rimwe kumuta aha sikirini yaawe n’enamba yoona n’akabuto ka Call now. Okuhamba kwandikwa aha rekodi ye.", "incoming": "Okuhamba okurikwiija", "inc_note": "Okuhamba orikwakiire n’okwandika kurikuboneka hanu n’ebiro. Kubita Kugarukamu kuhamba kumuhamba.", "inc_none": "Tihariho kuhamba kurikwiija kwandikirwe. Orikukwakira, kubita 📲 Incoming call.", "on_call": "Ari aha ssimu hati", "wa_head": "Batwandikire aha WhatsApp", "wa_new": "Obutumwa bwa nyowe {when}", "none": "Tihariho ekirabirwe. Gyezaho enamba 3 ez’okuhererekyera.", "type_more": "Andika ebigambo 2+ nari enamba 3+.", "searching": "Nibashwijuma…", "recent_head": "Enamba z’ahabw’enyima", "dnc": "Otamuhamba", "busy": "Ari aha sikirini y’owundi", "badge": "Obutumwa bwa WhatsApp bukiri kurindiriza okuhamba", "o_interested": "arikwenda", "o_promised": "yasuubiza", "o_signed_up": "yehandiisa", "o_no_answer": "tayakiire", "o_rejected": "yaanga", "o_call_back": "garukamu kuhamba", "o_said_hi": "agambire Hi", "err_dnc": "Omuntu ogu yasabire atahambwa.", "err_busy": "Owundi aine enamba egi aha sikirini hati.", "err_wrapup": "Maliriza okuhandiika aha kuhamba oku kubanza.", "err_practice": "Akaunti y’okugyeza: okugarukamu kuhamba tikuriho.", "err_not_found": "Omuntu ogu tarabirwe. Ongyere oshwijume.", "err_generic": "Hariho ekigyendeire kubi. Ongyere ogyeze.", "on_screen": "Ari aha sikirini yaawe hati"}),
  sm: Object.freeze({"title": "Okukuba nate", "close": "Ggalawo", "hint": "Wandiika erinnya, oba ennamba 3 ez’enkomerero. Buli gwetulina ku lukalala alabika wano, ne bw’aba yakubiddwa leero.", "ph": "Erinnya oba ennamba 3 ez’enkomerero", "f_all": "Bonna", "f_wa": "Batuwandiikidde ku WhatsApp", "f_called": "Nabakubira dda", "f_agents": "Abagenti", "btn": "Okukuba nate", "saidhi": "Agambye Hi {when}", "last_call": "Okukuba okwasembayo: {when} · {by} · {outcome}", "you": "ggwe", "never": "Tebannakubibwa", "same": "Okunyiga omulundi gumu kumuteeka ku ssirini yo n’ennamba yonna n’akabuto “Call now”. Okukuba kwewandiika ku rekodi ye.", "incoming": "Okukuba okuyingira", "inc_note": "Okukuba kwewasaba n’owandiika kulabika wano n’essaawa. Nyiga Okukuba nate okumukuba.", "inc_none": "Tewali kukuba kuyingira kuwandiikiddwa. Bw’ofuna ogumu, nyiga 📲 Incoming call.", "on_call": "Ali ku ssimu kati", "wa_head": "Batuwandiikidde ku WhatsApp", "wa_new": "Obubaka obupya {when}", "none": "Tewali kizuuliddwa. Gezaako ennamba 3 ez’enkomerero.", "type_more": "Wandiika ennukuta 2+ oba ennamba 3+.", "searching": "Banoonya…", "recent_head": "Ennamba ez’oluvannyuma", "dnc": "Tomukuba", "busy": "Ali ku ssirini ya munne", "badge": "Obubaka bwa WhatsApp obukyalinze okukubibwa", "o_interested": "ayagala", "o_promised": "yasuubiza", "o_signed_up": "yewandiisa", "o_no_answer": "teyaddamu", "o_rejected": "yagaana", "o_call_back": "kuba nate", "o_said_hi": "agambye Hi", "err_dnc": "Omuntu ono yasaba aleme kukubibwa.", "err_busy": "Omulala alina ennamba eno ku ssirini kati.", "err_wrapup": "Malirizaawo okuwandiika ku kukuba kuno okusooka.", "err_practice": "Akawunti y’okugezesa: okukuba nate tekuliiwo.", "err_not_found": "Omuntu ono tazuuliddwa. Ddamu onoonye.", "err_generic": "Waliwo ekirema. Ddamu ogezeeko.", "on_screen": "Ali ku ssirini yo kati"}),
  am: Object.freeze({"title": "መልሰው ይደውሉ", "close": "ዝጋ", "hint": "ስም ወይም የስልክ ቁጥር የመጨረሻ 3  አሃዞችን ይጻፉ። መዝገብ ያለን ማንኛውም ሰው እዚህ ይታያል፣ ዛሬ ተደውሎለት ቢሆንም።", "ph": "ስም ወይም የመጨረሻ 3 አሃዞች", "f_all": "ሁሉም", "f_wa": "በWhatsApp ጽፈውልናል", "f_called": "ከዚህ በፊት ደውያለሁ", "f_agents": "ወኪሎች", "btn": "መልሰው ይደውሉ", "saidhi": "«Hi» ብለዋል {when}", "last_call": "የመጨረሻ ጥሪ፦ {when} · {by} · {outcome}", "you": "እርስዎ", "never": "ተደውሎ አያውቅም", "same": "አንድ ንክኪ ሙሉ ቁጥሩን እና የተለመደውን «አሁን ደውል» ቁልፍ ይዞ በጥሪ ማያዎ ላይ ያስቀምጠዋል። ጥሪው በመዝገቡ ላይ ይመዘገባል።", "incoming": "ገቢ ጥሪዎች", "inc_note": "የመለሱት እና የመዘገቡት ጥሪዎች እዚህ ከሰዓቱ ጋር ይታያሉ። ለመደወል «መልሰው ይደውሉ» ይንኩ።", "inc_none": "ገና ምንም ገቢ ጥሪ አልተመዘገበም። አንዱን ሲመልሱ 📲 Incoming call ይንኩ።", "on_call": "አሁን በጥሪ ላይ ነው", "wa_head": "በWhatsApp ጽፈውልናል", "wa_new": "አዲስ መልዕክት {when}", "none": "ምንም አልተገኘም። የመጨረሻ 3 አሃዞችን ወይም ሌላ አጻጻፍ ይሞክሩ።", "type_more": "2+ ፊደላት ወይም 3+ አሃዞች ይጻፉ።", "searching": "በመፈለግ ላይ…", "recent_head": "የቅርብ ጊዜ ቁጥሮች", "dnc": "አትገናኙ", "busy": "በባልደረባ ማያ ላይ ነው", "badge": "አሁንም ጥሪ የሚጠብቁ የWhatsApp መልዕክቶች", "o_interested": "ፍላጎት አለው", "o_promised": "ቃል ገብቷል", "o_signed_up": "ተመዝግቧል", "o_no_answer": "አልመለሰም", "o_rejected": "አልፈለገም", "o_call_back": "መልሰው ይደውሉ", "o_said_hi": "«Hi» ብሏል", "err_dnc": "ይህ ሰው እንዳይደወልለት ጠይቋል።", "err_busy": "ሌላ ሰው ይህን ቁጥር አሁን በማያው ላይ አለው።", "err_wrapup": "መጀመሪያ የዚህን ጥሪ ማጠቃለያ ይጨርሱ።", "err_practice": "የልምምድ መለያ፦ መልሶ መደወል አይገኝም።", "err_not_found": "ይህ ሰው አልተገኘም። እንደገና ይፈልጉ።", "err_generic": "የሆነ ችግር ተፈጥሯል። እንደገና ይሞክሩ።", "on_screen": "አሁን በጥሪ ማያዎ ላይ ነው"}),
  ar: Object.freeze({"title": "اتصل مجددًا", "close": "إغلاق", "hint": "اكتب اسمًا أو آخر 3 أرقام من الرقم. يظهر هنا أي شخص لدينا سجل عنه، حتى لو تم الاتصال به اليوم.", "ph": "الاسم أو آخر 3 أرقام", "f_all": "الجميع", "f_wa": "راسلونا على واتساب", "f_called": "اتصلت بهم سابقًا", "f_agents": "الوكلاء", "btn": "اتصل مجددًا", "saidhi": "قال Hi {when}", "last_call": "آخر مكالمة: {when} · {by} · {outcome}", "you": "أنت", "never": "لم يُتصل به أبدًا", "same": "لمسة واحدة تضعه على شاشة مكالماتك مع الرقم الكامل وزر «اتصل الآن» المعتاد. تُسجَّل المكالمة في سجله.", "incoming": "المكالمات الواردة", "inc_note": "المكالمات التي أجبتَ عنها وسجّلتها تظهر هنا مع الوقت. اضغط «اتصل مجددًا» للاتصال بهم.", "inc_none": "لا توجد مكالمات واردة مسجلة بعد. عندما تجيب على واحدة، اضغط 📲 Incoming call.", "on_call": "في مكالمة الآن", "wa_head": "راسلونا على واتساب", "wa_new": "رسالة جديدة {when}", "none": "لم يتم العثور على شيء. جرّب آخر 3 أرقام أو تهجئة أخرى.", "type_more": "اكتب حرفين أو أكثر، أو 3 أرقام أو أكثر.", "searching": "جارٍ البحث…", "recent_head": "أرقام حديثة", "dnc": "لا تتصل به", "busy": "على شاشة زميل", "badge": "رسائل واتساب لا تزال تنتظر مكالمة", "o_interested": "مهتم", "o_promised": "وعد", "o_signed_up": "سجّل", "o_no_answer": "لم يرد", "o_rejected": "رفض", "o_call_back": "اتصل لاحقًا", "o_said_hi": "قال Hi", "err_dnc": "طلب هذا الشخص عدم الاتصال به.", "err_busy": "شخص آخر لديه هذا الرقم على شاشته الآن.", "err_wrapup": "أنهِ ملخص هذه المكالمة أولًا.", "err_practice": "حساب تجريبي: الاتصال مجددًا غير متاح.", "err_not_found": "لم يتم العثور على هذا الشخص. ابحث مرة أخرى.", "err_generic": "حدث خطأ. حاول مرة أخرى.", "on_screen": "على شاشة مكالماتك الآن"}),
});

const SAY_HI = Object.freeze({
  label: Object.freeze({
    en: 'Ask to send properties',
    lg: 'Basabe baweereze ebifo byabwe',
    sw: 'Waombe watume mali zao',
    ac: 'Kwa gi gucwal ot ki ngom gi',
    ny: 'Bashabe bohereze amaju gaabo',
    rn: 'Bashabe bohereze amaju gaabo',
    sm: 'Basabe batuweereze ebifo byabwe',
    am: 'ንብረቶቻቸውን እንዲልኩ ይጠይቁ',
    ar: 'اطلب منهم إرسال عقاراتهم'
  }),
  hint: Object.freeze({
    en: 'Said yes, no properties on WhatsApp yet',
    lg: 'Bakkirizza, tebannaba kuweereza bifo ku WhatsApp',
    sw: 'Wamekubali, bado hawajatuma mali kwenye WhatsApp',
    ac: 'Gucwako, pe gucwalo ot ki ngom i WhatsApp',
    ny: 'Bakaikiriza, tibakohereize amaju aha WhatsApp',
    rn: 'Bakaikiriza, tibakohereize amaju aha WhatsApp',
    sm: 'Bakkiriza, tebannaweereza bifo ku WhatsApp',
    am: 'እሺ ብለዋል፣ በWhatsApp ገና ንብረት አልላኩም',
    ar: 'وافقوا، ولم يرسلوا عقارات على واتساب بعد'
  }),
  ask: Object.freeze({
    en: 'Hi {name}, how are you doing? Hope you\'re well! Please send your properties on WhatsApp to makaug on ' + WHATSAPP_DISPLAY + ': photos and videos of each, with a description (the area and the price), and we will put them up for you. Thank you so much!',
    lg: 'Oli otya {name}? Nsuubira oli bulungi! Tukusaba otuweereze ebifo byo ku WhatsApp eri makaug ku ' + WHATSAPP_DISPLAY + ': ebifaananyi ne vidiyo bya buli kifo, n\'okunnyonnyola (ekitundu ne bbeeyi), tubiteeke ku mukutu. Webale nnyo!',
    sw: 'Habari {name}, hujambo? Natumaini uko salama! Tafadhali tuma mali zako kwenye WhatsApp kwa makaug kupitia ' + WHATSAPP_DISPLAY + ': picha na video za kila moja, pamoja na maelezo (eneo na bei), nasi tutaziweka. Asante sana!',
    ac: 'Itye nining {name}? Wageno ni itye maber! Tim ber i cwal ot ki ngom ni i WhatsApp bot makaug i ' + WHATSAPP_DISPLAY + ': cal ki video, ki lok i kome (kabedo ki wel), ci wan wa keto gi. Apwoyo matek!',
    ny: 'Agandi {name}, ori ota? Nitwesiga ngu ori gye! Twakushaba otwohereze amaju gaawe aha WhatsApp ya makaug aha ' + WHATSAPP_DISPLAY + ': ebishushani na vidiyo, ahu garikuba n\'omuhendo. Webare munonga!',
    rn: 'Agandi {name}, ori ota? Nitwesiga ngu ori gye! Twakushaba otwohereze amaju gaawe aha WhatsApp ya makaug aha ' + WHATSAPP_DISPLAY + ': ebishushani na vidiyo, ahu garikuba n\'omuhendo. Webare munonga!',
    sm: 'Oli otya {name}? Nsuubira oli bulungi! Tukusaba otuweereze ebifo byo ku WhatsApp ya makaug ku ' + WHATSAPP_DISPLAY + ': ebifaananyi ne vidiyo, ekitundu ne bbeeyi. Webale inho!',
    am: 'ሰላም {name}፣ እንደምን ነዎት? ደህና እንደሆኑ ተስፋ እናደርጋለን! እባክዎ ንብረቶችዎን በWhatsApp ወደ makaug ' + WHATSAPP_DISPLAY + ' ይላኩ፦ የእያንዳንዱን ፎቶና ቪዲዮ ከመግለጫ ጋር (ቦታውንና ዋጋውን)። በጣም እናመሰግናለን!',
    ar: 'مرحباً {name}، كيف حالك؟ نتمنى أن تكون بخير! من فضلك أرسل عقاراتك على واتساب إلى makaug على ' + WHATSAPP_DISPLAY + ': صور وفيديوهات لكل عقار، مع وصف (المنطقة والسعر)، وسنضعها لك. شكراً جزيلاً!'
  })
});


// Ready texts for the Texts tab. Sent by SMS from the company phone (an sms: link opens the
// texting app through Phone Link with the number and text filled in). Inbound-first: agents and
// owners send their properties to our WhatsApp (17 Dec 2026), everyone else says "Hi"; we never
// send WhatsApp messages or films from calls.
// First-contact texts (Arthur, 22 Nov 2026): warm, short (1–2 SMS), makaug.com in lowercase,
// English and Luganda. Sent by the caller right after the call. {link} and {area} are filled in
// for the seeker text by the seeker form; {callback} is the agreed call-back time.
const FIRST_TEXTS = Object.freeze([
  { key: 'first_agent', label: 'First text: interested agent', kind: 'agent',
    text: "Hi {name}, how are you doing? Hope you're well! It's {caller} from makaug.com, thanks so much for your time! Please send your properties on WhatsApp to " + WHATSAPP_DISPLAY + ": photos and videos, with a description (area, price). We'll set up your agent account when the first one arrives. makaug.com/agents",
    text_lg: "Gyebale {name}, oli otya? Nsuubira oli bulungi! Nze {caller} ow'e makaug.com. Webale nnyo okumpa obudde! Tuweereze ebifo byo ku WhatsApp " + WHATSAPP_DISPLAY + ": ebifaananyi ne vidiyo, n\'okunnyonnyola (ekitundu, bbeeyi). Ekisooka bwe kinaatuuka tukuggulira akawunti ya agent. makaug.com/agents" },
  { key: 'first_owner', label: 'First text: owner', kind: 'owner',
    text: "Hi {name}, how are you doing? Hope you're well! It's {caller} from makaug.com, thanks so much for your time! Please send your place on WhatsApp to " + WHATSAPP_DISPLAY + ": photos and videos, with a description (area, price), and we'll happily help you put it on makaug.com.",
    text_lg: "Gyebale {name}, oli otya? Nsuubira oli bulungi! Nze {caller} ow'e makaug.com. Webale nnyo okumpa obudde! Tuweereze ekifo kyo ku WhatsApp " + WHATSAPP_DISPLAY + ": ebifaananyi ne vidiyo, n\'okunnyonnyola (ekitundu, bbeeyi), tukuyambe okukiteeka ku makaug.com." },
  { key: 'first_seeker', label: 'First text: looking for a place', kind: 'seeker',
    text: "Hi {name}, how are you doing? Hope you're well! It's {caller} from makaug.com, thanks so much for your time! Here are places in {area} for you: {link} . Reply Hi to this number and we'll help you find one.",
    text_lg: "Gyebale {name}, oli otya? Nsuubira oli bulungi! Nze {caller} ow'e makaug.com. Webale nnyo! Laba ebifo mu {area} ebiyinza okukugasa: {link} . Weereza Hi ku nnamba eno tukuyambe okufuna ekifo." },
  { key: 'first_no_answer', label: 'First text: no answer', kind: 'no_answer',
    text: "Hi {name}, how are you doing? Hope you're well! It's {caller} from makaug.com. I tried to call you just now, sorry I missed you! Reply Hi to this number and I'll call you back at a good time. makaug.com",
    text_lg: "Gyebale {name}, oli otya? Nsuubira oli bulungi! Nze {caller} ow'e makaug.com. Ngezezzaako okukukubira kati naye sikufunye, nsonyiwa! Weereza Hi ku nnamba eno nkukubire mu kiseera ekikusaanidde. makaug.com" },
  { key: 'first_call_back', label: 'First text: call back', kind: 'call_back',
    text: "Hi {name}, how are you doing? Hope you're well! It's {caller} from makaug.com. Thanks so much for picking up! As agreed, I'll call you back {callback}. Reply Hi to this number if another time suits you better. makaug.com",
    text_lg: "Gyebale {name}, oli otya? Nsuubira oli bulungi! Nze {caller} ow'e makaug.com. Webale nnyo okukwata essimu! Nga bwe tukkiriziganyizza, nja kukukubira {callback}. Weereza Hi ku nnamba eno singa ekiseera ekirala kye kikusaanira. makaug.com" }
]);
// Which first-contact text the after-call box offers, by outcome.
const FIRST_TEXT_FOR = Object.freeze({ interested: 'first_agent', signed_up: 'first_agent', no_answer: 'first_no_answer', call_back: 'first_call_back', seeker_texted: 'first_seeker' });

const SMS_TEXTS = Object.freeze([
  ...FIRST_TEXTS,
  { key: 'say_hi', label: 'Send properties on WhatsApp', text: 'Hi {name}, how are you doing? Hope you\'re well! It is {caller} from makaug.com. Please send your properties on WhatsApp to ' + WHATSAPP_DISPLAY + ': photos and videos of each, with a description (the area and the price), and our friendly team will put them up for you. Thank you!' },
  { key: 'site_link', label: 'The makaug.com link', text: 'Hi {name}, how are you doing? Hope you\'re well! It is {caller} from makaug.com, where buyers and renters all over Uganda find places. See it here: ' + SITE + ' . Agents UGX 50,000 a month, owners UGX 20,000, by MoMo merchant code ' + MOMO_CODE + '. Questions? Say "Hi" on WhatsApp to ' + WHATSAPP_DISPLAY + '.' },
  { key: 'seeker_search', label: 'Seeker search link', text: 'Hi {name}, how are you doing? Hope you\'re well! It is {caller} from makaug.com. Find places to rent here: ' + SITE + '/to-rent and to buy here: ' + SITE + '/for-sale . Say "Hi" on WhatsApp to ' + WHATSAPP_DISPLAY + ' and we will happily help you find one.' }
]);
const SMS_TEXT_KEYS = new Set(SMS_TEXTS.map((t) => t.key));

// Before a caller can mark a close, every one of these must be ticked.
// Mandatory in every mode: the caller asks them to write to makaug on WhatsApp
// (WhatsApp only lets us message people who wrote to us first). Agents we are
// signing up send their properties (Arthur, 17 Dec 2026: "rather than tell them
// to say hi... tell them send properties to this WhatsApp number"); the first
// one approves a profile opened on an Interested call. Leads, payments and
// existing agents still say "Hello".
const HELLO_EN = 'One small favour, please: to be registered as a client and have your number known to us, please send "Hello" on WhatsApp to makaug on ' + WHATSAPP_DISPLAY + '. Could you kindly do it now while we talk? Thank you so much!';
const HELLO_LG = 'Ekintu ekikulu: okuwandiisibwa nga kasitoma n\'ennamba yo okumanyika gye tuli, wandiika "Hello" ku WhatsApp eri makaug ku ' + WHATSAPP_DISPLAY + '. Osobola okukikola kati nga twogera?';
const HELLO_CHECK = 'Asked them to WhatsApp "Hello" to makaug on ' + WHATSAPP_DISPLAY + ' (registers them as a client)';
const PROPS_EN = 'One small favour, please: send your properties to makaug on WhatsApp, on ' + WHATSAPP_DISPLAY + ': photos and videos of each, with a description: what it is, the area and the price. As soon as the first one arrives we set up your agent account, and our team checks each property before it goes live. Could you send the first one today? Thank you so much!';
const PROPS_LG = 'Ekintu kimu: tuweereze ebifo byo ku WhatsApp eri makaug ku ' + WHATSAPP_DISPLAY + ': ebifaananyi ne vidiyo bya buli kifo, n\'okunnyonnyola: kiki, kiri wa ne bbeeyi. Ekisooka bwe kinaatuuka tukuggulira akawunti ya agent, era ttiimu yaffe ekebera buli kifo nga tekinnaba kulabika ku mukutu. Osobola okuweereza ekisooka leero? Webale nnyo!';
const PROPS_CHECK = 'Asked them to send their properties on WhatsApp to makaug on ' + WHATSAPP_DISPLAY + ' (photos and videos of each, with a description: what it is, the area and the price)';
// The calls that sign up agents and owners: their must-ask is their properties.
const SEND_PROPERTIES_VARIANTS = new Set(['cold_call', 'found_online', 'existing_contact', 'say_hi']);
for (const [key, v] of Object.entries(VARIANTS)) {
  const props = SEND_PROPERTIES_VARIANTS.has(key);
  for (const [lang, line] of [['en', props ? PROPS_EN : HELLO_EN], ['lg', props ? PROPS_LG : HELLO_LG]]) {
    const steps = v[lang];
    if (!Array.isArray(steps) || steps.some((st) => st[2] === 'hello')) continue;
    const title = props
      ? (lang === 'en' ? 'Send your properties on WhatsApp (must)' : 'Ebifo ku WhatsApp (kyetaagisa)')
      : (lang === 'en' ? 'Say "Hello" on WhatsApp (must)' : 'Hello ku WhatsApp (kyetaagisa)');
    steps.splice(Math.max(0, steps.length - 1), 0, [title, line, 'hello']);
  }
}

const CLOSE_CHECKS = Object.freeze({
  new_agents: [
    'Told the price: UGX 50,000 a month (owners UGX 20,000), no free trial',
    'Gave the MoMo merchant code 27248497',
    PROPS_CHECK,
    'Agreed when they send their first places (photos, price, area)',
    'Told them we confirm their payment and account on WhatsApp'
  ],
  payments: [
    HELLO_CHECK,
    'Confirmed the amount: UGX 50,000',
    'Gave the MoMo merchant code 27248497',
    'Asked them to send the MoMo reference on WhatsApp to ' + WHATSAPP_DISPLAY,
    'Told them their places stay live once it is confirmed'
  ],
  say_hi: [
    PROPS_CHECK,
    'Told them: one property per message, with its photos and videos and a description: what it is, the area and the price'
  ],
  retention: [
    HELLO_CHECK,
    'Confirmed the renewal: UGX 50,000 by MoMo merchant code 27248497',
    'Asked them to send the MoMo reference on WhatsApp to ' + WHATSAPP_DISPLAY,
    'Asked for new places or photos to put up',
    'Told them when their paid time runs to'
  ],
  // Weekly agent check-in has no payment close.
  agent_checkin: []
});

// The coach: the steps on screen for every call. en and lg (lg: Ronald to check).
const COACH = Object.freeze({
  en: {
    next: 'Next call: {name}', dial: 'Dial the number', answered: 'Did they answer?', yes: 'Yes, they answered', no: 'No answer',
    script: 'Follow the script: step {n} of {total}', next_step: 'Next step', hi: 'Did you ask them to send their properties on WhatsApp to makaug on {wa}?',
    hi_why: 'A must on every call: once they write to us on WhatsApp our team can answer them there, and an agent\'s first property sets up their account.', hi_done: 'Asked them to send their properties', hi_no: 'They refused',
    end: 'End call', confirm: 'Confirm what happened', save: 'Save and call next', must: 'You must finish this wrap-up before the next call.',
    close_title: 'Key things to remember to close', offline: 'Offline: saving locally', synced: 'Back online: saved', calls: 'Calls', closes: 'Paid', left: 'Left',
    brk: 'Break', exit: 'Exit', add: '+ Add number', report: 'My report', note: 'Note', what: 'What happened?', skip: 'Skip this number', call_next: 'Call next'
  },
  lg: {
    next: 'Essimu eddako: {name}', dial: 'Kuba ennamba', answered: 'Bakwatidde?', yes: 'Yee, bakwatidde', no: 'Tebakwatidde',
    script: 'Goberera ekiwandiiko: omutendera {n} ku {total}', next_step: 'Omutendera oguddako', hi: 'Obasabye okutuweereza ebifo byabwe ku WhatsApp eri makaug ku {wa}?',
    hi_why: 'Bwe batuwandiikira ku WhatsApp, ttiimu yaffe esobola okubaddamu.', hi_done: 'Mbasabye okuweereza ebifo byabwe', hi_no: 'Bagaanye',
    end: 'Malako essimu', confirm: 'Kakasa ekibaddewo', save: 'Tereka oyite essimu eddako', must: 'Olina okumaliriza kino nga tonnaba kukuba ssimu ndala.',
    close_title: 'By\'olina okujjukira okuggalawo', offline: 'Tewali yintaneeti: tuterekera wano', synced: 'Yintaneeti ezze: biterekeddwa', calls: 'Essimu', closes: 'Abakkirizza', left: 'Basigadde',
    brk: 'Wummula', exit: 'Fuluma', add: '+ Yongerako ennamba', report: 'Lipoota yange', note: 'Ebiwandiiko', what: 'Kiki ekibaddewo?', skip: 'Buuka ennamba eno', call_next: 'Kuba essimu eddako'
  }
});

// Calling-screen words added 7 Dec 2026 (one-tap No answer, dials and
// conversations, the callbacks-due bar, resuming after a reload), in all nine
// site languages. Merged over COACH for the screen; English is the fallback.
// Non-English: to be checked by a speaker.
const CALLING_TEXT = Object.freeze({
  en: { v2_hi_check: "Arrived on WhatsApp?", v2_hi_yes: "Their message has arrived on WhatsApp ✓", v2_hi_no: "Nothing from this number in the last 15 minutes yet. Ask them to check the number.", v2_send_text: "Send text now", v2_text_logged: "Text opened and logged ✓ Press Send in your texting app.", v2_text_warn: "The next step says \"Text them\": the text is not sent yet.", v2_text_skip: "Tap Send text now, or Save again to skip it.", v2_text_none: "No text ready for this number.", v2_pin: "Never ask for their PIN. Payment goes only to MoMo merchant code.", v2_precall: "Before you dial", v2_keep_num: "This number stays on screen. {tab} starts after it.", v2_switch_now: "Switch now", v2_meet_area: "Area to meet", v2_meet_day: "Day that suits them",  no_answer_btn: 'No answer', dials: 'Dials', convos: 'Conversations', cb_due: '{n} callbacks due now', cb_due_one: '1 callback due now', cb_overdue: '{n} from an earlier day', cb_next: 'Next callback {t}', cb_none: 'No callbacks due', resumed: 'Picked up where you left off', mic_title: "Check your microphone (once)", mic_body: "Live notes type what you say after each call. Your browser will ask to use the microphone: tap Allow. Only text is kept, never audio.", mic_allow: "Check my microphone", mic_skip: "Skip, I will type my notes", mic_ok: "The microphone works. You will not be asked again.", mic_denied_msg: "The microphone is blocked, so live notes are off. After each call, tap a note instead.", mic_denied_why: "The microphone is blocked on this laptop, so tap a note after each call.", mic_skipped_why: "You skipped live notes on this laptop, so tap a note after each call.", preset_label: "Tap a note, then add detail:" },
  lg: { v2_hi_check: "Bituuse ku WhatsApp?", v2_hi_yes: "Obubaka bwabwe butuuse ku WhatsApp ✓", v2_hi_no: "Tewali kituuse okuva ku nnamba eno mu ddakiika 15. Basabe bakebere ennamba.", v2_send_text: "Weereza obubaka kati", v2_text_logged: "Obubaka buggule era buwandiikiddwa ✓ Nyiga Send.", v2_text_warn: "Eky'okukola ekiddako kigamba \"Baweereze obubaka\": tebunnaweerezebwa.", v2_text_skip: "Nyiga Weereza obubaka kati, oba Save nate okubuleka.", v2_text_none: "Tewali bubaka bwetegefu.", v2_pin: "Tobasaba PIN yaabwe. Okusasula kugenda ku MoMo merchant code yokka.", v2_precall: "Nga tonnakuba", v2_keep_num: "Ennamba eno esigala ku screen. {tab} etandika oluvannyuma.", v2_switch_now: "Kyusa kati", v2_meet_area: "Ekifo eky'okusisinkana", v2_meet_day: "Olunaku olubasaanira",  no_answer_btn: 'Tebakwatidde', dials: 'Essimu ezikubiddwa', convos: 'Emboozi', cb_due: "Abantu {n} b'olina okuddamu okukubira kati", cb_due_one: "Omuntu 1 gw'olina okuddamu okukubira kati", cb_overdue: '{n} ku lunaku olwayita', cb_next: 'Okuddamu okukuba okuddako {t}', cb_none: "Tewali w'okuddamu kukubira kati", resumed: "Weeyongeddeyo w'obadde okomye", mic_title: "Kebera microfoni yo (omulundi gumu)", mic_body: "Ebiwandiikibwa ebiramu bikuwandiikira by'oyogera oluvannyuma lwa buli ssimu. Browser ejja kusaba okukozesa microfoni: nyiga Allow. Ebigambo byokka bye bitereka, tebitereka ddoboozi.", mic_allow: "Kebera microfoni yange", mic_skip: "Buuka, nja kuwandiika ebiwandiiko byange", mic_ok: "Microfoni ekola. Tojja kuddamu kubuuzibwa.", mic_denied_msg: "Microfoni ekugiddwa, ebiwandiiko ebiramu bizikiddwa. Oluvannyuma lwa buli ssimu, nyiga ekiwandiiko.", mic_denied_why: "Microfoni ekugiddwa ku laptop eno, nyiga ekiwandiiko oluvannyuma lwa buli ssimu.", mic_skipped_why: "Wabuuse ebiwandiiko ebiramu ku laptop eno, nyiga ekiwandiiko oluvannyuma lwa buli ssimu.", preset_label: "Nyiga ekiwandiiko, olwo oteekeko ebisingawo:" },
  sw: { v2_hi_check: "Imefika WhatsApp?", v2_hi_yes: "Ujumbe wao umefika kwenye WhatsApp ✓", v2_hi_no: "Hakuna kilichofika kutoka namba hii katika dakika 15. Waombe wakague namba.", v2_send_text: "Tuma ujumbe sasa", v2_text_logged: "Ujumbe umefunguliwa na kurekodiwa ✓ Bonyeza Send.", v2_text_warn: "Hatua inayofuata ni \"Watumie ujumbe\": bado haujatumwa.", v2_text_skip: "Bonyeza Tuma ujumbe sasa, au Save tena kuruka.", v2_text_none: "Hakuna ujumbe tayari.", v2_pin: "Usiwahi kuomba PIN yao. Malipo ni kwa MoMo merchant code tu.", v2_precall: "Kabla ya kupiga", v2_keep_num: "Namba hii inabaki kwenye skrini. {tab} inaanza baada yake.", v2_switch_now: "Badilisha sasa", v2_meet_area: "Eneo la kukutana", v2_meet_day: "Siku inayowafaa",  no_answer_btn: 'Hakupokelewa', dials: 'Simu zilizopigwa', convos: 'Mazungumzo', cb_due: 'Simu {n} za kurudia zinadaiwa sasa', cb_due_one: 'Simu 1 ya kurudia inadaiwa sasa', cb_overdue: '{n} kutoka siku iliyopita', cb_next: 'Simu ijayo ya kurudia {t}', cb_none: 'Hakuna simu za kurudia sasa', resumed: 'Umeendelea ulipoishia', mic_title: "Angalia maikrofoni yako (mara moja)", mic_body: "Maelezo ya moja kwa moja huandika unachosema baada ya kila simu. Kivinjari kitaomba kutumia maikrofoni: bonyeza Ruhusu. Maandishi tu yanahifadhiwa, sauti haihifadhiwi kamwe.", mic_allow: "Angalia maikrofoni yangu", mic_skip: "Ruka, nitaandika maelezo yangu", mic_ok: "Maikrofoni inafanya kazi. Hutaulizwa tena.", mic_denied_msg: "Maikrofoni imezuiwa, kwa hiyo maelezo ya moja kwa moja yamezimwa. Baada ya kila simu, bonyeza maelezo.", mic_denied_why: "Maikrofoni imezuiwa kwenye laptop hii, bonyeza maelezo baada ya kila simu.", mic_skipped_why: "Umeruka maelezo ya moja kwa moja kwenye laptop hii, bonyeza maelezo baada ya kila simu.", preset_label: "Bonyeza maelezo, kisha ongeza undani:" },
  ach: { v2_hi_check: "Otuno i WhatsApp?", v2_hi_yes: "Kwena gi otuno i WhatsApp ✓", v2_hi_no: "Pe gin mo otuno ki i namba man i dakika 15. Peny gi gunen namba.", v2_send_text: "Cwal kwena kombedi", v2_text_logged: "Kwena oyabe ci kicoyo ✓ Dii Send.", v2_text_warn: "Gin ma lubo waco ni \"Cwal kwena\": pe kicwalo.", v2_text_skip: "Dii Cwal kwena kombedi, onyo Save doki me weko.", v2_text_none: "Pe kwena ma oyubbe.", v2_pin: "Pe ipeny PIN gi. Cul obedo i MoMo merchant code keken.", v2_precall: "Ma peya igoyo", v2_keep_num: "Namba man bedo i wang screen. {tab} cako i ngeye.", v2_switch_now: "Lok kombedi", v2_meet_area: "Kabedo me rwatte", v2_meet_day: "Nino ma romo gi",  no_answer_btn: 'Pe gugamo', dials: 'Cim ma ki goyo', convos: 'Lok ma kiloko', cb_due: 'Cim {n} me dwogo goyo tye kombedi', cb_due_one: 'Cim 1 me dwogo goyo tye kombedi', cb_overdue: '{n} ki nino ma okato', cb_next: 'Cim me dwogo goyo ma lubo {t}', cb_none: 'Pe tye cim me dwogo goyo', resumed: 'Imede ka ma iweko iye', mic_title: "Nong maikrofon ni (pi tyen acel)", mic_body: "Coc ma kiwaco i kare nyo ka ki lwongo weko coc ma i lok ma ibino kore ma ki kwero. Browser bi mako kicel me tic ki maikrofon: ti Allow. Coc keken ma ki gwoko, dwan pe ki gwoko.", mic_allow: "Nong maikrofon na", mic_skip: "Kwany, abicoco coc na owa", mic_ok: "Maikrofon tye ka tic. Pe ibi penjo odoco.", mic_denied_msg: "Maikrofon ki gengo, coc ma kiwaco i kare kicimo. Panyi cim ducu, ti i coc ma tye.", mic_denied_why: "Maikrofon ki gengo i laptop man, ti i coc ma tye panyi cim ducu.", mic_skipped_why: "Ikwanyo coc ma kiwaco i kare i laptop man, ti i coc ma tye panyi cim ducu.", preset_label: "Ti i coc, ka i medi ki lok mapol:" },
  rnynk: { v2_hi_check: "Yahika aha WhatsApp?", v2_hi_yes: "Obutumwa bwaabo bwahika aha WhatsApp ✓", v2_hi_no: "Tihariho ekyahika kuruga aha namba egi omu dakiika 15. Bashabe bareebe namba.", v2_send_text: "Ohereze obutumwa hati", v2_text_logged: "Obutumwa bwaguruka kandi bwahandiikwa ✓ Nyiga Send.", v2_text_warn: "Ekirikukurataho nikigira \"Bohereze obutumwa\": tiburikwohereza.", v2_text_skip: "Nyiga Ohereze obutumwa hati, nainga Save kandi okubureka.", v2_text_none: "Tihariho butumwa buteekateekire.", v2_pin: "Otakabashaba PIN yaabo. Okushasura n'aha MoMo merchant code yonka.", v2_precall: "Otakateireire", v2_keep_num: "Namba egi neguma aha screen. {tab} netandika ehanyuma.", v2_switch_now: "Hindura hati", v2_meet_area: "Ahantu h'okubugana", v2_meet_day: "Eizooba eribahikire",  no_answer_btn: 'Tibakwatsire', dials: 'Esimu ezatereirwe', convos: 'Ebiganiiro', cb_due: "Abantu {n} b'okugaruka kuterera hati", cb_due_one: "Omuntu 1 w'okugaruka kuterera hati", cb_overdue: "{n} ab'eizooba eriharaho", cb_next: 'Okugaruka kuterera okukurataho {t}', cb_none: "Tihariho w'okugaruka kuterera hati", resumed: 'Wayongyeireho aha wabaire wahikire', mic_title: "Kebera microphone yawe (omurundi gumwe)", mic_body: "Ebiwandiikwa ebiri omu bwangwa nibikuwandiikira ebi orikugamba hanyuma ya buri ssimu. Browser neyetsa kukozesa microphone: kora ahari Allow. Ebigambo byonka nibiterekwa, eiraka titerekwa.", mic_allow: "Kebera microphone yangye", mic_skip: "Buuka, nanditse ebiwandiiko byangye", mic_ok: "Microphone nekora. Tigaruka kubuzibwa.", mic_denied_msg: "Microphone ekigirwe, ebiwandiikwa ebiri omu bwangwa nibizimwa. Hanyuma ya buri ssimu, kora ahari ekiwandiiko.", mic_denied_why: "Microphone ekigirwe aha laptop egi, kora ahari ekiwandiiko hanyuma ya buri ssimu.", mic_skipped_why: "Waabuuse ebiwandiikwa ebiri omu bwangwa aha laptop egi, kora ahari ekiwandiiko hanyuma ya buri ssimu.", preset_label: "Kora ahari ekiwandiiko, ongyereho ebindi:" },
  rkg: { v2_hi_check: "Yahika aha WhatsApp?", v2_hi_yes: "Obutumwa bwaabo bwahika aha WhatsApp ✓", v2_hi_no: "Tihariho ekyahika kuruga aha namba egi omu dakiika 15. Bashabe bareebe namba.", v2_send_text: "Ohereze obutumwa hati", v2_text_logged: "Obutumwa bwaguruka kandi bwahandiikwa ✓ Nyiga Send.", v2_text_warn: "Ekirikukurataho nikigira \"Bohereze obutumwa\": tiburikwohereza.", v2_text_skip: "Nyiga Ohereze obutumwa hati, nainga Save kandi okubureka.", v2_text_none: "Tihariho butumwa buteekateekire.", v2_pin: "Otakabashaba PIN yaabo. Okushasura n'aha MoMo merchant code yonka.", v2_precall: "Otakateireire", v2_keep_num: "Namba egi neguma aha screen. {tab} netandika ehanyuma.", v2_switch_now: "Hindura hati", v2_meet_area: "Ahantu h'okubugana", v2_meet_day: "Eizooba eribahikire",  no_answer_btn: 'Tibakwasire', dials: 'Esimu ezatereirwe', convos: 'Ebiganiiro', cb_due: "Abantu {n} b'okugaruka kuterera hati", cb_due_one: "Omuntu 1 w'okugaruka kuterera hati", cb_overdue: "{n} ab'eizooba eriharaho", cb_next: 'Okugaruka kuterera okukurataho {t}', cb_none: "Tihariho w'okugaruka kuterera hati", resumed: 'Wayongyeireho aha wabaire wahikire', mic_title: "Kebera microphone yawe (omurundi gumwe)", mic_body: "Ebiwandiikwa ebiri omu bwangwa nibikuwandiikira ebi orikugamba hanyuma ya buri ssimu. Browser neyetsa kukozesa microphone: kora ahari Allow. Ebigambo byonka nibiterekwa, eiraka titerekwa.", mic_allow: "Kebera microphone yangye", mic_skip: "Buuka, nanditse ebiwandiiko byangye", mic_ok: "Microphone nekora. Tigaruka kubuzibwa.", mic_denied_msg: "Microphone ekigirwe, ebiwandiikwa ebiri omu bwangwa nibizimwa. Hanyuma ya buri ssimu, kora ahari ekiwandiiko.", mic_denied_why: "Microphone ekigirwe aha laptop egi, kora ahari ekiwandiiko hanyuma ya buri ssimu.", mic_skipped_why: "Waabuuse ebiwandiikwa ebiri omu bwangwa aha laptop egi, kora ahari ekiwandiiko hanyuma ya buri ssimu.", preset_label: "Kora ahari ekiwandiiko, ongyereho ebindi:" },
  lus: { v2_hi_check: "Bituuse ku WhatsApp?", v2_hi_yes: "Obubaka bwabwe butuuse ku WhatsApp ✓", v2_hi_no: "Tewali kituuse okuva ku nnamba eno mu ddakiika 15. Basabe bakebere ennamba.", v2_send_text: "Weereza obubaka atyanu", v2_text_logged: "Obubaka buggule era buwandiikiddwa ✓ Nyiga Send.", v2_text_warn: "Ekiddako kigamba \"Baweereze obubaka\": tebunnaweerezebwa.", v2_text_skip: "Nyiga Weereza obubaka atyanu, oba Save nate okubuleka.", v2_text_none: "Tewali bubaka bwetegefu.", v2_pin: "Tobasaba PIN yaabwe. Okusasula kugenda ku MoMo merchant code yokka.", v2_precall: "Nga tonnakuba", v2_keep_num: "Ennamba eno esigala ku screen. {tab} etandika oluvannyuma.", v2_switch_now: "Kyusa atyanu", v2_meet_area: "Ekifo eky'okusisinkana", v2_meet_day: "Olunaku olubasaanira",  no_answer_btn: 'Tebakwaatiddewo', dials: 'Amasimu agakubiddwa', convos: 'Emboozi', cb_due: "Abantu {n} b'olina okwongera okukubira atyanu", cb_due_one: "Omuntu 1 gw'olina okwongera okukubira atyanu", cb_overdue: "{n} ab'olunaku oluyiseewo", cb_next: 'Okwongera okukuba okuddako {t}', cb_none: "Watali w'okwongera kukubira atyanu", resumed: "Weeyongeireyo w'obaddeyo", mic_title: "Kebera microfoni yo (omulundi gumu)", mic_body: "Ebiwandiikibwa ebiramu bikuwandiikira by'oyogera oluvannyuma lwa buli ssimu. Browser ejja kusaba okukozesa microfoni: nyiga Allow. Ebigambo byokka bye bitereka, tebitereka ddoboozi.", mic_allow: "Kebera microfoni yange", mic_skip: "Buuka, nja kuwandiika ebiwandiiko byange", mic_ok: "Microfoni ekola. Tojja kuddamu kubuuzibwa.", mic_denied_msg: "Microfoni ekugiddwa, ebiwandiiko ebiramu bizikiddwa. Oluvannyuma lwa buli ssimu, nyiga ekiwandiiko.", mic_denied_why: "Microfoni ekugiddwa ku laptop eno, nyiga ekiwandiiko oluvannyuma lwa buli ssimu.", mic_skipped_why: "Wabuuse ebiwandiiko ebiramu ku laptop eno, nyiga ekiwandiiko oluvannyuma lwa buli ssimu.", preset_label: "Nyiga ekiwandiiko, olwo oteekeko ebisingawo:" },
  am: { v2_hi_check: "በWhatsApp ደርሷል?", v2_hi_yes: "መልእክታቸው በWhatsApp ደርሷል ✓", v2_hi_no: "ባለፉት 15 ደቂቃዎች ከዚህ ቁጥር ምንም አልደረሰም። ቁጥሩን እንዲያረጋግጡ ይጠይቁ።", v2_send_text: "መልእክት አሁን ላክ", v2_text_logged: "መልእክቱ ተከፍቶ ተመዝግቧል ✓ Send ይጫኑ።", v2_text_warn: "ቀጣዩ እርምጃ «መልእክት ላክላቸው» ነው፤ ገና አልተላከም።", v2_text_skip: "መልእክት አሁን ላክ ይጫኑ፣ ወይም ለመዝለል Save እንደገና ይጫኑ።", v2_text_none: "ዝግጁ መልእክት የለም።", v2_pin: "PIN በፍጹም አይጠይቁ። ክፍያ በMoMo merchant code ብቻ ነው።", v2_precall: "ከመደወልዎ በፊት", v2_keep_num: "ይህ ቁጥር በማያ ገጹ ላይ ይቆያል። {tab} ከዚህ በኋላ ይጀምራል።", v2_switch_now: "አሁን ቀይር", v2_meet_area: "የመገናኛ ቦታ", v2_meet_day: "የሚመቻቸው ቀን",  no_answer_btn: 'አልተመለሰም', dials: 'የተደወሉ', convos: 'ውይይቶች', cb_due: 'አሁን {n} የመልሶ ጥሪዎች ደርሰዋል', cb_due_one: 'አሁን 1 የመልሶ ጥሪ ደርሷል', cb_overdue: '{n} ካለፈው ቀን', cb_next: 'ቀጣይ የመልሶ ጥሪ {t}', cb_none: 'አሁን የመልሶ ጥሪ የለም', resumed: 'ካቆሙበት ቀጥለዋል', mic_title: "ማይክሮፎንዎን ያረጋግጡ (አንድ ጊዜ)", mic_body: "የቀጥታ ማስታወሻ ከእያንዳንዱ ጥሪ በኋላ የሚናገሩትን ይጽፋል። አሳሹ ማይክሮፎን ለመጠቀም ይጠይቃል፤ Allow ይጫኑ። ጽሑፍ ብቻ ይቀመጣል፣ ድምጽ በፍጹም አይቀመጥም።", mic_allow: "ማይክሮፎኔን አረጋግጥ", mic_skip: "ዝለል፣ ማስታወሻዬን በእጅ እጽፋለሁ", mic_ok: "ማይክሮፎኑ ይሰራል። ዳግም አይጠየቁም።", mic_denied_msg: "ማይክሮፎኑ ታግዷል፣ ስለዚህ የቀጥታ ማስታወሻ ጠፍቷል። ከእያንዳንዱ ጥሪ በኋላ አንድ ማስታወሻ ይጫኑ።", mic_denied_why: "ማይክሮፎኑ በዚህ ላፕቶፕ ላይ ታግዷል፣ ከእያንዳንዱ ጥሪ በኋላ አንድ ማስታወሻ ይጫኑ።", mic_skipped_why: "በዚህ ላፕቶፕ ላይ የቀጥታ ማስታወሻን ዘለዋል፣ ከእያንዳንዱ ጥሪ በኋላ አንድ ማስታወሻ ይጫኑ።", preset_label: "ማስታወሻ ይጫኑ፣ ከዚያ ዝርዝር ይጨምሩ፦" },
  ar: { v2_hi_check: "هل وصل على واتساب؟", v2_hi_yes: "وصلت رسالتهم على واتساب ✓", v2_hi_no: "لم يصل شيء من هذا الرقم خلال 15 دقيقة. اطلب منهم التحقق من الرقم.", v2_send_text: "أرسل الرسالة الآن", v2_text_logged: "فُتحت الرسالة وسُجّلت ✓ اضغط إرسال.", v2_text_warn: "الخطوة التالية «أرسل لهم رسالة»: لم تُرسل بعد.", v2_text_skip: "اضغط أرسل الرسالة الآن، أو احفظ مرة أخرى للتخطي.", v2_text_none: "لا توجد رسالة جاهزة.", v2_pin: "لا تطلب رقمهم السري أبداً. الدفع فقط عبر رمز تاجر MoMo.", v2_precall: "قبل الاتصال", v2_keep_num: "يبقى هذا الرقم على الشاشة. يبدأ {tab} بعده.", v2_switch_now: "بدّل الآن", v2_meet_area: "منطقة اللقاء", v2_meet_day: "اليوم المناسب لهم",  no_answer_btn: 'لا رد', dials: 'مرات الاتصال', convos: 'المحادثات', cb_due: '{n} مكالمات معاودة مستحقة الآن', cb_due_one: 'مكالمة معاودة واحدة مستحقة الآن', cb_overdue: '{n} من يوم سابق', cb_next: 'المعاودة التالية {t}', cb_none: 'لا توجد معاودات مستحقة', resumed: 'تابعت من حيث توقفت', mic_title: "تحقق من الميكروفون (مرة واحدة)", mic_body: "الملاحظات المباشرة تكتب ما تقوله بعد كل مكالمة. سيطلب المتصفح استخدام الميكروفون: اضغط سماح. يُحفظ النص فقط ولا يُحفظ الصوت أبدًا.", mic_allow: "تحقق من الميكروفون", mic_skip: "تخطَّ، سأكتب ملاحظاتي", mic_ok: "الميكروفون يعمل. لن يُطلب منك ذلك مرة أخرى.", mic_denied_msg: "الميكروفون محظور، لذلك الملاحظات المباشرة متوقفة. بعد كل مكالمة اضغط على ملاحظة.", mic_denied_why: "الميكروفون محظور على هذا الحاسوب، لذا اضغط على ملاحظة بعد كل مكالمة.", mic_skipped_why: "تخطيت الملاحظات المباشرة على هذا الحاسوب، لذا اضغط على ملاحظة بعد كل مكالمة.", preset_label: "اضغط على ملاحظة ثم أضف التفاصيل:" }
});

/** COACH with CALLING_TEXT laid over it, for every language either has. */
function coachForScreen() {
  const out = {};
  for (const lang of new Set([...Object.keys(COACH), ...Object.keys(CALLING_TEXT)])) out[lang] = { ...(COACH[lang] || {}), ...(CALLING_TEXT[lang] || {}) };
  return out;
}

// Suggested replies for the read-only WhatsApp feed: simple keyword rules, no
// paid AI. The caller copies one and sends it himself from the company phone.
const REPLY_RULES = Object.freeze([
  { match: /\b(price|cost|how much|fee|sente|meka)\b/i, reply: 'Hi, how are you doing? Hope you\'re well! It is {caller} from makaug.com. Agents pay UGX 50,000 a month, owners UGX 20,000. No free trial. Pay by MoMo merchant code 27248497 and send me the reference. ' + SITE + '/agents' },
  { match: /\b(pay|paid|momo|mobile money|reference|sasudde|nsasudde)\b/i, reply: 'Hi, how are you doing? Hope you\'re well! Thank you so much! Please send the MoMo reference for UGX 50,000 to merchant code 27248497 and I will confirm your account today. – {caller}, makaug.com' },
  { match: /\b(list|post|upload|photos?|house|land|rent|plot)\b/i, reply: 'Hi, how are you doing? Hope you\'re well! Great, send me the photos, the price and the area of each place here and I will put them up for you. – {caller}, makaug.com ' + SITE },
  { match: /\b(agent|join|register|sign ?up|account)\b/i, reply: 'Hi, how are you doing? Hope you\'re well! Welcome! To join makaug.com as an agent it is UGX 50,000 a month by MoMo merchant code 27248497. Send me your name and areas and I will set you up. – {caller}' },
  { match: /\b(call|phone|ring|kuba)\b/i, reply: 'Hi, how are you doing? Hope you\'re well! It is {caller} from makaug.com. I will call you shortly from this number. What time suits you?' },
  { match: /^\s*(hi|hello|hey|hallo|gyebale|oli otya|ki kati)\b/i, reply: 'Hi! How are you doing? Hope you\'re well! Thank you so much for messaging makaug.com. It is {caller}. Here is our link: ' + SITE + '/agents . Agents pay UGX 50,000 a month (MoMo merchant code 27248497).' }
]);
const DEFAULT_REPLY = 'Hi, how are you doing? Hope you\'re well! It is {caller} from makaug.com, thank you so much for your message. I will get back to you shortly. ' + SITE;

function suggestReplies(text = '') {
  const out = REPLY_RULES.filter((r) => r.match.test(String(text || ''))).map((r) => r.reply);
  return (out.length ? out : [DEFAULT_REPLY]).slice(0, 3);
}

function salesKit(base = SITE) {
  return SALES_KIT.map((item) => ({ ...item, url: item.path ? base.replace(/\/+$/, '') + item.path : null }));
}

function fill(text = '', vars = {}) {
  return String(text).replace(/\{(\w+)\}/g, (_m, k) => (vars[k] == null || vars[k] === '' ? (k === 'name' ? '' : '…') : String(vars[k]))).replace(/\s+,/g, ',').replace(/\s{2,}/g, ' ').trim();
}

module.exports = {
  SAY_HI,
  CALLBACK_TEXT,
  SMS_TEXTS,
  FIRST_TEXTS,
  FIRST_TEXT_FOR,
  SMS_TEXT_KEYS,
  MOMO_CODE,
  WHATSAPP_NUMBER,
  WHATSAPP_DISPLAY,
  CLOSE_CHECKS,
  HELLO_CHECK,
  PROPS_CHECK,
  COACH,
  CALLING_TEXT,
  coachForScreen,
  suggestReplies,
  GREETINGS,
  VARIANTS,
  OBJECTIONS,
  TEMPLATES,
  TEMPLATE_RULES,
  partOfDay,
  greetingFor,
  salesKit,
  fill
};
