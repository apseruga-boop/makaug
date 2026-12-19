'use strict';

const { createLead, recordLeadHandoff } = require('../services/leadService');
const cleanStText = (value) => String(value ?? '').trim().slice(0, 500);
const express = require('express');
const { refuseNonKing, scrubIdentityForNonKing } = require('../utils/identityPrivacy');
const rateLimit = require('express-rate-limit');
const { rateLimitClientKey } = require('../utils/clientIp');

const db = require('../config/database');
const logger = require('../config/logger');
const {
  fetchRates: hotelbedsRates,
  fetchUgandaHotels,
  shouldOfferPartnerSupply: hotelbedsShouldOffer
} = require('../services/hotelbedsSupplyService');
const {
  fetchRates: liteapiRates,
  fetchUgandaProperties,
  shouldOfferPartnerSupply: liteapiShouldOffer
} = require('../services/liteapiSupplyService');
const { affiliateOffersFor } = require('../services/bookingAffiliateService');

const {
  HOST_PHOTO_TTL_MS,
  PAYMENT_LINE,
  createBookingRequest,
  guestRequestView,
  hostDecideByToken,
  hostSession,
  listingIcs,
  listStaffRequests,
  saveIcalUrl,
  staffCloseStayRequest,
  submitVerifiedReview,
  sweepStayRequests,
  updateHostAvailability,
  updateHostPrice
} = require('../services/shortTermBookingService');
const { requireAdminApiKey, requireStaffAccess } = require('../middleware/auth');
const {
  shortTermEnabled,
  shortTermIntakeEnabled,
  shortTermReviewsEnabled
} = require('../utils/shortTermFeatureFlags');
const {
  AMENITY_CATALOGUE,
  CANCELLATION_POLICIES,
  LISTING_FEE_UGX,
  LISTING_FREE_DAYS,
  LISTING_TERM_MONTHS,
  PAYMENT_METHODS,
  PLACE_TYPES,
  SHORT_TERM_MARKER,
  createShortTermListing,
  formatUgx,
  getShortTermListing,
  recordStayContactClick,
  isStayAvailable,
  listPublishedReviews,
  loadShortTermPublicCount,
  quoteStay,
  recordShortTermLead,
  reportShortTermListing,
  sanitizePublicPartnerListing,
  searchShortTermListings,
  submitShortTermReview,
  validateListingSubmission,
  publicSourceUrl
} = require('../services/shortTermService');
const {
  staffPreviewImage,
  sanitizeStaffPhotos,
  usableShortStayPhotoCount
} = require('../utils/staffSourceMedia');
const {
  attachHostIdentity,
  buildStaffIdentityDocumentPayload,
  createIdentityUploadToken,
  identityUploadContext,
  identityUploadPath,
  staffIdentitySummary
} = require('../services/shortTermIdentityService');
const {
  MAX_IMAGES_PER_LISTING,
  MAX_UPLOAD_BYTES,
  MAX_EDGE_PX,
  ALLOWED_MIME_TYPES,
  attachListingPhoto,
  createUploadToken,
  listListingPhotos,
  photoUploadReady
} = require('../services/shortTermMediaService');
const {
  KING_ACTIONS,
  REVIEW_CHECKS,
  STAFF_ACTIONS,
  STAGES,
  applyKingDecision,
  applyStaffDecision,
  buildAutomatedChecklist,
  listingDoNotMessage,
  loadModerationHistory,
  missingChecks,
  normalizeChecklist,
  updateListingFacts
} = require('../services/shortTermModerationService');

const router = express.Router();

// People's IDs are King's (Arthur, 19 Dec 2026). On the staff desk routes a
// staff login gets every host ID number and ID document reference replaced by
// "(King only)"; King (an admin or super admin login) sees them as before.
router.use('/staff', scrubIdentityForNonKing);

// ---------------------------------------------------------------------------
// The flag guard sits in front of every route in this file.
//
// With SHORT_TERM_ENABLED unset or false the whole section answers 404, exactly
// as it did before this code existed. That is the rollback: one env var, no
// redeploy of anything else, no migration reversed.
// ---------------------------------------------------------------------------

router.use((req, res, next) => {
  if (!shortTermEnabled()) {
    res.set('X-makaug-Short-Term', 'disabled');
    return res.status(404).json({ ok: false, error: 'Not found' });
  }
  res.set('X-makaug-Short-Term', SHORT_TERM_MARKER);
  return next();
});

// Public writes get their own tighter budget on top of the site-wide /api
// limiter, so a script cannot fill a host's enquiry list or a listing's
// review wall.
const writeLimiter = rateLimit({
  keyGenerator: rateLimitClientKey,
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many submissions. Try again in a few minutes.' }
});

const intakeLimiter = rateLimit({
  keyGenerator: rateLimitClientKey,
  windowMs: 60 * 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many listing submissions from this connection. Try again later.' }
});

function fail(res, error, fallbackMessage) {
  const status = Number(error?.status) || 500;
  if (status >= 500) {
    logger.error('Short term request failed', {
      marker: SHORT_TERM_MARKER,
      message: error?.message,
      code: error?.code
    });
  }
  return res.status(status).json({
    ok: false,
    error: status >= 500 ? fallbackMessage : (error?.message || fallbackMessage),
    details: Array.isArray(error?.details) ? error.details : undefined
  });
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || ''));
}

// ---------------------------------------------------------------------------
// Reference data. This is what the listing wizard and the filter bar read.
// ---------------------------------------------------------------------------

router.get('/meta', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  return res.json({
    ok: true,
    marker: SHORT_TERM_MARKER,
    amenities: AMENITY_CATALOGUE,
    place_types: PLACE_TYPES,
    cancellation_policies: CANCELLATION_POLICIES,
    payment_methods: PAYMENT_METHODS,
    intake_open: shortTermIntakeEnabled(),
    reviews_open: shortTermReviewsEnabled(),
    review: {
      // Two gates. A moderator screens, the King publishes. Neither can do
      // the other's job.
      stages: STAGES,
      staff_actions: Object.keys(STAFF_ACTIONS),
      king_actions: Object.keys(KING_ACTIONS),
      checks: REVIEW_CHECKS
    },
    photos: {
      ready: photoUploadReady(),
      max_per_listing: MAX_IMAGES_PER_LISTING,
      max_bytes: MAX_UPLOAD_BYTES,
      max_edge_px: MAX_EDGE_PX,
      accepted: ALLOWED_MIME_TYPES,
      // Said out loud because hosts photograph their own front door: the
      // location baked into a phone photo is removed before anything is
      // published.
      note: 'Photos are resized and re-encoded on upload, which removes the location data a phone stores inside them.'
    },
    fee: {
      amount_ugx: LISTING_FEE_UGX,
      display: formatUgx(LISTING_FEE_UGX),
      term_months: LISTING_TERM_MONTHS,
      period: 'month',
      free_days: LISTING_FREE_DAYS,
      agent_included: true,
      // Stated on the API as well as the page, because this is the single
      // fact that keeps makaug out of the transaction.
      basis: 'Ordinary listers pay UGX 20,000 a month from approval, with no free days. Short stays listed by an approved agent are included in the agent plan (UGX 50,000 a month). makaug charges no commission on any stay and never handles guest money.'
    }
  });
});

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

router.get('/search', async (req, res) => {
  try {
    const result = await searchShortTermListings(db, req.query || {});

    // Partner hotels fill an empty result and nothing else. They are returned
    // under their own key, never merged into `listings` - a merged row could
    // be counted as a host listing or read by something that assumes every
    // row carries a host's phone number, and this section's whole promise is
    // that they do.
    // LiteAPI first. Hotelbeds only if LiteAPI is switched off or comes back
    // empty, so the old behaviour is one environment variable away rather than
    // deleted - but it is the fallback now, not the source.
    if (liteapiShouldOffer(result.listings)) {
      const partners = await fetchUgandaProperties({ limit: result.limit });
      if (partners.length) {
        const query = req.query || {};

        // Guest-facing UGX only. Source currency, FX, markup and the hotel's
        // phone stay off this response. A guest who wants the hotel rings it
        // from the hotel's own site, not from a number we fetched to discard.
        const rates = await liteapiRates({
          hotelIds: partners.map((row) => String(row.reference || '').replace(/^la-/, '')),
          checkIn: query.check_in,
          checkOut: query.check_out,
          adults: query.guests
        });

        partners.forEach((row) => {
          const rate = rates[row.reference];
          if (!rate || !rate.per_night) return;
          row.price_per_night = rate.per_night;
          row.price_display = formatUgx(rate.per_night);
          row.price_total_display = formatUgx(rate.total);
          row.price_nights = rate.nights;
        });

        result.partner_listings = partners.map((row) => sanitizePublicPartnerListing(row));
        result.partner_source = 'liteapi';
      }
    }

    if (!result.partner_listings && hotelbedsShouldOffer(result.listings)) {
      const partners = await fetchUgandaHotels({ limit: result.limit });
      if (partners.length) {
        // Prices are per stay, not per hotel, so they are only fetched when the
        // visitor gave dates. Without dates there is nothing true to put on the
        // card: a made-up sample stay would answer a question nobody asked, and
        // it would spend a metered call doing it. fetchRates returns {} rather
        // than calling out at all in that case.
        const query = req.query || {};
        const rates = await hotelbedsRates({
          hotelCodes: partners.map((row) => String(row.reference || '').replace(/^hb-/, '')),
          checkIn: query.check_in,
          checkOut: query.check_out,
          adults: query.guests
        });

        partners.forEach((row) => {
          const rate = rates[row.reference];
          if (!rate || !rate.per_night) return;
          // Already converted to UGX by the service. Formatted here so the
          // client never has to know what currency a partner quoted in.
          row.price_per_night = rate.per_night;
          row.price_display = formatUgx(rate.per_night);
          row.price_total_display = formatUgx(rate.total);
          row.price_nights = rate.nights;
        });

        result.partner_listings = partners.map((row) => sanitizePublicPartnerListing(row));
        result.partner_source = 'hotelbeds';
      }
    }

    // Booking.com through CJ Affiliate. A single outbound search link, not rows:
    // nothing from Booking.com is merged into listings or partner_listings, and
    // it is null (so the page shows nothing) until BOOKING_AFFILIATE_ENABLED,
    // CJ_PUBLISHER_PID and BOOKING_CJ_AD_ID are all set.
    const offers = affiliateOffersFor(req.query || {});
      // The list is what the page draws. booking_link stays as the first offer
      // so anything already reading it keeps working.
      result.booking_links = offers;
      result.booking_link = offers[0] || null;

    res.set('Cache-Control', 'public, max-age=60');
    res.set('X-makaug-Short-Term-Results', String(result.listings.length));
    return res.json({ ok: true, ...result });
  } catch (error) {
    return fail(res, error, 'Short term search is unavailable');
  }
});

// Pins for the map. Deliberately thin: the map only needs a point, a price and
// a way through to the listing.
router.get('/map', async (req, res) => {
  try {
    const result = await searchShortTermListings(db, { ...(req.query || {}), limit: 48 });
    const pins = result.listings
      .filter((listing) => Number.isFinite(listing.latitude) && Number.isFinite(listing.longitude))
      .map((listing) => ({
        id: listing.id,
        slug: listing.slug,
        title: listing.title,
        url: listing.url,
        latitude: listing.latitude,
        longitude: listing.longitude,
        nightly_ugx: listing.nightly_ugx,
        nightly_display: listing.nightly_display,
        primary_image: listing.primary_image,
        review_count: listing.review_count,
        review_average: listing.review_average
      }));
    res.set('Cache-Control', 'public, max-age=60');
    return res.json({ ok: true, pins, total: result.total, marker: SHORT_TERM_MARKER });
  } catch (error) {
    return fail(res, error, 'Short term map is unavailable');
  }
});

// What short term contributes to the site-wide property total.
router.get('/summary', async (_req, res) => {
  try {
    const total = await loadShortTermPublicCount(db);
    res.set('Cache-Control', 'public, max-age=60');
    return res.json({
      ok: true,
      marker: SHORT_TERM_MARKER,
      short_term_total: total,
      counts_towards_site_total: true
    });
  } catch (error) {
    return fail(res, error, 'Short term summary is unavailable');
  }
});

// ---------------------------------------------------------------------------
// One listing
// ---------------------------------------------------------------------------

router.get('/listings/:slug', async (req, res) => {
  try {
    const listing = await getShortTermListing(db, req.params.slug, { directContact: true });
    if (!listing) return res.status(404).json({ ok: false, error: 'Listing not found' });

    const quote = quoteStay(listing, {
      checkIn: req.query.check_in,
      checkOut: req.query.check_out,
      guests: req.query.guests
    });
    const availability = isStayAvailable(
      listing.availability,
      req.query.check_in,
      req.query.check_out
    );

    const reviews = shortTermReviewsEnabled()
      ? await listPublishedReviews(db, listing.id)
      : [];

    db.query('UPDATE st_listing SET view_count = view_count + 1 WHERE id = $1::uuid', [listing.id])
      .catch(() => null);

    res.set('Cache-Control', 'public, max-age=60');
    return res.json({
      ok: true,
      marker: SHORT_TERM_MARKER,
      listing,
      quote,
      availability,
      reviews,
      reviews_open: shortTermReviewsEnabled()
    });
  } catch (error) {
    return fail(res, error, 'Listing is unavailable');
  }
});

// ---------------------------------------------------------------------------
// Guest enquiry
//
// The response hands back the host's phone and WhatsApp link, and nothing
// else: no email, no street, no exact pin. makaug does not relay the message,
// does not follow it up, and never reports back whether the host replied.
// ---------------------------------------------------------------------------

router.post('/listings/:id/contact-clicks', writeLimiter, async (req, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ ok: false, error: 'Unknown listing' });
    const listing = await getShortTermListing(db, req.params.id, { directContact: true });
    if (!listing || !listing.direct_contact) return res.status(404).json({ ok: false, error: 'Listing not found' });
    await recordStayContactClick(db, listing.id, req.body || {});
    return res.json({ ok: true });
  } catch (error) {
    return fail(res, error, 'Could not record that');
  }
});

router.post('/listings/:id/enquiries', writeLimiter, async (req, res) => {
  try {
    if (!isUuid(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Unknown listing' });
    }
    const listing = await getShortTermListing(db, req.params.id, { includeContact: true });
    if (!listing) return res.status(404).json({ ok: false, error: 'Listing not found' });

    const lead = await recordShortTermLead(db, listing.id, req.body || {});

    // Same enquiry in the one Lead Centre, marked contact_shown: the guest has
    // the host's details and makaug steps out, as above.
    const crmLead = await createLead(db, {
      contact: {
        name: cleanStText(req.body?.guest_name),
        phone: cleanStText(req.body?.guest_phone),
        email: cleanStText(req.body?.guest_email),
        preferredContactChannel: cleanStText(req.body?.channel) || 'whatsapp',
        roleType: 'short_stay_guest'
      },
      source: 'short_term_enquiry',
      leadType: 'short_term_enquiry',
      channel: cleanStText(req.body?.channel) || null,
      category: 'short_term',
      location: [listing.area, listing.district].filter(Boolean).join(', ') || null,
      message: cleanStText(req.body?.message) || `Short-stay enquiry: ${listing.title || listing.id}`,
      metadata: {
        st_listing_id: listing.id,
        st_lead_id: lead.id,
        check_in: req.body?.check_in || null,
        check_out: req.body?.check_out || null,
        party_size: req.body?.party_size || null
      }
    });
    if (crmLead?.id && !crmLead._isRepeat) {
      await recordLeadHandoff(db, crmLead.id, { status: 'contact_shown', detail: { summary: 'Guest shown the host\'s contact details.' } });
    }

    return res.status(201).json({
      ok: true,
      marker: SHORT_TERM_MARKER,
      enquiry: lead,
      contact: listing.contact,
      host_name: listing.host_name,
      next_step: 'Contact the host directly using the details above. makaug does not pass messages on, take bookings or hold any money.'
    });
  } catch (error) {
    return fail(res, error, 'Enquiry could not be recorded');
  }
});

// ---------------------------------------------------------------------------
// Reviews and scores under a privately listed place
// ---------------------------------------------------------------------------

router.get('/listings/:id/reviews', async (req, res) => {
  try {
    if (!shortTermReviewsEnabled()) return res.json({ ok: true, reviews: [], reviews_open: false });
    if (!isUuid(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Unknown listing' });
    }
    const reviews = await listPublishedReviews(db, req.params.id, req.query.limit);
    res.set('Cache-Control', 'public, max-age=120');
    return res.json({ ok: true, reviews, reviews_open: true, marker: SHORT_TERM_MARKER });
  } catch (error) {
    return fail(res, error, 'Reviews are unavailable');
  }
});

router.post('/listings/:id/reviews', writeLimiter, async (req, res) => {
  try {
    if (!shortTermReviewsEnabled()) {
      return res.status(404).json({ ok: false, error: 'Reviews are not open' });
    }
    if (!isUuid(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Unknown listing' });
    }
    const listing = await getShortTermListing(db, req.params.id);
    if (!listing) return res.status(404).json({ ok: false, error: 'Listing not found' });

    const review = await submitShortTermReview(db, listing.id, req.body || {});
    return res.status(201).json({
      ok: true,
      marker: SHORT_TERM_MARKER,
      review,
      message: 'Thanks. Your review goes to a moderator before it appears under this place.'
    });
  } catch (error) {
    return fail(res, error, 'Review could not be saved');
  }
});

router.post('/listings/:id/reports', writeLimiter, async (req, res) => {
  try {
    if (!isUuid(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Unknown listing' });
    }
    const listing = await getShortTermListing(db, req.params.id);
    if (!listing) return res.status(404).json({ ok: false, error: 'Listing not found' });

    const report = await reportShortTermListing(db, listing.id, req.body || {});
    return res.status(201).json({ ok: true, report, marker: SHORT_TERM_MARKER });
  } catch (error) {
    return fail(res, error, 'Report could not be saved');
  }
});

// ---------------------------------------------------------------------------
// Host intake
// ---------------------------------------------------------------------------

router.post('/listings', intakeLimiter, async (req, res) => {
  try {
    if (!shortTermIntakeEnabled()) {
      return res.status(503).json({
        ok: false,
        error: 'Short term listing submissions are not open yet'
      });
    }
    const body = { ...(req.body || {}) };
    // A signed-in broker is linked as the host agent. Everyone else listing
    // from /list-property is stored as an owner. Phone matching still decides
    // whether the agent plan covers the fee.
    if (req.userAuth?.role === 'agent_broker') {
      body.host_type = 'agent';
    } else if (String(body.listed_from || '') === 'list-property') {
      body.host_type = 'owner';
    }
    const created = await createShortTermListing(db, body, {
      ip: req.clientIp || req.ip,
      hostUserId: req.userAuth?.id || null,
      listedVia: 'website',
      referralCode: body.referral_code || req.query?.ref || null
    });
    // Hosts list without an account on purpose - an account requirement is
    // what stops most Ugandan landlords listing at all. This signed, expiring
    // token is what lets them attach photos to the listing they just made,
    // without the listing id alone being enough for anyone else to.
    let uploadToken = null;
    try {
      uploadToken = createUploadToken(created.id);
    } catch (error) {
      logger.warn('Short term upload token could not be issued', {
        marker: SHORT_TERM_MARKER,
        message: error?.message
      });
    }
    let idUploadToken = null;
    try {
      idUploadToken = createIdentityUploadToken(created.id);
    } catch (error) {
      logger.warn('Short term ID upload token could not be issued', {
        marker: SHORT_TERM_MARKER,
        message: error?.message
      });
    }
    const idUploadUrl = identityUploadPath(created.id, idUploadToken);
    return res.status(201).json({
      ok: true,
      marker: SHORT_TERM_MARKER,
      listing: created,
      upload_token: uploadToken,
      id_upload_token: idUploadToken,
      id_upload_url: idUploadUrl,
      id_upload_expires_days: 30,
      photos_ready: photoUploadReady(),
      next_step: created.listing_fee_included_in_agent_plan
        ? 'Your place is with our team for review. Short stays are included in your agent plan (UGX 50,000 a month), so there is no separate short-stay fee and no free days. makaug takes no commission on any stay.'
        : `Your place is with our team for review. The listing fee is ${formatUgx(LISTING_FEE_UGX)} a month, with no free days, payable once the listing is approved. makaug takes no commission on any stay.`
    });
  } catch (error) {
    return fail(res, error, 'Listing could not be saved');
  }
});

// ---------------------------------------------------------------------------
// Staff-assisted intake.
//
// Most Ugandan hosts will not fill in a four step form on a phone, on mobile
// data, for a site they have not heard of. So whoever is building supply sits
// with the host, enters it for them and takes the photos on their own phone.
// That is how this section actually gets its first hundred places.
//
// The listing is flagged staff_assisted and records who typed it. It then goes
// through EXACTLY the same two gates as anything else - and because King
// review is admin-only, a moderator cannot enter a listing and then wave their
// own work through.
// ---------------------------------------------------------------------------

router.post('/staff/listings', requireStaffAccess, async (req, res) => {
  try {
    const created = await createShortTermListing(db, req.body || {}, {
      ip: req.clientIp || req.ip,
      listedVia: 'staff_assisted',
      enteredByStaffId: req.staffAuth?.userId || null,
      enteredByStaffName: [req.userAuth?.first_name, req.userAuth?.last_name]
        .filter(Boolean).join(' ').trim() || req.staffAuth?.userId || null,
      referralCode: req.body?.referral_code || null,
      acquisitionNotes: req.body?.acquisition_notes || null
    });

    let uploadToken = null;
    try {
      uploadToken = createUploadToken(created.id);
    } catch (error) {
      logger.warn('Short term upload token could not be issued for staff intake', {
        marker: SHORT_TERM_MARKER,
        message: error?.message
      });
    }

    logger.info('Short term listing entered by staff on a host behalf', {
      marker: SHORT_TERM_MARKER,
      listingId: created.id,
      reference: created.reference,
      by: req.staffAuth?.userId
    });

    return res.status(201).json({
      ok: true,
      marker: SHORT_TERM_MARKER,
      listing: created,
      upload_token: uploadToken,
      photos_ready: photoUploadReady(),
      next_step: 'Saved and in the review queue. Add the photos now while you are still with the host.'
    });
  } catch (error) {
    return fail(res, error, 'Listing could not be saved');
  }
});

// Lets the intake form show the same validation the server enforces, before
// a colleague sitting in someone's living room loses the lot to a 400.
router.post('/staff/listings/validate', requireStaffAccess, (req, res) => {
  const result = validateListingSubmission(req.body || {});
  return res.json({ ok: true, valid: result.ok, errors: result.errors, marker: SHORT_TERM_MARKER });
});

// ---------------------------------------------------------------------------
// Listing photos
//
// One photo per request. A host on Kampala mobile data sees each photo land
// rather than staring at one large request that either all works or all fails.
// ---------------------------------------------------------------------------

const photoLimiter = rateLimit({
  keyGenerator: rateLimitClientKey,
  windowMs: 60 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many photo uploads from this connection. Try again later.' }
});

router.post('/listings/:id/photos', photoLimiter, async (req, res) => {
  try {
    if (!shortTermIntakeEnabled()) {
      return res.status(503).json({ ok: false, error: 'Short term listing submissions are not open yet' });
    }
    if (!isUuid(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Unknown listing' });
    }
    const photo = await attachListingPhoto(db, req.params.id, {
      dataUrl: req.body?.data_url,
      caption: req.body?.caption,
      token: req.body?.upload_token
    });
    return res.status(201).json({ ok: true, marker: SHORT_TERM_MARKER, photo });
  } catch (error) {
    return fail(res, error, 'Photo could not be saved');
  }
});

router.get('/listings/:id/photos', async (req, res) => {
  try {
    if (!isUuid(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Unknown listing' });
    }
    const photos = await listListingPhotos(db, req.params.id);
    res.set('Cache-Control', 'public, max-age=60');
    return res.json({ ok: true, photos, marker: SHORT_TERM_MARKER });
  } catch (error) {
    return fail(res, error, 'Photos are unavailable');
  }
});

const identityUploadLimiter = rateLimit({
  keyGenerator: rateLimitClientKey,
  windowMs: 60 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many ID uploads from this connection. Try again later.' }
});

router.get('/listings/:id/identity', identityUploadLimiter, async (req, res) => {
  try {
    if (!isUuid(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Unknown listing' });
    }
    const token = req.query?.t || req.query?.token || req.query?.upload_token;
    const payload = await identityUploadContext(db, req.params.id, token);
    res.set('Cache-Control', 'private, no-store');
    return res.json({ ok: true, marker: SHORT_TERM_MARKER, ...payload });
  } catch (error) {
    return fail(res, error, 'This ID upload link is not valid');
  }
});

router.post('/listings/:id/identity', identityUploadLimiter, async (req, res) => {
  try {
    if (!shortTermIntakeEnabled()) {
      return res.status(503).json({ ok: false, error: 'Short term listing submissions are not open yet' });
    }
    if (!isUuid(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Unknown listing' });
    }
    const token = req.body?.upload_token || req.body?.t || req.body?.token || req.query?.t;
    const saved = await attachHostIdentity(db, req.params.id, req.body || {}, { token });
    return res.status(201).json({
      ok: true,
      marker: SHORT_TERM_MARKER,
      reference: saved.reference,
      has_id_document: saved.has_id_document === true
    });
  } catch (error) {
    return fail(res, error, 'That ID could not be saved');
  }
});

// ---------------------------------------------------------------------------
// Date requests. One message per event. No guest payment is taken here.
// ---------------------------------------------------------------------------

router.post('/listings/:id/requests', writeLimiter, async (req, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ ok: false, error: 'Unknown listing' });
    const request = await createBookingRequest(db, req.params.id, req.body || {});
    return res.status(201).json({ ok: true, marker: SHORT_TERM_MARKER, ...request, payment_line: PAYMENT_LINE });
  } catch (error) {
    return fail(res, error, 'Request could not be saved');
  }
});

router.get('/requests/:reference', async (req, res) => {
  try {
    const request = await guestRequestView(db, String(req.params.reference || '').trim(), req.query.t);
    res.set('Cache-Control', 'private, no-store');
    return res.json({ ok: true, request, payment_line: PAYMENT_LINE });
  } catch (error) {
    return fail(res, error, 'Request is unavailable');
  }
});

router.post('/requests/:reference/review', writeLimiter, async (req, res) => {
  try {
    const review = await submitVerifiedReview(db, String(req.params.reference || '').trim(), req.body?.token || req.query.t, req.body || {});
    return res.status(201).json({ ok: true, review, verified_stay_label: 'Verified stay' });
  } catch (error) {
    return fail(res, error, 'Review could not be saved');
  }
});

router.get('/listings/:id/calendar.ics', async (req, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).type('text/plain').send('Unknown listing');
    const ics = await listingIcs(db, req.params.id);
    res.set('Content-Type', 'text/calendar; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=300');
    return res.send(ics);
  } catch (error) {
    return fail(res, error, 'Calendar is unavailable');
  }
});

router.get('/host/session', async (req, res) => {
  try {
    const session = await hostSession(db, req.query.t);
    res.set('Cache-Control', 'private, no-store');
    return res.json({ ok: true, ...session, payment_line: PAYMENT_LINE });
  } catch (error) {
    return fail(res, error, 'Host link is not valid');
  }
});

router.post('/host/requests/:reference', writeLimiter, async (req, res) => {
  try {
    const decision = String(req.body?.decision || '').trim();
    if (decision !== 'accept' && decision !== 'decline') {
      return res.status(400).json({ ok: false, error: 'Say accept or decline' });
    }
    const result = await hostDecideByToken(db, String(req.params.reference || '').trim(), req.body?.token, decision);
    return res.json({ ok: true, ...result, payment_line: PAYMENT_LINE });
  } catch (error) {
    return fail(res, error, 'Decision could not be saved');
  }
});

router.post('/host/price', writeLimiter, async (req, res) => {
  try {
    const result = await updateHostPrice(db, req.body?.token, req.body?.nightly_ugx);
    return res.json({ ok: true, ...result });
  } catch (error) {
    return fail(res, error, 'Price could not be saved');
  }
});

router.post('/host/availability', writeLimiter, async (req, res) => {
  try {
    const result = await updateHostAvailability(db, req.body?.token, req.body || {});
    return res.json({ ok: true, ...result });
  } catch (error) {
    return fail(res, error, 'Availability could not be saved');
  }
});

router.post('/host/ical', writeLimiter, async (req, res) => {
  try {
    const result = await saveIcalUrl(db, req.body?.token, req.body?.url);
    return res.json({ ok: true, ...result });
  } catch (error) {
    return fail(res, error, 'Calendar could not be imported');
  }
});

router.post('/host/photos', writeLimiter, async (req, res) => {
  try {
    const session = await hostSession(db, req.body?.token);
    const token = createUploadToken(session.listing.id, { ttlMs: HOST_PHOTO_TTL_MS });
    const photo = await attachListingPhoto(db, session.listing.id, {
      dataUrl: req.body?.data_url,
      caption: req.body?.caption,
      token
    });
    return res.status(201).json({ ok: true, photo });
  } catch (error) {
    return fail(res, error, 'Photo could not be saved');
  }
});

router.get('/staff/booking-requests', requireStaffAccess, async (req, res) => {
  try {
    const requests = await listStaffRequests(db);
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, requests, payment_line: PAYMENT_LINE });
  } catch (error) {
    return fail(res, error, 'Requests are unavailable');
  }
});

router.post('/staff/booking-requests/sweep', requireStaffAccess, async (req, res) => {
  try {
    const result = await sweepStayRequests(db);
    return res.json({ ok: true, ...result });
  } catch (error) {
    return fail(res, error, 'Sweep failed');
  }
});

router.post('/staff/booking-requests/:reference/close', requireStaffAccess, async (req, res) => {
  try {
    const result = await staffCloseStayRequest(db, req.params.reference);
    return res.json({ ok: true, ...result });
  } catch (error) {
    return fail(res, error, 'Could not close the request');
  }
});

// ---------------------------------------------------------------------------
// Staff review queue
// ---------------------------------------------------------------------------

const NEEDS_PRICE_SQL = `(l.moderation_stage NOT IN ('rejected', 'suspended', 'draft')
  AND l.reference <> 'ST-000001'
  AND (COALESCE(l.base_nightly_ugx, 0) = 0 OR COALESCE(l.extra_fields->>'price_on_application', '') = 'true'))`;

router.get('/staff/queue', requireStaffAccess, async (req, res) => {
  try {
    const requested = String(req.query.stage || req.query.status || '').trim();
    // 'needs_price' is a list, not a stage: every stay still waiting for or showing
    // "price on request", so whoever checks the source posts can chase the price.
    // It empties itself as prices are filled in.
    const needsPrice = requested === 'needs_price';
    const stage = needsPrice ? 'needs_price' : (Object.keys(STAGES).includes(requested) ? requested : 'submitted');
    const result = await db.query(
      `SELECT l.id, l.reference, l.slug, l.title, l.district, l.area, l.status,
              l.moderation_stage, l.king_facts_confirmed,
              l.base_nightly_ugx, l.host_name, l.host_phone, l.host_type,
              l.right_to_let_declared, l.right_to_let_reference,
              l.listing_fee_status, l.preferred_payment_method,
              l.staff_reviewed_by, l.staff_reviewed_at,
              l.king_reviewed_by, l.king_reviewed_at,
              l.listed_via, l.entered_by_staff_name, l.referral_code,
              l.source,
              l.extra_fields->>'found_online_label' AS found_online_label,
              l.extra_fields->>'source_url' AS source_url,
              l.extra_fields->>'source_post_url' AS source_post_url,
              l.extra_fields->>'youtube_url' AS youtube_url,
              l.extra_fields->>'tiktok_url' AS tiktok_url,
              l.extra_fields->>'source_platform' AS source_platform,
              l.extra_fields->>'youtube_video_id' AS youtube_video_id,
              l.extra_fields->>'youtube_hqdefault_url' AS youtube_hqdefault_url,
              jsonb_build_object('price_on_application', COALESCE(l.extra_fields->>'price_on_application', '') = 'true') AS extra_fields,
              l.listed_at, l.expires_at, l.created_at,
              COALESCE(m.photo_count, 0)::int AS photo_count,
              cover.url AS cover_url,
              (
                COALESCE(l.do_not_message, FALSE)
                OR LOWER(COALESCE(l.extra_fields->>'do_not_message', '')) IN ('true', 't', '1', 'yes')
                OR COALESCE(l.extra_fields->>'found_online_label', '') <> ''
                OR l.source = 'imported'
              ) AS do_not_message
       FROM st_listing l
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS photo_count FROM st_listing_media WHERE listing_id = l.id
       ) m ON TRUE
       LEFT JOIN LATERAL (
         SELECT url FROM st_listing_media
         WHERE listing_id = l.id
         ORDER BY is_primary DESC, sort_order ASC
         LIMIT 1
       ) cover ON TRUE
       WHERE (CASE WHEN $1 = 'needs_price'
                   THEN ${NEEDS_PRICE_SQL}
                   ELSE l.moderation_stage = $1 END)
          OR ($1 = 'submitted' AND l.reference = 'ST-000001')
       ORDER BY l.created_at DESC
       LIMIT 200`,
      [stage]
    );

    // So the queue screen can show both gates at once.
    const counts = await db.query(
      `SELECT moderation_stage, COUNT(*)::int AS total
       FROM st_listing GROUP BY moderation_stage
       UNION ALL
       SELECT 'needs_price', COUNT(*)::int FROM st_listing l WHERE ${NEEDS_PRICE_SQL}`
    );

    res.set('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      marker: SHORT_TERM_MARKER,
      stage,
      stage_label: needsPrice ? 'Needs a nightly price' : STAGES[stage],
      listings: result.rows.map((row) => {
        const sourceUrl = publicSourceUrl(row);
        const media = row.cover_url ? [{ url: row.cover_url }] : [];
        const preview = staffPreviewImage(row, media);
        return {
          ...row,
          source_url: sourceUrl,
          source_platform: row.source_platform || null,
          cover_url: preview.cover_url,
          cover_kind: preview.cover_kind,
          preview_placeholder: preview.preview_placeholder === true,
          photo_count: usableShortStayPhotoCount(row, media)
        };
      }),
      counts: counts.rows.reduce((acc, row) => {
        acc[row.moderation_stage] = row.total;
        return acc;
      }, {})
    });
  } catch (error) {
    return fail(res, error, 'Short term queue is unavailable');
  }
});

// ---------------------------------------------------------------------------
// GATE ONE: the staff moderator.
//
// A moderator screens the listing and hands it on. There is no decision here
// that publishes anything - the furthest this endpoint can move a listing is
// into king_review.
// ---------------------------------------------------------------------------

router.post('/staff/listings/:id/decision', requireStaffAccess, async (req, res) => {
  try {
    if (!isUuid(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Unknown listing' });
    }
    const action = String(req.body?.action || req.body?.decision || '').trim();
    if (!Object.keys(STAFF_ACTIONS).includes(action)) {
      return res.status(400).json({
        ok: false,
        error: `A moderator can only: ${Object.keys(STAFF_ACTIONS).join(', ')}.`
      });
    }
    if (action === 'request_changes') {
      const gate = await db.query(
        'SELECT do_not_message, extra_fields FROM st_listing WHERE id = $1::uuid',
        [req.params.id]
      );
      if (listingDoNotMessage(gate.rows[0])) {
        return res.status(409).json({
          ok: false,
          error: 'This stay was found online. Nothing is sent to the host.'
        });
      }
    }
    const listing = await applyStaffDecision(db, req.params.id, {
      action,
      checklist: req.body?.checklist,
      reason: String(req.body?.reason || '').trim().slice(0, 500) || null,
      notes: String(req.body?.notes || '').trim().slice(0, 2000) || null,
      actor: { userId: req.staffAuth?.userId, role: req.staffAuth?.role }
    });
    let payLink = null;
    if (action === 'approve' && listing?.id) {
      const hostGate = await db.query(
        'SELECT do_not_message, extra_fields FROM st_listing WHERE id = $1::uuid',
        [listing.id]
      );
      if (!listingDoNotMessage(hostGate.rows[0])) {
        payLink = await sendShortTermPayLink(listing.id, 'staff_approval').catch((error) => ({ error: error.message }));
      }
    }
    return res.json({
      ok: true,
      marker: SHORT_TERM_MARKER,
      listing,
      pay_link: payLink,
      note: action === 'approve'
        ? 'Approved. This short stay is live now.'
        : action === 'pass_to_king'
          ? 'Sent for King review. It stays off the public site until the King approves it.'
          : undefined
    });
  } catch (error) {
    return fail(res, error, 'Decision could not be saved');
  }
});

// ---------------------------------------------------------------------------
// GATE TWO: King review.
//
// Admin or super admin only. This is the only endpoint in the codebase that
// can set king_facts_confirmed, and the public query will not show a listing
// without it.
// ---------------------------------------------------------------------------

router.post('/staff/listings/:id/king-decision', requireAdminApiKey, async (req, res) => {
  try {
    if (!isUuid(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Unknown listing' });
    }
    const action = String(req.body?.action || req.body?.decision || '').trim();
    if (!Object.keys(KING_ACTIONS).includes(action)) {
      return res.status(400).json({
        ok: false,
        error: `King review can only: ${Object.keys(KING_ACTIONS).join(', ')}.`
      });
    }
    const gate = await db.query(
      'SELECT do_not_message, extra_fields FROM st_listing WHERE id = $1::uuid',
      [req.params.id]
    );
    const silentHost = listingDoNotMessage(gate.rows[0]);
    const listing = await applyKingDecision(db, req.params.id, {
      action,
      checklist: req.body?.checklist,
      overrides: req.body?.overrides,
      factsConfirmed: req.body?.facts_confirmed === true || req.body?.facts_confirmed === 'true',
      reason: String(req.body?.reason || '').trim().slice(0, 500) || null,
      notes: String(req.body?.notes || '').trim().slice(0, 2000) || null,
      actor: {
        userId: req.adminAuth?.userId || req.adminAuth?.type || 'king',
        role: req.adminAuth?.role || 'king'
      }
    });
    let payLink = null;
    if (action === 'approve' && listing?.id && !silentHost) {
      payLink = await sendShortTermPayLink(listing.id, 'king_approval').catch((error) => ({ error: error.message }));
    }
    return res.json({ ok: true, marker: SHORT_TERM_MARKER, listing, pay_link: payLink });
  } catch (error) {
    return fail(res, error, 'Decision could not be saved');
  }
});

/**
 * Ask the host for the listing fee: a makaug.com/pay link (card or MoMo) on
 * WhatsApp. Reuses the open link if one was already sent. Nothing is sent if
 * the fee is already paid or waived.
 */
async function sendShortTermPayLink(listingId, actor, to = '') {
  const row = (await db.query(
    'SELECT listing_fee_status, host_phone, do_not_message, extra_fields FROM st_listing WHERE id = $1::uuid',
    [listingId]
  )).rows[0];
  if (!row) return { skipped: 'not_found' };
  if (listingDoNotMessage(row)) return { skipped: 'do_not_message' };
  if (['paid', 'waived'].includes(String(row.listing_fee_status))) return { skipped: `fee_${row.listing_fee_status}` };
  const payLinks = require('../services/payLinkService');
  const created = await payLinks.createPayLink(db, { purpose: 'short_term_fee', st_listing_id: listingId }, actor);
  const recipient = String(to || row.host_phone || '').replace(/\D+/g, '');
  const sent = recipient.length >= 9 ? await payLinks.sendPayLink(db, { code: created.link.code, to: recipient, actor }) : { status: 'no_number' };
  await db.query(`UPDATE st_listing SET listing_fee_status = 'pending' WHERE id = $1::uuid AND listing_fee_status = 'unpaid'`, [listingId]).catch(() => null);
  return { url: created.url, code: created.link.code, reused: created.reused, sent };
}

router.post('/staff/listings/:id/pay-link', requireStaffAccess, async (req, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ ok: false, error: 'Unknown listing' });
    const result = await sendShortTermPayLink(req.params.id, req.staffAuth?.userId || 'staff', req.body?.to);
    if (result.skipped) {
      const error = result.skipped === 'do_not_message'
        ? 'This stay was found online. Nothing is sent to the host.'
        : result.skipped === 'not_found'
          ? 'Listing not found'
          : `The fee is already ${result.skipped.replace('fee_', '')}`;
      return res.status(409).json({ ok: false, error });
    }
    return res.json({ ok: true, ...result });
  } catch (error) {
    return fail(res, error, 'The payment link could not be sent');
  }
});

// What is still outstanding on a listing, plus who has touched it.
router.get('/staff/listings/:id/review', requireStaffAccess, async (req, res) => {
  try {
    if (!isUuid(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Unknown listing' });
    }
    const result = await db.query(
      `SELECT l.*, COALESCE(m.photo_count, 0)::int AS photo_count
       FROM st_listing l
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS photo_count FROM st_listing_media WHERE listing_id = l.id
       ) m ON TRUE
       WHERE l.id = $1::uuid LIMIT 1`,
      [req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ ok: false, error: 'Listing not found' });
    const row = result.rows[0];

    const photos = await listListingPhotos(db, req.params.id);
    const doNotMessage = listingDoNotMessage(row);
    const preview = staffPreviewImage(row, photos);
    const staffPhotos = sanitizeStaffPhotos(photos, row);
    const photoCount = usableShortStayPhotoCount(row, staffPhotos);
    const automated = buildAutomatedChecklist(row, { photoCount });
    const saved = normalizeChecklist(row.moderation_checklist);
    const combined = normalizeChecklist({ ...automated, ...saved });

    res.set('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      marker: SHORT_TERM_MARKER,
      listing: {
        id: String(row.id),
        reference: row.reference,
        title: row.title,
        description: row.description,
        district: row.district,
        area: row.area,
        address: row.address,
        place_type: row.place_type,
        property_type: row.property_type,
        bedrooms: row.bedrooms,
        beds: row.beds,
        bathrooms: row.bathrooms,
        max_guests: row.max_guests,
        cleaning_fee_ugx: Number(row.cleaning_fee_ugx || 0),
        min_nights: row.min_nights,
        house_rules: row.house_rules,
        host_name: row.host_name,
        host_phone: row.host_phone,
        base_nightly_ugx: Number(row.base_nightly_ugx || 0),
        photo_count: photoCount,
        status: row.status,
        moderation_stage: row.moderation_stage,
        stage_label: STAGES[row.moderation_stage] || row.moderation_stage,
        king_facts_confirmed: row.king_facts_confirmed === true,
        staff_reviewed_by: row.staff_reviewed_by,
        staff_reviewed_at: row.staff_reviewed_at,
        king_reviewed_by: row.king_reviewed_by,
        king_reviewed_at: row.king_reviewed_at,
        listing_fee_status: row.listing_fee_status,
        source: row.source,
        found_online_label: row.extra_fields && row.extra_fields.found_online_label ? row.extra_fields.found_online_label : null,
        do_not_message: doNotMessage,
        // The desk shows a blank price box and "POA" on the card from this flag.
        // Without it a saved POA came back as the old number after a reload.
        extra_fields: {
          price_on_application: Boolean(row.extra_fields && (row.extra_fields.price_on_application === true || row.extra_fields.price_on_application === 'true'))
        },
        // The King should know whether a host filled this in or a colleague
        // typed it. A staff-assisted listing has not had an independent first
        // pair of eyes on it.
        listed_via: row.listed_via,
        entered_by_staff_name: row.entered_by_staff_name,
        referral_code: row.referral_code,
        acquisition_notes: row.acquisition_notes,
        source_url: publicSourceUrl(row),
        source_platform: (row.extra_fields && row.extra_fields.source_platform) || null,
        cover_url: preview.cover_url,
        cover_kind: preview.cover_kind,
        preview_placeholder: preview.preview_placeholder === true
      },
      identity: staffIdentitySummary(row, combined),
      photos: staffPhotos,
      checks: REVIEW_CHECKS,
      checklist: combined,
      automated,
      outstanding: missingChecks(combined),
      history: await loadModerationHistory(db, req.params.id)
    });
  } catch (error) {
    return fail(res, error, 'Review details are unavailable');
  }
});

router.get('/staff/listings/:id/id-document', requireStaffAccess, async (req, res) => {
  try {
    if (refuseNonKing(req, res)) return undefined;
    if (!isUuid(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Unknown listing' });
    }
    const payload = await buildStaffIdentityDocumentPayload(db, req.params.id, {
      actorId: req.staffAuth?.userId || req.userAuth?.id || null,
      actorRole: req.staffAuth?.role || req.userAuth?.role || 'staff'
    });
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, marker: SHORT_TERM_MARKER, ...payload });
  } catch (error) {
    return fail(res, error, 'ID document is unavailable');
  }
});

router.post('/staff/listings/:id/facts', requireStaffAccess, async (req, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ ok: false, error: 'Unknown listing' });
    const updated = await updateListingFacts(db, req.params.id, req.body || {}, {
      userId: req.staffAuth?.userId,
      role: req.staffAuth?.role
    });
    return res.json({
      ok: true,
      marker: SHORT_TERM_MARKER,
      listing: {
        id: String(updated.id),
        reference: updated.reference,
        title: updated.title,
        description: updated.description,
        district: updated.district,
        area: updated.area,
        address: updated.address,
        place_type: updated.place_type,
        property_type: updated.property_type,
        bedrooms: updated.bedrooms,
        beds: updated.beds,
        bathrooms: updated.bathrooms,
        max_guests: updated.max_guests,
        cleaning_fee_ugx: Number(updated.cleaning_fee_ugx || 0),
        min_nights: updated.min_nights,
        house_rules: updated.house_rules,
        host_name: updated.host_name,
        host_phone: updated.host_phone,
        base_nightly_ugx: Number(updated.base_nightly_ugx || 0),
        extra_fields: {
          price_on_application: Boolean(updated.extra_fields && (updated.extra_fields.price_on_application === true || updated.extra_fields.price_on_application === 'true'))
        },
        moderation_stage: updated.moderation_stage,
        do_not_message: listingDoNotMessage(updated)
      }
    });
  } catch (error) {
    return fail(res, error, 'Facts could not be saved');
  }
});

router.post('/staff/listings/:id/payment', requireStaffAccess, async (req, res) => {
  try {
    if (!isUuid(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Unknown listing' });
    }
    const status = String(req.body?.status || '').trim();
    if (!['paid', 'pending', 'failed', 'refunded', 'waived'].includes(status)) {
      return res.status(400).json({ ok: false, error: 'Unsupported payment status' });
    }
    const method = String(req.body?.method || '').trim();
    const reference = String(req.body?.provider_reference || '').trim().slice(0, 200) || null;

    const client = await db.getClient();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE st_listing_payment
         SET status = $2,
             provider_reference = COALESCE($3, provider_reference),
             method = COALESCE(NULLIF($4, ''), method),
             recorded_by = $5
         WHERE listing_id = $1::uuid`,
        [req.params.id, status, reference, method, req.staffAuth?.userId || 'staff']
      );
      const listingFeeStatus = status === 'paid' ? 'paid' : status === 'waived' ? 'waived' : 'pending';
      const updated = await client.query(
        `UPDATE st_listing
         SET listing_fee_status = $2,
             listing_term_months = CASE WHEN $2 = 'paid' THEN $3 ELSE listing_term_months END,
             listing_fee_ugx = CASE WHEN $2 = 'paid' THEN $4 ELSE listing_fee_ugx END,
             expires_at = CASE
               WHEN $2 = 'waived' THEN NULL
               WHEN $2 = 'paid'
                 THEN COALESCE(listed_at, NOW()) + ($3 || ' months')::interval
               ELSE expires_at
             END
         WHERE id = $1::uuid
         RETURNING id, listing_fee_status, expires_at`,
        [req.params.id, listingFeeStatus, LISTING_TERM_MONTHS, Number(req.body?.amount_ugx || LISTING_FEE_UGX)]
      );
      await client.query('COMMIT');
      if (!updated.rows.length) return res.status(404).json({ ok: false, error: 'Listing not found' });
      // Money recorded by hand goes in the same ledger as everything else.
      let ledger = null;
      if (status === 'paid') {
        const ledgerMethod = { mtn_mobile_money: 'mtn_momo', airtel_money: 'airtel_money', bank_transfer: 'bank_transfer', cash: 'cash' }[method] || '';
        const fee = (await db.query('SELECT listing_fee_ugx, host_name, host_phone FROM st_listing WHERE id = $1::uuid', [req.params.id])).rows[0] || {};
        try {
          const revenue = require('../services/revenueService');
          const entry = await revenue.recordEntry(db, {
            direction: 'in', kind: 'short_term_fee', method: ledgerMethod, amount: Number(req.body?.amount_ugx || fee.listing_fee_ugx || LISTING_FEE_UGX),
            reference, payer_name: fee.host_name, payer_phone: fee.host_phone,
            note: String(req.body?.note || '').trim() || `Short stay fee recorded by ${req.staffAuth?.userId || 'staff'}`
          }, req.staffAuth?.userId || 'staff');
          await db.query('UPDATE revenue_entries SET st_listing_id = $2::uuid WHERE id = $1', [entry.id, req.params.id]);
          await db.query(`UPDATE pay_links SET status = 'paid', paid_method = $2, paid_at = NOW(), entry_id = $3, updated_at = NOW()
                            WHERE st_listing_id = $1::uuid AND status = 'open'`, [req.params.id, ledgerMethod || 'manual', entry.id]);
          ledger = { recorded: true, entry_id: entry.id };
        } catch (error) {
          ledger = { recorded: false, error: error.message };
        }
      }
      return res.json({ ok: true, listing: updated.rows[0], ledger });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    return fail(res, error, 'Payment could not be recorded');
  }
});

router.get('/staff/listings/:id/leads', requireStaffAccess, async (req, res) => {
  try {
    if (!isUuid(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Unknown listing' });
    }
    const result = await db.query(
      `SELECT id, guest_name, guest_phone, guest_email, party_size,
              check_in, check_out, message, channel, created_at
       FROM st_lead WHERE listing_id = $1::uuid
       ORDER BY created_at DESC LIMIT 200`,
      [req.params.id]
    );
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, leads: result.rows, marker: SHORT_TERM_MARKER });
  } catch (error) {
    return fail(res, error, 'Enquiries are unavailable');
  }
});

router.get('/staff/reviews', requireStaffAccess, async (req, res) => {
  try {
    const status = ['pending', 'published', 'rejected'].includes(String(req.query.status || '').trim())
      ? String(req.query.status).trim()
      : 'pending';
    const result = await db.query(
      `SELECT r.id, r.listing_id, l.title AS listing_title, l.slug AS listing_slug,
              r.reviewer_name, r.rating, r.comment, r.stayed_on, r.status, r.created_at
       FROM st_review r
       JOIN st_listing l ON l.id = r.listing_id
       WHERE r.status = $1
       ORDER BY r.created_at DESC LIMIT 200`,
      [status]
    );
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, reviews: result.rows, status, marker: SHORT_TERM_MARKER });
  } catch (error) {
    return fail(res, error, 'Review queue is unavailable');
  }
});

router.post('/staff/reviews/:id/decision', requireStaffAccess, async (req, res) => {
  try {
    if (!isUuid(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Unknown review' });
    }
    const decision = String(req.body?.decision || '').trim();
    if (!['publish', 'reject'].includes(decision)) {
      return res.status(400).json({ ok: false, error: 'Decision must be publish or reject' });
    }
    const result = await db.query(
      `UPDATE st_review
       SET status = $2,
           published_at = CASE WHEN $2 = 'published' THEN NOW() ELSE NULL END,
           moderation_note = $3
       WHERE id = $1::uuid
       RETURNING id, status, published_at`,
      [
        req.params.id,
        decision === 'publish' ? 'published' : 'rejected',
        String(req.body?.note || '').trim().slice(0, 500) || null
      ]
    );
    if (!result.rows.length) return res.status(404).json({ ok: false, error: 'Review not found' });
    return res.json({ ok: true, review: result.rows[0] });
  } catch (error) {
    return fail(res, error, 'Decision could not be saved');
  }
});

module.exports = router;
