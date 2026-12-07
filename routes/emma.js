'use strict';

/**
 * Emma, makaug's AI property consultant: hidden test page.
 *
 *   GET  /emma-test?t=<test token>   the test page (404 unless the flag is on and the token is right)
 *   POST /api/emma/session           mints a short-lived session token (header x-emma-test-token)
 *   POST /api/emma/search            Emma's search_listings tool: the site's public search, top 6 as cards
 *   POST /api/emma/send              "Send me these": emails the cards and/or saves a WhatsApp number on a lead
 *
 * Off unless EMMA_TEST_ENABLED=true. Every route answers the ordinary 404 when
 * the flag is off or the test token is missing or wrong. The provider API key
 * (NUANCE_API_KEY) stays on the server and is never put in a response or a log.
 * No WhatsApp message is ever sent from here: a visitor must send Hi first.
 */

const crypto = require('crypto');
const express = require('express');

const emma = require('../services/emmaConsultantService');
const { renderEmmaTestPage } = require('../services/emmaTestPage');
const { renderPublicNotFoundPage } = require('../services/publicNotFoundPage');
const { rateLimitClientKey } = require('../utils/clientIp');

const NUANCE_API_DEFAULT = 'https://api.nuancelabs.ai';
const TEST_TOKEN_MIN_LENGTH = 24;
const SESSIONS_PER_IP_PER_HOUR = 8;
const BAD_TOKEN_TRIES_PER_IP_PER_HOUR = 30;
const SEARCHES_PER_IP_PER_HOUR = 120;
const SENDS_PER_IP_PER_HOUR = 6;
const HOUR_MS = 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUANCE_TIMEOUT_MS = 12000;

function sha256(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest();
}

function safeEqual(a, b) {
  return crypto.timingSafeEqual(sha256(a), sha256(b));
}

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
      if (hits.size > 5000) for (const k of hits.keys()) { if (!recent(k).length) hits.delete(k); }
    },
    oldest: (key) => recent(key)[0] || null
  };
}

const defaultSearch = (query) => require('./properties').searchPublicListings(query);

// References for the cards (the public card payload leaves them out).
async function defaultLoadRefs(db, ids) {
  if (!ids.length) return {};
  const result = await db.query('SELECT id::text AS id, inquiry_reference FROM properties WHERE id = ANY($1::uuid[])', [ids]);
  return Object.fromEntries((result.rows || []).map((r) => [String(r.id), r.inquiry_reference || null]));
}

// The listings to email, re-read from the database: only live, public ones.
async function defaultLoadListings(db, ids) {
  if (!ids.length) return [];
  const { publicVisibleInventoryWhere } = require('../services/publicInventoryMetricsService');
  const result = await db.query(
    `SELECT p.id::text AS id, p.title, p.area, p.district, p.listing_type, p.property_type, p.bedrooms, p.price,
            p.price_currency, p.price_period, p.price_on_application, p.inquiry_reference,
            p.extra_fields->>'transaction_type' AS transaction_type, p.extra_fields->>'price_review' AS price_review
       FROM properties p
      WHERE p.id = ANY($1::uuid[]) AND LOWER(COALESCE(p.status, '')) = 'approved' AND ${publicVisibleInventoryWhere('p')}`,
    [ids]
  );
  return (result.rows || []).map((r) => ({ ...r, extra_fields: r.price_review ? { price_review: r.price_review } : {} }));
}

function createEmmaRouter({
  db,
  env = process.env,
  fetchImpl = (...args) => fetch(...args),
  now = () => Date.now(),
  searchListings = defaultSearch,
  loadRefs = defaultLoadRefs,
  loadListings = defaultLoadListings,
  sendEmail = (args) => require('../services/emailService').sendSupportEmail(args),
  helloLink = () => require('../services/filmLinkService').helloLink({ env }),
  createLead = (...args) => require('../services/leadService').createLead(...args),
  logger = require('../config/logger')
} = {}) {
  const router = express.Router();
  const sessions = createHourlyCounter(now);
  const badTokens = createHourlyCounter(now);
  const searches = createHourlyCounter(now);
  const sends = createHourlyCounter(now);

  const flagOn = () => String(env.EMMA_TEST_ENABLED || '').trim().toLowerCase() === 'true';
  const testToken = () => String(env.EMMA_TEST_TOKEN || '').trim();
  const nuanceKey = () => String(env.NUANCE_API_KEY || '').trim();
  const nuanceApi = () => String(env.NUANCE_API_URL || NUANCE_API_DEFAULT).replace(/\/+$/, '');
  const baseUrl = () => String(env.PUBLIC_BASE_URL || env.APP_BASE_URL || 'https://makaug.com').replace(/\/+$/, '');

  function guard(req, supplied) {
    const key = rateLimitClientKey(req);
    if (!flagOn() || testToken().length < TEST_TOKEN_MIN_LENGTH || !nuanceKey()) return { ok: false };
    if (badTokens.count(key) >= BAD_TOKEN_TRIES_PER_IP_PER_HOUR) return { ok: false };
    const given = String(supplied || '');
    if (!given || !safeEqual(given, testToken())) {
      badTokens.add(key);
      return { ok: false };
    }
    return { ok: true, key };
  }

  function notFound(req, res) {
    res.set('X-Robots-Tag', 'noindex, nofollow');
    res.set('Cache-Control', 'no-store');
    if (req.path.startsWith('/api/')) return res.status(404).json({ ok: false, error: 'Not found' });
    return res.status(404).type('html').send(renderPublicNotFoundPage({ path: req.path, query: req.query, headers: req.headers, brand: 'makaug.com' }));
  }

  const headerToken = (req) => req.get('x-emma-test-token') || '';
  const noStore = (res) => res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });

  router.get('/emma-test', (req, res) => {
    const verdict = guard(req, req.query && req.query.t);
    if (!verdict.ok) return notFound(req, res);
    res.set({
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'microphone=(self), camera=(self)'
    });
    let whatsappHello = '';
    try { whatsappHello = helloLink(); } catch (_error) { whatsappHello = ''; }
    return res.type('html').send(renderEmmaTestPage(req, { maxSessionSeconds: emma.EMMA_MAX_SESSION_SECONDS, whatsappHello }));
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

  const BUSY = { ok: false, code: 'busy', retry_after_seconds: 60, error: 'Emma is busy, try again in a minute.' };
  const SPENT = { ok: false, code: 'credits_spent', error: 'Emma has finished for today. Please try again tomorrow.' };
  const UNAVAILABLE = { ok: false, code: 'unavailable', error: "Emma can't start right now. Please try again later." };

  router.post('/api/emma/session', async (req, res) => {
    noStore(res);
    const verdict = guard(req, headerToken(req));
    if (!verdict.ok) return notFound(req, res);
    const { key } = verdict;
    if (sessions.count(key) >= SESSIONS_PER_IP_PER_HOUR) {
      const wait = Math.max(60, Math.ceil((sessions.oldest(key) + HOUR_MS - now()) / 1000));
      res.set('Retry-After', String(wait));
      return res.status(429).json({ ok: false, code: 'rate_limited', retry_after_seconds: wait, error: 'You have used all of your test calls for this hour. Please try again later.' });
    }
    try {
      const usageResponse = await nuanceFetch('/usage');
      if (usageResponse.ok) {
        const usage = await readJson(usageResponse);
        const limit = Number(usage?.limits?.concurrent_sessions);
        if (Number.isFinite(limit) && Number(usage.active_sessions) >= limit) {
          res.set('Retry-After', '60');
          return res.status(409).json(BUSY);
        }
        if (Number.isFinite(Number(usage.available_credits)) && Number(usage.available_credits) <= 0) return res.status(429).json(SPENT);
      }
      const endUser = `emma-${crypto.createHash('sha256').update(`emma:${key}`).digest('hex').slice(0, 32)}`;
      const response = await nuanceFetch('/session-tokens', {
        method: 'POST',
        body: JSON.stringify({
          end_user_id: endUser,
          personality: { persona_id: emma.EMMA_PERSONA_ID, system_prompt: emma.EMMA_SYSTEM_PROMPT },
          interface_setup: {
            delegation: {
              type: 'responses',
              responses: {
                model: 'default',
                instructions: emma.EMMA_TOOL_INSTRUCTIONS,
                tools: [emma.SEARCH_LISTINGS_TOOL],
                parallel_tool_calls: false,
                // Fastest sensible: little thinking before a call or an answer.
                reasoning: { effort: 'minimal' }
              }
            }
            // The camera stays available, but the page only turns it on when the visitor asks.
          }
        })
      });
      const body = await readJson(response);
      if (!response.ok) {
        const code = String(body.code || body?.error?.code || '');
        logger.warn('Emma session token refused', { status: response.status, code });
        if (response.status === 429 && code === 'credits_spent') return res.status(429).json(SPENT);
        if ([409, 429, 503].includes(response.status)) return res.status(409).json(BUSY);
        return res.status(502).json(UNAVAILABLE);
      }
      if (Array.isArray(body.warnings) && body.warnings.length) logger.warn('Emma session token warnings', { warnings: body.warnings.slice(0, 5) });
      sessions.add(key);
      return res.status(200).json({ ok: true, token: body.token, expires_at: body.expires_at || null, max_session_seconds: emma.EMMA_MAX_SESSION_SECONDS });
    } catch (error) {
      logger.warn('Emma session failed', { message: error && error.name === 'AbortError' ? 'timeout' : (error && error.message) });
      return res.status(502).json(UNAVAILABLE);
    }
  });

  router.post('/api/emma/search', async (req, res) => {
    noStore(res);
    const verdict = guard(req, headerToken(req));
    if (!verdict.ok) return notFound(req, res);
    if (searches.count(verdict.key) >= SEARCHES_PER_IP_PER_HOUR) return res.status(429).json({ ok: false, error: 'Too many searches. Please try again later.' });
    searches.add(verdict.key);
    const started = now();
    const { query, keywords } = emma.searchQueryFromCriteria(req.body && req.body.criteria);
    try {
      const payload = await searchListings(query);
      const rows = Array.isArray(payload?.data) ? payload.data : [];
      const total = Number(payload?.pagination?.total ?? payload?.total ?? rows.length) || rows.length;
      let cards = emma.rankCards(rows.map((row) => emma.cardFromRow(row, { base: baseUrl() })), keywords);
      try {
        const refs = await loadRefs(db, cards.map((c) => c.id).filter((id) => UUID.test(id)));
        cards = cards.map((c) => ({ ...c, ref: refs[c.id] || c.ref }));
      } catch (error) {
        logger.warn('Emma refs failed', { message: error.message });
      }
      return res.json({ ok: true, query, total, cards, tool_result: emma.toolResultFromCards(cards, total), took_ms: now() - started });
    } catch (error) {
      logger.warn('Emma search failed', { message: error && error.message });
      return res.status(502).json({ ok: false, cards: [], tool_result: { error: { message: 'The search did not answer. Say so and offer to try again.' } } });
    }
  });

  router.post('/api/emma/send', async (req, res) => {
    noStore(res);
    const verdict = guard(req, headerToken(req));
    if (!verdict.ok) return notFound(req, res);
    if (sends.count(verdict.key) >= SENDS_PER_IP_PER_HOUR) return res.status(429).json({ ok: false, error: 'Too many requests. Please try again later.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const clean = (value, max) => String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
    const name = clean(body.name, 120);
    const email = clean(body.email, 160).toLowerCase();
    const phone = clean(body.phone, 30);
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
    const phoneDigits = phone.replace(/\D/g, '');
    const phoneOk = phoneDigits.length >= 9 && phoneDigits.length <= 15;
    const ids = (Array.isArray(body.listing_ids) ? body.listing_ids : []).map((id) => clean(id, 64)).filter((id) => UUID.test(id)).slice(0, emma.EMMA_RESULTS);
    if (!emailOk && !phoneOk) return res.status(400).json({ ok: false, error: 'Please add an email address or a WhatsApp number.' });
    if (!ids.length) return res.status(400).json({ ok: false, error: 'There are no properties on screen to send yet.' });
    sends.add(verdict.key);

    let listings = [];
    try {
      listings = await loadListings(db, ids);
    } catch (error) {
      logger.warn('Emma send: listings failed', { message: error.message });
    }
    if (!listings.length) return res.status(400).json({ ok: false, error: 'Those properties are no longer live.' });
    const cards = listings.map((row) => emma.cardFromRow(row, { base: baseUrl(), ref: row.inquiry_reference }));
    const refs = cards.map((c) => c.ref).filter(Boolean);

    let emailed = false;
    if (emailOk) {
      const lines = cards.map((c, i) => `${i + 1}. ${[c.bedrooms ? `${c.bedrooms} bedroom` : '', c.property_type || 'property'].filter(Boolean).join(' ')}${c.place ? ` in ${c.place}` : ''} (${c.kind}), ${c.price_text}${c.ref ? `, ref ${c.ref}` : ''}\n${c.url}`);
      const text = [
        `Hello${name ? ` ${name}` : ''},`,
        '',
        'Here are the properties you looked at with Emma, the makaug AI property consultant:',
        '',
        lines.join('\n\n'),
        '',
        'Reply to this email or open a listing to contact the agent.',
        '',
        'makaug.com'
      ].join('\n');
      try {
        const result = await sendEmail({ to: email, subject: 'Your properties from makaug', text });
        emailed = Boolean(result && result.sent);
        if (!emailed) logger.warn('Emma email not sent', { reason: result && result.reason });
      } catch (error) {
        logger.warn('Emma email failed', { message: error.message });
      }
    }

    try {
      await createLead(db, {
        source: 'emma_ai',
        leadType: 'property_need',
        channel: 'web',
        explicitContact: true,
        message: `Asked Emma (AI consultant) to send ${refs.length} properties: ${refs.join(', ')}`.slice(0, 500),
        contact: {
          name: name || 'Emma visitor',
          email: emailOk ? email : null,
          phone: phoneOk ? phone : null,
          preferredContactChannel: phoneOk ? 'whatsapp' : 'email',
          roleType: 'property_seeker'
        },
        activityType: 'emma_ai_send_me_these',
        metadata: { route: '/emma-test', emma_test: true, listing_refs: refs, listing_ids: cards.map((c) => c.id), emailed, whatsapp_requested: phoneOk }
      });
    } catch (error) {
      logger.warn('Emma lead failed', { message: error.message });
    }

    let whatsappHello = '';
    try { whatsappHello = phoneOk ? helloLink() : ''; } catch (_error) { whatsappHello = ''; }
    return res.status(201).json({ ok: true, emailed, email_requested: emailOk, whatsapp_saved: phoneOk, whatsapp_hello: whatsappHello || null, refs });
  });

  return router;
}

module.exports = { createEmmaRouter };
