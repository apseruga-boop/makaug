'use strict';

// 12 Dec 2026 outage: identical public list requests that arrive together share one
// database build instead of each running the 1.8 s query.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const db = require('../config/database');

test('concurrent identical public searches run the list query once', async () => {
  const orig = { query: db.query };
  let listQueries = 0;
  db.query = async (sql) => {
    const text = typeof sql === 'string' ? sql : (sql && sql.text) || '';
    if (/public_page_ids|public_page_source/.test(text)) {
      listQueries += 1;
      await new Promise((r) => setTimeout(r, 150));
    }
    return { rows: [], rowCount: 0 };
  };
  try {
    const router = require('../routes/properties');
    const app = express();
    app.use('/api/properties', router);
    const url = '/api/properties?limit=5&search=stampede-guard-test';
    const results = await Promise.all([1, 2, 3, 4].map(() => request(app).get(url)));
    for (const r of results) assert.equal(r.status, 200);
    assert.equal(listQueries, 1, 'one build serves all four');
    const kinds = results.map((r) => r.headers['x-makaug-properties-cache'] || 'NONE').sort();
    assert.deepEqual(kinds, ['MISS', 'SHARED', 'SHARED', 'SHARED']);
    assert.equal(router.__publicPropertiesBuilds.size, 0, 'no build left registered');
  } finally {
    db.query = orig.query;
  }
});
