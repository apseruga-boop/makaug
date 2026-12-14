'use strict';

/**
 * WhatsApp watchdog: Arthur and Ronald hear about it when the bot cannot answer.
 *
 * 8 Dec 2026: at 02:23 Kampala WhatsApp stopped accepting the WAHA version we
 * ran (gows-2026.8.2, "Client outdated (405)" in the makaug-waha log). The
 * session sat in STARTING, the bridge said so every half minute, and nobody was
 * told. The bot answered nobody for 5 h 25 min, until Arthur wrote "hello" and
 * got nothing back. The GitHub uptime check meant to catch this runs "every
 * five minutes"; GitHub ran it twice that day, neither time during the outage.
 *
 * Every two minutes this reads what the bridge last said (its heartbeat row).
 * When WhatsApp has not been able to answer for 10 minutes, Arthur and Ronald
 * get an email saying what is wrong and how to fix it; again every 2 hours
 * while it lasts, or sooner if the cause changes; and "WhatsApp is back" when
 * it is. Email, because WhatsApp is the thing that is down.
 *
 * Once a day it also compares the WAHA version the bridge reports with the
 * newest release on Docker Hub, and asks for the update two weeks after a new
 * one comes out, before WhatsApp refuses the old one.
 *
 * State lives in audit_logs (whatsapp_watchdog_*), so a deploy in the middle of
 * an outage forgets nothing, and a transaction lock keeps the two instances
 * that overlap during a deploy from sending the same email twice. It reads and
 * writes a handful of rows every two minutes on the live pool, not the
 * background queue: a watchdog that waits behind a long scan is late.
 */

const logger = require('../config/logger');
const { sendSupportEmail } = require('./emailService');
const { startStaggeredInterval } = require('../utils/schedulerStagger');

const ACTOR = 'whatsapp_watchdog';
const LOCK_KEY = 'whatsapp_watchdog';
const ACTION = {
  down: 'whatsapp_watchdog_down',
  alert: 'whatsapp_watchdog_alert',
  up: 'whatsapp_watchdog_up',
  version: 'whatsapp_watchdog_version'
};
const DEFAULT_RECIPIENTS = ['arthur@makaug.com', 'ronald@makaug.com'];
const BRIDGE_HEALTH_URL = 'https://makaug-waha-bridge.onrender.com/health';
const RENDER_URL = 'https://dashboard.render.com';
const INBOX_URL = 'https://makaug.com/admin/whatsapp-inbox';
const DOCKER_TAGS_URL = 'https://hub.docker.com/v2/repositories/devlikeapro/waha/tags?page_size=100&name=gows-20&ordering=last_updated';
const DOCKER_TAGS_PAGE = 'https://hub.docker.com/r/devlikeapro/waha/tags?name=gows';

function numberEnv(name, fallback, min, max) {
  const raw = Number(process.env[name]);
  if (!Number.isFinite(raw) || raw <= 0) return fallback;
  return Math.min(max, Math.max(min, raw));
}

function settings() {
  return {
    clientId: String(process.env.WHATSAPP_WATCHDOG_CLIENT_ID || 'makaug-waha-gows').trim(),
    // The bridge checks in every 30 seconds; five minutes of silence is not a blip.
    staleMinutes: numberEnv('WHATSAPP_WATCHDOG_STALE_MINUTES', 5, 2, 60),
    // A WAHA restart or deploy takes 1-3 minutes; ten is a real outage.
    alertMinutes: numberEnv('WHATSAPP_WATCHDOG_ALERT_MINUTES', 10, 4, 180),
    repeatMinutes: numberEnv('WHATSAPP_WATCHDOG_REPEAT_MINUTES', 120, 30, 1440),
    // A new cause, or an email that did not go, is worth a word this soon.
    retryMinutes: 10,
    pollMs: numberEnv('WHATSAPP_WATCHDOG_POLL_MS', 2 * 60_000, 60_000, 15 * 60_000),
    versionHourKampala: numberEnv('WHATSAPP_WATCHDOG_VERSION_HOUR', 9, 0, 23),
    // A new WAHA release gets two weeks for its own bugs to show before we ask.
    versionSoakDays: numberEnv('WHATSAPP_WATCHDOG_VERSION_SOAK_DAYS', 14, 1, 90),
    versionRepeatDays: numberEnv('WHATSAPP_WATCHDOG_VERSION_REPEAT_DAYS', 21, 1, 90)
  };
}

function recipients() {
  const extra = String(process.env.WHATSAPP_WATCHDOG_EMAILS || '').split(/[;,\s]+/);
  return Array.from(new Set([...DEFAULT_RECIPIENTS, ...extra]
    .map((value) => String(value || '').trim().toLowerCase())
    .filter((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))));
}

function watchdogEnabled() {
  return !/^(?:off|false|0|no)$/i.test(String(process.env.WHATSAPP_WATCHDOG || '').trim());
}

// ------------------------------------------------------------ what's wrong --

const PROBLEMS = {
  bridge_silent: {
    what: (h, s) => `The bridge (makaug-waha-bridge) has not checked in for ${minutesWord(h.silentMinutes)}${h.status ? `; the last it said was that WhatsApp was ${h.status}` : ''}. Nothing from WhatsApp reaches makaug and no reply goes out.`,
    fix: [
      `Open ${RENDER_URL} and look at makaug-waha-bridge. If a deploy is running, wait 3 minutes.`,
      'Otherwise restart it: makaug-waha-bridge, Manual Deploy, Restart service.',
      'If makaug-waha (WAHA itself) is also down, or Render shows a billing warning, start with that.'
    ]
  },
  stuck_starting: {
    what: () => 'The WhatsApp session is stuck in STARTING: WAHA keeps trying to connect to WhatsApp and WhatsApp will not let it.',
    cause: (h, latest) => cantConnectCause(h, latest),
    fix: (h, latest) => cantConnectSteps(h, latest)
  },
  failed: {
    what: () => 'The WhatsApp session has FAILED: WAHA has given up connecting to WhatsApp.',
    cause: (h, latest) => cantConnectCause(h, latest),
    fix: (h, latest) => cantConnectSteps(h, latest)
  },
  logged_out: {
    what: (h) => `WhatsApp has logged our number out (WAHA says ${h.status}). It will not come back by itself.`,
    cause: 'The number has to be linked again, by Arthur, with the phone that holds the makaug WhatsApp number.',
    fix: (h) => [
      `Open the WAHA dashboard${h.wahaUrl ? ` (${h.wahaUrl}/dashboard)` : ' (the makaug-waha address followed by /dashboard)'}, session "default", and show the QR code.`,
      'On the makaug phone: WhatsApp, Settings, Linked devices, Link a device, and scan it.'
    ]
  },
  stopped: {
    what: (h) => `The WhatsApp session is ${h.status === 'NOT_FOUND' ? 'missing from WAHA' : 'stopped'} (WAHA says ${h.status}).`,
    fix: (h) => [
      `Open the WAHA dashboard${h.wahaUrl ? ` (${h.wahaUrl}/dashboard)` : ''}, session "default", and press Start.`,
      'If it then asks for a QR code, the number has to be linked again (Arthur, with the makaug phone).'
    ]
  },
  waha_unreachable: {
    what: (h) => `The bridge cannot reach WAHA (makaug-waha): ${h.status}.`,
    cause: 'WAHA is restarting, has crashed, or Render has stopped the service.',
    fix: [
      `Open ${RENDER_URL} and look at makaug-waha. If a deploy is running, wait 3 minutes.`,
      'If the last deploy failed, or the service is stopped, restart it: makaug-waha, Manual Deploy, Restart service.',
      'If Render shows a billing warning (it did on 8 Dec 2026), that has to be fixed first or everything stops.'
    ]
  },
  not_working: {
    what: (h) => `WAHA says the WhatsApp session is ${h.status || 'in an unknown state'}.`,
    fix: [
      `Open ${RENDER_URL}, makaug-waha, Logs, and look at the last lines.`,
      'Restart it: makaug-waha, Manual Deploy, Restart service.'
    ]
  }
};

function updateSteps(latest) {
  const tag = latest?.tag || 'the newest gows-YYYY.M.P';
  return [
    `Open ${RENDER_URL}, makaug-waha, Logs, and search for "outdated".`,
    `If it says "Client outdated": makaug-waha, Settings, Image URL. Change it to docker.io/devlikeapro/waha:${tag}${latest?.tag ? ' (the newest)' : ` (see ${DOCKER_TAGS_PAGE})`}, save, and let it deploy. WhatsApp stays linked: no QR code to scan.`,
    'If it says anything else: makaug-waha, Manual Deploy, Restart service.'
  ];
}

/**
 * Why WAHA cannot get in: is our WAHA behind the newest release ('behind'), the
 * newest ('current'), or can we not tell ('unknown')?
 *
 * 8 Dec 2026 it was our version: WhatsApp refused gows-2026.8.2 ("Client
 * outdated (405)") and updating fixed it. 14 Dec 2026 it was WhatsApp: we ran
 * the newest (2026.11.1), WhatsApp answered every login from 07:28 Kampala with
 * "Got 500/biz vname fetch error connect failure" while people everywhere
 * reported WhatsApp problems, and the email still said "most likely our
 * version". The two need different words.
 */
function versionVerdict(health, latest) {
  if (!health?.wahaVersion || !latest?.version || !parseVersion(health.wahaVersion) || !parseVersion(latest.version)) return 'unknown';
  return compareVersions(health.wahaVersion, latest.version) < 0 ? 'behind' : 'current';
}

function cantConnectCause(health, latest) {
  const verdict = versionVerdict(health, latest);
  if (verdict === 'behind') {
    return `Most likely WhatsApp has stopped accepting our WAHA version: we run ${health.wahaVersion} and the newest is ${latest.version}. On 8 Dec 2026 this showed in the makaug-waha log as "Client outdated (405)".`;
  }
  if (verdict === 'current') {
    return `Our WAHA is the newest (${health.wahaVersion}), so the version is not the cause. Most likely WhatsApp's own servers are refusing our login, as on 14 Dec 2026: from 07:28 Kampala the makaug-waha log said "Got 500/biz vname fetch error connect failure" every 90 seconds while people everywhere reported WhatsApp problems. That comes back by itself when WhatsApp does.`;
  }
  return 'Either WhatsApp has stopped accepting our WAHA version ("Client outdated (405)" in the makaug-waha log, as on 8 Dec 2026), or WhatsApp\'s own servers are refusing our login ("500" or "503" with "connect failure" or "stream error", as on 14 Dec 2026). The log says which.';
}

/** What the bridge says about restarting the stuck session by itself, or ''. */
function autoRestartWords(health) {
  const auto = health?.autoRestart;
  if (!auto) return '';
  const done = auto.restarts > 0
    ? `${auto.restarts} so far, the last at ${auto.lastRestartAt ? `${clock(auto.lastRestartAt, 'Africa/Kampala')} Kampala` : 'an unknown time'}${auto.lastResult === 'failed' ? ', which WAHA refused' : ''}`
    : 'none yet';
  const often = auto.everyMinutes === 60 ? 'once an hour' : `once every ${durationWords(auto.everyMinutes * 60_000)}`;
  return `The bridge restarts the session by itself after ${minutesWord(auto.afterMinutes)} stuck, then at most ${often} (${done}). A restart keeps the link: no QR code.`;
}

function cantConnectSteps(health, latest) {
  const verdict = versionVerdict(health, latest);
  const meanwhile = 'Meanwhile, answer anyone urgent by hand from the makaug phone, if WhatsApp works there. When the bot is back it gets their messages too and may answer them again.';
  const restart = autoRestartWords(health);
  const head = [meanwhile, ...(restart ? [restart] : [])];
  if (verdict === 'behind') return [...head, ...updateSteps(latest)];
  const readLog = `Open ${RENDER_URL}, makaug-waha, Logs. "500" or "503" with "connect failure" or "stream error" is WhatsApp's own side: nothing to change on ours, it comes back when WhatsApp does.`;
  const outdated = verdict === 'current'
    ? 'If it says "Client outdated (405)": WhatsApp wants a newer WAHA than the newest release; watch for one and put it in (makaug-waha, Settings, Image URL).'
    : updateSteps(latest)[1];
  return [
    ...head,
    readLog,
    outdated,
    'If it says "logged out": the number has to be linked again (Arthur, with the makaug phone).',
    'If WhatsApp works for everyone else and the session is still stuck after 2 hours: makaug-waha, Manual Deploy, Restart service.'
  ];
}

/**
 * The bridge's own restarts of a stuck session (services/waha-bridge
 * restart.js, from 14 Dec 2026), as the heartbeat carries them; null when the
 * bridge does not do them or is too old to say.
 */
function autoRestartFrom(raw) {
  if (!raw || typeof raw !== 'object' || raw.off) return null;
  const minutes = (value, fallback) => {
    const n = Math.round(Number(value));
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  const lastRestartAt = raw.last_restart_at ? new Date(raw.last_restart_at) : null;
  return {
    afterMinutes: minutes(raw.after_minutes, 15),
    everyMinutes: minutes(raw.every_minutes, 60),
    restarts: Math.max(0, Math.trunc(Number(raw.restarts) || 0)),
    lastRestartAt: lastRestartAt && !Number.isNaN(lastRestartAt.getTime()) ? lastRestartAt : null,
    lastResult: raw.last_result === 'failed' ? 'failed' : (raw.last_result === 'ok' ? 'ok' : null)
  };
}

/**
 * What the heartbeat row says. ok: WhatsApp can answer. Otherwise problem names
 * one of PROBLEMS, and since is when it went wrong if the row can tell
 * (a silent bridge: its last heartbeat).
 */
function assessBridge(row, { now = new Date(), staleMinutes = settings().staleMinutes } = {}) {
  if (!row) return null;
  const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const status = String(meta.waha_status || '').trim();
  const lastSeen = row.last_seen_at ? new Date(row.last_seen_at) : null;
  const silentMs = lastSeen && !Number.isNaN(lastSeen.getTime()) ? now.getTime() - lastSeen.getTime() : Infinity;
  const base = {
    status: status || null,
    lastSeen: Number.isFinite(silentMs) ? lastSeen : null,
    silentMinutes: Number.isFinite(silentMs) ? Math.max(0, Math.round(silentMs / 60_000)) : null,
    wahaUrl: /^https:\/\/[^\s/]+$/i.test(String(row.current_url || '').replace(/\/+$/, '')) ? String(row.current_url).replace(/\/+$/, '') : null,
    wahaVersion: String(meta.waha_version || '').trim() || null,
    autoRestart: autoRestartFrom(meta.auto_restart)
  };
  if (silentMs > staleMinutes * 60_000) return { ...base, ok: false, problem: 'bridge_silent', since: base.lastSeen };
  const upper = status.toUpperCase();
  if (upper === 'WORKING') return { ...base, ok: true, problem: null, since: null };
  // A bridge too old to say what WAHA reports: believe its own status.
  if (!upper) {
    return String(row.status || '').toLowerCase() === 'online'
      ? { ...base, ok: true, problem: null, since: null }
      : { ...base, ok: false, problem: 'not_working', since: null };
  }
  let problem = 'not_working';
  if (/^(?:SCAN_QR_CODE|PASSKEY_REQUIRED|PASSKEY_CONFIRMATION_REQUIRED)$/.test(upper)) problem = 'logged_out';
  else if (upper === 'STARTING') problem = 'stuck_starting';
  else if (upper === 'FAILED') problem = 'failed';
  else if (upper === 'STOPPED' || upper === 'NOT_FOUND') problem = 'stopped';
  else if (upper.startsWith('ERROR')) problem = 'waha_unreachable';
  return { ...base, ok: false, problem, since: null };
}

// ------------------------------------------------------------------ words --

function minutesWord(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  return m === 1 ? '1 minute' : `${m} minutes`;
}

function durationWords(ms) {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 60) return minutesWord(minutes);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days) return `${days} day${days === 1 ? '' : 's'}${hours ? ` ${hours} h` : ''}`;
  return mins ? `${hours} h ${mins} min` : `${hours} h`;
}

function clock(date, timeZone) {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
}

function day(date, timeZone) {
  return new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(date);
}

/** "02:23 Tue 8 Dec, Kampala time (23:23 Mon 7 Dec in London)" */
function whenWords(date) {
  const at = new Date(date);
  return `${clock(at, 'Africa/Kampala')} ${day(at, 'Africa/Kampala')}, Kampala time (${clock(at, 'Europe/London')} ${day(at, 'Europe/London')} in London)`;
}

function kampalaParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Kampala', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23'
  }).formatToParts(date).reduce((acc, part) => ({ ...acc, [part.type]: part.value }), {});
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

function stepsFor(problem, health, latest) {
  const spec = PROBLEMS[problem] || PROBLEMS.not_working;
  const steps = typeof spec.fix === 'function' ? spec.fix(health, latest) : spec.fix;
  return steps.map((step, index) => `${index + 1}. ${step}`);
}

function buildDownEmail({ health, since, now = new Date(), alertNo = 1, waiting = 0, latest = null }) {
  const spec = PROBLEMS[health.problem] || PROBLEMS.not_working;
  const downFor = durationWords(now.getTime() - new Date(since).getTime());
  const kampalaSince = clock(new Date(since), 'Africa/Kampala');
  const subject = alertNo > 1
    ? `[makaug] WhatsApp still down after ${downFor} (since ${kampalaSince} Kampala)`
    : `[makaug] WhatsApp is down: the bot cannot answer (since ${kampalaSince} Kampala)`;
  const lines = [
    `The makaug WhatsApp bot has not been able to answer anyone since ${whenWords(since)}: ${downFor} now.`,
    '',
    `What we see: ${spec.what(health, settings())}${health.problem !== 'bridge_silent' && health.silentMinutes != null ? ` (The bridge last checked in ${health.silentMinutes ? `${minutesWord(health.silentMinutes)} ago` : 'just now'}.)` : ''}`
  ];
  const cause = typeof spec.cause === 'function' ? spec.cause(health, latest) : spec.cause;
  if (cause) lines.push('', cause);
  lines.push('', 'How to fix it:', ...stepsFor(health.problem, health, latest),
    `${stepsFor(health.problem, health, latest).length + 1}. Within a few minutes of the fix this address sends "WhatsApp is back". If that has not come within 10 minutes, it is still down.`);
  if (health.wahaVersion || latest?.version) {
    lines.push('', `WAHA version: we run ${health.wahaVersion || 'an unknown version'}${latest?.version ? `; the newest is ${latest.version}` : ''}.`);
  }
  lines.push('',
    waiting > 0
      ? `Messages waiting to go out: ${waiting}. They go by themselves once WhatsApp is back.`
      : 'No messages are waiting to go out.',
    `Live status: ${BRIDGE_HEALTH_URL}`,
    `WhatsApp inbox: ${INBOX_URL}`,
    '',
    `The makaug WhatsApp watchdog checks every 2 minutes and writes again every ${durationWords(settings().repeatMinutes * 60_000)} while WhatsApp stays down.`);
  return { subject, text: lines.join('\n') };
}

function buildBackEmail({ since, backAt, waiting = 0 }) {
  const downFor = durationWords(new Date(backAt).getTime() - new Date(since).getTime());
  return {
    subject: `[makaug] WhatsApp is back (down ${downFor})`,
    text: [
      `The makaug WhatsApp bot is answering again since ${whenWords(backAt)}.`,
      `It was down for ${downFor}, from ${whenWords(since)}.`,
      '',
      waiting > 0
        ? `${waiting} message${waiting === 1 ? '' : 's'} queued while it was down ${waiting === 1 ? 'is' : 'are'} going out now.`
        : 'Nothing was left waiting to go out.',
      `Anyone who wrote while it was down: WhatsApp delivers most of those messages now and the bot answers them, but it is worth a look in the inbox: ${INBOX_URL}`,
      '',
      'Sent by the makaug WhatsApp watchdog.'
    ].join('\n')
  };
}

function buildVersionEmail({ running, latest, behindBy = 1, runningReleasedAt = null, now = new Date() }) {
  const ageDays = runningReleasedAt ? Math.floor((now.getTime() - new Date(runningReleasedAt).getTime()) / 86_400_000) : null;
  return {
    subject: `[makaug] Time to update WhatsApp's WAHA: ${running} to ${latest.version}`,
    text: [
      `Our WhatsApp server (makaug-waha) runs WAHA ${running}${ageDays != null ? `, released ${ageDays} days ago` : ''}. The newest is ${latest.version}, out since ${day(new Date(latest.pushedAt), 'Africa/Kampala')}${behindBy > 1 ? `; we are ${behindBy} releases behind` : ''}.`,
      '',
      'WhatsApp refuses old versions without warning. On 8 Dec 2026 it refused 2026.8.2, three months old, and the bot answered nobody for 5 h 25 min.',
      '',
      'Updating takes about 5 minutes and WhatsApp stays linked (no QR code). Best done when it is quiet:',
      `1. Open ${RENDER_URL}, makaug-waha, Settings, Image URL.`,
      `2. Change it to docker.io/devlikeapro/waha:${latest.tag}, save, and let it deploy.`,
      '3. After 3 minutes send "Hi" to the makaug WhatsApp number and check it answers.',
      '',
      `This reminder comes back every ${settings().versionRepeatDays} days until we are up to date.`
    ].join('\n')
  };
}

// --------------------------------------------------------------- versions --

function parseVersion(value) {
  const match = String(value || '').match(/(\d{4})\.(\d{1,2})\.(\d{1,3})/);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** WAHA's GOWS releases on Docker Hub, newest first: [{ tag, version, pushedAt }]. */
async function fetchWahaReleases({ fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') return [];
  const response = await fetchImpl(DOCKER_TAGS_URL, { signal: AbortSignal.timeout(15_000), headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Docker Hub answered ${response.status}`);
  const body = await response.json();
  return (Array.isArray(body?.results) ? body.results : [])
    .map((item) => ({ tag: String(item?.name || ''), pushedAt: item?.tag_last_pushed || item?.last_updated || null }))
    .filter((item) => /^gows-\d{4}\.\d{1,2}\.\d{1,3}$/.test(item.tag))
    .map((item) => ({ ...item, version: item.tag.slice('gows-'.length) }))
    .sort((a, b) => compareVersions(b.version, a.version));
}

let releaseCache = { at: 0, latest: null, releases: [] };
// The Kampala date this process last saw the daily version check done.
let versionCheckedOn = null;

async function latestRelease({ fetchImpl, now = new Date(), maxAgeMs = 6 * 3_600_000 } = {}) {
  if (releaseCache.latest && now.getTime() - releaseCache.at < maxAgeMs) return releaseCache;
  try {
    const releases = await fetchWahaReleases({ fetchImpl });
    if (releases.length) releaseCache = { at: now.getTime(), latest: releases[0], releases };
  } catch (error) {
    logger.warn('WhatsApp watchdog could not read WAHA releases', { error: error.message });
  }
  return releaseCache;
}

// --------------------------------------------------------------- database --

async function loadBridgeRow(db, clientId) {
  const result = await db.query(
    `SELECT client_id, status, last_seen_at, last_error, current_url, metadata
       FROM whatsapp_web_bridge_clients
      WHERE client_id = $1
      LIMIT 1`,
    [clientId]
  );
  return result.rows[0] || null;
}

async function messagesWaitingSince(db, since) {
  try {
    const result = await db.query(
      `SELECT COUNT(*)::int AS waiting
         FROM outbound_message_queue
        WHERE channel = 'whatsapp'
          AND status IN ('pending', 'retry')
          AND created_at >= $1::timestamptz`,
      [new Date(since).toISOString()]
    );
    return Number(result.rows[0]?.waiting || 0);
  } catch (_error) {
    return 0;
  }
}

/** Run fn(client) under the watchdog's lock; null if the other instance holds it. */
async function withWatchdogLock(db, fn) {
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const locked = await client.query('SELECT pg_try_advisory_xact_lock(hashtext($1)) AS ok', [LOCK_KEY]);
    if (!locked.rows[0]?.ok) {
      await client.query('ROLLBACK');
      return null;
    }
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function record(client, action, details) {
  const result = await client.query(
    `INSERT INTO audit_logs (actor_id, action, details) VALUES ($1, $2, $3::jsonb) RETURNING id, created_at`,
    [ACTOR, action, JSON.stringify(details)]
  );
  return result.rows[0] || null;
}

/** The outage still open, if any: its down row and its alerts so far. */
async function openOutage(client) {
  const up = await client.query(
    `SELECT created_at FROM audit_logs WHERE action = $1 ORDER BY created_at DESC LIMIT 1`, [ACTION.up]);
  const upAt = up.rows[0]?.created_at || new Date(0);
  const down = await client.query(
    `SELECT id, details, created_at FROM audit_logs
      WHERE action = $1 AND created_at > $2
      ORDER BY created_at ASC LIMIT 1`, [ACTION.down, upAt]);
  const row = down.rows[0];
  if (!row) return null;
  const alerts = await client.query(
    `SELECT id, details, created_at FROM audit_logs
      WHERE action = $1 AND created_at >= $2
      ORDER BY created_at DESC`, [ACTION.alert, row.created_at]);
  const since = row.details?.since ? new Date(row.details.since) : new Date(row.created_at);
  return {
    id: row.id,
    since: Number.isNaN(since.getTime()) ? new Date(row.created_at) : since,
    problem: row.details?.problem || null,
    alerts: alerts.rows.length,
    lastAlert: alerts.rows[0]
      ? { at: new Date(alerts.rows[0].created_at), problem: alerts.rows[0].details?.problem || null, sent: alerts.rows[0].details?.sent }
      : null
  };
}

async function emailEveryone(message, { send = sendSupportEmail } = {}) {
  const to = recipients();
  const results = await Promise.all(to.map(async (address) => {
    try {
      const result = await send({ to: address, subject: message.subject, text: message.text });
      return { to: address, sent: result?.sent === true, reason: result?.reason || null };
    } catch (error) {
      return { to: address, sent: false, reason: String(error.message || error).slice(0, 160) };
    }
  }));
  return { anySent: results.some((r) => r.sent), results };
}

async function noteDelivery(db, id, delivery) {
  if (!id) return;
  await db.query(
    `UPDATE audit_logs SET details = details || $2::jsonb WHERE id = $1`,
    [id, JSON.stringify({ sent: delivery.anySent, delivery: delivery.results })]
  ).catch(() => {});
}

// ------------------------------------------------------------------- tick --

/**
 * One look. Returns what it saw and did, for the logs and the tests.
 * deps: { now, send, fetchImpl } stand in for the clock, email and Docker Hub.
 */
async function tickWatchdog(db, deps = {}) {
  const now = deps.now || new Date();
  const conf = settings();
  const row = await loadBridgeRow(db, conf.clientId);
  const health = assessBridge(row, { now, staleMinutes: conf.staleMinutes });
  if (!health) return { skipped: 'no_bridge_row' };

  const decision = await withWatchdogLock(db, async (client) => {
    const open = await openOutage(client);
    if (health.ok) {
      if (!open) return { state: 'ok' };
      const minutes = Math.round((now.getTime() - open.since.getTime()) / 60_000);
      await record(client, ACTION.up, {
        client_id: conf.clientId, since: open.since.toISOString(), back_at: now.toISOString(),
        minutes_down: minutes, alerts: open.alerts
      });
      return { state: 'back', since: open.since, emailBack: open.alerts > 0 };
    }

    let outage = open;
    if (!outage) {
      const since = health.since && health.since < now ? health.since : now;
      const down = await record(client, ACTION.down, {
        client_id: conf.clientId, since: since.toISOString(), problem: health.problem, waha_status: health.status
      });
      outage = { id: down?.id, since, problem: health.problem, alerts: 0, lastAlert: null };
    }
    const downMs = now.getTime() - outage.since.getTime();
    if (downMs < conf.alertMinutes * 60_000) return { state: 'down', since: outage.since, alert: false };

    const last = outage.lastAlert;
    // The alert row is stamped a moment after the look that wrote it, so the
    // look two hours later would miss it by milliseconds without this minute.
    const sinceLast = last ? now.getTime() - last.at.getTime() + 60_000 : Infinity;
    const due = !last
      || sinceLast >= conf.repeatMinutes * 60_000
      || (last.problem !== health.problem && sinceLast >= conf.retryMinutes * 60_000)
      || (last.sent === false && sinceLast >= conf.retryMinutes * 60_000);
    if (!due) return { state: 'down', since: outage.since, alert: false };
    const alertNo = outage.alerts + 1;
    const alert = await record(client, ACTION.alert, {
      client_id: conf.clientId, since: outage.since.toISOString(), problem: health.problem,
      waha_status: health.status, alert_no: alertNo, to: recipients()
    });
    return { state: 'down', since: outage.since, alert: true, alertNo, alertId: alert?.id };
  });

  if (!decision) return { skipped: 'locked' };

  if (decision.state === 'back' && decision.emailBack) {
    const waiting = await messagesWaitingSince(db, decision.since);
    const delivery = await emailEveryone(buildBackEmail({ since: decision.since, backAt: now, waiting }), deps);
    logger.info('WhatsApp watchdog: WhatsApp is back', { since: decision.since.toISOString(), emailed: delivery.anySent });
    return { ...decision, delivery };
  }
  if (decision.state === 'back') {
    logger.info('WhatsApp watchdog: short outage over, nobody emailed', { since: decision.since.toISOString() });
    return decision;
  }
  if (decision.state === 'down' && decision.alert) {
    const [waiting, releases] = await Promise.all([
      messagesWaitingSince(db, decision.since),
      latestRelease({ fetchImpl: deps.fetchImpl, now })
    ]);
    const message = buildDownEmail({ health, since: decision.since, now, alertNo: decision.alertNo, waiting, latest: releases.latest });
    const delivery = await emailEveryone(message, deps);
    await noteDelivery(db, decision.alertId, delivery);
    logger.warn('WhatsApp watchdog: WhatsApp is down, team emailed', {
      problem: health.problem, waha_status: health.status, since: decision.since.toISOString(),
      alert_no: decision.alertNo, emailed: delivery.anySent
    });
    return { ...decision, problem: health.problem, delivery };
  }
  return { ...decision, problem: health.problem || null };
}

/**
 * Once a day, after 09:00 Kampala: is the WAHA the bridge reports behind the
 * newest release by more than the soak time? Then one email, repeated every
 * three weeks while it stays behind.
 */
async function tickVersionCheck(db, deps = {}) {
  const now = deps.now || new Date();
  const conf = settings();
  const today = kampalaParts(now);
  if (today.hour < conf.versionHourKampala) return { skipped: 'too_early' };
  if (versionCheckedOn === today.date && !deps.now) return { skipped: 'done_today' };

  const claim = await withWatchdogLock(db, async (client) => {
    const done = await client.query(
      `SELECT 1 FROM audit_logs WHERE action = $1 AND details->>'kampala_date' = $2 LIMIT 1`, [ACTION.version, today.date]);
    if (done.rows[0]) return { already: true };
    const row = await record(client, ACTION.version, { kampala_date: today.date });
    const lastEmail = await client.query(
      `SELECT created_at FROM audit_logs WHERE action = $1 AND details->>'emailed' = 'true'
        ORDER BY created_at DESC LIMIT 1`, [ACTION.version]);
    return { id: row?.id, lastEmailAt: lastEmail.rows[0]?.created_at ? new Date(lastEmail.rows[0].created_at) : null };
  });
  if (!claim) return { skipped: 'locked' };
  versionCheckedOn = today.date;
  if (claim.already) return { skipped: 'done_today' };

  const bridge = await loadBridgeRow(db, conf.clientId);
  const running = String(bridge?.metadata?.waha_version || '').trim();
  const { latest, releases } = await latestRelease({ fetchImpl: deps.fetchImpl, now, maxAgeMs: 60 * 60_000 });
  const outcome = { running: running || null, latest: latest?.version || null, emailed: false };
  if (!running || !parseVersion(running) || !latest) {
    outcome.reason = !running ? 'bridge_does_not_report_version' : (!latest ? 'releases_unavailable' : 'unreadable_version');
  } else {
    const newer = releases.filter((item) => compareVersions(item.version, running) > 0);
    const soaked = newer.filter((item) => item.pushedAt && now.getTime() - new Date(item.pushedAt).getTime() >= conf.versionSoakDays * 86_400_000);
    outcome.behind_by = newer.length;
    const quietLongEnough = !claim.lastEmailAt || now.getTime() - claim.lastEmailAt.getTime() >= conf.versionRepeatDays * 86_400_000;
    if (soaked.length && quietLongEnough) {
      const runningRelease = releases.find((item) => compareVersions(item.version, running) === 0);
      const delivery = await emailEveryone(buildVersionEmail({
        running, latest, behindBy: newer.length, runningReleasedAt: runningRelease?.pushedAt || null, now
      }), deps);
      outcome.emailed = delivery.anySent;
      outcome.delivery = delivery.results;
    } else {
      outcome.reason = soaked.length ? 'reminded_recently' : (newer.length ? 'newest_still_soaking' : 'up_to_date');
    }
  }
  await db.query(`UPDATE audit_logs SET details = details || $2::jsonb WHERE id = $1`,
    [claim.id, JSON.stringify(outcome)]).catch(() => {});
  if (outcome.emailed) logger.warn('WhatsApp watchdog: WAHA update needed, team emailed', { running, latest: latest?.version });
  return outcome;
}

let watchdogTimer = null;
let ticking = false;

function startWhatsappWatchdog(db) {
  if (watchdogTimer || !process.env.DATABASE_URL || !watchdogEnabled()) return null;
  const conf = settings();
  watchdogTimer = startStaggeredInterval('whatsapp_watchdog', async () => {
    if (ticking) return;
    ticking = true;
    try {
      await tickWatchdog(db).catch((error) => logger.error('WhatsApp watchdog tick failed', { error: error.message }));
      await tickVersionCheck(db).catch((error) => logger.error('WhatsApp watchdog version check failed', { error: error.message }));
    } finally {
      ticking = false;
    }
  }, conf.pollMs);
  logger.info('WhatsApp watchdog armed', {
    client_id: conf.clientId, poll_ms: conf.pollMs, alert_minutes: conf.alertMinutes,
    repeat_minutes: conf.repeatMinutes, recipients: recipients().length
  });
  return watchdogTimer;
}

/** For King: what the watchdog sees now, the open outage, and the last of each kind of row. */
async function watchdogStatus(db, { now = new Date() } = {}) {
  const conf = settings();
  const row = await loadBridgeRow(db, conf.clientId);
  const health = assessBridge(row, { now, staleMinutes: conf.staleMinutes });
  const recent = await db.query(
    `SELECT action, details, created_at FROM audit_logs
      WHERE action = ANY($1::text[])
      ORDER BY created_at DESC LIMIT 20`, [Object.values(ACTION)]);
  return {
    enabled: watchdogEnabled(),
    client_id: conf.clientId,
    recipients: recipients(),
    settings: { alert_minutes: conf.alertMinutes, repeat_minutes: conf.repeatMinutes, stale_minutes: conf.staleMinutes, poll_ms: conf.pollMs },
    health: health && { ok: health.ok, problem: health.problem, waha_status: health.status, last_seen_at: health.lastSeen, waha_version: health.wahaVersion },
    latest_waha_release: releaseCache.latest,
    recent: recent.rows
  };
}

/** A test email from King, so the address and the provider are known to work before they are needed. */
async function sendTestEmail({ send = sendSupportEmail } = {}) {
  return emailEveryone({
    subject: '[makaug] WhatsApp watchdog test: nothing is wrong',
    text: [
      'This is a test from the makaug WhatsApp watchdog. WhatsApp is fine; nothing needs doing.',
      '',
      'If WhatsApp ever stops answering for 10 minutes, an email like this comes to this address with what is wrong and how to fix it, again every 2 hours while it lasts, and "WhatsApp is back" when it is.',
      '',
      `Live status: ${BRIDGE_HEALTH_URL}`
    ].join('\n')
  }, { send });
}

module.exports = {
  ACTION,
  startWhatsappWatchdog,
  tickWatchdog,
  tickVersionCheck,
  watchdogStatus,
  sendTestEmail,
  __test: {
    assessBridge,
    autoRestartFrom,
    versionVerdict,
    cantConnectCause,
    cantConnectSteps,
    buildDownEmail,
    buildBackEmail,
    buildVersionEmail,
    durationWords,
    whenWords,
    kampalaParts,
    parseVersion,
    compareVersions,
    fetchWahaReleases,
    recipients,
    settings,
    resetReleaseCache: () => { releaseCache = { at: 0, latest: null, releases: [] }; versionCheckedOn = null; }
  }
};
