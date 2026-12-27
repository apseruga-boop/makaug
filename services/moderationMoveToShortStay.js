'use strict';

// Moderation desk: a moderator opens Preview on a found-online (or any) row and
// picks "Short-term stay" as the listing type. The main properties table cannot
// hold that type (its CHECK allows sale/rent/land/commercial/student only), and
// short stays live in their own st_listing table. So saving or approving with
// that type moves the row into the short-stay queue the same way migration 208
// did: a new pending st_listing (submitted, not King-confirmed, so never public
// until the Short stays desk approves it), photos copied, and the properties
// row hidden (not deleted) with a pointer to the stay. Nothing is messaged.

// Same signals as listingModerationService.isFoundOnlineListing, copied so this
// module does not pull in the notification services.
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

const SHORT_STAY_TYPE_ALIASES = new Set([
  'short_term', 'shortterm', 'short_stay', 'shortstay', 'short_term_stay', 'short_term_stays', 'short_stays'
]);

function compact(value = '') {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function extraOf(row = {}) {
  const extra = row.extra_fields;
  if (extra && typeof extra === 'object' && !Array.isArray(extra)) return extra;
  if (typeof extra === 'string') {
    try {
      const parsed = JSON.parse(extra);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
      return {};
    }
  }
  return {};
}

function isShortStayListingType(value) {
  const key = compact(value).toLowerCase().replace(/[-\s]+/g, '_');
  return SHORT_STAY_TYPE_ALIASES.has(key);
}

// True when a moderation save/decision patch asks for Short-term stay.
function patchAsksForShortStay(patch = {}) {
  if (!patch || typeof patch !== 'object') return false;
  const raw = patch.listing_type ?? patch.listingType ?? patch.type ?? patch.category;
  return raw != null && isShortStayListingType(raw);
}

function slugify(value = '') {
  return compact(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
}

function stripPhones(value = '') {
  return compact(String(value || '').replace(/(\+?\s*256[\s.\-]*[37]\d{8})|(\b0[37]\d{8}\b)/g, ' '));
}

const NIGHTLY_PERIODS = new Set(['night', 'nightly', 'day', 'daily', 'per_night', 'per_day']);
const NIGHTLY_WORDS = /(per\s+night|nightly|\/\s*night|a\s+night|per\s+day|daily\s+rate)/i;

// Same rule as migration 208: a per-night (or per-day) figure is the nightly
// price; any other stored figure is kept for the moderator as POA, never
// guessed into a nightly rate.
function nightlyPriceFor(row = {}, patch = {}) {
  const extra = extraOf(row);
  const period = compact(patch.price_period ?? row.price_period ?? '').toLowerCase();
  const rawPrice = Number(patch.price ?? row.price);
  const price = Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice) : 0;
  const evidence = [patch.title ?? row.title, patch.description ?? row.description, extra.source_text, extra.source_caption, extra.source_title]
    .map((value) => compact(value)).join(' ');
  if (NIGHTLY_PERIODS.has(period) && price >= 1 && price <= 5000000) return { nightly: price, rawPrice: price, period };
  if (['month', 'mo', 'monthly', 'once'].includes(period) && NIGHTLY_WORDS.test(evidence) && price >= 20000 && price <= 2000000) {
    return { nightly: price, rawPrice: price, period };
  }
  return { nightly: 0, rawPrice: price, period };
}

function pick(patch, row, key, ...aliases) {
  for (const name of [key, ...aliases]) {
    if (patch && Object.prototype.hasOwnProperty.call(patch, name) && patch[name] != null && compact(patch[name]) !== '') {
      return patch[name];
    }
  }
  return row[key];
}

function finiteOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function positiveInt(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.round(number) : fallback;
}

// Builds the st_listing values from the stored property plus the edits the
// moderator made in the preview (title, description, price, place...).
function buildStayFromProperty(row = {}, patch = {}, { actor = '' } = {}) {
  const extra = extraOf(row);
  const foundOnline = isFoundOnlineListing({ ...row, extra_fields: extra });
  let title = stripPhones(pick(patch, row, 'title'));
  if (title.length < 3) title = 'Short stay found online';
  title = title.replace(/\bfor sale\b/gi, 'short stay');
  let description = stripPhones(
    pick(patch, row, 'description') || extra.source_caption || extra.source_text || title
  );
  if (description.length < 3) description = title;
  const price = nightlyPriceFor(row, patch);
  const sourceUrl = compact(extra.source_url || extra.source_post_url || extra.tiktok_url || extra.youtube_url || extra.video_url || row.video_url || '');
  const bedrooms = positiveInt(pick(patch, row, 'bedrooms'), 1);
  const bathrooms = positiveInt(pick(patch, row, 'bathrooms'), 1);
  const placeText = [title, description].join(' ').toLowerCase();
  const placeType = /\bshared\b/.test(placeText) ? 'shared_room'
    : /\b(private room|room only|single room)\b/.test(placeText) ? 'private_room'
      : 'entire_place';
  const videoUrls = Array.isArray(extra.video_urls) ? extra.video_urls : [];
  const stayExtra = {
    moved_from_property_id: String(row.id || ''),
    moved_from_reference: row.inquiry_reference || null,
    moved_from_listing_type: row.listing_type || null,
    moved_from_status: row.status || null,
    moved_by_moderator: true,
    moved_by: actor || null,
    moved_at: new Date().toISOString(),
    source_url: sourceUrl || null,
    source_platform: compact(extra.source_platform || '') || null,
    price_on_application: price.nightly === 0,
    price_label: price.nightly === 0 ? 'POA' : null,
    price_review: price.rawPrice > 0 && price.nightly === 0 ? 'needs_nightly_confirmation' : null,
    source_price_ugx: price.rawPrice > 0 ? price.rawPrice : null,
    source_price_period: price.period || null,
    ...(videoUrls.length ? { video_urls: videoUrls } : {}),
    ...(extra.harvest_cover_frame_url ? { harvest_cover_frame_url: extra.harvest_cover_frame_url } : {}),
    ...(foundOnline ? {
      found_online_label: 'Found online',
      source_labels: ['Found online'],
      do_not_message: true,
      messaging_policy: 'found_online_never_message'
    } : {})
  };
  return {
    title: title.slice(0, 300),
    description: description.slice(0, 6000),
    district: compact(pick(patch, row, 'district')),
    area: compact(pick(patch, row, 'area', 'neighborhood')),
    address: compact(pick(patch, row, 'address')) || null,
    latitude: finiteOrNull(pick(patch, row, 'latitude', 'lat')),
    longitude: finiteOrNull(pick(patch, row, 'longitude', 'lng')),
    place_type: placeType,
    property_type: compact(pick(patch, row, 'property_type')) || null,
    bedrooms: Math.max(bedrooms, 1),
    beds: Math.max(bedrooms, 1),
    bathrooms: Math.max(bathrooms, 1),
    max_guests: Math.min(30, Math.max(2, Math.max(bedrooms, 1) * 2)),
    base_nightly_ugx: price.nightly,
    found_online: foundOnline,
    extra_fields: stayExtra
  };
}

async function findStayMovedFrom(client, propertyId) {
  const result = await client.query(
    `SELECT id::text AS id, reference, slug, status, moderation_stage, king_facts_confirmed
       FROM st_listing
      WHERE extra_fields->>'moved_from_property_id' = $1
      ORDER BY created_at DESC
      LIMIT 1`,
    [String(propertyId)]
  );
  return result.rows[0] || null;
}

async function movePropertyToShortStay(database, { propertyId, patch = {}, actor = '' } = {}) {
  const client = await database.getClient();
  try {
    await client.query('BEGIN');
    const lookup = compact(propertyId);
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(lookup);
    const loaded = isUuid
      ? await client.query('SELECT * FROM properties WHERE id = $1::uuid FOR UPDATE', [lookup])
      : await client.query('SELECT * FROM properties WHERE inquiry_reference = $1 FOR UPDATE', [lookup]);
    if (!loaded.rows.length) {
      const error = new Error('Property not found');
      error.status = 404;
      throw error;
    }
    const row = loaded.rows[0];
    const extra = extraOf(row);
    let stay = null;
    const pointer = compact(extra.moved_to_st_listing_id);
    if (pointer) {
      const existing = await client.query(
        `SELECT id::text AS id, reference, slug, status, moderation_stage, king_facts_confirmed
           FROM st_listing WHERE id::text = $1 LIMIT 1`,
        [pointer]
      );
      stay = existing.rows[0] || null;
    }
    if (!stay) stay = await findStayMovedFrom(client, row.id);
    const alreadyMoved = Boolean(stay);

    if (!stay) {
      const built = buildStayFromProperty(row, patch, { actor });
      const refResult = await client.query("SELECT nextval('st_listing_reference_seq') AS n");
      const reference = `ST-${String(refResult.rows[0].n).padStart(6, '0')}`;
      const slug = `${slugify(built.title) || 'short-stay'}-${reference.toLowerCase()}`;
      const note = built.found_online
        ? 'Found online. Moved by a moderator from the moderation preview into the short-stay queue. Do not message this source.'
        : 'Moved by a moderator from the moderation preview into the short-stay queue.';
      let hostName = built.found_online ? 'Found online' : 'Owner';
      let hostPhone = '';
      let hostWhatsapp = null;
      let hostEmail = null;
      let hostType = 'owner';
      if (!built.found_online) {
        let agent = null;
        if (row.agent_id) {
          const agentRes = await client.query(
            `SELECT full_name, company_name, phone, whatsapp, email FROM agents WHERE id = $1::uuid LIMIT 1`,
            [row.agent_id]
          ).catch(() => ({ rows: [] }));
          agent = agentRes.rows[0] || null;
        }
        const resolvedPhone = compact(agent?.phone || agent?.whatsapp || row.lister_phone || '');
        const resolvedWhatsapp = compact(agent?.whatsapp || agent?.phone || row.lister_phone || '');
        const resolvedName = compact(agent?.full_name || agent?.company_name || '');
        const resolvedEmail = compact(agent?.email || '');
        if (resolvedName) hostName = resolvedName;
        if (resolvedPhone) hostPhone = resolvedPhone;
        if (resolvedWhatsapp) hostWhatsapp = resolvedWhatsapp;
        if (resolvedEmail) hostEmail = resolvedEmail;
        if (agent) hostType = 'agent';
      }
      const inserted = await client.query(
        `INSERT INTO st_listing (
           reference, slug, title, description, district, area, address, latitude, longitude,
           place_type, property_type, bedrooms, beds, bathrooms, max_guests,
           base_nightly_ugx, host_name, host_phone, host_whatsapp, host_email, host_type,
           status, moderation_stage, moderation_notes, acquisition_notes,
           king_facts_confirmed, listing_fee_ugx, listing_fee_status,
           source, listed_via, extra_fields
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,
           $10,$11,$12,$13,$14,$15,
           $16,$17,$18,$19,$20,$21,
           'pending','submitted',$22,$22,
           FALSE,0,'waived',
           $23,$24,$25::jsonb
         )
         RETURNING id::text AS id, reference, slug, status, moderation_stage, king_facts_confirmed`,
        [
          reference,
          slug,
          built.title,
          built.description,
          built.district,
          built.area,
          built.address,
          built.latitude,
          built.longitude,
          built.place_type,
          built.property_type,
          built.bedrooms,
          built.beds,
          built.bathrooms,
          built.max_guests,
          built.base_nightly_ugx,
          hostName,
          hostPhone,
          hostWhatsapp,
          hostEmail,
          hostType,
          note,
          built.found_online ? 'imported' : 'direct',
          built.found_online ? 'import' : 'staff_assisted',
          JSON.stringify(built.extra_fields)
        ]
      );
      stay = inserted.rows[0];

      await client.query(
        `INSERT INTO st_listing_media (listing_id, url, is_primary, sort_order)
         SELECT $1::uuid, photo.url, (photo.rn = 1), photo.rn - 1
           FROM (
             SELECT url, row_number() OVER (ORDER BY is_primary DESC, sort_order, url) AS rn
               FROM (
                 SELECT DISTINCT ON (url) url, is_primary, sort_order
                   FROM property_images
                  WHERE property_id = $2::uuid
                    AND NULLIF(btrim(url), '') IS NOT NULL
                  ORDER BY url, is_primary DESC, sort_order
               ) distinct_photos
           ) photo`,
        [stay.id, row.id]
      );
    }

    if (!(String(row.status || '').toLowerCase() === 'hidden' && compact(extra.moved_to_st_listing_id) === String(stay.id))) {
      await client.query(
        `UPDATE properties SET
           status = 'hidden',
           moderation_stage = 'hidden',
           extra_fields = COALESCE(extra_fields, '{}'::jsonb) || jsonb_build_object(
             'moved_to_st_listing_id', $2::text,
             'moved_to_short_stay_reference', $3::text,
             'moved_to_short_stay_at', NOW()::text,
             'moved_to_short_stay_by', $4::text,
             'previous_status_before_short_stay', $5::text,
             'previous_moderation_stage_before_short_stay', $6::text,
             'hidden_reason', 'moderator_moved_to_short_stay'
           ),
           updated_at = NOW()
         WHERE id = $1::uuid`,
        [row.id, stay.id, stay.reference, actor || null, row.status || null, row.moderation_stage || null]
      );
      await client.query(
        `INSERT INTO property_moderation_events (property_id, actor_id, action, status_from, status_to, reason, notes)
         VALUES ($1::uuid, $2, 'moved_to_short_stay', $3, 'hidden', $4, $5)`,
        [
          row.id,
          actor || null,
          row.status || null,
          `Moved to short stays as ${stay.reference}`,
          'Moderator picked Short-term stay in the preview. The row is hidden here (not deleted) and waits in the Short stays queue.'
        ]
      );
    }
    await client.query('COMMIT');
    return {
      moved_to_short_stay: true,
      already_moved: alreadyMoved,
      property_id: String(row.id),
      short_stay: {
        id: stay.id,
        reference: stay.reference,
        slug: stay.slug,
        status: stay.status,
        moderation_stage: stay.moderation_stage,
        king_facts_confirmed: stay.king_facts_confirmed === true
      },
      message: `Moved to short stays as ${stay.reference}. It is waiting in the Short stays queue for review.`
    };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  isShortStayListingType,
  patchAsksForShortStay,
  buildStayFromProperty,
  nightlyPriceFor,
  movePropertyToShortStay
};
