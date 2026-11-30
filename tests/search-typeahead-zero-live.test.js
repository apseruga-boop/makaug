'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

// A place with no listings of its own used to say "0 live" (Ronald, 1 Nov 2026)
// and later "none here yet, nearby shown". The row should now just say
// there are no listings yet, without nearby jargon.
test('a place with no listings of its own says no listings yet', () => {
  const app = fs.readFileSync(path.join(__dirname, '../assets/makaug-app.js'), 'utf8');
  const render = app.slice(app.indexOf('function typeaheadListingCountLabel('), app.indexOf('function handleTypeaheadKeydown('));
  assert.match(render, /translateListingLabel\("no listings yet"\)/);
  assert.match(render, /translateListingLabel\("properties"\)/);
  assert.doesNotMatch(render, /none here yet, nearby shown/);
});
