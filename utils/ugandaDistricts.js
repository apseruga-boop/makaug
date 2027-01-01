'use strict';

// Which district a map pin is in, from the OpenStreetMap district and city
// boundaries (data/uganda-districts.geojson, © OpenStreetMap contributors,
// ODbL). City boundaries are read as their parent district, and OSM spellings
// are mapped to the names listings use. A pin in a lake inside a district
// still gets that district; water is checked separately (utils/ugandaLand).

const fs = require('fs');
const path = require('path');

const features = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'uganda-districts.geojson'), 'utf8')).features;

const DISTRICT_ALIASES = {
  'entebbe city': 'wakiso',
  luweero: 'luwero',
  'arua city': 'arua',
  'fort portal city': 'kabarole',
  'gulu city': 'gulu',
  'hoima city': 'hoima',
  'jinja city': 'jinja',
  'masaka city': 'masaka',
  'mbale city': 'mbale',
  'mbarara city': 'mbarara',
  'soroti city': 'soroti',
  sembabule: 'ssembabule'
};

function normalizeDistrictName(name) {
  const key = String(name || '').trim().toLowerCase();
  return DISTRICT_ALIASES[key] || key;
}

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

function pointInGeometry(lng, lat, geometry) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.some((polygon) => {
    if (!polygon.length || !pointInRing(lng, lat, polygon[0])) return false;
    for (let hole = 1; hole < polygon.length; hole += 1) {
      if (pointInRing(lng, lat, polygon[hole])) return false;
    }
    return true;
  });
}

// Listing district name (lower case) for a pin, or '' when the pin is in no
// district polygon (outside Uganda, or right on a simplified border).
function districtAtPoint(lat, lng) {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return '';
  for (const feature of features) {
    if (pointInGeometry(longitude, latitude, feature.geometry)) return normalizeDistrictName(feature.properties.name);
  }
  return '';
}

let centres = null;

/**
 * The middle of a district, for telling places that are near each other from
 * places at two ends of the country. Its own boundary comes before a city's
 * inside it. Null for a name with no boundary.
 */
function districtCentre(name = '') {
  if (!centres) {
    centres = new Map();
    for (const feature of features) {
      const own = String(feature.properties.name || '').trim().toLowerCase();
      const key = normalizeDistrictName(own);
      if (centres.has(key) && own !== key) continue;
      const polygons = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
      let best = null;
      for (const [ring] of polygons) {
        let area = 0;
        let lng = 0;
        let lat = 0;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const cross = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
          area += cross;
          lng += (ring[j][0] + ring[i][0]) * cross;
          lat += (ring[j][1] + ring[i][1]) * cross;
        }
        if (area && (!best || Math.abs(area) > best.size)) best = { size: Math.abs(area), lat: lat / (3 * area), lng: lng / (3 * area) };
      }
      if (best) centres.set(key, { lat: best.lat, lng: best.lng });
    }
  }
  return centres.get(normalizeDistrictName(name)) || null;
}

module.exports = { districtAtPoint, districtCentre, normalizeDistrictName };
