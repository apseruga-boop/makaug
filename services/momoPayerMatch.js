'use strict';

/**
 * Who paid? A merchant-till MoMo SMS has the payer's NAME and no phone number.
 * This suggests the agent or listing owner it is most likely to be, by fuzzy
 * name (typos, swapped words, extra words), using the agents, the listing
 * owners and the "Owes us money" list (what each owes). It only SUGGESTS:
 * Ronald confirms or picks someone else, and nothing is assigned on its own.
 * Phones are shown as the last 3 digits only; the full number stays on the
 * server and is looked up when Ronald confirms.
 */

const db = require('../config/database');

const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
const safeRows = (sql, params = []) => rows(sql, params).catch(() => []);
const key9 = (v) => String(v || '').replace(/\D+/g, '').slice(-9);
const last3 = (v) => { const k = key9(v); return k.length >= 3 ? `•••${k.slice(-3)}` : ''; };

const NOISE = new Set(['ltd', 'limited', 'company', 'the', 'and', 'for', 'enterprises', 'enterprise', 'services', 'service', 'group',
  'investments', 'investment', 'real', 'estate', 'estates', 'properties', 'property', 'agency', 'agencies', 'agent', 'agents', 'broker',
  'brokers', 'independent', 'uganda', 'mrs', 'mr', 'ms', 'hon', 'homes', 'home', 'makaug', 'dr', 'eng', 'pastor']);

function tokens(value) {
  return String(value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/).filter((t) => t.length >= 2 && !NOISE.has(t));
}

function distance(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 9;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= b.length; j += 1) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** How alike two words are: 1 same, ~0.85 one slip (Halima/Halimah), ~0.7 two slips in a long word, 0 not alike. */
function wordSimilarity(a, b) {
  if (a === b) return 1;
  if (a.length < 4 || b.length < 4) return 0;
  const d = distance(a, b);
  if (d === 1) return 0.85;
  if (d === 2 && Math.min(a.length, b.length) >= 8) return 0.7;
  return 0;
}

/** 0..1: how well the payer's name fits a person's name. Word order does not matter. */
function nameScore(payerName, candidateName) {
  const p = tokens(payerName);
  const c = tokens(candidateName);
  if (!p.length || !c.length) return { score: 0, strong: 0 };
  const best = (word, list) => list.reduce((m, w) => Math.max(m, wordSimilarity(word, w)), 0);
  const pSim = p.map((w) => best(w, c));
  const cSim = c.map((w) => best(w, p));
  const pCover = pSim.reduce((x, y) => x + y, 0) / p.length;
  const cCover = cSim.reduce((x, y) => x + y, 0) / c.length;
  const strong = pSim.filter((x) => x >= 0.85).length;
  if (!strong) return { score: 0, strong: 0 };
  return { score: 0.7 * pCover + 0.3 * cCover, strong };
}

function amountFit(paid, owed) {
  const p = Number(paid) || 0; const o = Number(owed) || 0;
  if (!(p > 0) || !(o > 0)) return '';
  if (p === o) return 'exact';
  if (p % o === 0 && p / o <= 12) return 'months';
  if (p > o) return 'covers';
  return 'short';
}

let owesCache = { at: 0, items: [] };
async function owesItems() {
  if (Date.now() - owesCache.at < 60000) return owesCache.items;
  let items = [];
  try { items = (await require('./staffPipeline').owes('')).items || []; } catch (_) { items = []; }
  owesCache = { at: Date.now(), items };
  return items;
}

/** Everyone who could be paying: agents, listing owners, and people on the Owes list with no agent record. */
async function people() {
  const [agents, owners] = await Promise.all([
    safeRows(`SELECT id::text AS id, full_name, company_name, greeting_name, status, paid_until::text AS paid_until, fee_exempt,
                     removed_at IS NOT NULL AS removed, COALESCE(NULLIF(phone, ''), whatsapp) AS phone
                FROM agents LIMIT 6000`),
    safeRows(`SELECT DISTINCT ON (RIGHT(REGEXP_REPLACE(COALESCE(lister_phone, ''), '[^0-9]', '', 'g'), 9)) id::text AS id, lister_name, lister_phone, title, lister_paid_until::text AS paid_until
                FROM properties WHERE agent_id IS NULL AND COALESCE(lister_name, '') <> '' AND status IN ('approved', 'pending', 'hidden')
               ORDER BY RIGHT(REGEXP_REPLACE(COALESCE(lister_phone, ''), '[^0-9]', '', 'g'), 9), updated_at DESC LIMIT 4000`)
  ]);
  const list = [];
  for (const a of agents) {
    list.push({ token: `agent:${a.id}`, kind: 'agent', agent_id: a.id, name: a.full_name || '', alt: [a.company_name, a.greeting_name].filter(Boolean), phone: a.phone || '', status: a.removed ? 'removed' : a.status, paid_until: a.paid_until || null, fee_exempt: Boolean(a.fee_exempt) });
  }
  for (const o of owners) {
    list.push({ token: `owner:${o.id}`, kind: 'owner', property_id: o.id, name: o.lister_name || '', alt: [], phone: o.lister_phone || '', listing: String(o.title || '').replace(/[*_`#]/g, '').slice(0, 80), status: 'owner', paid_until: o.paid_until || null });
  }
  const owes = await owesItems();
  const byAgent = new Map(owes.filter((i) => i.id).map((i) => [String(i.id), i]));
  for (const p of list) if (p.agent_id && byAgent.has(p.agent_id)) { const o = byAgent.get(p.agent_id); p.owed_ugx = Number(o.owed_ugx || 0); p.days_waiting = o.days_waiting; }
  const known = new Set(list.map((p) => p.agent_id).filter(Boolean));
  for (const i of owes) {
    if (i.id && known.has(String(i.id))) continue;
    if (!i.pay_code) continue;
    list.push({ token: `pay:${i.pay_code}`, kind: i.purpose === 'listing_fee' ? 'owner' : 'agent', name: i.name || '', alt: [], phone: i.dial || '', listing: i.title || '', status: i.agent_status || 'owes', paid_until: i.paid_until || null, owed_ugx: Number(i.owed_ugx || 0), days_waiting: i.days_waiting });
  }
  return list;
}

function shape(p, extra = {}) {
  return {
    token: p.token, kind: p.kind, name: p.name, listing: p.listing || '', phone: last3(p.phone), status: p.status || '',
    paid_until: p.paid_until || null, owed_ugx: p.owed_ugx == null ? null : p.owed_ugx, days_waiting: p.days_waiting == null ? null : p.days_waiting, ...extra
  };
}

/** The best matches for a payer name and amount: up to 5, strongest first. Never decides. */
async function suggest({ name = '', amount = 0, phone = '' } = {}) {
  const all = await people();
  const pk = key9(phone);
  const out = [];
  for (const p of all) {
    const byPhone = pk.length === 9 && key9(p.phone) === pk;
    const ns = [p.name, ...p.alt].map((n) => nameScore(name, n)).sort((a, b) => b.score - a.score)[0] || { score: 0, strong: 0 };
    if (!byPhone && ns.score < 0.5) continue;
    const fit = amountFit(amount, p.owed_ugx);
    let score = byPhone ? 1 : ns.score;
    if (fit === 'exact' || fit === 'months') score += 0.1; else if (fit === 'covers') score += 0.05;
    if (p.owed_ugx > 0) score += 0.03;
    const reasons = [];
    if (byPhone) reasons.push('same number');
    else reasons.push(ns.score >= 0.95 ? 'same name' : 'similar name');
    if (fit === 'exact') reasons.push('exact amount owed'); else if (fit === 'months') reasons.push('whole months of what is owed'); else if (fit === 'covers') reasons.push('covers what is owed'); else if (fit === 'short') reasons.push('less than owed');
    out.push({ ...shape(p, { reasons, fit, strength: score >= 0.95 ? 'strong' : 'possible' }), _s: score });
  }
  out.sort((a, b) => b._s - a._s || (b.owed_ugx || 0) - (a.owed_ugx || 0));
  return out.slice(0, 5).map(({ _s, ...r }) => ({ ...r, score: Math.round(_s * 100) / 100 }));
}

/** Search by name or number (Ronald picks by hand). */
async function search(q = '') {
  const text = String(q || '').trim();
  if (text.length < 2) return [];
  const digits = text.replace(/\D/g, '');
  const all = await people();
  const res = [];
  for (const p of all) {
    let s = 0;
    if (digits.length >= 4 && key9(p.phone).includes(digits.slice(-9))) s = 1;
    else {
      const best = [p.name, ...p.alt].map((n) => Math.max(nameScore(text, n).score, String(n || '').toLowerCase().includes(text.toLowerCase()) ? 0.8 : 0)).sort((a, b) => b - a)[0] || 0;
      s = best;
    }
    if (s >= 0.5) res.push({ ...shape(p, { reasons: [] }), _s: s });
  }
  res.sort((a, b) => b._s - a._s);
  return res.slice(0, 10).map(({ _s, ...r }) => r);
}

/** Server-side only: the full number behind a token Ronald picked. */
async function phoneFor(token = '') {
  const [kind, id] = String(token).split(/:(.+)/);
  if (kind === 'agent' && /^[0-9a-f-]{36}$/i.test(id)) return (await safeRows("SELECT COALESCE(NULLIF(phone, ''), whatsapp) AS phone FROM agents WHERE id = $1", [id]))[0]?.phone || '';
  if (kind === 'owner' && /^[0-9a-f-]{36}$/i.test(id)) return (await safeRows('SELECT lister_phone AS phone FROM properties WHERE id = $1', [id]))[0]?.phone || '';
  if (kind === 'pay' && /^MK[A-Z0-9]+$/i.test(id)) return (await safeRows("SELECT COALESCE(NULLIF(sent_to, ''), payer_phone) AS phone FROM pay_links WHERE code = $1", [id]))[0]?.phone || '';
  return '';
}

module.exports = { suggest, search, phoneFor, nameScore, wordSimilarity, amountFit, tokens, people };
