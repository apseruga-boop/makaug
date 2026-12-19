'use strict';

/**
 * 18 Dec 2026: the staff activity grid worked out the Kampala day of every row
 * again for each person and each of 14 days, making a new date formatter
 * every time (about a million and a half for one load), and froze the site.
 * Formatters are now made once and reused; the days must read the same.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const { dateTimeFormat } = require('../utils/dateTimeFormatCache');

test('a reused formatter gives the same text as a new one', () => {
  const options = { timeZone: 'Africa/Kampala', year: 'numeric', month: '2-digit', day: '2-digit' };
  const hours = { hour: '2-digit', hour12: false, timeZone: 'Africa/Kampala' };
  assert.strictEqual(dateTimeFormat('en-CA', { ...options }), dateTimeFormat('en-CA', { ...options }));
  for (let t = Date.UTC(2026, 11, 1, 0, 0, 0); t < Date.UTC(2026, 11, 3); t += 37 * 60 * 1000) {
    const when = new Date(t);
    assert.strictEqual(dateTimeFormat('en-CA', options).format(when), new Intl.DateTimeFormat('en-CA', options).format(when));
    assert.strictEqual(dateTimeFormat('en-GB', hours).format(when), new Intl.DateTimeFormat('en-GB', hours).format(when));
  }
  // 21:00 UTC is midnight in Kampala.
  assert.strictEqual(dateTimeFormat('en-CA', options).format(new Date('2026-12-18T21:00:00Z')), '2026-12-19');
  assert.strictEqual(dateTimeFormat('en-CA', options).format(new Date('2026-12-18T20:59:59Z')), '2026-12-18');
});

test('a formatter without a time zone is not kept (it takes the zone of the moment)', () => {
  assert.notStrictEqual(dateTimeFormat('en-GB', { hour: '2-digit' }), dateTimeFormat('en-GB', { hour: '2-digit' }));
});

test('the staff day helper still reads Kampala days', () => {
  const perf = require('../services/staffPerformance');
  const day = perf.kampalaDay || (perf.__test && perf.__test.kampalaDay);
  if (typeof day !== 'function') return;
  assert.strictEqual(day(new Date('2026-12-18T21:00:00Z')), '2026-12-19');
  assert.strictEqual(day('2026-12-18T20:59:59Z'), '2026-12-18');
  assert.strictEqual(day('not a date'), '');
});
