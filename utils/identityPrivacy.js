'use strict';

/**
 * People's IDs are King's alone.
 *
 * Arthur, 19 Dec 2026: "the IDs are only viewed to people on the King
 * dashboard, myself and Sharon, who have access to the King. The staff people
 * do not have access to people's IDs at all."
 *
 * King is the admin key or an admin / super_admin login. A staff login
 * (moderator, callers included) gets 403 on every route that hands over an ID
 * document, with a message that says why (not 401, which signs the staff
 * dashboard out), and every ID number or ID document reference in what staff
 * routes send back is replaced by KING_ONLY, which says there is one without
 * saying what it is. Whether something is on file stays visible: staff still
 * need to know who to ask for their ID.
 */

const KING_ROLES = new Set(['admin', 'super_admin']);
const KING_ONLY = '•••• (King only)';
const KING_ONLY_ID_ERROR = 'Only King (Arthur and Sharon) can open ID documents.';

// Routes on /api/admin that hand over an ID document, an ID file or an ID file's details.
const ID_DOCUMENT_PATH = /^\/(?:agent-manager\/agents\/[^/]+\/(?:id-files|signup-id)|agent-manager\/id-files\/[^/]+(?:\/archive)?|agents\/[^/]+\/identity-document|properties\/[^/]+\/id-document)$/;

function normalizePath(path = '') {
  const raw = String(path || '').split('?')[0];
  const trimmed = raw.replace(/\/+$/, '') || '/';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

function isIdentityDocumentPath(path = '') {
  return ID_DOCUMENT_PATH.test(normalizePath(path));
}

/** Whether this request is King's: the admin key, or a signed-in admin or super admin. */
function isKingRequest(req = {}) {
  const admin = (req && req.adminAuth) || {};
  if (admin.type === 'api_key') return true;
  // The King dashboard sends the admin key with a staff route's request too.
  const expected = String(process.env.ADMIN_API_KEY || '');
  const sent = req && typeof req.get === 'function' ? String(req.get('x-api-key') || '') : '';
  if (expected && sent && sent === expected) return true;
  // requireListingModerationAccess marks a staff login this way.
  if (admin.type === 'moderator') return false;
  const role = String(admin.role || req?.staffAuth?.role || req?.userAuth?.role || '').toLowerCase();
  return KING_ROLES.has(role);
}

// Keys whose value is an ID number, and keys whose value is an ID document (a link, a private ref, the picture itself).
const ID_NUMBER_KEY = /^(?:nin|id_number|id_no|national_id|national_id_number|nin_number|broker_national_id_number|passport_number|identity_number)$/i;
const ID_DOCUMENT_KEY = /^(?:id_document_url|identity_document_url|id_document_data_url|identity_document_data_url|id_document_signed_url|identity_document_signed_url|id_photo_url|identity_photo_url)$/i;

function hasValue(value) {
  if (value == null) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return true;
}

/**
 * The same value with every ID number and ID document reference, at any
 * depth, replaced by KING_ONLY ('' and null stay as they are, so "missing"
 * still reads as missing). ID file lists keep what each file is and when it
 * came, never its id.
 */
function scrubIdentity(value, depth = 0) {
  if (depth > 10 || value == null) return value;
  if (Array.isArray(value)) return value.map((item) => scrubIdentity(item, depth + 1));
  if (value instanceof Date || Buffer.isBuffer(value)) return value;
  if (typeof value !== 'object') return value;
  const out = {};
  for (const [key, inner] of Object.entries(value)) {
    if (ID_NUMBER_KEY.test(key) || ID_DOCUMENT_KEY.test(key)) {
      out[key] = hasValue(inner) ? KING_ONLY : inner;
    } else if (key === 'id_files' && Array.isArray(inner)) {
      out[key] = inner.map((file) => ({
        kind: file?.kind || '',
        label: file?.label || '',
        uploaded_at: file?.uploaded_at || null,
        archived_at: file?.archived_at || null,
        king_only: true
      }));
    } else {
      out[key] = scrubIdentity(inner, depth + 1);
    }
  }
  return out;
}

/** Express middleware: what this response sends a non-King login is scrubbed of IDs. */
function scrubIdentityForNonKing(req, res, next) {
  const json = res.json.bind(res);
  res.json = (body) => json(isKingRequest(req) ? body : scrubIdentity(body));
  return next();
}

/** For a route that hands over an ID document: 403 for anyone but King. */
function refuseNonKing(req, res) {
  if (isKingRequest(req)) return false;
  res.status(403).json({ ok: false, error: KING_ONLY_ID_ERROR, king_only: true });
  return true;
}

// A Ugandan NIN typed in a chat: CM or CF, the year of birth, ten more letters and figures.
const TYPED_NIN = /\b[CP][MF][\s.-]?\d{2}(?:[\s.-]?[A-Z0-9]){10}\b/gi;

/**
 * Words from a chat with any ID number in them hidden. 2 Jan 2027: every agent
 * was asked for a photo of their ID, and some type the number instead. What
 * staff read (the team's notes, the calling screen) never shows one.
 */
function hideTypedIdNumbers(text = '') {
  return String(text ?? '').replace(TYPED_NIN, '[ID number, King only]');
}

function hasTypedIdNumber(text = '') {
  return hideTypedIdNumbers(text) !== String(text ?? '');
}

module.exports = {
  KING_ONLY,
  hideTypedIdNumbers,
  hasTypedIdNumber,
  KING_ONLY_ID_ERROR,
  isIdentityDocumentPath,
  isKingRequest,
  scrubIdentity,
  scrubIdentityForNonKing,
  refuseNonKing
};
