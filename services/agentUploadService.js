'use strict';

/**
 * Photos of themselves, logos and IDs that agents send us on WhatsApp.
 *
 * Arthur, 19 Dec 2026, before a week of asking agents for their photo and ID:
 * "agents might send you random pictures, but you need to be able to identify
 * if that's a picture of a house or that's an ID picture or that's a picture
 * of a person ... just confirming ... if it's properties, then it's business
 * as usual." And: "the IDs are only viewed by people on the King dashboard,
 * myself and Sharon ... The staff people do not have access to people's IDs
 * at all."
 *
 * - A photo of the agent, or their logo: kept privately until they say YES,
 *   then it goes on their makaug page and the team is sent the picture, so a
 *   wrong one can be removed.
 * - An ID: kept at once in King's private ID files (agent_identity_files, the
 *   bytes in the database, never a link), marked as waiting until they say
 *   YES. On YES it is their ID on file, as one King uploads is. On NO it is
 *   deleted: it may be somebody else's. Only King is told: the owner's numbers
 *   and whoever gets the owner's notices. The notice carries no picture and
 *   no ID number.
 */

const db = require('../config/database');
const logger = require('../config/logger');

const UPLOAD_MIN_CONFIDENCE = 0.7;
// Long enough for an agent who answers in the evening; a later yes is about something else.
const UPLOAD_PENDING_MS = 24 * 60 * 60 * 1000;
const WAITING_REASON = 'Waiting for the agent to confirm on WhatsApp';
const SENT_BY = 'The agent, on WhatsApp';
const MAX_PENDING = 6;

const YES_WORD = /^\s*(?:yes+|yess+|y|ya|yah|yeah|yea|yep|yup|ok|okay|okey|k|sure|correct|right|true|exactly|indeed|confirm(?:ed)?|it is|it'?s me|that'?s me|thats me|this is me|me|mine|its mine|it'?s mine|ee+|yee+|yego|ndiyo|kale|weewaawo|wewawo)\b/i;
const NO_WORD = /^\s*(?:no+|n|nope|nah|not|wrong|nedda|nedda\s+ssebo|hapana|oya|si\s+yangu)\b/i;
const NEGATION = /\b(?:no|not|isn'?t|aint|ain'?t|wrong|nedda|hapana)\b|n'?t\b/i;

function shortAnswer(text = '') {
  const said = String(text || '').trim();
  return said && said.length <= 60 && !/\d{3,}/.test(said) ? said : '';
}

/** "Yes", "Yes it's me", "Ok", "👍": the agent agreeing with our "just confirming". */
function isUploadYes(text = '') {
  const said = shortAnswer(text);
  if (!said) return false;
  if (/^[\s👍✅🙏👌💯]+$/u.test(said)) return true;
  return YES_WORD.test(said) && !NEGATION.test(said.replace(YES_WORD, ''));
}

/** "No", "No it's my house", "Not me". */
function isUploadNo(text = '') {
  const said = shortAnswer(text);
  if (!said) return false;
  if (/^[\s👎❌]+$/u.test(said)) return true;
  return NO_WORD.test(said);
}

/** 'id', 'photo', 'logo', or '' for anything to be treated as before. */
function uploadKind(classification = {}) {
  if (!(Number(classification?.confidence) >= UPLOAD_MIN_CONFIDENCE)) return '';
  if (classification.subject === 'id_document') return 'id';
  if (classification.subject === 'person') return 'photo';
  if (classification.subject === 'logo') return 'logo';
  return '';
}

/** What is waiting for the agent's YES, oldest first; what has waited too long is gone. */
function pendingUploads(data = {}, now = Date.now()) {
  const list = Array.isArray(data.agent_uploads_pending) ? data.agent_uploads_pending : [];
  return list.filter((item) => item && ['id', 'photo', 'logo'].includes(item.type)
    && now - (Date.parse(item.at || '') || 0) < UPLOAD_PENDING_MS);
}

function idPhrase(ids = []) {
  const sides = new Set(ids.map((item) => item.kind));
  if (sides.has('id_front') && sides.has('id_back')) return 'both sides of your ID';
  if (ids.length > 1) return `your ID (${ids.length} pictures)`;
  if (sides.has('id_back')) return 'the back of your ID';
  return 'your ID';
}

const ID_PRIVATE_LINE = 'Your ID is private: only makaug\'s admin team can see it, and it never goes on makaug.com.';

/**
 * "Just confirming": what they sent, and YES or NO. Each ends "Reply *YES* to
 * …, or *NO* …", the shape the reply playbook knows as the assistant's own
 * question (ASSISTANT_YES_NO_QUESTION), so their yes is answered here.
 */
function confirmationText({ first = '', pending = [] } = {}) {
  const thanks = `Thank you${first ? `, ${first}` : ''}!`;
  const ids = pending.filter((item) => item.type === 'id');
  const pictures = pending.filter((item) => item.type !== 'id');
  const picture = pictures[pictures.length - 1];
  if (!ids.length && picture) {
    return picture.type === 'logo'
      ? `🏷️ ${thanks} Just confirming: is this your logo, for your makaug page?\n\nReply *YES* to put it on your page, or *NO* if it's something else.`
      : `📸 ${thanks} Just confirming: is this a photo of you, for your makaug page?\n\nReply *YES* to put it on your page, or *NO* if it's something else.`;
  }
  if (ids.length && !picture) {
    return `🪪 ${thanks} Just confirming: is this ${idPhrase(ids)}?\n\nReply *YES* to keep it safely with your profile, or *NO* if it's something else.\n\n${ID_PRIVATE_LINE}`;
  }
  const lines = [
    picture.type === 'logo' ? '• your logo, for your makaug page' : '• a photo of you, for your makaug page',
    `• ${idPhrase(ids)}, kept privately with your profile`
  ];
  return `${thanks} Just confirming what you've sent:\n${lines.join('\n')}\n\nReply *YES* to confirm, or *NO* if that's not right.\n\n${ID_PRIVATE_LINE}`;
}

/**
 * After YES. "your new photo is live" is the phrase the older photo request
 * (maybeAcceptRequestedProfilePhoto) looks for to know a photo came since.
 */
function doneText({ first = '', pictureKind = '', pageUrl = '', idSaved = false, pictureFailed = '' } = {}) {
  const lines = [];
  if (pictureKind) {
    lines.push(`✅ Done${first ? `, ${first}` : ''}: your new ${pictureKind === 'logo' ? 'logo' : 'photo'} is live on your makaug page.${pageUrl ? `\n${pageUrl}` : ''}`);
  }
  if (pictureFailed) lines.push(pictureFailed);
  if (idSaved) {
    lines.push(`🔒 ${pictureKind || pictureFailed ? 'And your' : `Thank you${first ? `, ${first}` : ''}. Your`} ID is saved privately with your profile. Only makaug's admin team can see it.`);
  }
  lines.push('Got properties? Send them here the same way: photos or a video, with what it is, the area and the price.');
  return lines.join('\n\n');
}

function noText(first = '') {
  return `No problem${first ? `, ${first}` : ''}: nothing has been saved.\n\nIf it's a property, send its photos with the description (what it is, the area and the price). If it's a photo of you or your ID, send it again and I'll check it.`;
}

async function audit(action, details) {
  await db.query('INSERT INTO audit_logs (actor_id, action, details) VALUES ($1, $2, $3::jsonb)', ['whatsapp_agent', action, JSON.stringify(details)])
    .catch(() => null);
}

/** A small JPEG of the picture for the vision check (it reads a low-detail copy anyway). */
async function smallJpegDataUrl(bytes) {
  const sharp = require('sharp');
  const out = await sharp(bytes, { failOn: 'none', limitInputPixels: 40_000_000 })
    .rotate()
    .resize(768, 768, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 80 })
    .toBuffer();
  return `data:image/jpeg;base64,${out.toString('base64')}`;
}

/** What the picture is: { subject, confidence, id_side, reason } or subject 'unavailable'. */
async function classifyUpload(bytes, { providerScope = '' } = {}) {
  let imageDataUrl;
  try {
    imageDataUrl = await smallJpegDataUrl(bytes);
  } catch (error) {
    return { subject: 'unavailable', confidence: 0, id_side: '', reason: 'image_unreadable' };
  }
  return require('./aiService').classifyAgentUploadImage({ imageDataUrl, providerScope });
}

/**
 * The ID picture, into the agent's private ID files at once, marked as
 * waiting for them to confirm. The side: what the picture showed, or the
 * back when a front is already waiting.
 */
async function saveIdFileWaiting({ agentId, bytes, mimeType = 'image/jpeg', side = '', pending = [] } = {}) {
  const { prepareIdFileUpload } = require('./agentIdFileService');
  const frontWaiting = pending.some((item) => item.type === 'id' && item.kind === 'id_front');
  const kind = side === 'back' ? 'id_back' : (side === 'front' ? 'id_front' : (frontWaiting ? 'id_back' : 'id_front'));
  const file = await prepareIdFileUpload({
    dataUrl: `data:${mimeType || 'image/jpeg'};base64,${Buffer.from(bytes).toString('base64')}`,
    name: `whatsapp-${kind === 'id_back' ? 'id-back' : 'id-front'}.jpg`,
    kind
  });
  const row = (await db.query(
    `INSERT INTO agent_identity_files
       (agent_id, kind, label, original_name, mime_type, byte_size, sha256, content, metadata_stripped,
        uploaded_by, uploaded_by_label, archived_at, archived_by, archived_reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, $10, NOW(), $11, $12)
     RETURNING id, kind`,
    [agentId, file.kind, file.label, file.original_name, file.mime_type, file.byte_size, file.sha256,
      file.content, file.metadata_stripped, SENT_BY, 'makaug WhatsApp', WAITING_REASON]
  )).rows[0];
  if (!row) throw new Error('ID file not saved');
  await audit('whatsapp_agent_id_file_received', { agent_id: agentId, file_id: row.id, kind: row.kind, waiting: true });
  return { file_id: String(row.id), kind: row.kind };
}

/**
 * YES: the waiting ID files become the agent's current ones (a newer front
 * replaces the old front, which is kept under older versions). Then the
 * Verified tick follows the usual rule (an ID on file), as for an ID King uploads.
 */
async function confirmIdFiles({ agentId, fileIds = [] } = {}) {
  const confirmed = [];
  for (const fileId of fileIds) {
    const row = (await db.query(
      'SELECT id, kind FROM agent_identity_files WHERE id::text = $1 AND agent_id::text = $2 AND archived_reason = $3',
      [String(fileId), String(agentId), WAITING_REASON]
    )).rows[0];
    if (!row) continue;
    if (row.kind === 'id_front' || row.kind === 'id_back') {
      await db.query(
        `UPDATE agent_identity_files
            SET archived_at = NOW(), archived_by = 'makaug WhatsApp', archived_reason = 'Replaced by a newer upload', replaced_by = $3::uuid
          WHERE agent_id::text = $1 AND kind = $2 AND archived_at IS NULL AND id::text <> $3::text`,
        [String(agentId), row.kind, String(row.id)]
      );
    }
    await db.query(
      `UPDATE agent_identity_files SET archived_at = NULL, archived_by = NULL, archived_reason = NULL
        WHERE id::text = $1 AND agent_id::text = $2`,
      [String(row.id), String(agentId)]
    );
    confirmed.push({ file_id: String(row.id), kind: row.kind });
  }
  if (confirmed.length) {
    await audit('whatsapp_agent_id_file_confirmed', { agent_id: agentId, files: confirmed });
    await require('./agentVerifiedTickService').grantVerifiedTickIfComplete(db, agentId, {
      source: 'whatsapp_id',
      actorId: 'whatsapp_agent',
      writeAudit: (action, details) => audit(action, details)
    }).catch(() => null);
  }
  return confirmed;
}

/** NO: it is not their ID, so it is deleted, never kept. */
async function refuseIdFiles({ agentId, fileIds = [] } = {}) {
  if (!fileIds.length) return 0;
  const result = await db.query(
    `DELETE FROM agent_identity_files
      WHERE agent_id::text = $1 AND id::text = ANY($2::text[]) AND archived_reason = $3`,
    [String(agentId), fileIds.map(String), WAITING_REASON]
  );
  await audit('whatsapp_agent_id_file_refused', { agent_id: agentId, file_ids: fileIds.map(String), deleted: result.rowCount || 0 });
  return result.rowCount || 0;
}

/** King's numbers: the owner's, and whoever gets the owner's notices (Sharon). Never the staff list. */
function kingNoticeRecipients() {
  let owners = [];
  try {
    owners = require('./aiCeoControlService').getConfiguredOwnerPhones()
      .map((value) => String(value || '').replace(/\D/g, ''))
      .filter((digits) => digits.length >= 9)
      .map((digits) => `+${digits}`);
  } catch (_) { /* the default below */ }
  const base = owners.length ? owners : [require('./agentFilmReplyService').ARTHUR_WHATSAPP];
  return require('./teamNoticeCopiesService').withNoticeCopies(base);
}

/** A note to King only, held for 7am in quiet hours. No picture, no ID number. */
async function sendKingNotice(body, kind = 'agent_id_received') {
  await require('./teamNoticeCopiesService').loadNoticeCopies(db).catch(() => null);
  const { deliverWhatsapp } = require('./leadHandoffService');
  const sendAt = require('./paymentReceiptService').quietHoursSendAt(new Date());
  const stamp = Date.now();
  const results = [];
  for (const to of kingNoticeRecipients()) {
    const nonce = `${stamp}:${String(to).replace(/\D/g, '').slice(-4)}`;
    results.push(await deliverWhatsapp({ to, body, kind, leadId: null, nonce, ...(sendAt ? { sendAt } : {}) }));
  }
  return results;
}

function kingIdNoticeText({ agent = {}, kinds = [] } = {}) {
  const name = String(agent.full_name || 'An agent').trim();
  const number = String(agent.makaug_agent_number || '').trim();
  const sides = new Set(kinds);
  const what = sides.has('id_front') && sides.has('id_back') ? 'both sides of their ID'
    : (sides.has('id_back') ? 'the back of their ID' : 'their ID');
  return [
    `🪪 *${name}${number ? ` (${number})` : ''} sent ${what} on WhatsApp* and confirmed it is theirs.`,
    'It is private, in King only: Agents › Manage › open them › ID documents. Please check the name matches their profile; if it is not theirs, press Take off there.',
    'Staff cannot see it.'
  ].join('\n');
}

/** The team is sent the new photo itself, so a wrong one is seen and removed. */
async function sendTeamPhotoNotice({ agent = {}, photoUrl = '', pageUrl = '', pictureKind = 'photo', kind = 'agent_profile_photo_updated' } = {}) {
  const leadDesk = require('./leadDeskService');
  const { deliverWhatsapp, deliverWhatsappWithImage } = require('./leadHandoffService');
  const name = String(agent.full_name || 'An agent').trim();
  const body = leadDesk.maskNumbersForTeam([
    `📸 *${name} sent a new ${pictureKind === 'logo' ? 'logo' : 'photo'} for their makaug page on WhatsApp.* It is live now.`,
    pageUrl ? `Page: ${pageUrl}` : '',
    `Not right? In the dashboard: Agents › ${name} › Public photo / logo › Remove.`
  ].filter(Boolean).join('\n'));
  const recipients = await leadDesk.teamRecipientsNow(db).catch(() => []);
  const sendAt = require('./paymentReceiptService').quietHoursSendAt(new Date());
  const stamp = Date.now();
  const results = [];
  for (const to of recipients) {
    const nonce = `${stamp}:${String(to).replace(/\D/g, '').slice(-4)}`;
    results.push(sendAt || !/^https:\/\//i.test(photoUrl)
      ? await deliverWhatsapp({ to, body: /^https:\/\//i.test(photoUrl) ? `${body}\nPhoto: ${photoUrl}` : body, kind, leadId: null, nonce, ...(sendAt ? { sendAt } : {}) })
      : await deliverWhatsappWithImage({ to, body, imageUrl: photoUrl, kind, leadId: null, nonce }));
  }
  return results;
}

/**
 * A picture kept privately until the agent says YES: a private s3:// ref, or,
 * with no cloud storage set up (tests, a laptop), a small copy inline.
 */
async function keepPrivately(bytes, mimeType = 'image/jpeg') {
  const { storeBuffer } = require('./cloudMediaStorageService');
  const ref = await storeBuffer(bytes, { mimeType, keyPrefix: 'whatsapp-agent-uploads/waiting', filename: 'agent-upload', label: 'agent upload', isPrivate: true });
  if (ref) return ref;
  const sharp = require('sharp');
  const copy = await sharp(bytes, { failOn: 'none', limitInputPixels: 40_000_000 })
    .rotate()
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 86 })
    .toBuffer();
  return `data:image/jpeg;base64,${copy.toString('base64')}`;
}

async function readPrivately(ref = '') {
  const raw = String(ref || '');
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(raw)) {
    const bytes = Buffer.from(raw.slice(raw.indexOf(',') + 1), 'base64');
    return bytes.length ? { bytes, mimeType: raw.slice(5, raw.indexOf(';')) } : null;
  }
  const { readSignupIdentityDocument } = require('../routes/adminAgentIdFiles');
  return readSignupIdentityDocument(raw);
}

/** A waiting picture the agent said NO to: gone from storage too (best effort). */
async function dropPrivately(ref = '') {
  if (!/^s3:\/\//i.test(String(ref || ''))) return;
  try {
    await require('./cloudMediaStorageService').deleteStoredS3Object(ref);
  } catch (error) {
    logger.warn('Waiting agent picture not deleted:', error.message || String(error));
  }
}

module.exports = {
  UPLOAD_MIN_CONFIDENCE,
  UPLOAD_PENDING_MS,
  WAITING_REASON,
  MAX_PENDING,
  isUploadYes,
  isUploadNo,
  uploadKind,
  pendingUploads,
  confirmationText,
  doneText,
  noText,
  classifyUpload,
  saveIdFileWaiting,
  confirmIdFiles,
  refuseIdFiles,
  kingNoticeRecipients,
  kingIdNoticeText,
  sendKingNotice,
  sendTeamPhotoNotice,
  keepPrivately,
  readPrivately,
  dropPrivately
};
