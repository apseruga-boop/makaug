// Bandali Rise (nightlife strip, Bugolobi, Nakawa, Kampala): AI "near" searches
// and the normal location search both recognise it and its spellings.
const test = require('node:test');
const assert = require('node:assert/strict');

const landmarks = require('../services/landmarkService');
const registry = require('../utils/ugandaLocationRegistry');

const CENTRE = { lat: 0.3184929, lng: 32.6200278 };

test('AI distance search places Bandali Rise and its spellings', () => {
  for (const text of [
    'rentals near Bandali Rise',
    'rentals near Bandaly Rise',
    'rentals near bandali',
    'near Bandali Rise Bugolobi',
    'rentals near Bandali Road',
    '2 bedroom apartment near bandaly rise'
  ]) {
    const proximity = landmarks.parseProximityQuery(text);
    assert.ok(proximity && proximity.target, text);
    const centre = landmarks.resolveProximityCenter(proximity.target);
    assert.ok(centre, text);
    assert.equal(centre.name, 'Bandali Rise', text);
    assert.equal(centre.lat, CENTRE.lat, text);
    assert.equal(centre.lng, CENTRE.lng, text);
    assert.equal(centre.source, 'area', text);
  }
});

test('Bandali Rise named without "near" is a search around it', () => {
  for (const text of ['Bandali Rise', 'Bandali Rise rentals', 'rentals in Bandali Rise', 'bandaly rise']) {
    const proximity = landmarks.parseProximityQuery(text);
    assert.ok(proximity, text);
    assert.equal(landmarks.resolveProximityCenter(proximity.target).name, 'Bandali Rise', text);
  }
  // Not a search: someone listing or talking about the street.
  assert.equal(landmarks.parseProximityQuery('list my house on Bandali Rise'), null);
  // Other places are unchanged.
  assert.equal(landmarks.parseProximityQuery('Mulago'), null);
  assert.equal(landmarks.resolveProximityCenter('mulago').name, 'Mulago Hospital');
  assert.equal(landmarks.resolveProximityCenter('bugolobi').name, 'Bugolobi');
});

test('location search knows Bandali Rise as a road corridor around Bugolobi', () => {
  for (const q of ['Bandali Rise', 'Bandaly Rise', 'Bandali', 'Bandali Rise Bugolobi', 'Bandali Road', 'Bandaly Rd']) {
    const road = registry.mainRoadCorridorByQuery(q);
    assert.ok(road, q);
    assert.equal(road.key, 'road:bandali-rise', q);
    assert.deepEqual(road.areas.map((a) => a.key), ['kampala:bugolobi', 'kampala:mbuya', 'kampala:nakawa', 'kampala:luzira', 'kampala:naguru'], q);
  }
  assert.equal(registry.mainRoadCorridorByKey('road:bandali-rise').name, 'Bandali Rise');
  // Existing roads unchanged; bare area names are not roads.
  assert.equal(registry.mainRoadCorridorByQuery('Entebbe Road').key, 'road:entebbe-road');
  assert.equal(registry.mainRoadCorridorByQuery('Kira'), null);
  assert.equal(registry.mainRoadCorridorByQuery('Bugolobi'), null);
});
