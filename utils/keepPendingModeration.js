'use strict';

const { appendModerationNote } = require('./moderationNotes');

// Generic button labels are not hold reasons.
const GENERIC_PENDING_REASONS = /^(?:staff moderation update|staff approved after moderation review)$/i;

function clean(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}

// "Keep pending" must not lose why a listing is held. A typed reason wins;
// otherwise the row's current reason stays. A typed internal note is added
// under the notes already stored, with who wrote it and when.
function keepPendingModerationFields(current = {}, { reason = null, notes = null, author = 'staff', at = new Date() } = {}) {
  const typedReason = clean(reason);
  const storedReason = clean(current.moderation_reason);
  const nextReason = typedReason && !GENERIC_PENDING_REASONS.test(typedReason)
    ? typedReason
    : (storedReason || typedReason || null);
  const typedNote = clean(notes);
  const nextNotes = typedNote
    ? appendModerationNote(current.moderation_notes, typedNote, { author, at })
    : null;
  return { reason: nextReason, notes: nextNotes || null };
}

// Keep pending is for a listing already in review. It must not silently take a
// live or rejected listing back to pending (71A073 and 73968B, 30 Nov 2026).
const KEEP_PENDING_BLOCKED_STATUSES = ['approved', 'live', 'published', 'sold', 'rejected'];

function keepPendingBlockedReason(status = '') {
  const current = String(status || '').trim().toLowerCase();
  if (['approved', 'live', 'published', 'sold'].includes(current)) {
    return {
      blocked: true,
      httpStatus: 409,
      code: 'use_unpublish_for_live_listing',
      error: 'This listing is already live. Use Unpublish, and type a reason, to take it off the site.'
    };
  }
  if (current === 'rejected') {
    return {
      blocked: true,
      httpStatus: 409,
      code: 'rejected_not_kept_pending',
      error: 'This listing is rejected. Use Return to review if it should be looked at again.'
    };
  }
  return { blocked: false };
}

module.exports = { keepPendingModerationFields, keepPendingBlockedReason, KEEP_PENDING_BLOCKED_STATUSES };

