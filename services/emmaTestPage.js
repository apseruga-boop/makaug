'use strict';

// The hidden Emma test page (/emma-test). One self-contained HTML document.
// Strings: the page's own Kiswahili and Arabic below, then the site phrase packs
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
  poa: 'Price on application'
});

// Only languages we can write with confidence. Everything else falls back to
// the site packs, then English.
const OWN = Object.freeze({
  sw: {
    title: 'Ongea na Emma',
    aiLabel: 'Emma ni msaidizi wa AI',
    start: 'Anza kuongea na Emma',
    end: 'Maliza simu',
    timeLeft: 'Muda uliobaki',
    connecting: 'Inaunganisha na Emma. Hii inaweza kuchukua sekunde chache.',
    live: 'Unaongea na Emma. Ongea ukiwa tayari.',
    ended: 'Simu imeisha.',
    busy: 'Emma ana shughuli, jaribu tena baada ya dakika moja.',
    mic: 'Emma anahitaji kipaza sauti chako ili akusikie. Tafadhali ruhusu na ujaribu tena.',
    unavailable: 'Emma hawezi kuanza sasa hivi. Tafadhali jaribu tena baadaye.',
    cameraOn: 'Washa kamera yangu',
    cameraOff: 'Zima kamera yangu',
    typeLabel: 'Au mwandikie Emma',
    typeSend: 'Tuma',
    results: 'Mali alizopata Emma',
    searching: 'Inatafuta matangazo ya sasa...',
    noResults: 'Hakuna tangazo lililolingana. Jaribu eneo au bajeti nyingine.',
    view: 'Angalia',
    sendTitle: 'Nitumie hizi',
    sendButton: 'Nitumie hizi',
    emailed: 'Imetumwa. Angalia barua pepe yako.',
    waButton: 'Tuma Hi kwa makaug kwenye WhatsApp',
    poa: 'Bei kwa maombi'
  },
  ar: {
    title: 'تحدث مع إيما',
    aiLabel: 'إيما مساعدة ذكاء اصطناعي',
    start: 'ابدأ الحديث مع إيما',
    end: 'إنهاء المكالمة',
    timeLeft: 'الوقت المتبقي',
    connecting: 'جارٍ الاتصال بإيما. قد يستغرق ذلك بضع ثوانٍ.',
    live: 'أنت تتحدث مع إيما. تحدث عندما تكون جاهزًا.',
    ended: 'انتهت المكالمة.',
    busy: 'إيما مشغولة، حاول مرة أخرى بعد دقيقة.',
    unavailable: 'لا تستطيع إيما البدء الآن. يرجى المحاولة لاحقًا.',
    cameraOn: 'تشغيل الكاميرا',
    cameraOff: 'إيقاف الكاميرا',
    typeLabel: 'أو اكتب لإيما',
    typeSend: 'إرسال',
    results: 'العقارات التي وجدتها إيما',
    searching: 'جارٍ البحث في الإعلانات الحالية...',
    noResults: 'لا توجد إعلانات مطابقة. جرّب منطقة أو ميزانية أخرى.',
    view: 'عرض',
    sendTitle: 'أرسل لي هذه',
    sendButton: 'أرسل لي هذه',
    emailed: 'تم الإرسال. تحقق من بريدك الإلكتروني.',
    poa: 'السعر عند الطلب'
  }
});

// Keys whose English text already has a translation in every site pack.
const PACK_KEYS = Object.freeze({
  language: 'Language', name: 'Your name', emailAddress: 'Email address', whatsapp: 'WhatsApp',
  forSale: 'For sale', toRent: 'To rent', land: 'Land', commercial: 'Commercial', students: 'Student Accommodation'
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

const KIND = { sale: S.forSale, rent: S.toRent, land: S.land, commercial: S.commercial, student: S.students, students: S.students };
function esc(v) { return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function renderCards(cards) {
  shown = cards;
  cardsEl.innerHTML = cards.map((c, i) => {
    const meta = [c.bedrooms ? c.bedrooms + ' ' + S.bedroomsShort : '', c.property_type || '', KIND[c.listing_type] || ''].filter(Boolean).join(' · ');
    const img = c.image ? '<img src="' + esc(c.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<div class="noimg"></div>';
    return '<a class="lc" id="card-' + (i + 1) + '" href="' + esc(c.url) + '" target="_blank" rel="noopener">' + img + '<span class="num">' + (i + 1) + '</span><div class="body"><div class="price">' + esc(c.price_on_application ? S.poa : c.price_text) + '</div><div class="meta">' + esc(c.place || '') + '</div><div class="meta">' + esc(meta) + '</div><div class="meta">' + esc(c.ref || '') + '</div><div class="go">' + esc(S.view) + ' &rarr;</div></div></a>';
  }).join('');
  resultsStatus.textContent = cards.length ? '' : S.noResults;
}
async function search(criteria) {
  resultsStatus.textContent = S.searching;
  const t0 = performance.now();
  const r = await fetch('/api/emma/search', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-emma-test-token': T }, body: JSON.stringify({ criteria }) });
  const j = await r.json().catch(() => ({}));
  M.toolMs.push(Math.round(performance.now() - t0));
  M.searches.push({ criteria, total: j.total, refs: (j.cards || []).map((c) => c.ref) });
  if (Array.isArray(j.cards)) renderCards(j.cards);
  else resultsStatus.textContent = S.noResults;
  return j.tool_result || { error: { message: 'The search did not answer.' } };
}

conversation.onToolCall(async (call) => {
  let out;
  try {
    out = call.name === 'search_listings' ? await search(call.arguments || {}) : { error: { message: 'Unknown tool' } };
  } catch (_e) { out = { error: { message: 'The search did not answer. Say so and offer to try again.' } }; }
  try { await conversation.sendToolResult(call.callId, out); } catch (_e) {}
});

function greet() {
  if (greeted || !started || !presented) return;
  greeted = true;
  conversation.sendInterfaceEvent({ type: 'response.create', response: { instructions: "Greet the visitor warmly, say you are Emma, makaug's AI property consultant, and ask what they are looking for." } });
}
conversation.onInterfaceEvent((event) => {
  if (event.type === 'session.started') { started = true; M.startedAt = performance.now(); setTyping(true); greet(); }
  if (event.type === 'session.input_transcript.done') { lastUserDone = performance.now(); waitingReply = true; }
  if (event.type === 'session.output_transcript.delta') {
    if (waitingReply && lastUserDone) { M.replyGapsMs.push(Math.round(performance.now() - lastUserDone)); waitingReply = false; }
    captions.textContent += String(event.delta || '');
    const m = /card (\\d)/i.exec(captions.textContent.slice(-40));
    if (m) { document.querySelectorAll('.lc.flash').forEach((el) => el.classList.remove('flash')); const el = $('card-' + m[1]); if (el) el.classList.add('flash'); }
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
  if (!text || !started) return;
  $('typed').value = '';
  lastUserDone = performance.now(); waitingReply = true;
  conversation.sendInterfaceEvent({ type: 'response.item.create', item: { type: 'message', role: 'user', content: text } });
  conversation.sendInterfaceEvent({ type: 'response.create' });
});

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
  const f = e.target, out = $('send-status'), wa = $('wa');
  out.textContent = ''; wa.style.display = 'none';
  const email = f.email.value.trim(), phone = f.phone.value.trim();
  if (!email && !phone) { out.textContent = S.needContact; return; }
  if (!shown.length) { out.textContent = S.needCards; return; }
  $('send').disabled = true;
  try {
    const r = await fetch('/api/emma/send', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-emma-test-token': T }, body: JSON.stringify({ name: f.name.value, email, phone, listing_ids: shown.map((c) => c.id) }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'send');
    const parts = [];
    if (j.email_requested) parts.push(j.emailed ? S.emailed : S.emailFailed);
    if (j.whatsapp_saved) { parts.push(S.waSaved); const link = j.whatsapp_hello || WA; if (link) { wa.href = link; wa.style.display = 'block'; } }
    out.textContent = parts.join(' ');
  } catch (err) { out.textContent = S.sendError; }
  $('send').disabled = false;
});
</script>
</body>
</html>`;
}

module.exports = { OWN, PHRASES, SDK_PATH, emmaEnglishOnly, renderEmmaTestPage };
