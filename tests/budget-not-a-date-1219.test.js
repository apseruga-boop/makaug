'use strict';

/**
 * 19 Dec 2026, 20:46 in Kampala. Asked whether it was a short stay or a
 * monthly rent, and the budget, somebody looking for a 3-bedroom apartment in
 * Ntinda answered "From 24th": the day they need it. The bot read 24 as money
 * and sent a list headed "a 3-bedroom apartment to rent from USh
 * 24,000/month". A day of the month is a date, not a budget.
 *
 * No name or number here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const route = require('../routes/whatsapp').__test;

const read = (text) => route.extractNaturalSearchFilters(text, {}, 'any', {}) || {};
const budgetOf = (text) => {
  const filters = read(text);
  return { min: Number(filters.minBudgetUgx) || 0, max: Number(filters.maxBudgetUgx) || 0 };
};

test('a day of the month is never a budget', () => {
  for (const text of ['From 24th', 'from 24th December', 'from 1st Jan', 'From 24 to 30 Dec', 'Dec 24', 'From 24th, 2 weeks']) {
    assert.deepStrictEqual(budgetOf(text), { min: 0, max: 0 }, text);
  }
});

test('the budget beside a date is still read, and "from 500k" is still a floor', () => {
  assert.deepStrictEqual(budgetOf('from 500k'), { min: 500000, max: 0 });
  assert.deepStrictEqual(budgetOf('budget from 800k'), { min: 800000, max: 0 });
  assert.strictEqual(budgetOf('single room in Kireka 150k from 1st Jan').max, 150000);
  assert.strictEqual(budgetOf('Dec 24, 2 bedrooms in Kira under 800k').max, 800000);
  assert.strictEqual(budgetOf('2 bedrooms in Ntinda, 1.5m a month, from 24th').max, 1500000);
});
