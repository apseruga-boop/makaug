'use strict';

// The hidden Emma test page (/emma-test). One self-contained HTML document.
// Its strings go through the site's phrase packs (assets/i18n/site-<lang>.json,
// English text is the key). A phrase with no translation in a pack shows in
// English, so the page works in all 9 languages; EMMA_ENGLISH_ONLY lists the
// phrases that still need a translator.

const fs = require('fs');
const path = require('path');
const { LANGUAGE_REGISTRY } = require('../config/languageRegistry');
const { NOT_FOUND_LANGS, notFoundLanguageFromRequest } = require('./publicNotFoundPage');

const SDK_URL = 'https://esm.sh/@nuancelabs/js-sdk@0.42.2';

const PHRASES = Object.freeze({
  title: 'Talk to Emma',
  aiLabel: 'Emma is an AI assistant',
  intro: "Emma is makaug's AI property consultant. Tell her what you are looking for and she will suggest live properties.",
  start: 'Start talking to Emma',
  end: 'End call',
  timeLeft: 'Time left',
  connecting: 'Connecting to Emma. This can take up to 30 seconds.',
  live: 'You are talking to Emma. Speak when you are ready.',
  ended: 'The call has ended. You can leave your details below.',
  busy: 'Emma is busy, try again in a minute.',
  mic: 'Emma needs your microphone to hear you. Please allow it and try again.',
  unavailable: "Emma can't start right now. Please try again later.",
  credits: 'Emma has finished for today. Please try again tomorrow.',
  limit: 'You have used all of your test calls for this hour. Please try again later.',
  notice: 'Emma is an AI assistant, not a person. Your voice is processed by an AI service during the call. A call lasts up to 3 minutes.',
  leadTitle: 'Want the properties sent to you?',
  leadHelp: 'Leave your name and an email or phone number. The makaug team will send you the properties.',
  name: 'Your name',
  email: 'Email',
  phone: 'Phone',
  send: 'Send my details',
  thanks: 'Thank you. The makaug team will send you the properties.',
  leadError: "We couldn't save that. Please check your details and try again.",
  language: 'Language',
  captions: 'Emma says'
});

// Phrases that exist in the site packs today, so they show translated. Every
// other key above is English until a translator adds it.
const EMMA_ENGLISH_ONLY = Object.freeze(Object.keys(PHRASES).filter((key) => !['name', 'email', 'phone', 'language'].includes(key)));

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
  return (lang !== 'en' && loadPack(lang)[english]) || english;
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderEmmaTestPage(req = {}, { maxSessionSeconds = 180 } = {}) {
  const requested = notFoundLanguageFromRequest(req);
  const lang = NOT_FOUND_LANGS.includes(requested) ? requested : 'en';
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const t = (key) => phrase(lang, key);
  const strings = Object.fromEntries(Object.keys(PHRASES).map((key) => [key, t(key)]));
  // `</` is escaped so no phrase can close the script tag.
  const stringsJson = JSON.stringify(strings).replace(/</g, '\\u003c');
  const token = String((req.query && req.query.t) || '');
  const langLinks = NOT_FOUND_LANGS.map((code) => {
    const entry = Object.values(LANGUAGE_REGISTRY).find((item) => item.legacyCode === code);
    const label = (entry && entry.nativeName) || code;
    const href = `/emma-test?t=${encodeURIComponent(token)}&lang=${code}`;
    return `<a href="${esc(href)}" hreflang="${code}" lang="${code}"${code === lang ? ' aria-current="true"' : ''}>${esc(label)}</a>`;
  }).join('');
  const extraFont = lang === 'am' ? '&family=Noto+Sans+Ethiopic:wght@400;700' : (lang === 'ar' ? '&family=Noto+Naskh+Arabic:wght@400;700' : '');

  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="referrer" content="no-referrer">
<title>${esc(t('title'))} | makaug</title>
<link rel="icon" href="/favicon.ico">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800${extraFont}&amp;display=swap">
<style>
:root{--green:#15603f;--green-dark:#0f4a31;--soft:#e4ece8;--ink:#16241d;--muted:#5b6b62;--line:#dfe7e2;--bg:#f6f9f7;--gold:#f5c451;--red:#b3134f}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font-family:"Plus Jakarta Sans","Noto Sans Ethiopic","Noto Naskh Arabic",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.45}
header{background:var(--green);color:#fff}
.bar{max-width:980px;margin:0 auto;padding:12px 16px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}
.brand{font-weight:800;font-size:24px;letter-spacing:-.5px;color:#fff;text-decoration:none}
.brand span{color:var(--gold)}
.langs{display:flex;flex-wrap:wrap;gap:4px}
.langs a{color:#dcfce7;text-decoration:none;font-size:12px;font-weight:700;padding:4px 8px;border-radius:999px;border:1px solid transparent}
.langs a[aria-current="true"]{background:var(--green-dark);border-color:#86efac;color:#fff}
main{max-width:980px;margin:0 auto;padding:20px 16px 48px;display:grid;gap:20px;grid-template-columns:minmax(0,1fr)}
@media(min-width:860px){main{grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);align-items:start}}
h1{font-size:26px;margin:0 0 6px;letter-spacing:-.5px}
.ai{display:inline-block;background:var(--gold);color:#3b2a00;font-weight:800;font-size:13px;padding:5px 12px;border-radius:999px;margin-bottom:10px}
.intro{color:var(--muted);margin:0 0 14px}
.stage{background:#0b1f16;border-radius:20px;overflow:hidden;position:relative;aspect-ratio:3/4;max-height:70vh;width:100%}
.stage video{width:100%;height:100%;object-fit:cover;display:block;background:#0b1f16}
.placeholder{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;color:#dcfce7;text-align:center;padding:24px;background:linear-gradient(160deg,#15603f,#0b1f16)}
.placeholder b{font-size:44px;letter-spacing:-1px}
.placeholder[hidden]{display:none}
.controls{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:12px}
button{font:inherit;font-weight:800;font-size:16px;border:0;border-radius:12px;padding:14px 18px;cursor:pointer}
#start{background:var(--green);color:#fff;flex:1 1 200px}
#start:disabled{opacity:.55;cursor:default}
#end{background:#fff;color:var(--red);border:2px solid var(--red)}
#end:disabled{opacity:.4;cursor:default}
.timer{margin-inline-start:auto;font-weight:800;font-variant-numeric:tabular-nums;font-size:20px}
.timer small{display:block;font-size:11px;font-weight:600;color:var(--muted);text-align:end}
#status{min-height:1.5em;margin:10px 0 0;color:var(--muted);font-size:14px}
#status.err{color:var(--red);font-weight:700}
.card{background:#fff;border:1px solid var(--line);border-radius:18px;padding:18px}
.card h2{font-size:18px;margin:0 0 6px}
.card p{margin:0 0 12px;color:var(--muted);font-size:14px}
.cap{font-size:13px;color:var(--muted);margin-top:10px;min-height:2.6em}
.cap b{color:var(--ink)}
label{display:block;font-weight:700;font-size:13px;margin:10px 0 4px}
input{width:100%;font:inherit;padding:12px;border:1px solid var(--line);border-radius:10px;background:#fff}
#send{background:var(--green);color:#fff;width:100%;margin-top:14px}
.hp{position:absolute;left:-9999px;opacity:0}
.notice{font-size:12px;color:var(--muted);margin-top:14px}
</style>
</head>
<body>
<header><div class="bar"><a class="brand" href="/">maka<span>ug</span></a><nav class="langs" aria-label="${esc(t('language'))}">${langLinks}</nav></div></header>
<main>
<section>
<div class="ai" id="ai-label">${esc(t('aiLabel'))}</div>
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
<div class="timer" aria-live="off"><small>${esc(t('timeLeft'))}</small><span id="clock">${Math.floor(maxSessionSeconds / 60)}:${String(maxSessionSeconds % 60).padStart(2, '0')}</span></div>
</div>
<p id="status" role="status" aria-live="polite"></p>
<div class="cap"><b>${esc(t('captions'))}:</b> <span id="captions"></span></div>
<p class="notice">${esc(t('notice'))}</p>
</section>
<section class="card">
<h2>${esc(t('leadTitle'))}</h2>
<p>${esc(t('leadHelp'))}</p>
<form id="lead" autocomplete="on" novalidate>
<label for="lead-name">${esc(t('name'))}</label><input id="lead-name" name="name" maxlength="120" autocomplete="name">
<label for="lead-email">${esc(t('email'))}</label><input id="lead-email" name="email" type="email" maxlength="160" autocomplete="email" inputmode="email">
<label for="lead-phone">${esc(t('phone'))}</label><input id="lead-phone" name="phone" type="tel" maxlength="30" autocomplete="tel" inputmode="tel">
<input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
<button type="submit" id="send">${esc(t('send'))}</button>
<p id="lead-status" role="status" aria-live="polite" style="margin:10px 0 0"></p>
</form>
</section>
</main>
<script type="importmap">{"imports":{"@nuancelabs/js-sdk":"${SDK_URL}"}}</script>
<script type="module">
import { createNuanceConversation, ActiveSessionError, ApiError, MediaAccessError } from '@nuancelabs/js-sdk';
const S = ${stringsJson};
const MAX = ${Number(maxSessionSeconds) || 180};
const T = new URLSearchParams(location.search).get('t') || '';
const $ = (id) => document.getElementById(id);
const video = $('avatar-video'), audio = $('avatar-audio'), startBtn = $('start'), endBtn = $('end');
const statusEl = $('status'), clock = $('clock'), captions = $('captions'), placeholder = $('placeholder');
let notes = [];
let timer = null, left = MAX, running = false;

function say(text, bad) { statusEl.textContent = text || ''; statusEl.className = bad ? 'err' : ''; }
function paint() { clock.textContent = Math.floor(left / 60) + ':' + String(Math.max(0, left) % 60).padStart(2, '0'); }
function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }
function startTimer() { stopTimer(); timer = setInterval(() => { left = Math.max(0, left - 1); paint(); }, 1000); }
function reset(msg, bad) {
  running = false; stopTimer(); left = MAX; paint();
  startBtn.disabled = false; endBtn.disabled = true; placeholder.hidden = false;
  say(msg, bad);
}

class SessionRefused extends Error { constructor(code, message) { super(message); this.code = code; } }

const conversation = createNuanceConversation({
  token: async () => {
    const r = await fetch('/api/emma/session', { method: 'POST', headers: { 'x-emma-test-token': T } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.token) throw new SessionRefused(j.code || 'unavailable', j.error || S.unavailable);
    notes = Array.isArray(j.notes) ? j.notes : [];
    return j.token;
  },
  maxSessionSeconds: MAX,
  mediaDevices: { cameraEnabled: false }
});

let greeted = false, notesSent = false;
function sendNotes() {
  if (notesSent) return;
  notesSent = true;
  for (const note of notes) conversation.sendInterfaceEvent({ type: 'session.thinking.append', delegation_id: null, content: note });
}
conversation.onInterfaceEvent((event) => {
  if (event.type === 'session.started') sendNotes();
  if (event.type === 'session.output_transcript.delta') captions.textContent += String(event.delta || '');
  if (event.type === 'session.output_audio.done') captions.textContent = '';
});
conversation.onChange((event) => {
  if (event.type === 'tracks-changed') {
    if (conversation.avatar.videoTrack) conversation.avatar.videoTrack.attach(video);
    if (conversation.avatar.audioTrack) conversation.avatar.audioTrack.attach(audio);
  }
  if (event.type === 'avatar-presented') {
    placeholder.hidden = true; say(S.live); left = MAX; paint(); startTimer(); sendNotes();
    if (!greeted) {
      greeted = true;
      conversation.sendInterfaceEvent({ type: 'response.create', response: { instructions: 'Greet the visitor warmly, say you are Emma the AI property consultant, and ask what they are looking for.' } });
    }
  }
  if (event.type === 'time-remaining' && typeof event.secondsRemaining === 'number') { left = Math.round(event.secondsRemaining); paint(); }
  if (event.type === 'session-ended') reset(S.ended);
});

startBtn.addEventListener('click', async () => {
  startBtn.disabled = true; endBtn.disabled = false; captions.textContent = ''; greeted = false; notesSent = false; notes = [];
  running = true; say(S.connecting);
  try {
    await conversation.connect();
  } catch (error) {
    let msg = S.unavailable;
    if (error instanceof SessionRefused) msg = error.code === 'busy' ? S.busy : error.code === 'credits_spent' ? S.credits : error.code === 'rate_limited' ? S.limit : S.unavailable;
    else if (error instanceof ActiveSessionError) msg = S.busy;
    else if (error instanceof MediaAccessError) msg = S.mic;
    else if (error instanceof ApiError && (error.status === 409 || error.status === 429 || error.status === 503)) msg = S.busy;
    reset(msg, true);
  }
});
endBtn.addEventListener('click', async () => { endBtn.disabled = true; try { await conversation.disconnect(); } catch (_e) {} reset(S.ended); });
window.addEventListener('pagehide', () => { if (running) { try { conversation.disconnect(); } catch (_e) {} } });

$('lead').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, out = $('lead-status');
  if (f.website.value) { out.textContent = S.thanks; return; }
  out.textContent = ''; $('send').disabled = true;
  try {
    const r = await fetch('/api/emma/lead', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-emma-test-token': T }, body: JSON.stringify({ name: f.name.value, email: f.email.value, phone: f.phone.value }) });
    if (!r.ok) throw new Error('lead');
    out.textContent = S.thanks; f.reset();
  } catch (_e) { out.textContent = S.leadError; }
  $('send').disabled = false;
});
</script>
</body>
</html>`;
}

module.exports = { EMMA_ENGLISH_ONLY, PHRASES, SDK_URL, renderEmmaTestPage };
