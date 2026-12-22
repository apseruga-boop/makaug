'use strict';
/**
 * Staff desk: caller logins (Ronald, Zam) see Agents & owners (22 Dec 2026).
 * The calling screen marks a calling-only login with mkc-caller-only and used
 * to hide every other section of the desk body, so Agents & owners loaded but
 * stayed hidden and only the pinned Message from Arthur showed.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('the calling-only hide rule does not apply while the staff desk sidebar is on', () => {
  const cs = read('assets/calling-screen.js');
  assert.ok(!cs.includes("'#staff-body.mkc-caller-only > :not(#staff-calling-card){display:none !important}'"),
    'the old rule hid Agents & owners for callers');
  assert.ok(cs.includes("'body:not(.sd-on) #staff-body.mkc-caller-only > :not(#staff-calling-card){display:none !important}'"));
});

test('the desk still shows Agents & owners only on its own page, for callers too', () => {
  const sd = read('assets/staff-desk.js');
  assert.match(sd, /\['agents', '[^']+', 'Agents & owners', \['staff-agents-owners'\]\]/);
  assert.match(sd, /#staff-body > #' \+ sec \+ '\{display:none!important\}'/);
  assert.match(read('index.html'), /<section id="staff-agents-owners"[\s\S]*?id="staff-agents-owners-root"/);
});

test('the calling screen script version is bumped so browsers load the fix', () => {
  assert.match(read('index.html'), /calling-screen\.js\?v=20261222-calleragents/);
});
