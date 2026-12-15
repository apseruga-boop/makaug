'use strict';

/**
 * Office closed days for the calling team (Arthur, 15 Dec 2026: the Christmas
 * break notice). On these Kampala dates the automatic pace banners and the
 * "behind" nudge do not fire, and Road to 1000 adds no daily target, so no
 * shortfall from these days carries over. Weekends are handled separately.
 * Tue 29 and Wed 30 Dec 2026 are normal working days.
 */
const STAFF_CLOSED_DAYS = Object.freeze([
  '2026-12-25', // Fri, Christmas Day
  '2026-12-28', // Mon
  '2026-12-31', // Thu, New Year\'s Eve
  '2027-01-01'  // Fri, New Year's Day
]);
const CLOSED = new Set(STAFF_CLOSED_DAYS);

function isStaffClosedDay(day) {
  return CLOSED.has(String(day || '').slice(0, 10));
}

module.exports = { STAFF_CLOSED_DAYS, isStaffClosedDay };
