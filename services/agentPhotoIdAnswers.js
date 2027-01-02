'use strict';

/**
 * What agents say when they are asked for their ID and a photo.
 *
 * 2 Jan 2027: everybody in the week was asked, and from now on every new agent
 * is (agentPhotoIdAskService). "Can I use my driving permit?", "Is it safe?",
 * "I will send them tomorrow": replayed, a question waited for a person, and a
 * promise got "I can help with that. Tell me what you need in one sentence".
 * These are ours to answer. What is said here matches what the chat and King
 * do: a passport or a driving permit is taken, an ID on file gives the Verified
 * tick, and only King sees it.
 */

const { hasTypedIdNumber } = require('../utils/identityPrivacy');

const PRIVATE = "Only makaug's admin team can see it, it never goes on the website, and we protect it under Uganda's Data Protection and Privacy Act.";

const ID_WORD = /\b(?:ids?|i\.d\.?|national\s+(?:id|identity)|identity(?:\s+card)?|nin|passport|driving\s+(?:permit|licen[cs]e)|driver'?s\s+(?:permit|licen[cs]e))\b/i;
const OWN_PHOTO_WORD = /\b(?:my|our|profile|own)\s+(?:own\s+|profile\s+|company\s+|business\s+)*(?:photo|picture|pic|image|logo)s?\b|\bselfie\b|\bpassport[\s-]+(?:size[d]?\s+)?(?:photo|picture)s?\b/i;
// A property, a price, a buyer, another kind of ID: not about what we asked them for.
const SOMETHING_ELSE = /\b(?:property|listing|advert|reference|ref|transaction|payment|agent)\s+(?:id|number)\b|\b(?:bed(?:room)?s?|acres?|decimals?|plots?|land|house|apartment|flat|rental|shop|warehouse|title|client|customer|buyer|tenant|price|million|billion|ugx|ush|usd|for\s+(?:sale|rent))\b|\b\d+(?:[.,]\d+)?\s*(?:m|k|bn|ft|by)\b/i;

const KINDS = [
  ['safe', /\b(?:safe|safety|secure|security|private|privacy|confidential|public(?:ly)?|publish(?:ed)?|leak\w*|misus\w*|fraud\w*|scam\w*|con\s*m[ae]n|conned|steal)\b|\bwho\b.{0,20}\bsees?\b|\b(?:will|would)\b.{0,30}\b(?:appear|show|be\s+(?:shown|seen|displayed))\b/i],
  ['none', /\b(?:don'?t|do\s+not|dont|didn'?t|did\s+not|haven'?t|have\s+not)\s+(?:yet\s+)?(?:have|got|get|own|process\w*)\b|\bhave\s+no\b|\b(?:lost|misplaced|expired|stolen|not\s+yet\s+out|still\s+process\w*|under\s+process\w*)\b/i],
  ['other_id', /\b(?:passport(?![\s-]+(?:size|photo|picture))|(?:driving|driver'?s)\s+(?:permit|licen[cs]e)|permit|licen[cs]e)\b/i],
  ['must', /\b(?:must|mandatory|compulsory|necessary|required|requirement|obligat\w*|by\s+force)\b|\bdo\s+i\s+have\s+to\b/i],
  ['why', /\bwhy\b|\bwhat\b.{0,24}\bfor\b|\b(?:reason|purpose)\b|\blwaki\b/i],
  ['sent', /\b(?:already|just)\s+(?:sent|shared|submitted|uploaded|gave|given)\b|\b(?:i|we|have|i'?ve)\s+(?:already\s+)?(?:sent|shared|submitted|uploaded|gave)\b|\bis\s+(?:already\s+)?(?:there|on)(?:\s+already)?\b|\byou\s+(?:already\s+)?have\s+(?:it|my|them)\b/i],
  ['which_photo', /\b(?:which|what(?:\s+(?:kind|type|sort)(?:\s+of)?)?)\s+(?:photo|picture|pic|image)s?\b/i],
  ['how', /\bhow\b|\bwhere\b.{0,20}\bsend\b|\bwhich\s+number\b|\bsend\b.{0,14}\bhere\b|\b(?:both\s+sides?|front\s+and\s+back|back\s+side|one\s+side)\b/i],
  ['later', /\b(?:will|shall|i'?ll|let\s+me|gonna|going\s+to|want\s+to)\b.{0,30}\b(?:send|share|do|get|look|find|bring|upload|take|try|work)\b|\b(?:later|tomorrow|tonight|soon|shortly|in\s+the\s+(?:morning|evening|afternoon)|on\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|next\s+week|when\s+i\s+(?:get|reach|am|go)|not\s+(?:at\s+)?home|at\s+work|busy|travel+ing|upcountry|enkya|oluvannyuma)\b|\bnja\s+ku/i]
];

/**
 * What they are asking or saying about it: 'typed_number', 'safe', 'none',
 * 'other_id', 'must', 'why', 'sent', 'which_photo', 'how', 'later', or ''. `justAsked`: our asking
 * is the last thing we sent, so "Is it safe?" needs no "ID" in it.
 */
function kindOf(text = '', { justAsked = false } = {}) {
  const said = String(text || '').replace(/\s+/g, ' ').trim();
  if (!said || said.length > 220 || /https?:\/\/|makaug\.com\//i.test(said)) return '';
  if (hasTypedIdNumber(said) && !SOMETHING_ELSE.test(said.replace(/\b(?:number|no\.?)\b/gi, ' '))) return 'typed_number';
  const aboutId = ID_WORD.test(said);
  const aboutPhoto = OWN_PHOTO_WORD.test(said);
  if (!aboutId && !aboutPhoto && !justAsked) return '';
  if (SOMETHING_ELSE.test(said)) return '';
  const found = KINDS.find(([, pattern]) => pattern.test(said));
  if (!found) return '';
  const [kind] = found;
  // About a photo or a logo only: nothing to keep private, and no permit will do.
  if (aboutPhoto && !aboutId && ['safe', 'none', 'other_id', 'must', 'why'].includes(kind)) return '';
  return kind;
}

/** The reply. `has` { id, photo }: what is on file already. */
function replyFor(kind = '', { first = '', has = {}, said = '', thanked = false } = {}) {
  const name = first ? `, ${first}` : '';
  const aboutPhoto = OWN_PHOTO_WORD.test(said) && !ID_WORD.test(said);
  const photoToo = has.photo ? '' : ' Your photo or logo: just send it the same way.';
  switch (kind) {
    case 'safe':
      return `🔒 Your ID is kept private${name}. ${PRIVATE} You can ask us to delete it at any time.`;
    case 'why':
      return `It helps visitors trust you${name}: once we have your ID, your page shows the *Verified* tick.\n🔒 It is kept private. ${PRIVATE}`;
    case 'must':
      return `We are asking every agent for it${name}, so that visitors can trust the person behind each property. Once we have it, your page shows the *Verified* tick.\n🔒 It is kept private. ${PRIVATE}`;
    case 'other_id':
      return `👍 Yes${name}: a passport or a driving permit works too. Send a clear photo of it here, with no other words.`;
    case 'none':
      return `No problem${name}: a passport or a driving permit works too. If you have neither now, send your ID when you get it.${has.photo ? '' : ' You can already send your photo or logo.'}`;
    case 'sent': {
      if (aboutPhoto) {
        return has.photo
          ? `👍 Yes${name}, your photo is on your page already.${has.id ? '' : ' Only your ID is missing: a clear photo of the front, then the back, with no other words.'}`
          : `I can't see a photo of you on your page yet${name}, sorry. Please send a clear photo of yourself, or your logo, here with no other words, and I will ask you to reply *YES*.`;
      }
      if (has.id && has.photo) return `👍 Yes${name}, I have your ID and your photo. Nothing is missing, thank you.`;
      if (has.id) return `👍 Yes${name}, I have your ID, thank you. Only your photo or logo is missing: just send it here, with no other words.`;
      return `I can't find your ID here yet${name}, sorry. Please send a clear photo of the front, then the back, with no other words, and I will ask you to reply *YES*.`;
    }
    case 'typed_number':
      return has.id
        ? `👍 Thank you${name}. I have your ID already, so there is no need to type its number here.`
        : `Thank you${name}. Please send a clear photo of the ID itself, front and back, and not its number. 🔒 Only makaug's admin team can see it.`;
    case 'which_photo':
      return `A clear, recent photo of yourself${name}, or your logo. It goes on your makaug page, so buyers see who they are calling. Just send it here, with no other words.`;
    case 'how':
      if (aboutPhoto) return `Just send it here${name}, with no other words: a clear photo of yourself, or your logo. I will ask you to reply *YES*, and it goes on your page.`;
      return `Take a clear photo of the front of your ID${name}, then one of the back, and send both here with no other words. I will ask you to reply *YES*, and that's it.${photoToo}`;
    case 'later':
      // Both are here: nothing more to ask for.
      if (has.id && has.photo) return thanked ? `You're welcome${name} 🙏` : `👍 Thank you${name}.`;
      return `${thanked ? `You're welcome${name} 🙏` : `👍 Thank you${name}.`} Send ${has.id || has.photo ? 'it' : 'them'} here whenever you're ready.`;
    default:
      return '';
  }
}

// The replies above, and the ones about what has gone (agentAnswersOurAsk): after
// one of them the talk is still about what we asked.
const OUR_ANSWER = /a passport or a driving permit works too|Your ID is kept private|once we have (?:your ID|it), your page shows|I can't find your ID here yet|I have your ID|a photo of you on your page yet|your photo is on your page already|a clear photo of (?:the front of your ID|the ID itself)|It goes on your makaug page, so buyers|and it goes on your page\.|here whenever you're ready|nothing has gone yet, good to know|^(?:👍 Thank you|You're welcome)(?:, [^.🙏\n]{1,40})?(?:\.| 🙏)$/i;

function isOurAnswer(text = '') {
  return OUR_ANSWER.test(String(text || '').replace(/^🔁[^\n]*\n+/, '').trim());
}

module.exports = { kindOf, replyFor, isOurAnswer, ID_WORD, OWN_PHOTO_WORD };
