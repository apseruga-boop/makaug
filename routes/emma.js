'use strict';

/**
 * Emma, makaug's AI property consultant: hidden test (PR 1, 7 Dec 2026).
 *
 *   GET  /emma-test?t=<test token>   the test page (404 unless the flag is on and the token is right)
 *   POST /api/emma/session           mints a short-lived Nuance session token (header x-emma-test-token)
 *   POST /api/emma/lead              saves the name and contact a visitor typed (header x-emma-test-token)
 *
 * Off unless EMMA_TEST_ENABLED=true. Every route answers the ordinary 404
 * when the flag is off or the test token is missing or wrong, so the page does
 * not show up to anyone who was not given the link. The Nuance API key
 * (NUANCE_API_KEY) stays on the server and is never put in a response or a log.
 */

const crypto = require('crypto');
const express = require('express');

const {
  EMMA_MAX_SESSION_SECONDS,
  EMMA_PERSONA_ID,
  EMMA_SYSTEM_PROMPT,
  buildListingNotes,
  loadEmmaListings
} = require('../services/emmaConsultantService');
const { renderEmmaTestPage } = require('../services/emmaTestPage');
const { renderPublicNotFoundPage } = require('../services/publicNotFoundPage');
const { rateLimitClientKey } = require('../utils/clientIp');

const NUANCE_API_DEFAULT = 'https://api.nuancelabs.ai';
const TEST_TOKEN_MIN_LENGTH = 24;
const SESSIONS_PER_IP_PER_HOUR = 5;
const BAD_TOKEN_TRIES_PER_IP_PER_HOUR = 30;
const LEADS_PER_IP_PER_HOUR = 10;
const HOUR_MS = 60 * 60 * 1000;
const NUANCE_TIMEOUT_MS = 12000;

function sha256(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest();
}

function safeEqual(a, b) {
  return crypto.timingSafeEqual(sha256(a), sha256(b));
}

// A small per-process hit counter: hits(key) within the last hour.
function createHourlyCounter(now) {
  const hits = new Map();
  const recent = (key) => {
    const cutoff = now() - HOUR_MS;
    const list = (hits.get(key) || []).filter((at) => at > cutoff);
    if (list.length) hits.set(key, list);
    else hits.delete(key);
    return list;
  };
  return {
    count: (key) => recent(key).length,
    add(key) {
      const list = recent(key);
      list.push(now());
      hits.set(key, list);
      if (hits.size > 5000) {
        for (const k of hits.keys()) { if (!recent(k).length) hits.delete(k); }
      }
    },
    oldest: (key) => recent(key)[0] || null
  };
}

function createEmmaRouter({
  db,
  env = process.env,
  fetchImpl = (...args) => fetch(...args),
  now = () => Date.now(),
  loadListings = (database) => loadEmmaListings(database),
  createLead = (...args) => require('../services/leadService').createLead(...args),
  logger = require('../config/logger')
} = {}) {
  const router = express.Router();
  const sessions = createHourlyCounter(now);
  const badTokens = createHourlyCounter(now);
  const leads = createHourlyCounter(now);

  const flagOn = () => String(env.EMMA_TEST_ENABLED || '').trim().toLowerCase() === 'true';
  const testToken = () => String(env.EMMA_TEST_TOKEN || '').trim();
  const nuanceKey = () => String(env.NUANCE_API_KEY || '').trim();
  const nuanceApi = () => String(env.NUANCE_API_URL || NUANCE_API_DEFAULT).replace(/\/+$/, '');
  const baseUrl = () => String(env.PUBLIC_BASE_URL || env.APP_BASE_URL || 'https://makaug.com').replace(/\/+$/, '');

  // The flag, a long-enough configured token, and the visitor's token all
  // have to line up. Repeated wrong tokens from one address are cut off.
  function guard(req, supplied) {
    const key = rateLimitClientKey(req);
    if (!flagOn() || testToken().length < TEST_TOKEN_MIN_LENGTH) return { ok: false, status: 404 };
    if (badTokens.count(key) >= BAD_TOKEN_TRIES_PER_IP_PER_HOUR) return { ok: false, status: 404 };
    const given = String(supplied || '');
    if (!given || !safeEqual(given, testToken())) {
      badTokens.add(key);
      return { ok: false, status: 404 };
    }
    return { ok: true, key };
  }

  function notFound(req, res) {
    res.set('X-Robots-Tag', 'noindex, nofollow');
    res.set('Cache-Control', 'no-store');
    if (req.path.startsWith('/api/')) return res.status(404).json({ ok: false, error: 'Not found' });
    return res.status(404).type('html').send(renderPublicNotFoundPage({
      path: req.path,
      query: req.query,
      headers: req.headers,
      brand: 'makaug.com'
    }));
  }

  function headerToken(req) {
    return req.get('x-emma-test-token') || '';
  }

  router.get('/emma-test', (req, res) => {
    const verdict = guard(req, req.query && req.query.t);
    if (!verdict.ok || !nuanceKey()) return notFound(req, res);
    res.set({
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'microphone=(self)'
    });
    return res.type('html').send(renderEmmaTestPage(req, { maxSessionSeconds: EMMA_MAX_SESSION_SECONDS }));
  });

  async function nuanceFetch(path, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), NUANCE_TIMEOUT_MS);
    try {
      return await fetchImpl(`${nuanceApi()}${path}`, {
        ...options,
        headers: { Authorization: `Bearer ${nuanceKey()}`, 'Content-Type': 'application/json', ...(options.headers || {}) },
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async function readJson(response) {
    try { return await response.json(); } catch (_error) { return {}; }
  }

  router.post('/api/emma/session', async (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
    const verdict = guard(req, headerToken(req));
    if (!verdict.ok || !nuanceKey()) return notFound(req, res);
    const { key } = verdict;

    if (sessions.count(key) >= SESSIONS_PER_IP_PER_HOUR) {
      const wait = Math.max(60, Math.ceil((sessions.oldest(key) + HOUR_MS - now()) / 1000));
      res.set('Retry-After', String(wait));
      return res.status(429).json({ ok: false, code: 'rate_limited', retry_after_seconds: wait, error: 'You have used all of your test calls for this hour. Please try again later.' });
    }

    try {
      // One call at a time on this plan, and 10 credits a day: ask before minting.
      const usageResponse = await nuanceFetch('/usage');
      if (usageResponse.ok) {
        const usage = await readJson(usageResponse);
        const limit = Number(usage?.limits?.concurrent_sessions);
        if (Number.isFinite(limit) && Number(usage.active_sessions) >= limit) {
          res.set('Retry-After', '60');
          return res.status(409).json({ ok: false, code: 'busy', retry_after_seconds: 60, error: 'Emma is busy, try again in a minute.' });
        }
        if (Number.isFinite(Number(usage.available_credits)) && Number(usage.available_credits) <= 0) {
          return res.status(429).json({ ok: false, code: 'credits_spent', error: 'Emma has finished for today. Please try again tomorrow.' });
        }
      }

      let notes = [];
      try {
        notes = buildListingNotes(await loadListings(db), { base: baseUrl() });
      } catch (error) {
        logger.warn('Emma could not load listings', { message: error.message });
        notes = buildListingNotes([], { base: baseUrl() });
      }

      const endUser = `emma-${crypto.createHash('sha256').update(`emma:${key}`).digest('hex').slice(0, 32)}`;
      const response = await nuanceFetch('/session-tokens', {
        method: 'POST',
        body: JSON.stringify({
          end_user_id: endUser,
          personality: { persona_id: EMMA_PERSONA_ID, system_prompt: EMMA_SYSTEM_PROMPT },
          interface_setup: {
            delegation: { type: 'none' },
            video: { input: { camera: false } }
          }
        })
      });
      const body = await readJson(response);
      if (!response.ok) {
        const code = String(body.code || body?.error?.code || '');
        logger.warn('Emma session token refused', { status: response.status, code });
        if (response.status === 429 && code === 'credits_spent') {
          return res.status(429).json({ ok: false, code: 'credits_spent', error: 'Emma has finished for today. Please try again tomorrow.' });
        }
        if (response.status === 429 || response.status === 409 || response.status === 503) {
          return res.status(409).json({ ok: false, code: 'busy', retry_after_seconds: 60, error: 'Emma is busy, try again in a minute.' });
        }
        return res.status(502).json({ ok: false, code: 'unavailable', error: "Emma can't start right now. Please try again later." });
      }
      sessions.add(key);
      return res.status(200).json({
        ok: true,
        token: body.token,
        expires_at: body.expires_at || null,
        max_session_seconds: EMMA_MAX_SESSION_SECONDS,
        notes
      });
    } catch (error) {
      logger.warn('Emma session failed', { message: error && error.name === 'AbortError' ? 'timeout' : (error && error.message) });
      return res.status(502).json({ ok: false, code: 'unavailable', error: "Emma can't start right now. Please try again later." });
    }
  });

  router.post('/api/emma/lead', async (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
    const verdict = guard(req, headerToken(req));
    if (!verdict.ok) return notFound(req, res);
    if (leads.count(verdict.key) >= LEADS_PER_IP_PER_HOUR) {
      return res.status(429).json({ ok: false, error: 'Too many messages. Please try again later.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const clean = (value, max) => String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
    const name = clean(body.name, 120);
    const email = clean(body.email, 160).toLowerCase();
    const phone = clean(body.phone, 30);
    const note = clean(body.note, 500);
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
    const phoneDigits = phone.replace(/\D/g, '');
    const phoneOk = phoneDigits.length >= 9 && phoneDigits.length <= 15;
    if (!name) return res.status(400).json({ ok: false, error: 'Please add your name.' });
    if (!emailOk && !phoneOk) return res.status(400).json({ ok: false, error: 'Please add an email or a phone number.' });

    try {
      leads.add(verdict.key);
      const lead = await createLead(db, {
        source: 'emma_ai',
        leadType: 'property_need',
        channel: 'web',
        explicitContact: true,
        message: note || 'Asked Emma (AI consultant) to send matching properties.',
        contact: {
          name,
          email: emailOk ? email : null,
          phone: phoneOk ? phone : null,
          preferredContactChannel: emailOk ? 'email' : 'phone',
          roleType: 'property_seeker'
        },
        activityType: 'emma_ai_contact_left',
        metadata: { route: '/emma-test', emma_test: true }
      });
      if (!lead) return res.status(500).json({ ok: false, error: "We couldn't save that. Please try again." });
      return res.status(201).json({ ok: true });
    } catch (error) {
      logger.warn('Emma lead failed', { message: error.message });
      return res.status(500).json({ ok: false, error: "We couldn't save that. Please try again." });
    }
  });

  return router;
}

module.exports = { createEmmaRouter };
