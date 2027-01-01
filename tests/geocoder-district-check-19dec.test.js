'use strict';

// 19 Dec 2026 map-pin cleanup: a pin must not contradict the listing's
// district, a listing that names an area must not be parked on the district
// centre, and lakeside land such as Lutembe Beach stays land.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const {
  classifyListingLocation,
  correctedPinForNewListing
} = require('../services/listingCoordinateRepairService');
const { isOnUgandaLand, isInUgandaWater } = require('../utils/ugandaLand');
const { districtAtPoint } = require('../utils/ugandaDistricts');

const GANGU_TEREGO = { latitude: 3.258271, longitude: 31.119397 };
const WAKISO_CENTRE = { latitude: 0.4044, longitude: 32.4594 };
const LUTEMBE = { latitude: 0.166186, longitude: 32.577925 };

test('district boundaries: Gangu in Terego is Terego, Gombe is Butambala, Entebbe counts as Wakiso', () => {
  assert.equal(districtAtPoint(GANGU_TEREGO.latitude, GANGU_TEREGO.longitude), 'terego');
  assert.equal(districtAtPoint(0.4044, 32.4594), 'wakiso');
  assert.equal(districtAtPoint(0.3476, 32.5825), 'kampala');
});

test('"Gangu, Kampala" pinned in Gangu, Terego (about 360 km away) is rejected, not kept', () => {
  const row = { title: 'Room for rent in Gangu', area: 'Gangu', district: 'Kampala', ...GANGU_TEREGO };
  const decision = classifyListingLocation(row);
  assert.equal(decision.action, 'clear');
  assert.equal(decision.reason, 'pin_in_another_district');
  assert.equal(decision.pin_district, 'terego');
  assert.ok(decision.km > 300, `distance ${decision.km}`);
  const fix = correctedPinForNewListing(row);
  assert.ok(fix, 'a new listing gets the wrong pin removed');
  assert.equal(fix.latitude, null);
  assert.equal(fix.longitude, null);
  assert.equal(fix.coords_fix.action, 'clear');
  assert.deepEqual(fix.coords_fix.previous, GANGU_TEREGO);
});

test('a pin in another district moves to the listing area centre when that area has one', () => {
  const row = { title: 'Plots for sale at Maya on Masaka Road', area: 'Maya', district: 'Wakiso', latitude: 1.185473, longitude: 31.068258 };
  const decision = classifyListingLocation(row);
  assert.equal(decision.action, 'repin');
  assert.equal(decision.reason, 'pin_in_another_district');
  assert.equal(decision.pin_district, 'kikuube');
  assert.ok(Math.abs(decision.to_point.lat - 0.253) < 0.01 && Math.abs(decision.to_point.lng - 32.418) < 0.01);
  const fix = correctedPinForNewListing(row);
  assert.equal(fix.latitude, decision.to_point.lat);
  assert.equal(fix.longitude, decision.to_point.lng);
});

test('"Busika, Luwero" pinned at Busika, Kyankwanzi moves back to Busika, Luwero', () => {
  const decision = classifyListingLocation({ title: 'Busika estate plots for sale', area: 'Busika', district: 'Luwero', latitude: 1.083333, longitude: 31.6 });
  assert.equal(decision.action, 'repin');
  assert.equal(decision.pin_district, 'kyankwanzi');
  assert.equal(districtAtPoint(decision.to_point.lat, decision.to_point.lng), 'luwero');
});

test('a pin in the right district is not rejected (Gombe, Butambala)', () => {
  const decision = classifyListingLocation({ title: 'Land for sale in Gombe', area: 'Gombe', district: 'Butambala', latitude: 0.1833, longitude: 32.0833 });
  assert.notEqual(decision.reason, 'pin_in_another_district');
  assert.notEqual(decision.action, 'clear');
});

test('a pin on the listing own district centre is not used for a named area that has a centre: moved to the area', () => {
  const decision = classifyListingLocation({ title: 'House for sale in Kyaliwajjala', area: 'Kyaliwajjala', district: 'Wakiso', ...WAKISO_CENTRE });
  assert.equal(decision.action, 'repin');
  assert.equal(decision.reason, 'district_centre_pin_for_specific_area');
  assert.ok(Math.abs(decision.to_point.lat - 0.377) < 0.01 && Math.abs(decision.to_point.lng - 32.639) < 0.01);
});

test('a named area with no known centre is not parked on the district centre: the centre pin is cleared', () => {
  // Nakawuka was the one here until it got a centre (1 Jan 2027).
  const row = { title: 'Land for sale in Bbanda', area: 'Bbanda', district: 'Wakiso', ...WAKISO_CENTRE };
  const decision = classifyListingLocation(row);
  assert.equal(decision.action, 'clear');
  assert.equal(decision.reason, 'district_centre_pin_for_specific_area_without_centre');
  const fix = correctedPinForNewListing(row);
  assert.equal(fix.latitude, null);
  assert.equal(fix.longitude, null);
  assert.deepEqual(fix.coords_fix.previous, WAKISO_CENTRE);
});

test('a district-only listing on its district centre stays there', () => {
  for (const area of ['Wakiso', '', null]) {
    const decision = classifyListingLocation({ title: 'Land for sale in Wakiso', area, district: 'Wakiso', ...WAKISO_CENTRE });
    assert.equal(decision.action, 'ok', `area ${area}`);
    assert.equal(decision.reason, 'district_centre_pin');
    assert.equal(correctedPinForNewListing({ title: 'Land for sale in Wakiso', area, district: 'Wakiso', ...WAKISO_CENTRE }), null);
  }
});

test('a missing pin is filled from the area centre only when the area is known', () => {
  const known = correctedPinForNewListing({ title: 'House in Kyaliwajjala', area: 'Kyaliwajjala', district: 'Wakiso' });
  assert.ok(known && Number.isFinite(known.latitude));
  assert.equal(known.coords_fix.reason, 'missing_pin');
  assert.equal(correctedPinForNewListing({ title: 'Land in Bbanda', area: 'Bbanda', district: 'Wakiso' }), null);
  assert.equal(correctedPinForNewListing({ title: 'Land in Wakiso', area: 'Wakiso', district: 'Wakiso' }), null);
});

test('Lutembe Beach and other lakeside land count as land; open lake water does not', () => {
  assert.equal(isOnUgandaLand(LUTEMBE.latitude, LUTEMBE.longitude), true);
  assert.equal(isInUgandaWater(LUTEMBE.latitude, LUTEMBE.longitude), false);
  assert.equal(isOnUgandaLand(-0.3, 32.9), false, 'Lake Victoria');
  assert.equal(isOnUgandaLand(0.3476, 32.5825), true, 'Kampala');
  assert.equal(isOnUgandaLand(-1.286, 36.817), false, 'Nairobi');
});

test('a Lutembe Beach listing keeps its lakeside pin', () => {
  const decision = classifyListingLocation({ title: 'Land for sale at Lutembe Beach', area: 'Lutembe', district: 'Wakiso', ...LUTEMBE });
  assert.equal(decision.action, 'ok');
  assert.equal(correctedPinForNewListing({ title: 'Land for sale at Lutembe Beach', area: 'Lutembe', district: 'Wakiso', ...LUTEMBE }), null);
});

function loadClientLand() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  const a = src.indexOf('const UGANDA_LAND_GEOMETRY');
  const b = src.indexOf('function isLikelyUgandaCoordinate');
  const context = { ACTIVE_LOCATION_COUNTRY: { countryCode: 'UG' } };
  vm.createContext(context);
  vm.runInContext(`${src.slice(a, b)}; this.isOnUgandaLand = isOnUgandaLand;`, context);
  return context;
}

test('the website map keeps the Lutembe Beach pin and still rejects lake water', () => {
  const client = loadClientLand();
  assert.equal(client.isOnUgandaLand(LUTEMBE.latitude, LUTEMBE.longitude), true);
  assert.equal(client.isOnUgandaLand(-0.3, 32.9), false);
  assert.equal(client.isOnUgandaLand(0.3476, 32.5825), true);
});

test('the website map does not draw a named area with no centre on the district centre', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  const start = src.indexOf('function approximatePlacePoint(');
  const body = src.slice(start, src.indexOf('function getListingMapPoint(', start));
  assert.match(body, /namedArea/);
  assert.match(body, /return null;/);
});
