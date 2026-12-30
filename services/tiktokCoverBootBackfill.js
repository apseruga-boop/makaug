'use strict';

// One-off backfill of real covers for live TikTok found-online listings
// (30 Dec 2026). Runs 60 seconds after boot without blocking startup.
//
// Adds one property_images row per eligible listing. The properties row is
// never written by this code. Existing placeholder images stay; only their
// is_primary flag changes, and the previous values are saved in the same
// transaction so the run can be undone.
//
// Off switch: TIKTOK_COVER_BOOT_BACKFILL=off. Rollback does not depend on it.

const crypto = require('crypto');
const defaultLogger = require('../config/logger');
const { realHostedPhotoExistsSql, isRealHostedPhoto } = require('../utils/realListingPhoto');
const covers = require('./tiktokCoverService');

const RUN_ID = 'tiktok-covers-3012';
const DELAY_MS = 60_000;
const DEFAULT_BUDGET_MS = 10 * 60_000;
const DEFAULT_ITEM_TIMEOUT_MS = 45_000;
const MAX_ATTEMPTS = 3;
const MAX_LISTINGS = 200;

function enabled(env = process.env) {
  const v = String(env.TIKTOK_COVER_BOOT_BACKFILL == null ? '' : env.TIKTOK_COVER_BOOT_BACKFILL).trim().toLowerCase();
  return !['off', 'false', '0', 'no', 'disabled'].includes(v);
}

function connect(db) {
  return typeof db.getClient === 'function' ? db.getClient() : db.pool.connect();
}

// One short transaction at a time from this process. No connection is held
// while downloading from TikTok.
function transactions(db) {
  let chain = Promise.resolve();
  return function tx(fn) {
    const run = chain.then(async () => {
      const client = await connect(db);
      let destroy = false;
      try {
        await client.query('BEGIN');
        await client.query("SET LOCAL lock_timeout = '3s'");
        await client.query("SET LOCAL statement_timeout = '10s'");
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch (_) {
          destroy = true;
        }
        throw error;
      } finally {
        if (destroy) client.release(true);
        else client.release();
      }
    });
    chain = run.catch(() => {});
    return run;
  };
}

async function ensureTables(db, tx) {
  const found = await db.query(
    "SELECT to_regclass('tiktok_cover_backfill_runs') AS runs, to_regclass('tiktok_cover_backfill_items') AS items"
  );
  if (found.rows[0] && found.rows[0].runs && found.rows[0].items) return;
  await tx(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(3012, 1148)");
    // No foreign keys: creating one would lock the live listings table.
    await client.query(
      'CREATE TABLE IF NOT EXISTS tiktok_cover_backfill_runs (' +
      ' run_id text PRIMARY KEY,' +
      ' status text NOT NULL,' +
      ' owner text,' +
      ' lease_until timestamptz,' +
      ' attempts integer NOT NULL DEFAULT 0,' +
      ' started_at timestamptz NOT NULL DEFAULT now(),' +
      ' finished_at timestamptz,' +
      " summary jsonb NOT NULL DEFAULT '{}'::jsonb)"
    );
    await client.query(
      'CREATE TABLE IF NOT EXISTS tiktok_cover_backfill_items (' +
      ' run_id text NOT NULL,' +
      ' property_id uuid NOT NULL,' +
      ' image_id uuid NOT NULL,' +
      ' cover_url text NOT NULL,' +
      ' previous_images jsonb NOT NULL,' +
      ' created_at timestamptz NOT NULL DEFAULT now(),' +
      ' rolled_back_at timestamptz,' +
      ' PRIMARY KEY (run_id, property_id))'
    );
  });
}

function candidatesSql() {
  return 'SELECT p.id::text AS id, p.inquiry_reference, p.extra_fields ' +
    'FROM properties p ' +
    "WHERE p.status = 'approved' " +
    'AND COALESCE(p.is_found_online, false) = true ' +
    "AND lower(COALESCE(p.extra_fields->>'source_platform', '')) = 'tiktok' " +
    'AND NOT ' + realHostedPhotoExistsSql('p') + ' ' +
    "AND COALESCE(p.extra_fields->>'tiktok_cover_status', '') <> 'rolled_back' " +
    'ORDER BY p.inquiry_reference, p.id';
}

function isPlaceholder(image) {
  const url = String(image.url || '').trim();
  if (/^data:/i.test(url)) return true;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return /(^|\.)(tiktokcdn(-[a-z]+)?\.com|byteimg\.com)$/.test(host) || /tiktokcdn/.test(host);
  } catch (_) {
    return false;
  }
}

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => {
      timer = setTimeout(() => {
        const e = new Error(label);
        e.code = 'TIMEOUT';
        reject(e);
      }, Math.max(1, ms));
    })
  ]).finally(() => clearTimeout(timer));
}

function clearCaches() {
  try {
    require('../routes/properties').clearPublicPropertiesCache('tiktok_cover_backfill');
  } catch (error) {
    defaultLogger.warn('TikTok cover backfill cache clear failed', { message: error.message });
  }
  try {
    require('./publicInventoryMetricsService').invalidatePublicInventoryMetricsCache('tiktok_cover_backfill');
  } catch (error) {
    defaultLogger.warn('TikTok cover backfill metrics cache clear failed', { message: error.message });
  }
}

function shortError(error) {
  return String((error && (error.code || error.message)) || error || 'error').slice(0, 120);
}

async function saveOne(tx, { runId, owner, listing, videoUrl, hostedUrl, canWrite }) {
  return tx(async (client) => {
    const run = await client.query('SELECT status, owner FROM tiktok_cover_backfill_runs WHERE run_id = $1 FOR UPDATE', [runId]);
    if (!run.rows[0] || run.rows[0].status !== 'running' || run.rows[0].owner !== owner) {
      const e = new Error('run_no_longer_owned');
      e.code = 'RUN_STOPPED';
      throw e;
    }
    const prop = await client.query(
      'SELECT id::text AS id, status, is_found_online, extra_fields FROM properties WHERE id = $1::uuid FOR UPDATE',
      [listing.id]
    );
    const p = prop.rows[0];
    if (!p || p.status !== 'approved' || !p.is_found_online) return { status: 'skipped', reason: 'listing_changed' };
    const extra = typeof p.extra_fields === 'string' ? JSON.parse(p.extra_fields) : (p.extra_fields || {});
    if (String(extra.source_platform || '').toLowerCase() !== 'tiktok'
        || covers.tiktokVideoUrlFromExtra(extra) !== videoUrl
        || extra.tiktok_cover_status === 'rolled_back') {
      return { status: 'skipped', reason: 'listing_changed' };
    }
    const images = await client.query(
      'SELECT id::text AS id, url, is_primary, sort_order, slot_key, room_label FROM property_images WHERE property_id = $1::uuid ORDER BY id FOR UPDATE',
      [listing.id]
    );
    const rows = images.rows || [];
    if (rows.some((row) => isRealHostedPhoto(row))) return { status: 'skipped', reason: 'already_has_photo' };
    // Only listings that have nothing but placeholders or old TikTok CDN links.
    if (rows.some((row) => !isPlaceholder(row))) return { status: 'skipped', reason: 'has_other_image' };
    const previous = await client.query(
      'SELECT 1 FROM tiktok_cover_backfill_items WHERE run_id = $1 AND property_id = $2::uuid',
      [runId, listing.id]
    );
    if (previous.rows.length) return { status: 'skipped', reason: 'already_processed' };
    if (!canWrite()) {
      const e = new Error('stopped');
      e.code = 'RUN_STOPPED';
      throw e;
    }

    const demoted = rows.filter((row) => row.is_primary);
    if (demoted.length) {
      await client.query(
        'UPDATE property_images SET is_primary = false WHERE property_id = $1::uuid AND id = ANY($2::uuid[])',
        [listing.id, demoted.map((row) => row.id)]
      );
    }
    const maxSort = rows.reduce((max, row) => Math.max(max, Number(row.sort_order) || 0), -1);
    const inserted = await client.query(
      'INSERT INTO property_images (property_id, url, is_primary, sort_order, slot_key, room_label) ' +
      'VALUES ($1::uuid, $2, true, $3, $4, $5) RETURNING id::text AS id',
      [listing.id, hostedUrl, maxSort + 1, covers.COVER_SLOT, covers.COVER_LABEL]
    );
    await client.query(
      'INSERT INTO tiktok_cover_backfill_items (run_id, property_id, image_id, cover_url, previous_images) ' +
      'VALUES ($1, $2::uuid, $3::uuid, $4, $5::jsonb)',
      [runId, listing.id, inserted.rows[0].id, hostedUrl, JSON.stringify(rows)]
    );
    await client.query(
      "UPDATE tiktok_cover_backfill_runs SET lease_until = now() + interval '2 minutes' WHERE run_id = $1 AND owner = $2",
      [runId, owner]
    );
    return { status: 'fixed' };
  });
}

async function runBackfill(db, options = {}) {
  const env = options.env || process.env;
  const logger = options.logger || defaultLogger;
  const runId = options.runId || RUN_ID;
  const budgetMs = options.budgetMs ?? DEFAULT_BUDGET_MS;
  const itemTimeoutMs = options.itemTimeoutMs ?? DEFAULT_ITEM_TIMEOUT_MS;
  const concurrency = Math.max(1, Math.min(3, Number(options.concurrency) || 2));
  const findSource = options.findSource || covers.findTikTokCoverSource;
  const saveCopy = options.saveCopy || covers.saveCoverCopy;
  const onChanged = options.onChanged || clearCaches;
  const summary = { run_id: runId, status: 'running', candidates: 0, fixed: 0, skipped: 0, failed: 0, unprocessed: 0 };

  if (!enabled(env)) return { ...summary, status: 'disabled' };

  const tx = transactions(db);
  const owner = crypto.randomUUID();
  const started = Date.now();
  const deadline = started + budgetMs;
  let claimed = false;
  let stopped = '';
  let heartbeat = null;

  try {
    await ensureTables(db, tx);
    const before = await db.query('SELECT status, attempts FROM tiktok_cover_backfill_runs WHERE run_id = $1', [runId]);
    const state = before.rows[0];
    if (state && ['completed', 'rolling_back', 'rolled_back'].includes(state.status)) {
      logger.info('TikTok cover backfill skipped run_id=' + runId + ' status=' + state.status);
      return { ...summary, status: 'skipped', reason: state.status };
    }
    if (state && state.attempts >= MAX_ATTEMPTS) {
      logger.warn('TikTok cover backfill skipped run_id=' + runId + ' status=' + state.status + ' reason=max_attempts');
      return { ...summary, status: 'skipped', reason: 'max_attempts' };
    }

    const storageReady = options.storageReady || (() => require('./cloudMediaStorageService').cloudMediaStorageConfigured());
    if (!storageReady()) {
      logger.warn('TikTok cover backfill summary run_id=' + runId + ' status=storage_not_configured fixed=0 skipped=0 failed=0');
      return { ...summary, status: 'storage_not_configured' };
    }

    const claim = await db.query(
      'INSERT INTO tiktok_cover_backfill_runs (run_id, status, owner, lease_until, attempts) ' +
      "VALUES ($1, 'running', $2, now() + interval '2 minutes', 1) " +
      'ON CONFLICT (run_id) DO UPDATE SET status = \'running\', owner = EXCLUDED.owner, ' +
      'lease_until = EXCLUDED.lease_until, attempts = tiktok_cover_backfill_runs.attempts + 1, finished_at = NULL ' +
      "WHERE (tiktok_cover_backfill_runs.status = 'interrupted' " +
      "OR (tiktok_cover_backfill_runs.status = 'running' AND tiktok_cover_backfill_runs.lease_until < now())) " +
      'AND tiktok_cover_backfill_runs.attempts < $3 ' +
      'RETURNING run_id',
      [runId, owner, MAX_ATTEMPTS]
    );
    if (!claim.rows.length) {
      const current = await db.query('SELECT status FROM tiktok_cover_backfill_runs WHERE run_id = $1', [runId]);
      const status = current.rows[0] ? current.rows[0].status : 'unknown';
      logger.info('TikTok cover backfill skipped run_id=' + runId + ' status=' + status + ' reason=not_claimed');
      return { ...summary, status: status === 'running' ? 'busy' : 'skipped', reason: status };
    }
    claimed = true;
    logger.info('TikTok cover backfill started run_id=' + runId);

    const canWrite = () => {
      if (stopped) return false;
      if (!enabled(env)) stopped = 'disabled';
      else if (Date.now() >= deadline) stopped = 'time_limit';
      return !stopped;
    };

    heartbeat = setInterval(() => {
      if (Date.now() >= deadline) return;
      db.query(
        "UPDATE tiktok_cover_backfill_runs SET lease_until = now() + interval '2 minutes' WHERE run_id = $1 AND owner = $2 AND status = 'running'",
        [runId, owner]
      ).catch(() => {});
    }, 30_000);
    heartbeat.unref?.();

    let rows = (await db.query(candidatesSql())).rows || [];
    if (options.refs && options.refs.length) {
      rows = rows.filter((r) => options.refs.some((ref) => String(r.inquiry_reference || '').toUpperCase().endsWith(ref)));
    }
    if (options.limit) rows = rows.slice(0, options.limit);
    const allCount = rows.length;
    if (rows.length > MAX_LISTINGS) {
      // Far more listings than expected: do nothing automatically.
      stopped = 'too_many_candidates';
    }
    summary.candidates = allCount;

    let index = 0;
    let dbErrors = 0;
    const failureCounts = {};

    async function worker() {
      while (index < rows.length && canWrite()) {
        const listing = rows[index++];
        let abandoned = false;
        try {
          const videoUrl = covers.tiktokVideoUrlFromExtra(listing.extra_fields);
          if (!videoUrl) {
            summary.skipped += 1;
            continue;
          }
          let hostedUrl = '';
          try {
            const remaining = Math.min(itemTimeoutMs, Math.max(1, deadline - Date.now()));
            hostedUrl = await withTimeout((async () => {
              const found = await findSource(videoUrl);
              if (!found || !found.coverUrl) {
                const e = new Error((found && (found.unavailable || (found.errors && found.errors[0]))) || 'no_cover_found');
                throw e;
              }
              if (abandoned || !canWrite()) throw new Error('stopped');
              return saveCopy(found.coverUrl, videoUrl);
            })(), remaining, 'cover_timeout');
          } catch (error) {
            abandoned = true;
            if (!canWrite()) {
              summary.unprocessed += 1;
              continue;
            }
            summary.failed += 1;
            const reason = String(error.message || 'error').slice(0, 80);
            failureCounts[reason] = (failureCounts[reason] || 0) + 1;
            continue;
          }
          if (!isRealHostedPhoto({ url: hostedUrl, slot_key: covers.COVER_SLOT })) {
            summary.failed += 1;
            failureCounts.invalid_stored_url = (failureCounts.invalid_stored_url || 0) + 1;
            continue;
          }
          const result = await saveOne(tx, { runId, owner, listing, videoUrl, hostedUrl, canWrite });
          dbErrors = 0;
          if (result.status === 'fixed') summary.fixed += 1;
          else summary.skipped += 1;
        } catch (error) {
          if (error.code === 'RUN_STOPPED') {
            if (!stopped) stopped = 'run_no_longer_owned';
            summary.unprocessed += 1;
            return;
          }
          summary.failed += 1;
          dbErrors += 1;
          failureCounts.database_error = (failureCounts.database_error || 0) + 1;
          logger.warn('TikTok cover backfill listing failed', { propertyId: listing.id, error: shortError(error) });
          if (dbErrors >= 3) stopped = stopped || 'database_errors';
        }
      }
    }

    const workers = Promise.all(Array.from({ length: concurrency }, () => worker()));
    try {
      await withTimeout(workers, budgetMs + 15_000, 'backfill_timeout');
    } catch (error) {
      if (error.code !== 'TIMEOUT') throw error;
      stopped = stopped || 'time_limit';
      // Prevent any transaction still waiting from writing after this point.
      throw error;
    }
    summary.unprocessed += rows.length - index;
    if (Object.keys(failureCounts).length) summary.failures = failureCounts;

    // Nothing saved and several failures looks like an outage, not 13 deleted videos.
    if (!stopped && summary.fixed === 0 && summary.failed >= 5) stopped = 'all_failed';
    summary.status = stopped ? 'interrupted' : 'completed';
    if (stopped) summary.reason = stopped;

    await finish(db, runId, owner, summary);
    claimed = false;
  } catch (error) {
    const reason = stopped || 'error';
    stopped = reason;
    summary.status = 'interrupted';
    summary.reason = reason;
    summary.error = shortError(error);
    // Freeze the deadline check for late workers by setting... stopped is already set.
    if (claimed) {
      try { await finish(db, runId, owner, summary); } catch (_) { /* lease expiry allows a later resume */ }
    }
  } finally {
    if (heartbeat) clearInterval(heartbeat);
  }

  if (summary.fixed > 0) {
    try { onChanged(); } catch (error) { logger.warn('TikTok cover backfill cache clear failed', { message: error.message }); }
  }
  summary.duration_ms = Date.now() - started;
  logger.info(
    'TikTok cover backfill summary run_id=' + runId +
    ' status=' + summary.status +
    ' fixed=' + summary.fixed +
    ' skipped=' + summary.skipped +
    ' failed=' + summary.failed +
    ' unprocessed=' + summary.unprocessed,
    summary
  );
  return summary;
}

async function finish(db, runId, owner, summary) {
  await db.query(
    'UPDATE tiktok_cover_backfill_runs SET status = $3, owner = NULL, lease_until = NULL, finished_at = now(), summary = $4::jsonb ' +
    "WHERE run_id = $1 AND owner = $2 AND status = 'running'",
    [runId, owner, summary.status, JSON.stringify(summary)]
  );
}

// Undoes only the covers added by this run. Once started, the same run-id can
// never add covers again, even from an older instance that is still stopping.
async function rollbackBackfill(db, options = {}) {
  const logger = options.logger || defaultLogger;
  const runId = options.runId || RUN_ID;
  const onChanged = options.onChanged || clearCaches;
  const deadline = Date.now() + (options.budgetMs ?? 5 * 60_000);
  const tx = transactions(db);
  const summary = { run_id: runId, status: 'rolled_back', restored: 0, skipped: 0, failed: 0 };

  try {
    await ensureTables(db, tx);
    const begin = await tx(async (client) => {
      await client.query(
        "INSERT INTO tiktok_cover_backfill_runs (run_id, status) VALUES ($1, 'rolling_back') ON CONFLICT (run_id) DO NOTHING",
        [runId]
      );
      const r = await client.query('SELECT status FROM tiktok_cover_backfill_runs WHERE run_id = $1 FOR UPDATE', [runId]);
      if (r.rows[0].status === 'rolled_back') return false;
      await client.query(
        "UPDATE tiktok_cover_backfill_runs SET status = 'rolling_back', owner = NULL, lease_until = NULL WHERE run_id = $1",
        [runId]
      );
      return true;
    });
    if (!begin) {
      logger.info('TikTok cover rollback skipped run_id=' + runId + ' status=rolled_back');
      return { ...summary, status: 'skipped' };
    }

    const items = await db.query(
      'SELECT property_id::text AS property_id FROM tiktok_cover_backfill_items WHERE run_id = $1 AND rolled_back_at IS NULL ORDER BY property_id',
      [runId]
    );
    for (const item of items.rows) {
      if (Date.now() >= deadline) {
        summary.failed += 1;
        continue;
      }
      try {
        const result = await tx(async (client) => {
          await client.query('SELECT status FROM tiktok_cover_backfill_runs WHERE run_id = $1 FOR UPDATE', [runId]);
          await client.query('SELECT id FROM properties WHERE id = $1::uuid FOR UPDATE', [item.property_id]);
          const stored = await client.query(
            'SELECT image_id::text AS image_id, cover_url, previous_images FROM tiktok_cover_backfill_items ' +
            'WHERE run_id = $1 AND property_id = $2::uuid AND rolled_back_at IS NULL FOR UPDATE',
            [runId, item.property_id]
          );
          if (!stored.rows.length) return 'skipped';
          const s = stored.rows[0];
          const previous = typeof s.previous_images === 'string' ? JSON.parse(s.previous_images) : s.previous_images;
          const deleted = await client.query(
            'DELETE FROM property_images WHERE id = $1::uuid AND property_id = $2::uuid AND url = $3 AND slot_key = $4 RETURNING id',
            [s.image_id, item.property_id, s.cover_url, covers.COVER_SLOT]
          );
          // A person may have added or chosen another primary picture since.
          // Keep their choice.
          const current = await client.query(
            'SELECT id FROM property_images WHERE property_id = $1::uuid AND is_primary = true LIMIT 1',
            [item.property_id]
          );
          if (!current.rows.length) {
            const restore = (previous || []).filter((img) => img.is_primary).map((img) => img.id);
            if (restore.length) {
              await client.query(
                'UPDATE property_images SET is_primary = true WHERE property_id = $1::uuid AND id = ANY($2::uuid[])',
                [item.property_id, restore]
              );
            }
          }
          await client.query(
            'UPDATE tiktok_cover_backfill_items SET rolled_back_at = now() WHERE run_id = $1 AND property_id = $2::uuid',
            [runId, item.property_id]
          );
          return deleted.rows.length ? 'restored' : 'skipped';
        });
        summary[result] += 1;
      } catch (error) {
        summary.failed += 1;
        logger.warn('TikTok cover rollback listing failed', { propertyId: item.property_id, error: shortError(error) });
      }
    }
    if (summary.failed) summary.status = 'rolling_back';
    await db.query(
      'UPDATE tiktok_cover_backfill_runs SET status = $2, finished_at = now(), ' +
      "summary = summary || jsonb_build_object('rollback', $3::jsonb) " +
      "WHERE run_id = $1 AND status = 'rolling_back'",
      [runId, summary.status, JSON.stringify(summary)]
    );
  } catch (error) {
    summary.status = 'error';
    summary.error = shortError(error);
  }
  if (summary.restored > 0) {
    try { onChanged(); } catch (error) { logger.warn('TikTok cover rollback cache clear failed', { message: error.message }); }
  }
  logger.info(
    'TikTok cover rollback summary run_id=' + runId +
    ' status=' + summary.status +
    ' restored=' + summary.restored +
    ' skipped=' + summary.skipped +
    ' failed=' + summary.failed
  );
  return summary;
}

let scheduled = null;

function scheduleBootBackfill(db, {
  logger = defaultLogger, env = process.env, countryCode = 'UG',
  delayMs = DELAY_MS, setTimer = setTimeout, run = runBackfill
} = {}) {
  if (env.NODE_ENV === 'test' || !env.DATABASE_URL || !enabled(env)) return null;
  if (String(countryCode || 'UG').toUpperCase() !== 'UG') return null;
  if (scheduled && run === runBackfill) return scheduled;

  let retries = 0;
  const start = (ms) => {
    const timer = setTimer(() => {
      Promise.resolve()
        .then(() => run(db, { logger, env }))
        .then((result) => {
          // Another instance may have died holding the lease. Check again a
          // few times so an interrupted run can resume.
          if (result && result.status === 'busy' && retries < 6 && enabled(env)) {
            retries += 1;
            scheduled = start(120_000);
          }
        })
        .catch((error) => logger.warn('TikTok cover backfill skipped', { message: error && error.message }));
    }, ms);
    timer?.unref?.();
    return timer;
  };
  const timer = start(delayMs);
  if (run === runBackfill) scheduled = timer;
  logger.info('TikTok cover backfill scheduled run_id=' + RUN_ID, { delay_ms: delayMs });
  return timer;
}

module.exports = {
  RUN_ID, enabled, candidatesSql, runBackfill, rollbackBackfill, scheduleBootBackfill
};
