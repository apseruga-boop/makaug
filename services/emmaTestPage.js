'use strict';

// The hidden Emma test page (/emma-test). One self-contained HTML document.
// Strings: the page's own translations (emmaTestPageStrings.js), then the site phrase packs
// (assets/i18n/site-<lang>.json, English text is the key), then English.
// emmaEnglishOnly(lang) lists what still shows in English for a language.

const fs = require('fs');
const path = require('path');
const { LANGUAGE_REGISTRY } = require('../config/languageRegistry');
const { NOT_FOUND_LANGS, notFoundLanguageFromRequest } = require('./publicNotFoundPage');
const { cardNumberFrom, openRequestIn } = require('./emmaSpokenNumbers');
const { EMMA_GREETING } = require('./emmaConsultantService');

// Bundled with esbuild from @nuancelabs/js-sdk 0.42.2 (Apache-2.0), served by us.
const SDK_PATH = '/assets/vendor/nuance/nuance-js-sdk-0.42.2.min.js';

const PHRASES = Object.freeze({
  title: 'Talk to Emma',
  aiLabel: 'Emma is an AI assistant',
  intro: "Emma is makaug's AI property consultant. Tell her what you are looking for. The properties she finds appear on screen.",
  start: 'Start talking to Emma',
  end: 'End call',
  timeLeft: 'Time left',
  connecting: 'Connecting to Emma. This can take a few seconds.',
  live: 'You are talking to Emma. Speak when you are ready.',
  ended: 'The call has ended.',
  busy: 'Emma is busy, try again in a minute.',
  mic: 'Emma needs your microphone to hear you. Please allow it and try again.',
  unavailable: "Emma can't start right now. Please try again later.",
  credits: 'Emma has finished for today. Please try again tomorrow.',
  limit: 'You have used all of your test calls for this hour. Please try again later.',
  notice: 'Emma is an AI assistant, not a person. Your voice is processed by an AI service during the call. A call lasts up to 2 minutes.',
  idleEnded: "The call ended because we couldn't hear you. You can still search below, or chat with the makaug team on WhatsApp.",
  visitorLimit: "You have had today's call with Emma. You can still search below, or chat with the makaug team on WhatsApp. Emma is back tomorrow.",
  timeUp: 'Your two minutes are up. You can still search below, or chat with the makaug team on WhatsApp.',
  cameraOn: 'Turn on my camera',
  cameraOff: 'Turn off my camera',
  cameraNotice: 'Optional. If you turn your camera on, your video goes to our AI video provider so Emma can see you. It is off unless you turn it on.',
  typeLabel: 'Or type to Emma',
  typeSend: 'Send',
  results: 'Properties Emma found',
  resultsEmpty: 'Tell Emma what you are looking for and the matching properties will appear here.',
  searching: 'Searching live listings...',
  noResults: 'No live listings matched. Try another area or budget.',
  bedroomsShort: 'bed',
  view: 'View',
  sendTitle: 'Send me these',
  sendHelp: 'Get the properties on screen by email, or leave your WhatsApp number.',
  emailAddress: 'Email address',
  whatsapp: 'WhatsApp',
  name: 'Your name',
  sendButton: 'Send me these',
  emailed: 'Sent. Check your email.',
  emailFailed: "We saved your request but couldn't send the email right now. The team will send it.",
  waSaved: 'Number saved. Send Hi to makaug on WhatsApp first, then the team will send you these properties there.',
  waButton: 'Send Hi to makaug on WhatsApp',
  sendError: "We couldn't send that. Please check your details and try again.",
  needContact: 'Add an email address or a WhatsApp number.',
  needCards: 'Ask Emma for some properties first.',
  language: 'Language',
  captions: 'Emma says',
  forSale: 'For sale',
  toRent: 'To rent',
  land: 'Land',
  commercial: 'Commercial',
  students: 'Student Accommodation',
  poa: 'Price on application',
  foundOnline: 'Found online',
  fromAgent: 'makaug agent',
  fromOwner: 'Owner',
  cardWord: 'Card',
  tapHint: 'Tap a card to see more.',
  foundOnlineNote: 'Cards marked Found online were found on other sites, not posted with makaug. Check the details, the price and the disclaimers yourself before you pay anything.',
  close: 'Close',
  openFull: 'Open the full listing',
  price: 'Price',
  propertyType: 'Property type',
  area: 'Area',
  bedrooms: 'Bedrooms',
  bathrooms: 'Bathrooms',
  agent: 'Agent',
  description: 'Description',
  details: 'Details',
  opening: 'Opening the card...',
  detailError: "We couldn't open that listing. Please try another card.",
  shortStay: 'Short stay',
  commercialRent: 'Commercial to rent',
  commercialSale: 'Commercial for sale',
  landRent: 'Land to rent',
  contactSaved: 'Got it. Your details are received and we will send this over to you.',
  savedSearch: 'Open your saved search',
  typeHint: 'Type a question, or your WhatsApp number or email to get these sent to you.',
  greeting: "Hey, I'm Emma from makaug. Happy to help, we have live listings, let me know what you need.",
  phoneTitle: 'Live on makaug.com',
  phoneHint: "Emma's search and the card she opens, on the real makaug.com website.",
  phoneBack: 'Back to results',
  phoneShow: 'See it on makaug.com',
  privacy: 'Chats with Emma are saved to help us improve the service.',
  busyTitle: 'Emma is with another visitor right now.',
  creditsTitle: 'Emma has finished her calls for today.',
  fallbackHelp: 'You can still search the live listings here, or chat with the makaug team on WhatsApp.',
  tryAgain: 'Try again',
  searchYourself: 'Search makaug.com',
  waChat: 'Chat with makaug on WhatsApp',
  quickTitle: 'Search without a call',
  quickRent: 'Rent',
  quickBuy: 'Buy',
  quickKind: 'Kind of place',
  home: 'Home',
  quickArea: 'Area or road',
  quickBudget: 'Budget (UGX)',
  quickGo: 'Search'
});

// The page's own translations for all 8 other languages (services/emmaTestPageStrings.js).
const OWN = require('./emmaTestPageStrings');

// Keys whose English text already has a translation in every site pack.
const PACK_KEYS = Object.freeze({
  language: 'Language', name: 'Your name', emailAddress: 'Email address', whatsapp: 'WhatsApp',
  forSale: 'For sale', toRent: 'To rent', land: 'Land', commercial: 'Commercial', students: 'Student Accommodation',
  foundOnline: 'Found online', close: 'Close', price: 'Price', propertyType: 'Property type', area: 'Area',
  bedrooms: 'Bedrooms', bathrooms: 'Bathrooms', agent: 'Agent', description: 'Description', details: 'Details',
  shortStay: 'Short stay'
});

const packCache = new Map();
function loadPack(lang) {
  if (lang === 'en') return {};
  if (packCache.has(lang)) return packCache.get(lang);
  let phrases = {};
  try {
    phrases = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'i18n', `site-${lang}.json`), 'utf8')).phrases || {};
  } catch (_error) {
    phrases = {};
  }
  packCache.set(lang, phrases);
  return phrases;
}

function phrase(lang, key) {
  const english = PHRASES[key] || '';
  if (lang === 'en') return english;
  return (OWN[lang] && OWN[lang][key]) || loadPack(lang)[english] || english;
}

function emmaEnglishOnly(lang) {
  if (lang === 'en') return [];
  return Object.keys(PHRASES).filter((key) => phrase(lang, key) === PHRASES[key]);
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderEmmaTestPage(req = {}, {
  maxSessionSeconds = 120, whatsappHello = '', mode = 'test', pageToken = '', embed = false,
  idleSeconds = 20, wrapUpSeconds = 15, wrapUpInstructions = ''
} = {}) {
  // mode 'public' is the page the AI page's full-screen overlay opens (/emma-consultant): it carries a
  // signed page token instead of the test token, never starts a call before Start is pressed, and tells
  // the parent page when the visitor closes it. mode 'test' is the hidden /emma-test page.
  const isPublic = mode === 'public';
  const fromPath = String((req.query && req.query.from) || '');
  const pagePath = /^\/[a-z0-9/_-]{0,100}$/i.test(fromPath) ? fromPath : (isPublic ? '/discover-ai-chatbot' : '/emma-test');
  // ?chrome=0 hides the site's own header and footer inside the phone view.
  const hideChrome = String((req.query && req.query.chrome) || '') === '0';
  const requested = notFoundLanguageFromRequest(req);
  const lang = NOT_FOUND_LANGS.includes(requested) ? requested : 'en';
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const t = (key) => phrase(lang, key);
  const strings = Object.fromEntries(Object.keys(PHRASES).map((key) => [key, t(key)]));
  const stringsJson = JSON.stringify(strings).replace(/</g, '\\u003c');
  const waJson = JSON.stringify(/^https:\/\/wa\.me\//.test(String(whatsappHello)) ? String(whatsappHello) : '').replace(/</g, '\\u003c');
  const token = String((req.query && req.query.t) || '');
  const langLinks = NOT_FOUND_LANGS.map((code) => {
    const entry = Object.values(LANGUAGE_REGISTRY).find((item) => item.legacyCode === code);
    const label = (entry && entry.nativeName) || code;
    const href = isPublic
      ? `/emma-consultant?lang=${code}${embed ? '&embed=1' : ''}&from=${encodeURIComponent(pagePath)}`
      : `/emma-test?t=${encodeURIComponent(token)}&lang=${code}`;
    return `<a href="${esc(href)}" hreflang="${code}" lang="${code}"${code === lang ? ' aria-current="true"' : ''}>${esc(label)}</a>`;
  }).join('');
  const extraFont = lang === 'am' ? '&family=Noto+Sans+Ethiopic:wght@400;700' : (lang === 'ar' ? '&family=Noto+Naskh+Arabic:wght@400;700' : '');
  const clock0 = `${Math.floor(maxSessionSeconds / 60)}:${String(maxSessionSeconds % 60).padStart(2, '0')}`;

  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="referrer" content="no-referrer">
<title>${esc(t('title'))} | makaug</title>
<link rel="icon" href="/favicon.ico">
<link rel="modulepreload" href="${SDK_PATH}">
<link rel="preconnect" href="https://api.nuancelabs.ai" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800${extraFont}&amp;display=swap">
<style>
:root{--green:#15603f;--green-dark:#0f4a31;--ink:#16241d;--muted:#5b6b62;--line:#dfe7e2;--bg:#f6f9f7;--gold:#f5c451;--red:#b3134f}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font-family:"Plus Jakarta Sans","Noto Sans Ethiopic","Noto Naskh Arabic",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.45}
header{background:var(--green);color:#fff}
.bar{max-width:1380px;margin:0 auto;padding:12px 16px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}
.brand{font-weight:800;font-size:24px;letter-spacing:-.5px;color:#fff;text-decoration:none}
.brand span{color:var(--gold)}
.langs{display:flex;flex-wrap:wrap;gap:4px}
.langs a{color:#dcfce7;text-decoration:none;font-size:12px;font-weight:700;padding:4px 8px;border-radius:999px;border:1px solid transparent}
.langs a[aria-current="true"]{background:var(--green-dark);border-color:#86efac;color:#fff}
main{max-width:1380px;margin:0 auto;padding:20px 16px 48px;display:grid;gap:20px;grid-template-columns:minmax(0,1fr)}
@media(min-width:900px){main{grid-template-columns:minmax(0,1fr) 372px;align-items:start}main>.side{grid-column:1 / -1}}
@media(min-width:1240px){main{grid-template-columns:minmax(0,420px) 372px minmax(0,1fr)}main>.side{grid-column:auto}}
h1{font-size:26px;margin:0 0 6px;letter-spacing:-.5px}
.ai{display:inline-block;background:var(--gold);color:#3b2a00;font-weight:800;font-size:13px;padding:5px 12px;border-radius:999px;margin-bottom:10px}
.intro{color:var(--muted);margin:0 0 14px}
.stage{background:#0b1f16;border-radius:20px;overflow:hidden;position:relative;aspect-ratio:1/1;width:100%}
@media(min-width:900px){.stage{aspect-ratio:11/10}}
.stage video{width:100%;height:100%;object-fit:cover;display:block;background:#0b1f16}
.placeholder{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;color:#dcfce7;text-align:center;padding:24px;background:linear-gradient(160deg,#15603f,#0b1f16)}
.placeholder b{font-size:44px;letter-spacing:-1px}
.placeholder[hidden]{display:none}
.controls{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:12px}
button{font:inherit;font-weight:800;font-size:16px;border:0;border-radius:12px;padding:14px 18px;cursor:pointer}
button:disabled{opacity:.5;cursor:default}
#start{background:var(--green);color:#fff;flex:1 1 200px}
#end{background:#fff;color:var(--red);border:2px solid var(--red)}
.timer{margin-inline-start:auto;font-weight:800;font-variant-numeric:tabular-nums;font-size:20px}
.timer small{display:block;font-size:11px;font-weight:600;color:var(--muted);text-align:end}
.timer span{font-size:26px;line-height:1}
.timer.low{color:var(--red)}
.timer.low span{animation:blink 1s steps(2,start) infinite}
@keyframes blink{50%{opacity:.45}}
body.embed header{display:none}
body.embed main{padding-top:12px}
#status{min-height:1.5em;margin:10px 0 0;color:var(--muted);font-size:14px}
#status.err{color:var(--red);font-weight:700}
.cap{font-size:13px;color:var(--muted);margin-top:8px;min-height:2.6em}
.cap b{color:var(--ink)}
.cam{display:flex;gap:10px;align-items:flex-start;margin-top:10px}
#camera{background:#fff;color:var(--green);border:2px solid var(--green);font-size:14px;padding:9px 12px;white-space:nowrap}
.cam p{margin:0;font-size:12px;color:var(--muted)}
#selfview{width:96px;border-radius:10px;display:none;margin-top:8px}
.type{display:flex;gap:8px;margin-top:10px}
.type input{flex:1}
.type button{background:var(--green);color:#fff;font-size:14px;padding:10px 14px}
.typelabel{font-size:12px;font-weight:700;color:var(--muted);margin-top:12px;display:block}
.card{background:#fff;border:1px solid var(--line);border-radius:18px;padding:16px}
.card h2{font-size:18px;margin:0 0 8px}
.card p.help{margin:0 0 12px;color:var(--muted);font-size:14px}
#results-status{font-size:14px;color:var(--muted);margin:0 0 10px}
.grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(180px,1fr))}
.lc{border:1px solid var(--line);border-radius:14px;overflow:hidden;background:#fff;display:flex;flex-direction:column;text-decoration:none;color:inherit;position:relative}
.lc img{width:100%;aspect-ratio:4/3;object-fit:cover;background:#e4ece8;display:block}
.lc .noimg{width:100%;aspect-ratio:4/3;background:linear-gradient(160deg,#e4ece8,#cfdcd5)}
.lc .num{position:absolute;top:8px;inset-inline-start:8px;background:var(--green);color:#fff;font-weight:800;font-size:13px;border-radius:999px;width:26px;height:26px;display:flex;align-items:center;justify-content:center}
.lc .body{padding:10px 12px 12px;display:flex;flex-direction:column;gap:2px;flex:1}
.lc .price{font-weight:800;font-size:16px}
.lc .meta{font-size:13px;color:var(--muted)}
.lc .go{margin-top:auto;padding-top:6px;font-size:13px;font-weight:800;color:var(--green)}
.lc.flash{outline:3px solid var(--gold)}
label{display:block;font-weight:700;font-size:13px;margin:10px 0 4px}
input{width:100%;font:inherit;padding:12px;border:1px solid var(--line);border-radius:10px;background:#fff}
#send{background:var(--green);color:#fff;width:100%;margin-top:14px}
#send-status{margin:10px 0 0;font-size:14px}
#wa{display:none;margin-top:10px;background:#1f8f4e;color:#fff;text-decoration:none;font-weight:800;border-radius:12px;padding:13px 16px;text-align:center}
.notice{font-size:12px;color:var(--muted);margin-top:14px}
.side{display:grid;gap:16px}
.lc{cursor:pointer;font:inherit;text-align:start;padding:0}
.lc .num{width:30px;height:30px;font-size:15px;box-shadow:0 1px 4px rgba(0,0,0,.25)}
.lc .badge{position:absolute;top:8px;inset-inline-end:8px;font-size:11px;font-weight:800;border-radius:999px;padding:4px 8px;background:#fff;color:var(--green);border:1px solid var(--line)}
.lc .badge.fo{background:#fff4d6;color:#7a4b00;border-color:#f5c451}
.lc .kind{font-size:12px;font-weight:800;color:var(--green);text-transform:uppercase;letter-spacing:.3px}
#fo-note{display:none;margin:12px 0 0;font-size:13px;background:#fff8e6;border:1px solid #f5d27a;border-radius:12px;padding:10px 12px;color:#5c3d00}
#tap-hint{font-size:12px;color:var(--muted);margin:8px 0 0}
#detail{display:none;margin-top:14px;border:2px solid var(--green);border-radius:16px;overflow:hidden;background:#fff}
#detail.open{display:block}
#detail .dhead{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;background:var(--green);color:#fff}
#detail .dhead b{font-size:15px}
#detail .dclose{background:#fff;color:var(--green);font-size:13px;padding:6px 12px;border-radius:999px}
#detail .photos{display:flex;gap:6px;overflow-x:auto;scroll-snap-type:x mandatory;background:#e4ece8}
#detail .photos img{height:220px;width:auto;max-width:92%;object-fit:cover;scroll-snap-align:start;flex:0 0 auto}
#detail .dbody{padding:12px 14px 14px}
#detail h3{margin:0 0 4px;font-size:18px}
#detail .dprice{font-size:20px;font-weight:800;margin:2px 0 8px}
#detail dl{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:0 0 10px;font-size:14px}
#detail dt{color:var(--muted);font-weight:700}
#detail dd{margin:0}
#detail .ddesc{font-size:14px;color:#2d3b34;white-space:pre-line;margin:0 0 10px}
#detail .dfo{font-size:13px;background:#fff8e6;border:1px solid #f5d27a;border-radius:10px;padding:8px 10px;color:#5c3d00;margin:0 0 10px}
#detail .dlink{display:block;text-align:center;background:var(--green);color:#fff;font-weight:800;text-decoration:none;border-radius:12px;padding:12px}
#saved-link{display:none;margin-top:8px;font-weight:800;color:var(--green)}
.phonewrap{position:sticky;top:12px}
.phonehead{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 8px}
.phonehead b{font-size:15px}
.phonehead .live{display:inline-block;width:8px;height:8px;border-radius:50%;background:#22c55e;margin-inline-end:6px;box-shadow:0 0 0 3px #dcfce7}
#phone-close{display:none;background:#fff;color:var(--green);border:1px solid var(--line);font-size:13px;padding:6px 12px;border-radius:999px}
.phone{width:100%;max-width:372px;margin:0 auto;background:#111;border-radius:52px;padding:12px;box-shadow:0 18px 40px rgba(15,74,49,.25),inset 0 0 0 2px #333;position:relative}
.phone .notch{position:absolute;top:20px;left:50%;transform:translateX(-50%);width:110px;height:28px;background:#000;border-radius:16px;z-index:3}
.screen{background:#fff;border-radius:40px;overflow:hidden;height:min(740px,78vh);display:flex;flex-direction:column;position:relative}
.urlbar{flex:0 0 auto;padding:54px 12px 8px;background:#f2f4f3;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:6px;font-size:12px;color:#334}
#phone-url{flex:1;min-width:0;background:#fff;border:1px solid var(--line);border-radius:10px;padding:6px 10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;direction:ltr;text-align:center}
#phone-back{background:var(--green);color:#fff;font-size:12px;padding:6px 10px;border-radius:10px;white-space:nowrap}
#phone-frame{flex:1;width:100%;border:0;background:#fff;display:block}
.phone-empty{position:absolute;inset:96px 0 0 0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;text-align:center;padding:28px;color:var(--muted);background:#fff}
.phone-empty b{font-size:30px;color:var(--green);letter-spacing:-.5px}
.phone-empty b span{color:#c99a16}
.phone-empty[hidden]{display:none}
.phonehint{font-size:12px;color:var(--muted);text-align:center;margin:8px 0 0}
#phone-pill{display:none}
.privacy{font-size:12px;color:var(--muted);margin-top:6px}
.fallback{margin-top:12px;border:2px solid var(--gold);background:#fffaf0;border-radius:16px;padding:14px}
.fallback[hidden]{display:none}
.fallback b{display:block;font-size:16px;margin-bottom:4px}
.fallback p{margin:0 0 10px;font-size:14px;color:#3d3420}
.fbtns{display:flex;flex-wrap:wrap;gap:8px}
.fbtns button,.fbtns a{font-size:14px;padding:10px 14px;border-radius:12px;font-weight:800;text-decoration:none}
#fb-retry{background:var(--green);color:#fff}
#fb-search{background:#fff;color:var(--green);border:2px solid var(--green)}
#fb-wa{background:#1f8f4e;color:#fff}
#quick[hidden]{display:none}
#quickform{display:grid;gap:8px;grid-template-columns:repeat(2,minmax(0,1fr))}
#quickform label{margin:0}
#quickform .wide{grid-column:1 / -1}
select{width:100%;font:inherit;padding:11px;border:1px solid var(--line);border-radius:10px;background:#fff}
#quick-go{background:var(--green);color:#fff;grid-column:1 / -1}
#greet-line{display:none;margin:10px 0 0;background:#ecfdf3;border:1px solid #bbf7d0;border-radius:14px;padding:10px 12px;font-size:14px}
#greet-line.on{display:block}
@media(max-width:899px){
  .phonewrap{position:fixed;inset:auto 0 0 0;z-index:40;background:#fff;border-radius:22px 22px 0 0;box-shadow:0 -12px 40px rgba(0,0,0,.25);padding:10px 10px 0;height:88vh;transform:translateY(105%);transition:transform .3s ease;display:flex;flex-direction:column}
  body.sheet-open .phonewrap{transform:none}
  body.sheet-open{overflow:hidden}
  .phonewrap .phone{max-width:none;flex:1;padding:0;border-radius:16px;background:none;box-shadow:none;display:flex}
  .phonewrap .phone .notch{display:none}
  .phonewrap .screen{height:auto;flex:1;border-radius:16px;border:1px solid var(--line)}
  .phonewrap .urlbar{padding-top:8px}
  .phonewrap .phone-empty{inset:44px 0 0 0}
  .phonewrap .phonehint{display:none}
  #phone-close{display:inline-block}
  #phone-pill{position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:30;background:var(--green);color:#fff;border-radius:999px;padding:12px 18px;font-size:15px;box-shadow:0 8px 24px rgba(0,0,0,.25);white-space:nowrap}
  #phone-pill.on{display:block}
  body.sheet-open #phone-pill{display:none}
}
@media(max-width:600px){.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.lc .price{font-size:14px}.lc .body{padding:8px 9px 10px}.lc .badge{font-size:10px;padding:3px 6px}#detail .photos img{height:180px}}
</style>
</head>
<body class="${embed ? 'embed' : ''}">
<header><div class="bar"><a class="brand" href="/">maka<span>ug</span></a><nav class="langs" aria-label="${esc(t('language'))}">${langLinks}</nav></div></header>
<main>
<section>
<div class="ai">${esc(t('aiLabel'))}</div>
<h1>${esc(t('title'))}</h1>
<p class="intro">${esc(t('intro'))}</p>
<div class="stage">
<video id="avatar-video" autoplay playsinline></video>
<div class="placeholder" id="placeholder"><b>Emma</b><span>${esc(t('aiLabel'))}</span></div>
</div>
<audio id="avatar-audio" autoplay></audio>
<div class="controls">
<button type="button" id="start">${esc(t('start'))}</button>
<button type="button" id="end" disabled>${esc(t('end'))}</button>
<div class="timer"><small>${esc(t('timeLeft'))}</small><span id="clock">${clock0}</span></div>
</div>
<p id="status" role="status" aria-live="polite"></p>
<p id="greet-line" lang="${lang}"><b>Emma:</b> ${esc(t('greeting'))}</p>
<div class="fallback" id="fallback" hidden role="alert">
<b id="fb-title"></b>
<p>${esc(t('fallbackHelp'))}</p>
<div class="fbtns"><button type="button" id="fb-retry">${esc(t('tryAgain'))}</button><a id="fb-search" href="/to-rent" target="_blank" rel="noopener">${esc(t('searchYourself'))}</a><a id="fb-wa" target="_blank" rel="noopener" hidden>${esc(t('waChat'))}</a></div>
</div>
<div class="cap"><b>${esc(t('captions'))}:</b> <span id="captions"></span></div>
<label class="typelabel" for="typed">${esc(t('typeLabel'))}</label>
<p id="type-hint" class="cap" style="min-height:0;margin:2px 0 0">${esc(t('typeHint'))}</p>
<form class="type" id="typeform"><input id="typed" maxlength="300" autocomplete="off" disabled><button type="submit" id="typesend" disabled>${esc(t('typeSend'))}</button></form>
<div class="cam"><button type="button" id="camera" aria-pressed="false">${esc(t('cameraOn'))}</button><p>${esc(t('cameraNotice'))}</p></div>
<video id="selfview" autoplay playsinline muted></video>
<p class="notice">${esc(t('notice'))}</p>
<p class="privacy" id="privacy">${esc(t('privacy'))}</p>
</section>
<section class="phonewrap" id="phonewrap" aria-label="${esc(t('phoneTitle'))}">
<div class="phonehead"><b><span class="live" aria-hidden="true"></span>${esc(t('phoneTitle'))}</b><button type="button" id="phone-close">${esc(t('close'))}</button></div>
<div class="phone"><div class="notch" aria-hidden="true"></div><div class="screen">
<div class="urlbar"><button type="button" id="phone-back" hidden>&lsaquo; ${esc(t('phoneBack'))}</button><span id="phone-url">makaug.com</span></div>
<iframe id="phone-frame" title="makaug.com" src="about:blank" referrerpolicy="same-origin"></iframe>
<div class="phone-empty" id="phone-empty"><b>maka<span>ug</span></b><span>${esc(t('phoneHint'))}</span></div>
</div></div>
<p class="phonehint">${esc(t('phoneHint'))}</p>
</section>
<button type="button" id="phone-pill">${esc(t('phoneShow'))}</button>
<div class="side">
<section class="card" id="results-box" aria-live="polite">
<h2>${esc(t('results'))}</h2>
<p id="results-status">${esc(t('resultsEmpty'))}</p>
<div class="grid" id="cards"></div>
<p id="tap-hint" hidden>${esc(t('tapHint'))}</p>
<p id="fo-note">${esc(t('foundOnlineNote'))}</p>
<section id="detail" aria-live="polite" aria-labelledby="detail-title"></section>
</section>
<section class="card" id="quick" hidden>
<h2>${esc(t('quickTitle'))}</h2>
<form id="quickform">
<label>${esc(t('quickRent'))} / ${esc(t('quickBuy'))}<select id="q-purpose"><option value="rent">${esc(t('quickRent'))}</option><option value="buy">${esc(t('quickBuy'))}</option></select></label>
<label>${esc(t('quickKind'))}<select id="q-kind"><option value="home">${esc(t('home'))}</option><option value="commercial">${esc(t('commercial'))}</option><option value="land">${esc(t('land'))}</option><option value="student">${esc(t('students'))}</option><option value="short_stay">${esc(t('shortStay'))}</option></select></label>
<label class="wide">${esc(t('quickArea'))}<input id="q-area" maxlength="60" autocomplete="off"></label>
<label class="wide">${esc(t('quickBudget'))}<input id="q-budget" inputmode="numeric" maxlength="15" autocomplete="off"></label>
<button type="submit" id="quick-go">${esc(t('quickGo'))}</button>
</form>
</section>
<section class="card">
<h2>${esc(t('sendTitle'))}</h2>
<p class="help">${esc(t('sendHelp'))}</p>
<form id="sendform" autocomplete="on" novalidate>
<label for="s-name">${esc(t('name'))}</label><input id="s-name" name="name" maxlength="120" autocomplete="name">
<label for="s-email">${esc(t('emailAddress'))}</label><input id="s-email" name="email" type="email" maxlength="160" autocomplete="email" inputmode="email">
<label for="s-phone">${esc(t('whatsapp'))}</label><input id="s-phone" name="phone" type="tel" maxlength="30" autocomplete="tel" inputmode="tel">
<button type="submit" id="send">${esc(t('sendButton'))}</button>
<p id="send-status" role="status" aria-live="polite"></p>
<a id="wa" target="_blank" rel="noopener">${esc(t('waButton'))}</a>
<a id="saved-link" target="_blank" rel="noopener">${esc(t('savedSearch'))}</a>
</form>
</section>
</div>
</main>
<script type="module">
import { createNuanceConversation, ActiveSessionError, ApiError, MediaAccessError } from '${SDK_PATH}';
const S = ${stringsJson};
const WA = ${waJson};
const LANG = ${JSON.stringify(lang)};
const GREETING_EN = ${JSON.stringify(EMMA_GREETING)};
const HIDE_CHROME = ${hideChrome ? 'true' : 'false'};
${cardNumberFrom.toString()}
${openRequestIn.toString()}
const MAX = ${Number(maxSessionSeconds) || 120};
const PUBLIC = ${isPublic ? 'true' : 'false'};
const EMBED = ${embed ? 'true' : 'false'};
const IDLE_SECONDS = ${Number(idleSeconds) || 20};
const WRAP_UP_SECONDS = ${Number(wrapUpSeconds) || 15};
const WRAP_UP = ${JSON.stringify(String(wrapUpInstructions || ''))};
const T = new URLSearchParams(location.search).get('t') || '';
const AUTH = PUBLIC ? { 'x-emma-public': ${JSON.stringify(String(pageToken || ''))}, 'x-emma-page': ${JSON.stringify(pagePath)} } : { 'x-emma-test-token': T, 'x-emma-page': ${JSON.stringify(pagePath)} };
// The site page that opened this one (the AI page overlay) hears when the call ends.
const tellParent = (type) => { try { if (EMBED && window.parent !== window) window.parent.postMessage({ source: 'emma', type }, location.origin); } catch (_e) {} };
const $ = (id) => document.getElementById(id);
const video = $('avatar-video'), audio = $('avatar-audio'), startBtn = $('start'), endBtn = $('end');
const statusEl = $('status'), clock = $('clock'), captions = $('captions'), placeholder = $('placeholder');
const cardsEl = $('cards'), resultsStatus = $('results-status'), camBtn = $('camera'), selfview = $('selfview');
const M = window.__emma = { clickAt: 0, presentedAt: 0, startedAt: 0, ttfvMs: null, replyGapsMs: [], toolMs: [], searches: [] };
let timer = null, left = MAX, running = false, started = false, presented = false, greeted = false, cameraWanted = false;
let shown = [];
let lastUserDone = 0, waitingReply = false;
let emmaSpeaking = false, emmaSpoke = false, userSpoke = false, greetTimer = null;

// The record of this call for the conversation log (/api/emma/log). Contact
// details typed on the page are never put in it; the server masks any phone
// number or email that appears in the spoken words.
const LOG = { key: '', t0: 0, startedAt: 0, transcript: [], tool_calls: [], cards_shown: [], card_opens: [], notices: [], greeted: false, endReason: null, sent: false };
let emmaTurn = '', logTimer = null;
const since = () => (LOG.t0 ? Math.round(performance.now() - LOG.t0) : 0);
function logPayload(ended) {
  return { log_key: LOG.key, language: LANG, transcript: LOG.transcript, tool_calls: LOG.tool_calls, cards_shown: LOG.cards_shown, card_opens: LOG.card_opens, notices: LOG.notices, greeted: LOG.greeted, ended: Boolean(ended), end_reason: LOG.endReason, duration_seconds: LOG.startedAt ? Math.round((performance.now() - LOG.startedAt) / 1000) : 0 };
}
function sendLog(ended) {
  if (!LOG.key || (LOG.sent && ended)) return Promise.resolve();
  if (ended) LOG.sent = true;
  clearTimeout(logTimer);
  return fetch('/api/emma/log', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', ...AUTH }, body: JSON.stringify(logPayload(ended)) }).catch(() => {});
}
function logSoon() { if (!LOG.key || LOG.sent) return; clearTimeout(logTimer); logTimer = setTimeout(() => sendLog(false), 3000); }
function endEmmaTurn() { if (emmaTurn.trim()) { LOG.transcript.push({ role: 'emma', text: emmaTurn.trim(), t: since() }); logSoon(); } emmaTurn = ''; }

function say(text, bad) { statusEl.textContent = text || ''; statusEl.className = bad ? 'err' : ''; }
let wrapped = false, idleTimer = null, ourReason = '', providerReason = '', timeoutTimer = null;
function paint() {
  clock.textContent = Math.floor(left / 60) + ':' + String(Math.max(0, left) % 60).padStart(2, '0');
  clock.parentElement.classList.toggle('low', running && left <= WRAP_UP_SECONDS);
  // About 15 seconds before the end Emma is asked to wrap up politely.
  if (running && started && !wrapped && left > 0 && left <= WRAP_UP_SECONDS) {
    wrapped = true;
    LOG.notices.push({ type: 'wrap_up', code: '', t: since() });
    try { conversation.sendInterfaceEvent({ type: 'response.create', response: { instructions: WRAP_UP } }); } catch (_e) {}
  }
  if (running && started && left <= 0 && !timeoutTimer) timeoutTimer = setTimeout(() => { if (running) endCall('timeout'); }, 4000);
}
function stopIdle() { if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; } }
// Ends the call from our side (idle, time up, closed) with the reason for the log.
async function endCall(reason) {
  if (!running) return;
  ourReason = reason;
  endBtn.disabled = true;
  try { await conversation.disconnect(); } catch (_e) {}
  reset(reason === 'idle' ? S.idleEnded : reason === 'timeout' ? S.timeUp : S.ended, false, reason);
  if (reason === 'idle' || reason === 'timeout') showFallback(reason === 'idle' ? 'idle' : 'timeup', 0);
}
function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }
function startTimer() { stopTimer(); timer = setInterval(() => { left = Math.max(0, left - 1); paint(); }, 1000); }
// The host page (the AI page's overlay) can close the call, and hears when it ends. Esc asks the host to close.
window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || !e.data || e.data.source !== 'emma-host') return;
  if (e.data.type === 'close') { if (running) endCall('closed').then(() => tellParent('closed')); else tellParent('closed'); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && EMBED) tellParent('escape'); });
function setTyping(on) { $('typed').disabled = !on; $('typesend').disabled = !on; }
function reset(msg, bad, reason) {
  if (LOG.key && !LOG.sent) {
    LOG.endReason = reason || ourReason || (started && left <= 3 ? 'timeout' : (providerReason === 'error' ? 'error' : 'completed'));
    endEmmaTurn(); sendLog(true);
  }
  stopIdle(); clearTimeout(timeoutTimer); timeoutTimer = null; wrapped = false; ourReason = ''; providerReason = '';
  if (running || started) tellParent('ended');
  clearTimeout(greetTimer); $('greet-line').classList.remove('on');
  running = false; started = false; presented = false; greeted = false; stopTimer(); left = MAX; paint();
  emmaSpeaking = false; emmaSpoke = false; userSpoke = false;
  startBtn.disabled = false; endBtn.disabled = true; placeholder.hidden = false; setTyping(false);
  selfview.style.display = 'none';
  say(msg, bad);
}

// Pre-warm: mint the token when the visitor shows intent (hover, focus, touch),
// so Start skips that round trip. A token must start a call within 60 seconds.
let warm = null;
class SessionRefused extends Error { constructor(code, message, retry) { super(message); this.code = code; this.retry = retry || 0; } }
async function mint() {
  const r = await fetch('/api/emma/session', { method: 'POST', headers: { 'Content-Type': 'application/json', ...AUTH }, body: JSON.stringify({ lang: LANG }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.token) throw new SessionRefused(j.code || (r.status === 409 ? 'busy' : 'unavailable'), j.error || S.unavailable, Number(j.retry_after_seconds) || 0);
  return j;
}
function useMinted(j) {
  Object.assign(LOG, { key: j.log_key || '', t0: performance.now(), startedAt: 0, transcript: [], tool_calls: [], cards_shown: [], card_opens: [], notices: [], greeted: false, endReason: null, sent: false });
  return j.token;
}
function prewarm() {
  // The public page never mints before Start is pressed (a token costs nothing, but a call must be asked for).
  if (PUBLIC || running || (warm && Date.now() - warm.at < 40000)) return;
  const p = mint();
  warm = { at: Date.now(), p };
  p.catch(() => { warm = null; });
}
['pointerenter', 'focus', 'touchstart'].forEach((ev) => startBtn.addEventListener(ev, prewarm, { passive: true }));

const conversation = createNuanceConversation({
  token: async () => {
    if (warm && Date.now() - warm.at < 45000) { const p = warm.p; warm = null; try { return useMinted(await p); } catch (_e) { /* mint again */ } }
    warm = null;
    return useMinted(await mint());
  },
  maxSessionSeconds: MAX,
  mediaDevices: () => ({ cameraEnabled: cameraWanted })
});

const KIND = { sale: S.forSale, rent: S.toRent, land: S.land, commercial: S.commercial, student: S.students, students: S.students, short_stay: S.shortStay };
function kindLabel(c) {
  if (c.listing_type === 'commercial') return c.transaction_type === 'rent' ? S.commercialRent : c.transaction_type === 'sale' ? S.commercialSale : S.commercial;
  if (c.listing_type === 'land') return c.transaction_type === 'rent' ? S.landRent : S.land;
  return KIND[c.listing_type] || '';
}
function esc(v) { return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
let lastCriteria = null, savedUrl = '';
function renderCards(cards) {
  shown = cards;
  closeDetail();
  cardsEl.innerHTML = cards.map((c, i) => {
    const meta = [c.bedrooms ? c.bedrooms + ' ' + S.bedroomsShort : '', c.property_type || ''].filter(Boolean).join(' · ');
    const img = c.image ? '<img src="' + esc(c.image) + '" alt="" referrerpolicy="no-referrer">' : '<div class="noimg"></div>';
    const badge = c.found_online ? '<span class="badge fo">' + esc(S.foundOnline) + '</span>' : (c.origin === 'agent' ? '<span class="badge">' + esc(S.fromAgent) + '</span>' : '');
    return '<button type="button" class="lc" id="card-' + (i + 1) + '" data-n="' + (i + 1) + '" aria-label="' + esc(S.cardWord + ' ' + (i + 1)) + '">' + img + '<span class="num">' + (i + 1) + '</span>' + badge + '<div class="body"><div class="kind">' + esc(kindLabel(c)) + '</div><div class="price">' + esc(c.price_on_application ? S.poa : c.price_text) + '</div><div class="meta">' + esc(c.place || '') + '</div><div class="meta">' + esc(meta) + '</div><div class="meta">' + esc(c.ref || '') + '</div><div class="go">' + esc(S.details) + ' &rarr;</div></div></button>';
  }).join('');
  resultsStatus.textContent = cards.length ? '' : S.noResults;
  $('tap-hint').hidden = !cards.length;
  $('fo-note').style.display = cards.some((c) => c.found_online) ? 'block' : 'none';
}
cardsEl.addEventListener('click', (e) => {
  const el = e.target.closest('.lc');
  if (el) openCard(Number(el.dataset.n), 'tap').catch(() => {});
});
async function search(criteria) {
  resultsStatus.textContent = S.searching;
  lastCriteria = criteria || null;
  const t0 = performance.now();
  const r = await fetch('/api/emma/search', { method: 'POST', headers: { 'Content-Type': 'application/json', ...AUTH }, body: JSON.stringify({ criteria }) });
  const j = await r.json().catch(() => ({}));
  M.toolMs.push(Math.round(performance.now() - t0));
  M.searches.push({ criteria, total: j.total, refs: (j.cards || []).map((c) => c.ref) });
  savedUrl = j.saved_search_url || '';
  if (Array.isArray(j.cards)) {
    renderCards(j.cards);
    LOG.cards_shown.push({ ids: j.cards.map((c) => c.id), origins: j.cards.map((c) => c.origin || '').join(','), t: since() });
    if (j.phone_url) { phoneSearch = j.phone_url; phoneGo(j.phone_url, { scroll: 'results' }); }
  } else resultsStatus.textContent = S.noResults;
  const out = j.tool_result || { error: { message: 'The search did not answer.' } };
  out.__total = j.total;
  return out;
}

// The phone: the real makaug.com pages in a same-origin frame. Emma's search
// first (our agents' listings first, as on her cards), then the listing she
// opens, scrolled down slowly like a visitor reading it.
const frame = $('phone-frame'), phoneUrl = $('phone-url'), phoneBack = $('phone-back'), phoneEmpty = $('phone-empty'), pill = $('phone-pill');
let phoneSearch = '', phonePath = '', scrollJob = 0;
// The site's full-screen campaign splash (with sound) must not play inside the
// phone during a call: mark it seen for this tab (same origin, same session
// storage) and hide any overlay the frame still draws.
try { sessionStorage.setItem('makaug.tribute.chameleone.v1', '1'); } catch (_e) {}
const ease = (p) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
function phoneGo(path, { scroll = false } = {}) {
  if (!path || path.charAt(0) !== '/') return;
  phonePath = path; scrollJob += 1;
  phoneEmpty.hidden = true;
  phoneUrl.textContent = 'makaug.com' + path;
  phoneBack.hidden = !phoneSearch || path === phoneSearch;
  pill.classList.add('on');
  frame.dataset.scroll = scroll === 'results' ? 'results' : scroll ? '1' : '';
  frame.src = path;
}
function openSheet(on) { document.body.classList.toggle('sheet-open', Boolean(on)); }
frame.addEventListener('load', () => {
  let d;
  try { d = frame.contentDocument; } catch (_e) { return; }
  if (!d || !d.documentElement || frame.src === 'about:blank') return;
  try {
    const st = d.createElement('style');
    st.textContent = '[id^="tribute-takeover"],[class^="tribute-takeover"],[class*="whatsapp-float"],[id*="whatsapp-float"],[class*="cookie-banner"],[id*="cookie-banner"],[class*="install-prompt"]{display:none!important}'
      + (HIDE_CHROME ? 'body>header,header.site-header,#site-header,footer,.site-footer{display:none!important}' : '');
    d.head.appendChild(st);
  } catch (_e) { /* the page still shows */ }
  if (frame.dataset.scroll === '1') autoScroll(d);
  if (frame.dataset.scroll === 'results') toResults(d);
});
// Search page: bring the result cards (agents' first) to the top of the phone
// once the page has drawn them; checked again as the page refines its search.
function toResults(d) {
  const job = ++scrollJob;
  const stop = () => { if (job === scrollJob) scrollJob += 1; };
  ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach((ev) => d.addEventListener(ev, stop, { once: true, passive: true }));
  [2500, 5000, 8000].forEach((ms) => setTimeout(() => {
    if (job !== scrollJob) return;
    try {
      const grid = d.querySelector('#rent-grid,#sale-grid,#land-grid,#commercial-grid,#student-grid,[id$="-grid"]');
      if (!grid || !grid.children.length) return;
      const el = d.scrollingElement || d.documentElement;
      el.scrollTo({ top: Math.max(0, grid.getBoundingClientRect().top + el.scrollTop - 10), behavior: 'smooth' });
    } catch (_e) { /* left at the top */ }
  }, ms));
}
function autoScroll(d) {
  const job = ++scrollJob;
  const stop = () => { if (job === scrollJob) scrollJob += 1; };
  ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach((ev) => d.addEventListener(ev, stop, { once: true, passive: true }));
  const begin = performance.now() + 2000, dur = 20000;
  const step = (now) => {
    if (job !== scrollJob) return;
    try {
      const el = d.scrollingElement || d.documentElement;
      const max = Math.max(0, el.scrollHeight - el.clientHeight);
      if (now >= begin) {
        const p = Math.min(1, (now - begin) / dur);
        // Down through the photos, price and description; not into the footer.
        el.scrollTop = Math.round(Math.min(max * 0.6, 2600) * ease(p));
        if (p >= 1) return;
      }
      requestAnimationFrame(step);
    } catch (_e) { /* left as it is */ }
  };
  requestAnimationFrame(step);
}
phoneBack.addEventListener('click', () => { if (phoneSearch) phoneGo(phoneSearch, { scroll: 'results' }); });
pill.addEventListener('click', () => openSheet(true));
$('phone-close').addEventListener('click', () => openSheet(false));

const detailEl = $('detail');
function closeDetail() { detailEl.classList.remove('open'); detailEl.innerHTML = ''; document.querySelectorAll('.lc.flash').forEach((el) => el.classList.remove('flash')); }
function flash(n) { document.querySelectorAll('.lc.flash').forEach((el) => el.classList.remove('flash')); const el = $('card-' + n); if (el) el.classList.add('flash'); }
function renderDetail(d) {
  const rows = [
    [S.price, d.price_on_application ? S.poa : d.price_text],
    [S.propertyType, [kindLabel(d), d.property_type].filter(Boolean).join(' · ')],
    [S.area, d.place],
    [S.bedrooms, d.bedrooms],
    [S.bathrooms, d.bathrooms],
    [S.agent, d.found_online ? S.foundOnline : (d.agent || '')]
  ].filter((row) => row[1]);
  const photos = (d.images || []).map((u) => '<img src="' + esc(u) + '" alt="" loading="lazy" referrerpolicy="no-referrer">').join('');
  detailEl.innerHTML = '<div class="dhead"><b id="detail-title">' + esc(S.cardWord + ' ' + d.card_number + ' · ' + S.details) + '</b><button type="button" class="dclose">' + esc(S.close) + '</button></div>'
    + (photos ? '<div class="photos">' + photos + '</div>' : '')
    + '<div class="dbody"><h3>' + esc(d.title || '') + '</h3><div class="dprice">' + esc(d.price_on_application ? S.poa : d.price_text) + '</div>'
    + '<dl>' + rows.map((row) => '<dt>' + esc(row[0]) + '</dt><dd>' + esc(row[1]) + '</dd>').join('') + '</dl>'
    + (d.description ? '<p class="ddesc"><b>' + esc(S.description) + ':</b> ' + esc(d.description) + '</p>' : '')
    + (d.found_online ? '<p class="dfo">' + esc(S.foundOnlineNote) + '</p>' : '')
    + '<a class="dlink" href="' + esc(d.url) + '" target="_blank" rel="noopener">' + esc(S.openFull) + ' &rarr;</a></div>';
  detailEl.classList.add('open');
  detailEl.querySelector('.dclose').addEventListener('click', closeDetail);
  if (window.innerWidth < 900) detailEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
let lastOpen = { n: 0, at: 0 };
async function openCard(n, via) {
  const card = shown[n - 1];
  if (!card) return { error: { message: (shown.length ? 'There is no card ' + n + ' on the screen. The cards are numbered 1 to ' + shown.length + '. Ask which one they mean.' : 'There are no cards on the screen yet. Search first.') } };
  const again = lastOpen.n === n && performance.now() - lastOpen.at < 15000 && detailEl.classList.contains('open');
  lastOpen = { n, at: performance.now() };
  flash(n);
  detailEl.classList.add('open');
  detailEl.innerHTML = '<div class="dbody">' + esc(S.opening) + '</div>';
  const r = await fetch('/api/emma/listing', { method: 'POST', headers: { 'Content-Type': 'application/json', ...AUTH }, body: JSON.stringify({ card_number: n, card: { id: card.id, source: card.source } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.detail) {
    detailEl.innerHTML = '<div class="dbody">' + esc(S.detailError) + '</div>';
    LOG.card_opens.push({ n, id: card.id, via: via || 'tool', ok: false, t: since() }); logSoon();
    return j.tool_result || { error: { message: 'The listing did not open.' } };
  }
  renderDetail(j.detail);
  LOG.card_opens.push({ n, id: card.id, via: via || 'tool', ok: true, t: since() }); logSoon();
  const page = j.page_url || '';
  if (page && !(again && phonePath === page)) phoneGo(page, { scroll: true });
  if (page && via !== 'tap') openSheet(true);
  return j.tool_result;
}

// The backend fills tool arguments in from the conversation, so they are read
// loosely: arguments, else argumentsJson; card_number as 6, "6", "six",
// "the sixth one" or "the last one".
function argsOf(call) {
  if (call && call.arguments && typeof call.arguments === 'object') return call.arguments;
  try { const o = JSON.parse((call && call.argumentsJson) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (_e) { return {}; }
}
function cardFromCall(call) {
  const a = argsOf(call), max = shown.length;
  return cardNumberFrom(a.card_number, max) || cardNumberFrom(a.which, max) || cardNumberFrom(a.card, max) || cardNumberFrom(a.number, max)
    || (voiceAsk && performance.now() - voiceAsk.at < 20000 ? voiceAsk.n : 0);
}
let voiceAsk = null, lastToolOpenAt = 0;
conversation.onToolCall(async (call) => {
  let out;
  const t0 = performance.now();
  const entry = { name: call.name, args: argsOf(call), ok: false, ms: 0, t: since() };
  try {
    if (call.name === 'search_listings') {
      out = await search(entry.args);
      entry.results = Number(out && out.__total) || 0;
      if (out) delete out.__total;
    } else if (call.name === 'open_listing') {
      lastToolOpenAt = performance.now();
      const n = cardFromCall(call);
      entry.card = n;
      out = await openCard(n, 'tool');
    } else out = { error: { message: 'Unknown tool' } };
    entry.ok = !(out && out.error);
  } catch (_e) { out = { error: { message: 'That did not work. Say so and offer to try again.' } }; }
  entry.ms = Math.round(performance.now() - t0);
  LOG.tool_calls.push(entry); logSoon();
  try { await conversation.sendToolResult(call.callId, out); } catch (_e) {}
});

// Safety net: if the visitor says "open six" (or "the last one") and Emma does
// not call open_listing within a moment, the page opens the card itself and
// gives Emma its say lines.
function maybeOpenFromVoice(text) {
  const n = openRequestIn(text, shown.length);
  if (!n) return;
  const asked = performance.now();
  voiceAsk = { n, at: asked };
  setTimeout(async () => {
    if (!started || lastToolOpenAt >= asked) return;
    const out = await openCard(n, 'voice').catch(() => null);
    if (!out || out.error || !started) return;
    const lines = (out.say || []).join(' ');
    const note = 'Card ' + n + ' is now open on the visitor screen. Describe it in two or three short sentences using only these lines: ' + lines;
    try {
      if (emmaSpeaking) await conversation.sendInterfaceEvent({ type: 'session.thinking.append', delegation_id: null, content: note.slice(0, 1900) });
      else await conversation.sendInterfaceEvent({ type: 'response.create', response: { instructions: note.slice(0, 1900) } });
    } catch (_e) { /* the card is open on screen either way */ }
  }, 2600);
}

const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
// Emma always speaks first. v3 waited for both session.started and
// avatar-presented and sent the request once, without checking it worked; now
// it goes as soon as the call has started and the face is up (or 2.5 s after
// the start at the latest), and is sent again if she is still silent 5 s later.
function sendGreeting() {
  LOG.greeted = true;
  const ask = { type: 'response.create', response: { instructions: 'Greet the visitor now, warmly, before anything else, in one breath. Say: ' + GREETING_EN + ' Then stop and let them answer.' } };
  Promise.resolve().then(() => conversation.sendInterfaceEvent(ask)).catch(() => { LOG.notices.push({ type: 'greeting_failed', code: '', t: since() }); });
}
function greet() {
  if (greeted || !started) return;
  greeted = true;
  $('greet-line').classList.add('on');
  sendGreeting();
  greetTimer = setTimeout(() => { if (started && !emmaSpoke && !userSpoke) { LOG.notices.push({ type: 'greeting_retry', code: '', t: since() }); sendGreeting(); } }, 5000);
}
conversation.onInterfaceEvent((event) => {
  if (event.type === 'session.started') {
    started = true; M.startedAt = performance.now(); LOG.startedAt = performance.now(); setTyping(true);
    if (presented) greet(); else setTimeout(greet, 2500);
  }
  if (typeof event.type === 'string' && event.type.indexOf('session.input_transcript') === 0) { userSpoke = true; stopIdle(); }
  if (event.type === 'session.input_transcript.done') {
    lastUserDone = performance.now(); waitingReply = true; userSpoke = true;
    const text = String(event.transcript || event.text || '').trim();
    if (text) {
      const last = LOG.transcript[LOG.transcript.length - 1];
      if (event.replaces_event_id && last && last.role === 'user') last.text = text;
      else LOG.transcript.push({ role: 'user', text, t: since() });
      logSoon();
      maybeOpenFromVoice(text);
    }
  }
  if (event.type === 'session.closed') providerReason = String(event.reason || '');
  if (event.type === 'error' || event.type === 'info') { LOG.notices.push({ type: event.type, code: String((event.error && event.error.code) || event.code || ''), t: since() }); logSoon(); }
  if (event.type === 'session.output_transcript.delta') {
    emmaSpeaking = true; emmaSpoke = true;
    emmaTurn += String(event.delta || '');
    if (waitingReply && lastUserDone) { M.replyGapsMs.push(Math.round(performance.now() - lastUserDone)); waitingReply = false; }
    captions.textContent += String(event.delta || '');
    const m = /card (\\d|one|two|three|four|five|six)\\b/i.exec(captions.textContent.slice(-40));
    if (m) flash(WORDS[m[1].toLowerCase()] || Number(m[1]));
  }
  if (event.type === 'session.output_audio.done') {
    captions.textContent = ''; emmaSpeaking = false; endEmmaTurn();
    // If the visitor says nothing for IDLE_SECONDS after the greeting, the call ends so no credits are wasted.
    if (!userSpoke && !idleTimer && running) idleTimer = setTimeout(() => { if (!userSpoke && running) endCall('idle'); }, IDLE_SECONDS * 1000);
  }
});
conversation.onChange((event) => {
  if (event.type === 'tracks-changed') {
    if (conversation.avatar.videoTrack) conversation.avatar.videoTrack.attach(video);
    if (conversation.avatar.audioTrack) conversation.avatar.audioTrack.attach(audio);
  }
  if (event.type === 'avatar-presented') {
    presented = true; M.presentedAt = performance.now(); M.ttfvMs = Math.round(M.presentedAt - M.clickAt);
    placeholder.hidden = true; say(S.live); left = MAX; paint(); startTimer(); if (started) greet();
  }
  if (event.type === 'time-remaining' && typeof event.secondsRemaining === 'number') { left = Math.round(event.secondsRemaining); paint(); }
  if (event.type === 'session-ended') { const timedOut = started && left <= 3; reset(timedOut ? S.timeUp : S.ended); if (timedOut) showFallback('timeup', 0); }
});

// Busy or out of credits: a friendly note, then search without a call, the
// site's own search and WhatsApp. Try again unlocks after the wait the server gives.
let retryTimer = null;
function showFallback(kind, waitSeconds) {
  const box = $('fallback'), retry = $('fb-retry');
  $('fb-title').textContent = kind === 'credits' ? S.creditsTitle : kind === 'busy' ? S.busyTitle : kind === 'limit' ? S.limit : kind === 'visitor' ? S.visitorLimit : kind === 'idle' ? S.idleEnded : kind === 'timeup' ? S.timeUp : S.unavailable;
  const wa = $('fb-wa');
  if (WA) { wa.href = WA; wa.hidden = false; } else wa.hidden = true;
  box.hidden = false; $('quick').hidden = false;
  clearInterval(retryTimer);
  retry.hidden = ['credits', 'visitor', 'idle', 'timeup'].includes(kind);
  let wait = kind === 'busy' ? Math.max(0, Math.min(300, Number(waitSeconds) || 60)) : 0;
  const tick = () => { retry.disabled = wait > 0; retry.textContent = S.tryAgain + (wait > 0 ? ' (' + wait + ')' : ''); if (wait <= 0) clearInterval(retryTimer); wait -= 1; };
  tick(); if (wait > 0) retryTimer = setInterval(tick, 1000);
}
function hideFallback() { $('fallback').hidden = true; clearInterval(retryTimer); }
$('fb-retry').addEventListener('click', () => { hideFallback(); startBtn.click(); });
$('quickform').addEventListener('submit', (e) => {
  e.preventDefault();
  const place = $('q-area').value.trim(), budget = Number(String($('q-budget').value).replace(/[^0-9]/g, '')) || 0;
  const criteria = { purpose: $('q-purpose').value, category: $('q-kind').value };
  if (place) { if (/\\broad\\b/i.test(place)) criteria.road = place; else criteria.area = place; }
  if (budget) criteria.budget_max = budget;
  search(criteria).catch(() => { resultsStatus.textContent = S.noResults; });
});
function refusalKind(error) {
  if (error instanceof SessionRefused) return error.code === 'busy' ? 'busy' : error.code === 'credits_spent' ? 'credits' : error.code === 'visitor_limit' ? 'visitor' : error.code === 'rate_limited' ? 'limit' : 'unavailable';
  if (error instanceof ActiveSessionError) return 'busy';
  if (error instanceof ApiError && error.code === 'credits_spent') return 'credits';
  if (error instanceof ApiError && [409, 429, 503].includes(error.status)) return 'busy';
  return 'unavailable';
}
startBtn.addEventListener('click', async () => {
  startBtn.disabled = true; endBtn.disabled = false; captions.textContent = ''; running = true;
  hideFallback();
  M.clickAt = performance.now();
  say(S.connecting);
  // Unlock audio inside the tap, so phones play Emma's first words.
  try { audio.muted = false; const p = audio.play(); if (p && p.catch) p.catch(() => {}); } catch (_e) {}
  try {
    await conversation.connect();
    if (cameraWanted) showSelf();
  } catch (error) {
    if (error instanceof MediaAccessError) { reset(S.mic, true, 'error'); return; }
    const kind = refusalKind(error);
    const msg = kind === 'busy' ? S.busy : kind === 'credits' ? S.credits : kind === 'limit' ? S.limit : kind === 'visitor' ? S.visitorLimit : S.unavailable;
    reset(msg, true, kind === 'credits' ? 'out_of_credits' : kind === 'busy' ? 'busy' : 'error');
    if (kind === 'credits') fetch('/api/emma/report', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', ...AUTH }, body: JSON.stringify({ reason: 'out_of_credits' }) }).catch(() => {});
    showFallback(kind, error && error.retry);
  }
});
endBtn.addEventListener('click', () => { endCall('closed'); });
window.addEventListener('pagehide', () => { if (LOG.key && !LOG.sent) { LOG.endReason = ourReason || 'closed'; endEmmaTurn(); sendLog(true); } if (running) { try { conversation.disconnect(); } catch (_e) {} } });

$('typeform').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('typed').value.trim();
  if (!text) return;
  // A number or email typed here is saved on our side and never sent into the
  // call (the voice must not read it back). Emma is only told it was saved.
  const contact = contactIn(text);
  if (contact) { $('typed').value = ''; LOG.transcript.push({ role: 'user', text: '[typed contact details, saved on the lead]', t: since() }); saveContact(contact, 'chat').catch(() => {}); return; }
  if (!started) return;
  userSpoke = true; stopIdle();
  $('typed').value = '';
  LOG.transcript.push({ role: 'user', text: '[typed] ' + text, t: since() }); logSoon(); maybeOpenFromVoice(text);
  lastUserDone = performance.now(); waitingReply = true;
  conversation.sendInterfaceEvent({ type: 'response.item.create', item: { type: 'message', role: 'user', content: text } });
  conversation.sendInterfaceEvent({ type: 'response.create' });
});

function contactIn(text) {
  const email = (/[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}/.exec(text) || [''])[0];
  const digits = text.replace(/[^\\d+]/g, '');
  const phone = /\\+?\\d[\\d\\s().-]{7,}\\d/.test(text) && digits.replace(/\\D/g, '').length >= 9 ? (/\\+?\\d[\\d\\s().-]{7,}\\d/.exec(text) || [''])[0] : '';
  return email || phone ? { email, phone } : null;
}
async function saveContact({ email, phone, name }, via) {
  const out = $('send-status'), wa = $('wa'), saved = $('saved-link');
  out.textContent = ''; wa.style.display = 'none'; saved.style.display = 'none';
  const body = { log_key: LOG.key || undefined, name: name || '', email, phone, via, criteria: lastCriteria, listing_ids: shown.filter((c) => c.source !== 'stay').map((c) => c.id), stay_ids: shown.filter((c) => c.source === 'stay').map((c) => c.id) };
  const r = await fetch('/api/emma/send', { method: 'POST', headers: { 'Content-Type': 'application/json', ...AUTH }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { out.textContent = j.error && !shown.length && !lastCriteria ? S.needCards : S.sendError; return false; }
  const parts = [S.contactSaved];
  if (j.email_requested && !j.emailed) parts.push(S.emailFailed);
  if (j.email_requested && j.emailed) parts.push(S.emailed);
  if (j.whatsapp_saved) { parts.push(S.waSaved); const link = j.whatsapp_hello || WA; if (link) { wa.href = link; wa.style.display = 'block'; } }
  if (j.saved_search_url) { saved.href = j.saved_search_url; saved.style.display = 'block'; }
  out.textContent = parts.join(' ');
  if (started) {
    const how = j.whatsapp_saved && j.email_requested ? 'their WhatsApp number and email' : j.whatsapp_saved ? 'their WhatsApp number' : 'their email';
    const extra = j.whatsapp_saved ? ' Then remind them to tap the green button on the screen to send Hi to makaug on WhatsApp, so we can send it there.' : '';
    try { conversation.sendInterfaceEvent({ type: 'response.create', response: { instructions: 'The visitor just typed ' + how + ' on the screen and it was saved. Say: Got it, your details are received, we will send this over to you, with a link to this search.' + extra + ' Do not repeat the number or the email.' } }); } catch (_e) {}
  }
  return true;
}
function showSelf() {
  try { const tr = conversation.user.videoTrack; if (tr) { tr.attach(selfview); selfview.style.display = 'block'; } } catch (_e) {}
}
camBtn.addEventListener('click', async () => {
  cameraWanted = !cameraWanted;
  camBtn.textContent = cameraWanted ? S.cameraOff : S.cameraOn;
  camBtn.setAttribute('aria-pressed', String(cameraWanted));
  if (!running || !started) return;
  try {
    if (cameraWanted) { await conversation.user.enableVideo(); showSelf(); }
    else { await conversation.user.disableVideo(); selfview.style.display = 'none'; }
  } catch (_e) {}
});

$('sendform').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, out = $('send-status');
  const email = f.email.value.trim(), phone = f.phone.value.trim();
  if (!email && !phone) { out.textContent = S.needContact; return; }
  if (!shown.length && !lastCriteria) { out.textContent = S.needCards; return; }
  $('send').disabled = true;
  try { await saveContact({ email, phone, name: f.name.value }, 'form'); } catch (_err) { out.textContent = S.sendError; }
  $('send').disabled = false;
});
window.__emmaTest = { renderCards, openCard, search, saveContact, showFallback, phoneGo, maybeOpenFromVoice, cardFromCall, LOG, logPayload };
</script>
</body>
</html>`;
}

module.exports = { OWN, PHRASES, SDK_PATH, emmaEnglishOnly, renderEmmaTestPage };
