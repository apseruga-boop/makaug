'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const inspector = require('inspector');
const stallProfiler = require('../utils/stallProfiler');

function post(session, method, params = {}) {
  return new Promise((resolve, reject) => session.post(method, params, (e, r) => (e ? reject(e) : resolve(r))));
}

function burnTheCpuForAWhile(ms) {
  const end = Date.now() + ms;
  let x = 0;
  while (Date.now() < end) x += Math.sqrt(x + 1);
  return x;
}

test('a CPU profile names the app function that blocked the loop', async () => {
  const session = new inspector.Session();
  session.connect();
  await post(session, 'Profiler.enable');
  await post(session, 'Profiler.setSamplingInterval', { interval: 1000 });
  await post(session, 'Profiler.start');
  burnTheCpuForAWhile(300);
  const { profile } = await post(session, 'Profiler.stop');
  session.disconnect();
  const summary = stallProfiler.summarizeProfile(profile);
  assert.ok(summary.busyPct > 0);
  assert.match(summary.topApp[0], /^burnTheCpuForAWhile tests\/stall-profiler-17dec\.test\.js:\d+ \d+%$/, summary.topApp.join(' | '));
});

test('profiling is off in tests and with STALL_PROFILER=off, and ignores short stalls', () => {
  assert.equal(stallProfiler.enabled({ NODE_ENV: 'test' }), false);
  assert.equal(stallProfiler.enabled({ STALL_PROFILER: 'off' }), false);
  assert.equal(stallProfiler.enabled({}), true);
  assert.equal(stallProfiler.onStall(2500, null, { env: {} }), false, 'a 2.5 s stall does not start a profile');
  assert.equal(stallProfiler.onStall(30_000, null, { env: { NODE_ENV: 'test' } }), false);
});

test('a summary of an empty profile is safe', () => {
  assert.deepEqual(stallProfiler.summarizeProfile({}), { busyPct: 0, topSelf: [], topApp: [] });
});
