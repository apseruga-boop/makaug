'use strict';
// 16 Dec 2026: a caller's own list rows past the 400-row read cap were never offered.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'services', 'callingScreen.js'), 'utf8');

test('the caller list read is not capped at 400 rows', () => {
  assert.match(src, /const LIST_ROWS_MIN = 5000;/);
  const i = src.indexOf('FROM outreach_list_numbers\n        WHERE accepted IS TRUE AND person_key = $1 AND list_day <= $2::date ORDER BY list_day ASC');
  assert.ok(i > 0, 'list query found');
  const tail = src.slice(i, i + 400);
  assert.match(tail, /Math\.max\(Number\(limit\) \|\| 0, LIST_ROWS_MIN\)/);
});

test('the daily top-up still counts uncalled rows the same way', () => {
  const t = fs.readFileSync(path.join(__dirname, '..', 'services', 'callListTopUp.js'), 'utf8');
  assert.match(t, /o\.list_day <= \$2::date/);
});
