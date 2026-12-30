'use strict';

/**
 * Read burned-in text from a WhatsApp listing video and compare it with the
 * caption and the listing. Runs only after the video file is already stored.
 * It does not send WhatsApp messages, touch sessions, webhooks, or Render
 * settings.
 *
 * CPU and memory (shared 0.5 CPU web container):
 *   - one listing at a time, ffmpeg under nice -n 19 on one thread
 *   - one frame every 2 seconds, at most 20, then near-duplicate frames dropped
 *   - frames scaled to 800px before OCR
 *   - whole job budget VIDEO_OCR_TIMEOUT_MS (45s). On timeout the row is
 *     marked "ocr pending" and approval is not blocked
 *   - tesseract CLI when it is installed, otherwise tesseract.js
 */

const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');
const logger = require('../config/logger');
const { trackWork } = require('../utils/eventLoopLagMonitor');

const OCR_PENDING = 'ocr pending';
const STATUS_PENDING = 'pending';
const STATUS_DONE = 'done';
// Final state for a listing whose only videos are YouTube or TikTok page links.
// Those are web pages, not video files, so ffmpeg has nothing to read.
const STATUS_NOT_CHECKABLE = 'not_checkable';
const EXTERNAL_VIDEO_PAGE = 'external_video_page';
// The frames were read but the text is noise (drone footage, grass, walls).
const STATUS_UNREADABLE = 'unreadable';
const UNREADABLE_TEXT = 'unreadable_text';
const EXTERNAL_VIDEO_PAGE_HOSTS = ['youtube.com', 'youtu.be', 'youtube-nocookie.com', 'tiktok.com'];
const FRAME_INTERVAL_SECONDS = 2;
const MAX_FRAMES = 20;
const MAX_VIDEOS = 4;
const MAX_DOWNLOAD_BYTES = 80 * 1024 * 1024;
const JOB_TIMEOUT_MS = () => Math.max(8000, parseInt(process.env.VIDEO_OCR_TIMEOUT_MS || '45000', 10) || 45000);
const FRAME_TIMEOUT_MS = () => Math.max(2000, parseInt(process.env.VIDEO_OCR_FRAME_TIMEOUT_MS || '8000', 10) || 8000);
const PRICE_TOLERANCE = 0.1;
const USD_TO_UGX = 3800;
const MIN_OVERRIDE_REASON = 8;

const queue = [];
const queued = new Set();
let draining = false;
const liveChildren = new Set();

// C08F2A / BE17A0 (31 Oct 2026): tesseract on drone and field footage returns
// pages of noise ("REE SEE SEER", "BEANE ie = ky"), and a stray "3 Bn" in it
// became a USh 3,000,000,000 price conflict. Text only counts as read from the
// video when enough of it is real words.
const OCR_KNOWN_WORDS = new Set((
  'the and for with sale rent land plot plots acre acres decimal decimals house home houses apartment apartments '
  + 'bedroom bedrooms bed beds bath bathroom bathrooms room rooms price ugx ush usd shs million billion call whatsapp '
  + 'contact title titled available location road near located kampala wakiso mukono entebbe gayaza kira ntinda '
  + 'naalya bweyogerere matugga namugongo kyaliwajjala buloba nansana mpigi jinja tororo mbarara gulu masaka '
  + 'sold per month year only now our you your this that are from new big good prime estate estates property '
  + 'properties commercial residential office shop shops hostel student students negotiable square feet size view '
  + 'buy own invest visit tel phone agent agents ready kitchen parking fenced gated tarmac miles meters metres '
  + 'free deal offer mailo freehold leasehold kibanja ettaka mbale lira hoima arua fort portal kasese '
  + 'sitting self contained furnished storey storeyed bungalow villa mansion duplex flat flats '
  + 'airbnb short stay stays nightly night ac wifi lake views munyonyo buziga bunga nabbingo nabingo '
  + 'bulenga nsambya muyenga kololo naguru bugolobi kigo lubowa bwerenga'
).split(' '));

function ocrTextIsReadable(text = '') {
  const tokens = String(text || '').toLowerCase().match(/[a-z]{2,}/g) || [];
  if (!tokens.length) return false;
  const known = tokens.filter((token) => OCR_KNOWN_WORDS.has(token));
  const distinct = new Set(known);
  return distinct.size >= 3 && known.length / tokens.length >= 0.2;
}

function database() {
  return require('../config/database');
}

function locationResolver() {
  return require('../utils/locationRegistry');
}

function niceBinary() {
  return ['/usr/bin/nice', '/bin/nice'].find((candidate) => {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return true;
    } catch (_) {
      return false;
    }
  }) || '';
}

function ffmpegBinary() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  try {
    const bin = require('ffmpeg-static');
    if (bin) return bin;
  } catch (_) { /* system ffmpeg */ }
  return 'ffmpeg';
}

function killLiveChildren() {
  for (const child of liveChildren) {
    try { child.kill('SIGKILL'); } catch (_) { /* already gone */ }
  }
  liveChildren.clear();
}

function runProcess(file, args, { timeoutMs = 15000, env = null, children = liveChildren } = {}) {
  return new Promise((resolve, reject) => {
    const nice = niceBinary();
    const useNice = Boolean(nice) && /ffmpeg|tesseract/i.test(path.basename(file));
    const command = useNice ? nice : file;
    const commandArgs = useNice ? ['-n', '19', file, ...args] : args;
    const child = spawn(command, commandArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, OMP_THREAD_LIMIT: '1', ...(env || {}) }
    });
    children.add(child);
    const stdout = [];
    const stderr = [];
    let settled = false;
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch (_) { /* ignore */ }
      finish(Object.assign(new Error('process timed out'), { code: 'OCR_TIMEOUT' }));
    }, timeoutMs);
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      children.delete(child);
      if (error) reject(error);
      else resolve(value);
    };
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    child.on('error', (error) => finish(error));
    child.on('close', (code) => {
      const out = Buffer.concat(stdout).toString('utf8');
      const err = Buffer.concat(stderr).toString('utf8');
      if (code !== 0) {
        const error = new Error(`${path.basename(file)} exited ${code}: ${err.slice(0, 300)}`);
        error.code = code;
        error.stdout = out;
        error.stderr = err;
        finish(error);
        return;
      }
      finish(null, { stdout: out, stderr: err });
    });
  });
}

function stripPhones(value = '') {
  return String(value || '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/(?:\+?256|0)\s*7\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/g, ' ')
    .replace(/\bMK-\d{8}-[0-9A-F]{6}\b/gi, ' ');
}

function roundMoney(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : null;
}

function magnitudeMultiplier(word = '') {
  const token = String(word || '').toLowerCase();
  if (token === 'b' || token === 'bn' || token === 'billion') return 1_000_000_000;
  if (token === 'm' || token === 'mn' || token === 'million' || token === 'millions') return 1_000_000;
  return 1;
}

function currencyFromToken(token = '') {
  const value = String(token || '').toLowerCase();
  if (!value) return null;
  if (value === '$' || value === 'usd' || value === 'us$') return 'USD';
  return 'UGX';
}

function magnitudeNumber(raw = '') {
  const value = String(raw || '').replace(/[ \t]/g, '');
  const comma = value.match(/^([0-9]+),([0-9]+)$/);
  if (comma) return Number(comma[2].length === 3 ? `${comma[1]}${comma[2]}` : `${comma[1]}.${comma[2]}`);
  return Number(value.replace('\u00b7', '.'));
}

function parsePrices(text = '') {
  const source = stripPhones(text);
  const found = [];
  // 27 Oct 2026 (MK-…A64E8E): video text read "UGX 1.4 billion" as
  // "UGX 1,4 billion" / "1. 4 billion", and the reader kept only "4 billion".
  // A comma, middle dot or spaced point between digits is a decimal point,
  // except a comma followed by exactly three digits (thousands: 1,400 million).
  const withMagnitude = /(?:(usd|us\$|\$|ugx|ush|ugshs|shs)\s*)?([0-9]+(?:(?:[ \t]*[.\u00b7][ \t]*|,)[0-9]+)?)\s*(billion|bn|million|millions|mn|m)\b/gi;
  let match = withMagnitude.exec(source);
  while (match) {
    const amount = roundMoney(magnitudeNumber(match[2]) * magnitudeMultiplier(match[3]));
    if (amount && amount >= 1000) {
      found.push({ amount, currency: currencyFromToken(match[1]) || 'UGX' });
    }
    match = withMagnitude.exec(source);
  }
  const plain = /(?:(usd|us\$|\$|ugx|ush|ugshs|shs)\s+)([0-9][0-9,]*(?:\.[0-9]+)?)\b(?![ \t]*[.,\u00b7]?[ \t]*[0-9]*\s*(?:billion|bn|million|millions|mn|m)\b)/gi;
  match = plain.exec(source);
  while (match) {
    const amount = roundMoney(String(match[2]).replace(/,/g, ''));
    if (amount && amount >= 1000) found.push({ amount, currency: currencyFromToken(match[1]) || 'UGX' });
    match = plain.exec(source);
  }
  return found;
}

function choosePrice(prices = []) {
  if (!prices.length) return { price: null, currency: null };
  const counts = new Map();
  prices.forEach((item) => {
    const key = `${item.currency}:${item.amount}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  let best = prices[0];
  let bestCount = 0;
  prices.forEach((item) => {
    const count = counts.get(`${item.currency}:${item.amount}`) || 0;
    if (count > bestCount) {
      best = item;
      bestCount = count;
    }
  });
  // 27 Oct 2026 (MK-…A64E8E): OCR of "UGX 1.4 billion" gave "4 billion" once
  // and "14 billion" once, and the first fragment won. When different amounts
  // are read equally often the price is unknown, not the first one seen.
  const tied = [...counts.entries()].some(([key, count]) => (
    count === bestCount && key !== `${best.currency}:${best.amount}`
  ));
  if (tied) return { price: null, currency: null, ambiguous: true };
  return { price: best.amount, currency: best.currency };
}

function firstNumber(text, pattern) {
  const match = String(text || '').match(pattern);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

// "Prime plot … 33 decimals suitable for all projects, apartments, hotel,
// offices" (21 Dec 2026) says what the land could take, not what is on it:
// the video was read as an apartment, approval was blocked, and the plot was
// turned down. Land said to suit buildings is land, unless the words say
// something is built there.
const LAND_WORDS = /\b(?:land|plots?|acres?|arces?|decimals?|kibanja|bibanja)\b|\b(?:private\s+)?mai[lk]o\s+(?:land|fand)\b|decimals?/;
const SUITS_WORDS = /\b(?:suit(?:able|s|ed)?|suitat\w*|good\s+for|ideal\s+for|best\s+for|best\s+use|perfect\s+for|fit\s+for|great\s+for|recommended\s+for|can\s+(?:make|host|take|accommodate)|for\s+all\s+projects)\b/;
const BUILT_WORDS = /\b(?:bed\s*rooms?|bedroomed|sitting\s+room|built|furnished|self[-\s]?contained|already\s+(?:has|have)|with\s+(?:a|an|\d+|two|three|four)?\s*(?:house|home|building|rentals?|units?|rooms?)|(?:house|building|rentals?|units?)\s+(?:on|sitting\s+on|seated\s+on))\b/;

// Land adverts that mention a house sitting on the land ("1 acre of private
// mailo land for sale ... with the house of bedrooms") are still land sales,
// including common OCR typos ("arce", "maiko fand"). A house advert that names
// its plot size ("3 bedroom house for sale on 15 decimals") stays a house.
const PRIMARY_LAND_WITH_HOUSE_RE = /\b(?:\d+(?:\.\d+)?\s*(?:acres?|arces?|decimals?)\s+(?:of\s+)?(?:(?:private\s+)?mai[lk]o\s+)?(?:land|fand|plots?)|(?:private\s+)?mai[lk]o\s+(?:land|fand)|(?:land|fand|plots?)\s+(?:for\s+sale|on\s+sale|selling|available))\b[\s\S]*\b(?:with|has|have|includes?|including)\s+(?:a|an|the|an?\s+old|an?\s+existing)?\s*(?:house|home|bungalow|cottage|structure|building)\b/;

// In Uganda, "flat house" means a single-storey house (bungalow), not an
// apartment, and "flat land/plot" describes level terrain.
const APARTMENT_KIND_RE = /\b(?:apartments?|condos?|flats?(?![-\s]+(?:houses?|homes?|roof(?:ed)?|land|plots?|terrain|ground)\b))\b/;

function parsePropertyKind(text = '') {
  const lower = String(text || '').toLowerCase();
  if (LAND_WORDS.test(lower) && SUITS_WORDS.test(lower) && !BUILT_WORDS.test(lower)) return 'land';
  if (PRIMARY_LAND_WITH_HOUSE_RE.test(lower)) return 'land';
  if (APARTMENT_KIND_RE.test(lower)) return 'apartment';
  if (/\b(warehouse|office|shop|retail|commercial)\b/.test(lower)) return 'commercial';
  if (/\b(house|home|bungalow|villa|mansion|duplex)\b/.test(lower)) return 'house';
  if (/\b(land|plot|plots|acre|acres|arce|arces|decimal|decimals)\b|\b(?:private\s+)?mai[lk]o\s+(?:land|fand)\b/.test(lower)) return 'land';
  return null;
}

const ROAD_CORRIDOR_SUFFIX_RE = /^(?:road|rd|highway|hwy|street|avenue|ave|bypass|expressway)\b/i;

function locationOnlyNamedAsRoad(text = '', placeName = '') {
  const escaped = String(placeName || '').trim().toLowerCase().replace(/[.*+?^$()|[\]\\]/g, '\\$&');
  if (!escaped) return false;
  const re = new RegExp(`\\b${escaped}\\b`, 'gi');
  const source = String(text || '');
  let sawAny = false;
  let match = re.exec(source);
  while (match) {
    sawAny = true;
    const after = source.slice(match.index + match[0].length).replace(/^[\s,.-]+/, '');
    if (!ROAD_CORRIDOR_SUFFIX_RE.test(after)) return false;
    match = re.exec(source);
  }
  return sawAny;
}

function parseLocation(text = '') {
  const value = String(text || '').trim();
  if (!value) return null;
  try {
    const resolved = locationResolver().resolveCanonicalUgandaLocationFromText(value);
    if (resolved?.status === 'matched' && resolved.match?.name) {
      // "along Masaka road" names the highway corridor out of Kampala/Wakiso,
      // not a property inside Masaka district. Ignore a match that only
      // appears immediately before "road"/"highway".
      if (locationOnlyNamedAsRoad(value, resolved.match.name)) return null;
      return {
        name: resolved.match.name,
        district: resolved.match.district || null,
        key: resolved.match.key || null,
        level: resolved.match.level || null
      };
    }
  } catch (error) {
    logger.warn('Video caption location parse skipped', { error: error.message });
  }
  return null;
}

function parseListingCategory(text = '') {
  const source = String(text || '');
  if (/\b(?:airbnb|air\s*bnb|short[\s-]*stay|short[\s-]*term|per\s+night|nightly|\/?\s*night|a\s+night)\b/i.test(source)) {
    return 'short_stay';
  }
  if (/\b(?:for\s+rent|to\s+let|per\s+month|monthly|\/?\s*month)\b/i.test(source)) {
    return 'rent';
  }
  if (/\b(?:for\s+sale|on\s+sale|quick\s+sale|selling\s+(?:price|at)|agreement\s+sale|bank\s+pressure\s+sale)\b/i.test(source)) {
    return 'sale';
  }
  return null;
}

function parseListingFacts(text = '') {
  const source = String(text || '');
  const price = choosePrice(parsePrices(source));
  const acres = firstNumber(source, /(\d+(?:\.\d+)?)\s*acres?\b/i);
  const decimals = firstNumber(source, /(\d+(?:\.\d+)?)\s*decimals?\b/i);
  const sqm = firstNumber(source, /(\d+(?:\.\d+)?)\s*(?:sqm|sq\.?\s*m|square\s*met(?:re|er)s?)\b/i);
  const beds = firstNumber(source, /(\d+)\s*[- ]?\s*(?:bed\s*rooms?|bedrooms?|beds?|bdrm)\b/i);
  const location = parseLocation(source);
  const type = parsePropertyKind(source);
  const category = parseListingCategory(source);
  return {
    price: price.price,
    currency: price.currency,
    acres,
    decimals,
    sqm,
    beds,
    location,
    type,
    category
  };
}

function acresOf(facts = {}) {
  if (Number(facts.acres) > 0) return Number(facts.acres);
  if (Number(facts.decimals) > 0) return Number(facts.decimals) / 100;
  if (Number(facts.sqm) > 0) return Number(facts.sqm) / 4046.86;
  return null;
}

function normPlace(value = '') {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function locationsCompatible(video, other) {
  if (!video?.name || !other?.name) return true;
  if (video.key && other.key && video.key === other.key) return true;
  const left = normPlace(video.name);
  const right = normPlace(other.name);
  if (!left || !right) return true;
  if (left === right || left.includes(right) || right.includes(left)) return true;
  if (video.district && normPlace(video.district) === right) return true;
  if (other.district && normPlace(other.district) === left) return true;
  return false;
}

function priceInUgx(facts = {}) {
  const amount = Number(facts.price);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return String(facts.currency || 'UGX').toUpperCase() === 'USD' ? amount * USD_TO_UGX : amount;
}

function formatPrice(facts = {}) {
  if (!facts?.price) return '';
  const currency = facts.currency || 'UGX';
  return `${currency} ${Number(facts.price).toLocaleString('en-UG')}`;
}

function formatSize(facts = {}) {
  if (Number(facts.acres) > 0) return `${facts.acres} acres`;
  if (Number(facts.decimals) > 0) return `${facts.decimals} decimals`;
  if (Number(facts.sqm) > 0) return `${facts.sqm} sqm`;
  if (Number(facts.beds) > 0) return `${facts.beds} bedrooms`;
  return '';
}

function pricesConflict(video, other) {
  const left = priceInUgx(video);
  const right = priceInUgx(other);
  if (!left || !right) return null;
  const diff = Math.abs(left - right);
  if (diff <= Math.max(1000, Math.max(left, right) * PRICE_TOLERANCE)) return null;
  return { video: formatPrice(video), other: formatPrice(other) };
}

function closeAcres(left, right) {
  const diff = Math.abs(left - right);
  return diff <= Math.max(0.05, Math.max(left, right) * PRICE_TOLERANCE);
}

function sizeConflict(video, other) {
  const videoAcres = acresOf(video);
  const otherAcres = acresOf(other);
  if (videoAcres && otherAcres) {
    if (!closeAcres(videoAcres, otherAcres)) {
      return { video: formatSize({ acres: Number(videoAcres.toFixed(2)) }), other: formatSize({ acres: Number(otherAcres.toFixed(2)) }) };
    }
    return null;
  }
  if (video.beds && other.beds && Number(video.beds) !== Number(other.beds)) {
    return { video: `${video.beds} bedrooms`, other: `${other.beds} bedrooms` };
  }
  if (videoAcres && other.beds && !otherAcres) {
    return { video: formatSize(video), other: `${other.beds} bedrooms` };
  }
  if (video.beds && otherAcres && !videoAcres && !other.beds) {
    return { video: `${video.beds} bedrooms`, other: formatSize(other) };
  }
  return null;
}

function typesCompatible(videoType, otherType) {
  if (!videoType || !otherType) return true;
  return videoType === otherType;
}

function conflictFacts(videoFacts = {}, otherFacts = {}, against = 'caption') {
  const conflicts = [];
  const push = (dimension, video, other) => {
    if (!video || !other) return;
    conflicts.push({
      dimension,
      against,
      video: String(video),
      other: String(other),
      message: `${dimension[0].toUpperCase()}${dimension.slice(1)}: video says ${video} but the ${against} says ${other}.`
    });
  };
  if (videoFacts.location?.name && otherFacts.location?.name && !locationsCompatible(videoFacts.location, otherFacts.location)) {
    push('location', videoFacts.location.name, otherFacts.location.name);
  }
  const price = pricesConflict(videoFacts, otherFacts);
  if (price) push('price', price.video, price.other);
  const size = sizeConflict(videoFacts, otherFacts);
  if (size) push('size', size.video, size.other);
  if (!typesCompatible(videoFacts.type, otherFacts.type)) push('type', videoFacts.type, otherFacts.type);
  if (videoFacts.category && otherFacts.category && videoFacts.category !== otherFacts.category) {
    push('category', videoFacts.category.replace('_', ' '), otherFacts.category.replace('_', ' '));
  }
  return conflicts;
}

function formatCategoryLabel(value = '') {
  if (value === 'short_stay') return 'short stay / Airbnb';
  return String(value || '').replace(/_/g, ' ');
}

function normalizePerVideoEntries(perVideo = []) {
  if (!Array.isArray(perVideo)) return [];
  return perVideo
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry, idx) => {
      const text = String(entry.text || '').trim();
      const readable = typeof entry.readable === 'boolean'
        ? entry.readable
        : Boolean(text && ocrTextIsReadable(text));
      const facts = text && readable
        ? parseListingFacts(text)
        : (entry.facts && typeof entry.facts === 'object' ? entry.facts : {});
      return {
        index: Number(entry.index) || idx + 1,
        url: String(entry.url || '').trim(),
        text,
        readable,
        frameCount: Number(entry.frameCount || entry.frame_count || 0) || 0,
        facts
      };
    });
}

function crossVideoConflicts(perVideo = [], listingFacts = null) {
  const entries = normalizePerVideoEntries(perVideo);
  if (entries.length < 2) return [];
  const conflicts = [];
  const primary = entries[0];
  const primaryFacts = primary.facts || {};
  for (let i = 1; i < entries.length; i += 1) {
    const extra = entries[i];
    const extraFacts = extra.facts || {};
    if (!hasVideoFacts(extraFacts)) continue;
    const label = `Video ${extra.index}`;
    const pushMismatch = (dimension, extraVal, baseVal, baseLabel = 'Video 1', against = 'video_1') => {
      conflicts.push({
        dimension,
        against,
        video_index: extra.index,
        video: `${label}: ${extraVal}`,
        other: `${baseLabel}: ${baseVal}`,
        message: `${label} describes a different property than ${baseLabel} (${dimension}: ${label} says ${extraVal}, ${baseLabel} says ${baseVal}).`
      });
    };
    if (hasVideoFacts(primaryFacts)) {
      if (extraFacts.location?.name && primaryFacts.location?.name && !locationsCompatible(extraFacts.location, primaryFacts.location)) {
        pushMismatch('location', extraFacts.location.name, primaryFacts.location.name);
      }
      if (!typesCompatible(extraFacts.type, primaryFacts.type)) {
        pushMismatch('type', extraFacts.type, primaryFacts.type);
      }
      if (extraFacts.category && primaryFacts.category && extraFacts.category !== primaryFacts.category) {
        pushMismatch('category', formatCategoryLabel(extraFacts.category), formatCategoryLabel(primaryFacts.category));
      }
      const priceDiff = pricesConflict(extraFacts, primaryFacts);
      if (priceDiff) {
        pushMismatch('price', priceDiff.video, priceDiff.other);
      }
    }
    if (listingFacts && hasVideoFacts(listingFacts)) {
      if (extraFacts.location?.name && listingFacts.location?.name && !locationsCompatible(extraFacts.location, listingFacts.location)) {
        pushMismatch('location', extraFacts.location.name, listingFacts.location.name, 'the listing', 'listing');
      }
      if (!typesCompatible(extraFacts.type, listingFacts.type)) {
        pushMismatch('type', extraFacts.type, listingFacts.type, 'the listing', 'listing');
      }
      if (extraFacts.category && listingFacts.category && extraFacts.category !== listingFacts.category) {
        pushMismatch('category', formatCategoryLabel(extraFacts.category), formatCategoryLabel(listingFacts.category), 'the listing', 'listing');
      }
      const priceDiff = pricesConflict(extraFacts, listingFacts);
      if (priceDiff) {
        pushMismatch('price', priceDiff.video, priceDiff.other, 'the listing', 'listing');
      }
    }
  }
  return dedupeConflicts(conflicts);
}

function dedupeConflicts(conflicts = []) {
  const seen = new Set();
  return conflicts.filter((item) => {
    const key = `${item.dimension}:${item.against}:${item.video}:${item.other}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function listingRecord(property = {}) {
  const extra = property.extra_fields && typeof property.extra_fields === 'object' ? property.extra_fields : {};
  return { ...property, extra_fields: extra };
}

function factsFromListing(property = {}) {
  const row = listingRecord(property);
  const parsed = parseListingFacts([
    row.title,
    row.description,
    row.area,
    row.address,
    row.property_type
  ].filter(Boolean).join('\n'));
  const columnPrice = Number(row.price);
  const originalPrice = Number(row.price_original);
  const originalCurrency = String(row.price_original_currency || row.extra_fields.price_original_currency || '').trim().toUpperCase();
  const useOriginalPrice = Number.isFinite(originalPrice) && originalPrice > 1 && originalCurrency && originalCurrency !== 'UGX';
  const price = useOriginalPrice
    ? originalPrice
    : (Number.isFinite(columnPrice) && columnPrice > 1 ? columnPrice : parsed.price);
  const currency = useOriginalPrice
    ? originalCurrency
    : (Number.isFinite(columnPrice) && columnPrice > 1
      ? String(row.price_currency || 'UGX').trim().toUpperCase()
      : (originalCurrency || parsed.currency || (price ? 'UGX' : null)));
  const bedrooms = row.bedrooms === null || row.bedrooms === undefined || row.bedrooms === ''
    ? parsed.beds
    : Number(row.bedrooms);
  let acres = parsed.acres;
  const landValue = Number(row.land_size_value);
  const landUnit = String(row.land_size_unit || '').toLowerCase();
  if (Number.isFinite(landValue) && landValue > 0) {
    if (landUnit.includes('decimal')) acres = landValue / 100;
    else if (!landUnit || landUnit.includes('acre')) acres = landValue;
  }
  const columnKind = parsePropertyKind(row.property_type || '');
  const type = columnKind
    || (String(row.listing_type || '').toLowerCase() === 'land' ? 'land' : null)
    || parsed.type;
  const location = parseLocation(row.area || '') || (row.area ? {
    name: row.area,
    district: row.district || null,
    key: null,
    level: 'area'
  } : parsed.location);
  const rawListingType = String(row.listing_type || '').trim().toLowerCase();
  const category = rawListingType === 'rent'
    ? 'rent'
    : (rawListingType === 'sale' || rawListingType === 'land' ? 'sale' : (parsed.category || null));
  return {
    price: price || null,
    currency: currency ? String(currency).toUpperCase() : null,
    acres: acres || null,
    decimals: parsed.decimals,
    sqm: parsed.sqm,
    beds: Number.isFinite(bedrooms) ? bedrooms : null,
    location,
    type,
    category
  };
}

function captionTextFromProperty(property = {}) {
  const extra = listingRecord(property).extra_fields;
  return String(extra.source_caption_display || extra.source_caption || extra.caption || '').trim();
}

function allVideoUrls(property = {}) {
  const extra = listingRecord(property).extra_fields;
  const values = [
    ...(Array.isArray(extra.video_urls) ? extra.video_urls : []),
    extra.video_url
  ];
  return [...new Set(values.map((value) => String(value || '').trim()).filter((value) => {
    try { return new URL(value).protocol === 'https:'; } catch { return false; }
  }))];
}

function videoUrlsFromProperty(property = {}) {
  return allVideoUrls(property).slice(0, MAX_VIDEOS);
}

function isExternalVideoPage(url = '') {
  let host = '';
  try { host = new URL(String(url || '')).hostname.toLowerCase(); } catch { return false; }
  return EXTERNAL_VIDEO_PAGE_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

// Video files we can download and read. YouTube and TikTok page links are left out.
function ocrableVideoUrls(property = {}) {
  return allVideoUrls(property).filter((url) => !isExternalVideoPage(url)).slice(0, MAX_VIDEOS);
}

function hasVideoFacts(facts = {}) {
  return Boolean(facts?.price || facts?.location?.name || facts?.type || facts?.category || facts?.beds || acresOf(facts));
}

function referencePriceTextsFromProperty(property = null) {
  if (!property || typeof property !== 'object') return [];
  const extra = listingRecord(property).extra_fields;
  return [
    extra.video_on_screen_text,
    extra.source_caption_display,
    extra.source_caption,
    extra.caption
  ].map((value) => String(value || '').trim()).filter(Boolean);
}

// OCR frequently drops the decimal dot in "1.5bn" -> "15bn" or "1.4bn" -> "14bn".
// When the video OCR reads a clean 2-digit UGX billion figure (11bn–99bn) with
// no decimal dot, and the listing's own on-screen text or source caption has
// the exact 1/10th decimal billion price (e.g. 1.5bn), prefer the decimal price.
function reconcileDroppedDecimalPrice(facts = {}, ocrText = '', property = null) {
  if (!facts || typeof facts !== 'object') return facts;
  const currency = String(facts.currency || 'UGX').toUpperCase();
  const price = Number(facts.price);
  if (currency !== 'UGX' || !Number.isFinite(price)) return facts;
  const billions = price / 1_000_000_000;
  if (!Number.isInteger(billions) || billions < 11 || billions > 99) return facts;
  // Require that the OCR text actually had the integer billion token without a decimal.
  const rawTokenRe = new RegExp(`(?:^|[^\\d.,])(${billions})\\s*(?:bn|b|billion)\\b`, 'i');
  if (ocrText && !rawTokenRe.test(String(ocrText))) return facts;
  const expectedDecimal = Math.round(price / 10);
  const refTexts = referencePriceTextsFromProperty(property);
  for (const refText of refTexts) {
    const refPrices = parsePrices(refText);
    const hasDecimalMatch = refPrices.some(
      (item) => String(item.currency || 'UGX').toUpperCase() === 'UGX' && Math.abs(Number(item.amount) - expectedDecimal) <= 1000
    );
    if (hasDecimalMatch) {
      return { ...facts, price: expectedDecimal };
    }
  }
  return facts;
}

// Facts from the stored video text, read with today's parser, so a parser fix
// also corrects records read before it (stored parsed_facts can be stale).
function videoFactsForRecord(record = null, property = null) {
  if (!record) return {};
  if (record.status === STATUS_UNREADABLE) return {};
  const text = String(record.ocr_text || record.text || '').trim();
  // Records stored before the readability check still hold the noise.
  if (text && !ocrTextIsReadable(text)) return {};
  const baseFacts = text ? parseListingFacts(text) : (record.parsed_facts || record.facts || {});
  return reconcileDroppedDecimalPrice(baseFacts, text, property);
}

function perVideoForRecord(record = null, property = {}) {
  if (!record) return [];
  const raw = Array.isArray(record.per_video)
    ? record.per_video
    : (Array.isArray(record.parsed_facts?._per_video) ? record.parsed_facts._per_video : []);
  const entries = normalizePerVideoEntries(raw);
  const currentUrls = allVideoUrls(property);
  if (!currentUrls.length) return entries;
  return entries.filter((item) => !item.url || currentUrls.includes(item.url));
}

function decideVideoCaptionApproval({
  record = null,
  property = {},
  overrideRequested = false,
  overrideReason = ''
} = {}) {
  if (!record || record.status !== STATUS_DONE) return { blocked: false, conflicts: [] };
  if (record.override?.reason || record.resolution?.kind) return { blocked: false, conflicts: [] };
  const videoFacts = videoFactsForRecord(record, property);
  const captionFacts = parseListingFacts(captionTextFromProperty(property));
  const listingFacts = factsFromListing(property);
  const perVideo = perVideoForRecord(record, property);
  const multiVideoConflicts = crossVideoConflicts(perVideo, listingFacts);
  if (!hasVideoFacts(videoFacts) && !multiVideoConflicts.length) return { blocked: false, conflicts: [] };
  const listingConflicts = hasVideoFacts(videoFacts) ? conflictFacts(videoFacts, listingFacts, 'listing') : [];
  const captionConflicts = hasVideoFacts(videoFacts) ? conflictFacts(videoFacts, captionFacts, 'caption') : [];
  const blockingConflicts = dedupeConflicts([...multiVideoConflicts, ...listingConflicts]);
  const conflicts = dedupeConflicts([...blockingConflicts, ...captionConflicts]);
  if (!blockingConflicts.length) {
    return {
      blocked: false,
      conflicts: [],
      caption_conflicts: captionConflicts,
      cleared_by_edit: conflicts.length > 0 || (Array.isArray(record.conflicts) && record.conflicts.length > 0),
      persist: (Array.isArray(record.conflicts) && record.conflicts.length) || captionConflicts.length
        ? { kind: 'listing_edit' }
        : null
    };
  }
  const reason = String(overrideReason || '').replace(/\s+/g, ' ').trim();
  if (overrideRequested && reason.length >= MIN_OVERRIDE_REASON) {
    return {
      blocked: false,
      conflicts,
      override: { reason, at: new Date().toISOString() },
      persist: { kind: 'override', reason }
    };
  }
  return { blocked: conflicts.length > 0, conflicts, caption_conflicts: captionConflicts, listing_conflicts: listingConflicts };
}

function sampleTimestamps(durationSeconds, { interval = FRAME_INTERVAL_SECONDS, maxFrames = MAX_FRAMES } = {}) {
  const duration = Number(durationSeconds);
  const step = Number(interval) > 0 ? Number(interval) : FRAME_INTERVAL_SECONDS;
  const cap = Math.max(1, Math.min(30, Number(maxFrames) || MAX_FRAMES));
  if (!Number.isFinite(duration) || duration <= 0) return [0];
  const times = [];
  let cursor = Math.min(0.4, Math.max(0, duration / 2));
  while (times.length < cap && cursor < duration) {
    times.push(Math.round(Math.min(cursor, Math.max(0, duration - 0.05)) * 100) / 100);
    cursor += step;
  }
  return [...new Set(times)];
}

function hammingDistance(left = '', right = '') {
  if (!left || !right || left.length !== right.length) return 1;
  let distance = 0;
  for (let index = 0; index < left.length; index += 1) distance += left[index] === right[index] ? 0 : 1;
  return distance / left.length;
}

function dedupeFrameHashes(frames = [], minimumDistance = 0.08) {
  const kept = [];
  frames.forEach((frame) => {
    if (!frame) return;
    if (!frame.hash) {
      kept.push(frame);
      return;
    }
    const near = kept.some((item) => item.hash && hammingDistance(item.hash, frame.hash) < minimumDistance);
    if (!near) kept.push(frame);
  });
  return kept.slice(0, MAX_FRAMES);
}

function combineOcrText(parts = []) {
  const seen = new Set();
  const lines = [];
  parts.forEach((part) => {
    String(part || '').split(/\n+/).forEach((line) => {
      const clean = line.replace(/\s+/g, ' ').trim();
      if (clean.length < 2) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      lines.push(clean);
    });
  });
  return lines.join('\n').slice(0, 12000);
}

const NOT_CHECKABLE_NOTE = "Can't read text from a YouTube or TikTok link. Watch the video to check it.";

function recordTextReadable(record = {}) {
  if (record.status === STATUS_UNREADABLE) return false;
  const text = String(record.ocr_text || record.text || '').trim();
  return !text || ocrTextIsReadable(text);
}

const UNREADABLE_NOTE = "The video was checked, but no clear text could be read from it. Watch the video to check it.";

function publicOcrText(record = {}, status = '') {
  if (status === STATUS_NOT_CHECKABLE) return record.ocr_text || record.text || NOT_CHECKABLE_NOTE;
  if (status === STATUS_UNREADABLE) return UNREADABLE_NOTE;
  const text = record.ocr_text || record.text || '';
  return text && !ocrTextIsReadable(text) ? UNREADABLE_NOTE : text;
}

function publicOcrView(record = null, property = null) {
  if (!record) return null;
  const status = record.status || STATUS_PENDING;
  const facts = videoFactsForRecord(record, property);
  let conflicts = Array.isArray(record.conflicts) && recordTextReadable(record) ? record.conflicts : [];
  if (property && typeof property === 'object') {
    if (status === STATUS_DONE) {
      const decision = decideVideoCaptionApproval({ record, property });
      conflicts = decision.blocked ? (decision.conflicts || []) : [];
    } else {
      conflicts = [];
    }
  }
  return {
    status,
    // The staff panel shows `text` under "Read from the video". For a page link
    // there is no text, so say why instead of leaving it blank.
    text: publicOcrText(record, status),
    facts,
    conflicts,
    override: record.override || null,
    resolution: record.resolution || null,
    error: record.error || null,
    frame_count: record.frame_count || null,
    per_video: Array.isArray(record.per_video) ? record.per_video : (Array.isArray(record.parsed_facts?._per_video) ? record.parsed_facts._per_video : []),
    updated_at: record.updated_at || null
  };
}

function extraPatch(record) {
  return {
    video_caption_ocr: publicOcrView(record)
  };
}

async function saveVideoCaptionRecord(propertyId, record) {
  const db = database();
  const perVideoList = Array.isArray(record.per_video) ? record.per_video : [];
  const facts = JSON.stringify(record.parsed_facts || {});
  const conflicts = JSON.stringify(record.conflicts || []);
  const override = record.override ? JSON.stringify(record.override) : null;
  const resolution = record.resolution ? JSON.stringify(record.resolution) : null;
  const perVideoJson = perVideoList.length ? JSON.stringify(perVideoList) : null;
  const baseParams = [
    propertyId,
    record.status,
    record.ocr_text || null,
    facts,
    conflicts,
    override,
    resolution,
    record.frame_count || null,
    record.video_count || null,
    record.error || null
  ];
  try {
    await db.query(
      `INSERT INTO property_video_ocr (
         property_id, status, ocr_text, parsed_facts, conflicts, override, resolution,
         frame_count, video_count, error, per_video, updated_at
       ) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb,$8,$9,$10,$11::jsonb,NOW())
       ON CONFLICT (property_id) DO UPDATE SET
         status = EXCLUDED.status,
         ocr_text = EXCLUDED.ocr_text,
         parsed_facts = EXCLUDED.parsed_facts,
         conflicts = EXCLUDED.conflicts,
         override = EXCLUDED.override,
         resolution = EXCLUDED.resolution,
         frame_count = EXCLUDED.frame_count,
         video_count = EXCLUDED.video_count,
         error = EXCLUDED.error,
         per_video = EXCLUDED.per_video,
         updated_at = NOW()`,
      [...baseParams, perVideoJson]
    );
  } catch (error) {
    if (error.code === '42703') {
      try {
        await db.query(
          `INSERT INTO property_video_ocr (
             property_id, status, ocr_text, parsed_facts, conflicts, override, resolution,
             frame_count, video_count, error, updated_at
           ) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb,$8,$9,$10,NOW())
           ON CONFLICT (property_id) DO UPDATE SET
             status = EXCLUDED.status,
             ocr_text = EXCLUDED.ocr_text,
             parsed_facts = EXCLUDED.parsed_facts,
             conflicts = EXCLUDED.conflicts,
             override = EXCLUDED.override,
             resolution = EXCLUDED.resolution,
             frame_count = EXCLUDED.frame_count,
             video_count = EXCLUDED.video_count,
             error = EXCLUDED.error,
             updated_at = NOW()`,
          baseParams
        );
      } catch (fallbackError) {
        if (fallbackError.code !== '42P01') {
          logger.warn('Video caption OCR table write failed', { property_id: propertyId, error: fallbackError.message });
        }
      }
    } else if (error.code !== '42P01') {
      logger.warn('Video caption OCR table write failed', { property_id: propertyId, error: error.message });
    }
  }
  await db.query(
    `UPDATE properties
        SET extra_fields = COALESCE(extra_fields, '{}'::jsonb) || $2::jsonb
      WHERE id = $1`,
    [propertyId, JSON.stringify(extraPatch({ ...record, updated_at: new Date().toISOString() }))]
  );
}

async function loadVideoCaptionRecord(property = {}) {
  const extra = listingRecord(property).extra_fields.video_caption_ocr;
  if (!property.id) return extra || null;
  try {
    let result;
    try {
      result = await database().query(
        `SELECT property_id, status, ocr_text, parsed_facts, conflicts, override, resolution,
                frame_count, video_count, error, per_video, updated_at
           FROM property_video_ocr
          WHERE property_id = $1`,
        [property.id]
      );
    } catch (colError) {
      if (colError.code !== '42703') throw colError;
      result = await database().query(
        `SELECT property_id, status, ocr_text, parsed_facts, conflicts, override, resolution,
                frame_count, video_count, error, updated_at
           FROM property_video_ocr
          WHERE property_id = $1`,
        [property.id]
      );
    }
    if (result.rows[0]) {
      const row = result.rows[0];
      return {
        status: row.status,
        ocr_text: row.ocr_text,
        parsed_facts: row.parsed_facts || {},
        conflicts: row.conflicts || [],
        override: row.override || null,
        resolution: row.resolution || null,
        frame_count: row.frame_count,
        video_count: row.video_count,
        per_video: Array.isArray(row.per_video) ? row.per_video : (Array.isArray(extra?.per_video) ? extra.per_video : []),
        error: row.error,
        updated_at: row.updated_at
      };
    }
  } catch (error) {
    if (error.code !== '42P01') {
      logger.warn('Video caption OCR lookup skipped', { property_id: property.id, error: error.message });
    }
  }
  if (!extra || typeof extra !== 'object') return null;
  return {
    status: extra.status,
    ocr_text: extra.text || '',
    parsed_facts: extra.facts || {},
    conflicts: extra.conflicts || [],
    override: extra.override || null,
    resolution: extra.resolution || null,
    error: extra.error || null,
    frame_count: extra.frame_count || null,
    per_video: Array.isArray(extra.per_video) ? extra.per_video : [],
    updated_at: extra.updated_at || null
  };
}

async function evaluateVideoCaptionApproval(property, { overrideRequested = false, overrideReason = '' } = {}) {
  const record = await loadVideoCaptionRecord(property);
  return decideVideoCaptionApproval({ record, property, overrideRequested, overrideReason });
}

async function persistVideoCaptionResolution(propertyId, decision, actorId) {
  if (!decision?.persist || !propertyId) return;
  const resolution = {
    kind: decision.persist.kind,
    at: new Date().toISOString(),
    actor_id: actorId || null,
    reason: decision.persist.reason || null
  };
  const override = decision.override
    ? { ...decision.override, actor_id: actorId || null }
    : null;
  try {
    const db = database();
    await db.query(
      `UPDATE property_video_ocr
          SET conflicts = '[]'::jsonb,
              override = $2::jsonb,
              resolution = $3::jsonb,
              updated_at = NOW()
        WHERE property_id = $1`,
      [propertyId, override ? JSON.stringify(override) : null, JSON.stringify(resolution)]
    );
    await db.query(
      `UPDATE properties
          SET extra_fields = jsonb_set(
                jsonb_set(
                  jsonb_set(
                    COALESCE(extra_fields, '{}'::jsonb),
                    '{video_caption_ocr,conflicts}',
                    '[]'::jsonb,
                    true
                  ),
                  '{video_caption_ocr,override}',
                  COALESCE($2::jsonb, 'null'::jsonb),
                  true
                ),
                '{video_caption_ocr,resolution}',
                $3::jsonb,
                true
              )
        WHERE id = $1`,
      [propertyId, override ? JSON.stringify(override) : null, JSON.stringify(resolution)]
    );
  } catch (error) {
    logger.warn('Video caption OCR resolution was not stored', { property_id: propertyId, error: error.message });
  }
}

const LIVE_CONFLICT_SQL = `
  SELECT p.id, p.inquiry_reference, p.status, p.title, p.area, p.district, p.price,
         p.lister_name, p.lister_phone, p.source,
         o.status AS ocr_status, o.ocr_text, o.parsed_facts, o.conflicts, o.updated_at
    FROM property_video_ocr o
    JOIN properties p ON p.id = o.property_id
   WHERE p.status IN ('pending', 'approved')
     AND o.override IS NULL
     AND o.resolution IS NULL
     AND jsonb_typeof(o.conflicts) = 'array'
     AND jsonb_array_length(o.conflicts) > 0
   ORDER BY o.updated_at DESC
   LIMIT 200`;

const BACKFILL_LIST_SQL = `
  SELECT id, report_id, property_id, inquiry_reference, listing_status, video_url,
         caption_text, ocr_text, caption_facts, video_facts, listing_facts, conflicts, created_at
    FROM video_ocr_review_items
   ORDER BY created_at DESC
   LIMIT 200`;

function mapLiveConflict(row) {
  return {
    source: 'import',
    id: row.id,
    inquiry_reference: row.inquiry_reference,
    status: row.status,
    title: row.title,
    area: row.area,
    district: row.district,
    price: row.price,
    lister_name: row.lister_name,
    lister_phone: row.lister_phone,
    listing_source: row.source,
    ocr_status: row.ocr_status,
    ocr_text: row.ocr_text,
    facts: row.parsed_facts || {},
    conflicts: row.conflicts || [],
    updated_at: row.updated_at
  };
}

function mapBackfillItem(row) {
  return {
    source: 'backfill',
    id: row.property_id,
    report_id: row.report_id,
    inquiry_reference: row.inquiry_reference,
    status: row.listing_status,
    video_url: row.video_url,
    caption_text: row.caption_text,
    ocr_text: row.ocr_text,
    caption_facts: row.caption_facts || {},
    video_facts: row.video_facts || {},
    listing_facts: row.listing_facts || {},
    conflicts: row.conflicts || [],
    created_at: row.created_at
  };
}

async function listVideoCaptionConflicts() {
  const db = database();
  try {
    const [live, backfill] = await Promise.all([
      db.query(LIVE_CONFLICT_SQL),
      db.query(BACKFILL_LIST_SQL)
    ]);
    return {
      items: live.rows.filter((row) => recordTextReadable({ status: row.ocr_status, ocr_text: row.ocr_text })).map(mapLiveConflict),
      backfill_items: backfill.rows.map(mapBackfillItem)
    };
  } catch (error) {
    if (error.code === '42P01') return { items: [], backfill_items: [], warning: 'migration_161_not_applied' };
    throw error;
  }
}

function parseDuration(stderr = '') {
  const match = String(stderr || '').match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!match) return 0;
  return (Number(match[1]) * 3600) + (Number(match[2]) * 60) + Number(match[3]);
}

async function videoDurationSeconds(videoPath) {
  try {
    await runProcess(ffmpegBinary(), ['-hide_banner', '-i', videoPath], { timeoutMs: 8000 });
    return 0;
  } catch (error) {
    return parseDuration(`${error.stdout || ''}\n${error.stderr || ''}`);
  }
}

async function extractFrame(videoPath, framePath, seconds) {
  await runProcess(ffmpegBinary(), [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-threads', '1',
    '-ss', String(seconds),
    '-i', videoPath,
    '-frames:v', '1',
    '-vf', "scale='min(800,iw)':-2",
    '-q:v', '5',
    framePath
  ], { timeoutMs: FRAME_TIMEOUT_MS() });
  const stat = await fsp.stat(framePath);
  if (!stat.size) throw new Error('ffmpeg produced an empty frame');
}

async function frameHash(framePath) {
  try {
    const sharp = require('sharp');
    const pixels = await sharp(framePath).rotate().resize(8, 8, { fit: 'fill' }).greyscale().raw().toBuffer();
    const values = [...pixels];
    const mean = values.reduce((total, value) => total + value, 0) / Math.max(1, values.length);
    return values.map((value) => (value >= mean ? '1' : '0')).join('');
  } catch (_) {
    const stat = await fsp.stat(framePath);
    return `size:${stat.size}`;
  }
}

let tesseractCli = null;
async function tesseractCliAvailable() {
  if (tesseractCli !== null) return tesseractCli;
  const binary = process.env.TESSERACT_PATH || 'tesseract';
  try {
    await runProcess(binary, ['--version'], { timeoutMs: 4000 });
    tesseractCli = binary;
  } catch (_) {
    tesseractCli = '';
  }
  return tesseractCli;
}

async function recognizeWithCli(imagePath, binary) {
  const result = await runProcess(binary, [imagePath, 'stdout', '-l', 'eng', '--psm', '6', '--oem', '1'], {
    timeoutMs: FRAME_TIMEOUT_MS()
  });
  return result.stdout || '';
}

let jsWorker = null;
async function recognizeWithTesseractJs(imagePath) {
  const { createWorker } = require('tesseract.js');
  if (!jsWorker) {
    jsWorker = await createWorker('eng', 1, {
      cachePath: path.join(os.tmpdir(), 'makaug-tesseract'),
      errorHandler: () => {}
    });
    await jsWorker.setParameters({ tessedit_pageseg_mode: '6' });
  }
  const result = await jsWorker.recognize(imagePath);
  return result?.data?.text || '';
}

async function terminateJsWorker() {
  if (!jsWorker) return;
  const worker = jsWorker;
  jsWorker = null;
  try { await worker.terminate(); } catch (_) { /* worker already gone */ }
}

async function recognizeFrame(imagePath) {
  const cli = await tesseractCliAvailable();
  if (cli) return recognizeWithCli(imagePath, cli);
  return recognizeWithTesseractJs(imagePath);
}

async function downloadVideo(url, outputPath, signal) {
  const response = await fetch(url, { redirect: 'follow', signal });
  if (!response.ok || !response.body) throw new Error(`video download failed (${response.status})`);
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_DOWNLOAD_BYTES) throw new Error('video is too large to OCR on this server');
  let received = 0;
  const limiter = new (require('stream').Transform)({
    transform(chunk, encoding, callback) {
      received += chunk.length;
      if (received > MAX_DOWNLOAD_BYTES) {
        callback(new Error('video is too large to OCR on this server'));
        return;
      }
      callback(null, chunk);
    }
  });
  const webBody = typeof Readable.fromWeb === 'function' ? Readable.fromWeb(response.body) : response.body;
  await pipeline(webBody, limiter, fs.createWriteStream(outputPath));
  if (!received) throw new Error('video download returned no bytes');
}

function throwIfOcrExpired({ signal, deadline } = {}) {
  if (signal?.aborted || (deadline && Date.now() > deadline)) {
    const error = new Error('ocr timed out');
    error.code = 'OCR_TIMEOUT';
    throw error;
  }
}

async function ocrVideoFileJob(videoPath, { signal, deadline } = {}) {
  const duration = await videoDurationSeconds(videoPath);
  const timestamps = duration > 0 ? sampleTimestamps(duration) : sampleTimestamps(MAX_FRAMES * FRAME_INTERVAL_SECONDS);
  const frames = [];
  const dir = path.dirname(videoPath);
  for (let index = 0; index < timestamps.length; index += 1) {
    throwIfOcrExpired({ signal, deadline });
    const framePath = path.join(dir, `frame-${index}.jpg`);
    try {
      await extractFrame(videoPath, framePath, timestamps[index]);
      const hash = await frameHash(framePath);
      frames.push({ path: framePath, hash, at: timestamps[index] });
    } catch (error) {
      if (error.code === 'OCR_TIMEOUT') throw error;
    }
  }
  const distinct = dedupeFrameHashes(frames);
  const texts = [];
  for (const frame of distinct) {
    throwIfOcrExpired({ signal, deadline });
    try {
      const raw = await recognizeFrame(frame.path);
      const clean = readablePosterLines(raw);
      if (clean) texts.push(clean);
      else if (ocrTextIsReadable(raw)) texts.push(raw);
    } catch (error) {
      if (error.code === 'MODULE_NOT_FOUND' || /cannot find module/i.test(error.message || '')) {
        const missing = new Error('tesseract_unavailable');
        missing.code = 'OCR_ENGINE_UNAVAILABLE';
        throw missing;
      }
      if (error.code === 'OCR_TIMEOUT') throw error;
    }
  }
  return { text: combineOcrText(texts), frameCount: distinct.length };
}

async function ocrPropertyVideosJob(property, { signal, deadline } = {}) {
  const urls = ocrableVideoUrls(property);
  if (!urls.length) return { text: '', frameCount: 0, videoCount: 0, perVideo: [] };
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'makaug-video-ocr-'));
  const texts = [];
  const perVideo = [];
  let frames = 0;
  try {
    for (let index = 0; index < urls.length; index += 1) {
      throwIfOcrExpired({ signal, deadline });
      const videoPath = path.join(dir, `video-${index}.mp4`);
      await downloadVideo(urls[index], videoPath, signal);
      const result = await ocrVideoFileJob(videoPath, { signal, deadline });
      const videoText = String(result.text || '').trim();
      const readable = Boolean(videoText && ocrTextIsReadable(videoText));
      if (videoText) texts.push(videoText);
      perVideo.push({
        index: index + 1,
        url: urls[index],
        text: videoText,
        readable,
        frameCount: result.frameCount || 0,
        facts: readable ? parseListingFacts(videoText) : {}
      });
      frames += result.frameCount;
    }
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
  return { text: combineOcrText(texts), frameCount: frames, videoCount: urls.length, perVideo };
}

/**
 * The words on a video's first frame, from the picture the WhatsApp bridge
 * sends with the video (19 Dec 2026). A broker sent five videos with their
 * adverts written on the picture and no caption ("munyonyo mulungu hse at
 * 120m shs. 50 by 80 ft"); all five went onto the plot he had described
 * before them. Agents' advert videos show their words from the first frame.
 *
 * White words over a field or a wall read badly as they are, so the frame is
 * read twice: as it is (enlarged), and with only its white, unsaturated
 * pixels kept, black on white. '' when nothing readable comes back. One
 * picture, no download; the same one-at-a-time lane as the video checks.
 */
const POSTER_MIN_BYTES = 1500;
const POSTER_MAX_BYTES = 4 * 1024 * 1024;
const POSTER_READ_HEIGHT = 1100;

async function posterImagesForOcr(bytes, deps = {}) {
  const sharp = deps.sharp || require('sharp');
  const meta = await sharp(bytes).metadata();
  const height = Number(meta.height) || 0;
  const width = Number(meta.width) || 0;
  if (!height || !width) return null;
  const scale = height < POSTER_READ_HEIGHT ? Math.min(3, POSTER_READ_HEIGHT / height) : 1;
  const targetWidth = Math.max(1, Math.round(width * scale));
  const plain = await sharp(bytes).rotate().resize({ width: targetWidth, kernel: 'lanczos3' }).png().toBuffer();
  const { data, info } = await sharp(bytes).rotate().resize({ width: targetWidth, kernel: 'lanczos3' })
    .removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const words = Buffer.alloc(info.width * info.height, 255);
  for (let pixel = 0, at = 0; pixel < words.length; pixel += 1, at += info.channels) {
    const r = data[at];
    const g = data[at + 1];
    const b = data[at + 2];
    const high = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const low = r < g ? (r < b ? r : b) : (g < b ? g : b);
    if (low > 185 && high - low < 45) words[pixel] = 0;
  }
  const isolated = await sharp(words, { raw: { width: info.width, height: info.height, channels: 1 } })
    .median(3).png().toBuffer();
  return { plain, isolated };
}

/**
 * The words on a designed flyer's coloured panels, as one black-on-white
 * picture to read, or null when it has none (30 Dec 2026).
 *
 * A seller sent the same flyer twice, "1 ACRE FOR SALE" in white and yellow on
 * green, the place in green on yellow, "PRICE: 250 MILLION" in white on red,
 * all over an aerial photo, and was not understood either time. White words
 * read; yellow ones, and dark ones on a yellow panel, were lost, and read as a
 * whole the photo drowned them. Each panel is one flat colour: found on a
 * small copy of the picture, cut out, turned to black words on white with
 * everything outside it blank, and all of them stacked for a single reading.
 */
const PANEL_SMALL_WIDTH = 256;
const PANEL_READ_WIDTH = 1400;
const PANEL_MAX = 12;

function flatPanels(data, width, height, channels) {
  const total = width * height;
  const owner = new Int32Array(total).fill(-1);
  const panels = [];
  const stack = new Int32Array(total);
  for (let seed = 0, id = 0; seed < total; seed += 1) {
    if (owner[seed] !== -1) continue;
    let depth = 0;
    stack[depth++] = seed;
    owner[seed] = id;
    let count = 0;
    let sumR = 0; let sumG = 0; let sumB = 0;
    let sumLuma = 0; let sumSquares = 0;
    let left = width; let right = 0; let top = height; let bottom = 0;
    const spans = new Map();
    while (depth) {
      const pixel = stack[--depth];
      const x = pixel % width;
      const y = (pixel - x) / width;
      const at = pixel * channels;
      sumR += data[at]; sumG += data[at + 1]; sumB += data[at + 2];
      const luma = 0.299 * data[at] + 0.587 * data[at + 1] + 0.114 * data[at + 2];
      sumLuma += luma; sumSquares += luma * luma;
      count += 1;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
      const span = spans.get(y);
      if (!span) spans.set(y, [x, x]);
      else { if (x < span[0]) span[0] = x; if (x > span[1]) span[1] = x; }
      const r = sumR / count; const g = sumG / count; const b = sumB / count;
      for (const next of [x > 0 ? pixel - 1 : -1, x < width - 1 ? pixel + 1 : -1, y > 0 ? pixel - width : -1, y < height - 1 ? pixel + width : -1]) {
        if (next < 0 || owner[next] !== -1) continue;
        const from = next * channels;
        if (Math.abs(data[from] - r) + Math.abs(data[from + 1] - g) + Math.abs(data[from + 2] - b) > 66) continue;
        owner[next] = id;
        stack[depth++] = next;
      }
    }
    id += 1;
    const boxWidth = right - left + 1;
    const boxHeight = bottom - top + 1;
    if (count < total * 0.004 || boxWidth < width * 0.1 || boxHeight < height * 0.02) continue;
    if (boxWidth > width * 0.95 && boxHeight > height * 0.8) continue; // the picture itself
    if (count / (boxWidth * boxHeight) < 0.35) continue;
    // A panel is one colour, or fades a little; trees, soil and water are not.
    const mean = sumLuma / count;
    if (Math.sqrt(Math.max(0, sumSquares / count - mean * mean)) > 10) continue;
    panels.push({ left, top, width: boxWidth, height: boxHeight, count, luma: mean, spans });
  }
  return panels.sort((a, b) => b.count - a.count).slice(0, PANEL_MAX);
}

/** The grey level that best parts the words from the panel behind them, and how far apart the two are. */
function splitLevel(grey) {
  const histogram = new Uint32Array(256);
  for (const value of grey) histogram[value] += 1;
  let sum = 0;
  for (let value = 0; value < 256; value += 1) sum += value * histogram[value];
  let below = 0; let sumBelow = 0; let best = 127; let most = -1; let apart = 0;
  for (let value = 0; value < 256; value += 1) {
    below += histogram[value];
    const above = grey.length - below;
    if (!below || !above) continue;
    sumBelow += value * histogram[value];
    const gap = sumBelow / below - (sum - sumBelow) / above;
    const between = below * above * gap * gap;
    if (between > most) { most = between; best = value; apart = Math.abs(gap); }
  }
  return { level: best, apart };
}

async function posterPanelsForOcr(bytes, deps = {}) {
  const sharp = deps.sharp || require('sharp');
  const small = await sharp(bytes).rotate().resize({ width: PANEL_SMALL_WIDTH }).median(3).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const panels = flatPanels(small.data, small.info.width, small.info.height, small.info.channels);
  if (!panels.length) return null;
  const meta = await sharp(bytes).metadata();
  const turned = Number(meta.orientation) >= 5;
  const fullWidth = Number(turned ? meta.height : meta.width) || 0;
  if (!fullWidth) return null;
  const readWidth = Math.max(1, Math.round(fullWidth * Math.min(2, Math.max(1, PANEL_READ_WIDTH / fullWidth))));
  const grey = await sharp(bytes).rotate().resize({ width: readWidth, kernel: 'lanczos3' }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const scale = grey.info.width / small.info.width;
  const cut = [];
  // Top to bottom, and left to right along a row.
  panels.sort((a, b) => (Math.abs(a.top - b.top) > small.info.height * 0.02 ? a.top - b.top : a.left - b.left));
  for (const panel of panels) {
    // Other chats get their turn between one panel and the next.
    await new Promise((resolve) => setImmediate(resolve));
    const x0 = Math.max(0, Math.round(panel.left * scale));
    const y0 = Math.max(0, Math.round(panel.top * scale));
    const w = Math.min(grey.info.width - x0, Math.round(panel.width * scale));
    const h = Math.min(grey.info.height - y0, Math.round(panel.height * scale));
    if (w < 40 || h < 16) continue;
    const inside = Buffer.alloc(w * h);
    const mask = new Uint8Array(w * h);
    const values = [];
    // A panel lying on this one is read by itself.
    const onTop = panels.filter((other) => other !== panel
      && other.left >= panel.left && other.top >= panel.top
      && other.left + other.width <= panel.left + panel.width
      && other.top + other.height <= panel.top + panel.height);
    // The words can reach the panel's edge: a row is as wide as the rows
    // around it. The edge itself, often an outline, is left off.
    const around = Math.max(1, Math.round(panel.height * 0.08));
    const spanAt = (row) => {
      let left = Infinity; let right = -1;
      for (let y = row - around; y <= row + around; y += 1) {
        const span = panel.spans.get(y);
        if (!span) continue;
        if (span[0] < left) left = span[0];
        if (span[1] > right) right = span[1];
      }
      return right < 0 ? null : [left, right];
    };
    for (let y = 0; y < h; y += 1) {
      const row = panel.top + Math.floor(y / scale);
      if (row <= panel.top || row >= panel.top + panel.height - 1) continue;
      const span = spanAt(row);
      if (!span) continue;
      const from = Math.max(0, Math.round((span[0] - panel.left + 1.5) * scale));
      const to = Math.min(w - 1, Math.round((span[1] - panel.left - 0.5) * scale));
      const covered = onTop.filter((other) => row >= other.top - 1 && row <= other.top + other.height)
        .map((other) => [(other.left - panel.left - 1) * scale, (other.left + other.width - panel.left + 1) * scale]);
      for (let x = from; x <= to; x += 1) {
        if (covered.length && covered.some(([start, end]) => x >= start && x <= end)) continue;
        const value = grey.data[((y0 + y) * grey.info.width + x0 + x) * grey.info.channels];
        inside[y * w + x] = value;
        mask[y * w + x] = 1;
        values.push(value);
      }
    }
    if (values.length < 400) continue;
    const { level, apart } = splitLevel(values);
    if (apart < 60) continue; // the sky, fading: nothing written on it
    const wordsAreLight = panel.luma <= level;
    const drawn = Buffer.alloc(w * h, 255);
    let ink = 0;
    for (let i = 0; i < drawn.length; i += 1) {
      if (!mask[i]) continue;
      if (wordsAreLight ? inside[i] > level : inside[i] <= level) { drawn[i] = 0; ink += 1; }
    }
    // A plain wall or the sky has nothing on it; a leafy patch is half ink.
    const share = ink / values.length;
    if (share < 0.012 || share > 0.62) continue;
    cut.push({ width: w, height: h, drawn });
  }
  if (!cut.length) return null;
  const gap = 28;
  const width = Math.max(...cut.map((item) => item.width)) + gap * 2;
  const height = cut.reduce((sum, item) => sum + item.height + gap, gap);
  const page = Buffer.alloc(width * height, 255);
  let y = gap;
  for (const item of cut) {
    for (let row = 0; row < item.height; row += 1) item.drawn.copy(page, (y + row) * width + gap, row * item.width, (row + 1) * item.width);
    y += item.height + gap;
  }
  return sharp(page, { raw: { width, height, channels: 1 } }).png().toBuffer();
}

/**
 * The lines of a poster reading that look like an advert's words: a price, a
 * plot size, or mostly words we know. A bright sky or a white wall reads as
 * lines of noise ("2 Weer wt,") above the words, and judged as a whole the
 * good lines failed with them.
 */
// The agent's number on the picture ("+256701640746", or "074.253924" with a
// digit lost) is not part of the property; buyers see his number on his page
// and on every listing.
const POSTER_PHONE = /(?:\+\s*256|\b256|\b0)\s*7\d(?:[\s.-]?\d){5,7}\b/g;
// "SOby80-67m": a plot size's 5 and 0 read as S and O.
const POSTER_SIZE = /\b([0-9SOo]{2,3})(\s*by\s*)([0-9SOo]{2,3})\b/gi;

function posterSizeDigits(side = '') {
  const digits = /^[Ss]\d\d$/.test(side) ? side.slice(1) : side;
  return digits.replace(/[Ss]/g, '5').replace(/[Oo]/g, '0');
}

// Specks read off the scenery around the words: "«ff", "¥:", "°", "__".
function posterLineText(line = '') {
  return String(line || '')
    .replace(POSTER_PHONE, ' ')
    .replace(POSTER_SIZE, (all, left, by, right) => (/\d/.test(left + right) ? `${posterSizeDigits(left)}${by}${posterSizeDigits(right)}` : all))
    .replace(/(\b\d{2,3}\s*(?:x|by|\*)\s*\d{2,3})1t\b/gi, '$1ft')
    .replace(/\bS(bed\s*rooms?|bedrooms?)\b/g, '5 $1')
    .replace(/[^A-Za-z0-9\s.,:;'’&()/@$%+#-]/g, ' ')
    .replace(/(^|\s)[.,:;'’&()/@%+#-]+(?=\s|$)/g, ' ')
    .replace(/[\s,:;&(/@+#-]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function readablePosterLines(text = '', { singleWords = false } = {}) {
  return String(text || '').split(/\n+/).map(posterLineText).filter((line) => {
    if (line.length < 4) return false;
    // "Titled" on a panel of its own.
    if (singleWords && /^[A-Za-z]{5,}[:.]?$/.test(line) && OCR_KNOWN_WORDS.has(line.toLowerCase().replace(/[^a-z]/g, ''))) return true;
    const lower = line.toLowerCase();
    if (/\d+(?:\.\d+)?\s*(?:m|mn|bn|b|k|million|millions|billion|billions)\b|\b(?:ugx|ush|shs|usd)\s*\d|\d\s*(?:ugx|ush|shs|usd)\b|\$\s*\d/.test(lower)) return true;
    if (/\b\d{2,4}\s*(?:by|x|\*)\s*\d{2,4}\b|\b\d+(?:\.\d+)?\s*(?:acres?|decimals?|ft|feet)\b/.test(lower)) return true;
    const tokens = lower.match(/[a-z]{2,}/g) || [];
    if (tokens.length < 2) return false;
    const known = tokens.filter((token) => OCR_KNOWN_WORDS.has(token)).length;
    if (known >= 1 && known / tokens.length >= 0.3) return true;
    // Words we do not list, written plainly ("munyonyo mulungu hse at"):
    // two of four letters or more, little else on the line.
    const letters = (lower.match(/[a-z]/g) || []).length;
    const others = lower.replace(/[a-z0-9\s.,]/g, '').length;
    const long = tokens.filter((token) => token.length >= 4).length;
    const average = tokens.reduce((sum, token) => sum + token.length, 0) / tokens.length;
    return long >= 2 && average >= 3.5 && others <= Math.max(1, letters * 0.1);
  }).join('\n');
}

/**
 * { text, readings }: each reading's advert-like lines, the cleaner one
 * (white words kept on their own) first, and both together as `text`. Empty
 * when the picture is missing, too small or too big, or nothing reads.
 */
async function readPosterWordsJob(dataUrl, { deadline, deps = {}, panels = false, enough = null } = {}) {
  const none = { text: '', readings: [] };
  const match = /^data:image\/(?:jpe?g|png|webp);base64,([a-z0-9+/=\s]+)$/i.exec(String(dataUrl || ''));
  if (!match) return none;
  const bytes = Buffer.from(match[1], 'base64');
  if (bytes.length < POSTER_MIN_BYTES || bytes.length > POSTER_MAX_BYTES) return none;
  throwIfOcrExpired({ deadline });
  const images = await posterImagesForOcr(bytes, deps);
  if (!images) return none;
  // A flyer's panels, for a still picture only (posterPanelsForOcr).
  const panelWords = panels ? await posterPanelsForOcr(bytes, deps).catch(() => null) : null;
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'makaug-poster-ocr-'));
  const texts = [];
  try {
    for (const [name, image] of [...(panelWords ? [['panels', panelWords]] : []), ['isolated', images.isolated], ['plain', images.plain]]) {
      // A flyer read whole off its panels, and its white words read as well to
      // check it by: the photo behind them has nothing to add.
      if (name === 'plain' && panelWords && texts.length && typeof enough === 'function' && enough(texts[0])) break;
      try {
        throwIfOcrExpired({ deadline });
        const file = path.join(dir, `${name}.png`);
        await fsp.writeFile(file, image);
        // Each reading is judged on its own: the leaves and walls in the plain
        // one can bury good words from the other in noise.
        const read = readablePosterLines(
          await (deps.recognize || recognizePoster)(file, name === 'panels' ? { layout: '4' } : {}),
          { singleWords: name === 'panels' }
        );
        if (read) texts.push(read);
      } catch (error) {
        // What was read before the time ran out still counts, when the panels gave it.
        if (error.code === 'OCR_TIMEOUT') {
          if (panelWords && texts.length) break;
          throw error;
        }
      }
    }
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
  return { text: combineOcrText(texts), readings: texts };
}

async function isBlankOrDarkFrame(dataUrl, deps = {}) {
  const match = /^data:image\/(?:jpe?g|png|webp);base64,([a-z0-9+/=\s]+)$/i.exec(String(dataUrl || ''));
  if (!match) return true;
  const bytes = Buffer.from(match[1], 'base64');
  if (bytes.length < POSTER_MIN_BYTES) return true;
  try {
    const sharp = deps.sharp || require('sharp');
    const stats = await sharp(bytes).stats();
    const channels = Array.isArray(stats?.channels) ? stats.channels.slice(0, 3) : [];
    if (!channels.length) return true;
    const maxStdev = Math.max(...channels.map((ch) => Number(ch.stdev || 0)));
    const maxMean = Math.max(...channels.map((ch) => Number(ch.mean || 0)));
    return maxStdev < 8 || (maxMean < 14 && maxStdev < 14);
  } catch (_) {
    return false;
  }
}

async function readLaterVideoFrameWords(videoUrl, { deadline, signal, deps = {} } = {}) {
  const none = { text: '', readings: [] };
  if (!/^https:\/\//i.test(String(videoUrl || '').trim()) || isExternalVideoPage(videoUrl)) return none;
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'makaug-later-frame-ocr-'));
  try {
    throwIfOcrExpired({ signal, deadline });
    const videoPath = path.join(dir, 'video.mp4');
    await (deps.downloadVideo || downloadVideo)(videoUrl, videoPath, signal);
    const seekTimes = [2, 5, 10];
    const readings = [];
    for (let i = 0; i < seekTimes.length; i += 1) {
      throwIfOcrExpired({ signal, deadline });
      const framePath = path.join(dir, `later-${i}.jpg`);
      try {
        await (deps.extractFrame || extractFrame)(videoPath, seekTimes[i], framePath, { signal, deadline });
        const bytes = await fsp.readFile(framePath);
        if (bytes.length < POSTER_MIN_BYTES || bytes.length > POSTER_MAX_BYTES) continue;
        const dataUrl = `data:image/jpeg;base64,${bytes.toString('base64')}`;
        if (await isBlankOrDarkFrame(dataUrl, deps)) continue;
        const res = await readPosterWordsJob(dataUrl, { deadline, deps });
        if (res.readings?.length) {
          readings.push(...res.readings);
          break;
        }
      } catch (err) {
        if (err.code === 'OCR_TIMEOUT') throw err;
      }
    }
    return { text: combineOcrText(readings), readings };
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// A video's picture is read in a lane of its own, with its own OCR worker. The
// first video of a burst starts the full check of its new listing's video
// (up to 45 s in the lane above), and the next video's picture must not wait
// behind it: it would miss its turn and go onto the first one's listing.
const posterChildren = new Set();
const POSTER_WORKER_IDLE_MS = 60000;
let posterTail = Promise.resolve();
let posterWorker = null;
let posterWorkerIdle = null;

// `layout` is Tesseract's page mode: 6, one block of words, or 4, one column
// of words of different sizes, which is what a flyer's panels are once stacked.
async function recognizePoster(imagePath, { layout = '6' } = {}) {
  const cli = await tesseractCliAvailable();
  if (cli) {
    const result = await runProcess(cli, [imagePath, 'stdout', '-l', 'eng', '--psm', layout, '--oem', '1'], {
      timeoutMs: FRAME_TIMEOUT_MS(),
      children: posterChildren
    });
    return result.stdout || '';
  }
  if (posterWorkerIdle) {
    clearTimeout(posterWorkerIdle);
    posterWorkerIdle = null;
  }
  if (!posterWorker) {
    const { createWorker } = require('tesseract.js');
    const starting = createWorker('eng', 1, {
      cachePath: path.join(os.tmpdir(), 'makaug-tesseract'),
      errorHandler: () => {}
    }).then(async (worker) => {
      await worker.setParameters({ tessedit_pageseg_mode: '6' });
      return worker;
    });
    posterWorker = starting;
    starting.catch(() => { if (posterWorker === starting) posterWorker = null; });
  }
  const worker = await posterWorker;
  if (layout !== '6') await worker.setParameters({ tessedit_pageseg_mode: layout });
  try {
    const result = await worker.recognize(imagePath);
    return result?.data?.text || '';
  } finally {
    if (layout !== '6') await worker.setParameters({ tessedit_pageseg_mode: '6' }).catch(() => {});
  }
}

// Kept a minute between the videos of a burst, then let go.
function restPosterWorker() {
  if (!posterWorker || posterWorkerIdle) return;
  posterWorkerIdle = setTimeout(() => {
    const resting = posterWorker;
    posterWorker = null;
    posterWorkerIdle = null;
    if (resting) resting.then((worker) => worker.terminate()).catch(() => {});
  }, POSTER_WORKER_IDLE_MS);
  if (typeof posterWorkerIdle.unref === 'function') posterWorkerIdle.unref();
}

function readPosterWords(dataUrl, options = {}) {
  const deadline = options.deadline || Date.now() + 20000;
  const run = posterTail.then(async () => {
    throwIfOcrExpired({ deadline });
    const done = trackWork('job video_poster_words');
    try {
      return await readPosterWordsJob(dataUrl, { ...options, deadline });
    } finally {
      restPosterWorker();
      done();
    }
  });
  posterTail = run.then(() => {}, () => {});
  return run;
}

function ocrVideoFile(videoPath, options = {}) {
  return runExclusive(() => ocrVideoFileJob(videoPath, options), options);
}

function ocrPropertyVideos(property, options = {}) {
  return runExclusive(() => ocrPropertyVideosJob(property, options), options);
}

async function saveAndLoad(propertyId, record) {
  await saveVideoCaptionRecord(propertyId, record);
  const stored = await loadVideoCaptionRecord({ id: propertyId });
  return stored || { ...record, updated_at: new Date().toISOString() };
}

// Internal calls use the private jobs. Public entrypoints acquire runExclusive
// once, which also owns cleanup of the shared child processes and OCR worker.
async function runVideoCaptionOcrJob(propertyId) {
  const started = Date.now();
  const deadline = started + JOB_TIMEOUT_MS();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), JOB_TIMEOUT_MS());
  try {
    const result = await database().query(
      `SELECT id, title, description, area, district, price, price_original_currency,
              bedrooms, property_type, listing_type, land_size_value, land_size_unit,
              extra_fields
         FROM properties
        WHERE id = $1`,
      [propertyId]
    );
    const property = result.rows[0];
    if (!property || !videoUrlsFromProperty(property).length) return null;
    if (!ocrableVideoUrls(property).length) {
      return await saveAndLoad(propertyId, {
        status: STATUS_NOT_CHECKABLE,
        ocr_text: '',
        parsed_facts: {},
        conflicts: [],
        error: EXTERNAL_VIDEO_PAGE,
        frame_count: 0,
        video_count: allVideoUrls(property).length
      });
    }
    await saveVideoCaptionRecord(propertyId, {
      status: STATUS_PENDING,
      ocr_text: '',
      parsed_facts: {},
      conflicts: [],
      error: null
    });
    const read = await ocrPropertyVideosJob(property, { signal: controller.signal, deadline });
    if (controller.signal.aborted || Date.now() > deadline) {
      return await saveAndLoad(propertyId, {
        status: OCR_PENDING,
        ocr_text: read.text || '',
        parsed_facts: {},
        conflicts: [],
        error: 'timeout',
        frame_count: read.frameCount,
        video_count: read.videoCount
      });
    }
    if (!read.frameCount) {
      return await saveAndLoad(propertyId, {
        status: OCR_PENDING,
        ocr_text: '',
        parsed_facts: {},
        conflicts: [],
        error: 'no_frames',
        frame_count: 0,
        video_count: read.videoCount
      });
    }
    let resolvedText = read.text;
    if (!ocrTextIsReadable(resolvedText)) {
      const extra = property.extra_fields && typeof property.extra_fields === 'object' ? property.extra_fields : {};
      const fallbackRaw = String(
        extra.video_on_screen_text
        || (['video_first_frame', 'video_on_screen_text'].includes(String(extra.caption_source || '')) ? extra.source_caption : '')
        || ''
      ).trim();
      const fallbackClean = readablePosterLines(fallbackRaw) || fallbackRaw;
      if (fallbackClean && ocrTextIsReadable(fallbackClean)) {
        resolvedText = fallbackClean;
      } else {
        return await saveAndLoad(propertyId, {
          status: STATUS_UNREADABLE,
          ocr_text: '',
          parsed_facts: {},
          conflicts: [],
          error: UNREADABLE_TEXT,
          frame_count: read.frameCount,
          video_count: read.videoCount
        });
      }
    }
    const perVideo = Array.isArray(read.perVideo) ? read.perVideo : [];
    const primaryPerVideo = perVideo[0];
    const primaryText = primaryPerVideo?.readable && primaryPerVideo.text ? primaryPerVideo.text : resolvedText;
    const facts = reconcileDroppedDecimalPrice(parseListingFacts(primaryText), primaryText, property);
    const captionFacts = parseListingFacts(captionTextFromProperty(property));
    const listingFacts = factsFromListing(property);
    const multiVideoConflicts = crossVideoConflicts(perVideo, listingFacts);
    const conflicts = dedupeConflicts([
      ...multiVideoConflicts,
      ...(hasVideoFacts(facts) ? [
        ...conflictFacts(facts, captionFacts, 'caption'),
        ...conflictFacts(facts, listingFacts, 'listing')
      ] : [])
    ]);
    return await saveAndLoad(propertyId, {
      status: STATUS_DONE,
      ocr_text: resolvedText,
      parsed_facts: facts,
      conflicts,
      per_video: perVideo,
      error: null,
      frame_count: read.frameCount,
      video_count: read.videoCount
    });
  } catch (error) {
    const timedOut = error.code === 'OCR_TIMEOUT' || controller.signal.aborted || /timed out/i.test(error.message || '');
    const pending = {
      status: OCR_PENDING,
      ocr_text: '',
      parsed_facts: {},
      conflicts: [],
      error: timedOut ? 'timeout' : String(error.message || error).slice(0, 300)
    };
    try {
      return await saveAndLoad(propertyId, pending);
    } catch (saveError) {
      logger.warn('Video caption OCR could not record its pending state', {
        property_id: propertyId,
        error: saveError.message
      });
      return { ...pending, updated_at: new Date().toISOString() };
    }
  } finally {
    clearTimeout(timer);
  }
}

let jobTail = Promise.resolve();
function runExclusive(task, options = {}) {
  const run = jobTail.then(async () => {
    throwIfOcrExpired(options);
    const done = trackWork('job video_caption_ocr');
    try {
      return await task();
    } finally {
      try {
        killLiveChildren();
        await terminateJsWorker();
      } finally {
        done();
      }
    }
  });
  jobTail = run.then(() => {}, () => {});
  return run;
}

// On-demand run (staff "Run check now"). Waits for any job the WhatsApp queue
// is running, then runs this listing, and returns the saved record (or null
// when the listing has no video).
function runVideoCaptionOcr(propertyId) {
  const id = String(propertyId || '').trim();
  if (queued.has(id)) {
    queued.delete(id);
    const index = queue.indexOf(id);
    if (index >= 0) queue.splice(index, 1);
  }
  return runExclusive(() => runVideoCaptionOcrJob(id));
}

function scheduleVideoCaptionOcr(propertyId) {
  try {
    const id = String(propertyId || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
    if (queued.has(id)) return false;
    queued.add(id);
    queue.push(id);
    setImmediate(() => {
      drainQueue().catch((error) => {
        logger.warn('Video caption OCR queue failed', { error: error.message });
      });
    });
    return true;
  } catch (error) {
    logger.warn('Video caption OCR schedule failed', { error: error.message });
    return false;
  }
}

async function drainQueue() {
  if (draining) return;
  draining = true;
  try {
    while (queue.length) {
      const id = queue.shift();
      queued.delete(id);
      await runExclusive(() => runVideoCaptionOcrJob(id));
    }
  } finally {
    draining = false;
    if (queue.length) {
      setImmediate(() => {
        drainQueue().catch((error) => {
          logger.warn('Video caption OCR queue failed', { error: error.message });
        });
      });
    }
  }
}

function reportId() {
  return `video-caption-ocr-${new Date().toISOString().slice(0, 10)}-${crypto.randomBytes(3).toString('hex')}`;
}

module.exports = {
  OCR_PENDING,
  STATUS_PENDING,
  STATUS_DONE,
  STATUS_NOT_CHECKABLE,
  STATUS_UNREADABLE,
  EXTERNAL_VIDEO_PAGE,
  ocrTextIsReadable,
  FRAME_INTERVAL_SECONDS,
  MAX_FRAMES,
  MIN_OVERRIDE_REASON,
  parseListingFacts,
  parseListingCategory,
  conflictFacts,
  crossVideoConflicts,
  dedupeConflicts,
  factsFromListing,
  decideVideoCaptionApproval,
  videoFactsForRecord,
  sampleTimestamps,
  hammingDistance,
  dedupeFrameHashes,
  combineOcrText,
  scheduleVideoCaptionOcr,
  runVideoCaptionOcr,
  loadVideoCaptionRecord,
  evaluateVideoCaptionApproval,
  persistVideoCaptionResolution,
  listVideoCaptionConflicts,
  saveVideoCaptionRecord,
  ocrVideoFile,
  ocrPropertyVideos,
  readPosterWords,
  posterPanelsForOcr,
  isBlankOrDarkFrame,
  readLaterVideoFrameWords,
  readablePosterLines,
  posterImagesForOcr,
  videoUrlsFromProperty,
  ocrableVideoUrls,
  isExternalVideoPage,
  captionTextFromProperty,
  publicOcrView,
  reconcileDroppedDecimalPrice,
  reportId,
  LIVE_CONFLICT_SQL,
  BACKFILL_LIST_SQL
};
