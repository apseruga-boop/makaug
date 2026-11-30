'use strict';

// Found-online listings never republish the source's media (TikTok CDN covers,
// YouTube i.ytimg thumbnails, byteimg links, evidence cards, raw pbs.twimg.com
// links, or a source_* slot that is not our own hosted copy). Pictures
// published, in the same order the editor uses (primary, then sort order,
// then oldest):
//   - photos staff uploaded from the review screen after ticking the
//     owner/agent consent box (#377), slot_key 'staff_upload';
//   - photos copied from the X post onto our media host
//     (slot_key x_post_photo, path /x-post-photos/). A twimg URL in that slot
//     is not published;
//   - stills from the listing's own video stored on our media host
//     (video_key_frame_ / video_still_ / video_recovery_still_ / harvest_cover*);
//   - the saved source preview copy on our media host
//     (slot_key source_primary_image, path /source-previews/).
// The upload also writes extra_fields.staff_image_upload / image_rights_confirmed
// for staff photos. A primary video still stays first even when a staff photo
// is also present.

const { mediaHost, realPhotoRejection } = require('./realListingPhoto');

const STAFF_UPLOAD_SLOT = 'staff_upload';
const SOURCE_MEDIA_URL_PATTERN = 'tiktokcdn|byteimg|tiktok\\.com';
const SOURCE_MEDIA_URL_RE = new RegExp(SOURCE_MEDIA_URL_PATTERN, 'i');
const X_POST_PHOTO_SLOT = 'x_post_photo';
const X_POST_PHOTO_PATH_SQL = '/x-post-photos/';

function asExtra(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try { return asExtra(JSON.parse(value)); } catch (_) { return {}; }
  }
  return {};
}

function truthy(value) {
  return value === true || ['true', '1', 'yes'].includes(String(value || '').trim().toLowerCase());
}

// The consent record the #377 upload writes on the listing.
function staffImageConsentGiven(extraFields) {
  const extra = asExtra(extraFields);
  return !!(extra.staff_image_upload && typeof extra.staff_image_upload === 'object') || truthy(extra.image_rights_confirmed);
}

function isConsentedStaffImage(image, extraFields) {
  if (!image || typeof image !== 'object') return false;
  if (String(image.slot_key || '').trim() !== STAFF_UPLOAD_SLOT) return false;
  const url = String(image.url || '').trim();
  if (!url || SOURCE_MEDIA_URL_RE.test(url)) return false;
  if (realPhotoRejection(image) !== null) return false;
  return staffImageConsentGiven(extraFields);
}

// C1 (10 Oct 2026, Arthur): stills taken from the listing's own source video
// and stored on our media host count as its photos and are published too. The
// agent's branding stays on them (never cropped or blurred). YouTube i.ytimg
// thumbnails (source_video_*_still) are not ours and stay hidden until Arthur
// decides otherwise.
const VIDEO_STILL_SLOT_RE = /^(?:video_key_frame_|video_still_|video_recovery_still_|harvest_cover)/i;
const VIDEO_STILL_SLOT_SQL = '^(video_key_frame_|video_still_|video_recovery_still_|harvest_cover)';
const SOURCE_PREVIEW_SLOT = 'source_primary_image';
const SOURCE_PREVIEW_PATH_SQL = '/source-previews/';

function isOwnVideoStillImage(image) {
  if (!image || typeof image !== 'object') return false;
  if (!VIDEO_STILL_SLOT_RE.test(String(image.slot_key || '').trim())) return false;
  const url = String(image.url || '').trim();
  if (!url || SOURCE_MEDIA_URL_RE.test(url)) return false;
  return realPhotoRejection(image) === null;
}

function isHostedXPostPhoto(image) {
  if (!image || typeof image !== 'object') return false;
  if (String(image.slot_key || '').trim() !== X_POST_PHOTO_SLOT) return false;
  const url = String(image.url || '').trim();
  if (!url || SOURCE_MEDIA_URL_RE.test(url) || !/\/x-post-photos\//i.test(url)) return false;
  return realPhotoRejection(image) === null;
}

// Our saved copy of the source listing image (media.makaug.com/source-previews/),
// not the live TikTok/YouTube URL and not a grey evidence card.
function isHostedSourcePreviewImage(image) {
  if (!image || typeof image !== 'object') return false;
  if (String(image.slot_key || '').trim() !== SOURCE_PREVIEW_SLOT) return false;
  const url = String(image.url || '').trim();
  if (!url || SOURCE_MEDIA_URL_RE.test(url) || !/\/source-previews\//i.test(url)) return false;
  return realPhotoRejection(image) === null;
}

function imageSortOrder(image, index) {
  const value = Number(image?.sort_order);
  return Number.isFinite(value) ? value : index;
}

function imageCreatedAt(image) {
  const parsed = Date.parse(image?.created_at || '');
  return Number.isFinite(parsed) ? parsed : 0;
}

// Editor order: primary first, then sort_order, then oldest. is_primary is set
// on exactly the first published image so the public gallery matches the cover.
function foundOnlinePublicImages(images = [], extraFields = {}) {
  const all = Array.isArray(images) ? images : [];
  const publishable = all
    .map((image, index) => ({ image, index }))
    .filter(({ image }) => isConsentedStaffImage(image, extraFields) || isHostedXPostPhoto(image) || isOwnVideoStillImage(image) || isHostedSourcePreviewImage(image));
  publishable.sort((left, right) => {
    const primary = Number(right.image?.is_primary === true) - Number(left.image?.is_primary === true);
    if (primary) return primary;
    const sortDelta = imageSortOrder(left.image, left.index) - imageSortOrder(right.image, right.index);
    if (sortDelta) return sortDelta;
    const createdDelta = imageCreatedAt(left.image) - imageCreatedAt(right.image);
    if (createdDelta) return createdDelta;
    return left.index - right.index;
  });
  return publishable.map(({ image }, index) => ({ ...image, is_primary: index === 0 }));
}

// SQL twin for list queries: a LATERAL subquery that yields the first consented
// staff photo of the row `${alias}` as column url. The consent check reads the
// listing's own extra_fields through the image's property_id, so it works for
// any outer alias (properties p, or a CTE that only carries id).
function consentedStaffPrimaryImageLateralSql(alias = 'p') {
  const hostedUrlSql = `^https?://${mediaHost().replace(/[^a-z0-9.-]/gi, '').replace(/\./g, '\\.')}/.+`;
  return `LEFT JOIN LATERAL (
          SELECT si.url
          FROM property_images si
          JOIN properties sp ON sp.id = si.property_id
          WHERE si.property_id = ${alias}.id
            AND si.url !~* '${SOURCE_MEDIA_URL_PATTERN}'
            AND (
              (
                si.slot_key = '${STAFF_UPLOAD_SLOT}'
                AND (
                  jsonb_typeof(sp.extra_fields->'staff_image_upload') = 'object'
                  OR LOWER(COALESCE(sp.extra_fields->>'image_rights_confirmed', '')) IN ('true', '1', 'yes')
                )
              )
              OR (
                si.slot_key = '${X_POST_PHOTO_SLOT}'
                AND si.url ~* '${X_POST_PHOTO_PATH_SQL}'
                AND si.url ~* '${hostedUrlSql}'
              )
              OR (
                COALESCE(si.slot_key, '') ~* '${VIDEO_STILL_SLOT_SQL}'
                AND si.url ~* '${hostedUrlSql}'
              )
              OR (
                si.slot_key = '${SOURCE_PREVIEW_SLOT}'
                AND si.url ~* '${SOURCE_PREVIEW_PATH_SQL}'
                AND si.url ~* '${hostedUrlSql}'
              )
            )
          ORDER BY si.is_primary DESC, si.sort_order ASC, si.created_at ASC
          LIMIT 1
        ) staff_img ON true`;
}

// Public primary image for a list/card row that selected both
// primary_image_url and staff_primary_image_url.
function foundOnlinePrimaryImageUrl(row = {}) {
  const url = String(row?.staff_primary_image_url || '').trim();
  if (!url || SOURCE_MEDIA_URL_RE.test(url)) return null;
  return realPhotoRejection(url) === null ? url : null;
}

module.exports = {
  STAFF_UPLOAD_SLOT,
  VIDEO_STILL_SLOT_RE,
  isOwnVideoStillImage,
  isHostedXPostPhoto,
  isHostedSourcePreviewImage,
  staffImageConsentGiven,
  isConsentedStaffImage,
  foundOnlinePublicImages,
  consentedStaffPrimaryImageLateralSql,
  foundOnlinePrimaryImageUrl
};
