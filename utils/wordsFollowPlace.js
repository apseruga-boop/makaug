'use strict';

/**
 * The words we wrote about a listing, when a reviewer puts its place right.
 *
 * 30 Dec 2026: a house was moved from Nabusugwe, Wakiso, to Nabusugwe, Mukono,
 * and its page went on opening with "… for sale in Nabusugwe, Wakiso". Ten
 * listings said one district on the map and another in their first line
 * (1 Jan 2027). The assistant writes that line, and the title, from the place;
 * they follow it. What the agent wrote himself is left as he wrote it.
 */
const OPENING = 240;

function clean(value) {
  return String(value === null || value === undefined ? '' : value).replace(/\s+/g, ' ').trim();
}

function escape(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
}

/**
 * `existing` the row, `patch` what the reviewer sends. Returns the title and
 * description that follow, or {} when nothing of ours names the old place. A
 * title or a description the reviewer changed in the same save is his.
 */
function wordsFollowPlace(existing = {}, patch = {}) {
  const has = (key) => Object.prototype.hasOwnProperty.call(patch, key);
  const was = { area: clean(existing.area), district: clean(existing.district) };
  const now = {
    area: has('area') ? clean(patch.area) : was.area,
    district: has('district') ? clean(patch.district) : was.district
  };
  if (!was.area || !now.area || !now.district) return {};
  if (was.area.toLowerCase() === now.area.toLowerCase() && was.district.toLowerCase() === now.district.toLowerCase()) return {};
  const typed = (key) => has(key) && clean(patch[key]) && clean(patch[key]) !== clean(existing[key]);
  const out = {};
  if (was.area.toLowerCase() !== now.area.toLowerCase() && !typed('title')) {
    const title = String(existing.title || '');
    const named = new RegExp(`\\bin\\s+${escape(was.area)}(?=\\s*(?:$|[,.]))`, 'i');
    if (named.test(title)) out.title = title.replace(named, () => `in ${now.area}`);
  }
  if (was.district && !typed('description')) {
    const description = String(existing.description || '');
    const opening = description.slice(0, OPENING);
    const named = new RegExp(`\\bin\\s+${escape(was.area)},\\s*${escape(was.district)}(?![A-Za-z])`, 'i');
    if (named.test(opening)) out.description = opening.replace(named, () => `in ${now.area}, ${now.district}`) + description.slice(OPENING);
  }
  return out;
}

module.exports = { wordsFollowPlace };
