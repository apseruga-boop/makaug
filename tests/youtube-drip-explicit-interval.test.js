'use strict';

// An explicit YouTube drip interval setting can lower a saved 240-minute row to 120.
// Public repo: no phone numbers.

const test = require('node:test');
const assert = require('node:assert/strict');
const drip = require('../services/youtubeSourceDripService');

function fakeDb() {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql, params });
      return { rows: [] };
    },
  };
}

test('explicit YOUTUBE_DRIP_BASE_INTERVAL_MINUTES=120 lowers an existing 240 row unless it is backed off', async () => {
  const prevBase = process.env.YOUTUBE_DRIP_BASE_INTERVAL_MINUTES;
  const prevAlt = process.env.YOUTUBE_SOURCE_DRIP_BASE_INTERVAL_MINUTES;
  process.env.YOUTUBE_DRIP_BASE_INTERVAL_MINUTES = '120';
  delete process.env.YOUTUBE_SOURCE_DRIP_BASE_INTERVAL_MINUTES;
  try {
    const db = fakeDb();
    await drip.ensureYouTubeSourceDripState(db);
    assert.equal(db.calls.length, 1);
    const { sql, params } = db.calls[0];
    assert.equal(params[2], 120);
    assert.equal(params[9], true);
    assert.match(sql, /base_interval_minutes = CASE WHEN \$10::boolean THEN EXCLUDED\.base_interval_minutes/);
    assert.match(sql, /COALESCE\(source_drip_state\.consecutive_rate_limited_runs, 0\) = 0/);
    assert.match(sql, /THEN EXCLUDED\.base_interval_minutes/);
    assert.match(sql, /WHEN \$10::boolean THEN source_drip_state\.current_interval_minutes/);
  } finally {
    if (prevBase === undefined) delete process.env.YOUTUBE_DRIP_BASE_INTERVAL_MINUTES;
    else process.env.YOUTUBE_DRIP_BASE_INTERVAL_MINUTES = prevBase;
    if (prevAlt === undefined) delete process.env.YOUTUBE_SOURCE_DRIP_BASE_INTERVAL_MINUTES;
    else process.env.YOUTUBE_SOURCE_DRIP_BASE_INTERVAL_MINUTES = prevAlt;
  }
});

test('without an explicit interval setting, a saved interval is only raised to the floor', async () => {
  const prevBase = process.env.YOUTUBE_DRIP_BASE_INTERVAL_MINUTES;
  const prevAlt = process.env.YOUTUBE_SOURCE_DRIP_BASE_INTERVAL_MINUTES;
  delete process.env.YOUTUBE_DRIP_BASE_INTERVAL_MINUTES;
  delete process.env.YOUTUBE_SOURCE_DRIP_BASE_INTERVAL_MINUTES;
  try {
    const db = fakeDb();
    await drip.ensureYouTubeSourceDripState(db);
    const { sql, params } = db.calls[0];
    assert.equal(params[9], false);
    assert.match(sql, /GREATEST\(source_drip_state\.base_interval_minutes, EXCLUDED\.base_interval_minutes\)/);
    assert.match(sql, /GREATEST\(source_drip_state\.current_interval_minutes, EXCLUDED\.base_interval_minutes\)/);
  } finally {
    if (prevBase === undefined) delete process.env.YOUTUBE_DRIP_BASE_INTERVAL_MINUTES;
    else process.env.YOUTUBE_DRIP_BASE_INTERVAL_MINUTES = prevBase;
    if (prevAlt === undefined) delete process.env.YOUTUBE_SOURCE_DRIP_BASE_INTERVAL_MINUTES;
    else process.env.YOUTUBE_SOURCE_DRIP_BASE_INTERVAL_MINUTES = prevAlt;
  }
});
