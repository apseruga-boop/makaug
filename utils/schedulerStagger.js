'use strict';

// Boot ticks used to land together (X, YouTube and the marketplace drip all
// at about five seconds). Each delay is unique and at least 20 seconds apart
// so a deploy does not start every scan in the same second.
const BOOT_DELAY_MS = Object.freeze({
  marketplace_cache: 20_000,
  marketplace_drip: 50_000,
  x_source_drip: 80_000,
  youtube_source_drip: 110_000,
  marketplace_lifecycle: 140_000,
  featured_rotation: 170_000,
  pay_link: 200_000,
  lead_desk: 230_000,
  billing: 260_000,
  greeting_names: 290_000,
  agent_booking: 320_000,
  source_monitor: 350_000,
  fx_rates: 380_000,
  people_reconcile: 410_000,
  // Is WhatsApp answering? Every 2 minutes from here (8 Dec 2026: down 5 h
  // 25 min overnight and nobody was told).
  whatsapp_watchdog: 440_000,
  // Copies the photos, videos and voice notes a restart missed (1 Jan 2027).
  whatsapp_chat_files: 470_000,
  // Deletes the links of WhatsApp searches nobody was sent for half a year.
  whatsapp_shuffle_decks: 500_000,
  video_stills: 600_000,
  // After the harvest ticks. Startup repairs and the WhatsApp sweepers used
  // to fire in the first minute, on top of a deploy's migrations and the
  // still-running previous instance.
  startup_data_repairs: 620_000,
  whatsapp_media_retry: 640_000,
  whatsapp_batch_summary: 680_000,
  // Deletes the details of agents who cancelled 30+ days ago; nothing urgent.
  former_agent_details: 720_000,
  // The morning "Names to fix" message from King on the callers' dashboards.
  name_digest: 760_000,
  // Signed up calls from before #878 that opened no profile (25 Nov 2026).
  signed_up_backfill: 790_000,
  // Agents asked once for their photo and ID (2 Jan 2027).
  agent_photo_id_ask: 820_000,
  // A morning word about jobs from Phillip still open (2 Jan 2027).
  staff_jobs_reminder: 850_000
});

// Two instances overlap for a few minutes on a Render deploy. A pid offset
// keeps this process's first ticks from landing on the same second as the
// other instance's.
function deployJitterMs() {
  return (process.pid % 5) * 3_000;
}

function staggeredBootDelay(name) {
  const base = BOOT_DELAY_MS[name];
  if (!Number.isFinite(base)) throw new Error(`Unknown scheduler boot delay: ${name}`);
  return base + deployJitterMs();
}

/**
 * Run fn after its boot delay, then every intervalMs from THAT moment (7 Dec
 * 2026). The 5- and 20-minute jobs used to start their setInterval at boot, so
 * pay_link, lead_desk and billing all fired in the same second once every 20
 * minutes (seen at 12:05:12 UTC on 6 Dec), whatever their boot delays said.
 * Starting each interval after its own delay keeps them apart for good.
 * Returns a handle with stop(); `started` is true once armed.
 */
function startStaggeredInterval(name, fn, intervalMs) {
  const handle = { started: true, interval: null, boot: null };
  handle.boot = setTimeout(() => {
    Promise.resolve().then(fn).catch(() => {});
    handle.interval = setInterval(() => { Promise.resolve().then(fn).catch(() => {}); }, intervalMs);
    handle.interval.unref?.();
  }, staggeredBootDelay(name));
  handle.boot.unref?.();
  handle.stop = () => { clearTimeout(handle.boot); if (handle.interval) clearInterval(handle.interval); };
  return handle;
}

module.exports = { BOOT_DELAY_MS, deployJitterMs, staggeredBootDelay, startStaggeredInterval };
