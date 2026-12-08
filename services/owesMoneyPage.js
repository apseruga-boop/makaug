'use strict';

/**
 * Stage B: the King / staff "Owes us money" page extras.
 * Read-only. Never sends WhatsApp. Never writes to the queue or the bridge.
 * Phones in the payload stay as they already are on the owes board (last 3
 * plus a dial number for the staff phone). New fields do not add raw numbers.
 */
const db = require('../config/database');
const { canonicalUgPhone, phoneKey9 } = require('../utils/ugPhone');
const { isFortune } = require('../utils/leaveFortuneAlone');
const logger = require('../config/logger');

const LANGS = ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar'];
const LANG_NAMES = {
  en: 'English', lg: 'Luganda', sw: 'Kiswahili', ac: 'Acholi',
  ny: 'Runyankole', rn: 'Rukiga', sm: 'Lusoga', am: 'Amharic', ar: 'Arabic'
};
const DAY_MS = 7 * 86400000;

// "**1 acre of land…**" reads as a title, not markdown (King desk, 5 Dec 2026).
function plainTitle(v) {
  try { return require('./billingOpsService').plainListingTitle(v || ''); } catch (_) { return String(v || '').replace(/\*\*|__/g, '').trim(); }
}

function firstName(name) {
  const n = String(name || '').trim().split(/\s+/)[0];
  return n || 'there';
}

function fmtUgx(n) {
  return `UGX ${Math.round(Number(n || 0)).toLocaleString('en-GB')}`;
}

function originOf(row = {}) {
  const via = String(row.listed_via || row.via || '').trim().toLowerCase();
  const source = String(row.source || '').trim().toLowerCase();
  const platform = String(row.source_platform || '').trim();
  if (via === 'found_online' || source.includes('found_online')) {
    return {
      kind: 'found_online',
      label: 'Found-online import',
      detail: platform || source || via || 'found online'
    };
  }
  if (via === 'website' || via === 'online' || source === 'website' || source === 'owner') {
    return {
      kind: 'website',
      label: 'Self-posted on the website',
      detail: source || via || 'website',
      created_by_name: 'The lister posted it themselves'
    };
  }
  const channel = via || source || 'staff';
  const labels = {
    whatsapp: 'Entered by staff (WhatsApp intake)',
    admin_direct_agent_onboarding: 'Entered by staff (direct onboarding)',
    broker_dashboard: 'Entered by the agent on the broker dashboard',
    agent_submission: 'Submitted by an agent',
    admin_training_seed: 'Staff training seed'
  };
  return {
    kind: 'staff',
    label: labels[via] || 'Entered by staff',
    detail: channel
  };
}

function copyTexts({ name, amountUgx, payUrl, purpose } = {}) {
  const who = firstName(name);
  const amount = fmtUgx(amountUgx);
  const url = String(payUrl || '').trim();
  const listing = purpose === 'listing_fee';
  // Warm and kind (Arthur, 1 Dec 2026): greet them, ask how they are, then a gentle reminder.
  // Non-English wording is a friendly draft for a native speaker to check.
  const t = {
    en: listing
      ? `Hi ${who}, how are you doing? Hope you're well! It's makaug here. Just a friendly reminder that the monthly listing fee of ${amount} is due. You can pay here whenever you're ready: ${url}. Thank you so much, we really appreciate you!`
      : `Hi ${who}, how are you doing? Hope you're well! It's makaug here. Just a friendly reminder that your monthly fee of ${amount} is due. You can pay here whenever you're ready: ${url}. Thank you so much, we really appreciate you!`,
    lg: listing
      ? `Oli otya ${who}? Nsuubira oli bulungi! Nze makaug. Tukujjukiza mu bukkakkamu nti omusolo gw'omwezi gwa ${amount} ogw'okuteeka listing yo gutuuse. Osobola okusasula wano: ${url}. Webale nnyo, tukusiima nnyo!`
      : `Oli otya ${who}? Nsuubira oli bulungi! Nze makaug. Tukujjukiza mu bukkakkamu nti omusolo gwo ogwa mwezi gwa ${amount} gutuuse. Osobola okusasula wano: ${url}. Webale nnyo, tukusiima nnyo!`,
    sw: listing
      ? `Habari ${who}, hujambo? Natumaini uko salama! Hapa ni makaug. Tunakukumbusha kwa upole kwamba ada ya kila mwezi ya ${amount} ya kuweka tangazo lako inatakiwa. Unaweza kulipa hapa: ${url}. Asante sana, tunakuthamini!`
      : `Habari ${who}, hujambo? Natumaini uko salama! Hapa ni makaug. Tunakukumbusha kwa upole kwamba ada yako ya kila mwezi ya ${amount} inatakiwa. Unaweza kulipa hapa: ${url}. Asante sana, tunakuthamini!`,
    ac: listing
      ? `Itye nining ${who}? Wageno ni itye maber! An makaug. Wapoyo wiyi mot ni cul me dwe me ${amount} pi keto listing ni oromo. I romo cul kany: ${url}. Apwoyo matek!`
      : `Itye nining ${who}? Wageno ni itye maber! An makaug. Wapoyo wiyi mot ni cul me dwe me ${amount} oromo. I romo cul kany: ${url}. Apwoyo matek!`,
    ny: listing
      ? `Agandi ${who}, ori ota? Nitwesiga ngu ori gye! Ninyowe makaug. Nitukwijutsya kurungi ngu omushooro gw'omwezi gwa ${amount} gw'okuta listing yawe nigukwate. Noobaasa kugushashura aha: ${url}. Webare munonga!`
      : `Agandi ${who}, ori ota? Nitwesiga ngu ori gye! Ninyowe makaug. Nitukwijutsya kurungi ngu omushooro gw'omwezi gwa ${amount} nigukwate. Noobaasa kugushashura aha: ${url}. Webare munonga!`,
    rn: listing
      ? `Agandi ${who}, ori ota? Nitwesiga ngu ori gye! Ninyowe makaug. Nitukwijutsya kurungi ngu omushooro gw'omwezi gwa ${amount} gw'okuta listing yawe nigukwate. Noobaasa kugushashura aha: ${url}. Webare munonga!`
      : `Agandi ${who}, ori ota? Nitwesiga ngu ori gye! Ninyowe makaug. Nitukwijutsya kurungi ngu omushooro gw'omwezi gwa ${amount} nigukwate. Noobaasa kugushashura aha: ${url}. Webare munonga!`,
    sm: listing
      ? `Oli otya ${who}? Nsuubira oli bulungi! Nze makaug. Tukujjukiza mu bukkakkamu nti omusolo gw'omwezi gwa ${amount} ogw'okuteeka listing yo gutuuse. Osobola okusasula wano: ${url}. Webale nnyo, tukusiima nnyo!`
      : `Oli otya ${who}? Nsuubira oli bulungi! Nze makaug. Tukujjukiza mu bukkakkamu nti omusolo gwo ogwa mwezi gwa ${amount} gutuuse. Osobola okusasula wano: ${url}. Webale nnyo, tukusiima nnyo!`,
    am: listing
      ? `ሰላም ${who}፣ እንደምን ነዎት? ደህና እንደሆኑ ተስፋ እናደርጋለን! ይህ makaug ነው። የወር የማስተዋወቂያ ክፍያዎ ${amount} መድረሱን በትህትና ልናስታውስዎ እንወዳለን። በሚመችዎ ጊዜ እዚህ መክፈል ይችላሉ፦ ${url}። በጣም እናመሰግናለን!`
      : `ሰላም ${who}፣ እንደምን ነዎት? ደህና እንደሆኑ ተስፋ እናደርጋለን! ይህ makaug ነው። የወር ክፍያዎ ${amount} መድረሱን በትህትና ልናስታውስዎ እንወዳለን። በሚመችዎ ጊዜ እዚህ መክፈል ይችላሉ፦ ${url}። በጣም እናመሰግናለን!`,
    ar: listing
      ? `مرحباً ${who}، كيف حالك؟ نتمنى أن تكون بخير! هنا makaug. نودّ تذكيرك بلطف بأن رسوم إدراج عقارك الشهرية بقيمة ${amount} مستحقة. يمكنك الدفع من هنا متى ناسبك: ${url}. شكراً جزيلاً، نقدّرك كثيراً!`
      : `مرحباً ${who}، كيف حالك؟ نتمنى أن تكون بخير! هنا makaug. نودّ تذكيرك بلطف بأن رسومك الشهرية بقيمة ${amount} مستحقة. يمكنك الدفع من هنا متى ناسبك: ${url}. شكراً جزيلاً، نقدّرك كثيراً!`
  };
  return t;
}

function waMeDigits(dial) {
  const canon = canonicalUgPhone(String(dial || '').trim());
  if (!canon) return '';
  return String(canon).replace(/^\+/, '');
}

function chatUrl(dial, text) {
  const digits = waMeDigits(dial);
  if (!digits || !/^\d{10,15}$/.test(digits)) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(String(text || ''))}`;
}

function callFirst(lastInboundAt, now = Date.now()) {
  if (!lastInboundAt) return true;
  const t = new Date(lastInboundAt).getTime();
  if (!Number.isFinite(t)) return true;
  return (now - t) > DAY_MS;
}

function redactPhones(text) {
  return String(text || '')
    .replace(/\+?256\d{9}/g, '•••')
    .replace(/\b0[7-9]\d{8}\b/g, '•••')
    .replace(/\b\d{10,15}\b/g, '•••');
}

function itemState(it) {
  if (it.never_sent) return 'pay_link_ready';
  if (it.last_chase && it.last_chase.at) return 'chased';
  if (it.sent_at) return 'asked';
  return 'pay_link_ready';
}

const STATE_LABEL = {
  listed: 'Listed',
  approved: 'Approved',
  pay_link_ready: 'Pay link ready',
  asked: 'Asked',
  chased: 'Chased',
  paid: 'Paid and live',
  expired: 'Expired'
};

async function safeQuery(sql, params = []) {
  try {
    return (await db.query(sql, params)).rows || [];
  } catch (e) {
    logger.warn('owesMoneyPage read failed', { error: e.message });
    return null;
  }
}

function previewOf(payload, metadata) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const m = metadata && typeof metadata === 'object' ? metadata : {};
  const text = p.text || p.body || p.message || m.text || m.body || '';
  const kind = m.kind || p.kind || m.template || p.template || '';
  const clipped = redactPhones(String(text)).replace(/\s+/g, ' ').trim().slice(0, 180);
  return { kind: String(kind || '').slice(0, 60), preview: clipped };
}

async function enrich(board = {}, { now = Date.now(), query } = {}) {
  const runQuery = typeof query === 'function' ? query : safeQuery;
  const items = Array.isArray(board.items) ? board.items.filter((it) => !isFortune(it)) : [];
  const languages = LANGS.map((code) => ({ code, name: LANG_NAMES[code] }));
  if (!items.length) {
    return { ...board, items, languages, morning: { groups: [] } };
  }

  const keys = [];
  const codes = [];
  const agentIds = [];
  const likePay = [];
  for (const it of items) {
    const k = phoneKey9(it.dial || '') || String(it.dial || '').replace(/\D/g, '').slice(-9);
    if (k && k.length === 9) keys.push(k);
    if (it.pay_code) {
      codes.push(it.pay_code);
      likePay.push(`%/pay/${it.pay_code}%`);
    }
    if (it.id && /^[0-9a-f-]{36}$/i.test(String(it.id))) agentIds.push(it.id);
  }

  const inboundByKey = new Map();
  if (keys.length) {
    const inbound = await runQuery(
      `SELECT RIGHT(regexp_replace(COALESCE(user_phone, ''), '[^0-9]', '', 'g'), 9) AS phone_key,
              MAX(created_at) AS last_inbound
         FROM whatsapp_messages
        WHERE direction = 'inbound'
          AND RIGHT(regexp_replace(COALESCE(user_phone, ''), '[^0-9]', '', 'g'), 9) = ANY($1::text[])
        GROUP BY 1`,
      [keys]
    );
    if (inbound) inbound.forEach((r) => inboundByKey.set(r.phone_key, r.last_inbound));
  }

  const payments = (agentIds.length || codes.length)
    ? (await runQuery(
      `SELECT e.agent_id, e.property_id, e.amount_ugx, e.method, e.paid_at, e.recorded_by, e.kind,
              e.period_start, e.period_end, e.reference
         FROM revenue_entries e
        WHERE e.voided_at IS NULL AND e.direction = 'in'
          AND (
            (${agentIds.length} > 0 AND e.agent_id = ANY($1::uuid[]))
            OR e.property_id IN (SELECT property_id FROM pay_links WHERE code = ANY($2::text[]) AND property_id IS NOT NULL)
          )
        ORDER BY e.paid_at DESC NULLS LAST`,
      [agentIds, codes]
    )) || []
    : [];

  const links = codes.length
    ? (await runQuery(
      `SELECT l.code, l.purpose, l.amount_ugx, l.status, l.created_at, l.created_by,
              l.sent_at, l.sent_status, l.opened_at, l.paid_at, l.paid_method,
              l.agent_id, l.property_id, l.entry_id
         FROM pay_links l
        WHERE (l.code = ANY($1::text[]) OR (${agentIds.length} > 0 AND l.agent_id = ANY($2::uuid[])))
          AND l.status <> 'cancelled'
        ORDER BY l.created_at`,
      [codes, agentIds]
    )) || []
    : [];

  const propertyIds = [...new Set(links.map((l) => l.property_id).filter(Boolean))];
  const listings = propertyIds.length
    ? (await runQuery(
      `SELECT p.id, p.title, p.listed_via, p.source, p.extra_fields->>'source_platform' AS source_platform, p.status,
              p.created_at, p.approved_at, p.reviewed_at, p.approved_by, p.reviewed_by,
              p.lister_billing_log,
              ua.first_name AS approved_first, ua.last_name AS approved_last,
              ur.first_name AS reviewed_first, ur.last_name AS reviewed_last
         FROM properties p
         LEFT JOIN users ua ON ua.id::text = p.approved_by::text
         LEFT JOIN users ur ON ur.id::text = p.reviewed_by::text
        WHERE p.id = ANY($1::uuid[])`,
      [propertyIds]
    )) || []
    : [];

  const listingById = new Map(listings.map((p) => [String(p.id), p]));

  const moderation = propertyIds.length
    ? (await runQuery(
      `SELECT e.property_id, e.action, e.status_from, e.status_to, e.created_at, e.actor_id, e.reason,
              u.first_name, u.last_name
         FROM property_moderation_events e
         LEFT JOIN users u ON u.id::text = e.actor_id
        WHERE e.property_id = ANY($1::uuid[])
        ORDER BY e.created_at`,
      [propertyIds]
    )) || []
    : [];

  const messages = likePay.length
    ? (await runQuery(
      `SELECT q.id, q.status, q.sent_at, q.created_at, q.channel, q.metadata, q.payload
         FROM outbound_message_queue q
        WHERE q.payload::text LIKE ANY($1::text[])
           OR q.metadata::text LIKE ANY($1::text[])
        ORDER BY COALESCE(q.sent_at, q.created_at)`,
      [likePay]
    )) || []
    : [];

  const waOut = likePay.length
    ? (await runQuery(
      `SELECT m.created_at, m.direction, m.message_type, m.payload
         FROM whatsapp_messages m
        WHERE m.direction = 'outbound'
          AND m.payload::text LIKE ANY($1::text[])
        ORDER BY m.created_at`,
      [likePay]
    )) || []
    : [];

  const agentsLog = agentIds.length
    ? (await runQuery(
      `SELECT id, billing_reminder_log, approved_by_name, approved_at, approved_by, created_at
         FROM agents WHERE id = ANY($1::uuid[])`,
      [agentIds]
    )) || []
    : [];
  const agentById = new Map(agentsLog.map((a) => [String(a.id), a]));

  const payByAgent = new Map();
  const payByProperty = new Map();
  for (const e of payments) {
    const row = {
      at: e.paid_at,
      amount_ugx: Number(e.amount_ugx || 0),
      method: e.method || '',
      recorded_by: e.recorded_by || '',
      kind: e.kind || '',
      period_start: e.period_start || null,
      period_end: e.period_end || null
    };
    if (e.agent_id) {
      const k = String(e.agent_id);
      if (!payByAgent.has(k)) payByAgent.set(k, []);
      payByAgent.get(k).push(row);
    }
    if (e.property_id) {
      const k = String(e.property_id);
      if (!payByProperty.has(k)) payByProperty.set(k, []);
      payByProperty.get(k).push(row);
    }
  }

  const linksByCode = new Map();
  const linksByAgent = new Map();
  for (const l of links) {
    linksByCode.set(l.code, l);
    if (l.agent_id) {
      const k = String(l.agent_id);
      if (!linksByAgent.has(k)) linksByAgent.set(k, []);
      linksByAgent.get(k).push(l);
    }
  }

  const modsByProp = new Map();
  for (const e of moderation) {
    const k = String(e.property_id);
    if (!modsByProp.has(k)) modsByProp.set(k, []);
    const byName = [e.first_name, e.last_name].filter(Boolean).join(' ').trim()
      || (e.actor_id && !/^[0-9a-f-]{36}$/i.test(String(e.actor_id)) ? String(e.actor_id) : '')
      || 'Staff';
    modsByProp.get(k).push({
      at: e.created_at,
      action: e.action || '',
      from: e.status_from || '',
      to: e.status_to || '',
      by: byName,
      reason: redactPhones(e.reason || '')
    });
  }

  const msgsByCode = new Map();
  const takeMsg = (code, row) => {
    if (!code) return;
    if (!msgsByCode.has(code)) msgsByCode.set(code, []);
    msgsByCode.get(code).push(row);
  };
  for (const q of messages) {
    const blob = `${JSON.stringify(q.payload || {})} ${JSON.stringify(q.metadata || {})}`;
    const found = codes.filter((c) => blob.includes(`/pay/${c}`));
    const pv = previewOf(q.payload, q.metadata);
    const row = {
      at: q.sent_at || q.created_at,
      kind: pv.kind || 'billing',
      status: q.status || '',
      channel: q.channel || 'whatsapp',
      source: 'outbound_message_queue',
      preview: pv.preview
    };
    (found.length ? found : [null]).forEach((c) => takeMsg(c, row));
  }
  for (const m of waOut) {
    const blob = JSON.stringify(m.payload || {});
    const found = codes.filter((c) => blob.includes(`/pay/${c}`));
    const pv = previewOf(m.payload, {});
    const row = {
      at: m.created_at,
      kind: pv.kind || m.message_type || 'whatsapp',
      status: 'sent',
      channel: 'whatsapp',
      source: 'whatsapp_messages',
      preview: pv.preview
    };
    found.forEach((c) => takeMsg(c, row));
  }

  const userName = (first, last, fallback) => [first, last].filter(Boolean).join(' ').trim() || fallback || '';

  const enriched = items.map((it) => {
    const k = phoneKey9(it.dial || '') || String(it.dial || '').replace(/\D/g, '').slice(-9);
    const lastInbound = k ? inboundByKey.get(k) || null : null;
    const mustCall = callFirst(lastInbound, now);
    const texts = copyTexts({
      name: it.name,
      amountUgx: it.owed_ugx,
      payUrl: it.pay_url,
      purpose: it.purpose
    });
    const linkRows = (it.id && linksByAgent.get(String(it.id))) || (it.pay_code ? links.filter((l) => l.code === it.pay_code) : []);
    const propIds = [...new Set(linkRows.map((l) => l.property_id).filter(Boolean).map(String))];
    const listingRows = propIds.map((id) => listingById.get(id)).filter(Boolean);
    const origins = listingRows.map((p) => {
      const o = originOf(p);
      const approver = userName(p.approved_first, p.approved_last, '');
      const reviewer = userName(p.reviewed_first, p.reviewed_last, '');
      if (o.kind === 'staff' && (approver || reviewer)) o.created_by_name = reviewer || approver;
      return {
        ...o,
        title: plainTitle(p.title),
        property_id: p.id,
        created_at: p.created_at,
        approved_at: p.approved_at || p.reviewed_at,
        approved_by_name: approver || reviewer || o.created_by_name || ''
      };
    });
    const origin = origins[0] || (it.purpose === 'listing_fee'
      ? { kind: 'website', label: 'Self-posted on the website', created_by_name: 'The lister posted it themselves' }
      : { kind: 'agent', label: 'Agent subscription', created_by_name: '' });

    const agent = it.id ? agentById.get(String(it.id)) : null;
    const logMsgs = [];
    const pushLog = (log, source) => {
      if (!log || typeof log !== 'object') return;
      for (const [kind, v] of Object.entries(log)) {
        if (!v || typeof v !== 'object' || !v.at) continue;
        logMsgs.push({
          at: v.at,
          kind,
          status: v.status || '',
          channel: 'whatsapp',
          source,
          preview: '',
          by: v.by || ''
        });
      }
    };
    listingRows.forEach((p) => pushLog(p.lister_billing_log, 'lister_billing_log'));
    if (agent) pushLog(agent.billing_reminder_log, 'billing_reminder_log');

    const fromQueue = (it.pay_code && msgsByCode.get(it.pay_code)) || [];
    const allMsgs = fromQueue.concat(logMsgs).sort((a, b) => new Date(a.at) - new Date(b.at));
    const seen = new Set();
    const uniqMsgs = [];
    for (const m of allMsgs) {
      const key = `${m.at}|${m.kind}|${m.source}`;
      if (seen.has(key)) continue;
      seen.add(key);
      uniqMsgs.push(m);
    }

    const payList = (it.id && payByAgent.get(String(it.id))) || [];
    for (const id of propIds) {
      for (const p of (payByProperty.get(id) || [])) {
        if (!payList.some((x) => x.at === p.at && x.amount_ugx === p.amount_ugx)) payList.push(p);
      }
    }
    const paymentsUgx = payList.reduce((s, p) => s + Number(p.amount_ugx || 0), 0);

    const trail = propIds.flatMap((id) => (modsByProp.get(id) || []).map((m) => ({ ...m, property_id: id })));
    if (!trail.length && listingRows.length) {
      for (const p of listingRows) {
        if (p.reviewed_at || p.approved_at) {
          trail.push({
            at: p.approved_at || p.reviewed_at,
            action: 'approved',
            from: '',
            to: 'approved',
            by: userName(p.approved_first, p.approved_last, userName(p.reviewed_first, p.reviewed_last, 'Staff')),
            reason: ''
          });
        }
      }
    }

    const state = itemState(it);
    return {
      ...it,
      call_first: mustCall,
      last_inbound_at: lastInbound,
      copy_texts: texts,
      chat_url: mustCall ? null : chatUrl(it.dial, texts.en),
      origin,
      listings: origins,
      payments: payList,
      payments_ugx: paymentsUgx,
      moderation: trail,
      links: linkRows.map((l) => ({
        code: l.code,
        purpose: l.purpose,
        amount_ugx: Number(l.amount_ugx || 0),
        status: l.status,
        created_at: l.created_at,
        created_by: l.created_by || '',
        sent_at: l.sent_at,
        sent_status: l.sent_status || '',
        opened_at: l.opened_at,
        paid_at: l.paid_at,
        paid_method: l.paid_method || '',
        last_sent_at: l.sent_at,
        channel: l.sent_at ? (l.sent_status || 'whatsapp') : ''
      })),
      messages: uniqMsgs,
      state,
      state_label: STATE_LABEL[state] || state
    };
  });

  const overnight = (await runQuery(
    `SELECT p.id, p.title, p.listed_via, p.source, p.extra_fields->>'source_platform' AS source_platform, p.status,
            p.created_at, p.approved_at, p.reviewed_at, p.lister_name,
            ua.first_name AS approved_first, ua.last_name AS approved_last
       FROM properties p
       LEFT JOIN users ua ON ua.id::text = p.approved_by::text
      WHERE p.status IN ('pending', 'approved', 'pending_review')
        AND COALESCE(p.listed_via, '') <> 'found_online'
        AND COALESCE(p.source, '') NOT ILIKE '%found_online%'
        AND BTRIM(LOWER(COALESCE(p.lister_name, ''))) <> 'fortune'
        AND GREATEST(p.created_at, COALESCE(p.approved_at, p.created_at))
            >= ((CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Kampala')::date - INTERVAL '1 day' + TIME '17:00')
                 AT TIME ZONE 'Africa/Kampala'
      ORDER BY p.created_at DESC
      LIMIT 40`
  )) || [];

  const onBoardProps = new Set(enriched.flatMap((x) => (x.listings || []).map((l) => String(l.property_id || ''))));
  const morningExtra = overnight.map((p) => {
    const o = originOf(p);
    const approved = Boolean(p.approved_at || (p.status === 'approved'));
    const already = onBoardProps.has(String(p.id));
    const title = plainTitle(p.title);
    return {
      name: plainTitle(p.lister_name) || title || 'Listing',
      title,
      property_id: p.id,
      origin: { ...o, created_by_name: o.created_by_name || userName(p.approved_first, p.approved_last, '') },
      state: already ? null : (approved ? 'approved' : 'listed'),
      state_label: already ? null : (approved ? STATE_LABEL.approved : STATE_LABEL.listed),
      created_at: p.created_at,
      approved_at: p.approved_at,
      already_on_board: already
    };
  }).filter((x) => x.state && !x.already_on_board);

  const groups = [];
  const pushGroup = (state, list) => {
    if (list.length) groups.push({ state, label: STATE_LABEL[state] || state, items: list });
  };
  pushGroup('listed', morningExtra.filter((x) => x.state === 'listed'));
  pushGroup('approved', morningExtra.filter((x) => x.state === 'approved'));
  pushGroup('pay_link_ready', enriched.filter((x) => x.state === 'pay_link_ready'));
  pushGroup('asked', enriched.filter((x) => x.state === 'asked'));
  pushGroup('chased', enriched.filter((x) => x.state === 'chased'));

  return {
    ...board,
    items: enriched,
    languages,
    morning: { groups, overnight_since: 'yesterday 17:00 Kampala' }
  };
}

module.exports = {
  LANGS, LANG_NAMES, originOf, copyTexts, chatUrl, callFirst, redactPhones,
  itemState, STATE_LABEL, enrich, waMeDigits, firstName, plainTitle
};
