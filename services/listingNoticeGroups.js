'use strict';

/**
 * Several "your property is live" and "we couldn't put this one up yet" for one
 * agent, close together, go as one message each.
 *
 * 1 Jan 2027, 14:17 to 14:31 in Kampala: twenty-eight listings of one new
 * agent's were approved or turned down one after the other in King, and he was
 * sent twenty-eight messages. Arthur: group them. The first goes at once. The
 * rest wait, up to five minutes from the last one sent, and go together: one
 * message for what is live (whatsappWebBridgeService.combineWaitingLiveNotices)
 * and one, written here, for what needs fixing.
 *
 * A listing turned down for its area keeps a message of its own: it asks for
 * the area, and the answer is read against it.
 */

const db = require('../config/database');
const logger = require('../config/logger');
const { placeToWrite, sizeWords } = require('../utils/turnedDownPhotos');

const NOTICE_GROUP_MS = 5 * 60 * 1000;
const LIVE_KIND = 'listing_status_approved';
const TURNED_DOWN_KIND = 'listing_status_rejected';
const LISTED_MOST = 15;

function groupingIsOn(env = process.env) {
  return !/^(?:0|off|false|no)$/i.test(String(env.LISTING_NOTICE_GROUPING ?? 'on').trim());
}

function last9(phone = '') {
  return String(phone || '').replace(/\D/g, '').slice(-9);
}

/**
 * When this notice goes: null for now, or the time the ones after the first
 * go together. Any notice of ours about their listings counts, live or not.
 */
async function noticeGroupTime(phone = '', now = Date.now()) {
  const tail = last9(phone);
  if (!groupingIsOn() || tail.length !== 9) return null;
  const rows = (await db.query(
    `SELECT status, created_at, metadata->>'notice_group_at' AS group_at
       FROM outbound_message_queue
      WHERE channel = 'whatsapp'
        AND created_at > $2::timestamptz
        AND COALESCE(metadata->>'message_kind', '') IN ('${LIVE_KIND}', '${TURNED_DOWN_KIND}')
        AND RIGHT(regexp_replace(COALESCE(user_phone, ''), '\\D', '', 'g'), 9) = $1
      ORDER BY created_at DESC
      LIMIT 60`,
    [tail, new Date(now - 2 * NOTICE_GROUP_MS).toISOString()]
  ).catch((error) => {
    logger.warn('Listing notices sent lately could not be read', { error: error.message || String(error) });
    return { rows: [] };
  })).rows || [];
  // When each went or goes: a grouped one at its group's time.
  const times = rows.map((row) => Date.parse(row.group_at || '') || Date.parse(row.created_at || '') || 0).filter((at) => at > 0);
  if (!times.length) return null;
  const last = Math.max(...times);
  if (last > now) return new Date(last);
  return now - last < NOTICE_GROUP_MS ? new Date(last + NOTICE_GROUP_MS) : null;
}

/** One turned-down listing, as the grouped message says it. */
function turnedDownPart({ listing = {}, title = '', price = '', reference = '', why = '', text = '' } = {}) {
  const moderation = require('./listingModerationService');
  return {
    id: String(listing.id || ''),
    title: String(title || listing.title || 'Your property').replace(/\*/g, '').replace(/\s+/g, ' ').trim(),
    price: String(price || '').trim(),
    reference: String(reference || '').trim(),
    why: String(why || '').replace(/\s+/g, ' ').trim(),
    area: String(listing.area || '').trim(),
    size: sizeWords({ value: listing.land_size_value, unit: listing.land_size_unit, caption: listing.extra_fields?.source_caption || '' }),
    pictures: moderation.turnedDownForItsPictures(why),
    for_good: moderation.turnedDownForGood(why),
    // Its own message, for when it is the only one left.
    text: String(text || '').slice(0, 1500)
  };
}

function listed(parts = [], from = 0, { why = false } = {}) {
  return parts.flatMap((part, index) => [
    `${from + index + 1}. ${part.title}${part.price ? ` · ${part.price}` : ''}`,
    ...(why && part.why ? [`   Why: ${part.why}`] : [])
  ]);
}

/** One message for several listings we could not put up. '' for fewer than two. */
function combinedTurnedDownNotice(given = []) {
  const seen = new Set();
  const parts = (Array.isArray(given) ? given : []).filter((part) => {
    if (!part || !part.title || seen.has(part.id || part.title)) return false;
    seen.add(part.id || part.title);
    return true;
  });
  if (parts.length < 2) return '';
  const pictures = parts.filter((part) => part.pictures && !part.for_good);
  const fixable = parts.filter((part) => !part.pictures && !part.for_good);
  const closed = parts.filter((part) => part.for_good);
  const lines = [];
  const send = () => {
    // A place only one of them is in, when there is one ("Kitende", not "Kira" beside "Kira-Mulawa").
    const town = (part) => String(part.area || '').toLowerCase().split(/[^a-z]+/)[0];
    const alone = pictures.find((part) => town(part) && pictures.filter((other) => town(other) === town(part)).length === 1);
    const example = placeToWrite(alone || pictures[0], pictures);
    return `📸 Send new photos or a short video of each one here, with its place written on the first one${example ? `, for example *${example}*` : ''}. I will add them to it and send it back to our team for review.`;
  };
  const shown = pictures.slice(0, LISTED_MOST);
  const rest = pictures.length - shown.length;
  if (pictures.length === parts.length) {
    lines.push(`We couldn't put ${parts.length} of your properties up yet. They need better pictures:`, '', ...listed(shown));
    if (rest > 0) lines.push(`…and ${rest} more. Reply *STATUS* to see them all.`);
    lines.push('', send());
  } else {
    lines.push(`We couldn't put ${parts.length} of your properties up yet.`);
    if (pictures.length) {
      lines.push('', `${pictures.length === 1 ? 'This one needs' : 'These need'} better pictures:`, ...listed(shown));
      if (rest > 0) lines.push(`…and ${rest} more. Reply *STATUS* to see them all.`);
      lines.push('', send());
    }
    if (fixable.length) {
      lines.push('', ...listed(fixable, pictures.length, { why: true }), '', `Send ${fixable.length === 1 ? 'it' : 'each one'} here again with that fixed, with its photos, and it goes back to our team for review.`);
    }
    if (closed.length) lines.push('', ...listed(closed, pictures.length + fixable.length, { why: true }));
  }
  lines.push('If you think we have got one wrong, reply here and a person will look at it.');
  return lines.join('\n');
}

let lastTurnedDownSweepAt = 0;

function partsOf(stored = null) {
  let parts = stored;
  if (typeof parts === 'string') {
    try { parts = JSON.parse(parts); } catch (_error) { parts = null; }
  }
  return (Array.isArray(parts) ? parts : []).filter((part) => part && part.title);
}

/**
 * The turned-down notices waiting for each agent, made one message, as the
 * live ones are. One whose listing is no longer turned down (approved after
 * all, or sent back by the agent) is dropped. Once a minute at most.
 */
async function combineWaitingTurnedDownNotices({ force = false, maxClaims = 5, hasWrittenSql = () => 'TRUE' } = {}) {
  if (!force && Date.now() - lastTurnedDownSweepAt < 60000) return 0;
  lastTurnedDownSweepAt = Date.now();
  try {
    const rows = (await db.query(
      `SELECT id::text AS id, payload->>'text' AS text, metadata->'turned_down_parts' AS parts,
              RIGHT(regexp_replace(COALESCE(user_phone, ''), '\\D', '', 'g'), 9) AS tail
         FROM outbound_message_queue
        WHERE channel = 'whatsapp'
          AND status IN ('pending', 'retry')
          -- Not one a bridge is sending this minute, nor one that may not be handed out again.
          AND NOT (status = 'retry' AND next_attempt_at > NOW())
          AND COALESCE(NULLIF(metadata->>'claim_count', '')::int, 0) < $1::int
          AND COALESCE(metadata->>'message_kind', '') = '${TURNED_DOWN_KIND}'
          AND COALESCE(jsonb_typeof(metadata->'turned_down_parts'), '') = 'array'
          AND ${hasWrittenSql('outbound_message_queue')}
        ORDER BY created_at ASC
        LIMIT 400`,
      [maxClaims]
    )).rows || [];
    if (!rows.length) return 0;
    const ids = [...new Set(rows.flatMap((row) => partsOf(row.parts).map((part) => part.id)).filter((id) => /^[0-9a-f-]{36}$/i.test(id)))];
    const standing = new Map(ids.length
      ? ((await db.query('SELECT id::text AS id, status FROM properties WHERE id = ANY($1::uuid[])', [ids])).rows || []).map((row) => [row.id, String(row.status)])
      : []);
    const stillDown = (part) => !standing.has(part.id) || ['rejected', 'declined'].includes(standing.get(part.id));
    const close = (list, reason, extra = {}) => db.query(
      `UPDATE outbound_message_queue
          SET status = 'failed', last_error = $2::text,
              metadata = COALESCE(metadata, '{}'::jsonb) || $3::jsonb, updated_at = NOW()
        WHERE id = ANY($1::uuid[]) AND status IN ('pending', 'retry')`,
      [list, reason, JSON.stringify({ retry_suppressed: true, ...extra })]
    );
    const byPerson = new Map();
    for (const row of rows) byPerson.set(row.tail, [...(byPerson.get(row.tail) || []), { ...row, parts: partsOf(row.parts) }]);
    let combined = 0;
    for (const waiting of byPerson.values()) {
      const gone = waiting.filter((row) => !row.parts.some(stillDown));
      if (gone.length) {
        await close(gone.map((row) => row.id), 'Not sent: the property is no longer turned down.', { failure_class: 'listing_no_longer_turned_down' });
        combined += gone.length;
      }
      const left = waiting.filter((row) => !gone.includes(row));
      const parts = left.flatMap((row) => row.parts.filter(stillDown));
      const changed = left.length >= 2 || left.some((row) => row.parts.length > 1 && row.parts.some((part) => !stillDown(part)));
      if (!changed) continue;
      const text = combinedTurnedDownNotice(parts) || (parts.length === 1 ? String(parts[0].text || '') : '');
      if (!text) continue;
      const [keep, ...rest] = left;
      await db.query(
        `UPDATE outbound_message_queue
            SET payload = jsonb_set(COALESCE(payload, '{}'::jsonb), '{text}', to_jsonb($2::text)),
                metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('combined_turned_down_notices', $3::int, 'turned_down_parts', $4::jsonb),
                updated_at = NOW()
          WHERE id = $1::uuid AND status IN ('pending', 'retry')`,
        [keep.id, text, parts.length, JSON.stringify(parts)]
      );
      if (rest.length) {
        await close(rest.map((row) => row.id), 'Not sent on its own: it went in one message with the agent\'s other properties.', { failure_class: 'combined_into_one', combined_into: keep.id });
        combined += rest.length;
      }
    }
    return combined;
  } catch (error) {
    logger.warn('Waiting turned-down notices could not be joined', { error: error.message || String(error) });
    return 0;
  }
}

module.exports = {
  LIVE_KIND,
  NOTICE_GROUP_MS,
  TURNED_DOWN_KIND,
  combineWaitingTurnedDownNotices,
  combinedTurnedDownNotice,
  groupingIsOn,
  noticeGroupTime,
  turnedDownPart
};
