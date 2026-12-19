'use strict';

// Uganda's land, not the bounding box. The polygon is Natural Earth 10m
// admin-0 with a small border allowance, minus Lakes Victoria, Kyoga, Albert,
// Edward and George. See data/uganda-land.geojson.
//
// 19 Dec 2026: that lake outline is coarse. It marks some shoreline land as
// water, for example Lutembe Beach (about 80 m inland of the real Lake
// Victoria shore), and a repair would have moved that pin to Wakiso town. A
// point the old outline rejects now counts as land when it is inside Uganda's
// border and not inside the OpenStreetMap lakes and rivers in
// data/uganda-water.geojson. Points the old outline accepts stay accepted, so
// the border allowance (Malaba town) is unchanged.

const fs = require('fs');
const path = require('path');

function readGeometry(file) {
  const geojson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', file), 'utf8'));
  return geojson.features[0].geometry;
}

const geometry = readGeometry('uganda-land.geojson');
const countryGeometry = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'uganda-country.geojson'), 'utf8')).features[0].geometry;
const waterGeometries = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'uganda-water.geojson'), 'utf8'))
  .features.map((feature) => feature.geometry);

function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const crosses = (yi > lat) !== (yj > lat);
    if (crosses && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function pointInPolygon(lng, lat, coordinates) {
  if (!coordinates || !coordinates.length || !pointInRing(lng, lat, coordinates[0])) return false;
  for (let hole = 1; hole < coordinates.length; hole += 1) {
    if (pointInRing(lng, lat, coordinates[hole])) return false;
  }
  return true;
}

function inGeom(geom, lat, lng) {
  const polygons = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  return polygons.some((polygon) => pointInPolygon(lng, lat, polygon));
}

function isInUgandaWater(lat, lng) {
  return waterGeometries.some((geom) => inGeom(geom, lat, lng));
}

function isOnUgandaLand(lat, lng) {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  if (inGeom(geometry, latitude, longitude)) return true;
  // Rejected by the coarse outline: keep it only if it is inside the country
  // and not in a lake or river.
  if (!inGeom(countryGeometry, latitude, longitude)) return false;
  return !isInUgandaWater(latitude, longitude);
}

module.exports = {
  isOnUgandaLand,
  isInUgandaWater,
  ugandaLandGeometry: geometry
};
