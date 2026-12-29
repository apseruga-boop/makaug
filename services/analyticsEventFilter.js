'use strict';

// What counts as a real listing view for agent reports.
// Staff previews, owner previews and obvious bots are recorded but excluded.
// Events saved before these flags existed have no payload markers, so they
// still count — we do not invent a drop in historical numbers.

const PUBLIC_VIEWER = 'public';
const STAFF_VIEWER = 'staff';
const OWNER_PREVIEW_VIEWER = 'owner_preview';
const VIEWER_KINDS = new Set([PUBLIC_VIEWER, STAFF_VIEWER, OWNER_PREVIEW_VIEWER]);

// Conservative: only strings that are almost never a real buyer's browser.
const BOT_UA_RE = /(?:bot|crawler|spider|crawling|slurp|headless|phantomjs|puppeteer|playwright|selenium|scrapy|wget|curl\/|python-requests|go-http-client|libwww|okhttp|bytespider|petalbot|semrush|ahrefs|dotbot|ia_archiver|facebookexternalhit|meta-externalagent|twitterbot|linkedinbot|slackbot|discordbot|yandexbot|baiduspider|applebot|bingpreview)/i;

// A browser running on a server keeps the server's clock (29 Dec 2026). No
// phone or laptop a buyer uses reports "UTC": theirs say "Africa/Kampala",
// "Europe/London", "Asia/Dubai". Robots that run a real browser, with a
// normal browser's name, were counted as visitors from China and Singapore.
const SERVER_TIMEZONES = [
  'UTC', 'Etc/UTC', 'Etc/UCT', 'UCT', 'GMT', 'Etc/GMT', 'Etc/GMT0', 'Etc/GMT+0', 'Etc/GMT-0', 'GMT0',
  'Etc/Universal', 'Universal', 'Etc/Zulu', 'Zulu', 'Etc/Greenwich', 'Greenwich'
];
// And a China clock (29 Dec 2026). Once views were counted where each
// visitor's clock says, China led every agent's figures: 1,293 of Francis
// Isabirye's 1,844 visitors, 565 of Kimuli Brian's 839, 114 of Katamba
// Bonny's 182, each looking at one listing and leaving. Before, they had been
// spread over China, Singapore, the US and Malaysia by their addresses: real
// browsers on servers whose clocks are set to Shanghai. Somebody in China
// looking for property in Uganda is counted again by removing these.
const CRAWLER_TIMEZONES = ['Asia/Shanghai', 'Asia/Chongqing', 'Asia/Chungking', 'Asia/Harbin', 'Asia/Urumqi', 'Asia/Kashgar', 'PRC'];
const ROBOT_TIMEZONES = [...SERVER_TIMEZONES, ...CRAWLER_TIMEZONES];
const ROBOT_TIMEZONE_SET = new Set(ROBOT_TIMEZONES);

function isServerTimezone(timezone) {
  return ROBOT_TIMEZONE_SET.has(String(timezone || '').trim());
}

function viewerKind(value) {
  const kind = String(value || '').trim().toLowerCase();
  return VIEWER_KINDS.has(kind) ? kind : PUBLIC_VIEWER;
}

function isTruthyFlag(value) {
  const text = String(value == null ? '' : value).trim().toLowerCase();
  return text === 'true' || text === '1' || text === 'yes';
}

function isLikelyBotUserAgent(userAgent) {
  const ua = String(userAgent || '').trim();
  if (!ua) return false;
  return BOT_UA_RE.test(ua);
}

function isLikelyBotRequest(req = {}, params = {}) {
  if (isTruthyFlag(params.is_bot)) return true;
  // A browser driven by a program says so (navigator.webdriver), and a
  // server's clock is not a buyer's (SERVER_TIMEZONES).
  if (isTruthyFlag(params.webdriver)) return true;
  if (isServerTimezone(params.visitor_timezone || params.visitorTimezone || params.tz)) return true;
  const headers = req && typeof req.get === 'function'
    ? (name) => req.get(name)
    : (name) => (req.headers || {})[String(name).toLowerCase()];
  const ua = (headers && (headers('user-agent') || headers('User-Agent'))) || params.user_agent || '';
  if (isLikelyBotUserAgent(ua)) return true;
  const verified = String((headers && (headers('cf-verified-bot') || headers('Cf-Verified-Bot'))) || '').toLowerCase();
  if (verified === 'true' || verified === '1') return true;
  const scoreRaw = headers && (headers('cf-bot-score') || headers('Cf-Bot-Score'));
  const score = Number(scoreRaw);
  if (Number.isFinite(score) && score > 0 && score < 30) return true;
  return false;
}

function annotateEventPayload(params = {}, req = {}) {
  const payload = { ...(params && typeof params === 'object' ? params : {}) };
  payload.viewer_kind = viewerKind(payload.viewer_kind);
  if (isLikelyBotRequest(req, payload)) payload.is_bot = true;
  else delete payload.is_bot;
  return payload;
}

function isCountableListingView(payload = {}) {
  const kind = viewerKind(payload.viewer_kind);
  if (kind !== PUBLIC_VIEWER) return false;
  if (isTruthyFlag(payload.is_bot)) return false;
  return true;
}

// Same rule as isCountableListingView, for analytics_events payload JSON.
// Missing flags (legacy rows) are treated as public, non-bot.
// Events saved before 29 Dec 2026 have no is_bot for a server's clock, so the
// time zone each one carries is checked as well.
function countableListingViewSql(alias = 'e') {
  const p = `${alias}.payload`;
  const zones = ROBOT_TIMEZONES.map((zone) => `'${zone}'`).join(', ');
  return `COALESCE(${p}->>'viewer_kind', 'public') = 'public'
    AND COALESCE(${p}->>'is_bot', 'false') NOT IN ('true', '1', 'yes')
    AND COALESCE(${p}->>'visitor_timezone', '') NOT IN (${zones})`;
}

module.exports = {
  BOT_UA_RE,
  SERVER_TIMEZONES,
  CRAWLER_TIMEZONES,
  ROBOT_TIMEZONES,
  isServerTimezone,
  OWNER_PREVIEW_VIEWER,
  PUBLIC_VIEWER,
  STAFF_VIEWER,
  annotateEventPayload,
  countableListingViewSql,
  isCountableListingView,
  isLikelyBotRequest,
  isLikelyBotUserAgent,
  viewerKind
};
