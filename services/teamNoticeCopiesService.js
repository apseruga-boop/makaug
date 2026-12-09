'use strict';

/**
 * Who gets every notice the owner gets (Arthur, 9 Dec 2026: "make sure that
 * Sharon is receiving the same notifications as I am ... she's got admin
 * access ... the morning notification").
 *
 * The owner's notices go to numbers set on the server: the lead desk's alert
 * and morning-report lists, the "agent removed" list, the AI CEO report list,
 * and the owner numbers that payment-link and welcome notices go to. A member
 * of staff added to those would have to be added in five places, by somebody
 * with the server's settings, and would be forgotten in the next one. So the
 * people who get the same notices as the owner are saved once, in King
 * (Sales & Revenue › Settings, key `notice_copies`: a name and the full
 * WhatsApp number), and every one of those lists has them added.
 *
 * They get the notices, not the owner's powers: nothing here makes a number an
 * owner number (aiCeoControlService.isAiCeoOwnerPhone is untouched), and the
 * numbers are never written in the code.
 */

let copies = Object.freeze([]);

function digitsOf(value) {
  return String(value || '').replace(/\D+/g, '');
}

/** The saved list, read the way Agent 007's staff list is: a name and a full number each, or the line is refused. */
function parseNoticeCopies(list) {
  return require('./whatsappEmployeeIntakeService').parseAgent007Staff(list);
}

/** Keep the saved list for the recipient lists below. Returns what was kept. */
function rememberNoticeCopies(list) {
  copies = Object.freeze(parseNoticeCopies(list).staff);
  return copies;
}

/** The people saved to get the owner's notices, as { name, phone } (digits). */
function noticeCopies() {
  return copies;
}

/** Their numbers, "+<digits>", for a list of WhatsApp recipients. */
function noticeCopyPhones() {
  return copies.map((member) => `+${member.phone}`);
}

/**
 * A recipient list with the people who get the owner's notices added, after
 * it and only when not on it already (by the last nine digits, the way the
 * team lists are compared). The list itself is left as it was given.
 */
function withNoticeCopies(list = []) {
  const given = Array.isArray(list) ? list : [];
  // Nobody saved: the list exactly as it was.
  if (!copies.length) return given;
  const out = [...given];
  const seen = new Set(given.map((value) => digitsOf(value).slice(-9)).filter((key) => key.length >= 9));
  for (const phone of noticeCopyPhones()) {
    const key = digitsOf(phone).slice(-9);
    if (key.length < 9 || seen.has(key)) continue;
    seen.add(key);
    out.push(phone);
  }
  return out;
}

/** Read the saved list again (billingOpsService keeps it for a minute). */
async function loadNoticeCopies(db) {
  const settings = await require('./billingOpsService').getSettings(db);
  return rememberNoticeCopies(settings && settings.notice_copies);
}

module.exports = {
  loadNoticeCopies,
  noticeCopies,
  noticeCopyPhones,
  parseNoticeCopies,
  rememberNoticeCopies,
  withNoticeCopies
};
