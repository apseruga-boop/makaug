#!/usr/bin/env node
// SELECT-only onboarding report for one caller (any person_key).
// Usage: DATABASE_URL=... node scripts/caller-onboarding-report.js <person_key> [--json]
// Runs inside a READ ONLY transaction, never prints tokens, passwords or full phone numbers.
require('dotenv').config();
const { Client } = require('pg');

const TABS = ['new_agents', 'say_hi', 'payments'];

const SQL = {
  user: `SELECT id::text AS id, status, role, profile_data->>'staff_scope' AS scope, last_login_at, password_hash IS NOT NULL AS has_password
           FROM users WHERE profile_data->>'person_key' = $1 ORDER BY created_at DESC LIMIT 1`,
  links: `SELECT l.created_at, l.expires_at, l.used_at, l.revoked_at FROM staff_setup_links l
           JOIN users u ON u.id = l.user_id WHERE u.profile_data->>'person_key' = $1 ORDER BY l.created_at DESC LIMIT 5`,
  commission: `SELECT active, role, rate_pct, user_id::text AS user_id FROM commission_staff WHERE person_key = $1`,
  target: `SELECT calls_per_day, closes_per_day, effective_from::text AS effective_from FROM call_targets
            WHERE person_key = $1 AND effective_from <= CURRENT_DATE ORDER BY effective_from DESC LIMIT 1`,
  plans: `SELECT count(*)::int AS n, max(day)::text AS last_day FROM call_day_plans WHERE person_key = $1`,
  list: `SELECT count(*) FILTER (WHERE list_day <= CURRENT_DATE + 3 AND list_day < DATE '2099-01-01')::int AS dated_soon,
                count(*) FILTER (WHERE list_day > CURRENT_DATE + 3 AND list_day < DATE '2099-01-01')::int AS dated_later,
                count(*) FILTER (WHERE list_day >= DATE '2099-01-01')::int AS reserve,
                min(list_day) FILTER (WHERE list_day >= CURRENT_DATE)::text AS next_day
           FROM outreach_list_numbers WHERE person_key = $1 AND accepted IS TRUE`,
  topup: `SELECT count(*)::int AS n, max(at) AS last_at, max(day)::text AS last_day FROM call_list_topup_log WHERE person_key = $1`,
  tabs: `SELECT key, active FROM call_tasks WHERE key = ANY($1::text[])`,
  notices: `SELECT count(*)::int AS n, count(*) FILTER (WHERE acknowledged_at IS NULL)::int AS unread FROM staff_notices WHERE staff_user_id::text = $1`,
  sessions: `SELECT count(*)::int AS n, max(started_at) AS last_at,
                    (array_agg(device ORDER BY started_at DESC))[1] AS last_device
               FROM call_sessions WHERE person_key = $1`,
  mic: `SELECT e.kind, count(*)::int AS n, max(e.at) AS last_at FROM call_session_events e
          JOIN call_sessions s ON s.id = e.session_id
         WHERE s.person_key = $1 AND e.kind IN ('notes_check_passed', 'notes_check_failed', 'notes_start', 'notes_error')
           AND e.at > NOW() - INTERVAL '14 days' GROUP BY e.kind`
};

function day(v) { return v ? new Date(v).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'never'; }

// Pure: turns the query results into checklist lines. Exported for tests.
function buildChecklist(r, now = new Date()) {
  const out = [];
  const add = (state, item, detail) => out.push({ state, item, detail });
  const u = r.user;
  if (!u) add('missing', 'Staff login', 'No user has this person_key in profile_data.');
  else add(u.status === 'active' && u.scope === 'caller' ? 'ok' : 'check', 'Staff login', `status ${u.status}, role ${u.role}, scope ${u.scope || 'none'}, last login ${day(u.last_login_at)}`);
  const link = (r.links || [])[0];
  const signedIn = u && u.last_login_at && link && link.used_at;
  if (!link) add('missing', 'Setup link', 'No setup link made yet. King makes one in Staff logins and hands it over in person.');
  else if (link.used_at) add('ok', 'Setup link', `used ${day(link.used_at)}`);
  else if (link.revoked_at) add('missing', 'Setup link', `revoked ${day(link.revoked_at)}: make a new one`);
  else if (new Date(link.expires_at) < now) add('missing', 'Setup link', `expired ${day(link.expires_at)} unused: make a new one`);
  else add('check', 'Setup link', `made ${day(link.created_at)}, not used yet, expires ${day(link.expires_at)}`);
  const c = r.commission;
  if (!c) add('missing', 'Commission', 'No commission_staff row.');
  else add(c.active && u && c.user_id === u.id ? 'ok' : 'missing', 'Commission', `active ${c.active}, ${c.role}, ${c.rate_pct}%, ${u && c.user_id === u.id ? 'linked to the login' : 'NOT linked to the login'}`);
  const t = r.target;
  add(t ? 'ok' : 'missing', 'Targets', t ? `${t.calls_per_day} calls / ${t.closes_per_day} closes a day from ${t.effective_from}` : 'No call_targets row: the screen will not open for them.');
  add('info', 'Day plans', r.plans && r.plans.n ? `${r.plans.n} plans, last ${r.plans.last_day}` : 'None (optional: King agrees one on the day).');
  const l = r.list || {};
  const listed = (l.dated_soon || 0) + (l.dated_later || 0) + (l.reserve || 0);
  add(listed ? 'ok' : 'missing', 'Number list', `${l.dated_soon || 0} dated in the next 3 days, ${l.dated_later || 0} later, ${l.reserve || 0} in reserve, next list day ${l.next_day || 'none'}`);
  const tp = r.topup || {};
  add(tp.n ? 'ok' : 'check', '06:00 top-up', tp.n ? `${tp.n} rows, last ${day(tp.last_at)}` : 'Never topped up yet.');
  const tabs = r.tabs || [];
  const missingTabs = TABS.filter((k) => !tabs.some((x) => x.key === k && x.active));
  add(missingTabs.length ? 'missing' : 'ok', 'Tabs', missingTabs.length ? `inactive or missing: ${missingTabs.join(', ')}` : 'New agents, Say Hi, Payments on');
  const n = r.notices || {};
  add('info', 'Notices', `${n.n || 0} sent, ${n.unread || 0} unread`);
  const s = r.sessions || {};
  const mic = Object.fromEntries((r.mic || []).map((x) => [x.kind, x]));
  const dev = String(s.last_device || '');
  const micState = (dev.match(/mic:([a-z]+)/) || [])[1] || '';
  if (!s.n) add('check', 'Mic check', 'Not done: they have not opened the calling screen yet.');
  else add(micState === 'ok' || mic.notes_check_passed ? 'ok' : 'check', 'Mic check',
    `last device ${dev || 'unknown'}; 14 days: ${mic.notes_check_passed ? mic.notes_check_passed.n : 0} passed, ${mic.notes_check_failed ? mic.notes_check_failed.n : 0} failed, notes ${mic.notes_start ? mic.notes_start.n : 0} started / ${mic.notes_error ? mic.notes_error.n : 0} errors`);
  add('info', 'Sessions', `${s.n || 0} sessions, last ${day(s.last_at)}`);
  return { ready: !out.some((x) => x.state === 'missing') && Boolean(signedIn), items: out };
}

async function collect(client, personKey) {
  const one = async (sql, p) => (await client.query(sql, p)).rows[0] || null;
  const all = async (sql, p) => (await client.query(sql, p)).rows;
  const user = await one(SQL.user, [personKey]);
  return {
    user,
    links: await all(SQL.links, [personKey]),
    commission: await one(SQL.commission, [personKey]),
    target: await one(SQL.target, [personKey]),
    plans: await one(SQL.plans, [personKey]),
    list: await one(SQL.list, [personKey]),
    topup: await one(SQL.topup, [personKey]),
    tabs: await all(SQL.tabs, [TABS]),
    notices: user ? await one(SQL.notices, [user.id]) : null,
    sessions: await one(SQL.sessions, [personKey]),
    mic: await all(SQL.mic, [personKey])
  };
}

async function main() {
  const personKey = String(process.argv[2] || '').trim().toLowerCase();
  if (!/^[a-z0-9_]{1,40}$/.test(personKey)) { console.error('Usage: node scripts/caller-onboarding-report.js <person_key> [--json]'); process.exit(2); }
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: /render\.com|sslmode=require/.test(process.env.DATABASE_URL || '') ? { rejectUnauthorized: false } : undefined });
  await client.connect();
  try {
    await client.query('BEGIN READ ONLY');
    const report = buildChecklist(await collect(client, personKey));
    await client.query('ROLLBACK');
    if (process.argv.includes('--json')) { console.log(JSON.stringify({ person_key: personKey, ...report }, null, 2)); return; }
    const icon = { ok: '✅', missing: '❌', check: '⚠️ ', info: 'ℹ️ ' };
    console.log(`Onboarding report: ${personKey} (${report.ready ? 'ready' : 'not ready yet'})`);
    for (const x of report.items) console.log(`${icon[x.state]} ${x.item}: ${x.detail}`);
  } finally { await client.end(); }
}

if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });
module.exports = { SQL, TABS, buildChecklist };
