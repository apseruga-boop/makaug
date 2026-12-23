'use strict';

/**
 * King "Posted on website" roster: every person who has posted, by channel.
 * Phones in API responses are masked to the last 3 digits, plus a dial URL
 * for staff. This module never sends WhatsApp or email.
 */

const { foundOnlinePropertySql } = require('../utils/foundOnlineSql');
const { phoneKey9, maskPhoneLast3, canonicalUgPhone } = require('../utils/ugPhone');

const LANGS = ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar'];
const LANG_NAMES = {
  en: 'English', lg: 'Luganda', sw: 'Kiswahili', ac: 'Acholi',
  ny: 'Runyankole', rn: 'Rukiga', sm: 'Lusoga', am: 'Amharic', ar: 'Arabic'
};
const CHANNELS = ['website', 'whatsapp', 'staff_added', 'found_online', 'other'];
const REMOVED_STATUSES = ['rejected', 'deleted', 'hidden'];
const QA_SQL = `
  COALESCE(p.source, '') !~* '(qa|test|demo|soft_launch|launch_proof|script)'
  AND COALESCE(p.listed_via, '') !~* '(qa|test|demo|soft_launch|launch_proof|script)'
  AND COALESCE(p.title, '') !~* '(qa\\s+test|^qa\\s)'
  AND COALESCE(p.lister_name, '') !~* '^qa\\s'
  AND COALESCE(p.lister_email, '') NOT ILIKE '%qa-listtest%'
`;

function firstName(name) {
  const n = String(name || '').trim().split(/\s+/)[0];
  return n || 'there';
}

function channelSql(alias = 'p') {
  const a = alias ? `${alias}.` : '';
  return `CASE
    WHEN ${foundOnlinePropertySql(alias)} THEN 'found_online'
    WHEN LOWER(COALESCE(${a}listed_via, '')) LIKE 'admin_%'
      OR LOWER(COALESCE(${a}listed_via, '')) IN ('admin_direct_agent_onboarding', 'admin_training_seed')
      OR LOWER(COALESCE(${a}source, '')) IN ('direct_agent_whatsapp', 'training_seed')
      THEN 'staff_added'
    WHEN LOWER(COALESCE(${a}listed_via, '')) LIKE '%whatsapp%'
      OR LOWER(COALESCE(${a}source, '')) LIKE '%whatsapp%'
      THEN 'whatsapp'
    WHEN LOWER(COALESCE(${a}listed_via, '')) IN ('website', 'online', 'web', 'agent_submission', 'broker_dashboard')
      OR LOWER(COALESCE(${a}source, '')) IN ('website', 'online', 'web', 'owner', 'broker_dashboard')
      THEN 'website'
    ELSE 'other'
  END`;
}

function personKeySql(alias = 'p') {
  const a = alias ? `${alias}.` : '';
  return `CASE
    WHEN length(regexp_replace(COALESCE(${a}lister_phone, ''), '[^0-9]', '', 'g')) >= 9
      THEN 'p:' || right(regexp_replace(${a}lister_phone, '[^0-9]', '', 'g'), 9)
    WHEN COALESCE(${a}lister_email, '') <> ''
      THEN 'e:' || lower(${a}lister_email)
    ELSE 'id:' || ${a}id::text
  END`;
}

function classifyListingChannel(listing = {}) {
  const via = String(listing.listed_via || '').toLowerCase();
  const source = String(listing.source || '').toLowerCase();
  const extra = listing.extra_fields && typeof listing.extra_fields === 'object' ? listing.extra_fields : {};
  const found = via === 'found_online'
    || source === 'found_online_property_source_v1'
    || ['found_online', 'found online', 'sourced_online', 'sourced online'].includes(String(extra.source_badge || '').toLowerCase())
    || ['true', '1', 'yes'].includes(String(extra.found_online || '').toLowerCase());
  if (found) return 'found_online';
  if (via.startsWith('admin_') || via === 'admin_training_seed'
    || source === 'direct_agent_whatsapp' || source === 'training_seed') {
    return 'staff_added';
  }
  if (via.includes('whatsapp') || source.includes('whatsapp')) return 'whatsapp';
  if (['website', 'online', 'web', 'agent_submission', 'broker_dashboard'].includes(via)
    || ['website', 'online', 'web', 'owner', 'broker_dashboard'].includes(source)) {
    return 'website';
  }
  return 'other';
}

function isWebsiteSelfPost(listing = {}) {
  return classifyListingChannel(listing) === 'website';
}

function personKeyOf(listing = {}) {
  const key = phoneKey9(listing.lister_phone);
  if (key) return `p:${key}`;
  const email = String(listing.lister_email || '').trim().toLowerCase();
  if (email) return `e:${email}`;
  return listing.id ? `id:${listing.id}` : '';
}

function followUpTexts({ name, reason, status, title, language } = {}) {
  const who = firstName(name);
  const why = String(reason || '').trim();
  const listing = String(title || 'your property').trim() || 'your property';
  const removed = REMOVED_STATUSES.includes(String(status || '').toLowerCase());
  const whyBit = {
    en: why ? ` The reason was: ${why}.` : '',
    lg: why ? ` Ensonga yali nti: ${why}.` : '',
    sw: why ? ` Sababu ilikuwa: ${why}.` : '',
    ac: why ? ` Tyen ocung ni: ${why}.` : '',
    ny: why ? ` Enshonga yari: ${why}.` : '',
    rn: why ? ` Enshonga yari: ${why}.` : '',
    sm: why ? ` Ensonga yali: ${why}.` : '',
    am: why ? ` ምክንያቱ፦ ${why}።` : '',
    ar: why ? ` السبب: ${why}.` : ''
  };
  const drafts = {
    en: removed
      ? `Hi ${who}, how are you doing? Hope you're well! It's makaug.com here. We weren't able to keep "${listing}" live on the site yet.${whyBit.en} We would love to help you get it back up. Could you please confirm the location and the details of the property? Just reply to this email and we will help. Thank you so much!`
      : `Hi ${who}, how are you doing? Hope you're well! It's makaug.com here. Thank you for listing "${listing}" with us. A monthly listing fee of UGX 20,000 keeps it live on makaug.com. Reply to this email if you would like a payment link or have any questions. Thank you so much, we really appreciate you!`,
    lg: removed
      ? `Oli otya ${who}? Nsuubira oli bulungi! Nze makaug.com. Tetusobodde kutereeza "${listing}" kukwata ku mukutu.${whyBit.lg} Twagala nnyo okukuyamba okugizzaawo. Tosobola kukakasa gy'eri n'ebikwata ku property? Ddamu email eno tukuyambe. Webale nnyo!`
      : `Oli otya ${who}? Nsuubira oli bulungi! Nze makaug.com. Webale nnyo okuteeka "${listing}" ku mukutu. Omusolo gw'omwezi gwa UGX 20,000 gugitereeza nga ekola. Ddamu email eno oba oyagala link y'okusasula, oba olina ekibuuzo. Webale nnyo, tukusiima!`,
    sw: removed
      ? `Habari ${who}, hujambo? Natumaini uko salama! Hapa ni makaug.com. Bado hatukuweza kuweka "${listing}" hai kwenye tovuti.${whyBit.sw} Tunapenda kukusaidia kurelisha. Tafadhali thibitisha eneo na maelezo ya mali. Jibu barua hii tukusaidie. Asante sana!`
      : `Habari ${who}, hujambo? Natumaini uko salama! Hapa ni makaug.com. Asante kwa kuweka "${listing}" kwetu. Ada ya kila mwezi ya UGX 20,000 inaiweka hai kwenye makaug.com. Jibu barua hii uhitaji kiungo cha malipo au una swali. Asante sana, tunakuthamini!`,
    ac: removed
      ? `Itye nining ${who}? Ageyo ni itye maber! An makaug.com. Pud pe onongo watye ki twero me keto "${listing}" i kumpe nying.${whyBit.ac} Wamito konyi me dwoko. Iromo moko kabedo kede lok ikom ot? Gwok email man wa konyi. Afoyo tic!`
      : `Itye nining ${who}? Ageyo ni itye maber! An makaug.com. Afoyo tic pi keto "${listing}" kwede wa. Cul me dwe UGX 20,000 weko en tye katic i makaug.com. Gwok email man ka imito kakube me cul, onyo ipenyo. Afoyo tic, wapwoyi!`,
    ny: removed
      ? `Oire ota ${who}? Ninteekateeka oiri gye! Ninyowe makaug.com. Tituyakashobora kuteera "${listing}" aha mukutu.${whyBit.ny} Nitukwenda kukuyamba kugyegarura. Noosobora kukakasa ahu eri n'ebikwata aha nyumba? Garukamu email egi tukuyambe. Webare munonga!`
      : `Oire ota ${who}? Ninteekateeka oiri gye! Ninyowe makaug.com. Webare kukwata "${listing}" naitwe. Omusholo gw'omwezi gwa UGX 20,000 nigugiteera aha mukaug.com. Garukamu email egi ku orikwenda link y'okusasura. Webare munonga!`,
    rn: removed
      ? `Oire ota ${who}? Ninteekateeka oiri gye! Ninyowe makaug.com. Tituyakahiza kuteera "${listing}" aha mukutu.${whyBit.rn} Nitukwenda kukuyamba kugyegarura. Noosobora kukakasa ahu eri n'ebikwata aha nyumba? Garukamu email egi tukuyambe. Webare munonga!`
      : `Oire ota ${who}? Ninteekateeka oiri gye! Ninyowe makaug.com. Webare kukwata "${listing}" naitwe. Omusholo gw'omwezi gwa UGX 20,000 nigugiteera aha mukaug.com. Garukamu email egi ku orikwenda link y'okusasura. Webare munonga!`,
    sm: removed
      ? `Oli otya ${who}? Nsuubira oli bulungi! Nze makaug.com. Tetusobodde kutereeza "${listing}" ku mukutu.${whyBit.sm} Twagala okukuyamba okugizzaawo. Tosobola okukakasa gy'eri n'ebikwata ku property? Ddamu email eno tukuyambe. Webale nnyo!`
      : `Oli otya ${who}? Nsuubira oli bulungi! Nze makaug.com. Webale okuteeka "${listing}" ku mukutu. Omusolo gw'omwezi gwa UGX 20,000 gugitereeza nga ekola. Ddamu email eno oba oyagala link y'okusasula. Webale nnyo!`,
    am: removed
      ? `ሰላም ${who}፣ እንዴት ነህ/ነሽ? ተስፋ አደርጋለሁ ደህና ነህ/ነሽ! እኛ makaug.com ነን። "${listing}" ለጊዜው በድህረ ገጹ ላይ መቆየት አልቻለም።${whyBit.am} እንዲመለስ ልንረዳህ/ሽ እንፈልጋለን። እባክህ/ሽ ቦታውንና የንብረቱን ዝርዝር አረጋግጥ/ጪ። ለዚህ ኢሜይል ምላሽ ስጥ/ጪ። አመሰግናለን!`
      : `ሰላም ${who}፣ እንዴት ነህ/ነሽ? ተስፋ አደርጋለሁ ደህና ነህ/ነሽ! እኛ makaug.com ነን። "${listing}" ስላስገባህ/ሽ እናመሰግናለን። ወርሃዊ ክፍያ UGX 20,000 በmakaug.com ላይ እንዲቆይ ያደርገዋል። የክፍያ አገናኝ ከፈለግህ/ሽ ለዚህ ኢሜይል ምላሽ ስጥ/ጪ። እናመሰግናለን!`,
    ar: removed
      ? `مرحباً ${who}، كيف حالك؟ نأمل أن تكون بخير! نحن makaug.com. لم نتمكن بعد من إبقاء "${listing}" ظاهراً على الموقع.${whyBit.ar} يسعدنا مساعدتك على إعادته. هل يمكنك تأكيد موقع العقار وتفاصيله؟ رد على هذا البريد وسنساعد. شكراً جزيلاً!`
      : `مرحباً ${who}، كيف حالك؟ نأمل أن تكون بخير! نحن makaug.com. شكراً لإدراج "${listing}" معنا. رسم شهري قدره UGX 20,000 يبقيه ظاهراً على makaug.com. رد على هذا البريد إن أردت رابط الدفع. شكراً جزيلاً، نقدّرك كثيراً!`
  };
  const lang = LANGS.includes(String(language || '').toLowerCase()) ? String(language).toLowerCase() : 'en';
  return {
    language: lang,
    language_name: LANG_NAMES[lang],
    text: drafts[lang],
    texts: drafts
  };
}

function maskEmail(value) {
  const email = String(value || '').trim();
  if (!email || !email.includes('@')) return email ? 'has email' : null;
  const [user, domain] = email.split('@');
  const keep = user.length <= 2 ? user[0] || '' : user.slice(0, 1);
  return `${keep}•••@${domain}`;
}

function serializePoster(row = {}) {
  const statuses = row.status_counts && typeof row.status_counts === 'object' ? row.status_counts : {};
  const phone = row.lister_phone || '';
  return {
    person_key: row.person_key,
    name: row.display_name || 'Unnamed lister',
    phone_masked: phone ? maskPhoneLast3(phone) : null,
    dial_url: phone ? `tel:${canonicalUgPhone(phone) || phone}` : null,
    email: row.lister_email ? maskEmail(row.lister_email) : null,
    has_email: !!(row.lister_email),
    channels: Array.isArray(row.channels) ? row.channels : String(row.channels || '').split(',').filter(Boolean),
    primary_channel: row.primary_channel,
    listings_count: Number(row.listings_count || 0),
    status_counts: {
      approved: Number(statuses.approved || 0),
      pending: Number(statuses.pending || 0),
      rejected: Number(statuses.rejected || 0),
      hidden: Number(statuses.hidden || 0),
      deleted: Number(statuses.deleted || 0),
      other: Number(statuses.other || 0)
    },
    last_activity_at: row.last_activity_at || null,
    last_posted_at: row.last_posted_at || null,
    payment_status: row.payment_status || 'unpaid',
    pay_links_sent: Number(row.pay_links_sent || 0),
    pay_links_opened: Number(row.pay_links_opened || 0),
    last_contact_at: row.last_contact_at || null,
    last_contact_kind: row.last_contact_kind || null,
    needs_follow_up: !!row.needs_follow_up,
    follow_up_reason: row.follow_up_reason || null,
    removal_reason: row.removal_reason || null,
    listings: Array.isArray(row.listings) ? row.listings : undefined
  };
}

function listingSummary(row = {}) {
  return {
    id: row.id,
    inquiry_reference: row.inquiry_reference,
    title: row.title,
    status: row.status,
    channel: row.channel,
    area: row.area,
    district: row.district,
    created_at: row.created_at,
    updated_at: row.updated_at,
    moderation_reason: row.moderation_reason || null,
    last_moderation_notification_at: row.last_moderation_notification_at || null,
    lister_paid_until: row.lister_paid_until || null
  };
}

async function listPosters(db, query = {}) {
  const channel = CHANNELS.includes(String(query.channel || '').toLowerCase())
    ? String(query.channel).toLowerCase()
    : (String(query.channel || '').toLowerCase() === 'all' ? 'all' : 'website');
  const followUp = String(query.follow_up || query.followUp || '') === '1' || query.follow_up === true;
  const search = String(query.search || '').trim().slice(0, 120);
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
  const values = [];
  const push = (v) => { values.push(v); return `$${values.length}`; };

  // Inside the "c" CTE the rows come from "classified"; "c" is not in scope there.
  const channelFilter = channel === 'all' ? 'TRUE' : `classified.channel = ${push(channel)}`;
  const searchSql = search
    ? `AND (
        COALESCE(classified.lister_name, '') ILIKE ${push(`%${search}%`)}
        OR COALESCE(classified.lister_email, '') ILIKE ${push(`%${search}%`)}
        OR COALESCE(classified.title, '') ILIKE ${push(`%${search}%`)}
        OR COALESCE(classified.inquiry_reference, '') ILIKE ${push(`%${search}%`)}
        OR right(regexp_replace(COALESCE(classified.lister_phone, ''), '[^0-9]', '', 'g'), 3) = ${push(search.replace(/\D/g, '').slice(-3) || '___')}
      )`
    : '';
  const followSql = followUp ? 'AND g.needs_follow_up = TRUE' : '';

  const sql = `
    WITH classified AS (
      SELECT p.id, p.title, p.inquiry_reference, p.lister_name, p.lister_phone, p.lister_email,
        p.status, p.district, p.area, p.created_at, p.updated_at, p.moderation_reason,
        p.last_moderation_notification_at, p.lister_paid_until, p.rejected_at,
        ${channelSql('p')} AS channel,
        ${personKeySql('p')} AS person_key
      FROM properties p
      WHERE ${QA_SQL}
    ),
    c AS (
      SELECT * FROM classified WHERE ${channelFilter} ${searchSql}
    ),
    grouped AS (
      SELECT
        c.person_key,
        (array_agg(c.lister_name ORDER BY c.created_at DESC) FILTER (WHERE COALESCE(c.lister_name, '') <> ''))[1] AS display_name,
        (array_agg(c.lister_phone ORDER BY c.created_at DESC) FILTER (WHERE COALESCE(c.lister_phone, '') <> ''))[1] AS lister_phone,
        (array_agg(c.lister_email ORDER BY c.created_at DESC) FILTER (WHERE COALESCE(c.lister_email, '') <> ''))[1] AS lister_email,
        array_agg(DISTINCT c.channel) AS channels,
        (array_agg(c.channel ORDER BY c.created_at DESC))[1] AS primary_channel,
        count(*)::int AS listings_count,
        jsonb_build_object(
          'approved', count(*) FILTER (WHERE c.status = 'approved'),
          'pending', count(*) FILTER (WHERE c.status IN ('pending', 'submitted', 'in_review')),
          'rejected', count(*) FILTER (WHERE c.status = 'rejected'),
          'hidden', count(*) FILTER (WHERE c.status = 'hidden'),
          'deleted', count(*) FILTER (WHERE c.status = 'deleted'),
          'other', count(*) FILTER (WHERE c.status NOT IN ('approved','pending','submitted','in_review','rejected','hidden','deleted'))
        ) AS status_counts,
        max(c.created_at) AS last_posted_at,
        max(c.updated_at) AS last_activity_at,
        bool_or(c.channel = 'website' AND c.status IN ('rejected','deleted','hidden')) AS was_removed,
        bool_or(c.channel = 'website' AND c.status = 'approved' AND c.lister_paid_until IS NULL) AS unpaid_live,
        (array_agg(c.moderation_reason ORDER BY c.updated_at DESC)
          FILTER (WHERE c.channel = 'website' AND c.status IN ('rejected','deleted','hidden') AND COALESCE(c.moderation_reason,'') <> ''))[1] AS removal_reason
      FROM c
      GROUP BY c.person_key
    ),
    money AS (
      SELECT g.person_key,
        count(pl.id) FILTER (WHERE pl.sent_at IS NOT NULL)::int AS pay_links_sent,
        count(pl.id) FILTER (WHERE pl.opened_at IS NOT NULL)::int AS pay_links_opened,
        bool_or(p.lister_paid_until IS NOT NULL) AS any_paid
      FROM grouped g
      LEFT JOIN classified p ON p.person_key = g.person_key
      LEFT JOIN pay_links pl ON pl.property_id = p.id
      GROUP BY g.person_key
    ),
    contact AS (
      SELECT g.person_key,
        greatest(
          max(n.sent_at), max(n.created_at) FILTER (WHERE n.status IN ('sent','delivered','logged')),
          max(e.sent_at), max(pl.sent_at), max(ca.ended_at), max(ca.shown_at)
        ) AS last_contact_at,
        COALESCE(
          (array_agg(n.type || '/' || n.channel ORDER BY COALESCE(n.sent_at, n.created_at) DESC) FILTER (WHERE n.id IS NOT NULL))[1],
          (array_agg(e.template_key ORDER BY e.sent_at DESC NULLS LAST) FILTER (WHERE e.id IS NOT NULL))[1],
          (array_agg('pay_link'::text ORDER BY pl.sent_at DESC NULLS LAST) FILTER (WHERE pl.sent_at IS NOT NULL))[1],
          (array_agg('call/' || coalesce(ca.outcome, ca.status) ORDER BY COALESCE(ca.ended_at, ca.shown_at) DESC) FILTER (WHERE ca.id IS NOT NULL))[1]
        ) AS last_contact_kind
      FROM grouped g
      LEFT JOIN classified p ON p.person_key = g.person_key
      LEFT JOIN notifications n ON n.related_listing_id = p.id
      LEFT JOIN email_logs e ON e.related_listing_id = p.id
      LEFT JOIN pay_links pl ON pl.property_id = p.id
      LEFT JOIN call_attempts ca ON (
        (g.person_key LIKE 'p:%' AND ca.phone_key = substring(g.person_key from 3))
        OR (p.lister_phone IS NOT NULL AND right(regexp_replace(coalesce(ca.phone,''),'[^0-9]','','g'), 9) = right(regexp_replace(p.lister_phone,'[^0-9]','','g'), 9))
      )
      GROUP BY g.person_key
    ),
    g AS (
      SELECT grouped.*,
        CASE
          WHEN money.any_paid THEN 'paid'
          WHEN money.pay_links_opened > 0 THEN 'pay_link_opened'
          WHEN money.pay_links_sent > 0 THEN 'pay_link_sent'
          ELSE 'unpaid'
        END AS payment_status,
        COALESCE(money.pay_links_sent, 0) AS pay_links_sent,
        COALESCE(money.pay_links_opened, 0) AS pay_links_opened,
        contact.last_contact_at,
        contact.last_contact_kind,
        (grouped.was_removed OR grouped.unpaid_live) AS needs_follow_up,
        CASE
          WHEN grouped.was_removed THEN 'removed'
          WHEN grouped.unpaid_live THEN 'unpaid'
          ELSE NULL
        END AS follow_up_reason
      FROM grouped
      LEFT JOIN money ON money.person_key = grouped.person_key
      LEFT JOIN contact ON contact.person_key = grouped.person_key
    )
    SELECT * FROM g
    WHERE TRUE ${followSql}
    ORDER BY g.needs_follow_up DESC, g.last_activity_at DESC NULLS LAST, g.person_key
    LIMIT ${push(limit)} OFFSET ${push((page - 1) * limit)}
  `;

  const countSql = `
    WITH classified AS (
      SELECT p.id, p.title, p.inquiry_reference, p.lister_name, p.lister_phone, p.lister_email,
        p.status, p.created_at, p.updated_at, p.moderation_reason, p.lister_paid_until,
        ${channelSql('p')} AS channel,
        ${personKeySql('p')} AS person_key
      FROM properties p
      WHERE ${QA_SQL}
    ),
    c AS (
      SELECT * FROM classified WHERE ${channelFilter} ${searchSql}
    ),
    grouped AS (
      SELECT c.person_key,
        bool_or(c.channel = 'website' AND c.status IN ('rejected','deleted','hidden')) AS was_removed,
        bool_or(c.channel = 'website' AND c.status = 'approved' AND c.lister_paid_until IS NULL) AS unpaid_live
      FROM c
      GROUP BY c.person_key
    ),
    g AS (
      SELECT person_key, (was_removed OR unpaid_live) AS needs_follow_up FROM grouped
    )
    SELECT count(*)::int AS total,
      count(*) FILTER (WHERE needs_follow_up)::int AS follow_up_total
    FROM g
    WHERE TRUE ${followSql}
  `;

  // Count uses the same bound values except limit/offset, which were pushed last.
  const countValues = values.slice(0, values.length - 2);
  const [rows, count] = await Promise.all([
    db.query(sql, values),
    db.query(countSql, countValues)
  ]);
  const totals = count.rows[0] || {};
  return {
    data: rows.rows.map(serializePoster),
    pagination: {
      page,
      limit,
      total: Number(totals.total || 0),
      pages: Math.max(1, Math.ceil(Number(totals.total || 0) / limit))
    },
    summary: {
      channel,
      follow_up_only: followUp,
      follow_up_total: Number(totals.follow_up_total || 0)
    }
  };
}

async function getPoster(db, personKey) {
  const key = String(personKey || '').trim();
  if (!key) return null;
  const listings = await db.query(
    `SELECT p.id, p.title, p.inquiry_reference, p.lister_name, p.lister_phone, p.lister_email,
        p.status, p.district, p.area, p.created_at, p.updated_at, p.moderation_reason,
        p.last_moderation_notification_at, p.lister_paid_until,
        ${channelSql('p')} AS channel,
        ${personKeySql('p')} AS person_key
      FROM properties p
      WHERE ${QA_SQL} AND ${personKeySql('p')} = $1
      ORDER BY p.created_at DESC`,
    [key]
  );
  if (!listings.rows.length) return null;
  const first = listings.rows[0];
  const statusCounts = { approved: 0, pending: 0, rejected: 0, hidden: 0, deleted: 0, other: 0 };
  for (const row of listings.rows) {
    if (statusCounts[row.status] != null) statusCounts[row.status] += 1;
    else if (['submitted', 'in_review', 'pending'].includes(row.status)) statusCounts.pending += 1;
    else statusCounts.other += 1;
  }
  const removed = listings.rows.find((r) => r.channel === 'website' && REMOVED_STATUSES.includes(r.status));
  const unpaid = listings.rows.some((r) => r.channel === 'website' && r.status === 'approved' && !r.lister_paid_until);
  const person = serializePoster({
    person_key: key,
    display_name: listings.rows.map((r) => r.lister_name).find(Boolean) || first.lister_name,
    lister_phone: listings.rows.map((r) => r.lister_phone).find(Boolean),
    lister_email: listings.rows.map((r) => r.lister_email).find(Boolean),
    channels: [...new Set(listings.rows.map((r) => r.channel))],
    primary_channel: first.channel,
    listings_count: listings.rows.length,
    status_counts: statusCounts,
    last_posted_at: listings.rows.reduce((m, r) => (!m || r.created_at > m ? r.created_at : m), null),
    last_activity_at: listings.rows.reduce((m, r) => (!m || r.updated_at > m ? r.updated_at : m), null),
    needs_follow_up: !!(removed || unpaid),
    follow_up_reason: removed ? 'removed' : (unpaid ? 'unpaid' : null),
    removal_reason: removed?.moderation_reason || null
  });
  person.listings = listings.rows.map(listingSummary);
  const latest = removed || listings.rows[0];
  person.proposed_follow_up = followUpTexts({
    name: person.name,
    reason: latest?.moderation_reason,
    status: removed ? removed.status : latest?.status,
    title: latest?.title,
    language: 'en'
  });
  return person;
}

async function recordRemovalFollowUpDraft(db, { listing = {}, status, reason, language } = {}) {
  if (!isWebsiteSelfPost(listing)) {
    return { skipped: 'not_website_self_post', channel: classifyListingChannel(listing) };
  }
  const nextStatus = String(status || listing.status || '').toLowerCase();
  if (!REMOVED_STATUSES.includes(nextStatus)) {
    return { skipped: 'status_not_removed', status: nextStatus };
  }
  const texts = followUpTexts({
    name: listing.lister_name,
    reason: reason || listing.moderation_reason,
    status: nextStatus,
    title: listing.title,
    language: language || 'en'
  });
  const summary = JSON.stringify({
    event: 'website_listing_removed',
    status: nextStatus,
    reason: reason || listing.moderation_reason || '',
    proposed: texts.texts,
    whatsapp_proposed_not_sent: true
  });
  const inserted = [];
  if (listing.lister_email) {
    const row = await db.query(
      `INSERT INTO notifications (recipient_email, channel, type, status, payload_summary, related_listing_id, created_at)
       VALUES ($1, 'email', 'listing_removed_followup', 'draft', $2, $3, NOW())
       RETURNING id, channel, type, status`,
      [listing.lister_email, summary, listing.id || null]
    );
    inserted.push(row.rows[0]);
  }
  if (listing.user_id) {
    const row = await db.query(
      `INSERT INTO notifications (user_id, channel, type, status, payload_summary, related_listing_id, created_at)
       VALUES ($1, 'in_app', 'listing_removed_followup', 'draft', $2, $3, NOW())
       RETURNING id, channel, type, status`,
      [listing.user_id, summary, listing.id || null]
    );
    inserted.push(row.rows[0]);
  }
  return {
    drafted: inserted.length > 0,
    drafts: inserted,
    channels: {
      email: listing.lister_email ? 'drafted' : 'no_email',
      in_app: listing.user_id ? 'drafted' : 'no_user',
      whatsapp: 'proposed_not_sent'
    },
    proposed: texts,
    person_key: personKeyOf(listing)
  };
}

module.exports = {
  LANGS,
  LANG_NAMES,
  CHANNELS,
  classifyListingChannel,
  isWebsiteSelfPost,
  personKeyOf,
  followUpTexts,
  maskEmail,
  listPosters,
  getPoster,
  recordRemovalFollowUpDraft,
  channelSql,
  personKeySql
};
