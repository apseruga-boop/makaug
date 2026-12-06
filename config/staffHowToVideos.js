'use strict';

/**
 * Staff how-to videos (Arthur, 6 Dec 2026). Short recordings of the real staff
 * desk, made on a local copy with practice data only (no real people, phones or
 * payments). English voice and English captions on screen; the titles and notes
 * below are in all 9 site language packs.
 *
 * Files live in media/staff-howto/, outside the public /assets folder, and are
 * only served to a signed-in staff login (GET /api/admin/desk/howto/<file>).
 * They are recorded with scripts/staff-howto/record.js and joined with
 * scripts/staff-howto/render.js. `seconds` is the length of the finished file.
 */
const VIDEOS = Object.freeze([
  { id: 'making-a-call', title: 'Making a call on the calling screen', note: 'Start calling, press Call now and follow the script.', seconds: 50 },
  { id: 'call-outcome', title: 'Recording the outcome of a call', note: 'Pick what happened, add a short note and save.', seconds: 40 },
  { id: 'pay-link', title: 'Texting a pay link and checking MoMo', note: 'Text the pay link from the phone, then mark it when they pay.', seconds: 51 },
  { id: 'found-online', title: 'Reviewing a found-online listing', note: 'Preview it, check the details, then approve or reject it.', seconds: 44 },
  { id: 'agent-listing', title: "Reviewing an agent's listing", note: 'Check the photos, price and place, then approve it or give a reason.', seconds: 48 },
  { id: 'lead-queue', title: 'Working the lead queue', note: 'Start with who needs action and record what you did.', seconds: 38 },
  { id: 'first-day', title: 'First day: setup link, phone and mic check', note: 'Set your password, sign in, connect your phone and check the mic.', seconds: 70 },
  { id: 'record-payment', title: 'Recording a MoMo payment from the SMS', note: 'Paste the MoMo SMS, pick who paid and save.', seconds: 38 },
  { id: 'callbacks', title: 'Callbacks due and one-tap No answer', note: 'Call back the people due first. No answer is one tap.', seconds: 44 },
  { id: 'add-listing', title: 'Adding a listing', note: "Add a property step by step: details, map, photos and the owner's contact.", seconds: 72 },
  { id: 'edit-listing', title: 'Editing a listing: photos, AI, Move to and Featured', note: 'On the King desk, Agents & owners: change photos, improve the description, feature it or move it.', seconds: 61 },
  { id: 'my-pay', title: 'Checking My pay', note: 'See your salary, commission and payments for this month.', seconds: 37 }
]);

// The six starter slots from migration 249. A slot King never gave a link to is
// covered by the video above and is not shown twice.
const STARTER_SLOT_TITLES = Object.freeze([
  'Making a call on the calling screen',
  'Recording the outcome of a call',
  'Texting a pay link and checking MoMo',
  'Reviewing a found-online listing',
  "Reviewing an agent's listing",
  'Working the lead queue'
]);

const FILE_RE = /^([a-z0-9-]{3,40})\.(mp4|jpg)$/;
const BASE = '/api/admin/desk/howto/';

/** The file name a request may ask for, or null. Only the listed videos and their posters. */
function fileFor(name) {
  const m = FILE_RE.exec(String(name || ''));
  if (!m || !VIDEOS.some((v) => v.id === m[1])) return null;
  return { file: `${m[1]}.${m[2]}`, type: m[2] === 'mp4' ? 'video/mp4' : 'image/jpeg' };
}

function catalogue() {
  return VIDEOS.map((v, i) => ({
    id: `howto-${v.id}`, key: v.id, position: i + 1, title: v.title, note: v.note, seconds: v.seconds,
    url: `${BASE}${v.id}.mp4`, poster: `${BASE}${v.id}.jpg`, ready: true, inline: true
  }));
}

module.exports = { VIDEOS, STARTER_SLOT_TITLES, fileFor, catalogue, BASE };
