'use strict';

/**
 * Auto-pipes fresh Found Online phone numbers (property sellers and short-stay
 * hosts) into the shared unassigned calling reserve in outreach_list_numbers
 * (person_key = 'shared', list_day = '2099-01-01').
 *
 * Rules:
 * - Phone numbers are normalized to 9-digit Uganda mobile keys (^7\d{8}$).
 * - Public short-stay pages stay 100% phone-free: callers extract candidate
 *   numbers before blanking host_phone/host_whatsapp and pass them here.
 * - Never enqueues anyone already in outreach_list_numbers, call_blocks,
 *   agent_prospects, call_attempts, agents (approved or removed), in-person
 *   consent users, or Fortune by name.
 * - Phone calls only: never sends WhatsApp or SMS, and never logs phone numbers.
 */

const logger = require('../config/logger');
const { isFortune } = require('../utils/leaveFortuneAlone');

const SHARED_RESERVE_PERSON_KEY = 'shared';
const SHARED_RESERVE_DAY = '2099-01-01';

const UG_PHONE_RE = /(?:\+?256|0)?[\s.-]*(7\d{2})[\s.-]*(\d{3})[\s.-]*(\d{3})\b/g;

function normalizeUgandaPhoneKey(value = '') {
  const digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 9 && /^7\d{8}$/.test(digits)) return digits;
  if (digits.length === 10 && /^07\d{8}$/.test(digits)) return digits.slice(1);
  if (digits.length === 12 && /^2567\d{8}$/.test(digits)) return digits.slice(3);
  return '';
}

function extractUgandaPhoneKeys(inputs = []) {
  const list = Array.isArray(inputs) ? inputs : [inputs];
  const seen = new Set();
  const out = [];
  const add = (key) => {
    if (!key || !/^7\d{8}$/.test(key) || seen.has(key)) return;
    seen.add(key);
    out.push(key);
  };
  for (const raw of list) {
    if (raw == null) continue;
    const text = String(raw).trim();
    if (!text) continue;
    const direct = normalizeUgandaPhoneKey(text);
    if (direct) {
      add(direct);
      continue;
    }
    UG_PHONE_RE.lastIndex = 0;
    let match;
    while ((match = UG_PHONE_RE.exec(text)) !== null) {
      add(match[1] + match[2] + match[3]);
    }
  }
  return out;
}

async function enqueueFoundOnlinePhones(db, {
  phones = [],
  fullName = '',
  whatTheyPosted = '',
  leadSource = 'found_online',
  listSource = 'found_online_auto',
} = {}) {
  if (!db || typeof db.query !== 'function') {
    return { enqueued: 0, candidates: 0, skipped_reason: 'no_db' };
  }
  const cleanName = String(fullName || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (isFortune({ full_name: cleanName })) {
    return { enqueued: 0, candidates: 0, skipped_reason: 'fortune' };
  }
  const keys = extractUgandaPhoneKeys(phones);
  if (!keys.length) {
    return { enqueued: 0, candidates: 0 };
  }
  const cleanNote = String(whatTheyPosted || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const cleanLead = String(leadSource || 'found_online').trim().slice(0, 60) || 'found_online';
  const cleanListSource = String(listSource || 'found_online_auto').trim().slice(0, 80) || 'found_online_auto';

  try {
    const result = await db.query(
      `WITH candidate AS (
         SELECT DISTINCT unnest($1::text[]) AS phone_key
       ),
       eligible AS (
         SELECT c.phone_key
         FROM candidate c
         WHERE c.phone_key ~ '^7[0-9]{8}$'
           AND NOT EXISTS (SELECT 1 FROM outreach_list_numbers o WHERE o.phone_key = c.phone_key)
           AND NOT EXISTS (SELECT 1 FROM call_blocks b WHERE b.phone_key = c.phone_key)
           AND NOT EXISTS (SELECT 1 FROM agent_prospects ap WHERE ap.phone_key = c.phone_key)
           AND NOT EXISTS (SELECT 1 FROM call_attempts ca WHERE ca.phone_key = c.phone_key)
           AND NOT EXISTS (
             SELECT 1 FROM agents a
             WHERE RIGHT(regexp_replace(COALESCE(a.phone, ''), '[^0-9]', '', 'g'), 9) = c.phone_key
                OR RIGHT(regexp_replace(COALESCE(a.whatsapp, ''), '[^0-9]', '', 'g'), 9) = c.phone_key
           )
           AND NOT EXISTS (
             SELECT 1 FROM users u
             WHERE u.marketing_consent_wording_version = 'in_person_pre_2026_10_26'
               AND RIGHT(regexp_replace(COALESCE(u.phone, ''), '[^0-9]', '', 'g'), 9) = c.phone_key
           )
       )
       INSERT INTO outreach_list_numbers (
         campaign_key, person_key, list_day, full_name, phone, phone_key,
         accepted, lead_source, added_by, added_by_person, list_source, what_they_posted
       )
       SELECT
         'road_to_1000',
         $2,
         $3::date,
         NULLIF($4, ''),
         '+256' || e.phone_key,
         e.phone_key,
         TRUE,
         $5,
         'found_online_auto',
         'found online auto',
         $6,
         NULLIF($7, '')
       FROM eligible e
       ON CONFLICT (phone_key) WHERE accepted IS TRUE DO NOTHING
       RETURNING id`,
      [keys, SHARED_RESERVE_PERSON_KEY, SHARED_RESERVE_DAY, cleanName, cleanLead, cleanListSource, cleanNote]
    );
    const enqueued = Number(result?.rowCount ?? result?.rows?.length ?? 0);
    if (enqueued > 0) {
      logger.info('Found online phones enqueued to shared calling reserve', {
        enqueued,
        candidates: keys.length,
        list_source: cleanListSource,
      });
    }
    return { enqueued, candidates: keys.length };
  } catch (error) {
    logger.warn('Found online shared reserve enqueue skipped', {
      message: error?.message || String(error),
      candidates: keys.length,
      list_source: cleanListSource,
    });
    return { enqueued: 0, candidates: keys.length, error: error?.message || String(error) };
  }
}

module.exports = {
  SHARED_RESERVE_PERSON_KEY,
  SHARED_RESERVE_DAY,
  normalizeUgandaPhoneKey,
  extractUgandaPhoneKeys,
  enqueueFoundOnlinePhones,
};
