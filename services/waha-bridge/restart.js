'use strict';

/**
 * A WhatsApp session stuck on its way in gets restarted, once and then at
 * most hourly, without waiting for a person.
 *
 * 14 Dec 2026, 07:28 in Kampala: WhatsApp started refusing our login ("Got
 * 500/biz vname fetch error connect failure", every 90 seconds in the
 * makaug-waha log) and the session sat in STARTING. That time the fault was
 * WhatsApp's own, and a restart at 08:13 changed nothing. But a session can
 * also stay stuck on our side after WhatsApp is fine again, and at night
 * nobody is there to press Restart. So after 15 minutes in STARTING or FAILED
 * the session is restarted once; while it stays stuck, at most once an hour.
 * A restart keeps the link (no QR code).
 *
 * Never when WhatsApp wants the number linked again (SCAN_QR_CODE, passkey):
 * only a person with the makaug phone can do that. Never when someone has
 * stopped the session (STOPPED): that was on purpose. Never when WAHA itself
 * cannot be reached (ERROR...): there is nobody to ask.
 */

const STUCK_STATUSES = new Set(['STARTING', 'FAILED']);

function createSessionRestarter({ afterMs = 15 * 60 * 1000, everyMs = 60 * 60 * 1000 } = {}) {
  const state = {
    stuckSince: null,
    stuckStatus: null,
    lastRestartAt: null,
    restarts: 0,
    lastResult: null,
    lastError: null,
  };

  /** Called with every status read; true when a restart is due now. */
  function due(status, now = Date.now()) {
    const upper = String(status || '').trim().toUpperCase();
    if (!STUCK_STATUSES.has(upper)) {
      state.stuckSince = null;
      state.stuckStatus = null;
      return false;
    }
    if (state.stuckSince == null) state.stuckSince = now;
    state.stuckStatus = upper;
    if (now - state.stuckSince < afterMs) return false;
    if (state.lastRestartAt != null && now - state.lastRestartAt < everyMs) return false;
    return true;
  }

  /** A restart was asked for at `now`; whether WAHA took it. */
  function restarted(now = Date.now(), { ok = true, error = null } = {}) {
    state.lastRestartAt = now;
    state.restarts += 1;
    state.lastResult = ok ? 'ok' : 'failed';
    state.lastError = ok ? null : String(error || 'unknown').slice(0, 160);
  }

  /** For the heartbeat and /health. */
  function snapshot(now = Date.now()) {
    return {
      after_minutes: Math.round(afterMs / 60000),
      every_minutes: Math.round(everyMs / 60000),
      stuck_status: state.stuckStatus,
      stuck_since: state.stuckSince != null ? new Date(state.stuckSince).toISOString() : null,
      stuck_minutes: state.stuckSince != null ? Math.max(0, Math.round((now - state.stuckSince) / 60000)) : 0,
      restarts: state.restarts,
      last_restart_at: state.lastRestartAt != null ? new Date(state.lastRestartAt).toISOString() : null,
      last_result: state.lastResult,
      last_error: state.lastError,
    };
  }

  return { due, restarted, snapshot, state };
}

module.exports = { createSessionRestarter, STUCK_STATUSES };
