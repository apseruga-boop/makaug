'use strict';
// Team hub end to end on a scratch Postgres (PGlite, in memory). No real staff and no live database are touched.
// Skipped when @electric-sql/pglite is not installed (it is not a dependency of the app):
//   npm i --no-save @electric-sql/pglite && node --test tests/team-hub-e2e.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let PGlite = null;
try { ({ PGlite } = require('@electric-sql/pglite')); } catch (_) { /* optional */ }

const ID = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const STAFF = [
  [1, 'Moderator 1', 'Makaug', 'active', {}], [2, 'Moderator 3', 'Makaug', 'active', {}], [3, 'Moderator 4', 'Makaug', 'active', {}], [4, 'Moderator 5', 'Makaug', 'active', {}],
  [5, 'Ronald', 'Makaug', 'active', { person_key: 'ronald', staff_scope: 'caller' }],
  [6, 'Sharon', 'Makaug', 'active', { person_key: 'sharon', staff_scope: 'staff' }],
  [7, 'Zamu', 'Mutaasa', 'active', { person_key: 'zamu', staff_scope: 'caller' }],
  [8, 'Arthur', '(test)', 'active', { person_key: 'arthurtest', staff_scope: 'caller', sandbox: 'true' }],
  [9, 'Former', 'Person', 'inactive', { person_key: 'former', staff_scope: 'caller' }]
];

test('team hub on a real (scratch) Postgres: one person, whole team of 7 incl. Zamu, templates, no real sends', { skip: !PGlite }, async () => {
  const pg = new PGlite();
  await pg.exec(`CREATE TABLE users (id uuid PRIMARY KEY, first_name text, last_name text, role text, status text, profile_data jsonb);
    CREATE TABLE call_attempts (person_key text, status text, outcome text, is_close boolean DEFAULT false, tapped_at timestamptz DEFAULT now());`);
  for (const [n, f, l, st, pd] of STAFF) await pg.query('INSERT INTO users VALUES ($1,$2,$3,$4,$5,$6)', [ID(n), f, l, 'moderator', st, JSON.stringify(pd)]);
  const mig = fs.readFileSync(path.join(__dirname, '..', 'db/migrations/249_team_hub.sql'), 'utf8').replace(/^SET LOCAL .*$/gm, '');
  await pg.exec(mig);
  // Today and the week: Ronald has 31 calls and 1 paid; Zamu has just started.
  for (let i = 0; i < 31; i += 1) await pg.query("INSERT INTO call_attempts (person_key, status, outcome, is_close) VALUES ('ronald','done',$1,$2)", [i === 0 ? 'paid' : 'interested', i === 0]);

  const db = require('../config/database');
  const origQuery = db.query;
  db.query = async (sql, params = []) => { const r = await pg.query(sql, params); return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length }; };
  const calling = require('../services/callingScreen');
  const pipe = require('../services/staffPipeline');
  const origPerf = calling.performance; const origFu = pipe.followUpsDue;
  calling.performance = async () => ({ people: [
    { person_key: 'ronald', calls: 31, closes: 1, targets: { calls_per_day: 100, closes_per_day: 10 } },
    { person_key: 'zamu', calls: 0, closes: 0, targets: { calls_per_day: 60, closes_per_day: 6 } }] });
  pipe.followUpsDue = async (pk) => (pk === 'ronald' ? 4 : 0);
  const hub = require('../services/teamHub');
  try {
    // The 7: four shared moderator logins, Ronald, Sharon, Zamu. Not the practice login, not someone inactive.
    const people = await hub.staffPeople();
    assert.equal(people.length, 7);
    assert.deepEqual(people.map((p) => p.name).sort(), ['Moderator 1', 'Moderator 3', 'Moderator 4', 'Moderator 5', 'Ronald', 'Sharon', 'Zamu Mutaasa'].sort());
    const zamu = people.find((p) => p.person_key === 'zamu');
    assert.equal(zamu.scope, 'caller');

    // A message for one person shows on that person's desk and nobody else's.
    const one = await hub.send({ audience: 'person', to_user_id: zamu.user_id, kind: 'note', title: 'Hello Zamu', body: 'Welcome to the team.' }, { actor: 'Test' });
    assert.equal((await hub.staffHub(zamu.user_id)).messages.filter((m) => m.id === one.id).length, 1);
    for (const p of people.filter((x) => x.user_id !== zamu.user_id)) assert.equal((await hub.staffHub(p.user_id)).messages.length, 0, `${p.name} must not see it`);
    // Someone not on the team (practice login, inactive) cannot be messaged.
    await assert.rejects(hub.send({ audience: 'person', to_user_id: ID(8), body: 'Hi' }), /Pick someone/);
    await assert.rejects(hub.send({ audience: 'person', to_user_id: ID(9), body: 'Hi' }), /Pick someone/);

    // A whole-team message reaches all 7, and "Got it" is per person.
    const all = await hub.send({ audience: 'team', kind: 'note', title: 'Team', body: 'Team meeting at 9.' }, { actor: 'Test' });
    for (const p of people) assert.ok((await hub.staffHub(p.user_id)).messages.some((m) => m.id === all.id), `${p.name} must see the team message`);
    assert.equal((await hub.staffHub(zamu.user_id)).unread, 2);
    await hub.markRead(zamu.user_id, [all.id]);
    assert.equal((await hub.staffHub(zamu.user_id)).unread, 1);
    const king = await hub.kingHub();
    assert.equal(king.people.length, 7);
    const sentAll = king.messages.find((m) => m.id === all.id);
    assert.equal(sentAll.of, 7); assert.equal(sentAll.read, 1);
    assert.ok(sentAll.not_read.length === 6);
    // Withdrawn messages disappear from desks.
    await hub.withdraw(one.id);
    assert.equal((await hub.staffHub(zamu.user_id)).messages.some((m) => m.id === one.id), false);

    // Templates: live numbers for one person, totals for the team, general wording for Sharon.
    const ronald = people.find((p) => p.person_key === 'ronald');
    const sharon = people.find((p) => p.person_key === 'sharon');
    const rt = Object.fromEntries((await hub.templatesFor(ronald.user_id)).map((t) => [t.key, t]));
    assert.match(rt.midday.body, /31 of 100 calls and 1 of 10 paid/);
    assert.match(rt.morning.body, /4 follow-ups due/);
    assert.match(rt.weekly.body, /31 calls and 1 paid/);
    assert.equal(rt.morning.kind, 'target');
    const tt = Object.fromEntries((await hub.templatesFor('team')).map((t) => [t.key, t]));
    assert.match(tt.midday.body, /31 of 160 calls and 1 of 16 paid/);
    assert.equal(tt.morning.kind, 'note');
    const st = await hub.templatesFor(sharon.user_id);
    assert.ok(st.every((t) => t.live === false));
    // Building templates saved nothing: only the two messages above exist.
    assert.equal((await pg.query('SELECT count(*)::int AS n FROM team_messages')).rows[0].n, 2);
  } finally {
    db.query = origQuery; calling.performance = origPerf; pipe.followUpsDue = origFu;
    await pg.close();
  }
});
