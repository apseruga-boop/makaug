'use strict';

/**
 * The place a listing is found by.
 *
 * Every search by place, on makaug.com, on the area pages Google reads and in
 * the WhatsApp assistant, looks for the listing's place id
 * (extra_fields.canonical_location_id, "wakiso:seguku"), not for the words in
 * its area.
 *
 * 31 Dec 2026: a house titled "5-bed house for sale in Seguku" was not among
 * the 26 found for Seguku. King's approval form sends the place id only when
 * the place was looked up in that form, and a blank one was saved over the id
 * the listing already had. 1,933 of the 5,275 live listings had none, four in
 * five of those approved since November: 42 of the 97 houses for sale in
 * Bwebajja, 91 of the 324 in Kira. Their agents' enquiries went with them.
 *
 * So a blank place id is never an answer: the id the listing has is kept, or
 * worked out from the area and district it is saved with. The listings that
 * lost theirs get it back the same way (restoreListingPlaceIds).
 */

const {
  canonicalLocationByKey,
  canonicalLocationPinPoint,
  canonicalizeUgandaLocation,
  haversineKm,
  normalizeDistrict,
  normalizeLocationKey
} = require('../utils/ugandaLocationRegistry');

const SOUTH_AFRICA = String(process.env.COUNTRY_CODE || 'UG').trim().toUpperCase() === 'ZA';
const BROAD_LEVELS = new Set(['district', 'region', 'province', 'country']);
// The listing's own pin further than this from the place it names: a person looks first.
const FAR_FROM_ITS_PLACE_KM = 30;

const words = (value) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
const extrasOf = (row = {}) => (row && row.extra_fields && typeof row.extra_fields === 'object' ? row.extra_fields : {});

/** A place inside a district ("Seguku"), never the district itself. */
function isSpecific(place) {
  return Boolean(place && place.key && !BROAD_LEVELS.has(place.level));
}

/**
 * The place a listing's own area names, in its own district; null when it only
 * names the district, or a place we do not know in it.
 */
function placeFromArea({ area = '', neighborhood = '', district = '' } = {}) {
  if (SOUTH_AFRICA) return null;
  const inDistrict = normalizeDistrict(district);
  if (!inDistrict) return null;
  for (const name of [words(area), words(neighborhood)]) {
    if (!name || normalizeLocationKey(name) === normalizeLocationKey(inDistrict)) continue;
    const place = canonicalizeUgandaLocation(name, inDistrict);
    if (isSpecific(place) && normalizeDistrict(place.district) === inDistrict) return place;
  }
  return null;
}

/** The place id a listing has, or the one its area and district give it. */
function placeOfListing(row = {}) {
  const extra = extrasOf(row);
  const stored = canonicalLocationByKey(row.canonical_location_id || extra.canonical_location_id);
  if (stored) return stored;
  return placeFromArea({ area: row.area, neighborhood: extra.neighborhood, district: row.district });
}

function idFields(place, status) {
  return {
    canonical_location_id: place.key,
    canonical_location_level: place.level,
    ...(status ? { location_resolution_status: status } : {})
  };
}

/**
 * What a review save changes about the listing's place id. `patch` is the form
 * as it was sent; `existing` is the listing. An empty object leaves the id as
 * it is.
 */
function placeIdForReviewSave({ existing = {}, patch = {} } = {}) {
  const has = (key) => Object.prototype.hasOwnProperty.call(patch, key);
  if (SOUTH_AFRICA) {
    return ['canonical_location_id', 'canonical_location_level', 'location_resolution_status']
      .reduce((out, key) => (has(key) ? { ...out, [key]: words(patch[key]) || null } : out), {});
  }
  const status = words(patch.location_resolution_status);
  const given = words(patch.canonical_location_id);
  // The save keeps the stored area and district when the form leaves them blank.
  const area = words(patch.area) || words(existing.area);
  const district = words(patch.district) || words(existing.district);
  if (given) {
    const known = canonicalLocationByKey(given);
    // The district's own id beside an area we know inside it ("Seguku") is the
    // form not having looked the area up: the area is the place.
    const named = known && !isSpecific(known) ? placeFromArea({ area, district }) : null;
    if (named) return idFields(named, status && status !== 'unresolved' ? status : 'canonical_from_area');
    return {
      canonical_location_id: known ? known.key : given,
      canonical_location_level: words(patch.canonical_location_level) || (known ? known.level : null),
      ...(has('location_resolution_status') ? { location_resolution_status: status || null } : {})
    };
  }
  const placeTouched = ['canonical_location_id', 'area', 'district', 'neighborhood'].some(has);
  if (!placeTouched) {
    return has('location_resolution_status') && status ? { location_resolution_status: status } : {};
  }
  const extra = extrasOf(existing);
  const neighborhood = has('neighborhood') ? words(patch.neighborhood) : words(extra.neighborhood);
  const place = placeFromArea({ area, neighborhood, district });
  if (place) return idFields(place, status && status !== 'unresolved' ? status : 'canonical_from_area');
  // No place of that name: the id stays while the listing stays where it was.
  const same = (a, b) => normalizeLocationKey(a) === normalizeLocationKey(b);
  const moved = !same(area, existing.area) || normalizeDistrict(district) !== normalizeDistrict(existing.district);
  if (!moved) return {};
  return { canonical_location_id: null, canonical_location_level: null, location_resolution_status: status || 'unresolved' };
}

/**
 * A listing about to go live with no place id gets the one its area names, and
 * the review's record of the place it confirmed follows it. An empty object
 * when it has one, or when its area names no place we know.
 */
function placeIdAtApproval(row = {}, { confirmed = false } = {}) {
  const extra = extrasOf(row);
  if (words(row.canonical_location_id || extra.canonical_location_id)) return {};
  const place = placeOfListing(row);
  if (!isSpecific(place)) return {};
  return {
    ...idFields(place),
    ...(confirmed ? confirmedPlaceFields(place) : {})
  };
}

function confirmedPlaceFields(place) {
  return {
    location_review_confirmed_canonical_location_id: place.key,
    location_review_confirmed_canonical_location_level: place.level,
    location_review_confirmed_area: place.name,
    location_review_confirmed_district: place.district
  };
}

function kmFromItsPlace(row = {}, place = null) {
  const lat = Number(row.latitude);
  const lng = Number(row.longitude);
  const centre = place ? canonicalLocationPinPoint(place) : null;
  if (row.latitude == null || row.longitude == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (!centre || !Number.isFinite(Number(centre.lat)) || !Number.isFinite(Number(centre.lng))) return null;
  return haversineKm({ lat, lng }, { lat: Number(centre.lat), lng: Number(centre.lng) });
}

/**
 * Put the place id back on the listings that lost it. Without `apply` it only
 * says what it would do. Nothing but the id (and the review's record of the
 * confirmed place) is written: not the area, the title, the pin or the status,
 * and nobody is sent anything. A listing whose pin is far from the place its
 * area names is left for a person (`far`). rollbackListingPlaceIds undoes a run.
 */
async function restoreListingPlaceIds(db, {
  apply = false,
  limit = 20000,
  statuses = ['approved', 'pending'],
  batch = null,
  actor = 'system',
  at = new Date().toISOString()
} = {}) {
  const rows = (await db.query(
    `SELECT id::text AS id, title, status, area, district, latitude, longitude,
            extra_fields->>'neighborhood' AS neighborhood,
            extra_fields->>'human_location_confirmed' AS human_location_confirmed
       FROM properties
      WHERE status = ANY($1::text[])
        AND COALESCE(extra_fields->>'canonical_location_id', '') = ''
      ORDER BY created_at DESC
      LIMIT $2`,
    [statuses, Math.max(1, Math.min(50000, Number(limit) || 20000))]
  )).rows;
  const run = words(batch) || `place-ids-${at.slice(0, 19).replace(/[^0-9]/g, '')}`;
  const restore = [];
  const far = [];
  let noPlace = 0;
  for (const row of rows) {
    const place = placeFromArea({ area: row.area, neighborhood: row.neighborhood, district: row.district });
    if (!place) { noPlace += 1; continue; }
    const km = kmFromItsPlace(row, place);
    const entry = { id: row.id, title: row.title, status: row.status, area: row.area, district: row.district, place: place.key, km: km == null ? null : Math.round(km * 10) / 10 };
    if (km != null && km > FAR_FROM_ITS_PLACE_KM) { far.push(entry); continue; }
    restore.push({
      entry,
      patch: {
        ...idFields(place),
        ...(String(row.human_location_confirmed) === 'true' ? confirmedPlaceFields(place) : {}),
        place_id_fix: { batch: run, at, by: words(actor) || 'system', place: place.key }
      }
    });
  }
  let applied = 0;
  if (apply) {
    for (let from = 0; from < restore.length; from += 200) {
      const part = restore.slice(from, from + 200);
      const saved = await db.query(
        `UPDATE properties p
            SET extra_fields = COALESCE(p.extra_fields, '{}'::jsonb) || u.patch
           FROM jsonb_to_recordset($1::jsonb) AS u(id uuid, patch jsonb)
          WHERE p.id = u.id
            AND COALESCE(p.extra_fields->>'canonical_location_id', '') = ''`,
        [JSON.stringify(part.map(({ entry, patch }) => ({ id: entry.id, patch })))]
      );
      applied += Number(saved.rowCount || 0);
    }
  }
  const byStatus = restore.reduce((out, { entry }) => ({ ...out, [entry.status]: (out[entry.status] || 0) + 1 }), {});
  return {
    apply,
    batch: run,
    checked: rows.length,
    restorable: restore.length,
    by_status: byStatus,
    no_place: noPlace,
    far: far.length,
    applied,
    samples: restore.slice(0, 40).map(({ entry }) => entry),
    far_samples: far.slice(0, 60)
  };
}

/** Undo one run: the ids it wrote are cleared where they are still the ones it wrote. */
async function rollbackListingPlaceIds(db, { batch = '', apply = false } = {}) {
  const run = words(batch);
  if (!run) return { apply, batch: run, found: 0, reverted: 0 };
  const where = `extra_fields->'place_id_fix'->>'batch' = $1
        AND extra_fields->>'canonical_location_id' = extra_fields->'place_id_fix'->>'place'`;
  const found = Number((await db.query(`SELECT COUNT(*)::int AS n FROM properties WHERE ${where}`, [run])).rows[0]?.n || 0);
  let reverted = 0;
  if (apply && found) {
    const undone = await db.query(
      `UPDATE properties
          SET extra_fields = (extra_fields || '{"canonical_location_id": null, "canonical_location_level": null}'::jsonb) - 'place_id_fix'
        WHERE ${where}`,
      [run]
    );
    reverted = Number(undone.rowCount || 0);
  }
  return { apply, batch: run, found, reverted };
}

module.exports = {
  FAR_FROM_ITS_PLACE_KM,
  placeFromArea,
  placeIdAtApproval,
  placeIdForReviewSave,
  placeOfListing,
  restoreListingPlaceIds,
  rollbackListingPlaceIds
};
