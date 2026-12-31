'use strict';

/**
 * One phone's messages are handled in the order the phone sent them.
 *
 * 22 Nov 2026, 09:47 in Kampala. Twenty of an agent's adverts were forwarded
 * to Agent 007 in three seconds. Among them: a captioned photo of a 12-decimal
 * plot in Kira Nakwero, then a video captioned "One acre NAJEERA UGX1
 * billion", then that advert's two photos. All four reached makaug in that
 * order, inside one millisecond. But a message only joins its phone's line
 * once the checks in front of the line are done, and a caption has more of
 * those than a photo with no words (the short-stay and booking replies read
 * the words first). The two photos got into the line ahead of the video, were
 * handled while the Nakwero plot was the property being built, and went onto
 * it. The Najjera acre was created ten seconds later with no photos at all.
 *
 * So the line is ordered by when WhatsApp delivered each message (WAHA stamps
 * that time into its event id, to the millisecond), not by when each message
 * happened to be ready. One message still runs at a time; while it runs the
 * others wait, and the next to run is the earliest sent. A message that finds
 * the line empty waits a moment first when it carries media, or when the phone
 * is in the middle of a burst, so that a message sent just before it can catch
 * up. Ties, and messages with no send time, keep their order of arrival.
 */

const DEFAULT_SETTLE_MS = 1200;
const MAX_SETTLE_MS = 5000;
// Another message from the same phone this recently means a burst.
const BURST_WINDOW_MS = 5000;

/*
 * 14 Dec 2026, 08:09 UTC. Ronald sent two captioned videos to Agent 007 and
 * typed COMPLETE. The first video arrived at 08:09:12, COMPLETE at 08:09:22,
 * and the second video, sent before COMPLETE but slower to come through, at
 * 08:09:25: the batch had closed, so "20 acres at Sesse" was not saved. A word
 * that closes a batch now waits a few seconds when the phone has sent media
 * in the last two minutes, and the photos and videos that arrive while it
 * waits go first.
 */
const DEFAULT_CLOSE_HOLD_MS = 12000;
const MAX_CLOSE_HOLD_MS = 30000;
const CLOSE_HOLD_AFTER_MEDIA_MS = 2 * 60 * 1000;

/** How long COMPLETE waits for media still on its way. */
function closeHoldMs(env = process.env) {
  const raw = env.WHATSAPP_CLOSE_HOLD_MS;
  if (raw !== undefined && String(raw).trim() !== '') {
    const value = Number(raw);
    if (Number.isFinite(value) && value >= 0) return Math.min(MAX_CLOSE_HOLD_MS, Math.round(value));
  }
  if (env.NODE_TEST_CONTEXT || String(env.NODE_ENV || '').toLowerCase() === 'test') return 0;
  return DEFAULT_CLOSE_HOLD_MS;
}

/** How long a message that finds the line empty waits for one sent just before it. */
function settleMs(env = process.env) {
  const raw = env.WHATSAPP_SEND_ORDER_SETTLE_MS;
  if (raw !== undefined && String(raw).trim() !== '') {
    const value = Number(raw);
    if (Number.isFinite(value) && value >= 0) return Math.min(MAX_SETTLE_MS, Math.round(value));
  }
  // Tests drive the runtime one message at a time; waiting would only slow them.
  if (env.NODE_TEST_CONTEXT || String(env.NODE_ENV || '').toLowerCase() === 'test') return 0;
  return DEFAULT_SETTLE_MS;
}

let arrivals = 0;

/** A number for each message as it arrives, taken before anything is awaited. */
function nextArrivalSeq() {
  arrivals += 1;
  return arrivals;
}

const lines = new Map();
const lastArrival = new Map();
const lastMedia = new Map();

function sentBefore(a, b) {
  // A closing word goes after the photos, videos and descriptions that reach
  // the line while it is held: they were sent before it.
  if (b.closes && !a.closes && (a.media || a.describes)) return true;
  if (a.closes && !b.closes && (b.media || b.describes)) return false;
  if (a.senderMs > 0 && b.senderMs > 0 && a.senderMs !== b.senderMs) return a.senderMs < b.senderMs;
  return a.seq < b.seq;
}

function forgetQuietPhones(now) {
  if (lastArrival.size >= 2000) {
    for (const [key, at] of lastArrival) {
      if (now - at > BURST_WINDOW_MS && !lines.has(key)) lastArrival.delete(key);
    }
  }
  if (lastMedia.size >= 2000) {
    for (const [key, at] of lastMedia) {
      if (now - at > CLOSE_HOLD_AFTER_MEDIA_MS && !lines.has(key)) lastMedia.delete(key);
    }
  }
}

async function pump(key, line, { now, sleep, settle }) {
  if (line.running) return;
  line.running = true;
  try {
    let first = true;
    while (line.waiting.length) {
      if (first && settle > 0 && line.waiting.some((entry) => entry.settle)) {
        const from = Math.min(...line.waiting.map((entry) => entry.arrivedAt));
        const wait = from + settle - now();
        if (wait > 0) await sleep(wait);
      }
      first = false;
      let next = 0;
      for (let index = 1; index < line.waiting.length; index += 1) {
        if (sentBefore(line.waiting[index], line.waiting[next])) next = index;
      }
      const chosen = line.waiting[next];
      if (chosen.closes && chosen.holdUntil > now()) {
        // Held: whatever arrives meanwhile and was sent before it goes first.
        await sleep(chosen.holdUntil - now());
        continue;
      }
      const [entry] = line.waiting.splice(next, 1);
      try {
        entry.resolve(await entry.task());
      } catch (error) {
        entry.reject(error);
      }
    }
  } finally {
    line.running = false;
    if (!line.waiting.length && lines.get(key) === line) lines.delete(key);
  }
}

/**
 * Run `task` for this phone once every message it sent earlier has run.
 * `senderMs`: when WhatsApp delivered it (0 when not known). `media`: it
 * carries a photo, video or document. `seq`: its arrival number, from
 * nextArrivalSeq, when it was taken earlier on the way in. `describes`: its
 * words describe a property (see describedWaiting). `voice`: it is a voice
 * note (see voiceInSameRun). `closes`: it closes a
 * batch (COMPLETE); held for closeHoldMs when the phone sent media in the last
 * two minutes, so media still arriving goes first. Resolves or rejects with
 * what `task` resolves or rejects with.
 */
function runInSendOrder(key, { senderMs = 0, media = false, seq = 0, describes = false, closes = false, voice = false } = {}, task, options = {}) {
  const now = options.now || Date.now;
  const sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const settle = options.settleMs === undefined ? settleMs() : Math.max(0, Number(options.settleMs) || 0);
  const hold = options.closeHoldMs === undefined ? closeHoldMs() : Math.max(0, Number(options.closeHoldMs) || 0);
  const lineKey = String(key || 'unknown');
  const arrivedAt = now();
  const previous = lastArrival.get(lineKey) || 0;
  const burst = previous > 0 && arrivedAt - previous <= BURST_WINDOW_MS;
  lastArrival.set(lineKey, arrivedAt);
  const mediaBefore = lastMedia.get(lineKey) || 0;
  if (media) lastMedia.set(lineKey, arrivedAt);
  // COMPLETE waits only when the phone has been sending media.
  const held = Boolean(closes) && !media && hold > 0
    && mediaBefore > 0 && arrivedAt - mediaBefore <= CLOSE_HOLD_AFTER_MEDIA_MS;
  forgetQuietPhones(arrivedAt);
  let line = lines.get(lineKey);
  if (!line) {
    line = { waiting: [], running: false };
    lines.set(lineKey, line);
  }
  return new Promise((resolve, reject) => {
    line.waiting.push({
      senderMs: Number(senderMs) > 0 ? Number(senderMs) : 0,
      seq: Number(seq) > 0 ? Number(seq) : nextArrivalSeq(),
      arrivedAt,
      settle: Boolean(media) || burst,
      media: Boolean(media),
      describes: Boolean(describes),
      voice: Boolean(voice),
      closes: held,
      holdUntil: held ? arrivedAt + hold : 0,
      task,
      resolve,
      reject
    });
    pump(lineKey, line, { now, sleep, settle });
  });
}

/**
 * How many messages from this phone that describe a property are waiting in
 * line behind the one being handled now.
 *
 * 22 Nov 2026, looked at photo by photo: in a forwarded batch WhatsApp's
 * delivery order is not the order of the adverts. A Kira house's caption was
 * on its second photo, so its first photo came straight after the Kasangati
 * plot; three more of its photos came after two other adverts. A photo with no
 * description, handled while another description is still waiting, is part of
 * a batch of several adverts, and whose it is cannot be told from the order.
 */
function describedWaiting(key) {
  const line = lines.get(String(key || 'unknown'));
  if (!line) return 0;
  return line.waiting.filter((entry) => entry.describes).length;
}

// Messages sent this close together are one run: an advert and its photos.
const SAME_RUN_GAP_MS = 5000;

/**
 * Of the descriptions waiting in line, how many were sent in the same run as
 * the message sent at `senderMs`: each message no more than five seconds after
 * the one before it.
 *
 * 30 Dec 2026, 13:27 in Kampala. An agent sent the words of a house and its ten
 * photos inside three seconds, and his next advert 22 seconds later. The photos
 * are stored one by one, so by the third one the next advert was already in
 * line, and the other eight were set aside as photos "in the middle of several
 * properties". They were not: nothing else was sent with them. An advert that
 * is waiting counts only when it was sent in their run. A message with no send
 * time counts, as it did: its place is not known.
 */
function describedInSameRun(key, senderMs = 0, gapMs = SAME_RUN_GAP_MS) {
  const line = lines.get(String(key || 'unknown'));
  if (!line) return 0;
  const from = Number(senderMs) || 0;
  if (!(from > 0)) return describedWaiting(key);
  let described = line.waiting.filter((entry) => entry.describes && !(entry.senderMs > 0)).length;
  let last = from;
  const after = line.waiting
    .filter((entry) => entry.senderMs > 0)
    .sort((a, b) => a.senderMs - b.senderMs || a.seq - b.seq);
  for (const entry of after) {
    // Sent before it and still in line: part of what is around it.
    if (entry.senderMs <= from) {
      if (entry.describes && from - entry.senderMs <= gapMs) described += 1;
      continue;
    }
    if (entry.senderMs - last > gapMs) break;
    last = entry.senderMs;
    if (entry.describes) described += 1;
  }
  return described;
}

/**
 * How many photos, videos or documents from this phone are waiting in line
 * behind the one being handled now (23 Nov 2026). An agent's description
 * with nine photos right behind it was answered "now send the photos", and
 * the first photo with "1 photo saved — send more": the other eight were
 * already on their way.
 */
function mediaWaiting(key) {
  const line = lines.get(String(key || 'unknown'));
  if (!line) return 0;
  return line.waiting.filter((entry) => entry.media && !entry.voice).length;
}

/**
 * How many photos or videos waiting in line were sent in the same run as the
 * words sent at `senderMs`, after them: the words' own.
 *
 * 30 Dec 2026, 23:59 in Kampala. An agent typed a house's words, and its two
 * photos and video came two seconds later. Two clips he had sent more than an
 * hour before, with no words, were waiting; the words are not about them.
 */
function mediaInSameRun(key, senderMs = 0, gapMs = SAME_RUN_GAP_MS) {
  const line = lines.get(String(key || 'unknown'));
  const from = Number(senderMs) || 0;
  if (!line || !(from > 0)) return 0;
  let last = from;
  let count = 0;
  const after = line.waiting
    .filter((entry) => entry.senderMs >= from)
    .sort((a, b) => a.senderMs - b.senderMs || a.seq - b.seq);
  for (const entry of after) {
    if (entry.senderMs - last > gapMs || entry.describes) break;
    last = entry.senderMs;
    if (entry.media && !entry.voice) count += 1;
  }
  return count;
}

/**
 * Whether a voice note sent in the same run as the message sent at `senderMs`
 * is still in line: each message no more than five seconds after the one
 * before it.
 *
 * 30 Dec 2026, 21:59 in Kampala. A broker sent nine photos and a video of land
 * with a voice note about them, all in four seconds. The first photo reached us
 * just before the note, seventeen minutes after his last property, and went on
 * it: nothing had said yet that a voice note was coming.
 */
function voiceInSameRun(key, senderMs = 0, gapMs = SAME_RUN_GAP_MS) {
  const line = lines.get(String(key || 'unknown'));
  const from = Number(senderMs) || 0;
  if (!line || !(from > 0)) return false;
  let last = from;
  const after = line.waiting
    .filter((entry) => entry.senderMs >= from)
    .sort((a, b) => a.senderMs - b.senderMs || a.seq - b.seq);
  for (const entry of after) {
    if (entry.senderMs - last > gapMs) return false;
    if (entry.voice) return true;
    last = entry.senderMs;
  }
  return false;
}

function resetSendOrderForTests() {
  lines.clear();
  lastArrival.clear();
  lastMedia.clear();
}

module.exports = {
  DEFAULT_SETTLE_MS,
  BURST_WINDOW_MS,
  DEFAULT_CLOSE_HOLD_MS,
  settleMs,
  closeHoldMs,
  nextArrivalSeq,
  runInSendOrder,
  SAME_RUN_GAP_MS,
  describedWaiting,
  describedInSameRun,
  mediaInSameRun,
  voiceInSameRun,
  mediaWaiting,
  resetSendOrderForTests
};
