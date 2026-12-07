'use strict';

// The hidden Emma test page (/emma-test). One self-contained HTML document.
// Strings: the page's own translations (emmaTestPageStrings.js), then the site phrase packs
// (assets/i18n/site-<lang>.json, English text is the key), then English.
// emmaEnglishOnly(lang) lists what still shows in English for a language.

const fs = require('fs');
const path = require('path');
const { LANGUAGE_REGISTRY } = require('../config/languageRegistry');
const { NOT_FOUND_LANGS, notFoundLanguageFromRequest } = require('./publicNotFoundPage');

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
  notice: 'Emma is an AI assistant, not a person. Your voice is processed by an AI service during the call. A call lasts up to 3 minutes.',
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
  typeHint: 'Type a question, or your WhatsApp number or email to get these sent to you.'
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

function renderEmmaTestPage(req = {}, { maxSessionSeconds = 180, whatsappHello = '' } = {}) {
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
    const href = `/emma-test?t=${encodeURIComponent(token)}&lang=${code}`;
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
.bar{max-width:1120px;margin:0 auto;padding:12px 16px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}
.brand{font-weight:800;font-size:24px;letter-spacing:-.5px;color:#fff;text-decoration:none}
.brand span{color:var(--gold)}
.langs{display:flex;flex-wrap:wrap;gap:4px}
.langs a{color:#dcfce7;text-decoration:none;font-size:12px;font-weight:700;padding:4px 8px;border-radius:999px;border:1px solid transparent}
.langs a[aria-current="true"]{background:var(--green-dark);border-color:#86efac;color:#fff}
main{max-width:1120px;margin:0 auto;padding:20px 16px 48px;display:grid;gap:20px;grid-template-columns:minmax(0,1fr)}
@media(min-width:900px){main{grid-template-columns:minmax(0,440px) minmax(0,1fr);align-items:start}}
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
@media(max-width:600px){.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.lc .price{font-size:14px}.lc .body{padding:8px 9px 10px}.lc .badge{font-size:10px;padding:3px 6px}#detail .photos img{height:180px}}
</style>
</head>
<body>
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
<div class="cap"><b>${esc(t('captions'))}:</b> <span id="captions"></span></div>
<label class="typelabel" for="typed">${esc(t('typeLabel'))}</label>
<p id="type-hint" class="cap" style="min-height:0;margin:2px 0 0">${esc(t('typeHint'))}</p>
<form class="type" id="typeform"><input id="typed" maxlength="300" autocomplete="off" disabled><button type="submit" id="typesend" disabled>${esc(t('typeSend'))}</button></form>
<div class="cam"><button type="button" id="camera" aria-pressed="false">${esc(t('cameraOn'))}</button><p>${esc(t('cameraNotice'))}</p></div>
<video id="selfview" autoplay playsinline muted></video>
<p class="notice">${esc(t('notice'))}</p>
</section>
<div class="side">
<section class="card" id="results-box" aria-live="polite">
<h2>${esc(t('results'))}</h2>
<p id="results-status">${esc(t('resultsEmpty'))}</p>
<div class="grid" id="cards"></div>
<p id="tap-hint" hidden>${esc(t('tapHint'))}</p>
<p id="fo-note">${esc(t('foundOnlineNote'))}</p>
<section id="detail" aria-live="polite" aria-labelledby="detail-title"></section>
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
const MAX = ${Number(maxSessionSeconds) || 180};
const T = new URLSearchParams(location.search).get('t') || '';
const $ = (id) => document.getElementById(id);
const video = $('avatar-video'), audio = $('avatar-audio'), startBtn = $('start'), endBtn = $('end');
const statusEl = $('status'), clock = $('clock'), captions = $('captions'), placeholder = $('placeholder');
const cardsEl = $('cards'), resultsStatus = $('results-status'), camBtn = $('camera'), selfview = $('selfview');
const M = window.__emma = { clickAt: 0, presentedAt: 0, startedAt: 0, ttfvMs: null, replyGapsMs: [], toolMs: [], searches: [] };
let timer = null, left = MAX, running = false, started = false, presented = false, greeted = false, cameraWanted = false;
let shown = [];
let lastUserDone = 0, waitingReply = false;

function say(text, bad) { statusEl.textContent = text || ''; statusEl.className = bad ? 'err' : ''; }
function paint() { clock.textContent = Math.floor(left / 60) + ':' + String(Math.max(0, left) % 60).padStart(2, '0'); }
function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }
function startTimer() { stopTimer(); timer = setInterval(() => { left = Math.max(0, left - 1); paint(); }, 1000); }
function setTyping(on) { $('typed').disabled = !on; $('typesend').disabled = !on; }
function reset(msg, bad) {
  running = false; started = false; presented = false; greeted = false; stopTimer(); left = MAX; paint();
  startBtn.disabled = false; endBtn.disabled = true; placeholder.hidden = false; setTyping(false);
  selfview.style.display = 'none';
  say(msg, bad);
}

// Pre-warm: mint the token when the visitor shows intent (hover, focus, touch),
// so Start skips that round trip. A token must start a call within 60 seconds.
let warm = null;
class SessionRefused extends Error { constructor(code, message) { super(message); this.code = code; } }
async function mint() {
  const r = await fetch('/api/emma/session', { method: 'POST', headers: { 'x-emma-test-token': T } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.token) throw new SessionRefused(j.code || 'unavailable', j.error || S.unavailable);
  return j.token;
}
function prewarm() {
  if (running || (warm && Date.now() - warm.at < 40000)) return;
  const p = mint();
  warm = { at: Date.now(), p };
  p.catch(() => { warm = null; });
}
['pointerenter', 'focus', 'touchstart'].forEach((ev) => startBtn.addEventListener(ev, prewarm, { passive: true }));

const conversation = createNuanceConversation({
  token: async () => {
    if (warm && Date.now() - warm.at < 45000) { const p = warm.p; warm = null; try { return await p; } catch (_e) { /* mint again */ } }
    warm = null;
    return mint();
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
  if (el) openCard(Number(el.dataset.n)).catch(() => {});
});
async function search(criteria) {
  resultsStatus.textContent = S.searching;
  lastCriteria = criteria || null;
  const t0 = performance.now();
  const r = await fetch('/api/emma/search', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-emma-test-token': T }, body: JSON.stringify({ criteria }) });
  const j = await r.json().catch(() => ({}));
  M.toolMs.push(Math.round(performance.now() - t0));
  M.searches.push({ criteria, total: j.total, refs: (j.cards || []).map((c) => c.ref) });
  savedUrl = j.saved_search_url || '';
  if (Array.isArray(j.cards)) renderCards(j.cards);
  else resultsStatus.textContent = S.noResults;
  return j.tool_result || { error: { message: 'The search did not answer.' } };
}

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
  detailEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
async function openCard(n) {
  const card = shown[n - 1];
  if (!card) return { error: { message: 'There is no card ' + n + ' on the screen. Say which cards there are.' } };
  flash(n);
  detailEl.classList.add('open');
  detailEl.innerHTML = '<div class="dbody">' + esc(S.opening) + '</div>';
  const r = await fetch('/api/emma/listing', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-emma-test-token': T }, body: JSON.stringify({ card_number: n, card: { id: card.id, source: card.source } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.detail) { detailEl.innerHTML = '<div class="dbody">' + esc(S.detailError) + '</div>'; return j.tool_result || { error: { message: 'The listing did not open.' } }; }
  renderDetail(j.detail);
  return j.tool_result;
}

conversation.onToolCall(async (call) => {
  let out;
  try {
    if (call.name === 'search_listings') out = await search(call.arguments || {});
    else if (call.name === 'open_listing') out = await openCard(Math.round(Number((call.arguments || {}).card_number)) || 0);
    else out = { error: { message: 'Unknown tool' } };
  } catch (_e) { out = { error: { message: 'That did not work. Say so and offer to try again.' } }; }
  try { await conversation.sendToolResult(call.callId, out); } catch (_e) {}
});

const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
function greet() {
  if (greeted || !started || !presented) return;
  greeted = true;
  conversation.sendInterfaceEvent({ type: 'response.create', response: { instructions: "Say: Happy to help, I am Emma, maka U G's AI property consultant. We have live listings on the site right now. Let me know what you need. Then ask if they want to buy or rent." } });
}
conversation.onInterfaceEvent((event) => {
  if (event.type === 'session.started') { started = true; M.startedAt = performance.now(); setTyping(true); greet(); }
  if (event.type === 'session.input_transcript.done') { lastUserDone = performance.now(); waitingReply = true; }
  if (event.type === 'session.output_transcript.delta') {
    if (waitingReply && lastUserDone) { M.replyGapsMs.push(Math.round(performance.now() - lastUserDone)); waitingReply = false; }
    captions.textContent += String(event.delta || '');
    const m = /card (\\d|one|two|three|four|five|six)\\b/i.exec(captions.textContent.slice(-40));
    if (m) flash(WORDS[m[1].toLowerCase()] || Number(m[1]));
  }
  if (event.type === 'session.output_audio.done') captions.textContent = '';
});
conversation.onChange((event) => {
  if (event.type === 'tracks-changed') {
    if (conversation.avatar.videoTrack) conversation.avatar.videoTrack.attach(video);
    if (conversation.avatar.audioTrack) conversation.avatar.audioTrack.attach(audio);
  }
  if (event.type === 'avatar-presented') {
    presented = true; M.presentedAt = performance.now(); M.ttfvMs = Math.round(M.presentedAt - M.clickAt);
    placeholder.hidden = true; say(S.live); left = MAX; paint(); startTimer(); greet();
  }
  if (event.type === 'time-remaining' && typeof event.secondsRemaining === 'number') { left = Math.round(event.secondsRemaining); paint(); }
  if (event.type === 'session-ended') reset(S.ended);
});

startBtn.addEventListener('click', async () => {
  startBtn.disabled = true; endBtn.disabled = false; captions.textContent = ''; running = true;
  M.clickAt = performance.now();
  say(S.connecting);
  try {
    await conversation.connect();
    if (cameraWanted) showSelf();
  } catch (error) {
    let msg = S.unavailable;
    if (error instanceof SessionRefused) msg = error.code === 'busy' ? S.busy : error.code === 'credits_spent' ? S.credits : error.code === 'rate_limited' ? S.limit : S.unavailable;
    else if (error instanceof ActiveSessionError) msg = S.busy;
    else if (error instanceof MediaAccessError) msg = S.mic;
    else if (error instanceof ApiError && [409, 429, 503].includes(error.status)) msg = S.busy;
    reset(msg, true);
  }
});
endBtn.addEventListener('click', async () => { endBtn.disabled = true; try { await conversation.disconnect(); } catch (_e) {} reset(S.ended); });
window.addEventListener('pagehide', () => { if (running) { try { conversation.disconnect(); } catch (_e) {} } });

$('typeform').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('typed').value.trim();
  if (!text) return;
  // A number or email typed here is saved on our side and never sent into the
  // call (the voice must not read it back). Emma is only told it was saved.
  const contact = contactIn(text);
  if (contact) { $('typed').value = ''; saveContact(contact, 'chat').catch(() => {}); return; }
  if (!started) return;
  $('typed').value = '';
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
  const body = { name: name || '', email, phone, via, criteria: lastCriteria, listing_ids: shown.filter((c) => c.source !== 'stay').map((c) => c.id), stay_ids: shown.filter((c) => c.source === 'stay').map((c) => c.id) };
  const r = await fetch('/api/emma/send', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-emma-test-token': T }, body: JSON.stringify(body) });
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
window.__emmaTest = { renderCards, openCard, search, saveContact };
</script>
</body>
</html>`;
}

module.exports = { OWN, PHRASES, SDK_PATH, emmaEnglishOnly, renderEmmaTestPage };
