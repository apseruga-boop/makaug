'use strict';

/**
 * 23 Dec 2026: an agent sent a plot again as a "QUICK SALE ... at 140m" and was
 * told "I updated its price". It stayed at 160M: the update had failed every
 * time since it was written, because Postgres could not tell the type of the
 * date passed into jsonb_build_object ("could not determine data type of
 * parameter $4"). The date is now typed, and the agent is told the price
 * changed only when it did.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const db = require('../config/database');
const route = require('../routes/whatsapp').__test;

const source = fs.readFileSync(path.join(__dirname, '../routes/whatsapp.js'), 'utf8');

test('every parameter passed into jsonb_build_object in the price update has a type', () => {
  const body = source.slice(source.indexOf('async function applyEmployeePriceDrop'), source.indexOf('function employeeLandSize'));
  const built = body.slice(body.indexOf('jsonb_build_object('), body.indexOf('WHERE id = $1'));
  const params = built.match(/\$\d+(?:::\w+)?/g) || [];
  assert.ok(params.length >= 2);
  for (const param of params) assert.match(param, /::\w+$/, `${param} needs a type`);
});

test('the price update says whether it happened', async () => {
  const saved = db.query;
  const seen = [];
  try {
    db.query = async (sql, params) => { seen.push({ sql: String(sql), params }); return { rows: [], rowCount: 1 }; };
    assert.strictEqual(await route.applyEmployeePriceDrop({ id: 'p-1', price: 160000000 }, { price: 140000000 }), true);
    assert.deepStrictEqual(seen[0].params.slice(0, 3), ['p-1', 140000000, '160000000']);
    db.query = async () => ({ rows: [], rowCount: 0 });
    assert.strictEqual(await route.applyEmployeePriceDrop({ id: 'p-1', price: 160000000 }, { price: 140000000 }), false, 'a listing no longer live or in review is not changed');
    assert.strictEqual(await route.applyEmployeePriceDrop({ id: 'p-1', price: 160000000 }, {}), false, 'no new price');
  } finally {
    db.query = saved;
  }
});

test('"I updated its price" is said only when the update went through', () => {
  assert.strictEqual((source.match(/match_type === 'price_update' \? ' I updated its price\.'/g) || []).length, 0);
  assert.strictEqual((source.match(/price_updated === true \? ' I updated its price\.'/g) || []).length, 2);
  assert.strictEqual((source.match(/existingProperty\.price_updated = await applyEmployeePriceDrop\(/g) || []).length, 2);
});
