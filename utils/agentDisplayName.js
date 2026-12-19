'use strict';

// Clean, consistent agent display-name formatting across cards, profiles,
// listings, and staff views without mangling real brand acronyms.

const PRESERVED_ACRONYMS = new Set([
  'UG', 'UGX', 'LLC', 'LTD', 'SMC', 'SFK', 'DAAD', 'KLA', 'CBD', 'NGO',
  'EA', 'PR', 'TV', 'FM', 'UK', 'US', 'USA', 'UAE', 'DRC', 'KE', 'TZ', 'RW',
  'B2B', 'VIP', 'CEO', 'MD', 'PLC', 'INC', 'CO'
]);

const LOWER_PARTICLES = new Set(['of', 'and', 'the', 'for', 'in', 'at', 'by', 'to', 'de', 'da', 'van', 'von']);

const COMPANY_HINT_WORDS = new Set([
  'property', 'properties', 'realtors', 'realtor', 'realty', 'estate', 'estates',
  'homes', 'home', 'housing', 'agency', 'agencies', 'brokers', 'brokerage',
  'auctioneers', 'consultants', 'developers', 'investments', 'group', 'limited',
  'ltd', 'smc', 'llc', 'company', 'services', 'solutions', 'ventures', 'holdings',
  'apartments', 'land', 'plots', 'rentals', 'management', 'partners', 'associates'
]);

function normalizeUnicodeAndWhitespace(value) {
  let text = String(value == null ? '' : value);
  try {
    text = text.normalize('NFKC');
  } catch (_) {}
  text = text
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/^[@|•·\-_.,:;\s]+/, '')
    .replace(/[|•·\-_.,:;\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text;
}

function formatWord(word, index, totalWords, allUpperInput, allLowerInput, hasTitleCaseWord) {
  if (!word) return '';
  const stripped = word.replace(/[^A-Za-z0-9]/g, '');
  const upper = stripped.toUpperCase();

  // Preserve known short acronyms (e.g. UG, LLC, SFK, DAAD, SMC)
  if (upper && PRESERVED_ACRONYMS.has(upper)) {
    if (word === word.toUpperCase() || !allLowerInput) {
      return word.toUpperCase();
    }
  }

  // Keep short all-caps tokens (2-4 letters) when the whole name wasn't shouted in ALL CAPS
  if (!allUpperInput && hasTitleCaseWord && /^[A-Z]{2,4}$/.test(word)) {
    return word;
  }

  // Keep interior lowercase connectors like "and", "of" in company names
  const lower = word.toLowerCase();
  if (index > 0 && index < totalWords - 1 && LOWER_PARTICLES.has(lower)) {
    return lower;
  }

  // Preserve intentional mixed case inside a word when not ALL-CAPS / all-lower
  if (!allUpperInput && !allLowerInput && /[a-z]/.test(word) && /[A-Z]/.test(word.slice(1))) {
    return word.charAt(0).toUpperCase() + word.slice(1);
  }

  // Handle hyphenated or apostrophe parts (e.g. "o'brien" -> "O'Brien")
  if (/[-']/.test(word)) {
    return word
      .split(/([-'])/)
      .map((part, idx) => {
        if (part === '-' || part === "'") return part;
        if (!part) return '';
        const pLower = part.toLowerCase();
        if (idx > 0 && pLower === 's') return 's';
        return pLower.charAt(0).toUpperCase() + pLower.slice(1);
      })
      .join('');
  }

  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/**
 * Normalize an agent's display name for clean, consistent presentation across
 * public cards, profiles, listings, and staff views.
 */
function normalizeAgentDisplayName(rawName, { verified = false } = {}) {
  let text = normalizeUnicodeAndWhitespace(rawName);
  if (!text) return '';

  // Keep official verified mixed-case names after NFKC/whitespace cleanup
  if (verified && /[A-Z]/.test(text) && /[a-z]/.test(text) && !/[_]/.test(text)) {
    return text;
  }

  if (text.includes('_')) {
    text = text.replace(/_+/g, ' ');
  }
  if (/^[a-z0-9]+(\.[a-z0-9]+)+$/i.test(text) && !/\.(com|co\.ug|ug|org|net|io)$/i.test(text)) {
    text = text.replace(/\./g, ' ');
  }

  // Gently split single-token camelCase handles like "JohnMukasa" -> "John Mukasa"
  if (!text.includes(' ') && /^[A-Z][a-z]+[A-Z][a-z]+/.test(text)) {
    text = text.replace(/([a-z])([A-Z])/g, '$1 $2');
  }

  text = text.replace(/\s+/g, ' ').trim();
  const lettersOnly = text.replace(/[^A-Za-z]/g, '');
  const allUpperInput = lettersOnly.length >= 3 && lettersOnly === lettersOnly.toUpperCase();
  const allLowerInput = lettersOnly.length >= 2 && lettersOnly === lettersOnly.toLowerCase();

  const words = text.split(' ').filter(Boolean);
  const hasTitleCaseWord = words.some((w) => /^[A-Z][a-z]+/.test(w));
  return words
    .map((word, index) => formatWord(word, index, words.length, allUpperInput, allLowerInput, hasTitleCaseWord))
    .join(' ');
}

/**
 * Detect whether an agent's stored full_name looks like a handle, nickname,
 * or incomplete single-word name that callers should clarify on Monday.
 */
function isHandleLikeAgentName(rawName) {
  const original = String(rawName == null ? '' : rawName).trim();
  const cleaned = normalizeUnicodeAndWhitespace(original);
  if (!cleaned) return true;
  if (original !== cleaned && /[^\x00-\x7F]/.test(original)) {
    return true;
  }
  if (/^@|_|\d{2,}/.test(cleaned)) return true;
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    const lower = words[0].toLowerCase();
    if (!COMPANY_HINT_WORDS.has(lower)) return true;
  }
  if (/^[a-z0-9]+\.[a-z0-9]+$/.test(cleaned)) return true;
  return false;
}

module.exports = {
  normalizeAgentDisplayName,
  isHandleLikeAgentName
};
