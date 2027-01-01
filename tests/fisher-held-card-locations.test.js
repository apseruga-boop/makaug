'use strict';

// 30 Nov 2026: Fisher held about 14 cards because these places were missing
// from the neighbourhood picker, parented under the wrong town, or had no
// pin. Roads stay corridors, not neighbourhoods.

const assert = require('node:assert/strict');
const test = require('node:test');

const {
  canonicalizeUgandaLocation,
  resolveCanonicalUgandaLocation,
  resolveCanonicalUgandaLocationFromText,
  isExcludedLocationOnly,
  mainRoadCorridorByQuery
} = require('../utils/ugandaLocationRegistry');
const { isOnUgandaLand } = require('../utils/ugandaLand');
const {
  getDistrictLocationTree,
  normalizeReviewLocationHierarchy
} = require('../utils/ugandaLocationHierarchy');

function almostEqual(actual, expected, delta = 0.0005) {
  assert.ok(Math.abs(Number(actual) - expected) < delta, `${actual} !~ ${expected}`);
}

function assertPlace(place, expected, query) {
  assert.ok(place, `${query} should resolve`);
  assert.equal(place.name, expected.name, query);
  assert.equal(place.district, expected.district, query);
  assert.equal(place.town, expected.town, query);
  assert.equal(place.level, expected.level, query);
  assert.equal(place.key, expected.key, query);
  almostEqual(place.lat, expected.lat);
  almostEqual(place.lng, expected.lng);
  assert.equal(isOnUgandaLand(place.lat, place.lng), true, `${query} pin should be on land`);
}

function assertInPicker(district, town, neighborhood) {
  const node = getDistrictLocationTree(district).find((item) => item.city === town);
  assert.ok(node, `${town} should be a town in ${district}`);
  assert.ok(
    (node.neighborhoods || []).some((item) => item.name === neighborhood),
    `${neighborhood} should appear under ${district} / ${town}`
  );
}

const PLACES = {
  kasawo: {
    name: 'Kasawo', district: 'Mukono', town: 'Kasawo', level: 'town',
    key: 'mukono:kasawo', lat: 0.6800, lng: 32.8250
  },
  nakifuma: {
    name: 'Nakifuma', district: 'Mukono', town: 'Nakifuma', level: 'town',
    key: 'mukono:nakifuma', lat: 0.5408, lng: 32.7900
  },
  zirobwe: {
    name: 'Zirobwe', district: 'Luwero', town: 'Zirobwe', level: 'town',
    key: 'luwero:zirobwe', lat: 0.6831, lng: 32.7011
  },
  kiyunga: {
    name: 'Kiyunga', district: 'Mukono', town: 'Kiyunga', level: 'area',
    key: 'mukono:kiyunga', lat: 0.4677, lng: 32.7510
  },
  kayungaCentral: {
    name: 'Kayunga Central', district: 'Kayunga', town: 'Kayunga', level: 'neighborhood',
    key: 'kayunga:kayunga central', lat: 0.7033, lng: 32.9036
  },
  kayungaWakiso: {
    name: 'Kayunga', district: 'Wakiso', town: 'Wakiso', level: 'area',
    key: 'wakiso:kayunga', lat: 0.3966, lng: 32.4987
  },
  sonde: {
    name: 'Sonde', district: 'Wakiso', town: 'Wakiso', level: 'area',
    key: 'wakiso:sonde', lat: 0.395, lng: 32.6867
  },
  kigumbya: {
    name: 'Kigumbya', district: 'Mukono', town: 'Mukono', level: 'area',
    key: 'mukono:kigumbya', lat: 0.3506, lng: 32.7770
  },
  busisi: {
    name: 'Busisi', district: 'Hoima', town: 'Hoima Town', level: 'area',
    key: 'hoima:busisi', lat: 1.4176, lng: 31.3395
  },
  kyaninga: {
    name: 'Kyaninga', district: 'Kabarole', town: 'Fort Portal', level: 'area',
    key: 'kabarole:kyaninga', lat: 0.7015, lng: 30.2971
  },
  kalagala: {
    name: 'Kalagala', district: 'Mukono', town: 'Mukono', level: 'area',
    key: 'mukono:kalagala', lat: 0.4675, lng: 32.7030
  }
};

test('Kasawo, Nakifuma and Zirobwe are pickable towns with pins, not Mukono/Luwero headquarters', () => {
  assertPlace(canonicalizeUgandaLocation('Kasawo', 'Mukono'), PLACES.kasawo, 'Kasawo');
  assertPlace(canonicalizeUgandaLocation('Nakifuma', 'Mukono'), PLACES.nakifuma, 'Nakifuma');
  assertPlace(canonicalizeUgandaLocation('Zirobwe', 'Luwero'), PLACES.zirobwe, 'Zirobwe');
  assertPlace(canonicalizeUgandaLocation('Ziroobwe', 'Luwero'), PLACES.zirobwe, 'Ziroobwe');

  assertInPicker('Mukono', 'Kasawo', 'Kasawo');
  assertInPicker('Mukono', 'Nakifuma', 'Nakifuma');
  assertInPicker('Luwero', 'Zirobwe', 'Zirobwe');

  for (const [area, district, expected] of [
    ['Kasawo', 'Mukono', PLACES.kasawo],
    ['Nakifuma', 'Mukono', PLACES.nakifuma],
    ['Zirobwe', 'Luwero', PLACES.zirobwe]
  ]) {
    const hierarchy = normalizeReviewLocationHierarchy({ area, district, neighborhood: area });
    assert.deepEqual(hierarchy.errors, [], `${area}: ${hierarchy.errors.join('; ')}`);
    assert.equal(hierarchy.neighborhood, expected.name);
    assert.equal(hierarchy.city, expected.town);
    assert.equal(hierarchy.canonical.key, expected.key);
    assert.equal(hierarchy.region, 'Central');
  }
});

test('Kiyunga in Mukono is a new pickable area on the Mukono-Kayunga road', () => {
  assertPlace(canonicalizeUgandaLocation('Kiyunga', 'Mukono'), PLACES.kiyunga, 'Kiyunga');
  assertPlace(canonicalizeUgandaLocation('Mukono Kiyunga', 'Mukono'), PLACES.kiyunga, 'Mukono Kiyunga');
  assertInPicker('Mukono', 'Kiyunga', 'Kiyunga');

  const hierarchy = normalizeReviewLocationHierarchy({
    area: 'Kiyunga, Mukono',
    district: 'Mukono'
  });
  assert.deepEqual(hierarchy.errors, []);
  assert.equal(hierarchy.neighborhood, 'Kiyunga');
  assert.equal(hierarchy.city, 'Kiyunga');
  assert.equal(hierarchy.canonical.key, 'mukono:kiyunga');
});

test('Kayunga Town and Kayunga Central resolve to the town ward, not the district', () => {
  assertPlace(canonicalizeUgandaLocation('Kayunga Town', 'Kayunga'), PLACES.kayungaCentral, 'Kayunga Town');
  assertPlace(canonicalizeUgandaLocation('Kayunga Central', 'Kayunga'), PLACES.kayungaCentral, 'Kayunga Central');
  assertPlace(canonicalizeUgandaLocation('Kayunga Town Council'), PLACES.kayungaCentral, 'Kayunga Town Council');
  assertInPicker('Kayunga', 'Kayunga', 'Kayunga Central');

  const district = resolveCanonicalUgandaLocation('Kayunga');
  assert.equal(district.status, 'matched');
  assert.equal(district.match.key, 'kayunga:kayunga');
  assert.equal(district.match.level, 'district');

  const withDistrict = resolveCanonicalUgandaLocation('Kayunga', 'Kayunga');
  assert.equal(withDistrict.match.level, 'district');
  assert.equal(withDistrict.match.key, 'kayunga:kayunga');
});

test('Kayunga before Wakiso town is a Wakiso village, and only when Wakiso is named', () => {
  assertPlace(canonicalizeUgandaLocation('Kayunga', 'Wakiso'), PLACES.kayungaWakiso, 'Kayunga, Wakiso');
  assertPlace(canonicalizeUgandaLocation('Kayunga before Wakiso'), PLACES.kayungaWakiso, 'Kayunga before Wakiso');
  assertPlace(canonicalizeUgandaLocation('Kayunga Kumbuzi', 'Wakiso'), PLACES.kayungaWakiso, 'Kayunga Kumbuzi');
  assertInPicker('Wakiso', 'Wakiso', 'Kayunga');

  const bare = resolveCanonicalUgandaLocation('Kayunga');
  assert.equal(bare.match.district, 'Kayunga');
  assert.equal(bare.match.level, 'district');
});

test('Sonde is already in the Wakiso neighbourhood list', () => {
  assertPlace(canonicalizeUgandaLocation('Sonde', 'Wakiso'), PLACES.sonde, 'Sonde');
  assertInPicker('Wakiso', 'Wakiso', 'Sonde');
});

test('Karangi is not a known place, and roads cannot be saved as neighbourhoods', () => {
  const karangi = resolveCanonicalUgandaLocation('Karangi', 'Wakiso');
  assert.equal(karangi.status, 'unmatched');
  assert.equal(karangi.match, null);

  for (const road of ['Kayunga Road', 'Mukono-Kayunga Road', 'Hoima Road', 'Gayaza Road']) {
    assert.equal(isExcludedLocationOnly(road), true, road);
    const resolution = resolveCanonicalUgandaLocation(road, 'Mukono');
    assert.equal(resolution.status, 'unmatched', road);
  }
});

test('Kayunga Road and Mukono-Kayunga Road are one search corridor of places along the road', () => {
  const road = mainRoadCorridorByQuery('Mukono-Kayunga Road');
  assert.ok(road);
  assert.equal(road.name, 'Kayunga Road');
  assert.equal(mainRoadCorridorByQuery('Kayunga Road').key, 'road:kayunga-road');
  const names = (road.areas || []).map((area) => area.name);
  for (const expected of ['Kalagi', 'Kiyunga', 'Nakifuma', 'Kasawo', 'Kayunga Central']) {
    assert.ok(names.includes(expected), `${expected} should be on Kayunga Road`);
  }
});

test('the existing Kayunga district Find still accepts Kayunga Town as the city label', () => {
  const hierarchy = normalizeReviewLocationHierarchy({
    canonical_location_id: 'kayunga:kayunga',
    region: 'Central',
    district: 'Kayunga',
    city: 'Kayunga Town',
    neighborhood: 'Kayunga',
    area: 'Kayunga'
  }, {
    allowDistrictNode: true,
    allowCanonicalHierarchy: true
  });
  assert.deepEqual(hierarchy.errors, []);
  assert.equal(hierarchy.city, 'Kayunga Town');
  assert.equal(hierarchy.neighborhood, 'Kayunga');
  assert.equal(hierarchy.canonical.key, 'kayunga:kayunga');
});

test('Kigumbya in Mukono is pickable, including the official Kigombya spelling', () => {
  assertPlace(canonicalizeUgandaLocation('Kigumbya', 'Mukono'), PLACES.kigumbya, 'Kigumbya');
  assertPlace(canonicalizeUgandaLocation('Kigombya', 'Mukono'), PLACES.kigumbya, 'Kigombya');
  assertPlace(canonicalizeUgandaLocation('Kigombya North', 'Mukono'), PLACES.kigumbya, 'Kigombya North');
  assertPlace(canonicalizeUgandaLocation('Kigombya South', 'Mukono'), PLACES.kigumbya, 'Kigombya South');
  assertPlace(canonicalizeUgandaLocation('Mukono Kigumbya', 'Mukono'), PLACES.kigumbya, 'Mukono Kigumbya');
  assertInPicker('Mukono', 'Mukono', 'Kigumbya');

  const hierarchy = normalizeReviewLocationHierarchy({
    area: 'Kigumbya, Mukono',
    district: 'Mukono'
  });
  assert.deepEqual(hierarchy.errors, []);
  assert.equal(hierarchy.neighborhood, 'Kigumbya');
  assert.equal(hierarchy.city, 'Mukono');
  assert.equal(hierarchy.canonical.key, 'mukono:kigumbya');
});

test('Busisi in Hoima resolves from both spellings and is not Hoima headquarters', () => {
  assertPlace(canonicalizeUgandaLocation('Busisi', 'Hoima'), PLACES.busisi, 'Busisi');
  assertPlace(canonicalizeUgandaLocation('Busiisi', 'Hoima'), PLACES.busisi, 'Busiisi');
  assertPlace(canonicalizeUgandaLocation('Busisi East', 'Hoima'), PLACES.busisi, 'Busisi East');
  assertPlace(canonicalizeUgandaLocation('Busiisi West', 'Hoima'), PLACES.busisi, 'Busiisi West');
  assertPlace(canonicalizeUgandaLocation('Busiisi Division', 'Hoima'), PLACES.busisi, 'Busiisi Division');
  assertInPicker('Hoima', 'Hoima Town', 'Busisi');

  const hierarchy = normalizeReviewLocationHierarchy({
    area: 'Busisi, Hoima',
    district: 'Hoima'
  });
  assert.deepEqual(hierarchy.errors, []);
  assert.equal(hierarchy.neighborhood, 'Busisi');
  assert.equal(hierarchy.city, 'Hoima Town');
  assert.equal(hierarchy.canonical.key, 'hoima:busisi');

  const pin = canonicalizeUgandaLocation('Busisi', 'Hoima');
  assert.ok(Math.abs(pin.lat - 1.434) > 0.01 || Math.abs(pin.lng - 31.352) > 0.01,
    'Busisi pin should not be Hoima district headquarters');
});

test('Kyaninga in Kabarole is pickable under Fort Portal, not the city headquarters', () => {
  assertPlace(canonicalizeUgandaLocation('Kyaninga', 'Kabarole'), PLACES.kyaninga, 'Kyaninga');
  assertPlace(canonicalizeUgandaLocation('Lake Kyaninga', 'Kabarole'), PLACES.kyaninga, 'Lake Kyaninga');
  assertPlace(canonicalizeUgandaLocation('Kyaninga Lodge', 'Kabarole'), PLACES.kyaninga, 'Kyaninga Lodge');
  assertPlace(canonicalizeUgandaLocation('Kyaninga Fort Portal'), PLACES.kyaninga, 'Kyaninga Fort Portal');
  assertInPicker('Kabarole', 'Fort Portal', 'Kyaninga');

  const hierarchy = normalizeReviewLocationHierarchy({
    area: 'Kyaninga, Fort Portal',
    district: 'Kabarole'
  });
  assert.deepEqual(hierarchy.errors, []);
  assert.equal(hierarchy.neighborhood, 'Kyaninga');
  assert.equal(hierarchy.city, 'Fort Portal');
  assert.equal(hierarchy.canonical.key, 'kabarole:kyaninga');

  const pin = canonicalizeUgandaLocation('Kyaninga', 'Kabarole');
  assert.ok(Math.abs(pin.lat - 0.671) > 0.01 || Math.abs(pin.lng - 30.254) > 0.01,
    'Kyaninga pin should not be Fort Portal headquarters');
});

test('Kalagala in Mukono is pickable under Mukono city, not Masaka or Kasangati', () => {
  assertPlace(canonicalizeUgandaLocation('Kalagala', 'Mukono'), PLACES.kalagala, 'Kalagala');
  assertPlace(canonicalizeUgandaLocation('Kalagala Estate', 'Mukono'), PLACES.kalagala, 'Kalagala Estate');
  assertPlace(canonicalizeUgandaLocation('Kalagala Mukono', 'Mukono'), PLACES.kalagala, 'Kalagala Mukono');
  assertPlace(canonicalizeUgandaLocation('Kalagala, Mukono'), PLACES.kalagala, 'Kalagala, Mukono');
  assertInPicker('Mukono', 'Mukono', 'Kalagala');

  const hierarchy = normalizeReviewLocationHierarchy({
    area: 'Kalagala, Mukono',
    district: 'Mukono'
  });
  assert.deepEqual(hierarchy.errors, []);
  assert.equal(hierarchy.neighborhood, 'Kalagala');
  assert.equal(hierarchy.city, 'Mukono');
  assert.equal(hierarchy.canonical.key, 'mukono:kalagala');

  const fromText = resolveCanonicalUgandaLocationFromText(
    'Looking for land in KALAGALA? Location: Kalagala, Mukono District. Plot size: 11.5 decimal. Price: UGX 30,000,000 per plot.'
  );
  assert.equal(fromText.status, 'matched');
  assert.equal(fromText.match.key, 'mukono:kalagala');
  assert.equal(fromText.match.district, 'Mukono');

  const pin = canonicalizeUgandaLocation('Kalagala', 'Mukono');
  assert.ok(Math.abs(pin.lat - 0.434) > 0.01 || Math.abs(pin.lng - 32.61) > 0.01,
    'Kalagala pin should not be Kasangati in Wakiso');
  const masaka = resolveCanonicalUgandaLocation('Kalagala', 'Masaka');
  if (masaka.status === 'matched') {
    assert.notEqual(masaka.match.key, 'mukono:kalagala');
  }
});
