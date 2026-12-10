'use strict';

// Contact tracking (Arthur, 9 Dec 2026). See services/contactEventService.js.
//   GET  /go/contact?c=whatsapp&l=<listing>&a=<agent>&s=<surface>&to=<digits>&text=<prefill>
//        records the tap, then 302s to wa.me (or tel:) at once. The prefilled
//        text is passed on to WhatsApp and never stored.
//   POST /go/contact   same fields, from navigator.sendBeacon (call and social taps); 204.
//   POST /go/impression  s=<surface> (no_results_rescue | sticky_bar): the surface was shown; 204.
//   GET  /api/admin/contact-stats?days=90   admin login, like /api/admin/emma/usage.
//        by_surface: taps, visitors, views and conversion for each surface.

const express = require('express');
const service = require('../services/contactEventService');

const BEACON_CHANNELS = new Set(['whatsapp', 'call', 'source_link']);

function createHourlyLimiter(limit, now) {
  const hits = new Map();
  return (key) => {
    const hour = Math.floor(now() / 3600000);
    const k = `${hour}:${key}`;
    const n = (hits.get(k) || 0) + 1;
    hits.set(k, n);
    if (hits.size > 5000) {
      for (const old of hits.keys()) if (!old.startsWith(`${hour}:`)) hits.delete(old);
    }
    return n <= limit;
  };
}

function createContactEventsRouter({
  db,
  record = service.recordContactEvent,
  recordView = service.recordImpression,
  stats = service.contactStats,
  requireAdmin = (req, res, next) => require('../middleware/auth').requireAdminApiKey(req, res, next),
  logger = require('../config/logger'),
  now = () => Date.now(),
  onRecorded = null,
  perIpPerHour = 240
} = {}) {
  const router = express.Router();
  const allow = createHourlyLimiter(perIpPerHour, now);

  const log = (req, input, via) => {
    // The lister type is worked out on the server, never taken from the page.
    const event = service.eventFromRequest(req, { ...input, via, listerType: null });
    if (!BEACON_CHANNELS.has(event.channel)) return Promise.resolve(null);
    if (!event.listingId && !event.agentId) {
      // A tap that contacts makaug itself (the no-results rescue) has no lister.
      if (!service.MAKAUG_SURFACES.includes(event.surface)) return Promise.resolve(null);
      event.listerType = 'makaug';
    }
    if (!allow(req.clientIp || req.ip || 'unknown')) return Promise.resolve(null);
    const pending = Promise.resolve(record(db, event, { logger })).catch(() => null);
    if (typeof onRecorded === 'function') onRecorded(pending);
    return pending;
  };

  router.get('/go/contact', (req, res) => {
    const query = req.query || {};
    const channel = service.normalizeChannel(query.c || query.channel);
    const target = service.contactTarget({ channel, to: query.to, text: query.text });
    res.set({ 'Cache-Control': 'no-store, private', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
    if (!target) return res.redirect(302, '/');
    res.redirect(302, target);
    // Recorded after the visitor is already on their way.
    log(req, query, 'redirect');
    return undefined;
  });

  router.post('/go/contact', (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    log(req, body, 'beacon');
    return res.status(204).end();
  });

  router.post('/go/impression', (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const event = service.eventFromRequest(req, { ...body, listerType: null });
    if (service.IMPRESSION_SURFACES.includes(event.surface) && event.deviceType !== 'bot'
        && allow(`view:${req.clientIp || req.ip || 'unknown'}`)) {
      const pending = Promise.resolve(recordView(db, event, { logger })).catch(() => null);
      if (typeof onRecorded === 'function') onRecorded(pending);
    }
    return res.status(204).end();
  });

  router.get('/api/admin/contact-stats', requireAdmin, async (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
    try {
      const data = await stats(db, { days: req.query.days });
      return res.json({ ok: true, ...data });
    } catch (error) {
      logger.warn('Contact stats failed', { message: error && error.message });
      return res.status(500).json({ ok: false, error: 'Could not read the contact stats.' });
    }
  });

  return router;
}

module.exports = { createContactEventsRouter };
