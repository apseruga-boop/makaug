'use strict';

/**
 * The name an agent's own listings carry, after their page is renamed.
 *
 * 30 Dec 2026: an agent wrote "am not Martin, am …", his page got his name,
 * and his four listings went on saying "Contact martin to confirm current
 * availability, full specifications and viewing arrangements": the sentence
 * the bot writes at the end of every description
 * (whatsappEmployeeIntakeService.buildEmployeePublicDescription) with the
 * name the page had on the day. The name on the listing row was changed; the
 * words were not. Both change now, wherever the page is renamed from: King,
 * the callers' screen, the agent's own profile, or WhatsApp.
 *
 * Only that one sentence is touched, and only on the agent's own listings.
 */
const db = require('../config/database');

// The last "Contact … to confirm": an agent's own "Contact the owner for more."
// just before it stays.
const CONTACT_SENTENCE = 'Contact (?:(?!Contact )[^\\n]){1,80}? to confirm current availability';

const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim();

/** How many listings changed. Never throws: a rename stands without it. */
async function carryAgentNameToListings({ agentId = '', from = '', to = '' } = {}, client = db) {
  const name = clean(to).slice(0, 120);
  if (!agentId || !name) return 0;
  try {
    const result = await client.query(
      `UPDATE properties
          SET description = regexp_replace(COALESCE(description, ''), $2::text, $3::text),
              lister_name = CASE WHEN $4::text <> '' AND COALESCE(lister_name, '') = $4::text THEN $5::text ELSE lister_name END,
              updated_at = NOW()
        WHERE agent_id = $1::uuid
          AND (($4::text <> '' AND $4::text <> $5::text AND COALESCE(lister_name, '') = $4::text)
            OR (description ~ $2::text AND POSITION('Contact ' || $5::text || ' to confirm current availability' IN description) = 0))`,
      [String(agentId), CONTACT_SENTENCE, `Contact ${name.replace(/\\/g, '\\\\')} to confirm current availability`, clean(from), name]
    );
    return Number(result?.rowCount || 0);
  } catch (error) {
    require('../config/logger').warn('An agent\'s new name did not reach their listings', { message: String(error?.message || error).slice(0, 160) });
    return 0;
  }
}

/**
 * The name messages greet them by is kept apart from the page's
 * (agents.greeting_name). 31 Dec 2026, 09:12 in Kampala: an agent's page had
 * been renamed in King the day before, with our apology for the wrong name,
 * and his reminder still opened with it: "I will subscribe later but stop
 * calling me … please". A greeting that was the old name goes with it, and the
 * new name's own first word is used; one somebody chose for them stays.
 * True when it went. Never throws.
 */
async function carryAgentNameToGreeting({ agentId = '', from = '', to = '' } = {}, client = db) {
  const letters = (value) => clean(value).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const said = (greeting, name) => {
    const words = clean(name).split(' ').map(letters);
    return letters(greeting) === letters(name) || clean(greeting).split(' ').map(letters).filter(Boolean).every((word) => words.includes(word));
  };
  if (!agentId || !letters(to) || letters(from) === letters(to)) return false;
  try {
    const row = (await client.query('SELECT greeting_name FROM agents WHERE id = $1::uuid', [String(agentId)])).rows[0];
    const greeting = clean(row?.greeting_name);
    if (!letters(greeting) || said(greeting, to) || !said(greeting, from)) return false;
    await client.query('UPDATE agents SET greeting_name = NULL, updated_at = NOW() WHERE id = $1::uuid AND greeting_name = $2', [String(agentId), row.greeting_name]);
    require('./agentNameService').setCachedGreetingName(agentId, '');
    return true;
  } catch (error) {
    require('../config/logger').warn('An agent\'s new name did not reach their greeting', { message: String(error?.message || error).slice(0, 160) });
    return false;
  }
}

module.exports = { carryAgentNameToGreeting, carryAgentNameToListings, CONTACT_SENTENCE };
