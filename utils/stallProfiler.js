'use strict';

// 17 Dec 2026: with the video jobs switched off, the site still stalled for
// 20-78 s at a time, often with in_flight=none, so labels alone cannot name
// the code. After a stall of MIN_STALL_MS or more this samples the CPU for
// PROFILE_MS (stalls were coming every minute or two) and logs one
// stall_profile line: the functions that used the most CPU, and the app code
// they were called from. At most one profile per COOLDOWN_MS.
// STALL_PROFILER=off switches it off.

const inspector = require('inspector');
const path = require('path');

const MIN_STALL_MS = 5000;
const PROFILE_MS = 3 * 60_000;
const COOLDOWN_MS = 20 * 60_000;
const SAMPLING_INTERVAL_US = 10_000;
const APP_ROOT = path.join(__dirname, '..');

let nextAllowedAt = 0;
let session = null;

function enabled(env = process.env) {
  return env.NODE_ENV !== 'test' && String(env.STALL_PROFILER || '').trim().toLowerCase() !== 'off';
}

function shortUrl(url = '') {
  return String(url || '').replace(/^file:\/\//, '').replace(APP_ROOT + path.sep, '').replace(/^.*node_modules\//, 'nm/');
}

function frameLabel(callFrame = {}) {
  const url = shortUrl(callFrame.url);
  const name = callFrame.functionName || '(anonymous)';
  return url ? `${name} ${url}:${Number(callFrame.lineNumber || 0) + 1}` : name;
}

function isAppFrame(callFrame = {}) {
  const url = String(callFrame.url || '');
  return url.includes(APP_ROOT) && !url.includes('node_modules') && !url.includes('stallProfiler');
}

function top(map, total, limit) {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([label, count]) => `${label} ${Math.round((count / total) * 100)}%`);
}

// A V8 CPU profile -> the busiest functions (self time) and the app code each
// sample ran under (its nearest app frame), as percentages of busy samples.
function summarizeProfile(profile = {}, limit = 10) {
  const nodes = new Map((profile.nodes || []).map((node) => [node.id, node]));
  const parent = new Map();
  for (const node of nodes.values()) for (const child of node.children || []) parent.set(child, node.id);
  const self = new Map();
  const app = new Map();
  let busy = 0;
  let idle = 0;
  for (const id of profile.samples || []) {
    const node = nodes.get(id);
    if (!node) continue;
    if (node.callFrame?.functionName === '(idle)') { idle += 1; continue; }
    busy += 1;
    const label = frameLabel(node.callFrame);
    self.set(label, (self.get(label) || 0) + 1);
    let cursor = node;
    while (cursor && !isAppFrame(cursor.callFrame)) cursor = nodes.get(parent.get(cursor.id));
    const appLabel = cursor ? frameLabel(cursor.callFrame) : '(no app frame)';
    app.set(appLabel, (app.get(appLabel) || 0) + 1);
  }
  const total = busy || 1;
  return {
    busyPct: Math.round((busy / Math.max(1, busy + idle)) * 100),
    topSelf: top(self, total, limit),
    topApp: top(app, total, limit)
  };
}

function post(method, params = {}) {
  return new Promise((resolve, reject) => {
    session.post(method, params, (error, result) => (error ? reject(error) : resolve(result)));
  });
}

async function profileFor(ms, logger, blockedMs) {
  session = new inspector.Session();
  session.connect();
  try {
    await post('Profiler.enable');
    await post('Profiler.setSamplingInterval', { interval: SAMPLING_INTERVAL_US });
    await post('Profiler.start');
    await new Promise((resolve) => { const t = setTimeout(resolve, ms); t.unref?.(); });
    const { profile } = await post('Profiler.stop');
    const summary = summarizeProfile(profile);
    logger?.warn?.(`stall_profile after_stall_ms=${blockedMs} window_s=${Math.round(ms / 1000)} busy_pct=${summary.busyPct} top_app=${summary.topApp.join(' | ') || 'none'} top_self=${summary.topSelf.join(' | ') || 'none'}`);
  } finally {
    try { await post('Profiler.disable'); } catch (_) { /* already gone */ }
    session.disconnect();
    session = null;
  }
}

// Called by the stall detector. Starts one profile at a time, then cools down.
function onStall(blockedMs, logger, { now = Date.now(), env = process.env } = {}) {
  if (!enabled(env) || blockedMs < MIN_STALL_MS || session || now < nextAllowedAt) return false;
  nextAllowedAt = now + PROFILE_MS + COOLDOWN_MS;
  profileFor(PROFILE_MS, logger, blockedMs).catch((error) => {
    logger?.warn?.('stall_profile failed', { error: String(error?.message || error).slice(0, 200) });
  });
  return true;
}

module.exports = { onStall, summarizeProfile, enabled, MIN_STALL_MS, PROFILE_MS, COOLDOWN_MS };
