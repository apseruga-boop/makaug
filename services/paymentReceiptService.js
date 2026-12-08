'use strict';

/**
 * The payer's receipt (the owner, 6 Dec 2026: "as soon as the payment is
 * recorded ... a text message needs to go automatically to the person who's
 * paid ... thank you for your payment, received and recorded ... the date
 * it's valid from ... celebratory and a good kind message ... a link to their
 * profile").
 *
 * That evening an agent's UGX 50,000 was recorded in the Agent Manager, her
 * plan ran to 5 Jan, and she was told nothing: that form, and King's own
 * "Record payment", sent the payer no word at all. A confirmed "I have paid"
 * sent a two-line note with no dates and no link.
 *
 * Now every recorded agent plan or listing fee sends one receipt, from
 * whichever screen it was recorded on: the amount, how it was paid, the days
 * it covers, when the next one is due, and their page. Once per payment. In
 * the quiet hours (22:00 to 07:00 in Kampala) it waits for 7am, and to
 * somebody who has not written to makaug in a week it waits for their next
 * message, as every message does since 16 Nov 2026.
 *
 * An agent who was taken off and has come back by paying gets the welcome
 * back instead (it says the payment is in and when the plan runs to), and an
 * agent still being checked gets "payment received, finishing your checks".
 */

const logger = require('../config/logger');
const revenue = require('./revenueService');
const { agentGreetingName } = require('./agentNameService');

const SITE = () => String(process.env.PUBLIC_BASE_URL || 'https://makaug.com').replace(/\/+$/, '');
const HOST = () => SITE().replace(/^https?:\/\//i, '');

// How it was paid, as the payer would say it.
const METHOD_WORDS = {
  mtn_momo: 'MTN Mobile Money',
  mtn_momopay: 'MTN Mobile Money',
  airtel_money: 'Airtel Money',
  bank_transfer: 'bank transfer',
  absa_ugx: 'bank transfer',
  absa_usd: 'bank transfer',
  revolut_card: 'card',
  cash: 'cash'
};

function ugx(n) {
  return `UGX ${Math.round(Number(n || 0)).toLocaleString('en-US')}`;
}

/** "6 Dec 2026". */
function receiptDate(value) {
  if (!value) return '';
  const day = revenue.isoDay(value);
  const d = new Date(`${day}T00:00:00Z`);
  if (!day || Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** The day after the last day paid for. */
function nextDueDay(periodEnd) {
  const day = revenue.isoDay(periodEnd);
  if (!day) return '';
  return new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
}

/** A short receipt number from the ledger entry: "3F2A9C1B". */
function receiptNumber(entryId = '') {
  return String(entryId || '').replace(/[^0-9a-f]/gi, '').slice(0, 8).toUpperCase();
}

function kampalaHour(date = new Date()) {
  return new Date(date.getTime() + 3 * 3600000).getUTCHours();
}

/**
 * In the quiet hours, 7am in Kampala; otherwise null (now). Recorded at
 * 23:40, the receipt goes at 7:00 the next morning; recorded at 05:00, at
 * 7:00 the same morning.
 */
function quietHoursSendAt(now = new Date()) {
  const hour = kampalaHour(now);
  if (hour >= 7 && hour < 22) return null;
  const kampalaNow = new Date(now.getTime() + 3 * 3600000);
  const day = kampalaNow.toISOString().slice(0, 10);
  const morning = hour >= 22
    ? new Date(Date.parse(`${day}T07:00:00Z`) + 86400000)
    : new Date(Date.parse(`${day}T07:00:00Z`));
  return new Date(morning.getTime() - 3 * 3600000).toISOString();
}

function monthsWord(months) {
  const n = Math.max(1, Math.round(Number(months) || 1));
  return n === 1 ? '1 month' : `${n} months`;
}

function monthsBetween(start, end) {
  const s = revenue.isoDay(start);
  const e = revenue.isoDay(end);
  if (!s || !e) return 1;
  const [sy, sm] = s.split('-').map(Number);
  const [ey, em] = nextDueDay(e).split('-').map(Number);
  return Math.max(1, (ey - sy) * 12 + (em - sm));
}

/**
 * The receipt. `who` is 'agent' or 'listing'. Every line is plain WhatsApp
 * text; *stars* are bold there.
 */
function buildPaymentReceipt({
  who = 'agent',
  name = '',
  amountUgx = 0,
  method = '',
  paidAt = null,
  periodStart = null,
  periodEnd = null,
  months = 1,
  reference = '',
  receiptNo = '',
  link = '',
  title = '',
  backLive = false,
  remind = true
} = {}) {
  const greeting = String(name || '').trim();
  const how = METHOD_WORDS[String(method || '').toLowerCase()] || '';
  const from = receiptDate(periodStart);
  const to = receiptDate(periodEnd);
  const due = receiptDate(nextDueDay(periodEnd));
  const what = who === 'listing'
    ? `${title ? `*${title}*` : 'Your listing'}, ${monthsWord(months)}`
    : `Agent plan, ${monthsWord(months)}`;
  const stays = who === 'listing'
    ? (backLive ? 'Your listing is back up on makaug 🙌' : 'Your listing stays live on makaug.')
    : (backLive ? 'Your profile and your properties are back up on makaug 🙌' : 'Your profile and your properties stay live on makaug.');
  // null: a line this receipt has nothing for. '': a blank line between parts.
  const lines = [
    `🎉 *Thank you${greeting ? `, ${greeting}` : ''}! Your payment is in.*`,
    '',
    "We've received and recorded your payment. Here is your receipt:",
    '',
    `🧾 *makaug receipt*${receiptNo ? ` · No. ${receiptNo}` : ''}`,
    `💰 ${ugx(amountUgx)}${how ? ` · ${how}` : ''}`,
    paidAt && receiptDate(paidAt) ? `📅 Paid on ${receiptDate(paidAt)}` : null,
    `✅ ${what}`,
    from && to ? `🗓️ Valid from *${from}* to *${to}*` : null,
    reference ? `🔖 Transaction ID: ${String(reference).trim()}` : null,
    '',
    stays,
    link ? (who === 'listing' ? `🏡 Your listing: ${link}` : `👤 Your profile: ${link}`) : null,
    '',
    due ? `Your next payment is due on *${due}*${remind ? ", and we'll remind you a few days before" : ''}.` : null,
    due ? '' : null,
    who === 'listing'
      ? 'Thank you for listing with makaug! 🏡'
      : 'Thank you for growing with makaug! Keep sending us your properties here. 🏡',
    '',
    'Phillip, makaug.com'
  ];
  return lines.filter((line) => line !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Their page: makaug.com/a/<name> for an agent, makaug.com/p/<code> for a listing. */
async function agentPageLink(db, agentId) {
  const path = await require('./agentShortLink').shortPathForAgent(db, agentId).catch(() => '');
  return `${HOST()}${path || `/agents/${agentId}`}`;
}

function listingLink(propertyId) {
  return `${HOST()}/p/${String(propertyId || '').slice(0, 8)}`;
}

function firstName(full = '') {
  const word = String(full || '').trim().split(/\s+/)[0] || '';
  return /^[A-Za-z][A-Za-z'’-]{1,30}$/.test(word) ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : '';
}

/**
 * Send the receipt for one ledger entry (revenue_entries.id). Never throws:
 * the payment is saved either way. Returns { status, ... }: 'queued' (with
 * scheduled_for in the quiet hours), or 'skipped' with a reason.
 */
async function sendPaymentReceipt(db, { entryId, backLive = false, actor = 'system', now = new Date() } = {}) {
  try {
    const entry = (await db.query(
      `SELECT id, kind, direction, amount_ugx, method, reference, paid_at, period_start, period_end,
              agent_id, property_id, payer_phone, payer_name, voided_at
         FROM revenue_entries WHERE id = $1`,
      [entryId]
    )).rows[0];
    if (!entry) return { status: 'skipped', reason: 'no_entry' };
    if (entry.voided_at || entry.direction !== 'in') return { status: 'skipped', reason: 'not_a_payment' };
    if (!['agent_subscription', 'listing_fee'].includes(entry.kind)) return { status: 'skipped', reason: 'not_a_plan_or_fee' };

    const key = `receipt:${entry.id}`;
    let to = '';
    let body = '';
    let mark;
    let kind;
    if (entry.kind === 'agent_subscription') {
      if (!entry.agent_id) return { status: 'skipped', reason: 'no_agent' };
      const agent = (await db.query(
        `SELECT id, full_name, greeting_name, phone, whatsapp, status, removed_at, billing_reminder_log
           FROM agents WHERE id = $1`,
        [entry.agent_id]
      )).rows[0];
      if (!agent) return { status: 'skipped', reason: 'no_agent' };
      if (agent.billing_reminder_log?.[key]) return { status: 'skipped', reason: 'already_sent' };
      to = String(agent.whatsapp || agent.phone || entry.payer_phone || '').replace(/\D+/g, '');
      body = buildPaymentReceipt({
        who: 'agent',
        name: agentGreetingName(agent, ''),
        amountUgx: entry.amount_ugx,
        method: entry.method,
        paidAt: entry.paid_at,
        periodStart: entry.period_start,
        periodEnd: entry.period_end,
        months: monthsBetween(entry.period_start, entry.period_end),
        reference: entry.reference,
        receiptNo: receiptNumber(entry.id),
        link: await agentPageLink(db, agent.id),
        backLive,
        remind: true
      });
      kind = 'agent_billing_paid';
      mark = (status) => db.query(
        `UPDATE agents SET billing_reminder_log = COALESCE(billing_reminder_log, '{}'::jsonb)
                || jsonb_build_object($2::text, jsonb_build_object('at', NOW()::text, 'by', $3::text, 'status', $4::text))
          WHERE id = $1`,
        [agent.id, key, actor, status]
      );
    } else {
      if (!entry.property_id) return { status: 'skipped', reason: 'no_listing' };
      const property = (await db.query(
        `SELECT id, title, lister_name, lister_phone, lister_billing_log, agent_id
           FROM properties WHERE id = $1`,
        [entry.property_id]
      )).rows[0];
      if (!property) return { status: 'skipped', reason: 'no_listing' };
      if (property.lister_billing_log?.[key]) return { status: 'skipped', reason: 'already_sent' };
      to = String(property.lister_phone || entry.payer_phone || '').replace(/\D+/g, '');
      const title = require('./publicListingCopy').stripMarkdownEmphasis
        ? require('./publicListingCopy').stripMarkdownEmphasis(String(property.title || '')).trim()
        : String(property.title || '').replace(/\*/g, '').trim();
      body = buildPaymentReceipt({
        who: 'listing',
        name: firstName(property.lister_name || entry.payer_name),
        amountUgx: entry.amount_ugx,
        method: entry.method,
        paidAt: entry.paid_at,
        periodStart: entry.period_start,
        periodEnd: entry.period_end,
        months: monthsBetween(entry.period_start, entry.period_end),
        reference: entry.reference,
        receiptNo: receiptNumber(entry.id),
        link: listingLink(property.id),
        title: title.slice(0, 80),
        backLive,
        remind: false
      });
      kind = 'lister_billing_paid';
      mark = (status) => db.query(
        `UPDATE properties SET lister_billing_log = COALESCE(lister_billing_log, '{}'::jsonb)
                || jsonb_build_object($2::text, jsonb_build_object('at', NOW()::text, 'by', $3::text, 'status', $4::text))
          WHERE id = $1`,
        [property.id, key, actor, status]
      );
    }
    if (to.length < 9) return { status: 'skipped', reason: 'no_whatsapp_number', text: body };

    const sendAt = quietHoursSendAt(now);
    const delivery = await require('./leadHandoffService').deliverWhatsapp({
      to, body, kind, leadId: null, nonce: entry.id, sendAt
    });
    await mark(delivery.status || 'unknown').catch((error) => logger.warn('Receipt sent; could not note it', { entry_id: entry.id, error: error.message }));
    return { status: delivery.status, kind, text: body, ...(sendAt ? { scheduled_for: sendAt } : {}) };
  } catch (error) {
    logger.warn('Payment receipt failed', { entry_id: entryId, error: error.message });
    return { status: 'failed', reason: error.message };
  }
}

module.exports = {
  buildPaymentReceipt,
  sendPaymentReceipt,
  quietHoursSendAt,
  receiptDate,
  receiptNumber,
  nextDueDay,
  monthsBetween,
  METHOD_WORDS
};
