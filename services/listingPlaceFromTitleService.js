'use strict';

/**
 * Listings saved only under their district, found by the place their title names.
 *
 * 31 Dec 2026: after 1,422 live listings got back the place they are searched
 * by (services/listingPlaceIdService.js), 512 of 5,275 still had none, because
 * their area says only "Wakiso" or "Kampala". Many of their titles say where
 * they are: "5-bedroom, 5-bathroom house on 13 decimals in Namugongo",
 * "3-bedroom house on 12 decimals in Kira Nakwero". One agent had 48 of them:
 * none came up in a search for its area, and on the map every one sat in the
 * middle of Wakiso.
 *
 * The title is read with the place reader the assistant uses, inside the
 * listing's own district, and only a place we know counts. What the title does
 * not say is left alone. A title that names a place in another district
 * ("8-bed property for sale in Bwebajja", saved under Mbarara) is not moved by
 * itself: it is listed (`moves`), and moved only when a person names its id.
 */

const {
  canonicalLocationByKey,
  canonicalizeUgandaLocation,
  canonicalLocationPinPoint,
  haversineKm,
  normalizeDistrict,
  normalizeLocationKey,
  resolveCanonicalUgandaLocationFromText
} = require('../utils/ugandaLocationRegistry');
const { normalizeReviewLocationHierarchy } = require('../utils/ugandaLocationHierarchy');
const { classifyListingLocation } = require('./listingCoordinateRepairService');

const SOUTH_AFRICA = String(process.env.COUNTRY_CODE || 'UG').trim().toUpperCase() === 'ZA';
const BROAD_LEVELS = new Set(['district', 'region', 'province', 'country']);
const PLACE_LEVELS = new Set(['area', 'town', 'city', 'neighborhood']);
const FAR_FROM_ITS_PLACE_KM = 30;
// A pin this close to the middle of its district was put there for want of a place.
// (Most have no pin at all: the page then shows the middle of the listing's place.)
const MIDDLE_OF_DISTRICT_KM = 3;

const words = (value) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
const isSpecific = (place) => Boolean(place && place.key && !BROAD_LEVELS.has(place.level));
// Places kept by hand or on the map, not every village of the same name in the census.
const isWellKnown = (place) => Boolean(place) && PLACE_LEVELS.has(place.level)
  && ((place.lat != null && Number.isFinite(Number(place.lat))) || /makaug|openstreetmap|verified/i.test(String(place.source || '')));

// "off Entebbe Road", "along Hoima rd", "near Kasangati Rd": where it can be
// reached from, not where it is. "Kigo Road" and "Kira Mamerito Road" are
// short, and named for the place they are in.
const MAIN_ROAD = /\b(?:off\s+|along\s+|on\s+)?(?:kampala[\s-]+|mukono[\s-]+)?(?:kampala|entebbe|jinja|masaka|gayaza|bombo|hoima|mityana|gulu|mbarara|kayunga|luwero|zirobwe|northern|southern|western)\s*[-\s]\s*(?:rd|road|highway|hwy|expressway|express\s*way|by-?pass)\b\.?/gi;
const NEAR_A_ROAD = /\bnear\s+(?:the\s+)?[a-z'’-]+\s+(?:rd|road)\b\.?/gi;

// Seen in live titles. The site's place list offers these as suggestions and
// never matches them silently; here a person starts the run and sees the list.
const SPELT = [
  [/\bkyaliwajj?all?a(?:\s+town(?:\s+cent(?:er|re))?)?\b/gi, 'Kyaliwajjala'],
  [/\bnamungona\b/gi, 'Namungoona'],
  [/\bfort\s*-?\s*portal\b/gi, 'Fort Portal']
];

function titleText(title = '') {
  let text = String(title == null ? '' : title);
  for (const [spelt, name] of SPELT) text = text.replace(spelt, name);
  return words(text
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[#@_]+/g, ' ')
    .replace(MAIN_ROAD, ' ')
    .replace(NEAR_A_ROAD, ' '));
}

/** "Kireka, Banda, Nakawa, Kyambogo" is a search a broker posted, not one place. */
function namesSeveralPlaces(text = '', district = '') {
  const known = new Set();
  for (const part of text.split(/\s*[,/;|]\s*|\s+(?:and|or)\s+/i).map(words).filter(Boolean)) {
    const last = part.split(' ');
    const place = canonicalizeUgandaLocation(part, district)
      || canonicalizeUgandaLocation(last.slice(-2).join(' '), district)
      || canonicalizeUgandaLocation(last[last.length - 1], district);
    if (isSpecific(place)) known.add(place.key);
  }
  return known.size >= 3;
}

function readIn(text, district) {
  const read = resolveCanonicalUgandaLocationFromText(text, district);
  return read.status === 'matched' && isSpecific(read.match) ? canonicalLocationByKey(read.match.key) || read.match : null;
}

const mentions = (text, name) => ` ${normalizeLocationKey(text)} `.includes(` ${normalizeLocationKey(name)} `);

/**
 * { place, moves } for the place a title names, or null. `moves`: it is in
 * another district than the one the listing is saved under.
 */
function placeFromTitle({ title = '', district = '' } = {}) {
  if (SOUTH_AFRICA) return null;
  const text = titleText(title);
  if (text.length < 4) return null;
  const saved = normalizeDistrict(district);
  if (namesSeveralPlaces(text, saved)) return null;
  if (saved) {
    const place = readIn(text, saved);
    if (place) return { place, moves: false };
    // "House for sale, Kayunga Wakiso", saved in Kayunga district, 60 km away:
    // the district's own name is also a place in the other one beside it.
    for (const other of ['Wakiso', 'Kampala', 'Mukono']) {
      if (other === saved || !mentions(text, saved) || !mentions(text, other)) continue;
      const twin = canonicalizeUgandaLocation(saved, other);
      if (isSpecific(twin) && twin.district === other && normalizeLocationKey(twin.name) === normalizeLocationKey(saved)) return { place: twin, moves: true };
    }
    // The title says the district it is saved under: that stays right.
    if (mentions(text, saved)) return null;
  }
  const place = readIn(text, '');
  if (!place) return null;
  // A place of that name in the census counts only with another place of its
  // district beside it: "Kira Kimwanyi", not "Kira Kiti".
  const backed = isWellKnown(place) || text.split(' ').some((word) => {
    const beside = word.length >= 4 && normalizeLocationKey(word) !== normalizeLocationKey(place.name) ? canonicalizeUgandaLocation(word) : null;
    return isWellKnown(beside) && beside.district === place.district;
  });
  return backed ? { place, moves: Boolean(saved) } : null;
}

function pointOf(place) {
  const point = place ? canonicalLocationPinPoint(place) : null;
  const lat = Number(point?.lat);
  const lng = Number(point?.lng);
  return point && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

function pinOf(row = {}) {
  if (row.latitude == null || row.longitude == null) return null;
  const lat = Number(row.latitude);
  const lng = Number(row.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

const round1 = (value) => (value == null ? null : Math.round(value * 10) / 10);

/**
 * Where the pin goes once the place is known, or null to leave it. A pin in
 * the middle of the district was put there because nothing more was known, so
 * it goes to the middle of the place. One in another district altogether goes
 * with a listing that moves. A listing with no pin is shown at its place.
 * Any other pin may be somebody's own, and stays.
 */
function pinFor(row, place, { moves = false } = {}) {
  const pin = pinOf(row);
  const centre = pointOf(place);
  if (!pin || !centre) return null;
  const away = haversineKm(pin, centre);
  if (away <= 1) return null;
  const middle = pointOf(canonicalizeUgandaLocation('', normalizeDistrict(row.district) || place.district));
  const inTheMiddle = Boolean(middle) && haversineKm(pin, middle) <= MIDDLE_OF_DISTRICT_KM;
  if ((inTheMiddle && away > MIDDLE_OF_DISTRICT_KM) || (moves && away > FAR_FROM_ITS_PLACE_KM)) return { ...centre, away };
  return null;
}

const KEPT = ['neighborhood', 'city', 'region', 'resolved_location_label', 'location_resolution_status', 'canonical_location_id',
  'canonical_location_level', 'location_precision', 'location_confidence', 'geocoding_provider', 'coords_fix',
  'human_location_confirmed', 'location_review_confirmed_canonical_location_id', 'location_review_confirmed_canonical_location_level',
  'location_review_confirmed_area', 'location_review_confirmed_district'];

/** What is written, and in `before` everything it replaces, for the undo. */
function changeFor(row, place, { batch, at, actor, pin = null, label = true } = {}) {
  const extra = row.extra && typeof row.extra === 'object' ? row.extra : {};
  const tree = label ? normalizeReviewLocationHierarchy(
    { area: place.name, district: place.district, canonical_location_id: place.key },
    { allowDistrictNode: true, allowCanonicalHierarchy: true }
  ) : null;
  const before = { area: row.area ?? null, district: row.district ?? null, latitude: row.latitude ?? null, longitude: row.longitude ?? null };
  for (const key of KEPT) before[key] = extra[key] ?? null;
  return {
    area: label ? place.name : row.area,
    district: label ? place.district : row.district,
    latitude: pin ? pin.lat : row.latitude ?? null,
    longitude: pin ? pin.lng : row.longitude ?? null,
    extra: {
      ...(label ? {
        ...(tree.region ? { region: tree.region } : {}),
        city: tree.city || place.town || place.name,
        neighborhood: tree.neighborhood || place.name,
        resolved_location_label: `${place.name}, ${place.district}`,
        canonical_location_id: place.key,
        canonical_location_level: place.level,
        location_resolution_status: 'canonical_from_title',
        // The district was confirmed when the listing was approved. Kept in
        // step, as an edit in King does, or its page can go on saying it.
        ...(String(extra.human_location_confirmed) === 'true' ? {
          location_review_confirmed_canonical_location_id: place.key,
          location_review_confirmed_canonical_location_level: place.level,
          location_review_confirmed_area: place.name,
          location_review_confirmed_district: place.district
        } : {})
      } : {}),
      ...(pin ? {
        location_precision: 'area',
        location_confidence: '0.4',
        geocoding_provider: 'area_centre_fix',
        coords_fix: {
          action: 'repin',
          reason: 'district_centre_pin_for_specific_area',
          at,
          by: words(actor) || 'system',
          previous: { latitude: row.latitude, longitude: row.longitude },
          to: `${place.name}, ${place.district}`
        }
      } : {}),
      place_from_title: { batch, at, by: words(actor) || 'system', place: place.key, before }
    }
  };
}

async function write(db, changes = []) {
  let applied = 0;
  for (let from = 0; from < changes.length; from += 200) {
    const part = changes.slice(from, from + 200);
    const saved = await db.query(
      `UPDATE properties p
          SET area = u.area,
              district = u.district,
              latitude = u.latitude,
              longitude = u.longitude,
              extra_fields = COALESCE(p.extra_fields, '{}'::jsonb) || u.extra
         FROM jsonb_to_recordset($1::jsonb) AS u(id uuid, area text, district text, latitude numeric, longitude numeric, extra jsonb)
        WHERE p.id = u.id
          AND p.status = 'approved'`,
      [JSON.stringify(part)]
    );
    applied += Number(saved.rowCount || 0);
  }
  return applied;
}

const COLUMNS = `id::text AS id, title, area, district, latitude, longitude, lister_name,
            jsonb_strip_nulls(jsonb_build_object(${KEPT.map((key) => `'${key}', extra_fields->'${key}'`).join(', ')})) AS extra`;

/**
 * Give the live listings saved only under a district the place their title
 * names, and take their pin from the middle of the district to that place.
 * The live listings that have a place but still sit in the middle of a
 * district go to it too (`pins`). Without `apply` it only says what it would
 * do. Those that would move to another district are listed apart and written
 * only when their ids are in `moveIds`. The title, the price, the photos and
 * the status are not touched, and nobody is sent anything.
 * rollbackPlacesFromTitles undoes a run.
 */
async function placesFromTitles(db, {
  apply = false,
  limit = 20000,
  batch = null,
  moveIds = [],
  actor = 'system',
  at = new Date().toISOString()
} = {}) {
  const cap = Math.max(1, Math.min(50000, Number(limit) || 20000));
  const run = words(batch) || `place-titles-${at.slice(0, 19).replace(/[^0-9]/g, '')}`;
  const stamp = { batch: run, at, actor };
  const named = new Set((Array.isArray(moveIds) ? moveIds : []).map((id) => words(id).toLowerCase()).filter(Boolean));
  const found = [];
  const moves = [];
  const far = [];
  const pins = [];
  let noPlace = 0;

  // Most of them are filed under the district's own id ("wakiso:wakiso"), the
  // rest under none.
  const live = (await db.query(
    `SELECT ${COLUMNS}
       FROM properties
      WHERE status = 'approved'
      ORDER BY created_at DESC
      LIMIT $1`,
    [cap]
  )).rows.map((row) => ({ row, place: canonicalLocationByKey(row.extra?.canonical_location_id) }));
  const unplaced = live.filter(({ place }) => !isSpecific(place)).map(({ row }) => row);
  const placed = live.filter(({ place }) => isSpecific(place));
  for (const row of unplaced) {
    // An area that names something, known to us or not, is for a person: only
    // one that repeats the district, or none, is filled from the title.
    const area = words(row.area);
    const areaDistrict = area ? normalizeDistrict(area) : '';
    const saved = normalizeDistrict(row.district);
    const onlyDistrict = !area || (areaDistrict && (!saved || areaDistrict === saved));
    const read = onlyDistrict ? placeFromTitle({ title: row.title, district: row.district }) : null;
    if (!read) { noPlace += 1; continue; }
    const pin = pinFor(row, read.place, { moves: read.moves });
    const now = pin || pinOf(row);
    const centre = pointOf(read.place);
    const km = now && centre ? haversineKm(now, centre) : null;
    const entry = {
      id: row.id,
      title: row.title,
      lister: row.lister_name || '',
      from: [area, words(row.district)].filter(Boolean).join(', '),
      place: read.place.key,
      pin_moves_km: pin ? round1(pin.away) : null,
      km: round1(km)
    };
    if (!read.moves && km != null && km > FAR_FROM_ITS_PLACE_KM) { far.push(entry); continue; }
    (read.moves ? moves : found).push({ entry, change: { id: row.id, ...changeFor(row, read.place, { ...stamp, pin }) } });
  }

  const middles = new Map();
  for (const { row, place } of placed) {
    if (!middles.has(place.district)) middles.set(place.district, pointOf(canonicalizeUgandaLocation('', place.district)));
    const middle = middles.get(place.district);
    const pin = pinOf(row);
    if (!middle || !pin || haversineKm(pin, middle) > 1) continue;
    const seen = classifyListingLocation({ ...row, extra_fields: row.extra });
    if (seen.action !== 'repin' || seen.reason !== 'district_centre_pin_for_specific_area') continue;
    const to = { lat: Number(seen.to_point.lat), lng: Number(seen.to_point.lng), away: seen.km };
    pins.push({
      entry: { id: row.id, title: row.title, lister: row.lister_name || '', place: place.key, pin_moves_km: round1(seen.km) },
      change: { id: row.id, ...changeFor(row, place, { ...stamp, pin: to, label: false }) }
    });
  }

  const chosen = [...found, ...moves.filter(({ entry }) => named.has(entry.id.toLowerCase())), ...pins];
  const applied = apply ? await write(db, chosen.map(({ change }) => change)) : 0;
  const entries = (list, max) => list.map((item) => item.entry || item).slice(0, max);
  return {
    apply,
    batch: run,
    checked: unplaced.length,
    placeable: found.length,
    pins_moved_with_them: found.filter(({ entry }) => entry.pin_moves_km != null).length,
    moves: moves.length,
    pins: pins.length,
    far: far.length,
    no_place: noPlace,
    applied,
    samples: entries(found, 400),
    move_samples: entries(moves, 100),
    pin_samples: entries(pins, 60),
    far_samples: entries(far, 60)
  };
}

/** Undo one run: each listing still at the place it was given goes back to what it had. */
async function rollbackPlacesFromTitles(db, { batch = '', apply = false } = {}) {
  const run = words(batch);
  if (!run) return { apply, batch: run, found: 0, reverted: 0 };
  const where = `extra_fields->'place_from_title'->>'batch' = $1
        AND extra_fields->>'canonical_location_id' = extra_fields->'place_from_title'->>'place'`;
  const found = Number((await db.query(`SELECT COUNT(*)::int AS n FROM properties WHERE ${where}`, [run])).rows[0]?.n || 0);
  let reverted = 0;
  if (apply && found) {
    const before = `extra_fields->'place_from_title'->'before'`;
    const undone = await db.query(
      `UPDATE properties
          SET area = ${before}->>'area',
              district = ${before}->>'district',
              latitude = (${before}->>'latitude')::numeric,
              longitude = (${before}->>'longitude')::numeric,
              extra_fields = (extra_fields || jsonb_build_object(${KEPT.map((key) => `'${key}', ${before}->'${key}'`).join(', ')})) - 'place_from_title'
        WHERE ${where}`,
      [run]
    );
    reverted = Number(undone.rowCount || 0);
  }
  return { apply, batch: run, found, reverted };
}

module.exports = {
  FAR_FROM_ITS_PLACE_KM,
  MIDDLE_OF_DISTRICT_KM,
  pinFor,
  placeFromTitle,
  placesFromTitles,
  rollbackPlacesFromTitles,
  titleText
};
