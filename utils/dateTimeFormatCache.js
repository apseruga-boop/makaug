'use strict';

/**
 * One Intl.DateTimeFormat per locale and options, made once and reused.
 *
 * Making one costs tens of microseconds; formatting with one made already
 * costs about one. The staff and calling screens made a new one for every row
 * they read: the 18 Dec 2026 stall profiles name staffPerformance's
 * kampalaDay, run about a million and a half times for one load of the
 * activity grid (14 days x each person x every row). A formatter does not
 * change once made, so the text it gives is the same.
 *
 * Only formatters with an explicit timeZone are kept: one without takes the
 * process's zone when it is made, and tests change that.
 */
const formats = new Map();
const MAX_FORMATS = 200;

function dateTimeFormat(locale, options = {}) {
  if (!options || !options.timeZone) return new Intl.DateTimeFormat(locale, options);
  const key = `${Array.isArray(locale) ? locale.join(',') : String(locale)}|${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, options);
    if (formats.size < MAX_FORMATS) formats.set(key, format);
  }
  return format;
}

module.exports = { dateTimeFormat };
