'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runImageWork, isImageQueueFull, imageWorkStats, MAX_WAITING } = require('../utils/imageWorkQueue');

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

test('image work runs one job at a time, in order', async () => {
  let active = 0;
  let peak = 0;
  const order = [];
  const job = (id) => runImageWork(async () => {
    active += 1;
    peak = Math.max(peak, active);
    await tick();
    order.push(id);
    active -= 1;
    return id;
  });
  const results = await Promise.all([1, 2, 3, 4].map(job));
  assert.deepEqual(results, [1, 2, 3, 4]);
  assert.deepEqual(order, [1, 2, 3, 4]);
  assert.equal(peak, 1);
  assert.deepEqual({ running: imageWorkStats().running, waiting: imageWorkStats().waiting }, { running: 0, waiting: 0 });
});

test('a failed job does not stop the queue', async () => {
  const failed = runImageWork(async () => { await tick(); throw new Error('bad photo'); });
  const next = runImageWork(async () => 'drawn');
  await assert.rejects(failed, /bad photo/);
  assert.equal(await next, 'drawn');
  const thrown = runImageWork(() => { throw new Error('sync throw'); });
  await assert.rejects(thrown, /sync throw/);
  assert.equal(await runImageWork(() => 'still drawing'), 'still drawing');
});

test('a crawler burst beyond the queue is told the queue is full, and the queue recovers', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const first = runImageWork(() => gate);
  const queued = Array.from({ length: MAX_WAITING }, (_, index) => runImageWork(async () => index));
  const refused = await runImageWork(async () => 'never').catch((error) => error);
  assert.ok(isImageQueueFull(refused));
  assert.equal(refused.code, 'IMAGE_QUEUE_FULL');
  release('first');
  assert.equal(await first, 'first');
  assert.deepEqual(await Promise.all(queued), Array.from({ length: MAX_WAITING }, (_, index) => index));
  assert.equal(await runImageWork(async () => 'after'), 'after');
});

test('share cards go through the image queue', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const service = fs.readFileSync(path.join(__dirname, '..', 'services', 'shareCardService.js'), 'utf8');
  assert.match(service, /return runImageWork\(\(\) => renderShareCardNow\(input\)\)/);
  const route = fs.readFileSync(path.join(__dirname, '..', 'routes', 'ogShare.js'), 'utf8');
  assert.match(route, /runImageWork\(\(\) => sharp\(buffer\)\.stats\(\)\)/);
  assert.match(route, /status\(503\)/);
  assert.match(route, /'Retry-After', '30'/);
});
