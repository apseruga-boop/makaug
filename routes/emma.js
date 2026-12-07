'use strict';

/**
 * Emma, makaug's AI property consultant: hidden test page.
 *
 *   GET  /emma-test?t=<test token>   the test page (404 unless the flag is on and the token is right)
 *   POST /api/emma/session           mints a short-lived session token (header x-emma-test-token)
 *   POST /api/emma/search            Emma's search_listings tool: the site's public search, top 6 as cards
 *                                    (our agents' and owners' listings first, then found online)
 *   POST /api/emma/listing           Emma's open_listing tool: one card in detail, re-read from the live listing
 *   POST /api/emma/send              "Send me these": emails the cards and a saved-search link and/or saves a
 *                                    WhatsApp number on a lead
 *   POST /api/emma/log               the page's record of the call (transcript, tool calls, cards, opens),
 *                                    cleaned and saved in emma_conversations (services/emmaConversationLog.js)
 *   GET  /api/admin/emma/conversations  read-only export of that log, behind the admin login
 *
 * Off unless EMMA_TEST_ENABLED=true. Every route answers the ordinary 404 when
 * the flag is off or the test token is missing or wrong. The provider API key
 * (NUANCE_API_KEY) stays on the server and is never put in a response or a log.
 * No WhatsApp message is ever sent from here: a visitor must send Hi first.
 */

const crypto = require('crypto');
const express = require('express');

const emma = require('../services/emmaConsultantService');
const conversationLog = require('../services/emmaConversationLog');
const { renderEmmaTestPage } = require('../services/emmaTestPage');
const { renderPublicNotFoundPage } = require('../services/publicNotFoundPage');
const { rateLimitClientKey } = require('../utils/clientIp');

const NUANCE_API_DEFAULT = 'https://api.nuancelabs.ai';
const TEST_TOKEN_MIN_LENGTH = 24;
const SESSIONS_PER_IP_PER_HOUR = 8;
const BAD_TOKEN_TRIES_PER_IP_PER_HOUR = 30;
const SEARCHES_PER_IP_PER_HOUR = 120;
const SENDS_PER_IP_PER_HOUR = 6;
const DETAILS_PER_IP_PER_HOUR = 120;
const LOGS_PER_IP_PER_HOUR = 600;
const ORIGINS = ['agent', 'private', 'found_online'];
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
const defaultSearchStays = (db, query) => require('../services/shortTermService').searchShortTermListings(db, query);
async function defaultLoadDetail(db, card) {
  if (card.source === 'stay') return require('../services/shortTermService').getShortTermListing(db, card.id);
  return require('./properties').publicListingDetail(card.id);
}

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
  const { foundOnlinePropertySql } = require('../utils/foundOnlineSql');
  const result = await db.query(
    `SELECT p.id::text AS id, p.title, p.area, p.district, p.listing_type, p.property_type, p.bedrooms, p.price,
            p.price_currency, p.price_period, p.price_on_application, p.inquiry_reference,
            COALESCE(p.transaction_type, p.extra_fields->>'transaction_type') AS transaction_type, p.extra_fields->>'price_review' AS price_review,
            CASE WHEN ${foundOnlinePropertySql('p')} THEN 'found_online'
                 WHEN p.agent_id IS NOT NULL OR LOWER(COALESCE(p.lister_type, '')) = 'agent' THEN 'agent'
                 ELSE 'private' END AS listing_origin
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
  searchStays = defaultSearchStays,
  loadDetail = defaultLoadDetail,
  loadRefs = defaultLoadRefs,
  loadListings = defaultLoadListings,
  sendEmail = (args) => require('../services/emailService').sendSupportEmail(args),
  helloLink = () => require('../services/filmLinkService').helloLink({ env }),
  createLead = (...args) => require('../services/leadService').createLead(...args),
  convoLog = conversationLog,
  requireAdmin = (req, res, next) => require('../middleware/auth').requireAdminApiKey(req, res, next),
  logger = require('../config/logger')
} = {}) {
  const router = express.Router();
  const sessions = createHourlyCounter(now);
  const badTokens = createHourlyCounter(now);
  const searches = createHourlyCounter(now);
  const sends = createHourlyCounter(now);
  const details = createHourlyCounter(now);
  const logs = createHourlyCounter(now);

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
    let creditsUsedBefore = null;
    try {
      const usageResponse = await nuanceFetch('/usage');
      if (usageResponse.ok) {
        const usage = await readJson(usageResponse);
        creditsUsedBefore = Number.isFinite(Number(usage?.credits?.used)) ? Number(usage.credits.used) : null;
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
                tools: emma.EMMA_TOOLS,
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
      // Our own random key for the conversation log (no IP, no name is stored with it).
      const logKey = convoLog.newSessionKey();
      const lang = String((req.body && req.body.lang) || '').slice(0, 4);
      try {
        await convoLog.startConversation(db, { sessionKey: logKey, language: lang, creditsUsedBefore });
      } catch (error) {
        logger.warn('Emma conversation log start failed', { message: error && error.message });
      }
      return res.status(200).json({ ok: true, token: body.token, expires_at: body.expires_at || null, max_session_seconds: emma.EMMA_MAX_SESSION_SECONDS, log_key: logKey });
    } catch (error) {
      logger.warn('Emma session failed', { message: error && error.name === 'AbortError' ? 'timeout' : (error && error.message) });
      return res.status(502).json(UNAVAILABLE);
    }
  });

  // One search per origin, so our agents' and owners' listings are never pushed
  // out by the (much larger) found-online stock; then rent/sale is checked again.
  async function searchProperties(plan) {
    const pages = await Promise.all(ORIGINS.map(async (origin) => {
      try {
        return await searchListings({ ...plan.query, listing_origin: origin });
      } catch (error) {
        logger.warn('Emma search part failed', { origin, message: error && error.message });
        return null;
      }
    }));
    if (pages.every((page) => page == null)) throw new Error('search failed');
    let total = 0;
    const rows = [];
    pages.forEach((page, i) => {
      const data = Array.isArray(page?.data) ? page.data : [];
      total += Number(page?.pagination?.total ?? page?.total ?? data.length) || data.length;
      data.forEach((row) => rows.push({ ...row, listing_origin: row.listing_origin || ORIGINS[i] }));
    });
    return { rows, total };
  }

  router.post('/api/emma/search', async (req, res) => {
    noStore(res);
    const verdict = guard(req, headerToken(req));
    if (!verdict.ok) return notFound(req, res);
    if (searches.count(verdict.key) >= SEARCHES_PER_IP_PER_HOUR) return res.status(429).json({ ok: false, error: 'Too many searches. Please try again later.' });
    searches.add(verdict.key);
    const started = now();
    const plan = emma.searchPlanFromCriteria(req.body && req.body.criteria);
    try {
      let cards;
      let total;
      if (plan.mode === 'stays') {
        const found = await searchStays(db, plan.query);
        const stays = Array.isArray(found?.listings) ? found.listings : [];
        total = Number(found?.total) || stays.length;
        cards = stays.map((stay) => emma.cardFromStay(stay, { base: baseUrl() }));
      } else {
        const found = await searchProperties(plan);
        total = found.total;
        cards = found.rows.map((row) => emma.cardFromRow(row, { base: baseUrl() }));
      }
      const before = cards.length;
      cards = emma.prioritiseCards(cards.filter((card) => emma.matchesPlan(card, plan)), { keywords: plan.keywords });
      const dropped = before - cards.length;
      if (plan.mode === 'properties') {
        try {
          const refs = await loadRefs(db, cards.map((c) => c.id).filter((id) => UUID.test(id)));
          cards = cards.map((c) => ({ ...c, ref: refs[c.id] || c.ref }));
        } catch (error) {
          logger.warn('Emma refs failed', { message: error.message });
        }
      }
      return res.json({
        ok: true,
        query: plan.query,
        plan: { mode: plan.mode, category: plan.category, purpose: plan.purpose, listing_type: plan.listingType, transaction: plan.transaction, road: plan.road ? plan.road.name : null },
        total,
        cards,
        saved_search_url: emma.savedSearchUrl(req.body && req.body.criteria, cards.map((c) => c.id), { base: baseUrl() }),
        phone_url: emma.phoneSearchPath(req.body && req.body.criteria),
        tool_result: emma.toolResultFromCards(cards, total, { road: plan.road }),
        checked_out: dropped > 0 ? dropped : 0,
        took_ms: now() - started
      });
    } catch (error) {
      logger.warn('Emma search failed', { message: error && error.message });
      return res.status(502).json({ ok: false, cards: [], tool_result: { error: { message: 'The search did not answer. Say so and offer to try again.' } } });
    }
  });

  router.post('/api/emma/listing', async (req, res) => {
    noStore(res);
    const verdict = guard(req, headerToken(req));
    if (!verdict.ok) return notFound(req, res);
    if (details.count(verdict.key) >= DETAILS_PER_IP_PER_HOUR) return res.status(429).json({ ok: false, error: 'Too many requests. Please try again later.' });
    details.add(verdict.key);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const card = body.card && typeof body.card === 'object' ? body.card : {};
    const id = String(card.id || '').trim();
    const source = card.source === 'stay' ? 'stay' : 'property';
    const cardNumber = Math.max(1, Math.min(emma.EMMA_RESULTS, Math.round(Number(body.card_number)) || 1));
    if (!UUID.test(id)) return res.status(400).json({ ok: false, error: 'Unknown card.', tool_result: { error: { message: 'That card is not on the screen. Ask which card they mean.' } } });
    try {
      const listing = await loadDetail(db, { id, source });
      if (!listing) return res.status(404).json({ ok: false, error: 'That listing is no longer live.', tool_result: { error: { message: 'That listing is no longer live. Say so and offer another card.' } } });
      // The card is rebuilt from the live listing, never trusted from the browser.
      const fresh = source === 'stay'
        ? emma.cardFromStay(listing, { base: baseUrl() })
        : emma.cardFromRow({ ...listing, primary_image_url: listing.primary_image_url || listing.image }, { base: baseUrl() });
      const out = emma.detailFromListing(listing, fresh, { cardNumber, base: baseUrl() });
      return res.json({ ok: true, ...out, page_url: emma.listingPagePath(fresh) });
    } catch (error) {
      logger.warn('Emma listing failed', { message: error && error.message });
      return res.status(502).json({ ok: false, tool_result: { error: { message: 'The listing did not open. Say so and offer to try again.' } } });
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
    const criteria = body.criteria && typeof body.criteria === 'object' ? body.criteria : null;
    const logKey = conversationLog.SESSION_KEY.test(String(body.log_key || '')) ? String(body.log_key) : '';
    const stayIds = (Array.isArray(body.stay_ids) ? body.stay_ids : []).map((id) => clean(id, 64)).filter((id) => UUID.test(id)).slice(0, emma.EMMA_RESULTS);
    if (!emailOk && !phoneOk) return res.status(400).json({ ok: false, error: 'Please add an email address or a WhatsApp number.' });
    if (!ids.length && !stayIds.length && !criteria) return res.status(400).json({ ok: false, error: 'There are no properties on screen to send yet.' });
    sends.add(verdict.key);

    let listings = [];
    if (ids.length) {
      try {
        listings = await loadListings(db, ids);
      } catch (error) {
        logger.warn('Emma send: listings failed', { message: error.message });
      }
    }
    if (ids.length && !listings.length && !criteria && !stayIds.length) return res.status(400).json({ ok: false, error: 'Those properties are no longer live.' });
    const cards = listings.map((row) => emma.cardFromRow(row, { base: baseUrl(), ref: row.inquiry_reference }));
    const refs = cards.map((c) => c.ref).filter(Boolean);
    const shortlist = [...cards.map((c) => c.id), ...stayIds];
    const savedSearch = emma.savedSearchUrl(criteria || {}, shortlist, { base: baseUrl() });

    let emailed = false;
    if (emailOk) {
      const lines = cards.map((c, i) => `${i + 1}. ${[c.bedrooms ? `${c.bedrooms} bedroom` : '', c.property_type || 'property'].filter(Boolean).join(' ')}${c.place ? ` in ${c.place}` : ''} (${c.kind}), ${c.price_text}${c.ref ? `, ref ${c.ref}` : ''}${c.found_online ? ' [found online]' : ''}\n${c.url}`);
      const text = [
        `Hello${name ? ` ${name}` : ''},`,
        '',
        'Here are the properties you looked at with Emma, the makaug AI property consultant:',
        '',
        lines.length ? lines.join('\n\n') : 'We will look for more matches and send them to you.',
        '',
        ...(cards.some((c) => c.found_online) ? ['Listings marked [found online] were found on other sites, not posted with makaug. Please check the details, the price and the disclaimers yourself before you pay anything.', ''] : []),
        'Your saved search (your filters and this shortlist):',
        savedSearch,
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

    let lead = null;
    try {
      lead = await createLead(db, {
        source: 'emma_ai',
        leadType: 'property_need',
        channel: 'web',
        explicitContact: true,
        message: `Asked Emma (AI consultant) to send ${shortlist.length} properties${refs.length ? `: ${refs.join(', ')}` : ''}. Saved search: ${savedSearch}`.slice(0, 500),
        contact: {
          name: name || 'Emma visitor',
          email: emailOk ? email : null,
          phone: phoneOk ? phone : null,
          preferredContactChannel: phoneOk ? 'whatsapp' : 'email',
          roleType: 'property_seeker'
        },
        activityType: 'emma_ai_send_me_these',
        metadata: {
          route: '/emma-test',
          emma_test: true,
          listing_refs: refs,
          listing_ids: cards.map((c) => c.id),
          stay_ids: stayIds,
          saved_search_url: savedSearch,
          criteria: criteria ? emma.searchPlanFromCriteria(criteria).query : null,
          typed_in_chat: body.via === 'chat',
          emailed,
          whatsapp_requested: phoneOk
        }
      });
    } catch (error) {
      logger.warn('Emma lead failed', { message: error.message });
    }
    if (logKey) {
      try {
        await convoLog.linkLead(db, logKey, { leadId: lead && lead.id, channel: phoneOk && emailOk ? 'both' : phoneOk ? 'whatsapp' : 'email' });
      } catch (error) {
        logger.warn('Emma conversation log lead link failed', { message: error.message });
      }
    }

    let whatsappHello = '';
    try { whatsappHello = phoneOk ? helloLink() : ''; } catch (_error) { whatsappHello = ''; }
    return res.status(201).json({ ok: true, emailed, email_requested: emailOk, whatsapp_saved: phoneOk, whatsapp_hello: whatsappHello || null, refs, saved_search_url: savedSearch });
  });

  router.post('/api/emma/log', async (req, res) => {
    noStore(res);
    const verdict = guard(req, headerToken(req));
    if (!verdict.ok) return notFound(req, res);
    if (logs.count(verdict.key) >= LOGS_PER_IP_PER_HOUR) return res.status(429).json({ ok: false });
    logs.add(verdict.key);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const logKey = String(body.log_key || '');
    if (!conversationLog.SESSION_KEY.test(logKey)) return res.status(400).json({ ok: false, error: 'Unknown conversation.' });
    const record = conversationLog.cleanRecord(body);
    let creditsUsedAfter = null;
    if (record.ended) {
      try {
        const usageResponse = await nuanceFetch('/usage');
        if (usageResponse.ok) {
          const usage = await readJson(usageResponse);
          if (Number.isFinite(Number(usage?.credits?.used))) creditsUsedAfter = Number(usage.credits.used);
        }
      } catch (_error) { creditsUsedAfter = null; }
    }
    try {
      const saved = await convoLog.saveConversation(db, logKey, record, { creditsUsedAfter });
      return res.status(saved ? 200 : 404).json({ ok: saved });
    } catch (error) {
      logger.warn('Emma conversation log save failed', { message: error && error.message });
      return res.status(500).json({ ok: false });
    }
  });

  // Read-only export for the weekly prompt review (admin login, same as the King admin).
  //   ?days=7 (1-90)  &format=json|jsonl
  router.get('/api/admin/emma/conversations', requireAdmin, async (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
    try {
      const rows = await convoLog.listConversations(db, { days: req.query.days, limit: req.query.limit });
      if (String(req.query.format || '') === 'jsonl') {
        res.set('Content-Disposition', `attachment; filename="emma-conversations-${new Date(now()).toISOString().slice(0, 10)}.jsonl"`);
        return res.type('application/x-ndjson').send(rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : ''));
      }
      return res.json({ ok: true, count: rows.length, conversations: rows });
    } catch (error) {
      logger.warn('Emma conversation export failed', { message: error && error.message });
      return res.status(500).json({ ok: false, error: 'Could not read the conversation log.' });
    }
  });

  return router;
}

module.exports = { createEmmaRouter };
