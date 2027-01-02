'use strict';

const { agentGreetingName } = require('./agentNameService');

/**
 * Referring a lead to an agent.
 *
 * Some leads have nobody to go to automatically: a WhatsApp search makaug
 * could not answer, a "tell us what you need" request, a listing with no
 * contact. Staff pick a registered agent from a list and makaug sends that
 * agent a WhatsApp: who is looking, for what, where, at what budget, and how
 * to reach them. The agent reaches out; makaug steps out.
 *
 * Only approved, registered agents can be picked — never a scraped poster or a
 * source-sweep profile (see registeredAgentSql).
 */

const { registeredAgentSql, deliverWhatsapp } = require('./leadHandoffService');
const { addLeadActivity, recordLeadHandoff } = require('./leadService');
const { logNotification } = require('./notificationLogService');

function text(value, fallback = '') {
  const cleaned = String(value ?? '').trim();
  return cleaned || fallback;
}

const WANT_PHRASES = Object.freeze({
  rent: 'a place to rent',
  sale: 'a property to buy',
  buy: 'a property to buy',
  land: 'land to buy',
  commercial: 'commercial space',
  student: 'student accommodation',
  students: 'student accommodation',
  short_term: 'a short stay',
  off_plan: 'an off-plan property',
  any: 'a property'
});

// A budget for these is a month's rent (18 Nov 2026: a student's room at
// 150,000-250,000 a month reached an agent as "Budget: up to UGX 150,000",
// and he asked whether it was a mistake).
const MONTHLY_WANTS = new Set(['rent', 'student', 'students']);

function budgetWords(type = '', budget = 0) {
  const amount = money(budget);
  if (!amount) return '';
  return `${amount}${MONTHLY_WANTS.has(text(type, 'any').toLowerCase()) ? ' a month' : ''}`;
}

function wantPhrase(type = '') {
  const key = text(type, 'any').toLowerCase().replace(/\s+/g, '_');
  return WANT_PHRASES[key] || `a ${key.replace(/_/g, ' ')} property`;
}

function money(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1e9) return `UGX ${(n / 1e9).toFixed(n % 1e9 ? 1 : 0)}bn`;
  if (n >= 1e6) return `UGX ${(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}m`;
  return `UGX ${Math.round(n).toLocaleString('en-UG')}`;
}

function ago(value) {
  if (!value) return '';
  const days = Math.floor((Date.now() - new Date(value).getTime()) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

// What the person actually typed, without the bot's own bookkeeping around it.
// 1 Dec 2026: an agent's lead read 'What they said: "Nothing live inside the
// budget. They said: Hello, I'm looking for a two bedroom apartment in Ntinda
// for 800k"', with their line break in the middle of it. Every note the bot
// writes in front of their words is taken off, and theirs are put on one line.
function cleanSaid(value = '') {
  const said = text(value)
    .replace(/^No approved listings found (?:for|from) [^:.\n]*(?::|\.|$)\s*/i, '')
    .replace(/^(Auto-captured[^.]*\.?|WhatsApp property request had no exact match\.?)\s*/i, '')
    .replace(/^Nothing live inside the budget\.\s*/i, '')
    .replace(/^Wanted more than the [a-z0-9]+ we had live\.\s*/i, '')
    .replace(/^They (?:said|asked):\s*/i, '')
    .replace(/^Customer gave up on WhatsApp:\s*"([\s\S]*?)"\.\s*Looking for [\s\S]*$/i, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return said.length >= 3 ? said : '';
}

function displayPhone(value = '') {
  const digits = String(value).replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('256')) return `+256 ${digits.slice(3, 6)} ${digits.slice(6)}`;
  if (digits.length === 10 && digits.startsWith('0')) return `+256 ${digits.slice(1, 4)} ${digits.slice(4)}`;
  return digits ? `+${digits}` : '';
}

/**
 * The WhatsApp an agent receives for a referred lead.
 * need: { type, area, people: [{ name, phone, budget, said, askedAt }] }
 */
function buildAgentReferralMessage({ agent = {}, need = {} } = {}) {
  const people = (Array.isArray(need.people) ? need.people : []).filter((p) => p && p.phone).slice(0, 10);
  const firstName = agentGreetingName(agent, 'there');
  const where = text(need.area) && !/^anywhere$/i.test(need.area) ? ` in ${text(need.area)}` : '';
  const what = wantPhrase(need.type);
  const lines = [`Hi ${firstName}, this is makaug.com.`, ''];

  if (people.length <= 1) {
    const p = people[0] || {};
    lines.push(`We have a lead for you: someone is looking for ${what}${where}.`);
    lines.push('');
    if (p.name) lines.push(`Name: ${p.name}`);
    if (p.phone) lines.push(`WhatsApp: ${displayPhone(p.phone)}`);
    if (budgetWords(need.type, p.budget)) lines.push(`Budget: up to ${budgetWords(need.type, p.budget)}`);
    if (cleanSaid(p.said)) lines.push(`What they said: "${cleanSaid(p.said).slice(0, 220)}"`);
    if (p.askedAt) lines.push(`Asked: ${ago(p.askedAt)}`);
  } else {
    lines.push(`We have ${people.length} leads for you: people looking for ${what}${where}.`);
    lines.push('');
    people.forEach((p, index) => {
      const bits = [p.name, displayPhone(p.phone), budgetWords(need.type, p.budget) ? `budget up to ${budgetWords(need.type, p.budget)}` : '', p.askedAt ? `asked ${ago(p.askedAt)}` : '']
        .filter(Boolean);
      lines.push(`${index + 1}. ${bits.join(' · ')}`);
      const said = cleanSaid(p.said);
      if (said) lines.push(`   "${said.slice(0, 160)}"`);
    });
  }

  lines.push('');
  lines.push(people.length > 1
    ? 'If you have something that fits, please reach out to them directly on WhatsApp.'
    : 'If you have something that fits, please reach out to them directly on WhatsApp.');
  lines.push('And if you have it, list it on makaug.com so others can find it too.');
  lines.push('');
  lines.push('Thank you,');
  lines.push('makaug.com');
  return lines.join('\n');
}

function siteUrl() {
  return text(process.env.PUBLIC_SITE_URL || process.env.PUBLIC_BASE_URL || process.env.APP_BASE_URL, 'https://makaug.com').replace(/\/+$/, '');
}

const BROWSE_PATHS = Object.freeze({
  rent: '/to-rent', sale: '/for-sale', buy: '/for-sale', land: '/land', commercial: '/commercial',
  student: '/student-accommodation', students: '/student-accommodation', short_term: '/short-term', any: '/for-sale'
});

/** The live listings page for what they asked, filtered to their area and budget. */
function browseUrl(need = {}, person = {}) {
  const path = BROWSE_PATHS[text(need.type, 'any').toLowerCase()] || '/for-sale';
  const params = new URLSearchParams();
  if (text(need.area) && !/^anywhere$/i.test(need.area)) params.set('area', text(need.area));
  if (Number(person.budget) > 0) params.set('max_price', String(Math.round(Number(person.budget))));
  const qs = params.toString();
  return `${siteUrl()}${path}${qs ? `?${qs}` : ''}`;
}

function agentProfileUrl(agent = {}) {
  return agent.id ? `${siteUrl()}/agents/${encodeURIComponent(agent.id)}` : `${siteUrl()}/brokers`;
}

/**
 * How many live listings the page behind browseUrl shows, or null when that
 * cannot be told. The search is the site's own, so the number is the page's.
 */
async function liveMatchCount(need = {}, person = {}, { search = null } = {}) {
  const kinds = { rent: 'rent', sale: 'sale', buy: 'sale', land: 'land', commercial: 'commercial', student: 'student', students: 'student', short_term: 'short_term', any: 'sale' };
  const query = { listing_type: kinds[text(need.type, 'any').toLowerCase()] || 'sale', limit: '1' };
  if (text(need.area) && !/^anywhere$/i.test(need.area)) query.area = text(need.area);
  if (Number(person.budget) > 0) query.max_price = String(Math.round(Number(person.budget)));
  try {
    const page = await (search || require('../routes/properties').searchPublicListings)(query);
    const total = Number(page?.pagination?.total ?? page?.total);
    return Number.isFinite(total) ? total : null;
  } catch (_error) {
    return null;
  }
}

/** Each person with how many live listings their link opens on. */
async function withLiveMatches(need = {}, options = {}) {
  const people = Array.isArray(need.people) ? need.people : [];
  const counted = [];
  for (const [index, person] of people.entries()) {
    counted.push(index < 10 ? { ...person, liveMatches: await liveMatchCount(need, person, options) } : person);
  }
  return { ...need, people: counted };
}

/**
 * The WhatsApp the person who asked receives when their request goes to an
 * agent: who has it, that they cover the area, the agent's profile, and the
 * live listings for what they want in the meantime. 31 Dec 2026: a renter with
 * 150,000 a month was told "everything live on makaug that matches your search
 * is here", and the page was empty. The link goes only when it opens on
 * something (`person.liveMatches`).
 */
function buildClientReferralMessage({ agent = {}, need = {}, person = {} } = {}) {
  const first = text(person.name).split(/\s+/)[0];
  const area = text(need.area) && !/^anywhere$/i.test(need.area) ? text(need.area) : '';
  const agentName = text(agent.full_name || agent.name, 'one of our approved agents');
  const company = text(agent.company_name);
  return [
    first ? `Hi ${first}, this is makaug.com.` : 'Hi, this is makaug.com.',
    '',
    `You asked us about ${wantPhrase(need.type)}${area ? ` in ${area}` : ''}. We have passed your request to ${agentName}${company && company !== agentName ? ` (${company})` : ''}, one of makaug's approved agents${area && agent.covers_area ? `, who covers ${area}` : ''}.`,
    '',
    `They will contact you on WhatsApp with properties that fit. You can see their profile here:`,
    agentProfileUrl(agent),
    '',
    ...(person.liveMatches === 0 || person.liveMatches === null ? [] : [
      'While you wait, everything live on makaug that matches your search is here:',
      browseUrl(need, person),
      ''
    ]),
    'makaug.com connects you with the agent; any viewing, payment or agreement is between you and them. Never pay before you have seen the property and its documents.'
  ].join('\n');
}

/**
 * Send the "your request has gone to <agent>" message to each person.
 * overrideText may contain {name}, filled per person. previewTo sends one
 * sample instead. Returns per-person results.
 */
async function notifyClientsOfReferral(db, { agent, need: asked = {}, overrideText = '', previewTo = '', actor = 'admin' } = {}) {
  const need = text(overrideText) ? asked : await withLiveMatches(asked);
  const people = (Array.isArray(need.people) ? need.people : []).filter((p) => p && p.phone).slice(0, 10);
  const results = [];
  const targets = previewTo ? people.slice(0, 1) : people;
  for (const person of targets) {
    const first = text(person.name).split(/\s+/)[0];
    const body = text(overrideText)
      ? text(overrideText).replace(/\{name\}/g, first || 'there').slice(0, 3000)
      : buildClientReferralMessage({ agent, need, person });
    const to = previewTo || person.phone;
    const delivery = await deliverWhatsapp({ to, body, kind: previewTo ? 'client_referral_preview' : 'client_referral', leadId: null, nonce: Date.now() });
    await logNotification(db, {
      recipientPhone: to,
      channel: 'whatsapp',
      type: previewTo ? 'client_referral_preview' : 'client_told_agent_assigned',
      status: delivery.status,
      failureReason: ['failed', 'skipped'].includes(delivery.status) ? delivery.reason || null : null,
      payloadSummary: { agent_id: agent.id, agent_name: agent.full_name, actor }
    });
    results.push({ phone: person.phone, status: delivery.status, text: body });
  }
  return results;
}

/**
 * Registered, approved agents with a WhatsApp/phone, best match for the area
 * first (districts covered, then where their live listings are).
 */
const WANT_LABELS = Object.freeze({
  rent: 'Rent',
  sale: 'Sale',
  buy: 'Sale',
  land: 'Land',
  commercial: 'Commercial',
  student: 'Student'
});

function buildAgentMatchSummary(row = {}, { area = '', want = '' } = {}) {
  const parts = [];
  const cleanWant = text(want).toLowerCase();
  const types = Array.isArray(row.primary_types) ? row.primary_types.filter(Boolean) : [];
  if (cleanWant && cleanWant !== 'any') {
    if (Number(row.live_for_want || 0) > 0) {
      parts.push(WANT_LABELS[cleanWant] || cleanWant);
    } else if (types.length) {
      parts.push(`${types.slice(0, 2).map((t) => WANT_LABELS[t] || t).join('/')} only`);
    }
  } else if (types.length) {
    parts.push(types.slice(0, 2).map((t) => WANT_LABELS[t] || t).join('/'));
  }
  if (area && (row.covers_area || Number(row.live_in_area || 0) > 0)) {
    parts.push(area);
  }
  if (Number(row.live_listings || 0) > 0) {
    parts.push(`${Number(row.live_listings)} live`);
  }
  if (row.in_7d_window) {
    parts.push('active 7d');
  } else {
    parts.push('quiet >7d');
  }
  return parts.join(' · ');
}

async function listReferralAgents(db, { area = '', want = '', budget = null, search = '', limit = 200 } = {}) {
  const needle = text(area).toLowerCase();
  const rawWant = text(want).toLowerCase();
  const cleanWant = rawWant === 'buy' ? 'sale' : (['rent', 'sale', 'land', 'commercial', 'student'].includes(rawWant) ? rawWant : '');
  const budgetNum = Number(budget);
  const cleanBudget = Number.isFinite(budgetNum) && budgetNum > 0 ? Math.round(budgetNum) : null;
  const query = text(search).toLowerCase();
  const windowDays = (() => {
    try { return require('./whatsappWebBridgeService').wroteWithinDays(); } catch (_e) { return 7; }
  })();
  const result = await db.query(
    `SELECT
       a.id, a.full_name, a.company_name, a.makaug_agent_number,
       COALESCE(NULLIF(a.whatsapp, ''), a.phone) AS whatsapp,
       a.districts_covered,
       (a.user_id IS NOT NULL) AS has_login,
       COALESCE(a.verified_badge, FALSE) AS verified_badge,
       COALESCE(live.n, 0)::int AS live_listings,
       COALESCE(live.in_area, 0)::int AS live_in_area,
       COALESCE(live.for_want, 0)::int AS live_for_want,
       COALESCE(live.for_want_in_area, 0)::int AS live_for_want_in_area,
       COALESCE(live.in_budget, 0)::int AS live_in_budget,
       COALESCE(live.primary_types, '{}'::text[]) AS primary_types,
       (li.last_inbound_at IS NOT NULL AND li.last_inbound_at >= NOW() - INTERVAL '${windowDays} days') AS in_7d_window,
       li.last_inbound_at,
       COALESCE(ref.answered, 0)::int AS referrals_answered,
       COALESCE(ref.total, 0)::int AS referrals_total,
       (
         $1 <> '' AND EXISTS (
           SELECT 1 FROM UNNEST(COALESCE(a.districts_covered, '{}'::text[])) d
            WHERE LOWER(d) = $1 OR $1 LIKE '%' || LOWER(d) || '%' OR LOWER(d) LIKE '%' || $1 || '%'
         )
       ) AS covers_area
     FROM agents a
     LEFT JOIN LATERAL (
       SELECT COUNT(*) AS n,
              COUNT(*) FILTER (WHERE $1 <> '' AND (LOWER(COALESCE(p.area, '')) = $1 OR LOWER(COALESCE(p.district, '')) = $1 OR LOWER(COALESCE(p.area, '')) LIKE '%' || $1 || '%')) AS in_area,
              COUNT(*) FILTER (WHERE $3 <> '' AND (LOWER(COALESCE(p.listing_type, '')) = $3 OR ($3 = 'student' AND LOWER(COALESCE(p.listing_type, '')) IN ('student', 'students')))) AS for_want,
              COUNT(*) FILTER (WHERE $1 <> '' AND $3 <> ''
                AND (LOWER(COALESCE(p.area, '')) = $1 OR LOWER(COALESCE(p.district, '')) = $1 OR LOWER(COALESCE(p.area, '')) LIKE '%' || $1 || '%')
                AND (LOWER(COALESCE(p.listing_type, '')) = $3 OR ($3 = 'student' AND LOWER(COALESCE(p.listing_type, '')) IN ('student', 'students')))) AS for_want_in_area,
              COUNT(*) FILTER (WHERE $4::bigint IS NOT NULL AND p.price > 0
                AND COALESCE(NULLIF(p.price_currency, ''), 'UGX') = 'UGX'
                AND ($3 = '' OR LOWER(COALESCE(p.listing_type, '')) = $3)
                AND p.price BETWEEN ($4::bigint * 0.35) AND ($4::bigint * 1.5)) AS in_budget,
              ARRAY(
                SELECT t.lt FROM (
                  SELECT LOWER(COALESCE(p2.listing_type, '')) AS lt, COUNT(*) AS cnt
                    FROM properties p2
                   WHERE p2.agent_id = a.id AND LOWER(COALESCE(p2.status, '')) = 'approved' AND COALESCE(p2.listing_type, '') <> ''
                   GROUP BY 1 ORDER BY cnt DESC LIMIT 3
                ) t
              ) AS primary_types
         FROM properties p
        WHERE p.agent_id = a.id AND LOWER(COALESCE(p.status, '')) = 'approved'
     ) live ON TRUE
     LEFT JOIN LATERAL (
       SELECT MAX(wm.created_at) AS last_inbound_at
         FROM whatsapp_messages wm
        WHERE wm.direction = 'inbound'
          AND wm.message_type <> 'call'
          AND RIGHT(REGEXP_REPLACE(wm.user_phone, '\\D', '', 'g'), 9)
            = RIGHT(REGEXP_REPLACE(COALESCE(NULLIF(a.whatsapp, ''), a.phone, ''), '\\D', '', 'g'), 9)
     ) li ON TRUE
     LEFT JOIN LATERAL (
       SELECT COUNT(*) AS total,
              COUNT(*) FILTER (WHERE r.response <> 'awaiting') AS answered
         FROM demand_lead_referrals r
        WHERE r.agent_id = a.id
     ) ref ON TRUE
     WHERE ${registeredAgentSql('a')}
       AND a.removed_at IS NULL
       AND a.billing_suspended_at IS NULL
       AND LENGTH(REGEXP_REPLACE(COALESCE(NULLIF(a.whatsapp, ''), a.phone, ''), '\\D', '', 'g')) >= 9
       AND ($2 = '' OR LOWER(a.full_name) LIKE '%' || $2 || '%' OR LOWER(COALESCE(a.company_name, '')) LIKE '%' || $2 || '%')
     ORDER BY
       (COALESCE(live.for_want_in_area, 0) > 0) DESC,
       (($1 <> '' AND (COALESCE(live.in_area, 0) > 0 OR EXISTS (
           SELECT 1 FROM UNNEST(COALESCE(a.districts_covered, '{}'::text[])) d
            WHERE LOWER(d) = $1 OR $1 LIKE '%' || LOWER(d) || '%' OR LOWER(d) LIKE '%' || $1 || '%'
         ))) AND ($3 = '' OR COALESCE(live.for_want, 0) > 0 OR COALESCE(live.n, 0) = 0)) DESC,
       (li.last_inbound_at IS NOT NULL AND li.last_inbound_at >= NOW() - INTERVAL '${windowDays} days') DESC,
       (COALESCE(live.for_want, 0) > 0) DESC,
       covers_area DESC,
       live_in_area DESC,
       live_in_budget DESC,
       live_listings DESC,
       a.full_name ASC
     LIMIT $5`,
    [needle, query, cleanWant, cleanBudget, Math.min(Math.max(Number(limit) || 200, 1), 500)]
  );
  return result.rows.map((row) => {
    const areaFit = Boolean(row.covers_area || Number(row.live_in_area || 0) > 0);
    const wantFit = !cleanWant || Number(row.live_for_want || 0) > 0 || Number(row.live_listings || 0) === 0;
    const match = areaFit && wantFit;
    return {
      ...row,
      area_fit: areaFit,
      want_fit: wantFit,
      match,
      match_summary: buildAgentMatchSummary(row, { area: text(area), want: cleanWant })
    };
  });
}

/** Does this agent cover the area (districts covered, or live listings there)? */
async function withAreaCoverage(db, agent, area = '') {
  const needle = text(area).toLowerCase();
  if (!agent || !needle || /^anywhere$/i.test(needle)) return { ...agent, covers_area: false };
  const result = await db.query(
    `SELECT (
        EXISTS (SELECT 1 FROM agents a, UNNEST(COALESCE(a.districts_covered, '{}'::text[])) d
                 WHERE a.id = $1::uuid AND (LOWER(d) = $2 OR $2 LIKE '%' || LOWER(d) || '%' OR LOWER(d) LIKE '%' || $2 || '%'))
        OR EXISTS (SELECT 1 FROM properties p
                    WHERE p.agent_id = $1::uuid AND LOWER(COALESCE(p.status, '')) = 'approved'
                      AND (LOWER(COALESCE(p.area, '')) = $2 OR LOWER(COALESCE(p.district, '')) = $2))
      ) AS covers`,
    [agent.id, needle]
  ).catch(() => ({ rows: [{ covers: false }] }));
  return { ...agent, covers_area: Boolean(result.rows[0]?.covers) };
}

async function loadReferralAgent(db, agentId) {
  if (!/^[0-9a-f-]{36}$/i.test(String(agentId || ''))) return null;
  const result = await db.query(
    `SELECT a.id, a.full_name, a.company_name, a.makaug_agent_number,
            COALESCE(NULLIF(a.whatsapp, ''), a.phone) AS whatsapp, a.phone
       FROM agents a
      WHERE a.id = $1::uuid AND ${registeredAgentSql('a')} AND a.removed_at IS NULL AND a.billing_suspended_at IS NULL
      LIMIT 1`,
    [agentId]
  );
  return result.rows[0] || null;
}

/**
 * The people behind one row of the "searches we could not answer" panel.
 */
async function loadDemandGroup(db, { searchType = 'any', area = 'Anywhere', days = 90 } = {}) {
  const result = await db.query(
    `SELECT id, phone, name, budget, notes, created_at
       FROM property_leads
      WHERE purpose = 'search'
        AND created_at >= NOW() - ($3 || ' days')::interval
        AND LOWER(COALESCE(NULLIF(category, ''), 'any')) = LOWER($1)
        AND INITCAP(COALESCE(NULLIF(TRIM(preferred_area), ''), 'anywhere')) = $2
      ORDER BY created_at DESC`,
    [text(searchType, 'any'), text(area, 'Anywhere'), String(Math.max(1, Math.min(365, Number(days) || 90)))]
  );
  // Every row is marked as referred; each person appears once (latest ask).
  const seen = new Set();
  const rows = result.rows.filter((r) => {
    const key = String(r.phone || '').replace(/\D/g, '').slice(-9);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return {
    ids: result.rows.map((r) => r.id),
    people: rows.map((r) => ({
      name: text(r.name) && !/whatsapp/i.test(r.name) ? text(r.name) : '',
      phone: r.phone,
      budget: r.budget,
      said: /^Auto-captured/i.test(text(r.notes)) ? '' : text(r.notes),
      askedAt: r.created_at
    }))
  };
}

/**
 * One CRM lead as a referral need.
 */
async function loadLeadNeed(db, leadId) {
  if (!/^[0-9a-f-]{36}$/i.test(String(leadId || ''))) return null;
  const result = await db.query(
    `SELECT l.*, c.name AS contact_name, COALESCE(NULLIF(c.whatsapp, ''), c.phone) AS contact_phone,
            p.title AS listing_title, p.area AS listing_area, p.district AS listing_district, p.listing_type AS listing_type
       FROM leads l
       LEFT JOIN contacts c ON c.id = l.contact_id
       LEFT JOIN properties p ON p.id = l.listing_id
      WHERE l.id = $1::uuid
      LIMIT 1`,
    [leadId]
  );
  const lead = result.rows[0];
  if (!lead) return null;
  const submitted = (lead.metadata && lead.metadata.submitted_contact) || {};
  const phone = text(submitted.phone || lead.contact_phone);
  const message = text(lead.message);
  return {
    lead,
    need: {
      type: lead.category || lead.listing_type || lead.metadata?.search_type || 'any',
      area: lead.location || lead.metadata?.preferred_area || lead.listing_area || lead.listing_district || '',
      people: phone ? [{
        name: text(submitted.name || lead.contact_name).replace(/^(WhatsApp (property seeker|enquirer|contact initiated)|Unknown contact)$/i, ''),
        phone,
        budget: lead.budget,
        said: /^(WhatsApp contact initiated|Asked about |Auto-captured|Property enquiry submitted)/i.test(message) ? '' : (lead.metadata?.original_message || message),
        askedAt: lead.created_at
      }] : []
    }
  };
}

/**
 * Send (or preview) a referral. previewTo sends the same text to the admin's
 * own number instead of the agent. Returns { delivery, text }.
 */
async function sendReferral(db, { agent, text: body, previewTo = '', actor = 'admin', relatedLeadId = null, kind = 'referral' } = {}) {
  const to = previewTo || agent.whatsapp;
  const delivery = await deliverWhatsapp({
    to,
    body,
    kind: previewTo ? `referral_preview_${kind}` : `referral_${kind}`,
    leadId: relatedLeadId,
    nonce: Date.now()
  });
  await logNotification(db, {
    recipientPhone: to,
    channel: 'whatsapp',
    type: previewTo ? 'lead_referral_preview' : 'lead_referral_to_agent',
    status: delivery.status,
    failureReason: ['failed', 'skipped'].includes(delivery.status) ? delivery.reason || null : null,
    sentAt: delivery.status === 'sent' ? new Date() : null,
    payloadSummary: { agent_id: agent.id, agent_name: agent.full_name, actor, kind, provider: delivery.provider || null },
    relatedLeadId
  });
  return delivery;
}

async function markDemandReferred(db, ids = [], referral = {}) {
  if (!ids.length) return;
  await db.query(
    `UPDATE property_leads
        SET payload = COALESCE(payload, '{}'::jsonb)
                      || jsonb_build_object('last_referral', $2::jsonb)
                      || jsonb_build_object('referrals', COALESCE(payload->'referrals', '[]'::jsonb) || jsonb_build_array($2::jsonb))
      WHERE id = ANY($1::uuid[])`,
    [ids, JSON.stringify(referral)]
  );
  // The matching CRM leads (WhatsApp no-match) carry the referral too.
  await db.query(
    `UPDATE leads l
        SET metadata = COALESCE(l.metadata, '{}'::jsonb)
                       || jsonb_build_object('last_referral', $2::jsonb, 'match_status', 'referred_to_agent'),
            lead_status = CASE WHEN l.lead_status = 'open' THEN 'handed_over' ELSE l.lead_status END,
            handoff_status = 'referred_to_agent',
            handoff_at = NOW(),
            updated_at = NOW()
       FROM contacts c
      WHERE c.id = l.contact_id
        AND l.source = 'whatsapp_no_match'
        AND c.phone_key = ANY(
          SELECT RIGHT(REGEXP_REPLACE(pl.phone, '\\D', '', 'g'), 9) FROM property_leads pl WHERE pl.id = ANY($1::uuid[])
        )
        AND l.created_at >= NOW() - INTERVAL '120 days'`,
    [ids, JSON.stringify(referral)]
  ).catch(() => {});
}

async function markLeadReferred(db, lead, referral = {}) {
  await db.query(
    `UPDATE leads
        SET metadata = COALESCE(metadata, '{}'::jsonb)
                       || jsonb_build_object('last_referral', $2::jsonb)
                       || jsonb_build_object('referrals', COALESCE(metadata->'referrals', '[]'::jsonb) || jsonb_build_array($2::jsonb)),
            lead_status = CASE WHEN lead_status = 'open' THEN 'handed_over' ELSE lead_status END,
            handoff_status = 'referred_to_agent',
            handoff_at = NOW(),
            updated_at = NOW()
      WHERE id = $1`,
    [lead.id, JSON.stringify(referral)]
  );
  await addLeadActivity(db, {
    leadId: lead.id,
    actorType: 'admin',
    activityType: 'referred_to_agent',
    message: `Referred to ${referral.agent_name} on WhatsApp`,
    newStatus: 'handed_over',
    metadata: referral
  });
}

module.exports = {
  withAreaCoverage,
  agentProfileUrl,
  browseUrl,
  buildClientReferralMessage,
  liveMatchCount,
  withLiveMatches,
  notifyClientsOfReferral,
  buildAgentReferralMessage,
  cleanSaid,
  listReferralAgents,
  loadDemandGroup,
  loadLeadNeed,
  loadReferralAgent,
  markDemandReferred,
  markLeadReferred,
  sendReferral,
  wantPhrase,
  budgetWords,
  _recordLeadHandoff: recordLeadHandoff
};
