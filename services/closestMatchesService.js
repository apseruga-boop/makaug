'use strict';

// No-results rescue (Arthur, 9 Dec 2026): when a search finds nothing, show the
// closest listings instead of a dead end. GET /api/properties/closest takes the
// same query as the search that came back empty and tries, in order:
//
//   1. nearby_area   the same place and up to 7 km round it (the registry's
//                    nearby areas), budget widened to 60%–150%, any beds/extras
//   2. within_15km   15 km round the place's centre (ugandaLocationRegistry,
//                    else landmarkService), widened budget, any property type
//   3. within_40km   40 km round the centre, any price
//   4. similar_price the same kind of listing anywhere, widened budget
//
// The first step with any listing wins. Each step runs the normal public list
// handler, so the same visibility rules apply. Answers are cached for 10 minutes.

const landmarks = require('./landmarkService');

const LIMIT = 6;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 300;
const STEPS = Object.freeze(['nearby_area', 'within_15km', 'within_40km', 'similar_price']);
const KEEP = ['listing_type', 'type', 'category', 'student_portal', 'commercial_type', 'transaction_type', 'currency', 'language', 'lang'];

function text(value) {
  return String(Array.isArray(value) ? value[0] : (value == null ? '' : value)).trim().slice(0, 160);
}

function positiveInt(value) {
  const n = Math.round(Number(String(value == null ? '' : value).replace(/[^\d.]/g, '')));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// A usable point inside Uganda (some registry entries carry 0,0).
function usablePoint(lat, lng) {
  const a = Number(lat);
  const b = Number(lng);
  return Number.isFinite(a) && Number.isFinite(b) && a > -1.6 && a < 4.4 && b > 29.4 && b < 35.1;
}

function locationKeys(query = {}) {
  return [query.locations, query.location_ids, query.location_id]
    .flatMap((v) => (Array.isArray(v) ? v : [v]))
    .flatMap((v) => String(v || '').split(','))
    .map((v) => v.trim())
    .filter(Boolean)
    .slice(0, 6);
}

// The point the search was about: a picked place, else the typed area.
function searchCenter(query = {}, { registry = null } = {}) {
  let reg = registry;
  if (!reg) {
    try { reg = require('../utils/ugandaLocationRegistry'); } catch (_) { reg = null; }
  }
  for (const key of locationKeys(query)) {
    const entry = reg && typeof reg.canonicalLocationByKey === 'function' ? reg.canonicalLocationByKey(key) : null;
    const point = entry ? ((reg.canonicalLocationPinPoint && reg.canonicalLocationPinPoint(entry)) || entry) : null;
    if (point && usablePoint(point.lat, point.lng)) {
      return { name: entry.name || key, lat: Number(point.lat), lng: Number(point.lng) };
    }
  }
  const typed = text(query.area || query.query || query.search || query.district);
  if (!typed) return null;
  const area = landmarks.areaCenter(typed);
  const hit = area && usablePoint(area.lat, area.lng) ? area : landmarks.resolveProximityCenter(typed);
  return hit && usablePoint(hit.lat, hit.lng)
    ? { name: hit.name || typed, lat: Number(hit.lat), lng: Number(hit.lng) }
    : null;
}

// The budget, widened: 60% of the lowest and 150% of the highest.
function widenedBudget(query = {}) {
  const min = positiveInt(query.min_price || query.minPrice);
  const max = positiveInt(query.max_price || query.maxPrice);
  return {
    ...(min ? { min_price: String(Math.round(min * 0.6)) } : {}),
    ...(max ? { max_price: String(Math.round(max * 1.5)) } : {})
  };
}

function closestSearchSteps(query = {}, center = null) {
  const base = { status: 'approved', public_only: '1', limit: String(LIMIT), page: '1', include_summary: '0', source: 'no_results_rescue' };
  for (const key of KEEP) if (text(query[key])) base[key] = text(query[key]);
  const budget = widenedBudget(query);
  const propertyType = text(query.property_type || query.propertyType);
  const keys = locationKeys(query);
  const typed = text(query.area || query.query || query.search);
  const steps = [];
  if (keys.length || typed) {
    steps.push({
      step: 'nearby_area',
      query: {
        ...base, ...budget,
        ...(propertyType ? { property_type: propertyType } : {}),
        ...(keys.length ? { locations: keys.join(',') } : { area: typed }),
        nearby: '7'
      }
    });
  }
  if (center) {
    const point = { lat: String(center.lat), lng: String(center.lng) };
    // Fetch more than are shown, so the nearest can be picked (the list is newest first).
    const wide = { limit: '30' };
    steps.push({ step: 'within_15km', query: { ...base, ...budget, ...point, ...wide, radiusKm: '15' } });
    steps.push({ step: 'within_40km', query: { ...base, ...point, ...wide, radiusKm: '40' } });
  }
  steps.push({ step: 'similar_price', query: { ...base, ...budget } });
  return steps;
}

function createClosestMatches({ runSearch, now = () => Date.now(), logger = null } = {}) {
  const cache = new Map();
  return async function closestMatches(query = {}) {
    const center = searchCenter(query);
    const steps = closestSearchSteps(query, center);
    const cacheKey = JSON.stringify(steps.map((s) => s.query));
    const hit = cache.get(cacheKey);
    if (hit && now() - hit.at < CACHE_TTL_MS) return hit.value;
    let value = { rows: [], step: null, center: center ? center.name : null };
    // One query at a time, so a rescue never holds more than one pool connection.
    for (const { step, query: q } of steps) {
      let body = null;
      try {
        body = await runSearch(q);
      } catch (error) {
        if (logger && typeof logger.warn === 'function') logger.warn('Closest matches step failed', { step, message: error && error.message });
      }
      const all = Array.isArray(body && body.data) ? body.data : [];
      const dist = (row) => { const d = Number(row && row.distance_km); return Number.isFinite(d) ? d : Infinity; };
      const rows = (q.radiusKm ? [...all].sort((a, b) => dist(a) - dist(b)) : all).slice(0, LIMIT);
      if (rows.length) { value = { rows, step, center: center ? center.name : null }; break; }
    }
    cache.set(cacheKey, { at: now(), value });
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    return value;
  };
}

module.exports = { STEPS, usablePoint, LIMIT, searchCenter, widenedBudget, closestSearchSteps, createClosestMatches };
