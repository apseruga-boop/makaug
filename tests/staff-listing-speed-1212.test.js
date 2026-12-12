'use strict';

// 12 Dec 2026: anyone signed in (King, staff browsing the site) got the wide
// moderation listing query, which built every matching row, reading each
// listing's large extra_fields a dozen times, before choosing the page. It
// took 3-4 s a page. The page of ids is now chosen from cheap columns first,
// and the wide row is read for those ids only, as the public query does.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const db = require('../config/database');

const ADMIN_KEY = 'staff-listing-speed-test-key';

async function captureStaffListQuery(url, rows = []) {
  const orig = { query: db.query, key: process.env.ADMIN_API_KEY };
  process.env.ADMIN_API_KEY = ADMIN_KEY;
  let captured = null;
  db.query = async (sql, values) => {
    const text = typeof sql === 'string' ? sql : (sql && sql.text) || '';
    if (/public_page_ids|public_page_source/.test(text)) {
      captured = { sql: text, values: values || [] };
      return { rows, rowCount: rows.length };
    }
    return { rows: [], rowCount: 0 };
  };
  try {
    const router = require('../routes/properties');
    const app = express();
    app.use('/api/properties', router);
    const response = await request(app).get(url).set('x-api-key', ADMIN_KEY);
    return { response, ...captured };
  } finally {
    db.query = orig.query;
    if (orig.key === undefined) delete process.env.ADMIN_API_KEY;
    else process.env.ADMIN_API_KEY = orig.key;
  }
}

function idsStep(sql) {
  const start = sql.indexOf('WITH public_page_source AS MATERIALIZED (');
  assert.ok(start >= 0, 'the staff query picks its page in a materialized step');
  const end = sql.indexOf('public_page AS (', start);
  assert.ok(end > start, 'the page step is followed by the numbering step');
  return sql.slice(start, end);
}

// What the page step reads for every matching row: its column list. Filters
// may look inside extra_fields (a radius search skips district-only pins);
// the columns must not.
function idsColumns(sql) {
  const ids = idsStep(sql);
  return ids.slice(ids.indexOf('SELECT'), ids.indexOf('FROM properties p'));
}

test('a signed-in listing page picks its ids before reading extra_fields', async () => {
  const { response, sql, values } = await captureStaffListQuery('/api/properties?status=approved&listing_type=rent&limit=12&page=2');
  assert.equal(response.status, 200);
  assert.ok(sql, 'the list query ran');
  assert.doesNotMatch(sql, /public_page_ids/, 'staff keep their own query, not the public card one');
  const ids = idsStep(sql);
  assert.match(ids, /SELECT\s+p\.id,\s+\S[^\n]* AS distance_km\s+FROM properties p\s+WHERE/);
  assert.doesNotMatch(ids, /extra_fields/, 'no listing details are read while choosing the page');
  assert.doesNotMatch(ids, /JOIN agents/, 'no agent join while choosing the page');
  assert.doesNotMatch(idsColumns(sql), /extra_fields|agent_name|admin_extra_fields/);
  assert.match(ids, /ORDER BY [\s\S]*p\.created_at DESC, p\.id DESC/);
  assert.match(ids, new RegExp(`LIMIT \\$${values.length - 1}\\s+OFFSET \\$${values.length}`));
  assert.deepEqual(values.slice(-2), [13, 12], 'one extra row to know whether there is a next page');

  const wide = sql.slice(sql.indexOf('public_page AS ('));
  assert.match(wide, /p\.extra_fields AS admin_extra_fields/);
  assert.match(wide, /FROM public_page\s+JOIN properties p ON p\.id = public_page\.id\s+LEFT JOIN agents a ON a\.id = p\.agent_id/);
  assert.match(wide, /public_page\.distance_km,/);
  assert.match(wide, /a\.company_name AS agent_company,\s+public_page\.__page_order,\s+img\.url AS primary_image_url,\s+staff_img\.url AS staff_primary_image_url/);
  assert.match(wide, /WHERE i\.property_id = public_page\.id/);
  assert.match(wide, /ORDER BY public_page\.__page_order\s*$/);
});

test('King moderation lists and radius searches use the same ids-first query', async () => {
  for (const url of [
    '/api/properties?status=pending&limit=50&page=1',
    '/api/properties?status=approved&lat=0.33&lng=32.58&radius_km=5&limit=12',
    '/api/properties?status=approved&sort=price_asc&listing_type=land&limit=12&page=3'
  ]) {
    const { response, sql } = await captureStaffListQuery(url);
    assert.equal(response.status, 200, url);
    assert.doesNotMatch(idsColumns(sql), /extra_fields/, url);
    assert.doesNotMatch(idsStep(sql), /JOIN agents/, url);
    assert.match(sql, /FROM public_page\s+JOIN properties p ON p\.id = public_page\.id/, url);
  }
  const radius = await captureStaffListQuery('/api/properties?status=approved&lat=0.33&lng=32.58&radius_km=5&limit=12');
  const ids = idsStep(radius.sql);
  assert.doesNotMatch(ids, /NULL::numeric AS distance_km/, 'a radius search measures distance while choosing the page');
  assert.match(ids, /ORDER BY [\s\S]* ASC NULLS LAST/);
});

test('the staff response keeps its shape and drops the page counter', async () => {
  const row = {
    id: '11111111-2222-4333-8444-555555555555',
    listing_type: 'rent',
    title: 'Two bedroom house for rent in Testa Hill',
    description: 'Self contained, tiled, parking.',
    district: 'Kampala',
    area: 'Ntinda',
    price: 1200000,
    price_currency: 'UGX',
    price_period: 'month',
    bedrooms: 2,
    status: 'approved',
    created_at: new Date('2026-12-10T08:00:00Z'),
    agent_id: null,
    lister_type: 'private',
    admin_extra_fields: { city: 'Kampala' },
    distance_km: null,
    featured: false,
    listed_by: 'private',
    registration_status: 'not_registered',
    __page_order: 1,
    primary_image_url: null,
    staff_primary_image_url: null
  };
  const { response } = await captureStaffListQuery('/api/properties?status=approved&limit=12&page=1', [row]);
  assert.equal(response.status, 200);
  assert.equal(response.body.ok, true);
  assert.equal(response.body.data.length, 1);
  const out = response.body.data[0];
  assert.equal(out.id, row.id);
  assert.equal(out.listing_type, 'rent');
  assert.equal(out.url, `/property/${row.id}`);
  assert.equal(Object.prototype.hasOwnProperty.call(out, '__page_order'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(out, 'admin_extra_fields'), false);
});
