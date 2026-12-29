'use strict';

/**
 * Fees run by people, remembered by the machine.
 *
 * Nothing here takes anyone down on its own. Admins press the buttons: send a
 * reminder, send the final reminder (after 7 days overdue), take the listings
 * down. What the machine does is remember: which reminders went, what was
 * hidden, and put everything back exactly as it was the moment they pay.
 *
 * "I have paid" messages become payment claims that go through three checks
 * before any money counts: the transaction ID is read (typed, or read by AI
 * from the screenshot), the wallet's own SMS shows the same ID, and Ronald or
 * Arthur confirms it.
 */

const { countableListingViewSql } = require('./analyticsEventFilter');
const logger = require('../config/logger');
const { startStaggeredInterval } = require('../utils/schedulerStagger');
const { observeJob } = require('../utils/memoryLog');
const revenue = require('./revenueService');
const { publishedPricing, ownerFreeDaysForListing } = require('../config/publishedPricing');
const { agentGreetingName } = require('./agentNameService');
const { foundOnlinePropertySql } = require('../utils/foundOnlineSql');
const { momoMerchantCode, momoMerchantName, momoWhatsappSteps, momoAfterPayingLine } = require('../config/momoMerchant');
const { stripMarkdownEmphasis } = require('./publicListingCopy');

const SITE = () => String(process.env.PUBLIC_BASE_URL || 'https://makaug.com').replace(/\/+$/, '');
let settingsCache = { at: 0, value: null };

async function getSettings(db, { fresh = false } = {}) {
  if (!fresh && settingsCache.value && Date.now() - settingsCache.at < 60_000) return settingsCache.value;
  const rows = (await db.query('SELECT key, value FROM billing_settings')).rows;
  const value = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  settingsCache = { at: Date.now(), value };
  // Who gets the owner's notices too, kept for the recipient lists that are
  // read without waiting on the database (teamNoticeCopiesService).
  try { require('./teamNoticeCopiesService').rememberNoticeCopies(value.notice_copies); } catch (_ignored) { /* kept as it was */ }
  return value;
}

async function setSetting(db, key, value, actor = 'admin') {
  const allowed = new Set(['pay_to', 'confirmers', 'agent_fee', 'lister_fee', 'lister_views_message', 'card_payments', 'agent007_staff', 'notice_copies']);
  if (!allowed.has(key)) throw revenue.httpError(400, 'Unknown setting');
  // Who else can use Agent 007 (Arthur and Ronald always can). Every line has to
  // be a name and a full WhatsApp number, or nothing is saved: a typo must not
  // quietly leave somebody out, or let the wrong number in.
  if (key === 'agent007_staff') {
    const intake = require('./whatsappEmployeeIntakeService');
    const { staff, rejected } = intake.parseAgent007Staff(value);
    if (!Array.isArray(value) || rejected.length) {
      throw revenue.httpError(400, `Agent 007: each person needs a name and a WhatsApp number with its country code${rejected.length ? ` (check: ${rejected.join(', ')})` : ''}.`);
    }
    value = staff;
  }
  // Who gets every notice the owner gets (9 Dec 2026). The same rule: a name
  // and a full WhatsApp number each, or nothing is saved.
  if (key === 'notice_copies') {
    const { staff, rejected } = require('./teamNoticeCopiesService').parseNoticeCopies(value);
    if (!Array.isArray(value) || rejected.length) {
      throw revenue.httpError(400, `Same notices as the owner: each person needs a name and a WhatsApp number with its country code${rejected.length ? ` (check: ${rejected.join(', ')})` : ''}.`);
    }
    value = staff;
  }
  await db.query(
    `INSERT INTO billing_settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [key, JSON.stringify(value), actor]
  );
  settingsCache = { at: 0, value: null };
  // Saved: they can come in from their very next message.
  if (key === 'agent007_staff') require('./whatsappEmployeeIntakeService').rememberAgent007Staff(value);
  if (key === 'notice_copies') require('./teamNoticeCopiesService').rememberNoticeCopies(value);
}

/**
 * Who else can use Agent 007, as saved in Sales & Revenue › Settings. Reading it
 * here also hands it to whatsappEmployeeIntakeService, which answers "may this
 * number come in?" without waiting on the database.
 */
async function loadAgent007Staff(db) {
  const settings = await getSettings(db);
  return require('./whatsappEmployeeIntakeService').rememberAgent007Staff(settings?.agent007_staff);
}

/**
 * Where people pay: "MTN MoMo merchant code *27248497* (MAKAUG ONLINE REAL
 * ESTATE LTD)". Since 10 Nov 2026 the merchant code is the only way we ask for
 * Mobile Money (Arthur chose "merchant code only"); 0780 863 394 stays our
 * WhatsApp, not a number to send money to. Never empty: the code has a
 * fallback in config/momoMerchant.js, so reminders always know where to send
 * people.
 */
function payToLine(settings = {}) {
  return `MTN MoMo merchant code *${momoMerchantCode()}* (${momoMerchantName(settings)})`;
}

/** The two lines every WhatsApp that asks for money carries. */
function momoHowToPay({ amountUgx = null, lister = false } = {}) {
  return [momoWhatsappSteps({ amountUgx }), momoAfterPayingLine({ lister })].join('\n');
}

/** The merchant-code card for a payment link (its amount and what it is for). */
function payLinkCardUrl(payLink = '') {
  const match = String(payLink || '').match(/\/pay\/(MK[A-Z0-9]{4,12})\b/i);
  return require('./momoMerchantCardService').momoCardUrl({ code: match ? match[1] : '' });
}

/**
 * A message that carried a payment link has gone: say so on the link. Until
 * 15 Nov 2026 reminders did not, so their links read "not sent", the person was
 * missing from King's list of people asked and gone quiet, and an agent who
 * asked "how do I pay?" after a reminder was not shown their link.
 */
async function markPayLinkSent(db, payLink = '', to = '', status = '') {
  const match = String(payLink || '').match(/\/pay\/(MK[A-Z0-9]{4,12})\b/i);
  if (!match || ['skipped', 'failed'].includes(String(status || ''))) return;
  try {
    await require('./payLinkService').recordPayLinkSent(db, { code: match[1], to, status: status || 'queued' });
  } catch (error) {
    logger.warn('Could not mark a pay link as sent', { error: error.message });
  }
}

function ugx(n) {
  return `UGX ${Math.round(Number(n || 0)).toLocaleString('en-US')}`;
}

function prettyDate(iso) {
  if (!iso) return '';
  const d = new Date(`${revenue.isoDay(iso)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function helpContact() {
  const name = String(process.env.AGENT_HELP_CONTACT_NAME || 'Ronald').trim();
  const digits = String(process.env.AGENT_HELP_CONTACT_PHONE || '+256709402189').replace(/\D+/g, '');
  const pretty = digits.length === 12 && digits.startsWith('256') ? `+256 ${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9)}` : `+${digits}`;
  return { name, digits, pretty };
}

// --- Agent messages ---------------------------------------------------------

const AGENT_MESSAGE_KINDS = ['pre_due', 'due_today', 'reminder', 'final_reminder', 'taken_down', 'reinstated', 'paid', 'rejoin', 'welcome_back'];

function payLinkLine(payLink) {
  return payLink ? `💳 Your payment page: ${payLink}` : '';
}

const PAY_LINK_KINDS = new Set(['pre_due', 'due_today', 'reminder', 'final_reminder', 'taken_down', 'views', 'rejoin']);

/** A pay link for this reminder, or '' if one cannot be made right now. */
async function payLinkFor(db, input) {
  try {
    const { createPayLink } = require('./payLinkService');
    const { url } = await createPayLink(db, input, 'billing');
    return url;
  } catch (error) {
    logger.warn('Could not attach a pay link', { error: error.message });
    return '';
  }
}

/**
 * Still inside the free trial the team gave them, and nothing paid beyond it.
 * New agents get no free days since 10 Nov 2026; this is for the agents who
 * were already on a trial then, and for any free period staff give by hand.
 */
function onFreeTrial(agent = {}) {
  if (agent.fee_offer_mode !== 'free_period' || !agent.fee_offer_until) return false;
  const until = revenue.isoDay(agent.fee_offer_until);
  const paid = revenue.isoDay(agent.paid_until);
  return Boolean(until) && (!paid || paid <= until);
}

/**
 * Already told their free days end, for an earlier end date: they have been
 * given more days since. CB.Properties was told "Your free trial on makaug
 * ends today" on 4 Dec 2026, given two more days that afternoon, and would
 * have had the very same words again on the 6th.
 */
function trialEndToldBefore(agent = {}) {
  const current = revenue.isoDay(agent.paid_until);
  const log = agent.billing_reminder_log && typeof agent.billing_reminder_log === 'object' ? agent.billing_reminder_log : {};
  return Boolean(current) && Object.keys(log).some((key) => {
    const [kind, day] = String(key).split(':');
    return (kind === 'pre_due' || kind === 'due_today') && /^\d{4}-\d{2}-\d{2}$/.test(day || '') && day < current;
  });
}

// 5 Dec 2026: nine of the eleven new agents on the morning's payment list had
// never posted a property. On their last free day each was told "To keep your
// profile and listings live, the subscription is UGX 50,000 a month", with no
// listings to keep. An agent whose page is empty is helped to their first
// property instead. Whether that message also asks for the money is the
// owner's choice: 'help_first' asks for nothing yet, 'ask_payment' asks in
// words that are true of an empty page.
const EMPTY_PAGE_TRIAL_END = 'help_first';

/** How many of an agent's properties are live, waiting for review, and ever sent; null if it cannot be told. */
async function agentPageCounts(db, agentId) {
  try {
    const result = await db.query(
      `SELECT COUNT(*) FILTER (WHERE status = 'approved')::int AS live,
              COUNT(*) FILTER (WHERE status = 'pending')::int AS waiting,
              COUNT(*)::int AS sent
         FROM properties
        WHERE agent_id = $1::uuid`,
      [agentId]
    );
    const row = result.rows && result.rows[0];
    if (!row || !Number.isFinite(Number(row.sent))) return null;
    return { live: Number(row.live) || 0, waiting: Number(row.waiting) || 0, sent: Number(row.sent) || 0 };
  } catch (error) {
    return null;
  }
}

/** Nothing on their page and nothing waiting for review. */
function pageIsEmpty(page) {
  return Boolean(page) && Number(page.live) === 0 && Number(page.waiting) === 0;
}

// Blank lines between parts, but never two in a row (a part can be empty).
function keepOneBlank(line, i, all) {
  return line !== '' || (i > 0 && all[i - 1] !== '' && i < all.length - 1);
}

/** The last free days of an agent with nothing on their page: help to the first property first. */
function emptyPageTrialEndMessage(kind, { agent = {}, fee = 0, howToPay = '', again = false, askPayment = EMPTY_PAGE_TRIAL_END === 'ask_payment' } = {}) {
  const name = agentGreetingName(agent, 'there');
  const help = helpContact();
  const when = kind === 'due_today' ? 'end *today*' : `end on *${prettyDate(agent.fee_offer_until)}*`;
  const page = again ? 'your page still has no properties on it' : 'your page has no properties on it yet';
  return [
    `Hi ${name} 👋`, '',
    `Your ${again ? 'extra ' : ''}free days on makaug ${when}, and ${page}, so let's get your first one up. It takes a minute, right here in this chat:`,
    '1️⃣ Send photos or a short video of one property.',
    '2️⃣ With them, write what it is, the area and the price.',
    "We check it and send you the link once it's live.",
    '',
    ...(askPayment
      ? [
        `To stay on makaug ${kind === 'due_today' ? 'after today' : 'after that'}, the agent plan is ${ugx(fee)} a month.`,
        howToPay, '',
        `Questions? ${help.name} on ${help.pretty}.`
      ]
      : [
        `Would a hand help? Reply *HELP* and ${help.name} from our team will get back to you.`,
        '',
        'Phillip, makaug.com'
      ])
  ].filter(keepOneBlank).join('\n');
}

/** "UGX 50,000" for a removed agent's messages. */
function longDate(iso) {
  if (!iso) return '';
  const d = new Date(`${revenue.isoDay(iso)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function countOf(n, one, many) {
  const count = Math.max(0, Math.round(Number(n) || 0));
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * An agent taken off makaug, written to kindly (24 Nov 2026). Arthur: "be kind
 * but mention that his properties were taken down but happy to have them back
 * if they want, and once reinstated all previous properties are reinstated…
 * we always need to be nice, kind and understanding." `sentThing` is what they
 * have just sent us ("plot", "property"), or '' for the notice at removal and
 * for a hello. `left` is an agent who chose to leave rather than one who had
 * not paid.
 */
// "For your first month" (15 Dec 2026): "To rejoin, pay UGX 50,000 here" was
// answered "50k for how long". The plan is monthly, and the note says so.
function rejoinMessage({ agent = {}, fee = 0, payLink = '', howToPay = '', sentThing = '', left = false, callBack = '' } = {}) {
  const name = agentGreetingName(agent, 'there');
  const thing = String(sentThing || '').trim();
  // They chose to rejoin from the welcome back (Arthur, 27 Nov 2026): Ronald
  // calls them, and the payment link comes with it.
  if (callBack) {
    return [
      `Great, ${name} 🙌 ${callBack} from our team will give you a call shortly.`,
      '',
      payLink ? `To rejoin, pay ${ugx(fee)} for your first month here: ${payLink}` : `To rejoin, pay ${ugx(fee)} for your first month:`,
      howToPay,
      '',
      "As soon as it's in, you're back on makaug: your profile and earlier listings go straight back up, and everything you've sent us while you were away goes to our team for review. I'll let you know as each one goes live.",
      '',
      'Any questions, just reply here.',
      '',
      'Phillip, MakaUG'
    ].filter(keepOneBlank).join('\n');
  }
  return [
    thing
      ? `Hi ${name}, thank you for sending this ${thing}, and for all the properties you've shared with makaug. 🙏`
      : `Hi ${name}, thank you for all the properties you've shared with makaug. 🙏`,
    '',
    left
      ? `When your agent account was closed, we took your listings down, and new ones can't go up for now. We'd be really happy to have you back whenever you're ready.`
      : `Because the monthly agent plan (${ugx(fee)}) wasn't paid, we've had to take your listings down for now${thing ? ', and new ones can\'t go up yet' : ''}. We understand things come up, and we'd be really happy to have you back whenever you're ready.`,
    '',
    payLink ? `To rejoin, pay ${ugx(fee)} for your first month here: ${payLink}` : `To rejoin, pay ${ugx(fee)} for your first month:`,
    howToPay,
    '',
    `As soon as it's in, your profile and all your previous properties go straight back up${thing ? `, and the ${thing} you've just sent goes to our team for review. You won't need to send anything again` : ''}.`,
    '',
    'Any questions, just reply here.',
    '',
    'Phillip, MakaUG'
  ].filter(keepOneBlank).join('\n');
}

/** The welcome back, once a removed agent's payment is in (approved by Arthur, 24 Nov 2026). */
function welcomeBackMessage({ agent = {}, amountUgx = 0, restored = 0, imported = 0 } = {}) {
  const name = agentGreetingName(agent, 'there');
  const until = longDate(agent.paid_until);
  const amount = Number(amountUgx) > 0 ? ` of ${ugx(amountUgx)}` : '';
  const back = Number(restored) > 0
    ? `Your profile and your ${countOf(restored, 'property', 'properties')} are back on makaug`
    : 'Your profile is back on makaug';
  const sent = Number(imported) > 0
    ? `, and the ${countOf(imported, 'property', 'properties')} you sent while you were away ${Number(imported) === 1 ? 'is' : 'are'} with our team for review. We'll let you know as soon as ${Number(imported) === 1 ? "it's" : "they're"} live.`
    : '.';
  return [
    `Welcome back, ${name}! 🎉 Your payment${amount} is in${until ? `, and your plan runs to ${until}` : ''}.`,
    '',
    `${back}${sent}`,
    '',
    'Thank you for coming back.',
    '',
    'Phillip, MakaUG'
  ].join('\n');
}

function buildAgentBillingMessage(kind, { agent = {}, settings = {}, payLink = '', extra = {} } = {}) {
  const name = agentGreetingName(agent, 'there');
  const fee = Number(settings.agent_fee?.monthly_ugx || agent.monthly_fee_ugx || publishedPricing().agent.monthly_ugx);
  const pay = payToLine(settings);
  const due = agent.paid_until ? prettyDate(agent.paid_until) : '';
  const help = helpContact();
  const howToPay = [
    pay ? momoHowToPay({ amountUgx: fee }) : '',
    payLinkLine(payLink)
  ].filter(Boolean).join('\n');
  if (onFreeTrial(agent) && (kind === 'pre_due' || kind === 'due_today')) {
    const again = trialEndToldBefore(agent);
    if (extra.emptyPage === true) return emptyPageTrialEndMessage(kind, { agent, fee, howToPay, again });
    const end = prettyDate(agent.fee_offer_until);
    const opening = again
      ? (kind === 'due_today' ? 'Your extra free days on makaug end *today*.' : `Your extra free days on makaug end on *${end}*.`)
      : (kind === 'due_today' ? 'Your free trial on makaug ends *today*.' : `Your free trial on makaug ends on *${end}*.`);
    return [
      `Hi ${name} 👋`, '',
      opening,
      `To keep your profile and listings live, the subscription is ${ugx(fee)} a month.`,
      howToPay, '',
      `Questions? ${help.name} on ${help.pretty}.`
    ].filter((l, i, all) => l !== '' || all[i - 1] !== '').join('\n');
  }
  switch (kind) {
    case 'pre_due':
      return [`Hi ${name} 👋`, '', (due ? `Your makaug agent subscription renews on *${due}*.` : `Your makaug agent subscription (${ugx(fee)} a month) is due.`), howToPay, '', 'Your profile and listings stay live without a break. Thank you for being with makaug!'].filter(keepOneBlank).join('\n');
    case 'due_today':
      return [`Hi ${name} 👋`, '', `Your makaug agent subscription (${ugx(fee)} a month) is due *today*.`, howToPay, '', 'Thank you!'].filter(keepOneBlank).join('\n');
    case 'reminder':
      return [`Hi ${name},`, '', (due ? `A reminder that your makaug subscription was due on *${due}* and we have not received it yet.` : `A reminder that your makaug subscription (${ugx(fee)} a month) is due and we have not received it yet.`), howToPay, '', `Questions? ${help.name} on ${help.pretty}.`].filter(keepOneBlank).join('\n');
    case 'final_reminder':
      return [`Hi ${name},`, '', (due ? `*Final reminder* — your makaug subscription was due on *${due}*.` : '*Final reminder* — your makaug subscription has not been paid yet.'), howToPay, '', 'If we do not receive it, your listings will be taken off makaug. Nothing is deleted — the moment you pay, everything comes back exactly as it was.', '', `Need to talk? ${help.name}: ${help.pretty}.`].filter(keepOneBlank).join('\n');
    case 'taken_down':
      return [`Hi ${name},`, '', 'Your makaug profile and listings are *paused* because the monthly subscription has not been paid.', '', 'Nothing has been deleted. As soon as you pay, everything goes back live exactly as it was.', howToPay, '', `Please call or WhatsApp *${help.name}* on *${help.pretty}* and we will help you.`].filter(keepOneBlank).join('\n');
    case 'reinstated':
      return [`✅ *Payment received — thank you, ${name}!*`, '', `Your makaug profile and all your listings are live again${agent.paid_until ? `, paid until *${prettyDate(agent.paid_until)}*` : ''}.`, '', 'Send new properties here any time, the same way as before.'].join('\n');
    case 'rejoin':
      return rejoinMessage({ agent, fee, payLink, howToPay: pay ? momoHowToPay({ amountUgx: fee }) : '', sentThing: extra.sentThing || '', left: extra.left === true, callBack: extra.callBack === true ? help.name : '' });
    case 'welcome_back':
      return welcomeBackMessage({ agent, amountUgx: extra.amountUgx, restored: extra.restored, imported: extra.imported });
    case 'paid':
      // The receipt for an agent who was never paused: "live again" would be odd.
      return [`✅ *Payment received — thank you, ${name}!*`, '', `Your makaug agent subscription is paid${agent.paid_until ? ` until *${prettyDate(agent.paid_until)}*` : ''}.`, '', 'Keep sending me properties here, the same way as before.'].join('\n');
    default:
      return '';
  }
}

async function deliver(to, body, kind, nonce, imageUrl = '') {
  const handoff = require('./leadHandoffService');
  if (imageUrl && typeof handoff.deliverWhatsappWithImage === 'function') {
    return handoff.deliverWhatsappWithImage({ to, body, imageUrl, kind, leadId: null, nonce });
  }
  return handoff.deliverWhatsapp({ to, body, kind, leadId: null, nonce });
}

async function loadAgent(db, agentId) {
  return (await db.query(
    `SELECT id, full_name, greeting_name, phone, whatsapp, status, paid_until, fee_exempt, monthly_fee_ugx,
            billing_reminder_log, billing_suspended_at, billing_snapshot, removed_at, removed_reason, removal_snapshot,
            fee_offer_mode, fee_offer_until, fee_offer_at
       FROM agents WHERE id = $1::uuid`,
    [agentId]
  )).rows[0];
}

function daysOverdue(agent, today = revenue.kampalaDate()) {
  if (!agent?.paid_until) return 0;
  const paid = revenue.isoDay(agent.paid_until);
  const diff = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${paid}T00:00:00Z`)) / 86400000;
  return Math.max(0, Math.floor(diff));
}

/** Send one of the agent billing messages, and remember that it went. */
async function sendAgentBillingMessage(db, { agentId, kind, actor = 'admin', force = false, extra = {} }) {
  if (!AGENT_MESSAGE_KINDS.includes(kind)) throw revenue.httpError(400, 'Unknown message');
  const agent = await loadAgent(db, agentId);
  if (!agent) throw revenue.httpError(404, 'Agent not found');
  const settings = await getSettings(db, { fresh: true });
  if (['pre_due', 'due_today', 'reminder', 'final_reminder'].includes(kind) && !payToLine(settings)) {
    throw revenue.httpError(409, 'Set the pay-to number and registered name first (Sales & Revenue › Settings). Reminders tell agents where to pay.');
  }
  const settingsFee = settings.agent_fee || {};
  if (kind === 'final_reminder' && !force && daysOverdue(agent) < Number(settingsFee.final_after_days_overdue || 7)) {
    throw revenue.httpError(409, `The final reminder unlocks ${Number(settingsFee.final_after_days_overdue || 7)} days after the due date (this agent is ${daysOverdue(agent)} day(s) overdue).`);
  }
  const to = String(agent.whatsapp || agent.phone || '').replace(/\D+/g, '');
  if (to.length < 9) throw revenue.httpError(400, 'This agent has no WhatsApp number');
  // The last free days of an agent with nothing on their page (5 Dec 2026).
  const trialEnd = onFreeTrial(agent) && (kind === 'pre_due' || kind === 'due_today');
  const emptyPage = trialEnd && pageIsEmpty(await agentPageCounts(db, agent.id));
  const asksForMoney = PAY_LINK_KINDS.has(kind) && !(emptyPage && EMPTY_PAGE_TRIAL_END === 'help_first');
  const payLink = asksForMoney ? await payLinkFor(db, { purpose: 'agent_subscription', agent_id: agent.id }) : '';
  const body = buildAgentBillingMessage(kind, { agent, settings, payLink, extra: emptyPage ? { ...extra, emptyPage: true } : extra });
  const periodKey = `${kind}:${agent.paid_until ? revenue.isoDay(agent.paid_until) : 'none'}`;
  // Every message that asks for money carries the merchant-code card.
  const card = asksForMoney ? payLinkCardUrl(payLink) : '';
  const delivery = await deliver(to, body, `agent_billing_${kind}`, `${agent.id}:${periodKey}:${force ? Date.now() : ''}`, card);
  await markPayLinkSent(db, payLink, to, delivery.status);
  await db.query(
    `UPDATE agents SET billing_reminder_log = COALESCE(billing_reminder_log, '{}'::jsonb) || jsonb_build_object($2::text, jsonb_build_object('at', NOW()::text, 'by', $3::text, 'status', $4::text))
      WHERE id = $1::uuid`,
    [agent.id, periodKey, actor, delivery.status || 'unknown']
  );
  return { kind, to, status: delivery.status, text: body };
}

/** Take an overdue agent's listings down. Remembered, so paying puts it all back. */
async function takeDownAgentForBilling(db, { agentId, actor = 'admin' }) {
  const client = await db.getClient();
  let agent;
  let hidden = [];
  let hiddenOffPlan = [];
  try {
    await client.query('BEGIN');
    agent = (await client.query('SELECT id, status, billing_suspended_at, fee_exempt FROM agents WHERE id = $1::uuid FOR UPDATE', [agentId])).rows[0];
    if (!agent) throw revenue.httpError(404, 'Agent not found');
    if (agent.billing_suspended_at) throw revenue.httpError(409, 'Already taken down');
    if (agent.fee_exempt) throw revenue.httpError(409, 'This agent lists for free');
    hidden = (await client.query(
      `UPDATE properties p SET status = 'hidden', updated_at = NOW()
         FROM (SELECT id, status FROM properties WHERE agent_id = $1::uuid AND status IN ('approved', 'pending') FOR UPDATE) old
        WHERE p.id = old.id
        RETURNING p.id, old.status AS previous_status`,
      [agentId]
    )).rows;
    hiddenOffPlan = (await client.query(
      `UPDATE off_plan_developments d SET status = 'archived', updated_at = NOW()
         FROM (SELECT id, status FROM off_plan_developments
                WHERE source_agent_id = $1::uuid
                  AND status IN ('published', 'pending_review', 'changes_requested') FOR UPDATE) old
        WHERE d.id = old.id
        RETURNING d.id, old.status AS previous_status`,
      [agentId]
    )).rows;
    await client.query(
      `UPDATE agents SET billing_suspended_at = NOW(), status = 'suspended',
              billing_snapshot = $2::jsonb, updated_at = NOW() WHERE id = $1::uuid`,
      [agentId, JSON.stringify({ previous_status: agent.status, listings: hidden, off_plan_developments: hiddenOffPlan, by: actor, at: new Date().toISOString() })]
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  const notice = await sendAgentBillingMessage(db, { agentId, kind: 'taken_down', actor }).catch((error) => ({ error: error.message }));
  return { listings_hidden: hidden.length, off_plan_hidden: hiddenOffPlan.length, notice };
}

/** Everything back exactly as it was. Called automatically when a payment is recorded. */
async function reinstateAgentAfterPayment(db, { agentId, actor = 'payment', notify = true, transactionClient = null, amountUgx = 0 }) {
  const agent = await loadAgent(transactionClient || db, agentId);
  // Taken off makaug for not paying, or after leaving: paying brings them
  // back (Arthur, 24 Nov 2026: "Restore automatically"). Removed for breaking
  // the rules, as a duplicate or for anything else: staff decide in King.
  if (agent?.removed_at) {
    if (!require('./agentGoodbyeService').canRejoin(agent)) return { reinstated: false, reason: 'removed' };
    return rejoinAfterPayment(db, { agent, actor, notify, transactionClient, amountUgx });
  }
  if (!agent?.billing_suspended_at) return { reinstated: false };
  const snap = agent.billing_snapshot || {};
  const client = transactionClient || await db.getClient();
  let offPlanRestored = 0;
  try {
    if (!transactionClient) await client.query('BEGIN');
    for (const item of Array.isArray(snap.listings) ? snap.listings : []) {
      await client.query(`UPDATE properties SET status = $2, updated_at = NOW() WHERE id = $1 AND status = 'hidden'`, [item.id, item.previous_status]);
    }
    for (const item of Array.isArray(snap.off_plan_developments) ? snap.off_plan_developments : []) {
      if (!item?.id || !['published', 'pending_review', 'changes_requested'].includes(item.previous_status)) continue;
      offPlanRestored += (await client.query(
        `UPDATE off_plan_developments SET status = $2, updated_at = NOW() WHERE id = $1 AND status = 'archived' RETURNING id`,
        [item.id, item.previous_status]
      )).rows.length;
    }
    await client.query(
      `UPDATE agents SET billing_suspended_at = NULL, billing_snapshot = NULL,
              status = $2, updated_at = NOW() WHERE id = $1::uuid`,
      [agentId, ['approved', 'pending'].includes(snap.previous_status) ? snap.previous_status : 'approved']
    );
    if (!transactionClient) await client.query('COMMIT');
  } catch (error) {
    if (!transactionClient) await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    if (!transactionClient) client.release();
  }
  const notice = notify
    ? await sendAgentBillingMessage(db, { agentId, kind: 'reinstated', actor, force: true }).catch((error) => ({ error: error.message }))
    : null;
  return { reinstated: true, listings_restored: (snap.listings || []).length, off_plan_restored: offPlanRestored, notice };
}

/**
 * A removed agent has paid. Their listings and login come back as they were
 * (as King's Restore does), then, once the payment is saved, the properties
 * they sent while away go to staff review, they get the welcome back, and
 * the team is told.
 */
async function rejoinAfterPayment(db, { agent, actor = 'payment', notify = true, transactionClient = null, amountUgx = 0 }) {
  const goodbye = require('./agentGoodbyeService');
  const removedAt = agent.removed_at;
  const client = transactionClient || await db.getClient();
  let restored;
  try {
    if (!transactionClient) await client.query('BEGIN');
    restored = await goodbye.restoreRemovedAgent(client, agent.id);
    if (!transactionClient) await client.query('COMMIT');
  } catch (error) {
    if (!transactionClient) await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    if (!transactionClient) client.release();
  }
  if (!restored) return { reinstated: false, reason: 'not_removed' };
  // After the payment's own transaction has been saved. The welcome back goes
  // however the payment was recorded, King included (Arthur, 24 Nov 2026).
  void notify;
  const later = () => welcomeBackAfterRejoin(db, { agentId: agent.id, removedAt, restored, actor, notify: true, amountUgx })
    .catch((error) => logger.warn('Welcome back after a rejoin failed', { agent_id: agent.id, error: error.message }));
  setTimeout(later, transactionClient ? 4000 : 0);
  return { reinstated: true, rejoined: true, listings_restored: restored.listingsRestored, off_plan_restored: restored.offPlanRestored || 0 };
}

async function welcomeBackAfterRejoin(db, { agentId, removedAt, restored = {}, actor = 'payment', notify = true, amountUgx = 0 }) {
  const goodbye = require('./agentGoodbyeService');
  const agent = await loadAgent(db, agentId);
  // Rolled back with the payment, or removed again since: nothing to say.
  if (!agent || agent.removed_at) return { skipped: 'still_removed' };
  await goodbye.unmarkFormerAgentWhatsapp({ agent }).catch(() => null);
  const imported = await goodbye.importAdvertsSentWhileAway(db, { agent, since: removedAt })
    .catch((error) => { logger.warn('Importing adverts sent while away failed', { agent_id: agentId, error: error.message }); return { imported: 0 }; });
  const message = notify
    ? await sendAgentBillingMessage(db, {
      agentId,
      kind: 'welcome_back',
      actor,
      force: true,
      extra: { amountUgx, restored: restored.listingsRestored || 0, imported: imported.imported || 0 }
    }).catch((error) => ({ error: error.message }))
    : null;
  // Nothing they sent is missed (Arthur, 27 Nov 2026): what could not be saved
  // by itself is named for the team to load from their chat.
  const notSaved = Array.isArray(imported.not_saved) ? imported.not_saved : [];
  const loose = Number(imported.loose_media || 0);
  await require('./leadDeskService').sendToTeam(db, [
    `✅ *${agent.full_name} paid and is back on makaug*`,
    `${restored.listingsRestored || 0} listing${restored.listingsRestored === 1 ? '' : 's'} back up${imported.imported ? `, and ${imported.imported} propert${imported.imported === 1 ? 'y' : 'ies'} they sent while away ${imported.imported === 1 ? 'is' : 'are'} waiting in staff review` : ''}.`,
    ...(notSaved.length ? [
      `⚠️ ${notSaved.length === 1 ? '1 advert' : `${notSaved.length} adverts`} they sent while away could not be saved by ${notSaved.length === 1 ? 'itself' : 'themselves'}. Please load ${notSaved.length === 1 ? 'it' : 'them'} from their chat:`,
      ...notSaved.slice(0, 6).map((item) => `• "${item.caption}" (${item.why})`)
    ] : []),
    loose ? `📸 ${loose === 1 ? '1 photo' : `${loose} photos`} came without a description: check their chat.` : '',
    notify ? 'They have had the welcome back on WhatsApp.' : ''
  ].filter(Boolean).join('\n'), 'agent_rejoined').catch(() => null);
  return { imported: imported.imported || 0, message };
}

/**
 * The kind message to an agent taken off makaug (24 Nov 2026): at removal for
 * not paying, and when one writes to us later. With their payment link and
 * the merchant-code card. `sentThing` is what they have just sent ("plot").
 */
async function sendRejoinMessage(db, { agentId, sentThing = '', actor = 'whatsapp', callBack = false } = {}) {
  const agent = await loadAgent(db, agentId);
  if (!agent?.removed_at) return { skipped: 'not_removed' };
  const goodbye = require('./agentGoodbyeService');
  if (!goodbye.canRejoin(agent)) return { skipped: 'not_rejoinable' };
  // One note at a time: an older one still waiting for them to write is
  // replaced, so they never get two.
  await db.query(
    `UPDATE outbound_message_queue
        SET status = 'failed', last_error = 'superseded_by_newer_rejoin_note', next_attempt_at = NOW(), updated_at = NOW()
      WHERE channel = 'whatsapp' AND status IN ('pending', 'retry')
        AND metadata->>'message_kind' = 'lead_handoff_agent_billing_rejoin'
        AND RIGHT(regexp_replace(COALESCE(user_phone, ''), '\\D', '', 'g'), 9) = ANY($1::text[])`,
    [goodbye.phoneKeys(agent)]
  ).catch(() => null);
  const result = await sendAgentBillingMessage(db, {
    agentId,
    kind: 'rejoin',
    actor,
    force: true,
    extra: { sentThing, left: goodbye.removalCode(agent) === 'cancelled', callBack: callBack === true }
  });
  await db.query(
    `UPDATE agents SET removal_snapshot = COALESCE(removal_snapshot, '{}'::jsonb) || jsonb_build_object('rejoin_sent_at', NOW()::text)
      WHERE id = $1::uuid AND removed_at IS NOT NULL`,
    [agentId]
  ).catch(() => null);
  return result;
}

/** Daily: remind agents a few days before their month ends, and on the day. */
async function runAgentFeeReminders(db) {
  const settings = await getSettings(db, { fresh: true });
  if (!payToLine(settings)) return { skipped: 'pay_to_not_set' };
  const days = Math.max(1, Number(settings.agent_fee?.remind_days_before || 3));
  const today = revenue.kampalaDate();
  const ahead = new Date(Date.parse(`${today}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
  const due = (await db.query(
    `SELECT id, paid_until, billing_reminder_log FROM agents
      WHERE status = 'approved' AND removed_at IS NULL AND billing_suspended_at IS NULL AND NOT fee_exempt
        AND paid_until IN ($1::date, $2::date)`,
    [ahead, today]
  )).rows;
  const sent = [];
  for (const row of due) {
    const paid = revenue.isoDay(row.paid_until);
    const kind = paid === today ? 'due_today' : 'pre_due';
    if (row.billing_reminder_log?.[`${kind}:${paid}`]) continue;
    try {
      const r = await sendAgentBillingMessage(db, { agentId: row.id, kind, actor: 'scheduler' });
      sent.push({ id: row.id, kind, status: r.status });
    } catch (error) {
      logger.warn('Agent fee reminder failed', { agentId: row.id, error: error.message });
    }
  }
  return { sent };
}

// --- Payment claims ---------------------------------------------------------

const PAID_WORDS = /\b(?:paid|i have paid|i've paid|have sent|sent (?:the )?(?:money|payment)|payment|transaction|txn|trans id|tid|momo|mobile money|airtel money|receipt|deposit(?:ed)?|nsasudde|nsindise|nimelipa|nimetuma)\b/i;
const ID_TOKEN = /\b(?=[A-Z0-9.]*\d)[A-Z0-9][A-Z0-9.]{7,30}\b/i;

/** The transaction ID in "Paid. ID 21234567890" or a pasted MoMo SMS, if any. */
function readReferenceFromText(text = '') {
  const clean = String(text || '').trim();
  if (!clean) return null;
  const parsed = revenue.parseMoneySms(clean, '');
  const looksLikeMoneySms = /\b(?:you have received|you have sent|new balance|financial transaction|transaction id|trans(?:action)? id|tid)\b/i.test(clean);
  if (parsed.reference && looksLikeMoneySms) return { reference: parsed.reference, amount_ugx: parsed.amount_ugx || null, source: 'sms_text' };
  if (!PAID_WORDS.test(clean)) return null;
  const tokens = clean.toUpperCase().match(new RegExp(ID_TOKEN.source, 'gi')) || [];
  // Phone numbers are not transaction IDs.
  const candidate = tokens.find((t) => !/^(?:256|0)?7\d{8}$/.test(t.replace(/\D/g, '')) && t.replace(/\D/g, '').length >= 6);
  if (!candidate) return null;
  const amount = clean.match(/(?:UGX|USH|SHS?)\s*([\d,]+)|([\d,]{5,})\s*(?:UGX|USH|SHS?)/i);
  return { reference: candidate.replace(/\.+$/, ''), amount_ugx: amount ? Number(String(amount[1] || amount[2]).replace(/,/g, '')) : null, source: 'typed' };
}

/** Who is this payment from, and what is it for? */
async function payerContext(db, phone) {
  const key = String(phone || '').replace(/\D+/g, '').slice(-9);
  if (key.length < 9) return {};
  const agent = (await db.query(
    `SELECT id, full_name, greeting_name, status, paid_until, fee_exempt, billing_suspended_at, removed_at
       FROM agents
      WHERE RIGHT(REGEXP_REPLACE(COALESCE(whatsapp, ''), '[^0-9]', '', 'g'), 9) = $1
         OR RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g'), 9) = $1
      ORDER BY (status = 'approved') DESC, updated_at DESC LIMIT 1`,
    [key]
  )).rows[0];
  if (agent) return { agent, purpose: 'agent_subscription' };
  const property = (await db.query(
    `SELECT id, title, lister_paid_until FROM properties
      WHERE agent_id IS NULL AND NOT ${foundOnlinePropertySql('properties')}
        AND RIGHT(REGEXP_REPLACE(COALESCE(lister_phone, ''), '[^0-9]', '', 'g'), 9) = $1
        AND status IN ('approved', 'pending', 'hidden')
      ORDER BY updated_at DESC LIMIT 1`,
    [key]
  )).rows[0];
  if (property) return { property, purpose: 'listing_fee' };
  return {};
}

/** Is this person someone we are waiting on for money? (So their photos are worth reading as receipts.) */
async function expectingPaymentFrom(db, phone) {
  const ctx = await payerContext(db, phone);
  if (ctx.agent) {
    const a = ctx.agent;
    if (a.fee_exempt) return null;
    if (a.billing_suspended_at || a.status === 'pending') return ctx;
    // Taken off makaug for not paying (or after leaving): their payment is
    // how they come back (24 Nov 2026).
    if (a.removed_at) return ctx;
    const overdue = daysOverdue(a) > 0;
    const soon = a.paid_until && revenue.isoDay(a.paid_until) <= new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
    return overdue || soon ? ctx : null;
  }
  if (ctx.property) return ctx;
  return null;
}

/** The open payment link sent to this number, if any (newest first). */
async function openLinkForPhone(db, phone) {
  const key = String(phone || '').replace(/\D+/g, '').slice(-9);
  if (key.length < 9) return null;
  return (await db.query(
    `SELECT * FROM pay_links
      WHERE status = 'open' AND created_at > NOW() - INTERVAL '60 days'
        AND (RIGHT(REGEXP_REPLACE(COALESCE(payer_phone, ''), '[^0-9]', '', 'g'), 9) = $1
          OR RIGHT(REGEXP_REPLACE(COALESCE(sent_to, ''), '[^0-9]', '', 'g'), 9) = $1)
      ORDER BY COALESCE(sent_at, created_at) DESC LIMIT 1`,
    [key]
  )).rows[0] || null;
}

async function createClaim(db, { phone, payerName = null, businessName = null, reference = null, amountUgx = null, receiptUrl = null, message = '', aiReading = null, source = 'whatsapp' }) {
  const ctx = await payerContext(db, phone);
  // The payment link this is most likely for: theirs, by agent or listing, or the one sent to this number.
  const link = (ctx.agent || ctx.property
    ? (await db.query(
      `SELECT * FROM pay_links WHERE status = 'open' AND (($1::uuid IS NOT NULL AND agent_id = $1::uuid) OR ($2::uuid IS NOT NULL AND property_id = $2::uuid))
        ORDER BY COALESCE(sent_at, created_at) DESC LIMIT 1`,
      [ctx.agent?.id || null, ctx.property?.id || null]
    ).catch(() => ({ rows: [] }))).rows[0]
    : null) || await openLinkForPhone(db, phone).catch(() => null);
  const purpose = ctx.purpose || link?.purpose || 'other';
  const business = String(businessName || '').replace(/\s+/g, ' ').trim().slice(0, 120) || null;
  // One claim per payment: "paid", then a screenshot, then the ID is one
  // claim filled in, not three for the team to untangle.
  const open = (await db.query(
    `SELECT * FROM payment_claims
      WHERE status = 'pending' AND created_at > NOW() - INTERVAL '7 days'
        AND (($1::uuid IS NOT NULL AND agent_id = $1::uuid) OR ($2::uuid IS NOT NULL AND property_id = $2::uuid)
             OR ($3::uuid IS NOT NULL AND pay_link_id = $3::uuid))
      ORDER BY created_at DESC LIMIT 1`,
    [ctx.agent?.id || null, ctx.property?.id || null, link?.id || null]
  ).catch(() => ({ rows: [] }))).rows[0];
  let claim;
  if (open && (!reference || !open.reference || String(open.reference).toLowerCase() === String(reference).toLowerCase())) {
    claim = (await db.query(
      `UPDATE payment_claims
          SET reference = COALESCE(reference, $2), business_name = COALESCE($3, business_name), receipt_url = COALESCE(receipt_url, $4),
              amount_ugx = COALESCE(amount_ugx, $5), message = LEFT(COALESCE(message, '') || E'\n' || $6, 1000)
        WHERE id = $1 RETURNING *`,
      [open.id, reference, business, receiptUrl, amountUgx, String(message || '').slice(0, 500)]
    )).rows[0] || open;
  } else {
    claim = (await db.query(
      `INSERT INTO payment_claims (source, payer_phone, payer_name, business_name, paid_from_phone, agent_id, property_id, purpose, reference, amount_ugx,
                                   receipt_url, message, ai_reading, pay_link_id)
       VALUES ($1,$2,$3,$4,$2,$5::uuid,$6::uuid,$7,$8,$9,$10,$11,$12::jsonb,$13::uuid) RETURNING *`,
      [source, String(phone || '').replace(/\D+/g, '') || null, payerName || ctx.agent?.full_name || business || null, business, ctx.agent?.id || null,
        ctx.property?.id || null, purpose, reference, amountUgx || (link ? Number(link.amount_ugx) : null), receiptUrl, String(message || '').slice(0, 1000),
        aiReading ? JSON.stringify(aiReading) : null, link?.id || null]
    )).rows[0];
    if (link?.id) await db.query('UPDATE pay_links SET claim_id = $2, updated_at = NOW() WHERE id = $1 AND claim_id IS NULL', [link.id, claim.id]).catch(() => null);
  }
  const matched = await matchClaimToSms(db, claim);
  const updated = Boolean(open && claim.id === open.id);
  // Tell the team about a new claim, or one the SMS has only just matched —
  // not again for "paid" followed by a screenshot of the same payment.
  const news = !updated || (Boolean(matched?.sms_id) && !open?.sms_id);
  return { claim: matched || claim, ctx, link, updated, news };
}

// "I have paid", "Paid — Kato Homes", "payment done": somebody telling us they
// paid, with no transaction ID. Merchant payments ask for no reference, so
// their business name (whatever follows) and their number are what we match on.
const PAID_STATEMENT = /^\s*(?:(?:hi|hello|hey|mwebale|thanks?|thank\s+you|ok(?:ay)?|sir|boss|good\s+(?:morning|afternoon|evening))[\s,.!]+)*(?:(?:i|we)\s+(?:have\s+|'ve\s+|just\s+|already\s+)*(?:paid|sent\s+(?:the\s+)?(?:money|payment))|paid|payment\s+(?:is\s+)?(?:done|made|sent|complete(?:d)?)|done\s+paying|nsasudde|nimelipa|nimetuma)\b(.*)$/is;
const NOT_A_PAYMENT = /\b(?:not|haven'?t|havent|didn'?t|didnt|yet|will|going\s+to|how|when|where|can\s+i|should|before|tomorrow|later|soon)\b|\?/i;

function readPaidStatement(text = '') {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean || clean.length > 160) return null;
  const match = clean.match(PAID_STATEMENT);
  if (!match || NOT_A_PAYMENT.test(clean)) return null;
  const rest = String(match[1] || '')
    .replace(/\b(?:via|with|by|on|using|through|to)\s+(?:mtn\s+)?(?:momo(?:\s*pay)?|mobile\s+money|merchant(?:\s+code)?|the\s+(?:merchant\s+)?code)\b/gi, ' ')
    .replace(/\b(?:merchant\s+code|code)\s*:?\s*\d+/gi, ' ')
    .replace(/(?:ugx|ushs?|shs?)\s*[\d,.]+|[\d,.]{4,}\s*(?:ugx|ushs?|shs?)?|\b\d+\s*months?\b/gi, ' ')
    .replace(/\b(?:business\s+name|my\s+name|name|for|the|subscription|my|is|it|already|now|today|thanks?|thank\s+you|boss|sir|madam|and|from)\b\s*:?/gi, ' ')
    .replace(/[^A-Za-z0-9&.'\- ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[-.\s]+|[-.\s]+$/g, '');
  const businessName = /[A-Za-z]{2,}/.test(rest) && rest.length <= 60 ? rest : null;
  return { business_name: businessName };
}

/**
 * Check 2 of 3: does the wallet's own SMS show this payment? By the
 * transaction ID they typed; failing that, by the number they paid from (or
 * their makaug number) and the amount, or their name and the exact amount
 * (services/paymentMatchService.js). The SMS amount is what arrived, so it is
 * what counts.
 */
async function matchClaimToSms(db, claim) {
  if (!claim?.id || claim.sms_id) return claim;
  if (claim.reference) {
    const sms = (await db.query(
      `SELECT id, amount_ugx FROM money_sms_inbox WHERE LOWER(reference) = LOWER($1) ORDER BY received_at DESC LIMIT 1`,
      [claim.reference]
    )).rows[0];
    if (sms) {
      return (await db.query(
        `UPDATE payment_claims SET sms_id = $2, sms_matched_at = NOW(), amount_ugx = COALESCE($3, amount_ugx), match_how = 'reference' WHERE id = $1 RETURNING *`,
        [claim.id, sms.id, sms.amount_ugx]
      )).rows[0];
    }
  }
  const broad = await require('./paymentMatchService').matchClaimToRecentSms(db, claim).catch((error) => {
    logger.warn('Claim to SMS matching failed', { claimId: claim.id, error: error.message });
    return null;
  });
  return broad || claim;
}

/** When a money SMS arrives, see whether someone already said they paid: by ID, else by number or name. */
async function matchSmsToClaims(db, smsRow) {
  if (!smsRow?.id) return [];
  const byReference = smsRow.reference ? (await db.query(
    `UPDATE payment_claims SET sms_id = $2, sms_matched_at = NOW(), amount_ugx = COALESCE($3, amount_ugx), match_how = 'reference'
      WHERE LOWER(reference) = LOWER($1) AND sms_id IS NULL AND status = 'pending' RETURNING *`,
    [smsRow.reference, smsRow.id, smsRow.amount_ugx]
  )).rows : [];
  if (byReference.length) return byReference;
  const broad = await require('./paymentMatchService').matchSmsToWaitingClaims(db, smsRow).catch((error) => {
    logger.warn('SMS to claim matching failed', { smsId: smsRow.id, error: error.message });
    return null;
  });
  return broad?.claim ? [broad.claim] : [];
}

// Where a claim came from, in the ledger note.
const CLAIM_SOURCE_NOTE = {
  momo_sms: "Found in the merchant line's MoMo SMS",
  pay_link: 'Claimed on the payment page',
  whatsapp: 'Confirmed from a WhatsApp payment claim',
  calling_screen: 'Claimed on the calling screen',
  calling_sms_proof: 'Payment SMS screenshot uploaded on the calling screen'
};

/** Check 3 of 3: Ronald or Arthur confirms. Only now does the money count. */
async function confirmClaim(db, { claimId, actor, method, accountKey, amountUgx, amountOriginal, fxRate, note }) {
  const claim = (await db.query('SELECT * FROM payment_claims WHERE id = $1::uuid', [claimId])).rows[0];
  if (!claim) throw revenue.httpError(404, 'Claim not found');
  if (claim.status !== 'pending') throw revenue.httpError(409, `This claim is already ${claim.status}`);
  // The wallet SMS knows which line the money reached and its transaction ID.
  const sms = claim.sms_id
    ? (await db.query('SELECT account_key, reference, amount_ugx FROM money_sms_inbox WHERE id = $1', [claim.sms_id]).catch(() => ({ rows: [] }))).rows[0]
    : null;
  const smsMethod = sms ? require('./paymentMatchService').methodForAccount(sms.account_key) : '';
  // A payment SMS screenshot from the calling screen knows its network.
  const proofMethod = !sms && claim.source === 'calling_sms_proof'
    ? await require('./paymentSmsProof').methodForClaim(claim.id).catch(() => '')
    : '';
  const payment = {
    amount: amountUgx || claim.amount_ugx,
    amount_original: amountOriginal || undefined,
    fx_rate_ugx: fxRate || undefined,
    method: method || smsMethod || proofMethod || (claim.sms_id ? 'mtn_momo' : ''),
    account_key: accountKey || undefined,
    reference: claim.reference || sms?.reference || null,
    receipt_url: claim.receipt_url,
    note: [note, `${CLAIM_SOURCE_NOTE[claim.source] || 'Confirmed from a WhatsApp payment claim'}${claim.sms_id && claim.source !== 'momo_sms' ? ' (matched to the wallet SMS)' : ''}`].filter(Boolean).join(' · '),
    payer_phone: claim.payer_phone,
    payer_name: claim.payer_name
  };
  let result;
  if (claim.purpose === 'agent_subscription' && claim.agent_id) {
    const agent = await loadAgent(db, claim.agent_id);
    result = await revenue.recordAgentPayment(db, { agent, payment, actor });
    if (agent.billing_suspended_at || agent.removed_at) result.reinstatement = await reinstateAgentAfterPayment(db, { agentId: agent.id, actor, amountUgx: payment.amount_ugx || payment.amount });
    else if (String(agent.status || '').toLowerCase() === 'pending') {
      result.pendingAgent = await require('./payLinkService').pendingAgentPaid(db, agent, { how: 'mobile money', amountUgx: payment.amount }).catch(() => null);
    }
  } else if (claim.purpose === 'listing_fee' && claim.property_id) {
    result = await recordListingPayment(db, { propertyId: claim.property_id, payment, actor });
  } else if (claim.purpose === 'short_term_fee' && claim.st_listing_id) {
    result = await require('./payLinkService').recordShortTermPayment(db, { stListingId: claim.st_listing_id, payment, actor });
  } else if (claim.purpose === 'hosted_payment' && claim.pay_link_id) {
    const link = (await db.query('SELECT payment_id FROM pay_links WHERE id = $1', [claim.pay_link_id])).rows[0];
    result = await require('./payLinkService').recordHostedPayment(db, { paymentId: link?.payment_id, payment, actor });
  } else {
    result = { entry: await revenue.recordEntry(db, { ...payment, direction: 'in', kind: 'other_income' }, actor) };
  }
  // Three checks done: mark the ledger entry verified by the confirmer.
  await db.query(
    `UPDATE revenue_entries SET verified_status = 'verified', verified_by = $2, verified_at = NOW(),
            verification_source = CASE WHEN $3::boolean THEN 'sms_match+confirmed' ELSE 'confirmed' END, claim_id = $4
      WHERE id = $1`,
    [result.entry.id, actor, Boolean(claim.sms_id), claim.id]
  );
  await db.query(
    `UPDATE payment_claims SET status = 'confirmed', decided_by = $2, decided_at = NOW(), decision_note = $3, entry_id = $4 WHERE id = $1`,
    [claim.id, actor, note || null, result.entry.id]
  );
  if (claim.pay_link_id) await require('./payLinkService').closeLinkForClaim(db, claim.id, result.entry.id).catch(() => null);
  return { claim_id: claim.id, ...result };
}

/** The team's "💰 Payment recorded" note (King and WhatsApp confirms alike). */
function notifyTeamOfPayment(db, { entry, agentName = '', actor = 'admin', periodEnd = null } = {}) {
  if (!entry) return;
  setImmediate(async () => {
    try {
      const desk = require('./leadDeskService');
      const method = revenue.METHODS[entry.method]?.label || entry.method;
      const body = [
        `${entry.direction === 'out' ? '💸 *Money out recorded*' : '💰 *Payment recorded*'}${agentName ? ` — ${agentName}` : ''}`,
        `UGX ${Number(entry.amount_ugx).toLocaleString('en-US')} · ${method} → ${entry.account_key}`,
        entry.reference ? `Transaction ID: ${entry.reference}` : 'No transaction ID (cash)',
        periodEnd ? `Paid until ${periodEnd}` : '',
        entry.note ? `Note: ${entry.note}` : '',
        `Recorded by ${actor} · ${entry.verified_status === 'verified' ? '✅ matched to the MoMo SMS' : '⏳ not yet matched to a statement or SMS'}`
      ].filter(Boolean).join('\n');
      if (typeof desk.sendToTeam === 'function') await desk.sendToTeam(db, body, 'revenue_entry_recorded');
    } catch (error) {
      logger.warn('Payment recorded team notice failed', { error: error.message });
    }
  });
}

/**
 * Everything that follows a confirmed claim, wherever it was confirmed: the
 * payer's receipt, the team note, and (outside King, which writes its own) the
 * audit line.
 */
async function afterClaimConfirmed(db, { claimId, result = {}, actor = 'admin', audit = false } = {}) {
  const entry = result.entry || null;
  let receipt = null;
  try {
    if (entry && !result.reinstatement && entry.kind === 'listing_fee' && entry.property_id) {
      // The receipt, with the days it covers and the listing's link (6 Dec 2026).
      receipt = await require('./paymentReceiptService').sendPaymentReceipt(db, { entryId: entry.id, backLive: Boolean(result.back_live), actor });
    } else if (result.pendingAgent?.pending) {
      // A new agent who has paid but is not approved yet was already told
      // "payment received, finishing your checks" — not "live again".
      receipt = { status: 'pending_agent_told' };
    } else if (['short_term_fee', 'advertising', 'listing_boost', 'other_income'].includes(entry?.kind)) {
      const link = (await db.query(
        'SELECT l.* FROM pay_links l JOIN payment_claims c ON c.pay_link_id = l.id WHERE c.id = $1::uuid', [claimId]
      ).catch(() => ({ rows: [] }))).rows[0];
      if (link) receipt = await require('./payLinkService').notifyPaid(db, link, result);
    } else if (entry?.agent_id && !result.reinstatement?.reinstated) {
      // Not taken down, just paid: thank them, with the receipt (6 Dec 2026).
      receipt = await require('./paymentReceiptService').sendPaymentReceipt(db, { entryId: entry.id, actor });
    } else if (result.reinstatement?.reinstated) {
      receipt = result.reinstatement.notice || { status: 'reinstated' };
    }
  } catch (error) {
    logger.warn('Payment receipt failed', { claimId, error: error.message });
  }
  notifyTeamOfPayment(db, { entry, agentName: entry?.payer_name || '', actor, periodEnd: result.period_end });
  if (audit) {
    await db.query(
      `INSERT INTO audit_logs (actor_id, action, details) VALUES ($1, 'payment_claim_confirmed', $2::jsonb)`,
      [actor, JSON.stringify({ claim_id: claimId, entry_id: entry?.id || null, via: 'whatsapp' })]
    ).catch(() => null);
  }
  const status = String(receipt?.status || '');
  return { receipt, receipt_sent: ['sent', 'queued', 'simulated', 'reinstated', 'pending_agent_told'].includes(status) };
}

async function rejectClaim(db, { claimId, actor, note }) {
  const updated = (await db.query(
    `UPDATE payment_claims SET status = 'rejected', decided_by = $2, decided_at = NOW(), decision_note = $3
      WHERE id = $1::uuid AND status = 'pending' RETURNING *`,
    [claimId, actor, note || null]
  )).rows[0];
  if (!updated) throw revenue.httpError(404, 'No pending claim with that id');
  return updated;
}

// --- Private listers --------------------------------------------------------

async function recordListingPayment(db, { propertyId, payment, actor }) {
  const settings = await getSettings(db);
  const fee = Number(settings.lister_fee?.monthly_ugx || publishedPricing().owner_listing.monthly_ugx);
  const property = (await db.query('SELECT id, title, lister_paid_until, lister_billing_suspended_at, extra_fields FROM properties WHERE id = $1::uuid', [propertyId])).rows[0];
  if (!property) throw revenue.httpError(404, 'Listing not found');
  const entry = revenue.normalizeEntry(payment);
  const months = Math.max(1, Math.floor(entry.amount_ugx / fee));
  if (entry.amount_ugx < fee) throw revenue.httpError(400, `A month is ${ugx(fee)}; ${ugx(entry.amount_ugx)} is less than that.`);
  const today = revenue.kampalaDate();
  const current = property.lister_paid_until ? revenue.isoDay(property.lister_paid_until) : '';
  const start = current && current >= today ? new Date(Date.parse(`${current}T00:00:00Z`) + 86400000).toISOString().slice(0, 10) : today;
  const end = new Date(Date.parse(`${revenue.addMonths(start, months)}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  const row = (await db.query(
    `INSERT INTO revenue_entries (direction, kind, amount_ugx, account_key, method, reference, paid_at, period_start, period_end,
                                  payer_name, payer_phone, note, receipt_url, recorded_by, property_id,
                                  currency, amount_original, fx_rate_ugx)
     VALUES ('in', 'listing_fee', $1, $2, $3, $4, $5::timestamptz, $6::date, $7::date, $8, $9, $10, $11, $12, $13::uuid, $14, $15, $16) RETURNING *`,
    [entry.amount_ugx, entry.account_key, entry.method, entry.reference, entry.paid_at, start, end,
      entry.payer_name, entry.payer_phone, entry.note, entry.receipt_url, actor, propertyId,
      entry.currency || 'UGX', entry.amount_original ?? null, entry.fx_rate_ugx ?? null]
  ).catch((error) => {
    if (String(error.code) === '23505') throw revenue.httpError(409, `Transaction ID ${entry.reference} has already been recorded. One receipt can only be used once.`);
    throw error;
  })).rows[0];
  await db.query(
    `UPDATE properties
        SET lister_paid_until = $2::date,
            status = CASE WHEN lister_billing_suspended_at IS NOT NULL AND status = 'hidden'
                          THEN COALESCE(NULLIF(extra_fields->>'billing_previous_status', ''), 'approved') ELSE status END,
            lister_billing_suspended_at = NULL,
            updated_at = NOW()
      WHERE id = $1::uuid`,
    [propertyId, end]
  );
  try {
    await require('./payLinkService').closeOpenPayLinksForPayment(db, {
      propertyId, entryId: row.id, method: entry.method
    });
  } catch (error) {
    // The ledger and paid-until date already stand; the link can be closed by hand.
  }
  // Taken down for the fee and back up with this payment: the receipt says so.
  return { entry: row, months, period_start: start, period_end: end, back_live: Boolean(property.lister_billing_suspended_at) };
}

// --- Private listers: pay from approval. Listings live before 10 Nov 2026 keep their 7 free days. ---

async function listingStats(db, propertyId) {
  const r = (await db.query(
    `SELECT COUNT(*) FILTER (WHERE event_name = 'property_open' AND ${countableListingViewSql('analytics_events')})::int AS views,
            COUNT(DISTINCT client_id) FILTER (WHERE event_name = 'property_open' AND ${countableListingViewSql('analytics_events')})::int AS visitors,
            COUNT(*) FILTER (WHERE event_name ILIKE '%whatsapp%')::int AS whatsapp_clicks,
            COUNT(*) FILTER (WHERE event_name ILIKE '%share%')::int AS shares
       FROM analytics_events
      WHERE payload->>'property_id' = $1::text`,
    [String(propertyId)]
  ).catch(() => ({ rows: [{}] }))).rows[0] || {};
  return { views: Number(r.views || 0), visitors: Number(r.visitors || 0), whatsapp_clicks: Number(r.whatsapp_clicks || 0), shares: Number(r.shares || 0) };
}

function listerFreeUntil(property = {}) {
  const freeDays = ownerFreeDaysForListing(property);
  const start = new Date(property.reviewed_at || property.created_at || Date.now());
  if (freeDays <= 0) {
    return new Date(start.getTime() + 3 * 3600 * 1000 - 86400000).toISOString().slice(0, 10);
  }
  return new Date(start.getTime() + (freeDays - 1) * 86400000 + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

function fillTemplate(template = '', values = {}) {
  return String(template || '').replace(/\{(\w+)\}/g, (_m, key) => (values[key] ?? ''));
}

const LISTER_MESSAGE_KINDS = ['views', 'reminder', 'final_reminder', 'taken_down', 'reinstated'];

async function buildListerMessage(db, kind, property, settings, payLink = '') {
  const name = String(property.lister_name || '').trim().split(/\s+/)[0] || 'there';
  const fee = Number(settings.lister_fee?.monthly_ugx || publishedPricing().owner_listing.monthly_ugx);
  const pay = payToLine(settings);
  const link = `${SITE()}/property/${property.id}`;
  // Stars from a pasted advert would print as "***title***" in a WhatsApp message.
  const title = plainListingTitle(property.title) || 'property';
  const freeUntil = prettyDate(listerFreeUntil(property, settings));
  const paidUntil = property.lister_paid_until ? prettyDate(property.lister_paid_until) : '';
  const help = helpContact();
  const howToPay = [
    pay ? `To keep it live for a month it is *${ugx(fee)}*.` : '',
    pay ? momoHowToPay({ amountUgx: fee, lister: true }) : '',
    payLinkLine(payLink)
  ].filter(Boolean).join('\n');
  if (kind === 'views') {
    const stats = await listingStats(db, property.id);
    const template = settings.lister_views_message?.text || '';
    const filled = fillTemplate(template, {
      name,
      property: title,
      views: stats.visitors || stats.views,
      shares_line: stats.whatsapp_clicks ? `, and ${stats.whatsapp_clicks} tapped to WhatsApp you` : '',
      free_until: freeUntil,
      monthly_fee: Number(fee).toLocaleString('en-US'),
      pay_to: pay || '(payment details to follow)',
      merchant_code: momoMerchantCode(),
      how_to_pay: momoHowToPay({ amountUgx: fee, lister: true }),
      link,
      pay_link: payLink
    });
    return payLink && !template.includes('{pay_link}') ? `${filled}\n\n${payLinkLine(payLink)}` : filled;
  }
  if (kind === 'reminder') {
    if (ownerFreeDaysForListing(property) <= 0) {
      return [`Hi ${name},`, '', `The monthly fee for *${title}* on makaug is due.`, howToPay, '', `See it: ${link}`].filter((l) => l !== '').join('\n');
    }
    return [`Hi ${name},`, '', `Your free week for *${title}* on makaug has ended${paidUntil ? '' : ` (it ended on ${freeUntil})`}.`, howToPay, '', `See it: ${link}`].filter((l) => l !== '').join('\n');
  }
  if (kind === 'final_reminder') {
    return [`Hi ${name},`, '', `*Final reminder* — *${title}* will be taken off makaug unless the ${ugx(fee)} monthly fee is paid.`, howToPay, '', 'Nothing is deleted: pay any time and it goes straight back up.', `Questions: ${help.name} on ${help.pretty}.`].filter((l) => l !== '').join('\n');
  }
  if (kind === 'taken_down') {
    return [`Hi ${name},`, '', `*${title}* is now off makaug because the monthly fee was not paid. Nothing has been deleted.`, howToPay, '', `Want it back up? Pay, or call ${help.name} on ${help.pretty}.`].filter((l) => l !== '').join('\n');
  }
  if (kind === 'reinstated') {
    return [`✅ *Payment received — thank you, ${name}!*`, '', `*${title}* is live on makaug${paidUntil ? ` until *${paidUntil}*` : ''}.`, link].join('\n');
  }
  return '';
}

async function sendListerBillingMessage(db, { propertyId, kind, actor = 'admin', textOverride = '' }) {
  if (!LISTER_MESSAGE_KINDS.includes(kind)) throw revenue.httpError(400, 'Unknown message');
  const property = (await db.query(
    `SELECT id, title, lister_name, lister_phone, status, created_at, reviewed_at, lister_paid_until, lister_billing_log, agent_id,
            ${foundOnlinePropertySql('properties')} AS found_online
       FROM properties WHERE id = $1::uuid`, [propertyId])).rows[0];
  if (!property) throw revenue.httpError(404, 'Listing not found');
  if (property.agent_id) throw revenue.httpError(409, 'This listing belongs to an agent — use the agent fee instead');
  if (property.found_online) throw revenue.httpError(409, 'Found-online listings are free — nobody is charged for them');
  const settings = await getSettings(db, { fresh: true });
  if (['views', 'reminder', 'final_reminder'].includes(kind) && !payToLine(settings)) {
    throw revenue.httpError(409, 'Set the pay-to number and registered name first (Sales & Revenue › Settings).');
  }
  const to = String(property.lister_phone || '').replace(/\D+/g, '');
  if (to.length < 9) throw revenue.httpError(400, 'This listing has no WhatsApp number');
  const payLink = !String(textOverride || '').trim() && PAY_LINK_KINDS.has(kind)
    ? await payLinkFor(db, { purpose: 'listing_fee', property_id: property.id })
    : '';
  const body = String(textOverride || '').trim() || await buildListerMessage(db, kind, property, settings, payLink);
  const card = PAY_LINK_KINDS.has(kind) ? payLinkCardUrl(payLink) : '';
  const delivery = await deliver(to, body, `lister_billing_${kind}`, `${property.id}:${kind}:${Date.now()}`, card);
  await markPayLinkSent(db, payLink, to, delivery.status);
  await db.query(
    `UPDATE properties SET lister_billing_log = COALESCE(lister_billing_log, '{}'::jsonb) || jsonb_build_object($2::text, jsonb_build_object('at', NOW()::text, 'by', $3::text, 'status', $4::text))
      WHERE id = $1::uuid`,
    [property.id, kind, actor, delivery.status || 'unknown']
  );
  return { kind, to, status: delivery.status, text: body };
}

async function takeDownListingForBilling(db, { propertyId, actor = 'admin' }) {
  const updated = (await db.query(
    `UPDATE properties
        SET extra_fields = COALESCE(extra_fields, '{}'::jsonb) || jsonb_build_object('billing_previous_status', status, 'billing_taken_down_by', $2::text),
            status = 'hidden', lister_billing_suspended_at = NOW(), updated_at = NOW()
      WHERE id = $1::uuid AND agent_id IS NULL AND status IN ('approved', 'pending') AND lister_billing_suspended_at IS NULL
      RETURNING id`,
    [propertyId, actor]
  )).rows[0];
  if (!updated) throw revenue.httpError(409, 'Not a live private listing (or already taken down)');
  const notice = await sendListerBillingMessage(db, { propertyId, kind: 'taken_down', actor }).catch((error) => ({ error: error.message }));
  return { taken_down: true, notice };
}

// --- Who a private listing belongs to, in words a person can act on ---------------

const GENERIC_OWNER_NAMES = /^(?:private\s+(?:lister|owner|seller|landlord)|owner|lister|landlord|seller|n\/?a|none|-+)$/i;

/** A title as a person would say it: no **stars** from a pasted advert, no stray bars. */
function plainListingTitle(value = '') {
  const text = stripMarkdownEmphasis(String(value || ''))
    .replace(/\s*\|\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:.\-–—]+|[\s,;:\-–—]+$/g, '')
    .trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

/** The last nine digits of a phone number: how one person's listings are told apart from another's. */
function phoneTail(value = '') {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : '';
}

/** website · whatsapp · team · '' : how the listing reached makaug. */
function listedHow(row = {}) {
  const via = `${row.listed_via || ''} ${row.source || ''}`.toLowerCase();
  if (/whatsapp/.test(via)) return 'whatsapp';
  if (/website|web_form|broker_dashboard/.test(via)) return 'website';
  if (/admin|staff|employee|field_agent|agent_007/.test(via)) return 'team';
  return '';
}

/**
 * The name to call them by. The website form does not always store one on the
 * listing ("Private owner" for a month, Oct 2026), but the person signed in to
 * list, so their account has it. A display name they chose for the public page
 * comes last, and never the stock "Private lister".
 */
function ownerNameFor(row = {}, accountName = '') {
  const candidates = [row.lister_name, accountName, row.public_display_name]
    .map((value) => String(value || '').replace(/\s+/g, ' ').trim())
    .filter((value) => value && !GENERIC_OWNER_NAMES.test(value));
  if (!candidates.length) return '';
  const name = candidates[0];
  // A name typed in capitals on a sign-up form reads better as a name: "MARY NAMULI" becomes "Mary Namuli".
  return name === name.toUpperCase() && /[A-Z]{2}/.test(name)
    ? name.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (m) => m.toUpperCase())
    : name;
}

/** Private listings that are in a free week (went live before 10 Nov 2026), due, paid or taken down. */
async function listerBillingRows(db) {
  const settings = await getSettings(db);
  const start = String(settings.lister_fee?.start_date || '2026-10-05');
  const rows = (await db.query(
    `SELECT id, title, lister_name, lister_phone, status, created_at, reviewed_at, lister_paid_until, lister_billing_log, lister_billing_suspended_at,
            inquiry_reference, source, listed_via, listing_type, property_type, district, area, price, lister_email,
            extra_fields->>'public_display_name' AS public_display_name,
            COALESCE(extra_fields->>'owner_confirmed', extra_fields->>'land_owner_confirmed') AS owner_confirmed,
            extra_fields->'verify'->>'contact_preference' AS contact_preference
       FROM properties
      WHERE agent_id IS NULL AND NOT ${foundOnlinePropertySql('properties')}
        AND status IN ('approved', 'hidden') AND created_at >= $1::date
        AND (status = 'approved' OR lister_billing_suspended_at IS NOT NULL)
      ORDER BY created_at DESC LIMIT 300`,
    [start]
  )).rows;

  // The account each nameless listing was made from, for its owner's name.
  const nameless = rows.filter((p) => !ownerNameFor(p));
  const accountNames = new Map();
  if (nameless.length) {
    const emails = [...new Set(nameless.map((p) => String(p.lister_email || '').trim().toLowerCase()).filter(Boolean))];
    const tails = [...new Set(nameless.map((p) => phoneTail(p.lister_phone)).filter(Boolean))];
    const accounts = (await db.query(
      `SELECT LOWER(COALESCE(email, '')) AS email,
              RIGHT(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 9) AS phone_tail,
              NULLIF(TRIM(CONCAT_WS(' ', first_name, last_name)), '') AS name
         FROM users
        WHERE (LOWER(COALESCE(email, '')) = ANY($1::text[]) AND COALESCE(email, '') <> '')
           OR RIGHT(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 9) = ANY($2::text[])
        ORDER BY created_at ASC`,
      [emails, tails]
    ).catch(() => ({ rows: [] }))).rows;
    for (const account of accounts) {
      if (!account.name) continue;
      if (account.email && !accountNames.has(`e:${account.email}`)) accountNames.set(`e:${account.email}`, account.name);
      if (account.phone_tail && !accountNames.has(`p:${account.phone_tail}`)) accountNames.set(`p:${account.phone_tail}`, account.name);
    }
  }

  const today = revenue.kampalaDate();
  const out = rows.map((p) => {
    const freeUntil = listerFreeUntil(p, settings);
    const paid = p.lister_paid_until ? revenue.isoDay(p.lister_paid_until) : '';
    let state;
    if (p.lister_billing_suspended_at) state = 'taken_down';
    else if (paid && paid >= today) state = 'paid';
    else if (!paid && freeUntil >= today) state = 'free_week';
    else state = 'due';
    const until = paid || freeUntil;
    const daysOver = until < today ? Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${until}T00:00:00Z`)) / 86400000) : 0;
    const email = String(p.lister_email || '').trim().toLowerCase();
    const tail = phoneTail(p.lister_phone);
    const { lister_email: _email, ...rest } = p;
    return {
      ...rest,
      free_days: ownerFreeDaysForListing(p),
      free_until: freeUntil,
      lister_paid_until: paid || null,
      billing_state: state,
      days_overdue: daysOver,
      // Who, what and how, for the people who have to chase it (King and Agent 007 option 7).
      owner_name: ownerNameFor(p, accountNames.get(`e:${email}`) || accountNames.get(`p:${tail}`) || ''),
      owner_key: tail || (email ? `e:${email}` : `id:${p.id}`),
      has_email: Boolean(email),
      plain_title: plainListingTitle(p.title),
      listed_how: listedHow(p),
      says_they_are: /agent|broker/i.test(String(p.owner_confirmed || '')) ? 'agent' : '',
      prefers_calls: /^(?:phone|call)/i.test(String(p.contact_preference || '')),
      listing_url: `${SITE()}/property/${p.id}`,
      duplicate_of: null,
      duplicate_ref: null
    };
  });

  // The same plot sent in twice by the same person (the form was submitted twice,
  // eight minutes apart, on 12 Oct 2026, and both went live). The first one in is the
  // listing; a later copy owes nothing of its own and is flagged so someone takes it down.
  const firstSeen = new Map();
  for (const row of [...out].sort((a, b) => new Date(a.created_at) - new Date(b.created_at))) {
    if (!row.plain_title) continue;
    const key = [row.owner_key, row.plain_title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), Number(row.price || 0)].join('|');
    const first = firstSeen.get(key);
    if (first) {
      row.duplicate_of = first.id;
      row.duplicate_ref = first.inquiry_reference || null;
    } else {
      firstSeen.set(key, row);
    }
  }
  return out;
}

/**
 * Daily: the day-3 "this many people saw your property" message. It goes in a
 * free week (listings live before 10 Nov 2026) or, with no free days, to a
 * listing that has not been paid for yet; for those it is also the reminder
 * (the payment link already went with "your listing is live").
 */
function wantsViewsMessage(p = {}) {
  if (p.lister_billing_log?.views) return false;
  if (p.billing_state === 'free_week') return true;
  return p.billing_state === 'due' && Number(p.free_days) === 0 && !p.lister_paid_until;
}

async function runListerViewsMessages(db) {
  const settings = await getSettings(db, { fresh: true });
  if (!payToLine(settings)) return { skipped: 'pay_to_not_set' };
  const day = Math.max(1, Number(settings.lister_fee?.views_message_day || 3));
  const rows = await listerBillingRows(db);
  const sent = [];
  for (const p of rows) {
    // A second copy of a listing is not billed, and its owner has had this message for the first.
    if (p.duplicate_of) continue;
    if (!wantsViewsMessage(p)) continue;
    const ageDays = Math.floor((Date.now() - new Date(p.reviewed_at || p.created_at).getTime()) / 86400000);
    if (ageDays < day - 1) continue;
    try {
      const r = await sendListerBillingMessage(db, { propertyId: p.id, kind: 'views', actor: 'scheduler' });
      sent.push({ id: p.id, status: r.status });
    } catch (error) {
      logger.warn('Lister views message failed', { propertyId: p.id, error: error.message });
    }
  }
  return { sent };
}

/**
 * Daily: when a private listing's free week has just ended, send the
 * reminder with its pay link — once. A listing with no free week that has
 * never paid was asked when it went live and again on day 3 (the views
 * message), so it is left to the team from there; one whose paid month has run
 * out gets this reminder. Taking a listing down stays a person's call.
 */
async function runListerDueReminders(db) {
  const settings = await getSettings(db, { fresh: true });
  if (!payToLine(settings)) return { skipped: 'pay_to_not_set' };
  const rows = await listerBillingRows(db);
  const sent = [];
  for (const p of rows) {
    if (p.duplicate_of) continue;
    if (p.billing_state !== 'due' || p.lister_billing_log?.reminder || Number(p.days_overdue) > 2) continue;
    if (Number(p.free_days) === 0 && !p.lister_paid_until) continue;
    try {
      const r = await sendListerBillingMessage(db, { propertyId: p.id, kind: 'reminder', actor: 'scheduler' });
      sent.push({ id: p.id, status: r.status });
    } catch (error) {
      logger.warn('Lister due reminder failed', { propertyId: p.id, error: error.message });
    }
  }
  return { sent };
}

// --- New agents' first payment ----------------------------------------------
// Until 10 Nov 2026 a new agent was approved with a free period
// (fee_offer_mode = 'free_period'). Their paid_until is the last free day, so
// the ordinary reminder, overdue, final-reminder and take-down loop applies
// unchanged. A payment moves paid_until past the trial end, and that is what
// "closed" means here. Agents already on a trial then keep it to its end date.
//
// Since 10 Nov 2026 there is no free trial: a new agent approved without a
// payment gets the payment link with the welcome pack (fee_offer_mode =
// 'pay_later') and owes from that day until a payment lands. Both kinds are on
// one list, so the team chases one list (UNPAID / TRIALS on WhatsApp, and the
// daily digest).

const FIRST_PAYMENT_TRACKED_FROM = '2026-11-10';

function trialState(row, today = revenue.kampalaDate(), remindDays = 3) {
  const until = revenue.isoDay(row.fee_offer_until);
  const paid = revenue.isoDay(row.paid_until);
  if (row.billing_suspended_at) return 'taken_down';
  if (row.fee_offer_mode === 'pay_later') return paid ? 'paid' : 'unpaid';
  if (paid && until && paid > until) return 'paid';
  const left = Math.round((Date.parse(`${until}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  if (left < 0) return 'overdue';
  if (left <= remindDays) return 'ending_soon';
  return 'on_trial';
}

async function listAgentTrials(db, { includeClosed = false } = {}) {
  const settings = await getSettings(db).catch(() => ({}));
  const remindDays = Math.max(1, Number(settings.agent_fee?.remind_days_before || 3));
  const today = revenue.kampalaDate();
  const rows = (await db.query(
    `SELECT id, full_name, phone, whatsapp, status, paid_until, fee_exempt, fee_offer_mode, fee_offer_until, fee_offer_at, fee_offer_by,
            fee_offer_reason, billing_suspended_at, billing_reminder_log
       FROM agents
      WHERE removed_at IS NULL AND NOT COALESCE(fee_exempt, false)
        AND (fee_offer_mode = 'free_period'
          OR (fee_offer_mode = 'pay_later' AND fee_offer_at >= $1::date))
      ORDER BY COALESCE(fee_offer_until, fee_offer_at::date) ASC, full_name ASC
      LIMIT 300`,
    [FIRST_PAYMENT_TRACKED_FROM]
  )).rows;
  // 22 Nov 2026: the digest said "payment link sent" for five new agents whose
  // payment link, welcome and how-to were all still in the queue: they had
  // never written to the makaug number, which only writes to people who have.
  const linkWaiting = new Set();
  try {
    const held = await db.query(
      `SELECT DISTINCT RIGHT(regexp_replace(COALESCE(user_phone, ''), '\\D', '', 'g'), 9) AS tail
         FROM outbound_message_queue
        WHERE channel = 'whatsapp'
          AND status IN ('pending', 'retry')
          AND COALESCE(metadata->>'message_kind', '') IN ('agent_fee_link_on_approval', 'agent_pay_link_staff_sent')`
    );
    for (const r of held.rows || []) if (r.tail) linkWaiting.add(String(r.tail));
  } catch (error) { /* the tracker still works without it */ }
  const termsSigned = new Map();
  try {
    const signed = await db.query(`SELECT details->>'agent_id' AS agent_id, MIN(created_at) AS at FROM audit_logs WHERE action = 'agent_terms_accepted' GROUP BY 1`);
    for (const r of signed.rows || []) termsSigned.set(String(r.agent_id), r.at);
  } catch (error) { /* the tracker still works without it */ }
  // 5 Dec 2026: nine of the eleven agents the team was asked to chase for
  // money that morning had never posted a property. Each line now says what
  // is on their page, so the team helps an empty page first.
  const pages = new Map();
  let pagesKnown = false;
  try {
    const ids = rows.map((row) => String(row.id || '')).filter(Boolean);
    if (ids.length) {
      const counted = await db.query(
        `SELECT agent_id::text AS agent_id,
                COUNT(*) FILTER (WHERE status = 'approved')::int AS live,
                COUNT(*) FILTER (WHERE status = 'pending')::int AS waiting,
                COUNT(*)::int AS sent
           FROM properties
          WHERE agent_id = ANY($1::uuid[])
          GROUP BY 1`,
        [ids]
      );
      for (const r of counted.rows || []) pages.set(String(r.agent_id), { live: Number(r.live) || 0, waiting: Number(r.waiting) || 0, sent: Number(r.sent) || 0 });
      pagesKnown = true;
    }
  } catch (error) { /* the tracker still works without it */ }
  const out = rows.map((row) => {
    const payNow = row.fee_offer_mode === 'pay_later';
    const started = row.fee_offer_at ? revenue.kampalaDate(new Date(row.fee_offer_at)) : '';
    // No free days: the "end" is the day they were approved, and the first
    // payment was due that day.
    const ends = payNow ? started : revenue.isoDay(row.fee_offer_until);
    const state = trialState(row, today, remindDays);
    return {
      id: row.id,
      name: row.full_name,
      phone: row.whatsapp || row.phone,
      kind: payNow ? 'no_free_days' : 'free_trial',
      signed_up_by: row.fee_offer_by || '',
      started,
      ends,
      first_payment_due: ends ? (payNow ? ends : revenue.addDays(ends, 1)) : '',
      remind_on: ends && !payNow ? revenue.addDays(ends, -remindDays) : '',
      days_left: Math.round((Date.parse(`${ends}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000),
      paid_until: revenue.isoDay(row.paid_until),
      pay_link_waiting: linkWaiting.has(String(row.whatsapp || row.phone || '').replace(/\D/g, '').slice(-9)),
      terms_accepted_at: termsSigned.get(String(row.id)) || null,
      page: pagesKnown ? (pages.get(String(row.id)) || { live: 0, waiting: 0, sent: 0 }) : null,
      state,
      closed: state === 'paid'
    };
  });
  return includeClosed ? out : out.filter((row) => !row.closed);
}

/** What is on the agent's page, for the team: " · nothing posted yet", " · 4 live". */
function pageNote(page) {
  if (!page) return '';
  if (Number(page.live) > 0) return ` · ${page.live} live`;
  if (Number(page.waiting) > 0) return ` · ${page.waiting} waiting for review`;
  if (Number(page.sent) > 0) return ' · nothing live yet';
  return ' · nothing posted yet';
}

const TRIAL_STATE_LABEL = {
  unpaid: '❗ not paid yet',
  on_trial: 'on free trial',
  ending_soon: 'trial ending soon',
  overdue: '❗ unpaid after trial',
  taken_down: '⛔ paused (unpaid)',
  paid: '✅ paid'
};

function daysAgo(n) {
  const days = Math.abs(Number(n) || 0);
  return days === 0 ? 'today' : `${days} day${days === 1 ? '' : 's'} ago`;
}

function formatTrialLine(row) {
  const left = row.days_left;
  let when;
  if (row.kind === 'no_free_days' || row.state === 'unpaid') {
    when = `approved ${prettyDate(row.started || row.ends)} (${daysAgo(left)}), ${row.pay_link_waiting
      ? 'payment link NOT delivered: they have not written to the makaug number, so it is waiting'
      : 'payment link sent'}`;
  } else if (row.state === 'overdue' || row.state === 'taken_down') {
    when = `ended ${prettyDate(row.ends)} (${Math.abs(left)} day${Math.abs(left) === 1 ? '' : 's'} ago)`;
  } else {
    when = `ends ${prettyDate(row.ends)} (${left} day${left === 1 ? '' : 's'} left)`;
  }
  const terms = row.terms_accepted_at ? '' : ' · terms not signed yet';
  return `• *${row.name}* ${row.phone ? `(${row.phone})` : ''} — ${TRIAL_STATE_LABEL[row.state] || row.state}, ${when}${pageNote(row.page)}${terms}`;
}

function buildTrialDigest(rows = []) {
  // A new agent approved today has only just had the payment link; they are
  // counted, not chased.
  const fresh = rows.filter((row) => row.state === 'unpaid' && Number(row.days_left) === 0);
  const unpaid = rows.filter((row) => row.state === 'unpaid' && Number(row.days_left) !== 0);
  const urgent = rows.filter((row) => ['overdue', 'taken_down', 'ending_soon'].includes(row.state)).concat(unpaid);
  if (!urgent.length) return '';
  const lines = ['📋 *New agents — payment follow-ups*', ''];
  const group = (title, list) => { if (list.length) lines.push(`*${title}*`, ...list.map(formatTrialLine), ''); };
  group('New agents who have not paid yet — chase today', unpaid);
  group('Unpaid after the trial — chase today', urgent.filter((row) => ['overdue', 'taken_down'].includes(row.state)));
  group('Trial ending in the next few days', urgent.filter((row) => row.state === 'ending_soon'));
  const empty = urgent.filter((row) => row.page && Number(row.page.sent) === 0).length;
  if (empty) {
    lines.push(`📭 ${empty === urgent.length ? (empty === 1 ? 'This agent has' : `All ${empty} have`) : `${empty} of these ${urgent.length} ${empty === 1 ? 'has' : 'have'}`} not posted a single property yet. Help them post their first one (a call works best) before asking them to pay.`);
  }
  if (fresh.length) lines.push(`${fresh.length} new agent${fresh.length === 1 ? '' : 's'} approved today ${fresh.length === 1 ? 'has' : 'have'} the payment link already.`);
  const notDelivered = rows.filter((row) => row.pay_link_waiting && ['unpaid', 'overdue', 'taken_down', 'ending_soon'].includes(row.state)).length;
  if (notDelivered) {
    lines.push(`${notDelivered} payment link${notDelivered === 1 ? ' is' : 's are'} waiting for the agent to write to the makaug number first, and ${notDelivered === 1 ? 'it is' : 'they are'} dropped after 7 days. Send them this from your phone to tap and send: ${require('./filmLinkService').helloLink()}`);
  }
  const waiting = rows.filter((row) => row.state === 'on_trial').length;
  if (waiting) lines.push(`${waiting} more agent${waiting === 1 ? ' is' : 's are'} still comfortably inside the free period.`);
  lines.push('Reply *UNPAID* any time for the full list. A payment closes the loop and I will tell you here.');
  return lines.join('\n').trim();
}

/** Daily, to the team: who is about to end, and who has not paid. */
const TRIAL_DIGEST_DAY_KEY = 'trial_digest_last_sent_day';

/**
 * Claim today's digest in the database. The in-memory day guard in the
 * scheduler resets on every deploy, and on a busy morning (26 Oct 2026: a
 * dozen restarts after 09:00) the team got the same digest once per boot.
 * One row in billing_settings makes the claim survive restarts and, with
 * the conditional update, only one of two overlapping instances wins it.
 */
async function claimTrialDigestDay(db, day = revenue.kampalaDate()) {
  // Sent today already by a process that predates this marker (or by a
  // forced run)? The notifications log is the record of truth.
  const logged = await db.query(
    `SELECT 1 FROM notifications
      WHERE type = 'agent_trial_follow_up' AND status = 'sent'
        AND created_at >= ($1::date::timestamp - INTERVAL '3 hours')
      LIMIT 1`,
    [day]
  ).catch(() => ({ rowCount: 0 }));
  if (logged.rowCount) return false;
  const r = await db.query(
    `INSERT INTO billing_settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, 'scheduler', NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()
       WHERE billing_settings.value IS DISTINCT FROM EXCLUDED.value
     RETURNING key`,
    [TRIAL_DIGEST_DAY_KEY, JSON.stringify(day)]
  );
  settingsCache = { at: 0, value: null };
  return r.rowCount > 0;
}

async function runTrialDigest(db, { force = false } = {}) {
  const rows = await listAgentTrials(db);
  const body = buildTrialDigest(rows);
  if (!body) return { sent: false, reason: 'nothing_to_follow_up' };
  const desk = require('./leadDeskService');
  if (typeof desk.sendToTeam !== 'function') return { sent: false, reason: 'no_team_channel' };
  if (!force && !(await claimTrialDigestDay(db))) return { sent: false, reason: 'already_sent_today' };
  const results = await desk.sendToTeam(db, body, 'agent_trial_follow_up', { extraRecipients: await trialDigestTeamPhones(db) });
  return { sent: true, agents: rows.length, recipients: results.map((r) => r.to) };
}

/**
 * The free-trial follow-ups are chased by the people who confirm payments
 * (Sales & Revenue › Settings), so they get the digest as well as the lead-desk
 * alert numbers. Ronald asked for it on 29 Oct 2026; before that only the
 * alert numbers (Arthur) saw it, though he could already reply TRIALS.
 */
async function trialDigestTeamPhones(db) {
  const settings = await getSettings(db).catch(() => ({}));
  const confirmers = Array.isArray(settings?.confirmers) ? settings.confirmers : [];
  return confirmers
    .map((c) => String((c && typeof c === 'object' ? c.phone : c) || '').trim())
    .filter((phone) => phone.replace(/\D+/g, '').length >= 9);
}

let billingTimer = null;
let lastBillingRunDay = '';
let billingRunning = false;
function startBillingScheduler(db) {
  if (billingTimer || !process.env.DATABASE_URL || process.env.BILLING_SCHEDULER_ENABLED === 'false') return;
  // Who is on the team besides Arthur and Ronald, in hand from the start: a
  // notice sent before the first WhatsApp message arrives still reaches them.
  loadAgent007Staff(db).catch(() => null);
  const tick = async () => {
    if (billingRunning) return { skipped: true, reason: 'already_running' };
    const now = new Date(Date.now() + 3 * 3600 * 1000);
    const day = now.toISOString().slice(0, 10);
    if (now.getUTCHours() < 9 || lastBillingRunDay === day) return;
    lastBillingRunDay = day;
    billingRunning = true;
    try {
      const agents = await runAgentFeeReminders(db);
      const trials = await runTrialDigest(db).catch((error) => ({ error: error.message }));
      const listers = await runListerViewsMessages(db);
      const listersDue = await runListerDueReminders(db);
      // A sold listing's 7 days with the SOLD badge are up: its lister is told.
      const soldOff = await require('./ownerListingCommandService').runSoldOffNotices(db).catch((error) => ({ error: error.message }));
      logger.info('Billing reminders run', { agents, trials, listers, listersDue, soldOff });
    } catch (error) {
      logger.warn('Billing reminders failed', { error: error.message });
    } finally {
      billingRunning = false;
    }
  };
  // Each run is 20 minutes after the last, counted from its own boot delay, so it
  // never lands in the same second as pay_link and lead_desk (7 Dec 2026).
  billingTimer = startStaggeredInterval('billing', () => observeJob('billing', tick), 20 * 60_000);
}

module.exports = {
  loadAgent007Staff,
  AGENT_MESSAGE_KINDS,
  getSettings,
  setSetting,
  payToLine,
  momoHowToPay,
  payLinkCardUrl,
  buildAgentBillingMessage,
  sendAgentBillingMessage,
  takeDownAgentForBilling,
  reinstateAgentAfterPayment,
  rejoinAfterPayment,
  welcomeBackAfterRejoin,
  sendRejoinMessage,
  rejoinMessage,
  welcomeBackMessage,
  runAgentFeeReminders,
  onFreeTrial,
  trialEndToldBefore,
  EMPTY_PAGE_TRIAL_END,
  emptyPageTrialEndMessage,
  agentPageCounts,
  pageIsEmpty,
  pageNote,
  trialState,
  listAgentTrials,
  FIRST_PAYMENT_TRACKED_FROM,
  buildTrialDigest,
  claimTrialDigestDay,
  TRIAL_DIGEST_DAY_KEY,
  formatTrialLine,
  runTrialDigest,
  trialDigestTeamPhones,
  daysOverdue,
  helpContact,
  readReferenceFromText,
  readPaidStatement,
  openLinkForPhone,
  payerContext,
  expectingPaymentFrom,
  createClaim,
  matchClaimToSms,
  matchSmsToClaims,
  confirmClaim,
  afterClaimConfirmed,
  notifyTeamOfPayment,
  rejectClaim,
  recordListingPayment,
  listingStats,
  listerFreeUntil,
  wantsViewsMessage,
  fillTemplate,
  LISTER_MESSAGE_KINDS,
  buildListerMessage,
  sendListerBillingMessage,
  markPayLinkSent,
  takeDownListingForBilling,
  listerBillingRows,
  plainListingTitle,
  ownerNameFor,
  runListerViewsMessages,
  runListerDueReminders,
  startBillingScheduler,
  ugx,
  prettyDate,
  SITE
};
