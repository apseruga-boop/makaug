'use strict';

/**
 * One link for a WhatsApp search (Arthur, 1 Jan 2027).
 *
 * "I'm looking for a house in Rubaga" was answered with a list of ten
 * properties and ten links. It is now answered with how many we found and one
 * link, "Your shuffle cards are ready": makaug.com/s/<code> opens those same
 * properties, in the same order, as the cards people swipe through on the
 * website, in the language they wrote in.
 *
 * What the message says is what the link opens:
 *  - every property is looked up the way the website's own search does it
 *    (routes/properties.js searchPublicListings) before it is counted, so one
 *    the website would not open is neither on the cards nor in the number;
 *  - a deck is kept as facts, and the message and the page are both written
 *    from them by assets/shuffle-deck-words.js.
 *
 * Nothing about who asked is kept with a deck.
 */
const crypto = require('crypto');

const logger = require('../config/logger');
const words = require('../assets/shuffle-deck-words.js');

// No vowels and nothing that reads as something else: no words, no O for 0.
const CODE_ALPHABET = '23456789bcdfghjkmnpqrstvwxyz';
const CODE_LENGTH = 7;
const CODE_PATTERN = /^[2-9bcdfghjkmnpqrstvwxyz]{7}$/;
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// As many as the website's own list gives on a page.
const MAX_CARDS = 100;
const KEPT_DAYS = 180;

function cleanText(value) {
  return String(value === null || value === undefined ? '' : value).replace(/\s+/g, ' ').trim();
}

function newCode() {
  const bytes = crypto.randomBytes(CODE_LENGTH * 2);
  let code = '';
  for (let i = 0; i < bytes.length && code.length < CODE_LENGTH; i += 1) {
    // 224 is the last multiple of 28 a byte holds: every letter is as likely.
    if (bytes[i] < 224) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code.length === CODE_LENGTH ? code : newCode();
}

function isCode(value) {
  return CODE_PATTERN.test(String(value || ''));
}

function uniqueIds(ids = []) {
  const seen = new Set();
  return (Array.isArray(ids) ? ids : [])
    .map((id) => cleanText(id).toLowerCase())
    .filter((id) => ID_PATTERN.test(id) && !seen.has(id) && seen.add(id));
}

/** These properties as the website shows them to anybody, in the order given. */
async function publicRowsInOrder(ids = []) {
  const wanted = uniqueIds(ids).slice(0, MAX_CARDS);
  if (!wanted.length) return [];
  // At call time: routes/properties.js is a large module that loads others.
  const { searchPublicListings } = require('../routes/properties');
  const body = await searchPublicListings({ ids: wanted.join(','), limit: String(MAX_CARDS), include_summary: '0' });
  const byId = new Map((Array.isArray(body?.data) ? body.data : []).map((row) => [String(row.id).toLowerCase(), row]));
  return wanted.map((id) => byId.get(id)).filter(Boolean);
}

/**
 * Where they asked about, from the words the assistant already has for it:
 * "Rubaga", "Kisaasi, Kyanja and Ntinda", "along Gayaza Road", "within 2
 * miles of Kyanja", "near me".
 */
function placeFromLabel(label = '') {
  const said = cleanText(label).replace(/\s*\((?:nearest|closest)[^)]*\)\s*$/i, '');
  if (!said || /^(?:any|any ?where|any area|near you|shared location)$/i.test(said)) {
    return /^(?:near you|shared location)$/i.test(said) ? { kind: 'me', names: [] } : { kind: '', names: [] };
  }
  if (/^near me$/i.test(said) || /^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(said)) return { kind: 'me', names: [] };
  const within = said.match(/^within\s+(\d+(?:\.\d+)?)\s*miles?\s+of\s+(.+)$/i);
  if (within) return { kind: 'within', miles: Number(within[1]), names: [within[2]] };
  const along = said.match(/^along\s+(.+)$/i);
  if (along) return { kind: 'along', names: [along[1]] };
  const near = said.match(/^(?:near|around|close to)\s+(.+)$/i);
  if (near) return { kind: 'near', names: splitNames(near[1]) };
  return { kind: 'in', names: splitNames(said.replace(/^in\s+/i, '')) };
}

/** "Kisaasi, Kyanja and Ntinda" as the three names it is. */
function splitNames(label = '') {
  const parts = cleanText(label).split(/\s*,\s*|\s+and\s+/i).map((part) => part.trim()).filter(Boolean);
  // "Kira, Wakiso" is one place and its district, not two places.
  if (parts.length === 2 && /,/.test(label) && !/\sand\s/i.test(label)) return [cleanText(label)];
  return parts;
}

function isOnline(row = {}) {
  return row.third_party_discovery_result === true || row.listing_origin === 'found_online';
}

function isAgents(row = {}) {
  return Boolean(row.agent_id) && !isOnline(row) && Boolean(cleanText(row.agent_name));
}

function isToRent(row = {}) {
  return ['rent', 'student', 'students'].includes(cleanText(row.listing_type).toLowerCase());
}

function isForSale(row = {}) {
  return ['sale', 'land'].includes(cleanText(row.listing_type).toLowerCase());
}

/**
 * Our agents' first, then those listed with us, then what was found online, in
 * every deck (Arthur, 30 Dec 2026), however the search that found them was
 * sorted: "nearest first" went agents, online, agents again. The same three as
 * utils/searchRankingSql.js; inside each, the order they came in.
 */
function agentsFirst(rows = []) {
  const tier = (row) => (isOnline(row) ? 2 : row.agent_id ? 0 : 1);
  return [0, 1, 2].flatMap((wanted) => rows.filter((row) => tier(row) === wanted));
}

/** How many there are, of what was asked for and close to it, from the cards themselves. */
function countsOf({ rows = [], close = {}, wantedExact = 0, total = 0 } = {}) {
  const near = rows.filter((row) => close[String(row.id).toLowerCase()]);
  const exact = rows.length - near.length;
  // With nothing of what they asked for on it, the heading counts what is there.
  if (!exact) return { total: rows.length, exact: rows.length, close: 0, cards: rows.length };
  const gone = Math.max(0, Number(wantedExact || 0) - exact);
  return {
    total: Math.max(exact, Math.round(Number(total) || 0) - gone),
    exact,
    close: near.length,
    cards: rows.length
  };
}

/**
 * Keeps a deck and gives its link. `ids` in the order the cards come, `close`
 * the ones that are only close to what was asked ({ id: { distance } }),
 * `total` how many there are of what was asked, `closest` when none of them is
 * what was asked and no place is meant by them. null when none of them can be
 * opened on the website: then the caller answers the way it did before.
 */
async function createDeck(db, {
  ids = [],
  close = {},
  total = 0,
  type = 'any',
  place = null,
  closest = false,
  beds = 0,
  home = '',
  budget = null,
  browse = '',
  browseRent = '',
  browseSale = '',
  lang = 'en'
} = {}, deps = {}) {
  const wanted = uniqueIds(ids).slice(0, MAX_CARDS);
  if (!wanted.length) return null;
  const nearById = {};
  for (const [id, note] of Object.entries(close || {})) nearById[String(id).toLowerCase()] = { distance: cleanText(note && note.distance) };
  const rows = agentsFirst(await (deps.publicRowsInOrder || publicRowsInOrder)(wanted));
  if (!rows.length) return null;
  const kept = rows.map((row) => String(row.id).toLowerCase());
  const counts = countsOf({ rows, close: nearById, wantedExact: wanted.filter((id) => !nearById[id]).length, total });
  const notes = {};
  if (counts.close) for (const id of kept) if (nearById[id]) notes[id] = nearById[id].distance || '';
  const onSite = (path) => (/^\/[a-z]/i.test(String(path || '')) ? String(path).slice(0, 400) : '');
  const mixed = words.typeOf(type) === 'any' && rows.some((row) => isToRent(row)) && rows.some((row) => isForSale(row));
  const facts = {
    type: words.typeOf(type),
    place: place && typeof place === 'object' ? place : placeFromLabel(place || ''),
    // Only the closest we have anywhere: shown, never said to be what we found.
    closest: closest === true,
    beds: Number(beds) > 0 ? Math.round(Number(beds)) : 0,
    home: cleanText(home).slice(0, 40),
    budget: budget && budget.text ? { text: cleanText(budget.text).slice(0, 40), floor: budget.floor === true, monthly: budget.monthly === true } : null,
    browse: onSite(browse),
    ...counts,
    agents: rows.filter(isAgents).length,
    online: rows.filter(isOnline).length,
    // To rent and for sale together: the website has a page for each, and none for both.
    mixed,
    ...(mixed && onSite(browseRent) && onSite(browseSale) ? { browseRent: onSite(browseRent), browseSale: onSite(browseSale) } : {}),
    notes
  };
  const code = words.langOf(lang);
  const deckKey = crypto.createHash('sha256').update(JSON.stringify([code, kept, facts])).digest('hex');
  let saved = null;
  for (let attempt = 0; attempt < 3 && !saved; attempt += 1) {
    try {
      saved = (await db.query(
        `INSERT INTO whatsapp_shuffle_decks (code, deck_key, property_ids, facts, lang)
         VALUES ($1, $2, $3::uuid[], $4::jsonb, $5)
         ON CONFLICT (deck_key) DO UPDATE
            SET times_sent = whatsapp_shuffle_decks.times_sent + 1, last_sent_at = NOW()
         RETURNING code, lang, facts, property_ids::text[] AS ids, created_at`,
        [newCode(), deckKey, kept, JSON.stringify(facts), code]
      )).rows[0];
    } catch (error) {
      // The same seven letters twice: another seven.
      if (error?.code !== '23505' || attempt === 2) throw error;
    }
  }
  if (!saved || !isCode(saved.code)) return null;
  return { ...deckFromRow(saved), rows };
}

function deckFromRow(row = {}) {
  const facts = row.facts && typeof row.facts === 'object' ? row.facts : {};
  return {
    code: String(row.code || ''),
    lang: words.langOf(row.lang),
    ids: Array.isArray(row.ids) ? row.ids.map((id) => String(id).toLowerCase()) : [],
    facts,
    createdAt: row.created_at || null
  };
}

async function readDeck(db, code = '') {
  const clean = String(code || '').trim().toLowerCase();
  if (!isCode(clean)) return null;
  const found = await db.query(
    'SELECT code, lang, facts, property_ids::text[] AS ids, created_at FROM whatsapp_shuffle_decks WHERE code = $1 LIMIT 1',
    [clean]
  );
  return found.rows[0] ? deckFromRow(found.rows[0]) : null;
}

/**
 * A deck as it is now, for its page: a property taken off since is not on the
 * cards any more, and the numbers say so.
 */
async function openDeck(db, code = '', deps = {}) {
  const deck = await readDeck(db, code);
  if (!deck) return null;
  const rows = await (deps.publicRowsInOrder || publicRowsInOrder)(deck.ids);
  const close = {};
  for (const id of Object.keys(deck.facts.notes || {})) close[id] = true;
  const counts = countsOf({
    rows,
    close,
    wantedExact: Number(deck.facts.exact) || 0,
    total: Number(deck.facts.total) || 0
  });
  return {
    ...deck,
    rows,
    facts: { ...deck.facts, ...counts, agents: rows.filter(isAgents).length, online: rows.filter(isOnline).length }
  };
}

/** Somebody opened it: counted, for how well the cards work. Never who. */
async function noteDeckOpened(db, code = '') {
  if (!isCode(code)) return;
  await db.query(
    'UPDATE whatsapp_shuffle_decks SET opens = opens + 1, opened_at = COALESCE(opened_at, NOW()) WHERE code = $1',
    [code]
  );
}

/** How many links went out and how many were opened, for King. */
async function deckStats(db, { days = 7 } = {}) {
  const window = Math.min(180, Math.max(1, Math.round(Number(days) || 7)));
  const row = (await db.query(
    `SELECT COUNT(*)::int AS decks, COALESCE(SUM(times_sent), 0)::int AS sent,
            COUNT(*) FILTER (WHERE opens > 0)::int AS opened, COALESCE(SUM(opens), 0)::int AS opens
       FROM whatsapp_shuffle_decks
      WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')`,
    [window]
  )).rows[0] || {};
  return { days: window, decks: row.decks || 0, sent: row.sent || 0, opened: row.opened || 0, opens: row.opens || 0 };
}

/** Links nobody has been sent for half a year. */
async function deleteOldDecks(db) {
  const gone = await db.query(
    "DELETE FROM whatsapp_shuffle_decks WHERE last_sent_at < NOW() - ($1::int * INTERVAL '1 day')",
    [KEPT_DAYS]
  );
  return gone.rowCount || 0;
}

/** Once after a start and once a day. */
function startDeckCleaner(db, { bootDelayMs = 60_000, everyMs = 24 * 60 * 60 * 1000 } = {}) {
  const run = async () => {
    try {
      const gone = await deleteOldDecks(db);
      if (gone) logger.info('Old WhatsApp search links deleted', { gone });
    } catch (error) {
      logger.warn('Old WhatsApp search links were not looked over', { error: error.message || String(error) });
    }
  };
  const first = setTimeout(run, bootDelayMs);
  first.unref?.();
  const timer = setInterval(run, everyMs);
  timer.unref?.();
  return { stop: () => { clearTimeout(first); clearInterval(timer); } };
}

function hostOf(homeUrl = '') {
  return cleanText(homeUrl).replace(/\/+$/, '').replace(/^https?:\/\//i, '') || 'makaug.com';
}

/** The full address: a phone makes a link of it, with its preview, wherever it is pasted. */
function deckUrl(code = '', homeUrl = '') {
  const base = cleanText(homeUrl).replace(/\/+$/, '');
  return `${/^https?:\/\//i.test(base) ? base : `https://${hostOf(homeUrl)}`}/s/${code}`;
}

/** The decks a message of ours has links to, in order. */
function deckCodesInText(text = '', homeUrl = '') {
  const host = hostOf(homeUrl).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = String(text || '').matchAll(new RegExp(`(?:https?://)?${host}/s/([2-9bcdfghjkmnpqrstvwxyz]{7})(?![a-z0-9])`, 'ig'));
  return [...new Set(Array.from(found, (match) => match[1].toLowerCase()))];
}

/** What somebody is sent: how many we found, and the one link (assets/shuffle-deck-words.js). */
function deckMessage(deck = {}, { homeUrl = '', lang = '', ...options } = {}) {
  return words.message(deck.facts || {}, lang || deck.lang, { ...options, url: deckUrl(deck.code, homeUrl) });
}

module.exports = {
  MAX_CARDS,
  KEPT_DAYS,
  CODE_PATTERN,
  newCode,
  isCode,
  uniqueIds,
  placeFromLabel,
  publicRowsInOrder,
  agentsFirst,
  countsOf,
  createDeck,
  readDeck,
  openDeck,
  noteDeckOpened,
  deckStats,
  deleteOldDecks,
  startDeckCleaner,
  deckUrl,
  deckCodesInText,
  deckMessage,
  words
};
