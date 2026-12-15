'use strict';

// One share card (or other native image job) at a time (15 Dec 2026).
//
// The web process ran out of memory at 09:26 London on 15 Dec, and on most
// busy days its memory climbed from ~450 MB to 1.3-1.8 GB and never came back
// until the next deploy, while the JavaScript heap stayed flat at ~250 MB.
// The climbs lined up with crawler bursts (mostly AhrefsBot) on /og/ share
// cards that Cloudflare had not cached: each card decodes a listing photo with
// sharp and draws the card with resvg, outside the JavaScript heap. Several at
// once spread those big native allocations over several malloc arenas, which
// the C allocator keeps after the work is done. In a local repro, 200 cards
// four at a time left the process ~450 MB bigger; one at a time, ~175 MB.
//
// So image work waits its turn, and a crawler that queues more than a handful
// is asked to come back later (503 + Retry-After) instead of piling up.

const MAX_RUNNING = 1;
const MAX_WAITING = 6;

let running = 0;
const waiting = [];

class ImageQueueFullError extends Error {
  constructor() {
    super('image work queue is full');
    this.code = 'IMAGE_QUEUE_FULL';
  }
}

function start(task) {
  running += 1;
  let work;
  try {
    work = Promise.resolve(task());
  } catch (error) {
    work = Promise.reject(error);
  }
  return work.finally(() => {
    running -= 1;
    const next = waiting.shift();
    if (next) start(next.task).then(next.resolve, next.reject);
  });
}

/** Runs task() when no other image work is running; rejects with code IMAGE_QUEUE_FULL when too many are waiting. */
function runImageWork(task) {
  if (running < MAX_RUNNING) return start(task);
  if (waiting.length >= MAX_WAITING) return Promise.reject(new ImageQueueFullError());
  return new Promise((resolve, reject) => {
    waiting.push({ task, resolve, reject });
  });
}

function isImageQueueFull(error) {
  return Boolean(error && error.code === 'IMAGE_QUEUE_FULL');
}

function imageWorkStats() {
  return { running, waiting: waiting.length, maxRunning: MAX_RUNNING, maxWaiting: MAX_WAITING };
}

module.exports = { runImageWork, isImageQueueFull, imageWorkStats, MAX_RUNNING, MAX_WAITING };
