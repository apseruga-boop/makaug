'use strict';

/**
 * Points the catalogue once had for a place, before its centre was put right.
 *
 * 1 Jan 2027: 503 live listings in Najjera, Muyenga, Namugongo, Buziga and ten
 * more places sat 1.5 to 5 km from them on the map and in "near me", because
 * the centre typed by hand was wrong. The same had happened to Kololo (8 Dec
 * 2026), and King's review form went on putting Kololo back on Ntinda, from
 * its own copy of the old point, on 20 listings more.
 *
 * A pin that stands exactly on one of these points was put there by us, not by
 * a person: services/listingCoordinateRepairService.js moves it to the centre
 * the catalogue has now, on a listing being saved and in the repair King runs.
 * A pin anywhere else is left alone.
 */
const FORMER_AREA_CENTRES = Object.freeze({
  'kampala:buziga': [[0.277, 32.596]],
  'kampala:ggaba': [[0.274, 32.619]],
  'kampala:kalerwe': [[0.371, 32.57]],
  'kampala:kololo': [[0.356, 32.612]],
  'kampala:makindye': [[0.301, 32.586]],
  'kampala:mpererwe': [[0.411, 32.585]],
  'kampala:muyenga': [[0.285, 32.594]],
  'kampala:nateete': [[0.318, 32.536]],
  'kampala:ndeeba': [[0.301, 32.548]],
  'mpigi:muduuma': [[0.31, 32.25]],
  'mukono:katosi': [[0.181, 32.797]],
  'mukono:nabusugwe': [[0.363, 32.636]],
  'wakiso:bujuuko': [[0.374, 32.389]],
  'wakiso:najjera': [[0.396, 32.615]],
  'wakiso:namugongo': [[0.363, 32.636]],
  'wakiso:nsangi': [[0.24, 32.456]],
  'wakiso:sonde': [[0.378, 32.698]]
});

// Pins are stored to six decimals; these points were typed to three.
const SAME_POINT_DEG = 0.0006;

/** True when a pin stands on a centre this place no longer has. */
function isFormerAreaCentre(key = '', { lat, lng } = {}) {
  const points = FORMER_AREA_CENTRES[String(key || '')] || [];
  return points.some(([oldLat, oldLng]) => Math.abs(Number(lat) - oldLat) <= SAME_POINT_DEG
    && Math.abs(Number(lng) - oldLng) <= SAME_POINT_DEG);
}

module.exports = { FORMER_AREA_CENTRES, isFormerAreaCentre };
