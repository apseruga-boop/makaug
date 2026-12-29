#!/usr/bin/env node
'use strict';

/**
 * Restore full public descriptions that the review form replaced with the
 * one-line offer summary (for example a single line giving size, area and price).
 *
 * The review editor treated a finished public description that mentions acres,
 * decimals or UGX as pasted advert copy and showed the one-line summary from
 * utils/pastedListingCopy instead. Saving or approving the listing then stored
 * that line.
 *
 * A row is a candidate when its stored description is that one-line summary and
 * staff have not written the description themselves.
 *
 * The replacement is rebuilt the way the WhatsApp intake writes it:
 * services/whatsappEmployeeIntakeService.buildEmployeePublicDescription, using
 * the saved AI caption rewrite (extra_fields.source_caption_rewritten) or, when
 * there is none, services/listingCaptionRewrite.professionalCaption on the
 * source caption. Only properties.description is updated.
 *
 * Dry run by default. --apply writes. --limit=N caps the batch.
 *
 *   node scripts/backfill-one-line-descriptions.js
 *   node scripts/backfill-one-line-descriptions.js --apply --limit=20
 */

require('dotenv').config();

const { isOneLineOfferSummary, staffWroteDescription } = require('../utils/pastedListingCopy');
const { buildEmployeePublicDescription } = require('../services/whatsappEmployeeIntakeService');
const { professionalCaption } = require('../services/listingCaptionRewrite');

const CANDIDATE_SQL = `
  SELECT id::text AS id, inquiry_reference, status, source, listing_type, property_type,
         title, description, area, district, price, price_period, bedrooms, lister_name,
         price_original, price_original_currency, extra_fields
    FROM properties
   WHERE status IN ('approved', 'pending', 'hidden', 'rejected')
     AND length(COALESCE(description, '')) < 200
     AND description ~* '^\\s*(\\d+(\\.\\d+)?\\s+(acres?|decimals?|plots?)|a property)\\s+for\\s+(sale|rent|lease)\\M'
   ORDER BY created_at ASC`;

function extraOf(row) {
  const extra = row.extra_fields;
  if (!extra) return {};
  if (typeof extra === 'string') {
    try { return JSON.parse(extra) || {}; } catch (_) { return {}; }
  }
  return extra;
}

function stripContacts(text = '') {
  return String(text || '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\bwww\.\S+/gi, ' ')
    .replace(/(?:\+?\d[\d\s-]{7,}\d)/g, ' ')
    .replace(/@[A-Za-z0-9_.]+/g, ' ')
    .replace(/#[\p{L}\p{N}_]+/gu, ' ')
    .replace(/\bcontact\b[^.]{0,40}:/gi, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

async function rebuiltDescription(row, { rewrite = professionalCaption } = {}) {
  const extra = extraOf(row);
  const caption = stripContacts(extra.source_caption || '');
  let rewritten = typeof extra.source_caption_rewritten === 'string' ? stripContacts(extra.source_caption_rewritten) : '';
  let method = rewritten ? (extra.source_caption_rewrite_method || 'saved_rewrite') : '';
  if (!rewritten && caption) {
    const result = await rewrite(caption, {
      listingType: row.listing_type,
      propertyType: row.property_type,
      area: row.area,
      district: row.district
    });
    rewritten = stripContacts(result?.text || '');
    method = result?.method || 'cleanup';
  }
  const videoCount = Number(extra.video_count) || (Array.isArray(extra.video_urls) ? extra.video_urls.length : 0) || (extra.video_url ? 1 : 0);
  const keyFrameCount = Number(extra.video_key_frame_count) || (Array.isArray(extra.video_still_urls) ? extra.video_still_urls.length : 0);
  const description = buildEmployeePublicDescription({
    caption,
    facts: {
      listingType: row.listing_type,
      price: row.price,
      priceMetadata: {
        price_original_currency: extra.price_original_currency || row.price_original_currency || 'UGX',
        price_original: extra.price_original || row.price_original || row.price,
        price_currency: extra.price_currency || 'UGX'
      },
      locationPatch: { area: row.area, district: row.district },
      bedroomDraft: { bedrooms: row.bedrooms }
    },
    listerName: row.source === 'whatsapp_employee_intake' ? row.lister_name : '',
    rewrittenCaption: rewritten || null,
    videoCount,
    keyFrameCount,
    propertyType: row.property_type || ''
  });
  return { description: stripContacts(description), method };
}

async function findCandidates(db) {
  const result = await db.query(CANDIDATE_SQL);
  return result.rows.filter((row) => isOneLineOfferSummary(row.description) && !staffWroteDescription({ extra_fields: extraOf(row) }));
}

async function run(db, { apply = false, limit = 0, rewrite } = {}) {
  const candidates = await findCandidates(db);
  const batch = limit > 0 ? candidates.slice(0, limit) : candidates;
  const report = [];
  let updated = 0;
  for (const row of batch) {
    const next = await rebuiltDescription(row, rewrite ? { rewrite } : {});
    const usable = next.description && !isOneLineOfferSummary(next.description) && next.description.length > String(row.description || '').length + 40;
    const item = {
      ref: row.inquiry_reference,
      status: row.status,
      source: row.source,
      before: row.description,
      after: next.description,
      method: next.method,
      usable: Boolean(usable)
    };
    if (apply && usable) {
      const result = await db.query(
        `UPDATE properties
            SET description = $2, updated_at = NOW()
          WHERE id = $1
            AND description = $3`,
        [row.id, next.description, row.description]
      );
      item.updated = result.rowCount === 1;
      if (item.updated) updated += 1;
    }
    report.push(item);
  }
  return { apply, candidates: candidates.length, processed: batch.length, updated, remaining: candidates.length - updated, report };
}

module.exports = { run, findCandidates, rebuiltDescription, stripContacts, CANDIDATE_SQL };

if (require.main === module) {
  const db = require('../config/database');
  const limitArg = process.argv.find((arg) => arg.startsWith('--limit='));
  run(db, {
    apply: process.argv.includes('--apply'),
    limit: limitArg ? Number(limitArg.split('=')[1]) || 0 : 0
  })
    .then((result) => {
      console.log(JSON.stringify(result, null, 2));
      return db.pool ? db.pool.end() : undefined;
    })
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
