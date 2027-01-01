'use strict';

// Fourteen places had their centre typed in the wrong spot, and King's review
// form kept a copy of its own (1 Jan 2027). 529 live listings stood 1.5 to
// 7 km from their place on the map, and "near me" measured from there.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const registry = require('../utils/ugandaLocationRegistry');
const { FORMER_AREA_CENTRES, isFormerAreaCentre } = require('../utils/formerAreaCentres');
const {
  classifyListingLocation,
  correctedPinForNewListing,
  areaCentreForUnpinnedListing,
  pinFollowsPlace,
  _km: km
} = require('../services/listingCoordinateRepairService');

const centreOf = (area, district) => {
  const hit = registry.resolveCanonicalUgandaLocation(area, district);
  assert.equal(hit.status, 'matched', `${area}, ${district}`);
  const entry = registry.canonicalLocationByKey(hit.match.key || hit.match.canonical_key);
  const point = registry.canonicalLocationPinPoint(entry);
  assert.ok(point, `${area} has a centre`);
  return { key: entry.key, lat: Number(point.lat), lng: Number(point.lng) };
};

// Wikipedia, PeakVisor, GeoNames or OpenStreetMap, read on 1 Jan 2027.
const PUBLISHED = [
  ['Namugongo', 'Wakiso', 0.38528, 32.65139],
  ['Muyenga', 'Kampala', 0.29389, 32.61139],
  ['Najjera', 'Wakiso', 0.38, 32.625],
  ['Buziga', 'Kampala', 0.25507, 32.61487],
  ['Makindye', 'Kampala', 0.27917, 32.58639],
  ['Ggaba', 'Kampala', 0.25639, 32.63611],
  ['Nateete', 'Kampala', 0.29833, 32.535],
  ['Ndeeba', 'Kampala', 0.29, 32.565],
  ['Kalerwe', 'Kampala', 0.35195, 32.57195],
  ['Mpererwe', 'Kampala', 0.38194, 32.57528],
  ['Nsangi', 'Wakiso', 0.28417, 32.455],
  ['Sonde', 'Wakiso', 0.395, 32.68667],
  ['Katosi', 'Mukono', 0.15202, 32.80008],
  ['Kireka', 'Wakiso', 0.34667, 32.65],
  ['Kira', 'Wakiso', 0.39722, 32.63889],
  ['Kansanga', 'Kampala', 0.28722, 32.60778],
  ['Kabalagala', 'Kampala', 0.29806, 32.60056],
  ['Munyonyo', 'Kampala', 0.24222, 32.62472],
  ['Kigo', 'Wakiso', 0.20694, 32.59389],
  ['Matugga', 'Wakiso', 0.46028, 32.52861],
  ['Kyengera', 'Wakiso', 0.29611, 32.50528],
  ['Kajjansi', 'Wakiso', 0.215, 32.55],
  ['Najjanankumbi', 'Kampala', 0.27222, 32.575],
  ['Kijabijo', 'Wakiso', 0.47611, 32.66694],
  ['Gombe', 'Wakiso', 0.4886, 32.48055],
  ['Nakawuka', 'Wakiso', 0.19069, 32.46179],
  ['Kisoga', 'Mukono', 0.24418, 32.81213],
  ['Kungu', 'Wakiso', 0.39539, 32.61343],
  ['Kitetika', 'Wakiso', 0.41, 32.58541],
  ['Gobero', 'Wakiso', 0.47822, 32.31145],
  ['Kawuku', 'Wakiso', 0.13742, 32.5369]
];

test('a place is where the map says it is', () => {
  for (const [area, district, lat, lng] of PUBLISHED) {
    const off = km(centreOf(area, district), { lat, lng });
    assert.ok(off <= 1.2, `${area}, ${district} is ${off.toFixed(1)} km from where it is published`);
  }
});

test('a centre that was put right is well away from the one it had', () => {
  for (const [key, points] of Object.entries(FORMER_AREA_CENTRES)) {
    const entry = registry.canonicalLocationByKey(key);
    assert.ok(entry, `${key} is in the catalogue`);
    const now = registry.canonicalLocationPinPoint(entry);
    for (const [lat, lng] of points) {
      assert.ok(km(now, { lat, lng }) > 1, `${key} still has its old centre`);
      assert.equal(isFormerAreaCentre(key, { lat, lng }), true);
      assert.equal(isFormerAreaCentre(key, now), false);
    }
  }
});

test('a listing pinned on the old centre is moved to the place, and only that one', () => {
  const row = (lat, lng, extra = {}) => ({
    title: 'House for sale in Muyenga', area: 'Muyenga', district: 'Kampala', latitude: lat, longitude: lng,
    extra_fields: { canonical_location_id: 'kampala:muyenga', ...extra }
  });
  const moved = classifyListingLocation(row(0.285, 32.594));
  assert.equal(moved.action, 'repin');
  assert.equal(moved.reason, 'former_area_centre');
  assert.deepEqual([moved.to_point.lat, moved.to_point.lng], [0.2939, 32.6114]);
  // Once moved it stays.
  assert.equal(classifyListingLocation(row(moved.to_point.lat, moved.to_point.lng)).action, 'ok');
  // A pin of its own, 400 m from the old centre, is somebody's: left alone.
  assert.equal(classifyListingLocation(row(0.2885, 32.5955)).action, 'ok');
  // Staff said this pin is right.
  assert.equal(classifyListingLocation(row(0.285, 32.594, { coords_fix: { reviewed_ok: true } })).action, 'ok');
  // Namugongo's old point was Nabusugwe's too: each goes to its own place.
  const nabusugwe = classifyListingLocation({
    title: 'Land for sale in Nabusugwe', area: 'Nabusugwe', district: 'Mukono', latitude: 0.363, longitude: 32.636,
    extra_fields: { canonical_location_id: 'mukono:nabusugwe' }
  });
  assert.deepEqual([nabusugwe.reason, nabusugwe.to_point.lat, nabusugwe.to_point.lng], ['former_area_centre', 0.404, 32.69]);
});

test('a listing saved with an old centre goes to the place', () => {
  const fixed = correctedPinForNewListing({
    title: 'Office for rent in Kololo', area: 'Kololo', district: 'Kampala', latitude: 0.356, longitude: 32.612,
    extra_fields: { canonical_location_id: 'kampala:kololo' }
  });
  assert.deepEqual([fixed.latitude, fixed.longitude, fixed.coords_fix.reason], [0.33, 32.595, 'former_area_centre']);
});

test('a listing with no pin gets one in the busy areas that had no centre', () => {
  for (const [area, district] of [['Nakawuka', 'Wakiso'], ['Kisoga', 'Mukono'], ['Kungu', 'Wakiso'], ['Lukwanga', 'Wakiso'], ['Ssisa', 'Wakiso']]) {
    const found = areaCentreForUnpinnedListing({ area, district });
    assert.ok(found, `${area}, ${district}`);
    assert.equal(found.entry.district, district);
  }
});

test("King's form and the listing page use the catalogue's centres, not a copy gone stale", () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  const head = 'const UG_PLACE_CENTROIDS = ';
  const from = app.indexOf(head) + head.length;
  const table = JSON.parse(app.slice(from, app.indexOf(';', from)));
  const stale = [];
  for (const option of registry.canonicalLocationOptions()) {
    if (!Number.isFinite(option.latitude) || !Number.isFinite(option.longitude)) continue;
    const key = `${registry.normalizeLocationKey(option.district)}|${registry.normalizeLocationKey(option.location)}`;
    const point = table[key];
    if (!point || km({ lat: point[0], lng: point[1] }, { lat: option.latitude, lng: option.longitude }) > 0.1) stale.push(key);
  }
  assert.deepEqual(stale, []);
  for (const [key, points] of Object.entries(FORMER_AREA_CENTRES)) {
    const point = table[key.replace(':', '|')];
    if (point) assert.equal(points.some(([lat, lng]) => lat === point[0] && lng === point[1]), false, key);
  }
});

const place = (area, district) => registry.canonicalLocationByKey(centreOf(area, district).key);
const listing = (area, district, lat, lng) => ({ title: 'Land for sale', area, district, latitude: lat, longitude: lng, extra_fields: {} });

test('the pin goes along when a reviewer puts the place right', () => {
  // Filed in Kyanja and pinned on its centre; the words say Kitende.
  const moved = pinFollowsPlace(listing('Kyanja', 'Kampala', 0.384, 32.596), { area: 'Kitende', district: 'Wakiso' }, place('Kitende', 'Wakiso'));
  const kitende = centreOf('Kitende', 'Wakiso');
  assert.deepEqual([moved.latitude, moved.longitude], [kitende.lat, kitende.lng]);
  assert.equal(moved.extra.location_precision, 'area');
  assert.equal(moved.extra.map_pin_confirmed, false, 'nobody confirmed this pin');
  assert.deepEqual(moved.extra.coords_fix.previous, { latitude: 0.384, longitude: 32.596, location_precision: null });
  // Two kilometres away is near enough to pass, but that was Najjera's centre.
  const kungu = pinFollowsPlace(listing('Najjera', 'Wakiso', 0.385, 32.6255), { area: 'Kungu', district: 'Wakiso' }, place('Kungu', 'Wakiso'));
  assert.deepEqual([kungu.latitude, kungu.longitude, kungu.extra.coords_fix.reason], [0.3954, 32.6134, 'old_place_centre']);
  // No pin at all: the place's centre.
  const pinned = pinFollowsPlace(listing('', 'Wakiso', null, null), { area: 'Kungu', district: 'Wakiso' }, place('Kungu', 'Wakiso'));
  assert.deepEqual([pinned.latitude, pinned.longitude], [0.3954, 32.6134]);
});

test('a place with no centre drops a pin that is plainly somewhere else', () => {
  const buwalula = registry.canonicalLocationByKey('mityana:buwalula');
  assert.ok(buwalula);
  assert.equal(registry.canonicalLocationPinPoint(buwalula), null);
  const gone = pinFollowsPlace(listing('Kyanja', 'Kampala', 0.384, 32.596), { area: 'Buwalula', district: 'Mityana' }, buwalula);
  assert.deepEqual([gone.latitude, gone.longitude, gone.extra.location_precision], [null, null, 'none']);
});

test('the pin stays when it is the reviewer\'s, when the place is the same, or when it is there already', () => {
  const to = place('Kitende', 'Wakiso');
  const was = listing('Kyanja', 'Kampala', 0.384, 32.596);
  // He moved the pin himself in the same save.
  assert.equal(pinFollowsPlace(was, { area: 'Kitende', district: 'Wakiso', latitude: '0.2011', longitude: '32.5302' }, to), null);
  // The form sends the old pin back untouched: that is not his.
  assert.ok(pinFollowsPlace(was, { area: 'Kitende', district: 'Wakiso', latitude: '0.384', longitude: '32.596' }, to));
  // A price or a title corrected on a listing that stays where it is.
  assert.equal(pinFollowsPlace(listing('Kitende', 'Wakiso', 0.19, 32.54), { area: 'Kitende', district: 'Wakiso', price: 1 }, to), null);
  // A real pin inside the new place.
  assert.equal(pinFollowsPlace(listing('Bwebajja', 'Wakiso', 0.2031, 32.5362), { area: 'Kitende', district: 'Wakiso' }, to), null);
  // A district is not a place to pin.
  assert.equal(pinFollowsPlace(was, { area: '', district: 'Wakiso' }, registry.canonicalizeUgandaLocation('', 'Wakiso')), null);
});

test('both review saves let the pin follow', () => {
  for (const file of ['staff', 'admin']) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'routes', `${file}.js`), 'utf8');
    assert.match(source, /pinMove = .*pinFollowsPlace\(/, file);
    assert.match(source, /pinMove\.extra/, file);
  }
});
