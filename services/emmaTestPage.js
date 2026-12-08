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
  micMute: 'Mute my microphone',
  micUnmute: 'Unmute my microphone',
  camShort: 'Camera',
  you: 'You',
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
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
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
[hidden]{display:none!important}
html,body{height:100%;margin:0;overflow:hidden;overscroll-behavior:none}
body{background:var(--bg);color:var(--ink);font-family:"Plus Jakarta Sans","Noto Sans Ethiopic","Noto Naskh Arabic",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.4;-webkit-text-size-adjust:100%}
/* One frame: the whole call (Emma, you, what she shows, the controls) is a single screen that never scrolls; only the stream inside it does. */
#app{height:100vh;height:100dvh;display:flex;flex-direction:column;padding-top:env(safe-area-inset-top);padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right);overflow:hidden}
header{background:var(--green);color:#fff;flex:0 0 auto}
.bar{padding:6px 12px;display:flex;gap:10px;align-items:center;justify-content:space-between;min-height:44px}
.brand{font-weight:800;font-size:22px;letter-spacing:-.5px;color:#fff;text-decoration:none}
.brand span{color:var(--gold)}
.langs{display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;min-width:0}
.langs::-webkit-scrollbar{display:none}
.langs a{color:#dcfce7;text-decoration:none;font-size:12px;font-weight:700;padding:4px 8px;border-radius:999px;border:1px solid transparent;white-space:nowrap}
.langs a[aria-current="true"]{background:var(--green-dark);border-color:#86efac;color:#fff}
.bartitle{display:none;font-weight:800;font-size:15px;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.leave{display:none;background:rgba(255,255,255,.16);color:#fff;border-radius:999px;width:36px;height:36px;padding:0;align-items:center;justify-content:center}
body.embed #app{padding:0}
body.embed .controls{padding-bottom:8px}
body.embed .langs{display:none}
body.embed .bartitle{display:block}
body.embed .leave{display:flex}
#main{flex:1 1 auto;min-height:0;position:relative;overflow:hidden;display:grid;gap:10px;padding:10px 12px 8px;grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr)}
/* Emma's column: before the call the intro and a big Emma; during the call a small corner tile with what she says beside it. */
#vcol{grid-column:1;grid-row:1;min-height:0;display:flex;flex-direction:column;gap:8px;overflow:hidden}
.intro-box .ai{display:inline-block;background:var(--gold);color:#3b2a00;font-weight:800;font-size:12px;padding:4px 10px;border-radius:999px;margin-bottom:6px}
h1{font-size:21px;margin:0 0 4px;letter-spacing:-.5px;line-height:1.2}
.intro{color:var(--muted);margin:0;font-size:13.5px}
.tiles{position:relative;flex:1 1 auto;min-height:150px}
.tile{position:absolute;overflow:hidden;background:#0b1f16;border-radius:18px}
.tile video{width:100%;height:100%;object-fit:cover;display:block;background:#0b1f16}
.tile.emma{inset:0}
.tile .tag{position:absolute;bottom:6px;inset-inline-start:8px;font-size:11px;font-weight:800;color:#fff;background:rgba(0,0,0,.45);border-radius:999px;padding:2px 8px;pointer-events:none}
.tile.me{display:none;bottom:10px;inset-inline-end:10px;width:92px;height:122px;border-radius:14px;border:2px solid #fff;box-shadow:0 4px 14px rgba(0,0,0,.35);z-index:2}
.tile.me.on{display:block}
.tile.me video{transform:scaleX(-1)}
.placeholder{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;color:#dcfce7;text-align:center;padding:16px;background:linear-gradient(160deg,#15603f,#0b1f16)}
.placeholder b{font-size:44px;letter-spacing:-1px;line-height:1}
.placeholder[hidden]{display:none}
.say{min-width:0}
#status{min-height:1.4em;margin:0;color:var(--muted);font-size:13px}
#status.err{color:var(--red);font-weight:700}
.cap{font-size:13px;color:var(--muted);margin:4px 0 0}
.cap b{color:var(--ink)}
.cap .txt{display:block;color:var(--ink)}
.cap:has(.txt:empty){display:none}
.notes{display:flex;flex-direction:column;gap:4px}
.notice,.privacy,.cam-notice{font-size:11.5px;color:var(--muted);margin:0}
button{font:inherit;font-weight:800;font-size:16px;border:0;border-radius:14px;padding:12px 16px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px}
button:disabled{opacity:.5;cursor:default}
button svg{width:22px;height:22px;flex:0 0 auto}
/* The controls stay on screen at the bottom of the frame: time left, microphone, camera, end or close. */
.controls{flex:0 0 auto;display:flex;gap:8px;align-items:center;padding:8px 12px max(8px,env(safe-area-inset-bottom));background:#fff;border-top:1px solid var(--line)}
.timer{font-weight:800;font-variant-numeric:tabular-nums;line-height:1;min-width:52px}
.timer small{display:none;font-size:10px;font-weight:700;color:var(--muted);margin-bottom:2px}
.timer span{font-size:22px}
.timer.low{color:var(--red)}
.timer.low span{animation:blink 1s steps(2,start) infinite}
@keyframes blink{50%{opacity:.45}}
.ic{width:48px;height:48px;padding:0;background:#fff;color:var(--green);border:2px solid var(--green);border-radius:50%;flex:0 0 auto}
.ic[aria-pressed="true"]{background:var(--green);color:#fff}
#mic{display:none}
#mic[aria-pressed="true"]{background:var(--red);border-color:var(--red)}
#camera .lbl{display:none}
#start{background:var(--green);color:#fff;flex:1 1 auto;min-height:48px}
#end{background:var(--red);color:#fff;flex:1 1 auto;min-height:48px;display:none;font-size:15px}
#app.call #end{display:inline-flex}
#app.call.live #start{display:none}
#app.call:not(.live) #start{flex:0 0 auto;font-size:14px;padding:12px 14px}
#app.live #mic{display:inline-flex}
#app:not(.call):not(.live) .controls{gap:10px}
#app:not(.call) #camera{width:auto;border-radius:14px;padding:0 12px;font-size:13px}
#app:not(.call) #camera .lbl{display:inline}
/* Stream: everything Emma talks about lands here, newest in view. */
#stream-col{grid-column:1;grid-row:1;display:none;min-height:0;flex-direction:column;gap:8px}
#app.call #stream-col{display:flex}
#stream{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;display:flex;flex-direction:column;gap:10px;padding-bottom:6px;scroll-behavior:smooth}
.type{display:none;gap:8px;flex:0 0 auto}
#app.call .type{display:flex}
.type input{flex:1;min-width:0}
.type button{background:var(--green);color:#fff;font-size:14px;padding:10px 14px;border-radius:12px}
.card{background:#fff;border:1px solid var(--line);border-radius:16px;padding:12px 14px}
.card h2{font-size:16px;margin:0 0 6px}
.card p.help{margin:0 0 8px;color:var(--muted);font-size:13px}
.rhead{display:flex;align-items:center;justify-content:space-between;gap:8px}
#results-status{font-size:14px;color:var(--muted);margin:0 0 8px}
#results-status:empty{display:none}
.grid{display:flex;flex-direction:column;gap:8px}
.lc{border:1px solid var(--line);border-radius:14px;overflow:hidden;background:#fff;display:flex;flex-direction:row;text-decoration:none;color:inherit;position:relative;cursor:pointer;font:inherit;text-align:start;padding:0;min-height:80px}
.lc img,.lc .noimg{width:104px;height:88px;flex:0 0 104px;object-fit:cover;background:#e4ece8;display:block;align-self:stretch}
.lc .noimg{background:linear-gradient(160deg,#e4ece8,#cfdcd5)}
.lc .num{position:absolute;top:6px;inset-inline-start:6px;background:var(--green);color:#fff;font-weight:800;font-size:14px;border-radius:999px;width:28px;height:28px;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.3)}
.lc .body{padding:7px 10px;display:flex;flex-direction:column;gap:1px;flex:1;min-width:0}
.lc .kind{font-size:11px;font-weight:800;color:var(--green);text-transform:uppercase;letter-spacing:.3px}
.lc .price{font-weight:800;font-size:15px}
.lc .meta{font-size:12.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lc .meta:nth-last-child(2){display:none}
.lc .go{display:none;margin-top:auto;padding-top:6px;font-size:13px;font-weight:800;color:var(--green)}
.lc .badge{position:absolute;bottom:6px;inset-inline-end:6px;font-size:10px;font-weight:800;border-radius:999px;padding:2px 7px;background:#fff;color:var(--green);border:1px solid var(--line)}
.lc .badge.fo{background:#fff4d6;color:#7a4b00;border-color:#f5c451}
.lc.flash{outline:3px solid var(--gold)}
label{display:block;font-weight:700;font-size:13px;margin:8px 0 4px}
input{width:100%;font:inherit;font-size:16px;padding:11px;border:1px solid var(--line);border-radius:10px;background:#fff}
select{width:100%;font:inherit;font-size:16px;padding:10px;border:1px solid var(--line);border-radius:10px;background:#fff}
#send{background:var(--green);color:#fff;width:100%;margin-top:12px}
#send-status{margin:8px 0 0;font-size:14px}
#wa{display:none;margin-top:8px;background:#1f8f4e;color:#fff;text-decoration:none;font-weight:800;border-radius:12px;padding:12px 16px;text-align:center}
#saved-link{display:none;margin-top:8px;font-weight:800;color:var(--green)}
#fo-note{display:none;margin:10px 0 0;font-size:13px;background:#fff8e6;border:1px solid #f5d27a;border-radius:12px;padding:8px 10px;color:#5c3d00}
#tap-hint{font-size:12px;color:var(--muted);margin:6px 0 0}
#detail{display:none;margin-top:12px;border:2px solid var(--green);border-radius:16px;overflow:hidden;background:#fff}
#detail.open{display:block}
#detail .dhead{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;background:var(--green);color:#fff}
#detail .dhead b{font-size:15px}
#detail .dclose{background:#fff;color:var(--green);font-size:13px;padding:6px 12px;border-radius:999px}
#detail .photos{display:flex;gap:6px;overflow-x:auto;scroll-snap-type:x mandatory;background:#e4ece8}
#detail .photos img{height:190px;width:auto;max-width:92%;object-fit:cover;scroll-snap-align:start;flex:0 0 auto}
#detail .dbody{padding:10px 14px 12px}
#detail h3{margin:0 0 4px;font-size:17px}
#detail .dprice{font-size:20px;font-weight:800;margin:2px 0 8px}
#detail dl{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:0 0 10px;font-size:14px}
#detail dt{color:var(--muted);font-weight:700}
#detail dd{margin:0}
#detail .ddesc{font-size:14px;color:#2d3b34;white-space:pre-line;margin:0 0 10px;max-height:9.5em;overflow:auto}
#detail .dfo{font-size:13px;background:#fff8e6;border:1px solid #f5d27a;border-radius:10px;padding:8px 10px;color:#5c3d00;margin:0 0 10px}
#detail .dsee{display:flex;width:100%;background:#fff;color:var(--green);border:2px solid var(--green);margin:0 0 8px;font-size:14px;padding:10px}
#detail .dlink{display:block;text-align:center;background:var(--green);color:#fff;font-weight:800;text-decoration:none;border-radius:12px;padding:11px}
/* The real makaug.com page: a panel beside the stream on wide screens, a sheet over the stream (Emma stays in view) on phones. */
.phonewrap{grid-row:1;grid-column:1;z-index:30;min-height:0;display:flex;flex-direction:column;background:#fff;border-radius:18px;box-shadow:0 -8px 30px rgba(0,0,0,.25);padding:8px 8px 0;transform:translateY(110%);visibility:hidden;transition:transform .28s ease,visibility 0s .28s}
body.sheet-open .phonewrap{transform:none;visibility:visible;transition:transform .28s ease}
.phonehead{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 6px}
.phonehead b{font-size:14px}
.phonehead .live{display:inline-block;width:8px;height:8px;border-radius:50%;background:#22c55e;margin-inline-end:6px;box-shadow:0 0 0 3px #dcfce7}
#phone-close{background:#fff;color:var(--green);border:1px solid var(--line);font-size:13px;padding:6px 12px;border-radius:999px}
.phone{flex:1;min-height:0;display:flex}
.phone .notch{display:none}
.screen{background:#fff;overflow:hidden;flex:1;display:flex;flex-direction:column;position:relative;border:1px solid var(--line);border-radius:14px;margin-bottom:8px}
.urlbar{flex:0 0 auto;padding:8px 12px;background:#f2f4f3;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:6px;font-size:12px;color:#334}
#phone-url{flex:1;min-width:0;background:#fff;border:1px solid var(--line);border-radius:10px;padding:6px 10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;direction:ltr;text-align:center}
#phone-back{background:var(--green);color:#fff;font-size:12px;padding:6px 10px;border-radius:10px;white-space:nowrap}
#phone-frame{flex:1;width:100%;border:0;background:#fff;display:block}
.phone-empty{position:absolute;inset:44px 0 0 0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;text-align:center;padding:24px;color:var(--muted);background:#fff}
.phone-empty b{font-size:30px;color:var(--green);letter-spacing:-.5px}
.phone-empty b span{color:#c99a16}
.phone-empty[hidden]{display:none}
.phonehint{display:none}
#phone-pill{display:none;background:var(--green);color:#fff;border-radius:999px;padding:7px 12px;font-size:13px;white-space:nowrap}
#phone-pill.on{display:inline-flex}
body.sheet-open #phone-pill{display:none}
.fallback{border:2px solid var(--gold);background:#fffaf0;border-radius:16px;padding:12px}
.fallback[hidden]{display:none}
.fallback b{display:block;font-size:15px;margin-bottom:4px}
.fallback p{margin:0 0 10px;font-size:13.5px;color:#3d3420}
.fbtns{display:flex;flex-wrap:wrap;gap:8px}
.fbtns button,.fbtns a{font-size:14px;padding:10px 14px;border-radius:12px;font-weight:800;text-decoration:none}
#fb-retry{background:var(--green);color:#fff}
#fb-search{background:#fff;color:var(--green);border:2px solid var(--green)}
#fb-wa{background:#1f8f4e;color:#fff}
#quick[hidden]{display:none}
#quickform{display:grid;gap:8px;grid-template-columns:repeat(2,minmax(0,1fr))}
#quickform label{margin:0}
#quickform .wide{grid-column:1 / -1}
#quick-go{background:var(--green);color:#fff;grid-column:1 / -1}
#greet-line{display:none;margin:0;background:#ecfdf3;border:1px solid #bbf7d0;border-radius:14px;padding:9px 12px;font-size:14px}
#greet-line.on{display:block}
/* Phone, in a call: header away, Emma and you in the top corner, her words beside them, the stream below. */
#app.call #vcol{display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"say tiles";gap:8px;align-items:start;overflow:visible}
#app.call .intro-box,#app.call .notes{display:none}
#app.call .tiles{grid-area:tiles;flex:none;min-height:0;width:auto;height:128px;display:flex;flex-direction:row-reverse;gap:6px;align-items:flex-end;position:relative}
#app.call .tile{position:relative;inset:auto}
#app.call .tile.emma{width:96px;height:128px;border-radius:16px;border:2px solid #fff;box-shadow:0 4px 14px rgba(0,0,0,.3)}
#app.call .tile.me{display:none;position:relative;inset:auto;width:66px;height:88px}
#app.call .tile.me.on{display:block}
#app.call .placeholder b{font-size:22px}
#app.call .placeholder span{display:none}
#app.call .say{grid-area:say;max-height:128px;overflow:hidden}
#app.call .cap .txt{display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
#app.call #main{grid-template-rows:auto minmax(0,1fr)}
#app.call #stream-col{grid-row:2}
#app.call .phonewrap{grid-row:2}
#app.call header{display:none}
@media(max-width:899px){
  #app:not(.call) .tiles{max-height:36dvh}
  #app:not(.call) #main{padding-bottom:4px}
  .controls #clock{font-size:20px}
  .timer small{display:none}
}
@media(min-width:900px){
  .bar{padding:8px 16px;min-height:50px}
  #main{grid-template-columns:minmax(330px,400px) minmax(0,1fr);padding:12px 16px 10px;gap:14px}
  h1{font-size:26px}
  .intro{font-size:14.5px}
  .tile.me{width:112px;height:148px}
  .controls{padding:10px 16px;gap:12px}
  .timer small{display:block}
  #start,#end{flex:0 1 auto;min-width:200px}
  #app.call .controls{justify-content:center}
  .controls .timer{margin-inline-end:auto}
  #app.call #vcol,#vcol{display:flex;flex-direction:column;align-items:stretch;overflow:hidden}
  #app.call .intro-box{display:none}
  #app.call .notes{display:none}
  #app.call .tiles{grid-area:auto;flex:1 1 auto;display:block;min-height:150px;width:auto;height:auto}
  #app.call .tile.emma{position:absolute;inset:0;width:auto;height:auto;border:0;box-shadow:none;border-radius:18px}
  #app.call .tile.me{position:absolute;inset:auto 10px 10px auto;width:112px;height:148px;border:2px solid #fff;display:none}
  #app.call .tile.me.on{display:block}
  [dir="rtl"] #app.call .tile.me{inset:auto auto 10px 10px}
  #app.call .placeholder b{font-size:44px}
  #app.call .placeholder span{display:inline}
  #app.call .say{max-height:none}
  #app.call #main{grid-template-rows:minmax(0,1fr)}
  #app.call header{display:block}
  #stream-col{display:flex;grid-column:2}
  #app.call #stream-col{grid-row:1}
  #app.call .phonewrap{grid-row:1;grid-column:2}
  .phonewrap{grid-column:2}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px}
  .lc{flex-direction:column;min-height:0}
  .lc img,.lc .noimg{width:100%;flex:none;aspect-ratio:16/10;height:auto;align-self:auto}
  .lc .body{padding:9px 11px 11px}
  .lc .price{font-size:16px}
  .lc .meta{font-size:13px}
  .lc .meta:nth-last-child(2){display:block}
  .lc .badge{bottom:auto;top:8px}
  #detail .photos img{height:210px}
}
@media(min-width:1200px){
  #detail .dsee{display:none}
  #main{grid-template-columns:minmax(330px,380px) minmax(0,1fr) minmax(300px,350px)}
  .phonewrap{grid-column:3;grid-row:1;transform:none;visibility:visible;box-shadow:none;border:1px solid var(--line);background:#f2f4f3;border-radius:22px}
  #app.call .phonewrap{grid-column:3;grid-row:1}
  #phone-close,#phone-pill,#phone-pill.on{display:none}
  .phonehint{display:block;font-size:12px;color:var(--muted);text-align:center;margin:0 0 8px}
}
@media(max-width:380px){.lc img,.lc .noimg{width:84px;flex-basis:84px}.lc .price{font-size:14px}}
@media(max-height:620px) and (max-width:899px){
  #app:not(.call) .intro{display:none}
  #app:not(.call) .notes{display:none}
}
</style>
</head>
<body class="${embed ? 'embed' : ''}">
<div id="app">
<header><div class="bar"><a class="brand" href="/">maka<span>ug</span></a><span class="bartitle">${esc(t('title'))}</span><nav class="langs" aria-label="${esc(t('language'))}">${langLinks}</nav><button type="button" class="leave" id="leave" aria-label="${esc(t('close'))}"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div></header>
<div id="main">
<section id="vcol">
<div class="intro-box">
<div class="ai">${esc(t('aiLabel'))}</div>
<h1>${esc(t('title'))}</h1>
<p class="intro">${esc(t('intro'))}</p>
</div>
<div class="tiles" id="tiles">
<div class="tile emma" id="emma-tile">
<video id="avatar-video" autoplay playsinline></video>
<div class="placeholder" id="placeholder"><b>Emma</b><span>${esc(t('aiLabel'))}</span></div>
<span class="tag">Emma</span>
</div>
<div class="tile me" id="self-tile"><video id="selfview" autoplay playsinline muted></video><span class="tag">${esc(t('you'))}</span></div>
</div>
<audio id="avatar-audio" autoplay></audio>
<div class="say">
<p id="status" role="status" aria-live="polite"></p>
<div class="cap"><b>${esc(t('captions'))}:</b> <span class="txt" id="captions"></span></div>
</div>
<div class="notes">
<p class="cam-notice">${esc(t('cameraNotice'))}</p>
<p class="notice">${esc(t('notice'))}</p>
<p class="privacy" id="privacy">${esc(t('privacy'))}</p>
</div>
</section>
<section id="stream-col">
<div id="stream">
<p id="greet-line" lang="${lang}"><b>Emma:</b> ${esc(t('greeting'))}</p>
<div class="fallback" id="fallback" hidden role="alert">
<b id="fb-title"></b>
<p>${esc(t('fallbackHelp'))}</p>
<div class="fbtns"><button type="button" id="fb-retry">${esc(t('tryAgain'))}</button><a id="fb-search" href="/to-rent" target="_blank" rel="noopener">${esc(t('searchYourself'))}</a><a id="fb-wa" target="_blank" rel="noopener" hidden>${esc(t('waChat'))}</a></div>
</div>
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
<section class="card" id="results-box" aria-live="polite">
<div class="rhead"><h2>${esc(t('results'))}</h2><button type="button" id="phone-pill">${esc(t('phoneShow'))}</button></div>
<p id="results-status">${esc(t('resultsEmpty'))}</p>
<div class="grid" id="cards"></div>
<p id="tap-hint" hidden>${esc(t('tapHint'))}</p>
<p id="fo-note">${esc(t('foundOnlineNote'))}</p>
<section id="detail" aria-live="polite" aria-labelledby="detail-title"></section>
</section>
<section class="card" id="send-card">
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
<form class="type" id="typeform"><input id="typed" maxlength="300" autocomplete="off" disabled placeholder="${esc(t('typeLabel'))}" aria-label="${esc(t('typeHint'))}"><button type="submit" id="typesend" disabled>${esc(t('typeSend'))}</button></form>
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
</div>
<div class="controls" id="controls">
<div class="timer"><small>${esc(t('timeLeft'))}</small><span id="clock">${clock0}</span></div>
<button type="button" class="ic" id="mic" disabled aria-pressed="false" aria-label="${esc(t('micMute'))}" title="${esc(t('micMute'))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/><path id="mic-slash" d="M4 4l16 16" style="display:none"/></svg></button>
<button type="button" class="ic" id="camera" aria-pressed="false" aria-label="${esc(t('cameraOn'))}" title="${esc(t('cameraOn'))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="12" height="12" rx="2.5"/><path d="M15 10.5l6-3.5v10l-6-3.5"/><path id="cam-slash" d="M4 3l17 17"/></svg><span class="lbl">${esc(t('camShort'))}</span></button>
<button type="button" id="start">${esc(t('start'))}</button>
<button type="button" id="end" disabled><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg><span id="end-label">${esc(t('end'))}</span></button>
</div>
</div>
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
// The stream is the one scrolling area of the frame: bring the newest thing into view inside it (never scroll the page).
function toStream(el, where) {
  const box = document.getElementById('stream');
  if (!el || !box) return;
  const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
  let top = box.scrollTop;
  if (where === 'nearest') { if (r.top < b.top + 4) top += r.top - b.top - 8; else if (r.bottom > b.bottom - 4) top += r.bottom - b.bottom + 8; else return; }
  else top += r.top - b.top - 6;
  box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
}
const app = $('app'), micBtn = $('mic'), selfTile = $('self-tile'), streamEl = $('stream'), endLabel = $('end-label');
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
function setSelf(on) { selfTile.classList.toggle('on', Boolean(on)); selfview.style.display = on ? 'block' : 'none'; }
let micMuted = false;
function setMic(muted) {
  micMuted = Boolean(muted);
  micBtn.setAttribute('aria-pressed', String(micMuted));
  const label = micMuted ? S.micUnmute : S.micMute;
  micBtn.setAttribute('aria-label', label); micBtn.title = label;
  $('mic-slash').style.display = micMuted ? 'block' : 'none';
}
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
  setSelf(false); setMic(false); micBtn.disabled = true; app.classList.remove('live');
  // Inside the AI page overlay, once the call is over the end button becomes Close (the stream and the contact form stay on screen until then).
  if (EMBED) { endBtn.disabled = false; endBtn.dataset.mode = 'close'; endLabel.textContent = S.close; }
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
  if (cards.length) requestAnimationFrame(() => toStream($('results-box')));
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
function flash(n) { document.querySelectorAll('.lc.flash').forEach((el) => el.classList.remove('flash')); const el = $('card-' + n); if (el) { el.classList.add('flash'); toStream(el, 'nearest'); } }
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
    + '<button type="button" class="dsee">' + esc(S.phoneShow) + '</button>'
    + '<a class="dlink" href="' + esc(d.url) + '" target="_blank" rel="noopener">' + esc(S.openFull) + ' &rarr;</a></div>';
  detailEl.classList.add('open');
  detailEl.querySelector('.dclose').addEventListener('click', closeDetail);
  detailEl.querySelector('.dsee').addEventListener('click', () => openSheet(true));
  requestAnimationFrame(() => toStream(detailEl));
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
    started = true; M.startedAt = performance.now(); LOG.startedAt = performance.now(); setTyping(true); micBtn.disabled = false;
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
  // One frame: the page turns into the call layout at once (Emma small in the corner, the stream below, the controls fixed at the bottom).
  app.classList.add('call', 'live'); endBtn.dataset.mode = ''; endLabel.textContent = S.end; setMic(false);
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
endBtn.addEventListener('click', () => { if (endBtn.dataset.mode === 'close') tellParent('escape'); else endCall('closed'); });
$('leave').addEventListener('click', () => tellParent('escape'));
micBtn.addEventListener('click', async () => {
  if (!running || !started) return;
  try { if (micMuted) await conversation.user.unmuteAudio(); else await conversation.user.muteAudio(); setMic(!micMuted); } catch (_e) {}
});
tellParent('ready');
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
  try { const tr = conversation.user.videoTrack; if (tr) { tr.attach(selfview); setSelf(true); } } catch (_e) {}
}
camBtn.addEventListener('click', async () => {
  cameraWanted = !cameraWanted;
  const camLabel = cameraWanted ? S.cameraOff : S.cameraOn;
  camBtn.setAttribute('aria-label', camLabel); camBtn.title = camLabel;
  camBtn.setAttribute('aria-pressed', String(cameraWanted));
  $('cam-slash').style.display = cameraWanted ? 'none' : 'block';
  if (!cameraWanted) setSelf(false);
  if (!running || !started) return;
  try {
    if (cameraWanted) { await conversation.user.enableVideo(); showSelf(); }
    else { await conversation.user.disableVideo(); setSelf(false); }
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
