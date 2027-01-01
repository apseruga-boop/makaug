const crypto = require('crypto');

const logger = require('../config/logger');
const { sendSupportEmail, getSupportEmail, getSupportPhone } = require('./emailService');
const { isPriceOnApplication } = require('../utils/listingPriceQuality');
const { stripMarkdownEmphasis } = require('./publicListingCopy');
const { isPointInUganda } = require('./locationSearchService');
const { areaCentreForUnpinnedListing } = require('./listingCoordinateRepairService');
const { normalizeUgPhoneForWhatsApp, sendWhatsAppText } = require('./whatsappNotificationService');

/**
 * Getting the "your listing is live" message to actually arrive.
 *
 * This message has been written since the day listings could be approved, and
 * it has never reached anybody. It went out through sendWhatsAppText, which is
 * the Meta/Twilio provider path — and neither provider is configured on this
 * deployment:
 *
 *   {"sent":false,"reason":"no_whatsapp_provider_configured",
 *    "meta":{"reason":"meta_whatsapp_not_configured"},
 *    "twilio":{"reason":"twilio_whatsapp_not_configured"}}
 *
 * Every WhatsApp message makaug really sends goes through the WAHA bridge
 * outbox. The lead handoff learned this; listing moderation never did, so the
 * one moment an agent most wants to hear from us — their property going live —
 * has been silently dropped every time. The provider is still tried first, so
 * nothing changes for a deployment that has one configured.
 */
function whatsappBridge() {
  return require('./whatsappWebBridgeService');
}

/**
 * 27 Dec 2026, 22:16 in Kampala: an agent was told "Your property is live" a
 * quarter of an hour into the night, because the listing was approved then.
 * A go-live notice approved between 22:00 and 07:00 in Kampala goes at 07:00
 * (28 Dec 2026). LISTING_NOTICE_QUIET_HOURS=off sends it at once; under test
 * it is off unless a test turns it on.
 */
function kampalaMorningIfNight(now = new Date(), env = process.env) {
  const flag = String(env.LISTING_NOTICE_QUIET_HOURS || '').trim().toLowerCase();
  if (['off', 'false', '0', 'no'].includes(flag)) return null;
  if (!['on', 'true', '1', 'yes'].includes(flag) && (env.NODE_TEST_CONTEXT || String(env.NODE_ENV || '').toLowerCase() === 'test')) return null;
  const kampala = new Date(new Date(now).getTime() + 3 * 3600000);
  const hour = kampala.getUTCHours();
  if (hour >= 7 && hour < 22) return null;
  const morning = new Date(Date.UTC(kampala.getUTCFullYear(), kampala.getUTCMonth(), kampala.getUTCDate(), 4, 0, 0));
  if (hour >= 22) morning.setUTCDate(morning.getUTCDate() + 1);
  return morning;
}

/*
 * `group`: an agent's listing approved or turned down. The first goes at once;
 * the ones after it go together a few minutes later (listingNoticeGroups, 1
 * Jan 2027). `turnedDown` is what the grouped message says of this one.
 */
async function deliverListingWhatsapp({ to, body, kind = 'listing_status', listingId = null, imageUrl = '', group = false, turnedDown = null }) {
  const recipient = normalizeUgPhoneForWhatsApp(to);
  if (!recipient || recipient.length < 9) return { sent: false, reason: 'invalid_phone' };
  try {
    const bridge = whatsappBridge();
    const mode = bridge.getWhatsappDeliveryMode();
    if (mode !== 'test' && (mode === 'web_bridge' || bridge.isWhatsappWebBridgeEnabled())) {
      const morning = /^status_(?:approved|rejected)/.test(String(kind || '')) ? kampalaMorningIfNight() : null;
      const together = group && !imageUrl ? (morning || await require('./listingNoticeGroups').noticeGroupTime(recipient)) : null;
      const later = morning || together;
      const queued = await bridge.queueWhatsappWebBridgeMessage({
        recipient,
        text: body,
        ...(imageUrl ? { mediaUrl: imageUrl, mediaType: 'image' } : {}),
        source: 'whatsapp_runtime',
        actorId: 'listing_moderation',
        ...(later ? { sendAt: later.toISOString() } : {}),
        metadata: {
          message_kind: `listing_${kind}`,
          listing_id: listingId,
          reply_dedupe_key: `listing_${kind}:${listingId || 'none'}`,
          ...(together ? { notice_group_at: together.toISOString() } : {}),
          ...(turnedDown ? { turned_down_parts: [turnedDown] } : {}),
          ...(morning ? { held_for_kampala_morning: true } : {})
        }
      });
      return { sent: true, queued: true, provider: 'whatsapp_web_bridge', id: queued?.id || null, ...(later ? { held_until: later.toISOString() } : {}) };
    }
  } catch (error) {
    // Fall through to the provider rather than losing the message outright.
    return { sent: false, reason: 'bridge_queue_failed', error: error.message || 'queue_failed' };
  }
  // A picture is only sent on the bridge; its text already went in the message.
  if (imageUrl) return { sent: false, reason: 'image_needs_bridge' };
  return sendWhatsAppText({ to: recipient, body });
}

const REVIEW_CHECKS = [
  { key: 'required_listing_fields', label: 'Required listing fields complete' },
  { key: 'contact_details_verified', label: 'Phone/email details verified' },
  { key: 'identity_number_supplied', label: 'ID number supplied' },
  { key: 'identity_number_format', label: 'ID number format looks valid' },
  { key: 'identity_document_available', label: 'National ID photo preview available' },
  { key: 'identity_number_not_reused', label: 'ID number not reused by another contact', overrideable: true },
  { key: 'previous_lister_checked', label: 'Previous lister history checked', overrideable: true },
  { key: 'makaug_duplicate_checked', label: 'Not duplicated on makaug', overrideable: true },
  { key: 'image_count_checked', label: 'Required property photos present' },
  { key: 'image_quality_checked', label: 'Photo manifest and URLs look usable' },
  { key: 'location_verified', label: 'Location details and map pin present' },
  { key: 'pricing_checked', label: 'Price present for listing type' },
  { key: 'otp_verified', label: 'OTP verification completed' },
  { key: 'terms_accepted', label: 'Verification declarations accepted' },
  { key: 'external_duplicate_checked', label: 'External duplicate scan status', overrideable: true },
  { key: 'not_a_vehicle', label: 'A property, not a car, motorbike, aircraft or boat', overrideable: true }
];

const REQUIRED_REVIEW_CHECK_KEYS = REVIEW_CHECKS.map((item) => item.key);

const STAFF_SOURCED_OWNER_CHECKLIST_NOTE = 'staff-sourced: owner checklist waived';
const STAFF_SOURCED_OWNER_CHECK_KEYS = [
  'contact_details_verified',
  'identity_number_supplied',
  'identity_number_format',
  'identity_document_available',
  'identity_number_not_reused',
  'image_count_checked',
  'image_quality_checked',
  'otp_verified',
  'terms_accepted'
];

function isWhatsappEmployeeIntakeListing(listing = {}) {
  const extra = listing?.extra_fields && typeof listing.extra_fields === 'object' ? listing.extra_fields : {};
  const source = String(listing?.source || extra.source || extra.intake_source || '').trim().toLowerCase();
  return source === 'whatsapp_employee_intake';
}

function waiveStaffSourcedOwnerChecks(checks = []) {
  return checks.map((item) => {
    if (!STAFF_SOURCED_OWNER_CHECK_KEYS.includes(item.key)) return item;
    return {
      ...item,
      status: 'pass',
      blocking: false,
      message: `${STAFF_SOURCED_OWNER_CHECKLIST_NOTE}.`
    };
  });
}

function createOwnerEditToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function hashOwnerEditToken(token) {
  return crypto
    .createHash('sha256')
    .update(String(token || ''), 'utf8')
    .digest('hex');
}

function isOwnerEditTokenValid(token, hash) {
  const tokenHash = hashOwnerEditToken(token);
  const expected = Buffer.from(String(hash || ''), 'hex');
  const actual = Buffer.from(tokenHash, 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function ownerEditTokenExpiry() {
  const days = Math.max(parseInt(process.env.LISTING_OWNER_EDIT_TOKEN_DAYS || '30', 10), 1);
  return new Date(Date.now() + (days * 24 * 60 * 60 * 1000));
}

function getSiteBaseUrl() {
  return String(
    process.env.PUBLIC_SITE_URL
      || process.env.PUBLIC_BASE_URL
      || process.env.APP_BASE_URL
      || process.env.BASE_URL
      || 'https://makaug.com'
  ).replace(/\/+$/, '');
}

function getListingReference(listing = {}) {
  return listing.inquiry_reference || listing.reference || listing.id || '-';
}

function getPublicListingUrl(listing = {}) {
  return `${getSiteBaseUrl()}/property/${encodeURIComponent(listing.id || '')}`;
}

function getOwnerPreviewUrl(listing = {}, token = '') {
  const params = new URLSearchParams({
    listing: String(listing.id || ''),
    token: String(token || '')
  });
  return `${getSiteBaseUrl()}/?listing_preview=1&${params.toString()}`;
}

function getWhatsAppShareUrl(listing = {}) {
  const text = [
    `${listing.title || 'makaug property listing'}`,
    getPublicListingUrl(listing)
  ].filter(Boolean).join('\n');
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

function getSocialShareLinks(listing = {}) {
  const publicUrl = getPublicListingUrl(listing);
  const title = listing.title || 'makaug property listing';
  const text = `${title}\n${publicUrl}`;
  return {
    live: publicUrl,
    whatsapp: getWhatsAppShareUrl(listing),
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(publicUrl)}`,
    x: `https://twitter.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(publicUrl)}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(publicUrl)}`,
    youtube_caption: text
  };
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function listingLocationLabel(listing = {}) {
  return [listing.area, listing.district].map((item) => String(item || '').trim()).filter(Boolean).join(', ');
}

function formatUgandaDateTime(value) {
  const date = value ? new Date(value) : new Date();
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const parts = new Intl.DateTimeFormat('en-UG', {
    timeZone: 'Africa/Kampala',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  }).formatToParts(safeDate).reduce((acc, part) => {
    acc[part.type] = part.value;
    return acc;
  }, {});
  return `${parts.day} ${parts.month} ${parts.year}, ${parts.hour}:${parts.minute} ${String(parts.dayPeriod || '').toUpperCase()}`.trim();
}

function formatListingPrice(listing = {}) {
  const rawPrice = Number(listing.price || 0);
  if (!Number.isFinite(rawPrice) || rawPrice <= 0) return 'Price on application';
  const currencyRaw = String(listing.currency || listing.price_currency || 'UGX').trim().toUpperCase();
  const currencyLabel = ['UGX', 'USH', 'UG SHS', 'UGANDA SHILLINGS'].includes(currencyRaw) ? 'USh' : (listing.currency || 'USh');
  const amount = new Intl.NumberFormat('en-UG', { maximumFractionDigits: 0 }).format(Math.round(rawPrice));
  const period = String(listing.price_period || '').trim();
  const per = period && period !== 'once' ? `/${period}` : '';
  // Priced in dollars, it is told in dollars (4 Dec 2026: an agent's "Asking
  // Price: USD 900,000" was announced live as "USh 3,420,000,000"). The
  // shillings it is listed at follow, as the site shows them.
  const extra = listing.extra_fields && typeof listing.extra_fields === 'object' ? listing.extra_fields : {};
  const originalCurrency = String(extra.price_original_currency || '').trim().toUpperCase();
  const original = Number(extra.price_original || 0);
  if (/^[A-Z]{3}$/.test(originalCurrency) && !['UGX', 'USH'].includes(originalCurrency) && Number.isFinite(original) && original > 0) {
    const originalAmount = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.round(original));
    return `${originalCurrency} ${originalAmount}${per} (about ${currencyLabel} ${amount})`;
  }
  return `${currencyLabel} ${amount}${per}`;
}

function emailWordmarkHtml() {
  return `
    <div style="font-size:28px;font-weight:900;letter-spacing:.2px;line-height:1;">
      <span style="color:#ffffff;">makaug</span><span style="color:#d9a441;">.com</span>
    </div>
    <div style="margin-top:7px;color:#cde7d0;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;">Uganda Property</div>`;
}

function emailFooterHtml() {
  const supportEmail = getSupportEmail();
  const supportPhone = getSupportPhone();
  const whatsappUrl = `https://wa.me/${String(supportPhone).replace(/\D/g, '') || '256780863394'}`;
  return `
    <tr>
      <td style="background:#f8faf7;border-top:1px solid #e5efe2;padding:18px 28px;color:#6b7280;font-size:12px;line-height:1.6;">
        <div style="font-size:18px;font-weight:900;letter-spacing:.2px;line-height:1;margin-bottom:5px;"><span style="color:#0f3d2e;">makaug</span><span style="color:#d9a441;">.com</span></div>
        Uganda Property<br>
        WhatsApp <a href="${escapeHtml(whatsappUrl)}" style="color:#166534;font-weight:700;text-decoration:none;">${escapeHtml(supportPhone)}</a> &middot;
        <a href="mailto:${escapeHtml(supportEmail)}" style="color:#166534;font-weight:700;text-decoration:none;">${escapeHtml(supportEmail)}</a><br>
        You're receiving this because you submitted a listing on makaug.com.
      </td>
    </tr>`;
}

function emailShellHtml({ title, preheader, bodyHtml }) {
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;background:#f4f7f2;font-family:Arial,Helvetica,sans-serif;color:#111827;">
    <div style="display:none;max-height:0;overflow:hidden;color:#f4f7f2;">${escapeHtml(preheader || title)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7f2;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #dbe7d7;box-shadow:0 12px 30px rgba(15,23,42,0.08);">
            <tr>
              <td style="background:#0f3d2e;padding:24px 28px;">
                ${emailWordmarkHtml()}
              </td>
            </tr>
            ${bodyHtml}
            ${emailFooterHtml()}
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function emailButtonHtml(url, label, options = {}) {
  const bg = options.bg || '#166534';
  const color = options.color || '#ffffff';
  const border = options.border || bg;
  return `<a href="${escapeHtml(url)}" style="display:inline-block;background:${bg};color:${color};border:1px solid ${border};text-decoration:none;border-radius:12px;padding:13px 16px;font-size:14px;font-weight:900;margin:4px 6px 4px 0;">${escapeHtml(label)}</a>`;
}

function buildListingSubmittedEmailHtml({ listing = {}, submittedAt, liveCount }) {
  const name = String(listing.lister_name || '').trim() || 'there';
  const title = listing.title || 'Your property listing';
  const reference = getListingReference(listing);
  const submittedLabel = formatUgandaDateTime(submittedAt || listing.created_at);
  const liveCountText = Number.isFinite(Number(liveCount)) && Number(liveCount) > 0
    ? `${new Intl.NumberFormat('en-UG').format(Number(liveCount))} live listings`
    : 'live listings';
  const browseUrl = `${getSiteBaseUrl()}/for-sale`;

  return emailShellHtml({
    title: "We've received your listing",
    preheader: `Your listing ${reference} is pending makaug review.`,
    bodyHtml: `
      <tr>
        <td style="padding:28px;">
          <div style="width:52px;height:52px;border-radius:999px;background:#dcfce7;color:#166534;text-align:center;line-height:52px;font-size:26px;font-weight:900;">&#10003;</div>
          <h1 style="margin:18px 0 12px;color:#111827;font-size:26px;line-height:1.22;font-weight:900;">We've received your listing</h1>
          <p style="margin:0 0 18px;color:#374151;font-size:15px;line-height:1.65;">Hi ${escapeHtml(name)}, thanks for listing with makaug. Your property is with our team for review - we'll email and WhatsApp you the moment it's live, with a link to share.</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f7f4;border:1px solid #dbe7d7;border-radius:16px;margin:18px 0;border-collapse:separate;">
            <tr><td style="padding:16px;">
              <span style="display:inline-block;background:#fef3c7;color:#92400e;border-radius:999px;padding:6px 10px;font-size:12px;font-weight:900;margin-bottom:12px;">Pending review</span>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                <tr><td style="padding:7px 0;color:#6b7280;font-size:13px;width:120px;">Property</td><td style="padding:7px 0;color:#111827;font-size:14px;font-weight:800;">${escapeHtml(title)}</td></tr>
                <tr><td style="padding:7px 0;color:#6b7280;font-size:13px;width:120px;">Reference</td><td style="padding:7px 0;color:#111827;font-family:Consolas,Menlo,monospace;font-size:14px;font-weight:800;">${escapeHtml(reference)}</td></tr>
                <tr><td style="padding:7px 0;color:#6b7280;font-size:13px;width:120px;">Submitted</td><td style="padding:7px 0;color:#111827;font-size:14px;font-weight:800;">${escapeHtml(submittedLabel)}</td></tr>
              </table>
            </td></tr>
          </table>
          <h2 style="margin:22px 0 12px;color:#111827;font-size:18px;line-height:1.3;font-weight:900;">What happens next</h2>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
            ${[
              'We verify your details, photos, location, and ID.',
              'We message you if anything needs updating.',
              'Once approved, it goes live and we send your share link.'
            ].map((item, index) => `
              <tr>
                <td valign="top" style="padding:7px 0;width:34px;"><span style="display:inline-block;width:24px;height:24px;border-radius:999px;background:#166534;color:#ffffff;text-align:center;line-height:24px;font-size:12px;font-weight:900;">${index + 1}</span></td>
                <td style="padding:7px 0;color:#374151;font-size:14px;line-height:1.55;">${escapeHtml(item)}</td>
              </tr>`).join('')}
          </table>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0f3d2e;border-radius:16px;margin-top:24px;border-collapse:separate;">
            <tr><td style="padding:18px;">
              <div style="color:#ffffff;font-size:16px;font-weight:900;line-height:1.4;">While you wait, explore makaug</div>
              <div style="margin-top:6px;color:#dff7e4;font-size:14px;line-height:1.55;">${escapeHtml(liveCountText)} across Uganda, updated daily.</div>
              <div style="margin-top:14px;">${emailButtonHtml(browseUrl, 'Browse listings', { bg: '#d9a441', color: '#111827', border: '#d9a441' })}</div>
            </td></tr>
          </table>
        </td>
      </tr>`
  });
}

function buildListingLiveEmailHtml({ listing = {} }) {
  const name = String(listing.lister_name || '').trim() || 'there';
  const title = listing.title || 'Your property listing';
  const publicUrl = getPublicListingUrl(listing);
  const shareLinks = getSocialShareLinks(listing);
  const location = listingLocationLabel(listing) || 'Uganda';
  const price = formatListingPrice(listing);
  const imageUrl = String(listing.primary_image_url || listing.image_url || '').trim();
  const imageBlock = /^https?:\/\//i.test(imageUrl)
    ? `<img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(title)}" width="544" style="display:block;width:100%;max-width:544px;height:auto;border-radius:14px 14px 0 0;border:0;">`
    : `<div style="height:190px;background:#ecfdf3;border-radius:14px 14px 0 0;text-align:center;color:#166534;font-size:18px;font-weight:900;line-height:190px;">makaug property</div>`;

  return emailShellHtml({
    title: 'Your listing is live',
    preheader: `${title} is now live on makaug.`,
    bodyHtml: `
      <tr>
        <td style="padding:28px;">
          <div style="width:52px;height:52px;border-radius:999px;background:#dcfce7;color:#166534;text-align:center;line-height:52px;font-size:24px;font-weight:900;">LIVE</div>
          <h1 style="margin:18px 0 12px;color:#111827;font-size:26px;line-height:1.22;font-weight:900;">Your listing is live</h1>
          <p style="margin:0 0 18px;color:#374151;font-size:15px;line-height:1.65;">Hi ${escapeHtml(name)}, your property is now live on makaug and visible to buyers across Uganda. Share it to reach even more people.</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #dbe7d7;border-radius:16px;border-collapse:separate;overflow:hidden;">
            <tr><td>${imageBlock}</td></tr>
            <tr><td style="padding:16px;">
              <span style="display:inline-block;background:#dcfce7;color:#166534;border-radius:999px;padding:6px 10px;font-size:12px;font-weight:900;margin-bottom:10px;">Live</span>
              <div style="color:#111827;font-size:20px;line-height:1.3;font-weight:900;">${escapeHtml(title)}</div>
              <div style="margin-top:8px;color:#4b5563;font-size:14px;line-height:1.5;">Location: ${escapeHtml(location)}</div>
              <div style="margin-top:8px;color:#166534;font-size:17px;font-weight:900;">${escapeHtml(price)}</div>
              <div style="margin-top:8px;color:#6b7280;font-size:12px;line-height:1.4;word-break:break-all;">${escapeHtml(publicUrl)}</div>
            </td></tr>
          </table>
          <div style="margin-top:22px;">
            ${emailButtonHtml(shareLinks.whatsapp, 'Share on WhatsApp', { bg: '#16a34a', border: '#16a34a' })}
            ${emailButtonHtml(shareLinks.facebook, 'Share on Facebook', { bg: '#ffffff', color: '#166534', border: '#bbf7d0' })}
            ${emailButtonHtml(publicUrl, 'View listing', { bg: '#0f3d2e', border: '#0f3d2e' })}
          </div>
          <p style="margin:18px 0 0;color:#4b5563;font-size:14px;line-height:1.6;">We'll let you know when people view or save your listing. Need a change? Just reply to this email.</p>
        </td>
      </tr>`
  });
}

function getDirectWhatsAppUrl(phone, message) {
  const normalized = normalizeUgPhoneForWhatsApp(phone);
  if (!normalized) return '';
  return `https://wa.me/${normalized}?text=${encodeURIComponent(String(message || '').trim())}`;
}

function isValidUgNinFormat(value) {
  return /^(CM|CF|PM|PF)[A-Z0-9]{12}$/.test(String(value || '').trim().toUpperCase());
}

function isUsableMediaUrl(value, { allowPdf = false } = {}) {
  const url = String(value || '').trim();
  if (!url || url === '[object Object]') return false;
  if (/^https?:\/\//i.test(url)) return true;
  if (/^s3:\/\//i.test(url)) return true;
  if (/^data:image\//i.test(url)) return true;
  if (allowPdf && /^data:application\/pdf/i.test(url)) return true;
  return false;
}

function boolFromExtra(extraFields = {}, key) {
  if (extraFields?.[key] === true) return true;
  if (extraFields?.verify?.[key] === true) return true;
  return false;
}

function checkResult(key, status, message, evidence = {}, blocking = status === 'fail') {
  const meta = REVIEW_CHECKS.find((item) => item.key === key) || { key, label: key };
  return {
    key,
    label: meta.label,
    status,
    message,
    evidence,
    blocking: blocking === true,
    overrideable: meta.overrideable === true
  };
}

function vehicleCheck(listing = {}, extra = {}) {
  const words = [listing.title, listing.description, extra.source_caption].filter(Boolean).join('\n');
  const read = require('./vehicleAdvert').read(words);
  const what = read.kind === 'aircraft' ? 'an aircraft' : read.kind === 'boat' ? 'a boat' : read.kind === 'motorbike' ? 'a motorbike' : 'a car';
  return checkResult(
    'not_a_vehicle',
    read.vehicle ? 'warning' : 'pass',
    read.kind === 'trees'
      ? 'The words say only the trees are for sale, not the land. makaug lists land and buildings: check before approving.'
      : read.vehicle
      ? `The words read like ${what}'s advert (${read.signs.join(', ').replace(/_/g, ' ')}). makaug lists property only: check the photos and the description before approving.`
      : 'Nothing in the words reads like a vehicle advert.',
    { signs: read.signs },
    false
  );
}

function normalizeExternalDuplicateScan(scan = {}) {
  const source = scan && typeof scan === 'object' ? scan : {};
  if (!Object.keys(source).length) {
    return {
      status: 'pass',
      blocking: false,
      message: 'External duplicate search is deferred; internal duplicate and reused-image checks completed.',
      evidence: {
        provider: 'deferred',
        cached: false,
        checked_at: null,
        query: null,
        search_url: null,
        result_count: 0,
        high_confidence_count: 0,
        possible_match_count: 0,
        matches: []
      }
    };
  }
  let status = ['pass', 'warning', 'fail'].includes(String(source.status || '').toLowerCase())
    ? String(source.status).toLowerCase()
    : 'warning';
  const provider = source.provider || 'not_run';
  const nonBlockingProvider = ['not_configured', 'disabled', 'search_timeout', 'search_error', 'missing_listing_data', 'deferred', 'not_run'].includes(String(provider).toLowerCase());
  if (status === 'warning' && source.blocking !== true && nonBlockingProvider) {
    status = 'pass';
  }
  const matches = Array.isArray(source.matches) ? source.matches.slice(0, 8) : [];
  return {
    status,
    blocking: source.blocking === true,
    message: nonBlockingProvider && !matches.length
      ? 'External duplicate search is deferred; internal duplicate and reused-image checks completed.'
      : (source.message || (status === 'pass'
        ? 'External duplicate scan completed; no strong external duplicates found.'
        : 'External duplicate scan needs review.')),
    evidence: {
      provider,
      cached: source.cached === true,
      checked_at: source.checked_at || null,
      query: source.query || null,
      search_url: source.search_url || null,
      result_count: source.result_count ?? matches.length,
      high_confidence_count: source.high_confidence_count || 0,
      possible_match_count: source.possible_match_count || 0,
      matches
    }
  };
}

function buildAutomatedListingReview({
  listing = {},
  images = [],
  previousListerListings = [],
  likelyDuplicates = [],
  reusedImages = [],
  idNumberMatches = [],
  matchingUsers = [],
  externalDuplicateScan = null
} = {}) {
  const extra = listing.extra_fields && typeof listing.extra_fields === 'object' ? listing.extra_fields : {};
  const imageUrls = images.map((item) => String(item?.url || '').trim()).filter(Boolean);
  const usableImageUrls = imageUrls.filter((url) => isUsableMediaUrl(url));
  const uniqueUsableImageUrls = new Set(usableImageUrls);
  const photoManifest = Array.isArray(extra.photo_manifest) ? extra.photo_manifest : [];
  const assignments = extra.photo_assignments && typeof extra.photo_assignments === 'object' ? Object.values(extra.photo_assignments).filter(Boolean) : [];
  const idNumber = String(listing.id_number || '').trim().toUpperCase();
  const otherIdContacts = idNumberMatches.filter((row) => {
    const samePhone = row.lister_phone && listing.lister_phone && row.lister_phone === listing.lister_phone;
    const sameEmail = row.lister_email && listing.lister_email && String(row.lister_email).toLowerCase() === String(listing.lister_email).toLowerCase();
    return !samePhone && !sameEmail;
  });
  const latNum = listing.latitude == null || listing.latitude === '' ? null : Number(listing.latitude);
  const lngNum = listing.longitude == null || listing.longitude === '' ? null : Number(listing.longitude);
  const hasStoredCoords = latNum != null && lngNum != null && Number.isFinite(latNum) && Number.isFinite(lngNum);
  const hasUsablePin = hasStoredCoords && isPointInUganda(latNum, lngNum);
  const hasAreaCentre = Boolean(areaCentreForUnpinnedListing({
    area: listing.area,
    district: listing.district,
    extra_fields: extra
  }));
  const locationVerified = hasUsablePin
    ? { status: 'pass', message: 'Location details and coordinates/map confirmation are present.', blocking: false }
    : (!hasStoredCoords && hasAreaCentre)
      ? { status: 'pass', message: 'No stored pin yet; the area centre will be used if this listing is approved.', blocking: false }
      : { status: 'warning', message: 'No map pin – add one', blocking: false };
  const whatsappSenderConfirmed = extra.whatsapp_sender_contact_confirmed === true
    && extra.verification_channel === 'whatsapp_sender';
  const hasContact = whatsappSenderConfirmed
    ? !!listing.lister_phone
    : !!listing.lister_phone && !!listing.lister_email;
  const hasRequiredCore = !!(listing.title && listing.description && listing.district && listing.area && listing.listing_type);
  const priceUponApplication = isPriceOnApplication(listing)
    || /price\s+upon\s+application/i.test(String(extra.price_label || extra.source_price_label || ''));
  const hasPrice = String(listing.listing_type || '').toLowerCase() === 'student'
    ? (listing.price != null || priceUponApplication)
    : (Number(listing.price || 0) > 0 || priceUponApplication);
  const minRequiredImages = String(listing.listing_type || '').toLowerCase() === 'land' ? 3 : 5;
  const idDocumentUrl = listing.id_document_url || extra?.verify?.id_document_url || '';
  const idDocumentName = listing.id_document_name || extra?.verify?.id_document_name || '';
  const hasViewableIdDocument = isUsableMediaUrl(idDocumentUrl, { allowPdf: false }) && !/\.pdf$/i.test(idDocumentName);
  const externalScan = normalizeExternalDuplicateScan(externalDuplicateScan);

  const checks = [
    checkResult(
      'required_listing_fields',
      hasRequiredCore ? 'pass' : 'fail',
      hasRequiredCore ? 'Title, description, location, and listing type are present.' : 'One or more required listing fields are missing.',
      { title: !!listing.title, description: !!listing.description, district: !!listing.district, area: !!listing.area, listing_type: !!listing.listing_type }
    ),
    checkResult(
      'contact_details_verified',
      hasContact ? 'pass' : 'fail',
      hasContact
        ? (whatsappSenderConfirmed ? 'The listing contact was confirmed from the authenticated WhatsApp conversation.' : 'Phone and email are present.')
        : 'A verified WhatsApp number, or both phone and email, is required for owner notifications.',
      {
        phone: listing.lister_phone || null,
        email: listing.lister_email || null,
        whatsapp_sender_confirmed: whatsappSenderConfirmed,
        matching_users: matchingUsers.length
      }
    ),
    checkResult(
      'identity_number_supplied',
      idNumber ? 'pass' : 'fail',
      idNumber ? 'ID number was supplied.' : 'ID number is missing.',
      { id_number_present: !!idNumber }
    ),
    checkResult(
      'identity_number_format',
      idNumber && isValidUgNinFormat(idNumber) ? 'pass' : 'fail',
      idNumber && isValidUgNinFormat(idNumber) ? 'ID number matches Uganda NIN-style format.' : 'ID number does not match expected Uganda NIN-style format.',
      { expected: 'Two letters followed by 12 letters/numbers', value: idNumber || null }
    ),
    checkResult(
      'identity_document_available',
      hasViewableIdDocument ? 'pass' : 'fail',
      hasViewableIdDocument ? 'National ID photo can be opened for review.' : (idDocumentName ? 'National ID file is stored, but it is not a supported photo. Ask for a clear photo; PDFs are not accepted.' : 'National ID photo is missing.'),
      { id_document_name: idDocumentName || null, id_document_url_present: !!idDocumentUrl, id_document_viewable: hasViewableIdDocument }
    ),
    checkResult(
      'identity_number_not_reused',
      otherIdContacts.length ? 'fail' : (idNumberMatches.length ? 'warning' : 'pass'),
      otherIdContacts.length
        ? 'This ID number has been used by another phone/email.'
        : (idNumberMatches.length ? 'This ID number appeared before with the same contact.' : 'No previous reuse of this ID number found.'),
      { matches: idNumberMatches.length, other_contact_matches: otherIdContacts.length, rows: idNumberMatches.slice(0, 5) }
    ),
    checkResult(
      'previous_lister_checked',
      previousListerListings.length ? 'warning' : 'pass',
      previousListerListings.length ? 'This lister has previous listings in the database.' : 'No previous listings found for this lister.',
      { count: previousListerListings.length, rows: previousListerListings.slice(0, 5) },
      false
    ),
    checkResult(
      'makaug_duplicate_checked',
      likelyDuplicates.length ? 'fail' : 'pass',
      likelyDuplicates.length
        ? `Possible duplicate listing found on makaug: ${[...new Set(likelyDuplicates.map((row) => row.duplicate_reason).filter(Boolean))].join('; ') || 'strong match'}.`
        : 'No likely makaug duplicate found.',
      { count: likelyDuplicates.length, rows: likelyDuplicates.slice(0, 5) }
    ),
    checkResult(
      'image_count_checked',
      usableImageUrls.length >= minRequiredImages ? 'pass' : 'fail',
      usableImageUrls.length >= minRequiredImages ? `At least ${minRequiredImages} viewable property photos are attached.` : `Fewer than ${minRequiredImages} viewable property photos are attached.`,
      { image_count: images.length, usable_image_count: usableImageUrls.length, minimum_required: minRequiredImages }
    ),
    checkResult(
      'image_quality_checked',
      usableImageUrls.length >= minRequiredImages && uniqueUsableImageUrls.size === usableImageUrls.length && !reusedImages.length ? 'pass' : 'fail',
      reusedImages.length
        ? 'One or more image URLs are reused by another listing.'
        : (usableImageUrls.length >= minRequiredImages && uniqueUsableImageUrls.size === usableImageUrls.length ? 'Image URLs are present, viewable, and unique.' : 'Image URLs are missing, duplicated, or not viewable.'),
      {
        image_url_count: imageUrls.length,
        usable_image_url_count: usableImageUrls.length,
        unique_image_url_count: uniqueUsableImageUrls.size,
        invalid_image_url_count: Math.max(imageUrls.length - usableImageUrls.length, 0),
        reused_images: reusedImages.length,
        assigned_photo_slots: assignments.length || photoManifest.filter((item) => item.slot).length
      }
    ),
    checkResult(
      'location_verified',
      locationVerified.status,
      locationVerified.message,
      {
        latitude: listing.latitude ?? null,
        longitude: listing.longitude ?? null,
        map_pin_confirmed: !!extra.map_pin_confirmed,
        has_usable_pin: hasUsablePin,
        has_area_centre: hasAreaCentre,
        has_stored_coords: hasStoredCoords
      },
      locationVerified.blocking
    ),
    checkResult(
      'pricing_checked',
      hasPrice ? 'pass' : 'fail',
      hasPrice
        ? (priceUponApplication ? 'Price is marked as Price upon application.' : 'Price is present.')
        : 'Price is missing or zero.',
      { price: listing.price ?? null, listing_type: listing.listing_type || null, price_upon_application: priceUponApplication }
    ),
    checkResult(
      'otp_verified',
      listing.listed_via === 'website' ? 'pass' : 'warning',
      listing.listed_via === 'website' ? 'Website OTP token was required at submission.' : 'Listing was not submitted through the website OTP flow.',
      { listed_via: listing.listed_via || null },
      false
    ),
    checkResult(
      'terms_accepted',
      listing.verification_terms_accepted === true && boolFromExtra(extra, 'nin_match_confirmed') ? 'pass' : 'fail',
      listing.verification_terms_accepted === true && boolFromExtra(extra, 'nin_match_confirmed')
        ? 'Verification terms and ID-match declaration were accepted.'
        : 'Verification terms or ID-match declaration are missing.',
      { verification_terms_accepted: listing.verification_terms_accepted === true, nin_match_confirmed: boolFromExtra(extra, 'nin_match_confirmed') }
    ),
    checkResult(
      'external_duplicate_checked',
      externalScan.status,
      externalScan.message,
      externalScan.evidence,
      externalScan.blocking
    ),
    // 23 Dec 2026, 08:38 in Kampala: a house in Garuga was approved with a
    // Toyota Hilux's words ("Model 2021 available at 65 million UGX"). Words
    // that read as a vehicle's advert are flagged for the reviewer.
    vehicleCheck(listing, extra)
  ];

  const reviewedChecks = isWhatsappEmployeeIntakeListing(listing)
    ? waiveStaffSourcedOwnerChecks(checks)
    : checks;
  const blockingFailures = reviewedChecks.filter((item) => item.status === 'fail' && item.blocking && item.overrideable !== true);
  const warnings = reviewedChecks.filter((item) => {
    const status = String(item.status || '').toLowerCase();
    return status === 'warning' || ((status === 'fail' || status === 'error') && item.overrideable === true);
  });
  const checklist = {};
  reviewedChecks.forEach((item) => {
    checklist[item.key] = item.status !== 'fail';
  });

  return {
    status: blockingFailures.length ? 'fail' : (warnings.length ? 'warning' : 'pass'),
    can_approve: blockingFailures.length === 0,
    checks: reviewedChecks,
    checklist,
    blocking_failures: blockingFailures,
    warnings,
    staff_sourced_owner_checklist_waived: isWhatsappEmployeeIntakeListing(listing)
  };
}

function normalizeReviewChecklist(input = {}) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const normalized = {};
  REVIEW_CHECKS.forEach((item) => {
    normalized[item.key] = source[item.key] === true;
  });
  return normalized;
}

function getMissingApprovalChecks(checklist = {}) {
  const normalized = normalizeReviewChecklist(checklist);
  return REQUIRED_REVIEW_CHECK_KEYS
    .filter((key) => normalized[key] !== true)
    .map((key) => REVIEW_CHECKS.find((item) => item.key === key)?.label || key);
}

/**
 * The agent's profile page, from the listing's agent_id.
 *
 * It replaced the agent card link on 11 Nov 2026: Arthur heard that most
 * agents never used the card, while the profile page is where every property
 * they post now sits. Needs no database round trip and no signing.
 */
function agentProfileLink(listing = {}) {
  if (!listing.agent_id) return '';
  try {
    const { agentProfileUrl } = require('./agentWelcomeService');
    return agentProfileUrl({ id: listing.agent_id }) || '';
  } catch (_ignored) {
    return '';
  }
}

/** How many properties the agent has live, for the "now N live" line. Null if it cannot be counted. */
async function agentLiveListingCount(agentId) {
  if (!agentId) return null;
  try {
    const db = require('../config/database');
    const row = (await db.query(
      `SELECT COUNT(*)::int AS n FROM properties
        WHERE status = 'approved'
          AND (agent_id = $1::uuid OR extra_fields->>'broker_agent_id' = $1::text)`,
      [agentId]
    )).rows[0];
    return Number.isFinite(Number(row?.n)) ? Number(row.n) : null;
  } catch (_ignored) {
    return null;
  }
}

function statusLabel(status) {
  const safeStatus = String(status || '').toLowerCase();
  if (safeStatus === 'approved') return 'Approved';
  if (safeStatus === 'rejected') return 'Rejected';
  if (safeStatus === 'hidden') return 'Hidden';
  if (safeStatus === 'deleted') return 'Removed';
  if (safeStatus === 'pending') return 'Pending Review';
  return 'Updated';
}

// The fee, in the message that tells a private owner their listing is live.
// Since 10 Nov 2026 there are no free days: the fee is due from today, so the
// message carries the payment link (`listerFee`, worked out by
// sendOwnerListingStatusNotifications through approvalListerFee). An owner
// whose listing went live before then is still told when the free week ends.
function privateListerFeeLines(listing = {}, listerFee = null) {
  const extra = listing?.extra_fields && typeof listing.extra_fields === 'object' ? listing.extra_fields : {};
  const fee = listerFee || (extra.lister_terms_accepted_at ? extra.lister_fee_terms : null);
  if (!fee) return [];
  const { ownerFreeDaysForListing } = require('../config/publishedPricing');
  const freeDays = listerFee ? Number(listerFee.free_days || 0) : ownerFreeDaysForListing(listing);
  const monthly = Number(fee.monthly_ugx || 20000).toLocaleString('en-US');
  if (freeDays <= 0) {
    // MoMo merchant code since 10 Nov 2026: no number to send money to and no
    // reference — their name (or business name) is how we match it.
    const { momoWhatsappSteps, momoAfterPayingLine } = require('../config/momoMerchant');
    const lines = ['', `💳 To keep it live it is *UGX ${monthly} a month*.`];
    if (fee.pay_to || fee.pay_link) lines.push(momoWhatsappSteps({ amountUgx: Number(fee.monthly_ugx || 20000) }), momoAfterPayingLine({ lister: true }));
    if (fee.pay_link) lines.push(`Your payment page: ${fee.pay_link}`);
    if (!fee.pay_link && !fee.pay_to) lines.push('I will send you how to pay shortly.');
    lines.push('Nothing is charged automatically.', '');
    return lines;
  }
  const until = new Date(Date.now() + 3 * 3600 * 1000 + Math.max(0, freeDays - 1) * 86400000);
  const pretty = until.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  return ['', `🗓️ Free until *${pretty}* (${freeDays} days). After that it is UGX ${monthly} a month to stay live — we'll message you before then with how many people have viewed it.`, ''];
}

/**
 * What a private owner is told about the fee when their listing goes live, or
 * null (an agent's listing, a found-online one, one already paid for, or the
 * South Africa tenant). With no free days it carries a payment link for the
 * first month. Never throws: a listing still goes live, and its owner is still
 * told, if the link cannot be made.
 */
async function approvalListerFee(listing = {}) {
  if (!listing?.id || listing.agent_id || isFoundOnlineListing(listing)) return null;
  // The listing fee is makaug's (Uganda, UGX); the South Africa tenant has no such fee.
  if (String(process.env.COUNTRY_CODE || 'UG').trim().toUpperCase() === 'ZA') return null;
  try {
    const db = require('../config/database');
    const billing = require('./billingOpsService');
    const revenue = require('./revenueService');
    const { ownerFreeDaysForListing } = require('../config/publishedPricing');
    const settings = await billing.getSettings(db, { fresh: true });
    const extra = listing.extra_fields && typeof listing.extra_fields === 'object' ? listing.extra_fields : {};
    const terms = extra.lister_fee_terms && typeof extra.lister_fee_terms === 'object' ? extra.lister_fee_terms : null;
    const freeDays = ownerFreeDaysForListing(listing);
    const monthly = Number(terms?.monthly_ugx || settings.lister_fee?.monthly_ugx || 20000);
    // Live before 10 Nov 2026: the free week, told as before, to owners who
    // accepted the terms on WhatsApp.
    if (freeDays > 0) return extra.lister_terms_accepted_at && terms ? { free_days: freeDays, monthly_ugx: monthly } : null;
    // Paid already (approved again after an edit, or paid before going live): nothing to ask.
    const paid = (await db.query('SELECT lister_paid_until FROM properties WHERE id = $1::uuid', [listing.id]).catch(() => ({ rows: [] }))).rows[0];
    if (paid?.lister_paid_until && revenue.isoDay(paid.lister_paid_until) >= revenue.kampalaDate()) return null;
    let payLink = '';
    try {
      const { createPayLink } = require('./payLinkService');
      payLink = (await createPayLink(db, { purpose: 'listing_fee', property_id: listing.id }, 'listing_approved')).url || '';
    } catch (error) {
      logger.warn('Pay link for a newly live private listing failed', { property_id: listing.id, message: error.message });
    }
    return { free_days: 0, monthly_ugx: monthly, pay_link: payLink, pay_to: billing.payToLine(settings) };
  } catch (error) {
    logger.warn('Listing fee for the live message could not be worked out', { property_id: listing.id, message: error.message });
    return null;
  }
}

/*
 * Words written for staff in King, never for the lister (21 Dec 2026, 19:08 in
 * Kampala: an agent was sent "Why approval is blocked. Video facts conflict
 * with the caption or listing. Approve stays blocked until the listing
 * matches the video, or you record an override reason", pasted into the
 * reason box from King's review panel). Said to the lister, it becomes what
 * the check found, in plain words.
 */
const STAFF_ONLY_REASON = /\b(?:override\s+reason|approve\s+stays\s+blocked|approval\s+is\s+blocked|record\s+an\s+override|video\s+facts\s+conflict)\b/i;

function kindWords(kind = '') {
  const said = String(kind || '').trim().toLowerCase();
  if (!said) return '';
  if (['land', 'commercial'].includes(said)) return said === 'land' ? 'land' : 'a commercial property';
  return `${/^[aeiou]/.test(said) ? 'an' : 'a'} ${said}`;
}

/*
 * King's ready-made reasons (22 Dec 2026, 21:52 in Kampala): an agent was sent
 * "Why: Rejected - the listing details could not be verified. Rejected - other
 * moderation issue. Please review the notes." Agents cannot see King's notes,
 * and "Rejected -" twice says nothing. Each one is said in the lister's words.
 */
const KING_PRESET_REASONS = [
  [/\bother\s+moderation\s+issue\.?\s*(?:please\s+)?review\s+the\s+notes\.?/gi, 'something in it needs a closer look, and a person will tell you what if you reply here'],
  [/\bthe\s+listing\s+details\s+could\s+not\s+be\s+verified\.?/gi, 'we could not check its details: what it is, where it is and the price'],
  [/\bthis\s+listing\s+appears\s+to\s+be\s+prohibited\s+or\s+spam\s+content\.?/gi, 'it does not look like a property, and makaug lists houses, land, rentals, shops, offices and short stays only'],
  [/\bthis\s+appears\s+to\s+be\s+a\s+duplicate\s+listing\.?/gi, 'it looks like a copy of a listing already on makaug'],
  [/\bthe\s+listing\s+location\s+does\s+not\s+match\s+the\s+submitted\s+evidence\.?/gi, 'the area on the listing does not match what the photos, video or documents show'],
  [/\b(?:please\s+)?review\s+the\s+notes\.?/gi, 'reply here and a person will tell you what to change']
];

/*
 * The ready-made sentences that say nothing on their own (29 Dec 2026, 09:15
 * in Kampala): an agent's two listings were turned down with "Why: something
 * in it needs a closer look, and a person will tell you what if you reply
 * here. - please provide more picture of the property". The moderator had
 * written what was wrong; the sentence in front of it promised a person who
 * never came. When the moderator wrote their own words, they are the reason.
 */
const KING_VAGUE_PRESETS = [
  /\bother\s+moderation\s+issue\.?\s*(?:please\s+)?review\s+the\s+notes\.?/gi,
  /\bother\s+moderation\s+issue\.?/gi,
  /\b(?:please\s+)?review\s+the\s+notes\.?/gi
];

/** What the moderator wrote themselves, with King's ready-made sentences taken out. */
function moderatorOwnWords(typed = '') {
  let rest = String(typed || '');
  for (const [re] of KING_PRESET_REASONS) { re.lastIndex = 0; rest = rest.replace(re, ' '); }
  for (const re of KING_VAGUE_PRESETS) { re.lastIndex = 0; rest = rest.replace(re, ' '); }
  rest = rest.replace(/\brejected\s*[-–—:]?\s*/gi, ' ').replace(/[\s\-–—:;,.]+/g, ' ').trim();
  return rest.split(/\s+/).filter((word) => /[a-z]{2,}/i.test(word)).length >= 2 ? rest : '';
}

function plainKingReason(typed = '') {
  let plain = String(typed || '');
  if (!/^\s*rejected\b/i.test(plain) && !KING_PRESET_REASONS.some(([re]) => { re.lastIndex = 0; return re.test(plain); })) return plain.trim();
  if (moderatorOwnWords(plain)) {
    for (const re of KING_VAGUE_PRESETS) { re.lastIndex = 0; plain = plain.replace(re, ' '); }
  }
  for (const [re, words] of KING_PRESET_REASONS) { re.lastIndex = 0; plain = plain.replace(re, `${words}. `); }
  plain = plain.replace(/\brejected\s*[-–—:]\s*/gi, ' ');
  // King joins its sentences and the moderator's note with " - ".
  const sentences = [...new Set(plain.split(/\.\s+|\.$|\s[-–—]\s/)
    .map((part) => part.replace(/\s+/g, ' ').replace(/^[\s\-–—:;,.]+|[\s\-–—:;,]+$/g, '').trim())
    .filter(Boolean))];
  return sentences.map((part, index) => (index ? part.charAt(0).toUpperCase() + part.slice(1) : part)).join('. ');
}

/*
 * What gets a turned-down listing up again, by what was wrong (29 Dec 2026).
 * Arthur: "I don't think any rejected properties are coming back." Of the 24
 * listings we turned down for an agent between 25 Nov and 29 Dec, 17 were
 * never sent again, and the 7 that were came back as new listings nobody
 * linked to the old one. Every notice said "Fix that and send the property
 * here again — I will put it up", whatever was wrong: an agent asked for
 * better pictures sent new photos, and was asked what property they were.
 */
// "Please provide pictures" with no word before "pictures" is asking for them too (30 Dec 2026).
const ASKS_FOR_PICTURES = /\b(?:provide|send|add|upload|attach|share|include|submit|needs?)\s+(?:us\s+)?(?:(?:some|the|its|any|a\s+few|few|property|land)\s+)?(?:photos?|pictures?|pics?|images?|videos?)\b|\b(?:better|more|clear(?:er)?|new|other|real|actual|good|recent|enough)\s+(?:photos?|pictures?|pics?|images?|videos?)\b|\b(?:photos?|pictures?|pics?|images?|videos?)\b[^.]{0,40}\b(?:not\s+clear|unclear|blurr?y|blurred|too\s+dark|dark|missing|needed|required|few|poor|low)\b|\b(?:no|without|missing|one)\s+(?:clear\s+)?(?:photos?|pictures?|pics?|images?)\b|\bunclear\b|\bblurr?y\b/i;
const TURNED_DOWN_FOR_GOOD = /\b(?:duplicate|a copy of|already on makaug|spam|prohibited|does not look like a property|not a property|vehicles?|cars?|motor\s*bikes?|boda|only the (?:pine\s+)?trees|trees only|fraud|scam|sold)\b/i;
const TURNED_DOWN_FOR_ITS_PLACE = /\b(?:area|location|place|district|village|town|where it is|map|pin)\b/i;

/*
 * 1 Jan 2027: "please provide a cleaer picture f the land you're trying to
 * sell", typed in King, was not known to be about the picture: the agent was
 * told to send the whole property again, and his new photos would not have
 * been offered to it. Pictures asked for in any words, whatever is in between
 * and however "clear" is spelt, or a picture that does not show the place.
 */
const PICTURE_WORDS = '(?:photos?|photes?|pictures?|pictuers?|picures?|picutres?|pics?|images?|videos?|clips?)';
const ASKS_FOR_PICTURES_LOOSELY = new RegExp([
  `\\b(?:provide|send|add|upload|attach|share|include|submit|resubmit|re-?send|needs?|take|give|get|use|want|show|have)\\b(?:\\s+[\\w'’-]+){0,5}?\\s+${PICTURE_WORDS}\\b`,
  `\\bno\\s+(?:land|property|house|building|plot|place)\\s+(?:is\\s+|was\\s+)?(?:shown|seen|visible)\\b`,
  `\\b${PICTURE_WORDS}\\s+(?:does|do|did)\\s*(?:not|n['’]?t)\\s+(?:show|match)\\b`
].join('|'), 'i');
// A check of the details against the pictures is about the details.
const ABOUT_ITS_DETAILS = /\b(?:check\s+(?:which|the\s+type|the\s+area|the\s+price)|(?:the\s+)?words\s+on\s+your\s+video|did\s+not\s+match\s+what)\b/i;

function turnedDownForItsPictures(why = '') {
  const said = String(why || '');
  if (TURNED_DOWN_FOR_GOOD.test(said)) return false;
  return ASKS_FOR_PICTURES.test(said) || (ASKS_FOR_PICTURES_LOOSELY.test(said) && !ABOUT_ITS_DETAILS.test(said));
}

function turnedDownForGood(why = '') {
  return TURNED_DOWN_FOR_GOOD.test(String(why || ''));
}

/**
 * What to write on the first new photo: the listing's place, as they know it
 * ("Kitende"). `others` are the agent's other listings waiting for pictures:
 * with two in one place, the size goes with it ("Kira 37 acres").
 */
function turnedDownWriteOnPhoto(listing = {}, others = []) {
  const { placeToWrite, sizeWords } = require('../utils/turnedDownPhotos');
  const item = (row) => ({
    id: String(row.id || ''),
    title: row.title || '',
    area: row.area || '',
    size: row.size || sizeWords({ value: row.land_size_value, unit: row.land_size_unit, caption: row.extra_fields?.source_caption || row.words || '' })
  });
  return String(listing.area || '').trim() ? placeToWrite(item(listing), (Array.isArray(others) ? others : []).map(item)) : '';
}

/** The last lines of "We couldn't put this one up yet", for an agent: what to send. */
function turnedDownNextStep(why = '', { waitingPhotos = '', write = '' } = {}) {
  const said = String(why || '');
  const wrong = 'If you think we have got it wrong, reply here and a person will look at it.';
  if (turnedDownForGood(said)) return wrong;
  // The place written on the first photo is how new ones find the property
  // they are for, whatever else of theirs is waiting (photosForTurnedDown).
  const named = write ? `, with *${write}* written on the first one,` : ', on their own,';
  if (turnedDownForItsPictures(said) && waitingPhotos) {
    return `📸 I have ${waitingPhotos} of yours that came with no words. Are they of this property? Reply *YES* and I will add them and send it back to our team for review. If they are not, send the new photos or a short video of it here${named.replace(/,$/, '')}. ${wrong}`;
  }
  if (turnedDownForItsPictures(said)) {
    return `📸 Send the new photos or a short video of it here${named} and I will add them to this property and send it back to our team for review. ${wrong}`;
  }
  // "a person will tell you what if you reply here": nothing more to add.
  if (/\ba person will tell you\b/i.test(said)) return '';
  if (TURNED_DOWN_FOR_ITS_PLACE.test(said) && !/\b(?:details|price)\b/i.test(said)) {
    return `📍 Reply here with its area (the village or trading centre, and the district), and I will add it and send it back to our team for review. ${wrong}`;
  }
  return `Send it here again with that fixed, with its photos, and it goes back to our team for review. ${wrong}`;
}

function listerFacingRejectionReason(reason = '', listing = {}) {
  const typed = plainKingReason(String(reason || '').trim());
  if (!typed || !STAFF_ONLY_REASON.test(typed)) return typed;
  const extra = listing && listing.extra_fields && typeof listing.extra_fields === 'object' ? listing.extra_fields : {};
  const ocr = extra.video_caption_ocr && typeof extra.video_caption_ocr === 'object' ? extra.video_caption_ocr : {};
  const conflicts = (Array.isArray(ocr.conflicts) ? ocr.conflicts : []).filter((item) => item && item.video && item.other).slice(0, 3);
  const said = conflicts.map((item) => {
    if (item.dimension === 'type') return `the words on your video say it is ${kindWords(item.video)}, but the listing says ${kindWords(item.other)}`;
    if (item.dimension === 'price') return `the words on your video give the price as ${item.video}, but the listing says ${item.other}`;
    if (item.dimension === 'location') return `the words on your video say it is in ${item.video}, but the listing says ${item.other}`;
    if (item.dimension === 'size') return `the words on your video give the size as ${item.video}, but the listing says ${item.other}`;
    return `the words on your video say ${item.video}, but the listing says ${item.other}`;
  });
  if (said.length) return `${said.join('; ')}. Please check which is right`;
  return 'some of the details did not match what our team could see in the photos or video. Please check the type, the area and the price';
}

/**
 * 30 Dec 2026: an agent's half acre was turned down for having no pictures,
 * and he was asked for some. His six had been waiting in his chat since they
 * came with no words. When a listing is turned down for its pictures, photos
 * waiting like that are offered to it, and his YES puts them on it
 * (whatsapp.js turnedDownPhotosAnswer). "6 photos", or '' when none wait.
 */
async function offerWaitingPhotos(listing = {}, why = '') {
  const last9 = String(listing.lister_phone || '').replace(/\D/g, '').slice(-9);
  if (!listing.id || !listing.agent_id || last9.length !== 9 || !turnedDownForItsPictures(why)) return '';
  const db = require('../config/database');
  try {
    const row = (await db.query(
      `SELECT phone, current_step, session_data
         FROM whatsapp_sessions
        WHERE RIGHT(REGEXP_REPLACE(phone, '\\D', '', 'g'), 9) = $1
        ORDER BY updated_at DESC
        LIMIT 1`,
      [last9]
    )).rows[0];
    const data = row && row.session_data && typeof row.session_data === 'object' ? row.session_data : {};
    if (!row || row.current_step !== 'employee_property_media' || data.whatsapp_agent_self_intake !== true) return '';
    if (String(data.pending_property_caption || '').trim()) return '';
    if (Array.isArray(data.pending_property_queue) && data.pending_property_queue.length) return '';
    const media = Array.isArray(data.pending_property_media) ? data.pending_property_media : [];
    const photos = media.filter((item) => item && item.kind === 'image').length;
    const videos = media.filter((item) => item && item.kind === 'video').length;
    if (!photos && !videos) return '';
    const item = {
      id: String(listing.id),
      title: stripMarkdownEmphasis(listing.title || '').replace(/\s+/g, ' ').trim() || 'your property',
      reference: String(listing.inquiry_reference || '').trim()
    };
    // Asked about another one a moment ago (1 Jan 2027): one question about the
    // same photos is enough, and his YES is then asked which of them it is.
    const asked = data.turned_down_photo_offer && typeof data.turned_down_photo_offer === 'object' ? data.turned_down_photo_offer : {};
    const others = Date.now() - Number(asked.at || 0) < 12 * 60 * 60 * 1000
      ? (Array.isArray(asked.items) ? asked.items : []).filter((other) => other && other.id && other.id !== item.id)
      : [];
    const offer = {
      turned_down_photo_offer: {
        at: Date.now(),
        items: [...others, { ...item, area: String(listing.area || '').trim(), words: String(listing.extra_fields?.source_caption || '').replace(/\s+/g, ' ').trim().slice(0, 260) }].slice(-20)
      }
    };
    await db.query('UPDATE whatsapp_sessions SET session_data = session_data || $2::jsonb, updated_at = NOW() WHERE phone = $1', [row.phone, JSON.stringify(offer)]);
    if (others.length) return '';
    return [photos ? `${photos} ${photos === 1 ? 'photo' : 'photos'}` : '', videos ? `${videos} ${videos === 1 ? 'video' : 'videos'}` : ''].filter(Boolean).join(' and ');
  } catch (error) {
    logger.warn('Photos waiting for a turned-down listing could not be offered', { error: error.message || String(error) });
    return '';
  }
}

/** Another of this agent's turned-down listings, to tell two in one place apart (turnedDownWriteOnPhoto). */
async function otherTurnedDownListings(listing = {}) {
  if (!listing.id || !listing.agent_id) return [];
  const db = require('../config/database');
  return (await db.query(
    `SELECT id::text AS id, title, area, land_size_value, land_size_unit, LEFT(COALESCE(extra_fields->>'source_caption', ''), 600) AS words
       FROM properties
      WHERE agent_id = $1::uuid AND status = 'rejected' AND id <> $2::uuid
        AND COALESCE(rejected_at, updated_at) > NOW() - INTERVAL '14 days'
      LIMIT 20`,
    [listing.agent_id, listing.id]
  ).catch(() => ({ rows: [] }))).rows || [];
}

/** Turned down for its area alone: the notice asks for it, and the answer is read against that notice. */
function turnedDownForItsPlaceOnly(why = '') {
  const said = String(why || '');
  return TURNED_DOWN_FOR_ITS_PLACE.test(said) && !turnedDownForGood(said) && !turnedDownForItsPictures(said) && !/\b(?:details|price)\b/i.test(said);
}

function buildOwnerStatusMessage({ listing: asStored = {}, status, reason, listerFee = null, agentLiveCount = null, waitingPhotos = '', writeOnPhoto = '' }) {
  // A title pasted with **stars** round it would print them in the WhatsApp
  // message, the email and the share links, so everything below reads the plain one.
  const plainTitle = stripMarkdownEmphasis(asStored.title || '').replace(/\s+/g, ' ').trim();
  const listing = plainTitle && plainTitle !== asStored.title ? { ...asStored, title: plainTitle } : asStored;
  const reference = getListingReference(listing);
  const label = statusLabel(status);
  const title = listing.title || 'Your property listing';
  const supportEmail = getSupportEmail();

  if (String(status || '').toLowerCase() === 'approved') {
    const publicUrl = getPublicListingUrl(listing);
    const shareLinks = getSocialShareLinks(listing);
    const location = listingLocationLabel(listing) || 'Uganda';
    const price = formatListingPrice(listing);
    return {
      subject: `Your listing is live - ${title}`,
      text: [
        `Hello${listing?.lister_name ? ` ${listing.lister_name}` : ''},`,
        '',
        'Your property is now live on makaug and visible to buyers across Uganda.',
        `Reference: ${reference}`,
        `Property: ${title}`,
        `Location: ${location}`,
        `Price: ${price}`,
        `View listing: ${publicUrl}`,
        '',
        `WhatsApp: ${shareLinks.whatsapp}`,
        `Facebook: ${shareLinks.facebook}`,
        '',
        'We will let you know when people view or save your listing. Need a change? Just reply to this email.',
        `To remove this listing, send REMOVE ${reference} from the WhatsApp number used to submit it.`,
        `Need help? ${supportEmail}`
      ].join('\n'),
      html: buildListingLiveEmailHtml({ listing }),
      whatsapp: listing.agent_id
        // An agent is not an owner who submitted one property and wants a
        // receipt. They are stocking a shopfront, so the message is about
        // sharing it and about the next one. Short, because agents are busy:
        // the property, their profile page (where it now sits), one line on
        // sharing, and the next one (Arthur, 11 Nov 2026).
        ? [
          `🎉 *Your property is live on makaug.com*`,
          `${title}`,
          `${location} · ${price}`,
          `🔗 ${publicUrl}`,
          ...(agentProfileLink(listing) ? [
            '',
            Number(agentLiveCount) > 1
              ? `👤 Your profile page is updated with it — ${Number(agentLiveCount)} properties live:`
              : '👤 Your profile page is updated with it:',
            agentProfileLink(listing)
          ] : []),
          '',
          'Share both on your WhatsApp status and in your groups — buyers see your name and number.',
          'Got another one? Send it here.'
        ].join('\n')
        : [
          `Great news ${listing?.lister_name || 'there'} - your listing is *live* on makaug \u{1F389}`,
          `${title} - ${location} - ${price}`,
          `View & share: ${publicUrl}`,
          ...privateListerFeeLines(listing, listerFee),
          `To remove it, reply REMOVE ${reference} from the WhatsApp number used to submit it.`,
          'Sold or let it? Reply SOLD. To check on it, reply STATUS.'
        ].join('\n')
    };
  }

  if (String(status || '').toLowerCase() === 'rejected') {
    // Sent automatically since 4 Nov 2026 (it used to wait for a human who
    // never sent it). The reason is the one the moderator typed, so it is
    // written for the lister: say what was wrong and what gets it up. Words
    // from King's own panels are put in the lister's words first.
    const why = listerFacingRejectionReason(reason, listing) || 'it did not pass our checks';
    const location = listingLocationLabel(listing);
    const price = formatListingPrice(listing);
    return {
      subject: `We couldn't approve your listing yet - ${title}`,
      text: [
        `Hello${listing?.lister_name ? ` ${listing.lister_name}` : ''},`,
        '',
        'Thank you for listing with makaug. We looked at your property but could not approve it yet.',
        `Property: ${title}`,
        `Reference: ${reference}`,
        `Why: ${why}`,
        '',
        'Fix that and resend the property and we will review it again.',
        `Questions? Reply to this email or contact ${supportEmail}.`
      ].filter(Boolean).join('\n'),
      whatsapp: listing.agent_id
        // An agent is stocking a shopfront: tell them what was wrong and that
        // sending it again is all it takes. Same voice as the go-live message.
        ? [
          `We couldn't put this one up yet.`,
          '',
          `${title}`,
          [location, price].filter(Boolean).join(' · ') || null,
          `Ref ${reference}`,
          '',
          `Why: ${why}`,
          // Not "I will put it up": a fixed listing goes back to our team (29 Dec 2026).
          ...(turnedDownNextStep(why) ? ['', turnedDownNextStep(why, { waitingPhotos, write: writeOnPhoto || turnedDownWriteOnPhoto(listing) })] : [])
        ].filter((line) => line !== null).join('\n')
        : [
          `Hi ${listing?.lister_name || 'there'}, we couldn't approve your makaug listing yet.`,
          `${title} — Ref ${reference}`,
          `Why: ${why}`,
          'Please fix that and resend it from this number, or reply here if you have a question.',
          `Help: ${supportEmail}`
        ].join('\n')
    };
  }

  return {
    subject: `[makaug] Listing ${label} • ${title}`,
    text: [
      `Hello${listing?.lister_name ? ` ${listing.lister_name}` : ''},`,
      '',
      `Your makaug listing status is now: ${label}.`,
      `Listing reference: ${reference}`,
      `Title: ${title}`,
      reason ? `Reason: ${reason}` : '',
      '',
      `If you need help, contact ${supportEmail}.`
    ].filter(Boolean).join('\n'),
    whatsapp: [
      `makaug listing update: ${label}`,
      `Ref: ${reference}`,
      `Title: ${title}`,
      reason ? `Reason: ${reason}` : ''
    ].filter(Boolean).join('\n')
  };
}

function buildOwnerSubmissionMessage({ listing = {}, token = '' }) {
  const reference = getListingReference(listing);
  const title = listing.title || 'Your property listing';
  const siteUrl = getSiteBaseUrl();
  const submittedAt = listing.submitted_at || listing.created_at || new Date();
  const submittedLabel = formatUgandaDateTime(submittedAt);

  return {
    subject: "We've received your makaug listing",
    text: [
      `Hello${listing?.lister_name ? ` ${listing.lister_name}` : ''},`,
      '',
      'Thanks for listing with makaug. Your property is with our team for review.',
      `Property: ${title}`,
      `Reference: ${reference}`,
      `Submitted: ${submittedLabel}`,
      '',
      'What happens next:',
      '1. We verify your details, photos, location, and ID.',
      '2. We message you if anything needs updating.',
      '3. Once approved, it goes live and we send your share link.',
      '',
      `Browse listings while you wait: ${siteUrl}/for-sale`
    ].join('\n'),
    html: buildListingSubmittedEmailHtml({ listing, submittedAt, liveCount: listing.live_count }),
    whatsapp: [
      `Hi ${listing?.lister_name || 'there'}, your makaug listing is *submitted* and under review.`,
      `Ref: ${reference}`,
      `Property: ${title}`,
      `We'll message you the moment it's live with a link to share. Browse makaug meanwhile: ${siteUrl}`
    ].join('\n')
  };
}

/**
 * A found-online listing's "lister" never asked to hear from us.
 *
 * These are scraped from X, TikTok and Facebook. The phone on them belongs to
 * whoever posted the advert on their own page — someone who has never signed up
 * to makaug, never given us permission, and would receive "🎉 Your property is
 * live on makaug.com" about a listing they did not know we had made. The lead
 * handoff has always refused to message them; the moment approvals started
 * sending automatically, this path had to learn the same rule.
 *
 * Kept as a JS mirror of utils/foundOnlineSql.js so both agree.
 */
function isFoundOnlineListing(listing = {}) {
  const yes = (value) => ['true', '1', 'yes'].includes(String(value ?? '').trim().toLowerCase());
  const extra = listing.extra_fields && typeof listing.extra_fields === 'object' ? listing.extra_fields : {};
  const badge = String(extra.source_badge ?? '').trim().toLowerCase();
  return String(listing.source ?? '').trim().toLowerCase() === 'found_online_property_source_v1'
    || String(listing.listed_via ?? '').trim().toLowerCase() === 'found_online'
    || ['found_online', 'found online', 'sourced_online', 'sourced online'].includes(badge)
    || yes(extra.found_online)
    || yes(extra.found_online_candidate)
    || yes(extra.social_search_candidate)
    || yes(extra.sourced_inventory_candidate)
    || yes(listing.is_found_online);
}

async function sendOwnerListingStatusNotifications({ listing = {}, status, reason }) {
  if (isFoundOnlineListing(listing)) {
    const skipped = { sent: false, reason: 'found_online_listing_never_messaged' };
    return { email: { ...skipped }, whatsapp: { ...skipped, phone: listing.lister_phone || null } };
  }
  const listerFee = String(status || '').toLowerCase() === 'approved' && listing.lister_phone
    ? await approvalListerFee(listing)
    : null;
  const agentLiveCount = String(status || '').toLowerCase() === 'approved' && listing.agent_id
    ? await agentLiveListingCount(listing.agent_id)
    : null;
  const waitingPhotos = String(status || '').toLowerCase() === 'rejected' && listing.agent_id
    ? await offerWaitingPhotos(listing, listerFacingRejectionReason(reason || listing.moderation_reason || '', listing))
    : '';
  const isTurnedDown = String(status || '').toLowerCase() === 'rejected' && Boolean(listing.agent_id);
  const why = isTurnedDown ? listerFacingRejectionReason(reason || listing.moderation_reason || '', listing) : '';
  const writeOnPhoto = isTurnedDown && turnedDownForItsPictures(why)
    ? turnedDownWriteOnPhoto(listing, await otherTurnedDownListings(listing))
    : '';
  const message = buildOwnerStatusMessage({ listing, status, reason, listerFee, agentLiveCount, waitingPhotos, writeOnPhoto });
  // An agent's notices close together go as one (listingNoticeGroups). One that
  // asks them something is theirs to answer, and goes on its own.
  const group = Boolean(listing.agent_id) && (String(status || '').toLowerCase() === 'approved'
    || (isTurnedDown && !waitingPhotos && !turnedDownForItsPlaceOnly(why)));
  const turnedDown = group && isTurnedDown
    ? require('./listingNoticeGroups').turnedDownPart({
      listing, title: stripMarkdownEmphasis(listing.title || ''), price: formatListingPrice(listing), reference: getListingReference(listing),
      why: why || 'it did not pass our checks', text: message.whatsapp
    })
    : null;
  const result = {
    email: { sent: false, reason: 'no_lister_email', subject: message.subject, message: message.text },
    whatsapp: { sent: false, reason: 'no_lister_phone', phone: listing.lister_phone || null, message: message.whatsapp }
  };

  if (listing.lister_email) {
    try {
      result.email = {
        ...await sendSupportEmail({
          to: listing.lister_email,
          subject: message.subject,
          text: message.text,
          html: message.html
        }),
        subject: message.subject,
        message: message.text
      };
    } catch (error) {
      result.email = {
        sent: false,
        reason: 'email_send_failed',
        error: error.message || 'send_failed',
        subject: message.subject,
        message: message.text
      };
    }
  }

  if (listing.lister_phone) {
    const manualUrl = getDirectWhatsAppUrl(listing.lister_phone, message.whatsapp);
    try {
      result.whatsapp = await deliverListingWhatsapp({
        to: listing.lister_phone,
        body: message.whatsapp,
        kind: `status_${String(status || 'updated').toLowerCase()}`,
        listingId: listing.id || null,
        group,
        turnedDown
      });
    } catch (error) {
      result.whatsapp = {
        sent: false,
        reason: 'whatsapp_send_failed',
        error: error.message || 'send_failed'
      };
    }
    result.whatsapp.manual_url = manualUrl;
    result.whatsapp.phone = listing.lister_phone;
    result.whatsapp.message = message.whatsapp;
    // The merchant-code card, right under the "your listing is live" message.
    if (listerFee?.pay_link && result.whatsapp.sent !== false) {
      const code = (String(listerFee.pay_link).match(/\/pay\/(MK[A-Z0-9]{4,12})\b/i) || [])[1] || '';
      // The link went inside the "live" message: write that down, so a look-up
      // says "sent, not opened yet" and not "made, not sent".
      if (code) {
        await require('./payLinkService').recordPayLinkSent(require('../config/database'), {
          code, to: String(listing.lister_phone).replace(/\D/g, ''), status: 'queued'
        }).catch(() => null);
      }
      const { momoCardUrl } = require('./momoMerchantCardService');
      result.whatsapp.pay_card = await deliverListingWhatsapp({
        to: listing.lister_phone,
        body: `💳 How to pay: MoMo merchant code *${require('../config/momoMerchant').momoMerchantCode()}* — keep this card.`,
        kind: 'status_approved_pay_card',
        listingId: listing.id || null,
        imageUrl: momoCardUrl({ code })
      }).catch((error) => ({ sent: false, reason: error.message }));
    }
  }

  // Website self-posts that are taken down stay on the King follow-up list
  // with a draft (email / in-app). WhatsApp is proposed, never sent here.
  const removedStatus = ['rejected', 'deleted', 'hidden'].includes(String(status || '').toLowerCase());
  if (removedStatus) {
    try {
      const roster = require('./staffPosterRosterService');
      if (roster.isWebsiteSelfPost(listing)) {
        const db = require('../config/database');
        result.follow_up_draft = await roster.recordRemovalFollowUpDraft(db, {
          listing, status, reason
        });
      }
    } catch (error) {
      result.follow_up_draft = { skipped: 'draft_failed', error: error.message };
    }
  }

  // A private owner's listing is live: Arthur and Ronald hear that the link and
  // the payment link have gone (14 Nov 2026), so nobody has to wonder.
  if (String(status || '').toLowerCase() === 'approved' && !listing.agent_id && listing.lister_phone) {
    await tellTeamOwnerListingLive({ listing, listerFee, result }).catch((error) => {
      logger.warn('Team notice for a live private listing failed', { property_id: listing.id || null, message: error.message });
    });
  }

  return result;
}

/** "Live — private owner": who, what, and whether the payment link went with it. */
async function tellTeamOwnerListingLive({ listing = {}, listerFee = null, result = {} } = {}) {
  const db = require('../config/database');
  const { ownerLiveNotice } = require('./ownerFilmReplyService');
  const { agentJoinAlertRecipients } = require('./agentFilmReplyService');
  const site = String(process.env.PUBLIC_BASE_URL || 'https://makaug.com').replace(/\/+$/, '');
  const body = ownerLiveNotice({
    title: listing.title || '',
    ownerName: listing.lister_name || '',
    digits: listing.lister_phone || '',
    url: `${site}/property/${listing.id}`,
    fee: Number(listerFee?.monthly_ugx || 0) || undefined,
    payLink: listerFee?.pay_link || '',
    freeDays: Number(listerFee?.free_days || 0),
    sent: result.whatsapp?.sent !== false
  });
  const desk = require('./leadDeskService');
  if (typeof desk.sendToTeam === 'function') {
    await desk.sendToTeam(db, body, 'owner_listing_live', { extraRecipients: agentJoinAlertRecipients() });
  }
  // The owner film → listed → live: the Outreach list shows it is done.
  const key = String(listing.lister_phone || '').replace(/\D/g, '').slice(-9);
  if (key.length === 9) {
    await db.query(
      `UPDATE agent_prospects SET status = 'approved', updated_at = NOW()
        WHERE phone_key = $1 AND video_kind = 'owner' AND status IN ('pitched', 'interested', 'signed_up')`,
      [key]).catch(() => null);
  }
}

async function sendOwnerListingSubmissionNotifications({ listing = {}, token = '' }) {
  // Same rule as the approval message, for the same reason. This path is only
  // reachable from the public submit form today, but a scraped listing must not
  // be one refactor away from telling its poster we have received "their"
  // submission.
  if (isFoundOnlineListing(listing)) {
    const skipped = { sent: false, reason: 'found_online_listing_never_messaged' };
    return { email: { ...skipped }, whatsapp: { ...skipped, phone: listing.lister_phone || null } };
  }
  const message = buildOwnerSubmissionMessage({ listing, token });
  const result = {
    email: { sent: false, reason: 'no_lister_email', subject: message.subject, message: message.text },
    whatsapp: { sent: false, reason: 'no_lister_phone', phone: listing.lister_phone || null, message: message.whatsapp }
  };

  if (listing.lister_email) {
    try {
      result.email = {
        ...await sendSupportEmail({
          to: listing.lister_email,
          subject: message.subject,
          text: message.text,
          html: message.html
        }),
        subject: message.subject,
        message: message.text
      };
    } catch (error) {
      result.email = {
        sent: false,
        reason: 'email_send_failed',
        error: error.message || 'send_failed',
        subject: message.subject,
        message: message.text
      };
    }
  }

  if (listing.lister_phone) {
    const manualUrl = getDirectWhatsAppUrl(listing.lister_phone, message.whatsapp);
    try {
      result.whatsapp = await sendWhatsAppText({
        to: listing.lister_phone,
        body: message.whatsapp
      });
    } catch (error) {
      result.whatsapp = {
        sent: false,
        reason: 'whatsapp_send_failed',
        error: error.message || 'send_failed'
      };
    }
    result.whatsapp.manual_url = manualUrl;
    result.whatsapp.phone = listing.lister_phone;
    result.whatsapp.message = message.whatsapp;
  }

  return result;
}

module.exports = {
  deliverListingWhatsapp,
  kampalaMorningIfNight,
  REVIEW_CHECKS,
  REQUIRED_REVIEW_CHECK_KEYS,
  STAFF_SOURCED_OWNER_CHECKLIST_NOTE,
  STAFF_SOURCED_OWNER_CHECK_KEYS,
  isWhatsappEmployeeIntakeListing,
  buildOwnerSubmissionMessage,
  buildOwnerStatusMessage,
  listerFacingRejectionReason,
  turnedDownForItsPictures,
  turnedDownForGood,
  turnedDownNextStep,
  turnedDownWriteOnPhoto,
  offerWaitingPhotos,
  approvalListerFee,
  privateListerFeeLines,
  buildAutomatedListingReview,
  createOwnerEditToken,
  getDirectWhatsAppUrl,
  getMissingApprovalChecks,
  getOwnerPreviewUrl,
  getPublicListingUrl,
  isFoundOnlineListing,
  hashOwnerEditToken,
  isOwnerEditTokenValid,
  normalizeReviewChecklist,
  ownerEditTokenExpiry,
  sendOwnerListingStatusNotifications,
  sendOwnerListingSubmissionNotifications
};
