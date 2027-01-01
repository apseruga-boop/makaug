'use strict';

/**
 * makaug.com/s/<code>: the page a WhatsApp search opens (1 Jan 2027).
 *
 * The site's own page, with the site's own Shuffle cards, in the language the
 * person wrote in. Two things are done here so that a phone on a slow line
 * shows it at once: the properties come inside the page (no second request),
 * and the first card is drawn by the server until the cards take its place.
 *
 * The language is set before anything else on the page runs, the first time a
 * link is opened on a phone. After that it is the visitor's: changing it in
 * the menu is not undone by opening the same link again.
 */
const words = require('../assets/shuffle-deck-words.js');

const ROOT_MARK = '<div id="shuffle-deck-root"></div>';
// Enough for a card and its line of text; the property's own page has it all.
const DESCRIPTION_KEPT = 220;

function escapeHtml(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** JSON inside a <script>: nothing in it can end the script or open a comment. */
function scriptJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** "USh 500K a month", as the chat says a price; the month in the page's language. */
function priceWords(row = {}, lang = 'en') {
  const { whatsappPriceWords } = require('./whatsappPropertyCardService');
  const said = whatsappPriceWords(row);
  return lang === 'en' ? said : said.replace(/ a month$/i, ` ${words.wordsFor(lang).month}`);
}

/** The picture the site would show first, or its drawn card (every listing has one). */
function firstPicture(row = {}) {
  const extra = row.extra_fields && typeof row.extra_fields === 'object' ? row.extra_fields : {};
  const usable = (url) => /^https:\/\//i.test(String(url || '')) && !/\.(?:svgz?|mp4|webm|mov|m4v|m3u8)(?:$|[?#])/i.test(String(url));
  const own = [row.primary_image_url, extra.thumbnail_url, extra.source_thumbnail_url].find(usable);
  if (own) return String(own);
  const video = String(extra.youtube_url || extra.video_url || extra.source_url || '').match(/(?:youtu\.be\/|[?&]v=|shorts\/|embed\/)([A-Za-z0-9_-]{11})/);
  return video ? `https://i.ytimg.com/vi/${video[1]}/hqdefault.jpg` : drawnCard(row.id);
}

function drawnCard(id = '') {
  return `/og/property/${encodeURIComponent(String(id))}.jpg?v=3`;
}

/** What each card needs, and nothing the visitor was not going to see. */
function cardRow(row = {}, lang = 'en') {
  const { description, location_match: _match, found_online_notice: _notice, ...kept } = row;
  return {
    ...kept,
    description: String(description || '').slice(0, DESCRIPTION_KEPT),
    _price: priceWords(row, lang)
  };
}

/** The message's heading, said as the page's title and its preview in the chat. */
function deckMeta(deck = {}, lang = deck.lang) {
  const w = words.wordsFor(lang);
  const ready = w.ready(deck.facts?.cards || deck.rows?.length || 2);
  return {
    title: `${words.heading(deck.facts, lang)} | makaug`,
    heading: words.heading(deck.facts, lang),
    description: [ready, w.how(deck.facts?.cards || 2)].join('. ').replace(/\*/g, '')
  };
}

/** Set before the site's own scripts read the language (index.html, first script). */
function languageScript(deck = {}) {
  const lang = words.langOf(deck.lang);
  return `<script>(function(){var l=${JSON.stringify(lang)},c=${JSON.stringify(String(deck.code))},y="; Max-Age=31536000; Path=/; SameSite=Lax",seen="";`
    + 'try{seen=localStorage.getItem("makaug_deck_lang")||""}catch(e){}'
    + 'if(!seen)seen=(String(document.cookie||"").match(/(?:^|; )makaug_deck_lang=([^;]+)/)||[])[1]||"";'
    + 'if(seen===c)return;'
    + 'try{localStorage.setItem("makaug_lang",l);localStorage.setItem("makaug_lang_manual","1");localStorage.setItem("makaug_deck_lang",c)}catch(e){}'
    + 'try{document.cookie="makaug_lang="+l+y;document.cookie="makaug_lang_manual=1"+y;document.cookie="makaug_deck_lang="+c+y}catch(e){}'
    + '})();</script>';
}

function firstCardHtml(deck = {}, lang = 'en') {
  const row = deck.rows[0];
  const w = words.wordsFor(lang);
  const place = [row.area, row.district].filter((part, index, all) => part && all.indexOf(part) === index).join(', ');
  return [
    '<div id="shuffle-deck-first" class="mk-deck-first" aria-busy="true">',
    `<a href="/property/${encodeURIComponent(row.id)}" class="mk-deck-first-card">`,
    `<span class="mk-deck-first-photo"><img src="${escapeHtml(firstPicture(row))}" alt="${escapeHtml(row.title)}" fetchpriority="high" decoding="async" onerror="this.onerror=null;this.src='${escapeHtml(drawnCard(row.id))}'"></span>`,
    `<span class="mk-deck-first-words"><strong>${escapeHtml(priceWords(row, lang))}</strong><span>${escapeHtml(row.title)}</span><small>${escapeHtml(place)}</small></span>`,
    '</a>',
    `<p class="mk-deck-loading" role="status">${escapeHtml(w.loading)}</p>`,
    '</div>'
  ].join('');
}

/** Without scripts, every property is still a link. */
function plainListHtml(deck = {}, lang = 'en') {
  const items = deck.rows.map((row) => `<li><a href="/property/${encodeURIComponent(row.id)}">${escapeHtml(row.title)}: ${escapeHtml(priceWords(row, lang))}</a></li>`);
  return `<noscript><style>#shuffle-deck-first .mk-deck-loading{display:none}</style><ol class="mk-deck-plain">${items.join('')}</ol></noscript>`;
}

/** The inside of the page, with its properties. */
function deckBodyHtml(deck = {}, lang = words.langOf(deck.lang)) {
  const meta = deckMeta(deck, lang);
  const close = words.closeLine(deck.facts, lang);
  const asked = words.asked(deck.facts, lang);
  const payload = {
    code: deck.code,
    lang,
    facts: deck.facts,
    rows: deck.rows.map((row) => cardRow(row, lang))
  };
  // data-no-translate: these words are already in the language of the page.
  return [
    `<div id="shuffle-deck-root" data-deck="${escapeHtml(deck.code)}">`,
    `<div class="mk-deck-head" data-no-translate dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><div class="mk-deck-wrap">`,
    `<h1 id="shuffle-deck-title">${escapeHtml(meta.heading)}</h1>`,
    `<p id="shuffle-deck-sub">${escapeHtml([close, asked].filter(Boolean).join(' · '))}</p>`,
    '</div></div>',
    '<div class="mk-deck-wrap mk-deck-body">',
    firstCardHtml(deck, lang),
    plainListHtml(deck, lang),
    '<div id="shuffle-grid" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 hidden"></div>',
    '<div id="shuffle-deck-foot" class="mk-deck-foot" data-no-translate></div>',
    '</div>',
    `<script type="application/json" id="shuffle-deck-data">${scriptJson(payload)}</script>`,
    '</div>'
  ].join('\n');
}

/**
 * The site's page with the cards in it. `html` is the site's page for /s/…
 * (services/publicHtmlSanitizer.js keeps only #page-shuffle).
 */
function renderDeckPage(html = '', deck = {}) {
  const lang = words.langOf(deck.lang);
  let out = String(html);
  if (!out.includes(ROOT_MARK)) throw new Error('The page for the cards is missing from index.html');
  out = out.replace(ROOT_MARK, () => deckBodyHtml(deck, lang));
  // mk-on-deck: the page's head makes room for the first card (assets/mobile-shuffle.css).
  out = out.replace(/<html lang="[^"]*"/i, () => `<html lang="${lang}" class="mk-on-deck"${lang === 'ar' ? ' dir="rtl"' : ''}`);
  // First in the head, before the script that reads the saved language.
  out = out.replace(/(<meta charset="[^"]+">)/i, (meta) => `${meta}\n  ${languageScript(deck)}`);
  const scripts = ['shuffle-deck-words.js', 'shuffle-deck-page.js'].map((file) => `<script src="/assets/${file}" defer></script>`).join('\n  ');
  return out.replace('</head>', () => `  ${scripts}\n</head>`);
}

module.exports = { ROOT_MARK, renderDeckPage, deckBodyHtml, deckMeta, languageScript, scriptJson, priceWords, firstPicture, cardRow };
